#!/usr/bin/env bash
# Compila PuchiEmulator para Windows, con la app dentro, y lo deja en la carpeta que se diga (dist/windows). Se puede hacer en Linux.
# Hace falta Go 1.24 y, para el icono, go-winres: go install github.com/tc-hib/go-winres@v0.3.3 (o GO_WINRES=ruta)
set -euo pipefail
cd "$(dirname "$0")"
SALIDA=$(mkdir -p "${1:-../dist/windows}" && cd "${1:-../dist/windows}" && pwd)
export GOTOOLCHAIN=local
VERSION=$(node -p "require('../package.json').version")
(cd .. && npm run build:ordenador > /dev/null)
bash sdl.sh
gofmt -l . | { ! grep .; }
go vet .
GOOS=windows go vet -tags app .
go test .
"${GO_WINRES:-go-winres}" simply --arch amd64 --icon ../public/icono-512.png --manifest gui --product-name PuchiEmulator \
  --file-description 'PuchiEmulator' --original-filename PuchiEmulator.exe --product-version "$VERSION" --file-version "$VERSION"
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -tags app -trimpath -ldflags "-s -w -H windowsgui -X main.version=$VERSION" -o "$SALIDA/PuchiEmulator.exe" .
rm -f rsrc_windows_*.syso
printf '{"version":"%s","sha256":"%s"}\n' "$VERSION" "$(sha256sum "$SALIDA/PuchiEmulator.exe" | cut -d' ' -f1)" > "$SALIDA/version.json"
ls -l "$SALIDA"
