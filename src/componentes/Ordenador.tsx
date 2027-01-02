/** Lo que la app solo enseña dentro del programa de Windows (v0.222.0): abrir un juego en su emulador y «Este ordenador» */
import { Trucos } from './Trucos'
import { conPrograma } from '../lib/codigosTrucos'
import { envios } from '../lib/trucos'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, ChevronRight, Laptop, Power } from 'lucide-react'
import { useFondo } from '../lib/fondoJuego'
import { listarJuegos, modificarJuego, type Juego } from '../lib/almacen'
import { alAbrir } from '../lib/biblioteca'
import { importarCopia } from '../lib/copias'
import { duracion } from '../lib/estadisticas'
import { cuando, plural, tamano } from '../lib/formato'
import { buscarCaratulasPendientes } from '../lib/caratulasAuto'
import {
  actualizarPrograma,
  ANADIR_EN_ORDENADOR,
  anadirNuevo,
  apuntarJugadas,
  bajarCopia,
  copiaParaEmpezar,
  copiasEnNube,
  DEL_ORDENADOR,
  discoDe,
  enElJuego,
  SIN_RAPIDOS,
  packsDeTexturas,
  ponerPack,
  quitarPack,
  firmaElegido, otroMando, ponerImagen,
  biosHalladas,
  equipo,
  EN_ORDENADOR,
  estadoPrograma,
  jugarAqui,
  juegosNuevos,
  liberarJuego,
  llevarBiblioteca,
  pararJuego,
  pedirSincro,
  partidasAnteriores,
  decirRecomendado,
  energia,
  olvidarAprendido,
  otraVentana,
  actualizarEmulador,
  ponerRecomendados,
  ponerVisual,
  versionesDeEmuladores,
  volverVersion,
  recomendadoPara,
  type Recomendado,
  ponerBios,
  volverAPartida,
  ponerEmulador,
  prepararEnvio,
  sitiosDe,
  traerBiblioteca,
  usarCarpeta,
  verCarpeta,
  versionNueva,
  type CopiaEnNube,
  type Equipo,
  type ImagenOrdenador,
  type JuegoNuevo,
  type Marcha,
  type SitioOrdenador,
} from '../lib/ordenador'
import { registrar, textoRegistro } from '../lib/registro'
import { CONSOLAS_APP, consolaDe, SISTEMAS } from '../lib/sistemas'
import { useAjustes } from '../lib/ajustes'
import { BotonesMando, BotonesPorConsola } from './BotonesMando'
import { MandoDeLaWii } from './MandoDeLaWii'
import { conectado, pedirPermiso } from '../lib/google'
import { sincronizar } from '../lib/sincro/drive'
import { AjustesSincronizar } from './Sincronizar'
import { Interruptor, Hoja, Segmentado, useInterfaz } from './Interfaz'
import { avisarJuegosCambiados, useJuegosCambiados } from './JuegosEnNube'

/* ---- Dónde está cada juego ---- */

let sitios: Record<string, SitioOrdenador> = {}
const oyentes = new Set<() => void>()
async function mirarSitios() {
  try {
    sitios = await sitiosDe(await listarJuegos())
    for (const f of oyentes) f()
  } catch {
    // El programa se está cerrando
  }
}

/** En el disco, en iCloud o en ninguno de los dos */
export const useSitio = (id: string): SitioOrdenador | undefined =>
  useSyncExternalStore(
    (f) => {
      oyentes.add(f)
      return () => oyentes.delete(f)
    },
    () => sitios[id],
  )

/* ---- En segundo plano ---- */

/** Las horas de los emuladores, lo nuevo del iPhone y lo de aquí para el iPhone, sin que haya que tocar nada */
export function useOrdenador() {
  const { avisar } = useInterfaz()
  const trabajando = useRef(false)
  const vuelta = useCallback(async () => {
    if (!EN_ORDENADOR || trabajando.current) return
    trabajando.current = true
    try {
      const { jugadas, sinActualizar } = await estadoPrograma()
      if (sinActualizar) avisar(`No se ha podido actualizar, y sigues con la versión de antes: ${sinActualizar}`)
      const horas = await apuntarJugadas(jugadas)
      const t = await traerBiblioteca()
      if (horas || t) avisarJuegosCambiados()
      // Lo jugado, al iPhone. Con el permiso caducado, la ventana de Google se abre y se cierra sola
      if (jugadas.length && conectado()) window.dispatchEvent(new CustomEvent('sincronizar-drive', { detail: 'solo' }))
      if (t && (t.juegos || t.sesiones)) avisar(`Al día con el iPhone${t.juegos ? `: ${plural(t.juegos, 'juego nuevo', 'juegos nuevos')}` : ''}`)
      await llevarBiblioteca()
    } catch (e) {
      registrar('aviso', 'Sin poner al día con el iPhone', (e as Error).message)
    } finally {
      trabajando.current = false
    }
  }, [avisar])
  useEffect(() => {
    if (!EN_ORDENADOR) return
    void vuelta().then(mirarSitios)
    const reloj = setInterval(() => void vuelta(), 60_000)
    const alVolver = () => void vuelta().then(mirarSitios)
    window.addEventListener('focus', alVolver)
    return () => {
      clearInterval(reloj)
      window.removeEventListener('focus', alVolver)
    }
  }, [vuelta])
  useJuegosCambiados(useCallback(() => (EN_ORDENADOR ? mirarSitios() : undefined), []))
  return vuelta
}

/** Instala la versión nueva: esta ventana se cierra y se abre la suya */
export async function actualizar() {
  await actualizarPrograma()
  setTimeout(() => window.close(), 300)
}

/** Al abrir la app, una vez: si hay versión nueva, se ofrece */
export function useVersionNueva() {
  const { avisar } = useInterfaz()
  useEffect(() => {
    if (!EN_ORDENADOR) return
    const t = setTimeout(() => {
      versionNueva().then(
        (v) => v.hay && avisar(`Hay una versión nueva, la ${v.version}`, { texto: 'Actualizar', fn: () => void actualizar().catch((e: Error) => avisar(e.message)) }),
        () => undefined,
      )
    }, 4000)
    return () => clearTimeout(t)
  }, [avisar])
}

/* ---- Jugar ---- */

const TEXTO: Partial<Record<Marcha['fase'], string>> = {
  buscando: 'Buscando el juego',
  trayendo: 'Trayendo el juego de iCloud',
  sacando: 'Preparando el juego',
  partidas: 'Poniendo al día tu partida',
}

/** Ya ha dicho que se juega sin mirar Google: por un rato no se le vuelve a preguntar */
let sinGoogle = 0
/**
 * Lo último del iPhone, antes de abrir un juego. El motivo si no se ha podido mirar: jugar sin saberlo acaba en dos partidas distintas
 * (v0.232.0). El permiso de Google dura una hora: su ventana se abre y se cierra sola si ya se había aceptado
 */
