/** Solo en el Windows de GitHub (REAL=1): los emuladores bajados de su web y un disco de prueba propio en Dolphin */
import { chromium, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compilar, copia, equipo, poner } from './equipo'

test.skip(!process.env.REAL, 'Baja los emuladores de verdad')
test.beforeAll(compilar)

/** La pantalla entera de Windows, para ver lo que enseña el emulador */
const pantalla = (a: string) =>
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Left,$b.Top,0,0,$i.Size); $i.Save('${a}'); $m=New-Object System.Drawing.Bitmap $i,640,([int](640*$b.Height/$b.Width)); $m.Save('${a}.jpg',[System.Drawing.Imaging.ImageFormat]::Jpeg)`]) &&
  // También en el registro: los ficheros de GitHub no siempre se pueden bajar
  console.log(`CAPTURA ${a.split(/[\\/]/).pop()} ${readFileSync(`${a}.jpg`).toString('base64')}`)

/** Las ventanas de delante atrás, con su sitio: para saber cuál tapa a cuál */
const ventanas = () =>
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public class V { [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h); [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
[DllImport("user32.dll")] static extern IntPtr GetForegroundWindow(); public struct R { public int a,b,c,d; }
public static string Todas() { var o=new StringBuilder(); var f=GetForegroundWindow(); for (var h=GetTopWindow(IntPtr.Zero); h!=IntPtr.Zero; h=GetWindow(h,2)) { if(!IsWindowVisible(h)) continue; var t=new StringBuilder(200); var k=new StringBuilder(200); R r; GetWindowText(h,t,200); GetClassName(h,k,200); GetWindowRect(h,out r); if (r.c-r.a<50) continue; o.AppendLine((h==f?"* ":"  ")+k+" | "+t+" | "+r.a+","+r.b+","+r.c+","+r.d); } return o.ToString(); } }
'@; [V]::Todas()`]).toString()

const espera = (s: number) => new Promise((r) => setTimeout(r, s * 1000))

test('se bajan, se preparan y Dolphin abre un disco', async () => {
  const disco = 'tests/fixtures/prueba-gc.iso'
  const tam = statSync(disco).size
  const e = await equipo(({ nube, emulacion }) => {
    poner(join(emulacion, 'GameCube', 'Prueba.iso'), readFileSync(disco))
    poner(join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'), copia({ biblioteca: [{ id: 'a'.repeat(40), nombre: 'Prueba', sistema: 'gc', titulo: '', nombreFichero: 'Prueba.iso', tam, anadido: Date.now() }] }))
  })
  const base = e.url.split('/?')[0]
  const pedir = async (que: string, cuerpo: object = {}) => {
    const r = await fetch(`${base}/app-api/${que}`, { method: 'POST', headers: { 'X-Clave': e.clave }, body: JSON.stringify(cuerpo) })
    const t = await r.text()
    if (!r.ok) throw new Error(`${que}: ${t}`)
    return JSON.parse(t) as Record<string, never>
  }
  const fallos: string[] = []
  let app: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined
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
    // El ordenador de GitHub no tiene tarjeta gráfica: Direct3D, que Windows sabe imitar
    const ini = readdirSync(e.d, { recursive: true }).map(String).find((f) => /User[\\/]Config[\\/]Dolphin\.ini$/.test(f))
    if (ini) writeFileSync(join(e.d, ini), readFileSync(join(e.d, ini), 'utf8').replace('GFXBackend = Vulkan', 'GFXBackend = D3D'))
    // La app, en su ventana, para ver de verdad el paso de una a otra
    app = await chromium.launchPersistentContext(join(e.d, 'edge'), { channel: process.env.CANAL, headless: false, args: [`--app=${e.url}`, '--start-fullscreen', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] })
    const page = app.pages()[0]
    await page.getByRole('button', { name: /Traer mi biblioteca/ }).click()
    await page.getByRole('button', { name: /^GameCube/ }).first().click()
    await espera(1)
    pantalla(test.info().outputPath('app.png'))
    await page.getByRole('button', { name: /^Prueba/ }).first().click()
    await expect(page.getByText(/Jugando en Dolphin/)).toBeVisible({ timeout: 30_000 })
    await espera(15)
    pantalla(test.info().outputPath('dolphin.png'))
    // El menú: el emulador se para, se cambia la resolución y vuelve al mismo punto
    await pedir('accion', { que: 'abrir' })
    await expect(page.getByTestId('menu-ordenador')).toBeVisible()
    await espera(1.5)
    pantalla(test.info().outputPath('menu.png'))
    console.log(ventanas())
    // Lo que dice la página que se ve, que además la obliga a pintarse; y otra vez la pantalla
    await page.screenshot({ path: test.info().outputPath('pagina.png') })
    pantalla(test.info().outputPath('menu-despues.png'))
    await page.getByRole('radio', { name: 'x3' }).click()
    await page.getByRole('button', { name: /^Seguir jugando/ }).click()
    await expect(page.getByTestId('menu-ordenador')).toBeHidden({ timeout: 20_000 })
    await espera(12)
    pantalla(test.info().outputPath('reabierto.png'))
    await pedir('parar')
    await expect.poll(async () => ((await pedir('marcha')) as { marcha?: { fase: string } }).marcha?.fase, { timeout: 30_000 }).toBe('cerrado')
  } finally {
    const r = join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'registro.txt')
    if (existsSync(r)) console.log(readFileSync(r, 'utf8'))
    cpSync(r, test.info().outputPath('registro.txt'))
    await app?.close()
    e.cerrar()
  }
  expect(fallos).toEqual([])
})
