import { describe, expect, it } from 'vitest'
import { programaDc, codigoParaDolphin, programaGc, programaPs2, programaPsp } from './codigosProgramas'
import { leerBasePs2, leerChtMemoria, leerIniDolphin, leerPnach } from './ficherosTrucos'
import { envios, trucosPorDisco, urlTrucos } from './trucos'

describe('Códigos de PlayStation 2 a programas (v0.181.0)', () => {
  it('escrituras de uno, dos y cuatro bytes, y las que dicen dónde se engancha el cartucho, que no hacen falta', () => {
    expect(programaPs2('00123456 000000AB+10123456 0000ABCD+20123456 12345678+902C4E08 0C0B1332'.replace('20123456', '20123458'))).toEqual(['w1:123456:AB', 'w2:123456:ABCD', 'w4:123458:12345678'])
  })
  it('una condición salta justo las líneas que dice', () => {
    expect(programaPs2('D0123456 0000FFFB+20200000 00000001')).toEqual(['e2:123456:FFFB:0:1', 'w4:200000:1'])
    expect(programaPs2('E0020001 00123456+20200000 00000001+20200004 00000002+20200008 00000003')).toEqual(['e2:123456:1:0:2', 'w4:200000:1', 'w4:200004:2', 'w4:200008:3'])
  })
  it('punteros, varias escrituras seguidas y copias', () => {
    expect(programaPs2('60200000 0000270F+00020001 00000010')).toEqual(['l0:200000', 'w4p:10:270F'])
    expect(programaPs2('40200000 00030002+00000005 00000001')).toEqual(['w4:200000:5', 'w4:200008:6', 'w4:200010:7'])
    expect(programaPs2('50200000 00000010+00300000 00000000')).toEqual(['c0:200000:300000:10'])
  })
  it('un código sin descifrar escribiría en cualquier sitio: no se pone', () => {
    for (const c of ['2A973DBD 8B4E1FFB', '2A973DBC 8B4E1FFB', '20123456 00000001', '10123455 00000001', 'D2123456 00000001', '30000001 02100000']) expect(programaPs2(c)).toBeNull()
  })
  it('lo que no se entiende entero no se pone a medias', () => {
    for (const c of ['20123456 ????????', '20123456', '2012345 12345678', '40200000 00030002', 'F0100008 0000000E', 'B0123456 00000001', 'hola']) expect(programaPs2(c)).toBeNull()
    // Solo una condición no hace nada
    expect(programaPs2('D0123456 0000FFFB')).toBeNull()
  })
})

describe('Códigos de PSP, Dreamcast y GameCube a programas (v0.181.0)', () => {
  it('PSP: las direcciones se cuentan desde donde empieza la memoria del juego', () => {
    expect(programaPsp('_L 0x20123456 0x000003E7')).toEqual(['w4:8923456:3E7'])
    expect(programaPsp('_L 0x20000010 0x00000001 _L 0x00000020 0x00000002')).toEqual(['w4:8800010:1', 'w1:8800020:2'])
    expect(programaPsp('_L 0xE0010001 0x00000010 _L 0x20000020 0x00000005')).toEqual(['e2:8800010:1:0:1', 'w4:8800020:5'])
  })
  it('Dreamcast: una lista de números, con códigos de distinto largo', () => {
    expect(programaDc('02123456 000003E7+00000010 00000001')).toEqual(['w4:C123456:3E7', 'w1:C000010:1'])
    expect(programaDc('0D001000+00000005+04002000+00020001+00000007')).toEqual(['e2:C001000:5:0:2', 'w4:C002000:7', 'w4:C002004:7'])
  })
  it('GameCube: la misma línea no es lo mismo en Action Replay y en Gecko', () => {
    expect(programaGc('ar:040F2E3C 60000000')).toEqual(['w4:800F2E3C:60000000'])
    expect(programaGc('ar:020F2E3C 0001ABCD')).toEqual(['w2:800F2E3C:ABCD', 'w2:800F2E3E:ABCD'])
    // 0A: si es igual, la línea siguiente. En Gecko, 28 con máscara y hasta E2
    expect(programaGc('ar:0A200000 00001234+04200010 00000001')).toEqual(['e2:80200000:1234:0:1', 'w4:80200010:1'])
    expect(programaGc('gecko:28200000 00001234+04200010 00000001+E2000001 00000000+04200020 00000002')).toEqual(['e2:80200000:1234:0:1', 'w4:80200010:1', 'w4:80200020:2'])
  })
  it('GameCube: código nuevo de Gecko, que se reconoce también sin decir de cuál es', () => {
    const p = ['h4:80005000:4', 'i4:0:3C600000', 'i4:0:60000000', 'i4:0:4E800020']
    expect(programaGc('C2005000 00000002+3C600000 60000000+4E800020 00000000')).toEqual([...p, 'i4'.concat(':0')])
    expect(programaGc('C2005000 00000003+3C600000 60000000')).toBeNull()
  })
  it('GameCube: el puntero de partida se pone siempre, aunque se use primero dentro de una condición', () => {
    expect(programaGc('gecko:20200000 00000001+14000010 00000005+E2000001 00000000+14000020 00000006')).toEqual(['P0:80000000', 'e4:80200000:1:0:1', 'w4p:10:5', 'w4p:20:6'])
    // Con registros, no
    expect(programaGc('gecko:48001000 80200000+14000010 00000005')).toBeNull()
  })
  it('los cifrados se rechazan', () => {
    expect(programaGc('ar:TWY5-UK3Z-T49JP')).toBeNull()
  })
})

