/** Mi nota de un juego, de 0 a 100 (v0.196.0): la del diario y la de un juego de fuera de la app. Entra y sale como se guarda, de 0 a 10. */
import { Minus, Plus, Star } from 'lucide-react'
import { dePuntos, puntos, PUNTOS_MAXIMOS, textoNota } from '../lib/notaJuego'

/** Desde dónde se empieza a subir o bajar un juego sin nota */
const DE_PARTIDA = 70

export function SelectorNota({ nota, alCambiar: poner }: { nota: number | undefined; alCambiar: (v: number | undefined) => void }) {
  const valor = nota === undefined ? DE_PARTIDA : puntos(nota)
  const mover = (cuanto: number) => poner(dePuntos(nota === undefined ? DE_PARTIDA : valor + cuanto))
  return (
    <>
      <div className="mt-6 flex items-baseline justify-center gap-2">
        <Star size={26} fill={nota === undefined ? 'none' : 'currentColor'} className="self-center text-mia dark:text-mia-oscuro" aria-hidden />
        <span className="texto-40 leading-none font-bold tabular-nums" data-testid="nota-elegida">
          {nota === undefined ? 'Sin nota' : textoNota(nota)}
        </span>
        {nota !== undefined && <span className="texto-17 text-zinc-500">de {PUNTOS_MAXIMOS}</span>}
      </div>

      <div className="mt-5 flex items-center gap-2">
        <button className="boton-icono" aria-label="Un punto menos" disabled={nota !== undefined && valor <= 0} onClick={() => mover(-1)}>
          <Minus size={20} />
        </button>
        <input
          type="range"
          min={0}
          max={PUNTOS_MAXIMOS}
          step={1}
          value={valor}
          onChange={(e) => poner(dePuntos(Number(e.target.value)))}
          aria-label="Mi nota, de 0 a 100"
          aria-valuetext={nota === undefined ? 'Sin nota' : textoNota(nota)}
          className={`deslizador min-w-0 flex-1 ${nota === undefined ? 'opacity-50' : ''}`}
        />
        <button className="boton-icono" aria-label="Un punto más" disabled={valor >= PUNTOS_MAXIMOS} onClick={() => mover(1)}>
          <Plus size={20} />
        </button>
      </div>
      <p className="mt-2 text-center texto-13 text-zinc-500">De 0 a 100, como la de Metacritic.</p>
    </>
  )
}
