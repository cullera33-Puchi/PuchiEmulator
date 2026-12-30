import { describe, expect, it } from 'vitest'
import { bit } from '../emulador/botones'
import { cambiarAjustes, leerAjustes, POR_DEFECTO } from './ajustes'
import {
  ahorroCalorDe,
  botonesTurbo,
  mascaraConTurbo,
  mascaraTurbo,
  CLAVES_MANDO,
  CLAVES_PANTALLA,
  cambiarMandoJuego,
  claveImagen,
  controlesDe,
  aceptarDe,
  bitCorrer,
  correrDe,
  extrasJrpg,
  nombreBoton,
  mandoDe,
  mascaraConCorrer,
  menusDe,
  opcionesPs2,
  tieneControlesPropios,
  usarControlesGenerales,
} from './mandoJuego'

describe('mando para JRPG', () => {
  it('menú por defecto: X en Super Nintendo y DS, Start en GBA y Game Boy', () => {
    expect(mandoDe({}, 'j', 'snes')).toMatchObject({ jrpg: false, menu: 'X', correr: 'B', aceptar: 'A', direcciones: 8, palancas: false, seis: false, arcade: false, lapiz: false, gatillos: false })
    expect(mandoDe({}, 'j', 'nds').menu).toBe('X')
    expect(mandoDe({}, 'j', 'gba').menu).toBe('START')
    expect(mandoDe({}, 'j', 'gb').menu).toBe('START')
  })

  it('cada consola ofrece solo sus botones', () => {
    expect(menusDe('gba')).toEqual(['START', 'SELECT'])
    expect(menusDe('snes')).toEqual(['X', 'Y', 'START', 'SELECT'])
    expect(correrDe('gba')).toEqual(['B'])
    expect(correrDe('snes')).toEqual(['B', 'Y'])
  })

  it('lo guardado manda, salvo lo que no existe en esa consola', () => {
    expect(mandoDe({ j: { jrpg: true, menu: 'Y', correr: 'Y' } }, 'j', 'snes')).toMatchObject({ jrpg: true, menu: 'Y', correr: 'Y', aceptar: 'A', direcciones: 8, palancas: false, seis: false, arcade: false, lapiz: false, gatillos: false })
    expect(mandoDe({ j: { jrpg: true, menu: 'X', correr: 'Y', direcciones: 4 } }, 'j', 'gba')).toMatchObject({ jrpg: true, menu: 'START', correr: 'B', aceptar: 'A', direcciones: 4, palancas: false, seis: false, arcade: false, lapiz: false, gatillos: false })
    // Aceptar con ○ y correr con ○ solo en PlayStation (v0.74.0)
    expect(mandoDe({ j: { jrpg: true, aceptar: 'B', correr: 'A' } }, 'j', 'snes')).toMatchObject({ aceptar: 'A', correr: 'B' })
    // Palancas analógicas solo en PlayStation (v0.38.0)
    expect(mandoDe({ j: { palancas: true } }, 'j', 'psx').palancas).toBe(true)
    expect(mandoDe({ j: { palancas: true } }, 'j', 'snes').palancas).toBe(false)
    // GameCube: las dos palancas siempre y sin mando para juegos de rol
    expect(mandoDe({}, 'j', 'gc').palancas).toBe(true)
    expect(mandoDe({ j: { jrpg: true } }, 'j', 'gc').jrpg).toBe(false)
    expect(botonesTurbo('gc')).toEqual(['A', 'B', 'X', 'Y', 'Z', 'L', 'R'])
    // Dreamcast (v0.87.0): una palanca, siempre; sin mando para juegos de rol, la PlayStation 2
    expect(mandoDe({}, 'j', 'dc').palancas).toBe(true)
    expect(mandoDe({ j: { jrpg: true } }, 'j', 'ps2').jrpg).toBe(false)
    expect(botonesTurbo('dc')).toEqual(['A', 'B', 'X', 'Y', 'L', 'R'])
    // PSP (v0.88.0): su palanca, siempre, y el mando para juegos de rol como el de PlayStation (✕ acepta, ○ corre)
    expect(mandoDe({}, 'j', 'psp').palancas).toBe(true)
    expect(mandoDe({ j: { jrpg: true } }, 'j', 'psp')).toMatchObject({ jrpg: true, aceptar: 'B', correr: 'A' })
    expect(correrDe('psp')).toEqual(['A', 'B', 'Y'])
    expect(aceptarDe('psp')).toEqual(['B', 'A'])
    expect(botonesTurbo('psp')).toEqual(['A', 'B', 'X', 'Y', 'L', 'R'])
    // Nintendo 3DS (v0.89.0): la palanca, y el mando para juegos de rol de las consolas de Nintendo
    expect(mandoDe({ j: { jrpg: true } }, 'j', 'n3ds')).toMatchObject({ palancas: true, jrpg: true, aceptar: 'A', correr: 'B', menu: 'X' })
    expect(mandoDe({ otro: { jrpg: true } }, 'j', 'gba').jrpg).toBe(false)
  })

  it('PlayStation (v0.74.0): ✕ para aceptar y ○ para correr por defecto, con ○ o □ a elegir', () => {
    expect(mandoDe({}, 'j', 'psx')).toMatchObject({ jrpg: false, menu: 'X', correr: 'A', aceptar: 'B', direcciones: 8, palancas: false, seis: false, arcade: false, lapiz: false, gatillos: false })
    expect(aceptarDe('psx')).toEqual(['B', 'A'])
    expect(aceptarDe('snes')).toEqual(['A'])
    expect(correrDe('psx')).toEqual(['A', 'B', 'Y'])
    // Lo elegido manda
    expect(mandoDe({ j: { jrpg: true, aceptar: 'A', correr: 'B' } }, 'j', 'psx')).toMatchObject({ aceptar: 'A', correr: 'B' })
    expect(mandoDe({ j: { jrpg: true, aceptar: 'B', correr: 'Y' } }, 'j', 'psx')).toMatchObject({ aceptar: 'B', correr: 'Y' })
    // Los símbolos de la consola en las opciones
    expect(['A', 'B', 'X', 'Y', 'START', 'SELECT'].map((b) => nombreBoton('psx', b as 'A'))).toEqual(['○', '✕', '△', '□', 'Start', 'Select'])
    expect(nombreBoton('snes', 'Y')).toBe('Y')
    // Correr con ○ deja pulsado el círculo (la A de libretro)
    expect(bitCorrer('A')).toBe(bit('A'))
  })

  it('PlayStation: lo guardado antes de la v0.74.0 (○ grande y correr con ✕ por defecto) pasa a ✕ grande y correr con ○', () => {
    // Como el Xenogears del usuario: el modo de rol puesto, sin tocar «Correr con»
    const antes = { jrpg: true, menu: 'X' as const, correr: 'B' as const, direcciones: 8 as const, palancas: false, seis: false }
    expect(mandoDe({ j: antes }, 'j', 'psx')).toMatchObject({ jrpg: true, menu: 'X', aceptar: 'B', correr: 'A' })
    // □ elegido a mano se respeta
    expect(mandoDe({ j: { ...antes, correr: 'Y' } }, 'j', 'psx')).toMatchObject({ aceptar: 'B', correr: 'Y' })
    // Y en Super Nintendo nada cambia
    expect(mandoDe({ j: antes }, 'j', 'snes')).toMatchObject({ aceptar: 'A', correr: 'B' })
  })

  it('Saturn (v0.111.0): A o C para aceptar, correr con la que se elija y los que sobran a la vista', () => {
    // A, B y C de la consola son la B, la A y la R de libretro, y X, Y y Z, la Y, la X y la L
    expect(mandoDe({ j: { jrpg: true } }, 'j', 'saturn')).toMatchObject({ jrpg: true, aceptar: 'B' })
    expect(aceptarDe('saturn').map((b) => nombreBoton('saturn', b))).toEqual(['A', 'C'])
    expect(menusDe('saturn').map((b) => nombreBoton('saturn', b))).toEqual(['X', 'Y', 'Z', 'Start'])
    for (const aceptar of aceptarDe('saturn')) {
      expect(correrDe('saturn')).not.toContain(aceptar)
      for (const menu of menusDe('saturn')) {
        const m = mandoDe({ j: { jrpg: true, aceptar, menu } }, 'j', 'saturn')
        expect(new Set([m.aceptar, m.correr, m.menu]).size).toBe(3)
        expect(extrasJrpg('saturn', menu, aceptar)).not.toContain(menu)
        expect(extrasJrpg('saturn', menu, aceptar)).not.toContain(aceptar)
      }
    }
  })

  it('Dreamcast (v0.111.0): con las letras de la consola, A para aceptar o B', () => {
    expect(aceptarDe('dc').map((b) => nombreBoton('dc', b))).toEqual(['A', 'B'])
    expect(mandoDe({ j: { jrpg: true } }, 'j', 'dc')).toMatchObject({ jrpg: true, aceptar: 'B' })
    // Por defecto se corre con la B de la consola, el de cancelar
    expect(nombreBoton('dc', mandoDe({ j: { jrpg: true } }, 'j', 'dc').correr)).toBe('B')
    expect(correrDe('dc').map((b) => nombreBoton('dc', b))).toEqual(['B', 'A', 'X'])
  })

  it('el lápiz con la palanca derecha, solo en las consolas con táctil y activado (v0.111.0)', () => {
    expect(mandoDe({}, 'j', 'nds').lapiz).toBe(true)
    expect(mandoDe({}, 'j', 'n3ds').lapiz).toBe(true)
    expect(mandoDe({ j: { lapiz: false } }, 'j', 'n3ds').lapiz).toBe(false)
    expect(mandoDe({ j: { lapiz: true } }, 'j', 'psp').lapiz).toBe(false)
  })

  it('X e Y que no hacen de menú siguen a la vista', () => {
    expect(extrasJrpg('snes', 'X')).toEqual(['Y'])
    expect(extrasJrpg('snes', 'START')).toEqual(['X', 'Y'])
    expect(extrasJrpg('gba', 'START')).toEqual([])
  })

  it('correr fijo deja el botón pulsado y lo suelta en el hueco para una pulsación nueva', () => {
    const b = bit('B')
    const a = bit('A')
    expect(mascaraConCorrer(a, 0, false)).toBe(a)
    expect(mascaraConCorrer(a, b, false)).toBe(a | b)
    expect(mascaraConCorrer(a | b, b, true)).toBe(a)
  })
})

