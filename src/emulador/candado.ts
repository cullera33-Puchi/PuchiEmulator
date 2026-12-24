/**
 * El permiso que tienen el hilo del motor y los hilos de su núcleo mientras viven (v0.129.0, Web Locks). `terminate()` no
 * es inmediato (Chromium tarda unos 2 s con los de PlayStation 2 dentro) y nada avisa de cuándo acaba; el navegador suelta el
 * permiso cuando el hilo ha muerto, y la página lo pide entonces (`alMorir` en `conexion.ts`). Sin él, un juego se abría
 * con el anterior aún en la memoria.
 */
let nombre = ''

/** En el hilo del motor: no lo suelta nunca */
export function tomarCandado(n: string): void {
  nombre = n
  void navigator.locks?.request(n, { mode: 'shared' }, () => new Promise(() => {})).catch(() => {})
}

/** El del juego abierto, para los hilos que crea el motor; '' si no hay */
export const candadoPuesto = (): string => nombre

/**
 * El nombre de los hilos de un núcleo, con el permiso que toman al arrancar (`nucleos/hilos.py`). El programa del hilo es el
 * fichero del núcleo, sin importar ningún otro: con dos hilos creados a la vez, Safari deja al segundo fuera del service
 * worker, y un fichero más que cargue desde ahí llega sin las cabeceras que aíslan la app y falla (v0.129.1)
 */
export function nombreDeHilo(): { puchiHilo?: string } {
  return nombre ? { puchiHilo: `em-pthread-${nombre}` } : {}
}
