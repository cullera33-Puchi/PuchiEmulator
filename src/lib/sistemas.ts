/**
 * Consolas que admite la app y cómo se reconoce cada ROM.
 * Se mira primero la cabecera del cartucho y, si no es concluyente, la extensión del fichero.
 */
import { unzipSync } from 'fflate'

export type Sistema = 'gb' | 'gbc' | 'gba' | 'nes' | 'snes' | 'n64' | 'gc' | 'psx' | 'ps2' | 'nds' | 'sms' | 'gg' | 'md' | 'mcd' | 'neogeo' | 'saturn' | 'dc' | 'psp' | 'n3ds' | 'vita' | SistemaOrdenador
/** Las que solo se juegan en el programa de Windows (v0.222.0): en el iPhone, su ficha, sus horas y sus notas */
export type SistemaOrdenador = 'wii' | 'wiiu' | 'x360' | 'ps3' | 'switch'
export type NombreNucleo = 'mgba' | 'snes9x' | 'melonds' | 'fceumm' | 'genesis' | 'n64' | 'psx' | 'fbneo' | 'yabause' | 'play' | 'play2h' | 'dolphin' | 'dolphin2h' | 'flycast' | 'ppsspp' | 'azahar' | 'vita'

export interface InfoSistema {
  nombre: string
  corto: string
  /** Solo se juega en el ordenador (v0.222.0). Su núcleo no se usa nunca */
  soloOrdenador?: true
  nucleo: NombreNucleo
  extension: string
  /** Botones que tiene la consola, para dibujar el mando */
  hombros: boolean
  /** A, B, X e Y en rombo (Super Nintendo y DS) en lugar de solo A y B */
  cuatroBotones: boolean
  /** Rebobinar disponible (no en DS: sus estados pesan varios megas) */
  rebobinado: boolean
  /** Pantalla táctil: tocar la imagen hace de lápiz */
  tactil: boolean
  color: string
  /** Mega Drive (v0.24.0): A, B y C en fila, que son la Y, la B y la A de libretro */
  tresBotones?: boolean
  /** Nombre de cada botón en la consola, si no es el de libretro (Mega Drive: A, B y C; Master System: 1 y 2) */
  etiquetas?: Partial<Record<'A' | 'B' | 'X' | 'Y' | 'START', string>>
  /** La consola no tiene Select (Sega) */
  sinSelect?: boolean
  /** Nintendo 64 (v0.32.0): palanca analógica, botones C, Z y la imagen dibujada por el núcleo con WebGL */
  n64?: boolean
  /**
   * PlayStation (v0.37.0): el juego es un disco que se lee por su ruta desde los ficheros de la app
   * (OPFS), no una ROM en memoria; mando con triángulo, círculo, X y cuadrado, y L1, L2, R1 y R2
   */
  psx?: boolean
  /**
   * El hilo marca el ritmo con su reloj, sin el pulso de la pantalla (v0.41.0; N64 y PlayStation, que
   * pueden cargar tanto el iPhone que la pantalla no refresca a tiempo). Todas las consolas llevan el
   * ritmo propio en el hilo; el resto, al pulso de la pantalla cuando van casi a su ritmo
   */
  relojHilo?: boolean
  /**
   * Neo Geo (v0.53.0): A, B, C y D en arco. FinalBurn Neo, con su mando clásico, los lee por su sitio:
   * A y B abajo (B y A de libretro) y C y D arriba (Y y X). El juego es el ZIP del romset entero, que el
   * núcleo lee por su ruta con su nombre, y la BIOS (neogeo.zip) es obligatoria
   */
  neogeo?: boolean
  /**
   * Saturn (v0.54.0): disco como la PlayStation (leído por su ruta desde los ficheros de la app) y mando
   * de seis botones. Yabause lee A, B y C en B, A y R de libretro; X, Y y Z en Y, X y L, y L y R en L2 y R2
   */
  saturn?: boolean
  /**
   * PlayStation 2 (v0.59.0, en pruebas), con Play!: no es un núcleo de libretro (`NucleoPlay`). Disco
   * como la PlayStation (ISO o CHD, leído por su ruta desde los ficheros de la app), mando DualShock 2
   * con la cruceta y las dos palancas siempre, y la imagen dibujada por el núcleo con WebGL
   */
  ps2?: boolean
  /**
   * Mega CD (v0.75.0), con Genesis Plus GX, el mismo núcleo que la Mega Drive: disco como la PlayStation
   * (leído por su ruta desde los ficheros de la app) y mando de la Mega Drive. La BIOS de la región del
   * disco (Estados Unidos, Europa o Japón) es obligatoria
   */
  mcd?: boolean
  /**
   * GameCube, con Dolphin: no es un núcleo de libretro (`NucleoDolphin`). Disco como la PlayStation 2 (ISO,
   * GCM, CISO, RVZ, WIA o GCZ, leído por su ruta desde los ficheros de la app), mando con la palanca, la
   * palanca C, A grande, B, X, Y, Z, L y R analógicos, Start y la cruceta, y la imagen dibujada por el
   * núcleo con WebGL. La partida es la tarjeta de memoria del juego
   */
  gc?: boolean
  /**
   * Dreamcast (v0.87.0), con Flycast: disco como la PlayStation (GDI con sus pistas, CHD, CDI o CUE, leído
   * por su ruta desde los ficheros de la app), mando con palanca, cruceta, A, B, X e Y en rombo, L y R
   * analógicos y Start, y la imagen dibujada por el núcleo con WebGL, como la Nintendo 64. La partida es la
   * tarjeta de memoria (VMU) del juego
   */
  dc?: boolean
  /**
   * PSP (v0.88.0), con PPSSPP: disco como la PlayStation 2 (ISO, CSO, CHD o PBP, leído por su ruta desde los
   * ficheros de la app), mando con cruceta, palanca, los cuatro botones de PlayStation, L, R, Select y Start, y la
   * imagen (16:9) dibujada por el núcleo con WebGL. La partida son sus datos guardados en la tarjeta de memoria
   */
  psp?: boolean
  /**
   * Nintendo 3DS (v0.89.0), con Azahar: el juego (CCI, CXI o lo que lleva dentro un CIA) se lee por su ruta desde los
   * ficheros de la app, como un disco. Dos pantallas, la de abajo táctil, que coloca el propio núcleo; mando con el
   * botón deslizante (la palanca), cruceta, A, B, X e Y, L, R, Select y Start. La partida es la carpeta de la tarjeta SD
   */
  n3ds?: boolean
  /**
   * PS Vita (v0.94.0), con Vita3K: el juego (su .zip, .vpk o carpeta, ya descifrado) va en un solo fichero de la app,
   * leído por trozos; mando con cruceta, las dos palancas, los cuatro botones de PlayStation, L, R, Select y Start,
   * pantalla táctil, e imagen de 960 x 544 dibujada por el núcleo con WebGL. La partida son sus datos guardados
   */
  vita?: boolean
  /**
   * Sin estados guardados (v0.94.0): ni guardado rápido, ni ranuras, ni seguir donde se dejó. En la PS Vita, los
   * hilos del juego están a medias en la pila del navegador, que no se puede guardar
   */
  sinEstados?: boolean
}

