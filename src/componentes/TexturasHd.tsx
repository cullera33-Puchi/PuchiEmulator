/** Texturas en HD de un juego de PSP (v0.90.0): elegir el .zip del pack en Archivos, copiarlo con su avance y quitarlo. */
import { useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import type { Juego } from '../lib/almacen'
import { tamano } from '../lib/formato'
import { mirarPack, ponerPack, quitarPack } from '../lib/packsTexturas'
import { registrar } from '../lib/registro'
import { deOtraVersion } from '../lib/texturasPsp'
import { useInterfaz } from './Interfaz'

export function useTexturasHd(alCambiar: (j: Juego) => void | Promise<void>): { elegir: (j: Juego) => void; quitar: (j: Juego) => Promise<void>; elementos: ReactElement } {
  const { avisar, confirmar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const para = useRef<Juego | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const poner = async (f: File | undefined) => {
    const j = para.current
    if (selector.current) selector.current.value = ''
    if (!f || !j) return
    if (/\.(7z|rar)$/i.test(f.name)) {
      avisar('Ese pack va en .7z o .rar: descomprímelo y vuelve a comprimir su carpeta en .zip')
      return
    }
    setOcupado('Mirando el pack…')
    try {
      const pack = await mirarPack(f, j.serie)
      if (!pack) {
        setOcupado(null)
        registrar('aviso', 'Pack de texturas no reconocido', { mb: Math.round(f.size / 1048576) })
        avisar('Ese fichero no es un pack de texturas de PSP: tiene que ser un .zip con las imágenes y su textures.ini')
        return
      }
      setOcupado('Copiando el pack…')
      const nuevo = await ponerPack(j, f, pack, (x) => setOcupado(`Copiando el pack, ${Math.floor(x * 100)} %`))
      setOcupado(null)
      const otra = deOtraVersion(pack, j.serie)
      registrar('info', 'Pack de texturas añadido', { serie: j.serie ?? 'ninguna', imagenes: pack.imagenes, mb: Math.round(f.size / 1048576), codigos: pack.codigos.slice(0, 4).join(' ') || 'ninguno', otra })
      await alCambiar(nuevo)
      avisar(otra ? `Pack añadido. Es de otra versión del juego (${pack.codigos[0]}): puede que algunas texturas no cambien` : 'Pack añadido: se verá al abrir el juego')
    } catch (e) {
      setOcupado(null)
      const motivo = (e as Error)?.message ?? String(e)
      registrar('error', 'No se pudo añadir el pack de texturas', motivo)
      avisar(/no cabe/i.test(motivo) ? 'No queda espacio en el iPhone para el pack' : 'No se ha podido añadir el pack')
    }
  }

  const quitar = async (j: Juego) => {
    if (!j.texturas) return
    const ok = await confirmar({ titulo: '¿Quitar el pack de texturas?', mensaje: `Se borra del iPhone (${tamano(j.texturas.tam)}). El juego y su partida no cambian.`, aceptar: 'Quitar', destructivo: true })
    if (!ok) return
    const nuevo = await quitarPack(j)
    registrar('info', 'Pack de texturas quitado')
    await alCambiar(nuevo)
    avisar('Pack quitado')
  }

  return {
    elegir: (j) => {
      para.current = j
      selector.current?.click()
    },
    quitar,
    elementos: (
      <>
        <input ref={selector} type="file" className="hidden" data-testid="selector-texturas" onChange={(e) => void poner(e.target.files?.[0])} />
        {ocupado &&
          createPortal(
            <div className="velo fixed inset-0 z-[70] grid place-items-center bg-black/40" role="alertdialog" aria-label="Copiando las texturas">
              <p className="rounded-2xl bg-white px-6 py-4 texto-15 dark:bg-zinc-800">{ocupado}</p>
            </div>,
            document.body,
          )}
      </>
    ),
  }
}
