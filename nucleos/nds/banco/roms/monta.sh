#!/bin/bash
# monta.sh nombre [-DTRABAJO=n ...]: compila los dos procesadores y monta roms/<nombre>.nds con la cabecera de nds() (scripts/roms_prueba.py)
set -e
cd "$(dirname "$0")"; n=$1; shift; t=$(mktemp -d)
F="-ffreestanding -fno-builtin -nostdlib -O2 -fno-tree-vectorize -Wall -Wno-unused"
cat > $t/9.ld <<'L'
ENTRY(_start)
SECTIONS { . = 0x02000000; .inicio : { *(.inicio) } .text : { *(.text*) *(.rodata*) *(.data*) } . = ALIGN(4); __itcm_carga = .; .itcm 0x01FF8000 : AT(__itcm_carga) { __itcm_ini = .; *(.itcm) . = ALIGN(4); __itcm_fin = .; } . = __itcm_carga + SIZEOF(.itcm); __bss_ini = .; .bss : { *(.bss*) *(COMMON) } . = ALIGN(4); __bss_fin = .; }
L
cat > $t/7.ld <<'L'
ENTRY(_start)
SECTIONS { . = 0x037F8000; .inicio : { *(.inicio) } .text : { *(.text*) *(.rodata*) *(.data*) } . = ALIGN(4); __bss_ini = .; .bss : { *(.bss*) *(COMMON) } . = ALIGN(4); __bss_fin = .; }
L
G=arm-none-eabi-gcc
$G $F "$@" -mcpu=arm946e-s -marm -mthumb-interwork -c arm9.c -o $t/a.o
$G $F "$@" -mcpu=arm946e-s -mthumb -mthumb-interwork -Os -c pulgar.c -o $t/p.o
$G -c arm9.S -o $t/s.o
O="$t/a.o $t/p.o"
# Con un programa al azar (azar.py), solo el arranque y él
for x in "$@"; do case $x in -DAZAR=*) $G -Wa,-W -c ${x#-DAZAR=} -o $t/z.o; O=$t/z.o;; esac; done
$G -nostdlib -T $t/9.ld $t/s.o $O -lgcc -o $t/9.elf
$G $F "$@" -mcpu=arm7tdmi -mthumb -mthumb-interwork -Os -c arm7.c -o $t/a7.o
$G -mcpu=arm7tdmi -c arm7.S -o $t/s7.o
$G -mcpu=arm7tdmi -mthumb -nostdlib -T $t/7.ld $t/s7.o $t/a7.o -lgcc -o $t/7.elf
arm-none-eabi-objcopy -O binary -R .bss $t/9.elf $t/9.bin
arm-none-eabi-objcopy -O binary -R .bss $t/7.elf $t/7.bin
cp $t/9.elf $n.9.elf
python3 - $t/9.bin $t/7.bin $n.nds <<'P'
import sys
def crc(d):
    c = 0xFFFF
    for b in d:
        c ^= b
        for _ in range(8): c = (c >> 1) ^ 0xA001 if c & 1 else c >> 1
    return c
a, b = (open(f, 'rb').read() for f in sys.argv[1:3])
a += bytes(-len(a) % 4); b += bytes(-len(b) % 4)
o9, o7 = 0x200, (0x200 + len(a) + 0x1FF) & ~0x1FF
rom = bytearray(0x40000)
assert o7 + len(b) < len(rom)
rom[0:12] = b'PUCHIPRUEBA '; rom[12:16] = b'PPRU'; rom[16:18] = b'00'
rom[o9:o9 + len(a)] = a; rom[o7:o7 + len(b)] = b
for o, v in [(0x20, o9), (0x24, 0x02000000), (0x28, 0x02000000), (0x2C, len(a)), (0x30, o7), (0x34, 0x037F8000), (0x38, 0x037F8000), (0x3C, len(b)), (0x80, len(rom)), (0x84, 0x200)]:
    rom[o:o + 4] = v.to_bytes(4, 'little')
rom[0x15E:0x160] = crc(bytes(rom[:0x15E])).to_bytes(2, 'little')
open(sys.argv[3], 'wb').write(rom)
print(sys.argv[3], len(a), len(b))
P
rm -rf $t
