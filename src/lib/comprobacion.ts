/**
 * Comprobación en el iPhone (v0.44.0, mejora 20; la DS en vertical, revisada en la v0.45.0, el avance rápido, en la v0.46.0, los discos de PlayStation, en la v0.47.0, los trucos, en la v0.48.0, la resolución y el mando Bluetooth, en la v0.50.0, renovada en la v0.88.0, sin lo ya confirmado, y con la 3DS desde la v0.89.0): una lista de unos 15 minutos con lo que queda por
 * confirmar de las últimas versiones. El usuario marca cada punto como «Bien» o «Falla» mientras juega
 * y manda los resultados con el registro de ese rato. Se guarda en localStorage (no son datos de juego).
 */
import { APP_VERSION } from './version'

export type Resultado = 'pendiente' | 'bien' | 'falla'

export interface PuntoComprobacion {
  id: string
  texto: string
}

export interface GrupoComprobacion {
  titulo: string
  minutos: number
  puntos: PuntoComprobacion[]
}

/** Lo que queda por confirmar en el iPhone, en el orden en que se hace */
export const COMPROBACION: GrupoComprobacion[] = [
  {
    titulo: 'PS Vita, Nintendo 3DS, PSP y Dreamcast',
    minutos: 5,
    puntos: [
      { id: 'vita', texto: 'PS Vita: en Ajustes, «Juego de PS Vita», toca «Añadir el programa de prueba» y ábrelo desde su biblioteca, con el contador de FPS puesto. ¿Se ven los tres cuadros de colores, suena un tono y se enciende un cuadro con cada botón? Déjalo un minuto y manda el registro.' },
      { id: 'n3ds', texto: 'Nintendo 3DS: añade un juego ya descifrado (.3ds, .cci, .cxi o .cia) desde el inicio, con el contador de FPS puesto. ¿Arranca, se ven las dos pantallas y suena? ¿Responden la palanca, los botones y la pantalla táctil? Los primeros minutos puede dar tirones. Manda el registro.' },
      { id: 'n3ds-partida', texto: 'Nintendo 3DS: guarda dentro del juego, sal y vuelve a entrar: ¿sigue la partida? Guarda rápido y carga: ¿sigue donde estaba? En Menú, Pantalla, prueba las otras disposiciones en horizontal.' },
      { id: 'psp', texto: 'PSP: añade un juego (ISO, CSO, CHD o PBP) desde el inicio. ¿Arranca, se ve y suena bien? ¿Responden la cruceta, la palanca y los botones? Si va lento, prueba x1 en Menú, Pantalla. Manda el registro.' },
      { id: 'psp-partida', texto: 'PSP: guarda dentro del juego, sal y vuelve a entrar: ¿sigue la partida? Guarda rápido y carga: ¿sigue donde estaba? Si el juego tiene vídeos, ¿se ven y se oyen?' },
      { id: 'dc-ecco', texto: 'Dreamcast, Ecco the Dolphin: juega un par de minutos. ¿Ha dejado de parpadear? Si no, apunta en las notas qué parpadea: toda la pantalla o solo una parte.' },
      { id: 'dc-otros', texto: 'Dreamcast: prueba otros dos o tres juegos con el contador de FPS puesto y apunta en las notas cuáles no llegan al 100 %. Manda el registro.' },
    ],
  },
  {
    titulo: 'Lo nuevo de la app',
    minutos: 5,
    puntos: [
      { id: 'liberar', texto: 'Ajustes, Almacenamiento: apunta lo que dice «Espacio usado», pulsa «Liberar espacio» y mira cuánto baja. Tus juegos y partidas siguen ahí.' },
      { id: 'kishi', texto: 'Con el Razer Kishi puesto y sin tocar la pantalla: muévete por el inicio, pasa de una consola a otra con L1 y R1, abre un juego y juega un rato. ¿Se ve todo sin bajar, la ayuda de abajo dice lo que hace cada botón y el juego se ve solo, sin botones ni menú, y suena? Manda el registro.' },
      { id: 'caratula', texto: 'Mantén pulsada una carátula en el inicio: sale el menú con los estados guardados, y al tocar uno el juego se abre en ese momento.' },
      { id: 'letra', texto: 'En los Ajustes del iPhone, Pantalla y brillo, Tamaño del texto, súbelo: los textos de la app crecen y nada se corta.' },
      { id: 'tele', texto: 'Jugar en la tele, si tienes AirPlay a mano: mide el retraso con la prueba y apunta en las notas con cuántos milisegundos juegas a gusto.' },
      { id: 'trucos-nuevos', texto: 'Trucos en Nintendo 64, Saturn, Mega CD o Neo Geo: pon uno en un juego tuyo, comprueba que hace efecto, quítalo y comprueba que se deshace.' },
      { id: 'camara-lenta', texto: 'Menú, Velocidad, x0,5: el juego y el sonido van más lentos y todo sigue fluido.' },
      { id: 'ds-una', texto: 'Nintendo DS con «Solo una» en Menú, Pantalla: una pantalla en grande y el botón de las flechas pasa a la otra.' },
      { id: 'neogeo-palanca', texto: 'Neo Geo con la palanca de recreativa (Menú, Mando): ¿te resulta más cómoda que la cruceta?' },
    ],
  },
  {
    titulo: 'Otras consolas',
    minutos: 3,
    puntos: [
      { id: 'gc-fzero', texto: 'GameCube, F-Zero GX: una carrera con rivales, con el contador de FPS. ¿Se mantiene en 60 y el sonido va limpio? Haz un guardado rápido en mitad de la carrera, para mandármelo si baja.' },
      { id: 'n64-efectos', texto: 'Nintendo 64: tus juegos vuelven a abrir con «Con todos los efectos». ¿Arrancan todos? Si alguno va lento, prueba x1 en Menú, Pantalla.' },
      { id: 'saturn', texto: 'Saturn: añade tu BIOS en Ajustes, BIOS, y un juego (CHD, o CUE con sus BIN) desde la biblioteca de Saturn. ¿Arranca, suena bien y va a su velocidad? Guarda en el juego, sal y vuelve a entrar: ¿sigue la partida? Manda el registro.' },
      { id: 'mcd', texto: 'Mega CD: añade la BIOS de Estados Unidos en Ajustes, BIOS, y Flashback (CHD, o CUE con todos sus BIN) desde la biblioteca de Mega CD. ¿Arranca, suena la música y responden A, B y C? Guarda en el juego, sal y vuelve a entrar: ¿sigue la partida? Manda el registro.' },
      { id: 'psx-intermedia', texto: 'PlayStation: en Menú, Pantalla, pon x1,5 y juega un rato en 3D. ¿Va más fluida que con x2 y se ve más fina que con x1? Si va bien, prueba x1,75.' },
      { id: 'psx-libcrypt', texto: 'PlayStation, Final Fantasy IX: añade con «+» los ficheros .sbi de sus discos, con el mismo nombre que cada disco. ¿Arranca y pasa de la primera pantalla?' },
      { id: 'trucos-psx', texto: 'Trucos de PlayStation: en Final Fantasy VII (o Koudelka), Menú, Trucos. Sale el de tu versión, con los de juegos de rol arriba; pon uno (por ejemplo, dinero) y comprueba que hace efecto.' },
    ],
  },
  {
    titulo: 'Partidas y mando',
    minutos: 2,
    puntos: [
      { id: 'horizontal', texto: 'Sin mando y con el iPhone en horizontal, PlayStation y GameCube: el menú, las herramientas y L y R ya no pisan la imagen. ¿Llegas bien a todos los botones?' },
      { id: 'salir', texto: 'Sal de un juego desde el menú: sale «Guardando…» y vuelves a la biblioteca.' },
      { id: 'volver-abrir', texto: 'Vuelve a abrir ese juego: sigue donde lo dejaste.' },
      { id: 'copia-partidas', texto: 'Ajustes, Guardar y recuperar partidas, con «Incluir los estados guardados»: guarda la copia en Archivos y después recupérala. ¿Termina sin cerrarse la app y dice cuántas partidas y estados?' },
      { id: 'ds-vertical-3', texto: 'Nintendo DS en vertical: la fila de guardar, Select, Start y menú se ve entera y responde (si iOS deja un hueco abajo, es suyo).' },
      { id: 'kishi-traseros', texto: 'Botones traseros del Kishi: asígnalos a L3 y R3 con los pasos de Ajustes, Mando. En un juego de Super Nintendo o GBA, ¿el izquierdo acelera mientras lo mantienes y el derecho abre el menú? En Menú, Mando, «Qué hace cada botón», pulsa uno en el mando y cámbialo.' },
      { id: 'mando-tapa', texto: 'Mando que tapa la pantalla (GameSir Pocket Taco), cuando lo tengas: en Ajustes, Mando, actívalo y ajusta la zona tapada con el mando puesto. En vertical, la imagen ocupa a todo lo ancho lo que deja libre el mando, sin tapar la isla, y el botón de la esquina abre el menú.' },
    ],
  },
]

