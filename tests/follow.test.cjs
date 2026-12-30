'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { serve, createSession } = require('../codex/server.cjs');

// Everything that might read a project, probe a window, or start Codex is
// replaced. Only the service's own loopback HTTP endpoints are exercised.
const projects = ['A','B','C','D'].map(id => ({ id, name:'项目' + id, path:'/mock/' + id }));
const text = '把“早安”翻译成英文。';
const highImpact = '排查线上支付接口偶发超时导致重复扣款的根因。';

function mocks() {
  const env = {
    active:'A', clients:[], judged:[], sent:[], checks:0,
    decide:async () => 'high',
    efforts:['low','medium','high','xhigh','max','ultra']
  };
  env.options = {
    executable:'mock', assets:{},
    catalog: {
      list:async () => projects,
      select:async id => projects.find(item => item.id === id)
    },
    detect:async items => {
      env.checks++;
      if (env.detect) return env.detect();
      return items.find(item => item.id === env.active);
    },
    scan:async cwd => ({files:cwd.endsWith('A') ? 2 : 5, modules:1, summary:'mock'}),
    judge:async input => { env.judged.push(input); return env.decide(input); },
    Transport:class {
      constructor({cwd,access,onEvent}) {
        this.cwd=cwd; this.access=access; this.emit=onEvent;
        env.clients.push(this);
        this.id='thread-' + env.clients.length;
      }
      async connect() { return {signedIn:true, model:'mock', efforts:env.efforts}; }
      async send(data,verifyProject) {
        if (!this.opened) {
          this.opened=true;
          env.onOpen?.();
          if (verifyProject && !await verifyProject()) {
            throw Object.assign(Error('项目已切换，未发送'), {code:'PROJECT_CHANGED'});
          }
        }
        env.sent.push({...data,cwd:this.cwd});
        return {threadId:this.id, turnId:'turn-' + env.sent.length};
      }
      complete(status='completed') { this.emit({type:'done',status}); }
      close() { this.closed=true; }
    }
  };
  return env;
}

async function httpFixture(t) {
  const env=mocks();
  const server=await serve(env.options);
  t.after(() => server.stop());
  const {origin,hash}=new URL(server.url);
  const headers={origin,authorization:'Bearer '+hash.slice(1),'content-type':'application/json'};
  let sessionId;
  function request(action,body={}) {
    return fetch(origin+action,{
      method:'POST', headers, signal:AbortSignal.timeout(3000),
      body:JSON.stringify({sessionId,follow:true,...body})
    });
  }
  env.post=async (action,body={},status=200) => {
    const response=await request(action,body);
    const result=await response.json();
    assert.equal(response.status,status,action+' '+JSON.stringify(result));
    return result;
  };
  env.state=async () => {
    const stream=await request('/stream');
    assert.equal(stream.status,200);
    let buffer='';
    for await (const chunk of stream.body.pipeThrough(new TextDecoderStream())) {
      buffer+=chunk;
      const lines=buffer.split('\n');
      buffer=lines.pop();
      for (const line of lines) {
        const event=JSON.parse(line);
        if (event.type==='state' && event.state.connection==='ready') return event.state;
      }
    }
    assert.fail('No connected project state');
  };
  env.select=async (id, follow=true) => {
    env.active=id;
    await env.post('/select',{id,follow});
    const state=await env.state();
    assert.equal(state.project.cwd,'/mock/'+id);
    sessionId=state.sessionId;
    return state;
  };
  env.reconnect=async access=>{
    await env.post('/new',{access});
    const state=await env.state();
    sessionId=state.sessionId;
    return state;
  };
  return env;
}

async function sessionFixture(t, efforts) {
  const env=mocks();
  if (efforts) env.efforts=efforts;
  const stages=[];
  const session=createSession({...env.options, cwd:projects[0].path, notify:event=>{
    if (event.state?.turns.length) stages.push(event.state.turns.at(-1).status);
  }});
  t.after(() => session.close());
  await session.start();
  assert.equal(session.state.connection,'ready');
  const send=(body={})=>session.handle('/send',{text,method:'model',...body});
  return {env,session,send,stages,last:()=>session.state.turns.at(-1)};
}

