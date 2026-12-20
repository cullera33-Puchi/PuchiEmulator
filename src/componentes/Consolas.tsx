/**
 * Dibujos propios de las consolas para la pantalla de inicio: formas genéricas inspiradas en cada
 * una, sin logotipos ni textos. El usuario puede sustituirlos por una foto suya.
 */
import type { Consola } from '../lib/sistemas'

function Cruz({ x, y, t, color }: { x: number; y: number; t: number; color: string }) {
  return (
    <g fill={color}>
      <rect x={x - t / 2} y={y - t * 1.5} width={t} height={t * 3} rx={t * 0.18} />
      <rect x={x - t * 1.5} y={y - t / 2} width={t * 3} height={t} rx={t * 0.18} />
    </g>
  )
}

function GameBoy() {
  return (
    <svg viewBox="0 0 120 190" className="h-full w-auto drop-shadow-md" aria-hidden>
      <path d="M8 4h104a6 6 0 0 1 6 6v150a26 26 0 0 1-26 26H10a6 6 0 0 1-6-6V10a6 6 0 0 1 4-6z" fill="#d4d2cd" />
      <path d="M8 4h104a6 6 0 0 1 6 6v6H4v-6a6 6 0 0 1 4-6z" fill="#c6c3bd" />
      <path d="M16 22h88a4 4 0 0 1 4 4v52a16 16 0 0 1-16 16H16a4 4 0 0 1-4-4V26a4 4 0 0 1 4-4z" fill="#5d6070" />
      <rect x="28" y="30" width="64" height="54" rx="2" fill="#8bac0f" />
      <rect x="28" y="30" width="64" height="54" rx="2" fill="url(#brillo-gb)" />
      <Cruz x={32} y={122} t={11} color="#2a2a2e" />
      <circle cx="98" cy="114" r="8.5" fill="#9c2453" />
      <circle cx="80" cy="124" r="8.5" fill="#9c2453" />
      <rect x="40" y="148" width="16" height="5" rx="2.5" fill="#8c8d94" transform="rotate(-24 48 150)" />
      <rect x="60" y="148" width="16" height="5" rx="2.5" fill="#8c8d94" transform="rotate(-24 68 150)" />
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={86 + i * 5} y="152" width="2.5" height="20" rx="1.2" fill="#b8b5ae" transform={`rotate(-30 ${87 + i * 5} 162)`} />
      ))}
      <defs>
        <linearGradient id="brillo-gb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.18" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  )
}

function GameBoyColor() {
  return (
    <svg viewBox="0 0 110 170" className="h-full w-auto drop-shadow-md" aria-hidden>
      <path d="M12 4h86a8 8 0 0 1 8 8v128c0 14-12 26-26 26H30C16 166 4 154 4 140V12a8 8 0 0 1 8-8z" fill="#6d51a3" />
      <path d="M12 4h86a8 8 0 0 1 8 8v128c0 14-12 26-26 26H30C16 166 4 154 4 140V12a8 8 0 0 1 8-8z" fill="url(#cristal)" />
      <rect x="14" y="16" width="82" height="66" rx="8" fill="#2e2e38" />
      <rect x="26" y="24" width="58" height="50" rx="2" fill="url(#pantalla-gbc)" />
      <Cruz x={30} y={110} t={10} color="#26262c" />
      <circle cx="88" cy="104" r="7.5" fill="#26262c" />
      <circle cx="72" cy="113" r="7.5" fill="#26262c" />
      <rect x="40" y="136" width="13" height="4.5" rx="2.2" fill="#26262c" />
      <rect x="58" y="136" width="13" height="4.5" rx="2.2" fill="#26262c" />
      <defs>
        <linearGradient id="cristal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="pantalla-gbc" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7fd1ff" />
          <stop offset="0.5" stopColor="#ffe07a" />
          <stop offset="1" stopColor="#ff8fb1" />
        </linearGradient>
      </defs>
    </svg>
  )
}

