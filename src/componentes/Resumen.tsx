/**
 * «Resumen» de Estadísticas (v0.178.0, pedido por el usuario): un mes o un año natural con las horas jugadas, los juegos
 * terminados y los abandonados con su nota, y a qué se ha jugado. Los cálculos, en `src/lib/resumen.ts`.
 */
import { ChevronLeft, ChevronRight, CircleOff, Gamepad2, Share, Star, Trophy } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { DatosCritica, EntradaDiario, Juego, JuegoFuera } from '../lib/almacen'
import { NOMBRE_ESTADO } from '../lib/biblioteca'
import { textoMedia, textoNota } from '../lib/diario'
import { duracion, duracionCorta, juegosDeColumna, type SesionJuego } from '../lib/estadisticas'
import { compartirFichero } from '../lib/copias'
import { plural } from '../lib/formato'
import { dibujarResumen, repartir } from '../lib/imagenResumen'
import { EN_ORDENADOR } from '../lib/ordenador'
import { registrar } from '../lib/registro'
import { conFuera, esDeFuera, lugarDe } from '../lib/fuera'
import { entre, limites, mismoTramo, moverTramo, nombreCorto, nombreTramo, primerTramo, resumir, tramoDe, type JuegoAcabado, type ResumenTramo, type Tramo } from '../lib/resumen'
import { FilaAcabado, HojaNota, nombreConsola, tiempo } from './Diario'
import { HojaFuera } from './Fuera'
import { Cifra, FilaBarra, GraficoColumnas, Miniatura, Tarjeta } from './Graficos'
import { Segmentado, useInterfaz } from './Interfaz'

const TIPOS: [Tramo['tipo'], string][] = [
  ['mes', 'Por mes'],
  ['ano', 'Por año'],
]

/** Cuántos juegos se ven antes de «Ver los N» */
const A_LA_VISTA = 8

/** «6 h más que en noviembre»; con el mes a medias, «a estas alturas» */
function comparacion(r: ResumenTramo, t: Tramo): string {
  if (r.antes === null) return ''
  const de = r.ms - r.antes
  const cual = `en ${nombreCorto(moverTramo(t, -1))}${r.enCurso ? ' a estas alturas' : ''}`
  if (Math.abs(de) < 60_000) return `lo mismo que ${cual}`
  return `${duracionCorta(Math.abs(de))} ${de > 0 ? 'más' : 'menos'} que ${cual}`
}

const dia = (t: number) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

/** De los de fuera de la app puede no saberse el día */
const diaDe = (e: { fecha: number; precision?: 'mes' | 'ano' }) => (e.precision === 'ano' ? '' : e.precision === 'mes' ? new Date(e.fecha).toLocaleDateString('es-ES', { month: 'long' }) : dia(e.fecha))

interface Props {
  sesiones: SesionJuego[]
  juegos: Juego[]
  diario: EntradaDiario[]
  /** Los que juega fuera de la app (v0.192.0): los terminados y los abandonados cuentan en su mes y en su año */
  fuera: JuegoFuera[]
  caratulas: Map<string, string>
  /** Nota de la crítica de cada juego (v0.196.0) */
  critica: Map<string, DatosCritica>
  ahora: number
  /** Vuelve a leer los juegos y el diario */
  alCambiar: () => void | Promise<void>
  alCambiarCaratulas: () => void | Promise<void>
}

