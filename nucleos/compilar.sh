#!/usr/bin/env bash
# Compila los núcleos a WebAssembly y los deja en public/nucleos.
#
# Requisitos: Emscripten activado (emcc en el PATH), git, cmake y make.
#   git clone https://github.com/emscripten-core/emsdk.git
#   ./emsdk/emsdk install 4.0.10 && ./emsdk/emsdk activate 4.0.10
#   source ./emsdk/emsdk_env.sh
#
# Uso: nucleos/compilar.sh [mgba] [snes9x] [melonds] [fceumm] [genesis] [n64]
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${TRABAJO:-$RAIZ/.nucleos}"
SALIDA="${SALIDA:-$RAIZ/public/nucleos}"
mkdir -p "$TRABAJO" "$SALIDA"

# Versiones fijadas. Al subir una, anotarlo en nucleos/README.md y en CHANGELOG.md.
MGBA_REPO="https://github.com/libretro/mgba.git"
MGBA_COMMIT="7a12d6d4b9acb14c0ae62c9166b6a2f3d08007f6"
SNES9X_REPO="https://github.com/libretro/snes9x.git"
SNES9X_COMMIT="fae2fea08f74180759ef540ee94259213f503480"
# zlib para las piezas de libretro-common que necesita Snes9x (sin el puerto de Emscripten, que
# se descarga aparte y puede no estar disponible)
MELONDS_REPO="https://github.com/libretro/melonDS.git"
MELONDS_COMMIT="4081e8358e66f1ea11879560be6b813dfeaab75a"
FCEUMM_REPO="https://github.com/libretro/libretro-fceumm.git"
FCEUMM_COMMIT="8997c2bf9503f6d50585b11a1fd7207af53a2426"
GENESIS_REPO="https://github.com/libretro/Genesis-Plus-GX.git"
GENESIS_COMMIT="b9c2316441978d4015ba30e9a95d9b0e6f8ee981"
PSX_REPO="https://github.com/libretro/pcsx_rearmed.git"
PSX_COMMIT="7b0e8f8fadfbce3d170d195b9d9eecaabfa08c8e"
N64_REPO="https://github.com/libretro/mupen64plus-libretro-nx.git"
N64_COMMIT="15bada85906593376e8fd697f1b0b3af3a20f512"
# FinalBurn Neo, solo con Neo Geo (v0.53.0). Licencia no comercial, como Snes9x
FBNEO_REPO="https://github.com/libretro/FBNeo.git"
FBNEO_COMMIT="9ca62cec02f6b9a59213bfb510ab42951c1d27a3"
# Yabause para Saturn (v0.54.0), GPLv2
YABAUSE_REPO="https://github.com/libretro/yabause.git"
YABAUSE_COMMIT="8926b0c6c347f8c5c755911ddb0ac695420ffbf8"
ZLIB_REPO="https://github.com/madler/zlib.git"
ZLIB_COMMIT="51b7f2abdade71cd9bb0e7a373ef2610ec6f9daf"

# Opciones de compilación que se añaden a todas las llamadas a emcc (también dentro de los Makefile
# de cada núcleo), con EMCC_CFLAGS. Por defecto, SIMD y optimización entre ficheros (v0.27.0, medido
# con npm run rendimiento). Se puede cambiar al llamar: OPTIMIZACION="..." nucleos/compilar.sh
OPTIMIZACION="${OPTIMIZACION--msimd128 -flto}"
export EMCC_CFLAGS="$OPTIMIZACION"

EXPORTADAS='["_malloc","_free","_pf_iniciar","_pf_cargar","_pf_cargar_ruta","_pf_descargar","_pf_reiniciar","_pf_botones","_pf_fotograma","_pf_video","_pf_video_ancho","_pf_video_alto","_pf_audio","_pf_audio_muestras","_pf_fps","_pf_frecuencia","_pf_base_ancho","_pf_base_alto","_pf_proporcion","_pf_av_cambiado","_pf_memoria","_pf_memoria_tam","_pf_estado_tam","_pf_guardar_estado","_pf_cargar_estado","_pf_opcion","_pf_puntero","_pf_analogico","_pf_imagen_gl","_pf_resultado","_pf_discos","_pf_disco_actual","_pf_disco_inicial","_pf_cambiar_disco","_pf_mando","_pf_trucos_vaciar","_pf_truco","_pf_id_disco"]'

