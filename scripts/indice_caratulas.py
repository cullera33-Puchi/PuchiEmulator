#!/usr/bin/env python3
"""Genera el índice de carátulas (public/caratulas/<consola>.json).

Lista los nombres de las carátulas del archivo público de libretro (libretro-thumbnails, carpeta
Named_Boxarts) sin descargar las imágenes. La app busca en este índice dentro del iPhone y solo
descarga la imagen que elige el usuario. Requiere git y acceso a github.com.
"""
import json
import pathlib
import subprocess
import tempfile

REPOS = {
    'gb': 'Nintendo_-_Game_Boy',
    'gbc': 'Nintendo_-_Game_Boy_Color',
    'gba': 'Nintendo_-_Game_Boy_Advance',
    'nes': 'Nintendo_-_Nintendo_Entertainment_System',
    'snes': 'Nintendo_-_Super_Nintendo_Entertainment_System',
    'nds': 'Nintendo_-_Nintendo_DS',
    'n64': 'Nintendo_-_Nintendo_64',
    # GameCube
    'gc': 'Nintendo_-_GameCube',
    'psx': 'Sony_-_PlayStation',
    # PlayStation 2 (v0.59.0)
    'ps2': 'Sony_-_PlayStation_2',
    'sms': 'Sega_-_Master_System_-_Mark_III',
    'gg': 'Sega_-_Game_Gear',
    'md': 'Sega_-_Mega_Drive_-_Genesis',
    'saturn': 'Sega_-_Saturn',
    # Dreamcast (v0.87.0)
    'dc': 'Sega_-_Dreamcast',
    # PSP (v0.88.0)
    'psp': 'Sony_-_PlayStation_Portable',
    # PS Vita (v0.94.0)
    'vita': 'Sony_-_PlayStation_Vita',
    # Nintendo 3DS (v0.89.0)
    'n3ds': 'Nintendo_-_Nintendo_3DS',
    # Mega CD (v0.75.0)
    'mcd': 'Sega_-_Mega-CD_-_Sega_CD',
    # Las que se juegan en el ordenador (v0.222.0). De la Switch no hay
    'wii': 'Nintendo_-_Wii',
    'wiiu': 'Nintendo_-_Wii_U',
    'x360': 'Microsoft_-_Xbox_360',
    'ps3': 'Sony_-_PlayStation_3',
    # Neo Geo (v0.53.0): las de FinalBurn Neo, con los nombres de sus juegos, solo las de Neo Geo
    'neogeo': 'FBNeo_-_Arcade_Games',
}
SALIDA = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'caratulas'


def nombres(repo: str) -> list[str]:
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            ['git', 'clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout',
             f'https://github.com/libretro-thumbnails/{repo}.git', tmp],
            check=True,
        )
        salida = subprocess.run(
            ['git', '-C', tmp, 'ls-tree', '-r', '--name-only', 'HEAD', 'Named_Boxarts/'],
            check=True, capture_output=True, text=True,
        ).stdout
    lista = []
    for linea in salida.splitlines():
        nombre = linea.removeprefix('Named_Boxarts/')
        if nombre.endswith('.png'):
            lista.append(nombre[:-4])
    return sorted(set(lista))


def solo_neogeo(lista: list[str]) -> list[str]:
    """Las carátulas de los juegos de Neo Geo de FinalBurn Neo (gamelist.txt de la compilación con solo
    Neo Geo; ver scripts/indice_neogeo.py). libretro cambia en los nombres de fichero &*/:`<>?\\| por _."""
    import re
    gamelist = pathlib.Path(__file__).resolve().parent.parent / '.nucleos' / 'fbneo' / 'gamelist.txt'
    nombres_ng = set()
    for linea in gamelist.read_text(encoding='utf-8', errors='replace').splitlines():
        campos = [c.strip() for c in linea.strip('|').split('|')] if linea.startswith('| ') else []
        if len(campos) >= 7 and 'Neo Geo' in campos[6]:
            nombres_ng.add(re.sub(r'[&*/:`<>?\\|]', '_', campos[2]))
    return [n for n in lista if n in nombres_ng]


def main() -> None:
    import sys
    SALIDA.mkdir(parents=True, exist_ok=True)
    elegidos = sys.argv[1:] or list(REPOS)
    for sistema in elegidos:
        repo = REPOS[sistema]
        lista = nombres(repo)
        if sistema == 'neogeo':
            lista = solo_neogeo(lista)
        (SALIDA / f'{sistema}.json').write_text(json.dumps({'repo': repo, 'nombres': lista}, ensure_ascii=False, separators=(',', ':')))
        print(sistema, len(lista))


if __name__ == '__main__':
    main()
