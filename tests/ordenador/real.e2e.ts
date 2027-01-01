/** Solo en el Windows de GitHub (REAL=1): los emuladores bajados de su web y un disco de prueba propio en Dolphin */
import { chromium, expect, test } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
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

/** Un bucle en la primera dirección, que es donde empiezan los dos procesadores de la consola */
const bucle = (tam: number) => {
  const b = Buffer.alloc(tam)
  b.writeUInt32LE(0x1000ffff, 0)
  return b
}
const biosPs2 = () => {
  const b = bucle(4 << 20)
  // El índice que busca PCSX2: nombre, y lo que ocupa cada parte
  ;[['RESET', 0x200], ['ROMDIR', 0x40], ['ROMVER', 0x10]].forEach(([n, t], i) => {
    b.write(String(n), 0x200 + i * 16, 'latin1')
    b.writeUInt32LE(Number(t), 0x200 + i * 16 + 12)
  })
  b.write('0160EC20270101', 0x240, 'latin1')
  return b
}
const biosPsx = () => {
  const b = bucle(512 << 10)
  b.write('BIOS de prueba, sin nada de Sony Computer Entertainment', 0x100, 'latin1')
  return b
}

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

/** Los emuladores que se han vuelto a abrir en un momento guardado, según el registro del programa */
const reabiertas = (d: string) => [...readFileSync(join(d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'registro.txt'), 'utf8').matchAll(/Otra vez en el mismo punto: (\S+)/g)].map((m) => m[1])

const espera = (s: number) => new Promise((r) => setTimeout(r, s * 1000))

