/**
 * Un solo botón para dejar igual el iPhone y el ordenador, por Google Drive (v0.222.0). Cada aparato tiene allí su fichero, el mismo
 * paquete que ya viajaba por iCloud, y solo escribe en el suyo: no hay nada que se pueda pisar. Los juegos y las copias siguen en iCloud
 */
import { bajarDrive, carpetaDrive, cuentaDe, ErrorDrive, ficherosDe, subirDrive, type FicheroDrive } from '../drive'
import { faltaCuenta, ponerCuenta } from '../google'
import { EN_ORDENADOR, llevarBiblioteca, pedirSincro, recibirPaquete, sacarPaquete, traerBiblioteca } from '../ordenador'
import { cierreDelJuego } from '../../emulador/sesion'
import { poniendoPartidas } from '../partidasQuietas'
import { registrar } from '../registro'
import { abrirPaquete, prepararLlevar, traerPartidas, type Llegada } from './sincro'

type Aparato = 'iphone' | 'windows'
const NOMBRE: Record<Aparato, string> = { iphone: 'Partidas del iPhone.zip', windows: 'Partidas del ordenador.zip' }
const VISTO = 'puchiemulator-drive-visto'
const SUBIDO = 'puchiemulator-drive-subido'
const CUANDO = 'puchiemulator-drive-cuando'

export interface Sincronizado {
  /** Partidas que se han puesto aquí, con el nombre de sus juegos */
  puestas: string[]
  /** Jugados en los dos sitios: hay que elegir. En el ordenador se elige al abrir el juego */
  choques: Llegada[]
  juegos: number
  sesiones: number
  /** Listas del usuario que han cambiado aquí */
  listas: number
  /** Ha subido algo */
  subido: boolean
  avisos: string[]
  /** En esa cuenta no hay nada del otro aparato: no se ha conectado, o está con otra */
  solo: boolean
  deshacer?: () => Promise<void>
}

export const ultimaSincro = (): number => Number(localStorage.getItem(CUANDO)) || 0
export const olvidarDrive = (): void => {
  for (const k of [VISTO, SUBIDO, CUANDO]) localStorage.removeItem(k)
}

/** FNV-1a: solo para saber si es lo mismo que se subió */
function resumen(b: Uint8Array): number {
  let h = 0x811c9dc5
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193)
  return h >>> 0
}

const sello = (f: FicheroDrive) => `${f.id}:${f.md5Checksum ?? f.modifiedTime}`

let cadena: Promise<unknown> = Promise.resolve()
/** Una detrás de otra: la de «Sincronizar» y las que salen solas. `alTraer`, cuando lo del otro aparato ya está puesto y solo queda subir */
export function sincronizar(token: string, sinJuego: () => boolean = () => true, alTraer?: () => void): Promise<Sincronizado> {
  const r = cadena.then(() => hacer(token, sinJuego, alTraer))
  cadena = r.catch(() => undefined)
  return r
}

