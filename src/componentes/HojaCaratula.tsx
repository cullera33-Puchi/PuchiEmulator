/**
 * Elegir la carátula de un juego: búsqueda en el archivo de libretro por nombre, foto propia o
 * quitarla. Las miniaturas de la búsqueda se cargan de internet solo mientras la hoja está abierta.
 * Para un juego de fuera de la app (v0.192.0), la búsqueda es en la Wikipedia (`portadas.ts`).
 */
import { EN_ORDENADOR } from '../lib/ordenador'
import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { borrarCaratula, guardarCaratula, leerCaratula, modificarJuego, type Caratula, type Juego, type JuegoFuera } from '../lib/almacen'
import { bajarImagen, buscarCaratulas, descargarCaratula, nombreVisible, reducirImagen, urlCaratula } from '../lib/caratulas'
import { olvidarCapturas } from '../lib/capturas'
import { buscarPortadas } from '../lib/portadas'
import { registrar } from '../lib/registro'
import { Hoja, useInterfaz } from './Interfaz'

/** Una carátula encontrada */
interface Hallada {
  nombre: string
  url: string
}

async function hallar(j: Juego | JuegoFuera, q: string): Promise<Hallada[]> {
  if (!('sistema' in j)) return (await buscarPortadas(q)).map((p) => ({ nombre: p.titulo, url: p.url }))
  const { repo, candidatos } = await buscarCaratulas(j.sistema, q)
  return candidatos.map((c) => ({ nombre: nombreVisible(c.nombre), url: urlCaratula(repo, c.nombre) }))
}

interface Props {
  juego: Juego | JuegoFuera | null
  alCerrar: () => void
  alCambiar: () => void
}

