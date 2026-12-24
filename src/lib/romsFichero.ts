/**
 * Las ROMs de cartucho como ficheros de la app (OPFS, carpeta «roms», v0.82.0), cada una con el SHA-1 del
 * juego como nombre. Safari guarda IndexedDB en un único fichero que nunca encoge: una ROM borrada de ahí
 * dejaba el hueco ocupado; como fichero aparte, quitar el juego devuelve su espacio al momento.
 *
 * Escribe el hilo de los discos, con el acceso síncrono de OPFS, y relee lo escrito antes de darlo por bueno.
 * Donde no se pueda, la ROM se queda en IndexedDB, como antes.
 */
export const CARPETA_ROMS = 'roms'

export type RespuestaRom = { listo: boolean } | { rom: boolean; datos: ArrayBuffer; error?: string }

let sePuede: boolean | null = null

/** Solo para las pruebas */
export function _reiniciarRoms(): void {
  sePuede = null
}

/** Guarda la ROM y la relee. El búfer se transfiere: hay que seguir con el que devuelve */
export async function guardarRomFichero(id: string, datos: ArrayBuffer): Promise<{ bien: boolean; datos: ArrayBuffer; error?: string }> {
  if (sePuede === false || typeof Worker !== 'function' || !navigator.storage?.getDirectory) return { bien: false, datos }
  const hilo = new Worker(new URL('./discos.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolver, rechazar) => {
      let enviada = false
      hilo.onmessage = (e: MessageEvent<RespuestaRom>) => {
        if ('listo' in e.data) {
          sePuede = e.data.listo
          if (!sePuede) return resolver({ bien: false, datos })
          // Hasta saber que el hilo funciona no se le da la ROM: se perdería con él
          enviada = true
          hilo.postMessage({ orden: 'rom', id, datos }, [datos])
        } else resolver({ bien: e.data.rom, datos: e.data.datos, error: e.data.error })
      }
      hilo.onerror = (e) => {
        e.preventDefault()
        if (enviada) rechazar(new Error(e.message || 'El hilo de los ficheros ha fallado'))
        else resolver({ bien: false, datos, error: e.message })
      }
      hilo.postMessage({ orden: 'probar' })
    })
  } finally {
    hilo.terminate()
  }
}

async function carpetaRoms(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const raiz = await navigator.storage?.getDirectory?.()
    return raiz ? await raiz.getDirectoryHandle(CARPETA_ROMS) : null
  } catch {
    return null
  }
}

export async function leerRomFichero(id: string): Promise<ArrayBuffer | undefined> {
  return (await ficheroDeRom(id))?.arrayBuffer()
}

/** El fichero de una ROM, sin leerlo */
export async function ficheroDeRom(id: string): Promise<File | undefined> {
  const c = await carpetaRoms()
  if (!c) return undefined
  try {
    return await (await c.getFileHandle(id)).getFile()
  } catch (e) {
    if ((e as DOMException)?.name === 'NotFoundError') return undefined
    throw e
  }
}

export async function borrarRomFichero(id: string): Promise<void> {
  await (await carpetaRoms())?.removeEntry(id).catch((e: DOMException) => {
    if (e?.name !== 'NotFoundError') throw e
  })
}

/** Las ROMs que hay como fichero, con lo que ocupan y cuándo se escribieron */
export async function listarRomsFichero(): Promise<{ id: string; tam: number; fecha: number }[]> {
  const c = await carpetaRoms()
  const lista: { id: string; tam: number; fecha: number }[] = []
  if (!c) return lista
  for await (const [id, h] of (c as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (h.kind !== 'file') continue
    const f = await (h as FileSystemFileHandle).getFile()
    lista.push({ id, tam: f.size, fecha: f.lastModified })
  }
  return lista
}
