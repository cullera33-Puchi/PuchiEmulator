/**
 * La memoria que comparten la consola y el hilo que lee el disco por adelantado (v0.133.0; `lectorDisco.ts`). Aparte, para
 * que ninguno de los dos hilos se lleve el código del otro. Los números son también los de `nucleos/ps2/pre.js`.
 */
export const TROZO = 1 << 20
export const SITIOS = 10
/** Trozos por delante del último leído */
export const ADELANTE = 2

/** Las cuentas, en enteros de 32 bits */
export const C = {
  /** Sube con cada petición: despierta al lector */
  pide: 0,
  /** El trozo que la consola está esperando; -1, ninguno */
  urgente: 1,
  /** El último trozo que ha usado */
  visto: 2,
  /** Sube con cada trozo que llega: despierta a la consola */
  listo: 3,
  /** 1, el lector no puede seguir */
  roto: 4,
  cerrar: 5,
  /** Para el registro: trozos leídos, los que han hecho esperar, y en milisegundos, lo peor de una lectura y de una espera */
  leidos: 6,
  esperas: 7,
  msLeer: 8,
  msEspera: 9,
  /** Veces que la consola ha tenido que leer ella misma */
  propias: 10,
  /** Último trozo de cada fichero: el adelanto no pasa de él */
  trozos: 11,
  /** El trozo de cada sitio, su estado y cuándo se usó */
  trozo: 16,
  estado: 16 + SITIOS,
  uso: 16 + 2 * SITIOS,
  bytes: 16 + 3 * SITIOS,
} as const
/** De un sitio: vacío, llegando, listo o leyéndose */
export const VACIO = 0
export const LLEGANDO = 1
export const LISTO = 2
export const EN_USO = 3
export const CABECERA = 64 * 4
export const TAMANO = CABECERA + SITIOS * TROZO

export interface FicheroLector {
  fichero: File
  /** Su primer trozo: van todos seguidos, y cada uno empieza en trozo nuevo */
  base: number
}
export type OrdenLector = { memoria: SharedArrayBuffer; ruta: string[]; ficheros: FicheroLector[]; candado: string }
export type RespuestaLector = { listo: true; acceso: boolean } | { listo: false; error: string }
