#!/usr/bin/env python3
"""Disco de prueba propio de PSP (v0.88.0): compila el programa de esta carpeta y lo mete en una ISO de UMD (y en CSO y
CHD). Sin nada de Sony: las funciones del sistema se piden por su número (los cuatro primeros bytes del SHA-1 de su
nombre) y el ejecutable no va cifrado, así que lo abre un emulador y no una consola sin modificar.

    apt-get install -y clang lld mame-tools
    python3 scripts/psp_disco/generar.py            # escribe en tests/fixtures
"""
import argparse
import hashlib
import pathlib
import struct
import subprocess
import tempfile
import zlib

AQUI = pathlib.Path(__file__).resolve().parent
OPCIONES = ['--target=mipsel-unknown-elf', '-march=mips2', '-mabi=32', '-msingle-float', '-mno-check-zero-division', '-mno-abicalls', '-fno-pic', '-G0', '-O2',
            '-ffreestanding', '-fno-stack-protector', '-fno-builtin', '-nostdlib', '-static', '-fno-vectorize', '-fno-slp-vectorize',
            '-Wall', '-Wno-parentheses']

# Bibliotecas del sistema y las funciones que usa el programa
LIBRERIAS = {
    'sceDisplay': ['sceDisplaySetMode', 'sceDisplaySetFrameBuf', 'sceDisplayWaitVblankStart'],
    'sceGe_user': ['sceGeListEnQueue', 'sceGeDrawSync'],
    'sceCtrl': ['sceCtrlSetSamplingCycle', 'sceCtrlSetSamplingMode', 'sceCtrlPeekBufferPositive'],
    'sceAudio': ['sceAudioChReserve', 'sceAudioOutputBlocking'],
    'ThreadManForUser': ['sceKernelCreateThread', 'sceKernelStartThread'],
    'UtilsForUser': ['sceKernelDcacheWritebackInvalidateAll', 'sceKernelIcacheInvalidateAll'],
    'IoFileMgrForUser': ['sceIoOpen', 'sceIoClose', 'sceIoRead', 'sceIoWrite', 'sceIoMkdir'],
    'scePower': ['scePowerSetClockFrequency'],
}


def enlaces() -> str:
    """Las llamadas al sistema: cada una es un hueco de dos instrucciones que rellena el cargador, y la cabecera del programa."""
    s = ['	.set noreorder']
    for i, (lib, funciones) in enumerate(LIBRERIAS.items()):
        s += ['	.section .rodata', f'lib{i}: .asciz "{lib}"', '	.section .lib.stub, "a"', '	.balign 4',
              f'	.word lib{i}, 0x40010011', f'	.byte 5, 0', f'	.short {len(funciones)}', f'	.word nids{i}, huecos{i}',
              '	.section .rodata.sceNid, "a"', '	.balign 4', f'nids{i}:']
        s += [f'	.word 0x{struct.unpack("<I", hashlib.sha1(f.encode()).digest()[:4])[0]:08x}' for f in funciones]
        s += ['	.section .sceStub.text, "ax"', '	.balign 8', f'huecos{i}:']
        for f in funciones:
            s += [f'	.globl {f}', f'{f}:', '	jr $ra', '	nop']
    s += ['	.section .rodata.sceModuleInfo, "a"', '	.balign 16', '	.short 0, 0x0101', '	.asciz "PuchiPrueba"', '	.space 16',
          '	.word 0, stubs_desde, stubs_desde, stubs_desde, stubs_hasta', '']
    return '\n'.join(s)


def compilar(obj: pathlib.Path, *extra: str) -> bytes:
    (obj / 'enlaces.S').write_text(enlaces())
    for f in (AQUI / 'prueba.c', obj / 'enlaces.S'):
        subprocess.run(['clang', *OPCIONES, *extra, '-c', f, '-o', obj / (f.stem + '.o')], check=True)
    subprocess.run([enlazador(), '-T', AQUI / 'enlazar.ld', '-o', obj / 'EBOOT.BIN', obj / 'prueba.o', obj / 'enlaces.o'], check=True)
    return (obj / 'EBOOT.BIN').read_bytes()


def enlazador() -> str:
    rutas = ['/usr/bin/ld.lld', *sorted(map(str, pathlib.Path('/usr/lib').glob('llvm-*/bin/ld.lld')))]
    return next(r for r in rutas if pathlib.Path(r).exists())


