"""Disco y packs de prueba de las texturas en HD de PlayStation 2 (v0.133.0): todo propio.

    python3 scripts/ps2_texturas.py    # escribe tests/fixtures/prueba-ps2-hd.iso, prueba-ps2-hd.zip y prueba-ps2-hd-2.zip

El disco dibuja doce cuadros, cada uno con una textura gris de otra clase: con paleta y sin ella, más pequeña que un bloque,
una zona de otra, con niveles de detalle, en los bits altos de otra imagen... El pack lleva, con los nombres de PCSX2, una
imagen para once de ellas: la mitad izquierda de un color y la derecha de otro. El segundo pack es una actualización: cambia
solo la primera.

Los nombres se calculan aquí desde cero, con las tablas del manual de la GS y XXH3 en Python, para que comprueben los del
núcleo (nucleos/ps2/gs/PuchiHdPs2.inc)."""
import struct
import sys
import zipfile
import zlib
from pathlib import Path

M = (1 << 64) - 1

# ---- XXH3 de 64 bits (Yann Collet, BSD): entradas de 17 a 128 bytes y de más de 240, que son las que hay aquí ----
SECRETO = bytes.fromhex(
    'b8fe6c3923a44bbe7c01812cf721ad1cded46de9839097db7240a4a4b7b3671fcb79e64eccc0e578825ad07dccff7221'
    'b8084674f743248ee03590e6813a264c3c2852bb91c300cb88d0658b1b532ea371644897a20df94e3819ef46a9deacd8'
    'a8fa763fe39c343ff9dcbbc7c70b4f1d8a51e04bcdb45931c89f7ec9d9787364eac5ac8334d3ebc3c581a0fffa1363eb'
    '170ddd51b7f0da49d316552629d4689e2b16be587d47a1fc8ff8b8d17ad031ce45cb3a8f95160428afd7fbcabb4b407e'
)
P32 = (0x9E3779B1, 0x85EBCA77, 0xC2B2AE3D)
P64 = (0x9E3779B185EBCA87, 0xC2B2AE3D27D4EB4F, 0x165667B19E3779F9, 0x85EBCA77C2B2AE63, 0x27D4EB2F165667C5)


def _u64(b: bytes, i: int) -> int:
    return struct.unpack_from('<Q', b, i)[0]


def _pliega(a: int, b: int) -> int:
    p = a * b
    return (p & M) ^ (p >> 64)


def _avalancha(h: int) -> int:
    h ^= h >> 37
    h = h * 0x165667919E3779F9 & M
    return h ^ h >> 32


