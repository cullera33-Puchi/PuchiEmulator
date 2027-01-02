/**
 * Pendientes de fuera que ya están en la app (v0.201.0, pedido por el usuario): al añadir un juego que tenía apuntado como
 * pendiente fuera de la app, sale solo de esa lista. Solo sin preguntar si es el mismo nombre y no estaba apuntado en otra
 * plataforma: un «Resident Evil 4» pendiente en PlayStation 5 no es el de GameCube, y eso lo decide el usuario. Lo que está
 * jugando, terminado o abandonado fuera no se toca nunca.
 */
import { soloAqui } from './borrados'
import { guardarNota, leerCritica, leerNota, listarDiario, listarFuera, listarPlan, ponerCritica, ponerFuera, ponerPlan, type Juego, type JuegoFuera } from './almacen'
import { palabras } from './caratulas'
import { clavePlan, textoHorasPlan } from './plan'
import { registrar } from './registro'
import { CONSOLAS_APP, consolaDe, SISTEMAS } from './sistemas'

type DeLaApp = Pick<Juego, 'id' | 'nombre' | 'sistema'>

export interface Pareja {
  fuera: JuegoFuera
  juego: DeLaApp
}

/** Sin la V ni la X, que también son letras de un título: «Mega Man X» no es «Mega Man 10» */
const ROMANOS: Record<string, string> = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16' }

const enPalabras = (nombre: string) => palabras(nombre).map((p) => ROMANOS[p] ?? p)

/** El nombre para compararlo, sin región, artículos, acentos ni signos. En otro alfabeto, tal cual: sin sus letras no queda nada */
function claveDe(nombre: string): string {
  if (/[^\p{Script=Latin}\P{L}]/u.test(nombre)) return nombre.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
  return enPalabras(nombre).join('')
}

/** «Metal Gear Solid 3 - Snake Eater»: el título y el subtítulo */
function enPartes(nombre: string): [string[], string[]] {
  const [titulo, ...resto] = nombre.split(/\s*:\s*|\s+[-–—]\s+/)
  return [enPalabras(titulo), enPalabras(resto.join(' '))]
}

const dentro = (a: string[], b: string[]) => a.length > 0 && a.every((p) => b.includes(p))

/** Se parecen lo bastante para preguntar: falta el subtítulo de un título con número, o el principio, o el título va más corto */
function seParecen(a: string, b: string): boolean {
  const [ta, sa] = enPartes(a)
  const [tb, sb] = enPartes(b)
  if (sa.length && sb.length) return sa.length > 1 && sa.join('') === sb.join('') && (dentro(ta, tb) || dentro(tb, ta))
  if (!sa.length && !sb.length) return false
  const [entero, titulo, subtitulo] = sa.length ? [tb, ta, sa] : [ta, tb, sb]
  const suyo = entero.join('')
  // Sin número, el título solo es el de la serie: «Kingdom Hearts» no es «Kingdom Hearts: Birth by Sleep»
  return (suyo === titulo.join('') && titulo.some((p) => /^\d+$/.test(p))) || (suyo === subtitulo.join('') && subtitulo.length > 1)
}

const mismoSitio = (plataforma: string, j: DeLaApp) => plataforma === SISTEMAS[j.sistema].nombre || plataforma === CONSOLAS_APP[consolaDe(j.sistema)].nombre

/** Los pendientes de fuera que son uno de estos juegos: los seguros y los que hay que preguntar */
export function pendientesEnLaApp(fuera: JuegoFuera[], juegos: DeLaApp[]): { seguros: Pareja[]; dudosos: Pareja[] } {
  const r: { seguros: Pareja[]; dudosos: Pareja[] } = { seguros: [], dudosos: [] }
  const porNombre = new Map<string, DeLaApp[]>()
  for (const j of juegos) {
    const k = claveDe(j.nombre)
    if (k) porNombre.set(k, [...(porNombre.get(k) ?? []), j])
  }
  for (const f of fuera) {
    if (f.estado !== 'pendiente' || f.tambienEnApp) continue
    const iguales = porNombre.get(claveDe(f.nombre)) ?? []
    const { plataforma } = f
    const aqui = plataforma ? iguales.find((j) => mismoSitio(plataforma, j)) : iguales[0]
    // Con nota puesta (se terminó y volvió a pendiente) se pregunta: al quitarlo se perdería
    if (aqui && f.nota !== undefined) r.dudosos.push({ fuera: f, juego: aqui })
    else if (aqui) r.seguros.push({ fuera: f, juego: aqui })
    else if (iguales.length) r.dudosos.push({ fuera: f, juego: iguales[0] })
    else {
      // Con otro nombre y en otra plataforma ya son demasiadas diferencias para preguntar
      const otro = juegos.find((j) => (!plataforma || mismoSitio(plataforma, j)) && seParecen(f.nombre, j.nombre))
      if (otro) r.dudosos.push({ fuera: f, juego: otro })
    }
  }
  return r
}

