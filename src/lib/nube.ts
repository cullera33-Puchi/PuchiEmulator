/**
 * La biblioteca en iCloud Drive (v0.136.0, petición del usuario): guardar un juego en Archivos, comprobar esa copia
 * antes de quitarlo de la app, jugar desde ella sin copiarla y traer varios juegos de una vez para un viaje.
 *
 * Una página web no puede escribir en iCloud ni abrir un fichero por su cuenta: guardar y elegir son siempre un toque del
 * usuario. Lo que hace la app es no equivocarse: ningún juego se quita sin haber leído entera su copia y ver que es la
 * misma, por su SHA-1.
 */
import { leerJuego, leerPartida, modificarJuego, resumenEstados, type EnNube, type Juego } from './almacen'
import { abrirZips, discoSinPack, ficheroParaArchivos, huellaDe, mirarElegidos, motivoOtro, sha1 } from './biblioteca'
import { prepararCopia } from './copias'
import { agruparDiscos, crcDeFicheros, discoSinCopiar, ficherosDelCue, ficherosDelDisco, ficherosDelGdi, formaDelDisco, formaDelGrupo, listaDeDiscos, numeroDeDisco, numerosDeDisco, pistasDeForma, pistasDeGrupo, reescribirCue, reescribirGdi, seLeeEntero, sumaDeDisco, sumaDeFicheros, type Disco, type GrupoDisco } from './discos'
import { Crc32 } from './crc32'
import { abrirJuegoVita } from './juegoVita'
import { esPaqueteVita, idDeVita, PAQUETE_VITA } from './paqueteVita'
import { carpetaPrestada, prestar } from './prestados'
import { registrar } from './registro'
import { CONSOLAS_APP, consolaDe, leerRom } from './sistemas'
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

/** Los juegos de cartucho que están en la app, para guardarlos todos de una vez */
export const cartuchosEnLaApp = (juegos: Juego[]): Juego[] => juegos.filter((j) => !j.enNube && !j.disco && j.sistema !== 'vita')

/**
 * Los cartuchos de la app en un .zip sin comprimir, con una carpeta por consola dentro de «PuchiEmulator» (v0.136.0): al
 * tocarlo en Archivos queda la biblioteca ordenada
 */
