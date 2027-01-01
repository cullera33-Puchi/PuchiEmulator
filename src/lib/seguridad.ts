/**
 * Copias de seguridad de las partidas en el propio iPhone (guía de usabilidad, apartado 12).
 * - Una al día, al abrir la app; se conservan las 7 más recientes.
 * - Otra antes de recuperar una copia de Archivos o de restaurar una de estas.
 * Solo llevan las partidas guardadas dentro de los juegos (pesan poco). Los estados no entran:
 * pueden ocupar medio mega cada uno.
 */
import { listarPartidas, sustituirPartidas, terminar, type Partida } from './almacen'
import { apartarAutos, mismosBytes } from './apartar'
import { registrar } from './registro'

export interface MetaCopia {
  fecha: string // AAAA-MM-DD, o con hora si es manual o previa
  creada: number
  partidas: number
  motivo: 'diaria' | 'manual' | 'previa'
}

interface Copia {
  fecha: string
  creada: number
  partidas: Partida[]
}

const BASE = 'puchiemulator-copias'
const MAXIMO = 7
const CLAVE_SALTAR = 'puchiemulator-copia-saltar'

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolver, rechazar) => {
    const p = indexedDB.open(BASE, 1)
    p.onupgradeneeded = () => {
      const bd = p.result
      if (!bd.objectStoreNames.contains('copias')) bd.createObjectStore('copias', { keyPath: 'fecha' })
      if (!bd.objectStoreNames.contains('meta')) bd.createObjectStore('meta', { keyPath: 'fecha' })
    }
    p.onsuccess = () => resolver(p.result)
    p.onerror = () => rechazar(p.error)
  })
}

async function transaccion(modo: IDBTransactionMode, fn: (copias: IDBObjectStore, meta: IDBObjectStore) => void): Promise<void> {
  const bd = await abrir()
  try {
    const tx = bd.transaction(['copias', 'meta'], modo)
    const fin = terminar(tx)
    fn(tx.objectStore('copias'), tx.objectStore('meta'))
    // También si se cancela al confirmar (v0.94.1, sin espacio): antes se quedaba esperando para siempre
    await fin
  } finally {
    bd.close()
  }
}

export function hoy(d = new Date()): string {
  const n = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())}`
}

export async function listarCopias(): Promise<MetaCopia[]> {
  const bd = await abrir()
  return new Promise((resolver, rechazar) => {
    const p = bd.transaction('meta').objectStore('meta').getAll()
    p.onsuccess = () => {
      bd.close()
      resolver((p.result as MetaCopia[]).sort((a, b) => b.creada - a.creada))
    }
    p.onerror = () => rechazar(p.error)
  })
}

async function leerCopia(fecha: string): Promise<Copia | undefined> {
  const bd = await abrir()
  return new Promise((resolver, rechazar) => {
    const p = bd.transaction('copias').objectStore('copias').get(fecha)
    p.onsuccess = () => {
      bd.close()
      resolver(p.result as Copia | undefined)
    }
    p.onerror = () => rechazar(p.error)
  })
}

/** Lo que ocupan las copias de seguridad (v0.82.0), de una en una */
export async function tamanoCopias(): Promise<number> {
  const bd = await abrir()
  return new Promise((resolver, rechazar) => {
    let total = 0
    const p = bd.transaction('copias').objectStore('copias').openCursor()
    p.onerror = () => rechazar(p.error)
    p.onsuccess = () => {
      const c = p.result
      if (!c) {
        bd.close()
        return resolver(total)
      }
      for (const x of (c.value as Copia).partidas) total += x.datos.byteLength + (x.rtc?.byteLength ?? 0)
      c.continue()
    }
  })
}

export async function crearCopia(motivo: MetaCopia['motivo']): Promise<MetaCopia> {
  const partidas = await listarPartidas()
  const ahora = new Date()
  const fecha = motivo === 'diaria' ? hoy(ahora) : `${hoy(ahora)} ${ahora.toTimeString().slice(0, 8)}`
  const meta: MetaCopia = { fecha, creada: ahora.getTime(), partidas: partidas.length, motivo }
  await transaccion('readwrite', (c, m) => {
    c.put({ fecha, creada: meta.creada, partidas })
    m.put(meta)
  })
  const sobran = (await listarCopias()).slice(MAXIMO)
  if (sobran.length) {
    await transaccion('readwrite', (c, m) =>
      sobran.forEach((s) => {
        c.delete(s.fecha)
        m.delete(s.fecha)
      }),
    )
  }
  registrar('info', `Copia de seguridad ${motivo}`, { partidas: partidas.length })
  return meta
}

/** Al abrir la app: la copia del día si no está hecha (y no se borró a mano hoy). */
export async function copiaDiaria(): Promise<void> {
  try {
    const d = hoy()
    try {
      if (localStorage.getItem(CLAVE_SALTAR) === d) return
    } catch {
      // sin almacenamiento
    }
    if ((await listarCopias()).some((c) => c.fecha === d)) return
    if (!(await listarPartidas()).length) return
    await crearCopia('diaria')
  } catch (e) {
    registrar('aviso', 'Sin copias de seguridad', (e as Error).message)
  }
}

/**
 * Restaura una copia: sustituye todas las partidas. El punto donde se dejó cada juego cuya partida cambia se aparta a una ranura libre
 * (v0.220.0): llevaba dentro la de antes, y al abrir el juego la volvía a poner. Devuelve cómo deshacerlo
 */
export async function restaurarCopia(fecha: string): Promise<{ restauradas: number; apartados: number; sinSitio: number; deshacer: () => Promise<void> }> {
  const copia = await leerCopia(fecha)
  if (!copia) throw new Error('La copia ya no existe')
  const antes = await listarPartidas()
  await crearCopia('previa')
  const tenia = new Map(antes.map((p) => [p.id, p.datos]))
  const cambian = copia.partidas.filter((p) => !mismosBytes(tenia.get(p.id), p.datos)).map((p) => p.id)
  const r = await apartarAutos(cambian, 'Antes de restaurar la copia')
  try {
    await sustituirPartidas(copia.partidas)
  } catch (e) {
    await r.deshacer()
    throw e
  }
  registrar('info', 'Copia de seguridad restaurada', { partidas: copia.partidas.length, apartados: r.apartados, sinSitio: r.sinSitio.length })
  return {
    restauradas: copia.partidas.length,
    apartados: r.apartados,
    sinSitio: r.sinSitio.length,
    deshacer: async () => {
      await sustituirPartidas(antes)
      await r.deshacer()
    },
  }
}

export async function borrarCopia(fecha: string): Promise<void> {
  await transaccion('readwrite', (c, m) => {
    c.delete(fecha)
    m.delete(fecha)
  })
  // Si se borra a mano la de hoy, no se vuelve a crear hasta mañana
  if (fecha === hoy()) {
    try {
      localStorage.setItem(CLAVE_SALTAR, fecha)
    } catch {
      // sin almacenamiento
    }
  }
  registrar('info', 'Copia de seguridad borrada')
}

export async function borrarTodasLasCopias(): Promise<void> {
  await transaccion('readwrite', (c, m) => {
    c.clear()
    m.clear()
  })
  try {
    localStorage.setItem(CLAVE_SALTAR, hoy())
  } catch {
    // sin almacenamiento
  }
  registrar('info', 'Copias de seguridad borradas')
}
