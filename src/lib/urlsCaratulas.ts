/**
 * Direcciones de las imágenes de las carátulas y de las fotos de las consolas (v0.35.1). El inicio
 * vuelve a leerlas al volver de otra pantalla; antes creaba direcciones nuevas para todas y tiraba las
 * anteriores, y las imágenes se quedaban un instante en blanco (el parpadeo que veía el usuario al
 * volver de Estadísticas). Ahora se reutiliza la dirección de las que no han cambiado.
 */

import { listarCaratulas, versionCaratulas } from './almacen'

export interface ImagenGuardada {
  id: string
  datos: ArrayBuffer
  fecha: number
}

export interface UrlGuardada {
  url: string
  /** Para saber si la imagen ha cambiado: fecha y tamaño */
  firma: string
}

const firmaDe = (c: ImagenGuardada) => `${c.fecha}:${c.datos.byteLength}`

/**
 * Pone al día las direcciones: reutiliza las de las imágenes que siguen igual, crea las de las nuevas o
 * cambiadas y suelta las que ya no están o han cambiado. Devuelve las nuevas direcciones por id.
 */
export function actualizarUrls(
  antes: Map<string, UrlGuardada>,
  imagenes: ImagenGuardada[],
  crear: (c: ImagenGuardada) => string,
  soltar: (url: string) => void,
): Map<string, UrlGuardada> {
  const nuevas = new Map<string, UrlGuardada>()
  for (const c of imagenes) {
    const firma = firmaDe(c)
    const vieja = antes.get(c.id)
    nuevas.set(c.id, vieja && vieja.firma === firma ? vieja : { url: crear(c), firma })
  }
  for (const [id, vieja] of antes) if (nuevas.get(id) !== vieja) soltar(vieja.url)
  return nuevas
}

/*
 * Las mismas direcciones para todas las pantallas (v0.220.0). Cada biblioteca y Estadísticas creaban las suyas al entrar y no las soltaban
 * al salir, y el inicio volvía a leer todas las imágenes en cada vuelta: con cien juegos, varios megas más en la memoria por cada paseo
 */
let guardadas = new Map<string, UrlGuardada>()
let direcciones = new Map<string, string>()
let leidas = -1
let leyendo: Promise<void> | null = null

/** La que se está viendo en otra pantalla no se suelta hasta que le da tiempo a cambiarla */
const MS_SOLTAR = 10_000

async function leer(): Promise<void> {
  const version = versionCaratulas()
  const imagenes = await listarCaratulas()
  guardadas = actualizarUrls(
    guardadas,
    imagenes,
    (c) => URL.createObjectURL(new Blob([c.datos], { type: 'image/jpeg' })),
    (u) => void setTimeout(() => URL.revokeObjectURL(u), MS_SOLTAR),
  )
  direcciones = new Map([...guardadas].map(([id, d]) => [id, d.url]))
  leidas = version
}

/** Dirección de cada carátula y de cada foto de consola. Es el mismo mapa mientras no cambie ninguna */
export async function direccionesDeCaratulas(): Promise<Map<string, string>> {
  while (leidas !== versionCaratulas()) {
    leyendo ??= leer().finally(() => {
      leyendo = null
    })
    await leyendo
  }
  return direcciones
}

/** Las que ya están leídas, sin esperar: para pintar lo demás cuanto antes */
export const direccionesLeidas = (): Map<string, string> => direcciones