export const SISTEMAS: Record<Sistema, InfoSistema> = {
  gb: { nombre: 'Game Boy', corto: 'GB', nucleo: 'mgba', extension: 'gb', hombros: false, cuatroBotones: false, rebobinado: true, tactil: false, color: '#8E8E93' },
  gbc: { nombre: 'Game Boy Color', corto: 'GBC', nucleo: 'mgba', extension: 'gbc', hombros: false, cuatroBotones: false, rebobinado: true, tactil: false, color: '#AF52DE' },
  gba: { nombre: 'Game Boy Advance', corto: 'GBA', nucleo: 'mgba', extension: 'gba', hombros: true, cuatroBotones: false, rebobinado: true, tactil: false, color: '#5856D6' },
  nes: { nombre: 'NES', corto: 'NES', nucleo: 'fceumm', extension: 'nes', hombros: false, cuatroBotones: false, rebobinado: true, tactil: false, color: '#C8102E' },
  snes: { nombre: 'Super Nintendo', corto: 'SNES', nucleo: 'snes9x', extension: 'sfc', hombros: true, cuatroBotones: true, rebobinado: true, tactil: false, color: '#6E6E80' },
  // Nintendo 64 (v0.32.0), con Mupen64Plus-Next: sin rebobinado (cada estado pesa 16 MB)
  n64: { nombre: 'Nintendo 64', corto: 'N64', nucleo: 'n64', extension: 'z64', hombros: true, cuatroBotones: false, rebobinado: false, tactil: false, color: '#3A3A42', sinSelect: true, n64: true, relojHilo: true },
  // GameCube, con Dolphin: sin rebobinado (estados de decenas de megas) y con el reloj del hilo, como la PS2.
  // X e Y en `cuatroBotones` (el menú del juego puede ser uno de ellos); sin Select
  gc: { nombre: 'GameCube', corto: 'GC', nucleo: 'dolphin', extension: 'iso', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#4A3F8C', gc: true, relojHilo: true, sinSelect: true },
  // PlayStation (v0.37.0), con PCSX ReARMed: sin rebobinado (estados de varios megas), como la N64
  psx: { nombre: 'PlayStation', corto: 'PS1', nucleo: 'psx', extension: 'cue', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#8A8A93', psx: true, relojHilo: true, etiquetas: { A: '○', B: '✕', X: '△', Y: '□' } },
  // PlayStation 2 (v0.59.0), con Play!: sin rebobinado (estados de decenas de megas) y con el reloj del hilo
  ps2: { nombre: 'PlayStation 2', corto: 'PS2', nucleo: 'play', extension: 'iso', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#1F2A44', ps2: true, relojHilo: true, etiquetas: { A: '○', B: '✕', X: '△', Y: '□' } },
  nds: { nombre: 'Nintendo DS', corto: 'DS', nucleo: 'melonds', extension: 'nds', hombros: true, cuatroBotones: true, rebobinado: false, tactil: true, color: '#34343C' },
  // Nintendo 3DS (v0.89.0), con Azahar: sin rebobinado (estados de decenas de megas) y con el reloj del hilo
  n3ds: { nombre: 'Nintendo 3DS', corto: '3DS', nucleo: 'azahar', extension: '3ds', hombros: true, cuatroBotones: true, rebobinado: false, tactil: true, color: '#1B8A94', n3ds: true, relojHilo: true },
  // Sega (v0.24.0), con Genesis Plus GX
  sms: { nombre: 'Master System', corto: 'SMS', nucleo: 'genesis', extension: 'sms', hombros: false, cuatroBotones: false, rebobinado: true, tactil: false, color: '#1C1C1E', etiquetas: { B: '1', A: '2', START: 'Pausa' }, sinSelect: true },
  gg: { nombre: 'Game Gear', corto: 'GG', nucleo: 'genesis', extension: 'gg', hombros: false, cuatroBotones: false, rebobinado: true, tactil: false, color: '#2C2C30', etiquetas: { B: '1', A: '2' }, sinSelect: true },
  md: { nombre: 'Mega Drive', corto: 'MD', nucleo: 'genesis', extension: 'md', hombros: false, cuatroBotones: false, rebobinado: true, tactil: false, color: '#111113', tresBotones: true, etiquetas: { Y: 'A', B: 'B', A: 'C' }, sinSelect: true },
  // Mega CD (v0.75.0): sin rebobinado (los discos, como en PlayStation y Saturn)
  mcd: { nombre: 'Mega CD', corto: 'MCD', nucleo: 'genesis', extension: 'cue', hombros: false, cuatroBotones: false, rebobinado: false, tactil: false, color: '#2B2B33', tresBotones: true, etiquetas: { Y: 'A', B: 'B', A: 'C' }, sinSelect: true, mcd: true },
  // Neo Geo (v0.53.0), con FinalBurn Neo: sin rebobinado (como N64 y PlayStation, por el tamaño de sus estados)
  // Saturn (v0.54.0), con Yabause: sin rebobinado (estados de 4,5 MB) y con el reloj del hilo, como la PlayStation
  saturn: { nombre: 'Saturn', corto: 'SAT', nucleo: 'yabause', extension: 'cue', hombros: true, cuatroBotones: false, rebobinado: false, tactil: false, color: '#3B3F4A', saturn: true, relojHilo: true, sinSelect: true },
  // Dreamcast (v0.87.0), con Flycast: sin rebobinado (estados de decenas de megas) y con el reloj del hilo. En
  // libretro, A es la B, B la A, X la Y e Y la X: así cada botón cae en su sitio del mando de la consola
  dc: { nombre: 'Dreamcast', corto: 'DC', nucleo: 'flycast', extension: 'gdi', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#8C949E', dc: true, relojHilo: true, sinSelect: true, etiquetas: { A: 'B', B: 'A', X: 'Y', Y: 'X' } },
  // PSP (v0.88.0), con PPSSPP: sin rebobinado (estados de 40 MB) y con el reloj del hilo. En libretro, ✕ es la B, ○
  // la A, □ la Y y △ la X, como en la PlayStation
  // Las del ordenador (v0.222.0)
  wii: { nombre: 'Wii', corto: 'Wii', nucleo: 'dolphin', extension: 'iso', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#6FA8C7', soloOrdenador: true },
  wiiu: { nombre: 'Wii U', corto: 'Wii U', nucleo: 'dolphin', extension: 'iso', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#0E7C9B', soloOrdenador: true },
  x360: { nombre: 'Xbox 360', corto: 'X360', nucleo: 'dolphin', extension: 'iso', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#4E8A2E', soloOrdenador: true },
  ps3: { nombre: 'PlayStation 3', corto: 'PS3', nucleo: 'dolphin', extension: 'iso', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#26282E', soloOrdenador: true, etiquetas: { A: '○', B: '✕', X: '△', Y: '□' } },
  switch: { nombre: 'Nintendo Switch', corto: 'Switch', nucleo: 'dolphin', extension: 'iso', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#C4352B', soloOrdenador: true },
  psp: { nombre: 'PSP', corto: 'PSP', nucleo: 'ppsspp', extension: 'iso', hombros: true, cuatroBotones: true, rebobinado: false, tactil: false, color: '#17181C', psp: true, relojHilo: true, etiquetas: { A: '○', B: '✕', X: '△', Y: '□' } },
  // PS Vita (v0.94.0), con Vita3K: sin rebobinado ni estados y con el reloj del hilo. Los botones, como en la PSP
  vita: { nombre: 'PS Vita', corto: 'Vita', nucleo: 'vita', extension: 'vita', hombros: true, cuatroBotones: true, rebobinado: false, tactil: true, color: '#0E1726', vita: true, sinEstados: true, relojHilo: true, etiquetas: { A: '○', B: '✕', X: '△', Y: '□' } },
  neogeo: { nombre: 'Neo Geo', corto: 'NG', nucleo: 'fbneo', extension: 'zip', hombros: false, cuatroBotones: false, rebobinado: false, tactil: false, color: '#202024', neogeo: true, etiquetas: { B: 'A', A: 'B', Y: 'C', X: 'D' } },
}

/**
 * Consolas tal como se enseñan en la app (inicio, bibliotecas y estadísticas). Game Boy y Game Boy
 * Color van juntas; por dentro siguen siendo dos sistemas, cada uno con su tema y sus opciones.
 * Game Boy Advance va aparte (decisión del usuario).
 */
export type Consola = 'gb' | 'gba' | 'nes' | 'snes' | 'n64' | 'gc' | 'psx' | 'ps2' | 'nds' | 'sms' | 'md' | 'mcd' | 'saturn' | 'dc' | 'psp' | 'n3ds' | 'vita' | 'neogeo' | SistemaOrdenador

export interface InfoConsola {
  nombre: string
  /** Versión corta para la cabecera de la biblioteca */
  titulo: string
  /** Qué incluye, para la tarjeta del inicio */
  descripcion?: string
  sistemas: Sistema[]
  color: string
  extensiones: string
}

export const CONSOLAS_APP: Record<Consola, InfoConsola> = {
  gb: { nombre: 'Game Boy y Game Boy Color', titulo: 'Game Boy y Color', sistemas: ['gb', 'gbc'], color: '#AF52DE', extensiones: '.gb, .gbc' },
  gba: { nombre: 'Game Boy Advance', titulo: 'Game Boy Advance', sistemas: ['gba'], color: '#5856D6', extensiones: '.gba' },
  nes: { nombre: 'NES', titulo: 'NES', descripcion: 'También Famicom', sistemas: ['nes'], color: '#C8102E', extensiones: '.nes' },
  snes: { nombre: 'Super Nintendo', titulo: 'Super Nintendo', sistemas: ['snes'], color: '#6E6E80', extensiones: '.sfc, .smc' },
  n64: { nombre: 'Nintendo 64', titulo: 'Nintendo 64', descripcion: 'En pruebas', sistemas: ['n64'], color: '#3A3A42', extensiones: '.z64, .n64, .v64' },
  // GameCube (decisión del usuario: consola normal, no en pruebas): discos de un juego cada uno solo
  gc: { nombre: 'GameCube', titulo: 'GameCube', sistemas: ['gc'], color: '#4A3F8C', extensiones: '.iso, .gcm, .ciso, .rvz, .wia y .gcz' },
  psx: { nombre: 'PlayStation', titulo: 'PlayStation', descripcion: 'En pruebas', sistemas: ['psx'], color: '#8A8A93', extensiones: '.chd, .cue y .bin' },
  // PlayStation 2 (v0.59.0): discos en ISO o CHD (decisión del usuario), uno por juego, sin BIOS
  ps2: { nombre: 'PlayStation 2', titulo: 'PlayStation 2', descripcion: 'En pruebas', sistemas: ['ps2'], color: '#1F2A44', extensiones: '.iso y .chd' },
  nds: { nombre: 'Nintendo DS', titulo: 'Nintendo DS', descripcion: 'En pruebas', sistemas: ['nds'], color: '#34343C', extensiones: '.nds' },
  // Nintendo 3DS (v0.89.0): cartuchos, programas y paquetes, ya descifrados; sin BIOS
  n3ds: { nombre: 'Nintendo 3DS', titulo: 'Nintendo 3DS', descripcion: 'En pruebas', sistemas: ['n3ds'], color: '#1B8A94', extensiones: '.3ds, .cci, .cxi y .cia, sin cifrar' },
  // Master System y Game Gear juntas; Mega Drive aparte (decisión del usuario, 16/11/2026)
  sms: { nombre: 'Master System y Game Gear', titulo: 'Master System y Game Gear', sistemas: ['sms', 'gg'], color: '#1C1C1E', extensiones: '.sms, .gg' },
  md: { nombre: 'Mega Drive', titulo: 'Mega Drive', descripcion: 'También Genesis', sistemas: ['md'], color: '#111113', extensiones: '.md, .gen, .bin, .smd' },
  // Mega CD (v0.75.0, decisiones del usuario del 18/12/2026): su propia tarjeta junto a la Mega Drive,
  // discos en CUE con BIN o en CHD, como los de PlayStation, y la BIOS de cada región en Ajustes
  mcd: { nombre: 'Mega CD', titulo: 'Mega CD', descripcion: 'También Sega CD, en pruebas', sistemas: ['mcd'], color: '#2B2B33', extensiones: '.chd, .cue y .bin' },
  // Saturn (v0.54.0): discos en CHD o CUE con BIN, como los de PlayStation; la BIOS del usuario, opcional
  saturn: { nombre: 'Saturn', titulo: 'Saturn', descripcion: 'En pruebas', sistemas: ['saturn'], color: '#3B3F4A', extensiones: '.chd, .cue y .bin' },
  // Dreamcast (v0.87.0): GDI con sus pistas, CHD, CDI o CUE con BIN; la BIOS del usuario, opcional
  // PSP (v0.88.0): ISO, CSO, CHD o PBP; sin BIOS
  psp: { nombre: 'PSP', titulo: 'PSP', descripcion: 'En pruebas', sistemas: ['psp'], color: '#17181C', extensiones: '.iso, .cso, .chd y .pbp' },
  // PS Vita (v0.94.0): el juego ya descifrado, en .zip, .vpk o su carpeta
  vita: { nombre: 'PS Vita', titulo: 'PS Vita', descripcion: 'En pruebas', sistemas: ['vita'], color: '#0E1726', extensiones: '.zip y .vpk, sin cifrar' },
  dc: { nombre: 'Dreamcast', titulo: 'Dreamcast', descripcion: 'En pruebas', sistemas: ['dc'], color: '#8C949E', extensiones: '.gdi con sus pistas, .chd, .cdi y .cue' },
  // Neo Geo (v0.53.0): el ZIP de cada juego con el nombre de su romset (mslug.zip) y la BIOS del usuario
  wii: { nombre: 'Wii', titulo: 'Wii', descripcion: 'En el ordenador', sistemas: ['wii'], color: '#6FA8C7', extensiones: '' },
  wiiu: { nombre: 'Wii U', titulo: 'Wii U', descripcion: 'En el ordenador', sistemas: ['wiiu'], color: '#0E7C9B', extensiones: '' },
  x360: { nombre: 'Xbox 360', titulo: 'Xbox 360', descripcion: 'En el ordenador', sistemas: ['x360'], color: '#4E8A2E', extensiones: '' },
  ps3: { nombre: 'PlayStation 3', titulo: 'PlayStation 3', descripcion: 'En el ordenador', sistemas: ['ps3'], color: '#26282E', extensiones: '' },
  switch: { nombre: 'Nintendo Switch', titulo: 'Nintendo Switch', descripcion: 'En el ordenador', sistemas: ['switch'], color: '#C4352B', extensiones: '' },
  neogeo: { nombre: 'Neo Geo', titulo: 'Neo Geo', descripcion: 'En pruebas', sistemas: ['neogeo'], color: '#202024', extensiones: '.zip con el nombre del juego, como mslug.zip' },
}

/** Las del ordenador, en el orden en que irán llegando. En el iPhone salen solo si tienen juegos */
export const CONSOLAS_ORDENADOR: SistemaOrdenador[] = ['wii', 'wiiu', 'x360', 'ps3', 'switch']

export const soloOrdenador = (s: Sistema): s is SistemaOrdenador => !!SISTEMAS[s]?.soloOrdenador

/** Orden en el que se enseñan las consolas */
export const CONSOLAS: Consola[] = ['gb', 'gba', 'nes', 'snes', 'n64', 'gc', 'psx', 'ps2', 'psp', 'vita', 'nds', 'n3ds', 'sms', 'md', 'mcd', 'saturn', 'dc', 'neogeo']

export const consolaDe = (s: Sistema): Consola => (s === 'gbc' ? 'gb' : s === 'gg' ? 'sms' : s)

const EXTENSIONES: Record<string, Sistema> = { gb: 'gb', gbc: 'gbc', cgb: 'gbc', gba: 'gba', agb: 'gba', sfc: 'snes', smc: 'snes', swc: 'snes', fig: 'snes', nds: 'nds', nes: 'nes', z64: 'n64', n64: 'n64', v64: 'n64', md: 'md', gen: 'md', smd: 'md', sms: 'sms', gg: 'gg' }

/** Mando de seis botones opcional (v0.52.2): Mega Drive y, desde la v0.75.0, Mega CD */
export function admiteSeis(sistema: Sistema | string | undefined): boolean {
  return sistema === 'md' || sistema === 'mcd'
}

/**
 * Adelantar la imagen para jugar en la tele (v0.83.0): pide un segundo núcleo y repetir fotogramas cada vez
 * que se toca un botón. Cabe en las consolas de cartucho de estos cuatro núcleos y, desde la v0.92.0, en Neo
 * Geo y PlayStation; en DS, N64 y las demás de disco cada fotograma cuesta demasiado
 */
export function admiteAdelanto(sistema: Sistema | string | undefined): boolean {
  const info = SISTEMAS[sistema as Sistema]
  return !!info && !info.mcd && (info.nucleo === 'mgba' || info.nucleo === 'fceumm' || info.nucleo === 'snes9x' || info.nucleo === 'genesis' || info.nucleo === 'fbneo' || info.nucleo === 'psx')
}

export function extensionDe(nombre: string): string {
  const i = nombre.lastIndexOf('.')
  return i < 0 ? '' : nombre.slice(i + 1).toLowerCase()
}

function esGba(b: Uint8Array): boolean {
  return b.length >= 0xc0 && b[3] === 0xea && b[0xb2] === 0x96
}

function esGb(b: Uint8Array): boolean {
  return b.length >= 0x150 && b[0x104] === 0xce && b[0x105] === 0xed && b[0x106] === 0x66 && b[0x107] === 0x66
}

/** Cabecera iNES de los juegos de NES: «NES» y el carácter 0x1A. */
function esNes(b: Uint8Array): boolean {
  return b.length >= 16 && b[0] === 0x4e && b[1] === 0x45 && b[2] === 0x53 && b[3] === 0x1a
}

/**
 * Nintendo 64: los cuatro primeros bytes de la cabecera, en cualquiera de los tres órdenes de bytes de
 * los volcados (.z64 tal cual, .v64 por parejas y .n64 al revés de cuatro en cuatro).
 */
type OrdenN64 = 'z64' | 'v64' | 'n64'
function ordenN64(b: Uint8Array): OrdenN64 | null {
  if (b.length < 0x1000) return null
  const c = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0
  return c === 0x80371240 ? 'z64' : c === 0x37804012 ? 'v64' : c === 0x40123780 ? 'n64' : null
}

/** Byte `i` del cartucho de Nintendo 64 como si el volcado estuviera en el orden normal (.z64). */
function byteN64(b: Uint8Array, orden: OrdenN64, i: number): number {
  return orden === 'z64' ? b[i] : orden === 'v64' ? b[i ^ 1] : b[i ^ 3]
}

/**
 * Código de un cartucho de Nintendo 64 y su revisión, «NSMP0» (v0.84.0): la cuarta letra dice el país. Con
 * eso se eligen los trucos, que cambian de dirección con cada versión
 */
export function serieN64(b: Uint8Array): string | undefined {
  const orden = ordenN64(b)
  if (!orden) return undefined
  const letras = String.fromCharCode(...[0x3b, 0x3c, 0x3d, 0x3e].map((i) => byteN64(b, orden, i)))
  return /^[A-Z0-9]{4}$/.test(letras) ? `${letras}${byteN64(b, orden, 0x3f)}` : undefined
}

/**
 * Mega Drive: «SEGA» al principio de la cabecera (0x100), a veces con un espacio delante, o 512 bytes
 * más allá (0x300) si el volcado lleva la cabecera de las copiadoras antiguas (v0.30.0).
 */
function esMegaDrive(b: Uint8Array): boolean {
  const en = (o: number) => b.length > o + 4 && b[o] === 0x53 && b[o + 1] === 0x45 && b[o + 2] === 0x47 && b[o + 3] === 0x41
  return en(0x100) || en(0x101) || en(0x300) || en(0x301)
}

/** Consola por la cabecera, sin mirar la extensión; null si la cabecera no dice nada. */
function porCabecera(bytes: Uint8Array): boolean {
  return esNes(bytes) || esGba(bytes) || esGb(bytes) || ordenN64(bytes) !== null || esMegaDrive(bytes) || sega8(bytes) !== null
}

/** Tamaño mínimo para fiarse solo de la extensión dentro de un zip: la ROM más pequeña ocupa 8 KB */
const MINIMO_POR_EXTENSION = 8 * 1024

/**
 * Master System y Game Gear: «TMR SEGA» en 0x7FF0 (o 0x3FF0 y 0x1FF0 en los cartuchos pequeños); la
 * región, en el último byte de la cabecera, dice cuál es (5, 6 o 7: Game Gear).
 */
function sega8(b: Uint8Array): 'sms' | 'gg' | null {
  for (const o of [0x7ff0, 0x3ff0, 0x1ff0]) {
    if (o + 16 > b.length) continue
    if (String.fromCharCode(...b.subarray(o, o + 8)) !== 'TMR SEGA') continue
    const region = b[o + 15] >> 4
    return region >= 5 && region <= 7 ? 'gg' : 'sms'
  }
  return null
}

/** Consola de una ROM, o null si no se reconoce. */
export function detectarSistema(bytes: Uint8Array, nombreFichero: string): Sistema | null {
  if (esNes(bytes)) return 'nes'
  if (esGba(bytes)) return 'gba'
  if (esGb(bytes)) return bytes[0x143] & 0x80 ? 'gbc' : 'gb'
  if (ordenN64(bytes)) return 'n64'
  if (esMegaDrive(bytes)) return 'md'
  const ocho = sega8(bytes)
  // La extensión manda entre Master System y Game Gear: hay juegos de una con la cabecera de la otra
  if (ocho) return EXTENSIONES[extensionDe(nombreFichero)] === 'gg' ? 'gg' : EXTENSIONES[extensionDe(nombreFichero)] === 'sms' ? 'sms' : ocho
  const porExtension = EXTENSIONES[extensionDe(nombreFichero)]
  return porExtension ?? null
}

function texto(bytes: Uint8Array, desde: number, hasta: number): string {
  let s = ''
  for (let i = desde; i < hasta && i < bytes.length; i++) {
    const c = bytes[i]
    if (c === 0) break
    if (c >= 0x20 && c < 0x7f) s += String.fromCharCode(c)
  }
  return s.trim()
}

/**
 * Cabecera de un cartucho de Super Nintendo: en 0x7FC0 (LoROM) o 0xFFC0 (HiROM), más 512 bytes si el
 * fichero trae la cabecera de las copiadoras antiguas. Se elige la que tiene la suma de control
 * coherente con su complemento.
 */
function cabeceraSnes(b: Uint8Array): number | null {
  const extra = b.length % 1024 === 512 ? 512 : 0
  for (const base of [0x7fc0, 0xffc0, 0x40ffc0]) {
    const o = base + extra
    if (o + 0x20 > b.length) continue
    const complemento = b[o + 0x1c] | (b[o + 0x1d] << 8)
    const suma = b[o + 0x1e] | (b[o + 0x1f] << 8)
    if ((complemento ^ suma) === 0xffff) return o
  }
  return null
}

/** Título interno del cartucho (en mayúsculas y recortado), si lo tiene. */
export function tituloInterno(bytes: Uint8Array, sistema: Sistema): string {
  if (sistema === 'snes') {
    const o = cabeceraSnes(bytes)
    return o === null ? '' : texto(bytes, o, o + 21)
  }
  if (sistema === 'nds') return texto(bytes, 0, 12)
  if (sistema === 'n64') {
    const orden = ordenN64(bytes)
    if (!orden) return ''
    const titulo = new Uint8Array(20)
    for (let i = 0; i < 20; i++) titulo[i] = byteN64(bytes, orden, 0x20 + i)
    return texto(titulo, 0, 20)
  }
  // Los cartuchos de NES y de Master System y Game Gear no llevan título
  if (sistema === 'nes' || sistema === 'sms' || sistema === 'gg') return ''
  if (sistema === 'md') return texto(bytes, 0x150, 0x180).replace(/\s+/g, ' ')
  if (sistema === 'gba') return texto(bytes, 0xa0, 0xac)
  // En Game Boy Color el título ocupa menos: los últimos bytes son el código y el indicador de color
  return texto(bytes, 0x134, sistema === 'gbc' ? 0x143 : 0x144)
}

/**
 * Nombre para la biblioteca a partir del fichero: sin extensión, sin las etiquetas habituales
 * entre corchetes y sin guiones bajos. «Pokemon_Esmeralda (S) [!].gba» queda «Pokemon Esmeralda (S)».
 */
export function nombreDesdeFichero(nombre: string): string {
  const sinRuta = nombre.split(/[\\/]/).pop() ?? nombre
  const i = sinRuta.lastIndexOf('.')
  const base = i > 0 ? sinRuta.slice(0, i) : sinRuta
  const limpio = base
    .replace(/\[[^\]]*\]/g, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return limpio || base
}

export interface RomLeida {
  bytes: Uint8Array
  nombreFichero: string
  sistema: Sistema
  /** Neo Geo (v0.53.0): es la BIOS (neogeo.zip), no un juego */
  biosNeoGeo?: boolean
}

/**
 * Romset de Neo Geo (v0.53.0) por los nombres de los ficheros del ZIP, sin descomprimirlo: el programa
 * (p1), los gráficos (c1) y el sonido o los textos (m1, v1 o s1), como «201-p1.p1» o «2002-c1.bin».
 */
export function esRomsetNeoGeo(nombres: string[]): boolean {
  const hay = (letra: string) => nombres.some((n) => new RegExp(`(?:^|[-_.])${letra}n?\\d+(?:\\.|$)`, 'i').test(n.split('/').pop()!))
  return hay('s?p') && hay('c') && (hay('m') || hay('v') || hay('s'))
}

/** La BIOS de Neo Geo (neogeo.zip): la del Z80 y la de los textos, más la del 68000 */
export function esBiosNeoGeo(nombres: string[]): boolean {
  const base = nombres.map((n) => n.split('/').pop()!.toLowerCase())
  return base.includes('sm1.sm1') && base.includes('sfix.sfix') && base.some((n) => /\.sp1$|^neo-e?po\.bin$|^uni-bios/.test(n))
}

/**
 * Romset de un juego de Neo Geo por el nombre de su fichero (v0.53.0): FinalBurn Neo lo busca así, en
 * minúsculas. Sin el « 2» o « (1)» que añade Archivos a los ficheros repetidos.
 */
export function romsetNeoGeo(nombreFichero: string): string {
  const base = (nombreFichero.split(/[\\/]/).pop() ?? nombreFichero).replace(/\.zip$/i, '')
  return base.replace(/\s+(?:\d+|\(\d+\))$/, '').trim().toLowerCase()
}

/** Nombres de los ficheros de un ZIP, sin descomprimir nada */
export function nombresDelZip(bytes: Uint8Array): string[] | null {
  const nombres: string[] = []
  try {
    unzipSync(bytes, {
      filter: (f) => {
        if (!f.name.endsWith('/')) nombres.push(f.name)
        return false
      },
    })
  } catch {
    return null
  }
  return nombres
}

/**
 * Lee un fichero elegido por el usuario. Si es un .zip, toma la primera ROM que encuentre dentro.
 * Devuelve null si no hay ninguna ROM reconocible.
 */
export function leerRom(bytes: Uint8Array, nombreFichero: string): RomLeida | null {
  if (extensionDe(nombreFichero) === 'zip' || (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)) {
    // Neo Geo (v0.53.0): el ZIP entero es el juego (o la BIOS), por los nombres de dentro
    const dentro = nombresDelZip(bytes)
    if (dentro && esBiosNeoGeo(dentro)) return { bytes, nombreFichero, sistema: 'neogeo', biosNeoGeo: true }
    if (dentro && esRomsetNeoGeo(dentro)) return { bytes, nombreFichero, sistema: 'neogeo' }
    let ficheros: Record<string, Uint8Array>
    try {
      ficheros = unzipSync(bytes, { filter: (f) => !f.name.endsWith('/') && f.originalSize <= 512 * 1024 * 1024 })
    } catch {
      return null
    }
    // Primero las que se reconocen por la cabecera; después, por la extensión, sin los ficheros muy
    // pequeños (v0.30.0): un README.md de un zip pasaba por juego de Mega Drive
    const nombres = Object.keys(ficheros).sort((a, b) => Number(!EXTENSIONES[extensionDe(a)]) - Number(!EXTENSIONES[extensionDe(b)]))
    for (const n of nombres) {
      if (!porCabecera(ficheros[n])) continue
      const sistema = detectarSistema(ficheros[n], n)
      if (sistema) return { bytes: ficheros[n], nombreFichero: n, sistema }
    }
    for (const n of nombres) {
      if (ficheros[n].length < MINIMO_POR_EXTENSION) continue
      const sistema = detectarSistema(ficheros[n], n)
      if (sistema) return { bytes: ficheros[n], nombreFichero: n, sistema }
    }
    return null
  }
  const sistema = detectarSistema(bytes, nombreFichero)
  return sistema ? { bytes, nombreFichero, sistema } : null
}