describe('pantalla y botones por juego', () => {
  const generales = { ...POR_DEFECTO, escalaMando: 1.15, modoMando: 'una-mano' as const }

  it('sin ajustes propios, el juego usa los generales', () => {
    expect(controlesDe(generales, 'j')).toMatchObject({ escalaMando: 1.15, modoMando: 'una-mano', pantallaGrande: true })
    expect(tieneControlesPropios(generales, 'j')).toBe(false)
  })

  it('lo propio del juego manda y no toca a los demás', () => {
    const a = { ...generales, mandos: { j: { escalaMando: 0.8, jrpg: true } } }
    expect(controlesDe(a, 'j').escalaMando).toBe(0.8)
    expect(controlesDe(a, 'j').modoMando).toBe('una-mano')
    expect(controlesDe(a, 'otro').escalaMando).toBe(1.15)
    expect(tieneControlesPropios(a, 'j')).toBe(true)
  })

  it('volver a los generales quita lo propio y conserva el modo JRPG', () => {
    cambiarAjustes({ mandos: {} })
    cambiarMandoJuego('j', { jrpg: true })
    cambiarMandoJuego('j', { escalaMando: 1.3, mano: 'izquierda' })
    expect(leerAjustes().mandos.j).toEqual({ jrpg: true, escalaMando: 1.3, mano: 'izquierda' })
    usarControlesGenerales('j')
    expect(leerAjustes().mandos.j).toEqual({ jrpg: true })
  })
})

