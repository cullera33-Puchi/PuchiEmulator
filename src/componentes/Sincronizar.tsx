/**
 * «Sincronizar» (v0.222.0): un botón, en el inicio y en Ajustes, que deja igual el iPhone y el ordenador por Google Drive. Con el permiso
 * de Google aún vigente también sale solo, al abrir la app y al cerrar un juego.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { cuando, plural } from '../lib/formato'
import { conectado, cuentaGoogle, dejarDeEsperar, desconectar, ErrorGoogle, pedirEnLaMisma, pedirPermiso, permisoVigente, recogerPermiso } from '../lib/google'
import { EN_ORDENADOR } from '../lib/ordenador'
import { registrar } from '../lib/registro'
import { olvidarDrive, sincronizar, ultimaSincro, type Sincronizado } from '../lib/sincro/drive'
import { traerPartidas, type Llegada } from '../lib/sincro/sincro'
import { Hoja, useInterfaz } from './Interfaz'
import { avisarJuegosCambiados } from './JuegosEnNube'

const EVENTO = 'sincronizar-drive'
const CAMBIO = 'sincronizar-cambio'
let enMarcha = false
const poner = (v: boolean) => {
  enMarcha = v
  window.dispatchEvent(new Event(CAMBIO))
}

/** Sincroniza si no hace falta preguntar nada a Google. Dice si ha podido empezar */
export function sincronizarSolo(): boolean {
  if (!permisoVigente()) return false
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: 'solo' }))
  return true
}

/** La pide quien sea; la hace `Sincronizador`, que está siempre en la página */
const pedir = () => window.dispatchEvent(new CustomEvent(EVENTO, { detail: 'boton' }))

function useEstado() {
  const [, otra] = useState(0)
  useEffect(() => {
    const f = () => otra((n) => n + 1)
    window.addEventListener(CAMBIO, f)
    return () => window.removeEventListener(CAMBIO, f)
  }, [])
  return { enMarcha, conectado: conectado(), ultima: ultimaSincro() }
}

function textoDe(r: Sincronizado): string {
  const t = [
    r.puestas.length ? plural(r.puestas.length, 'partida actualizada', 'partidas actualizadas') : '',
    r.juegos ? plural(r.juegos, 'juego nuevo', 'juegos nuevos') : '',
    r.sesiones ? plural(r.sesiones, 'rato de juego', 'ratos de juego') : '',
  ].filter(Boolean)
  const otro = EN_ORDENADOR ? 'del iPhone' : 'del ordenador'
  return [t.length ? `Sincronizado: ${t.join(', ')}` : r.solo ? `Guardado en Google Drive. En esta cuenta aún no hay nada ${otro}: si ya lo has conectado allí, mira que sea la misma` : 'Todo al día', ...r.avisos].join('. ')
}

