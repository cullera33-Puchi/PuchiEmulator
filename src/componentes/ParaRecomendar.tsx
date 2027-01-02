/**
 * La biblioteca y Claude (v0.191.0, pedido por el usuario). «Nota y duración»: la lista de juegos sale en un texto, Claude la
 * devuelve con la nota de Metacritic y las horas de HowLongToBeat, y se pega aquí. «A qué jugar ahora»: la biblioteca, las
 * estadísticas y las notas en un texto, que se ve entero antes de mandarlo. Nunca llevan juegos ni partidas.
 */
import { EN_ORDENADOR } from '../lib/ordenador'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { listarCritica, listarDiario, listarFuera, listarJuegos, listarNotas, listarSesiones, ponerCritica, type DatosCritica, type JuegoFuera } from '../lib/almacen'
import { compartirFicheros } from '../lib/copias'
import { juntarCritica, leerRespuesta, textoParaRellenar, textoTactil, type JuegoDeLista } from '../lib/critica'
import { plural } from '../lib/formato'
import { textoParaRecomendar, type DatosBiblioteca } from '../lib/paraRecomendar'
import { copiarTexto, registrar } from '../lib/registro'
import { APP_VERSION } from '../lib/version'
import { Hoja, Interruptor, useInterfaz } from './Interfaz'

const hoy = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Copiar un texto para el chat o mandarlo como fichero, y qué se ha hecho (null si se ha cancelado o hay que tocar otra vez) */
function useSacarTexto() {
  const { avisar } = useInterfaz()
  return {
    copiar: async (texto: string): Promise<string | null> => {
      const bien = await copiarTexto(texto)
      avisar(bien ? 'Copiado. Pégalo en el chat' : 'No se ha podido copiar')
      return bien ? 'copiado' : null
    },
    enviar: async (texto: string, nombre: string): Promise<string | null> => {
      const r = await compartirFicheros([new File([texto], `${nombre}-${hoy()}.txt`, { type: 'text/plain' })], { sinPermiso: true })
      if (r === 'cancelado') return null
      if (r === 'sin-permiso') {
        avisar('Tócalo otra vez')
        return null
      }
      if (r === 'descargado') avisar('Fichero descargado')
      return r
    },
  }
}

