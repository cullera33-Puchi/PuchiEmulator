/**
 * El programa de Windows de punta a punta: su propia página, abierta con el mando y nada más. En Linux, con los dobles de
 * `sistema_otro.go`; en GitHub, también en Windows con Edge
 */
import { expect, test, type Page } from '@playwright/test'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { DriveFalso } from './drive'
import { bin, compilar, copia, equipo, EXE, id, MANDO, poner } from './equipo'

test.beforeAll(compilar)

/** El mando de la Ally: todo lo que se hace en estas pruebas pasa por aquí */
async function mando(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __pulsados: number[] }
    w.__pulsados = []
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [
        {
          id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
          index: 0,
          connected: true,
          mapping: 'standard',
          timestamp: performance.now(),
          axes: [0, 0, 0, 0],
          buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: w.__pulsados.includes(i), touched: false, value: w.__pulsados.includes(i) ? 1 : 0 })),
        },
      ],
    })
  })
  const poner = (b: number[]) => page.evaluate((x) => void ((window as unknown as { __pulsados: number[] }).__pulsados = x), b)
  const pulsar = async (...b: number[]) => {
    await poner(b)
    await page.waitForTimeout(90)
    await poner([])
    await page.waitForTimeout(90)
  }
  const marcado = () =>
    page.evaluate(() => {
      const f = document.querySelector('.foco-mando')
      return f ? `${f.getAttribute('aria-label') ?? ''} ${f.textContent ?? ''} ${f.getAttribute('placeholder') ?? ''}`.trim() : ''
    })
  /** Con la cruceta hasta lo que diga, hacia donde está en la pantalla, como quien lo mira */
  const irA = async (que: RegExp, tope = 40) => {
    const probadas = new Map<string, number>()
    const camino: string[] = []
    for (let i = 0; i < tope; i++) {
      const v = await page.evaluate(
        ({ fuente, modo }) => {
          const re = new RegExp(fuente, modo)
          const dice = (e: Element) => `${e.getAttribute('aria-label') ?? ''} ${e.textContent ?? ''} ${e.getAttribute('placeholder') ?? ''}`.trim()
          const f = document.querySelector('.foco-mando')
          if (!f) return { aqui: false, dx: 0, dy: 1, donde: '' }
          if (re.test(dice(f))) return { aqui: true, dx: 0, dy: 0, donde: '' }
          const capa = [...document.querySelectorAll('.hoja-capa')].at(-1) ?? document
          const t = [...capa.querySelectorAll('button, [role="radio"], [role="switch"], input, textarea, a[href]')].find((e) => {
            if (!e.getClientRects().length || !re.test(dice(e))) return false
            // Nada de la pantalla que queda debajo; lo que hay que bajar para ver, sí
            const r = e.getBoundingClientRect()
            const x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
            return !x || e.contains(x) || !!x.closest('[role="status"]')
          })
          if (!t) return { aqui: false, dx: 0, dy: 1, donde: dice(f) }
          const [a, b] = [f.getBoundingClientRect(), t.getBoundingClientRect()]
          return { aqui: false, dx: (b.left + b.right - a.left - a.right) / 2, dy: b.top > a.bottom - 4 ? b.top - a.top : b.bottom < a.top + 4 ? b.top - a.top : 0, donde: dice(f) }
        },
        { fuente: que.source, modo: que.flags },
      )
      if (v.aqui) return
      // Si ya se ha probado ese camino desde aquí, el otro eje
      const n = probadas.get(v.donde) ?? 0
      probadas.set(v.donde, n + 1)
      const enAlto = n % 2 ? v.dy === 0 : v.dy !== 0
      const b = enAlto ? (v.dy > 0 ? MANDO.ABAJO : MANDO.ARRIBA) : v.dx > 0 ? MANDO.DERECHA : MANDO.IZQUIERDA
      camino.push(`${v.donde.slice(0, 20)} ${Object.entries(MANDO).find(([, x]) => x === b)![0]}`)
      await pulsar(b)
    }
    throw new Error(`El mando no llega a ${que}: se queda en «${await marcado()}»\n${camino.join('\n')}`)
  }
  return { pulsar, irA, marcado }
}

/** Al traer la biblioteca sale la puesta en marcha (v0.226.0) */
async function cerrarGuia(page: Page, m: { pulsar: (...b: number[]) => Promise<void> }) {
  // En Windows, mirar todo el disco tarda
  await expect(page.getByTestId('puesta-en-marcha')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: test.info().outputPath('guia.png') })
  await m.pulsar(MANDO.B)
  await expect(page.getByTestId('puesta-en-marcha')).toBeHidden()
}

const isoGc = () => {
  const b = Buffer.alloc(4000)
  b.write('GFZE01')
  b.set([0xc2, 0x33, 0x9f, 0x3d], 28)
  return b
}

const ficha = (n: number, nombre: string, sistema: string, nombreFichero: string, tam: number) => ({ id: id(n), nombre, sistema, titulo: '', nombreFichero, tam, anadido: n, enNube: { fecha: 1 }, caratulaBuscada: true })

