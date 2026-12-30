import type { Disco } from './discos'

/**
 * Lo que el traductor de la PlayStation 2 aprende del código de un juego (v0.115.0): qué partes se usan más, a qué
 * memoria acceden y a dónde van sus saltos. No es código del juego, solo direcciones y sumas. Va en la carpeta del
 * disco, así que se va con el juego, y se queda en el iPhone. Con ello, la vez siguiente el juego no pasa por el
 * intérprete para volver a aprenderlo.
 */
export const FICHERO_APRENDIDO = 'aprendido-ps2.bin'
/**
 * Nintendo 3DS (v0.202.0): el código del juego ya traducido a WebAssembly, para no traducirlo otra vez. Es la traducción de un
 * juego del usuario, así que tampoco sale de su iPhone. Delante lleva el núcleo que lo hizo: con otro no vale.
 */
export const FICHERO_CODIGO_3DS = 'codigo-3ds.bin'
/** Los que la app deja en la carpeta de un disco y no están en su ficha */
export const FICHEROS_DE_LA_APP: readonly string[] = [FICHERO_APRENDIDO, FICHERO_CODIGO_3DS]
/** Más grande que esto no lo escribe el núcleo: sería un fichero dañado */
const MAXIMO: Record<string, number> = { [FICHERO_APRENDIDO]: 8 * 1024 * 1024, [FICHERO_CODIGO_3DS]: 64 * 1024 * 1024 }

/** Con `crear`, también la de un juego que se juega desde iCloud (v0.136.0), que no tiene disco en la app */
async function carpetaDel(d: Disco, crear = false): Promise<FileSystemDirectoryHandle> {
  const o = { create: crear && d.carpeta.startsWith('nube-') }
  return (await (await navigator.storage.getDirectory()).getDirectoryHandle('discos', o)).getDirectoryHandle(d.carpeta, o)
}

/** Lo aprendido la vez anterior; null si no hay (o no se puede leer: el juego se abre igual) */
export async function leerAprendido(d: Disco, nombre = FICHERO_APRENDIDO): Promise<Uint8Array | null> {
  try {
    const f = await (await (await carpetaDel(d)).getFileHandle(nombre)).getFile()
    return f.size > 0 && f.size <= MAXIMO[nombre] ? new Uint8Array(await f.arrayBuffer()) : null
  } catch {
    return null
  }
}

/** Lo guarda (solo en el hilo del motor, con acceso síncrono). Si no se puede, se aprenderá otra vez */
export async function guardarAprendido(d: Disco, datos: Uint8Array, nombre = FICHERO_APRENDIDO): Promise<boolean> {
  try {
    const fichero = (await (await carpetaDel(d, true)).getFileHandle(nombre, { create: true })) as FileSystemFileHandle & {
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
