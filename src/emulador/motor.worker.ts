/**
 * Hilo del motor (v0.31.0): recibe las llamadas de `conexion.ts` ({ id, metodo, args }) y contesta
 * con el resultado o el error. Las imágenes, el sonido y los estados viajan sin copiarse.
 */
import { Motor, type ConfigMotor, type MaterialAdelanto, type PeticionFotogramas } from './motor'
import type { Imagenes } from './pintor'
import { prepararNucleo } from './nucleo'
import { tomarCandado } from './candado'
import type { CorreccionFase } from './fasePantalla'
import { RitmoPropio, SonidoHilo, type EntradaRitmo, type EventoRitmo } from './ritmoPropio'
import type { Disposicion } from './pintor'
import { vigilarSitio } from './sitioCodigo'
import type { NombreNucleo } from '../lib/sistemas'
import type { PantallasDS, PrincipalDS } from './pantallasDS'

vigilarSitio()

let motor: Motor | null = null
/** Ritmo propio (v0.33.0; todas las consolas desde la v0.41.0): el bucle de fotogramas del hilo */
let ritmo: RitmoPropio | null = null
/** Donde la página cuenta las imágenes que recibe (v0.138.0) */
let vistas: SharedArrayBuffer | null = null
/** Número de la partida abierta (v0.43.0), lo pone la página */
let partidaActual: number | undefined

const emitir = (e: EventoRitmo, transferir: Transferable[]) => (self as unknown as Worker).postMessage(e, transferir)

const conRitmo = (): RitmoPropio => {
  const m = usar()
  if (!ritmo) {
    const r = new RitmoPropio(m, m.fps, m.frecuencia, emitir)
    ritmo = r
    if (vistas) r.ponerVistas(vistas)
    // GameCube con dos hilos (v0.81.14): la imagen llega aparte y la manda el ritmo, si corre
    if (m.imagenAparte) m.alImagenAparte = (i) => r.imagenAparte(i)
  }
  return ritmo
}

const soltarRitmo = () => {
  if (motor) motor.alImagenAparte = null
  ritmo?.cerrar()
  ritmo = null
}

/** Con la imagen aparte (v0.81.14), lo que tarda como mucho en llegar la de un estado recién cargado */
const MS_IMAGEN_APARTE = 400

/** El resultado de cargar un estado con su imagen: con la imagen aparte, se espera a que llegue (v0.81.14) */
async function conImagen(m: Motor, r: { ok: boolean; imagenes: Imagenes | null }): Promise<{ ok: boolean; imagenes: Imagenes | null }> {
  if (!m.imagenAparte || r.imagenes || !r.ok) return r
  return { ok: r.ok, imagenes: await m.esperarImagenAparte(MS_IMAGEN_APARTE) }
}

/** Lo que se puede pasar sin copiar dentro de un resultado */
function transferibles(r: unknown, lista: Transferable[] = []): Transferable[] {
  if (!r || typeof r !== 'object') return lista
  if (r instanceof ImageBitmap) lista.push(r)
  else if (ArrayBuffer.isView(r)) {
    if (r.buffer instanceof ArrayBuffer && !lista.includes(r.buffer)) lista.push(r.buffer)
  } else if (r instanceof ArrayBuffer) {
    if (!lista.includes(r)) lista.push(r)
  } else if (Array.isArray(r)) for (const x of r) transferibles(x, lista)
  else for (const x of Object.values(r)) transferibles(x, lista)
  return lista
}

const usar = (): Motor => {
  if (!motor) throw new Error('No hay ningún juego abierto en el motor')
  return motor
}

