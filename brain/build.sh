#!/bin/sh
# Rebuild ../brain-wasm.js from the robot source in ../../../microduck. Run after a change there.
# It builds the released firmware (`main`), whatever is checked out. FIRMWARE=<branch> builds another.
set -eu
cd "$(dirname "$0")"
ref=${FIRMWARE:-main}
# A copy of that ref beside a copy of this crate, so the relative paths hold. `tar -m` dates the
# files now, so cargo sees a change of ref.
tree=target/firmware
rm -rf "$tree"
mkdir -p "$tree/microduck" "$tree/a/b/brain"
git -C ../../../microduck archive "$ref" | tar -xmf - -C "$tree/microduck"
cp -R Cargo.toml Cargo.lock build.rs src "$tree/a/b/brain"
CARGO_TARGET_DIR="$PWD/target" rustup run 1.94.0 cargo build --release --target wasm32-unknown-unknown \
  --manifest-path "$tree/a/b/brain/Cargo.toml"
FIRMWARE="$ref" python3 - <<'PY'
import base64,os,subprocess
from pathlib import Path
wasm=Path('target/wasm32-unknown-unknown/release/brain.wasm').read_bytes()
rev=subprocess.check_output(['git','-C','../../../microduck','log','-1','--format=%h %cs',os.environ['FIRMWARE']],text=True).strip()
Path('../brain-wasm.js').write_text(f'// Built by brain/build.sh from pollen-robotics/microduck {rev} (Apache-2.0).\nconst brainWasm="{base64.b64encode(wasm).decode()}"\n')
PY
