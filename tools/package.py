"""Zip the verified release with sources, using an explicit allowlist."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
files = [
    'README.md', 'README.en.md', 'docs/guide.zh-CN.md', '.gitattributes', '.gitignore',
    'app.js', 'engine.js', 'project.js', 'index.html', 'style.css',
    'logo.svg', 'cli.cjs', 'dist/推理刻度.exe', 'dist/推理刻度.html',
    'tools/build.py', 'tools/build-icon.cjs', 'tools/build-launcher.sh',
    'tools/Launcher.cs', 'tools/logo.ico', 'tools/package.py',
    'tools/test-runtime.cjs', 'tools/verify-launcher.ps1', 'tools/screens.cjs',
    'tests/cli.test.cjs', 'tests/engine.test.cjs', 'tests/project.test.cjs', 'tests/ui.cjs',
    'dist/推理刻度-Codex自动版.exe', 'dist/auto.cjs', 'dist/低开销推理提示词.txt',
    'tools/bundle-codex.py', 'tools/CodexLauncher.cs', 'tools/CodexPopup.cs', 'tools/build-codex.sh',
    'codex/popup.html', 'codex/popup.js', 'codex/popup.css',
    'codex/classifier.cjs', 'codex/prompts.json', 'codex/active-project.cjs', 'codex/catalog.cjs',
    'tests/active-project.test.cjs', 'tests/classifier.test.cjs', 'tests/classifier-offline.cjs', 'tests/follow.test.cjs',
    'tests/catalog.test.cjs', 'tests/projects-ui.cjs',
    'codex/route.cjs', 'codex/server.cjs', 'codex/transport.cjs',
    'tests/codex-offline.cjs', 'tests/codex-ui.cjs',
    'tests/route.test.cjs', 'tests/transport.test.cjs',
    'dist/推理刻度-原生助手.exe', 'dist/native.cjs',
    'dist/原生状态条.png','dist/本地即时答案.png','dist/浮窗预览.png',
    'codex/native.cjs','codex/instant.cjs',
    'tools/NativePill.cs','tools/NativeAssistant.cs','tools/NativeControls.cs','tools/build-native.sh',
    'tests/NativeTests.cs','tests/native.test.cjs','tests/instant.test.cjs',
]
out = root / 'dist' / '推理刻度-完整包.zip'
with ZipFile(out, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for file in files:
        archive.write(root / file, '推理刻度/' + file)
with ZipFile(out) as archive:
    assert not archive.testzip()
    for file in files:
        assert archive.read('推理刻度/' + file) == (root / file).read_bytes()
print(out, len(files), 'files verified')
