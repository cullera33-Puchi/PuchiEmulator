/**
 * Temas de la pantalla de juego: fondo, marco de la pantalla y botones. Son diseños propios
 * inspirados en las consolas, sin logotipos, marcas ni imágenes oficiales.
 * Los colores van como variables CSS en .juego (ver src/index.css).
 */
import type { Sistema } from './sistemas'

export type IdTema =
  | 'oscuro'
  | 'clasica'
  | 'advance'
  | 'ochobits'
  | 'super'
  // Dreamcast (v0.87.0)
  | 'niebla'
  // PSP (v0.88.0)
  | 'azabache'
  | 'laguna'
  | 'granate'
  | 'perla'
  | 'nocturna'
  | 'nieve'
  | 'negra'
  | 'carbon'
  | 'plata'
  | 'baya'
  | 'kiwi'
  | 'turquesa'
  | 'amarilla'
  | 'uva'
  // Nintendo 64 (v0.51.3)
  | 'mando-gris'
  | 'humo'
  | 'jungla'
  | 'fuego'
  | 'hielo'
  // PlayStation (v0.51.3)
  | 'gris-original'
  | 'medianoche'
  | 'blanca'
  | 'azul-pruebas'
  | 'esmeralda'
  // Neo Geo (v0.53.0)
  | 'recreativa'
  // Saturn (v0.54.0)
  | 'pizarra'
  // PlayStation 2 (v0.59.0)
  | 'obsidiana'
  // Mega CD (v0.75.0)
  | 'antracita'
  // GameCube
  | 'indigo'

export interface Tema {
  id: IdTema
  nombre: string
  /** Color de arriba del fondo: también para la barra de estado */
  arriba: string
  /** Color de abajo del fondo: también para el fondo de la página (franja de iOS) */
  abajo: string
  vars: Record<string, string>
  /** Pensado para estas consolas: en su selector va primero (v0.51.3) */
  consolas?: Sistema[]
}

const BOTONES_OSCUROS = {
  '--ab': '#2c2c32',
  '--ab-texto': 'rgb(255 255 255 / 0.8)',
  '--ab-pulsado': '#55555e',
  '--cruceta': '#2c2c32',
  '--cruceta-pulsado': '#55555e',
  '--pequeno': '#2c2c32',
  '--pequeno-texto': 'rgb(255 255 255 / 0.75)',
  '--hombro': 'rgb(0 0 0 / 0.22)',
  '--hombro-texto': 'rgb(255 255 255 / 0.85)',
  '--herramienta': 'rgb(0 0 0 / 0.16)',
  '--herramienta-texto': 'rgb(255 255 255 / 0.9)',
  '--borde': 'transparent',
  '--marco': '#3a3a44',
  '--marco-relleno': '10px',
}

/**
 * Temas de Nintendo 64 (v0.51.3): fondo de la carcasa, botones del color del cuerpo y, como en el mando,
 * A azul, B verde, botones C amarillos y Start rojo.
 */
function tema64(id: IdTema, nombre: string, arriba: string, abajo: string, o: { marco: string; boton: string; pulsado: string; claro?: boolean; a?: string; b?: string; bTexto?: string }): Tema {
  const texto = o.claro ? '#26262c' : 'rgb(255 255 255 / 0.88)'
  return {
    id,
    nombre,
    arriba,
    abajo,
    consolas: ['n64'],
    vars: {
      '--fondo': `linear-gradient(180deg, ${arriba}, ${abajo})`,
      '--marco': o.marco,
      '--marco-relleno': '10px',
      '--marco-radio': '12px',
      '--ab': o.boton,
      '--boton-a': o.a ?? '#2f5fc4',
      '--boton-b': o.b ?? '#2f9a52',
      // La letra de la B, oscura si el verde es claro (v0.51.8: en Jungla, blanca sobre verde claro no se leía)
      ...(o.bTexto ? { '--boton-b-texto': o.bTexto } : {}),
      '--boton-c': '#e6b41e',
      '--boton-c-texto': '#3a2c00',
      '--ab-texto': 'rgb(255 255 255 / 0.92)',
      '--ab-pulsado': o.pulsado,
      '--cruceta': o.boton,
      '--cruceta-pulsado': o.pulsado,
      '--pequeno': '#b8282f',
      '--pequeno-texto': 'rgb(255 255 255 / 0.92)',
      '--hombro': o.boton,
      '--hombro-texto': 'rgb(255 255 255 / 0.88)',
      '--herramienta': o.claro ? 'rgb(0 0 0 / 0.1)' : 'rgb(255 255 255 / 0.1)',
      '--herramienta-texto': texto,
      '--borde': o.claro ? 'rgb(0 0 0 / 0.12)' : 'rgb(255 255 255 / 0.12)',
    },
  }
}