traer() { # repo commit carpeta
	if [ ! -d "$3/.git" ]; then
		git init -q "$3"
		git -C "$3" remote add origin "$1"
	fi
	git -C "$3" fetch -q --depth 1 origin "$2"
	git -C "$3" checkout -q FETCH_HEAD
}

enlazar() { # nombre enlazador (emcc, o em++ si el núcleo es C++) bibliotecas...
	local nombre="$1" enlazador="$2"
	shift 2
	# El puente se compila siempre como C, para que sus funciones pf_* conserven el nombre.
	# PUENTE_EXTRA y ENLACE_EXTRA: lo que añade un núcleo concreto (Nintendo 64: WebGL y Asyncify)
	emcc -O3 ${PUENTE_EXTRA:-} -c "$RAIZ/nucleos/puente.c" -I"$RAIZ/nucleos" -o "$TRABAJO/puente.o"
	"$enlazador" -O3 "$TRABAJO/puente.o" "$@" \
		-o "$SALIDA/$nombre.js" \
		-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=crearNucleo \
		-sENVIRONMENT=web,worker -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864 \
		-sSTACK_SIZE=1048576 -sFILESYSTEM=1 -sINVOKE_RUN=0 \
		-sEXPORTED_FUNCTIONS="$EXPORTADAS" \
		-sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP16","HEAPU32","stringToNewUTF8","FS","specialHTMLTargets"]' \
		${ENLACE_EXTRA:-}
	echo "Listo: public/nucleos/$nombre.js y $nombre.wasm ($(du -h "$SALIDA/$nombre.wasm" | cut -f1))"
}

compilar_mgba() {
	traer "$MGBA_REPO" "$MGBA_COMMIT" "$TRABAJO/mgba"
	# Parche de los trucos (v0.52.1, nucleos/mgba_trucos.patch): al vaciar la lista, mGBA liberaba los
	# trucos sin deshacer los parches de la ROM ni quitar el enganche de GBA. Se aplica cada vez
	git -C "$TRABAJO/mgba" checkout -q -- .
	git -C "$TRABAJO/mgba" apply "$RAIZ/nucleos/mgba_trucos.patch"
	# Desde limpio: si cambian las opciones, Make y CMake no lo detectan
	rm -rf "$TRABAJO/mgba/build-wasm"
	mkdir -p "$TRABAJO/mgba/build-wasm"
	(
		cd "$TRABAJO/mgba/build-wasm"
		emcmake cmake .. -DCMAKE_BUILD_TYPE=Release \
			-DBUILD_LIBRETRO=ON -DLIBRETRO_STATIC=ON -DSKIP_LIBRARY=ON -DDISABLE_DEPS=ON \
			-DBUILD_QT=OFF -DBUILD_SDL=OFF -DBUILD_GL=OFF -DBUILD_GLES2=OFF -DBUILD_GLES3=OFF \
			-DUSE_EPOXY=OFF -DENABLE_DEBUGGERS=OFF -DENABLE_GDB_STUB=OFF -DUSE_EDITLINE=OFF \
			-DENABLE_SCRIPTING=OFF -DUSE_DISCORD_RPC=OFF -DBUILD_SHARED=OFF >/dev/null
		emmake make -j"$(nproc)" mgba_libretro >/dev/null
	)
	# CMake le pone .bc, pero es un archivo estático (.a).
	cp "$TRABAJO/mgba/build-wasm/mgba_libretro.bc" "$TRABAJO/mgba_libretro.a"
	enlazar mgba emcc "$TRABAJO/mgba_libretro.a"
}

