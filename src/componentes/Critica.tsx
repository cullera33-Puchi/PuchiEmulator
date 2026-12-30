/**
 * La nota de la crítica, lo que dura y el impacto histórico de un juego, dibujados (v0.194.0, petición del usuario: antes eran un
 * texto seguido). En pequeño para las bibliotecas y en un panel para la ficha de cada juego.
 */
import { Clock } from 'lucide-react'
import type { DatosCritica } from '../lib/almacen'
import { conAlgo, horasDe, textoCritica, textoHoras } from '../lib/critica'
import { NOMBRE_IMPACTO } from '../lib/explorar'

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

/** Los tres datos en una línea, para las listas y las carátulas */
export function DatosCortos({ critica: d, className = '' }: { critica?: DatosCritica; className?: string }) {
  if (!d || !conAlgo(d)) return null
  const horas = horasDe(d)
  return (
    <span className={`flex min-w-0 items-center gap-2 overflow-hidden texto-12 text-zinc-500 ${className}`} data-testid="critica">
      <InsigniaNota critica={d} />
      {horas !== undefined && (
        <span className="flex shrink-0 items-center gap-0.5 whitespace-nowrap tabular-nums" role="img" aria-label={`Dura ${textoHoras(horas)}`}>
          <Clock size={11} strokeWidth={2.5} aria-hidden />
          {textoHoras(horas)}
        </span>
      )}
      {d.impacto !== undefined && <BarrasImpacto impacto={d.impacto} />}
    </span>
  )
}

/** Todo lo que se sabe, en un panel, para la ficha de un juego */
export function PanelCritica({ critica: d }: { critica?: DatosCritica }) {
  if (!d || !conAlgo(d)) return null
  const columnas = [
    d.nota !== undefined && { titulo: d.estimada ? 'Nota aproximada' : 'Metacritic', dibujo: <InsigniaNota critica={d} grande />, pie: d.nota >= 90 ? 'Sobresaliente' : d.nota >= 75 ? 'Muy bien recibido' : d.nota >= 50 ? 'Recepción desigual' : 'Mal recibido' },
    horasDe(d) !== undefined && {
      titulo: 'Duración',
      dibujo: <span className="texto-22 font-bold tabular-nums">{textoHoras(horasDe(d)!)}</span>,
      pie: d.historia === undefined ? 'al completo' : d.completo === undefined ? 'la historia' : `${textoHoras(d.completo)} al completo`,
    },
    d.impacto !== undefined && { titulo: 'Impacto', dibujo: <BarrasImpacto impacto={d.impacto} grande />, pie: NOMBRE_IMPACTO[d.impacto] },
  ].filter((c) => !!c)
  return (
    <div className="lista" data-testid="critica-juego">
      <div className="grid divide-x divide-zinc-200 py-3.5 dark:divide-zinc-800" style={{ gridTemplateColumns: `repeat(${columnas.length}, minmax(0, 1fr))` }}>
        {columnas.map((c) => (
          <div key={c.titulo} className="flex flex-col items-center px-2 text-center">
            <span className="texto-11 font-medium text-zinc-500">{c.titulo}</span>
            <span className="my-1.5 grid h-11 place-items-center">{c.dibujo}</span>
            <span className="texto-11 leading-tight text-zinc-500">{c.pie}</span>
          </div>
        ))}
      </div>
      {d.porque && (
        <>
          <div className="mx-4 border-t border-zinc-200 dark:border-zinc-800" />
          <p className="px-4 py-3 texto-15 leading-snug">{d.porque}</p>
        </>
      )}
    </div>
  )
}
