/**
 * Prueba de envío (v0.156.0), del lado de quien crea el hilo que dibuja (`pruebaEnvio.worker.ts`): la página o, para medir un
 * hilo creado dentro de otro como el de dibujo de la GameCube, el hilo de la prueba de dibujo.
 */
export const FORMAS_ENVIO = ['nada', 'padre', 'cuadro', 'pagina'] as const
/** Sin imagen; la imagen del lienzo a quien creó el hilo; lo mismo como VideoFrame; y la imagen directa a la página por un puerto */
export type FormaEnvio = (typeof FORMAS_ENVIO)[number]
/** Las medidas de la consola a x1 y con «FSR 720» */
export const TAMANOS_ENVIO = [
  [640, 480],
  [960, 720],
] as const
export interface MedidaEnvio {
  /** ms en sacar la imagen del lienzo */
  saca: number
  /** ms que tarda la orden de mandarla, en el hilo que la manda */
  envia: number
  /** ms desde que se manda hasta que la tiene el otro */
  llega: number
  /** ms en pintarla en un lienzo de la página, si la recibe la página */
  pinta?: number
}
export type MedidasEnvio = Record<string, MedidaEnvio>

const CALENTAR = 8
const VECES = 40
const MS_RESPUESTA = 4000
const ahora = () => performance.timeOrigin + performance.now()

type Respuesta = { tipo: 'listo'; webgl: boolean; cuadro: boolean; pagina: boolean } | { tipo: 'imagen'; imagen?: { close(): void }; hora: number } | { tipo: 'enviado'; saca?: number; envia?: number; llega?: number; fallo?: string }

/** Contesta al hilo que manda la imagen directa a la página: cuánto ha tardado en llegar */
export function atenderPuerto(puerto: MessagePort) {
  puerto.onmessage = (e: MessageEvent<{ imagen?: { close(): void }; hora: number }>) => {
    const llega = ahora() - e.data.hora
    e.data.imagen?.close()
    puerto.postMessage({ llega })
  }
}

/**
 * Las formas pedidas, en los dos tamaños. `pinta`, si quien mide es la página, pinta cada imagen que recibe y dice lo que tarda.
 * Las claves son `<forma>-<ancho>`; una forma que no se puede medir no sale, y `fallo` dice la primera causa.
 */
export async function medirEnvios(crear: () => Worker, formas: readonly FormaEnvio[], puerto?: MessagePort, pinta?: (imagen: unknown, ancho: number, alto: number) => number): Promise<{ medidas: MedidasEnvio; fallo?: string }> {
  const hilo = crear()
  const medidas: MedidasEnvio = {}
  let fallo: string | undefined
  let espera: ((r: Respuesta | null) => void) | null = null
  let llegada = 0
  let pintada = 0
  let medida = [0, 0]
  hilo.onmessage = (e: MessageEvent<Respuesta>) => {
    const r = e.data
    if (r.tipo === 'imagen') {
      llegada = ahora() - r.hora
      pintada = r.imagen && pinta ? pinta(r.imagen, medida[0], medida[1]) : 0
      r.imagen?.close()
      return
    }
    espera?.(r)
  }
  hilo.onerror = (e) => {
    fallo ??= e.message || 'el hilo no arranca'
    e.preventDefault?.()
    espera?.(null)
  }
  const pide = (pedido: unknown, pasar: Transferable[] = []) =>
    new Promise<Respuesta | null>((x) => {
      const tope = setTimeout(() => x(null), MS_RESPUESTA)
      espera = (r) => {
        clearTimeout(tope)
        x(r)
      }
      hilo.postMessage(pedido, pasar)
    })
  try {
    let primero = true
    let vivo = true
    for (const [ancho, alto] of TAMANOS_ENVIO) {
      if (!vivo) break
      medida = [ancho, alto]
      const listo = await pide({ tipo: 'prepara', ancho, alto, ...(primero && puerto ? { puerto } : {}) }, primero && puerto ? [puerto] : [])
      primero = false
      if (listo?.tipo !== 'listo' || !listo.webgl) {
        fallo ??= listo ? 'sin WebGL 2 en el hilo' : 'el hilo no contesta'
        break
      }
      for (const forma of formas) {
        if (!vivo) break
        if ((forma === 'cuadro' && !listo.cuadro) || (forma === 'pagina' && !listo.pagina)) continue
        const m: MedidaEnvio = { saca: 0, envia: 0, llega: 0 }
        let pintadas = 0
        let n = 0
        for (let i = 0; i < CALENTAR + VECES; i++) {
          llegada = 0
          const r = await pide({ tipo: 'manda', forma })
          if (r?.tipo !== 'enviado' || r.fallo) {
            fallo ??= `${forma}: ${r?.tipo === 'enviado' ? r.fallo : 'no contesta'}`
            // Sin respuesta, el hilo se da por perdido; con un fallo suyo, solo esa forma
            vivo = r !== null
            n = 0
            break
          }
          if (i < CALENTAR) continue
          m.saca += r.saca ?? 0
          m.envia += r.envia ?? 0
          m.llega += r.llega ?? llegada
          pintadas += pintada
          n++
        }
        if (!n) continue
        for (const k of ['saca', 'envia', 'llega'] as const) m[k] /= n
        if (pinta && forma !== 'nada' && forma !== 'pagina') m.pinta = pintadas / n
        medidas[`${forma}-${ancho}`] = m
      }
    }
  } finally {
    hilo.terminate()
  }
  return { medidas, ...(fallo ? { fallo } : {}) }
}
