// Prueba de PlayStation 2, camino B: escribe un fichero grande en el almacenamiento de la web (OPFS),
// como haría la imagen del disco de un juego portado (un DVD de PS2 ocupa hasta 4,7 GB), y lo borra.
const TROZO = 8 * 1024 * 1024
const NOMBRE = 'prueba-ps2-espacio.bin'

self.onmessage = async (e) => {
  const { bytes } = e.data
  const raiz = await navigator.storage.getDirectory()
  let escritos = 0
  const t0 = performance.now()
  try {
    const fichero = await raiz.getFileHandle(NOMBRE, { create: true })
    const acceso = await fichero.createSyncAccessHandle()
    try {
      const trozo = new Uint8Array(TROZO)
      for (let i = 0; i < TROZO; i += 4096) trozo[i] = i & 255
      let ultimoAviso = 0
      while (escritos < bytes) {
        const n = Math.min(TROZO, bytes - escritos)
        const hechos = acceso.write(n === TROZO ? trozo : trozo.subarray(0, n), { at: escritos })
        if (hechos !== n) throw new Error('el navegador no deja escribir más (sin espacio o por su límite)')
        escritos += n
        if (performance.now() - ultimoAviso > 500) {
          ultimoAviso = performance.now()
          self.postMessage({ tipo: 'avance', escritos })
        }
      }
      acceso.flush()
      // Leer un trozo del final, para ver que está
      const leido = new Uint8Array(4096)
      acceso.read(leido, { at: escritos - TROZO })
    } finally {
      acceso.close()
    }
    const ms = performance.now() - t0
    self.postMessage({ tipo: 'fin', escritos, ms })
  } catch (error) {
    self.postMessage({ tipo: 'error', escritos, ms: performance.now() - t0, texto: String(error && error.message ? error.message : error) })
  } finally {
    try {
      await raiz.removeEntry(NOMBRE)
    } catch {
      // ya no estaba
    }
  }
}