/**
 * Temas de PlayStation (v0.51.3): carcasa y botones con los símbolos en trazo, sin los colores de la
 * consola, como el tema Plata.
 */
function temaPsx(
  id: IdTema,
  nombre: string,
  arriba: string,
  abajo: string,
  o: { marco: string; boton: string; pulsado: string; simbolo: string; claro?: boolean },
  // Los de PlayStation también salen primero con la PlayStation 2 (v0.59.0)
  consolas: Sistema[] = ['psx', 'ps2'],
): Tema {
  return {
    id,
    nombre,
    arriba,
    abajo,
    consolas,
    vars: {
      '--fondo': `linear-gradient(180deg, ${arriba}, ${abajo})`,
      '--marco': o.marco,
      '--marco-relleno': '10px',
      '--marco-radio': '10px',
      '--ab': o.boton,
      '--ab-texto': o.simbolo,
      '--ab-pulsado': o.pulsado,
      '--cruceta': o.boton,
      '--cruceta-pulsado': o.pulsado,
      '--pequeno': o.boton,
      '--pequeno-texto': o.simbolo,
      '--hombro': o.boton,
      '--hombro-texto': o.simbolo,
      '--herramienta': o.claro ? 'rgb(0 0 0 / 0.12)' : 'rgb(255 255 255 / 0.1)',
      '--herramienta-texto': o.claro ? 'rgb(0 0 0 / 0.7)' : 'rgb(255 255 255 / 0.88)',
      '--borde': o.claro ? 'rgb(0 0 0 / 0.12)' : 'rgb(255 255 255 / 0.12)',
    },
  }
}

/** Temas de Nintendo 3DS (v0.89.0): la carcasa de color, los botones oscuros y el marco de las pantallas en negro */
function tema3ds(id: IdTema, nombre: string, arriba: string, abajo: string, o: { boton: string; pulsado: string }): Tema {
  return {
    id,
    nombre,
    arriba,
    abajo,
    consolas: ['n3ds'],
    vars: {
      '--fondo': `linear-gradient(180deg, ${arriba}, ${abajo})`,
      '--marco': '#050708',
      '--marco-relleno': '10px',
      '--marco-radio': '12px',
      '--ab': o.boton,
      '--ab-texto': 'rgb(255 255 255 / 0.9)',
      '--ab-pulsado': o.pulsado,
      '--cruceta': o.boton,
      '--cruceta-pulsado': o.pulsado,
      '--pequeno': o.boton,
      '--pequeno-texto': 'rgb(255 255 255 / 0.85)',
      '--hombro': 'rgb(0 0 0 / 0.28)',
      '--hombro-texto': 'rgb(255 255 255 / 0.9)',
      '--herramienta': 'rgb(0 0 0 / 0.2)',
      '--herramienta-texto': 'rgb(255 255 255 / 0.9)',
      '--borde': 'rgb(255 255 255 / 0.12)',
    },
  }
}

const color = (id: IdTema, nombre: string, arriba: string, abajo: string): Tema => ({
  id,
  nombre,
  arriba,
  abajo,
  vars: { ...BOTONES_OSCUROS, '--fondo': `linear-gradient(180deg, ${arriba}, ${abajo})` },
})

