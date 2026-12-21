#!/usr/bin/env python3
"""Genera el índice de trucos (public/trucos/<consola>.json), v0.48.0.

Lista los nombres de los ficheros de trucos del archivo público de libretro (libretro-database,
carpeta cht, licencia CC BY-SA 4.0) sin descargarlos. La app busca el juego en este índice dentro
del iPhone y solo descarga el fichero que toca. Requiere git y acceso a github.com.
"""
import json
import re
import pathlib
import subprocess
import tempfile

CARPETAS = {
    'gb': 'Nintendo - Game Boy',
    'gbc': 'Nintendo - Game Boy Color',
    'gba': 'Nintendo - Game Boy Advance',
    'nes': 'Nintendo - Nintendo Entertainment System',
    'snes': 'Nintendo - Super Nintendo Entertainment System',
    'md': 'Sega - Mega Drive - Genesis',
    'sms': 'Sega - Master System - Mark III',
    'gg': 'Sega - Game Gear',
    # PlayStation (v0.51.0)
    'psx': 'Sony - PlayStation',
    # Con el motor de trucos de la app (v0.84.0)
    'n64': 'Nintendo - Nintendo 64',
    'saturn': 'Sega - Saturn',
    'mcd': 'Sega - Mega-CD - Sega CD',
}
SALIDA = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'trucos'


def main() -> None:
    import sys
    SALIDA.mkdir(parents=True, exist_ok=True)
    elegidos = sys.argv[1:] or [*CARPETAS, 'neogeo']
    if 'neogeo' in elegidos:
        neogeo()
        elegidos.remove('neogeo')
    if not elegidos:
        return
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            ['git', 'clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout',
             'https://github.com/libretro/libretro-database.git', tmp],
            check=True,
        )
        for sistema in elegidos:
            carpeta = CARPETAS[sistema]
            salida = subprocess.run(
                ['git', '-C', tmp, 'ls-tree', '--name-only', 'HEAD', f'cht/{carpeta}/'],
                check=True, capture_output=True, text=True,
            ).stdout
            nombres = sorted({pathlib.PurePosixPath(l).name[:-4] for l in salida.splitlines() if l.endswith('.cht')})
            indice = {'carpeta': carpeta, 'nombres': nombres}
            if sistema in ('psx', 'saturn'):
                indice['series'] = series_redump(tmp, carpeta, nombres, 9 if sistema == 'psx' else 0)
            (SALIDA / f'{sistema}.json').write_text(json.dumps(indice, ensure_ascii=False, separators=(',', ':')))
            print(sistema, len(nombres), len(indice.get('series', {})))


DISCO = re.compile(r'\s*\(Disc \d+(?: of \d+)?\)', re.I)
REGION = re.compile(r'\s*\((?:USA|Europe|Japan|Spain|France|Germany|Italy|Asia|Australia|Canada|Korea|Netherlands|Sweden|Brazil|UK|World)[^)]*\)')
APARATO = re.compile(r'\s*\((?:GameShark|Game Buster|Xploder|Action Replay|Pro Action Replay|Code Breaker|Caetla|Equalizer)\)$', re.I)


def base(nombre: str) -> str:
    """El nombre sin el disco ni el aparato de trucos: «Final Fantasy IX (Europe)»"""
    return DISCO.sub('', APARATO.sub('', nombre)).strip()


def titulo(nombre: str) -> str:
    """Sin región: «Final Fantasy IX»"""
    return REGION.sub('', base(nombre)).strip().lower()


def neogeo() -> None:
    """
    Los romsets de Neo Geo (src/lib/neogeoJuegos.json) que tienen fichero de trucos en el archivo público de
    FinalBurn Neo (finalburnneo/FBNeo-cheats), solo los nombres (v0.84.0)
    """
    romsets = json.loads((SALIDA.parent.parent / 'src' / 'lib' / 'neogeoJuegos.json').read_text())
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(['git', 'clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout',
                        'https://github.com/finalburnneo/FBNeo-cheats.git', tmp], check=True)
        salida = subprocess.run(['git', '-C', tmp, 'ls-tree', '--name-only', 'HEAD', 'cheats/'], check=True, capture_output=True, text=True).stdout
    hay = {pathlib.PurePosixPath(l).stem for l in salida.splitlines() if l.endswith('.ini')}
    nombres = sorted(r for r in romsets if r in hay)
    (SALIDA / 'neogeo.json').write_text(json.dumps({'carpeta': 'FBNeo-cheats', 'nombres': nombres}, ensure_ascii=False, separators=(',', ':')))
    print('neogeo', len(nombres))


def series_redump(tmp: str, carpeta: str, nombres: list, largo: int) -> dict:
    """
    Código del disco (el que dice el núcleo al cargarlo, «SLES02965») con el nombre del juego sin el
    disco, de la base de datos de Redump que trae libretro-database (v0.51.0). Solo los juegos que
    tienen trucos en alguna región: así la app sabe la versión exacta y elige sus trucos.
    `largo`: en PlayStation, nueve; en Saturn (v0.84.0), el código entero.
    """
    fichero = f'metadat/redump/{carpeta}.dat'
    subprocess.run(['git', '-C', tmp, 'checkout', '-q', 'HEAD', '--', fichero], check=True)
    dat = (pathlib.Path(tmp) / fichero).read_text(encoding='utf-8', errors='replace')
    con_trucos = {titulo(n) for n in nombres}
    series = {}
    for bloque in dat.split('\ngame (')[1:]:
        m = re.search(r'\bname "([^"]+)"', bloque)
        if not m:
            continue
        nombre = m.group(1)
        if titulo(nombre) not in con_trucos:
            continue
        for s in re.findall(r'\bserial "([^"]+)"', bloque):
            # Como lo escribe el núcleo: letras y números, nueve como mucho («SLES-02965-0» queda «SLES02965»)
            clave = re.sub(r'[^A-Z0-9]', '', s.upper())
            clave = clave[:largo] if largo else clave
            if len(clave) >= (8 if largo else 5):
                series.setdefault(clave, base(nombre))
    return series


if __name__ == '__main__':
    main()
