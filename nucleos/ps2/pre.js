// PlayStation 2 (v0.58.1): los discos que elige el usuario (objetos File) se leen con FileReaderSync en el
// hilo que los usa (CDiscoPuchi en main.cpp). Module.puchiDiscos({ nombre: File }) los deja en este hilo
// y, con dos hilos, los manda a los hilos de Emscripten, que todavía no han empezado
if (typeof ENVIRONMENT_IS_PTHREAD != 'undefined' && ENVIRONMENT_IS_PTHREAD) {
  self.addEventListener('message', (e) => {
    if (e.data && e.data.puchiDiscos) self.puchiDiscos = e.data.puchiDiscos
  })
}
Module['puchiDiscos'] = (discos) => {
  self.puchiDiscos = discos
  // El trozo leído de antes es de otro disco (en la app, todos los discos se llaman igual, v0.59.0)
  self.puchiCache = null
  if (typeof PThread != 'undefined') for (const w of PThread.unusedWorkers) w.postMessage({ puchiDiscos: discos })
}