async function traerAntesDeJugar(): Promise<string | null> {
  if (!conectado() || Date.now() - sinGoogle < 30 * 60_000) return null
  if (!navigator.onLine) return 'No hay Internet.'
  try {
    const t = await pedirPermiso({ ordenador: true, solo: true })
    // Basta con que haya llegado lo del iPhone: la subida de lo de aquí sigue mientras se abre el juego
    await new Promise<void>((bien, mal) => {
      setTimeout(() => mal(new Error('Google Drive no contesta.')), 25_000)
      sincronizar(t, undefined, bien).then(() => bien(), (e: Error) => {
        registrar('aviso', 'Sin sincronizar por Google Drive', e.message)
        mal(e)
      })
    })
    return null
  } catch (e) {
    registrar('aviso', 'Sin mirar Google Drive antes de jugar', (e as Error).message)
    return (e as Error).message
  }
}

/** Desde que se toca un juego hasta que se cierra su emulador */
export function JugarEnOrdenador({ juego, soloBajar, yaAbierto, alCerrar, alAcabar }: { juego: Juego | null; soloBajar?: boolean; /** Se está jugando ya: la página se ha vuelto a abrir */ yaAbierto?: boolean; alCerrar: () => void; alAcabar: () => void }) {
  const { avisar } = useInterfaz()
  const [marcha, setMarcha] = useState<Marcha | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)
  const fin = useRef({ alCerrar, alAcabar })
  fin.current = { alCerrar, alAcabar }

  /*
   * Hasta que el programa contesta a lo que se le pide, lo que dice es del juego anterior (v0.225.0): abrir el mismo dos veces seguidas
   * lo daba por cerrado. Y si se cancela mientras se sincroniza, ya no se pide
   */
  const [pedido, setPedido] = useState(false)
  const vez = useRef(0)
  /** La imagen, los botones y los trucos con los que está abierto el juego */
  const abiertoCon = useRef('')
  const empezar = useCallback(
    async (elegida: '' | 'iphone' | 'windows' | 'aqui' = '', sinMirar = false) => {
      if (!juego) return
      const esta = ++vez.current
      setPedido(false)
      setFallo(null)
      setMarcha({ id: juego.id, fase: 'buscando', hecho: 0, ms: 0 })
      try {
        if (!DEL_ORDENADOR.includes(juego.sistema)) throw new Error(`${CONSOLAS_APP[consolaDe(juego.sistema)].nombre} todavía no se juega en el ordenador: por ahora, en el iPhone.`)
        if (sinMirar) sinGoogle = Date.now()
        const motivo = soloBajar || elegida ? null : await traerAntesDeJugar()
        if (esta !== vez.current) return
        if (motivo) return setMarcha({ id: juego.id, fase: 'elegir', hecho: 0, ms: 0, error: motivo, sinMirar: true })
        const con = await firmaElegido(juego)
        await jugarAqui(juego, elegida, soloBajar)
        abiertoCon.current = con
        if (esta === vez.current) setPedido(true)
      } catch (e) {
        if (esta === vez.current) setFallo((e as Error).message)
      }
    },
    [juego, soloBajar],
  )
  useEffect(() => {
    if (juego && yaAbierto) setPedido(true)
    else if (juego) void empezar()
    else {
      setMarcha(null)
      setFallo(null)
      setPedido(false)
    }
    return () => void vez.current++
  }, [juego, yaAbierto, empezar])

  useEffect(() => {
    if (!juego || fallo || !pedido) return
    let vivo = true
    let abierto = !!yaAbierto
    let sinContestar = 0
    const mirar = async () => {
      try {
        const { marcha: m } = await estadoPrograma()
        sinContestar = 0
        if (!vivo || m?.id !== juego.id) return
        setMarcha(m)
        if (m.fase === 'jugando' && !abierto) {
          abierto = true
          registrar('info', 'Juego abierto en el ordenador', { sistema: juego.sistema, emulador: m.emulador })
          await modificarJuego(juego.id, (j) => alAbrir(j))
        }
        if (m.fase === 'fallo') return setFallo(m.error ?? 'No se ha podido abrir.')
        if (m.fase === 'cerrado' || m.fase === 'listo') {
          vivo = false
          if (m.fase === 'listo') avisar('Ya está en este ordenador')
          else if (m.ms) avisar([`Has jugado ${duracion(m.ms)}`, ...(m.avisos ?? [])].join('. '))
          fin.current.alCerrar()
          fin.current.alAcabar()
        }
      } catch (e) {
        // Una sola vez sin contestar no es nada: soltarlo dejaría el juego abierto y sin menú
        if (vivo && ++sinContestar >= 8) setFallo((e as Error).message)
      }
    }
    void mirar()
    const reloj = setInterval(() => void mirar(), 500)
    return () => {
      vivo = false
      clearInterval(reloj)
    }
  }, [juego, fallo, pedido, yaAbierto, avisar])

  const enviar = async () => {
    try {
      await enviarRegistro(juego ?? undefined)
    } catch (e) {
      avisar((e as Error).message)
    }
  }
  // Si al seguir ha cambiado algo desde que se abrió, el juego se abre otra vez en el mismo punto. Se compara con cómo está abierto y no con
  // cómo estaba el menú al salir (v0.233.0): cambiar algo, tocar «Guardar» y volver al menú lo daba por puesto
  const menu = !!marcha?.menu
  useEffect(() => {
    // Con la ventana recién abierta no se sabe: lo que haya ahora
    if (menu && juego && !abiertoCon.current) void firmaElegido(juego).then((f) => (abiertoCon.current = f))
  }, [menu, juego])
  const hacer = async (que: Parameters<typeof enElJuego>[1]) => {
    if (!juego) return
    const rapidos = !SIN_RAPIDOS.includes(juego.sistema)
    // También si se sigue con otro mando: el emulador solo escucha al que tenía al abrirse
    const con = await firmaElegido(juego)
    const cambiaMando = otroMando() || !!marcha?.otroMando
    const otra = que === 'seguir' && rapidos && (cambiaMando || (!!abiertoCon.current && con !== abiertoCon.current))
    if (que === 'seguir' && !rapidos && cambiaMando) avisar('Este juego sigue con el mando con el que se abrió. Para cambiar, guarda dentro del juego, ciérralo y ábrelo con el otro')
    if (otra) avisar('Abriendo el juego otra vez en el mismo punto…')
    void enElJuego(juego, otra ? 'reabrir' : que).then(
      () => otra && (abiertoCon.current = con),
      (e: Error) => avisar(e.message),
    )
  }
  const m = marcha
  const seVa = m?.fase === 'trayendo' || m?.fase === 'sacando'
  // De la app al juego y de vuelta, siempre por negro (v0.225.0): toda la pantalla, con su nombre, en lugar de un panel
  const telon = !!juego && !soloBajar && !fallo && m?.fase !== 'elegir' && !m?.menu
  const fondo = useFondo(telon ? juego.id : undefined, undefined)
  return (
    <Hoja
      abierta={!!juego}
      clase={telon ? 'telon' : ''}
      alCerrar={() => {
        if (m?.fase === 'jugando' && !fallo) {
          if (m.menu && !m.cerrando) void hacer('seguir')
          return
        }
        vez.current++
        void pararJuego().catch(() => undefined)
        alCerrar()
      }}
      titulo={juego?.nombre}
    >
      {telon && fondo && <img src={fondo.url} alt="" aria-hidden className="fondo-telon" />}
      <div data-testid="jugar-ordenador">
        {fallo ? (
          <>
            <p className="texto-15" role="alert">
              {fallo}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button className="h-12 rounded-xl bg-zinc-200 texto-17 font-semibold dark:bg-zinc-800" onClick={() => void enviar()}>
                Enviar registro
              </button>
              <button className="boton-lleno" data-foco-inicial onClick={alCerrar}>
                Cerrar
              </button>
            </div>
            {/^Falta|^A RetroArch|no está\. En Ajustes/.test(fallo) && (
              <button
                className="boton-lleno mt-2 w-full"
                onClick={() => {
                  alCerrar()
                  window.dispatchEvent(new Event('puesta-en-marcha'))
                }}
              >
                Ver qué falta
              </button>
            )}
          </>
        ) : m?.fase === 'elegir' && m.error ? (
          <>
            <p className="texto-15 text-zinc-500" role="alert">
              {m.sinMirar ? 'No se ha podido mirar si has jugado después en el iPhone.' : 'No se ha podido poner la última partida del iPhone:'} {m.error}
            </p>
            <p className="mt-2 texto-15 text-zinc-500">Si juegas ahora, sigues con la de este ordenador.</p>
            <div className="mt-4 grid gap-2">
              <button className="boton-lleno" data-foco-inicial onClick={() => void empezar()}>
                Volver a probar
              </button>
              <button className="h-12 rounded-xl bg-zinc-200 texto-17 font-semibold dark:bg-zinc-800" onClick={() => void (m.sinMirar ? empezar('', true) : empezar('aqui'))}>
                {m.sinMirar ? 'Jugar sin mirarlo' : 'Jugar con la de este ordenador'}
              </button>
            </div>
          </>
        ) : m?.fase === 'elegir' ? (
          <>
            <p className="texto-15 text-zinc-500" role="alert">
              Has jugado en los dos sitios desde la última vez. ¿Con qué partida sigues? La otra se guarda en este ordenador.
            </p>
            <div className="mt-4 grid gap-2">
              <button className="boton-lleno" data-foco-inicial onClick={() => void empezar('iphone')}>
                La del iPhone{m.fechaAlli ? `, ${cuando(m.fechaAlli).toLowerCase()}` : ''}
              </button>
              <button className="h-12 rounded-xl bg-zinc-200 texto-17 font-semibold dark:bg-zinc-800" onClick={() => void empezar('windows')}>
                La de este ordenador{m.fechaAqui ? `, ${cuando(m.fechaAqui).toLowerCase()}` : ''}
              </button>
            </div>
          </>
        ) : m?.fase === 'jugando' && m.cerrando ? (
          <p className="texto-15 text-zinc-500" role="status">
            Cerrando el juego y guardando la partida…
          </p>
        ) : m?.fase === 'jugando' && m.menu && juego ? (
          <MenuDelJuego juego={juego} alHacer={(q) => void hacer(q)} />
        ) : m?.fase === 'jugando' ? (
          <p className="texto-15 text-zinc-500">Jugando en {m.emulador}. Al cerrarlo, tu partida y las horas se guardan solas.</p>
        ) : (
          <>
            <p className="texto-15 text-zinc-500" role="status">
              {TEXTO[m?.fase ?? 'buscando']}
              {seVa ? `, ${Math.floor((m?.hecho ?? 0) * 100)} %` : '…'}
            </p>
            {seVa && (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-300 dark:bg-zinc-800">
                <div className="h-full rounded-full bg-acento dark:bg-acento-oscuro" style={{ width: `${(m?.hecho ?? 0) * 100}%` }} />
              </div>
            )}
          </>
        )}
      </div>
    </Hoja>
  )
}