describe('pantalla y mando, cada uno por su lado', () => {
  it('volver a los ajustes generales de pantalla no toca los botones, y al revés', () => {
    cambiarAjustes({ mandos: {} })
    cambiarMandoJuego('j', { filtro: 'lcd', nitido: false, escalaMando: 1.3 })
    expect(tieneControlesPropios(leerAjustes(), 'j', CLAVES_PANTALLA)).toBe(true)
    usarControlesGenerales('j', CLAVES_PANTALLA)
    expect(leerAjustes().mandos.j).toEqual({ escalaMando: 1.3 })
    expect(tieneControlesPropios(leerAjustes(), 'j', CLAVES_PANTALLA)).toBe(false)
    usarControlesGenerales('j', CLAVES_MANDO)
    expect(leerAjustes().mandos.j).toEqual({})
  })
})

describe('turbo', () => {
  it('cada consola ofrece sus botones', () => {
    expect(botonesTurbo('gb')).toEqual(['A', 'B'])
    expect(botonesTurbo('gba')).toEqual(['A', 'B', 'L', 'R'])
    expect(botonesTurbo('snes')).toEqual(['A', 'B', 'X', 'Y', 'L', 'R'])
  })

  it('Mega Drive con seis botones (v0.52.2): también X, Y y Z (L, X y R de libretro)', () => {
    expect(botonesTurbo('md')).toEqual(['Y', 'A', 'B'])
    expect(botonesTurbo('md', true)).toEqual(['Y', 'B', 'A', 'L', 'X', 'R'])
    expect(mascaraTurbo({ j: { turbo: ['L', 'R'] } }, 'j', 'md')).toBe(0)
    expect(mascaraTurbo({ j: { turbo: ['L', 'R'], seis: true } }, 'j', 'md')).toBe(bit('L') | bit('R'))
  })

  it('el mando de seis botones solo vale en Mega Drive (v0.52.2)', () => {
    expect(mandoDe({ j: { seis: true } }, 'j', 'md').seis).toBe(true)
    expect(mandoDe({ j: { seis: true } }, 'j', 'sms').seis).toBe(false)
    expect(mandoDe({ j: { seis: true } }, 'j', 'snes').seis).toBe(false)
    expect(mandoDe({}, 'j', 'md').seis).toBe(false)
  })

  it('solo cuentan los botones que tiene la consola', () => {
    expect(mascaraTurbo({ j: { turbo: ['A', 'X'] } }, 'j', 'gba')).toBe(bit('A'))
    expect(mascaraTurbo({}, 'j', 'gba')).toBe(0)
  })

  it('mantener un botón con turbo lo pulsa y lo suelta cada 3 fotogramas; el resto no cambia', () => {
    const a = bit('A')
    const b = bit('B')
    const vistos = Array.from({ length: 12 }, (_, f) => mascaraConTurbo(a | b, a, f) & a)
    expect(vistos).toEqual([a, a, a, 0, 0, 0, a, a, a, 0, 0, 0])
    expect(mascaraConTurbo(b, a, 4)).toBe(b)
  })
})