compilar_snes9x() {
	traer "$SNES9X_REPO" "$SNES9X_COMMIT" "$TRABAJO/snes9x"
	traer "$ZLIB_REPO" "$ZLIB_COMMIT" "$TRABAJO/zlib"
	(cd "$TRABAJO/snes9x/libretro" && emmake make platform=emscripten clean >/dev/null && emmake make platform=emscripten -j"$(nproc)" >/dev/null)
	cp "$TRABAJO/snes9x/libretro/snes9x_libretro_emscripten.bc" "$TRABAJO/snes9x_libretro.a"

	# En el modo estático, Snes9x espera que la aplicación aporte zlib y las funciones de
	# ficheros de libretro-common (en RetroArch las pone el propio RetroArch)
	local obj="$TRABAJO/snes9x-extra"
	rm -rf "$obj" && mkdir -p "$obj"
	for f in adler32 crc32 deflate infback inffast inflate inftrees trees zutil compress uncompr; do
		emcc -O2 -c "$TRABAJO/zlib/$f.c" -o "$obj/zlib_$f.o"
	done
	local comun="$TRABAJO/snes9x/libretro/libretro-common"
	for f in compat/compat_posix_string.c compat/compat_strcasestr.c compat/compat_snprintf.c \
		compat/compat_strl.c compat/fopen_utf8.c encodings/encoding_utf.c encodings/encoding_deflate.c \
		file/file_path.c file/file_path_io.c streams/file_stream.c streams/file_stream_transforms.c \
		string/stdstring.c time/rtime.c vfs/vfs_implementation.c file/retro_dirent.c; do
		emcc -O2 -c "$comun/$f" -I"$comun/include" -I"$TRABAJO/snes9x/libretro" -I"$TRABAJO/zlib" \
			-DHAVE_ZLIB -o "$obj/$(echo "$f" | tr / _ | sed 's/\.c$/.o/')"
	done
	rm -f "$TRABAJO/snes9x_extra.a"
	emar rcs "$TRABAJO/snes9x_extra.a" "$obj"/*.o
	enlazar snes9x em++ "$TRABAJO/snes9x_libretro.a" "$TRABAJO/snes9x_extra.a"
}

compilar_melonds() {
	traer "$MELONDS_REPO" "$MELONDS_COMMIT" "$TRABAJO/melonds"
	# Parche del dibujo (v0.157.0, nucleos/melonds_dibujo.patch): fondos, objetos y mezclas con SIMD, fotogramas que no se
	# van a ver sin dibujar y medidas para el registro. Desde la v0.158.0, también los enganches del traductor propio del
	# procesador principal (nucleos/nds/PuchiArm9.cpp) y una errata de su tabla de instrucciones
	git -C "$TRABAJO/melonds" checkout -q -- .
	rm -f "$TRABAJO/melonds/src/PuchiMudo.h"
	git -C "$TRABAJO/melonds" apply "$RAIZ/nucleos/melonds_dibujo.patch"
	cp "$RAIZ"/nucleos/nds/PuchiArm9.{cpp,h} "$TRABAJO/melonds/src/"
	# Sin hilos ni OpenGL: renderizador por software en el hilo del juego. Trae su propia BIOS libre
	(cd "$TRABAJO/melonds" && emmake make platform=emscripten HAVE_THREADS=0 HAVE_OPENGL=0 clean >/dev/null && emmake make platform=emscripten HAVE_THREADS=0 HAVE_OPENGL=0 -j"$(nproc)" >/dev/null)
	# Make lo deja como .bc, pero es un objeto WebAssembly ya enlazado
	cp "$TRABAJO/melonds/melonds_libretro_emscripten.bc" "$TRABAJO/melonds_libretro.o"
	# Lo que crea los módulos del traductor va aparte y sin -flto: melonDS se enlaza en dos pasos y las funciones de
	# JavaScript (EM_JS) se perderían en el primero
	EMCC_CFLAGS= emcc -O3 -c "$RAIZ/nucleos/nds/PuchiModulo.c" -o "$TRABAJO/puchi_modulo.o"
	PUENTE_EXTRA="-DPF_SALTAR_DS" ENLACE_EXTRA="-sALLOW_TABLE_GROWTH=1" enlazar melonds em++ "$TRABAJO/puchi_modulo.o" "$TRABAJO/melonds_libretro.o"
}

compilar_fceumm() {
	# Sin -flto: en FCEUmm duplica el tamaño (de 1,1 a 2,3 MB) sin ganar velocidad (v0.27.0)
	local EMCC_CFLAGS="${OPTIMIZACION//-flto/}"
	export EMCC_CFLAGS
	traer "$FCEUMM_REPO" "$FCEUMM_COMMIT" "$TRABAJO/fceumm"
	(cd "$TRABAJO/fceumm" && emmake make platform=emscripten clean >/dev/null && emmake make platform=emscripten -j"$(nproc)" >/dev/null)
	local salida
	salida="$(ls "$TRABAJO/fceumm"/fceumm_libretro_emscripten.* | head -1)"
	cp "$salida" "$TRABAJO/fceumm_libretro.a"
	# Como Snes9x, en modo estático espera las funciones de ficheros de libretro-common
	local obj="$TRABAJO/fceumm-extra"
	rm -rf "$obj" && mkdir -p "$obj"
	local comun="$TRABAJO/fceumm/src/drivers/libretro/libretro-common"
	for f in compat/compat_strl.c compat/compat_posix_string.c compat/compat_strcasestr.c compat/fopen_utf8.c \
		encodings/encoding_utf.c file/file_path.c file/file_path_io.c streams/file_stream.c \
		string/stdstring.c time/rtime.c vfs/vfs_implementation.c; do
		[ -f "$comun/$f" ] || continue
		emcc -O2 -c "$comun/$f" -I"$comun/include" -o "$obj/$(echo "$f" | tr / _ | sed 's/\.c$/.o/')"
	done
	rm -f "$TRABAJO/fceumm_extra.a"
	emar rcs "$TRABAJO/fceumm_extra.a" "$obj"/*.o
	enlazar fceumm emcc "$TRABAJO/fceumm_libretro.a" "$TRABAJO/fceumm_extra.a"
}

compilar_genesis() {
	traer "$GENESIS_REPO" "$GENESIS_COMMIT" "$TRABAJO/genesis"
	# Parche del Mega CD (v0.75.0, nucleos/genesis_mcd.patch): la memoria interna y el cartucho de memoria
	# como memoria de partida de libretro (el núcleo solo los escribía en ficheros al cerrar el juego)
	git -C "$TRABAJO/genesis" checkout -q -- .
	git -C "$TRABAJO/genesis" apply "$RAIZ/nucleos/genesis_mcd.patch"
	(cd "$TRABAJO/genesis" && emmake make -f Makefile.libretro platform=emscripten clean >/dev/null && emmake make -f Makefile.libretro platform=emscripten -j"$(nproc)" >/dev/null)
	local salida
	salida="$(ls "$TRABAJO/genesis"/genesis_plus_gx_libretro_emscripten.* | head -1)"
	cp "$salida" "$TRABAJO/genesis_libretro.a"
	# Las funciones de ficheros de libretro-common (rfopen y compañía), de su propia copia
	local obj="$TRABAJO/genesis-extra"
	rm -rf "$obj" && mkdir -p "$obj"
	local comun="$TRABAJO/genesis/libretro/libretro-common"
	for f in compat/compat_strl.c compat/compat_posix_string.c compat/compat_strcasestr.c compat/fopen_utf8.c \
		encodings/encoding_utf.c file/file_path.c file/file_path_io.c streams/file_stream.c \
		streams/file_stream_transforms.c string/stdstring.c time/rtime.c vfs/vfs_implementation.c; do
		[ -f "$comun/$f" ] || continue
		emcc -O2 -c "$comun/$f" -I"$comun/include" -o "$obj/$(echo "$f" | tr / _ | sed 's/\.c$/.o/')"
	done
	rm -f "$TRABAJO/genesis_extra.a"
	emar rcs "$TRABAJO/genesis_extra.a" "$obj"/*.o
	# Con WORKERFS: los discos del Mega CD se leen por su ruta, como los de PlayStation (v0.75.0)
	# PF_TRUCOS (v0.84.0): el motor de trucos de la app (nucleos/trucos.h), aquí para el Mega CD
	PUENTE_EXTRA="-DPF_TRUCOS" ENLACE_EXTRA="-lworkerfs.js" \
		enlazar genesis emcc "$TRABAJO/genesis_libretro.a" "$TRABAJO/genesis_extra.a"
}

compilar_n64() {
	# Nintendo 64 (v0.32.0): Mupen64Plus-Next con GLideN64 (OpenGL ES 3, que en el navegador es WebGL 2;
	# GLES3=1 manda sobre el «GLES := 1» de su Makefile para Emscripten, que lo dejaba en OpenGL ES 2)
	# y el intérprete con caché (en WebAssembly no hay recompilador).
	# Sin -flto (aún sin medir) y con -fno-common: su Makefile pone -fcommon, y en WebAssembly las variables
	# globales sin valor inicial quedan entonces sin definir (g_dev, retro_thread)
	local EMCC_CFLAGS="${OPTIMIZACION//-flto/} -fno-common"
	export EMCC_CFLAGS
	traer "$N64_REPO" "$N64_COMMIT" "$TRABAJO/n64"
	traer "$ZLIB_REPO" "$ZLIB_COMMIT" "$TRABAJO/zlib"
	# Parche para WebGL 2 (v0.32.1, nucleos/n64_webgl.patch): GLideN64 lee la imagen de la tarjeta gráfica
	# con glMapBufferRange de lectura, que WebGL no tiene (devolvía un puntero nulo); se lee con
	# glReadPixels y glGetBufferSubData. Se deja el código como en el commit y se aplica cada vez
	git -C "$TRABAJO/n64" checkout -q -- .
	git -C "$TRABAJO/n64" apply "$RAIZ/nucleos/n64_webgl.patch"
	# Su Makefile pide el zlib de los «ports» de Emscripten, que se descarga aparte: se usa el nuestro.
	# xxHash, con SIMD de WebAssembly, carga una capa de NEON que no compila en C++: va sin ella
	# LDFLAGS=-r: aquí solo interesan las piezas; al enlazarlas su Makefile, faltaría el traductor (v0.143.0)
	(cd "$TRABAJO/n64" && emmake make platform=emscripten GLES3=1 clean >/dev/null &&
		emmake make platform=emscripten GLES3=1 LDFLAGS=-r CPUFLAGS="-DEMSCRIPTEN -DNO_ASM -D\"XXH_HAS_INCLUDE(x)=0\" -I$TRABAJO/zlib -I$RAIZ/nucleos/n64" -j"$(nproc)" >/dev/null)
	# Todas las piezas menos su libco (para WebAssembly no tiene; va la nuestra, con fibras de Emscripten).
	# Sueltas y no en una biblioteca: compila con -fcommon y el enlazador no saca de una biblioteca las
	# variables globales sin valor inicial (g_dev, las funciones de GL de glsym)
	(cd "$TRABAJO/n64" && find "$TRABAJO/n64" -name '*.o' ! -path '*/libretro-common/libco/*' | sort > "$TRABAJO/n64.piezas")
	emcc -O3 -c "$RAIZ/nucleos/libco_emscripten.c" -I"$TRABAJO/n64/libretro-common/include" -o "$TRABAJO/libco_emscripten.o"
	# El dibujo en lotes (nucleos/n64/PuchiGlN64.h)
	em++ -O3 -std=c++20 -c "$RAIZ/nucleos/n64/PuchiGlN64.cpp" -o "$TRABAJO/n64_gl.o"
	# El traductor propio del procesador (v0.143.0, nucleos/n64/Traductor.h): añade sus módulos a la tabla de funciones
	em++ -O3 -std=c++20 -c "$RAIZ/nucleos/n64/Traductor.cpp" -o "$TRABAJO/n64_tr.o"
	# Asyncify solo en las funciones que pueden estar en la pila al cambiar de corrutina (v0.32.1): el
	# camino de la consola hasta la interrupción de vídeo (new_vi), donde cede el control una vez por
	# fotograma, y las funciones del puente que la reanudan. Con todo instrumentado (por defecto, por las
	# llamadas indirectas), GLideN64 y el resto iban más lentos. Si falta una, el núcleo falla al cambiar.
	# De las instrucciones del intérprete, solo las que pueden llegar a la interrupción: saltos (ejecutan
	# la siguiente por puntero), escrituras en memoria (registros MI), ERET, MTC0 y fin y compilación de
	# bloque. Para rehacer la lista: enlazar con -sASYNCIFY_ADVISE -sASYNCIFY_IGNORE_INDIRECT
	local solo
	solo="[$(grep -v '^$' "$RAIZ/nucleos/n64_asyncify.txt" | sed 's/.*/"&"/' | paste -sd,)]"
	# --profiling-funcs: los nombres de las funciones, para saber dónde falla si falla (unos 250 KB)
	# La lista lleva corchetes y asteriscos: sin expansión de nombres de fichero mientras se enlaza
	set -f
	# «Mejorar imagen» (v0.154.0): los filtros de PlayStation 2 y GameCube (nucleos/mejora/mejora.js), desde el puente
	PUENTE_EXTRA="-DPF_GL -DPF_TRUCOS -DPF_MEJORA" \
		ENLACE_EXTRA="-sINITIAL_MEMORY=134217728 -sALLOW_TABLE_GROWTH -sASYNCIFY -sASYNCIFY_ONLY=$solo --profiling-funcs -sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sFULL_ES3 -sGL_ENABLE_GET_PROC_ADDRESS --js-library $RAIZ/nucleos/mejora/mejora.js" \
		enlazar n64 em++ "@$TRABAJO/n64.piezas" "$TRABAJO/libco_emscripten.o" "$TRABAJO/n64_gl.o" "$TRABAJO/n64_tr.o"
	set +f
	# El error original de un fallo dentro del núcleo (con las funciones donde ocurre) se pierde al
	# convertirlo en «Aborted(...)»: se guarda en el módulo para que la app lo anote en el registro
	sed -i 's/catch(e){abort(e)}/catch(e){Module.errorOriginal=e;abort(e)}/' "$SALIDA/n64.js"
	grep -q 'Module.errorOriginal=e' "$SALIDA/n64.js" || { echo "No se ha podido marcar el error original en n64.js" >&2; exit 1; }
}

