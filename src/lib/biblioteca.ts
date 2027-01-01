/**
 * Añadir juegos a la biblioteca desde ficheros elegidos en Archivos.
 * La ROM se copia en el iPhone (IndexedDB) para no tener que elegirla cada vez; el fichero original
 * se queda donde estaba.
 */
import { blobDeRom, borrarCaratula, borrarRom, contarEstados, ficherosDeMas, guardarBiosNeoGeo, guardarCaratula, guardarJuego, guardarNota, hayPartida, leerCaratula, leerCritica, leerJuego, leerNota, listarListas, listarPlan, ponerCritica, ponerPlan, limpiarRomsHuerfanas, listarJuegos, modificarJuego, moverRomsAFicheros, pesoDeMas, quitarJuego, type DatosCritica, type EnNube, type EstadoJuego, type Juego } from './almacen'
import { cambiarEnLista, enLista, vivas } from './listas'
import { agruparDiscos, baseGc, borrarCarpetaDisco, conForma, copiarDisco, copiarJuegoVita, copiarPlanJuntar, discoEnZip, discosQueFaltan, ficheroDelDisco, ficherosDelDisco, formaDelDisco, formaDelGrupo, limpiarDiscosHuerfanos, limpiarSobrasDeDiscos, listaDeDiscos, numeroDeDisco, numeroGc, numerosDeDisco, planJuntar, seLeeEntero, sumaDeDisco, type Disco, type GrupoDisco } from './discos'
import { reconocerDiscoGc } from './discoGc'
import { abrirJuegoVita, motivoNoListo } from './juegoVita'
import { idDeVita } from './paqueteVita'
import { carpetaPrestada, devolver } from './prestados'
import { registrar } from './registro'
import { horasDe, pasaFiltro, type FiltroCritica } from './critica'
import { cambiarAjustes } from './ajustes'
import { clavePlan } from './plan'
import { esBiosMcd } from './bios'
import { CONSOLAS, CONSOLAS_ORDENADOR, CONSOLAS_APP, consolaDe, leerRom, nombreDesdeFichero, romsetNeoGeo, tituloInterno, type Consola, type RomLeida, type Sistema } from './sistemas'
import { conPantallaEncendida } from './tele'
import { soloAqui } from './borrados'
import { esZipDeLaApp, leerBlob, trozosDeZip } from './zipFichero'
import { pareceTraduccion } from './traduccionVita'

export async function sha1(bytes: Uint8Array): Promise<string> {
  const resumen = await crypto.subtle.digest('SHA-1', bytes as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(resumen), (b) => b.toString(16).padStart(2, '0')).join('')
}

export type ResultadoAnadir =
  /** `necesita` (Neo Geo, v0.53.0): el romset del original, que el núcleo necesita también y no está */
  | { tipo: 'nuevo'; juego: Juego; faltan?: number[]; necesita?: string }
  | { tipo: 'repetido'; juego: Juego }
  /** El juego que ya estaba, con la copia de ahora (v0.94.1): PS Vita, o un disco que estaba en otra consola */
  /** `sinTraduccion`: tenía una puesta, que era para los ficheros de la copia de antes (v0.195.0) */
  | { tipo: 'sustituido'; juego: Juego; sinTraduccion?: true }
  /** `motivo`: por qué no se puede abrir, si se sabe (Neo Geo: el nombre del ZIP) */
  | { tipo: 'no-reconocido'; fichero: string; motivo?: string }
  /** La BIOS de Neo Geo (neogeo.zip), guardada como en Ajustes (v0.53.0) */
  | { tipo: 'bios'; consola: 'neogeo' }
  /** Discos de PlayStation añadidos a un juego que ya estaba (v0.47.0) */
  | { tipo: 'juntado'; juego: Juego; anadidos: number[]; faltan: number[] }
  /** Un juego que estaba en iCloud vuelve a estar en el iPhone (v0.125.0) */
  | { tipo: 'descargado'; juego: Juego; faltan?: number[] }
  /** Se buscaba un juego concreto (`solo`) y el fichero es de otro: no se ha guardado nada (v0.125.0) */
  | { tipo: 'otro'; fichero: string }

/** Juegos en iCloud (v0.125.0) */
export interface ComoAnadir {
  /** Solo si es este juego, el que se vuelve a descargar */
  solo?: string
  /** A la biblioteca sin copiar el juego: su fichero se queda donde está */
  sinDescargar?: boolean
  /** Solo estos juegos, los que se han pedido (v0.137.0): en el .zip de una consola vienen todos los suyos */
  estos?: ReadonlySet<string>
}

/** La ficha de un juego que vuelve al iPhone: la suya, con su copia de ahora */
const deVuelta = ({ enNube: _e, ...j }: Juego, copia: Partial<Juego>): Juego => ({ ...j, ...copia, copiaNube: { ...j.copiaNube, fecha: Date.now() } })

export async function anadirFichero(nombre: string, contenido: ArrayBuffer, como: ComoAnadir = {}): Promise<ResultadoAnadir> {
  if (pareceTraduccion(nombre)) return { tipo: 'no-reconocido', fichero: nombre, motivo: 'es la traducción de un juego: se añade en la ficha de ese juego de PS Vita' }
  const rom = leerRom(new Uint8Array(contenido), nombre)
  if (!rom) return { tipo: 'no-reconocido', fichero: nombre }
  if (rom.sistema === 'neogeo') return anadirNeoGeo(nombre, rom, como)
  // La BIOS del Mega CD (v0.75.0) tiene la cabecera de un cartucho de Mega Drive: no es un juego. Va en
  // Ajustes, BIOS, en la fila de su región, que el fichero no dice
  if (esBiosMcd(rom.bytes)) return { tipo: 'no-reconocido', fichero: nombre, motivo: 'es la BIOS del Mega CD: añádela en Ajustes, BIOS, en la fila de su región' }
  const id = await sha1(rom.bytes)
  const existente = await leerJuego(id)
  const yaEsta = await siYaEsta(existente, id, nombre, rom, como)
  if (yaEsta) return yaEsta
  const juego: Juego = {
    id,
    // Si venía en un zip, el nombre del zip suele ser el bueno
    nombre: nombreDesdeFichero(nombre),
    sistema: rom.sistema,
    titulo: tituloInterno(rom.bytes, rom.sistema),
    nombreFichero: nombre,
    tam: rom.bytes.byteLength,
    anadido: Date.now(),
    ...(como.sinDescargar ? { enNube: { fecha: Date.now() }, copiaNube: { fecha: Date.now() } } : {}),
  }
  await guardarJuego(juego, como.sinDescargar ? undefined : rom.bytes.slice().buffer)
  return { tipo: 'nuevo', juego }
}

/** Un cartucho que ya está en la biblioteca, el que estaba en iCloud o, buscando uno concreto, el de otro juego */
async function siYaEsta(existente: Juego | undefined, id: string, fichero: string, rom: RomLeida, como: ComoAnadir): Promise<ResultadoAnadir | null> {
  if ((como.solo && como.solo !== id) || (como.estos && !como.estos.has(id))) return { tipo: 'otro', fichero }
  if (!existente) return null
  if (!existente.enNube || como.sinDescargar) return { tipo: 'repetido', juego: existente }
  const juego = deVuelta(existente, { tam: rom.bytes.byteLength })
  await guardarJuego(juego, rom.bytes.slice().buffer)
  devolver(juego.id)
  return { tipo: 'descargado', juego }
}

