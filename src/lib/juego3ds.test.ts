import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { CODIGO, cartucho3ds, paquete3ds, programa3ds } from '../../tests/n3ds'
import { abrirJuego3ds, estadoDe, idiomasDe, sacarDatos3ds, sacarTextos3ds } from './juego3ds'
import { leerPeticion, sacarPeticion } from './juegoVita'

const fichero = (nombre: string, b: Uint8Array) => new File([b as BlobPart], nombre)
const letras = (t: string) => new TextEncoder().encode(t)
const abrir = async (zips: File[]) => Object.assign({}, ...(await Promise.all(zips.map(async (z) => unzipSync(new Uint8Array(await z.arrayBuffer())))))) as Record<string, Uint8Array>

const FICHEROS = {
  'message/EU_Spanish/menu.msbt': letras('MsgStdBn hola'),
  'message/EU_English/menu.msbt': letras('MsgStdBn hello'),
  'datos/raro.bin': letras('MsgStdBn escondido en otro sitio'),
  'datos/mapa.bin': new Uint8Array(70_000).fill(9),
  'sonido/musica.bcstm': new Uint8Array(200).fill(3),
  'vacio.dat': new Uint8Array(0),
}

/** Revuelve un trozo, como si estuviera cifrado */
const revolver = (b: Uint8Array, desde: number, hasta = b.length) => b.slice().map((x, i) => (i >= desde && i < hasta ? (x ^ (i * 73 + 41)) & 0xff : x))

