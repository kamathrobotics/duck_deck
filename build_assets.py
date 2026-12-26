"""Build the static Workers site from the self-contained app."""
import json
import shutil
from pathlib import Path

root = Path(__file__).resolve().parent
out = root / 'dist'
out.mkdir(exist_ok=True)
files = ['style.css', 'app.js', 'actions.js', 'emotions.js', 'brain-wasm.js', 'tags-wasm.js', 'brain.js', 'scene.js', 'model.js', 'Anton.ttf',
         'LICENSE', 'NOTICE', 'OFL.txt', 'README.md']
files += [p.name for p in root.glob('*-LICENSE')]
files += [str(p.relative_to(root)) for p in (root / 'assets').glob('*.svg')]
files += [str(p.relative_to(root)) for p in (root / 'assets' / 'emotions').glob('*.wav')]
for name in files:
    (out / name).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(root / name, out / name)

# Split the large base64 strings at build time. Classic scripts execute in order.
worker, raw = (root / 'physics.js').read_text().split('\nconst physicsAssets=', 1)
assets = json.loads(raw.strip().removesuffix(';'))
parts = [worker + '\nconst physicsAssets={};\n']
for key, value in assets.items():
    if isinstance(value, str) and len(value) > 8000000:
        for i in range(0, len(value), 8000000):
            op = '+=' if i else '='
            parts.append(f'physicsAssets[{json.dumps(key)}]{op}{json.dumps(value[i:i+8000000])};')
    else:
        parts.append(f'physicsAssets[{json.dumps(key)}]={json.dumps(value)};')
scripts = ''
for i, part in enumerate(parts):
    name = f'physics-{i}.js'
    (out / name).write_text(part)
    scripts += f'<script src="{name}"></script>'

html = (root / 'index.html').read_text().replace('<script src="physics.js"></script>', scripts)
(out / 'index.html').write_text(html)
for path in out.rglob('*'):
    if path.stat().st_size > 25 * 1024**2:
        raise ValueError(f'Workers asset too large: {path}')
