#!/usr/bin/env bash
# Prepara la página de prueba de GameCube (public/pruebas/gc, v0.80.0): los programas de prueba
# propios (generar.py y escala.py, con binutils de PowerPC), sus resultados esperados (calculados con
# el intérprete de referencia) y una copia del traductor y del intérprete en public/pruebas/gc/motor.
# Uso: bash scripts/gc_prueba/pagina.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
RAIZ=$PWD
AQUI=scripts/gc_prueba
DEST=public/pruebas/gc
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$DEST/programas" "$DEST/motor"
python3 "$AQUI/generar.py" --salida "$TMP" >/dev/null
python3 "$AQUI/escala.py" 10000 3 "$TMP" >/dev/null
python3 "$AQUI/escala.py" 40000 3 "$TMP" >/dev/null
cp "$TMP"/*.dol "$DEST/programas/"

for f in wasm.js ppc.js generador.js analisis.js traductor.js ayudas_wasm.js entorno.js; do
  cp "$AQUI/traductor/$f" "$DEST/motor/$f"
done
cp "$AQUI/referencia/interprete.cjs" "$DEST/motor/interprete.js"

# Resultados esperados: los del intérprete de referencia
node -e '
const { Gekko, cargarDol } = require(process.argv[1]);
const fs = require("fs"), path = require("path");
const dir = process.argv[2], salida = {};
const correr = (f) => { const cpu = new Gekko(); const i = cargarDol(new Uint8Array(fs.readFileSync(path.join(dir, f))), cpu.ram);
  cpu.pc = i.entrada | 0; if (cpu.ejecutar(2e10) !== "fin") throw new Error(f); const r = cpu.resultados();
  return { instr: cpu.instrucciones, vueltas: r.vueltas, sumas: r.sumas }; };
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".dol") && !f.includes("_corto")).sort()) {
  const n = f.replace(".dol", ""); salida[n] = correr(f);
  if (fs.existsSync(path.join(dir, n + "_corto.dol"))) salida[n].corto = correr(n + "_corto.dol");
}
fs.writeFileSync(path.join(dir, "esperado.json"), JSON.stringify(salida, null, 1) + "\n");
' "$RAIZ/$AQUI/referencia/interprete.cjs" "$DEST/programas"
ls -la "$DEST/programas" "$DEST/motor"