/** El menú encima del juego: lo mismo que en el iPhone, con los nombres de siempre */
function MenuDelJuego({ juego, alHacer }: { juego: Juego; alHacer: (que: Parameters<typeof enElJuego>[1]) => void }) {
  const estados = !SIN_RAPIDOS.includes(juego.sistema)
  // Dolphin solo acelera mientras se mantiene
  const avance = estados && juego.sistema !== 'gc' && juego.sistema !== 'wii'
  const fila = (texto: string, que: Parameters<typeof enElJuego>[1], derecha?: string) => (
    <button className="fila justify-between" onClick={() => alHacer(que)}>
      <span>{texto}</span>
      {derecha && <span className="text-zinc-500">{derecha}</span>}
    </button>
  )
  return (
    <div data-testid="menu-ordenador">
      <div className="lista">
        {fila('Seguir jugando', 'seguir')}
        {estados && (
          <>
            <div className="separador" />
            {fila('Guardar', 'guardar', 'Select y L1')}
            <div className="separador" />
            {fila('Cargar', 'cargar', 'Select y R1')}
          </>
        )}
        {avance && (
          <>
            <div className="separador" />
            {fila('Avance rápido', 'avance', 'Select y R2')}
          </>
        )}
        {juego.sistema === 'wiiu' && (
          <>
            <div className="separador" />
            {fila('Pantalla del mando', 'pantalla', 'Select y R3')}
          </>
        )}
      </div>
      {juego.sistema === 'wiiu' && <p className="pie-grupo">Con ella puesta, la palanca derecha mueve el puntero y, al apretarla, se toca. En la pantalla de la Ally, también con el dedo.</p>}
      {estados && <ImagenEnOrdenador juego={juego} enElJuego />}
      <ExtrasDelJuego juego={juego} enElJuego />
      {juego.sistema === 'wii' && <MandoDeLaWii juego={juego} />}
      {estados && juego.sistema !== 'wii' && (
        <>
          <p className="cabecera-grupo mt-5">Mando</p>
          <div className="lista">
            <BotonesMando id={juego.id} sistema={juego.sistema} />
          </div>
        </>
      )}
      <div className="lista mt-5">
        <button className="fila text-red-600 dark:text-red-500" onClick={() => alHacer('cerrar')}>
          Cerrar el juego
        </button>
      </div>
      <p className="pie-grupo">Se cierra guardando la partida del juego. Lo que no hayas guardado dentro del juego ni con «Guardar» se pierde.</p>
    </div>
  )
}

/** Deja los ficheros en iCloud Drive, para adjuntarlos en el chat desde el iPhone: en la consola no hay ratón */
async function enviarRegistro(j?: Juego, todo = false): Promise<string> {
  const r = await prepararEnvio(textoRegistro(), j, todo)
  return `${plural(r.ficheros.length, 'fichero guardado', 'ficheros guardados')} en iCloud Drive, PuchiEmulator, «Para enviar»: adjúntalos en el chat desde el iPhone${r.grandes.length ? `. Pasan de 30 MB y no caben: ${r.grandes.join(', ')}` : ''}`
}