test('se bajan, se preparan y Dolphin abre un disco', async () => {
  const disco = 'tests/fixtures/prueba-gc.iso'
  const tam = statSync(disco).size
  const e = await equipo(({ nube, emulacion }) => {
    poner(join(emulacion, 'GameCube', 'Prueba.iso'), readFileSync(disco))
    for (const [carpeta, de, a] of [
      ['PS2', 'prueba-ps2.iso', 'Prueba2.iso'],
      ['PS1', 'prueba-psx.cue', 'prueba-psx.cue'],
      ['PS1', 'prueba-psx.bin', 'prueba-psx.bin'],
      ['N64', 'prueba.z64', 'Prueba64.z64'],
    ])
      poner(join(emulacion, carpeta, a), readFileSync(join('tests', 'fixtures', de)))
    // Las BIOS, propias y vacías: dan vueltas sin hacer nada, y basta para ver que se abre, se para, guarda y vuelve
    poner(join(emulacion, 'Sistema', 'mia-ps2.bin'), biosPs2())
    poner(join(emulacion, 'Sistema', 'mia-psx.bin'), biosPsx())
    const ficha = (n: string, nombre: string, sistema: string, nombreFichero: string, tam: number) => ({ id: n.repeat(40), nombre, sistema, titulo: '', nombreFichero, tam, anadido: Date.now() })
    poner(
      join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'),
      copia({ biblioteca: [ficha('a', 'Prueba', 'gc', 'Prueba.iso', tam), ficha('b', 'Prueba dos', 'ps2', 'Prueba2.iso', statSync('tests/fixtures/prueba-ps2.iso').size), ficha('c', 'Prueba uno', 'psx', 'prueba-psx.cue', statSync('tests/fixtures/prueba-psx.bin').size), ficha('d', 'Prueba cuatro', 'n64', 'Prueba64.z64', statSync('tests/fixtures/prueba.z64').size)] }),
    )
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
    for (const clave of ['gc', 'ps2', 'psx', 'n64', 'wiiu', 'x360', 'ps3', 'switch', 'eden']) {
      const t0 = Date.now()
      try {
        await pedir('poner', { clave })
        console.log(clave, 'puesto en', Math.round((Date.now() - t0) / 1000), 's')
      } catch (x) {
        fallos.push(`${clave}: ${(x as Error).message}`)
      }
    }
    // Dolphin, como si hubiera otra versión: se cambia el programa y lo del usuario sigue
    try {
      const puestos = join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'emuladores-puestos.json')
      const p = JSON.parse(readFileSync(puestos, 'utf8'))
      p.dolphin.url = 'la de antes'
      writeFileSync(puestos, JSON.stringify(p))
      const ini = join(e.d, 'Emulacion', 'Emuladores', 'Dolphin', 'User', 'Config', 'Dolphin.ini')
      const suyo = readFileSync(ini, 'utf8')
      console.log('versiones', JSON.stringify(await pedir('versiones')))
      await pedir('al-dia', { clave: 'dolphin' })
      if (readFileSync(ini, 'utf8') !== suyo) fallos.push('al día: han cambiado los ajustes de Dolphin')
      await pedir('volver-version', { clave: 'dolphin' })
      await pedir('al-dia', { clave: 'dolphin' })
      await pedir('poner-visual')
    } catch (x) {
      fallos.push(`al día: ${(x as Error).message}`)
    }
    console.log(JSON.stringify(await pedir('consolas')))
    // El ordenador de GitHub no tiene tarjeta gráfica: Direct3D, que Windows sabe imitar
    const ajustes = readdirSync(e.d, { recursive: true }).map(String)
    for (const [cual, de, a] of [
      [/User[\\/]Config[\\/]Dolphin\.ini$/, 'GFXBackend = Vulkan', 'GFXBackend = D3D'],
      [/inis[\\/]PCSX2\.ini$/, 'Renderer = 14', 'Renderer = 13'],
      [/inis[\\/]PCSX2\.ini$/, '[Filenames]', '[SPU2/Output]\r\nBackend = Null\r\n\r\n[Filenames]'],
      [/retroarch\.cfg$/, 'video_driver = "vulkan"', 'video_driver = "d3d11"'],
    ] as [RegExp, string, string][]) {
      const f = ajustes.find((x) => cual.test(x))
      if (!f || !readFileSync(join(e.d, f), 'utf8').includes(de)) fallos.push(`sin ${de}`)
      else writeFileSync(join(e.d, f), readFileSync(join(e.d, f), 'utf8').replace(de, a))
    }
    // Y la Nintendo 64, con el dibujo por el procesador, que no pide OpenGL. Un guardado rápido de antes, que tiene que seguir ahí
    const retro = join(e.d, ajustes.find((x) => /retroarch\.cfg$/.test(x)) ?? '', '..')
    poner(join(retro, 'config', 'Mupen64Plus-Next', 'Mupen64Plus-Next.opt'), 'mupen64plus-rdp-plugin = "angrylion"\r\nmupen64plus-rsp-plugin = "cxd4"\r\n')
    poner(join(retro, 'states', 'Prueba64.state'), 'del usuario')
    for (const clave of ['ps2', 'psx']) {
      const l = (await pedir('bios-halladas', { clave })) as unknown as string[]
      await pedir('bios', { clave, ruta: l[0] })
    }
    // Los de Switch, con los ajustes que les pone la app: sin claves no hay juego, pero se ve si los aceptan
    for (const [exe, suyo] of [
      [/Ryubing[\\/].*Ryujinx\.exe$/i, /Ryubing[\\/]portable[\\/]Config\.json/],
      [/Eden[\\/].*eden\.exe$/i, /Eden[\\/]user[\\/]config[\\/]qt-config\.ini$/],
    ] as [RegExp, RegExp][]) {
      const x = ajustes.find((f) => exe.test(f))
      if (!x) {
        fallos.push(`no está ${exe}`)
        continue
      }
      // Ryubing no quiere abrirse como administrador, que es lo que es la máquina de GitHub: con los permisos de siempre
      const ry = /Ryubing/.test(x)
      const p = ry ? spawn('runas', ['/trustlevel:0x20000', `"${join(e.d, x)}"`], { cwd: join(e.d, x, '..'), windowsVerbatimArguments: true }) : spawn(join(e.d, x), { cwd: join(e.d, x, '..') })
      await espera(20)
      pantalla(test.info().outputPath(`${suyo.source.slice(0, 4).toLowerCase()}.png`))
      p.kill()
      if (ry) spawn('taskkill', ['/f', '/im', 'Ryujinx.exe'])
      await espera(2)
      for (const f of readdirSync(e.d, { recursive: true }).map(String).filter((f) => suyo.test(f) || /Logs[\\/]Ryujinx.*\.log$/.test(f))) {
        const t = readFileSync(join(e.d, f), 'utf8')
        // De Eden, lo que no es lo suyo de siempre: lo que le ha puesto la app y ha conservado
        console.log(f, '\n', f.endsWith('.ini') ? [...t.matchAll(/^(.+)\\default=false\r?\n(.+)$/gm)].map((m) => m[2]).join('\n').slice(0, 3000) : t.slice(-2500))
      }
    }
    // El firmware de PlayStation 3, que Sony da en su web, puesto como lo pone la app
    try {
      const web = await (await fetch('https://www.playstation.com/en-us/support/hardware/ps3/system-software/', { headers: { 'User-Agent': 'Mozilla/5.0' } })).text()
      const u = /https?:[^"'\s]+PS3UPDAT\.PUP/.exec(web)?.[0]
      console.log('firmware', u)
      if (u) {
        writeFileSync(join(e.d, 'Emulacion', 'PS3UPDAT.PUP'), Buffer.from(await (await fetch(u.replace(/&amp;/g, '&'))).arrayBuffer()))
        const t0 = Date.now()
        const l = (await pedir('bios-halladas', { clave: 'ps3' })) as unknown as string[]
        await pedir('bios', { clave: 'ps3', ruta: l[0] })
        console.log('firmware puesto en', Math.round((Date.now() - t0) / 1000), 's')
      }
    } catch (x) {
      fallos.push(`ps3: ${(x as Error).message}`)
    }
    console.log(JSON.stringify(await pedir('consolas')))
    // La app, en su ventana, para ver de verdad el paso de una a otra
    app = await chromium.launchPersistentContext(join(e.d, 'edge'), { channel: process.env.CANAL, headless: false, args: [`--app=${e.url}`, '--start-fullscreen', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] })
    const page = app.pages()[0]
    await page.getByRole('button', { name: /Traer mi biblioteca/ }).click()
    await expect(page.getByTestId('puesta-en-marcha')).toBeVisible({ timeout: 60_000 })
    await espera(1)
    pantalla(test.info().outputPath('guia.png'))
    await page.goto(e.url)
    await expect(page.getByRole('button', { name: /^GameCube/ }).first()).toBeVisible()
    await espera(1)
    pantalla(test.info().outputPath('app.png'))
    for (const [consola, juego, emulador, n] of [
      [/^GameCube/, /^Prueba/, 'Dolphin', 'gc'],
      [/^PlayStation 2/, /^Prueba dos/, 'PCSX2', 'ps2'],
      [/^PlayStation,/, /^Prueba uno/, 'RetroArch', 'psx'],
      [/^Nintendo 64/, /^Prueba cuatro/, 'RetroArch', 'n64'],
    ] as [RegExp, RegExp, string, string][]) {
      try {
        await page.goto(e.url)
        await page.getByRole('button', { name: consola }).first().click()
        await page.getByRole('button', { name: juego }).first().click()
        await expect(page.getByText(`Jugando en ${emulador}`)).toBeVisible({ timeout: 30_000 })
        await espera(12)
        pantalla(test.info().outputPath(`${n}.png`))
        // El menú: el emulador se para, se cambia la resolución y vuelve al mismo punto
        await pedir('accion', { que: 'abrir' })
        await expect(page.getByTestId('menu-ordenador')).toBeVisible()
        await espera(1.5)
        pantalla(test.info().outputPath(`${n}-menu.png`))
        console.log(ventanas())
        // Lo que dice la página que se ve, que además la obliga a pintarse; y otra vez la pantalla
        await page.screenshot({ path: test.info().outputPath(`${n}-pagina.png`) })
        pantalla(test.info().outputPath(`${n}-menu-despues.png`))
        if (n === 'psx') {
          // El guardado rápido desde el menú, por las teclas de RetroArch, y sin ningún puerto abierto: el cortafuegos preguntaría (v0.230.0)
          await page.getByRole('button', { name: /^Guardar/ }).first().click()
          await expect(page.getByTestId('menu-ordenador')).toBeHidden({ timeout: 20_000 })
          await espera(2)
          const estados = readdirSync(join(retro, 'states'), { recursive: true }).map(String)
          console.log('estados', estados)
          if (!estados.some((f) => /psx.*\.state$/i.test(f))) fallos.push('psx: no ha guardado')
          if (/:55355\b/.test(execFileSync('netstat', ['-an']).toString())) fallos.push('psx: RetroArch tiene un puerto abierto')
          await pedir('accion', { que: 'abrir' })
          await expect(page.getByTestId('menu-ordenador')).toBeVisible()
          await espera(1)
        }
        await page.getByRole('radio', { name: 'x3' }).click()
        await page.getByRole('button', { name: /^Seguir jugando/ }).click()
        await expect(page.getByTestId('menu-ordenador')).toBeHidden({ timeout: 20_000 })
        await espera(10)
        pantalla(test.info().outputPath(`${n}-reabierto.png`))
        if (reabiertas(e.d).filter((x) => x === emulador).length < (n === 'n64' ? 2 : 1)) fallos.push(`${n}: no ha vuelto al mismo punto`)
      } catch (x) {
        fallos.push(`${n}: ${(x as Error).message.slice(0, 400)}`)
        pantalla(test.info().outputPath(`${n}-fallo.png`))
        console.log(await page.locator('body').innerText().catch(() => ''))
      }
      await pedir('parar')
      await expect.poll(async () => ((await pedir('marcha')) as { marcha?: { fase: string } }).marcha?.fase, { timeout: 30_000 }).not.toBe('jugando')
      await pedir('parar')
    }
    if (readFileSync(join(retro, 'states', 'Prueba64.state'), 'utf8') !== 'del usuario') fallos.push('el guardado rápido del usuario ha cambiado')
  } finally {
    const r = join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'registro.txt')
    if (existsSync(r)) console.log(readFileSync(r, 'utf8'))
    cpSync(r, test.info().outputPath('registro.txt'))
    for (const f of readdirSync(e.d, { recursive: true }).map(String).filter((x) => /(emulog\.txt|retroarch\.log)$/.test(x))) console.log(f, '\n', readFileSync(join(e.d, f), 'utf8').split('\n').slice(-45).join('\n'))
    await app?.close()
    e.cerrar()
  }
  expect(fallos).toEqual([])
})
