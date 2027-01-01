#!/usr/bin/env python3
"""Juego de prueba propio de 3DS (v0.89.0): compila el programa de esta carpeta con libctru y citro3d (de la comunidad,
licencia zlib) y lo mete en un cartucho (.3ds), en un .cxi y en un .cia sin cifrar. Sin nada de Nintendo: las firmas van
a cero, así que lo abre un emulador y no una consola sin modificar.

    apt-get install -y gcc-arm-none-eabi libnewlib-arm-none-eabi g++
    git clone https://github.com/devkitPro/libctru && git clone https://github.com/devkitPro/citro3d
    git clone https://github.com/devkitPro/picasso
    python3 scripts/n3ds_disco/generar.py DIR       # DIR, la carpeta con los tres; escribe en tests/fixtures
"""
import argparse
import concurrent.futures
import hashlib
import pathlib
import struct
import subprocess
import tempfile

AQUI = pathlib.Path(__file__).resolve().parent
ARM = ['-march=armv6k+vfpv2', '-mtune=mpcore', '-mfloat-abi=hard', '-marm']
OPCIONES = [*ARM, '-mtp=soft', '-O2', '-mword-relocations', '-ffunction-sections', '-fdata-sections', '-D__3DS__', '-w']
TITULO = 0x00040000_0FF3DE00  # inventado, en la zona de los programas de la comunidad
CODIGO = b'CTR-P-PUCH'
FUERA = ('/soc/', '/system/', '_dev.c', 'console.c', 'path_buf', 'sslc')


def ejecutar(*orden) -> None:
    subprocess.run([str(x) for x in orden], check=True)


def componente() -> bytes:
    """El programa del procesador de sonido: los emuladores imitan el de la consola, así que basta con uno vacío que pase
    las comprobaciones del sistema."""
    datos = bytes(64)
    segmento = struct.pack('<III3xB', 0x300, 0, len(datos), 0) + hashlib.sha256(datos).digest()
    cabecera = bytes(0x100) + b'DSP1' + struct.pack('<IH4xB17x', 0x300 + len(datos), 0, 1) + segmento + bytes(0x30 * 9)
    return cabecera.ljust(0x300, b'\0') + datos


def cabecera_c(destino: pathlib.Path, nombre: str, datos: bytes, tamano: bool) -> None:
    t = f'static const unsigned char {nombre}[] __attribute__((aligned(4))) = {{{",".join(map(str, datos))}}};\n'
    destino.write_text('#pragma once\n' + t + (f'static const unsigned int {nombre}_size = sizeof({nombre});\n' if tamano else ''))


def compilar(dirs: pathlib.Path, obj: pathlib.Path) -> list[bytes]:
    """Los cuatro programas: prueba.c, ojos.c y ojos.c con dos imágenes en la misma memoria (v0.221.0), también con una de 16 bits (v0.229.0)"""
    ctru, citro = dirs / 'libctru/libctru', dirs / 'citro3d'
    incl = ['-I', AQUI / 'inc', '-I', ctru / 'include', '-I', citro / 'include', '-I', citro / 'source', '-I', obj]
    ejecutar('g++', '-O1', '-std=gnu++11', '-w', '-DPACKAGE_STRING="picasso"', '-DPACKAGE_BUGREPORT=""', '-I', dirs / 'picasso/source',
             *(dirs / 'picasso/source').glob('*.cpp'), '-o', obj / 'picasso')
    for n in ('luz', 'plano'):
        ejecutar(obj / 'picasso', '-o', obj / f'{n}.shbin', AQUI / f'{n}.v.pica')
        cabecera_c(obj / f'{n}_shbin.h', f'{n}_shbin', (obj / f'{n}.shbin').read_bytes(), True)
    cabecera_c(obj / 'componente.h', 'componente', componente(), False)
    fuentes = [f for raiz in (ctru / 'source', citro / 'source') for f in sorted(raiz.rglob('*')) if f.suffix in ('.c', '.cpp', '.s') and not any(x in str(f) for x in FUERA)]
    fuentes = [AQUI / 'crt0.S', AQUI / 'sistema.c', AQUI / 'prueba.c', AQUI / 'ojos.c', *fuentes]

    def uno(par) -> pathlib.Path:
        i, f = par
        o = obj / f'{i}.o'
        extra = ['-x', 'assembler-with-cpp'] if f.suffix in ('.s', '.S') else ['-std=gnu++17', '-fno-exceptions', '-fno-rtti'] if f.suffix == '.cpp' else ['-std=gnu11']
        ejecutar('arm-none-eabi-g++' if f.suffix == '.cpp' else 'arm-none-eabi-gcc', *OPCIONES, *incl, *extra, '-c', f, '-o', o)
        return o
    with concurrent.futures.ThreadPoolExecutor(4) as hilos:
        objetos = list(hilos.map(uno, enumerate(fuentes)))
    ejecutar('arm-none-eabi-ar', 'rcs', obj / 'lib.a', *objetos[4:])
    elfs = []
    comparte, mitad = obj / 'comparte.o', obj / 'mitad.o'
    for o, mas in ((comparte, []), (mitad, ['-DMITAD=1'])):
        ejecutar('arm-none-eabi-gcc', *OPCIONES, *incl, '-std=gnu11', '-DVARIANTE=3', '-DOJO=0', '-DPAUSA=0', '-DESCENA=4', *mas, '-c', AQUI / 'ojos.c', '-o', o)
    for o, nombre in ((objetos[2], 'prueba'), (objetos[3], 'ojos'), (comparte, 'comparte'), (mitad, 'mitad')):
        ejecutar('arm-none-eabi-gcc', *ARM, '-nostartfiles', '-Wl,--gc-sections', '-T', AQUI / 'enlazar.ld', *objetos[:2], o, obj / 'lib.a', '-lm', '-lc', '-lgcc', '-o', obj / f'{nombre}.elf')
        elfs.append((obj / f'{nombre}.elf').read_bytes())
    return elfs


