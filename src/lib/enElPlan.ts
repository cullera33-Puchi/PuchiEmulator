/** Poner y quitar juegos del plan de un año (v0.207.0). Las cuentas, en `plan.ts`; aquí, lo que se guarda. */
import { borrarCaratulaSiEs, guardarCaratulaSiFalta, leerCaratula, leerCritica, listarFuera, listarJuegos, listarPlan, ponerCritica, ponerFuera, ponerPlan, type Juego, type JuegoFuera, type JuegoPlan } from './almacen'
import { cambiarEstado } from './diario'
import { horasDelMes, idNuevo, MAXIMO_NOMBRE } from './fuera'
import { esFinal } from './notaJuego'
import { anoDelPlan, clavePlan, paraElPlan, ratosDelAnterior, siguienteOrden, type Previsto } from './plan'
import { registrar } from './registro'
import { SISTEMAS, type Sistema } from './sistemas'

export interface ParaPlan {
  id: string
  nombre: string
  sistema?: Sistema
  plataforma?: string
  estado?: Juego['estado']
}

/** Los pone al final del plan de ese año, en el orden en que vienen. Devuelve cómo quitarlos */
export async function anadirAlPlan(juegos: ParaPlan[], ano: number, ahora = Date.now(), suelto = false): Promise<() => Promise<void>> {
  const [plan, deFuera] = await Promise.all([listarPlan(), listarFuera()])
  const ya = new Set(plan.map((p) => p.clave))
  let orden = siguienteOrden(plan, ano)
  const nuevos = juegos
    .filter((j) => !ya.has(clavePlan(ano, j.id)))
    .map((j): JuegoPlan => {
      const suyo = deFuera.find((x) => x.id === j.id)
      return { ...paraElPlan({ ...j, acabado: esFinal(j.estado) }, ano, orden++, ahora), ...(suyo ? { llevaba: suyo.horas ?? 0 } : {}), ...(suelto ? { suelto: true as const } : {}) }
    })
  // De los de fuera solo se sabe el total: en los ratos sueltos de otro año, lo que se juegue desde ahora ya no cuenta (v0.233.0)
  const eran = ano > new Date(ahora).getFullYear() ? [] : plan.filter((p) => p.suelto && p.ano < ano && p.hasta === undefined && nuevos.some((n) => n.id === p.id && n.llevaba !== undefined))
  await ponerPlan([...nuevos, ...eran.map((p) => ({ ...p, hasta: nuevos.find((n) => n.id === p.id)!.llevaba, cambiado: ahora }))])
  registrar('info', 'Juegos añadidos al plan', { ano, cuantos: nuevos.length, suelto, deFuera: nuevos.filter((p) => !p.sistema).length })
  return () => ponerPlan(eran, nuevos.map((p) => p.clave))
}

/** Uno que no está en ninguna lista: entra en los pendientes de fuera y en el plan */
export async function crearParaPlan(nombre: string, ano: number, ahora = Date.now(), suelto = false): Promise<JuegoFuera> {
  const j: JuegoFuera = { id: idNuevo(), nombre: nombre.trim().slice(0, MAXIMO_NOMBRE), estado: 'pendiente', anadido: ahora, cambiado: ahora }
  await ponerFuera([j])
  await anadirAlPlan([j], ano, ahora, suelto)
  return j
}

/**
 * Lo marca como terminado: en su ficha y en el diario o, si ya estaba terminado de antes, solo en el plan. Devuelve cómo deshacerlo.
 */
export async function terminarDelPlan({ p }: Previsto, juego: Juego | undefined, fuera: JuegoFuera | undefined, ahora = Date.now()): Promise<() => Promise<void>> {
  registrar('info', 'Juego del plan terminado', { otraVez: !!p.otraVez })
  if (p.otraVez || (!juego && !fuera)) {
    await ponerPlan([{ ...p, hecho: ahora, cambiado: ahora }])
    return () => ponerPlan([p])
  }
  if (fuera) {
    await ponerFuera([{ ...fuera, estado: 'terminado', fecha: ahora, precision: undefined, cambiado: ahora }])
    return () => ponerFuera([fuera])
  }
  await cambiarEstado(juego!.id, 'terminado', ahora)
  return async () => void (await cambiarEstado(juego!.id, juego!.estado ?? (juego!.ultimaVez ? 'probando' : 'pendiente')))
}

export async function guardarDelPlan(p: JuegoPlan, cambio: Partial<JuegoPlan>): Promise<void> {
  // Sobre lo guardado y no sobre lo que hay en la pantalla: dos cambios seguidos se pisarían
  const actual = (await listarPlan()).find((x) => x.clave === p.clave)
  if (actual) await ponerPlan([{ ...actual, ...cambio, cambiado: Date.now() }])
}

