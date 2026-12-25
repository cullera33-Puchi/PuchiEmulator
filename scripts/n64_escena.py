#!/usr/bin/env python3
"""Escena de prueba de Nintendo 64 (v0.118.0): tests/fixtures/prueba-escena.z64.

Todo propio: el programa (scripts/n64_escena.s), los modelos, las texturas y las listas de dibujo salen de aquí. No lleva
el programa del procesador gráfico de Nintendo: el emulador imita ese programa y solo mira su nombre, así que en su sitio
va una línea con él. Cada imagen usa lo que usan los juegos: cubos con texturas de varios formatos y profundidad, niebla,
luces, mezclas, recortes por alfa, dos texturas a la vez, rectángulos, calcomanías y un dibujo hecho en otra imagen que
después se usa como textura. Las matrices de 32 imágenes van calculadas en el cartucho.

Uso: python3 scripts/n64_escena.py [salida [pantallas [apaga]]]. Con «pantallas», cada imagen se enseña esas veces, como en los
juegos a 30 (2) o a 20 (3); con algo más detrás, la penúltima va apagada. Necesita llvm-mc.
"""
import math
import random
import struct
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
RAM = 0x00200000        # los datos
MATRICES = 0x00240000   # las de cada imagen
PANTALLA = (0x00100000, 0x00128000)
FONDO_Z = 0x00150000
APARTE = 0x00178000     # la imagen que luego es una textura
IMAGENES = 32
CUBOS = 40

datos = bytearray(0x40)  # al principio, las direcciones que lee el programa


def poner(b: bytes, alinear: int = 8) -> int:
    while len(datos) % alinear:
        datos.append(0)
    p = RAM + len(datos)
    datos.extend(b)
    return p


def rgba16(r, g, b, a=1):
    return (r >> 3) << 11 | (g >> 3) << 6 | (b >> 3) << 1 | a


# ---- Texturas ----
def tex_rgba16(f):
    return poner(b''.join(struct.pack('>H', rgba16(*f(x, y))) for y in range(32) for x in range(32)))


def dentro(x, y, r=14):
    return (x - 15.5) ** 2 + (y - 15.5) ** 2 < r * r


