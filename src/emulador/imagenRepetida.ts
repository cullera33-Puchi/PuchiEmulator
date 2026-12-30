/**
 * Imágenes iguales a la anterior (v0.206.0). Muchos juegos vuelven a dibujar lo mismo en cada refresco: en un menú o con un
 * texto en pantalla, Xenogears hacía 60 imágenes por segundo y solo cambiaban 16. Pintarlas y llevarlas a la página cuesta
 * tanto como las que cambian, y a la pantalla del iPhone le quita el descanso. La comparación es punto por punto: una imagen
 * con un solo punto distinto se enseña
 */

/** Una repetida se vuelve a enseñar pasado este tiempo: si el iPhone hubiera perdido la de la pantalla, vuelve enseguida */
export const MS_REPETIR = 500

export class ImagenRepetida {
  private ultima = new Uint32Array(0)
  private ancho = 0

  /** Si no es la misma que la de la vez anterior, que se queda guardada para la siguiente */
  cambia(v: { datos: Uint8Array; ancho: number }): boolean {
    const n = v.datos.length >> 2
    const d = new Uint32Array(v.datos.buffer, v.datos.byteOffset, n)
    const u = this.ultima
    if (v.ancho !== this.ancho || n !== u.length) {
      this.ultima = d.slice()
      this.ancho = v.ancho
      return true
    }
    let i = 0
    while (i < n && d[i] === u[i]) i++
    if (i === n) return false
    u.set(i ? d.subarray(i) : d, i)
    return true
  }
}
