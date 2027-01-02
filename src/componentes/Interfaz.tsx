/**
 * Piezas comunes de la interfaz (guía de usabilidad, apartados 6 y 9): avisos con «Deshacer»,
 * confirmaciones como hoja de acciones y hojas que suben desde abajo y se cierran arrastrando.
 */
import { usandoMando, useUsoMando } from '../lib/usoMando'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { registrar } from '../lib/registro'
import { seguirTeclado } from '../lib/teclado'

interface Aviso {
  id: number
  texto: string
  accion?: Accion
}

/** Botón del aviso: «Deshacer» (4 s) u otro, como «Actualizar» (12 s) */
export interface Accion {
  texto?: string
  fn: () => void
}

interface Pregunta {
  titulo: string
  mensaje?: string
  destructivo?: boolean
}

interface Confirmacion extends Pregunta {
  opciones: string[]
  primera?: boolean
  /** El índice de la opción, o null con «Cancelar» o tocando fuera */
  resolver: (cual: number | null) => void
}

interface ValorInterfaz {
  avisar: (texto: string, accion?: Accion) => void
  confirmar: (o: Pregunta & { aceptar: string }) => Promise<boolean>
  /** Elegir entre varias (v0.94.1), en la misma hoja: el índice de la elegida o null */
  elegir: (o: Pregunta & { opciones: string[]; /** El mando empieza en la primera, para lo que no cambia nada con una A de más. Si no, en «Cancelar» */ primera?: boolean }) => Promise<number | null>
  /** Quita el aviso que haya en pantalla (v0.46.0) */
  quitarAviso: () => void
  /** Si hay un aviso con un botón a la vista (v0.137.0): uno que sale solo no puede quitar el «Deshacer» de otro */
  hayAvisoConBoton: () => boolean
}

const Contexto = createContext<ValorInterfaz | null>(null)

export function useInterfaz(): ValorInterfaz {
  const v = useContext(Contexto)
  if (!v) throw new Error('useInterfaz fuera de ProveedorInterfaz')
  return v
}

/** Guardia contra toques fantasma: iOS repite a veces el toque que abre una hoja (guía 6.1). */
const GUARDIA_MS = 450

export function ProveedorInterfaz({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)
  const conMando = useUsoMando().enUso
  const temporizador = useRef(0)
  const conBoton = useRef(false)
  const abiertaDesde = useRef(0)

  const avisar = useCallback((texto: string, accion?: Accion) => {
    clearTimeout(temporizador.current)
    setAviso({ id: Date.now(), texto, accion })
    conBoton.current = !!accion
    // Con el mando se tarda más en llegar
    const ms = accion && accion.texto && accion.texto !== 'Deshacer' ? 12000 : accion && usandoMando() ? 8000 : 4000
    temporizador.current = window.setTimeout(() => {
      conBoton.current = false
      setAviso(null)
    }, ms)
  }, [])

  const quitarAviso = useCallback(() => {
    clearTimeout(temporizador.current)
    conBoton.current = false
    setAviso(null)
  }, [])
  const hayAvisoConBoton = useCallback(() => conBoton.current, [])

  const elegir = useCallback(
    (o: Pregunta & { opciones: string[]; primera?: boolean }) =>
      new Promise<number | null>((resolver) => {
        abiertaDesde.current = Date.now()
        setConfirmacion({ ...o, resolver })
      }),
    [],
  )
  const confirmar = useCallback(async ({ aceptar, ...o }: Pregunta & { aceptar: string }) => (await elegir({ ...o, opciones: [aceptar] })) === 0, [elegir])

  // El mismo objeto siempre (v0.43.2): si no, cada aviso que salía o se iba redibujaba todo el juego
  const valor = useMemo(() => ({ avisar, confirmar, elegir, quitarAviso, hayAvisoConBoton }), [avisar, confirmar, elegir, quitarAviso, hayAvisoConBoton])

  const responder = (cual: number | null) => {
    if (Date.now() - abiertaDesde.current < GUARDIA_MS) return
    confirmacion?.resolver(cual)
    setConfirmacion(null)
  }

  return (
    <Contexto.Provider value={valor}>
      {children}
      {aviso &&
        createPortal(
          <div
            key={aviso.id}
            role="status"
            className={`aviso velo fixed inset-x-4 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-zinc-800/90 px-4 py-3 texto-15 text-white shadow-lg backdrop-blur-xl ${aviso.accion ? 'justify-between' : 'pointer-events-none justify-center text-center'}`}
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}
          >
            <span>{aviso.texto}</span>
            {aviso.accion && (
              <button
                data-accion-aviso=""
                className="flex shrink-0 items-center gap-2 font-semibold text-[#0a84ff]"
                onClick={() => {
                  // Antes que su función, que puede poner otro
                  quitarAviso()
                  aviso.accion?.fn()
                }}
              >
                {conMando && <span className="rounded-md bg-white/15 px-1.5 py-0.5 texto-12 text-white">Select</span>}
                {aviso.accion.texto ?? 'Deshacer'}
              </button>
            )}
          </div>,
          document.body,
        )}
      {confirmacion &&
        createPortal(
          <div
            className="velo fixed inset-0 z-50 flex items-end bg-black/40 px-2"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 8px)' }}
            role="alertdialog"
            aria-label={confirmacion.titulo}
            data-varias={confirmacion.primera || undefined}
            onClick={(e) => e.target === e.currentTarget && responder(null)}
          >
            <div className="hoja mx-auto w-full max-w-lg">
              <div className="max-h-[calc(100dvh-160px)] overflow-y-auto overscroll-contain rounded-[14px] bg-white/95 text-center backdrop-blur-xl dark:bg-zinc-800/95">
                <div className="px-4 py-3.5">
                  <p className="texto-13 font-semibold text-zinc-500">{confirmacion.titulo}</p>
                  {confirmacion.mensaje && <p className="mt-1 texto-13 text-zinc-500">{confirmacion.mensaje}</p>}
                </div>
                {confirmacion.opciones.map((o, i) => (
                  <button
                    key={o}
                    className={`h-14 w-full border-t border-zinc-200 texto-20 dark:border-zinc-700 ${confirmacion.destructivo ? 'text-red-600 dark:text-red-500' : 'text-acento dark:text-acento-oscuro'}`}
                    onClick={() => responder(i)}
                  >
                    {o}
                  </button>
                ))}
              </div>
              <button className="mt-2 h-14 w-full rounded-[14px] bg-white texto-20 font-semibold text-acento dark:bg-zinc-800 dark:text-acento-oscuro" onClick={() => responder(null)}>
                Cancelar
              </button>
            </div>
          </div>,
          document.body,
        )}
    </Contexto.Provider>
  )
}

