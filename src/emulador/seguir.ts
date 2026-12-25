/**
 * Seguir en cuanto se pueda (v0.81.22): el hilo del motor cede un momento, para recibir los botones y los
 * avisos, y continúa con el fotograma siguiente.
 *
 * Con setTimeout(0), Safari espera al menos 4 ms tras unos cuantos seguidos. Con un mensaje a sí mismo
 * (MessageChannel, desde la v0.70.0), el mensaje de un hilo pasa por el hilo de la página: si está enseñando
 * una imagen, no llega hasta que acaba. En el iPhone eran unos 5 ms por fotograma en los que la consola no
 * hacía nada: F-Zero GX tardaba 16,5 ms por campo y salían 46 por segundo.
 *
 * Con Atomics.waitAsync, el aviso no sale del hilo. A solas deja los mensajes de la página para el final (los
 * botones llegaban 58 ms tarde); por eso de él sale un setTimeout, que al no venir de otro no lleva los 4 ms
 * y se pone a la cola con los mensajes. Medido con el motor de Safari: 0,1 ms y los botones igual que antes.
 */
export interface Seguir {
  /** Cómo sigue, para el registro */
  readonly via: 'atomics' | 'mensaje'
  /** Llama a `alSeguir` dentro de `ms` (0, cuanto antes). Solo vale lo último que se pide */
  pedir(ms: number): void
  cerrar(): void
}

/** Si el aviso se pierde, se sigue igualmente en este tiempo */
const MS_VIGILANCIA = 20

type EsperaAtomica = { async: false; value: string } | { async: true; value: Promise<string> }

function celdaCompartida(): Int32Array | null {
  const esperar = typeof Atomics === 'object' ? (Atomics as unknown as { waitAsync?: unknown }).waitAsync : undefined
  if (typeof esperar !== 'function') return null
  try {
    // Sin aislar la página no hay SharedArrayBuffer, pero sí memoria compartida de WebAssembly
    const memoria = typeof SharedArrayBuffer === 'function' ? new SharedArrayBuffer(4) : new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true }).buffer
    const celda = new Int32Array(memoria as ArrayBuffer, 0, 1)
    // Donde no se admita esta memoria, falla aquí y no en mitad del juego
    const r = (esperar as (c: Int32Array, i: number, v: number, ms: number) => EsperaAtomica).call(Atomics, celda, 0, 0, 0)
    return r.async || r.value === 'timed-out' ? celda : null
  } catch {
    return null
  }
}

export function crearSeguir(alSeguir: () => void): Seguir | null {
  // Lo pedido antes de una pausa puede llegar después de seguir: si hay algo más nuevo, no cuenta
  let turno = 0
  const llamar = (t: number) => {
    if (t === turno) alSeguir()
  }
  const celda = celdaCompartida()
  if (celda) {
    const atomico = Atomics as unknown as { waitAsync(c: Int32Array, i: number, v: number, ms: number): EsperaAtomica }
    return {
      via: 'atomics',
      pedir(ms) {
        const t = ++turno
        const hasta = performance.now() + ms
        const r = atomico.waitAsync(celda, 0, 0, MS_VIGILANCIA)
        if (!r.async) {
          setTimeout(llamar, Math.round(ms), t)
          return
        }
        // Redondeado (v0.138.0): setTimeout quita los decimales y se llegaba antes de la hora, a esperar otra vez
        void r.value.then(() => setTimeout(llamar, Math.max(0, Math.round(hasta - performance.now())), t))
        Atomics.notify(celda, 0, 1)
      },
      cerrar() {
        turno++
      },
    }
  }
  if (typeof MessageChannel !== 'function') return null
  const canal = new MessageChannel()
  canal.port1.onmessage = (e: MessageEvent<number>) => llamar(e.data)
  return {
    via: 'mensaje',
    pedir(ms) {
      const t = ++turno
      if (ms > 0) setTimeout(llamar, Math.round(ms), t)
      else canal.port2.postMessage(t)
    },
    cerrar() {
      turno++
      canal.port1.onmessage = null
      canal.port1.close()
      canal.port2.close()
    },
  }
}