/** De ratos sueltos al plan, al final de la lista, o al revés (v0.214.0). Devuelve cómo dejarlo como estaba */
export async function cambiarASuelto(p: JuegoPlan, suelto: boolean, ahora = Date.now()): Promise<() => Promise<void>> {
  const [plan, deFuera] = await Promise.all([listarPlan(), listarFuera()])
  // Los que se pusieron antes de la v0.214.0 no dicen cuántas horas llevaban: las de ahora, sin las de este mes
  const suyo = p.llevaba === undefined ? deFuera.find((j) => j.id === p.id) : undefined
  const llevaba = suyo ? { llevaba: (suyo.horas ?? 0) - horasDelMes(suyo, ahora) } : {}
  // Al volver a jugar uno, las horas de la otra vez no cuentan en el plan
  await guardarDelPlan(p, suelto ? { suelto: true, mes: undefined, ...llevaba } : { suelto: undefined, orden: siguienteOrden(plan, p.ano), entra: ahora, ...(p.otraVez ? { horasFuera: undefined } : {}) })
  registrar('info', 'Juego del plan cambiado de sitio', { suelto })
  return () => guardarDelPlan(p, { suelto: p.suelto, mes: p.mes, orden: p.orden, llevaba: p.llevaba, entra: p.entra, horasFuera: p.horasFuera })
}

/** Sigue en `ano` con los de ratos sueltos del anterior (v0.233.0). Devuelve cómo dejarlo como estaba */
export async function seguirConRatos(ano: number, ahora = Date.now()): Promise<() => Promise<void>> {
  const [plan, juegos, fuera] = await Promise.all([listarPlan(), listarJuegos(), listarFuera()])
  const { poner, antes } = ratosDelAnterior({ plan, ano, juegos, fuera, ahora })
  await ponerPlan([...poner, ...antes])
  registrar('info', 'Ratos sueltos del año anterior', { ano, cuantos: poner.length })
  const eran = plan.filter((p) => antes.some((x) => x.clave === p.clave))
  return () => ponerPlan(eran, poner.map((p) => p.clave))
}

const mismoDia = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

/**
 * Guarda la ficha de uno de fuera. Las horas que se ponen el día que se añade son las de antes (`conHorasPuestas`): si entró en el
 * plan ese mismo día, también allí (v0.218.0).
 */
export async function guardarDeFuera(j: JuegoFuera, ahora = Date.now()): Promise<void> {
  await ponerFuera([j])
  if (!mismoDia(j.anadido, ahora)) return
  const llevaba = j.horas ?? 0
  const suyos = (await listarPlan()).filter((p) => p.id === j.id && mismoDia(p.anadido, ahora) && p.llevaba !== llevaba)
  if (suyos.length) await ponerPlan(suyos.map((p) => ({ ...p, llevaba, cambiado: ahora })))
}

/** El año que se ofrece fuera del plan, y si el juego ya está en él */
export async function sitioEnElPlan(id: string, ahora = Date.now()): Promise<{ ano: number; esta: boolean; suelto?: boolean }> {
  const plan = await listarPlan()
  const ano = anoDelPlan(plan, ahora)
  const suyo = plan.find((p) => p.clave === clavePlan(ano, id))
  return { ano, esta: !!suyo, suelto: suyo?.suelto }
}

/** Juegos de la app apuntados también fuera (v0.207.0, pedido por el usuario): lo que se jugó en la consola de verdad o en otra plataforma */
export async function apuntarFuera(juegos: ParaPlan[], plataforma: string | undefined, estado: JuegoFuera['estado'], ahora = Date.now()): Promise<{ puestos: JuegoFuera[]; deshacer: () => Promise<void> }> {
  const puestos = juegos.map((j): JuegoFuera => {
    const suya = plataforma ?? (j.sistema && SISTEMAS[j.sistema].nombre)
    return { id: idNuevo(), nombre: j.nombre.slice(0, MAXIMO_NOMBRE), ...(suya ? { plataforma: suya } : {}), estado, tambienEnApp: true, anadido: ahora, cambiado: ahora }
  })
  await ponerFuera(puestos)
  const quitarCopias: (() => Promise<unknown>)[] = []
  for (const [i, j] of juegos.entries()) {
    // Su carátula y lo que dura, los mismos que en la app
    const [caratula, critica] = await Promise.all([leerCaratula(j.id), leerCritica(j.id)])
    const { id } = puestos[i]
    if (caratula && (await guardarCaratulaSiFalta({ ...caratula, id }))) quitarCopias.push(() => borrarCaratulaSiEs(id, caratula.fecha))
    if (critica) {
      await ponerCritica([{ ...critica, id }])
      quitarCopias.push(() => ponerCritica([], [id]))
    }
  }
  registrar('info', 'Juegos de la app apuntados también fuera', { cuantos: puestos.length, estado })
  return {
    puestos,
    deshacer: async () => {
      await ponerFuera([], puestos.map((j) => j.id))
      for (const q of quitarCopias) await q()
    },
  }
}
