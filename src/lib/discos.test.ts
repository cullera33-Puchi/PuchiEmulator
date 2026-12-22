import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { agruparDiscos, arrancaComoPs2, discoEnZip, cueParaIso, regionDelDiscoMcd, regionPorNombre, sistemaDelChd, destinoSbi, discoDelEstado, nombreSbiPbp, tieneSbi, cueParaBin, discosQueFaltan, esChd, esCdi, esPbp, esSectorCd, ficherosDeGrupo, ficherosDelCue, ficherosDelGdi, listaDeDiscos, numeroDeDisco, numerosDeDisco, pareceDePlayStation, planJuntar, sistemaDelDisco, reescribirCue, reescribirGdi, seLeeEntero, type Disco } from './discos'
import { Sha1 } from './sha1'
import { leerBlob } from './zipFichero'
import { zipSync } from 'fflate'

const fixture = (n: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/${n}`, import.meta.url)))
const fichero = (nombre: string, datos: Uint8Array | string) => new File([datos as BlobPart], nombre)

describe('SHA-1 por trozos', () => {
  it('da lo mismo que de una vez, partido de cualquier manera', () => {
    const datos = new Uint8Array(200_003).map((_, i) => (i * 31 + 7) & 0xff)
    const esperado = createHash('sha1').update(datos).digest('hex')
    for (const trozo of [1, 63, 64, 65, 1000, 65536, datos.length]) {
      const h = new Sha1()
      for (let i = 0; i < datos.length; i += trozo) h.actualizar(datos.subarray(i, i + trozo))
      expect(h.resumen()).toBe(esperado)
    }
  })

  it('vacío y con longitudes en el borde del relleno', () => {
    for (const n of [0, 55, 56, 64, 119, 120]) {
      const datos = new Uint8Array(n).fill(0x61)
      const h = new Sha1()
      h.actualizar(datos)
      expect(h.resumen()).toBe(createHash('sha1').update(datos).digest('hex'))
    }
  })
})

describe('discos de PlayStation', () => {
  it('reconoce un sector de CD y un CHD', () => {
    expect(esSectorCd(fixture('prueba-psx.bin'))).toBe(true)
    expect(esChd(fixture('prueba-psx.chd'))).toBe(true)
    expect(esSectorCd(fixture('prueba.md'))).toBe(false)
    expect(esChd(fixture('prueba-psx.bin'))).toBe(false)
  })

  it('lee los ficheros de una hoja CUE y los cambia de nombre', () => {
    const cue = 'FILE "Juego (Pista 1).bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\nFILE "Juego (Pista 2).bin" BINARY\r\n  TRACK 02 AUDIO\r\n    INDEX 00 00:00:00\r\n    INDEX 01 00:02:00\r\n'
    expect(ficherosDelCue(cue)).toEqual(['Juego (Pista 1).bin', 'Juego (Pista 2).bin'])
    expect(ficherosDelCue('FILE juego.bin BINARY\nTRACK 01 MODE2/2352')).toEqual(['juego.bin'])
    const nueva = reescribirCue(cue, new Map([['juego (pista 1).bin', 'pista1.bin'], ['juego (pista 2).bin', 'pista2.bin']]))
    expect(ficherosDelCue(nueva)).toEqual(['pista1.bin', 'pista2.bin'])
    expect(nueva).toContain('TRACK 02 AUDIO')
  })

  it('hoja para un BIN suelto, según el modo de su primer sector', () => {
    expect(cueParaBin('pista1.bin', 2)).toContain('MODE2/2352')
    expect(cueParaBin('pista1.bin', 1)).toContain('MODE1/2352')
  })

  it('agrupa el CUE con sus BIN, el CHD y el BIN suelto, y deja lo demás', async () => {
    const cue = fichero('Prueba.cue', 'FILE "PRUEBA-PSX.BIN" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n')
    const bin = fichero('prueba-psx.bin', fixture('prueba-psx.bin'))
    const chd = fichero('Otro.chd', fixture('prueba-psx.chd'))
    const suelto = fichero('Suelto.bin', fixture('prueba-psx.bin'))
    const md = fichero('Sega.bin', fixture('prueba.md'))
    const gba = fichero('juego.gba', fixture('prueba.gba'))
    const { discos, resto, incompletos } = await agruparDiscos([bin, cue, chd, suelto, md, gba])
    expect(incompletos).toEqual([])
    expect(resto.map((f) => f.name)).toEqual(['Sega.bin', 'juego.gba'])
    expect(discos.map((d) => [d.nombre, d.datos.map((f) => f.name)])).toEqual([
      ['Prueba', ['prueba-psx.bin']],
      ['Otro', ['Otro.chd']],
      ['Suelto', ['Suelto.bin']],
    ])
    expect(ficherosDelCue(discos[0].textos[0].contenido)).toEqual(['pista1.bin'])
    expect(ficherosDeGrupo(discos[0])).toEqual({ nombres: ['pista1.bin', 'disco.cue'], principal: 'disco.cue' })
    expect(ficherosDeGrupo(discos[1])).toEqual({ nombres: ['disco.chd'], principal: 'disco.chd' })
    expect(discos[2].textos[0].contenido).toContain('MODE2/2352')
    expect(ficherosDelCue(discos[2].textos[0].contenido)).toEqual(['pista1.bin'])
    expect(discos.every((d) => d.discos === 1)).toBe(true)
  })

  it('un CUE sin su BIN queda como incompleto', async () => {
    const { discos, incompletos } = await agruparDiscos([fichero('Solo.cue', 'FILE "falta.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n')])
    expect(discos).toEqual([])
    expect(incompletos).toEqual(['Solo.cue'])
  })

  it('si falta una pista, las que sí están no entran como otro juego (v0.43.2)', async () => {
    const cue = fichero('Juego.cue', 'FILE "Juego (Track 1).bin" BINARY\r\n  TRACK 01 MODE2/2352\r\nFILE "Juego (Track 2).bin" BINARY\r\n  TRACK 02 AUDIO\r\n')
    const pista1 = fichero('Juego (Track 1).bin', fixture('prueba-psx.bin'))
    const r = await agruparDiscos([cue, pista1])
    expect(r.discos).toEqual([])
    expect(r.resto).toEqual([])
    expect(r.incompletos).toEqual(['Juego.cue'])
    // Y una pista sin su hoja no es un juego: falta el .cue
    const sola = await agruparDiscos([pista1])
    expect(sola.discos).toEqual([])
    expect(sola.sinHoja).toEqual(['Juego (Track 1).bin'])
  })

  it('encuentra el BIN aunque las tildes vengan en otra forma (v0.43.2)', async () => {
    const cue = fichero('Pokémon.cue', `FILE "${'Pokémon.bin'.normalize('NFC')}" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n`)
    const bin = fichero('Pokémon.bin'.normalize('NFD'), fixture('prueba-psx.bin'))
    const r = await agruparDiscos([cue, bin])
    expect(r.incompletos).toEqual([])
    expect(r.discos.length).toBe(1)
  })

  it('no se leen enteras las imágenes de disco que la app no abre ni los .bin enormes (v0.43.2)', () => {
    expect(seLeeEntero('juego.iso', 700 * 1024 * 1024)).toBe(false)
    expect(seLeeEntero('pista2.bin', 300 * 1024 * 1024)).toBe(false)
    expect(seLeeEntero('Sega.bin', 4 * 1024 * 1024)).toBe(true)
    expect(seLeeEntero('juego.nds', 256 * 1024 * 1024)).toBe(true)
  })

  it('número de disco en el nombre', () => {
    expect(numeroDeDisco('Final Fantasy VII (Disc 2).cue')).toEqual({ base: 'Final Fantasy VII', numero: 2 })
    expect(numeroDeDisco('Juego (Spain) (Disco 3 de 4).chd')).toEqual({ base: 'Juego (Spain)', numero: 3, de: 4 })
    expect(numeroDeDisco('Juego [CD1].bin')).toEqual({ base: 'Juego', numero: 1 })
    expect(numeroDeDisco('Juego (Spain).chd')).toEqual({ base: 'Juego (Spain)', numero: null })
    // v0.50.0: sin paréntesis, con letra y con el « 2» que añade Archivos a un fichero repetido
    expect(numeroDeDisco('KOUDELKA CD1.chd')).toEqual({ base: 'KOUDELKA', numero: 1 })
    expect(numeroDeDisco('PARASITE EVE CD2 2.chd')).toEqual({ base: 'PARASITE EVE', numero: 2 })
    expect(numeroDeDisco('Koudelka - Disc 3.cue')).toEqual({ base: 'Koudelka', numero: 3 })
    expect(numeroDeDisco('Koudelka_CD4.bin')).toEqual({ base: 'Koudelka', numero: 4 })
    expect(numeroDeDisco('Koudelka CD1 (Europe).chd')).toEqual({ base: 'Koudelka (Europe)', numero: 1 })
    expect(numeroDeDisco('Koudelka - CD 2 (Spain).chd')).toEqual({ base: 'Koudelka (Spain)', numero: 2 })
    expect(numeroDeDisco('Game Disc One.chd')).toEqual({ base: 'Game', numero: 1 })
    expect(numeroDeDisco('Juego Disco 2 de 3.chd')).toEqual({ base: 'Juego', numero: 2, de: 3 })
    expect(numeroDeDisco('Juego (Disc 2) 2.chd')).toEqual({ base: 'Juego', numero: 2 })
    expect(numeroDeDisco('Metal Gear Solid (Spain) (Disc 1) (v1.1).chd')).toEqual({ base: 'Metal Gear Solid (Spain) (v1.1)', numero: 1 })
    // Lo que no es un número de disco se queda en el nombre: «Parasite Eve 2» es otro juego
    expect(numeroDeDisco('Parasite Eve 2.chd')).toEqual({ base: 'Parasite Eve 2', numero: null })
    expect(numeroDeDisco('Abcd1 Racing.chd')).toEqual({ base: 'Abcd1 Racing', numero: null })
    expect(numeroDeDisco('Ridge Racer.chd')).toEqual({ base: 'Ridge Racer', numero: null })
  })

  it('reconoce un PBP', () => {
    expect(esPbp(new Uint8Array([0, 0x50, 0x42, 0x50, 0, 0]))).toBe(true)
    expect(esPbp(fixture('prueba-psx.bin'))).toBe(false)
  })

  it('junta los discos de un mismo juego, en orden, con una lista .m3u', async () => {
    const bin = fixture('prueba-psx.bin')
    const cue2 = fichero('Juego (Disc 2).cue', 'FILE "Juego (Disc 2).bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n')
    const { discos } = await agruparDiscos([
      cue2,
      fichero('Juego (Disc 2).bin', bin),
      fichero('Juego (Disc 1).chd', fixture('prueba-psx.chd')),
      fichero('Otro.chd', fixture('prueba-psx.chd')),
    ])
    expect(discos.map((d) => [d.nombre, d.discos])).toEqual([
      ['Otro', 1],
      ['Juego', 2],
    ])
    const juego = discos[1]
    expect(juego.datos.map((f) => f.name)).toEqual(['Juego (Disc 1).chd', 'Juego (Disc 2).bin'])
    expect(juego.nombres).toEqual(['disco1.chd', 'disco2-pista1.bin'])
    expect(juego.principal).toBe('discos.m3u')
    expect(juego.textos.map((t) => t.nombre)).toEqual(['disco2.cue', 'discos.m3u'])
    expect(ficherosDelCue(juego.textos[0].contenido)).toEqual(['disco2-pista1.bin'])
    expect(juego.textos[1].contenido).toBe('disco1.chd\ndisco2.cue\n')
  })

  it('distingue un disco de PlayStation de uno de otra consola (v0.47.0)', async () => {
    const bin = fixture('prueba-psx.bin')
    expect(await pareceDePlayStation(fichero('a.bin', bin), bin[15])).toBe(true)
    // Otra consola: el descriptor de volumen dice otra cosa
    const otra = bin.slice()
    const i = 16 * 2352 + 24 + 8
    otra.set(new TextEncoder().encode('SEGA SEGASATURN'.padEnd(32)), i)
    expect(await pareceDePlayStation(fichero('b.bin', otra), otra[15])).toBe(false)
    const r = await agruparDiscos([fichero('Otra consola.bin', otra), fichero('Buena.bin', bin)])
    // Sin decir de qué consola es, va a PlayStation y se pregunta antes de copiarlo
    expect(r.discos.map((d) => [d.nombre, d.sistema, d.dudosos.length])).toEqual([
      ['Otra consola', 'psx', 1],
      ['Buena', 'psx', 0],
    ])
    // Primera pista de música (como los de PC Engine): no es de PlayStation
    const cue = fichero('Musica.cue', 'FILE "musica.bin" BINARY\r\n  TRACK 01 AUDIO\r\n    INDEX 01 00:00:00\r\n')
    const musica = await agruparDiscos([cue, fichero('musica.bin', new Uint8Array(2352 * 20).fill(7))])
    expect(musica.discos[0].dudosos).toEqual(['Musica.cue'])
  })

  it('reconoce los discos de Saturn por su primer sector; el CHD, por la biblioteca (v0.54.0)', async () => {
    const bin = fixture('prueba-saturn.bin')
    const cue = fixture('prueba-saturn.cue')
    const cabeza = bin.subarray(0, 32)
    expect(await sistemaDelDisco(fichero('s.bin', bin), cabeza)).toBe('saturn')
    expect(await sistemaDelDisco(fichero('p.bin', fixture('prueba-psx.bin')), fixture('prueba-psx.bin').subarray(0, 32))).toBe('psx')
    // En sectores de 2048 bytes (MODE1/2048), el IP va al principio del fichero
    const iso = new Uint8Array(2048 * 20)
    for (let s = 0; s < 20; s++) iso.set(bin.subarray(s * 2352 + 16, s * 2352 + 16 + 2048), s * 2048)
    expect(await sistemaDelDisco(fichero('s.iso', iso), iso.subarray(0, 32))).toBe('saturn')
    // CUE con su BIN: Saturn sin dudas, se añada desde donde se añada
    const r = await agruparDiscos([fichero('Prueba Saturn.cue', cue), fichero('prueba-saturn.bin', bin)])
    expect(r.discos.map((d) => [d.nombre, d.sistema, d.dudosos])).toEqual([['Prueba Saturn', 'saturn', []]])
    // Un CHD no se puede leer sin descomprimirlo: va a la consola desde la que se añade
    const chd = fixture('prueba-saturn.chd')
    expect((await agruparDiscos([fichero('Juego.chd', chd)], 'saturn')).discos[0].sistema).toBe('saturn')
    expect((await agruparDiscos([fichero('Juego.chd', chd)])).discos[0].sistema).toBe('psx')
    expect((await agruparDiscos([fichero('Juego.chd', chd)], 'psx')).discos[0].dudosos).toEqual([])
  })

  it('discos que faltan, por los números y por «de N» (v0.47.0)', async () => {
    expect(discosQueFaltan([1, 3], null)).toEqual([2])
    expect(discosQueFaltan([1], 3)).toEqual([2, 3])
    expect(discosQueFaltan([2], null)).toEqual([1])
    expect(discosQueFaltan([1, 2], 2)).toEqual([])
    const { discos } = await agruparDiscos([fichero('Juego (Disc 1 of 3).chd', fixture('prueba-psx.chd'))])
    expect(discos[0]).toMatchObject({ nombre: 'Juego', numeros: [1], total: 3, base: 'juego', lista: ['disco.chd'] })
  })

  it('el mismo disco elegido dos veces cuenta una (v0.47.0)', async () => {
    const chd = fixture('prueba-psx.chd')
    const { discos } = await agruparDiscos([fichero('Juego (Disc 1).chd', chd), fichero('Juego [CD1].chd', chd)])
    expect(discos[0].discos).toBe(1)
  })

  it('orden y números de los discos de un juego guardado antes de la v0.47.0', () => {
    const viejo: Disco = { carpeta: 'd1', principal: 'discos.m3u', ficheros: ['disco1.chd', 'disco2-pista1.bin', 'disco2.cue', 'discos.m3u'], discos: 2, actual: 1 }
    expect(listaDeDiscos(viejo)).toEqual(['disco1.chd', 'disco2.cue'])
    expect(numerosDeDisco(viejo, 'Juego (Disc 1).chd')).toEqual({ base: 'juego', numeros: [1, 2] })
    expect(listaDeDiscos({ carpeta: 'd2', principal: 'disco.cue', ficheros: ['pista1.bin', 'disco.cue'] })).toEqual(['disco.cue'])
    expect(numerosDeDisco({ carpeta: 'd2', principal: 'disco.cue', ficheros: ['pista1.bin', 'disco.cue'] }, 'Juego.cue')).toBeNull()
  })

  it('añadir otro día los discos que faltan: nombres sin chocar, lista en orden y el mismo disco puesto (v0.47.0)', async () => {
    // Guardado: el disco 2, solo (como lo guardaba la v0.46)
    const guardado: Disco = { carpeta: 'd1', principal: 'disco.cue', ficheros: ['pista1.bin', 'disco.cue'] }
    const bin = fixture('prueba-psx.bin')
    const cue = (n: number) => fichero(`Juego (Disc ${n}).cue`, `FILE "Juego (Disc ${n}).bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n`)
    const { discos } = await agruparDiscos([cue(1), fichero('Juego (Disc 1).bin', bin), cue(3), fichero('Juego (Disc 3).bin', bin), cue(2), fichero('Juego (Disc 2).bin', bin)])
    const plan = planJuntar(guardado, 'Juego (Disc 2).cue', discos[0])!
    expect(plan.yaEstaban).toEqual([2])
    expect(plan.anadidos).toEqual([1, 3])
    expect(plan.nombres).toEqual(['disco-n1-pista1.bin', 'disco-n3-pista1.bin'])
    expect(plan.textos.map((t) => t.nombre)).toEqual(['disco-n1.cue', 'disco-n3.cue', 'discos.m3u'])
    expect(plan.textos[2].contenido).toBe('disco-n1.cue\ndisco.cue\ndisco-n3.cue\n')
    expect(plan.disco).toMatchObject({ carpeta: 'd1', principal: 'discos.m3u', discos: 3, numeros: [1, 2, 3], lista: ['disco-n1.cue', 'disco.cue', 'disco-n3.cue'], base: 'juego' })
    // Estaba puesto el disco 2 (el único): sigue puesto, aunque ahora es el segundo de la lista
    expect(plan.disco.actual).toBe(1)
    expect(plan.disco.ficheros).toEqual(['pista1.bin', 'disco.cue', 'disco-n1-pista1.bin', 'disco-n3-pista1.bin', 'disco-n1.cue', 'disco-n3.cue', 'discos.m3u'])
    // Con todo ya dentro, no hay nada que hacer
    expect(planJuntar(plan.disco, 'Juego (Disc 2).cue', discos[0])).toBeNull()
  })
})

