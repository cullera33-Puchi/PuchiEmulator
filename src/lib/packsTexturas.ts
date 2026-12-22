/** Poner y quitar el pack de texturas en HD de un juego de PSP (v0.90.0): va en la carpeta de su disco. */
import { modificarJuego, pedirPersistencia, type Juego, type PackGuardado } from './almacen'
import { borrarFicherosDelDisco, copiarJuntoAlDisco } from './discos'
import { reconocerTexturas, type PackTexturas } from './texturasPsp'
import { leerBlob } from './zipFichero'

/** El pack de un .zip; null si no lleva texturas de PSP */
export const mirarPack = (f: File, serie?: string): Promise<PackTexturas | null> => reconocerTexturas(leerBlob(f), f.size, serie)

export async function ponerPack(j: Juego, f: File, pack: PackTexturas, alProgreso?: (fraccion: number) => void): Promise<Juego> {
  if (!j.disco) throw new Error('El juego no tiene disco')
  await pedirPersistencia().catch(() => false)
  // Con otro nombre que el de antes: si la copia falla, el juego sigue con el que tenía
  const fichero = `texturas-${Date.now().toString(36)}.zip`
  await copiarJuntoAlDisco(j.disco, f, fichero, alProgreso)
  const texturas: PackGuardado = { ...pack, fichero, nombre: f.name, tam: f.size }
  await modificarJuego(j.id, (x) => ({ ...x, texturas }))
  if (j.texturas) await borrarFicherosDelDisco(j.disco.carpeta, [j.texturas.fichero])
  return { ...j, texturas }
}

export async function quitarPack(j: Juego): Promise<Juego> {
  await modificarJuego(j.id, (x) => ({ ...x, texturas: undefined }))
  if (j.disco && j.texturas) await borrarFicherosDelDisco(j.disco.carpeta, [j.texturas.fichero])
  return { ...j, texturas: undefined }
}
