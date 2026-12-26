import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

// El traductor del procesador principal de la Nintendo DS (v0.158.0, nucleos/nds/PuchiArm9.cpp) frente al intérprete, fotograma
// a fotograma: el estado entero de la consola, la imagen y el sonido tienen que ser los mismos. Los programas son propios, al
// azar (nucleos/nds/banco/azar.py): cuentas con todas las banderas, saltos, cambios entre ARM y Thumb, accesos de todos los
// tamaños y código que se reescribe a sí mismo
const raiz = fileURLToPath(new URL('../..', import.meta.url))
const corre = promisify(execFile)
const compara = async (rom: string, env: Record<string, string>, fotogramas: string) =>
  (await corre(process.execPath, ['nucleos/nds/banco/arm9.mjs', `${raiz}public/nucleos`, `${raiz}tests/fixtures/${rom}`, fotogramas], { cwd: raiz, env: { ...process.env, AJUSTES: '1=6', ...env } }).catch((e: { stdout: string }) => e)).stdout

describe('Traductor de Nintendo DS', () => {
  for (const [rom, env, fotogramas] of [
    ['prueba-azar.nds', {}, '10'],
    ['prueba-azar-2.nds', {}, '10'],
    // Cargar un estado de antes y quitarlo y ponerlo con el juego en marcha
    ['prueba-azar.nds', { ESTADOS: '5' }, '16'],
    ['prueba-azar-2.nds', { CAMBIA: '3' }, '16'],
  ] as const)
    it(`${rom} ${JSON.stringify(env)}: la consola queda igual que con el intérprete`, { timeout: 90_000 }, async () => {
      const dicho = await compara(rom, env, fotogramas)
      expect(dicho).toContain(`${rom} BIEN`)
      // Y de verdad iba en código traducido, sin un módulo que no se haya podido crear
      expect(Number(/traducido ([\d.]+) %/.exec(dicho)?.[1])).toBeGreaterThan(20)
      expect(dicho).toMatch(/rechazados 0\b/)
    })
})
