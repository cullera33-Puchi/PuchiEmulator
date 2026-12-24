/**
 * La biblioteca en iCloud Drive (v0.136.0, petición del usuario): guardar un juego en Archivos, comprobar esa copia
 * antes de quitarlo de la app, jugar desde ella sin copiarla y traer varios juegos de una vez para un viaje.
 *
 * Una página web no puede escribir en iCloud ni abrir un fichero por su cuenta: guardar y elegir son siempre un toque del
 * usuario. Lo que hace la app es no equivocarse: ningún juego se quita sin haber leído entera su copia y ver que es la
 * misma, por su SHA-1.
 */
import { leerJuego, listarJuegos, modificarJuego, type EnNube, type Juego } from './almacen'
import { abrirZips, discoSinPack, ficheroParaArchivos, huellaDe, mirarElegidos, motivoOtro, sha1 } from './biblioteca'
import { agruparDiscos, crcDeFicheros, discoSinCopiar, ficherosDelCue, ficherosDelDisco, ficherosDelGdi, formaDelDisco, formaDelGrupo, listaDeDiscos, numeroDeDisco, numerosDeDisco, pistasDeForma, pistasDeGrupo, reescribirCue, reescribirGdi, seLeeEntero, sumaDeDisco, sumaDeFicheros, type Disco, type GrupoDisco } from './discos'
import { Crc32 } from './crc32'
import { plural } from './formato'
import { abrirJuegoVita } from './juegoVita'
import { esPaqueteVita, idDeVita, PAQUETE_VITA } from './paqueteVita'
import { carpetaPrestada, prestar } from './prestados'
import { registrar } from './registro'
import { CONSOLAS, CONSOLAS_APP, consolaDe, leerRom, type Consola } from './sistemas'
import { conPantallaEncendida } from './tele'
import { NOTA_ZIP, zipDePiezas } from './zipFichero'

/* ---- Guardar en Archivos ---- */

/** Un nombre de fichero sin lo que Archivos no admite */
const limpio = (n: string) => n.replace(/[/\\:]/g, '-').trim() || 'Juego'

/**
 * El fichero de un juego para guardarlo en Archivos. Los que son varios ficheros (un .cue con sus .bin, un .gdi, varios
 * discos), en un .zip sin comprimir que la app sabe volver a abrir. No ocupa sitio: apunta a los ficheros de la app
 */
export async function ficheroParaNube(j: Juego, alProgreso?: (fraccion: number) => void): Promise<File | null> {
  const f = await ficheroDelJuego(j, alProgreso)
  if (!f) return f
  // Dos juegos con el mismo nombre (dos versiones, o el mismo en dos consolas) no se pueden guardar uno encima del otro (v0.137.0)
  const nombre = (x: Juego) => limpio(numeroDeDisco(x.nombreFichero).base.replace(/\.[^.]+$/, '')).toLowerCase()
  const repetido = (await listarJuegos()).some((x) => x.id !== j.id && (nombre(x) === nombre(j) || limpio(x.nombre).toLowerCase() === limpio(j.nombre).toLowerCase()))
  if (!repetido) return f
  const punto = f.name.lastIndexOf('.')
  // En Neo Geo el nombre dice qué juego es: va dentro de otro .zip
  if (j.sistema === 'neogeo') return new File([zipDePiezas([{ nombre: f.name, datos: f, crc: await crcDe(f) }], NOTA_ZIP)], `${f.name.slice(0, punto)} [${j.id.slice(0, 4)}].zip`, { type: 'application/zip' })
  return new File([f], `${f.name.slice(0, punto)} [${j.id.slice(0, 4)}]${f.name.slice(punto)}`, { type: f.type })
}

