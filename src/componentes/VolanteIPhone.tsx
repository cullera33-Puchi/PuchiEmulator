/** El iPhone como volante (v0.160.0, petición del usuario): el ajuste de cada juego y su conexión con la partida. */
import { useEffect, useRef, type RefObject } from 'react'
import { useAjustes } from '../lib/ajustes'
import { botonesPedal, cambiarMandoJuego, mandoDe } from '../lib/mandoJuego'
import { mandoConectado, nombreEnConsola } from '../lib/mandoFisico'
import { registrar } from '../lib/registro'
import type { Sistema } from '../lib/sistemas'
import type { NombreBoton } from '../emulador/botones'
import type { Sesion } from '../emulador/sesion'
import { GRADOS_VOLANTE, pedirMovimiento, volante } from '../emulador/volante'
import { Interruptor, Segmentado } from './Interfaz'

const MS_MEDIR = 4000
/** Los toques en los que Safari deja preguntar */
const TOQUES = ['touchend', 'click'] as const
/** Cómo se centra con el mando, una vez cada vez que se abre la app (v0.161.0) */
let explicado = false

/** Con el juego en marcha, lleva el giro del iPhone a la palanca izquierda. El permiso se pide aquí o al primer toque */
export function useVolante(sesion: RefObject<Sesion | null>, activo: boolean, grados: number, avisar: (texto: string) => void): void {
  const tope = useRef(grados)
  const decir = useRef(avisar)
  useEffect(() => {
    tope.current = grados
    decir.current = avisar
  })
  useEffect(() => {
    if (!activo) return
    let vivo = true
    let medir = 0
    let dicho = false
    const alGirar = () => sesion.current?.ponerVolante(volante.valor(tope.current))
    const dejarDeEscuchar = volante.escuchar(alGirar)
    const sinEsperar = () => TOQUES.forEach((t) => document.removeEventListener(t, probar, true))
    const probar = async () => {
      const permiso = await pedirMovimiento()
      if (!vivo) return
      if (permiso === 'falta-tocar') {
        if (!dicho) decir.current('Toca la pantalla para usar el iPhone como volante')
        dicho = true
        TOQUES.forEach((t) => document.addEventListener(t, probar, true))
        return
      }
      sinEsperar()
      if (permiso === 'si') {
        volante.encender()
        if (!explicado && mandoConectado()) {
          explicado = true
          decir.current('Volante puesto. Para centrarlo con el mando: Select y el gatillo izquierdo')
        }
        medir = window.setTimeout(() => {
          registrar('info', 'Volante con el iPhone', { grados: tope.current, lecturasSeg: Math.round(volante.lecturas / (MS_MEDIR / 1000)), filtrada: volante.filtrada })
          if (!volante.lecturas) decir.current('El iPhone no está dando su movimiento: el volante no funciona')
        }, MS_MEDIR)
      } else {
        registrar('aviso', 'Volante con el iPhone', { permiso })
        decir.current(permiso === 'no' ? 'Sin permiso para usar el movimiento no hay volante. Cierra la app del todo, ábrela y acéptalo' : 'Este aparato no da su movimiento: el volante no funciona')
      }
    }
    void probar()
    return () => {
      vivo = false
      clearTimeout(medir)
      sinEsperar()
      dejarDeEscuchar()
      volante.apagar()
      sesion.current?.ponerVolante(null)
    }
  }, [activo, sesion])
}

/** Cuánto se ha girado ahora, para ajustarlo sin salir del menú */
function Indicador({ grados }: { grados: number }) {
  const punto = useRef<HTMLSpanElement>(null)
  const texto = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const pintar = () => {
      const v = volante.valor(grados)
      if (punto.current) punto.current.style.left = `${50 + v * 50}%`
      const g = Math.round(volante.grados)
      if (texto.current) texto.current.textContent = g ? `${Math.abs(g)} grados a la ${g > 0 ? 'derecha' : 'izquierda'}` : 'Recto'
    }
    pintar()
    return volante.escuchar(pintar)
  }, [grados])
  return (
    <div className="fila flex-col items-stretch gap-3 py-3">
      <div className="flex justify-between">
        <span>Ahora</span>
        <span ref={texto} data-testid="volante-ahora" className="text-zinc-500 dark:text-zinc-400" />
      </div>
      <div className="relative mx-2 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" aria-hidden>
        <span className="absolute left-1/2 top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-zinc-400 dark:bg-zinc-500" />
        <span ref={punto} className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-acento dark:bg-acento-oscuro" />
      </div>
    </div>
  )
}

