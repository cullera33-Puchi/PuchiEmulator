#!/usr/bin/env bash
# Compila PuchiSincro para Windows y lo deja en public/windows, de donde se baja. Se puede hacer en Linux.
# Hace falta Go 1.24 y, para el icono, go-winres: go install github.com/tc-hib/go-winres@v0.3.3 (o GO_WINRES=ruta)
set -euo pipefail
cd "$(dirname "$0")"
export GOTOOLCHAIN=local
VERSION=$(node -p "require('../package.json').version")
gofmt -l . | { ! grep .; }
go vet .
GOOS=windows go vet .
go test .
"${GO_WINRES:-go-winres}" simply --arch amd64 --icon ../public/icono-512.png --manifest gui --product-name PuchiSincro \
  --file-description 'PuchiSincro' --original-filename PuchiSincro.exe --product-version "$VERSION" --file-version "$VERSION"
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -H windowsgui -X main.version=$VERSION" -o ../public/windows/PuchiSincro.exe .
rm -f rsrc_windows_*.syso
printf '{"version":"%s","sha256":"%s"}\n' "$VERSION" "$(sha256sum ../public/windows/PuchiSincro.exe | cut -d' ' -f1)" > ../public/windows/version.json
ls -l ../public/windows
