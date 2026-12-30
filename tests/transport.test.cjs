'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {PassThrough, Writable} = require('node:stream');
const {EventEmitter} = require('node:events');
const {setImmediate:tick} = require('node:timers/promises');
const {CodexTransport} = require('../codex/transport.cjs');

function harness(t, {access, handle, timeoutMs}={}) {
  const events = [], requests = [], replies = [];
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.kill = () => { child.signalCode='SIGTERM'; child.stdout.end(); child.emit('close'); };
  function write(msg) {
    // Fragment UTF-8, including boundaries inside Chinese characters.
    const buf = Buffer.from(JSON.stringify(msg)+'\r\n');
    for (let i=0;i<buf.length;i+=3) child.stdout.write(buf.subarray(i,i+3));
  }
  let sequence=0;
  child.stdin = new Writable({
    write(data,_,cb) {
      const request = JSON.parse(data.toString());
      cb();
      const {id,method,params}=request;
      if (!method) {replies.push(request);return;}
      requests.push(request);
      if (handle?.(request,write,child)) return;
      const ok = result => write({id,result});
      if (method==='initialize') ok({userAgent:'fake'});
      else if (method==='initialized') return;
      else if (method==='config/read') ok({config:{model:'custom',model_provider:'local',secret:'PRIVATE_SENTINEL'}});
      else if (method==='account/read') ok({account:{email:'PRIVATE_SENTINEL'},requiresOpenaiAuth:true});
      else if (method==='model/list') {
        assert.equal(params.modelProvider,'local');
        if (!params.cursor) ok({data:[{id:'other',model:'other',isDefault:true}],nextCursor:'page2'});
        else ok({data:[{id:'custom',model:'custom',supportedReasoningEfforts:['low','high','xhigh'].map(reasoningEffort=>({reasoningEffort}))}]});
      } else if (method==='thread/start') {
        ok({thread:{id:'thread1'},sandbox:{type:params.sandbox==='workspace-write'?'workspaceWrite':'readOnly'},approvalPolicy:'on-request',approvalsReviewer:'user'});
      } else if (method==='turn/start') ok({turn:{id:'turn'+ ++sequence}});
      else if (method==='turn/interrupt') {
        ok({});
        write({method:'turn/completed',params:{threadId:params.threadId,turn:{id:params.turnId,status:'interrupted'}}});
      } else assert.fail('Unexpected RPC '+method);
    }
  });
  child.stdin.on('finish', () => {child.exitCode=0;child.stdout.end();child.emit('close');});
  const spawnFn = (exe,args,config) => {
    assert.equal(exe,'codex-test');
    assert.deepEqual(args,['app-server','--stdio']);
    assert.equal(config.shell,false);
    assert.equal(config.windowsHide,true);
    assert.equal(config.cwd,process.cwd());
    return child;
  };
  const client = new CodexTransport({executable:'codex-test',cwd:process.cwd(),onEvent:e=>events.push(e),spawnFn,access,timeoutMs});
  t.after(()=>client.close());
  const emit = (method,params,id) => write({method,params:{threadId:'thread1',turnId:'turn1',...params},id});
  const complete = (status='completed',id='turn1') => write({method:'turn/completed',params:{threadId:'thread1',turn:{id,status}}});
  return {client,requests,replies,events,write,emit,complete,child};
}

const task = {text:'引号 "\n一条测试',effort:'high'};

test('a desktop project switch during thread startup blocks the original message',async t=>{
  const {client,requests}=harness(t);
  let verified=0;
  await assert.rejects(client.send(task,async()=>{verified++;return false;}),{code:'PROJECT_CHANGED'});
  assert.equal(verified,1);
  assert.ok(requests.some(r=>r.method==='thread/start'));
  assert.ok(!requests.some(r=>r.method==='turn/start'));
  assert.equal(client.active,false);
});

test('handshake respects configured model, paginates, reveals no user data, starts no thread',async t=>{
  const {client,requests,events}=harness(t);
  assert.deepEqual(await client.connect(),{model:'custom',efforts:['low','high','xhigh'],signedIn:true});
  await client.connect();
  assert.deepEqual(requests.map(r=>r.method),['initialize','initialized','account/read','config/read','model/list','model/list']);
  assert.equal(requests.find(r=>r.method==='config/read').params.cwd,process.cwd());
  assert.equal(requests.find(r=>r.method==='account/read').params.refreshToken,false);
  assert.equal(client.threadId,null);
  assert.deepEqual(events,[]);
});

test('each turn writes its own effort to a single thread and preserves exact question text',async t=>{
  const {client,requests,events,emit,complete}=harness(t);
  await assert.rejects(client.send({...task,effort:'ultra'}),/不支持/);
  assert.equal(requests.some(r=>r.method==='thread/start'),false);
  assert.deepEqual(await client.send(task),{threadId:'thread1',turnId:'turn1'});
  await assert.rejects(client.send(task),/请等待/);
  emit('item/agentMessage/delta',{delta:'答案'});
  emit('item/completed',{item:{type:'agentMessage',text:'答案是 2'}});
  emit('item/completed',{item:{type:'reasoning',text:'PRIVATE_SENTINEL'}});
  emit('item/completed',{threadId:'other',item:{type:'agentMessage',text:'PRIVATE_SENTINEL'}});
  complete();
  await tick();
  assert.deepEqual(events,[{type:'delta',text:'答案'},{type:'message',text:'答案是 2'},{type:'done',status:'completed'}]);
  assert.deepEqual(await client.send({text:'总结一下',effort:'low'}),{threadId:'thread1',turnId:'turn2'});
  complete('failed','turn1'); // late event for an old turn
  complete('completed','turn2');
  await tick();
  const threadStarts = requests.filter(r=>r.method==='thread/start');
  assert.equal(threadStarts.length,1);
  assert.deepEqual(threadStarts[0].params,{cwd:process.cwd(),model:'custom',sandbox:'read-only',approvalPolicy:'on-request',approvalsReviewer:'user'});
  const starts = requests.filter(r=>r.method==='turn/start').map(r=>r.params);
  assert.deepEqual(starts.map(r=>r.effort),['high','low']);
  assert.deepEqual(starts.map(r=>r.input),[[{type:'text',text:task.text}],[{type:'text',text:'总结一下'}]]);
  for (const p of starts) {
    assert.equal(p.threadId,'thread1');
    assert.equal(p.cwd,process.cwd());
    assert.equal(p.approvalPolicy,'on-request');
    assert.equal(p.approvalsReviewer,'user');
    assert.deepEqual(p.sandboxPolicy,{type:'readOnly',networkAccess:false});
  }
  assert.deepEqual(events.at(-1),{type:'done',status:'completed'});
  assert.equal(events.length,4);
  assert.equal(client.active,false);
});

