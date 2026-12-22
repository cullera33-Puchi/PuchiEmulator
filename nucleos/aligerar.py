#!/usr/bin/env python3
"""Quita de un núcleo compilado lo que la app no usa: nombres de funciones largos y funciones de C++ a la vista.

Con --profiling-funcs, cada función lleva su nombre entero con los tipos de sus parámetros, y en los núcleos de C++ con
muchas plantillas ocupan más que el propio código. La app solo los usa para decir dónde ha fallado un núcleo
(`funcionesDelFallo`, 60 letras como mucho): aquí queda el nombre sin los parámetros.

Además, Boost deja a la vista del JavaScript miles de funciones suyas (`BOOST_DLLEXPORT`), que nadie llama desde allí: se
quitan de la lista de exportadas y del JavaScript. El código no se toca.

Uso: nucleos/aligerar.py <núcleo.js>   (con el .wasm al lado)
"""
import re
import sys


def leb(b: bytes, i: int) -> tuple[int, int]:
    n = d = 0
    while True:
        n |= (b[i] & 0x7F) << d
        d += 7
        i += 1
        if not b[i - 1] & 0x80:
            return n, i


def a_leb(n: int) -> bytes:
    r = bytearray()
    while True:
        r.append((n & 0x7F) | (0x80 if n > 0x7F else 0))
        n >>= 7
        if not n:
            return bytes(r)


def corto(nombre: str, letras: int) -> str:
    # Sin los parámetros: hasta el primer paréntesis que no sea el de «(anonymous namespace)» u «operator()»
    limpio = nombre.replace('(anonymous namespace)::', '').replace('operator()', 'operator')
    return limpio.split('(')[0][:letras] or nombre[:letras]


def main() -> None:
    js = sys.argv[1]
    ruta = js.removesuffix('.js') + '.wasm'
    letras = 60
    s = open(js, encoding='utf-8').read()
    t = re.sub(r'Module\["(__Z\w+)"\]=\1=wasmExports\["_Z\w+"\];', '', s)
    t = re.sub(r',__Z\w+(?=[,;])', '', t)
    assert '__Z' not in t, 'quedan nombres de C++ en el JavaScript'
    open(js, 'w', encoding='utf-8').write(t)
    b = open(ruta, 'rb').read()
    assert b[:4] == b'\0asm', 'no es un módulo de WebAssembly'
    salida = bytearray(b[:8])
    i = 8
    while i < len(b):
        tipo = b[i]
        tam, c = leb(b, i + 1)
        fin = c + tam
        cuerpo = b[c:fin]
        if tipo == 0:
            n, d = leb(cuerpo, 0)
            if cuerpo[d:d + n] == b'name':
                nuevo = bytearray(cuerpo[:d + n])
                j = d + n
                while j < len(cuerpo):
                    sub = cuerpo[j]
                    ts, k = leb(cuerpo, j + 1)
                    if sub == 1:
                        cuantos, k2 = leb(cuerpo, k)
                        lista = bytearray(a_leb(cuantos))
                        for _ in range(cuantos):
                            indice, k2 = leb(cuerpo, k2)
                            largo, k2 = leb(cuerpo, k2)
                            t = corto(cuerpo[k2:k2 + largo].decode('utf-8', 'replace'), letras).encode()
                            k2 += largo
                            lista += a_leb(indice) + a_leb(len(t)) + t
                        nuevo += bytes([1]) + a_leb(len(lista)) + lista
                    elif sub == 0:
                        nuevo += cuerpo[j:k + ts]
                    j = k + ts
                cuerpo = bytes(nuevo)
        if tipo == 7:
            cuantas, j = leb(cuerpo, 0)
            quedan = []
            for _ in range(cuantas):
                desde = j
                n, j = leb(cuerpo, j)
                nombre = cuerpo[j:j + n]
                _, j = leb(cuerpo, j + n + 1)
                if not nombre.startswith(b'_Z'):
                    quedan.append(cuerpo[desde:j])
            cuerpo = a_leb(len(quedan)) + b''.join(quedan)
        salida += bytes([tipo]) + a_leb(len(cuerpo)) + cuerpo
        i = fin
    open(ruta, 'wb').write(salida)
    print(f'aligerado: de {(len(b) + len(s)) / 1e6:.1f} a {(len(salida) + len(t)) / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