compilar_zlib() { # zlib propio en $TRABAJO/zlib.a, sin el puerto de Emscripten (que se descarga aparte)
	traer "$ZLIB_REPO" "$ZLIB_COMMIT" "$TRABAJO/zlib"
	local obj="$TRABAJO/zlib-obj"
	rm -rf "$obj" && mkdir -p "$obj"
	for f in adler32 crc32 deflate infback inffast inflate inftrees trees zutil compress uncompr; do
		emcc -O3 ${OPTIMIZACION} -c "$TRABAJO/zlib/$f.c" -o "$obj/zlib_$f.o"
	done
	rm -f "$TRABAJO/zlib.a"
	emar rcs "$TRABAJO/zlib.a" "$obj"/*.o
}

compilar_psx() {
	# PlayStation (v0.37.0): PCSX ReARMed con su receta para Emscripten: sin hilos, sin recompilador
	# (intérprete), GPU de psx_gpu con SIMD de WebAssembly y CHD con libchdr. Lee el disco con fopen:
	# la app monta el fichero en el hilo del motor (WORKERFS) y el núcleo lo lee por sectores, sin
	# copiarlo a la memoria. Sin Asyncify ni corrutinas (las que frenaron la N64).
	traer "$PSX_REPO" "$PSX_COMMIT" "$TRABAJO/psx"
	traer "$ZLIB_REPO" "$ZLIB_COMMIT" "$TRABAJO/zlib"
	# Su receta pide el zlib de los «ports» de Emscripten, que se descarga aparte: se usa el nuestro
	git -C "$TRABAJO/psx" checkout -q -- .
	# Parche de los trucos (v0.52.1, nucleos/psx_trucos.patch): al vaciar la lista, PCSX borraba los
	# trucos sin devolver los valores que habían escrito, y el truco seguía haciendo efecto
	git -C "$TRABAJO/psx" apply "$RAIZ/nucleos/psx_trucos.patch"
	# Parche de la tele (v0.99.1, nucleos/psx_tele.patch): lo que cada parte de PCSX pone en las fotos con las que
	# la consola vuelve atrás al adelantar la imagen (nucleos/psx/Foto.*), y fotogramas sin preparar la imagen
	git -C "$TRABAJO/psx" apply "$RAIZ/nucleos/psx_tele.patch"
	# Traductor propio del procesador a WebAssembly (v0.99.0, nucleos/psx): los enganches en PCSX van en el
	# parche, junto con las sumas del GTE sin comprobar lo que no puede desbordarse
	git -C "$TRABAJO/psx" apply "$RAIZ/nucleos/psx_traductor.patch"
	# Dibujo con WebGL (v0.103.0, nucleos/psx/Hd.*): PCSX apunta lo que recibe su tarjeta gráfica y la app lo repite
	git -C "$TRABAJO/psx" apply "$RAIZ/nucleos/psx_hd.patch"
	sed -i "s|^\(\s*\)CFLAGS += -sUSE_ZLIB=1|\1CFLAGS += -I$TRABAJO/zlib|; s|^\(\s*\)EXTRA_LDFLAGS += -sUSE_ZLIB=1||" "$TRABAJO/psx/Makefile.libretro"
	(cd "$TRABAJO/psx" && emmake make -f Makefile.libretro platform=emscripten clean >/dev/null &&
		emmake make -f Makefile.libretro platform=emscripten CFLAGS_OPT="-O3 $OPTIMIZACION -I$RAIZ/nucleos/psx" -j"$(nproc)" >/dev/null)
	cp "$TRABAJO/psx/pcsx_rearmed_libretro_emscripten.bc" "$TRABAJO/psx_libretro.a"
	compilar_zlib
	local incluir="-DDRC_DISABLE -I$TRABAJO/psx/libpcsxcore -I$TRABAJO/psx/include -I$RAIZ/nucleos/psx"
	# PUCHI_PSX_DIAG=1: con los bancos de pruebas del traductor y del dibujo (nucleos/psx/banco)
	em++ -O3 -fno-exceptions -fno-rtti ${PUCHI_PSX_DIAG:+-DPUCHI_PSX_DIAG} $incluir -c "$RAIZ/nucleos/psx/Traductor.cpp" -o "$TRABAJO/psx_traductor.o"
	emcc -O3 $incluir -c "$RAIZ/nucleos/psx/gte_nf.c" -o "$TRABAJO/psx_gte_nf.o"
	emcc -O3 $incluir -c "$RAIZ/nucleos/psx/Foto.c" -o "$TRABAJO/psx_foto.o"
	emcc -O3 $incluir -c "$RAIZ/nucleos/psx/Hd.c" -o "$TRABAJO/psx_hd.o"
	local banco=()
	if [ -n "${PUCHI_PSX_DIAG:-}" ]; then
		emcc -O3 $incluir -I"$TRABAJO/psx" -c "$RAIZ/nucleos/psx/banco/gp0.c" -o "$TRABAJO/psx_gp0.o"
		banco=("$TRABAJO/psx_gp0.o")
	fi
	ENLACE_EXTRA="-lworkerfs.js -sALLOW_TABLE_GROWTH=1" \
		enlazar psx em++ "${banco[@]}" "$TRABAJO/psx_traductor.o" "$TRABAJO/psx_gte_nf.o" "$TRABAJO/psx_foto.o" "$TRABAJO/psx_hd.o" "$TRABAJO/psx_libretro.a" "$TRABAJO/zlib.a"
}

compilar_fbneo() {
	# Neo Geo (v0.53.0): FinalBurn Neo con solo sus piezas de Neo Geo (SUBSET=neogeo, su propio
	# Makefile.neogeo). Lee el juego por su ruta: el ZIP con el nombre del romset y la BIOS
	# (neogeo.zip) en /sistema. Con su zlib (EXTERNAL_ZLIB=0): el de los «ports» se descarga aparte.
	# REGEN_HEADERS=1 rehace la lista de juegos solo con los de Neo Geo (con perl y gcc del sistema)
	traer "$FBNEO_REPO" "$FBNEO_COMMIT" "$TRABAJO/fbneo"
	git -C "$TRABAJO/fbneo" checkout -q -- .
	# Parche de la partida (nucleos/fbneo_partida.patch): la NVRAM y la tarjeta de memoria, como memoria
	# de partida de libretro, para guardarlas en cuanto cambian (el núcleo solo las escribía al cerrar)
	git -C "$TRABAJO/fbneo" apply "$RAIZ/nucleos/fbneo_partida.patch"
	(cd "$TRABAJO/fbneo/src/burner/libretro" && emmake make platform=emscripten SUBSET=neogeo EXTERNAL_ZLIB=0 clean >/dev/null &&
		emmake make platform=emscripten SUBSET=neogeo EXTERNAL_ZLIB=0 REGEN_HEADERS=1 -j"$(nproc)" >/dev/null 2>&1)
	cp "$TRABAJO/fbneo/src/burner/libretro/fbneo_neogeo_libretro_emscripten.bc" "$TRABAJO/fbneo_libretro.a"
	# Las funciones de ficheros de libretro-common (rfopen y compañía), de su propia copia, como Genesis
	local obj="$TRABAJO/fbneo-extra"
	rm -rf "$obj" && mkdir -p "$obj"
	local comun="$TRABAJO/fbneo/src/burner/libretro/libretro-common"
	for f in compat/compat_strl.c compat/compat_posix_string.c compat/compat_strcasestr.c compat/fopen_utf8.c \
		encodings/encoding_utf.c file/file_path.c file/file_path_io.c streams/file_stream.c \
		streams/file_stream_transforms.c string/stdstring.c time/rtime.c vfs/vfs_implementation.c file/retro_dirent.c; do
		[ -f "$comun/$f" ] || continue
		emcc -O2 -c "$comun/$f" -I"$comun/include" -o "$obj/$(echo "$f" | tr / _ | sed 's/\.c$/.o/')"
	done
	rm -f "$TRABAJO/fbneo_extra.a"
	emar rcs "$TRABAJO/fbneo_extra.a" "$obj"/*.o
	# PF_SALTAR (v0.92.0): fotogramas sin dibujar, para adelantar la imagen en la tele
	PUENTE_EXTRA="-DPF_TRUCOS -DPF_SALTAR" enlazar fbneo em++ "$TRABAJO/fbneo_libretro.a" "$TRABAJO/fbneo_extra.a"
}

compilar_yabause() {
	# Saturn (v0.54.0): Yabause de libretro sin hilos (su receta de Emscripten los pide: el parche quita
	# -pthread y se compila con HAVE_THREADS=0), con su intérprete de SH-2 y dibujo por software. Sin
	# BIOS en /sistema usa la suya emulada. Lee el disco por su ruta, como la PlayStation.
	# Parche (nucleos/yabause.patch): la RAM de respaldo como memoria de partida de libretro (sin
	# fichero), cargar un estado no la toca y dos funciones de lectura con la firma de su tabla
	traer "$YABAUSE_REPO" "$YABAUSE_COMMIT" "$TRABAJO/yabause"
	git -C "$TRABAJO/yabause" checkout -q -- .
	git -C "$TRABAJO/yabause" apply "$RAIZ/nucleos/yabause.patch"
	local dir="$TRABAJO/yabause/yabause/src/libretro"
	(cd "$dir" && emmake make platform=emscripten HAVE_THREADS=0 clean >/dev/null &&
		emmake make platform=emscripten HAVE_THREADS=0 -j"$(nproc)" >/dev/null 2>&1)
	cp "$dir/yabause_libretro_emscripten.bc" "$TRABAJO/yabause_libretro.a"
	# Las funciones de ficheros de libretro-common, de su propia copia, como Genesis y FinalBurn Neo
	local obj="$TRABAJO/yabause-extra"
	rm -rf "$obj" && mkdir -p "$obj"
	local comun="$dir/libretro-common"
	for f in compat/compat_strl.c compat/compat_posix_string.c compat/compat_strcasestr.c compat/fopen_utf8.c \
		encodings/encoding_utf.c file/file_path.c file/file_path_io.c streams/file_stream.c \
		streams/file_stream_transforms.c string/stdstring.c time/rtime.c vfs/vfs_implementation.c file/retro_dirent.c; do
		[ -f "$comun/$f" ] || continue
		emcc -O2 -c "$comun/$f" -I"$comun/include" -o "$obj/$(echo "$f" | tr / _ | sed 's/\.c$/.o/')"
	done
	rm -f "$TRABAJO/yabause_extra.a"
	emar rcs "$TRABAJO/yabause_extra.a" "$obj"/*.o
	PUENTE_EXTRA="-DPF_TRUCOS" ENLACE_EXTRA="-lworkerfs.js" \
		enlazar yabause emcc "$TRABAJO/yabause_libretro.a" "$TRABAJO/yabause_extra.a"
}

for nucleo in ${@:-mgba snes9x melonds fceumm genesis}; do
	"compilar_$nucleo"
done
