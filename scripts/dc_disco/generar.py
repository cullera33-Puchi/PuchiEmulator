#!/usr/bin/env python3
"""Disco de prueba propio de Dreamcast (v0.87.0): compila el programa de esta carpeta y lo mete en un
GD-ROM (GDI con tres pistas, y CHD con chdman). Sin nada de Sega: el IP.BIN
solo lleva la cabecera con los nombres y nuestro salto al programa, así que arranca con la BIOS imitada
de Flycast y no con la real.

    apt-get install -y gcc-sh4-linux-gnu mame-tools
    python3 scripts/dc_disco/generar.py            # escribe en tests/fixtures
"""
import argparse
import pathlib
import struct
import subprocess
import tempfile

AQUI = pathlib.Path(__file__).resolve().parent
OPCIONES = ['-m4', '-ml', '-O2', '-ffreestanding', '-fno-pic', '-fno-stack-protector', '-fno-builtin', '-nostdlib', '-static',
            '-Wall', '-Wno-parentheses', '-Wl,-T,' + str(AQUI / 'enlazar.ld'), '-Wl,--build-id=none', '-Wl,-z,noexecstack',
            '-Wl,--no-warn-rwx-segments']


def compilar(obj: pathlib.Path) -> bytes:
    elf, plano = obj / 'prueba.elf', obj / '1ST_READ.BIN'
    subprocess.run(['sh4-linux-gnu-gcc', *OPCIONES, '-o', elf, AQUI / 'crt0.S', AQUI / 'prueba.c', '-lgcc'], check=True)
    subprocess.run(['sh4-linux-gnu-objcopy', '-O', 'binary', elf, plano], check=True)
    return plano.read_bytes()


def configurar(programa: bytes, modo: int, triangulos: int = 0, vueltas: int = 0) -> bytes:
    i = programa.index(b'PCFG')
    return programa[:i + 4] + struct.pack('<III', modo, triangulos, vueltas) + programa[i + 16:]


def ip_bin(titulo: str, region: str = 'JUE     ', discos: str = '1/1', tipo: str = 'GD-ROM') -> bytes:
    """Zona de arranque de 32 KB: la cabecera (sin los textos de la licencia ni el código de Sega) y, en
    0x300, el salto a nuestro programa."""
    ip = bytearray(16 * 2048)
    for desde, tam, texto in ((0x00, 16, 'SEGA SEGAKATANA'), (0x10, 16, 'PUCHIEMULATOR'), (0x20, 16, f'0000 {tipo}{discos}'),
                              (0x30, 8, region), (0x38, 8, '0799A10'), (0x40, 10, 'T00000N'), (0x4A, 6, 'V1.000'), (0x50, 16, '20261222'),
                              (0x60, 16, '1ST_READ.BIN'), (0x70, 16, 'PUCHIEMULATOR'), (0x80, 128, titulo)):
        ip[desde:desde + tam] = texto.encode('ascii').ljust(tam)[:tam]
    # mov.l 1f, r0; jmp @r0; nop; nop; 1: .long 0x8C010000
    ip[0x300:0x30C] = struct.pack('<HHHHI', 0xD001, 0x402B, 0x0009, 0x0009, 0x8C010000)
    return bytes(ip)


def ambos(v: int, n: int) -> bytes:
    f = {2: 'H', 4: 'I'}[n]
    return struct.pack('<' + f, v) + struct.pack('>' + f, v)


def registro(nombre: bytes, lba: int, tam: int, carpeta: bool) -> bytes:
    r = bytearray(33) + nombre + (b'' if len(nombre) % 2 else b'\0')
    r[0] = len(r)
    r[2:10] = ambos(lba, 4)
    r[10:18] = ambos(tam, 4)
    r[18:25] = bytes([126, 12, 22, 0, 0, 0, 0])
    r[25] = 2 if carpeta else 0
    r[28:32] = ambos(1, 2)
    r[32] = len(nombre)
    return bytes(r)


