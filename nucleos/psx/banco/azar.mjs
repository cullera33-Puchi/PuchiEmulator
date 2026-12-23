/*
 * Banco de pruebas del traductor de PlayStation (nucleos/psx): programas al azar que hacen el intérprete y el
 * traductor desde el mismo punto (Azar.inc). Registros, GTE, memoria y ciclos tienen que quedar iguales, también en la
 * BIOS y cuando el código cambia entre una pasada y la siguiente.
 *
 *   PUCHI_PSX_DIAG=1 SALIDA=/tmp/psx-diag nucleos/compilar.sh psx
 *   node nucleos/psx/banco/azar.mjs /tmp/psx-diag [semilla] [programas] [pasadas]
 *
 * Carga el disco de prueba propio solo para que el núcleo arranque.
 */
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

globalThis.self ??= globalThis
globalThis.WorkerGlobalScope ??= class {}
globalThis.location ??= { href: 'http://x/' }
const [carpeta, semilla = '1', programas = '3000', pasadas = '4'] = process.argv.slice(2)
if (!carpeta) throw new Error('Falta la carpeta del núcleo compilado con PUCHI_PSX_DIAG=1')
const discos = resolve(import.meta.dirname, '../../../tests/fixtures')
const copia = join(mkdtempSync(join(tmpdir(), 'psx-azar-')), 'psx.mjs')
copyFileSync(join(carpeta, 'psx.js'), copia)
const { default: crear } = await import(pathToFileURL(copia).href)
const m = await crear({ wasmBinary: readFileSync(join(carpeta, 'psx.wasm')), print: console.log, printErr: () => {} })
if (!m._puchi_azar_psx) throw new Error('El núcleo no lleva el banco de pruebas: compílalo con PUCHI_PSX_DIAG=1')
m._pf_iniciar()
m.FS.mkdirTree('/sistema')
m.FS.mkdirTree('/disco')
for (const f of ['prueba-psx.bin', 'prueba-psx.cue']) m.FS.writeFile(`/disco/${f}`, readFileSync(join(discos, f)))
if (m._pf_cargar_ruta(m.stringToNewUTF8('/disco/prueba-psx.cue')) !== 1) throw new Error('No carga el disco de prueba')
for (let i = 0; i < 3; i++) m._pf_fotograma()
let mal = 0
const hasta = +semilla + +programas
let k = +semilla
for (; k < hasta && !mal; k += 200) mal = m._puchi_azar_psx(k, Math.min(200, hasta - k), +pasadas)
console.log(mal ? `MAL desde la semilla ${k - 200}` : `BIEN: ${programas} programas, ${m._puchi_medida(0)} regiones, ${m._puchi_medida(3)} sin traducir`)
process.exit(mal ? 1 : 0)
