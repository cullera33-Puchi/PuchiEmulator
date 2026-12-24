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

/** El programa de los hilos de un núcleo (`public/nucleos/hilo-<núcleo>.js`), que toma el mismo permiso */
export function programaDeHilo(raiz: string, nucleo: string): { mainScriptUrlOrBlob?: string } {
  return nombre ? { mainScriptUrlOrBlob: `${raiz}hilo-${nucleo}.js#${encodeURIComponent(nombre)}` } : {}
}
