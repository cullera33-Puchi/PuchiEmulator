// A esta página vuelve Google con el permiso (v0.222.0, src/lib/google.ts). Se lo deja a la app y se cierra. El permiso va detrás
// de «#», que nunca sale del aparato
;(function () {
  const resto = location.hash.slice(1)
  const estado = new URLSearchParams(resto).get('state') || ''
  // En el ordenador, la app está en otra dirección: la de su propio programa, siempre la misma
  if (estado.startsWith('ordenador.') && location.hostname !== '127.0.0.1') {
    location.replace('http://127.0.0.1:47821/conectar.html#' + resto)
    return
  }
  history.replaceState(null, '', location.pathname)
  try {
    localStorage.setItem('puchiemulator-google-vuelta', resto)
    new BroadcastChannel('puchiemulator-google').postMessage('vuelta')
  } catch (e) {
    /* la app lo ve al volver */
  }
  if (estado.startsWith('misma.')) {
    location.replace('./')
    return
  }
  document.getElementById('texto').textContent = 'Listo. Ya puedes volver a la app.'
  document.getElementById('volver').hidden = false
  setTimeout(function () {
    window.close()
  }, 150)
})()
