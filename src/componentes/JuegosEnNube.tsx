/**
 * Juegos en iCloud (v0.125.0, petición del usuario): la biblioteca enseña el juego y su fichero se queda en iCloud (o
 * donde el usuario lo tenga en Archivos), sin ocupar sitio en el iPhone. Una página web no puede abrir por su cuenta un
 * fichero de Archivos, así que para volver a jugar se elige otra vez y la app comprueba que es el mismo.
 */
import { Check, CloudDownload, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { altavoz } from '../emulador/audio'
import { leerAjustes } from '../lib/ajustes'
import { esSinEspacio, listarJuegos, pedirPersistencia, type Juego, type Ranura } from '../lib/almacen'
import { descargarJuego, ficheroParaArchivos, pesoDescarga, quitarDescarga } from '../lib/biblioteca'
import { compartirFichero } from '../lib/copias'
import { plural, tamano } from '../lib/formato'
import { registrar } from '../lib/registro'
import { SISTEMAS } from '../lib/sistemas'
import { useAnadirJuegos } from './AnadirJuegos'
import { Hoja, useInterfaz } from './Interfaz'
import { LeyendaNube } from './NubeJuego'

/** La biblioteca ha cambiado fuera de la pantalla que la enseña: que la vuelva a leer */
export const JUEGOS_CAMBIADOS = 'juegos-cambiados'
export const avisarJuegosCambiados = () => window.dispatchEvent(new Event(JUEGOS_CAMBIADOS))

export function useJuegosCambiados(recargar: () => unknown): void {
  useEffect(() => {
    const alCambiar = () => void recargar()
    window.addEventListener(JUEGOS_CAMBIADOS, alCambiar)
    return () => window.removeEventListener(JUEGOS_CAMBIADOS, alCambiar)
  }, [recargar])
}

export interface PedidoDescarga {
  juego: Juego
  reanudar: boolean
  cargar?: Ranura
}

/** Qué hay que elegir en Archivos para volver a tener el juego */
function queElegir(j: Juego): string {
  const n = j.enNube?.discos ?? 1
  const hoja = /\.(cue|gdi)$/i.test(j.nombreFichero)
  if (n > 1) return `«${j.nombreFichero}» y el resto de sus ${n} discos, todos a la vez`
  if (/\.gdi$/i.test(j.nombreFichero)) return `«${j.nombreFichero}» y todas sus pistas, a la vez`
  return hoja ? `«${j.nombreFichero}» y sus .bin, a la vez` : `«${j.nombreFichero}»`
}

/** Al tocar un juego que está en iCloud: elegir su fichero, copiarlo y jugar */
export function HojaDescargar({ pedido, alCerrar, alJugar }: { pedido: PedidoDescarga | null; alCerrar: () => void; alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void }) {
  const { avisar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const [haciendo, setHaciendo] = useState<string | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)
  const [listo, setListo] = useState<Juego | null>(null)
  const juego = listo ?? pedido?.juego

  useEffect(() => {
    setFallo(null)
    setListo(null)
  }, [pedido])

  const alElegir = async (ficheros: File[]) => {
    if (selector.current) selector.current.value = ''
    if (!ficheros.length || !pedido) return
    setFallo(null)
    setHaciendo('Comprobando el fichero…')
    await pedirPersistencia().catch(() => false)
    try {
      const r = await descargarJuego(pedido.juego, ficheros, (x) => setHaciendo(`Copiando el juego, ${Math.floor(x * 100)} %`))
      if (r.tipo === 'mal') {
        registrar('aviso', 'Juego sin descargar', { motivo: r.motivo.split(':')[0].replace(/«.*?»/g, '') })
        setFallo(r.motivo)
      } else {
        setListo(r.juego)
        avisarJuegosCambiados()
        if (r.faltan?.length) avisar(`Falta ${r.faltan.length === 1 ? `el disco ${r.faltan[0]}` : `los discos ${r.faltan.join(', ')}`}: añádelo con «+» cuando quieras`)
      }
    } catch (e) {
      registrar('error', 'No se pudo descargar un juego', (e as Error)?.message ?? String(e))
      setFallo(esSinEspacio(e) ? 'No queda espacio en el iPhone: quita la descarga de otro juego y vuelve a intentarlo.' : 'No se ha podido copiar el juego. Vuelve a intentarlo.')
    } finally {
      setHaciendo(null)
    }
  }

  return (
    <Hoja abierta={!!pedido} alCerrar={() => !haciendo && alCerrar()} titulo={juego?.nombre}>
      {pedido && juego && (
        <div data-testid="descargar-juego">
          {listo ? (
            <>
              <div className="lista">
                <p className="fila">
                  <Check size={20} className="text-green-600 dark:text-green-500" /> Ya está en el iPhone
                </p>
              </div>
              <button
                className="boton-lleno mt-4 w-full"
                data-foco-inicial
                onClick={() => {
                  void altavoz.activar(leerAjustes().sonarEnSilencio)
                  alJugar(listo, pedido.reanudar, pedido.cargar)
                }}
              >
                <Play size={18} fill="currentColor" /> {pedido.reanudar ? 'Seguir donde lo dejé' : 'Jugar'}
              </button>
            </>
          ) : (
            <>
              <div className="lista">
                <div className="fila items-start py-3">
                  <CloudDownload size={26} strokeWidth={1.5} className="mt-0.5 shrink-0 text-acento dark:text-acento-oscuro" />
                  <div className="min-w-0">
                    <p className="font-semibold">Este juego no está en el iPhone</p>
                    <p className="texto-15 break-words text-zinc-500">
                      Elige en Archivos {queElegir(juego)} ({tamano(juego.tam)}). Tu partida y tus estados siguen aquí.
                    </p>
                  </div>
                </div>
              </div>
              {fallo && (
                <p className="pie-grupo text-red-600 dark:text-red-500" role="alert">
                  {fallo}
                </p>
              )}
              <button className="boton-lleno mt-4 w-full disabled:opacity-60" data-foco-inicial disabled={!!haciendo} onClick={() => selector.current?.click()}>
                {haciendo ?? 'Elegir el fichero'}
              </button>
              <p className="pie-grupo">
                {juego.enNube?.pack ? `Tenía el pack de texturas «${juego.enNube.pack}»: añádelo otra vez después, si lo quieres. ` : ''}
                Si el fichero es grande, el iPhone tarda un rato en bajarlo de iCloud antes de dárselo a la app.
              </p>
            </>
          )}
          <input ref={selector} type="file" multiple className="hidden" data-testid="selector-descarga" onChange={(e) => void alElegir(Array.from(e.target.files ?? []))} />
        </div>
      )}
    </Hoja>
  )
}

/** Quitar la descarga de un juego, con la pregunta y la opción de guardar antes su fichero */
export function useQuitarDescarga(alCambiar: (j: Juego) => Promise<void> | void): (j: Juego) => Promise<boolean> {
  const { avisar, confirmar, elegir } = useInterfaz()
  return async (j) => {
    const fichero = await ficheroParaArchivos(j).catch(() => null)
    const pack = j.texturas ? ` También se quita su pack de texturas (${tamano(j.texturas.tam)}), que tendrías que volver a añadir.` : ''
    const cual = await elegir({
      titulo: `¿Quitar la descarga de «${j.nombre}»?`,
      mensaje: `Se liberan ${tamano(pesoDescarga(j))}. El juego sigue en la biblioteca, con su partida, sus estados y su carátula. Para volver a jugar tendrás que elegir su fichero («${j.nombreFichero}»): comprueba antes que lo tienes en iCloud.${pack}`,
      opciones: ['Quitar la descarga', ...(fichero ? ['Guardar antes su fichero en Archivos'] : [])],
    })
    if (cual === null) return false
    if (cual === 1 && fichero) {
      const r = await compartirFichero(fichero, fichero.name, fichero.type, { sinPermiso: true })
      registrar('info', 'Fichero de un juego guardado antes de quitarlo', { r, mb: Math.round(fichero.size / 1048576) })
      if (r === 'cancelado' || r === 'sin-permiso') {
        avisar('No se ha guardado el fichero: el juego sigue en el iPhone')
        return false
      }
      if (!(await confirmar({ titulo: '¿Ya está guardado?', mensaje: 'Comprueba en Archivos que está el fichero antes de quitarlo de la app.', aceptar: 'Sí, quitar la descarga' }))) return false
    }
    const hecho = await quitarDescarga(j.id)
    if (!hecho) return false
    avisar(`Descarga quitada: ${tamano(hecho.bytes)} libres`)
    // El inicio, montado debajo, también enseña la nube (v0.128.0)
    avisarJuegosCambiados()
    await alCambiar(hecho.juego)
    return true
  }
}

/** Ajustes, Almacenamiento: quitar la descarga de varios juegos y añadir juegos sin descargarlos */
export function HojaNube({ abierta, alCerrar, alCambiar }: { abierta: boolean; alCerrar: () => void; alCambiar: () => Promise<void> }) {
  const { avisar, confirmar } = useInterfaz()
  const [juegos, setJuegos] = useState<Juego[]>([])
  const [elegidos, setElegidos] = useState<ReadonlySet<string>>(new Set())
  const [haciendo, setHaciendo] = useState(false)
  const leer = async () => setJuegos((await listarJuegos()).sort((a, b) => pesoDescarga(b) - pesoDescarga(a) || a.nombre.localeCompare(b.nombre, 'es')))
  const anadir = useAnadirJuegos(async () => {
    await leer()
    await alCambiar()
  })

  useEffect(() => {
    if (!abierta) return
    setElegidos(new Set())
    void leer()
  }, [abierta])

  const enElIphone = juegos.filter((j) => !j.enNube)
  const fuera = juegos.length - enElIphone.length
  const marcados = enElIphone.filter((j) => elegidos.has(j.id))
  const peso = marcados.reduce((s, j) => s + pesoDescarga(j), 0)
  const marcar = (id: string) =>
    setElegidos((antes) => {
      const n = new Set(antes)
      if (!n.delete(id)) n.add(id)
      return n
    })

  const quitar = async () => {
    const packs = marcados.filter((j) => j.texturas).length
    const ok = await confirmar({
      titulo: `¿Quitar la descarga de ${plural(marcados.length, 'juego', 'juegos')}?`,
      mensaje: `Se liberan ${tamano(peso)}. ${marcados.length === 1 ? 'Sigue en la biblioteca, con su partida, sus estados y su carátula. Para volver a jugar tendrás que elegir su fichero: comprueba antes que lo tienes en iCloud.' : 'Siguen en la biblioteca, con sus partidas, estados y carátulas. Para volver a jugar tendrás que elegir el fichero de cada uno: comprueba antes que los tienes en iCloud.'}${packs ? ` También se ${packs === 1 ? 'quita un pack' : `quitan ${packs} packs`} de texturas.` : ''}`,
      aceptar: 'Quitar la descarga',
    })
    if (!ok) return
    setHaciendo(true)
    let bytes = 0
    let hechos = 0
    try {
      for (const j of marcados) {
        const r = await quitarDescarga(j.id)
        if (r) {
          bytes += r.bytes
          hechos++
        }
      }
      avisar(`${plural(hechos, 'descarga quitada', 'descargas quitadas')}: ${tamano(bytes)} libres`)
    } catch (e) {
      registrar('error', 'No se pudo quitar una descarga', (e as Error)?.message ?? String(e))
      avisar('No se han podido quitar todas las descargas')
    } finally {
      setHaciendo(false)
      setElegidos(new Set())
      avisarJuegosCambiados()
      await leer()
      await alCambiar()
    }
  }

  return (
    <Hoja abierta={abierta} alCerrar={alCerrar} titulo="Juegos en iCloud">
      <p className="pie-grupo mb-2">
        <LeyendaNube /> La partida, los estados y la carátula se quedan siempre en el iPhone. La app no sube los juegos a iCloud: sus ficheros tienen que estar ya allí.
        {fuera ? ` Ahora hay ${plural(fuera, 'juego', 'juegos')} en iCloud.` : ''}
      </p>
      <div className="lista">
        <button className="fila text-acento dark:text-acento-oscuro" onClick={anadir.abrirSinDescargar}>
          Añadir juegos sin descargarlos
        </button>
      </div>
      <p className="pie-grupo">Elige sus ficheros en iCloud. La app los lee una vez para reconocerlos y no los guarda.</p>

      <p className="cabecera-grupo mt-5">En el iPhone</p>
      <div className="lista" data-testid="juegos-descargados">
        {!enElIphone.length && <p className="fila text-zinc-500">Ningún juego</p>}
        {enElIphone.map((j, i) => (
          <div key={j.id}>
            {i > 0 && <div className="separador" />}
            <button className="fila gap-3" role="checkbox" aria-checked={elegidos.has(j.id)} aria-label={`${j.nombre}, ${tamano(pesoDescarga(j))}`} onClick={() => marcar(j.id)}>
              <span className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${elegidos.has(j.id) ? 'border-acento bg-acento text-white dark:border-acento-oscuro dark:bg-acento-oscuro' : 'border-zinc-300 dark:border-zinc-600'}`}>
                {elegidos.has(j.id) && <Check size={14} strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{j.nombre}</span>
                <span className="block texto-13 text-zinc-500">{SISTEMAS[j.sistema].nombre}</span>
              </span>
              <span className="text-zinc-500">{tamano(pesoDescarga(j))}</span>
            </button>
          </div>
        ))}
      </div>
      {marcados.length > 0 && (
        <button className="boton-lleno sticky bottom-0 mt-4 w-full disabled:opacity-60" disabled={haciendo} onClick={() => void quitar()}>
          {haciendo ? 'Quitando…' : `Quitar la descarga (${tamano(peso)})`}
        </button>
      )}
      {anadir.elementos}
    </Hoja>
  )
}
