#!/usr/bin/env python3
"""Genera los programas de prueba propios de GameCube como ficheros DOL.

Programas escritos desde cero en ensamblador PowerPC (Gekko); sin código, IPL ni datos de
Nintendo. Sirven para medir un intérprete o un traductor de PowerPC a WebAssembly y para
comprobar que da lo mismo que Dolphin y que el intérprete de referencia propio.

Uso:
    python3 scripts/gc_prueba/generar.py [--salida DIR] [--solo nombre,...]
            [--vueltas nombre=n,...]

Por cada programa escribe en DIR (por defecto .nucleos/gc/pruebas):
    <nombre>.dol        con VUELTAS grandes (del orden de 10^8 instrucciones)
    <nombre>_corto.dol  con VUELTAS pequeñas (para pruebas rápidas)
    obj/                fuentes generadas, objetos, ELF y listados

Herramientas: powerpc-linux-gnu-as (con -mgekko, que admite paired singles, psq_l y psq_st) y
powerpc-linux-gnu-ld. Se enlaza con el texto en 0x80003100 (donde los juegos ponen su código).

Formato DOL (todo big-endian, cabecera de 0x100 bytes):
    0x00  7 palabras   desplazamiento en el fichero de las secciones de texto 0 a 6
    0x1C  11 palabras  desplazamiento en el fichero de las secciones de datos 0 a 10
    0x48  7 palabras   dirección de carga de las secciones de texto
    0x64  11 palabras  dirección de carga de las secciones de datos
    0x90  7 palabras   tamaño de las secciones de texto
    0xAC  11 palabras  tamaño de las secciones de datos
    0xD8  palabra      dirección del BSS
    0xDC  palabra      tamaño del BSS
    0xE0  palabra      punto de entrada
    0xE4  hasta 0xFF   relleno a 0
Una sección sin usar lleva desplazamiento, dirección y tamaño 0. Las secciones van después de
la cabecera, cada una alineada a 32 bytes en el fichero y con su tamaño redondeado a 32 bytes
(relleno a 0). El cargador copia cada sección a su dirección; el BSS no va en el fichero (el
cargador lo pone a 0, pero los programas no dependen de ello y escriben lo que leen).

Aquí: texto 0 = .text en 0x80003100; datos 0 = .rodata y .data (si hay); BSS = .bss.
"""

import argparse
import os
import random
import struct
import subprocess
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.normpath(os.path.join(AQUI, '..', '..'))
SALIDA = os.path.join(RAIZ, '.nucleos', 'gc', 'pruebas')

DIR_TEXTO = 0x80003100

# nombre: (fuente, vueltas grandes, vueltas pequeñas)
PROGRAMAS = {
    'enteros':     ('enteros.s',     1_000_000, 300),
    'memoria':     ('memoria.s',     220,       2),
    'flotante':    ('flotante.s',    1_200_000, 300),
    'emparejados': ('emparejados.s', 2_700,     3),
    'llamadas':    ('llamadas.s',    55_000,    5),
    'bloques':     (None,            3_000,     2),   # fuente generada: generar_bloques()
    'mixto':       ('mixto.s',       5_500,     3),
}

# Programas que solo se construyen si se piden con --solo (no van en la página de prueba ni en
# sus medidas): clases de coma flotante para comprobar FPRF y mcrfs contra Dolphin (v0.81.2) y
# redondeo de fctiw con FPSCR[RN], mffs y mtfsf (v0.81.13).
EXTRA = {
    'clases':      ('clases.s',      50_000,    20),
    'redondeo':    ('redondeo.s',    20_000,    20),
}

GUION_ENLACE = """
ENTRY(_start)
SECTIONS
{
  . = 0x%08X;
  .text : { *(.text) *(.text.*) }
  . = ALIGN(32);
  .data : { *(.rodata) *(.rodata.*) *(.data) *(.data.*) *(.sdata) *(.sdata2) }
  . = ALIGN(32);
  .bss (NOLOAD) : { *(.sbss) *(.bss) *(.bss.*) *(COMMON) }
  /DISCARD/ : { *(.comment) *(.note*) *(.eh_frame) *(.gnu.attributes) }
}
""" % DIR_TEXTO


def ejecutar(orden):
    r = subprocess.run(orden, capture_output=True, text=True)
    if r.returncode != 0:
        sys.stderr.write(' '.join(orden) + '\n' + r.stdout + r.stderr)
        raise SystemExit(1)
    return r.stdout


# ---------------------------------------------------------------------------------------------
# Programa 6, «muchos bloques»: unas 2.500 funciones distintas generadas, llamadas en secuencia.

N_FUNCIONES = 2500