/**
 * Hoja que sube desde abajo. Se cierra tocando el fondo o arrastrando hacia abajo (más de 110 px o
 * con un lanzamiento rápido) desde el asa o desde el contenido cuando está arriba del todo.
 */
export function Hoja({ abierta, alCerrar, titulo, oscura, ancha, clase = '', children }: { abierta: boolean; /** Para la capa: en el ordenador, «telon» la hace de toda la pantalla (v0.225.0) */ clase?: string; alCerrar: () => void; titulo?: string; oscura?: boolean; /** Más ancha con el iPhone en horizontal (v0.95.0) */ ancha?: boolean; children: ReactNode }) {
  const abiertaDesde = useRef(0)
  const capa = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const velo = useRef<HTMLDivElement>(null)
  const alCerrarRef = useRef(alCerrar)
  alCerrarRef.current = alCerrar

  useEffect(() => {
    if (abierta) abiertaDesde.current = Date.now()
  }, [abierta])

  // Arrastre con eventos táctiles nativos: así se puede cancelar el desplazamiento de iOS
  useEffect(() => {
    const el = panel.current
    if (!abierta || !el) return
    let inicioY = 0
    let ultimaY = 0
    let ultimaT = 0
    let velocidad = 0
    let arrastrando = false
    let posible = false
    const mover = (dy: number) => {
      el.style.transform = `translate3d(0, ${Math.max(0, dy)}px, 0)`
      if (velo.current) velo.current.style.opacity = String(Math.max(0.2, 1 - dy / 500))
    }
    const alEmpezar = (e: TouchEvent) => {
      if (e.touches.length !== 1) return
      const t = e.touches[0]
      const desdeCampo = (e.target as HTMLElement).closest('input, textarea')
      posible = !desdeCampo && el.scrollTop <= 0
      arrastrando = false
      inicioY = ultimaY = t.clientY
      ultimaT = e.timeStamp
      velocidad = 0
    }
    const alMover = (e: TouchEvent) => {
      if (!posible) return
      const y = e.touches[0].clientY
      const dy = y - inicioY
      if (!arrastrando) {
        if (dy > 8 && el.scrollTop <= 0) {
          arrastrando = true
          el.style.transition = 'none'
        } else if (dy < -4) {
          posible = false
          return
        } else return
      }
      e.preventDefault()
      const dt = e.timeStamp - ultimaT
      if (dt > 0) velocidad = 0.6 * ((y - ultimaY) / dt) + 0.4 * velocidad
      ultimaY = y
      ultimaT = e.timeStamp
      mover(dy)
    }
    const alSoltar = (e: TouchEvent) => {
      if (!arrastrando) return
      arrastrando = false
      const dy = ultimaY - inicioY
      // Dedo parado antes de soltar: sin velocidad (guía 4.3)
      const v = e.timeStamp - ultimaT > 80 ? 0 : velocidad
      el.style.transition = ''
      if (dy > 110 || (v > 0.4 && dy > 30)) {
        el.style.transform = 'translate3d(0, 100%, 0)'
        registrar('info', 'Hoja cerrada arrastrando')
        window.setTimeout(() => {
          alCerrarRef.current()
          // Una hoja ocupada no se deja cerrar (v0.220.0): vuelve a su sitio, que si no quedaba el fondo oscuro y nada más
          window.setTimeout(() => {
            if (!el.isConnected || arrastrando) return
            el.style.transform = ''
            if (velo.current) velo.current.style.opacity = ''
          }, 60)
        }, 200)
      } else {
        el.style.transform = ''
        if (velo.current) velo.current.style.opacity = ''
      }
    }
    el.addEventListener('touchstart', alEmpezar, { passive: true })
    el.addEventListener('touchmove', alMover, { passive: false })
    el.addEventListener('touchend', alSoltar)
    el.addEventListener('touchcancel', alSoltar)
    return () => {
      el.removeEventListener('touchstart', alEmpezar)
      el.removeEventListener('touchmove', alMover)
      el.removeEventListener('touchend', alSoltar)
      el.removeEventListener('touchcancel', alSoltar)
    }
  }, [abierta])

  useEffect(() => {
    if (abierta && capa.current && panel.current) return seguirTeclado(capa.current, panel.current)
  }, [abierta])

  if (!abierta) return null
  return createPortal(
    <div ref={capa} className={`hoja-capa fixed inset-0 z-40 flex items-end ${clase}`} data-theme={oscura ? 'dark' : undefined}>
      <div
        ref={velo}
        className="velo absolute inset-0 bg-black/40 transition-opacity"
        onClick={() => {
          if (Date.now() - abiertaDesde.current > GUARDIA_MS) alCerrar()
          else registrar('info', 'Toque en el fondo ignorado (guardia)')
        }}
      />
      <div
        ref={panel}
        role="dialog"
        aria-label={titulo}
        className={`hoja ${ancha ? 'ancha' : ''} relative mx-auto max-h-[85dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl bg-[#F2F2F7] px-4 pt-2 text-zinc-900 transition-transform duration-500 dark:bg-zinc-950 dark:text-zinc-100`}
        style={{ transitionTimingFunction: 'cubic-bezier(.32,.72,0,1)' }}
      >
        <div className="mx-auto mb-2 h-[5px] w-9 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        {titulo && <p className="mb-3 truncate px-2 text-center texto-17 font-semibold">{titulo}</p>}
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** Interruptor al estilo iOS. */
export function Interruptor({ activo, alCambiar, etiqueta, desactivado }: { activo: boolean; alCambiar: (v: boolean) => void; etiqueta: string; desactivado?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={activo}
      aria-label={etiqueta}
      disabled={desactivado}
      onClick={() => alCambiar(!activo)}
      className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors disabled:opacity-50 ${activo ? 'bg-[#34C759]' : 'bg-zinc-300 dark:bg-zinc-700'}`}
    >
      <span className={`absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow transition-transform ${activo ? 'translate-x-5' : ''}`} />
    </button>
  )
}

/** Control segmentado al estilo iOS. */
export function Segmentado<T extends string | number>({ valor, opciones, alCambiar, etiqueta, soloA }: { valor: T; opciones: [T, string][]; alCambiar: (v: T) => void; etiqueta: string; /** Con el mando, a los lados solo se marca y la A elige */ soloA?: boolean }) {
  return (
    <div role="radiogroup" aria-label={etiqueta} data-solo-a={soloA ? '' : undefined} className="grid rounded-[9px] bg-zinc-200/80 p-0.5 dark:bg-zinc-800" style={{ gridTemplateColumns: `repeat(${opciones.length}, 1fr)` }}>
      {opciones.map(([v, texto]) => (
        <button
          key={String(v)}
          role="radio"
          aria-checked={v === valor}
          onClick={() => alCambiar(v)}
          className={`rounded-[7px] py-1.5 texto-13 font-medium ${v === valor ? 'bg-white shadow-sm dark:bg-zinc-600' : 'text-zinc-600 dark:text-zinc-300'}`}
        >
          {texto}
        </button>
      ))}
    </div>
  )
}
