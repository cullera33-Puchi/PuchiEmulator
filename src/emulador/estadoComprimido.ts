/** Estados de las consolas con mucha memoria (GameCube y, desde la v0.87.0, Dreamcast) sin sus páginas vacías. */

/**
 * Estados sin las páginas vacías. El estado de Dolphin ocupa unos 90 MB (la memoria de la consola, la del
 * sonido, la memoria virtual que imita sin MMU, de 32 MB, y la imagen a la resolución interna), y buena
 * parte son ceros: con el programa de prueba, 89,9 MB de 90. Se guardan solo las páginas de 4 KB con algo,
 * con un mapa de bits delante. Se hace aquí, al momento (unos 25 ms por estado en un ordenador), porque
 * guardar y cargar un estado van sin esperas en el motor; comprimir con deflate tardaba más de medio segundo.
 * Formato: «PGCE», versión (1), tamaño de la página (u32), tamaño del estado (u32), el mapa (un bit por
 * página, de la primera a la última) y las páginas con algo, una detrás de otra (la última, quizá más corta).
 */
const MAGIA_ESTADO = [0x50, 0x47, 0x43, 0x45]
const VERSION_ESTADO = 1
const PAGINA_ESTADO = 4096
const CABECERA_ESTADO = 13

/** Si el estado va sin las páginas vacías (`comprimirEstado`) */
export function estadoComprimido(datos: Uint8Array): boolean {
  return datos.length >= CABECERA_ESTADO && MAGIA_ESTADO.every((b, i) => datos[i] === b)
}

/** Si una página del estado es todo ceros (de cuatro en cuatro bytes cuando se puede) */
function paginaVacia(datos: Uint8Array, palabras: Uint32Array | null, desde: number, hasta: number): boolean {
  let i = desde
  if (palabras) {
    const fin4 = hasta >> 2
    for (let k = desde >> 2; k < fin4; k++) if (palabras[k] !== 0) return false
    i = fin4 << 2
  }
  for (; i < hasta; i++) if (datos[i] !== 0) return false
  return true
}

export function comprimirEstado(datos: Uint8Array): Uint8Array {
  const paginas = Math.ceil(datos.length / PAGINA_ESTADO)
  const mapa = new Uint8Array(Math.ceil(paginas / 8))
  const palabras = datos.byteOffset % 4 === 0 ? new Uint32Array(datos.buffer, datos.byteOffset, datos.length >> 2) : null
  let llenas = 0
  for (let p = 0; p < paginas; p++) {
    const desde = p * PAGINA_ESTADO
    const hasta = Math.min(datos.length, desde + PAGINA_ESTADO)
    if (paginaVacia(datos, palabras, desde, hasta)) continue
    mapa[p >> 3] |= 1 << (p & 7)
    llenas += hasta - desde
  }
  const salida = new Uint8Array(CABECERA_ESTADO + mapa.length + llenas)
  const vista = new DataView(salida.buffer)
  salida.set(MAGIA_ESTADO, 0)
  salida[4] = VERSION_ESTADO
  vista.setUint32(5, PAGINA_ESTADO, true)
  vista.setUint32(9, datos.length, true)
  salida.set(mapa, CABECERA_ESTADO)
  let pos = CABECERA_ESTADO + mapa.length
  for (let p = 0; p < paginas; p++) {
    if (!(mapa[p >> 3] & (1 << (p & 7)))) continue
    const desde = p * PAGINA_ESTADO
    const trozo = datos.subarray(desde, Math.min(datos.length, desde + PAGINA_ESTADO))
    salida.set(trozo, pos)
    pos += trozo.length
  }
  return salida
}

/** El estado entero otra vez. Uno sin comprimir se devuelve tal cual; null si está roto. */
export function descomprimirEstado(datos: Uint8Array): Uint8Array | null {
  if (!estadoComprimido(datos)) return datos
  if (datos[4] !== VERSION_ESTADO) return null
  const vista = new DataView(datos.buffer, datos.byteOffset, datos.length)
  const pagina = vista.getUint32(5, true)
  const tam = vista.getUint32(9, true)
  if (pagina === 0) return null
  const paginas = Math.ceil(tam / pagina)
  const mapa = datos.subarray(CABECERA_ESTADO, CABECERA_ESTADO + Math.ceil(paginas / 8))
  const salida = new Uint8Array(tam)
  let pos = CABECERA_ESTADO + mapa.length
  for (let p = 0; p < paginas; p++) {
    if (!(mapa[p >> 3] & (1 << (p & 7)))) continue
    const desde = p * pagina
    const largo = Math.min(tam, desde + pagina) - desde
    if (pos + largo > datos.length) return null
    salida.set(datos.subarray(pos, pos + largo), desde)
    pos += largo
  }
  return pos === datos.length ? salida : null
}

/** El estado con sus páginas ya juntas (GameCube, v0.235.0: lo hace el núcleo en su memoria): el mismo formato que `comprimirEstado` */
export function montarEstado(tam: number, mapa: Uint8Array, paginas: Uint8Array): Uint8Array {
  const salida = new Uint8Array(CABECERA_ESTADO + mapa.length + paginas.length)
  const vista = new DataView(salida.buffer)
  salida.set(MAGIA_ESTADO, 0)
  salida[4] = VERSION_ESTADO
  vista.setUint32(5, PAGINA_ESTADO, true)
  vista.setUint32(9, tam, true)
  salida.set(mapa, CABECERA_ESTADO)
  salida.set(paginas, CABECERA_ESTADO + mapa.length)
  return salida
}

/** El estado entero donde diga `sitio` (en la memoria del núcleo), sin otra copia. False si está roto o no hay sitio */
export function ponerEstado(datos: Uint8Array, sitio: (tam: number) => Uint8Array | null): boolean {
  if (!estadoComprimido(datos)) {
    const destino = sitio(datos.length)
    destino?.set(datos)
    return !!destino
  }
  if (datos[4] !== VERSION_ESTADO) return false
  const vista = new DataView(datos.buffer, datos.byteOffset, datos.length)
  const pagina = vista.getUint32(5, true)
  const tam = vista.getUint32(9, true)
  if (pagina === 0) return false
  const paginas = Math.ceil(tam / pagina)
  const mapa = datos.subarray(CABECERA_ESTADO, CABECERA_ESTADO + Math.ceil(paginas / 8))
  const llena = (p: number) => (mapa[p >> 3] & (1 << (p & 7))) !== 0
  let llenas = 0
  for (let p = 0; p < paginas; p++) if (llena(p)) llenas += Math.min(tam, (p + 1) * pagina) - p * pagina
  let pos = CABECERA_ESTADO + mapa.length
  if (pos + llenas !== datos.length) return false
  const destino = sitio(tam)
  if (!destino) return false
  // Por tiras de páginas seguidas, llenas o vacías
  for (let p = 0; p < paginas; ) {
    const si = llena(p)
    let q = p + 1
    while (q < paginas && llena(q) === si) q++
    const desde = p * pagina
    const hasta = Math.min(tam, q * pagina)
    if (si) {
      destino.set(datos.subarray(pos, pos + hasta - desde), desde)
      pos += hasta - desde
    } else destino.fill(0, desde, hasta)
    p = q
  }
  return true
}