describe('LibCrypt: el .sbi junto a su disco (v0.51.5)', () => {
  const sbi = (n: string) => fichero(n, new Uint8Array([0x53, 0x42, 0x49, 0, 1, 2, 3]))
  const cue = (n: string, bin: string) => fichero(n, `FILE "${bin}" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n`)

  it('va con el disco del mismo nombre, con el nombre del fichero que abre el núcleo, y no cambia el SHA-1', async () => {
    const bin = fichero('Juego (Spain).bin', fixture('prueba-psx.bin'))
    const sin = await agruparDiscos([cue('Juego (Spain).cue', 'Juego (Spain).bin'), bin])
    const con = await agruparDiscos([cue('Juego (Spain).cue', 'Juego (Spain).bin'), bin, sbi('Juego (Spain).sbi')])
    expect(con.sbis).toEqual([])
    const g = con.discos[0]
    const escrito = g.textos.find((t) => t.nombre === 'disco.sbi')
    expect(escrito?.contenido).toBeInstanceOf(Uint8Array)
    expect(ficherosDeGrupo(g).nombres).toContain('disco.sbi')
    // Los datos del disco (lo que forma el identificador) son los mismos
    expect(g.datos).toEqual(sin.discos[0].datos)
  })

  it('con varios discos, cada uno el suyo; un .sbi sin disco queda aparte', async () => {
    const d1 = fichero('FF (Disc 1).chd', fixture('prueba-psx.chd'))
    const d2 = fichero('FF (Disc 2).chd', fixture('prueba-psx.chd'))
    const r = await agruparDiscos([d1, d2, sbi('FF (Disc 2).sbi'), sbi('Otro (Disc 1).sbi')])
    expect(r.discos).toHaveLength(1)
    expect(r.discos[0].textos.map((t) => t.nombre)).toContain('disco2.sbi')
    expect(r.discos[0].textos.map((t) => t.nombre)).not.toContain('disco1.sbi')
    expect(r.sbis.map((f) => f.name)).toEqual(['Otro (Disc 1).sbi'])
  })

  it('un .sbi elegido solo va al disco de su número del juego de ese nombre', () => {
    const varios: Disco = { carpeta: 'a', principal: 'discos.m3u', ficheros: ['disco1.cue', 'disco2.chd', 'discos.m3u'], discos: 2, actual: 0, lista: ['disco1.cue', 'disco2.chd'], numeros: [1, 2], base: 'final fantasy ix (spain)' }
    const uno: Disco = { carpeta: 'b', principal: 'disco.chd', ficheros: ['disco.chd'] }
    const juegos = [
      { id: 'x', nombreFichero: 'Final Fantasy IX (Spain) (Disc 1).cue', disco: varios },
      { id: 'y', nombreFichero: 'Vagrant Story (Europe).chd', disco: uno },
    ]
    expect(destinoSbi(juegos, 'Final Fantasy IX (Spain) (Disc 2).sbi')).toEqual({ juego: juegos[0], sbi: 'disco2.sbi' })
    expect(destinoSbi(juegos, 'final fantasy ix (spain) (disc 1).sbi')).toEqual({ juego: juegos[0], sbi: 'disco1.sbi' })
    expect(destinoSbi(juegos, 'Vagrant Story (Europe).sbi')).toEqual({ juego: juegos[1], sbi: 'disco.sbi' })
    expect(destinoSbi(juegos, 'Final Fantasy IX (Spain) (Disc 3).sbi')).toBeNull()
    expect(destinoSbi(juegos, 'Otro.sbi')).toBeNull()
    expect(tieneSbi({ ...varios, ficheros: [...varios.ficheros, 'disco2.sbi'] }, 'disco2.chd')).toBe(true)
    expect(tieneSbi(varios, 'disco1.cue')).toBe(false)
  })
})

