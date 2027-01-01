#!/bin/sh
# Rebuilds src/game/walker.wasm from blood/ after checking and testing it. Needs Blood (https://github.com/anomalyco/blood)
# with a clang that targets wasm32 (BLOOD_CC) and wasm-ld (BLOOD_WASM_LD). The web build itself does not.
set -eu
cd "$(dirname "$0")/blood"
blood check
blood test --release
blood build walker.root --release --emit cdylib --target wasm32-unknown-unknown -o ../src/game/walker.wasm
