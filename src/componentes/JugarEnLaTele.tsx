/**
 * Jugar en la tele (v0.83.0): el interruptor, los milisegundos de la imagen y del sonido y la prueba que mide
 * el retraso. Va en Ajustes y en el menú del juego, para ajustarlo mirando la tele.
 */
import { Minus, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fotogramasDeAdelanto } from '../emulador/adelanto'
import { cambiarAjustes, useAjustes } from '../lib/ajustes'
import { plural } from '../lib/formato'
import { leerPulsados } from '../lib/navegarMando'
import { registrar } from '../lib/registro'
import { admiteAdelanto, SISTEMAS, type Sistema } from '../lib/sistemas'
import { desfase, MAX_IMAGEN_MS, MAX_SONIDO_MS, medirRetraso, MS_COMPAS, PULSACIONES, teleDe } from '../lib/tele'
import { Interruptor } from './Interfaz'

/** Un tiempo en milisegundos: deslizador para acercarse y dos botones para afinar de uno en uno */
function AjusteMs({ nombre, valor, maximo, nota, alCambiar }: { nombre: string; valor: number; maximo: number; nota?: string; alCambiar: (ms: number) => void }) {
  const poner = (v: number) => alCambiar(Math.min(maximo, Math.max(0, v)))
  return (
    <div className="fila flex-col items-stretch gap-2 py-3">
      <span className="flex justify-between gap-3">
        <span>{nombre}</span>
        <span className="whitespace-nowrap text-zinc-500 tabular-nums">
          {valor} ms{nota ? `, ${nota}` : ''}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <button className="boton-icono" aria-label={`${nombre}: 1 ms menos`} disabled={valor <= 0} onClick={() => poner(valor - 1)}>
          <Minus size={20} />
        </button>
        <input type="range" min={0} max={maximo} step={1} value={valor} onChange={(e) => poner(Number(e.target.value))} aria-label={`${nombre}, en milisegundos`} className="deslizador min-w-0 flex-1" />
        <button className="boton-icono" aria-label={`${nombre}: 1 ms más`} disabled={valor >= maximo} onClick={() => poner(valor + 1)}>
          <Plus size={20} />
        </button>
      </span>
    </div>
  )
}

export function JugarEnLaTele({ sistema }: { sistema?: Sistema }) {
  const a = useAjustes()
  const tele = teleDe(a)
  const [midiendo, setMidiendo] = useState(false)
  const cambiar = (c: Partial<typeof tele>) => cambiarAjustes({ tele: { ...tele, ...c } })
  // Fuera de un juego no se sabe el ritmo de la consola: casi todas van a unas 60 imágenes por segundo
  const fotogramas = fotogramasDeAdelanto(tele.imagenMs, 1000 / 60)
  const sinAdelanto = sistema !== undefined && !admiteAdelanto(sistema)
  return (
    <>
      <div className="lista">
        <div className="fila justify-between">
          <span>Jugar en la tele</span>
          <Interruptor
            etiqueta="Jugar en la tele"
            activo={tele.activo}
            alCambiar={(activo) => {
              cambiar({ activo })
              registrar('info', 'Jugar en la tele', { activo, imagenMs: tele.imagenMs, sonidoMs: tele.sonidoMs })
            }}
          />
        </div>
        {tele.activo && (
          <>
            <div className="separador" />
            {!sinAdelanto && (
              <>
                <AjusteMs nombre="Adelantar la imagen" valor={tele.imagenMs} maximo={MAX_IMAGEN_MS} nota={plural(fotogramas, 'fotograma', 'fotogramas')} alCambiar={(imagenMs) => cambiar({ imagenMs })} />
                <div className="separador" />
              </>
            )}
            <AjusteMs nombre="Retrasar el sonido" valor={tele.sonidoMs} maximo={MAX_SONIDO_MS} alCambiar={(sonidoMs) => cambiar({ sonidoMs })} />
            {!sinAdelanto && (
              <>
                <div className="separador" />
                <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setMidiendo(true)}>
                  Medir el retraso de la tele
                </button>
              </>
            )}
          </>
        )}
      </div>
      <p className="pie-grupo">
        Duplica la pantalla del iPhone en la tele desde el centro de control y ponlo en horizontal. Con un mando Bluetooth solo se ve el juego, sin botones, y la pantalla no se apaga; Select y Start abren el menú, y al tocar la pantalla vuelven los botones.
      </p>
      {tele.activo && sinAdelanto && (
        <p className="pie-grupo">En {SISTEMAS[sistema!].nombre} no se puede adelantar la imagen: hay que repetir varios fotogramas cada vez que tocas un botón y el iPhone no llega. El resto funciona igual.</p>
      )}
      {tele.activo && !sinAdelanto && (
        <p className="pie-grupo">
          «Adelantar la imagen» compensa lo que tarda la tele: la app calcula los fotogramas siguientes y te enseña ya el que vas a ver. Va de fotograma en fotograma, unos 17 ms. Empieza por lo que diga la medida y baja si ves saltos al pulsar: cuanto más adelanto, más se notan. Vale en Game Boy, Color, Advance, NES, Super Nintendo, Mega Drive, Master System, Game Gear, Neo Geo y PlayStation. El sonido se adelanta con la imagen; retrásalo solo si lo oyes antes de tiempo.
        </p>
      )}
      {tele.activo && !sinAdelanto && (sistema === undefined || sistema === 'psx') && (
        <p className="pie-grupo">
          En PlayStation, cada vez que pulsas un botón se rehacen los fotogramas adelantados. Si el iPhone va justo, la app adelanta algo menos de lo que pides, y si un juego no llega a su velocidad deja de adelantar y te avisa. Si notas parones al pulsar, baja el adelanto.
        </p>
      )}
      {midiendo && (
        <MedirRetraso
          alCerrar={() => setMidiendo(false)}
          alUsar={(ms) => {
            cambiar({ imagenMs: Math.min(MAX_IMAGEN_MS, ms) })
            setMidiendo(false)
          }}
        />
      )}
    </>
  )
}