def iso(programa: bytes, ip: bytes, base: int, sectores: int = 0) -> bytes:
    """ISO 9660 mínimo que empieza en el sector `base` del disco: arranque, volumen, raíz y programa."""
    raiz, fichero = base + 18, base + 19
    n = (len(programa) + 2047) // 2048
    total = 19 + n
    pvd = bytearray(2048)
    pvd[0:7] = b'\x01CD001\x01'
    pvd[8:40] = b'SEGAKATANA'.ljust(32)
    pvd[40:72] = b'PRUEBA'.ljust(32)
    pvd[80:88] = ambos(total, 4)
    pvd[120:124] = pvd[124:128] = ambos(1, 2)
    pvd[128:132] = ambos(2048, 2)
    pvd[156:190] = registro(b'\0', raiz, 2048, True)
    pvd[881] = 1
    fin = bytearray(2048)
    fin[0:7] = b'\xffCD001\x01'
    carpeta = registro(b'\0', raiz, 2048, True) + registro(b'\1', raiz, 2048, True) + registro(b'1ST_READ.BIN;1', fichero, len(programa), False)
    datos = ip + pvd + fin + carpeta.ljust(2048, b'\0') + programa.ljust(n * 2048, b'\0')
    return datos.ljust(sectores * 2048, b'\0')


def bcd(n: int) -> int:
    return n // 10 * 16 + n % 10


def en_bruto(datos: bytes, lba: int) -> bytes:
    """Sectores de 2352 bytes en modo 1, sin los códigos de corrección, que el emulador no comprueba."""
    salida = bytearray()
    for i in range(len(datos) // 2048):
        m, resto = divmod(lba + i + 150, 75 * 60)
        s, f = divmod(resto, 75)
        salida += b'\0' + b'\xff' * 10 + b'\0' + bytes([bcd(m), bcd(s), bcd(f), 1]) + datos[i * 2048:(i + 1) * 2048] + bytes(288)
    return bytes(salida)


def escribir_gdi(destino: pathlib.Path, nombre: str, programa: bytes, titulo: str) -> None:
    """GD-ROM de tres pistas: datos de baja densidad, música en silencio y, en el sector 45.000, el juego."""
    pistas = [(0, 4, bytes(4 * 2352)), (600, 0, bytes(4 * 2352)), (45000, 4, en_bruto(iso(programa, ip_bin(titulo), 45000), 45000))]
    lineas = [str(len(pistas))]
    for i, (lba, control, datos) in enumerate(pistas, 1):
        fichero = f'{nombre}-{i:02d}.{"raw" if control == 0 else "bin"}'
        (destino / fichero).write_bytes(datos)
        lineas.append(f'{i} {lba} {control} 2352 {fichero} 0')
    (destino / f'{nombre}.gdi').write_text('\r\n'.join(lineas) + '\r\n')


def main() -> None:
    a = argparse.ArgumentParser()
    a.add_argument('--salida', type=pathlib.Path, default=AQUI.parents[1] / 'tests/fixtures')
    a.add_argument('--obj', type=pathlib.Path)
    o = a.parse_args()
    obj = o.obj or pathlib.Path(tempfile.mkdtemp())
    obj.mkdir(parents=True, exist_ok=True)
    o.salida.mkdir(parents=True, exist_ok=True)
    programa = compilar(obj)
    escribir_gdi(o.salida, 'prueba-dc', configurar(programa, 0), 'PRUEBA PUCHIEMULATOR')
    escribir_gdi(o.salida, 'prueba-dc-carga', configurar(programa, 1, 1500, 6), 'PRUEBA CARGA PUCHIEMULATOR')
    for nombre in ('prueba-dc',):
        chd = o.salida / f'{nombre}.chd'
        subprocess.run(['chdman', 'createcd', '-f', '-i', o.salida / f'{nombre}.gdi', '-o', chd], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for f in sorted(o.salida.glob('prueba-dc*')):
        print(f.name, f.stat().st_size)


if __name__ == '__main__':
    main()