/* ---- En las opciones de un juego ---- */

export function OpcionesEnOrdenador({ juego, alBajar }: { juego: Juego; alBajar: () => void }) {
  const { avisar, confirmar, elegir } = useInterfaz()
  const sitio = useSitio(juego.id)
  const [ocupado, setOcupado] = useState(false)
  if (!DEL_ORDENADOR.includes(juego.sistema)) return null
  const hacer = (f: () => Promise<string>) => {
    setOcupado(true)
    void f()
      .then((t) => t && avisar(t), (e: Error) => avisar(e.message))
      .finally(() => {
        setOcupado(false)
        void mirarSitios()
      })
  }
  const anteriores = async () => {
    const l = await partidasAnteriores(juego)
    if (!l.length) return 'Aún no hay ninguna: se guarda una al cerrar el juego, si ha guardado la partida'
    const cuando = (f: number) => new Date(f).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    const i = await elegir({ primera: true, titulo: 'Partidas anteriores', opciones: l.map((p, n) => `${cuando(p.fecha)}${n ? '' : ', la última'}`) })
    if (i === null || i < 0) return ''
    if (!(await confirmar({ titulo: `¿Volver a la del ${cuando(l[i].fecha)}?`, mensaje: 'La partida de ahora se guarda antes en esta misma lista.', aceptar: 'Volver' }))) return ''
    await volverAPartida(juego, l[i].nombre)
    return 'Partida puesta. La de antes queda la primera de la lista'
  }
  return (
    <>
      <ImagenEnOrdenador juego={juego} />
      <ExtrasDelJuego juego={juego} />
      {juego.sistema === 'wii' && <MandoDeLaWii juego={juego} />}
      {juego.sistema !== 'wii' && <p className="cabecera-grupo mt-5">Mando</p>}
      {juego.sistema === 'x360' ? (
        <p className="pie-grupo">Cada botón en su sitio. Select con Start, el menú. Sin guardados rápidos: guarda dentro del juego.</p>
      ) : SIN_RAPIDOS.includes(juego.sistema) ? (
        <>
          <div className="lista">
            <BotonesMando id={juego.id} sistema={juego.sistema} />
          </div>
          <p className="pie-grupo">Select con Start, el menú. Sin guardados rápidos: guarda dentro del juego.{juego.sistema === 'wiiu' ? ' Con Select y R3 sale la pantalla del mando.' : ''}</p>
          {juego.sistema === 'wiiu' && <MandoDeLaWii juego={juego} />}
        </>
      ) : juego.sistema === 'wii' ? (
        <p className="pie-grupo">{ATAJOS}</p>
      ) : (
        <>
          <div className="lista">
            <BotonesMando id={juego.id} sistema={juego.sistema} />
          </div>
          <p className="pie-grupo">{ATAJOS}</p>
        </>
      )}
      <p className="cabecera-grupo mt-5">En este ordenador</p>
      <div className="lista" data-testid="opciones-ordenador">
        {sitio === 'icloud' && (
          <button className="fila justify-between" onClick={alBajar}>
            <span className="text-acento dark:text-acento-oscuro">Traer de iCloud</span>
            <span className="text-zinc-500">{tamano(juego.tam)}</span>
          </button>
        )}
        {sitio === 'aqui' && (
          <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={ocupado} onClick={() => hacer(async () => (await liberarJuego(juego), 'El juego se queda en iCloud'))}>
            Liberar su espacio
          </button>
        )}
        {!sitio && <p className="fila text-zinc-500">No está en la carpeta de juegos ni en iCloud Drive</p>}
        <div className="separador" />
        <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={ocupado} onClick={() => hacer(anteriores)}>
          Partidas anteriores
        </button>
        <div className="separador" />
        <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={ocupado} onClick={() => hacer(() => enviarRegistro(juego, true))}>
          Enviar registro, guardados y capturas
        </button>
      </div>
      <p className="pie-grupo">Al cerrar el juego se guarda en iCloud una copia de su partida, hasta quince. «Partidas anteriores» vuelve a una de ellas sin tocar las de los demás juegos.</p>
      <p className="pie-grupo">Para estudiar un problema: junta el registro, los guardados rápidos y las capturas de hoy de este juego y los deja en iCloud, para adjuntarlos en el chat desde el iPhone. En PlayStation 2, un fotograma se captura con Select e Y mientras juegas.</p>
    </>
  )
}

/** Trucos y texturas en HD, con lo mismo que la app del iPhone */
function ExtrasDelJuego({ juego, enElJuego }: { juego: Juego; enElJuego?: boolean }) {
  const { avisar, confirmar, elegir } = useInterfaz()
  const { imagenOrdenador } = useAjustes()
  const [trucos, setTrucos] = useState(false)
  const [disco, setDisco] = useState<Awaited<ReturnType<typeof discoDe>> | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const conTrucos = ['ps2', 'gc', 'psx'].includes(juego.sistema)
  const conTexturas = ['ps2', 'gc', 'wii'].includes(juego.sistema)
  const mirar = useCallback(() => discoDe(juego).then(setDisco, () => setDisco({ serie: juego.serie ?? '', suma: '', texturas: false })), [juego])
  useEffect(() => {
    if (conTrucos || conTexturas) void mirar()
  }, [conTrucos, conTexturas, mirar])
  if (!conTrucos && !conTexturas) return null
  const suya: ImagenOrdenador = imagenOrdenador?.[juego.id] ?? {}
  const poner = (texturas: boolean) => ponerImagen(juego.id, { texturas })
  const pack = async () => {
    const { packs, carpeta } = await packsDeTexturas()
    if (!packs.length) return avisar(`Deja el pack, en .zip, .7z o .rar, en «${carpeta}» o en iCloud Drive, PuchiEmulator, Texturas`)
    const i = await elegir({ primera: true, titulo: 'Pack de texturas', opciones: packs.map((p) => `${p.nombre}, ${tamano(p.tam)}`) })
    if (i === null || i < 0) return
    if (disco?.texturas && !(await confirmar({ titulo: '¿Cambiar las texturas?', mensaje: 'Se quitan las que tiene este juego ahora.', aceptar: 'Cambiar' }))) return
    setOcupado(true)
    try {
      await ponerPack(juego, packs[i].ruta)
      poner(true)
      avisar('Texturas puestas')
    } finally {
      setOcupado(false)
      void mirar()
    }
  }
  const quitar = async () => {
    if (!(await confirmar({ titulo: '¿Quitar las texturas?', mensaje: 'Se borran de este ordenador. El fichero del pack no se toca.', aceptar: 'Quitar' }))) return
    await quitarPack(juego)
    poner(false)
    void mirar()
  }
  const fallo = (e: unknown) => avisar((e as Error).message)
  return (
    <>
      <div className="lista mt-5" data-testid="extras-ordenador">
        {conTrucos && (
          <button className="fila justify-between" onClick={() => setTrucos(true)} disabled={!disco}>
            <span>Trucos</span>
            <ChevronRight size={18} className="text-zinc-400" />
          </button>
        )}
        {conTrucos && conTexturas && <div className="separador" />}
        {conTexturas &&
          (disco?.texturas ? (
            <>
              <div className="fila justify-between">
                <span>Texturas en HD</span>
                <Interruptor etiqueta="Texturas en HD" activo={suya.texturas !== false} alCambiar={poner} />
              </div>
              {!enElJuego && (
                <>
                  <div className="separador" />
                  <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void pack().catch(fallo)}>
                    Cambiar el pack
                  </button>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" disabled={ocupado} onClick={() => void quitar().catch(fallo)}>
                    Quitar las texturas
                  </button>
                </>
              )}
            </>
          ) : (
            <button className="fila justify-between" disabled={ocupado || !disco || enElJuego} onClick={() => void pack().catch(fallo)}>
              <span>Texturas en HD</span>
              <span className="text-zinc-500">{ocupado ? 'Poniendo…' : 'Ninguna'}</span>
            </button>
          ))}
      </div>
      <Hoja oscura abierta={trucos} alCerrar={() => setTrucos(false)} titulo="Trucos">
        {trucos && disco && (
          <Trucos
            juego={{ id: juego.id, nombre: juego.nombre, sistema: juego.sistema, serie: disco.serie || juego.serie }}
            suma={async () => disco.suma}
            alPoner={(t) => Promise.resolve({ fuera: conPrograma(juego.sistema) ? envios(t.filter((x) => x.activo), juego.sistema).fuera : [] })}
            alVolver={() => setTrucos(false)}
          />
        )}
      </Hoja>
    </>
  )
}

