#!/usr/bin/env bash
# Junta el traductor de PowerPC a WebAssembly (scripts/gc_prueba/traductor) en un módulo para el hilo
# del motor de la app: public/nucleos/traductor-gc.js. La GameCube lo carga con Dolphin y le da el
# código del juego traducido como procesador (nucleos/gc/main.cpp, Puchi::Traducido).
# Uso: bash scripts/gc_prueba/empaquetar_traductor.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
SALIDA=public/nucleos/traductor-gc.js
{
  echo "// Traductor de PowerPC a WebAssembly de PuchiEmulator (GPLv3), empaquetado como módulo."
  echo "// Lo genera scripts/gc_prueba/empaquetar_traductor.sh desde scripts/gc_prueba/traductor: no editar."
  for f in wasm.js ppc.js generador.js analisis.js traductor.js ayudas_wasm.js entorno.js; do
    cat "scripts/gc_prueba/traductor/$f"
    echo
  done
  echo "export default globalThis.GC;"
} > "$SALIDA"
ls -la "$SALIDA"