export const TEMAS: Tema[] = [
  { id: 'oscuro', nombre: 'Oscuro', arriba: '#000000', abajo: '#000000', vars: {} },
  {
    id: 'clasica',
    nombre: 'Clásica',
    arriba: '#d6d4cf',
    abajo: '#c2bfb9',
    vars: {
      '--fondo': 'linear-gradient(180deg, #d6d4cf, #c2bfb9)',
      '--marco': '#5d6070',
      '--marco-relleno': '12px',
      '--marco-radio': '12px 12px 44px 12px',
      '--ab': '#9c2453',
      '--ab-texto': 'rgb(255 255 255 / 0.85)',
      '--ab-pulsado': '#c23a70',
      '--cruceta': '#2a2a2e',
      '--cruceta-pulsado': '#56565c',
      '--pequeno': '#8c8d94',
      '--pequeno-texto': 'rgb(255 255 255 / 0.9)',
      '--pequeno-giro': '-24deg',
      '--hombro': '#b3b0aa',
      '--hombro-texto': '#3c3c44',
      '--herramienta': 'rgb(0 0 0 / 0.07)',
      '--herramienta-texto': '#3c3c44',
      '--borde': 'transparent',
    },
  },
  {
    id: 'advance',
    nombre: 'Advance',
    arriba: '#5247aa',
    abajo: '#3a308e',
    vars: {
      '--fondo': 'linear-gradient(180deg, #5247aa, #3a308e)',
      '--marco': '#16161c',
      '--marco-relleno': '10px',
      '--marco-radio': '14px',
      '--ab': '#dcdce8',
      '--ab-texto': '#3a308e',
      '--ab-pulsado': '#ffffff',
      '--cruceta': '#24242c',
      '--cruceta-pulsado': '#4c4c58',
      '--pequeno': '#24242c',
      '--pequeno-texto': 'rgb(255 255 255 / 0.8)',
      '--hombro': '#8d86c8',
      '--hombro-texto': '#1d1a44',
      '--herramienta': 'rgb(0 0 0 / 0.18)',
      '--herramienta-texto': 'rgb(255 255 255 / 0.9)',
      '--borde': 'transparent',
    },
  },
  {
    // NES (v0.23.0): gris claro, la franja oscura de la consola y A y B rojos
    id: 'ochobits',
    nombre: 'Ocho bits',
    arriba: '#d9d8d3',
    abajo: '#b8b7b1',
    vars: {
      '--fondo': 'linear-gradient(180deg, #d9d8d3 0%, #cfcec8 62%, #2b2b2e 62.2%, #2b2b2e 64%, #b8b7b1 64.2%)',
      // Con la DS en vertical, la franja va entre las pantallas y los botones, como una bisagra (v0.48.2)
      '--fondo-liso': 'linear-gradient(180deg, #d9d8d3, #cfcec8)',
      '--fondo-bisagra': 'linear-gradient(180deg, #2b2b2e 0 7px, #b8b7b1 7px)',
      '--marco': '#1f1f22',
      '--marco-relleno': '10px',
      '--marco-radio': '6px',
      '--ab': '#c4232b',
      '--ab-texto': 'rgb(255 255 255 / 0.9)',
      '--ab-pulsado': '#e2464e',
      '--cruceta': '#1f1f22',
      '--cruceta-pulsado': '#4a4a50',
      '--pequeno': '#3a3a3e',
      '--pequeno-texto': 'rgb(255 255 255 / 0.85)',
      '--hombro': '#a5a49e',
      '--hombro-texto': '#2b2b2e',
      '--herramienta': 'rgb(0 0 0 / 0.08)',
      '--herramienta-texto': '#2b2b2e',
      '--borde': 'transparent',
    },
  },
  {
    id: 'super',
    nombre: 'Super',
    arriba: '#d9d9de',
    abajo: '#bdbdc6',
    vars: {
      '--fondo': 'linear-gradient(180deg, #d9d9de, #bdbdc6)',
      '--marco': '#2c2c34',
      '--marco-relleno': '10px',
      '--marco-radio': '14px',
      // Cuatro botones de colores; en el resto de temas, X e Y van como A y B
      '--ab': '#5b5b68',
      '--boton-a': '#c8282f',
      '--boton-b': '#e3ac12',
      '--boton-x': '#2f62b6',
      '--boton-y': '#2f8c56',
      '--ab-texto': 'rgb(255 255 255 / 0.9)',
      '--ab-pulsado': '#7a7a88',
      '--cruceta': '#2c2c34',
      '--cruceta-pulsado': '#55555f',
      '--pequeno': '#8d8d9a',
      '--pequeno-texto': 'rgb(255 255 255 / 0.9)',
      '--hombro': '#a9a9b5',
      '--hombro-texto': '#33333c',
      '--herramienta': 'rgb(0 0 0 / 0.07)',
      '--herramienta-texto': '#3c3c46',
      '--borde': 'transparent',
    },
  },
  {
    // Sega (v0.24.0): negro brillante, botones gris oscuro y un toque rojo en Start
    id: 'negra',
    nombre: 'Negra',
    arriba: '#26262a',
    abajo: '#0e0e10',
    vars: {
      '--fondo': 'linear-gradient(180deg, #26262a, #0e0e10)',
      '--marco': '#000000',
      '--marco-relleno': '10px',
      '--marco-radio': '8px',
      '--ab': '#3d3d44',
      '--ab-texto': 'rgb(255 255 255 / 0.9)',
      '--ab-pulsado': '#66666f',
      '--cruceta': '#3d3d44',
      '--cruceta-pulsado': '#66666f',
      '--pequeno': '#b8282f',
      '--pequeno-texto': 'rgb(255 255 255 / 0.92)',
      '--hombro': '#3d3d44',
      '--hombro-texto': 'rgb(255 255 255 / 0.85)',
      '--herramienta': 'rgb(255 255 255 / 0.08)',
      '--herramienta-texto': 'rgb(255 255 255 / 0.85)',
      '--borde': 'rgb(255 255 255 / 0.12)',
    },
  },
  {
    // Neo Geo (v0.53.0): negro mate y A, B, C y D de cuatro colores
    // (rojo, amarillo, verde y azul), un diseño propio de recreativa
    id: 'recreativa',
    nombre: 'Recreativa',
    consolas: ['neogeo'],
    arriba: '#2a2a2e',
    abajo: '#111114',
    vars: {
      '--fondo': 'linear-gradient(180deg, #2a2a2e, #111114)',
      '--marco': '#000000',
      '--marco-relleno': '10px',
      '--marco-radio': '8px',
      '--ab': '#3d3d44',
      '--ng-a': '#c8282f',
      '--ng-b': '#d99d0e',
      '--ng-c': '#2f8c56',
      '--ng-d': '#2f62b6',
      '--ab-texto': 'rgb(255 255 255 / 0.92)',
      '--ab-pulsado': '#66666f',
      '--cruceta': '#3d3d44',
      '--cruceta-pulsado': '#66666f',
      '--pequeno': '#4a4a52',
      '--pequeno-texto': 'rgb(255 255 255 / 0.9)',
      '--hombro': '#3d3d44',
      '--hombro-texto': 'rgb(255 255 255 / 0.85)',
      '--herramienta': 'rgb(255 255 255 / 0.08)',
      '--herramienta-texto': 'rgb(255 255 255 / 0.85)',
      '--borde': 'rgb(255 255 255 / 0.12)',
    },
  },
  {
    // Mega CD (v0.75.0): gris antracita con un brillo metálico arriba, botones casi negros y Start en un
    // azul acero. Diseño propio
    id: 'antracita',
    nombre: 'Antracita',
    consolas: ['mcd'],
    arriba: '#3a3a42',
    abajo: '#141418',
    vars: {
      '--fondo': 'linear-gradient(180deg, #3a3a42, #1f1f25 55%, #141418)',
      '--marco': '#050507',
      '--marco-relleno': '10px',
      '--marco-radio': '8px',
      '--ab': '#27272d',
      '--ab-texto': 'rgb(255 255 255 / 0.9)',
      '--ab-pulsado': '#55555f',
      '--cruceta': '#27272d',
      '--cruceta-pulsado': '#55555f',
      '--pequeno': '#3f5a7a',
      '--pequeno-texto': 'rgb(255 255 255 / 0.92)',
      '--hombro': '#27272d',
      '--hombro-texto': 'rgb(255 255 255 / 0.85)',
      '--herramienta': 'rgb(255 255 255 / 0.08)',
      '--herramienta-texto': 'rgb(255 255 255 / 0.85)',
      '--borde': 'rgb(255 255 255 / 0.12)',
    },
  },
  {
    // Saturn (v0.54.0): gris pizarra de arriba abajo, botones grafito con el texto claro y los de
    // abajo un poco más oscuros que los de arriba. Diseño propio
    id: 'pizarra',
    nombre: 'Pizarra',
    consolas: ['saturn'],
    arriba: '#3b3f4a',
    abajo: '#1d2027',
    vars: {
      '--fondo': 'linear-gradient(180deg, #3b3f4a, #1d2027)',
      '--marco': '#0e1014',
      '--marco-relleno': '10px',
      '--marco-radio': '10px',
      '--ab': '#2a2e37',
      '--ab-texto': 'rgb(255 255 255 / 0.9)',
      '--ab-pulsado': '#565c6b',
      '--sat-arriba': '#4a4f5c',
      '--cruceta': '#2a2e37',
      '--cruceta-pulsado': '#565c6b',
      '--pequeno': '#4a4f5c',
      '--pequeno-texto': 'rgb(255 255 255 / 0.9)',
      '--hombro': '#4a4f5c',
      '--hombro-texto': 'rgb(255 255 255 / 0.88)',
      '--herramienta': 'rgb(255 255 255 / 0.08)',
      '--herramienta-texto': 'rgb(255 255 255 / 0.85)',
      '--borde': 'rgb(255 255 255 / 0.1)',
    },
  },
  {
    // Dreamcast (v0.87.0): blanco roto con un toque de gris azulado, como su carcasa, y los cuatro botones de
    // colores de su mando (en libretro, su A es la B, su B la A, su X la Y y su Y la X). Diseño propio
    id: 'niebla',
    nombre: 'Niebla',
    consolas: ['dc'],
    arriba: '#e9ebee',
    abajo: '#c9ced5',
    vars: {
      '--fondo': 'linear-gradient(180deg, #e9ebee, #c9ced5)',
      '--marco': '#23262c',
      '--marco-relleno': '10px',
      '--marco-radio': '14px',
      '--ab': '#6b727c',
      '--boton-b': '#cf3a33',
      '--boton-b-texto': 'rgb(255 255 255 / 0.92)',
      '--boton-a': '#2f68bd',
      '--boton-y': '#d69b10',
      '--boton-x': '#2f8f57',
      '--ab-texto': 'rgb(255 255 255 / 0.92)',
      '--ab-pulsado': '#8a919c',
      '--cruceta': '#3b4049',
      '--cruceta-pulsado': '#666d79',
      '--pequeno': '#8b929d',
      '--pequeno-texto': 'rgb(255 255 255 / 0.92)',
      '--hombro': '#b3b9c2',
      '--hombro-texto': '#2f343c',
      '--herramienta': 'rgb(0 0 0 / 0.07)',
      '--herramienta-texto': '#3a3f48',
      '--borde': 'transparent',
    },
  },
  {
    // GameCube: índigo de arriba abajo, A grande en verde, B en rojo y el resto del color del cuerpo,
    // como en el mando de la consola. Diseño propio
    id: 'indigo',
    nombre: 'Índigo',
    consolas: ['gc'],
    arriba: '#4a3f8c',
    abajo: '#2a2357',
    vars: {
      '--fondo': 'linear-gradient(180deg, #4a3f8c, #2a2357)',
      '--marco': '#140f2e',
      '--marco-relleno': '10px',
      '--marco-radio': '12px',
      '--ab': '#5b5199',
      '--boton-a': '#2fa37a',
      '--boton-b': '#c8343a',
      '--boton-c': '#e6b41e',
      '--boton-c-texto': '#3a2c00',
      '--ab-texto': 'rgb(255 255 255 / 0.92)',
      '--ab-pulsado': '#7d73bd',
      '--cruceta': '#5b5199',
      '--cruceta-pulsado': '#7d73bd',
      '--pequeno': '#5b5199',
      '--pequeno-texto': 'rgb(255 255 255 / 0.9)',
      '--hombro': '#5b5199',
      '--hombro-texto': 'rgb(255 255 255 / 0.88)',
      '--herramienta': 'rgb(255 255 255 / 0.1)',
      '--herramienta-texto': 'rgb(255 255 255 / 0.88)',
      '--borde': 'rgb(255 255 255 / 0.12)',
    },
  },
  {
    // Nintendo 64 (v0.32.0): gris carbón, A azul, B verde y botones C amarillos
    id: 'carbon',
    nombre: 'Carbón',
    consolas: ['n64'],
    arriba: '#3a3a40',
    abajo: '#232327',
    vars: {
      '--fondo': 'linear-gradient(180deg, #3a3a40, #232327)',
      '--marco': '#151518',
      '--marco-relleno': '10px',
      '--marco-radio': '12px',
      '--ab': '#4a4a52',
      '--boton-a': '#2f5fc4',
      '--boton-b': '#2f9a52',
      '--boton-c': '#e6b41e',
      '--boton-c-texto': '#3a2c00',
      '--ab-texto': 'rgb(255 255 255 / 0.92)',
      '--ab-pulsado': '#70707a',
      '--cruceta': '#4a4a52',
      '--cruceta-pulsado': '#70707a',
      '--pequeno': '#b8282f',
      '--pequeno-texto': 'rgb(255 255 255 / 0.92)',
      '--hombro': '#4a4a52',
      '--hombro-texto': 'rgb(255 255 255 / 0.88)',
      '--herramienta': 'rgb(255 255 255 / 0.08)',
      '--herramienta-texto': 'rgb(255 255 255 / 0.85)',
      '--borde': 'rgb(255 255 255 / 0.1)',
    },
  },
  {
    // PlayStation (v0.37.0): gris plata, con los botones grises oscuros y los símbolos en blanco
    id: 'plata',
    nombre: 'Plata',
    consolas: ['psx'],
    arriba: '#c4c4cb',
    abajo: '#a3a3ac',
    vars: {
      '--fondo': 'linear-gradient(180deg, #c4c4cb, #a3a3ac)',
      '--marco': '#2a2a30',
      '--marco-relleno': '10px',
      '--marco-radio': '10px',
      '--ab': '#3d3d45',
      '--ab-texto': 'rgb(255 255 255 / 0.9)',
      '--ab-pulsado': '#62626c',
      '--cruceta': '#3d3d45',
      '--cruceta-pulsado': '#62626c',
      '--pequeno': '#5a5a63',
      '--pequeno-texto': 'rgb(255 255 255 / 0.9)',
      '--hombro': '#5a5a63',
      '--hombro-texto': 'rgb(255 255 255 / 0.9)',
      '--herramienta': 'rgb(0 0 0 / 0.14)',
      '--herramienta-texto': 'rgb(0 0 0 / 0.7)',
      '--borde': 'rgb(0 0 0 / 0.12)',
    },
  },
  // Nintendo 64 (v0.51.3): el gris del mando y cuatro carcasas translúcidas o de color, diseños propios
  tema64('mando-gris', 'Mando gris', '#c6c6cc', '#a6a6ae', { marco: '#2a2a30', boton: '#5c5c66', pulsado: '#7e7e8a', claro: true }),
  tema64('humo', 'Humo', '#34363e', '#141519', { marco: '#08080a', boton: 'rgb(255 255 255 / 0.14)', pulsado: 'rgb(255 255 255 / 0.3)' }),
  tema64('jungla', 'Jungla', '#3c8a5c', '#1f5a3a', { marco: '#0f2b1c', boton: '#1d4a31', pulsado: '#2f6c4a', b: '#8cc63f', bTexto: '#1a2a0a' }),
  tema64('fuego', 'Fuego', '#ea7a32', '#b9461a', { marco: '#3a1608', boton: '#7a2c10', pulsado: '#a03e1a' }),
  tema64('hielo', 'Hielo', '#a9d3ee', '#6fa8d2', { marco: '#183652', boton: '#2c5378', pulsado: '#3f6e98', a: '#1b3f9c', claro: true }),
  // PlayStation (v0.51.3): el gris de la consola, negro, blanco, el azul de las de pruebas y verde
  // PlayStation 2 (v0.59.0): negro de arriba abajo con un toque azul oscuro y los botones grafito. Diseño propio
  temaPsx('obsidiana', 'Obsidiana', '#1f2a44', '#07090f', { marco: '#000000', boton: '#2a3247', pulsado: '#45507a', simbolo: 'rgb(255 255 255 / 0.92)' }, ['ps2']),
  // PSP (v0.88.0): negro brillante, como la primera, y blanca
  temaPsx('azabache', 'Azabache', '#26272c', '#050506', { marco: '#000000', boton: '#33343b', pulsado: '#565862', simbolo: 'rgb(255 255 255 / 0.92)' }, ['psp']),
  temaPsx('perla', 'Perla', '#f3f4f6', '#d3d6db', { marco: '#1d1e22', boton: '#a4a8b0', pulsado: '#82868f', simbolo: '#202228', claro: true }, ['psp']),
  // PS Vita (v0.94.0): azul noche con un brillo y blanca
  temaPsx('nocturna', 'Nocturna', '#1b2a49', '#060a14', { marco: '#000000', boton: '#26324f', pulsado: '#4a5f94', simbolo: 'rgb(255 255 255 / 0.92)' }, ['vita']),
  temaPsx('nieve', 'Nieve', '#f6f7fa', '#dadde5', { marco: '#14161c', boton: '#9aa1b0', pulsado: '#7b8394', simbolo: '#1e2230', claro: true }, ['vita']),
  // Nintendo 3DS (v0.89.0): turquesa de arriba abajo con la parte de las pantallas en negro, y negro con rojo oscuro
  tema3ds('laguna', 'Laguna', '#0f7f8a', '#07474f', { boton: '#0a2f35', pulsado: '#1f7480' }),
  tema3ds('granate', 'Granate', '#8f1f2b', '#4a0d15', { boton: '#2b0a0f', pulsado: '#8a3a44' }),
  temaPsx('gris-original', 'Gris original', '#d2cfc8', '#b4b0a8', { marco: '#2e2e33', boton: '#6b6a70', pulsado: '#8b8a92', simbolo: 'rgb(255 255 255 / 0.92)', claro: true }),
  temaPsx('medianoche', 'Medianoche', '#23232b', '#0b0b10', { marco: '#000000', boton: '#3a3a44', pulsado: '#5c5c68', simbolo: 'rgb(255 255 255 / 0.9)' }),
  // Botones en gris medio (v0.51.8): en gris claro, la cruceta y los hombros casi no se distinguían del fondo
  temaPsx('blanca', 'Blanca', '#f0f0f3', '#d6d6dc', { marco: '#3a3a42', boton: '#8e8e98', pulsado: '#7a7a84', simbolo: '#26262c', claro: true }),
  temaPsx('azul-pruebas', 'Azul de pruebas', '#4a6bb4', '#2c4588', { marco: '#121f3e', boton: '#22386e', pulsado: '#3a559a', simbolo: 'rgb(255 255 255 / 0.92)' }),
  temaPsx('esmeralda', 'Esmeralda', '#27917e', '#145e52', { marco: '#06241f', boton: '#0f4a40', pulsado: '#1f6d5e', simbolo: 'rgb(255 255 255 / 0.92)' }),
  color('baya', 'Baya', '#c8265e', '#a51a4b'),
  color('kiwi', 'Kiwi', '#9fc93f', '#84ab2d'),
  color('turquesa', 'Turquesa', '#25aaa3', '#1a8b86'),
  color('amarilla', 'Amarilla', '#f2c40f', '#d9a905'),
  color('uva', 'Uva', '#6d51a3', '#553e88'),
]