function GameBoyAdvance() {
  return (
    <svg viewBox="0 0 220 120" className="h-full w-auto drop-shadow-md" aria-hidden>
      <path d="M40 10h140c22 0 36 18 36 50s-14 50-36 50H40C18 110 4 92 4 60S18 10 40 10z" fill="#5247aa" />
      <path d="M40 10h140c22 0 36 18 36 50H4C4 28 18 10 40 10z" fill="#5d52b8" />
      <rect x="58" y="18" width="104" height="80" rx="9" fill="#16161c" />
      <rect x="68" y="26" width="84" height="58" rx="2" fill="url(#pantalla-gba)" />
      <Cruz x={30} y={58} t={10} color="#24242c" />
      <circle cx="194" cy="50" r="8.5" fill="#dcdce8" />
      <circle cx="178" cy="66" r="8.5" fill="#dcdce8" />
      <circle cx="30" cy="92" r="2.5" fill="#24242c" />
      <circle cx="30" cy="100" r="2.5" fill="#24242c" />
      <defs>
        <linearGradient id="pantalla-gba" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4ea8ff" />
          <stop offset="1" stopColor="#9b7bff" />
        </linearGradient>
      </defs>
    </svg>
  )
}

function SuperNintendo() {
  return (
    <svg viewBox="0 0 230 150" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Consola de sobremesa: cuerpo gris claro con la ranura del cartucho y dos interruptores */}
      <path d="M22 14h186c10 0 16 6 16 16v38c0 10-6 16-16 16H22C12 84 6 78 6 68V30c0-10 6-16 16-16z" fill="#d4d4da" />
      <path d="M6 52h218v16c0 10-6 16-16 16H22C12 84 6 78 6 68z" fill="#bebec8" />
      <rect x="62" y="22" width="106" height="20" rx="6" fill="#9f9fac" />
      <rect x="72" y="28" width="86" height="8" rx="4" fill="#6e6e7c" />
      <rect x="28" y="58" width="22" height="9" rx="4" fill="#7d6fb4" />
      <rect x="180" y="58" width="22" height="9" rx="4" fill="#7d6fb4" />
      {/* Mando con forma de hueso, cruceta y cuatro botones de colores */}
      <path d="M70 100h90c14 0 24 10 24 22s-10 22-24 22c-10 0-16-5-22-10h-46c-6 5-12 10-22 10-14 0-24-10-24-22s10-22 24-22z" fill="#cfcfd6" />
      <Cruz x={70} y={122} t={8} color="#2c2c34" />
      <circle cx="162" cy="112" r="5.5" fill="#2f62b6" />
      <circle cx="173" cy="122" r="5.5" fill="#c8282f" />
      <circle cx="162" cy="132" r="5.5" fill="#e3ac12" />
      <circle cx="151" cy="122" r="5.5" fill="#2f8c56" />
      <rect x="103" y="124" width="10" height="4" rx="2" fill="#8d8d9a" transform="rotate(-30 108 126)" />
      <rect x="118" y="124" width="10" height="4" rx="2" fill="#8d8d9a" transform="rotate(-30 123 126)" />
    </svg>
  )
}

