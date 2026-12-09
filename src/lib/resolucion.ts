/**
 * Resolución interna de Nintendo 64 y PlayStation (v0.50.0, petición del usuario).
 *
 * - Nintendo 64: GLideN64 dibuja con la tarjeta gráfica a la medida que se le pide (acepta cualquier
 *   «ancho x alto»); la de la consola es 320 x 240. Hasta la v0.49 había «normal» (x1) y «alta» (x2,
 *   la de por defecto); se siguen leyendo.
 * - PlayStation: el dibujo de PCSX ReARMed (psx_gpu) solo sabe dibujar al doble (`neon_enhancement`), y
 *   solo lo hace en las escenas en 3D a la resolución normal de la consola: el 2D y los juegos que ya
 *   van a 480 líneas se quedan igual. Es por software: cuesta en el procesador, no en la tarjeta gráfica.
 */
export const FACTORES_N64 = ['1', '1.25', '1.5', '2', '3'] as const
export type FactorN64 = (typeof FACTORES_N64)[number]
/** Lo que se guarda: un factor o, de antes de la v0.50.0, «alta» (x2) y «normal» (x1) */
export type ResolucionN64 = FactorN64 | 'alta' | 'normal'

export const FACTORES_PSX = ['1', '2'] as const
export type ResolucionPsx = (typeof FACTORES_PSX)[number]

/** El factor de lo guardado (lo que no se reconoce, x2, el de por defecto) */
export function factorN64(v: ResolucionN64 | string | undefined): FactorN64 {
  if (v === 'normal') return '1'
  if (v === 'alta' || v === undefined) return '2'
  return (FACTORES_N64 as readonly string[]).includes(v) ? (v as FactorN64) : '2'
}

/** «ancho x alto» con el que dibuja la N64, para la opción del núcleo y el lienzo */
export function medidaN64(v: ResolucionN64 | string | undefined): string {
  const f = Number(factorN64(v))
  return `${Math.round(320 * f)}x${Math.round(240 * f)}`
}

/** Opción del núcleo de PlayStation para la resolución */
export function opcionesPsx(v: ResolucionPsx | string | undefined): Record<string, string> {
  return { pcsx_rearmed_neon_enhancement_enable: v === '2' ? 'enabled' : 'disabled' }
}

/** «x1,25» para la pantalla */
export const etiquetaFactor = (f: string) => `x${f.replace('.', ',')}`
