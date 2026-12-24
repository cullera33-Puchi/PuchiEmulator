/**
 * La biblioteca entera en iCloud Drive (v0.137.0, petición del usuario): en iCloud está todo, los juegos y una copia de las
 * partidas, y en el iPhone, además, los juegos que él elija para jugar sin conexión. Con 40 GB no cabe pasarla de una vez: se
 * elige por consolas enteras o juego a juego, se guarda por partes y se puede parar y hacer sitio en cualquier momento.
 */
import { Check, ChevronDown, ChevronRight, Minus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cambiarAjustes, useAjustes } from '../lib/ajustes'
import { listarJuegos, type Juego } from '../lib/almacen'
import { pesoDescarga } from '../lib/biblioteca'
import { copiaDeTodas, guardarCopia, type CopiaPreparada } from '../lib/copias'
import { cuando, plural, tamano } from '../lib/formato'
import { anotarGuardado, enviosDe, ficheroDeEnvio, guardarEnArchivos, MAXIMO_HOJA, sitioDe, type Envio } from '../lib/nube'
import { registrar } from '../lib/registro'
import { CONSOLAS, CONSOLAS_APP, consolaDe, type Consola } from '../lib/sistemas'
import { APP_VERSION } from '../lib/version'
import { useAnadirJuegos } from './AnadirJuegos'
import { Hoja, Interruptor, useInterfaz } from './Interfaz'
import { avisarJuegosCambiados, copiaGuardada, ficheroEnArchivos, HojaPasar, nombreDeSitio, porciento, useComprobar, useQuitarComprobados } from './JuegosEnNube'
import { LeyendaNube } from './NubeJuego'

/** Lo que ocupa en el iPhone, con su pack de texturas */
const pesoDe = (j: Juego) => (j.enNube ? j.tam : pesoDescarga(j))
/** Lo que ocupa su copia: el pack no va en ella */
const pesoCopia = (j: Juego) => j.tam
const suma = (juegos: Juego[], peso = pesoDe) => juegos.reduce((s, j) => s + peso(j), 0)
const enMinuscula = (t: string) => t.charAt(0).toLowerCase() + t.slice(1)

function Marca({ estado }: { estado: boolean | 'mixed' }) {
  return (
    <span className={`grid size-6 shrink-0 place-items-center rounded-full ${estado ? 'bg-acento text-white dark:bg-acento-oscuro' : 'border-[1.5px] border-zinc-400 dark:border-zinc-600'}`} aria-hidden>
      {estado === 'mixed' ? <Minus size={15} strokeWidth={3} /> : estado ? <Check size={15} strokeWidth={3} /> : null}
    </span>
  )
}

/**
 * Los juegos por consolas, para marcarlos: la consola entera con su marca, o uno a uno al abrirla. Los `fijos` se quedan
 * marcados, con el motivo
 */
