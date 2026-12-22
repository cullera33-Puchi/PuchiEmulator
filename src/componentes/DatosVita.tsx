/**
 * «Juego de PS Vita» en Ajustes (v0.93.0): comprueba si la copia del usuario está descifrada y prepara los .zip con
 * lo que hace falta para ajustar el emulador al juego, o con los trozos que se le pidan en el chat. El juego no sale
 * del aparato: solo salen los .zip que el usuario guarda. Vale también en un ordenador. Desde la v0.94.0, añade el
 * juego a la biblioteca (también con los programas descifrados en otra carpeta) y un programa de prueba propio.
 */
import { useRef, useState } from 'react'
import { useInterfaz } from './Interfaz'
import { anadirJuegoVita, type ResultadoAnadir } from '../lib/biblioteca'
import { compartirFicheros, sellarFecha } from '../lib/copias'
import programaDePrueba from '../../tests/fixtures/prueba-vita.zip?url'
import { plural, tamano } from '../lib/formato'
import { abrirJuegoVita, ErrorJuegoVita, juegoListo, leerPeticion, programasCifrados, sacarDatosVita, sacarPeticion, type AvanceVita, type JuegoVita } from '../lib/juegoVita'
import { registrar } from '../lib/registro'

const mensajeDe = (e: unknown) => (e instanceof ErrorJuegoVita ? e.message : 'No se ha podido leer el juego. Comprueba que el fichero está completo.')