ladrillo = tex_rgba16(lambda x, y: (90, 80, 70, 1) if y % 8 == 0 or (x + (y // 8 % 2) * 8) % 16 == 0 else (190, 80 + x * 2, 50, 1))
ajedrez = tex_rgba16(lambda x, y: (240, 240, 230, 1) if (x // 8 + y // 8) % 2 else (40, 60, 160, 1))
reja = tex_rgba16(lambda x, y: (230, 210, 60, 1) if x % 8 < 2 or y % 8 < 2 else (0, 0, 0, 0))
disco = tex_rgba16(lambda x, y: (60, 220, 90, 1) if dentro(x, y) else (0, 0, 0, 0))
rgba32 = poner(b''.join(bytes((x * 8, y * 8, 255 - x * 8, 255 if dentro(x, y) else 60)) for y in range(32) for x in range(32)))
ia8 = poner(bytes(((x // 2) & 15) << 4 | min(15, int(math.hypot(x - 15.5, y - 15.5))) ^ 15 for y in range(32) for x in range(32)))
i4 = poner(bytes((((x ^ y) & 15) << 4) | (((x + 1) ^ y) & 15) for y in range(32) for x in range(0, 32, 2)))
ci8 = poner(bytes((x // 2 + (y // 2) * 16) & 255 for y in range(32) for x in range(32)))
paleta = poner(b''.join(struct.pack('>H', rgba16((i * 37) & 255, (i * 91) & 255, 255 - i, 1)) for i in range(256)))
letras = poner(b''.join(struct.pack('>H', rgba16(255, 255, 255, 1 if ((x % 16 in (3, 4, 11, 12)) or (y % 16 in (3, 8, 13) and 3 <= x % 16 <= 12)) else 0)) for y in range(32) for x in range(32)))


# ---- Modelos ----
def vertice(x, y, z, s, t, r, g, b, a=255):
    return struct.pack('>hhhHhhBBBB', x, y, z, 0, s, t, r & 255, g & 255, b & 255, a)


def cubo(normales: bool) -> int:
    v = b''
    for eje, signo in [(0, 1), (0, -1), (1, 1), (1, -1), (2, 1), (2, -1)]:
        for s, t in [(0, 0), (1, 0), (1, 1), (0, 1)]:
            p = [0, 0, 0]
            p[eje] = signo * 50
            u, w = (eje + 1) % 3, (eje + 2) % 3
            p[u] = (s * 2 - 1) * 50 * signo
            p[w] = (t * 2 - 1) * 50
            if normales:
                n = [0, 0, 0]
                n[eje] = signo * 127
                v += vertice(*p, s * 32 * 32, t * 32 * 32, *n)
            else:
                v += vertice(*p, s * 32 * 32, t * 32 * 32, 255 if eje == 0 else 150, 255 if eje == 1 else 170, 255 if eje == 2 else 130)
    return poner(v, 16)


v_cubo, v_cubo_luz = cubo(False), cubo(True)
v_plano = poner(b''.join(vertice(x * 100, 0, z * 100, x * 1024, z * 1024, 200 + x * 10, 220, 200 - z * 10) for z in range(-2, 3) for x in range(-2, 3)), 16)
v_cuadro = poner(b''.join(vertice(x * 60, y * 60, 0, (x + 1) * 512, (y + 1) * 512, 255, 255, 255, 140) for x, y in [(-1, -1), (1, -1), (1, 1), (-1, 1)]), 16)
v_cielo = poner(b''.join(vertice(x, y, -900, 0, 0, *c) for x, y, c in [(-1200, -300, (60, 90, 160)), (1200, -300, (60, 90, 160)), (1200, 900, (10, 10, 50)), (-1200, 900, (10, 10, 50))]), 16)


# ---- Matrices ----
def matriz(m):
    f = [int(round(v * 65536)) & 0xFFFFFFFF for fila in m for v in fila]
    return b''.join(struct.pack('>H', v >> 16) for v in f) + b''.join(struct.pack('>H', v & 0xFFFF) for v in f)


def por(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def giro(ax, ay):
    cx, sx, cy, sy = math.cos(ax), math.sin(ax), math.cos(ay), math.sin(ay)
    return por([[1, 0, 0, 0], [0, cx, sx, 0], [0, -sx, cx, 0], [0, 0, 0, 1]], [[cy, 0, -sy, 0], [0, 1, 0, 0], [sy, 0, cy, 0], [0, 0, 0, 1]])


def mover(x, y, z, e=1.0):
    return [[e, 0, 0, 0], [0, e, 0, 0], [0, 0, e, 0], [x, y, z, 1]]


def perspectiva(campo, aspecto, cerca, lejos):
    f = 1 / math.tan(math.radians(campo) / 2)
    return [[f / aspecto, 0, 0, 0], [0, f, 0, 0], [0, 0, (cerca + lejos) / (cerca - lejos), -1], [0, 0, 2 * cerca * lejos / (cerca - lejos), 0]]


proyeccion = poner(matriz(perspectiva(60, 4 / 3, 10, 2000)))
proyeccion_aparte = poner(matriz(perspectiva(50, 1, 10, 2000)))
identidad = poner(matriz(mover(0, 0, 0)))
vista = poner(struct.pack('>8h', 640, 480, 511, 0, 640, 480, 511, 0))
vista_aparte = poner(struct.pack('>8h', 128, 128, 511, 0, 128, 128, 511, 0))
luz = poner(bytes((255, 240, 200, 0, 255, 240, 200, 0, 70, 80, 40, 0, 0, 0, 0, 0)))
ambiente = poner(bytes((60, 60, 90, 0, 60, 60, 90, 0)))

azar = random.Random(64)
sitios = [((i % 8 - 3.5) * 130 + azar.uniform(-20, 20), (i // 8 - 1.8) * 110, -500 - azar.uniform(0, 350)) for i in range(CUBOS)]


def matrices(n: int) -> bytes:
    """Las de una imagen: los cubos, los cuadros translúcidos, el suelo y el cubo de la imagen aparte."""
    r = b''
    a = n * 2 * math.pi / IMAGENES
    for i, (x, y, z) in enumerate(sitios):
        r += matriz(por(giro(a * (1 + i % 3) + i, a * (1 + i % 2) + i * 2), mover(x, y, z, 0.7)))
    for i in range(12):
        r += matriz(por(giro(0, math.sin(a + i) * 0.6), mover((i % 6 - 2.5) * 120, (i // 6) * 150 - 60 + 20 * math.sin(a + i), -330)))
    r += matriz(por(giro(0, a), mover(0, -170, -450, 1.5)))
    r += matriz(por(giro(a, a * 2), mover(0, 0, -180)))
    return r.ljust(4096, b'\0')


def m_cubo(i):
    return MATRICES + i * 64


def m_cuadro(i):
    return MATRICES + (CUBOS + i) * 64


M_SUELO, M_APARTE = MATRICES + (CUBOS + 12) * 64, MATRICES + (CUBOS + 13) * 64


# ---- Listas de dibujo ----
class Lista:
    def __init__(self):
        self.o = []

    def __call__(self, a, b=0):
        self.o.append(struct.pack('>II', a & 0xFFFFFFFF, b & 0xFFFFFFFF))

    def espera(self):
        self(0xE7000000)

    def matriz(self, p, que):  # 1: guardar la anterior, 2: poner (no multiplicar), 4: proyección
        self(0xDA380000 | (que ^ 1), p)

    def vertices(self, p, n, desde=0):
        self(0x01000000 | n << 12 | (desde + n) << 1, p)

    def dos(self, a, b, c, d, e, f):
        self(0x06000000 | a << 17 | b << 9 | c << 1, d << 17 | e << 9 | f << 1)

    def geometria(self, quita, pone):
        self(0xD9000000 | (~quita & 0xFFFFFF), pone)

    def modo(self, alto, bajo):
        self(0xEF000000 | alto, bajo)

    def combina(self, a, b):
        self(0xFC000000 | a, b)

    def textura(self, p, formato, bits, tmem=0, losa=0, w=32, h=32, paleta=0, ajusta=0):
        """Por bloques, como los juegos: imagen, losa de carga, bloque, losa de dibujo y su medida."""
        carga = {4: 2, 8: 2, 16: 2, 32: 3}[bits]
        por_texel = {2: 2, 3: 4}[carga]
        total = w * h * bits // 8
        linea = w * (16 if bits == 32 else bits) // 8 // 8
        dxt = (2048 + w * bits // 8 // 8 - 1) // (w * bits // 8 // 8)
        self(0xFD000000 | formato << 21 | carga << 19, p)
        self(0xF5000000 | formato << 21 | carga << 19 | tmem, 7 << 24)
        self(0xE6000000)
        self(0xF3000000, 7 << 24 | (total // por_texel - 1) << 12 | dxt)
        self.espera()
        mascara = int(math.log2(w))
        self(0xF5000000 | formato << 21 | {4: 0, 8: 1, 16: 2, 32: 3}[bits] << 19 | linea << 9 | tmem,
             losa << 24 | paleta << 20 | ajusta << 18 | mascara << 14 | ajusta << 8 | mascara << 4)
        self(0xF2000000, losa << 24 | (w - 1) << 14 | (h - 1) << 2)

    def rectangulo(self, x, y, w, h, s=0, t=0, paso=1024, losa=0):
        self(0xE4000000 | (x + w) << 14 | (y + h) << 2, losa << 24 | x << 14 | y << 2)
        self(0xE1000000, (s * 32) << 16 | (t * 32))
        self(0xF1000000, paso << 16 | paso)

    def relleno(self, x, y, x2, y2):
        self(0xF6000000 | x2 << 14 | y2 << 2, x << 14 | y << 2)


def combinacion(a, b, c, d, aa, ab, ac, ad, a2=None):
    """(a − b) · c + d, color y alfa; el segundo ciclo, igual que el primero si no se dice otra cosa."""
    s = a2 or (a, b, c, d, aa, ab, ac, ad)
    alto = a << 20 | c << 15 | aa << 12 | ac << 9 | s[0] << 5 | s[2]
    bajo = b << 28 | s[1] << 24 | s[4] << 21 | s[6] << 18 | d << 15 | ab << 12 | ad << 9 | s[3] << 6 | s[5] << 3 | s[7]
    return alto & 0xFFFFFF, bajo & 0xFFFFFFFF


# Entradas: 0 lo del ciclo anterior, 1 textura 0, 2 textura 1, 3 color fijo, 4 color de los vértices, 5 color de entorno
C_COLOR = combinacion(15, 15, 31, 4, 7, 7, 7, 4)
C_FIJO = combinacion(15, 15, 31, 3, 7, 7, 7, 3)
C_TEXTURA = combinacion(15, 15, 31, 1, 7, 7, 7, 1)
C_POR = combinacion(1, 15, 4, 7, 7, 7, 7, 4)
C_RECORTE = combinacion(1, 15, 4, 7, 1, 7, 4, 7)
C_TINTE = combinacion(1, 15, 3, 7, 1, 7, 3, 7)
C_DOS = combinacion(2, 1, 13, 1, 7, 7, 7, 1, (0, 15, 4, 7, 7, 7, 7, 4))  # las dos texturas a medias, por el color

UN_CICLO, DOS_CICLOS, COPIA, RELLENO = 0, 1 << 20, 2 << 20, 3 << 20
PERSPECTIVA, SUAVE, PALETA = 1 << 19, 0x2C00, 1 << 15
Z = 0x10 | 0x20             # compara y escribe
OPACO_Z = 0x00552078
TRANSLUCIDO_Z = 0x005049D8
RECORTE_Z = 0x00553078
CALCOMANIA_Z = 0x00552D58
SUELTO = 0x00504240         # rectángulos translúcidos, sin profundidad
NIEBLA = 0xC8000000         # primer ciclo: el color de la niebla por el alfa de los vértices
CUBO_CARAS = [(0, 1, 2, 0, 2, 3), (4, 5, 6, 4, 6, 7), (8, 9, 10, 8, 10, 11), (12, 13, 14, 12, 14, 15), (16, 17, 18, 16, 18, 19), (20, 21, 22, 20, 22, 23)]


def dibuja_cubo(l, caras=6):
    for c in CUBO_CARAS[:caras]:
        l.dos(*c)


def lista(pantalla: int) -> int:
    l = Lista()
    l(0xDB0E0000, 0xFFFF)                                  # perspectiva
    l(0xE6000000); l.espera()
    l(0xD9000000, 0)
    # La imagen aparte (64 x 64): un cubo con luz, que luego es una textura
    l(0xFF000000 | 2 << 19 | 63, APARTE)
    l(0xED000000, 64 << 14 | 64 << 2)
    l.modo(RELLENO, 0)
    l(0xF7000000, rgba16(20, 40, 90) * 0x10001)
    l.relleno(0, 0, 63, 63)
    l.espera()
    l(0xDC080008, vista_aparte)
    l.matriz(proyeccion_aparte, 2 | 4)
    l.matriz(M_APARTE, 2)
    l(0xDB020000, 24)                                      # una luz y la de ambiente
    l(0xDC08060A, luz)
    l(0xDC08090A, ambiente)
    l(0xD7000002, 0xFFFFFFFF)
    l.geometria(0, 0x200000 | 0x4 | 0x400 | 0x20000)
    l.modo(UN_CICLO | PERSPECTIVA | SUAVE, 0x00504240)
    l.combina(*C_POR)
    l.textura(ladrillo, 0, 16)
    l.vertices(v_cubo_luz, 24)
    dibuja_cubo(l)
    l.espera()
    # La pantalla: profundidad y cielo
    l(0xFF000000 | 2 << 19 | 319, FONDO_Z)
    l(0xED000000, 320 << 14 | 240 << 2)
    l.modo(RELLENO, 0)
    l(0xF7000000, 0xFFFCFFFC)
    l.relleno(0, 0, 319, 239)
    l.espera()
    l(0xFE000000, FONDO_Z)
    l(0xFF000000 | 2 << 19 | 319, PANTALLA[pantalla])
    l(0xDC080008, vista)
    l.matriz(proyeccion, 2 | 4)
    l.matriz(identidad, 2)
    l.geometria(0xFFFFFF, 0x200000 | 0x4)
    l.modo(UN_CICLO | PERSPECTIVA, 0x0F0A4000)
    l.combina(*C_COLOR)
    l.vertices(v_cielo, 4)
    l.dos(0, 1, 2, 0, 2, 3)
    l.espera()
    # El suelo, con una textura que se repite, dos ciclos y niebla
    l.geometria(0xFFFFFF, 0x200000 | 0x4 | 0x1 | 0x10000)
    l(0xF8000000, 0x3C5AA0FF)
    l(0xDB080000, (128000 // 60 & 0xFFFF) << 16 | (500 - 940) * 256 // 60 & 0xFFFF)
    l.modo(DOS_CICLOS | PERSPECTIVA | SUAVE, NIEBLA | 0x00112078)
    l.combina(*combinacion(1, 15, 4, 7, 7, 7, 7, 1, (15, 15, 31, 0, 7, 7, 7, 0)))
    l.textura(ajedrez, 0, 16)
    l.matriz(M_SUELO, 2)
    l.vertices(v_plano, 25)
    for z in range(4):
        for x in range(4):
            a = z * 5 + x
            l.dos(a, a + 5, a + 6, a, a + 6, a + 1)
    l.espera()
    # Los cubos, por grupos de textura: los primeros se pueden unir, los del final cambian en cada uno
    l.geometria(0xFFFFFF, 0x200000 | 0x4 | 0x1 | 0x400)
    l.modo(UN_CICLO | PERSPECTIVA | SUAVE, OPACO_Z)
    l.combina(*C_POR)
    fuentes = [lambda: l.textura(ladrillo, 0, 16), lambda: l.textura(rgba32, 0, 32), lambda: l.textura(ia8, 3, 8), lambda: l.textura(i4, 4, 4)]
    for i in range(CUBOS):
        if i < 24:
            if i % 6 == 0:
                l.espera()
                fuentes[i // 6]()
        elif i < 32:                                       # con paleta y con dos texturas
            if i == 24:
                l.espera()
                l(0xFD000000 | 2 << 19, paleta)
                l(0xE8000000)
                l(0xF5000000 | 0x100, 7 << 24)
                l(0xE6000000)
                l(0xF0000000, 7 << 24 | 255 << 14)
                l.espera()
                l.modo(UN_CICLO | PERSPECTIVA | SUAVE | PALETA, OPACO_Z)
                l.textura(ci8, 2, 8)
            if i == 28:
                l.espera()
                l.modo(DOS_CICLOS | PERSPECTIVA | SUAVE, OPACO_Z)
                l.combina(*C_DOS)
                l(0xFA000080, 0xFFFFFFFF)
                l.textura(ajedrez, 0, 16)
                l.textura(ladrillo, 0, 16, tmem=256, losa=1)
        else:                                              # recortados por alfa, sin quitar caras, alternando
            if i == 32:
                l.espera()
                l.geometria(0x600, 0)
                l.modo(UN_CICLO | PERSPECTIVA | SUAVE, RECORTE_Z | 1)
                l(0xF9000000, 0x00000080)
                l.combina(*C_RECORTE)
            l.espera()
            l.textura(reja if i % 2 else disco, 0, 16)
        l.matriz(m_cubo(i), 2)
        l.vertices(v_cubo, 24)
        dibuja_cubo(l, 6 if i % 5 else 3)
    # Una calcomanía sobre el suelo
    l.espera()
    l.modo(UN_CICLO | PERSPECTIVA | SUAVE, CALCOMANIA_Z)
    l.combina(*C_TINTE)
    l(0xFA000000, 0xFF8040FF)
    l.textura(disco, 0, 16)
    l.matriz(M_SUELO, 2)
    l.vertices(v_plano, 25)
    l.dos(6, 11, 12, 6, 12, 7)
    # Cuadros translúcidos: seis con la misma textura y seis con el dibujo de la imagen aparte
    l.espera()
    l.modo(UN_CICLO | PERSPECTIVA | SUAVE, TRANSLUCIDO_Z)
    l.combina(*C_RECORTE)
    l.textura(rgba32, 0, 32)
    for i in range(12):
        if i == 6:
            l.espera()
            l.textura(APARTE, 0, 16, w=32, h=32)
        l.matriz(m_cuadro(i), 2)
        l.vertices(v_cuadro, 4)
        l.dos(0, 1, 2, 0, 2, 3)
    # Encima, los rectángulos: marcador con letras, barras y un recuadro recortado
    l.espera()
    l.geometria(0xFFFFFF, 0)
    l.modo(UN_CICLO | SUAVE, SUELTO)
    l.combina(*C_TINTE)
    l.textura(letras, 0, 16)
    for i in range(20):
        l(0xFA000000, 0xFFFFFFFF if i % 5 else 0xFFD040FF)
        l.rectangulo(16 + i * 14, 12, 12, 16, (i % 2) * 16, (i // 2 % 2) * 16)
    l.espera()
    l.combina(*C_FIJO)
    for i in range(6):
        l(0xFA000000, (40 * i) << 24 | (255 - 30 * i) << 16 | 0x60 << 8 | (90 + i * 25))
        l.relleno(20, 200 + i * 5, 20 + i * 30 + 20, 203 + i * 5)
        l.espera()
    l(0xED000000 | 230 << 14 | 180 << 2, 300 << 14 | 226 << 2)
    l.modo(COPIA, 0x1)
    l.combina(*C_TEXTURA)
    l.textura(ajedrez, 0, 16)
    for i in range(3):
        l(0xE4000000 | (238 + i * 24 + 31) << 14 | (186 + i * 10 + 31) << 2, (238 + i * 24) << 14 | (186 + i * 10) << 2)
        l(0xE1000000, 0)
        l(0xF1000000, 4096 << 16 | 1024)
    l.espera()
    l(0xED000000, 320 << 14 | 240 << 2)
    l(0xE9000000)
    l(0xDF000000)
    return poner(b''.join(l.o))


def rom(campos: int = 1, apaga: bool = False) -> bytes:
    codigo = poner(b'\0' * 4096)
    nombre = poner(b'RSP Gfx ucode F3DEX       fifo 2.08 PUCHI'.ljust(2048, b'\0'))
    listas = [lista(0), lista(1)]
    struct.pack_into('>4I', datos, 0, codigo, nombre, *listas)
    assert len(datos) <= 0x40000, len(datos)
    s = subprocess.run(['llvm-mc', '-triple=mips', '-mcpu=mips3', '-filetype=obj', *([f'--defsym=CAMPOS={campos}'] if campos > 1 else []), *(['--defsym=APAGA=1'] if apaga else []), str(RAIZ / 'scripts/n64_escena.s')], capture_output=True, check=True).stdout
    # La sección .text del objeto ELF de 32 bits
    sh, tam, n, nombres = struct.unpack_from('>I', s, 32)[0], *struct.unpack_from('>HHH', s, 46)
    secciones = [struct.unpack_from('>10I', s, sh + i * tam) for i in range(n)]
    textos = secciones[nombres][4]
    texto = next(x for x in secciones if s[textos + x[0]:].split(b'\0')[0] == b'.text')
    maquina = s[texto[4]:texto[4] + texto[5]]
    r = bytearray(0x41000 + IMAGENES * 4096)
    r[0:4] = (0x80371240).to_bytes(4, 'big')
    r[4:8] = (0x0F).to_bytes(4, 'big')
    r[8:12] = (0x80000400).to_bytes(4, 'big')
    r[0x20:0x34] = b'PUCHIESCENA'.ljust(20)
    r[0x3B:0x40] = b'NPSE\x00'
    assert len(maquina) < 0xF80
    r[0x40:0x40 + len(maquina)] = maquina
    r[0x1000:0x1000 + len(datos)] = datos
    for i in range(IMAGENES):
        r[0x41000 + i * 4096:0x42000 + i * 4096] = matrices(i)
    return bytes(r)


if __name__ == '__main__':
    salida = Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / 'tests/fixtures/prueba-escena.z64'
    b = rom(int(sys.argv[2]) if len(sys.argv) > 2 else 1, len(sys.argv) > 3)
    salida.write_bytes(b)
    print(salida, len(b), 'bytes; datos', len(datos))
