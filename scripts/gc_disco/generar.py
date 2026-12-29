#!/usr/bin/env python3
"""Genera el disco de prueba propio de GameCube (tests/fixtures/prueba-gc.iso y compañía).

Todo es propio, escrito desde cero: el programa (crt0.S, prueba.c), el cargador del disco
(cargador.c), el convertidor de ELF a DOL y el empaquetador del disco (GCM) de este guion. No
lleva código, datos ni cabeceras de Nintendo; el identificador del disco (ZPCE99) no es de
ningún juego.

Necesita el compilador cruzado de PowerPC de Ubuntu:
    apt-get install -y gcc-powerpc-linux-gnu binutils-powerpc-linux-gnu

Uso:
    python3 scripts/gc_disco/generar.py [--obj DIRECTORIO]

Salida (en tests/fixtures):
    prueba-gc.iso        disco normal
    prueba-gc-carga.iso  el mismo con config.bin en modo de carga
    prueba-gc.ciso       el disco normal en formato CISO (bloques de 32 KB)
    prueba-gc-cambia.iso el programa que cambia su propio código al arrancar (v0.81.16)
    prueba-gc-ahorro.iso el programa que copia la imagen a una textura una sola vez (v0.122.0)
    prueba-gc-borrados.iso el programa que borra y copia trozos de la imagen (v0.138.0)
    prueba-gc-aparte.iso   el programa que dibuja en un trozo solo para copiarlo (v0.141.0)
    prueba-gc-cola.iso     el programa con la primera copia de la imagen encima de la cola de órdenes (v0.181.0)
    prueba-gc-cache.iso    el programa que vacía la caché de los 4 GB de direcciones al arrancar (v0.171.0)
    prueba-gc-disco1.iso y prueba-gc-disco2.iso  un juego de dos discos (v0.175.0)
"""
import argparse
import math
import pathlib
import struct
import subprocess
import sys
import tempfile

AQUI = pathlib.Path(__file__).resolve().parent
SALIDA = AQUI.parent.parent / 'tests' / 'fixtures'
PREFIJO = 'powerpc-linux-gnu-'

ID_JUEGO = b'ZPCE'
EMPRESA = b'99'
NOMBRE = b'PuchiEmulator prueba GC'
MAGIA_GC = 0xC2339F3D
DIR_PROGRAMA = 0x80003100
DIR_CARGADOR = 0x81200000
TASA = 32000
AMPLITUD = 8192
MUESTRAS = 64  # muestras estéreo de cada búfer de sonido (256 bytes)

OPCIONES_CC = [
    '-mcpu=750', '-mbig-endian', '-mhard-float', '-mno-altivec', '-O2', '-std=gnu11',
    '-ffreestanding', '-nostdlib', '-fno-pic', '-fno-pie', '-fno-stack-protector',
    '-fno-asynchronous-unwind-tables', '-fno-unwind-tables', '-msdata=none', '-G', '0',
    '-fno-zero-initialized-in-bss', '-Wa,-mregnames', '-Wall', '-Wextra', '-Wno-unused-parameter',
]

ENLACE_PROGRAMA = f"""
ENTRY(_inicio)
SECTIONS
{{
    . = 0x{DIR_PROGRAMA:08X};
    .text : {{ *(.text.arranque) *(.text .text.*) }}
    . = ALIGN(32);
    .data : {{ *(.rodata .rodata.*) *(.data .data.*) *(.sdata .sdata.*) *(.sdata2 .sdata2.*)
               *(.got2) . = ALIGN(32); }}
    .bss (NOLOAD) : ALIGN(32) {{ __bss_inicio = .; *(.sbss .sbss.*) *(.bss .bss.*) *(COMMON)
                               . = ALIGN(32); __bss_fin = .; }}
    /DISCARD/ : {{ *(.comment) *(.note*) *(.eh_frame*) *(.gnu.attributes) }}
}}
"""

ENLACE_CARGADOR = f"""
ENTRY(entrada)
SECTIONS
{{
    . = 0x{DIR_CARGADOR:08X};
    .todo : {{ *(.text.entrada) *(.text .text.*) *(.rodata .rodata.*) *(.data .data.*)
              *(.sdata .sdata.*) *(.got2) *(.sbss .sbss.*) *(.bss .bss.*) *(COMMON)
              . = ALIGN(32); }}
    /DISCARD/ : {{ *(.comment) *(.note*) *(.eh_frame*) *(.gnu.attributes) }}
}}
"""


