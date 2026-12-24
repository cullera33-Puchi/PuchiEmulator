import type { Disco } from './discos'

/**
 * Lo que el traductor de la PlayStation 2 aprende del código de un juego (v0.115.0): qué partes se usan más, a qué
 * memoria acceden y a dónde van sus saltos. No es código del juego, solo direcciones y sumas. Va en la carpeta del
 * disco, así que se va con el juego, y se queda en el iPhone. Con ello, la vez siguiente el juego no pasa por el
 * intérprete para volver a aprenderlo.
 */
export const FICHERO_APRENDIDO = 'aprendido-ps2.bin'
/** Más grande que esto no lo escribe el núcleo: sería un fichero dañado */
const MAXIMO = 8 * 1024 * 1024

/** Con `crear`, también la de un juego que se juega desde iCloud (v0.136.0), que no tiene disco en la app */
async function carpetaDel(d: Disco, crear = false): Promise<FileSystemDirectoryHandle> {
  const o = { create: crear && d.carpeta.startsWith('nube-') }
  return (await (await navigator.storage.getDirectory()).getDirectoryHandle('discos', o)).getDirectoryHandle(d.carpeta, o)
}

/** Lo aprendido la vez anterior; null si no hay (o no se puede leer: el juego se abre igual) */
export async function leerAprendido(d: Disco): Promise<Uint8Array | null> {
  try {
    const f = await (await (await carpetaDel(d)).getFileHandle(FICHERO_APRENDIDO)).getFile()
    return f.size > 0 && f.size <= MAXIMO ? new Uint8Array(await f.arrayBuffer()) : null
  } catch {
    return null
  }
}

/** Lo guarda (solo en el hilo del motor, con acceso síncrono). Si no se puede, se aprenderá otra vez */
export async function guardarAprendido(d: Disco, datos: Uint8Array): Promise<boolean> {
  try {
    const fichero = (await (await carpetaDel(d, true)).getFileHandle(FICHERO_APRENDIDO, { create: true })) as FileSystemFileHandle & {
      createSyncAccessHandle: () => Promise<{ write(b: Uint8Array, o: { at: number }): number; truncate(n: number): void; flush(): void; close(): void }>
    }
    const a = await fichero.createSyncAccessHandle()
    try {
      // La cabecera, lo último: un fichero a medias no vale
      a.truncate(0)
      a.write(datos.subarray(4), { at: 4 })
      a.write(datos.subarray(0, 4), { at: 0 })
      a.flush()
    } finally {
      a.close()
    }
    return true
  } catch {
    return false
  }
}
