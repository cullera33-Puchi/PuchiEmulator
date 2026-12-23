#!/usr/bin/env python3
"""Pack de texturas de PlayStation de prueba (v0.101.0): imágenes propias con nombres como los de DuckStation.

    python3 scripts/psx_texturas.py            # escribe tests/fixtures/prueba-psx-texturas.rar

De momento la app solo mira los packs de PlayStation; las sumas de los nombres son inventadas.
"""
import struct
import sys
import zlib
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / 'scripts/psp_disco'))
from comprimidos import FIRMA, bloque, fichero, principal, vint  # noqa: E402


def png(w: int, h: int, color: bytes) -> bytes:
    trozo = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    filas = (b'\0' + color * w) * h
    return b'\x89PNG\r\n\x1a\n' + trozo(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + trozo(b'IDAT', zlib.compress(filas, 9)) + trozo(b'IEND', b'')


C = 'Pack de prueba/SLUS-00000/replacements/'
FICHEROS = [
    ('Pack de prueba/SLUS-00000/config.yaml', b'# Pack de prueba\nReducePaletteRange: true\n'),
    (C + 'texupload-P4-0123456789ABCDEF-00112233445566AA-64x64-0-0-64x64-P0-15.png', png(256, 256, b'\xff\x80\x00\xff')),
    (C + 'texupload-STP8-1123456789ABCDEF-00112233445566BB-128x64-16-0-32x64-P0-200.png', png(128, 256, b'\x00\x80\xff\xff')),
    (C + 'vram-write-00112233445566778899AABBCCDDEEFF.png', png(64, 32, b'\x80\x00\xff\xff')),
]

if __name__ == '__main__':
    r = FIRMA + principal() + b''.join(fichero(n, d, d) for n, d in FICHEROS) + bloque(5, 0, vint(0))
    (RAIZ / 'tests/fixtures/prueba-psx-texturas.rar').write_bytes(r)