describe('un juego de Nintendo 3DS por dentro (v0.186.0)', () => {
  it('descifrado: el estado, los ficheros, los textos por el nombre y por dentro, y los idiomas', async () => {
    const j = await abrirJuego3ds(fichero('juego.3ds', cartucho3ds(programa3ds({ ficheros: FICHEROS }), programa3ds({ ficheros: { 'Manual/es/text.bcma': letras('x') }, titulo: '' }))))
    expect(j).toMatchObject({ titulo: 'Juego de prueba', serie: 'CTR-P-PUCH', id: '0004000000f00d00', clase: 'juego', motivo: '', comprimido: false })
    expect(j.partes).toEqual([{ nombre: 'Juego', programa: 'descifrado', datos: 'descifrado' }, { nombre: 'Manual', programa: 'descifrado', datos: 'descifrado' }])
    expect(estadoDe(j)).toBe('descifrado')
    expect(j.ficheros.map((f) => f.ruta)).toEqual(expect.arrayContaining(['exefs/code.bin', 'exefs/icon.bin', 'exheader.bin', ...Object.keys(FICHEROS).map((r) => `romfs/${r}`), 'manual/romfs/Manual/es/text.bcma']))
    expect(j.textos.map((f) => f.ruta)).toEqual(['romfs/datos/raro.bin', 'romfs/message/EU_English/menu.msbt', 'romfs/message/EU_Spanish/menu.msbt'])
    expect(j.idiomas).toEqual(['español', 'inglés'])
    // Cada fichero, con lo suyo
    const textos = await abrir(await sacarTextos3ds(j, 'x'))
    expect(new TextDecoder().decode(textos['romfs/message/EU_Spanish/menu.msbt'])).toBe('MsgStdBn hola')
    expect(Object.keys(textos).sort()).toEqual(['ficheros.txt', ...j.textos.map((f) => f.ruta)])
    expect(new TextDecoder().decode(textos['ficheros.txt'])).toContain('70000\t09090909090909090909090909090909\tromfs/datos/mapa.bin')
    const datos = await abrir(await sacarDatos3ds(j, 'x'))
    expect(datos['exefs/code.bin']).toEqual(CODIGO)
    // Ni lo grande, ni el sonido, ni el manual
    expect(Object.keys(datos).filter((r) => /mapa|musica|manual/.test(r))).toEqual([])
    const pedido = await abrir(await sacarPeticion(leerPeticion('trozo 0x10 100 romfs/datos/mapa.bin', j), 'x'))
    expect(pedido['romfs/datos/mapa.bin@0x10']).toEqual(new Uint8Array(100).fill(9))
  })

  it('cifrado entero, solo el código o solo los datos: lo dice y no saca lo que no puede leer', async () => {
    const claro = programa3ds({ ficheros: FICHEROS, marcado: false })
    // Sin la marca, pero todo legible: descifrado (el resumen del código cuadra)
    expect(estadoDe(await abrirJuego3ds(fichero('a.cxi', claro)))).toBe('descifrado')
    const v = new DataView(claro.buffer)
    const [exefs, romfs] = [v.getUint32(0x1a0, true) * 0x200, v.getUint32(0x1b0, true) * 0x200]
    const todo = await abrirJuego3ds(fichero('a.3ds', cartucho3ds(revolver(claro, 0x200))))
    expect(estadoDe(todo)).toBe('cifrado')
    expect(todo.ficheros).toEqual([])
    expect(todo.motivo).toContain('cifrado')
    // Los juegos nuevos: el nombre se lee, el código no
    const codigo = await abrirJuego3ds(fichero('a.cxi', revolver(claro, exefs + 0x200, exefs + 0x200 + CODIGO.length)))
    expect(codigo.partes[0]).toMatchObject({ programa: 'cifrado', datos: 'descifrado' })
    expect(estadoDe(codigo)).toBe('a medias')
    expect(codigo.motivo).toContain('a medias')
    expect(codigo.ficheros.map((f) => f.ruta)).not.toContain('exefs/code.bin')
    expect(codigo.textos).toHaveLength(3)
    const datos = await abrirJuego3ds(fichero('a.cxi', revolver(claro, romfs)))
    expect(datos.partes[0]).toMatchObject({ programa: 'descifrado', datos: 'cifrado' })
    expect(datos.textos).toEqual([])
    // Un programa retocado (una traducción) no cuadra con su resumen, pero lleva la marca: vale
    const retocado = programa3ds({ ficheros: FICHEROS })
    retocado[exefs + 0x200] ^= 1
    expect(estadoDe(await abrirJuego3ds(fichero('a.cxi', retocado)))).toBe('descifrado')
  })

  it('una actualización y un contenido adicional se leen aunque no se puedan jugar; un paquete cifrado, no', async () => {
    const act = await abrirJuego3ds(fichero('u.cia', paquete3ds(0x0004000e00f00d00n, [[0, programa3ds({ ficheros: FICHEROS, id: 0x0004000e00f00d00n })]])))
    expect(act).toMatchObject({ clase: 'actualización', id: '0004000e00f00d00', motivo: expect.stringContaining('actualización') })
    expect(act.textos).toHaveLength(3)
    const extra = await abrirJuego3ds(fichero('d.cia', paquete3ds(0x0004008c00f00d00n, [[0, programa3ds({ ficheros: { 'a.msbt': letras('MsgStdBn') } })], [5, programa3ds({ ficheros: { 'b.msbt': letras('MsgStdBn') } })]])))
    expect(extra.clase).toBe('contenido adicional')
    expect(extra.textos.map((f) => f.ruta)).toEqual(['contenido-0/romfs/a.msbt', 'contenido-5/romfs/b.msbt'])
    const cifrado = await abrirJuego3ds(fichero('c.cia', paquete3ds(0x0004000000f00d00n, [[0, revolver(programa3ds(), 0)]], true)))
    expect(cifrado).toMatchObject({ clase: 'juego', motivo: expect.stringContaining('cifrado') })
    expect(estadoDe(cifrado)).toBe('cifrado')
  })

  it('lo que no es un juego, un .zip, una copia cortada y las de la app', async () => {
    await expect(abrirJuego3ds(fichero('a.3ds', new Uint8Array(5000)))).rejects.toThrow('no es un juego de Nintendo 3DS')
    await expect(abrirJuego3ds(fichero('a.zip', letras('PK\x03\x04 y más')))).rejects.toThrow('Descomprímelo')
    const entero = cartucho3ds(programa3ds({ ficheros: FICHEROS }))
    await expect(abrirJuego3ds(fichero('a.3ds', entero.subarray(0, entero.length - 60_000)))).rejects.toThrow('incompleto')
    expect(await abrirJuego3ds(fichero('a.zcci', new Uint8Array([...letras('Z3DSNCSD'), ...new Uint8Array(600)])))).toMatchObject({ comprimido: true, motivo: '', partes: [] })
    for (const n of ['prueba-3ds.3ds', 'prueba-3ds.cia', 'prueba-3ds.cxi']) {
      const j = await abrirJuego3ds(fichero(n, new Uint8Array(readFileSync(new URL(`../../tests/fixtures/${n}`, import.meta.url)))))
      expect(estadoDe(j)).toBe('descifrado')
      expect(j.motivo).toBe('')
    }
  })

  it('los idiomas: los nombres largos valen solos; los códigos de dos letras, si hay varios', () => {
    expect(idiomasDe(['UI/EU_French/a.arc', 'UI/JP_Japanese/a.arc'])).toEqual(['francés', 'japonés'])
    expect(idiomasDe(['msg/es/a.bin', 'msg/en/a.bin', 'msg/de/a.bin'])).toEqual(['español', 'inglés', 'alemán'])
    expect(idiomasDe(['mapas/es.bin', 'datos/a.bin'])).toEqual([])
    expect(idiomasDe(['text_EUSp.bin', 'text_EUEn.bin'])).toEqual(['español', 'inglés'])
  })
})
