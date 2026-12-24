import { useState } from 'react'
import type { MedidaDibujo, ResultadoDibujo } from '../lib/pruebaDibujo.worker'
import { registrar } from '../lib/registro'

const redondeo = (m: MedidaDibujo | null) => (m ? { hilo: Math.round(m.hilo * 100) / 100, imagenes: Math.round(m.imagenes) } : null)
const texto = (m: MedidaDibujo | null) => (m ? `${m.hilo.toFixed(2).replace('.', ',')} ms, ${Math.round(m.imagenes)} imágenes por segundo` : 'No se ha podido')

/** La misma escena con WebGL y con WebGPU (v0.134.0): el resultado queda en el registro, para decidir con qué dibujar */
export function PruebaDibujo() {
  const [estado, setEstado] = useState<'nada' | 'midiendo' | ResultadoDibujo>('nada')
  const medir = () => {
    setEstado('midiendo')
    const w = new Worker(new URL('../lib/pruebaDibujo.worker.ts', import.meta.url), { type: 'module' })
    const acaba = (r: ResultadoDibujo) => {
      clearTimeout(tope)
      w.terminate()
      registrar('info', 'Prueba de dibujo', { webgl: redondeo(r.webgl), webgpu: redondeo(r.webgpu), grabado: redondeo(r.webgpuGrabado), ...(r.fallo ? { fallo: r.fallo } : {}) })
      setEstado(r)
    }
    const nada = (fallo: string) => acaba({ webgl: null, webgpu: null, webgpuGrabado: null, fallo })
    const tope = setTimeout(() => nada('no contesta'), 40_000)
    w.onmessage = (e: MessageEvent<ResultadoDibujo>) => acaba(e.data)
    w.onerror = (e) => nada(e.message || 'no arranca')
    w.postMessage(0)
  }
  const r = typeof estado === 'object' ? estado : null
  return (
    <>
      <div className="lista mt-6">
        <button className="fila text-acento dark:text-acento-oscuro" disabled={estado === 'midiendo'} onClick={medir}>
          {estado === 'midiendo' ? 'Midiendo…' : 'Medir el dibujo (WebGL y WebGPU)'}
        </button>
        {r &&
          (
            [
              ['WebGL', r.webgl],
              ['WebGPU', r.webgpu],
              ['WebGPU con las órdenes grabadas', r.webgpuGrabado],
            ] as const
          ).map(([nombre, m]) => (
            <div key={nombre}>
              <div className="separador" />
              <div className="fila justify-between gap-3">
                <span>{nombre}</span>
                <span className="text-right text-zinc-500">{texto(m)}</span>
              </div>
            </div>
          ))}
      </div>
      <p className="pie-grupo">Dibuja la misma escena de las dos formas para saber cuál da menos trabajo a este iPhone. Tarda unos diez segundos y el resultado queda en el registro.</p>
    </>
  )
}
