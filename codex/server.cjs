'use strict';
const http = require('node:http');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { execFile } = require('node:child_process');
const { createCatalog } = require('./catalog.cjs');
const { detectActiveProject } = require('./active-project.cjs');
const { classify } = require('./classifier.cjs');
const prompts = require('./prompts.json');
const { CodexTransport } = require('./transport.cjs');
const { route, scanProject } = require('./route.cjs');

function createSession({executable, cwd, name=path.basename(cwd), notify, Transport = CodexTransport, scan = scanProject, judge=classify}) {
  const project = {name, cwd, summary:'正在读取项目统计…'};
  const state = {
    project, sessionId:randomBytes(16).toString('hex'), model:'', efforts:[], connection:'waiting', error:'', access:'read-only',
    turns:[], busy:false, activity:'', approvals:[], threadId:null
  };
  let client, previous, generation=0, connecting=false, closed=false, judging;
  const current = () => state.turns.at(-1);
  const publish = () => notify({type:'state',state});
  const activity = text => { state.activity = text; notify({type:'activity',text}); };
  function end(status, error) {
    if (!state.busy) return;
    const t = current();
    t.status = status;
    if (error) t.error = String(error).slice(0,1600);
    if (status==='completed') previous=t.route;
    state.approvals=[];
    state.busy=false;
    state.activity='';
    publish();
  }
  function onEvent(event) {
    if (!state.busy || !event) return;
    const t = current();
    if (event.type === 'delta' || event.type === 'message') {
      if (event.type === 'delta') t.draft += event.text;
      else { t.messages.push(event.text || t.draft); t.draft=''; }
      notify({type:event.type,text:event.text});
    } else if (event.type === 'approval') {
      state.approvals.push({id:event.id,description:event.description});
      publish();
    } else if (event.type === 'activity') activity(event.text);
    else if (event.type === 'done') end(event.status,event.error);
  }
  async function start(access='read-only') {
    if (closed || connecting || state.busy) throw Error('请等待本轮完成。');
    if (!['workspace-write','read-only'].includes(access)) throw Error('权限选项不正确。');
    connecting=true;
    const version=++generation;
    const old=client;
    previous = null;
    Object.assign(state, {access,sessionId:randomBytes(16).toString('hex'),connection:'connecting',turns:[],approvals:[],threadId:null,error:'',activity:''});
    publish();
    try {
      if (old) await old.close();
      if (closed) return;
      client = new Transport({executable,cwd,access,onEvent:e=>{if (version===generation) onEvent(e);}});
      const [info, context] = await Promise.all([client.connect(),scan(cwd)]);
      if (closed || version!==generation) return;
      Object.assign(project,context,{cwd,name});
      if (!info.signedIn) throw Error('请先在 Codex 登录，再点击重新连接。');
      if (!info.efforts.some(e=>['low','medium','high','xhigh'].includes(e))) throw Error('当前模型未提供可用的自动档。请在 Codex 中检查默认模型。');
      state.model=info.model;
      state.efforts=info.efforts.filter(e => ['low','medium','high','xhigh','max','ultra'].includes(e));
      state.connection='ready';
    } catch (e) {
      state.connection='failed';
      state.error=e.message || '无法启动本机 Codex。';
      client?.close();
    } finally {connecting=false; if(!closed) publish();}
  }
  function preview({text,priority='balanced',override='auto'}) {
    if (state.connection!=='ready') throw Error('Codex 尚未连接。');
    if (typeof text!=='string'||!text.trim()||text.length>24000) throw Error('请发送 1 至 24,000 个字符。');
    if (!['balanced','speed','quality'].includes(priority)||!['auto',...state.efforts].includes(override)) throw Error('当前选择的档位或偏好无效。');
    return route({text,priority,override,context:project,previous,efforts:state.efforts});
  }
  async function send(data,verifyProject) {
    if (closed || state.busy) throw Error('本轮尚未结束，请勿重复发送。');
    const decision=preview(data);
    if (!state.efforts.includes(decision.effort)) throw Error('模型不支持这个推理档位。');
    const asked=data.method==='model' && (!data.override||data.override==='auto') && !decision.briefFollowUp;
    const useJudge=asked && state.efforts.includes('low');
    decision.method=decision.inherited?'inherited':data.override&&data.override!=='auto'?'manual':asked?'fallback':'local';
    state.busy=true;
    const t={text:data.text,route:decision,status:useJudge?'judging':'starting',draft:'',messages:[]};
    state.turns.push(t);
    if (state.turns.length>40) state.turns.shift();
    state.activity=useJudge?'用 low 判断本轮档位…':'正在启动本轮…';
    publish();
    try {
      if (useJudge) {
        const controller=judging=new AbortController();
        try {
          const effort=await judge({executable,text:data.text,context:project,previous,signal:controller.signal});
          if (!['low','medium','high','xhigh'].includes(effort)||!state.efforts.includes(effort)) throw Error();
          // Do not allow a one-character classifier to remove a safety floor.
          const floor=decision.needsVerification && ['high','xhigh'].includes(decision.effort);
          const safe=floor&&['low','medium'].includes(effort)?(state.efforts.includes('high')?'high':decision.effort):effort;
          if (decision.continuationEffort===decision.effort) decision.continuationEffort=safe;
          decision.effort=safe;decision.method='model';
          decision.note=safe!==effort?'保留高影响任务的最低档位。':'已用短提示词单独判断本轮强度。';
        } catch {
          decision.note='模型判档不可用，已回到本地判断。';
        }
        const matches=!verifyProject || controller.signal.aborted || closed || await verifyProject();
        judging=null;
        if (closed || controller.signal.aborted) {end('interrupted');return;}
        if (!matches) {
          t.notSent=true;
          throw Error('桌面项目已变化，正式任务未发送。请检查项目。');
        }
        t.status='starting';state.activity='正在启动本轮…';publish();
      }
      const {threadId,turnId}=await client.send({text:data.text,effort:decision.effort},verifyProject);
      state.threadId=threadId;
      t.id=turnId;
      if (t.status==='starting') {
        t.status='running';
        if (state.activity==='正在启动本轮…') state.activity='Codex 正在处理…';
      }
      publish();
    } catch(e) {
      judging=null;
      if (e.code==='PROJECT_CHANGED') t.notSent=true;
      if (t===current()) end('failed',e.message);
    }
  }
  async function handle(action,body,verifyProject) {
    switch(action) {
      case '/preview': return preview(body);
      case '/send': return send(body,verifyProject);
      case '/new': return start(body.access || 'read-only');
      case '/interrupt':
        if (state.busy) {
          if (judging) {judging.abort();return;}
          if(current().status==='starting') throw Error('仍在启动，请稍后再停止。');
          await client.interrupt();
          if (state.busy) activity('正在停止…');
        }
        break;
      case '/approve': {
        const request = state.approvals.find(r=>r.id===body.id);
        if (!request || typeof body.accept!=='boolean') throw Error('当前没有对应的审批。');
        state.approvals=state.approvals.filter(r=>r!==request);
        publish();
        await client.respond(body.id,body.accept);
        break;
      }
      default: throw Error('不支持这个操作。');
    }
  }
  function close() { closed=true; generation++; judging?.abort(); client?.close(); }
  return {start, handle, state, close, owner:refresh=>client?.workspaceOwner?.(refresh),
    reusable:()=>!closed&&!client?.closed&&state.connection==='ready'&&state.access==='read-only'&&!state.busy};
}

