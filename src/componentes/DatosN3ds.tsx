/**
 * «Juego de Nintendo 3DS» en Ajustes (v0.186.0): dice si un juego, una actualización o un contenido está cifrado,
 * parte por parte, qué idiomas se le ven, y saca los textos o los datos en .zip para el chat. El juego no sale del
 * aparato: solo los .zip que el usuario guarda. La app no descifra nada.
 */
import { useRef, useState } from 'react'
import { anadirDisco } from '../lib/biblioteca'
import { sellarFecha } from '../lib/copias'
import { agruparDiscos } from '../lib/discos'
import { plural, tamano } from '../lib/formato'
import { abrirJuego3ds, estadoDe, sacarDatos3ds, sacarTextos3ds, type Contenido3ds, type Estado3ds } from '../lib/juego3ds'
import { ErrorJuegoVita, leerPeticion, sacarPeticion, type AvanceVita } from '../lib/juegoVita'
import { registrar } from '../lib/registro'
import { PartesChat, PeticionChat } from './DatosChat'
import { useInterfaz } from './Interfaz'

const mensajeDe = (e: unknown) => (e instanceof ErrorJuegoVita ? e.message : 'No se ha podido leer el juego. Comprueba que el fichero está completo.')
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const porciento = (h: number, t: number) => Math.min(99, Math.floor((h / Math.max(1, t)) * 100))
const ROJO = 'text-red-600 dark:text-red-500'
const NOMBRE_ESTADO = { descifrado: 'Descifrado', cifrado: 'Cifrado', 'a medias': 'Descifrado a medias' }

