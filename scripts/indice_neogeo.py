#!/usr/bin/env python3
"""Lista de juegos de Neo Geo de FinalBurn Neo (v0.53.0): src/lib/neogeoJuegos.json.

Sale de gamelist.txt, que FinalBurn Neo genera al compilar solo con Neo Geo (nucleos/compilar.sh
fbneo, en .nucleos/fbneo/gamelist.txt). Para cada romset (el nombre del ZIP), su nombre completo y, si
es una versión de otro, el romset del original, que el núcleo necesita también.
"""
import json
import pathlib
import re
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
ENTRADA = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / '.nucleos' / 'fbneo' / 'gamelist.txt'
SALIDA = RAIZ / 'src' / 'lib' / 'neogeoJuegos.json'


def main() -> None:
    juegos: dict[str, list[str]] = {}
    for linea in ENTRADA.read_text(encoding='utf-8', errors='replace').splitlines():
        if not linea.startswith('| '):
            continue
        campos = [c.strip() for c in linea.strip('|').split('|')]
        if len(campos) < 7 or campos[0] in ('name', 'neogeo'):
            continue
        nombre, estado, completo, padre, _anio, _empresa, hardware = campos[:7]
        if 'Neo Geo' not in hardware or estado in ('X', 'D'):
            continue
        # Sin los códigos de catálogo del final («(NGM-2530)»)
        completo = re.sub(r'\s*\((?:NGM|NGH)[^)]*\)', '', completo).strip()
        juegos[nombre] = [completo, padre] if padre else [completo]
    SALIDA.write_text(json.dumps(dict(sorted(juegos.items())), ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(juegos)} juegos en {SALIDA}')


if __name__ == '__main__':
    main()