def generar_bloques(ruta):
    """Escribe la fuente de «bloques»: N_FUNCIONES funciones hoja distintas (cada una con dos o
    tres bloques básicos, una carga y un guardado en su casilla de una tabla) y un bucle que las
    llama todas en orden con bl, como el código repartido de un juego grande."""
    rnd = random.Random(0x6C0DE)
    l = []
    w = l.append
    w('# Programa 6, muchos bloques (generado por generar.py; no editar a mano).')
    w('# r3: estado que pasa de función en función; r4: suma; r30: tabla de %d palabras.'
      % N_FUNCIONES)
    w('# Sumas: 0, r4; 1, r3; 2, suma de la tabla al final; 3, xor de la tabla.')
    w('        .include "comun.inc"')
    w('        INICIO 6, 4')
    w('        .data')
    w('        .balign 32')
    w('tabla:')
    for k in range(N_FUNCIONES):
        w('        .long 0x%08X' % rnd.getrandbits(32))
    w('        .text')
    w('principal:')
    w('        LI32 r3, 0x2468ACE1')
    w('        li r4, 0')
    w('        LA r30, tabla')
    w('        LI32 r22, VUELTAS')
    w('vuelta:')
    for k in range(N_FUNCIONES):
        w('        bl f_%04d' % k)
    w('        addic. r22, r22, -1')
    w('        bne vuelta')
    w('        li r0, %d' % N_FUNCIONES)
    w('        mtctr r0')
    w('        addi r5, r30, -4')
    w('        li r6, 0')
    w('        li r7, 0')
    w('suma_tabla:')
    w('        lwzu r8, 4(r5)')
    w('        add r6, r6, r8')
    w('        xor r7, r7, r8')
    w('        bdnz suma_tabla')
    w('        GUARDA 0, r4, r9')
    w('        GUARDA 1, r3, r9')
    w('        GUARDA 2, r6, r9')
    w('        GUARDA 3, r7, r9')
    w('        b terminar')

    # Operaciones sobre r3 (estado) con r5 (la casilla) y r6 de temporal.
    def operacion():
        t = rnd.randrange(16)
        i = rnd.randrange(1, 0x7FFF)
        s = rnd.randrange(1, 31)
        return [
            ['addi r3, r3, %d' % (i - 0x4000)],
            ['xori r3, r3, 0x%X' % i],
            ['rotlwi r3, r3, %d' % s],
            ['mullw r3, r3, r5'],
            ['add r3, r3, r5'],
            ['subf r3, r5, r3'],
            ['xor r3, r3, r5'],
            ['srawi r6, r3, %d' % s, 'add r3, r3, r6'],
            ['mulli r3, r3, %d' % (i | 1)],
            ['slwi r6, r5, %d' % s, 'xor r3, r3, r6'],
            ['andi. r6, r3, 0x%X' % i, 'add r3, r3, r6'],
            ['rlwimi r3, r5, %d, %d, %d' % (s, s // 2, 16 + s // 2)],
            ['addic r3, r3, %d' % (i - 0x4000), 'addze r3, r3'],
            ['nor r6, r3, r5', 'add r3, r3, r6'],
            ['cntlzw r6, r5', 'rlwnm r3, r3, r6, 0, 31'],
            ['mulhwu r6, r3, r5', 'add r3, r3, r6'],
        ][t]

    condiciones = [('cmpwi r3, %d', 'blt'), ('cmpwi r3, %d', 'bgt'), ('cmplwi r3, %d', 'bge'),
                   ('cmpwi r3, %d', 'beq'), ('cmplwi r3, %d', 'ble'), ('cmpwi r3, %d', 'bne')]
    for k in range(N_FUNCIONES):
        w('f_%04d:' % k)
        w('        lwz r5, %d(r30)' % (4 * k))
        for o in operacion():
            w('        ' + o)
        for o in operacion():
            w('        ' + o)
        c, b = rnd.choice(condiciones)
        lim = rnd.randrange(0, 0x7FFF)
        w('        ' + c % lim)
        w('        %s 1f' % b)
        for o in operacion():
            w('        ' + o)
        w('        b 2f')
        w('1:')
        for o in operacion():
            w('        ' + o)
        w('2:      stw r3, %d(r30)' % (4 * k))
        w('        add r4, r4, r3')
        w('        blr')
    with open(ruta, 'w') as f:
        f.write('\n'.join(l) + '\n')


# ---------------------------------------------------------------------------------------------
# ELF32 big-endian a DOL.

def leer_secciones(ruta_elf):
    d = open(ruta_elf, 'rb').read()
    assert d[:4] == b'\x7fELF' and d[4] == 1 and d[5] == 2, 'se espera ELF32 big-endian'
    e_entry = struct.unpack_from('>I', d, 0x18)[0]
    e_shoff = struct.unpack_from('>I', d, 0x20)[0]
    e_shentsize, e_shnum, e_shstrndx = struct.unpack_from('>HHH', d, 0x2E)
    secs = []
    for i in range(e_shnum):
        (nombre, tipo, flags, addr, off, size) = struct.unpack_from(
            '>IIIIII', d, e_shoff + i * e_shentsize)
        secs.append((nombre, tipo, flags, addr, off, size))
    strtab = secs[e_shstrndx]
    def nombre_de(n):
        o = strtab[4] + n
        return d[o:d.index(b'\0', o)].decode()
    texto, datos, bss = [], [], []
    SHF_ALLOC, SHF_EXEC = 2, 4
    for (n, tipo, flags, addr, off, size) in secs:
        if not (flags & SHF_ALLOC) or size == 0:
            continue
        if tipo == 8:  # NOBITS
            bss.append((addr, size))
        elif flags & SHF_EXEC:
            texto.append((addr, d[off:off + size], nombre_de(n)))
        else:
            datos.append((addr, d[off:off + size], nombre_de(n)))
    return e_entry, texto, datos, bss


def escribir_dol(ruta, entrada, texto, datos, bss):
    assert len(texto) <= 7 and len(datos) <= 11
    cab = bytearray(0x100)
    cuerpo = bytearray()
    pos = 0x100

    def poner(lista, i_off, i_dir, i_tam):
        nonlocal pos, cuerpo
        for i, (addr, contenido, _n) in enumerate(lista):
            tam = (len(contenido) + 31) & ~31
            struct.pack_into('>I', cab, i_off + 4 * i, pos)
            struct.pack_into('>I', cab, i_dir + 4 * i, addr)
            struct.pack_into('>I', cab, i_tam + 4 * i, tam)
            cuerpo += contenido + b'\0' * (tam - len(contenido))
            pos += tam

    poner(texto, 0x00, 0x48, 0x90)
    poner(datos, 0x1C, 0x64, 0xAC)
    if bss:
        ini = min(a for a, _ in bss)
        fin = max(a + t for a, t in bss)
        struct.pack_into('>II', cab, 0xD8, ini, fin - ini)
    struct.pack_into('>I', cab, 0xE0, entrada)
    with open(ruta, 'wb') as f:
        f.write(bytes(cab) + bytes(cuerpo))


def construir(nombre, fuente, vueltas, sufijo, salida):
    obj = os.path.join(salida, 'obj')
    os.makedirs(obj, exist_ok=True)
    base = os.path.join(obj, nombre + sufijo)
    guion = os.path.join(obj, 'enlace.ld')
    with open(guion, 'w') as f:
        f.write(GUION_ENLACE)
    ejecutar(['powerpc-linux-gnu-as', '-mgekko', '-mregnames', '-I', AQUI,
              '--defsym', 'VUELTAS=%d' % vueltas, '-a=' + base + '.lst',
              '-o', base + '.o', fuente])
    ejecutar(['powerpc-linux-gnu-ld', '-T', guion, '-o', base + '.elf', base + '.o'])
    entrada, texto, datos, bss = leer_secciones(base + '.elf')
    dol = os.path.join(salida, nombre + sufijo + '.dol')
    escribir_dol(dol, entrada, texto, datos, bss)
    return dol, sum(len(c) for _, c, _ in texto), sum(len(c) for _, c, _ in datos), \
        sum(t for _, t in bss)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--salida', default=SALIDA)
    ap.add_argument('--solo', default='')
    ap.add_argument('--vueltas', default='', help='nombre=n,... (solo el DOL grande)')
    a = ap.parse_args()
    os.makedirs(a.salida, exist_ok=True)
    solo = [s for s in a.solo.split(',') if s]
    cambio = dict((k, int(v)) for k, v in (x.split('=') for x in a.vueltas.split(',') if x))
    lista = dict(PROGRAMAS, **{k: v for k, v in EXTRA.items() if k in solo})
    for nombre, (fuente, grandes, pequenas) in lista.items():
        if solo and nombre not in solo:
            continue
        if fuente is None:
            fuente = os.path.join(a.salida, 'obj', nombre + '.s')
            os.makedirs(os.path.dirname(fuente), exist_ok=True)
            generar_bloques(fuente)
        else:
            fuente = os.path.join(AQUI, fuente)
        grandes = cambio.get(nombre, grandes)
        for vueltas, sufijo in ((grandes, ''), (pequenas, '_corto')):
            dol, t, d, b = construir(nombre, fuente, vueltas, sufijo, a.salida)
            print('%-24s vueltas %-9d texto %7d  datos %7d  bss %7d' %
                  (os.path.basename(dol), vueltas, t, d, b))


if __name__ == '__main__':
    main()
