'use strict';

// Run explicitly with Windows node.exe. This exercises the installed Codex app
// server, the real route and the transport. Only the model endpoint is a stub.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { test } = require('node:test');
const { CodexTransport } = require('../codex/transport.cjs');
const { route, scanProject } = require('../codex/route.cjs');

const model = 'gpt-6.3-astra';
const cases = [
  ['1+1等于几？', 'low'],
  ['证明有无穷多个质数。', 'high'],
  ['2+3等于几？', 'low'],
];

function localProvider(received) {
  // No forwarding. Codex may also attempt non-inference background checks.
  // The same listener serves as a deny-only proxy for those destinations.
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/responses' ||
        req.headers.host !== '127.0.0.1:' + server.address().port ||
        req.headers.authorization || req.headers['x-api-key'] || req.headers.cookie) {
      res.writeHead(403).end();
      return;
    }
    try {
      const chunks = [];
      for await (const part of req) chunks.push(part);
      const raw = Buffer.concat(chunks);
      const body = JSON.parse(req.headers['content-encoding'] === 'zstd'
        ? require('node:zlib').zstdDecompressSync(raw).toString() : raw.toString());
      const n = received.length;
      received.push({ model: body.model, effort: body.reasoning?.effort,
        promptSeen: !!cases[n] && JSON.stringify(body.input).includes(cases[n][0]) });
      const reply = { id: 'msg_' + n, type: 'message', status: 'completed', role: 'assistant',
        content: [{ type:'output_text', text:'offline-reply-' + n, annotations: [] }] };
      const response = { id: 'resp_' + n, object: 'response', model };
      const events = [
        { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
        { type: 'response.output_item.added', output_index: 0, item: { ...reply, content: [], status: 'in_progress' } },
        { type: 'response.output_item.done', output_index: 0, item: reply },
        { type: 'response.completed', response: { ...response, status: 'completed', output: [reply],
          usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }
      ];
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      for (const [sequence_number, event] of events.entries()) {
        res.write('event: ' + event.type + '\ndata: ' + JSON.stringify({ sequence_number, ...event }) + '\n\n');
      }
      res.end();
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  server.on('connect', (_, socket) => socket.destroy());
  return server;
}

function isolate(root, base) {
  const temp = path.join(root, 'tmp'), home = path.join(root, 'codex-home');
  fs.mkdirSync(temp); fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, 'config.toml'), [
    'model = "' + model + '"',
    'model_provider = "loopback"',
    'model_reasoning_effort = "medium"',
    'cli_auth_credentials_store = "file"',
    'mcp_oauth_credentials_store = "file"',
    'check_for_update_on_startup = false',
    'sandbox_mode = "read-only"',
    'web_search = "disabled"',
    'chatgpt_base_url = "' + base + '/chatgpt"',
    '[model_providers.loopback]',
    'name = "Local test"',
    'base_url = "' + base + '/v1"',
    'wire_api = "responses"',
    'requires_openai_auth = false',
    'supports_websockets = false',
    'request_max_retries = 0', 'stream_max_retries = 0',
    '[analytics]', 'enabled = false',
    '[feedback]', 'enabled = false',
    '[features]', 'apps = false', 'memories = false', 'hooks = false',
    'enable_request_compression = false', ''
  ].join('\n'), { flag: 'wx' });

  // Do not spread process.env. No real home directory, session IDs or API keys.
  const win = process.env.SystemRoot;
  return {
    SystemRoot: win, windir: win, COMSPEC: path.join(win, 'System32', 'cmd.exe'),
    PATH: path.join(win,'System32') + ';' + win,
    LOCALAPPDATA: root, APPDATA: root, TEMP: temp, TMP: temp, HOME: root,
    USERPROFILE: root, XDG_CONFIG_HOME: root, CODEX_HOME: home,
    OPENAI_BASE_URL: base + '/v1', HTTPS_PROXY: base, HTTP_PROXY: base, ALL_PROXY: base,
    NO_PROXY: '127.0.0.1,localhost'
  };
}

test('Codex app-server · 同一个隔离线程的真实请求体 low → high → low，仅本机模拟响应', async () => {
  assert.equal(process.platform, 'win32', '请使用 Windows 的 node.exe 运行');
  const executable = process.argv[2] || execFileSync(path.join(process.env.SystemRoot,'System32','where.exe'),
    ['codex.exe'], {windowsHide:true, encoding:'utf8'}).trim().split(/\r?\n/)[0];
  assert.ok(path.isAbsolute(executable) && path.basename(executable).toLowerCase() === 'codex.exe');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'effort-local-'));
  const received = [], replies = [], threads = new Set(), turns = new Set();
  const server = localProvider(received);
  let client, closed, finish, timer;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const cwd = path.join(root,'work');
    fs.mkdirSync(cwd);
    fs.writeFileSync(path.join(cwd,'example.js'), 'const value = 42;\n');
    const context = await scanProject(cwd);
    assert.equal(context.files, 1);
    const env = isolate(root, base);
    client = new CodexTransport({
      executable, cwd, access:'read-only', timeoutMs:10000,
      spawnFn(file, args, opts) {
        const child = spawn(file, args, { ...opts, env, windowsHide:true, shell:false });
        closed = new Promise(resolve => child.once('close',resolve));
        return child;
      },
      onEvent(event) {
        if (event.type === 'message') replies.push(event.text);
        if (event.type === 'done') finish?.(event);
      }
    });
    const info = await client.connect();
    // Fail closed before any turn. A changed config, managed provider or
    // existing account must never silently route this test to another endpoint.
    const { config } = await client._call('config/read', {cwd, includeLayers:false});
    const auth = await client._call('account/read', {refreshToken:false});
    assert.ok(!auth.account && auth.requiresOpenaiAuth === false);
    assert.equal(config.model_provider, 'loopback');
    assert.equal(config.model_providers?.loopback?.base_url, base + '/v1');
    assert.equal(info.model, model);
    assert.equal(info.signedIn, true);
    assert.equal(received.length, 0);
    let previous;
    for (const [text, expected] of cases) {
      const next = route({ text, context, previous, efforts:info.efforts });
      assert.equal(next.effort, expected);
      const completion = new Promise(resolve => { finish = resolve; });
      const sent = await client.send({ text, effort:next.effort });
      threads.add(sent.threadId);
      turns.add(sent.turnId);
      timer = setTimeout(() => finish({status:'timeout'}), 12000);
      const done = await completion;
      clearTimeout(timer);
      assert.equal(done.status, 'completed', done.error);
      previous = next;
    }
    assert.equal(threads.size, 1);
    assert.equal(turns.size, cases.length);
    assert.deepEqual(received, cases.map(([,effort]) => ({ model, effort, promptSeen:true })));
    assert.deepEqual(replies, cases.map((_,i) => 'offline-reply-' + i));
  } finally {
    clearTimeout(timer);
    client?.close();
    if (closed) await closed;
    server.close(); server.closeAllConnections();
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.match(path.basename(root), /^effort-local-\w{6}$/);
    fs.rmSync(root, {recursive:true, force:true, maxRetries:5, retryDelay:200});
  }
});
