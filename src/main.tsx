import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'
import { aplicarTema, leerAjustes } from './lib/ajustes'
import { listarJuegos, pedirPersistencia } from './lib/almacen'
import { capturarErrores, modoApp, registrar } from './lib/registro'
import { aplicarLetra, letraPuesta } from './lib/letra'
import { revisarCierreApp } from './lib/cierreApp'
import { revisarCierreGc } from './lib/cierreGc'
import { revisarHoja } from './lib/hoja'
import { limpiarRestosPruebaPs2 } from './lib/restosPrueba'
import { copiaDiaria } from './lib/seguridad'
import { vigilarZonaSegura } from './lib/zonaSegura'
import { APP_VERSION } from './lib/version'

capturarErrores()
aplicarTema()
aplicarLetra(leerAjustes().letraIphone !== false)
vigilarZonaSegura()
try {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (leerAjustes().tema === 'auto') aplicarTema()
  })
} catch {
  // sin matchMedia
}
// Sin zoom con dos dedos: la app se comporta como una nativa
document.addEventListener('gesturestart', (e) => e.preventDefault())
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault()
  },
  { passive: false },
)
// Que Safari no borre las partidas si falta espacio (en la app instalada suele concederlo)
void pedirPersistencia()
// Si la app se cerró sola con un juego de GameCube abierto, el registro dice dónde estaba (v0.81.6)
revisarCierreGc()
// Y con cualquier otro, que estaba abierto (v0.96.0)
revisarCierreApp()
// Y si fue al guardar una copia, la siguiente va en ficheros más pequeños (v0.192.1)
revisarHoja()
void listarJuegos()
  // Aislada (v0.60.0): con las cabeceras del service worker, que permiten los dos hilos de la PS2
  .then((j) => registrar('info', `Inicio v${APP_VERSION} (${modoApp()})`, { juegos: j.length, aislada: globalThis.crossOriginIsolated === true, letra: letraPuesta }))
  .catch(() => registrar('info', `Inicio v${APP_VERSION} (${modoApp()})`, { aislada: globalThis.crossOriginIsolated === true, letra: letraPuesta }))
// Copia de las partidas del día, y otra vez si la app sigue abierta al cambiar de día
void copiaDiaria()
// Lo que dejó la página de prueba de PS2, ya quitada (v0.60.0); un rato después, para no frenar el arranque
setTimeout(() => void limpiarRestosPruebaPs2(), 5000)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return
  void copiaDiaria()
  // Por si se ha cambiado el tamaño del texto en los Ajustes del iPhone (v0.86.0)
  aplicarLetra(leerAjustes().letraIphone !== false)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
