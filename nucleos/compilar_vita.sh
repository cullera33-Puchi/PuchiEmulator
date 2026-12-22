#!/usr/bin/env bash
# Compila Vita3K (Vita3K/Vita3K, GPLv2 o posterior), el núcleo de PS Vita de la app, en WebAssembly y en un solo hilo.
# No es un núcleo de libretro: se maneja con las funciones `pv_*` (nucleos/vita/principal.cpp) desde
# src/emulador/nucleoVita.ts. Lleva su propio CMake (nucleos/vita/CMakeLists.txt), que solo compila lo que hace falta
# para mover un juego, dos parches (nucleos/vita3k.patch y nucleos/vita_dynarmic.patch) y ficheros nuevos: los hilos de
# la consola sobre JSPI, la memoria, el sonido, su motor de OpenGL sobre WebGL 2 y el motor de dynarmic para
# WebAssembly (nucleos/vita/dynarmic/wasm).
#
# Sin claves de la consola: lo de Vita3K que las lleva o las usa (packages/pup.cpp, sce_utils.cpp, pkg.cpp y vci.cpp) no
# se compila. Los juegos y los módulos tienen que estar ya descifrados.
#
# Requisitos: Emscripten 4.0.10 activado, git, cmake, ninja, make y python3.
# Uso: nucleos/compilar_vita.sh   (TRABAJO=<carpeta> para reutilizar lo descargado y lo compilado)
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos/vita}"
VITA3K="$TRABAJO/vita3k"
OBRA="$TRABAJO/obra"
mkdir -p "$TRABAJO" "$OBRA"
# shellcheck disable=SC1091
source "${EMSDK:-/opt/build/emsdk}/emsdk_env.sh" >/dev/null 2>&1

VITA3K_COMMIT="7546104ee237f8e217caf60e743c16a900de5efc"
SUBMODULOS=(LibAtrac9 SPIRV-Cross VulkanMemoryAllocator-Hpp boost concurrentqueue dlmalloc dynarmic ffmpeg fmt glslang
	printf pugixml sdl spdlog stb tracy vita-toolchain xxHash yaml-cpp)
FFMPEG_VERSION=n7.1.1

# Las fuentes, siempre desde limpio
[ -d "$VITA3K/.git" ] || git clone -q --filter=blob:none https://github.com/Vita3K/Vita3K.git "$VITA3K"
git -C "$VITA3K" fetch -q origin "$VITA3K_COMMIT"
git -C "$VITA3K" checkout -q -f "$VITA3K_COMMIT"
for s in "${SUBMODULOS[@]}"; do
	git -C "$VITA3K" submodule update -q --init --depth 1 --force "external/$s"
done
git -C "$VITA3K/external/VulkanMemoryAllocator-Hpp" submodule update -q --init --depth 1
git -C "$VITA3K/external/dynarmic" clean -q -fd
git -C "$VITA3K" apply "$RAIZ/nucleos/vita3k.patch"
git -C "$VITA3K/external/dynarmic" apply "$RAIZ/nucleos/vita_dynarmic.patch"
cp -r "$RAIZ/nucleos/vita/dynarmic/wasm" "$VITA3K/external/dynarmic/src/dynarmic/backend/"

# FFmpeg: solo los códecs de los vídeos y los sonidos de la consola
if [ ! -f "$TRABAJO/ffmpeg/lib/libavcodec.a" ]; then
	[ -d "$TRABAJO/ffmpeg-fuente" ] || git clone -q --depth 1 -b "$FFMPEG_VERSION" https://github.com/FFmpeg/FFmpeg "$TRABAJO/ffmpeg-fuente"
	mkdir -p "$TRABAJO/ffmpeg-obra"
	(
		cd "$TRABAJO/ffmpeg-obra"
		../ffmpeg-fuente/configure --prefix="$TRABAJO/ffmpeg" --cc=emcc --cxx=em++ --ar=emar --ranlib=emranlib --nm=emnm \
			--objcc=emcc --dep-cc=emcc --enable-cross-compile --target-os=none --arch=x86_32 --cpu=generic --disable-asm \
			--disable-inline-asm --disable-x86asm --disable-stripping --disable-programs --disable-doc --disable-debug \
			--disable-autodetect --disable-pthreads --disable-w32threads --disable-os2threads --disable-network \
			--disable-everything --disable-avdevice --disable-avfilter --disable-postproc \
			--enable-decoder=aac,aac_latm,mp3,h264,mjpeg,pcm_s16le --enable-encoder=mjpeg \
			--enable-parser=h264,aac,aac_latm,mpegaudio,mjpeg --enable-demuxer=mov,h264,aac,mp3 --enable-protocol=file \
			--enable-bsf=mjpeg2jpeg,h264_mp4toannexb \
			--extra-cflags="-O3 -msimd128 -fwasm-exceptions -sSUPPORT_LONGJMP=wasm" --optflags="-O3" >/dev/null
		make -j"$(nproc)" >/dev/null 2>&1
		make install >/dev/null 2>&1
	)
