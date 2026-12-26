#!/bin/bash
# azares.sh <núcleo> <desde> <hasta> [fotogramas]: programas al azar comparados con el intérprete, de tres en tres
cd "$(dirname "$0")"; t=${TMPDIR:-/tmp}/azares-$$; mkdir -p $t
seq $2 $3 | xargs -P 3 -I{} bash -c 'python3 azar.py {} '$t'/{}.nds 2>&1 | head -3; [ -f '$t'/{}.nds ] && AJUSTES=${AJUSTES:-1=6} timeout 90 node arm9.mjs '$1' '$t'/{}.nds '${4:-16}' 2>&1 | tail -30 > '$t'/{}.txt || echo "{} FALLA $?"; head -1 '$t'/{}.txt'
echo "carpeta $t"