export function Resumen({ sesiones, juegos, diario: deLaApp, fuera, critica, caratulas, ahora, alCambiar, alCambiarCaratulas }: Props) {
  const diario = useMemo(() => conFuera(deLaApp, fuera), [deLaApp, fuera])
  const [ficha, setFicha] = useState<string | null>(null)
  const [tramo, setTramo] = useState<Tramo>(() => tramoDe(ahora, 'mes'))
  const [todos, setTodos] = useState(false)
  const [abierta, setAbierta] = useState<string | null>(null)
  const r = useMemo(() => resumir(sesiones, diario, tramo, ahora), [sesiones, diario, tramo, ahora])
  const del = useMemo(() => entre(sesiones, ...limites(tramo)), [sesiones, tramo])
  const enBiblioteca = useMemo(() => new Set(juegos.map((j) => j.id)), [juegos])
  const primero = primerTramo(sesiones, diario, tramo.tipo)
  const entrada = abierta ? (deLaApp.find((e) => e.id === abierta) ?? null) : null

  // La imagen se prepara con un toque y, si Safari ya no deja abrir la hoja, se comparte con otro
  const { avisar } = useInterfaz()
  const [dibujando, setDibujando] = useState(false)
  const compartir = async () => {
    setDibujando(true)
    try {
      const imagen = await dibujarResumen(repartir(r, tramo), caratulas)
      const nombre = `Mis juegos, ${nombreTramo(tramo).toLowerCase()}.png`
      const mandar = (otra: boolean) => compartirFichero(imagen, nombre, 'image/png', { sinPermiso: otra })
      const que = await mandar(true)
      if (que === 'sin-permiso') avisar('Imagen preparada', { texto: 'Compartir', fn: () => void mandar(false) })
      else if (que === 'descargado') avisar('Imagen descargada')
      registrar('info', 'Resumen como imagen', { tipo: tramo.tipo, que, kb: Math.round(imagen.size / 1024) })
    } catch (e) {
      registrar('error', 'Sin imagen del resumen', (e as Error).message)
      avisar('No se ha podido preparar la imagen')
    } finally {
      setDibujando(false)
    }
  }

  const ir = (t: Tramo) => {
    setTodos(false)
    setTramo(t)
  }
  // De un año a sus meses: el último con datos, que en el año en curso es el de ahora
  const cambiarTipo = (tipo: Tramo['tipo']) => {
    if (tipo === tramo.tipo) return
    if (tipo === 'ano') return ir({ tipo, ano: tramo.ano, mes: 0 })
    ir(r.meses[0]?.tramo ?? tramoDe(ahora, 'mes'))
  }

  const hayAntes = !!primero && limites(primero)[0] < limites(tramo)[0]
  const haySiguiente = !mismoTramo(tramo, tramoDe(ahora, tramo.tipo))
  const vacio = !r.ms && !r.terminados.length && !r.abandonados.length
  const que = tramo.tipo === 'mes' ? 'este mes' : 'este año'
  const visibles = todos ? r.jugados : r.jugados.slice(0, A_LA_VISTA)
  const maximo = Math.max(r.jugados[0]?.ms ?? 1, 1)

  const acabados = (titulo: string, lista: JuegoAcabado[], testid: string) =>
    lista.length > 0 && (
      <Tarjeta titulo={titulo} testid={testid}>
        {lista.map((j) => (
          <FilaAcabado key={j.entrada.id} entrada={j.entrada} imagen={caratulas.get(j.entrada.id)} critica={critica.get(j.entrada.id)} detalle={[diaDe(j.entrada), tiempo(j.ms) && `${tiempo(j.ms)} en total`, lugarDe(j.entrada)]} alTocar={() => (esDeFuera(j.entrada) ? setFicha : setAbierta)(j.entrada.id)} />
        ))}
      </Tarjeta>
    )

  return (
    <div data-testid="resumen">
      <Segmentado etiqueta="Resumen de" valor={tramo.tipo} opciones={TIPOS} alCambiar={cambiarTipo} />
      <div className="my-3 flex items-center justify-between">
        <button className="boton-icono disabled:opacity-25" aria-label={tramo.tipo === 'mes' ? 'Mes anterior' : 'Año anterior'} disabled={!hayAntes} onClick={() => ir(moverTramo(tramo, -1))}>
          <ChevronLeft size={24} />
        </button>
        <h2 className="texto-20 font-semibold" aria-live="polite" data-testid="tramo">
          {nombreTramo(tramo)}
        </h2>
        <button className="boton-icono disabled:opacity-25" aria-label={tramo.tipo === 'mes' ? 'Mes siguiente' : 'Año siguiente'} disabled={!haySiguiente} onClick={() => ir(moverTramo(tramo, 1))}>
          <ChevronRight size={24} />
        </button>
      </div>

      {vacio ? (
        <p className="mt-12 px-6 text-center texto-15 text-zinc-500">{haySiguiente ? 'Sin partidas ni juegos terminados.' : `Aún no has jugado ${que}.`}</p>
      ) : (
        <>
          <section className="mb-5 px-1" data-testid="horas-resumen">
            <p className="texto-40 leading-none font-bold tracking-tight tabular-nums">{r.ms ? duracion(r.ms) : '0 min'}</p>
            <p className="mt-1.5 texto-15 text-zinc-500">{['jugadas', comparacion(r, tramo)].filter(Boolean).join(', ')}</p>
          </section>

          <div className="mb-5 grid grid-cols-2 gap-3" data-testid="cifras-resumen">
            <Cifra icono={Gamepad2} valor={String(r.jugados.length)} texto={r.jugados.length === 1 ? 'juego jugado' : 'juegos jugados'} />
            <Cifra icono={Trophy} valor={String(r.terminados.length)} texto={r.terminados.length === 1 ? 'terminado' : 'terminados'} />
            <Cifra icono={CircleOff} valor={String(r.abandonados.length)} texto={r.abandonados.length === 1 ? 'abandonado' : 'abandonados'} />
            <Cifra icono={Star} valor={r.media === null ? 'Sin nota' : textoMedia(r.media)} texto={r.media === null ? 'nota media' : `nota media de ${plural(r.conNota, 'juego', 'juegos')}`} />
          </div>

          {r.mejor && (
            <p className="mb-5 px-1 texto-15 text-zinc-500" data-testid="mejor-resumen">
              El mejor: <span className="font-semibold text-black dark:text-white">{r.mejor.entrada.nombre}</span>, con un {textoNota(r.mejor.entrada.nota ?? 0)}.
            </p>
          )}

          {/* En la consola no hay con quién compartirla */}
          {!EN_ORDENADOR && (
            <div className="lista mb-5">
              <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={dibujando} onClick={() => void compartir()}>
                <Share size={20} />
                <span className="flex-1">{dibujando ? 'Preparando la imagen…' : 'Compartir como imagen'}</span>
              </button>
            </div>
          )}

          {acabados('Terminados', r.terminados, 'terminados-resumen')}
          {acabados('Abandonados', r.abandonados, 'abandonados-resumen')}

          {r.ms > 0 && (
            <Tarjeta titulo={tramo.tipo === 'mes' ? 'Tiempo por día' : 'Tiempo por mes'} testid="grafico-resumen">
              <GraficoColumnas key={nombreTramo(tramo)} juegosDe={(clave) => juegosDeColumna(del, clave)} caratulas={caratulas} datos={r.columnas} etiquetaCada={tramo.tipo === 'mes' ? 5 : 1} resumen="Toca una barra para ver a qué jugaste" />
            </Tarjeta>
          )}

          {r.plataformas.length > 0 && (
            <Tarjeta titulo="Horas por plataforma" testid="plataformas-resumen">
              {r.plataformas.map((x) => (
                <FilaBarra
                  key={`${x.fuera} ${x.nombre}`}
                  titulo={x.fuera ? `${x.nombre}, fuera de la app` : x.nombre}
                  subtitulo={x.fuera ? `Lo que llevas en ${plural(x.juegos, 'juego acabado', 'juegos acabados')} ${tramo.tipo === 'mes' ? 'este mes' : 'este año'}` : plural(x.juegos, 'juego', 'juegos')}
                  valor={duracion(x.ms)}
                  proporcion={x.ms / r.plataformas[0].ms}
                />
              ))}
            </Tarjeta>
          )}

          {r.jugados.length > 0 && (
            <Tarjeta titulo="A qué has jugado" testid="jugados-resumen">
              {visibles.map((j) => (
                <FilaBarra
                  key={j.juegoId}
                  izquierda={<Miniatura juego={j} imagen={caratulas.get(j.juegoId)} />}
                  titulo={j.nombre}
                  subtitulo={[nombreConsola(j.sistema), plural(j.sesiones, 'partida', 'partidas'), j.estado ? NOMBRE_ESTADO[j.estado].toLowerCase() : ''].filter(Boolean).join(', ')}
                  valor={duracion(j.ms)}
                  proporcion={j.ms / maximo}
                />
              ))}
              {r.jugados.length > A_LA_VISTA && (
                <button className="boton-texto mt-1 texto-15" onClick={() => setTodos(!todos)}>
                  {todos ? 'Ver menos' : `Ver los ${r.jugados.length}`}
                </button>
              )}
              {r.probados > 0 && <p className="mt-2 texto-13 text-zinc-500">{`Y ${plural(r.probados, 'juego que solo abriste', 'juegos que solo abriste')} unos minutos.`}</p>}
            </Tarjeta>
          )}
          {!r.jugados.length && r.probados > 0 && <p className="mb-5 px-1 texto-15 text-zinc-500">{`${plural(r.probados, 'juego que solo abriste', 'juegos que solo abriste')} unos minutos.`}</p>}

          {r.meses.length > 0 && (
            <section className="mb-5" data-testid="meses-resumen">
              <p className="cabecera-grupo">Mes a mes</p>
              <div className="lista">
                {r.meses.map((m, i) => (
                  <div key={m.tramo.mes}>
                    {i > 0 && <div className="separador" />}
                    <button className="fila" onClick={() => ir(m.tramo)}>
                      <span className="min-w-0 flex-1">
                        <span className="block first-letter:uppercase">{nombreCorto(m.tramo)}</span>
                        <span className="block truncate texto-13 text-zinc-500">
                          {[m.jugados ? plural(m.jugados, 'juego', 'juegos') : '', m.terminados ? plural(m.terminados, 'terminado', 'terminados') : '', m.abandonados ? plural(m.abandonados, 'abandonado', 'abandonados') : ''].filter(Boolean).join(', ') || 'Solo pruebas'}
                        </span>
                      </span>
                      <span className="text-zinc-500 tabular-nums">{duracionCorta(m.ms)}</span>
                      <ChevronRight size={18} className="text-zinc-400" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
          <p className="pie-grupo">Un juego cuenta como jugado a partir de 5 minutos. Los terminados y los abandonados salen en el día en que los marcaste: toca uno para cambiar su fecha o su nota.</p>
        </>
      )}
      <HojaNota entrada={entrada} enBiblioteca={!!entrada && enBiblioteca.has(entrada.id)} alCerrar={() => setAbierta(null)} alCambiar={alCambiar} />
      <HojaFuera id={ficha} fuera={fuera} caratulas={caratulas} alCerrar={() => setFicha(null)} alCambiar={alCambiar} alCambiarCaratulas={alCambiarCaratulas} />
    </div>
  )
}
