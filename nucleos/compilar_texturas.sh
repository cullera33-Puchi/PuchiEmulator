#!/bin/bash
# El módulo que prepara las texturas en HD de los packs (nucleos/hd/texturas.cpp), para su propio hilo. Lo llama
# compilar_psp.sh al acabar, porque usa las bibliotecas de imagen que compila PPSSPP (libpng, zlib, zstd y Basis
# Universal); con eso ya hecho, se puede llamar solo.
# etcpak (Bartosz Taudul, BSD de 3 cláusulas) comprime en ETC2.
#   PPSSPP: el código de PPSSPP; CONSTRUCCION: donde se ha compilado
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
PPSSPP="${PPSSPP:-$RAIZ/.nucleos/ppsspp}"
CONSTRUCCION="${CONSTRUCCION:-$RAIZ/.nucleos/psp}"
ETCPAK="${ETCPAK:-$RAIZ/.nucleos/etcpak}"
ETCPAK_COMMIT=c1339e71a19687ea02536c491ec6fc8493c58e80
[ -d "$ETCPAK" ] || git clone -q https://github.com/wolfpld/etcpak "$ETCPAK"
[ -d "$ETCPAK/.git" ] && git -C "$ETCPAK" checkout -q "$ETCPAK_COMMIT"
OBJ="$CONSTRUCCION/texturas"
mkdir -p "$OBJ"
for f in ProcessRGB Tables Dither; do
	em++ -O3 -msimd128 -msse4.1 -std=c++20 -Wno-everything -I"$RAIZ/nucleos/hd/sse" -c "$ETCPAK/$f.cpp" -o "$OBJ/$f.o" &
done
em++ -O3 -msimd128 -fwasm-exceptions -std=c++17 -Wno-everything -I"$PPSSPP" -I"$PPSSPP/ext/libpng17" -I"$PPSSPP/ext/zlib" \
	-I"$PPSSPP/ext/zstd/lib" -I"$CONSTRUCCION" -I"$RAIZ/nucleos/psp" -I"$ETCPAK" -c "$RAIZ/nucleos/hd/texturas.cpp" -o "$OBJ/texturas.o"
wait
em++ -O3 -fwasm-exceptions "$OBJ"/{texturas,ProcessRGB,Tables,Dither}.o "$CONSTRUCCION"/lib/{libbasis_universal,libpng17,libzlib,liblibzstd_static}.a \
	-o "$RAIZ/public/nucleos/texturas.js" -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=crearTexturas -sENVIRONMENT=web,worker \
	-sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 -sFILESYSTEM=0 -sINVOKE_RUN=0 --no-entry '-sEXPORTED_RUNTIME_METHODS=["HEAPU8"]'
ls -la "$RAIZ/public/nucleos/texturas.js" "$RAIZ/public/nucleos/texturas.wasm"