/** PlayStation (v0.37.0): consola gris de discos, con la tapa redonda, y su mando con asas */
function PlayStation() {
  return (
    <svg viewBox="0 0 230 160" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Caja gris claro con la tapa del disco redonda y dos botones a la derecha */}
      <rect x="14" y="12" width="202" height="76" rx="10" fill="#c9c9d0" />
      <rect x="14" y="62" width="202" height="26" rx="10" fill="#b2b2ba" />
      <circle cx="78" cy="44" r="27" fill="#b8b8c0" />
      <circle cx="78" cy="44" r="21" fill="#d6d6dc" />
      <circle cx="78" cy="44" r="5" fill="#9d9da6" />
      <circle cx="160" cy="36" r="6" fill="#8e8e98" />
      <circle cx="186" cy="36" r="6" fill="#8e8e98" />
      <rect x="146" y="70" width="18" height="9" rx="3" fill="#7d7d87" />
      <rect x="172" y="70" width="18" height="9" rx="3" fill="#7d7d87" />
      {/* Mando con dos asas, cruceta y cuatro botones grises */}
      <path d="M58 104c8-6 106-6 114 0 10 8 16 24 14 36-1 8-9 12-15 7l-16-13H75l-16 13c-6 5-14 1-15-7-2-12 4-28 14-36z" fill="#b8b8c0" />
      <Cruz x={80} y={118} t={6} color="#5d5d66" />
      <circle cx="150" cy="111" r="4" fill="#5d5d66" />
      <circle cx="159" cy="119" r="4" fill="#5d5d66" />
      <circle cx="150" cy="127" r="4" fill="#5d5d66" />
      <circle cx="141" cy="119" r="4" fill="#5d5d66" />
      <rect x="106" y="116" width="8" height="4" rx="2" fill="#7d7d87" />
      <rect x="118" y="116" width="8" height="4" rx="2" fill="#7d7d87" />
    </svg>
  )
}

/**
 * PlayStation 2 (v0.59.0): caja negra de dos pisos con estrías, la bandeja del disco en el de arriba y un
 * punto azul, y el mando con asas y las dos palancas. Diseño propio
 */
function PlayStation2() {
  return (
    <svg viewBox="0 0 230 160" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Dos pisos negros, el de arriba con la bandeja del disco y el de abajo con estrías */}
      <rect x="16" y="12" width="198" height="40" rx="6" fill="#23262f" />
      <rect x="16" y="54" width="198" height="36" rx="6" fill="#171920" />
      <rect x="30" y="28" width="120" height="6" rx="3" fill="#0b0c10" />
      <circle cx="186" cy="31" r="4" fill="#3f6fd8" />
      {[62, 70, 78].map((y) => (
        <rect key={y} x="30" y={y} width="170" height="2.5" rx="1.25" fill="#2b2f3a" />
      ))}
      {/* Mando con dos asas, cruceta, cuatro botones y las dos palancas */}
      <path d="M58 104c8-6 106-6 114 0 10 8 16 24 14 36-1 8-9 12-15 7l-16-13H75l-16 13c-6 5-14 1-15-7-2-12 4-28 14-36z" fill="#2b2f3a" />
      <Cruz x={74} y={114} t={5} color="#0f1116" />
      <circle cx="152" cy="108" r="3.5" fill="#0f1116" />
      <circle cx="160" cy="115" r="3.5" fill="#0f1116" />
      <circle cx="152" cy="122" r="3.5" fill="#0f1116" />
      <circle cx="144" cy="115" r="3.5" fill="#0f1116" />
      <circle cx="98" cy="128" r="7" fill="#0f1116" />
      <circle cx="132" cy="128" r="7" fill="#0f1116" />
      <circle cx="98" cy="128" r="3.5" fill="#3a3f4d" />
      <circle cx="132" cy="128" r="3.5" fill="#3a3f4d" />
    </svg>
  )
}

/** Saturn (v0.54.0): caja gris pizarra con la tapa del disco redonda y un mando de seis botones. Diseño propio */
function Saturn() {
  return (
    <svg viewBox="0 0 230 160" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Caja ancha con la ranura del cartucho detrás, la tapa del disco en el centro y dos botones */}
      <rect x="12" y="10" width="206" height="80" rx="12" fill="#4a4f5c" />
      <rect x="12" y="64" width="206" height="26" rx="12" fill="#3b3f4a" />
      <rect x="40" y="16" width="150" height="6" rx="3" fill="#2a2e37" />
      <ellipse cx="115" cy="48" rx="40" ry="22" fill="#3b3f4a" />
      <ellipse cx="115" cy="48" rx="33" ry="17" fill="#565c6b" />
      <circle cx="115" cy="48" r="5" fill="#2a2e37" />
      <circle cx="30" cy="76" r="5" fill="#2a2e37" />
      <circle cx="200" cy="76" r="5" fill="#2a2e37" />
      {/* Mando con la cruceta, tres botones abajo y tres más pequeños encima */}
      <path d="M52 106c10-6 116-6 126 0 9 6 13 18 11 28-2 9-10 13-18 9-8-4-16-8-22-8H81c-6 0-14 4-22 8-8 4-16 0-18-9-2-10 2-22 11-28z" fill="#565c6b" />
      <Cruz x={76} y={122} t={6} color="#2a2e37" />
      <circle cx="140" cy="128" r="4.2" fill="#2a2e37" />
      <circle cx="152" cy="124" r="4.2" fill="#2a2e37" />
      <circle cx="164" cy="120" r="4.2" fill="#2a2e37" />
      <circle cx="137" cy="115" r="2.8" fill="#3b3f4a" />
      <circle cx="148" cy="111" r="2.8" fill="#3b3f4a" />
      <circle cx="159" cy="107" r="2.8" fill="#3b3f4a" />
      <rect x="108" y="122" width="14" height="4" rx="2" fill="#3b3f4a" />
    </svg>
  )
}

