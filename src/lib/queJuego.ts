/**
 * «¿A qué juego ahora?» (v0.229.0, aprobado por el usuario): propone juegos según lo que está a medias, el plan, el tiempo que hay y si
 * se tiene el mando a mano, y dice por qué. Son funciones puras: quien llama da los datos y los que se han pasado.
 */
import type { DatosCritica, Juego } from './almacen'
import { horasDe } from './critica'
import type { SesionJuego } from './estadisticas'
import { esFinal } from './notaJuego'
import type { PlanAno, RatoSuelto } from './plan'
import type { Sistema } from './sistemas'

export type Rato = 'corto' | 'medio' | 'largo'
export const RATOS: [Rato, string][] = [
  ['corto', 'Un rato'],
  ['medio', 'Una hora'],
  ['largo', 'Sin prisa'],
]
/** Horas de cada uno, para saber si da para acabar un juego */
const HORAS_RATO: Record<Rato, number> = { corto: 0.5, medio: 1, largo: 3 }

const DIA = 86_400_000
const HORA = 3_600_000

/** Con los botones de la pantalla van cómodos aunque nadie haya dicho cómo de fácil es cada uno */
const COMODAS: readonly Sistema[] = ['gb', 'gbc', 'gba', 'nes', 'snes', 'nds', 'md', 'sms', 'gg', 'psp']

export interface DatosQueJuego {
  juegos: Juego[]
  sesiones: SesionJuego[]
  critica: Map<string, DatosCritica>
  plan?: PlanAno
  sueltos?: RatoSuelto[]
  rato: Rato
  /** Con el mando a mano; en el ordenador, siempre */
  mando: boolean
  ahora: number
}

export interface Propuesta {
  juego: Juego
  /** De más a menos importante; como mucho tres */
  razones: string[]
  puntos: number
}

const haceCuanto = (ms: number): string => {
  const d = Math.floor(ms / DIA)
  if (d >= 60) return `hace ${Math.round(d / 30)} meses`
  if (d >= 14) return `hace ${Math.floor(d / 7)} semanas`
  return `hace ${d} días`
}

/** Todos los que se pueden proponer, del mejor al peor */
export function proponer({ juegos, sesiones, critica, plan, sueltos = [], rato, mando, ahora }: DatosQueJuego): Propuesta[] {
  const jugado = new Map<string, number>()
  for (const s of sesiones) jugado.set(s.juegoId, (jugado.get(s.juegoId) ?? 0) + s.ms)
  const mes = plan?.meses.find((m) => m.estado === 'en curso')
  const delMes = new Map((mes?.partes ?? []).map((x) => [x.juego.p.id, x]))
  const deRatos = new Set(sueltos.map((r) => r.p.id))
  return juegos
    .flatMap((juego): Propuesta[] => {
      const suelto = deRatos.has(juego.id)
      // Uno acabado solo vuelve si está en el plan o en los ratos sueltos: se ha puesto para volver a jugarlo
      if (esFinal(juego.estado) && !suelto && !delMes.has(juego.id)) return []
      const c = critica.get(juego.id)
      if (!mando && (c?.tactil ?? 3) <= 2) return []
      const r: [number, string][] = []
      const horas = (jugado.get(juego.id) ?? 0) / HORA
      const parte = delMes.get(juego.id)
      const lejos = juego.ultimaVez ? ahora - juego.ultimaVez : Infinity
      if (juego.estado === 'jugando') {
        if (lejos < 10 * DIA) r.push([45, 'Lo estás jugando'])
        else r.push([38, lejos === Infinity ? 'Lo tienes en «Jugando»' : `Lo dejaste a medias ${haceCuanto(lejos)}`])
      }
      if (parte) {
        const m = mes?.marcha?.juegos.get(parte.juego.p.clave)
        const tarde = m ? m.tocaban - m.jugadas : 0
        r.push([34 + Math.min(10, Math.max(0, tarde) * 2), tarde >= 2 ? `En el plan de este mes, y vas ${Math.round(tarde)} h por detrás` : 'Te toca este mes en el plan'])
      }
      const faltan = parte?.juego.faltan ?? (juego.estado === 'jugando' && horasDe(c) !== undefined ? horasDe(c)! - horas : undefined)
      if (faltan !== undefined && faltan > 0 && horas > 0 && faltan <= HORAS_RATO[rato]) r.push([22, 'Hoy lo puedes terminar'])
      if (suelto) r.push([rato === 'corto' ? 34 : rato === 'medio' ? 18 : 6, 'De tus ratos sueltos'])
      else if (rato === 'corto' && !horas) r.push([-12, ''])
      if (rato === 'largo' && !horas && (c?.nota ?? 0) >= 85) r.push([16, 'Con tiempo para empezarlo bien'])
      const dura = horasDe(c)
      if (rato !== 'largo' && !horas && dura !== undefined && dura <= 6) r.push([12, `Es corto: ${Math.max(1, Math.round(dura))} h`])
      if (!mando) {
        if (c?.tactil) r.push([(c.tactil - 3) * 9 + 4, c.tactil >= 4 ? 'Va bien sin mando' : ''])
        else r.push(COMODAS.includes(juego.sistema) ? [6, ''] : [-22, ''])
      }
      if (c?.nota !== undefined) r.push([(c.nota - 70) / 3, c.nota >= 90 ? `${c.estimada ? 'Cerca de ' : ''}${c.nota} en Metacritic` : ''])
      if ((c?.impacto ?? 0) >= 4) r.push([3, ''])
      if (juego.favorito) r.push([6, 'De tus favoritos'])
      // El que se acaba de jugar un buen rato cede un poco el sitio a los demás
      if (lejos < 3 * HORA) r.push([-10, ''])
      const puntos = r.reduce((n, [x]) => n + x, 0)
      const razones = r
        .filter(([x, t]) => x > 0 && t)
        .sort((a, b) => b[0] - a[0])
        .slice(0, 3)
        .map(([, t]) => t)
      if (!razones.length) razones.push(horas ? 'Lo probaste y no has seguido' : 'Aún no lo has probado')
      return [{ juego, razones, puntos }]
    })
    .sort((a, b) => b.puntos - a.puntos || (b.juego.ultimaVez ?? 0) - (a.juego.ultimaVez ?? 0) || a.juego.nombre.localeCompare(b.juego.nombre, 'es', { numeric: true }))
}

/** Cuánto hace que no se juega a un juego para que al abrirlo se recuerde por dónde se iba */
export const MS_OLVIDADO = 14 * DIA
/** «Hace 5 semanas que no juegas» */
export const textoOlvidado = (ultimaVez: number, ahora: number): string => {
  const t = haceCuanto(ahora - ultimaVez)
  return t.charAt(0).toUpperCase() + t.slice(1)
}