export async function zipDeCartuchos(juegos: Juego[], alProgreso?: (fraccion: number) => void): Promise<File | null> {
  const lista = cartuchosEnLaApp(juegos)
  const dentro: { nombre: string; datos: Blob; crc: number }[] = []
  const usados = new Set<string>()
  for (const [i, j] of lista.entries()) {
    const f = await ficheroParaArchivos(j)
    if (f) {
      const punto = f.name.lastIndexOf('.')
      const carpeta = `PuchiEmulator/${limpio(CONSOLAS_APP[consolaDe(j.sistema)].nombre)}`
      const con = (n: number) => `${carpeta}/${limpio(f.name.slice(0, punto))}${n > 1 ? ` ${n}` : ''}${f.name.slice(punto)}`
      let n = 1
      // En Neo Geo el nombre es el del juego: no se puede repetir ni cambiar
      while (usados.has(con(n).toLowerCase())) n++
      usados.add(con(n).toLowerCase())
      dentro.push({ nombre: con(n), datos: f, crc: await crcDe(f) })
    }
    alProgreso?.((i + 1) / lista.length)
  }
  return dentro.length ? new File([zipDePiezas(dentro, NOTA_ZIP)], 'PuchiEmulator.zip', { type: 'application/zip' }) : null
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
  const marcar = async (j: Juego, huella?: string, g?: GrupoDisco) => {
    const nuevo = await modificarJuego(j.id, ({ guardadoNube: _g, ...x }) => ({ ...x, copiaNube: { fecha: Date.now() }, ...(x.enNube && huella ? { enNube: conHuella(x.enNube, huella, g) } : {}) }))
    if (nuevo && !r.bien.some((x) => x.id === nuevo.id)) r.bien.push(nuevo)
  }
  const vitas: File[] = []
  const lotes: File[][] = []
  for (const lote of await abrirZips(elegidos)) {
    const otros: File[] = []
    for (const f of lote) (/\.vita$/i.test(f.name) && (await esPaqueteVita(f)) ? vitas : otros).push(f)
    if (otros.length) lotes.push(otros)
  }
  await conPantallaEncendida(async () => {
    for (const f of vitas) {
      const j = await leerJuego(idDeVita(await abrirJuegoVita([f])))
      if (!j) r.mal.push({ nombre: f.name, motivo: 'no está en tu biblioteca' })
      else {
        // El identificador de un juego de PS Vita no sale de sus datos: se comparan las dos copias enteras
        const suma = await sumaDeFicheros([f], avance(f.size / 2))
        const enApp = j.disco ? await sumaDeFicheros(await ficherosDelDisco(j.disco), avance(f.size)) : null
        if (enApp ? enApp === suma : f.size === j.tam) await marcar(j, await huellaDe([f]))
        else r.mal.push({ nombre: f.name, motivo: 'no es igual que el de la app' })
      }
      leido += f.size
    }
    const grupos = []
    for (const otros of lotes) grupos.push(await agruparDiscos(otros))
    for (const g of grupos.flatMap((x) => x.discos)) {
      const tam = g.datos.reduce((n, f) => n + f.size, 0)
      const s = await sumaDeDisco(g, avance(tam))
      leido += tam
      let j: Juego | undefined
      for (const suma of [s.sha1, ...(s.porDisco ?? [])]) j ??= await leerJuego(suma)
      if (!j) r.mal.push({ nombre: g.nombreFichero, motivo: 'no está en tu biblioteca' })
      // Un juego con discos añadidos otro día lleva el SHA-1 del primero: hay que tenerlos todos
      else if (s.tam !== j.tam) r.mal.push({ nombre: g.nombreFichero, motivo: s.tam < j.tam ? 'faltan discos: elígelos todos a la vez' : 'no es igual que el de la app' })
      else if (j.id !== s.sha1 && j.disco && !igualesSin(await sumasEnLaApp(j), s.porDisco ?? [s.sha1])) r.mal.push({ nombre: g.nombreFichero, motivo: 'alguno de sus discos no es igual que el de la app' })
      // El SHA-1 es de los .bin: la hoja dice dónde está cada pista de música, y sin ella la copia no es el juego entero
      else if (pistasDeGrupo(g) < (j.disco ? pistasDeForma((await formaDelDisco(discoSinPack(j))).forma) : j.enNube?.forma ? pistasDeForma(j.enNube.forma) : 0)) r.mal.push({ nombre: g.nombreFichero, motivo: 'falta su .cue, que dice dónde está la música: elígelo también' })
      else await marcar(j, await huellaDe(g.datos), g)
    }
    for (const n of grupos.flatMap((x) => [...x.incompletos, ...x.sinHoja])) r.mal.push({ nombre: n, motivo: 'faltan ficheros del disco: elige juntos el .cue (o el .gdi) y todos los suyos' })
    for (const x of grupos.flatMap((y) => y.rechazados)) r.mal.push(x)
    for (const f of grupos.flatMap((x) => x.resto)) {
      const rom = seLeeEntero(f.name, f.size) ? leerRom(new Uint8Array(await f.arrayBuffer()), f.name) : null
      const j = rom && !rom.biosNeoGeo ? await leerJuego(await sha1(rom.bytes)) : undefined
      if (j) await marcar(j)
      else r.mal.push({ nombre: f.name, motivo: rom ? 'no está en tu biblioteca' : 'no es un juego que la app conozca' })
      leido += f.size
      avance(0)(0)
    }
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

/* ---- La partida, en su propio fichero ---- */

/** Con más de esto, la hoja de compartir puede cerrar la app: van menos estados */
const MAXIMO_PARTIDA = 100 * 1024 * 1024

/** Si hay algo que no está en la última copia de la partida de este juego */
export async function partidaSinCopiar(id: string): Promise<boolean> {
  const [j, partida, estados] = await Promise.all([leerJuego(id), leerPartida(id), resumenEstados(id)])
  const ultima = Math.max(0, partida?.fecha ?? 0, ...estados.map((e) => e.fecha))
  return !!j && ultima > (j.copiaPartida ?? 0)
}

/**
 * La partida, los estados y las notas de un juego en un fichero con su nombre. Se recupera en Ajustes, como la copia de
 * todo. `sinRanuras`: los estados de las ranuras no caben y se quedan solo en el iPhone
 */
export async function partidaParaArchivos(j: Juego, version: string): Promise<{ fichero: File; sinRanuras: boolean } | null> {
  for (const como of [{ id: j.id }, { id: j.id, ranuras: ['auto', 'rapida'] as const }, { id: j.id, ranuras: ['auto'] as const }, { id: j.id, ranuras: [] as const }]) {
    const c = await prepararCopia(true, version, undefined, como)
    if (c && c.fichero.size <= MAXIMO_PARTIDA) return { fichero: new File([c.fichero], `${limpio(j.nombre)}.puchicopia`, { type: 'application/octet-stream' }), sinRanuras: 'ranuras' in como }
  }
  return null
}