function NotaYDuracion({ juegos, critica, alCambiar }: { juegos: JuegoDeLista[]; critica: DatosCritica[]; alCambiar: () => Promise<void> }) {
  const { avisar } = useInterfaz()
  const sacar = useSacarTexto()
  const [soloFaltan, setSoloFaltan] = useState(true)
  const [pegado, setPegado] = useState('')
  const tengo = useMemo(() => new Map(critica.map((c) => [c.id, c])), [critica])
  // El que solo tiene los controles no se ha buscado
  const faltan = juegos.filter((j) => !tengo.has(j.id) || tengo.get(j.id)!.soloTactil)
  const conDatos = juegos.length - faltan.length
  // Con todos buscados, la lista vuelve a llevarlos todos
  const soloLosQueFaltan = soloFaltan && conDatos > 0 && faltan.length > 0
  const lista = soloLosQueFaltan ? faltan : juegos
  const texto = () => textoParaRellenar(lista, juegos)
  // Los controles (v0.212.0): solo los de la app. Con todos valorados, la lista vuelve a llevarlos todos
  const deApp = juegos.filter((j) => j.sistema)
  const sinValorar = deApp.filter((j) => tengo.get(j.id)?.tactil === undefined)
  const paraValorar = sinValorar.length ? sinValorar : deApp
  const soloAlgunos = sinValorar.length > 0 && sinValorar.length < deApp.length
  const mandarTactil = (como: (texto: string) => Promise<string | null>) => void como(textoTactil(paraValorar, juegos)).then((r) => r && registrar('info', 'Lista de controles táctiles para el chat', { como: r, juegos: paraValorar.length }))

  const guardar = async () => {
    const r = leerRespuesta(pegado, juegos, Date.now())
    registrar(r.datos.length ? 'info' : 'aviso', 'Notas y horas pegadas', { juegos: r.datos.length, conDatos: r.conDatos, sinJuego: r.sinJuego, malas: r.malas })
    if (!r.datos.length) return avisar('No se reconoce ningún juego. Pega la respuesta entera, con sus códigos')
    const antes = r.datos.flatMap((d) => tengo.get(d.id) ?? [])
    try {
      await ponerCritica(r.datos.map((d) => juntarCritica(tengo.get(d.id), d)))
    } catch (e) {
      registrar('error', 'No se han podido guardar las notas y las horas', (e as Error)?.message)
      return avisar('No se han podido guardar')
    }
    setPegado('')
    await alCambiar()
    const otras = r.sinJuego ? `. ${plural(r.sinJuego, 'línea no es de ningún juego', 'líneas no son de ningún juego')}` : r.malas ? `. ${plural(r.malas, 'línea a medias', 'líneas a medias')}` : ''
    avisar(`${plural(r.conDatos, 'juego con datos', 'juegos con datos')}${otras}`, {
      texto: 'Deshacer',
      fn: () => void ponerCritica(antes, r.datos.map((d) => d.id)).then(alCambiar),
    })
  }

  return (
    <>
      <p className="cabecera-grupo">Nota, duración e impacto histórico</p>
      <div className="lista">
        <div className="fila justify-between">
          <span>Juegos buscados</span>
          <span className="text-zinc-500" data-testid="juegos-buscados">
            {conDatos} de {juegos.length}
          </span>
        </div>
        {conDatos > 0 && faltan.length > 0 && (
          <>
            <div className="separador" />
            <div className="fila justify-between">
              <span>Solo los que faltan</span>
              <Interruptor etiqueta="Solo los que faltan" activo={soloFaltan} alCambiar={setSoloFaltan} />
            </div>
          </>
        )}
        <div className="separador" />
        <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!juegos.length} onClick={() => void sacar.copiar(texto()).then((como) => como && registrar('info', 'Lista de juegos para el chat', { como, juegos: lista.length }))}>
          {soloLosQueFaltan ? `Copiar solo ${faltan.length === 1 ? 'el que falta' : `los ${faltan.length} que faltan`}` : 'Copiar la lista para el chat'}
        </button>
        {/* En el ordenador se copia: un fichero en Descargas pide ratón (v0.233.0) */}
        {!EN_ORDENADOR && (
          <>
            <div className="separador" />
            <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!juegos.length} onClick={() => void sacar.enviar(texto(), 'Juegos').then((como) => como && registrar('info', 'Lista de juegos para el chat', { como, juegos: lista.length }))}>
              {soloLosQueFaltan ? 'Enviarlos como fichero' : 'Enviar la lista como fichero'}
            </button>
          </>
        )}
      </div>
      {conDatos > 0 && <p className="pie-grupo">{faltan.length ? 'Lleva solo los juegos que aún no has pasado, como los que añadas después. Para pedirlos todos otra vez, apaga «Solo los que faltan».' : 'No falta ninguno. Cuando añadas juegos, la lista llevará solo los nuevos; ahora los lleva todos.'}</p>}
      {deApp.length > 0 && (
        <>
          <p className="cabecera-grupo mt-6">Fáciles sin mando</p>
          <div className="lista">
            <div className="fila justify-between">
              <span>Juegos valorados</span>
              <span className="text-zinc-500" data-testid="juegos-valorados">
                {deApp.length - sinValorar.length} de {deApp.length}
              </span>
            </div>
            <div className="separador" />
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => mandarTactil(sacar.copiar)}>
              {soloAlgunos ? `Copiar ${sinValorar.length === 1 ? 'el que falta' : `los ${sinValorar.length} que faltan`} por valorar` : 'Copiar la lista de controles'}
            </button>
            {/* En el ordenador se copia: un fichero en Descargas pide ratón (v0.233.0) */}
            {!EN_ORDENADOR && (
              <>
                <div className="separador" />
                <button className="fila text-acento dark:text-acento-oscuro" onClick={() => mandarTactil((t) => sacar.enviar(t, 'Controles'))}>
                  Enviar la lista de controles como fichero
                </button>
              </>
            )}
          </div>
          <p className="pie-grupo">Claude dice de 1 a 5 lo fácil que es cada juego solo con la pantalla, y en las bibliotecas podrás ver los que van bien sin mando. Los de fuera de la app no van.</p>
        </>
      )}
      <p className="cabecera-grupo mt-6">Lo que devuelve Claude</p>
      <div className="lista">
        <textarea
          aria-label="Respuesta del chat"
          className="block w-full resize-none bg-transparent px-4 py-3 font-mono texto-13 outline-none"
          rows={4}
          placeholder="Pega aquí lo que te devuelva Claude"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={pegado}
          onChange={(e) => setPegado(e.target.value)}
        />
        <div className="separador" />
        <button className="fila text-acento disabled:text-zinc-400 dark:text-acento-oscuro" disabled={!pegado.trim()} onClick={() => void guardar()}>
          Guardar los datos
        </button>
      </div>
      <p className="pie-grupo">Copia una de las dos listas, pégala en el chat y trae aquí la respuesta. Si viene por partes, pégalas una a una. Después, en cada biblioteca puedes ordenar y filtrar por la nota de Metacritic, por las horas de HowLongToBeat y por el impacto histórico, que es la valoración de Claude de 1 a 5.</p>
    </>
  )
}

