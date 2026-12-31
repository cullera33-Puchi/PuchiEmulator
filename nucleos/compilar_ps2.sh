#!/usr/bin/env bash
# Compila Play! (jpd002/Play-, licencia BSD de 2 cláusulas), el núcleo de PlayStation 2 de la app, con la GS
# en WebGL 2 sobre un OffscreenCanvas y el disco leído por su ruta; envoltorio en nucleos/ps2 y parche propio
# en nucleos/play_un_hilo.patch. Deja dos núcleos en public/nucleos:
# - play.js y play.wasm: en un solo hilo (v0.59.0);
# - play2h.js y play2h.wasm: con dos hilos (v0.60.0), el procesador de la consola en un hilo de Emscripten y
#   la GS en el del motor; necesita la app aislada (SharedArrayBuffer). El nombre no se cambia: el núcleo
#   crea sus hilos con «play2h.js».
# Hasta la v0.59.4 este script era compilar_ps2_prueba.sh y compilaba también la página de prueba de PS2,
# que se quitó por decisión del usuario.
#
# Requisitos: Emscripten 4.0.10 activado, git, cmake y ninja.
# Uso: nucleos/compilar_ps2.sh   (PLAY=<carpeta> para usar una copia de Play! ya descargada)
# PERFIL=<fichero .profdata>: compilación guiada por el uso (v0.213.0, nucleos/README.md). Sin él, el mismo núcleo sin guiar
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
# Los submódulos de deps/Dependencies que usa la compilación (zstd y xxHash no venían con el clon)
git -C "$PLAY/deps/Dependencies" submodule update -q --init --depth 1 zstd xxHash ghc_filesystem zlib
# El parche (nucleos/play_un_hilo.patch) toca también submódulos: desde limpio y con patch
git -C "$PLAY" checkout -q -- .
# Los ficheros que crea el parche, fuera (si no, patch se para al volver a crearlos)
git -C "$PLAY" clean -fdq -- Source
git -C "$PLAY" submodule foreach -q 'git checkout -q -- .'
patch -s -d "$PLAY" -p1 < "$RAIZ/nucleos/play_un_hilo.patch"

rm -rf "$TRABAJO/ps2"
emcmake cmake -G Ninja -DPLAY_SINGLE_THREAD=ON -DCMAKE_BUILD_TYPE=Release -DPLAY_ROOT="$PLAY" ${PERFIL:+-DPUCHI_PERFIL="$PERFIL"} \
	-S "$RAIZ/nucleos/ps2" -B "$TRABAJO/ps2" >/dev/null
cmake --build "$TRABAJO/ps2" >/dev/null
cp "$TRABAJO/ps2/play2.js" "$RAIZ/public/nucleos/play.js"
cp "$TRABAJO/ps2/play2.wasm" "$RAIZ/public/nucleos/play.wasm"
echo "Listo: public/nucleos/play.js y play.wasm ($(du -h "$RAIZ/public/nucleos/play.wasm" | cut -f1))"

# Con dos hilos (-pthread en todo Play!)
rm -rf "$TRABAJO/ps2h"
emcmake cmake -G Ninja -DPLAY_SINGLE_THREAD=ON -DPUCHI_HILOS=ON -DCMAKE_BUILD_TYPE=Release -DPLAY_ROOT="$PLAY" ${PERFIL:+-DPUCHI_PERFIL="$PERFIL"} \
	-S "$RAIZ/nucleos/ps2" -B "$TRABAJO/ps2h" >/dev/null
cmake --build "$TRABAJO/ps2h" >/dev/null
cp "$TRABAJO/ps2h/play2h.js" "$TRABAJO/ps2h/play2h.wasm" "$RAIZ/public/nucleos/"
python3 "$RAIZ/nucleos/hilos.py" "$RAIZ/public/nucleos/play2h.js"
echo "Listo: public/nucleos/play2h.js y play2h.wasm ($(du -h "$RAIZ/public/nucleos/play2h.wasm" | cut -f1))"
