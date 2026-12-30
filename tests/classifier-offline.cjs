'use strict';

// Explicit Windows-only integration test. Use an empty CODEX_HOME and loopback
// provider; do not inherit the invoking account, session, tokens or ChatGPT URL.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const {spawn,execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {classify,ROUTER_PROMPT} = require('../codex/classifier.cjs');
const {createSession} = require('../codex/server.cjs');
const {CodexTransport} = require('../codex/transport.cjs');

function mockProvider(requests) {
  const server=http.createServer(async (req,res)=>{
    if (req.method !== 'POST' || req.url !== '/v1/responses' ||
        req.headers.host !== '127.0.0.1:'+server.address().port ||
        req.headers.authorization || req.headers['x-api-key'] || req.headers.cookie) {
      res.writeHead(403).end(); return;
    }
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const raw=Buffer.concat(chunks);
    const body=JSON.parse(req.headers['content-encoding']==='zstd'
      ? require('node:zlib').zstdDecompressSync(raw).toString() : raw.toString());
    requests.push(body);
    const item = {id:'msg_route',type:'message',status:'completed',role:'assistant',
      content:[{type:'output_text',text:'3',annotations:[]}]};
    const response = {id:'resp_route',object:'response',model:body.model};
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    [
      {type:'response.created',response:{...response,status:'in_progress',output:[]}},
      {type:'response.output_item.added',output_index:0,item:{...item,status:'in_progress',content:[]}},
      {type:'response.output_item.done',output_index:0,item},
      {type:'response.completed',response:{...response,status:'completed',output:[item],
        usage:{input_tokens:1,output_tokens:1,total_tokens:2}}}
    ].forEach((event,sequence_number)=>{
      res.write('event: '+event.type+'\ndata: '+JSON.stringify({...event,sequence_number})+'\n\n');
    });
    res.end();
  });
  server.on('connect',(_,socket)=>socket.destroy());
  return server;
}