describe('discos de PlayStation: revisión de la v0.51.8', () => {
  it('sin nombre de juego, sin número de disco', () => {
    expect(numeroDeDisco('CD1.cue')).toEqual({ base: 'CD1', numero: null })
    expect(numeroDeDisco('Disc 2.chd')).toEqual({ base: 'Disc 2', numero: null })
  })

  it('sin paréntesis, solo una cifra del 1 al 9: los recopilatorios no son discos de un juego', () => {
    expect(numeroDeDisco('Official U.S. PlayStation Magazine Demo Disc 01 (USA).chd').numero).toBeNull()
    expect(numeroDeDisco('Official U.S. PlayStation Magazine Demo Disc 54 (USA).chd').numero).toBeNull()
    expect(numeroDeDisco('Juego CD 2.chd')).toEqual({ base: 'Juego', numero: 2 })
    // Entre paréntesis, como siempre
    expect(numeroDeDisco('Juego (Disc 10).chd')).toEqual({ base: 'Juego', numero: 10 })
  })

  it('el « 2» de Archivos también detrás de «of N» y de otras etiquetas', () => {
    expect(numeroDeDisco('Juego (Disc 1 of 2) 2.chd')).toEqual({ base: 'Juego', numero: 1, de: 2 })
    expect(numeroDeDisco('Juego (Disc 1) (Rev 1) 2.chd')).toEqual({ base: 'Juego (Rev 1)', numero: 1 })
    expect(numeroDeDisco('Juego CD1 (Europe) 2.chd')).toEqual({ base: 'Juego (Europe)', numero: 1 })
    expect(numeroDeDisco('Tekken 2.chd')).toEqual({ base: 'Tekken 2', numero: null })
  })

  it('el nombre del juego, del fichero aunque se guardara otro', () => {
    const viejo: Disco = { carpeta: 'd', principal: 'disco.chd', ficheros: ['disco.chd'], numeros: [2], base: 'juego 2' }
    expect(numerosDeDisco(viejo, 'Juego (Disc 2) 2.chd')).toEqual({ base: 'juego', numeros: [2] })
  })

  it('los estados de antes de juntar los discos son del disco que ya tenía el juego', () => {
    const juntado: Disco = { carpeta: 'd', principal: 'discos.m3u', ficheros: ['disco.chd', 'disco-n2.chd', 'discos.m3u'], discos: 2, lista: ['disco.chd', 'disco-n2.chd'] }
    expect(discoDelEstado(juntado, undefined)).toBe('disco.chd')
    expect(discoDelEstado(juntado, 'disco-n2.chd')).toBe('disco-n2.chd')
    // Añadidos a la vez: no se sabe
    const juntos: Disco = { carpeta: 'd', principal: 'discos.m3u', ficheros: ['disco1.chd', 'disco2.chd', 'discos.m3u'], discos: 2, lista: ['disco1.chd', 'disco2.chd'] }
    expect(discoDelEstado(juntos, undefined)).toBeUndefined()
    expect(discoDelEstado({ carpeta: 'd', principal: 'disco.chd', ficheros: ['disco.chd'] }, undefined)).toBeUndefined()
  })
})