/** Juegos de Neo Geo de FinalBurn Neo: romset, [nombre completo, romset del original si es una versión] */
type JuegosNeoGeo = Record<string, [string] | [string, string]>
let juegosNeoGeo: Promise<JuegosNeoGeo> | null = null
export function listaNeoGeo(): Promise<JuegosNeoGeo> {
  juegosNeoGeo ??= import('./neogeoJuegos.json').then((m) => m.default as unknown as JuegosNeoGeo)
  return juegosNeoGeo
}

/**
 * Neo Geo (v0.53.0): el ZIP entero se guarda tal cual, con su nombre, que es como FinalBurn Neo
 * reconoce el juego. La BIOS (neogeo.zip) se guarda como en Ajustes. Un ZIP con un nombre que el núcleo
 * no conoce no se añade: no arrancaría
 */
async function anadirNeoGeo(nombre: string, rom: RomLeida, como: ComoAnadir): Promise<ResultadoAnadir> {
  if (rom.biosNeoGeo) {
    await guardarBiosNeoGeo(rom.bytes.slice().buffer)
    cambiarAjustes({ biosNeoGeo: { nombre, tam: rom.bytes.byteLength } })
    registrar('info', 'BIOS de Neo Geo añadida', { desde: 'biblioteca' })
    return { tipo: 'bios', consola: 'neogeo' }
  }
  const romset = romsetNeoGeo(nombre)
  const lista = await listaNeoGeo()
  const info = lista[romset]
  if (!info) {
    registrar('aviso', 'ZIP de Neo Geo con un nombre que no conoce el núcleo')
    return { tipo: 'no-reconocido', fichero: nombre, motivo: 'el ZIP de Neo Geo tiene que llamarse como el juego, por ejemplo mslug.zip' }
  }
  const id = await sha1(rom.bytes)
  const yaEsta = await siYaEsta(await leerJuego(id), id, nombre, rom, como)
  if (yaEsta) return yaEsta
  const juego: Juego = { id, nombre: info[0], sistema: 'neogeo', titulo: romset, nombreFichero: `${romset}.zip`, tam: rom.bytes.byteLength, anadido: Date.now(), ...(como.sinDescargar ? { enNube: { fecha: Date.now() }, copiaNube: { fecha: Date.now() } } : {}) }
  await guardarJuego(juego, como.sinDescargar ? undefined : rom.bytes.slice().buffer)
  // Una versión de otro juego (un clon) necesita también el ZIP del original
  const padre = info[1]
  if (padre && !(await juegoNeoGeo(padre))) return { tipo: 'nuevo', juego, necesita: padre }
  return { tipo: 'nuevo', juego }
}

/** El juego de Neo Geo de ese romset que hay en la biblioteca, si lo hay */
export async function juegoNeoGeo(romset: string): Promise<Juego | undefined> {
  return (await listarJuegos()).find((j) => j.sistema === 'neogeo' && !j.enNube && romsetNeoGeo(j.nombreFichero) === romset)
}

/** De esos juegos, los originales de Neo Geo que necesita para abrirse otro juego de la biblioteca (v0.136.0) */
export async function originalesNeoGeo(juegos: Juego[]): Promise<Juego[]> {
  const suyos = juegos.filter((j) => j.sistema === 'neogeo')
  if (!suyos.length) return []
  const lista = await listaNeoGeo()
  const quitados = new Set(juegos.map((j) => j.id))
  const padres = new Set((await listarJuegos()).filter((j) => j.sistema === 'neogeo' && !quitados.has(j.id)).map((j) => lista[romsetNeoGeo(j.nombreFichero)]?.[1]))
  return suyos.filter((j) => padres.has(romsetNeoGeo(j.nombreFichero)))
}

/**
 * Añade un disco de PlayStation (v0.37.0) o de Saturn (v0.54.0, `g.sistema`): se copia a los ficheros de la app por trozos, con su SHA-1
 * (el de los BIN o el CHD) como identificador. Si ya estaba, se borra la copia nueva; si estaba en otra consola (un
 * CHD, comprimido, no dice de cuál es), se puede pasar a esta (v0.94.1, `alEstarEnOtra`).
 */
export async function anadirDisco(g: GrupoDisco, alProgreso?: (fraccion: number) => void, alEstarEnOtra?: (juego: Juego) => Promise<boolean>, como: ComoAnadir = {}): Promise<ResultadoAnadir> {
  // Discos con número de un juego que ya está (v0.47.0): se le añaden en lugar de ser otro juego. Si hay
  // varios con ese nombre (discos sueltos sin juntar), al que tiene más discos (v0.51.8; antes, al primero)
  const candidatos = g.sistema === 'gc' ? await discosDelMismoGc(g) : g.base ? (await listarJuegos()).filter((j) => j.sistema === g.sistema && j.disco && !j.disco.principal.endsWith('.pbp') && numerosDeDisco(j.disco, j.nombreFichero)?.base === g.base) : []
  const mismoJuego = candidatos.sort((a, b) => listaDeDiscos(b.disco!).length - listaDeDiscos(a.disco!).length)[0]
  if (!como.solo && !como.estos && mismoJuego && !g.datos.some((f) => /\.pbp$/i.test(f.name))) return juntarDiscos(mismoJuego, g, alProgreso)
  if (como.sinDescargar) return anadirDiscoEnNube(g, alProgreso)
  // Un juego que vuelve de iCloud queda como estaba (v0.136.0): los nombres, las hojas y los .sbi de sus discos
  const previsto = como.solo ? await leerJuego(como.solo) : await elDeEsaHuella(g)
  if (como.estos && previsto && !como.estos.has(previsto.id)) return { tipo: 'otro', fichero: g.nombreFichero }
  const conSuForma = previsto?.enNube ? conForma(g, previsto.enNube.forma) : g
  const { disco, sha1, tam, porDisco } = await conPantallaEncendida(() => copiarDisco(conSuForma, alProgreso))
  // Un juego que estaba en iCloud (v0.125.0): por el SHA-1 de todo o, si se juntó de varias veces, por el de uno de sus discos
  const deNube = await elDeLaNube([sha1, ...(porDisco ?? [])], como.solo)
  if (deNube && !(como.estos && !como.estos.has(deNube.id))) {
    const faltan = g.base ? discosQueFaltan(g.numeros, Math.max(g.total ?? 0, deNube.enNube?.discos ?? 0) || null) : []
    const { copiaNube, ...suyo } = deVuelta(deNube, { tam, disco })
    // Con discos de menos, o con alguno más que antes (v0.137.0), lo que hay en Archivos no es el juego entero
    return ponerCopia(faltan.length || tam !== deNube.tam ? suyo : { ...suyo, copiaNube }, disco.carpeta, faltan)
  }
  if (como.solo || como.estos) {
    await borrarCarpetaDisco(disco.carpeta).catch(() => undefined)
    return { tipo: 'otro', fichero: g.nombreFichero }
  }
  const existente = await leerJuego(sha1)
  if (existente && existente.sistema !== g.sistema && existente.disco && (await alEstarEnOtra?.(existente))) {
    // Lo que es de la otra consola (su código, su región o su pack) no pasa; el nombre, la fecha y lo del usuario, sí
    const { serie: _s, region: _r, texturas: _t, traduccion: _i, new3ds: _n, ...suyo } = existente
    const juego: Juego = { ...suyo, sistema: g.sistema, titulo: g.titulo ?? '', tam, disco, ...(g.region ? { region: g.region } : {}), ...(g.serie ? { serie: g.serie } : {}) }
    return cambiarCopia(existente, juego)
  }
  if (existente) {
    await borrarCarpetaDisco(disco.carpeta).catch(() => undefined)
    return { tipo: 'repetido', juego: existente }
  }
  const id = (await idDeAntes(porDisco)) ?? sha1
  const juego: Juego = { id, nombre: g.nombre, sistema: g.sistema, titulo: g.titulo ?? '', nombreFichero: g.nombreFichero, tam, anadido: Date.now(), disco, ...(g.region ? { region: g.region } : {}), ...(g.serie ? { serie: g.serie } : {}), ...(g.new3ds ? { new3ds: true } : {}) }
  try {
    await guardarJuego(juego)
  } catch (e) {
    await borrarCarpetaDisco(disco.carpeta).catch(() => undefined)
    throw e
  }
  const faltan = g.base ? discosQueFaltan(g.numeros, g.total) : []
  return faltan.length ? { tipo: 'nuevo', juego, faltan } : { tipo: 'nuevo', juego }
}

