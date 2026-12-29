import { unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { abrirJuegoVita, CIERRE_PARTE, esJuegoVita, estadoDePrograma, indicesCpk, juegoListo, leerPeticion, motivoNoListo, programasCifrados, sacarDatosVita, sacarPeticion, TROZO, unirRangos } from './juegoVita'

const letras = (t: string) => new TextEncoder().encode(t)

/** Un ejecutable inventado: la cabecera de Vita con un trozo cifrado (1) o no (2) */
function programa(cifrado: boolean, largo = 5000): Uint8Array {
  const b = new Uint8Array(largo)
  b.set(letras('SCE\0'))
  const v = new DataView(b.buffer)
  v.setUint32(0x58, 0x200, true)
  v.setUint32(0x200 + 24, cifrado ? 1 : 2, true)
  for (let i = 0x300; i < largo; i++) b[i] = (i * 7) & 255
  return b
}

/** Un param.sfo mínimo */
function sfo(datos: Record<string, string>): Uint8Array {
  const claves = Object.keys(datos)
  const nombres = letras(claves.map((c) => c + '\0').join(''))
  const textos = claves.map((c) => letras(datos[c] + '\0'))
  const deClaves = 20 + claves.length * 16
  const deDatos = deClaves + nombres.length
  const b = new Uint8Array(deDatos + textos.reduce((n, t) => n + t.length, 0))
  const v = new DataView(b.buffer)
  b.set(letras('\0PSF'))
  v.setUint32(8, deClaves, true)
  v.setUint32(12, deDatos, true)
  v.setUint32(16, claves.length, true)
  b.set(nombres, deClaves)
  let [n, d] = [0, 0]
  claves.forEach((c, i) => {
    v.setUint16(20 + i * 16, n, true)
    v.setUint16(22 + i * 16, 0x204, true)
    v.setUint32(24 + i * 16, textos[i].length, true)
    v.setUint32(28 + i * 16, textos[i].length, true)
    v.setUint32(32 + i * 16, d, true)
    b.set(textos[i], deDatos + d)
    n += c.length + 1
    d += textos[i].length
  })
  return b
}

/** Un .cpk inventado con su tabla: el índice en 0x800, de 0x300 bytes, y otro lejos */
function cpk(largo: number): Uint8Array {
  const b = new Uint8Array(largo)
  for (let i = 0; i < largo; i++) b[i] = (i ^ (i >> 8) ^ (i >> 16)) & 255
  b.fill(0, 0, 0x800)
  b.set(letras('CPK '))
  const t = b.subarray(16)
  const v = new DataView(b.buffer, 16)
  const nombres = ['<NULL>', 'TocOffset', 'TocSize', 'EtocOffset', 'EtocSize']
  t.set(letras('@UTF'))
  const columnas = 32 + 3 * 5 + (5 + 8)
  v.setUint16(10, columnas - 8)
  const deNombres = columnas + 8 + 8 + 8
  v.setUint32(12, deNombres - 8)
  v.setUint16(24, 4)
  v.setUint32(28, 1)
  t.set(letras(nombres.map((n) => n + '\0').join('')), deNombres)
  const donde = (n: string) => nombres.slice(0, nombres.indexOf(n)).reduce((s, x) => s + x.length + 1, 0)
  let i = 32
  // Tres con su valor en la fila y una (EtocSize) con el valor en la propia columna
  for (const n of ['TocOffset', 'TocSize', 'EtocOffset']) {
    v.setUint8(i, 0x56)
    v.setUint32(i + 1, donde(n))
    i += 5
  }
  v.setUint8(i, 0x36)
  v.setUint32(i + 1, donde('EtocSize'))
  v.setUint32(i + 9, 0x100)
  v.setUint32(columnas + 4, 0x800)
  v.setUint32(columnas + 12, 0x300)
  v.setUint32(columnas + 20, largo - 0x100)
  return b
}

const FICHA = { APP_VER: '01.00', CATEGORY: 'gdb', TITLE: 'Juego de prueba', TITLE_ID: 'PUCH00001' }
const fichero = (datos: Uint8Array, nombre: string, ruta?: string) => {
  const f = new File([datos as BlobPart], nombre)
  if (ruta) Object.defineProperty(f, 'webkitRelativePath', { value: ruta })
  return f
}
const contenido = async (f: File) => unzipSync(new Uint8Array(await f.arrayBuffer()))

describe('juego de PS Vita del usuario', () => {
  it('dice si un programa está cifrado', () => {
    expect(estadoDePrograma(programa(true))).toBe('cifrado')
    expect(estadoDePrograma(programa(false))).toBe('descifrado')
    expect(estadoDePrograma(letras('\x7fELF....'))).toBe('descifrado')
    expect(estadoDePrograma(new Uint8Array(200))).toBe('otro')
  })

  it('encuentra los índices de un .cpk', () => {
    expect(indicesCpk(cpk(0x20000))).toEqual([
      { desde: 0x800, largo: 0x310 },
      { desde: 0x1ff00, largo: 0x110 },
    ])
    expect(indicesCpk(new Uint8Array(4096))).toEqual([])
  })

  it('junta los trozos que se pisan', () => {
    expect(unirRangos([{ desde: 100, largo: 50 }, { desde: 0, largo: 10 }, { desde: 120, largo: 100 }, { desde: 220, largo: 5 }])).toEqual([
      { desde: 0, largo: 10 },
      { desde: 100, largo: 125 },
    ])
  })

  for (const nivel of [0, 6] as const)
    it(`abre un .zip ${nivel ? 'comprimido' : 'sin comprimir'} y saca los programas, la lista y los índices`, async () => {
      const datos = cpk(300_000)
      const zip = zipSync({ 'app/PUCH00001/eboot.bin': programa(false), 'app/PUCH00001/sce_module/libc.suprx': programa(false, 900), 'app/PUCH00001/sce_sys/param.sfo': sfo(FICHA), 'app/PUCH00001/data.cpk': datos, 'app/PUCH00001/movie/a.usm': new Uint8Array(200_000) }, { level: nivel })
      const j = await abrirJuegoVita([fichero(zip, 'juego.zip')])
      expect([j.titulo, j.serie, j.version]).toEqual(['Juego de prueba', 'PUCH00001', '01.00'])
      expect(j.ficheros.map((f) => f.ruta)).toEqual(['data.cpk', 'eboot.bin', 'movie/a.usm', 'sce_module/libc.suprx', 'sce_sys/param.sfo'])
      expect(juegoListo(j)).toBe(true)
      let ultimo = [0, 1]
      const partes = await sacarDatosVita(j, 'datos', (h, t) => (ultimo = [h, t]))
      expect(partes.map((f) => f.name)).toEqual(['datos.zip'])
      expect(ultimo[0]).toBeGreaterThan(0)
      const c = await contenido(partes[0])
      expect(Object.keys(c).sort()).toEqual(['data.cpk@0x0', 'data.cpk@0x493e0'.replace('493e0', (300_000 - 0x100).toString(16)), 'eboot.bin', 'ficheros.txt', 'sce_module/libc.suprx', 'sce_sys/param.sfo'].sort())
      expect(c['eboot.bin']).toEqual(programa(false))
      expect(c['data.cpk@0x0']).toEqual(datos.subarray(0, 65536))
      expect(new TextDecoder().decode(c['ficheros.txt'])).toContain('300000\t43504b20')

      const pedidos = leerPeticion('# prueba\ntrozo 0x10000 100 data.cpk\n\ntrozo 200000 50 data.cpk\nfichero eboot.bin', j)
      const p = await contenido((await sacarPeticion(pedidos, 'pedido'))[0])
      expect(p['data.cpk@0x10000']).toEqual(datos.subarray(65536, 65636))
      expect(p['data.cpk@0x30d40']).toEqual(datos.subarray(200_000, 200_050))
      expect(p['eboot.bin']).toEqual(programa(false))
    })

  it('con el programa cifrado lo dice, y vale el descifrado de otra carpeta', async () => {
    const base = [fichero(programa(true), 'eboot.bin', 'PUCH00001/eboot.bin'), fichero(sfo(FICHA), 'param.sfo', 'PUCH00001/sce_sys/param.sfo'), fichero(cpk(70_000), 'data.cpk', 'PUCH00001/data.cpk')]
    const j = await abrirJuegoVita(base)
    expect(juegoListo(j)).toBe(false)
    expect(programasCifrados(j).map((p) => p.ruta)).toEqual(['eboot.bin'])
    const j2 = await abrirJuegoVita([...base, fichero(programa(false), 'eboot.bin', 'decrypted_selfs/PUCH00001/eboot.bin')])
    expect(juegoListo(j2)).toBe(true)
  })

  it('una copia con los datos cifrados no se da por buena', async () => {
    const ruido = new Uint8Array(4096).map((_, i) => (i * 37 + 11) & 255)
    const j = await abrirJuegoVita([fichero(zipSync({ 'eboot.bin': ruido, 'data.cpk': ruido, 'sce_sys/param.sfo': sfo(FICHA) }), 'a.vpk')])
    expect(j.datosLegibles).toBe(false)
    expect(juegoListo(j)).toBe(false)
  })

  it('reconoce un juego por lo que lleva dentro, y dice por qué no se puede jugar (v0.94.0)', async () => {
    const zip = (d: Record<string, Uint8Array>, nombre = 'juego.zip') => fichero(zipSync(d), nombre)
    const bueno = { 'PUCH00001/eboot.bin': programa(false), 'PUCH00001/sce_sys/param.sfo': sfo(FICHA) }
    expect(await esJuegoVita(zip(bueno))).toBe(true)
    expect(await esJuegoVita(zip(bueno, 'juego.VPK'))).toBe(true)
    expect(await esJuegoVita(zip(bueno, 'juego.bin'))).toBe(false)
    // Un parche o un extra no llevan el programa al lado de su ficha
    expect(await esJuegoVita(zip({ 'otro/eboot.bin': programa(false), 'PUCH00001/sce_sys/param.sfo': sfo(FICHA) }))).toBe(false)
    expect(await esJuegoVita(zip({ 'mslug.rom': letras('nada') }))).toBe(false)
    expect(await esJuegoVita(fichero(letras('esto no es un zip'), 'juego.zip'))).toBe(false)
    expect(motivoNoListo(await abrirJuegoVita([zip(bueno)]))).toBe('')
    // El aviso legal va cifrado también en una copia buena
    expect(motivoNoListo(await abrirJuegoVita([zip({ ...bueno, 'PUCH00001/sce_sys/about/right.suprx': programa(true) })]))).toBe('')
    expect(motivoNoListo(await abrirJuegoVita([zip({ ...bueno, 'PUCH00001/eboot.bin': programa(true) })]))).toContain('el programa del juego está cifrado')
  })

  it('la carpeta de un juego conserva sus rutas al pasar a otro hilo (v0.94.0)', async () => {
    const sueltos = [fichero(programa(false), 'eboot.bin'), fichero(sfo(FICHA), 'param.sfo')]
    await expect(abrirJuegoVita(sueltos)).rejects.toThrow('param.sfo')
    const j = await abrirJuegoVita(sueltos, ['PUCH00001/eboot.bin', 'PUCH00001/sce_sys/param.sfo'])
    expect(j.ficheros.map((f) => f.ruta)).toEqual(['eboot.bin', 'sce_sys/param.sfo'])
  })

  it('los errores dicen qué falta', async () => {
    await expect(abrirJuegoVita([fichero(letras('\x7fPKG12345678901234567890'), 'a.pkg')])).rejects.toThrow(/tienda/)
    await expect(abrirJuegoVita([fichero(zipSync({ 'leeme.txt': letras('hola') }), 'a.zip')])).rejects.toThrow(/param\.sfo/)
    await expect(abrirJuegoVita([fichero(zipSync({ 'sce_sys/param.sfo': sfo(FICHA) }), 'a.zip')])).rejects.toThrow(/eboot\.bin/)
    const j = await abrirJuegoVita([fichero(zipSync({ 'eboot.bin': programa(false), 'sce_sys/param.sfo': sfo(FICHA) }), 'a.zip')])
    expect(() => leerPeticion('dame todo', j)).toThrow(/línea 1/)
    expect(() => leerPeticion('fichero nada.bin', j)).toThrow(/nada\.bin/)
    expect(() => leerPeticion('  ', j)).toThrow(/vacía/)
  })

  it('reparte lo grande en partes que admite el chat y se vuelve a juntar igual', async () => {
    // Ruido que no se comprime
    const grande = new Uint8Array(CIERRE_PARTE + 2 * TROZO)
    let s = 1
    for (let i = 0; i < grande.length; i++) grande[i] = (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 16
    const j = await abrirJuegoVita([fichero(zipSync({ 'eboot.bin': programa(false), 'data.cpk': grande, 'sce_sys/param.sfo': sfo(FICHA) }, { level: 0 }), 'a.zip')])
    const partes = await sacarPeticion(leerPeticion('fichero data.cpk', j), 'pedido')
    expect(partes.map((f) => f.name)).toEqual(['pedido-parte-1-de-2.zip', 'pedido-parte-2-de-2.zip'])
    expect(Math.max(...partes.map((f) => f.size))).toBeLessThan(24_000_000)
    const junto = new Uint8Array(grande.length)
    for (const p of partes) for (const [n, d] of Object.entries(await contenido(p))) junto.set(d, Number(n.split('@')[1]))
    expect(Buffer.compare(junto, grande)).toBe(0)
  })
})
