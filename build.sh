#!/bin/sh
set -eu
python3 pack.py
NODE_PATH="${NODE_PATH:-$PWD/node_modules}" esbuild view.js --bundle --minify --outfile=scene.js
python3 bundle-physics.py