def configurar(programa: bytes, modo: int, triangulos: int = 0, vueltas: int = 0) -> bytes:
    i = programa.index(b'PCFG')
    return programa[:i + 4] + struct.pack('<III', modo, triangulos, vueltas) + programa[i + 16:]


def param_sfo(titulo: str, codigo: str) -> bytes:
    campos: list[tuple[str, str | int, int]] = [('BOOTABLE', 1, 4), ('CATEGORY', 'UG', 4), ('DISC_ID', codigo, 16), ('DISC_VERSION', '1.00', 8),
                                                ('PSP_SYSTEM_VER', '6.60', 8), ('REGION', 32768, 4), ('TITLE', titulo, 128)]
    indice, claves, datos = b'', b'', b''
    for clave, valor, maximo in campos:
        v = struct.pack('<I', valor) if isinstance(valor, int) else valor.encode() + b'\0'
        indice += struct.pack('<HHIII', len(claves), 0x0404 if isinstance(valor, int) else 0x0204, len(v), maximo, len(datos))
        claves += clave.encode() + b'\0'
        datos += v.ljust(maximo, b'\0')
    claves = claves.ljust((len(claves) + 3) // 4 * 4, b'\0')
    en_claves = 20 + len(indice)
    return b'\0PSF' + struct.pack('<IIII', 0x101, en_claves, en_claves + len(claves), len(campos)) + indice + claves + datos


def ambos(v: int, n: int) -> bytes:
    f = {2: 'H', 4: 'I'}[n]
    return struct.pack('<' + f, v) + struct.pack('>' + f, v)


def registro(nombre: bytes, lba: int, tam: int, carpeta: bool) -> bytes:
    r = bytearray(33) + nombre + (b'' if len(nombre) % 2 else b'\0')
    # El lector de PPSSPP exige los 14 bytes de los atributos de CD-ROM XA
    r += bytes([0, 0, 0, 0, 0x8D if carpeta else 0x0D, 0x55, 0x58, 0x41, 0, 0, 0, 0, 0, 0])
    r[0] = len(r)
    r[2:10] = ambos(lba, 4)
    r[10:18] = ambos(tam, 4)
    r[18:25] = bytes([126, 12, 22, 0, 0, 0, 0])
    r[25] = 2 if carpeta else 0
    r[28:32] = ambos(1, 2)
    r[32] = len(nombre)
    return bytes(r)


def iso(ficheros: dict[str, bytes], codigo: str) -> bytes:
    """ISO 9660 con carpetas: volumen, tablas de rutas y cada carpeta en su sector."""
    carpetas = ['']
    for ruta in ficheros:
        partes = ruta.split('/')[:-1]
        for i in range(len(partes)):
            c = '/'.join(partes[:i + 1])
            if c not in carpetas:
                carpetas.append(c)
    lba = {c: 20 + i for i, c in enumerate(carpetas)}
    sector = 20 + len(carpetas)
    donde: dict[str, int] = {}
    for ruta, datos in ficheros.items():
        donde[ruta] = sector
        sector += (len(datos) + 2047) // 2048
    pvd = bytearray(2048)
    pvd[0:7] = b'\x01CD001\x01'
    pvd[8:40] = b'PSP GAME'.ljust(32)
    pvd[40:72] = b'PRUEBA'.ljust(32)
    pvd[80:88] = ambos(sector, 4)
    pvd[120:124] = pvd[124:128] = ambos(1, 2)
    pvd[128:132] = ambos(2048, 2)
    padre = {c: '/'.join(c.split('/')[:-1]) for c in carpetas}
    tablas = [b'', b'']
    for c in carpetas:
        n = c.split('/')[-1].encode() or b'\0'
        for i, orden in enumerate('<>'):
            tablas[i] += struct.pack(orden + 'BBIH', len(n), 0, lba[c], carpetas.index(padre[c]) + 1) + n + (b'\0' if len(n) % 2 else b'')
    pvd[132:140] = ambos(len(tablas[0]), 4)
    pvd[140:144] = struct.pack('<I', 18)
    pvd[148:152] = struct.pack('>I', 19)
    pvd[156:190] = registro(b'\0', lba[''], 2048, True)[:34]
    pvd[156] = 34
    pvd[881] = 1
    pvd[883:883 + len(codigo) + 17] = codigo.encode() + b'|0000000000000000'
    fin = bytearray(2048)
    fin[0:7] = b'\xffCD001\x01'
    disco = bytes(16 * 2048) + pvd + fin + tablas[0].ljust(2048, b'\0') + tablas[1].ljust(2048, b'\0')
    for c in carpetas:
        s = registro(b'\0', lba[c], 2048, True) + registro(b'\1', lba[padre[c]], 2048, True)
        hijos = [(k.split('/')[-1], lba[k], 2048, True) for k in carpetas if k and padre[k] == c]
        hijos += [(r.split('/')[-1], donde[r], len(d), False) for r, d in ficheros.items() if '/'.join(r.split('/')[:-1]) == c]
        for nombre, sec, tam, es in sorted(hijos):
            s += registro(nombre.encode(), sec, tam, es)
        disco += s.ljust(2048, b'\0')
    for datos in ficheros.values():
        disco += datos.ljust((len(datos) + 2047) // 2048 * 2048, b'\0')
    return disco


def cso(datos: bytes) -> bytes:
    """CSO (CISO versión 1): bloques de 2 KB comprimidos cada uno por su cuenta, con un índice delante."""
    n = len(datos) // 2048
    indice, cuerpo = [], b''
    desde = 24 + 4 * (n + 1)
    for i in range(n):
        b = datos[i * 2048:(i + 1) * 2048]
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        z = c.compress(b) + c.flush()
        indice.append((desde + len(cuerpo)) | (0 if len(z) < 2048 else 1 << 31))
        cuerpo += z if len(z) < 2048 else b
    indice.append(desde + len(cuerpo))
    return struct.pack('<4sIQIBBH', b'CISO', 24, len(datos), 2048, 1, 0, 0) + struct.pack(f'<{n + 1}I', *indice) + cuerpo


def disco(programa: bytes, titulo: str, codigo: str) -> bytes:
    return iso({'UMD_DATA.BIN': f'{codigo[:4]}-{codigo[4:]}|0000000000000000|0001|G               |'.encode(), 'PSP_GAME/PARAM.SFO': param_sfo(titulo, codigo),
                'PSP_GAME/SYSDIR/EBOOT.BIN': programa}, f'{codigo[:4]}-{codigo[4:]}')


def main() -> None:
    a = argparse.ArgumentParser()
    a.add_argument('--salida', type=pathlib.Path, default=AQUI.parents[1] / 'tests/fixtures')
    a.add_argument('--obj', type=pathlib.Path)
    o = a.parse_args()
    obj = o.obj or pathlib.Path(tempfile.mkdtemp())
    obj.mkdir(parents=True, exist_ok=True)
    o.salida.mkdir(parents=True, exist_ok=True)
    programa = compilar(obj)
    normal = disco(configurar(programa, 0), 'Prueba de PSP', 'PUCH00001')
    (o.salida / 'prueba-psp.iso').write_bytes(normal)
    (o.salida / 'prueba-psp.cso').write_bytes(cso(normal))
    (o.salida / 'prueba-psp-carga.iso').write_bytes(disco(configurar(programa, 1, 1500, 6), 'Prueba de carga de PSP', 'PUCH00002'))
    # Una escena en 3D como las de los juegos, para el dibujo (v0.120.0)
    escena = compilar(obj, '-DESCENA', '-Wno-unused-function', '-Wno-unused-variable', '-Wno-unreachable-code')
    (o.salida / 'prueba-psp-escena.iso').write_bytes(disco(configurar(escena, 0), 'Escena de prueba de PSP', 'PUCH00003'))
    # Una textura que el juego dibuja una sola vez, con la pantalla quieta (v0.122.0)
    una = compilar(obj, '-DUNA_VEZ', '-Wno-unused-function', '-Wno-unused-variable', '-Wno-unreachable-code')
    (o.salida / 'prueba-psp-una-vez.iso').write_bytes(disco(configurar(una, 0), 'Textura de una vez de PSP', 'PUCH00004'))
    subprocess.run(['chdman', 'createdvd', '-f', '-i', o.salida / 'prueba-psp.iso', '-o', o.salida / 'prueba-psp.chd'],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for f in sorted(o.salida.glob('prueba-psp*')):
        print(f.name, f.stat().st_size)


if __name__ == '__main__':
    main()
