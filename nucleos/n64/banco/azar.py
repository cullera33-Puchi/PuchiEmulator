#!/usr/bin/env python3
"""Programas al azar para el intérprete de Nintendo 64 (v0.139.0): python3 azar.py <salida.z64> [semilla] [FR] [medir].

Todo propio. Un cartucho que ejecuta sin parar bloques de instrucciones al azar: cuentas, memoria (por las dos ventanas
de la RAM, la del procesador de geometría y los registros del vídeo), coma flotante, saltos de todas las clases con su
instrucción detrás, funciones, código que se cambia a sí mismo y el coprocesador apagado, con interrupciones del
reloj y del vídeo que apuntan dónde han pillado al programa. El estado guardado (registros y RAM) tiene que ser el
mismo con el intérprete de siempre: node nucleos/n64/banco/estados.mjs. Con TLB=1, el código y los datos van por
direcciones traducidas (0x10000000 y 0x30000000), como en los juegos que usan la TLB. Con TLB=2, todo por páginas de
4 KB que se ponen al fallar (0x50000000 y 0x40000000), con más páginas que entradas: el código entra y sale de la
memoria virtual sin parar, como en Conker (v0.143.0). Con la TLB, el programa no se cambia a sí mismo: el intérprete de
siempre no se entera."""
import os
import random
import struct
import sys

semilla = int(sys.argv[2]) if len(sys.argv) > 2 else 1
FR = int(sys.argv[3]) if len(sys.argv) > 3 else 1
QUIETO = len(sys.argv) > 4  # con un cuarto dato, sin cambiar código ni apagar el coprocesador: para medir
A = random.Random(semilla)
TLB = int(os.environ.get('TLB', '0'))
BASE = [0x80010000, 0x10010000, 0x50010000][TLB]
CAMBIA = not QUIETO and not TLB
c = []


def r(f, rs=0, rt=0, rd=0, sa=0): return rs << 21 | rt << 16 | rd << 11 | sa << 6 | f
def i(op, rs, rt, v): return op << 26 | rs << 21 | rt << 16 | (v & 0xFFFF)
def fp(f, fmt, fs, ft, fd): return 0x11 << 26 | fmt << 21 | ft << 16 | fs << 11 | fd << 6 | f
def cop(op, sub, rt, rd): return op << 26 | sub << 21 | rt << 16 | rd << 11
def aqui(): return BASE + len(c) * 4
def j(op, dir): return op << 26 | (dir >> 2 & 0x3FFFFFF)


# Libres: 1 a 21 (el 0, a veces). 22 cuenta vueltas, 23 la vuelta de la función, 24, 25, 28, 29 y 30 bases
LIBRES = list(range(1, 22))
def g(): return A.choice(LIBRES)
def d(): return 0 if A.random() < 0.03 else g()
def f(): return A.randrange(32)
def base(): return A.choice([29, 29, 29, 30, 28, 24])
def lejos(b, k): return A.randrange(0, 0x400 if b == 24 else 0x7F00) & -k


def una():
    """Una instrucción que no salta"""
    k = A.random()
    if k < 0.34:
        return r(A.choice([0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2A, 0x2B, 0x2C, 0x2D, 0x2E, 0x2F, 0x04, 0x06, 0x07, 0x14, 0x16, 0x17]), g(), g(), d())
    if k < 0.44:
        return r(A.choice([0x00, 0x02, 0x03, 0x38, 0x3A, 0x3B, 0x3C, 0x3E, 0x3F]), 0, g(), d(), A.randrange(32))
    if k < 0.56:
        return i(A.choice([0x08, 0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x18, 0x19]), g(), d(), A.getrandbits(16))
    if k < 0.62:
        return A.choice([r(A.choice([0x18, 0x19, 0x1C, 0x1D]), g(), g()), r(A.choice([0x1A, 0x1B, 0x1E, 0x1F]), g(), g()), r(0x10, 0, 0, d()), r(0x12, 0, 0, d()),
                         r(0x11, g()), r(0x13, g()), r(0x0F)])
    if k < 0.86:
        op, t = A.choice([(0x23, 4), (0x23, 4), (0x27, 4), (0x21, 2), (0x25, 2), (0x20, 1), (0x24, 1), (0x37, 8), (0x2B, 4), (0x2B, 4), (0x29, 2), (0x28, 1), (0x3F, 8),
                          (0x22, 1), (0x26, 1), (0x2A, 1), (0x2E, 1), (0x1A, 1), (0x1B, 1), (0x2C, 1), (0x2D, 1), (0x31, 4), (0x35, 8), (0x39, 4), (0x3D, 8)])
        b = base()
        rt = f() if op in (0x31, 0x35, 0x39, 0x3D) else d()
        return i(op, b, rt, lejos(b, t))
    if k < 0.87:
        return i(0x23, 25, g(), 0x10)           # la línea del vídeo
    if k < 0.88:
        return cop(0x10, 0, g(), 9)             # la hora
    if k < 0.90:
        return cop(0x11, A.choice([0, 4, 1, 5]), g(), f())
    if k < 0.905:
        return cop(0x11, 2, g(), 31)
    par = lambda: f() if FR else f() & ~1
    if k < 0.94:
        return fp(A.choice([0x20, 0x21]), 20, f(), 0, par())
    fmt = A.choice([16, 16, 17])
    if k < 0.955:
        return fp(A.choice([0x20, 0x21]), 21, par(), 0, par())
    op = A.choice([0, 1, 2, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0x0A, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x24, 0x25, 0x20 if fmt == 17 else 0x21, 0x32, 0x3C, 0x3E, 0x30, 0x34, 0x36, A.randrange(0x30, 0x40)])
    return fp(op, fmt, par(), par() if op < 4 or op >= 0x30 else 0, par() if op < 0x30 else 0)