function conEmulador(emulacion: string) {
  const d = join(emulacion, 'Emuladores', 'Dolphin-x64')
  mkdirSync(join(d, 'User', 'Config'), { recursive: true })
  copyFileSync(join(bin, 'emulador' + EXE), join(d, 'Dolphin.exe'))
  writeFileSync(join(d, 'portable.txt'), '')
  return d
}

test('con el mando y nada más: traer la biblioteca, jugar, y las horas y los juegos nuevos vuelven al iPhone', async ({ page }) => {
  const e = await equipo(({ nube, emulacion }) => {
    poner(join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'), copia({ biblioteca: [ficha(1, 'Carrera de prueba', 'gc', 'Carrera.iso', 4000), ficha(2, 'Solo del iPhone', 'gba', 'Solo.gba', 100)], sesiones: [] }))
    poner(join(nube, 'Juegos', 'Carrera.iso'), isoGc())
    poner(join(emulacion, 'GameCube', 'Juego nuevo.iso'), Buffer.concat([isoGc(), Buffer.from('otro')]))
    conEmulador(emulacion)
  })
  try {
    const m = await mando(page)
    await page.goto(e.url)
    await expect(page.getByRole('dialog', { name: 'Tu biblioteca' })).toBeVisible()
    await m.pulsar(MANDO.ABAJO)
    await m.irA(/Traer mi biblioteca/)
    await m.pulsar(MANDO.A)
    // El aviso sale con la guía, y en Windows se va antes de que se cierre
    await expect(page.getByText(/Tu biblioteca: 2 juegos/)).toBeVisible({ timeout: 20_000 })
    await cerrarGuia(page, m)
    await page.screenshot({ path: test.info().outputPath('inicio.png') })

    // A la biblioteca de GameCube y a jugar
    await m.irA(/GameCube/)
    await m.pulsar(MANDO.A)
    await m.irA(/Carrera de prueba/)
    await page.screenshot({ path: test.info().outputPath('biblioteca.png') })
    await m.pulsar(MANDO.A)
    await expect(page.getByText(/Jugando en Dolphin/)).toBeVisible({ timeout: 20_000 })
    const abierto = JSON.parse(readFileSync(join(e.emulacion, 'Emuladores', 'Dolphin-x64', 'abierto.json'), 'utf8')) as Record<string, string & string[]>
    expect(abierto.args.join(' ')).toContain('Carrera.iso')
    expect(abierto['GCPadNew.ini']).toContain('Buttons/A = `Button A`')
    expect(abierto['Hotkeys.ini']).toContain('Save State/Save to Selected Slot = (Back & `Shoulder L`)')
    await page.screenshot({ path: test.info().outputPath('jugando.png') })
    await expect(page.getByText(/Has jugado/)).toBeVisible({ timeout: 30_000 })

    // El que ya estaba en la carpeta, con «+»
    await m.irA(/Añadir/)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('juegos-nuevos')).toContainText('Juego nuevo.iso')
    await page.screenshot({ path: test.info().outputPath('anadir.png') })
    await m.irA(/^Añadir el juego/)
    await m.pulsar(MANDO.A)
    await expect(page.getByText(/1 juego añadido/)).toBeVisible()

    // Y todo eso va al iPhone, con su biblioteca dentro
    const partidas = join(e.nube, 'PuchiEmulator', 'Partidas')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const llega = () => {
      for (const f of readdirSync(partidas).filter((n) => n.startsWith('Partidas de Windows')).sort().reverse()) {
        const b = Buffer.from(unzipSync(new Uint8Array(readFileSync(join(partidas, f))))['biblioteca.puchicopia'] ?? [])
        if (!b.length) continue
        const largo = b.readUInt32LE(b.length - 16)
        const i = JSON.parse(b.subarray(b.length - 16 - largo, b.length - 16).toString('utf8')) as { biblioteca: { nombre: string; sistema: string }[]; sesiones: { ms: number; juegoId: string }[] }
        return { juegos: i.biblioteca.map((x) => x.nombre).sort(), ratos: i.sesiones.filter((x) => x.ms >= 10_000 && x.juegoId === id(1)).length }
      }
      return null
    }
    await expect.poll(llega, { timeout: 30_000, intervals: [1000] }).toEqual({ juegos: ['Carrera de prueba', 'Juego nuevo', 'Solo del iPhone'], ratos: 1 })
  } finally {
    e.cerrar()
  }
})