describe('Ficheros de trucos de cada archivo (v0.181.0)', () => {
  it('.pnach de PCSX2: las secciones seguidas con el mismo nombre son un truco', () => {
    const t = leerPnach('gametitle=X\n[Vida]\npatch=1,EE,2037F610,extended,00000009\n[Vida]\npatch=1,EE,2037F614,extended,9\n[Del otro procesador]\npatch=1,IOP,2037F610,word,1\n[Dinero]\npatch=0,EE,0037F620,word,270F // nota\n')
    expect(t).toEqual([
      { nombre: 'Vida', codigo: '2037F610 00000009+2037F614 00000009' },
      { nombre: 'Dinero', codigo: '2037F620 0000270F' },
    ])
  })
  it('.pnach con espacios tras las comas; una línea que no se entiende deja fuera el truco entero', () => {
    expect(leerPnach('[Oro]\npatch=1, EE, 0037F620, word, 270F\n[Medias]\npatch=1,EE,2037F610,extended,9\npatch=1,EE,,extended,9\n').map((t) => t.nombre)).toEqual(['Oro'])
  })
  it('CheatDevicePS2: solo el juego pedido', () => {
    const base = '"Otro"\nVida\n20000000 00000001\n\n"Mi juego"\nEnable Code (Must Be On)\n902C4E08 0C0B1332\nDinero\n20123456 000F423F\n20123458 000F423F\n"Tercero"\nX\n20000000 00000001\n'
    expect(leerBasePs2(base, 'Mi juego').map((t) => t.nombre)).toEqual(['Enable Code (Must Be On)', 'Dinero'])
    expect(leerBasePs2(base, 'Mi juego')[1].codigo).toBe('20123456 000F423F+20123458 000F423F')
  })
  it('.ini de Dolphin: cada código lleva delante de cuál es, y los cifrados no entran', () => {
    const t = leerIniDolphin('# GFZE01\n[Core]\nX = 1\n[ActionReplay]\n$Vida\n040F2E3C 60000000\n$Cifrado\nTWY5-UK3Z-T49JP\n[Gecko]\n$16:9 Widescreen [autor]\nC2005000 00000001\n60000000 00000000\n*nota\n')
    expect(t).toEqual([
      { nombre: 'Vida', codigo: 'ar:040F2E3C 60000000' },
      { nombre: '16:9 Widescreen', codigo: 'gecko:C2005000 00000001+60000000 00000000' },
    ])
  })
  it('.cht de Dreamcast con direcciones en lugar de códigos', () => {
    const una = (n: number, desc: string, dir: number, valor: number) => `cheat${n}_desc = "${desc}"\ncheat${n}_handler = "1"\ncheat${n}_cheat_type = "1"\ncheat${n}_memory_search_size = "5"\ncheat${n}_address = "${dir}"\ncheat${n}_value = "${valor}"\n`
    // Una condición vale para todas las repeticiones de la entrada siguiente
    const condicion = 'cheat0_desc = "Todo"\ncheat0_handler = "1"\ncheat0_cheat_type = "4"\ncheat0_memory_search_size = "4"\ncheat0_address = "4096"\ncheat0_value = "5"\n'
    const repetida = una(1, 'Todo', 0x2000, 1) + 'cheat1_repeat_count = "2"\ncheat1_repeat_add_to_address = "1"\n' + una(2, 'Todo', 0x3000, 2)
    expect(leerChtMemoria(condicion + repetida)[0].codigo).toBe('0D001000 00000005+02002000 00000001+0D001000 00000005+02002004 00000001+02003000 00000002')
    expect(leerChtMemoria(una(0, 'Vida', 0x1234, 99) + una(1, 'Vida (Continued)', 0x1238, 98))).toEqual([{ nombre: 'Vida', codigo: '02001234 00000063+02001238 00000062' }])
  })
})