/** Nintendo 64 (v0.32.0): consola gris carbón con la ranura del cartucho y los cuatro puertos */
function Nintendo64() {
  return (
    <svg viewBox="0 0 230 160" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Consola de sobremesa gris carbón: ranura del cartucho en el centro y cuatro puertos delante */}
      <path d="M30 10h170c12 0 20 8 22 20l4 34c1 10-6 18-16 18H20C10 82 3 74 4 64l4-34C10 18 18 10 30 10z" fill="#4a4a52" />
      <path d="M5 54h220l1 10c1 10-6 18-16 18H20C10 82 3 74 4 64z" fill="#38383f" />
      <rect x="78" y="18" width="74" height="22" rx="6" fill="#2b2b31" />
      <rect x="88" y="25" width="54" height="8" rx="4" fill="#18181c" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={70 + i * 24} y="62" width="14" height="10" rx="3" fill="#232328" />
      ))}
      <rect x="26" y="26" width="26" height="8" rx="4" fill="#5d5d66" />
      <rect x="178" y="26" width="26" height="8" rx="4" fill="#5d5d66" />
      {/* Mando de tres asas con palanca en el centro, A azul, B verde y cuatro botones C amarillos */}
      <path d="M62 100c10-8 96-8 106 0 10 8 16 20 14 34-1 8-8 12-14 8l-12-10c-6 18-12 22-18 22s-10-6-12-20h-24c-2 14-6 20-12 20s-12-4-18-22l-12 10c-6 4-13 0-14-8-2-14 4-26 16-34z" fill="#5a5a63" />
      <Cruz x={76} y={114} t={6} color="#2b2b31" />
      <circle cx="115" cy="128" r="7" fill="#2b2b31" />
      <circle cx="115" cy="128" r="4.5" fill="#6e6e78" />
      <circle cx="148" cy="122" r="5" fill="#2f5fc4" />
      <circle cx="140" cy="113" r="4.2" fill="#2f9a52" />
      <circle cx="160" cy="104" r="3" fill="#e6b41e" />
      <circle cx="154" cy="110" r="3" fill="#e6b41e" />
      <circle cx="166" cy="110" r="3" fill="#e6b41e" />
      <circle cx="160" cy="116" r="3" fill="#e6b41e" />
    </svg>
  )
}

/**
 * GameCube: cubo índigo visto desde arriba en perspectiva, con el asa detrás, la tapa redonda del disco
 * y su mando con la A grande verde, la B roja, X e Y alrededor y la palanca C amarilla. Diseño propio
 */