/** El botón de la consola que lleva un pedal */
function BotonPedal({ titulo, sistema, valor, alCambiar }: { titulo: string; sistema: Sistema; valor: NombreBoton; alCambiar: (b: NombreBoton) => void }) {
  return (
    <div className="fila flex-col items-stretch gap-2 py-3">
      <span>{titulo}</span>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={titulo}>
        {botonesPedal(sistema).map((b) => (
          <button
            key={b}
            role="radio"
            aria-checked={b === valor}
            onClick={() => alCambiar(b)}
            className={`h-10 min-w-12 rounded-full px-3 texto-15 font-semibold ${b === valor ? 'bg-acento text-white dark:bg-acento-oscuro' : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'}`}
          >
            {nombreEnConsola(sistema, b)}
          </button>
        ))}
      </div>
    </div>
  )
}

export function VolanteIPhone({ id, sistema }: { id: string; sistema: Sistema }) {
  const m = mandoDe(useAjustes().mandos, id, sistema)
  return (
    <>
      <p className="cabecera-grupo">Volante</p>
      <div className="lista">
        <div className="fila justify-between">
          <span>Girar el iPhone como un volante</span>
          <Interruptor
            etiqueta="Girar el iPhone como un volante"
            activo={m.volante}
            alCambiar={(v) => {
              // En el mismo toque: Safari solo deja preguntar así
              if (v) void pedirMovimiento()
              cambiarMandoJuego(id, { volante: v })
            }}
          />
        </div>
        {m.volante && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Giro completo a los</span>
              <Segmentado etiqueta="Giro completo del volante" valor={m.gradosVolante} opciones={GRADOS_VOLANTE.map((g) => [g, `${g} grados`])} alCambiar={(v) => cambiarMandoJuego(id, { gradosVolante: v })} />
            </div>
            <div className="separador" />
            <Indicador grados={m.gradosVolante} />
            <div className="separador" />
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => volante.centrar()}>
              Centrar con la postura de ahora
            </button>
            <div className="separador" />
            <div className="fila justify-between">
              <span>Botones para conducir</span>
              <Interruptor etiqueta="Botones para conducir" activo={m.conducir} alCambiar={(v) => cambiarMandoJuego(id, { conducir: v })} />
            </div>
            {m.conducir && (
              <>
                <div className="separador" />
                {/* El mismo botón no puede ir en los dos pedales: si se elige el del otro, se cambian */}
                <BotonPedal titulo="Acelerar con" sistema={sistema} valor={m.acelerar} alCambiar={(b) => cambiarMandoJuego(id, { acelerar: b, frenar: b === m.frenar ? m.acelerar : m.frenar })} />
                <div className="separador" />
                <BotonPedal titulo="Frenar con" sistema={sistema} valor={m.frenar} alCambiar={(b) => cambiarMandoJuego(id, { frenar: b, acelerar: b === m.acelerar ? m.frenar : m.acelerar })} />
              </>
            )}
          </>
        )}
      </div>
      <p className="pie-grupo mb-4">
        Para los juegos de coches, solo en este juego. Sujeta el iPhone en horizontal, levantado frente a ti, y gíralo a los lados: hace de palanca izquierda. Si mueves la palanca, manda ella. Con un mando puesto{sistema === 'ps2' && ', los gatillos aceleran y frenan según lo que los aprietes, y'} Select con el gatillo izquierdo lo centra. Con menos grados gira antes; con más, es más fino.
        {m.volante && ' Los botones para conducir salen en horizontal: el freno grande a la izquierda, el acelerador a la derecha y los demás, pequeños. Se mueven y se cambian de tamaño como los de siempre, y se guardan aparte.'} Si la pantalla se te da la vuelta, bloquea la orientación del iPhone y usa «Girar la pantalla» (Menú, Pantalla).
      </p>
    </>
  )
}
