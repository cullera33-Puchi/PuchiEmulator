/**
 * Traducción de un juego de PS Vita (v0.185.0): elegir su fichero, rehacer con él los del juego, ponerla, quitarla de en
 * medio con un interruptor y borrarla. Se nota al volver a abrir el juego.
 */
import { useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { modificarJuego, pedirPersistencia, type Juego } from '../lib/almacen'
import { borrarFicherosDelDisco, traducirJuegoVita } from '../lib/discos'
import { tamano } from '../lib/formato'
import { registrar } from '../lib/registro'
import { conPantallaEncendida } from '../lib/tele'
import { useInterfaz } from './Interfaz'

export function useTraduccion(alCambiar: (j: Juego) => void | Promise<void>): { elegir: (j: Juego) => void; cambiar: (j: Juego, puesta: boolean) => Promise<void>; quitar: (j: Juego) => Promise<void>; elementos: ReactElement } {
  const { avisar, confirmar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const para = useRef<Juego | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const guardar = async (j: Juego, traduccion: Juego['traduccion']) => {
    const nuevo = (await modificarJuego(j.id, (x) => ({ ...x, traduccion }))) ?? { ...j, traduccion }
    await alCambiar(nuevo)
  }

  const poner = async (fichero?: File) => {
    const j = para.current
    if (selector.current) selector.current.value = ''
    if (!fichero || !j?.disco) return
    const disco = j.disco
    setOcupado('Preparando la traducción…')
    try {
      await pedirPersistencia().catch(() => false)
      // Con otro nombre que el de la anterior: si algo falla, el juego sigue con la que tenía
      const nombre = `traduccion-${Date.now().toString(36)}.bin`
      const t = await conPantallaEncendida(() => traducirJuegoVita(disco, fichero, nombre, (x) => setOcupado(`Preparando la traducción, ${Math.floor(x * 100)} %`)))
      const antes = j.traduccion?.fichero
      await guardar(j, { fichero: nombre, nombre: t.nombre, tam: t.tam, puesta: true })
      if (antes) await borrarFicherosDelDisco(disco.carpeta, [antes])
      registrar('info', 'Traducción añadida', { serie: j.serie ?? 'ninguna', mb: Math.round(t.tam / 1048576), kbFichero: Math.round(fichero.size / 1024) })
      avisar(`Traducción añadida: el juego se abrirá en ${t.nombre.toLowerCase()}`)
    } catch (e) {
      const motivo = (e as Error)?.message ?? String(e)
      registrar('error', 'No se pudo añadir la traducción', { motivo })
      avisar(motivo)
    } finally {
      setOcupado(null)
    }
  }

  const cambiar = async (j: Juego, puesta: boolean) => {
    if (!j.traduccion) return
    await guardar(j, { ...j.traduccion, puesta })
    registrar('info', 'Traducción cambiada', { puesta })
  }

  const quitar = async (j: Juego) => {
    if (!j.traduccion) return
    if (!(await confirmar({ titulo: '¿Quitar la traducción?', mensaje: `Se borra del iPhone (${tamano(j.traduccion.tam)}) y el juego vuelve a su idioma. La partida no cambia.`, aceptar: 'Quitar', destructivo: true }))) return
    const { fichero } = j.traduccion
    await guardar(j, undefined)
    if (j.disco) await borrarFicherosDelDisco(j.disco.carpeta, [fichero])
    registrar('info', 'Traducción quitada')
    avisar('Traducción quitada')
  }

  return {
    elegir: (j) => {
      para.current = j
      selector.current?.click()
    },
    cambiar,
    quitar,
    elementos: (
      <>
        <input ref={selector} type="file" className="hidden" data-testid="selector-traduccion" onChange={(e) => void poner(e.target.files?.[0])} />
        {ocupado &&
          createPortal(
            <div className="velo fixed inset-0 z-[70] grid place-items-center bg-black/40" role="alertdialog" aria-label="Preparando la traducción">
              <p className="rounded-2xl bg-white px-6 py-4 texto-15 dark:bg-zinc-800">{ocupado}</p>
            </div>,
            document.body,
          )}
      </>
    ),
  }
}