def ejecutar(orden):
    r = subprocess.run(orden, capture_output=True, text=True)
    if r.returncode != 0:
        sys.stderr.write(' '.join(map(str, orden)) + '\n' + r.stdout + r.stderr)
        raise SystemExit(1)
    if r.stderr.strip():
        sys.stderr.write(r.stderr)


def fnv1a(datos, h=2166136261):
    for b in datos:
        h = ((h ^ b) * 16777619) & 0xFFFFFFFF
    return h


# ---- Datos del disco -----------------------------------------------------------------------

def color_textura(x, y):
    """Textura de 16 x 16: cuatro cuadrantes de 8 x 8 (RGB565)."""
    if y < 8:
        return 0x07FF if x < 8 else 0xF81F  # cian, magenta
    return 0xFC00 if x < 8 else 0xFFFF      # naranja, blanco


def textura():
    """La textura en el orden de la GPU: bloques de 4 x 4 téxeles, de izquierda a derecha y de
    arriba abajo, y dentro de cada bloque fila a fila."""
    datos = bytearray()
    for by in range(4):
        for bx in range(4):
            for y in range(4):
                for x in range(4):
                    datos += struct.pack('>H', color_textura(bx * 4 + x, by * 4 + y))
    return bytes(datos)


def configuracion(modo):
    datos = struct.pack('>4sIIII', b'PCFG', 1, modo, 4000, 100000)
    return datos.ljust(32, b'\0')


def tono(frecuencia):
    valores = []
    for i in range(MUESTRAS):
        v = round(AMPLITUD * math.sin(2 * math.pi * frecuencia * i / TASA))
        valores += [v, v]  # izquierda y derecha
    return valores


def cabecera_tono():
    lineas = ['/* Generado por generar.py: tonos de 64 muestras estéreo a 32 kHz */', '#include <stdint.h>']
    for nombre, f in (('tono_bajo', 500), ('tono_alto', 1000)):
        v = tono(f)
        lineas.append(f'static const int16_t {nombre}[{len(v)}] __attribute__((aligned(32))) = {{')
        for i in range(0, len(v), 16):
            lineas.append('    ' + ', '.join(str(x) for x in v[i:i + 16]) + ',')
        lineas.append('};')
    return '\n'.join(lineas) + '\n'


# ---- ELF a DOL -----------------------------------------------------------------------------

def secciones_elf(elf):
    if elf[:4] != b'\x7fELF' or elf[4] != 1 or elf[5] != 2:
        raise SystemExit('no es un ELF de 32 bits big endian')
    entrada = struct.unpack_from('>I', elf, 0x18)[0]
    shoff = struct.unpack_from('>I', elf, 0x20)[0]
    shentsize, shnum = struct.unpack_from('>HH', elf, 0x2E)
    texto, datos, bss = [], [], []
    for i in range(shnum):
        _, tipo, banderas, dir_, desp, tam = struct.unpack_from('>IIIIII', elf, shoff + i * shentsize)
        if not banderas & 2 or tam == 0:  # SHF_ALLOC
            continue
        if tipo == 8:  # SHT_NOBITS
            bss.append((dir_, tam))
        elif tipo == 1:  # SHT_PROGBITS
            (texto if banderas & 4 else datos).append((dir_, elf[desp:desp + tam]))
    return entrada, texto, datos, bss


def elf_a_dol(elf):
    entrada, texto, datos, bss = secciones_elf(elf)
    if len(texto) > 7 or len(datos) > 11:
        raise SystemExit('demasiadas secciones para un DOL')
    cab = bytearray(0x100)
    cuerpo = bytearray()
    desp = 0x100
    for tabla, lista, n in ((0, texto, 7), (7, datos, 11)):
        for i, (dir_, contenido) in enumerate(lista):
            contenido = contenido + b'\0' * (-len(contenido) % 32)
            struct.pack_into('>I', cab, (tabla + i) * 4, desp)
            struct.pack_into('>I', cab, 0x48 + (tabla + i) * 4, dir_)
            struct.pack_into('>I', cab, 0x90 + (tabla + i) * 4, len(contenido))
            cuerpo += contenido
            desp += len(contenido)
    if bss:
        inicio = min(d for d, _ in bss)
        fin = max(d + t for d, t in bss)
        struct.pack_into('>II', cab, 0xD8, inicio, fin - inicio)
    struct.pack_into('>I', cab, 0xE0, entrada)
    return bytes(cab + cuerpo)


