/** La nota de un juego, de 0 a 10 de cuarto en cuarto: la del diario y la de un juego de fuera de la app. */
import { Minus, Plus, Star } from 'lucide-react'
import { NOTA_MAXIMA, PASO_NOTA, textoNota } from '../lib/notaJuego'

export function SelectorNota({ nota, alCambiar: poner }: { nota: number | undefined; alCambiar: (v: number | undefined) => void }) {
  const valor = nota ?? 0
  return (
    <>
      <div className="mt-6 flex items-baseline justify-center gap-2">
        <Star size={26} fill={nota === undefined ? 'none' : 'currentColor'} className="self-center text-acento dark:text-acento-oscuro" aria-hidden />
        <span className="texto-40 leading-none font-bold tabular-nums" data-testid="nota-elegida">
          {nota === undefined ? 'Sin nota' : textoNota(nota)}
        </span>
        {nota !== undefined && <span className="texto-17 text-zinc-500">de {NOTA_MAXIMA}</span>}
      </div>

      <div className="mt-5 flex items-center gap-2">
        <button className="boton-icono" aria-label="Un cuarto de punto menos" disabled={nota === undefined || valor <= 0} onClick={() => poner(valor - PASO_NOTA)}>
          <Minus size={20} />
        </button>
        <input
          type="range"
          min={0}
          max={NOTA_MAXIMA}
          step={PASO_NOTA}
          value={valor}
          onChange={(e) => poner(Number(e.target.value))}
          aria-label="Nota, de 0 a 10"
          aria-valuetext={nota === undefined ? 'Sin nota' : textoNota(nota)}
          className="deslizador min-w-0 flex-1"
        />
        <button className="boton-icono" aria-label="Un cuarto de punto más" disabled={valor >= NOTA_MAXIMA} onClick={() => poner(nota === undefined ? PASO_NOTA : valor + PASO_NOTA)}>
          <Plus size={20} />
        </button>
      </div>
      <p className="mt-2 text-center texto-13 text-zinc-500">De 0 a 10, de cuarto en cuarto de punto.</p>
    </>
  )
}