function GameCube() {
  return (
    <svg viewBox="0 0 230 160" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Asa detrás del cubo */}
      <path d="M86 26V14a8 8 0 0 1 8-8h42a8 8 0 0 1 8 8v12h-8v-10h-42v10z" fill="#3a3170" />
      {/* Cubo: la cara de arriba en perspectiva con la tapa redonda y la de delante más oscura */}
      <path d="M78 22h74l12 14v4H66v-4z" fill="#5b5199" />
      <rect x="66" y="38" width="98" height="52" rx="6" fill="#4a3f8c" />
      <ellipse cx="115" cy="31" rx="24" ry="6" fill="#3a3170" />
      <ellipse cx="115" cy="31" rx="17" ry="4" fill="#6d63ad" />
      <rect x="74" y="74" width="20" height="8" rx="3" fill="#2a2357" />
      <rect x="98" y="74" width="20" height="8" rx="3" fill="#2a2357" />
      <circle cx="150" cy="50" r="4" fill="#2a2357" />
      {/* Mando con asas, palanca grande a la izquierda, cruceta pequeña debajo y la palanca C a la derecha */}
      <path d="M56 104c10-8 108-8 118 0 9 7 14 20 12 32-1 9-9 13-16 8l-14-12H86l-14 12c-7 5-15 1-16-8-2-12 1-25 10-32z" fill="#5b5199" />
      <circle cx="76" cy="114" r="7" fill="#2a2357" />
      <circle cx="76" cy="114" r="4.5" fill="#8077c2" />
      <Cruz x={94} y={130} t={4} color="#2a2357" />
      <circle cx="152" cy="116" r="6.5" fill="#2fa37a" />
      <circle cx="142" cy="125" r="3.6" fill="#c8343a" />
      <path d="M161 106c4 1 6 6 5 11l-3-1c0-3-1-6-3-7z" fill="#d8d6e8" />
      <path d="M145 106c3-4 9-5 12-3l-1 3c-3-1-6 0-8 2z" fill="#d8d6e8" />
      <circle cx="140" cy="138" r="5" fill="#2a2357" />
      <circle cx="140" cy="138" r="3" fill="#e6b41e" />
    </svg>
  )
}

/** NES (v0.23.0): caja gris de sobremesa con la franja oscura y su mando rectangular */
function NES() {
  return (
    <svg viewBox="0 0 230 150" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Consola: caja con la tapa del cartucho arriba y la franja oscura con dos botones */}
      <rect x="10" y="12" width="210" height="76" rx="6" fill="#d9d8d3" />
      <rect x="10" y="12" width="210" height="34" rx="6" fill="#cfcec8" />
      <rect x="64" y="20" width="108" height="20" rx="3" fill="#b7b6b0" />
      <rect x="10" y="56" width="210" height="10" fill="#2b2b2e" />
      <rect x="24" y="70" width="70" height="12" rx="2" fill="#2b2b2e" />
      <rect x="30" y="73" width="12" height="6" rx="1" fill="#9d9c96" />
      <rect x="48" y="73" width="12" height="6" rx="1" fill="#9d9c96" />
      <circle cx="198" cy="76" r="3" fill="#c4232b" />
      {/* Mando rectangular: cruceta, Select y Start y dos botones rojos */}
      <rect x="44" y="100" width="142" height="44" rx="5" fill="#d9d8d3" />
      <rect x="52" y="106" width="126" height="32" rx="3" fill="#2b2b2e" />
      <Cruz x={72} y={122} t={7} color="#111114" />
      <rect x="98" y="120" width="11" height="5" rx="2.5" fill="#9d9c96" />
      <rect x="114" y="120" width="11" height="5" rx="2.5" fill="#9d9c96" />
      <circle cx="146" cy="122" r="7" fill="#c4232b" />
      <circle cx="164" cy="122" r="7" fill="#c4232b" />
    </svg>
  )
}