test('workspace writes and commands require each approval once, no blanket permissions',async t=>{
  const {client,requests,events,replies,emit}=harness(t,{access:'workspace-write'});
  await client.send(task);
  await tick();
  assert.deepEqual(requests.at(-1).params.sandboxPolicy,{type:'workspaceWrite',writableRoots:[process.cwd()],networkAccess:false});
  emit('item/commandExecution/requestApproval',{command:'npm test',reason:'测试'},23);
  emit('item/started',{item:{id:'file1',type:'fileChange',changes:[{path:'src/a.txt'}]}});
  emit('item/fileChange/requestApproval',{itemId:'file1'},'wire-key');
  const [cmd,file]=events.filter(e=>e.type==='approval');
  assert.match(cmd.description,/npm test/);
  assert.match(file.description,/src\/a.txt/);
  assert.deepEqual(replies,[]);
  await client.respond(cmd.id,true);
  await assert.rejects(client.respond(cmd.id,true),/无效/);
  await assert.rejects(client.respond(file.id,'accept'),/无效/);
  await client.respond(file.id,false);
  assert.deepEqual(replies,[{id:23,result:{decision:'accept'}},{id:'wire-key',result:{decision:'decline'}}]);
  emit('item/permissions/requestApproval',{},30);
  emit('mcpServer/elicitation/request',{},31);
  emit('future/unknown',{},32);
  emit('item/commandExecution/requestApproval',{turnId:'foreign',command:'foreign'},33);
  assert.deepEqual(replies[2].result,{permissions:{},scope:'turn'});
  assert.deepEqual(replies[3].result,{action:'decline'});
  assert.equal(replies[4].error.code,-32601);
  assert.deepEqual(replies[5].result,{decision:'decline'});
  await client.interrupt();
  assert.equal(requests.at(-1).method,'turn/interrupt');
  assert.deepEqual(events.at(-1),{type:'done',status:'interrupted'});
});

test('read-only file change and incomplete commands are not approved',async t=>{
  const {client,events,replies,emit}=harness(t);
  await client.send(task);await tick();
  emit('item/started',{item:{id:'i',type:'fileChange',changes:[{path:'a.txt'}]}});
  emit('item/fileChange/requestApproval',{itemId:'i'},1);
  emit('item/commandExecution/requestApproval',{},2);
  assert.deepEqual(replies.map(r=>r.result),[{decision:'decline'},{decision:'decline'}]);
  assert.equal(events.some(e=>e.type==='approval'),false);
});

test('unconfirmed permissions or signed-out status never dispatch a prompt',async t=>{
  for (const [method,result] of [
    ['thread/start',{thread:{id:'wrong'},sandbox:{type:'dangerFullAccess'},approvalPolicy:'never'}],
    ['account/read',{account:null,requiresOpenaiAuth:true}]
  ]) {
    const {client,requests}=harness(t,{handle:(r,write)=>{
      if (r.method===method) {write({id:r.id,result});return true;}
    }});
    await assert.rejects(client.send(task),/权限|登录/);
    assert.equal(requests.some(r=>r.method==='turn/start'),false);
  }
});

test('fast notifications preceding the RPC reply are ordered and never expose raw errors',async t=>{
  const {client,events}=harness(t,{handle:(r,write)=>{
    if (r.method==='turn/start') {
      const params={threadId:'thread1',turnId:'turn-a'};
      write({method:'item/agentMessage/delta',params:{...params,delta:'测试'}});
      write({method:'error',params:{...params,error:{message:'PRIVATE_SENTINEL'},willRetry:false}});
      write({method:'turn/completed',params:{threadId:'thread1',turn:{id:'turn-a',status:'failed'}}});
      write({id:r.id,result:{turn:{id:'turn-a'}}});
      return true;
    }
  }});
  await client.send(task);
  await tick();
  assert.equal(events[0].text,'测试');
  assert.equal(events[1].status,'failed');
  assert.doesNotMatch(JSON.stringify(events),/PRIVATE_SENTINEL/);
});

test('disconnect ends active work, and a timed out call is not retried',async t=>{
  const {client,events,child}=harness(t);
  await client.send(task);await tick();
  child.kill();
  assert.equal(events.filter(e=>e.type==='done').length,1);
  assert.equal(events.at(-1).status,'failed');
  assert.equal(client.closed,true);
  const slow = harness(t,{handle:r=>r.method==='turn/start',timeoutMs:50});
  await assert.rejects(slow.client.send(task),/超时/);
  assert.equal(slow.requests.filter(r=>r.method==='turn/start').length,1);
  assert.equal(slow.client.active,false);
});
