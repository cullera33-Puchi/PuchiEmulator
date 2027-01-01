/**
 * Las consolas en la pantalla de inicio. Desde la v0.81.3, con los iconos que eligió el usuario
 * (tema Systematic de RetroArch, de baxysquare y colaboradores, CC BY 4.0; en `public/consolas`, sin
 * logotipos ni textos, con el borde en gris para el tema claro). Las que no tienen icono en ese tema
 * (Mega CD y Neo Geo) siguen con los dibujos propios de aquí, formas genéricas inspiradas en cada una,
 * con el mismo borde gris.
 * El usuario puede sustituir cualquiera por una foto suya.
 */
import { Gamepad2 } from 'lucide-react'
import { CONSOLAS_APP, CONSOLAS_ORDENADOR } from '../lib/sistemas'
import type { Consola } from '../lib/sistemas'

/** Iconos de cada consola de la app; dos en las que juntan dos consolas (la segunda, delante) */
export const ICONOS_CONSOLA: Partial<Record<Consola, readonly string[]>> = {
  gb: ['gb', 'gbc'],
  gba: ['gba'],
  nes: ['nes'],
  snes: ['snes'],
  n64: ['n64'],
  gc: ['gc'],
  nds: ['nds'],
  md: ['md'],
  sms: ['sms', 'gg'],
  saturn: ['saturn'],
  dc: ['dc'],
  psx: ['psx'],
  ps2: ['ps2'],
  psp: ['psp'],
  vita: ['vita'],
  n3ds: ['n3ds'],
}

function Icono({ nombre, className }: { nombre: string; className: string }) {
  // Decodificado al pintarlo, como las fotos del inicio (v0.37.3): si no, iOS lo repinta al volver
  return <img src={`${import.meta.env.BASE_URL}consolas/${nombre}.png`} alt="" decoding="sync" draggable={false} data-icono-consola={nombre} className={`min-w-0 object-contain ${className}`} />
}

function IconosConsola({ nombres }: { nombres: readonly string[] }) {
  if (nombres.length === 1) return <Icono nombre={nombres[0]} className="h-full w-auto max-w-full" />
  // Dos consolas juntas: la primera detrás, arriba a la izquierda, y la segunda delante, abajo a la derecha
  const apaisadas = nombres[0] === 'sms'
  return (
    <span className="flex h-full max-w-full items-end">
      <Icono nombre={nombres[0]} className={apaisadas ? 'h-[72%] w-auto self-start' : 'h-full w-auto'} />
      <Icono nombre={nombres[1]} className={apaisadas ? '-ml-12 h-[62%] w-auto' : '-ml-2 h-[74%] w-auto'} />
    </span>
  )
}

function Cruz({ x, y, t, color }: { x: number; y: number; t: number; color: string }) {
  return (
    <g fill={color}>
      <rect x={x - t / 2} y={y - t * 1.5} width={t} height={t * 3} rx={t * 0.18} />
      <rect x={x - t * 1.5} y={y - t / 2} width={t * 3} height={t} rx={t * 0.18} />
    </g>
  )
}

/**
 * Mega CD (v0.75.0): unidad negra y plana con la tapa redonda del disco, un disco plateado a la vista y
 * una franja azul acero; delante, el mando de tres botones (diseño propio, sin logotipos)
 */