async function ficheroDelJuego(j: Juego, alProgreso?: (fraccion: number) => void): Promise<File | null> {
  if (j.enNube) return null
  if (j.sistema === 'vita' && j.disco) return new File(await ficherosDelDisco(j.disco), `${limpio(j.nombre)}.vita`, { type: 'application/octet-stream' })
  const suelto = await ficheroParaArchivos(j)
  if (suelto || !j.disco) return suelto && new File([suelto], limpio(suelto.name), { type: suelto.type })
  const base = limpio(numeroDeDisco(j.nombreFichero).base)
  const dentro = await ficherosConNombre(j.disco, j.nombreFichero, base)
  const crcs = await conPantallaEncendida(() => crcDeFicheros(dentro.map((f) => f.datos), alProgreso))
  return new File([zipDePiezas(dentro.map((f, i) => ({ ...f, crc: crcs[i] })), NOTA_ZIP)], `${base}.zip`, { type: 'application/zip' })
}

/** Los ficheros de un disco con el nombre del juego en todos: dentro de la app se llaman «disco1.cue» y «pista1.bin» */
async function ficherosConNombre(d: Disco, nombreFichero: string, base: string): Promise<{ nombre: string; datos: File }[]> {
  const todos = new Map((await ficherosDelDisco(d)).map((f, i) => [d.ficheros[i], f]))
  const discos = listaDeDiscos(d)
  const numeros = numerosDeDisco(d, nombreFichero)?.numeros
  const salida: { nombre: string; datos: File }[] = []
  for (const [i, principal] of discos.entries()) {
    const f = todos.get(principal)
    if (!f) throw new Error('Falta un fichero del disco en la app.')
    const nombre = discos.length > 1 || numeros ? `${base} (Disc ${numeros?.[i] ?? i + 1})` : base
    const ext = principal.split('.').pop()!
    if (/^(cue|gdi)$/i.test(ext)) {
      const texto = await f.text()
      const pistas = ext === 'gdi' ? ficherosDelGdi(texto) : ficherosDelCue(texto)
      const nuevos = new Map(pistas.map((p, n) => [p.toLowerCase(), pistas.length > 1 ? `${nombre} (Track ${String(n + 1).padStart(2, '0')}).bin` : `${nombre}.bin`]))
      salida.push({ nombre: `${nombre}.${ext}`, datos: new File([(ext === 'gdi' ? reescribirGdi : reescribirCue)(texto, nuevos)], `${nombre}.${ext}`) })
      for (const p of pistas) {
        const datos = todos.get(p)
        if (!datos) throw new Error('Falta una pista del disco en la app.')
        salida.push({ nombre: nuevos.get(p.toLowerCase())!, datos })
      }
    } else salida.push({ nombre: `${nombre}.${ext}`, datos: f })
    // Un PBP con varios discos dentro tiene uno por disco: «disco_1.sbi»
    const raiz = principal.replace(/\.[^.]+$/, '')
    for (const [n, f] of todos) if (n.startsWith(raiz) && /^(_\d+)?\.sbi$/i.test(n.slice(raiz.length))) salida.push({ nombre: nombre + n.slice(raiz.length), datos: f })
  }
  return salida
}

/** El CRC-32 de un fichero por trozos: uno de Nintendo DS puede tener 512 MB */
async function crcDe(f: Blob): Promise<number> {
  const c = new Crc32()
  for (let i = 0; i < f.size; i += 4_194_304) c.actualizar(new Uint8Array(await f.slice(i, i + 4_194_304).arrayBuffer()))
  return c.resumen()
}

/* ---- La biblioteca entera (v0.137.0, petición del usuario) ---- */

/**
 * Dónde está un juego: solo en el iPhone, sin nada en iCloud; en los dos sitios, con su copia comprobada; solo en iCloud;
 * o guardado en Archivos desde la app, a falta de comprobar esa copia
 */
export type Sitio = 'iphone' | 'sin-comprobar' | 'los-dos' | 'nube'
export const sitioDe = (j: Juego): Sitio => (j.enNube ? 'nube' : j.copiaNube ? 'los-dos' : j.guardadoNube ? 'sin-comprobar' : 'iphone')

/** Va en el .zip de su consola: no es un disco, y no pesa. Los de Nintendo DS más grandes van sueltos, para no bajar un .zip de gigas por uno */
const esCartucho = (j: Juego): boolean => !j.disco && j.sistema !== 'vita' && j.tam <= 100 * 1024 * 1024

/** Hasta aquí, un .zip de cartuchos: con más, en varios. Cabe en la hoja de compartir, y para jugar a uno no hay que bajar gigas */
const MAXIMO_ZIP = 190 * 1024 * 1024

