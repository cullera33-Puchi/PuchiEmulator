/**
 * Mando que tapa la pantalla (v0.52.0, para el GameSir Pocket Taco): el interruptor y el ajuste de dónde
 * empieza el mando. Va en Ajustes, Mando, y en el menú del juego, Mando, para cambiar rápido de un mando a
 * otro. El ajuste se hace con el mando puesto: se arrastra una línea hasta su borde de arriba. Los botones
 * van arriba, porque abajo los tapa el mando.
 */
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { cambiarAjustes, useAjustes } from '../lib/ajustes'
import { registrar } from '../lib/registro'
import { fraccionDeLimite, limiteTapaPx } from '../lib/tapa'
import { Interruptor } from './Interfaz'

function AjusteZona({ fraccion, alGuardar, alCancelar }: { fraccion: number | undefined; alGuardar: (f: number) => void; alCancelar: () => void }) {
  const [y, setY] = useState(() => limiteTapaPx(fraccion))
  const mover = (e: React.PointerEvent) => {
    if (e.buttons === 0 && e.type === 'pointermove') return
    setY(Math.round(e.clientY))
  }
  return createPortal(
    <div
      className="fixed inset-0 z-[60] touch-none select-none bg-black text-white"
      role="dialog"
      aria-label="Ajustar la zona tapada"
      data-testid="ajuste-tapa"
      onPointerDown={(e) => {
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // sin captura: vale igual
        }
        mover(e)
      }}
      onPointerMove={mover}
    >
      {/* Lo que queda libre, en el color de la imagen, y lo que tapa el mando, rayado */}
      <div className="absolute inset-x-0 top-0 bg-zinc-700" style={{ height: y }} />
      <div className="absolute inset-x-0 bottom-0 bg-[repeating-linear-gradient(45deg,#27272a_0,#27272a_10px,#18181b_10px,#18181b_20px)]" style={{ top: y }} />
      <div className="absolute inset-x-0 h-1 bg-acento" style={{ top: y - 2 }} data-testid="linea-tapa" />
      <div className="absolute inset-x-0 px-4 text-center" style={{ top: 'calc(env(safe-area-inset-top) + 20px)' }}>
        <p className="text-[17px] font-semibold">Zona que tapa el mando</p>
        <p className="mt-1 text-[15px] text-zinc-300">Pon el mando y arrastra la línea hasta su borde de arriba.</p>
        <div className="mt-4 flex justify-center gap-3" onPointerDown={(e) => e.stopPropagation()}>
          <button className="rounded-full bg-zinc-600 px-5 py-2 text-[17px]" onClick={alCancelar}>
            Cancelar
          </button>
          <button className="rounded-full bg-acento px-5 py-2 text-[17px] font-semibold text-white" onClick={() => alGuardar(fraccionDeLimite(y))}>
            Guardar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function MandoQueTapa() {
  const a = useAjustes()
  const fisico = a.mandoFisico ?? { porEtiqueta: false, ocultarBotones: true }
  const [ajustando, setAjustando] = useState(false)
  const cambiar = (c: Partial<typeof fisico>) => cambiarAjustes({ mandoFisico: { ...fisico, ...c } })
  return (
    <>
      <div className="fila justify-between">
        <span>Mando que tapa la pantalla</span>
        <Interruptor
          etiqueta="Mando que tapa la parte de abajo de la pantalla"
          activo={!!fisico.tapa}
          alCambiar={(v) => {
            cambiar({ tapa: v })
            registrar('info', 'Mando que tapa la pantalla', { activo: v })
          }}
        />
      </div>
      {fisico.tapa && (
        <>
          <div className="separador" />
          <button className="fila justify-between text-acento dark:text-acento-oscuro" onClick={() => setAjustando(true)}>
            <span>Ajustar la zona tapada</span>
            {fisico.limiteTapa === undefined && <span className="text-[15px] text-zinc-500">Sin ajustar</span>}
          </button>
        </>
      )}
      {ajustando && (
        <AjusteZona
          fraccion={fisico.limiteTapa}
          alCancelar={() => setAjustando(false)}
          alGuardar={(f) => {
            cambiar({ limiteTapa: f })
            registrar('info', 'Zona tapada por el mando ajustada', { fraccion: f })
            setAjustando(false)
          }}
        />
      )}
    </>
  )
}

/** Lo que se explica debajo */
export const TEXTO_TAPA =
  'Mando que tapa la pantalla: para los mandos que se enganchan abajo del iPhone, como el GameSir Pocket Taco. En vertical, la imagen ocupa a todo lo ancho lo que queda libre entre la isla y el mando, sin los botones de la pantalla; el menú se abre con el botón de la esquina de la imagen o con Select y Start. Ajusta una vez la zona tapada con el mando puesto.'