fi

# Vita3K, con lo que hace falta para mover un juego. Las cabeceras de FFmpeg, las que trae (son de la misma versión)
OPCIONES="-fwasm-exceptions -sSUPPORT_LONGJMP=wasm -msimd128 -msse4.1 -w -ffunction-sections -DBOOST_ASIO_DISABLE_THREADS"
emcmake cmake -G Ninja -S "$RAIZ/nucleos/vita" -B "$OBRA/vita3k" -DCMAKE_BUILD_TYPE=Release "-DVITA3K=$VITA3K" \
	"-DFFMPEG=$VITA3K/external/ffmpeg" "-DCMAKE_CXX_FLAGS=$OPCIONES" "-DCMAKE_C_FLAGS=$OPCIONES" \
	"-DCMAKE_CXX_FLAGS_RELEASE=-O2 -DNDEBUG" "-DCMAKE_C_FLAGS_RELEASE=-O2 -DNDEBUG" >/dev/null
ninja -C "$OBRA/vita3k"

# El procesador de la consola: dynarmic con nuestro motor
emcmake cmake -G Ninja -S "$VITA3K/external/dynarmic" -B "$OBRA/dynarmic" -DCMAKE_BUILD_TYPE=Release \
	-DDYNARMIC_FRONTENDS=A32 -DDYNARMIC_TESTS=OFF -DDYNARMIC_WARNINGS_AS_ERRORS=OFF -DDYNARMIC_USE_LLVM=OFF \
	"-DBoost_INCLUDE_DIR=$VITA3K/external/boost" "-DCMAKE_CXX_FLAGS=-fwasm-exceptions -msimd128" \
	"-DCMAKE_C_FLAGS=-fwasm-exceptions -msimd128" "-DCMAKE_CXX_FLAGS_RELEASE=-O2 -DNDEBUG" >/dev/null
ninja -C "$OBRA/dynarmic"

SALIDA="${SALIDA:-$RAIZ/public/nucleos/vita.js}"
rm -rf "$OBRA/raiz"
mkdir -p "$OBRA/raiz/shaders-builtin/opengl" "$OBRA/raiz/shaders-builtin/overlay" "$OBRA/raiz/icons"
cp "$VITA3K"/vita3k/shaders-builtin/opengl/render_main*.* "$OBRA/raiz/shaders-builtin/opengl/"
# Los diálogos de la consola: sus sombreadores, sus tres iconos y una letra libre
cp "$VITA3K"/vita3k/shaders-builtin/overlay/overlay.{vert,frag} "$OBRA/raiz/shaders-builtin/overlay/"
cp "$VITA3K"/vita3k/icons/{cross,info,doublearrow}.png "$OBRA/raiz/icons/"
mapfile -t BIBLIOTECAS < <(find "$OBRA/vita3k" "$OBRA/dynarmic" "$TRABAJO/ffmpeg/lib" -name '*.a' ! -name libpuchivita.a)
# -sINITIAL_MEMORY: la ventana de 1 GB de la consola y lo del núcleo, sin crecer después. Lo que no se toca no ocupa
#   memoria de verdad, y crecer puede obligar a Safari a tener dos copias a la vez
# -sERROR_ON_UNDEFINED_SYMBOLS=0: el motor de Vulkan de Vita3K no se compila y nadie lo llama
em++ -O2 -fwasm-exceptions -sSUPPORT_LONGJMP=wasm -Wl,--whole-archive "$OBRA/vita3k/libpuchivita.a" -Wl,--no-whole-archive \
	-Wl,--start-group "${BIBLIOTECAS[@]}" -Wl,--end-group -o "$SALIDA" \
	--js-library "$RAIZ/nucleos/vita/hilos/vita.js" -Wl,--allow-multiple-definition -sJSPI \
	-sJSPI_EXPORTS=pv_hilo_inicio,pv_iniciar,pv_abrir,pv_fotograma \
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=crearNucleo -sENVIRONMENT=web,worker,node -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 \
	-sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=1543503872 -sMAXIMUM_MEMORY=4294967296 -sSTACK_SIZE=1048576 -sFILESYSTEM=1 \
	'-sEXPORTED_FUNCTIONS=_main,_malloc,_free' \
	'-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAP16","HEAPU32","ccall","stringToNewUTF8","FS","specialHTMLTargets","getExceptionMessage","GL"]' \
	-sEXPORT_EXCEPTION_HANDLING_HELPERS=1 -sALLOW_TABLE_GROWTH=1 -sERROR_ON_UNDEFINED_SYMBOLS=0 \
	-sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sGL_ENABLE_GET_PROC_ADDRESS -lworkerfs.js --embed-file "$OBRA/raiz@/r" \
	--embed-file "$RAIZ/nucleos/vita/letra.ttf@/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
ls -la "$SALIDA" "${SALIDA%.js}.wasm"
