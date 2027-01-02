/**
 * Qué hace cada botón del mando Bluetooth o USB (v0.91.0): para todos los juegos de una consola o solo para uno. Un botón
 * puede hacer de otro de la consola, con turbo o sin él, o algo de la app (menú, avance rápido…).
 *
 * Desde la v0.95.0, con el mando dibujado y lo que hace cada botón a su lado: el que se pulsa en el mando se ilumina y se
 * elige para cambiarlo (`data-elige-boton` en `navegarMando.ts`). Dentro de un juego y también en Ajustes, por consola.
 */
import { useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cambiarAjustes, leerAjustes, useAjustes } from '../lib/ajustes'
import { CAMBIABLES, DE_CONDUCIR, DE_NINTENDO, destinosDe, deSiempre, loFijo, modeloDe, nombreFisico, repartoBase, repartoDe, textoDestino, type Destino, type Reparto } from '../lib/mandoFisico'
import { cambiarMandoJuego, mandoDe } from '../lib/mandoJuego'
import { registrar } from '../lib/registro'
import { DEL_ORDENADOR, EN_ORDENADOR, SIN_RAPIDOS } from '../lib/ordenador'
import { CONSOLAS, CONSOLAS_APP, CONSOLAS_ORDENADOR, consolaDe, SISTEMAS, type Consola, type Sistema } from '../lib/sistemas'
import { Glifo } from './AyudaMando'
import { DibujoMando, useEstadoMando } from './DibujoMando'
import { Hoja, Segmentado } from './Interfaz'

const hay = (r?: Reparto) => !!r && Object.keys(r).length > 0

/** Los de cada lado, de arriba abajo; los que no son un número no se cambian */
const IZQUIERDA = [6, 4, 'izquierda', 10, 'cruceta'] as const
const DERECHA = [7, 5, 3, 2, 1, 0, 'derecha', 11] as const
const NOMBRE_FIJO = { izquierda: 'Palanca izquierda', derecha: 'Palanca derecha', cruceta: 'Cruceta' } as const
const SIGNO_FIJO = { izquierda: '◉', derecha: '◉', cruceta: '✚' } as const

