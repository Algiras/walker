#!/bin/sh
# Regenerates the training orders, trains the model with a fixed seed and checks the browser code against Python.
# Rebuild the Blood module first with train/build-wasm.sh when the .blood files change.
set -eu
cd "$(dirname "$0")/.."
PYTHON="${PYTHON:-train/.venv/bin/python}"
if [ ! -x "$PYTHON" ]; then
    python3 -m venv train/.venv
    train/.venv/bin/pip install -q numpy==2.6.0
fi
npx tsx train/generate.ts
"$PYTHON" -I train/train.py src/voice/command-model/model.bin
npx tsx train/check.ts