/**
 * GameCube (v0.175.0): el número de disco de un juego de uno solo, que se guarda al juntarlo con otro. Lo dice la cabecera
 * de su fichero; los añadidos antes tampoco lo llevan
 */
async function conNumeroGc(j: Juego): Promise<Juego> {
  if (j.sistema !== 'gc' || !j.disco || !j.serie || j.disco.numeros?.length) return j
  const info = await ficheroDelDisco(j.disco, j.disco.principal).then(reconocerDiscoGc).catch(() => null)
  return { ...j, disco: { ...j.disco, numeros: [numeroGc(j.nombreFichero, info?.numero)], base: baseGc(j.serie) } }
}

/** Los juegos de GameCube con su número de disco, solo los que comparten código con otro: los demás no hay que leerlos (v0.175.0) */
export async function conNumerosGc(juegos: Juego[]): Promise<Juego[]> {
  const veces = new Map<string, number>()
  for (const j of juegos) if (j.serie) veces.set(j.serie, (veces.get(j.serie) ?? 0) + 1)
  return Promise.all(juegos.map((j) => (j.serie && veces.get(j.serie)! > 1 ? conNumeroGc(j) : j)))
}

/**
 * Los juegos de GameCube a los que se pueden añadir esos discos (v0.175.0): con el mismo código y sin alguno de ellos. Un
 * disco igual al único que tiene es otra versión del juego, y va aparte como siempre
 */
async function discosDelMismoGc(g: GrupoDisco): Promise<Juego[]> {
  if (!g.serie) return []
  const suyos = await Promise.all((await listarJuegos()).filter((j) => j.sistema === 'gc' && j.disco && j.serie === g.serie).map(conNumeroGc))
  return suyos.filter((j) => g.partes.length > 1 || (j.disco!.discos ?? 1) > 1 || g.partes.some((p) => !j.disco!.numeros?.includes(p.numero)))
}

/** El juego de la biblioteca que está en iCloud con uno de esos SHA-1 (v0.125.0); con `solo`, únicamente ese */
async function elDeLaNube(sumas: string[], solo?: string): Promise<Juego | undefined> {
  for (const s of sumas) {
    if (solo && s !== solo) continue
    const j = await leerJuego(s)
    if (j?.enNube) return j
  }
  return undefined
}

/** Guarda la ficha de un juego que vuelve al iPhone; si no se puede, borra la copia */
async function ponerCopia(juego: Juego, carpeta: string, faltan: number[] = []): Promise<ResultadoAnadir> {
  try {
    await guardarJuego(juego)
  } catch (e) {
    await borrarCarpetaDisco(carpeta).catch(() => undefined)
    throw e
  }
  devolver(juego.id)
  return faltan.length ? { tipo: 'descargado', juego, faltan } : { tipo: 'descargado', juego }
}

/** El juego de iCloud con la huella de esos ficheros, antes de copiarlos (v0.136.0) */
async function elDeEsaHuella(g: GrupoDisco): Promise<Juego | undefined> {
  const posibles = (await listarJuegos()).filter((j) => j.enNube?.huella && j.enNube.forma)
  if (!posibles.length) return undefined
  const huella = await huellaDe(g.datos)
  return posibles.find((j) => j.enNube!.huella === huella)
}

/** Un disco a la biblioteca sin copiarlo (v0.125.0): se lee entero para reconocerlo, y su fichero se queda donde está */
async function anadirDiscoEnNube(g: GrupoDisco, alProgreso?: (fraccion: number) => void): Promise<ResultadoAnadir> {
  const { sha1, tam, porDisco } = await conPantallaEncendida(() => sumaDeDisco(g, alProgreso))
  for (const s of [sha1, ...(porDisco ?? [])]) {
    const existente = await leerJuego(s)
    if (existente) return { tipo: 'repetido', juego: existente }
  }
  const juego: Juego = {
    id: (await idDeAntes(porDisco)) ?? sha1,
    nombre: g.nombre,
    sistema: g.sistema,
    titulo: g.titulo ?? '',
    nombreFichero: g.nombreFichero,
    tam,
    anadido: Date.now(),
    enNube: { fecha: Date.now(), huella: await huellaDe(g.datos), forma: formaDelGrupo(g), ...(g.discos > 1 ? { discos: g.discos } : {}) },
    copiaNube: { fecha: Date.now() },
    ...(g.region ? { region: g.region } : {}),
    ...(g.serie ? { serie: g.serie } : {}),
    ...(g.new3ds ? { new3ds: true } : {}),
  }
  await guardarJuego(juego)
  return { tipo: 'nuevo', juego }
}

/** Deja la ficha con su copia nueva y borra la de antes; si la ficha no se puede guardar, todo queda como estaba */
async function cambiarCopia(antes: Juego, { copiaNube: _c, guardadoNube: _g, traduccion: _t, ...juego }: Juego): Promise<ResultadoAnadir> {
  try {
    await guardarJuego(juego)
  } catch (e) {
    await borrarCarpetaDisco(juego.disco!.carpeta).catch(() => undefined)
    throw e
  }
  if (antes.disco) await borrarCarpetaDisco(antes.disco.carpeta).catch(() => undefined)
  registrar('info', 'Copia de un juego sustituida', { de: antes.sistema, a: juego.sistema })
  return { tipo: 'sustituido', juego, ...(antes.traduccion ? { sinTraduccion: true as const } : {}) }
}

/**
 * Añade un juego de PS Vita (v0.94.0): su .zip o .vpk (o los de una carpeta), ya descifrado. Se copia sin comprimir a
 * los ficheros de la app. Si está cifrado, no se copia y se dice qué hacer. Si ya estaba, `alEstar` pregunta si se
 * sustituye (v0.94.1: una copia incompleta no se podía cambiar por otra, y los gigas se copiaban para nada); la
 * partida es la misma
 */