test('el menú encima del juego: cambiar la resolución lo abre otra vez en el mismo punto, y se cierra desde ahí', async ({ page }) => {
  test.skip(process.platform === 'win32', 'En Windows, con Dolphin de verdad')
  const e = await equipo(({ nube, emulacion }) => {
    poner(join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'), copia({ biblioteca: [ficha(1, 'Carrera de prueba', 'gc', 'Carrera.iso', 4000)] }))
    poner(join(emulacion, 'GameCube', 'Carrera.iso'), isoGc())
    conEmulador(emulacion)
  })
  const dolphin = join(e.emulacion, 'Emuladores', 'Dolphin-x64')
  const args = () => (JSON.parse(readFileSync(join(dolphin, 'abierto.json'), 'utf8')) as { args: string[] }).args.join(' ')
  // El mando que ve el programa: Select con Start
  const combinacion = async () => {
    const f = join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'mando-prueba.txt')
    poner(f, '768')
    await page.waitForTimeout(150)
    poner(f, '0')
  }
  try {
    const m = await mando(page)
    await page.goto(e.url)
    await m.pulsar(MANDO.ABAJO)
    await m.irA(/Traer mi biblioteca/)
    await m.pulsar(MANDO.A)
    await cerrarGuia(page, m)
    await m.irA(/GameCube/)
    await m.pulsar(MANDO.A)
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.A)
    await expect(page.getByText(/Jugando en Dolphin/)).toBeVisible({ timeout: 20_000 })
    expect(args()).not.toContain('-s ')
    await combinacion()
    await expect(page.getByTestId('menu-ordenador')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('menu.png') })
    await m.irA(/^x3$/)
    await m.pulsar(MANDO.A)
    await m.irA(/^Seguir jugando/)
    await m.pulsar(MANDO.A)
    await expect.poll(args, { timeout: 15_000 }).toMatch(/InternalResolution=3.*-s .*GPRU01\.s10/)
    await expect(page.getByTestId('menu-ordenador')).toBeHidden()
    await combinacion()
    await m.irA(/^Cerrar el juego/)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('jugar-ordenador')).toBeHidden({ timeout: 10_000 })
    // El mismo juego otra vez: lo que quedaba de la anterior no lo da por cerrado (v0.225.0)
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.A)
    await expect(page.getByText(/Jugando en Dolphin/)).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(1500)
    await expect(page.getByText(/Jugando en Dolphin/)).toBeVisible()
    // Y si la ventana se vuelve a abrir con él en marcha, su menú sigue a mano
    await page.reload()
    await expect(page.getByText(/Jugando en Dolphin/)).toBeVisible({ timeout: 10_000 })
    await combinacion()
    await m.irA(/^Cerrar el juego/)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('jugar-ordenador')).toBeHidden({ timeout: 10_000 })
    await m.irA(/GameCube/)
    await m.pulsar(MANDO.A)
    // Sus opciones, con los trucos y las texturas, y el inicio con el juego en grande
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.X)
    await expect(page.getByTestId('extras-ordenador')).toContainText('Texturas en HD')
    await m.irA(/^Texturas en HD/)
    await page.screenshot({ path: test.info().outputPath('opciones.png') })
    await m.pulsar(MANDO.A)
    await expect(page.getByText(/Deja el pack/)).toBeVisible()
    await m.pulsar(MANDO.B)
    await m.pulsar(MANDO.B)
    await expect(page.getByTestId('detalle-mando')).toContainText('GameCube')
    await m.pulsar(MANDO.ARRIBA)
    await expect(page.getByTestId('detalle-mando')).toContainText('Carrera de prueba')
    await page.screenshot({ path: test.info().outputPath('inicio-juego.png') })
  } finally {
    e.cerrar()
  }
})