describe('pendientes de la revisión (v0.51.9)', () => {
  it('cuántos ficheros son de cada disco, para el SHA-1 de cada uno', async () => {
    const d1 = fichero('Juego (Disc 1).chd', fixture('prueba-psx.chd'))
    const d2 = fichero('Juego (Disc 2).bin', fixture('prueba-psx-2.bin'))
    const { discos } = await agruparDiscos([d1, d2])
    expect(discos).toHaveLength(1)
    expect(discos[0].porDisco).toEqual([1, 1])
  })

  it('el .sbi de un PBP: con un disco, «disco.sbi»; con varios dentro, «disco_N.sbi»', () => {
    expect(nombreSbiPbp('disco.pbp', 1, 0)).toBe('disco.sbi')
    expect(nombreSbiPbp('disco.pbp', 3, 1)).toBe('disco_2.sbi')
    const pbp = { nombreFichero: 'Juego (Spain).pbp', disco: { carpeta: 'p', principal: 'disco.pbp', ficheros: ['disco.pbp'] } }
    expect(destinoSbi([pbp], 'Juego (Spain).sbi')?.sbi).toBe('disco.sbi')
    expect(destinoSbi([pbp], 'Juego (Spain) (Disc 3).sbi')?.sbi).toBe('disco_3.sbi')
    expect(destinoSbi([pbp], 'Otro (Spain).sbi')).toBeNull()
  })
})

