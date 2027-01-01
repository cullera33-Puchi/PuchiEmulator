/**
 * «Donde lo dejaste» lleva dentro la partida de entonces (v0.220.0): si se cambia la partida de un juego por otra, al abrirlo volvería a
 * ese punto y, al guardar, pisaría la que se acaba de poner. Antes de eso, el punto pasa a una ranura libre, con su nombre, y se puede
 * cargar cuando se quiera. Lo usan recuperar una copia, restaurar una de este iPhone e importar la partida de un juego.
 */
import { RANURAS_USUARIO, type Ranura, borrarEstado, claveEstado, leerEstado, ponerEstado, resumenEstados } from './almacen'

export interface Apartados {
  apartados: number
  /** Juegos sin ranura libre: su punto se queda donde estaba, que no se borra nada */
  sinSitio: string[]
  deshacer: () => Promise<void>
}

export function mismosBytes(a: ArrayBuffer | undefined, b: ArrayBuffer | undefined): boolean {
  if (!a || !b) return !a && !b
  if (a.byteLength !== b.byteLength) return false
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}

/** Ranura libre de un juego, o undefined si están todas ocupadas */
export async function ranuraLibre(id: string): Promise<Ranura | undefined> {
  const ocupadas = new Set((await resumenEstados(id)).map((e) => e.ranura))
  return RANURAS_USUARIO.find((r) => !ocupadas.has(r))
}

export async function apartarAutos(ids: Iterable<string>, nombre: string, cuales: (id: string, fechaDelPunto: number) => boolean | Promise<boolean> = () => true): Promise<Apartados> {
  const hechos: { id: string; ranura: Ranura; nombre?: string }[] = []
  const sinSitio: string[] = []
  for (const id of ids) {
    const auto = (await resumenEstados(id)).find((e) => e.ranura === 'auto')
    if (!auto || !(await cuales(id, auto.fecha))) continue
    const libre = await ranuraLibre(id)
    const suyo = libre && (await leerEstado(id, 'auto'))
    if (!libre || !suyo) {
      sinSitio.push(id)
      continue
    }
    await ponerEstado({ ...suyo, clave: claveEstado(id, libre), ranura: libre, nombre })
    await borrarEstado(id, 'auto')
    hechos.push({ id, ranura: libre, nombre: suyo.nombre })
  }
  return {
    apartados: hechos.length,
    sinSitio,
    deshacer: async () => {
      for (const a of hechos) {
        const e = await leerEstado(a.id, a.ranura)
        if (!e) continue
        await ponerEstado({ ...e, clave: claveEstado(a.id, 'auto'), ranura: 'auto', nombre: a.nombre })
        await borrarEstado(a.id, a.ranura)
      }
    },
  }
}
