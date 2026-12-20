/**
 * Comprobación en el iPhone (v0.44.0, mejora 20; la DS en vertical, revisada en la v0.45.0, el avance rápido, en la v0.46.0, los discos de PlayStation, en la v0.47.0, los trucos, en la v0.48.0, y la resolución y el mando Bluetooth, en la v0.50.0): una lista de unos 15 minutos con lo que queda por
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
    titulo: 'Super Nintendo',
    minutos: 4,
    puntos: [
      { id: 'snes-seguir', texto: 'Abre un juego donde lo dejaste y juega un minuto: imagen y sonido normales.' },
      { id: 'snes-cargar', texto: 'Guarda rápido, juega unos segundos y carga rápido: a los 10 segundos sigue respondiendo.' },
      { id: 'snes-girar', texto: 'Gira a horizontal y vuelve a vertical: la imagen sigue moviéndose.' },
      { id: 'avance-ligero', texto: 'Avance rápido x2: sale la marca ámbar en la imagen y no suena; al quitarlo, vuelven la velocidad normal y el sonido.' },
    ],
  },
  {
    titulo: 'Pantalla y botones',
    minutos: 3,
    puntos: [
      { id: 'fila-centrada', texto: 'En vertical, la fila de guardar, cargar, menú y avance rápido está centrada.' },
      { id: 'ds-vertical-3', texto: 'Nintendo DS en vertical: la fila de guardar, Select, Start y menú se ve entera y responde (si iOS deja un hueco abajo, es suyo).' },
      { id: 'botones-movidos', texto: 'Los botones que has movido no pisan la fila de abajo.' },
      { id: 'menu-fondo', texto: 'Con el menú del juego abierto, no asoma otro color por debajo.' },
    ],
  },
  {
    titulo: 'Otras consolas',
    minutos: 4,
    puntos: [
      { id: 'psx', texto: 'PlayStation: juega un minuto. La imagen no se encoge y el juego va a su velocidad.' },
      { id: 'ps2', texto: 'PlayStation 2 en la app: añade Kingdom Hearts (ISO o CHD) desde la biblioteca de PlayStation 2. ¿Arranca, suena y responden la cruceta y las dos palancas? Guarda rápido, sal, vuelve a entrar y carga: ¿sigue donde estaba? Guarda en el juego, sal y vuelve a entrar: ¿sigue la partida? Manda el registro.' },
      { id: 'ps2-hilos', texto: 'PlayStation 2 con dos hilos y «Copiar lo dibujado» (v0.60.0): juega un rato a Half-Life, Kingdom Hearts y Rayman 2. ¿Va más fluido? ¿Se arreglan los rayos de luz, las franjas del suelo y la sombra de Rayman? Manda el registro de cada uno.' },
      { id: 'copia-partidas', texto: 'Ajustes, Guardar y recuperar partidas, con «Incluir los estados guardados»: guarda la copia en Archivos y después recupérala. ¿Termina sin cerrarse la app y dice cuántas partidas y estados?' },
      { id: 'psx-juntar', texto: 'PlayStation: en la biblioteca, «Juntar los discos» deja Koudelka y Parasite Eve como un juego cada uno; en el menú del juego, «Disco» cambia de disco.' },
      { id: 'psx-libcrypt', texto: 'PlayStation, Final Fantasy IX: añade con «+» los ficheros .sbi de sus discos, con el mismo nombre que cada disco. ¿Arranca y pasa de la primera pantalla?' },
      { id: 'n64-efectos', texto: 'Nintendo 64: tus juegos vuelven a abrir con «Con todos los efectos». ¿Arrancan todos? Si alguno va lento, prueba x1 en Menú, Pantalla.' },
      { id: 'neogeo', texto: 'Neo Geo: añade tu neogeo.zip con «+» (o en Ajustes, BIOS) y un juego con su nombre de siempre, como mslug.zip. ¿Arranca, suena bien y responden A, B, C y D? Guarda en el juego (o en la tarjeta de memoria), sal y vuelve a entrar: ¿sigue la partida?' },
      { id: 'saturn', texto: 'Saturn: añade tu BIOS en Ajustes, BIOS, y un juego (CHD, o CUE con sus BIN) desde la biblioteca de Saturn. ¿Arranca, suena bien y va a su velocidad? Guarda en el juego, sal y vuelve a entrar: ¿sigue la partida? Manda el registro.' },
      { id: 'mcd', texto: 'Mega CD: añade la BIOS de Estados Unidos en Ajustes, BIOS, y Flashback (CHD, o CUE con todos sus BIN) desde la biblioteca de Mega CD. ¿Arranca, suena la música y responden A, B y C? Guarda en el juego, sal y vuelve a entrar: ¿sigue la partida? Manda el registro.' },
      { id: 'gc', texto: 'GameCube: añade F-Zero GX (ISO, GCM, CISO, RVZ, WIA o GCZ) desde la biblioteca de GameCube. ¿Arranca, se ve la imagen y suena? ¿Responden la palanca, la palanca C, A, B, X, Y, Z, L, R y Start? Guarda en la tarjeta dentro del juego, sal y vuelve a entrar: ¿sigue la partida? Guarda rápido y carga: ¿sigue donde estaba? Manda el registro y, en el menú del juego, «Enviar el código del juego».' },
      { id: 'filtro-retro', texto: 'Filtro «Retro» (Menú, Pantalla) en un juego de Super Nintendo o PlayStation, con la intensidad Media y Fuerte. ¿Se nota la tele de tubo sin que el juego vaya peor? En la Saturn, ¿el juego de baloncesto ya no se ve rayado con «Consola»?' },
      { id: 'psx-intermedia', texto: 'PlayStation: en Menú, Pantalla, pon x1,5 y juega un rato en 3D. ¿Va más fluida que con x2 y se ve más fina que con x1? Si va bien, prueba x1,75.' },
      { id: 'ds-seguir', texto: 'Nintendo DS: abre donde lo dejaste y no sale «El emulador ha fallado».' },
      { id: 'gba-fluido', texto: 'Game Boy Advance: juega cinco minutos, uno de ellos con el modo de bajo consumo del iPhone. Se mueve fluido y el sonido va limpio, sin cortes.' },
    ],
  },
  {
    titulo: 'Partidas y app',
    minutos: 4,
    puntos: [
      { id: 'trucos-psx', texto: 'Trucos de PlayStation: en Final Fantasy VII (o Koudelka), Menú, Trucos. Sale el de tu versión, con los de juegos de rol arriba; pon uno (por ejemplo, dinero) y comprueba que hace efecto.' },
      { id: 'salir', texto: 'Sal de un juego desde el menú: sale «Guardando…» y vuelves a la biblioteca.' },
      { id: 'volver-abrir', texto: 'Vuelve a abrir ese juego: sigue donde lo dejaste.' },
      { id: 'parpadeo', texto: 'Vuelve atrás deslizando desde el borde: la pantalla no parpadea.' },
      { id: 'nitido-arriba', texto: 'Los títulos de arriba y, en vertical, la parte de arriba de la imagen del juego se ven nítidos, no borrosos bajo la hora.' },
      { id: 'mando-bt', texto: 'Mando Bluetooth, si tienes uno: al pulsar un botón se ocultan los de la pantalla; Select y Start abren el menú, y con la cruceta, A y B te mueves por él; Select y L guarda; Select y R carga.' },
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
