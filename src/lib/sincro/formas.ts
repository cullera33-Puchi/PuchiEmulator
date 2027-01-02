/**
 * La partida de cada consola como la guardan los emuladores de ordenador (v0.164.0), para pasarla entre el iPhone y
 * Windows. En el paquete, cada juego lleva sus ficheros:
 *
 * - PlayStation 2, PSP, 3DS y PS Vita: las carpetas de la tarjeta (en PlayStation 2, las de la primera ranura).
 * - GameCube: un .gci por partida.
 * - Saturn: la memoria interna de 32 KB (el núcleo de la app la lleva con un byte de relleno delante de cada uno).
 * - Mega CD: la memoria interna y el cartucho de memoria, cada uno en su fichero.
 * - Neo Geo: la memoria de la placa y la tarjeta.
 * - El resto: la memoria del cartucho o la tarjeta, tal cual, y el reloj si lo tiene.
 *
 * Lo mismo hace el programa de Windows (`windows/`): un cambio aquí va también allí. Cada mitad
 * prueba con un paquete hecho por la otra (`windows/testdata`).
 */
import { desempaquetarTarjeta, empaquetarTarjeta, esTarjetaCarpeta, type EntradaTarjeta } from '../../emulador/tarjetaCarpeta'
import { Sha1 } from '../sha1'
import type { Sistema } from '../sistemas'
import { codigoGci, esGci, gciSinTarjeta, partidasDeTarjeta, tarjetaConPartidas } from './tarjetaGc'

export interface FicheroPartida {
  ruta: string
  datos: Uint8Array
}

const PARTIDA = 'partida.bin'
const RELOJ = 'reloj.bin'
const TAM_INTERNA_MCD = 0x2000
const TAM_NVRAM_NEO = 0x10000
const TAM_SATURN = 0x10000

/** Lo de la configuración de la consola (3DS) es de cada aparato: no se pasa */
const esDelAparato = (sistema: Sistema, ruta: string) => sistema === 'n3ds' && ruta.startsWith('consola/')
const EN_ARBOL: Sistema[] = ['ps2', 'psp', 'n3ds', 'vita']
const RANURA_1 = 'mc0/'

const conDatos = (e: EntradaTarjeta): e is EntradaTarjeta & { datos: Uint8Array } => !!e.datos

/** Los ficheros de la partida, o null si está vacía o no se entiende. `serie`, el código del juego */
export function aFicheros(sistema: Sistema, partida: { datos: ArrayBuffer | Uint8Array; rtc?: ArrayBuffer | Uint8Array }, serie?: string): FicheroPartida[] | null {
  const b = new Uint8Array(partida.datos)
  let salida: FicheroPartida[] = []
  if (EN_ARBOL.includes(sistema)) {
    salida = desempaquetarTarjeta(b)
      .filter(conDatos)
      .filter((e) => !esDelAparato(sistema, e.ruta))
      .flatMap((e) => (sistema !== 'ps2' ? [{ ruta: e.ruta, datos: e.datos }] : e.ruta.startsWith(RANURA_1) ? [{ ruta: e.ruta.slice(RANURA_1.length), datos: e.datos }] : []))
  } else if (sistema === 'gc') {
    // Una tarjeta traída de Dolphin puede llevar partidas de más juegos: solo viajan las suyas
    const todas = partidasDeTarjeta(b) ?? []
    const suyas = serie ? todas.filter((g) => codigoGci(g.datos) === serie.slice(0, 4)) : []
    salida = (serie ? suyas : todas).map((g) => ({ ruta: g.nombre, datos: g.datos }))
  } else if (sistema === 'saturn') {
    if (b.length === TAM_SATURN) salida = [{ ruta: PARTIDA, datos: b.filter((_, i) => i & 1) }]
  } else if (sistema === 'mcd') {
    if (b.length >= TAM_INTERNA_MCD) salida = [{ ruta: 'interna.brm', datos: b.slice(0, TAM_INTERNA_MCD) }, ...(b.length > TAM_INTERNA_MCD ? [{ ruta: 'cartucho.brm', datos: b.slice(TAM_INTERNA_MCD) }] : [])]
  } else if (sistema === 'neogeo') {
    if (b.length > TAM_NVRAM_NEO) salida = [{ ruta: 'placa.bin', datos: b.slice(0, TAM_NVRAM_NEO) }, { ruta: 'tarjeta.bin', datos: b.slice(TAM_NVRAM_NEO) }]
  } else if (b.length) {
    salida = [{ ruta: PARTIDA, datos: b.slice() }, ...(partida.rtc?.byteLength ? [{ ruta: RELOJ, datos: new Uint8Array(partida.rtc).slice() }] : [])]
  }
  return salida.length ? salida.sort((x, y) => (x.ruta < y.ruta ? -1 : x.ruta > y.ruta ? 1 : 0)) : null
}

/** Una tarjeta de carpetas entera y sin ninguna partida: el juego la ha vaciado desde su menú (v0.233.0) */
const arbolVacio = (sistema: Sistema, b: Uint8Array): boolean => {
  if (!EN_ARBOL.includes(sistema) || !esTarjetaCarpeta(b)) return false
  const e = desempaquetarTarjeta(b)
  // Si al leerla se ha quedado algo sin entender, no se da por vacía
  return empaquetarTarjeta(e, true)?.length === b.length && !aFicheros(sistema, { datos: b })
}

