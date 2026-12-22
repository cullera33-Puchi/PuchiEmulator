#!/usr/bin/env python3
"""Pack de texturas en HD de prueba (v0.90.0) para el disco de prueba de PSP: imágenes propias, como los de PPSSPP.

    python3 scripts/psp_disco/texturas.py            # escribe tests/fixtures/prueba-psp-texturas.zip

El pack dice ser de otra versión del juego (otro código y otra dirección de memoria), así que las texturas solo se
encuentran por su contenido. Sustituye las dos del cuadro con textura: la primera, por un PNG de 256 x 256 (cuatro
veces más grande) y la segunda, por un DDS (BC3) cuyo nombre no coincide en las mayúsculas.
"""
import pathlib
import struct
import zipfile
import zlib

SALIDA = pathlib.Path(__file__).resolve().parents[2] / 'tests/fixtures/prueba-psp-texturas.zip'
M = 0xFFFFFFFF


def xxh32(b: bytes, semilla: int) -> int:
    """XXH32, la suma con la que PPSSPP reconoce una textura."""
    p1, p2, p3, p4, p5 = 2654435761, 2246822519, 3266489917, 668265263, 374761393
    gira = lambda x, r: (x << r | x >> 32 - r) & M
    v = [semilla + p1 + p2 & M, semilla + p2 & M, semilla, semilla - p1 & M]
    largo = len(b) // 16 * 16
    for i, (x,) in enumerate(struct.iter_unpack('<I', b[:largo])):
        v[i % 4] = gira(v[i % 4] + x * p2 & M, 13) * p1 & M
    h = (sum(gira(x, r) for x, r in zip(v, (1, 7, 12, 18))) if largo else semilla + p5) + len(b) & M
    for (x,) in struct.iter_unpack('<I', b[largo:len(b) // 4 * 4]):
        h = gira(h + x * p3 & M, 17) * p4 & M
    for x in b[len(b) // 4 * 4:]:
        h = gira(h + x * p5 & M, 11) * p1 & M
    h = (h ^ h >> 15) * p2 & M
    h = (h ^ h >> 13) * p3 & M
    return h ^ h >> 16


def del_disco(colores: list[int]) -> bytes:
    """Una textura del programa (hacer_textura, en prueba.c): cuatro cuadrantes de 32 x 32."""
    return b''.join(struct.pack('<I', colores[(y >= 32) * 2 + (x >= 32)]) for y in range(64) for x in range(64))


def png(lado: int, colores: list[tuple[int, int, int]]) -> bytes:
    trozo = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    filas = b''.join(b'\0' + b''.join(bytes(colores[(y >= lado // 2) * 2 + (x >= lado // 2)]) for x in range(lado)) for y in range(lado))
    return b'\x89PNG\r\n\x1a\n' + trozo(b'IHDR', struct.pack('>IIBBBBB', lado, lado, 8, 2, 0, 0, 0)) + trozo(b'IDAT', zlib.compress(filas, 9)) + trozo(b'IEND', b'')


def dds(lado: int, colores: list[tuple[int, int, int]]) -> bytes:
    """BC3 con cada bloque de un solo color."""
    cabecera = struct.pack('<4sIIIIIII44xIIIIIIIIIIIII', b'DDS ', 124, 0x81007, lado, lado, lado * lado, 0, 1, 32, 4, struct.unpack('<I', b'DXT5')[0], 0, 0, 0, 0, 0, 0x1000, 0, 0, 0, 0)
    bloques = b''
    for y in range(0, lado, 4):
        for x in range(0, lado, 4):
            r, g, b = colores[(y >= lado // 2) * 2 + (x >= lado // 2)]
            c = r >> 3 << 11 | g >> 2 << 5 | b >> 3
            bloques += b'\xff\xff' + bytes(6) + struct.pack('<HHI', c, c, 0)
    return cabecera + bloques


def main() -> None:
    claves = [f'0BADF00000000606{xxh32(del_disco(c), 0xBACD7814):08x}' for c in
              ([0xFF0000FF, 0xFF00FF00, 0xFFFF0000, 0xFF00FFFF], [0xFFFF00FF, 0xFFFFFF00, 0xFFFFFFFF, 0xFF0080FF])]
    ini = f'''; Pack de prueba de PuchiEmulator, con imágenes propias
[games]
ULUS00000 = textures.ini
[options]
version = 1
hash = xxh32
[hashes]
{claves[0]} = primera.png
{claves[1]} = otras/segunda.dds
'''
    carpeta = 'Pack de prueba/ULUS00000'
    with zipfile.ZipFile(SALIDA, 'w') as z:
        for nombre, datos in ((f'{carpeta}/textures.ini', ini.encode()), (f'__MACOSX/{carpeta}/._textures.ini', b'nada'),
                              (f'{carpeta}/primera.png', png(256, [(255, 128, 0), (0, 128, 255), (128, 0, 255), (128, 255, 0)])),
                              (f'{carpeta}/Otras/Segunda.DDS', dds(128, [(64, 64, 64), (192, 0, 64), (0, 192, 64), (64, 0, 192)]))):
            f = zipfile.ZipInfo(nombre, (2026, 12, 22, 0, 0, 0))
            f.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(f, datos)
    print(SALIDA.name, SALIDA.stat().st_size)


if __name__ == '__main__':
    main()