/** Lo que se manda a Archivos de una vez, con un toque */
export interface Envio {
  juegos: Juego[]
  /** El .zip de los cartuchos de una consola */
  zip?: Consola
  /** Si los de esa consola van en varios: cuál es y cuántos son */
  parte?: [number, number]
}

/**
 * Los envíos para guardar unos juegos en iCloud: los cartuchos, en un .zip por consola, y los de disco, de uno en uno y
 * primero los pequeños, para que los fallos se vean pronto
 */
export function enviosDe(juegos: Juego[]): Envio[] {
  const enApp = juegos.filter((j) => !j.enNube)
  const zips: { zip: Consola; juegos: Juego[] }[] = []
  for (const c of CONSOLAS) {
    let peso = Infinity
    for (const j of enApp.filter((x) => esCartucho(x) && consolaDe(x.sistema) === c)) {
      peso += j.tam
      if (peso > MAXIMO_ZIP) {
        zips.push({ zip: c, juegos: [] })
        peso = j.tam
      }
      zips[zips.length - 1].juegos.push(j)
    }
  }
  const sueltos = enApp.filter((j) => !esCartucho(j)).sort((a, b) => a.tam - b.tam)
  const partes = zips.map((e): Envio => {
    const suyos = zips.filter((x) => x.zip === e.zip)
    return suyos.length > 1 ? { ...e, parte: [suyos.indexOf(e) + 1, suyos.length] } : e
  })
  return [...partes.map((e) => (e.juegos.length > 1 ? e : { juegos: e.juegos })), ...sueltos.map((j) => ({ juegos: [j] }))]
}

/** El fichero de un envío, listo para guardarlo */
export const ficheroDeEnvio = (e: Envio, alProgreso?: (fraccion: number) => void): Promise<File | null> => (e.zip ? zipDeCartuchos(e.juegos, e.zip, alProgreso, e.parte) : ficheroParaNube(e.juegos[0], alProgreso))

/**
 * Los cartuchos de una consola en un .zip sin comprimir, dentro de una carpeta con su nombre: «Mega Drive/Juego.md». El
 * nombre del .zip lleva la fecha y la hora: uno igual al de otro día se guardaría encima, y sus juegos se perderían
 */
export async function zipDeCartuchos(juegos: Juego[], consola: Consola, alProgreso?: (fraccion: number) => void, parte?: [number, number]): Promise<File | null> {
  const nombre = limpio(CONSOLAS_APP[consola].nombre)
  const dentro: { nombre: string; datos: Blob; crc: number }[] = []
  const usados = new Set<string>()
  for (const [i, j] of juegos.entries()) {
    const f = await ficheroParaArchivos(j)
    if (f) {
      const punto = f.name.lastIndexOf('.')
      // En Neo Geo el nombre es el del juego y no se puede cambiar: dos versiones van en carpetas distintas
      const con = (n: number) => (j.sistema === 'neogeo' ? `${nombre}/${n > 1 ? `${n}/` : ''}${f.name}` : `${nombre}/${limpio(f.name.slice(0, punto))}${n > 1 ? ` ${n}` : ''}${f.name.slice(punto)}`)
      let n = 1
      while (usados.has(con(n).toLowerCase())) n++
      usados.add(con(n).toLowerCase())
      dentro.push({ nombre: con(n), datos: f, crc: await crcDe(f) })
    }
    alProgreso?.((i + 1) / juegos.length)
  }
  return dentro.length ? new File([zipDePiezas(dentro, NOTA_ZIP)], `${nombre}, ${plural(dentro.length, 'juego', 'juegos')}${parte ? `, parte ${parte[0]} de ${parte[1]}` : ''}, ${momento()}.zip`, { type: 'application/zip' }) : null
}