/** Una tarjeta que se entiende y en la que el juego aún no tiene nada suyo */
export const sinPartidaPropia = (sistema: Sistema, partida: { datos: ArrayBuffer | Uint8Array }, serie?: string): boolean =>
  arbolVacio(sistema, new Uint8Array(partida.datos)) || sistema === 'gc' && !!serie && !!partidasDeTarjeta(new Uint8Array(partida.datos)) && !aFicheros(sistema, partida, serie)

/**
 * La partida de la app con los ficheros que llegan. `actual` es la que hay: de ella se conserva lo que no viaja (la segunda
 * ranura de PlayStation 2, la consola de la 3DS, la cabecera de la tarjeta de GameCube y las partidas de otros juegos)
 */
export function deFicheros(sistema: Sistema, ficheros: FicheroPartida[], actual?: { datos: ArrayBuffer | Uint8Array; rtc?: ArrayBuffer | Uint8Array }): { datos: ArrayBuffer; rtc?: ArrayBuffer } {
  const de = (ruta: string) => ficheros.find((f) => f.ruta === ruta)?.datos
  const suelto = (b: Uint8Array) => b.slice().buffer as ArrayBuffer
  const falta = () => new Error('A la partida le falta un fichero.')
  if (EN_ARBOL.includes(sistema)) {
    const guardadas = actual ? desempaquetarTarjeta(new Uint8Array(actual.datos)) : []
    const propias = guardadas.filter((e) => (sistema === 'ps2' ? !e.ruta.startsWith(RANURA_1) && e.ruta !== 'mc0' : esDelAparato(sistema, e.ruta) || (sistema === 'n3ds' && e.ruta === 'consola')))
    const entradas: EntradaTarjeta[] = []
    const carpetas = new Set<string>()
    for (const f of ficheros) {
      const ruta = sistema === 'ps2' ? RANURA_1 + f.ruta : f.ruta
      const partes = ruta.split('/')
      for (let i = 1; i < partes.length; i++) {
        const c = partes.slice(0, i).join('/')
        if (!carpetas.has(c)) entradas.push({ ruta: c })
        carpetas.add(c)
      }
      entradas.push({ ruta, datos: f.datos })
    }
    const bloque = empaquetarTarjeta([...entradas, ...propias])
    if (!bloque) throw falta()
    return { datos: suelto(bloque) }
  }
  if (sistema === 'gc') {
    const nuevas = ficheros.map((f) => f.datos)
    if (!nuevas.length || !nuevas.every(esGci)) throw new Error('Una partida de GameCube no se entiende.')
    const suyos = new Set(nuevas.map(codigoGci))
    const previa = actual ? new Uint8Array(actual.datos) : undefined
    const otras = (previa && partidasDeTarjeta(previa)) || []
    return { datos: suelto(tarjetaConPartidas([...nuevas, ...otras.map((g) => g.datos).filter((g) => !suyos.has(codigoGci(g)))], previa)) }
  }
  if (sistema === 'saturn') {
    const p = de(PARTIDA)
    if (!p || p.length !== TAM_SATURN / 2) throw falta()
    const b = new Uint8Array(TAM_SATURN).fill(0xff)
    p.forEach((x, i) => (b[i * 2 + 1] = x))
    return { datos: suelto(b) }
  }
  if (sistema === 'mcd' || sistema === 'neogeo') {
    const [a, b] = sistema === 'mcd' ? ['interna.brm', 'cartucho.brm'] : ['placa.bin', 'tarjeta.bin']
    const [tamA, tamB] = sistema === 'mcd' ? [TAM_INTERNA_MCD, 0x10000] : [TAM_NVRAM_NEO, 0x20000]
    const antes = actual ? new Uint8Array(actual.datos) : new Uint8Array(tamA + tamB)
    const pa = de(a) ?? antes.subarray(0, tamA)
    const pb = de(b) ?? antes.subarray(tamA)
    if ((!de(a) && !de(b)) || pa.length !== tamA || pb.length > tamB) throw falta()
    const t = new Uint8Array(tamA + pb.length)
    t.set(pa)
    t.set(pb, tamA)
    return { datos: suelto(t) }
  }
  const p = de(PARTIDA)
  if (!p?.length) throw falta()
  const reloj = de(RELOJ) ?? actual?.rtc
  return { datos: suelto(p), ...(reloj ? { rtc: suelto(new Uint8Array(reloj)) } : {}) }
}

/**
 * La huella de una partida: 16 cifras del SHA-1 de sus ficheros en orden. El reloj del cartucho no cuenta, porque cambia
 * solo, ni lo que cambia al pasar una partida de GameCube de una tarjeta a otra
 */
export function huella(sistema: Sistema, ficheros: FicheroPartida[]): string {
  const h = new Sha1()
  const texto = new TextEncoder()
  for (const f of [...ficheros].sort((x, y) => (x.ruta < y.ruta ? -1 : x.ruta > y.ruta ? 1 : 0))) {
    if (f.ruta === RELOJ) continue
    const datos = sistema === 'gc' && esGci(f.datos) ? gciSinTarjeta(f.datos) : f.datos
    h.actualizar(texto.encode(`${f.ruta}\0${datos.length}\0`))
    h.actualizar(datos)
  }
  return h.resumen().slice(0, 16)
}