export async function anadirJuegoVita(ficheros: File[], nombre: string, alProgreso?: (fraccion: number) => void, alEstar?: (juego: Juego) => Promise<boolean>, como: ComoAnadir = {}): Promise<ResultadoAnadir> {
  const juego = await abrirJuegoVita(ficheros)
  const motivo = motivoNoListo(juego)
  if (motivo) return { tipo: 'no-reconocido', fichero: nombre, motivo }
  if ((como.solo && como.solo !== idDeVita(juego)) || (como.estos && !como.estos.has(idDeVita(juego)))) return { tipo: 'otro', fichero: nombre }
  const yaEsta = await leerJuego(idDeVita(juego))
  if (como.sinDescargar) {
    if (yaEsta) return { tipo: 'repetido', juego: yaEsta }
    const tam = juego.ficheros.reduce((n, f) => n + f.tam, 0)
    const suelto: Juego = { id: idDeVita(juego), nombre: juego.titulo || nombreDesdeFichero(nombre), sistema: 'vita', titulo: juego.titulo, nombreFichero: nombre, tam, anadido: Date.now(), enNube: { fecha: Date.now() }, copiaNube: { fecha: Date.now() }, ...(juego.serie ? { serie: juego.serie } : {}) }
    await guardarJuego(suelto)
    return { tipo: 'nuevo', juego: suelto }
  }
  if (yaEsta && !yaEsta.enNube && !(await alEstar?.(yaEsta))) return { tipo: 'repetido', juego: yaEsta }
  const { disco, sha1, tam } = await conPantallaEncendida(() => copiarJuegoVita(ficheros, alProgreso))
  // La ficha de ahora, por si ha cambiado mientras se copiaba
  const existente = await leerJuego(sha1)
  if (existente?.enNube) return ponerCopia(deVuelta(existente, { tam, disco }), disco.carpeta)
  if (existente) return cambiarCopia(existente, { ...existente, titulo: juego.titulo, nombreFichero: nombre, tam, disco })
  const nuevo: Juego = { id: sha1, nombre: juego.titulo || nombreDesdeFichero(nombre), sistema: 'vita', titulo: juego.titulo, nombreFichero: nombre, tam, anadido: Date.now(), disco, ...(juego.serie ? { serie: juego.serie } : {}) }
  try {
    await guardarJuego(nuevo)
  } catch (e) {
    await borrarCarpetaDisco(disco.carpeta).catch(() => undefined)
    throw e
  }
  registrar('info', 'Juego de PS Vita añadido', { serie: juego.serie || 'ninguna', version: juego.version || 'ninguna', ficheros: juego.ficheros.length, mb: Math.round(tam / 1048576) })
  return { tipo: 'nuevo', juego: nuevo }
}

/**
 * Un juego de varios discos que vuelve (v0.51.9): un juego juntado (discos añadidos otro día o «Juntar
 * los discos») se queda con el identificador de su primer disco, y si se quitaba y se volvían a añadir
 * todos a la vez, o se recuperaba la copia en otro iPhone, salía otro (el de todos) y su tarjeta y sus
 * estados se quedaban sin juego. Si el de alguno de los discos tiene partida o estados y no tiene juego,
 * el juego nuevo se queda con él.
 */
export async function idDeAntes(porDisco: string[] | undefined): Promise<string | undefined> {
  for (const sha of porDisco ?? []) {
    if (await leerJuego(sha)) continue
    if ((await hayPartida(sha)) || (await contarEstados(sha)) > 0) {
      registrar('info', 'Disco con su partida de antes: el juego conserva su tarjeta y sus estados')
      return sha
    }
  }
  return undefined
}

/**
 * Añade a un juego los discos que faltaban (v0.47.0; GameCube, v0.175.0). El juego conserva su
 * identificador (su tarjeta de memoria y sus estados) y su nombre, salvo el que puso la app con el
 * número de disco dentro («Juego (Disc 1)»), que pasa a ser el del juego.
 */
async function juntarDiscos(j: Juego, g: GrupoDisco, alProgreso?: (fraccion: number) => void): Promise<ResultadoAnadir> {
  const plan = planJuntar((await conNumeroGc(j)).disco!, j.nombreFichero, g)
  if (!plan) return { tipo: 'repetido', juego: j }
  const { tam } = await copiarPlanJuntar(plan, alProgreso)
  const sinNumero = j.sistema === 'gc' ? nombreDesdeFichero(`${numeroDeDisco(j.nombreFichero).base}.x`) : g.nombre
  // Sobre la ficha de ahora, por si ha cambiado mientras se copiaba, y en una sola operación (v0.105.0)
  // La copia que hubiera en Archivos no lleva estos discos (v0.136.0)
  const conDiscos = ({ copiaNube: _c, guardadoNube: _g, ...ficha }: Juego): Juego => ({ ...ficha, nombre: ficha.nombre === nombreDesdeFichero(ficha.nombreFichero) ? sinNumero : ficha.nombre, tam: ficha.tam + tam, disco: plan.disco })
  let juego = await modificarJuego(j.id, conDiscos)
  if (!juego) {
    juego = conDiscos(j)
    await guardarJuego(juego)
  }
  registrar('info', 'Discos juntados con su juego', { anadidos: plan.anadidos.length, discos: plan.disco.discos })
  return { tipo: 'juntado', juego, anadidos: plan.anadidos, faltan: discosQueFaltan(plan.disco.numeros!, Math.max(g.total ?? 0, numeroDeDisco(j.nombreFichero).de ?? 0) || null) }
}

/**
 * Discos de un mismo juego de PlayStation que están en la biblioteca como juegos aparte (v0.50.0):
 * añadidos antes de que la app reconociera su número («Juego CD2», «Juego CD2 2»). `destino` es el que
 * se queda (el jugado o, si no hay, el de número más bajo); `sueltos`, los que se le juntan; `jugados`,
 * los que ya tienen partida, estados o texturas en HD y se dejan aparte para no perder nada.
 */
export interface DiscosSueltos {
  nombre: string
  destino: Juego
  sueltos: Juego[]
  jugados: Juego[]
}

export function buscarDiscosSueltos(juegos: Juego[], jugados: ReadonlySet<string>): DiscosSueltos[] {
  const grupos = new Map<string, { j: Juego; numeros: number[] }[]>()
  // Los juegos que ya tienen varios discos no se juntan con otro, pero reciben los sueltos de su mismo
  // nombre (v0.51.8): antes, «Juego (Disc 1)» y «(Disc 2)» juntos y «Juego CD3» y «CD4» sueltos quedaban
  // en dos juegos con tarjetas distintas
  const varios = new Map<string, { j: Juego; numeros: number[] }>()
  for (const j of juegos) {
    // Sin PBP, que no se junta
    if ((j.sistema !== 'psx' && j.sistema !== 'gc') || !j.disco || /\.pbp$/i.test(j.disco.principal)) continue
    const n = numerosDeDisco(j.disco, j.nombreFichero)
    // En GameCube, solo por el código del juego (`conNumerosGc`)
    if (!n || (j.sistema === 'gc' && !n.base.startsWith('gc:'))) continue
    if ((j.disco.discos ?? 1) > 1) {
      const antes = varios.get(n.base)
      if (!antes || n.numeros.length > antes.numeros.length) varios.set(n.base, { j, numeros: n.numeros })
      continue
    }
    const lista = grupos.get(n.base) ?? []
    lista.push({ j, numeros: n.numeros })
    grupos.set(n.base, lista)
  }
  const r: DiscosSueltos[] = []
  for (const [base, lista] of grupos) {
    const conVarios = varios.get(base)
    if (lista.length < (conVarios ? 1 : 2)) continue
    lista.sort((a, b) => a.numeros[0] - b.numeros[0])
    const destino = conVarios ?? lista.find((x) => jugados.has(x.j.id)) ?? lista[0]
    const tiene = new Set(destino.numeros)
    const sueltos: Juego[] = []
    const otrosJugados: Juego[] = []
    for (const x of lista) {
      if (x === destino) continue
      if (jugados.has(x.j.id)) otrosJugados.push(x.j)
      // El mismo disco dos veces: no se junta
      else if (!x.numeros.some((n) => tiene.has(n))) {
        sueltos.push(x.j)
        x.numeros.forEach((n) => tiene.add(n))
      }
    }
    if (sueltos.length) r.push({ nombre: numeroDeDisco(destino.j.nombreFichero).base, destino: destino.j, sueltos, jugados: otrosJugados })
  }
  return r
}

