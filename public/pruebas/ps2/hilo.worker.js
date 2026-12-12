// Prueba de PlayStation 2, camino B: un hilo que comparte memoria con la página (SharedArrayBuffer),
// como los dos hilos que pide el juego portado. Suma 1 en la memoria compartida y avisa.
self.onmessage = (e) => {
  const datos = new Int32Array(e.data)
  Atomics.add(datos, 0, 1)
  Atomics.notify(datos, 0)
  self.postMessage('listo')
}
