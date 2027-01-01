/** Lo que pasa cuando algo sale mal (v0.226.0): muchas veces seguidas, cortes, sin iCloud y sin Internet. Con el emulador de mentira */
import { expect, test } from '@playwright/test'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bin, compilar, copia, equipo, EXE, id, poner, type Equipo } from './equipo'

test.skip(process.platform === 'win32', 'En Windows, con los emuladores de verdad')
test.beforeAll(compilar)

const PAD = '[GCPad1]\nDevice = lo del usuario\n'
const juego = { id: id(1), nombre: 'Carrera de prueba', sistema: 'gc', fichero: 'Carrera.iso', tam: 4000 }
const dolphin = (e: Equipo) => join(e.emulacion, 'Emuladores', 'Dolphin-x64')
const pad = (e: Equipo) => join(dolphin(e), 'User', 'Config', 'GCPadNew.ini')
function preparar({ emulacion, nube }: { emulacion: string; nube: string }) {
  const b = Buffer.alloc(4000)
  b.write('GFZE01')
  b.set([0xc2, 0x33, 0x9f, 0x3d], 28)
  poner(join(emulacion, 'GameCube', 'Carrera.iso'), b)
  const d = join(emulacion, 'Emuladores', 'Dolphin-x64')
  mkdirSync(join(d, 'User', 'Config'), { recursive: true })
  copyFileSync(join(bin, 'emulador' + EXE), join(d, 'Dolphin.exe'))
  writeFileSync(join(d, 'portable.txt'), '')
  writeFileSync(join(d, 'User', 'Config', 'GCPadNew.ini'), PAD)
  mkdirSync(nube, { recursive: true })
}
const pedir = async (e: Equipo, que: string, cuerpo: object = {}) => {
  const u = new URL(e.url)
  const r = await fetch(`${u.origin}/app-api/${que}`, { method: 'POST', headers: { 'X-Clave': u.searchParams.get('c')! }, body: JSON.stringify(cuerpo) })
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok) throw new Error(String(j.error))
  return j
}
const marcha = async (e: Equipo) => (await pedir(e, 'marcha')).marcha as { fase: string; error?: string; menu?: boolean; ms: number; avisos?: string[] }
const fase = (e: Equipo) => async () => (await marcha(e)).fase
const jugar = async (e: Equipo) => {
  await pedir(e, 'jugar', { juego, botones: { A: [1], B: [0] }, imagen: {}, trucos: [], mando: '' })
  await expect.poll(fase(e), { timeout: 15_000, intervals: [50] }).toBe('jugando')
}
const comoAntes = (e: Equipo) => expect.poll(() => readFileSync(pad(e), 'utf8')).toBe(PAD)

test('quince veces seguidas, con el menú y sin él: siempre se cierra y los ajustes siempre vuelven', async () => {
  const e = await equipo(preparar)
  try {
    for (let i = 0; i < 15; i++) {
      await jugar(e)
      expect(readFileSync(pad(e), 'utf8')).not.toBe(PAD)
      // Otro a la vez, no
      await expect(pedir(e, 'jugar', { juego, botones: {}, imagen: {}, trucos: [], mando: '' })).rejects.toThrow(/Ya hay un juego/)
      if (i % 2) {
        const f = join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'mando-prueba.txt')
        // El menú espera a que se suelten los botones con los que se abrió el juego
        await new Promise((r) => setTimeout(r, 200))
        poner(f, '768')
        await expect.poll(async () => !!(await marcha(e)).menu, { timeout: 5000, intervals: [50] }).toBe(true)
        poner(f, '0')
      }
      await pedir(e, 'accion', { que: 'cerrar', botones: {}, imagen: {}, trucos: [], mando: '' })
      await expect.poll(fase(e), { timeout: 15_000, intervals: [50] }).not.toBe('jugando')
      await expect.poll(fase(e), { timeout: 15_000 }).toBe('cerrado')
      await comoAntes(e)
    }
  } finally {
    e.cerrar()
  }
})

test('se va la luz con un juego abierto: al volver, los ajustes del emulador son los del usuario y se puede jugar', async () => {
  let e = await equipo(preparar, '0', { PUCHI_EMU_MS: '2500' })
  try {
    await jugar(e)
    expect(readFileSync(pad(e), 'utf8')).not.toBe(PAD)
    await new Promise((r) => setTimeout(r, 300))
    const nuevo = e.otraVez()
    e = await nuevo
    // El emulador de antes sigue abierto un momento: los suyos vuelven cuando se abre otro juego, si no antes
    await new Promise((r) => setTimeout(r, 3000))
    await jugar(e)
    await expect.poll(fase(e), { timeout: 15_000 }).not.toBe('jugando')
    await comoAntes(e)
  } finally {
    e.cerrar()
  }
})

test('sin iCloud a media partida y sin Internet: se juega igual, y se dice', async () => {
  const e = await equipo(preparar, '0', { HTTPS_PROXY: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9' })
  try {
    await jugar(e)
    renameSync(e.nube, `${e.nube}-fuera`)
    await expect.poll(fase(e), { timeout: 20_000 }).toBe('cerrado')
    await comoAntes(e)
    expect((await marcha(e)).ms).toBeGreaterThan(9_000)
    // Las horas, apuntadas aunque no haya a dónde llevarlas
    expect(readFileSync(join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'jugadas.json'), 'utf8')).toContain(juego.id)
    await expect(pedir(e, 'poner', { clave: 'ps2' })).rejects.toThrow(/./)
    // Y después de ese fallo, todo sigue
    await jugar(e)
    await pedir(e, 'accion', { que: 'cerrar', botones: {}, imagen: {}, trucos: [], mando: '' })
    await expect.poll(fase(e), { timeout: 15_000 }).not.toBe('jugando')
    expect(existsSync(join(e.emulacion, 'Emuladores', 'PCSX2'))).toBe(false)
  } finally {
    e.cerrar()
  }
})

test('recién estrenada: la puesta en marcha dice qué falta y lo instala (v0.227.0)', async ({ page }) => {
  const e = await equipo(({ emulacion, nube }) => {
    preparar({ emulacion, nube })
    poner(join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'), copia({ biblioteca: [{ id: id(1), nombre: 'Carrera de prueba', sistema: 'gc', titulo: '', nombreFichero: 'Carrera.iso', tam: 4000, anadido: 1 }] }))
  })
  try {
    poner(join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'sin-visual-prueba.txt'), '')
    await page.goto(e.url)
    await page.getByRole('button', { name: /Traer mi biblioteca/ }).click()
    const guia = page.getByTestId('puesta-en-marcha')
    await expect(guia.getByRole('button', { name: 'Visual C++ de Microsoft: falta' })).toBeVisible()
    await expect(guia.getByRole('button', { name: 'GameCube: listo' })).toBeVisible()
    await page.waitForTimeout(500)
    await page.screenshot({ path: test.info().outputPath('guia.png') })
    await guia.getByRole('button', { name: 'Preparar todo lo que falta' }).click()
    await expect(guia.getByRole('button', { name: 'Todo listo' })).toBeVisible({ timeout: 15_000 })
    await expect(guia.getByRole('button', { name: /Visual/ })).toBeHidden()
  } finally {
    e.cerrar()
  }
})