def salto(lej):
    """Un salto hacia delante de «lej» instrucciones (desde la de detrás)"""
    s = g(); t = g() if A.random() < 0.6 else s
    return A.choice([lambda: i(4, s, t, lej), lambda: i(5, s, t, lej), lambda: i(6, s, 0, lej), lambda: i(7, s, 0, lej), lambda: i(1, s, 0, lej), lambda: i(1, s, 1, lej),
                     lambda: i(0x14, s, t, lej), lambda: i(0x15, s, t, lej), lambda: i(0x16, s, 0, lej), lambda: i(0x17, s, 0, lej), lambda: i(1, s, 2, lej), lambda: i(1, s, 3, lej),
                     lambda: i(0x11, 8, 0, lej), lambda: i(0x11, 8, 1, lej), lambda: i(0x11, 8, 2, lej), lambda: i(0x11, 8, 3, lej)])()


def li(rt, v): return [i(0x0F, 0, rt, v >> 16), i(0x0D, rt, rt, v)]


# ---- El principio ----
DATOS = 0 if semilla % 3 else TLB  # los datos, casi siempre sin la TLB: con ella, el traductor sale en cada uno
c += li(29, [0x80200000, 0x10200000, 0x40200000][DATOS]) + li(30, [0xA0200000, 0x30200000, 0x60200000][DATOS] + 0x4000) + li(28, 0x80208000) + li(24, 0xA4000800) + li(25, 0xA4400000)
for x in LIBRES:
    v = A.getrandbits(32)
    c += li(x, v) + ([r(0x38, 0, x, x, A.randrange(16))] if x % 3 == 0 else [])
c.append(j(2, 0)); principal_salto = len(c) - 1
c.append(0)
# Funciones pequeñas
hojas = []
for _ in range(24):
    hojas.append(aqui())
    c += [una() for _ in range(A.randrange(0, 7))]
    c += [r(8, 31), una()]
