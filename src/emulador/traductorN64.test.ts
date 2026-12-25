import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

// El traductor del procesador de la Nintendo 64 (v0.143.0, nucleos/n64/Traductor.cpp) frente al intérprete, campo a campo:
// el estado entero de la consola (registros y RAM) tiene que ser el mismo. Los programas son propios, al azar
// (nucleos/n64/banco/azar.py): cuentas de 32 y de 64 bits, decimales, saltos, llamadas y accesos de todos los tamaños; el
// segundo, en memoria virtual con páginas de 4 KB que se ponen y se quitan
const raiz = fileURLToPath(new URL('../..', import.meta.url))
const corre = promisify(execFile)
const compara = async (rom: string, env: Record<string, string>, campos: string) =>
  (await corre(process.execPath, ['nucleos/n64/banco/estados.mjs', `tests/fixtures/${rom}`, campos, '1'], { cwd: raiz, env: { ...process.env, CALOR: '3', PACIENCIA: '300', ...env } }).catch((e: { stdout: string }) => e)).stdout

describe('Traductor de Nintendo 64', () => {
  for (const [rom, env, campos] of [
    ['prueba-cuentas.z64', {}, '10'],
    ['prueba-cuentas-virtual.z64', {}, '10'],
    // Quitarlo y ponerlo con el juego en marcha
    ['prueba-cuentas.z64', { ALTERNA: '1' }, '30'],
    ['prueba-cuentas-virtual.z64', { ALTERNA: '1' }, '30'],
  ] as const)
    it(`${rom} ${JSON.stringify(env)}: la consola queda igual que con el intérprete`, { timeout: 90_000 }, async () => {
      const dicho = await compara(rom, env, campos)
      expect(dicho).toContain(`BIEN ${rom} iguales ${campos} distintos 0`)
      // Y de verdad iba en código traducido, sin un módulo que no se haya podido crear
      expect(Number(/entradas (\d+)/.exec(dicho)?.[1])).toBeGreaterThan(100)
      expect(dicho).toMatch(/fallos 0\b/)
    })
})
