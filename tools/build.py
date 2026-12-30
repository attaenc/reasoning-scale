"""Create the self-contained offline edition. No runtime assets are fetched."""
from base64 import b64encode
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
DIST.mkdir(exist_ok=True)

def load(name):
    return (ROOT / name).read_text(encoding='utf-8')

html = load('index.html')
logo = 'data:image/svg+xml;base64,' + b64encode((ROOT / 'logo.svg').read_bytes()).decode('ascii')
html = html.replace('"logo.svg"', '"' + logo + '"')
html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + load('style.css') + '\n</style>')
for src in ['engine.js', 'project.js', 'app.js']:
    js = load(src)
    assert '</script' not in js.lower()
    html = html.replace(f'<script src="{src}"></script>', '<script>\n' + js + '\n</script>')
assert '<script src=' not in html
target = DIST / '推理刻度.html'
target.write_text(html, encoding='utf-8')
print(target, target.stat().st_size)