test('真实 Codex 临时线程只把独立提示词和短任务投递到无凭据的本机模拟端点', async ()=>{
  assert.equal(process.platform,'win32','使用 Windows node.exe 运行');
  const win=process.env.SystemRoot;
  const executable=process.argv[2] || execFileSync(path.join(win,'System32','where.exe'),
    ['codex.exe'],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/)[0];
  assert.ok(path.isAbsolute(executable) && path.basename(executable).toLowerCase()==='codex.exe');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'router-offline-'));
  const requests=[];
  const server=mockProvider(requests);
  let closed, emptyDir, session, timer;
  const exits=[];
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port;
    const home=path.join(root,'home'),tmp=path.join(root,'tmp');
    fs.mkdirSync(home); fs.mkdirSync(tmp);
    fs.writeFileSync(path.join(home,'AGENTS.md'),'DO_NOT_INCLUDE_PRIVATE_INSTRUCTIONS');
    fs.writeFileSync(path.join(home,'config.toml'),[
      'model = "gpt-6.3-astra"', 'model_provider = "isolated_mock"',
      'model_reasoning_effort = "ultra"', 'sandbox_mode = "read-only"',
      'web_search = "disabled"', 'check_for_update_on_startup = false',
      'cli_auth_credentials_store = "file"', 'mcp_oauth_credentials_store = "file"',
      'chatgpt_base_url = "'+base+'/chatgpt"', '[model_providers.isolated_mock]',
      'name = "Local"', 'base_url = "'+base+'/v1"', 'wire_api = "responses"',
      'requires_openai_auth = false', 'supports_websockets = false',
      'request_max_retries = 0', 'stream_max_retries = 0',
      '[analytics]', 'enabled = false','[feedback]', 'enabled = false',
      '[features]', 'apps = false', 'memories = false', 'hooks = false'
    ].join('\n'));
    const env={
      SystemRoot:win,windir:win,COMSPEC:path.join(win,'System32','cmd.exe'),
      PATH:path.join(win,'System32')+';'+win,LOCALAPPDATA:root,APPDATA:root,
      TEMP:tmp,TMP:tmp,HOME:root,USERPROFILE:root,XDG_CONFIG_HOME:root,CODEX_HOME:home,
      OPENAI_BASE_URL:base+'/v1',HTTP_PROXY:base,HTTPS_PROXY:base,ALL_PROXY:base,
      NO_PROXY:'127.0.0.1,localhost'
    };
    const text='证明有无穷多个质数';
    const effort=await classify({
      executable,text,context:{files:50,modules:2,secret:'PROJECT_PRIVATE'},
      previous:{effort:'low',text:'CHAT_PRIVATE'},
      spawnFn(exe,args,opts) {
        assert.equal(exe,executable);
        emptyDir=opts.cwd;
        assert.equal(path.dirname(emptyDir),path.resolve(os.tmpdir()));
        assert.deepEqual(fs.readdirSync(emptyDir),[]);
        const child=spawn(exe,args,{...opts,env,windowsHide:true,shell:false});
        closed=new Promise(resolve=>child.once('close',resolve));
        return child;
      }
    });
    assert.equal(effort,'high');
    assert.equal(requests.length,1);
    const [body]=requests;
    assert.equal(body.reasoning.effort,'low');
    assert.equal((body.tools||[]).length,0);
    assert.equal(body.store,false);
    assert.deepEqual(body.input.map(i=>i.role),['developer','user']);
    assert.equal(body.input[0].content[0].text,ROUTER_PROMPT);
    assert.deepEqual(JSON.parse(body.input[1].content[0].text),{task:text,files:50,modules:2,previous:1});
    assert.doesNotMatch(JSON.stringify(body.input),/PRIVATE|AGENTS\.md/);

    // Exercise both real app-server processes together. The judge returns 3
    // for a task the local rules would classify as low.
    const cwd=path.join(root,'work');
    fs.mkdirSync(cwd);
    const spawnFn=(exe,args,opts)=>{
      assert.equal(exe,executable);
      const child=spawn(exe,args,{...opts,env,windowsHide:true,shell:false});
      exits.push(new Promise(resolve=>child.once('close',resolve)));
      return child;
    };
    let finish;
    const complete=new Promise((resolve,reject)=>{
      finish=resolve;timer=setTimeout(()=>reject(Error('两段请求超时')),15000);
    });
    session=createSession({executable,cwd,
      Transport:class extends CodexTransport {
        constructor(options){super({...options,spawnFn});}
      },
      judge:opts=>classify({...opts,spawnFn}),
      notify:event=>{if(event.state?.turns.length&&!event.state.busy)finish(event.state.turns.at(-1));}
    });
    await session.start();
    const task='把以下文字原样转成大写：'+'a'.repeat(500)+'MIDDLE_MARK'+'b'.repeat(200);
    const data={text:task,method:'model'};
    assert.notEqual((await session.handle('/preview',data)).effort,'high');
    assert.equal(requests.length,1);
    await session.handle('/send',data);
    const turn=await complete;
    assert.equal(turn.status,'completed');
    assert.equal(turn.route.method,'model');
    assert.equal(turn.route.effort,'high');
    assert.deepEqual(requests.slice(1).map(r=>r.reasoning.effort),['low','high']);
    assert.equal(requests[1].input[0].content[0].text,ROUTER_PROMPT);
    assert.doesNotMatch(JSON.stringify(requests[1].input),/MIDDLE_MARK/);
    assert.ok(requests[2].input.some(i=>i.role==='user'&&i.content?.some(part=>part.text===task)));
    assert.ok(!JSON.stringify(requests[2].input).includes(ROUTER_PROMPT));
  } finally {
    clearTimeout(timer);
    session?.close();
    await Promise.all(exits);
    if (closed) await closed;
    server.close(); server.closeAllConnections();
    assert.equal(path.dirname(root),path.resolve(os.tmpdir()));
    assert.match(path.basename(root),/^router-offline-\w{6}$/);
    fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
});