describe('claveImagen (v0.51.2)', () => {
  it('cambia con la resolución y el dibujo de N64 y la resolución de PlayStation, y no en las demás', () => {
    const a = { ...POR_DEFECTO, mandos: {} }
    expect(claveImagen(a, 'j', 'n64')).toBe('1.5|completo')
    expect(claveImagen({ ...a, mandos: { j: { resolucionN64: '3' } } }, 'j', 'n64')).toBe('3|completo')
    expect(claveImagen({ ...a, mandos: { j: { dibujoN64: 'rapido' } } }, 'j', 'n64')).toBe('1.5|rapido')
    expect(claveImagen(a, 'j', 'psx')).not.toBe(claveImagen({ ...a, mandos: { j: { resolucionPsx: '2' } } }, 'j', 'psx'))
    expect(claveImagen(a, 'j', 'psx')).not.toBe(claveImagen({ ...a, mandos: { j: { dibujoPsx: 'grafica' } } }, 'j', 'psx'))
    // El traductor de PlayStation (v0.99.0): activado sin elegir nada; quitarlo reabre el juego
    expect(claveImagen(a, 'j', 'psx')).toBe('x1|traductor')
    expect(claveImagen({ ...a, mandos: { j: { traductorPsx: false } } }, 'j', 'psx')).toBe('x1|interprete')
    expect(claveImagen({ ...a, mandos: { j: { resolucionN64: '3' } } }, 'j', 'snes')).toBe('')
    // Dreamcast (v0.87.0): la resolución reabre el juego
    expect(claveImagen(a, 'j', 'dc')).toBe('1')
    expect(claveImagen({ ...a, mandos: { j: { resolucionDc: '1.5' } } }, 'j', 'dc')).toBe('1.5')
    // PSP: el pack de texturas en HD (v0.90.0); la resolución se cambia en marcha (v0.177.0)
    expect(claveImagen(a, 'j', 'psp')).toBe('ajustadas')
    expect(claveImagen({ ...a, mandos: { j: { resolucionPsp: '3', texturasPsp: 'no' } } }, 'j', 'psp')).toBe('no')
    // PlayStation 2 (v0.133.0): lo mismo con los de PCSX2; la resolución se cambia en marcha
    expect(claveImagen({ ...a, mandos: { j: { texturasHd: 'no' } } }, 'j', 'ps2')).not.toBe(claveImagen(a, 'j', 'ps2'))
    expect(claveImagen({ ...a, mandos: { j: { resolucionPs2: '1.5' } } }, 'j', 'ps2')).toBe(claveImagen(a, 'j', 'ps2'))
    // La 3DS cambia la resolución y las pantallas con el juego en marcha: no se reabre
    expect(claveImagen({ ...a, mandos: { j: { resolucion3ds: '3', pantallas3ds: 'una' } } }, 'j', 'n3ds')).toBe(claveImagen(a, 'j', 'n3ds'))
    // El hilo de dibujo, activado desde la v0.203.0, sí
    expect(claveImagen({ ...a, mandos: { j: { hiloDibujo3ds: false } } }, 'j', 'n3ds')).not.toBe(claveImagen(a, 'j', 'n3ds'))
    // GameCube: la resolución se cambia en marcha (v0.129.0) y no cuenta
    expect(claveImagen(a, 'j', 'gc')).toBe('si|no|si|auto|normal|no|ajustadas')
    expect(claveImagen({ ...a, mandos: { j: { resolucionGc: '2' } } }, 'j', 'gc')).toBe('si|no|si|auto|normal|no|ajustadas')
    expect(claveImagen({ ...a, mandos: { j: { traductorGc: false } } }, 'j', 'gc')).toBe('no|no|si|auto|normal|no|ajustadas')
    // Dos hilos (v0.81.14, en pruebas): apagado por defecto; cambiarlo reabre el juego
    expect(claveImagen({ ...a, mandos: { j: { dosHilosGc: true } } }, 'j', 'gc')).toBe('si|si|si|auto|normal|no|ajustadas')
    // F-Zero GX (v0.95.1): el dibujo en otro hilo, activado; quitarlo reabre el juego
    expect(claveImagen(a, 'j', 'gc', 'GFZE01')).toBe('si|libre|si|auto|fzero|si|ajustadas')
    expect(claveImagen({ ...a, mandos: { j: { dibujoAparteGc: false } } }, 'j', 'gc', 'GFZE01')).toBe('si|no|si|auto|fzero|si|ajustadas')
    // Sombreadores sin parar el juego (v0.81.17): activado por defecto; quitarlo reabre el juego
    expect(claveImagen({ ...a, mandos: { j: { sombreadoresGc: false } } }, 'j', 'gc')).toBe('si|no|no|auto|normal|no|ajustadas')
    // Menos imágenes si el juego no llega (v0.123.0)
    expect(claveImagen({ ...a, mandos: { j: { imagenesGc: false } } }, 'j', 'gc')).toBe('si|no|si|todas|normal|no|ajustadas')
  })
})

