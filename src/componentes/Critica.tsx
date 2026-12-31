/**
 * La nota de la crítica, lo que dura y el impacto histórico de un juego, dibujados (v0.194.0, petición del usuario: antes eran un
 * texto seguido). En pequeño para las bibliotecas y en un panel para la ficha de cada juego.
 */
import { Clock, Pointer, Star } from 'lucide-react'
import type { DatosCritica } from '../lib/almacen'
import { conAlgo, horasDe, NOMBRE_TACTIL, textoCritica, textoHoras } from '../lib/critica'
import { NOMBRE_IMPACTO } from '../lib/explorar'
import { puntos, textoNota } from '../lib/notaJuego'

/** Verde, bueno; ámbar, regular; rojo, malo. El número va siempre escrito */
const colorDe = (nota: number) => (nota >= 75 ? 'bg-[#1b7f3b] text-white' : nota >= 50 ? 'bg-[#f5b301] text-black' : 'bg-[#c9302c] text-white')
const borde = (nota: number) => (nota >= 75 ? 'text-[#1b7f3b] dark:text-[#4cc26f]' : nota >= 50 ? 'text-[#8a6300] dark:text-[#f5b301]' : 'text-[#c9302c] dark:text-[#ff7b75]')

/** La nota en su cuadro. La aproximada, de un juego que no está en Metacritic, solo con el borde */
export function InsigniaNota({ critica: d, grande }: { critica: DatosCritica; grande?: boolean }) {
  if (d.nota === undefined) return null
  return (
    <span
      className={`inline-grid shrink-0 place-items-center font-bold tabular-nums ${grande ? 'h-11 min-w-11 rounded-xl px-2 texto-20' : 'h-[1.45em] min-w-[1.75em] rounded-[5px] px-1 texto-12'} ${d.estimada ? `border-[1.5px] border-current ${borde(d.nota)}` : colorDe(d.nota)}`}
      role="img"
      aria-label={`${d.estimada ? 'Nota aproximada' : 'Metacritic'} ${d.nota}`}
    >
      {textoCritica(d)}
    </span>
  )
}

/** Mi nota, siempre del mismo color y con su estrella, para que no se confunda con la de la crítica (v0.196.0, petición del usuario) */
export function InsigniaMia({ nota, grande }: { nota: number; grande?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center bg-mia font-bold text-white tabular-nums ${grande ? 'h-11 min-w-11 gap-1 rounded-xl px-2 texto-20' : 'h-[1.45em] gap-[2px] rounded-[5px] px-1 texto-12'}`}
      role="img"
      aria-label={`Mi nota ${textoNota(nota)}`}
    >
      <Star size={grande ? 15 : 9} fill="currentColor" strokeWidth={0} aria-hidden />
      {textoNota(nota)}
    </span>
  )
}

/** Las dos notas, una al lado de la otra: la de la crítica y la mía */
export function LasNotas({ critica: d, mia }: { critica?: DatosCritica; mia?: number }) {
  if (d?.nota === undefined && mia === undefined) return null
  return (
    <span className="flex shrink-0 items-center gap-1 texto-12">
      {d && <InsigniaNota critica={d} />}
      {mia !== undefined && <InsigniaMia nota={mia} />}
    </span>
  )
}

/** El impacto, de 1 a 5, en cinco barras que crecen */
export function BarrasImpacto({ impacto, grande }: { impacto: number; grande?: boolean }) {
  return (
    <span className={`inline-flex shrink-0 items-end ${grande ? 'h-7 gap-1' : 'h-3 gap-[2px]'}`} role="img" aria-label={`Impacto histórico ${impacto} de 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={`rounded-[1.5px] ${grande ? 'w-1.5' : 'w-[3px]'} ${n <= impacto ? 'bg-acento dark:bg-acento-oscuro' : 'bg-zinc-300 dark:bg-zinc-600'}`} style={{ height: `${28 + n * 14.4}%` }} />
      ))}
    </span>
  )
}