export function Sincronizador({ sinJuego }: { sinJuego: () => boolean }) {
  const { avisar } = useInterfaz()
  const [esperando, setEsperando] = useState(false)
  const [choques, setChoques] = useState<Llegada[]>([])
  const libre = useRef(sinJuego)
  libre.current = sinJuego

  const otra = useRef(false)
  const hacerRef = useRef<((p: Promise<string>, solo: boolean) => Promise<void>) | null>(null)
  const hacer = useCallback(
    async (permiso: Promise<string>, solo: boolean) => {
      if (enMarcha) return
      poner(true)
      const espera = setTimeout(() => setEsperando(!solo && !permisoVigente()), 700)
      try {
        const token = await permiso
        clearTimeout(espera)
        setEsperando(false)
        const r = await sincronizar(token, () => libre.current())
        if (r.puestas.length || r.juegos || r.sesiones || r.listas) avisarJuegosCambiados()
        // Con un juego delante no sale nada: al volver ya está
        if (!libre.current()) return
        if (r.choques.length) setChoques(r.choques)
        if (!solo || r.puestas.length || r.juegos) avisar(textoDe(r), r.deshacer && { texto: 'Deshacer', fn: () => void r.deshacer!().then(avisarJuegosCambiados) })
      } catch (e) {
        registrar('aviso', 'Sin sincronizar por Google Drive', (e as Error).message)
        if (solo || (e as Error).message === 'Cancelado') return
        if (e instanceof ErrorGoogle && e.enLaMisma && !EN_ORDENADOR) avisar((e as Error).message, { texto: 'Abrir aquí', fn: pedirEnLaMisma })
        else avisar((e as Error).message)
      } finally {
        clearTimeout(espera)
        setEsperando(false)
        poner(false)
        // Un toque mientras se sincronizaba solo no se pierde (v0.223.0): lo que había podía ser lo de antes
        const t = otra.current ? permisoVigente() : null
        otra.current = false
        if (t) void hacerRef.current?.(Promise.resolve(t), false)
      }
    },
    [avisar],
  )

  hacerRef.current = hacer

  useEffect(() => {
    const f = (e: Event) => {
      const solo = (e as CustomEvent<string>).detail === 'solo'
      if (enMarcha) {
        if (!solo) otra.current = true
        return
      }
      // La ventana de Google tiene que abrirse en este mismo toque
      void hacer(pedirPermiso({ ordenador: EN_ORDENADOR, solo }), solo)
    }
    window.addEventListener(EVENTO, f)
    // De vuelta de Google en esta misma ventana, o al abrir la app con el permiso vigente
    let token: string | null = null
    try {
      token = recogerPermiso()
    } catch (e) {
      avisar((e as Error).message)
    }
    if (token) void hacer(Promise.resolve(token), false)
    else if (permisoVigente()) void hacer(Promise.resolve(permisoVigente()!), true)
    // En el ordenador la ventana se abre y se cierra sola si ya se había aceptado
    else if (EN_ORDENADOR && conectado()) void hacer(pedirPermiso({ ordenador: true, solo: true }), true)
    return () => window.removeEventListener(EVENTO, f)
  }, [hacer, avisar])

  const elegir = async (l: Llegada, suya: boolean) => {
    try {
      const t = await traerPartidas(suya ? [l] : [], suya ? [] : [l])
      if (suya && !t.puestas) throw new Error('No se ha podido poner esa partida: la de aquí sigue como estaba')
      avisarJuegosCambiados()
      const quedan = choques.filter((x) => x !== l)
      setChoques(quedan)
      // Lo elegido, para el ordenador
      if (!quedan.length) sincronizarSolo()
    } catch (e) {
      avisar((e as Error).message)
    }
  }
  const primero = choques[0]
  return (
    <>
      <Hoja abierta={esperando} alCerrar={dejarDeEsperar} titulo="Google Drive">
        <p className="texto-15 text-zinc-500" role="status">
          Esperando a Google… Si se ha abierto su ventana, entra con tu cuenta y acepta el permiso. La app solo ve los ficheros que crea ella.
        </p>
        {!EN_ORDENADOR && (
          <button className="boton-lleno mt-4 w-full" onClick={pedirEnLaMisma}>
            No se abre: hacerlo aquí
          </button>
        )}
      </Hoja>
      <Hoja abierta={!!primero} alCerrar={() => setChoques([])} titulo={primero?.juego.nombre}>
        {primero && (
          <div data-testid="elegir-partida">
            <p className="texto-15 text-zinc-500">Has jugado en los dos sitios desde la última vez. ¿Con qué partida sigues? De la otra queda una copia.</p>
            <div className="mt-4 grid gap-2">
              <button className="boton-lleno" onClick={() => void elegir(primero, true)}>
                La del ordenador, {cuando(primero.llega.fecha).toLowerCase()}
              </button>
              <button className="h-12 rounded-xl bg-zinc-200 texto-17 font-semibold dark:bg-zinc-800" onClick={() => void elegir(primero, false)}>
                La de este iPhone{primero.fechaAqui ? `, ${cuando(primero.fechaAqui).toLowerCase()}` : ''}
              </button>
            </div>
          </div>
        )}
      </Hoja>
    </>
  )
}

/** En la cabecera del inicio, desde que se conecta por primera vez */
export function BotonSincronizar() {
  const e = useEstado()
  if (!e.conectado) return null
  return (
    <button className="boton-icono" aria-label="Sincronizar" aria-busy={e.enMarcha} onClick={pedir}>
      <RefreshCw size={21} className={e.enMarcha ? 'animate-spin motion-reduce:animate-none' : ''} />
    </button>
  )
}

export function AjustesSincronizar() {
  const { confirmar } = useInterfaz()
  const e = useEstado()
  const cuenta = cuentaGoogle()
  return (
    <>
      <p className="cabecera-grupo">Google Drive</p>
      <div className="lista" data-testid="sincronizar">
        <button className="fila justify-between disabled:opacity-40" disabled={e.enMarcha} onClick={pedir}>
          <span className="text-acento dark:text-acento-oscuro">{e.enMarcha ? 'Sincronizando…' : e.conectado ? 'Sincronizar ahora' : 'Conectar con Google Drive'}</span>
          {e.conectado && e.ultima > 0 && <span className="ml-3 truncate text-zinc-500">{cuando(e.ultima)}</span>}
        </button>
        {e.conectado && (
          <>
            {cuenta && (
              <>
                <div className="separador" />
                <p className="fila justify-between">
                  <span>Cuenta</span>
                  <span className="ml-3 truncate text-zinc-500">{cuenta}</span>
                </p>
              </>
            )}
            <div className="separador" />
            <button
              className="fila text-red-600 dark:text-red-500"
              onClick={async () => {
                if (!(await confirmar({ titulo: '¿Desconectar Google Drive?', mensaje: 'Aquí no se borra nada, y lo que hay en tu Drive se queda.', aceptar: 'Desconectar' }))) return
                desconectar()
                olvidarDrive()
                poner(false)
              }}
            >
              Desconectar
            </button>
          </>
        )}
      </div>
      <p className="pie-grupo">
        Deja igual el iPhone y el ordenador: las partidas guardadas dentro de cada juego, las horas, las notas, el diario, el plan y la lista de juegos. Los juegos y las copias siguen en iCloud. Los guardados rápidos no pasan: guarda dentro del juego. Google pide
        permiso otra vez pasada una hora, con solo tocar «Sincronizar».
      </p>
    </>
  )
}
