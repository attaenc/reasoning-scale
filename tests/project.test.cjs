'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { File } = require('node:buffer');
const scanner = require('../project.js');
const { scan } = scanner;

function source(relative, text = 'const n = 1') {
  const file = new File([text], relative.split('/').at(-1));
  Object.defineProperty(file, 'webkitRelativePath', { value: '示例工程/' + relative });
  return file;
}

function entry(relative, size, text) {
  return { webkitRelativePath: '离线工程/' + relative, name: relative.split('/').at(-1), size, text };
}

test('browser global, FileList-like input, progress and no retained content', async () => {
  const browser = vm.createContext({ TextDecoder, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(require.resolve('../project.js'), 'utf8'), browser);
  const progress = [];
  const result = await browser.ProjectScanner.scan({
    0: source('src/app.ts', '  \nconst label = "private content";\r\n\t\rnext();\n'),
    1: source('src/util.ts', '   export {};\n'),
    2: source('src/styles.css', 'body { color: red; }\n'),
    3: source('docs/readme.md'),
    length: 4
  }, value => progress.push(value));
  assert.equal(result.name, '示例工程');
  assert.equal(result.files, 3);
  assert.equal(result.lines, 4);
  assert.equal(result.modules, 1);
  assert.equal(result.tests, false);
  assert.equal(result.skipped, 1);
  assert.equal(result.sampled, false);
  assert.deepEqual(Array.from(result.languages), ['TypeScript', 'CSS']);
  assert.doesNotMatch(JSON.stringify(result), /private content|app\.ts|src\//);
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((v, i) => v >= 0 && v <= 1 && (!i || v >= progress[i - 1])));
});

test('dependencies, generated code, hidden entries, credentials, and manifests are never read', async () => {
  let reads = 0;
  const ignored = [
    '.git/entry.js', 'src/.local/demo.go', '.env.ts', 'api_key.py', 'credentials.js',
    'test-credentials-dev.ts', 'privateKey.cpp', 'secrets/src/app.js', 'config/密钥.py',
    'node_modules/lib/index.js', 'vendor/test.php', 'target/debug/main.rs', 'build/app.js',
    'out/App.java', 'dist/index.js', 'generated/api.ts', 'third-party/pkg/init.c',
    'src/app.min.js', 'style.bundle.css', 'pkg/client.pb.go', 'src/a.g.cs',
    'src/a.generated.ts', 'images/hero.png', 'test.zip', 'data.json', 'package.json',
    'nested/pom.xml', 'src/secret.rb', 'src/lib.js.map'
  ].map(name => entry(name, 12, async () => { reads++; return 'forbidden'; }));
  const result = await scan([...ignored, source('main.py')]);
  assert.equal(reads, 0);
  assert.equal(result.files, 1);
  assert.equal(result.skipped, ignored.length);
  assert.equal(result.modules, 1);
  assert.equal(result.sampled, false);
  assert.deepEqual(result.languages, ['Python']);
  assert.ok(scanner.shouldSkipDirectory('node_modules'));
  assert.ok(scanner.shouldSkipDirectory('.ssh'));
  assert.ok(!scanner.shouldSkipDirectory('src'));
});

test('manifest roots and explicit workspace directories count as modules, plain folders do not', async () => {
  const paths = [
    'package.json', 'packages/ui/src/Button.tsx', 'packages/ui/package.json',
    'packages/ui/src/button.spec.ts', 'packages/common/index.ts', 'src/utils/hash.ts',
    'src/models/log.ts', 'src/index.ts', 'core/src/main/Foo.java', 'core/pom.xml',
    'core/src/test/FooTest.java', 'tests/integration.js'
  ];
  const result = await scan(paths.map(p => source(p)));
  assert.equal(result.modules, 3);
  assert.equal(result.files, 9);
  assert.equal(result.tests, true);
  const chinese = await scan([
    source('前端/界面.vue'), source('后端/服务.py'), source('后端/单元测试/测试.py')
  ]);
  assert.equal(chinese.modules, 2);
  assert.equal(chinese.tests, true);
  const single = await scan(Array.from({ length: 50 }, (_, i) => source('src/' + i + '/util.js')));
  assert.equal(single.modules, 1);
});

test('test markers cover several naming conventions without matching arbitrary suffixes', async () => {
  for (const name of ['test_calc.py', 'main_test.go', 'CalcTest.java', 'UserTests.cs',
    'tests/feature.php', 'src/__tests__/widget.ts', 'app.spec.js', 'user_test.dart', '契约测试.ts']) {
    assert.equal((await scan([source(name)])).tests, true, name);
  }
  for (const name of ['Latest.js', 'contest.py', 'protest.php', 'testingHelpers.go', 'aspects.cs']) {
    assert.equal((await scan([source(name)])).tests, false, name);
  }
});

test('ignore renamed binaries and compacted files, handle UTF-16 BOM, CRLF and empty lines', async () => {
  const result = await scan([
    source('data.cpp', new Uint8Array([0, 12, 0, 255])),
    source('app.js', 's'.repeat(30000)),
    source('工程.ps1', Buffer.from('\uFEFF输出\r\n \t\r\n中文\r\n', 'utf16le')),
    source('normal.py', '\n\t\npass\n')
  ]);
  assert.equal(result.files, 2);
  assert.equal(result.skipped, 2);
  assert.equal(result.lines, 3);
  assert.equal(result.sampled, false);
  assert.ok(!result.languages.includes('C++'));
});

test('oversized and unreadable sources contribute only metadata, no extrapolation', async () => {
  let reads = 0;
  const result = await scan([
    entry('lib/main.ts', 800000, async () => { reads++; return 'oversized'; }),
    entry('src/other.sql', 50, async () => { throw new Error('Access denied'); }),
    { name: 'gone.js', get size() { throw new Error('Deleted'); } },
    entry('src/x.py', 5, async () => '1\n2')
  ]);
  assert.equal(result.files, 4);
  assert.equal(result.readFiles, 1);
  assert.equal(result.lines, 2);
  assert.equal(result.sampled, true);
  assert.match(result.summary, /抽读/);
  assert.equal(reads, 0);
});

test('both file and byte budgets cap reads, metadata is still counted', async () => {
  for (const [n, bytes, cap] of [[620, 100, 512], [60, 512 * 1024, 24]]) {
    let calls = 0;
    const result = await scan(Array.from({ length: n }, (_, i) =>
      entry('src/i' + i + '.js', bytes, async () => { calls++; return 'a\nb'; })));
    assert.equal(calls, cap);
    assert.equal(result.readFiles, cap);
    assert.equal(result.lines, cap * 2);
    assert.equal(result.files, n);
    assert.equal(result.skipped, 0);
    assert.equal(result.sampled, true);
  }
});

test('empty selection, unsupported projects and plain standalone file', async () => {
  for (const selection of [[], undefined, [source('readme.txt'), source('model.step')]]) {
    const result = await scan(selection);
    assert.equal(result.files, 0);
    assert.equal(result.modules, 0);
    assert.equal(result.lines, 0);
    assert.equal(result.sampled, false);
  }
  const plain = await scan([new File(['x\n'], 'main.rs')]);
  assert.deepEqual(plain.languages, ['Rust']);
  assert.equal(plain.lines, 1);
});

test('traversal limit prevents walking the entire contents of huge inputs', async () => {
  const input = Array(scanner.MAX_ENTRIES + 10).fill(source('data.png'));
  input[0] = source('main.cs');
  const result = await scan(input);
  assert.equal(result.files, 1);
  assert.equal(result.truncated, 10);
  assert.equal(result.skipped, scanner.MAX_ENTRIES - 1);
  assert.equal(result.sampled, true);
});