const metodos: Record<string, (...args: never[]) => unknown> = {
  /** El permiso que tiene el hilo mientras vive (v0.129.0) */
  candado: (nombre: string) => tomarCandado(nombre),
  vistas: (memoria: SharedArrayBuffer) => {
    vistas = memoria
  },
  preparar: async (nombre: NombreNucleo) => {
    await prepararNucleo(nombre)
    return true
  },
  crear: async (c: ConfigMotor, partida?: number) => {
    soltarRitmo()
    motor?.descargar()
    motor = null
    partidaActual = partida
    const { motor: m, info } = await Motor.crear(c)
    // Si mientras se abría ha llegado otra apertura, esta ya no vale
    if (partidaActual !== partida) {
      m.descargar()
      throw new Error('Se ha abierto otro juego')
    }
    motor = m
    return info
  },
  fotogramas: (p: PeticionFotogramas) => usar().fotogramas(p),
  partidaSiCambia: (depaso?: boolean) => usar().partidaSiCambia(depaso),
  sombreadoresSiCambian: () => usar().sombreadoresSiCambian(),
  guardarEstado: (pocoAPoco?: boolean) => usar().guardarEstado(pocoAPoco),
  cargarEstado: (datos: Uint8Array) => {
    const m = usar()
    return conImagen(m, m.cargarEstado(datos))
  },
  deshacerCarga: () => {
    const m = usar()
    return conImagen(m, m.deshacerCarga())
  },
  irA: (estado: Uint8Array, botones: number) => usar().irA(estado, botones),
  ponerDisposicion: (d: Disposicion) => usar().ponerDisposicion(d),
  puntero: (x: number | null, y: number, pantallas: PantallasDS, principal: PrincipalDS) => usar().puntero(x, y, pantallas, principal),
  opcion: (clave: string, valor: string) => usar().opcion(clave, valor),
  imagenReal: () => usar().imagenReal(),
  reiniciar: () => usar().reiniciar(),
  discos: () => usar().discos(),
  idDisco: () => usar().idDisco(),
  cambiarDisco: (indice: number, ya?: boolean) => usar().cambiarDisco(indice, ya),
  ponerTrucos: (codigos: string[]) => usar().ponerTrucos(codigos),
  sumaDisco: () => usar().sumaDisco(),
  ponerMando: (tipo: number) => usar().ponerMando(tipo),
  ponerAdelanto: (n: number, material?: MaterialAdelanto, sinLimite?: boolean) => usar().ponerAdelanto(n, material, sinLimite),
  capturarFotograma: () => usar().capturarFotograma(),
  recogerCaptura: () => usar().recogerCaptura(),
  descargar: (partida?: number) => {
    // El cierre tardío de un juego anterior no descarga el que se acaba de abrir (v0.43.0)
    if (partida !== undefined && partidaActual !== undefined && partida !== partidaActual) return
    soltarRitmo()
    motor?.descargar()
    motor = null
  },
  ritmoArrancar: (entrada: EntradaRitmo, velocidad: number, limite30: boolean) => conRitmo().arrancar(entrada, velocidad, limite30),
  ritmoParar: () => ritmo?.parar(),
  ritmoEntrada: (entrada: EntradaRitmo) => ritmo?.ponerEntrada(entrada),
  ritmoFase: (c: CorreccionFase) => ritmo?.ponerFase(c),
  ritmoPulso: (n: number, ritmoReal: number, hora?: number) => ritmo?.pulso(n, ritmoReal, hora),
  ritmoImagenVista: () => ritmo?.imagenVista(),
  ritmoVelocidad: (v: number) => conRitmo().ponerVelocidad(v),
  ritmoLimite30: (activo: boolean) => conRitmo().ponerLimite30(activo),
  ritmoFresco: (auto: boolean, mejor: number) => conRitmo().ponerFresco(auto, mejor),
  ritmoSonido: (puerto: MessagePort, frecuenciaSalida: number, objetivo: number, memoria?: SharedArrayBuffer | null) => conRitmo().ponerSonido(new SonidoHilo(puerto, frecuenciaSalida, objetivo, memoria)),
  ritmoVaciarSonido: () => ritmo?.vaciarSonido(),
  ritmoMedida: () => conRitmo().tomarMedida(),
}

self.onmessage = async (e: MessageEvent<{ id: number; metodo: string; args: unknown[] }>) => {
  const { id, metodo, args } = e.data
  // Avisos sin respuesta (id 0): los botones del ritmo propio, que llegan a cada cambio
  if (id === 0) {
    try {
      ;(metodos[metodo] as (...a: unknown[]) => unknown)(...args)
    } catch (error) {
      // Un aviso no tiene a quién contestar: si falla el del ritmo propio, se dice como fallo (v0.36.0)
      if (metodo.startsWith('ritmo')) emitir({ evento: 'fallo', mensaje: (error as Error)?.message ?? String(error) }, [])
    }
    return
  }
  try {
    const r = await (metodos[metodo] as (...a: unknown[]) => unknown)(...args)
    ;(self as unknown as Worker).postMessage({ id, r }, transferibles(r))
  } catch (error) {
    ;(self as unknown as Worker).postMessage({ id, error: (error as Error)?.message ?? String(error) })
  }
}