# ---- Compilación ---------------------------------------------------------------------------

def compilar(obj, suma_textura, variante=None):
    (obj / 'tono.h').write_text(cabecera_tono())
    (obj / 'programa.ld').write_text(ENLACE_PROGRAMA)
    (obj / 'cargador.ld').write_text(ENLACE_CARGADOR)
    cc = PREFIJO + 'gcc'
    comunes = OPCIONES_CC + [f'-I{AQUI}', f'-I{obj}']
    ejecutar([cc, *comunes, f'-DSUMA_TEXTURA=0x{suma_textura:08X}u',
              *([f'-D{variante}=1'] if variante else []), '-c', AQUI / 'prueba.c',
              '-o', obj / 'prueba.o'])
    ejecutar([cc, *comunes, '-c', AQUI / 'crt0.S', '-o', obj / 'crt0.o'])
    ejecutar([cc, *comunes, '-static', '-Wl,--build-id=none', '-Wl,-T', obj / 'programa.ld',
              obj / 'crt0.o', obj / 'prueba.o', '-lgcc', '-o', obj / 'prueba.elf'])
    ejecutar([cc, *comunes, '-Os', '-c', AQUI / 'cargador.c', '-o', obj / 'cargador.o'])
    ejecutar([cc, *comunes, '-static', '-Wl,--build-id=none', '-Wl,-T', obj / 'cargador.ld',
              obj / 'cargador.o', '-lgcc', '-o', obj / 'cargador.elf'])
    dol = elf_a_dol((obj / 'prueba.elf').read_bytes())
    entrada, texto, datos, _ = secciones_elf((obj / 'cargador.elf').read_bytes())
    if len(texto) + len(datos) != 1 or entrada != DIR_CARGADOR:
        raise SystemExit('el cargador tiene que ser una sola sección que empiece por entrada()')
    cargador = (texto + datos)[0][1]
    (obj / (f'prueba-{variante.lower()}.dol' if variante else 'prueba.dol')).write_bytes(dol)
    return dol, cargador


# ---- Disco (GCM) ---------------------------------------------------------------------------

def alinear(n, a):
    return (n + a - 1) // a * a


def fst(ficheros):
    """FST con la raíz y los ficheros (nombre, desplazamiento, tamaño) en ella."""
    cadenas = bytearray()
    entradas = struct.pack('>III', 0x01000000, 0, len(ficheros) + 1)
    for nombre, desp, tam in ficheros:
        entradas += struct.pack('>III', len(cadenas), desp, tam)
        cadenas += nombre.encode() + b'\0'
    return entradas + bytes(cadenas)


def disco(dol, cargador, ficheros, numero=0):
    """ficheros: lista de (nombre, contenido), en orden alfabético. `numero`, el de disco, desde 0."""
    desp_cargador = 0x2440
    desp_dol = alinear(desp_cargador + 0x20 + len(cargador), 0x100)
    desp_fst = alinear(desp_dol + len(dol), 0x100)
    # La FST no depende de los desplazamientos más que en los valores: se calcula su tamaño antes
    tam_fst = len(fst([(n, 0, 0) for n, _ in ficheros]))
    desp = alinear(desp_fst + tam_fst, 0x800)
    colocados = []
    for nombre, contenido in ficheros:
        colocados.append((nombre, desp, len(contenido)))
        desp = alinear(desp + len(contenido), 0x800)
    tabla = fst(colocados)
    assert len(tabla) == tam_fst
    total = alinear(desp, 0x8000)

    imagen = bytearray(total)
    # boot.bin
    imagen[0:4] = ID_JUEGO
    imagen[4:6] = EMPRESA
    imagen[6] = numero
    struct.pack_into('>I', imagen, 0x1C, MAGIA_GC)
    imagen[0x20:0x20 + len(NOMBRE)] = NOMBRE
    struct.pack_into('>IIII', imagen, 0x420, desp_dol, desp_fst, tam_fst, tam_fst)
    # bi2.bin
    struct.pack_into('>I', imagen, 0x440 + 0x04, 0x01800000)  # memoria simulada: 24 MB
    struct.pack_into('>I', imagen, 0x440 + 0x18, 1)           # región: NTSC-U
    # Cargador
    imagen[desp_cargador:desp_cargador + 10] = b'2026/12/20'
    struct.pack_into('>III', imagen, desp_cargador + 0x10, DIR_CARGADOR, len(cargador), 0)
    imagen[desp_cargador + 0x20:desp_cargador + 0x20 + len(cargador)] = cargador
    # Programa, FST y ficheros
    imagen[desp_dol:desp_dol + len(dol)] = dol
    imagen[desp_fst:desp_fst + tam_fst] = tabla
    for (_, d, t), (_, contenido) in zip(colocados, ficheros):
        imagen[d:d + t] = contenido
    return bytes(imagen), colocados


