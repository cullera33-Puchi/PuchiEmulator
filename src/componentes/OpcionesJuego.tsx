/**
 * Las opciones de un juego (v0.86.0, antes solo en la biblioteca): seguir, empezar de cero, abrir uno de sus
 * estados, favorito, notas, estado, carátula, nombre, partida en un fichero y quitarlo. Se abren al mantener
 * pulsada su carátula en el inicio o en la biblioteca, con «…» o con X o Y en el mando.
 */
import { CalendarPlus, Check, ChevronRight, History, ListPlus, NotebookPen, Play, Star, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { altavoz } from '../emulador/audio'
import { leerAjustes } from '../lib/ajustes'
import {
  modificarJuego,
  borrarEstado,
  borrarProgreso,
  borrarSoloPartida,
  contarEstados,
  hayPartida,
  guardarPartida,
  importarProgreso,
  leerCaratula,
  leerCritica,
  leerEstado,
  leerDiario,
  leerNota,
  leerPartida,
  listarListas,
  listarSesiones,
  pesoDeMas,
  contarPapelera,
  resumenEstados,
  type DatosCritica,
  type EntradaDiario,
  type EstadoJuego,
  type Juego,
  type Ranura,
  type ResumenEstado,
} from '../lib/almacen'
import { apartarAutos, ranuraLibre } from '../lib/apartar'
import { ESTADOS, estadoDe, NOMBRE_ESTADO, quitarDeLaBiblioteca } from '../lib/biblioteca'
import { olvidarSiNoHay } from '../lib/capturas'
import { compartirFichero } from '../lib/copias'
import { cambiarEstado as ponerEstado } from '../lib/diario'
import { anadirAlPlan, sitioEnElPlan } from '../lib/enElPlan'
import { duracion, porJuego } from '../lib/estadisticas'
import { cuando, cuandoCorto, plural, tamano } from '../lib/formato'
import { avisoTamano, extensionPartida, nombreFicheroPartida, partidaEnCarpeta, problemaPartida } from '../lib/partidaFichero'
import { enLista, vivas } from '../lib/listas'
import { registrar } from '../lib/registro'
import { crearCopia } from '../lib/seguridad'
import { SISTEMAS, soloOrdenador } from '../lib/sistemas'
import { BorrarEstados, cuantoDura, elegibles, nombreDeRanura, useTirarEstados } from './BorrarEstados'
import { EstadosBorrados } from './EstadosBorrados'
import { CapturaEstado } from './CapturaEstado'
import { CapturasJuego } from './CapturasJuego'
import { hayPanel, InsigniaMia, PanelCritica } from './Critica'
import { HojaCaratula } from './HojaCaratula'
import { HojaPasar } from './JuegosEnNube'
import { JugarEnOrdenador, OpcionesEnOrdenador } from './Ordenador'
import { EN_ORDENADOR } from '../lib/ordenador'
import { Hoja, Interruptor, useInterfaz } from './Interfaz'
import { HojaNota } from './Diario'
import { HojaListasDe } from './Listas'
import { EditorNotas } from './Notas'
import { useTexturasHd } from './TexturasHd'
import { useTraduccion } from './Traduccion'
import { admiteParches, consolaDePack, PACKS_DE } from '../lib/packsTexturas'
import { recordarBorrada } from '../lib/sincro/sincro'

interface Detalle {
  juego: Juego
  tiempo?: { ms: number; sesiones: number }
  partida?: number
  estado?: number
  caratula: boolean
  nota?: string
  /** Su entrada del diario, si está terminado o abandonado (v0.153.0) */
  diario?: EntradaDiario
  /** Nota de Metacritic y horas que dura, si se han puesto (v0.191.0) */
  critica?: DatosCritica
  /** La carátula, para la cabecera (v0.194.0) */
  imagen?: string
  /** El plan que se ofrece y si ya está en él (v0.207.0) */
  enPlan: { ano: number; esta: boolean; suelto?: boolean }
  /** Los nombres de las listas en las que está (v0.229.0) */
  listas: string[]
  /** Los estados guardados por el usuario, sin sus datos (v0.86.0): el rápido y las ranuras */
  estados: ResumenEstado[]
  /** Los que hay en la papelera (v0.233.0) */
  borrados: number
}

interface Opciones {
  /** `cargar`: el estado guardado con el que abrir, en lugar de donde se dejó */
  alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void
  /** Ha cambiado algo del juego o se ha quitado: hay que volver a leer la lista */
  alCambiar: () => Promise<void>
}

export function useOpcionesJuego({ alJugar, alCambiar }: Opciones): { abrir: (juego: Juego) => Promise<void>; elementos: ReactElement } {
  const { avisar, confirmar } = useInterfaz()
  const [detalle, setDetalle] = useState<Detalle | null>(null)
  const imagen = detalle?.imagen
  useEffect(() => () => void (imagen && URL.revokeObjectURL(imagen)), [imagen])
  const [verEstados, setVerEstados] = useState(false)
  const [borrando, setBorrando] = useState(false)
  // Sin ninguno (se acaban de borrar todos), de vuelta a las opciones del juego
  const [viendoBorrados, setViendoBorrados] = useState(false)
  const enEstados = verEstados && (borrando || viendoBorrados || !!detalle?.estados.length)
  const [notasDe, setNotasDe] = useState<Juego | null>(null)
  const [puntuando, setPuntuando] = useState<EntradaDiario | null>(null)
  const [listasDe, setListasDe] = useState<Juego | null>(null)
  const [eligiendoCaratula, setEligiendoCaratula] = useState<Juego | null>(null)

  const jugar = (j: Juego, reanudar: boolean, cargar?: Ranura) => {
    // El sonido de Safari se desbloquea en este mismo toque
    void altavoz.activar(leerAjustes().sonarEnSilencio)
    setDetalle(null)
    alJugar(j, reanudar, cargar)
  }

  const abrirDetalle = async (juego: Juego) => {
    const [p, estados, c, n, sesiones, diario, critica, enPlan, listas, borrados] = await Promise.all([leerPartida(juego.id), resumenEstados(juego.id), leerCaratula(juego.id), leerNota(juego.id), listarSesiones(), leerDiario(juego.id), leerCritica(juego.id), sitioEnElPlan(juego.id), listarListas(), contarPapelera(juego.id)])
    const t = porJuego(sesiones.filter((s) => s.juegoId === juego.id))[0]
    setVerEstados(false)
    setBorrando(false)
    setViendoBorrados(false)
    setDetalle({
      juego,
      partida: p?.fecha,
      estado: estados.find((e) => e.ranura === 'auto')?.fecha,
      caratula: !!c,
      tiempo: t && { ms: t.ms, sesiones: t.sesiones },
      nota: n?.texto,
      diario,
      critica,
      enPlan,
      listas: vivas(listas).filter((l) => enLista(l, juego.id)).map((l) => l.nombre),
      imagen: c && URL.createObjectURL(new Blob([c.datos], { type: 'image/jpeg' })),
      // Los que se pueden abrir desde aquí; el de seguir donde se dejó ya es «Seguir donde lo dejé»
      estados: elegibles(estados),
      borrados,
    })
  }

  const releerEstados = async (id: string) => {
    const [estados, borrados] = await Promise.all([resumenEstados(id), contarPapelera(id)])
    setDetalle((d) => (d?.juego.id === id ? { ...d, estados: elegibles(estados), borrados } : d))
  }

  const cambiarFavorito = async (j: Juego) => {
    // Sobre la ficha de ahora (v0.94.1): entretanto puede haberse guardado su carátula o su versión
    const nuevo = (await modificarJuego(j.id, (x) => ({ ...x, favorito: !j.favorito }))) ?? j
    setDetalle((d) => (d ? { ...d, juego: nuevo } : d))
    await alCambiar()
    avisar(nuevo.favorito ? 'Añadido a favoritos' : 'Quitado de favoritos')
  }

  const alPlan = async (j: Juego, ano: number) => {
    const poner = (esta: boolean) => setDetalle((d) => (d?.juego.id === j.id ? { ...d, enPlan: { ano, esta } } : d))
    try {
      const deshacer = await anadirAlPlan([{ ...j, estado: estadoDe(j) }], ano)
      poner(true)
      await alCambiar()
      avisar(`Añadido al plan de ${ano}`, { fn: () => void deshacer().then(() => poner(false)).then(alCambiar) })
    } catch (e) {
      registrar('error', 'No se ha podido añadir al plan', (e as Error)?.message)
      avisar('No se ha podido añadir')
    }
  }

  const cambiarEstado = async (j: Juego, estado: EstadoJuego) => {
    // El estado y el diario de terminados y abandonados se cambian juntos (v0.153.0)
    const r = await ponerEstado(j.id, estado)
    setDetalle((d) => (d ? { ...d, juego: r.juego ?? j, diario: r.entrada } : d))
    registrar('info', 'Estado del juego cambiado', { estado })
    await alCambiar()
  }

  const [renombrando, setRenombrando] = useState<{ juego: Juego; nombre: string } | null>(null)
  const renombrar = async (j: Juego) => {
    const nombre = renombrando?.nombre.trim()
    setRenombrando(null)
    if (!nombre || nombre === j.nombre) return
    await modificarJuego(j.id, (x) => ({ ...x, nombre }))
    await olvidarSiNoHay(j.id).catch(() => undefined)
    setDetalle(null)
    await alCambiar()
    avisar('Nombre cambiado', { fn: () => void modificarJuego(j.id, (x) => ({ ...x, nombre: j.nombre })).then(alCambiar) })
  }

  const quitar = async (j: Juego) => {
    const deshacer = await quitarDeLaBiblioteca(j)
    setDetalle(null)
    await alCambiar()
    avisar('Juego quitado. La partida se conserva', {
      fn: async () => {
        await deshacer()
        await alCambiar()
      },
    })
  }

  // Pasar el juego a iCloud (v0.136.0; antes, «Quitar la descarga»)
  const [pasar, setPasar] = useState<Juego | null>(null)
  const [bajar, setBajar] = useState<Juego | null>(null)

  /* ---- La partida como fichero (v0.38.0) ---- */

  const exportarPartida = async (j: Juego) => {
    const p = await leerPartida(j.id)
    if (!p) return
    const r = await compartirFichero(p.datos, nombreFicheroPartida(j), 'application/octet-stream')
    registrar('info', 'Partida de un juego exportada', { r, bytes: p.datos.byteLength })
    if (r === 'descargado') avisar('Partida descargada')
  }

  const selectorPartida = useRef<HTMLInputElement>(null)
  const importandoEn = useRef<Juego | null>(null)
  const elegirPartida = (j: Juego) => {
    importandoEn.current = j
    selectorPartida.current?.click()
  }
  const importarPartida = async (f: File | undefined) => {
    const j = importandoEn.current
    if (selectorPartida.current) selectorPartida.current.value = ''
    if (!f || !j) return
    const problema = problemaPartida(f.size, j.sistema, new Uint8Array(await f.slice(0, 16).arrayBuffer()))
    if (problema) {
      avisar(problema)
      return
    }
    // El punto donde se dejó lleva dentro la partida anterior: pasa a una ranura libre (v0.220.0; antes se borraba)
    const [anterior, auto, libre] = await Promise.all([leerPartida(j.id), leerEstado(j.id, 'auto'), ranuraLibre(j.id)])
    const aviso = avisoTamano(f.size, anterior?.datos.byteLength, j.sistema)
    const ok = await confirmar({
      titulo: `¿Usar «${f.name}» como partida de «${j.nombre}»?`,
      mensaje: [
        aviso,
        anterior ? 'Sustituye a la partida actual (antes se hace una copia de seguridad).' : null,
        auto ? `El juego arrancará desde el principio con esta partida. ${libre ? `El punto donde lo dejaste pasa a la ranura ${libre} de sus estados.` : 'El punto donde lo dejaste se borra, porque no queda ninguna ranura libre.'}` : null,
        'Podrás deshacerlo durante unos segundos.',
      ]
        .filter(Boolean)
        .join(' '),
      aceptar: 'Importar',
    })
    if (!ok) return
    // Copia de seguridad de todas las partidas, como al recuperar una copia. Si hay una partida que se
    // va a sustituir y la copia falla, no se importa (v0.43.2): se había prometido hacerla antes
    try {
      await crearCopia('previa')
    } catch (e) {
      registrar('error', 'No se pudo hacer la copia de seguridad antes de importar una partida', (e as Error)?.message)
      if (anterior) {
        avisar('No se ha podido hacer la copia de seguridad: no se ha importado nada')
        return
      }
    }
    const datos = await f.arrayBuffer()
    await guardarPartida({ id: j.id, datos, rtc: anterior?.rtc, fecha: Date.now() })
    const apartado = auto && libre ? await apartarAutos([j.id], 'Antes de importar la partida') : null
    if (auto) await borrarEstado(j.id, 'auto')
    setDetalle(null)
    registrar('info', 'Partida de un juego importada', { bytes: datos.byteLength, sustituye: !!anterior })
    await alCambiar()
    avisar('Partida importada', {
      fn: async () => {
        if (!anterior) await borrarSoloPartida(j.id)
        await apartado?.deshacer()
        await importarProgreso(anterior ? [anterior] : [], auto ? [auto] : [])
        registrar('info', 'Importar partida deshecho')
        await alCambiar()
      },
    })
  }

  const tirarEstados = useTirarEstados()
  const borrarPartida = async (j: Juego) => {
    // Con confirmación (v0.105.0): bastaba un toque, con un aviso de 4 segundos para deshacerlo, que además leía todos los estados
    const [conPartida, estados] = await Promise.all([hayPartida(j.id), contarEstados(j.id)])
    const que = [conPartida ? 'la partida' : '', estados ? (estados === 1 ? 'un estado guardado' : `${estados} estados guardados`) : ''].filter(Boolean).join(' y ')
    const ok = await confirmar({
      titulo: '¿Borrar la partida y los estados?',
      mensaje: `Se borra lo guardado de «${j.nombre}»: ${que}.${estados ? ` ${cuantoDura(0).replace('Se quedan', 'Los estados se quedan')}` : ''}${conPartida ? ' De la partida se guarda antes una copia, en Ajustes, Copias de seguridad.' : ''}`,
      aceptar: 'Borrar',
      destructivo: true,
    })
    if (!ok) return
    try {
      if (conPartida) await crearCopia('previa')
    } catch (e) {
      registrar('error', 'Partida sin borrar: no se pudo guardar la copia', (e as Error)?.message)
      avisar('No se ha podido guardar la copia: no se ha borrado nada')
      return
    }
    if (estados && !(await tirarEstados(j.id))) return
    if (conPartida) await recordarBorrada(j)
    await borrarProgreso(j.id)
    setDetalle(null)
    registrar('info', 'Partida borrada', { estados })
    await alCambiar()
    avisar('Partida y estados borrados')
  }

  /* ---- Traducción de PS Vita (v0.185.0) ---- */
  const traduccion = useTraduccion(async (j) => {
    setDetalle((d) => (d && d.juego.id === j.id ? { ...d, juego: { ...d.juego, traduccion: j.traduccion } } : d))
    await alCambiar()
  })

  /* ---- Texturas en HD de PSP (v0.90.0) y de PlayStation (v0.104.0) ---- */
  const texturas = useTexturasHd(async (j) => {
    setDetalle((d) => (d && d.juego.id === j.id ? { ...d, juego: { ...d.juego, texturas: j.texturas } } : d))
    await alCambiar()
  })

  const elementos = (
    <>
      <Hoja abierta={!!detalle && !enEstados} alCerrar={() => setDetalle(null)} titulo={detalle?.juego.nombre}>
        {detalle && (
          <>
            <CabeceraFicha detalle={detalle} />
            {hayPanel(detalle.critica, detalle.diario?.nota) && (
              <div className="mb-5">
                <PanelCritica critica={detalle.critica} mia={detalle.diario?.nota} />
              </div>
            )}
            <CapturasJuego juego={detalle.juego} />
            {!EN_ORDENADOR && soloOrdenador(detalle.juego.sistema) ? (
              <p className="pie-grupo">Se juega en el ordenador. Aquí ves lo mismo que allí: sus horas, sus notas y su estado.</p>
            ) : (
              <>
            <div className="lista" data-foco-inicial>
              <button className="fila" onClick={() => jugar(detalle.juego, !!detalle.estado)}>
                <span className="flex-1 text-acento dark:text-acento-oscuro">{detalle.estado && !EN_ORDENADOR ? 'Seguir donde lo dejé' : 'Jugar'}</span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
              {/* Los estados y el punto donde se dejó son del iPhone: el emulador de aquí lleva los suyos (v0.233.0) */}
              {detalle.estado && !EN_ORDENADOR && (
                <>
                  <div className="separador" />
                  <button className="fila" onClick={() => jugar(detalle.juego, false)}>
                    <span className="flex-1 text-acento dark:text-acento-oscuro">Arrancar el juego desde el principio</span>
                    <ChevronRight size={18} className="text-zinc-400" />
                  </button>
                </>
              )}
              {!EN_ORDENADOR && !detalle.estados.length && detalle.borrados > 0 && (
                <>
                  <div className="separador" />
                  <button
                    className="fila"
                    onClick={() => {
                      setViendoBorrados(true)
                      setVerEstados(true)
                    }}
                  >
                    <span className="flex-1 text-acento dark:text-acento-oscuro">Estados borrados hace poco</span>
                    <span className="texto-15 text-zinc-500">{detalle.borrados}</span>
                    <ChevronRight size={18} className="text-zinc-400" />
                  </button>
                </>
              )}
              {!EN_ORDENADOR && detalle.estados.length > 0 && (
                <>
                  <div className="separador" />
                  <button className="fila" onClick={() => setVerEstados(true)}>
                    <span className="flex-1 text-acento dark:text-acento-oscuro">Estados guardados</span>
                    <span className="texto-15 text-zinc-500">{detalle.estados.length}</span>
                    <ChevronRight size={18} className="text-zinc-400" />
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">
              {detalle.juego.enNube && !EN_ORDENADOR ? 'El juego no está en el iPhone: al abrirlo, la app te pide su fichero. ' : ''}
              {detalle.estado && !EN_ORDENADOR ? `Lo dejaste ${cuando(detalle.estado)}. ` : ''}
              {detalle.estado && !EN_ORDENADOR ? 'Arrancar desde el principio carga la partida que guardaste dentro del juego.' : ''}
            </p>
              </>
            )}

            <div className="lista mt-5">
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void cambiarFavorito(detalle.juego)}>
                <Star size={20} fill={detalle.juego.favorito ? 'currentColor' : 'none'} />
                <span className="flex-1">{detalle.juego.favorito ? 'Quitar de favoritos' : 'Añadir a favoritos'}</span>
              </button>
              <div className="separador" />
              <button
                className="fila"
                onClick={() => {
                  setNotasDe(detalle.juego)
                  setDetalle(null)
                }}
              >
                <NotebookPen size={20} className="text-acento dark:text-acento-oscuro" />
                <span className="min-w-0 flex-1">
                  <span className="block text-acento dark:text-acento-oscuro">Notas</span>
                  {detalle.nota && <span className="block truncate texto-13 text-zinc-500">{detalle.nota}</span>}
                </span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
              <div className="separador" />
              <button className="fila text-acento disabled:text-zinc-500 dark:text-acento-oscuro dark:disabled:text-zinc-500" disabled={detalle.enPlan.esta} onClick={() => void alPlan(detalle.juego, detalle.enPlan.ano)}>
                <CalendarPlus size={20} />
                <span className="flex-1">{detalle.enPlan.suelto ? `En ratos sueltos de ${detalle.enPlan.ano}` : detalle.enPlan.esta ? `En el plan de ${detalle.enPlan.ano}` : `Añadir al plan de ${detalle.enPlan.ano}`}</span>
              </button>
              <div className="separador" />
              <button
                className="fila"
                onClick={() => {
                  setListasDe(detalle.juego)
                  setDetalle(null)
                }}
              >
                <ListPlus size={20} className="text-acento dark:text-acento-oscuro" />
                <span className="min-w-0 flex-1">
                  <span className="block text-acento dark:text-acento-oscuro">{detalle.listas.length ? 'Listas' : 'Añadir a una lista'}</span>
                  {detalle.listas.length > 0 && <span className="block truncate texto-13 text-zinc-500">{detalle.listas.join(', ')}</span>}
                </span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
            </div>

            <p className="cabecera-grupo mt-5">Estado</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Estado del juego" data-solo-a="">
              {ESTADOS.map((e) => {
                const puesto = estadoDe(detalle.juego) === e
                return (
                  <button
                    key={e}
                    role="radio"
                    aria-checked={puesto}
                    className={`flex min-h-10 items-center gap-1.5 rounded-full px-4 texto-15 font-medium ${puesto ? 'bg-acento text-white dark:bg-acento-oscuro' : 'bg-white text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'}`}
                    onClick={() => void cambiarEstado(detalle.juego, e)}
                  >
                    {puesto && <Check size={16} strokeWidth={3} aria-hidden />}
                    {NOMBRE_ESTADO[e]}
                  </button>
                )
              })}
            </div>
            {detalle.diario && (
              <div className="lista mt-3">
                <button
                  className="fila"
                  data-testid="poner-nota"
                  onClick={() => {
                    setPuntuando(detalle.diario!)
                    setDetalle(null)
                  }}
                >
                  <Star size={20} className="text-acento dark:text-acento-oscuro" />
                  <span className="flex-1 text-acento dark:text-acento-oscuro">Mi nota</span>
                  {detalle.diario.nota === undefined ? <span className="texto-15 text-zinc-500">Sin nota</span> : <InsigniaMia nota={detalle.diario.nota} />}
                  <ChevronRight size={18} className="text-zinc-400" />
                </button>
              </div>
            )}

            <div className="lista mt-5">
              <button
                className="fila text-acento dark:text-acento-oscuro"
                onClick={() => {
                  setEligiendoCaratula(detalle.juego)
                  setDetalle(null)
                }}
              >
                <span className="flex-1">{detalle.caratula ? 'Cambiar la carátula' : 'Poner carátula'}</span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => {
                    setRenombrando({ juego: detalle.juego, nombre: detalle.juego.nombre })
                    setDetalle(null)
                  }}>
                Cambiar el nombre
              </button>
            </div>

            {consolaDePack(detalle.juego.sistema) && detalle.juego.disco && (
              <>
                <p className="cabecera-grupo mt-5">Texturas en HD</p>
                <div className="lista" data-testid="texturas-hd">
                  {detalle.juego.texturas ? (
                    <>
                      <div className="fila">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{detalle.juego.texturas.nombre}</span>
                          {detalle.juego.texturas.parches?.map((x) => (
                            <span key={x.fichero} className="block truncate texto-15">
                              y encima, {x.nombre}
                            </span>
                          ))}
                          <span className="block truncate texto-13 text-zinc-500">
                            {plural(detalle.juego.texturas.imagenes, 'imagen', 'imágenes')}, {tamano(detalle.juego.texturas.tam)}
                          </span>
                        </span>
                      </div>
                      <div className="separador" />
                      <button className="fila text-acento dark:text-acento-oscuro" onClick={() => texturas.elegir(detalle.juego)}>
                        {admiteParches(detalle.juego.sistema) ? 'Cambiar o actualizar el pack' : 'Cambiar el pack'}
                      </button>
                      <div className="separador" />
                      <button className="fila text-red-600 dark:text-red-500" onClick={() => void texturas.quitar(detalle.juego)}>
                        Quitar el pack
                      </button>
                    </>
                  ) : (
                    <button className="fila text-acento dark:text-acento-oscuro" onClick={() => texturas.elegir(detalle.juego)}>
                      Añadir un pack (.zip, .rar o .7z)
                    </button>
                  )}
                </div>
                <p className="pie-grupo">
                  {detalle.juego.texturas
                    ? 'Dentro del juego, en Menú, Pantalla, se quitan y se ponen. Mientras se prepara cada imagen, ves la original.'
                    : `Los de ${PACKS_DE[consolaDePack(detalle.juego.sistema)!].emulador}, tal como los descargas. Si el .rar o el .7z viene en varias partes${admiteParches(detalle.juego.sistema) ? ' o el pack tiene actualizaciones' : ''}, elígelas todas a la vez. Si lo tienes en una carpeta, en Archivos mantenla pulsada y toca «Comprimir».`}
                </p>
              </>
            )}

            {detalle.juego.sistema === 'vita' && detalle.juego.disco && (
              <>
                <p className="cabecera-grupo mt-5">Traducción</p>
                <div className="lista" data-testid="traduccion">
                  {detalle.juego.traduccion ? (
                    <>
                      <div className="fila justify-between gap-3">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">Jugar en {detalle.juego.traduccion.nombre.toLowerCase()}</span>
                          <span className="block truncate texto-13 text-zinc-500">{tamano(detalle.juego.traduccion.tam)}</span>
                        </span>
                        <Interruptor etiqueta={`Jugar en ${detalle.juego.traduccion.nombre.toLowerCase()}`} activo={detalle.juego.traduccion.puesta} alCambiar={(si) => void traduccion.cambiar(detalle.juego, si)} />
                      </div>
                      <div className="separador" />
                      <button className="fila text-acento dark:text-acento-oscuro" onClick={() => traduccion.elegir(detalle.juego)}>
                        Actualizar la traducción
                      </button>
                      <div className="separador" />
                      <button className="fila text-red-600 dark:text-red-500" onClick={() => void traduccion.quitar(detalle.juego)}>
                        Quitar la traducción
                      </button>
                    </>
                  ) : (
                    <button className="fila text-acento dark:text-acento-oscuro" onClick={() => traduccion.elegir(detalle.juego)}>
                      Añadir una traducción (.puchitrad)
                    </button>
                  )}
                </div>
                <p className="pie-grupo">El juego no cambia: los textos traducidos van aparte y se quitan cuando quieras. Tu partida vale con y sin ella. Se nota la próxima vez que abras el juego.</p>
              </>
            )}

            <p className="cabecera-grupo mt-5">Información</p>
            <div className="lista">
              <Dato titulo="Fichero" valor={detalle.juego.nombreFichero} />
              <div className="separador" />
              <Dato titulo="Tamaño" valor={`${tamano(detalle.juego.tam)}${detalle.juego.enNube && !EN_ORDENADOR && !soloOrdenador(detalle.juego.sistema) ? ', en iCloud' : ''}`} />
              <div className="separador" />
              <Dato titulo="Partida guardada" valor={detalle.partida ? cuando(detalle.partida) : 'Ninguna'} />
            </div>

            {!EN_ORDENADOR && !soloOrdenador(detalle.juego.sistema) && (
              <>
            <p className="cabecera-grupo mt-5">Partida en un fichero</p>
            <div className="lista">
              {detalle.partida && (
                <>
                  <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void exportarPartida(detalle.juego)}>
                    Exportar la partida (.{extensionPartida(detalle.juego.sistema)})
                  </button>
                  <div className="separador" />
                </>
              )}
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => elegirPartida(detalle.juego)}>
                Importar una partida desde Archivos
              </button>
            </div>
            <p className="pie-grupo">
              {partidaEnCarpeta(detalle.juego.sistema)
                ? 'La partida que guardas dentro del juego, en un formato propio de esta app: para tener una copia o llevarla a otro iPhone. Los estados guardados no van en el fichero.'
                : 'La partida que guardas dentro del juego, en el formato de la mayoría de emuladores: para llevarla a otro o traerla de otro. Los estados guardados no van en el fichero.'}
            </p>
              </>
            )}

            {EN_ORDENADOR && <OpcionesEnOrdenador juego={detalle.juego} alBajar={() => setBajar(detalle.juego)} />}
            {!detalle.juego.enNube && !EN_ORDENADOR && (
              <>
                <div className="lista mt-5">
                  <button className="fila justify-between" onClick={() => setPasar(detalle.juego)}>
                    <span className="text-acento dark:text-acento-oscuro">Pasar a iCloud</span>
                    <span className="text-zinc-500">{tamano(detalle.juego.tam + pesoDeMas(detalle.juego))}</span>
                  </button>
                </div>
                <p className="pie-grupo">Libera su sitio en el iPhone. El juego sigue en la biblioteca, con la nube llena, su partida y sus estados. Son tres pasos: guardar una copia en iCloud Drive, comprobarla y quitarlo de la app. Para jugar, tócalo y elige esa copia.</p>
              </>
            )}

            <div className="lista mt-5">
              <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitar(detalle.juego)}>
                Quitar de la biblioteca
              </button>
              {!EN_ORDENADOR && (detalle.partida || detalle.estado) && (
                <>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void borrarPartida(detalle.juego)}>
                    Borrar la partida y los estados
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">Al quitar un juego, su partida se conserva: si lo vuelves a añadir, la encuentra.</p>
          </>
        )}
      </Hoja>

      <Hoja abierta={!!renombrando} alCerrar={() => setRenombrando(null)} titulo="Cambiar el nombre">
        {renombrando && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void renombrar(renombrando.juego)
            }}
          >
            <input
              className="h-12 w-full rounded-xl bg-white px-4 texto-17 outline-none dark:bg-zinc-800"
              aria-label="Nombre del juego"
              value={renombrando.nombre}
              maxLength={200}
              autoCapitalize="sentences"
              autoCorrect="off"
              enterKeyHint="done"
              onChange={(e) => setRenombrando({ ...renombrando, nombre: e.target.value })}
            />
            <button className="boton-lleno mt-4 w-full disabled:opacity-40" disabled={!renombrando.nombre.trim()}>
              Guardar
            </button>
          </form>
        )}
      </Hoja>

      <Hoja abierta={!!detalle && enEstados} alCerrar={() => setDetalle(null)} titulo={viendoBorrados ? 'Borrados hace poco' : borrando ? 'Borrar estados' : 'Estados guardados'}>
        {detalle && viendoBorrados && <EstadosBorrados id={detalle.juego.id} alCambiar={() => releerEstados(detalle.juego.id)} alTerminar={() => setViendoBorrados(false)} />}
        {detalle && !viendoBorrados && borrando && (
          <BorrarEstados
            estados={detalle.estados}
            alCambiar={() => releerEstados(detalle.juego.id)}
            alTerminar={() => {
              setBorrando(false)
            }}
          />
        )}
        {detalle && !viendoBorrados && !borrando && (
          <>
            <p className="pie-grupo mb-2">Toca uno para abrir el juego en ese momento. Una vez dentro, «Deshacer» te lleva a donde lo dejaste.</p>
            <div className="lista">
              {detalle.estados.map((e, i) => (
                <div key={e.ranura}>
                  {i > 0 && <div className="separador" />}
                  <button className="fila active:opacity-60" onClick={() => jugar(detalle.juego, !!detalle.estado, e.ranura)}>
                    <CapturaEstado estado={e} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{nombreDeRanura(e)}</span>
                      <span className="block truncate texto-13 text-zinc-500">
                        {e.nombre && e.ranura !== 'rapida' ? `Ranura ${e.ranura}, ` : ''}
                        {cuando(e.fecha)}
                      </span>
                    </span>
                    <Play size={18} className="shrink-0 text-acento dark:text-acento-oscuro" fill="currentColor" />
                  </button>
                </div>
              ))}
            </div>
            {detalle.estados.length > 0 && (
              <div className="lista mt-4">
                <button className="fila text-red-600 dark:text-red-500" onClick={() => setBorrando(true)}>
                  <Trash2 size={20} /> Borrar estados…
                </button>
              </div>
            )}
            {detalle.borrados > 0 && (
              <div className="lista mt-4">
              <button className="fila" onClick={() => setViendoBorrados(true)}>
                <History size={20} className="text-acento dark:text-acento-oscuro" />
                <span className="flex-1">Borrados hace poco</span>
                <span className="texto-15 text-zinc-500">{detalle.borrados}</span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
            </div>
            )}
            <button className="boton-texto mt-4 w-full py-2" onClick={() => setVerEstados(false)}>
              Volver
            </button>
          </>
        )}
      </Hoja>

      <Hoja abierta={!!notasDe} alCerrar={() => setNotasDe(null)} titulo={notasDe ? `Notas de ${notasDe.nombre}` : undefined}>
        {notasDe && <EditorNotas juegoId={notasDe.id} />}
      </Hoja>

      <HojaNota entrada={puntuando} enBiblioteca alCerrar={() => setPuntuando(null)} alCambiar={alCambiar} />
      <HojaListasDe juego={listasDe} alCerrar={() => setListasDe(null)} alCambiar={alCambiar} />

      {/* Solo con la hoja abierta: las opciones están montadas en el inicio y en la biblioteca a la vez */}
      {detalle && <input ref={selectorPartida} type="file" className="hidden" data-testid="selector-partida" onChange={(e) => void importarPartida(e.target.files?.[0])} />}

      {detalle && traduccion.elementos}
      {detalle && texturas.elementos}
      {EN_ORDENADOR && <JugarEnOrdenador juego={bajar} soloBajar alCerrar={() => setBajar(null)} alAcabar={() => undefined} />}
      <HojaPasar
        juego={pasar}
        alCerrar={() => setPasar(null)}
        alCambiar={async (j) => {
          setDetalle((d) => (d?.juego.id === j.id ? { ...d, juego: j } : d))
          await alCambiar()
        }}
      />

      <HojaCaratula juego={eligiendoCaratula} alCerrar={() => setEligiendoCaratula(null)} alCambiar={() => void alCambiar()} />
    </>
  )
  return { abrir: abrirDetalle, elementos }
}

