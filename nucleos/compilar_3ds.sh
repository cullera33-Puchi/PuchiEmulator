#!/usr/bin/env bash
# Compila Azahar (azahar-emu/azahar, GPLv2 o posterior), el núcleo de Nintendo 3DS de la app, en WebAssembly y en un
# solo hilo, como núcleo de libretro con nuestro puente (como los de Dreamcast y PSP: dibuja con WebGL 2 en el lienzo
# «!lienzo» y lee el juego por su ruta). Lleva un parche propio (nucleos/azahar.patch) y ficheros nuevos
# (nucleos/n3ds, con las mismas carpetas que Azahar): el traductor de ARM a WebAssembly, su motor de OpenGL adaptado a
# WebGL 2 con la lista de sombreadores, los estados comprimidos según se escriben y el servicio HTTP vacío.
#
# Sin claves ni certificados de la consola: ENABLE_BUILTIN_KEYBLOB va apagado y el servicio HTTP de Azahar, que lleva
# un certificado, no se compila. Los juegos tienen que estar ya descifrados.
#
# Requisitos: Emscripten 4.0.10 activado, git, cmake, ninja y python3.
# Uso: nucleos/compilar_3ds.sh   (AZAHAR=<carpeta> para usar una copia ya descargada; SIN_PARCHE=1 para compilar el
# árbol tal como está; CONSTRUCCION=<carpeta> para reutilizar una compilación; PRUEBAS=1 para llevar dentro la prueba
# del traductor, `puchi_prueba`)
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos/n3ds}"
AZAHAR="${AZAHAR:-$TRABAJO/azahar}"
mkdir -p "$TRABAJO"

AZAHAR_REPO="https://github.com/azahar-emu/azahar.git"
AZAHAR_COMMIT="47578f8e8a46557774abd4d3b50d8b60d27ba694"
SUBMODULOS=(externals/boost externals/catch2 externals/cryptopp externals/dds-ktx externals/dynarmic externals/enet
	externals/faad2/faad2 externals/fmt externals/glslang externals/inih/inih externals/libretro-common/libretro-common
	externals/libyuv externals/lodepng/lodepng externals/microtar externals/nihstro externals/openal-soft
	externals/sirit/sirit externals/soundtouch externals/spirv-headers externals/spirv-tools externals/teakra
	externals/vma externals/vulkan-headers externals/xxHash externals/zstd)

if [ ! -d "$AZAHAR/.git" ]; then
	git clone -q --filter=blob:none "$AZAHAR_REPO" "$AZAHAR"
fi
if [ "${SIN_PARCHE:-0}" != 1 ]; then
	if [ "$(git -C "$AZAHAR" rev-parse HEAD)" != "$AZAHAR_COMMIT" ]; then
		git -C "$AZAHAR" fetch -q origin "$AZAHAR_COMMIT"
		git -C "$AZAHAR" checkout -q "$AZAHAR_COMMIT"
	fi
	for s in "${SUBMODULOS[@]}"; do
		git -C "$AZAHAR" submodule update -q --init --depth 1 "$s"
	done
	git -C "$AZAHAR/externals/dynarmic" submodule update -q --init --depth 1 externals/robin-map
	git -C "$AZAHAR" checkout -q -- .
	git -C "$AZAHAR" apply "$RAIZ/nucleos/azahar.patch"
	cp -r "$RAIZ/nucleos/n3ds/." "$AZAHAR/"
fi

# shellcheck disable=SC1091
source "${EMSDK:-/opt/build/emsdk}/emsdk_env.sh" >/dev/null 2>&1
CONSTRUCCION="${CONSTRUCCION:-$TRABAJO/construccion}"
OPCIONES="-fwasm-exceptions -msimd128 -msse4.1 -Wno-everything -DBOOST_ASIO_DISABLE_THREADS"
emcmake cmake -G Ninja -S "$AZAHAR" -B "$CONSTRUCCION" -DCMAKE_BUILD_TYPE=Release -DENABLE_LIBRETRO=ON -DENABLE_GENERIC=ON \
	-DENABLE_TESTS=OFF -DENABLE_VULKAN=OFF -DENABLE_OPENGL=ON -DENABLE_SOFTWARE_RENDERER=ON -DENABLE_BUILTIN_KEYBLOB=OFF \
	-DENABLE_LTO=OFF -DCITRA_USE_PRECOMPILED_HEADERS=OFF -DENABLE_MICROPROFILE=OFF -DCITRA_WARNINGS_AS_ERRORS=OFF \
	-DENABLE_DEVELOPER_OPTIONS=OFF -DUSE_SYSTEM_BOOST=OFF -DENABLE_SSE42=OFF -DCRYPTOPP_DISABLE_ASM=ON \
	-DZSTD_MULTITHREAD_SUPPORT=OFF -DCMAKE_WARN_DEPRECATED=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=OFF \
	"-DPUCHI_PRUEBAS=$([ "${PRUEBAS:-0}" = 1 ] && echo ON || echo OFF)" \
	"-DCMAKE_CXX_FLAGS=$OPCIONES" "-DCMAKE_C_FLAGS=$OPCIONES" >/dev/null
ninja -C "$CONSTRUCCION" citra_libretro

EXPORTADAS="$(sed -n "s/^EXPORTADAS=//p" "$RAIZ/nucleos/compilar.sh" | tr -d "\"'" )"
SALIDA="${SALIDA:-$RAIZ/public/nucleos/azahar.js}"
# «Mejorar imagen» (v0.188.0): los filtros de nucleos/mejora/mejora.js, a la pantalla principal (PF_ZONAS, v0.189.0)
emcc -O3 -fwasm-exceptions -DPF_GL -DPF_MEJORA -DPF_MEJORA_MARCO -DPF_ZONAS -I"$RAIZ/nucleos" -c "$RAIZ/nucleos/puente.c" -o "$CONSTRUCCION/puente.o"
# --profiling-funcs: con los nombres de las funciones, un fallo en el iPhone dice dónde ha sido
# -sALLOW_TABLE_GROWTH: el código traducido se apunta en la tabla de funciones del núcleo
# -sINITIAL_MEMORY: caben los 128 MB de la consola y lo de Azahar (unos 230 MB con el juego de prueba)
em++ -O2 -fwasm-exceptions "$CONSTRUCCION/puente.o" -Wl,--start-group $(find "$CONSTRUCCION" -name '*.a') -Wl,--end-group \
	-o "$SALIDA" \
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=crearNucleo -sENVIRONMENT=web,worker \
	-sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456 -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=2097152 -sFILESYSTEM=1 -sINVOKE_RUN=0 \
	"-sEXPORTED_FUNCTIONS=$EXPORTADAS" \
	'-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAP16","HEAPU32","stringToNewUTF8","FS","specialHTMLTargets","getExceptionMessage"]' \
	-sEXPORT_EXCEPTION_HANDLING_HELPERS=1 -sALLOW_TABLE_GROWTH=1 -lworkerfs.js --js-library "$RAIZ/nucleos/mejora/mejora.js" \
	-sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sGL_ENABLE_GET_PROC_ADDRESS --profiling-funcs
# Los nombres de Azahar ocupan casi tanto como el código, y Boost deja miles de funciones a la vista
python3 "$RAIZ/nucleos/aligerar.py" "$SALIDA"
ls -la "${SALIDA%.js}.js" "${SALIDA%.js}.wasm"