/**
 * Los juegos de PlayStation y de GameCube que se dejan aparte al juntar discos: con partida o con estados guardados, sin leerlos
 * (v0.51.8: cada estado de PlayStation ocupa unos 4 MB, y se leían todos en cada recarga de la biblioteca), o con un pack
 * de texturas en HD (v0.105.0: va en la carpeta del disco, que se borra al juntarlo)
 */
export async function juegosJugados(juegos: Juego[]): Promise<Set<string>> {
  const posibles = juegos.filter((j) => (j.sistema === 'psx' || j.sistema === 'gc') && j.disco)
  const marcas = await Promise.all(posibles.map(async (j) => !!j.texturas || (await hayPartida(j.id)) || (await contarEstados(j.id)) > 0))
  return new Set(posibles.filter((_, i) => marcas[i]).map((j) => j.id))
}

/** El comentario, la nota de la crítica y el sitio en el plan de un disco suelto, a su juego si no los tiene ya (v0.214.0) */
async function pasarLoApuntado(de: string, a: Juego): Promise<void> {
  const [nota, suya, critica, laSuya, plan] = await Promise.all([leerNota(de), leerNota(a.id), leerCritica(de), leerCritica(a.id), listarPlan()])
  if (nota && !suya?.texto.includes(nota.texto)) await guardarNota(a.id, suya?.texto ? `${suya.texto}\n\n${nota.texto}` : nota.texto)
  if (critica && !laSuya) await ponerCritica([{ ...critica, id: a.id }])
  const suyos = plan.filter((p) => p.id === de)
  const puestos = suyos.filter((p) => !plan.some((x) => x.id === a.id && x.ano === p.ano)).map((p) => ({ ...p, clave: clavePlan(p.ano, a.id), id: a.id, nombre: a.nombre, cambiado: Date.now() }))
  if (suyos.length) await ponerPlan(puestos, suyos.map((p) => p.clave))
  for (const l of vivas(await listarListas())) {
    if (!enLista(l, de)) continue
    await cambiarEnLista(l.id, [a.id], true)
    await cambiarEnLista(l.id, [de], false)
  }
}

/**
 * Junta los discos sueltos con su juego (v0.50.0): cada uno se copia a la carpeta del juego como si se
 * añadiera otro día (`juntarDiscos`), y después se quita el juego suelto y su copia. Devuelve cuántos se
 * han juntado.
 */
export async function juntarDiscosSueltos(grupo: DiscosSueltos, alProgreso?: (fraccion: number) => void): Promise<number> {
  let hechos = 0
  for (const [i, s] of grupo.sueltos.entries()) {
    const destino = await leerJuego(grupo.destino.id)
    const suelto = await leerJuego(s.id)
    if (!destino?.disco || !suelto?.disco || suelto.texturas) continue
    const { base, numero: delNombre } = numeroDeDisco(suelto.nombreFichero)
    const numero = suelto.sistema === 'gc' ? (await conNumeroGc(suelto)).disco?.numeros?.[0] : delNombre
    if (!numero) continue
    // Los ficheros del disco suelto, con el número en el nombre del principal para que se reconozca, y
    // su .sbi con el mismo nombre (v0.51.8; antes se quedaba fuera y se borraba con el suelto)
    const extension = suelto.disco.principal.split('.').pop()
    const sbi = suelto.disco.principal.replace(/\.[^.]+$/, '.sbi')
    const ficheros = (await ficherosDelDisco(suelto.disco)).map((f) =>
      f.name === suelto.disco!.principal ? new File([f], `${base} (Disc ${numero}).${extension}`) : f.name === sbi ? new File([f], `${base} (Disc ${numero}).sbi`) : f,
    )
    const { discos } = await agruparDiscos(ficheros)
    if (discos.length !== 1 || !discos[0].partes.length) continue
    const r = await juntarDiscos(destino, discos[0], (f) => alProgreso?.((i + f) / grupo.sueltos.length))
    if (r.tipo !== 'juntado') continue
    await pasarLoApuntado(suelto.id, destino)
    await soloAqui(() => quitarJuego(suelto.id))
    await borrarCaratula(suelto.id).catch(() => undefined)
    await borrarCarpetaDisco(suelto.disco.carpeta).catch(() => undefined)
    hechos++
  }
  registrar('info', 'Discos sueltos juntados', { juntados: hechos, de: grupo.sueltos.length })
  return hechos
}

/* ---- Juegos en iCloud (v0.125.0) ---- */

/** Lo que se lee de cada fichero para la huella */
const TROZO_HUELLA = 65_536
const TROZOS_HUELLA = 64

/**
 * Una señal de los datos de un juego que se saca leyendo unos 4 MB repartidos, en lugar de los gigas que pesa (v0.136.0):
 * el tamaño de cada fichero y trozos suyos de principio a fin. Sirve para saber que el fichero elegido es el que ya se
 * comprobó entero, no para comprobar una copia
 */
export async function huellaDe(datos: Blob[]): Promise<string> {
  const cada = Math.max(2, Math.floor(TROZOS_HUELLA / Math.max(1, datos.length)))
  const partes: BlobPart[] = [datos.map((d) => d.size).join(',')]
  for (const d of datos) {
    if (d.size <= cada * TROZO_HUELLA) partes.push(d)
    else
      for (let i = 0; i < cada; i++) {
        const en = Math.floor(((d.size - TROZO_HUELLA) * i) / (cada - 1))
        partes.push(d.slice(en, en + TROZO_HUELLA))
      }
  }
  return sha1(new Uint8Array(await new Blob(partes).arrayBuffer()))
}

/** El disco de un juego, sin su pack de texturas ni su traducción */
export function discoSinPack(j: Juego): Disco {
  const pack = new Set(ficherosDeMas(j))
  return { ...j.disco!, ficheros: j.disco!.ficheros.filter((n) => !pack.has(n)) }
}

/**
 * Lo que queda en la ficha de un juego de disco al quitar su descarga: la huella de sus datos y cómo estaba. Si no se
 * puede leer, el juego no se quita: sus hojas y sus .sbi pueden no estar en la copia
 */
async function recuerdoDelDisco(j: Juego): Promise<Pick<EnNube, 'huella' | 'forma'>> {
  if (!j.disco) return {}
  const { forma, datos } = await formaDelDisco(discoSinPack(j))
  return { huella: await huellaDe(datos), forma }
}

/** Lo que ocupa en el iPhone la copia de un juego: el juego, su pack de texturas y su traducción */
export const pesoDescarga = (j: Juego): number => (j.enNube ? 0 : j.tam + pesoDeMas(j))

/**
 * Quita del iPhone la copia de un juego y lo deja en la biblioteca: la ficha, la carátula, la partida, los estados, las
 * notas y los trucos se quedan. Primero la ficha y después los ficheros: si la app se cierra en medio, lo que sobra se
 * borra al abrirla (`limpiarDiscosQuitados`, `limpiarRomsHuerfanas`). Solo si la app ha comprobado que hay una copia
 * igual en Archivos (v0.136.0, `copiaNube`)
 */
