/**
 * Navegación: inicio (consolas), biblioteca de cada consola, ajustes y juego. Sin rutas en la
 * dirección: la app instalada se abre siempre en el inicio, y vuelve a él si se pasa más de dos
 * horas fuera (salvo en un juego). Al salir de un juego se vuelve a la biblioteca de su consola.
 */
import { Gamepad2, Hand, FastForward } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { seVolvioDeslizando } from './componentes/gestos'
import { AyudaMando } from './componentes/AyudaMando'
import { HojaDescargar, useCopiaDiaria, type PedidoDescarga } from './componentes/JuegosEnNube'
import { siguePrestado } from './lib/prestados'
import { Hoja, ProveedorInterfaz, useInterfaz } from './componentes/Interfaz'
import { cambiarAjustes, useAjustes } from './lib/ajustes'
import { anotarModelo } from './lib/mandoFisico'
import { useMandoEnLaApp } from './lib/navegarMando'
import { registrar } from './lib/registro'
import { HojaOlvidado, mirarOlvidado, pudoOlvidarse, type Olvidado } from './componentes/Olvidado'
import { AnadirEnOrdenador, EmpezarEnOrdenador, JugarEnOrdenador, useOrdenador, useTamanoDePantalla, useVersionNueva } from './componentes/Ordenador'
import { PuestaEnMarcha } from './componentes/PuestaEnMarcha'
import { QuitadosAlli } from './componentes/QuitadosAlli'
import { useEnviarAlSalir } from './componentes/PartidasWindows'
import { Sincronizador } from './componentes/Sincronizar'
import { TecladoMando } from './componentes/TecladoMando'
import { useCopiaPorPartes } from './componentes/copiaPorPartes'
import { cargarNovedades, novedadesPosteriores, type Novedad } from './lib/version'
import { plural } from './lib/formato'
import { EN_ORDENADOR, estadoPrograma } from './lib/ordenador'
import { ponerActualizacion, ponerRegistroSW } from './lib/actualizacion'
import { Ajustes } from './pantallas/Ajustes'
import { Biblioteca, type QueBiblioteca } from './pantallas/Biblioteca'
import { Estadisticas } from './pantallas/Estadisticas'
import { Inicio } from './pantallas/Inicio'
import { Juego } from './pantallas/Juego'
import { leerJuego, type Juego as TipoJuego, type Ranura } from './lib/almacen'
import { consolaDe, soloOrdenador } from './lib/sistemas'

type Pantalla = { tipo: 'inicio' } | { tipo: 'estadisticas' } | { tipo: 'biblioteca'; consola: QueBiblioteca } | { tipo: 'ajustes' } | { tipo: 'juego'; id: string; reanudar: boolean; consola: QueBiblioteca; cargar?: Ranura }

const DOS_HORAS = 2 * 60 * 60 * 1000

