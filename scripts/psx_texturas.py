#!/usr/bin/env python3
"""Pack de texturas de PlayStation de prueba (v0.104.0) para prueba-psx-dibujo.bin: imágenes propias, con los nombres de
DuckStation y las sumas de verdad de las texturas de ese disco.

    python3 scripts/psx_texturas.py       # escribe tests/fixtures/prueba-psx-texturas.zip y .rar

- La textura de 16 colores, entera, por envío y con los 7 primeros colores de la paleta: un marco amarillo con rayas de
  un punto de la imagen (un cuarto de punto de la consola) y un hueco transparente en el centro.
- La de 256, por partes: arriba, 24 filas por página (naranja); abajo, por envío, semitransparente (cian). En medio
  quedan 8 filas de la del juego.
- Con la misma textura y otra paleta, una imagen negra que no tiene que salir nunca.
"""
import struct
import sys
import zipfile
import zlib
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(RAIZ / 'scripts'), str(RAIZ / 'scripts/psp_disco')]
from comprimidos import FIRMA, bloque, fichero, principal, vint  # noqa: E402
from roms_prueba import psx_escena  # noqa: E402

M = (1 << 64) - 1
P32 = 0x9E3779B1, 0x85EBCA77, 0xC2B2AE3D
P64 = 0x9E3779B185EBCA87, 0xC2B2AE3D27D4EB4F, 0x165667B19E3779F9, 0x85EBCA77C2B2AE63, 0x27D4EB2F165667C5
# Los números de xxHash (de Yann Collet, BSD de 2 cláusulas)
K = bytes.fromhex(
    'b8fe6c3923a44bbe7c01812cf721ad1cded46de9839097db7240a4a4b7b3671fcb79e64eccc0e578825ad07dccff7221b8084674f743248ee03590e6813a264c'
    '3c2852bb91c300cb88d0658b1b532ea371644897a20df94e3819ef46a9deacd8a8fa763fe39c343ff9dcbbc7c70b4f1d8a51e04bcdb45931c89f7ec9d9787364'
    'eac5ac8334d3ebc3c581a0fffa1363eb170ddd51b7f0da49d316552629d4689e2b16be587d47a1fc8ff8b8d17ad031ce45cb3a8f95160428afd7fbcabb4b407e')


def xxh3(b: bytes) -> int:
    """XXH3 de 64 bits sin semilla, la suma de los nombres de DuckStation. Solo hasta 16 octetos y desde 241."""
    l64 = lambda d, i: struct.unpack_from('<Q', d, i)[0]
    plegar = lambda x, y: (x * y & M) ^ (x * y >> 64)

    def fin(h: int) -> int:
        h = (h ^ h >> 37) * 0x165667919E3779F9 & M
        return h ^ h >> 32
    n = len(b)
    if 8 < n <= 16:
        x = l64(b, 0) ^ l64(K, 24) ^ l64(K, 32)
        y = l64(b, n - 8) ^ l64(K, 40) ^ l64(K, 48)
        return fin(n + int.from_bytes(x.to_bytes(8, 'little'), 'big') + y + plegar(x, y) & M)
    assert n > 240
    a = [P32[2], *P64[:4], P32[1], P64[4], P32[0]]

    def franja(i: int, k: int) -> None:
        for j in range(8):
            v = l64(b, i + j * 8)
            c = v ^ l64(K, k + j * 8)
            a[j ^ 1] = a[j ^ 1] + v & M
            a[j] = a[j] + (c & 0xFFFFFFFF) * (c >> 32) & M
    bloques = (n - 1) // 1024
    for q in range(bloques):
        for s in range(16):
            franja(q * 1024 + s * 64, s * 8)
        for j in range(8):
            a[j] = (a[j] ^ a[j] >> 47 ^ l64(K, 128 + j * 8)) * P32[0] & M
    for s in range((n - 1 - bloques * 1024) // 64):
        franja(bloques * 1024 + s * 64, s * 8)
    franja(n - 64, 192 - 64 - 7)
    return fin(n * P64[0] + sum(plegar(a[j * 2] ^ l64(K, 11 + j * 16), a[j * 2 + 1] ^ l64(K, 19 + j * 16)) for j in range(4)) & M)


def png(w: int, h: int, punto) -> bytes:
    trozo = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    filas = b''.join(b'\0' + b''.join(bytes(punto(x, y)) for x in range(w)) for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + trozo(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + trozo(b'IDAT', zlib.compress(filas, 9)) + trozo(b'IEND', b'')


def envios() -> list[bytes]:
    """Los cuatro envíos del disco (psx_escena): textura, paleta, textura y paleta."""
    d = psx_escena()[4:]
    salen = []
    while len(salen) < 4:
        assert d[3] == 0xA0
        w, h = struct.unpack_from('<HH', d, 8)
        salen.append(d[12:12 + w * h * 2])
        d = d[12 + w * h * 2:]
    return salen


def ficheros() -> list[tuple[str, bytes]]:
    una, paleta, otra, paleta2 = envios()
    c = 'Pack de prueba/SLUS-00000/replacements/'
    suma = lambda b: f'{xxh3(b):016X}'

    def marco(x: int, y: int) -> tuple[int, int, int, int]:
        if 96 <= x < 160 and 96 <= y < 160:
            return 0, 0, 0, 0
        if min(x, y, 255 - x, 255 - y) < 32:
            return (255, 255, 0, 255)
        return (255, 0, 255, 255) if x & 1 else (0, 0, 255, 255)
    return [
        ('Pack de prueba/SLUS-00000/config.yaml', b'# Pack de prueba\nReducePaletteRange: true\n'),
        (f'{c}A/texupload-P4-{suma(una)}-{suma(paleta[:14])}-16x64-0-0-64x64-P0-6.png', png(256, 256, marco)),
        (f'{c}A/texupload-P4-{suma(una)}-0123456789ABCDEF-16x64-0-0-64x64-P0-15.png', png(256, 256, lambda x, y: (0, 0, 0, 255))),
        (f'{c}B/texpage-P8-{suma(otra[:24 * 64])}-{suma(paleta2)}-128x256-0-0-64x24-P0-255.png', png(256, 96, lambda x, y: (255, 128, 0, 255))),
        (f'{c}B/texupload-STP8-{suma(otra)}-{suma(paleta2)}-32x64-0-32-64x32-P0-255.png', png(256, 128, lambda x, y: (0, 255, 255, 128))),
    ]


if __name__ == '__main__':
    destino = RAIZ / 'tests/fixtures/prueba-psx-texturas.zip'
    lista = ficheros()
    with zipfile.ZipFile(destino, 'w') as z:
        for nombre, datos in lista:
            f = zipfile.ZipInfo(nombre, (2026, 12, 23, 0, 0, 0))
            f.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(f, datos)
    destino.with_suffix('.rar').write_bytes(FIRMA + principal() + b''.join(fichero(n, d, d) for n, d in lista) + bloque(5, 0, vint(0)))
    print('\n'.join(n for n, _ in lista))