/** «2026-12-24 21.05.33» */
function momento(d = new Date()): string {
  const dos = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}.${dos(d.getMinutes())}.${dos(d.getSeconds())}`
}

/** Hasta aquí, la hoja de compartir, que deja elegir la carpeta; con más, el iPhone lo cargaría entero en la memoria */
export const MAXIMO_HOJA = 200 * 1024 * 1024

/**
 * Manda un fichero a Archivos. Los pequeños, por la hoja de compartir; los grandes, como descarga de Safari, que los
 * escribe por partes. La dirección no se suelta: el iPhone puede preguntar antes de descargar, y con gigas tarda
 */
export async function guardarEnArchivos(f: File): Promise<'compartido' | 'descargado' | 'cancelado' | 'sin-permiso'> {
  let r: 'compartido' | 'descargado' | 'cancelado' | 'sin-permiso' = 'descargado'
  const conHoja = f.size <= MAXIMO_HOJA && !!navigator.canShare?.({ files: [f] })
  if (conHoja) {
    try {
      await navigator.share({ files: [f], title: f.name })
      r = 'compartido'
    } catch (e) {
      const n = (e as DOMException)?.name
      r = n === 'AbortError' ? 'cancelado' : n === 'NotAllowedError' ? 'sin-permiso' : 'descargado'
    }
  }
  if (r === 'descargado') {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(f)
    a.download = f.name
    document.body.append(a)
    a.click()
    a.remove()
  }
  registrar('info', 'Juego guardado en Archivos', { r, conHoja, mb: Math.round(f.size / 1048576), tipo: f.name.split('.').pop() ?? '' })
  return r
}

/** Que se ha mandado a Archivos, a falta de comprobarlo */
export const anotarGuardado = (id: string): Promise<Juego | undefined> => modificarJuego(id, (j) => ({ ...j, guardadoNube: Date.now() }))

/* ---- Comprobar una copia ---- */

export interface Comprobacion {
  bien: Juego[]
  mal: { nombre: string; motivo: string }[]
}

const igualesSin = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join()

/** El SHA-1 de cada disco de un juego que está en la app */
async function sumasEnLaApp(j: Juego): Promise<string[]> {
  const { discos } = await agruparDiscos(await ficherosDelDisco(j.disco!), consolaDe(j.sistema))
  const sumas: string[] = []
  for (const g of discos) {
    const r = await sumaDeDisco(g)
    sumas.push(...(r.porDisco ?? [r.sha1]))
  }
  return sumas
}

/**
 * Lee enteras las copias elegidas y mira de qué juegos de la biblioteca son. Las que son iguales quedan marcadas
 * (`copiaNube`), y solo esos juegos se pueden quitar de la app
 */
export async function comprobarCopias(elegidos: File[], alProgreso?: (fraccion: number) => void): Promise<Comprobacion> {
  const r: Comprobacion = { bien: [], mal: [] }
  const total = elegidos.reduce((n, f) => n + f.size, 0) || 1
  let leido = 0
  const avance = (tam: number) => (f: number) => alProgreso?.(Math.min(1, (leido + tam * f) / total))
  const origen = new Map<File, string>()
  const marcar = async (j: Juego, fichero: string, huella?: string, g?: GrupoDisco) => {
    const nuevo = await modificarJuego(j.id, ({ guardadoNube: _g, ...x }) => ({ ...x, copiaNube: { fecha: Date.now(), fichero }, ...(x.enNube && huella ? { enNube: conHuella(x.enNube, huella, g) } : {}) }))
    if (nuevo && !r.bien.some((x) => x.id === nuevo.id)) r.bien.push(nuevo)
  }
  /**
   * Un fichero que no se deja leer (iCloud no lo ha bajado, o se ha cambiado) no para a los demás (v0.137.0): el juego se
   * queda sin comprobar y se dice cuál es
   */
  const probar = async (nombre: string, tam: number, hacer: () => Promise<void>) => {
    try {
      await hacer()
    } catch (e) {
      registrar('aviso', 'Copia que no se ha podido leer', (e as Error)?.name ?? String(e))
      r.mal.push({ nombre, motivo: 'no se ha podido leer: mira que se haya bajado entero de iCloud' })
    }
    leido += tam
    avance(0)(0)
  }
  const vitas: File[] = []
  const lotes: File[][] = []
  const seLeen: File[] = []
  for (const f of elegidos) {
    // Los que no se dejan leer se ven aquí, antes de mirar qué llevan todos juntos
    if (await f.slice(0, 16).arrayBuffer().then(() => true, () => false)) seLeen.push(f)
    else await probar(f.name, f.size, () => Promise.reject(new Error('no se lee')))
  }
  const abiertos = await abrirZips(seLeen, origen).catch(async () => {
    // Un .zip estropeado: se aparta y se sigue con los demás
    const sanos: File[] = []
    for (const f of seLeen) await probar(f.name, 0, async () => void ((await abrirZips([f])) && sanos.push(f)))
    return abrirZips(sanos, origen)
  })
  for (const lote of abiertos) {
    const otros: File[] = []
    for (const f of lote) (/\.vita$/i.test(f.name) && (await esPaqueteVita(f)) ? vitas : otros).push(f)
    if (otros.length) lotes.push(otros)
  }
  await conPantallaEncendida(async () => {
    for (const f of vitas)
      await probar(f.name, f.size, async () => {
        const j = await leerJuego(idDeVita(await abrirJuegoVita([f])))
        if (!j) return void r.mal.push({ nombre: f.name, motivo: 'no está en tu biblioteca' })
        // El identificador de un juego de PS Vita no sale de sus datos: se comparan las dos copias enteras
        const suma = await sumaDeFicheros([f], avance(f.size / 2))
        const enApp = j.disco ? await sumaDeFicheros(await ficherosDelDisco(j.disco), avance(f.size)) : null
        if (enApp ? enApp === suma : f.size === j.tam) await marcar(j, f.name, await huellaDe([f]))
        else r.mal.push({ nombre: f.name, motivo: 'no es igual que el de la app' })
      })
    const grupos: Awaited<ReturnType<typeof agruparDiscos>>[] = []
    for (const otros of lotes) await probar(otros.length === 1 ? otros[0].name : `${otros[0].name} y los demás`, 0, async () => void grupos.push(await agruparDiscos(otros)))
    const comprobarDisco = async (g: GrupoDisco, tam: number) => {
      const s = await sumaDeDisco(g, avance(tam))
      let j: Juego | undefined
      for (const suma of [s.sha1, ...(s.porDisco ?? [])]) j ??= await leerJuego(suma)
      if (!j) r.mal.push({ nombre: g.nombreFichero, motivo: 'no está en tu biblioteca' })
      // Un juego con discos añadidos otro día lleva el SHA-1 del primero: hay que tenerlos todos
      else if (s.tam < j.tam) r.mal.push({ nombre: g.nombreFichero, motivo: 'faltan discos: elígelos todos a la vez' })
      // Dos discos del mismo juego que en la app son dos juegos: juntos no son ninguno de ellos
      else if (s.tam > j.tam) r.mal.push({ nombre: g.nombreFichero, motivo: s.porDisco ? 'sus discos están en la app como juegos separados: compruébalos de uno en uno' : 'no es igual que el de la app' })
      else if (j.id !== s.sha1 && j.disco && !igualesSin(await sumasEnLaApp(j), s.porDisco ?? [s.sha1])) r.mal.push({ nombre: g.nombreFichero, motivo: 'alguno de sus discos no es igual que el de la app' })
      // El SHA-1 es de los .bin: la hoja dice dónde está cada pista de música, y sin ella la copia no es el juego entero
      else if (pistasDeGrupo(g) < (j.disco ? pistasDeForma((await formaDelDisco(discoSinPack(j))).forma) : j.enNube?.forma ? pistasDeForma(j.enNube.forma) : 0)) r.mal.push({ nombre: g.nombreFichero, motivo: 'falta su .cue, que dice dónde está la música: elígelo también' })
      else await marcar(j, origen.get(g.datos[0]) ?? g.nombreFichero, await huellaDe(g.datos), g)
    }
    for (const g of grupos.flatMap((x) => x.discos)) {
      const tam = g.datos.reduce((n, f) => n + f.size, 0)
      await probar(g.nombreFichero, tam, () => comprobarDisco(g, tam))
    }
    for (const n of grupos.flatMap((x) => [...x.incompletos, ...x.sinHoja])) r.mal.push({ nombre: n, motivo: 'faltan ficheros del disco: elige juntos el .cue (o el .gdi) y todos los suyos' })
    for (const x of grupos.flatMap((y) => y.rechazados)) r.mal.push(x)
    for (const f of grupos.flatMap((x) => x.resto))
      await probar(f.name, f.size, async () => {
        const rom = seLeeEntero(f.name, f.size) ? leerRom(new Uint8Array(await f.arrayBuffer()), f.name) : null
        const j = rom && !rom.biosNeoGeo ? await leerJuego(await sha1(rom.bytes)) : undefined
        if (j) await marcar(j, origen.get(f) ?? f.name)
        else r.mal.push({ nombre: f.name, motivo: rom ? 'no está en tu biblioteca' : 'no es un juego que la app conozca' })
      })
  })
  registrar(r.mal.length ? 'aviso' : 'info', 'Copias comprobadas', { bien: r.bien.length, mal: r.mal.length, motivos: [...new Set(r.mal.map((x) => x.motivo))].join('; '), mb: Math.round(total / 1048576) })
  return r
}

/* ---- Jugar desde iCloud ---- */

/** Lo que se apunta de los ficheros con los que ya se ha comprobado un juego de iCloud */
const conHuella = (n: EnNube, huella: string, g?: GrupoDisco): EnNube => ({ ...n, huella, ...(g && !n.forma ? { forma: formaDelGrupo(g) } : {}) })

/**
 * Prepara un juego para abrirlo desde los ficheros elegidos, sin copiarlos a la app. La primera vez se leen enteros para
 * saber que son los suyos; después basta con su huella
 */
export async function jugarSinCopiar(j: Juego, elegidos: File[], alProgreso?: (fraccion: number) => void): Promise<{ tipo: 'bien' } | { tipo: 'mal'; motivo: string }> {
  const inicio = Date.now()
  const otro = { tipo: 'mal' as const, motivo: motivoOtro(j) }
  const e = await mirarElegidos(j, elegidos)
  if (e.tipo === 'mal') return e
  let entero = true
  if (e.tipo === 'cartucho') {
    const rom = leerRom(new Uint8Array(await e.fichero.arrayBuffer()), e.fichero.name)
    if (!rom || (await sha1(rom.bytes)) !== j.id) return otro
    prestar(j.id, { ficheros: [e.fichero] })
  } else if (e.tipo === 'vita') {
    const [f] = e.ficheros
    if (e.ficheros.length !== 1 || !(await esPaqueteVita(f))) return { tipo: 'mal', motivo: 'Un juego de PS Vita solo se abre desde iCloud con el fichero que guarda la app (.vita). Con otro, activa «Tenerlo en la app».' }
    if (idDeVita(await abrirJuegoVita([f])) !== j.id) return otro
    prestar(j.id, { disco: { carpeta: carpetaPrestada(j.id), principal: PAQUETE_VITA, ficheros: [PAQUETE_VITA] }, ficheros: [new File([f], PAQUETE_VITA)] })
  } else {
    const huella = await huellaDe(e.grupo.datos)
    if (j.enNube?.huella === huella) entero = false
    else {
      const s = await conPantallaEncendida(() => sumaDeDisco(e.grupo, alProgreso))
      if (s.sha1 !== j.id && !s.porDisco?.includes(j.id)) return otro
      // Un juego con discos añadidos otro día lleva el SHA-1 del primero: con ese solo faltarían los demás
      if (s.tam !== j.tam) return { tipo: 'mal', motivo: `Faltan discos de «${j.nombre}»: elígelos todos a la vez.` }
      const g = e.grupo
      await modificarJuego(j.id, (x) => (x.enNube ? { ...x, enNube: conHuella(x.enNube, huella, g) } : x))
    }
    prestar(j.id, discoSinCopiar(e.grupo, carpetaPrestada(j.id)))
  }
  registrar('info', 'Juego abierto desde Archivos, sin copiarlo', { sistema: j.sistema, mb: Math.round(elegidos.reduce((n, f) => n + f.size, 0) / 1048576), entero, segundos: Math.round((Date.now() - inicio) / 1000) })
  return { tipo: 'bien' }
}