function AvisoVersion({ visible }: { visible: boolean }) {
  const { avisar } = useInterfaz()
  const [novedades, setNovedades] = useState<Novedad[] | null>(null)
  const {
    needRefresh: [pendiente],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registro) {
      // Para «Buscar actualización» en Ajustes, Acerca de (v0.45.0)
      ponerRegistroSW(registro)
      // Al volver a la app se mira si hay versión nueva
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registro?.update().catch(() => undefined)
      })
    },
    onRegisterError(e) {
      registrar('aviso', 'Service worker no registrado', (e as Error)?.message)
    },
  })

  const actualizar = () => {
    registrar('info', 'Actualización aplicada por el usuario')
    void updateServiceWorker(true)
  }

  const verNovedades = async () => {
    const nuevas = novedadesPosteriores((await cargarNovedades()) ?? [])
    if (!nuevas.length) actualizar()
    else setNovedades(nuevas)
  }

  // Ajustes, Acerca de, ofrece aplicarla mientras esté pendiente (v0.45.0): el aviso dura unos segundos
  useEffect(() => {
    ponerActualizacion(pendiente, () => void verNovedades())
  })

  // Nunca durante una partida: el aviso sale al volver a la biblioteca
  useEffect(() => {
    if (!pendiente || !visible) return
    registrar('info', 'Nueva versión descargada, pendiente de aplicar')
    avisar('Nueva versión disponible', { texto: 'Actualizar', fn: () => void verNovedades() })
  }, [pendiente, visible])

  return (
    <Hoja abierta={!!novedades} alCerrar={() => setNovedades(null)} titulo={novedades ? `Novedades de la ${novedades[0].version}` : undefined}>
      {novedades?.map((n) => (
        <div key={n.version} className="mb-4">
          <p className="cabecera-grupo">
            Versión {n.version}, {n.fecha}
          </p>
          <ul className="lista list-none px-4 py-2 texto-15">
            {n.cambios.map((c) => (
              <li key={c} className="py-1">
                {c}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {novedades && <CopiaAntes />}
      <div className="grid grid-cols-2 gap-2">
        <button className="h-12 rounded-xl bg-zinc-200 texto-17 font-semibold dark:bg-zinc-800" onClick={() => setNovedades(null)}>
          Más tarde
        </button>
        <button className="boton-lleno" onClick={actualizar}>
          Actualizar
        </button>
      </div>
    </Hoja>
  )
}

/** Antes de actualizar, la copia de toda la app si la de hoy no está hecha (v0.192.0, petición del usuario). No es obligatoria */
function CopiaAntes() {
  const { ultimaCopia, copiaSinEstados } = useAjustes()
  // Por partes, como en Ajustes (v0.195.0): lo que no cabe en un fichero se dice y va en el siguiente
  const { copia, parte, guardar } = useCopiaPorPartes((c) => `Copia guardada: ${plural(c.partidas, 'partida', 'partidas')} y ${plural(c.estados, 'estado', 'estados')}`)
  if (!copia && ultimaCopia && !copiaSinEstados && Date.now() - ultimaCopia < 86_400_000) return <p className="mb-4 px-1 texto-13 text-zinc-500">Tu copia de toda la app es de hoy o de ayer. Actualizar no borra nada.</p>
  return (
    <div className="mb-4">
      <button className="lista fila text-acento dark:text-acento-oscuro" onClick={() => void guardar()}>
        {typeof copia === 'string' ? copia : copia ? (parte > 1 ? `Guardar la parte ${parte}` : 'Copia preparada: guardarla') : 'Guardar antes una copia en iCloud'}
      </button>
      <p className="pie-grupo">Actualizar no borra nada. {ultimaCopia ? `Tu última copia es de hace ${plural(Math.max(1, Math.floor((Date.now() - ultimaCopia) / 86_400_000)), 'día', 'días')}.` : 'Aún no tienes ninguna copia fuera del iPhone.'}</p>
    </div>
  )
}

function Bienvenida() {
  const { bienvenidaVista } = useAjustes()
  const consejos = [
    { icono: Gamepad2, titulo: 'Añade tus juegos', texto: 'Con «+» eliges los ficheros en Archivos y cada uno va a su consola. Toca una consola para ver sus juegos.' },
    { icono: Hand, titulo: 'Mantén pulsado un juego', texto: 'Para poner su carátula, cambiarle el nombre o empezar desde el principio.' },
    { icono: FastForward, titulo: 'Guarda, carga y acelera', texto: 'En el juego tienes guardar y cargar rápido, y avance rápido. Tu partida se guarda sola.' },
  ]
  return (
    <Hoja abierta={!bienvenidaVista} alCerrar={() => cambiarAjustes({ bienvenidaVista: true })} titulo="Bienvenido">
      <div className="lista">
        {consejos.map(({ icono: Icono, titulo, texto }, i) => (
          <div key={titulo}>
            {i > 0 && <div className="separador" />}
            <div className="fila items-start py-3">
              <Icono size={26} strokeWidth={1.5} className="mt-0.5 shrink-0 text-acento dark:text-acento-oscuro" />
              <div>
                <p className="font-semibold">{titulo}</p>
                <p className="texto-15 text-zinc-500">{texto}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
      <button className="boton-lleno mt-4 w-full" onClick={() => cambiarAjustes({ bienvenidaVista: true })}>
        Entendido
      </button>
    </Hoja>
  )
}

type Transicion = 'entrar' | 'volver' | 'volver-deslizando' | 'abrir-juego' | 'cerrar-juego' | 'ninguna'

interface Vista {
  actual: Pantalla
  /** La pantalla que se va, mientras dura la animación */
  saliente: Pantalla | null
  transicion: Transicion
}

const DURACION_MS = 520

const clave = (p: Pantalla) => (p.tipo === 'biblioteca' ? `biblioteca-${p.consola}` : p.tipo === 'juego' ? `juego-${p.id}` : p.tipo)

/** Clases de cada capa según la transición (animaciones en index.css). */
type Rol = 'actual' | 'saliente' | 'fondo'

function clases(t: Transicion, rol: Rol): string {
  if (t === 'entrar') return rol === 'actual' ? 'entra-desde-derecha arriba' : 'sale-a-izquierda'
  if (t === 'volver') return rol === 'actual' ? 'entra-desde-izquierda' : 'sale-a-derecha arriba'
  // Al volver deslizando, la pantalla de debajo ya está en su sitio (v0.26.1)
  if (t === 'volver-deslizando') return ''
  if (t === 'abrir-juego') return rol === 'actual' ? 'aparece arriba' : ''
  if (t === 'cerrar-juego') return 'aparece-suave'
  return ''
}

function Pantallas() {
  const [vista, setVista] = useState<Vista>({ actual: { tipo: 'inicio' }, saliente: null, transicion: 'ninguna' })
  const ocupadoHasta = useRef(0)
  const temporizador = useRef(0)
  const ocultaDesde = useRef(0)

  /** Navega con su animación. Mientras dura, se ignoran más toques (guía 4.2). */
  const ir = useCallback((nueva: Pantalla, transicion: Transicion) => {
    const ahora = Date.now()
    // El «volver» deslizando no se descarta nunca (v0.30.0): la pantalla ya ha salido con el dedo y,
    // si no se navegara, volvería a aparecer de golpe
    if (ahora < ocupadoHasta.current && transicion !== 'volver-deslizando') return
    let reducir = false
    try {
      reducir = matchMedia('(prefers-reduced-motion: reduce)').matches
    } catch {
      reducir = false
    }
    const t: Transicion = reducir ? 'ninguna' : transicion
    setVista((v) => ({
      actual: nueva,
      // El juego que se cierra no se queda dibujado: su sesión se cierra al desmontarlo
      saliente: t === 'ninguna' || t === 'volver-deslizando' || t === 'cerrar-juego' || v.actual.tipo === 'juego' ? null : v.actual,
      transicion: t,
    }))
    if (t === 'ninguna') return
    ocupadoHasta.current = ahora + DURACION_MS
    clearTimeout(temporizador.current)
    temporizador.current = window.setTimeout(() => setVista((v) => ({ ...v, saliente: null, transicion: 'ninguna' })), DURACION_MS)
  }, [])

  // El mando Bluetooth por toda la app (v0.85.0); dentro de un juego, lo lleva la pantalla del juego
  const { avisar } = useInterfaz()
  useMandoEnLaApp(vista.actual.tipo !== 'juego', avisar)
  // Qué mando es, también si se conecta fuera de un juego (v0.91.0)
  useEffect(() => {
    const conectado = (e: GamepadEvent) => anotarModelo(e.gamepad.id)
    window.addEventListener('gamepadconnected', conectado)
    return () => window.removeEventListener('gamepadconnected', conectado)
  }, [])

  const volver = useCallback((destino: Pantalla) => ir(destino, seVolvioDeslizando() ? 'volver-deslizando' : 'volver'), [ir])

  useEffect(() => {
    const alCambiar = () => {
      if (document.visibilityState === 'hidden') ocultaDesde.current = Date.now()
      else if (ocultaDesde.current && Date.now() - ocultaDesde.current > DOS_HORAS) {
        setVista((v) => {
          if (v.actual.tipo === 'juego' || v.actual.tipo === 'inicio') return v
          registrar('info', 'Vuelta al inicio tras dos horas fuera')
          return { actual: { tipo: 'inicio' }, saliente: null, transicion: 'ninguna' }
        })
      }
    }
    document.addEventListener('visibilitychange', alCambiar)
    return () => document.removeEventListener('visibilitychange', alCambiar)
  }, [])

  // Un juego que está en iCloud (v0.125.0): antes de abrirlo se elige su fichero, una vez por sesión (v0.136.0)
  const [descargar, setDescargar] = useState<PedidoDescarga | null>(null)
  const enJuego = useRef(false)
  enJuego.current = vista.actual.tipo === 'juego'
  // Abierto desde «Todos los juegos», se vuelve a ella (v0.191.0)
  const deTodas = useRef(false)
  deTodas.current = vista.actual.tipo === 'biblioteca' && vista.actual.consola === 'todas'
  // En el ordenador el juego no es una pantalla de la app (v0.233.0)
  const jugandoAqui = useRef(false)
  const sinJuego = useCallback(() => !enJuego.current && !jugandoAqui.current, [])
  const copiaDiaria = useCopiaDiaria(sinJuego)
  const enviarAlSalir = useEnviarAlSalir(sinJuego)
  const [aqui, setAqui] = useState<{ juego: TipoJuego; soloBajar?: boolean; yaAbierto?: boolean } | null>(null)
  jugandoAqui.current = !!aqui
  // La ventana se ha vuelto a abrir con un juego en marcha (v0.225.0): su menú, otra vez a mano
  useEffect(() => {
    if (!EN_ORDENADOR) return
    const mirar = (fases: string[]) =>
      void estadoPrograma()
        .then(async ({ marcha: m }) => {
          const j = m && fases.includes(m.fase) ? await leerJuego(m.id) : null
          if (j) setAqui((a) => a ?? { juego: j, yaAbierto: true })
        })
        .catch(() => undefined)
    mirar(['buscando', 'trayendo', 'sacando', 'partidas', 'jugando'])
    // Y al llegar a ella con un juego que esta ventana no conoce: sin su menú no se podía volver a él ni cerrarlo (v0.228.0)
    const alVolver = () => mirar(['jugando'])
    window.addEventListener('focus', alVolver)
    return () => window.removeEventListener('focus', alVolver)
  }, [])
  const ponerAlDia = useOrdenador()
  useVersionNueva()
  useTamanoDePantalla()
  const cerrarAqui = useCallback(() => setAqui(null), [])
  // Uno que lleva semanas sin tocarse, primero con lo que el usuario apuntó de él (v0.229.0)
  const [olvidado, setOlvidado] = useState<Olvidado | null>(null)
  const jugar = (j: TipoJuego, reanudar: boolean, cargar?: Ranura) => {
    const abrir = () => jugarYa(j, reanudar, cargar)
    if (!pudoOlvidarse(j) || (!EN_ORDENADOR && soloOrdenador(j.sistema))) return abrir()
    void mirarOlvidado(j, abrir).then((o) => (o ? setOlvidado(o) : abrir()), abrir)
  }
  const jugarYa = (j: TipoJuego, reanudar: boolean, cargar?: Ranura) => {
    // En el ordenador, en su emulador (v0.222.0)
    if (EN_ORDENADOR) return setAqui({ juego: j })
    if (soloOrdenador(j.sistema)) return avisar(`«${j.nombre}» se juega en el ordenador. Aquí tienes su ficha, sus horas y sus notas manteniéndolo pulsado`)
    if (!j.enNube) return abrirJuego(j, reanudar, cargar)
    void siguePrestado(j.id).then((si) => (si ? abrirJuego(j, reanudar, cargar) : setDescargar({ juego: j, reanudar, cargar })))
  }
  const abrirJuego = (j: TipoJuego, reanudar: boolean, cargar?: Ranura) => ir({ tipo: 'juego', id: j.id, reanudar, consola: deTodas.current ? 'todas' : consolaDe(j.sistema), cargar }, 'abrir-juego')

  const dibujar = (p: Pantalla, rol: Rol) => {
    switch (p.tipo) {
      case 'inicio':
        return (
          <Inicio
            activa={rol === 'actual'}
            alEstadisticas={() => ir({ tipo: 'estadisticas' }, 'entrar')}
            alAbrirConsola={(consola) => ir({ tipo: 'biblioteca', consola }, 'entrar')}
            alAbrirTodas={() => ir({ tipo: 'biblioteca', consola: 'todas' }, 'entrar')}
            alJugar={jugar}
            alAjustes={() => ir({ tipo: 'ajustes' }, 'entrar')}
          />
        )
      case 'biblioteca':
        return <Biblioteca consola={p.consola} alJugar={jugar} alVolver={() => volver({ tipo: 'inicio' })} alCambiarConsola={(consola) => ir({ tipo: 'biblioteca', consola }, 'ninguna')} />
      case 'estadisticas':
        return <Estadisticas alJugar={jugar} alVolver={() => volver({ tipo: 'inicio' })} />
      case 'ajustes':
        return <Ajustes alVolver={() => volver({ tipo: 'inicio' })} />
      case 'juego':
        return <Juego id={p.id} reanudar={p.reanudar} cargar={p.cargar} alSalir={() => {
              ir({ tipo: 'biblioteca', consola: p.consola }, 'cerrar-juego')
              // Una sola pregunta cada vez
              void leerJuego(p.id).then(async (j) => (j && (await enviarAlSalir(j))) || copiaDiaria())
            }}
          />
    }
  }

  const { actual, saliente, transicion } = vista
  // La que está encima en la animación se dibuja la última
  // Debajo de una pantalla apilada queda el inicio, oculto, para verlo al volver deslizando (v0.26.1)
  const conFondo = !saliente && (actual.tipo === 'biblioteca' || actual.tipo === 'estadisticas' || actual.tipo === 'ajustes')
  const capas: { p: Pantalla; rol: Rol }[] = conFondo
    ? [
        { p: { tipo: 'inicio' }, rol: 'fondo' },
        { p: actual, rol: 'actual' },
      ]
    : saliente
    ? transicion === 'volver'
      ? [
          { p: actual, rol: 'actual' },
          { p: saliente, rol: 'saliente' },
        ]
      : [
          { p: saliente, rol: 'saliente' },
          { p: actual, rol: 'actual' },
        ]
    : [{ p: actual, rol: 'actual' }]

  return (
    <>
      {capas.map(({ p, rol }) => (
        <div
          key={clave(p)}
          className={`capa capa-${p.tipo} ${rol === 'fondo' ? 'fondo' : clases(transicion, rol)}`}
          data-saliendo={rol === 'saliente' ? '' : undefined}
          aria-hidden={rol !== 'actual' ? true : undefined}
          inert={rol !== 'actual' ? true : undefined}
        >
          {dibujar(p, rol)}
        </div>
      ))}
      <HojaDescargar
        pedido={descargar}
        alCerrar={() => setDescargar(null)}
        alJugar={(j, reanudar, cargar) => {
          setDescargar(null)
          abrirJuego(j, reanudar, cargar)
        }}
      />
      <HojaOlvidado de={olvidado} alCerrar={() => setOlvidado(null)} />
      <AyudaMando />
      <AvisoVersion visible={actual.tipo !== 'juego'} />
      <Sincronizador sinJuego={sinJuego} />
      <QuitadosAlli sinJuego={sinJuego} />
      {EN_ORDENADOR ? (
        <>
          <JugarEnOrdenador juego={aqui?.juego ?? null} soloBajar={aqui?.soloBajar} yaAbierto={aqui?.yaAbierto} alCerrar={cerrarAqui} alAcabar={() => void ponerAlDia()} />
          <TecladoMando />
          <AnadirEnOrdenador />
          <PuestaEnMarcha />
          <EmpezarEnOrdenador alTraer={() => void ponerAlDia()} />
        </>
      ) : (
        actual.tipo === 'inicio' && <Bienvenida />
      )}
    </>
  )
}

export function App() {
  return (
    <ProveedorInterfaz>
      <Pantallas />
    </ProveedorInterfaz>
  )
}