export function ParaRecomendar() {
  const sacar = useSacarTexto()
  const [datos, setDatos] = useState<(DatosBiblioteca & { critica: DatosCritica[]; fuera: JuegoFuera[] }) | null>(null)
  const [conApuntes, setConApuntes] = useState(true)
  const [ver, setVer] = useState(false)

  const cargar = useCallback(async () => {
    try {
      const [juegos, sesiones, diario, notas, critica, fuera] = await Promise.all([listarJuegos(), listarSesiones(), listarDiario(), listarNotas(), listarCritica(), listarFuera()])
      setDatos({ juegos, sesiones, diario, notas, critica, fuera })
    } catch (e) {
      registrar('error', 'No se puede leer la biblioteca para el chat', (e as Error)?.message)
    }
  }, [])
  useEffect(() => void cargar(), [cargar])

  const texto = useMemo(() => (datos ? textoParaRecomendar(conApuntes ? datos : { ...datos, notas: [] }, Date.now(), APP_VERSION) : ''), [datos, conApuntes])
  const listo = !!datos && (datos.juegos.length > 0 || datos.sesiones.length > 0 || datos.diario.length > 0 || datos.fuera.length > 0)

  // Los de la app y los de fuera (v0.192.0)
  const todos = useMemo(() => (datos ? [...datos.juegos, ...datos.fuera] : []), [datos])

  // Sin nombres en el registro, solo cuántos
  const anotar = (como: string | null) => como && registrar('info', 'Biblioteca para el chat', { como, juegos: datos?.juegos.length, partidas: datos?.sesiones.length, diario: datos?.diario.length, fuera: datos?.fuera.length, kb: Math.round(texto.length / 1024) })

  return (
    <>
      {datos && <NotaYDuracion juegos={todos} critica={datos.critica} alCambiar={cargar} />}
      <p className="cabecera-grupo mt-6">A qué jugar ahora</p>
      <div className="lista">
        <div className="fila justify-between">
          <span>Incluir mis apuntes de cada juego</span>
          <Interruptor etiqueta="Incluir mis apuntes de cada juego" activo={conApuntes} alCambiar={setConApuntes} />
        </div>
        <div className="separador" />
        <button className="fila disabled:opacity-40" disabled={!listo} onClick={() => setVer(true)}>
          <span className="flex-1">Ver lo que lleva</span>
          {datos && <span className="text-zinc-500">{plural(todos.length, 'juego', 'juegos')}</span>}
          <ChevronRight size={18} className="text-zinc-400" />
        </button>
        <div className="separador" />
        <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!listo} onClick={() => void sacar.copiar(texto).then(anotar)}>
          Copiar para el chat
        </button>
        {/* En el ordenador se copia: un fichero en Descargas pide ratón (v0.233.0) */}
        {!EN_ORDENADOR && (
          <>
            <div className="separador" />
            <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!listo} onClick={() => void sacar.enviar(texto, 'Biblioteca').then(anotar)}>
              Enviar o guardar como fichero
            </button>
          </>
        )}
      </div>
      <p className="pie-grupo">
        {datos && !listo
          ? 'Todavía no hay juegos ni partidas.'
          : 'Un texto con todos tus juegos, también los que están en iCloud y los que juegas fuera de la app, el tiempo que has jugado a cada uno, los terminados y abandonados con tu nota, la de Metacritic y las horas si las has puesto, y lo que ya no tienes. Pégalo en el chat y pídele a Claude a qué jugar. No lleva juegos ni partidas.'}
      </p>

      <Hoja abierta={ver} alCerrar={() => setVer(false)} titulo="Lo que lleva">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words px-1 font-sans texto-13" data-testid="texto-recomendar">
          {texto}
        </pre>
      </Hoja>
    </>
  )
}
