#!/usr/bin/env bash
# Compila Dolphin (dolphin-emu/dolphin, GPLv2+), el núcleo de GameCube de la app, en WebAssembly y en un solo
# hilo: la consola en una fibra de Emscripten (Asyncify solo en la cadena de arranque, nucleos/gc/gc_asyncify.txt),
# el procesador con el intérprete con caché y el dibujo con el motor de OpenGL de Dolphin sobre WebGL 2 en un
# OffscreenCanvas. Envoltura en nucleos/gc (funciones gc_*) y parche propio en nucleos/dolphin.patch.
# Deja public/nucleos/dolphin.js y dolphin.wasm.
#
# Requisitos: Emscripten 4.0.10 activado, git, cmake y ninja.
# Uso: nucleos/compilar_gc.sh   (DOLPHIN=<carpeta> para usar una copia ya descargada; SIN_PARCHE=1 para
# compilar el árbol tal como está, sin volver a aplicar el parche)
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos/gc}"
DOLPHIN="${DOLPHIN:-$TRABAJO/dolphin}"
CONSTRUCCION="${CONSTRUCCION:-$TRABAJO/wasm-build}"
mkdir -p "$TRABAJO"

DOLPHIN_REPO="https://github.com/dolphin-emu/dolphin.git"
DOLPHIN_COMMIT="2a1bcd932f370a4f315ea4599426a4bc6c4a5661"
SUBMODULOS=(libusb zlib-ng libspng implot rcheevos curl fmt lz4 xxhash enet hidapi tinygltf minizip-ng watcher
	SFML zstd miniupnp glslang pugixml cpp-optparse bzip2 imgui cpp-ipc Vulkan-Headers)

if [ ! -d "$DOLPHIN/.git" ]; then
	git clone -q --filter=blob:none "$DOLPHIN_REPO" "$DOLPHIN"
fi
if [ "${SIN_PARCHE:-0}" != 1 ]; then
	if [ "$(git -C "$DOLPHIN" rev-parse HEAD)" != "$DOLPHIN_COMMIT" ]; then
		git -C "$DOLPHIN" fetch -q origin "$DOLPHIN_COMMIT"
		git -C "$DOLPHIN" checkout -q "$DOLPHIN_COMMIT"
	fi
	for s in "${SUBMODULOS[@]}"; do
		git -C "$DOLPHIN" submodule update -q --init --depth 1 "Externals/$s/$s" 2>/dev/null \
			|| git -C "$DOLPHIN" submodule update -q --init --depth 1 "Externals/$s"
	done
	# Desde limpio: el parche crea ficheros nuevos y toca el submódulo SFML
	git -C "$DOLPHIN" reset -q
	git -C "$DOLPHIN" checkout -q -- .
	git -C "$DOLPHIN" clean -fdq -- Source CMakeLists.txt
	git -C "$DOLPHIN/Externals/SFML/SFML" checkout -q -- .
	patch -s -p1 -d "$DOLPHIN" < "$RAIZ/nucleos/dolphin.patch"
fi

# shellcheck disable=SC1091
source "${EMSDK:-/opt/build/emsdk}/emsdk_env.sh" >/dev/null 2>&1
ENLACE=(-O3 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456 -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=2097152
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker -sFORCE_FILESYSTEM=1 -lworkerfs.js
	"-sEXPORTED_RUNTIME_METHODS=['ccall','FS','HEAPU8','HEAP16','HEAPU32','UTF8ToString','specialHTMLTargets','addFunction','wasmMemory','wasmTable']"
	"-sEXPORTED_FUNCTIONS=['_main','_malloc','_free']"
	-sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sFULL_ES3 -sGL_ENABLE_GET_PROC_ADDRESS
	-sALLOW_TABLE_GROWTH=1 -sASYNCIFY "-sASYNCIFY_ONLY=@$RAIZ/nucleos/gc/gc_asyncify.txt" --profiling-funcs
	# Fuentes libres de Dolphin (Droid Sans, Apache 2.0, Data/Sys/GC): sin la IPL de la consola, los juegos
	# leen de ahí el texto del sistema. gc_iniciar las pasa a la carpeta Sys de Dolphin (v0.81.4)
	# (una sola opción: CMake quita las repetidas)
	--embed-file "$DOLPHIN/Data/Sys/GC@/fuentes")
mkdir -p "$CONSTRUCCION"
(
	cd "$CONSTRUCCION"
	emcmake cmake "$DOLPHIN" -G Ninja -DCMAKE_BUILD_TYPE=Release -DENABLE_QT=OFF -DENABLE_TESTS=OFF \
		-DENABLE_VULKAN=OFF -DUSE_DISCORD_PRESENCE=OFF -DUSE_MGBA=OFF -DENABLE_AUTOUPDATE=OFF \
		-DUSE_RETRO_ACHIEVEMENTS=OFF -DENABLE_ANALYTICS=OFF -DENCODE_FRAMEDUMPS=OFF -DENABLE_CUBEB=OFF \
		-DENABLE_LLVM=OFF -DENABLE_SDL=OFF -DUSE_UPNP=OFF -DENABLE_HWDB=OFF -DENABLE_EVDEV=OFF -DENABLE_X11=OFF \
		-DENABLE_EGL=OFF -DENABLE_CLI_TOOL=OFF -DENABLE_NOGUI=OFF -DENABLE_GENERIC=ON -DWITH_OPTIM=OFF \
		-DPUCHI_ARNES_DIR="$RAIZ/nucleos/gc" -DPUCHI_ARNES_CXX_FLAGS= \
		"-DPUCHI_ARNES_LINK_FLAGS=$(IFS=';'; echo "${ENLACE[*]}")" >/dev/null
	# Los ficheros de enlace no son dependencias de CMake: forzar el enlace
	rm -f Binaries/dolphin.js
	ninja dolphin
)
DESTINO="${DESTINO:-$RAIZ/public/nucleos}"
mkdir -p "$DESTINO"
cp "$CONSTRUCCION/Binaries/dolphin.js" "$CONSTRUCCION/Binaries/dolphin.wasm" "$DESTINO/"
ls -la "$DESTINO/dolphin.js" "$DESTINO/dolphin.wasm"
