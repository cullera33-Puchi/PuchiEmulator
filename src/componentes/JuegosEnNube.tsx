/**
 * Juegos en iCloud (v0.125.0, petición del usuario; a fondo desde la v0.136.0): la biblioteca enseña el juego y su
 * fichero se queda en iCloud Drive (o donde el usuario lo tenga en Archivos), sin ocupar sitio en la app. Una página web
 * no puede escribir en iCloud ni abrir un fichero por su cuenta: cada paso es un toque. Pasar un juego son tres: guardar
 * su copia, comprobarla y quitarlo de la app. Para jugar se elige el fichero, que se lee de donde está o, si se pide, se
 * copia a la app para jugar sin conexión.
 */
import { Check, ChevronRight, CloudDownload, Play } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { altavoz } from '../emulador/audio'
import { cierreDelJuego } from '../emulador/sesion'
import { cambiarAjustes, leerAjustes, useAjustes } from '../lib/ajustes'
import { esSinEspacio, leerJuego, listarJuegos, modificarJuego, pedirPersistencia, type Juego, type Ranura } from '../lib/almacen'
import { descargarJuego, originalesNeoGeo, pesoDescarga, quitarDescarga } from '../lib/biblioteca'
import { cuando, plural, tamano } from '../lib/formato'
import { anotarGuardado, cartuchosEnLaApp, comprobarCopias, ficheroParaNube, guardarEnArchivos, jugarSinCopiar, MAXIMO_HOJA, partidaParaArchivos, partidaSinCopiar, zipDeCartuchos, type Comprobacion } from '../lib/nube'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, consolaDe, SISTEMAS } from '../lib/sistemas'
import { APP_VERSION } from '../lib/version'
import { useAnadirJuegos } from './AnadirJuegos'
import { Hoja, Interruptor, useInterfaz } from './Interfaz'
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