/**
 * Quita de los pendientes estos juegos. Lo que llevaban apuntado, su comentario, sus horas (en el comentario y en el plan,
 * v0.214.0) y su nota de la crítica, pasa al de la app si allí no hay. Devuelve cómo dejarlo todo como estaba.
 */
export async function pasarALaApp(parejas: Pareja[]): Promise<() => Promise<void>> {
  const vueltas: (() => Promise<void>)[] = []
  // Se vuelve a leer: puede haber cambiado mientras se copiaba el juego
  const ahora = new Map((await listarFuera()).map((f) => [f.id, f]))
  const quitados = parejas.map((p) => ahora.get(p.fuera.id)).filter((f): f is JuegoFuera => f?.estado === 'pendiente')
  const siguen = new Set(quitados.map((f) => f.id))
  for (const { fuera, juego } of parejas) {
    if (!siguen.has(fuera.id)) continue
    const [suya, nota, critica, laDeLaApp] = await Promise.all([leerNota(fuera.id), leerNota(juego.id), leerCritica(fuera.id), leerCritica(juego.id)])
    const horas = ahora.get(fuera.id)?.horas
    const nuevo = [suya?.texto, horas ? `Jugado fuera de la app: ${textoHorasPlan(horas)}` : undefined].filter((t): t is string => !!t && !nota?.texto.includes(t)).join('\n\n')
    if (nuevo) {
      const texto = nota?.texto ? `${nota.texto}\n\n${nuevo}` : nuevo
      await guardarNota(juego.id, texto)
      // Solo si nadie la ha cambiado después
      vueltas.push(async () => {
        if ((await leerNota(juego.id))?.texto === texto) await guardarNota(juego.id, nota?.texto ?? '')
      })
    }
    if (critica && !laDeLaApp) {
      await ponerCritica([{ ...critica, id: juego.id }])
      vueltas.push(async () => {
        if ((await leerCritica(juego.id))?.fecha === critica.fecha) await ponerCritica([], [juego.id])
      })
    }
  }
  // En el plan de un año (v0.207.0) sigue en su sitio, ahora como el de la app
  const plan = await listarPlan()
  const nuevoId = new Map(parejas.filter((p) => siguen.has(p.fuera.id)).map((p) => [p.fuera.id, p.juego]))
  const suyos = plan.filter((p) => nuevoId.has(p.id))
  if (suyos.length) {
    const cambiado = Date.now()
    // Ya terminado en la app: lo que tiene por delante es volver a jugarlo
    const acabados = new Set((await listarDiario()).map((e) => e.id))
    const puestos = suyos.flatMap((p) => {
      const j = nuevoId.get(p.id)!
      const { plataforma: _p, llevaba: _l, hasta, ...resto } = p
      // En ratos sueltos se suma todo, y `llevaba` dice cuáles son de este año (v0.218.0)
      const horasFuera = p.otraVez && !p.suelto ? 0 : (hasta ?? ahora.get(p.id)?.horas)
      const clave = clavePlan(p.ano, j.id)
      return plan.some((x) => x.clave === clave) ? [] : [{ ...resto, ...(horasFuera ? { horasFuera } : {}), ...(p.suelto && p.llevaba !== undefined ? { llevaba: p.llevaba } : {}), ...(acabados.has(j.id) ? { otraVez: true as const } : {}), clave, id: j.id, nombre: j.nombre, sistema: j.sistema, cambiado }]
    })
    await ponerPlan(puestos, suyos.map((p) => p.clave))
    vueltas.push(() => ponerPlan(suyos, puestos.map((p) => p.clave)))
  }
  // Lo último: si algo falla antes, siguen en los pendientes. Su comentario y su carátula se quedan, por si se devuelven
  // No se han quitado: están ya en la app, que es lo que llega al otro aparato
  await soloAqui(() => ponerFuera([], quitados.map((f) => f.id)))
  registrar('info', 'Pendientes que ya están en la app, quitados', { cuantos: quitados.length })
  return async () => {
    await ponerFuera(quitados)
    // Al revés: dos pendientes pueden ser el mismo juego
    for (const v of vueltas.reverse()) await v()
    registrar('info', 'Pendientes devueltos a la lista', { cuantos: quitados.length })
  }
}
