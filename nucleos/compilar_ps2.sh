#!/usr/bin/env bash
# Compila Play! (jpd002/Play-, licencia BSD de 2 cláusulas), el núcleo de PlayStation 2 de la app, y lo deja
# en public/nucleos/play.js y play.wasm (desde la v0.59.0). Va en un solo hilo, con la GS en WebGL 2 sobre
# un OffscreenCanvas y el disco leído por su ruta; envoltorio en nucleos/ps2 y parche propio en
# nucleos/play_un_hilo.patch. Hasta la v0.59.4 este script era compilar_ps2_prueba.sh y compilaba también
# la página de prueba de PS2, que se quitó por decisión del usuario.
#
# Con dos hilos (el procesador de la consola en un hilo de Emscripten y la GS en el del motor), el mismo
# CMakeLists admite -DPUCHI_HILOS=ON (play2h.js y play2h.wasm), pero la app necesitaría estar aislada
# (SharedArrayBuffer): no se compila.
#
# Requisitos: Emscripten 4.0.10 activado, git, cmake y ninja.
# Uso: nucleos/compilar_ps2.sh   (PLAY=<carpeta> para usar una copia de Play! ya descargada)
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos}"
PLAY="${PLAY:-$TRABAJO/play}"
mkdir -p "$TRABAJO"

PLAY_REPO="https://github.com/jpd002/Play-.git"
PLAY_COMMIT="c15873b58aeaa6ae6dd0e2886b6d4804afa9c76d"

if [ ! -d "$PLAY/.git" ]; then
	git init -q "$PLAY"
	git -C "$PLAY" remote add origin "$PLAY_REPO"
fi
if [ "$(git -C "$PLAY" rev-parse HEAD 2>/dev/null)" != "$PLAY_COMMIT" ]; then
	git -C "$PLAY" fetch -q --depth 1 origin "$PLAY_COMMIT"
	git -C "$PLAY" checkout -q FETCH_HEAD
	git -C "$PLAY" submodule update -q --init --depth 1
fi
# El parche (nucleos/play_un_hilo.patch) toca también submódulos: desde limpio y con patch
git -C "$PLAY" checkout -q -- .
git -C "$PLAY" submodule foreach -q 'git checkout -q -- .'
patch -s -d "$PLAY" -p1 < "$RAIZ/nucleos/play_un_hilo.patch"

rm -rf "$TRABAJO/ps2"
emcmake cmake -G Ninja -DPLAY_SINGLE_THREAD=ON -DCMAKE_BUILD_TYPE=Release -DPLAY_ROOT="$PLAY" \
	-S "$RAIZ/nucleos/ps2" -B "$TRABAJO/ps2" >/dev/null
cmake --build "$TRABAJO/ps2" >/dev/null
cp "$TRABAJO/ps2/play2.js" "$RAIZ/public/nucleos/play.js"
cp "$TRABAJO/ps2/play2.wasm" "$RAIZ/public/nucleos/play.wasm"
echo "Listo: public/nucleos/play.js y play.wasm ($(du -h "$RAIZ/public/nucleos/play.wasm" | cut -f1))"
