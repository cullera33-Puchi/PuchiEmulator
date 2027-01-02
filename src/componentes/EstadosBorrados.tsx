/**
 * La papelera de estados de un juego (v0.233.0): los que se han borrado o pisado en los últimos días, para recuperarlos. Lo que se
 * guarda y cuánto dura, en `almacen.ts`.
 */
import { RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { DIAS_PAPELERA, listarPapelera, recuperarEstado, TOPE_PAPELERA, vaciarPapelera, type ResumenTirado } from '../lib/almacen'
import { cuando, tamano } from '../lib/formato'
import { registrar } from '../lib/registro'
import { nombreDeRanura } from './BorrarEstados'
import { CapturaEstado } from './CapturaEstado'
import { useInterfaz } from './Interfaz'

const nombreDe = (e: ResumenTirado) => (e.ranura === 'auto' && !e.nombre ? 'Donde lo dejaste' : nombreDeRanura(e))

export function EstadosBorrados({ id, alCambiar, alTerminar }: { id: string; alCambiar: () => Promise<void>; alTerminar: () => void }) {
  const { avisar, confirmar } = useInterfaz()
  const [lista, setLista] = useState<ResumenTirado[] | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const leer = useCallback(async () => setLista(await listarPapelera(id)), [id])
  useEffect(() => void leer(), [leer])

  const fallo = (e: unknown) => {
    registrar('error', 'Papelera de estados', (e as Error)?.message)
    avisar('No se ha podido hacer')
  }

  const recuperar = async (e: ResumenTirado) => {
    setOcupado(true)
    try {
      const ranura = await recuperarEstado(e.clave)
      registrar('info', 'Estado recuperado de la papelera', { ranura: ranura ?? 'sin sitio', motivo: e.motivo })
      await leer()
      await alCambiar()
      if (ranura === null) return avisar('No queda ninguna ranura libre: borra antes un estado que no necesites')
      if (ranura) avisar(ranura === 'rapida' ? 'Recuperado como guardado rápido' : `Recuperado en la ranura ${ranura}`)
    } catch (x) {
      fallo(x)
    } finally {
      setOcupado(false)
    }
  }

  const vaciar = async () => {
    if (!(await confirmar({ titulo: '¿Borrarlos del todo?', mensaje: 'Los estados de esta lista no se podrán recuperar.', aceptar: 'Borrar del todo', destructivo: true }))) return
    try {
      await vaciarPapelera(id)
      registrar('info', 'Papelera de estados vaciada', { estados: lista?.length })
      await alCambiar()
      alTerminar()
    } catch (x) {
      fallo(x)
    }
  }

  return (
    <>
      <p className="pie-grupo mb-2">Los que has borrado y los tres últimos que has sustituido al guardar encima. Se quedan aquí {DIAS_PAPELERA} días, mientras entre todos los juegos no pasen de {tamano(TOPE_PAPELERA)}.</p>
      <div className="lista" data-testid="estados-borrados">
        {lista?.map((e, i) => (
          <div key={e.clave}>
            {i > 0 && <div className="separador" />}
            <div className="fila">
              <CapturaEstado estado={e} />
              <div className="min-w-0 flex-1">
                <p className="truncate">{nombreDe(e)}</p>
                <p className="texto-13 leading-snug text-zinc-500">
                  Guardado {cuando(e.fecha).toLowerCase()}, {e.motivo === 'pisado' ? 'sustituido' : 'borrado'} {cuando(e.tirado).toLowerCase()}, {tamano(e.bytes)}
                </p>
              </div>
              <button className="boton-icono disabled:opacity-40" disabled={ocupado} aria-label={`Recuperar ${nombreDe(e)}`} onClick={() => void recuperar(e)}>
                <RotateCcw size={20} />
              </button>
            </div>
          </div>
        ))}
        {lista?.length === 0 && <p className="fila text-zinc-500">No hay ninguno</p>}
      </div>
      {!!lista?.length && (
        <div className="lista mt-4">
          <button className="fila text-red-600 dark:text-red-500" onClick={() => void vaciar()}>
            Borrarlos del todo
          </button>
        </div>
      )}
      <button className="boton-texto mt-4 w-full py-2" onClick={alTerminar}>
        Volver
      </button>
    </>
  )
}