test('con qué se juega a la Wii: cada juego empieza con el suyo, se cambia desde el menú y el de verdad se empareja (v0.233.0)', async ({ page }) => {
  const e = await equipo(({ nube, emulacion }) => {
    poner(join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'), copia({ biblioteca: [{ ...ficha(1, 'Prueba de Wii', 'wii', 'Prueba.iso', 4000), serie: 'SMNP01' }] }))
    const disco = Buffer.alloc(4000)
    disco.write('SMNP01')
    Buffer.from([0x5d, 0x1c, 0x9e, 0xa3]).copy(disco, 24)
    poner(join(emulacion, 'Wii', 'Prueba.iso'), disco)
    const d = join(emulacion, 'Emuladores', 'Dolphin-x64')
    poner(join(d, 'portable.txt'), '')
    copyFileSync(join(bin, 'emulador' + EXE), join(d, 'Dolphin.exe'))
  })
  const propia = join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro')
  const abierto = () => JSON.parse(readFileSync(join(e.emulacion, 'Emuladores', 'Dolphin-x64', 'abierto.json'), 'utf8')) as { args: string[]; 'WiimoteNew.ini': string }
  try {
    await page.goto(e.url)
    await page.getByRole('button', { name: /Traer mi biblioteca/ }).click()
    await expect(page.getByTestId('puesta-en-marcha')).toBeVisible({ timeout: 20_000 })
    await page.goto(e.url)
    await page.getByRole('button', { name: /^Wii,/ }).first().click()
    await page.getByRole('button', { name: /^Prueba de Wii/ }).first().click({ delay: 700 })
    const mando = page.getByTestId('mando-wii')
    const dice = page.getByTestId('que-hace-wii')
    await expect(dice).toContainText('«Auto» es el de la Wii cogido de lado')
    await mando.scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath('mando-wii.png') })
    // El de verdad: no lo encuentra, y después sí
    await mando.getByRole('radio', { name: 'De verdad' }).click()
    if (process.platform === 'win32') {
      // En Windows se pregunta al Bluetooth de verdad, y las máquinas de GitHub no lo tienen
      await mando.getByRole('button', { name: /Emparejar/ }).click()
      await expect(page.getByText('El Bluetooth está apagado o no hay')).toBeVisible({ timeout: 20_000 })
    } else {
      poner(join(propia, 'mandos-wii-prueba.txt'), 'true 0 0')
      await mando.getByRole('button', { name: /Emparejar/ }).click()
      await expect(page.getByText(/No se ha encontrado/)).toBeVisible()
      poner(join(propia, 'mandos-wii-prueba.txt'), 'true 1 1')
      await mando.getByRole('button', { name: /Emparejar/ }).click()
      await expect(page.getByText('Mando de la Wii conectado')).toBeVisible()
      await expect(mando).toContainText('Conectado')
    }
    await page.screenshot({ path: test.info().outputPath('mando-wii-real.png') })
    await mando.getByRole('radio', { name: 'Auto' }).click()
    await page.keyboard.press('Escape')
    await page.goto(e.url)
    await page.getByRole('button', { name: /^Wii,/ }).first().click()
    await page.getByRole('button', { name: /^Prueba de Wii/ }).first().click()
    await expect(page.getByText(/Jugando en Dolphin/)).toBeVisible({ timeout: 20_000 })
    await expect.poll(() => abierto()['WiimoteNew.ini']).toContain('Sideways Wiimote = True')
  } finally {
    e.cerrar()
  }
})

test('la pantalla del mando de la Wii U: con Select y R3 o desde el menú, la palanca la toca (v0.230.0)', async ({ page }) => {
  test.skip(process.platform === 'win32', 'En Windows, el ratón es el de verdad')
  const e = await equipo(({ nube, emulacion }) => {
    poner(join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'), copia({ biblioteca: [ficha(1, 'Prueba de Wii U', 'wiiu', 'Prueba.wua', 4000)] }))
    poner(join(emulacion, 'WiiU', 'Prueba.wua'), Buffer.alloc(4000, 1))
    const d = join(emulacion, 'Emuladores', 'Cemu')
    poner(join(d, 'portable', 'settings.xml'), '<content><Hotkeys><modifiers>0 5</modifiers><ExitApplication>0 4</ExitApplication></Hotkeys></content>')
    copyFileSync(join(bin, 'emulador' + EXE), join(d, 'Cemu.exe'))
  })
  const propia = join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro')
  const aMano = async (botones: number, palanca = '0 0', ms = 150) => {
    poner(join(propia, 'palanca-prueba.txt'), palanca)
    poner(join(propia, 'mando-prueba.txt'), String(botones))
    await page.waitForTimeout(ms)
  }
  const hecho = () => readFileSync(join(propia, 'teclas-prueba.txt'), 'utf8').trim().split('\n')
  try {
    await page.goto(e.url)
    await page.getByRole('button', { name: /Traer mi biblioteca/ }).click()
    await expect(page.getByTestId('puesta-en-marcha')).toBeVisible({ timeout: 20_000 })
    await page.goto(e.url)
    await page.getByRole('button', { name: /^Wii U/ }).first().click()
    await page.getByRole('button', { name: /^Prueba de Wii U/ }).first().click()
    await expect(page.getByText(/Jugando en Cemu/)).toBeVisible({ timeout: 20_000 })
    // La orden de cerrar de Cemu era la misma que la del menú
    expect(readFileSync(join(e.emulacion, 'Emuladores', 'Cemu', 'portable', 'settings.xml'), 'utf8')).toContain('<ExitApplication>0 -1<')
    // «Jugando» sale justo antes de arrancar el emulador, y lo que ya estaba pulsado al abrirse no cuenta
    await aMano(0, '0 0', 500)
    await aMano(256 + 2048)
    await aMano(0)
    await aMano(0, '0.8 0', 400)
    await aMano(2048)
    await aMano(0)
    const h = hecho()
    expect(h.slice(0, 2)).toEqual(['pantalla del mando', 'raton 0.50 0.50 false'])
    expect(Number(h.at(-2)!.split(' ')[1])).toBeGreaterThan(0.55)
    expect(h.at(-2)).toMatch(/0\.50 true$/)
    expect(h.at(-1)).toMatch(/0\.50 false$/)
    // Desde el menú, se quita
    await aMano(768)
    await aMano(0)
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: /^Pantalla del mando/ }).click()
    await expect.poll(() => hecho().slice(-2)).toEqual(['pantalla del mando', 'raton 1.00 1.00 false'])
  } finally {
    e.cerrar()
  }
})