# Bloques
bloques = []
cambios = []
quietas = set()  # no se cambian: un estado del procesador al azar para el programa
for _ in range(150):
    bloques.append(aqui())
    c.append(r(0x25, 31, 0, 23))
    for _ in range(A.randrange(3, 14)):
        k = A.random()
        if k < 0.35:
            n = A.randrange(1, 8)
            c += [salto(n + 1), una()] + [una() for _ in range(n)]
        elif k < 0.50:
            h = A.choice(hojas)
            if A.random() < 0.5:
                c += [j(3, h), una()]
            else:
                x = g()
                c += li(x, h ^ (0x20000000 if A.random() < 0.3 else 0)) + [r(9, x, 0, 31), una()]
        elif k < 0.62:
            c.append(i(0x09, 0, 22, A.randrange(1, 40)))
            vuelta = len(c)
            c += [una() for _ in range(A.randrange(1, 9))] + [i(0x09, 22, 22, -1)]
            c += [i(A.choice([5, 0x15, 7, 0x17]) if A.random() < 0.9 else 5, 22, 0, vuelta - len(c) - 1), una()]
        elif k < 0.70:
            # Un salto absoluto hacia delante
            n = A.randrange(1, 6)
            c += [j(2, aqui() + 4 * (n + 2)), una()] + [una() for _ in range(n)]
        elif k < 0.72:
            # A una función, si se cumple
            c += [i(1, g(), A.choice([16, 17, 18, 19]), (A.choice(hojas) - aqui()) // 4 - 1), una()]
        elif k < 0.76 and CAMBIA:
            # Cambia una instrucción de otro sitio, por una ventana o por la otra
            cambios.append((len(c), una()))
            c += [0] * 5
        elif 0.76 <= k < 0.79 and not QUIETO:
            # El coprocesador apagado: la siguiente cuenta con decimales da una excepción que lo enciende
            quietas.update(range(len(c), len(c) + 5))
            c += [cop(0x10, 0, 1, 12), i(0x0F, 0, 2, 0x2000), r(0x27, 2, 0, 2), r(0x24, 1, 2, 1), cop(0x10, 4, 1, 12)]
        elif 0.79 <= k < 0.85 and not QUIETO:
            # Lo del sistema: sin interrupciones un rato, y mirar y cambiar la TLB
            de = len(c)
            q = A.random()
            if q < 0.5:
                c += [cop(0x10, 0, 1, 12), i(0x09, 0, 2, -2), r(0x24, 1, 2, 2), cop(0x10, 4, 2, 12)] + [una() for _ in range(A.randrange(4))] + [cop(0x10, 0, 1, 12), i(0x0D, 1, 1, 1), cop(0x10, 4, 1, 12)]
            elif q < 0.65:
                c += li(1, 0x40200000 + A.randrange(16) * 0x1000) + [cop(0x10, 4, 1, 10), 0x42000008, cop(0x10, 0, g(), 0)]
            elif q < 0.8:
                c += [i(0x09, 0, 1, A.randrange(32)), cop(0x10, 4, 1, 0), 0x42000001] + [cop(0x10, 0, g(), x) for x in (2, 3, 5, 10)]
            elif q < 0.9 and TLB < 2:  # por páginas, podría ser la del propio programa
                x = A.randrange(2, 32)
                c += [i(0x09, 0, 1, x), cop(0x10, 4, 1, 0), cop(0x10, 4, 0, 2), cop(0x10, 4, 0, 3), cop(0x10, 4, 0, 5)] + li(1, 0x7E000000 + x * 0x2000) + [cop(0x10, 4, 1, 10), A.choice([0x42000002, 0x42000006])]
            else:
                c += [cop(0x10, 4, g(), 14), cop(0x10, 0, g(), 14), cop(0x10, 4, g(), 30), cop(0x10, 0, g(), 12)]
            quietas.update(range(de, len(c)))
        else:
            c += [una() for _ in range(A.randrange(1, 10))]
    c += [r(8, 23), una()]
simples = [r(0x21, g(), g(), g()) for _ in range(40)] + [i(0x09, g(), g(), A.getrandbits(16)) for _ in range(40)]
cambiables = [k for k in range(len(c)) if k not in quietas and (c[k] >> 26 == 0 and (c[k] & 63) in (0x21, 0x23, 0x24, 0x25, 0x26, 0x2D) and (c[k] >> 11 & 31) < 22 and (c[k] >> 21 & 31) < 22) and k > principal_salto + 2]
for p, _ in cambios:
    dir = BASE + 4 * A.choice(cambiables)
    if A.random() < 0.4: dir ^= 0x20000000
    c[p:p + 5] = li(1, dir) + li(2, A.choice(simples)) + [i(0x2B, 1, 2, 0)]
c[principal_salto] = j(2, aqui())
bucle = aqui()
for b in bloques:
    c += [j(3, b), una()]
# Valores normales otra vez, para que no acabe todo en infinitos
for x in range(0, 32, 1 if FR else 2):
    c += [cop(0x11, 4, A.choice(LIBRES), x), fp(0x20, 20, x, 0, x)]
c += [j(2, bucle), 0]

# ---- Interrupciones (0x80000180): apunta dónde ha sido, enciende el coprocesador y pide la siguiente ----
K0, K1 = 26, 27
trata = li(K0, 0x80300000) + [i(0x23, K0, K1, 0), i(0x09, K1, K1, 4), i(0x0C, K1, K1, 0x3FFC), i(0x2B, K0, K1, 0), r(0x21, K0, K1, K0), cop(0x10, 0, K1, 14), i(0x2B, K0, K1, 0x100),
                              cop(0x10, 0, K1, 13), i(0x2B, K0, K1, 0x4100), cop(0x10, 0, K1, 9), i(0x2B, K0, K1, 0x8100 - 0x10000), i(0x09, K1, K1, 5003), cop(0x10, 4, K1, 11)]
trata += li(K0, 0xA4400000) + [i(0x2B, K0, 0, 0x10), cop(0x10, 0, K0, 12), i(0x0F, 0, K1, 0x2000), r(0x25, K0, K1, K0), cop(0x10, 4, K0, 12), 0x42000018, 0]
# ---- Arranque desde 0xA4000040: vídeo, copia el cartucho (0x1000) a la RAM (0x00010000) y salta ----
b = []
vi = [(0x00, 0x320E), (0x04, 0x100000), (0x08, 320), (0x0C, 200), (0x14, 0x03E52239), (0x18, 0x20D), (0x1C, 0xC15), (0x20, 0x0C150C15), (0x24, 0x006C02EC), (0x28, 0x002501FF), (0x2C, 0x000E0204), (0x30, 0x200), (0x34, 0x400)]
b += li(8, 0xA4400000)
for d_, v in vi: b += li(9, v) + [i(0x2B, 8, 9, d_)]
b += li(8, 0xA4600000) + li(9, 0x00010000) + [i(0x2B, 8, 9, 0)] + li(9, 0x10001000) + [i(0x2B, 8, 9, 4)] + li(9, 0x3FFFF) + [i(0x2B, 8, 9, 0xC)]
b += [i(0x23, 8, 9, 0x10), i(0x0C, 9, 9, 3), i(5, 9, 0, -3), 0]
b += li(8, 0xA0000180) + li(9, 0xA004F000) + [i(0x09, 0, 10, len(trata) + 1), i(0x23, 9, 11, 0), i(0x2B, 8, 11, 0), i(0x09, 8, 8, 4), i(0x09, 9, 9, 4), i(0x09, 10, 10, -1), i(5, 10, 0, -6), 0]
b += li(8, 0xA4300000) + li(9, 0x0595) + [i(0x2B, 8, 9, 0xC)]                                     # en el MI, solo la del vídeo
b += [i(0x09, 0, 9, 9000), cop(0x10, 4, 9, 11)] + li(9, 0x20000000 | FR << 26 | 0x8401) + [cop(0x10, 4, 9, 12)]  # reloj y MI
if TLB == 1:
    b += [i(0x09, 0, 9, 2), cop(0x10, 4, 9, 6)]
    # Dos entradas de 32 MB: 0x10000000 y 0x30000000 a la RAM
    b += li(9, 0x01FFE000) + [cop(0x10, 4, 9, 5)] + li(9, 0x1F) + [cop(0x10, 4, 9, 2)] + li(9, 0x4001F) + [cop(0x10, 4, 9, 3)]
    for n, dir in enumerate((0x10000000, 0x30000000)):
        b += [i(0x09, 0, 9, n), cop(0x10, 4, 9, 0)] + li(9, dir) + [cop(0x10, 4, 9, 10), 0x42000002, 0]
if TLB == 2:
    # La página que falta, de 4 KB, con la de al lado: la RAM desde el principio
    falta = [cop(0x10, 0, K0, 8), i(0x0F, 0, K1, 0x3F), i(0x0D, K1, K1, 0xE000), r(0x24, K0, K1, K0), r(2, 0, K0, K0, 6), i(0x0D, K0, K0, 0x1F), cop(0x10, 4, K0, 2), i(0x09, K0, K0, 0x40), cop(0x10, 4, K0, 3),
             cop(0x10, 4, 0, 5), 0x42000006, 0x42000018, 0]
    b += li(8, 0xA0000000)
    for n, x in enumerate(falta): b += li(9, x) + [i(0x2B, 8, 9, n * 4)]
    b += [i(0x09, 0, 9, 2), cop(0x10, 4, 9, 6)]
b += li(8, BASE) + [r(8, 8), 0]

datos = struct.pack('>%dI' % len(c), *c)
assert len(datos) <= 0x3F000, len(datos)
datos = datos.ljust(0x3F000, b'\0') + struct.pack('>%dI' % len(trata), *trata)
rom = bytearray(0x41000 + 0x1000)
rom[0:12] = struct.pack('>3I', 0x80371240, 0x0F, 0x80000400)
rom[0x20:0x34] = b'PUCHIAZAR'.ljust(20)
rom[0x3B:0x40] = b'NPAE\x00'
assert len(b) * 4 < 0xF80
rom[0x40:0x40 + len(b) * 4] = struct.pack('>%dI' % len(b), *b)
rom[0x1000:0x1000 + len(datos)] = datos
open(sys.argv[1], 'wb').write(rom)
