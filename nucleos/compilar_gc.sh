#!/usr/bin/env bash
# Compila Dolphin (dolphin-emu/dolphin, GPLv2+), el núcleo de GameCube de la app, en WebAssembly y en un solo
# hilo: la consola en una fibra de Emscripten (Asyncify solo en la cadena de arranque, nucleos/gc/gc_asyncify.txt),
# el procesador con el intérprete con caché y el dibujo con el motor de OpenGL de Dolphin sobre WebGL 2 en un
# OffscreenCanvas. Envoltura en nucleos/gc (funciones gc_*) y parche propio en nucleos/dolphin.patch.
# Deja public/nucleos/dolphin.js y dolphin.wasm y, con dos hilos (v0.81.14), dolphin2h.js y dolphin2h.wasm: todo
# Dolphin con -pthread y el dibujo en su propio hilo, a la vez que el procesador (necesita la app aislada). El
# nombre no se cambia después: el núcleo crea su hilo con «dolphin2h.js».
#
# Requisitos: Emscripten 4.0.10 activado, git, cmake y ninja.
# Uso: nucleos/compilar_gc.sh   (DOLPHIN=<carpeta> para usar una copia ya descargada; SIN_PARCHE=1 para
# compilar el árbol tal como está, sin volver a aplicar el parche; SOLO=1 o SOLO=2 para compilar solo el núcleo
# de un hilo o el de dos)
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos/gc}"
DOLPHIN="${DOLPHIN:-$TRABAJO/dolphin}"
CONSTRUCCION="${CONSTRUCCION:-$TRABAJO/wasm-build}"
mkdir -p "$TRABAJO"

DOLPHIN_REPO="https://github.com/dolphin-emu/dolphin.git"
DOLPHIN_COMMIT="2a1bcd932f370a4f315ea4599426a4bc6c4a5661"
SUBMODULOS=(libusb zlib-ng libspng implot rcheevos curl fmt lz4 xxhash enet hidapi tinygltf minizip-ng watcher
	SFML zstd miniupnpc glslang pugixml cpp-optparse bzip2 imgui cpp-ipc Vulkan-Headers)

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
# Las claves comunes de la Wii no van en el núcleo; aparte del parche, que las llevaría como líneas borradas
python3 "$RAIZ/nucleos/gc/sin_claves.py" "$DOLPHIN"

# shellcheck disable=SC1091
source "${EMSDK:-/opt/build/emsdk}/emsdk_env.sh" >/dev/null 2>&1
ENLACE=(-O3 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456 -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=2097152
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker -sFORCE_FILESYSTEM=1 -lworkerfs.js
	"-sEXPORTED_RUNTIME_METHODS=['ccall','FS','HEAPU8','HEAP16','HEAPU32','UTF8ToString','specialHTMLTargets','addFunction','wasmMemory','wasmTable']"
	"-sEXPORTED_FUNCTIONS=['_main','_malloc','_free']"
	-sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sFULL_ES3 -sGL_ENABLE_GET_PROC_ADDRESS
	# «Mejorar imagen» (v0.126.0): los filtros sobre la imagen terminada
	--js-library "$RAIZ/nucleos/mejora/mejora.js"
	-sALLOW_TABLE_GROWTH=1 -sASYNCIFY "-sASYNCIFY_ONLY=@$RAIZ/nucleos/gc/gc_asyncify.txt" --profiling-funcs
	# Lo que hace falta de la carpeta Sys de Dolphin, en /puchisys (una sola opción: CMake quita las
	# repetidas); gc_iniciar lo pasa a donde Dolphin lo busca:
	# - GC: fuentes libres (Droid Sans, Apache 2.0): sin la IPL de la consola, los juegos leen de ahí el
	#   texto del sistema (v0.81.4)
	# - GameSettings: los ajustes y parches de cada juego de GameCube (G y D; los de Wii no) (v0.81.5)
	--embed-file "$TRABAJO/puchisys@/puchisys")
