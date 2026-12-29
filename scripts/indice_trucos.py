#!/usr/bin/env python3
"""Genera el índice de trucos (public/trucos/<consola>.json), v0.48.0.

Lista los nombres de los ficheros de trucos del archivo público de libretro (libretro-database,
carpeta cht, licencia CC BY-SA 4.0) sin descargarlos. La app busca el juego en este índice dentro
del iPhone y solo descarga el fichero que toca. Requiere git y acceso a github.com.
"""
import json
import os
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
    # Con el motor de trucos con programa (v0.181.0)
    'psp': 'Sony - PlayStation Portable',
    'dc': 'Sega - Dreamcast',
}
SALIDA = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'trucos'


def main() -> None:
    import sys
    SALIDA.mkdir(parents=True, exist_ok=True)
    elegidos = sys.argv[1:] or [*CARPETAS, 'neogeo', 'ps2', 'gc']
    for sistema, propio in {'neogeo': neogeo, 'ps2': ps2, 'gc': gamecube}.items():
        if sistema in elegidos:
            propio()
            elegidos.remove(sistema)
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
                ['git', '-C', tmp, '-c', 'core.quotePath=false', 'ls-tree', '--name-only', 'HEAD', f'cht/{carpeta}/'],
                check=True, capture_output=True, text=True,
            ).stdout
            nombres = sorted({pathlib.PurePosixPath(l).name[:-4] for l in salida.splitlines() if l.endswith('.cht')})
            indice = {'carpeta': carpeta, 'nombres': nombres}
            if sistema in ('psx', 'saturn', 'dc'):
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


def limpio(nombre: str) -> str:
    """Para comparar títulos de archivos distintos: sin región, signos ni artículos, y con las palabras en orden"""
    n = re.sub(r'\([^)]*\)|\[[^\]]*\]', ' ', nombre.lower().replace("'", ''))
    return ' '.join(sorted(p for p in re.sub(r'[^a-z0-9]+', ' ', n).split() if p not in ('the', 'a', 'an', 'and', 'of')))


def clona(tmp: str, repo: str) -> str:
    destino = f'{tmp}/{repo.split("/")[1]}'
    subprocess.run(['git', 'clone', '-q', '-c', 'gc.auto=0', '--depth', '1', '--filter=blob:none', '--no-checkout', f'https://github.com/{repo}.git', destino], check=True)
    return destino


def ps2() -> None:
    """
    PlayStation 2 (v0.181.0). Dos archivos públicos: la colección de ficheros .pnach de xs1l3n7x, uno por versión del juego (con el
    código del disco o la suma de su ejecutable en el nombre), y la base de datos de CheatDevicePS2 (GPLv3), por título y casi todo
    de discos americanos. Aquí solo van los nombres; las series, de Redump, dicen qué juego y qué versión es cada disco.
    """
    with tempfile.TemporaryDirectory() as tmp:
        col = clona(tmp, 'xs1l3n7x/pcsx2_cheats_collection')
        subprocess.run(['git', '-C', col, 'checkout', '-q', 'HEAD', '--', 'cheats'], check=True)
        base_ = clona(tmp, 'root670/CheatDevicePS2')
        subprocess.run(['git', '-C', base_, 'checkout', '-q', 'HEAD', '--', 'CheatDatabase.txt'], check=True)
        ldb = clona(tmp, 'libretro/libretro-database')
        dat = 'metadat/redump/Sony - PlayStation 2.dat'
        subprocess.run(['git', '-C', ldb, 'checkout', '-q', 'HEAD', '--', dat], check=True)
        redump = []
        for bloque in (pathlib.Path(ldb) / dat).read_text(encoding='utf-8', errors='replace').split('\ngame (')[1:]:
            m, n = re.search(r'\bname "([^"]+)"', bloque), re.search(r'\bserial "([A-Z]{4}-\d{5})', bloque)
            if m and n:
                redump.append((m.group(1), n.group(1)))
        regiones = {'SLUS': 'USA', 'SCUS': 'USA', 'SLES': 'Europe', 'SCES': 'Europe', 'SLPM': 'Japan', 'SLPS': 'Japan', 'SCPS': 'Japan', 'SLKA': 'Korea'}
        lista = []
        for f in sorted((pathlib.Path(col) / 'cheats').glob('*.pnach')):
            m = re.search(r'^gametitle\s*=\s*(.+?)\s*(?:\[.*)?$', f.read_text(encoding='utf-8', errors='replace'), re.M)
            region = regiones.get(f.stem[:4]) if '_' in f.stem else None
            lista.append((f'{(m.group(1) if m else f.stem).strip()}{f" ({region})" if region else ""}', f'c/{f.stem}'))
        ya = {limpio(n) for n, _ in lista if n.endswith('(USA)')}
        for t in re.findall(r'^"(.+)"\s*$', (pathlib.Path(base_) / 'CheatDatabase.txt').read_text(encoding='latin-1'), re.M):
            if limpio(t) not in ya:
                lista.append((f'{t} (USA)', f'b/{t}'))
    con = {limpio(n) for n, _ in lista}
    series = {s.replace('-', ''): base(n) for n, s in redump if limpio(n) in con}
    escribe('ps2', {'carpeta': 'ps2', 'nombres': [n for n, _ in lista], 'ficheros': [f for _, f in lista], 'series': series})


def gamecube() -> None:
    """
    GameCube (v0.181.0): los ajustes por juego de Dolphin (GPLv2) que traen trucos, por el código del disco: «GFZE01» y, para todas
    las regiones, «GFZ».
    """
    with tempfile.TemporaryDirectory() as tmp:
        # Con DOLPHIN, una copia de su código que ya esté bajada: pedir a GitHub los 1.900 ficheros sueltos tarda mucho
        d = os.environ.get('DOLPHIN')
        if not d:
            d = clona(tmp, 'dolphin-emu/dolphin')
            subprocess.run(['git', '-C', d, 'checkout', '-q', 'HEAD', '--', 'Data/Sys/GameSettings'], check=True)
        lista = []
        for f in sorted((pathlib.Path(d) / 'Data/Sys/GameSettings').glob('[GD]*.ini')):
            texto = f.read_text(encoding='utf-8', errors='replace')
            if not re.search(r'^\[(?:ActionReplay|Gecko)\][^\[]*?^\+?\$', texto, re.M | re.S):
                continue
            m = re.search(r'^#\s*(.+)$', texto, re.M)
            # «# GFZE01 - F-Zero GX»; los de tres letras nombran varios códigos
            titulo_ = re.sub(r'^[A-Z0-9, ]+ - ', '', m.group(1)).strip() if m else f.stem
            region = {'E': 'USA', 'P': 'Europe', 'J': 'Japan', 'D': 'Germany', 'F': 'France', 'S': 'Spain', 'I': 'Italy', 'U': 'Australia', 'K': 'Korea'}.get(f.stem[3:4])
            rev = re.search(r'r(\d)$', f.stem)
            lista.append((f'{titulo_}{f" ({region})" if region else ""}{f" (Rev {rev.group(1)})" if rev else ""}', f.stem))
    escribe('gc', {'carpeta': 'gc', 'nombres': [n for n, _ in lista], 'ficheros': [f for _, f in lista]})


def escribe(sistema: str, indice: dict) -> None:
    (SALIDA / f'{sistema}.json').write_text(json.dumps(indice, ensure_ascii=False, separators=(',', ':')))
    print(sistema, len(indice['nombres']), len(indice.get('series', {})))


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
