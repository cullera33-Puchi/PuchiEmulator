/**
 * Elegir varios juegos a la vez de los de la app y de los de fuera (v0.207.0): para el plan del año y para apuntar los de la app
 * también en el registro de fuera. Se busca por el nombre o por la consola.
 */
import { Check, Search, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { EstadoJuego } from '../lib/almacen'
import { NOMBRE_ESTADO, normalizar } from '../lib/biblioteca'
import type { JuegoExplorado } from '../lib/explorar'
import { esFinal } from '../lib/notaJuego'
import { DatosCortos } from './Critica'
import { Caratula } from './Diario'
import { Segmentado } from './Interfaz'

/** Cuántas filas se ven de una vez: con cientos de juegos, todas tardan en salir */
const TANDA = 40

type Cuales = 'porjugar' | 'fuera' | 'terminados'
const CUALES: [Cuales, string][] = [
  ['porjugar', 'Por jugar'],
  ['fuera', 'De fuera'],
  ['terminados', 'Terminados'],
]
/** Primero lo que ya se está jugando */
const PUESTO: Record<EstadoJuego, number> = { jugando: 0, probando: 1, pendiente: 2, terminado: 3, abandonado: 4 }

interface Props {
  juegos: JuegoExplorado[]
  /** Los que ya están: se ven, pero no se eligen */
  ya?: Set<string>
  textoYa?: string
  caratulas: Map<string, string>
  /** Con «Por jugar», «De fuera» y «Terminados»; sin ello, todos */
  conFiltro?: boolean
  /** Lo que se elige además de los juegos */
  cabecera?: ReactNode
  boton: (elegidos: JuegoExplorado[]) => string
  alAceptar: (elegidos: JuegoExplorado[]) => void | Promise<void>
  /** Añadir uno que no está en ninguna lista, con el nombre buscado */
  alCrear?: (nombre: string) => void | Promise<void>
}

export function ElegirJuegos({ juegos, ya, textoYa, caratulas, conFiltro, cabecera, boton, alAceptar, alCrear }: Props) {
  const [texto, setTexto] = useState('')
  const [cuales, setCuales] = useState<Cuales>('porjugar')
  const [elegidos, setElegidos] = useState<string[]>([])
  const [vistos, setVistos] = useState(TANDA)
  const [ocupado, setOcupado] = useState(false)
  const lista = useMemo(() => {
    const busca = normalizar(texto).split(' ').filter(Boolean)
    return juegos
      .filter((j) => {
        if (busca.length) {
          // Buscando, en todos: con el filtro puesto parecería que no está
          const suyo = normalizar(`${j.nombre} ${j.lugar}`)
          return busca.every((p) => suyo.includes(p))
        }
        if (!conFiltro) return true
        return cuales === 'terminados' ? esFinal(j.estado) : !esFinal(j.estado) && (cuales === 'porjugar' || !j.sistema)
      })
      .sort((a, b) => (conFiltro ? PUESTO[a.estado] - PUESTO[b.estado] : 0) || a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' }))
  }, [juegos, texto, cuales, conFiltro])
  const suyos = elegidos.flatMap((id) => juegos.find((j) => j.id === id) ?? [])
  const nombre = texto.replace(/\s+/g, ' ').trim()
  const hacer = async (que: () => void | Promise<void>) => {
    if (ocupado) return
    setOcupado(true)
    try {
      await que()
    } finally {
      setOcupado(false)
    }
  }
  return (
    <div data-testid="elegir-juegos">
      <label className="mb-3 flex min-h-9 items-center gap-1.5 rounded-[10px] bg-zinc-200/80 px-2 text-zinc-500 dark:bg-zinc-800">
        <Search size={17} className="shrink-0" />
        <input
          type="search"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value)
            setVistos(TANDA)
          }}
          placeholder="Nombre o consola"
          aria-label="Buscar un juego"
          enterKeyHint="search"
          className="h-full min-w-0 flex-1 bg-transparent texto-17 text-black outline-none placeholder:text-zinc-500 dark:text-white [&::-webkit-search-cancel-button]:hidden"
        />
        {texto && (
          <button className="grid size-6 place-items-center rounded-full bg-zinc-400 text-white dark:bg-zinc-600" aria-label="Borrar la búsqueda" onClick={() => setTexto('')}>
            <X size={14} strokeWidth={3} />
          </button>
        )}
      </label>
      {cabecera}
      {conFiltro && !nombre && (
        <div className="mb-3">
          <Segmentado
            etiqueta="Qué juegos"
            valor={cuales}
            opciones={CUALES}
            alCambiar={(c) => {
              setCuales(c)
              setVistos(TANDA)
            }}
          />
        </div>
      )}
      {lista.length > 0 && (
        <div className="lista" role="group" aria-label="Juegos">
          {lista.slice(0, vistos).map((j, i) => {
            const esta = ya?.has(j.id) ?? false
            const puesto = elegidos.includes(j.id)
            return (
              <div key={j.id}>
                {i > 0 && <div className="separador" />}
                <button
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-zinc-100 disabled:opacity-50 dark:active:bg-zinc-800"
                  role="checkbox"
                  aria-checked={esta || puesto}
                  aria-label={j.nombre}
                  disabled={esta}
                  onClick={() => setElegidos((e) => (puesto ? e.filter((x) => x !== j.id) : [...e, j.id]))}
                >
                  <Caratula sistema={j.sistema} plataforma={j.plataforma} imagen={caratulas.get(j.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 texto-16 leading-tight">{j.nombre}</span>
                    <span className="mt-0.5 block truncate texto-12 text-zinc-500">
                      {j.lugar}, {esta && textoYa ? textoYa : NOMBRE_ESTADO[j.estado].toLowerCase()}
                    </span>
                    <DatosCortos critica={j.critica} mia={j.mia} className="mt-1" />
                  </span>
                  <span className={`grid size-6 shrink-0 place-items-center rounded-full ${esta || puesto ? 'bg-acento text-white dark:bg-acento-oscuro' : 'border-[1.5px] border-zinc-300 dark:border-zinc-600'}`} aria-hidden>
                    {(esta || puesto) && <Check size={15} strokeWidth={3} />}
                  </span>
                </button>
              </div>
            )
          })}
          {lista.length > vistos && (
            <>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setVistos((v) => v + TANDA * 2)}>
                Ver más ({lista.length - vistos})
              </button>
            </>
          )}
        </div>
      )}
      {!lista.length && !nombre && <p className="py-6 text-center texto-15 text-zinc-500">No hay ninguno aquí. Mira en las otras listas o búscalo.</p>}
      {!lista.length && nombre && <p className="py-4 text-center texto-15 text-zinc-500">No tienes ninguno con ese nombre.</p>}
      {alCrear && nombre && (
        <>
          <div className="lista mt-3">
            <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void hacer(() => alCrear(nombre))}>
              <span className="min-w-0 truncate">Añadir «{nombre}» de fuera de la app</span>
            </button>
          </div>
          <p className="pie-grupo">Entra también en tus pendientes de fuera de la app.</p>
        </>
      )}
      <div data-pie className="pie-hoja -mx-4 mt-4 border-t border-zinc-300/70 bg-[#F2F2F7] px-4 pt-3 dark:border-zinc-700 dark:bg-zinc-950">
        <button className="boton-lleno w-full disabled:opacity-40" disabled={!suyos.length || ocupado} onClick={() => void hacer(() => alAceptar(suyos))}>
          {boton(suyos)}
        </button>
      </div>
    </div>
  )
}
