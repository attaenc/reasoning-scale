'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { scanProject, route } = require('../codex/route.cjs');
const { analyze } = require('../engine.js');

const issue = '排查生产环境中偶发重复扣款的根因。';
const migration = '设计跨地域的分布式数据库在线迁移方案。涉及 12 个微服务，要求零停机、数据强一致，需证明切换过程的正确性，分析网络分区与并发写入风险，给出灰度、回滚和故障演练方案。';
const full = ['low','medium','high','xhigh','max','ultra','persistent'];

test('all automatic tiers are mapped without changing the underlying local assessment', () => {
  const context = { files: 150, lines: 10000, modules: 5, languages: ['Go'], tests: true };
  for (const [text, effort] of [
    ['1+1 等于几？','low'], ['写一个脚本，合并多个 CSV 并去重。','medium'], [issue,'high'], [migration,'xhigh']
  ]) {
    const actual = route({ text, context, efforts:full });
    assert.equal(actual.effort, effort);
    assert.equal(actual.inherited, false);
    assert.ok(actual.note && !actual.note.includes('\n'));
    const analysis = analyze({text,context,scope:'project',priority:'balanced'});
    for (const key of Object.keys(analysis)) assert.deepEqual(actual[key],analysis[key]);
  }
});

test('terse continuations reuse prior effort, but not the raw prompt', () => {
  let previous = route({ text:issue+'工单编号 PRIVATE_1247。' });
  for (const text of ['继续','接着做吧','修复上面的问题','好的，继续。','Keep going!','Please proceed.']) {
    previous = route({text,previous});
    assert.equal(previous.effort,'high');
    assert.equal(previous.inherited,true);
    assert.ok(previous.needsVerification);
    assert.match(previous.note,/核验/);
    assert.doesNotMatch(JSON.stringify(previous),/PRIVATE_1247/);
  }
  const fresh = route({ text:'继续把“下午好”翻译成英语。', previous });
  assert.equal(fresh.effort,'low');
  assert.equal(fresh.inherited,false);
  assert.equal(route({text:'继续', previous:fresh}).effort,'low');
});

test('progress and recap requests are brief, and a subsequent continuation resumes the task', () => {
  let previous = route({ text:migration });
  for (const text of ['进度如何？','用一句话总结上面的内容','现在做到哪一步了？','完成了吗？','Status update?', 'Summarize it.']) {
    previous = route({text,previous});
    assert.equal(previous.effort,'low');
    assert.equal(previous.inherited,false);
    assert.equal(previous.continuationEffort,'xhigh');
  }
  assert.equal(route({text:'继续', previous}).effort,'xhigh');
  const mixed = route({ text:'简要总结进展，然后删除所有生产环境的数据库记录。', previous });
  assert.equal(mixed.effort,'high');
  assert.ok(mixed.needsVerification);
});

test('clarification starts low unless a high impact operation also needs verification', () => {
  for (const text of ['继续','接着做吧','帮我优化一下这个项目。','请分析附件：a.pdf']) {
    const r = route({text});
    assert.equal(r.effort,'low');
    assert.match(r.note,/澄清/);
    assert.equal(r.inherited,false);
  }
  const r = route({text:'执行删除生产库的操作，未提供数据库表名。'});
  assert.equal(r.status,'clarify');
  assert.equal(r.effort,'high');
  assert.equal(r.needsVerification,true);
  assert.match(r.note,/核验/);
  assert.match(r.checks.join(),/备份|恢复/);
});

test('only explicit supported overrides can cross the automatic ceiling', () => {
  for (const override of full.slice(0,-1)) {
    const previous = route({text:'1+1',efforts:full,override});
    assert.equal(previous.effort,override);
    assert.equal(previous.inherited,false);
    const next = route({text:'继续',previous,efforts:full});
    assert.equal(next.effort,['max','ultra'].includes(override) ? 'xhigh' : override);
  }
  assert.throws(() => route({text:'a',override:'persistent',efforts:full}),/手动档位/);
  assert.throws(() => route({text:'1+1',efforts:[]}),/不支持/);
  assert.equal(route({text:'1+1',efforts:['high','max']}).effort,'high');
  assert.throws(() => route({text:'1+1',efforts:['max','ultra']}),/不支持/);
  assert.throws(() => route({text:issue,priority:'other'}),/偏好/);
  const r = route({text:migration,efforts:[{reasoningEffort:'high'},{reasoningEffort:'low'}]});
  assert.equal(r.effort,'high');
  assert.match(r.note,/已降至 high/);
});

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'effort-route-'));
  t.after(() => {
    assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));
    assert.match(path.basename(dir), /^effort-route-\w{6}$/);
    fs.rmSync(dir, {recursive:true,force:true});
  });
  return dir;
}

test('local scan handles Unicode, detached projects, private files, aliases and oversized samples', async t => {
  const tmp = fixture(t);
  const root = path.join(tmp,'项目 示例');
  const add = (file,content='ignored') => {
    const full = path.join(root,file);
    fs.mkdirSync(path.dirname(full), {recursive:true});
    fs.writeFileSync(full,content);
  };
  add('frontend/main.ts','throw Error("PRIVATE_TAG");\n\n// end\n');
  add('backend/tests/check.py','print("not run")\n');
  for (const file of ['.env','node_modules/package/third.js','build/output.go','vendor/package.js',
    'credentials.py','api-keys.js','keys/secret.js','dist/index.js','.git/ignored.js','秘密/密钥.py']) add(file);
  const outside = path.join(tmp,'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside,'hidden.rb'),'private');
  const alias = path.join(root,'linked');
  fs.symlinkSync(outside,alias,process.platform === 'win32' ? 'junction':'dir');
  fs.linkSync(path.join(outside,'hidden.rb'),path.join(root,'hardlinked.rb'));
  const result = await scanProject(root);
  assert.equal(result.lines,3);
  assert.equal(result.modules,2);
  assert.deepEqual(result.languages,['Python','TypeScript']);
  assert.ok(result.tests);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_TAG|main.ts|check.py|项目 示例|effort-route-/);
  add('large.sql','x'.repeat(600000));
  const limited = await scanProject(root);
  assert.equal(limited.lines,3);
  assert.equal(limited.sampled,true);
  assert.match(limited.summary,/抽读/);
  for (const invalid of [alias, path.join(root,'node_modules','package'), path.join(root,'unknown'),path.join(root,'build')]) {
    assert.equal((await scanProject(invalid)).files,0);
  }
});

test('invalid roots and personal directories return a non-sensitive, usable fallback', async () => {
  for (const dir of ['', null, path.parse(process.cwd()).root,os.homedir(),path.dirname(os.homedir()),'\\\\network\\directory']) {
    const result = await scanProject(dir);
    assert.equal(result.files,0);
    assert.equal(result.lines,0);
    assert.deepEqual(result.languages,[]);
    assert.equal(route({text:'1+1',context:result}).effort,'low');
  }
});
