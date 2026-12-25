import { useState } from 'react'
import { FILTROS } from '../lib/filtrosPrueba'
import type { Escena, MedidaDibujo, MedidasDibujo, Orden, ResultadoDibujo } from '../lib/pruebaDibujo.worker'
import { registrar } from '../lib/registro'

const FILAS: [Escena, string][] = [
  ['dibujos', '800 dibujos'],
  ['destinos', 'Con 40 cambios de destino'],
  ['capas', 'Con 12 capas a toda pantalla'],
]
const MODOS = [
  ['nada', 'Sin mejorar'],
  ['bordes', 'Bordes suaves'],
  ['fsr', 'Bordes y FSR'],
] as const
/** Lo que cambia entre un dibujo y el siguiente (v0.149.0) */
const CAMBIOS: [Orden, string][] = [
  ['nada', 'Nada'],
  ['bloque', 'Parámetros, en bloque'],
  ['sueltos', 'Parámetros, sueltos'],
  ['textura', 'La textura'],
  ['programa', 'El programa'],
]
const dos = (n: number) => Math.round(n * 100) / 100
/** Al registro, por escena: ms en dar las órdenes, en entregar la imagen y de una imagen a otra */
const corto = (m: MedidasDibujo | null) => (m ? Object.fromEntries(FILAS.map(([e]) => [e, [dos(m[e].manda), dos(m[e].entrega), dos(m[e].total)]])) : null)
const deOrdenes = (m: Record<Orden, MedidaDibujo> | null) => m && Object.fromEntries(Object.entries(m).map(([o, x]) => [o, [dos(x.manda), dos(x.entrega), dos(x.total)]]))
const total = (m: MedidasDibujo | null, e: Escena) => (m ? `${m[e].total.toFixed(1).replace('.', ',')} ms` : 'no se ha podido')

/** La misma escena con WebGL y con WebGPU (v0.134.0): el resultado queda en el registro, para decidir con qué dibujar y qué quitar */
export function PruebaDibujo() {
  const [estado, setEstado] = useState<'nada' | 'midiendo' | ResultadoDibujo>('nada')
  const medir = () => {
    setEstado('midiendo')
    const w = new Worker(new URL('../lib/pruebaDibujo.worker.ts', import.meta.url), { type: 'module' })
    const acaba = (r: ResultadoDibujo) => {
      clearTimeout(tope)
      w.terminate()
      registrar('info', 'Prueba de dibujo', { webgl: corto(r.webgl), webgpu: corto(r.webgpu), filtros: r.filtros && Object.fromEntries(FILTROS.map(([x, modo], i) => [`x${x}-${MODOS[modo][0]}`, dos(r.filtros![i])])), ordenes: deOrdenes(r.ordenes), ...(r.fallo ? { fallo: r.fallo } : {}) })
      setEstado(r)
    }
    const nada = (fallo: string) => acaba({ webgl: null, webgpu: null, filtros: null, ordenes: null, fallo })
    const tope = setTimeout(() => nada('no contesta'), 60_000)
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
          FILAS.map(([escena, nombre]) => (
            <div key={escena}>
              <div className="separador" />
              <div className="fila justify-between gap-3">
                <span>{nombre}</span>
                <span className="shrink-0 text-right text-zinc-500">
                  <span className="block">WebGL, {total(r.webgl, escena)}</span>
                  <span className="block">WebGPU, {total(r.webgpu, escena)}</span>
                </span>
              </div>
            </div>
          ))}
        {r?.filtros &&
          [1, 1.5].map((x) => (
            <div key={x}>
              <div className="separador" />
              <div className="fila justify-between gap-3">
                <span>Mejorar imagen, a x{String(x).replace('.', ',')}</span>
                <span className="shrink-0 text-right text-zinc-500">
                  {FILTROS.map(([f, modo], i) => f === x && <span key={i} className="block">{MODOS[modo][1]}, {r.filtros![i].toFixed(1).replace('.', ',')} ms</span>)}
                </span>
              </div>
            </div>
          ))}
        {r?.ordenes && (
          <>
            <div className="separador" />
            <div className="fila justify-between gap-3">
              <span>Lo que cambia en cada dibujo</span>
              <span className="shrink-0 text-right text-zinc-500">
                {CAMBIOS.map(([o, nombre]) => (
                  <span key={o} className="block">
                    {nombre}, {r.ordenes![o].total.toFixed(1).replace('.', ',')} ms
                  </span>
                ))}
              </span>
            </div>
          </>
        )}
      </div>
      <p className="pie-grupo">Dibuja la misma escena de las dos formas y dice lo que tarda cada imagen, para saber qué da más trabajo a este iPhone, y lo que cuesta «Mejorar imagen». Tarda unos veinticinco segundos y el resultado queda en el registro.</p>
    </>
  )
}
