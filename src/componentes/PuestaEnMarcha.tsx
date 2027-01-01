/**
 * La puesta en marcha en el ordenador (v0.226.0): qué está listo y qué falta, mirado de verdad y en orden, y cada cosa con su botón.
 * Solo salen las consolas de las que hay juegos en la biblioteca. Se abre la primera vez, en Ajustes y cuando un juego no se abre
 */
import { Check, Circle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { listarJuegos, type Juego } from '../lib/almacen'
import { plural } from '../lib/formato'
import { conectado } from '../lib/google'
import { modeloDe, ultimoMando } from '../lib/mandoFisico'
import { DEL_ORDENADOR, equipo, pedirSincro, ponerEmulador, ponerVisual, sitiosDe, type Equipo, type SitioOrdenador } from '../lib/ordenador'
import { SISTEMAS, type Sistema } from '../lib/sistemas'
import { Hoja, useInterfaz } from './Interfaz'
import { useBuscarBios } from './Ordenador'

export const PUESTA_EN_MARCHA = 'puesta-en-marcha'
export const abrirPuestaEnMarcha = () => window.dispatchEvent(new Event(PUESTA_EN_MARCHA))

/** Qué fichero es y dónde se deja, en cada consola que lo pide */
const QUE_PONER: Partial<Record<Sistema, string>> = {
  ps2: 'La BIOS de tu PlayStation 2: un fichero de 4 MB, en iCloud Drive o en la carpeta de juegos.',
  psx: 'La BIOS de tu PlayStation: un fichero de 512 KB, en iCloud Drive o en la carpeta de juegos.',
  ps3: 'El firmware, PS3UPDAT.PUP: se descarga gratis de la web de PlayStation. Déjalo en la carpeta de juegos.',
  switch: 'Las claves (prod.keys) y el firmware de tu Switch, en la carpeta de juegos, dentro de «Switch».',
}

type Consola = Equipo['consolas'][number]
interface Visto {
  e: Equipo
  juegos: Juego[]
  sitios: Record<string, SitioOrdenador>
}

/** Lo que falta de cada consola con juegos, en el orden en que se hace */
export function porHacer({ e, juegos }: Visto): { instalar: Consola[]; poner: Consola[] } {
  const suyas = new Set<string>(juegos.map((j) => j.sistema))
  const consolas = e.consolas.filter((c) => suyas.has(c.sistema) && !c.otro && !c.listo)
  return { instalar: consolas.filter((c) => c.falta !== 'bios'), poner: consolas.filter((c) => c.falta === 'bios') }
}

export function PuestaEnMarcha() {
  const { avisar } = useInterfaz()
  const [abierta, setAbierta] = useState(false)
  const [visto, setVisto] = useState<Visto | null>(null)
  const [haciendo, setHaciendo] = useState('')
  const [mando, setMando] = useState('')
  const buscarBios = useBuscarBios()
  const vive = useRef(true)

  const mirar = useCallback(async () => {
    try {
      const juegos = (await listarJuegos()).filter((j) => DEL_ORDENADOR.includes(j.sistema))
      const [e, sitios] = await Promise.all([equipo(), juegos.length ? sitiosDe(juegos) : {}])
      const v = { e, juegos, sitios }
      if (vive.current) setVisto(v)
      return v
    } catch (x) {
      avisar((x as Error).message)
      return null
    }
  }, [avisar])

  useEffect(() => {
    vive.current = true
    const abrir = () => {
      setAbierta(true)
      void mirar()
    }
    window.addEventListener(PUESTA_EN_MARCHA, abrir)
    return () => {
      vive.current = false
      window.removeEventListener(PUESTA_EN_MARCHA, abrir)
    }
  }, [mirar])
  // El mando, según se usa
  useEffect(() => {
    if (!abierta) return
    const ver = () => setMando(ultimoMando() ?? '')
    ver()
    const t = setInterval(ver, 1000)
    return () => clearInterval(t)
  }, [abierta])

  /** Todo lo que se puede hacer sin el usuario, una cosa detrás de otra. Lo que falla no para lo demás */
  const todo = async (solo?: Consola) => {
    const fallos: string[] = []
    const vale = (c: Consola) => !solo || c.sistema === solo.sistema
    const hacer = async (c: Consola, que: string, f: () => Promise<unknown>) => {
      setHaciendo(`${que} ${SISTEMAS[c.sistema].nombre}…`)
      await f().catch((x: Error) => fallos.push(`${SISTEMAS[c.sistema].nombre}: ${x.message}`))
    }
    try {
      let v = visto ?? (await mirar())
      if (v && !v.e.visual && !solo) {
        setHaciendo('Instalando lo de Microsoft: di que sí a Windows…')
        await ponerVisual().catch((x: Error) => fallos.push(x.message))
      }
      for (const c of v ? porHacer(v).instalar.filter(vale) : []) {
        // Dos consolas pueden llevar el mismo emulador: la segunda ya está
        const sigue = (await equipo()).consolas.find((x) => x.sistema === c.sistema && !x.otro)
        if (!sigue || sigue.listo || sigue.falta === 'bios') continue
        await hacer(sigue, sigue.falta === 'tarjeta' ? 'Preparando' : 'Instalando', () => (sigue.falta === 'tarjeta' ? pedirSincro('preparar', { clave: sigue.clave }) : ponerEmulador(sigue.sistema)))
        v = await mirar()
      }
      for (const c of v ? porHacer(v).poner.filter(vale) : []) await hacer(c, 'Buscando lo que pide', () => buscarBios(c.sistema))
      v = await mirar()
      if (!v) return
      const queda = porHacer(v)
      avisar(fallos.length ? fallos.join('. ') : queda.instalar.length || queda.poner.length ? 'Hecho lo que se podía. Abajo está lo que tienes que poner tú' : 'Todo listo para jugar')
    } catch (x) {
      avisar((x as Error).message)
    } finally {
      setHaciendo('')
    }
  }

  // Todas son botones, para pasar por ellas con el mando: la que falta se hace y las demás se vuelven a mirar
  const paso = (listo: boolean, titulo: string, texto: ReactNode, hacerlo?: () => Promise<unknown>) => (
    <button
      className="fila items-start gap-3 py-3 text-left"
      data-ayuda={hacerlo ? 'Preparar' : 'Volver a mirar'}
      aria-label={`${titulo}: ${listo ? 'listo' : 'falta'}`}
      disabled={!!haciendo}
      onClick={() => void (hacerlo ? hacerlo() : mirar().then((v) => v && avisar('Mirado otra vez')))}
    >
      {listo ? <Check size={20} className="mt-0.5 shrink-0 text-green-600 dark:text-green-500" /> : <Circle size={20} className="mt-0.5 shrink-0 text-zinc-400" />}
      <span className="min-w-0 flex-1">
        <span className="block">{titulo}</span>
        <span className="block texto-13 text-zinc-500">{texto}</span>
      </span>
    </button>
  )
  const hay = visto && porHacer(visto)
  const faltan = hay && visto ? [...(visto.e.visual ? [] : ['visual']), ...hay.instalar, ...hay.poner] : []
  const sinSitio = visto?.juegos.filter((j) => !visto.sitios[j.id]) ?? []
  const modelo = modeloDe(mando)
  return (
    <Hoja abierta={abierta} alCerrar={() => !haciendo && setAbierta(false)} titulo="Puesta en marcha">
      {!visto ? (
        <p className="pie-grupo">Mirando el ordenador…</p>
      ) : (
        <div data-testid="puesta-en-marcha">
          <button className="boton-lleno w-full disabled:opacity-60" data-foco-inicial disabled={!!haciendo} onClick={() => (faltan.length ? void todo() : setAbierta(false))}>
            {haciendo || (faltan.length ? 'Preparar todo lo que falta' : 'Todo listo')}
          </button>
          <div className="lista mt-4">
            {paso(visto.e.icloud, 'iCloud Drive', visto.e.icloud ? 'Encontrado: de ahí salen tus juegos y tus copias.' : 'No lo encuentro. Instala «iCloud para Windows» de la Microsoft Store, activa iCloud Drive y vuelve a mirar. Si está en otra carpeta, se elige en Ajustes, Este ordenador.')}
            <div className="separador" />
            {paso(visto.juegos.length > 0, 'Tus juegos', visto.juegos.length ? `${plural(visto.juegos.length, 'juego', 'juegos')} de consolas que se juegan aquí${sinSitio.length ? `. No encuentro el fichero de ${sinSitio.length}: ${sinSitio.slice(0, 3).map((j) => j.nombre).join(', ')}${sinSitio.length > 3 ? ' y más' : ''}. Se buscan por su nombre en iCloud Drive y en la carpeta de juegos` : ', y todos tienen su fichero'}.` : 'Trae tu biblioteca desde la copia del iPhone o añade los que estén en la carpeta de juegos con «+».')}
            <div className="separador" />
            {paso(!!mando, 'Mando', mando ? `${modelo.nombre || 'Mando'}: se juega con el último que tocas.` : 'Pulsa cualquier botón. Los de Bluetooth se emparejan en los ajustes de Windows.')}
            <div className="separador" />
            {!visto.e.visual && (
              <>
                {paso(false, 'Visual C++ de Microsoft', 'Windows no lo trae, y sin él varios emuladores no se abren. Lo instala el botón de arriba; Windows te pedirá permiso.')}
                <div className="separador" />
              </>
            )}
            {paso(conectado(), 'Google Drive', conectado() ? 'Las partidas van y vienen solas.' : 'Opcional. Para pasar las partidas al iPhone sin tocar ficheros: Ajustes, Este ordenador, «Conectar con Google Drive».')}
          </div>
          {visto.juegos.length > 0 && (
            <>
              <p className="cabecera-grupo mt-5">Consolas de las que tienes juegos</p>
              <div className="lista">
                {visto.e.consolas
                  .filter((c) => !c.otro && visto.juegos.some((j) => j.sistema === c.sistema))
                  .map((c, i) => (
                    <div key={c.sistema}>
                      {i > 0 && <div className="separador" />}
                      {paso(c.listo, SISTEMAS[c.sistema].nombre, c.listo ? `Lista, con ${c.emulador}.` : c.falta === 'bios' ? QUE_PONER[c.sistema] ?? 'Falta su BIOS.' : c.falta === 'tarjeta' ? 'Falta pasar su tarjeta de memoria a una carpeta, para llevar las partidas al iPhone. La de antes no se toca.' : 'Falta su emulador. Se baja de su web oficial.', c.listo ? undefined : () => todo(c))}
                    </div>
                  ))}
              </div>
            </>
          )}
          <p className="pie-grupo">Las BIOS, el firmware y las claves los pones tú, de tus consolas: la app no los busca en Internet.</p>
        </div>
      )}
    </Hoja>
  )
}
