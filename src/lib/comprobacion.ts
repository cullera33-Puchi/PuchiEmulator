/**
 * Comprobación en el iPhone (v0.44.0, mejora 20): una lista de unos 15 minutos con lo que queda por confirmar de las
 * últimas versiones, renovada en la v0.123.1 con lo publicado de la v0.103.0 a la v0.123.0. El usuario marca cada punto
 * como «Bien» o «Falla» mientras juega y manda los resultados con el registro de ese rato. Se guarda en localStorage (no
 * son datos de juego).
 */
import { APP_VERSION } from './version'

export type Resultado = 'pendiente' | 'bien' | 'falla'

export interface PuntoComprobacion {
  id: string
  texto: string
  /** El texto con que se publicó, si solo se ha corregido cómo se llega: lo ya marcado sigue valiendo (v0.124.0) */
  antes?: string
}

export interface GrupoComprobacion {
  titulo: string
  minutos: number
  puntos: PuntoComprobacion[]
}

/** Lo que queda por confirmar en el iPhone, en el orden en que se hace */
export const COMPROBACION: GrupoComprobacion[] = [
  {
    titulo: 'GameCube y PlayStation 2',
    minutos: 7,
    puntos: [
      { id: 'gc-golf', texto: 'GameCube, Mario Golf y Mario Power Tennis, con el contador de FPS puesto: juega un par de minutos en cada uno. ¿Van al 100 % y suenan limpios? En Mario Golf, ¿ha desaparecido el triángulo negro? Manda el registro.' },
      { id: 'gc-fzero', texto: 'GameCube, F-Zero GX: una carrera con rivales. ¿Se mantiene en 60 y el iPhone se calienta menos que antes?' },
      { id: 'gc-ahorro', texto: 'F-Zero GX con «Ahorrar batería» (en el menú, debajo de «Seguir jugando»): otra carrera. Apunta en las notas si se calienta menos y si te vale el movimiento a 30 imágenes por segundo.', antes: 'F-Zero GX con «Ahorrar batería» (Menú, Pantalla): otra carrera. Apunta en las notas si se calienta menos y si te vale el movimiento a 30 imágenes por segundo.' },
      { id: 'gc-burnout', texto: 'GameCube, Burnout: mantén pulsada su carátula y elige «Arrancar el juego desde el principio». ¿Pasa de la primera pantalla y llegas a una carrera? Haz un guardado rápido en mitad de la carrera, para mandármelo.' },
      { id: 'ps2-simpsons', texto: 'PlayStation 2, Los Simpson: Hit & Run: juega unos minutos con el contador de FPS. ¿Va más suelto y se calienta menos? Sal, vuelve a abrirlo y mira si arranca con menos tirones. Manda el registro.' },
      { id: 'ps2-mitad', texto: 'Los Simpson con «Imágenes por segundo» en «La mitad» (Menú, Pantalla): ¿va a su velocidad y se calienta menos?' },
      { id: 'ps2-otros', texto: 'PlayStation 2: abre los que tengas de Beyond Good & Evil, Prince of Persia, Viewtiful Joe y Tales of the Abyss. ¿Se ven igual que antes, sin nada en negro ni con otros colores?' },
    ],
  },
  {
    titulo: 'Nintendo 64, PSP y PlayStation',
    minutos: 3,
    puntos: [
      { id: 'n64-lotes', texto: 'Nintendo 64: juega unos minutos y después pon x2 en Menú, Pantalla. ¿Se ve todo bien y va fluido también con x2? Manda el registro.' },
      { id: 'psp-lotes', texto: 'PSP, Persona 3 Portable u otro juego: ¿va fluido, se ve todo bien y se calienta menos? Si tienes el pack de texturas, ¿se notan? Manda el registro.' },
      { id: 'psp-partida', texto: 'PSP: guarda dentro del juego, sal y vuelve a entrar: ¿sigue la partida? Guarda rápido y carga: ¿sigue donde estaba?' },
      { id: 'psx-hd', texto: 'PlayStation, Xenogears con las texturas en HD: abre y cierra el menú del juego, y entra y sal de un combate. ¿Se ve bien todo el rato, con los colores de siempre?' },
    ],
  },
  {
    titulo: 'Mando y resto de consolas',
    minutos: 3,
    puntos: [
      { id: 'lapiz', texto: 'Nintendo DS o 3DS con el Kishi: activa «Palanca derecha como lápiz» en Menú, Mando. ¿Llegas bien a todo con el cursor y te resulta cómodo tocar con R2?' },
      { id: 'rol', texto: 'Saturn o Dreamcast: activa «Mando para juegos de rol» en Menú, Mando. ¿El botón grande acepta y «Correr» hace lo que esperas?' },
      { id: 'kishi-traseros', texto: 'Botones traseros del Kishi: asígnalos a L3 y R3 con los pasos de Ajustes, Mando. ¿El izquierdo acelera mientras lo mantienes y el derecho abre el menú?' },
      { id: 'dc-ecco', texto: 'Dreamcast, Ecco the Dolphin: juega un par de minutos. ¿Ha dejado de parpadear? Si no, apunta en las notas qué parpadea: toda la pantalla o solo una parte.' },
      { id: 'vita', texto: 'PS Vita: en Ajustes, «Juego de PS Vita», toca «Añadir el programa de prueba» y ábrelo desde su biblioteca. ¿Se ven los tres cuadros de colores, suena un tono y se enciende un cuadro con cada botón? Manda el registro.' },
      { id: 'n3ds', texto: 'Nintendo 3DS: añade un juego ya descifrado (.3ds, .cci, .cxi o .cia). ¿Arranca, se ven las dos pantallas, suena y responden los botones y la táctil? Los primeros minutos puede dar tirones. Manda el registro.' },
      { id: 'saturn', texto: 'Saturn: añade tu BIOS en Ajustes, BIOS, y un juego desde la biblioteca de Saturn. ¿Arranca, suena bien y va a su velocidad? Guarda en el juego, sal y vuelve a entrar: ¿sigue la partida?' },
      { id: 'mcd', texto: 'Mega CD: añade la BIOS de Estados Unidos en Ajustes, BIOS, y Flashback desde la biblioteca de Mega CD. ¿Arranca, suena la música y responden A, B y C?' },
      { id: 'neogeo-palanca', texto: 'Neo Geo con la palanca de recreativa (Menú, Mando): ¿te resulta más cómoda que la cruceta?' },
      { id: 'trucos-nuevos', texto: 'Trucos en Nintendo 64, Saturn, Mega CD o Neo Geo: pon uno en un juego tuyo, comprueba que hace efecto, quítalo y comprueba que se deshace.' },
    ],
  },
  {
    titulo: 'La app y las partidas',
    minutos: 2,
    puntos: [
      { id: 'horizontal', texto: 'Sin mando y con el iPhone en horizontal, en las consolas que uses: el menú, las herramientas y L y R no pisan la imagen. ¿Llegas bien a todos los botones?' },
      { id: 'salir', texto: 'Sal de un juego desde el menú: sale «Guardando…» y vuelves a la biblioteca.' },
      { id: 'volver-abrir', texto: 'Vuelve a abrir ese juego: sigue donde lo dejaste.' },
      { id: 'copia-partidas', texto: 'Ajustes, Copia de toda la app, con «Incluir los estados guardados»: guarda la copia en Archivos y después recupérala. ¿Termina sin cerrarse la app y dice cuántas partidas y estados?', antes: 'Ajustes, Guardar y recuperar partidas, con «Incluir los estados guardados»: guarda la copia en Archivos y después recupérala. ¿Termina sin cerrarse la app y dice cuántas partidas y estados?' },
      { id: 'liberar', texto: 'Ajustes, Almacenamiento: apunta lo que dice «Espacio usado», pulsa «Liberar espacio» y mira cuánto baja. Tus juegos y partidas siguen ahí.' },
      { id: 'letra', texto: 'En los Ajustes del iPhone, Pantalla y brillo, Tamaño del texto, súbelo: los textos de la app crecen y nada se corta.' },
      { id: 'tele', texto: 'Jugar en la tele, si tienes AirPlay a mano: mide el retraso con la prueba y apunta en las notas con cuántos milisegundos juegas a gusto.' },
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
  const t = COMPROBACION.flatMap((g) => g.puntos.map((p) => `${p.id}:${p.antes ?? p.texto}`)).join('\n')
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
