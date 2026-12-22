#!/usr/bin/env bash
# Compila PPSSPP (hrydgard/ppsspp, GPLv2 o posterior), el núcleo de PSP de la app, en WebAssembly y en un solo hilo,
# como núcleo de libretro con nuestro puente (como el de Dreamcast: dibuja con WebGL 2 en el lienzo «!lienzo» y lee
# el disco por su ruta). Lleva un parche propio (nucleos/ppsspp.patch), que quita los hilos y la memoria con mmap, y
# los ficheros de nucleos/psp: el traductor de su código intermedio a WebAssembly (IRWasm), las medidas para el
# registro, las texturas en HD que prepara la app en otro hilo (PuchiTexturas) y las funciones de red, vacías. Los ficheros que PPSSPP necesita para arrancar sin BIOS (sus fuentes libres,
# la lista de ajustes por juego, los textos en español...) van dentro del núcleo.
#
# Requisitos: Emscripten 4.0.10 activado, git, patch, cmake y ninja.
# Uso: nucleos/compilar_psp.sh   (PPSSPP=<carpeta> para usar una copia ya descargada; SIN_PARCHE=1 para compilar el
# árbol tal como está; PRUEBAS=1 añade la comparación del traductor con el intérprete, `puchi_prueba`, y deja el
# resultado en $TRABAJO/prueba.js en lugar de public/nucleos)
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos/psp}"
PPSSPP="${PPSSPP:-$TRABAJO/ppsspp}"
mkdir -p "$TRABAJO"

PPSSPP_REPO="https://github.com/hrydgard/ppsspp.git"
PPSSPP_COMMIT="161d8cfd7f0f7b5327a786b1db1f9cd28ab36866"
SUBMODULOS=(ext/OpenXR-SDK ext/SPIRV-Cross ext/aemu_postoffice ext/armips ext/cpu_features ext/freetype ext/glslang
	ext/libchdr ext/lua ext/miniupnp ext/nanosvg ext/rapidjson ext/rcheevos ext/zstd libretro/libretro-common)

if [ ! -d "$PPSSPP/.git" ]; then
	git clone -q --filter=blob:none "$PPSSPP_REPO" "$PPSSPP"
fi
if [ "${SIN_PARCHE:-0}" != 1 ]; then
	if [ "$(git -C "$PPSSPP" rev-parse HEAD)" != "$PPSSPP_COMMIT" ]; then
		git -C "$PPSSPP" fetch -q origin "$PPSSPP_COMMIT"
		git -C "$PPSSPP" checkout -q "$PPSSPP_COMMIT"
	fi
	for s in "${SUBMODULOS[@]}"; do
		git -C "$PPSSPP" submodule update -q --init --depth 1 "$s"
	done
	git -C "$PPSSPP/ext/armips" submodule update -q --init --depth 1 ext/filesystem
	git -C "$PPSSPP" checkout -q -- .
	git -C "$PPSSPP/ext/armips/ext/filesystem" checkout -q -- .
	# Con patch y no con git apply: una parte es de un submódulo de armips
	patch -s -p1 -d "$PPSSPP" < "$RAIZ/nucleos/ppsspp.patch"
fi
IR="$PPSSPP/Core/MIPS/IR"
cp "$RAIZ/nucleos/psp/PuchiMedida.h" "$PPSSPP/Common/"
cp "$RAIZ/nucleos/psp/PuchiTexturas.inc" "$PPSSPP/GPU/Common/"
cp "$RAIZ/nucleos/psp/IRWasm.cpp" "$RAIZ/nucleos/psp/IRWasm.h" "$RAIZ/nucleos/psp/prueba_ir.inc" "$IR/"

# shellcheck disable=SC1091
source "${EMSDK:-/opt/build/emsdk}/emsdk_env.sh" >/dev/null 2>&1
CONSTRUCCION="${CONSTRUCCION:-$TRABAJO/construccion${PRUEBAS:+-pruebas}}"
OPCIONES="-fwasm-exceptions -msimd128 -msse4.1 -Wno-everything${PRUEBAS:+ -DPUCHI_PRUEBAS}"
emcmake cmake -G Ninja -S "$PPSSPP" -B "$CONSTRUCCION" -DCMAKE_BUILD_TYPE=Release -DLIBRETRO=ON -DUSING_GLES2=ON \
	-DUSING_X11_VULKAN=OFF -DPPSSPP_NO_X11=ON -DUSE_WAYLAND_WSI=OFF -DUSE_FFMPEG=ON -DUSE_DISCORD=OFF -DUSE_MINIUPNPC=OFF \
	-DUSE_SYSTEM_LIBPNG=OFF -DUSE_NO_MMAP=ON -DUSE_CCACHE=OFF -DMOBILE_DEVICE=OFF -DENABLE_EXCEPTIONS=ON \
	-DCMAKE_POSITION_INDEPENDENT_CODE=OFF "-DCMAKE_CXX_FLAGS=$OPCIONES" "-DCMAKE_C_FLAGS=$OPCIONES" >/dev/null
