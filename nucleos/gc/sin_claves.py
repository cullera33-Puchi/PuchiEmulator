#!/usr/bin/env python3
"""Quita de Dolphin las claves de la Wii (las comunes y la de la tarjeta SD), que en GameCube no se usan: ni en el núcleo ni, como líneas borradas, en el
parche. Uso: sin_claves.py <carpeta de Dolphin>. Se puede repetir."""
import pathlib
import re
import sys

f = pathlib.Path(sys.argv[1]) / 'Source/Core/Core/IOS/IOSC.cpp'
t = f.read_text()
i = t.index('void IOSC::LoadDefaultEntries()')
j = t.index('\n}\n', i)
CLAVE = r'\{\{(?:\s*0x[0-9a-fA-F]{2},){15}\s*0x[0-9a-fA-F]{2}\}\}'
CERO = 'std::vector<u8>(AES128_KEY_SIZE)'
trozo, n = re.subn(CLAVE, CERO, t[i:j])
if n + t[i:j].count(CERO) != 6:  # cuatro claves y dos que ya vienen a cero
    sys.exit('sin_claves.py: no están las claves de la Wii donde se esperaba')
if n:
    f.write_text(t[:i] + trozo + t[j:])