describe('PlayStation 2 (v0.59.0)', () => {
  it('una ISO con «BOOT2» en su SYSTEM.CNF arranca como de PlayStation 2; un CD de PlayStation, no', async () => {
    expect(await arrancaComoPs2(fichero('juego.iso', fixture('prueba-ps2.iso')))).toBe(true)
    // El mismo disco con «BOOT =» (como los de PlayStation) no lo es
    const ps1 = fixture('prueba-ps2.iso').slice()
    const texto = new TextDecoder('latin1').decode(ps1)
    const i = texto.indexOf('BOOT2 =')
    ps1.set(new TextEncoder().encode('BOOTX ='), i)
    expect(await arrancaComoPs2(fichero('juego.iso', ps1))).toBe(false)
    expect(await arrancaComoPs2(fichero('juego.iso', new Uint8Array(40_000)))).toBe(false)
  })

  it('un CHD de DVD es de PlayStation 2; los de CD, no se sabe', async () => {
    expect(await sistemaDelChd(fichero('juego.chd', fixture('prueba-ps2.chd')))).toBe('ps2')
    expect(await sistemaDelChd(fichero('juego.chd', fixture('prueba-psx.chd')))).toBeUndefined()
    expect(await sistemaDelChd(fichero('juego.iso', fixture('prueba-ps2.iso')))).toBeUndefined()
  })

  it('agrupa una ISO y un CHD de DVD como discos de PlayStation 2, cada uno solo, aunque lleven número', async () => {
    const r = await agruparDiscos([fichero('Juego (Disc 1).iso', fixture('prueba-ps2.iso')), fichero('Juego (Disc 2).chd', fixture('prueba-ps2.chd'))], 'psx')
    expect(r.resto).toEqual([])
    expect(r.discos.map((g) => [g.sistema, g.principal, g.discos])).toEqual([
      ['ps2', 'disco.iso', 1],
      ['ps2', 'disco.chd', 1],
    ])
    expect(r.discos.flatMap((g) => g.dudosos)).toEqual([])
  })

  it('una ISO que no arranca como de PlayStation 2 se pregunta antes de añadirla', async () => {
    const r = await agruparDiscos([fichero('otra.iso', new Uint8Array(40_000))])
    expect(r.discos[0].sistema).toBe('ps2')
    expect(r.discos[0].dudosos).toEqual(['otra.iso'])
  })

  it('un CHD de CD va a la consola de la biblioteca: PlayStation 2 desde la suya', async () => {
    const r = await agruparDiscos([fichero('juego.chd', fixture('prueba-psx.chd'))], 'ps2')
    expect(r.discos[0].sistema).toBe('ps2')
  })

  it('los CHD de CD con número no se juntan en PlayStation 2 (Play! no cambia de disco), sí en PlayStation', async () => {
    const chds = () => [fichero('Juego (Disc 1).chd', fixture('prueba-psx.chd')), fichero('Juego (Disc 2).chd', fixture('prueba-psx.chd'))]
    const ps2 = await agruparDiscos(chds(), 'ps2')
    expect(ps2.discos.map((g) => [g.sistema, g.principal, g.discos, g.base])).toEqual([
      ['ps2', 'disco.chd', 1, null],
      ['ps2', 'disco.chd', 1, null],
    ])
    const psx = await agruparDiscos(chds(), 'psx')
    expect(psx.discos.map((g) => [g.sistema, g.principal, g.discos])).toEqual([['psx', 'discos.m3u', 2]])
  })
})

