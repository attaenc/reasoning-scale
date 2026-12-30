'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { analyze } = require('../engine.js');

function run(args, input = '') {
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.cjs'), ...args], {
    input, encoding: 'utf8', timeout: 8000, windowsHide: true
  });
  assert.ifError(result.error);
  return result;
}

test('help and default report are readable without a JSON parser', () => {
  assert.match(run(['--help']).stdout, /推理刻度.*--project.*--json/s);
  const r = run(['请将 hello 翻译成中文']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /轻量.*判断依据.*下一步/s);
});

test('JSON agrees with the shared engine, accepts UTF-8 stdin and does not echo it', () => {
  const text = '请帮我排查订单服务 O_59891 中的并发写入错误。';
  const expected = analyze({ text, scope: 'question', priority: 'quality', options: {} });
  const r = run(['--priority', 'quality', '--json'], text + '\r\n');
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.doesNotMatch(r.stdout, /O_59891/);
  assert.deepEqual(JSON.parse(r.stdout), {
    ...expected, effort: ['low', 'medium', 'high', 'xhigh'][expected.level - 1]
  });
});

test('bad inputs fail on stderr without disclosing argument values', () => {
  for (const args of [[], ['--json'], ['--typo=O_59891'], ['--priority', 'O_59891', 'test'],
    ['test', '--project'], ['test', '--project', path.join(__dirname, 'O_59891')]]) {
    const r = run(args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.trim());
    assert.doesNotMatch(r.stderr, /O_59891|\bError\b/);
  }
  assert.equal(run(['--json'], 'A'.repeat(24001)).status, 2);
});

test('project mode skips sensitive files, dependencies and links, and does not run code', t => {
  const parent = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'effort-cli-'));
  t.after(() => {
    assert.equal(path.dirname(root), parent);
    assert.match(path.basename(root), /^effort-cli-\w{6}$/);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const folder = path.join(root, 'demo');
  fs.mkdirSync(folder);
  const project = ['--project', folder];
  assert.equal(run(project).status, 2);
  fs.mkdirSync(path.join(folder, 'node_modules'));
  fs.writeFileSync(path.join(folder, 'node_modules', 'dep.js'), 'const dep = 1;');
  fs.writeFileSync(path.join(folder, 'credentials.py'), 'private = 3');
  fs.writeFileSync(path.join(folder, 'main.js'), 'throw Error("O_59891");');
  fs.writeFileSync(path.join(root, 'outside.py'), 'outside = 1');
  const alias = path.join(folder, 'link');
  fs.symlinkSync(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const human = run(project);
  assert.equal(human.status, 0);
  assert.match(human.stdout, /1 个源码文件/);
  assert.doesNotMatch(human.stdout, /O_59891|effort-cli-/);
  assert.equal(JSON.parse(run([...project, '--json']).stdout).status, 'clarify');
  const r = run([...project, '--json', '修复登录接口并运行相关测试']);
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /O_59891|effort-cli-|main\.js/);
  assert.equal(run(['--project', alias]).status, 2);
});
