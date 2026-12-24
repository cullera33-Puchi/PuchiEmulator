// PlayStation 2 (v0.58.1): los discos que elige el usuario (objetos File) se leen con FileReaderSync en el
// hilo que los usa (CDiscoPuchi en main.cpp). Module.puchiDiscos({ nombre: File }, lector) los deja en este hilo
// y, con dos hilos, los manda a los hilos de Emscripten, que todavía no han empezado. Con `lector` (v0.133.0), los
// trozos los trae por adelantado otro hilo de la app (src/emulador/lectorDisco.ts): { memoria, bases: { nombre: trozo } }
if (typeof ENVIRONMENT_IS_PTHREAD != 'undefined' && ENVIRONMENT_IS_PTHREAD) {
  self.addEventListener('message', (e) => {
    if (e.data && e.data.puchiDiscos) {
      self.puchiDiscos = e.data.puchiDiscos
      self.puchiLector = e.data.puchiLector
    }
  })
}
Module['puchiDiscos'] = (discos, lector) => {
  self.puchiDiscos = discos
  self.puchiLector = lector
  // El trozo leído de antes es de otro disco (en la app, todos los discos se llaman igual, v0.59.0)
  self.puchiCache = null
  if (typeof PThread != 'undefined') for (const w of PThread.unusedWorkers) w.postMessage({ puchiDiscos: discos, puchiLector: lector })
}
// Lo mismo que LectorDisco.leer, con los números de src/emulador/lectorMemoria.ts: cuántos bytes ha puesto en `destino`
// (un Uint8Array) desde `pos`; -1, que los lea este hilo
self.puchiLeerTrozo = (lector, nombre, pos, destino) => {
  const TROZO = 1048576, SITIOS = 10, CABECERA = 256
  const PIDE = 0, URGENTE = 1, VISTO = 2, LISTO = 3, ROTO = 4, ESPERAS = 7, MS_ESPERA = 9, PROPIAS = 10
  const SITIO = 16, ESTADO = 26, USO = 36, BYTES = 46
  const base = lector.bases[nombre]
  if (base === undefined) return -1
  const c = (lector.c ??= new Int32Array(lector.memoria, 0, 64))
  const trozo = base + Math.floor(pos / TROZO)
  const buscar = () => {
    for (let i = 0; i < SITIOS; i++) {
      if (Atomics.load(c, SITIO + i) !== trozo || Atomics.compareExchange(c, ESTADO + i, 2, 3) !== 2) continue
      if (Atomics.load(c, SITIO + i) === trozo) return i
      Atomics.store(c, ESTADO + i, 2)
    }
    return -1
  }
  const pedir = (campo) => {
    Atomics.store(c, campo, trozo)
    Atomics.add(c, PIDE, 1)
    Atomics.notify(c, PIDE)
  }
  let i = buscar()
  if (i < 0) {
    const t0 = performance.now()
    let visto = Atomics.load(c, LISTO)
    pedir(URGENTE)
    while ((i = buscar()) < 0) {
      if (Atomics.load(c, ROTO) || performance.now() - t0 > 4000) {
        Atomics.add(c, PROPIAS, 1)
        return -1
      }
      Atomics.wait(c, LISTO, visto, 50)
      visto = Atomics.load(c, LISTO)
    }
    Atomics.store(c, URGENTE, -1)
    Atomics.add(c, ESPERAS, 1)
    const ms = Math.round(performance.now() - t0)
    if (ms > Atomics.load(c, MS_ESPERA)) Atomics.store(c, MS_ESPERA, ms)
  }
  const desde = pos % TROZO
  const n = Math.max(0, Math.min(destino.length, Atomics.load(c, BYTES + i) - desde))
  if (n) destino.set(new Uint8Array(lector.memoria, CABECERA + i * TROZO + desde, n))
  lector.reloj = (lector.reloj || 0) + 1
  Atomics.store(c, USO + i, lector.reloj)
  Atomics.store(c, ESTADO + i, 2)
  if (Atomics.load(c, VISTO) !== trozo) pedir(VISTO)
  return n
}
