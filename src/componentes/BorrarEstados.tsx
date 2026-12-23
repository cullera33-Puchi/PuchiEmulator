import { Trash2 } from 'lucide-react'
import { borrarEstado, leerEstado, ponerEstado, RANURAS_USUARIO, type Ranura, type ResumenEstado } from '../lib/almacen'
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
 * La lista de estados guardados de un juego para borrarlos (v0.95.3, petición del usuario): uno a uno, con
 * «Deshacer», o todos, con confirmación. La partida del juego y el punto donde se dejó no se tocan.
 */
export function BorrarEstados({ estados, alCambiar, alTerminar }: { estados: ResumenEstado[]; alCambiar: () => Promise<void>; alTerminar: () => void }) {
  const { avisar, confirmar } = useInterfaz()

  const borrar = async (e: ResumenEstado) => {
    // Entero, para «Deshacer» (los de GameCube pasan de 40 MB: solo el último borrado)
    const entero = await leerEstado(e.id, e.ranura)
    await borrarEstado(e.id, e.ranura)
    registrar('info', 'Estado borrado', { ranura: e.ranura })
    await alCambiar()
    avisar(`«${nombreDeRanura(e)}» borrado`, {
      fn: async () => {
        if (entero) await ponerEstado(entero)
        registrar('info', 'Borrar estado deshecho', { ranura: e.ranura })
        await alCambiar()
      },
    })
  }

  const borrarTodos = async () => {
    const ok = await confirmar({
      titulo: `¿Borrar ${estados.length === 1 ? 'el estado guardado' : `los ${estados.length} estados guardados`}?`,
      mensaje: 'La partida que guardas dentro del juego y el punto donde lo dejaste no se tocan. No se puede deshacer.',
      aceptar: 'Borrar todos',
      destructivo: true,
    })
    if (!ok) return
    const ranuras: Ranura[] = estados.map((e) => e.ranura)
    for (const r of ranuras) await borrarEstado(estados[0].id, r)
    registrar('info', 'Estados de un juego borrados', { estados: ranuras.length })
    avisar(plural(ranuras.length, 'estado borrado', 'estados borrados'))
    await alCambiar()
    alTerminar()
  }

  return (
    <>
      <p className="pie-grupo mb-2">Toca la papelera para borrar uno. La partida que guardas dentro del juego y el punto donde lo dejaste no se tocan.</p>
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
