/**
 * Trucos de un juego (v0.48.0), en el menú del juego. La primera vez busca su fichero en el archivo de
 * libretro: si la coincidencia es segura lo descarga solo; si no, deja elegir entre los parecidos o
 * buscar con otro nombre. Cada truco se pone o se quita con su interruptor, al momento. También se
 * pueden escribir códigos propios.
 */
import { Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { guardarTrucos, leerTrucos, type Truco, type TrucosJuego } from '../lib/almacen'
import { nombreVisible } from '../lib/caratulas'
import { normalizar } from '../lib/biblioteca'
import { registrar } from '../lib/registro'
import type { Sistema } from '../lib/sistemas'
import { listaNeoGeo } from '../lib/biblioteca'
import { buscarNeoGeo, buscarNeoGeoPorNombre, buscarPorSerie, buscarPorSerieSaturn, buscarPorDisco, buscarTrucos, descargarTrucos, elegirTrucos, esDeRol, juntarTrucos, limpiarCodigo, paisSaturn, porVersion, versionN64, type FicheroTrucos, type PaisJuego } from '../lib/trucos'
import { conMotorPropio, conPrograma } from '../lib/codigosTrucos'
import { Interruptor, useInterfaz } from './Interfaz'

/** Cuántos trucos se pintan como mucho a la vez: un fichero puede traer más de mil */
const MAX_VISIBLES = 60
const CLAVE_AVISO = 'puchiemulator-aviso-trucos'

interface Props {
  /**
   * `serie`: el código del disco de PlayStation (v0.51.0) o de Saturn, o el del cartucho de Nintendo 64
   * (v0.84.0), para buscar los trucos de esa versión. `region`: la del disco del Mega CD. `romset`: el de Neo Geo
   */
  juego: { id: string; nombre: string; sistema: Sistema; serie?: string; region?: 'U' | 'E' | 'J'; romset?: string }
  /** PlayStation 2 (v0.181.0): la suma del ejecutable del disco, que dice la versión exacta; en GameCube, la revisión («r1») */
  suma?: () => Promise<string>
  /** Manda los trucos al juego en marcha; devuelve los que no caben en esta consola */
  alPoner: (trucos: Truco[]) => Promise<{ fuera: Truco[] }>
  alVolver: () => void
}

/** Cómo se escribe un código en las consolas con el motor de la app (v0.84.0) */
const EJEMPLO: Partial<Record<Sistema, string>> = {
  n64: 'GameShark: 8033B21E 0008',
  saturn: 'Action Replay: 16054334 0009',
  mcd: 'Dirección y valor: FF1512:03E7',
  neogeo: 'Dirección y valor: 10E008:09',
  ps2: 'Descifrado: 203E5C58 0000270F, o una línea patch= de PCSX2',
  gc: 'Gecko o Action Replay descifrado: 040F2E3C 60000000',
  psp: 'CWCheat: _L 0x20123456 0x000003E7',
  dc: 'Action Replay: 02123456 000003E7',
}

const PAIS: Record<PaisJuego, string> = { U: 'Estados Unidos', E: 'Europa', J: 'Japón', S: 'España', F: 'Francia', D: 'Alemania', I: 'Italia', A: 'Australia' }

const PUBLICOS: Partial<Record<Sistema, string>> = {
  neogeo: 'público de FinalBurn Neo',
  ps2: 'público de PCSX2 o de CheatDevicePS2',
  gc: 'público de Dolphin',
}

const tituloDe = (f: FicheroTrucos) => f.titulo ?? nombreVisible(f.nombre)

type Fase = 'cargando' | 'buscando' | 'elegir' | 'lista' | 'sin-conexion'

const campo = 'block w-full rounded-xl bg-zinc-800 px-3 py-2.5 texto-16 text-white outline-none placeholder:text-zinc-500'

export function Trucos({ juego, suma, alPoner, alVolver }: Props) {
  const { avisar, confirmar } = useInterfaz()
  const [datos, setDatos] = useState<TrucosJuego>({ id: juego.id, trucos: [], fecha: 0 })
  const [fase, setFase] = useState<Fase>('cargando')
  const [candidatos, setCandidatos] = useState<FicheroTrucos[]>([])
  const [consulta, setConsulta] = useState(juego.nombre)
  const [filtro, setFiltro] = useState('')
  const [nuevo, setNuevo] = useState<{ nombre: string; codigo: string } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // PlayStation (v0.51.0): no hay trucos de la versión exacta del disco y los que se ofrecen son de otra
  const [otraVersion, setOtraVersion] = useState<string | null>(null)

  const guardar = async (d: TrucosJuego) => {
    setDatos(d)
    try {
      await guardarTrucos({ ...d, fecha: Date.now() })
    } catch (e) {
      registrar('error', 'No se pudieron guardar los trucos', (e as Error)?.message)
    }
  }

  /** Descarga un fichero y lo junta con lo que había */
  const usarFichero = async (f: FicheroTrucos, base: TrucosJuego) => {
    setFase('buscando')
    try {
      const descargados = await descargarTrucos(f, juego.sistema)
      const d = { ...base, origen: tituloDe(f), trucos: juntarTrucos(base.trucos, descargados) }
      await guardar(d)
      registrar('info', 'Trucos descargados', { sistema: juego.sistema, trucos: descargados.length })
      setFase('lista')
      if (!descargados.length) avisar('Ese fichero no trae trucos que se puedan usar')
    } catch (e) {
      registrar('aviso', 'No se pudieron descargar los trucos', (e as Error)?.message)
      setFase('sin-conexion')
    }
  }

  /** Los de la versión exacta, sin preguntar; si no hay, los de otras, con su aviso */
  const usarVersion = (r: { juego: string | null; exactos: FicheroTrucos[]; parecidos: FicheroTrucos[] }, base: TrucosJuego): boolean => {
    registrar('info', 'Trucos por la versión del juego', { sistema: juego.sistema, exactos: r.exactos.length, parecidos: r.parecidos.length })
    if (r.exactos.length) {
      void usarFichero(r.exactos[0], base)
      return true
    }
    if (!r.parecidos.length) return false
    setOtraVersion(r.juego)
    setCandidatos(r.parecidos)
    setFase('elegir')
    return true
  }

  const buscar = async (texto: string, base: TrucosJuego, automatica: boolean) => {
    setFase('buscando')
    setOtraVersion(null)
    try {
      if (juego.sistema === 'neogeo') {
        // Neo Geo (v0.84.0): el fichero se llama como el romset
        const lista = await listaNeoGeo()
        const f = automatica && juego.romset ? await buscarNeoGeo(juego.romset, lista[juego.romset]?.[1]) : null
        if (f) return usarFichero({ ...f, titulo: lista[f.nombre]?.[0] }, base)
        setCandidatos(await buscarNeoGeoPorNombre(texto, (r) => lista[r]?.[0]))
        setFase('elegir')
        return
      }
      // PlayStation (v0.51.0): primero por el código del disco, que dice la versión exacta (región e idioma)
      if (automatica && juego.serie && juego.sistema === 'psx' && usarVersion(await buscarPorSerie(juego.serie), base)) return
      if (automatica && juego.serie && juego.sistema === 'saturn' && usarVersion(await buscarPorSerieSaturn(juego.serie), base)) return
      // PlayStation 2, GameCube, PSP y Dreamcast (v0.181.0): por el código del disco; por el nombre nunca se elige solo
      if (automatica && conPrograma(juego.sistema) && usarVersion(await buscarPorDisco(juego.sistema, { serie: juego.serie, suma: await suma?.(), nombre: juego.nombre }), base)) return
      const lista = await buscarTrucos(juego.sistema, texto)
      // Nintendo 64, Saturn y Mega CD (v0.84.0): por el nombre, los de la misma región y revisión
      if (automatica && ['n64', 'saturn', 'mcd'].includes(juego.sistema)) {
        const v = juego.sistema === 'n64' ? versionN64(juego.serie) : { pais: juego.sistema === 'saturn' ? paisSaturn(juego.serie) : juego.region, revision: 0 }
        const r = porVersion(lista, v.pais, v.revision)
        if (usarVersion({ ...r, juego: v.pais ? `${PAIS[v.pais]}${v.revision ? `, revisión ${v.revision}` : ''}` : 'versión desconocida' }, base)) return
        setCandidatos(lista)
        setFase('elegir')
        return
      }
      // En PlayStation, por el nombre no se elige solo: cada región tiene sus direcciones (v0.51.0)
      const segura = automatica && juego.sistema !== 'psx' && !conPrograma(juego.sistema) ? elegirTrucos(texto, lista) : null
      if (segura) return usarFichero(segura, base)
      setCandidatos(lista)
      setFase('elegir')
    } catch (e) {
      registrar('aviso', 'No se pudieron buscar los trucos', (e as Error)?.message)
      setFase('sin-conexion')
    }
  }

  useEffect(() => {
    let cancelado = false
    void leerTrucos(juego.id).then((t) => {
      if (cancelado) return
      const base = t ?? { id: juego.id, trucos: [], fecha: 0 }
      setDatos(base)
      // Ya buscados (o con códigos propios): la lista; si no, se buscan ahora
      if (t && (t.origen !== undefined || t.trucos.length)) setFase('lista')
      else void buscar(juego.nombre, base, true)
    })
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [juego.id])

  // `base`: la lista sobre la que se cambia (al añadir un código, la que ya lo lleva)
  const cambiar = async (i: number, activo: boolean, base: TrucosJuego = datos) => {
    if (ocupado) return
    if (activo) {
      let visto = false
      try {
        visto = localStorage.getItem(CLAVE_AVISO) === '1'
      } catch {
        // sin almacenamiento: se avisa cada vez
      }
      if (!visto) {
        const ok = await confirmar({
          titulo: '¿Poner el truco?',
          mensaje: 'Algunos trucos cuelgan el juego o estropean la partida guardada si se dejan puestos. Guarda un estado antes, por si acaso.',
          aceptar: 'Poner el truco',
        })
        if (!ok) return
        try {
          localStorage.setItem(CLAVE_AVISO, '1')
        } catch {
          // sin almacenamiento
        }
      }
    }
    setOcupado(true)
    try {
      const trucos = base.trucos.map((t, k) => (k === i ? { ...t, activo } : t))
      const { fuera } = await alPoner(trucos)
      if (activo && fuera.includes(trucos[i])) {
        avisar(conMotorPropio(juego.sistema) ? 'Ese código no se entiende en esta consola' : 'Ese código es demasiado largo para esta consola')
        await alPoner(base.trucos)
        return
      }
      await guardar({ ...base, trucos })
    } finally {
      setOcupado(false)
    }
  }

  const anadir = async () => {
    if (!nuevo) return
    const codigo = limpiarCodigo(nuevo.codigo)
    if (!codigo) return
    const truco: Truco = { nombre: nuevo.nombre.trim() || 'Mi código', codigo, activo: false, propio: true }
    const d = { ...datos, trucos: [truco, ...datos.trucos] }
    await guardar(d)
    setNuevo(null)
    if (fase !== 'lista') setFase('lista')
    registrar('info', 'Código propio añadido')
    await cambiar(0, true, d).catch(() => undefined)
  }

  const quitar = async (i: number) => {
    const antes = datos
    const t = datos.trucos[i]
    const trucos = datos.trucos.filter((_, k) => k !== i)
    if (t.activo) await alPoner(trucos)
    await guardar({ ...datos, trucos })
    avisar('Código quitado', {
      fn: async () => {
        await guardar(antes)
        if (t.activo) await alPoner(antes.trucos)
      },
    })
  }

  // Los puestos, arriba; el resto, filtrado por el texto, sin pintar más de la cuenta
  const { puestos, visibles, coinciden } = useMemo(() => {
    const todos = datos.trucos.map((t, i) => ({ t, i }))
    const palabras = normalizar(filtro).split(/\s+/).filter(Boolean)
    const encajan = todos.filter(({ t }) => !t.activo && palabras.every((p) => normalizar(`${t.nombre} ${t.codigo}`).includes(p)))
    // Los de juegos de rol (dinero, experiencia, vida, objetos…), primero (v0.51.0)
    const ordenados = [...encajan.filter(({ t }) => esDeRol(t.nombre)), ...encajan.filter(({ t }) => !esDeRol(t.nombre))]
    const visibles = ordenados.slice(0, MAX_VISIBLES)
    return { puestos: todos.filter(({ t }) => t.activo), visibles, coinciden: encajan.length }
  }, [datos.trucos, filtro])

  const fila = ({ t, i }: { t: Truco; i: number }, primera: boolean) => (
    <div key={i}>
      {!primera && <div className="separador" />}
      <div className="fila">
        <div className="min-w-0 flex-1">
          <p className="truncate">{t.nombre}</p>
          <p className="truncate font-mono texto-12 text-zinc-500">{t.codigo}</p>
        </div>
        {t.propio && (
          <button className="boton-icono" aria-label={`Quitar el código «${t.nombre}»`} onClick={() => void quitar(i)}>
            <X size={18} />
          </button>
        )}
        <Interruptor etiqueta={t.nombre} activo={t.activo} desactivado={ocupado} alCambiar={(v) => void cambiar(i, v)} />
      </div>
    </div>
  )

  return (
    <div data-testid="trucos">
      {(fase === 'cargando' || fase === 'buscando') && <p className="py-6 text-center texto-15 text-zinc-400">Buscando trucos…</p>}

      {fase === 'sin-conexion' && (
        <div className="mb-4">
          <p className="pie-grupo mb-2">No se han podido buscar los trucos: hace falta conexión. Puedes escribir tus códigos igualmente.</p>
          <button className="boton-texto w-full py-2" onClick={() => void buscar(consulta, datos, true)}>
            Volver a intentarlo
          </button>
        </div>
      )}

      {fase === 'elegir' && (
        <div className="mb-4">
          <p className="pie-grupo mb-2">
            {otraVersion
              ? `No hay trucos de tu versión (${otraVersion}). Estos son de otra versión: pueden no funcionar o hacer cosas raras, porque cada versión guarda los datos en otro sitio. Prueba uno y, si no va, quítalo.`
              : candidatos.length
                ? 'No está claro cuál es este juego. Elige su fichero de trucos o busca con otro nombre.'
                : 'No se han encontrado trucos con ese nombre. Prueba con otro.'}
          </p>
          <form
            className="mb-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void buscar(consulta, datos, false)
            }}
          >
            <input className={campo} value={consulta} onChange={(e) => setConsulta(e.target.value)} aria-label="Nombre del juego para buscar trucos" />
            <button type="submit" className="boton-icono" aria-label="Buscar trucos">
              <Search size={20} />
            </button>
          </form>
          {candidatos.length > 0 && (
            <div className="lista">
              {candidatos.map((c, k) => (
                <div key={`${c.carpeta}/${c.nombre}`}>
                  {k > 0 && <div className="separador" />}
                  <button className="fila text-left" onClick={() => void usarFichero(c, datos)}>
                    {tituloDe(c)}
                  </button>
                </div>
              ))}
            </div>
          )}
          <button
            className="boton-texto mt-2 w-full py-2"
            onClick={() => {
              void guardar({ ...datos, origen: datos.origen ?? '' })
              setFase('lista')
            }}
          >
            Ninguno: solo mis códigos
          </button>
        </div>
      )}

      {fase === 'lista' && (
        <>
          <p className="pie-grupo mb-2">
            {datos.origen ? `De «${datos.origen}». ` : ''}
            <button
              className="text-acento dark:text-acento-oscuro"
              onClick={() => {
                setConsulta(juego.nombre)
                void buscar(juego.nombre, datos, false)
              }}
            >
              {datos.origen ? 'Cambiar' : 'Buscar trucos'}
            </button>
          </p>
          {datos.trucos.length > 12 && (
            <input className={`${campo} mb-3`} value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder={`Buscar entre ${datos.trucos.length} trucos`} aria-label="Buscar entre los trucos" />
          )}
          {puestos.length > 0 && (
            <>
              <p className="cabecera-grupo">Puestos</p>
              <div className="lista mb-4">{puestos.map((x, k) => fila(x, k === 0))}</div>
            </>
          )}
          {visibles.some(({ t }) => esDeRol(t.nombre)) && (
            <>
              <p className="cabecera-grupo">Los más usados en juegos de rol</p>
              <div className="lista mb-4" data-testid="trucos-rol">
                {visibles.filter(({ t }) => esDeRol(t.nombre)).map((x, k) => fila(x, k === 0))}
              </div>
            </>
          )}
          {visibles.some(({ t }) => !esDeRol(t.nombre)) && (
            <>
              <p className="cabecera-grupo">{puestos.length || visibles.some(({ t }) => esDeRol(t.nombre)) ? 'El resto' : 'Trucos'}</p>
              <div className="lista">{visibles.filter(({ t }) => !esDeRol(t.nombre)).map((x, k) => fila(x, k === 0))}</div>
            </>
          )}
          {coinciden > MAX_VISIBLES && <p className="pie-grupo">Y {coinciden - MAX_VISIBLES} más: escribe arriba para encontrarlos.</p>}
          {!datos.trucos.length && <p className="pie-grupo">Sin trucos todavía. Puedes escribir los tuyos.</p>}
        </>
      )}

      {fase !== 'cargando' && fase !== 'buscando' && (
        <div className="mt-4">
          {nuevo ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void anadir()
              }}
            >
              <input className={campo} value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} placeholder="Nombre (opcional)" aria-label="Nombre del código" />
              <textarea
                className={`${campo} resize-none font-mono`}
                rows={3}
                value={nuevo.codigo}
                onChange={(e) => setNuevo({ ...nuevo, codigo: e.target.value })}
                placeholder={EJEMPLO[juego.sistema] ?? 'Código: Game Genie, Action Replay, GameShark…'}
                aria-label="Código del truco"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
              />
              <div className="flex gap-2">
                <button type="button" className="boton-texto flex-1 py-2" onClick={() => setNuevo(null)}>
                  Cancelar
                </button>
                <button type="submit" className="boton-lleno flex-1" disabled={!limpiarCodigo(nuevo.codigo)}>
                  Añadir y poner
                </button>
              </div>
            </form>
          ) : (
            <button className="boton-texto flex w-full items-center justify-center gap-2 py-2" onClick={() => setNuevo({ nombre: '', codigo: '' })}>
              <Plus size={18} /> Escribir un código
            </button>
          )}
        </div>
      )}

      <p className="pie-grupo mt-3">Los trucos vienen del archivo {PUBLICOS[juego.sistema] ?? 'libre de libretro (CC BY-SA 4.0)'}, en inglés y tal como están. Si uno no hace nada, puede ser de otra versión del juego.</p>
      <button className="boton-texto mt-2 w-full py-2" onClick={alVolver}>
        Volver al menú
      </button>
    </div>
  )
}
