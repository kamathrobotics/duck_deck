#!/bin/sh
# Rebuild ../brain-wasm.js from the robot source in ../upstream/microduck. Run after a change there.
# It builds the firmware commit that the submodule pins. FIRMWARE=<ref> builds another.
set -eu
cd "$(dirname "$0")"
ref=${FIRMWARE:-HEAD}
# A copy of that ref next to a copy of this crate, so the relative paths hold. `tar -m` dates the
# files now, so cargo sees a change of ref.
tree=target/firmware
rm -rf "$tree"
mkdir -p "$tree/upstream/microduck" "$tree/brain"
git -C ../upstream/microduck archive "$ref" | tar -xmf - -C "$tree/upstream/microduck"
cp -R Cargo.toml Cargo.lock build.rs src "$tree/brain"
CARGO_TARGET_DIR="$PWD/target" rustup run 1.94.0 cargo build --release --target wasm32-unknown-unknown \
  --manifest-path "$tree/brain/Cargo.toml"
FIRMWARE="$ref" python3 - <<'PY'
import base64,os,subprocess
from pathlib import Path
wasm=Path('target/wasm32-unknown-unknown/release/brain.wasm').read_bytes()
rev=subprocess.check_output(['git','-C','../upstream/microduck','log','-1','--format=%h %cs',os.environ['FIRMWARE']],text=True).strip()
Path('../brain-wasm.js').write_text(f'// Built by brain/build.sh from pollen-robotics/microduck {rev} (Apache-2.0).\nconst brainWasm="{base64.b64encode(wasm).decode()}"\n')
PY
