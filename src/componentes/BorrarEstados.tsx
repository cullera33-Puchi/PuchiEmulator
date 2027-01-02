import { Trash2 } from 'lucide-react'
import { borrarEstado, borrarEstadosDe, DIAS_PAPELERA, esSinEspacio, pesoPapelera, RANURAS_USUARIO, recuperarEstado, tirarEstados, TOPE_PAPELERA, vaciarPapelera, type Ranura, type ResumenEstado } from '../lib/almacen'
import { cuando, plural, tamano } from '../lib/formato'
import { registrar } from '../lib/registro'
import { CapturaEstado } from './CapturaEstado'
import { useInterfaz } from './Interfaz'

/** Cómo se llama un estado en las listas */
export const nombreDeRanura = (e: Pick<ResumenEstado, 'ranura' | 'nombre'>) => e.nombre ?? (e.ranura === 'rapida' ? 'Guardado rápido' : `Ranura ${e.ranura}`)

/** Los estados que guarda el usuario: el rápido y las ranuras (el de seguir donde se dejó va aparte) */
export const RANURAS_ELEGIBLES: readonly Ranura[] = ['rapida', ...RANURAS_USUARIO]

/** De los estados de un juego, los que guarda el usuario, en su orden */
export function elegibles(estados: ResumenEstado[]): ResumenEstado[] {
  return RANURAS_ELEGIBLES.flatMap((r) => estados.find((e) => e.ranura === r) ?? [])
}

/**
 * Borrar estados pasándolos a la papelera. Si en el iPhone no cabe ni eso, se vacía la papelera y, si tampoco, se pregunta si se borran del
 * todo: con el iPhone lleno es cuando más falta hace poder borrar. Da sus claves en la papelera, o null si no se ha borrado nada
 */
export function useTirarEstados() {
  const { avisar, confirmar } = useInterfaz()
  return async (id: string, ranuras?: readonly Ranura[]): Promise<string[] | null> => {
    try {
      return await tirarEstados(id, ranuras).catch(async (e) => {
        if (!esSinEspacio(e) || !(await pesoPapelera())) throw e
        await vaciarPapelera()
        return tirarEstados(id, ranuras)
      })
    } catch (e) {
      registrar('error', 'No se pudo borrar un estado', (e as Error)?.message)
      if (!esSinEspacio(e)) {
        avisar('No se ha podido borrar')
        return null
      }
    }
    if (!(await confirmar({ titulo: 'El iPhone está lleno', mensaje: 'No caben en «Borrados hace poco». Si sigues, se borran del todo y no se podrán recuperar.', aceptar: 'Borrar del todo', destructivo: true }))) return null
    if (ranuras) for (const r of ranuras) await borrarEstado(id, r)
    else await borrarEstadosDe(id)
    return []
  }
}

/** Lo que dura lo borrado, sin prometer más de lo que cabe */
export const cuantoDura = (bytes: number) => (bytes > TOPE_PAPELERA ? `En «Borrados hace poco» caben ${tamano(TOPE_PAPELERA)}: se quedan ${DIAS_PAPELERA} días los guardados más tarde, y los demás se borran del todo.` : `Se quedan ${DIAS_PAPELERA} días en «Borrados hace poco».`)

/**
 * La lista de estados guardados de un juego para borrarlos (v0.95.3, petición del usuario): uno a uno, con
 * «Deshacer», o todos, con confirmación. Pasan a la papelera unos días (v0.233.0). La partida del juego y el punto donde se dejó no se tocan.
 */
export function BorrarEstados({ estados, alCambiar, alTerminar }: { estados: ResumenEstado[]; alCambiar: () => Promise<void>; alTerminar: () => void }) {
  const { avisar, confirmar } = useInterfaz()
  const tirarlos = useTirarEstados()
  const tirar = (ranuras: Ranura[]) => tirarlos(estados[0].id, ranuras)

  const borrar = async (e: ResumenEstado) => {
    const tirados = await tirar([e.ranura])
    if (!tirados) return
    registrar('info', 'Estado borrado', { ranura: e.ranura })
    await alCambiar()
    if (!tirados.length) return avisar(`«${nombreDeRanura(e)}» borrado`)
    avisar(`«${nombreDeRanura(e)}» borrado`, {
      fn: async () => {
        const r = await recuperarEstado(tirados[0])
        registrar('info', 'Borrar estado deshecho', { ranura: e.ranura, queda: r ?? 'sin sitio' })
        await alCambiar()
        if (!r) avisar('No queda ninguna ranura libre: está en «Borrados hace poco»')
        else if (r !== e.ranura) avisar(`Su ranura ya está ocupada: está en la ${r}`)
      },
    })
  }

  const borrarTodos = async () => {
    const ok = await confirmar({
      titulo: `¿Borrar ${estados.length === 1 ? 'el estado guardado' : `los ${estados.length} estados guardados`}?`,
      mensaje: `La partida que guardas dentro del juego y el punto donde lo dejaste no se tocan. ${cuantoDura(estados.reduce((n, e) => n + (e.bytes ?? 0), 0))}`,
      aceptar: 'Borrar todos',
      destructivo: true,
    })
    if (!ok) return
    const ranuras: Ranura[] = estados.map((e) => e.ranura)
    if (!(await tirar(ranuras))) return
    registrar('info', 'Estados de un juego borrados', { estados: ranuras.length })
    avisar(plural(ranuras.length, 'estado borrado', 'estados borrados'))
    await alCambiar()
    alTerminar()
  }

  return (
    <>
      <p className="pie-grupo mb-2">Toca la papelera para borrar uno: se queda {DIAS_PAPELERA} días en «Borrados hace poco». La partida que guardas dentro del juego y el punto donde lo dejaste no se tocan.</p>
      <div className="lista" data-testid="borrar-estados">
        {estados.map((e, i) => (
          <div key={e.ranura}>
            {i > 0 && <div className="separador" />}
            <div className="fila">
              <CapturaEstado estado={e} />
              <div className="min-w-0 flex-1">
                <p className="truncate">{nombreDeRanura(e)}</p>
                <p className="truncate texto-13 text-zinc-500">
                  {e.nombre && e.ranura !== 'rapida' ? `Ranura ${e.ranura}, ` : ''}
                  {cuando(e.fecha)}
                  {e.bytes ? `, ${tamano(e.bytes)}` : ''}
                </p>
              </div>
              <button className="boton-icono text-red-600 dark:text-red-500" aria-label={`Borrar ${nombreDeRanura(e)}`} onClick={() => void borrar(e)}>
                <Trash2 size={20} />
              </button>
            </div>
          </div>
        ))}
        {!estados.length && <p className="fila text-zinc-500">No queda ningún estado guardado</p>}
      </div>
      {estados.length > 1 && (
        <div className="lista mt-4">
          <button className="fila text-red-600 dark:text-red-500" onClick={() => void borrarTodos()}>
            Borrar todos
          </button>
        </div>
      )}
      <button className="boton-texto mt-4 w-full py-2" onClick={alTerminar}>
        Listo
      </button>
    </>
  )
}