/** Las dos notas, la duración y el impacto en una línea, para las listas y las carátulas. En una carátula estrecha, en dos */
export function DatosCortos({ critica: d, mia, className = '' }: { critica?: DatosCritica; mia?: number; className?: string }) {
  if (!conAlgo(d) && mia === undefined) return null
  const horas = horasDe(d)
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 overflow-hidden texto-12 text-zinc-500 ${className}`} data-testid="critica">
      <LasNotas critica={d} mia={mia} />
      {/* Juntos: si no caben con las notas, bajan los dos */}
      {(horas !== undefined || d?.impacto !== undefined) && (
        <span className="flex shrink-0 items-center gap-1.5">
          {horas !== undefined && (
            <span className="flex shrink-0 items-center gap-0.5 whitespace-nowrap tabular-nums" role="img" aria-label={`Dura ${textoHoras(horas)}`}>
              <Clock size={11} strokeWidth={2.5} aria-hidden />
              {textoHoras(horas)}
            </span>
          )}
          {d?.impacto !== undefined && <BarrasImpacto impacto={d.impacto} />}
        </span>
      )}
    </span>
  )
}

/** Lo fácil que es con los controles de la pantalla (v0.212.0): cinco puntos y lo que quiere decir */
export function PuntosTactil({ tactil }: { tactil: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-[3px]" role="img" aria-label={`Controles táctiles ${tactil} de 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={`size-2 rounded-full ${n <= tactil ? 'bg-acento dark:bg-acento-oscuro' : 'bg-zinc-300 dark:bg-zinc-600'}`} />
      ))}
    </span>
  )
}

/** ¿Hay algo que enseñar en el panel? */
export const hayPanel = (d: DatosCritica | undefined, mia?: number): boolean => conAlgo(d) || d?.tactil !== undefined || mia !== undefined

function FilaTactil({ critica: d }: { critica: DatosCritica }) {
  return (
    <div className="flex gap-2.5 px-4 py-3" data-testid="tactil-juego">
      <Pointer size={18} className="mt-0.5 shrink-0 text-zinc-500" aria-hidden />
      <div className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-3">
          <span className="texto-15 leading-snug font-medium">{NOMBRE_TACTIL[d.tactil!]}</span>
          <PuntosTactil tactil={d.tactil!} />
        </span>
        {d.tactilPorque && <span className="mt-0.5 block texto-13 leading-snug text-zinc-500">{d.tactilPorque}</span>}
      </div>
    </div>
  )
}

/** Todo lo que se sabe, en un panel, para la ficha de un juego */
export function PanelCritica({ critica, mia }: { critica?: DatosCritica; mia?: number }) {
  if (!hayPanel(critica, mia)) return null
  const d: DatosCritica = critica ?? { id: '', fecha: 0 }
  // Lo que va de la mía a la de la crítica
  const van = mia === undefined || d.nota === undefined ? null : puntos(mia) - d.nota
  const columnas = [
    d.nota !== undefined && { titulo: d.estimada ? 'Nota aproximada' : 'Metacritic', dibujo: <InsigniaNota critica={critica!} grande />, pie: d.nota >= 90 ? 'Sobresaliente' : d.nota >= 75 ? 'Muy bien recibido' : d.nota >= 50 ? 'Recepción desigual' : 'Mal recibido' },
    mia !== undefined && { titulo: 'Mi nota', dibujo: <InsigniaMia nota={mia} grande />, pie: van === null ? 'de 0 a 100' : van === 0 ? 'Igual que la crítica' : `${Math.abs(van)} ${van > 0 ? 'más' : 'menos'} que la crítica` },
    horasDe(d) !== undefined && {
      titulo: 'Duración',
      dibujo: <span className="texto-22 font-bold tabular-nums">{textoHoras(horasDe(d)!)}</span>,
      pie: d.historia === undefined ? 'al completo' : d.completo === undefined ? 'la historia' : `${textoHoras(d.completo)} al completo`,
    },
    d.impacto !== undefined && { titulo: 'Impacto', dibujo: <BarrasImpacto impacto={d.impacto} grande />, pie: NOMBRE_IMPACTO[d.impacto] },
  ].filter((c) => !!c)
  return (
    <div className="lista" data-testid="critica-juego">
      {columnas.length > 0 && <div className="grid divide-x divide-zinc-200 py-3.5 dark:divide-zinc-800" style={{ gridTemplateColumns: `repeat(${columnas.length}, minmax(0, 1fr))` }}>
        {columnas.map((c) => (
          <div key={c.titulo} className="flex flex-col items-center px-2 text-center">
            <span className="texto-11 font-medium text-zinc-500">{c.titulo}</span>
            <span className="my-1.5 grid h-11 place-items-center">{c.dibujo}</span>
            <span className="texto-11 leading-tight text-zinc-500">{c.pie}</span>
          </div>
        ))}
      </div>}
      {d.porque && (
        <>
          <div className="mx-4 border-t border-zinc-200 dark:border-zinc-800" />
          <p className="px-4 py-3 texto-15 leading-snug">{d.porque}</p>
        </>
      )}
      {d.tactil !== undefined && (
        <>
          {columnas.length > 0 && <div className="mx-4 border-t border-zinc-200 dark:border-zinc-800" />}
          <FilaTactil critica={d} />
        </>
      )}
    </div>
  )
}