test('escribir, cambiar un botón y elegir una carpeta, también con el mando', async ({ page }) => {
  const e = await equipo(({ nube, emulacion }) => {
    poner(join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'), copia({ biblioteca: [ficha(1, 'Carrera de prueba', 'gc', 'Carrera.iso', 4000), ficha(3, 'Otra cosa', 'ps3', 'Otra', 10)] }))
    poner(join(emulacion, 'GameCube', 'Carrera.iso'), isoGc())
    conEmulador(emulacion)
  })
  try {
    const m = await mando(page)
    await page.goto(e.url)
    await m.pulsar(MANDO.ABAJO)
    await m.irA(/Traer mi biblioteca/)
    await m.pulsar(MANDO.A)
    // El aviso sale con la guía, y en Windows se va antes de que se cierre
    await expect(page.getByText(/Tu biblioteca: 2 juegos/)).toBeVisible({ timeout: 20_000 })
    await cerrarGuia(page, m)
    await expect(page.getByText('PlayStation 3').first()).toBeVisible()

    // Las opciones del juego, con X, y una nota escrita con el teclado de la pantalla
    await m.irA(/GameCube/)
    await m.pulsar(MANDO.A)
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.X)
    await m.irA(/^Notas|notas/i)
    await m.pulsar(MANDO.A)
    await expect(page.locator('textarea')).toBeVisible()
    for (let i = 0; i < 20 && !(await page.evaluate(() => document.querySelector('.foco-mando')?.matches('textarea'))); i++) await m.pulsar(i < 10 ? MANDO.ARRIBA : MANDO.ABAJO)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('teclado-mando')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('teclado.png') })
    await m.irA(/^[qQ]$/)
    await m.pulsar(MANDO.A)
    await m.pulsar(MANDO.DERECHA)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('texto-teclado')).toContainText('Qw')
    await m.pulsar(MANDO.B)
    await expect(page.locator('textarea')).toHaveValue('Qw')

    // Una lista nueva, también con el teclado de la pantalla, y el juego que propone la app (v0.229.0)
    await m.pulsar(MANDO.B)
    await expect(page.locator('textarea')).toHaveCount(0)
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.X)
    await m.irA(/Añadir a una lista/)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('listas-del-juego')).toBeVisible()
    await m.irA(/Nombre de la lista/)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('teclado-mando')).toBeVisible()
    await page.waitForTimeout(600)
    await m.irA(/^[qQ]$/)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('texto-teclado')).toContainText('Q')
    await m.pulsar(MANDO.B)
    await expect(page.getByTestId('teclado-mando')).toHaveCount(0)
    await m.irA(/^Crear$/)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('listas-del-juego').getByRole('checkbox', { name: /Q/ })).toHaveAttribute('aria-checked', 'true')
    await page.screenshot({ path: test.info().outputPath('listas.png') })
    await m.pulsar(MANDO.B)
    await expect(page.getByTestId('listas')).toContainText('Q')
    await page.screenshot({ path: test.info().outputPath('biblioteca-lista.png') })
    await m.pulsar(MANDO.B)
    await m.irA(/A qué juego ahora/)
    await m.pulsar(MANDO.A)
    await expect(page.getByTestId('propuesta')).toContainText('Carrera de prueba')
    await page.waitForTimeout(400)
    await page.screenshot({ path: test.info().outputPath('que-juego.png') })
  } finally {
    e.cerrar()
  }
})

