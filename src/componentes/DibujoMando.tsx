/**
 * El mando dibujado (v0.95.0): un mando de los que se enganchan a los lados del iPhone, diseño propio, sin marcas. Lo que
 * se pulsa se ilumina y las palancas se mueven con las de verdad; `elegido` queda marcado.
 */
import { useEffect, useState } from 'react'
import { pulsadosMando } from '../emulador/botones'
import { leerAjustes } from '../lib/ajustes'
import type { ModeloMando } from '../lib/mandoFisico'

export interface EstadoMando {
  /** Botones estándar pulsados, como bits (`pulsadosMando`) */
  pulsados: number
  /** x e y de la palanca izquierda y de la derecha */
  ejes: [number, number, number, number]
  hay: boolean
}

const SUELTO: EstadoMando = { pulsados: 0, ejes: [0, 0, 0, 0], hay: false }

/** Lo que se está haciendo en el mando, en cada refresco de la pantalla */
export function useEstadoMando(): EstadoMando {
  const [estado, setEstado] = useState(SUELTO)
  useEffect(() => {
    let peticion = 0
    const mirar = () => {
      peticion = requestAnimationFrame(mirar)
      const tabla = leerAjustes().mandoFisico?.tabla
      let pulsados = 0
      let hay = false
      const ejes: EstadoMando['ejes'] = [0, 0, 0, 0]
      try {
        for (const m of navigator.getGamepads?.() ?? []) {
          if (!m) continue
          hay = true
          pulsados |= pulsadosMando(m, tabla)
          for (let i = 0; i < 4; i++) if (Math.abs(m.axes[i] ?? 0) > Math.abs(ejes[i])) ejes[i] = Math.round((m.axes[i] ?? 0) * 50) / 50
        }
      } catch {
        // sin mandos
      }
      setEstado((v) => (v.pulsados === pulsados && v.hay === hay && v.ejes.every((e, i) => e === ejes[i]) ? v : { pulsados, ejes, hay }))
    }
    peticion = requestAnimationFrame(mirar)
    return () => cancelAnimationFrame(peticion)
  }, [])
  return estado
}

const LETRAS: Record<ModeloMando['letras'], string[]> = { xbox: ['A', 'B', 'X', 'Y'], playstation: ['✕', '○', '□', '△'], nintendo: ['B', 'A', 'Y', 'X'] }

/** Centro de cada botón de la derecha: abajo, derecha, izquierda y arriba */
const CUATRO: [number, number][] = [
  [361, 88],
  [379, 70],
  [343, 70],
  [361, 52],
]

export function DibujoMando({ letras, estado, elegido, className }: { letras: ModeloMando['letras']; estado?: EstadoMando; elegido?: number | null; className?: string }) {
  const { pulsados, ejes } = estado ?? SUELTO
  const clase = (i: number) => `pieza ${pulsados & (1 << i) ? 'pulsada' : ''} ${elegido === i ? 'elegida' : ''}`
  const palanca = (x: number, y: number, lado: 0 | 1) => (
    <g>
      <circle cx={x} cy={y} r={20} className="hueco" />
      <circle cx={x + ejes[lado * 2] * 7} cy={y + ejes[lado * 2 + 1] * 7} r={13.5} className={clase(lado ? 11 : 10)} />
    </g>
  )
  return (
    <svg viewBox="0 0 420 190" className={`dibujo-mando ${className ?? ''}`} aria-hidden>
      {/* El iPhone, en medio */}
      <rect x={88} y={26} width={244} height={122} rx={20} className="iphone" />
      <rect x={95} y={33} width={230} height={108} rx={14} className="pantalla" />
      {/* Gatillos y botones de hombro */}
      <path d="M22 24 Q24 6 44 6 H78 V20 H40 Q30 20 22 24Z" className={clase(6)} />
      <path d="M398 24 Q396 6 376 6 H342 V20 H380 Q390 20 398 24Z" className={clase(7)} />
      <rect x={24} y={21} width={62} height={11} rx={5} className={clase(4)} />
      <rect x={334} y={21} width={62} height={11} rx={5} className={clase(5)} />
      {/* Los dos lados */}
      <path d="M44 30 H88 Q94 30 94 36 V148 Q94 156 86 158 Q66 163 58 176 Q50 186 36 182 Q18 176 14 140 Q8 96 14 58 Q18 30 44 30Z" className="lado" />
      <path d="M376 30 H332 Q326 30 326 36 V148 Q326 156 334 158 Q354 163 362 176 Q370 186 384 182 Q402 176 406 140 Q412 96 406 58 Q402 30 376 30Z" className="lado" />
      {palanca(54, 68, 0)}
      {palanca(362, 128, 1)}
      {/* Cruceta */}
      <path d="M48 108 h12 v12 h12 v12 h-12 v12 h-12 v-12 h-12 v-12 h12z" className="hueco" />
      <rect x={49} y={109} width={10} height={13} rx={2.5} className={clase(12)} />
      <rect x={49} y={130} width={10} height={13} rx={2.5} className={clase(13)} />
      <rect x={37} y={121} width={13} height={10} rx={2.5} className={clase(14)} />
      <rect x={58} y={121} width={13} height={10} rx={2.5} className={clase(15)} />
      {/* Los cuatro botones */}
      {CUATRO.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={10} className={clase(i)} />
          <text x={x} y={y + 4} className={pulsados & (1 << i) || elegido === i ? 'letra encendida' : 'letra'}>
            {LETRAS[letras][i]}
          </text>
        </g>
      ))}
      {/* Select y Start */}
      <circle cx={82} cy={44} r={4.5} className={clase(8)} />
      <circle cx={338} cy={44} r={4.5} className={clase(9)} />
    </svg>
  )
}
