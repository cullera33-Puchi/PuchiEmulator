import { describe, expect, it } from 'vitest'
import { firmaDeCarpeta } from './tarjetaCarpeta'

/** Un sistema de ficheros de mentira: ruta y contenido con su hora, o null si es una carpeta */
function ficheros(t: Record<string, { largo: number; hora: number } | null>) {
  return {
    readdir: (c: string) => ['.', '..', ...new Set(Object.keys(t).filter((r) => r.startsWith(c + '/')).map((r) => r.slice(c.length + 1).split('/')[0]))],
    isDir: (mode: number) => mode === 1,
    stat: (r: string) => (t[r] ? { mode: 0, size: t[r].largo, mtime: new Date(t[r].hora) } : { mode: 1, mtime: new Date(0) }),
  }
}

describe('firma de una carpeta de partidas (v0.89.0)', () => {
  it('cambia si cambia un fichero, su medida o los que hay, y dice la hora del último', () => {
    const t = { '/s/a': null, '/s/a/uno': { largo: 5, hora: 100 }, '/s/dos': { largo: 7, hora: 90 } }
    const f = firmaDeCarpeta(ficheros(t), '/s')
    expect(f.ultimo).toBe(100)
    expect(firmaDeCarpeta(ficheros(t), '/s')).toEqual(f)
    expect(firmaDeCarpeta(ficheros({ ...t, '/s/dos': { largo: 7, hora: 91 } }), '/s').texto).not.toBe(f.texto)
    expect(firmaDeCarpeta(ficheros({ ...t, '/s/dos': { largo: 8, hora: 90 } }), '/s').texto).not.toBe(f.texto)
    expect(firmaDeCarpeta(ficheros({ ...t, '/s/tres': { largo: 0, hora: 1 } }), '/s').texto).not.toBe(f.texto)
  })
})