def ciso(imagen, bloque=0x8000):
    """CISO: cabecera de 32 KB (magia, tamaño de bloque en little endian y mapa de bloques
    usados) y después solo los bloques que no son todo ceros."""
    assert len(imagen) % bloque == 0
    n = len(imagen) // bloque
    mapa = bytearray(0x8000 - 8)
    cuerpo = bytearray()
    for i in range(n):
        trozo = imagen[i * bloque:(i + 1) * bloque]
        if i == 0 or any(trozo):
            mapa[i] = 1
            cuerpo += trozo
    return b'CISO' + struct.pack('<I', bloque) + bytes(mapa) + bytes(cuerpo)


def main():
    p = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    p.add_argument('--obj', help='directorio donde dejar los intermedios (por defecto, uno temporal)')
    p.add_argument('--salida', default=str(SALIDA), help='directorio de salida')
    a = p.parse_args()
    tex = textura()
    suma = fnv1a(tex)
    salida = pathlib.Path(a.salida)
    salida.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        obj = pathlib.Path(a.obj) if a.obj else pathlib.Path(tmp)
        obj.mkdir(parents=True, exist_ok=True)
        dol_cambia, _ = compilar(obj, suma, 'CAMBIA_CODIGO')
        dol_ahorro, _ = compilar(obj, suma, 'COPIAS_SUELTAS')
        dol_borrados, _ = compilar(obj, suma, 'BORRADOS')
        dol_aparte, _ = compilar(obj, suma, 'APARTE')
        dol_juntar, _ = compilar(obj, suma, 'JUNTAR')
        dol_ancho, _ = compilar(obj, suma, 'PANORAMICO')
        dol_cache, _ = compilar(obj, suma, 'VACIA_CACHE')
        dol_cola, _ = compilar(obj, suma, 'PISA_COLA')
        dol_discos, _ = compilar(obj, suma, 'DOS_DISCOS')
        dol, cargador = compilar(obj, suma)
    for nombre, modo, ejecutable in (('prueba-gc.iso', 0, dol), ('prueba-gc-carga.iso', 1, dol),
                                     ('prueba-gc-cambia.iso', 0, dol_cambia),
                                     ('prueba-gc-ahorro.iso', 0, dol_ahorro),
                                     ('prueba-gc-borrados.iso', 0, dol_borrados),
                                     ('prueba-gc-aparte.iso', 0, dol_aparte),
                                     ('prueba-gc-juntar.iso', 0, dol_juntar),
                                     ('prueba-gc-panoramico.iso', 0, dol_ancho),
                                     ('prueba-gc-cache.iso', 0, dol_cache),
                                     ('prueba-gc-cola.iso', 0, dol_cola)):
        imagen, colocados = disco(ejecutable, cargador, [('config.bin', configuracion(modo)),
                                                         ('textura.bin', tex)])
        (salida / nombre).write_bytes(imagen)
        print(f'{nombre}: {len(imagen)} bytes, DOL de {len(ejecutable)} bytes, cargador de '
              f'{len(cargador)} bytes, ficheros {colocados}')
        if nombre == 'prueba-gc.iso':
            c = ciso(imagen)
            (salida / 'prueba-gc.ciso').write_bytes(c)
            print(f'prueba-gc.ciso: {len(c)} bytes')
    # Un juego de dos discos: el mismo programa, el número en la cabecera y un fichero distinto en cada uno
    for n in (0, 1):
        imagen, _ = disco(dol_discos, cargador, [('config.bin', configuracion(0)), ('cual.bin', struct.pack('>I', n + 1).ljust(32, b'\0')), ('textura.bin', tex)], n)
        (salida / f'prueba-gc-disco{n + 1}.iso').write_bytes(imagen)
        print(f'prueba-gc-disco{n + 1}.iso: {len(imagen)} bytes')
    print(f'suma FNV-1a de la textura: 0x{suma:08X}')


if __name__ == '__main__':
    main()