function pickFolder(launcher) {
  if (!launcher || !path.isAbsolute(launcher)) throw Error('请从 Windows 启动器添加文件夹。');
  return new Promise((resolve,reject)=>{
    execFile(launcher,['--pick'],{shell:false,windowsHide:false,encoding:'utf8',maxBuffer:128*1024,
      cwd:path.dirname(launcher),timeout:300000},(err,value)=>{
      if (err) return reject(Error('无法打开目录选择器，请重试或将文件夹拖到启动器上。'));
      resolve(value.replace(/^\uFEFF/,'').trim());
    });
  });
}

// Bind only an OS-assigned loopback port. The launch secret lives in the hash
// fragment, never in request paths. The browser sends it only to this origin.
async function serve({executable,cwd,assets,Transport,scan,launcher,catalog=createCatalog(),pick=pickFolder,detect=detectActiveProject,judge,onExit=()=>{}}) {
  const token=randomBytes(32).toString('base64url');
  const subscribers=new Set();
  let origin, idleTimer, stopped=false;
  function notify(message) {
    const line=JSON.stringify(message)+'\n';
    for (const stream of subscribers) {
      if (stream.writableLength>2*1024*1024) stream.destroy();
      else stream.write(line);
    }
  }
  let session=null,changing=false;
  const parked=new Map();
  const openProject=item=>{
    const next=createSession({executable,cwd:item.path,name:item.name,
      notify:message=>{if (next===session) notify(message);},Transport,scan,judge});
    return next;
  };
  // Only reuse idle read-only threads. Never grant a previous project's write
  // permissions to a new one or reactivate them by merely changing a tab.
  function useProject(item,following) {
    const prior=parked.get(item.path);
    parked.delete(item.path);
    if (session && following && session.state.turns.length && session.reusable()) {
      parked.set(session.state.project.cwd,session);
      if (parked.size>2) {
        const [path,evicted]=parked.entries().next().value;
        parked.delete(path);evicted.close();
      }
    } else session?.close();
    if (following && prior?.reusable()) {
      session=prior;
      session.state.sessionId=randomBytes(16).toString('hex');
      notify({type:'state',state:session.state});
    } else {
      prior?.close();
      session=openProject(item);
      void session.start();
    }
  }
  // Keep account identifiers in this process. Do not put them on the wire
  // to the WebView, in the prompt, in the preferences or in the project log.
  let lookup,probe,expires=0;
  function getOwner(refresh) {
    if (session?.state.connection==='ready') return session.owner(refresh);
    if (!lookup || Date.now()>expires) {
      expires=Date.now()+30000;
      const Client=Transport||CodexTransport;
      const current=probe=new Client({executable,cwd:__dirname,access:'read-only',onEvent:()=>{},timeoutMs:7000});
      lookup=(async()=>{
        try {return await current.workspaceOwner?.();}
        catch {expires=Date.now()+5000;return null;}
        finally {current.close();if(probe===current)probe=null;}
      })();
    }
    return lookup;
  }
  async function activeProject(refresh=false) {
    try {
      const items=await catalog.list();
      const target=await detect(items,{getOwner:()=>getOwner(refresh)});
      return items.find(p=>p.id===target?.id) || null;
    } catch {return null;}
  }
  // A project passed by Windows drag-and-drop is an explicit selection.
  if (cwd) {
    if (launcher) {
      try {session=openProject(await catalog.add(cwd));}
      catch { /* Fall back to the selector if a dragged path is no longer available. */ }
    } else session=openProject({path:cwd});
  }
  async function dispatch(action,body) {
    if (action==='/active') return {item:await activeProject()};
    if (action==='/projects') return {items:await catalog.list(),canBrowse:!!launcher||pick!==pickFolder};
    if (action==='/pin') {
      if (typeof body.id!=='string'||typeof body.pinned!=='boolean') throw Error('置顶参数无效。');
      await catalog.pin(body.id,body.pinned);
      return {items:await catalog.list()};
    }
    if (changing) throw Error('正在选择项目，请稍候。');
    if ((body.sessionId||null)!==(session?.state.sessionId||null)) throw Error('项目已切换，请刷新后再操作。');
    if (action==='/browse'||action==='/select') {
      if (session?.state.busy||session?.state.connection==='connecting') throw Error('请先等待当前任务结束。');
      changing=true;
      try {
        // No API accepts a browser-provided filesystem path. New paths must
        // come from the native picker or an explicit launcher argument.
        let item;
        if (action==='/browse') {
          const selected=await pick(launcher);
          if (!selected || stopped) return {cancelled:true};
          item=await catalog.add(selected);
          return {item};
        }
        if (typeof body.id!=='string'||!body.id) throw Error('请选择项目。');
        if (body.follow===true) {
          item=await activeProject();
          if (!item||item.id!==body.id) throw Error('桌面项目已变更，请重新确认。');
        } else item=await catalog.select(body.id);
        if (stopped) return;
        if (session?.state.project.cwd===item.path) return {unchanged:true};
        useProject(item,body.follow===true);
        return {ok:true};
      } finally {changing=false;}
    }
    if (!session) throw Error('请先选择项目。');
    if (action==='/send' && body.follow===true) {
      const current=session;
      const matches=async()=>{
        const target=await activeProject(true);
        return !stopped && !changing && session===current && body.sessionId===current.state.sessionId &&
          target?.path===current.state.project.cwd;
      };
      if (!await matches()) throw Error('当前项目已变化，草稿未发送。请确认项目或关闭跟随。');
      return current.handle(action,body,matches);
    }
    return session.handle(action,body);
  }
  function stop() {
    if (stopped) return;
    stopped=true;
    clearTimeout(idleTimer); clearInterval(heartbeat);
    probe?.close();
    session?.close();
    for(const idle of parked.values())idle.close();
    parked.clear();
    for(const stream of subscribers) stream.end();
    server.close();
    server.closeAllConnections();
    onExit();
  }
  function idle(ms) {clearTimeout(idleTimer); idleTimer=setTimeout(stop,ms);}
  const heartbeat = setInterval(()=>notify({type:'ping'}),12000);
  const server = http.createServer(async (req,res)=>{
    const json = (status,data)=> {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    if ('http://'+req.headers.host!==origin) return json(403,{error:'访问地址不匹配。'});
    if (req.method==='GET' && Object.hasOwn(assets,req.url)) {
      const [mime,data]=assets[req.url];
      res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'});
      res.end(data); return;
    }
    if (req.method!=='POST' || req.headers.origin!==origin || req.headers.authorization!=='Bearer '+token ||
        req.headers['content-type']!=='application/json') return json(403,{error:'请从启动器打开此窗口。'});
    try {
      const chunks=[]; let size=0;
      for await (const part of req) {
        size+=part.length;
        if (size>150000) return json(413,{error:'消息太长，请拆成几段。'});
        chunks.push(part);
      }
      const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!body || typeof body!=='object' || Array.isArray(body)) return json(400,{error:'请求格式错误。'});
      if (req.url==='/stream') {
        clearTimeout(idleTimer);
        res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8'});
        res.write(JSON.stringify({type:'init',manual:!!cwd,prompts,canBrowse:!!launcher||pick!==pickFolder})+'\n');
        res.write(JSON.stringify(session?{type:'state',state:session.state}:{type:'choose'})+'\n');
        subscribers.add(res);
        res.on('close',()=>{
          subscribers.delete(res);
          if (!stopped&&!subscribers.size) idle(18000);
        });
        if (session?.state.connection==='waiting') void session.start();
        return;
      }
      const result=await dispatch(req.url,body);
      json(200,result??{ok:true});
    } catch(e) {
      if (!res.headersSent) json(400,{error: e instanceof SyntaxError ? '无法读取请求。' : String(e.message||'操作失败').slice(0,1000)});
    }
  });
  server.requestTimeout=15000;
  server.headersTimeout=12000;
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  origin='http://127.0.0.1:'+server.address().port;
  idle(65000);
  return {url:origin+'/#'+token,stop};
}
module.exports={createSession,serve};
