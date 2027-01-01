#!/bin/sh
# Needs Blood, a clang with the wasm32 target and wasm-ld; set BLOOD_CC and BLOOD_WASM_LD if they are not on PATH.
set -eu
cd "$(dirname "$0")/../src/voice/command-model/blood"
blood check
blood build commands.root --emit cdylib --target wasm32-unknown-unknown -o ../commands.wasm