ninja -C "$CONSTRUCCION" ppsspp_libretro

# Los ficheros de PPSSPP, donde los busca (la carpeta de sistema del núcleo): ajustes por juego, funciones conocidas,
# letras de sus menús, idiomas y fuentes (libres, hechas por sus autores; sin la coreana, que pesa más)
INCLUIDOS=()
for f in compat.ini knownfuncs.ini ppge_atlas.zim ppge_atlas.meta langregion.ini lang/es_ES.ini; do
	INCLUIDOS+=(--embed-file "$PPSSPP/assets/$f@/sistema/PPSSPP/$f")
done
for f in "$PPSSPP"/assets/flash0/font/*.pgf; do
	n="$(basename "$f")"
	[ "$n" = kr0.pgf ] || INCLUIDOS+=(--embed-file "$f@/sistema/PPSSPP/flash0/font/$n")
done

EXPORTADAS="$(sed -n "s/^EXPORTADAS=//p" "$RAIZ/nucleos/compilar.sh" | tr -d "\"'" )"
if [ -n "${PRUEBAS:-}" ]; then SALIDA="$TRABAJO/prueba.js"; else SALIDA="$RAIZ/public/nucleos/ppsspp.js"; fi
emcc -O3 -fwasm-exceptions -DPF_GL -I"$RAIZ/nucleos" -c "$RAIZ/nucleos/puente.c" -o "$CONSTRUCCION/puente.o"
em++ -O2 -fwasm-exceptions -c "$RAIZ/nucleos/psp/red.cpp" -o "$CONSTRUCCION/red.o"
# --profiling-funcs: con los nombres de las funciones, un fallo en el iPhone dice dónde ha sido
# -sALLOW_TABLE_GROWTH: el código traducido se apunta en la tabla de funciones del núcleo
# -sINITIAL_MEMORY: caben los 256 MB de direcciones de la consola, que no ocupan hasta que se usan
em++ -O2 -fwasm-exceptions "$CONSTRUCCION/puente.o" "$CONSTRUCCION/red.o" -Wl,--start-group $(find "$CONSTRUCCION" -name '*.a') -Wl,--end-group \
	-o "$SALIDA" "${INCLUIDOS[@]}" \
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=crearNucleo -sENVIRONMENT=web,worker \
	-sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=469762048 -sSTACK_SIZE=2097152 -sFILESYSTEM=1 -sINVOKE_RUN=0 \
	"-sEXPORTED_FUNCTIONS=$EXPORTADAS" \
	'-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAP16","HEAPU32","stringToNewUTF8","FS","specialHTMLTargets","getExceptionMessage"]' \
	-sEXPORT_EXCEPTION_HANDLING_HELPERS=1 -sALLOW_TABLE_GROWTH=1 -lworkerfs.js \
	-sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sFULL_ES3 -sGL_ENABLE_GET_PROC_ADDRESS --profiling-funcs
ls -la "${SALIDA%.js}.js" "${SALIDA%.js}.wasm"

# El descodificador de las texturas en HD (v0.90.0): un módulo aparte, para su propio hilo, con las bibliotecas de
# imagen que ya ha compilado PPSSPP y bcdec para los DDS
em++ -O3 -msimd128 -fwasm-exceptions -std=c++17 -Wno-everything -I"$PPSSPP" -I"$PPSSPP/ext/libpng17" -I"$PPSSPP/ext/zlib" \
	-I"$PPSSPP/ext/zstd/lib" -I"$CONSTRUCCION" -c "$RAIZ/nucleos/psp/texturas.cpp" -o "$CONSTRUCCION/texturas.o"
em++ -O3 -fwasm-exceptions "$CONSTRUCCION/texturas.o" "$CONSTRUCCION"/lib/{libbasis_universal,libpng17,libzlib,liblibzstd_static}.a \
	-o "$RAIZ/public/nucleos/texturas.js" -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=crearTexturas -sENVIRONMENT=web,worker \
	-sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 -sFILESYSTEM=0 -sINVOKE_RUN=0 --no-entry '-sEXPORTED_RUNTIME_METHODS=["HEAPU8"]'
ls -la "$RAIZ/public/nucleos/texturas.js" "$RAIZ/public/nucleos/texturas.wasm"