def segmentos(elf: bytes):
    fuera, = struct.unpack_from('<I', elf, 28)
    n, = struct.unpack_from('<H', elf, 44)
    r = []
    for i in range(n):
        tipo, desde, dir_, _, en_fichero, en_memoria, _, _ = struct.unpack_from('<8I', elf, fuera + i * 32)
        if tipo == 1:
            r.append((dir_, elf[desde:desde + en_fichero], en_memoria))
    return r


def pagina(n: int) -> int:
    return (n + 0xFFF) >> 12


def smdh() -> bytes:
    """Los títulos (en todos los idiomas) y el icono, que se dibuja aquí: un cuadrado azul con otro amarillo dentro"""
    def texto(t: str, n: int) -> bytes:
        return t.encode('utf-16-le').ljust(n * 2, b'\0')
    titulo = texto('Prueba 3DS', 0x40) + texto('Programa de prueba de 3DS', 0x80) + texto('PuchiEmulator', 0x40)
    ajustes = bytes(16) + struct.pack('<I', 0x7FFFFFFF) + bytes(0x30 - 20)

    def icono(lado: int) -> bytes:
        s = bytearray(lado * lado * 2)
        for y in range(lado):
            for x in range(lado):
                m = sum(((x >> i) & 1) << (2 * i) | ((y >> i) & 1) << (2 * i + 1) for i in range(3))
                dentro = lado // 4 <= x < lado * 3 // 4 and lado // 4 <= y < lado * 3 // 4
                struct.pack_into('<H', s, (((y >> 3) * (lado >> 3) + (x >> 3)) * 64 + m) * 2, 0xFEC4 if dentro else 0x231C)
        return bytes(s)
    return b'SMDH' + bytes(4) + titulo * 16 + ajustes + bytes(8) + icono(24) + icono(48)


def exefs(ficheros) -> bytes:
    cabecera, cuerpo, sumas = b'', b'', []
    for nombre, datos in ficheros:
        cabecera += nombre.encode().ljust(8, b'\0') + struct.pack('<II', len(cuerpo), len(datos))
        sumas.append(hashlib.sha256(datos).digest())
        cuerpo += datos.ljust((len(datos) + 0x1FF) & ~0x1FF, b'\0')
    cabecera = cabecera.ljust(0xA0 + 0x20, b'\0')
    return cabecera + b''.join(reversed(sumas + [bytes(32)] * (10 - len(sumas)))) + cuerpo


