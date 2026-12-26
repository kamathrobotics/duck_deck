#!/bin/sh
# Rebuild ../tags-wasm.js, the AprilTag detector the page uses.
set -eu
cd "$(dirname "$0")"
# kornia-apriltag 0.2.0 needs two changes to run in a browser, made on a copy of it (the original is in
# cargo's registry once anything has fetched it): it times itself with `std::time::Instant`, which
# stops a browser build, and it keeps tag codes in a `usize`, 32 bits there, where 36h11 needs 36.
if [ ! -d target/kornia-apriltag ]; then
  source=$(ls -d "${CARGO_HOME:-$HOME/.cargo}"/registry/src/*/kornia-apriltag-0.2.0 | head -1)
  mkdir -p target && cp -R "$source" target/kornia-apriltag
  python3 - <<'PY'
from pathlib import Path
src=Path('target/kornia-apriltag/src')
def change(name,old,new):
    file=src/name
    code=file.read_text()
    assert old in code,(name,old)
    file.write_text(code.replace(old,new))
lib=(src/'lib.rs').read_text()
start=lib.index('        let mut t = std::time::Instant::now();')
end=lib.index('        };\n',start)+len('        };\n')
(src/'lib.rs').write_text(lib[:start]+'        let lap = |_: &mut u64| {};\n'+lib[end:])
for file in (src/'family').glob('tag*.rs'):
    file.write_text(file.read_text().replace('[usize;','[u64;'))
change('family/mod.rs','Vec<usize>','Vec<u64>')
for old,new in [('pub rcode: usize','pub rcode: u64'),('valid_codes: &[usize]','valid_codes: &[u64]'),
    ('observed_code: usize','observed_code: u64'),('(code >> shifts[i]) & chunk_mask','((code >> shifts[i]) as usize) & chunk_mask'),
    ('(observed_code >> self.shifts[i]) & self.chunk_mask','((observed_code >> self.shifts[i]) as usize) & self.chunk_mask'),
    ('let mut rcode = 0usize;','let mut rcode = 0u64;'),('mut rcode: usize','mut rcode: u64'),
    ('fn rotate_90(mut w: usize, num_bits: usize) -> usize','fn rotate_90(mut w: u64, num_bits: usize) -> u64'),
    ('w &= (1 << num_bits) - 1;','w &= (1u64 << num_bits) - 1;'),('| (w & l);','| (w & l as u64);')]:
    change('decoder.rs',old,new)
PY
fi
RUSTFLAGS='--cfg getrandom_backend="custom"' rustup run 1.94.0 cargo build --release --target wasm32-unknown-unknown "$@"
python3 - <<'PY'
import base64
from pathlib import Path
wasm=Path('target/wasm32-unknown-unknown/release/tags.wasm').read_bytes()
Path('../tags-wasm.js').write_text(f'// Built by tags/build.sh from kornia-apriltag (Apache-2.0).\nconst tagsWasm="{base64.b64encode(wasm).decode()}"\n')
PY