describe('ajustes de emulación de PlayStation 2 (v0.59.4)', () => {
  it('por defecto, redondeo como la consola y filtro de WebGL; la geometría, solo si se pide y con el redondeo puesto', () => {
    expect(opcionesPs2(POR_DEFECTO)).toEqual({ 'play-hilos': 'si', 'play-redondeo': 'si', 'play-redondeo-vu': 'no', 'play-filtro-gl': 'si', 'play-dibujado': 'si', 'play-lotes': 'si', 'play-traductor': 'si', 'play-traductor-vu': 'si', 'play-resolucion': '1', 'play-imagenes': 'auto', 'play-esperas-iop': 'si', 'play-en-linea': 'si', 'play-esperas-ee': 'si' })
    expect(opcionesPs2({ redondeoPs2: true, redondeoVuPs2: true, filtroGlPs2: false, dosHilosPs2: false, dibujadoPs2: false, lotesPs2: false })).toEqual({ 'play-hilos': 'no', 'play-redondeo': 'si', 'play-redondeo-vu': 'si', 'play-filtro-gl': 'no', 'play-dibujado': 'no', 'play-lotes': 'no', 'play-traductor': 'si', 'play-traductor-vu': 'si', 'play-resolucion': '1', 'play-imagenes': 'auto', 'play-esperas-iop': 'si', 'play-en-linea': 'si', 'play-esperas-ee': 'si' })
    // Las esperas del IOP (v0.69.0), las funciones en línea (v0.72.0) y las esperas del EE (v0.73.0) se pueden quitar
    expect(opcionesPs2({ esperasIopPs2: false, enLineaPs2: false, esperasEePs2: false })).toMatchObject({ 'play-esperas-iop': 'no', 'play-en-linea': 'no', 'play-esperas-ee': 'no' })
    // El traductor propio del procesador (v0.96.0) se puede quitar
    expect(opcionesPs2({ resolucionPs2: '1.5' })).toMatchObject({ 'play-resolucion': '1.5' })
    expect(opcionesPs2({ traductorPs2: false })).toMatchObject({ 'play-traductor': 'no', 'play-traductor-vu': 'si' })
    expect(opcionesPs2({ imagenesPs2: 'mitad' })).toMatchObject({ 'play-imagenes': 'mitad' })
    expect(opcionesPs2({ traductorVuPs2: false })).toMatchObject({ 'play-traductor': 'si', 'play-traductor-vu': 'no' })
    // Los dos ajustes en pruebas que cerraban la app ya no existen (v0.73.0)
    expect(Object.keys(opcionesPs2(POR_DEFECTO))).not.toContain('play-lotes-iop')
    expect(Object.keys(opcionesPs2(POR_DEFECTO))).not.toContain('play-tabla-comun')
    expect(opcionesPs2({ redondeoPs2: false, redondeoVuPs2: true, filtroGlPs2: true, dosHilosPs2: true, dibujadoPs2: true })['play-redondeo-vu']).toBe('no')
    expect(opcionesPs2({ redondeoPs2: true, redondeoVuPs2: false, filtroGlPs2: true, dosHilosPs2: true, dibujadoPs2: true })['play-dibujado']).toBe('si')
  })

  it('cambiarlos con el juego abierto lo reabre en el mismo punto (claveImagen cambia)', () => {
    const a = { ...POR_DEFECTO, mandos: {} }
    const antes = claveImagen(a, 'j', 'ps2')
    const despues = claveImagen({ ...a, mandos: { j: { redondeoVuPs2: true } } }, 'j', 'ps2')
    expect(antes).not.toBe(despues)
    expect(claveImagen({ ...a, mandos: { j: { filtroGlPs2: false } } }, 'j', 'ps2')).not.toBe(antes)
    // La resolución se cambia en marcha (v0.129.0): no vuelve a abrir el juego
    expect(claveImagen({ ...a, mandos: { j: { resolucionPs2: '2' } } }, 'j', 'ps2')).toBe(antes)
    expect(claveImagen({ ...a, mandos: { j: { dosHilosPs2: false } } }, 'j', 'ps2')).not.toBe(antes)
    expect(claveImagen({ ...a, mandos: { j: { dibujadoPs2: false } } }, 'j', 'ps2')).not.toBe(antes)
    expect(CLAVES_PANTALLA).toContain('redondeoPs2')
  })

  it('la palanca de recreativa es solo de Neo Geo y por juego (v0.82.1)', () => {
    expect(mandoDe({ j: { arcade: true } }, 'j', 'neogeo').arcade).toBe(true)
    expect(mandoDe({}, 'j', 'neogeo').arcade).toBe(false)
    expect(mandoDe({ j: { arcade: true } }, 'j', 'snes').arcade).toBe(false)
  })
})

