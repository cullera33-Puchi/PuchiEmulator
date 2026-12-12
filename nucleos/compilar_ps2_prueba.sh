#!/usr/bin/env bash
# Compila las pruebas de PlayStation 2 y las deja en public/pruebas/ps2:
# - play.js y play.wasm: Play! en un solo hilo y sin GS, que mide el EE con programas propios (v0.56.0);
# - play2.js y play2.wasm: Play! completo en un solo hilo, con la GS en WebGL 2, el sonido y el mando,
#   para jugar un disco del usuario en la página de juego (fase 1, v0.57.0);
# - play2h.js y play2h.wasm: lo mismo con el procesador de la consola en un hilo de Emscripten y la GS en
#   el del Worker (v0.58.0), que necesita la página aislada (SharedArrayBuffer).
#
# Requisitos: Emscripten 4.0.10 activado, git, cmake, ninja, llvm-mc y ld.lld (programas de prueba).
# Uso: nucleos/compilar_ps2_prueba.sh   (PLAY=<carpeta> para usar una copia de Play! ya descargada)
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos}"
PLAY="${PLAY:-$TRABAJO/play}"
SALIDA="$RAIZ/public/pruebas/ps2"
mkdir -p "$TRABAJO" "$SALIDA"

# Play! (jpd002/Play-, licencia BSD de 2 cláusulas), con sus submódulos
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
# El parche de un solo hilo (nucleos/play_un_hilo.patch) toca también submódulos: desde limpio y con patch
git -C "$PLAY" checkout -q -- .
git -C "$PLAY" submodule foreach -q 'git checkout -q -- .'
patch -s -d "$PLAY" -p1 < "$RAIZ/nucleos/play_un_hilo.patch"

# Programas de prueba propios del EE (sin código de Sony)
sh "$RAIZ/scripts/ps2_prueba/build.sh"

rm -rf "$TRABAJO/ps2_prueba"
emcmake cmake -G Ninja -DPLAY_SINGLE_THREAD=ON -DCMAKE_BUILD_TYPE=Release \
	-DPLAY_ROOT="$PLAY" -DELF_DIR="$RAIZ/scripts/ps2_prueba" \
	-S "$RAIZ/nucleos/ps2_prueba" -B "$TRABAJO/ps2_prueba" >/dev/null
cmake --build "$TRABAJO/ps2_prueba" >/dev/null
cp "$TRABAJO/ps2_prueba/play.js" "$TRABAJO/ps2_prueba/play.wasm" "$SALIDA/"
echo "Listo: public/pruebas/ps2/play.js y play.wasm ($(du -h "$SALIDA/play.wasm" | cut -f1))"

# Play! completo (nucleos/ps2): GS en WebGL 2 sobre un OffscreenCanvas, disco por su ruta (WORKERFS)
rm -rf "$TRABAJO/ps2"
emcmake cmake -G Ninja -DPLAY_SINGLE_THREAD=ON -DCMAKE_BUILD_TYPE=Release -DPLAY_ROOT="$PLAY" \
	-S "$RAIZ/nucleos/ps2" -B "$TRABAJO/ps2" >/dev/null
cmake --build "$TRABAJO/ps2" >/dev/null
cp "$TRABAJO/ps2/play2.js" "$TRABAJO/ps2/play2.wasm" "$SALIDA/"
echo "Listo: public/pruebas/ps2/play2.js y play2.wasm ($(du -h "$SALIDA/play2.wasm" | cut -f1))"
# El mismo, de un hilo, es el núcleo de la consola en la app (v0.59.0): public/nucleos/play.js y play.wasm
cp "$TRABAJO/ps2/play2.js" "$RAIZ/public/nucleos/play.js"
cp "$TRABAJO/ps2/play2.wasm" "$RAIZ/public/nucleos/play.wasm"

# Con dos hilos (-pthread en todo Play!)
rm -rf "$TRABAJO/ps2h"
emcmake cmake -G Ninja -DPLAY_SINGLE_THREAD=ON -DPUCHI_HILOS=ON -DCMAKE_BUILD_TYPE=Release -DPLAY_ROOT="$PLAY" \
	-S "$RAIZ/nucleos/ps2" -B "$TRABAJO/ps2h" >/dev/null
cmake --build "$TRABAJO/ps2h" >/dev/null
cp "$TRABAJO/ps2h/play2h.js" "$TRABAJO/ps2h/play2h.wasm" "$SALIDA/"
echo "Listo: public/pruebas/ps2/play2h.js y play2h.wasm ($(du -h "$SALIDA/play2h.wasm" | cut -f1))"

# Licencias de Play! y de las bibliotecas que van dentro de play.wasm
{
	echo "Prueba de PlayStation 2 de PuchiEmulator: play.wasm lleva Play! y estas bibliotecas."
	for par in "Play!:License.txt" "CodeGen:deps/CodeGen/License.txt" "Framework:deps/Framework/License.txt" \
		"zlib:deps/Dependencies/zlib/LICENSE" "bzip2:deps/Dependencies/bzip2-1.0.6/LICENSE" \
		"zstd:deps/Dependencies/zstd/LICENSE" "xxHash:deps/Dependencies/xxHash/LICENSE" \
		"libchdr:deps/libchdr/LICENSE.txt" "LZMA SDK:deps/libchdr/deps/lzma-24.05/LICENSE"; do
		printf '\n\n===== %s =====\n\n' "${par%%:*}"
		cat "$PLAY/${par#*:}"
	done
} > "$SALIDA/LICENCIAS.txt"