/** La resolución y la imagen de un juego, con los nombres de siempre */
function ImagenEnOrdenador({ juego, enElJuego }: { juego: Juego; enElJuego?: boolean }) {
  const { imagenOrdenador } = useAjustes()
  const suya: ImagenOrdenador = imagenOrdenador?.[juego.id] ?? {}
  const [rec, setRec] = useState<Recomendado | null>(null)
  const mirar = useCallback(() => void recomendadoPara(juego).then(setRec, () => undefined), [juego])
  useEffect(mirar, [mirar])
  const poner = (c: Partial<ImagenOrdenador>) => ponerImagen(juego.id, c)
  const fila = <T extends string>(titulo: string, valor: T, opciones: [T, string][], alCambiar: (v: T) => void) => (
    <div className="fila flex-col items-stretch gap-2 py-3">
      <span>{titulo}</span>
      <Segmentado<T> etiqueta={titulo} valor={valor} opciones={opciones} alCambiar={alCambiar} />
    </div>
  )
  return (
    <>
      <p className="cabecera-grupo mt-5">Imagen</p>
      <div className="lista" data-testid="imagen-ordenador">
        {fila('Resolución', String(suya.escala ?? 'auto'), [['auto', 'Auto'], ['1', 'x1'], ['2', 'x2'], ['3', 'x3'], ['4', 'x4']], (v) => poner({ escala: v === 'auto' ? undefined : (Number(v) as ImagenOrdenador['escala']) }))}
        {juego.sistema !== 'wiiu' && <div className="separador" />}
        {juego.sistema !== 'wiiu' && fila('Mejorar imagen', suya.mejora ?? 'auto', [['auto', 'Auto'], ['no', 'No'], ['bordes', 'Bordes'], ['nitida', 'Nítida']], (v) => poner({ mejora: v === 'auto' ? undefined : (v as ImagenOrdenador['mejora']) }))}
        {juego.sistema === 'switch' && (
          <>
            <div className="separador" />
            {fila('Consola', suya.consola ?? 'auto', [['auto', 'Auto'], ['portatil', 'En la mano'], ['tele', 'En la tele']], (v) => poner({ consola: v === 'auto' ? undefined : (v as ImagenOrdenador['consola']) }))}
            {!enElJuego && (
              <>
                <div className="separador" />
                {fila('Emulador', suya.emulador ?? 'ryubing', [['ryubing', 'Ryubing'], ['eden', 'Eden']], (v) => poner({ emulador: v === 'eden' ? 'eden' : undefined }))}
              </>
            )}
          </>
        )}
        {!['x360', 'ps3', 'wiiu', 'switch'].includes(juego.sistema) && (
          <>
            <div className="separador" />
            {fila('Panorámico', suya.panoramico ?? 'auto', [['auto', 'Auto'], ['no', 'No'], ['juego', 'El del juego'], ['forzado', 'Forzado']], (v) => poner({ panoramico: v === 'auto' ? undefined : (v as ImagenOrdenador['panoramico']) }))}
          </>
        )}
      </div>
      <p className="pie-grupo">{enElJuego ? 'Al seguir, el juego se abre otra vez en el mismo punto. ' : 'Se aplica al abrir el juego. '}</p>
      {rec && (
        <p className="pie-grupo" data-testid="recomendado">
          {decirRecomendado(rec, suya)}
        </p>
      )}
      {rec?.activos && !!rec.aprendido.escala && !enElJuego && (
        <div className="lista mt-3">
          <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void olvidarAprendido(juego).then(mirar, () => undefined)}>
            Volver a ajustarlo desde el principio
          </button>
        </div>
      )}
    </>
  )
}

/* ---- Apagar ---- */

/** El botón de apagado del inicio (v0.225.0): la consola se apaga o se duerme con el mando, sin pasar por Windows */
export function BotonEnergia() {
  const { avisar, elegir, confirmar } = useInterfaz()
  const abrir = async () => {
    const que = (['suspender', 'apagar', 'reiniciar', 'salir'] as const)[(await elegir({ primera: true, titulo: 'Este ordenador', opciones: ['Suspender', 'Apagar', 'Reiniciar', 'Salir a Windows'] })) ?? -1]
    if (!que) return
    if (que !== 'suspender' && que !== 'salir' && !(await confirmar({ titulo: que === 'apagar' ? '¿Apagar?' : '¿Reiniciar?', mensaje: 'Antes se guarda lo que quede por guardar.', aceptar: que === 'apagar' ? 'Apagar' : 'Reiniciar' }))) return
    if (que === 'salir') return window.close()
    await energia(que).catch((e: Error) => avisar(e.message))
  }
  return (
    <button className="boton-icono" aria-label="Apagar" onClick={() => void abrir()}>
      <Power size={21} />
    </button>
  )
}

/* ---- El tamaño de la app ---- */

/** Si la pantalla cambia (de la consola a la tele), la ventana ya no tiene la altura para la que se abrió: se abre otra vez con la suya */
export function useTamanoDePantalla() {
  useEffect(() => {
    if (!EN_ORDENADOR) return
    let t = 0
    const mirar = () => {
      clearTimeout(t)
      t = window.setTimeout(async () => {
        const alto = window.innerHeight
        if (!matchMedia('(display-mode: fullscreen)').matches || (alto > 340 && alto < 520)) return
        // Con un juego abierto, o recién cambiada, se deja para después: si no, la app se quedaba enorme al quitar la tele
        if (Date.now() - Number(sessionStorage.getItem('puchi-ventana') ?? 0) < 60_000) return mirar()
        const { marcha } = await estadoPrograma().catch(() => ({ marcha: null }))
        if (marcha && !['cerrado', 'listo', 'fallo', 'elegir'].includes(marcha.fase)) return mirar()
        sessionStorage.setItem('puchi-ventana', String(Date.now()))
        await otraVentana().then(() => window.close(), () => undefined)
      }, 2500)
    }
    window.addEventListener('resize', mirar)
    return () => {
      clearTimeout(t)
      window.removeEventListener('resize', mirar)
    }
  }, [])
}

