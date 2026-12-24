/**
 * Un juego de PS Vita guardado en el iPhone (v0.94.0): todos sus ficheros, uno detrás de otro y sin comprimir, en un
 * solo fichero de OPFS, con su índice al final. Así vale todo lo que ya hay para los discos (borrar, ocupación) y el
 * núcleo lee cada fichero como un trozo del grande, sin copiarlo ni cargarlo en la memoria.
 */

import { Sha1 } from './sha1'

/** El fichero del juego dentro de la carpeta de su «disco» */
export const PAQUETE_VITA = 'juego.vita'
const MAGIA = 'PUCHVITA'
const TAM_FINAL = 16

/**
 * El identificador del juego: sale del código que dice, y no de los datos, para que la partida valga aunque la copia
 * sea otra. Se sabe antes de copiar nada
 */
export function idDeVita(juego: { serie: string; titulo: string }): string {
  const id = new Sha1()
  id.actualizar(new TextEncoder().encode(`ps vita ${juego.serie || juego.titulo}`))
  return id.resumen()
}

export interface EntradaPaquete {
  ruta: string
  desde: number
  tam: number
}

/** Lo que va detrás de los datos: el índice en JSON, su tamaño y la marca */
export function finalDePaquete(entradas: readonly EntradaPaquete[]): Uint8Array {
  const indice = new TextEncoder().encode(JSON.stringify(entradas.map((e) => [e.ruta, e.desde, e.tam])))
  const salida = new Uint8Array(indice.length + TAM_FINAL)
  salida.set(indice)
  const v = new DataView(salida.buffer, indice.length)
  v.setUint32(0, indice.length, true)
  v.setUint32(4, 1, true)
  salida.set(new TextEncoder().encode(MAGIA), indice.length + 8)
  return salida
}

/** Si es un juego de PS Vita como lo guarda la app (v0.136.0) */
export async function esPaqueteVita(f: Blob): Promise<boolean> {
  return f.size > TAM_FINAL && (await f.slice(f.size - MAGIA.length).text()) === MAGIA
}

/** El índice de un paquete; error si está cortado o no lo es */
export async function indiceDePaquete(f: Blob): Promise<EntradaPaquete[]> {
  const final = new Uint8Array(await f.slice(Math.max(0, f.size - TAM_FINAL)).arrayBuffer())
  if (final.length < TAM_FINAL || new TextDecoder().decode(final.subarray(8)) !== MAGIA) throw new Error('La copia del juego está incompleta: quítalo y vuelve a añadirlo.')
  const largo = new DataView(final.buffer).getUint32(0, true)
  const datos = f.size - TAM_FINAL - largo
  if (datos < 0) throw new Error('La copia del juego está incompleta: quítalo y vuelve a añadirlo.')
  const lista = JSON.parse(await f.slice(datos, datos + largo).text()) as [string, number, number][]
  return lista.map(([ruta, desde, tam]) => ({ ruta, desde, tam }))
}

/** Lo que no hace falta para jugar: el manual, los datos de instalación y los del cifrado de la consola */
export const sobraDelJuego = (ruta: string) => /^(sce_pfs|sce_sys\/(manual|package|about|changeinfo|livearea))\//i.test(ruta)