async function hacer(token: string, sinJuego: () => boolean, alTraer?: () => void): Promise<Sincronizado> {
  const t0 = performance.now()
  const yo: Aparato = EN_ORDENADOR ? 'windows' : 'iphone'
  const otro: Aparato = EN_ORDENADOR ? 'iphone' : 'windows'
  const carpeta = await carpetaDrive(token)
  const ficheros = await ficherosDe(token, carpeta)
  const de = (a: Aparato) => ficheros.filter((f) => f.appProperties?.de === a).sort((a, b) => (a.modifiedTime < b.modifiedTime ? 1 : -1))[0] as FicheroDrive | undefined
  const r: Sincronizado = { puestas: [], choques: [], juegos: 0, sesiones: 0, listas: 0, subido: false, avisos: [], solo: false }

  // Primero lo que llega: lo que se sube después ya cuenta con ello
  const suyo = de(otro)
  r.solo = !suyo
  if (suyo && sello(suyo) !== localStorage.getItem(VISTO)) {
    const datos = await bajarDrive(token, suyo)
    let sinSitio = false
    if (EN_ORDENADOR) await recibirPaquete(datos)
    else {
      // La partida de un juego abierto es la suya: al cerrarlo se vuelve a mirar
      if (!sinJuego()) throw new ErrorDrive('Con un juego abierto no se cambia ninguna partida.')
      const p = await abrirPaquete(datos)
      r.juegos = p.biblioteca?.juegos ?? 0
      r.listas = p.biblioteca?.listas ?? 0
      r.sesiones = p.biblioteca?.sesiones ?? 0
      const entran = p.llegadas.filter((l) => l.decision === 'entra')
      const iguales = p.llegadas.filter((l) => l.decision === 'igual')
      r.choques = p.llegadas.filter((l) => l.decision === 'choque')
      if (entran.length || iguales.length) {
        // Leer lo que ha llegado tarda: entretanto se ha podido abrir un juego, o estar cerrándose
        await cierreDelJuego()
        if (!sinJuego()) throw new ErrorDrive('Con un juego abierto no se cambia ninguna partida.')
        const t = await poniendoPartidas(() => traerPartidas(entran, iguales))
        sinSitio = t.sinSitio.length > 0
        r.puestas = entran.map((l) => l.juego.nombre).filter((n) => !t.fallos.includes(n) && !t.sinSitio.includes(n))
        if (t.puestas) r.deshacer = () => t.deshacer(true)
        if (t.fallos.length) r.avisos.push(`No se entiende la partida de ${t.fallos.join(', ')}`)
        if (t.sinSitio.length) r.avisos.push(`${t.sinSitio.join(', ')}: has jugado después de guardar y no queda ninguna ranura libre para conservarlo`)
        if (t.apartados.length) r.avisos.push(`Lo que tenías sin guardar en ${t.apartados.join(', ')} está en sus estados guardados`)
      }
    }
    // Con algo por elegir o que no ha cabido, la próxima vez se vuelve a mirar
    if (!r.choques.length && !sinSitio) localStorage.setItem(VISTO, sello(suyo))
  }
  if (EN_ORDENADOR) {
    const s = await pedirSincro<{ traido: { puestas?: string[]; choques?: string[] } | null; avisos: string[] }>('sincronizar')
    r.puestas = s.traido?.puestas ?? []
    r.avisos.push(...s.avisos)
    if (s.traido?.choques?.length) r.avisos.push(`Jugado en los dos sitios, se elige al abrirlo: ${s.traido.choques.join(', ')}`)
    const b = await traerBiblioteca()
    r.juegos = b?.juegos ?? 0
    r.listas = b?.listas ?? 0
    r.sesiones = b?.sesiones ?? 0
    await llevarBiblioteca(true)
  }

  alTraer?.()

  // Y lo de aquí, si ha cambiado
  let firma: string
  let datos: Uint8Array<ArrayBuffer>
  if (EN_ORDENADOR) {
    const p = await sacarPaquete()
    datos = p?.datos ?? new Uint8Array()
    // El nombre va por segundos: dos seguidos pueden llamarse igual
    firma = p ? `${p.nombre}:${resumen(datos)}` : ''
  } else {
    const p = await prepararLlevar()
    firma = p?.firma ?? ''
    datos = p ? new Uint8Array(await p.fichero.arrayBuffer()) : new Uint8Array()
    const a = p?.atrasadas.filter((x) => x.fecha).map((x) => x.juego.nombre) ?? []
    if (a.length) r.avisos.push(`En ${a.join(', ')} has jugado después de guardar: eso no pasa al ordenador hasta que guardes dentro del juego`)
  }
  const mio = de(yo)
  if (datos.length && (!mio || localStorage.getItem(SUBIDO) !== `${mio.id}:${firma}`)) {
    const f = await subirDrive(token, carpeta, NOMBRE[yo], datos, { de: yo }, mio)
    localStorage.setItem(SUBIDO, `${f.id}:${firma}`)
    r.subido = true
  }
  localStorage.setItem(CUANDO, String(Date.now()))
  if (faltaCuenta()) {
    const c = await cuentaDe(token).catch(() => undefined)
    if (c) ponerCuenta(c)
  }
  registrar('info', 'Sincronizado por Google Drive', { puestas: r.puestas.length, choques: r.choques.length, juegos: r.juegos, sesiones: r.sesiones, subido: r.subido, kb: Math.round(datos.length / 1024), ms: Math.round(performance.now() - t0) })
  return r
}

export { ErrorDrive }
