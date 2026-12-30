'use strict';

const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');
const { resolve } = require('node:path');

const approval = { approvalPolicy: 'on-request', approvalsReviewer: 'user' };
const activities = {
  commandExecution: '正在运行命令', fileChange: '正在处理文件更改',
  mcpToolCall: '正在调用项目工具', webSearch: '正在搜索资料',
  contextCompaction: '正在整理上下文', plan: '正在整理计划',
  collabAgentToolCall: '正在协调子任务', imageView: '正在查看图片'
};
const problems = {
  contextWindowExceeded: '已达上下文上限，请新建会话。',
  usageLimitExceeded: '已达到 Codex 的使用上限。', rateLimitExceeded: '请求过于频繁，请稍后重试。',
  modelNotFound: '当前模型不可用，请检查 Codex 配置。', unauthorized: '请重新登录 Codex。',
  sandboxError: 'Codex 工作区权限或沙箱初始化失败。', serverOverloaded: '服务繁忙，请稍后重试。'
};
const failedTurn = '本轮执行失败，请检查 Codex 登录、可用额度、网络和工作区权限。';
const disconnected = 'Codex 连接已断开，请重新连接。';
const validId = x => typeof x === 'string' && x.length > 0;
const ownerKey = auth => validId(auth.userId) && validId(auth.workspaceRouting?.chatgptAccountId)
  ? JSON.stringify([auth.workspaceRouting.chatgptAccountId,auth.userId,'local']) : null;
const explainError = error => {
  const code = error?.codexErrorInfo;
  return typeof code === 'string' && Object.hasOwn(problems,code) ? problems[code] : null;
};

// JSON-RPC over a private stdio pipe. Never expose raw stderr, config or account
// objects to the UI. Model requests are sent only by send(), never connect().
class CodexTransport {
  constructor({ executable, cwd, onEvent, access = 'read-only', spawnFn = spawn, timeoutMs = 30000 }) {
    if (!validId(executable) || !validId(cwd) || typeof onEvent !== 'function') {
      throw new Error('请指定 Codex 程序、工作目录和消息处理函数。');
    }
    if (!['read-only','workspace-write'].includes(access)) throw new Error('不支持此权限。');
    this.executable = executable;
    this.cwd = resolve(cwd);
    this.spawnFn = spawnFn;
    this.timeoutMs = timeoutMs;
    this.onEvent = onEvent;
    this.access = access;
    this.pending = new Map();
    this.approvals = new Map();
    this.seq = 0;
    this.closed = false;
    this.threadId = null;
    this.turn = null;
  }

  get active() { return !!this.turn; }

  connect() {
    if (this.closed) return Promise.reject(new Error(disconnected));
    this.opening ??= this._open().catch(error => {
      this._shutdown();
      throw error;
    });
    return this.opening;
  }

  async _open() {
    let child;
    try {
      child = this.spawnFn(this.executable, ['app-server','--stdio'], {
        cwd: this.cwd, stdio: ['pipe','pipe','ignore'], windowsHide: true, shell: false
      });
    } catch {
      throw new Error('无法启动本机 Codex，请检查安装位置和工作目录。');
    }
    this.process = child;
    child.once('error', () => this._shutdown('无法启动本机 Codex，请检查安装位置和工作目录。'));
    child.once('close', () => this._shutdown());
    child.stdin.on('error', () => this._shutdown());
    child.stdout.on('error', () => this._shutdown());
    const lines = createInterface({input: child.stdout, crlfDelay: Infinity});
    lines.on('line', line => {
      if (!line.trim() || this.closed) return;
      let msg;
      try { msg = JSON.parse(line); }
      catch { this._shutdown('Codex 返回了无法读取的响应。'); return; }
      if (msg && typeof msg === 'object') this._receive(msg);
    });
    lines.on('close', () => this._shutdown());
    await this._call('initialize', {
      clientInfo: {name:'reasoning_scale', title:'推理刻度', version:'2.2.0'}
    });
    this._write({method: 'initialized'});
    const [auth, settings] = await Promise.all([
      this._call('account/read', {refreshToken:false}),
      this._call('config/read', {cwd:this.cwd, includeLayers:false, excludeOrigins:true})
    ]);
    this.owner = ownerKey(auth);
    const config = settings.config || {};
    const catalog = [];
    let cursor;
    do {
      const params = {includeHidden:true, cursor};
      if (config.model_provider) params.modelProvider = config.model_provider;
      const page = await this._call('model/list',params);
      if (!Array.isArray(page.data)) throw new Error('Codex 未返回模型列表。');
      catalog.push(...page.data);
      if (!page.nextCursor || page.nextCursor === cursor || !page.data.length) break;
      cursor = page.nextCursor;
    } while (catalog.length < 1000);
    const chosen = config.model
      ? catalog.find(m => m.id === config.model || m.model === config.model)
      : catalog.find(m => m.isDefault) || catalog.find(m => !m.hidden);
    if (!chosen) throw new Error('Codex 没有列出当前配置的模型。请检查登录与模型设置。');
    const model = config.model || chosen.model || chosen.id;
    const efforts = [...new Set((chosen.supportedReasoningEfforts || [])
      .map(option => option.reasoningEffort).filter(validId))];
    if (!validId(model) || !efforts.length) throw new Error('当前模型未提供可选的推理强度。');
    const signedIn = !!auth.account || auth.requiresOpenaiAuth === false;
    if (this.closed) throw new Error(disconnected);
    this.info = Object.freeze({model, efforts:Object.freeze(efforts), signedIn});
    return this.info;
  }