describe('Mega CD (v0.75.0)', () => {
  const bin = () => fixture('prueba-mcd.bin')
  const isoDe = (b: Uint8Array) => {
    const n = b.length / 2352
    const iso = new Uint8Array(2048 * n)
    for (let s = 0; s < n; s++) iso.set(b.subarray(s * 2352 + 16, s * 2352 + 16 + 2048), s * 2048)
    return iso
  }

  it('reconoce el disco por «SEGADISCSYSTEM» en el primer sector, en bruto o en sectores de 2048', async () => {
    expect(await sistemaDelDisco(fichero('m.bin', bin()), bin().subarray(0, 48))).toBe('mcd')
    const iso = isoDe(bin())
    expect(await sistemaDelDisco(fichero('m.iso', iso), iso.subarray(0, 48))).toBe('mcd')
    // La Saturn sigue siendo Saturn
    expect(await sistemaDelDisco(fichero('s.bin', fixture('prueba-saturn.bin')), fixture('prueba-saturn.bin').subarray(0, 48))).toBe('saturn')
  })

  it('la región sale de la cabecera, como la lee el núcleo', async () => {
    expect(await regionDelDiscoMcd(fichero('m.bin', bin()), bin().subarray(0, 48))).toBe('U')
    const eur = fixture('prueba-mcd-eur.bin')
    expect(await regionDelDiscoMcd(fichero('e.bin', eur), eur.subarray(0, 48))).toBe('E')
    const iso = isoDe(eur)
    expect(await regionDelDiscoMcd(fichero('e.iso', iso), iso.subarray(0, 48))).toBe('E')
  })

  it('y, en un CHD, del nombre del fichero', () => {
    expect(regionPorNombre('Flashback - The Quest for Identity (USA).chd')).toBe('U')
    expect(regionPorNombre('Sonic CD (Europe).chd')).toBe('E')
    expect(regionPorNombre('Lunar - The Silver Star (Japan).chd')).toBe('J')
    expect(regionPorNombre('Juego (U) [!].chd')).toBe('U')
    expect(regionPorNombre('Juego.chd')).toBeUndefined()
    expect(regionPorNombre('Juego (Disc 1).chd')).toBeUndefined()
  })

  it('agrupa el CUE con la pista de datos y la de música, sin dudas, se añada desde donde se añada', async () => {
    const r = await agruparDiscos([fichero('Prueba MCD.cue', fixture('prueba-mcd.cue')), fichero('prueba-mcd.bin', bin()), fichero('prueba-mcd-musica.bin', fixture('prueba-mcd-musica.bin'))])
    expect(r.resto).toEqual([])
    expect(r.discos.map((d) => [d.nombre, d.sistema, d.region, d.dudosos, d.discos])).toEqual([['Prueba MCD', 'mcd', 'U', [], 1]])
    const eur = await agruparDiscos([fichero('Prueba MCD (Europe).cue', fixture('prueba-mcd-eur.cue')), fichero('prueba-mcd-eur.bin', fixture('prueba-mcd-eur.bin')), fichero('prueba-mcd-musica.bin', fixture('prueba-mcd-musica.bin'))], 'mcd')
    expect(eur.discos.map((d) => [d.sistema, d.region])).toEqual([['mcd', 'E']])
  })

  it('un CHD va al Mega CD desde su biblioteca, con la región del nombre', async () => {
    const chd = fixture('prueba-mcd.chd')
    const r = await agruparDiscos([fichero('Flashback (USA).chd', chd)], 'mcd')
    expect(r.discos.map((d) => [d.sistema, d.region, d.principal, d.dudosos])).toEqual([['mcd', 'U', 'disco.chd', []]])
    expect((await agruparDiscos([fichero('Juego.chd', chd)], 'mcd')).discos[0].region).toBeUndefined()
    // Varios discos de un juego, juntos con su lista, como en PlayStation
    const dos = await agruparDiscos([fichero('Juego (USA) (Disc 1).chd', chd), fichero('Juego (USA) (Disc 2).chd', chd)], 'mcd')
    expect(dos.discos.map((d) => [d.sistema, d.principal, d.discos, d.region])).toEqual([['mcd', 'discos.m3u', 2, 'U']])
  })

  it('una ISO de Mega CD se abre con una hoja de sectores de 2048 y no va a PlayStation 2', async () => {
    const r = await agruparDiscos([fichero('Juego (USA).iso', isoDe(bin()))])
    expect(r.discos.map((d) => [d.sistema, d.region, d.principal, d.dudosos])).toEqual([['mcd', 'U', 'disco.cue', []]])
    expect(cueParaIso('juego.iso')).toMatch(/FILE "juego.iso" BINARY\r\n {2}TRACK 01 MODE1\/2048/)
  })
})