/** La BIOS, el firmware o las claves que haya dejado el usuario en sus carpetas, puestos en su emulador. Dice cómo ha ido */
export function useBuscarBios() {
  const { elegir } = useInterfaz()
  return async (s: Equipo['consolas'][number]['sistema']) => {
    const l = await biosHalladas(s)
    if (s === 'switch') {
      if (!l.length) return 'Saca de tu consola las claves (prod.keys) y el firmware, déjalos en la carpeta de juegos, dentro de «Switch», y vuelve a tocar'
      await ponerBios(s, '')
      return 'Claves y firmware de Switch puestos'
    }
    if (!l.length && s === 'ps3') return 'Descarga PS3UPDAT.PUP de la web de PlayStation (Soporte, actualización del software de PS3), déjalo en la carpeta de juegos o en iCloud Drive y vuelve a tocar'
    if (!l.length) return `No encuentro la BIOS de ${SISTEMAS[s].nombre}. Déjala en iCloud Drive o en la carpeta de juegos y vuelve a buscar`
    const nombre = (r: string) => r.split(/[\\/]/).pop()!
    const cual = l.length === 1 ? 0 : await elegir({ primera: true, titulo: `BIOS de ${SISTEMAS[s].nombre}`, opciones: l.map(nombre) })
    if (cual === null || cual < 0) return
    await ponerBios(s, l[cual])
    return s === 'ps3' ? 'Firmware de PlayStation 3 instalado' : `BIOS puesta: ${nombre(l[cual])}`
  }
}

/* ---- Ajustes, Este ordenador ---- */

const ATAJOS = 'Con los controles de la consola o con cualquier mando por Bluetooth: se juega con el último que se ha tocado. Mientras juegas: Select con Start (Create con Options, en el de PlayStation 5), el menú; con L1, guardar; con R1, cargar; y con R2, avance rápido. Igual que en el iPhone.'

/** Elegir en una lista con el mando, en lugar de en la ventana de Windows */
function HojaElegirCarpeta({ que, alCerrar, alElegir }: { que: 'icloud' | 'juegos' | null; alCerrar: () => void; alElegir: (ruta: string) => void }) {
  const { avisar } = useInterfaz()
  const [v, setV] = useState<Awaited<ReturnType<typeof verCarpeta>> | null>(null)
  const ir = useCallback((ruta: string) => verCarpeta(ruta).then(setV, (e: Error) => avisar(e.message)), [avisar])
  useEffect(() => {
    setV(null)
    if (que) void ir('')
  }, [que, ir])
  return (
    <Hoja abierta={!!que} alCerrar={alCerrar} titulo={que === 'icloud' ? 'Carpeta de iCloud Drive' : 'Carpeta de juegos'}>
      {v?.ruta && <p className="mb-2 break-all px-1 texto-13 text-zinc-500">{v.ruta}</p>}
      <div className="lista" data-testid="elegir-carpeta">
        {v?.ruta && (
          <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void ir(v.arriba)}>
            Subir
          </button>
        )}
        {v?.carpetas.map((c) => (
          <div key={c.ruta}>
            <div className="separador" />
            <button className="fila" onClick={() => void ir(c.ruta)}>
              <span className="truncate">{c.nombre}</span>
            </button>
          </div>
        ))}
        {v && !v.carpetas.length && <p className="fila text-zinc-500">Sin más carpetas</p>}
      </div>
      {v?.ruta && (
        <div data-pie className="pie-hoja -mx-4 mt-4 border-t border-zinc-300/70 bg-[#F2F2F7] px-4 pt-3 dark:border-zinc-700 dark:bg-zinc-950">
          <button className="boton-lleno w-full py-3" onClick={() => alElegir(v.ruta)}>
            Usar esta carpeta
          </button>
        </div>
      )}
    </Hoja>
  )
}

const FALTA = { emulador: 'Instalar', nucleo: 'Instalar', tarjeta: 'Preparar', bios: 'Buscar la BIOS' } as const
/** La Switch no lleva BIOS */
const falta = (c: Equipo['consolas'][number]) => (c.sistema === 'switch' && c.falta === 'bios' ? 'Buscar las claves' : FALTA[c.falta ?? 'emulador'])

