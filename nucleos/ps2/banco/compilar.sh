#!/bin/bash
# Compila el banco del traductor del EE en .nucleos/banco_ee (con Emscripten activado y Play! ya preparado por
# nucleos/compilar_ps2.sh). Después: node nucleos/ps2/banco/azar.cjs .nucleos/banco_ee 1 400
set -e
RAIZ="$(cd "$(dirname "$0")/../../.." && pwd)"
[ -f "$RAIZ/.nucleos/banco_ee/build.ninja" ] || emcmake cmake -G Ninja -DPLAY_SINGLE_THREAD=ON -DCMAKE_BUILD_TYPE=Release \
	-DPLAY_ROOT="$RAIZ/.nucleos/play" -S "$RAIZ/nucleos/ps2/banco" -B "$RAIZ/.nucleos/banco_ee"
cmake --build "$RAIZ/.nucleos/banco_ee"
# El repositorio es de módulos ES y el banco, no: así Node lo carga con require
echo "{}" > "$RAIZ/.nucleos/banco_ee/package.json"