export function HojaCaratula({ juego, alCerrar, alCambiar }: Props) {
  const { avisar } = useInterfaz()
  const [consulta, setConsulta] = useState('')
  const [candidatos, setCandidatos] = useState<Hallada[] | null>(null)
  const [estado, setEstado] = useState<'buscando' | 'error' | 'listo'>('listo')
  const [guardando, setGuardando] = useState<string | null>(null)
  const [tieneCaratula, setTieneCaratula] = useState(false)
  const selector = useRef<HTMLInputElement>(null)

  // Una búsqueda lenta no pisa a la siguiente (v0.220.0)
  const ultima = useRef(0)
  const buscar = async (j: Juego | JuegoFuera, q: string) => {
    const esta = ++ultima.current
    setEstado('buscando')
    try {
      const halladas = await hallar(j, q)
      if (esta !== ultima.current) return
      setCandidatos(halladas)
      setEstado('listo')
    } catch {
      if (esta === ultima.current) setEstado('error')
    }
  }

  useEffect(() => {
    if (!juego) return
    setConsulta(juego.nombre)
    setCandidatos(null)
    void buscar(juego, juego.nombre)
    void leerCaratula(juego.id).then((c) => setTieneCaratula(!!c))
  }, [juego])

  if (!juego) return null
  const deFuera = !('sistema' in juego)

  /** Lo que elige el usuario manda: la búsqueda automática ya no toca este juego. */
  const marcarElegida = async () => {
    if (!deFuera) await modificarJuego(juego.id, (j) => (j.caratulaBuscada ? j : { ...j, caratulaBuscada: true }))
  }

  const poner = async (c: Omit<Caratula, 'fecha'>, anterior: Caratula | undefined) => {
    await guardarCaratula({ ...c, fecha: Date.now() })
    await marcarElegida()
    alCambiar()
    alCerrar()
    avisar('Carátula puesta', {
      fn: () => {
        void (anterior ? guardarCaratula(anterior) : borrarCaratula(c.id)).then(alCambiar)
      },
    })
  }

  const elegir = async (url: string) => {
    setGuardando(url)
    try {
      const anterior = await leerCaratula(juego.id)
      const datos = await descargarCaratula(url)
      await poner({ id: juego.id, datos, origen: deFuera ? 'wikipedia' : 'libretro', ...(deFuera ? {} : { de: url }) }, anterior)
      if (!deFuera) await olvidarCapturas(juego.id).catch(() => undefined)
      registrar('info', 'Carátula descargada')
    } catch (e) {
      registrar('aviso', 'No se pudo descargar la carátula', (e as Error).message)
      avisar('No se ha podido descargar la carátula. Comprueba la conexión.')
    } finally {
      setGuardando(null)
    }
  }

  const alElegirFoto = async (f: File | undefined) => {
    if (selector.current) selector.current.value = ''
    if (!f) return
    try {
      const anterior = await leerCaratula(juego.id)
      await poner({ id: juego.id, datos: await reducirImagen(f), origen: 'propia' }, anterior)
      registrar('info', 'Carátula propia puesta')
    } catch {
      avisar('No se ha podido abrir la imagen')
    }
  }

  const quitar = async () => {
    const anterior = await leerCaratula(juego.id)
    await borrarCaratula(juego.id)
    await marcarElegida()
    // Podía ser la de otro juego, y las capturas salieron de ella (v0.218.0)
    if (!deFuera && anterior?.de) await olvidarCapturas(juego.id).catch(() => undefined)
    alCambiar()
    alCerrar()
    if (anterior) avisar('Carátula quitada', { fn: () => void guardarCaratula(anterior).then(alCambiar) })
  }

  return (
    <Hoja abierta alCerrar={alCerrar} titulo="Carátula">
      <form
        className="mb-3 flex items-center gap-2 rounded-[10px] bg-zinc-200/70 px-3 dark:bg-zinc-800"
        onSubmit={(e) => {
          e.preventDefault()
          void buscar(juego, consulta)
        }}
      >
        <Search size={18} className="shrink-0 text-zinc-500" />
        <input
          className="min-w-0 flex-1 bg-transparent py-2 outline-none"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          enterKeyHint="search"
          aria-label="Buscar carátula"
          placeholder="Nombre del juego"
        />
      </form>

      {estado === 'buscando' && <p className="py-6 text-center texto-15 text-zinc-500">Buscando…</p>}
      {estado === 'error' && <p className="py-6 text-center texto-15 text-zinc-500">No se ha podido buscar. Comprueba la conexión.</p>}
      {estado === 'listo' && candidatos && candidatos.length === 0 && (
        <p className="py-6 text-center texto-15 text-zinc-500">No hay carátulas con ese nombre. Prueba con otras palabras{EN_ORDENADOR ? '' : ' o elige una foto'}.</p>
      )}
      {estado === 'listo' && candidatos && candidatos.length > 0 && (
        <div className="grid grid-cols-3 gap-3" data-testid="candidatos">
          {candidatos.map((c) => (
            <button key={c.url} className="text-left active:opacity-60 disabled:opacity-40" disabled={!!guardando} onClick={() => void elegir(c.url)}>
              <span className="block aspect-square overflow-hidden rounded-lg bg-zinc-200 dark:bg-zinc-800">
                <Candidata url={c.url} />
              </span>
              <span className="mt-1 line-clamp-2 texto-11 leading-tight text-zinc-600 dark:text-zinc-400">{guardando === c.url ? 'Guardando…' : c.nombre}</span>
            </button>
          ))}
        </div>
      )}
      <p className="pie-grupo">
        {deFuera
          ? 'Carátulas de la Wikipedia en inglés: busca el juego por su nombre en inglés. Solo se manda el nombre que buscas, y se guarda solo la que elijas.'
          : 'Carátulas del archivo público de libretro. La búsqueda se hace en el iPhone; las miniaturas se cargan de ese archivo y se guarda solo la que elijas.'}
      </p>

      <div className="lista mt-4">
        {/* En el ordenador saldría la ventana de Windows, que pide ratón: las fotos, desde el iPhone (v0.233.0) */}
        {!EN_ORDENADOR && (
          <button className="fila text-acento dark:text-acento-oscuro" onClick={() => selector.current?.click()}>
            Elegir una foto
          </button>
        )}
        {tieneCaratula && (
          <>
            {!EN_ORDENADOR && <div className="separador" />}
            <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitar()}>
              Quitar la carátula
            </button>
          </>
        )}
      </div>
      <input ref={selector} type="file" accept="image/*" className="hidden" data-testid="selector-foto" onChange={(e) => void alElegirFoto(e.target.files?.[0])} />
    </Hoja>
  )
}

/** Una candidata. En el archivo, muchas son enlaces a la de otra edición y no se ven tal cual (v0.220.0): entonces se baja la otra */
function Candidata({ url }: { url: string }) {
  const [otra, setOtra] = useState<string | null>(null)
  const probada = useRef(false)
  useEffect(() => () => void (otra && URL.revokeObjectURL(otra)), [otra])
  const alFallar = () => {
    if (probada.current) return
    probada.current = true
    void bajarImagen(url)
      .then((b) => b && setOtra(URL.createObjectURL(b)))
      .catch(() => undefined)
  }
  return <img src={otra ?? url} alt="" loading="lazy" className="h-full w-full object-contain" crossOrigin="anonymous" onError={alFallar} />
}