function SelectorJuegos({ juegos, marcados, alCambiar, fijos, detalle, peso = pesoDe }: { juegos: Juego[]; marcados: Set<string>; alCambiar: (s: Set<string>) => void; fijos?: Set<string>; detalle: (j: Juego) => string; peso?: (j: Juego) => number }) {
  const [abiertas, setAbiertas] = useState<Set<Consola>>(new Set())
  const grupos = useMemo(
    () =>
      CONSOLAS.map((c) => ({ c, lista: juegos.filter((j) => consolaDe(j.sistema) === c).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })) })).filter((g) => g.lista.length),
    [juegos],
  )
  const esta = (j: Juego) => !!fijos?.has(j.id) || marcados.has(j.id)
  const poner = (lista: Juego[], si: boolean) => {
    const s = new Set(marcados)
    for (const j of lista) if (si) s.add(j.id)
      else s.delete(j.id)
    alCambiar(s)
  }
  const libres = juegos.filter((j) => !fijos?.has(j.id))
  const todos = libres.length > 0 && libres.every(esta)
  return (
    <>
      <div className="mb-2 flex justify-end">
        <button className="boton-texto" disabled={!libres.length} onClick={() => poner(libres, !todos)}>
          {todos ? 'Quitar todas las marcas' : 'Marcar todos'}
        </button>
      </div>
      <div className="lista" data-testid="selector-juegos">
        {!grupos.length && <p className="fila text-zinc-500">Ningún juego</p>}
        {grupos.map(({ c, lista }, i) => {
          const puestos = lista.filter(esta)
          const cambiables = lista.filter((j) => !fijos?.has(j.id))
          const estado = puestos.length === lista.length ? true : puestos.length ? 'mixed' : false
          const abierta = abiertas.has(c)
          const nombre = CONSOLAS_APP[c].nombre
          return (
            <div key={c}>
              {i > 0 && <div className="separador" />}
              <div className="flex items-stretch">
                <button className="grid w-13 shrink-0 place-items-center disabled:opacity-40" role="checkbox" aria-checked={estado} aria-label={nombre} disabled={!cambiables.length} onClick={() => poner(cambiables, !cambiables.every(esta))}>
                  <Marca estado={estado} />
                </button>
                <button
                  className="fila min-w-0 flex-1 gap-2 pl-0"
                  aria-expanded={abierta}
                  aria-label={`Juegos de ${nombre}`}
                  onClick={() => {
                    const s = new Set(abiertas)
                    if (!s.delete(c)) s.add(c)
                    setAbiertas(s)
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{nombre}</span>
                    <span className="block texto-13 text-zinc-500">{puestos.length && puestos.length < lista.length ? `${puestos.length} de ${plural(lista.length, 'juego', 'juegos')}` : plural(lista.length, 'juego', 'juegos')}</span>
                  </span>
                  <span className="shrink-0 text-zinc-500">{tamano(suma(lista, peso))}</span>
                  <ChevronDown size={18} className={`shrink-0 text-zinc-400 transition-transform ${abierta ? 'rotate-180' : ''}`} />
                </button>
              </div>
              {abierta &&
                lista.map((j) => (
                  <div key={j.id} className="bg-black/[0.025] dark:bg-white/[0.04]">
                    <div className="separador" />
                    <button className="fila gap-3 pl-8 disabled:opacity-60" role="checkbox" aria-checked={esta(j)} aria-label={j.nombre} disabled={!!fijos?.has(j.id)} onClick={() => poner([j], !esta(j))}>
                      <Marca estado={esta(j)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate texto-15">{j.nombre}</span>
                        <span className="block texto-13 text-zinc-500">{detalle(j)}</span>
                      </span>
                      <span className="shrink-0 texto-15 text-zinc-500">{tamano(peso(j))}</span>
                    </button>
                  </div>
                ))}
            </div>
          )
        })}
      </div>
    </>
  )
}

/** El resumen y el botón de abajo de una hoja, siempre a la vista */
function Pie({ children }: { children: ReactNode }) {
  return (
    <div data-pie className="pie-hoja -mx-4 mt-4 border-t border-zinc-300/70 bg-[#F2F2F7] px-4 pt-3 dark:border-zinc-700 dark:bg-zinc-950">
      {children}
    </div>
  )
}

/** Elegir qué se guarda en iCloud y mandarlo a Archivos por partes: un toque por cada .zip de cartuchos y por cada disco */
function HojaGuardar({ abierta, juegos, alCerrar, alCambiar, comprobar }: { abierta: boolean; juegos: Juego[]; alCerrar: () => void; alCambiar: () => Promise<void>; comprobar: ReturnType<typeof useComprobar> }) {
  const { avisar } = useInterfaz()
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [envios, setEnvios] = useState<Envio[] | null>(null)
  const [puesto, setPuesto] = useState(0)
  /** El fichero de cada envío: preparándose, listo o fallido. Con su envío, para no mandar nunca el del anterior */
  const [preparado, setPreparado] = useState<{ de: Envio; que: number | File | 'mal' } | null>(null)
  /** Los que ya se han mandado a Archivos */
  const [enviados, setEnviados] = useState<string[]>([])
  const [mandando, setMandando] = useState(false)
  const quitarComprobados = useQuitarComprobados()

  const empezar = () => {
    setMarcados(new Set())
    setEnvios(null)
    setPuesto(0)
    setEnviados([])
  }
  useEffect(() => {
    if (abierta) empezar()
  }, [abierta])

  const pendientes = juegos.filter((j) => !j.enNube && !j.copiaNube)
  const elegidos = pendientes.filter((j) => marcados.has(j.id))
  const envio = envios?.[puesto]
  const fichero = envio && preparado?.de === envio ? preparado.que : 0

  // Se prepara antes del toque: el iPhone solo deja guardar justo después de uno
  useEffect(() => {
    if (!abierta || !envio) return
    let vale = true
    const poner = (que: number | File | 'mal') => vale && setPreparado({ de: envio, que })
    ficheroDeEnvio(envio, poner).then(
      (f) => poner(f ?? 'mal'),
      (e: Error) => {
        registrar('error', 'No se pudo preparar un envío a iCloud', e?.message ?? String(e))
        poner('mal')
      },
    )
    return () => {
      vale = false
    }
  }, [abierta, envio])

  const mandar = async () => {
    if (!envio || !(fichero instanceof File) || mandando) return
    setMandando(true)
    try {
      const r = await guardarEnArchivos(fichero)
      if (r === 'sin-permiso') return avisar('Toca el botón en la pantalla: con el mando, el iPhone no deja guardar en Archivos')
      if (r === 'cancelado') return
      for (const j of envio.juegos) await anotarGuardado(j.id)
      setEnviados((x) => [...x, ...envio.juegos.map((j) => j.id)])
      await alCambiar()
      setPuesto((n) => n + 1)
    } catch (e) {
      registrar('error', 'No se pudo guardar en Archivos', (e as Error)?.message ?? String(e))
      avisar('No se ha podido guardar en Archivos')
    } finally {
      setMandando(false)
    }
  }

  const nombreDe = (e: Envio) => (e.zip ? `${CONSOLAS_APP[e.zip].nombre}${e.parte ? `, parte ${e.parte[0]} de ${e.parte[1]}` : ''}` : e.juegos[0].nombre)
  const conPack = envio?.juegos.filter((j) => j.texturas).length ?? 0
  const quedan = envios?.slice(puesto) ?? []
  const grande = !!envio && suma(envio.juegos, pesoCopia) > MAXIMO_HOJA
  const mandados = juegos.filter((j) => enviados.includes(j.id))
  const comprobados = mandados.filter((j) => j.copiaNube && !j.enNube)
  const faltan = mandados.filter((j) => !j.copiaNube && !j.enNube)

  return (
    <Hoja abierta={abierta} alCerrar={() => !mandando && comprobar.comprobando === null && alCerrar()} titulo="Guardar en iCloud">
      {!envios && (
        <>
          <p className="pie-grupo mb-1">Marca una consola entera, o ábrela y elige los juegos. Si no te cabe todo, hazlo por partes: guarda unos, compruébalos, déjalos solo en iCloud y sigue con el resto.</p>
          <SelectorJuegos juegos={pendientes} marcados={marcados} alCambiar={setMarcados} peso={pesoCopia} detalle={(j) => `${nombreDeSitio(j)}${j.texturas ? '. Su pack de texturas no va en la copia' : ''}`} />
          <Pie>
            <p className="mb-2 text-center texto-15 text-zinc-500" role="status">
              {elegidos.length ? `${plural(elegidos.length, 'juego', 'juegos')}, ${tamano(suma(elegidos, pesoCopia))}` : 'Ningún juego marcado'}
            </p>
            <button className="boton-lleno w-full py-3 disabled:opacity-40" disabled={!elegidos.length} onClick={() => setEnvios(enviosDe(elegidos))}>
              Continuar
            </button>
          </Pie>
        </>
      )}

      {envio && (
        <div data-testid="envio-nube">
          <div className="lista p-4">
            <p className="texto-13 font-medium text-zinc-500">
              {puesto + 1} de {envios!.length}
            </p>
            <p className="mt-1 texto-20 font-semibold">{nombreDe(envio)}</p>
            <p className="texto-15 text-zinc-500">{envio.zip ? `Un .zip con ${plural(envio.juegos.length, 'juego', 'juegos')}, ${tamano(suma(envio.juegos, pesoCopia))}` : `${CONSOLAS_APP[consolaDe(envio.juegos[0].sistema)].nombre}, ${tamano(suma(envio.juegos, pesoCopia))}`}</p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700" aria-hidden>
              <div className="h-full rounded-full bg-acento dark:bg-acento-oscuro" style={{ width: `${(100 * (puesto + (typeof fichero === 'number' ? fichero * 0.5 : 0.5))) / envios!.length}%` }} />
            </div>
          </div>
          <p className="pie-grupo">
            {fichero === 'mal'
              ? 'No se ha podido preparar. Sáltalo y prueba después desde las opciones del juego.'
              : grande
                ? 'Es grande: el iPhone lo descarga, y suele quedar en Descargas, dentro de iCloud Drive. Espera a que termine antes de pasar al siguiente. Mientras no esté subido, ocupa dos veces.'
                : 'En la hoja que sale, elige «Guardar en Archivos» y, en iCloud Drive, la carpeta PuchiEmulator.'}
            {conPack ? ' El pack de texturas no va en la copia.' : ''}
          </p>
          {/* Sin `disabled`: mientras se prepara, el mando se iba a «Saltar este» y ahí seguía al acabar */}
          <button className="boton-lleno mt-2 w-full py-3 aria-disabled:opacity-40" aria-disabled={!(fichero instanceof File) || mandando} onClick={() => void mandar()} data-foco-inicial>
            {typeof fichero === 'number' ? `Preparando, ${porciento(fichero)}` : 'Guardar en Archivos'}
          </button>
          <div className="mt-2 flex justify-between">
            <button className="boton-texto px-2 py-2" disabled={mandando} onClick={() => setPuesto((n) => n + 1)}>
              Saltar este
            </button>
            <button className="boton-texto px-2 py-2" disabled={mandando} onClick={() => setPuesto(envios!.length)}>
              Parar aquí
            </button>
          </div>
          {quedan.length > 1 && (
            <p className="pie-grupo">
              Después: {quedan
                .slice(1, 4)
                .map((e) => (e.zip ? nombreDe(e) : `«${nombreDe(e)}»`))
                .join(', ')}
              {quedan.length > 4 ? ` y ${quedan.length - 4} más` : ''}. Quedan {tamano(suma(quedan.flatMap((e) => e.juegos), pesoCopia))}.
            </p>
          )}
        </div>
      )}

      {envios && !envio && (
        <div data-testid="envio-fin">
          <p className="mt-2 text-center texto-20 font-semibold">
            {!mandados.length ? 'No se ha enviado ninguno' : faltan.length ? `${plural(mandados.length, 'juego enviado', 'juegos enviados')} a Archivos` : plural(mandados.length, 'juego guardado y comprobado', 'juegos guardados y comprobados')}
          </p>
          <p className="pie-grupo text-center">
            {!mandados.length
              ? 'Los juegos siguen en el iPhone, como estaban.'
              : faltan.length
                ? `Cuando ${faltan.length === 1 ? 'lo veas' : 'los veas'} en Archivos, comprueba ${faltan.length === 1 ? 'su copia' : 'sus copias: puedes elegir todos los ficheros a la vez'}. Hasta entonces, la app no deja quitar ${faltan.length === 1 ? 'el juego' : 'esos juegos'} del iPhone.`
                : comprobados.length
                  ? 'Están en el iPhone y en iCloud. Puedes dejarlos en los dos sitios o hacer sitio aquí.'
                  : 'Ya están solo en iCloud, con su partida y sus estados aquí.'}
          </p>
          {!!faltan.length && (
            <button className="boton-lleno mt-2 w-full py-3 disabled:opacity-40" disabled={comprobar.comprobando !== null} onClick={comprobar.elegir}>
              {comprobar.comprobando !== null ? `Leyendo las copias, ${porciento(comprobar.comprobando)}` : faltan.length === 1 ? 'Comprobar la copia' : 'Comprobar las copias'}
            </button>
          )}
          {!!comprobados.length && (
            <button className={faltan.length ? 'boton-texto mt-2 w-full py-2' : 'boton-lleno mt-2 w-full py-3'} disabled={comprobar.comprobando !== null} onClick={() => void quitarComprobados(comprobados).then(alCambiar)}>
              Dejar solo en iCloud {plural(comprobados.length, 'juego', 'juegos')}, {tamano(suma(comprobados))}
            </button>
          )}
          <button className="boton-texto mt-2 w-full py-2" onClick={() => (mandados.length && !faltan.length && pendientes.length ? empezar() : alCerrar())}>
            {mandados.length && !faltan.length && pendientes.length ? 'Guardar más juegos' : faltan.length ? 'Más tarde' : 'Cerrar'}
          </button>
        </div>
      )}
    </Hoja>
  )
}

/** Elegir los juegos que se quedan en el iPhone: el resto pasa a estar solo en iCloud, si su copia está comprobada */
function HojaElegir({ abierta, juegos, alCerrar, alCambiar }: { abierta: boolean; juegos: Juego[]; alCerrar: () => void; alCambiar: () => Promise<void> }) {
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const quitarComprobados = useQuitarComprobados()
  const anadir = useAnadirJuegos(alCambiar)
  const abiertaCon = useRef(false)

  // Al abrirla, los que hay en el iPhone; después manda lo que se marque
  useEffect(() => {
    if (abierta && !abiertaCon.current && juegos.length) setMarcados(new Set(juegos.filter((j) => !j.enNube).map((j) => j.id)))
    abiertaCon.current = abierta && !!juegos.length
  }, [abierta, juegos])

  const fijos = useMemo(() => new Set(juegos.filter((j) => !j.enNube && !j.copiaNube).map((j) => j.id)), [juegos])
  const queda = (j: Juego) => fijos.has(j.id) || marcados.has(j.id)
  const quitar = juegos.filter((j) => !j.enNube && !queda(j))
  const traer = juegos.filter((j) => j.enNube && queda(j))
  const quedan = juegos.filter(queda)
  // Varios juegos pueden venir en el mismo .zip
  const ficheros = [...new Set(traer.map(ficheroEnArchivos))]

  return (
    <Hoja abierta={abierta} alCerrar={alCerrar} titulo="Juegos en el iPhone">
      <p className="pie-grupo mb-1">Los marcados están en el iPhone y se juegan sin conexión. Los demás se quedan solo en iCloud, con su partida y sus estados aquí.</p>
      <SelectorJuegos juegos={juegos} marcados={marcados} alCambiar={setMarcados} fijos={fijos} detalle={(j) => (fijos.has(j.id) ? `${nombreDeSitio(j)}: se queda` : nombreDeSitio(j))} />
      {!!fijos.size && <p className="pie-grupo">{plural(fijos.size, 'juego no se puede quitar', 'juegos no se pueden quitar')} porque aún no tienen una copia comprobada en iCloud.</p>}
      <Pie>
        <p className="mb-2 text-center texto-15 text-zinc-500" role="status">
          En el iPhone, {plural(quedan.length, 'juego', 'juegos')}: {tamano(suma(quedan))}
          {quitar.length ? `. Se liberan ${tamano(suma(quitar))}` : ''}
        </p>
        {quitar.length ? (
          <button className="boton-lleno w-full py-3" onClick={() => void quitarComprobados(quitar).then(alCambiar)}>
            Dejar solo en iCloud {plural(quitar.length, 'juego', 'juegos')}
          </button>
        ) : traer.length ? (
          <>
            <button className="boton-lleno w-full py-3" onClick={() => anadir.abrirEstos(traer.map((j) => j.id))}>
              {ficheros.length === 1 ? 'Elegir su fichero en Archivos' : `Elegir los ${ficheros.length} ficheros en Archivos`}
            </button>
            <p className="mt-2 text-center texto-13 break-words text-zinc-500">
              {traer.length === 1 ? 'Vuelve un juego' : `Vuelven ${traer.length} juegos`}. {ficheros.length === 1 ? 'Está en' : 'Están en'} {ficheros
                .slice(0, 4)
                .map((f) => `«${f}»`)
                .join(', ')}
              {ficheros.length > 4 ? ` y ${ficheros.length - 4} más` : ''}.
            </p>
          </>
        ) : (
          <button className="boton-lleno w-full py-3" onClick={alCerrar}>
            Listo
          </button>
        )}
      </Pie>
      {anadir.elementos}
    </Hoja>
  )
}

/** Ajustes, Almacenamiento: qué hay en iCloud, guardar lo que falte, elegir lo que se queda en el iPhone y las partidas */
export function HojaNube({ abierta, alCerrar, alCambiar }: { abierta: boolean; alCerrar: () => void; alCambiar: () => Promise<void> }) {
  const { avisar } = useInterfaz()
  const ajustes = useAjustes()
  const [juegos, setJuegos] = useState<Juego[]>([])
  const [encima, setEncima] = useState<'guardar' | 'elegir' | null>(null)
  const [pasar, setPasar] = useState<Juego | null>(null)
  const [verTodos, setVerTodos] = useState(false)
  const [copia, setCopia] = useState<string | CopiaPreparada | null>(null)
  const parte = useRef(1)
  /** Cambia al cerrar la hoja: una copia a medias se deja, que después puede haber un juego abierto */
  const vuelta = useRef(0)
  const leer = async () => setJuegos((await listarJuegos()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })))
  const releer = async () => {
    await leer()
    avisarJuegosCambiados()
    await alCambiar()
  }
  const anadir = useAnadirJuegos(releer)
  const comprobar = useComprobar(releer)

  useEffect(() => {
    vuelta.current++
    if (!abierta) return
    setCopia(null)
    parte.current = 1
    setVerTodos(false)
    void leer()
  }, [abierta])

  const en = (s: ReturnType<typeof sitioDe>) => juegos.filter((j) => sitioDe(j) === s)
  const aSalvo = [...en('nube'), ...en('los-dos')]
  const sinComprobar = en('sin-comprobar')
  const sinGuardar = en('iphone')
  const enElIphone = juegos.filter((j) => !j.enNube)
  const ocupado = comprobar.comprobando !== null

  /** Prepara una parte de la copia; null si no hay nada que copiar o si la hoja se ha cerrado */
  const prepararParte = async (): Promise<CopiaPreparada | null> => {
    const esta = vuelta.current
    const que = parte.current > 1 ? `la parte ${parte.current}` : 'la copia'
    setCopia(`Preparando ${que}…`)
    const c = await copiaDeTodas(APP_VERSION, {
      siempre: true,
      parte: parte.current,
      sigue: () => vuelta.current === esta,
      alAvanzar: (hechos, total) => vuelta.current === esta && total && setCopia(`Preparando ${que}: ${hechos} de ${plural(total, 'estado', 'estados')}`),
    })
    if (vuelta.current !== esta) return null
    setCopia(c)
    return c
  }
  const guardarPartidas = async () => {
    const esta = vuelta.current
    try {
      const c = copia && typeof copia === 'object' ? copia : await prepararParte()
      if (vuelta.current !== esta) return
      if (!c) return avisar('Aún no hay partidas que copiar')
      const r = await guardarCopia(c)
      if (r === 'sin-permiso' || r === 'cancelado' || vuelta.current !== esta) return
      setCopia(null)
      if (!c.sinCopiar) {
        parte.current = 1
        return avisar(copiaGuardada(c))
      }
      // Los estados que no cabían van en otro fichero, con otro toque
      avisar(`${copiaGuardada(c)}. ${plural(c.sinCopiar, 'estado no cabía y va', 'estados no cabían y van')} en otro fichero`)
      parte.current++
      await prepararParte()
    } catch (e) {
      if (vuelta.current !== esta) return
      setCopia(null)
      registrar('error', 'No se pudo guardar la copia de las partidas', (e as Error)?.message ?? String(e))
      avisar('No se ha podido crear la copia')
    }
  }

  const fila = (texto: string, valor: string, accion: () => void, desactivado = false) => (
    <button className="fila justify-between gap-3 disabled:opacity-40" disabled={ocupado || desactivado} onClick={accion}>
      <span className="text-acento dark:text-acento-oscuro">{texto}</span>
      <span className="flex shrink-0 items-center gap-1 text-zinc-500">
        {valor}
        <ChevronRight size={18} className="text-zinc-400" />
      </span>
    </button>
  )

  return (
    <>
      <Hoja abierta={abierta} alCerrar={() => !ocupado && alCerrar()} titulo="Juegos en iCloud">
        <div className="lista p-4" data-testid="resumen-nube">
          <p className="font-semibold">
            {aSalvo.length} de {plural(juegos.length, 'juego', 'juegos')} en iCloud
          </p>
          <div className="my-2.5 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700" aria-hidden>
            <div className="h-full rounded-full bg-[#34C759]" style={{ width: `${juegos.length ? (100 * aSalvo.length) / juegos.length : 0}%` }} />
          </div>
          <p className="texto-13 text-zinc-500">
            En el iPhone, {plural(enElIphone.length, 'juego', 'juegos')}: {tamano(suma(enElIphone))}. Solo en iCloud, {en('nube').length}.
          </p>
        </div>
        <p className="pie-grupo">
          <LeyendaNube />
        </p>

        <p className="cabecera-grupo mt-5">Guardar en iCloud</p>
        <div className="lista">
          {fila('Guardar juegos', sinGuardar.length ? `Faltan ${sinGuardar.length}` : sinComprobar.length ? `${sinComprobar.length} sin comprobar` : 'Todos', () => setEncima('guardar'), !sinGuardar.length && !sinComprobar.length)}
          <div className="separador" />
          <button className="fila justify-between gap-3" disabled={ocupado} onClick={comprobar.elegir}>
            <span className="text-acento dark:text-acento-oscuro">{comprobar.comprobando !== null ? `Leyendo las copias, ${porciento(comprobar.comprobando)}` : 'Comprobar las copias'}</span>
            {!!sinComprobar.length && comprobar.comprobando === null && <span className="shrink-0 text-zinc-500">{sinComprobar.length} por comprobar</span>}
          </button>
        </div>
        <p className="pie-grupo">Primero se guardan, por consolas o juego a juego. Después se comprueban: eliges sus ficheros en Archivos, varios a la vez, y la app los lee enteros para ver que son iguales.</p>

        <p className="cabecera-grupo mt-5">En el iPhone</p>
        <div className="lista">
          {fila('Elegir los que se quedan', plural(enElIphone.length, 'juego', 'juegos'), () => setEncima('elegir'), !juegos.length)}
          <div className="separador" />
          <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={anadir.abrir}>
            Tener juegos de iCloud en la app
          </button>
          <div className="separador" />
          <button className="fila text-acento dark:text-acento-oscuro" disabled={ocupado} onClick={anadir.abrirSinDescargar}>
            Añadir juegos sin descargarlos
          </button>
        </div>
        <p className="pie-grupo">Solo se quita del iPhone lo que tiene su copia comprobada. Para traer juegos, elige sus ficheros en Archivos, todos a la vez.</p>

        <p className="cabecera-grupo mt-5">Partidas</p>
        <div className="lista">
          <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={ocupado || typeof copia === 'string'} onClick={() => void guardarPartidas()}>
            {typeof copia === 'string' ? copia : copia ? `Ya está lista${parte.current > 1 ? ` la parte ${parte.current}` : ''}: toca para guardarla` : 'Guardar todas las partidas'}
          </button>
          <div className="separador" />
          <div className="fila justify-between gap-3">
            <span>Ofrecerlo una vez al día</span>
            <Interruptor etiqueta="Ofrecerlo una vez al día" activo={ajustes.copiaDiaria !== false} alCambiar={(v) => cambiarAjustes({ copiaDiaria: v })} />
          </div>
        </div>
        <p className="pie-grupo">
          {ajustes.ultimaCopia ? `La última copia es de ${enMinuscula(cuando(ajustes.ultimaCopia))}.` : 'Aún no has guardado ninguna.'} Las partidas y los estados están siempre en el iPhone. La copia de cada día lleva todas las partidas y los estados nuevos. Los estados que no quepan en un fichero van en otro o en el del día siguiente, así que no borres los anteriores. Se recupera en Ajustes, Copia de partidas, del más antiguo al más nuevo.
        </p>

        <p className="cabecera-grupo mt-5">Juego a juego</p>
        <div className="lista" data-testid="juegos-descargados">
          {!juegos.length && <p className="fila text-zinc-500">Ningún juego</p>}
          {(verTodos ? juegos : juegos.slice(0, 8)).map((j, i) => (
            <div key={j.id}>
              {i > 0 && <div className="separador" />}
              <button className="fila gap-3 disabled:opacity-100" aria-label={`${j.nombre}, ${tamano(pesoDe(j))}, ${nombreDeSitio(j)}`} disabled={ocupado || !!j.enNube} onClick={() => setPasar(j)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{j.nombre}</span>
                  <span className={`block texto-13 ${j.copiaNube || j.enNube ? 'text-green-700 dark:text-green-500' : 'text-zinc-500'}`}>
                    {CONSOLAS_APP[consolaDe(j.sistema)].nombre}, {enMinuscula(nombreDeSitio(j))}
                  </span>
                </span>
                <span className="flex items-center gap-1 text-zinc-500">
                  {tamano(pesoDe(j))}
                  {!j.enNube && <ChevronRight size={18} className="text-zinc-400" />}
                </span>
              </button>
            </div>
          ))}
          {!verTodos && juegos.length > 8 && (
            <>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setVerTodos(true)}>
                Ver los {juegos.length}
              </button>
            </>
          )}
        </div>
        {anadir.elementos}
        {comprobar.elemento}
      </Hoja>
      <HojaGuardar abierta={abierta && encima === 'guardar'} juegos={juegos} alCerrar={() => setEncima(null)} alCambiar={releer} comprobar={comprobar} />
      <HojaElegir abierta={abierta && encima === 'elegir'} juegos={juegos} alCerrar={() => setEncima(null)} alCambiar={releer} />
      <HojaPasar juego={pasar} alCerrar={() => setPasar(null)} alCambiar={releer} />
    </>
  )
}