function MegaCD() {
  return (
    <svg viewBox="-5 -5 240 160" className="h-full w-auto" aria-hidden>
      <defs>
        <radialGradient id="mcd-disco" cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#f2f3f6" />
          <stop offset="0.55" stopColor="#b9bdc7" />
          <stop offset="1" stopColor="#8e93a0" />
        </radialGradient>
      </defs>
      <path d="M16 16h198c8 0 12 4 12 12v54c0 8-4 12-12 12H16c-8 0-12-4-12-12V28c0-8 4-12 12-12z" fill="#1b1b1e" stroke="#808080" strokeWidth={9} strokeLinejoin="round" paintOrder="stroke" />
      <circle cx="74" cy="55" r="34" fill="#29292e" />
      <circle cx="74" cy="55" r="27" fill="url(#mcd-disco)" />
      <circle cx="74" cy="55" r="7" fill="#29292e" />
      <circle cx="74" cy="55" r="3" fill="#141416" />
      <rect x="126" y="30" width="84" height="5" rx="2.5" fill="#38383e" />
      <rect x="126" y="40" width="84" height="5" rx="2.5" fill="#38383e" />
      <rect x="126" y="62" width="84" height="5" rx="2.5" fill="#3f5a7a" />
      <circle cx="200" cy="80" r="3" fill="#c4232b" />
      {/* Mando redondeado con cruceta, Start y tres botones en diagonal */}
      <path d="M60 104h110c14 0 22 9 22 20s-8 20-22 20h-26c-6 0-10-4-30-4s-24 4-30 4H60c-14 0-22-9-22-20s8-20 22-20z" fill="#1f1f23" stroke="#808080" strokeWidth={9} strokeLinejoin="round" paintOrder="stroke" />
      <Cruz x={66} y={124} t={7} color="#3a3a40" />
      <rect x="106" y="122" width="12" height="5" rx="2.5" fill="#3f5a7a" />
      <circle cx="146" cy="130" r="6" fill="#4a4a52" />
      <circle cx="160" cy="123" r="6" fill="#4a4a52" />
      <circle cx="174" cy="116" r="6" fill="#4a4a52" />
    </svg>
  )
}

/**
 * Neo Geo (v0.53.0): consola de sobremesa ancha y negra con la ranura del cartucho, y delante el mando de
 * recreativa, con la palanca y los cuatro botones de colores en arco (diseño propio, sin logotipos)
 */
function NeoGeo() {
  return (
    <svg viewBox="-5 -5 240 160" className="h-full w-auto" aria-hidden>
      <path d="M14 20h202c6 0 10 4 10 10v46c0 6-4 10-10 10H14c-6 0-10-4-10-10V30c0-6 4-10 10-10z" fill="#1b1b1e" stroke="#808080" strokeWidth={9} strokeLinejoin="round" paintOrder="stroke" />
      <rect x="54" y="28" width="122" height="12" rx="3" fill="#0c0c0e" />
      <rect x="4" y="58" width="222" height="3" fill="#b38a2e" />
      <circle cx="198" cy="72" r="4" fill="#3a3a40" />
      <rect x="20" y="68" width="22" height="6" rx="3" fill="#3a3a40" />
      {/* Mando de recreativa: palanca a la izquierda y A, B, C y D en arco */}
      <path d="M44 98h150c12 0 20 8 20 20v6c0 12-8 20-20 20H44c-12 0-20-8-20-20v-6c0-12 8-20 20-20z" fill="#232327" stroke="#808080" strokeWidth={9} strokeLinejoin="round" paintOrder="stroke" />
      <circle cx="66" cy="121" r="13" fill="#141416" />
      <rect x="63" y="104" width="6" height="17" rx="3" fill="#4a4a52" />
      <circle cx="66" cy="102" r="7" fill="#c4232b" />
      <circle cx="122" cy="128" r="7.5" fill="#c8282f" />
      <circle cx="142" cy="121" r="7.5" fill="#d99d0e" />
      <circle cx="162" cy="117" r="7.5" fill="#2f8c56" />
      <circle cx="182" cy="116" r="7.5" fill="#2f62b6" />
    </svg>
  )
}

export function DibujoConsola({ consola }: { consola: Consola }) {
  const iconos = ICONOS_CONSOLA[consola]
  if (iconos) return <IconosConsola nombres={iconos} />
  if (consola === 'mcd') return <MegaCD />
  // Las del ordenador (v0.222.0), sin dibujo propio por ahora
  if ((CONSOLAS_ORDENADOR as readonly string[]).includes(consola)) return <Gamepad2 className="h-full w-auto max-w-full" strokeWidth={1.25} style={{ color: CONSOLAS_APP[consola].color }} aria-hidden />
  return <NeoGeo />
}