export async function quitarDescarga(id: string): Promise<{ juego: Juego; bytes: number } | null> {
  const antes = await leerJuego(id)
  if (!antes || antes.enNube || !antes.copiaNube) return null
  const discos = antes.disco?.discos ?? 1
  const recuerdo = await recuerdoDelDisco(antes)
  let quitado = false
  const juego = await modificarJuego(id, (ahora) => {
    // Puede haber cambiado mientras se leía el disco
    if (ahora.enNube || !ahora.copiaNube || ahora.disco?.carpeta !== antes.disco?.carpeta || ahora.disco?.ficheros.length !== antes.disco?.ficheros.length) return ahora
    quitado = true
    const { disco: _d, texturas, traduccion, ...j } = ahora
    return { ...j, enNube: { fecha: Date.now(), ...recuerdo, ...(discos > 1 ? { discos } : {}), ...(texturas ? { pack: texturas.nombre } : {}), ...(traduccion ? { traduccion: traduccion.nombre } : {}) } }
  })
  if (!juego || !quitado) return null
  if (antes.disco) await borrarCarpetaDisco(antes.disco.carpeta)
  else await borrarRom(id)
  const bytes = pesoDescarga(antes)
  registrar('info', 'Descarga de un juego quitada', { sistema: antes.sistema, mb: Math.round(bytes / 1048576), pack: !!antes.texturas })
  return { juego, bytes }
}

/** El fichero de un juego para guardarlo en Archivos antes de quitar su descarga; null si son varios (un .cue con sus .bin) */
export async function ficheroParaArchivos(j: Juego): Promise<File | null> {
  const base = j.nombreFichero.replace(/\.[^.]+$/, '')
  if (j.disco) {
    if (j.sistema === 'vita' || j.disco.ficheros.length !== 1) return null
    const [f] = await ficherosDelDisco(j.disco)
    return new File([f], `${base}.${f.name.split('.').pop()}`, { type: 'application/octet-stream' })
  }
  const rom = await blobDeRom(j.id)
  if (!rom) return null
  // Lo guardado va sin comprimir: si venía en un .zip, con la extensión de su consola
  const ext = j.nombreFichero.split('.').pop()!.toLowerCase()
  const propia = ext !== 'zip' || j.sistema === 'neogeo' ? ext : EXTENSION_ROM[j.sistema]
  return propia ? new File([rom], `${base}.${propia}`, { type: 'application/octet-stream' }) : null
}

const EXTENSION_ROM: Partial<Record<Sistema, string>> = { gb: 'gb', gbc: 'gbc', gba: 'gba', nes: 'nes', snes: 'sfc', n64: 'z64', nds: 'nds', md: 'md', sms: 'sms', gg: 'gg' }

export type ResultadoDescarga = { tipo: 'bien'; juego: Juego; faltan?: number[] } | { tipo: 'mal'; motivo: string }

/** Lo que el usuario ha elegido para un juego concreto (v0.136.0) */
export type Elegido =
  | { tipo: 'disco'; grupo: GrupoDisco }
  | { tipo: 'cartucho'; fichero: File }
  | { tipo: 'vita'; ficheros: File[] }
  | { tipo: 'mal'; motivo: string }

/**
 * Cambia los .zip que guarda la app, y los que llevan un disco sin comprimir, por lo que llevan dentro (v0.136.0). Son
 * trozos del mismo fichero: no se copia nada. Van por grupos sin nombres repetidos: el mismo juego en dos consolas lleva
 * los mismos nombres dentro, y una hoja no puede coger los .bin de la otra. En `origen`, de qué .zip sale cada uno
 */
export async function abrirZips(ficheros: File[], origen?: Map<File, string>): Promise<File[][]> {
  const grupos: { nombres: Set<string>; ficheros: File[] }[] = []
  const poner = (nuevos: File[]) => {
    const nombres = nuevos.map((f) => f.name.normalize('NFC').toLowerCase())
    let g = grupos.find((x) => !nombres.some((n) => x.nombres.has(n)))
    if (!g) grupos.push((g = { nombres: new Set(), ficheros: [] }))
    for (const n of nombres) g.nombres.add(n)
    g.ficheros.push(...nuevos)
  }
  const sueltos: File[] = []
  for (const f of ficheros) {
    const dentro = /\.zip$/i.test(f.name) && ((await esZipDeLaApp(f)) || (await discoEnZip(leerBlob(f), f.size))) ? await trozosDeZip(f) : null
    if (dentro) {
      poner(dentro)
      for (const x of dentro) origen?.set(x, f.name)
    } else sueltos.push(f)
  }
  // Los demás, juntos: son como el usuario los ha elegido
  if (sueltos.length) poner(sueltos)
  return grupos.map((g) => g.ficheros)
}

/** Qué hay en los ficheros elegidos para volver a tener un juego, sin leerlos enteros */
export async function mirarElegidos(j: Juego, elegidos: File[]): Promise<Elegido> {
  if (j.sistema === 'vita') return { tipo: 'vita', ficheros: elegidos }
  const lotes = await abrirZips(elegidos)
  const grupos = await agruparDiscos(lotes[0] ?? [], consolaDe(j.sistema))
  if (lotes.length > 1 || grupos.discos.length > 1) return { tipo: 'mal', motivo: 'Has elegido varios juegos a la vez: elige solo los ficheros de este.' }
  let g = grupos.discos[0]
  if (g?.ps2OPsp && j.sistema === 'psp') g = (await agruparDiscos(g.datos, 'psp')).discos[0]
  if (g) return { tipo: 'disco', grupo: conForma(g, j.enNube?.forma) }
  if (grupos.incompletos.length || grupos.sinHoja.length) return { tipo: 'mal', motivo: 'Faltan ficheros del disco: elige juntos el .cue y todos sus .bin (o el .gdi y sus pistas).' }
  if (grupos.rechazados.length) return { tipo: 'mal', motivo: `No se puede abrir: ${grupos.rechazados[0].motivo}` }
  const f = await elCartucho(j, grupos.resto)
  if (!f || !seLeeEntero(f.name, f.size)) return { tipo: 'mal', motivo: motivoOtro(j) }
  if (/\.zip$/i.test(f.name) && (await discoEnZip(leerBlob(f), f.size))) return { tipo: 'mal', motivo: 'Es un .zip con un disco dentro: descomprímelo antes en Archivos (tócalo una vez) y elige lo que salga.' }
  return { tipo: 'cartucho', fichero: f }
}

/** El de este juego entre los elegidos (v0.137.0): en iCloud, los cartuchos de una consola van juntos en un .zip */
async function elCartucho(j: Juego, elegidos: File[]): Promise<File | undefined> {
  if (elegidos.length < 2) return elegidos[0]
  const base = (n: string) => n.replace(/\.[^.]+$/, '').normalize('NFC').toLowerCase()
  const parecido = (f: File) => Number([j.nombreFichero, j.nombre].some((n) => base(n) === base(f.name)))
  // Por su nombre se encuentra a la primera; si no, se leen los que pueden ser
  for (const f of elegidos.filter((x) => seLeeEntero(x.name, x.size) && (x.size === j.tam || /\.zip$/i.test(x.name) || parecido(x))).sort((a, b) => parecido(b) - parecido(a))) {
    const rom = leerRom(new Uint8Array(await f.arrayBuffer()), f.name)
    if (rom && (await sha1(rom.bytes)) === j.id) return f
  }
  return undefined
}

export const motivoOtro = (j: Juego): string => `Ese fichero no es el de «${j.nombre}»: puede ser otro juego u otra versión. No ha cambiado nada.`

