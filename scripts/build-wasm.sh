#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p public/engine .build
wasm32-wasi-ghc --make -O2 -i./engine -outputdir .build engine/Bridge.hs \
  -no-hs-main -optl-mexec-model=reactor \
  -optl-Wl,--export=hs_init,--export=sheet_alloc,--export=sheet_free,--export=sheet_put,--export=sheet_reset,--export=sheet_rebuild \
  -optl-Wl,--strip-all -o public/engine/sheet.wasm
