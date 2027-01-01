/** Un ordenador de prueba: el programa de verdad con sus carpetas en un sitio aparte */
import { expect } from '@playwright/test'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const WIN = process.platform === 'win32'
export const EXE = WIN ? '.exe' : ''
export const MANDO = { A: 0, B: 1, X: 2, Y: 3, L: 4, R: 5, SELECT: 8, START: 9, ARRIBA: 12, ABAJO: 13, IZQUIERDA: 14, DERECHA: 15 }
export const id = (n: number) => String(n).repeat(40).slice(0, 40)

export let bin = ''
/** Compila el programa y el emulador de mentira, una vez */
export function compilar() {
  bin = mkdtempSync(join(tmpdir(), 'puchi-bin-'))
  const go = (...a: string[]) => execFileSync('go', a, { cwd: resolve('windows'), stdio: 'inherit' })
  go('build', '-tags', 'app', '-ldflags', '-X main.version=0.0.1', '-o', join(bin, 'app' + EXE), '.')
  go('build', '-o', join(bin, 'emulador' + EXE), './emulador_prueba')
}

/** Una copia del iPhone, con el formato de la app */
export function copia(indice: object): Buffer {
  const json = Buffer.from(JSON.stringify({ app: '0.0.1', version: 9, formato: 'puchiemulator-partidas', fecha: Date.now(), partidas: [], estados: [], sesiones: [], notas: [], fichas: [], ...indice }))
  const cola = Buffer.alloc(8)
  cola.writeUInt32LE(json.length, 0)
  return Buffer.concat([Buffer.from('PUCHICP5'), json, cola, Buffer.from('PUCHIFIN')])
}

export function poner(ruta: string, datos: Buffer | string) {
  mkdirSync(dirname(ruta), { recursive: true })
  writeFileSync(ruta, datos)
}

export interface Equipo {
  d: string
  url: string
  nube: string
  emulacion: string
  clave: string
  cerrar: () => void
  /** De golpe, como si se fuera la luz, y otra vez en marcha con las mismas carpetas */
  otraVez: () => Promise<Equipo>
}

export async function equipo(preparar: (e: Omit<Equipo, 'url' | 'clave' | 'cerrar' | 'otraVez'>) => void, puerto = '0', entorno: Record<string, string> = {}, donde?: string): Promise<Equipo> {
  const d = donde ?? mkdtempSync(join(tmpdir(), 'puchi-ally-'))
  const e = { d, nube: join(d, 'casa', 'iCloudDrive'), emulacion: join(d, 'Emulacion') }
  mkdirSync(join(e.nube, 'PuchiEmulator', 'Partidas'), { recursive: true })
  preparar(e)
  const local = join(d, 'casa', 'AppData', 'Local')
  if (donde) rmSync(join(local, 'PuchiSincro', 'en-marcha.json'), { force: true })
  const p: ChildProcess = spawn(join(bin, 'app' + EXE), ['fondo'], {
    env: { ...process.env, USERPROFILE: join(d, 'casa'), APPDATA: join(d, 'casa', 'AppData', 'Roaming'), LOCALAPPDATA: local, PUCHI_UNIDAD: d, PUCHI_PUERTO: puerto, ProgramFiles: join(d, 'programas'), 'ProgramFiles(x86)': join(d, 'programas86'), PUCHI_EMU_MS: '11000', ...entorno },
    stdio: 'inherit',
  })
  const ficha = join(local, 'PuchiSincro', 'en-marcha.json')
  await expect.poll(() => existsSync(ficha), { timeout: 20_000 }).toBe(true)
  const m = JSON.parse(readFileSync(ficha, 'utf8')) as Record<string, unknown>
  return { ...e, clave: String(m.clave), url: `http://127.0.0.1:${m.puerto ?? m.Puerto}/?c=${m.clave ?? m.Clave}`, cerrar: () => void p.kill(), otraVez: async () => {
      p.kill('SIGKILL')
      await new Promise((r) => setTimeout(r, 300))
      return equipo(() => undefined, puerto, entorno, d)
    } }
}