  async workspaceOwner(refresh=false) {
    await this.connect();
    if(refresh && this.owner !== ownerKey(await this._call('account/read',{refreshToken:false})))return null;
    return this.owner;
  }

  _write(data) {
    if (this.closed) return;
    try { this.process.stdin.write(JSON.stringify(data)+'\n'); }
    catch { this._shutdown(); }
  }

  _call(method, params) {
    if (this.closed) return Promise.reject(new Error(disconnected));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      // No automatic retry: a lost response may follow a successful turn/start.
      const timer = setTimeout(() => this._shutdown('Codex 接口超时。请确认任务状态后再重试。'), this.timeoutMs);
      this.pending.set(id,{method, resolve, reject, timer});
      this._write({id,method,params});
    });
  }

  _receive(msg) {
    const {method,id,params={}} = msg;
    if (!method) {
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      clearTimeout(pending.timer);
      if (msg.error || msg.result === undefined) {
        pending.reject(new Error('Codex 接口 '+pending.method+' 失败，请检查版本、配置和权限。'));
      } else pending.resolve(msg.result ?? {});
      return;
    }
    if (method === 'thread/closed' && params.threadId === this.threadId) {
      this._shutdown(); return;
    }
    // A fast server can write the first notifications alongside the turn/start
    // reply. Wait for the resulting turn id before dispatching those events.
    const turn = this.turn;
    if (turn && turn.early && params.threadId === this.threadId) {
      turn.early.push(msg);
      return;
    }
    this._dispatch(msg);
  }

  async send({text,effort},verifyProject) {
    if (this.active) throw new Error('请等待本轮完成或先停止本轮。');
    if (!validId(text) || !text.trim()) throw new Error('请输入本轮问题。');
    const turn = this.turn = {id:null, early:[], files:new Map(), stopping:false};
    try {
      const info = await this.connect();
      if (!info.signedIn) throw new Error('请先登录 Codex。');
      if (!info.efforts.includes(effort)) throw new Error('当前模型不支持所选推理强度。');
      if (!this.threadId) {
        const started = await this._call('thread/start',{
          cwd:this.cwd, model:info.model, sandbox:this.access, ...approval
        });
        const expected = this.access === 'workspace-write' ? 'workspaceWrite' : 'readOnly';
        if (!validId(started.thread?.id) || started.sandbox?.type !== expected ||
            started.approvalPolicy !== approval.approvalPolicy || started.approvalsReviewer !== 'user') {
          throw new Error('Codex 未确认预期的工作区权限与人工审批设置，本次问题未发送。');
        }
        this.threadId = started.thread.id;
        // Opening a thread can take seconds. Check the desktop selection again
        // before committing the first user message to a newly opened thread.
        if (verifyProject && !await verifyProject()) {
          throw Object.assign(Error('桌面项目已变化，正式任务未发送。请检查项目。'),{code:'PROJECT_CHANGED'});
        }
      }
      if (turn.stopping) throw new Error('本次发送已取消。');
      const sandboxPolicy = this.access === 'workspace-write'
        ? {type:'workspaceWrite', writableRoots:[this.cwd], networkAccess:false}
        : {type:'readOnly', networkAccess:false};
      const started = await this._call('turn/start',{
        threadId:this.threadId, cwd:this.cwd, effort, input:[{type:'text',text}],
        sandboxPolicy, ...approval
      });
      if (this.closed) throw new Error(disconnected);
      if (!validId(started.turn?.id)) throw new Error('未收到 Codex 轮次编号，请确认任务状态。');
      turn.id = started.turn.id;
      setImmediate(() => {
        if (turn !== this.turn) return;
        const events = turn.early;
        turn.early = null;
        for (const event of events) this._dispatch(event);
        if (turn === this.turn && turn.stopping) this._stop(turn).catch(() => this._shutdown());
      });
      return {threadId:this.threadId,turnId:turn.id};
    } catch (error) {
      if (this.turn === turn) this.turn = null;
      throw error;
    }
  }

  _dispatch({id,method,params:p={}}) {
    const turn = this.turn;
    const applies = turn && p.threadId === this.threadId && (p.turnId || p.turn?.id) === turn.id;
    if (id != null) {
      this._request(id,method,p,applies && !turn.stopping);
      return;
    }
    if (method === 'serverRequest/resolved' && p.threadId === this.threadId) {
      for (const [key, wireId] of this.approvals) if (wireId === p.requestId) this.approvals.delete(key);
    }
    if (!applies) return;
    const item = p.item;
    if (method === 'item/agentMessage/delta' && typeof p.delta === 'string') {
      this.onEvent({type:'delta',text:p.delta});
    } else if (method === 'item/completed' && item?.type === 'agentMessage' && typeof item.text === 'string') {
      this.onEvent({type:'message',text:item.text});
    } else if (method === 'item/started' && item) {
      if (item.type === 'fileChange') turn.files.set(item.id,(item.changes || []).map(c => c.path).filter(validId));
      if (Object.hasOwn(activities,item.type)) this.onEvent({type:'activity',text:activities[item.type]});
    } else if (method === 'error') {
      if (p.willRetry) this.onEvent({type:'activity',text:'Codex 正在重试'});
      else turn.error = explainError(p.error) || failedTurn;
    } else if (method === 'turn/completed') {
      const status = p.turn?.status;
      if (status === 'completed' || status === 'interrupted') this._done(status);
      else this._done('failed',explainError(p.turn?.error) || turn.error || failedTurn);
    }
  }

  _request(id,method,p,applies) {
    const respond = result => this._write({id,result});
    const command = method === 'item/commandExecution/requestApproval';
    if (command || method === 'item/fileChange/requestApproval') {
      if (!applies) return respond({decision:'decline'});
      const paths = this.turn.files.get(p.itemId);
      const body = command ? p.command : paths?.join('\n');
      if (!validId(body) || body.length > 12000 || (!command && this.access === 'read-only')) {
        respond({decision:'decline'});
        this.onEvent({type:'activity',text:'权限不足或审批内容不明确，已拒绝该操作。'});
        return;
      }
      const prompt = command ? '允许本次命令？' : '允许本次文件更改？';
      const description = [prompt,p.reason,p.cwd,p.grantRoot,body].filter(validId).join('\n');
      // A stale decision from a previous session must not approve a new request.
      const key = randomUUID();
      this.approvals.set(key,id);
      this.onEvent({type:'approval',id:key,description});
      return;
    }
    if (method === 'item/permissions/requestApproval') respond({permissions:{},scope:'turn'});
    else if (method === 'mcpServer/elicitation/request') respond({action:'decline'});
    else if (method === 'item/tool/requestUserInput') respond({answers:{}});
    else this._write({id,error:{code:-32601,message:'Unsupported client request'}});
  }

  async respond(id,accept) {
    if (typeof accept !== 'boolean' || !this.approvals.has(id)) throw new Error('本次审批无效或已处理。');
    const wireId = this.approvals.get(id);
    this.approvals.delete(id);
    this._write({id:wireId,result:{decision:accept?'accept':'decline'}});
  }

  async interrupt() {
    const turn = this.turn;
    if (!turn || turn.stopping) return;
    turn.stopping = true;
    if (turn.id && !turn.early) await this._stop(turn);
  }

  async _stop(turn) {
    for (const id of [...this.approvals.keys()]) await this.respond(id,false);
    if (turn !== this.turn) return;
    try { await this._call('turn/interrupt',{threadId:this.threadId,turnId:turn.id}); }
    catch (error) {
      if (turn === this.turn) { turn.stopping = false; throw error; }
    }
  }

  _done(status,error) {
    this.turn = null;
    this.approvals.clear();
    this.onEvent(error ? {type:'done',status,error} : {type:'done',status});
  }

  _shutdown(reason = disconnected, intentional = false) {
    if (this.closed) return;
    this.closed = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pending.clear();
    const child = this.process;
    if (child) {
      child.stdin.end();
      if (child.exitCode == null && child.signalCode == null) {
        const kill = setTimeout(() => { if (child.exitCode == null) child.kill(); }, 1800);
        kill.unref();
        child.once('close', () => clearTimeout(kill));
      }
    }
    // During startup send() itself rejects. After it returns, signal completion
    // exclusively through the event channel so a disconnected UI cannot hang.
    if (this.turn?.id) {
      if (intentional) this._done('interrupted');
      else this._done('failed',reason);
    }
  }

  close() {
    if (!this.closed && this.turn?.id) {
      this._write({method:'turn/interrupt',id:++this.seq,params:{threadId:this.threadId,turnId:this.turn.id}});
    }
    this._shutdown(disconnected,true);
  }
}

module.exports = {CodexTransport};
