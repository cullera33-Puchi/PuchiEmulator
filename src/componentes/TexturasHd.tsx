/**
 * Texturas en HD de un juego de PSP (v0.90.0), PlayStation (v0.104.0), PlayStation 2 o GameCube (v0.133.0): elegir el pack en
 * Archivos (.zip y, desde la v0.100.0, .rar o .7z), copiarlo con su avance y quitarlo.
 */
import { useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { leerAjustes } from '../lib/ajustes'
import { leerJuego, modificarJuego, type Juego } from '../lib/almacen'
import { tamano } from '../lib/formato'
import { ErrorComprimido } from '../lib/comprimidos'
import { cambiarMandoJuego, controlesDe } from '../lib/mandoJuego'
import { admiteParches, packsElegidos, ponerPack, quitarPack, type PackElegido } from '../lib/packsTexturas'
import { registrar } from '../lib/registro'
import { deOtraVersion } from '../lib/texturasPsp'
import { useInterfaz } from './Interfaz'

const extension = (nombre: string) => /\.([a-z0-9]+)$/i.exec(nombre)?.[1].toLowerCase() ?? 'ninguna'

/** Los de PlayStation 2 y GameCube van por el contenido de cada textura: sirven para todas las versiones del juego */
export const otraVersion = (j: Pick<Juego, 'sistema' | 'texturas' | 'serie'>): boolean => !!j.texturas && !admiteParches(j.sistema) && deOtraVersion(j.texturas, j.serie)

/** Lo que dice el registro de un pack añadido: nunca su nombre */
export function datosDelPack(j: Juego, p: PackElegido, packs = 1) {
  const t = j.texturas!
  return { serie: j.serie ?? 'ninguna', imagenes: t.imagenes, mb: Math.round(p.tam / 1048576), codigos: t.codigos.slice(0, 4).join(' ') || 'ninguno', otra: otraVersion(j), sistema: j.sistema, ...(packs > 1 ? { packs } : {}), ...(t.parches ? { parches: t.parches.length } : {}), tipo: extension(p.nombre), partes: 'comprimido' in p ? p.comprimido.partes.length : 1 }
}

/** El motivo, si es de los que ayudan a arreglarlo */
export function motivoDelFallo(e: unknown): string {
  const motivo = (e as Error)?.message ?? String(e)
  if (e instanceof ErrorComprimido) return motivo
  return /no cabe/i.test(motivo) ? 'No queda espacio en el iPhone para el pack' : 'No se ha podido añadir el pack'
}

const enAltaResolucion = (id: string) => controlesDe(leerAjustes(), id).dibujoPsx === 'grafica'

/**
 * Los packs de PlayStation se ven con el dibujo en alta resolución (v0.104.0): se pone solo, en ese juego, y se apunta para
 * dejarlo como estaba al quitar el pack (v0.105.0). True si ha cambiado el dibujo
 */
export async function prepararParaElPack(j: Juego): Promise<boolean> {
  // Con las texturas quitadas en ese juego, el pack recién puesto no se vería
  if (admiteParches(j.sistema) && controlesDe(leerAjustes(), j.id).texturasHd === 'no') cambiarMandoJuego(j.id, { texturasHd: 'ajustadas' })
  if (j.sistema !== 'psx') return false
  const cambia = !enAltaResolucion(j.id)
  cambiarMandoJuego(j.id, { dibujoPsx: 'grafica', texturasPsx: true })
  if (cambia) await modificarJuego(j.id, (x) => (x.texturas ? { ...x, texturas: { ...x.texturas, cambioDibujo: true } } : x))
  return cambia
}

/** `dentro`: con el juego abierto, que se reabre al cerrar el menú */
export function useTexturasHd(alCambiar: (j: Juego) => void | Promise<void>, dentro = false): { elegir: (j: Juego) => void; quitar: (j: Juego) => Promise<void>; elementos: ReactElement } {
  const { avisar, confirmar, elegir: preguntar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const para = useRef<Juego | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const poner = async (ficheros: File[]) => {
    const j = para.current
    if (selector.current) selector.current.value = ''
    if (!ficheros.length || !j) return
    const { packs, resto } = packsElegidos(ficheros)
    const varios = packs.length > 1 && admiteParches(j.sistema)
    if ((packs.length !== 1 && !varios) || resto.length) {
      avisar(packs.length > 1 ? 'Elige solo un pack: un .zip, un .rar o un .7z, con todas sus partes' : 'Un pack de texturas es un .zip, un .rar o un .7z')
      return
    }
    // Una actualización del pack que ya tiene va encima, sin repetirlo (v0.133.0)
    let encima = false
    if (j.texturas && admiteParches(j.sistema)) {
      const cual = await preguntar({
        titulo: `«${j.nombre}» ya tiene un pack`,
        mensaje: 'Si es una actualización, añádela encima: cambia solo las texturas que lleva.',
        opciones: ['Añadir encima', 'Sustituir el que tiene'],
      })
      if (cual === null) return
      encima = cual === 0
    }
    const p = packs[0]
    const haciendo = packs.every((x) => 'zip' in x) ? 'Copiando el pack' : 'Descomprimiendo el pack'
    setOcupado(`${haciendo}…`)
    try {
      const nuevo = await ponerPack(j, packs, (x) => setOcupado(`${haciendo}, ${Math.floor(x * 100)} %`), encima)
      setOcupado(null)
      const pack = nuevo.texturas!
      const otra = otraVersion(nuevo)
      registrar('info', 'Pack de texturas añadido', datosDelPack(nuevo, p, packs.length))
      const altaResolucion = await prepararParaElPack(nuevo)
      await alCambiar(nuevo)
      avisar(otra ? `Pack añadido. Es de otra versión del juego (${pack.codigos[0]}): puede que algunas texturas no cambien` : `Pack añadido: se verá al ${dentro ? 'cerrar el menú' : 'abrir el juego'}${altaResolucion ? ', que pasa a dibujarse en alta resolución' : ''}`)
    } catch (e) {
      setOcupado(null)
      const motivo = (e as Error)?.message ?? String(e)
      registrar('error', 'No se pudo añadir el pack de texturas', { motivo, tipo: extension(p.nombre), mb: Math.round(p.tam / 1048576) })
      avisar(motivoDelFallo(e))
    }
  }

  const quitar = async (j: Juego) => {
    if (!j.texturas) return
    // El dibujo que cambió la app al ponerlo vuelve a ser el de siempre
    const vuelve = !!(await leerJuego(j.id))?.texturas?.cambioDibujo && enAltaResolucion(j.id)
    const ok = await confirmar({ titulo: '¿Quitar el pack de texturas?', mensaje: `Se borra del iPhone (${tamano(j.texturas.tam)}). La partida y los estados no cambian${vuelve ? ', y el juego vuelve al dibujo de siempre' : ''}.`, aceptar: 'Quitar', destructivo: true })
    if (!ok) return
    const nuevo = await quitarPack(j)
    if (vuelve) cambiarMandoJuego(j.id, { dibujoPsx: 'procesador' })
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
