const MITAD = 128
const OPACO = 243

/**
 * Prepara una imagen de un pack de PlayStation (v0.104.0): a la medida justa y con el alfa como lo lee el sombreador de
 * `DibujoPsx`. 0, transparente; 128, un punto semitransparente si el dibujo lo es; 255, opaco.
 *
 * `marcada`: su nombre dice «STP», y lo que no es opaco del todo es semitransparente; transparente solo es lo que está
 * vacío del todo. En las demás, lo que no llega a la mitad es transparente, y el resto, opaco. Es lo que hace DuckStation,
 * con el que se preparan los packs: hasta la v0.108.0, un fondo casi transparente salía opaco y tapaba lo de debajo
 */
export function ajustarImagen(d: Uint8Array, w: number, h: number, ancho: number, alto: number, marcada: boolean): Uint8Array {
  for (let i = 3; i < w * h * 4; i += 4) {
    const a = d[i]
    if (marcada) d[i] = a >= OPACO ? 255 : a || d[i - 1] || d[i - 2] || d[i - 3] ? 128 : 0
    else d[i] = a >= MITAD ? 255 : 0
  }
  const s = w === ancho && h === alto ? d : medir(d, w, h, ancho, alto)
  // Los transparentes toman el color de al lado: al suavizar, el borde no se oscurece
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4
      if (s[i + 3]) continue
      const v = x + 1 < ancho && s[i + 7] ? i + 4 : x && s[i - 1] ? i - 4 : y + 1 < alto && s[i + ancho * 4 + 3] ? i + ancho * 4 : y && s[i - ancho * 4 + 3] ? i - ancho * 4 : -1
      if (v >= 0) s.copyWithin(i, v, v + 3)
    }
  return s
}

/** A otra medida: la media de los puntos que caen en cada uno, sin contar los transparentes */
function medir(d: Uint8Array, w: number, h: number, ancho: number, alto: number): Uint8Array {
  const s = new Uint8Array(ancho * alto * 4)
  for (let y = 0; y < alto; y++) {
    const y0 = Math.floor((y * h) / alto)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / alto))
    for (let x = 0; x < ancho; x++) {
      const x0 = Math.floor((x * w) / ancho)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / ancho))
      let [r, g, b, n, semi] = [0, 0, 0, 0, 0]
      for (let v = y0; v < y1; v++)
        for (let u = x0; u < x1; u++) {
          const i = (v * w + u) * 4
          if (!d[i + 3]) continue
          r += d[i]
          g += d[i + 1]
          b += d[i + 2]
          n++
          if (d[i + 3] === 128) semi++
        }
      if (n * 2 < (y1 - y0) * (x1 - x0)) continue
      const i = (y * ancho + x) * 4
      s[i] = r / n
      s[i + 1] = g / n
      s[i + 2] = b / n
      s[i + 3] = semi * 2 > n ? 128 : 255
    }
  }
  return s
}
