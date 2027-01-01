#!/usr/bin/env bash
# SDL, la biblioteca de mandos (zlib): la oficial, fijada por su suma
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p app
SDL=3.4.22; SUMA=274a51d063f1e66dc4a529af80e52e5f9de382be3f045b84f0560d76b277f417
if [ ! -f "sdl/SDL3-$SDL.zip" ]; then mkdir -p sdl; curl -sfL -o "sdl/SDL3-$SDL.zip" "https://github.com/libsdl-org/SDL/releases/download/release-$SDL/SDL3-$SDL-win32-x64.zip"; fi
echo "$SUMA  sdl/SDL3-$SDL.zip" | sha256sum -c --quiet
PY=$(command -v python3 || command -v python)
"$PY" -c "import sys,zipfile; open('app/SDL3.dll','wb').write(zipfile.ZipFile(sys.argv[1]).read('SDL3.dll'))" "sdl/SDL3-$SDL.zip"
