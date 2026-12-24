#!/usr/bin/env python3
"""Pack de prueba de las texturas en HD de GameCube (v0.134.0): todo propio.

    python3 scripts/gc_disco/texturas.py    # escribe tests/fixtures/prueba-gc-hd.zip

Lleva una imagen para la única textura del disco de prueba (prueba-gc.iso, 16 x 16 en RGB565), con el nombre que le da
Dolphin: la mitad izquierda azul y la derecha amarilla. La suma (XXH64) se calcula aquí desde cero, para que compruebe la del
núcleo."""
import pathlib
import struct
import sys
import zipfile
import zlib

AQUI = pathlib.Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(AQUI))
from generar import textura  # noqa: E402

M = (1 << 64) - 1
P = (0x9E3779B185EBCA87, 0xC2B2AE3D27D4EB4F, 0x165667B19E3779F9, 0x85EBCA77C2B2AE63, 0x27D4EB2F165667C5)


def gira(x: int, n: int) -> int:
    return ((x << n) | (x >> (64 - n))) & M


def xxh64(b: bytes) -> int:
    """La suma XXH64 (Yann Collet, BSD) de un múltiplo de 32 bytes"""
    assert b and len(b) % 32 == 0
    v = [(P[0] + P[1]) & M, P[1], 0, (-P[0]) & M]
    for i in range(0, len(b), 32):
        for k, x in enumerate(struct.unpack_from('<4Q', b, i)):
            v[k] = gira((v[k] + x * P[1]) & M, 31) * P[0] & M
    h = sum(gira(x, n) for x, n in zip(v, (1, 7, 12, 18))) & M
    for x in v:
        h = ((h ^ gira(x * P[1] & M, 31) * P[0] & M) * P[0] + P[3]) & M
    h = (h + len(b)) & M
    for n, p in ((33, P[1]), (29, P[2])):
        h = (h ^ h >> n) * p & M
    return h ^ h >> 32


def png(w: int, h: int, punto) -> bytes:
    trozo = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    filas = b''.join(b'\0' + b''.join(bytes(punto(x, y)) for x in range(w)) for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + trozo(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + trozo(b'IDAT', zlib.compress(filas, 9)) + trozo(b'IEND', b'')


def main() -> None:
    nombre = f'tex1_16x16_{xxh64(textura()):016x}_4'
    destino = AQUI.parents[1] / 'tests' / 'fixtures' / 'prueba-gc-hd.zip'
    with zipfile.ZipFile(destino, 'w') as z:
        for ruta, datos in ((f'ZPC/{nombre}.png', png(64, 64, lambda x, y: (0, 0, 255) if x < 32 else (255, 255, 0))),
                            ('ZPC/leeme.txt', b'Pack de prueba de PuchiEmulator\n')):
            z.writestr(zipfile.ZipInfo(ruta, (2026, 1, 1, 0, 0, 0)), datos, zipfile.ZIP_DEFLATED)
    print(destino.name, nombre)


if __name__ == '__main__':
    main()
