/* Local project hints from a user-selected FileList. No paths or source text are persisted. */
(function (root, create) {
  if (typeof module === 'object' && module.exports) module.exports = create();
  else root.ProjectScanner = create();
})(globalThis, function () {
  'use strict';

  const MAX_ENTRIES = 50000;
  const MAX_FILES = 512;
  const MAX_FILE_BYTES = 512 * 1024;
  const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
  const READ_BUDGET_MS = 6000;
  const BATCH = 8;

  const extensions = new Map();
  for (const [language, suffixes] of Object.entries({
    JavaScript: 'js jsx mjs cjs', TypeScript: 'ts tsx mts cts', Vue: 'vue',
    Svelte: 'svelte', Astro: 'astro', HTML: 'html htm', CSS: 'css scss sass less',
    Python: 'py pyi pyw', Go: 'go', Rust: 'rs', Ruby: 'rb', PHP: 'php phtml',
    Java: 'java', Scala: 'scala', Kotlin: 'kt kts', Swift: 'swift', Dart: 'dart',
    C: 'c h', 'C++': 'cc cpp cxx hpp hxx hh', 'C#': 'cs csx razor',
    'Objective-C': 'm mm', 'F#': 'fs fsx', 'Visual Basic': 'vb vbs bas',
    SQL: 'sql', R: 'r', Julia: 'jl', Shell: 'sh bash zsh', PowerShell: 'ps1 psm1',
    Lua: 'lua', Perl: 'pl pm', Elixir: 'ex exs', Erlang: 'erl', Haskell: 'hs',
    Clojure: 'clj cljs', Solidity: 'sol', GDScript: 'gd', Arduino: 'ino',
    Verilog: 'v sv', VHDL: 'vhd vhdl', AutoLISP: 'lsp dcl', Zig: 'zig'
  })) {
    for (const ext of suffixes.split(' ')) extensions.set(ext, language);
  }

  const excludedDir = /^(?:\.|node_modules$|bower_components$|vendor$|third[-_]?party$|deps$|venv$|__pycache__$|__snapshots__$|pods$|deriveddata$|build$|dist$|out$|target$|bin$|obj$|coverage$|generated$|debug$|release$|cache$|logs?$|临时文件$|依赖包$|构建产物$)/i;
  const sensitive = /(?:credentials?|passwords?|passwd|secrets?|private[-_.]?keys?|api[-_.]?keys?|access[-_.]?tokens?|密钥|密码|凭据|私钥|(?:^|[._-])(?:env|tokens?|keys?|authdata|keystore)(?:[._-]|$))/i;
  const generated = /(?:\.(?:min|bundle|chunk|generated|designer|g|pb)\.|_pb2(?:_grpc)?\.py$|\.gen\.|^(?:jquery|vendor)(?:[-.\d]|$))/i;
  const manifest = /^(?:package\.json|pyproject\.toml|setup\.py|go\.mod|cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|composer\.json|pubspec\.yaml|package\.swift|gemfile|.+\.(?:csproj|fsproj|vcxproj))$/i;
  const container = /^(?:apps|packages|services|modules|libs|plugins|features|projects|应用|模块|服务|子项目|微服务|插件)$/i;
  const component = /^(?:frontend|backend|front-end|back-end|client|server|web|mobile|api|前端|后端|服务端|客户端|移动端)$/i;
  const testDir = /^(?:tests?|__tests__|specs?|e2e|integration_tests?|测试|单元测试|集成测试)$/i;
  const testName = /(?:^|[._-])(?:tests?|specs?|e2e)(?:[._-]|$)|测试/i;
  const camelTestName = /(?:Tests?(?:Case)?|Spec)\./;
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));

  function shouldSkipDirectory(name) {
    return !name || excludedDir.test(name) || sensitive.test(name);
  }

  function classify(file, rootName, manifests) {
    const relative = String(file.webkitRelativePath || file.name || '').replace(/\\/g, '/');
    if (!relative || relative.length > 4096) return;
    const parts = relative.split('/');
    const name = parts.pop();
    if (!name || name.startsWith('.') || sensitive.test(name) || generated.test(name)) return;
    if (parts.length > 128 || parts.some(shouldSkipDirectory)) return;
    if (parts[0] === rootName) parts.shift();
    if (manifest.test(name)) manifests.add(parts.join('/'));
    const dot = name.lastIndexOf('.');
    const language = dot > 0 ? extensions.get(name.slice(dot + 1).toLowerCase()) : undefined;
    if (!language) return;
    const isTest = parts.some(p => testDir.test(p)) || testName.test(name) || camelTestName.test(name);
    return { file, parts, language, isTest };
  }

  // Prefer a real nested project boundary. Otherwise use only explicit groups
  // near the root, so folders such as src/utils and src/models don't inflate counts.
  function moduleName(parts, manifests) {
    if (testDir.test(parts[0])) return '';
    let path = '';
    let nearest = '';
    for (const part of parts) {
      path = path ? path + '/' + part : part;
      if (manifests.has(path)) nearest = path;
    }
    if (nearest) return nearest;
    const first = /^(?:src|source|源码)$/i.test(parts[0]) ? 1 : 0;
    if (container.test(parts[first]) && parts[first + 1]) return parts.slice(0, first + 2).join('/');
    if (component.test(parts[first])) return parts.slice(0, first + 1).join('/');
    return '';
  }

  // -1 means excluded binary/minified data. -2 means unreadable.
  async function countLines(file) {
    try {
      let text;
      if (typeof file.arrayBuffer === 'function') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.length > MAX_FILE_BYTES) return -2;
        const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
          : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
        if (encoding === 'utf-8' && bytes.includes(0)) return -1;
        text = new TextDecoder(encoding).decode(bytes);
      } else {
        text = await file.text();
      }
      if (text.length > MAX_FILE_BYTES) return -2;
      if (/[\x00-\x08\x0E-\x1F]/.test(text)) return -1;
      const lines = /\S[^\n\r]*/g;
      let count = 0, line;
      while ((line = lines.exec(text))) {
        if (line[0].length > 16384) return -1;
        count++;
      }
      return count;
    } catch (_) {
      return -2;
    }
  }

  async function scan(fileList, onProgress) {
    const progress = typeof onProgress === 'function' ? onProgress : () => {};
    const total = fileList ? fileList.length : 0;
    const limit = Math.min(total, MAX_ENTRIES);
    const first = String(fileList?.[0]?.webkitRelativePath || '').replace(/\\/g, '/');
    const root = first.includes('/') ? first.split('/')[0] : '';
    const manifests = new Set();
    const candidates = [];
    progress(0);
    for (let i = 0; i < limit; i++) {
      const entry = classify(fileList[i], root, manifests);
      if (entry) candidates.push(entry);
      if ((i + 1) % 1500 === 0) {
        progress(0.2 * (i + 1) / limit);
        await tick();
      }
    }
    progress(0.2);

    // Spread reads across the directory order. The file count and module hints
    // still use all eligible paths, even when line counting has to be sampled.
    const readable = [];
    for (const entry of candidates) {
      // CLI entries may lazily stat the file. A removed or inaccessible source
      // should not prevent other files in the folder from being assessed.
      try {
        entry.bytes = entry.file.size ?? MAX_FILE_BYTES;
        if (entry.bytes >= 0 && entry.bytes <= MAX_FILE_BYTES) readable.push(entry);
      } catch (_) {
        // Retain the name-based hints only. sampled will flag the partial count.
      }
    }
    const selected = [];
    let budget = MAX_TOTAL_BYTES;
    const sampleSize = Math.min(MAX_FILES, readable.length);
    for (let i = 0; i < sampleSize; i++) {
      const entry = readable[Math.floor((i + 0.5) * readable.length / sampleSize)];
      if (entry.bytes > budget) continue;
      selected.push(entry);
      budget -= entry.bytes;
    }

    const deadline = Date.now() + READ_BUDGET_MS;
    let readFiles = 0, lines = 0;
    for (let i = 0; i < selected.length; i += BATCH) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const batch = selected.slice(i, i + BATCH);
      let timer;
      const results = await Promise.race([
        Promise.all(batch.map(entry => countLines(entry.file))),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), remaining); })
      ]);
      clearTimeout(timer);
      if (!results) break;
      results.forEach((n, index) => {
        if (n === -1) batch[index].exclude = true;
        if (n >= 0) {
          readFiles++;
          lines += n;
        }
      });
      progress(0.2 + 0.75 * (i + batch.length) / selected.length);
    }

    const counts = new Map(), groups = new Set();
    let files = 0, tests = false;
    for (const entry of candidates) {
      if (entry.exclude) continue;
      files++;
      counts.set(entry.language, (counts.get(entry.language) || 0) + 1);
      if (entry.isTest) tests = true;
      const group = moduleName(entry.parts, manifests);
      if (group) groups.add(group);
    }
    const modules = files ? Math.max(1, groups.size) : 0;
    const languages = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
    const sampled = readFiles < files || total > limit;
    const summary = files
      ? files + ' 个源码文件，' + (sampled ? '抽读 ' + readFiles + ' 个文件共 ' : '') +
        lines + ' 个非空行，约 ' + modules + ' 个模块，' + (tests ? '发现测试文件' : '未识别到测试文件')
      : '未识别到可分析的源码文件';
    progress(1);
    return {
      name: root || '本地项目', files, lines, modules, languages, tests, summary,
      skipped: limit - files, sampled, readFiles, candidates: candidates.length, truncated: total - limit
    };
  }

  return Object.freeze({ scan, shouldSkipDirectory, MAX_ENTRIES });
});