def ncch(elf: bytes, config=None) -> bytes:
    elf = bytearray(elf)
    if config:
        donde = elf.index(struct.pack('<III', 0x47464350, 0, 0))
        struct.pack_into('<II', elf, donde + 4, *config)
    texto, solo, datos = segmentos(bytes(elf))
    codigo = b''.join(d.ljust(pagina(len(d)) << 12, b'\0') for _, d, _ in (texto, solo, datos))
    zona = lambda s: struct.pack('<III', s[0], pagina(len(s[1])), len(s[1]))
    conjunto = b'PuchiPru' + bytes(5) + b'\0' + bytes(2) + zona(texto) + struct.pack('<I', 0x10000) + zona(solo) + bytes(4) + zona(datos) + struct.pack('<I', datos[2] - len(datos[1]))
    sistema = struct.pack('<QQ', 512 * 1024, TITULO) + bytes(0x30)
    servicios = b''.join(s.encode().ljust(8, b'\0') for s in ('APT:U', 'cfg:u', 'dsp::DSP', 'fs:USER', 'gsp::Gpu', 'hid:USER', 'ndm:u')).ljust(8 * 34, b'\0')
    locales = struct.pack('<QIBBBB', TITULO, 2, 0, 0, 0x01 | 0x04, 0x30) + bytes(0x20) + bytes(0x18) + bytes(8) + servicios + bytes(15) + b'\0'
    assert len(locales) == 0x170, hex(len(locales))
    # Permisos del núcleo: memoria normal, asas, versión del sistema y la memoria del procesador de sonido (0x1FF00000)
    capacidades = [0xFF000000 | 1 << 8, 0xFE000000 | 0x200, 0xFC00022C, 0xFF800000 | 0x1FF00, 0xFF800000 | 0x1FF80]
    nucleo = b''.join(struct.pack('<I', c) for c in capacidades + [0xFFFFFFFF] * (28 - len(capacidades))) + bytes(16)
    ex = (conjunto + bytes(0x30 * 8) + sistema + locales + nucleo + bytes(16))
    assert len(ex) == 0x400, hex(len(ex))
    ex += bytes(0x200) + ex[0x200:0x400]
    efs = exefs([('.code', codigo), ('icon', smdh())])
    exe = 0xA00 // 0x200
    total = exe + len(efs) // 0x200
    c = bytes(0x100) + b'NCCH' + struct.pack('<IQHHIQ', total, TITULO, 0x3030, 2, 0, TITULO) + bytes(0x10) + bytes(0x20) + CODIGO.ljust(16, b'\0')
    c += hashlib.sha256(ex[:0x400]).digest() + struct.pack('<II', 0x400, 0) + bytes([0, 0, 0, 0, 1, 3, 0, 0x04 | 0x02])
    c += struct.pack('<IIIIIIII', 0, 0, 0, 0, exe, len(efs) // 0x200, 1, 0) + struct.pack('<IIII', 0, 0, 0, 0) + hashlib.sha256(efs[:0x200]).digest() + bytes(0x20)
    assert len(c) == 0x200, hex(len(c))
    return c + ex + efs


def cartucho(n: bytes) -> bytes:
    """Cartucho (NCSD) con una sola parte"""
    c = bytes(0x100) + b'NCSD' + struct.pack('<IQ', 0x4000 // 0x200 + len(n) // 0x200, TITULO) + bytes(16)
    c += struct.pack('<II', 0x4000 // 0x200, len(n) // 0x200) + bytes(8 * 7) + bytes(0x20) + struct.pack('<II', 0, 0) + bytes(8) + struct.pack('<Q', TITULO) + bytes(0x38)
    return c.ljust(0x4000, b'\0') + n


def cia(n: bytes) -> bytes:
    """Paquete para instalar (CIA): certificados y billete a cero, la lista de contenidos y el contenido"""
    alinear = lambda b: b.ljust((len(b) + 63) & ~63, b'\0')
    firma = struct.pack('>I', 0x10004) + bytes(0x13C)
    billete = firma + bytes(0x210)
    trozo = struct.pack('>IHHQ', 0, 0, 0, len(n)) + hashlib.sha256(n).digest()
    tmd = firma + bytes(0x4C) + struct.pack('>Q', TITULO) + bytes(0x4A) + struct.pack('>H', 1)
    tmd = tmd.ljust(0x140 + 0xC4, b'\0') + bytes(0x24 * 64) + trozo
    certs = bytes(0xA00)
    c = struct.pack('<IHHIIIIQ', 0x2020, 0, 0, len(certs), len(billete), len(tmd), 0, len(n)) + b'\x80' + bytes(0x1FFF)
    return alinear(c) + alinear(certs) + alinear(billete) + alinear(tmd) + n


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument('dirs', type=pathlib.Path)
    p.add_argument('--obj', type=pathlib.Path)
    p.add_argument('--salida', type=pathlib.Path, default=AQUI.parent.parent / 'tests/fixtures')
    a = p.parse_args()
    with tempfile.TemporaryDirectory() as t:
        obj = a.obj or pathlib.Path(t)
        obj.mkdir(parents=True, exist_ok=True)
        elf, ojos, comparte, mitad = compilar(a.dirs.resolve(), obj.resolve())
        n = ncch(elf, (0, 0))
        (a.salida / 'prueba-3ds.3ds').write_bytes(cartucho(n))
        (a.salida / 'prueba-3ds.cxi').write_bytes(n)
        (a.salida / 'prueba-3ds.cia').write_bytes(cia(n))
        (a.salida / 'prueba-3ds-carga.3ds').write_bytes(cartucho(ncch(elf, (240, 900))))
        (a.salida / 'prueba-3ds-ojos.3ds').write_bytes(cartucho(ncch(ojos)))
        (a.salida / 'prueba-3ds-comparte.3ds').write_bytes(cartucho(ncch(comparte)))
        (a.salida / 'prueba-3ds-mitad.3ds').write_bytes(cartucho(ncch(mitad)))
        for f in sorted(a.salida.glob('prueba-3ds*')):
            print(f.name, f.stat().st_size)


if __name__ == '__main__':
    main()