export function DatosN3ds() {
  const { avisar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const [juego, setJuego] = useState<Contenido3ds | null>(null)
  const [fichero, setFichero] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [marcha, setMarcha] = useState('')
  const [partes, setPartes] = useState<File[]>([])

  const abrir = async (f: File) => {
    setError('')
    setPartes([])
    setMarcha('Leyendo el juego…')
    try {
      const j = await abrirJuego3ds(f, (h, t) => setMarcha(`Buscando los textos… ${porciento(h, t)} %`))
      setJuego(j)
      setFichero(f)
      registrar('info', 'Juego de Nintendo 3DS leído', { serie: j.serie || 'ninguna', clase: j.clase, estado: j.comprimido ? 'comprimido' : estadoDe(j), mb: Math.round(j.tam / 1e6), ficheros: j.ficheros.length, textos: j.textos.length, idiomas: j.idiomas.length })
    } catch (e) {
      setJuego(null)
      setFichero(null)
      setError(mensajeDe(e))
      registrar('error', 'No se pudo leer el juego de Nintendo 3DS', { motivo: e instanceof ErrorJuegoVita ? 'no vale' : (e as Error).message })
    } finally {
      setMarcha('')
    }
  }

  const preparar = async (hacer: (base: string, avance: AvanceVita) => Promise<File[]>, nombre: string) => {
    setError('')
    setPartes([])
    setMarcha('Preparando…')
    try {
      const f = await hacer(`PuchiEmulator-${nombre}-${sellarFecha()}`, (h, t) => setMarcha(`Preparando… ${porciento(h, t)} %`))
      setPartes(f)
      registrar('info', 'Datos del juego de Nintendo 3DS preparados', { que: nombre, ficheros: f.length, mb: Math.round(f.reduce((n, x) => n + x.size, 0) / 1e5) / 10 })
    } catch (e) {
      setError(mensajeDe(e))
      registrar('error', 'No se pudieron preparar los datos de Nintendo 3DS', (e as Error).message)
    } finally {
      setMarcha('')
    }
  }

  const anadir = async (f: File) => {
    setError('')
    setMarcha('Copiando…')
    try {
      const g = (await agruparDiscos([f], 'n3ds')).discos[0]
      if (!g) throw new ErrorJuegoVita('No se ha podido añadir el juego.')
      const r = await anadirDisco(g, (x) => setMarcha(`Copiando… ${Math.floor(x * 100)} %`))
      avisar(r.tipo === 'repetido' ? 'Ya estaba en la biblioteca de Nintendo 3DS' : r.tipo === 'no-reconocido' ? 'No se ha podido añadir' : 'Añadido a la biblioteca de Nintendo 3DS')
    } catch (e) {
      const mensaje = (e as Error).message
      setError(e instanceof ErrorJuegoVita || /no cabe|incompleto/i.test(mensaje) ? mensaje : 'No se ha podido copiar el juego.')
      registrar('error', 'No se pudo añadir un juego de Nintendo 3DS', mensaje)
    } finally {
      setMarcha('')
    }
  }

  const ocupado = marcha !== ''
  const estado = juego && !juego.comprimido ? estadoDe(juego) : null
  const fila = (nombre: string, valor: string, mal = false) => (
    <div key={nombre}>
      <div className="separador" />
      <div className="fila justify-between gap-3">
        <span className="shrink-0">{nombre}</span>
        <span className={`min-w-0 text-right ${mal ? ROJO : 'text-zinc-500'}`}>{valor}</span>
      </div>
    </div>
  )
  const textoDe = (p: { programa: Estado3ds; datos: Estado3ds }) =>
    p.programa && p.datos && p.programa !== p.datos ? `Programa ${p.programa}, datos ${p.datos === 'cifrado' ? 'cifrados' : 'descifrados'}` : mayuscula(p.programa ?? p.datos ?? 'vacío')
  const pesoTextos = juego ? juego.textos.reduce((n, f) => n + f.tam, 0) : 0

  return (
    <>
      <p className="pie-grupo mb-3">Elige un juego de Nintendo 3DS para saber si está cifrado y para sacar sus textos, por si quieres que los traduzcamos en el chat. Valen también las actualizaciones y los contenidos adicionales. El juego no sale de este aparato.</p>
      <div className="lista">
        <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => selector.current?.click()}>
          {juego ? 'Elegir otro juego' : 'Elegir el juego (.3ds, .cci, .cxi o .cia)'}
        </button>
      </div>

      {ocupado && (
        <p className="mt-4 texto-15 text-zinc-500" role="status">
          {marcha}
        </p>
      )}
      {error && <p className={`mt-4 texto-15 ${ROJO}`}>{error}</p>}

      {juego && fichero && (
        <>
          <p className="cabecera-grupo mt-5">{juego.clase === 'juego' || juego.clase === 'otro' ? 'Tu juego' : mayuscula(juego.clase)}</p>
          <div className="lista" data-testid="juego-3ds">
            <div className="fila justify-between gap-3">
              <span className="min-w-0 truncate">{juego.titulo || fichero.name}</span>
              <span className="shrink-0 text-zinc-500">{juego.serie}</span>
            </div>
            {fila('Estado', estado ? NOMBRE_ESTADO[estado] : 'Comprimido por Azahar', estado !== null && estado !== 'descifrado')}
            {/* Con todo igual sobra repetirlo; un contenido adicional puede traer decenas de partes */}
            {estado === 'a medias' && juego.partes.slice(0, 12).map((p) => fila(p.nombre, textoDe(p), p.programa === 'cifrado' || p.datos === 'cifrado'))}
            {fila('Tamaño', juego.ficheros.length ? `${plural(juego.ficheros.length, 'fichero', 'ficheros')}, ${tamano(juego.tam)}` : tamano(juego.tam))}
            {juego.ficheros.length > 0 && fila('Textos', juego.textos.length ? `${plural(juego.textos.length, 'fichero', 'ficheros')}, ${tamano(pesoTextos)}` : 'Sin reconocer')}
            {juego.idiomas.length > 0 && fila('Idiomas', mayuscula(juego.idiomas.join(', ')))}
          </div>
          <p className="pie-grupo">
            {juego.comprimido
              ? 'Se puede jugar, pero comprimido no se puede mirar por dentro. Para sacar los textos, descomprímelo antes en Azahar, en un ordenador, o elige el original.'
              : estado === 'cifrado' || estado === 'a medias'
                ? 'La app no lo puede abrir ni leer sus textos: no lleva las claves de la consola. Descífralo en tu 3DS con GodMode9 (botón A sobre el fichero y «Decrypt file») y vuelve a elegirlo aquí.'
                : juego.motivo
                  ? `Se puede leer, pero no jugar: ${juego.motivo}.`
                  : 'Esta copia vale para jugar.'}
            {juego.ficheros.length > 0 && !juego.textos.length ? ' No reconozco sus textos por el nombre: prepara los datos y los busco yo.' : ''}
            {juego.idiomas.length > 0 ? ' Los idiomas salen de los nombres de los ficheros: puede haber más.' : ''}
          </p>

          <div className="lista mt-5">
            {!juego.motivo && (
              <button className="fila font-semibold text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void anadir(fichero)}>
                Añadir el juego a la app
              </button>
            )}
            {juego.textos.length > 0 && (
              <>
                {!juego.motivo && <div className="separador" />}
                <button className="fila font-semibold text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void preparar((b, a) => sacarTextos3ds(juego, b, a), '3ds-textos')}>
                  Sacar los textos
                </button>
              </>
            )}
            {juego.ficheros.length > 0 && (
              <>
                {(!juego.motivo || juego.textos.length > 0) && <div className="separador" />}
                <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={() => void preparar((b, a) => sacarDatos3ds(juego, b, a), '3ds-datos')}>
                  Preparar los datos
                </button>
              </>
            )}
          </div>
          {juego.ficheros.length > 0 && <p className="pie-grupo">Los textos son los ficheros de mensajes y de letras. Los datos, el programa y la lista de todo lo que lleva el juego. Salen en ficheros .zip que admite el chat.</p>}

          {juego.ficheros.length > 0 && <PeticionChat ocupado={ocupado} alPreparar={(peticion) => void preparar(async (b, a) => sacarPeticion(leerPeticion(peticion, juego), b, a), '3ds-pedido')} />}
        </>
      )}

      <PartesChat partes={partes} testid="partes-3ds" />

      <input
        ref={selector}
        type="file"
        className="hidden"
        data-testid="selector-3ds"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void abrir(f)
        }}
      />
    </>
  )
}
