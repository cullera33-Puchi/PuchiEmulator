#!/usr/bin/env bash
# Compila el programa de prueba de PS Vita y deja tests/fixtures/prueba-vita.zip.
#
# Requisitos: gcc-arm-none-eabi, python3 y dos proyectos libres de vitasdk ya preparados (ver README.md):
#   HERRAMIENTAS=<carpeta con vita-elf-create, vita-make-fself, vita-mksfoex y vita-libs-gen-2 (vita-toolchain)>
#   CABECERAS=<copia de vitasdk/vita-headers>
set -euo pipefail
cd "$(dirname "$0")"
AQUI=$PWD
OBRA=${OBRA:-$AQUI/../../.nucleos/vita_disco}
mkdir -p "$OBRA/funciones" "$OBRA/objetos"

# Las llamadas al sistema, por su número: vitasdk las genera a partir de su lista
"$HERRAMIENTAS/vita-libs-gen-2" -yml="$CABECERAS/db/360" -output="$OBRA/funciones" -cmake=true >/dev/null
for l in SceSysmem_SceSysmem SceLibKernel_ SceKernelThreadMgr_SceThreadmgr SceIofilemgr_ SceDisplay_SceDisplay_ \
	SceDisplay_SceDisplayUser_ SceCtrl_SceCtrl_ SceTouch_SceTouch_ SceAudio_ SceProcessmgr_SceProcessmgr_; do
	for f in "$OBRA/funciones/$l"*.S; do
		arm-none-eabi-gcc -DGEN_WEAK_EXPORTS=0 -Wa,--defsym,GEN_WEAK_EXPORTS=0 -c "$f" -o "$OBRA/objetos/$(basename "$f" .S).o"
	done
done
rm -f "$OBRA/libfunciones.a"
arm-none-eabi-ar rcs "$OBRA/libfunciones.a" "$OBRA"/objetos/*.o

ID=PUCH00001
arm-none-eabi-gcc -march=armv7-a -mtune=cortex-a9 -mfpu=neon -mfloat-abi=hard -mthumb -O2 -ffreestanding -fno-builtin \
	-fshort-enums -w -isystem "$CABECERAS/include" -nostdlib -Wl,-q -Wl,-T,enlace.ld -Wl,-z,nocopyreloc prueba.c \
	"$OBRA/libfunciones.a" -lgcc -o "$OBRA/prueba.elf"
"$HERRAMIENTAS/vita-elf-create" "$OBRA/prueba.elf" "$OBRA/prueba.velf" >/dev/null
rm -rf "${OBRA:?}/$ID"
mkdir -p "$OBRA/$ID/sce_sys"
# -s: programa «seguro», sin cifrar ni firmar
"$HERRAMIENTAS/vita-make-fself" -s "$OBRA/prueba.velf" "$OBRA/$ID/eboot.bin"
"$HERRAMIENTAS/vita-mksfoex" -s TITLE_ID=$ID "Prueba Puchi" "$OBRA/$ID/sce_sys/param.sfo"
SALIDA=${SALIDA:-$AQUI/../../tests/fixtures/prueba-vita.zip}
python3 - "$OBRA" "$ID" "$SALIDA" <<'PY'
import sys, zipfile
obra, ident, salida = sys.argv[1:]
with zipfile.ZipFile(salida, 'w', zipfile.ZIP_DEFLATED) as z:
    for ruta in ('eboot.bin', 'sce_sys/param.sfo'):
        i = zipfile.ZipInfo(f'{ident}/{ruta}', (2026, 12, 22, 0, 0, 0))
        i.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(i, open(f'{obra}/{ident}/{ruta}', 'rb').read())
PY
ls -la "$SALIDA"