rm -rf "$TRABAJO/puchisys"
mkdir -p "$TRABAJO/puchisys/GameSettings"
cp -r "$DOLPHIN/Data/Sys/GC" "$TRABAJO/puchisys/GC"
# Sin comentarios ni trucos (ActionReplay y Gecko: los trucos están apagados), y solo los que dicen algo
for f in "$DOLPHIN"/Data/Sys/GameSettings/[GD]*.ini; do
	contenido="$(awk '/^\[/{vale = ($0 !~ /^\[(ActionReplay|Gecko|AR_|Patches_Retro)/)} vale && !/^#/ && NF' "$f")"
	if grep -qv '^\[' <<< "$contenido"; then printf '%s\n' "$contenido" > "$TRABAJO/puchisys/GameSettings/$(basename "$f")"; fi
done
# $1: carpeta de compilación; $2: nombre del núcleo; $3: opciones de compilación; $4...: opciones de enlace de más
# El buzón de los packs de texturas en HD (v0.134.0), común con la PlayStation 2
cmp -s "$RAIZ/nucleos/hd/PuchiHd.h" "$DOLPHIN/Source/Core/VideoCommon/PuchiHd.h" ||
	cp "$RAIZ/nucleos/hd/PuchiHd.h" "$DOLPHIN/Source/Core/VideoCommon/PuchiHd.h"

compilar() {
	local carpeta="$1" nombre="$2" banderas="$3"
	shift 3
	local enlace=("${ENLACE[@]}" "$@")
	mkdir -p "$carpeta"
	(
		cd "$carpeta"
		emcmake cmake "$DOLPHIN" -G Ninja -DCMAKE_BUILD_TYPE=Release -DENABLE_QT=OFF -DENABLE_TESTS=OFF \
			-DENABLE_VULKAN=OFF -DUSE_DISCORD_PRESENCE=OFF -DUSE_MGBA=OFF -DENABLE_AUTOUPDATE=OFF \
			-DUSE_RETRO_ACHIEVEMENTS=OFF -DENABLE_ANALYTICS=OFF -DENCODE_FRAMEDUMPS=OFF -DENABLE_CUBEB=OFF \
			-DENABLE_LLVM=OFF -DENABLE_SDL=OFF -DUSE_UPNP=OFF -DENABLE_HWDB=OFF -DENABLE_EVDEV=OFF -DENABLE_X11=OFF \
			-DENABLE_EGL=OFF -DENABLE_CLI_TOOL=OFF -DENABLE_NOGUI=OFF -DENABLE_GENERIC=ON -DWITH_OPTIM=OFF \
			"-DCMAKE_C_FLAGS=$banderas" "-DCMAKE_CXX_FLAGS=$banderas" \
			-DPUCHI_ARNES_DIR="$RAIZ/nucleos/gc" -DPUCHI_ARNES_CXX_FLAGS= -DPUCHI_ARNES_NOMBRE="$nombre" \
			"-DPUCHI_ARNES_LINK_FLAGS=$(IFS=';'; echo "${enlace[*]}")" >/dev/null
		# Los ficheros de enlace no son dependencias de CMake: forzar el enlace
		rm -f "Binaries/$nombre.js"
		ninja dolphin
	)
	mkdir -p "$DESTINO"
	cp "$carpeta/Binaries/$nombre.js" "$carpeta/Binaries/$nombre.wasm" "$DESTINO/"
	if [ "$nombre" = dolphin2h ]; then python3 "$RAIZ/nucleos/hilos.py" "$DESTINO/$nombre.js"; fi
	ls -la "$DESTINO/$nombre.js" "$DESTINO/$nombre.wasm"
}
DESTINO="${DESTINO:-$RAIZ/public/nucleos}"
# Compilación guiada por el uso: PERFIL=<fichero .profdata> (v0.213.0, nucleos/README.md). Sin él, sale el mismo núcleo sin guiar
GUIADA=""
if [ -n "${PERFIL:-}" ]; then GUIADA=" -fprofile-use=$PERFIL -Wno-profile-instr-unprofiled -Wno-profile-instr-out-of-date -Wno-backend-plugin"; fi
if [ "${SOLO:-}" != 2 ]; then
	compilar "$CONSTRUCCION" dolphin "-msimd128$GUIADA"
fi
# Con dos hilos: solo el de dibujo, creado al arrancar (un hilo de reserva, ya cargado)
if [ "${SOLO:-}" != 1 ]; then
	compilar "${CONSTRUCCION_2H:-$TRABAJO/wasm-build-2h}" dolphin2h "-pthread -msimd128$GUIADA" -pthread -sPTHREAD_POOL_SIZE=1
fi
