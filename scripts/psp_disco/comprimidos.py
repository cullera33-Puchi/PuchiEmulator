#!/usr/bin/env python3
"""El pack de texturas de prueba en .rar y .7z (v0.100.0), a partir de prueba-psp-texturas.zip.

    python3 scripts/psp_disco/comprimidos.py    # necesita 7z (p7zip); escribe tests/fixtures/prueba-psp-texturas.*

El .rar lo escribe este programa: formato RAR5, sin comprimir (método 0), entero y en dos partes. Con contenido
comprimido se probó aparte, con ficheros de otros proyectos libres.
"""
import pathlib
import shutil
import struct
import subprocess
import tempfile
import zipfile
import zlib

FIXTURES = pathlib.Path(__file__).resolve().parents[2] / 'tests/fixtures'
NOMBRE = 'prueba-psp-texturas'
FIRMA = b'Rar!\x1a\x07\x01\x00'
CON_DATOS, SIGUE_DE_ANTES, SIGUE_DESPUES = 2, 8, 16


def vint(n: int) -> bytes:
    s = b''
    while n > 0x7F:
        s += bytes([n & 0x7F | 0x80])
        n >>= 7
    return s + bytes([n])


def bloque(tipo: int, marcas: int, cuerpo: bytes, datos: bytes | None = None) -> bytes:
    c = vint(tipo) + vint(marcas | (CON_DATOS if datos is not None else 0)) + (vint(len(datos)) if datos is not None else b'') + cuerpo
    c = vint(len(c)) + c
    return struct.pack('<I', zlib.crc32(c)) + c + (datos or b'')


def fichero(nombre: str, todo: bytes, datos: bytes, marcas: int = 0) -> bytes:
    n = nombre.encode()
    # Con el CRC-32; sin comprimir, diccionario de 128 KB; de Unix
    crc = zlib.crc32(todo if not marcas & SIGUE_DESPUES else datos)
    return bloque(2, marcas, vint(4) + vint(len(todo)) + vint(0o100644) + struct.pack('<I', crc) + vint(0) + vint(1) + vint(len(n)) + n, datos)


def principal(volumen: int | None = None) -> bytes:
    # Marcas del comprimido: 1, es una parte; 2, con su número (la primera no lo lleva)
    marcas = 0 if volumen is None else 1 | (2 if volumen else 0)
    return bloque(1, 0, vint(marcas) + (vint(volumen) if volumen else b''))


def main() -> None:
    with zipfile.ZipFile(FIXTURES / f'{NOMBRE}.zip') as z:
        ficheros = [(i.filename, z.read(i)) for i in z.infolist()]
    (FIXTURES / f'{NOMBRE}.rar').write_bytes(FIRMA + principal() + b''.join(fichero(n, d, d) for n, d in ficheros) + bloque(5, 0, vint(0)))
    # En dos partes: el último fichero, partido por la mitad
    *antes, (n, d) = ficheros
    m = len(d) // 2
    (FIXTURES / f'{NOMBRE}.part1.rar').write_bytes(
        FIRMA + principal(0) + b''.join(fichero(a, b, b) for a, b in antes) + fichero(n, d, d[:m], SIGUE_DESPUES) + bloque(5, 0, vint(1)))
    (FIXTURES / f'{NOMBRE}.part2.rar').write_bytes(FIRMA + principal(1) + fichero(n, d, d[m:], SIGUE_DE_ANTES) + bloque(5, 0, vint(0)))
    with tempfile.TemporaryDirectory() as t:
        for nombre, datos in ficheros:
            p = pathlib.Path(t) / nombre
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(datos)
        for extra, salida in (([], f'{NOMBRE}.7z'), (['-psecreto'], f'{NOMBRE}-clave.7z')):
            (FIXTURES / salida).unlink(missing_ok=True)
            subprocess.run([shutil.which('7z') or '7za', 'a', '-bd', '-mtm=off', *extra, FIXTURES / salida, 'Pack de prueba'], cwd=t, check=True, stdout=subprocess.DEVNULL)


if __name__ == '__main__':
    main()