export const TOTAL_PUNTOS = COMPROBACION.reduce((n, g) => n + g.puntos.length, 0)

/**
 * Firma de la lista (v0.51.8): si cambia algún punto, lo marcado con la lista anterior no vale para esta
 * versión y se empieza de nuevo (antes se mandaban resultados de semanas atrás como si fueran de ahora).
 * Las notas se conservan.
 */
export const FIRMA_LISTA = (() => {
  const t = COMPROBACION.flatMap((g) => g.puntos.map((p) => `${p.id}:${p.texto}`)).join('\n')
  let h = 2166136261
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
})()

export interface EstadoComprobacion {
  /** Cuándo se marcó el primer punto (ms): el registro que se manda empieza ahí */
  inicio?: number
  resultados: Record<string, Resultado>
  notas: string
  /** La lista con que se marcó (`FIRMA_LISTA`) */
  lista?: string
}

const CLAVE = 'puchiemulator-comprobacion'

export function leerComprobacion(): EstadoComprobacion {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Partial<EstadoComprobacion> | null
    // Con otra lista, se empieza de nuevo (v0.51.8)
    if (v?.lista !== FIRMA_LISTA) return { inicio: undefined, resultados: {}, notas: v?.notas ?? '', lista: FIRMA_LISTA }
    return { inicio: v.inicio, resultados: v.resultados ?? {}, notas: v.notas ?? '', lista: FIRMA_LISTA }
  } catch {
    return { resultados: {}, notas: '', lista: FIRMA_LISTA }
  }
}

