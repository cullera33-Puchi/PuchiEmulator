import { describe, expect, it } from 'vitest'
import { finalDePaquete, indiceDePaquete, sobraDelJuego } from './paqueteVita'

describe('juego de PS Vita en un solo fichero', () => {
  const entradas = [
    { ruta: 'eboot.bin', desde: 0, tam: 5 },
    { ruta: 'data/música ñ.bin', desde: 5, tam: 0 },
    { ruta: 'data/data.cpk', desde: 5, tam: 3 },
  ]
  const paquete = () => new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), finalDePaquete(entradas) as Uint8Array<ArrayBuffer>])

  it('el índice sale igual que entra', async () => {
    const f = paquete()
    const leidas = await indiceDePaquete(f)
    expect(leidas).toEqual(entradas)
    const cpk = leidas[2]
    expect([...new Uint8Array(await f.slice(cpk.desde, cpk.desde + cpk.tam).arrayBuffer())]).toEqual([6, 7, 8])
  })

  it('una copia cortada o de otra cosa se rechaza', async () => {
    const f = paquete()
    await expect(indiceDePaquete(f.slice(0, f.size - 1))).rejects.toThrow('incompleta')
    await expect(indiceDePaquete(new Blob(['nada']))).rejects.toThrow('incompleta')
    // Con la marca bien y un índice más largo que el fichero
    const b = new Uint8Array(await f.arrayBuffer())
    new DataView(b.buffer).setUint32(b.length - 16, 1e9, true)
    await expect(indiceDePaquete(new Blob([b]))).rejects.toThrow('incompleta')
  })

  it('no se copia lo que no hace falta para jugar', () => {
    expect(['sce_pfs/files.db', 'sce_sys/package/head.bin', 'sce_sys/manual/001.png'].map(sobraDelJuego)).toEqual([true, true, true])
    expect(['eboot.bin', 'sce_sys/param.sfo', 'sce_module/libc.suprx', 'data/data.cpk', 'sce_sys/trophy/x.trp'].map(sobraDelJuego)).toEqual([false, false, false, false, false])
  })
})