test('follow requires a confirmed active project before selecting or sending any prompt',async t=>{
  const f=await httpFixture(t);
  await f.post('/select',{id:'B'},400);
  assert.equal(f.clients.length,0);
  await f.select('A');
  for (const detect of [
    () => projects[1], () => null, () => ({id:'not-in-catalog',path:projects[0].path}),
    () => {throw Error('no active window');}
  ]) {
    f.detect=detect;
    const result=await f.post('/send',{text,method:'model'},400);
    assert.match(result.error,/项目/);
  }
  assert.equal(f.judged.length,0);
  assert.equal(f.sent.length,0);
  assert.deepEqual((await f.state()).turns,[]);
  const before=f.checks;
  await f.post('/send',{text,follow:false});
  assert.equal(f.checks,before);
  assert.deepEqual(f.sent,[{text,cwd:projects[0].path,effort:'low'}]);
});

test('project changed during classification blocks the main request, including on local fallback',async t=>{
  const f=await httpFixture(t);
  await f.select('A');
  for (const fail of [false,true]) {
    f.active='A';
    f.decide=async () => {
      f.active='B';
      if (fail) throw Error('classifier offline');
      return 'high';
    };
    await f.post('/send',{text,method:'model'});
    const state=await f.state();
    const last=state.turns.at(-1);
    assert.equal(last.status,'failed');
    assert.equal(last.notSent,true);
    assert.equal(last.route.method,fail?'fallback':'model');
    assert.equal(state.busy,false);
    assert.equal(state.threadId,null);
    assert.match(last.error,/未发送/);
  }
  assert.equal(f.judged.length,2);
  assert.equal(f.sent.length,0);
  f.active='A';
  assert.equal((await f.post('/preview',{text:'继续'})).inherited,false);
});

test('opening a new thread rechecks the current project before publishing the prompt',async t=>{
  const f=await httpFixture(t);
  await f.select('A');
  f.onOpen=()=>{f.active='B';};
  await f.post('/send',{text,method:'local'});
  const state=await f.state();
  assert.equal(state.turns[0].notSent,true);
  assert.equal(state.turns[0].status,'failed');
  assert.equal(state.busy,false);
  assert.equal(f.sent.length,0);
  assert.equal(f.judged.length,0);
});

test('a delayed active-window read cannot revive a queued send after switching away and back',async t=>{
  const f=await httpFixture(t);
  const original=await f.select('A');
  await f.post('/send',{text});
  f.clients[0].complete();
  let notify, release;
  const started=new Promise(resolve=>{notify=resolve;});
  f.detect=()=>new Promise(resolve=>{release=resolve;notify();});
  const stale=f.post('/send',{text:'do not send this',method:'model'},400);
  await Promise.race([started, stale.then(()=>assert.fail('expected a pending desktop check'))]);
  f.detect=null;
  try {
    await f.select('B');
    const restored=await f.select('A');
    assert.notEqual(restored.sessionId,original.sessionId);
    assert.equal(restored.threadId,f.clients[0].id);
  } finally {
    release(projects[0]);
    await stale;
  }
  assert.equal(f.sent.length,1);
  assert.equal(f.judged.length,0);
});

test('follow parks only idle read-only threads and restores the correct history with a new session token',async t=>{
  const f=await httpFixture(t);
  const a=await f.select('A');
  await f.post('/send',{text:highImpact});
  const ca=f.clients[0];
  await f.post('/select',{id:'B'},400);
  ca.emit({type:'message',text:'A-only'});
  ca.complete();
  const b=await f.select('B');
  assert.deepEqual(b.turns,[]);
  assert.equal(b.threadId,null);
  assert.equal((await f.post('/preview',{text:'继续'})).inherited,false);
  await f.post('/send',{text,method:'model'});
  assert.equal(f.judged[0].context.cwd,projects[1].path);
  assert.equal(f.judged[0].context.files,5);
  assert.equal(f.judged[0].previous,null);
  f.clients[1].emit({type:'message',text:'B-only'});
  f.clients[1].complete();
  const restored=await f.select('A');
  assert.equal(f.clients.length,2);
  assert.notEqual(restored.sessionId,a.sessionId);
  assert.equal(restored.threadId,ca.id);
  assert.deepEqual(restored.turns[0].messages,['A-only']);
  assert.equal(restored.turns.length,1);
  assert.equal(restored.access,'read-only');
  await f.post('/send',{sessionId:a.sessionId,text},400);
  await f.post('/send',{sessionId:b.sessionId,text},400);
  await f.post('/send',{text:'继续',method:'model'});
  assert.equal(f.judged.length,1);
  assert.deepEqual(f.sent.at(-1),{text:'继续',cwd:projects[0].path,effort:'high'});
  ca.complete();
  const again=await f.select('B');
  assert.deepEqual(again.turns[0].messages,['B-only']);
  assert.equal(again.threadId,f.clients[1].id);
});