/** Mega Drive (v0.24.0): consola negra con la tapa redonda del cartucho y su mando de tres botones */
function MegaDrive() {
  return (
    <svg viewBox="0 0 230 150" className="h-full w-auto drop-shadow-md" aria-hidden>
      <path d="M18 18h194c8 0 12 4 12 12v50c0 8-4 12-12 12H18c-8 0-12-4-12-12V30c0-8 4-12 12-12z" fill="#1b1b1e" />
      <circle cx="96" cy="50" r="30" fill="#29292e" />
      <circle cx="96" cy="50" r="21" fill="#141416" />
      <rect x="80" y="44" width="32" height="10" rx="2" fill="#38383e" />
      <rect x="150" y="34" width="56" height="5" rx="2.5" fill="#38383e" />
      <rect x="150" y="44" width="56" height="5" rx="2.5" fill="#38383e" />
      <rect x="150" y="54" width="56" height="5" rx="2.5" fill="#38383e" />
      <circle cx="30" cy="80" r="3" fill="#c4232b" />
      {/* Mando redondeado con cruceta, Start y tres botones en diagonal */}
      <path d="M60 104h110c14 0 22 9 22 20s-8 20-22 20h-26c-6 0-10-4-30-4s-24 4-30 4H60c-14 0-22-9-22-20s8-20 22-20z" fill="#1f1f23" />
      <Cruz x={66} y={124} t={7} color="#3a3a40" />
      <rect x="106" y="122" width="12" height="5" rx="2.5" fill="#b8282f" />
      <circle cx="146" cy="130" r="6" fill="#4a4a52" />
      <circle cx="160" cy="123" r="6" fill="#4a4a52" />
      <circle cx="174" cy="116" r="6" fill="#4a4a52" />
    </svg>
  )
}

/**
 * Mega CD (v0.75.0): unidad negra y plana con la tapa redonda del disco, un disco plateado a la vista y
 * una franja azul acero; delante, el mando de tres botones (diseño propio, sin logotipos)
 */