test('un solo botón: por Google Drive, lo del iPhone llega al ordenador y lo del ordenador al iPhone', async ({ browser, page }) => {
  test.setTimeout(120_000)
  const google = new DriveFalso()
  const e = await equipo(({ emulacion }) => {
    poner(join(emulacion, 'GameCube', 'Carrera.iso'), isoGc())
    poner(join(emulacion, 'GameCube', 'Juego nuevo.iso'), Buffer.concat([isoGc(), Buffer.from('otro')]))
    conEmulador(emulacion)
  }, '')
  const movil = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  try {
    // El iPhone, con su biblioteca: un juego de GameCube y otro de PlayStation 3, que aquí solo se ve
    await google.poner(movil, 'http://localhost:4199/conectar.html')
    const iphone = await movil.newPage()
    await iphone.goto('http://localhost:4199/')
    await expect(iphone.getByTestId('consolas')).toBeVisible()
    await iphone.getByRole('button', { name: 'Entendido' }).or(iphone.getByRole('button', { name: 'Empezar' })).first().click({ timeout: 3000 }).catch(() => undefined)
    await iphone.evaluate(
      (lista) =>
        new Promise<void>((bien, mal) => {
          const p = indexedDB.open('puchiemulator')
          p.onerror = () => mal(p.error)
          p.onsuccess = () => {
            const tx = p.result.transaction(['juegos', 'sesiones'], 'readwrite')
            for (const j of lista) tx.objectStore('juegos').put(j)
            tx.objectStore('sesiones').add({ juegoId: lista[0].id, nombre: lista[0].nombre, sistema: 'gc', inicio: 1000, fin: 601000, ms: 600000 })
            tx.oncomplete = () => (p.result.close(), bien())
            tx.onerror = () => mal(tx.error)
          }
        }),
      [ficha(1, 'Carrera de prueba', 'gc', 'Carrera.iso', 4000), ficha(3, 'Solo de la Ally', 'ps3', 'Otra', 10)],
    )
    await iphone.reload()
    await iphone.getByRole('button', { name: 'PlayStation 3' }).first().click()
    await expect(iphone.getByTestId('en-ordenador')).toBeVisible()
    await iphone.getByRole('button', { name: /^Solo de la Ally/ }).first().click()
    await expect(iphone.getByText(/se juega en el ordenador/)).toBeVisible()
    await iphone.screenshot({ path: test.info().outputPath('ps3.png') })
    await iphone.goto('http://localhost:4199/')
    await expect(iphone.getByRole('button', { name: 'Sincronizar', exact: true })).toBeHidden()
    await iphone.getByRole('button', { name: 'Ajustes', exact: true }).click()
    await iphone.getByRole('button', { name: /^Sincronizar con el ordenador/ }).click()
    await iphone.getByRole('button', { name: 'Conectar con Google Drive' }).click()
    await expect(iphone.getByText(/Guardado en Google Drive. En esta cuenta aún no hay nada del ordenador/)).toBeVisible({ timeout: 20_000 })
    await expect(iphone.getByText('prueba@example.com')).toBeVisible()
    await iphone.screenshot({ path: test.info().outputPath('ajustes.png') })
    expect(google.ficheros.map((f) => f.name).sort()).toEqual(['Partidas del iPhone.zip', 'PuchiEmulator'])

    // El ordenador, sin iCloud de por medio
    await google.poner(page.context(), 'https://cullera33-puchi.github.io/PuchiEmulator/conectar.html')
    const m = await mando(page)
    await page.goto(e.url)
    await page.getByRole('button', { name: 'Entendido' }).click()
    await m.irA(/^Ajustes/)
    await m.pulsar(MANDO.A)
    await m.irA(/Este ordenador/)
    await m.pulsar(MANDO.A)
    await m.irA(/Conectar con Google Drive/)
    await m.pulsar(MANDO.A)
    await expect(page.getByText(/Sincronizado: 2 juegos nuevos, 1 rato de juego/)).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: test.info().outputPath('ordenador.png') })
    // Un juego que solo está en el ordenador, y otra vez el botón, ahora en el inicio
    await page.evaluate(() => window.dispatchEvent(new Event('anadir-en-ordenador')))
    await page.getByRole('button', { name: 'Añadir el juego' }).click()
    await expect(page.getByText(/1 juego añadido/)).toBeVisible()
    await page.reload()
    await expect.poll(() => google.ficheros.filter((f) => f.appProperties.de === 'windows').length, { timeout: 20_000 }).toBe(1)
    await m.irA(/^Sincronizar/)
    await m.pulsar(MANDO.A)
    await expect(page.getByText('Todo al día')).toBeVisible({ timeout: 20_000 })

    // Si no se puede mirar lo del iPhone, se dice antes de jugar (v0.232.0)
    google.caido = true
    await page.getByRole('button', { name: /^GameCube/ }).first().click()
    await page.getByRole('button', { name: /^Carrera/ }).first().click()
    await expect(page.getByText(/No se ha podido mirar si has jugado después en el iPhone/)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'Jugar sin mirarlo' })).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('sin-mirar.png') })
    google.caido = false
    await page.goto(e.url)

    // Y de vuelta en el iPhone, con el botón del inicio
    await iphone.goto('http://localhost:4199/')
    await iphone.getByRole('button', { name: 'Sincronizar', exact: true }).click()
    await iphone.getByRole('button', { name: /^GameCube/ }).first().click()
    await expect(iphone.getByRole('button', { name: /^Juego nuevo/ }).first()).toBeVisible({ timeout: 20_000 })
    // Con el permiso vigente no se vuelve a preguntar a Google
    expect(google.permisos).toBe(2)

    // Lo que se quita en el ordenador se pregunta en el iPhone, que puede dejarlo (v0.226.0)
    const quitar = async (cual: RegExp) => {
      await page.getByRole('button', { name: /^GameCube/ }).first().click()
      await page.getByRole('button', { name: cual }).first().click({ delay: 900 })
      await page.getByRole('button', { name: 'Quitar de la biblioteca' }).click()
      await expect(page.getByRole('button', { name: cual })).toHaveCount(0)
      await page.reload()
      await page.getByRole('button', { name: /^Sincronizar/ }).first().click()
      await expect(page.getByText('Todo al día')).toBeVisible({ timeout: 20_000 })
      // Al abrirse sincroniza solo
      await iphone.goto('http://localhost:4199/')
    }
    await quitar(/^Juego nuevo/)
    await expect(iphone.getByText('En el ordenador has quitado «Juego nuevo»')).toBeVisible({ timeout: 20_000 })
    await iphone.screenshot({ path: test.info().outputPath('quitado.png') })
    // Las confirmaciones no hacen caso nada más abrirse
    await iphone.waitForTimeout(600)
    await iphone.getByRole('button', { name: 'Quitar también aquí' }).click()
    await expect(iphone.getByText('«Juego nuevo» quitado')).toBeVisible()
    await quitar(/^Carrera/)
    await expect(iphone.getByRole('button', { name: 'Dejarlo aquí' })).toBeVisible({ timeout: 20_000 })
    await iphone.waitForTimeout(600)
    await iphone.getByRole('button', { name: 'Dejarlo aquí' }).click()
    // Ni se pierde aquí, ni vuelve solo allí, ni se pregunta otra vez
    await iphone.goto('http://localhost:4199/')
    await iphone.getByRole('button', { name: 'Sincronizar', exact: true }).click()
    await expect(iphone.getByText('Todo al día')).toBeVisible({ timeout: 20_000 })
    await iphone.waitForTimeout(1500)
    await expect(iphone.getByText(/has quitado/)).toBeHidden()
    await iphone.getByRole('button', { name: /^GameCube/ }).first().click()
    await expect(iphone.getByRole('button', { name: /^Carrera/ }).first()).toBeVisible()
    await expect(iphone.getByRole('button', { name: /^Juego nuevo/ })).toHaveCount(0)
  } finally {
    await movil.close()
    e.cerrar()
  }
})