test('returning to a writable project requires a fresh read-only session',async t=>{
  const f=await httpFixture(t);
  await f.select('A');
  await f.reconnect('workspace-write');
  const writable=f.clients.at(-1);
  assert.equal(writable.access,'workspace-write');
  await f.post('/send',{text});
  writable.complete();
  assert.equal((await f.select('B')).access,'read-only');
  assert.ok(writable.closed);
  const fresh=await f.select('A');
  assert.equal(fresh.access,'read-only');
  assert.deepEqual(fresh.turns,[]);
  assert.equal(fresh.threadId,null);
  await f.post('/send',{text});
  writable.emit({type:'message',text:'old write session'});
  writable.complete();
  const running=await f.state();
  assert.equal(running.busy,true);
  assert.deepEqual(running.turns[0].messages,[]);
});

test('only two other read-only threads remain cached, and manual selection discards prior history',async t=>{
  const f=await httpFixture(t);
  for (const id of ['A','B','C','D']) {
    await f.select(id);
    await f.post('/send',{text});
    f.clients.at(-1).complete();
  }
  assert.deepEqual(f.clients.map(c=>!!c.closed),[true,false,false,false]);
  const b=await f.select('B',false);
  assert.deepEqual(b.turns,[]);
  assert.ok(f.clients[1].closed);
  assert.ok(f.clients[3].closed);
  assert.equal(f.clients.length,5);
});

test('model routing runs once on send, never on preview, manual turns or short follow-ups',async t=>{
  const {env,session,send,stages,last}=await sessionFixture(t);
  assert.equal((await session.handle('/preview',{text,method:'model'})).effort,'low');
  assert.equal(env.judged.length,0);
  await send();
  assert.deepEqual(stages,['judging','starting','running']);
  assert.equal(env.judged.length,1);
  assert.equal(env.judged[0].text,text);
  assert.deepEqual(env.sent,[{text,effort:'high',cwd:projects[0].path}]);
  assert.equal(last().route.method,'model');
  const client=env.clients[0];
  client.complete();
  for (const [body,effort,method] of [
    [{text:'进度如何？'},'low','local'],
    [{text:'继续'},'high','inherited'],
    [{override:'max'},'max','manual'],
    [{method:'local'},'low','local']
  ]) {
    await send(body);
    assert.equal(last().route.method,method);
    assert.equal(env.sent.at(-1).effort,effort);
    client.complete();
  }
  assert.equal(env.judged.length,1);
});

test('invalid, unavailable and failed classifications fall back locally once, preserving impact floors',async t=>{
  const {env,send,last}=await sessionFixture(t,['low','medium','high']);
  const client=env.clients[0];
  for (const result of ['xhigh','ultra',null,Error('unavailable')]) {
    env.decide=async()=>{if (result instanceof Error) throw result; return result;};
    await send();
    assert.equal(last().route.method,'fallback');
    assert.equal(env.sent.at(-1).effort,'low');
    client.complete();
  }
  env.decide=async()=> 'low';
  await send({text:highImpact});
  assert.equal(last().route.method,'model');
  assert.equal(env.sent.at(-1).effort,'high');
  assert.equal(env.sent.length,5);
  assert.equal(env.judged.length,5);
});

test('models without low do not spend a separate classification request',async t=>{
  const {env,send,last}=await sessionFixture(t,['medium','high']);
  await send({text:highImpact});
  assert.equal(env.judged.length,0);
  assert.equal(last().route.method,'fallback');
  assert.equal(env.sent[0].effort,'high');
  env.clients[0].complete();
  await send({text:'1+1'});
  assert.equal(env.judged.length,0);
  assert.equal(env.sent[1].effort,'medium');
});

test('interrupt while judging prevents main request, retry, and inherited effort',async t=>{
  const {env,session,send,last}=await sessionFixture(t);
  env.decide=({signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
  });
  const pending=send();
  assert.equal(last().status,'judging');
  assert.equal(session.reusable(),false);
  await assert.rejects(send(),/重复发送/);
  await session.handle('/interrupt',{});
  await pending;
  assert.ok(env.judged[0].signal.aborted);
  assert.equal(last().status,'interrupted');
  assert.equal(env.sent.length,0);
  assert.equal(session.state.busy,false);
  assert.equal((await session.handle('/preview',{text:'继续'})).inherited,false);
});