/**
 * Vuelve a poner en el iPhone un juego que está en iCloud, con los ficheros que ha elegido el usuario. Solo vale el suyo:
 * si el SHA-1 es otro, no se guarda nada
 */
export async function descargarJuego(j: Juego, ficheros: File[], alProgreso?: (fraccion: number) => void): Promise<ResultadoDescarga> {
  const como: ComoAnadir = { solo: j.id }
  const inicio = Date.now()
  const e = await mirarElegidos(j, ficheros)
  if (e.tipo === 'mal') return e
  const r =
    e.tipo === 'vita'
      ? await anadirJuegoVita(e.ficheros, ficheros[0].name, alProgreso, undefined, como)
      : e.tipo === 'disco'
        ? await anadirDisco(e.grupo, alProgreso, undefined, como)
        : await anadirFichero(e.fichero.name, await e.fichero.arrayBuffer(), como)
  if (r.tipo === 'no-reconocido' && r.motivo) return { tipo: 'mal', motivo: `No se puede abrir: ${r.motivo}` }
  // «repetido»: ya se había descargado por otro lado
  if (r.tipo !== 'descargado' && r.tipo !== 'repetido') return { tipo: 'mal', motivo: motivoOtro(j) }
  registrar('info', 'Juego descargado otra vez', { sistema: j.sistema, mb: Math.round(r.juego.tam / 1048576), segundos: Math.round((Date.now() - inicio) / 1000) })
  return { tipo: 'bien', juego: r.juego, ...(r.tipo === 'descargado' && r.faltan?.length ? { faltan: r.faltan } : {}) }
}

/** Lo que se espera para borrar el disco de un juego quitado: el aviso con «Deshacer» dura 4 segundos */
const MS_DISCO_QUITADO = 30_000

/**
 * Quita un juego de la biblioteca (su ROM; la partida y los estados se conservan) y devuelve cómo deshacerlo. El disco
 * de un juego de PlayStation se queda medio minuto, para «Deshacer». La carátula se queda (v0.153.0, petición del
 * usuario): es la que enseñan las estadísticas y el diario de un juego que ya no está, y pesa unos 40 KB.
 */
export async function quitarDeLaBiblioteca(j: Juego): Promise<() => Promise<void>> {
  // La ROM se queda medio minuto en su sitio, como los discos (v0.220.0): leída para «Deshacer», una de DS son hasta 512 MB en la memoria
  const caratula = await leerCaratula(j.id)
  await quitarJuego(j.id, true)
  devolver(j.id)
  registrar('info', 'Juego quitado de la biblioteca')
  // El disco se borra cuando ya no se puede deshacer (v0.43.2): antes ocupaba sus cientos de megas
  // hasta volver a abrir la app, y quitar un juego para hacer sitio no hacía sitio
  const carpeta = j.disco?.carpeta
  setTimeout(() => {
    void leerJuego(j.id)
      .then((sigue) => (sigue && !sigue.enNube ? undefined : borrarRom(j.id)))
      .catch(() => undefined)
  }, MS_DISCO_QUITADO)
  if (carpeta) {
    setTimeout(() => {
      void listarJuegos()
        .then(async (juegos) => {
          if (juegos.some((x) => x.disco?.carpeta === carpeta)) return
          await borrarCarpetaDisco(carpeta)
          registrar('info', 'Disco de un juego quitado borrado')
        })
        .catch(() => undefined)
    }, MS_DISCO_QUITADO)
  }
  return async () => {
    await guardarJuego(j)
    if (caratula) await guardarCaratula(caratula)
    registrar('info', 'Quitar juego deshecho')
  }
}

let discosLimpios = false

/** Una vez por apertura de la app: borra los discos de juegos quitados (ya sin «Deshacer»). */
export async function limpiarDiscosQuitados(): Promise<void> {
  if (discosLimpios) return
  discosLimpios = true
  const juegos = await listarJuegos()
  // Sin ningún juego no se borra nada (v0.82.0): los discos no se pierden si la lista no se ha podido leer bien
  if (!juegos.length) return
  // Los de iCloud tienen una carpeta con lo que aprende el traductor de su código (v0.136.0)
  const enUso = new Set(juegos.flatMap((j) => (j.disco ? [j.disco.carpeta] : j.enNube ? [carpetaPrestada(j.id)] : [])))
  const borrados = await limpiarDiscosHuerfanos(enUso)
  if (borrados) registrar('info', 'Discos de juegos quitados borrados', { borrados })
  const sobras = await limpiarSobrasDeDiscos(juegos.flatMap((j) => (j.disco ? [{ carpeta: j.disco.carpeta, ficheros: [...j.disco.ficheros, ...ficherosDeMas(j)] }] : [])))
  if (sobras) registrar('info', 'Copias a medias borradas', { ficheros: sobras })
}

let romsRevisadas = false

/**
 * Una vez por apertura (v0.82.0): pasa a ficheros las ROMs que siguen en IndexedDB, sin prisa y nunca con un
 * juego abierto (`seguir`), y borra las que se quedaron sin juego.
 */
export async function revisarRoms(seguir: () => boolean): Promise<void> {
  if (romsRevisadas || !seguir()) return
  romsRevisadas = true
  const r = await moverRomsAFicheros(seguir)
  if (r.movidas || r.error) registrar(r.error ? 'aviso' : 'info', 'ROMs pasadas a ficheros', r)
  // Las que quedan, la próxima vez que se vuelva al inicio
  if (r.quedan && r.movidas && !r.error) romsRevisadas = false
  const borradas = await limpiarRomsHuerfanas()
  if (borradas) registrar('info', 'ROMs sin juego borradas', { borradas })
}

export type OrdenBiblioteca = 'reciente' | 'nombre' | 'tiempo' | 'anadido' | 'nota' | 'tamano' | 'critica' | 'duracion' | 'impacto' | 'tactil'

/** Los órdenes de la biblioteca (v0.178.0): su nombre y cómo se dice cada sentido, el de siempre y el contrario */
export const ORDENES: { orden: OrdenBiblioteca; nombre: string; sentidos: [string, string] }[] = [
  { orden: 'reciente', nombre: 'Últimos jugados', sentidos: ['Primero el último', 'Primero el más antiguo'] },
  { orden: 'tiempo', nombre: 'Horas jugadas', sentidos: ['De más a menos', 'De menos a más'] },
  { orden: 'nombre', nombre: 'Nombre', sentidos: ['De la A a la Z', 'De la Z a la A'] },
  { orden: 'nota', nombre: 'Mi nota', sentidos: ['De mejor a peor', 'De peor a mejor'] },
  { orden: 'critica', nombre: 'Metacritic', sentidos: ['De mejor a peor', 'De peor a mejor'] },
  { orden: 'impacto', nombre: 'Impacto histórico', sentidos: ['De mayor a menor', 'De menor a mayor'] },
  { orden: 'tactil', nombre: 'Fácil sin mando', sentidos: ['De más fácil a más difícil', 'De más difícil a más fácil'] },
  { orden: 'duracion', nombre: 'Duración', sentidos: ['De más corto a más largo', 'De más largo a más corto'] },
  { orden: 'anadido', nombre: 'Fecha en que se añadieron', sentidos: ['Primero el último', 'Primero el más antiguo'] },
  { orden: 'tamano', nombre: 'Tamaño', sentidos: ['De mayor a menor', 'De menor a mayor'] },
]

const porNombre = (a: Juego, b: Juego) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' })

/** Sin acentos ni mayúsculas, para buscar. */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