export function DatosVita() {
  const { avisar, confirmar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const selectorCarpeta = useRef<HTMLInputElement>(null)
  const [juego, setJuego] = useState<JuegoVita | null>(null)
  const [elegidos, setElegidos] = useState<File[]>([])
  const [error, setError] = useState('')
  const [marcha, setMarcha] = useState('')
  const [partes, setPartes] = useState<File[]>([])
  const [peticion, setPeticion] = useState('')

  const abrir = async (ficheros: File[]) => {
    setError('')
    setPartes([])
    setMarcha('Leyendo el juego…')
    try {
      const j = await abrirJuegoVita(ficheros)
      setJuego(j)
      setElegidos(ficheros)
      registrar('info', 'Juego de PS Vita leído', {
        serie: j.serie,
        ficheros: j.ficheros.length,
        mb: Math.round(j.tam / 1e6),
        programas: j.programas.length,
        cifrados: programasCifrados(j).length,
        datos: j.datosLegibles ? 'legibles' : 'cifrados',
      })
    } catch (e) {
      setJuego(null)
      setElegidos([])
      setError(mensajeDe(e))
      registrar('error', 'No se pudo leer el juego de PS Vita', (e as Error).message)
    } finally {
      setMarcha('')
    }
  }

  /** Lo elegido después se suma: la carpeta con los programas descifrados va aparte de la del juego */
  const alElegir = (lista: FileList | null, sumar: boolean) => {
    const nuevos = [...(lista ?? [])]
    if (nuevos.length) void abrir(sumar ? [...elegidos, ...nuevos] : nuevos)
  }

  const preparar = async (hacer: (base: string, avance: AvanceVita) => Promise<File[]>, nombre: string) => {
    setError('')
    setPartes([])
    setMarcha('Preparando…')
    try {
      const f = await hacer(`PuchiEmulator-${nombre}-${sellarFecha()}`, (h, t) => setMarcha(`Preparando… ${Math.min(99, Math.floor((h / Math.max(1, t)) * 100))} %`))
      setPartes(f)
      registrar('info', 'Datos del juego de PS Vita preparados', { que: nombre, ficheros: f.length, mb: Math.round(f.reduce((n, x) => n + x.size, 0) / 1e5) / 10 })
    } catch (e) {
      setError(mensajeDe(e))
      registrar('error', 'No se pudieron preparar los datos de PS Vita', (e as Error).message)
    } finally {
      setMarcha('')
    }
  }

  const guardar = async (ficheros: File[]) => {
    const r = await compartirFicheros(ficheros, { sinPermiso: true })
    if (r === 'sin-permiso') avisar('Toca «Guardar» otra vez')
    else if (r === 'descargado') avisar(ficheros.length > 1 ? 'Ficheros descargados' : 'Fichero descargado')
  }

  /** A la biblioteca de PS Vita: el juego elegido o el programa de prueba */
  const anadir = async (ficheros: () => Promise<File[]> | File[], nombre: string) => {
    setError('')
    setMarcha('Copiando…')
    try {
      const r: ResultadoAnadir = await anadirJuegoVita(
        await ficheros(),
        nombre,
        (x) => setMarcha(`Copiando… ${Math.floor(x * 100)} %`),
        (j) => confirmar({ titulo: `«${j.nombre}» ya está en la biblioteca`, mensaje: '¿Cambiar su copia por esta? Tu partida se conserva.', aceptar: 'Cambiar la copia' }),
      )
      if (r.tipo === 'no-reconocido' && r.motivo) setError(`No se ha añadido: ${r.motivo}.`)
      avisar(r.tipo === 'sustituido' ? 'Copia cambiada' : r.tipo === 'repetido' ? 'Ya estaba en la biblioteca de PS Vita' : r.tipo === 'nuevo' ? 'Añadido a la biblioteca de PS Vita' : 'No se ha podido añadir')
    } catch (e) {
      const mensaje = (e as Error).message
      setError(e instanceof ErrorJuegoVita || /no cabe|incompleto/i.test(mensaje) ? mensaje : 'No se ha podido copiar el juego.')
      registrar('error', 'No se pudo añadir un juego de PS Vita', mensaje)
    } finally {
      setMarcha('')
    }
  }

  const cifrados = juego ? programasCifrados(juego) : []
  const listo = juego ? juegoListo(juego) : false
  const ocupado = marcha !== ''
  const conCarpetas = 'webkitdirectory' in HTMLInputElement.prototype

  return (
    <>
      <p className="pie-grupo mb-3">
        Elige tu copia del juego para saber si vale, añádela a la app y prepara los datos que hacen falta para ajustar el emulador, para pasarlos por el chat. El juego no sale de este aparato.
      </p>
      <div className="lista">
        <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => selector.current?.click()}>
          {juego ? 'Elegir otro juego' : 'Elegir el juego (.zip o .vpk)'}
        </button>
        {conCarpetas && (
          <>
            <div className="separador" />
            <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => selectorCarpeta.current?.click()}>
              {juego && !listo ? 'Añadir la carpeta de los programas descifrados' : 'Elegir la carpeta del juego'}
            </button>
          </>
        )}
      </div>
      <p className="pie-grupo">
        Un juego de varios gigas puede tardar un rato en leerse. Si lo tienes en un ordenador, abre allí {`${location.host}${import.meta.env.BASE_URL}`.replace(/\/$/, '')} y entra en Ajustes, Juego de PS Vita.
      </p>

      {ocupado && (
        <p className="mt-4 texto-15 text-zinc-500" role="status">
          {marcha}
        </p>
      )}
      {error && <p className="mt-4 texto-15 text-red-600 dark:text-red-500">{error}</p>}

      {juego && (
        <>
          <p className="cabecera-grupo mt-5">Tu juego</p>
          <div className="lista" data-testid="juego-vita">
            <div className="fila justify-between gap-3">
              <span className="min-w-0 truncate">{juego.titulo || 'Sin título'}</span>
              <span className="shrink-0 text-zinc-500">{juego.serie}</span>
            </div>
            <div className="separador" />
            <div className="fila justify-between gap-3">
              <span>Tamaño</span>
              <span className="text-zinc-500">
                {plural(juego.ficheros.length, 'fichero', 'ficheros')}, {tamano(juego.tam)}
              </span>
            </div>
            <div className="separador" />
            <div className="fila justify-between gap-3">
              <span>Programa</span>
              <span className={cifrados.length || !juego.datosLegibles ? 'text-red-600 dark:text-red-500' : 'text-zinc-500'}>{!juego.datosLegibles ? 'No se puede leer' : cifrados.length ? `Cifrado (${cifrados.length} de ${juego.programas.length})` : 'Descifrado'}</span>
            </div>
            <div className="separador" />
            <div className="fila justify-between gap-3">
              <span>Datos</span>
              <span className={juego.datosLegibles ? 'text-zinc-500' : 'text-red-600 dark:text-red-500'}>{juego.datosLegibles ? 'Se pueden leer' : 'Cifrados'}</span>
            </div>
          </div>
          <p className="pie-grupo">
            {listo
              ? 'Esta copia vale.'
              : !juego.datosLegibles
                ? 'Es una copia sacada tal cual de la consola, con todo cifrado. Instálala en Vita3K en tu ordenador y elige aquí la carpeta del juego ya instalado («ux0/app» y el código del juego).'
                : 'Falta descifrar el programa. En Vita3K, en tu ordenador, haz clic derecho en el juego y elige «Other» y «Decrypt All SELF». Los deja en su carpeta «cache», en «decrypted_selfs». Vuelve aquí con ese ordenador y añade esa carpeta. Aunque siga cifrado, puedes preparar los datos: la lista de ficheros ya me sirve.'}
          </p>

          <div className="lista mt-5">
            {listo && (
              <>
                <button className="fila font-semibold text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void anadir(() => elegidos, `${juego.titulo || juego.serie || 'Juego'}.vpk`)}>
                  Añadir el juego a la app
                </button>
                <div className="separador" />
              </>
            )}
            <button className="fila font-semibold text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void preparar((b, a) => sacarDatosVita(juego, b, a), 'vita-datos')}>
              Preparar los datos
            </button>
          </div>
          <p className="pie-grupo">El programa del juego, la lista de sus ficheros y los índices de sus datos, en ficheros .zip que admite el chat.</p>

          <p className="cabecera-grupo mt-5">Petición del chat</p>
          <div className="lista">
            <textarea
              aria-label="Petición del chat"
              className="block w-full resize-none bg-transparent px-4 py-3 font-mono texto-13 outline-none"
              rows={4}
              placeholder="Pega aquí el texto que te dé en el chat"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={peticion}
              onChange={(e) => setPeticion(e.target.value)}
            />
            <div className="separador" />
            <button className="fila text-acento disabled:text-zinc-400 dark:text-acento-oscuro" disabled={ocupado || !peticion.trim()} onClick={() => void preparar(async (b, a) => sacarPeticion(leerPeticion(peticion, juego), b, a), 'vita-pedido')}>
              Preparar lo que pide
            </button>
          </div>
          <p className="pie-grupo">Para los trozos del juego que necesite después, sin mandar el juego entero.</p>
        </>
      )}

      {partes.length > 0 && (
        <>
          <p className="cabecera-grupo mt-5">Listo para el chat</p>
          <div className="lista" data-testid="partes-vita">
            {partes.map((f, i) => (
              <div key={f.name}>
                {i > 0 && <div className="separador" />}
                <button className="fila justify-between gap-3" onClick={() => void guardar([f])}>
                  <span className="text-acento dark:text-acento-oscuro">{partes.length > 1 ? `Guardar la parte ${i + 1} de ${partes.length}` : 'Guardar'}</span>
                  <span className="shrink-0 text-zinc-500">{tamano(f.size)}</span>
                </button>
              </div>
            ))}
            {partes.length > 1 && (
              <>
                <div className="separador" />
                <button className="fila font-semibold text-acento dark:text-acento-oscuro" onClick={() => void guardar(partes)}>
                  Guardar todas
                </button>
              </>
            )}
          </div>
          <p className="pie-grupo">Guárdalas en Archivos y adjúntalas en el chat.</p>
        </>
      )}

      <p className="cabecera-grupo mt-5">Prueba en este iPhone</p>
      <div className="lista">
        <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void anadir(async () => [new File([await (await fetch(programaDePrueba)).blob()], 'prueba-vita.zip')], 'prueba-vita.zip')}>
          Añadir el programa de prueba
        </button>
      </div>
      <p className="pie-grupo">Un programa propio y pequeño, para saber si la PS Vita arranca aquí sin tener aún el juego. Ábrelo desde su biblioteca: tienes que ver tres cuadros de colores, oír un tono y ver encenderse un cuadro con cada botón.</p>

      <input
        ref={selector}
        type="file"
        multiple
        className="hidden"
        data-testid="selector-vita"
        onChange={(e) => {
          alElegir(e.target.files, false)
          e.target.value = ''
        }}
      />
      <input
        ref={(el) => {
          selectorCarpeta.current = el
          el?.setAttribute('webkitdirectory', '')
        }}
        type="file"
        multiple
        className="hidden"
        data-testid="selector-vita-carpeta"
        onChange={(e) => {
          alElegir(e.target.files, !!juego && !listo)
          e.target.value = ''
        }}
      />
    </>
  )
}
