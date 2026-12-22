/**
 * Barra de ayuda del mando (v0.95.0): abajo, lo que hace cada botón ahora mismo, con las letras del mando que se usa.
 * Solo con el mando en uso; un toque en la pantalla la quita. No recoge toques.
 */
import { createPortal } from 'react-dom'
import { useAjustes } from '../lib/ajustes'
import { aceptaAbajo, modeloDe, type ModeloMando } from '../lib/mandoFisico'
import { useUsoMando, type BotonAyuda } from '../lib/usoMando'

type Letras = ModeloMando['letras']

/** Un botón del mando dibujado: por su número en la distribución estándar */
export function Glifo({ boton, letras, className = '' }: { boton: number; letras: Letras; className?: string }) {
  const texto = TEXTO[letras][boton] ?? COMUN[boton] ?? String(boton)
  if (boton < 4) return <span className={`glifo-mando redondo ${className}`}>{texto}</span>
  return <span className={`glifo-mando ${className}`}>{texto}</span>
}

const TEXTO: Record<Letras, Record<number, string>> = {
  xbox: { 0: 'A', 1: 'B', 2: 'X', 3: 'Y' },
  playstation: { 0: '✕', 1: '○', 2: '□', 3: '△' },
  nintendo: { 0: 'B', 1: 'A', 2: 'Y', 3: 'X' },
}
const COMUN: Record<number, string> = { 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Select', 9: 'Start', 10: 'L3', 11: 'R3' }

export function AyudaMando() {
  const { enUso, ayuda } = useUsoMando()
  const a = useAjustes()
  if (!enUso || !ayuda.length) return null
  const { letras } = modeloDe(a.mandoFisico?.modelo)
  const abajo = aceptaAbajo(a.mandoFisico)
  const glifos: Record<BotonAyuda, number[]> = { aceptar: [abajo ? 0 : 1], volver: [abajo ? 1 : 0], opciones: [2], favorito: [3], hombros: [4, 5], cruceta: [14, 15], empezar: [9] }
  return createPortal(
    <div className="ayuda-mando" data-testid="ayuda-mando" aria-hidden>
      <div className="tira">
      {ayuda.map(({ boton, texto }) => (
        <span key={boton} className="flex shrink-0 items-center gap-1.5">
          {boton === 'cruceta' ? <span className="glifo-mando">◀ ▶</span> : glifos[boton].map((i) => <Glifo key={i} boton={i} letras={letras} />)}
          <span>{texto}</span>
        </span>
      ))}
      </div>
    </div>,
    document.body,
  )
}