interface Orden {
  orden?: OrdenBiblioteca
  /** En el sentido contrario al de siempre (v0.178.0) */
  inverso?: boolean
  /** Tiempo jugado y nota de cada juego */
  tiempos?: Map<string, number>
  notas?: Map<string, number>
  /** Nota de la crítica y horas que dura (v0.191.0) */
  critica?: Map<string, DatosCritica>
}

/** En los dos sentidos, los que no tienen el dato (sin jugar, sin nota) van al final, por nombre */
export function ordenarJuegos(juegos: Juego[], { orden = 'reciente', inverso = false, tiempos = new Map(), notas = new Map(), critica = new Map() }: Orden = {}): Juego[] {
  // Lo que dura va del más corto al más largo; lo demás, de más a menos
  const sentido = inverso === (orden === 'duracion') ? 1 : -1
  const lista = [...juegos]
  if (orden === 'nombre') return lista.sort((a, b) => porNombre(a, b) * sentido)
  const dato = (j: Juego): number | undefined => {
    if (orden === 'nota') return notas.get(j.id)
    if (orden === 'critica') return critica.get(j.id)?.nota
    if (orden === 'impacto') return critica.get(j.id)?.impacto
    if (orden === 'tactil') return critica.get(j.id)?.tactil
    if (orden === 'duracion') return horasDe(critica.get(j.id))
    if (orden === 'tiempo') return tiempos.get(j.id) || undefined
    return (orden === 'anadido' ? j.anadido : orden === 'tamano' ? j.tam : j.ultimaVez) || undefined
  }
  return lista.sort((a, b) => {
    const [x, y] = [dato(a), dato(b)]
    if (x === undefined || y === undefined) return x === y ? porNombre(a, b) : x === undefined ? 1 : -1
    return (y - x) * sentido || porNombre(a, b)
  })
}

export const NOMBRE_ESTADO: Record<EstadoJuego, string> = { pendiente: 'Pendiente', probando: 'Probando', jugando: 'Jugando', terminado: 'Terminado', abandonado: 'Abandonado' }
export const ESTADOS: EstadoJuego[] = ['pendiente', 'probando', 'jugando', 'terminado', 'abandonado']

/**
 * Estado de un juego: el que ha elegido el usuario o, si no, «probando» si ya se ha abierto y «pendiente» si no.
 * «jugando» (v0.153.0) es solo lo que marca el usuario.
 */
export function estadoDe(j: Juego): EstadoJuego {
  return j.estado ?? (j.ultimaVez ? 'probando' : 'pendiente')
}

/** El juego con su estado nuevo; al terminarlo se anota la fecha, y al cambiar a otro se quita. */
export function conEstado(j: Juego, estado: EstadoJuego, ahora = Date.now()): Juego {
  return { ...j, estado, terminado: estado === 'terminado' ? (j.estado === 'terminado' && j.terminado ? j.terminado : ahora) : undefined }
}

/** Al abrir un juego pendiente, pasa a «probando» (v0.153.0; antes, a «jugando»). Lo demás no cambia. */
export function alAbrir(j: Juego, ahora = Date.now()): Juego {
  return { ...j, ultimaVez: ahora, estado: j.estado === 'pendiente' ? 'probando' : j.estado }
}

/** Cuántos juegos hay en cada estado. */
export function resumenEstados(juegos: Juego[]): Record<EstadoJuego, number> {
  const r: Record<EstadoJuego, number> = { pendiente: 0, probando: 0, jugando: 0, terminado: 0, abandonado: 0 }
  for (const j of juegos) r[estadoDe(j)]++
  return r
}

/** Terminados, del más reciente al más antiguo. */
export function terminados(juegos: Juego[]): Juego[] {
  return juegos.filter((j) => estadoDe(j) === 'terminado').sort((a, b) => (b.terminado ?? 0) - (a.terminado ?? 0))
}

/**
 * Para «Seguir jugando» en el inicio (v0.15.0), del más reciente al más antiguo. Si el usuario ha marcado alguno como
 * «jugando», solo esos (v0.153.0, decisión suya: muchos los abre solo para probarlos); si no, los últimos abiertos,
 * sin los terminados ni los abandonados.
 */
export function seguirJugando(juegos: Juego[], cuantos = 5): Juego[] {
  const marcados = juegos.filter((j) => estadoDe(j) === 'jugando')
  const lista = marcados.length ? marcados : juegos.filter((j) => j.ultimaVez && estadoDe(j) !== 'terminado' && estadoDe(j) !== 'abandonado')
  return lista.sort((a, b) => (b.ultimaVez ?? 0) - (a.ultimaVez ?? 0) || porNombre(a, b)).slice(0, cuantos)
}

/**
 * Biblioteca lista para mostrar (v0.14.0): los del estado elegido (v0.15.0) que coinciden con la búsqueda (cada palabra en el
 * nombre o en el título de la ROM, sin acentos ni mayúsculas), en el orden elegido y con los
 * favoritos aparte, primero.
 */
export function prepararBiblioteca(
  juegos: Juego[],
  { texto = '', estado = 'todos', filtro = {}, ...como }: Orden & { texto?: string; estado?: EstadoJuego | 'todos'; filtro?: FiltroCritica } = {},
): { favoritos: Juego[]; resto: Juego[] } {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean)
  const coinciden = juegos.filter((j) => {
    if (estado !== 'todos' && estadoDe(j) !== estado) return false
    if (!pasaFiltro(como.critica?.get(j.id), filtro, como.notas?.get(j.id))) return false
    const donde = normalizar(`${j.nombre} ${j.titulo}`)
    return palabras.every((p) => donde.includes(p))
  })
  const ordenados = ordenarJuegos(coinciden, como)
  return { favoritos: ordenados.filter((j) => j.favorito), resto: ordenados.filter((j) => !j.favorito) }
}

/**
 * Consolas del inicio (v0.26.0, decisión del usuario): las que tienen juegos, de la más jugada a la
 * menos (tiempo de todas las sesiones, aunque el juego ya no esté), y a igual tiempo, la que tiene
 * más juegos y después el orden de siempre. Las que no tienen juegos van aparte, al final.
 */
export function ordenarConsolas(juegos: Pick<Juego, 'sistema'>[], sesiones: { sistema: Sistema; ms: number }[]): { conJuegos: Consola[]; sinJuegos: Consola[] } {
  const tiempo = new Map<Consola, number>()
  for (const s of sesiones) tiempo.set(consolaDe(s.sistema), (tiempo.get(consolaDe(s.sistema)) ?? 0) + s.ms)
  const cuantos = (c: Consola) => juegos.filter((j) => CONSOLAS_APP[c].sistemas.includes(j.sistema)).length
  // Las que solo se juegan en el ordenador (v0.222.0), solo si tienen juegos
  const todas: Consola[] = [...CONSOLAS, ...CONSOLAS_ORDENADOR]
  const conJuegos = todas.filter((c) => cuantos(c) > 0).sort(
    (a, b) => (tiempo.get(b) ?? 0) - (tiempo.get(a) ?? 0) || cuantos(b) - cuantos(a) || todas.indexOf(a) - todas.indexOf(b),
  )
  // En el ordenador, sin juegos solo las que ya se juegan allí
  const vacias = import.meta.env.MODE === 'ordenador' ? [...CONSOLAS.filter((c) => c === 'ps2' || c === 'gc' || c === 'psx'), ...CONSOLAS_ORDENADOR] : CONSOLAS
  return { conJuegos, sinJuegos: vacias.filter((c) => cuantos(c) === 0) }
}