export function EsteOrdenador() {
  const { avisar, confirmar } = useInterfaz()
  const [nueva, setNueva] = useState<string | null>(null)
  const [carpeta, setCarpeta] = useState<'icloud' | 'juegos' | null>(null)
  const [e, setE] = useState<Equipo | null>(null)
  const [haciendo, setHaciendo] = useState<string | null>(null)
  const mirar = useCallback(() => equipo().then(setE, (x: Error) => avisar(x.message)), [avisar])
  useEffect(() => void mirar(), [mirar])
  useEffect(() => void versionNueva().then((v) => v.hay && setNueva(v.version), () => undefined), [])
  const hacer = async (que: string, f: () => Promise<string | void>) => {
    setHaciendo(que)
    try {
      const t = await f()
      if (t) avisar(t)
    } catch (x) {
      avisar((x as Error).message)
    } finally {
      setHaciendo(null)
      await mirar()
      void mirarSitios()
    }
  }
  const buscarBios = useBuscarBios()
  /** Uno detrás de otro: el que falla se queda como estaba y no para a los demás */
  const actualizarTodos = async () => {
    const l = await versionesDeEmuladores()
    const nuevas = l.filter((x) => x.nueva)
    const sinMirar = l.filter((x) => x.error)
    if (!nuevas.length) return sinMirar.length ? `No se ha podido mirar: ${sinMirar.map((x) => x.nombre).join(', ')}` : 'Todos están en la última versión'
    const si = await confirmar({
      titulo: `Hay versión nueva de ${nuevas.map((x) => x.nombre).join(', ')}`,
      mensaje: 'Tus partidas y ajustes no se tocan. Los guardados rápidos de antes pueden no abrirse con la versión nueva: si tienes alguno a medias, guarda primero dentro del juego. Se puede volver a la versión de antes.',
      aceptar: 'Actualizar',
    })
    if (!si) return
    const mal: string[] = []
    for (const x of nuevas) await actualizarEmulador(x.clave).catch((f: Error) => mal.push(`${x.nombre}: ${f.message}`))
    return mal.length ? mal.join('. ') : `${plural(nuevas.length, 'emulador actualizado', 'emuladores actualizados')}`
  }
  const alDiaConICloud = async () => {
    const r = await pedirSincro<{ traido: { puestas?: string[]; choques?: string[] } | null; avisos: string[] }>('sincronizar')
    const t = await traerBiblioteca()
    await llevarBiblioteca()
    if (t) avisarJuegosCambiados()
    const puestas = r.traido?.puestas?.length ?? 0
    const partes = [puestas ? plural(puestas, 'partida actualizada', 'partidas actualizadas') : 'Todo al día', ...(r.traido?.choques?.length ? [`Jugado en los dos sitios, se elige al abrirlo: ${r.traido.choques.join(', ')}`] : []), ...r.avisos]
    return partes.join('. ')
  }
  const fila = (texto: string, f: () => Promise<string | void>, derecha?: string) => (
    <button className="fila justify-between disabled:opacity-40" disabled={!!haciendo} onClick={() => void hacer(texto, f)}>
      <span className="text-acento dark:text-acento-oscuro">{haciendo === texto ? `${texto}…` : texto}</span>
      {derecha && <span className="ml-3 truncate text-zinc-500">{derecha}</span>}
    </button>
  )
  if (!e) return <p className="pie-grupo">Mirando el ordenador…</p>
  return (
    <div data-testid="este-ordenador">
      <div className="lista mb-5">
        <button className="fila justify-between" onClick={() => window.dispatchEvent(new Event('puesta-en-marcha'))}>
          <span>Puesta en marcha</span>
          <span className="flex items-center gap-1 texto-15 text-zinc-500">
            Qué está listo y qué falta
            <ChevronRight size={18} className="text-zinc-400" />
          </span>
        </button>
      </div>
      <p className="cabecera-grupo">Consolas</p>
      <div className="lista">
        {e.consolas.map((c, i) => (
          <div key={c.otro ?? c.sistema}>
            {i > 0 && <div className="separador" />}
            <div className="fila justify-between gap-3">
              <span className="min-w-0">
                <span className="block">{c.otro ? 'Switch, con Eden' : SISTEMAS[c.sistema].nombre}</span>
                {c.otro ? <span className="block texto-13 text-zinc-500">Para los juegos que no vayan bien con Ryubing</span> : c.emulador && <span className="block texto-13 text-zinc-500">{c.emulador}</span>}
              </span>
              {c.listo ? (
                <Check size={20} className="text-green-600 dark:text-green-500" aria-label="Lista" />
              ) : (
                <button
                  className="boton-texto shrink-0 disabled:opacity-40"
                  disabled={!!haciendo}
                  onClick={() => void hacer(c.otro ?? c.sistema, async () => (c.falta === 'bios' ? buscarBios(c.sistema) : c.falta === 'tarjeta' ? (await pedirSincro('preparar', { clave: c.clave }), 'Listo para pasar partidas con el iPhone') : (await ponerEmulador(c.otro ?? c.sistema), c.otro ? 'Eden instalado' : `${SISTEMAS[c.sistema].nombre} instalada`)))}
                >
                  {haciendo === (c.otro ?? c.sistema) ? (c.falta === 'bios' ? 'Buscando…' : c.falta === 'tarjeta' ? 'Preparando…' : 'Instalando…') : falta(c)}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="pie-grupo">Los emuladores se bajan de su web oficial y quedan con el mando y la pantalla de la consola ya puestos. Los que ya tengas instalados se usan como están. La BIOS la pones tú. «Preparar» pasa su tarjeta de memoria a una carpeta, para llevar las partidas al iPhone; la de antes no se toca.</p>

      {(e.puestos.length > 0 || !e.visual) && (
        <>
          <p className="cabecera-grupo mt-5">Versiones</p>
          <div className="lista" data-testid="versiones">
            {!e.visual && fila('Instalar el Visual C++ de Microsoft', async () => (await ponerVisual(), 'Instalado'), 'Falta')}
            {!e.visual && e.puestos.length > 0 && <div className="separador" />}
            {e.puestos.length > 0 && fila('Actualizar los emuladores', actualizarTodos)}
            {e.puestos
              .filter((x) => x.volver)
              .map((x) => (
                <div key={x.clave}>
                  <div className="separador" />
                  {fila(`Poner la otra versión guardada de ${x.nombre}`, async () => (await volverVersion(x.clave), `${x.nombre}, con la otra versión`))}
                </div>
              ))}
          </div>
          <p className="pie-grupo">Solo los que ha instalado la app, y solo cuando lo pides. Si uno va bien, no hace falta cambiarlo.</p>
        </>
      )}

      <p className="cabecera-grupo mt-5">Pantalla</p>
      <div className="lista" data-testid="tamano-app">
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>Tamaño de la app</span>
          <Segmentado
            etiqueta="Tamaño de la app"
            soloA
            valor={e.tamano}
            opciones={[['auto', 'Auto'], ['normal', 'Normal'], ['grande', 'Grande']]}
            alCambiar={(v) => v !== e.tamano && void otraVentana(v).then(() => window.close(), (x: Error) => avisar(x.message))}
          />
        </div>
      </div>
      <p className="pie-grupo">«Auto»: normal en la pantalla de la consola y grande en una tele. Al cambiarlo, la app se cierra y se abre otra vez. No cambia los juegos.</p>

      <p className="cabecera-grupo mt-5">Ajustes recomendados</p>
      <div className="lista" data-testid="recomendados">
        <div className="fila justify-between">
          <span>Imagen de cada juego</span>
          <Interruptor etiqueta="Ajustar la imagen sola" activo={e.recomendados} alCambiar={(si) => void ponerRecomendados(si ? 'imagen' : 'sin-imagen').then(mirar, (x: Error) => avisar(x.message))} />
        </div>
        <div className="separador" />
        <div className="fila justify-between">
          <span>Pantalla a 60 Hz y máximo rendimiento</span>
          <Interruptor etiqueta="Pantalla a 60 Hz y máximo rendimiento" activo={e.pantalla} alCambiar={(si) => void ponerRecomendados(si ? 'pantalla' : 'sin-pantalla').then(mirar, (x: Error) => avisar(x.message))} />
        </div>
      </div>
      <p className="pie-grupo">La app elige la resolución de lo que dejes en «Auto» según juegues en la mano, enchufada o en la tele, y la corrige con lo que le cueste cada juego a esta consola. Lo que elijas a mano no lo toca. La pantalla y la energía cambian solo mientras juegas; el máximo rendimiento, solo enchufada. En Armoury Crate, lo mejor es «Turbo» enchufada y «Rendimiento» con batería.</p>

      <p className="cabecera-grupo mt-5">Mando</p>
      <div className="lista">
        <BotonesPorConsola />
      </div>
      <p className="pie-grupo">{ATAJOS}</p>

      <div className="mt-5">
        <AjustesSincronizar />
      </div>
      <p className="cabecera-grupo mt-5">iCloud</p>
      <div className="lista">
        {fila('Poner al día con lo de iCloud', alDiaConICloud)}
        <div className="separador" />
        {fila('Carpeta de iCloud Drive', async () => setCarpeta('icloud'), e.icloud ? 'Encontrada' : 'No la encuentro')}
      </div>
      <p className="pie-grupo">De ahí salen los juegos y las copias. También lo que se envía con un fichero, sin Google Drive.</p>

      <p className="cabecera-grupo mt-5">Juegos</p>
      <div className="lista">{fila('Carpeta de juegos', async () => setCarpeta('juegos'), e.juegos)}</div>
      <p className="pie-grupo">Se buscan ahí y en toda la carpeta de iCloud Drive. Uno que esté en iCloud se trae al tocarlo.</p>

      <div className="lista mt-5">
        {nueva
          ? fila(`Actualizar a la ${nueva}`, actualizar)
          : fila('Buscar actualización', async () => {
              const v = await versionNueva()
              if (v.hay) setNueva(v.version)
              else return `Tienes la última versión (${e.version})`
            })}
        <div className="separador" />
        {fila('Enviar el registro', () => enviarRegistro())}
        {!e.instalado && (
          <>
            <div className="separador" />
            {fila('Instalar en este ordenador', async () => {
              await pedirSincro('instalar')
              window.close()
            })}
          </>
        )}
        <div className="separador" />
        {fila('Salir', async () => window.close())}
      </div>
      <p className="pie-grupo">Versión {e.version}.</p>
      <HojaElegirCarpeta
        que={carpeta}
        alCerrar={() => setCarpeta(null)}
        alElegir={(ruta) => {
          const c = carpeta!
          setCarpeta(null)
          void hacer('Carpeta', async () => void (await usarCarpeta(c, ruta)))
        }}
      />
    </div>
  )
}

/* ---- «+»: lo que hay en la carpeta y no en la biblioteca ---- */

export function AnadirEnOrdenador() {
  const { avisar } = useInterfaz()
  const [nuevos, setNuevos] = useState<JuegoNuevo[] | null>(null)
  const [haciendo, setHaciendo] = useState<string | null>(null)
  useEffect(() => {
    const abrir = () => {
      void listarJuegos()
        .then(juegosNuevos)
        .then(setNuevos, (e: Error) => avisar(e.message))
    }
    window.addEventListener(ANADIR_EN_ORDENADOR, abrir)
    return () => window.removeEventListener(ANADIR_EN_ORDENADOR, abrir)
  }, [avisar])
  const anadir = async (l: JuegoNuevo[]) => {
    let n = 0
    try {
      for (const j of l) {
        setHaciendo(l.length > 1 ? `Añadiendo ${n + 1} de ${l.length}` : 'Añadiendo')
        await anadirNuevo(j)
        n++
      }
      avisar(`${plural(n, 'juego añadido', 'juegos añadidos')}: también saldrán en el iPhone`)
    } catch (e) {
      avisar((e as Error).message)
    } finally {
      setHaciendo(null)
      setNuevos((v) => v?.filter((x) => !l.slice(0, n).includes(x)) ?? null)
      avisarJuegosCambiados()
      void buscarCaratulasPendientes().then(avisarJuegosCambiados, () => undefined)
    }
  }
  return (
    <Hoja abierta={!!nuevos} alCerrar={() => !haciendo && setNuevos(null)} titulo="Añadir juegos">
      {nuevos?.length ? (
        <div className="lista" data-testid="juegos-nuevos">
          {nuevos.map((j, i) => (
            <div key={j.ruta}>
              {i > 0 && <div className="separador" />}
              <button className="fila disabled:opacity-40" disabled={!!haciendo} onClick={() => void anadir([j])}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{j.nombre}</span>
                  <span className="block texto-13 text-zinc-500">
                    {SISTEMAS[j.sistema].nombre}, {tamano(j.tam)}
                  </span>
                </span>
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="texto-15 text-zinc-500">No hay juegos nuevos. Copia los ficheros en la carpeta de juegos, dentro de «PS2», «GameCube» o «PS1», y vuelve a entrar. Los que pasaste a iCloud desde el iPhone ya están en la biblioteca.</p>
      )}
      <button className="boton-lleno mt-4 w-full disabled:opacity-60" disabled={!!haciendo} onClick={() => (nuevos?.length ? void anadir(nuevos) : setNuevos(null))}>
        {haciendo ? `${haciendo}…` : nuevos?.length ? `Añadir ${nuevos.length === 1 ? 'el juego' : `los ${nuevos.length}`}` : 'Entendido'}
      </button>
    </Hoja>
  )
}

/* ---- La primera vez ---- */

/** Con la biblioteca vacía: traer la copia del iPhone que ya está en iCloud */
export function EmpezarEnOrdenador({ alTraer }: { alTraer: () => void }) {
  const { avisar } = useInterfaz()
  const [copia, setCopia] = useState<CopiaEnNube | null | undefined>()
  const [vacia, setVacia] = useState(false)
  const [haciendo, setHaciendo] = useState(false)
  const [cerrada, setCerrada] = useState(false)
  useEffect(() => {
    void listarJuegos().then(async (j) => {
      if (j.length) return
      setCopia(copiaParaEmpezar(await copiasEnNube().catch(() => [])) ?? null)
      setVacia(true)
    })
  }, [])
  const traer = async () => {
    setHaciendo(true)
    try {
      const r = await importarCopia(await bajarCopia(copia!.nombre), undefined, true, undefined, false, true)
      avisar(`Tu biblioteca: ${plural(r.juegos, 'juego', 'juegos')}${r.sesiones ? ` y ${plural(r.sesiones, 'rato jugado', 'ratos jugados')}` : ''}`)
      setCerrada(true)
      avisarJuegosCambiados()
      alTraer()
      // Con la biblioteca ya se sabe qué consolas hacen falta
      window.dispatchEvent(new Event('puesta-en-marcha'))
    } catch (e) {
      avisar((e as Error).message)
    } finally {
      setHaciendo(false)
    }
  }
  return (
    <Hoja abierta={vacia && !cerrada} alCerrar={() => !haciendo && setCerrada(true)} titulo="Tu biblioteca">
      <div className="lista">
        <div className="fila items-start py-3">
          <Laptop size={26} strokeWidth={1.5} className="mt-0.5 shrink-0 text-acento dark:text-acento-oscuro" />
          <p className="texto-15">
            {copia
              ? `En iCloud Drive hay una copia de tu app de ${cuando(copia.fecha).toLowerCase()} (${tamano(copia.tam)}). Con ella llegan tus juegos, las horas, las notas, el diario, el plan y las carátulas.`
              : 'No encuentro ninguna copia de tu app en iCloud Drive. En el iPhone: Ajustes, Copia de toda la app, «Guardar en Archivos», y vuelve a abrir este programa.'}
          </p>
        </div>
      </div>
      <button className="boton-lleno mt-4 w-full disabled:opacity-60" data-foco-inicial disabled={haciendo} onClick={() => (copia ? void traer() : setCerrada(true))}>
        {haciendo ? 'Trayendo tu biblioteca…' : copia ? 'Traer mi biblioteca' : 'Entendido'}
      </button>
    </Hoja>
  )
}
