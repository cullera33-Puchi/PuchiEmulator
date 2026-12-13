import { describe, expect, it } from 'vitest'
import { filtrarWebGl } from './filtroWebgl'

/** Un contexto de mentira que apunta cada llamada que le llega */
class GlFalso {
  llamadas: string[] = []
  useProgram(p: unknown) {
    this.llamadas.push(`useProgram ${String(p)}`)
  }
  enable(cap: number) {
    this.llamadas.push(`enable ${cap}`)
  }
  activeTexture(u: number) {
    this.llamadas.push(`activeTexture ${u}`)
  }
  bindTexture(t: number, tex: unknown) {
    this.llamadas.push(`bindTexture ${t} ${String(tex)}`)
  }
  bindBuffer(t: number, b: unknown) {
    this.llamadas.push(`bindBuffer ${t} ${String(b)}`)
  }
  bufferData(t: number, datos: Uint8Array, uso: number) {
    this.llamadas.push(`bufferData ${t} ${datos.length} ${uso}`)
  }
  deleteProgram(p: unknown) {
    this.llamadas.push(`deleteProgram ${String(p)}`)
  }
  bindVertexArray(v: unknown) {
    this.llamadas.push(`bindVertexArray ${String(v)}`)
  }
  deleteVertexArray(v: unknown) {
    this.llamadas.push(`deleteVertexArray ${String(v)}`)
  }
}

const UNIFORM = 0x8a11
const TEXTURE0 = 0x84c0

describe('filtro de llamadas a WebGL de la PS2 (v0.59.4)', () => {
  it('se salta lo que repite el estado puesto, y solo en ese contexto', () => {
    const gl = new GlFalso()
    const otro = new GlFalso()
    const saltadas = filtrarWebGl(gl as unknown as WebGL2RenderingContext)
    const g = gl as unknown as GlFalso
    g.useProgram('a')
    g.useProgram('a')
    g.enable(1)
    g.enable(1)
    g.useProgram('b')
    expect(gl.llamadas).toEqual(['useProgram a', 'enable 1', 'useProgram b'])
    expect(saltadas()).toBe(2)
    // Borrar el programa en uso deja de darlo por sabido
    g.deleteProgram('b')
    g.useProgram('b')
    expect(gl.llamadas.slice(-2)).toEqual(['deleteProgram b', 'useProgram b'])
    // El otro contexto (otra consola, el pintor) no cambia
    otro.useProgram('a')
    otro.useProgram('a')
    expect(otro.llamadas).toEqual(['useProgram a', 'useProgram a'])
  })

  it('las texturas van por unidad, y el búfer de parámetros se enlaza solo al subir datos distintos', () => {
    // Las texturas y los búferes son objetos, como en WebGL
    const t1 = { toString: () => 't1' }
    const u = { toString: () => 'u' }
    const gl = new GlFalso()
    filtrarWebGl(gl as unknown as WebGL2RenderingContext)
    gl.bindTexture(0x0de1, t1)
    gl.activeTexture(TEXTURE0 + 1)
    gl.bindTexture(0x0de1, t1)
    gl.bindTexture(0x0de1, t1)
    expect(gl.llamadas).toEqual([`bindTexture ${0x0de1} t1`, `activeTexture ${TEXTURE0 + 1}`, `bindTexture ${0x0de1} t1`])
    gl.llamadas = []
    gl.bindBuffer(UNIFORM, u)
    expect(gl.llamadas).toEqual([])
    gl.bufferData(UNIFORM, new Uint8Array([1, 2, 3]), 1)
    gl.bindBuffer(UNIFORM, u)
    gl.bufferData(UNIFORM, new Uint8Array([1, 2, 3]), 1)
    gl.bufferData(UNIFORM, new Uint8Array([1, 2, 4]), 1)
    expect(gl.llamadas).toEqual([`bindBuffer ${UNIFORM} u`, `bufferData ${UNIFORM} 3 1`, `bufferData ${UNIFORM} 3 1`])
  })

  it('al borrar el VAO enlazado, el búfer de índices deja de darse por sabido', () => {
    const ELEMENTOS = 0x8893
    const v = { toString: () => 'v' }
    const i = { toString: () => 'i' }
    const gl = new GlFalso()
    filtrarWebGl(gl as unknown as WebGL2RenderingContext)
    gl.bindVertexArray(v)
    gl.bindBuffer(ELEMENTOS, i)
    gl.bindBuffer(ELEMENTOS, i)
    expect(gl.llamadas).toEqual(['bindVertexArray v', `bindBuffer ${ELEMENTOS} i`])
    // Queda el VAO de siempre, que no tiene ese búfer: hay que volver a enlazarlo
    gl.deleteVertexArray(v)
    gl.bindBuffer(ELEMENTOS, i)
    expect(gl.llamadas.slice(-2)).toEqual(['deleteVertexArray v', `bindBuffer ${ELEMENTOS} i`])
  })
})
