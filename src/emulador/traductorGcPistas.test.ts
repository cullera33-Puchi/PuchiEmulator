import { describe, expect, it } from 'vitest'

/**
 * GameCube (v0.132.0): cada módulo traducido lleva las pistas de lo que casi nunca pasa (sección metadata.code.branch_hint),
 * que tienen que caer justo en un `if` o en un `br_if`. Con una mal puesta, el motor las descartaría todas sin avisar
 */
const INICIO = 0x80003100

function dolCon(palabras: number[]): Uint8Array {
  const dol = new Uint8Array(0x100 + palabras.length * 4)
  const v = new DataView(dol.buffer)
  v.setUint32(0x00, 0x100)
  v.setUint32(0x48, INICIO)
  v.setUint32(0x90, palabras.length * 4)
  v.setUint32(0xe0, INICIO)
  palabras.forEach((p, i) => v.setUint32(0x100 + i * 4, p))
  return dol
}

// Llamadas, un bucle, memoria y decimales, que son los que llevan pistas
const PROGRAMA = [
  0x7fe802a6, // mflr r31
  0x48000011, // bl f
  0x7fe803a6, // mtlr r31
  0x4e800020, // blr
  0x60000000, // nop
  0x388001f4, // f: li r4,500
  0x7c8903a6, // mtctr r4
  0x80640000, // b1: lwz r3,0(r4)
  0x90650010, // stw r3,16(r5)
  0xc0250000, // lfs f1,0(r5)
  0xec2100f2, // fmuls f1,f1,f3
  0xec211024, // fdivs f1,f1,f2
  0xd0250004, // stfs f1,4(r5)
  0x4200ffe8, // bdnz b1
  0x4e800020, // blr
]

function leerModulo(b: Uint8Array) {
  let p = 8
  const u = () => {
    let r = 0
    let s = 0
    let x: number
    do {
      x = b[p++]
      r += (x & 127) * 2 ** s
      s += 7
    } while (x & 128)
    return r
  }
  const pistas: { funcion: number; sitios: number[]; valores: number[] }[] = []
  const codigo: { ini: number; tam: number }[] = []
  const orden: string[] = []
  while (p < b.length) {
    const id = b[p++]
    const tam = u()
    const fin = p + tam
    if (id === 0) {
      const l = u()
      const nombre = new TextDecoder().decode(b.subarray(p, p + l))
      p += l
      orden.push(nombre)
      if (nombre === 'metadata.code.branch_hint') {
        for (let n = u(); n > 0; n--) {
          const f = { funcion: u(), sitios: [] as number[], valores: [] as number[] }
          for (let k = u(); k > 0; k--) {
            f.sitios.push(u())
            expect(u()).toBe(1)
            f.valores.push(b[p++])
          }
          pistas.push(f)
        }
      }
    } else if (id === 10) {
      orden.push('código')
      for (let n = u(); n > 0; n--) {
        const l = u()
        codigo.push({ ini: p, tam: l })
        p += l
      }
    }
    p = fin
  }
  return { pistas, codigo, orden }
}

async function traducir(sinPistas = false) {
  const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
  GC.gen.ponerBases({ ram: 0x100000, estado: 0x80000, mapa: 0x90000, spr: 0x70000, exc: 0x60000, porcion: true })
  GC.sinPistas = sinPistas
  try {
    return GC.traductor.traducir(GC.entorno.imagen(dolCon(PROGRAMA)), { dolphin: true }).bytes as Uint8Array
  } finally {
    GC.sinPistas = false
  }
}

describe('pistas de los saltos en el código traducido (GameCube, v0.132.0)', () => {
  it('van delante del código y cada una cae en un if o en un br_if', async () => {
    const bytes = await traducir()
    expect(WebAssembly.validate(bytes as BufferSource)).toBe(true)
    const m = leerModulo(bytes)
    expect(m.orden.indexOf('metadata.code.branch_hint')).toBeGreaterThanOrEqual(0)
    expect(m.orden.indexOf('metadata.code.branch_hint')).toBeLessThan(m.orden.indexOf('código'))
    const propias = m.pistas.filter((f) => f.funcion < m.codigo.length)
    expect(propias.length).toBeGreaterThan(0)
    let vistas = 0
    for (const f of propias) {
      const c = m.codigo[f.funcion]
      f.sitios.forEach((s, i) => {
        expect(s).toBeLessThan(c.tam)
        expect([0x04, 0x0d]).toContain(bytes[c.ini + s])
        if (i) expect(s).toBeGreaterThan(f.sitios[i - 1])
        vistas++
      })
    }
    expect(vistas).toBeGreaterThan(5)
  })

  it('sin ellas, el código es el mismo', async () => {
    const a = leerModulo(await traducir())
    const bytesSin = await traducir(true)
    const b = leerModulo(bytesSin)
    expect(b.pistas).toEqual([])
    expect(b.codigo.map((c) => c.tam)).toEqual(a.codigo.map((c) => c.tam))
  })
})