def xxh3(b: bytes) -> int:
    n = len(b)
    if 16 < n <= 128:
        mezcla = lambda i, s: _pliega(_u64(b, i) ^ _u64(SECRETO, s), _u64(b, i + 8) ^ _u64(SECRETO, s + 8))
        h = n * P64[0] & M
        for k in range((n - 1) // 32, -1, -1):
            h += mezcla(16 * k, 32 * k) + mezcla(n - 16 * (k + 1), 32 * k + 16)
        return _avalancha(h & M)
    assert n > 240
    suma = [P32[2], P64[0], P64[1], P64[2], P64[3], P32[1], P64[4], P32[0]]

    def tramo(datos: bytes, s: int) -> None:
        for i in range(8):
            d = _u64(datos, i * 8)
            k = d ^ _u64(SECRETO, s + i * 8)
            suma[i ^ 1] = suma[i ^ 1] + d & M
            suma[i] = suma[i] + (k & 0xFFFFFFFF) * (k >> 32) & M

    por_bloque = (192 - 64) // 8
    bloques = (n - 1) // (64 * por_bloque)
    for q in range(bloques):
        for t in range(por_bloque):
            tramo(b[(q * por_bloque + t) * 64:][:64], t * 8)
        for i in range(8):
            suma[i] = (suma[i] ^ suma[i] >> 47 ^ _u64(SECRETO, 192 - 64 + i * 8)) * P32[0] & M
    base = bloques * por_bloque * 64
    for t in range((n - 1 - base) // 64):
        tramo(b[base + t * 64:][:64], t * 8)
    tramo(b[n - 64:], 192 - 64 - 7)
    h = n * P64[0] & M
    for i in range(4):
        h += _pliega(suma[i * 2] ^ _u64(SECRETO, 11 + i * 16), suma[i * 2 + 1] ^ _u64(SECRETO, 11 + i * 16 + 8))
    return _avalancha(h & M)


# ---- La memoria de la GS: dónde va cada punto dentro de su bloque de 256 bytes, y cada bloque en su página ----
BLOQUES_32 = [[0, 1, 4, 5, 16, 17, 20, 21], [2, 3, 6, 7, 18, 19, 22, 23], [8, 9, 12, 13, 24, 25, 28, 29], [10, 11, 14, 15, 26, 27, 30, 31]]
COLUMNA_32 = [[0, 1, 4, 5, 8, 9, 12, 13], [2, 3, 6, 7, 10, 11, 14, 15]]
_f8 = lambda f: f + [x + 2 for x in f]
COLUMNA_8 = [_f8([0, 4, 16, 20, 32, 36, 48, 52]), _f8([8, 12, 24, 28, 40, 44, 56, 60]), _f8([33, 37, 49, 53, 1, 5, 17, 21]), _f8([41, 45, 57, 61, 9, 13, 25, 29]),
             _f8([96, 100, 112, 116, 64, 68, 80, 84]), _f8([104, 108, 120, 124, 72, 76, 88, 92]), _f8([65, 69, 81, 85, 97, 101, 113, 117]), _f8([73, 77, 89, 93, 105, 109, 121, 125])]
_f4 = lambda f: [x + d for d in (0, 2, 4, 6) for x in f]
COLUMNA_4 = [_f4([0, 8, 32, 40, 64, 72, 96, 104]), _f4([16, 24, 48, 56, 80, 88, 112, 120]), _f4([65, 73, 97, 105, 1, 9, 33, 41]), _f4([81, 89, 113, 121, 17, 25, 49, 57]),
             _f4([192, 200, 224, 232, 128, 136, 160, 168]), _f4([208, 216, 240, 248, 144, 152, 176, 184]), _f4([129, 137, 161, 169, 193, 201, 225, 233]), _f4([145, 153, 177, 185, 209, 217, 241, 249])]


def bloques(psm: int, w: int, h: int, punto) -> bytes:
    """Los bloques de una textura, por filas, como quedan en la memoria"""
    bw, bh = {0x00: (8, 8), 0x13: (16, 16), 0x14: (32, 16)}[psm]
    b = b''
    for y0 in range(0, h, bh):
        for x0 in range(0, w, bw):
            m = bytearray(256)
            for y in range(bh):
                for x in range(bw):
                    v = punto(x0 + x, y0 + y)
                    if psm == 0x00:
                        struct.pack_into('<I', m, (y // 2 * 16 + COLUMNA_32[y & 1][x]) * 4, v)
                    elif psm == 0x13:
                        m[y // 8 * 128 + COLUMNA_8[y & 7][x]] = v
                    else:
                        i = y // 8 * 256 + COLUMNA_4[y & 7][x]
                        m[i // 2] |= v << 4 * (i & 1)
            b += bytes(m)
    return b


# ---- Las texturas del disco ----
TA0, TA1 = 0x60, 0x80
TEXA = TA0 | TA1 << 32
gris = lambda v: v | v << 8 | v << 16
# Todas las paletas dan grises parecidos: el dibujo de dentro solo sirve para la suma
PALETA_256 = [gris(0x40 + i % 16) | 0x80 << 24 for i in range(256)]
PALETA_16 = [gris((0x40 + i % 4 * 8) & 0xF8) for i in range(16)]  # en 16 bits; el bit de arriba, en los impares
indice = lambda x, y: x * 7 + y * 13 ^ x * y >> 3


class Caso:
    def __init__(self, psm: int, w: int, h: int, colores=((220, 40, 40), (40, 220, 40)), clamp: int = 0, zona=None, uv=None, niveles: int = 0, semilla: int = 0, nombre: bool = True):
        self.psm, self.w, self.h, self.colores, self.clamp, self.zona, self.uv, self.niveles, self.semilla, self.nombre = psm, w, h, colores, clamp, zona, uv or (0, 0, w, h), niveles, semilla, nombre
        self.bloque = 0

    @property
    def paleta(self):
        return {0x13: PALETA_256, 0x1B: PALETA_256, 0x14: PALETA_16}.get(self.psm)

    def punto(self, x: int, y: int, nivel: int = 0) -> int:
        i = indice(x + nivel * 5, y + self.semilla)
        if self.paleta:
            return i & (15 if self.psm == 0x14 else 255)
        if self.psm == 0x02:
            c = 8 + i % 2
            return c | c << 5 | c << 10 | (i % 3 == 0) << 15
        return gris(0x40 + i % 16) | (0x80 << 24 if self.psm == 0 else 0x55 << 24)

    def suma(self) -> int:
        if not self.zona and self.psm in (0x00, 0x13, 0x14) and self.w >= 32 and self.h >= 16:
            return xxh3(b''.join(bloques(self.psm, self.w >> n, self.h >> n, lambda x, y: self.punto(x, y, n)) for n in range(self.niveles + 1)))
        x0, y0, w, h = self.zona or (0, 0, self.w, self.h)
        if self.paleta:
            # Dentro del bloque se cuenta por puntos, que aquí son bytes
            return xxh3(bytes(self.punto(x0 + x, y0 + y) for y in range(h) for x in range(w)))
        assert not self.zona
        return xxh3(b''.join(struct.pack('<I', self.color(x, y)) for y in range(h) for x in range(w)))

    def color(self, x: int, y: int) -> int:
        """Como lo lee la consola, con el alfa de TEXA"""
        c = self.punto(x, y)
        if self.psm == 0x02:
            return (c & 31) << 3 | (c >> 5 & 31) << 11 | (c >> 10 & 31) << 19 | (TA1 if c & 0x8000 else TA0) << 24
        return c & 0xFFFFFF | TA0 << 24 if self.psm == 0x01 else c

    def nombre_pack(self) -> str:
        n = f'{self.suma():x}'
        if self.paleta:
            colores = PALETA_256 if self.paleta is PALETA_256 else [c & 0xF8F8F8 | (TA1 if i & 1 else TA0) << 24 for i, c in enumerate(PALETA_16)]
            n += f'-{xxh3(struct.pack(f"<{len(colores)}I", *colores)):x}'
        if self.zona:
            # Un eje que se usa entero va con un 0
            n += f'-r{self.zona[2] % self.w}x{self.zona[3] % self.h}'
        bits = self.psm | (self.w.bit_length() - 1) << 6 | (self.h.bit_length() - 1) << 10
        if self.psm in (0x01, 0x02):
            bits |= TA0 << 15 | TA1 << 24
        return f'{n}-{bits:08x}'


ROJO, VERDE, AZUL, AMARILLO, BLANCO, ROSA, CELESTE = (220, 40, 40), (40, 220, 40), (40, 40, 220), (220, 220, 40), (220, 220, 220), (220, 40, 220), (40, 220, 220)
CASOS = [
    Caso(0x13, 64, 64, (ROJO, VERDE)),
    Caso(0x14, 64, 32, (AZUL, AMARILLO)),
    Caso(0x00, 64, 32, (BLANCO, ROSA)),
    Caso(0x02, 32, 32, (CELESTE, ROJO)),
    # REGION_CLAMP de 16 a 47 y de 8 a 39
    Caso(0x13, 64, 64, (VERDE, AZUL), clamp=2 | 2 << 2 | 16 << 4 | 47 << 14 | 8 << 24 | 39 << 34, zona=(16, 8, 32, 32), uv=(16, 8, 48, 40), semilla=3),
    # Con un nivel de detalle más
    Caso(0x13, 64, 64, (AMARILLO, CELESTE), niveles=1, semilla=7),
    # Más pequeña que un bloque
    Caso(0x14, 8, 8, (ROSA, BLANCO)),
    # REGION_REPEAT en horizontal: 32 puntos a partir del 32
    Caso(0x13, 64, 64, (ROJO, AZUL), clamp=3 | 31 << 4 | 32 << 14, zona=(32, 0, 32, 64), uv=(0, 0, 32, 64), semilla=11),
    Caso(0x01, 32, 32, (VERDE, ROSA)),
    # En los 8 bits altos de una imagen de 32
    Caso(0x1B, 32, 32, (CELESTE, AMARILLO)),
    # La mitad derecha del pack es transparente: detrás se ve el fondo
    Caso(0x00, 64, 64, (ROJO, None), semilla=5),
    # Esta no está en el pack
    Caso(0x13, 64, 32, nombre=False, semilla=9),
]
SITIO = lambda n: (40 + n % 4 * 150, 40 + n // 4 * 135)
LADO = 110
BLOQUE = 12000
CLUT = 11900


def paquete(ad, imagen, gif) -> bytes:
    """Lo que recibe la GS en cada imagen: las texturas, las paletas y los doce cuadros"""
    # El fondo, lo primero: el programa le cambia el color en cada imagen
    b = ad(gif[:10] + [(0x3B, TEXA)])
    for n, (psm, paleta) in enumerate(((0x00, PALETA_256), (0x02, PALETA_16))):
        # Las paletas de 256 van en cuatro trozos de 8 x 2, con el segundo y el tercero cambiados
        orden = [i & ~0x18 | (i & 8) << 1 | (i & 16) >> 1 for i in range(256)] if len(paleta) == 256 else range(16)
        datos = [paleta[i] for i in orden]
        if psm == 0x02:
            datos = [(c >> 3 & 31) | (c >> 11 & 31) << 5 | (c >> 19 & 31) << 10 | (i & 1) << 15 for i, c in enumerate(datos)]
            b += imagen(struct.pack('<16H', *datos), CLUT + 8, 8, 2, 0x02, False)
        else:
            b += imagen(struct.pack('<256I', *datos), CLUT, 16, 16, 0x00, False)
    bloque = BLOQUE
    for c in CASOS:
        c.bloque = bloque
        for n in range(c.niveles + 1):
            w, h = c.w >> n, c.h >> n
            puntos = [c.punto(x, y, n) for y in range(h) for x in range(w)]
            if c.psm == 0x14:
                datos, psm = bytes(puntos[i] | puntos[i + 1] << 4 for i in range(0, len(puntos), 2)), 0x14
            elif c.psm == 0x02:
                datos, psm = struct.pack(f'<{len(puntos)}H', *puntos), 0x02
            elif c.psm in (0x00, 0x01):
                datos, psm = struct.pack(f'<{len(puntos)}I', *puntos), 0x00
            elif c.psm == 0x1B:
                datos, psm = struct.pack(f'<{len(puntos)}I', *(p << 24 | 0x123456 for p in puntos)), 0x00
            else:
                datos, psm = bytes(puntos), 0x13
            b += imagen(datos, bloque, w, h, psm, False) if len(datos) % 16 == 0 else b''
            bloque += 32
        bloque = c.bloque + 64
    lista = []
    for n, c in enumerate(CASOS):
        x, y = SITIO(n)
        cpsm, cbp = (0x02, CLUT + 8) if c.paleta is PALETA_16 else (0x00, CLUT)
        tex0 = c.bloque | 1 << 14 | c.psm << 20 | (c.w.bit_length() - 1) << 26 | (c.h.bit_length() - 1) << 30 | 1 << 34 | 1 << 35
        if c.psm in (0x13, 0x14, 0x1B):
            tex0 |= cbp << 37 | cpsm << 51 | 1 << 61
        # TEX1: con niveles, LINEAR_MIPMAP_LINEAR y K muy bajo (siempre el nivel 0)
        tex1 = (c.niveles << 2 | 1 << 5 | 5 << 6 | 0x800 << 32) if c.niveles else 1 << 5 | 1 << 6
        u0, v0, u1, v1 = c.uv
        lista = lista + [(0x3F, 0), (0x14, tex1), (0x34, c.bloque + 32 | 1 << 14), (0x36, 0), (0x08, c.clamp), (0x06, tex0),
                         (0x42, 0x44), (0x00, 6 | 1 << 4 | 1 << 6 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
                         (0x03, v0 << 4 << 16 | u0 << 4), (0x05, y << 4 << 16 | x << 4),
                         (0x03, v1 << 4 << 16 | u1 << 4), (0x05, y + LADO << 4 << 16 | x + LADO << 4)]
    return b + ad(lista + [(0x08, 0), (0x14, 0)], eop=True)


# ---- Los packs ----

def png(w: int, h: int, punto, alfa: bool = False) -> bytes:
    filas = b''.join(b'\0' + b''.join(bytes(punto(x, y)) for x in range(w)) for y in range(h))
    trozo = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + trozo(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6 if alfa else 2, 0, 0, 0)) + trozo(b'IDAT', zlib.compress(filas, 9)) + trozo(b'IEND', b'')


def dds(w: int, h: int, izquierda, derecha) -> bytes:
    """BC1 con todos sus niveles: cada bloque, de un color"""
    b = struct.pack('<4sIIIIIII44xIIIIIIIIIIIII', b'DDS ', 124, 0xA1007, h, w, w * h // 2, 0, w.bit_length(), 32, 4, struct.unpack('<I', b'DXT1')[0], 0, 0, 0, 0, 0, 0x401008, 0, 0, 0, 0)
    de16 = lambda c: (c[0] >> 3) << 11 | (c[1] >> 2) << 5 | c[2] >> 3
    while True:
        bw = (w + 3) // 4
        b += b''.join(struct.pack('<HHI', de16(izquierda if x < bw / 2 else derecha), 0, 0) for _ in range((h + 3) // 4) for x in range(bw))
        if w == h == 1:
            return b
        w, h = max(1, w // 2), max(1, h // 2)


def imagen_de(c: Caso, izquierda, derecha, veces: int = 4) -> bytes:
    w, h = (c.zona[2:] if c.zona else (c.w, c.h))
    w, h = w * veces, h * veces
    if derecha is None:
        # Con su alfa, que en la consola va de 0 a 128
        return png(w, h, lambda x, _: (*izquierda, 128) if x < w // 2 else (0, 0, 0, 0), alfa=True)
    return png(w, h, lambda x, _: izquierda if x < w // 2 else derecha)


def escribe(destino: Path, ficheros: list[tuple[str, bytes]]) -> None:
    with zipfile.ZipFile(destino, 'w') as z:
        for nombre, datos in ficheros:
            z.writestr(zipfile.ZipInfo(nombre, (2026, 1, 1, 0, 0, 0)), datos, zipfile.ZIP_DEFLATED)


def packs(carpeta: Path) -> None:
    malo = lambda c: png(8, 8, lambda *_: (0, 0, 0))
    suyos, otros = [], []
    for n, c in enumerate(CASOS):
        if not c.nombre:
            continue
        nombre = c.nombre_pack()
        carpeta_suya = f'Pack de prueba/SLUS-00001/replacements/{"menus" if n % 2 else "circuito"}/'
        if n == 5:
            suyos.append((f'{carpeta_suya}{nombre}.dds', dds(128, 128, *c.colores)))
        else:
            # Como los escriben unos y otros: en mayúsculas, con el bit 14 puesto o con ceros delante
            if n == 1:
                a, b, bits = nombre.split('-')
                nombre = f'{a.upper()}-{b}-{int(bits, 16) | 0x4000:08x}'
            suyos.append((f'{carpeta_suya}{nombre}.png', imagen_de(c, *c.colores)))
        # La misma, en la carpeta de otra versión del juego, con otros colores: manda la de este disco
        otros.append((f'Pack de prueba/SCES-00001/replacements/{nombre}.png', malo(c)))
    # Lo que sobra: las texturas sin cambiar que saca PCSX2, un nivel suelto y un texto
    sobra = [(f'Pack de prueba/SLUS-00001/dumps/{CASOS[0].nombre_pack()}.png', malo(CASOS[0])),
             (f'Pack de prueba/SLUS-00001/replacements/{CASOS[0].nombre_pack()}-mip1.png', malo(CASOS[0])),
             ('Pack de prueba/leeme.txt', b'Pack de prueba')]
    escribe(carpeta / 'prueba-ps2-hd.zip', otros + sobra + suyos)
    escribe(carpeta / 'prueba-ps2-hd-2.zip', [(f'{CASOS[0].nombre_pack()}.png', imagen_de(CASOS[0], AZUL, BLANCO, 2))])


if __name__ == '__main__':
    sys.dont_write_bytecode = True
    from roms_prueba import ps2_iso
    destino = Path(__file__).resolve().parent.parent / 'tests' / 'fixtures'
    (destino / 'prueba-ps2-hd.iso').write_bytes(ps2_iso(truco='texturas'))
    packs(destino)
    for c in CASOS:
        print(c.nombre_pack())