/** Al tocar un juego que está en iCloud: elegir su fichero y jugar, sin copiarlo o dejándolo en la app (v0.136.0) */
export function HojaDescargar({ pedido, alCerrar, alJugar }: { pedido: PedidoDescarga | null; alCerrar: () => void; alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void }) {
  const { avisar } = useInterfaz()
  const { copiarDeNube } = useAjustes()
  const selector = useRef<HTMLInputElement>(null)
  const [haciendo, setHaciendo] = useState<string | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)
  const [listo, setListo] = useState<Juego | null>(null)
  const juego = listo ?? pedido?.juego
  const copiar = !!copiarDeNube

  useEffect(() => {
    setFallo(null)
    setListo(null)
  }, [pedido])

  const alElegir = async (ficheros: File[]) => {
    if (selector.current) selector.current.value = ''
    if (!ficheros.length || !pedido) return
    setFallo(null)
    setHaciendo('Comprobando el fichero…')
    try {
      if (copiar) {
        await pedirPersistencia().catch(() => false)
        const r = await descargarJuego(pedido.juego, ficheros, (x) => setHaciendo(`Copiando el juego, ${Math.floor(x * 100)} %`))
        if (r.tipo === 'mal') {
          registrar('aviso', 'Juego sin descargar', { motivo: r.motivo.split(':')[0].replace(/«.*?»/g, '') })
          return setFallo(r.motivo)
        }
        setListo(r.juego)
        avisarJuegosCambiados()
        if (r.faltan?.length) avisar(`Falta ${r.faltan.length === 1 ? `el disco ${r.faltan[0]}` : `los discos ${r.faltan.join(', ')}`}: añádelo con «+» cuando quieras`)
      } else {
        const r = await jugarSinCopiar(pedido.juego, ficheros, (x) => setHaciendo(`Comprobando el fichero, ${Math.floor(x * 100)} %`))
        if (r.tipo === 'mal') {
          registrar('aviso', 'Juego de iCloud sin abrir', { motivo: r.motivo.split(':')[0].replace(/«.*?»/g, '') })
          return setFallo(r.motivo)
        }
        setListo(pedido.juego)
      }
    } catch (e) {
      registrar('error', 'No se pudo abrir un juego de iCloud', (e as Error)?.message ?? String(e))
      setFallo(esSinEspacio(e) ? 'No queda espacio en el iPhone: pasa otro juego a iCloud y vuelve a intentarlo.' : 'No se ha podido leer el fichero. Mira que se haya bajado entero de iCloud y vuelve a intentarlo.')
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
                  <Check size={20} className="text-green-600 dark:text-green-500" /> {listo.enNube ? 'Es tu juego: se lee desde Archivos' : 'Ya está en el iPhone'}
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
                    <p className="font-semibold">Este juego está en iCloud</p>
                    <p className="texto-15 break-words text-zinc-500">
                      Elige en Archivos {queElegir(juego)} ({tamano(juego.tam)}). Tu partida y tus estados siguen aquí.
                    </p>
                  </div>
                </div>
                <div className="separador" />
                <div className="fila justify-between">
                  <span>Tenerlo en la app</span>
                  <Interruptor activo={copiar} alCambiar={(v) => cambiarAjustes({ copiarDeNube: v })} etiqueta="Tenerlo en la app" desactivado={!!haciendo} />
                </div>
              </div>
              <p className="pie-grupo">
                {copiar
                  ? `Se copia a la app y ocupa ${tamano(juego.tam)}: después se abre sin elegir nada, también sin conexión.`
                  : 'Se juega leyendo tu fichero, sin copiarlo. Mientras no cierres la app no hay que volver a elegirlo.'}
              </p>
              {fallo && (
                <p className="pie-grupo text-red-600 dark:text-red-500" role="alert">
                  {fallo}
                </p>
              )}
              <button className="boton-lleno mt-4 w-full disabled:opacity-60" data-foco-inicial disabled={!!haciendo} onClick={() => selector.current?.click()}>
                {haciendo ?? 'Elegir el fichero'}
              </button>
              <p className="pie-grupo">
                {juego.enNube?.pack ? `Tenía el pack de texturas «${juego.enNube.pack}»: para volver a ponerlo, el juego tiene que estar en la app. ` : ''}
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

/** En qué punto está un juego que se va a pasar a iCloud */
function estadoCopia(j: Juego): string {
  if (j.copiaNube) return `Copia comprobada ${cuando(j.copiaNube.fecha).toLowerCase()}`
  return j.guardadoNube ? 'Guardado, falta comprobar la copia' : 'Solo en el iPhone'
}

/** Lo que ha salido de comprobar unas copias, en una frase */
function resumenComprobacion({ bien, mal }: Comprobacion): string {
  const partes: string[] = []
  if (bien.length) partes.push(bien.length === 1 ? `la copia de «${bien[0].nombre}» es igual` : `${bien.length} copias comprobadas`)
  if (mal.length === 1) partes.push(`«${mal[0].nombre}»: ${mal[0].motivo}`)
  else if (mal.length) partes.push(`${mal.length} ficheros no valen: ${[...new Set(mal.map((x) => x.motivo))].join('; ')}`)
  const texto = partes.join('. ')
  return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : 'No había nada que comprobar'
}

/** Elegir copias en Archivos y comprobarlas, para uno o para muchos */
function useComprobar(alAcabar: (r: Comprobacion) => Promise<void> | void) {
  const { avisar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const [comprobando, setComprobando] = useState<number | null>(null)
  const alElegir = async (ficheros: File[]) => {
    if (selector.current) selector.current.value = ''
    if (!ficheros.length) return
    setComprobando(0)
    try {
      const r = await comprobarCopias(ficheros, setComprobando)
      avisar(resumenComprobacion(r), r.mal.length ? { texto: 'Vale', fn: () => undefined } : undefined)
      if (r.bien.length) avisarJuegosCambiados()
      await alAcabar(r)
    } catch (e) {
      registrar('error', 'No se pudieron comprobar las copias', (e as Error)?.message ?? String(e))
      avisar('No se ha podido leer el fichero. Mira que se haya bajado entero de iCloud y vuelve a intentarlo')
    } finally {
      setComprobando(null)
    }
  }
  return {
    comprobando,
    elegir: () => selector.current?.click(),
    elemento: <input ref={selector} type="file" multiple className="hidden" data-testid="selector-comprobar" onChange={(e) => void alElegir(Array.from(e.target.files ?? []))} />,
  }
}

const porciento = (f: number) => `${Math.floor(f * 100)} %`

/** Quitar de la app juegos con su copia comprobada, con la pregunta */
function useQuitarComprobados() {
  const { avisar, confirmar } = useInterfaz()
  return async (juegos: Juego[]): Promise<Juego[]> => {
    const peso = juegos.reduce((s, j) => s + pesoDescarga(j), 0)
    const packs = juegos.filter((j) => j.texturas).length
    const uno = juegos.length === 1
    // Una versión de Neo Geo necesita el fichero del original (v0.53.0)
    const hacenFalta = await originalesNeoGeo(juegos)
    const ok = await confirmar({
      titulo: uno ? `¿Quitar «${juegos[0].nombre}» de la app?` : `¿Quitar ${juegos.length} juegos de la app?`,
      mensaje: `Se liberan ${tamano(peso)}. ${uno ? 'Su copia está comprobada' : 'Sus copias están comprobadas'}: no ${uno ? 'la' : 'las'} borres de Archivos. ${uno ? 'Sigue en la biblioteca, con su partida, sus estados y su carátula' : 'Siguen en la biblioteca, con sus partidas, estados y carátulas'}.${packs ? ` ${uno ? 'Su pack de texturas se quita también' : `También se ${packs === 1 ? 'quita un pack' : `quitan ${packs} packs`} de texturas`}.` : ''}${hacenFalta.length ? ` Otros juegos de Neo Geo necesitan ${hacenFalta.map((j) => `«${j.nombre}»`).join(' y ')} en la app para abrirse.` : ''}`,
      aceptar: 'Quitar de la app',
    })
    if (!ok) return []
    const quitados: Juego[] = []
    let bytes = 0
    try {
      for (const j of juegos) {
        const r = await quitarDescarga(j.id)
        if (!r) continue
        quitados.push(r.juego)
        bytes += r.bytes
      }
      avisar(`${quitados.length === 1 ? 'Juego en iCloud' : `${quitados.length} juegos en iCloud`}: ${tamano(bytes)} libres`)
    } catch (e) {
      registrar('error', 'No se pudo quitar un juego de la app', (e as Error)?.message ?? String(e))
      avisar('No se ha podido quitar el juego de la app')
    }
    // El inicio, montado debajo, también enseña la nube (v0.128.0)
    avisarJuegosCambiados()
    return quitados
  }
}

/** Pasar un juego a iCloud, en tres pasos (v0.136.0): guardar una copia, comprobarla y quitarlo de la app */
export function HojaPasar({ juego: pedido, alCerrar, alCambiar }: { juego: Juego | null; alCerrar: () => void; alCambiar: (j: Juego) => Promise<void> | void }) {
  const { avisar } = useInterfaz()
  const [juego, setJuego] = useState(pedido)
  const [preparando, setPreparando] = useState<number | null>(null)
  const [listo, setListo] = useState<File | null>(null)
  const quitarComprobados = useQuitarComprobados()
  const releer = async () => {
    const j = pedido && (await leerJuego(pedido.id))
    if (!j) return
    setJuego(j)
    await alCambiar(j)
  }
  const comprobar = useComprobar(releer)

  useEffect(() => {
    setListo(null)
    setJuego(pedido)
  }, [pedido])

  const mandar = async (f: File) => {
    const r = await guardarEnArchivos(f)
    if (r === 'sin-permiso') return setListo(f)
    setListo(null)
    if (r === 'cancelado' || !juego) return
    await anotarGuardado(juego.id)
    await releer()
  }
  const guardar = async () => {
    if (!juego) return
    if (listo) return void mandar(listo)
    const inicio = Date.now()
    setPreparando(0)
    try {
      const f = await ficheroParaNube(juego, setPreparando)
      if (!f) return avisar('No se ha podido preparar el fichero del juego')
      // Si ha tardado, el iPhone ya no cuenta el toque: se pide otro
      if (Date.now() - inicio > 1500) setListo(f)
      else await mandar(f)
    } catch (e) {
      registrar('error', 'No se pudo preparar un juego para Archivos', (e as Error)?.message ?? String(e))
      avisar('No se ha podido preparar el fichero del juego')
    } finally {
      setPreparando(null)
    }
  }
  const paso = (n: number, hecho: boolean) => (
    <span className={`grid size-7 shrink-0 place-items-center rounded-full texto-15 font-semibold ${hecho ? 'bg-green-600 text-white dark:bg-green-500' : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300'}`}>
      {hecho ? <Check size={16} strokeWidth={3} /> : n}
    </span>
  )
  const ocupado = preparando !== null || comprobar.comprobando !== null

  return (
    <Hoja abierta={!!pedido} alCerrar={() => !ocupado && alCerrar()} titulo="Pasar a iCloud">
      {juego && (
        <div data-testid="pasar-nube">
          <p className="pie-grupo mb-2">
            «{juego.nombre}» ocupa {tamano(pesoDescarga(juego))} en la app. Su partida, sus estados y su carátula se quedan siempre en el iPhone.
          </p>
          <div className="lista">
            <button className="fila gap-3" disabled={ocupado} onClick={() => void guardar()} data-foco-inicial>
              {paso(1, !!juego.copiaNube || !!juego.guardadoNube)}
              <span className="min-w-0 flex-1">
                <span className="block text-acento dark:text-acento-oscuro">{preparando !== null ? `Preparando el fichero, ${porciento(preparando)}` : listo ? 'Ya está listo: toca para guardarlo' : 'Guardar una copia en Archivos'}</span>
                <span className="block texto-13 text-zinc-500">Ponla en iCloud Drive, PuchiEmulator, {CONSOLAS_APP[consolaDe(juego.sistema)].nombre}. Si ya tienes el fichero del juego en iCloud, pasa al 2.</span>
              </span>
            </button>
            <div className="separador" />
            <button className="fila gap-3" disabled={ocupado} onClick={comprobar.elegir}>
              {paso(2, !!juego.copiaNube)}
              <span className="min-w-0 flex-1">
                <span className="block text-acento dark:text-acento-oscuro">{comprobar.comprobando !== null ? `Leyendo la copia, ${porciento(comprobar.comprobando)}` : 'Comprobar la copia'}</span>
                <span className="block texto-13 text-zinc-500">{juego.copiaNube ? estadoCopia(juego) : 'Elígela en Archivos: la app la lee entera y mira que sea igual que el juego.'}</span>
              </span>
            </button>
            <div className="separador" />
            <button
              className="fila gap-3 disabled:opacity-40"
              disabled={ocupado || !juego.copiaNube}
              onClick={() =>
                void quitarComprobados([juego]).then(async ([q]) => {
                  if (!q) return
                  await alCambiar(q)
                  alCerrar()
                })
              }
            >
              {paso(3, false)}
              <span className="min-w-0 flex-1">
                <span className="block text-acento dark:text-acento-oscuro">Quitar de la app</span>
                <span className="block texto-13 text-zinc-500">{juego.copiaNube ? `Libera ${tamano(pesoDescarga(juego))}.` : 'Cuando la copia esté comprobada.'}</span>
              </span>
            </button>
          </div>
          <p className="pie-grupo">
            {juego.tam > MAXIMO_HOJA
              ? 'Es grande para la hoja de compartir, así que el iPhone lo descarga: suele quedar en Descargas, dentro de iCloud Drive, y desde Archivos lo puedes mover a su carpeta. '
              : 'En la hoja que sale, elige «Guardar en Archivos» y la carpeta. '}
            La app no puede subirlo ella sola ni ver tu iCloud.
          </p>
          {comprobar.elemento}
        </div>
      )}
    </Hoja>
  )
}

/**
 * Al cerrar un juego de iCloud, el aviso para guardar también allí su partida, si hay algo nuevo (v0.136.0). Se puede
 * dejar pasar: la partida está siempre en el iPhone. Nunca encima de otro juego que se haya abierto mientras (`sinJuego`)
 */
export function useAvisoPartida(sinJuego: () => boolean): (id: string) => Promise<void> {
  const { avisar } = useInterfaz()
  return useCallback(
    async (id) => {
      const j = await leerJuego(id)
      if (!j?.enNube) return
      // El cierre guarda la partida y el punto donde se dejó
      await cierreDelJuego()
      if (!(await partidaSinCopiar(id))) return
      const p = await partidaParaArchivos(j, APP_VERSION).catch(() => null)
      if (!p) return
      const hecha = Date.now()
      const ofrecer = () =>
        sinJuego() &&
        avisar(`Partida de «${j.nombre}» guardada en el iPhone. ¿Una copia en iCloud?${p.sinRanuras ? ' Va sin los estados de las ranuras, que ocupan demasiado.' : ''}`, {
          texto: 'Guardar',
          fn: () =>
            void guardarEnArchivos(p.fichero).then(async (r) => {
              if (r === 'sin-permiso') return void ofrecer()
              if (r !== 'cancelado') await modificarJuego(id, (x) => ({ ...x, copiaPartida: hecha }))
            }),
        })
      ofrecer()
    },
    [avisar, sinJuego],
  )
}

/** Ajustes, Almacenamiento: pasar juegos a iCloud, comprobar sus copias, traerlos y añadir otros sin descargarlos */
export function HojaNube({ abierta, alCerrar, alCambiar }: { abierta: boolean; alCerrar: () => void; alCambiar: () => Promise<void> }) {
  const { avisar } = useInterfaz()
  const [juegos, setJuegos] = useState<Juego[]>([])
  const [pasar, setPasar] = useState<Juego | null>(null)
  const [zip, setZip] = useState<number | File | null>(null)
  const quitarComprobados = useQuitarComprobados()
  const leer = async () => setJuegos((await listarJuegos()).sort((a, b) => pesoDescarga(b) - pesoDescarga(a) || a.nombre.localeCompare(b.nombre, 'es')))
  const releer = async () => {
    await leer()
    await alCambiar()
  }
  const anadir = useAnadirJuegos(releer)
  const comprobar = useComprobar(releer)

  useEffect(() => {
    if (!abierta) return
    setZip(null)
    void leer()
  }, [abierta])

  const enElIphone = juegos.filter((j) => !j.enNube)
  const fuera = juegos.length - enElIphone.length
  const comprobados = enElIphone.filter((j) => j.copiaNube)
  const cartuchos = cartuchosEnLaApp(juegos)

  const mandarZip = async (f: File) => {
    const r = await guardarEnArchivos(f)
    if (r === 'sin-permiso') return setZip(f)
    setZip(null)
    if (r === 'cancelado') return
    for (const j of cartuchos) if (!j.copiaNube) await anotarGuardado(j.id)
    await releer()
    avisar('Cuando esté en Archivos, vuelve y toca «Comprobar copias guardadas» con ese mismo .zip')
  }
  const guardarCartuchos = async () => {
    if (zip instanceof File) return void mandarZip(zip)
    const inicio = Date.now()
    setZip(0)
    try {
      const f = await zipDeCartuchos(juegos, setZip)
      if (!f) return setZip(null)
      if (Date.now() - inicio > 1500) setZip(f)
      else await mandarZip(f)
    } catch (e) {
      setZip(null)
      registrar('error', 'No se pudo preparar el .zip de los cartuchos', (e as Error)?.message ?? String(e))
      avisar('No se ha podido preparar el .zip')
    }
  }
  const ocupado = comprobar.comprobando !== null || typeof zip === 'number'

  return (
    <>
      <Hoja abierta={abierta} alCerrar={() => !ocupado && alCerrar()} titulo="Juegos en iCloud">
        <p className="pie-grupo mb-2">
          <LeyendaNube /> La partida, los estados y la carátula se quedan siempre en el iPhone.
          {fuera ? ` Ahora hay ${plural(fuera, 'juego', 'juegos')} en iCloud.` : ''}
        </p>

        <p className="cabecera-grupo">Pasar juegos a iCloud</p>
        <div className="lista">
          {cartuchos.length > 1 && (
            <>
              <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void guardarCartuchos()}>
                {typeof zip === 'number' ? `Preparando los cartuchos, ${porciento(zip)}` : zip ? 'Ya está listo: toca para guardarlo' : `Guardar los ${cartuchos.length} cartuchos en un .zip`}
              </button>
              <div className="separador" />
            </>
          )}
          <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={comprobar.elegir}>
            {comprobar.comprobando !== null ? `Leyendo las copias, ${porciento(comprobar.comprobando)}` : 'Comprobar copias guardadas'}
          </button>
          {comprobados.length > 0 && (
            <>
              <div className="separador" />
              <button className="fila justify-between gap-3" disabled={ocupado} onClick={() => void quitarComprobados(comprobados).then(releer)}>
                <span className="text-acento dark:text-acento-oscuro">{comprobados.length === 1 ? 'Quitar de la app el comprobado' : `Quitar de la app los ${comprobados.length} comprobados`}</span>
                <span className="shrink-0 text-zinc-500">{tamano(comprobados.reduce((s, j) => s + pesoDescarga(j), 0))}</span>
              </button>
            </>
          )}
        </div>
        <p className="pie-grupo">
          Toca un juego de la lista de abajo para guardarlo en Archivos. Después, comprueba las copias: puedes elegir varias a la vez. Solo se quita de la app lo que está comprobado.
          {cartuchos.length > 1 ? ' El .zip de los cartuchos lleva una carpeta por consola: tócalo en Archivos y queda la biblioteca ordenada.' : ''}
        </p>

        <p className="cabecera-grupo mt-5">Traer juegos</p>
        <div className="lista">
          <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={anadir.abrir}>
            Tener juegos de iCloud en la app
          </button>
          <div className="separador" />
          <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={anadir.abrirSinDescargar}>
            Añadir juegos sin descargarlos
          </button>
        </div>
        <p className="pie-grupo">Para un viaje, elige en Archivos los ficheros de los juegos que te llevas, todos a la vez: se copian a la app y se juegan sin conexión. Los que añadas sin descargar se leen una vez para reconocerlos y no se guardan.</p>

        <p className="cabecera-grupo mt-5">En el iPhone</p>
        <div className="lista" data-testid="juegos-descargados">
          {!enElIphone.length && <p className="fila text-zinc-500">Ningún juego</p>}
          {enElIphone.map((j, i) => (
            <div key={j.id}>
              {i > 0 && <div className="separador" />}
              <button className="fila gap-3" aria-label={`${j.nombre}, ${tamano(pesoDescarga(j))}, ${estadoCopia(j)}`} disabled={ocupado} onClick={() => setPasar(j)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{j.nombre}</span>
                  <span className={`block texto-13 ${j.copiaNube ? 'text-green-700 dark:text-green-500' : 'text-zinc-500'}`}>
                    {SISTEMAS[j.sistema].nombre}, {estadoCopia(j).charAt(0).toLowerCase() + estadoCopia(j).slice(1)}
                  </span>
                </span>
                <span className="flex items-center gap-1 text-zinc-500">
                  {tamano(pesoDescarga(j))}
                  <ChevronRight size={18} className="text-zinc-400" />
                </span>
              </button>
            </div>
          ))}
        </div>
        {anadir.elementos}
        {comprobar.elemento}
      </Hoja>
      <HojaPasar juego={pasar} alCerrar={() => setPasar(null)} alCambiar={releer} />
    </>
  )
}