test('volver a una partida anterior, cambiar los botones de la Switch y suspender, con el mando (v0.225.0)', async ({ page }) => {
  test.skip(process.platform === 'win32', 'En Windows apagaría la máquina')
  const e = await equipo(({ nube, emulacion }) => {
    poner(join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'), copia({ biblioteca: [ficha(1, 'Carrera de prueba', 'gc', 'Carrera.iso', 4000), ficha(2, 'Aventura de prueba', 'switch', 'Aventura.nsp', 3000)] }))
    poner(join(emulacion, 'GameCube', 'Carrera.iso'), isoGc())
    poner(join(emulacion, 'Switch', 'Aventura.nsp'), Buffer.alloc(3000))
    conEmulador(emulacion)
  })
  const gci = join(e.emulacion, 'Emuladores', 'Dolphin-x64', 'User', 'GC', 'EUR', 'Card A', '01-GFZP-prueba.gci')
  const registro = () => readFileSync(join(e.d, 'casa', 'AppData', 'Local', 'PuchiSincro', 'registro.txt'), 'utf8')
  try {
    const m = await mando(page)
    await page.goto(e.url)
    await m.pulsar(MANDO.ABAJO)
    await m.irA(/Traer mi biblioteca/)
    await m.pulsar(MANDO.A)
    await cerrarGuia(page, m)
    // Jugar, y que el juego guarde su partida mientras tanto
    await m.irA(/GameCube/)
    await m.pulsar(MANDO.A)
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.A)
    await expect(page.getByText(/Jugando en Dolphin/)).toBeVisible({ timeout: 20_000 })
    // El telón: todo negro y el nombre en grande
    const capa = page.locator('.hoja-capa.telon > .hoja')
    await expect(capa).toBeVisible()
    expect((await capa.boundingBox())!.width).toBe(page.viewportSize()!.width)
    await page.waitForTimeout(600)
    await page.screenshot({ path: test.info().outputPath('telon.png') })
    poner(gci, 'la de antes')
    await expect(page.getByText(/Has jugado/)).toBeVisible({ timeout: 30_000 })
    poner(gci, 'la de ahora')
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.X)
    await m.irA(/^Partidas anteriores/)
    await m.pulsar(MANDO.A)
    expect(await m.marcado()).toContain('la última')
    await page.screenshot({ path: test.info().outputPath('anteriores.png') })
    // La hoja no hace caso de lo que llega nada más abrirse
    await page.waitForTimeout(500)
    await m.pulsar(MANDO.A)
    await page.waitForTimeout(500)
    await m.pulsar(MANDO.ARRIBA)
    expect(await m.marcado()).toBe('Volver')
    await m.pulsar(MANDO.A)
    await expect(page.getByText(/Partida puesta/)).toBeVisible()
    expect(readFileSync(gci, 'utf8')).toBe('la de antes')
    await m.pulsar(MANDO.B)
    await m.pulsar(MANDO.B)

    // La Switch: con qué emulador, cómo dibuja y qué hace cada botón
    await m.irA(/Nintendo Switch/)
    await m.pulsar(MANDO.A)
    await m.irA(/Aventura de prueba/)
    await m.pulsar(MANDO.X)
    await m.irA(/^Eden$/)
    await m.pulsar(MANDO.A)
    await m.irA(/^En la tele$/)
    await m.pulsar(MANDO.A)
    await expect(page.getByRole('radio', { name: 'Eden' })).toBeChecked()
    await expect(page.getByTestId('recomendado')).toContainText('en la mano y enchufada')
    await m.irA(/^Qué hace cada botón/)
    await page.screenshot({ path: test.info().outputPath('switch.png') })
    await m.pulsar(MANDO.A)
    await expect(page.getByText('ZL', { exact: true }).first()).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('botones-switch.png') })
    // Lo que hace cada uno se lee entero, también en la pantalla de la consola
    expect(await page.locator('.fila-esquema .truncate').evaluateAll((x) => x.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))).toEqual([])
    // El inicio sigue montado debajo de las demás pantallas: se mira que no lo tape nada
    const aLaVista = () =>
      page.locator('button[aria-label="Apagar"]').evaluate((e) => {
        const r = e.getBoundingClientRect()
        return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      })
    for (let i = 0; i < 6 && !(await aLaVista()); i++) {
      await m.pulsar(MANDO.B)
      await page.waitForTimeout(350)
    }

    // En una tele se ve más grande: el inicio cabe también en 390 puntos
    await page.setViewportSize({ width: 693, height: 390 })
    await expect(page.getByTestId('consolas')).toBeVisible()
    await page.waitForTimeout(300)
    const abajo = await page.getByTestId('consolas').evaluate((x) => x.getBoundingClientRect().bottom)
    await page.screenshot({ path: test.info().outputPath('inicio-tele.png') })
    expect(abajo).toBeLessThanOrEqual(390)
    await m.irA(/^Apagar/)
    await m.pulsar(MANDO.A)
    expect(await m.marcado()).toBe('Suspender')
    await page.waitForTimeout(500)
    await page.screenshot({ path: test.info().outputPath('energia.png') })
    await m.pulsar(MANDO.A)
    await expect.poll(registro).toContain('Energía: suspender')
  } finally {
    e.cerrar()
  }
})