function MegaCD() {
  return (
    <svg viewBox="0 0 230 150" className="h-full w-auto drop-shadow-md" aria-hidden>
      <defs>
        <radialGradient id="mcd-disco" cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#f2f3f6" />
          <stop offset="0.55" stopColor="#b9bdc7" />
          <stop offset="1" stopColor="#8e93a0" />
        </radialGradient>
      </defs>
      <path d="M16 16h198c8 0 12 4 12 12v54c0 8-4 12-12 12H16c-8 0-12-4-12-12V28c0-8 4-12 12-12z" fill="#1b1b1e" />
      <circle cx="74" cy="55" r="34" fill="#29292e" />
      <circle cx="74" cy="55" r="27" fill="url(#mcd-disco)" />
      <circle cx="74" cy="55" r="7" fill="#29292e" />
      <circle cx="74" cy="55" r="3" fill="#141416" />
      <rect x="126" y="30" width="84" height="5" rx="2.5" fill="#38383e" />
      <rect x="126" y="40" width="84" height="5" rx="2.5" fill="#38383e" />
      <rect x="126" y="62" width="84" height="5" rx="2.5" fill="#3f5a7a" />
      <circle cx="200" cy="80" r="3" fill="#c4232b" />
      {/* Mando redondeado con cruceta, Start y tres botones en diagonal */}
      <path d="M60 104h110c14 0 22 9 22 20s-8 20-22 20h-26c-6 0-10-4-30-4s-24 4-30 4H60c-14 0-22-9-22-20s8-20 22-20z" fill="#1f1f23" />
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
    <svg viewBox="0 0 230 150" className="h-full w-auto drop-shadow-md" aria-hidden>
      <path d="M14 20h202c6 0 10 4 10 10v46c0 6-4 10-10 10H14c-6 0-10-4-10-10V30c0-6 4-10 10-10z" fill="#1b1b1e" />
      <rect x="54" y="28" width="122" height="12" rx="3" fill="#0c0c0e" />
      <rect x="4" y="58" width="222" height="3" fill="#b38a2e" />
      <circle cx="198" cy="72" r="4" fill="#3a3a40" />
      <rect x="20" y="68" width="22" height="6" rx="3" fill="#3a3a40" />
      {/* Mando de recreativa: palanca a la izquierda y A, B, C y D en arco */}
      <path d="M44 98h150c12 0 20 8 20 20v6c0 12-8 20-20 20H44c-12 0-20-8-20-20v-6c0-12 8-20 20-20z" fill="#232327" />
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

/** Master System y Game Gear juntas: la consola de sobremesa detrás y la portátil delante */
function MasterSystemYGameGear() {
  return (
    <svg viewBox="0 0 230 150" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Consola de sobremesa negra con la franja roja */}
      <path d="M14 22h150l14 14v40c0 6-4 10-10 10H14c-6 0-10-4-10-10V32c0-6 4-10 10-10z" fill="#1b1b1e" />
      <rect x="4" y="44" width="174" height="6" fill="#b8282f" />
      <rect x="30" y="28" width="90" height="10" rx="2" fill="#2e2e33" />
      {/* Portátil apaisada delante: pantalla en el centro, cruceta a la izquierda y dos botones */}
      <rect x="80" y="74" width="144" height="70" rx="22" fill="#2c2c30" />
      <rect x="122" y="84" width="60" height="48" rx="4" fill="#111114" />
      <rect x="128" y="90" width="48" height="36" rx="2" fill="#4b6f9e" />
      <Cruz x={102} y={109} t={6} color="#141416" />
      <circle cx="198" cy="114" r="6" fill="#4a4a52" />
      <circle cx="210" cy="102" r="6" fill="#4a4a52" />
    </svg>
  )
}

/** Game Boy y Game Boy Color juntas: la Color, más pequeña, delante a la derecha */
function GameBoys() {
  return (
    <span className="flex h-full items-end">
      <span className="h-full">
        <GameBoy />
      </span>
      <span className="-ml-7 h-[80%]">
        <GameBoyColor />
      </span>
    </span>
  )
}

function NintendoDS() {
  return (
    <svg viewBox="0 0 130 180" className="h-full w-auto drop-shadow-md" aria-hidden>
      {/* Portátil plegable abierta: tapa con la pantalla de arriba, bisagra y base con la táctil */}
      <rect x="10" y="4" width="110" height="82" rx="10" fill="#3a3a44" />
      <rect x="27" y="14" width="76" height="58" rx="3" fill="#121216" />
      <rect x="31" y="18" width="68" height="50" rx="1" fill="url(#ds-arriba)" />
      <rect x="14" y="84" width="102" height="8" rx="4" fill="#2a2a32" />
      <rect x="10" y="92" width="110" height="84" rx="10" fill="#45454f" />
      <rect x="35" y="100" width="60" height="46" rx="2" fill="#1a1a20" />
      <rect x="38" y="103" width="54" height="40" rx="1" fill="url(#ds-abajo)" />
      <Cruz x={21} y={118} t={6} color="#1e1e24" />
      <circle cx="109" cy="110" r="3.6" fill="#d6d6de" />
      <circle cx="116" cy="118" r="3.6" fill="#d6d6de" />
      <circle cx="109" cy="126" r="3.6" fill="#d6d6de" />
      <circle cx="102" cy="118" r="3.6" fill="#d6d6de" />
      <rect x="55" y="155" width="20" height="4" rx="2" fill="#2a2a32" />
      <defs>
        <linearGradient id="ds-arriba" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5ac8fa" />
          <stop offset="1" stopColor="#5856d6" />
        </linearGradient>
        <linearGradient id="ds-abajo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a2e3b4" />
          <stop offset="1" stopColor="#34c759" />
        </linearGradient>
      </defs>
    </svg>
  )
}

export function DibujoConsola({ consola }: { consola: Consola }) {
  if (consola === 'n64') return <Nintendo64 />
  if (consola === 'gc') return <GameCube />
  if (consola === 'psx') return <PlayStation />
  if (consola === 'ps2') return <PlayStation2 />
  if (consola === 'nds') return <NintendoDS />
  if (consola === 'snes') return <SuperNintendo />
  if (consola === 'nes') return <NES />
  if (consola === 'md') return <MegaDrive />
  if (consola === 'mcd') return <MegaCD />
  if (consola === 'sms') return <MasterSystemYGameGear />
  if (consola === 'gba') return <GameBoyAdvance />
  if (consola === 'neogeo') return <NeoGeo />
  if (consola === 'saturn') return <Saturn />
  return <GameBoys />
}