describe('Dreamcast (v0.87.0)', () => {
  const pista = (n: string) => fichero(n, fixture(n))
  const gdi = () => fichero('prueba-dc.gdi', fixture('prueba-dc.gdi'))

  it('el GDI nombra sus pistas, con comillas si llevan espacios, y se reescribe con los nombres de la copia', () => {
    const texto = '3\r\n1 0 4 2352 "Juego (Track 1).bin" 0\r\n2 756 0 2352 track02.raw 0\r\n3 45000 4 2352 "Juego (Track 3).bin" 0\r\n'
    expect(ficherosDelGdi(texto)).toEqual(['Juego (Track 1).bin', 'track02.raw', 'Juego (Track 3).bin'])
    const nuevo = reescribirGdi(texto, new Map([['juego (track 1).bin', 'pista1.bin'], ['track02.raw', 'pista2.raw'], ['juego (track 3).bin', 'pista3.bin']]))
    expect(nuevo.split('\r\n')).toEqual(['3', '1 0 4 2352 pista1.bin 0', '2 756 0 2352 pista2.raw 0', '3 45000 4 2352 pista3.bin 0', ''])
  })

  it('un GDI con todas sus pistas es un juego; si falta alguna, va a incompletos y sus pistas no son otros juegos', async () => {
    const bien = await agruparDiscos([gdi(), pista('prueba-dc-01.bin'), pista('prueba-dc-02.raw'), pista('prueba-dc-03.bin')])
    expect(bien.discos).toHaveLength(1)
    expect(bien.discos[0].sistema).toBe('dc')
    expect(bien.resto).toHaveLength(0)
    const { nombres, principal } = ficherosDeGrupo(bien.discos[0])
    expect(principal).toMatch(/\.gdi$/)
    expect(nombres).toHaveLength(4)
    // La hoja que se escribe en el iPhone apunta a las pistas con el nombre con el que se copian
    const pistas = ficherosDelGdi(bien.discos[0].textos.find((t) => t.nombre === principal)!.contenido as string)
    expect(pistas).toHaveLength(3)
    for (const n of pistas) expect(nombres).toContain(n)
    const mal = await agruparDiscos([gdi(), pista('prueba-dc-01.bin')])
    expect(mal.discos).toHaveLength(0)
    expect(mal.incompletos).toEqual(['prueba-dc.gdi'])
  })

  it('un GDI cortado va a incompletos con todas sus pistas, y los nombres con espacios sin comillas se encuentran (v0.94.1)', async () => {
    const pistas = () => [pista('prueba-dc-01.bin'), pista('prueba-dc-02.raw'), pista('prueba-dc-03.bin')]
    const lineas = new TextDecoder().decode(fixture('prueba-dc.gdi')).trim().split(/\r?\n/)
    const corto = await agruparDiscos([fichero('prueba-dc.gdi', lineas.slice(0, -1).join('\n') + '\n'), ...pistas().slice(0, 2)])
    expect(corto.discos).toHaveLength(0)
    expect(corto.incompletos).toEqual(['prueba-dc.gdi'])
    expect(ficherosDelGdi('2\n1 0 4 2352 Juego (Track 1).bin 0\n2 756 0 2352 Juego (Track 2).raw 0\n')).toEqual(['Juego (Track 1).bin', 'Juego (Track 2).raw'])
  })

  it('un disco dentro de un .zip se ve en su índice, sin leerlo; un juego de cartucho, no (v0.94.1)', async () => {
    const mirar = (nombres: Record<string, number>) => {
      const b = new Blob([zipSync(Object.fromEntries(Object.entries(nombres).map(([n, tam]) => [n, new Uint8Array(tam)]))) as BlobPart])
      return discoEnZip(leerBlob(b), b.size)
    }
    expect(await mirar({ 'Juego/Juego.cue': 10, 'Juego/Juego.bin': 5000 })).toBe(true)
    expect(await mirar({ 'juego.iso': 5000, 'leeme.txt': 1 })).toBe(true)
    expect(await mirar({ 'Juego.3ds': 5000 })).toBe(true)
    expect(await mirar({ 'Sonic.bin': 5000, 'leeme.txt': 1 })).toBe(false)
    expect(await mirar({ 'juego.gba': 5000 })).toBe(false)
    expect(await discoEnZip(leerBlob(new Blob(['no es un zip'])), 12)).toBe(false)
  })

  it('el CHD de GD-ROM se reconoce por sus metadatos, también desde otra biblioteca', async () => {
    expect(await sistemaDelChd(pista('prueba-dc.chd'))).toBe('dc')
    const g = await agruparDiscos([pista('prueba-dc.chd')], 'psx')
    expect(g.discos[0].sistema).toBe('dc')
  })

  it('CUE con la zona de alta densidad o con la cabecera en una pista de después, y CDI por su final', async () => {
    const cue = 'REM SINGLE-DENSITY AREA\r\nFILE "a.bin" BINARY\r\n  TRACK 01 MODE1/2352\r\n    INDEX 01 00:00:00\r\nREM HIGH-DENSITY AREA\r\nFILE "b.bin" BINARY\r\n  TRACK 03 MODE1/2352\r\n    INDEX 01 00:00:00\r\n'
    const datos = [fichero('a.bin', fixture('prueba-dc-01.bin')), fichero('b.bin', fixture('prueba-dc-03.bin'))]
    expect((await agruparDiscos([fichero('juego.cue', cue), ...datos])).discos[0].sistema).toBe('dc')
    const sin = cue.replace(/REM .*\r\n/g, '')
    expect((await agruparDiscos([fichero('juego.cue', sin), ...datos])).discos[0].sistema).toBe('dc')
    const cdi = new Uint8Array(64)
    new DataView(cdi.buffer).setUint32(56, 0x80000006, true)
    expect(await esCdi(fichero('juego.cdi', cdi))).toBe(true)
    expect(await esCdi(fichero('juego.cdi', new Uint8Array(64)))).toBe(false)
    const g = await agruparDiscos([fichero('juego.cdi', cdi)])
    expect(g.discos[0].sistema).toBe('dc')
    expect((await ficherosDeGrupo(g.discos[0])).principal).toMatch(/\.cdi$/)
  })
})
