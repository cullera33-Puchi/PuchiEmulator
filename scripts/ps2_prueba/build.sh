#!/bin/sh
# Builds the EE test ELFs (MIPS II subset, little-endian, o32, entry 0x00100000).
# ee_blocksN: N distinct 6-instruction basic blocks (gen_blocks.py).
set -e
cd "$(dirname "$0")"
for t in ee_self ee_mix ee_nocall; do
  llvm-mc -triple=mipsel -mcpu=mips2 -filetype=obj $t.s -o $t.o
  ld.lld -m elf32ltsmip --no-pie -static -z max-page-size=4096 -T link.ld $t.o -o $t.elf
done
for n in 500 3000 30000; do
  python3 gen_blocks.py $n > /dev/null
  name=ee_blocks$n; [ $n = 30000 ] && name=ee_blocks
  llvm-mc -triple=mipsel -mcpu=mips2 -filetype=obj ee_blocks.s -o $name.o
  ld.lld -m elf32ltsmip --no-pie -static -z max-page-size=4096 -T link.ld $name.o -o $name.elf
done
