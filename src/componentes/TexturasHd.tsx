/** Texturas en HD de un juego de PSP (v0.90.0) o de PlayStation (v0.104.0): elegir el pack en Archivos (.zip y, desde la v0.100.0, .rar o .7z), copiarlo con su avance y quitarlo. */
import { useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import type { Juego } from '../lib/almacen'
import { tamano } from '../lib/formato'
import { ErrorComprimido } from '../lib/comprimidos'
import { cambiarMandoJuego } from '../lib/mandoJuego'
import { packsElegidos, ponerPack, quitarPack, type PackElegido } from '../lib/packsTexturas'
import { registrar } from '../lib/registro'
import { deOtraVersion } from '../lib/texturasPsp'
import { useInterfaz } from './Interfaz'

const extension = (nombre: string) => /\.([a-z0-9]+)$/i.exec(nombre)?.[1].toLowerCase() ?? 'ninguna'

/** Lo que dice el registro de un pack añadido: nunca su nombre */
export function datosDelPack(j: Juego, p: PackElegido) {
  const t = j.texturas!
  return { serie: j.serie ?? 'ninguna', imagenes: t.imagenes, mb: Math.round(p.tam / 1048576), codigos: t.codigos.slice(0, 4).join(' ') || 'ninguno', otra: deOtraVersion(t, j.serie), tipo: extension(p.nombre), partes: 'comprimido' in p ? p.comprimido.partes.length : 1 }
}

/** El motivo, si es de los que ayudan a arreglarlo */
export function motivoDelFallo(e: unknown): string {
  const motivo = (e as Error)?.message ?? String(e)
  if (e instanceof ErrorComprimido) return motivo
  return /no cabe/i.test(motivo) ? 'No queda espacio en el iPhone para el pack' : 'No se ha podido añadir el pack'
}

/** Los packs de PlayStation se ven con el dibujo en alta resolución (v0.104.0): se pone solo, en ese juego */
export function prepararParaElPack(j: Juego): void {
  if (j.sistema === 'psx') cambiarMandoJuego(j.id, { dibujoPsx: 'grafica', texturasPsx: true })
}

export function useTexturasHd(alCambiar: (j: Juego) => void | Promise<void>): { elegir: (j: Juego) => void; quitar: (j: Juego) => Promise<void>; elementos: ReactElement } {
  const { avisar, confirmar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const para = useRef<Juego | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const poner = async (ficheros: File[]) => {
    const j = para.current
    if (selector.current) selector.current.value = ''
    if (!ficheros.length || !j) return
    const { packs, resto } = packsElegidos(ficheros)
    if (packs.length !== 1 || resto.length) {
      avisar(packs.length > 1 ? 'Elige solo un pack: un .zip, un .rar o un .7z, con todas sus partes' : 'Un pack de texturas es un .zip, un .rar o un .7z')
      return
    }
    const p = packs[0]
    const haciendo = 'zip' in p ? 'Copiando el pack' : 'Descomprimiendo el pack'
    setOcupado(`${haciendo}…`)
    try {
      const nuevo = await ponerPack(j, p, (x) => setOcupado(`${haciendo}, ${Math.floor(x * 100)} %`))
      setOcupado(null)
      const pack = nuevo.texturas!
      const otra = deOtraVersion(pack, j.serie)
      registrar('info', 'Pack de texturas añadido', datosDelPack(nuevo, p))
      prepararParaElPack(nuevo)
      await alCambiar(nuevo)
      avisar(otra ? `Pack añadido. Es de otra versión del juego (${pack.codigos[0]}): puede que algunas texturas no cambien` : 'Pack añadido: se verá al abrir el juego')
    } catch (e) {
      setOcupado(null)
      const motivo = (e as Error)?.message ?? String(e)
      registrar('error', 'No se pudo añadir el pack de texturas', { motivo, tipo: extension(p.nombre), mb: Math.round(p.tam / 1048576) })
      avisar(motivoDelFallo(e))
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
        {/* Varios a la vez (v0.100.0): un .rar puede venir en partes */}
        <input ref={selector} type="file" multiple className="hidden" data-testid="selector-texturas" onChange={(e) => void poner(Array.from(e.target.files ?? []))} />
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