/** El mando con lo que hace cada botón. Sin `id`, lo de todos los juegos de la consola (Ajustes) */
function Esquema({ id, sistema }: { id?: string; sistema: Sistema }) {
  const a = useAjustes()
  const consola = consolaDe(sistema)
  const m = mandoDe(a.mandos, id ?? '', sistema)
  const modelo = modeloDe(a.mandoFisico?.modelo)
  const estado = useEstadoMando()
  const propio = id ? a.mandos[id]?.reparto : undefined
  const deConsola = a.mandoFisico?.repartos?.[consola]
  const [elegido, setElegido] = useState<number | null>(null)
  const [ambito, setAmbito] = useState<'consola' | 'juego'>(hay(propio) ? 'juego' : 'consola')
  const zona = useRef<HTMLDivElement>(null)

  const guardado = ambito === 'juego' ? propio : deConsola
  // En «todos», lo que vale sin lo propio del juego
  const vale = repartoDe(ambito === 'juego' ? a : { ...a, mandos: id ? { ...a.mandos, [id]: { ...a.mandos[id], reparto: undefined } } : a.mandos }, id, sistema, modelo)
  const base = repartoBase(sistema, m, modelo)
  const porEtiqueta = !!a.mandoFisico?.porEtiqueta && DE_NINTENDO.has(sistema)
  const normal = (i: number) => (base[i] ? textoDestino(sistema, base[i], m) : deSiempre(sistema, i, m, porEtiqueta))
  // Los gatillos de acelerador y freno (v0.131.0) no se cambian aquí: se quitan con su interruptor
  const conducir = (i: number) => (m.gatillos ? DE_CONDUCIR[i] : undefined)
  const hace = (i: number) => (vale[i] ? textoDestino(sistema, vale[i], m) : normal(i))
  const fijo = loFijo(sistema, m)

  // Pulsar un botón en el mando lo elige (v0.95.0)
  useEffect(() => {
    const e = zona.current
    if (!e) return
    const elegir = (ev: Event) => {
      const i = (ev as CustomEvent<number>).detail
      if ((CAMBIABLES as readonly number[]).includes(i) && !(m.gatillos && DE_CONDUCIR[i])) setElegido(i)
    }
    e.addEventListener('boton-mando', elegir)
    return () => e.removeEventListener('boton-mando', elegir)
  }, [m.gatillos])

  const guardar = (r: Reparto) => {
    if (ambito === 'juego' && id) cambiarMandoJuego(id, { reparto: r })
    else {
      const fisico = leerAjustes().mandoFisico
      cambiarAjustes({ mandoFisico: { ...fisico, repartos: { ...fisico.repartos, [consola]: r } } })
    }
  }
  const poner = (i: number, d: Destino | undefined) => {
    const r: Reparto = { ...guardado }
    if (d === undefined) delete r[i]
    else r[i] = d
    guardar(r)
    registrar('info', 'Botón del mando cambiado', { boton: i, hace: d ?? 'de siempre', para: ambito, consola })
    setElegido(null)
  }

  const fila = (b: number | keyof typeof NOMBRE_FIJO) => {
    if (typeof b !== 'number')
      return (
        <div key={b} className="fila-esquema text-zinc-500" aria-label={`${NOMBRE_FIJO[b]}: ${fijo[b]}`}>
          <span className="glifo-mando fijo">{SIGNO_FIJO[b]}</span>
          <span className="truncate">{fijo[b]}</span>
        </div>
      )
    const fijado = conducir(b)
    if (fijado)
      return (
        <div key={b} className={`fila-esquema text-zinc-500 ${estado.pulsados & (1 << b) ? 'pulsada' : ''}`} aria-label={`${nombreFisico(b, modelo)}: ${fijado}`}>
          <Glifo boton={b} letras={modelo.letras} />
          <span className="truncate">{fijado}</span>
        </div>
      )
    return (
      <button
        key={b}
        className={`fila-esquema cambiable ${estado.pulsados & (1 << b) ? 'pulsada' : ''}`}
        data-ayuda="Cambiar"
        aria-label={`${nombreFisico(b, modelo)}: ${hace(b)}`}
        onClick={() => setElegido(b)}
      >
        <Glifo boton={b} letras={modelo.letras} />
        <span className={`truncate ${guardado?.[b] ? 'font-semibold text-acento dark:text-acento-oscuro' : ''}`}>{hace(b)}</span>
      </button>
    )
  }
  const conEstados = !SISTEMAS[sistema].sinEstados && !(EN_ORDENADOR && SIN_RAPIDOS.includes(sistema))
  const atajos: [number, string][] = [[9, 'menú'], ...(conEstados ? ([[4, 'guardar'], [5, 'cargar']] as [number, string][]) : []), ...((conEstados || !EN_ORDENADOR ? [[7, 'avance rápido']] : []) as [number, string][]), ...((EN_ORDENADOR ? [] : [[6, 'cámara lenta']]) as [number, string][])]
  return (
    <>
      {id && (
        <Segmentado
          etiqueta="Para qué juegos"
          valor={ambito}
          opciones={[
            ['consola', `Todos los de ${CONSOLAS_APP[consola].titulo}`],
            ['juego', 'Solo este juego'],
          ]}
          alCambiar={setAmbito}
        />
      )}
      <div ref={zona} className="esquema-mando" data-testid="reparto-mando" data-elige-boton>
        <div className="lado-izquierdo">{IZQUIERDA.map(fila)}</div>
        <div className="centro">
          <DibujoMando letras={modelo.letras} estado={estado} elegido={elegido} />
          <p className="mt-1 text-center texto-12 text-zinc-500">Pulsa en el mando el botón que quieras cambiar</p>
          <div className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1.5 texto-12 text-zinc-500" data-testid="atajos-mando">
            <span className="flex items-center gap-1">
              Con <Glifo boton={8} letras={modelo.letras} />:
            </span>
            {atajos.map(([b, texto]) => (
              <span key={b} className="flex items-center gap-1">
                <Glifo boton={b} letras={modelo.letras} /> {texto}
              </span>
            ))}
          </div>
        </div>
        <div className="lado-derecho">{DERECHA.filter((b) => b !== 'derecha' || fijo.derecha !== 'Nada').map(fila)}</div>
      </div>
      {hay(guardado) && (
        <div className="lista mt-3">
          <button className="fila text-red-600 dark:text-red-500" onClick={() => guardar({})}>
            Dejarlos como estaban
          </button>
        </div>
      )}
      <p className="pie-grupo mb-4">
        En azul, lo que has cambiado.{id ? ' Lo de «Solo este juego» manda sobre lo de todos.' : ' Dentro de un juego (Menú, Mando) se cambia también solo para él.'} La cruceta, las palancas, Select y Start no se cambian, para que los atajos funcionen siempre.
      </p>
      <Hoja oscura={!!id} ancha abierta={elegido !== null} alCerrar={() => setElegido(null)} titulo={elegido === null ? '' : nombreFisico(elegido, modelo)}>
        {elegido !== null && (
          <>
            <div className="lista">
              <button className="fila justify-between" onClick={() => poner(elegido, undefined)}>
                <span>
                  Lo de siempre<span className="text-zinc-500">: {normal(elegido)}</span>
                </span>
                {!guardado?.[elegido] && <span className="texto-13 text-acento dark:text-acento-oscuro">Puesto</span>}
              </button>
            </div>
            {destinosDe(sistema, m).map((g) => (
              <div key={g.titulo}>
                <p className="cabecera-grupo mt-3">{g.titulo === 'Botones de la consola' ? `Botones de ${SISTEMAS[sistema].nombre}` : g.titulo}</p>
                <div className="flex flex-wrap gap-2">
                  {g.opciones.map(([d, texto]) => (
                    <button key={d} className={`destino-mando ${guardado?.[elegido] === d ? 'puesto' : ''}`} onClick={() => poner(elegido, d)}>
                      {texto}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="h-4" />
          </>
        )}
      </Hoja>
    </>
  )
}

/** Dentro de un juego: la fila y su hoja */
export function BotonesMando({ id, sistema }: { id: string; sistema: Sistema }) {
  const a = useAjustes()
  const [abierta, setAbierta] = useState(false)
  return (
    <>
      <button className="fila justify-between" onClick={() => setAbierta(true)}>
        <span>Qué hace cada botón</span>
        <span className="flex items-center gap-1 texto-15 text-zinc-500">
          {hay(a.mandos[id]?.reparto) ? 'De este juego' : hay(a.mandoFisico?.repartos?.[consolaDe(sistema)]) ? 'Cambiados' : ''}
          <ChevronRight size={18} className="text-zinc-400" />
        </span>
      </button>
      <Hoja oscura ancha abierta={abierta} alCerrar={() => setAbierta(false)} titulo="Qué hace cada botón">
        <Esquema id={id} sistema={sistema} />
      </Hoja>
    </>
  )
}

/** En Ajustes, Mando (v0.95.0): sin abrir ningún juego, eligiendo la consola */
export function BotonesPorConsola() {
  const a = useAjustes()
  const [abierta, setAbierta] = useState(false)
  // En el ordenador, las que se juegan en él y dejan cambiar los botones
  const lista = EN_ORDENADOR ? [...new Set<Consola>([...CONSOLAS, ...CONSOLAS_ORDENADOR])].filter((c) => c !== 'wii' && c !== 'x360' && CONSOLAS_APP[c].sistemas.some((s) => DEL_ORDENADOR.includes(s))) : CONSOLAS.filter((c) => !SISTEMAS[CONSOLAS_APP[c].sistemas[0]].soloOrdenador)
  const [consola, setConsola] = useState<Consola>(EN_ORDENADOR ? 'ps2' : 'gba')
  const cambiadas = lista.filter((c) => hay(a.mandoFisico?.repartos?.[c])).length
  return (
    <>
      <button className="fila justify-between" onClick={() => setAbierta(true)}>
        <span>Qué hace cada botón</span>
        <span className="flex items-center gap-1 texto-15 text-zinc-500">
          {cambiadas ? `Cambiado en ${cambiadas === 1 ? 'una consola' : `${cambiadas} consolas`}` : 'Por consola'}
          <ChevronRight size={18} className="text-zinc-400" />
        </span>
      </button>
      <Hoja ancha abierta={abierta} alCerrar={() => setAbierta(false)} titulo="Qué hace cada botón">
        <div className="sin-barra -mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="radiogroup" aria-label="Consola" data-fila>
          {lista.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={consola === c}
              onClick={() => setConsola(c)}
              className={`min-h-8 shrink-0 rounded-full px-3.5 texto-14 font-medium ${consola === c ? 'bg-acento text-white dark:bg-acento-oscuro' : 'bg-white text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'}`}
            >
              {CONSOLAS_APP[c].titulo}
            </button>
          ))}
        </div>
        <Esquema key={consola} sistema={CONSOLAS_APP[consola].sistemas[0]} />
      </Hoja>
    </>
  )
}
