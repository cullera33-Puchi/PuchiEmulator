/**
 * Los ficheros de la app en la memoria y el hilo de los discos (el de verdad) en el mismo hilo, para las pruebas
 * unitarias de los juegos de disco (v0.136.0). Se importa antes que el código que se prueba
 */
const noHay = () => new DOMException('No hay', 'NotFoundError')

class Fichero {
  kind = 'file'
  datos: Uint8Array<ArrayBuffer> = new Uint8Array(0)
  name: string
  constructor(name: string) {
    this.name = name
  }
  async getFile() {
    return new File([this.datos], this.name)
  }
  async createSyncAccessHandle() {
    return {
      getSize: () => this.datos.length,
      truncate: (n: number) => void (this.datos = this.datos.slice(0, n)),
      write: (d: Uint8Array, { at }: { at: number }) => {
        if (at + d.length > this.datos.length) {
          const n = new Uint8Array(at + d.length)
          n.set(this.datos)
          this.datos = n
        }
        this.datos.set(d, at)
        return d.length
      },
      flush() {},
      close() {},
    }
  }
}

class Carpeta {
  kind = 'directory'
  hijos = new Map<string, Carpeta | Fichero>()
  name: string
  constructor(name: string) {
    this.name = name
  }
  private async dame<T extends Carpeta | Fichero>(n: string, crear: boolean | undefined, nuevo: () => T): Promise<T> {
    if (!this.hijos.has(n)) {
      if (!crear) throw noHay()
      this.hijos.set(n, nuevo())
    }
    return this.hijos.get(n) as T
  }
  getDirectoryHandle(n: string, o?: { create?: boolean }) {
    return this.dame(n, o?.create, () => new Carpeta(n))
  }
  getFileHandle(n: string, o?: { create?: boolean }) {
    return this.dame(n, o?.create, () => new Fichero(n))
  }
  async removeEntry(n: string) {
    if (!this.hijos.delete(n)) throw noHay()
  }
  async *entries() {
    yield* this.hijos.entries()
  }
  async *keys() {
    yield* this.hijos.keys()
  }
  async *values() {
    yield* this.hijos.values()
  }
}

export const raiz = new Carpeta('')

/** Los ficheros que hay en la carpeta de un juego de disco; undefined si no hay carpeta */
export const enCarpeta = (carpeta: string): string[] | undefined => {
  const c = (raiz.hijos.get('discos') as Carpeta | undefined)?.hijos.get(carpeta) as Carpeta | undefined
  return c && [...c.hijos.keys()].sort()
}
export const carpetasDeDiscos = (): string[] => [...((raiz.hijos.get('discos') as Carpeta | undefined)?.hijos.keys() ?? [])]

type Mensajero = { onmessage?: ((e: { data: unknown }) => unknown) | null; postMessage(m: unknown): void }
let actual: Mensajero | undefined
const hilo: Mensajero = { postMessage: (m) => void actual?.onmessage?.({ data: m }) }
let cola: Promise<unknown> = Promise.resolve()
class HiloSimulado implements Mensajero {
  onmessage: Mensajero['onmessage']
  postMessage(m: unknown) {
    cola = cola.then(async () => {
      await import('../src/lib/discos.worker')
      actual = this
      await hilo.onmessage?.({ data: m })
    })
  }
  terminate() {}
}
Object.assign(globalThis, { FileSystemFileHandle: Fichero, Worker: HiloSimulado, self: hilo })
Object.defineProperty(navigator, 'storage', { configurable: true, value: { getDirectory: async () => raiz, estimate: async () => ({}), persist: async () => true, persisted: async () => true } })
