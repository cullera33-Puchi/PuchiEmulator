#!/usr/bin/env bash
# Lector de .rar y .7z para los packs de texturas (v0.100.0): libarchive y liblzma compilados a WebAssembly.
#
# Uso: compilar_comprimidos.sh [carpeta de trabajo]. Necesita Emscripten 4.0.10 en el PATH. Las versiones de las dos
# bibliotecas y sus sumas van fijadas aquí; el parche añade a libarchive los .rar de antes en modo sólido y los
# diccionarios de más de 64 MB. De libarchive solo entran los lectores de .rar y .7z, sin ficheros ni cifrado.
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
TRABAJO="${1:-$RAIZ/.nucleos/comprimidos}"
mkdir -p "$TRABAJO"
cd "$TRABAJO"
# Con su propia caché: zlib y bzip2 de Emscripten en la de siempre cambian la compilación de los demás núcleos
export EM_CACHE="$TRABAJO/cache"

bajar() { # <dirección> <fichero> <SHA-256>
	[ -f "$2" ] || curl -sSfL -o "$2" "$1"
	echo "$3  $2" | sha256sum -c --quiet
}
bajar https://github.com/libarchive/libarchive/releases/download/v3.8.4/libarchive-3.8.4.tar.xz libarchive.tar.xz c7b847b57feacf5e182f4d14dd6cae545ac6843d55cb725f58e107cdf1c9ad73
bajar https://github.com/tukaani-project/xz/releases/download/v5.8.2/xz-5.8.2.tar.xz xz.tar.xz 890966ec3f5d5cc151077879e157c0593500a522f413ac50ba26d22a9a145214

if [ ! -d libarchive-3.8.4 ]; then
	tar xf libarchive.tar.xz
	patch -s -d libarchive-3.8.4 -p1 <"$RAIZ/nucleos/libarchive.patch"
fi
if [ ! -f xz/lib/liblzma.a ]; then
	tar xf xz.tar.xz
	emcmake cmake -S xz-5.8.2 -B xz-obra -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS="-O3 -flto" -DCMAKE_INSTALL_PREFIX="$PWD/xz" \
		-DXZ_THREADS=no -DXZ_ENCODERS="" -DXZ_LZIP_DECODER=OFF -DXZ_MICROLZMA_ENCODER=OFF -DXZ_MICROLZMA_DECODER=OFF -DXZ_CHECKS=crc32 \
		-DXZ_NLS=OFF -DXZ_DOC=OFF -DXZ_TOOL_XZ=OFF -DXZ_TOOL_XZDEC=OFF -DXZ_TOOL_LZMADEC=OFF -DXZ_TOOL_LZMAINFO=OFF \
		-DXZ_TOOL_SCRIPTS=OFF -DBUILD_TESTING=OFF >xz.log
	make -C xz-obra -j"$(nproc)" install >>xz.log
fi

FUENTES=libarchive-3.8.4/libarchive
OPCIONES=(-O3 -flto -DHAVE_CONFIG_H -DPLATFORM_CONFIG_H='"config.h"' -I"$RAIZ/nucleos/comprimidos" -I"$FUENTES" -Ixz/include -sUSE_ZLIB=1 -sUSE_BZIP2=1 -Wno-everything)
mkdir -p objetos
for f in acl check_magic entry entry_sparse entry_stat entry_strmode entry_xattr options ppmd7 rb read read_add_passphrase \
	read_set_options read_support_format_7zip read_support_format_rar read_support_format_rar5 string string_sprintf time util \
	virtual blake2sp_ref blake2s_ref; do
	emcc "${OPCIONES[@]}" -c "$FUENTES/archive_$f.c" -o "objetos/$f.o"
done
emcc "${OPCIONES[@]}" -c "$RAIZ/nucleos/comprimidos/principal.c" -o objetos/principal.o
emcc -O3 -flto objetos/*.o xz/lib/liblzma.a -sUSE_ZLIB=1 -sUSE_BZIP2=1 -o "$RAIZ/public/nucleos/comprimidos.js" \
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=crearComprimidos -sENVIRONMENT=web,worker -sALLOW_MEMORY_GROWTH=1 \
	-sMAXIMUM_MEMORY=2GB -sFILESYSTEM=0 -sEXPORTED_RUNTIME_METHODS=HEAPU8,UTF8ToString
ls -la "$RAIZ"/public/nucleos/comprimidos.*
