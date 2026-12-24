// Los hilos de dolphin2h (v0.129.0): lo de siempre y, además, el permiso del juego abierto, compartido con el hilo del motor
// (src/emulador/candado.ts). El navegador lo suelta cuando el hilo ha muerto de verdad: hasta entonces no se abre otro juego
import './dolphin2h.js'
const permiso = decodeURIComponent(self.location.hash.slice(1))
if (permiso) navigator.locks?.request(permiso, { mode: 'shared' }, () => new Promise(() => {})).catch(() => {})
