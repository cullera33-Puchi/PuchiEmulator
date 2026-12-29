#!/usr/bin/env bash
# Compila Flycast (flyinghead/flycast, GPLv2), el núcleo de Dreamcast de la app, en WebAssembly y en un solo
# hilo, como núcleo de libretro con nuestro puente (como el de Nintendo 64: dibuja con WebGL 2 en el lienzo
# «!lienzo» y lee el disco por su ruta). Lleva un parche propio (nucleos/flycast.patch) y una carpeta nueva,
# core/rec-wasm: lo que no existe en el navegador (puchi_base.cpp) y el traductor del SH-4 a WebAssembly
# (rec_wasm.cpp). Las dos cosas van en el parche.
#
# Requisitos: Emscripten 4.0.10 activado, git, cmake y ninja.
# Uso: nucleos/compilar_dc.sh   (FLYCAST=<carpeta> para usar una copia ya descargada; SIN_PARCHE=1 para
# compilar el árbol tal como está; PRUEBAS=1 añade la prueba del traductor contra el intérprete,
# `puchi_probar`, y deja el resultado en $TRABAJO/prueba.js en lugar de public/nucleos)
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos/dc}"
FLYCAST="${FLYCAST:-$TRABAJO/flycast}"
mkdir -p "$TRABAJO"

FLYCAST_REPO="https://github.com/flyinghead/flycast.git"
FLYCAST_COMMIT="ec8e7148994762bc5f6778add4f460558a19c96a"
SUBMODULOS=(asio glslang libchdr libjuice luabridge rcheevos tinygettext websocketpp)

if [ ! -d "$FLYCAST/.git" ]; then
	git clone -q --filter=blob:none "$FLYCAST_REPO" "$FLYCAST"
fi
if [ "${SIN_PARCHE:-0}" != 1 ]; then
	if [ "$(git -C "$FLYCAST" rev-parse HEAD)" != "$FLYCAST_COMMIT" ]; then
		git -C "$FLYCAST" fetch -q origin "$FLYCAST_COMMIT"
		git -C "$FLYCAST" checkout -q "$FLYCAST_COMMIT"
	fi
	for s in "${SUBMODULOS[@]}"; do
		git -C "$FLYCAST" submodule update -q --init --recursive --depth 1 "core/deps/$s"
	done
	git -C "$FLYCAST" checkout -q -- .
	git -C "$FLYCAST" clean -fdq -- core/rec-wasm
	git -C "$FLYCAST" apply --whitespace=nowarn "$RAIZ/nucleos/flycast.patch"
fi

# shellcheck disable=SC1091
source "${EMSDK:-/opt/build/emsdk}/emsdk_env.sh" >/dev/null 2>&1
CONSTRUCCION="$TRABAJO/construccion${PRUEBAS:+-pruebas}"
OPCIONES="-fwasm-exceptions -msimd128${PRUEBAS:+ -DPUCHI_PRUEBAS}"
emcmake cmake -G Ninja -S "$FLYCAST" -B "$CONSTRUCCION" -DCMAKE_BUILD_TYPE=Release -DLIBRETRO=ON -DUSE_GLES=ON \
	-DUSE_VULKAN=OFF -DUSE_OPENMP=OFF -DUSE_HOST_LIBZIP=OFF -DUSE_LUA=OFF \
	"-DCMAKE_CXX_FLAGS=$OPCIONES" "-DCMAKE_C_FLAGS=$OPCIONES" >/dev/null
ninja -C "$CONSTRUCCION" flycast_libretro

EXPORTADAS="$(sed -n "s/^EXPORTADAS=//p" "$RAIZ/nucleos/compilar.sh" | tr -d "\"'" )"
if [ -n "${PRUEBAS:-}" ]; then SALIDA="$TRABAJO/prueba.js"; else SALIDA="$RAIZ/public/nucleos/flycast.js"; fi
emcc -O3 -fwasm-exceptions -DPF_GL -DPF_TRUCOS_PROG -DPF_GATILLOS -I"$RAIZ/nucleos" -c "$RAIZ/nucleos/puente.c" -o "$CONSTRUCCION/puente.o"
# --profiling-funcs: con los nombres de las funciones, un fallo en el iPhone dice dónde ha sido
# -sALLOW_TABLE_GROWTH: el código traducido se apunta en la tabla de funciones del núcleo
em++ -O3 -fwasm-exceptions "$CONSTRUCCION/puente.o" -Wl,--start-group $(find "$CONSTRUCCION/" -name '*.a') -Wl,--end-group -o "$SALIDA" \
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=crearNucleo -sENVIRONMENT=web,worker \
	-sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=134217728 -sSTACK_SIZE=1048576 -sFILESYSTEM=1 -sINVOKE_RUN=0 \
	"-sEXPORTED_FUNCTIONS=$EXPORTADAS" \
	'-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAP16","HEAPU32","stringToNewUTF8","FS","specialHTMLTargets","getExceptionMessage"]' \
	-sEXPORT_EXCEPTION_HANDLING_HELPERS=1 -sALLOW_TABLE_GROWTH=1 -lworkerfs.js \
	-sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sFULL_ES3 -sGL_ENABLE_GET_PROC_ADDRESS --profiling-funcs
ls -la "${SALIDA%.js}.js" "${SALIDA%.js}.wasm"