export function guardarComprobacion(e: EstadoComprobacion): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ ...e, lista: FIRMA_LISTA }))
  } catch {
    // sin almacenamiento: vale para esta vez
  }
}

/** Marca un punto. El primero que se marca pone la hora de inicio. */
export function marcar(e: EstadoComprobacion, id: string, r: Resultado, ahora = Date.now()): EstadoComprobacion {
  return { ...e, inicio: e.inicio ?? ahora, resultados: { ...e.resultados, [id]: r } }
}

export function recuento(e: EstadoComprobacion): { bien: number; falla: number; hechos: number } {
  let bien = 0
  let falla = 0
  for (const g of COMPROBACION)
    for (const p of g.puntos) {
      const r = e.resultados[p.id]
      if (r === 'bien') bien++
      else if (r === 'falla') falla++
    }
  return { bien, falla, hechos: bien + falla }
}

const PALABRA: Record<Resultado, string> = { pendiente: 'sin probar', bien: 'bien', falla: 'FALLA' }

/** Los resultados en texto, para pegarlos en el chat */
export function textoComprobacion(e: EstadoComprobacion): string {
  const { bien, falla } = recuento(e)
  const lineas = [`Comprobación en el iPhone, v${APP_VERSION}: ${bien} bien, ${falla} fallan, ${TOTAL_PUNTOS - bien - falla} sin probar`]
  COMPROBACION.forEach((g) => {
    lineas.push('', g.titulo)
    for (const p of g.puntos) lineas.push(`- [${PALABRA[e.resultados[p.id] ?? 'pendiente']}] ${p.texto}`)
  })
  if (e.notas.trim()) lineas.push('', `Notas: ${e.notas.trim()}`)
  return lineas.join('\n')
}
