#!/bin/bash
# carga.sh <salida.z64>: compila carga.c (clang y lld del sistema) y lo pone en un cartucho de azar.py
set -e; A=$(cd "$(dirname "$0")"; pwd); T=$(mktemp -d)
clang --target=mips -mcpu=mips3 -mabi=32 -mno-abicalls -fno-pic -G0 -O2 -ffreestanding -fno-vectorize -Wno-everything -c "$A/carga.c" -o $T/c.o
ld.lld -m elf32btsmip -Ttext=0x80010000 -e inicio --section-start=.text=0x80010000 -o $T/c.elf $T/c.o -T <(echo 'SECTIONS { . = 0x80010000; .text : { *(.text.inicio) *(.text*) *(.rodata*) *(.data*) } . = 0x80100000; .bss : { *(.bss*) *(COMMON) } /DISCARD/ : { *(.reginfo) *(.MIPS*) *(.pdr) *(.comment) } }')
llvm-objcopy -O binary -j .text $T/c.elf $T/c.bin
python3 "$A/azar.py" "$1" 1 1; python3 - "$1" $T/c.bin <<'P'
import sys
r = bytearray(open(sys.argv[1], 'rb').read()); c = open(sys.argv[2], 'rb').read(); assert len(c) < 0x3E000
r[0x1000:0x3F000] = c.ljust(0x3E000, b'\0'); open(sys.argv[1], 'wb').write(r); print('programa', len(c), 'bytes')
P
rm -rf $T
