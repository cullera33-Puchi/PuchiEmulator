/**
 * Recorrido de la app en un iPhone simulado con las ROMs de prueba propias (tests/fixtures):
 * añadir juegos, jugar, botones, estados, salir y seguir, y la distribución en horizontal.
 */
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { crc32, gzipSync, inflateRawSync, zstdDecompressSync } from 'node:zlib'
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { huella } from '../../src/lib/sincro/formas'
import { cartucho3ds, programa3ds } from '../n3ds'

const rom = (n: string) => fileURLToPath(new URL(`../fixtures/${n}`, import.meta.url))

// La hoja de bienvenida se da por vista salvo en su propia prueba
test.beforeEach(async ({ page }, info) => {
  if (info.title.includes('bienvenida')) return
  await page.addInitScript(() => {
    // Colores sin corregir (las pruebas comparan colores exactos) y sin el aviso de la copia, salvo en sus pruebas
    if (!localStorage.getItem('puchiemulator-ajustes'))
      localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now() }))
  })
})

/** Color del píxel central de la pantalla del juego. */
async function colorCentral(page: Page): Promise<[number, number, number]> {
  return page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const d = ((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(c.width >> 1, c.height >> 1, 1, 1).data
    return [d[0], d[1], d[2]] as [number, number, number]
  })
}

const CONSOLA: Record<string, string> = { 'prueba.gba': 'Game Boy Advance', 'prueba.gb': 'Game Boy y Game Boy Color', 'prueba.sfc': 'Super Nintendo', 'prueba.nds': 'Nintendo DS', 'prueba-azar.nds': 'Nintendo DS', 'prueba.nes': 'NES', 'prueba.md': 'Mega Drive', 'prueba.sms': 'Master System y Game Gear', 'prueba.gg': 'Master System y Game Gear', 'prueba.z64': 'Nintendo 64', 'prueba-escena.z64': 'Nintendo 64', 'prueba-escena-30.z64': 'Nintendo 64', 'prueba-cuentas.z64': 'Nintendo 64' }

/**
 * Lo que el WebKit de Linux de las pruebas no tiene y el Safari del iPhone sí (v0.41.0; lo comprueba la
 * prueba «capacidades del navegador», que lo deja en el informe)
 */
/**
 * Lee las entradas pedidas de un zip, también las comprimidas con zstd (método 93), como las del volcado de
 * «Capturar fotograma» de Play! (v0.67.0). Recorre el directorio central (sin ZIP64: entradas de menos de 4 GB)
 */
function entradasZip(zip: Buffer, nombres: string[]): Record<string, Uint8Array> {
  let fin = zip.length - 22
  while (fin >= 0 && zip.readUInt32LE(fin) !== 0x06054b50) fin--
  const cuantas = zip.readUInt16LE(fin + 10)
  let p = zip.readUInt32LE(fin + 16)
  const salida: Record<string, Uint8Array> = {}
  for (let i = 0; i < cuantas; i++) {
    const metodo = zip.readUInt16LE(p + 10)
    const comprimido = zip.readUInt32LE(p + 20)
    const largoNombre = zip.readUInt16LE(p + 28)
    const nombre = zip.toString('utf8', p + 46, p + 46 + largoNombre)
    const local = zip.readUInt32LE(p + 42)
    p += 46 + largoNombre + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32)
    if (!nombres.includes(nombre)) continue
    const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const datos = zip.subarray(inicio, inicio + comprimido)
    salida[nombre] = metodo === 93 ? zstdDecompressSync(datos) : metodo === 8 ? inflateRawSync(datos) : datos
  }
  return salida
}

const SIN_WEBGL_HILO = 'La N64 dibuja con WebGL 2 en el hilo del motor, que el WebKit de Linux de las pruebas no tiene'
const SIN_OPFS = 'Los discos de PlayStation se copian a los ficheros privados (OPFS) con acceso síncrono, que el WebKit de Linux de las pruebas no deja usar'

/** Abre la biblioteca de una consola desde el inicio. */
/** Selector de ficheros de la pantalla de arriba: el inicio se queda montado debajo de las apiladas (v0.26.1) */
// Si una prueba falla, lo que ha pasado en la página y su registro de la app van a ficheros que GitHub
// enseña (v0.46.0): con WebKit, las pruebas solo se pueden ver allí
const eventosDe = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const eventos: string[] = []
  eventosDe.set(page, eventos)
  const t0 = Date.now()
  const apuntar = (s: string) => eventos.push(`${((Date.now() - t0) / 1000).toFixed(1)} s ${s.slice(0, 500)}`)
  page.on('console', (m) => apuntar(`consola ${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => apuntar(`error: ${e.message}`))
  page.on('crash', () => apuntar('LA PÁGINA SE HA CAÍDO'))
  page.on('close', () => apuntar('página cerrada'))
  page.on('framenavigated', (f) => f === page.mainFrame() && apuntar(`navega a ${f.url()}`))
  page.on('worker', (w) => {
    apuntar(`hilo: ${w.url()}`)
    w.on('close', () => apuntar(`hilo terminado: ${w.url()}`))
  })
})
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return
  writeFileSync(info.outputPath('eventos.txt'), (eventosDe.get(page) ?? []).slice(-300).join('\n'))
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro')).catch(() => null)
  if (registro) writeFileSync(info.outputPath('registro.txt'), registro.slice(-6000))
})

const selector = (page: Page) => page.locator('.capa:not(.fondo)').getByTestId('selector')

async function entrar(page: Page, consola: string) {
  await page.getByTestId('consolas').getByRole('button', { name: new RegExp(`^${consola},`) }).click()
}

/** Un mando Bluetooth simulado: lo pulsado está en window.__pulsados (botones estándar). Antes de abrir la app */
async function mandoSimulado(page: Page, id = 'Mando de prueba') {
  await page.addInitScript((id) => {
    const w = window as unknown as { __pulsados: number[]; __ejes: number[]; __apretado: Record<number, number> }
    w.__pulsados = []
    w.__ejes = [0, 0, 0, 0]
    w.__apretado = {}
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [
        {
          id,
          index: 0,
          connected: true,
          mapping: 'standard',
          timestamp: performance.now(),
          axes: [...w.__ejes],
          buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: w.__pulsados.includes(i) || (w.__apretado[i] ?? 0) > 0, touched: false, value: w.__pulsados.includes(i) ? 1 : (w.__apretado[i] ?? 0) })),
        },
      ],
    })
  }, id)
  const poner = (...b: number[]) => page.evaluate((x) => void ((window as unknown as { __pulsados: number[] }).__pulsados = x), b)
  const pulsar = async (...b: number[]) => {
    await poner(...b)
    await page.waitForTimeout(150)
    await poner()
    await page.waitForTimeout(150)
  }
  /** Select mantenido y otro botón: los atajos de la app */
  const atajo = async (b: number) => {
    await poner(8)
    await page.waitForTimeout(100)
    await pulsar(8, b)
  }
  /** Las palancas: x e y de la izquierda y de la derecha */
  const ejes = (...e: number[]) => page.evaluate((x) => void ((window as unknown as { __ejes: number[] }).__ejes = x), e)
  /** Un gatillo a medias: lo apretado que va, de 0 a 1 (v0.131.0) */
  const apretar = (b: number, v: number) => page.evaluate(([b, v]) => void ((window as unknown as { __apretado: Record<number, number> }).__apretado = { [b]: v }), [b, v])
  return { poner, pulsar, atajo, ejes, apretar }
}

/** Añade una ROM desde el inicio y entra en la biblioteca de su consola. */
async function anadir(page: Page, fichero: string) {
  await selector(page).setInputFiles(rom(fichero))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible()
  await entrar(page, CONSOLA[fichero])
}

async function pulsar(page: Page, etiqueta: string, ms = 300) {
  const caja = (await page.getByTestId('mando').getByRole('button', { name: etiqueta, exact: true }).boundingBox())!
  await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
}

test('inicio sin juegos, añadir un juego de GBA y jugar con los botones', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(/Añade tus juegos con/)).toBeVisible()
  await expect(page.getByTestId('consolas').getByRole('button', { name: /sin juegos/ })).toHaveCount(18)

  await anadir(page, 'prueba.gba')
  await expect(page.getByRole('button', { name: /prueba.*Game Boy Advance/i })).toBeVisible()

  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByTestId('juego')).toBeVisible()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // GBA: L y R visibles
  await expect(page.getByTestId('mando').getByRole('button', { name: 'L', exact: true })).toBeVisible()

  // Sin pulsar, azul; con A, verde
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await page.mouse.up()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])

  // Deslizar de B a A sin levantar el dedo
  await pulsar(page, 'B', 100)
  const a = (await page.getByTestId('mando').getByRole('button', { name: 'A', exact: true }).boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 5 })
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await page.mouse.up()
})

test('teclado, estados guardados, salir y seguir donde se dejó', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()

  await page.keyboard.down('KeyX')
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await page.keyboard.up('KeyX')

  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Estados guardados' }).click()
  await expect(page.getByRole('button', { name: 'Cargar la ranura 1' })).toBeDisabled()
  await page.getByRole('button', { name: 'Guardar en la ranura 1' }).click()
  await expect(page.getByText('Guardado en «Ranura 1»')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cargar la ranura 1' })).toBeEnabled()
  await page.getByRole('button', { name: 'Cargar la ranura 1' }).click()
  await expect(page.getByText('«Ranura 1» cargado')).toBeVisible()

  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByText(/(\d+ s|min), hoy|Jugado hoy/)).toBeVisible()

  // Opciones del juego: hay estado «auto» para seguir
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await expect(page.getByRole('button', { name: 'Seguir donde lo dejé' })).toBeVisible()
  await page.getByRole('button', { name: 'Seguir donde lo dejé' }).click()
  await expect(page.getByTestId('juego')).toBeVisible()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
})

test('Game Boy: sin L ni R, tema Clásica con el verde original y la pantalla responde a A', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gb')
  await page.getByRole('button', { name: /prueba.*Game Boy/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'clasica')
  await expect(page.getByTestId('mando').getByRole('button', { name: 'L', exact: true })).toHaveCount(0)
  // Verde claro de la Game Boy original; con A, el más oscuro
  await expect.poll(() => colorCentral(page)).toEqual([140, 162, 74])
  await pulsar(page, 'A')
  await expect.poll(async () => (await colorCentral(page)).reduce((a, b) => a + b)).toBeLessThan(150)
  await page.mouse.up()

  // Otro tema y la paleta gris, desde el menú del juego
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Tema/ }).click()
  await page.getByRole('radio', { name: 'Turquesa' }).click()
  await page.getByRole('radio', { name: 'Gris', exact: true }).click()
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'turquesa')
  // Abierto con un toque, sin el aviso del sonido, que es para el mando (v0.85.0)
  await expect(page.getByText(/para oír el juego/)).toHaveCount(0)
  // Pasada la guardia contra toques fantasma (450 ms), tocar el fondo cierra la hoja
  await page.waitForTimeout(500)
  await page.mouse.click(200, 30)
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => colorCentral(page)).toEqual([255, 251, 255])
})

test('un fichero que no es un juego se rechaza', async ({ page }) => {
  await page.goto('/')
  await selector(page).setInputFiles({ name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') })
  await expect(page.getByText(/no es un juego/)).toBeVisible()
  await expect(page.getByTestId('consolas').getByRole('button', { name: /sin juegos/ })).toHaveCount(18)
})

test.describe('en horizontal', () => {
  test.use({ viewport: { width: 844, height: 390 } })

  test('la pantalla queda en el centro y los controles a los lados, sin salirse', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.gba')
    await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    const mando = page.getByTestId('mando')
    const pantalla = (await page.getByTestId('pantalla').boundingBox())!
    const cruceta = (await mando.getByLabel('Cruceta').boundingBox())!
    const a = (await mando.getByRole('button', { name: 'A', exact: true }).boundingBox())!
    const start = (await mando.getByRole('button', { name: 'Start', exact: true }).boundingBox())!
    expect(pantalla.height).toBeGreaterThan(300)
    expect(cruceta.x + cruceta.width).toBeLessThan(844 / 2)
    expect(a.x).toBeGreaterThan(844 / 2)
    for (const c of [cruceta, a, start]) {
      expect(c.x).toBeGreaterThanOrEqual(0)
      expect(c.y + c.height).toBeLessThanOrEqual(390)
    }
    await pulsar(page, 'A')
    await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
    await page.mouse.up()
  })
})

// El iPhone 17 en horizontal: 62 puntos de zona segura a los lados y la isla en uno de ellos (v0.91.0)
/**
 * Cada pieza del mando con su forma de verdad (los brazos de la cruceta, círculos y la isla), pintada en una rejilla
 * de un punto: lo que se pisa, lo que se sale de la pantalla y cuánto tapa cada una de la imagen (v0.101.0)
 */
function piezasDelMando(isla: 'izquierda' | 'derecha') {
  const [ancho, alto] = [innerWidth, innerHeight]
  const caja = (e: Element, redonda: boolean) => {
    const r = e.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height, r: redonda ? Math.min(r.width, r.height) / 2 : 8 }
  }
  const formas = [{ n: 'isla', partes: [{ x: isla === 'izquierda' ? 14 : ancho - 51, y: alto / 2 - 63, w: 37, h: 126, r: 18.5 }] }]
  for (const e of document.querySelectorAll<HTMLElement>('.juego [data-pieza]')) {
    if (!e.offsetWidth) continue
    const n = e.dataset.pieza!
    const redonda = e.classList.contains('palanca')
    if (n === 'botones') formas.push({ n, partes: [...e.querySelectorAll('.control')].map((c) => caja(c, true)) })
    else if (n === 'cruceta' && !redonda) formas.push({ n, partes: [...e.querySelectorAll('.brazo')].map((c) => caja(c, false)) })
    else formas.push({ n, partes: [caja(e, redonda)] })
  }
  const imagen = document.querySelector('[data-testid="pantalla"]')!.getBoundingClientRect()
  const rejilla = new Int16Array(ancho * alto)
  const pisadas: Record<string, number> = {}
  const encima: Record<string, number> = {}
  const fuera: string[] = []
  formas.forEach(({ n, partes }, i) => {
    for (const f of partes) {
      if (n !== 'isla') {
        if (f.x < 0 || f.y < 0 || f.x + f.w > ancho + 0.5 || f.y + f.h > alto + 0.5) fuera.push(n)
        encima[n] = Math.max(encima[n] ?? 0, Math.min(f.x + f.w, imagen.right) - Math.max(f.x, imagen.left))
      }
      for (let y = Math.max(0, Math.ceil(f.y)); y < Math.min(alto, f.y + f.h); y++)
        for (let x = Math.max(0, Math.ceil(f.x)); x < Math.min(ancho, f.x + f.w); x++) {
          const dx = Math.max(f.x + f.r - x, x - (f.x + f.w - f.r), 0)
          const dy = Math.max(f.y + f.r - y, y - (f.y + f.h - f.r), 0)
          if (dx * dx + dy * dy > f.r * f.r) continue
          const otra = rejilla[y * ancho + x]
          if (otra && otra !== i + 1) pisadas[`${formas[otra - 1].n} y ${n}`] = (pisadas[`${formas[otra - 1].n} y ${n}`] ?? 0) + 1
          rejilla[y * ancho + x] = i + 1
        }
    }
  })
  return { nombres: formas.slice(1).map((f) => f.n), fuera, encima, pisadas: Object.keys(pisadas).filter((k) => pisadas[k] > 3) }
}

test.describe('en horizontal, nada encima de la imagen (v0.91.0; todas las consolas, hasta el borde, v0.101.0)', () => {
  test.use({ viewport: { width: 874, height: 402 } })

  // `tapa`: cuánto pueden meterse en la imagen la cruceta, los botones y las palancas
  const consolas: { ficheros: string[]; consola: string; tapa: number; sin?: string }[] = [
    { ficheros: ['prueba.gb'], consola: 'Game Boy y Game Boy Color', tapa: 1 },
    { ficheros: ['prueba.gba'], consola: 'Game Boy Advance', tapa: 14 },
    { ficheros: ['prueba.sfc'], consola: 'Super Nintendo', tapa: 1 },
    { ficheros: ['prueba.md'], consola: 'Mega Drive', tapa: 1 },
    { ficheros: ['prueba-psx.cue', 'prueba-psx.bin'], consola: 'PlayStation', tapa: 1, sin: SIN_WEBGL_HILO },
    { ficheros: ['prueba-ps2.iso'], consola: 'PlayStation 2', tapa: 14, sin: SIN_WEBGL_HILO },
    { ficheros: ['prueba-gc.iso'], consola: 'GameCube', tapa: 14, sin: SIN_WEBGL_HILO },
    // La imagen de la PSP y la PS Vita, casi tan ancha como la pantalla, solo deja sitio a lo pequeño
    { ficheros: ['prueba-psp.iso'], consola: 'PSP', tapa: 50, sin: SIN_WEBGL_HILO },
    { ficheros: ['prueba-vita.zip'], consola: 'PS Vita', tapa: 50, sin: SIN_WEBGL_HILO },
  ]
  for (const { ficheros, consola, tapa, sin } of consolas)
    test(`${consola}: el menú, las herramientas, L y R, Select y Start fuera de la imagen, nada se pisa y nada debajo de la isla`, async ({ page, browserName }) => {
      test.skip(!!sin && browserName === 'webkit', sin)
      test.setTimeout(90_000)
      await page.addInitScript(() => {
        localStorage.setItem('puchiemulator-zona-segura', JSON.stringify({ vertical: { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 }, horizontal: { arriba: 0, abajo: 20, izquierda: 62, derecha: 62 } }))
        const w = window as Window & { __grados?: number }
        w.__grados = 90
        Object.defineProperty(window, 'orientation', { configurable: true, get: () => w.__grados })
      })
      await page.goto('/')
      await selector(page).setInputFiles(ficheros.map(rom))
      await expect(page.getByText(/añadido/i)).toBeVisible({ timeout: 30_000 })
      await entrar(page, consola)
      await page.locator('.capa:not(.fondo)').getByRole('button', { name: /^prueba/i }).first().click()
      await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
      for (const isla of ['izquierda', 'derecha'] as const) {
        await page.evaluate((g) => {
          ;(window as Window & { __grados?: number }).__grados = g
          window.dispatchEvent(new Event('orientationchange'))
          window.dispatchEvent(new Event('resize'))
        }, isla === 'izquierda' ? 90 : -90)
        await expect(page.locator('html')).toHaveAttribute('data-isla', isla)
        await page.waitForTimeout(600)
        const { nombres, fuera, encima, pisadas } = await page.evaluate(piezasDelMando, isla)
        expect(nombres).toEqual(expect.arrayContaining(['cruceta', 'botones', 'menu', ...(consola === 'PS Vita' ? [] : ['guardar']), 'herramientas', 'start']))
        expect(fuera, `fuera de la pantalla, isla a la ${isla}`).toEqual([])
        expect(pisadas, `piezas que se pisan, isla a la ${isla}`).toEqual([])
        for (const n of nombres) expect(encima[n], `${n} encima de la imagen, isla a la ${isla}`).toBeLessThanOrEqual(['cruceta', 'botones', 'palanca', 'palancaIzq'].includes(n) ? tapa : 1)
      }
    })
})

// Las pantallas de la DS y la 3DS con el botón de cambiar de disposición a la vista (v0.187.0) y «Intermedia» (v0.186.0),
// sin mando: nada se pisa ni se sale
for (const vertical of [false, true])
  test.describe(`DS y 3DS con el botón de cambiar de disposición, en ${vertical ? 'vertical' : 'horizontal'}`, () => {
    test.use({ viewport: vertical ? { width: 402, height: 874 } : { width: 874, height: 402 } })
    for (const [fichero, consola, primera, medidas] of [
      ['prueba-3ds.3ds', 'Nintendo 3DS', 'pantallas3ds', ['800x960', '1440x480', '1226x480', '1084x480', '800x480', '640x480']],
      ['prueba.nds', 'Nintendo DS', 'pantallasDS', []],
    ] as const)
      test(`${consola}: nada pisado en ninguna`, async ({ page, browserName }) => {
        test.skip(browserName === 'webkit' && consola === 'Nintendo 3DS', SIN_WEBGL_HILO)
        test.setTimeout(120_000)
        await page.addInitScript(() => localStorage.setItem('puchiemulator-zona-segura', JSON.stringify({ vertical: { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 }, horizontal: { arriba: 0, abajo: 20, izquierda: 62, derecha: 62 } })))
        await page.goto('/')
        await selector(page).setInputFiles(rom(fichero))
        await expect(page.getByText(/añadido/i)).toBeVisible({ timeout: 30_000 })
        const pasos = ['apiladas', 'lado', ...(consola === 'Nintendo 3DS' ? ['intermedia'] : []), 'grande', 'una-arriba', 'una-abajo']
        await page.evaluate(async ([pasos, primera]) => {
          const bd = await new Promise<IDBDatabase>((r) => { const p = indexedDB.open('puchiemulator'); p.onsuccess = () => r(p.result) })
          const [j] = await new Promise<{ id: string }[]>((r) => { const p = bd.transaction('juegos').objectStore('juegos').getAll(); p.onsuccess = () => r(p.result) })
          bd.close()
          const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
          localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, mandos: { [j.id]: { [primera as string]: 'apiladas', pasosPantallas: pasos } } }))
        }, [pasos, primera] as const)
        await page.reload()
        await entrar(page, consola)
        await page.locator('.capa:not(.fondo)').getByRole('button', { name: /^prueba/i }).first().click()
        await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
        for (const [i, paso] of pasos.entries()) {
          await expect(page.getByTestId('juego')).toHaveAttribute('data-pantallas', paso.startsWith('una') ? 'una' : paso)
          if (medidas.length) await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe(medidas[i])
          await page.waitForTimeout(500)
          await page.screenshot({ path: test.info().outputPath(`${i}-${paso}.png`) })
          const { fuera, pisadas } = await page.evaluate(piezasDelMando, 'izquierda' as const)
          expect.soft(fuera, `${paso}: fuera`).toEqual([])
          // La isla del ayudante es la de horizontal
          expect.soft(pisadas.filter((p) => !vertical || !p.startsWith('isla')), `${paso}: pisadas`).toEqual([])
          await page.getByRole('button', { name: 'Cambiar de disposición' }).click()
        }
        await expect(page.getByTestId('juego')).toHaveAttribute('data-pantallas', 'apiladas')
        // Con el juego en libro, el botón es una tercera herramienta: «Soplar» tapaba el menú (v0.195.0)
        if (consola !== 'Nintendo DS' || vertical) return
        for (const libro of ['libro-derecha', 'libro-izquierda']) {
          await page.evaluate((libro) => {
            const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes')!)
            for (const m of Object.values(a.mandos) as Record<string, unknown>[]) m.pantallasDS = libro
            localStorage.setItem('puchiemulator-ajustes', JSON.stringify(a))
          }, libro)
          await page.reload()
          await entrar(page, consola)
          await page.locator('.capa:not(.fondo)').getByRole('button', { name: /^prueba/i }).first().click()
          await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
          await page.waitForTimeout(500)
          await page.screenshot({ path: test.info().outputPath(`${libro}.png`) })
          const { fuera, pisadas } = await page.evaluate(piezasDelMando, 'izquierda' as const)
          expect.soft(fuera, `${libro}: fuera`).toEqual([])
          expect.soft(pisadas, `${libro}: pisadas`).toEqual([])
        }
      })
  })

// El iPhone como volante y los botones para conducir (v0.160.0), con el movimiento imitado
test.describe('el iPhone como volante (v0.160.0)', () => {
  test.use({ viewport: { width: 874, height: 402 } })

  /** Como en Safari: hay que pedirlo en un toque. Guarda lo último que se manda al hilo del juego */
  const preparar = (page: Page) =>
    page.addInitScript(() => {
      localStorage.setItem('puchiemulator-zona-segura', JSON.stringify({ vertical: { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 }, horizontal: { arriba: 0, abajo: 20, izquierda: 62, derecha: 62 } }))
      const w = window as unknown as { __grados: number; __pedido: string; __mandado: unknown }
      w.__grados = 90
      Object.defineProperty(window, 'orientation', { configurable: true, get: () => w.__grados })
      w.__pedido = ''
      Object.assign(DeviceMotionEvent, {
        requestPermission: async () => {
          if (w.__pedido !== 'granted' && !navigator.userActivation.isActive) throw new DOMException('sin toque', 'NotAllowedError')
          return (w.__pedido = 'granted')
        },
      })
      const enviar = Worker.prototype.postMessage as (this: Worker, ...a: unknown[]) => void
      Worker.prototype.postMessage = function (this: Worker, ...a: unknown[]) {
        const buscar = (x: unknown, n = 0): void => {
          if (!x || typeof x !== 'object' || n > 4 || ArrayBuffer.isView(x)) return
          if (Array.isArray((x as { palanca?: unknown }).palanca)) w.__mandado = { palanca: (x as { palanca: number[] }).palanca, mascara: (x as { mascara: number }).mascara, gatillos: (x as { gatillos?: number[] }).gatillos }
          else for (const v of Object.values(x)) buscar(v, n + 1)
        }
        buscar(a[0])
        return enviar.apply(this, a)
      } as typeof Worker.prototype.postMessage
    })
  /** Gira el iPhone a la derecha tantos grados, con la isla a la izquierda y la pantalla un poco echada hacia atrás */
  const girar = (page: Page, grados: number) =>
    page.evaluate((g) => {
      const a = ((180 + g) * Math.PI) / 180
      const gravedad = { x: Math.cos(a) * 8, y: Math.sin(a) * 8, z: -5.6 }
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: gravedad, acceleration: { x: 0, y: 0, z: 0 } }))
    }, grados)
  const mandado = (page: Page) => page.evaluate(() => (window as unknown as { __mandado?: { palanca: number[]; mascara: number; gatillos?: number[] } }).__mandado)

  test('PlayStation 2: girar el iPhone mueve la palanca, se centra, y los pedales aceleran y frenan', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(90_000)
    await preparar(page)
    await page.goto('/')
    await selector(page).setInputFiles(rom('prueba-ps2.iso'))
    await entrar(page, 'PlayStation 2')
    await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect(page.getByTestId('palanca-izquierda')).toBeVisible()
    // Se activa en Menú, Mando
    const abrirMando = async () => {
      await page.getByRole('button', { name: 'Menú', exact: true }).click()
      await page.getByRole('button', { name: /^Mando/ }).click()
    }
    await abrirMando()
    await page.getByRole('switch', { name: 'Girar el iPhone como un volante' }).click()
    await expect(page.getByRole('switch', { name: 'Botones para conducir' })).toHaveAttribute('aria-checked', 'true')
    await girar(page, 12)
    await expect(page.getByTestId('volante-ahora')).toHaveText('12 grados a la derecha')
    await page.getByTestId('volante-ahora').scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath('volante-ajustes.png') })
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    // A la derecha a fondo, a la izquierda a medias y recto
    await expect(async () => {
      await girar(page, 40)
      expect((await mandado(page))?.palanca).toEqual([1, 0])
    }).toPass({ timeout: 10_000 })
    await girar(page, -15.75)
    await expect.poll(async () => (await mandado(page))?.palanca[0]).toBeCloseTo(-0.5, 1)
    await page.getByRole('button', { name: 'Centrar el volante' }).click()
    await expect.poll(async () => (await mandado(page))?.palanca).toEqual([0, 0])
    // Los pedales: ✕ y □. Sin palancas en la pantalla, con ○ y △ pequeños
    await expect(page.getByTestId('palanca-izquierda')).toHaveCount(0)
    for (const [nombre, bit] of [['Acelerar', 1 << 0], ['Frenar', 1 << 1]] as const) {
      const c = (await page.getByTestId('mando').getByRole('button', { name: nombre }).boundingBox())!
      expect(c.width).toBeGreaterThan(90)
      expect(c.height).toBeGreaterThan(120)
      await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2)
      await page.mouse.down()
      await expect.poll(async () => (await mandado(page))?.mascara).toBe(bit)
      await page.mouse.up()
      await expect.poll(async () => (await mandado(page))?.mascara).toBe(0)
    }
    await expect(page.locator('.otros-botones .control')).toHaveCount(2)
    await page.screenshot({ path: test.info().outputPath('volante-ps2.png') })
    // Se cambia el pedal, y sin los botones para conducir vuelven los de siempre
    await abrirMando()
    await page.getByRole('radiogroup', { name: 'Acelerar con' }).getByRole('radio', { name: 'R2' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect(page.getByTestId('mando').getByRole('button', { name: 'Acelerar' })).toHaveText('R2Acelerar')
    await expect(page.locator('.otros-botones .control')).toHaveCount(3)
    await abrirMando()
    await page.getByRole('switch', { name: 'Botones para conducir' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect(page.getByTestId('palanca-izquierda')).toBeVisible()
    // Al abrir la app otra vez hace falta un toque: se pide con el primero
    await page.reload()
    await entrar(page, 'PlayStation 2')
    await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect(async () => {
      await page.mouse.click(437, 200)
      await girar(page, 40)
      expect((await mandado(page))?.palanca).toEqual([1, 0])
    }).toPass({ timeout: 15_000 })
    const registro = () => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
    await expect.poll(registro, { timeout: 15_000 }).toContain('Volante con el iPhone')
    expect(await registro()).not.toContain('El emulador ha fallado')
  })

  test('con el Kishi puesto: gatillos para acelerar y frenar, la palanca solo manda si se mueve y Select con L2 centra (v0.161.0)', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(90_000)
    const mando = await mandoSimulado(page, 'Razer Kishi V3 Extended Gamepad')
    await preparar(page)
    await page.goto('/')
    await selector(page).setInputFiles(rom('prueba-ps2.iso'))
    await entrar(page, 'PlayStation 2')
    await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
    await page.getByRole('switch', { name: 'Girar el iPhone como un volante' }).click()
    await expect(page.getByRole('switch', { name: 'Gatillos como acelerador y freno' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByText('Volante puesto. Para centrarlo')).toBeVisible()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await mando.apretar(7, 0.5)
    await expect.poll(async () => (await mandado(page))?.gatillos).toEqual([0, 0.5])
    await mando.apretar(7, 0)
    // Con el mando, solo la imagen: ni pedales ni herramientas
    await expect(page.getByTestId('juego')).toHaveClass(/solo-imagen/)
    await expect(page.getByTestId('mando').getByRole('button', { name: 'Acelerar' })).toBeHidden()
    await page.screenshot({ path: test.info().outputPath('volante-kishi.png') })
    const ejes = (x: number) => page.evaluate((v) => void ((window as unknown as { __ejes: number[] }).__ejes = [v, 0, 0, 0]), x)
    const palanca = async () => (await mandado(page))?.palanca[0] ?? 0
    // La palanca mal centrada no quita el volante; movida de verdad, sí
    await ejes(0.12)
    await girar(page, -40)
    await expect.poll(palanca).toBe(-1)
    await page.waitForTimeout(200)
    expect(await palanca()).toBe(-1)
    await ejes(0.9)
    await expect.poll(palanca).toBeGreaterThan(0.5)
    await ejes(0)
    await expect.poll(palanca).toBe(-1)
    await mando.pulsar(8, 6)
    await expect(page.getByText('Volante centrado')).toBeVisible()
    await expect.poll(palanca).toBe(0)
    expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('Cámara lenta')
  })

  // Las demás consolas: los pedales no pisan nada ni caen bajo la isla, en ninguno de los dos lados
  for (const { ficheros, consola, tapa } of [
    { ficheros: ['prueba-ps2.iso'], consola: 'PlayStation 2', tapa: 14 },
    { ficheros: ['prueba-gc.iso'], consola: 'GameCube', tapa: 14 },
    { ficheros: ['prueba-escena.z64'], consola: 'Nintendo 64', tapa: 14 },
    { ficheros: ['prueba-dc.gdi', 'prueba-dc-01.bin', 'prueba-dc-02.raw', 'prueba-dc-03.bin'], consola: 'Dreamcast', tapa: 14 },
    { ficheros: ['prueba-psp.iso'], consola: 'PSP', tapa: 150 },
    { ficheros: ['prueba-vita.zip'], consola: 'PS Vita', tapa: 150 },
    { ficheros: ['prueba-3ds.3ds'], consola: 'Nintendo 3DS', tapa: 150 },
    { ficheros: ['prueba-psx.cue', 'prueba-psx.bin'], consola: 'PlayStation', tapa: 14 },
  ])
    test(`${consola}: los botones para conducir, en su sitio`, async ({ page, browserName }) => {
      test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
      test.setTimeout(90_000)
      await preparar(page)
      await page.goto('/')
      await selector(page).setInputFiles(ficheros.map(rom))
      await expect(page.getByText(/añadido/i)).toBeVisible({ timeout: 30_000 })
      await entrar(page, consola)
      await page.locator('.capa:not(.fondo)').getByRole('button', { name: /^prueba/i }).first().click()
      await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
      await page.getByRole('button', { name: 'Menú', exact: true }).click()
      await page.getByRole('button', { name: /^Mando/ }).click()
      if (consola === 'PlayStation') await page.getByRole('switch', { name: 'Palancas analógicas' }).click()
      await page.getByRole('switch', { name: 'Girar el iPhone como un volante' }).click()
      await page.getByRole('button', { name: 'Volver al menú' }).click()
      await page.getByRole('button', { name: 'Seguir jugando' }).click()
      for (const isla of ['izquierda', 'derecha'] as const) {
        await page.evaluate((g) => {
          ;(window as unknown as { __grados: number }).__grados = g
          window.dispatchEvent(new Event('orientationchange'))
          window.dispatchEvent(new Event('resize'))
        }, isla === 'izquierda' ? 90 : -90)
        await expect(page.locator('html')).toHaveAttribute('data-isla', isla)
        await page.waitForTimeout(600)
        await page.screenshot({ path: test.info().outputPath(`conducir-${isla}.png`) })
        const { nombres, fuera, encima, pisadas } = await page.evaluate(piezasDelMando, isla)
        expect(nombres).toEqual(expect.arrayContaining(['acelerar', 'frenar', 'cruceta', 'botones', 'menu', 'herramientas', 'start']))
        expect(fuera, `fuera de la pantalla, isla a la ${isla}`).toEqual([])
        expect(pisadas, `piezas que se pisan, isla a la ${isla}`).toEqual([])
        for (const n of nombres) expect(encima[n], `${n} encima de la imagen, isla a la ${isla}`).toBeLessThanOrEqual(tapa)
      }
    })
})

// Con el mando para juegos de rol, en las dos orientaciones y con una o dos manos (v0.111.0)
test.describe('mando para juegos de rol en Saturn y Dreamcast (v0.111.0)', () => {
  test.use({ viewport: { width: 402, height: 874 } })
  const casos = [
    {
      ficheros: ['prueba-saturn.cue', 'prueba-saturn.bin'],
      consola: 'Saturn',
      sin: SIN_OPFS,
      aceptar: ['A', 'C'],
      menu: ['X', 'Y', 'Z', 'Start'],
      correr: ['B', 'X', 'Y', 'Z'],
      // El disco de prueba: azul en reposo y verde con A
      responde: async (page: Page) => {
        await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('azul')
        await pulsar(page, 'A')
        await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')
        await page.mouse.up()
      },
    },
    {
      ficheros: ['prueba-dc.gdi', 'prueba-dc-01.bin', 'prueba-dc-02.raw', 'prueba-dc-03.bin'],
      consola: 'Dreamcast',
      sin: SIN_WEBGL_HILO,
      aceptar: ['A', 'B'],
      // El de arriba, el primero, como △ en la PlayStation
      menu: ['Y', 'X', 'Start'],
      correr: ['B', 'A', 'X'],
      // Cada botón enciende su cuadro
      responde: async (page: Page) => {
        await expect.poll(async () => parecido(await puntoDc(page, 65, 65), [64, 64, 64]), { timeout: 60_000 }).toBe(true)
        await pulsar(page, 'A')
        await expect.poll(async () => parecido(await puntoDc(page, 65, 65), [255, 255, 255]), { timeout: 15_000 }).toBe(true)
        await page.mouse.up()
      },
    },
  ]
  for (const { ficheros, consola, sin, aceptar, menu, correr, responde } of casos)
    test(`${consola}: el de aceptar grande, menú y correr a elegir, y nada se pisa ni tapa la imagen`, async ({ page, browserName }, info) => {
      test.skip(browserName === 'webkit', sin)
      test.setTimeout(150_000)
      await page.addInitScript(() => {
        localStorage.setItem('puchiemulator-zona-segura', JSON.stringify({ vertical: { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 }, horizontal: { arriba: 0, abajo: 20, izquierda: 62, derecha: 62 } }))
        const w = window as Window & { __grados?: number }
        w.__grados = 0
        Object.defineProperty(window, 'orientation', { configurable: true, get: () => w.__grados })
      })
      await page.goto('/')
      await selector(page).setInputFiles(ficheros.map(rom))
      await expect(page.getByText(`Juego añadido a ${consola}`)).toBeVisible({ timeout: 30_000 })
      await entrar(page, consola)
      await page.getByRole('button', { name: new RegExp(`^prueba.*, ${consola}`) }).first().click()
      await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
      const mando = page.getByTestId('mando')
      const enMando = async (hacer: () => Promise<void>) => {
        await page.getByRole('button', { name: 'Menú', exact: true }).click()
        await page.getByRole('button', { name: /^Mando/ }).click()
        await hacer()
        await page.getByRole('button', { name: 'Volver al menú' }).click()
        await page.getByRole('button', { name: 'Seguir jugando' }).click()
      }
      const opciones = (grupo: string) => page.getByRole('radiogroup', { name: grupo }).getByRole('radio').allTextContents()
      await enMando(async () => {
        await page.getByRole('switch', { name: 'Mando para juegos de rol' }).click()
        expect(await opciones('Aceptar con')).toEqual(aceptar)
        expect(await opciones('Botón de menú')).toEqual(menu)
        expect(await opciones('Correr con')).toEqual(correr)
      })
      const girar = async (grados: number, ancho: number, alto: number) => {
        await page.setViewportSize({ width: ancho, height: alto })
        await page.evaluate((g) => {
          ;(window as Window & { __grados?: number }).__grados = g
          window.dispatchEvent(new Event('orientationchange'))
          window.dispatchEvent(new Event('resize'))
        }, grados)
        await page.waitForTimeout(700)
      }
      /** Los botones están todos, nada se sale, se pisa ni tapa la imagen, y el de aceptar es el grande */
      const mirar = async (como: string, grande: string, isla: 'izquierda' | 'derecha' | null, tapa: number) => {
        await page.screenshot({ path: info.outputPath(`${como.replaceAll(' ', '-')}.png`) })
        const { fuera, encima, pisadas } = await page.evaluate(piezasDelMando, isla ?? 'izquierda')
        expect(fuera, `fuera de la pantalla, ${como}`).toEqual([])
        expect(pisadas.filter((x) => isla || !x.includes('isla')), `se pisan, ${como}`).toEqual([])
        if (isla) for (const [n, puntos] of Object.entries(encima)) expect(puntos, `${n} encima de la imagen, ${como}`).toBeLessThanOrEqual(['cruceta', 'botones', 'palancaIzq'].includes(n) ? tapa : 1)
        const anchos = await mando.locator('.botones-accion [data-boton]').evaluateAll((l) => l.map((e) => [e.getAttribute('aria-label') ?? '', e.getBoundingClientRect().width] as const))
        const elGrande = anchos.reduce((a, b) => (b[1] > a[1] ? b : a))
        expect(elGrande[0], como).toBe(grande)
        for (const [n, w] of anchos) expect(w, `${n}, ${como}`).toBeGreaterThanOrEqual(30)
      }
      await mirar('vertical', 'A', null, 0)
      await responde(page)
      await girar(90, 874, 402)
      await mirar('horizontal', 'A', 'izquierda', 14)
      await girar(-90, 874, 402)
      await mirar('horizontal con la isla a la derecha', 'A', 'derecha', 14)
      await girar(0, 402, 874)
      // Con una mano y con el otro para aceptar: correr pasa al que toca
      await enMando(async () => {
        await page.getByRole('radiogroup', { name: 'Aceptar con' }).getByRole('radio', { name: aceptar[1] }).click()
        await page.getByRole('radio', { name: 'Una mano' }).click()
      })
      await mirar('una mano en vertical', aceptar[1], null, 0)
      const corre = mando.getByRole('button', { name: /^Correr con .* fijo$/ })
      await corre.click()
      await expect(corre).toHaveAttribute('aria-pressed', 'true')
      await corre.click()
      await expect(corre).toHaveAttribute('aria-pressed', 'false')
      await girar(90, 874, 402)
      await mirar('una mano en horizontal', aceptar[1], null, 0)
    })
})

test.describe('mando enganchado al iPhone: Razer Kishi V3 (v0.91.0)', () => {
  test.use({ viewport: { width: 874, height: 402 } })
  const KISHI = 'Razer Kishi V3 Extended Gamepad'
  const guardado = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}'))

  test('solo la imagen, L3 acelera mientras se mantiene, R3 abre el menú, y cada botón hace lo que se elija', async ({ page }) => {
    const { poner, pulsar } = await mandoSimulado(page, KISHI)
    await page.goto('/')
    // El inicio, en horizontal, a cuatro columnas
    await selector(page).setInputFiles(['prueba.gba', 'prueba.gb', 'prueba.sfc', 'prueba.nes'].map(rom))
    await expect(page.getByText(/añadidos/i)).toBeVisible()
    const filas = await page.getByTestId('consolas').locator(':scope > div').evaluateAll((l) => new Set(l.slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().top))).size)
    expect(filas).toBe(1)
    await entrar(page, 'Game Boy Advance')
    await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
    const juego = page.getByTestId('juego')
    await pulsar(1)
    await expect(juego).toHaveClass(/solo-imagen/)
    await expect(page.getByTestId('mando').getByLabel('Cruceta')).toBeHidden()
    await expect(page.getByRole('button', { name: 'Menú', exact: true })).toBeHidden()
    expect((await page.getByTestId('pantalla').boundingBox())!.height).toBe(402)
    expect((await guardado(page)).mandoFisico.modelo).toBe(KISHI)

    // L3 (un botón trasero): avance rápido solo mientras se mantiene
    await poner(10)
    await expect(page.getByTestId('marca-avance')).toBeVisible()
    await poner()
    await expect(page.getByTestId('marca-avance')).toBeHidden()

    // R2 es la R en la GBA. R3 (el otro botón trasero): el menú. Ahí se le da la A a R2, para toda la consola
    await poner(7)
    await page.waitForTimeout(400)
    expect(await colorCentral(page)).not.toEqual([0, 251, 0])
    await poner()
    await pulsar(11)
    await page.getByRole('button', { name: /^Mando/ }).click()
    await page.getByRole('button', { name: /^Qué hace cada botón/ }).click()
    const reparto = page.getByTestId('reparto-mando')
    await expect(reparto.getByRole('button', { name: 'L3, pulsar la palanca izquierda: Avance rápido mientras lo mantienes' })).toBeVisible()
    await expect(reparto.getByRole('button', { name: 'R3, pulsar la palanca derecha: Menú del juego' })).toBeVisible()
    await reparto.getByRole('button', { name: 'R2, el gatillo: R' }).click()
    await page.getByRole('button', { name: 'A', exact: true }).last().click()
    await expect(reparto.getByRole('button', { name: 'R2, el gatillo: A' })).toBeVisible()
    // Y, solo en este juego, L2 guarda
    await page.getByRole('radio', { name: 'Solo este juego' }).click()
    await reparto.getByRole('button', { name: 'L2, el gatillo: L' }).click()
    await page.getByRole('button', { name: 'Guardado rápido', exact: true }).last().click()
    await expect(reparto.getByRole('button', { name: 'L2, el gatillo: Guardado rápido' })).toBeVisible()
    const a = await guardado(page)
    expect(a.mandoFisico.repartos).toEqual({ gba: { 7: 'A' } })
    expect(Object.values(a.mandos as Record<string, { reparto?: unknown }>).map((m) => m.reparto)).toEqual([{ 6: 'app:guardar' }])
    // Las hojas se cierran con B (la que lleva la letra, v0.95.0) y el juego sigue: R2 es la A y L2 guarda
    for (let i = 0; i < 4 && (await page.getByRole('dialog').count()); i++) {
      await pulsar(1)
      await page.waitForTimeout(500)
    }
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await poner(7)
    await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
    await poner()
    await pulsar(6)
    await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
    // Al tocar la pantalla vuelven los botones y el menú
    await page.mouse.click(437, 200)
    await expect(juego).not.toHaveClass(/solo-imagen/)
    await expect(page.getByRole('button', { name: 'Menú', exact: true })).toBeVisible()
  })

  test('la DS se ve lado a lado si no se ha elegido otra cosa, y tocar su pantalla no saca los botones', async ({ page }) => {
    const { pulsar } = await mandoSimulado(page, KISHI)
    await page.goto('/')
    await anadir(page, 'prueba.nds')
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
    const juego = page.getByTestId('juego')
    await pulsar(1)
    await expect(juego).toHaveClass(/solo-imagen/)
    await expect(juego).toHaveAttribute('data-disposicion', 'lado')
    const caja = (await page.getByTestId('pantalla').boundingBox())!
    expect(caja.width / caja.height).toBeCloseTo(512 / 192, 1)
    await page.mouse.click(caja.x + caja.width * 0.75, caja.y + caja.height / 2)
    await expect(juego).toHaveClass(/solo-imagen/)
    // No se guarda como elegido: sin el mando, el juego sigue como lo tenía
    expect((await guardado(page)).pantallasDS ?? 'apiladas').toBe('apiladas')
  })

  test('la 3DS sale en «Intermedia» si no se ha elegido otra cosa: la táctil, a la derecha en el centro y más grande (v0.186.0)', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(120_000)
    const { poner, pulsar } = await mandoSimulado(page, KISHI)
    await page.goto('/')
    await selector(page).setInputFiles(rom('prueba-3ds.3ds'))
    await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
    await entrar(page, 'Nintendo 3DS')
    await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    const juego = page.getByTestId('juego')
    await pulsar(1)
    await expect(juego).toHaveClass(/solo-imagen/)
    await expect(juego).toHaveAttribute('data-pantallas', 'intermedia')
    await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('1226x480')
    const c = await imagenColocada(page, 613 / 240)
    // El color de la táctil, en su centro vertical; encima y debajo de ella, negro
    const [x, y] = [(400 + (220 * 2) / 3) / 613, (40 + (150 * 2) / 3) / 240]
    await page.mouse.move(c.x + c.width * x, c.y + c.height * y)
    await page.mouse.down()
    await expect.poll(async () => parecido(await punto3ds(page, x, y), [224, 32, 192]), { timeout: 15_000 }).toBe(true)
    await page.mouse.up()
    for (const v of [0.05, 0.95]) expect((await punto3ds(page, 0.85, v)).slice(0, 3)).toEqual([0, 0, 0])
    // No se guarda como elegido: sin el mando, el juego sigue como lo tenía
    expect((await guardado(page)).pantallas3ds ?? 'apiladas').toBe('apiladas')

    // Select pulsando la palanca derecha (v0.187.0): solo la de arriba, solo la táctil y otra vez las dos
    const siguiente = async (medida: string) => {
      await poner(8)
      await page.waitForTimeout(100)
      await pulsar(8, 11)
      await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe(medida)
    }
    await siguiente('800x480')
    await siguiente('640x480')
    await siguiente('1226x480')
    // Con las elegidas para este juego, en Menú, Pantalla. Una sola pulsación suelta sigue cambiando la principal
    await pulsar(11)
    await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('1172x480')
    await poner(8)
    await page.waitForTimeout(100)
    await pulsar(8, 9)
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    const pasos = page.getByRole('group', { name: 'Disposiciones del botón' })
    await expect(pasos.getByRole('checkbox', { checked: true })).toHaveCount(3)
    for (const n of ['Intermedia', 'Solo la táctil', 'Lado a lado']) await pasos.getByRole('checkbox', { name: n }).click()
    await expect(pasos.getByRole('checkbox', { checked: true })).toHaveCount(2)
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await siguiente('1440x480')
    await siguiente('800x480')
    await siguiente('1440x480')
  })

  test('Ajustes, Mando: el último mando, solo la imagen y los pasos de los botones traseros', async ({ page }) => {
    await page.addInitScript((id) => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, ultimaCopia: Date.now(), mandoFisico: { porEtiqueta: false, ocultarBotones: true, modelo: id } })), KISHI)
    await page.goto('/')
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
    await expect(page.getByTestId('modelo-mando')).toHaveText('Razer Kishi V3')
    await expect(page.getByTestId('traseros-kishi')).toContainText('L3')
    const solo = page.getByRole('radiogroup', { name: 'Solo la imagen al jugar con el mando' })
    await expect(solo.getByRole('radio', { name: 'Automático' })).toHaveAttribute('aria-checked', 'true')
    await solo.getByRole('radio', { name: 'Nunca' }).click()
    expect((await guardado(page)).mandoFisico.soloImagen).toBe('no')
  })

  const conKishi = (page: Page) =>
    page.addInitScript((id) => {
      const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
      a.mandoFisico ??= { porEtiqueta: false, ocultarBotones: true, modelo: id }
      localStorage.setItem('puchiemulator-ajustes', JSON.stringify(a))
    }, KISHI)

  test('vista de consola: todo a la vista, la ayuda de los botones, L1 y R1 cambian de consola, Y a favoritos y el menú en dos columnas (v0.95.0)', async ({ page }) => {
    test.setTimeout(90_000)
    await conKishi(page)
    const { pulsar, atajo, ejes } = await mandoSimulado(page, KISHI)
    await page.goto('/')
    await selector(page).setInputFiles(['prueba.gba', 'prueba.gb', 'prueba.sfc', 'prueba.nes'].map(rom))
    await expect(page.getByText(/añadidos/i)).toBeVisible()
    const consolas = page.getByTestId('consolas')
    // Una fila, sin barra de ayuda hasta usar el mando
    await expect(consolas.getByRole('button', { name: /, 1 juego$/ })).toHaveCount(4)
    expect(await consolas.locator(':scope > button').evaluateAll((l) => new Set(l.map((e) => Math.round(e.getBoundingClientRect().top))).size)).toBe(1)
    const ayuda = page.getByTestId('ayuda-mando')
    await expect(ayuda).toHaveCount(0)
    await pulsar(13)
    await expect(ayuda).toContainText('Abrir')
    // A, la de abajo, abre; en la biblioteca, R1 y L1 pasan de una consola a otra
    await pulsar(0)
    await expect(ayuda).toContainText('Otra consola')
    const titulo = page.locator('.capa:not(.fondo) h1')
    const primera = await titulo.textContent()
    await pulsar(5)
    await expect(titulo).not.toHaveText(primera!)
    const segunda = await titulo.textContent()
    await expect.poll(() => marcado(page)).toMatch(/^prueba, /)
    await pulsar(4)
    await expect(titulo).toHaveText(primera!)
    // En la primera, L1 no hace nada
    await pulsar(4)
    await expect(titulo).toHaveText(primera!)
    await expect.poll(() => marcado(page)).toMatch(/^prueba, /)
    // Y, a favoritos; otra vez, fuera
    await pulsar(3)
    await expect(page.getByText('«prueba», en favoritos')).toBeVisible()
    await expect(page.getByLabel('Favorito')).toBeVisible()
    await pulsar(3)
    await expect(page.getByText('«prueba», fuera de favoritos')).toBeVisible()

    // A abre el juego. Select y Start: el menú, ancho y en dos columnas, con lo primero ya marcado
    await pulsar(0)
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
    await pulsar(12)
    await atajo(9)
    await expect.poll(() => marcado(page)).toBe('Seguir jugando')
    await expect(ayuda).toContainText('Cerrar')
    const filas = page.locator('.menu-dos-columnas > .fila')
    expect(await filas.evaluateAll((l) => new Set(l.map((e) => Math.round(e.getBoundingClientRect().left))).size)).toBe(2)
    // A la derecha, la otra columna; y la palanca derecha baja la hoja
    await pulsar(15)
    const otra = await page.locator('.foco-mando').boundingBox()
    expect(otra!.x).toBeGreaterThan(437)
    const hoja = page.getByRole('dialog', { name: 'prueba' })
    const antes = await hoja.evaluate((e) => e.scrollTop)
    await ejes(0, 0, 0, 1)
    await expect.poll(() => hoja.evaluate((e) => e.scrollTop)).toBeGreaterThan(antes)
    await ejes(0, 0, 0, 0)
    // Cambiar una opción a los lados no pierde lo marcado (React lo volvía a dibujar sin la marca)
    await pulsar(1)
    await expect(hoja).toHaveCount(0)
    await atajo(9)
    await expect.poll(() => marcado(page)).toBe('Seguir jugando')
    // La velocidad está dentro de Pantalla (v0.124.0)
    for (let i = 0; i < 4 && !(await marcado(page)).startsWith('Pantalla'); i++) await pulsar(13)
    await pulsar(0)
    for (let i = 0; i < 3 && (await page.locator('.foco-mando').getAttribute('role')) !== 'radio'; i++) await pulsar(13)
    for (let i = 0; i < 4 && (await marcado(page)) !== 'Normal'; i++) await pulsar(15)
    await pulsar(15)
    await expect.poll(() => marcado(page)).toBe('x2')
    await expect(page.getByRole('radio', { name: 'x2' })).toHaveAttribute('aria-checked', 'true')
    await pulsar(14)
    await expect.poll(() => marcado(page)).toBe('Normal')
    // B vuelve al menú, no al juego
    await pulsar(1)
    await expect(hoja).toHaveCount(1)
    await page.getByRole('button', { name: /^Salir/ }).click()

    // Al volver al inicio, el juego en la fila de arriba con sus datos, y todo cabe sin bajar
    await expect(titulo).toHaveText(primera!)
    // Al cerrar el juego la página puede estar ocupada y perderse una pulsación corta
    await expect(async () => {
      await pulsar(1)
      await expect(page.getByTestId('seguir-jugando').getByRole('button')).toHaveCount(1, { timeout: 1000 })
    }).toPass({ timeout: 10_000 })
    await expect(page.getByTestId('detalle-mando')).toContainText('prueba')
    const { alto, ventana } = await page.locator('.capa-inicio').evaluate((e) => ({ alto: e.scrollHeight, ventana: e.clientHeight }))
    expect(alto).toBeLessThanOrEqual(ventana + 1)
    // Un toque en la pantalla quita la ayuda
    await expect(ayuda).toBeVisible()
    await page.mouse.click(600, 390)
    await expect(ayuda).toHaveCount(0)
    expect(segunda).not.toBe(primera)
  })

  test('qué hace cada botón: pulsarlo en el mando lo elige, y en Ajustes se cambia por consola (v0.95.0)', async ({ page }) => {
    await conKishi(page)
    const { pulsar, poner, atajo } = await mandoSimulado(page, KISHI)
    await page.goto('/')
    await selector(page).setInputFiles(rom('prueba.gba'))
    await expect(page.getByText(/añadido/i)).toBeVisible()
    await entrar(page, 'Game Boy Advance')
    await page.getByRole('button', { name: /^prueba, Game Boy Advance/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
    await pulsar(12)
    await atajo(9)
    await expect.poll(() => marcado(page)).toBe('Seguir jugando')
    // Con el mando en la mano, Mando enseña el Kishi y lo primero es qué hace cada botón
    const fila = page.getByRole('button', { name: /^Mando/ })
    await expect(fila).toContainText('Razer Kishi V3')
    // Está arriba, detrás de Pantalla (v0.124.1)
    for (let i = 0; i < 5 && !(await marcado(page)).startsWith('Mando'); i++) await pulsar(13)
    await pulsar(0)
    await expect.poll(() => marcado(page)).toMatch(/^Qué hace cada botón/)
    await pulsar(0)
    const reparto = page.getByTestId('reparto-mando')
    await expect(reparto).toBeVisible()
    // El dibujo se ilumina con lo que se pulsa
    await poner(12)
    await expect(reparto.locator('.pieza.pulsada')).toHaveCount(1)
    await poner()
    // X, en el mando: sale su hoja. Se elige con la cruceta y A
    await pulsar(2)
    const destinos = page.getByRole('dialog', { name: 'X, el de la izquierda' })
    await expect(destinos).toBeVisible()
    await expect.poll(() => marcado(page)).toMatch(/^Lo de siempre/)
    await pulsar(13)
    await expect.poll(() => marcado(page)).toBe('A')
    await page.waitForTimeout(500)
    await pulsar(0)
    await expect(destinos).toHaveCount(0)
    await expect(reparto.getByRole('button', { name: 'X, el de la izquierda: A', exact: true })).toBeVisible()
    expect((await guardado(page)).mandoFisico.repartos).toEqual({ gba: { 2: 'A' } })

    // En Ajustes, sin abrir un juego: la GameCube, con el gatillo izquierdo pulsado en el mando
    await page.goto('/')
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
    await expect(page.getByTestId('modelo-mando')).toHaveText('Razer Kishi V3')
    await page.getByRole('radio', { name: 'Precisa' }).click()
    await page.getByRole('button', { name: /^Qué hace cada botón/ }).click()
    await page.getByRole('radio', { name: 'GameCube' }).click()
    await expect(reparto.getByLabel('Palanca derecha: Palanca C')).toBeVisible()
    await pulsar(13)
    await pulsar(6)
    await page.getByRole('dialog', { name: 'L2, el gatillo' }).getByRole('button', { name: 'Avance rápido', exact: true }).click()
    await expect(reparto.getByRole('button', { name: 'L2, el gatillo: Avance rápido' })).toBeVisible()
    const f = (await guardado(page)).mandoFisico
    expect(f.repartos).toEqual({ gba: { 2: 'A' }, gc: { 6: 'app:avance' } })
    expect(f.respuesta).toBe('precisa')
  })
})

test('en vertical, los controles quedan debajo de la pantalla', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const pantalla = (await page.getByTestId('pantalla').boundingBox())!
  const mando = page.getByTestId('mando')
  for (const nombre of ['L', 'R']) {
    const b = (await mando.getByRole('button', { name: nombre, exact: true }).boundingBox())!
    expect(b.y).toBeGreaterThanOrEqual(pantalla.y + pantalla.height)
  }
  const cruceta = (await mando.getByLabel('Cruceta').boundingBox())!
  expect(cruceta.y).toBeGreaterThan(pantalla.y + pantalla.height)
})

test('en vertical, una zona segura de horizontal recordada por error no encoge el mando (v0.75.1)', async ({ page }) => {
  // Lo que quedó guardado en el iPhone del usuario: 62 puntos a cada lado en vertical, de una medida a medio giro
  await page.addInitScript(() =>
    localStorage.setItem('puchiemulator-zona-segura', JSON.stringify({ vertical: { arriba: 59, abajo: 34, izquierda: 62, derecha: 62 } })),
  )
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const ancho = page.viewportSize()!.width
  const mando = page.getByTestId('mando')
  const cruceta = (await mando.getByLabel('Cruceta').boundingBox())!
  const a = (await mando.getByRole('button', { name: 'A', exact: true }).boundingBox())!
  expect(cruceta.x).toBeLessThan(30)
  expect(a.x + a.width).toBeGreaterThan(ancho - 40)
  expect(cruceta.x + cruceta.width).toBeLessThan(a.x)
  const guardado = await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-zona-segura')!))
  expect(guardado.vertical.izquierda).toBe(0)
  expect(guardado.vertical.derecha).toBe(0)
})

test('la partida guardada dentro del juego se conserva en el iPhone al cerrar la app', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Partida nueva: azul. Al pulsar A, la ROM escribe su marca en la memoria de partida
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await pulsar(page, 'A')
  await page.mouse.up()
  // El guardado automático mira cada segundo si la partida ha cambiado
  await page.waitForTimeout(1500)

  // Se cierra la app sin pasar por el menú
  await page.reload()
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await expect(page.getByText(/Partida guardada/).locator('..')).toContainText('hoy')
  // Si la app se cierra a la fuerza puede no haber estado «auto»: entonces el botón es «Jugar»
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  // Arranca desde cero, pero con la partida: la ROM la lee y pinta de rojo
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([255, 0, 0])
})

test('juego que parece parado: no se guarda el punto donde se dejó; registro de la partida desde el menú (v0.43.3)', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // La imagen se pinta en 2D (v0.43.3) y se ve
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  // B no cambia nada en la ROM de prueba: la imagen no cambia aunque se pulse, como un juego parado
  for (let i = 0; i < 11; i++) {
    await page.keyboard.down('KeyZ')
    await page.waitForTimeout(150)
    await page.keyboard.up('KeyZ')
    await page.waitForTimeout(150)
  }
  await page.waitForTimeout(13000)
  // Enviar el registro de esta partida (sin hoja de compartir en el navegador de pruebas: se copia)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Enviar registro de esta partida' }).click()
  await expect(page.getByText(/Registro de esta partida (copiado|enviado)|No se ha podido enviar/)).toBeVisible()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByText('El juego parecía parado: la próxima vez seguirás desde el punto anterior')).toBeVisible()
  const registro = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string }[]).map((e) => e.m))
  expect(registro).toContain('Punto donde se dejó sin guardar: el juego parecía parado')
})

test('el punto donde se dejó no avanza: ofrece empezar desde el principio (v0.113.0)', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: 'Seguir donde lo dejé' }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // B no cambia nada en la ROM de prueba: como un juego que se guardó ya parado
  const aviso = page.getByText('El juego no avanza desde donde lo dejaste')
  for (let i = 0; i < 4; i++) {
    await page.keyboard.down('KeyZ')
    await page.waitForTimeout(150)
    await page.keyboard.up('KeyZ')
    await page.waitForTimeout(150)
  }
  await expect(aviso).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Empezar desde el principio' }).click()
  await expect(aviso).toBeHidden()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  const abiertos = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').map((e) => e.x ?? ''))
  expect(abiertos.at(-2)).toContain('"reanudar":true')
  expect(abiertos.at(-1)).toContain('"reanudar":false')

  // Abierto con uno de sus estados, igual de parado: empezar desde el principio no lo vuelve a cargar (v0.115.0)
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^Estados guardados/ }).click()
  await page.getByRole('button', { name: /^Guardado rápido/ }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('Guardado rápido cargado')).toBeHidden({ timeout: 15_000 })
  for (let i = 0; i < 4; i++) {
    await page.keyboard.down('KeyZ')
    await page.waitForTimeout(150)
    await page.keyboard.up('KeyZ')
    await page.waitForTimeout(150)
  }
  await expect(aviso).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Empezar desde el principio' }).click()
  await expect(aviso).toBeHidden()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.waitForTimeout(1000)
  await expect(page.getByText('Guardado rápido cargado')).toBeHidden()
})

test('buscar actualización en Ajustes, Acerca de (v0.45.0)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Acerca de/ }).click()
  await page.getByRole('button', { name: 'Buscar actualización' }).click()
  await expect(page.getByText(/Tienes la última versión|No se ha podido buscar/)).toBeVisible({ timeout: 25_000 })
  // La autoría de los iconos de las consolas, como pide su licencia (v0.81.3)
  await expect(page.getByRole('link', { name: /Iconos de las consolas.*Systematic.*CC BY 4\.0/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Letra del sistema de GameCube.*Droid Sans.*Apache 2\.0/ })).toBeVisible()
})

test('«A qué jugar ahora»: la biblioteca y las notas en un texto para el chat (v0.191.0)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Tu biblioteca y Claude' }).click()
  await expect(page.getByText('Todavía no hay juegos ni partidas.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copiar para el chat' })).toBeDisabled()

  await page.goto('/')
  await anadir(page, 'prueba.gba')
  const id = await page.evaluate(async () => {
    const abrir = indexedDB.open('puchiemulator')
    const bd = await new Promise<IDBDatabase>((r) => (abrir.onsuccess = () => r(abrir.result)))
    const tx = bd.transaction(['juegos', 'sesiones', 'diario', 'notas'], 'readwrite')
    const [juego] = await new Promise<{ id: string; estado?: string; terminado?: number }[]>((r) => { const q = tx.objectStore('juegos').getAll(); q.onsuccess = () => r(q.result) })
    const ahora = Date.now()
    tx.objectStore('juegos').put({ ...juego, estado: 'terminado', terminado: ahora })
    tx.objectStore('diario').put({ id: juego.id, nombre: 'prueba', sistema: 'gba', estado: 'terminado', fecha: ahora, nota: 8.5 })
    tx.objectStore('notas').put({ id: juego.id, texto: 'Me encantó', fecha: ahora })
    tx.objectStore('sesiones').put({ juegoId: juego.id, nombre: 'prueba', sistema: 'gba', inicio: ahora - 7200_000, fin: ahora - 3600_000, ms: 3600_000 })
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
    return juego.id
  })
  expect(id).toBeTruthy()
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Tu biblioteca y Claude' }).click()
  await expect(page.getByRole('button', { name: /Ver lo que lleva.*1 juego/ })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('a-que-jugar.png') })
  await page.getByRole('button', { name: /Ver lo que lleva/ }).click()
  const texto = page.getByTestId('texto-recomendar')
  await expect(texto).toContainText(/Terminados: 1\s+- prueba \| Game Boy Advance \| terminado el .* \| mi nota 85 \| 1 h en 1 partida/)
  await expect(texto).toContainText('prueba: Me encantó')
  await page.waitForTimeout(500)
  await page.screenshot({ path: test.info().outputPath('lo-que-lleva.png') })
  await cerrarHoja(page)

  // Sin los apuntes, copiado y como fichero
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void ((window as unknown as { __copiado: string }).__copiado = t) }, configurable: true })
  })
  await page.getByRole('switch', { name: 'Incluir mis apuntes de cada juego' }).click()
  await page.getByRole('button', { name: 'Copiar para el chat' }).click()
  await expect(page.getByText('Copiado. Pégalo en el chat')).toBeVisible()
  const copiado = await page.evaluate(() => (window as unknown as { __copiado: string }).__copiado)
  expect(copiado).toContain('nota 85')
  expect(copiado).not.toContain('Me encantó')
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enviar o guardar como fichero' }).click()])
  expect(d.suggestedFilename()).toMatch(/^Biblioteca-\d{4}-\d\d-\d\d\.txt$/)
  expect(readFileSync(await d.path(), 'utf8')).toContain('## Biblioteca: 1 juego')
  // En el registro, sin nombres
  expect((await deRegistro(page, 'Biblioteca para el chat')).pop()).toMatchObject({ juegos: 1, partidas: 1, diario: 1 })
})

test('la nota de Metacritic y las horas se pegan desde el chat, y con ellas se ordena y se filtra en «Todos los juegos» (v0.191.0)', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Todos los juegos' })).toHaveCount(0)
  await selector(page).setInputFiles(['prueba.gba', 'prueba.gb', 'prueba.sfc'].map(rom))
  await expect(page.getByText(/3 juegos añadidos/)).toBeVisible()
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void ((window as unknown as { __copiado: string }).__copiado = t) }, configurable: true }))
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Tu biblioteca y Claude' }).click()
  await expect(page.getByTestId('juegos-buscados')).toHaveText('0 de 3')
  await page.getByRole('button', { name: 'Copiar la lista para el chat' }).click()
  await expect(page.getByText('Copiado. Pégalo en el chat')).toBeVisible()
  const lista = await page.evaluate(() => (window as unknown as { __copiado: string }).__copiado)
  const codigo = (consola: string) => new RegExp(`^(\\w{6,}) \\| [^|]+ \\| ${consola}$`, 'm').exec(lista)![1]
  const [gba, gb, snes] = ['Game Boy Advance', 'Game Boy', 'Super Nintendo'].map(codigo)

  // La respuesta, por partes y con textos alrededor
  const pegar = page.getByRole('textbox', { name: 'Respuesta del chat' })
  const guardar = page.getByRole('button', { name: 'Guardar los datos' })
  await expect(guardar).toBeDisabled()
  await pegar.fill('hola | que | tal')
  await guardar.click()
  await expect(page.getByText(/No se reconoce ningún juego/)).toBeVisible()
  await pegar.fill(`Aquí va:\ncódigo | nota | horas de la historia | horas al completo | impacto | por qué | nombre\n${gba} | 91 | 22 | 27 | 4 | Abrió camino. | prueba\n${gb} | ~75 | 4,5 | - | prueba`)
  await guardar.click()
  await expect(page.getByText('2 juegos con datos')).toBeVisible()
  await expect(page.getByTestId('juegos-buscados')).toHaveText('2 de 3')
  await expect(pegar).toHaveValue('')
  // Lo que falta: solo el de Super Nintendo
  await page.getByRole('button', { name: 'Copiar solo el que falta' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __copiado: string }).__copiado)).toContain('este juego')
  await page.screenshot({ path: test.info().outputPath('nota-y-duracion.png') })
  await pegar.fill(`${snes} | 97 | 60 | 80 | prueba`)
  await guardar.click()
  await expect(page.getByTestId('juegos-buscados')).toHaveText('3 de 3')

  await page.goto('/')
  await page.getByRole('button', { name: 'Todos los juegos' }).click()
  const biblioteca = page.getByTestId('biblioteca')
  const juegos = () => biblioteca.locator('[data-juego]').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')!.split(', ')[1]))
  await expect(biblioteca.locator('[data-juego]')).toHaveCount(3)
  const datosDe = (nota: string) => biblioteca.getByTestId('critica').filter({ has: page.getByLabel(nota, { exact: true }) })
  await expect(datosDe('Metacritic 91').getByLabel('Dura 22 h')).toBeVisible()
  await expect(datosDe('Metacritic 91').getByLabel('Impacto histórico 4 de 5')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('rejilla.png') })
  await page.getByRole('button', { name: 'Ver en lista' }).click()
  await expect(datosDe('Nota aproximada 75').getByLabel('Dura 4,5 h')).toHaveCount(1)
  await page.screenshot({ path: test.info().outputPath('todos.png') })
  await page.getByRole('button', { name: /^Ordenar:/ }).click()
  await page.getByRole('radio', { name: 'Metacritic', exact: true }).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: test.info().outputPath('ordenar-y-filtrar.png') })
  expect(await juegos()).toEqual(['Super Nintendo', 'Game Boy Advance', 'Game Boy'])
  await page.getByRole('radio', { name: 'Duración', exact: true }).click()
  expect(await juegos()).toEqual(['Game Boy', 'Game Boy Advance', 'Super Nintendo'])
  await page.getByRole('radio', { name: '90 o más' }).click()
  await page.getByRole('radio', { name: '10 a 30 h' }).click()
  await page.getByRole('radio', { name: '4 o más' }).click()
  await cerrarHoja(page)
  expect(await juegos()).toEqual(['Game Boy Advance'])

  // Al salir del juego se vuelve aquí, con el filtro puesto
  await biblioteca.locator('[data-juego]').click()
  await expect(page.getByTestId('juego')).toBeVisible()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Salir/ }).click()
  await expect(page.getByRole('heading', { name: 'Todos los juegos' })).toBeVisible()
  const quitar = page.getByRole('button', { name: 'Quitar el filtro: Metacritic 90 o más, impacto 4 o más, De 10 a 30 h' })
  await expect(quitar).toBeVisible()
  await expect(biblioteca.locator('[data-juego]')).toHaveCount(1)
  await page.getByRole('button', { name: /^Opciones de/ }).click()
  // La ficha (v0.194.0): la carátula, lo jugado y los datos en un panel
  const panel = page.getByTestId('critica-juego')
  await expect(page.getByTestId('cabecera-ficha')).toContainText('Game Boy Advance')
  await expect(panel.getByLabel('Metacritic 91')).toBeVisible()
  await expect(panel).toContainText('27 h al completo')
  await expect(panel).toContainText('Muy influyente')
  await expect(panel).toContainText('Abrió camino.')
  await cerrarHoja(page)
  await quitar.click()
  await expect(biblioteca.locator('[data-juego]')).toHaveCount(3)
})

test('los juegos fáciles sin mando: se pide la lista aparte, se pega lo que devuelve Claude y se filtra (v0.212.0)', async ({ page }) => {
  await page.goto('/')
  await selector(page).setInputFiles(['prueba.gba', 'prueba.gb', 'prueba.sfc'].map(rom))
  await expect(page.getByText(/3 juegos añadidos/)).toBeVisible()
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void ((window as unknown as { __copiado: string }).__copiado = t) }, configurable: true }))
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Tu biblioteca y Claude' }).click()
  await expect(page.getByTestId('juegos-valorados')).toHaveText('0 de 3')
  await page.getByRole('button', { name: 'Copiar la lista de controles' }).click()
  await expect(page.getByText('Copiado. Pégalo en el chat')).toBeVisible()
  const lista = await page.evaluate(() => (window as unknown as { __copiado: string }).__copiado)
  const [gba, gb] = ['Game Boy Advance', 'Game Boy'].map((c) => new RegExp(`^(\\w{6,}) \\| [^|]+ \\| ${c}$`, 'm').exec(lista)![1])
  await page.getByRole('textbox', { name: 'Respuesta del chat' }).fill(`código | controles táctiles | por qué | nombre\n${gba} | 5 | Combates por turnos y pocos botones. | prueba\n${gb} | 2 | Saltos muy precisos. | prueba`)
  await page.getByRole('button', { name: 'Guardar los datos' }).click()
  await expect(page.getByText('2 juegos con datos')).toBeVisible()
  await expect(page.getByTestId('juegos-valorados')).toHaveText('2 de 3')
  // La nota y las horas siguen sin buscar
  await expect(page.getByTestId('juegos-buscados')).toHaveText('0 de 3')
  await expect(page.getByRole('button', { name: 'Copiar el que falta por valorar' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('controles.png'), fullPage: true })

  await page.goto('/')
  await page.getByRole('button', { name: 'Todos los juegos' }).click()
  const biblioteca = page.getByTestId('biblioteca')
  await expect(biblioteca.locator('[data-juego]')).toHaveCount(3)
  await page.getByRole('button', { name: /^Ordenar:/ }).click()
  await expect(page.getByRole('radio', { name: 'Metacritic', exact: true })).toHaveCount(0)
  await page.getByRole('radio', { name: 'Fácil sin mando' }).click()
  await page.getByRole('radio', { name: 'Fáciles' }).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: test.info().outputPath('filtro.png') })
  await cerrarHoja(page)
  await expect(biblioteca.locator('[data-juego]')).toHaveCount(1)
  await page.getByRole('button', { name: /^Opciones de/ }).click()
  await expect(page.getByTestId('cabecera-ficha')).toContainText('Game Boy Advance')
  const panel = page.getByTestId('tactil-juego')
  await expect(panel).toContainText('Ideal sin mando')
  await expect(panel).toContainText('Combates por turnos')
  await expect(panel.getByLabel('Controles táctiles 5 de 5')).toBeVisible()
  await page.waitForTimeout(500)
  await page.screenshot({ path: test.info().outputPath('ficha.png') })
  await cerrarHoja(page)
  await page.getByRole('button', { name: 'Quitar el filtro: sin mando, fáciles' }).click()
  await expect(biblioteca.locator('[data-juego]')).toHaveCount(3)

  // Y en «Explorar», entre todas las consolas
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Explorar', exact: true }).click()
  await page.getByRole('radio', { name: 'Sin mando', exact: true }).click()
  await expect(page.getByTestId('grupo-explorar').first()).toContainText('Ideal sin mando')
  await expect(page.getByTestId('explorar')).toContainText('Saltos muy precisos.')
  await page.waitForTimeout(400)
  await page.screenshot({ path: test.info().outputPath('explorar.png') })
})

test('«Explorar» en Estadísticas: todos los juegos por impacto, las dos notas y duración, con los de fuera (v0.194.0 y v0.196.0)', async ({ page }, info) => {
  await page.goto('/')
  await selector(page).setInputFiles(['prueba.gba', 'prueba.gb', 'prueba.sfc'].map(rom))
  await expect(page.getByText(/3 juegos añadidos/)).toBeVisible()
  const explorar = page.getByTestId('explorar')
  const filas = explorar.getByTestId('fila-explorar')
  const abrir = async () => {
    await page.goto('/')
    await page.getByRole('button', { name: /Estadísticas/ }).click()
    await page.getByRole('radio', { name: 'Explorar' }).click()
  }
  await abrir()
  await expect(page.getByTestId('explorar-vacio')).toBeVisible()
  await page.evaluate(async () => {
    const abrir = indexedDB.open('puchiemulator')
    const bd = await new Promise<IDBDatabase>((r) => (abrir.onsuccess = () => r(abrir.result)))
    const tx = bd.transaction(['juegos', 'critica', 'fuera', 'diario'], 'readwrite')
    const juegos = await new Promise<{ id: string; sistema: string }[]>((r) => { const q = tx.objectStore('juegos').getAll(); q.onsuccess = () => r(q.result) })
    const de = (s: string) => juegos.find((j) => j.sistema === s)!.id
    const pc = 'd'.repeat(40)
    tx.objectStore('fuera').put({ id: pc, nombre: 'Hades', plataforma: 'PC', estado: 'terminado', nota: 8.25, anadido: 1, cambiado: 1 })
    tx.objectStore('diario').put({ id: 'e'.repeat(40), nombre: 'Golden Sun', sistema: 'gba', estado: 'terminado', fecha: Date.now(), nota: 9.6 })
    tx.objectStore('critica').put({ id: de('gba'), fecha: 1, nota: 91, historia: 22, impacto: 5, porque: 'Abrió camino.' })
    tx.objectStore('critica').put({ id: de('snes'), fecha: 1, nota: 80, historia: 8, impacto: 5 })
    tx.objectStore('critica').put({ id: pc, fecha: 1, nota: 93, historia: 21, impacto: 4 })
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
  })
  await abrir()
  await expect(explorar.getByTestId('grupo-explorar')).toHaveCount(2)
  await expect(filas).toHaveCount(3)
  await expect(filas.first()).toContainText('Abrió camino.')
  await expect(explorar).toContainText('2 juegos no tienen este dato y no salen')
  // Las dos notas, una al lado de la otra (v0.196.0)
  const deHades = filas.filter({ hasText: 'Hades' })
  await expect(deHades.getByLabel('Metacritic 93')).toBeVisible()
  await expect(deHades.getByLabel('Mi nota 83')).toBeVisible()
  await page.screenshot({ path: info.outputPath('explorar.png') })
  // Por mi nota: el de fuera y el que ya no está en la biblioteca, que abre la hoja de su nota
  await explorar.getByRole('radio', { name: 'Mi nota' }).click()
  await expect(filas).toHaveCount(2)
  await expect(filas.first()).toContainText('Golden Sun')
  await page.screenshot({ path: info.outputPath('mi-nota.png') })
  await explorar.getByRole('button', { name: 'De 80 a 89: 1 juego' }).click()
  await explorar.getByRole('radio', { name: 'Metacritic' }).click()
  await expect(filas).toHaveCount(1)
  await expect(filas).toContainText('Hades')
  await explorar.getByRole('button', { name: 'Quitar Mi nota: de 80 a 89' }).click()
  await explorar.getByRole('radio', { name: 'Mi nota' }).click()
  await filas.first().click()
  await expect(page.getByTestId('nota-elegida')).toHaveText('96')
  await cerrarHoja(page)
  await explorar.getByRole('radio', { name: 'Impacto' }).click()
  // Solo los de impacto 5, y de esos, los de hasta 10 horas
  await explorar.getByRole('button', { name: 'Cambió la industria: 2 juegos' }).click()
  await expect(filas).toHaveCount(2)
  await explorar.getByRole('radio', { name: 'Duración' }).click()
  await explorar.getByRole('button', { name: 'Hasta 10 h: 1 juego' }).click()
  await expect(filas).toHaveCount(1)
  await expect(filas).toContainText('Super Nintendo')
  await explorar.getByRole('button', { name: 'Quitar Impacto 5' }).click()
  await explorar.getByRole('button', { name: 'Hasta 10 h: 1 juego' }).click()
  await expect(filas).toHaveCount(3)
  // Por plataforma y buscando; uno de fuera abre su ficha, y uno de la app, la suya
  await explorar.getByRole('button', { name: /^Plataforma/ }).click()
  await page.getByRole('radio', { name: /^PC/ }).click()
  await expect(filas).toHaveCount(1)
  await filas.click()
  await expect(page.getByTestId('editor-fuera').getByTestId('critica-juego')).toContainText('Muy influyente')
  await expect(page.getByTestId('critica-juego')).toContainText('10 menos que la crítica')
  await cerrarHoja(page)
  await explorar.getByRole('button', { name: /^Plataforma/ }).click()
  await page.waitForTimeout(500)
  await page.getByRole('radio', { name: 'Cualquiera' }).click()
  await explorar.getByRole('searchbox').fill('advance')
  await expect(filas).toHaveCount(1)
  await filas.click()
  await page.getByRole('button', { name: 'Jugar', exact: true }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('pantalla-juego').or(page.locator('.juego'))).toBeVisible()
})

test('con el mando, la plataforma de un juego de fuera se cambia a los lados (v0.233.0)', async ({ page }) => {
  await page.route(/wikipedia|wikimedia/, (r) => r.abort())
  const { pulsar: boton } = await mandoSimulado(page)
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  await page.getByRole('button', { name: 'Añadir un juego', exact: true }).click()
  const lista = page.getByRole('combobox', { name: 'Plataforma' })
  await page.waitForTimeout(600)
  for (let i = 0; i < 12 && !(await lista.evaluate((e) => e.classList.contains('foco-mando'))); i++) await boton(13)
  await expect(lista).toHaveClass(/foco-mando/)
  const opciones = await lista.locator('option').allTextContents()
  await boton(15)
  await expect(lista).toHaveValue(opciones[1])
  await boton(15)
  await expect(lista).toHaveValue(opciones[2])
  await boton(14)
  await expect(lista).toHaveValue(opciones[1])
  // La de escribirla a mano se salta, y al final se queda en la última
  await lista.selectOption(opciones[opciones.indexOf('Escribir otra…') - 1])
  await boton(15)
  await expect(lista).toHaveValue(opciones[opciones.indexOf('Escribir otra…') + 1])
})

test('un juego que se añade a la app sale solo de los pendientes de fuera; en otra plataforma, se pregunta (v0.201.0)', async ({ page }, info) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  const fuera = page.getByTestId('fuera-de-la-app')
  const pendientes = fuera.getByTestId('fila-pendiente-fuera')
  await fuera.getByRole('button', { name: 'Pegar una lista de juegos' }).click()
  await page.getByRole('textbox', { name: 'Lista de juegos' }).fill('Prueba | Game Boy Advance | pendiente | - | - | - | Para el verano\nPrueba 2 | PC | pendiente\nHades | PC | pendiente')
  await page.getByRole('button', { name: 'Añadir 3 juegos' }).click()
  await expect(pendientes).toHaveCount(3)
  const mias = async () => {
    await page.getByRole('button', { name: /Estadísticas/ }).click()
    await page.getByRole('radio', { name: 'Mis juegos' }).click()
  }
  const volver = () => page.locator('[data-volver]').last().click()
  await volver()

  // El mismo, en la misma consola: sale solo y se dice
  const gba = readFileSync(rom('prueba.gba'))
  await selector(page).setInputFiles({ name: 'Prueba (Europe).gba', mimeType: 'application/octet-stream', buffer: gba })
  const aviso = page.getByText(/«Prueba» ya no está en tus pendientes/)
  await expect(aviso).toBeVisible()
  await page.screenshot({ path: info.outputPath('aviso.png') })
  // «Devolver» lo deja como estaba, y en «Mis juegos» se ofrece quitarlo
  await page.getByRole('button', { name: 'Devolver' }).click()
  await expect(aviso).toHaveCount(0)
  await mias()
  await expect(pendientes).toHaveCount(3)
  await page.waitForTimeout(500)
  await page.screenshot({ path: info.outputPath('fila.png') })
  await fuera.getByRole('button', { name: /Quitar de pendientes los que ya tienes en la app/ }).click()
  await expect(pendientes).toHaveCount(2)
  await expect(fuera.getByRole('button', { name: /Quitar de pendientes/ })).toHaveCount(0)
  await volver()

  // Apuntado en otra plataforma: se pregunta, y sin quitarlo se queda
  const otra = Buffer.from(gba)
  otra[otra.length - 1] ^= 1
  await selector(page).setInputFiles({ name: 'Prueba 2.gba', mimeType: 'application/octet-stream', buffer: otra })
  await expect(page.getByText('¿Quitar «Prueba 2» de tus pendientes?')).toBeVisible()
  await page.waitForTimeout(600)
  await page.screenshot({ path: info.outputPath('pregunta.png') })
  await page.getByRole('button', { name: 'Quitar de pendientes' }).click()
  await expect(page.getByText(/«Prueba 2» ya no está en tus pendientes/)).toBeVisible()
  await mias()
  await expect(pendientes).toHaveCount(1)
  await expect(pendientes).toContainText('Hades')
})

test('al escribir en una hoja, el campo queda por encima del teclado del iPhone (v0.202.0)', async ({ page }) => {
  // Chromium no saca teclado: uno de mentira, que como el del iPhone encoge la vista y no la página
  await page.addInitScript(() => {
    const vista = Object.assign(new EventTarget(), { width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { value: vista })
    const poner = (alto: number) => setTimeout(() => { vista.height = innerHeight - alto; vista.dispatchEvent(new Event('resize')) }, 150)
    addEventListener('focusin', (e) => { if (/TEXTAREA|INPUT/.test((e.target as HTMLElement).tagName)) poner(359) })
    addEventListener('focusout', () => poner(0))
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  await page.getByTestId('fuera-de-la-app').getByRole('button', { name: 'Añadir un juego' }).click()
  const hoja = page.getByRole('dialog').last()
  const comentario = hoja.getByRole('textbox', { name: 'Comentario' })
  const antes = (await hoja.boundingBox())!
  await comentario.scrollIntoViewIfNeeded()
  await comentario.focus()
  const alto = await page.evaluate(() => innerHeight)
  const visible = async () => {
    const [c, h] = [(await comentario.boundingBox())!, (await hoja.boundingBox())!]
    return h.y >= 0 && c.y >= h.y && c.y + c.height <= alto - 359 && Math.abs(h.y + h.height - (alto - 359)) < 2
  }
  await expect.poll(visible).toBe(true)
  await comentario.pressSequentially('Se ve lo que escribo')
  await expect(comentario).toHaveValue('Se ve lo que escribo')
  expect(await visible()).toBe(true)
  await comentario.blur()
  await expect.poll(async () => { const h = (await hoja.boundingBox())!; return Math.abs(h.y + h.height - (antes.y + antes.height)) < 2 }).toBe(true)
})

test('el plan del año: el mes en curso dice lo jugado de lo que tocaba y si se va con retraso (v0.211.0)', async ({ page }, info) => {
  await page.route(/wikipedia|wikimedia/, (r) => r.abort())
  // 15 de junio: del 1 al 14 tocaban 18 horas, 9 de cada uno
  await page.clock.setFixedTime(new Date(2027, 5, 15, 12))
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba.gba')])
  await expect(page.getByText(/añadido/).first()).toBeVisible()
  await page.evaluate(async () => {
    const abrir = indexedDB.open('puchiemulator')
    const bd = await new Promise<IDBDatabase>((r) => (abrir.onsuccess = () => r(abrir.result)))
    const tx = bd.transaction(['juegos', 'critica', 'fuera', 'sesiones', 'plan'], 'readwrite')
    const [j] = await new Promise<{ id: string }[]>((r) => { const q = tx.objectStore('juegos').getAll(); q.onsuccess = () => r(q.result) })
    const switch2 = 'e'.repeat(40)
    tx.objectStore('juegos').put({ ...j, nombre: 'Golden Sun', estado: 'jugando' })
    tx.objectStore('fuera').put({ id: switch2, nombre: 'Mario Kart World', plataforma: 'Nintendo Switch 2', estado: 'jugando', horas: 4, anadido: 1, cambiado: 1 })
    tx.objectStore('critica').put({ id: j.id, fecha: 1, historia: 60 })
    tx.objectStore('critica').put({ id: switch2, fecha: 1, historia: 50 })
    tx.objectStore('sesiones').put({ juegoId: j.id, nombre: 'x', sistema: 'gba', inicio: Date.now() - 5 * 864e5, fin: Date.now() - 5 * 864e5 + 288e5, ms: 288e5 })
    tx.objectStore('sesiones').put({ juegoId: j.id, nombre: 'x', sistema: 'gba', inicio: Date.now() - 40 * 864e5, fin: Date.now() - 40 * 864e5 + 72e5, ms: 72e5 })
    ;[{ id: j.id, nombre: 'Golden Sun', sistema: 'gba' }, { id: switch2, nombre: 'Mario Kart World', plataforma: 'Nintendo Switch 2' }].forEach((x, i) => tx.objectStore('plan').put({ ...x, clave: `2027:${x.id}`, ano: 2027, mes: 6, orden: i, anadido: 1, cambiado: 1 }))
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Plan', exact: true }).click()
  const junio = page.getByTestId('plan-mes-6')
  // 38 horas en junio, 19 de cada uno; jugadas, 8 en la app
  await expect(junio).toContainText('8 de 38 h')
  await expect(junio.getByTestId('plan-marcha')).toContainText('Vas 10 h por detrás. Te quedan 30 h este mes.')
  const filas = junio.getByTestId('fila-plan')
  await expect(filas.filter({ hasText: 'Golden Sun' })).toContainText(/Jugando.*Llevas 10 h de 60 h en total.*8 de 19 h/)
  await expect(filas.filter({ hasText: 'Mario Kart World' })).toContainText(/Llevas 4 h de 50 h en total.*9 h por detrás.*0 de 19 h/)
  await junio.scrollIntoViewIfNeeded()
  await info.attach('retraso', { body: await page.screenshot(), contentType: 'image/png' })
  await page.screenshot({ path: info.outputPath('retraso.png') })
  // Las de fuera, según se ponen: de 4 a 16 son 12 de este mes
  await filas.filter({ hasText: 'Mario Kart World' }).click()
  const llevo = page.getByRole('textbox', { name: 'Horas jugadas' })
  await llevo.fill('16')
  await llevo.blur()
  // La hoja no se cierra nada más abrirse, y con la hora fija no pasa el tiempo
  await page.clock.setFixedTime(new Date(2027, 5, 15, 12, 1))
  await cerrarHoja(page)
  await expect(junio).toContainText('20 de 38 h')
  await expect(junio.getByTestId('plan-marcha')).toContainText('Vas 2 h por delante')
  await expect(filas.filter({ hasText: 'Mario Kart World' })).toContainText(/12 de 19 h/)
  await expect(filas.filter({ hasText: 'Mario Kart World' })).not.toContainText('por detrás')
})

test('ratos sueltos: suman lo jugado sin entrar en el plan, y se pasan de un sitio a otro (v0.214.0)', async ({ page }, info) => {
  await page.route(/wikipedia|wikimedia/, (r) => r.abort())
  await page.clock.setFixedTime(new Date(2027, 5, 15, 12))
  await page.goto('/')
  await selector(page).setInputFiles(['prueba.gba', 'prueba.gb'].map(rom))
  await expect(page.getByText(/2 juegos añadidos/)).toBeVisible()
  await page.evaluate(async () => {
    const abrir = indexedDB.open('puchiemulator')
    const bd = await new Promise<IDBDatabase>((r) => (abrir.onsuccess = () => r(abrir.result)))
    const tx = bd.transaction(['juegos', 'critica', 'fuera', 'sesiones'], 'readwrite')
    const juegos = await new Promise<{ id: string; sistema: string }[]>((r) => { const q = tx.objectStore('juegos').getAll(); q.onsuccess = () => r(q.result) })
    const de = (s: string) => juegos.find((j) => j.sistema === s)!
    tx.objectStore('juegos').put({ ...de('gba'), nombre: 'F-Zero' })
    tx.objectStore('juegos').put({ ...de('gb'), nombre: 'Tetris' })
    tx.objectStore('fuera').put({ id: 'd'.repeat(40), nombre: 'Burnout', plataforma: 'PC', estado: 'jugando', horas: 3, anadido: 1, cambiado: 1 })
    tx.objectStore('critica').put({ id: de('gb').id, fecha: 1, historia: 10 })
    // Dos horas de este mes, una de marzo y cuatro del año pasado
    for (const [t, h] of [[new Date(2027, 5, 3).getTime(), 2], [new Date(2027, 2, 3).getTime(), 1], [new Date(2026, 10, 3).getTime(), 4]])
      tx.objectStore('sesiones').put({ juegoId: de('gba').id, nombre: 'x', sistema: 'gba', inicio: t, fin: t + h * 3_600_000, ms: h * 3_600_000 })
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Plan', exact: true }).click()
  const ratos = page.getByTestId('ratos-sueltos')
  const elegir = page.getByTestId('elegir-juegos')
  await ratos.getByRole('button', { name: 'Añadir a ratos sueltos' }).click()
  await elegir.getByRole('checkbox', { name: 'F-Zero' }).click()
  await elegir.getByRole('checkbox', { name: 'Burnout' }).click()
  await page.getByRole('button', { name: 'Añadir 2 juegos', exact: true }).click()
  // Lo jugado este año, y nada en el plan
  const filas = ratos.getByTestId('fila-rato')
  await expect(filas).toHaveCount(2)
  await expect(filas.nth(0)).toContainText(/F-Zero.*2 h este mes3 h/)
  await expect(filas.nth(1)).toContainText(/Burnout.*Sin jugar/)
  await expect(page.getByTestId('plan-vacio')).toBeVisible()
  await info.attach('ratos', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })

  // De fuera, las que se ponen desde que está aquí
  await filas.nth(1).click()
  const editor = page.getByTestId('editor-rato')
  await editor.getByLabel('Horas jugadas').fill('4,5')
  await expect(editor).toContainText('Llevas 1,5 h en 2027 y 4,5 h en total')
  await editor.getByLabel('Horas jugadas').blur()
  await editor.getByRole('button', { name: 'Quitar de ratos sueltos' }).click()
  await expect(filas).toHaveCount(1)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(filas).toHaveCount(2)

  // Al plan y de vuelta
  await filas.nth(0).click()
  await expect(editor).toContainText('Llevas 3 h en 2027 y 7 h en total')
  await editor.getByRole('button', { name: 'Pasarlo al plan de 2027' }).click()
  await expect(page.getByTestId('plan-sin-horas')).toContainText('F-Zero')
  await expect(filas).toHaveCount(1)
  await page.getByTestId('plan-sin-horas').getByRole('button', { name: /F-Zero/ }).click()
  await page.getByTestId('editor-plan').getByRole('button', { name: 'Pasarlo a ratos sueltos' }).click()
  await expect(filas).toHaveCount(2)
  await expect(page.getByTestId('plan-vacio')).toBeVisible()

  // Al año siguiente, se sigue con ellos de una vez (v0.233.0)
  await page.clock.setFixedTime(new Date(2028, 0, 2, 12))
  await page.reload()
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Plan', exact: true }).click()
  await expect(filas).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('seguir.png'), fullPage: true })
  await ratos.getByRole('button', { name: 'Seguir con los 2 de 2027' }).click()
  await expect(page.getByText('2 juegos de 2027, en ratos sueltos')).toBeVisible()
  await expect(filas).toHaveCount(2)
  await expect(filas.nth(0)).toContainText('Sin jugar')
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(filas).toHaveCount(0)
  await ratos.getByRole('button', { name: 'Seguir con los 2 de 2027' }).click()
  await expect(filas).toHaveCount(2)
  // El que se quita no se vuelve a ofrecer
  await filas.nth(0).click()
  await page.waitForTimeout(600)
  await editor.getByRole('button', { name: 'Quitar de ratos sueltos' }).click()
  await expect(filas).toHaveCount(1)
  await expect(ratos.getByRole('button', { name: /^Seguir con/ })).toHaveCount(0)
})

test('el plan del año: se eligen juegos de la app y de fuera, se reparten por meses, se resta lo jugado y dice si da tiempo (v0.207.0)', async ({ page }, info) => {
  await page.route(/wikipedia|wikimedia/, (r) => r.abort())
  await page.goto('/')
  await selector(page).setInputFiles(['prueba.gba', 'prueba.gb', 'prueba.sfc'].map(rom))
  await expect(page.getByText(/3 juegos añadidos/)).toBeVisible()
  const ano = new Date().getFullYear() + 1
  const nombres = await page.evaluate(async () => {
    const abrir = indexedDB.open('puchiemulator')
    const bd = await new Promise<IDBDatabase>((r) => (abrir.onsuccess = () => r(abrir.result)))
    const tx = bd.transaction(['juegos', 'critica', 'fuera', 'sesiones'], 'readwrite')
    const juegos = await new Promise<{ id: string; sistema: string; nombre: string }[]>((r) => { const q = tx.objectStore('juegos').getAll(); q.onsuccess = () => r(q.result) })
    const de = (s: string) => juegos.find((j) => j.sistema === s)!
    const pc = 'd'.repeat(40)
    tx.objectStore('juegos').put({ ...de('gba'), nombre: 'Golden Sun', estado: 'jugando' })
    tx.objectStore('juegos').put({ ...de('snes'), nombre: 'Chrono Trigger' })
    tx.objectStore('juegos').put({ ...de('gb'), nombre: 'Tetris' })
    tx.objectStore('fuera').put({ id: pc, nombre: 'Hades', plataforma: 'PC', estado: 'pendiente', anadido: 1, cambiado: 1 })
    tx.objectStore('critica').put({ id: de('gba').id, fecha: 1, historia: 22, completo: 30 })
    tx.objectStore('critica').put({ id: de('snes').id, fecha: 1, historia: 40 })
    tx.objectStore('critica').put({ id: pc, fecha: 1, historia: 20 })
    // Cuatro horas jugadas ya a Golden Sun
    tx.objectStore('sesiones').put({ juegoId: de('gba').id, nombre: 'x', sistema: 'gba', inicio: Date.now() - 9e6, fin: Date.now() - 1e6, ms: 4 * 3_600_000 })
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
    return juegos.length
  })
  expect(nombres).toBe(3)
  const plan = page.getByTestId('plan')
  const abrir = async () => {
    await page.goto('/')
    await page.getByRole('button', { name: /Estadísticas/ }).click()
    await page.getByRole('radio', { name: 'Plan', exact: true }).click()
  }
  await abrir()
  const siguiente = async () => {
    while ((await plan.getByRole('heading').first().textContent())?.trim() !== String(ano)) await page.getByRole('button', { name: 'Año siguiente' }).click()
  }
  await siguiente()
  await expect(page.getByTestId('plan-vacio')).toBeVisible()

  // Tres elegidos, con lo que queda de cada uno: 18 + 40 + 20
  await page.getByRole('button', { name: 'Añadir juegos' }).click()
  const elegir = page.getByTestId('elegir-juegos')
  await expect(elegir.getByRole('checkbox').first()).toHaveAccessibleName('Golden Sun')
  for (const n of ['Golden Sun', 'Hades', 'Chrono Trigger', 'Tetris']) await elegir.getByRole('checkbox', { name: n }).click()
  await info.attach('elegir', { body: await page.screenshot(), contentType: 'image/png' })
  await page.getByRole('button', { name: 'Añadir 4 juegos, 78 h' }).click()
  await expect(page.getByTestId('plan-resumen')).toContainText('Te da tiempo a los 3')
  await expect(page.getByTestId('plan-resumen')).toContainText('78 h por jugar')
  await expect(page.getByTestId('plan-sin-horas')).toContainText('Tetris')
  const enero = page.getByTestId('plan-mes-1')
  await expect(enero.getByTestId('fila-plan').first()).toContainText(/Golden Sun.*Llevas 4 h de 22 h/)
  // Los marcados como «Jugando», a la vista; los demás, sin marca (v0.211.0)
  await expect(plan.getByTestId('fila-plan').filter({ hasText: 'Golden Sun' }).first()).toContainText('Jugando')
  await expect(plan.getByTestId('fila-plan').filter({ hasText: 'Hades' }).first()).not.toContainText('Jugando')
  // Las horas de cada consola, también las de fuera, solo del año entero (v0.211.0)
  await expect(page.getByTestId('plan-plataformas-ano')).toContainText(/Game Boy Advance.*18 h/)
  await expect(page.getByTestId('plan-plataformas-ano')).toContainText(/Super Nintendo.*40 h/)
  await expect(page.getByTestId('plan-plataformas-ano')).toContainText(/PC.*20 h/)
  // Dos a la vez, de partida (v0.208.0). Cuantos más a la vez, más tarda en acabarse el primero
  const aLaVez = page.getByRole('radiogroup', { name: 'Juegos a la vez' })
  await expect(aLaVez.getByRole('radio', { name: 'Dos' })).toBeChecked()
  const acaba = async (n: string, frase: string) => {
    await aLaVez.getByRole('radio', { name: n }).click()
    await expect(plan).toContainText(frase)
    return Number(/lo acabas hacia el (\d+)/.exec((await enero.getByTestId('fila-plan').first().textContent())!)?.[1] ?? 99)
  }
  const [uno, tres, dos] = [await acaba('Uno', 'uno detrás de otro'), await acaba('Tres', 'Vas con tres juegos a la vez'), await acaba('Dos', 'Vas con dos juegos a la vez')]
  expect(uno).toBeLessThan(dos)
  expect(dos).toBeLessThan(tres)
  await info.attach('plan', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })

  // Lo que dura Tetris, a mano; Hades, para marzo y con cinco horas jugadas
  const editor = page.getByTestId('editor-plan')
  await page.getByTestId('plan-sin-horas').getByRole('button', { name: /Tetris/ }).click()
  await editor.getByRole('textbox', { name: 'Horas que dura' }).fill('2,5')
  await expect(page.getByTestId('plan-sin-horas')).toHaveCount(0)
  await expect(editor.getByText('Lo que llevas')).toHaveCount(0)
  // Con el teclado, la hoja ocupa toda la pantalla: se cierra antes
  await editor.getByRole('textbox').last().blur()
  await cerrarHoja(page)
  await expect(editor).toHaveCount(0)
  await plan.getByRole('button', { name: /Hades/ }).first().click()
  await editor.getByRole('radio', { name: 'marzo' }).click()
  await editor.getByRole('textbox', { name: 'Horas jugadas' }).fill('5')
  await expect(editor).toContainText('Llevas 5 h de 20 h')
  // Con el teclado, la hoja ocupa toda la pantalla: se cierra antes
  await editor.getByRole('textbox').last().blur()
  await cerrarHoja(page)
  await expect(page.getByTestId('plan-mes-3')).toContainText('Hades')
  await expect(page.getByTestId('plan-mes-3')).toContainText('15 h')

  // «Editar» (v0.208.0): de mes con un toque en la lista, y quitar con otro; las dos cosas se deshacen
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await expect(plan.getByTestId('fila-plan')).toHaveCount(0)
  await page.getByRole('button', { name: 'Mes de Hades: marzo' }).first().click()
  await page.getByTestId('mover-de-mes').getByRole('radio', { name: 'junio' }).click()
  await expect(page.getByTestId('mover-de-mes')).toHaveCount(0)
  await expect(page.getByTestId('plan-mes-6')).toContainText('Hades')
  await expect(page.getByTestId('plan-mes-3').getByText('Hades')).toHaveCount(0)
  await info.attach('plan-editar', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByTestId('plan-mes-3')).toContainText('Hades')
  await page.getByRole('button', { name: 'Quitar Tetris' }).first().click()
  await expect(page.getByRole('button', { name: 'Quitar Tetris' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByRole('button', { name: 'Quitar Tetris' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Listo', exact: true }).first().click()
  await expect(plan.getByTestId('fila-plan').first()).toBeVisible()

  // Con quince minutos al día no da tiempo, y se dice cuánto haría falta
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Menos, de lunes a viernes' }).click()
  for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'Menos, sábados y domingos' }).click()
  await expect(page.getByTestId('plan-resumen')).toContainText(/No te da tiempo a \d de 4.*harían falta unas/)
  await page.getByTestId('plan-no-caben').getByRole('button', { name: /^Pasar/ }).click()
  await expect(page.getByTestId('plan-no-caben')).toHaveCount(0)
  await page.getByRole('button', { name: 'Año siguiente' }).click()
  await expect(plan.getByTestId('fila-plan').first()).toBeVisible()
  await page.getByRole('button', { name: 'Año anterior' }).click()

  // Terminado desde aquí: queda en el diario, y todo sigue al volver a abrir la app
  await enero.getByRole('button', { name: /Golden Sun/ }).click()
  await editor.getByRole('button', { name: 'Lo he terminado' }).click()
  await expect(page.getByText('Terminado', { exact: true })).toBeVisible()
  await abrir()
  await siguiente()
  await expect(enero).toContainText(/Golden Sun.*terminado el/)
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  await expect(page.getByTestId('diario')).toContainText('Golden Sun')

  // Y uno de la app, apuntado también fuera, en la consola de verdad
  const fuera = page.getByTestId('fuera-de-la-app')
  await fuera.getByRole('button', { name: 'Añadir de los que tengo en la app' }).click()
  await elegir.getByRole('searchbox').fill('super nintendo')
  await expect(elegir.getByRole('checkbox')).toHaveCount(1)
  await elegir.getByRole('checkbox', { name: 'Chrono Trigger' }).click()
  await page.getByRole('button', { name: 'Apuntar 1 juego fuera de la app' }).click()
  await expect(page.getByText('1 juego apuntado')).toBeVisible()
  await expect(page.getByTestId('diario')).toContainText('Chrono Trigger')
  await expect(fuera.getByRole('button', { name: /Quitar de pendientes/ })).toHaveCount(0)
})

test('juegos de fuera de la app: se añaden, se pega una lista de otros años y nada de lo puesto cambia; van en la copia de toda la app (v0.192.0)', async ({ page }, info) => {
  const punto = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  const buscadas: string[] = []
  await page.route('https://en.wikipedia.org/**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('gsrsearch')!
    buscadas.push(q)
    const titulo = q.replace(/ video game$/, '')
    const pages = titulo === 'Balatro' ? [] : [{ title: titulo, index: 1, description: '2025 video game', thumbnail: { source: 'https://upload.wikimedia.org/portada.png' } }]
    return r.fulfill({ json: { query: { pages } }, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.route('https://upload.wikimedia.org/**', (r) => r.fulfill({ body: punto, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }))
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba.gba')])
  await expect(page.getByText(/añadido/i)).toBeVisible()
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  const fuera = page.getByTestId('fuera-de-la-app')
  const editor = page.getByTestId('editor-fuera')

  // Uno a mano: jugando, con su carátula, que se pone sola
  await fuera.getByRole('button', { name: 'Añadir un juego' }).click()
  await expect(page.getByRole('button', { name: 'Añadir', exact: true })).toBeDisabled()
  await editor.getByRole('textbox', { name: 'Nombre' }).fill('Mario Kart World')
  await editor.getByRole('combobox', { name: 'Plataforma' }).selectOption('Nintendo Switch 2')
  await editor.getByRole('textbox', { name: 'Horas jugadas' }).fill('12,5')
  await page.waitForTimeout(500)
  await page.screenshot({ path: info.outputPath('anadir.png') })
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(editor.getByRole('button', { name: /^Carátula/ }).locator('img')).toBeVisible()
  await page.screenshot({ path: info.outputPath('ficha.png') })
  await cerrarHoja(page)
  await expect(page.getByTestId('jugando-ahora').getByTestId('fila-jugando-fuera')).toContainText('Nintendo Switch 2, 13 h')

  // La lista de otros años: uno sin plataforma, uno con solo el año y otro que ya estaba y no cambia
  await fuera.getByRole('button', { name: 'Pegar una lista de juegos' }).click()
  await page.getByRole('textbox', { name: 'Lista de juegos' }).fill('nombre | plataforma | estado | mi nota | fecha | horas | comentario\nHades | - | terminado | 9,25 | 2021 | 60 | Muy bueno\nBalatro | PC | pendiente\nMario Kart World | Switch 2 | abandonado | 2 | 2025 | 99')
  const resumen = page.getByTestId('resumen-lista')
  await expect(resumen).toContainText('2 juegos nuevos')
  await expect(resumen).toContainText('1 viene sin plataforma')
  await page.waitForTimeout(500)
  await page.screenshot({ path: info.outputPath('pegar.png') })
  await page.getByRole('button', { name: 'Añadir 2 juegos' }).click()
  // Y se piden las plataformas que faltan
  const plataforma = page.getByTestId('poner-plataformas').getByRole('combobox', { name: 'Plataforma de Hades' })
  await plataforma.selectOption('PlayStation 5')
  await expect(plataforma).toHaveValue('PlayStation 5')
  await page.waitForTimeout(500)
  await page.screenshot({ path: info.outputPath('plataformas.png') })
  await cerrarHoja(page)
  await expect(fuera.getByRole('button', { name: /Poner las plataformas/ })).toHaveCount(0)
  await expect(fuera.getByTestId('fila-pendiente-fuera')).toContainText('Balatro')
  // Sigue jugándose: la lista no lo ha pasado a abandonado
  await expect(page.getByTestId('jugando-ahora').getByTestId('fila-jugando-fuera')).toContainText('Mario Kart World')
  const enDiario = page.getByTestId('diario').getByTestId('fila-diario')
  await expect(enDiario).toHaveCount(1)
  await expect(enDiario).toContainText('Terminado en 2021, 60 h, PlayStation 5')

  // Los pendientes, con la nota de la crítica y lo que duran (v0.197.0)
  await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((bien, mal) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => bien(p.result)
      p.onerror = () => mal(p.error)
    })
    const tx = bd.transaction(['fuera', 'critica'], 'readwrite')
    const todos = await new Promise<{ id: string; nombre: string }[]>((bien) => {
      const p = tx.objectStore('fuera').getAll()
      p.onsuccess = () => bien(p.result)
    })
    tx.objectStore('critica').put({ id: todos.find((j) => j.nombre === 'Balatro')!.id, nota: 90, historia: 8, fecha: 1 })
    await new Promise((bien) => (tx.oncomplete = bien))
    bd.close()
  })

  // Las carátulas que faltan, solo las seguras
  await fuera.getByRole('button', { name: /Buscar las carátulas/ }).click()
  await expect(page.getByText('1 carátula puesta')).toBeVisible()
  await expect(enDiario.locator('img')).toHaveCount(1)
  expect(buscadas).toContain('Hades video game')
  const datos = fuera.getByTestId('fila-pendiente-fuera').getByTestId('critica')
  await expect(datos.getByRole('img', { name: 'Metacritic 90' })).toBeVisible()
  await expect(datos.getByRole('img', { name: 'Dura 8 h' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('mis-juegos.png'), fullPage: true })

  // La ficha se guarda sola: terminar el pendiente y ponerle nota
  await fuera.getByTestId('fila-pendiente-fuera').click()
  await editor.getByRole('radio', { name: 'Terminado' }).click()
  await editor.getByRole('slider').fill('85')
  await editor.getByRole('button', { name: /^Carátula/ }).click()
  await expect(page.getByText('No hay carátulas con ese nombre')).toBeVisible()
  // Al cerrar las carátulas se vuelve a la ficha
  await page.waitForTimeout(500)
  await page.mouse.click(200, 40)
  await expect(editor).toBeVisible()
  await cerrarHoja(page)
  await expect(enDiario).toHaveCount(2)
  await expect(enDiario.first()).toContainText('hoy, PC')
  await expect(enDiario.first()).toContainText('85')
  await expect(page.getByTestId('resumen-diario')).toHaveText('2 terminados (1 este año), nota media 88,8')
  // Por año (v0.193.0): la lista y el resumen, los de ese año
  const años = page.getByRole('radiogroup', { name: 'Año del diario' })
  await años.getByRole('radio', { name: '2021 1' }).click()
  await expect(enDiario).toHaveCount(1)
  await expect(enDiario).toContainText('Hades')
  await expect(page.getByTestId('resumen-diario')).toHaveText('1 terminado, nota media 92,5')
  await page.getByTestId('diario').scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('por-ano.png') })
  await años.getByRole('radio', { name: 'Todos 2' }).click()
  await expect(enDiario).toHaveCount(2)
  await page.getByRole('radio', { name: 'Resumen' }).click()
  await expect(page.getByTestId('terminados-resumen')).toContainText('Balatro')
  await expect(page.getByTestId('terminados-resumen')).not.toContainText('Hades')

  // La copia de toda la app
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Tu biblioteca y Claude' }).click()
  await expect(page.getByTestId('juegos-buscados')).toHaveText('1 de 4')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Copia de toda la app/ }).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: info.outputPath('copia.png') })
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Guardar una copia en iCloud' }).click()])
  const ruta = info.outputPath('toda.puchicopia')
  await d.saveAs(ruta)
  await expect(page.getByText(/^Copia lista: .* 3 juegos de fuera de la app$/)).toBeVisible()

  // En un iPhone nuevo: sin preguntar, vuelve todo; el juego, pendiente de elegir su fichero
  await page.evaluate(async () => {
    localStorage.clear()
    for (const b of await indexedDB.databases()) indexedDB.deleteDatabase(b.name!)
  })
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true })))
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Copia de toda la app/ }).click()
  await page.getByTestId('selector-copia').setInputFiles(ruta)
  await expect(page.getByText(/^Recuperado: .* 3 juegos de fuera de la app$/)).toBeVisible()
  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  await expect(page.getByTestId('biblioteca').locator('[data-juego]')).toHaveCount(1)
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  await expect(enDiario).toHaveCount(2)
  await expect(enDiario.locator('img')).toHaveCount(1)
})

test('juego de Nintendo 3DS en Ajustes: si está cifrado, sus idiomas, y sacar los textos (v0.186.0)', async ({ page, browserName }) => {
  const letras = (t: string) => new TextEncoder().encode(t)
  const programa = programa3ds({ ficheros: { 'message/EU_Spanish/a.msbt': letras('MsgStdBn hola'), 'message/EU_English/a.msbt': letras('MsgStdBn hello'), 'datos/mapa.bin': new Uint8Array(70_000).fill(7) }, marcado: false })
  const cifrado = programa.slice()
  for (let i = 0x200; i < cifrado.length; i++) cifrado[i] ^= (i * 73 + 41) & 0xff
  const juego = (b: Uint8Array) => ({ name: 'Juego.3ds', mimeType: 'application/octet-stream', buffer: Buffer.from(cartucho3ds(b)) })
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Juego de Nintendo 3DS' }).click()
  const elegir = page.getByTestId('selector-3ds')
  const ficha = page.getByTestId('juego-3ds')
  await elegir.setInputFiles({ name: 'nada.3ds', mimeType: 'application/octet-stream', buffer: Buffer.alloc(4000) })
  await expect(page.getByText(/no es un juego de Nintendo 3DS/)).toBeVisible()
  await elegir.setInputFiles(juego(cifrado))
  await expect(ficha).toContainText('Cifrado')
  await expect(page.getByText(/Descífralo en tu 3DS con GodMode9/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sacar los textos' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Añadir el juego a la app' })).toBeHidden()
  await elegir.setInputFiles(juego(programa))
  await expect(ficha).toContainText('Descifrado')
  await expect(ficha).toContainText('Español, inglés')
  await expect(page.getByText('Esta copia vale para jugar.')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('juego-3ds.png') })

  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }))
  await page.getByRole('button', { name: 'Sacar los textos' }).click()
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('partes-3ds').getByRole('button', { name: /^Guardar/ }).click()])
  expect(d.suggestedFilename()).toMatch(/^PuchiEmulator-3ds-textos-.*\.zip$/)
  const dentro = unzipSync(new Uint8Array(readFileSync(await d.path())))
  expect(Object.keys(dentro).sort()).toEqual(['ficheros.txt', 'romfs/message/EU_English/a.msbt', 'romfs/message/EU_Spanish/a.msbt'])
  expect(strFromU8(dentro['romfs/message/EU_Spanish/a.msbt'])).toBe('MsgStdBn hola')
  await page.getByRole('textbox', { name: 'Petición del chat' }).fill('trozo 0 100 romfs/datos/mapa.bin')
  await page.getByRole('button', { name: 'Preparar lo que pide' }).click()
  await expect(page.getByTestId('partes-3ds')).toBeVisible()
  // En el registro, sin el nombre del juego
  const registro = await deRegistro(page, 'Juego de Nintendo 3DS leído')
  expect(registro.pop()).toMatchObject({ estado: 'descifrado', textos: 2, idiomas: 2 })
  if (browserName === 'webkit') return
  await page.getByRole('button', { name: 'Añadir el juego a la app' }).click()
  await expect(page.getByText('Añadido a la biblioteca de Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
})

test('juego de PS Vita en Ajustes: dice si la copia vale y prepara los .zip para el chat (v0.93.0)', async ({ page, browserName }) => {
  const letras = (s: string) => new TextEncoder().encode(s)
  const programa = (cifrado: number) => {
    const b = new Uint8Array(3000)
    b.set(letras('SCE\0'))
    b[0x59] = 2
    b[0x200 + 24] = cifrado
    return b
  }
  // param.sfo con el título y el código
  const sfo = new Uint8Array(120)
  const v = new DataView(sfo.buffer)
  sfo.set(letras('\0PSF'))
  for (const [i, n] of [[8, 52], [12, 72], [16, 2], [20, 0x2040000], [24, 7], [28, 16], [32, 0], [36, 0x2040006], [40, 10], [44, 16], [48, 16]]) v.setUint32(i, n, true)
  sfo.set(letras('TITLE\0TITLE_ID\0'), 52)
  sfo.set(letras('Prueba\0'), 72)
  sfo.set(letras('PUCH00001\0'), 88)
  const datos = new Uint8Array(200_000).map((_, i) => (i ^ (i >> 7)) & 255)
  datos.set(letras('CPK '))
  const zip = (cifrado: number) => ({ name: 'juego.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'PUCH00001/eboot.bin': programa(cifrado), 'PUCH00001/data.cpk': datos, 'PUCH00001/sce_sys/param.sfo': sfo })) })

  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Juego de PS Vita' }).click()
  await page.getByTestId('selector-vita').setInputFiles({ name: 'nada.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'a.txt': letras('a') })) })
  await expect(page.getByText(/No encuentro el juego/)).toBeVisible()
  await page.getByTestId('selector-vita').setInputFiles(zip(1))
  await expect(page.getByTestId('juego-vita')).toContainText('PUCH00001')
  await expect(page.getByTestId('juego-vita')).toContainText('Cifrado (1 de 1)')
  await expect(page.getByText(/Falta descifrar el programa/)).toBeVisible()
  await page.getByTestId('selector-vita').setInputFiles(zip(2))
  await expect(page.getByTestId('juego-vita')).toContainText('Descifrado')
  await expect(page.getByText('Esta copia vale.')).toBeVisible()

  // Sin hoja de compartir, el fichero se descarga
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }))
  const guardado = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('partes-vita').getByRole('button', { name: /^Guardar/ }).click()])
    return { nombre: d.suggestedFilename(), contenido: unzipSync(new Uint8Array(readFileSync(await d.path()))) }
  }
  await page.getByRole('button', { name: 'Preparar los datos' }).click()
  const uno = await guardado()
  expect(uno.nombre).toMatch(/^PuchiEmulator-vita-datos-.*\.zip$/)
  expect(Object.keys(uno.contenido).sort()).toEqual(['data.cpk@0x0', 'eboot.bin', 'ficheros.txt', 'sce_sys/param.sfo'])
  await page.getByRole('textbox', { name: 'Petición del chat' }).fill('trozo 0x20000 1000 data.cpk')
  await page.getByRole('button', { name: 'Preparar lo que pide' }).click()
  await expect(page.getByText('Preparando')).toBeHidden()
  const dos = await guardado()
  expect(Buffer.from(dos.contenido['data.cpk@0x20000']).equals(Buffer.from(datos.subarray(0x20000, 0x20000 + 1000)))).toBe(true)

  // A la biblioteca (v0.94.0): el juego que vale, una sola vez, y el programa de prueba de la app
  // En el WebKit de Linux, no: sin acceso a los ficheros privados (`SIN_OPFS`)
  if (browserName === 'webkit') return
  await page.getByRole('button', { name: 'Añadir el juego a la app' }).click()
  await expect(page.getByText('Añadido a la biblioteca de PS Vita')).toBeVisible({ timeout: 20_000 })
  // Otra vez (v0.94.1): se pregunta antes de copiar nada
  const responder = async (boton: string) => {
    await page.getByRole('button', { name: 'Añadir el juego a la app' }).click()
    await page.waitForTimeout(500)
    await page.getByRole('alertdialog').getByRole('button', { name: boton }).click()
  }
  await responder('Cancelar')
  await expect(page.getByText('Ya estaba en la biblioteca de PS Vita')).toBeVisible({ timeout: 20_000 })
  await responder('Cambiar la copia')
  await expect(page.getByText('Copia cambiada')).toBeVisible({ timeout: 20_000 })
})

test('comprobación en el iPhone: marcar, recordar y enviar con el registro (v0.44.0)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Comprobación en el iPhone/ }).click()
  await expect(page.getByRole('heading', { name: 'Comprobación en el iPhone' })).toBeVisible()
  await expect(page.getByText(/Unos 15 minutos/)).toBeVisible()
  const primero = page.getByRole('radiogroup', { name: /^Vuelve a abrir ese juego/ })
  await primero.getByRole('radio', { name: 'Bien' }).click()
  await page.getByRole('radiogroup', { name: /^Sal de un juego/ }).getByRole('radio', { name: 'Falla' }).click()
  await page.getByRole('textbox', { name: 'Notas de la comprobación' }).fill('Se para a los 3 segundos')
  // Se recuerda al volver a abrir la app
  await page.reload()
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Comprobación en el iPhone/ })).toContainText('2 de 28')
  await page.getByRole('button', { name: /^Comprobación en el iPhone/ }).click()
  await expect(page.getByRole('radiogroup', { name: /^Vuelve a abrir ese juego/ }).getByRole('radio', { name: 'Bien' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('textbox', { name: 'Notas de la comprobación' })).toHaveValue('Se para a los 3 segundos')
  await page.getByRole('button', { name: 'Enviar resultados' }).click()
  await expect(page.getByText(/Resultados copiados|No se ha podido enviar/)).toBeVisible()
  const registro = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string }[]).map((e) => e.m))
  expect(registro).toContain('Comprobación enviada')
})

test('copia de partidas con muchos megas de estados: se guarda, se recupera y el estado carga (v0.59.5)', async ({ page }, info) => {
  test.setTimeout(120_000)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Una partida guardada y un guardado rápido
  await pulsar(page, 'A')
  await page.mouse.up()
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  // Treinta estados de 16 MB como los de N64 (480 MB) de juegos que no están: la copia de antes los
  // juntaba en un solo texto y el iPhone se quedaba sin memoria
  await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((r) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => r(p.result)
    })
    for (let i = 0; i < 30; i++) {
      const datos = new Uint8Array(16 * 1024 * 1024)
      for (let j = 0; j < datos.length; j += 4096) datos[j] = (i * 7 + j) & 255
      const id = (i + 1).toString(16).padStart(40, 'a')
      await new Promise<void>((r) => {
        const tx = bd.transaction('estados', 'readwrite')
        tx.objectStore('estados').put({ clave: `${id}:auto`, id, ranura: 'auto', datos: datos.buffer, fecha: i })
        tx.oncomplete = () => r()
      })
    }
    bd.close()
  })

  await page.getByRole('button', { name: 'Consolas' }).click()
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Copia de toda la app/ }).click()
  const descarga = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Guardar una copia en iCloud' }).click()
  // Mientras se prepara, se ve cómo va y los botones esperan
  await expect(page.getByTestId('progreso-copia')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recuperar una copia' })).toBeDisabled()
  const d = await descarga
  expect(d.suggestedFilename()).toMatch(/^PuchiEmulator-partidas-\d{4}-\d\d-\d\d-\d\d\.\d\d\.\d\d\.puchicopia$/)
  const ruta = info.outputPath('copia.puchicopia')
  await d.saveAs(ruta)
  await expect(page.getByText('Copia lista: 1 partida y 32 estados')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('progreso-copia')).toHaveCount(0)
  // Comprimida: mucho menos que los 480 MB
  expect(statSync(ruta).size).toBeLessThan(60 * 1024 * 1024)

  // Se borra lo guardado y se recupera desde el fichero
  await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((r) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => r(p.result)
    })
    await new Promise<void>((r) => {
      const tx = bd.transaction(['estados', 'partidas'], 'readwrite')
      tx.objectStore('estados').clear()
      tx.objectStore('partidas').clear()
      tx.oncomplete = () => r()
    })
    bd.close()
  })
  await page.getByTestId('selector-copia').setInputFiles(ruta)
  // El juego sigue en la app: se pregunta qué se recupera (v0.192.0)
  await page.waitForTimeout(600)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sin los ajustes ni la lista de juegos' }).click()
  await expect(page.getByText('Recuperado: 1 partida y 32 estados')).toBeVisible({ timeout: 60_000 })
  const recuperados = await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((r) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => r(p.result)
    })
    const id = (17).toString(16).padStart(40, 'a')
    const e = await new Promise<{ datos: ArrayBuffer }>((r) => {
      const p = bd.transaction('estados').objectStore('estados').get(`${id}:auto`)
      p.onsuccess = () => r(p.result)
    })
    const n = await new Promise<number>((r) => {
      const p = bd.transaction('estados').objectStore('estados').count()
      p.onsuccess = () => r(p.result)
    })
    bd.close()
    const v = new Uint8Array(e.datos)
    return { n, tam: v.length, muestra: [v[0], v[4096], v[8192 * 100]] }
  })
  expect(recuperados).toEqual({ n: 32, tam: 16 * 1024 * 1024, muestra: [(16 * 7) & 255, (16 * 7 + 4096) & 255, (16 * 7 + 819200) & 255] })

  // Si el iPhone no deja abrir la hoja (pasó mucho desde el toque), se guarda con otro toque
  await page.evaluate(() => {
    let veces = 0
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: { files: File[] }) => {
        if (veces++ === 0) throw new DOMException('Sin toque', 'NotAllowedError')
        ;(window as unknown as { compartida: string }).compartida = `${d.files[0].name} ${d.files[0].size}`
      },
    })
  })
  await page.getByRole('switch', { name: 'Incluir los estados guardados' }).click()
  await page.getByRole('button', { name: 'Guardar una copia en iCloud' }).click()
  await page.getByRole('button', { name: /^Ya está lista, .*: toca para guardarla$/ }).click()
  await expect(page.getByText('Copia lista: 1 partida', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { compartida: string }).compartida)).toMatch(/\.puchicopia \d+$/)

  // El guardado rápido recuperado carga
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Consolas' }).click()
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Cargar rápido' })).toBeEnabled()
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
})

test('copia de toda la app que no cabe en un fichero: va por partes, y se recuperan todas a la vez (v0.192.1)', async ({ page }, info) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  // Si la app se cerró con la hoja abierta, al volver los ficheros son de la mitad
  await page.evaluate(() => localStorage.setItem('puchiemulator-hoja-abierta', '80000000'))
  await page.goto('/')
  await expect.poll(() => page.evaluate(() => [localStorage.getItem('puchiemulator-hoja-tope'), localStorage.getItem('puchiemulator-hoja-abierta')])).toEqual(['40000000', null])
  // Doce estados de 8 MB que no se pueden comprimir
  await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((r) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => r(p.result)
    })
    for (let i = 0; i < 12; i++) {
      const datos = new Uint8Array(8_000_000)
      for (let j = 0; j < datos.length; j += 65536) crypto.getRandomValues(datos.subarray(j, Math.min(j + 65536, datos.length)))
      const id = (i + 1).toString(16).padStart(40, 'a')
      await new Promise<void>((r) => {
        const tx = bd.transaction('estados', 'readwrite')
        tx.objectStore('estados').put({ clave: `${id}:auto`, id, ranura: 'auto', datos: datos.buffer, fecha: i + 1 })
        tx.oncomplete = () => r()
      })
    }
    bd.close()
    // La hoja del iPhone: la primera vez de cada parte no se deja abrir, y ninguna puede pasar del tope
    const w = window as unknown as { partes: File[]; pedidas: string[] }
    w.partes = []
    w.pedidas = []
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: { files: File[] }) => {
        if (!w.pedidas.length) {
          w.pedidas.push(d.files[0].name)
          throw new DOMException('Sin toque', 'NotAllowedError')
        }
        w.partes.push(d.files[0])
      },
    })
  })
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Copia de toda la app/ }).click()
  await page.getByRole('button', { name: 'Guardar una copia en iCloud' }).click()
  await page.getByRole('button', { name: /^Ya está lista, .*: toca para guardarla$/ }).click()
  await expect(page.getByText(/estados no cabían y van en otro fichero$/)).toBeVisible()
  await expect(page.getByTestId('falta-copia')).toContainText('Lo importante ya está guardado')
  await page.getByRole('button', { name: /^Ya está lista la parte 2, / }).click()
  await expect(page.getByRole('button', { name: /^Ya está lista la parte 3, / })).toBeVisible()
  await page.screenshot({ path: info.outputPath('parte.png') })
  await page.getByRole('button', { name: /^Ya está lista la parte 3, / }).click()
  await expect(page.getByRole('button', { name: 'Guardar una copia en iCloud' })).toBeVisible()
  await expect(page.getByTestId('falta-copia')).toHaveCount(0)
  const tamanos = await page.evaluate(() => (window as unknown as { partes: File[] }).partes.map((f) => f.size))
  expect(tamanos).toHaveLength(3)
  expect(Math.max(...tamanos)).toBeLessThan(40_100_000)

  // Se borra todo y se eligen las tres, en desorden
  const rutas: string[] = []
  for (const i of [2, 0, 1]) {
    const d = page.waitForEvent('download')
    await page.evaluate((n) => {
      const f = (window as unknown as { partes: File[] }).partes[n]
      const a = document.createElement('a')
      a.href = URL.createObjectURL(f)
      a.download = f.name
      a.click()
    }, i)
    const ruta = info.outputPath(`parte-${i}.puchicopia`)
    await (await d).saveAs(ruta)
    rutas.push(ruta)
  }
  await page.evaluate(async () => {
    localStorage.clear()
    for (const b of await indexedDB.databases()) indexedDB.deleteDatabase(b.name!)
  })
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true })))
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Copia de toda la app/ }).click()
  await page.getByTestId('selector-copia').setInputFiles(rutas)
  await expect(page.getByText(/^Recuperado: .*12 estados$/)).toBeVisible({ timeout: 30_000 })
  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  await expect(page.getByTestId('biblioteca').locator('[data-juego]')).toHaveCount(1)
})

test('guardar y cargar rápido, con Deshacer', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Cargar rápido' })).toBeDisabled()
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cargar rápido' })).toBeEnabled()
  // Tras guardar, la imagen sigue al juego (v0.42.5: la captura ya no comparte el lienzo de la imagen)
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await page.keyboard.down('KeyX')
  // Verde (con los colores como en la consola, algo menos de 255)
  await expect.poll(async () => (await colorCentral(page))[1]).toBeGreaterThan(200)
  await page.keyboard.up('KeyX')
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
})

test('cámara lenta desde el menú: marca, la mitad de fotogramas, el juego responde y el botón vuelve a la velocidad normal (v0.82.1)', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  // Dentro de Pantalla desde la v0.124.0, y el menú dice la velocidad puesta
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Velocidad' }).getByRole('radio', { name: 'x0,5', exact: true }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await expect(page.getByRole('button', { name: /^Pantalla/ })).toContainText('x0,5')
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByTestId('marca-avance')).toHaveText('x0,5')
  await page.keyboard.down('KeyX')
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await page.keyboard.up('KeyX')
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  // La primera medida, a los 10 s: el juego va a la mitad y con todas sus imágenes
  const medida = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').at(-1)?.x ?? '')
  await expect.poll(medida, { timeout: 15_000 }).toContain('"lento":0.5')
  const r = JSON.parse(await medida())
  expect(r.juegoSeg).toBeGreaterThan(26)
  expect(r.juegoSeg).toBeLessThan(38)
  // Con la pantalla quieta, casi todas son la que ya se ve y no se mandan (v0.206.0)
  expect(r.imagenesSeg + r.repetidasSeg).toBeGreaterThan(r.juegoSeg * 0.9)
  await page.getByRole('button', { name: /^Cámara lenta \(x0,5\)/ }).click()
  await expect(page.getByTestId('marca-avance')).toHaveCount(0)
})

test('rebobinar vuelve atrás en el juego y el avance rápido cambia de velocidad', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Desactivado por decisión del usuario (v0.37.3): sin botón. El código sigue y se prueba activándolo
  await expect(page.getByRole('button', { name: /Rebobinar/ })).toHaveCount(0)
  // El avance rápido sigue (decisión del usuario: solo se quita ir hacia atrás)
  await page.getByRole('button', { name: /Avance rápido/ }).click()
  await expect(page.getByRole('button', { name: /Avance rápido/ })).toHaveAccessibleName('Avance rápido (x2)')
  // Marca a la vista sobre la imagen (v0.46.0) y el juego sigue respondiendo con menos imágenes y sin sonido
  await expect(page.getByTestId('marca-avance')).toHaveText('x2')
  await page.keyboard.down('KeyX')
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await page.keyboard.up('KeyX')
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await page.getByRole('button', { name: /Avance rápido/ }).click()
  await expect(page.getByTestId('marca-avance')).toHaveText('x4')
  await page.getByRole('button', { name: /Avance rápido/ }).click()
  await expect(page.getByTestId('marca-avance')).toHaveCount(0)
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, rebobinado: true }))
  })
  await page.reload()
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Un segundo con A pulsado (verde) y medio segundo sin pulsar (azul)
  await page.keyboard.down('KeyX')
  await page.waitForTimeout(1000)
  await page.keyboard.up('KeyX')
  await page.waitForTimeout(500)
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  // Manteniendo rebobinar se vuelve al momento en que A estaba pulsado
  const boton = page.getByRole('button', { name: /Rebobinar/ })
  await boton.dispatchEvent('pointerdown', { pointerId: 7, isPrimary: true })
  await expect.poll(() => colorCentral(page), { timeout: 3000 }).toEqual([0, 251, 0])
  await boton.dispatchEvent('pointerup', { pointerId: 7, isPrimary: true })

  const rapido = page.getByRole('button', { name: /Avance rápido/ })
  await rapido.click()
  await expect(rapido).toHaveAccessibleName('Avance rápido (x2)')
  await rapido.click()
  await expect(rapido).toHaveAccessibleName('Avance rápido (x4)')
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await rapido.click()
  await expect(rapido).toHaveAccessibleName('Avance rápido (desactivado)')
})

test('carátulas: buscar en el archivo de libretro, foto propia y quitar con Deshacer', async ({ page }) => {
  // Sin internet en las pruebas: las imágenes de libretro se sirven con un PNG local
  await page.route('https://raw.githubusercontent.com/**', (r) => r.fulfill({ path: rom('../../public/icono-512.png'), contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }))
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await expect(page.getByTestId('biblioteca').locator('img')).toHaveCount(0)

  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: 'Poner carátula' }).click()
  const busqueda = page.getByRole('textbox', { name: 'Buscar carátula' })
  await expect(busqueda).toHaveValue('prueba')
  await busqueda.fill('advance wars')
  await busqueda.press('Enter')
  const candidatos = page.getByTestId('candidatos').getByRole('button')
  await expect(candidatos.first()).toContainText('Advance Wars')
  await candidatos.first().click()
  await expect(page.getByText('Carátula puesta')).toBeVisible()
  await expect(page.getByTestId('biblioteca').locator('img')).toHaveCount(1)

  // Foto propia y quitar, con Deshacer
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: 'Cambiar la carátula' }).click()
  await page.getByTestId('selector-foto').setInputFiles(rom('../../public/icono-192.png'))
  await expect(page.getByText('Carátula puesta')).toBeVisible()
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: 'Cambiar la carátula' }).click()
  await page.getByRole('button', { name: 'Quitar la carátula' }).click()
  await expect(page.getByTestId('biblioteca').locator('img')).toHaveCount(0)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByTestId('biblioteca').locator('img')).toHaveCount(1)
})

test('quitar un juego y borrar su partida se pueden deshacer', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: 'Quitar de la biblioteca' }).click()
  await expect(page.getByText('Aún no hay juegos')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByRole('button', { name: /prueba.*Game Boy Advance/i })).toBeVisible()
  // El juego vuelve con su ROM: se puede jugar
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
})

/** Cuántas carpetas de juegos de disco hay en la app, sin contar las de lo aprendido de los de iCloud */
const discosEnLaApp = (page: Page) =>
  page.evaluate(async () => {
    let n = 0
    const c = await (await navigator.storage.getDirectory()).getDirectoryHandle('discos', { create: true })
    for await (const [k] of (c as unknown as { entries(): AsyncIterable<[string, unknown]> }).entries()) if (!k.startsWith('nube-')) n++
    return n
  })

/** Pasa a iCloud el juego que está abierto en «Pasar a iCloud», con sus tres pasos. Devuelve la copia guardada */
async function pasarANube(page: Page, info: TestInfo): Promise<string> {
  const hoja = page.getByTestId('pasar-nube')
  await expect(hoja.getByRole('button', { name: /Quitar de la app/ })).toBeDisabled()
  // Aquí no hay hoja de compartir: el fichero se descarga, como en el iPhone los juegos grandes
  const [descarga] = await Promise.all([page.waitForEvent('download'), hoja.getByRole('button', { name: /Guardar una copia en Archivos/ }).click()])
  const copia = info.outputPath(descarga.suggestedFilename())
  await descarga.saveAs(copia)
  // Lo de otro juego no vale
  await page.getByTestId('selector-comprobar').last().setInputFiles(rom('prueba.gb'))
  await expect(page.getByText(/no está en tu biblioteca/)).toBeVisible()
  await expect(hoja.getByRole('button', { name: /Quitar de la app/ })).toBeDisabled()
  await page.getByTestId('selector-comprobar').last().setInputFiles(copia)
  await expect(page.getByText(/La copia de «.*» es igual/)).toBeVisible({ timeout: 15_000 })
  await hoja.getByRole('button', { name: /Quitar de la app/ }).click()
  // La confirmación no recoge toques nada más salir
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Quitar de la app', exact: true }).click()
  await expect(page.getByText(/Juego en iCloud: .* libres/)).toBeVisible()
  await expect(hoja).toBeHidden()
  return copia
}

/** Cierra la hoja de arriba tocando fuera, como con el dedo */
async function cerrarHoja(page: Page) {
  await page.waitForTimeout(500)
  await page.mouse.click(180, 20)
  await expect(page.locator('.hoja-capa')).toHaveCount(0)
}

test('un juego se pasa a iCloud con su copia comprobada y se juega sin copiarlo o desde la app (v0.136.0)', async ({ page }, info) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^Pasar a iCloud/ }).click()
  await pasarANube(page, info)
  // La nube de la carátula se llena (v0.128.0)
  await expect(page.getByTestId('en-iphone')).toHaveCount(0)
  // En la biblioteca y en el inicio, que está debajo
  await expect(page.getByTestId('en-nube')).toHaveCount(2)
  await page.getByRole('button', { name: 'Seguir donde lo dejé' }).click()
  // En lugar de abrirse, pide el fichero
  const hoja = page.getByTestId('descargar-juego')
  await expect(hoja.getByText('Este juego está en iCloud')).toBeVisible()
  await expect(hoja.getByText(/«prueba\.gba»/)).toBeVisible()
  await page.getByTestId('selector-descarga').setInputFiles(rom('prueba.gb'))
  await expect(hoja.getByRole('alert')).toContainText('no es el de «prueba»')
  // Ocupada, no se deja cerrar: arrastrada hacia abajo, vuelve a su sitio (v0.220.0). Quedaba el fondo oscuro y nada más
  await page.evaluate(() => {
    const leer = Blob.prototype.arrayBuffer
    const espera = new Promise<void>((r) => ((window as unknown as { seguir: () => void }).seguir = r))
    Blob.prototype.arrayBuffer = async function () {
      await espera
      return leer.call(this)
    }
  })
  await page.getByTestId('selector-descarga').setInputFiles(rom('prueba.gba'))
  await page.waitForTimeout(300)
  const arrastrada = await page.evaluate(async () => {
    const el = [...document.querySelectorAll<HTMLElement>('.hoja-capa [role="dialog"]')].at(-1)!
    const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const toque = (tipo: string, y: number) => {
      // El WebKit de Linux no deja crear un toque: un evento con sus mismos datos
      const t = { identifier: 1, target: el, clientX: 180, clientY: y } as unknown as Touch
      const e = new Event(tipo, { bubbles: true, cancelable: true })
      el.dispatchEvent(Object.assign(e, { touches: tipo === 'touchend' ? [] : [t], changedTouches: [t] }))
    }
    toque('touchstart', 300)
    for (let y = 320; y <= 480; y += 20) {
      toque('touchmove', y)
      await pausa(16)
    }
    toque('touchend', 480)
    const baja = el.style.transform
    await pausa(400)
    return { baja, despues: el.style.transform }
  })
  expect(arrastrada.baja).toContain('100%')
  expect(arrastrada.despues).toBe('')
  await page.evaluate(() => (window as unknown as { seguir: () => void }).seguir())
  await expect(hoja.getByText('Es tu juego: se lee desde Archivos')).toBeVisible()
  await hoja.getByRole('button', { name: 'Seguir donde lo dejé' }).click()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  // Al cerrarlo, sigue sin estar en la app
  await expect(page.getByTestId('en-nube').first()).toBeVisible()
  // Sin cerrar la app no hay que volver a elegirlo
  await page.getByRole('button', { name: 'prueba, Game Boy Advance, en iCloud', exact: true }).click()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  // Al volver a abrirla, sí; y esta vez se queda en la app
  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: 'prueba, Game Boy Advance, en iCloud', exact: true }).click()
  await hoja.getByRole('switch', { name: 'Tenerlo en la app' }).click()
  await page.getByTestId('selector-descarga').setInputFiles(rom('prueba.gba'))
  await expect(hoja.getByText('Ya está en el iPhone')).toBeVisible()
  await hoja.getByRole('button', { name: 'Seguir donde lo dejé' }).click()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  // El de otro juego no se ha quedado en la biblioteca, y este ya no lleva la nube
  await expect(page.getByRole('button', { name: 'prueba, Game Boy Advance', exact: true })).toBeVisible()
  await expect(page.getByTestId('en-nube')).toHaveCount(0)
  await expect(page.getByTestId('en-iphone').first()).toBeVisible()
  await page.getByRole('button', { name: 'Consolas' }).click()
  // También en el inicio, vacía
  await expect(page.getByTestId('seguir-jugando').getByTestId('en-iphone')).toHaveCount(1)
  await expect(page.getByRole('button', { name: /^Game Boy y Game Boy Color, 1/ })).toHaveCount(0)
})

test('un disco de varios ficheros se guarda en un .zip y se juega desde él, con sus estados (v0.136.0)', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'El WebKit de Linux no tiene OPFS')
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba-psx.bin'), rom('prueba-psx.cue')])
  await expect(page.getByText(/Juego añadido a PlayStation/)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^Pasar a iCloud/ }).click()
  const copia = await pasarANube(page, info)
  expect(copia).toMatch(/prueba-psx\.zip$/)
  expect(await discosEnLaApp(page)).toBe(0)
  await cerrarHoja(page)
  await page.getByRole('button', { name: 'prueba-psx, PlayStation, en iCloud' }).click()
  await page.getByTestId('selector-descarga').setInputFiles(copia)
  await page.getByTestId('descargar-juego').getByRole('button', { name: 'Jugar' }).click({ timeout: 15_000 })
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('pantalla')).toBeVisible()
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByTestId('biblioteca')).toBeVisible()
  expect(await discosEnLaApp(page)).toBe(0)
  // Con el mismo .zip y «+», vuelve a la app
  await selector(page).setInputFiles(copia)
  await expect(page.getByText(/«prueba-psx» vuelve a estar en el iPhone/)).toBeVisible({ timeout: 15_000 })
  expect(await discosEnLaApp(page)).toBe(1)
})

test('PlayStation 2: el guardado rápido no para el juego, y ni cargar ni salir enseguida lo pierden (v0.165.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  const guardado = () =>
    page.evaluate(async () => {
      for (const { name } of await indexedDB.databases()) {
        if (!name?.startsWith('puchiemulator')) continue
        const bd = await new Promise<IDBDatabase>((r, e) => Object.assign(indexedDB.open(name), { onsuccess: (x: Event) => r((x.target as IDBOpenDBRequest).result), onerror: e }))
        const todos = await new Promise<{ ranura: string; fecha: number; datos: ArrayBuffer; captura?: ArrayBuffer }[]>((r, e) =>
          Object.assign(bd.transaction('estados').objectStore('estados').getAll(), { onsuccess: (x: Event) => r((x.target as IDBRequest).result), onerror: e }),
        )
        bd.close()
        const e = todos.find((x) => x.ranura === 'rapida')
        if (e) return { fecha: e.fecha, bytes: e.datos.byteLength, captura: e.captura?.byteLength ?? 0, cabeza: [...new Uint8Array(e.datos, 0, 4)] }
      }
      return null
    })
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2.iso'))
  await entrar(page, 'PlayStation 2')
  const abrir = async () => {
    await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  }
  await abrir()
  const guardar = page.getByRole('button', { name: 'Guardar rápido', exact: true })
  const cargar = page.getByRole('button', { name: 'Cargar rápido', exact: true })
  await guardar.click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  const uno = await guardado()
  expect(uno?.cabeza).toEqual([0x50, 0x4b, 3, 4])
  expect(uno?.captura).toBeGreaterThan(100)
  // Cargar sin esperar: el guardado de ahora, no el de antes
  await guardar.click()
  await cargar.click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  const dos = await guardado()
  expect(dos?.fecha).toBeGreaterThan(uno?.fecha ?? 0)
  // Salir sin esperar: también se queda
  await page.waitForTimeout(500)
  await guardar.click()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByTestId('biblioteca')).toBeVisible({ timeout: 20_000 })
  await expect.poll(async () => (await guardado())?.fecha ?? 0).toBeGreaterThan(dos?.fecha ?? 0)
  // Y se vuelve a cargar al abrirlo otra vez
  await abrir()
  await cargar.click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toMatch(/El emulador ha fallado|No se pudo/)
})

// El punto de control paraba el juego unos 200 ms cada cinco minutos, y cada carga, otro tanto con la copia de «Deshacer»
for (const [fichero, consola] of [['prueba-ps2.iso', 'PlayStation 2'], ['prueba-gc.iso', 'GameCube'], ['prueba-3ds.3ds', 'Nintendo 3DS']] as const) test(`${consola}: el punto de control y «Deshacer» se guardan con el juego en marcha (v0.235.0)`, async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.addInitScript(() => localStorage.setItem('puchiemulator-punto-control', '2500'))
  const registro = () => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  await page.goto('/')
  await selector(page).setInputFiles(rom(fichero))
  await entrar(page, consola)
  await page.getByRole('button', { name: new RegExp(`^${fichero.split('.')[0]}, ${consola}`) }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => (await registro()).split('Punto de control').length, { timeout: 30_000 }).toBeGreaterThan(2)
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  // Varias cargas seguidas, y «Deshacer» la última, al momento y con la copia ya hecha
  for (const espera of [0, 1500]) {
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'Cargar rápido', exact: true }).click()
      await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
    }
    await page.waitForTimeout(espera)
    await page.getByRole('button', { name: 'Deshacer' }).click()
    await expect(page.getByText('Guardado rápido cargado')).toBeHidden()
  }
  expect(await registro()).toMatch(/Estado cargado.*msCopia/)
  // En la 3DS, cada carga compilaba otra vez todos los sombreadores del juego, esperándolos
  if (consola === 'Nintendo 3DS') {
    const desde = (await registro()).split('Rendimiento').length
    const medida = async () => (await registro()).split('Rendimiento')[desde]?.match(/sombreadores\\?":(\d+)/)?.[1]
    await page.getByRole('button', { name: 'Cargar rápido', exact: true }).click()
    await expect.poll(medida, { timeout: 60_000 }).toBe('0')
  }
  // El punto donde se dejó vale al volver
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: new RegExp(`^${fichero.split('.')[0]}, ${consola}`) }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect(page.getByTestId('mando')).toBeVisible()
  await page.getByRole('button', { name: 'Cargar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  expect(await registro()).not.toMatch(/El emulador ha fallado|No se pudo|no ha aceptado/)
})

// Manhunt 2 deja a medias una orden del vídeo, esperando datos: al seguir la partida en un núcleo recién abierto, el emulador fallaba
test('PlayStation 2: se sigue una partida guardada con una orden de vídeo a medias (v0.172.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-ipu.iso'))
  await entrar(page, 'PlayStation 2')
  const abrir = async () => {
    await page.getByRole('button', { name: /^prueba-ps2-ipu, PlayStation 2/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  }
  await abrir()
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByTestId('biblioteca')).toBeVisible({ timeout: 20_000 })
  await page.reload()
  await entrar(page, 'PlayStation 2')
  await abrir()
  await page.getByRole('button', { name: 'Cargar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro.replaceAll('\\"', '"')).toContain('"reanudar":true')
  expect(registro).not.toMatch(/El emulador ha fallado|No se pudo/)
})

// Una orden de vídeo que ya ha leído la mitad de sus datos. Al cargar el estado empezaba otra vez y pedía datos de más: el vídeo se paraba
test('PlayStation 2: un estado guardado en mitad de una orden de vídeo sigue por donde iba (v0.181.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  // En el centro hay un cuadrado verde siempre
  const fondo = () => tono(page, [0.05, 0.05])
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-ipu-mitad.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-ipu-mitad, PlayStation 2/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  // Aún sin acabar
  expect(['verde', 'rojo']).not.toContain(await fondo())
  await expect.poll(() => fondo(), { timeout: 40_000 }).toBe('verde')
  await page.getByRole('button', { name: 'Cargar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => fondo(), { timeout: 10_000 }).not.toBe('verde')
  await expect.poll(() => fondo(), { timeout: 40_000 }).toBe('verde')
})

test('PlayStation 2, GameCube y PSP se juegan desde un fichero de Archivos, sin copiarlo (v0.136.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'El WebKit de Linux no tiene OPFS')
  test.setTimeout(240_000)
  // Aislada, como en el iPhone: el disco lo lee su hilo, que con estos ficheros no puede usar el acceso síncrono (v0.219.0)
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
  const registro = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento' || e.m === 'Juego abierto').slice(-2).map((e) => e.x ?? '').join('\n'))
  for (const [fichero, consola] of [['prueba-ps2.iso', 'PlayStation 2'], ['prueba-gc.iso', 'GameCube'], ['prueba-psp.iso', 'PSP']] as const) {
    await page.getByRole('button', { name: 'Ajustes' }).click()
    await page.getByRole('button', { name: /^Almacenamiento/ }).click()
    await page.getByRole('button', { name: /^Juegos en iCloud/ }).click()
    const nube = page.getByRole('dialog', { name: 'Juegos en iCloud' })
    const [elegir] = await Promise.all([page.waitForEvent('filechooser'), nube.getByRole('button', { name: 'Añadir juegos sin descargarlos' }).click()])
    await elegir.setFiles(rom(fichero))
    await expect(page.getByText(new RegExp(`Juego añadido a ${consola}, sin descargar`))).toBeVisible({ timeout: 15_000 })
    await page.goto('/')
    await entrar(page, consola)
    await page.getByRole('button', { name: new RegExp(`, ${consola}, en iCloud$`) }).click()
    await page.getByTestId('selector-descarga').setInputFiles(rom(fichero))
    await page.getByTestId('descargar-juego').getByRole('button', { name: 'Jugar' }).click({ timeout: 15_000 })
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect(page.getByTestId('pantalla')).toBeVisible()
    await page.getByRole('button', { name: 'Guardar rápido' }).click()
    await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect.poll(registro, { timeout: 25_000 }).toMatch(/"sinCopiar":true[\s\S]*"discoVia":"fichero"/)
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
    await expect(page.getByTestId('biblioteca')).toBeVisible()
    expect(await discosEnLaApp(page)).toBe(0)
    await page.getByRole('button', { name: 'Consolas' }).click()
  }
})

/** Abre «Juegos en iCloud» desde la biblioteca o el inicio */
async function abrirNube(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Almacenamiento/ }).click()
  await page.getByRole('button', { name: /^Juegos en iCloud/ }).click()
  return page.getByRole('dialog', { name: 'Juegos en iCloud' })
}

test('iCloud: se guarda una consola entera menos un juego, se comprueba y se elige lo que se queda en el iPhone (v0.137.0)', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'El WebKit de Linux no tiene OPFS')
  test.setTimeout(90_000)
  await page.goto('/')
  const otra = Buffer.from(readFileSync(rom('prueba.gba')))
  otra[otra.length - 1] ^= 0xff
  const tercera = Buffer.from(otra)
  tercera[tercera.length - 2] ^= 0xff
  await selector(page).setInputFiles([
    { name: 'prueba.gba', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba.gba')) },
    { name: 'Segunda.gba', mimeType: 'application/octet-stream', buffer: otra },
    { name: 'Tercera.gba', mimeType: 'application/octet-stream', buffer: tercera },
  ])
  await expect(page.getByText(/3 juegos añadidos/)).toBeVisible({ timeout: 15_000 })
  await selector(page).setInputFiles([rom('prueba.nes'), rom('prueba-ps2.iso')])
  await expect(page.getByText(/2 juegos añadidos/)).toBeVisible({ timeout: 15_000 })
  const hoja = await abrirNube(page)
  await expect(hoja.getByTestId('resumen-nube')).toContainText('0 de 5 juegos en iCloud')

  // La consola entera menos uno, y otro de disco
  await hoja.getByRole('button', { name: /^Guardar juegos/ }).click()
  const guardar = page.getByRole('dialog', { name: 'Guardar en iCloud' })
  await expect(guardar.getByRole('button', { name: 'Continuar' })).toBeDisabled()
  await guardar.getByRole('checkbox', { name: 'Game Boy Advance', exact: true }).click()
  await guardar.getByRole('button', { name: 'Juegos de Game Boy Advance' }).click()
  await guardar.getByRole('checkbox', { name: 'Tercera' }).click()
  await expect(guardar.getByRole('checkbox', { name: 'Game Boy Advance', exact: true })).toHaveAttribute('aria-checked', 'mixed')
  await guardar.getByRole('checkbox', { name: 'PlayStation 2', exact: true }).click()
  await expect(guardar.getByRole('status')).toContainText('3 juegos')
  await guardar.getByRole('button', { name: 'Continuar' }).click()
  const copias: string[] = []
  for (const cual of ['1 de 2', '2 de 2']) {
    await expect(guardar.getByText(cual)).toBeVisible()
    const [descarga] = await Promise.all([page.waitForEvent('download'), guardar.getByRole('button', { name: 'Guardar en Archivos' }).click()])
    const copia = info.outputPath(descarga.suggestedFilename())
    await descarga.saveAs(copia)
    copias.push(copia)
  }
  expect(copias[0]).toMatch(/Game Boy Advance, 2 juegos, [\d-]+ [\d.]+\.zip$/)
  expect(copias[1]).toMatch(/prueba-ps2\.iso$/)

  // Comprobadas las dos a la vez, se hace sitio
  const [elegir] = await Promise.all([page.waitForEvent('filechooser'), guardar.getByRole('button', { name: 'Comprobar las copias' }).click()])
  await elegir.setFiles(copias)
  await expect(guardar.getByText('3 juegos guardados y comprobados')).toBeVisible({ timeout: 15_000 })
  await guardar.getByRole('button', { name: /Dejar solo en iCloud 3 juegos/ }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Quitar de la app', exact: true }).click()
  await expect(page.getByText(/3 juegos en iCloud: .* libres/)).toBeVisible()
  await guardar.getByRole('button', { name: 'Guardar más juegos' }).click()
  await expect(guardar.getByRole('checkbox', { name: 'PlayStation 2', exact: true })).toHaveCount(0)
  await page.mouse.click(180, 20)
  await expect(guardar).toHaveCount(0)
  await expect(hoja.getByTestId('resumen-nube')).toContainText('3 de 5 juegos en iCloud')

  // Para un viaje: se marca uno de iCloud y se trae con el .zip de su consola. Lo que no tiene copia no se puede quitar
  await hoja.getByRole('button', { name: /^Elegir los que se quedan/ }).click()
  const quedan = page.getByRole('dialog', { name: 'Juegos en el iPhone' })
  await expect(quedan.getByRole('checkbox', { name: 'NES', exact: true })).toBeDisabled()
  await expect(quedan.getByText(/2 juegos no se pueden quitar/)).toBeVisible()
  await quedan.getByRole('checkbox', { name: 'PlayStation 2', exact: true }).click()
  await expect(quedan.getByRole('status')).toContainText('En el iPhone, 3 juegos')
  const [traer] = await Promise.all([page.waitForEvent('filechooser'), quedan.getByRole('button', { name: 'Elegir su fichero en Archivos' }).click()])
  await traer.setFiles(copias[1])
  await expect(page.getByText(/«prueba-ps2» vuelve a estar en el iPhone/)).toBeVisible({ timeout: 15_000 })
  // Y de vuelta: sin marca, otra vez solo en iCloud, sin guardarlo de nuevo
  await quedan.getByRole('checkbox', { name: 'PlayStation 2', exact: true }).click()
  await quedan.getByRole('button', { name: 'Dejar solo en iCloud 1 juego' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Quitar de la app', exact: true }).click()
  await expect(page.getByText(/Juego en iCloud: .* libres/)).toBeVisible()
  await expect(quedan.getByRole('status')).toContainText('En el iPhone, 2 juegos')
  // En el .zip de la consola van dos juegos, pero vuelve solo el que se marca
  await quedan.getByRole('button', { name: 'Juegos de Game Boy Advance' }).click()
  await quedan.getByRole('checkbox', { name: 'Segunda' }).click()
  await expect(quedan.getByText(/Está en «Game Boy Advance, 2 juegos, /)).toBeVisible()
  const [uno] = await Promise.all([page.waitForEvent('filechooser'), quedan.getByRole('button', { name: 'Elegir su fichero en Archivos' }).click()])
  await uno.setFiles(copias[0])
  await expect(page.getByText(/«Segunda» vuelve a estar en el iPhone/)).toBeVisible({ timeout: 15_000 })
  await expect(quedan.getByRole('checkbox', { name: 'prueba', exact: true })).toHaveAttribute('aria-checked', 'false')
  await expect(quedan.getByRole('status')).toContainText('En el iPhone, 3 juegos')
})

test('iCloud con el mando: elegir juego a juego, llegar al botón de abajo y volver a la lista (v0.137.0)', async ({ page }) => {
  test.setTimeout(90_000)
  const { pulsar } = await mandoSimulado(page, 'Razer Kishi V3 Extended Gamepad')
  await page.setViewportSize({ width: 874, height: 402 })
  await page.goto('/')
  // Se repite hasta que la app lo apunta: en WebKit, justo al cargar aún no lo escucha, y sin saber qué mando es, el botón de abajo es volver
  await expect
    .poll(() =>
      page.evaluate(() => {
        window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: navigator.getGamepads()[0] }))
        return (localStorage.getItem('puchiemulator-ajustes') ?? '').includes('Razer Kishi')
      }),
    )
    .toBe(true)
  const base = readFileSync(rom('prueba.gba'))
  await selector(page).setInputFiles(
    Array.from({ length: 12 }, (_, i) => {
      const buffer = Buffer.from(base)
      buffer[buffer.length - 1] ^= i + 1
      return { name: `Juego ${String(i + 1).padStart(2, '0')}.gba`, mimeType: 'application/octet-stream', buffer }
    }),
  )
  await expect(page.getByText(/12 juegos añadidos/)).toBeVisible({ timeout: 30_000 })
  const hoja = await abrirNube(page)
  await hoja.getByRole('button', { name: /^Guardar juegos/ }).click()
  const guardar = page.getByRole('dialog', { name: 'Guardar en iCloud' })
  await guardar.getByRole('button', { name: 'Juegos de Game Boy Advance' }).click()
  await guardar.getByRole('checkbox', { name: 'Game Boy Advance', exact: true }).click()
  const marcado = () => page.evaluate(() => (document.querySelector('.foco-mando')?.getAttribute('aria-label') ?? document.querySelector('.foco-mando')?.textContent ?? '').trim())
  /** Cuánto de lo marcado tapa el pie de la hoja, de 0 a 1 */
  const tapado = () =>
    page.evaluate(() => {
      const f = document.querySelector('.foco-mando')
      const pie = document.querySelector('[data-pie]')
      if (!f || !pie || pie.contains(f)) return 0
      const [a, b] = [f.getBoundingClientRect(), pie.getBoundingClientRect()]
      return Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) / a.height
    })
  // Bajando no se queda ninguno detrás del botón, y al final se llega a él
  for (let i = 0; i < 20 && !/^Continuar/.test(await marcado()); i++) {
    await pulsar(13)
    expect(await tapado(), await marcado()).toBeLessThan(0.05)
  }
  expect(await marcado()).toMatch(/^Continuar/)
  // Subiendo se vuelve por donde se iba, y desde cualquier juego, a la derecha, está el botón
  await pulsar(12)
  expect(await marcado()).toBe('Juego 12')
  for (let i = 0; i < 4; i++) await pulsar(12)
  expect(await marcado()).toBe('Juego 08')
  await pulsar(15)
  expect(await marcado()).toMatch(/^Continuar/)
  await pulsar(12)
  expect(await marcado()).toBe('Juego 08')
  await pulsar(15)
  expect(await marcado()).toMatch(/^Continuar/)
  // En el envío, lo marcado es guardar, también mientras se prepara
  await pulsar(0)
  await expect(guardar.getByText('Un .zip con 12 juegos')).toBeVisible()
  await expect.poll(marcado).toMatch(/^(Preparando|Guardar en Archivos)/)
})

test('el aviso de la copia del día espera a que se vaya el «Deshacer» de otro (v0.137.0)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now() - 86_400_000 })))
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  // La copia tarda en prepararse, como con muchos estados
  await page.evaluate(() => {
    const de = window.CompressionStream
    window.CompressionStream = class extends de {
      constructor(f: CompressionFormat) {
        super(f)
        ;(window as unknown as { comprimiendo?: boolean }).comprimiendo = true
      }
      get readable() {
        return super.readable.pipeThrough(new TransformStream({ transform: (x, c) => new Promise((r) => setTimeout(() => r(c.enqueue(x)), 1500)) }))
      }
    }
  })
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /Opciones de/ }).first().click()
  await page.waitForFunction(() => (window as unknown as { comprimiendo?: boolean }).comprimiendo)
  await page.getByRole('dialog').getByRole('button', { name: /Quitar de la biblioteca/ }).click()
  const deshacer = page.getByRole('button', { name: 'Deshacer' })
  await expect(deshacer).toBeVisible()
  // Sale después, cuando el otro ya se ha ido
  const oferta = page.getByText('¿Guardar la copia de hoy en iCloud?')
  await page.waitForTimeout(2500)
  await expect(deshacer).toBeVisible()
  await expect(oferta).toHaveCount(0)
  await expect(oferta).toBeVisible({ timeout: 10_000 })
})

test('una vez al día, al salir de un juego, se ofrece la copia de todas las partidas para iCloud (v0.137.0)', async ({ page }, info) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('ajustes-puestos')) return
    sessionStorage.setItem('ajustes-puestos', '1')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now() - 86_400_000 }))
  })
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  const jugar = async () => {
    // El motor de Safari en Linux se cae si se abre un juego nada más salir de otro (en el iPhone no: docs/pendientes.md)
    if (info.project.name === 'webkit') await page.waitForTimeout(1500)
    await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  }
  await jugar()
  const aviso = page.getByText('¿Guardar la copia de hoy en iCloud?')
  await expect(aviso).toBeVisible({ timeout: 10_000 })
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Guardar', exact: true }).click()])
  expect(descarga.suggestedFilename()).toMatch(/^PuchiEmulator-partidas-\d{4}-\d\d-\d\d-\d\d\.\d\d\.\d\d\.puchicopia$/)
  await descarga.saveAs(info.outputPath('copia.puchicopia'))
  await expect(page.getByText(/Copia guardada: .*1 estado/)).toBeVisible()
  // Hoy ya no se vuelve a ofrecer
  await jugar()
  await page.waitForTimeout(2500)
  await expect(aviso).toHaveCount(0)
  const hoja = await abrirNube(page)
  await expect(hoja.getByText(/La última copia es de hoy a las/)).toBeVisible()
})

test('la hoja de bienvenida sale la primera vez y no vuelve', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('dialog', { name: 'Bienvenido' })).toBeVisible()
  await page.getByRole('button', { name: 'Entendido' }).click()
  await expect(page.getByRole('dialog', { name: 'Bienvenido' })).toBeHidden()
  await page.reload()
  await expect(page.getByText(/Añade tus juegos con/)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Bienvenido' })).toBeHidden()
})

test('ajustes: registro con lo ocurrido, copias de seguridad y restaurar con Deshacer', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  // Una partida guardada para que las copias tengan algo
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await pulsar(page, 'A')
  await page.mouse.up()
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()

  await page.getByRole('button', { name: 'Consolas' }).click()
  await page.getByRole('button', { name: 'Ajustes' }).click()
  // Ajustes por apartados (v0.25.0): una lista corta y una pantalla por apartado
  await expect(page.getByRole('button', { name: /^Sonido/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ver registro' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Registro/ }).click()
  await expect(page.getByRole('heading', { name: 'Registro' })).toBeVisible()
  await page.getByRole('button', { name: /Ver registro/ }).click()
  const registro = page.getByRole('textbox', { name: 'Registro' })
  await expect(registro).toHaveValue(/Inicio v/)
  await expect(registro).toHaveValue(/Juegos añadidos/)
  await expect(registro).toHaveValue(/Juego abierto/)
  // Sin nombres de juegos
  await expect(registro).not.toHaveValue(/prueba/i)
  await page.getByRole('dialog', { name: /Registro/ }).getByRole('button', { name: 'Copiar' }).click()
  await page.waitForTimeout(500)
  await page.mouse.click(200, 60)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Copias en este iPhone/ }).click()
  const copias = page.getByTestId('copias')
  await page.getByRole('button', { name: 'Crear copia ahora' }).click()
  await expect(page.getByText('Copia creada: 1 partida')).toBeVisible()
  await copias.getByRole('button', { name: /Manual, 1 partida/ }).click()
  await page.getByRole('button', { name: 'Restaurar esta copia' }).click()
  // La confirmación ignora los toques de sus primeros 450 ms (toques fantasma de iOS)
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restaurar' }).click()
  await expect(page.getByText('Copia restaurada')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  // La restauración deja también una copia previa
  await expect(copias.getByRole('button', { name: /Antes de recuperar/ })).toBeVisible()

  // De vuelta en la lista, el apartado enseña cuántas copias hay
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Copias en este iPhone\s*\d/ })).toBeVisible()
  await page.getByRole('button', { name: 'Consolas' }).click()
  await expect(page.getByTestId('consolas')).toBeVisible()
})

test('inicio: cada juego va a su consola, recuentos, seguir jugando y foto de la consola', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  // Desde la biblioteca de GBA se añade uno de Super Nintendo: va a su consola y se avisa
  await selector(page).setInputFiles(rom('prueba.sfc'))
  await expect(page.getByText('Juego añadido a Super Nintendo')).toBeVisible()
  await expect(page.getByTestId('biblioteca').getByRole('button', { name: /Super Nintendo$/ })).toHaveCount(0)

  await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: 'Consolas' }).click()

  const consolas = page.getByTestId('consolas')
  await expect(consolas.getByRole('button', { name: 'Game Boy Advance, 1 juego', exact: true })).toBeVisible()
  await expect(consolas.getByRole('button', { name: 'Super Nintendo, 1 juego', exact: true })).toBeVisible()
  await expect(consolas.getByRole('button', { name: 'Game Boy y Game Boy Color, sin juegos', exact: true })).toBeVisible()

  // Foto propia de una consola y vuelta al dibujo con Deshacer
  // Dos columnas (v0.26.0): la última jugada (GBA) va delante y las vacías, juntas al final
  const orden = await consolas.getByRole('button', { name: /^(Game Boy Advance|Super Nintendo), 1 juego$/ }).evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')))
  expect(orden).toEqual(['Game Boy Advance, 1 juego', 'Super Nintendo, 1 juego'])
  await expect(page.getByTestId('sin-juegos')).toContainText('Mega Drive')
  await consolas.getByRole('button', { name: 'Opciones de Game Boy Advance', exact: true }).click()
  // Iconos de las consolas (v0.81.3): cargados, dos en las que juntan dos consolas y el dibujo propio
  // en las que no tienen icono (Mega CD)
  const iconos = consolas.locator('img[data-icono-consola]')
  await expect(consolas.getByRole('button', { name: 'Game Boy Advance, 1 juego', exact: true }).locator('img[data-icono-consola="gba"]')).toBeVisible()
  await expect(consolas.getByRole('button', { name: 'Game Boy y Game Boy Color, sin juegos', exact: true }).locator('img[data-icono-consola]')).toHaveCount(2)
  await expect(consolas.getByRole('button', { name: /^Mega CD, / }).locator('svg[viewBox="-5 -5 240 160"]')).toHaveCount(1)
  await expect.poll(() => iconos.evaluateAll((is) => is.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toBe(true)
  const fotos = consolas.locator('img:not([data-icono-consola])')
  await page.getByTestId('selector-foto-consola').setInputFiles(rom('../../public/icono-512.png'))
  await expect(page.getByText('Foto puesta')).toBeVisible()
  await expect(fotos).toHaveCount(1)
  await expect(consolas.getByRole('button', { name: 'Game Boy Advance, 1 juego', exact: true }).locator('img[data-icono-consola]')).toHaveCount(0)
  // Al ir a Ajustes y volver, la foto conserva su dirección: no se vuelve a cargar ni parpadea (v0.35.1)
  const src = await fotos.getAttribute('src')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Consolas', exact: true }).click()
  await expect(fotos).toHaveAttribute('src', src!)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(fotos).toHaveCount(0)
  await expect(consolas.getByRole('button', { name: 'Game Boy Advance, 1 juego', exact: true }).locator('img[data-icono-consola="gba"]')).toBeVisible()

  // Seguir jugando abre el último juego y, al salir, vuelve a la biblioteca de su consola
  await page.getByRole('button', { name: /Seguir jugando a prueba/ }).click()
  await expect(page.getByTestId('juego')).toBeVisible()
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByRole('heading', { name: 'Game Boy Advance', exact: true })).toBeVisible()
})

test.describe('mando', () => {
  test('modo una mano en vertical, para la mano derecha y la izquierda, y tamaño de los botones', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.gba')
    await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    const mando = page.getByTestId('mando')
    const ancho = page.viewportSize()!.width
    const caja = async (nombre: string) => (nombre === 'Cruceta' ? mando.getByLabel('Cruceta') : mando.getByRole('button', { name: nombre, exact: true })).boundingBox()
    const tamNormal = (await caja('Cruceta'))!.width

    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
    await page.getByRole('radio', { name: 'Una mano' }).click()
    await page.getByRole('radio', { name: 'Mano derecha' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect(page.getByTestId('juego')).toHaveClass(/una-mano/)
    // Todo en la mitad derecha y abajo
    for (const n of ['Cruceta', 'A', 'B', 'Start', 'Select', 'L', 'R']) {
      const c = (await caja(n))!
      expect(c.x + c.width / 2, n).toBeGreaterThan(ancho * 0.2)
      expect(c.x + c.width, n).toBeLessThanOrEqual(ancho)
      expect(c.x, n).toBeGreaterThanOrEqual(0)
    }
    await pulsar(page, 'A')
    await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
    await page.mouse.up()

    // Mano izquierda: en espejo
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
    await page.getByRole('radio', { name: 'Mano izquierda' }).click()
    await page.getByRole('radio', { name: 'Enormes' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    const cruceta = (await caja('Cruceta'))!
    const a = (await caja('A'))!
    expect(cruceta.x).toBeLessThan(a.x)
    expect(cruceta.x).toBeLessThan(ancho * 0.2)
    for (const n of ['Cruceta', 'A', 'B', 'Start', 'Select', 'L', 'R']) {
      const c = (await caja(n))!
      expect(c.x, n).toBeGreaterThanOrEqual(0)
      expect(c.x + c.width, n).toBeLessThanOrEqual(ancho)
    }

    // Dos manos con botones enormes: la cruceta crece
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
    await page.getByRole('radio', { name: 'Dos manos' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    expect((await caja('Cruceta'))!.width).toBeGreaterThan(tamNormal)
  })
})

test('capturas en la ficha del juego: se bajan al abrirla o todas desde Ajustes, y se quedan', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'El WebKit de Linux de las pruebas olvida las cachés al recargar si no hay service worker, y con él la prueba no ve las peticiones')
  const pedidas: string[] = []
  await page.route('https://raw.githubusercontent.com/**', (r) => {
    const u = decodeURIComponent(r.request().url())
    if (/Named_(Snaps|Titles)/.test(u)) pedidas.push(u.slice(u.indexOf('Named_')))
    // Tetris no tiene la del título, y la de la partida es un enlace a la de otra edición
    if (u.includes('Named_Titles/Tetris')) return r.fulfill({ status: 404, body: '404: Not Found', headers: { 'access-control-allow-origin': '*' } })
    if (u.endsWith('Named_Snaps/Tetris (World) (Rev 1).png')) return r.fulfill({ body: 'Tetris (World).png', contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } })
    return r.fulfill({ path: rom('../../public/icono-512.png'), contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto('/')
  await selector(page).setInputFiles([
    { name: 'Advance Wars (Europe) (En,Fr,De,Es).gba', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba.gba')) },
    { name: 'Tetris (World) (Rev 1).gb', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba.gb')) },
  ])
  await expect(page.getByText(/carátulas puestas/i)).toBeVisible()
  expect(pedidas).toEqual([])

  // Al abrir la ficha, las dos; un toque la enseña grande y otro la deja como estaba
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  const partida = page.getByRole('button', { name: 'Captura de la partida' })
  await expect(partida).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pantalla de título' })).toBeVisible()
  expect(pedidas).toEqual(['Named_Snaps/Advance Wars (Europe) (En,Fr,De,Es).png', 'Named_Titles/Advance Wars (Europe) (En,Fr,De,Es).png'])
  const ancho = (await partida.boundingBox())!.width
  await partida.click()
  await expect.poll(async () => (await partida.boundingBox())!.width).toBeGreaterThan(ancho * 1.8)
  await partida.click()
  await expect.poll(async () => (await partida.boundingBox())!.width).toBeCloseTo(ancho, 0)

  // Todas de una vez: solo la que falta, siguiendo el enlace
  await page.goto('/')
  pedidas.length = 0
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Carátulas/ }).click()
  const todas = page.getByRole('button', { name: 'Buscar las capturas de todos los juegos' })
  await todas.click()
  await expect(page.getByText('1 juego con capturas nuevas')).toBeVisible()
  expect(pedidas.slice(0, 2)).toEqual(['Named_Snaps/Tetris (World) (Rev 1).png', 'Named_Snaps/Tetris (World).png'])
  expect(pedidas.some((p) => p.includes('Advance Wars'))).toBe(false)
  await expect(todas).toBeEnabled()
  await todas.click()
  await expect(page.getByText('No falta ninguna captura')).toBeVisible()

  // Y sin conexión siguen ahí
  await page.goto('/')
  pedidas.length = 0
  await entrar(page, 'Game Boy y Game Boy Color')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await expect(partida).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pantalla de título' })).toHaveCount(0)
  expect(pedidas).toEqual([])
})

test('carátulas automáticas: se ponen al añadir, no vuelven si se quitan y se pueden buscar las que faltan', async ({ page }) => {
  const descargas: string[] = []
  await page.route('https://raw.githubusercontent.com/**', (r) => {
    descargas.push(decodeURIComponent(r.request().url()))
    return r.fulfill({ path: rom('../../public/icono-512.png'), contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto('/')
  // Un fichero con el nombre habitual: la carátula se pone sola
  await selector(page).setInputFiles({ name: 'Advance Wars (Europe) (En,Fr,De,Es).gba', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba.gba')) })
  await expect(page.getByText('Carátula puesta')).toBeVisible()
  expect(descargas.at(-1)).toContain('Nintendo_-_Game_Boy_Advance/master/Named_Boxarts/Advance Wars (Europe) (En,Fr,De,Es).png')
  await entrar(page, 'Game Boy Advance')
  await expect(page.getByTestId('biblioteca').locator('img')).toHaveCount(1)

  // Si se quita, no vuelve a ponerse sola al abrir la app otra vez
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: 'Cambiar la carátula' }).click()
  await page.getByRole('button', { name: 'Quitar la carátula' }).click()
  await expect(page.getByTestId('biblioteca').locator('img')).toHaveCount(0)
  await page.reload()
  await page.waitForTimeout(1000)
  await entrar(page, 'Game Boy Advance')
  await expect(page.getByTestId('biblioteca').getByRole('button', { name: /^Advance Wars/ })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.getByTestId('biblioteca').locator('img')).toHaveCount(0)

  // Con el interruptor apagado no se busca al añadir
  await page.getByRole('button', { name: 'Consolas' }).click()
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Carátulas/ }).click()
  await page.getByRole('switch', { name: 'Poner la carátula al añadir un juego' }).click()
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Carátulas.*A mano/ })).toBeVisible()
  await page.getByRole('button', { name: 'Consolas' }).click()
  const antes = descargas.length
  await selector(page).setInputFiles({ name: 'Tetris (World) (Rev 1).gb', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba.gb')) })
  await expect(page.getByText(/Juego añadido/)).toBeVisible()
  await page.waitForTimeout(1000)
  expect(descargas.length).toBe(antes)

  // «Buscar ahora las que faltan» pone las dos
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Carátulas/ }).click()
  await page.getByRole('button', { name: 'Buscar ahora las que faltan' }).click()
  await expect(page.getByText('2 carátulas puestas')).toBeVisible()
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: 'Consolas' }).click()
  await entrar(page, 'Game Boy y Game Boy Color')
  await expect(page.getByTestId('biblioteca').locator('img')).toHaveCount(1)
})

test.describe('una mano en horizontal', () => {
  test.use({ viewport: { width: 844, height: 390 } })

  for (const mano of ['derecha', 'izquierda'] as const) {
    test(`mano ${mano}: la pantalla a un lado a toda la altura y los controles en columna al otro`, async ({ page }) => {
      await page.addInitScript((m) => {
        localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), modoMando: 'una-mano', mano: m }))
      }, mano)
      await page.goto('/')
      await anadir(page, 'prueba.gba')
      await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
      await expect(page.getByText('Cargando…')).toBeHidden()
      // La imagen de GBA a toda la altura (3:2) pegada al lado contrario a la mano
      const lienzo = (await page.getByTestId('pantalla').boundingBox())!
      expect(lienzo.height).toBe(390)
      expect(lienzo.width).toBe(585)
      // Pegada al borde contrario a la mano
      if (mano === 'derecha') expect(lienzo.x).toBeLessThan(2)
      else expect(lienzo.x + lienzo.width).toBeGreaterThan(842)
      const finImagen = mano === 'derecha' ? lienzo.x + lienzo.width : lienzo.x
      const mando = page.getByTestId('mando')
      for (const n of ['Cruceta', 'A', 'B', 'L', 'R', 'Start', 'Select']) {
        const c = (await (n === 'Cruceta' ? mando.getByLabel('Cruceta') : mando.getByRole('button', { name: n, exact: true })).boundingBox())!
        if (mano === 'derecha') expect(c.x, n).toBeGreaterThanOrEqual(finImagen - 1)
        else expect(c.x + c.width, n).toBeLessThanOrEqual(finImagen + 1)
        expect(c.y, n).toBeGreaterThanOrEqual(0)
        expect(c.y + c.height, n).toBeLessThanOrEqual(390)
      }
      await pulsar(page, 'A')
      await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
      await page.mouse.up()
    })
  }
})

test('pantalla grande: en vertical, la imagen de GBA de borde a borde; sin ella, con marco', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const ancho = page.viewportSize()!.width
  expect((await page.getByTestId('pantalla').boundingBox())!.width).toBe(ancho)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Pantalla lo más grande posible' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  expect((await page.getByTestId('pantalla').boundingBox())!.width).toBeLessThan(ancho - 30)
})

test('tiempo jugado: se cuenta al jugar y se ve en la biblioteca, el detalle y las estadísticas', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Estadísticas' })).toBeVisible()
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await pulsar(page, 'A', 3000)
  await page.mouse.up()
  await page.getByRole('button', { name: 'Menú' }).click()
  await expect(page.getByText(/Llevas \d+ s en esta partida/)).toBeVisible()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()

  // En la ficha del juego y en su detalle
  await expect(page.getByTestId('biblioteca').getByText(/^\d+ s, hoy$/)).toBeVisible()
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await expect(page.getByText(/^\d+ s en 1 partida$/)).toBeVisible()
  // Pasada la guardia contra toques fantasma, tocar el fondo cierra la hoja
  await page.waitForTimeout(500)
  await page.mouse.click(200, 40)
  await expect(page.getByRole('dialog')).toBeHidden()

  // En las estadísticas
  await page.getByRole('button', { name: 'Consolas' }).click()
  await page.getByRole('button', { name: 'Estadísticas' }).click()
  await expect(page.getByTestId('total')).toContainText(/\d+ s/)
  await expect(page.getByText('1', { exact: true }).first()).toBeVisible()
  await expect(page.getByTestId('tus-juegos')).toContainText('prueba')
  await expect(page.getByTestId('por-consola')).toContainText('Game Boy Advance')
  // Al tocar la columna de hoy se ve su tiempo
  await page.getByTestId('grafico-tiempo').getByRole('button').last().click()
  await expect(page.getByTestId('grafico-tiempo')).toContainText(/: \d+ s/)
  // Y los juegos de ese día, debajo (v0.144.0); otro toque los quita. La etiqueta del máximo, por encima de las columnas
  const deHoy = page.getByTestId('grafico-tiempo').getByTestId('juegos-columna')
  await expect(deHoy).toContainText('prueba')
  await expect(deHoy).toContainText('Game Boy Advance, 1 partida')
  const maximo = (await page.getByTestId('grafico-tiempo').getByTestId('maximo').boundingBox())!
  const columna = (await page.getByTestId('grafico-tiempo').getByRole('button').last().boundingBox())!
  expect(maximo.y + maximo.height).toBeLessThanOrEqual(columna.y + 1)
  await page.getByTestId('grafico-tiempo').getByRole('button').last().click()
  await expect(deHoy).toBeHidden()
  await page.getByTestId('cuando-juegas').getByRole('button', { name: /: \d+ s$/ }).first().click()
  await expect(page.getByTestId('cuando-juegas').getByTestId('juegos-columna')).toContainText('prueba')
  for (const periodo of ['Mes', 'Año', 'Siempre']) {
    await page.getByRole('radio', { name: periodo }).click()
    await expect(page.getByTestId('total')).toContainText(/\d+ s/)
  }
  await page.getByRole('button', { name: 'Consolas' }).click()
  // Desde la v0.26.0, un icono en la cabecera del inicio
  await expect(page.getByRole('button', { name: 'Estadísticas' })).toBeVisible()
})

test('Super Nintendo: cuatro botones, tema Super, botones que responden y partida guardada', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.sfc')
  await expect(page.getByRole('heading', { name: 'Super Nintendo' })).toBeVisible()
  await page.getByRole('button', { name: /prueba, Super Nintendo/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'super')
  const mando = page.getByTestId('mando')
  for (const n of ['A', 'B', 'X', 'Y', 'L', 'R', 'Start', 'Select']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  // Rombo: X arriba, B abajo, Y a la izquierda y A a la derecha
  const caja = async (n: string) => (await mando.getByRole('button', { name: n, exact: true }).boundingBox())!
  const [a, b, x, y] = [await caja('A'), await caja('B'), await caja('X'), await caja('Y')]
  expect(x.y).toBeLessThan(a.y)
  expect(b.y).toBeGreaterThan(a.y)
  expect(y.x).toBeLessThan(x.x)
  expect(a.x).toBeGreaterThan(x.x)

  // Azul sin pulsar; con A, verde y la marca en la memoria de partida
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 255, 0])
  await page.mouse.up()
  await page.waitForTimeout(1500)
  await page.reload()
  await entrar(page, 'Super Nintendo')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([255, 0, 0])
})

test('Game Boy y Game Boy Color comparten consola y biblioteca, GBA va aparte, y cada juego conserva su tema', async ({ page }) => {
  const gb = readFileSync(rom('prueba.gb'))
  const gbc = Buffer.from(gb)
  gbc[0x143] = 0x80 // indicador de Game Boy Color
  gbc[0x134] = 0x51 // otra ROM distinta
  await page.goto('/')
  await selector(page).setInputFiles([
    { name: 'Clasico.gb', mimeType: 'application/octet-stream', buffer: gb },
    { name: 'En color.gbc', mimeType: 'application/octet-stream', buffer: gbc },
  ])
  await expect(page.getByText('2 juegos añadidos')).toBeVisible()
  const consolas = page.getByTestId('consolas')
  await expect(consolas.getByRole('button')).toHaveCount(19) // su tarjeta con el botón de opciones y las diecisiete vacías juntas (v0.26.0; la N64, desde la v0.32.0; la PlayStation, desde la v0.37.0; la Neo Geo, desde la v0.53.0; la Saturn, desde la v0.54.0; la PlayStation 2, desde la v0.59.0; el Mega CD, desde la v0.75.0; la GameCube; la Dreamcast, desde la v0.87.0; la PSP, desde la v0.88.0; la 3DS, desde la v0.89.0; la PS Vita, desde la v0.94.0)
  await expect(page.getByTestId('sin-juegos').getByRole('button')).toHaveCount(17)
  await expect(consolas.getByRole('button', { name: 'Game Boy y Game Boy Color, 2 juegos', exact: true })).toBeVisible()

  await entrar(page, 'Game Boy y Game Boy Color')
  await expect(page.getByRole('heading', { name: 'Game Boy y Color', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Clasico, Game Boy', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'En color, Game Boy Color', exact: true })).toBeVisible()

  // El de Color se juega con su tema y, al salir, se vuelve a la biblioteca conjunta
  await page.getByRole('button', { name: 'En color, Game Boy Color', exact: true }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'uva')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByRole('heading', { name: 'Game Boy y Color', exact: true })).toBeVisible()

  // Uno de GBA va a su propia consola, con aviso
  await selector(page).setInputFiles(rom('prueba.gba'))
  await expect(page.getByText('Juego añadido a Game Boy Advance')).toBeVisible()
  await expect(page.getByRole('button', { name: 'prueba, Game Boy Advance', exact: true })).toHaveCount(0)
})

test.describe('pantalla de Super Nintendo', () => {
  test.use({ viewport: { width: 844, height: 390 } })

  test('en horizontal, a 4:3 a toda la altura y sin el menú encima; con píxel exacto, a 8:7', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.sfc')
    await page.getByRole('button', { name: /prueba, Super Nintendo/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    const lienzo = (await page.getByTestId('pantalla').boundingBox())!
    expect(lienzo.height).toBe(390)
    expect(lienzo.width).toBe(520)
    // Ninguna herramienta (tampoco el menú, desde la v0.91.0 en la esquina de la derecha) encima de la imagen
    for (const n of ['Menú', 'Guardar rápido', 'Cargar rápido', 'Avance rápido (desactivado)']) {
      const c = (await page.getByRole('button', { name: n, exact: true }).boundingBox())!
      expect(c.x + c.width <= lienzo.x || c.x >= lienzo.x + lienzo.width, n).toBe(true)
    }
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radio', { name: 'Píxel exacto (8:7)' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect.poll(async () => (await page.getByTestId('pantalla').boundingBox())!.width).toBe(445)
    await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  })
})

test.describe('transiciones', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('entrar y volver se animan y no admiten toques repetidos', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.gba') // entra en la biblioteca con animación
    // Durante la animación conviven las dos pantallas: la que se va, sin poder tocarse
    const saliente = page.locator('[data-saliendo]')
    await page.getByRole('button', { name: 'Consolas' }).click()
    await expect(saliente).toHaveCount(1)
    await expect(saliente).toHaveAttribute('aria-hidden', 'true')
    await expect(page.locator('.capa.entra-desde-izquierda')).toHaveCount(1)
    // Un segundo toque durante la animación no navega
    await page.getByRole('button', { name: 'Ajustes' }).click({ force: true })
    await expect(saliente).toHaveCount(0)
    await expect(page.getByTestId('consolas')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Ajustes' })).toHaveCount(0)
    // Pasada la animación, sí
    await page.getByRole('button', { name: 'Ajustes' }).click()
    await expect(page.locator('.capa.entra-desde-derecha')).toHaveCount(1)
    await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible()
    await expect(saliente).toHaveCount(0)
  })
})

test('Nintendo DS (en pruebas): arranca sin BIOS, dos pantallas, botones, táctil y sin rebobinado', async ({ page }) => {
  const errores: string[] = []
  page.on('pageerror', (e) => errores.push(e.message))
  await page.goto('/')
  await anadir(page, 'prueba.nds')
  await expect(page.getByRole('heading', { name: 'Nintendo DS' })).toBeVisible()
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Dos pantallas apiladas: 256 x 384
  const lienzo = page.getByTestId('pantalla')
  await expect.poll(() => lienzo.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([256, 384])
  // En vertical (v0.45.0, opción A del usuario): las pantallas tan grandes como quepan por encima de
  // los botones, centradas, y L, R, la cruceta y los botones debajo, sin tapar la táctil
  const ancho = page.viewportSize()!.width
  await expect.poll(async () => (await lienzo.boundingBox())!.height).toBeGreaterThan(200)
  const cajaLienzo = (await lienzo.boundingBox())!
  expect(Math.abs(cajaLienzo.x + cajaLienzo.width / 2 - ancho / 2)).toBeLessThanOrEqual(2)
  for (const n of ['L', 'R', 'A', 'B', 'X', 'Y']) {
    const b = (await page.getByTestId('mando').getByRole('button', { name: n, exact: true }).boundingBox())!
    expect(b.y, n).toBeGreaterThanOrEqual(cajaLienzo.y + cajaLienzo.height - 1)
  }
  const arriba = () => lienzo.evaluate((c: HTMLCanvasElement) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(128, 96, 1, 1).data.slice(0, 3)])
  await expect.poll(arriba).toEqual([0, 0, 251])
  await pulsar(page, 'A')
  await expect.poll(arriba).toEqual([0, 251, 0])
  await page.mouse.up()
  await expect.poll(arriba).toEqual([0, 0, 251])
  // Tocar la pantalla de abajo hace de lápiz y no pulsa ningún botón
  const caja = (await lienzo.boundingBox())!
  await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height * 0.75)
  await page.mouse.down()
  await page.mouse.move(caja.x + caja.width * 0.7, caja.y + caja.height * 0.8, { steps: 4 })
  await page.mouse.up()
  await expect.poll(arriba).toEqual([0, 0, 251])
  // Sin rebobinado en DS; X e Y sí
  await expect(page.getByRole('button', { name: /Rebobinar/ })).toHaveCount(0)
  await expect(page.getByTestId('mando').getByRole('button', { name: 'X', exact: true })).toBeVisible()
  expect(errores).toEqual([])
})

test('Nintendo DS: el código del juego va traducido, y se quita y se pone con el juego en marcha (v0.158.0)', async ({ page }) => {
  test.setTimeout(150_000)
  await page.goto('/')
  // Programa propio: cuentas, saltos y accesos a memoria al azar (nucleos/nds/banco/azar.py)
  await anadir(page, 'prueba-azar.nds')
  await page.getByRole('button', { name: /prueba-azar, Nintendo DS/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const registro = () => page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
  const medida = async () => (await registro()).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').pop() ?? ''
  const traducido = async () => Number(/"trPct":([\d.]+)/.exec(await medida())?.[1] ?? NaN)
  await expect.poll(traducido, { timeout: 40_000 }).toBeGreaterThan(20)
  expect(await medida()).toMatch(/"trRegiones":[1-9]/)
  expect(await medida()).toContain('"trRechazados":0')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Traducir el código del juego' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(traducido, { timeout: 75_000 }).toBe(0)
  // No se ha vuelto a abrir ni ha fallado: es la misma partida
  const r = await registro()
  expect(r.filter((e) => e.m === 'Juego abierto')).toHaveLength(1)
  expect(r.map((e) => e.m)).not.toContain('El emulador ha fallado')
})

test('Nintendo DS: con «Ahorrar batería» no se dibujan las imágenes que no se enseñan, y la que se ve responde igual (v0.157.0)', async ({ page }) => {
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, limite30: true }))
  })
  await page.goto('/')
  await anadir(page, 'prueba.nds')
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const arriba = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return [...g.getImageData(128, 96, 1, 1).data.slice(0, 3)]
    })
  for (let i = 0; i < 3; i++) {
    await expect.poll(arriba).toEqual([0, 0, 251])
    await pulsar(page, 'A')
    await expect.poll(arriba).toEqual([0, 251, 0])
    await page.mouse.up()
  }
  await expect.poll(arriba).toEqual([0, 0, 251])
  const detalle = async () => (await deRegistro(page, 'Rendimiento')).map((r) => r.detalle ?? {}).at(-1) ?? {}
  await expect.poll(async () => Number((await detalle()).sinVer ?? 0), { timeout: 40_000 }).toBeGreaterThan(10)
  // Desde la v0.158.0, casi todo va traducido y instr9 es lo poco que sigue haciendo el intérprete
  expect(Number((await detalle()).trPct)).toBeGreaterThan(50)
  expect(Number((await detalle()).instr9)).toBeGreaterThan(0)
})

test('mando para juegos de rol: por juego, A grande, botón de menú elegido y correr fijo', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.sfc')
  await page.getByRole('button', { name: /prueba, Super Nintendo/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const mando = page.getByTestId('mando')
  await expect(page.getByRole('button', { name: /^Correr/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: 'Mando para juegos de rol' }).click()
  // Super Nintendo: menú en X por defecto; se cambia a Start y se corre con Y
  await expect(page.getByRole('radiogroup', { name: 'Botón de menú' }).getByRole('radio', { name: 'X' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('radiogroup', { name: 'Botón de menú' }).getByRole('radio', { name: 'Start' }).click()
  await page.getByRole('radiogroup', { name: 'Correr con' }).getByRole('radio', { name: 'Y' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()

  // A más grande que B; el menú del juego encima de A; X e Y siguen a la vista
  const caja = async (n: string | RegExp) => (await mando.getByRole('button', { name: n, exact: typeof n === 'string' }).boundingBox())!
  const [a, b, menu] = [await caja('A'), await caja('B'), await caja(/^Menú del juego \(Start\)$/)]
  expect(a.width).toBeGreaterThan(b.width * 1.4)
  expect(menu.y + menu.height / 2).toBeLessThan(a.y)
  await expect(mando.getByRole('button', { name: 'X', exact: true })).toBeVisible()
  await expect(mando.getByRole('button', { name: 'Y', exact: true })).toBeVisible()
  // A responde igual que siempre
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 255, 0])
  await page.mouse.up()

  // Correr fijo con Y, debajo de la A: se activa y se suelta con un toque
  const correr = mando.getByRole('button', { name: 'Correr con Y fijo' })
  const cajaCorrer = (await correr.boundingBox())!
  expect(cajaCorrer.y).toBeGreaterThanOrEqual(a.y + a.height - 4)
  expect(cajaCorrer.x + cajaCorrer.width).toBeGreaterThan(a.x + a.width / 2)
  await correr.click()
  await expect(correr).toHaveAttribute('aria-pressed', 'true')
  await correr.click()
  await expect(correr).toHaveAttribute('aria-pressed', 'false')

  // Es solo de este juego: un juego de GBA sigue con el mando normal
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByTestId('juego')).toHaveCount(0)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByRole('button', { name: /^Correr/ })).toHaveCount(0)
  await expect(mando.getByRole('button', { name: /^Menú del juego/ })).toHaveCount(0)
})

test('la palanca derecha del mando es el lápiz de la DS: cursor, tocar con el gatillo, y se va solo (v0.111.0)', async ({ page }) => {
  const { poner, ejes } = await mandoSimulado(page)
  // Lo que la página manda al hilo del motor: los toques de la pantalla táctil
  await page.addInitScript(() => {
    const w = window as unknown as { __toques: unknown[] }
    w.__toques = []
    const enviar = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, m: { metodo?: string }, ...r: unknown[]) {
      if (m?.metodo === 'puntero') w.__toques.push(m)
      return enviar.call(this, m, ...(r as [Transferable[]]))
    } as typeof enviar
  })
  await page.goto('/')
  await anadir(page, 'prueba.nds')
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const cursor = page.getByTestId('cursor-lapiz')
  await expect(cursor).toBeHidden()
  await ejes(0, 0, 0.6, 0.6)
  await expect(cursor).toBeVisible()
  await page.waitForTimeout(300)
  await ejes(0, 0, 0, 0)
  await page.waitForTimeout(100)
  const imagen = (await page.getByTestId('pantalla').boundingBox())!
  const c = (await cursor.boundingBox())!
  // En la pantalla de abajo, más abajo y a la derecha del centro
  expect(c.y + c.height / 2).toBeGreaterThan(imagen.y + imagen.height * 0.75)
  expect(c.x + c.width / 2).toBeGreaterThan(imagen.x + imagen.width / 2)
  const toques = () => page.evaluate(() => (window as unknown as { __toques: unknown[] }).__toques.length)
  expect(await toques()).toBe(0)
  await poner(7)
  await expect(cursor).toHaveClass(/tocando/)
  await expect.poll(toques).toBe(1)
  await poner()
  await expect(cursor).not.toHaveClass(/tocando/)
  await expect.poll(toques).toBe(2)
  await expect(cursor).toBeHidden({ timeout: 8_000 })

  // Se quita en este juego, desde el menú
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: 'Palanca derecha como lápiz' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await ejes(0, 0, 0.6, 0.6)
  await page.waitForTimeout(300)
  await expect(cursor).toBeHidden()
})

test('Nintendo DS: reiniciar varias veces no rompe el juego y se vuelve a abrir', async ({ page }) => {
  const errores: string[] = []
  page.on('pageerror', (e) => errores.push(e.message))
  await page.goto('/')
  await anadir(page, 'prueba.nds')
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const lienzo = page.getByTestId('pantalla')
  const arriba = () => lienzo.evaluate((c: HTMLCanvasElement) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(128, 96, 1, 1).data.slice(0, 3)])
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: 'Reiniciar' }).click()
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: 'Reiniciar', exact: true }).last().click()
    await expect(page.getByText('No se ha podido abrir')).toHaveCount(0)
  }
  // Sigue en español y responde a A después de reiniciar
  await expect.poll(arriba).toEqual([0, 0, 251])
  await pulsar(page, 'A')
  await expect.poll(arriba).toEqual([0, 251, 0])
  await page.mouse.up()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(arriba).toEqual([0, 0, 251])
  expect(errores).toEqual([])
})

test('si la última vez no se pudo seguir donde se dejó, se abre con la partida guardada y avisa', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  // Como si la página se hubiera caído al cargar el punto donde se dejó
  const id = createHash('sha1').update(readFileSync(rom('prueba.gba'))).digest('hex')
  await page.evaluate((id) => localStorage.setItem('puchiemulator-cargando-auto', id), id)
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByText(/No se ha podido seguir donde lo dejaste/)).toBeVisible()
  await expect(page.getByText('No se ha podido abrir')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-cargando-auto'))).toBeNull()
})

test('los ajustes de pantalla y botones se guardan por juego', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // En este juego, botones enormes y una mano
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await expect(page.getByText('Botones de este juego')).toBeVisible()
  await page.getByRole('radiogroup', { name: 'Tamaño de los botones' }).getByRole('radio', { name: 'Enormes' }).click()
  await page.getByRole('radiogroup', { name: 'Distribución del mando' }).getByRole('radio', { name: 'Una mano' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByTestId('juego')).toHaveClass(/una-mano/)
  await expect(page.getByTestId('juego')).toHaveAttribute('style', /--escala: 1\.3/)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()

  // Otro juego sigue con los generales
  await page.goto('/')
  await anadir(page, 'prueba.sfc')
  await page.getByRole('button', { name: /prueba, Super Nintendo/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).not.toHaveClass(/una-mano/)
  await expect(page.getByTestId('juego')).toHaveAttribute('style', /--escala: 1;/)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()

  // Y el primero conserva los suyos hasta que vuelve a los generales
  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).toHaveClass(/una-mano/)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('button', { name: 'Usar los ajustes generales' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByTestId('juego')).not.toHaveClass(/una-mano/)
})

test('colores como en la consola: la GBA se ve con sus colores reales y se puede quitar', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, ultimaCopia: Date.now() })))
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // El azul puro de la ROM sale más apagado, como en la pantalla de la GBA
  await expect.poll(async () => (await colorCentral(page))[2]).toBeLessThan(250)
  const corregido = await colorCentral(page)
  expect(corregido).not.toEqual([0, 0, 255])
})

test('enviar los estados de este juego desde su menú: un .zip con la copia de ese juego solo (v0.79.0)', async ({ page }, info) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  // Un estado de otro juego, que no debe ir en el fichero
  await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((r) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => r(p.result)
    })
    const id = 'b'.repeat(40)
    await new Promise<void>((r) => {
      const tx = bd.transaction('estados', 'readwrite')
      tx.objectStore('estados').put({ clave: `${id}:auto`, id, ranura: 'auto', datos: new Uint8Array(1000).buffer, fecha: 1 })
      tx.oncomplete = () => r()
    })
    bd.close()
  })
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Enviar los estados de este juego' }).click()
  const descarga = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  const d = await descarga
  expect(d.suggestedFilename()).toMatch(/^PuchiEmulator-estados-\d{4}-\d\d-\d\d-\d{6}\.zip$/)
  const ruta = info.outputPath('estados.zip')
  await d.saveAs(ruta)
  const dentro = unzipSync(new Uint8Array(readFileSync(ruta)))
  const nombres = Object.keys(dentro)
  // Desde la v0.81.9, una copia por estado (y otra con la partida del juego, si la hay)
  for (const n of nombres) expect(n).toMatch(/^PuchiEmulator-((partida|momento|estado-\w+)-[\d-]+\.puchicopia|registro-[\d-]+\.txt)$/)
  // Y, desde la v0.125.0, el momento en que está el juego (sin guardarlo en la app) y su registro
  expect(nombres.filter((n) => n.startsWith('PuchiEmulator-momento-'))).toHaveLength(1)
  expect(strFromU8(dentro[nombres.find((n) => n.endsWith('.txt'))!])).toMatch(/Juego abierto.*"sistema":"gba"/)
  const delEstado = nombres.filter((n) => n.startsWith('PuchiEmulator-estado-'))
  expect(delEstado).toEqual([expect.stringMatching(/^PuchiEmulator-estado-rapida-/)])
  const copia = info.outputPath('estados.puchicopia')
  writeFileSync(copia, dentro[delEstado[0]])

  // Se recupera como cualquier copia: solo el estado de este juego
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((r) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => r(p.result)
    })
    await new Promise<void>((r) => {
      const tx = bd.transaction('estados', 'readwrite')
      tx.objectStore('estados').clear()
      tx.oncomplete = () => r()
    })
    bd.close()
  })
  await page.getByRole('button', { name: 'Consolas' }).click()
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Copia de toda la app/ }).click()
  await page.getByTestId('selector-copia').setInputFiles(copia)
  await expect(page.getByText(/^Recuperado: .*\b1 estado$/)).toBeVisible({ timeout: 30_000 })
  const claves = await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((r) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => r(p.result)
    })
    const k = await new Promise<IDBValidKey[]>((r) => {
      const p = bd.transaction('estados').objectStore('estados').getAllKeys()
      p.onsuccess = () => r(p.result)
    })
    bd.close()
    return k.map(String)
  })
  // Al salir se guarda el «auto» del juego; el del otro juego no venía en el fichero
  expect(claves.some((k) => k.endsWith(':rapida'))).toBe(true)
  expect(claves.some((k) => k.startsWith('bbbb'))).toBe(false)
})

test('aviso para guardar la copia de partidas: sale con partidas y «Más tarde» lo calla', async ({ page }) => {
  // Solo en la primera carga: después, la app guarda lo que haga el usuario («Más tarde»)
  await page.addInitScript(() => {
    if (sessionStorage.getItem('ajustes-puestos')) return
    sessionStorage.setItem('ajustes-puestos', '1')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false }))
  })
  await page.goto('/')
  await expect(page.getByTestId('aviso-copia')).toHaveCount(0)
  await anadir(page, 'prueba.sfc')
  await page.getByRole('button', { name: /prueba, Super Nintendo/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await pulsar(page, 'A') // la ROM de prueba guarda en la partida al pulsar A
  await page.mouse.up()
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.goto('/')
  const aviso = page.getByTestId('aviso-copia')
  await expect(aviso).toBeVisible()
  await expect(aviso).toContainText('Aún no has guardado ninguna')
  await aviso.getByRole('button', { name: 'Más tarde' }).click()
  await expect(aviso).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('consolas')).toBeVisible()
  await expect(page.getByTestId('aviso-copia')).toHaveCount(0)
})

test('biblioteca: buscar, ordenar, favoritos y notas', async ({ page }) => {
  await page.goto('/')
  // Un segundo juego de GBA: la misma ROM con un byte distinto al final (otra huella, otro juego)
  const otra = Buffer.from(readFileSync(rom('prueba.gba')))
  otra[otra.length - 1] ^= 0xff
  const tipo = 'application/octet-stream'
  await selector(page).setInputFiles([
    { name: 'prueba.gba', mimeType: tipo, buffer: readFileSync(rom('prueba.gba')) },
    { name: 'Árbol Épico.gba', mimeType: tipo, buffer: otra },
  ])
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible()
  await entrar(page, 'Game Boy Advance')
  const biblioteca = page.getByTestId('biblioteca')
  await expect(biblioteca.getByRole('button', { name: /Game Boy Advance$/ })).toHaveCount(2)

  // Buscar sin acentos ni mayúsculas
  await page.getByRole('searchbox', { name: 'Buscar juegos' }).fill('ARBOL epi')
  await expect(biblioteca.getByRole('button', { name: /Game Boy Advance$/ })).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Buscar juegos' }).fill('zelda')
  await expect(page.getByText('Ningún juego coincide con «zelda»')).toBeVisible()
  await page.getByRole('button', { name: 'Borrar la búsqueda' }).click()
  await expect(biblioteca.getByRole('button', { name: /Game Boy Advance$/ })).toHaveCount(2)

  // Por nombre
  await page.getByRole('button', { name: 'Ordenar: Últimos jugados, primero el último' }).click()
  const ordenes = page.getByRole('radiogroup', { name: 'Ordenar los juegos' })
  await expect(ordenes.getByRole('radio')).toHaveCount(6)
  await ordenes.getByRole('radio', { name: 'Nombre' }).click()
  await expect(ordenes).toContainText('De la A a la Z')
  // El que está puesto, otra vez: al revés (v0.178.0)
  await ordenes.getByRole('radio', { name: 'Nombre' }).click()
  await expect(ordenes).toContainText('De la Z a la A')
  await cerrarHoja(page)
  const nombres = () => biblioteca.getByRole('button', { name: /Game Boy Advance$/ }).evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')))
  await expect.poll(nombres).toEqual(['prueba, Game Boy Advance', 'Árbol Épico, Game Boy Advance'])
  await page.getByRole('button', { name: 'Ordenar: Nombre, de la z a la a' }).click()
  await ordenes.getByRole('radio', { name: 'Nombre' }).click()
  await cerrarHoja(page)
  await expect.poll(nombres).toEqual(['Árbol Épico, Game Boy Advance', 'prueba, Game Boy Advance'])

  // En lista (v0.178.0): se recuerda, enseña el estado y tiene las mismas opciones
  await page.getByRole('button', { name: 'Ver en lista' }).click()
  await expect(biblioteca.getByTestId('fila-juego')).toHaveCount(2)
  await expect(biblioteca.getByTestId('fila-juego').first()).toContainText('Pendiente')
  await page.reload()
  await entrar(page, 'Game Boy Advance')
  await expect(biblioteca.getByTestId('fila-juego')).toHaveCount(2)
  await expect.poll(nombres).toEqual(['Árbol Épico, Game Boy Advance', 'prueba, Game Boy Advance'])

  // Favorito: pasa arriba, en su grupo
  await page.getByRole('button', { name: 'Opciones de prueba', exact: true }).click()
  await page.getByRole('button', { name: 'Añadir a favoritos' }).click()
  await expect(page.getByText('Favoritos', { exact: true })).toBeVisible()
  await expect.poll(nombres).toEqual(['prueba, Game Boy Advance', 'Árbol Épico, Game Boy Advance'])

  // Notas desde la biblioteca; se ven después en el menú del juego
  await page.getByRole('button', { name: 'Notas' }).click()
  await page.getByRole('textbox', { name: 'Notas del juego' }).fill('Voy por la segunda mazmorra')
  await expect(page.getByText('Guardada')).toBeVisible()
  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: 'prueba, Game Boy Advance' }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Notas' }).click()
  await expect(page.getByRole('textbox', { name: 'Notas del juego' })).toHaveValue('Voy por la segunda mazmorra')
})

test('estado de cada juego: se cambia en sus opciones, filtra la biblioteca y sale en estadísticas', async ({ page }) => {
  await page.goto('/')
  const otra = Buffer.from(readFileSync(rom('prueba.gba')))
  otra[otra.length - 1] ^= 0xff
  const tipo = 'application/octet-stream'
  await selector(page).setInputFiles([
    { name: 'prueba.gba', mimeType: tipo, buffer: readFileSync(rom('prueba.gba')) },
    { name: 'Otro.gba', mimeType: tipo, buffer: otra },
  ])
  await expect(page.getByText(/añadido/i)).toBeVisible()
  await entrar(page, 'Game Boy Advance')
  const chips = page.getByRole('radiogroup', { name: 'Ver los juegos' })
  await expect(chips.getByRole('radio', { name: 'Pendiente 2' })).toBeVisible()

  await page.getByRole('button', { name: 'Opciones de prueba', exact: true }).click()
  const estado = page.getByRole('radiogroup', { name: 'Estado del juego' })
  await expect(estado.getByRole('radio', { name: 'Pendiente' })).toHaveAttribute('aria-checked', 'true')
  await estado.getByRole('radio', { name: /Terminado/ }).click()
  await expect(estado.getByRole('radio', { name: /Terminado/ })).toHaveAttribute('aria-checked', 'true')

  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  await expect(page.getByTestId('biblioteca').getByLabel('Terminado')).toHaveCount(1)
  await chips.getByRole('radio', { name: 'Terminado 1' }).click()
  await expect(page.getByTestId('biblioteca').getByRole('button', { name: /Game Boy Advance$/ })).toHaveCount(1)

  // Jugar al otro un momento lo pasa a «probando» (v0.153.0; «jugando» lo marca el usuario) y hace que haya estadísticas
  await chips.getByRole('radio', { name: /^Todos/ }).click()
  await page.getByRole('button', { name: 'Otro, Game Boy Advance' }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await pulsar(page, 'A', 1500)
  await page.mouse.up()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(chips.getByRole('radio', { name: 'Probando 1' })).toBeVisible()

  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  const porEstado = page.getByTestId('por-estado')
  await expect(porEstado).toContainText('1Terminado')
  await expect(porEstado).toContainText('1Probando')
  await expect(porEstado).toContainText('0Jugando')
  await expect(page.getByTestId('resumen-diario')).toHaveText('1 terminado (1 este año)')
})

test('diario y «Jugando ahora» (v0.153.0): nota de 0 a 100, el juego quitado sigue con su carátula y «Seguir jugando» enseña solo los marcados', async ({ page }) => {
  await page.goto('/')
  const otra = Buffer.from(readFileSync(rom('prueba.gba')))
  otra[otra.length - 1] ^= 0xff
  const tipo = 'application/octet-stream'
  await selector(page).setInputFiles([
    { name: 'prueba.gba', mimeType: tipo, buffer: readFileSync(rom('prueba.gba')) },
    { name: 'Otro.gba', mimeType: tipo, buffer: otra },
  ])
  await expect(page.getByText(/añadido/i)).toBeVisible()
  await entrar(page, 'Game Boy Advance')
  // Los dos se abren un momento: quedan en «Probando» (y con un rato de juego hay estadísticas)
  for (const nombre of ['prueba', 'Otro']) {
    await page.getByRole('button', { name: `${nombre}, Game Boy Advance` }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await pulsar(page, 'A', 1500)
    await page.mouse.up()
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  }
  // Sin ninguno marcado, «Seguir jugando» enseña los dos, como antes
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Seguir jugando a Otro' })).toBeVisible()
  await expect(page.getByTestId('otros-recientes').getByRole('button')).toHaveCount(1)

  // En Estadísticas, «Mis juegos»: los dos en «Probando», y se marca uno
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  const ahora = page.getByTestId('jugando-ahora')
  await expect(ahora.getByTestId('fila-probando')).toHaveCount(2)
  await ahora.getByRole('switch', { name: 'Jugando a prueba' }).click()
  await expect(ahora.getByTestId('fila-jugando')).toHaveCount(1)
  await expect(ahora.getByTestId('fila-jugando')).toContainText('prueba')
  await expect(ahora.getByTestId('fila-probando')).toHaveCount(1)
  await expect(page.getByTestId('por-estado')).toContainText('1Jugando')
  await expect(page.getByTestId('diario')).toContainText('Cuando marques un juego como terminado o abandonado')

  // El inicio enseña solo el marcado
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Seguir jugando a prueba' })).toBeVisible()
  await expect(page.getByTestId('otros-recientes')).toHaveCount(0)

  // «Otro» se termina, con una foto de carátula, y se le pone nota desde sus opciones
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: 'Opciones de Otro', exact: true }).click()
  await page.getByRole('button', { name: 'Poner carátula' }).click()
  await page.getByTestId('selector-foto').setInputFiles(rom('../../public/icono-192.png'))
  await expect(page.getByText('Carátula puesta')).toBeVisible()
  await page.getByRole('button', { name: 'Opciones de Otro', exact: true }).click()
  await page.getByRole('radiogroup', { name: 'Estado del juego' }).getByRole('radio', { name: /Terminado/ }).click()
  await page.getByTestId('poner-nota').click()
  const editor = page.getByTestId('editor-nota')
  await expect(page.getByTestId('nota-elegida')).toHaveText('Sin nota')
  await editor.getByRole('slider').fill('84')
  await expect(page.getByTestId('nota-elegida')).toHaveText('84')
  await editor.getByRole('button', { name: 'Un punto más' }).click()
  await expect(page.getByTestId('nota-elegida')).toHaveText('85')
  await cerrarHoja(page)
  await page.getByRole('button', { name: 'Opciones de Otro', exact: true }).click()
  await expect(page.getByTestId('poner-nota')).toContainText('85')

  // Se quita de la biblioteca: en el diario sigue con su nota y su carátula
  await page.getByRole('button', { name: 'Quitar de la biblioteca' }).click()
  await expect(page.getByRole('button', { name: 'Otro, Game Boy Advance' })).toHaveCount(0)
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Mis juegos' }).click()
  const fila = page.getByTestId('fila-diario')
  await expect(fila).toHaveCount(1)
  await expect(fila).toContainText('Otro')
  await expect(fila).toContainText('ya no está en la biblioteca')
  await expect(fila).toContainText('85')
  await expect(fila.locator('img')).toHaveCount(1)
  await expect(page.getByTestId('resumen-diario')).toHaveText('1 terminado (1 este año), nota media 85')

  // Desde el diario se cambia la nota y se pasa a abandonado, aunque el juego ya no esté
  await fila.click()
  await page.getByTestId('editor-nota').getByRole('button', { name: 'Un punto menos' }).click()
  await expect(page.getByTestId('nota-elegida')).toHaveText('84')
  await page.getByRole('radiogroup', { name: 'Cómo lo dejaste' }).getByRole('radio', { name: 'Abandonado' }).click()
  await cerrarHoja(page)
  await expect(fila).toContainText('84')
  await expect(page.getByTestId('resumen-diario')).toHaveText('1 abandonado, nota media 84')

  // Quitarlo del diario se puede deshacer
  await fila.click()
  await page.getByRole('button', { name: 'Quitar del diario' }).click()
  await expect(fila).toHaveCount(0)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(fila).toHaveCount(1)
  await expect(fila).toContainText('84')
})

test('resumen de un mes y de un año (v0.178.0): horas, terminados y abandonados con su nota, y la fecha se puede cambiar', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await expect(page.getByTestId('biblioteca')).toBeVisible()
  // Partidas y diario inventados: 10 h a uno, 2 h a otro y 1 min a un tercero
  await page.evaluate(async () => {
    const H = 3_600_000
    const mes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
    const anterior = new Date(new Date(mes).getFullYear(), new Date(mes).getMonth() - 1, 10, 12).getTime()
    const bd = await new Promise<IDBDatabase>((si, no) => { const p = indexedDB.open('puchiemulator'); p.onsuccess = () => si(p.result); p.onerror = () => no(p.error) })
    const tx = bd.transaction(['sesiones', 'diario'], 'readwrite')
    const s = (juegoId: string, inicio: number, ms: number) => tx.objectStore('sesiones').add({ juegoId, nombre: juegoId, sistema: 'ps2', inicio, fin: inicio + ms, ms })
    s('Largo', anterior, 9 * H); s('Largo', mes + 60_000, 0.1 * H); s('Corto', anterior, 2 * H); s('Abierto', anterior, 60_000)
    tx.objectStore('diario').put({ id: 'Largo', nombre: 'Largo', sistema: 'ps2', estado: 'terminado', fecha: anterior + 86_400_000, nota: 9 })
    tx.objectStore('diario').put({ id: 'Corto', nombre: 'Corto', sistema: 'ps2', estado: 'abandonado', fecha: anterior + 86_400_000 })
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Resumen' }).click()
  const tramo = page.getByTestId('tramo')
  const ahora = await tramo.textContent()
  await expect(page.getByTestId('horas-resumen')).toContainText('6 min')
  await expect(page.getByTestId('terminados-resumen')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled()

  // El mes anterior: todo
  await page.getByRole('button', { name: 'Mes anterior' }).click()
  await expect(tramo).not.toHaveText(ahora!)
  await expect(page.getByTestId('horas-resumen')).toContainText('11 h 01 min')
  await expect(page.getByTestId('cifras-resumen')).toContainText('2juegos jugados')
  await expect(page.getByTestId('cifras-resumen')).toContainText('90nota media de 1 juego')
  await expect(page.getByTestId('terminados-resumen')).toContainText('9 h en total')
  await expect(page.getByTestId('abandonados-resumen')).toContainText('Poner nota')
  await expect(page.getByTestId('plataformas-resumen')).toContainText('Horas por plataforma')
  await expect(page.getByTestId('jugados-resumen')).toContainText('Y 1 juego que solo abriste unos minutos')
  await expect(page.getByRole('button', { name: 'Mes anterior' })).toBeDisabled()
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/resumen-mes.png`, fullPage: true })

  // Se terminó hoy: pasa a este mes
  await page.getByTestId('terminados-resumen').getByTestId('fila-diario').click()
  const hoy = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/nota.png` })
  await page.getByLabel('Fecha', { exact: true }).fill(hoy)
  await cerrarHoja(page)
  await expect(page.getByTestId('terminados-resumen')).toHaveCount(0)
  await page.getByRole('button', { name: 'Mes siguiente' }).click()
  await expect(page.getByTestId('terminados-resumen')).toContainText('Largo')

  // El año, mes a mes, y de vuelta a un mes al tocarlo (en enero, el mes anterior es del año pasado)
  await page.getByRole('radio', { name: 'Por año' }).click()
  await expect(tramo).toHaveText(hoy.slice(0, 4))
  const meses = page.getByTestId('meses-resumen').getByRole('button')
  await expect(meses).toHaveCount(hoy.slice(5, 7) === '01' ? 1 : 2)
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/resumen-ano.png`, fullPage: true })
  await meses.first().click()
  await expect(tramo).toHaveText(ahora!)
})

test('seguir jugando: el último juego en grande y los demás recientes a su lado', async ({ page }) => {
  await page.goto('/')
  for (const [fichero, nombre] of [
    ['prueba.sfc', /prueba, Super Nintendo/],
    ['prueba.gba', /prueba.*Game Boy Advance/i],
  ] as const) {
    await page.goto('/')
    await anadir(page, fichero)
    await page.getByRole('button', { name: nombre }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  }
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Seguir jugando a prueba' })).toContainText('Game Boy Advance')
  const otros = page.getByTestId('otros-recientes')
  await expect(otros.getByRole('button')).toHaveCount(1)
  await otros.getByRole('button', { name: 'prueba, Super Nintendo: seguir' }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).toHaveAttribute('data-sistema', 'snes')
})

test('efecto retro: rejilla en GBA y tele en Super Nintendo, por juego, encima de la imagen y sin tapar los toques (v0.205.0)', async ({ page }) => {
  const activar = async () => {
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await expect(page.getByRole('radiogroup', { name: 'Filtro de imagen' })).toHaveCount(0)
    await page.getByRole('switch', { name: 'Efecto retro' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  const efecto = page.getByTestId('efecto-retro')
  for (const [fichero, consola, tipo, lineas] of [['prueba.gba', 'Game Boy Advance', 'lcd', '160'], ['prueba.sfc', 'Super Nintendo', 'tele', '224']] as const) {
    await page.goto('/')
    await anadir(page, fichero)
    await page.getByRole('button', { name: new RegExp(`prueba.*${consola}`, 'i') }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    // Lo del otro juego no pasa a este
    await expect(efecto).toHaveCount(0)
    await activar()
    await expect(efecto).toHaveAttribute('data-tipo', tipo)
    await expect(efecto).toHaveAttribute('data-lineas', lineas)
    // Cubre la imagen justo, punto a punto de la pantalla, y no recoge toques
    const [f, l] = [(await efecto.boundingBox())!, (await page.getByTestId('pantalla').boundingBox())!]
    expect(Math.abs(f.width - l.width)).toBeLessThan(1)
    expect(Math.abs(f.height - l.height)).toBeLessThan(1)
    const c = await efecto.evaluate((e: HTMLCanvasElement) => {
      const d = e.getContext('2d')!.getImageData(0, 0, e.width, e.height).data
      return { ancho: e.width / devicePixelRatio, toques: getComputedStyle(e).pointerEvents, esquina: d[3], alfas: new Set(d.filter((_, i) => i % 4 === 3)).size }
    })
    expect(Math.abs(c.ancho - l.width)).toBeLessThan(1)
    expect(c.toques).toBe('none')
    expect(c.alfas).toBeGreaterThan(2)
    if (tipo === 'tele') expect(c.esquina).toBe(255)
    // El juego se sigue viendo y responde debajo
    await pulsar(page, 'A')
    await expect.poll(async () => { const [r, g, b] = await colorCentral(page); return g > r + 40 && g > b + 40 }).toBe(true)
    // Cambiarlo con el juego abierto queda en el registro
    await expect.poll(() => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).toContain('Efecto retro cambiado')
    await page.mouse.up()
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: 'Salir' }).click()
  }
})

test('modo noche: se enciende en el menú, oscurece la pantalla sin tapar los toques y se recuerda', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('modo-noche')).toHaveCount(0)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  // Dentro de Pantalla desde la v0.124.1
  await expect(page.getByRole('switch', { name: 'Modo noche' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Modo noche' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  const capa = page.getByTestId('modo-noche')
  await expect(capa).toBeVisible()
  expect(await capa.evaluate((e) => [getComputedStyle(e).mixBlendMode, getComputedStyle(e).pointerEvents])).toEqual(['multiply', 'none'])
  // Los botones siguen respondiendo a través de la capa
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await page.mouse.up()
  // Se recuerda en la siguiente partida
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('modo-noche')).toBeVisible()
})

test.describe('pantallas de Nintendo DS', () => {
  test.use({ viewport: { width: 844, height: 390 } })

  /** Color de un punto del lienzo (x e y de 0 a 1). */
  const punto = (page: Page, x: number, y: number) =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)], [x, y])

  async function elegir(page: Page, disposicion: string, tactil?: string) {
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: 'Pantallas de Nintendo DS' }).getByRole('radio', { name: disposicion }).click()
    if (tactil) await page.getByRole('radiogroup', { name: 'Pantalla táctil' }).getByRole('radio', { name: tactil }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }

  test('en vertical, la imagen empieza por debajo de la franja que iOS difumina bajo la hora (v0.158.0)', async ({ page }, info) => {
    await page.setViewportSize({ width: 402, height: 874 })
    await page.addInitScript(() => localStorage.setItem('puchiemulator-zona-segura', JSON.stringify({ vertical: { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 }, horizontal: { arriba: 0, abajo: 20, izquierda: 62, derecha: 62 } })))
    await page.goto('/')
    await anadir(page, 'prueba.nds')
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    const lienzo = page.getByTestId('pantalla')
    const mirar = async (como: string) => {
      // La ventana entera y la corta con la que iOS 26 abre a veces la app
      for (const alto of [874, 812]) {
        await page.setViewportSize({ width: 402, height: alto })
        await page.waitForTimeout(500)
        await page.screenshot({ path: info.outputPath(`${como.replaceAll(' ', '-')}-${alto}.png`) })
        const c = (await lienzo.boundingBox())!
        expect(c.y, `${como}, ${alto}`).toBeGreaterThanOrEqual(62 + 20 - 0.5)
        if (como !== 'apiladas') continue
        for (const n of ['L', 'R']) expect((await page.getByTestId('mando').getByRole('button', { name: n, exact: true }).boundingBox())!.y, `${n}, ${alto}`).toBeGreaterThanOrEqual(c.y + c.height - 1)
        expect(c.height, `${alto}`).toBeGreaterThan(420)
      }
    }
    await mirar('apiladas')
    for (const d of ['Lado a lado', 'Libro', 'Grande y pequeña', 'Solo una']) {
      await elegir(page, d)
      await mirar(d)
    }
    await elegir(page, 'Apiladas')
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
    await page.getByRole('radio', { name: 'Una mano' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await mirar('una mano')
  })

  test('libro (Hotel Dusk): pantallas giradas lado a lado, táctil a la derecha o a la izquierda, pocos botones', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.nds')
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await elegir(page, 'Libro')
    const juego = page.getByTestId('juego')
    await expect(juego).toHaveAttribute('data-disposicion', 'libro-derecha')
    const lienzo = page.getByTestId('pantalla')
    await expect.poll(() => lienzo.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([384, 256])
    // La de arriba (azul en la ROM de prueba) a la izquierda; la táctil a la derecha
    await expect.poll(() => punto(page, 0.25, 0.5)).toEqual([0, 0, 251])
    expect(await punto(page, 0.75, 0.5)).not.toEqual([0, 0, 251])
    // Solo cruceta, A, B y Start; la imagen no queda debajo de ningún botón
    const mando = page.getByTestId('mando')
    for (const n of ['L', 'R', 'X', 'Y', 'Select']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeHidden()
    const caja = (await lienzo.boundingBox())!
    for (const n of ['A', 'B', 'Start']) {
      const b = (await mando.getByRole('button', { name: n, exact: true }).boundingBox())!
      expect(b.x + b.width, n).toBeLessThanOrEqual(caja.x + 1)
    }
    expect(caja.height).toBeGreaterThan(330)
    await pulsar(page, 'A')
    await expect.poll(() => punto(page, 0.25, 0.5)).toEqual([0, 251, 0])
    await page.mouse.up()

    // Táctil a la izquierda: todo al revés
    await elegir(page, 'Libro', 'Táctil a la izquierda')
    await expect(juego).toHaveAttribute('data-disposicion', 'libro-izquierda')
    await expect.poll(() => punto(page, 0.75, 0.5)).toEqual([0, 0, 251])
    expect(await punto(page, 0.25, 0.5)).not.toEqual([0, 0, 251])
  })

  test('lado a lado: las dos pantallas sin girar, la táctil a la derecha, y los botones debajo', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.nds')
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await elegir(page, 'Lado a lado')
    const lienzo = page.getByTestId('pantalla')
    await expect.poll(() => lienzo.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([512, 192])
    await expect.poll(() => punto(page, 0.25, 0.5)).toEqual([0, 0, 251])
    expect(await punto(page, 0.75, 0.5)).not.toEqual([0, 0, 251])
    // Los botones, debajo de la imagen
    const caja = (await lienzo.boundingBox())!
    for (const n of ['A', 'B', 'Start']) {
      const b = (await page.getByTestId('mando').getByRole('button', { name: n, exact: true }).boundingBox())!
      expect(b.y, n).toBeGreaterThanOrEqual(caja.y + caja.height - 1)
    }
    expect(caja.width).toBeGreaterThan(600)
  })

  test('solo una: una pantalla a todo lo ancho, el botón pasa a la otra y se recuerda; el lápiz, solo en la táctil (v0.82.1)', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.nds')
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await elegir(page, 'Solo una')
    const lienzo = page.getByTestId('pantalla')
    await expect.poll(() => lienzo.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([256, 192])
    await expect(page.getByTestId('miniatura-ds')).toHaveCount(0)
    // Empieza en la táctil; el botón pasa a la de arriba (azul) y vuelve
    await expect.poll(() => punto(page, 0.5, 0.5)).not.toEqual([0, 0, 251])
    await page.getByRole('button', { name: 'Cambiar a la pantalla de arriba' }).click()
    await expect.poll(() => punto(page, 0.5, 0.5)).toEqual([0, 0, 251])
    await page.reload()
    await entrar(page, 'Nintendo DS')
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await expect.poll(() => punto(page, 0.5, 0.5)).toEqual([0, 0, 251])
    await page.getByRole('button', { name: 'Cambiar a la pantalla de abajo' }).click()
    await expect.poll(() => punto(page, 0.5, 0.5)).not.toEqual([0, 0, 251])
    // Las herramientas caben y no se pisan
    const cajas = []
    for (const n of ['Guardar rápido', 'Cargar rápido', 'Menú', /^Soplar/, 'Cambiar a la pantalla de arriba', /^Avance rápido/]) cajas.push((await page.getByRole('button', { name: n, exact: typeof n === 'string' }).boundingBox())!)
    for (const [i, a] of cajas.entries())
      for (const b of cajas.slice(i + 1)) expect(a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5).toBe(true)
    const vista = page.viewportSize()!
    for (const c of cajas) expect(c.x >= 0 && c.x + c.width <= vista.width).toBe(true)
    // En horizontal (v0.91.0), ninguna encima de la imagen
    const imagen = (await lienzo.boundingBox())!
    if (vista.width > vista.height) for (const c of cajas) expect(c.x + c.width <= imagen.x + 1 || c.x >= imagen.x + imagen.width - 1).toBe(true)
    if (vista.height > vista.width) expect(Math.abs((cajas[0].x + cajas.at(-1)!.x + cajas.at(-1)!.width) / 2 - vista.width / 2)).toBeLessThan(2)
  })

  test('grande y pequeña: la miniatura tiene tres tamaños', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.nds')
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await elegir(page, 'Grande y pequeña')
    const mini = page.getByTestId('miniatura-ds')
    const mediana = (await mini.boundingBox())!.width
    for (const [tam, cmp] of [
      ['Miniatura pequeña', (w: number) => expect(w).toBeLessThan(mediana * 0.8)],
      ['Grande', (w: number) => expect(w).toBeGreaterThan(mediana * 1.2)],
    ] as const) {
      await page.getByRole('button', { name: 'Menú', exact: true }).click()
      await page.getByRole('button', { name: /^Pantalla/ }).click()
      await page.getByRole('radiogroup', { name: 'Tamaño de la miniatura' }).getByRole('radio', { name: tam }).click()
      await page.getByRole('button', { name: 'Volver al menú' }).click()
      await page.getByRole('button', { name: 'Seguir jugando' }).click()
      await expect.poll(async () => (await mini.boundingBox())!.width).not.toBe(mediana)
      cmp((await mini.boundingBox())!.width)
    }
  })

  test('grande y pequeña: la miniatura se arrastra, un toque intercambia y se recuerda', async ({ page }) => {
    await page.goto('/')
    await anadir(page, 'prueba.nds')
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await elegir(page, 'Grande y pequeña')
    const lienzo = page.getByTestId('pantalla')
    await expect.poll(() => lienzo.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([256, 192])
    const mini = page.getByTestId('miniatura-ds')
    await expect(mini).toBeVisible()
    const colorMini = () => mini.locator('canvas').evaluate((c: HTMLCanvasElement) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(128, 96, 1, 1).data.slice(0, 3)])
    // Grande, la táctil; en la miniatura, la de arriba (azul)
    await expect.poll(colorMini).toEqual([0, 0, 251])
    expect(await punto(page, 0.5, 0.5)).not.toEqual([0, 0, 251])
    // Un toque las intercambia
    await mini.click()
    await expect.poll(() => punto(page, 0.5, 0.5)).toEqual([0, 0, 251])
    // Arrastrarla la mueve (y no intercambia)
    const antes = (await mini.boundingBox())!
    await page.mouse.move(antes.x + 20, antes.y + 20)
    await page.mouse.down()
    await page.mouse.move(antes.x - 200, antes.y + 120, { steps: 6 })
    await page.mouse.up()
    await expect.poll(async () => (await mini.boundingBox())!.x).toBeLessThan(antes.x - 150)
    // Ya quieta: con la máquina cargada, aún le quedaba camino
    let despues = (await mini.boundingBox())!
    await expect.poll(async () => { const x = despues.x; await page.waitForTimeout(150); despues = (await mini.boundingBox())!; return despues.x - x }).toBe(0)
    expect(await punto(page, 0.5, 0.5)).toEqual([0, 0, 251])
    // Se recuerda al volver a abrir
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
    await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await expect.poll(() => punto(page, 0.5, 0.5)).toEqual([0, 0, 251])
    await expect.poll(async () => Math.abs((await mini.boundingBox())!.x - despues.x)).toBeLessThan(3)
  })
})

test('pantalla, aparte del mando: por juego y con solo las opciones de su consola', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await expect(page.getByText('Pantalla de este juego')).toBeVisible()
  // En GBA: colores como en la consola, sin las opciones de Super Nintendo ni de DS; sin botones
  await expect(page.getByRole('switch', { name: 'Colores como en la consola' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Imagen de Super Nintendo' })).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Pantallas de Nintendo DS' })).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Tamaño de los botones' })).toHaveCount(0)
  await page.getByRole('switch', { name: 'Píxeles nítidos' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByTestId('juego')).toHaveClass(/suave/)
  // El mando ya no tiene ajustes de imagen
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await expect(page.getByRole('switch', { name: 'Pantalla lo más grande posible' })).toHaveCount(0)
  await expect(page.getByRole('switch', { name: 'Efecto retro' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()

  // Otro juego sigue nítido; en Super Nintendo sale su opción y no la de colores
  await page.goto('/')
  await anadir(page, 'prueba.sfc')
  await page.getByRole('button', { name: /prueba, Super Nintendo/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).not.toHaveClass(/suave/)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await expect(page.getByRole('radiogroup', { name: 'Imagen de Super Nintendo' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Colores como en la consola' })).toHaveCount(0)
})

test('nueve ranuras de estado con nombre', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Estados guardados' }).click()
  for (const r of ['1', '5', '9']) await expect(page.getByRole('button', { name: `Guardar en la ranura ${r}`, exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Guardar en la ranura 7', exact: true }).click()
  await expect(page.getByText('Guardado en «Ranura 7»')).toBeVisible()
  page.once('dialog', (d) => void d.accept('Antes del jefe'))
  await page.getByRole('button', { name: 'Poner nombre a la ranura 7' }).click()
  await expect(page.getByText('Antes del jefe')).toBeVisible()
  // Guardar otra vez en la misma ranura conserva el nombre
  await page.getByRole('button', { name: 'Guardar en la ranura 7', exact: true }).click()
  await expect(page.getByText('Guardado en «Antes del jefe»')).toBeVisible()
  await page.getByRole('button', { name: 'Cargar la ranura 7', exact: true }).click()
  await expect(page.getByText('«Antes del jefe» cargado')).toBeVisible()
})

test('borrar estados: uno a uno con Deshacer o todos, en el juego y en las opciones de la carátula (v0.95.3)', async ({ page }, info) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByRole('button', { name: 'Cargar rápido' })).toBeEnabled()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Estados guardados' }).click()
  for (const r of ['2', '4', '6']) {
    await page.getByRole('button', { name: `Guardar en la ranura ${r}`, exact: true }).click()
    await expect(page.getByText(`Guardado en «Ranura ${r}»`)).toBeVisible()
  }
  await page.getByRole('button', { name: 'Borrar estados…' }).click()
  const lista = page.getByTestId('borrar-estados')
  await expect(lista.getByRole('button')).toHaveCount(4)
  // Uno, y vuelve con «Deshacer»
  await lista.getByRole('button', { name: 'Borrar Ranura 4' }).click()
  await expect(page.getByText('«Ranura 4» borrado')).toBeVisible()
  await expect(lista.getByRole('button')).toHaveCount(3)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(lista.getByRole('button')).toHaveCount(4)
  // El rápido: su botón de cargar se apaga
  await lista.getByRole('button', { name: 'Borrar Guardado rápido' }).click()
  await expect(lista.getByRole('button')).toHaveCount(3)
  await page.getByRole('button', { name: 'Listo' }).click()
  await expect(page.getByRole('button', { name: 'Cargar la ranura 4', exact: true })).toBeEnabled()
  // En la papelera, y vuelve desde ahí (v0.233.0)
  await page.getByRole('button', { name: /^Borrados hace poco/ }).click()
  const papelera = page.getByTestId('estados-borrados')
  await expect(papelera.getByRole('button')).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('papelera.png') })
  await papelera.getByRole('button', { name: 'Recuperar Guardado rápido' }).click()
  await expect(page.getByText('Recuperado como guardado rápido')).toBeVisible()
  await expect(papelera.getByText('No hay ninguno')).toBeVisible()
  await page.getByRole('button', { name: 'Volver', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Borrados hace poco/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Borrar estados…' }).click()
  await lista.getByRole('button', { name: 'Borrar Guardado rápido' }).click()
  await expect(lista.getByRole('button')).toHaveCount(3)
  await page.getByRole('button', { name: 'Listo' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByRole('button', { name: 'Cargar rápido' })).toBeDisabled()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Salir/ }).click()

  // Desde la biblioteca, todos; el punto donde se dejó se queda
  await page.getByRole('button', { name: /^Opciones de prueba/ }).click()
  const hoja = page.getByRole('dialog')
  await hoja.getByRole('button', { name: /^Estados guardados/ }).click()
  await page.getByRole('button', { name: 'Borrar estados…' }).click()
  await page.getByRole('button', { name: 'Borrar todos' }).click()
  await page.waitForTimeout(500) // la guardia de las confirmaciones
  await page.getByRole('alertdialog').getByRole('button', { name: 'Borrar todos' }).click()
  await expect(page.getByText('3 estados borrados')).toBeVisible()
  await expect(hoja.getByText('Seguir donde lo dejé')).toBeVisible()
  await expect(hoja.getByRole('button', { name: /^Estados guardados/ })).toHaveCount(0)
  // Los tres y el rápido de antes, en la papelera
  await hoja.getByRole('button', { name: /^Estados borrados hace poco/ }).click()
  await expect(papelera.getByRole('button')).toHaveCount(4)
  await papelera.getByRole('button', { name: 'Recuperar Ranura 6' }).click()
  await expect(page.getByText('Recuperado en la ranura 6')).toBeVisible()
  await page.getByRole('button', { name: 'Borrarlos del todo' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Borrar del todo' }).click()
  await expect(hoja.getByText('Ranura 6', { exact: true })).toBeVisible()
  await expect(hoja.getByRole('button', { name: /^Borrados hace poco/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver', exact: true }).click()

  // La partida, con confirmación (v0.105.0): cancelar no borra nada
  const borrar = hoja.getByRole('button', { name: 'Borrar la partida y los estados' })
  await borrar.click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
  await expect(hoja.getByText('Seguir donde lo dejé')).toBeVisible()
  await borrar.click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Borrar', exact: true }).click()
  await expect(page.getByText('Partida y estados borrados')).toBeVisible()
  await page.getByRole('button', { name: /^Opciones de prueba/ }).click()
  await expect(hoja.getByRole('button', { name: 'Jugar', exact: true })).toBeVisible()
  await expect(borrar).toHaveCount(0)
})

test('turbo: por juego, con su marca, y el botón se pulsa y se suelta solo', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const a = page.getByTestId('mando').getByRole('button', { name: 'A', exact: true })
  await expect(a).not.toHaveClass(/turbo/)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: 'Turbo en A' }).click()
  await expect(page.getByRole('switch', { name: 'Turbo en A' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(a).toHaveClass(/turbo/)
  // Manteniendo A, la ROM de prueba alterna entre verde (pulsado) y azul (suelto)
  await pulsar(page, 'A', 50)
  const vistos = new Set<string>()
  for (let i = 0; i < 40 && vistos.size < 2; i++) {
    vistos.add(JSON.stringify(await colorCentral(page)))
    await page.waitForTimeout(25)
  }
  await page.mouse.up()
  expect([...vistos].sort()).toEqual(['[0,0,255]', '[0,251,0]'].sort())
})

test('temporizador de sueño: se elige en el menú y enseña lo que queda', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  const fila = page.getByRole('button', { name: /Temporizador de sueño/ })
  await expect(fila).toContainText('Apagado')
  await fila.click()
  await page.getByRole('radio', { name: '30 minutos' }).click()
  await expect(page.getByRole('button', { name: /Temporizador de sueño/ })).toContainText('Quedan 30 min')
  await page.getByRole('button', { name: /Temporizador de sueño/ }).click()
  await page.getByRole('radio', { name: 'Apagado' }).click()
  await expect(page.getByRole('button', { name: /Temporizador de sueño/ })).toContainText('Apagado')
})

test('al acabar el temporizador de sueño, pausa con todo guardado y «Hora de dormir»', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /Temporizador de sueño/ }).click()
  await page.getByRole('radio', { name: '15 minutos' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  // Diez minutos después, el aviso
  await page.clock.fastForward('10:01')
  await expect(page.getByText('Quedan 5 minutos: busca dónde guardar')).toBeVisible()
  // Y al acabar, la pantalla de dormir
  await page.clock.fastForward('05:01')
  await expect(page.getByTestId('hora-de-dormir')).toBeVisible()
  await page.getByRole('button', { name: 'Seguir 10 minutos más' }).click()
  await expect(page.getByTestId('hora-de-dormir')).toHaveCount(0)
})

test('pausa con guardado si se deja de tocar', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, pausaSinTocar: 3 }))
  })
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.clock.fastForward('03:05')
  await expect(page.getByText(/Llevabas 3 minutos sin tocar nada/)).toBeVisible()
})

test('con el mando se quita la pausa y se responde a «Hora de dormir» (v0.85.0)', async ({ page }) => {
  const { pulsar: boton } = await mandoSimulado(page)
  await page.clock.install()
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, pausaSinTocar: 3 }))
  })
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.clock.fastForward('03:05')
  await expect(page.getByText(/Llevabas 3 minutos sin tocar nada/)).toBeVisible()
  await expect(page.locator('[data-capa-mando]')).toHaveCount(1)
  // Con la máquina cargada, una pulsación corta puede caer entre dos lecturas del mando: se insiste
  const insistir = (b: number, hecho: () => Promise<void>) =>
    expect(async () => {
      await boton(b)
      await hecho()
    }).toPass({ timeout: 10_000 })
  await insistir(1, () => expect(page.locator('[data-capa-mando]')).toHaveCount(0, { timeout: 500 }))
  // «Hora de dormir»: la primera pulsación marca «Seguir 10 minutos más»; A la elige
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /Temporizador de sueño/ }).click()
  await page.getByRole('radio', { name: '15 minutos' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  for (let i = 0; i < 6; i++) {
    await page.clock.fastForward('02:32')
    await boton(12)
  }
  await expect(page.getByTestId('hora-de-dormir')).toBeVisible()
  // La cruceta baja a «Salir del juego» y vuelve
  await insistir(13, () => expect(page.getByRole('button', { name: 'Salir del juego' })).toHaveClass(/foco-mando/, { timeout: 500 }))
  await insistir(12, () => expect(page.getByRole('button', { name: 'Seguir 10 minutos más' })).toHaveClass(/foco-mando/, { timeout: 500 }))
  await insistir(1, () => expect(page.getByTestId('hora-de-dormir')).toHaveCount(0, { timeout: 500 }))
})

test('DS con una mano: pantallas a todo lo ancho y los botones juntos encima de la táctil', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.nds')
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('radiogroup', { name: 'Distribución del mando' }).getByRole('radio', { name: 'Una mano' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByTestId('juego')).toHaveClass(/una-mano/)
  const ancho = page.viewportSize()!.width
  await expect.poll(async () => (await page.getByTestId('pantalla').boundingBox())!.width).toBeGreaterThan(ancho - 4)
})

test('DS: soplar mientras se mantiene y cerrar la tapa desde el menú', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.nds')
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const soplar = page.getByRole('button', { name: /Soplar al micrófono/ })
  const caja = (await soplar.boundingBox())!
  await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2)
  await page.mouse.down()
  await expect(soplar).toHaveClass(/activa/)
  await page.mouse.up()
  await expect(soplar).not.toHaveClass(/activa/)
  // La tapa, desde el menú: se ve cerrada hasta que se toca
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('switch', { name: 'Cerrar la tapa' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByTestId('tapa-cerrada')).toBeVisible()
  await page.getByTestId('tapa-cerrada').click()
  await expect(page.getByTestId('tapa-cerrada')).toHaveCount(0)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await expect(page.getByRole('switch', { name: 'Cerrar la tapa' })).toHaveAttribute('aria-checked', 'false')
})

test('mover y cambiar de tamaño los botones: por juego, se recuerda y se restablece', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const a = page.getByTestId('mando').getByRole('button', { name: 'A', exact: true })
  const original = (await a.boundingBox())!

  const abrirEditor = async () => {
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
    await page.getByRole('button', { name: 'Mover y cambiar de tamaño los botones' }).click()
    await expect(page.getByTestId('editor-mando')).toBeVisible()
  }
  await abrirEditor()
  // Arrastrar los botones de acción hacia arriba y a la izquierda, y agrandarlos
  await page.mouse.move(original.x + original.width / 2, original.y + original.height / 2)
  await page.mouse.down()
  await page.mouse.move(original.x - 100, original.y - 150, { steps: 8 })
  await page.mouse.up()
  await expect(page.getByTestId('editor-mando')).toHaveAttribute('data-elegida', 'botones')
  await page.getByRole('button', { name: 'Más grande' }).click()
  await page.getByRole('button', { name: 'Más grande' }).click()
  await expect(page.getByText('120 %')).toBeVisible()
  await page.getByRole('button', { name: 'Listo' }).click()
  await expect(page.getByTestId('editor-mando')).toHaveCount(0)
  const movida = (await a.boundingBox())!
  expect(movida.y).toBeLessThan(original.y - 100)
  expect(movida.width).toBeGreaterThan(original.width * 1.1)
  // A sigue funcionando en su sitio nuevo
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await page.mouse.up()

  // Se recuerda al volver a abrir el juego
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(async () => Math.abs((await a.boundingBox())!.y - movida.y)).toBeLessThan(3)

  // Restablecer los devuelve a su sitio
  await abrirEditor()
  await page.getByRole('button', { name: 'Restablecer' }).click()
  await page.getByRole('button', { name: 'Listo' }).click()
  await expect.poll(async () => Math.abs((await a.boundingBox())!.y - original.y)).toBeLessThan(3)

  // Las herramientas también se mueven (v0.35.0): guardar y cargar, hacia arriba, y siguen funcionando
  const guardar = page.getByRole('button', { name: 'Guardar rápido' })
  const antes = (await guardar.boundingBox())!
  await abrirEditor()
  await page.mouse.move(antes.x + antes.width / 2, antes.y + antes.height / 2)
  await page.mouse.down()
  await page.mouse.move(antes.x + 60, antes.y - 120, { steps: 8 })
  await page.mouse.up()
  await expect(page.getByTestId('editor-mando')).toHaveAttribute('data-elegida', 'guardar')
  await page.getByRole('button', { name: 'Listo' }).click()
  const despues = (await guardar.boundingBox())!
  expect(despues.y).toBeLessThan(antes.y - 80)
  await guardar.click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
})

test('girar la pantalla: con el iPhone en vertical, el juego se coloca en horizontal y responde', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Girar la pantalla' }).getByRole('radio', { name: 'A la derecha' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  const giro = page.locator('.giro')
  await expect(giro).toHaveClass(/girada/)
  await expect(giro).toHaveAttribute('data-giro', '90')
  // En la pantalla del iPhone, la imagen de GBA (3:2, apaisada) se ve de pie: más alta que ancha
  const lienzo = (await page.getByTestId('pantalla').boundingBox())!
  expect(lienzo.height).toBeGreaterThan(lienzo.width * 1.3)
  expect(lienzo.height).toBeGreaterThan(500)
  // Y A responde donde se ve
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await page.mouse.up()
  // Volver a «No»
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Girar la pantalla' }).getByRole('radio', { name: 'No' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(giro).not.toHaveClass(/girada/)
})

test('volumen del juego en el menú, para todos los juegos', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  const deslizador = page.getByRole('slider', { name: 'Volumen del juego' })
  await expect(deslizador).toHaveValue('100')
  await deslizador.fill('40')
  await expect(page.getByText('40 %')).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-ajustes')!).volumen)).toBe(0.4)
})

test('NES: tema Ocho bits, A y B, la pantalla responde y la partida se guarda', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.nes')
  await expect(page.getByRole('heading', { name: 'NES' })).toBeVisible()
  await page.getByRole('button', { name: /prueba, NES/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'ochobits')
  const mando = page.getByTestId('mando')
  for (const n of ['A', 'B', 'Start', 'Select']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByRole('button', { name: 'L', exact: true })).toHaveCount(0)
  // Azul al arrancar; con A, verde y la marca en la memoria de partida
  await expect.poll(() => colorCentral(page)).toEqual([32, 56, 239])
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 170, 0])
  await page.mouse.up()
  await page.waitForTimeout(1500)
  // Al volver a abrir el juego desde el principio, la ROM encuentra la marca: rojo
  await page.reload()
  await entrar(page, 'NES')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([219, 40, 0])
})

test('Mega Drive: A, B y C en fila, sin Select, la pantalla responde y la partida se guarda', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.md')
  await expect(page.getByRole('heading', { name: 'Mega Drive' })).toBeVisible()
  await page.getByRole('button', { name: /prueba, Mega Drive/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'negra')
  const mando = page.getByTestId('mando')
  const caja = async (n: string) => (await mando.getByRole('button', { name: n, exact: true }).boundingBox())!
  const [a, b, c] = [await caja('A'), await caja('B'), await caja('C')]
  expect(a.x).toBeLessThan(b.x)
  expect(b.x).toBeLessThan(c.x)
  expect(c.y).toBeLessThan(a.y)
  await expect(mando.getByRole('button', { name: 'Select', exact: true })).toHaveCount(0)
  await expect(mando.getByRole('button', { name: 'Start', exact: true })).toBeVisible()
  // Azul al arrancar; con A (la de Mega Drive), verde y la marca en la memoria de partida
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 239])
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 239, 0])
  await page.mouse.up()
  await page.waitForTimeout(1500)
  await page.reload()
  await entrar(page, 'Mega Drive')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => colorCentral(page)).toEqual([239, 0, 0])
})

test('Mega Drive: mando de seis botones opcional, con X, Y y Z encima de A, B y C, y Mode (v0.52.2)', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.md')
  await page.getByRole('button', { name: /prueba, Mega Drive/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const mando = page.getByTestId('mando')
  await expect(mando.getByRole('button', { name: 'Z', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: 'Mando de seis botones' }).click()
  await expect(page.getByRole('switch', { name: 'Mando de seis botones' })).toHaveAttribute('aria-checked', 'true')
  // El turbo ofrece también X, Y y Z
  await expect(page.getByRole('switch', { name: 'Turbo en Z' })).toBeVisible()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()

  const caja = async (n: string) => (await mando.getByRole('button', { name: n, exact: true }).boundingBox())!
  const [a, b, c, x, y, z] = [await caja('A'), await caja('B'), await caja('C'), await caja('X'), await caja('Y'), await caja('Z')]
  // Dos filas, las dos subiendo hacia la derecha: X, Y y Z encima de A, B y C, sin pisarse
  expect(x.x).toBeLessThan(y.x)
  expect(y.x).toBeLessThan(z.x)
  expect(x.y + x.height).toBeLessThanOrEqual(a.y + 1)
  expect(y.y + y.height).toBeLessThanOrEqual(b.y + 1)
  expect(z.y + z.height).toBeLessThanOrEqual(c.y + 1)
  await expect(mando.getByRole('button', { name: 'Mode', exact: true })).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? ''))
    .toMatch(/Mando de seis botones.{0,40}activo.{0,6}true/)

  // Con el mando de seis botones, el juego sigue leyendo A, B y C como siempre
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 239])
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).toEqual([0, 239, 0])
  await page.mouse.up()

  // Al volver a abrir el juego, sale con el mando de seis botones
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(mando.getByRole('button', { name: 'Z', exact: true })).toBeVisible()
})

for (const [fichero, nombre, pausa] of [
  ['prueba.sms', 'Master System', 'Pausa'],
  ['prueba.gg', 'Game Gear', 'Start'],
] as const) {
  test(`${nombre}: botones 1 y 2, la pantalla responde y la partida se guarda`, async ({ page }) => {
    await page.goto('/')
    await anadir(page, fichero)
    await expect(page.getByRole('heading', { name: 'Master System y Game Gear' })).toBeVisible()
    await page.getByRole('button', { name: new RegExp(`prueba, ${nombre}`) }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    const mando = page.getByTestId('mando')
    for (const n of ['1', '2', pausa]) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
    await expect(mando.getByRole('button', { name: 'Select', exact: true })).toHaveCount(0)
    await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
    await pulsar(page, '1')
    await expect.poll(() => colorCentral(page)).toEqual([0, 255, 0])
    await page.mouse.up()
    await page.waitForTimeout(1500)
    await page.reload()
    await entrar(page, 'Master System y Game Gear')
    await page.getByRole('button', { name: /Opciones de/ }).click()
    await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden()
    await expect.poll(() => colorCentral(page)).toEqual([255, 0, 0])
  })
}

/** Desliza desde el borde izquierdo con toques de verdad; `soltar` en false deja el dedo a mitad. */
async function deslizarDesdeBorde(page: Page, hasta: number, soltar = true) {
  const cdp = await page.context().newCDPSession(page)
  const toque = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 420 }] })
  await toque('touchStart', 5)
  for (let x = 20; x <= hasta; x += 20) await toque('touchMove', x)
  if (soltar) await toque('touchEnd', hasta)
  // Soltar parado (más de 80 ms después del último movimiento): no cuenta como lanzamiento
  return async () => {
    await page.waitForTimeout(150)
    await toque('touchEnd', hasta)
  }
}

test('volver deslizando: debajo se ve la pantalla anterior y al volver está al día (v0.26.1)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Los toques de varios puntos se simulan con CDP, que solo tiene Chromium')
  await page.goto('/')
  await entrar(page, 'NES')
  await selector(page).setInputFiles(rom('prueba.nes'))
  await expect(page.getByText(/Juego añadido/)).toBeVisible()

  // A mitad del gesto, el inicio se ve debajo y se mueve con el dedo (siempre pintado, v0.37.1)
  const fondo = page.locator('.capa.fondo')
  await expect.poll(() => fondo.evaluate((e) => getComputedStyle(e).visibility)).toBe('visible')
  const soltar = await deslizarDesdeBorde(page, 100, false)
  await expect.poll(() => fondo.evaluate((e) => e.style.transform)).toContain('translate3d')
  await soltar()
  // Sin soltar del todo, vuelve a la biblioteca y el inicio queda debajo, en su sitio y sin estilos sueltos
  await expect(page.getByRole('heading', { name: 'NES', exact: true })).toBeVisible()
  await expect.poll(() => fondo.evaluate((e) => e.style.transform + e.style.filter)).toBe('')

  // Pasado un tercio, vuelve al inicio sin pantallazo y con el recuento al día. Fotograma a fotograma
  // (v0.37.2): una vez que el inicio llega a su sitio, no vuelve atrás ni asoma la biblioteca encima
  // (antes, al soltar se quitaban los estilos del gesto un fotograma antes de que React cambiara de
  // pantalla, y la biblioteca reaparecía entera durante un fotograma)
  await page.evaluate(() => {
    const w = window as unknown as { fotogramas: { x: number; encima: string }[] }
    w.fotogramas = []
    const fin = performance.now() + 1500
    const medir = () => {
      const inicio = document.querySelector('[data-testid="consolas"]')?.closest('.capa') as HTMLElement | null
      const encima = document.elementFromPoint(200, 400)?.closest('.capa')
      w.fotogramas.push({ x: inicio ? Math.round(inicio.getBoundingClientRect().left) : -1, encima: encima === inicio ? 'inicio' : 'otra' })
      if (performance.now() < fin) requestAnimationFrame(medir)
    }
    requestAnimationFrame(medir)
  })
  await deslizarDesdeBorde(page, 300)
  await page.waitForTimeout(1600)
  const fotogramas = await page.evaluate(() => (window as unknown as { fotogramas: { x: number; encima: string }[] }).fotogramas)
  const llega = fotogramas.findIndex((f) => f.x === 0 && f.encima === 'inicio')
  expect(llega).toBeGreaterThanOrEqual(0)
  expect(fotogramas.slice(llega).filter((f) => f.x !== 0 || f.encima !== 'inicio')).toEqual([])
  await expect(page.getByTestId('consolas').getByRole('button', { name: 'NES, 1 juego', exact: true })).toBeVisible()
  await expect(page.locator('.capa')).toHaveCount(1)
  await expect.poll(() => page.locator('.capa').evaluate((e) => e.style.transform + e.style.visibility)).toBe('')

  // En Ajustes, deslizar en un apartado deja ver la lista y vuelve a ella
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Sonido/ }).click()
  await expect(page.getByRole('heading', { name: 'Sonido' })).toBeVisible()
  await deslizarDesdeBorde(page, 300)
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Mando/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Sonido' })).toHaveCount(0)
})

test('apertura: el núcleo se prepara al abrir la app y el registro anota lo que tarda cada paso (v0.28.0)', async ({ page }) => {
  const registro = () => page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(async () => (await registro()).find((e) => e.m === 'Juego abierto')?.x ?? '').toMatch(/"nucleoPreparado":(true|false)/)
  const datos = JSON.parse((await registro()).find((e) => e.m === 'Juego abierto')!.x!)
  for (const k of ['leer', 'nucleo', 'juego', 'estado', 'total']) expect(datos.ms[k]).toBeGreaterThanOrEqual(0)

  // Al volver a abrir la app, se prepara el núcleo de GBA (último juego y consola más jugada)
  await page.reload()
  // Solo lo de después de volver a abrir: también se prepara al añadir el primer juego
  const preparado = async () => {
    const r = await registro()
    return r.slice(r.map((e) => e.m).lastIndexOf('Juego abierto')).some((e) => e.m === 'Núcleo preparado' && /mgba/.test(e.x ?? ''))
  }
  await expect.poll(preparado, { timeout: 10_000 }).toBe(true)
  await page.getByRole('button', { name: /Seguir jugando a prueba/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(async () => (await registro()).filter((e) => e.m === 'Juego abierto').at(-1)?.x ?? '').toMatch(/"nucleoPreparado":true/)
})

for (const [juego, consola] of [['prueba.gba', 'Game Boy Advance'], ['prueba-psx.cue', 'PlayStation']] as const) test(`imagen quieta en ${consola}: no se vuelve a pintar ni a mandar, y al pulsar un botón cambia al momento (v0.206.0)`, async ({ page, browserName }) => {
  const psx = juego.endsWith('.cue')
  test.skip(psx && browserName === 'webkit', SIN_OPFS)
  test.setTimeout(60_000)
  // PlayStation, con el dibujo en alta resolución: ahí la imagen sale de la tarjeta gráfica
  if (psx) await page.addInitScript(() => localStorage.getItem('puchiemulator-ajustes') ?? localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, ultimaCopia: Date.now(), dibujoPsx: 'grafica', escalaPsx: '2' })))
  await page.goto('/')
  await selector(page).setInputFiles(psx ? [rom('prueba-psx.cue'), rom('prueba-psx.bin')] : rom(juego))
  await entrar(page, consola)
  await page.getByRole('button', { name: new RegExp(`^prueba.*${consola}`) }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 20_000 })
  const medidas = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => JSON.parse(e.x ?? '{}')))
  // La primera medida, a los 10 s: el juego a su velocidad, y solo salen las dos por segundo de seguridad
  await expect.poll(async () => (await medidas()).length, { timeout: 25_000 }).toBeGreaterThan(0)
  const r = (await medidas())[0]
  expect(r.juegoSeg).toBeGreaterThan(50)
  expect(r.repetidasSeg).toBeGreaterThan(30)
  expect(r.imagenesSeg).toBeLessThan(20)
  // Lo que cambia se ve al momento, una y otra vez, y al soltar vuelve al color de antes. En el disco de PlayStation, la
  // Equis deja el verde puesto: después de ella, solo botones de otro color
  for (const b of psx ? ['Equis', 'Triángulo', 'R2', 'Triángulo', 'R2'] : ['A', 'A', 'A']) {
    const antes = await colorCentral(page)
    await pulsar(page, b, 60)
    await expect.poll(() => colorCentral(page), { timeout: 1500 }).not.toEqual(antes)
    await page.mouse.up()
    if (b !== 'Equis') await expect.poll(() => colorCentral(page), { timeout: 1500 }).toEqual(antes)
  }
})

test('ahorrar batería: 30 imágenes por segundo con el juego a su velocidad, por juego (v0.28.0)', async ({ page, browserName }) => {
  const registro = () => page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Ritmo propio al pulso de la pantalla (v0.41.0): GBA, a 59,73, va casi al ritmo de una de 60 Hz
  expect((await registro()).filter((e) => e.m === 'Juego abierto').at(-1)?.x).toContain('"ritmo":"propio-pulso"')
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  // En el menú, debajo de «Seguir jugando», y ya no dentro de Pantalla (v0.124.0)
  await expect(page.locator('.lista').first().locator(':scope > .fila').nth(1)).toContainText('Ahorrar batería')
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await expect(page.getByRole('radiogroup', { name: 'Velocidad' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Ahorrar batería (30 imágenes por segundo)' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('switch', { name: 'Ahorrar batería (30 imágenes por segundo)' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  // El juego responde igual: con A cambia el color de la pantalla
  const antes = await colorCentral(page)
  await pulsar(page, 'A')
  await expect.poll(() => colorCentral(page)).not.toEqual(antes)
  await page.mouse.up()
  await page.waitForTimeout(6000)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect.poll(async () => (await registro()).filter((e) => e.m === 'Rendimiento').at(-1)?.x ?? '').toMatch(/"limite30":true/)
  const r = JSON.parse((await registro()).filter((e) => e.m === 'Rendimiento').at(-1)!.x!)
  // Las que tocan con el ahorro, contando las que ya se veían (v0.206.0)
  expect(r.imagenesSeg + r.repetidasSeg).toBeGreaterThan(24)
  expect(r.imagenesSeg + r.repetidasSeg).toBeLessThan(36)
  expect(r.juegoSeg).toBeGreaterThan(54)
  // Los fotogramas los hace el hilo, casi todos al pulso de la pantalla
  expect(r.ritmo).toBe('propio')
  // En el WebKit sin pantalla de las pruebas, el refresco no es regular y el hilo va con su reloj
  // Margen del 75 % (v0.53.1): con el equipo de pruebas cargado, en paralelo, bajaba a veces al 80 %
  if (browserName !== 'webkit') expect(r.pulsos).toBeGreaterThan(r.tandas * 0.75)
  // Es solo de este juego: el ajuste general sigue apagado
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}').limite30 ?? false)).toBe(false)
})

test('PlayStation 2: «Ahorrar batería» automático, nunca o siempre, y en los juegos de carreras, nunca (v0.134.0)', async ({ page, browserName }) => {
  const nucleo = fileURLToPath(new URL('../../public/nucleos/play.wasm', import.meta.url))
  test.skip(!existsSync(nucleo), 'Sin el núcleo de PlayStation 2')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  const registro = () => page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
  const opcion = (n: string) => page.getByRole('radiogroup', { name: 'Ahorrar batería' }).getByRole('radio', { name: n })
  const abre = async (n: RegExp) => {
    await entrar(page, 'PlayStation 2')
    await page.getByRole('button', { name: n }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  }
  await page.goto('/')
  // Un juego de carreras se reconoce por el nombre: en esos, siempre todas las imágenes si no se elige otra cosa
  await selector(page).setInputFiles({ name: 'Gran Turismo 4 (prueba).iso', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-ps2.iso')) })
  await expect(page.getByText('Juego añadido a PlayStation 2')).toBeVisible({ timeout: 20_000 })
  await abre(/^Gran Turismo 4/)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await expect(opcion('Nunca')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('Siempre todas las imágenes')).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Ahorrar batería (30 imágenes por segundo)' })).toHaveCount(0)
  // Automático: a su velocidad y con todas las imágenes mientras el iPhone no se caliente
  await opcion('Automático').click()
  await expect(opcion('Automático')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('La mitad de imágenes solo si el iPhone se calienta')).toBeVisible()
  // Siempre: la mitad de imágenes, y se queda guardado en este juego
  await opcion('Siempre').click()
  await expect(page.getByText('La mitad de imágenes, para que el iPhone se caliente menos')).toBeVisible()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  // Este disco espera a la pantalla y no se le puede frenar: a los veinte segundos la app dice que así no ahorra (v0.166.0)
  await expect(page.getByText(/trabaja lo mismo\. Prueba «La mitad» en Menú, Pantalla/)).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect.poll(async () => (await registro()).filter((e) => e.m === 'Rendimiento').at(-1)?.x ?? '').toMatch(/"limite30":true/)
  const r = JSON.parse((await registro()).filter((e) => e.m === 'Rendimiento').at(-1)!.x!)
  // Lo que trabajan los hilos en cada segundo, para comparar versiones
  expect(r.trabajoSeg).toBeGreaterThan(0)
  expect(r.trabajoFrio).toBeGreaterThan(0)
  expect(r.trabajoFrio).toBeLessThanOrEqual(r.trabajoSeg)
  expect(r.calor).toBeGreaterThanOrEqual(1)
  const guardado = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}').mandos ?? {}) as { limite30?: boolean }[])
  expect(guardado.some((m) => m.limite30)).toBe(true)
  // El de por defecto, en Ajustes, Pantalla
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await expect(page.getByRole('switch', { name: 'Ahorrar batería sola si el iPhone se calienta' })).toHaveAttribute('aria-checked', 'true')
})

test('buscador del inicio: juegos de todas las consolas y jugar desde el resultado (v0.29.0)', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Buscar juegos' })).toHaveCount(0)
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: 'Consolas' }).click()
  await selector(page).setInputFiles(rom('prueba.sfc'))
  await expect(page.getByText(/Juego añadido/)).toBeVisible()

  // El icono abre el campo con el teclado (enfocado en el mismo toque) y oculta el resto
  await page.getByRole('button', { name: 'Buscar juegos' }).click()
  const campo = page.getByRole('searchbox', { name: 'Buscar en todas las consolas' })
  await expect(campo).toBeFocused()
  await expect(page.getByTestId('consolas')).toHaveCount(0)
  const resultados = page.getByTestId('resultados')
  await campo.fill('PRUÉBA')
  await expect(resultados.getByRole('button')).toHaveCount(2)
  await expect(resultados.getByRole('button', { name: 'prueba, Game Boy Advance: jugar' })).toBeVisible()
  await campo.fill('nada parecido')
  await expect(resultados).toContainText('No hay ningún juego')

  // Cancelar vuelve al inicio de siempre
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByTestId('consolas')).toBeVisible()
  await expect(campo).toHaveCount(0)

  // Al volver, empieza vacío; desde un resultado se juega directamente
  await page.getByRole('button', { name: 'Buscar juegos' }).click()
  await expect(campo).toHaveValue('')
  await campo.fill('prueba')
  await resultados.getByRole('button', { name: 'prueba, Super Nintendo: jugar' }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('juego')).toHaveAttribute('data-sistema', 'snes')
})

test.describe('gestos con animaciones (v0.30.0)', () => {
  test.use({ reducedMotion: 'no-preference' })

  const desplazamiento = (page: Page, selector: string) =>
    page.locator(selector).first().evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).m41)

  test('en un apartado de Ajustes, la pantalla sigue al dedo y vuelve a su sitio si no se suelta del todo', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Los toques de varios puntos se simulan con CDP, que solo tiene Chromium')
    await page.goto('/')
    await page.getByRole('button', { name: 'Ajustes' }).click()
    await page.waitForTimeout(700)
    await page.getByRole('button', { name: /^Sonido/ }).click()
    await page.waitForTimeout(700)
    const cdp = await page.context().newCDPSession(page)
    const toque = (type: 'touchStart' | 'touchMove' | 'touchEnd', puntos: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: puntos })
    await toque('touchStart', [{ x: 5, y: 420 }])
    for (let x = 20; x <= 120; x += 20) await toque('touchMove', [{ x, y: 420 }])
    // Antes, la animación de entrada mandaba sobre la posición y el apartado no se movía
    await expect.poll(() => desplazamiento(page, '.apartado-entra')).toBeGreaterThan(80)
    await page.waitForTimeout(150)
    await toque('touchEnd', [])
    await page.waitForTimeout(700)
    await expect(page.getByRole('heading', { name: 'Sonido' })).toBeVisible()
    expect(await desplazamiento(page, '.apartado-entra')).toBe(0)
  })

  test('un segundo dedo a mitad del gesto lo cancela y no deja nada movido', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Los toques de varios puntos se simulan con CDP, que solo tiene Chromium')
    await page.goto('/')
    await entrar(page, 'NES')
    await page.waitForTimeout(700)
    const cdp = await page.context().newCDPSession(page)
    const toque = (type: 'touchStart' | 'touchMove' | 'touchEnd', puntos: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: puntos })
    await toque('touchStart', [{ x: 5, y: 420 }])
    for (let x = 20; x <= 110; x += 20) await toque('touchMove', [{ x, y: 420 }])
    await toque('touchStart', [{ x: 110, y: 420 }, { x: 250, y: 300 }])
    await toque('touchEnd', [])
    await page.waitForTimeout(700)
    // La biblioteca, en su sitio y sin estilos sueltos; el inicio de debajo, también
    await expect(page.getByRole('heading', { name: 'NES', exact: true })).toBeVisible()
    expect(await page.locator('.capa:not(.fondo)').evaluate((e) => e.style.transform + e.style.boxShadow)).toBe('')
    expect(await page.locator('.capa.fondo').evaluate((e) => e.style.transform + e.style.filter)).toBe('')
    // Al volver con el botón, el inicio no queda torcido
    await page.getByRole('button', { name: 'Consolas' }).click()
    await page.waitForTimeout(700)
    expect(await page.locator('.capa').evaluate((e) => e.style.transform)).toBe('')
    expect(await desplazamiento(page, '.capa')).toBe(0)
  })
})

test('motor en un hilo aparte con la tarjeta gráfica, y en el principal si se desactiva (v0.31.0)', async ({ page }) => {
  const abierto = async () => {
    const r = await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
    return JSON.parse(r.filter((e) => e.m === 'Juego abierto').at(-1)?.x ?? '{}')
  }
  await page.goto('/')
  await anadir(page, 'prueba.nds')
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Elige el pintor midiendo los dos; el registro lo dice
  await expect.poll(abierto).toMatchObject({ hilo: true })
  const datos = await abierto()
  expect(['webgl', '2d']).toContain(datos.pintor)
  // Sin WebGL 2 en el hilo (el WebKit de Linux de las pruebas), no hay nada que medir: va en 2D
  if (datos.pintorMs) {
    expect(datos.pintorMs.webgl).toBeGreaterThan(0)
    expect(datos.pintor).toBe(datos.pintorMs.webgl <= datos.pintorMs['2d'] ? 'webgl' : '2d')
  } else expect(datos.pintor).toBe('2d')
  // La imagen llega del hilo: el lienzo enseña las dos pantallas
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([256, 384])
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()

  // Con el ajuste apagado, como hasta la v0.30.0: en el hilo principal, y el juego se ve igual
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, emulacionEnHilo: false }))
  })
  await page.reload()
  await entrar(page, 'Nintendo DS')
  await page.getByRole('button', { name: /prueba, Nintendo DS/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(abierto).toMatchObject({ hilo: false, motivo: 'Desactivado en Ajustes' })
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([256, 384])
})

test('la tarjeta gráfica pinta las disposiciones de DS igual que el 2D, píxel a píxel (v0.31.0)', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/')
  await anadir(page, 'prueba.nds')
  const imagen = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return `${c.width}x${c.height}:${t.toDataURL()}`
    })
  for (const pantallasDS of ['apiladas', 'lado', 'libro-derecha', 'libro-izquierda', 'grande']) {
    const vistas: Record<string, string> = {}
    for (const pintor of ['2d', 'webgl']) {
      await page.evaluate(
        ([d, p]) => {
          const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
          localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, pantallasDS: d }))
          localStorage.setItem('puchiemulator-pintor', p)
        },
        [pantallasDS, pintor],
      )
      await page.reload()
      await entrar(page, 'Nintendo DS')
      await page.getByRole('button', { name: /Opciones de/ }).click()
      await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
      await expect(page.getByText('Cargando…')).toBeHidden()
      // El juego de prueba pinta las dos pantallas en los primeros fotogramas: se espera a que la
      // imagen no cambie y se pausa en el menú, para comparar la misma imagen
      let antes = ''
      await expect.poll(async () => {
        const ahora = await imagen()
        const quieta = ahora === antes
        antes = ahora
        return quieta
      }, { intervals: [400] }).toBe(true)
      await page.getByRole('button', { name: 'Menú', exact: true }).click()
      await page.waitForTimeout(300)
      vistas[pintor] = await imagen()
      await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
      await page.getByRole('button', { name: 'Consolas' }).click()
    }
    expect(vistas.webgl, pantallasDS).toBe(vistas['2d'])
  }
})

/** Color que domina en el centro de la pantalla (Nintendo 64 lo dibuja con WebGL y no da valores exactos). */
async function tono(page: Page, donde?: [number, number]): Promise<string> {
  const [r, g, b] = await (donde ? colorEn(page, ...donde) : colorCentral(page))
  const alto = (v: number) => v > 180
  const bajo = (v: number) => v < 70
  if (alto(r) && alto(g) && alto(b)) return 'blanco'
  if (bajo(r) && bajo(g) && bajo(b)) return 'negro'
  if (alto(r) && alto(g) && bajo(b)) return 'amarillo'
  if (bajo(r) && alto(g) && alto(b)) return 'cian'
  if (alto(r) && bajo(g) && alto(b)) return 'magenta'
  if (alto(r) && bajo(g) && bajo(b)) return 'rojo'
  if (bajo(r) && alto(g) && bajo(b)) return 'verde'
  if (bajo(r) && bajo(g) && alto(b)) return 'azul'
  return `otro (${r}, ${g}, ${b})`
}

/** Dibujo rápido de N64, que desde la v0.51.6 no es el de por defecto */
async function n64Rapido(page: Page) {
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, dibujoN64: 'rapido', migradoDibujo: true }))
  })
}

/** La ROM de prueba de N64 dibuja casi todo con el procesador, que solo se ve con todos los efectos (v0.51.1) */
async function n64Completo(page: Page) {
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, dibujoN64: 'completo' }))
  })
}

test('Nintendo 64 (en pruebas): palanca, A, botones C, Z, estados y partida guardada (v0.32.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  await n64Completo(page)
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await expect(page.getByRole('heading', { name: 'Nintendo 64' })).toBeVisible()
  await page.getByRole('button', { name: /PUCHIPRUEBA|prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'carbon')
  // El hilo marca el ritmo de los fotogramas (v0.33.0)
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"ritmo":"propio"')
  const mando = page.getByTestId('mando')
  for (const n of ['A', 'B', 'Z', 'L', 'R', 'Start', 'C arriba', 'C abajo', 'C izquierda', 'C derecha']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByRole('button', { name: 'Select', exact: true })).toHaveCount(0)
  await expect(mando.getByLabel('Cruceta')).toHaveCount(0)
  // Sin rebobinado: cada estado pesa 16 MB
  await expect(page.getByRole('button', { name: /Rebobinar/ })).toHaveCount(0)

  // Azul al arrancar; con A, verde y la marca en la EEPROM
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  await pulsar(page, 'A')
  await expect.poll(() => tono(page)).toBe('verde')
  await page.mouse.up()
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })

  // La palanca a la derecha: amarillo; al soltarla vuelve al centro. Es flotante (v0.33.0): el pulgar
  // se apoya fuera de su dibujo (más abajo y a la izquierda), ese punto hace de centro y el aro va allí
  const palanca = (await page.getByTestId('palanca').boundingBox())!
  const [x0, y0] = [palanca.x + palanca.width * 0.2, palanca.y + palanca.height * 1.1]
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  await expect(page.getByTestId('palanca').locator('.aro')).toHaveAttribute('style', /translate/)
  await page.mouse.move(x0 + palanca.width / 2, y0 + 4, { steps: 5 })
  await expect.poll(() => tono(page)).toBe('amarillo')
  await expect(page.getByTestId('palanca').locator('.pomo')).toHaveClass(/pulsado/)
  // Un segundo dedo en la zona de la palanca no se la quita al primero, y al levantarlo sigue (v0.36.0)
  await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y)!
    const datos = { pointerId: 9, clientX: x, clientY: y, bubbles: true, cancelable: true }
    el.dispatchEvent(new PointerEvent('pointerdown', datos))
    el.dispatchEvent(new PointerEvent('pointerup', datos))
  }, [x0 - 10, y0] as [number, number])
  await page.waitForTimeout(200)
  await expect(page.getByTestId('palanca').locator('.pomo')).toHaveClass(/pulsado/)
  await expect.poll(() => tono(page)).toBe('amarillo')
  await page.mouse.up()
  await expect(page.getByTestId('palanca').locator('.pomo')).not.toHaveClass(/pulsado/)
  await expect(page.getByTestId('palanca').locator('.aro')).not.toHaveAttribute('style', /translate\(/)

  // Un botón C: magenta
  await pulsar(page, 'C derecha')
  await expect.poll(() => tono(page)).toBe('magenta')
  await page.mouse.up()
  // Que el «soltar» llegue al núcleo antes de cargar: si no, la ROM vería C aún pulsado al volver
  await page.waitForTimeout(500)

  // Cargar el estado guardado vuelve al verde
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')
  await page.waitForTimeout(1500)

  // Con B, la ROM dibuja con el RDP (por GLideN64 y la tarjeta gráfica, v0.34.0): un rectángulo rojo y
  // encima un triángulo cian, en el centro
  await pulsar(page, 'B')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('cian')
  await page.mouse.up()

  // Al volver a abrir el juego desde el principio, la ROM encuentra la marca en la EEPROM: rojo
  await page.reload()
  await entrar(page, 'Nintendo 64')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('rojo')
})

test('Nintendo 64: resolución normal (320 x 240) por juego, y el RDP dibuja igual (v0.34.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), resolucionN64: 'normal', dibujoN64: 'completo' })))
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)).toBe('320x240')
  await pulsar(page, 'B')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('cian')
  await page.mouse.up()
})

test('Nintendo 64: una escena en 3D con el dibujo en lotes: texturas, mezclas, rectángulos y un dibujo usado como textura (v0.118.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  await page.goto('/')
  await anadir(page, 'prueba-escena.z64')
  await page.getByRole('button', { name: /prueba-escena, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  // Colores de lo que no se mueve, en una imagen de 640 x 480
  const cerca = async (x: number, y: number, color: number[], margen = 30) => {
    const v = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return [...g.getImageData(Math.floor((c.width * x) / 640), Math.floor((c.height * y) / 480), 1, 1).data.slice(0, 3)]
    }, [x, y])
    return v.every((n, i) => Math.abs(n - color[i]) <= margen)
  }
  // El tablero en modo copia (blanco y azul), el fondo y las barras translúcidas de abajo a la izquierda
  const imagen = async () => [await cerca(500, 380, [251, 251, 242]), await cerca(550, 420, [102, 122, 205]), await cerca(320, 20, [84, 99, 151]), await cerca(360, 453, [213, 160, 155]), await cerca(60, 403, [111, 198, 187])]
  await expect.poll(imagen, { timeout: 30_000 }).toEqual([true, true, true, true, true])
  // Después de cargar un estado también: las texturas se vuelven a crear
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await expect.poll(imagen, { timeout: 30_000 }).toEqual([true, true, true, true, true])
  // Unos 90 dibujos por imagen, en pocas órdenes y subidas: antes, más de 1.000 llamadas y 88 subidas
  const medida = async () => {
    const x = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').pop() ?? '')
    const de = (k: string) => Number(new RegExp(`"${k}":([\\d.]+)`).exec(x)?.[1] ?? NaN)
    return { dibujos: de('glDibujos'), fundidos: de('glFundidos'), ordenes: de('glOrdenes'), subidas: de('glSubidas') }
  }
  await expect.poll(async () => (await medida()).dibujos, { timeout: 60_000 }).toBeGreaterThan(20)
  const m = await medida()
  expect(m.fundidos).toBeGreaterThan(m.dibujos * 0.3)
  expect(m.ordenes).toBeLessThan(m.dibujos * 4)
  expect(m.subidas).toBeLessThan(m.dibujos * 0.2)
})

test('Nintendo 64: «Mejorar imagen» suaviza los bordes o escala la imagen a la pantalla, con el juego en marcha (v0.154.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  await anadir(page, 'prueba-escena.z64')
  await page.getByRole('button', { name: /prueba-escena, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const pantalla = page.getByTestId('pantalla')
  const medida = () => pantalla.evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  const puntos = async () => (await medida()).split('x').reduce((a, b) => a * Number(b), 1) / 1e6
  // Lo que no se mueve de la escena, en su sitio y con su color a cualquier medida: el tablero, el fondo y las barras
  const cerca = async (x: number, y: number, color: number[], margen = 30) => {
    const v = await pantalla.evaluate((c: HTMLCanvasElement, [x, y]) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return [...g.getImageData(Math.floor((c.width * x) / 640), Math.floor((c.height * y) / 480), 1, 1).data.slice(0, 3)]
    }, [x, y])
    return v.every((n, i) => Math.abs(n - color[i]) <= margen)
  }
  const imagen = async () => [await cerca(500, 380, [251, 251, 242]), await cerca(550, 420, [102, 122, 205]), await cerca(320, 20, [84, 99, 151]), await cerca(360, 453, [213, 160, 155]), await cerca(60, 403, [111, 198, 187])]
  const bien = [true, true, true, true, true]
  const elegir = async (opcion: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: 'Mejorar imagen' }).getByRole('radio', { name: opcion }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  // Sin mejora, la imagen de la consola a x1,5
  await expect.poll(medida, { timeout: 20_000 }).toBe('480x360')
  await expect.poll(imagen, { timeout: 30_000 }).toEqual(bien)
  // Con FSR, los puntos que ocupa en la pantalla
  await elegir('FSR 900')
  const enPantalla = await pantalla.evaluate((c: HTMLCanvasElement) => `${Math.round(parseFloat(c.style.width) * devicePixelRatio)}x${Math.round(parseFloat(c.style.height) * devicePixelRatio)}`)
  expect(Number(enPantalla.split('x')[0])).toBeGreaterThan(900)
  await expect.poll(medida, { timeout: 20_000 }).toBe(enPantalla)
  await expect.poll(imagen, { timeout: 20_000 }).toEqual(bien)
  await expect(page.getByText('Imagen a x1,5, con FSR')).toBeVisible({ timeout: 15_000 })
  // Guardar y cargar un estado con la mejora puesta: la miniatura, a 640 x 480, y la imagen sigue en su sitio
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const bd = await new Promise<IDBDatabase>((si, no) => {
            const p = indexedDB.open('puchiemulator')
            p.onsuccess = () => si(p.result)
            p.onerror = () => no(p.error)
          })
          const e = await new Promise<{ ranura: string; captura?: ArrayBuffer }[]>((si) => {
            const p = bd.transaction('estados').objectStore('estados').getAll()
            p.onsuccess = () => si(p.result)
          })
          bd.close()
          const c = e.find((x) => x.ranura === 'rapida')?.captura
          if (!c) return ''
          const i = await createImageBitmap(new Blob([c]))
          return `${i.width}x${i.height}`
        }),
      { timeout: 20_000 },
    )
    .toBe('640x480')
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await expect.poll(medida, { timeout: 20_000 }).toBe(enPantalla)
  await expect.poll(imagen, { timeout: 20_000 }).toEqual(bien)
  // En horizontal la imagen es más grande, y se escala a 1,1 millones de puntos como mucho
  const vertical = page.viewportSize()!
  await page.setViewportSize({ width: vertical.height, height: vertical.width })
  await expect.poll(puntos, { timeout: 20_000 }).toBeGreaterThan(1.09)
  expect(await puntos()).toBeLessThan(1.11)
  await expect.poll(imagen, { timeout: 20_000 }).toEqual(bien)
  await page.setViewportSize(vertical)
  await expect.poll(medida, { timeout: 20_000 }).toBe(enPantalla)
  // «FSR 720»: los puntos de 960 x 720
  await elegir('FSR 720')
  await expect.poll(puntos, { timeout: 20_000 }).toBeLessThan(0.7)
  expect(await puntos()).toBeGreaterThan(0.68)
  await expect.poll(imagen, { timeout: 20_000 }).toEqual(bien)
  // Bordes: a la medida de la imagen del juego
  await elegir('Bordes')
  await expect.poll(medida, { timeout: 20_000 }).toBe('480x360')
  await expect.poll(imagen, { timeout: 20_000 }).toEqual(bien)
  // Y quitarla deja la imagen de antes
  await elegir('No')
  await expect.poll(medida, { timeout: 20_000 }).toBe('480x360')
  await expect.poll(imagen, { timeout: 20_000 }).toEqual(bien)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).toContain('Mejorar imagen cambiado')
  expect(registro).toContain('Imagen cambiada en marcha')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('Nintendo 64: un juego a 30 enseña cada imagen una vez, y siempre la que toca (v0.139.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  await page.goto('/')
  await anadir(page, 'prueba-escena-30.z64')
  await page.getByRole('button', { name: /prueba-escena-30, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  // El tablero (blanco) y el fondo: la escena entera, en una imagen de 480 x 360
  const imagen = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      const cerca = (x: number, y: number, color: number[]) => [...g.getImageData(Math.floor((c.width * x) / 640), Math.floor((c.height * y) / 480), 1, 1).data.slice(0, 3)].every((n, i) => Math.abs(n - color[i]) <= 30)
      return cerca(500, 380, [251, 251, 242]) && cerca(320, 20, [84, 99, 151])
    })
  await expect.poll(imagen, { timeout: 30_000 }).toBe(true)
  // La primera imagen tras cargar un estado sale siempre, aunque sea la misma que había
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Cargar rápido' }).click()
    await expect(page.getByText('Guardado rápido cargado').first()).toBeVisible({ timeout: 15_000 })
    await expect.poll(imagen, { timeout: 30_000 }).toBe(true)
  }
  const medida = async (k: string) => {
    const x = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').pop() ?? '')
    return Number(new RegExp(`"${k}":([\\d.]+)`).exec(x)?.[1] ?? NaN)
  }
  // De cada dos pantallas, una no trae imagen nueva
  await expect.poll(() => medida('sinPintar'), { timeout: 60_000 }).toBeGreaterThan(20)
  expect(await medida('imagenesSeg')).toBeLessThan((await medida('juegoSeg')) * 0.65)
})

test.describe('Nintendo 64 en una partida larga', () => {
  // Sin service worker, para poder cambiar el núcleo que se carga
  test.use({ serviceWorkers: 'block' })

  // Cada textura, sombreador o búfer que crea el juego lleva un número nuevo. A partir del 1.024, el núcleo escribía fuera de
  // una tabla, encima de otros datos suyos, y fallaba de formas distintas. Aquí se empieza cerca, como tras un rato de juego
  for (const numero of [980, 1150]) {
    test(`sigue dibujando con más de 1.024 objetos creados, empezando en el ${numero} (v0.119.0)`, async ({ page, browserName }) => {
      test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
      const nucleo = readFileSync(fileURLToPath(new URL('../../public/nucleos/n64.js', import.meta.url)), 'utf8')
      const cambiado = nucleo.replace(/counter:1,/, `counter:${numero},`)
      expect(cambiado).not.toBe(nucleo)
      let servido = 0
      await page.route('**/nucleos/n64.js', (r) => {
        servido++
        return r.fulfill({ contentType: 'text/javascript', body: cambiado })
      })
      await page.goto('/')
      await anadir(page, 'prueba-escena.z64')
      await page.getByRole('button', { name: /prueba-escena, Nintendo 64/ }).first().click()
      await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
      expect(servido).toBeGreaterThan(0)
      const cerca = async (x: number, y: number, color: number[]) => {
        const v = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => {
          const t = document.createElement('canvas')
          t.width = c.width
          t.height = c.height
          const g = t.getContext('2d')!
          g.drawImage(c, 0, 0)
          return [...g.getImageData(Math.floor((c.width * x) / 640), Math.floor((c.height * y) / 480), 1, 1).data.slice(0, 3)]
        }, [x, y])
        return v.every((n, i) => Math.abs(n - color[i]) <= 30)
      }
      const imagen = async () => [await cerca(500, 380, [251, 251, 242]), await cerca(550, 420, [102, 122, 205]), await cerca(320, 20, [84, 99, 151]), await cerca(360, 453, [213, 160, 155]), await cerca(60, 403, [111, 198, 187])]
      await expect.poll(imagen, { timeout: 30_000 }).toEqual([true, true, true, true, true])
      // Cargar un estado crea las texturas otra vez: más números
      await page.getByRole('button', { name: 'Guardar rápido' }).click()
      await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
      await page.getByRole('button', { name: 'Cargar rápido' }).click()
      await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
      await expect.poll(imagen, { timeout: 30_000 }).toEqual([true, true, true, true, true])
      expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
    })
  }
})

test('Nintendo 64: dibujo rápido, sin lo que pinta el procesador, y con todos los efectos en el menú (v0.51.1)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  await n64Rapido(page)
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"dibujo":"rapido"')
  // Lo que la ROM pinta con el procesador no se ve; lo del RDP, sí
  await page.waitForTimeout(1500)
  expect(await tono(page)).toBe('negro')
  await pulsar(page, 'B')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('cian')
  await page.mouse.up()
  // Guardar y cargar un estado: el juego sigue y la imagen del RDP sigue llegando
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText(/Guardado rápido/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(1000)
  expect(await tono(page)).toBe('cian')
  // En el menú del juego, Pantalla: «Con todos los efectos» vuelve a enseñar lo del procesador
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  const grupo = page.getByRole('radiogroup', { name: 'Dibujo de Nintendo 64' })
  await expect(grupo.getByRole('radio', { name: 'Rápido' })).toHaveAttribute('aria-checked', 'true')
  await grupo.getByRole('radio', { name: 'Con todos los efectos' }).click()
  await expect(grupo.getByRole('radio', { name: 'Con todos los efectos' })).toHaveAttribute('aria-checked', 'true')
})

test('Nintendo 64: si el dibujo rápido no da imagen, el juego pasa solo a todos los efectos (v0.51.3)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  await n64Rapido(page)
  test.setTimeout(90_000)
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  // La ROM de prueba pinta con el procesador: con el dibujo rápido no llega ninguna imagen
  await page.waitForTimeout(1000)
  expect(await tono(page)).toBe('negro')
  // A los 3 s de juego, aviso, ese juego con todos los efectos y la imagen del procesador a la vista
  await expect(page.getByText(/no se ve con el dibujo rápido/)).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => tono(page), { timeout: 30_000 }).toBe('azul')
  const registro = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).map((e) => `${e.m} ${e.x ?? ''}`))
  expect(registro.some((l) => l.startsWith('Dibujo rápido sin imagen'))).toBe(true)
  expect(registro.filter((l) => l.startsWith('Juego abierto')).pop()).toContain('"dibujo":"completo"')
  const mandos = await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}').mandos as Record<string, { dibujoN64?: string }>)
  expect(Object.values(mandos).some((m) => m.dibujoN64 === 'completo')).toBe(true)
})

test('Nintendo 64: si se sale en negro antes del cambio, la próxima vez abre con todos los efectos (v0.51.4)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  await n64Rapido(page)
  test.setTimeout(90_000)
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await page.waitForTimeout(2000)
  expect(await tono(page)).toBe('negro')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 30_000 }).toBe('azul')
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  expect(abierto).toContain('"dibujo":"completo"')
})

test('Nintendo 64: con todos los efectos por defecto, también si estaba guardado el rápido de antes (v0.51.6)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  // Ajustes guardados con la v0.51.5: el dibujo rápido de por defecto, sin la marca de la migración
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), dibujoN64: 'rapido' })))
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  expect(abierto).toContain('"dibujo":"completo"')
})

test('La resolución y el dibujo se aplican al cerrar el menú, en el mismo punto (v0.51.2)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const abiertos = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').map((e) => e.x ?? ''))
  // Nintendo 64 a x1, con todos los efectos: la ROM pinta azul con el procesador
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), resolucionN64: '1', dibujoN64: 'completo' })))
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => c.width)).toBe(320)
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  // Con A, la ROM pasa a verde y se queda: es el punto en el que tiene que seguir
  await pulsar(page, 'A')
  await page.mouse.up()
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')
  await page.waitForTimeout(500)
  const cambiar = async (grupo: string, opcion: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: grupo }).getByRole('radio', { name: opcion, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  // x3: se reabre solo, a 960 x 720, y sigue en verde (desde el principio sería azul)
  await cambiar('Resolución de Nintendo 64', 'x3')
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => c.width), { timeout: 30_000 }).toBe(960)
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(async () => (await abiertos()).length).toBe(2)
  expect((await abiertos())[1]).toContain('"reabierto":true')
  expect((await abiertos())[1]).toContain('"resolucion":"960x720"')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')
  // Dibujo rápido: otra vez, sin emular el framebuffer
  await cambiar('Dibujo de Nintendo 64', 'Rápido (en pruebas)')
  await expect.poll(async () => (await abiertos()).length, { timeout: 30_000 }).toBe(3)
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  expect((await abiertos())[2]).toContain('"dibujo":"rapido"')
  // El juego sigue: el RDP dibuja
  await pulsar(page, 'B')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('cian')
  await page.mouse.up()
  // Sin cambios, cerrar el menú no reabre
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await page.waitForTimeout(1500)
  expect(await abiertos()).toHaveLength(3)
})

test('Nintendo 64 a x3 (960 x 720) y PlayStation al doble en 3D, por juego (v0.50.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), resolucionN64: '3', resolucionPsx: '2', dibujoN64: 'completo' })))
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`), { timeout: 15_000 }).toBe('960x720')
  await expect.poll(() => tono(page), { timeout: 30_000 }).toBe('azul')
  // En el menú del juego, Pantalla: los factores, con la medida debajo
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  const grupo = page.getByRole('radiogroup', { name: 'Resolución de Nintendo 64' })
  for (const f of ['x1', 'x1,25', 'x1,5', 'x1,75', 'x2', 'x3']) await expect(grupo.getByRole('radio', { name: f, exact: true })).toBeVisible()
  await expect(grupo.getByRole('radio', { name: 'x3', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('960 x 720')).toBeVisible()
  await grupo.getByRole('radio', { name: 'x1,5', exact: true }).click()
  await expect(page.getByText('480 x 360')).toBeVisible()
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx.chd'))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => c.width), { timeout: 15_000 }).toBeGreaterThanOrEqual(640)
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"resolucion":"x2"')
})

test('Nintendo 64: la lista de sombreadores se guarda por juego y se prepara al abrir (v0.40.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  await n64Completo(page)
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const abierto = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  expect(await abierto()).toContain('"sombreadores":false')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  // Con B, la ROM dibuja con el RDP: GLideN64 prepara sombreadores nuevos
  await pulsar(page, 'B')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('cian')
  await page.mouse.up()
  const guardada = () =>
    page.evaluate(
      () =>
        new Promise<{ nombre: string; texto: string }[]>((resolver) => {
          const r = indexedDB.open('puchiemulator')
          r.onsuccess = () => {
            const tienda = r.result.transaction('roms').objectStore('roms')
            const c = tienda.getAllKeys()
            c.onsuccess = () => {
              const clave = (c.result as string[]).find((k) => String(k).startsWith('sombreadores:'))
              if (!clave) return resolver([])
              const g = tienda.get(clave)
              g.onsuccess = () => resolver((g.result as { nombre: string; datos: ArrayBuffer }[]).map((f) => ({ nombre: f.nombre, texto: new TextDecoder().decode(f.datos) })))
            }
          }
        }),
    )
  // Se guarda cada 10 segundos de juego
  await expect.poll(guardada, { timeout: 25_000 }).toHaveLength(1)
  const [lista] = await guardada()
  expect(lista.nombre).toMatch(/^GLideN64\.[0-9a-f]+\..*\.keys$/)
  // Versión, número de combinadores y uno por línea
  const lineas = lista.texto.trim().split('\n')
  expect(Number(lineas[1])).toBeGreaterThan(1)
  expect(lineas).toHaveLength(Number(lineas[1]) + 2)

  // Al volver a abrirlo, la lista está antes de cargar y el juego dibuja igual
  await page.reload()
  await entrar(page, 'Nintendo 64')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  expect(await abierto()).toContain('"sombreadores":true')
  // Se piden todos sin esperar a cada uno, y la lista no se pierde aunque aún falte alguno (v0.143.0)
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').pop() ?? ''), { timeout: 40_000 }).toMatch(new RegExp(`"sombLista":${Number(lineas[1])},"sombFaltaban":\\d+,"msSombAbrir":\\d+`))
  expect((await guardada())[0].texto.trim().split('\n').length).toBeGreaterThanOrEqual(lineas.length)
  await pulsar(page, 'B')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('cian')
  await page.mouse.up()
})

test('Nintendo 64: el código del juego va traducido, y se puede quitar y poner sin cerrar el juego (v0.143.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  // Las medidas del registro salen a los 10 segundos y después cada 30
  test.setTimeout(150_000)
  await page.goto('/')
  // Programa propio: cuentas, saltos y accesos a memoria al azar (nucleos/n64/banco/azar.py). El de la escena va en la
  // memoria del procesador de geometría, que no se traduce
  await anadir(page, 'prueba-cuentas.z64')
  await page.getByRole('button', { name: /prueba-cuentas, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const registro = () => page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
  const medida = async () => (await registro()).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').pop() ?? ''
  // Cuántas veces por campo se entra en el código traducido
  const entradas = async () => Number(/"trEntradas":(\d+)/.exec(await medida())?.[1] ?? NaN)
  await expect.poll(entradas, { timeout: 40_000 }).toBeGreaterThan(0)
  expect(await medida()).toMatch(/"trRegiones":[1-9]/)
  expect(await medida()).not.toContain('trFallos')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Traducir el código del juego' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(entradas, { timeout: 75_000 }).toBe(0)
  expect(await medida()).toContain('"trRegiones":0')
  // No se ha vuelto a abrir ni ha fallado: es la misma partida
  const r = await registro()
  expect(r.filter((e) => e.m === 'Juego abierto')).toHaveLength(1)
  expect(r.map((e) => e.m)).not.toContain('El emulador ha fallado')
})

test('PlayStation (en pruebas): disco en BIN y CUE, botones, tarjeta de memoria, estados y CHD (v0.37.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  // El CUE con su BIN, elegidos juntos; el disco se copia a los ficheros de la app, no a la memoria
  await selector(page).setInputFiles([rom('prueba-psx.cue'), rom('prueba-psx.bin')])
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await expect(page.getByRole('heading', { name: 'PlayStation' })).toBeVisible()
  // El identificador es el SHA-1 del BIN (el de los datos del disco), calculado por trozos
  const sha1 = createHash('sha1').update(readFileSync(rom('prueba-psx.bin'))).digest('hex')
  const juego = await page.evaluate(
    (id) =>
      new Promise<{ disco?: { ficheros: string[] } } | undefined>((resolver) => {
        const r = indexedDB.open('puchiemulator')
        r.onsuccess = () => {
          const g = r.result.transaction('juegos').objectStore('juegos').get(id)
          g.onsuccess = () => resolver(g.result)
        }
      }),
    sha1,
  )
  expect(juego?.disco?.ficheros).toEqual(['pista1.bin', 'disco.cue'])

  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'plata')
  // Ritmo propio desde el principio, como la N64
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"ritmo":"propio"')
  const mando = page.getByTestId('mando')
  for (const n of ['Triángulo', 'Círculo', 'Equis', 'Cuadrado', 'L1', 'L2', 'R1', 'R2', 'Select', 'Start']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Rebobinar/ })).toHaveCount(0)

  // Azul al arrancar; con la X, verde y la marca en la tarjeta de memoria
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  await pulsar(page, 'Equis')
  await expect.poll(() => tono(page)).toBe('verde')
  await page.mouse.up()
  for (const [boton, color] of [['Triángulo', 'magenta'], ['R2', 'cian']]) {
    await pulsar(page, boton)
    await expect.poll(() => tono(page)).toBe(color)
    await page.mouse.up()
  }
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')

  // La tarjeta de memoria es la partida del juego: al volver a abrirlo desde el principio, rojo
  await page.waitForTimeout(1500)
  await page.reload()
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('rojo')
})

test('PlayStation: mando para juegos de rol como el de la consola, ✕ grande para aceptar y correr con ○ o lo elegido (v0.74.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(90_000)
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba-psx.cue'), rom('prueba-psx.bin')])
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  const mando = page.getByTestId('mando')
  const aceptar = page.getByRole('radiogroup', { name: 'Aceptar con' })
  const correrCon = page.getByRole('radiogroup', { name: 'Correr con' })
  const abrirMando = async () => {
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Mando/ }).click()
  }
  const volver = async () => {
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }

  // Por defecto, ✕ para aceptar y ○ para correr, con los símbolos de la consola en las opciones
  await abrirMando()
  await page.getByRole('switch', { name: 'Mando para juegos de rol' }).click()
  await expect(aceptar.getByRole('radio', { name: '✕' })).toHaveAttribute('aria-checked', 'true')
  await expect(correrCon.getByRole('radio', { name: '○' })).toHaveAttribute('aria-checked', 'true')
  await expect(correrCon.getByRole('radio', { name: '□' })).toBeVisible()
  // Con ○ para aceptar, correr pasa al otro, ✕
  await aceptar.getByRole('radio', { name: '○' }).click()
  await expect(correrCon.getByRole('radio', { name: '✕' })).toHaveAttribute('aria-checked', 'true')
  await volver()

  type Caja = { x: number; y: number; width: number; height: number }
  const caja = async (n: string | RegExp) => (await mando.getByRole('button', { name: n, exact: typeof n === 'string' }).boundingBox()) as Caja
  const centro = (k: Caja) => [k.x + k.width / 2, k.y + k.height / 2]
  // ○ grande, como hasta ahora; «Correr» deja pulsada la ✕ (en el disco de prueba, verde) y la suelta
  expect((await caja('○')).width).toBeGreaterThan((await caja('✕')).width * 1.3)
  const correr = mando.getByRole('button', { name: 'Correr con ✕ fijo' })
  await correr.click()
  await expect(correr).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')
  await correr.click()
  await expect(correr).toHaveAttribute('aria-pressed', 'false')

  // Otra vez ✕ para aceptar: correr vuelve a ○
  await abrirMando()
  await aceptar.getByRole('radio', { name: '✕' }).click()
  await expect(correrCon.getByRole('radio', { name: '○' })).toHaveAttribute('aria-checked', 'true')
  await volver()

  // Como el mando de la consola: △ (menú) arriba, □ a la izquierda, ○ a la derecha y ✕ abajo, la más
  // grande; nada se pisa, en vertical y en horizontal con una mano
  const comprobar = async (donde: string) => {
    const [x, o, c, m, r] = [await caja('✕'), await caja('○'), await caja('□'), await caja('Menú del juego (△)'), await caja('Correr con ○ fijo')]
    const [cx, co, cc, cm] = [centro(x), centro(o), centro(c), centro(m)]
    expect(x.width, donde).toBeGreaterThan(o.width * 1.3)
    expect(cm[1], donde).toBeLessThan(Math.min(co[1], cc[1]))
    expect(cx[1], donde).toBeGreaterThan(Math.max(co[1], cc[1]))
    expect(cc[0], donde).toBeLessThan(cx[0])
    expect(co[0], donde).toBeGreaterThan(cx[0])
    // Los cuatro son redondos: no se pisan si sus centros están a más de la suma de los radios
    const redondos = [x, o, c, m]
    for (let i = 0; i < redondos.length; i++)
      for (let j = i + 1; j < redondos.length; j++) {
        const [a, b] = [centro(redondos[i]), centro(redondos[j])]
        expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${donde} ${i} ${j}`).toBeGreaterThanOrEqual((redondos[i].width + redondos[j].width) / 2 - 1)
      }
    // «Correr» debajo de □, sin tocar a nadie
    for (const k of [x, o, c, m]) expect(r.x + r.width <= k.x + 1 || r.y >= k.y + k.height - 1 || k.x + k.width <= r.x + 1, donde).toBe(true)
    const v = page.viewportSize()!
    for (const k of [x, o, c, m, r]) expect(k.x >= 0 && k.y >= 0 && k.x + k.width <= v.width && k.y + k.height <= v.height, donde).toBe(true)
  }
  await comprobar('vertical')
  // ✕ sigue respondiendo como siempre
  await pulsar(page, '✕')
  await expect.poll(() => tono(page)).toBe('verde')
  await page.mouse.up()

  await page.setViewportSize({ width: 844, height: 390 })
  await abrirMando()
  await page.getByRole('radiogroup', { name: 'Distribución del mando' }).getByRole('radio', { name: 'Una mano' }).click()
  await volver()
  await expect(page.getByTestId('juego')).toHaveClass(/una-mano/)
  await comprobar('horizontal con una mano')
})

test('PlayStation 2: palancas grandes abajo, con la cruceta y los botones encima, sin pisarse, en vertical y en horizontal (v0.64.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const mando = page.getByTestId('mando')
  type Caja = { x: number; y: number; width: number; height: number }
  const caja = async (l: ReturnType<Page['locator']>) => (await l.boundingBox()) as Caja
  const pisan = (a: Caja, b: Caja) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1
  for (const [ancho, alto] of [[390, 844], [844, 390]]) {
    await page.setViewportSize({ width: ancho, height: alto })
    await page.waitForTimeout(500)
    const k = {
      izq: await caja(mando.getByTestId('palanca-izquierda')),
      der: await caja(mando.getByTestId('palanca-derecha')),
      cruceta: await caja(mando.getByLabel('Cruceta')),
      botones: await caja(mando.locator('.botones-accion')),
      select: await caja(mando.getByRole('button', { name: 'Select', exact: true })),
      start: await caja(mando.getByRole('button', { name: 'Start', exact: true })),
    }
    await page.screenshot({ path: test.info().outputPath(`ps2-${ancho}x${alto}.png`) })
    // Las palancas, grandes (antes 58 puntos en horizontal), y la cruceta más pequeña que ellas
    expect(k.izq.width).toBeGreaterThan(100)
    expect(k.der.width).toBeGreaterThan(100)
    expect(k.cruceta.width).toBeLessThan(k.izq.width)
    // Abajo las palancas, encima la cruceta (izquierda) y los botones (derecha)
    expect(k.izq.y).toBeGreaterThanOrEqual(k.cruceta.y + k.cruceta.height - 1)
    expect(k.der.y).toBeGreaterThanOrEqual(k.botones.y + k.botones.height - 1)
    expect(k.izq.x + k.izq.width / 2).toBeLessThan(ancho / 2)
    expect(k.der.x + k.der.width / 2).toBeGreaterThan(ancho / 2)
    // Nada se pisa ni se sale
    const piezas = Object.entries(k)
    for (let i = 0; i < piezas.length; i++) {
      const [n, c] = piezas[i]
      expect(c.x, n).toBeGreaterThanOrEqual(0)
      expect(c.y + c.height, n).toBeLessThanOrEqual(alto)
      for (let j = i + 1; j < piezas.length; j++) expect(pisan(c, piezas[j][1]), `${n} y ${piezas[j][0]}`).toBe(false)
    }
  }
})

test('PlayStation 2: los gatillos del mando como acelerador y freno, según lo que se aprietan, solo en ese juego (v0.131.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(90_000)
  const mando = await mandoSimulado(page, 'Razer Kishi V3 Extended Gamepad')
  // Lo último que se manda al hilo del juego: los botones y los gatillos
  await page.addInitScript(() => {
    const enviar = Worker.prototype.postMessage as (this: Worker, ...a: unknown[]) => void
    Worker.prototype.postMessage = function (this: Worker, ...a: unknown[]) {
      const buscar = (x: unknown, n = 0): void => {
        if (!x || typeof x !== 'object' || n > 4 || ArrayBuffer.isView(x)) return
        if (Array.isArray((x as { gatillos?: unknown }).gatillos)) {
          const { gatillos, mascara } = x as { gatillos: number[]; mascara: number }
          ;(window as unknown as { __mandado: unknown }).__mandado = { gatillos, mascara }
        } else for (const v of Object.values(x)) buscar(v, n + 1)
      }
      buscar(a[0])
      return enviar.apply(this, a)
    } as typeof Worker.prototype.postMessage
  })
  const mandado = () => page.evaluate(() => (window as unknown as { __mandado?: { gatillos: number[]; mascara: number } }).__mandado)
  const R2 = 1 << 13
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Sin elegirlo, el gatillo es R2 y nada más
  await mando.apretar(7, 0.5)
  await expect.poll(mandado).toEqual({ gatillos: [0, 0], mascara: R2 })
  await mando.apretar(7, 0)
  await expect.poll(mandado).toEqual({ gatillos: [0, 0], mascara: 0 })
  // Se activa en Menú, Mando
  await expect(async () => {
    await mando.atajo(9)
    await expect(page.getByRole('button', { name: 'Seguir jugando' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 10_000 })
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: 'Gatillos como acelerador y freno' }).click()
  await page.screenshot({ path: test.info().outputPath('gatillos.png') })
  // «Qué hace cada botón» lo dice: los gatillos no se cambian ahí, y L2 y R2 van en las palancas pulsadas
  await page.getByRole('button', { name: /Qué hace cada botón/ }).click()
  const esquema = page.getByTestId('reparto-mando')
  await expect(esquema.getByLabel('R2, el gatillo: ✕, acelerar')).toBeVisible()
  await expect(esquema.getByLabel('L2, el gatillo: □, frenar')).toBeVisible()
  await expect(esquema.getByRole('button', { name: 'R3, pulsar la palanca derecha: R2' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('gatillos-botones.png') })
  const guardado = await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}').mandos as Record<string, { gatillos?: boolean }>)
  expect(Object.values(guardado).map((m) => m.gatillos)).toEqual([true])
  // Al volver a abrir el juego sigue puesto
  await page.reload()
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await mando.apretar(7, 0.5)
  await expect.poll(mandado).toEqual({ gatillos: [0, 0.5], mascara: 0 })
  await mando.apretar(6, 0.25)
  await expect.poll(mandado).toEqual({ gatillos: [0.25, 0], mascara: 0 })
  // Pulsar la palanca derecha es R2
  await mando.apretar(6, 0)
  await mando.poner(11)
  await expect.poll(mandado).toEqual({ gatillos: [0, 0], mascara: R2 })
  await mando.poner()
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

test('PlayStation 2 en la app (en pruebas): ISO desde el inicio, CHD desde su biblioteca, cruceta y dos palancas, estados (v0.59.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  // La ISO se reconoce por su SYSTEM.CNF («BOOT2») y se copia a los ficheros de la app, sin pasar por la memoria
  await selector(page).setInputFiles(rom('prueba-ps2.iso'))
  await expect(page.getByText('Juego añadido a PlayStation 2')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PlayStation 2')
  await expect(page.getByRole('heading', { name: 'PlayStation 2' })).toBeVisible()
  // El CHD de DVD, desde su biblioteca
  await selector(page).setInputFiles(rom('prueba-ps2.chd'))
  await expect(page.getByText('Juego añadido a PlayStation 2')).toBeVisible({ timeout: 20_000 })

  await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'obsidiana')
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"ritmo":"propio"')
  // DualShock 2: la cruceta y las dos palancas a la vez, y los cuatro botones con sus formas
  const mando = page.getByTestId('mando')
  for (const n of ['Triángulo', 'Círculo', 'Equis', 'Cuadrado', 'L1', 'L2', 'R1', 'R2', 'Select', 'Start']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByLabel('Cruceta')).toBeVisible()
  await expect(mando.getByTestId('palanca-izquierda')).toBeVisible()
  await expect(mando.getByTestId('palanca-derecha')).toBeVisible()
  await expect(page.getByRole('button', { name: /Rebobinar/ })).toHaveCount(0)
  // El programa de prueba pinta un cuadrado verde en el centro (Play! dibuja con WebGL en el hilo del motor)
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // Mover la palanca izquierda con el dedo la mueve en pantalla
  const caja = (await mando.getByTestId('palanca-izquierda').boundingBox())!
  await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2)
  await page.mouse.down()
  await page.mouse.move(caja.x + caja.width, caja.y + caja.height / 2, { steps: 4 })
  await expect(mando.getByTestId('palanca-izquierda').locator('.pomo')).toHaveClass(/pulsado/)
  await page.mouse.up()

  // Estados: Play! los escribe en su sistema de ficheros y la app los guarda como los de los demás
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')

  // Al salir y volver, sigue donde se dejó
  await page.reload()
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // «Rendimiento» lleva lo propio de Play! (v0.59.3): código traducido, gráficos nuevos y qué causa los parones
  const rendimiento = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await expect.poll(rendimiento, { timeout: 25_000 }).toMatch(/"detalle":\{"hilos":\d,"bloques":/)
  expect(await rendimiento()).toMatch(/"paronCodigo":\d+,"paronGraficos":\d+,"paronDisco":\d+,"paronOtros":\d+/)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation: la resolución se aplica al cerrar el menú (v0.51.2)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx.chd'))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => c.width), { timeout: 15_000 }).toBeLessThan(640)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Resolución de PlayStation' }).getByRole('radio', { name: /x2/ }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => c.width), { timeout: 30_000 }).toBeGreaterThanOrEqual(640)
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const ultimo = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  expect(ultimo).toContain('"reabierto":true')
  expect(ultimo).toContain('"resolucion":"x2"')
})

test('PlayStation: el código del juego va traducido, se puede quitar por juego y el registro lo mide (v0.99.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(90_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx.chd'))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const de = (m: string) =>
    page.evaluate((m) => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === m).pop()?.x ?? '{}', m)
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  expect(JSON.parse(await de('Juego abierto')).traductor).toBe(true)
  // A los 10 s, la primera medida: hay código traducido y el juego va por él
  await expect.poll(() => de('Rendimiento'), { timeout: 25_000 }).toContain('"trRegiones":')
  const con = JSON.parse(await de('Rendimiento'))
  expect(con.detalle.trRegiones).toBeGreaterThan(0)
  expect(con.detalle.trEntradas).toBeGreaterThan(0)
  // Los botones se notan igual (la X escribe en la tarjeta de memoria y lo pone verde)
  await pulsar(page, 'Equis')
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('verde')
  await page.mouse.up()
  // Sin el traductor, el mismo juego sigue en el mismo punto con el intérprete
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Traducir el código del juego' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(async () => JSON.parse(await de('Juego abierto')).traductor, { timeout: 30_000 }).toBe(false)
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')
  await pulsar(page, 'Triángulo')
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('magenta')
  await page.mouse.up()
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

test('PlayStation de x1,25 a x1,75: dibuja al doble y el hilo reduce la imagen (v0.51.8)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), resolucionPsx: '1.5' })))
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx.chd'))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  // La escena en 3D del disco de prueba, dibujada a 640 x 480 y reducida a 480 x 360
  const medida = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  await expect.poll(medida, { timeout: 15_000 }).toBe('480x360')
  // Reducida con suavizado, el color sigue entero (el disco pinta toda la pantalla de azul al arrancar)
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  const abierto = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  expect(await abierto()).toContain('"resolucion":"x1,5"')
  // En el menú, los cinco escalones con la medida debajo; x1,75 se aplica al cerrar el menú
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  const grupo = page.getByRole('radiogroup', { name: 'Resolución de PlayStation' })
  for (const f of ['x1', 'x1,25', 'x1,5', 'x1,75', 'x2']) await expect(grupo.getByRole('radio', { name: f, exact: true })).toBeVisible()
  await expect(page.getByText('480 x 360 en 3D (dibujada a x2 y reducida)')).toBeVisible()
  await grupo.getByRole('radio', { name: 'x1,75', exact: true }).click()
  await expect(page.getByText('560 x 420 en 3D (dibujada a x2 y reducida)')).toBeVisible()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(medida, { timeout: 30_000 }).toBe('560x420')
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  expect(await abierto()).toContain('"resolucion":"x1,75"')
  expect(await abierto()).toContain('"reabierto":true')
})

test('PlayStation en alta resolución: si la imagen se queda en negro, se rehace sola y, si no puede, el juego sigue con el dibujo de siempre (v0.107.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, ultimaCopia: Date.now(), dibujoPsx: 'grafica', escalaPsx: '2' })))
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx-dibujo.bin'))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx-dibujo, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const claros = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let n = 0
      for (let i = 0; i < d.length; i += 400) if (Math.max(d[i], d[i + 1], d[i + 2]) > 40) n++
      return n
    })
  const registro = () => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  await expect.poll(claros, { timeout: 15_000 }).toBeGreaterThan(50)
  // En el hilo del motor, que es el que dibuja: la tarjeta gráfica deja de hacer caso un rato
  const enElMotor = async (que: string) => {
    for (const w of page.workers()) if (w.url().includes('motor')) await w.evaluate(que)
  }
  await enElMotor(`(() => {
    const P = WebGL2RenderingContext.prototype
    self.dibujar ??= P.drawArrays
    P.drawArrays = function () {}
  })()`)
  // Mientras no se arregla se ve la imagen normal, sin un solo momento en negro (v0.109.0)
  await expect.poll(async () => (await deRegistro(page, 'PlayStation: se enseña la imagen normal')).length, { timeout: 15_000 }).toBe(1)
  await expect.poll(claros, { timeout: 5000 }).toBeGreaterThan(50)
  await expect.poll(async () => ((await claros()) > 50 ? await registro() : 'la pantalla está en negro'), { timeout: 15_000 }).toMatch(/alta resolución no cuadra.*negra/)
  await enElMotor('WebGL2RenderingContext.prototype.drawArrays = self.dibujar')
  await expect.poll(claros, { timeout: 15_000 }).toBeGreaterThan(50)
  await expect.poll(registro, { timeout: 15_000 }).toContain('PlayStation: la imagen en alta resolución vuelve a verse')
  // La app ha guardado lo que se estaba dibujando, y va con los estados del juego (v0.109.0)
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Enviar los estados de este juego' }).click()
  await expect.poll(async () => (await deRegistro(page, 'Estados del juego preparados')).pop()?.dibujo ?? 0, { timeout: 15_000 }).toBeGreaterThan(10)
  // También a mano
  await page.getByRole('button', { name: /^Capturar fotograma/ }).click()
  await expect(page.getByText(/^Fotograma capturado/)).toBeVisible({ timeout: 15_000 })
  // El iPhone se lleva la tarjeta gráfica y no da otra a la primera: la pantalla sigue con la imagen normal y, en cuanto
  // la hay, el juego sigue sin reabrirse (v0.108.0)
  const medida = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  await enElMotor(`(() => {
    const P = OffscreenCanvas.prototype, dar = P.getContext
    let quedan = 2
    P.getContext = function (tipo, ...a) {
      if (tipo === 'webgl2' && quedan-- > 0) return null
      return dar.call(this, tipo, ...a)
    }
  })()`)
  await perderTarjeta(page)
  await expect.poll(async () => (await deRegistro(page, 'PlayStation: sin otra tarjeta gráfica')).length, { timeout: 15_000 }).toBeGreaterThan(0)
  expect([await medida(), (await claros()) > 50]).toEqual(['640x480', true])
  await expect.poll(async () => (await deRegistro(page, 'PlayStation: la imagen en alta resolución vuelve a verse')).length, { timeout: 15_000 }).toBe(2)
  expect([await medida(), (await claros()) > 50]).toEqual(['640x480', true])
  expect((await deRegistro(page, 'PlayStation: sin otra tarjeta gráfica')).length).toBe(2)
  expect((await deRegistro(page, 'Juego abierto')).length).toBe(1)
  // Y si no vuelve, el juego se reabre donde estaba con el dibujo de siempre
  await enElMotor('WebGL2RenderingContext.prototype.drawArrays = function () {}')
  await expect(page.getByText(/el juego sigue con el dibujo de siempre/)).toBeVisible({ timeout: 30_000 })
  // El dibujo de siempre también puede usar WebGL para llevar la imagen a la pantalla. El hilo se termina al reabrir el juego
  // (v0.108.0): puede hacerlo justo mientras se le pide esto, y el nuevo ya viene bien
  await enElMotor('WebGL2RenderingContext.prototype.drawArrays = self.dibujar').catch(() => {})
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(claros, { timeout: 15_000 }).toBeGreaterThan(50)
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  expect(abierto).toContain('"reabierto":true')
  expect(abierto).not.toContain('grafica')
})

test('PlayStation en alta resolución: lo que manda el juego no se adelanta a una copia ya pedida, y una paleta mala se nota (v0.112.0)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebGL 2 en Linux')
  const { rolldown } = await import('rolldown')
  const { output } = await (await rolldown({ input: fileURLToPath(new URL('../../src/emulador/dibujoPsx.ts', import.meta.url)) })).generate({ format: 'iife', name: 'Dibujo' })
  await page.goto('/')
  await page.addScriptTag({ content: `${output[0].code}\nwindow.Dibujo = Dibujo` })
  const r = await page.evaluate(async () => {
    // Una tarjeta gráfica que hace lo que se sube a una textura antes que los dibujos ya pedidos, como parece hacer la del
    // iPhone: todo a una cola, menos eso, hasta que se le pregunta algo
    type Gl = WebGL2RenderingContext
    const P = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>
    const { getParameter, activeTexture, bindTexture } = WebGL2RenderingContext.prototype
    const cola: (() => void)[] = []
    let unidad = 0
    const puestas = new Map<number, unknown>()
    const espera = /^(activeTexture|bind|useProgram|uniform|viewport|enable$|disable$|scissor|bufferData|draw|blend|stencil|colorMask|clear)/
    for (const n of Object.getOwnPropertyNames(P)) {
      const de = Object.getOwnPropertyDescriptor(P, n)?.value
      if (typeof de !== 'function' || n === 'isContextLost') continue
      const hace = de as (...a: unknown[]) => unknown
      P[n] = function (this: Gl, ...a: unknown[]) {
        if (n === 'texSubImage2D') {
          const ahora = getParameter.call(this, this.ACTIVE_TEXTURE) as number
          activeTexture.call(this, this.TEXTURE7)
          bindTexture.call(this, this.TEXTURE_2D, puestas.get(unidad) as WebGLTexture)
          hace.apply(this, a)
          return void activeTexture.call(this, ahora)
        }
        if (!espera.test(n)) {
          for (const f of cola.splice(0)) f()
          return hace.apply(this, a)
        }
        if (n === 'activeTexture') unidad = a[0] as number
        if (n === 'bindTexture' && a[0] === this.TEXTURE_2D) puestas.set(unidad, a[1])
        if (n === 'bufferData' && ArrayBuffer.isView(a[1])) a[1] = (a[1] as Uint8Array).slice()
        cola.push(() => hace.apply(this, a))
      }
    }

    const { DibujoPsx } = (window as unknown as { Dibujo: { DibujoPsx: new (escala: number) => Record<string, never> } }).Dibujo
    const d = new DibujoPsx(2) as unknown as {
      leer(q: Uint32Array): void
      bajar(x: number, y: number, w: number, h: number): void
      volcar(): { trozos: { vram: Uint8Array } }
      pedirMuestra(): void
      muestra(): Uint8Array | null
      paletaMala: { x: number; y: number } | null
      gl: Gl
      texVram: WebGLTexture
      lienzo: OffscreenCanvas
    }
    let s = 1
    const azar = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 12
    const orden = (tipo: number, q: Uint32Array | number[]) => Uint32Array.from([tipo | (q.length << 8), ...q])
    const memoria = new Uint32Array(8 + 1024 * 256)
    const m = new Uint16Array(memoria.buffer, 32)
    for (let i = 0; i < m.length; i++) m[i] = azar()
    d.leer(orden(4, memoria))
    const ordenes: number[] = []
    const copia = (sx: number, sy: number, dx: number, dy: number, w: number, h: number) => {
      const antes = m.slice()
      for (let y = 0; y < h; y++) m.set(antes.subarray((sy + y) * 1024 + sx, (sy + y) * 1024 + sx + w), (dy + y) * 1024 + dx)
      ordenes.push(...orden(3, [sx | (sy << 16), dx | (dy << 16), w | (h << 16)]))
    }
    const envio = (x: number, y: number, w: number, h: number) => {
      const q = new Uint32Array(4 + (w * h) / 2)
      q[0] = x | (y << 16)
      q[1] = w | (h << 16)
      const u = new Uint16Array(q.buffer, 16).map(() => azar())
      new Uint16Array(q.buffer, 16).set(u)
      for (let k = 0; k < h; k++) m.set(u.subarray(k * w, (k + 1) * w), (y + k) * 1024 + x)
      ordenes.push(...orden(2, q))
    }
    // El fondo pasa por donde luego van una textura y unas paletas; y las paletas, por donde acaba de copiarse
    copia(0, 224, 704, 256, 320, 224)
    copia(704, 256, 0, 224, 320, 224)
    envio(960, 256, 64, 256)
    for (const y of [224, 243, 245]) envio(256, y, 16, 1)
    copia(960, 256, 512, 0, 64, 128)
    d.leer(Uint32Array.from(ordenes))
    d.bajar(0, 0, 1024, 512)
    const sale = new Uint16Array(d.volcar().trozos.vram.slice().buffer)
    let distintos = 0
    for (let i = 0; i < m.length; i++) if (sale[i] !== m[i]) distintos++

    // Un dibujo con la paleta de (256, 224), y la comprobación: primero está bien y después alguien la ha cambiado
    const usa = orden(1, [0xe1000008, 0x65ffffff, 0, ((256 >> 4) | (224 << 6)) << 16, (16 << 16) | 16])
    const mirar = async () => {
      d.leer(usa)
      d.pedirMuestra()
      for (let i = 0; i < 100 && !d.muestra(); i++) await new Promise((r) => setTimeout(r, 20))
      return d.paletaMala && [d.paletaMala.x, d.paletaMala.y]
    }
    const bien = await mirar()
    const { gl } = d
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, d.texVram)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 256, 224, 16, 1, gl.RED_INTEGER, gl.UNSIGNED_SHORT, new Uint16Array(16).fill(0x1234))
    return { distintos, bien, mal: await mirar(), error: gl.getError() }
  })
  expect(r).toEqual({ distintos: 0, bien: null, mal: [256, 224], error: 0 })
})

test('PlayStation en alta resolución: el dibujo con la tarjeta gráfica sale como el de siempre, a x1 y a x3, y tras cargar un estado (v0.103.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx-dibujo.bin'))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx-dibujo, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  // Puntos de la escena (scripts/roms_prueba.py, psx_escena), en la medida de la consola y lejos de los bordes: fondo,
  // textura de 16 colores (marco, aspa, cuadro y hueco), la misma ampliada, la de 256, mezclas a medias, sumando y
  // restando, color por vértice y una figura dibujada fuera de la pantalla y usada como textura
  const PUNTOS = [[5, 5], [18, 40], [30, 30], [50, 24], [48, 48], [100, 80], [130, 50], [160, 40], [60, 24], [40, 110], [40, 150], [150, 125], [150, 160], [30, 180], [70, 190], [100, 215], [250, 120], [250, 165], [160, 222], [180, 180], [260, 195], [286, 224], [270, 60]]
  const colores = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, puntos) => {
      const g = c.getContext('2d')!
      return puntos.map(([x, y]) => [...g.getImageData(Math.floor(((x + 0.5) * c.width) / 320), Math.floor(((y + 0.5) * c.height) / 240), 1, 1).data.slice(0, 3)])
    }, PUNTOS)
  const medida = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  const blanco = async () => (await colores())[1].every((v) => v > 240)
  await expect.poll(blanco, { timeout: 15_000 }).toBe(true)
  const deSiempre = await colores()
  // Que los puntos digan algo: muchos colores distintos
  expect(new Set(deSiempre.map(String)).size).toBeGreaterThan(14)
  const distintos = async () => {
    const ahora = await colores()
    return PUNTOS.filter((_, i) => ahora[i].some((v, j) => Math.abs(v - deSiempre[i][j]) > 12)).map((p, k) => `${p} (${k})`)
  }
  const elegir = async (escala: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: 'Dibujo de PlayStation' }).getByRole('radio', { name: 'En alta resolución' }).click()
    await page.getByRole('radiogroup', { name: 'Resolución de PlayStation' }).getByRole('radio', { name: escala, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  await elegir('x3')
  await expect.poll(medida, { timeout: 30_000 }).toBe('960x720')
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(distintos, { timeout: 15_000 }).toEqual([])
  const de = (m: string) => page.evaluate((m) => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === m).pop()?.x ?? '{}', m)
  expect(JSON.parse(await de('Juego abierto'))).toMatchObject({ resolucion: 'grafica-x3', reabierto: true })
  await expect.poll(() => de('Rendimiento'), { timeout: 25_000 }).toContain('"glEscala":3')
  // Un estado guardado vuelve con la imagen entera
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await expect.poll(distintos, { timeout: 15_000 }).toEqual([])
  await elegir('x1')
  await expect.poll(medida, { timeout: 30_000 }).toBe('320x240')
  await expect.poll(distintos, { timeout: 15_000 }).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

test('PlayStation: el .sbi de LibCrypt va con su disco, también añadido después (v0.51.5)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  // El disco, solo
  await selector(page).setInputFiles({ name: 'Juego Protegido (Spain).chd', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx.chd')) })
  await expect(page.getByText(/añadido/i)).toBeVisible({ timeout: 15_000 })
  // Su .sbi otro día, elegido junto con el disco que ya estaba (v0.51.8: se descartaba sin avisar)
  await page.waitForTimeout(500)
  await selector(page).setInputFiles([
    { name: 'Juego Protegido (Spain).chd', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx.chd')) },
    { name: 'Juego Protegido (Spain).sbi', mimeType: 'application/octet-stream', buffer: Buffer.from('SBI\0', 'latin1') },
  ])
  await expect(page.getByText(/protección del disco añadida a «Juego Protegido.*ya estaba en la biblioteca/i)).toBeVisible({ timeout: 15_000 })
  const disco = await page.evaluate(
    () =>
      new Promise<{ ficheros: string[] } | undefined>((resolver) => {
        const r = indexedDB.open('puchiemulator')
        r.onsuccess = () => {
          const g = r.result.transaction('juegos').objectStore('juegos').getAll()
          g.onsuccess = () => resolver((g.result as { disco?: { ficheros: string[] } }[]).find((j) => j.disco)?.disco)
        }
      }),
  )
  expect(disco?.ficheros).toEqual(['disco.chd', 'disco.sbi'])
  // El juego abre con su .sbi al lado
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /Juego Protegido.*PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => colorCentral(page), { timeout: 15_000 }).not.toEqual([0, 0, 0])
  // Un .sbi sin disco con su nombre no se añade, y se dice por qué
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.waitForTimeout(500)
  await selector(page).setInputFiles({ name: 'Otro Juego (Spain).sbi', mimeType: 'application/octet-stream', buffer: Buffer.from('SBI\0', 'latin1') })
  await expect(page.getByText(/Otro Juego \(Spain\)\.sbi» no se ha podido añadir: no hay ningún disco/)).toBeVisible({ timeout: 15_000 })
})

test('PlayStation: CHD, BIN suelto y CUE sin su BIN (v0.37.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx.cue'))
  await expect(page.getByText(/falta su \.bin/)).toBeVisible()
  // El CHD es el mismo disco, comprimido: es otro juego (otro SHA-1), y arranca igual
  await selector(page).setInputFiles(rom('prueba-psx.chd'))
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  await pulsar(page, 'Equis')
  await expect.poll(() => tono(page)).toBe('verde')
  await page.mouse.up()
  // Un BIN suelto (sin su CUE) también vale si es de una sola pista; si ya está, no se repite
  await page.goto('/')
  await selector(page).setInputFiles({ name: 'Otra copia.bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx.bin')) })
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 15_000 })
  await selector(page).setInputFiles({ name: 'Otra copia.bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx.bin')) })
  await expect(page.getByText(/ya estaba/)).toBeVisible({ timeout: 15_000 })
})

test('PlayStation: BIOS propia opcional en Ajustes, solo de 512 KB (v0.37.0)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^BIOS/ }).click()
  await expect(page.getByTestId('bios')).toContainText('La libre del núcleo')
  await page.getByTestId('selector-bios').setInputFiles({ name: 'otra.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1000) })
  await expect(page.getByText(/ocupa 512 KB/)).toBeVisible()
  // Un fichero inventado del tamaño de una BIOS (en las pruebas no hay BIOS de verdad)
  await page.getByTestId('selector-bios').setInputFiles({ name: 'SCPH1001.BIN', mimeType: 'application/octet-stream', buffer: Buffer.alloc(512 * 1024) })
  await expect(page.getByText(/BIOS añadida/)).toBeVisible()
  await expect(page.getByTestId('bios')).toContainText('SCPH1001.BIN')
  await page.getByRole('button', { name: 'Quitar la BIOS' }).click()
  // La confirmación ignora los toques de sus primeros 450 ms (toques fantasma de iOS)
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByTestId('bios')).toContainText('La libre del núcleo')
})

test('Saturn (en pruebas): disco en BIN y CUE, seis botones, L y R, partida, estados y CHD desde su biblioteca (v0.54.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  // El CUE con su BIN, elegidos desde el inicio: el primer sector dice que es de Saturn
  await selector(page).setInputFiles([rom('prueba-saturn.cue'), rom('prueba-saturn.bin')])
  await expect(page.getByText('Juego añadido a Saturn')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'Saturn')
  await expect(page.getByRole('heading', { name: 'Saturn' })).toBeVisible()
  await page.getByRole('button', { name: /prueba-saturn, Saturn/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'pizarra')
  // Ritmo propio con el reloj del hilo, como la PlayStation, y la BIOS emulada (no hay otra en las pruebas)
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"ritmo":"propio"')
  expect(abierto?.x).toContain('"bios":"emulada"')
  const mando = page.getByTestId('mando')
  for (const n of ['A', 'B', 'C', 'X', 'Y', 'Z', 'L', 'R', 'Start']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByRole('button', { name: /Select|Mode/ })).toHaveCount(0)

  // Azul al arrancar; con A, verde y la marca en la RAM de respaldo; con Z, amarillo; con R, magenta
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('azul')
  await pulsar(page, 'A')
  await expect.poll(() => tono(page)).toBe('verde')
  await page.mouse.up()
  for (const [boton, color] of [['Z', 'amarillo'], ['R', 'magenta']]) {
    await pulsar(page, boton)
    await expect.poll(() => tono(page)).toBe(color)
    await page.mouse.up()
  }
  await expect.poll(() => tono(page)).toBe('azul')
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')

  // La RAM de respaldo es la partida del juego: al volver a abrirlo desde el principio, rojo
  await page.waitForTimeout(1500)
  await page.reload()
  await entrar(page, 'Saturn')
  await page.getByRole('button', { name: /Opciones de/ }).first().click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('rojo')

  // Un CHD no se puede leer sin descomprimirlo: desde la biblioteca de Saturn, va a Saturn
  await page.reload()
  await entrar(page, 'Saturn')
  await selector(page).setInputFiles(rom('prueba-saturn.chd'))
  await expect(page.getByText('Juego añadido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /prueba-saturn, Saturn/ })).toHaveCount(2)
})

test('Mega CD (en pruebas): BIOS por región, disco en CUE con sus BIN, partida, estados y CHD desde su biblioteca (v0.75.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  // La BIOS de prueba propia (sin código de Sega) en la fila de Estados Unidos
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^BIOS/ }).click()
  await expect(page.getByTestId('bios-mcd-U')).toContainText('Añadir')
  const elegir = async (region: string, fichero: { name: string; mimeType: string; buffer: Buffer }) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId(`bios-mcd-${region}`).click()])
    await fc.setFiles(fichero)
  }
  // Un juego de Mega Drive no es la BIOS
  await elegir('U', { name: 'juego.md', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba.md')) })
  await expect(page.getByText('Una BIOS del Mega CD ocupa 128 KB: este fichero no lo es.')).toBeVisible()
  await elegir('U', { name: 'bios_CD_U.bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-mcd-bios.bin')) })
  await expect(page.getByText(/BIOS de Estados Unidos añadida/)).toBeVisible()
  await expect(page.getByTestId('bios-mcd-U')).toContainText('bios_CD_U.bin, 128 KB')
  await expect(page.getByTestId('bios-mcd-E')).toContainText('Añadir')

  // El CUE con la pista de datos y la de música, elegidos desde el inicio: el primer sector dice que es de Mega CD
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba-mcd.cue'), rom('prueba-mcd.bin'), rom('prueba-mcd-musica.bin')])
  await expect(page.getByText('Juego añadido a Mega CD')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'Mega CD')
  await expect(page.getByRole('heading', { name: 'Mega CD' })).toBeVisible()
  await page.getByRole('button', { name: /prueba-mcd, Mega CD/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'antracita')
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"region":"U"')
  expect(abierto?.x).toContain('"bios":1')
  const mando = page.getByTestId('mando')
  for (const n of ['A', 'B', 'C', 'Start']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByRole('button', { name: /Select/ })).toHaveCount(0)

  // Azul al arrancar: el procesador del Mega CD ha leído la tabla del disco (dos pistas). Con A, verde y
  // la marca en la memoria interna, que es la partida
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('azul')
  await pulsar(page, 'A')
  await expect.poll(() => tono(page)).toBe('verde')
  await page.mouse.up()
  await expect.poll(() => tono(page)).toBe('azul')
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')

  // La memoria interna es la partida del juego: al volver a abrirlo desde el principio, rojo
  await page.waitForTimeout(1500)
  await page.reload()
  await entrar(page, 'Mega CD')
  await page.getByRole('button', { name: /Opciones de/ }).first().click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('rojo')

  // Un disco europeo sin la BIOS de Europa no se abre, y se dice por qué
  await page.reload()
  await entrar(page, 'Mega CD')
  await selector(page).setInputFiles([rom('prueba-mcd-eur.cue'), rom('prueba-mcd-eur.bin'), rom('prueba-mcd-musica.bin')])
  await expect(page.getByText('Juego añadido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: /prueba-mcd-eur, Mega CD/ }).first().click()
  await expect(page.getByText(/Este disco es de Europa y necesita la BIOS del Mega CD de esa región/)).toBeVisible({ timeout: 15_000 })

  // Un CHD no se puede leer sin descomprimirlo: desde la biblioteca del Mega CD, va al Mega CD
  await page.goto('/')
  await entrar(page, 'Mega CD')
  await selector(page).setInputFiles(rom('prueba-mcd.chd'))
  await expect(page.getByText('Juego añadido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /prueba-mcd, Mega CD/ })).toHaveCount(2)
})

test('Saturn: los juegos europeos van a 50 Hz por dentro, con 882 muestras de sonido por imagen, también tras cargar un estado (v0.54.1)', async ({ page }) => {
  await page.goto('/')
  const medir = (nombre: string) =>
    page.evaluate(
      async ({ nombre, bin, cue }) => {
        type M = Record<string, (...a: number[]) => number> & { HEAPU8: Uint8Array; stringToNewUTF8(s: string): number; FS: { mkdirTree(r: string): void; writeFile(r: string, d: Uint8Array | string): void } }
        const { default: crear } = await import(/* @vite-ignore */ '/nucleos/yabause.js')
        const m = (await crear({ locateFile: (r: string) => `/nucleos/${r}`, print: () => undefined, printErr: () => undefined })) as M
        m.FS.mkdirTree('/sistema')
        m.FS.mkdirTree('/disco')
        m.FS.writeFile(`/disco/${nombre}.bin`, new Uint8Array(bin))
        m.FS.writeFile(`/disco/${nombre}.cue`, cue)
        m._pf_iniciar()
        m._pf_cargar_ruta(m.stringToNewUTF8(`/disco/${nombre}.cue`))
        const muestras = (n: number) => {
          let t = 0
          for (let i = 0; i < n; i++) {
            m._pf_fotograma()
            t += m._pf_audio_muestras()
          }
          return Math.round(t / n)
        }
        const alEmpezar = muestras(60)
        const tam = m._pf_estado_tam()
        const p = m._malloc(tam)
        m._pf_guardar_estado(p, tam)
        m._pf_cargar_estado(p, tam)
        muestras(2)
        return { fps: m._pf_fps(), alEmpezar, trasEstado: muestras(60) }
      },
      { nombre, bin: [...readFileSync(rom(`${nombre}.bin`))], cue: readFileSync(rom(`${nombre}.cue`), 'utf8') },
    )
  // 44.100 muestras por segundo: 882 por imagen a 50 Hz y 735 a 60. Antes, el europeo daba 735 a 50 Hz:
  // el juego iba un 17 % más lento y el sonido se quedaba sin muestras
  expect(await medir('prueba-saturn-pal')).toEqual({ fps: 50, alEmpezar: 882, trasEstado: 882 })
  expect(await medir('prueba-saturn')).toEqual({ fps: 60, alEmpezar: 735, trasEstado: 735 })
})

test('Saturn: BIOS propia opcional en Ajustes, el .bin o un .zip que lo lleve (v0.54.0)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^BIOS/ }).click()
  await expect(page.getByTestId('bios-saturn')).toContainText('La emulada del núcleo')
  // La de PlayStation ocupa lo mismo, pero no es de Sega
  await page.getByTestId('selector-bios-saturn').setInputFiles({ name: 'scph1001.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(512 * 1024) })
  await expect(page.getByText('No parece la BIOS de Saturn.')).toBeVisible()
  // Un fichero inventado con el aviso de copyright de la BIOS (en las pruebas no hay BIOS de verdad), en un ZIP
  const falsa = Buffer.alloc(512 * 1024)
  falsa.write('COPYRIGHT(C) SEGA ENTERPRISES,LTD. 1994', 0x9c0, 'latin1')
  await page.getByTestId('selector-bios-saturn').setInputFiles({ name: 'Saturn BIOS.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'Sega Saturn BIOS (E).bin': new Uint8Array(falsa) })) })
  await expect(page.getByText(/BIOS añadida: se usa al abrir el siguiente juego de Saturn/)).toBeVisible()
  await expect(page.getByTestId('bios-saturn')).toContainText('Saturn BIOS.zip, 512 KB')
  await page.getByRole('button', { name: 'Quitar la BIOS de Saturn' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByTestId('bios-saturn')).toContainText('La emulada del núcleo')
})

test('Neo Geo: BIOS en Ajustes, solo el neogeo.zip, y se puede quitar (v0.53.0)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^BIOS/ }).click()
  await expect(page.getByTestId('bios-neogeo')).toContainText('Sin BIOS')
  // Un juego no es la BIOS
  await page.getByTestId('selector-bios-neogeo').setInputFiles({ name: 'beast.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo.zip')) })
  await expect(page.getByText(/No es la BIOS de Neo Geo/)).toBeVisible()
  await page.getByTestId('selector-bios-neogeo').setInputFiles({ name: 'neogeo.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo-bios.zip')) })
  await expect(page.getByText(/BIOS de Neo Geo añadida/)).toBeVisible()
  await expect(page.getByTestId('bios-neogeo')).toContainText('neogeo.zip')
  await page.getByRole('button', { name: 'Quitar la BIOS de Neo Geo' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByTestId('bios-neogeo')).toContainText('Sin BIOS')
})

test('en vertical, L y R no pisan guardar, cargar, el menú, el avance rápido, la cruceta ni los botones (v0.38.0)', async ({ page, browserName }) => {
  await page.goto('/')
  const casos = [
    ['prueba.sfc', 'Super Nintendo', /prueba, Super Nintendo/],
    ['prueba-psx.chd', 'PlayStation', /prueba-psx, PlayStation/],
  ] as const
  // PlayStation, solo donde se pueden copiar los discos (ver SIN_OPFS)
  for (const [fichero, consola, nombre] of casos.filter((c) => browserName !== 'webkit' || c[1] !== 'PlayStation')) {
    await page.goto('/')
    await selector(page).setInputFiles(rom(fichero))
    await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
    await entrar(page, consola)
    await page.getByRole('button', { name: nombre }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
    const cajas = async (selector: string) => page.locator(selector).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })))
    const hombros = await cajas('.mando .hombro')
    // Ni las herramientas ni la cruceta y los botones
    const herramientas = [...(await cajas('.herramientas .herramienta, .boton-menu')), ...(await cajas('.mando .cruceta, .botones-accion .control'))]
    expect(hombros.length).toBe(2)
    for (const a of hombros)
      for (const b of herramientas) {
        const cruzan = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
        expect(cruzan, `${consola}: un hombro pisa otra pieza`).toBe(false)
      }
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: 'Salir' }).click()
  }
})

test('partida como fichero: importar un .sav, arrancar con ella, exportarla y deshacer (v0.38.0)', async ({ page, browserName }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  // Una partida de otro emulador con la marca que busca la ROM de prueba (rojo al arrancar)
  const sav = Buffer.alloc(32 * 1024)
  sav[0] = 0x5a
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: 'Importar una partida desde Archivos' }).click()
  await page.getByTestId('selector-partida').setInputFiles({ name: 'De otro emulador.sav', mimeType: 'application/octet-stream', buffer: sav })
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Importar' }).click()
  await expect(page.getByText('Partida importada')).toBeVisible()
  // El WebKit de Linux se cae si el juego se abre con el aviso a medio salir: es su compositor, no la app
  if (browserName === 'webkit') await page.waitForTimeout(1500)
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  // El aviso con «Deshacer» de la biblioteca se quita al entrar en el juego (v0.46.0)
  await expect(page.getByText('Partida importada')).toBeHidden()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()

  // Exportarla: el mismo contenido, con la extensión de la consola
  await page.getByRole('button', { name: /Opciones de/ }).click()
  const descarga = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar la partida (.sav)' }).click()
  const d = await descarga
  expect(d.suggestedFilename()).toBe('prueba.sav')
  const exportada = readFileSync((await d.path())!)
  expect(exportada[0]).toBe(0x5a)
  expect(exportada.length).toBe(32 * 1024)

  // Con el juego ya empezado, el punto donde se dejó no se pierde: pasa a una ranura (v0.220.0)
  await page.getByRole('button', { name: 'Importar una partida desde Archivos' }).click()
  await page.getByTestId('selector-partida').setInputFiles({ name: 'Otra.sav', mimeType: 'application/octet-stream', buffer: sav })
  await page.waitForTimeout(500)
  await expect(page.getByRole('alertdialog')).toContainText('pasa a la ranura 1')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Importar' }).click()
  await expect(page.getByText('Partida importada')).toBeVisible()
  const ranuras = await page.evaluate(
    () =>
      new Promise<string[]>((r) => {
        const p = indexedDB.open('puchiemulator')
        p.onsuccess = () => {
          const q = p.result.transaction('estados').objectStore('estados').getAll()
          q.onsuccess = () => {
            p.result.close()
            r(q.result.map((e: { ranura: string; nombre?: string }) => `${e.ranura} ${e.nombre ?? ''}`.trim()).sort())
          }
        }
      }),
  )
  expect(ranuras).toEqual(['1 Antes de importar la partida', 'rapida'])
})

test('almacenamiento por juego: lo que ocupa, borrar sus estados (v0.38.0; sin deshacer desde la v0.220.0)', async ({ page }) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.getByRole('button', { name: 'Consolas' }).click()

  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Almacenamiento/ }).click()
  const fila = page.getByTestId('ocupacion').getByRole('button', { name: /^prueba, Game Boy Advance/ })
  await expect(fila).toBeVisible()
  await expect(fila).toContainText(/estado/)
  await fila.click()
  await expect(page.getByTestId('ocupacion-juego')).toContainText('Estados guardados')
  await page.getByRole('button', { name: 'Borrar los estados guardados' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Borrar estados' }).click()
  await expect(page.getByText(/estados? borrados?/)).toBeVisible()
  await expect(fila).not.toContainText(/estado/)
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeHidden()
})

test('almacenamiento: ROMs como ficheros, lo de los juegos quitados y liberar espacio (v0.82.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  const id = createHash('sha1').update(readFileSync(rom('prueba.gba'))).digest('hex')
  /** Dónde está la ROM y qué bases de datos hay */
  const donde = () =>
    page.evaluate(async (id) => {
      const bases = (await indexedDB.databases()).map((b) => b.name!).filter((n) => !n.includes('copias'))
      const bd = await new Promise<IDBDatabase>((r) => {
        const p = indexedDB.open(bases[0])
        p.onsuccess = () => r(p.result)
      })
      const enBase = await new Promise<boolean>((r) => {
        const p = bd.transaction('roms').objectStore('roms').count(id)
        p.onsuccess = () => r(p.result > 0)
      })
      bd.close()
      let fichero = 0
      try {
        fichero = (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('roms')).getFileHandle(id)).getFile()).size
      } catch {
        // no está
      }
      return { bases, enBase, fichero }
    }, id)
  expect(await donde()).toEqual({ bases: ['puchiemulator'], enBase: false, fichero: 32768 })

  // Como estaba antes de la v0.82.0: la ROM en IndexedDB, y sin fichero. Al abrir la app pasa a su fichero
  await page.evaluate(async (id) => {
    const c = await (await navigator.storage.getDirectory()).getDirectoryHandle('roms')
    const datos = await (await (await c.getFileHandle(id)).getFile()).arrayBuffer()
    await c.removeEntry(id)
    await new Promise<void>((r) => {
      const p = indexedDB.open('puchiemulator')
      p.onsuccess = () => {
        const tx = p.result.transaction('roms', 'readwrite')
        tx.objectStore('roms').put(datos, id)
        tx.oncomplete = () => {
          p.result.close()
          r()
        }
      }
    })
  }, id)
  await page.goto('/')
  await expect.poll(donde, { timeout: 15_000 }).toEqual({ bases: ['puchiemulator'], enBase: false, fichero: 32768 })

  // Un juego con una partida y un estado que después se quita: su ROM se borra y lo suyo se queda
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()

  // Liberar espacio: pasa a la otra base de datos y el juego sigue con su estado
  await page.getByRole('button', { name: 'Consolas' }).click()
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Almacenamiento/ }).click()
  await expect(page.getByRole('button', { name: /^Liberar espacio/ })).toBeEnabled({ timeout: 15_000 })
  await page.getByRole('button', { name: /^Liberar espacio/ }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Liberar espacio' }).click()
  await expect(page.getByText(/^(Espacio liberado: |Hecho\. El espacio)/)).toBeVisible({ timeout: 30_000 })
  expect(await donde()).toEqual({ bases: ['puchiemulator-b'], enBase: false, fichero: 32768 })
  const fila = page.getByTestId('ocupacion').getByRole('button', { name: /^prueba, Game Boy Advance/ })
  await expect(fila).toContainText(/estado/)

  // Quitado desde aquí: aparece en «Juegos quitados» con su nombre, y borrarlo se lo lleva
  await fila.click()
  await page.getByRole('button', { name: 'Quitar de la biblioteca' }).click()
  await expect(page.getByText('Juego quitado. La partida se conserva')).toBeVisible()
  // La ROM se queda medio minuto en su sitio, para «Deshacer» sin leerla (v0.220.0), y después se va
  expect((await donde()).fichero).toBe(32768)
  await expect.poll(async () => (await donde()).fichero, { timeout: 45_000 }).toBe(0)
  await page.getByRole('button', { name: /^Juegos quitados/ }).click()
  await page.getByTestId('juegos-quitados').getByRole('button', { name: /prueba.*Game Boy Advance.*estado/i }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByText(/ borrados$/)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Juegos quitados/ })).toHaveCount(0)

  // Y otra vez en su sitio al volver a abrir la app
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  expect(await donde()).toEqual({ bases: ['puchiemulator-b'], enBase: false, fichero: 32768 })
})

test('PlayStation: un juego de dos discos, juntos por el nombre, y cambio de disco desde el menú (v0.38.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  await selector(page).setInputFiles([
    { name: 'Varios (Disc 1).bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx.bin')) },
    { name: 'Varios (Disc 2).bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx-2.bin')) },
  ])
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await expect(page.getByRole('button', { name: /^Varios, PlayStation/ })).toHaveCount(1)
  await page.getByRole('button', { name: /^Varios, PlayStation/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  // Arranca con el disco 1 (azul)
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  await page.getByRole('button', { name: 'Menú' }).click()
  await expect(page.getByRole('button', { name: /^Disco 1 de 2/ })).toBeVisible()
  await page.getByRole('button', { name: /^Disco 1 de 2/ }).click()
  await page.getByRole('radio', { name: 'Disco 2' }).click()
  await expect(page.getByText('Disco 2 puesto')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Disco 2 de 2/ })).toBeVisible()
  await page.getByRole('button', { name: 'Salir' }).click()

  // Se recuerda: al arrancar de nuevo desde el principio, la consola arranca con el disco 2 (amarillo)
  await page.getByRole('button', { name: /Opciones de Varios/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('amarillo')
})

test('PlayStation: los discos de otro día se juntan con su juego y cada estado recuerda su disco (v0.47.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  // Un día, el disco 1 de 2: el aviso dice que falta el 2
  await selector(page).setInputFiles({ name: 'Dias (Disc 1 of 2).bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx.bin')) })
  await expect(page.getByText(/a «Dias» le falta el disco 2: añádelos cuando quieras/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Vale' }).click()
  // Otro día, el disco 2: se junta con el juego, que no se repite
  await selector(page).setInputFiles({ name: 'Dias (Disc 2 of 2).bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx-2.bin')) })
  await expect(page.getByText('Disco 2 añadido a «Dias»')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await expect(page.getByRole('button', { name: /^Dias, PlayStation/ })).toHaveCount(1)
  await page.getByRole('button', { name: /^Dias, PlayStation/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')

  // Estado guardado con el disco 2 puesto
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Disco 1 de 2/ }).click()
  await page.getByRole('radio', { name: 'Disco 2' }).click()
  await expect(page.getByText('Disco 2 puesto')).toBeVisible()
  await page.getByRole('button', { name: 'Estados guardados' }).click()
  await page.getByRole('button', { name: 'Guardar en la ranura 1', exact: true }).click()
  await expect(page.getByText('Guardado en «Ranura 1»')).toBeVisible()
  await expect(page.getByText(/, disco 2$/)).toBeVisible()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  // Se vuelve al disco 1 y se carga el estado: el disco 2 vuelve a estar puesto
  await page.getByRole('button', { name: /^Disco 2 de 2/ }).click()
  await page.getByRole('radio', { name: 'Disco 1' }).click()
  await expect(page.getByText('Disco 1 puesto')).toBeVisible()
  await page.getByRole('button', { name: 'Estados guardados' }).click()
  await page.getByRole('button', { name: 'Cargar la ranura 1', exact: true }).click()
  await expect(page.getByText('«Ranura 1» cargado')).toBeVisible()
  await page.getByRole('button', { name: 'Menú' }).click()
  await expect(page.getByRole('button', { name: /^Disco 2 de 2/ })).toBeVisible()
  // Desde el principio arranca con el disco 2 (amarillo), el añadido otro día
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.getByRole('button', { name: /Opciones de Dias/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('amarillo')
})

test('PlayStation: un juego juntado conserva su tarjeta al volver a añadir todos sus discos a la vez (v0.51.9)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  const disco1 = { name: 'Vuelta (Disc 1 of 2).bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx.bin')) }
  const disco2 = { name: 'Vuelta (Disc 2 of 2).bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx-2.bin')) }
  await selector(page).setInputFiles(disco1)
  await expect(page.getByText(/a «Vuelta» le falta el disco 2/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Vale' }).click()
  await selector(page).setInputFiles(disco2)
  await expect(page.getByText('Disco 2 añadido a «Vuelta»')).toBeVisible({ timeout: 15_000 })
  // Su tarjeta de memoria y, después, se quita el juego (la tarjeta se queda)
  const idAntes = await page.evaluate(
    () =>
      new Promise<string>((resolver) => {
        const r = indexedDB.open('puchiemulator')
        r.onsuccess = () => {
          const bd = r.result
          const g = bd.transaction('juegos').objectStore('juegos').getAll()
          g.onsuccess = () => {
            const id = (g.result as { id: string; disco?: unknown }[]).find((j) => j.disco)!.id
            const t = bd.transaction(['partidas', 'juegos'], 'readwrite')
            t.objectStore('partidas').put({ id, datos: new ArrayBuffer(128 * 1024), fecha: Date.now() })
            t.objectStore('juegos').delete(id)
            t.oncomplete = () => resolver(id)
          }
        }
      }),
  )
  await page.reload()
  // Los dos discos a la vez: el juego vuelve con su identificador, y con él su tarjeta
  await selector(page).setInputFiles([disco1, disco2])
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 15_000 })
  const idAhora = await page.evaluate(
    () =>
      new Promise<string | undefined>((resolver) => {
        const r = indexedDB.open('puchiemulator')
        r.onsuccess = () => {
          const g = r.result.transaction('juegos').objectStore('juegos').getAll()
          g.onsuccess = () => resolver((g.result as { id: string; disco?: unknown }[]).find((j) => j.disco)?.id)
        }
      }),
  )
  expect(idAhora).toBe(idAntes)
})

test('PlayStation: un disco que no parece de PlayStation se pregunta antes de copiarlo (v0.47.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  // El disco de prueba con el descriptor de otra consola
  const otra = Buffer.from(readFileSync(rom('prueba-psx.bin')))
  otra.write('SEGA SEGASATURN'.padEnd(32), 16 * 2352 + 24 + 8, 'latin1')
  await selector(page).setInputFiles({ name: 'Otra consola.bin', mimeType: 'application/octet-stream', buffer: otra })
  await expect(page.getByText('No parece un disco de PlayStation', { exact: false })).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  // No se ha copiado nada: PlayStation sigue sin juegos
  await expect(page.getByRole('button', { name: 'PlayStation, sin juegos' })).toBeVisible()
  // Añadirlo igualmente
  await selector(page).setInputFiles({ name: 'Otra consola.bin', mimeType: 'application/octet-stream', buffer: otra })
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Añadir igualmente' }).click()
  await expect(page.getByText(/Juego añadido/)).toBeVisible({ timeout: 15_000 })
})

test('trucos: busca el fichero del juego, pone el truco al momento, al volver a abrir y con un código propio (v0.48.0)', async ({ page }) => {
  // Sin internet en las pruebas: el índice y el fichero de trucos se sirven aquí. El truco pone el fondo de
  // la ROM de prueba de Super Nintendo en rojo (su color va en $7E0000 y $7E0001)
  await page.route('**/trucos/snes.json', (r) => r.fulfill({ json: { carpeta: 'Nintendo - Super Nintendo Entertainment System', nombres: ['Otra cosa (USA)', 'prueba (Europe)'] } }))
  const cht = 'cheats = 2\n\ncheat0_desc = "Red background"\ncheat0_code = "7E00001F+7E000100"\ncheat0_enable = false\n\ncheat1_desc = "Nothing"\ncheat1_code = "7E1FFF00"\ncheat1_enable = false\n'
  await page.route('https://raw.githubusercontent.com/libretro/libretro-database/**', (r) => r.fulfill({ body: cht, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } }))
  await page.goto('/')
  await anadir(page, 'prueba.sfc')
  await page.getByRole('button', { name: /prueba.*Super Nintendo/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => tono(page)).toBe('azul')

  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await expect(page.getByText('De «prueba (Europe)».')).toBeVisible()
  await page.getByRole('switch', { name: 'Red background' }).click()
  // La primera vez avisa
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Poner el truco' }).click()
  await expect(page.getByRole('switch', { name: 'Red background' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await expect(page.getByRole('button', { name: /^Trucos/ })).toContainText('1 puesto')
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => tono(page), { timeout: 5000 }).toBe('rojo')

  // Desde el principio, el truco sigue puesto: rojo nada más arrancar (sin él, azul)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.getByRole('button', { name: /Opciones de prueba/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => tono(page), { timeout: 5000 }).toBe('rojo')

  // Un código propio: se añade puesto, arriba, y se puede quitar
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await page.getByRole('button', { name: 'Escribir un código' }).click()
  await page.getByRole('textbox', { name: 'Nombre del código' }).fill('Mío')
  await page.getByRole('textbox', { name: 'Código del truco' }).fill('7E1FFE00')
  await page.getByRole('button', { name: 'Añadir y poner' }).click()
  await expect(page.getByRole('switch', { name: 'Mío' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await expect(page.getByRole('button', { name: /^Trucos/ })).toContainText('2 puestos')
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await page.getByRole('button', { name: 'Quitar el código «Mío»' }).click()
  await expect(page.getByRole('switch', { name: 'Mío' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await expect(page.getByRole('button', { name: /^Trucos/ })).toContainText('1 puesto')
})

test('trucos: sin fichero para el juego, un código propio en NES (v0.48.0)', async ({ page }) => {
  // Ningún fichero se parece a «prueba»: se puede buscar con otro nombre o quedarse con los códigos propios
  await page.route('**/trucos/nes.json', (r) => r.fulfill({ json: { carpeta: 'Nintendo - Nintendo Entertainment System', nombres: ['Otra cosa (USA)'] } }))
  await page.goto('/')
  await anadir(page, 'prueba.nes')
  await page.getByRole('button', { name: /prueba.*NES/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect.poll(() => tono(page)).toBe('azul')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await expect(page.getByText(/No se han encontrado trucos con ese nombre/)).toBeVisible()
  await page.getByRole('button', { name: 'Ninguno: solo mis códigos' }).click()
  // El color de la ROM de prueba va en $00: el código en bruto lo deja en rojo
  await page.getByRole('button', { name: 'Escribir un código' }).click()
  await page.getByRole('textbox', { name: 'Código del truco' }).fill('0000:16')
  await page.getByRole('button', { name: 'Añadir y poner' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Poner el truco' }).click()
  await expect(page.getByRole('switch', { name: 'Mi código' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => tono(page), { timeout: 5000 }).toBe('rojo')
})

test('trucos: un Game Genie de Game Boy cambia la ROM y se deshace al quitarlo (v0.52.1)', async ({ page }) => {
  // mGBA vaciaba la lista sin deshacer los parches de la ROM: el truco seguía puesto tras apagarlo.
  // «181-5AF» cambia el salto de $015A de la ROM de prueba (jr z por jr): pantalla oscura sin pulsar A
  await page.route('**/trucos/gb.json', (r) => r.fulfill({ json: { carpeta: 'Nintendo - Game Boy', nombres: ['Otra cosa (USA)'] } }))
  await page.goto('/')
  await anadir(page, 'prueba.gb')
  await page.getByRole('button', { name: /prueba.*Game Boy/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  const suma = async () => (await colorCentral(page)).reduce((a, b) => a + b)
  await expect.poll(() => colorCentral(page)).toEqual([140, 162, 74])

  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await page.getByRole('button', { name: 'Ninguno: solo mis códigos' }).click()
  await page.getByRole('button', { name: 'Escribir un código' }).click()
  await page.getByRole('textbox', { name: 'Código del truco' }).fill('181-5AF')
  await page.getByRole('button', { name: 'Añadir y poner' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Poner el truco' }).click()
  await expect(page.getByRole('switch', { name: 'Mi código' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(suma, { timeout: 5000 }).toBeLessThan(150)

  // Apagado: la ROM vuelve a ser la original y la pantalla, clara
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await page.getByRole('switch', { name: 'Mi código' }).click()
  await expect(page.getByRole('switch', { name: 'Mi código' })).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => colorCentral(page), { timeout: 5000 }).toEqual([140, 162, 74])

  // Y otra vez puesto, para ver que encender y apagar va las veces que haga falta
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await page.getByRole('switch', { name: 'Mi código' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(suma, { timeout: 5000 }).toBeLessThan(150)
})

test('PlayStation: palancas analógicas por juego, con L3 al tocar la palanca (v0.38.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx.chd'))
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  await expect(page.getByTestId('palanca-derecha')).toHaveCount(0)

  // Se activan en el apartado Mando del juego, con el juego abierto: el mando pasa a DualShock
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: 'Palancas analógicas' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByTestId('palanca')).toBeVisible()
  await expect(page.getByTestId('palanca-derecha')).toBeVisible()
  await expect(page.getByTestId('mando').getByLabel('Cruceta')).toHaveCount(0)
  // Como muchos juegos, la ROM de prueba pide el modo analógico al arrancar: se vuelve a abrir el juego
  // (con él abierto, L1, R1 y Select a la vez hacen de botón ANALOG)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.getByRole('button', { name: /Opciones de prueba-psx/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('palanca-derecha')).toBeVisible()
  await page.waitForTimeout(1500)

  const arrastrar = async (testid: string, color: string) => {
    const caja = (await page.getByTestId(testid).boundingBox())!
    const [x, y] = [caja.x + caja.width / 2, caja.y + caja.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + caja.width * 0.6, y, { steps: 5 })
    await expect.poll(() => tono(page), { timeout: 10_000 }).toBe(color)
    await page.mouse.up()
    await expect.poll(() => tono(page)).toBe('azul')
  }
  await arrastrar('palanca', 'blanco')
  await arrastrar('palanca-derecha', 'negro')

  // Un toque corto en la palanca izquierda es L3 (rojo un momento)
  const caja = (await page.getByTestId('palanca').boundingBox())!
  await page.evaluate(() => {
    const w = window as unknown as { colores: string[] }
    w.colores = []
    const c = document.querySelector('[data-testid="pantalla"]') as HTMLCanvasElement
    const t = document.createElement('canvas')
    const leer = () => {
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      const d = g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data
      w.colores.push(`${d[0]},${d[1]},${d[2]}`)
      if (w.colores.length < 90) requestAnimationFrame(leer)
    }
    requestAnimationFrame(leer)
  })
  await page.mouse.click(caja.x + caja.width / 2, caja.y + caja.height / 2)
  await page.waitForTimeout(1600)
  const colores = await page.evaluate(() => (window as unknown as { colores: string[] }).colores)
  expect(colores.some((c) => c.startsWith('255,0,0'))).toBe(true)
})

test('capacidades del navegador: lo que necesitan los hilos, la N64 y la PlayStation (v0.41.0)', async ({ page }, info) => {
  await page.goto('/')
  const capacidades = await page.evaluate(async () => {
    const codigo = `
      const r = { offscreen: typeof OffscreenCanvas !== 'undefined', webgl2: false, webgl: false, opfs: false, accesoSincrono: false, simd: false }
      try { r.webgl2 = !!new OffscreenCanvas(4, 4).getContext('webgl2') } catch {}
      try { r.webgl = !!new OffscreenCanvas(4, 4).getContext('webgl') } catch {}
      try { r.simd = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11])) } catch {}
      ;(async () => {
        try {
          const raiz = await navigator.storage.getDirectory()
          r.opfs = true
          const f = await raiz.getFileHandle('prueba-capacidades', { create: true })
          const a = await f.createSyncAccessHandle()
          r.accesoSincrono = true
          await a.close()
          await raiz.removeEntry('prueba-capacidades')
        } catch (e) { r.errorOpfs = String(e && e.name || e) }
        postMessage(r)
      })()`
    const w = new Worker(URL.createObjectURL(new Blob([codigo], { type: 'text/javascript' })))
    return new Promise<Record<string, unknown>>((resolver) => (w.onmessage = (e) => resolver(e.data)))
  })
  // Solo informa: lo que falte explica las pruebas que se saltan en este navegador
  info.annotations.push({ type: 'capacidades', description: JSON.stringify(capacidades) })
  console.log(`Capacidades (${info.project.name}):`, JSON.stringify(capacidades))
  expect(capacidades.offscreen).toBe(true)
})

test('en vertical, la fila de guardar, cargar, el menú y el avance rápido queda centrada en todas las consolas (v0.41.3)', async ({ page, browserName }) => {
  test.setTimeout(120_000)
  // Centro de la fila y huecos entre sus botones, en el orden en que se ven
  const fila = () =>
    page.evaluate(() => {
      const cajas = [...document.querySelectorAll('.herramientas .herramienta, .boton-menu')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .sort((a, b) => a.left - b.left)
      const huecos = cajas.slice(1).map((r, i) => Math.round(r.left - cajas[i].right))
      return { centro: (cajas[0].left + cajas.at(-1)!.right) / 2, ancho: innerWidth, huecos, botones: cajas.length }
    })
  const roms = ['prueba.gba', 'prueba.gb', 'prueba.nes', 'prueba.sfc', 'prueba.md', 'prueba.sms', ...(browserName === 'webkit' ? [] : ['prueba.z64'])]
  for (const fichero of roms) {
    await page.goto('/')
    await anadir(page, fichero)
    await page.locator('.capa:not(.fondo)').getByRole('button', { name: /prueba/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
    const f = await fila()
    // Guardar, cargar, el menú y el avance rápido (sin rebobinar), con el mismo hueco y en el centro
    expect(f.botones, fichero).toBe(4)
    expect(Math.abs(f.centro - f.ancho / 2), fichero).toBeLessThanOrEqual(2)
    expect(Math.max(...f.huecos) - Math.min(...f.huecos), `${fichero}: ${f.huecos}`).toBeLessThanOrEqual(1)
  }
  // Una mano, con la derecha: la fila junta, pegada al borde de la mano, sin hueco donde iba rebobinar
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, modoMando: 'una-mano', mano: 'derecha' }))
  })
  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  await page.locator('.capa:not(.fondo)').getByRole('button', { name: /prueba/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('juego')).toHaveClass(/una-mano/)
  const f = await fila()
  expect(f.botones).toBe(4)
  expect(Math.max(...f.huecos) - Math.min(...f.huecos), `${f.huecos}`).toBeLessThanOrEqual(2)
})

test('ahorrar batería en todos los juegos, y el avance rápido en el registro (v0.42.0)', async ({ page }) => {
  const registro = () => page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
  await page.goto('/')
  // En Ajustes, Pantalla: para todos los juegos, aunque tengan su propio ajuste
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Ahorrar batería en todos los juegos' }).click()
  await expect(page.getByRole('switch', { name: 'Ahorrar batería en todos los juegos' })).toHaveAttribute('aria-checked', 'true')
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Dentro del juego se ve activado y no se puede quitar
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  const propio = page.getByRole('switch', { name: 'Ahorrar batería (30 imágenes por segundo)' })
  await expect(propio).toHaveAttribute('aria-checked', 'true')
  await expect(propio).toBeDisabled()
  await expect(page.getByText('Activado para todos los juegos en Ajustes, Pantalla')).toBeVisible()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  // Unos segundos con avance rápido
  await page.getByRole('button', { name: /Avance rápido/ }).click()
  await page.waitForTimeout(3000)
  await page.getByRole('button', { name: /Avance rápido/ }).click()
  await page.getByRole('button', { name: /Avance rápido/ }).click()
  // Más de 5 segundos de partida, para que se anote la medida al salir
  await page.waitForTimeout(3500)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect.poll(async () => (await registro()).filter((e) => e.m === 'Rendimiento').at(-1)?.x ?? '').toMatch(/"ahorro":"todos"/)
  const r = JSON.parse((await registro()).filter((e) => e.m === 'Rendimiento').at(-1)!.x!)
  expect(r.limite30).toBe(true)
  expect(r.imagenesSeg).toBeLessThan(36)
  expect(r.avanceSeg).toBeGreaterThanOrEqual(3)
  const cerrado = JSON.parse((await registro()).filter((e) => e.m === 'Juego cerrado').at(-1)!.x!)
  expect(cerrado.avanceSeg).toBeGreaterThanOrEqual(3)
})

test('mando que tapa la pantalla: imagen a todo lo ancho hasta el mando, sin botones y con el menú en la esquina (v0.52.0)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, ultimaCopia: Date.now(), mandoFisico: { porEtiqueta: false, ocultarBotones: true, tapa: true, limiteTapa: 0.5 } })))
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const medidas = () =>
    page.evaluate(() => {
      const c = document.querySelector('[data-testid="pantalla"]')!.getBoundingClientRect()
      return { ancho: innerWidth, limite: Math.max(screen.width, screen.height) * 0.5, izq: c.left, der: c.right, arriba: c.top, abajo: c.bottom }
    })
  await expect.poll(async () => (await medidas()).der - (await medidas()).izq, { timeout: 10_000 }).toBeGreaterThan(0)
  const m = await medidas()
  // A todo lo ancho y por encima del borde del mando
  expect(m.izq).toBeLessThanOrEqual(1)
  expect(m.der).toBeGreaterThanOrEqual(m.ancho - 1)
  expect(m.abajo).toBeLessThanOrEqual(m.limite + 1)
  // Sin los botones de la pantalla ni la fila de herramientas
  await expect(page.getByTestId('mando').getByLabel('Cruceta')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Guardar rápido' })).toBeHidden()
  // El menú, desde la esquina de la imagen
  await page.getByTestId('menu-esquina').click()
  await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible()
  // En el menú del juego, Mando: el interruptor y el ajuste de la zona tapada
  await page.getByRole('button', { name: /^Mando/ }).click()
  await expect(page.getByRole('switch', { name: 'Mando que tapa la parte de abajo de la pantalla' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: /^Ajustar la zona tapada/ }).click()
  await expect(page.getByTestId('ajuste-tapa')).toBeVisible()
  const alto = await page.evaluate(() => Math.max(screen.width, screen.height))
  const caja = (await page.getByTestId('ajuste-tapa').boundingBox())!
  await page.mouse.click(caja.x + caja.width / 2, Math.round(alto * 0.6))
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByTestId('ajuste-tapa')).toBeHidden()
  const guardado = await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}').mandoFisico?.limiteTapa)
  expect(guardado).toBeCloseTo(0.6, 2)
})

test('mando Bluetooth: oculta los botones, atajos, menú con el mando y Ajustes (v0.50.0)', async ({ page }) => {
  const { pulsar } = await mandoSimulado(page)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const juego = page.getByTestId('juego')
  // Al usar el mando, los botones de la pantalla se ocultan y sale el aviso con los atajos
  await pulsar(1)
  await expect(juego).toHaveClass(/con-mando/)
  await expect(page.getByTestId('mando').getByLabel('Cruceta')).toBeHidden()
  await expect(page.getByText(/Mando conectado/)).toBeVisible()
  // Select y L: guardado rápido
  await page.evaluate(() => ((window as unknown as { __pulsados: number[] }).__pulsados = [8]))
  await page.waitForTimeout(100)
  await pulsar(8, 4)
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  // Select y Start: el menú del juego; la cruceta lo recorre y Start lo cierra
  await page.evaluate(() => ((window as unknown as { __pulsados: number[] }).__pulsados = [8]))
  await page.waitForTimeout(100)
  await pulsar(8, 9)
  await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible()
  await pulsar(13)
  await expect(page.locator('.foco-mando')).toHaveCount(1)
  await pulsar(13)
  await expect(page.locator('.foco-mando')).toHaveCount(1)
  await pulsar(9)
  await expect(page.getByRole('button', { name: 'Salir' })).toBeHidden()
  // Otra vez el menú: B (el de abajo, por su sitio) lo cierra como tocar el fondo
  await page.evaluate(() => ((window as unknown as { __pulsados: number[] }).__pulsados = [8]))
  await page.waitForTimeout(100)
  await pulsar(8, 9)
  await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible()
  await page.waitForTimeout(500)
  await pulsar(0)
  await expect(page.getByRole('button', { name: 'Salir' })).toBeHidden()
  // Al tocar la pantalla vuelven los botones
  const caja = (await page.getByTestId('pantalla').boundingBox())!
  await page.mouse.click(caja.x + caja.width / 2, caja.y + caja.height / 2)
  await expect(juego).not.toHaveClass(/con-mando/)
  await expect(page.getByTestId('mando').getByLabel('Cruceta')).toBeVisible()
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).toContain('Atajo del mando')
  expect(registro).toContain('Menú con el mando')
  // Ajustes, Mando: el apartado del mando Bluetooth, la prueba y configurar los botones
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await expect(page.getByRole('radiogroup', { name: 'A y B en las consolas de Nintendo' })).toBeVisible()
  await page.evaluate(() => ((window as unknown as { __pulsados: number[] }).__pulsados = [4]))
  await expect(page.getByTestId('prueba-mando')).toHaveText('L1')
  await page.evaluate(() => ((window as unknown as { __pulsados: number[] }).__pulsados = []))
  await page.getByRole('button', { name: /^Configurar los botones/ }).click()
  await expect(page.getByTestId('paso-mando')).toContainText('botón de abajo')
  // El mando de prueba tiene el de abajo en el 2
  await pulsar(2)
  await expect(page.getByTestId('paso-mando')).toContainText('botón de la derecha')
  for (let i = 1; i < 10; i++) await page.getByRole('button', { name: 'Saltar' }).click()
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByText('Configurados')).toBeVisible()
  const tabla = await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}').mandoFisico?.tabla?.[0])
  expect(tabla).toBe(2)
  await page.getByRole('button', { name: 'Restablecer los botones' }).click()
  await expect(page.getByText('Configurados')).toBeHidden()
})

test('con el mando, el velo de «Añadiendo» no deja abrir un juego por debajo (v0.94.1)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  const { pulsar: boton } = await mandoSimulado(page)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  // Se deja la escritura del disco esperando, para que el velo siga puesto
  await page.addInitScript(() => {
    const Original = window.Worker
    window.Worker = class extends Original {
      constructor(url: string | URL, opciones?: WorkerOptions) {
        super(url, opciones)
        if (!String(url).includes('discos')) return
        const enviar = this.postMessage.bind(this) as (...a: unknown[]) => void
        this.postMessage = ((...a: unknown[]) => {
          if (!(window as unknown as { __parar?: boolean }).__parar) enviar(...a)
        }) as Worker['postMessage']
      }
    }
  })
  await page.reload()
  await entrar(page, 'Game Boy Advance')
  await expect(page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).first()).toBeVisible()
  await boton(13)
  await expect(page.locator('.foco-mando')).toHaveCount(1)
  await page.evaluate(() => void ((window as unknown as { __parar: boolean }).__parar = true))
  await selector(page).setInputFiles(rom('prueba-ps2.iso'))
  const velo = page.getByRole('alertdialog', { name: 'Añadiendo juegos' })
  await expect(velo).toBeVisible()
  for (const b of [0, 1, 13, 1]) await boton(b)
  await expect(velo).toBeVisible()
  await expect(page.getByTestId('juego')).toHaveCount(0)
})

test('el temporizador de sueño que acaba con la pausa de «sin tocar» puesta no deja dos avisos (v0.94.1)', async ({ page }) => {
  const { pulsar: boton } = await mandoSimulado(page)
  await page.clock.install()
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, pausaSinTocar: 3 }))
  })
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /Temporizador de sueño/ }).click()
  await page.getByRole('radio', { name: '15 minutos' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await page.clock.fastForward('03:05')
  await expect(page.getByText(/Llevabas 3 minutos sin tocar nada/)).toBeVisible()
  await page.clock.fastForward('12:01')
  await expect(page.getByTestId('hora-de-dormir')).toBeVisible()
  await expect(page.getByText(/Llevabas 3 minutos sin tocar nada/)).toHaveCount(0)
  // El mando responde a la única que hay
  await expect(async () => {
    await boton(1)
    await expect(page.getByTestId('hora-de-dormir')).toHaveCount(0, { timeout: 500 })
  }).toPass({ timeout: 10_000 })
})

test('editar los botones después de usar el mando: se ven y se pueden mover (v0.94.1)', async ({ page }) => {
  const { pulsar: boton, atajo } = await mandoSimulado(page, 'Razer Kishi V3 Extended Gamepad')
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await boton(12)
  await expect(page.getByTestId('juego')).toHaveClass(/con-mando/)
  // El menú, con Select y Start
  await expect(async () => {
    await atajo(9)
    await expect(page.getByRole('button', { name: 'Seguir jugando' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 10_000 })
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('button', { name: /Mover y cambiar de tamaño/ }).click()
  await expect(page.getByTestId('juego')).not.toHaveClass(/con-mando|solo-imagen/)
  await expect(page.locator('[data-pieza="cruceta"]')).toBeVisible()
  await expect(page.locator('[data-pieza="botones"]')).toBeVisible()
})

/** Lo que separa dos piezas del mando: redondas por sus radios y las demás por sus lados; negativo, se pisan */
type Pieza = { x: number; y: number; w: number; h: number; redondo: boolean }
function distancia(a: Pieza, b: Pieza): number {
  if (a.redondo && b.redondo) return Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) - (a.w + b.w) / 2
  if (b.redondo) return distancia(b, a)
  if (a.redondo) {
    const [cx, cy] = [a.x + a.w / 2, a.y + a.h / 2]
    const dx = Math.max(b.x - cx, 0, cx - b.x - b.w)
    const dy = Math.max(b.y - cy, 0, cy - b.y - b.h)
    return Math.hypot(dx, dy) - a.w / 2
  }
  return Math.max(Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h))
}

test('con una mano y los botones enormes, nada se pisa ni se sale en las consolas con palanca (v0.94.1)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, modoMando: 'una-mano', mano: 'derecha', escalaMando: 1.3 }))
  })
  for (const [fichero, consola] of [
    ['prueba-ps2.iso', 'PlayStation 2'],
    ['prueba-gc.iso', 'GameCube'],
    ['prueba-psp.iso', 'PSP'],
  ] as const) {
    await page.goto('/')
    await selector(page).setInputFiles(rom(fichero))
    await expect(page.getByText(new RegExp(`Juego añadido a ${consola}`))).toBeVisible({ timeout: 20_000 })
    await entrar(page, consola)
    await page.getByRole('button', { name: new RegExp(`^${fichero.replace(/\.iso$/, '')}, ${consola}`) }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect(page.getByTestId('juego')).toHaveClass(/una-mano/)
    const cajas = await page
      .getByTestId('mando')
      .locator('.cruceta .brazo, .palanca, .botones-accion .control, .hombro, .pequeno')
      .evaluateAll((els) =>
        els
          .filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0)
          .map((e) => ({ n: e.getAttribute('aria-label') ?? e.className, grupo: e.closest('.botones-accion, .cruceta') !== null ? e.closest('.botones-accion') !== null ? 1 : 2 : 0, redondo: e.matches('.palanca, .botones-accion .control'), ...(({ x, y, width, height }) => ({ x, y, w: width, h: height }))(e.getBoundingClientRect()) })),
      )
    expect(cajas.length, consola).toBeGreaterThan(5)
    const ancho = page.viewportSize()!.width
    for (const c of cajas) {
      expect(c.x, `${consola}, ${c.n}`).toBeGreaterThanOrEqual(-1)
      expect(c.x + c.w, `${consola}, ${c.n}`).toBeLessThanOrEqual(ancho + 1)
    }
    for (let i = 0; i < cajas.length; i++)
      for (let j = i + 1; j < cajas.length; j++) {
        const [a, b] = [cajas[i], cajas[j]]
        // Los cuatro botones y la cruceta, cada uno con su propio dibujo
        if (a.grupo && a.grupo === b.grupo) continue
        const pisa = distancia(a, b) < -1.5
        expect(pisa, `${consola}: ${a.n} y ${b.n}`).toBe(false)
      }
  }
})

test('jugar en la tele: la imagen adelantada, solo la imagen con el mando y el juego y su partida como siempre (v0.83.0)', async ({ page }) => {
  const { poner, pulsar, atajo } = await mandoSimulado(page)
  // Los nodos de retraso del sonido y la pantalla encendida, anotados
  await page.addInitScript(() => {
    const w = window as unknown as { __retrasos: DelayNode[]; __encendida: number }
    w.__retrasos = []
    w.__encendida = 0
    const crear = AudioContext.prototype.createDelay
    AudioContext.prototype.createDelay = function (...x) {
      const n = crear.apply(this, x)
      w.__retrasos.push(n)
      return n
    }
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          w.__encendida++
          return { released: false, release: async () => void w.__encendida-- }
        },
      },
    })
  })
  await page.setViewportSize({ width: 874, height: 402 })
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const encendida = () => page.evaluate(() => (window as unknown as { __encendida: number }).__encendida)
  expect(await encendida()).toBe(0)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Jugar en la tele' }).click()
  const hoja = page.getByRole('dialog', { name: 'Jugar en la tele' })
  await expect(hoja.getByLabel('Adelantar la imagen, en milisegundos')).toHaveCount(0)
  await hoja.getByRole('switch', { name: 'Jugar en la tele' }).click()
  await hoja.getByLabel('Adelantar la imagen, en milisegundos').fill('99')
  await hoja.getByRole('button', { name: 'Adelantar la imagen: 1 ms más' }).click()
  await expect(hoja).toContainText('100 ms, 6 fotogramas')
  await hoja.getByLabel('Retrasar el sonido, en milisegundos').fill('40')
  await expect.poll(() => page.evaluate(() => (window as unknown as { __retrasos: DelayNode[] }).__retrasos.at(-1)?.delayTime.value)).toBeCloseTo(0.04, 3)
  await page.waitForTimeout(500)
  await hoja.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()

  // Con el mando, solo la imagen, a todo el alto y sin la fila de herramientas; la pantalla no se apaga
  await poner(1)
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await poner()
  await expect.poll(() => colorCentral(page)).toEqual([0, 0, 255])
  await expect(page.getByTestId('juego')).toHaveClass(/con-mando.*solo-imagen/)
  await expect(page.getByRole('button', { name: 'Menú', exact: true })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Guardar rápido' })).toBeHidden()
  await expect.poll(async () => (await page.getByTestId('pantalla').boundingBox())!.height).toBeGreaterThan(395)
  const caja = (await page.getByTestId('pantalla').boundingBox())!
  expect(Math.abs(caja.x + caja.width / 2 - 437)).toBeLessThan(2)
  expect(await encendida()).toBe(1)

  // Botones de sobra para corregir muchas veces, un guardado rápido y su carga con lo adelantado puesto
  for (let i = 0; i < 6; i++) await pulsar(1)
  await atajo(4)
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await atajo(5)
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible()
  await poner(1)
  await expect.poll(() => colorCentral(page)).toEqual([0, 251, 0])
  await poner()
  await page.waitForTimeout(1500)
  await atajo(9)
  await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible()
  expect(await encendida()).toBe(0)
  await page.getByRole('button', { name: 'Enviar registro de esta partida' }).click()
  const medida = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => JSON.parse(e.x ?? '{}')))
  await expect.poll(async () => (await medida()).length).toBeGreaterThan(0)
  const medidas = await medida()
  expect(medidas.at(-1).adelanto).toBe(6)
  expect(medidas.reduce((n, m) => n + m.correcciones, 0)).toBeGreaterThan(8)
  expect(medidas.reduce((n, m) => n + m.desajustes, 0)).toBe(0)

  // La partida es la del juego de verdad: al volver a abrirlo desde el principio, la marca está
  await page.getByRole('button', { name: 'Salir' }).click()
  await expect(page.getByTestId('juego')).toBeHidden({ timeout: 15_000 })
  const partida = await page.evaluate(
    () =>
      new Promise<number>((resolver) => {
        const r = indexedDB.open('puchiemulator')
        r.onsuccess = () => {
          const g = r.result.transaction('partidas').objectStore('partidas').getAll()
          g.onsuccess = () => resolver(new Uint8Array(g.result[0].datos)[0])
        }
      }),
  )
  expect(partida).toBe(0x5a)
})

/** Las medidas de la partida («Rendimiento»), tras pedir el registro desde el menú */
async function medidasDeLaPartida(page: Page) {
  await page.getByRole('button', { name: 'Enviar registro de esta partida' }).click()
  const medida = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => JSON.parse(e.x ?? '{}')))
  await expect.poll(async () => (await medida()).length).toBeGreaterThan(0)
  return medida()
}

for (const grafica of [false, true]) test(`jugar en la tele: PlayStation con la imagen adelantada por una sola consola, ${grafica ? 'en alta resolución a x2 (v0.103.0)' : 'a x1,5'}, con palancas, dos discos y la tarjeta de memoria (v0.92.0 y v0.99.1)`, async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  const { poner, pulsar, atajo, ejes } = await mandoSimulado(page)
  const id = createHash('sha1').update(readFileSync(rom('prueba-psx.bin'))).update(readFileSync(rom('prueba-psx-2.bin'))).digest('hex')
  // Un ordenador de pruebas cargado puede no llegar a la velocidad del juego: aquí se adelanta igual
  await page.addInitScript(() => localStorage.setItem('puchiemulator-tele-sin-limite', '1'))
  await page.addInitScript(
    ({ id, grafica }) => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), resolucionPsx: '1.5', dibujoPsx: grafica ? 'grafica' : 'procesador', escalaPsx: '2', mandos: { [id]: { palancas: true } }, tele: { activo: true, imagenMs: 100, sonidoMs: 0 } })),
    { id, grafica },
  )
  await page.setViewportSize({ width: 874, height: 402 })
  await page.goto('/')
  await selector(page).setInputFiles([
    { name: 'Tele (Disc 1).bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx.bin')) },
    { name: 'Tele (Disc 2).bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psx-2.bin')) },
  ])
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /^Tele, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  const registro = () => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  await expect.poll(registro, { timeout: 15_000 }).toContain('Imagen adelantada para la tele')
  // Con una sola consola (v0.99.1): no se abre otra
  expect(await registro()).toContain('\\"unaConsola\\":true')
  // Dibujada al doble y reducida, también la imagen adelantada
  const medida = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  await expect.poll(medida).toBe(grafica ? '640x480' : '480x360')

  // El botón de arriba (triángulo) y las palancas: cada cosa se ve, y al soltar vuelve el azul
  await page.waitForTimeout(1500)
  await poner(3)
  await expect.poll(() => tono(page)).toBe('magenta')
  await poner()
  await expect.poll(() => tono(page)).toBe('azul')
  await expect(page.getByTestId('juego')).toHaveClass(/con-mando.*solo-imagen/)
  for (const [x, y, color] of [[1, 0, 'blanco'], [0, 1, 'negro']] as const) {
    // Poco a poco, como un pulgar: la palanca cambia en muchos fotogramas seguidos
    for (let i = 1; i <= 8; i++) {
      await ejes((x * i) / 8, 0, (y * i) / 8, 0)
      await page.waitForTimeout(20)
    }
    await expect.poll(() => tono(page)).toBe(color)
    await ejes(0, 0, 0, 0)
    await expect.poll(() => tono(page)).toBe('azul')
  }
  for (let i = 0; i < 6; i++) await pulsar(3)
  // La equis escribe la marca en la tarjeta de memoria
  await poner(0)
  await expect.poll(() => tono(page)).toBe('verde')
  await poner()
  await page.waitForTimeout(1000)
  await atajo(4)
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await poner(3)
  await expect.poll(() => tono(page)).toBe('magenta')
  await poner()
  await atajo(5)
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await poner(3)
  await expect.poll(() => tono(page)).toBe('magenta')
  await poner()

  await atajo(9)
  await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible()
  const medidas = await medidasDeLaPartida(page)
  // Los fotogramas pedidos o los que caben en esta máquina
  expect(medidas.at(-1).unaConsola).toBe(true)
  expect(medidas.at(-1).adelantoPedido ?? medidas.at(-1).adelanto).toBe(6)
  expect(medidas.at(-1).adelanto).toBeGreaterThanOrEqual(1)
  expect(medidas.reduce((n, m) => n + m.correcciones, 0)).toBeGreaterThan(8)
  expect(medidas.reduce((n, m) => n + m.desajustes, 0)).toBe(0)
  // Cambiar de disco con la consola por delante, y al seguir el juego continúa
  await page.getByRole('button', { name: /^Disco 1 de 2/ }).click()
  await page.getByRole('radio', { name: 'Disco 2' }).click()
  await expect(page.getByText('Disco 2 puesto')).toBeVisible()
  await page.getByRole('button', { name: /^Disco 2 de 2/ }).click()
  await page.getByRole('radio', { name: 'Disco 1' }).click()
  await expect(page.getByText('Disco 1 puesto')).toBeVisible()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await poner(3)
  await expect.poll(() => tono(page)).toBe('magenta')
  await poner()
  await atajo(9)
  await page.getByRole('button', { name: 'Salir' }).click()
  await expect(page.getByTestId('juego')).toBeHidden({ timeout: 15_000 })
  expect(await registro()).not.toContain('No se pudo adelantar')

  // La tarjeta guardada es la del juego de verdad: desde el principio, rojo, también con la imagen adelantada
  // En la vista de consola (v0.95.0), las opciones salen al mantener pulsado el juego
  await mantener(page, page.getByRole('button', { name: /^Tele/ }), page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }))
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('rojo')
  await page.waitForTimeout(1500)
  expect(await tono(page)).toBe('rojo')
})

test('jugar en la tele: Neo Geo con la imagen adelantada (v0.92.0)', async ({ page }) => {
  const { poner, pulsar, atajo } = await mandoSimulado(page)
  await page.addInitScript(() => {
    localStorage.setItem('puchiemulator-neogeo-pruebas', '1')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), tele: { activo: true, imagenMs: 200, sonidoMs: 0 } }))
  })
  await page.setViewportSize({ width: 874, height: 402 })
  await page.goto('/')
  await selector(page).setInputFiles({ name: 'neogeo.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo-bios.zip')) })
  await expect(page.getByText(/BIOS de Neo Geo guardada/)).toBeVisible()
  await selector(page).setInputFiles({ name: 'beast.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo.zip')) })
  await expect(page.getByText(/Juego añadido a Neo Geo/)).toBeVisible()
  await entrar(page, 'Neo Geo')
  await page.getByRole('button', { name: /^Shadow of the Beast \(Neo Geo demo\), Neo Geo/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('azul')
  const registro = () => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  await expect.poll(registro, { timeout: 15_000 }).toContain('Imagen adelantada para la tele')
  await page.waitForTimeout(1000)
  // La A, el botón de abajo del mando: verde y la marca en la tarjeta de memoria. Varias veces, con doce
  // fotogramas repetidos cada una, y un guardado rápido con su carga
  await poner(0)
  await expect.poll(() => tono(page)).toBe('verde')
  await poner()
  for (let i = 0; i < 6; i++) await pulsar(0)
  await atajo(4)
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await atajo(5)
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible()
  await page.waitForTimeout(1500)
  await atajo(9)
  await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible()
  const medidas = await medidasDeLaPartida(page)
  expect(medidas.at(-1).adelanto).toBe(12)
  expect(medidas.reduce((n, m) => n + m.correcciones, 0)).toBeGreaterThan(8)
  expect(medidas.reduce((n, m) => n + m.desajustes, 0)).toBe(0)
  await page.getByRole('button', { name: 'Salir' }).click()
  await expect(page.getByTestId('juego')).toBeHidden({ timeout: 15_000 })
  await mantener(page, page.getByTestId('biblioteca').getByRole('button', { name: /, Neo Geo/ }), page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }))
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')
})

test('jugar en la tele: la prueba mide el retraso con el mando y lo pone (v0.83.0)', async ({ page }) => {
  await mandoSimulado(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Jugar en la tele/ }).click()
  await page.getByRole('switch', { name: 'Jugar en la tele' }).click()
  await page.getByRole('button', { name: 'Medir el retraso de la tele' }).click()
  await expect(page.getByTestId('pulsaciones')).toHaveText('0 de 10')
  // Quien prueba: pulsa 120 ms después de cada destello, que es lo que tardaría la tele
  await page.evaluate(() => {
    const w = window as unknown as { __pulsados: number[] }
    const circulo = document.querySelector<HTMLElement>('[data-testid="medir-retraso"] .size-24 > div')!
    let antes = false
    const mirar = () => {
      if (!document.contains(circulo)) return
      const blanco = circulo.style.backgroundColor === 'rgb(255, 255, 255)'
      if (blanco && !antes) {
        setTimeout(() => (w.__pulsados = [1]), 120)
        setTimeout(() => (w.__pulsados = []), 250)
      }
      antes = blanco
      requestAnimationFrame(mirar)
    }
    mirar()
  })
  const usar = page.getByRole('button', { name: /^Usar \d+ ms$/ })
  await expect(usar).toBeVisible({ timeout: 20_000 })
  const ms = Number(/\d+/.exec((await usar.textContent())!)![0])
  expect(ms).toBeGreaterThan(105)
  expect(ms).toBeLessThan(175)
  await usar.click()
  await expect(page.getByTestId('medir-retraso')).toBeHidden()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}').tele)).toEqual({ activo: true, imagenMs: ms, sonidoMs: 0 })
})

test('PlayStation: discos que entraron como juegos aparte («CD1», «CD2 2») se juntan desde la biblioteca (v0.50.1)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(90_000)
  await page.goto('/')
  // Dos discos que la app de antes no reconocía como del mismo juego: dos juegos
  for (const f of ['prueba-psx.bin', 'prueba-psx-2.bin']) {
    await selector(page).setInputFiles(rom(f))
    await expect(page.getByText(/añadido/i)).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(500)
  }
  // Con los nombres que traía el usuario
  await page.evaluate(
    () =>
      new Promise<void>((resolver) => {
        const r = indexedDB.open('puchiemulator')
        r.onsuccess = () => {
          const t = r.result.transaction('juegos', 'readwrite')
          const almacen = t.objectStore('juegos')
          const todos = almacen.getAll()
          todos.onsuccess = () => {
            for (const j of todos.result as { nombreFichero: string; nombre: string }[]) {
              const segundo = j.nombreFichero.includes('-2')
              j.nombreFichero = segundo ? 'KOUDELKA CD2 2.bin' : 'KOUDELKA CD1.bin'
              j.nombre = segundo ? 'KOUDELKA CD2 2' : 'KOUDELKA CD1'
              almacen.put(j)
            }
          }
          t.oncomplete = () => resolver()
        }
      }),
  )
  await page.reload()
  await entrar(page, 'PlayStation')
  await expect(page.getByTestId('discos-sueltos')).toContainText('KOUDELKA')
  await page.getByRole('button', { name: 'Juntar los discos' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('KOUDELKA: un disco')
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Juntar', exact: true }).click()
  await expect(page.getByText('Disco juntado con su juego')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('discos-sueltos')).toBeHidden()
  const juegos = await page.evaluate(
    () =>
      new Promise<{ nombre: string; disco?: { discos?: number } }[]>((resolver) => {
        const r = indexedDB.open('puchiemulator')
        r.onsuccess = () => {
          const g = r.result.transaction('juegos').objectStore('juegos').getAll()
          g.onsuccess = () => resolver(g.result)
        }
      }),
  )
  expect(juegos.length).toBe(1)
  expect(juegos[0].disco?.discos).toBe(2)
  expect(juegos[0].nombre).toBe('KOUDELKA')
})

test('Ajustes, Sonido: «Menos retraso», activado por defecto y en el registro al abrir un juego (v0.50.2); «Estirar si el juego va lento», activado (v0.73.0)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Sonido/ }).click()
  await expect(page.getByRole('switch', { name: 'Menos retraso del sonido' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('switch', { name: 'Estirar el sonido si el juego va lento' })).toHaveAttribute('aria-checked', 'true')
  // El procesador de audio (con el estirado) carga y suena en el navegador: con el juego a la mitad de su
  // velocidad, el sonido estirado sigue saliendo sin cortes
  const estirado = await page.evaluate(async () => {
    const sr = 48000
    const c = new OfflineAudioContext(2, sr * 3, sr)
    await c.audioWorklet.addModule('procesador-audio.js')
    const nodo = new AudioWorkletNode(c, 'procesador-audio', { numberOfInputs: 0, outputChannelCount: [2] })
    nodo.connect(c.destination)
    const avisos: number[][] = []
    nodo.port.onmessage = (e) => avisos.push(e.data as number[])
    const tanda = 960
    let enviado = 0
    const mandar = () => {
      const m = new Float32Array(tanda * 2)
      for (let i = 0; i < tanda; i++) m[i * 2] = m[i * 2 + 1] = 0.5 * Math.sin((2 * Math.PI * 440 * (enviado + i)) / sr)
      enviado += tanda
      nodo.port.postMessage({ tipo: 'muestras', muestras: m })
    }
    // Una tanda de 20 ms cada 40 ms: el juego a la mitad de su velocidad
    for (let t = 0; t < 3; t += 0.04) void c.suspend(t).then(() => (mandar(), c.resume()))
    const salida = (await c.startRendering()).getChannelData(0)
    let mayor = 0
    for (let i = sr * 1.5; i < sr * 3; i++) mayor = Math.max(mayor, Math.abs(salida[i] - salida[i - 1]))
    return { estirado: avisos.reduce((t, a) => t + (a[2] ?? 0), 0), mayor }
  })
  expect(estirado.estirado).toBeGreaterThan(0)
  expect(estirado.mayor).toBeLessThan(0.06)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"cola":40')
})

test('PlayStation: trucos por el código del disco, los de juegos de rol primero, y el truco se aplica (v0.51.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(90_000)
  // El código del disco de prueba lo saca el núcleo de su SYSTEM.CNF («PSX.EXE»). El truco cambia la
  // instrucción que elige el color de fondo del programa de prueba (en 0x80010128) para que pinte rojo
  await page.route('**/trucos/psx.json', (r) =>
    r.fulfill({ json: { carpeta: 'Sony - PlayStation', nombres: ['Prueba (USA) (GameShark)', 'Prueba (Spain) (Disc 1) (Game Buster)'], series: { PSXEXE: 'Prueba (Spain)' } } }),
  )
  let pedido = ''
  const cht = 'cheats = 2\n\ncheat0_desc = "Walk Through Walls"\ncheat0_code = "80010000 0000"\ncheat0_enable = false\n\ncheat1_desc = "Max Gil"\ncheat1_code = "80010128 00FF+8001012A 3419"\ncheat1_enable = false\n'
  await page.route('https://raw.githubusercontent.com/libretro/libretro-database/**', (r) => {
    pedido = decodeURIComponent(r.request().url())
    return r.fulfill({ body: cht, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx.chd'))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? ''))
    .toMatch(/Código del disco.*PSXEXE/)

  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  // El de su versión exacta (España), no el americano
  await expect(page.getByText('De «Prueba (Spain) (Disc 1) (Game Buster)».')).toBeVisible()
  expect(pedido).toContain('Prueba (Spain) (Disc 1) (Game Buster).cht')
  // Los de juegos de rol, en su grupo y primero
  await expect(page.getByTestId('trucos-rol')).toContainText('Max Gil')
  await expect(page.getByTestId('trucos-rol')).not.toContainText('Walk Through Walls')
  await page.getByRole('switch', { name: 'Max Gil' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Poner el truco' }).click()
  await expect(page.getByRole('switch', { name: 'Max Gil' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')

  // Apagado (v0.52.1): el núcleo devuelve lo que había antes del truco y el fondo vuelve a azul.
  // Antes, la instrucción cambiada se quedaba en la memoria y seguía en rojo
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await page.getByRole('switch', { name: 'Max Gil' }).click()
  await expect(page.getByRole('switch', { name: 'Max Gil' })).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('azul')

  // Encender y apagar las veces que haga falta, también con otro truco puesto a la vez
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await page.getByRole('switch', { name: 'Max Gil' }).click()
  await page.getByRole('switch', { name: 'Walk Through Walls' }).click()
  await expect(page.getByRole('switch', { name: 'Walk Through Walls' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await page.getByRole('switch', { name: 'Max Gil' }).click()
  await expect(page.getByRole('switch', { name: 'Max Gil' })).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('azul')
})

test('PlayStation: quitar un truco no escribe lo de otro con su condición sin cumplir, y un estado guardado con un truco vuelve limpio sin él (v0.81.21)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  // Como los trucos «en combate» de Xenogears: el segundo solo actúa si el primero ha cambiado la
  // instrucción del color (condición D0) y escribe encima otra cosa (magenta). Al quitar el primero, el
  // núcleo de antes escribía a ciegas lo que tenía guardado del segundo (de cuando estaba el primero) y
  // dejaba una instrucción mezclada: el fondo salía verde en lugar de azul
  await page.route('**/trucos/psx.json', (r) =>
    r.fulfill({ json: { carpeta: 'Sony - PlayStation', nombres: ['Prueba (Spain) (Game Buster)'], series: { PSXEXE: 'Prueba (Spain)' } } }),
  )
  const cht =
    'cheats = 2\n\ncheat0_desc = "Max Gil"\ncheat0_code = "80010128 00FF+8001012A 3419"\ncheat0_enable = false\n\n' +
    'cheat1_desc = "Infinite Ep in battle"\ncheat1_code = "D0010128 00FF+8001012A 3639"\ncheat1_enable = false\n'
  await page.route('https://raw.githubusercontent.com/libretro/libretro-database/**', (r) =>
    r.fulfill({ body: cht, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } }),
  )
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx.chd'))
  await expect(page.getByText(/añadido|ya estaba/i)).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('azul')

  const cambiar = async (nombre: string, activo: boolean, aviso = false) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Trucos/ }).click()
    await page.getByRole('switch', { name: nombre }).click()
    if (aviso) {
      await page.waitForTimeout(500)
      await page.getByRole('alertdialog').getByRole('button', { name: 'Poner el truco' }).click()
    }
    await expect(page.getByRole('switch', { name: nombre })).toHaveAttribute('aria-checked', activo ? 'true' : 'false')
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }

  await cambiar('Max Gil', true, true)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')
  await cambiar('Infinite Ep in battle', true)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('magenta')
  // Fuera el primero: el segundo se queda puesto, pero su condición ya no se cumple y no toca nada
  await cambiar('Max Gil', false)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('azul')
  await page.waitForTimeout(500)
  expect(await tono(page)).toBe('azul')
  await cambiar('Infinite Ep in battle', false)

  // Guardado rápido con el truco puesto: el estado lleva la instrucción cambiada. Al cargarlo sin el
  // truco, el núcleo de antes la dejaba (rojo) y ya no había forma de quitarla
  await cambiar('Max Gil', true)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await cambiar('Max Gil', false)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('azul')
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await page.waitForTimeout(1000)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('azul')
  // Con el truco puesto, el mismo estado sale con el truco, y quitarlo después lo deja limpio
  await cambiar('Max Gil', true)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await page.waitForTimeout(1000)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')
  await cambiar('Max Gil', false)
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('azul')
})

/** El nombre de lo que tiene marcado el mando */
const marcado = (page: Page) => page.evaluate(() => {
  const e = document.querySelector('.foco-mando')
  return (e?.getAttribute('aria-label') ?? e?.textContent ?? '').trim()
})
// Botones de la distribución estándar
const [M_ABAJO, M_DERECHA, M_IZQUIERDA, M_START, M_R1] = [0, 1, 2, 9, 5]
const [C_ARRIBA, C_ABAJO, C_IZQ, C_DER] = [12, 13, 14, 15]

test('mando Bluetooth: moverse por el inicio, la biblioteca y los ajustes, y abrir un juego sin tocar la pantalla (v0.85.0)', async ({ page }) => {
  test.setTimeout(90_000)
  const { pulsar: boton } = await mandoSimulado(page)
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba.gba'), rom('prueba.gb'), rom('prueba.sfc'), rom('prueba.nes')])
  await expect(page.getByText(/juegos añadidos/i)).toBeVisible()
  expect(await marcado(page)).toBe('')

  // La primera pulsación solo marca; después, la cruceta va por las dos columnas de consolas
  await boton(C_ABAJO)
  await expect.poll(() => marcado(page)).toMatch(/, 1 juego$/)
  const primera = await marcado(page)
  await boton(C_DER)
  const segunda = await marcado(page)
  expect(segunda).not.toBe(primera)
  await boton(C_ABAJO)
  const cuarta = await marcado(page)
  expect(cuarta).toMatch(/, 1 juego$/)
  await boton(C_IZQ)
  await boton(C_ARRIBA)
  expect(await marcado(page)).toBe(primera)

  // A la biblioteca de Game Boy Advance: su juego sale ya marcado. X o Y, sus opciones; B las cierra
  for (let i = 0; i < 6 && !(await marcado(page)).startsWith('Game Boy Advance'); i++) await boton([C_DER, C_ABAJO, C_IZQ, C_ARRIBA][i % 4])
  expect(await marcado(page)).toMatch(/^Game Boy Advance, 1 juego/)
  await boton(M_DERECHA)
  await expect(page.getByRole('heading', { name: 'Game Boy Advance' })).toBeVisible()
  await expect.poll(() => marcado(page)).toBe('prueba, Game Boy Advance')
  await boton(M_IZQUIERDA)
  await expect(page.getByRole('dialog').getByText('Añadir a favoritos')).toBeVisible()
  await expect.poll(() => marcado(page)).toBe('Jugar')
  await boton(C_ABAJO)
  await expect.poll(() => marcado(page)).toBe('Añadir a favoritos')
  await boton(M_DERECHA)
  await expect(page.getByText('Añadido a favoritos')).toBeVisible()
  await page.waitForTimeout(500)
  await boton(M_ABAJO)
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect.poll(() => marcado(page)).toBe('prueba, Game Boy Advance')

  // A abre el juego, y lo que siga pulsado no le llega. Select y Start, el menú; Salir vuelve a su biblioteca
  await boton(M_DERECHA)
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
  await expect(page.getByTestId('juego')).toBeVisible()
  await boton(8, M_START)
  await expect(page.getByRole('button', { name: 'Seguir jugando' })).toBeVisible()
  await page.waitForTimeout(500)
  await boton(C_ABAJO)
  for (let i = 0; i < 40 && !/^Salir/.test(await marcado(page)); i++) await boton(C_ABAJO)
  expect(await marcado(page)).toMatch(/^Salir/)
  await boton(M_DERECHA)
  await expect(page.getByRole('heading', { name: 'Game Boy Advance' })).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => marcado(page)).toBe('prueba, Game Boy Advance')

  // B vuelve al inicio, con la consola de antes marcada; arriba, la fila de «Seguir jugando» y la cabecera
  await boton(M_ABAJO)
  await expect(page.getByRole('heading', { name: 'Consolas' })).toBeVisible()
  await expect.poll(() => marcado(page)).toMatch(/^Game Boy Advance, 1 juego/)
  for (let i = 0; i < 6 && !(await marcado(page)).startsWith('Seguir jugando'); i++) await boton(C_ARRIBA)
  expect(await marcado(page)).toBe('Seguir jugando a prueba')
  // El enlace a las propuestas queda de camino (v0.229.0)
  await boton(C_ARRIBA)
  expect(await marcado(page)).toBe('¿A qué juego ahora?')
  // Dentro, X enseña la ficha del juego propuesto y B vuelve a la propuesta y después al inicio (v0.236.0)
  await boton(M_ABAJO + 1)
  await expect.poll(() => marcado(page)).toBe('Jugar')
  await page.waitForTimeout(500)
  await boton(3)
  await expect(page.getByRole('dialog', { name: 'prueba' })).toBeVisible()
  await page.waitForTimeout(500)
  await boton(M_ABAJO)
  await expect(page.getByRole('dialog', { name: 'prueba' })).toHaveCount(0)
  await boton(C_ARRIBA)
  await expect.poll(() => marcado(page)).toMatch(/^GBA *prueba/)
  await boton(M_DERECHA)
  await expect(page.getByRole('dialog', { name: 'prueba' })).toBeVisible()
  await page.waitForTimeout(500)
  await boton(M_ABAJO)
  await expect(page.getByRole('dialog', { name: 'prueba' })).toHaveCount(0)
  await boton(M_ABAJO)
  await expect(page.getByTestId('que-juego')).toHaveCount(0)
  await expect.poll(() => marcado(page)).toBe('¿A qué juego ahora?')
  await boton(C_ARRIBA)
  for (let i = 0; i < 5 && (await marcado(page)) !== 'Ajustes'; i++) await boton(C_DER)
  expect(await marcado(page)).toBe('Ajustes')

  // Ajustes: por la lista, dentro de un apartado y de vuelta con B
  await boton(M_DERECHA)
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible()
  await expect.poll(() => marcado(page)).toMatch(/^Sonido/)
  await boton(M_DERECHA)
  await expect(page.getByRole('heading', { name: 'Sonido' })).toBeVisible()
  await expect.poll(() => marcado(page)).toBe('Sonido')
  // Se quita el sonido: la fila de la lista cambia de nombre y se sigue volviendo a ella
  await boton(M_DERECHA)
  await expect(page.getByRole('switch', { name: 'Sonido', exact: true })).toHaveAttribute('aria-checked', 'false')
  await boton(M_R1)
  await boton(M_ABAJO)
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible()
  await expect.poll(() => marcado(page)).toMatch(/^Sonido/)
  await boton(M_ABAJO)
  await expect(page.getByRole('heading', { name: 'Consolas' })).toBeVisible()

  // «+» no puede abrir Archivos sin un toque: lo dice. Al tocar la pantalla, la marca se va
  await expect.poll(() => marcado(page)).toBe('Ajustes')
  await boton(C_IZQ)
  expect(await marcado(page)).toBe('Añadir juegos')
  await boton(M_DERECHA)
  await expect(page.getByText(/Para elegir un fichero, toca la pantalla/)).toBeVisible()
  await page.mouse.click(200, 700)
  await expect.poll(() => marcado(page)).toBe('')
})

/** Mantiene pulsado un elemento `ms` con el ratón (como el dedo: el gesto va por eventos de puntero) */
/** Mantiene pulsado hasta que sale lo que se espera, como se hace con el dedo. Con un tiempo fijo, en una máquina
 *  lenta se soltaba antes de que la página atendiera al temporizador (v0.87.0) */
async function mantener(page: Page, que: Locator, sale: Locator) {
  const c = (await que.boundingBox())!
  // Cerca de arriba: con una sola consola, su tarjeta es más alta que la pantalla
  await que.hover({ position: { x: c.width / 2, y: Math.min(c.height / 2, 60) } })
  await page.mouse.down()
  await expect(sale).toBeVisible({ timeout: 10_000 })
  await page.mouse.up()
}

test('inicio: al mantener pulsada una carátula salen las opciones del juego, y sus estados lo abren en ese momento (v0.86.0)', async ({ page }) => {
  test.setTimeout(60_000)
  const { pulsar: boton } = await mandoSimulado(page)
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // Un estado en la ranura 2 y se sale
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Estados guardados/ }).click()
  await page.getByRole('button', { name: 'Guardar en la ranura 2' }).click()
  await expect(page.getByText('Guardado en «Ranura 2»')).toBeVisible()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: /^Salir/ }).click()
  await page.getByRole('button', { name: 'Consolas' }).click()

  // En el inicio: el toque normal juega; mantener pulsado abre las opciones y no el juego
  const portada = page.getByRole('button', { name: 'Seguir jugando a prueba' })
  await expect(portada).toBeVisible()
  const hoja = page.getByRole('dialog')
  await mantener(page, portada, hoja.getByText('Seguir donde lo dejé'))
  await expect(page.getByTestId('juego')).toHaveCount(0)
  await page.waitForTimeout(500)
  await hoja.getByText('Añadir a favoritos').click()
  await expect(page.getByText('Añadido a favoritos')).toBeVisible()
  await hoja.getByRole('button', { name: /^Estados guardados/ }).click()
  await page.getByRole('button', { name: /^Ranura 2/ }).click()
  await expect(page.getByTestId('juego')).toBeVisible()
  await expect(page.getByText('Estado cargado')).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Salir/ }).click()
  await page.getByRole('button', { name: 'Consolas' }).click()

  // Con el mando, X o Y hacen lo mismo sobre lo marcado
  await expect(portada).toBeVisible()
  for (let i = 0; i < 6 && (await marcado(page)) !== 'Seguir jugando a prueba'; i++) await boton(C_ARRIBA)
  expect(await marcado(page)).toBe('Seguir jugando a prueba')
  await boton(M_IZQUIERDA)
  await expect(hoja.getByText('Quitar de favoritos')).toBeVisible()
  await page.waitForTimeout(500)
  // Quitar el juego desde aquí, con Deshacer
  await hoja.getByText('Quitar de la biblioteca').click()
  await expect(portada).toHaveCount(0)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(portada).toBeVisible()
  // Una consola, sus opciones; un toque corto sigue abriendo su biblioteca
  await mantener(page, page.getByRole('button', { name: /^Game Boy Advance, 1 juego/ }), hoja.getByText('Poner una foto'))
})

test('la letra de la app sigue el tamaño elegido en el iPhone, sin tocar el juego (v0.86.0)', async ({ page }) => {
  const letra = (q: Locator) => q.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  const nombre = page.getByTestId('biblioteca').getByText('prueba', { exact: true }).last()
  const normal = await letra(nombre)
  // El iPhone, a su tamaño más grande sin accesibilidad (23 puntos en lugar de 17)
  await page.evaluate(() => localStorage.setItem('puchiemulator-letra', '23'))
  await page.reload()
  await page.getByRole('button', { name: /^Game Boy Advance, 1 juego/ }).click()
  expect(await letra(nombre)).toBeCloseTo(normal * 1.35, 1)
  // Nada se sale por los lados
  const sobra = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(await sobra()).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  // El botón A, como siempre: 22 puntos por su escala
  const a = await letra(page.getByTestId('mando').getByRole('button', { name: 'A', exact: true }))
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Salir/ }).click()
  await page.getByRole('button', { name: 'Consolas' }).click()
  // En Ajustes, Aspecto, se puede quitar
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /^Aspecto/ }).click()
  await page.getByRole('switch', { name: 'Tamaño de letra del iPhone' }).click()
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--letra-iphone'))).toBe('')
  await page.goto('/')
  await page.getByRole('button', { name: /^Game Boy Advance, 1 juego/ }).click()
  expect(await letra(nombre)).toBeCloseTo(normal, 1)
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  expect(await letra(page.getByTestId('mando').getByRole('button', { name: 'A', exact: true }))).toBe(a)
})

/**
 * Trucos con el motor de la app (v0.84.0): poner uno (el fondo del programa de prueba sale de la memoria y
 * el truco lo cambia a rojo), quitarlo y ver que vuelve lo de antes, y lo mismo con un estado guardado con él
 */
async function probarTruco(page: Page, nombre: string, leer: () => Promise<string> = () => tono(page), sin = 'azul', con = 'rojo', aviso = true) {
  await expect.poll(leer, { timeout: 25_000 }).toBe(sin)
  const cambiar = async (activo: boolean, aviso = false) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Trucos/ }).click()
    await page.getByRole('switch', { name: nombre }).click()
    if (aviso) {
      await page.waitForTimeout(500)
      await page.getByRole('alertdialog').getByRole('button', { name: 'Poner el truco' }).click()
    }
    await expect(page.getByRole('switch', { name: nombre })).toHaveAttribute('aria-checked', activo ? 'true' : 'false')
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect.poll(leer, { timeout: 30_000 }).toBe(activo ? con : sin)
  }
  const cargar = async (color: string) => {
    await page.getByRole('button', { name: 'Cargar rápido' }).click()
    await page.waitForTimeout(700)
    await expect.poll(leer, { timeout: 15_000 }).toBe(color)
  }
  await cambiar(true, aviso)
  await cambiar(false)
  // Guardado con el truco puesto: sin él, el estado vuelve limpio; con él, sigue puesto y se quita bien
  await cambiar(true)
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await cambiar(false)
  await cargar(sin)
  await cambiar(true)
  await cargar(con)
  await cambiar(false)
  // Un estado de antes de poner el truco, cargado con él puesto: el truco se pone y, al quitarlo, vuelve lo
  // de ese estado (v0.94.1)
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await cambiar(true)
  await cargar(con)
  await cambiar(false)
  await cargar(sin)
}

/** El fichero de trucos que descarga la app, de mentira; devuelve la dirección que ha pedido */
async function ponerFicheroTrucos(page: Page, sistema: string, indice: object, texto: string): Promise<() => string> {
  let pedido = ''
  await page.route(`**/trucos/${sistema}.json`, (r) => r.fulfill({ json: indice }))
  await page.route('https://raw.githubusercontent.com/**', (r) => {
    pedido = decodeURIComponent(r.request().url())
    return r.fulfill({ body: texto, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } })
  })
  return () => pedido
}
const unCht = (...trucos: [string, string][]) => `cheats = ${trucos.length}\n\n${trucos.map(([n, c], i) => `cheat${i}_desc = "${n}"\ncheat${i}_code = "${c}"\ncheat${i}_enable = false\n`).join('\n')}`

/**
 * Las consolas con trucos con programa (v0.181.0): el truco cambia una instrucción del juego, que es lo más delicado, porque lo que la app
 * tenga traducido de ahí deja de valer al ponerlo y al quitarlo
 */
async function colorEn(page: Page, x: number, y: number): Promise<[number, number, number]> {
  return page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]: number[]) => {
    const t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const g = t.getContext('2d')!
    g.drawImage(c, 0, 0)
    const d = g.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data
    return [d[0], d[1], d[2]] as [number, number, number]
  }, [x, y])
}
/** «apagado» es el gris de los cuadros de los programas de prueba; «rojo», el mismo con el rojo al máximo */
async function gris(page: Page, x: number, y: number): Promise<string> {
  const [r, g, b] = await colorEn(page, x, y)
  return r > 180 && g < 100 && b < 100 ? 'rojo' : Math.abs(r - g) < 12 && Math.abs(g - b) < 12 && r < 100 ? 'apagado' : `otro (${r}, ${g}, ${b})`
}

for (const c of [
  {
    consola: 'PlayStation 2', sistema: 'ps2', ficheros: ['prueba-ps2.iso'],
    indice: { carpeta: 'ps2', nombres: ['Prueba (USA)', 'Prueba (Europe)'], ficheros: ['c/SLUS-00001_00000000', 'c/SLES-99999_6566EC8F'] },
    texto: 'gametitle=Prueba\n[Cuadro rojo]\npatch=1,EE,201010B0,extended,800000FF\n\n[Otro fondo]\npatch=1,EE,20100098,extended,3C0A8000\n',
    pedido: 'pcsx2_cheats_collection/main/cheats/SLES-99999_6566EC8F.pnach', titulo: 'Prueba (Europe)',
  },
  {
    consola: 'GameCube', sistema: 'gc', ficheros: ['prueba-gc.iso'],
    indice: { carpeta: 'gc', nombres: ['Prueba (Europe)', 'Prueba (USA)'], ficheros: ['ZPCP99', 'ZPCE99'] },
    texto: '# ZPCE99 - Prueba\n[ActionReplay]\n$Cuadros rojos\n040052C8 3FA0FF40\n[Gecko]\n$Con código nuevo [Autor]\nC20052C8 00000001\n3FA0FF40 00000000\n',
    pedido: 'Data/Sys/GameSettings/ZPC', titulo: 'Prueba',
  },
  {
    consola: 'PSP', sistema: 'psp', ficheros: ['prueba-psp.iso'],
    indice: { carpeta: 'Sony - PlayStation Portable', nombres: ['Prueba [ULUS-00000]', 'Prueba [PUCH-00001]'] },
    texto: unCht(['Fondo azul', '_L 0x2000504C 0x3C02FFC0']),
    pedido: 'Prueba [PUCH-00001].cht', titulo: 'Prueba [PUCH-00001]',
  },
  {
    consola: 'Dreamcast', sistema: 'dc', ficheros: ['prueba-dc.gdi', 'prueba-dc-01.bin', 'prueba-dc-02.raw', 'prueba-dc-03.bin'],
    indice: { carpeta: 'Sega - Dreamcast', nombres: ['Prueba (USA)', 'Prueba (Europe)'], series: { T00000N: 'Prueba (Europe)' } },
    texto: unCht(['Fondo rojo', '02011FEC+FFC00000']),
    pedido: 'Prueba (Europe).cht', titulo: 'Prueba (Europe)',
  },
]) {
  test(`${c.consola}: trucos de la versión del disco, que se quitan y no se quedan en los estados (v0.181.0)`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(180_000)
    const pedido = await ponerFicheroTrucos(page, c.sistema, c.indice, c.texto)
    await page.goto('/')
    await selector(page).setInputFiles(c.ficheros.map(rom))
    await expect(page.getByText(`Juego añadido a ${c.consola}`)).toBeVisible({ timeout: 20_000 })
    await entrar(page, c.consola)
    await page.getByRole('button', { name: new RegExp(`^${c.ficheros[0].replace(/\.\w+$/, '')}, `) }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).toMatch(/Rendimiento|Código del disco|Arranque de GameCube/)
    const leer = c.sistema === 'gc' ? () => gris(page, 60 / 640, 240 / 480) : () => tono(page, c.sistema === 'ps2' ? undefined : [0.02, 0.98])
    const [sin, con] = c.sistema === 'ps2' ? ['verde', 'rojo'] : c.sistema === 'dc' ? ['azul', 'rojo'] : c.sistema === 'psp' ? ['rojo', 'azul'] : ['apagado', 'rojo']
    await expect.poll(leer, { timeout: 40_000 }).toBe(sin)
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Trucos/ }).click()
    await expect(page.getByText(`De «${c.titulo}`)).toBeVisible()
    expect(pedido()).toContain(c.pedido)
    const nombres = await page.getByTestId('trucos').getByRole('switch').evaluateAll((l) => l.map((x) => x.getAttribute('aria-label')!))
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await probarTruco(page, nombres[0], leer, sin, con)
    // Una instrucción del bucle principal en PlayStation 2, y código nuevo al que salta el juego (Gecko, C2) en GameCube
    const azul = async () => ((await colorEn(page, 0.02, 0.98))[2] > 90 ? 'con azul' : 'sin azul')
    if (nombres[1]) await probarTruco(page, nombres[1], c.sistema === 'ps2' ? azul : leer, c.sistema === 'ps2' ? 'con azul' : sin, c.sistema === 'ps2' ? 'sin azul' : con, false)
  })
}

// Sin el código traducido lo hace todo el intérprete de Dolphin, que lee de la caché de instrucciones de la consola: ahí se quedaba lo de
// antes del truco, y con el código traducido tardaba en notarse lo que la app en volver a traducirlo (v0.183.0)
test('GameCube: un truco que cambia una instrucción se nota también sin el código traducido (v0.183.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, ultimaCopia: Date.now(), traductorGc: false })))
  await ponerFicheroTrucos(page, 'gc', { carpeta: 'gc', nombres: ['Prueba (USA)'], ficheros: ['ZPCE99'] }, '[ActionReplay]\n$Cuadros rojos\n040052C8 3FA0FF40\n')
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-gc.iso'))
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc, / }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const leer = () => gris(page, 60 / 640, 240 / 480)
  await expect.poll(leer, { timeout: 40_000 }).toBe('apagado')
  const cambiar = async (primera: boolean) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Trucos/ }).click()
    await page.getByRole('switch', { name: 'Cuadros rojos' }).click()
    if (primera) {
      await page.waitForTimeout(500)
      await page.getByRole('alertdialog').getByRole('button', { name: 'Poner el truco' }).click()
    }
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  await cambiar(true)
  await expect.poll(leer, { timeout: 20_000 }).toBe('rojo')
  await cambiar(false)
  await expect.poll(leer, { timeout: 20_000 }).toBe('apagado')
})

test('Nintendo 64: trucos de la región y la revisión del cartucho, que se quitan y no se quedan en los estados (v0.84.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const pedido = await ponerFicheroTrucos(
    page,
    'n64',
    { carpeta: 'Nintendo - Nintendo 64', nombres: ['Prueba (Europe)', 'Prueba (USA) (Rev 1)', 'Prueba (USA)'] },
    unCht(['Fondo rojo', '81201002 F801'], ['Con el botón del cartucho', '89201002 F801'], ['Valor por elegir', '81201002 ????']),
  )
  await page.goto('/')
  await anadir(page, 'prueba.z64')
  await page.getByRole('button', { name: /^prueba, Nintendo 64/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await expect(page.getByText('De «Prueba (USA)».')).toBeVisible()
  expect(pedido()).toContain('/cht/Nintendo - Nintendo 64/Prueba (USA).cht')
  // Los que no se pueden poner no salen
  await expect(page.getByRole('switch', { name: 'Fondo rojo' })).toBeVisible()
  await expect(page.getByText('Con el botón del cartucho')).toHaveCount(0)
  await expect(page.getByText('Valor por elegir')).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await probarTruco(page, 'Fondo rojo')
})

test('Saturn: trucos por el código del disco, que se quitan y no se quedan en los estados (v0.84.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  const pedido = await ponerFicheroTrucos(
    page,
    'saturn',
    { carpeta: 'Sega - Saturn', nombres: ['Otra Prueba (Europe)', 'Otra Prueba (USA)'], series: { T00000: 'Otra Prueba (USA)' } },
    unCht(['Master Code', 'F6000914 C305+B6002800 0000'], ['Fondo rojo', 'F6000914 C305+16080016+001F']),
  )
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba-saturn.cue'), rom('prueba-saturn.bin')])
  await expect(page.getByText('Juego añadido a Saturn')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'Saturn')
  await page.getByRole('button', { name: /prueba-saturn, Saturn/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect.poll(() => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).toMatch(/Código del disco/)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await expect(page.getByText('De «Otra Prueba (USA)».')).toBeVisible()
  expect(pedido()).toContain('/cht/Sega - Saturn/Otra Prueba (USA).cht')
  await expect(page.getByText('Master Code')).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await probarTruco(page, 'Fondo rojo')
})

test('Mega CD: trucos de la región del disco, que se quitan y no se quedan en los estados (v0.84.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  await ponerFicheroTrucos(page, 'mcd', { carpeta: 'Sega - Mega-CD - Sega CD', nombres: ['Prueba-mcd (Japan)', 'Prueba-mcd (USA)'] }, unCht(['Fondo rojo', 'FF1000:000E']))
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^BIOS/ }).click()
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('bios-mcd-U').click()])
  await fc.setFiles({ name: 'bios_CD_U.bin', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-mcd-bios.bin')) })
  await expect(page.getByText(/BIOS de Estados Unidos añadida/)).toBeVisible()
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba-mcd.cue'), rom('prueba-mcd.bin'), rom('prueba-mcd-musica.bin')])
  await expect(page.getByText('Juego añadido a Mega CD')).toBeVisible({ timeout: 15_000 })
  await entrar(page, 'Mega CD')
  await page.getByRole('button', { name: /prueba-mcd, Mega CD/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await expect(page.getByText('De «Prueba-mcd (USA)».')).toBeVisible()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await probarTruco(page, 'Fondo rojo')
})

test('Neo Geo: trucos de FinalBurn Neo por el romset, que se quitan y no se quedan en los estados (v0.84.0)', async ({ page }) => {
  test.setTimeout(120_000)
  const pedido = await ponerFicheroTrucos(
    page,
    'neogeo',
    { carpeta: 'FBNeo-cheats', nombres: ['beast', 'mslug'] },
    'cheat "Fondo rojo"\r\ndefault 0\r\n0 "Disabled"\r\n1 "Enabled", 0, 0x100000, 0x0F, 0, 0x100001, 0x00\r\n\r\ncheat "Arma"\r\n0 "Disabled"\r\n1 "Laser", 0, 0x100010, 0x01\r\n2 "Shotgun", 0, 0x100010, 0x02\r\n',
  )
  await page.addInitScript(() => localStorage.setItem('puchiemulator-neogeo-pruebas', '1'))
  await page.goto('/')
  await selector(page).setInputFiles({ name: 'neogeo.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo-bios.zip')) })
  await expect(page.getByText(/BIOS de Neo Geo guardada/)).toBeVisible()
  await selector(page).setInputFiles({ name: 'beast.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo.zip')) })
  await expect(page.getByText(/Juego añadido a Neo Geo/)).toBeVisible()
  await entrar(page, 'Neo Geo')
  await page.getByRole('button', { name: /^Shadow of the Beast \(Neo Geo demo\), Neo Geo/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Trucos/ }).click()
  await expect(page.getByText(/^De «Shadow of the Beast/)).toBeVisible()
  expect(pedido()).toBe('https://raw.githubusercontent.com/finalburnneo/FBNeo-cheats/master/cheats/beast.ini')
  await expect(page.getByRole('switch', { name: 'Arma: Shotgun' })).toBeVisible()
  await expect(page.getByText(/archivo público de FinalBurn Neo/)).toBeVisible()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await probarTruco(page, 'Fondo rojo')
})

test('Neo Geo: BIOS desde la biblioteca, juego por el nombre del ZIP, A, B, C y D en arco y la tarjeta de memoria se guarda (v0.53.0)', async ({ page }) => {
  // La BIOS y el juego de prueba son propios: van también a la carpeta de romsets modificados del núcleo,
  // que no mira su contenido (solo nombres y tamaños)
  await page.addInitScript(() => localStorage.setItem('puchiemulator-neogeo-pruebas', '1'))
  await page.goto('/')
  const juego = readFileSync(rom('prueba-neogeo.zip'))
  // Un ZIP de Neo Geo con un nombre que el núcleo no conoce no se añade, y lo dice
  await selector(page).setInputFiles({ name: 'mi juego.zip', mimeType: 'application/zip', buffer: juego })
  await expect(page.getByText(/tiene que llamarse como el juego, por ejemplo mslug\.zip/)).toBeVisible()
  await page.getByRole('button', { name: 'Vale' }).click()
  // Con su nombre, sí: sale con el nombre completo del juego
  await selector(page).setInputFiles({ name: 'beast.zip', mimeType: 'application/zip', buffer: juego })
  await expect(page.getByText(/Juego añadido a Neo Geo/)).toBeVisible()
  await entrar(page, 'Neo Geo')
  const boton = page.getByRole('button', { name: /^Shadow of the Beast \(Neo Geo demo\), Neo Geo/ }).first()
  // Sin BIOS no se puede abrir, y lo dice
  await boton.click()
  await expect(page.getByText(/Falta la BIOS de Neo Geo/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: /Volver|Salir|Cerrar/ }).first().click()

  // La BIOS, elegida con «+» como un juego más, se guarda como BIOS
  await page.locator('.capa:not(.fondo)').getByTestId('selector').setInputFiles({ name: 'neogeo.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo-bios.zip')) })
  await expect(page.getByText(/BIOS de Neo Geo guardada/)).toBeVisible()
  await page.getByRole('button', { name: /^Shadow of the Beast \(Neo Geo demo\), Neo Geo/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'recreativa')

  // A, B, C y D en arco, subiendo hacia la derecha; sin L ni R
  const mando = page.getByTestId('mando')
  const caja = async (n: string) => (await mando.getByRole('button', { name: n, exact: true }).boundingBox())!
  const [a, b, c, d] = [await caja('A'), await caja('B'), await caja('C'), await caja('D')]
  expect(a.x).toBeLessThan(b.x)
  expect(b.x).toBeLessThan(c.x)
  expect(c.x).toBeLessThan(d.x)
  expect(d.y).toBeLessThan(c.y)
  expect(c.y).toBeLessThan(b.y)
  expect(b.y).toBeLessThan(a.y)
  await expect(mando.getByRole('button', { name: 'L', exact: true })).toHaveCount(0)
  // v0.53.1: en vertical, de unos 59 puntos (antes 44, «muy pequeños») y sin pisarse entre ellos. Se mide
  // cuando la disposición ya está quieta: justo al abrir, el recuadro aún se coloca
  const separados = async () => {
    const cajas = [await caja('A'), await caja('B'), await caja('C'), await caja('D')]
    const centro = (x: { x: number; y: number; width: number }) => [x.x + x.width / 2, x.y + x.width / 2]
    const huecos = cajas.slice(1).map((q, i) => {
      const [[px, py], [qx, qy]] = [centro(cajas[i]), centro(q)]
      return Math.hypot(px - qx, py - qy) - cajas[i].width
    })
    return Math.min(...cajas.map((x) => x.width)) > 55 && huecos.every((h) => h >= 0)
  }
  await expect.poll(separados).toBe(true)

  // Azul al arrancar; con A, verde y la marca en la tarjeta de memoria
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('azul')
  await pulsar(page, 'A')
  await expect.poll(() => tono(page)).toBe('verde')
  await page.mouse.up()
  await page.waitForTimeout(1500)

  // La tarjeta de memoria se guarda con la partida: desde el principio, rojo
  await page.reload()
  await entrar(page, 'Neo Geo')
  await page.getByRole('button', { name: /Opciones de/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
  await expect.poll(() => tono(page), { timeout: 10_000 }).toBe('rojo')
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? ''))
    .toMatch(/Juego abierto.{0,40}neogeo/)
  // Estados: guardar y cargar rápido
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible()
  await expect.poll(() => tono(page)).toBe('rojo')
})

test('Neo Geo: palanca de recreativa por juego, con las direcciones de la cruceta y el centro donde se apoya el pulgar (v0.82.1)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('puchiemulator-neogeo-pruebas', '1')
    // Los botones que la página manda al hilo del motor
    const w = window as unknown as { mascaras: number[] }
    w.mascaras = []
    const original = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, ...a: Parameters<typeof original>) {
      for (const x of Object.values((a[0] ?? {}) as object).flat()) if (x && typeof x === 'object' && 'mascara' in x) w.mascaras.push((x as { mascara: number }).mascara)
      return original.apply(this, a)
    } as typeof original
  })
  await page.goto('/')
  await selector(page).setInputFiles({ name: 'neogeo.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo-bios.zip')) })
  await expect(page.getByText(/BIOS de Neo Geo guardada/)).toBeVisible()
  await selector(page).setInputFiles({ name: 'beast.zip', mimeType: 'application/zip', buffer: readFileSync(rom('prueba-neogeo.zip')) })
  await expect(page.getByText(/Juego añadido a Neo Geo/)).toBeVisible()
  await entrar(page, 'Neo Geo')
  await page.getByRole('button', { name: /^Shadow of the Beast \(Neo Geo demo\), Neo Geo/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 15_000 })
  await expect(page.getByLabel('Cruceta')).toBeVisible()
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: 'Palanca de recreativa' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  const palanca = page.getByTestId('palanca')
  await expect(palanca).toBeVisible()
  await expect(page.getByLabel('Cruceta')).toHaveCount(0)
  const c = (await palanca.boundingBox())!
  // El pulgar se apoya algo descentrado: ahí está el centro. Arriba 16, abajo 32, izquierda 64, derecha 128
  const [x, y] = [c.x + c.width * 0.65, c.y + c.height * 0.4]
  const r = c.width / 2
  const ultima = () => page.evaluate(() => (window as unknown as { mascaras: number[] }).mascaras.at(-1))
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (const [dx, dy, m] of [[0.6, 0, 1 << 7], [0.5, 0.5, (1 << 7) | (1 << 5)], [0, 0.6, 1 << 5], [-0.6, 0, 1 << 6], [0, -0.6, 1 << 4], [0, 0, 0]]) {
    await page.mouse.move(x + dx * r, y + dy * r, { steps: 3 })
    await expect.poll(ultima, `${dx}, ${dy}`).toBe(m)
  }
  await page.mouse.move(x + 0.6 * r, y)
  await expect.poll(ultima).toBe(1 << 7)
  await page.mouse.up()
  await expect.poll(ultima).toBe(0)
})

test('PlayStation 2 en la app: código reescrito, redondeo como la consola, dibujos repetidos saltados y sus ajustes por juego (v0.59.4)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(240_000)
  await page.goto('/')
  const abierto = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  const abrir = async (nombre: string) => {
    await page.getByRole('button', { name: new RegExp(`^${nombre}, PlayStation 2`) }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  }
  const salir = async () => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
    await expect(page.getByRole('heading', { name: 'PlayStation 2' })).toBeVisible()
  }
  // Los cinco discos de una vez: cada disco de PS2 es un juego
  const discos = ['codigo', 'redondeo', 'redondeo-vu', 'carga', 'texturas'].map((n) => `prueba-ps2-${n}`)
  await selector(page).setInputFiles(discos.map((n) => rom(`${n}.iso`)))
  await entrar(page, 'PlayStation 2')
  for (const n of discos) await expect(page.getByRole('button', { name: new RegExp(`^${n}, PlayStation 2`) })).toBeVisible({ timeout: 30_000 })

  // Código que el juego reescribe (v0.58.3): se vuelve a traducir y el centro sale verde
  await abrir('prueba-ps2-codigo')
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  expect(await abierto()).toContain('"play-redondeo":"si","play-redondeo-vu":"no","play-filtro-gl":"si","play-dibujado":"si","play-lotes":"si","play-traductor":"si","play-traductor-vu":"si","play-resolucion":"1","play-imagenes":"auto","play-esperas-iop":"si","play-en-linea":"si","play-esperas-ee":"si"}')
  // Las esperas del IOP y del EE, activadas; los dos ajustes en pruebas que cerraban la app, quitados (v0.73.0)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await expect(page.getByRole('switch', { name: 'Saltar las esperas del IOP' })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Saltar las esperas del EE' })).toBeChecked()
  await expect(page.getByRole('switch', { name: /en pruebas/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await salir()
  // Con los dibujos repetidos saltados (por defecto): 1.500 dibujos por imagen y los lotes con textura se ven bien
  for (const n of ['prueba-ps2-carga', 'prueba-ps2-texturas']) {
    await abrir(n)
    await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
    await salir()
  }
  // Redondeo como la consola, por defecto (v0.59.2); la geometría (microprogramas), no
  await abrir('prueba-ps2-redondeo')
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await salir()
  await abrir('prueba-ps2-redondeo-vu')
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('rojo')

  // Activarla en el menú del juego lo reabre en el mismo punto; al reiniciar, el programa vuelve a hacer
  // las cuentas, ya con la geometría redondeada
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Redondear también la geometría' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(abierto, { timeout: 30_000 }).toContain('"play-redondeo-vu":"si"')
  expect(await abierto()).toContain('"reabierto":true')
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Reiniciar' }).click()
  // La confirmación ignora los toques del primer medio segundo (guía de usabilidad)
  await expect(page.getByText('¿Reiniciar el juego?')).toBeVisible()
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Reiniciar', exact: true }).last().click()
  await expect(page.getByText('¿Reiniciar el juego?')).toBeHidden()
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await salir()

  // Sin redondear como la consola, las cuentas salen como al más cercano (rojo); la geometría ya no se ofrece
  await abrir('prueba-ps2-redondeo')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Redondear como la consola' }).click()
  await expect(page.getByRole('switch', { name: 'Redondear también la geometría' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(abierto, { timeout: 30_000 }).toContain('"play-redondeo":"no"')
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Reiniciar' }).click()
  // La confirmación ignora los toques del primer medio segundo (guía de usabilidad)
  await expect(page.getByText('¿Reiniciar el juego?')).toBeVisible()
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Reiniciar', exact: true }).last().click()
  await expect(page.getByText('¿Reiniciar el juego?')).toBeHidden()
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('rojo')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

for (const propio of [true, false]) test(`PlayStation 2: ${propio ? 'el código traducido por la app (v0.96.0)' : 'el código más usado se junta en lotes (v0.62.0)'}, y si el juego lo reescribe se usa el nuevo`, async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  // Con el traductor de Play!: el propio (v0.96.0) no usa los lotes ni las funciones en línea
  if (!propio) await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, traductorPs2: false }))
  })
  await page.goto('/')
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await selector(page).setInputFiles(rom('prueba-ps2-lote.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-lote, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // A los 10 s: la función que se llama 100 veces por imagen ya está en un lote, y aún no se ha reescrito
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"bloquesLotes":')
  const r = JSON.parse(await rendimiento())
  if (propio) {
    expect(r.detalle.trRegiones).toBeGreaterThan(0)
    expect(r.detalle.trPct).toBeGreaterThan(50)
    expect(r.detalle.bloquesLotes).toBe(0)
  } else {
    expect(r.detalle.bloquesLotes).toBeGreaterThan(0)
    expect(r.detalle.lotes).toBeGreaterThan(0)
    expect(r.detalle.trPct).toBeUndefined()
    // El bloque que más se repite, con su código (v0.63.0). Con el traductor propio sale de las porciones que se
    // acaban con el juego trabajando, y este disco casi siempre espera
    expect(r.detalle.calienteDir).toMatch(/^[0-9a-f]{8}$/)
    expect(r.detalle.calientePct).toBeGreaterThan(0)
    expect(r.detalle.calienteCodigo).toMatch(/^([0-9a-f]{8} ){7}[0-9a-f]{8}$/)
  }
  expect(await tono(page)).toBe('verde')
  // El disco la reescribe a las 900 imágenes con el procesador y a las 960 por DMA: se espera a que pasen
  const segundos = Math.max(0, (1060 - r.juegoSeg * r.segundos) / Math.max(r.juegoSeg, 1)) + 2
  await page.waitForTimeout(Math.min(segundos, 60) * 1000)
  expect(await tono(page)).toBe('verde')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
  // Desde la v0.67.0, el IOP también junta su código en lotes (aquí, el poco que ejecuta el disco de prueba)
  const final = JSON.parse(await rendimiento())
  expect(typeof final.detalle.bloquesLotesIop).toBe('number')
  if (propio) expect(final.detalle.trPct).toBeGreaterThan(50)
  if (!propio) return
  // Al volver a abrirlo donde se dejó, ya se sabe qué código se usa: se traduce antes de empezar (v0.115.0)
  expect(final.detalle.trSabidos).toBe(0)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByTestId('juego')).toHaveCount(0)
  await page.getByRole('button', { name: /^prueba-ps2-lote, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Con el juego ya abierto: la última medida de la partida anterior se apunta después de cerrarla
  await expect.poll(() => page.evaluate(() => (localStorage.getItem('puchiemulator-registro') ?? '').split('"Juego abierto"').length)).toBe(3)
  await page.evaluate(() => localStorage.removeItem('puchiemulator-registro'))
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"trSabidos":')
  const otra = JSON.parse(await rendimiento())
  expect(otra.detalle.trSabidos).toBeGreaterThan(0)
  expect(otra.detalle.trAdelantadas).toBeGreaterThan(0)
  expect(await tono(page)).toBe('verde')
})

test('PlayStation 2: lo dibujado que se usa como textura con otro ancho se copia a la memoria; sin copiarlo, sale negro (v0.60.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  const abierto = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await selector(page).setInputFiles(rom('prueba-ps2-dibujado.iso'))
  await entrar(page, 'PlayStation 2')
  const juego = page.getByRole('button', { name: /^prueba-ps2-dibujado, PlayStation 2/ })
  await juego.click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Por defecto se copia: el cuadrado del centro (la zona pintada de verde, leída como textura) sale verde
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  expect(await abierto()).toContain('"play-dibujado":"si"')
  // El registro lo cuenta: texturas en lo dibujado y copias a la memoria, cada imagen
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"texDibujadas":')
  const r = JSON.parse(await rendimiento())
  expect(r.detalle.texDibujadas).toBeGreaterThan(0)
  expect(r.detalle.lecturas).toBeGreaterThan(0)
  expect(r.detalle.dibujadoApagado).toBeUndefined()
  // Qué texturas son (v0.60.1): del mismo formato que lo dibujado (32 bits), 256 de ancho sobre una zona de 128
  expect(r.detalle).toMatchObject({ dibOtroFormato: 0, dibTextura: 4, dibFramebuffer: 2 })
  expect(r.detalle.dibMismoFormato).toBeGreaterThan(0)
  // Sonido en bloques de unos 20 ms (v0.61.0). Con los de 100 ms de Play!, la cola se vaciaba entre bloques
  // (cortes y sonido metálico en Half-Life)
  expect(r.detalle.msSonido).toBeGreaterThan(10)
  expect(r.detalle.msSonido).toBeLessThan(45)
  // El código va traducido por la app (v0.96.0): los bloques y los lotes de Play! no se usan
  expect(r.detalle.trRegiones).toBeGreaterThan(0)
  expect(r.detalle.bloquesFotograma).toBeUndefined()
  expect(r.detalle.bloquesLotes).toBe(0)
  // Dónde se va el tiempo del procesador (v0.62.1)
  for (const k of ['msEe', 'msEeResto', 'msIop', 'msSpu']) expect(typeof r.detalle[k]).toBe('number')
  // Con un disco tan pequeño puede salir 0: se mide una vez de cada 64, sin lo que tarda la propia medida (v0.138.0)
  expect(r.detalle.msEe).toBeGreaterThanOrEqual(0)
  // Dentro del resto (v0.63.0): VU0, VU1 y transferencias
  for (const k of ['msVu0', 'msVu1Ee', 'msDma']) expect(typeof r.detalle[k]).toBe('number')
  // Capturar fotograma (v0.61.0): el volcado de la GS, para reproducirlo fuera; se guarda con un toque
  await page.getByRole('button', { name: 'Menú' }).click()
  const descarga = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Capturar fotograma' }).click()
  await page.getByRole('button', { name: 'Guardar', exact: true }).click({ timeout: 20_000 })
  const volcado = await descarga
  expect(volcado.suggestedFilename()).toMatch(/^PuchiEmulator-fotograma-[\d-]+\.zip$/)
  const rutaVolcado = test.info().outputPath('volcado.zip')
  await volcado.saveAs(rutaVolcado)
  // Play! lo comprime con zstd: solo se miran los nombres
  const nombres: string[] = []
  unzipSync(readFileSync(rutaVolcado), { filter: (f) => (nombres.push(f.name), false) })
  expect(nombres).toContain('init/gsram')
  expect(nombres).toContain('init/gsregs')
  expect(nombres.some((n) => n.startsWith('packet_registerwrites_'))).toBe(true)
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')

  // Guardar y cargar un estado: lo dibujado va en él, y al cargarlo sigue verde
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')

  // Sin copiarlo, Play! lee la textura de la memoria de la consola, que la tarjeta gráfica no ha tocado: negro
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Copiar lo dibujado' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(abierto, { timeout: 30_000 }).toContain('"play-dibujado":"no"')
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Se reabre en el mismo punto, con la memoria de la consola que ya tenía lo copiado: se reinicia
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Reiniciar' }).click()
  await expect(page.getByText('¿Reiniciar el juego?')).toBeVisible()
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Reiniciar', exact: true }).last().click()
  await expect(page.getByText('¿Reiniciar el juego?')).toBeHidden()
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('negro')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: una textura que es lo dibujado se recorta en su última fila, sin truncar el límite (v0.63.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-recorte.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-recorte, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // El cuadrado lee filas de más abajo que la textura: la consola da la última (verde). Play! truncaba el
  // límite con lo dibujado en una textura de 1024 filas y leía la fila 120 (roja): la sombra de Rayman 2
  // estirada en una raya y las rayas del haz de luz de Kingdom Hearts
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

for (const propio of [true, false]) test(`PlayStation 2: ${propio ? 'los microprogramas de la VU1 traducidos por la app (v0.97.0) dejan bien las banderas MAC, y el que lee el estado lo sigue haciendo Play!' : 'la VU1 sin banderas vuelve a traducir con ellas cuando llega un microprograma que las lee, también el estado (v0.65.0 y v0.66.0)'}, y el registro mide la VU1 y el IOP`, async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  if (!propio) await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, traductorVuPs2: false }))
  })
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-banderas.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-banderas, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // El primer microprograma no lee las banderas (se traduce sin ellas); el segundo resta y lee el signo con
  // FMAND, y el tercero lee el estado con FSAND (signo y signo acumulado). Si no se volviera a traducir con
  // banderas, o sin las acumuladas, el cuadrado saldría rojo
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"vu1Bloques":')
  const r = JSON.parse(await rendimiento())
  expect(r.detalle.vu1SinBanderas).toBe(0)
  if (propio) {
    expect(r.detalle.vuNuevos).toBeGreaterThan(0)
    expect(r.detalle.vuPropios).toBeGreaterThanOrEqual(1)
  } else expect(r.detalle.vuPropios).toBeUndefined()
  // El IOP no ejecuta nada mientras no tiene trabajo (v0.138.0)
  expect(r.detalle.iopBloques).toBeGreaterThanOrEqual(0)
  // El microprograma A va en cada imagen
  expect(r.detalle.vu1Programas).toBeGreaterThanOrEqual(1)
  expect(r.detalle.vu1Ciclos).toBeGreaterThan(0)
  // La captura de fotograma graba también los microprogramas de la VU1, en «puchi_vu1»
  await page.getByRole('button', { name: 'Menú' }).click()
  const descarga = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Capturar fotograma' }).click()
  await page.getByRole('button', { name: 'Guardar', exact: true }).click({ timeout: 20_000 })
  const rutaVolcado = test.info().outputPath('volcado.zip')
  await (await descarga).saveAs(rutaVolcado)
  const nombres: string[] = []
  unzipSync(readFileSync(rutaVolcado), { filter: (f) => (nombres.push(f.name), false) })
  expect(nombres).toContain('puchi_vu1')
  // Desde la v0.66.0, también la memoria del EE y las muestras de bloques del EE y del IOP
  expect(nombres).toContain('puchi_ee_ram')
  expect(nombres).toContain('puchi_muestras')
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

// Los trucos de memoria de Need for Speed: Most Wanted, Burnout 3 y Gran Turismo 4 (v0.131.0). El cuadrado del centro va en
// franjas, cada una verde solo si su truco sale bien: con la v0.130.0, casi todas rojas o negras
for (const caso of [
  { disco: 'prueba-ps2-bytes', que: 'los bytes que un juego cambia de sitio (el verde o la profundidad, al alfa) y un alfa de más de 0x80', medidas: ['barajas', 'alfaCambios'] },
  { disco: 'prueba-ps2-memoria', que: 'una paleta dibujada, una imagen dentro de otra, un borrado con la profundidad, una profundidad copiada y la curva de color', medidas: ['puntosMemoria', 'paletasDibujadas', 'columnas', 'rellenos', 'curvas', 'pasosZ'] },
  // Los reflejos y los brillos de Burnout 3 (v0.138.0)
  { disco: 'prueba-ps2-mitades', que: 'una profundidad y una imagen borradas a medias, y la columna de otra', medidas: ['columnas', 'rellenos', 'mitades', 'columnasPasadas'] },
  // Los jugadores de NBA Street Vol. 2 (v0.170.0): con la v0.169.0, la franja de abajo salía roja
  { disco: 'prueba-ps2-pareja', que: 'el brillo que mira el alfa del dibujo anterior, sin copiar la imagen', medidas: ['parejas'] },
  // La imagen final de Manhunt 2 (v0.172.0): con la v0.171.0, dos lecturas de la tarjeta gráfica por página y la mitad sin pasar
  // por la curva
  { disco: 'prueba-ps2-curva-suma', que: 'la imagen que pasa por una tabla de colores por canal, y una textura de una fila de páginas de una imagen de otro ancho', medidas: ['curvas', 'ventanas'], sinLecturas: true },
  // Los menús de Berserk (v0.173.0): con la v0.172.0, cada letra subía la hoja entera
  { disco: 'prueba-ps2-letras', que: 'una hoja de letras que cambia con cada una, sin volver a subirla', medidas: ['zonasLetra'], pocasTexturas: 100 },
  // Los trozos rosas de Berserk (v0.173.0): con la v0.172.0, la primera franja salía roja
  { disco: 'prueba-ps2-solo-altos', que: 'el alfa de la imagen escrito aparte y letreros vacíos, sin tocar el color', medidas: [] },
  // El marcador de Berserk (v0.176.0): con la v0.175.0, la primera franja salía roja
  { disco: 'prueba-ps2-alfa-fila', que: 'iconos guardados en el alfa de una imagen, con el alfa escrito en un trozo', medidas: [] },
  // El vídeo de los menús de Burnout 3 después de una carrera (v0.170.0)
  { disco: 'prueba-ps2-video', que: 'una textura que se sube una y otra vez al sitio de una imagen vieja', medidas: ['subidasDirectas'] },
  // El suelo de X-Men Origins: Wolverine (v0.167.0): con la v0.166.0, la mitad de abajo de cada franja salía roja
  { disco: 'prueba-ps2-media-z', que: 'la profundidad borrada a la vez como profundidad y como color, cada mitad de una forma', medidas: ['mitades'] },
  // Con la v0.138.0, tres de las cuatro franjas salían rojas o negras
  { disco: 'prueba-ps2-columnas', que: 'imágenes que se reparten una columna de páginas, con cada página de la que la dibujó la última', medidas: ['columnasPasadas'] },
  // Las texturas y las paletas que guarda Burnout 3 al lado del brillo (v0.146.0)
  { disco: 'prueba-ps2-huecos', que: 'texturas y paletas en el hueco de una imagen, sin leer de la tarjeta gráfica lo que ya está en la memoria', medidas: ['lecturasDeMas'] },
  // Los niveles del mar de Jak and Daxter (v0.147.0): con la v0.146.0, cada uno se leía de la tarjeta gráfica
  { disco: 'prueba-ps2-trozos', que: 'texturas dibujadas que empiezan a mitad de una página, sin leerlas de la tarjeta gráfica', medidas: ['ventanas'], sinLecturas: true },
  // Las letras de Jak and Daxter (v0.148.0): hasta la v0.147.0, sus menús salían vacíos
  { disco: 'prueba-ps2-copia', que: 'copias dentro de la memoria de la GS entre dos formatos', medidas: [] },
]) {
  for (const escala of ['1', '1.25', '1.75']) {
    test(`PlayStation 2: ${caso.que}, a x${escala.replace('.', ',')} (v0.131.0)`, async ({ page, browserName }) => {
      test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
      test.setTimeout(120_000)
      await page.addInitScript((escala) => {
        const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
        localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, resolucionPs2: escala }))
      }, escala)
      await page.goto('/')
      const rendimiento = () =>
        page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
      await selector(page).setInputFiles(rom(`${caso.disco}.iso`))
      await entrar(page, 'PlayStation 2')
      await page.getByRole('button', { name: new RegExp(`^${caso.disco}, PlayStation 2`) }).click()
      await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
      // Los puntos del cuadrado que no son verdes, de una rejilla de 20 x 40
      const malos = () =>
        page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
          const t = document.createElement('canvas')
          t.width = c.width
          t.height = c.height
          const g = t.getContext('2d')!
          g.drawImage(c, 0, 0)
          let n = 0
          for (let i = 0; i < 800; i++) {
            const x = (242 + ((i % 20) * 156) / 19) / 640
            const y = (146 + (Math.floor(i / 20) * 156) / 39) / 448
            const [r, v, a] = g.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data
            if (r > 70 || v < 180 || a > 70) n++
          }
          return n
        })
      await expect.poll(malos, { timeout: 20_000 }).toBe(0)
      await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"glLotes":')
      const detalle = JSON.parse(await rendimiento()).detalle
      for (const m of caso.medidas) expect(detalle[m], m).toBeGreaterThan(0)
      if ('sinLecturas' in caso) expect(detalle.lecturas ?? 0).toBe(0)
      if ('pocasTexturas' in caso) expect(detalle.texSubidas ?? 0).toBeLessThan(caso.pocasTexturas!)
      expect(await malos()).toBe(0)
      expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
    })
  }
}

// Los niveles de detalle de las texturas y las imágenes entrelazadas en su sitio (v0.145.0), sin mejora y con FSR. Con la
// v0.144.0, los niveles salían en cuadros de un punto, verdes y rojos, y la imagen entrelazada saltaba media línea en cada una
for (const mejora of ['no', 'nitida'])
  for (const disco of ['prueba-ps2-niveles', 'prueba-ps2-campos'])
    test(`PlayStation 2: ${disco === 'prueba-ps2-niveles' ? 'las texturas con sus niveles de detalle' : 'la imagen entrelazada no vibra'}, ${mejora === 'no' ? 'sin mejora' : 'con FSR'} (v0.145.0)`, async ({ page, browserName }) => {
      test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
      test.setTimeout(120_000)
      await page.addInitScript((mejoraImagen) => {
        const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
        localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, mejoraImagen }))
      }, mejora)
      await page.goto('/')
      const rendimiento = () =>
        page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').at(-1) ?? '')
      await selector(page).setInputFiles(rom(`${disco}.iso`))
      await entrar(page, 'PlayStation 2')
      await page.getByRole('button', { name: new RegExp(`^${disco}, PlayStation 2`) }).click()
      await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
      // Lo que se aparta del verde apagado el peor punto de cada franja, o lo que cambia el verde de una rampa entre imágenes
      const medida = () =>
        page.getByTestId('pantalla').evaluate(async (c: HTMLCanvasElement, niveles) => {
          const g = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d', { willReadFrequently: true })!
          const punto = (x: number, y: number) => g.getImageData(Math.floor((c.width * x) / 640), Math.floor((c.height * y) / 448), 1, 1).data
          g.drawImage(c, 0, 0)
          if (niveles) {
            let peor = 0
            for (let franja = 0; franja < 4; franja++)
              for (let i = 0; i < 40; i++) {
                const [r, v, a] = punto(260 + i * 3.1, 150 + franja * 40 + (i % 7) * 4)
                peor = Math.max(peor, Math.abs(r - 128), Math.abs(v - 128), a)
              }
            return peor
          }
          let menos = 255
          let mas = 0
          for (let i = 0; i < 40; i++) {
            await new Promise((s) => requestAnimationFrame(s))
            g.drawImage(c, 0, 0)
            const v = punto(320, 154 + 60)[1]
            menos = Math.min(menos, v)
            mas = Math.max(mas, v)
          }
          return mas > 40 ? mas - menos : 255
        }, disco === 'prueba-ps2-niveles')
      await expect.poll(medida, { timeout: 25_000 }).toBeLessThan(disco === 'prueba-ps2-niveles' ? 8 : 5)
      await expect.poll(rendimiento, { timeout: 25_000 }).toContain(disco === 'prueba-ps2-niveles' ? '"conNiveles":' : '"mediasLineas":')
      expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
    })

// La geometría de la VU1 lee una raíz justo en el ciclo en que cambia (v0.133.0), como el reflejo de los coches de Burnout 3
for (const propio of [true, false])
  test(`PlayStation 2: ${propio ? 'el traductor de la app' : 'Play!'} da el resultado de las raíces de la VU1 en su ciclo, y el disco llega leído por adelantado (v0.133.0)`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(120_000)
    if (!propio) await page.addInitScript(() => {
      const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
      localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, traductorVuPs2: false }))
    })
    await page.goto('/')
    // El lector del disco comparte memoria con la consola: con la app aislada, como desde la segunda vez que se abre
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
    await selector(page).setInputFiles(rom('prueba-ps2-efu.iso'))
    await entrar(page, 'PlayStation 2')
    await page.getByRole('button', { name: /^prueba-ps2-efu, PlayStation 2/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
    await expect.poll(async () => (await deRegistro(page, 'Rendimiento')).length, { timeout: 25_000 }).toBeGreaterThan(0)
    const { detalle } = (await deRegistro(page, 'Rendimiento')).pop()!
    expect(detalle.discoVia).toBe('acceso')
    expect(detalle.discoTrozos).toBeGreaterThan(0)
    // Nunca ha tenido que leer la consola
    expect(detalle.discoPropias).toBeUndefined()
  })

test('PlayStation 2: pack de texturas en HD de PCSX2, con una actualización encima, apagado y quitado (v0.133.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-hd.zip'))
  await expect(page.getByText(/es un pack de texturas de PlayStation 2: añade antes su juego/)).toBeVisible({ timeout: 20_000 })
  await selector(page).setInputFiles(rom('prueba-ps2-hd.iso'))
  await expect(page.getByText('Juego añadido a PlayStation 2')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PlayStation 2')
  const opciones = async () => page.getByRole('button', { name: /Opciones de/ }).first().click()
  await opciones()
  const elegir = async (fichero: string, boton: string | RegExp = 'Añadir un pack (.zip, .rar o .7z)') => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: boton }).click()])
    await c.setFiles(rom(fichero))
  }
  // Un .zip con otra cosa no vale
  await elegir('prueba.zip')
  await expect(page.getByText(/no es un pack de texturas de PlayStation 2/)).toBeVisible({ timeout: 20_000 })
  await elegir('prueba-ps2-hd.zip')
  await expect(page.getByText('Pack añadido: se verá al abrir el juego')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('texturas-hd').getByText(/^11 imágenes, /)).toBeVisible()
  await page.getByRole('button', { name: /^(Jugar|Seguir donde lo dejé)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  expect((await deRegistro(page, 'Juego abierto')).pop()).toMatchObject({ sistema: 'ps2', texturas: 'ajustadas', imagenesHd: 11 })

  // Los doce cuadros del disco (scripts/ps2_texturas.py), por la mitad izquierda y la derecha
  const cuadros = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      const nombre = (r: number, v: number, a: number) => (Math.max(r, v, a) - Math.min(r, v, a) < 40 && r < 150 ? 'gris' : [r, v, a].map((x) => (x > 130 ? '1' : '0')).join(''))
      return Array.from({ length: 12 }, (_, n) =>
        [0.25, 0.75].map((f) => {
          const [r, v, a] = g.getImageData(Math.floor(((40 + (n % 4) * 150 + 110 * f) / 640) * c.width), Math.floor(((40 + Math.floor(n / 4) * 135 + 55) / 448) * c.height), 1, 1).data
          return nombre(r, v, a)
        }).join(' '),
      )
    })
  const HD = ['100 010', '001 110', '111 101', '011 100', '010 001', '110 011', '101 111', '100 001', '010 101', '011 110']
  // El penúltimo es transparente por la derecha: se ve el fondo. El último no está en el pack
  const conPack = async (primero = HD[0]) => {
    const c = await cuadros()
    return [c.slice(0, 10), c[10].split(' ')[0], c[11]].flat().join('|') === [primero, ...HD.slice(1), '100', 'gris gris'].join('|')
  }
  await expect.poll(() => conPack(), { timeout: 60_000 }).toBe(true)
  await expect.poll(async () => (await deRegistro(page, 'Rendimiento')).pop()?.detalle, { timeout: 40_000 }).toMatchObject({ hdPuestas: 11, hdPendientes: 0, hdNoLleva: 1 })
  const { detalle } = (await deRegistro(page, 'Rendimiento')).pop()!
  expect(detalle.hdFallo).toBeUndefined()
  expect(detalle.hdDibujos).toBeGreaterThan(0)

  // Más resolución, también con ellas, y sin ellas
  const pantalla = async (grupo: string, cual: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: grupo }).getByRole('radio', { name: cual, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  await pantalla('Resolución de PlayStation 2', 'x1,75')
  await page.waitForTimeout(1500)
  await expect.poll(() => conPack(), { timeout: 20_000 }).toBe(true)
  await pantalla('Texturas en HD', 'Sin ellas')
  await expect.poll(async () => (await cuadros()).every((c, i) => i === 10 || c === 'gris gris'), { timeout: 60_000 }).toBe(true)
  await pantalla('Texturas en HD', 'Completas')
  await expect.poll(() => conPack(), { timeout: 60_000 }).toBe(true)
  await page.waitForTimeout(1200)

  // Una actualización del pack, encima: solo cambia la que lleva
  await page.reload()
  await entrar(page, 'PlayStation 2')
  await opciones()
  await elegir('prueba-ps2-hd-2.zip', /^(Cambiar|Añadir otro|Añadir).*pack/)
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Añadir encima' }).click()
  await expect(page.getByText('Pack añadido: se verá al abrir el juego')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('texturas-hd').getByText(/^11 imágenes, /)).toBeVisible()
  await page.getByRole('button', { name: /^(Jugar|Seguir donde lo dejé)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => conPack('001 111'), { timeout: 60_000 }).toBe(true)
  await page.waitForTimeout(1200)

  // Al quitarlo se borran los dos ficheros y el juego sigue con sus texturas
  await page.reload()
  await entrar(page, 'PlayStation 2')
  await opciones()
  await page.getByRole('button', { name: 'Quitar el pack' }).click()
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByText('Pack quitado')).toBeVisible()
  const packs = await page.evaluate(async () => {
    type Carpeta = { entries(): AsyncIterable<[string, FileSystemDirectoryHandle]> }
    const discos = await (await navigator.storage.getDirectory()).getDirectoryHandle('discos')
    const n: string[] = []
    for await (const [, d] of (discos as unknown as Carpeta).entries()) for await (const [x] of (d as unknown as Carpeta).entries()) n.push(x)
    return n.filter((x) => x.startsWith('texturas'))
  })
  expect(packs).toEqual([])
  await page.getByRole('button', { name: /^(Jugar|Seguir donde lo dejé)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => (await cuadros()).every((c, i) => i === 10 || c === 'gris gris'), { timeout: 60_000 }).toBe(true)
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

// Con el dibujo en el hilo del motor y en el suyo: el buzón de las texturas pasa de uno a otro
for (const dosHilosGc of [false, true])
  test(`GameCube: pack de texturas en HD de Dolphin, ${dosHilosGc ? 'con el dibujo en otro hilo' : 'con otra resolución, un estado guardado y quitado'} (v0.134.0)`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(180_000)
    await page.addInitScript((dosHilosGc) => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), dosHilosGc })), dosHilosGc)
    await page.goto('/')
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
    await page.reload()
    await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 20_000 }).toBe(true)
    await selector(page).setInputFiles(rom('prueba-gc.iso'))
    await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
    // Con «+», la app lo reconoce y sabe a qué juego va
    await selector(page).setInputFiles(rom('prueba-gc-hd.zip'))
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: 'Poner las texturas', exact: true }).click()
    await entrar(page, 'GameCube')
    const opciones = () => page.getByRole('button', { name: /Opciones de/ }).first().click()
    await opciones()
    await expect(page.getByTestId('texturas-hd').getByText(/^1 imagen, /)).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
    expect((await deRegistro(page, 'Juego abierto')).pop()).toMatchObject({ sistema: 'gc', texturas: 'ajustadas', imagenesHd: 1 })

    // El cuadro de la textura del disco, por la izquierda y la derecha, y uno de los que no la usan
    const colores = () =>
      page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
        const t = document.createElement('canvas')
        t.width = c.width
        t.height = c.height
        const g = t.getContext('2d')!
        g.drawImage(c, 0, 0)
        return [[480, 80], [480, 160], [560, 80], [80, 80]].map(([x, y]) => [...g.getImageData(Math.floor((c.width * x) / 640), Math.floor((c.height * y) / 480), 1, 1).data.slice(0, 3)].map((v) => (v > 130 ? '1' : '0')).join('')).join(' ')
      })
    const HD = '001 001 110 100'
    await expect.poll(colores, { timeout: 60_000 }).toBe(HD)
    await expect.poll(async () => (await deRegistro(page, 'Rendimiento')).pop()?.detalle, { timeout: 40_000 }).toMatchObject({ hdPuestas: 1, hdPendientes: 0 })
    expect((await deRegistro(page, 'Rendimiento')).pop()!.detalle.hdFallo).toBeUndefined()
    if (dosHilosGc) return

    const pantalla = async (grupo: string, cual: string) => {
      await page.getByRole('button', { name: 'Menú' }).click()
      await page.getByRole('button', { name: /^Pantalla/ }).click()
      await page.getByRole('radiogroup', { name: grupo }).getByRole('radio', { name: cual, exact: true }).click()
      await page.getByRole('button', { name: 'Volver al menú' }).click()
      await page.getByRole('button', { name: 'Seguir jugando' }).click()
    }
    await pantalla('Resolución de GameCube', 'x1,5')
    await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => c.width), { timeout: 30_000 }).toBe(960)
    await expect.poll(colores, { timeout: 20_000 }).toBe(HD)
    // El estado lleva las texturas del juego: al cargarlo vuelven las del pack
    await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
    await page.waitForTimeout(3000)
    await page.getByRole('button', { name: 'Cargar rápido', exact: true }).click()
    await page.waitForTimeout(1500)
    await expect.poll(colores, { timeout: 20_000 }).toBe(HD)
    // Sin ellas, y al quitar el pack, las del juego
    await pantalla('Texturas en HD', 'Sin ellas')
    await expect.poll(colores, { timeout: 60_000 }).not.toBe(HD)
    await expect.poll(colores, { timeout: 60_000 }).toMatch(/^011 .* 100$/)
    await page.waitForTimeout(1200)
    await page.reload()
    await entrar(page, 'GameCube')
    await opciones()
    await page.getByRole('button', { name: 'Quitar el pack' }).click()
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: 'Quitar', exact: true }).click()
    await expect(page.getByText('Pack quitado')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
  })

test('PlayStation 2: las mezclas de la GS dan lo que dice la cuenta, también al multiplicar por más de 1 (v0.131.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-mezclas.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-mezclas, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // Un cuadro de 16 x 16 por mezcla, ((A - B) * C >> 7) + D, y valor de FIX (los de _ps2_mezclas en scripts/roms_prueba.py)
  const cuadros = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const g = t.getContext('2d')!
    g.drawImage(c, 0, 0)
    return Array.from({ length: 243 }, (_, n) => [...g.getImageData(Math.floor((((n % 40) * 16 + 8) / 640) * c.width), Math.floor(((Math.floor(n / 40) * 16 + 24) / 448) * c.height), 1, 1).data.subarray(0, 3)])
  })
  const [encima, debajo] = [[0x60, 0x90, 0x20, 0x60], [0x30, 0x50, 0xa0, 0x40]]
  const NOMBRES = ['Cs', 'Cd', '0']
  const mal: string[] = []
  cuadros.forEach((q, n) => {
    const [a, b, c, d] = [Math.floor((n % 81) / 27), Math.floor((n % 27) / 9), Math.floor((n % 9) / 3), n % 3]
    const fix = [0x40, 0x80, 0xff][Math.floor(n / 81)]
    const por = [encima[3], debajo[3], fix][c]
    // Las que en WebGL harían falta dos dibujos: el color del dibujo o el de debajo, por más de 1. Ningún juego visto las usa
    const porDos = (a === 0 && d === 0 && b !== 0) || (a === 1 && b === 0 && d === 1)
    const masDeUno = c === 2 && fix > 0x80 && ((a === 0 && b === 1 && d === 1) || (a === 1 && b === 0) || (a === 1 && b === 2 && d !== 2) || (a === 2 && b === 1 && d === 0))
    if (porDos || masDeUno) return
    const bien = q.every((v, i) => {
      const color = [encima[i], debajo[i], 0]
      return Math.abs(Math.max(0, Math.min(255, (((color[a] - color[b]) * por) >> 7) + color[d])) - v) <= 2
    })
    if (!bien) mal.push(`(${NOMBRES[a]} - ${NOMBRES[b]}) * ${['As', 'Ad', `0x${fix.toString(16)}`][c]} + ${NOMBRES[d]}: ${q}`)
  })
  expect(mal).toEqual([])
})

for (const [disco, titulo] of [
  ['prueba-ps2-capas', 'juntar las capas de muchos objetos deja la misma imagen que hacerlas de una en una (v0.135.0)'],
  ['prueba-ps2-vanas', 'las capas se juntan también si la pantalla estuvo puesta como profundidad y con pruebas de alfa que no quitan nada (v0.146.0)'],
])
  test(`PlayStation 2: ${titulo}`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(120_000)
    await page.goto('/')
    await selector(page).setInputFiles(rom(`${disco}.iso`))
    await entrar(page, 'PlayStation 2')
    await page.getByRole('button', { name: new RegExp(`^${disco}, PlayStation 2`) }).click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
    const cuadros = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return Array.from({ length: 280 }, (_, n) => [...g.getImageData(Math.floor((((n % 40) * 16 + 8) / 640) * c.width), Math.floor(((Math.floor(n / 40) * 16 + 24) / 448) * c.height), 1, 1).data.subarray(0, 3)])
    })
    // Los dibujos de cada fila, de uno en uno (PS2_CAPAS en scripts/roms_prueba.py)
    const CAPAS = ['b1 s1 z1 b2 s2 z2', 'b2 s2 z2 b1 s1 z1', 'b1 s1 s1 b1 s1 s1', 'b1 s1 h3 s3 b2 s2', 'b1 s1 s1 m2 s2 s2', 'b1 s1 s1 t2 s2 s2', 'b1 s1 s1 s1 s1 s1 b2 s2']
    const mal: string[] = []
    cuadros.forEach((sale, n) => {
      let color = [0, 0, 0]
      let z = 0
      CAPAS[Math.floor(n / 40)].split(' ').forEach((dibujo, k) => {
        const c = [(n * 5 + k * 37) & 127, (n * 11 + k * 53) & 127, (n * 3 + k * 71) & 127]
        const que = dibujo[0]
        const lejos = Number(dibujo[1])
        if (que === 'h' || lejos < z) return
        if (que === 'b') color = c
        else if (que === 'm') color = [c[0], color[1], color[2]]
        else color = c.map((v, i) => Math.min(255, (((que === 't' ? v - color[i] : v) * 0x40) >> 7) + color[i]))
        if (que !== 's') z = Math.max(z, lejos)
      })
      if (sale.some((v, i) => Math.abs(v - color[i]) > 3)) mal.push(`fila ${Math.floor(n / 40)}, columna ${n % 40}: ${sale}, y toca ${color}`)
    })
    expect(mal).toEqual([])
    const rendimiento = () =>
      page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
    await expect.poll(rendimiento, { timeout: 25_000 }).toMatch(/"glCapas":[1-9]/)
  })

test('PlayStation 2: los sombreadores que ha usado un juego se preparan al abrirlo la vez siguiente (v0.147.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-montones.iso'))
  await entrar(page, 'PlayStation 2')
  const ultima = async () => {
    const x = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? ''))
    return { veces: x.length, detalle: x.length ? JSON.parse(x[x.length - 1]).detalle : {} }
  }
  const jugar = async (veces: number) => {
    await page.getByRole('button', { name: /^prueba-ps2-montones, PlayStation 2/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
    await expect.poll(async () => (await ultima()).veces, { timeout: 25_000 }).toBeGreaterThan(veces)
    const { veces: ahora, detalle } = await ultima()
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Salir/ }).click()
    await expect(page.getByTestId('pantalla')).toBeHidden({ timeout: 20_000 })
    return { ahora, detalle }
  }
  const antes = await jugar(0)
  expect(antes.detalle.sombUsados).toBeGreaterThan(3)
  expect(antes.detalle.sombPedidos).toBeUndefined()
  const { detalle } = await jugar(antes.ahora)
  expect(detalle.sombPedidos).toBe(antes.detalle.sombUsados)
  expect(detalle.sombPrevios).toBe(detalle.sombUsados)
  expect(detalle.sombPendientes).toBe(0)
})

test('PlayStation 2: pintar por montones los dibujos opacos de cada textura deja la misma imagen que hacerlos de uno en uno (v0.147.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-montones.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-montones, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  const cuadros = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const g = t.getContext('2d')!
    g.drawImage(c, 0, 0)
    return Array.from({ length: 280 }, (_, n) => [...g.getImageData(Math.floor((((n % 40) * 16 + 8) / 640) * c.width), Math.floor(((Math.floor(n / 40) * 16 + 24) / 448) * c.height), 1, 1).data.subarray(0, 3)])
  })
  // Los dibujos de cada fila, de uno en uno (PS2_MONTONES y PS2_COLORES en scripts/roms_prueba.py)
  const FILAS = ['oa1 ob2 oc3', 'oc3 ob2 oa1', 'oa1 ob1 oa1 oc1', 'oa2 kh3 kb1 kc3', 'oa1 fd3 fb2 oc3', 'pa1 pb1 pa1 pd1', 'oa1 mb2 tc2 od1 oe2']
  const COLORES = [0x802040, 0x208060, 0x604080, 0x408020, 0x708010, 0x107080, 0x808080, 0x404040]
  const mal: string[] = []
  cuadros.forEach((sale, n) => {
    let color = [0, 0, 0]
    let z = 0
    for (const dibujo of FILAS[Math.floor(n / 40)].split(' ')) {
      const [que, textura] = dibujo
      const lejos = Number(dibujo[2])
      const t = COLORES[textura === 'h' ? 7 : (textura.charCodeAt(0) - 97 + n) % 7]
      const luz = 0x40 + (n % 3) * 0x20
      const c = [t & 255, (t >> 8) & 255, (t >> 16) & 255].map((v) => (v * luz) >> 7)
      const sinAlfa = textura === 'h'
      if (lejos < z || (que === 'k' && sinAlfa)) continue
      if (que === 't') color = c.map((v, i) => (((v - color[i]) * 0x40) >> 7) + color[i])
      else if (que === 'm') color = [c[0], color[1], color[2]]
      else color = c
      if (que !== 't' && !(que === 'f' && sinAlfa)) z = lejos
    }
    if (sale.some((v, i) => Math.abs(v - color[i]) > 3)) mal.push(`fila ${Math.floor(n / 40)}, columna ${n % 40}: ${sale}, y toca ${color}`)
  })
  expect(mal).toEqual([])
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await expect.poll(rendimiento, { timeout: 25_000 }).toMatch(/"glMontones":[1-9]/)
})

test('PlayStation 2: hacer de una vez las copias de la imagen de muchos dibujos deja la misma imagen (v0.138.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-esperas.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-esperas, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  const cuadros = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const g = t.getContext('2d')!
    g.drawImage(c, 0, 0)
    return Array.from({ length: 280 }, (_, n) => [...g.getImageData(Math.floor((((n % 40) * 16 + 8) / 640) * c.width), Math.floor(((Math.floor(n / 40) * 16 + 24) / 448) * c.height), 1, 1).data.subarray(0, 3)])
  })
  // Los dibujos de cada fila, de uno en uno (PS2_ESPERAS en scripts/roms_prueba.py)
  const CASOS = ['b8 n4 n8', 'b4 o8 o4', 'b8 n4 b8 n4', 'b4 d4 o8 d4', 'b8 n4 o8 n8 o4', 'b4 b8 n8 n4 o4', 'b8 o4 n4 d8 n8']
  const mal: string[] = []
  cuadros.forEach((sale, n) => {
    let color = [0, 0, 0]
    let alfa = 4
    CASOS[Math.floor(n / 40)].split(' ').forEach((dibujo, k) => {
      const c = [(n * 5 + k * 37) & 127, (n * 11 + k * 53) & 127, (n * 3 + k * 71) & 127]
      const que = dibujo[0]
      if (que === 'n' ? alfa !== 8 : que !== 'b' && alfa === 8) return
      color = que === 'd' ? c.map((v, i) => Math.min(255, ((v * alfa) >> 3) + color[i])) : c
      alfa = Number(dibujo[1])
    })
    if (sale.some((v, i) => Math.abs(v - color[i]) > 3)) mal.push(`fila ${Math.floor(n / 40)}, columna ${n % 40}: ${sale}, y toca ${color}`)
  })
  expect(mal).toEqual([])
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  // Son 640 dibujos con prueba de alfa de destino, y cada copia de la imagen corta la pasada
  await expect.poll(rendimiento, { timeout: 25_000 }).toMatch(/"glPasadas":\d{1,2}[,.}]/)
  // La entrega por partes (v0.151.0): una imagen de cada 32, lo que tardan las órdenes, la tarjeta gráfica y la imagen
  await expect.poll(rendimiento, { timeout: 50_000 }).toMatch(/"entregaPartes":"[\d.]+\/[\d.]+\/[\d.]+"/)
  // Y lo que tarda en mandarse cada imagen a la página y en darse las órdenes de WebGL de los lotes (v0.152.0)
  expect(await rendimiento()).toMatch(/"enviarMs":[\d.]+/)
  expect(await rendimiento()).toMatch(/"msGl":[\d.]+/)
})

test('PlayStation 2: juntar lo que se dibuja a la vez en varias imágenes deja lo mismo que hacerlo en su orden (v0.138.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-apartes.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-apartes, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // Dos puntos de cada cuadro: arriba a la izquierda y abajo a la derecha
  const cuadros = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const g = t.getContext('2d')!
    g.drawImage(c, 0, 0)
    const punto = (n: number, d: number) =>
      [...g.getImageData(Math.floor((((n % 40) * 16 + d) / 640) * c.width), Math.floor(((Math.floor(n / 40) * 16 + 16 + d) / 448) * c.height), 1, 1).data.subarray(0, 3)]
    return Array.from({ length: 200 }, (_, n) => [punto(n, 4), punto(n, 12)])
  })
  // Los colores de cada fila (_ps2_apartes en scripts/roms_prueba.py)
  const color = (n: number, k: number) => [(n * 5 + k * 37) & 127, (n * 11 + k * 53) & 127, (n * 3 + k * 71) & 127]
  const mal: string[] = []
  cuadros.forEach((sale, n) => {
    const fila = Math.floor(n / 40)
    const toca = fila < 3 ? [color(n % 40, fila), color(n % 40, fila)] : [color(n, 0), color(n, 1)]
    if (sale.some((p, i) => p.some((v, j) => Math.abs(v - toca[i][j]) > 3))) mal.push(`fila ${fila}, columna ${n % 40}: ${sale.join(' y ')}, y toca ${toca.join(' y ')}`)
  })
  expect(mal).toEqual([])
})

for (const caso of [
  // Shin Megami Tensei: Nocturne sube la profundidad del escenario a mitad de imagen; Play! no la escribía
  { disco: 'prueba-ps2-profundidad', medida: 'profundidades', que: 'la profundidad que sube el procesador se usa al dibujar', version: 'v0.68.0' },
  // y marca la sombra en el alfa de la imagen para oscurecerla después; WebGL no deja leer lo dibujado. Desde la
  // v0.69.0, también con el alfa a 0x40, que no cuenta como marcado: con la v0.68.0, el halo gris del protagonista
  { disco: 'prueba-ps2-alfa-destino', medida: 'alfaDestino', que: 'la prueba de alfa de destino solo deja dibujar donde toca', version: 'v0.68.0' },
  // Tales of the Abyss lee la profundidad dibujada como textura para su profundidad de campo; Play! no la pasaba a la
  // memoria de la GS y todo salía desenfocado por igual
  { disco: 'prueba-ps2-profundidad-leida', medida: 'profundidadLeida', que: 'la profundidad dibujada pasa a la memoria cuando el juego la lee como textura', version: 'v0.78.0' },
  // El alfa de la imagen como índice de una paleta (Yakuza): WebGL no tiene TEXTURE_SWIZZLE y se leía el rojo
  { disco: 'prueba-ps2-alfa-indice', medida: 'glLotes', que: 'el alfa de lo dibujado vale como índice de una paleta', version: 'v0.98.0' },
  // Dos dibujos que solo cambian en qué hacer si falla la prueba de alfa: Play! usaba con el segundo lo del primero
  { disco: 'prueba-ps2-alfa-fallo', medida: 'glLotes', que: 'qué hacer si falla la prueba de alfa cambia de un dibujo al siguiente', version: 'v0.129.0' },
  // Burnout 3: Takedown lee la imagen dibujada en 32 bits como una textura de 24 para llevarla a la pantalla: se mezclaba su
  // alfa y salía transparente, con la pantalla en negro
  { disco: 'prueba-ps2-alfa-24', medida: 'glLotes', que: 'una imagen leída como textura de 24 bits no lleva su alfa', version: 'v0.130.0' },
  // Need for Speed: Most Wanted usa la misma profundidad en 24 bits y en 16, con texturas en la mitad que sobra: cada
  // textura la pedía de vuelta y se quedaba en una imagen por segundo
  { disco: 'prueba-ps2-formatos-z', medida: 'glLotes', sin: 'profundidadLeida', que: 'la profundidad cambia de formato y no pisa las texturas que tiene detrás', version: 'v0.130.0' },
  // Jak and Daxter cuenta las sombras en el alfa de la imagen, leyéndola como textura: las caras de delante suman uno y las
  // de detrás lo restan, todas en un dibujo. Con una copia hecha antes, las de detrás no veían lo sumado: una cuña oscura
  { disco: 'prueba-ps2-sombras', medida: 'cuentasAlfa', que: 'las caras de una sombra que suman y restan en el alfa de la imagen se anulan', version: 'v0.150.0' },
  // Jak and Daxter solo sube los niveles pequeños de la hierba lejana, y donde iría la textura entera quedan restos de otra: la
  // app hacía los niveles a partir de la entera y la hierba salía blanca
  { disco: 'prueba-ps2-niveles-juego', medida: 'nivelesJuego', que: 'los niveles de detalle que sube el juego se usan tal cual si no salen de la textura entera', version: 'v0.155.0' },
  // Su mar es una textura que dibuja en cada imagen, con las versiones reducidas también dibujadas y con menos brillo: se leía
  // siempre la entera y a lo lejos salían motas blancas
  { disco: 'prueba-ps2-niveles-dibujados', medida: 'nivelesDibujados', que: 'las versiones reducidas que dibuja el juego de una textura suya se usan, y se vuelven a mirar si cambian', version: 'v0.162.0' },
  // y el marco de su menú, casi todo transparente, escribía la profundidad y tapaba el texto que va detrás
  { disco: 'prueba-ps2-alfa-nula', medida: 'glLotes', que: 'lo transparente de un dibujo que solo pinta el color no tapa lo que viene después por detrás', version: 'v0.155.0' },
]) {
  test(`PlayStation 2: ${caso.que}; sin ello, el cuadrado sale rojo (${caso.version})`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(120_000)
    await page.goto('/')
    const rendimiento = () =>
      page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
    await selector(page).setInputFiles(rom(`${caso.disco}.iso`))
    await entrar(page, 'PlayStation 2')
    await page.getByRole('button', { name: new RegExp(`^${caso.disco}, PlayStation 2`) }).click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
    // El registro lo cuenta: una carga o una copia por imagen
    await expect.poll(rendimiento, { timeout: 25_000 }).toContain(`"${caso.medida}":`)
    const detalle = JSON.parse(await rendimiento()).detalle
    expect(detalle[caso.medida]).toBeGreaterThan(0)
    if ('sin' in caso) expect(detalle[caso.sin!] ?? 0).toBe(0)
    expect(await tono(page)).toBe('verde')
    const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
    expect(registro).not.toContain('El emulador ha fallado')
  })
}

test('PlayStation 2: las tandas largas de vértices que no dibujan se saltan y lo que viene detrás sale igual, en tiras y en triángulos sueltos (v0.156.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  // Como los objetos que Gran Turismo 4 y Los Simpson descartan: seis franjas verdes sobre el cuadrado rojo, cada una detrás de
  // una tanda de vértices que no dibujan y con parte de sus vértices dentro de ella (_ps2_descartados en scripts/roms_prueba.py)
  await selector(page).setInputFiles(rom('prueba-ps2-descartados.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-descartados, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  const franjas = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const g = t.getContext('2d')!
    g.drawImage(c, 0, 0)
    const punto = (x: number, y: number) => [...g.getImageData(Math.floor((x / 640) * c.width), Math.floor((y / 448) * c.height), 1, 1).data.subarray(0, 3)]
    return Array.from({ length: 6 }, (_, i) => [250, 320, 390].map((x) => punto(x, 157 + 27 * i)))
  })
  for (const [i, franja] of franjas.entries())
    for (const [r, v, a] of franja) expect(v > 180 && r < 80 && a < 80, `franja ${i}: ${r}, ${v}, ${a}`).toBe(true)
  // y la app se ha saltado vértices: si no, la prueba no prueba nada
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"verticesSaltados":')
  expect(JSON.parse(await rendimiento()).detalle.verticesSaltados).toBeGreaterThan(0)
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

for (const dosHilos of [false, true])
  test(`PlayStation 2: una imagen suavizada por tiras sale igual juntando las tiras que haciéndolas de una en una, con ${dosHilos ? 'dos hilos' : 'un hilo'} (v0.150.0)`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(150_000)
    await page.goto('/')
    if (dosHilos) {
      // La app aislada, como desde la segunda vez que se abre: el procesador de la consola en un hilo y el dibujo en otro
      await page.evaluate(() => navigator.serviceWorker.ready)
      await page.reload()
      await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
    }
    const rendimiento = () =>
      page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
    // Como Jak and Daxter: cada tira de 32 puntos se copia con filtro a una imagen pequeña y se pinta mezclada encima, y la
    // copia de cada una lee una columna de la anterior, ya mezclada. A la izquierda, las ocho seguidas, que la app junta; a
    // la derecha, con otro dibujo detrás de cada una, que es hacerlas en su orden (PS2_TIRAS en scripts/roms_prueba.py)
    await selector(page).setInputFiles(rom('prueba-ps2-tiras.iso'))
    await entrar(page, 'PlayStation 2')
    await page.getByRole('button', { name: /^prueba-ps2-tiras, PlayStation 2/ }).click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
    const zonas = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      const punto = (x: number, y: number) => [...g.getImageData(Math.floor((x / 640) * c.width), Math.floor((y / 448) * c.height), 1, 1).data.subarray(0, 3)]
      return [17, 31, 47, 64, 80, 95, 110].flatMap((y) => Array.from({ length: 128 }, (_, i) => ({ x: i * 2, y, juntas: punto(32 + i * 2, y), sueltas: punto(336 + i * 2, y) })))
    })
    const mal = zonas.filter(({ juntas, sueltas }) => juntas.some((v, i) => v !== sueltas[i])).map(({ x, y, juntas, sueltas }) => `(${x}, ${y}): ${juntas} y ${sueltas}`)
    expect(mal.slice(0, 6)).toEqual([])
    // Son barras de colores, no una zona lisa
    expect(new Set(zonas.filter(({ y }) => y === 47).map(({ juntas }) => juntas.join())).size).toBeGreaterThan(20)
    // y la app las ha juntado: 16 dibujos por imagen
    await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"tiras":')
    const detalle = JSON.parse(await rendimiento()).detalle
    expect(detalle.tiras).toBeGreaterThan(0)
    expect(detalle.hilos).toBe(dosHilos ? 2 : 1)
    const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
    expect(registro).not.toContain('El emulador ha fallado')
  })

test('PlayStation 2: una tira suelta se repite por donde iba, y el dibujo con prueba de alfa de destino de detrás ve lo que ha pintado (v0.151.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  // El centro empieza rojo y con el alfa a cero. Una sola tira (ida a una imagen pequeña y vuelta) deja su trozo con el alfa
  // a 0x80, y un cuadrado verde solo se dibuja donde el alfa tiene ese bit: la tira, que pasa por el centro. Con menos de
  // tres tiras la app no las junta: las repite, y lo de después no puede probar el alfa de antes
  await selector(page).setInputFiles(rom('prueba-ps2-tira-suelta.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-tira-suelta, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  const puntos = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const g = t.getContext('2d')!
    g.drawImage(c, 0, 0)
    const punto = (x: number, y: number) => [...g.getImageData(Math.floor((x / 640) * c.width), Math.floor((y / 448) * c.height), 1, 1).data.subarray(0, 3)]
    return { tira: punto(320, 200), fuera: punto(260, 160), otroLado: punto(380, 290) }
  })
  // Verde en la tira y rojo en el resto del cuadro, que no tiene el alfa puesto
  expect(puntos.tira[1]).toBeGreaterThan(200)
  expect(puntos.tira[0]).toBeLessThan(60)
  for (const p of [puntos.fuera, puntos.otroLado]) {
    expect(p[0]).toBeGreaterThan(200)
    expect(p[1]).toBeLessThan(60)
  }
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: texturas distintas subidas al mismo sitio, una por dibujo, se ven bien y no se vuelven a subir (v0.114.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  // Como Los Simpson: Hit & Run. El cuadrado del centro son 16 franjas verdes, cada una con la textura que el juego
  // acaba de subir encima de una roja; con la textura de antes, la franja saldría roja
  await selector(page).setInputFiles(rom('prueba-ps2-mismo-sitio.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-mismo-sitio, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"texVistas":')
  const columna = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const g = t.getContext('2d')!
    g.drawImage(c, 0, 0)
    // Del 36 al 64 % del alto: dentro del cuadrado, con más de un punto por franja
    return Array.from({ length: 48 }, (_, i) => [...g.getImageData(c.width >> 1, Math.round(c.height * (0.36 + (0.28 * i) / 47)), 1, 1).data.subarray(0, 3)])
  })
  for (const [r, g, b] of columna) {
    expect(r).toBeLessThan(70)
    expect(g).toBeGreaterThan(180)
    expect(b).toBeLessThan(70)
  }
  const detalle = JSON.parse(await rendimiento()).detalle
  // Las que se repiten en cada imagen ya no llegan a la tarjeta gráfica
  expect(detalle.texVistas).toBeGreaterThan(100)
  expect(detalle.texVistas).toBeGreaterThan(detalle.texSubidas * 1.5)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: un trozo de lo dibujado usado como textura se copia dentro de la tarjeta gráfica, con su alfa y otra vez si cambia (v0.119.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  // Como Beyond Good & Evil. El cuadrado del centro son cuatro cuartos verdes: dos con la textura encima de un fondo rojo y
  // dos en los que la textura, roja y con poco alfa, no pasa la prueba
  await selector(page).setInputFiles(rom('prueba-ps2-ventana.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-ventana, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const cuartos = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return [0.42, 0.58].flatMap((y) =>
        [0.42, 0.58].map((x) => {
          const [r, v, a] = g.getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data
          return r < 70 && v > 180 && a < 70 ? 'verde' : `${r},${v},${a}`
        }),
      )
    })
  await expect.poll(cuartos, { timeout: 20_000 }).toEqual(['verde', 'verde', 'verde', 'verde'])
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"ventanas":')
  const detalle = JSON.parse(await rendimiento()).detalle
  // Dos copias por imagen, y nada de vuelta al procesador
  expect(detalle.ventanas).toBeGreaterThan(100)
  expect(detalle.ventanasUsadas).toBe(detalle.ventanas)
  expect(detalle.lecturas).toBe(0)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: un dibujo repetido con la prueba de alfa de destino no necesita copiar la imagen, las imágenes crecen sin perder lo dibujado y cada textura lleva su paleta (v0.121.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  const cuartos = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return [0.42, 0.58].flatMap((y) =>
        [0.42, 0.58].map((x) => {
          const [r, v, a] = g.getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data
          return r < 70 && v > 180 && a < 70 ? 'verde' : `${r},${v},${a}`
        }),
      )
    })
  // Como los reflejos de los coches de Los Simpson: Hit & Run: cuatro piezas con su alfa como máscara y su repetición, dos
  // que se tienen que ver y dos que no, una de ellas tapada
  await selector(page).setInputFiles([rom('prueba-ps2-repaso.iso'), rom('prueba-ps2-filas.iso'), rom('prueba-ps2-borrado.iso'), rom('prueba-ps2-paletas.iso')])
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-repaso, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(cuartos, { timeout: 20_000 }).toEqual(['verde', 'verde', 'verde', 'verde'])
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"repasos":')
  const detalle = JSON.parse(await rendimiento()).detalle
  expect(detalle.repasos).toBeGreaterThan(100)
  expect(detalle.alfaDestino).toBeUndefined()
  // Una zona dibujada solo al arrancar, con dos recortes, que después se lee como una textura de 1024 filas
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByRole('heading', { name: 'PlayStation 2' })).toBeVisible()
  await page.getByRole('button', { name: /^prueba-ps2-filas, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(cuartos, { timeout: 20_000 }).toEqual(['verde', 'verde', 'verde', 'verde'])
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"crecidas":')
  expect(await cuartos()).toEqual(['verde', 'verde', 'verde', 'verde'])
  // La profundidad, borrada pintando en su memoria con otro recorte y con menos filas que la imagen: si no se borra, el
  // cuadrado (la mitad de arriba) no se ve
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByRole('heading', { name: 'PlayStation 2' })).toBeVisible()
  await page.getByRole('button', { name: /^prueba-ps2-borrado, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => (await cuartos()).slice(0, 2), { timeout: 20_000 }).toEqual(['verde', 'verde'])
  await page.waitForTimeout(1500)
  expect((await cuartos()).slice(0, 2)).toEqual(['verde', 'verde'])
  // Dos paletas que cambian de sitio: cada textura, con la suya
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByRole('heading', { name: 'PlayStation 2' })).toBeVisible()
  await page.getByRole('button', { name: /^prueba-ps2-paletas, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(cuartos, { timeout: 20_000 }).toEqual(['verde', 'verde', 'verde', 'verde'])
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: la imagen que da la vuelta al final de la memoria se ve, la profundidad borrada pintando un color vale y un dibujo puede leer su propia imagen (v0.76.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  // Como Beyond Good & Evil: dibuja 32 filas antes del final de la memoria y enseña la dirección 0, borra la
  // profundidad pintando un color con mezcla en su memoria, y el cuadrado del centro es un trozo verde de la misma
  // imagen. Sin los dos primeros arreglos, la pantalla en negro; sin la copia, el fondo
  await selector(page).setInputFiles(rom('prueba-ps2-pantalla.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-pantalla, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"pantallaDesplazada":')
  const detalle = JSON.parse(await rendimiento()).detalle
  expect(detalle.pantallaDesplazada).toBeGreaterThan(0)
  expect(detalle.copiasPropias).toBeGreaterThan(0)
  expect(detalle.profundidadBorrada).toBeGreaterThan(0)
  // FBP 0, 640 de ancho, 32 bits, 448 filas, desde la fila 32 del búfer
  expect(detalle.pantalla).toBe('0,640,0,448,32,0')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: la pantalla empieza en la fila que dice el juego (DBY), sin franja sin dibujar arriba (v0.77.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  // La misma imagen que la prueba anterior, enseñada como Beyond Good & Evil: el búfer en el que dibuja, desde
  // la fila 32 (DBY). Sin mirarlo, arriba salían 32 filas sin dibujar, en negro
  await selector(page).setInputFiles(rom('prueba-ps2-pantalla-dby.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-pantalla-dby, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // Arriba, el fondo (morado), no negro: la fila 22 de las 448 de la imagen
  const arriba = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => { const t = document.createElement('canvas'); t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return Array.from(g.getImageData(Math.round(c.width * 0.5), Math.round(c.height * 0.05), 1, 1).data.slice(0, 3)) })
  await expect.poll(async () => Math.max(...(await arriba())), { timeout: 10_000 }).toBeGreaterThan(60)
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"pantalla":')
  // FBP 0x1F6, 640 de ancho, 32 bits, 448 filas, sin desplazar y desde la fila 32 (DBY)
  expect(JSON.parse(await rendimiento()).detalle.pantalla).toBe('502,640,0,448,0,32')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: «Capturar fotograma» termina aunque el juego se haya colgado y no dibuje, con el estado de los procesadores (v0.67.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-cuelgue.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-cuelgue, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // A las 300 imágenes (unos 5 s) el procesador se queda en un bucle sin dibujar, como Rogue Galaxy
  await page.waitForTimeout(12_000)
  await page.getByRole('button', { name: 'Menú' }).click()
  const descarga = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Capturar fotograma' }).click()
  await page.getByRole('button', { name: 'Guardar', exact: true }).click({ timeout: 20_000 })
  const ruta = test.info().outputPath('volcado.zip')
  await (await descarga).saveAs(ruta)
  // Play! comprime cada entrada con zstd (método 93), que fflate no lee: se descomprime con zlib de Node
  const ficheros = entradasZip(readFileSync(ruta), ['puchi_ee_estado', 'puchi_iop_estado', 'puchi_iop_ram'])
  // El estado del EE y del IOP (MIPSSTATE: nPC es lo primero) y la memoria del IOP (4 MB)
  for (const n of ['puchi_ee_estado', 'puchi_iop_estado', 'puchi_iop_ram']) expect(Object.keys(ficheros)).toContain(n)
  expect(ficheros.puchi_iop_ram.length).toBe(4 * 1024 * 1024)
  const pcEe = new DataView(ficheros.puchi_ee_estado.buffer, ficheros.puchi_ee_estado.byteOffset).getUint32(0, true)
  // El EE está en el bucle del programa del disco (entre 0x00100000 y su paquete de dibujo)
  expect(pcEe).toBeGreaterThanOrEqual(0x00100000)
  expect(pcEe).toBeLessThan(0x00101000)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: tras una llamada al sistema el procesador sigue sin volver al bucle de Play!, y el registro las cuenta (v0.64.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-llamadas.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-llamadas, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // 200 llamadas a GetThreadId por imagen, como el bucle de Los Simpson: el juego sigue y el cuadrado, verde
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"llamadasSeguidas":')
  const r = JSON.parse(await rendimiento())
  expect(r.detalle.llamadaMasUsada).toBe('0x2f')
  expect(r.detalle.llamadas).toBeGreaterThan(100)
  expect(r.detalle.llamadasSeguidas).toBeGreaterThan(50)
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: los números más grandes de la consola no son infinitos, en los juegos que lo necesitan (v0.168.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(90_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-decimales.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-decimales, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Las compara, las resta y las pasa a entero 4.000 veces: primero en el intérprete y después traducidas. Sin el arreglo, rojo
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await page.waitForTimeout(1500)
  expect(await tono(page)).toBe('verde')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

for (const propio of [true, false]) test(`PlayStation 2: la VU0 trabaja a la vez que el procesador ${propio ? 'con el traductor de la app' : 'con el de Play! para las unidades vectoriales'} (v0.169.0)`, async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(90_000)
  if (!propio) await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, traductorVuPs2: false }))
  })
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-vu0.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-vu0, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Un programa que espera 4.000 señales del juego. Sin el arreglo, cada uno espera al otro y no llega a verse nada
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await page.waitForTimeout(1500)
  expect(await tono(page)).toBe('verde')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

for (const propio of [true, false]) test(`PlayStation 2: las funciones minúsculas ${propio ? 'traducidas por la app (v0.96.0)' : 'se traducen en línea (v0.72.0)'}, y si el juego reescribe una se usa la nueva`, async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  // Con el traductor de Play!: el propio (v0.96.0) no usa los lotes ni las funciones en línea
  if (!propio) await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, traductorPs2: false }))
  })
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-enlinea.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-enlinea, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // 500 veces por imagen, borrar 16 bytes y copiar 8 con el resultado comprobado: el cuadrado, verde
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"enLinea":')
  const r = JSON.parse(await rendimiento())
  if (propio) expect(r.detalle.trPct).toBeGreaterThan(50)
  else expect(r.detalle.enLinea).toBeGreaterThan(0)
  // A las 300 imágenes, el disco reescribe la de copiar: se espera a que pase y el cuadrado sigue verde
  const segundos = Math.max(0, (360 - r.juegoSeg * r.segundos) / Math.max(r.juegoSeg, 1)) + 2
  await page.waitForTimeout(Math.min(segundos, 40) * 1000)
  expect(await tono(page)).toBe('verde')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: la espera de dos bloques (como Manhunt 2) se salta y el juego sigue al acabar cada espera (v0.73.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-espera.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-espera, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Espera la imagen con un bucle de dos bloques (leer, comparar, volver): reconocido como espera
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"esperasDos":')
  const r = JSON.parse(await rendimiento())
  expect(r.detalle.esperasDos).toBeGreaterThan(0)
  // Y sale de cada espera: el fondo cambia de color en cada imagen, así que siguen llegando imágenes distintas
  expect(r.distintasSeg).toBeGreaterThan(20)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: una espera de varios bloques que no cambia nada (como la de Burnout 3) se da por pasada, y el juego sigue con cada retrazado (v0.155.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-espera-pura.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-espera-pura, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Espera la imagen mirando una cuenta que sube la rutina del retrazado, en un bucle de varios bloques con una llamada por
  // puntero: no mira el hardware, y ni Play! ni la espera de dos bloques lo reconocen
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"esperasPuras":')
  const r = JSON.parse(await rendimiento())
  expect(r.detalle.esperasPuras).toBeGreaterThan(100)
  // Sin reconocerla, el procesador de la consola va ocupado todo el tiempo
  expect(r.detalle.eeOcupado).toBeLessThan(30)
  // Y sale de cada espera: el fondo cambia de color en cada imagen
  expect(r.distintasSeg).toBeGreaterThan(20)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: una espera que cuenta sus vueltas (como la de The Warriors) se da por pasada con las vueltas sumadas (v0.219.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-espera-contador.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-espera-contador, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Si una espera con tope no acaba en la vuelta justa, el programa se queda parado y deja de cambiar de color
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"esperasPuras":')
  const r = JSON.parse(await rendimiento())
  expect(r.detalle.esperasPuras).toBeGreaterThan(100)
  // Sin reconocerla, el procesador de la consola va ocupado todo el tiempo
  expect(r.detalle.eeOcupado).toBeLessThan(30)
  // Y sale de cada espera: el fondo cambia de color en cada imagen
  expect(r.distintasSeg).toBeGreaterThan(20)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: una espera que lee también su pila en la memoria rápida (como la de Need for Speed) se da por pasada (v0.220.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const rendimiento = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '')
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-espera-rapida.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-espera-rapida, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Si una espera con tope no acaba en la vuelta justa, el programa se queda parado y deja de cambiar de color
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(rendimiento, { timeout: 25_000 }).toContain('"esperasPuras":')
  const r = JSON.parse(await rendimiento())
  expect(r.detalle.esperasPuras).toBeGreaterThan(100)
  // Sin reconocerla, el procesador de la consola va ocupado todo el tiempo
  expect(r.detalle.eeOcupado).toBeLessThan(30)
  // Y sale de cada espera: el fondo cambia de color en cada imagen
  expect(r.distintasSeg).toBeGreaterThan(20)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

test('PlayStation 2: un juego que no espera a la pantalla no hace imágenes de más, y con «La mitad» hace una cada dos (v0.110.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  const rendimientos = () =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => JSON.parse(e.x ?? '{}') as { detalle: Record<string, number> }))
  // Con los dos hilos, como en el iPhone
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
  // Como Los Simpson: Hit & Run: enseña cada imagen en cuanto la acaba, dos por pantalla. Con el freno, una
  await selector(page).setInputFiles(rom('prueba-ps2-sin-esperar.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-sin-esperar, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // Los primeros segundos las hace todas, mientras la app comprueba que no espera a la pantalla
  const ultimo = async () => (await rendimientos()).at(-1)?.detalle ?? {}
  await expect.poll(async () => (await ultimo()).imagenesDeMas ?? 0, { timeout: 25_000 }).toBeGreaterThan(20)
  await expect.poll(async () => (await ultimo()).pasoImagen ?? 0, { timeout: 50_000 }).toBeGreaterThan(0)
  // Con esta máquina cargada puede pedirle ya la mitad: nunca más de una por pantalla
  await expect.poll(async () => (await ultimo()).imagenesJuego, { timeout: 50_000 }).toBeLessThan(62)
  expect((await ultimo()).imagenesJuego).toBeGreaterThan(15)

  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Imágenes por segundo de PlayStation 2' }).getByRole('radio', { name: 'La mitad' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await expect.poll(async () => (await ultimo()).imagenesJuego, { timeout: 45_000 }).toBeLessThan(33)
  expect((await ultimo()).imagenesJuego).toBeGreaterThan(26)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

// Safari dejaba al segundo hilo sin service worker y no cargaba lo que importaba: ningún juego de PlayStation 2 se abría (v0.129.0).
// En Chromium no pasaba, así que esta prueba también va en WebKit, sin abrir el juego (allí no hay WebGL 2 en el hilo)
test('los hilos de los núcleos con dos cargan con la app aislada, también en Safari (v0.129.1)', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
  for (const [nucleo, hilos] of [['play2h', 2], ['dolphin2h', 1]] as const) {
    const r = await page.evaluate(
      async ([n]) => {
        const permiso = `prueba-${n}`
        const programa = `
          const raiz = ${JSON.stringify(location.origin)} + '/nucleos/'
          Promise.all([import(raiz + '${n}.js'), fetch(raiz + '${n}.wasm').then(async (r) => WebAssembly.compile(await r.arrayBuffer()))])
            .then(([{ default: crear }, modulo]) => crear({ locateFile: (x) => raiz + x, print: () => 0, printErr: () => 0, puchiHilo: 'em-pthread-${permiso}',
              instantiateWasm: (i, bien) => { WebAssembly.instantiate(modulo, i).then((x) => bien(x, modulo)); return {} } }))
            .then(() => postMessage('abierto'), (e) => postMessage('fallo: ' + e))`
        const w = new Worker(URL.createObjectURL(new Blob([programa], { type: 'text/javascript' })), { type: 'module' })
        const dicho = await new Promise<string>((bien) => {
          w.onmessage = (e) => bien(String(e.data))
          w.onerror = (e) => bien(`error: ${e.message}`)
          // Donde no se puede pasar la memoria compartida a los hilos (WebKit en Linux), basta con que no fallen al cargar
          setTimeout(() => bien('sin fallo'), 6000)
        })
        const { held } = await navigator.locks.query()
        w.terminate()
        return { dicho, permisos: held!.filter((l) => l.name === permiso).length }
      },
      [nucleo] as const,
    )
    expect(['abierto', 'sin fallo']).toContain(r.dicho)
    expect(r.permisos).toBe(hilos)
  }
})

test('alrededor del núcleo (v0.138.0): sonido por la memoria compartida, sin pedir refrescos y el mando leído una vez por vuelta', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    const cuenta: Record<string, number> = {}
    const mas = (que: string) => (cuenta[que] = (cuenta[que] ?? 0) + 1)
    const mando = { pulsado: -1 }
    Object.assign(window, { cuenta, mando })
    const pedir = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (f) => pedir((t) => (mas('refrescos'), f(t)))
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => {
        mas('lecturas')
        return [{ id: 'Mando de prueba', index: 0, connected: true, mapping: 'standard', timestamp: 0, get axes() { return mas('listas'), [0, 0, 0, 0] }, get buttons() { return mas('listas'), Array.from({ length: 17 }, (_, i) => ({ pressed: i === mando.pulsado, touched: false, value: i === mando.pulsado ? 1 : 0 })) } }]
      },
    })
    const mandar = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, ...a: unknown[]) {
      mas((a[0] as { metodo?: string })?.metodo ?? 'otro')
      return mandar.apply(this, a as never)
    }
  })
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
  await selector(page).setInputFiles(rom('prueba-ps2.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2, PlayStation 2/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  const hilo = page.workers().find((w) => w.url().includes('motor.worker'))!
  await hilo.evaluate(() => {
    const mandar = MessagePort.prototype.postMessage
    Object.assign(self, { mandados: [] })
    MessagePort.prototype.postMessage = function (this: MessagePort, ...a: unknown[]) {
      ;(self as unknown as { mandados: string[] }).mandados.push((a[0] as { tipo?: string })?.tipo ?? 'otro')
      return mandar.apply(this, a as never)
    }
  })
  // Pasado el rato en el que se miden los refrescos de la pantalla
  await page.waitForTimeout(1500)
  const leer = () => page.evaluate(() => ({ ...(window as unknown as { cuenta: Record<string, number> }).cuenta }))
  const antes = await leer()
  await page.waitForTimeout(3000)
  const despues = await leer()
  const en3s = (que: string) => (despues[que] ?? 0) - (antes[que] ?? 0)
  // El juego sigue y la página lo enseña sin pedir refrescos: antes, uno por cada refresco de la pantalla (180). Solo dos cada
  // medio segundo, para saber si la pantalla va a 60 o a 120 (v0.175.0)
  expect(en3s('refrescos')).toBeLessThan(18)
  // El mando, unas 120 veces por segundo, y de cada lectura sus dos listas una sola vez (antes, más de 40)
  expect(en3s('lecturas')).toBeGreaterThan(150)
  expect(en3s('listas')).toBe(en3s('lecturas') * 2)
  // Las imágenes se confirman sin mensajes, y las muestras no pasan por el puerto
  expect(en3s('ritmoImagenVista')).toBeLessThan(20)
  expect(await hilo.evaluate(() => (self as unknown as { mandados: string[] }).mandados)).toEqual([])
  // Lo que se pulsa llega igual, y se cuenta lo que trabaja la página
  await page.evaluate(() => ((window as unknown as { mando: { pulsado: number } }).mando.pulsado = 0))
  await expect.poll(async () => ((await leer()).ritmoEntrada ?? 0) - (despues.ritmoEntrada ?? 0)).toBeGreaterThan(0)
  const medida = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? '{}')
  await expect.poll(medida, { timeout: 25_000 }).toContain('"sonidoVia":"memoria"')
  const m = JSON.parse(await medida()) as { cortesSonido: number; vueltasSeg: number; paginaMsSeg: number; pantallaVia: string; pantallaHz: number }
  expect(m.vueltasSeg).toBeGreaterThan(50)
  expect(m.paginaMsSeg).toBeGreaterThan(0)
  expect(m.pantallaVia).toBe('2d')
  expect(m.pantallaHz).toBeGreaterThan(20)
})

test('la app se aísla con su service worker sin perder nada, y la PS2 va con dos hilos; con «Dos hilos» quitado, con uno (v0.60.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(300_000)
  const registro = () => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  const abierto = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  const salir = async (consola: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
    await expect(page.getByRole('heading', { name: consola })).toBeVisible()
  }
  await page.goto('/')
  // Antes de aislarse (la primera vez, sin el service worker al mando): un juego de GBA con un guardado rápido
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false)
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible()
  await salir('Game Boy Advance')

  // Con el service worker listo, la siguiente carga va aislada (como tras tocar «Actualizar»)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
  const inicio = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m.startsWith('Inicio')).pop()?.x ?? '')
  await expect.poll(inicio).toContain('"aislada":true')
  // Sigue todo: el juego, su guardado rápido y la carga
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible()
  await salir('Game Boy Advance')

  // PS2 con dos hilos: el procesador de la consola en un hilo y el dibujo en el del motor
  await page.getByRole('button', { name: 'Consolas' }).click()
  const discos = ['prueba-ps2', 'prueba-ps2-codigo', 'prueba-ps2-redondeo', 'prueba-ps2-carga', 'prueba-ps2-dibujado']
  await selector(page).setInputFiles(discos.map((n) => rom(`${n}.iso`)))
  await entrar(page, 'PlayStation 2')
  for (const n of discos) await expect(page.getByRole('button', { name: new RegExp(`^${n}, PlayStation 2`) })).toBeVisible({ timeout: 30_000 })
  const abrir = async (n: string) => {
    await page.getByRole('button', { name: new RegExp(`^${n}, PlayStation 2`) }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  }
  await abrir('prueba-ps2')
  expect(await abierto()).toContain('"hilos":2')
  expect(await abierto()).toContain('"aislada":true')
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  // El fondo cambia de color con cada imagen: el juego avanza
  const fondo = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => { const t = document.createElement('canvas'); t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g.getImageData(Math.round(c.width * 0.1), Math.round(c.height * 0.1), 1, 1).data[0] })
  const f0 = await fondo()
  await expect.poll(fondo, { timeout: 5_000 }).not.toBe(f0)
  // Estados y reinicio con dos hilos (los hace el procesador entre fotogramas)
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => tono(page), { timeout: 15_000 }).toBe('verde')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Reiniciar' }).click()
  await expect(page.getByText('¿Reiniciar el juego?')).toBeVisible()
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Reiniciar', exact: true }).last().click()
  await expect(page.getByText('¿Reiniciar el juego?')).toBeHidden()
  const f1 = await fondo()
  await expect.poll(fondo, { timeout: 5_000 }).not.toBe(f1)
  // «Rendimiento» dice que van dos hilos y lo que tarda el procesador
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').pop()?.x ?? ''), { timeout: 25_000 }).toMatch(/"detalle":\{"hilos":2,.*"msProcesador":/)
  await salir('PlayStation 2')
  // Al cerrar, el hilo del motor se termina con los hilos de Play! dentro
  await expect.poll(registro).toContain('Hilo del motor cerrado tras PlayStation 2 con dos hilos')

  // Código reescrito, redondeo, los 1.500 dibujos por imagen y lo dibujado usado como textura (con la GS
  // en el hilo del motor), también con dos hilos
  for (const n of ['prueba-ps2-codigo', 'prueba-ps2-redondeo', 'prueba-ps2-carga', 'prueba-ps2-dibujado']) {
    await abrir(n)
    // No se abre con el hilo del anterior aún vivo (v0.129.0): dos consolas a la vez en la memoria
    const pasos = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto' || e.m.startsWith('Hilo del motor cerrado')))
    expect(pasos.at(-1)?.m).toBe('Juego abierto')
    expect(pasos.at(-2)?.m).toContain('Hilo del motor cerrado')
    expect(pasos.at(-2)?.x).toMatch(/"ms":\d+/)
    // El procesador de la consola termina él solo (v0.204.0): matándolo, Chromium tarda unos 2 s
    expect(Number(/"ms":(\d+)/.exec(pasos.at(-2)?.x ?? '')?.[1])).toBeLessThan(1000)
    expect(await abierto()).toContain('"hilos":2')
    await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
    if (n === 'prueba-ps2-carga') {
      // v0.70.0: aunque el juego no llegue a su velocidad (1.500 dibujos por imagen, en el navegador de
      // pruebas unos 30 fotogramas por segundo), una imagen por fotograma; antes, una de cada 4 (7,8 de 31)
      const medidas = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? ''))
      await page.waitForTimeout(1000)
      const antes = (await medidas()).length
      await expect.poll(async () => (await medidas()).length, { timeout: 30_000 }).toBeGreaterThan(antes)
      const m = JSON.parse((await medidas()).at(-1)!) as { imagenesSeg: number; juegoSeg: number }
      // Con el fallo de antes salía una de cada 4 (un 25 %). Si la máquina de pruebas lleva el juego a su
      // velocidad, las imágenes las limita el dibujo por software (del 57 al 69 % en GitHub con la v0.81.0):
      // el umbral separa los dos casos sin depender de lo rápida que sea la máquina
      expect(m.imagenesSeg).toBeGreaterThan(m.juegoSeg * 0.45)
    }
    await salir('PlayStation 2')
  }

  // Con «Dos hilos» quitado en el juego, se reabre en el mismo punto con uno
  await abrir('prueba-ps2')
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Dos hilos' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(abierto, { timeout: 30_000 }).toContain('"hilos":1')
  expect(await abierto()).toContain('"reabierto":true')
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  await salir('PlayStation 2')

  // Otra consola después, en el hilo del motor nuevo
  await page.getByRole('button', { name: 'Consolas' }).click()
  await entrar(page, 'Game Boy Advance')
  await page.getByRole('button', { name: /prueba.*Game Boy Advance/i }).click()
  await expect(page.getByText('Cargando…')).toBeHidden()
  await expect(page.getByTestId('mando').getByRole('button', { name: 'L', exact: true })).toBeVisible()
  expect(await registro()).not.toContain('El emulador ha fallado')
  expect(await registro()).not.toContain('El hilo del motor se ha caído')
})

/** Un disco de GameCube (o de Wii) de mentira: la cabecera con el código y el nombre, y nada más */
function discoDeMentira(consola: 'gc' | 'wii', id: string, nombre: string): Buffer {
  const d = Buffer.alloc(0x10000)
  d.write(id, 0, 'latin1')
  if (consola === 'gc') d.writeUInt32BE(0xc2339f3d, 0x1c)
  else d.writeUInt32BE(0x5d1c9ea3, 0x18)
  d.write(nombre, 0x20, 'latin1')
  return d
}

test('GameCube: si el hilo del traductor no arranca, el código se traduce en el hilo del juego (v0.81.14)', async ({ page, browserName }) => {
  const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin.wasm', import.meta.url))
  const disco = rom('prueba-gc.iso')
  test.skip(!existsSync(nucleo) || !existsSync(disco), 'Sin el núcleo de Dolphin o el disco de prueba de GameCube')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('puchiemulator-gc-tr-aparte', 'roto'))
  await selector(page).setInputFiles(disco)
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  const leerRastro = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
        .filter((e) => e.m === 'Arranque de GameCube')
        .map((e) => JSON.parse(e.x ?? '{}') as Record<string, number | string>),
    )
  await expect.poll(async () => (await leerRastro()).some((r) => r.paso === 'traducido'), { timeout: 60_000 }).toBe(true)
  const pasos = (await leerRastro()).map((r) => r.paso)
  expect(pasos).toContain('traductor sin hilo')
  expect(pasos.indexOf('traductor sin hilo')).toBeLessThan(pasos.indexOf('traducido'))
  await expect
    .poll(async () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').join('\n')), { timeout: 60_000 })
    .toContain('"trActivo":1')
})

test('GameCube y PlayStation 2: contador de FPS con su interruptor en Pantalla; en el resto de consolas no sale (v0.81.18)', async ({ page, browserName }) => {
  const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin.wasm', import.meta.url))
  const disco = rom('prueba-gc.iso')
  test.skip(!existsSync(nucleo) || !existsSync(disco), 'Sin el núcleo de Dolphin o el disco de prueba de GameCube')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  await selector(page).setInputFiles(disco)
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  await expect(page.getByTestId('contador-fps')).toHaveCount(0)
  // En el menú, «Ahorrar batería» y Pantalla debajo de «Seguir jugando»; el interruptor, dentro de Pantalla (v0.124.0)
  await page.getByRole('button', { name: 'Menú' }).click()
  const filas = page.locator('.lista').first().locator(':scope > .fila')
  await expect(filas.nth(1)).toContainText('Ahorrar batería')
  await expect(filas.nth(2)).toContainText('Pantalla')
  await expect(filas.nth(3)).toContainText('Mando')
  await expect(filas.nth(4)).toContainText('Jugar en la tele')
  // Lo que menos se usa, al final (v0.124.1)
  await expect(filas.last()).toContainText('Temporizador de sueño')
  await expect(page.getByRole('switch', { name: 'Contador de FPS' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Contador de FPS' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  const contador = page.getByTestId('contador-fps')
  await expect(contador).toBeVisible()
  // Las imágenes que se ven y la velocidad del juego, medidas en el último segundo
  await expect.poll(async () => Number((await contador.textContent())?.match(/(\d+) FPS/)?.[1] ?? 0), { timeout: 30_000 }).toBeGreaterThan(0)
  await expect.poll(async () => Number((await contador.textContent())?.match(/juego (\d+) %/)?.[1] ?? 0), { timeout: 30_000 }).toBeGreaterThan(0)
  // El contador no recoge los toques
  expect(await contador.evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none')
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).toContain('Contador de FPS')

  // En Game Boy Advance, ni el interruptor ni el contador, aunque esté activado
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.getByRole('button', { name: /prueba, Game Boy Advance/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('contador-fps')).toHaveCount(0)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await expect(page.getByRole('radiogroup', { name: 'Velocidad' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Contador de FPS' })).toHaveCount(0)
})

test('PlayStation 2: a más resolución, la imagen es la misma con más puntos, y se cambia con el juego en marcha (v0.129.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2-pantalla.iso'))
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /^prueba-ps2-pantalla, PlayStation 2/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const pantalla = page.getByTestId('pantalla')
  const medida = () => pantalla.evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  const abierto = () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  const muestra = () =>
    pantalla.evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = 32
      t.height = 24
      const g = t.getContext('2d')!
      g.imageSmoothingQuality = 'high'
      g.drawImage(c, 0, 0, 32, 24)
      return [...g.getImageData(0, 0, 32, 24).data]
    })
  const diferencia = (a: number[], b: number[]) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length
  await expect.poll(medida, { timeout: 20_000 }).toBe('640x448')
  await expect.poll(() => tono(page), { timeout: 20_000 }).toBe('verde')
  expect(await abierto()).toContain('"resolucion":"x1"')
  // En las consolas de 3D, la imagen va siempre suavizada
  await expect(page.locator('.juego')).toHaveClass(/suave/)
  await page.waitForTimeout(1000)
  const antes = await muestra()
  // Se elige en el menú del juego y se aplica al seguir, sin volver a abrirlo: lo dice el núcleo, no lo elegido
  for (const [factor, puntos] of [
    ['x1,5', '960x672'],
    ['x2', '1280x896'],
    ['x1', '640x448'],
    ['x1,75', '1120x784'],
  ]) {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: 'Resolución de PlayStation 2' }).getByRole('radio', { name: factor, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect.poll(medida, { timeout: 60_000 }).toBe(puntos)
    await expect(page.getByText(`Imagen a ${factor}`, { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect.poll(async () => diferencia(await muestra(), antes), { timeout: 20_000 }).toBeLessThan(3)
  }
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
  expect(registro).not.toContain('Juego reabierto')
  expect(registro.match(/"m":"Juego abierto"/g)).toHaveLength(1)
})

test('PlayStation 2: al cambiar la resolución en marcha, lo que el juego dibujó antes sigue en su sitio (v0.129.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  const discos = ['dibujado', 'recorte', 'mismo-sitio', 'ventana', 'profundidad-leida', 'alfa-destino', 'repaso', 'filas'].map((d) => `prueba-ps2-${d}`)
  await selector(page).setInputFiles(discos.map((d) => rom(`${d}.iso`)))
  await entrar(page, 'PlayStation 2')
  const elegir = async (factor: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: 'Resolución de PlayStation 2' }).getByRole('radio', { name: factor, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  for (const d of discos) {
    await page.getByRole('button', { name: new RegExp(`^${d}, PlayStation 2`) }).click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => tono(page), { timeout: 20_000, message: d }).toBe('verde')
    for (const [factor, ancho] of [['x1,25', 800], ['x2', 1280], ['x1', 640]] as const) {
      await elegir(factor)
      await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => c.width), { timeout: 20_000, message: `${d} ${factor}` }).toBe(ancho)
      await page.waitForTimeout(300)
      expect(await tono(page), `${d} ${factor}`).toBe('verde')
    }
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  }
})

// Lo que la app lleva de la tarjeta gráfica a la memoria de la consola y al revés, con puntos que no caen justos
for (const factor of ['1.25', '1.75'])
  test(`PlayStation 2 a x${factor.replace('.', ',')}: lo dibujado que se lee como textura, la profundidad y los recortes salen en su sitio (v0.127.0)`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(180_000)
    await page.addInitScript((f) => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, ultimaCopia: Date.now(), resolucionPs2: f })), factor)
    await page.goto('/')
    const discos = ['dibujado', 'recorte', 'mismo-sitio', 'ventana', 'profundidad-leida', 'alfa-destino', 'alfa-indice', 'repaso', 'filas'].map((d) => `prueba-ps2-${d}`)
    await selector(page).setInputFiles(discos.map((d) => rom(`${d}.iso`)))
    await entrar(page, 'PlayStation 2')
    for (const d of discos) {
      await expect(page.getByRole('heading', { name: 'PlayStation 2' })).toBeVisible()
      await page.getByRole('button', { name: new RegExp(`^${d}, PlayStation 2`) }).click()
      await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
      await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`), { timeout: 20_000 }).toBe(`${640 * Number(factor)}x${448 * Number(factor)}`)
      await expect.poll(() => tono(page), { timeout: 20_000, message: d }).toBe('verde')
      await page.waitForTimeout(400)
      expect(await tono(page), d).toBe('verde')
      await page.getByRole('button', { name: 'Menú' }).click()
      await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
    }
    const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
    expect(registro).not.toContain('El emulador ha fallado')
  })

for (const [consola, disco, base, exacta] of [
  ['PlayStation 2', 'prueba-ps2-pantalla.iso', '640x448', '640x448'],
  ['GameCube', 'prueba-gc.iso', '640x480', '640x4'],
] as const)
  test(`${consola}: «Mejorar imagen» suaviza los bordes o escala la imagen a la pantalla, con el juego en marcha (v0.126.0)`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(150_000)
    await page.goto('/')
    await selector(page).setInputFiles(rom(disco))
    await entrar(page, consola)
    await page.getByRole('button', { name: new RegExp(`^${disco.replace('.iso', '')}, ${consola}`) }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
    const pantalla = page.getByTestId('pantalla')
    const medida = () => pantalla.evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
    // Una muestra de la imagen a 32 x 24, para comparar lo mismo a distintas medidas; y cuántos colores hay, que no sea negra
    const muestra = () =>
      pantalla.evaluate((c: HTMLCanvasElement) => {
        const t = document.createElement('canvas')
        t.width = 32
        t.height = 24
        const g = t.getContext('2d')!
        g.imageSmoothingQuality = 'high'
        g.drawImage(c, 0, 0, 32, 24)
        return [...g.getImageData(0, 0, 32, 24).data]
      })
    const diferencia = (a: number[], b: number[]) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length
    const elegir = async (opcion: string) => {
      await page.getByRole('button', { name: 'Menú' }).click()
      await page.getByRole('button', { name: /^Pantalla/ }).click()
      await page.getByRole('radiogroup', { name: 'Mejorar imagen' }).getByRole('radio', { name: opcion }).click()
      // «Píxeles nítidos», solo en las consolas de 2D (v0.127.0)
      await expect(page.getByRole('switch', { name: 'Píxeles nítidos' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Volver al menú' }).click()
      await page.getByRole('button', { name: 'Seguir jugando' }).click()
    }
    // Sin mejora, la imagen de la consola, sin franjas negras
    await expect.poll(medida, { timeout: 20_000 }).toBe(base)
    // La imagen entera: en una máquina lenta, lo que espera a sus sombreadores no sale en los primeros fotogramas
    let antes: number[] = []
    let iguales = 0
    await expect
      .poll(
        async () => {
          const a = await muestra()
          iguales = antes.length && diferencia(a, antes) < 1 && new Set(a).size > 4 ? iguales + 1 : 0
          antes = a
          return iguales
        },
        { timeout: 60_000, intervals: [1000] },
      )
      .toBeGreaterThanOrEqual(3)
    // Con FSR, los puntos que ocupa en la pantalla
    await elegir('FSR 900')
    const enPantalla = await pantalla.evaluate((c: HTMLCanvasElement) => `${Math.round(parseFloat(c.style.width) * devicePixelRatio)}x${Math.round(parseFloat(c.style.height) * devicePixelRatio)}`)
    expect(Number(enPantalla.split('x')[0])).toBeGreaterThan(900)
    await expect.poll(medida, { timeout: 20_000 }).toBe(enPantalla)
    expect(diferencia(await muestra(), antes)).toBeLessThan(6)
    // En horizontal la imagen es más grande, y se escala a 1,1 millones de puntos como mucho (v0.142.0)
    const vertical = page.viewportSize()!
    await page.setViewportSize({ width: vertical.height, height: vertical.width })
    const puntos = async () => (await medida()).split('x').reduce((a, b) => a * Number(b), 1) / 1e6
    await expect.poll(puntos, { timeout: 20_000 }).toBeGreaterThan(1.09)
    expect(await puntos()).toBeLessThan(1.11)
    expect(diferencia(await muestra(), antes)).toBeLessThan(6)
    await page.setViewportSize(vertical)
    await expect.poll(medida, { timeout: 20_000 }).toBe(enPantalla)
    // «FSR 720» (v0.144.0): los puntos de 960 x 720
    await elegir('FSR 720')
    await expect.poll(puntos, { timeout: 20_000 }).toBeLessThan(0.7)
    expect(await puntos()).toBeGreaterThan(0.68)
    expect(diferencia(await muestra(), antes)).toBeLessThan(6)
    await elegir('FSR 900')
    await expect.poll(medida, { timeout: 20_000 }).toBe(enPantalla)
    // Y la del juego sigue siendo la suya para lo demás (los filtros de la pantalla van por sus puntos)
    // La miniatura de un guardado, a 640 x 480 aunque la imagen sea más grande
    await page.getByRole('button', { name: 'Guardar rápido' }).click()
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const bd = await new Promise<IDBDatabase>((si, no) => {
              const p = indexedDB.open('puchiemulator')
              p.onsuccess = () => si(p.result)
              p.onerror = () => no(p.error)
            })
            const e = await new Promise<{ ranura: string; captura?: ArrayBuffer }[]>((si) => {
              const p = bd.transaction('estados').objectStore('estados').getAll()
              p.onsuccess = () => si(p.result)
            })
            bd.close()
            const c = e.find((x) => x.ranura === 'rapida')?.captura
            if (!c) return ''
            const i = await createImageBitmap(new Blob([c]))
            return `${i.width}x${i.height}`
          }),
        { timeout: 20_000 },
      )
      .toBe('640x480')
    // Bordes: a la medida de la imagen del juego
    await elegir('Bordes')
    await expect.poll(medida, { timeout: 20_000 }).toContain(exacta)
    expect(diferencia(await muestra(), antes)).toBeLessThan(6)
    // Y quitarla deja la imagen de antes
    await elegir('No')
    await expect.poll(medida, { timeout: 20_000 }).toBe(base)
    expect(diferencia(await muestra(), antes)).toBeLessThan(3)
    const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
    expect(registro).toContain('Mejorar imagen cambiado')
    expect(registro).not.toContain('El emulador ha fallado')
  })

test('GameCube: con «Ahorrar batería» se dibuja una de cada dos imágenes, sin perder las que el juego guarda una sola vez (v0.122.0)', async ({ page, browserName }) => {
  const disco = rom('prueba-gc-ahorro.iso')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(210_000)
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, limite30: true }))
  })
  await page.goto('/')
  await selector(page).setInputFiles(disco)
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc-ahorro, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  // Dolphin deja sin dibujar parte de las imágenes del juego: cerca de la mitad, y muchas menos con la máquina de las pruebas ocupada
  const sinDibujar = async () => Math.max(0, ...(await deRegistro(page, 'Rendimiento')).map((r) => Number(r.detalle?.imagenesSinDibujar ?? 0)))
  await expect.poll(sinDibujar, { timeout: 90_000 }).toBeGreaterThan(0.04)
  // Los ocho cuadros de abajo, en verde: seis texturas que se pintan una sola vez, dos que se turnan y, el último, la imagen en la
  // que el juego se para, que es de las que no se dibujan
  const verdes = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return Array.from({ length: 8 }, (_, i) => {
        const [r, v, a] = g.getImageData(Math.round(((507 + 17 * i) * c.width) / 640), Math.round((462 * c.height) / 480), 1, 1).data
        return v > 150 && r < 100 && a < 100 ? 'verde' : `${r},${v},${a}`
      })
    })
  await expect.poll(verdes, { timeout: 60_000 }).toEqual(Array(8).fill('verde'))
  // Un estado lleva lo dibujado: las texturas que solo se pintan una vez siguen tras cargarlo (v0.138.0; antes, ruido)
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect.poll(async () => (await deRegistro(page, 'Guardado rápido')).length, { timeout: 30_000 }).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect.poll(async () => (await deRegistro(page, 'Estado cargado')).length, { timeout: 30_000 }).toBeGreaterThan(0)
  // El estado puede ser de una de las paradas cortas del disco: el octavo cuadro vuelve a verde en la última
  await page.waitForTimeout(2000)
  await expect.poll(verdes, { timeout: 30_000 }).toEqual(Array(8).fill('verde'))
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

for (const { disco, que } of [
  { disco: 'prueba-gc-borrados', que: 'lo que se borra tarde, las copias de un trozo borrado y los parámetros que no se mandan dejan la misma imagen, de x1 a x1,75 (v0.138.0)' },
  { disco: 'prueba-gc-aparte', que: 'lo que se dibuja en un trozo para copiarlo va a una imagen pequeña, y si algo no cabe vuelve a la grande, con la misma imagen, de x1 a x1,75 (v0.141.0)' },
  { disco: 'prueba-gc-juntar', que: 'los dibujos pequeños que se unen con otro anterior dejan la misma imagen que uno a uno, de x1 a x1,75 (v0.144.0)' },
])
  test(`GameCube: ${que}`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(150_000)
    await page.goto('/')
    await selector(page).setInputFiles(rom(`${disco}.iso`))
    await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
    await entrar(page, 'GameCube')
    await page.getByRole('button', { name: new RegExp(`^${disco}, GameCube`) }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
    const medida = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
    // Los ocho cuadros de abajo, en verde (`borrados` y `aparte` en scripts/gc_disco/prueba.c dicen qué mira cada uno)
    const verdes = () =>
      page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
        const t = document.createElement('canvas')
        t.width = c.width
        t.height = c.height
        const g = t.getContext('2d')!
        g.drawImage(c, 0, 0)
        return Array.from({ length: 8 }, (_, i) => {
          const [r, v, a] = g.getImageData(Math.round(((507 + 17 * i) * c.width) / 640), Math.round((462 * c.height) / 480), 1, 1).data
          return v > 200 && r < 50 && a < 50 ? 'verde' : `${r},${v},${a}`
        })
      })
    await expect.poll(verdes, { timeout: 60_000 }).toEqual(Array(8).fill('verde'))
    if (disco === 'prueba-gc-aparte') {
      const medidas = async (cual: string) => Math.max(0, ...(await deRegistro(page, 'Rendimiento')).map((r) => Number(r.detalle?.[cual] ?? 0)))
      await expect.poll(() => medidas('glApartes'), { timeout: 60_000 }).toBeGreaterThan(1)
      await expect.poll(() => medidas('glPegados'), { timeout: 60_000 }).toBeGreaterThan(0)
    }
    if (disco === 'prueba-gc-juntar') {
      const juntados = async () => Math.max(0, ...(await deRegistro(page, 'Rendimiento')).map((r) => Number(r.detalle?.glJuntados ?? 0)))
      await expect.poll(juntados, { timeout: 60_000 }).toBeGreaterThan(3)
    }
    // Con decimales, las zonas que se copian tienen que caer en su sitio (x1,25 y x1,75, v0.140.0)
    for (const [f, lienzo] of [['x1,25', '800x600'], ['x1,5', '960x720'], ['x1,75', '1120x840']] as const) {
      await page.getByRole('button', { name: 'Menú' }).click()
      await page.getByRole('button', { name: /^Pantalla/ }).click()
      await page.getByRole('radiogroup', { name: 'Resolución de GameCube' }).getByRole('radio', { name: f, exact: true }).click()
      await page.getByRole('button', { name: 'Volver al menú' }).click()
      await page.getByRole('button', { name: 'Seguir jugando' }).click()
      await expect.poll(medida, { timeout: 30_000, message: f }).toBe(lienzo)
      await expect.poll(verdes, { timeout: 60_000, message: f }).toEqual(Array(8).fill('verde'))
    }
    expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
  })

test('GameCube: un juego a 60 que no llega a su velocidad dibuja la mitad de imágenes (v0.123.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  // El de las copias: 60 imágenes por segundo y, sin tarjeta gráfica, este navegador no llega
  await selector(page).setInputFiles(rom('prueba-gc-carga.iso'))
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc-carga, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  const detalle = async () => (await deRegistro(page, 'Rendimiento')).map((r) => r.detalle ?? {}).filter((d) => d.menosImagenes === 1 && d.imagenesSinDibujar > 0.2).length
  await expect.poll(detalle, { timeout: 100_000 }).toBeGreaterThan(0)
})

for (const [cuantos, pone] of [['uno', ''], ['dos hilos', 'dosHilosGc']])
  test(`GameCube: una copia de la imagen encima de la cola de órdenes no borra las que quedan por leer, con ${cuantos} (v0.181.0)`, async ({ page, browserName }) => {
    const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin.wasm', import.meta.url))
    test.skip(!existsSync(nucleo), 'Sin el núcleo de Dolphin')
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(120_000)
    if (pone) await page.addInitScript((k) => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, ultimaCopia: Date.now(), [k]: true })), pone)
    await page.goto('/')
    await selector(page).setInputFiles(rom('prueba-gc-cola.iso'))
    await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
    await entrar(page, 'GameCube')
    await page.getByRole('button', { name: /^prueba-gc-cola, GameCube/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
    // Resident Evil esperaba para siempre: el fondo, en su azul oscuro; en rojo si la copia ha borrado lo que venía detrás
    const cerca = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 20)
    await expect.poll(async () => cerca(await colorEn(page, 0.5, 0.02), [24, 24, 64]), { timeout: 40_000 }).toBe(true)
  })

test('GameCube: un juego que vacía la caché de los 4 GB de direcciones al arrancar no se queda en negro (v0.171.0)', async ({ page, browserName }) => {
  const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin.wasm', import.meta.url))
  const disco = rom('prueba-gc-cache.iso')
  test.skip(!existsSync(nucleo) || !existsSync(disco), 'Sin el núcleo de Dolphin o el disco de prueba de GameCube')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(disco)
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc-cache, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  // 130 millones de vueltas (Super Mario Sunshine). El cuadro, en verde si el bucle ha llegado justo al final
  const punto = (x: number, y: number) =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)], [x / 640, y / 480])
  const cerca = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 30)
  await expect.poll(async () => cerca(await punto(550, 462), [40, 200, 41]), { timeout: 40_000 }).toBe(true)
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

test('GameCube: los dos discos de un juego van juntos, se cambian y cada guardado recuerda el suyo (v0.175.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  // Los nombres no dicen qué disco es cada uno: lo dice la cabecera
  await selector(page).setInputFiles([
    { name: 'segundo.iso', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-gc-disco2.iso')) },
    { name: 'Pareja.iso', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-gc-disco1.iso')) },
  ])
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await expect(page.getByRole('button', { name: /^Pareja, GameCube/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: /^segundo, GameCube/ })).toHaveCount(0)
  // El cuadro de abajo: azul con el disco 1, verde con el 2, rojo con la tapa abierta. Lo lee del propio disco
  const cuadro = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      const [r, v, a] = g.getImageData(Math.floor((c.width * 550) / 640), Math.floor((c.height * 462) / 480), 1, 1).data
      return a > 180 && v < 120 ? 'disco 1' : v > 160 && a < 80 ? 'disco 2' : r > 180 && v < 80 ? 'abierta' : `${r},${v},${a}`
    })
  const puesto = (que: string) => expect.poll(cuadro, { timeout: 30_000 }).toBe(que)
  const abrir = async () => {
    await page.getByRole('button', { name: /^Pareja, GameCube/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  }
  await abrir()
  await puesto('disco 1')
  // A mano, desde el menú
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Disco 1 de 2/ }).click()
  await page.getByRole('radio', { name: 'Disco 2' }).click()
  await expect(page.getByText('Disco 2 puesto')).toBeVisible()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await puesto('disco 2')
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  // El juego pide el otro (Y): se pone solo, y el menú lo sabe
  await page.keyboard.press('KeyA', { delay: 200 })
  await puesto('disco 1')
  await page.getByRole('button', { name: 'Menú' }).click()
  await expect(page.getByRole('button', { name: /^Disco 1 de 2/ })).toBeVisible()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  // El guardado es del disco 2, y «Deshacer» vuelve al 1. El juego lee cada disco: con otro puesto saldría gris al pedirlo
  await page.getByRole('button', { name: 'Cargar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await puesto('disco 2')
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await puesto('disco 1')
  await page.getByRole('button', { name: 'Cargar rápido', exact: true }).click()
  await puesto('disco 2')
  // Al seguir donde se dejó, el disco 2; desde el principio, el 1
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await expect(page.getByTestId('biblioteca')).toBeVisible({ timeout: 20_000 })
  await abrir()
  await puesto('disco 2')
  await page.keyboard.press('KeyA', { delay: 200 })
  await puesto('disco 1')
  await page.keyboard.press('KeyA', { delay: 200 })
  await puesto('disco 2')
  await page.getByRole('button', { name: 'Menú' }).click()
  await expect(page.getByRole('button', { name: /^Disco 2 de 2/ })).toBeVisible()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /Opciones de Pareja/ }).click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  await puesto('disco 1')
  await page.getByRole('button', { name: 'Menú' }).click()
  await expect(page.getByRole('button', { name: /^Disco 1 de 2/ })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toMatch(/El emulador ha fallado|No se pudo/)
})

test('GameCube: un juego que cambia su propio código al arrancar también se traduce, con el código de la memoria (v0.81.16)', async ({ page, browserName }) => {
  const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin.wasm', import.meta.url))
  const disco = rom('prueba-gc-cambia.iso')
  test.skip(!existsSync(nucleo) || !existsSync(disco), 'Sin el núcleo de Dolphin o el disco de prueba de GameCube')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(disco)
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc-cambia, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  const leerRastro = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
        .filter((e) => e.m === 'Arranque de GameCube')
        .map((e) => JSON.parse(e.x ?? '{}') as Record<string, number | string>),
    )
  // El programa cambia una instrucción al arrancar: el ejecutable de la memoria ya no es el del disco. Hasta la
  // v0.81.15 la app esperaba a verlo tal cual y el juego se quedaba sin traducir (Mario Power Tennis)
  await expect.poll(async () => (await leerRastro()).some((r) => r.paso === 'traducido'), { timeout: 60_000 }).toBe(true)
  const cambio = (await leerRastro()).find((r) => r.paso === 'ejecutable cambiado por el juego')
  expect(cambio?.trPalabras).toBe(1)
  expect(cambio?.trSecciones).toBe(1)
  await expect
    .poll(async () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').join('\n')), { timeout: 60_000 })
    .toContain('"trActivo":1')
  // Con el código traducido de la memoria, la función cambiada devuelve lo nuevo: el cuadro de abajo, en verde.
  // Con el del disco saldría rojo
  const punto = (x: number, y: number) =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)], [x / 640, y / 480])
  const cerca = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 30)
  await expect.poll(async () => cerca(await punto(550, 462), [40, 200, 41]), { timeout: 30_000 }).toBe(true)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
  expect(registro).not.toContain('"trCambio":')
})

test('GameCube a x1,5: el núcleo dibuja a 960 x 720 con la misma imagen (v0.81.19), y se cambia con el juego en marcha (v0.129.0)', async ({ page, browserName }) => {
  const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin.wasm', import.meta.url))
  const disco = rom('prueba-gc.iso')
  test.skip(!existsSync(nucleo) || !existsSync(disco), 'Sin el núcleo de Dolphin o el disco de prueba de GameCube')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), resolucionGc: '1.5' })))
  await page.goto('/')
  await selector(page).setInputFiles(disco)
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  const medida = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  await expect.poll(medida, { timeout: 30_000 }).toBe('960x720')
  const punto = (x: number, y: number) =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)], [x / 640, y / 480])
  const cerca = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 30)
  // Los cuadros, la textura, la profundidad y la copia con paleta, en su sitio con el EFB a 960 x 792
  const imagen = async () => [cerca(await punto(80, 80), [220, 41, 40]), cerca(await punto(480, 80), [0, 254, 255]), cerca(await punto(620, 80), [40, 200, 40]), cerca(await punto(620, 170), [0, 255, 0]), cerca(await punto(168, 170), [127, 127, 127])]
  await expect.poll(imagen, { timeout: 60_000 }).toEqual([true, true, true, true, true])
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop()?.x ?? '')
  expect(abierto).toContain('"resolucion":"x1,5"')
  // En el menú, los cuatro factores con la medida debajo
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  const grupo = page.getByRole('radiogroup', { name: 'Resolución de GameCube' })
  for (const f of ['x1', 'x1,5', 'x2', 'x3']) await expect(grupo.getByRole('radio', { name: f, exact: true })).toBeVisible()
  await expect(grupo.getByRole('radio', { name: 'x1,5', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('960 x 720')).toBeVisible()
  // En marcha, sin volver a abrir el juego (v0.129.0): la imagen, en su sitio, y lo que dice el núcleo
  for (const [f, ancho] of [['x2', 1280], ['x1', 640], ['x3', 1920], ['x1,5', 960]] as const) {
    if (!(await grupo.count())) {
      await page.getByRole('button', { name: 'Menú' }).click()
      await page.getByRole('button', { name: /^Pantalla/ }).click()
    }
    await grupo.getByRole('radio', { name: f, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect.poll(medida, { timeout: 30_000 }).toBe(`${ancho}x${(ancho * 3) / 4}`)
    await expect(page.getByText(`Imagen a ${f}`, { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect.poll(imagen, { timeout: 30_000, message: f }).toEqual([true, true, true, true, true])
  }
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro.match(/"m":"Juego abierto"/g)).toHaveLength(1)
  expect(registro).not.toContain('El emulador ha fallado')
})

test('GameCube con el dibujo en otro hilo (F-Zero GX, v0.95.1): activado solo, la misma imagen, mando, avance rápido, captura y estados, que valen también con un hilo', async ({ page, browserName }, info) => {
  const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin2h.wasm', import.meta.url))
  const disco = rom('prueba-gc.iso')
  test.skip(!existsSync(nucleo) || !existsSync(disco), 'Sin el núcleo de Dolphin o el disco de prueba de GameCube')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(240_000)
  // Sin el ahorro automático por el calor (v0.215.0): con la máquina de las pruebas cargada se activaba, y su aviso tapaba «Guardado rápido»
  await page.addInitScript(() => localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ bienvenidaVista: true, coloresConsola: false, ultimaCopia: Date.now(), ahorroCalor: false })))
  type Entrada = { m: string; x?: string }
  const anotado = (m: string) => page.evaluate((m) => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as Entrada[]).filter((e) => e.m === m).map((e) => e.x ?? ''), m)
  // La app aislada, como desde la segunda vez que se abre
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
  // El disco de prueba propio con el código de F-Zero GX: Dolphin le pone sus ajustes, que piden un hilo
  const datos = Buffer.from(readFileSync(disco))
  datos.write('GFZE99', 0, 'latin1')
  await selector(page).setInputFiles([{ name: 'orden.iso', mimeType: 'application/octet-stream', buffer: datos }])
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^orden, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  expect((await anotado('Juego abierto')).pop()).toContain('"hilos":2')
  // Menos retraso (v0.174.0): el campo acaba en la copia de la imagen, y las imágenes van acompasadas con la pantalla
  await expect.poll(async () => (await anotado('Rendimiento')).join(' '), { timeout: 60_000 }).toMatch(/"msEsperaPantalla":[\s\S]*"cortes":(0\.[1-9]|1)/)

  const punto = (x: number, y: number) =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)], [x / 640, y / 480])
  const cerca = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 30)
  const imagen = async () => [cerca(await punto(80, 80), [220, 41, 40]), cerca(await punto(480, 80), [0, 254, 255]), cerca(await punto(620, 80), [40, 200, 40]), cerca(await punto(620, 170), [0, 255, 0]), cerca(await punto(168, 170), [127, 127, 127]), cerca(await punto(618, 420), [0, 255, 0]) && cerca(await punto(630, 340), [0, 255, 0])]
  const bien = [true, true, true, true, true, true]
  const boton = async () => {
    await pulsar(page, 'A', 100)
    await expect.poll(async () => cerca(await punto(60, 240), [240, 240, 240]), { timeout: 30_000 }).toBe(true)
    await page.mouse.up()
    await expect.poll(async () => cerca(await punto(60, 240), [64, 64, 64]), { timeout: 30_000 }).toBe(true)
  }
  await expect.poll(imagen, { timeout: 60_000 }).toEqual(bien)
  await boton()
  // Las órdenes en orden, con sus avisos de «dibujado»
  await expect.poll(async () => (await anotado('Rendimiento')).pop() ?? '', { timeout: 60_000 }).toMatch(/"hilos":2.*"orden":"libre","avisosDibujo":[1-9]/)
  // La entrega por partes (v0.151.0), aquí medida en el hilo de dibujo: órdenes, tarjeta e imagen, en ms por imagen medida
  // (con la máquina cargada, la primera medida puede llegar antes de la imagen 32: entonces sale en la siguiente)
  // Desde la v0.152.0, con una cuarta cifra: el envío de la imagen al motor
  await expect.poll(async () => (await anotado('Rendimiento')).join('\n'), { timeout: 50_000 }).toMatch(/"entregaPartes":"[\d.]+\/[\d.]+\/[\d.]+\/[\d.]+"/)
  // Estados: guardar, cargar, y el juego sigue
  await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 30_000 })
  await boton()

  // Avance rápido, y vuelta a la velocidad normal
  for (const v of ['x2', 'x4', 'x1']) {
    await page.getByRole('button', { name: /^Avance rápido/ }).click()
    if (v !== 'x1') await expect(page.getByTestId('marca-avance')).toHaveText(v)
    else await expect(page.getByTestId('marca-avance')).toHaveCount(0)
  }
  await boton()
  // Otra resolución en marcha (v0.129.0): la cambia el hilo de dibujo, en su lienzo
  for (const [f, ancho] of [['x2', 1280], ['x1', 640]] as const) {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: 'Resolución de GameCube' }).getByRole('radio', { name: f, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect.poll(() => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => c.width), { timeout: 30_000 }).toBe(ancho)
    await expect(page.getByText(`Imagen a ${f}`, { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect.poll(imagen, { timeout: 30_000, message: f }).toEqual(bien)
  }
  await boton()
  // La captura de un fotograma, que graba el hilo de dibujo
  await page.getByRole('button', { name: 'Menú' }).click()
  const descarga = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Capturar fotograma' }).click()
  await page.getByRole('button', { name: 'Guardar', exact: true }).click({ timeout: 30_000 })
  const ruta = info.outputPath('fotograma.zip')
  await (await descarga).saveAs(ruta)
  const grabacion = Object.values(unzipSync(new Uint8Array(readFileSync(ruta))))[0]
  expect(new DataView(grabacion.buffer, grabacion.byteOffset).getUint32(0, true)).toBe(0x0d01f1f0)
  await boton()

  // Quitar el interruptor lo reabre en el mismo punto con un hilo; y al revés
  for (const hilos of [1, 2]) {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    const interruptor = page.getByRole('switch', { name: 'Dibujar en otro hilo' })
    await expect(interruptor).toHaveAttribute('aria-checked', hilos === 1 ? 'true' : 'false')
    await expect(page.getByRole('switch', { name: 'Dos hilos de GameCube' })).toHaveCount(0)
    await interruptor.click()
    await page.getByRole('button', { name: 'Volver' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect.poll(async () => (await anotado('Juego abierto')).pop() ?? '', { timeout: 90_000 }).toMatch(new RegExp(`"hilos":${hilos}\\b`))
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
    expect((await anotado('Juego abierto')).pop()).toContain('"reabierto":true')
    await expect.poll(imagen, { timeout: 60_000 }).toEqual(bien)
    // Un estado guardado con el dibujo aparte, cargado con un hilo (y otra vez con el dibujo aparte)
    await page.getByRole('button', { name: 'Cargar rápido' }).click()
    await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 30_000 })
    await boton()
    if (hilos === 1) {
      // Y al revés: el que queda es de un hilo
      await page.getByRole('button', { name: 'Guardar rápido', exact: true }).click()
      await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 30_000 })
    }
  }
  // Salir y volver a abrirlo donde se dejó
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /^orden, GameCube/ }).first().click()
  await expect.poll(async () => (await anotado('Juego abierto')).length, { timeout: 90_000 }).toBe(4)
  await expect.poll(imagen, { timeout: 60_000 }).toEqual(bien)
  await boton()
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

test('GameCube: los discos se reconocen por su cabecera, con su tarjeta en el inicio, y los de Wii no se añaden', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  await page.goto('/')
  await selector(page).setInputFiles([
    { name: 'Prueba GC (USA).iso', mimeType: 'application/octet-stream', buffer: discoDeMentira('gc', 'GPRE01', 'PRUEBA GC') },
    { name: 'Prueba Wii.iso', mimeType: 'application/octet-stream', buffer: discoDeMentira('wii', 'RPRE01', 'PRUEBA WII') },
  ])
  await expect(page.getByText(/Juego añadido a GameCube, «Prueba Wii\.iso» no se ha añadido: es un disco de Wii/)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('consolas').getByRole('button', { name: 'GameCube, 1 juego', exact: true })).toBeVisible()
  await entrar(page, 'GameCube')
  await expect(page.getByRole('heading', { name: 'GameCube' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Prueba GC \(USA\), GameCube/ })).toBeVisible()
})

test('GameCube con Dolphin: abre el disco de prueba, mando de GameCube, estados y el código del juego en un .zip', async ({ page, browserName }, info) => {
  const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin.wasm', import.meta.url))
  const disco = rom('prueba-gc.iso')
  test.skip(!existsSync(nucleo) || !existsSync(disco), 'Sin el núcleo de Dolphin o el disco de prueba de GameCube')
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  await selector(page).setInputFiles(disco)
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /^prueba-gc, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'indigo')
  const abierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(abierto?.x).toContain('"ritmo":"propio"')
  expect(abierto?.x).toContain('"resolucion":"x1"')
  // El mando de GameCube: palanca, palanca C, cruceta pequeña, A, B, X, Y, Z, L, R y Start, sin Select
  const mando = page.getByTestId('mando')
  for (const n of ['A', 'B', 'X', 'Y', 'Z', 'L', 'R', 'Start']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByRole('button', { name: 'Select', exact: true })).toHaveCount(0)
  await expect(mando.getByTestId('palanca-izquierda')).toBeVisible()
  await expect(mando.getByTestId('palanca-derecha')).toBeVisible()
  await expect(mando.getByLabel('Cruceta')).toBeVisible()

  // La imagen del disco de prueba (scripts/gc_disco/README.md): cuadros de color y la textura
  const punto = (x: number, y: number) =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)], [x / 640, y / 480])
  const cerca = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 30)
  // Profundidad (v0.81.10, el de la derecha): verde cercano y rojo lejano encima; con la profundidad al revés salía
  // rojo. Con los sombreadores sin parar el juego (v0.81.17), cada parte sale en la imagen en que su combinación
  // está lista: se espera a todas. Copia con paleta (v0.81.19, debajo): una copia del EFB leída como C8 con su
  // paleta, verde; sin la paleta en una textura 2D (WebGL 2 no tiene búferes de texturas) salía rojo. Alfa de destino
  // constante a 0 (v0.113.0, debajo): verde; se perdía y salía rojo, y en Mario Golf, Mario en negro.
  // Caras que se descartan (v0.117.0, debajo): cuatro tipos de triángulos en filas, la columna izquierda sin la cara
  // de detrás y la derecha sin la de delante, que se unen en un dibujo dándoles la vuelta
  const caras = async () => {
    for (const y of [300, 340, 380, 420]) for (const x of [618, 630]) if (!cerca(await punto(x, y), [0, 255, 0])) return false
    return true
  }
  const imagen = async () => [cerca(await punto(80, 80), [220, 41, 40]), cerca(await punto(180, 80), [40, 200, 41]), cerca(await punto(480, 80), [0, 254, 255]), cerca(await punto(620, 80), [40, 200, 40]), cerca(await punto(620, 170), [0, 255, 0]), cerca(await punto(624, 240), [0, 255, 0]), await caras()]
  await expect.poll(imagen, { timeout: 60_000 }).toEqual([true, true, true, true, true, true, true])
  // A pulsada: su indicador se enciende
  expect(cerca(await punto(60, 240), [64, 64, 64])).toBe(true)
  await pulsar(page, 'A', 100)
  await expect.poll(async () => cerca(await punto(60, 240), [240, 240, 240]), { timeout: 30_000 }).toBe(true)
  await page.mouse.up()
  // El código del juego, traducido a WebAssembly: lo dice la primera medida de «Rendimiento»
  await expect
    .poll(async () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').join('\n')), { timeout: 60_000 })
    .toContain('"trActivo":1')
  // Los cambios de la cara que se descarta del cuadro de abajo a la derecha no parten el dibujo (v0.117.0)
  await expect
    .poll(async () => page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => e.x ?? '').join('\n')), { timeout: 60_000 })
    .toMatch(/"glCaras":[1-9]/)
  // La entrega por partes (v0.151.0), aquí medida por el motor al llevarse la imagen: órdenes, tarjeta e imagen
  // (con la máquina cargada, la primera medida puede llegar antes de la imagen 32: entonces sale en la siguiente)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? ''), { timeout: 50_000 }).toMatch(/entregaPartes\\":\\"[\d.]+\/[\d.]+\/[\d.]+/)
  // Sonido (v0.81.8): el tono del disco de prueba llega a la app. Con la salida «No Audio Output», el
  // mezclador de Dolphin tenía la frecuencia a 0 y tiraba todo: ningún juego sonaba
  await expect
    .poll(
      async () =>
        page.evaluate(() =>
          Math.max(0, ...(JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Rendimiento').map((e) => Number(/"sonidoSeg":([\d.]+)/.exec(e.x ?? '')?.[1] ?? 0))),
        ),
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)
  // Memoria de Dolphin (v0.81.2): con 934 MB, iOS cerraba la app al abrir F-Zero GX
  const memorias = await page.evaluate(() =>
    (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
      .filter((e) => e.m === 'Rendimiento' && (e.x ?? '').includes('memMb'))
      .map((e) => Number(/"memMb":(\d+)/.exec(e.x ?? '')?.[1])),
  )
  expect(memorias.length).toBeGreaterThan(0)
  // Desde la v0.81.6 se amplía al abrir hasta unos 416 MB (lo que no se toca no ocupa en el iPhone)
  for (const mb of memorias) expect(mb).toBeLessThanOrEqual(480)
  // Rastro del arranque (v0.81.4): arranque de la consola, código traducido y los primeros campos
  const leerRastro = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[])
        .filter((e) => e.m === 'Arranque de GameCube')
        .map((e) => JSON.parse(e.x ?? '{}') as Record<string, number | string>),
    )
  await expect.poll(async () => (await leerRastro()).some((r) => r.paso === 'campo' && r.campos === 30), { timeout: 60_000 }).toBe(true)
  const rastro = await leerRastro()
  const pasos = rastro.map((r) => r.paso)
  for (const p of ['consola', 'traduciendo', 'traducido', 'campo']) expect(pasos).toContain(p)
  // La traducción va en su propio hilo (v0.81.14): el juego no se para mientras se traduce
  expect(rastro.find((r) => r.paso === 'traduciendo')?.aparte).toBe(1)
  // Y se guarda en el iPhone, con lo que ocupa en el registro (v0.81.15)
  await expect.poll(async () => (await leerRastro()).find((r) => r.paso === 'caché guardada' && r.trQue === 'ejecutable')?.trCacheKb, { timeout: 30_000 }).toBeGreaterThan(0)
  expect((await leerRastro()).some((r) => r.paso === 'caché sin guardar')).toBe(false)
  // Memoria de Dolphin ampliada al abrir (v0.81.6): 256 MB más 160
  expect(Number(rastro.find((r) => r.paso === 'consola')?.memMb)).toBeGreaterThanOrEqual(416)
  expect(rastro.find((r) => r.paso === 'traducido')?.trFunciones).toBeGreaterThan(0)
  // Los pasos de los gráficos (`dibujo` y `lista`, v0.98.1) llegan del hilo de dibujo, sin la memoria
  for (const r of rastro.filter((r) => r.memMb !== undefined)) expect(Number(r.memMb)).toBeLessThanOrEqual(480)
  // Dónde está la consola en cada paso (v0.81.5): el código del disco de prueba está en 0x80003100
  const campo30 = rastro.find((r) => r.paso === 'campo' && r.campos === 30)
  expect(String(campo30?.pc)).toMatch(/^80[0-9a-f]{6}$/)
  expect(String(campo30?.lr)).toMatch(/^[0-9a-f]{8}$/)
  expect(rastro.some((r) => r.paso === 'campo' && r.campos === 10)).toBe(true)

  // Estados: Dolphin los guarda entre campos
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 30_000 })

  // El código del juego, en un .zip con el main.dol y la lista de ficheros
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Enviar el código del juego' }).click()
  const descarga = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  const d = await descarga
  expect(d.suggestedFilename()).toMatch(/^codigo-gc-.*\.zip$/)
  const ruta = info.outputPath('codigo.zip')
  await d.saveAs(ruta)
  const dentro = unzipSync(new Uint8Array(readFileSync(ruta)))
  expect(Object.keys(dentro)).toContain('main.dol')
  expect(Object.keys(dentro)).toContain('ficheros.txt')

  // Capturar fotograma (v0.81.9): la grabación de Dolphin de dos imágenes (.dff), para reproducirla fuera.
  // El menú sigue abierto; capturar lo cierra y el juego sigue
  const descargaDff = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Capturar fotograma' }).click()
  await page.getByRole('button', { name: 'Guardar', exact: true }).click({ timeout: 30_000 })
  const dff = await descargaDff
  expect(dff.suggestedFilename()).toMatch(/^PuchiEmulator-fotograma-[\d-]+\.zip$/)
  const rutaDff = info.outputPath('fotograma.zip')
  await dff.saveAs(rutaDff)
  const dentroDff = unzipSync(new Uint8Array(readFileSync(rutaDff)))
  expect(Object.keys(dentroDff)).toEqual([expect.stringMatching(/^captura-.+\.dff$/)])
  const grabacion = Object.values(dentroDff)[0]
  // La cabecera de los ficheros de Dolphin (FifoDataFile) y algo dentro
  expect(new DataView(grabacion.buffer, grabacion.byteOffset).getUint32(0, true)).toBe(0x0d01f1f0)
  expect(grabacion.length).toBeGreaterThan(10_000)
  // Después de capturar, el juego sigue: A vuelve a encender su indicador
  await pulsar(page, 'A', 100)
  await expect.poll(async () => cerca(await punto(60, 240), [240, 240, 240]), { timeout: 30_000 }).toBe(true)
  await page.mouse.up()
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).toContain('Fotograma capturado')
  expect(registro).not.toContain('El emulador ha fallado')

  // Lo traducido se guarda en el iPhone (v0.81.14): al volver a abrir el juego, el ejecutable sale de la caché
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /^prueba-gc, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  await expect.poll(async () => (await leerRastro()).some((r) => r.paso === 'ejecutable de la caché'), { timeout: 60_000 }).toBe(true)
  expect(Number((await leerRastro()).filter((r) => r.paso === 'caché').pop()?.trCacheFicheros)).toBeGreaterThanOrEqual(1)
  // Y la lista de sombreadores de la vez anterior (v0.81.15): Dolphin la prepara entera al arrancar
  const reabierto = await page.evaluate(() => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === 'Juego abierto').pop())
  expect(reabierto?.x).toContain('"sombreadores":true')
  expect(Number((await leerRastro()).filter((r) => r.listaSombreadores).pop()?.listaSombreadores)).toBeGreaterThan(0)
  // Y las clases de copia de la imagen que usa el juego, que se hacían en mitad de la partida (v0.179.0)
  expect(Number((await leerRastro()).filter((r) => r.copiasPedidas).pop()?.copiasPedidas)).toBeGreaterThan(0)
  await expect.poll(async () => cerca(await punto(80, 80), [220, 41, 40]), { timeout: 60_000 }).toBe(true)
})

test('partidas con Windows: se llevan en un .zip, vuelven y el juego las lee; si se ha jugado en los dos, se pregunta (v0.164.0)', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-gc.iso'))
  await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  // El contador que el disco de prueba guarda en la tarjeta con Start se ve en bits, abajo
  const contador = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d', { willReadFrequently: true })!
      g.drawImage(c, 0, 0)
      const luz = (x: number, y: number) => g.getImageData(Math.floor((c.width * x) / 640), Math.floor((c.height * y) / 480), 1, 1).data[0]
      // Sin imagen todavía, el cuadro rojo de arriba no está
      if (luz(80, 80) < 150) return -1
      return [0, 1, 2, 3].reduce((n, i) => n + (luz(248 + 20 * (7 - i), 464) > 150 ? 1 << i : 0), 0)
    })
  const abrir = async () => {
    await page.getByRole('button', { name: /^prueba-gc, GameCube/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 90_000 })
  }
  const salir = async () => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
    await expect(page.getByTestId('biblioteca')).toBeVisible()
  }
  const guardar = async (n: number) => {
    // Hasta que se ve lo que lleva guardado, el disco no lee el mando
    await expect.poll(contador, { timeout: 30_000 }).toBe(n - 1)
    await pulsar(page, 'Start', 200)
    await page.mouse.up()
    await expect.poll(contador, { timeout: 30_000 }).toBe(n)
  }
  const ajustes = async () => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
    await page.getByRole('button', { name: /^Sincronizar con el ordenador/ }).click()
  }
  const llevar = async (nombre: string) => {
    const descarga = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Enviar al ordenador' }).click()
    const d = await descarga
    expect(d.suggestedFilename()).toMatch(/^Partidas del iPhone \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.zip$/)
    const ruta = info.outputPath(nombre)
    await d.saveAs(ruta)
    return unzipSync(new Uint8Array(readFileSync(ruta)))
  }
  type Indice = { origen: string; juegos: { huella: string; previas: string[]; carpeta: string; ficheros: string[] }[] }
  const indice = (z: Record<string, Uint8Array>) => JSON.parse(strFromU8(z['puchiemulator.json'])) as Indice
  // Lo jugado en Windows: el contador del disco de prueba, con otro valor, y las partidas de las que viene
  const deWindows = (z: Record<string, Uint8Array>, valor: number, previas: string[]) => {
    const i = indice(z)
    const j = i.juegos[0]
    const ruta = Object.keys(z).find((r) => r.endsWith(j.ficheros[0]))!
    const gci = z[ruta].slice()
    expect(strFromU8(gci.subarray(64, 72))).toBe('PUCHIGC1')
    new DataView(gci.buffer).setUint32(72, valor)
    new DataView(gci.buffer).setUint32(76, ~valor >>> 0)
    i.origen = 'windows'
    j.previas = previas
    j.huella = huella('gc', [{ ruta: j.ficheros[0], datos: gci }])
    return { name: 'Partidas de Windows.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ ...z, [ruta]: gci, 'puchiemulator.json': Buffer.from(JSON.stringify(i)) })) }
  }

  await abrir()
  await expect.poll(contador, { timeout: 60_000 }).toBe(0)
  await guardar(1)
  await salir()
  await ajustes()
  const una = await llevar('una.zip')
  // Lo que entiende Dolphin en Windows: el fichero .gci de la partida
  expect(indice(una).juegos[0].ficheros).toEqual([expect.stringMatching(/^99-ZPCE-.*\.gci$/)])
  await page.goto('/')
  await entrar(page, 'GameCube')
  await abrir()
  await guardar(2)
  await salir()
  await ajustes()
  const dos = await llevar('dos.zip')
  // Ha seguido jugando después de guardar dentro del juego: lo dice antes de llevarlas
  await page.evaluate(
    () =>
      new Promise<void>((bien, mal) => {
        const p = indexedDB.open('puchiemulator')
        p.onerror = () => mal(p.error)
        p.onsuccess = () => {
          const tx = p.result.transaction(['juegos', 'sesiones'], 'readwrite')
          const juegos = tx.objectStore('juegos').getAll()
          juegos.onsuccess = () => {
            const j = juegos.result[0]
            tx.objectStore('sesiones').add({ juegoId: j.id, nombre: j.nombre, sistema: j.sistema, inicio: Date.now(), fin: Date.now() + 30 * 60_000, ms: 20 * 60_000 })
          }
          tx.oncomplete = () => (p.result.close(), bien())
          tx.onerror = () => mal(tx.error)
        }
      }),
  )
  await page.getByRole('button', { name: 'Enviar al ordenador' }).click()
  const atras = page.getByTestId('partidas-atrasadas')
  await expect(atras.getByText('Llegarán a un punto anterior')).toBeVisible()
  await expect(atras.getByText(/^GameCube, guardado hoy a las .* y 20 min jugados después$/)).toBeVisible()
  await page.screenshot({ path: info.outputPath('atrasadas.png') })
  const asi = page.waitForEvent('download')
  await atras.getByRole('button', { name: 'Llevarlas así' }).click()
  await asi
  await expect(atras).toBeHidden()
  const huellas = [indice(una).juegos[0].huella, indice(dos).juegos[0].huella]
  expect(huellas[0]).not.toBe(huellas[1])

  // La primera que llevó: el iPhone ha jugado después
  const hoja = page.getByTestId('partidas-windows')
  const traer = (f: { name: string; mimeType: string; buffer: Buffer }) => page.getByTestId('selector-partidas-windows').setInputFiles(f)
  await traer(deWindows(una, 1, []))
  // Nada que elegir: desde la v0.222.0 se dice y ya está
  await expect(page.getByText(/^Al día con el ordenador/)).toBeVisible()
  // Jugada en los dos desde la primera: hay que elegir, y sin elegir no cambia nada
  await traer(deWindows(una, 7, [huellas[0]]))
  await expect(hoja.getByText('Has jugado en los dos sitios: elige')).toBeVisible()
  await expect(hoja.getByRole('button', { name: 'Listo' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('elige.png') })
  await hoja.getByRole('button', { name: 'Listo' }).click()
  await expect(hoja).toBeHidden()
  // Jugada en Windows después de la del iPhone: se actualiza
  await traer(deWindows(una, 5, huellas))
  await expect(hoja.getByText('Se actualizan en el iPhone')).toBeVisible()
  await hoja.getByRole('button', { name: 'Actualizar 1 partida' }).click()
  await expect(page.getByText('1 partida actualizada')).toBeVisible()
  // Y Dolphin lee la tarjeta que ha hecho la app con ella
  await page.goto('/')
  await entrar(page, 'GameCube')
  await abrir()
  await expect.poll(contador, { timeout: 60_000 }).toBe(5)
  await guardar(6)
  await salir()
  // Un fichero cualquiera no se abre
  await ajustes()
  await page.getByTestId('selector-partidas-windows').setInputFiles({ name: 'nada.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'a.txt': Buffer.from('a') })) })
  await expect(hoja).toHaveCount(0)
  await expect(page.getByRole('status').or(page.getByRole('alert')).filter({ hasText: /partidas/i }).first()).toBeVisible()
})

/**
 * Una tarjeta gráfica lenta, delante del núcleo de Dolphin (v0.98.1): cada programa del juego tarda `ms` en estar, de uno
 * en uno, y con KHR_parallel_shader_compile se puede preguntar sin esperar, como en el iPhone. Es lo que pasa la
 * primera vez que se abre un juego con una versión que ha cambiado el texto de los sombreadores
 */
const TARJETA_LENTA = (ms: number) => `(() => {
  const P = WebGL2RenderingContext.prototype, o = {}
  for (const k of ['getSupportedExtensions', 'getExtension', 'linkProgram', 'getProgramParameter', 'useProgram', 'shaderSource', 'attachShader']) o[k] = P[k]
  let libre = 0
  const fin = new WeakMap(), fuente = new WeakMap(), delJuego = new WeakSet()
  const hasta = (t) => { while (performance.now() < t); }
  P.getSupportedExtensions = function () { return [...o.getSupportedExtensions.call(this), 'KHR_parallel_shader_compile'] }
  P.getExtension = function (x) { return x === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91b1 } : o.getExtension.call(this, x) }
  P.shaderSource = function (s, t) { fuente.set(s, t); return o.shaderSource.call(this, s, t) }
  P.attachShader = function (p, s) { if ((fuente.get(s) || '').includes('ivec4 prev = ')) delJuego.add(p); return o.attachShader.call(this, p, s) }
  P.linkProgram = function (p) { if (delJuego.has(p)) fin.set(p, (libre = Math.max(libre, performance.now()) + ${ms})); return o.linkProgram.call(this, p) }
  P.getProgramParameter = function (p, q) { if (q === 0x91b1) return performance.now() >= (fin.get(p) || 0); hasta(fin.get(p) || 0); return o.getProgramParameter.call(this, p, q) }
  P.useProgram = function (p) { if (p) hasta(fin.get(p) || 0); return o.useProgram.call(this, p) }
})();
`

test.describe('GameCube con la tarjeta gráfica lenta', () => {
  // Sin service worker, para poder cambiar el núcleo que se carga
  test.use({ serviceWorkers: 'block' })

  test('la lista de gráficos de la vez anterior no retrasa el arranque: 3 s como mucho y el resto, de fondo (v0.98.1)', async ({ page, browserName }) => {
    const nucleo = fileURLToPath(new URL('../../public/nucleos/dolphin.js', import.meta.url))
    const disco = rom('prueba-gc.iso')
    test.skip(!existsSync(nucleo) || !existsSync(disco), 'Sin el núcleo de Dolphin o el disco de prueba de GameCube')
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(150_000)
    await page.goto('/')
    await selector(page).setInputFiles(disco)
    await expect(page.getByText('Juego añadido a GameCube')).toBeVisible({ timeout: 20_000 })
    await entrar(page, 'GameCube')
    const punto = (x: number, y: number) =>
      page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, [x, y]) => [...((t) => { t.width = c.width; t.height = c.height; const g = t.getContext('2d')!; g.drawImage(c, 0, 0); return g })(document.createElement('canvas')).getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)], [x / 640, y / 480])
    const cerca = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 30)
    const imagen = async () => [cerca(await punto(80, 80), [220, 41, 40]), cerca(await punto(180, 80), [40, 200, 41]), cerca(await punto(480, 80), [0, 254, 255]), cerca(await punto(620, 80), [40, 200, 40]), cerca(await punto(620, 170), [0, 255, 0])]
    // La primera vez, para que se guarde la lista
    await page.getByRole('button', { name: /^prueba-gc, GameCube/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(imagen, { timeout: 60_000 }).toEqual([true, true, true, true, true])
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
    await expect(page.getByRole('heading', { name: 'GameCube' })).toBeVisible()
    await page.evaluate(() => localStorage.removeItem('puchiemulator-registro'))

    // La segunda, con 2,5 s por programa: antes, la primera imagen esperaba a todos
    await page.route('**/nucleos/dolphin.js', (r) => r.fulfill({ contentType: 'text/javascript', body: TARJETA_LENTA(2500) + readFileSync(nucleo, 'utf8') }))
    await page.reload()
    await page.evaluate(() => localStorage.removeItem('puchiemulator-registro'))
    await entrar(page, 'GameCube')
    await page.getByRole('button', { name: /^prueba-gc, GameCube/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    const rastro = () => deRegistro(page, 'Arranque de GameCube')
    await expect.poll(async () => (await rastro()).some((r) => r.paso === 'campo'), { timeout: 30_000 }).toBe(true)
    const pasos = await rastro()
    // El arranque, paso a paso, y antes del primer campo
    // Con la v0.235.0, también lo que tarda en los sombreadores comunes y en leer la lista
    expect(pasos.map((r) => r.paso).slice(0, 6)).toEqual(['consola', 'consola preparada', 'dibujo', 'sombreadores comunes', 'lista leída', 'lista'])
    // Lo que tarda cada parte, y cada paso con su hora: van hacia delante (v0.106.0)
    const antesDelCampo = pasos.slice(0, pasos.findIndex((r) => r.paso === 'campo')).map((r) => r.paso)
    expect(antesDelCampo).toEqual(expect.arrayContaining(['dibujo preparado', 'juego cargado']))
    const horas = pasos.filter((r) => ['consola preparada', 'dibujo', 'dibujo preparado', 'juego cargado'].includes(r.paso)).map((r) => r.ms)
    expect(horas).toEqual([...horas].sort((a, b) => a - b))
    const campo = pasos.find((r) => r.paso === 'campo')
    expect(campo.listaSombreadores).toBeGreaterThanOrEqual(3)
    expect(campo.msListaSombreadores).toBeLessThan(4000)
    expect(campo.listaPendientes).toBeGreaterThan(0)
    // Y al final la imagen sale entera, sin gráficos perdidos ni repetidos en la lista
    await expect.poll(imagen, { timeout: 60_000 }).toEqual([true, true, true, true, true])
    await expect.poll(async () => (await deRegistro(page, 'Rendimiento')).some((r) => r.detalle && !r.detalle.listaPendientes), { timeout: 60_000 }).toBe(true)
  })
})

/** Dreamcast (v0.87.0): color de un punto de la imagen del disco de prueba, en coordenadas de 640 x 480 */
const puntoDc = (page: Page, x: number, y: number) =>
  page.getByTestId('pantalla').evaluate(
    (c: HTMLCanvasElement, [x, y]) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return [...g.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)]
    },
    [x / 640, y / 480],
  )
const parecido = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 30)
const GDI = ['prueba-dc.gdi', 'prueba-dc-01.bin', 'prueba-dc-02.raw', 'prueba-dc-03.bin']
const deRegistro = (page: Page, que: string) =>
  page.evaluate((que) => (JSON.parse(localStorage.getItem('puchiemulator-registro') ?? '[]') as { m: string; x?: string }[]).filter((e) => e.m === que).map((e) => JSON.parse(e.x ?? '{}')), que)

test('Dreamcast (en pruebas): GDI con sus pistas, imagen, mando con palanca y gatillos, tarjeta y estados (v0.87.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles(GDI.map(rom))
  await expect(page.getByText('Juego añadido a Dreamcast')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Dreamcast')
  await expect(page.getByRole('heading', { name: 'Dreamcast' })).toBeVisible()
  await page.getByRole('button', { name: /^prueba-dc, Dreamcast/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'niebla')
  const abierto = (await deRegistro(page, 'Juego abierto')).pop()
  expect(abierto).toMatchObject({ sistema: 'dc', ritmo: 'propio', resolucion: 'x1', bios: 'imitada' })
  const mando = page.getByTestId('mando')
  for (const n of ['A', 'B', 'X', 'Y', 'L', 'R', 'Start']) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByRole('button', { name: 'Select', exact: true })).toHaveCount(0)
  await expect(mando.getByTestId('palanca-izquierda')).toBeVisible()
  await expect(mando.getByTestId('palanca-derecha')).toHaveCount(0)
  await expect(mando.getByLabel('Cruceta')).toBeVisible()

  // Las tres comprobaciones del programa, en verde: la profundidad, el código que se cambia a sí mismo y el resto
  // (scripts/dc_disco/README.md), y la textura
  const comprobado = async () => [parecido(await puntoDc(page, 520, 350), [0, 255, 0]), parecido(await puntoDc(page, 570, 350), [0, 255, 0]), parecido(await puntoDc(page, 520, 400), [0, 255, 0]), parecido(await puntoDc(page, 300, 180), [0, 255, 255])]
  await expect.poll(comprobado, { timeout: 60_000 }).toEqual([true, true, true, true])
  expect(parecido(await puntoDc(page, 20, 20), [0, 0, 192])).toBe(true)

  // Cada botón enciende su cuadro: así se comprueba que cada uno llega a su sitio
  for (const [n, i] of [['A', 0], ['B', 1], ['X', 2], ['Y', 3], ['Start', 4]] as const) {
    expect(parecido(await puntoDc(page, 65 + i * 62, 65), [64, 64, 64]), n).toBe(true)
    await pulsar(page, n, 100)
    await expect.poll(async () => parecido(await puntoDc(page, 65 + i * 62, 65), [255, 255, 255]), { timeout: 15_000, message: n }).toBe(true)
    await page.mouse.up()
    await expect.poll(async () => parecido(await puntoDc(page, 65 + i * 62, 65), [64, 64, 64]), { timeout: 15_000 }).toBe(true)
  }
  // Los gatillos: L y R, a tope
  for (const [n, x] of [['L', 210], ['R', 240]] as const) {
    await pulsar(page, n, 100)
    await expect.poll(async () => parecido(await puntoDc(page, x, 430), [255, 128, 0]), { timeout: 15_000, message: n }).toBe(true)
    await page.mouse.up()
  }
  // La palanca, a la derecha: el cuadro amarillo se va a ese lado
  const palanca = (await mando.getByTestId('palanca-izquierda').boundingBox())!
  await page.mouse.move(palanca.x + palanca.width / 2, palanca.y + palanca.height / 2)
  await page.mouse.down()
  await page.mouse.move(palanca.x + palanca.width, palanca.y + palanca.height / 2, { steps: 4 })
  await expect.poll(async () => parecido(await puntoDc(page, 157, 385), [255, 255, 0]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()

  // Con la cruceta abajo, la imagen la escribe el procesador a 320 x 240 (vídeos y menús de algunos juegos): el
  // lienzo toma esa medida y la imagen lo llena, sin quedarse en una esquina; al soltar, vuelve la de siempre
  const cruceta = (await mando.getByLabel('Cruceta').boundingBox())!
  await page.mouse.move(cruceta.x + cruceta.width / 2, cruceta.y + cruceta.height * 0.88)
  await page.mouse.down()
  const cuadrantes = async () => [parecido(await puntoDc(page, 30, 30), [255, 255, 0]), parecido(await puntoDc(page, 610, 30), [255, 0, 255]), parecido(await puntoDc(page, 30, 450), [0, 255, 255]), parecido(await puntoDc(page, 610, 450), [255, 255, 255])]
  await expect.poll(cuadrantes, { timeout: 15_000 }).toEqual([true, true, true, true])
  await page.mouse.up()
  await expect.poll(async () => (await comprobado()).slice(0, 3), { timeout: 15_000 }).toEqual([true, true, true])

  // B ha cambiado la textura en la memoria de vídeo: se ve la nueva, también al cargar el estado
  const nueva = await puntoDc(page, 300, 180)
  expect(parecido(nueva, [0, 255, 255])).toBe(false)
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await expect.poll(comprobado, { timeout: 30_000 }).toEqual([true, true, true, false])
  expect(parecido(await puntoDc(page, 300, 180), nueva)).toBe(true)
  // Sonido y el código del juego traducido a WebAssembly, en la primera medida
  await expect.poll(async () => Math.max(0, ...(await deRegistro(page, 'Rendimiento')).map((r) => r.detalle?.regiones ?? 0)), { timeout: 40_000 }).toBeGreaterThan(0)
  expect(Math.max(...(await deRegistro(page, 'Rendimiento')).map((r) => r.sonidoSeg ?? 0))).toBeGreaterThan(0)

  // Start ha escrito en la tarjeta de memoria (VMU), que es la partida del juego: al volver a abrirlo desde el
  // principio, el fondo es rojo
  await page.waitForTimeout(1500)
  await page.reload()
  await entrar(page, 'Dreamcast')
  await page.getByRole('button', { name: /Opciones de/ }).first().click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => { const [r, , b] = await puntoDc(page, 20, 20); return r > 100 && b < 70 }, { timeout: 30_000 }).toBe(true)
})

/** El motor se queda sin la tarjeta gráfica con la que dibuja la PlayStation, como cuando el iPhone se la lleva (v0.108.0) */
async function perderTarjeta(page: Page, alCrear = false): Promise<void> {
  for (const w of page.workers())
    if (w.url().includes('motor'))
      await w.evaluate(`(() => {
        const P = WebGL2RenderingContext.prototype, dibujar = P.drawArrays, crear = P.texStorage2D
        const perder = (gl) => gl.getExtension('WEBGL_lose_context').loseContext()
        let primera = null, otra = null
        P.drawArrays = function (...a) {
          dibujar.apply(this, a)
          if (!primera) {
            primera = this
            perder(this)
            if (!${alCrear}) P.drawArrays = dibujar
          } else if (this !== primera) {
            otra = this
            P.drawArrays = dibujar
          }
        }
        if (${alCrear})
          P.texStorage2D = function (...a) {
            if (this === otra) {
              P.texStorage2D = crear
              perder(this)
            }
            crear.apply(this, a)
          }
      })()`)
}

/** Cuenta las imágenes del juego que llegan vacías del hilo: en Safari se ven en negro; en Chromium no se notan (v0.87.1) */
async function contarImagenesVacias(page: Page) {
  await page.addInitScript(() => {
    const cuenta = ((window as unknown as { imagenes: { todas: number; vacias: number } }).imagenes = { todas: 0, vacias: 0 })
    const original = CanvasRenderingContext2D.prototype.drawImage as (this: CanvasRenderingContext2D, ...a: unknown[]) => void
    const mirar = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (this.canvas.dataset.testid === 'pantalla' && a[0] instanceof ImageBitmap) {
        mirar.clearRect(0, 0, 1, 1)
        mirar.drawImage(a[0], 20, 20, 1, 1, 0, 0, 1, 1)
        const [r, g, b] = mirar.getImageData(0, 0, 1, 1).data
        cuenta.todas++
        if (r + g + b < 30) cuenta.vacias++
      }
      original.apply(this, a)
    } as typeof CanvasRenderingContext2D.prototype.drawImage
  })
  return () => page.evaluate(() => ({ ...(window as unknown as { imagenes: { todas: number; vacias: number } }).imagenes }))
}

test('Dreamcast: ninguna imagen llega vacía si el juego enseña una y empieza la siguiente en el mismo refresco (v0.87.1)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(90_000)
  const cuenta = await contarImagenesVacias(page)
  await page.goto('/')
  await selector(page).setInputFiles(GDI.map(rom))
  await expect(page.getByText('Juego añadido a Dreamcast')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Dreamcast')
  await page.getByRole('button', { name: /^prueba-dc, Dreamcast/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => parecido(await puntoDc(page, 20, 20), [0, 0, 192]), { timeout: 60_000 }).toBe(true)
  // Con la cruceta arriba, el disco de prueba va con una imagen de adelanto y sin ritmo fijo, como Ecco the Dolphin
  const cruceta = (await page.getByTestId('mando').getByLabel('Cruceta').boundingBox())!
  await page.mouse.move(cruceta.x + cruceta.width / 2, cruceta.y + cruceta.height * 0.12)
  await page.mouse.down()
  await expect.poll(async () => parecido(await puntoDc(page, 65 + 5 * 62, 65), [255, 255, 255]), { timeout: 15_000 }).toBe(true)
  const antes = await cuenta()
  await expect.poll(async () => (await cuenta()).todas - antes.todas, { timeout: 30_000 }).toBeGreaterThan(60)
  expect((await cuenta()).vacias - antes.vacias).toBe(0)
  await page.mouse.up()
})

test('Dreamcast: el CHD se reconoce solo, un GDI sin todas sus pistas no se añade, y la resolución reabre el juego en el mismo punto (v0.87.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  await selector(page).setInputFiles([rom('prueba-dc.gdi'), rom('prueba-dc-01.bin')])
  await expect(page.getByText(/prueba-dc\.gdi \(faltan pistas/)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('consolas').getByRole('button', { name: /^Dreamcast, sin juegos/ })).toBeVisible()
  await selector(page).setInputFiles(rom('prueba-dc.chd'))
  await expect(page.getByText('Juego añadido a Dreamcast')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Dreamcast')
  await page.getByRole('button', { name: /^prueba-dc, Dreamcast/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => parecido(await puntoDc(page, 570, 350), [0, 255, 0]), { timeout: 60_000 }).toBe(true)
  // Sin tocar la tarjeta, no hay partida que guardar: una recién formateada no cuenta
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Resolución de Dreamcast' }).getByRole('radio', { name: 'x2' }).click()
  await expect(page.getByText('1280 x 960')).toBeVisible()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(async () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`), { timeout: 60_000 }).toBe('1280x960')
  await expect.poll(async () => parecido(await puntoDc(page, 570, 350), [0, 255, 0]), { timeout: 60_000 }).toBe(true)
  expect((await deRegistro(page, 'Juego abierto')).pop()).toMatchObject({ resolucion: 'x2' })
})

test('Dreamcast: varios discos juntos, con el cambio de disco en el menú (v0.87.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const disco = (n: number) => {
    const datos = Buffer.from(readFileSync(rom('prueba-dc.chd')))
    return { name: `Prueba DC (Disc ${n}).chd`, mimeType: 'application/octet-stream', buffer: n === 1 ? datos : Buffer.concat([datos, Buffer.from([n])]) }
  }
  await page.goto('/')
  await selector(page).setInputFiles([disco(1), disco(2)])
  await expect(page.getByText('Juego añadido a Dreamcast')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Dreamcast')
  await page.getByRole('button', { name: /^Prueba DC, Dreamcast/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => parecido(await puntoDc(page, 570, 350), [0, 255, 0]), { timeout: 60_000 }).toBe(true)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Disco 1 de 2/ }).click()
  await page.getByRole('radio', { name: 'Disco 2' }).click()
  await expect(page.getByText('Disco 2 puesto')).toBeVisible({ timeout: 20_000 })
})

test('Dreamcast: BIOS propia opcional en Ajustes, el .bin o un .zip que lo lleve (v0.87.0)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^BIOS/ }).click()
  await expect(page.getByTestId('bios-dc')).toContainText('La imitada del núcleo')
  await page.getByTestId('selector-bios-dc').setInputFiles({ name: 'dc_boot.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(2 * 1024 * 1024) })
  await expect(page.getByText('No parece la BIOS de Dreamcast.')).toBeVisible()
  // Una de mentira: 2 MB con el nombre de la marca donde lo busca la app, sin código de nadie
  const falsa = Buffer.alloc(2 * 1024 * 1024)
  falsa.write('SEGA', 0x400, 'latin1')
  await page.getByTestId('selector-bios-dc').setInputFiles({ name: 'Dreamcast.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'dc_boot.bin': new Uint8Array(falsa) })) })
  await expect(page.getByText(/BIOS añadida: se usa al abrir el siguiente juego de Dreamcast/)).toBeVisible()
  await expect(page.getByTestId('bios-dc')).toContainText('Dreamcast.zip')
  await page.getByRole('button', { name: 'Quitar la BIOS de Dreamcast' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByTestId('bios-dc')).toContainText('La imitada del núcleo')
})

/** Color de un punto de la imagen de PSP, en píxeles de la consola (480 x 272), sea cual sea la resolución elegida */
const puntoPsp = (page: Page, x: number, y: number) =>
  page.getByTestId('pantalla').evaluate(
    (c: HTMLCanvasElement, [x, y]) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return [...g.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data.slice(0, 3)]
    },
    [x / 480, y / 272],
  )
/** Las comprobaciones del programa: la profundidad, el código que se cambia a sí mismo y las cuentas (scripts/psp_disco) */
const comprobadoPsp = async (page: Page) => [parecido(await puntoPsp(page, 355, 185), [0, 255, 0]), parecido(await puntoPsp(page, 395, 185), [0, 255, 0]), parecido(await puntoPsp(page, 355, 225), [0, 255, 0])]

test('PSP (en pruebas): ISO, imagen, mando con cruceta y palanca, datos guardados y estados (v0.88.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psp.iso'))
  await expect(page.getByText('Juego añadido a PSP')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PSP')
  await expect(page.getByRole('heading', { name: 'PSP' })).toBeVisible()
  await page.getByRole('button', { name: /^prueba-psp, PSP/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'azabache')
  const abierto = (await deRegistro(page, 'Juego abierto')).pop()
  expect(abierto).toMatchObject({ sistema: 'psp', ritmo: 'propio', resolucion: 'x2' })
  const mando = page.getByTestId('mando')
  const botones = [['Equis', 0], ['Círculo', 1], ['Cuadrado', 2], ['Triángulo', 3], ['L', 4], ['R', 5], ['Start', 6], ['Select', 7]] as const
  for (const [n] of botones) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByTestId('palanca-izquierda')).toBeVisible()
  await expect(mando.getByTestId('palanca-derecha')).toHaveCount(0)
  await expect(mando.getByLabel('Cruceta')).toBeVisible()
  // Nada se pisa: la cruceta y la palanca, cada una en su sitio, y dentro de la pantalla
  const caja = async (l: ReturnType<typeof mando.getByLabel>) => (await l.boundingBox())!
  const [cru, pal] = [await caja(mando.getByLabel('Cruceta')), await caja(mando.getByTestId('palanca-izquierda'))]
  expect(cru.y + cru.height).toBeLessThanOrEqual(pal.y + 1)

  await expect.poll(() => comprobadoPsp(page), { timeout: 60_000 }).toEqual([true, true, true])
  expect(parecido(await puntoPsp(page, 5, 100), [192, 0, 0])).toBe(true)
  // A x2, la imagen que llega es de 960 x 544
  expect(await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)).toBe('960x544')

  // Cada botón enciende su cuadro: así se comprueba que cada uno llega a su sitio. Start guarda la partida
  for (const [n, i] of botones) {
    expect(parecido(await puntoPsp(page, 31 + i * 38, 31), [64, 64, 64]), n).toBe(true)
    await pulsar(page, n, 100)
    await expect.poll(async () => parecido(await puntoPsp(page, 31 + i * 38, 31), [255, 255, 255]), { timeout: 15_000, message: n }).toBe(true)
    await page.mouse.up()
    await expect.poll(async () => parecido(await puntoPsp(page, 31 + i * 38, 31), [64, 64, 64]), { timeout: 15_000 }).toBe(true)
  }
  await expect.poll(async () => parecido(await puntoPsp(page, 395, 225), [0, 255, 0]), { timeout: 15_000 }).toBe(true)
  // La palanca, a la derecha: el cuadro amarillo se va a ese lado
  await page.mouse.move(pal.x + pal.width / 2, pal.y + pal.height / 2)
  await page.mouse.down()
  await page.mouse.move(pal.x + pal.width, pal.y + pal.height / 2, { steps: 4 })
  await expect.poll(async () => parecido(await puntoPsp(page, 92, 210), [255, 255, 0]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  // Con la cruceta abajo, la imagen la escribe el procesador (los vídeos): cuatro cuadrantes; al soltar, vuelve la de siempre
  await page.mouse.move(cru.x + cru.width / 2, cru.y + cru.height * 0.88)
  await page.mouse.down()
  const cuadrantes = async () => [parecido(await puntoPsp(page, 60, 60), [255, 255, 0]), parecido(await puntoPsp(page, 420, 60), [255, 0, 255]), parecido(await puntoPsp(page, 60, 220), [0, 255, 255]), parecido(await puntoPsp(page, 420, 220), [255, 255, 255])]
  await expect.poll(cuadrantes, { timeout: 15_000 }).toEqual([true, true, true, true])
  await page.mouse.up()
  await expect.poll(() => comprobadoPsp(page), { timeout: 15_000 }).toEqual([true, true, true])

  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => comprobadoPsp(page), { timeout: 30_000 }).toEqual([true, true, true])
  // Sonido y el código del juego traducido a WebAssembly, en la primera medida
  await expect.poll(async () => Math.max(0, ...(await deRegistro(page, 'Rendimiento')).map((r) => r.detalle?.regiones ?? 0)), { timeout: 40_000 }).toBeGreaterThan(0)
  expect(Math.max(...(await deRegistro(page, 'Rendimiento')).map((r) => r.sonidoSeg ?? 0))).toBeGreaterThan(0)

  // Los datos guardados son la partida del juego: al volver a abrirlo desde el principio, el fondo es azul
  await page.waitForTimeout(1500)
  await page.reload()
  await entrar(page, 'PSP')
  await page.getByRole('button', { name: /Opciones de/ }).first().click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => parecido(await puntoPsp(page, 5, 100), [0, 0, 192]), { timeout: 30_000 }).toBe(true)
})

test('PSP: las resoluciones intermedias y «Mejorar imagen», con el juego en marcha, y los sombreadores de la vez anterior al abrir (v0.177.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(210_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psp.iso'))
  await expect(page.getByText('Juego añadido a PSP')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PSP')
  await page.getByRole('button', { name: /^prueba-psp, PSP/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const pantalla = page.getByTestId('pantalla')
  const medida = () => pantalla.evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  const bien = () => comprobadoPsp(page)
  await expect.poll(bien, { timeout: 60_000 }).toEqual([true, true, true])
  expect(await medida()).toBe('960x544')
  const elegir = async (grupo: string, opcion: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: grupo }).getByRole('radio', { name: opcion, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  // El juego no se vuelve a abrir: la imagen cambia de medida y sigue en su sitio, también lo que escribe el procesador
  for (const [f, m] of [['x1,25', '600x340'], ['x1,5', '720x408'], ['x1,75', '840x476'], ['x3', '1440x816'], ['x1', '480x272']] as const) {
    await elegir('Resolución de PSP', f)
    await expect.poll(medida, { timeout: 20_000, message: f }).toBe(m)
    await expect.poll(bien, { timeout: 20_000, message: f }).toEqual([true, true, true])
    await expect(page.getByText(`Imagen a ${f}`, { exact: true })).toBeVisible({ timeout: 15_000 })
  }
  await elegir('Resolución de PSP', 'x1,5')
  await expect.poll(medida, { timeout: 20_000 }).toBe('720x408')
  // Con FSR, los puntos que ocupa en la pantalla
  await elegir('Mejorar imagen', 'FSR 900')
  const enPantalla = await pantalla.evaluate((c: HTMLCanvasElement) => `${Math.round(parseFloat(c.style.width) * devicePixelRatio)}x${Math.round(parseFloat(c.style.height) * devicePixelRatio)}`)
  expect(Number(enPantalla.split('x')[0])).toBeGreaterThan(900)
  await expect.poll(medida, { timeout: 20_000 }).toBe(enPantalla)
  await expect.poll(bien, { timeout: 20_000 }).toEqual([true, true, true])
  await expect(page.getByText('Imagen a x1,5, con FSR')).toBeVisible({ timeout: 15_000 })
  // En horizontal, 908 líneas como mucho con «FSR 900» y 720 con «FSR 720»
  const lineas = async () => Number((await medida()).split('x')[1])
  const vertical = page.viewportSize()!
  await page.setViewportSize({ width: vertical.height, height: vertical.width })
  await expect.poll(lineas, { timeout: 20_000 }).toBeGreaterThan(900)
  expect(await lineas()).toBeLessThan(912)
  await expect.poll(bien, { timeout: 20_000 }).toEqual([true, true, true])
  await elegir('Mejorar imagen', 'FSR 720')
  await expect.poll(lineas, { timeout: 20_000 }).toBe(720)
  await expect.poll(bien, { timeout: 20_000 }).toEqual([true, true, true])
  await page.setViewportSize(vertical)
  // Cambiar la resolución con la mejora puesta, y guardar y cargar
  await elegir('Resolución de PSP', 'x1,25')
  await expect(page.getByText('Imagen a x1,25, con FSR')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await expect.poll(bien, { timeout: 30_000 }).toEqual([true, true, true])
  await elegir('Mejorar imagen', 'Bordes')
  await expect.poll(medida, { timeout: 20_000 }).toBe('600x340')
  await expect.poll(bien, { timeout: 20_000 }).toEqual([true, true, true])
  await elegir('Mejorar imagen', 'No')
  await expect(page.getByText('Imagen a x1,25', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect.poll(medida, { timeout: 20_000 }).toBe('600x340')
  await expect.poll(bien, { timeout: 20_000 }).toEqual([true, true, true])
  // La lista de sombreadores se guarda al salir, y la vez siguiente están preparados desde el principio
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /^prueba-psp, PSP/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(bien, { timeout: 60_000 }).toEqual([true, true, true])
  const abiertos = await deRegistro(page, 'Juego abierto')
  expect(abiertos).toHaveLength(2)
  expect(abiertos.map((a) => a.sombreadores)).toEqual([false, true])
  await expect.poll(async () => Math.max(0, ...(await deRegistro(page, 'Rendimiento')).map((r) => r.detalle?.listaSombreadores ?? 0)), { timeout: 40_000 }).toBeGreaterThan(3)
  const registro = await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')
  expect(registro).not.toContain('El emulador ha fallado')
})

/**
 * Hace fotogramas del núcleo de PSP publicado, en un hilo aparte y sin la app (v0.120.0). `dibujo`: bit 0, el dibujo de la app
 * (atributos guardados y dibujos unidos); bit 1, sin pintar las imágenes repetidas. Con 0, todo como lo hace PPSSPP
 */
const HILO_PSP = `
onmessage = async ({ data: { origen, iso, dibujo, botones, desde, n, cada } }) => {
  try {
    const ordenes = {}
    for (const k of Object.getOwnPropertyNames(WebGL2RenderingContext.prototype)) {
      const { value: o } = Object.getOwnPropertyDescriptor(WebGL2RenderingContext.prototype, k)
      if (typeof o === 'function') WebGL2RenderingContext.prototype[k] = function (...a) { ordenes.n = (ordenes.n || 0) + 1; return o.apply(this, a) }
    }
    const m = await (await import(origen + '/nucleos/ppsspp.js')).default({ print() {}, printErr() {} })
    const lienzo = new OffscreenCanvas(960, 544)
    m.specialHTMLTargets['!lienzo'] = lienzo
    m.FS.mkdirTree('/disco')
    m.FS.mkdirTree('/sistema/PSP/SYSTEM')
    m.FS.mount(m.FS.filesystems.WORKERFS, { files: [new File([Uint8Array.from(atob(iso), (c) => c.charCodeAt(0))], 'j.iso')] }, '/disco')
    const texto = (s, f) => { const p = m.stringToNewUTF8(s), r = f(p); m._free(p); return r }
    for (const [k, v] of [['ppsspp_internal_resolution', '960x544'], ['ppsspp_cpu_core', 'IR JIT'], ['ppsspp_cropto16x9', 'disabled']]) texto(k, (a) => texto(v, (b) => m._pf_opcion(a, b)))
    ;(m._puchi_dibujo || m.puchi_dibujo)(dibujo)
    m._pf_iniciar()
    if (!texto('/disco/j.iso', (p) => m._pf_cargar_ruta(p))) throw new Error('no carga')
    m._pf_botones(botones)
    const g = new OffscreenCanvas(960, 544).getContext('2d', { willReadFrequently: true }), imagenes = []
    let nuevas = 0, antes = 0
    for (let i = 0; i < desde + n; i++) {
      if (i === desde) antes = ordenes.n
      if (m._pf_fotograma() && m._pf_imagen_gl() === 1) {
        const b = lienzo.transferToImageBitmap()
        g.drawImage(b, 0, 0)
        b.close()
        if (i >= desde) nuevas++
      }
      if (i >= desde && (i - desde) % cada === 0) imagenes.push(g.getImageData(0, 0, 960, 544).data)
    }
    postMessage({ imagenes, nuevas, ordenes: (ordenes.n - antes) / n })
  } catch (e) { postMessage({ error: String(e.stack || e) }) }
}`

test('PSP: el dibujo con los atributos guardados da la misma imagen con menos órdenes, y las repetidas no se pintan (v0.120.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  await page.goto('/')
  const comparar = (disco: string, botones: number, desde: number, n: number, cada: number) =>
    page.evaluate(
      async ({ hilo, iso, botones, desde, n, cada }) => {
        type Vuelta = { imagenes: Uint8ClampedArray[]; nuevas: number; ordenes: number; error?: string }
        const vuelta = (dibujo: number) =>
          new Promise<Vuelta>((bien, mal) => {
            const w = new Worker(URL.createObjectURL(new Blob([hilo], { type: 'text/javascript' })), { type: 'module' })
            w.onerror = (e) => mal(new Error(e.message))
            w.onmessage = ({ data }) => { w.terminate(); if (data.error) mal(new Error(data.error)); else bien(data) }
            w.postMessage({ origen: location.origin, iso, dibujo, botones, desde, n, cada })
          })
        const a = await vuelta(0)
        const b = await vuelta(3)
        let distintos = 0
        let colores = new Set<number>()
        a.imagenes.forEach((x, k) => {
          const y = b.imagenes[k]
          for (let i = 0; i < x.length; i += 4) if (x[i] !== y[i] || x[i + 1] !== y[i + 1] || x[i + 2] !== y[i + 2]) distintos++
          if (k === 0) colores = new Set(Array.from({ length: x.length / 4 }, (_, i) => (x[i * 4] << 16) | (x[i * 4 + 1] << 8) | x[i * 4 + 2]))
        })
        return { imagenes: a.imagenes.length, distintos, colores: colores.size, nuevas: [a.nuevas, b.nuevas], ordenes: [a.ordenes, b.ordenes] }
      },
      { hilo: HILO_PSP, iso: readFileSync(rom(disco)).toString('base64'), botones, desde, n, cada },
    )
  // Una escena como las de los juegos: 160 objetos con cuatro formas de vértice, tres texturas, luces, niebla y mezclas
  const escena = await comparar('prueba-psp-escena.iso', 0, 20, 24, 6)
  expect(escena.colores).toBeGreaterThan(1000)
  expect(escena).toMatchObject({ imagenes: 4, distintos: 0, nuevas: [24, 24] })
  expect(escena.ordenes[0]).toBeGreaterThan(1500)
  expect(escena.ordenes[1]).toBeLessThan(escena.ordenes[0] * 0.65)
  // Con la cruceta arriba, el juego hace una imagen cada dos refrescos: se pintan la mitad y se ve lo mismo
  const lenta = await comparar('prueba-psp.iso', 1 << 4, 40, 40, 5)
  expect(lenta).toMatchObject({ imagenes: 8, distintos: 0, nuevas: [40, 20] })
  // Una textura que el juego dibuja una sola vez con la pantalla quieta se guarda aunque esa imagen no se repinte (v0.122.0):
  // sin eso, la mitad de la pantalla se queda en negro
  const unaVez = await comparar('prueba-psp-una-vez.iso', 0, 200, 4, 2)
  expect(unaVez).toMatchObject({ imagenes: 2, distintos: 0 })
})

test('PSP: pack de texturas en HD, ajustado, completo o quitado, también de otra versión del juego (v0.90.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  // Sin su juego, el pack no se añade y se dice
  await selector(page).setInputFiles(rom('prueba-psp-texturas.zip'))
  await expect(page.getByText(/es un pack de texturas de PSP: añade antes su juego/)).toBeVisible({ timeout: 20_000 })
  await selector(page).setInputFiles(rom('prueba-psp.iso'))
  await expect(page.getByText('Juego añadido a PSP')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PSP')
  const opciones = async () => page.getByRole('button', { name: /Opciones de/ }).first().click()
  await opciones()
  const elegir = async (fichero: string) => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Añadir un pack (.zip, .rar o .7z)' }).click()])
    await c.setFiles(rom(fichero))
  }
  // Un .zip con otra cosa no vale
  await elegir('prueba.zip')
  await expect(page.getByText(/no es un pack de texturas de PSP/)).toBeVisible({ timeout: 20_000 })
  await elegir('prueba-psp-texturas.zip')
  await expect(page.getByText(/^Pack añadido\. Es de otra versión del juego \(ULUS00000\)/)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('texturas-hd').getByText('prueba-psp-texturas.zip')).toBeVisible()
  await expect(page.getByTestId('texturas-hd').getByText(/^2 imágenes, /)).toBeVisible()
  await page.getByRole('button', { name: /^(Jugar|Seguir donde lo dejé)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  expect((await deRegistro(page, 'Juego abierto')).pop()).toMatchObject({ sistema: 'psp', texturas: 'ajustadas', imagenesHd: 2 })
  // La textura del juego, cambiada por el PNG del pack; con el círculo, la otra, por el DDS
  const cuadrantes = async (c: [number, number, number][]) => Promise.all(([[205, 85], [255, 85], [205, 135], [255, 135]] as const).map(async ([x, y], i) => parecido(await puntoPsp(page, x, y), c[i])))
  const PNG: [number, number, number][] = [[255, 128, 0], [0, 128, 255], [128, 0, 255], [128, 255, 0]]
  const DDS: [number, number, number][] = [[66, 65, 66], [198, 0, 66], [0, 190, 66], [66, 0, 198]]
  const SUYA: [number, number, number][] = [[255, 0, 255], [0, 255, 255], [255, 255, 255], [255, 128, 0]]
  const todas = [true, true, true, true]
  await expect.poll(() => cuadrantes(PNG), { timeout: 60_000 }).toEqual(todas)
  await pulsar(page, 'Círculo', 100)
  await expect.poll(() => cuadrantes(DDS), { timeout: 20_000 }).toEqual(todas)
  await page.mouse.up()
  expect(await comprobadoPsp(page)).toEqual([true, true, true])
  await expect.poll(async () => (await deRegistro(page, 'Rendimiento')).pop()?.detalle, { timeout: 40_000 }).toMatchObject({ hdPuestas: 2, hdPendientes: 0, hdOtraVersion: 1 })
  expect((await deRegistro(page, 'Rendimiento')).pop()?.detalle.hdFallo).toBeUndefined()

  // Completas y sin ellas: se reabre en el mismo punto al cerrar el menú
  const poner = async (cual: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: 'Texturas en HD' }).getByRole('radio', { name: cual }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  await poner('Sin ellas')
  await expect.poll(() => cuadrantes(SUYA), { timeout: 60_000 }).toEqual(todas)
  await poner('Completas')
  await expect.poll(() => cuadrantes(DDS), { timeout: 60_000 }).toEqual(todas)
  await page.waitForTimeout(1200)

  // Quitar el pack lo borra del iPhone y el juego sigue abriéndose
  await page.reload()
  await entrar(page, 'PSP')
  await opciones()
  await page.getByRole('button', { name: 'Quitar el pack' }).click()
  // Las confirmaciones no responden a un toque en su primer medio segundo
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByText('Pack quitado')).toBeVisible()
  const packs = () =>
    page.evaluate(async () => {
      const discos = await (await navigator.storage.getDirectory()).getDirectoryHandle('discos')
      const n: string[] = []
      for await (const [, d] of (discos as unknown as { entries(): AsyncIterable<[string, FileSystemDirectoryHandle]> }).entries()) for await (const [f] of (d as unknown as { entries(): AsyncIterable<[string, unknown]> }).entries()) n.push(f)
      return n.filter((f) => f.startsWith('texturas'))
    })
  expect(await packs()).toEqual([])
  await page.keyboard.press('Escape')
  await page.reload()
  // Desde «+», con el juego en la biblioteca: se ofrece ponerlo en él
  await entrar(page, 'PSP')
  await selector(page).setInputFiles(rom('prueba-psp-texturas.zip'))
  await expect(page.getByText('¿Poner estas texturas en «prueba-psp»?')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Poner las texturas' }).click()
  await expect(page.getByText('Texturas puestas en «prueba-psp»')).toBeVisible({ timeout: 20_000 })
  expect((await packs()).length).toBe(1)
})

test('PSP: packs de texturas en .rar y .7z, desde la biblioteca, con «+» y dentro del juego (v0.100.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  // Con «+» y sin su juego, se dice; un comprimido con otra cosa no es un juego
  await selector(page).setInputFiles(rom('prueba-psp-texturas.rar'))
  await expect(page.getByText(/es un pack de texturas de PSP: añade antes su juego/)).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Vale' }).click()
  await selector(page).setInputFiles(rom('prueba-psp.iso'))
  await expect(page.getByText('Juego añadido a PSP')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PSP')

  // El botón está en la biblioteca: el juego y después su pack
  await page.getByRole('button', { name: /^Texturas en HD/ }).click()
  const packs = page.getByTestId('packs-hd')
  const poner = async (ficheros: string[]) => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), packs.getByRole('button', { name: /prueba-psp/ }).click()])
    await c.setFiles(ficheros.map(rom))
  }
  await poner(['prueba-psp-texturas-clave.7z'])
  await expect(page.getByText(/El fichero lleva contraseña/)).toBeVisible({ timeout: 20_000 })
  await poner(['prueba-psp-texturas.part1.rar'])
  await expect(page.getByText(/Falta una parte del fichero/)).toBeVisible({ timeout: 20_000 })
  await poner(['prueba-psp-texturas.part2.rar'])
  await expect(page.getByText(/Falta la parte 1 de/)).toBeVisible({ timeout: 20_000 })
  await poner(['prueba-psp-texturas.part2.rar', 'prueba-psp-texturas.part1.rar'])
  await expect(page.getByText(/^Pack añadido\. Es de otra versión del juego \(ULUS00000\)/)).toBeVisible({ timeout: 20_000 })
  await expect(packs.getByText(/^prueba-psp-texturas\.part1\.rar, 2 imágenes, /)).toBeVisible()
  await poner(['prueba-psp-texturas.rar'])
  await expect(packs.getByText(/^prueba-psp-texturas\.rar, 2 imágenes, /)).toBeVisible({ timeout: 20_000 })
  // De los intentos no queda nada, y del pack de antes, tampoco
  const enDisco = () =>
    page.evaluate(async () => {
      const discos = await (await navigator.storage.getDirectory()).getDirectoryHandle('discos')
      const n: string[] = []
      for await (const [, d] of (discos as unknown as { entries(): AsyncIterable<[string, FileSystemDirectoryHandle]> }).entries()) for await (const [f] of (d as unknown as { entries(): AsyncIterable<[string, unknown]> }).entries()) n.push(f)
      return n.filter((f) => f.startsWith('texturas'))
    })
  expect((await enDisco()).length).toBe(1)
  expect((await deRegistro(page, 'Pack de texturas añadido')).pop()).toMatchObject({ imagenes: 2, tipo: 'rar', partes: 1, otra: true })

  // En el juego se ven, y el .7z se pone desde el menú, sin salir
  await page.reload()
  await entrar(page, 'PSP')
  await page.getByTestId('biblioteca').getByRole('button', { name: /^prueba-psp/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const cuadrantes = async () => Promise.all(([[205, 85, [255, 128, 0]], [255, 85, [0, 128, 255]], [205, 135, [128, 0, 255]], [255, 135, [128, 255, 0]]] as const).map(async ([x, y, c]) => parecido(await puntoPsp(page, x, y), [...c])))
  await expect.poll(cuadrantes, { timeout: 60_000 }).toEqual([true, true, true, true])
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^Cambiar el pack de texturas en HD/ }).click()])
  await c.setFiles(rom('prueba-psp-texturas.7z'))
  await expect(page.getByRole('button', { name: /^Cambiar el pack de texturas en HD.*\.7z$/ })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(async () => (await deRegistro(page, 'Juego abierto')).length, { timeout: 60_000 }).toBe(2)
  await expect.poll(cuadrantes, { timeout: 60_000 }).toEqual([true, true, true, true])
  expect((await enDisco()).length).toBe(1)
})

test('PlayStation: pack de texturas en HD de DuckStation, por envío y por página, con estados, apagado y quitado (v0.104.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(240_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-psx-dibujo.bin'))
  await expect(page.getByText('Juego añadido a PlayStation')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PlayStation')
  const packs = page.getByTestId('packs-hd')
  const poner = async (nombre: string) => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), packs.getByRole('button', { name: /prueba-psx-dibujo/ }).click()])
    await c.setFiles(rom(nombre))
  }
  await page.getByRole('button', { name: /^Texturas en HD/ }).click()
  await poner('prueba-psp-texturas.zip')
  await expect(page.getByText(/^Ese fichero no es un pack de texturas de PlayStation/)).toBeVisible({ timeout: 20_000 })
  await poner('prueba-psx-texturas.rar')
  await expect(packs.getByText(/^prueba-psx-texturas\.rar, 4 imágenes, /)).toBeVisible({ timeout: 20_000 })
  expect((await deRegistro(page, 'Pack de texturas añadido')).pop()).toMatchObject({ imagenes: 4, codigos: 'SLUS00000', tipo: 'rar' })
  await page.reload()
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx-dibujo, PlayStation/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 30_000 })

  // La escena de scripts/psx_dibujo.s y las imágenes de scripts/psx_texturas.py, en puntos de la consola
  const colores = (puntos: number[][]) =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement, puntos) => {
      const g = c.getContext('2d')!
      return puntos.map(([x, y]) => [...g.getImageData(Math.floor((x * c.width) / 320), Math.floor((y * c.height) / 240), 1, 1).data.slice(0, 3)].map((v) => Math.round(v / 85)).join(''))
    }, puntos)
  // Dos con la textura de 16 colores (tal cual y al doble): el marco amarillo, las rayas y el hueco, donde sigue el fondo.
  // Girada, el marco. En la de 256: con luz (64, 128, 255), arriba naranja, en medio la del juego y abajo cian
  const PUNTOS = [[18.5, 18.5], [100, 20], [48.5, 48.5], [160, 80], [270, 22.5], [48, 100], [48, 124], [48, 140]]
  await expect.poll(() => colores(PUNTOS.slice(0, 5)), { timeout: 20_000 }).toEqual(['330', '330', '001', '001', '330'])
  if (process.env.FOTO) await page.getByTestId('pantalla').screenshot({ path: process.env.FOTO })
  const con = await colores(PUNTOS)
  // Las rayas de la imagen, de un cuarto de punto: al doble de tamaño y a x2 se ven una a una
  const rayas = await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
    const g = c.getContext('2d')!
    return [...Array(8)].map((_, i) => g.getImageData(230 + i, 80, 1, 1).data[0] > 128)
  })
  expect(rayas.filter(Boolean).length).toBe(4)
  // Semitransparente, sumada al fondo: cian con algo del azul del fondo
  expect((await colores([[268, 160]]))[0]).toBe('033')
  await expect.poll(async () => (await deRegistro(page, 'Rendimiento')).pop()?.detalle, { timeout: 30_000 }).toMatchObject({ hdImagenes: 3, hdPendientes: 0 })
  expect((await deRegistro(page, 'Rendimiento')).pop()!.detalle).not.toHaveProperty('hdFallo')
  expect((await deRegistro(page, 'Juego abierto')).pop()).toMatchObject({ resolucion: 'grafica-x2', texturas: true, imagenesHd: 4 })

  // El disco manda las texturas una sola vez: tras cargar un estado solo vuelven si el estado dice qué había
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(1000)
  expect(await colores(PUNTOS)).toEqual(con)

  // Sin ellas, y otra vez con ellas: se reabre en el mismo punto
  const interruptor = async () => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('switch', { name: 'Texturas en HD' }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  await interruptor()
  await expect.poll(() => colores(PUNTOS.slice(0, 5)), { timeout: 30_000 }).toEqual(['333', '333', '300', '300', '333'])
  await interruptor()
  // El punto donde se reabre se guardó sin verlas y el disco no vuelve a mandarlas: vienen de la lista que lleva el estado
  await expect.poll(() => colores(PUNTOS), { timeout: 30_000 }).toEqual(con)

  // El iPhone se lleva la tarjeta gráfica con el juego en marcha: sigue con otra, con las mismas texturas y sin reabrirse
  // (v0.108.0). La nueva también se pierde, a mitad de un fotograma y al crear una textura: el juego no
  // se para (v0.112.0)
  await perderTarjeta(page, true)
  await expect.poll(async () => (await deRegistro(page, 'PlayStation: el iPhone ha retirado la tarjeta gráfica')).pop(), { timeout: 15_000 }).toMatchObject({ remedio: 'tarjeta' })
  await expect.poll(() => colores(PUNTOS), { timeout: 15_000 }).toEqual(con)
  await expect.poll(async () => (await deRegistro(page, 'PlayStation: la imagen en alta resolución vuelve a verse')).length, { timeout: 15_000 }).toBe(1)

  // Si la imagen se queda en negro por culpa del pack, la app lo quita y el juego sigue sin reabrirse (v0.107.0). Aquí,
  // con sus texturas puestas no se dibuja nada, tampoco en otra tarjeta gráfica
  const veces = (await deRegistro(page, 'Juego abierto')).length
  for (const w of page.workers())
    if (w.url().includes('motor'))
      await w.evaluate(`(() => {
        const P = WebGL2RenderingContext.prototype, dibujar = P.drawArrays
        P.drawArrays = function (...a) {
          const unidad = this.getParameter(this.ACTIVE_TEXTURE)
          this.activeTexture(this.TEXTURE2)
          const pack = this.getParameter(this.TEXTURE_BINDING_2D_ARRAY)
          this.activeTexture(unidad)
          if (!pack) dibujar.apply(this, a)
        }
      })()`)
  await expect(page.getByText(/^Las texturas en HD dejaban la imagen en negro/)).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => colores(PUNTOS.slice(0, 5)), { timeout: 15_000 }).toEqual(['333', '333', '300', '300', '333'])
  expect((await deRegistro(page, 'Juego abierto')).length).toBe(veces)
  expect((await deRegistro(page, 'PlayStation: la imagen en alta resolución no cuadra')).map((d) => d.remedio)).toEqual(['rehacer', 'tarjeta', 'sinPack'])

  // Con la imagen adelantada para la tele, la consola va y vuelve sin perderlas
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, tele: { activo: true, imagenMs: 100, sonidoMs: 0 } }))
  })
  await page.reload()
  await entrar(page, 'PlayStation')
  await page.getByRole('button', { name: /prueba-psx-dibujo, PlayStation/ }).first().click()
  await expect.poll(async () => (await deRegistro(page, 'Imagen adelantada para la tele')).length, { timeout: 30_000 }).toBeGreaterThan(0)
  await expect.poll(() => colores(PUNTOS), { timeout: 30_000 }).toEqual(con)
  // Y sin tarjeta gráfica a mitad: las fotos con las que vuelve atrás ya no están (v0.108.0)
  await perderTarjeta(page)
  await expect.poll(async () => (await deRegistro(page, 'PlayStation: el iPhone ha retirado la tarjeta gráfica')).length, { timeout: 15_000 }).toBe(2)
  await expect.poll(() => colores(PUNTOS), { timeout: 15_000 }).toEqual(con)

  // Quitar el pack no toca la partida, y el dibujo que cambió la app al ponerlo vuelve al de siempre (v0.105.0)
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /^Opciones de prueba-psx-dibujo/ }).first().click()
  await page.getByRole('button', { name: 'Quitar el pack' }).click()
  await page.waitForTimeout(600)
  await expect(page.getByText(/y el juego vuelve al dibujo de siempre/)).toBeVisible()
  await page.getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByText('Pack quitado')).toBeVisible()
  expect(await page.evaluate(() => Object.values((JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}') as { mandos: Record<string, { dibujoPsx?: string }> }).mandos).map((m) => m.dibujoPsx))).toEqual(['procesador'])
  await expect(page.getByRole('button', { name: 'Añadir un pack (.zip, .rar o .7z)' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

test('PSP: un disco que no arranca dice por qué y deja abrir otro juego (v0.88.1)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(90_000)
  await page.goto('/')
  // El mismo disco con el programa borrado: la carpeta PSP_GAME está, pero el ejecutable no vale
  const roto = readFileSync(rom('prueba-psp.iso'))
  const elf = roto.indexOf(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))
  expect(elf).toBeGreaterThan(0)
  roto.fill(0, elf, elf + 64)
  await selector(page).setInputFiles({ name: 'Disco roto.iso', mimeType: 'application/octet-stream', buffer: roto })
  await expect(page.getByText('Juego añadido a PSP')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PSP')
  await page.getByRole('button', { name: /^Disco roto, PSP/ }).first().click()
  await expect(page.getByText('No se ha podido abrir el juego')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/^El juego no ha arrancado: /)).toBeVisible()
  await page.getByRole('button', { name: 'Volver a la biblioteca' }).click()
  await selector(page).setInputFiles(rom('prueba-psp.iso'))
  await page.getByRole('button', { name: /^prueba-psp, PSP/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => (await deRegistro(page, 'Juego abierto')).length, { timeout: 20_000 }).toBeGreaterThan(0)
})

test('PSP: CSO y CHD, la resolución cambia en el mismo punto y el mando para juegos de rol acepta con equis (v0.88.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  const cuenta = await contarImagenesVacias(page)
  await page.goto('/')
  // El CSO se reconoce desde el inicio; el CHD, comprimido, desde la biblioteca de PSP
  await selector(page).setInputFiles(rom('prueba-psp.cso'))
  await expect(page.getByText('Juego añadido a PSP')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PSP')
  await selector(page).setInputFiles({ name: 'Prueba CHD.chd', mimeType: 'application/octet-stream', buffer: readFileSync(rom('prueba-psp.chd')) })
  await page.getByRole('button', { name: /^Prueba CHD, PSP/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => comprobadoPsp(page), { timeout: 60_000 }).toEqual([true, true, true])
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Resolución de PSP' }).getByRole('radio', { name: 'x3' }).click()
  await expect(page.getByText('1440 x 816')).toBeVisible()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: /juegos de rol/i }).click()
  await expect(page.getByText('Palancas analógicas')).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(async () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`), { timeout: 60_000 }).toBe('1440x816')
  await expect.poll(() => comprobadoPsp(page), { timeout: 60_000 }).toEqual([true, true, true])
  // Con el mando para juegos de rol, la equis sigue siendo la equis y la palanca se queda
  const mando = page.getByTestId('mando')
  await expect(mando.getByTestId('palanca-izquierda')).toBeVisible()
  await pulsar(page, '✕', 100)
  await expect.poll(async () => parecido(await puntoPsp(page, 31, 31), [255, 255, 255]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  // Con la cruceta arriba, el juego va a menos imágenes y sin ritmo fijo: ninguna llega vacía
  const cruceta = (await mando.getByLabel('Cruceta').boundingBox())!
  await page.mouse.move(cruceta.x + cruceta.width / 2, cruceta.y + cruceta.height * 0.12)
  await page.mouse.down()
  await expect.poll(async () => parecido(await puntoPsp(page, 31 + 8 * 38, 31), [255, 255, 255]), { timeout: 15_000 }).toBe(true)
  const antes = await cuenta()
  await expect.poll(async () => (await cuenta()).todas - antes.todas, { timeout: 30_000 }).toBeGreaterThan(60)
  expect((await cuenta()).vacias - antes.vacias).toBe(0)
  await page.mouse.up()
})

/** Color de un punto de la 3DS, en fracción de la imagen: las disposiciones cambian su medida */
const punto3ds = (page: Page, x: number, y: number) => puntoPsp(page, x * 480, y * 272)
/** Con las pantallas apiladas (400 x 480): un punto de la de arriba y uno de la táctil, que va centrada debajo */
const arriba3ds = (page: Page, x: number, y: number) => punto3ds(page, x / 400, y / 480)
const abajo3ds = (page: Page, x: number, y: number) => punto3ds(page, (40 + x) / 400, (240 + y) / 480)
/** Las comprobaciones del programa: la profundidad, las cuentas y el sonido (scripts/n3ds_disco) */
const VERDE_3DS = [32, 192, 64]
const comprobado3ds = async (page: Page) => [parecido(await arriba3ds(page, 16, 16), VERDE_3DS), parecido(await arriba3ds(page, 38, 16), VERDE_3DS), parecido(await arriba3ds(page, 82, 16), VERDE_3DS)]
/**
 * Dónde queda la imagen después de cambiar de medida, con esa proporción. La página la coloca en dos pasos y Chromium
 * no da el alto nuevo de la zona hasta el fotograma siguiente: entre los dos ya tiene la proporción buena, en un sitio
 * que nadie llega a ver. Se espera a que siga igual dos fotogramas después
 */
const imagenColocada = async (page: Page, proporcion: number) => {
  let caja = { x: 0, y: 0, width: 0, height: 0 }
  await expect.poll(async () => {
    const [a, b] = await page.getByTestId('pantalla').evaluate(async (c) => {
      const medir = () => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
      const antes = medir()
      for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r))
      return [antes, medir()]
    })
    caja = b
    return JSON.stringify(a) === JSON.stringify(b) && Math.abs(b.width / b.height - proporcion) < 0.02
  }, { timeout: 15_000 }).toBe(true)
  return caja
}
const medida3ds = (page: Page) => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)

test('Nintendo 3DS (en pruebas): cartucho, dos pantallas, mando, táctil, partida y estados (v0.89.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-3ds.3ds'))
  await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Nintendo 3DS')
  await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'laguna')
  expect((await deRegistro(page, 'Juego abierto')).pop()).toMatchObject({ sistema: 'n3ds', ritmo: 'propio', resolucion: 'x2' })
  const mando = page.getByTestId('mando')
  // En el orden de los cuadros del programa
  const botones = [['A', 0], ['B', 1], ['X', 2], ['Y', 3], ['L', 4], ['R', 5], ['Start', 6], ['Select', 7]] as const
  for (const [n] of botones) await expect(mando.getByRole('button', { name: n, exact: true })).toBeVisible()
  await expect(mando.getByTestId('palanca-derecha')).toHaveCount(0)

  await expect.poll(() => comprobado3ds(page), { timeout: 60_000 }).toEqual([true, true, true])
  // A x2, las dos pantallas van en una imagen de 800 x 960; sin partida, la franja de abajo es marrón
  expect(await medida3ds(page)).toBe('800x960')
  expect(parecido(await abajo3ds(page, 160, 236), [128, 64, 16])).toBe(true)

  for (const [n, i] of botones) {
    const cuadro = () => abajo3ds(page, 18 + 26 * i, 18)
    expect(parecido(await cuadro(), [88, 88, 88]), n).toBe(true)
    await pulsar(page, n, 100)
    await expect.poll(async () => parecido(await cuadro(), [255, 255, 255]), { timeout: 15_000, message: n }).toBe(true)
    await page.mouse.up()
    await expect.poll(async () => parecido(await cuadro(), [88, 88, 88]), { timeout: 15_000 }).toBe(true)
  }
  // La cruceta, hacia arriba, y la palanca, a la derecha: el cuadro amarillo se va a ese lado
  const caja = async (l: ReturnType<typeof mando.getByLabel>) => (await l.boundingBox())!
  const [cru, pal] = [await caja(mando.getByLabel('Cruceta')), await caja(mando.getByTestId('palanca-izquierda'))]
  expect(pal.y + pal.height).toBeLessThanOrEqual(cru.y + 1)
  await page.mouse.move(cru.x + cru.width / 2, cru.y + cru.height * 0.12)
  await page.mouse.down()
  await expect.poll(async () => parecido(await abajo3ds(page, 18 + 26 * 8, 18), [255, 255, 255]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  await page.mouse.move(pal.x + pal.width / 2, pal.y + pal.height / 2)
  await page.mouse.down()
  await page.mouse.move(pal.x + pal.width, pal.y + pal.height / 2, { steps: 4 })
  await expect.poll(async () => parecido(await abajo3ds(page, 82, 80), [240, 208, 32]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  // El dedo en la pantalla de abajo: un cuadro magenta justo ahí
  const imagen = (await page.getByTestId('pantalla').boundingBox())!
  await page.mouse.move(imagen.x + (imagen.width * (40 + 220)) / 400, imagen.y + (imagen.height * (240 + 150)) / 480)
  await page.mouse.down()
  await expect.poll(async () => parecido(await abajo3ds(page, 220, 150), [224, 32, 192]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  await expect.poll(async () => parecido(await abajo3ds(page, 220, 150), [64, 48, 32]), { timeout: 15_000 }).toBe(true)
  // Start ha guardado la partida: el cuadro que faltaba, verde
  await expect.poll(async () => parecido(await arriba3ds(page, 60, 16), VERDE_3DS), { timeout: 15_000 }).toBe(true)

  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => comprobado3ds(page), { timeout: 30_000 }).toEqual([true, true, true])
  // Sonido y el código del juego traducido a WebAssembly, en la primera medida
  await expect.poll(async () => Math.max(0, ...(await deRegistro(page, 'Rendimiento')).map((r) => r.detalle?.regiones ?? 0)), { timeout: 40_000 }).toBeGreaterThan(0)
  expect(Math.max(...(await deRegistro(page, 'Rendimiento')).map((r) => r.sonidoSeg ?? 0))).toBeGreaterThan(0)

  // La partida del juego se conserva: al volver a abrirlo desde el principio, la franja es azul
  await page.waitForTimeout(1500)
  await page.reload()
  await entrar(page, 'Nintendo 3DS')
  await page.getByRole('button', { name: /Opciones de/ }).first().click()
  await page.getByRole('button', { name: /^(Jugar|Arrancar el juego desde el principio)$/ }).click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(async () => parecido(await abajo3ds(page, 160, 236), [32, 96, 224]), { timeout: 30_000 }).toBe(true)
})

test('Nintendo 3DS: paquete .cia, las disposiciones y la resolución sin reabrir, el toque en cada una y los juegos cifrados (v0.89.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  // Un cartucho cifrado: no se añade y dice por qué
  const cifrado = readFileSync(rom('prueba-3ds.3ds'))
  cifrado.fill(0xa5, cifrado.readUInt32LE(0x120) * 0x200)
  await selector(page).setInputFiles({ name: 'Cifrado.3ds', mimeType: 'application/octet-stream', buffer: cifrado })
  await expect(page.getByText(/«Cifrado.3ds» no se ha añadido: .*cifrado/)).toBeVisible({ timeout: 20_000 })
  await selector(page).setInputFiles(rom('prueba-3ds.cia'))
  await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Nintendo 3DS')
  await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => comprobado3ds(page), { timeout: 60_000 }).toEqual([true, true, true])

  const elegir = async (grupo: string, opcion: string) => {
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: grupo }).getByRole('radio', { name: opcion }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  /** Toca la táctil, que está en ese recuadro de la imagen (en puntos de la consola), y mira el cuadro magenta */
  const tocar = async (ancho: number, alto: number, x: number, y: number, escala: number) => {
    const c = await imagenColocada(page, ancho / alto)
    const [px, py] = [(x + 160 * escala) / ancho, (y + 170 * escala) / alto]
    await page.mouse.move(c.x + c.width * px, c.y + c.height * py)
    await page.mouse.down()
    await expect.poll(async () => parecido(await punto3ds(page, px, py), [224, 32, 192]), { timeout: 15_000 }).toBe(true)
    await page.mouse.up()
    await expect.poll(async () => parecido(await punto3ds(page, px, py), [64, 48, 32]), { timeout: 15_000 }).toBe(true)
  }
  await tocar(400, 480, 40, 240, 1)
  await elegir('Pantallas de Nintendo 3DS', 'Lado a lado')
  await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('1440x480')
  await tocar(720, 240, 400, 0, 1)
  await elegir('Pantallas de Nintendo 3DS', 'Solo una')
  await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('800x480')
  await page.getByRole('button', { name: 'Cambiar a la pantalla de abajo' }).click()
  await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('640x480')
  await tocar(320, 240, 0, 0, 1)
  await page.getByRole('button', { name: 'Cambiar a la pantalla de arriba' }).click()
  await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('800x480')
  // En «grande», la otra va arriba a la derecha y también se toca
  await elegir('Pantallas de Nintendo 3DS', 'Grande y pequeña')
  const ancho3ds = async () => Number((await medida3ds(page)).split('x')[0]) / 2
  await expect.poll(ancho3ds, { timeout: 15_000 }).toBeGreaterThan(520)
  const ancho = await ancho3ds()
  await tocar(ancho, 240, 400, 0, (ancho - 400) / 320)
  // «Intermedia» (v0.186.0): la táctil, en el centro de la derecha; y con la de abajo de principal, a la izquierda
  await elegir('Pantallas de Nintendo 3DS', 'Intermedia')
  await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('1226x480')
  await tocar(613, 240, 400, 40, 2 / 3)
  await page.getByRole('button', { name: 'Cambiar a la pantalla de abajo' }).click()
  await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('1172x480')
  await tocar(586, 240, 0, 0, 1)
  await page.getByRole('button', { name: 'Cambiar a la pantalla de arriba' }).click()
  // La resolución, también en marcha
  await elegir('Pantallas de Nintendo 3DS', 'Apiladas')
  await elegir('Resolución de Nintendo 3DS', 'x3')
  await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe('1200x1440')
  await expect.poll(() => comprobado3ds(page), { timeout: 15_000 }).toEqual([true, true, true])
  expect(await deRegistro(page, 'Juego abierto')).toHaveLength(1)
})

test('Nintendo 3DS: las resoluciones intermedias y «Mejorar imagen», con el juego en marcha (v0.188.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-3ds.3ds'))
  await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Nintendo 3DS')
  await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const bien = () => expect.poll(() => comprobado3ds(page), { timeout: 30_000 }).toEqual([true, true, true])
  await bien()
  const elegir = async (grupo: string, opcion: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: grupo }).getByRole('radio', { name: opcion, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  // El juego no se vuelve a abrir: la imagen cambia de medida y todo sigue en su sitio
  for (const [f, m] of [['x1,25', '500x600'], ['x1,5', '600x720'], ['x1,75', '700x840'], ['x1', '400x480']] as const) {
    await elegir('Resolución de Nintendo 3DS', f)
    await expect.poll(() => medida3ds(page), { timeout: 20_000, message: f }).toBe(m)
    await bien()
    await expect(page.getByText(`Imagen a ${f}`, { exact: true })).toBeVisible({ timeout: 15_000 })
  }
  // Con FSR, las dos pantallas juntas no pasan de los puntos de una imagen de 960 x 720
  await elegir('Mejorar imagen', 'FSR 720')
  const puntos = async () => (await medida3ds(page)).split('x').reduce((a, b) => a * Number(b), 1)
  await expect.poll(puntos, { timeout: 20_000 }).toBeGreaterThan(680_000)
  expect(await puntos()).toBeLessThan(693_000)
  await bien()
  await expect(page.getByText('Imagen a x1, con FSR')).toBeVisible({ timeout: 15_000 })
  // La táctil sigue en su sitio: el programa pinta un cuadro magenta debajo del lápiz
  const [px, py] = [(40 + 160) / 400, (240 + 170) / 480]
  const caja = (await page.getByTestId('pantalla').boundingBox())!
  await page.mouse.move(caja.x + px * caja.width, caja.y + py * caja.height)
  await page.mouse.down()
  await expect.poll(async () => parecido(await punto3ds(page, px, py), [224, 32, 192]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  // Las pantallas y la resolución, con la mejora puesta
  await elegir('Pantallas de Nintendo 3DS', 'Lado a lado')
  // En vertical ocupan menos de ese tope: los puntos de la pantalla. En horizontal, el tope
  const enPantalla = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => Math.round(parseFloat(c.style.width) * devicePixelRatio))
  const ancho3 = async () => { const [w, h] = (await medida3ds(page)).split('x').map(Number); return Math.abs(w / h - 3) < 0.02 ? w : 0 }
  await expect.poll(async () => Math.abs((await ancho3()) - (await enPantalla())), { timeout: 20_000 }).toBeLessThan(2)
  const vertical = page.viewportSize()!
  await page.setViewportSize({ width: vertical.height, height: vertical.width })
  await expect.poll(async () => { const w = await ancho3(); return w > 1430 && w < 1445 }, { timeout: 20_000 }).toBe(true)
  await page.setViewportSize(vertical)
  await elegir('Resolución de Nintendo 3DS', 'x1,25')
  await expect(page.getByText('Imagen a x1,25, con FSR')).toBeVisible({ timeout: 15_000 })
  await elegir('Pantallas de Nintendo 3DS', 'Apiladas')
  await bien()
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await bien()
  await elegir('Mejorar imagen', 'Bordes')
  await expect.poll(() => medida3ds(page), { timeout: 20_000 }).toBe('500x600')
  await bien()
  await elegir('Mejorar imagen', 'No')
  await expect(page.getByText('Imagen a x1,25', { exact: true })).toBeVisible({ timeout: 15_000 })
  await bien()
  expect(await deRegistro(page, 'Juego abierto')).toHaveLength(1)
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

test('Nintendo 3DS: la segunda pantalla con su resolución, sin perder puntos y sin los filtros de la principal (v0.189.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-3ds.3ds'))
  await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Nintendo 3DS')
  await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const bien = () => expect.poll(() => comprobado3ds(page), { timeout: 30_000 }).toEqual([true, true, true])
  await bien()
  const elegir = async (grupo: string, opcion: string) => {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: grupo, exact: true }).getByRole('radio', { name: opcion, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
  }
  const mide = (m: string) => expect.poll(() => medida3ds(page), { timeout: 20_000, message: m }).toBe(m)
  const segunda = 'Resolución de la segunda pantalla'
  await elegir('Resolución de Nintendo 3DS', 'x1')
  await mide('400x480')
  // Una encima de otra, la imagen crece hasta la de la segunda y todo sigue en su sitio
  await elegir(segunda, 'x1,5')
  await mide('600x720')
  await bien()
  await elegir(segunda, 'Igual')
  await mide('400x480')
  // En «Intermedia» se ve reducida: aunque lleve la misma, la imagen crece para que no pierda puntos
  await elegir('Pantallas de Nintendo 3DS', 'Intermedia')
  await mide('919x360')
  await elegir(segunda, 'x1,5')
  await mide('1337x523')
  // Con FSR en la principal, la táctil sigue en su sitio: el programa pinta un cuadro magenta debajo del lápiz
  await elegir('Mejorar imagen', 'FSR 720')
  await expect(page.getByText('Imagen a x1, con FSR')).toBeVisible({ timeout: 15_000 })
  const [px, py] = [(400 + 160 / 1.5) / (400 + 320 / 1.5), (40 + 170 / 1.5) / 240]
  const caja = (await page.getByTestId('pantalla').boundingBox())!
  await page.mouse.move(caja.x + px * caja.width, caja.y + py * caja.height)
  await page.mouse.down()
  await expect.poll(async () => parecido(await punto3ds(page, px, py), [224, 32, 192]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  await elegir('Mejorar imagen', 'Bordes')
  await mide('1337x523')
  await elegir('Pantallas de Nintendo 3DS', 'Apiladas')
  await mide('600x720')
  await bien()
  await elegir('Mejorar imagen', 'FSR 720')
  await bien()
  // Se queda con el juego, y al volver a abrirlo sigue igual
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()
  await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await bien()
  expect((await deRegistro(page, 'Juego abierto')).map((a) => a.segunda)).toEqual(['igual', '1.5'])
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

for (const [juego, de16] of [['prueba-3ds-comparte', false], ['prueba-3ds-mitad', true]] as const)
  test(`Nintendo 3DS: la memoria que comparten dos imágenes${de16 ? ', una de 16 bits,' : ''} no hace esperar a la tarjeta gráfica (${de16 ? 'v0.229.0' : 'v0.221.0'})`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
    test.setTimeout(120_000)
    await page.addInitScript(() => {
      const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
      localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, resolucion3ds: '1' }))
    })
    await page.goto('/')
    await selector(page).setInputFiles(rom(`${juego}.3ds`))
    await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
    await entrar(page, 'Nintendo 3DS')
    await page.getByRole('button', { name: new RegExp(`^${juego}, Nintendo 3DS`) }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    const medidas = async () => (await deRegistro(page, 'Rendimiento')).map((r) => r.detalle as Record<string, unknown>)
    await expect.poll(async () => Math.max(0, ...(await medidas()).map((d) => Number(d?.recolocadas ?? 0))), { timeout: 60_000 }).toBeGreaterThan(20)
    expect((await medidas()).filter((d) => d?.lecturas)).toEqual([])
    expect((await deRegistro(page, 'Juego abierto'))[0].new3ds).toBe(false)
    // Abajo, el fondo de la imagen que comparte la memoria, y encima lo que dejó la profundidad de arriba
    const colores = () =>
      page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
        const t = document.createElement('canvas')
        t.width = c.width
        t.height = c.height
        const g = t.getContext('2d')!
        g.drawImage(c, 0, 0)
        return [0, 1].map((k) => {
          const d = g.getImageData(c.width * 0.15, (c.height / 2) * k + 4, c.width * 0.7, c.height / 2 - 8).data
          const vistos = new Set<number>()
          for (let i = 0; i < d.length; i += 4) vistos.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4))
          return vistos.size > 20
        })
      })
    await expect.poll(colores, { timeout: 20_000 }).toEqual([true, true])
    expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
  })

test('Nintendo 3DS: ni la imagen del ojo derecho ni, con «Ahorrar batería», la mitad de las imágenes se dibujan (v0.198.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.addInitScript(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, limite30: true, resolucion3ds: '1' }))
  })
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-3ds-ojos.3ds'))
  await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Nintendo 3DS')
  await page.getByRole('button', { name: /^prueba-3ds-ojos, Nintendo 3DS/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  const medidas = async (cual: string) => (await deRegistro(page, 'Rendimiento')).map((r) => Number(r.detalle?.[cual] ?? 0))
  // De las dos de arriba se dibuja una; y de las imágenes que se enseñan, unas dos de cada tres con las paradas del programa
  await expect.poll(async () => Math.max(0, ...(await medidas('ojoDerecho'))), { timeout: 60_000 }).toBeGreaterThanOrEqual(1)
  await expect.poll(async () => Math.max(0, ...(await medidas('imagenesSinDibujar'))), { timeout: 60_000 }).toBeGreaterThan(0.1)
  // Las dos pantallas, con su fondo y con algo encima
  const colores = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = c.width
      t.height = c.height
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0)
      return [0, 1].map((k) => {
        const d = g.getImageData(c.width * 0.15, (c.height / 2) * k + 4, c.width * 0.7, c.height / 2 - 8).data
        const vistos = new Set<number>()
        for (let i = 0; i < d.length; i += 4) vistos.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4))
        return vistos.size > 20
      })
    })
  await expect.poll(colores, { timeout: 20_000 }).toEqual([true, true])
  // Un estado guardado entre dos imágenes sigue bien al cargarlo
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect.poll(async () => (await deRegistro(page, 'Guardado rápido')).length, { timeout: 30_000 }).toBeGreaterThan(0)
  // Varias veces, en momentos distintos: con una imagen pendiente de dibujar, la carga fallaba una de cada tres (v0.214.0)
  for (let vez = 1; vez <= 6; vez++) {
    await page.waitForTimeout(500 + vez * 37)
    await page.getByRole('button', { name: 'Cargar rápido' }).click()
    await expect.poll(async () => (await deRegistro(page, 'Estado cargado')).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(vez)
  }
  await expect.poll(colores, { timeout: 20_000 }).toEqual([true, true])
  // Y se pueden pedir las dos, sin cerrar el juego
  await page.getByRole('button', { name: 'Menú' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Dibujar los dos ojos' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(async () => (await medidas('ojoDerecho')).at(-1), { timeout: 90_000 }).toBe(0)
  await expect.poll(colores, { timeout: 20_000 }).toEqual([true, true])
  expect(await deRegistro(page, 'Juego abierto')).toHaveLength(1)
  expect(await page.evaluate(() => localStorage.getItem('puchiemulator-registro') ?? '')).not.toContain('El emulador ha fallado')
})

test('Nintendo 3DS: con el dibujo en otro hilo, la misma imagen, los mismos estados y las mismas opciones (v0.202.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('puchiemulator-ajustes') ?? '{}')
    localStorage.setItem('puchiemulator-ajustes', JSON.stringify({ ...a, hiloDibujo3ds: true, resolucion3ds: '1', mejoraImagen: 'bordes' }))
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 15_000 }).toBe(true)
  await selector(page).setInputFiles(rom('prueba-3ds.3ds'))
  await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Nintendo 3DS')
  const abrir = async () => {
    await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => comprobado3ds(page), { timeout: 60_000 }).toEqual([true, true, true])
  }
  await abrir()
  const detalle = async () => (await deRegistro(page, 'Rendimiento')).map((r) => r.detalle).filter((d) => d?.hilos === 2).pop()
  await expect.poll(detalle, { timeout: 40_000 }).toBeTruthy()
  const d = await detalle()
  expect(d.glOrdenes).toBeGreaterThan(20)
  expect(d.preguntan ?? '').not.toContain('getError')
  // La captura de los estados y cargarlos, que leen lo dibujado
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await expect(page.getByText('Guardado rápido', { exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => comprobado3ds(page), { timeout: 30_000 }).toEqual([true, true, true])
  // La resolución y los filtros, en marcha
  for (const [grupo, opcion, medida] of [['Resolución de Nintendo 3DS', 'x2', '800x960'], ['Mejorar imagen', 'No', '800x960']] as const) {
    await page.getByRole('button', { name: 'Menú' }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: grupo }).getByRole('radio', { name: opcion, exact: true }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe(medida)
    await expect.poll(() => comprobado3ds(page), { timeout: 30_000 }).toEqual([true, true, true])
  }
  expect((await deRegistro(page, 'Aviso')).filter((r) => /gl|dibujo/i.test(JSON.stringify(r)))).toEqual([])
})

test('Nintendo 3DS: la palanca derecha del mando es el lápiz, en cada disposición, o la palanca C si se quita (v0.111.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(120_000)
  const { poner, ejes } = await mandoSimulado(page)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-3ds.3ds'))
  await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Nintendo 3DS')
  await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => comprobado3ds(page), { timeout: 60_000 }).toEqual([true, true, true])
  const cursor = page.getByTestId('cursor-lapiz')
  /** El programa pinta un cuadro magenta debajo del lápiz: con el cursor en ese sitio de la imagen */
  const tocaDondeEsta = async () => {
    await ejes(0, 0, 0.3, -0.3)
    await expect(cursor).toBeVisible()
    await ejes(0, 0, 0, 0)
    await page.waitForTimeout(150)
    const [x, y] = await cursor.evaluate((e: HTMLElement) => [parseFloat(e.style.left) / 100, parseFloat(e.style.top) / 100])
    // El gatillo, no más de los 4 segundos que dura el cursor desde la última vez
    await poner(7)
    await expect.poll(async () => parecido(await punto3ds(page, x, y), [224, 32, 192]), { timeout: 15_000 }).toBe(true)
    await poner()
    await expect.poll(async () => parecido(await punto3ds(page, x, y), [224, 32, 192]), { timeout: 15_000 }).toBe(false)
    return [x, y]
  }
  const [x, y] = await tocaDondeEsta()
  expect(x).toBeGreaterThan(0.4)
  expect(y).toBeGreaterThan(0.5)
  for (const [opcion, medida] of [['Lado a lado', '1440x480'], ['Grande y pequeña', '1084x480']] as const) {
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Pantalla/ }).click()
    await page.getByRole('radiogroup', { name: 'Pantallas de Nintendo 3DS' }).getByRole('radio', { name: opcion }).click()
    await page.getByRole('button', { name: 'Volver al menú' }).click()
    await page.getByRole('button', { name: 'Seguir jugando' }).click()
    await expect.poll(() => medida3ds(page), { timeout: 15_000 }).toBe(medida)
    const [px] = await tocaDondeEsta()
    expect(px, opcion).toBeGreaterThan(0.55)
  }
})

test('Nintendo 3DS: sin el lápiz, la consola es una New 3DS con su segunda palanca, ZL y ZR, y los estados de una no van en la otra (v0.220.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  const { poner, ejes } = await mandoSimulado(page)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-3ds.3ds'))
  await expect(page.getByText('Juego añadido a Nintendo 3DS')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'Nintendo 3DS')
  const abrir = async () => {
    await page.getByRole('button', { name: /^prueba-3ds, Nintendo 3DS/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => comprobado3ds(page), { timeout: 60_000 }).toEqual([true, true, true])
  }
  const es = (x: number, y: number, color: [number, number, number]) => expect.poll(async () => parecido(await abajo3ds(page, x, y), color), { timeout: 15_000 }).toBe(true)
  const AZUL: [number, number, number] = [32, 48, 96]
  const NARANJA: [number, number, number] = [240, 128, 32]
  await abrir()
  expect(parecido(await abajo3ds(page, 205, 45), AZUL)).toBe(false)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Mando/ }).click()
  await page.getByRole('switch', { name: 'Palanca derecha como lápiz' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Salir a la biblioteca' }).click()

  // Al abrirlo otra vez, la consola es la otra: el punto donde se dejó pasa a una ranura
  await abrir()
  await expect(page.getByText(/Consola cambiada/)).toBeVisible()
  await es(205, 45, AZUL)
  await es(240, 80, NARANJA)
  await ejes(0, 0, 1, 0)
  await es(274, 80, NARANJA)
  await es(240, 80, AZUL)
  await expect(page.getByTestId('cursor-lapiz')).toBeHidden()
  await ejes(0, 0, 0, -1)
  await es(240, 46, NARANJA)
  await ejes(0, 0, 0, 0)
  await es(210, 136, [88, 88, 88])
  await poner(6)
  await es(210, 136, [255, 255, 255])
  await es(236, 136, [88, 88, 88])
  await poner(7)
  await es(236, 136, [255, 255, 255])
  await poner()

  // El de antes no se carga aquí, y lo dice; uno de esta consola, sí
  await page.getByRole('button', { name: 'Guardar rápido' }).click()
  await page.getByRole('button', { name: 'Cargar rápido' }).click()
  await expect(page.getByText('Guardado rápido cargado')).toBeVisible({ timeout: 15_000 })
  await es(205, 45, AZUL)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Estados/ }).click()
  await page.getByRole('button', { name: /^Cargar.*Con la 3DS normal|^Cargar la ranura 1/ }).first().click()
  await expect(page.getByText(/Ese estado es de la 3DS normal/)).toBeVisible({ timeout: 15_000 })
})

/** El color de un punto de la pantalla de la Vita (960 x 544) */
const puntoVita = (page: Page, x: number, y: number) => puntoPsp(page, x / 2, y / 2)

/** Una traducción para el programa de prueba (v0.185.0): cambia de sitio dos botones de su tabla y su fichero crece */
function traduccionDePrueba(eboot: Buffer, serie = 'PUCH00001'): Buffer {
  const nuevo = Buffer.concat([eboot, Buffer.alloc(100)])
  const en = eboot.indexOf(Buffer.from([0, 0x10, 0, 0, 0, 0x20, 0, 0]))
  expect(en).toBeGreaterThan(0)
  nuevo.writeUInt32LE(0x2000, en)
  nuevo.writeUInt32LE(0x1000, en + 4)
  const num = (n: number) => { const r = []; for (; n > 127; n >>>= 7) r.push((n & 127) | 128); return [...r, n] }
  // Copia hasta la tabla, los ocho bytes nuevos, la copia de lo demás y el relleno
  const ordenes = Buffer.from([0, ...num(en), 0, 8, ...nuevo.subarray(en, en + 8), ...num(eboot.length - en - 8), 16, ...num(100), ...Buffer.alloc(100)])
  const cabecera = Buffer.from(JSON.stringify({ serie, idioma: 'es', nombre: 'Español', ficheros: [{ ruta: 'eboot.bin', antes: eboot.length, tam: nuevo.length, piezas: [[0, 0, eboot.length, 0, nuevo.length, crc32(nuevo), ordenes.length]] }] }))
  const numeros = Buffer.alloc(8)
  numeros.writeUInt32LE(1, 0)
  numeros.writeUInt32LE(cabecera.length, 4)
  return gzipSync(Buffer.concat([Buffer.from('PUCHTRAD'), numeros, cabecera, ordenes]))
}

test('PS Vita: traducción encima del juego, con su interruptor, y quitarla (v0.185.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-vita.zip'))
  await expect(page.getByText('Juego añadido a PS Vita')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PS Vita')
  const opciones = async () => {
    await page.getByRole('button', { name: /Opciones de/ }).first().click()
    await expect(page.getByTestId('traduccion')).toBeVisible()
  }
  const cerrar = async () => {
    await page.waitForTimeout(600)
    await cerrarHoja(page)
    await expect(page.getByTestId('traduccion')).toBeHidden()
  }
  /** Qué cuadro enciende el triángulo: el suyo es el 4, y el 5, el del círculo */
  const triangulo = async () => {
    await page.getByRole('button', { name: /^Prueba Puchi, PS Vita/ }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(async () => parecido(await puntoVita(page, 80, 80), [255, 0, 0]), { timeout: 60_000 }).toBe(true)
    await pulsar(page, 'Triángulo', 100)
    const cual = async () => { for (const i of [4, 5]) if (parecido(await puntoVita(page, 60 + i * 60, 180), [255, 255, 0])) return i; return 0 }
    await expect.poll(cual, { timeout: 15_000 }).toBeGreaterThan(0)
    const r = await cual()
    await page.mouse.up()
    await page.getByRole('button', { name: 'Menú', exact: true }).click()
    await page.getByRole('button', { name: /^Salir/ }).click()
    await expect(page.getByTestId('juego')).toBeHidden({ timeout: 20_000 })
    return r
  }
  const z = readFileSync(rom('prueba-vita.zip'))
  // El eboot.bin es lo primero del .zip
  const nombre = z.readUInt16LE(26)
  const datos = z.subarray(30 + nombre + z.readUInt16LE(28))
  const eboot = z.readUInt16LE(8) ? inflateRawSync(datos) : datos.subarray(0, z.readUInt32LE(18))
  expect(z.toString('utf8', 30, 30 + nombre)).toContain('eboot.bin')

  await opciones()
  const elegir = async (name: string, buffer: Buffer) => {
    const [fichero] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Añadir una traducción (.puchitrad)' }).click()])
    await fichero.setFiles({ name, mimeType: 'application/octet-stream', buffer })
  }
  await elegir('otra.puchitrad', traduccionDePrueba(eboot, 'PCSE00120'))
  await expect.poll(async () => (await deRegistro(page, 'No se pudo añadir la traducción')).pop()?.motivo, { timeout: 20_000 }).toBe('Esta traducción es para otro juego (PCSE00120).')
  await elegir('nada.puchitrad', Buffer.from('nada'))
  await expect(page.getByText('Ese fichero no es una traducción para la app.')).toBeVisible({ timeout: 20_000 })
  await elegir('es.puchitrad', traduccionDePrueba(eboot))
  await expect(page.getByText('Traducción añadida: el juego se abrirá en español')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('switch', { name: 'Jugar en español' })).toBeChecked()
  await cerrar()
  expect(await triangulo()).toBe(5)
  expect((await deRegistro(page, 'Traducción del juego')).pop()).toMatchObject({ traducido: 1 })

  await opciones()
  await page.getByRole('switch', { name: 'Jugar en español' }).click()
  await expect(page.getByRole('switch', { name: 'Jugar en español' })).not.toBeChecked()
  await cerrar()
  expect(await triangulo()).toBe(4)

  await opciones()
  await page.getByRole('button', { name: 'Quitar la traducción' }).click()
  await page.waitForTimeout(600)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Quitar' }).click()
  await expect(page.getByText('Traducción quitada')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Añadir una traducción (.puchitrad)' })).toBeVisible()
})

test('PS Vita (en pruebas): juego en .zip, imagen, mando con dos palancas, táctil, sonido y partida guardada (v0.94.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(150_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-vita.zip'))
  await expect(page.getByText('Juego añadido a PS Vita')).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PS Vita')
  await page.getByRole('button', { name: /^Prueba Puchi, PS Vita/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect(page.getByTestId('juego')).toHaveAttribute('data-tema', 'nocturna')
  expect((await deRegistro(page, 'Juego abierto')).pop()).toMatchObject({ sistema: 'vita', ritmo: 'propio' })

  // Rojo, verde y azul, y el fondo
  await expect.poll(async () => [parecido(await puntoVita(page, 80, 80), [255, 0, 0]), parecido(await puntoVita(page, 180, 80), [0, 255, 0]), parecido(await puntoVita(page, 280, 80), [0, 0, 255])], { timeout: 60_000 }).toEqual([true, true, true])
  expect(await page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)).toBe('960x544')

  // Sin estados guardados: ni guardado rápido ni ranuras en el menú
  await expect(page.getByRole('button', { name: 'Guardar rápido' })).toHaveCount(0)
  const mando = page.getByTestId('mando')
  const [cru, izq, der] = await Promise.all([mando.getByLabel('Cruceta'), mando.getByTestId('palanca-izquierda'), mando.getByTestId('palanca-derecha')].map(async (l) => (await l.boundingBox())!))
  expect(cru.y + cru.height).toBeLessThanOrEqual(izq.y + 1)

  // Cada botón enciende su cuadro
  const botones = [['Triángulo', 4], ['Círculo', 5], ['Equis', 6], ['Cuadrado', 7], ['L', 8], ['R', 9], ['Select', 10], ['Start', 11]] as const
  const cuadro = (i: number) => puntoVita(page, 60 + i * 60, 180)
  for (const [n, i] of botones) {
    expect(parecido(await cuadro(i), [96, 96, 96]), n).toBe(true)
    await pulsar(page, n, 100)
    await expect.poll(async () => parecido(await cuadro(i), [255, 255, 0]), { timeout: 15_000, message: n }).toBe(true)
    await page.mouse.up()
    await expect.poll(async () => parecido(await cuadro(i), [96, 96, 96]), { timeout: 15_000 }).toBe(true)
  }
  // Las dos palancas, a la derecha: el punto blanco de cada una se va a ese lado
  for (const [p, x] of [[izq, 168], [der, 368]] as const) {
    await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2)
    await page.mouse.down()
    await page.mouse.move(p.x + p.width, p.y + p.height / 2, { steps: 4 })
    await expect.poll(async () => parecido(await puntoVita(page, x, 306), [255, 255, 255]), { timeout: 15_000 }).toBe(true)
    await page.mouse.up()
  }
  // Un dedo en la imagen es un dedo en la pantalla de la consola
  const imagen = (await page.getByTestId('pantalla').boundingBox())!
  await page.mouse.move(imagen.x + imagen.width * 0.5, imagen.y + imagen.height * 0.7)
  await page.mouse.down()
  await expect.poll(async () => parecido(await puntoVita(page, 488, 389), [255, 0, 255]), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  await expect.poll(async () => parecido(await puntoVita(page, 488, 389), [255, 0, 255]), { timeout: 15_000 }).toBe(false)
  await expect.poll(async () => Math.max(0, ...(await deRegistro(page, 'Rendimiento')).map((r) => r.sonidoSeg ?? 0)), { timeout: 40_000 }).toBeGreaterThan(0)
  // El procesador va en código traducido
  const traducido = async () => (await deRegistro(page, 'Rendimiento')).pop()?.detalle?.traducidoPct
  expect(await traducido()).toBeGreaterThan(90)

  // Start guardó la partida una vez: el contador amarillo de abajo enseña un 1. Sigue tras reiniciar y tras cerrar la app
  const guardado = async () => [parecido(await puntoVita(page, 47, 492), [255, 255, 0]), parecido(await puntoVita(page, 42, 502), [255, 255, 0]), parecido(await puntoVita(page, 47, 502), [255, 255, 0])]
  const UNO = [true, false, true]
  await expect.poll(guardado, { timeout: 15_000 }).toEqual(UNO)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await expect(page.getByText('Estados guardados')).toHaveCount(0)
  // Sin estados, el botón para el chat manda la partida y lo dice (v0.219.0)
  await page.getByRole('button', { name: 'Enviar la partida de este juego' }).click()
  await expect(page.getByText(/^Partida lista \(/)).toBeVisible()
  // Sin traducir se nota al volver a abrir el juego, y reiniciar lo abre otra vez: sigue con el intérprete
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('switch', { name: 'Traducir el código de PS Vita' }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Reiniciar' }).click()
  // La confirmación ignora los toques del primer medio segundo (guía de usabilidad)
  await expect(page.getByText('¿Reiniciar el juego?')).toBeVisible()
  await page.waitForTimeout(600)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reiniciar' }).click()
  await expect(page.getByText('¿Reiniciar el juego?')).toBeHidden()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(guardado, { timeout: 30_000 }).toEqual(UNO)
  await expect.poll(traducido, { timeout: 40_000 }).toBe(0)
  await page.reload()
  await entrar(page, 'PS Vita')
  await page.getByRole('button', { name: /^Prueba Puchi, PS Vita/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(guardado, { timeout: 30_000 }).toEqual(UNO)
})

/** Panorámico (v0.180.0): en el menú del juego, Pantalla */
async function ponerPanoramico(page: Page, opcion: 'No' | 'El del juego' | 'Forzado') {
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Panorámico' }).getByRole('radio', { name: opcion }).click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
}
const proporcionImagen = (page: Page) => page.getByTestId('pantalla').evaluate((c) => { const r = c.getBoundingClientRect(); return r.width / r.height })

test('Panorámico: GameCube enseña más escena forzado, no se suma al del juego, y «El del juego» solo ensancha la imagen (v0.180.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(150_000)
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-gc-panoramico.iso'))
  await expect(page.getByText(/añadido/i)).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'GameCube')
  await page.getByRole('button', { name: /, GameCube/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  // Tres sitios de la fila de abajo, sobre 640 x 480: dentro del verde estrecho, del verde ancho y del cian
  const fila = () =>
    page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = 640
      t.height = 480
      const g = t.getContext('2d')!
      g.drawImage(c, 0, 0, 640, 480)
      return [530, 570, 620].map((x) => {
        const [r, v, a] = g.getImageData(x, 462, 1, 1).data
        return r < 60 && v > 200 ? (a > 200 ? 'cian' : a < 60 ? 'verde' : 'otro') : 'otro'
      })
    })
  const estrecha = ['otro', 'verde', 'verde']
  const ancha = ['verde', 'otro', 'cian']
  await expect.poll(fila, { timeout: 30_000 }).toEqual(estrecha)
  expect(await proporcionImagen(page)).toBeCloseTo(4 / 3, 1)
  // Forzado, con el juego en marcha
  await ponerPanoramico(page, 'Forzado')
  await expect.poll(() => proporcionImagen(page)).toBeCloseTo(16 / 9, 1)
  await expect.poll(fila, { timeout: 15_000 }).toEqual(ancha)
  // El juego pasa a dibujarlo él (Y): la imagen es la misma, no el doble de ancha
  await pulsar(page, 'Y', 400)
  await page.mouse.up()
  await page.waitForTimeout(1500)
  await expect.poll(fila, { timeout: 15_000 }).toEqual(ancha)
  // Y así, con «El del juego» también
  await ponerPanoramico(page, 'El del juego')
  await page.waitForTimeout(1000)
  await expect.poll(fila, { timeout: 15_000 }).toEqual(ancha)
  expect(await proporcionImagen(page)).toBeCloseTo(16 / 9, 1)
  // El juego vuelve a 4:3 y la app no enseña más escena por su cuenta
  await pulsar(page, 'Y', 400)
  await page.mouse.up()
  await expect.poll(fila, { timeout: 15_000 }).toEqual(estrecha)
  await ponerPanoramico(page, 'No')
  await expect.poll(() => proporcionImagen(page)).toBeCloseTo(4 / 3, 1)
  await expect.poll(fila, { timeout: 15_000 }).toEqual(estrecha)
})

test('Panorámico: Nintendo 64 y Dreamcast se reabren en el mismo punto con la imagen más ancha (v0.180.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_WEBGL_HILO)
  test.setTimeout(180_000)
  const medida = () => page.getByTestId('pantalla').evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`)
  for (const [ficheros, consola, estrecha, ancha] of [
    [['prueba-escena.z64'], 'Nintendo 64', '480x360', '642x360'],
    [['prueba-dc.chd'], 'Dreamcast', '640x480', /^85[34]x480$/],
  ] as const) {
    await page.goto('/')
    await selector(page).setInputFiles(ficheros.map(rom))
    await expect(page.getByText(/añadido/i)).toBeVisible({ timeout: 20_000 })
    await entrar(page, consola)
    await page.getByRole('button', { name: new RegExp(`, ${consola}`) }).first().click()
    await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
    await expect.poll(medida, { timeout: 20_000 }).toBe(estrecha)
    // «El del juego» no toca el núcleo: la misma imagen, ensanchada
    await ponerPanoramico(page, 'El del juego')
    await expect.poll(() => proporcionImagen(page)).toBeCloseTo(16 / 9, 1)
    expect(await medida()).toBe(estrecha)
    await ponerPanoramico(page, 'Forzado')
    await expect.poll(medida, { timeout: 60_000 }).toMatch(ancha)
    expect(await proporcionImagen(page)).toBeCloseTo(16 / 9, 1)
    await expect(page.getByText('El emulador ha fallado')).toHaveCount(0)
    // Y de vuelta
    await ponerPanoramico(page, 'No')
    await expect.poll(medida, { timeout: 60_000 }).toBe(estrecha)
  }
})

test('Panorámico: en PlayStation 2 solo está el del juego, y el forzado elegido en general no la deforma (v0.180.0)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', SIN_OPFS)
  test.setTimeout(120_000)
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  await page.getByRole('radiogroup', { name: 'Panorámico' }).getByRole('radio', { name: 'Forzado' }).click()
  await page.goto('/')
  await selector(page).setInputFiles(rom('prueba-ps2.iso'))
  await expect(page.getByText(/añadido/i)).toBeVisible({ timeout: 20_000 })
  await entrar(page, 'PlayStation 2')
  await page.getByRole('button', { name: /, PlayStation 2/ }).first().click()
  await expect(page.getByText('Cargando…')).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => proporcionImagen(page)).toBeCloseTo(4 / 3, 1)
  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /^Pantalla/ }).click()
  const opciones = page.getByRole('radiogroup', { name: 'Panorámico' }).getByRole('radio')
  await expect(opciones).toHaveText(['No', 'El del juego'])
  await expect(opciones.first()).toBeChecked()
  await opciones.last().click()
  await page.getByRole('button', { name: 'Volver al menú' }).click()
  await page.getByRole('button', { name: 'Seguir jugando' }).click()
  await expect.poll(() => proporcionImagen(page)).toBeCloseTo(16 / 9, 1)
})

test('a qué juego ahora, las notas de uno olvidado y las listas (v0.229.0)', async ({ page }, info) => {
  await page.goto('/')
  const otra = Buffer.from(readFileSync(rom('prueba.gba')))
  otra[otra.length - 1] ^= 0xff
  const tipo = 'application/octet-stream'
  await selector(page).setInputFiles([
    { name: 'Espada antigua.gba', mimeType: tipo, buffer: readFileSync(rom('prueba.gba')) },
    { name: 'Carreras.gba', mimeType: tipo, buffer: otra },
  ])
  await expect(page.getByText(/añadidos/i)).toBeVisible()
  // Uno a medias desde hace 40 días, con una nota y tres horas
  await page.evaluate(async () => {
    const H = 3_600_000
    const hace = Date.now() - 40 * 24 * H
    const bd = await new Promise<IDBDatabase>((r) => { const p = indexedDB.open('puchiemulator'); p.onsuccess = () => r(p.result) })
    const tx = bd.transaction(['juegos', 'notas', 'sesiones'], 'readwrite')
    const leer = tx.objectStore('juegos').getAll()
    leer.onsuccess = () => {
      const j = leer.result.find((x) => x.nombre === 'Espada antigua')
      tx.objectStore('juegos').put({ ...j, estado: 'jugando', ultimaVez: hace })
      tx.objectStore('notas').put({ id: j.id, texto: 'Falta la llave del templo.\nVolver al pueblo del norte', fecha: hace })
      tx.objectStore('sesiones').add({ juegoId: j.id, nombre: j.nombre, sistema: 'gba', inicio: hace - 2 * H, fin: hace, ms: 2 * H })
      tx.objectStore('sesiones').add({ juegoId: j.id, nombre: j.nombre, sistema: 'gba', inicio: hace - 30 * H, fin: hace - 29 * H, ms: H })
    }
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
  })
  await page.reload()
  await page.getByRole('button', { name: '¿A qué juego ahora?' }).click()
  const hoja = page.getByTestId('que-juego')
  const propuesta = hoja.getByTestId('propuesta')
  await expect(propuesta).toContainText('Espada antigua')
  await expect(propuesta).toContainText('Lo dejaste a medias hace 5 semanas')
  await expect(propuesta).toContainText('3 h jugado')
  await page.waitForTimeout(400)
  await page.screenshot({ path: info.outputPath('que-juego.png') })
  // Tocar la carátula abre la ficha, encima (v0.236.0), y al cerrarla sigue la misma propuesta
  await hoja.getByRole('button', { name: 'Otro' }).click()
  await expect(propuesta).toContainText('Carreras')
  await propuesta.locator('img, span').first().click()
  const ficha = page.getByRole('dialog', { name: 'Carreras' })
  await expect(ficha.getByText('Añadir a favoritos')).toBeVisible()
  await page.waitForTimeout(600)
  await page.screenshot({ path: info.outputPath('que-juego-ficha.png') })
  await ficha.getByText('Añadir a favoritos').click()
  await expect(ficha.getByText('Quitar de favoritos')).toBeVisible()
  await page.mouse.click(200, 30)
  await expect(ficha).toHaveCount(0)
  // Con lo que se ha cambiado en ella ya contado
  await expect(propuesta).toContainText('Carreras')
  await expect(propuesta).toContainText('De tus favoritos')
  await propuesta.click()
  await ficha.getByText('Quitar de favoritos').click()
  await expect(ficha.getByText('Añadir a favoritos')).toBeVisible()
  await page.waitForTimeout(600)
  await page.mouse.click(200, 30)
  await expect(ficha).toHaveCount(0)
  // También las de debajo; su fila sigue abriendo el juego
  await hoja.getByRole('button', { name: 'Ficha de Espada antigua' }).click()
  await expect(page.getByRole('dialog', { name: 'Espada antigua' })).toBeVisible()
  await page.waitForTimeout(600)
  await page.mouse.click(200, 30)
  await expect(page.getByRole('dialog', { name: 'Espada antigua' })).toHaveCount(0)
  await hoja.getByRole('button', { name: 'Otro' }).click()
  await expect(propuesta).toContainText('Espada antigua')
  await hoja.getByRole('button', { name: 'Otro' }).click()
  await expect(propuesta).toContainText('Carreras')
  await expect(propuesta).toContainText('sin empezar')
  // Con lo que dura cada uno, los largos no salen si solo hay un rato (v0.233.0)
  await expect(hoja).toContainText('De 2 juegos no se sabe cuánto duran')
  await page.evaluate(async () => {
    const bd = await new Promise<IDBDatabase>((r) => { const p = indexedDB.open('puchiemulator'); p.onsuccess = () => r(p.result) })
    const tx = bd.transaction(['juegos', 'critica'], 'readwrite')
    const leer = tx.objectStore('juegos').getAll()
    leer.onsuccess = () => leer.result.forEach((j) => tx.objectStore('critica').put({ id: j.id, historia: j.nombre === 'Carreras' ? 4 : 60, fecha: 1 }))
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
  })
  await page.keyboard.press('Escape')
  await page.reload()
  await page.getByRole('button', { name: '¿A qué juego ahora?' }).click()
  await expect(propuesta).toContainText('Espada antigua')
  await page.waitForTimeout(600)
  await hoja.getByRole('radio', { name: 'Un rato' }).click()
  await expect(propuesta).toContainText('Carreras')
  await expect(propuesta).toContainText('unas 4 h')
  await expect(hoja).not.toContainText('Espada antigua')
  await page.screenshot({ path: info.outputPath('que-juego-rato.png') })
  await hoja.getByRole('radio', { name: 'Una hora' }).click()
  await hoja.getByRole('button', { name: 'Otro' }).click()
  await hoja.getByRole('button', { name: 'Otro' }).click()

  // Al abrirlo, lo que se apuntó; y después, el juego
  await hoja.getByRole('button', { name: 'Jugar', exact: true }).click()
  const olvidado = page.getByTestId('olvidado')
  await expect(olvidado).toContainText('Hace 5 semanas que no juegas. Llevas 3 h')
  await expect(olvidado).toContainText('Falta la llave del templo')
  await expect(page.locator('.juego')).toHaveCount(0)
  await page.waitForTimeout(400)
  await page.screenshot({ path: info.outputPath('olvidado.png') })
  await olvidado.getByRole('button', { name: 'Jugar' }).click()
  await expect(page.locator('.juego')).toBeVisible()
  await expect(page.getByText('Cargando…')).toBeHidden()

  // Ya no está olvidado: se abre sin más
  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  const biblioteca = page.getByTestId('biblioteca')
  await biblioteca.getByRole('button', { name: 'Espada antigua, Game Boy Advance' }).click()
  await expect(page.locator('.juego')).toBeVisible()
  await expect(olvidado).toHaveCount(0)
  await page.goto('/')
  await entrar(page, 'Game Boy Advance')
  await expect(page.getByTestId('listas')).toHaveCount(0)

  // Una lista nueva desde las opciones del juego; filtra la biblioteca
  await page.getByRole('button', { name: 'Opciones de Carreras', exact: true }).click()
  await page.getByRole('button', { name: 'Añadir a una lista' }).click()
  await page.getByRole('textbox', { name: 'Nombre de la lista' }).fill('Para el verano')
  await page.getByRole('button', { name: 'Crear' }).click()
  await expect(page.getByTestId('listas-del-juego').getByRole('checkbox', { name: /Para el verano/ })).toHaveAttribute('aria-checked', 'true')
  await page.waitForTimeout(400)
  await page.screenshot({ path: info.outputPath('listas-juego.png') })
  await cerrarHoja(page)
  const chip = page.getByTestId('listas').getByRole('button', { name: /Para el verano/ })
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(biblioteca.getByRole('button', { name: /Game Boy Advance$/ })).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('lista-biblioteca.png') })

  // Se le añade el otro, se cambia de nombre y se borra con vuelta atrás
  await page.getByRole('button', { name: 'Cambiar la lista' }).click()
  await page.locator('.hoja-capa').getByRole('button', { name: 'Añadir juegos' }).click()
  await page.getByTestId('elegir-juegos').getByText('Espada antigua').click()
  await page.getByRole('button', { name: 'Añadir 1 juego' }).click()
  const cambiar = page.getByTestId('cambiar-lista')
  await expect(cambiar).toContainText('Espada antigua')
  await page.waitForTimeout(400)
  await page.screenshot({ path: info.outputPath('cambiar-lista.png') })
  await cambiar.getByRole('textbox').fill('Cortos')
  await cambiar.getByRole('button', { name: 'Cambiar', exact: true }).click()
  await expect(page.getByTestId('listas').getByRole('button', { name: /Cortos\s*2/ })).toBeVisible()
  await cambiar.getByRole('button', { name: 'Borrar la lista' }).click()
  // La hoja no hace caso a un toque justo al salir
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Borrar', exact: true }).click()
  await expect(page.getByTestId('listas')).toHaveCount(0)
  await expect(biblioteca.getByRole('button', { name: /Game Boy Advance$/ })).toHaveCount(2)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByTestId('listas').getByRole('button', { name: /Cortos\s*2/ })).toBeVisible()
})

test('el resumen del año como imagen (v0.229.0)', async ({ page }, info) => {
  await page.goto('/')
  await anadir(page, 'prueba.gba')
  await page.evaluate(async () => {
    const H = 3_600_000
    const enero = new Date(new Date().getFullYear(), 0, 1).getTime()
    const lienzo = document.createElement('canvas')
    lienzo.width = 300
    lienzo.height = 400
    const g = lienzo.getContext('2d')!
    g.fillStyle = '#0a84ff'
    g.fillRect(0, 0, 300, 400)
    const datos = await (await new Promise<Blob>((r) => lienzo.toBlob((b) => r(b!), 'image/png'))).arrayBuffer()
    const bd = await new Promise<IDBDatabase>((r) => { const p = indexedDB.open('puchiemulator'); p.onsuccess = () => r(p.result) })
    const tx = bd.transaction(['sesiones', 'diario', 'caratulas'], 'readwrite')
    for (let i = 1; i <= 8; i++) {
      const nombre = i === 2 ? 'La leyenda del caballero de la espada perdida' : `Juego ${i}`
      tx.objectStore('sesiones').add({ juegoId: `j${i}`, nombre, sistema: 'ps2', inicio: enero, fin: enero + H, ms: i * H })
      tx.objectStore('diario').put({ id: `j${i}`, nombre, sistema: 'ps2', estado: 'terminado', fecha: enero + 1000, ...(i < 5 ? { nota: 9 - i / 4 } : {}) })
      if (i % 2) tx.objectStore('caratulas').put({ id: `j${i}`, datos, origen: 'propia', fecha: 1 })
    }
    await new Promise((r) => (tx.oncomplete = r))
    bd.close()
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Estadísticas/ }).click()
  await page.getByRole('radio', { name: 'Resumen' }).click()
  await page.getByRole('radio', { name: 'Por año' }).click()
  await expect(page.getByTestId('terminados-resumen')).toBeVisible()
  // Sin hoja de compartir en el ordenador de pruebas, se descarga
  const bajada = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Compartir como imagen' }).click()
  const fichero = await bajada
  // El WebKit de Linux cambia el espacio por un guion bajo
  expect(fichero.suggestedFilename().replace(/_/g, ' ')).toBe(`Mis juegos, ${new Date().getFullYear()}.png`)
  await fichero.saveAs(info.outputPath('resumen.png'))
  const png = readFileSync(info.outputPath('resumen.png'))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920])
})