/** Tema que se usa con «Según la consola». */
export const TEMA_DE_CONSOLA: Record<Sistema, IdTema> = { gb: 'clasica', gbc: 'uva', gba: 'advance', nes: 'ochobits', snes: 'super', n64: 'carbon', gc: 'indigo', psx: 'plata', ps2: 'obsidiana', psp: 'azabache', vita: 'nocturna', nds: 'oscuro', n3ds: 'laguna', sms: 'negra', gg: 'negra', md: 'negra', mcd: 'antracita', saturn: 'pizarra', dc: 'niebla', neogeo: 'recreativa', wii: 'oscuro', wiiu: 'oscuro', x360: 'oscuro', ps3: 'obsidiana', switch: 'oscuro' }

/** Temas en el orden del selector de una consola: primero los pensados para ella (v0.51.3) */
export function temasPara(sistema: Sistema): Tema[] {
  return [...TEMAS.filter((t) => t.consolas?.includes(sistema)), ...TEMAS.filter((t) => !t.consolas?.includes(sistema))]
}

export function temaPorId(id: IdTema): Tema {
  return TEMAS.find((t) => t.id === id) ?? TEMAS[0]
}

export function temaPara(sistema: Sistema, elegido: IdTema | 'auto' | undefined): Tema {
  return temaPorId(!elegido || elegido === 'auto' ? TEMA_DE_CONSOLA[sistema] : elegido)
}

/** Colores de la pantalla en los juegos de Game Boy sin color (paletas de mGBA). */
export type PaletaGb = 'auto' | 'Grayscale' | 'DMG Green' | 'GB Pocket' | 'GB Light'

export const PALETAS: [PaletaGb, string][] = [
  ['auto', 'Según el tema'],
  ['DMG Green', 'Verde original'],
  ['GB Pocket', 'Pocket'],
  ['GB Light', 'Light'],
  ['Grayscale', 'Gris'],
]

export function paletaPara(tema: Tema, elegida: PaletaGb | undefined): Exclude<PaletaGb, 'auto'> {
  if (elegida && elegida !== 'auto') return elegida
  return tema.id === 'clasica' ? 'DMG Green' : 'Grayscale'
}