/** Botones del mando que cuentan como pulsación: los cuatro de la derecha */
const DE_PULSAR = 0b1111

/**
 * La prueba: un anillo que se cierra sobre un círculo cada segundo, y el círculo destella al cerrarse. Se pulsa
 * al ritmo de lo que se ve en la tele.
 */
function MedirRetraso({ alCerrar, alUsar }: { alCerrar: () => void; alUsar: (ms: number) => void }) {
  const anillo = useRef<HTMLDivElement>(null)
  const circulo = useRef<HTMLDivElement>(null)
  const inicio = useRef(0)
  const [desfases, setDesfases] = useState<number[]>([])
  const listo = desfases.length >= PULSACIONES
  const resultado = listo ? medirRetraso(desfases) : null

  useEffect(() => {
    if (listo) return
    inicio.current = performance.now()
    const pulsar = (t: number) => setDesfases((d) => (d.length >= PULSACIONES ? d : [...d, desfase(t, inicio.current)]))
    let antes = -1
    let peticion = 0
    const paso = () => {
      peticion = requestAnimationFrame(paso)
      const ahora = performance.now()
      const fase = ((ahora - inicio.current) % MS_COMPAS) / MS_COMPAS
      if (anillo.current) anillo.current.style.transform = `scale(${3 - 2 * fase})`
      // El destello dura unos 120 ms desde el compás, que es el momento 0 de cada vuelta
      if (circulo.current) circulo.current.style.backgroundColor = fase < 0.12 ? '#fff' : '#3a3a3c'
      let pulsados = 0
      try {
        pulsados = leerPulsados(navigator.getGamepads?.() ?? []) & DE_PULSAR
      } catch {
        // sin mandos
      }
      if (antes >= 0 && pulsados & ~antes) pulsar(ahora)
      antes = pulsados
    }
    peticion = requestAnimationFrame(paso)
    const tocar = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('button')) return
      pulsar(performance.now())
    }
    window.addEventListener('pointerdown', tocar)
    return () => {
      cancelAnimationFrame(peticion)
      window.removeEventListener('pointerdown', tocar)
    }
  }, [listo])

  useEffect(() => {
    if (resultado) registrar('info', 'Retraso de la tele medido', { ms: resultado.ms, regular: resultado.regular })
  }, [listo])

  return createPortal(
    <div
      className="fixed inset-0 z-[60] grid touch-none select-none place-items-center bg-black p-6 text-center text-white"
      // Mientras se mide, el mando es para la prueba y no para las hojas; con el resultado, para sus botones
      role={listo ? 'alertdialog' : 'dialog'}
      data-prueba-mando={listo ? undefined : ''}
      aria-label="Medir el retraso de la tele"
      data-testid="medir-retraso"
      onClick={(e) => {
        if (listo && e.target === e.currentTarget) alCerrar()
      }}
    >
      {!listo ? (
        <div className="flex flex-col items-center">
          <p className="texto-17 font-semibold">Mira la tele y pulsa a la vez que el destello</p>
          <p className="mt-1 max-w-sm texto-15 text-zinc-400">Con el mando o tocando la pantalla. El anillo te marca el ritmo: pulsa justo cuando toca el círculo.</p>
          <div className="relative my-16 size-24">
            <div ref={circulo} className="absolute inset-0 rounded-full bg-[#3a3a3c]" />
            <div ref={anillo} className="absolute inset-0 rounded-full border-4 border-white" />
          </div>
          <p className="texto-15 text-zinc-400 tabular-nums" data-testid="pulsaciones">
            {desfases.length} de {PULSACIONES}
          </p>
          <button className="boton-texto mt-4 py-2" onClick={alCerrar}>
            Cancelar
          </button>
        </div>
      ) : (
        <div className="flex max-w-sm flex-col items-center">
          <p className="texto-34 font-bold tabular-nums">{resultado?.ms ?? 0} ms</p>
          <p className="mt-1 texto-15 text-zinc-400">
            {resultado?.regular ? 'Es lo que tarda en verse en la tele lo que dibuja el iPhone.' : 'Las pulsaciones han sido muy distintas entre sí: mejor repítelo.'}
          </p>
          <button className="boton-lleno mt-6" onClick={() => alUsar(resultado?.ms ?? 0)}>
            Usar {Math.min(MAX_IMAGEN_MS, resultado?.ms ?? 0)} ms
          </button>
          <button className="boton-texto mt-3 py-2" onClick={() => setDesfases([])}>
            Repetir
          </button>
          <button className="boton-texto py-2" onClick={alCerrar}>
            Cancelar
          </button>
        </div>
      )}
    </div>,
    document.body,
  )
}