describe('ahorro automático por el calor (v0.134.0)', () => {
  const juego = (nombre: string) => ({ id: 'a', nombre })
  it('viene puesto, menos en los juegos de carreras', () => {
    expect(ahorroCalorDe(POR_DEFECTO, juego('The Simpsons - Hit & Run (Europe)'))).toBe(true)
    for (const n of ['F-Zero GX (USA)', 'FZero GX', 'Gran Turismo 4', 'Burnout 3 - Takedown', 'Need for Speed - Most Wanted', 'Mario Kart - Double Dash!!']) expect(ahorroCalorDe(POR_DEFECTO, juego(n)), n).toBe(false)
  })
  it('manda lo del juego, y sin él lo general', () => {
    expect(ahorroCalorDe({ ...POR_DEFECTO, mandos: { a: { ahorroCalor: true } } }, juego('F-Zero GX'))).toBe(true)
    expect(ahorroCalorDe({ ...POR_DEFECTO, mandos: { a: { ahorroCalor: false } } }, juego('Zelda'))).toBe(false)
    expect(ahorroCalorDe({ ...POR_DEFECTO, ahorroCalor: false }, juego('Zelda'))).toBe(false)
  })
})

describe('el iPhone como volante (v0.160.0)', () => {
  it('solo en los juegos con palanca, apagado, y con los pedales de cada consola', () => {
    expect(mandoDe({ j: { volante: true } }, 'j', 'snes').volante).toBe(false)
    expect(mandoDe({ j: { volante: true } }, 'j', 'psx').volante).toBe(false)
    expect(mandoDe({ j: { volante: true, palancas: true } }, 'j', 'psx').volante).toBe(true)
    expect(mandoDe({}, 'j', 'ps2')).toMatchObject({ volante: false, gradosVolante: 30, conducir: true, acelerar: 'B', frenar: 'Y' })
    // Los gatillos, con el volante si no se ha dicho otra cosa (v0.161.0)
    expect(mandoDe({}, 'j', 'ps2').gatillos).toBe(false)
    expect(mandoDe({ j: { volante: true } }, 'j', 'ps2').gatillos).toBe(true)
    expect(mandoDe({ j: { volante: true, gatillos: false } }, 'j', 'ps2').gatillos).toBe(false)
    expect(mandoDe({ j: { volante: true } }, 'j', 'gc').gatillos).toBe(false)
    expect(mandoDe({}, 'j', 'gc')).toMatchObject({ acelerar: 'A', frenar: 'B' })
    expect(mandoDe({}, 'j', 'dc')).toMatchObject({ acelerar: 'R', frenar: 'L' })
  })

  it('lo guardado que no vale para esa consola vuelve a lo de siempre', () => {
    const j = { volante: true, acelerar: 'R2', frenar: 'START', gradosVolante: 77 } as never
    expect(mandoDe({ j }, 'j', 'ps2')).toMatchObject({ acelerar: 'R2', frenar: 'Y', gradosVolante: 30 })
    expect(mandoDe({ j }, 'j', 'gc')).toMatchObject({ acelerar: 'A', frenar: 'B' })
  })
})