describe('Trucos por la versión exacta del disco (v0.181.0)', () => {
  const ps2 = { carpeta: 'ps2', nombres: ['Juego', 'Juego', 'Juego (USA)', 'Otro'], ficheros: ['c/SLES-50916_11111111', 'c/22222222', 'b/Juego', 'c/33333333'], series: { SLES50916: 'Juego (Europe)', SLUS20001: 'Juego (USA)', SLES99999: 'Juego (Spain)' } }
  it('PlayStation 2: por el código o por la suma; la base americana, solo con un disco americano', () => {
    expect(trucosPorDisco('ps2', ps2, { serie: 'SLES50916', nombre: 'x' }).exactos.map((f) => f.nombre)).toEqual(['c/SLES-50916_11111111'])
    expect(trucosPorDisco('ps2', ps2, { serie: 'SLES50916', suma: '22222222', nombre: 'x' }).exactos.map((f) => f.nombre)[0]).toBe('c/22222222')
    expect(trucosPorDisco('ps2', ps2, { serie: 'SLUS20001', nombre: 'x' }).exactos.map((f) => f.nombre)).toEqual(['b/Juego'])
    const europeo = trucosPorDisco('ps2', ps2, { serie: 'SLES99999', nombre: 'x' })
    expect(europeo.exactos).toEqual([])
    expect(europeo.parecidos.length).toBe(3)
    expect(europeo.juego).toBe('Juego (Spain)')
  })
  const gc = { carpeta: 'gc', nombres: ['Melee', 'Melee (USA) (Rev 2)', 'F-Zero GX (USA)', 'F-Zero GX (Europe)'], ficheros: ['GAL', 'GALE01r2', 'GFZE01', 'GFZP01'] }
  it('GameCube: primero la revisión del disco, después el juego y después todas las regiones', () => {
    expect(trucosPorDisco('gc', gc, { serie: 'GALE01', suma: 'r2', nombre: 'x' }).exactos[0].nombre).toBe('GALE01r2')
    expect(trucosPorDisco('gc', gc, { serie: 'GALE01', suma: 'r0', nombre: 'x' }).exactos[0].nombre).toBe('GAL')
    expect(trucosPorDisco('gc', gc, { serie: 'GFZE01', suma: 'r0', nombre: 'x' }).exactos[0].nombre).toBe('GFZE01')
    // De otra región, con aviso
    expect(trucosPorDisco('gc', gc, { serie: 'GFZJ01', nombre: 'x' })).toMatchObject({ exactos: [], parecidos: [{ nombre: 'GFZP01' }, { nombre: 'GFZE01' }] })
  })
  it('PSP y Dreamcast', () => {
    const psp = { carpeta: 'psp', nombres: ['Juego (Europe) [ULES-00979]', 'Juego (USA) [ULUS-10001]'] }
    expect(trucosPorDisco('psp', psp, { serie: 'ULES00979', nombre: 'x' }).exactos.map((f) => f.nombre)).toEqual(['Juego (Europe) [ULES-00979]'])
    const dc = { carpeta: 'dc', nombres: ['Juego (USA)', 'Juego (Europe)'], series: { '51064': 'Juego (USA)', T1234M: 'Juego (Japan)' } }
    expect(trucosPorDisco('dc', dc, { serie: 'MK-51064', nombre: 'x' }).exactos.map((f) => f.nombre)).toEqual(['Juego (USA)'])
    expect(trucosPorDisco('dc', dc, { serie: 'T1234M', nombre: 'x' })).toMatchObject({ exactos: [], juego: 'Juego (Japan)' })
  })
  it('de dónde se descarga cada uno', () => {
    expect(urlTrucos({ carpeta: 'ps2', nombre: 'c/SLES-50916_11111111' })).toContain('/cheats/SLES-50916_11111111.pnach')
    expect(urlTrucos({ carpeta: 'ps2', nombre: 'b/Juego' })).toContain('CheatDatabase.txt')
    expect(urlTrucos({ carpeta: 'gc', nombre: 'GFZE01' })).toContain('/GameSettings/GFZE01.ini')
  })
  it('lo que no cabe entre todos los puestos se queda fuera, entero', () => {
    const largo = Array.from({ length: 5000 }, (_, i) => `2${(0x100000 + i * 4).toString(16).padStart(7, '0')} 00000001`).join('+')
    const t = Array.from({ length: 7 }, (_, i) => ({ nombre: `T${i}`, codigo: largo, activo: true }))
    const r = envios(t, 'ps2')
    expect(r.codigos.length).toBe(3)
    expect(r.fuera.map((x) => x.nombre)).toEqual(['T3', 'T4', 'T5', 'T6'])
  })
})

describe('los de GameCube, para Dolphin en el ordenador (v0.223.0)', () => {
  it('llevan su tipo delante y las líneas limpias', () => {
    expect(codigoParaDolphin('gecko:040F2E3C 60000000')).toBe('gecko:040F2E3C 60000000')
    expect(codigoParaDolphin('040f2e3c 60000000+040F2E40 00000001')).toMatch(/^ar:040F2E3C 60000000\+040F2E40 00000001$/)
    expect(codigoParaDolphin('no es un código')).toBeNull()
  })
})
