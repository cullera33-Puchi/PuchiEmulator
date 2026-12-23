/**
 * La captura de un dibujo de PlayStation en alta resolución que no cuadra con el de siempre (v0.109.0): lo que había en la
 * tarjeta gráfica, lo que apunta el núcleo en unos fotogramas y las dos imágenes de cada uno. Sirve para reproducirlo fuera
 * con las mismas texturas. Un número con lo que ocupa la ficha, la ficha en JSON (con el nombre y el tamaño de cada trozo)
 * y los trozos seguidos, todo con gzip
 */
export async function comprimirCaptura(datos: Record<string, unknown>, trozos: Record<string, Uint8Array>): Promise<Uint8Array> {
  const lista = Object.entries(trozos)
  const ficha = new TextEncoder().encode(JSON.stringify({ formato: 'puchiemulator-dibujo-psx', version: 1, ...datos, trozos: lista.map(([n, d]) => [n, d.length]) }))
  const cabecera = new Uint8Array(4)
  new DataView(cabecera.buffer).setUint32(0, ficha.length, true)
  const gz = new Blob([cabecera, ficha, ...lista.map(([, d]) => d)] as BlobPart[]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(gz).arrayBuffer())
}

/** Al revés: la ficha y los trozos */
export async function abrirCaptura(gz: Uint8Array): Promise<{ datos: Record<string, unknown>; trozos: Record<string, Uint8Array> }> {
  const d = new Uint8Array(await new Response(new Blob([gz as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  const n = new DataView(d.buffer).getUint32(0, true)
  const { trozos: lista, ...datos } = JSON.parse(new TextDecoder().decode(d.subarray(4, 4 + n))) as { trozos: [string, number][] }
  const trozos: Record<string, Uint8Array> = {}
  let i = 4 + n
  for (const [nombre, largo] of lista) {
    trozos[nombre] = d.subarray(i, i + largo)
    i += largo
  }
  return { datos, trozos }
}