test('lo que encontró la revisión: pasar por el estado no lo cambia, el nombre y el aviso van con el mando, y todos los juegos juntos (v0.233.0)', async ({ page }) => {
  const e = await equipo(({ nube, emulacion }) => {
    poner(
      join(nube, 'PuchiEmulator', 'PuchiEmulator-partidas-2027-01-01-10.00.00.puchicopia'),
      copia({
        biblioteca: [{ ...ficha(1, 'Carrera de prueba', 'gc', 'Carrera.iso', 4000), estado: 'terminado', terminado: 1_700_000_000_000, ultimaVez: Date.now() }, ficha(2, 'Otro de prueba', 'ps2', 'Otro.iso', 4000)],
        diario: [{ id: id(1), nombre: 'Carrera de prueba', sistema: 'gc', estado: 'terminado', fecha: 1_700_000_000_000, nota: 8.5 }],
        sesiones: [],
      }),
    )
    poner(join(emulacion, 'GameCube', 'Carrera.iso'), isoGc())
    conEmulador(emulacion)
  })
  try {
    const m = await mando(page)
    await page.goto(e.url)
    await m.pulsar(MANDO.ABAJO)
    await m.irA(/Traer mi biblioteca/)
    await m.pulsar(MANDO.A)
    await cerrarGuia(page, m)

    await m.irA(/Todos los juegos/)
    await page.screenshot({ path: test.info().outputPath('inicio-todos.png') })
    await m.pulsar(MANDO.A)
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.X)
    const hoja = page.getByRole('dialog', { name: 'Carrera de prueba' })
    await expect(hoja).toBeVisible()
    await page.waitForTimeout(500)
    // Con la cruceta por encima de los estados no se quita «Terminado», que borraría la fecha y la nota
    await m.irA(/^\s*Pendiente/, 90)
    for (let i = 0; i < 3; i++) await m.pulsar(MANDO.DERECHA)
    await expect(hoja.getByRole('radio', { name: 'Terminado' })).toBeChecked()
    await expect(hoja).toContainText('85')

    await m.irA(/Cambiar el nombre/, 90)
    await m.pulsar(MANDO.A)
    const nombre = page.getByRole('dialog', { name: 'Cambiar el nombre' })
    await expect(nombre).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: test.info().outputPath('nombre.png') })
    await m.pulsar(MANDO.B)
    await expect(nombre).toBeHidden()

    // Un aviso con «Deshacer»: Select lo pulsa, sin tener que llegar a él
    await m.irA(/Carrera de prueba/)
    await m.pulsar(MANDO.X)
    await expect(hoja).toBeVisible()
    await page.waitForTimeout(500)
    await m.irA(/Quitar de la biblioteca/, 90)
    await m.pulsar(MANDO.A)
    await expect(hoja).toBeHidden()
    await expect(page.getByText('Deshacer')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('aviso.png') })
    await m.pulsar(MANDO.SELECT)
    await expect(page.getByRole('button', { name: /^Carrera de prueba/ })).toBeVisible()
  } finally {
    e.cerrar()
  }
})