/** Lo primero de la ficha (v0.194.0): la carátula y lo que se ha jugado */
function CabeceraFicha({ detalle: d }: { detalle: Detalle }) {
  const s = SISTEMAS[d.juego.sistema]
  const estado = estadoDe(d.juego)
  const lineas = [
    d.tiempo?.ms ? `${duracion(d.tiempo.ms)} en ${plural(d.tiempo.sesiones, 'partida', 'partidas')}` : 'Sin jugar todavía',
    d.juego.ultimaVez ? `Última vez, ${cuandoCorto(d.juego.ultimaVez)}` : '',
    d.diario ? `${NOMBRE_ESTADO[d.diario.estado]} ${cuandoCorto(d.diario.fecha)}` : '',
  ].filter(Boolean)
  return (
    <div className="mb-5 flex items-center gap-4 px-1" data-testid="cabecera-ficha">
      {d.imagen ? (
        <img src={d.imagen} alt="" className="max-h-36 w-auto max-w-[42%] shrink-0 rounded-xl object-contain shadow-md" draggable={false} />
      ) : (
        <span className="grid size-24 shrink-0 place-items-center rounded-xl texto-17 font-bold text-white" style={{ background: `linear-gradient(160deg, ${s.color}, #1c1c1e)` }}>
          {s.corto}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="texto-15 font-semibold">{s.nombre}</p>
        <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-zinc-200 px-2.5 py-0.5 texto-13 font-medium dark:bg-zinc-800">
          {NOMBRE_ESTADO[estado]}
          {d.juego.favorito && <Star size={12} fill="currentColor" className="text-amber-500" aria-label="Favorito" />}
        </p>
        {lineas.map((l) => (
          <p key={l} className="mt-1 texto-13 text-zinc-500">
            {l}
          </p>
        ))}
      </div>
    </div>
  )
}

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div className="fila justify-between">
      <span>{titulo}</span>
      <span className="min-w-0 truncate pl-4 text-right text-zinc-500">{valor}</span>
    </div>
  )
}
