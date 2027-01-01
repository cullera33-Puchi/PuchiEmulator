/** Solo en el Windows de GitHub (REAL=1): los emuladores bajados de su web y un disco de prueba propio en Dolphin */
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { compilar, equipo, poner } from './equipo'

test.skip(!process.env.REAL, 'Baja los emuladores de verdad')
test.beforeAll(compilar)

/** La pantalla entera de Windows, para ver lo que enseña el emulador */
const pantalla = (a: string) =>
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Left,$b.Top,0,0,$i.Size); $i.Save('${a}'); $m=New-Object System.Drawing.Bitmap $i,640,([int](640*$b.Height/$b.Width)); $m.Save('${a}.jpg',[System.Drawing.Imaging.ImageFormat]::Jpeg)`]) &&
  // También en el registro: los ficheros de GitHub no siempre se pueden bajar
  console.log(`CAPTURA ${a.split(/[\\/]/).pop()} ${readFileSync(`${a}.jpg`).toString('base64')}`)

test('se bajan, se preparan y Dolphin abre un disco', async () => {
  const disco = 'tests/fixtures/prueba-gc.iso'
  const e = await equipo(({ emulacion }) => poner(join(emulacion, 'GameCube', 'Prueba.iso'), readFileSync(disco)))
  const base = e.url.split('/?')[0]
  const pedir = async (que: string, cuerpo: object = {}) => {
    const r = await fetch(`${base}/app-api/${que}`, { method: 'POST', headers: { 'X-Clave': e.clave }, body: JSON.stringify(cuerpo) })
    const t = await r.text()
    if (!r.ok) throw new Error(`${que}: ${t}`)
    return JSON.parse(t) as Record<string, never>
  }
  const fallos: string[] = []
  try {
    for (const clave of ['gc', 'ps2', 'psx', 'wiiu', 'x360', 'ps3']) {
      const t0 = Date.now()
      try {
        await pedir('poner', { clave })
        console.log(clave, 'puesto en', Math.round((Date.now() - t0) / 1000), 's')
      } catch (x) {
        fallos.push(`${clave}: ${(x as Error).message}`)
      }
    }
    console.log(JSON.stringify(await pedir('consolas')))
    await pedir('jugar', { juego: { id: 'a'.repeat(40), nombre: 'Prueba', sistema: 'gc', fichero: 'Prueba.iso', tam: statSync(disco).size }, imagen: { escala: 2, mejora: 'bordes' }, botones: { A: [0], B: [2] } })
    await new Promise((r) => setTimeout(r, 15_000))
    pantalla(test.info().outputPath('dolphin.png'))
    console.log(JSON.stringify(await pedir('marcha')))
    // El menú: el emulador se para, se cambia la resolución y vuelve al mismo punto
    await pedir('accion', { que: 'abrir' })
    await new Promise((r) => setTimeout(r, 1500))
    pantalla(test.info().outputPath('menu.png'))
    await pedir('accion', { que: 'guardar' })
    await new Promise((r) => setTimeout(r, 1500))
    await pedir('accion', { que: 'abrir' })
    try {
      await pedir('accion', { que: 'reabrir', imagen: { escala: 3 }, botones: { A: [0], B: [2] } })
    } catch (x) {
      fallos.push((x as Error).message)
    }
    await new Promise((r) => setTimeout(r, 12_000))
    pantalla(test.info().outputPath('reabierto.png'))
    await pedir('parar')
    await expect.poll(async () => ((await pedir('marcha')) as { marcha?: { fase: string } }).marcha?.fase, { timeout: 30_000 }).toBe('cerrado')
  } finally {
    const r = join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'registro.txt')
    if (existsSync(r)) console.log(readFileSync(r, 'utf8'))
    cpSync(r, test.info().outputPath('registro.txt'))
    e.cerrar()
  }
  expect(fallos).toEqual([])
})
