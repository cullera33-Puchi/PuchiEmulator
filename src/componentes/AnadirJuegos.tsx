/**
 * Añadir juegos desde Archivos, desde el inicio o desde la biblioteca de una consola. Cada juego va
 * a su consola, aunque se añada desde otra.
 */
import { ANADIR_EN_ORDENADOR, EN_ORDENADOR } from '../lib/ordenador'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { leerAjustes } from '../lib/ajustes'
import { esSinEspacio, listarJuegos, modificarJuego, pedirPersistencia, type Juego } from '../lib/almacen'
import { abrirZips, anadirDisco, anadirFichero, anadirJuegoVita, type ComoAnadir, type ResultadoAnadir } from '../lib/biblioteca'
import { agruparDiscos, anadirSbi, destinoSbi, discoEnZip, seLeeEntero, type GrupoDisco } from '../lib/discos'
import { ErrorJuegoVita, esJuegoVita } from '../lib/juegoVita'
import { buscarCaratulasPendientes } from '../lib/caratulasAuto'
import { plural } from '../lib/formato'
import { ErrorComprimido } from '../lib/comprimidos'
import { admiteParches, mirarPack, PACKS_DE, packsElegidos, ponerPack } from '../lib/packsTexturas'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, consolaDe, type Consola } from '../lib/sistemas'
import { deOtraVersion, juegosParaElPack } from '../lib/texturasPsp'
import { leerBlob } from '../lib/zipFichero'
import { useInterfaz } from './Interfaz'
import { useQuitarPendientes } from './QuitarPendientes'
import { datosDelPack, motivoDelFallo, prepararParaElPack } from './TexturasHd'

/** «2», «2 y 3», «2, 3 y 4» */
function enumerar(n: number[]): string {
  return n.length < 2 ? String(n[0] ?? '') : `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`
}

/** «disco 3», «discos 2 y 3» */
const discosTexto = (n: number[]) => `${n.length === 1 ? 'el disco' : 'los discos'} ${enumerar(n)}`

/** Los tres primeros y cuántos más hay: un aviso con todos no cabe en la pantalla */
const primeros = (lista: string[]) => (lista.length > 3 ? [...lista.slice(0, 3), `y ${lista.length - 3} más`] : lista)

export function useAnadirJuegos(alTerminar: () => void | Promise<void>, desde?: Consola) {
  const { avisar, confirmar, elegir, hayAvisoConBoton } = useInterfaz()
  const quitarPendientes = useQuitarPendientes()
  const selector = useRef<HTMLInputElement>(null)
  const [anadiendo, setAnadiendo] = useState<string | null>(null)
  /** A la biblioteca sin copiar los juegos, que se quedan en iCloud (v0.125.0) */
  const como = useRef<ComoAnadir>({})

  const alElegir = async (ficheros: FileList | null) => {
    if (!ficheros?.length) return
    try {
      await anadir(ficheros)
    } catch (e) {
      // Cualquier fallo inesperado (v0.94.1): el velo de «Añadiendo…» no se puede quedar en la pantalla
      registrar('error', 'No se pudieron añadir los juegos', (e as Error | null)?.message ?? String(e))
      avisar(esSinEspacio(e) ? 'No queda espacio en el iPhone' : 'No se han podido añadir los juegos')
    } finally {
      setAnadiendo(null)
      if (selector.current) selector.current.value = ''
    }
  }

  const anadir = async (ficheros: FileList) => {
    const inicio = Date.now()
    const cuantos = ficheros.length
    const { sinDescargar, estos } = como.current
    const copiando = sinDescargar ? 'Leyendo' : 'Copiando'
    let nuevos = 0
    let repetidos = 0
    const fallidos: string[] = []
    const consolas = new Set<Consola>()
    let sinEspacio = false
    // PlayStation (v0.47.0): discos añadidos a un juego que ya estaba y discos que faltan
    const juntados: string[] = []
    const faltan: string[] = []
    // Neo Geo (v0.53.0): BIOS guardada, ZIP con un nombre que el núcleo no conoce y versiones de un juego
    // que necesitan también el ZIP del original
    let biosNeoGeo = false
    const motivos: string[] = []
    const necesitan: string[] = []
    /** Los que vuelven de iCloud */
    const vuelven: Juego[] = []
    /** Para quitarlos de los pendientes de fuera (v0.201.0): también uno que ya estaba y se vuelve a elegir */
    const enLaApp: Juego[] = []
    const contar = (r: ResultadoAnadir, nombre: string) => {
      if ('juego' in r) enLaApp.push(r.juego)
      if (r.tipo === 'bios') biosNeoGeo = true
      else if (r.tipo === 'no-reconocido' && r.motivo) motivos.push(`«${nombre}» no se ha añadido: ${r.motivo}`)
      else if (r.tipo === 'nuevo') {
        nuevos++
        consolas.add(consolaDe(r.juego.sistema))
        if (r.necesita) necesitan.push(`«${r.juego.nombre}» necesita también el juego original (${r.necesita}.zip): añádelo a Neo Geo`)
        if (r.faltan?.length) faltan.push(`a «${r.juego.nombre}» le ${r.faltan.length === 1 ? 'falta' : 'faltan'} ${discosTexto(r.faltan)}`)
      } else if (r.tipo === 'juntado') {
        juntados.push(`${r.anadidos.length === 1 ? 'Disco' : 'Discos'} ${enumerar(r.anadidos)} ${r.anadidos.length === 1 ? 'añadido' : 'añadidos'} a «${r.juego.nombre}»`)
        if (r.faltan.length) faltan.push(`le ${r.faltan.length === 1 ? 'falta' : 'faltan'} ${discosTexto(r.faltan)}`)
      } else if (r.tipo === 'sustituido') juntados.push(`copia de «${r.juego.nombre}» cambiada${r.sinTraduccion ? ': vuelve a añadir su traducción, que era para la de antes' : ''}`)
      else if (r.tipo === 'repetido') repetidos++
      else if (r.tipo === 'descargado') {
        vuelven.push(r.juego)
        if (r.faltan?.length) faltan.push(`le ${r.faltan.length === 1 ? 'falta' : 'faltan'} ${discosTexto(r.faltan)}`)
      }
      // En el .zip de una consola vienen todos sus juegos: los que no se han pedido se quedan en iCloud (v0.137.0)
      else if (r.tipo !== 'otro' || !estos) fallidos.push(nombre)
    }
    /** Una pregunta en mitad de la copia, sin el velo encima */
    const preguntar = async (o: { titulo: string; mensaje: string; aceptar: string }) => {
      setAnadiendo(null)
      const si = await confirmar(o)
      setAnadiendo('Añadiendo…')
      return si
    }
    setAnadiendo('Añadiendo…')
    // Packs de texturas en HD de PSP (v0.90.0) y de PlayStation (v0.104.0): no son juegos, van con el suyo. Se miran los .zip y, desde la
    // v0.100.0, los .rar y .7z, que solo pueden ser eso
    let elegidos = Array.from(ficheros)
    const deTexturas: string[] = []
    // El más grande primero: si con él vienen sus actualizaciones, van encima (v0.133.0)
    for (const p of packsElegidos(elegidos).packs.sort((a, b) => b.tam - a.tam)) {
      const suyos = 'zip' in p ? [p.zip] : p.comprimido.partes
      let pack: Awaited<ReturnType<typeof mirarPack>> = null
      if ('comprimido' in p) {
        elegidos = elegidos.filter((x) => !suyos.includes(x))
        setAnadiendo('Mirando el fichero…')
        try {
          pack = await mirarPack(p)
          if (!pack) motivos.push(`«${p.nombre}» no lleva un pack de texturas que la app conozca: si es un juego, descomprímelo antes de añadirlo`)
        } catch (e) {
          registrar('aviso', 'Comprimido que no se ha podido abrir', (e as Error)?.message)
          const motivo = e instanceof ErrorComprimido ? e.message : 'No se ha podido abrir'
          motivos.push(`«${p.nombre}» no se ha añadido: ${motivo.charAt(0).toLowerCase()}${motivo.slice(1)}`)
        }
      } else pack = await mirarPack(p).catch(() => null)
      if (!pack) continue
      elegidos = elegidos.filter((x) => !suyos.includes(x))
      const de = PACKS_DE[pack.consola].consola
      // Los de PlayStation 2 y GameCube sirven para todas las versiones del juego
      const conParches = admiteParches(pack.consola)
      const posibles = juegosParaElPack(await listarJuegos(), pack)
      let j = posibles.length === 1 ? posibles[0] : undefined
      setAnadiendo(null)
      if (posibles.length > 1) {
        // Con varios juegos posibles se pregunta (v0.100.0); antes había que ir al juego
        const cual = await elegir({ titulo: `¿En qué juego pongo «${p.nombre}»?`, mensaje: `Es un pack de texturas en HD de ${de}.`, opciones: posibles.map((x) => x.nombre) })
        if (cual === null || cual === undefined) continue
        j = posibles[cual]
      }
      // Elegido en la lista, solo se pregunta si hay algo que avisar (v0.105.0): antes, el pack que tenía se borraba sin decirlo
      let encima = false
      if (j?.texturas && conParches) {
        const cual = await elegir({
          titulo: `«${j.nombre}» ya tiene un pack`,
          mensaje: `«${p.nombre}» lleva texturas en HD de ${de}. Si es una actualización, añádela encima: cambia solo las que lleva.`,
          opciones: ['Añadir encima', 'Sustituir el que tiene'],
        })
        if (cual === null) continue
        encima = cual === 0
      }
      const ok =
        (j?.texturas && conParches) ||
        (j &&
        ((posibles.length > 1 && !j.texturas && (conParches || !deOtraVersion(pack, j.serie))) ||
          (await confirmar({
            titulo: `¿Poner estas texturas en «${j.nombre}»?`,
            mensaje: `«${p.nombre}» es un pack de texturas en HD de ${de}.${!conParches && deOtraVersion(pack, j.serie) ? ` Es de otra versión del juego (${pack.codigos[0]}): puede que algunas no cambien.` : ''}${j.texturas ? ' Sustituye al pack que tiene.' : ''}`,
            aceptar: 'Poner las texturas',
          }))))
      setAnadiendo('Añadiendo…')
      if (!j) deTexturas.push(`«${p.nombre}» es un pack de texturas de ${de}: añade antes su juego`)
      if (!ok || !j) continue
      const haciendo = 'zip' in p ? 'Copiando el pack' : 'Descomprimiendo el pack'
      try {
        const nuevo = await ponerPack(j, p, (x) => setAnadiendo(`${haciendo}, ${Math.floor(x * 100)} %`), encima)
        registrar('info', 'Pack de texturas añadido', { ...datosDelPack(nuevo, p), desde: 'biblioteca' })
        const altaResolucion = await prepararParaElPack(nuevo)
        deTexturas.push(`texturas puestas en «${j.nombre}»${altaResolucion ? ', que pasa a dibujarse en alta resolución' : ''}`)
      } catch (e) {
        registrar('error', 'No se pudo añadir el pack de texturas', (e as Error)?.message ?? String(e))
        const motivo = motivoDelFallo(e)
        deTexturas.push(`${motivo.charAt(0).toLowerCase()}${motivo.slice(1)}`)
      }
    }
    // Los .zip que guarda la app y los que llevan un disco sin comprimir (v0.136.0): por lo que llevan dentro
    const lotes = await abrirZips(elegidos).catch(() => [elegidos])
    elegidos = lotes.flat()
    // Juegos de PS Vita (v0.94.0): el .zip o .vpk con el programa y los datos del juego, que se copia sin comprimir; o el
    // .vita que guarda la app
    for (const f of elegidos.filter((x) => /\.(zip|vpk|vita)$/i.test(x.name))) {
      if (!(await esJuegoVita(f).catch(() => false))) continue
      elegidos = elegidos.filter((x) => x !== f)
      await pedirPersistencia().catch(() => false)
      setAnadiendo(`${copiando} el juego…`)
      try {
        const r = await anadirJuegoVita(
          [f],
          f.name,
          (x) => setAnadiendo(`${copiando} el juego, ${Math.floor(x * 100)} %`),
          (j) => preguntar({ titulo: `«${j.nombre}» ya está en la biblioteca`, mensaje: `¿Cambiar su copia por «${f.name}»? Tu partida se conserva.`, aceptar: 'Cambiar la copia' }),
          { sinDescargar, estos },
        )
        contar(r, f.name)
      } catch (e) {
        const mensaje = (e as Error)?.message ?? String(e)
        registrar('error', 'No se pudo añadir un juego de PS Vita', mensaje)
        // El motivo, si se sabe (v0.94.1): antes solo decía que no era un juego
        if (esSinEspacio(e)) sinEspacio = true
        else if (e instanceof ErrorJuegoVita || /incompleto/i.test(mensaje)) motivos.push(`«${f.name}» no se ha añadido: ${mensaje.charAt(0).toLowerCase()}${mensaje.slice(1).replace(/\.$/, '')}`)
        else fallidos.push(f.name)
      }
    }
    let discos: GrupoDisco[] = []
    const resto: File[] = []
    const sbis: File[] = []
    try {
      // Discos de PlayStation (v0.37.0), Saturn (v0.54.0) y Mega CD (v0.75.0): el CUE con sus BIN, el CHD o
      // un BIN suelto; y de GameCube, por su cabecera. Se copian al iPhone por trozos, sin leerlos enteros
      // a la memoria. Un CHD va a la consola desde la que se añade (Saturn o Mega CD) o a PlayStation:
      // comprimido, no se sabe de cuál es
      for (const lote of lotes) {
        const grupos = await agruparDiscos(lote.filter((f) => elegidos.includes(f)), desde)
        discos.push(...grupos.discos)
        resto.push(...grupos.resto)
        sbis.push(...grupos.sbis)
        for (const n of grupos.incompletos) fallidos.push(/\.gdi$/i.test(n) ? `${n} (faltan pistas: elige el .gdi y todos sus ficheros juntos)` : `${n} (falta su .bin: elígelos juntos)`)
        for (const n of grupos.sinHoja) fallidos.push(`${n} (falta su .cue: elígelos juntos)`)
        // Discos que se reconocen pero no se abren (de Wii, con las extensiones de los de GameCube)
        for (const r of grupos.rechazados) motivos.push(`«${r.nombre}» no se ha añadido: ${r.motivo}`)
      }
    } catch (e) {
      // Un fichero que no se deja leer (v0.43.2): antes el velo de «Añadiendo…» se quedaba para siempre
      registrar('error', 'No se pudieron leer los ficheros elegidos', (e as Error)?.message)
      setAnadiendo(null)
      if (selector.current) selector.current.value = ''
      avisar('No se han podido leer los ficheros elegidos')
      return
    }
    // Un disco que no parece de su consola se pregunta antes de copiarlo (v0.47.0): pueden ser cientos
    // de megas para un juego que no va a arrancar
    const dudosos = discos.filter((g) => g.dudosos.length)
    if (dudosos.length) {
      setAnadiendo(null)
      for (const g of dudosos) {
        const ok = await confirmar({
          titulo: `¿Añadir «${g.nombre}»?`,
          mensaje: `No parece un disco de ${CONSOLAS_APP[g.sistema].nombre}: puede ser de otra consola, y entonces no arrancará.`,
          aceptar: 'Añadir igualmente',
        })
        registrar('aviso', 'Disco que no parece de su consola', { consola: g.sistema, anadido: ok })
        if (!ok) discos = discos.filter((x) => x !== g)
      }
      setAnadiendo('Añadiendo…')
    }
    // Un CHD de DVD puede ser de PlayStation 2 o de PSP (v0.94.1): comprimido, no lo dice
    for (const g of discos.filter((x) => x.ps2OPsp)) {
      setAnadiendo(null)
      const cual = await elegir({ titulo: `¿De qué consola es «${g.nombre}»?`, mensaje: 'Un disco en .chd va comprimido y no lo dice.', opciones: ['PlayStation 2', 'PSP'] })
      setAnadiendo('Añadiendo…')
      const nuevo = cual === 1 ? (await agruparDiscos(g.datos, 'psp')).discos : cual === 0 ? [g] : []
      discos.splice(discos.indexOf(g), 1, ...nuevo)
    }
    if (discos.length) await pedirPersistencia().catch(() => false)
    const total = discos.length + resto.length
    for (const [i, g] of discos.entries()) {
      const cual = total > 1 ? `${i + 1} de ${total}: ` : ''
      setAnadiendo(`${cual}${copiando.toLowerCase()} el disco…`)
      try {
        const r = await anadirDisco(
          g,
          (f) => setAnadiendo(`${cual}${copiando.toLowerCase()} el disco, ${Math.floor(f * 100)} %`),
          // Solo desde la biblioteca de su consola: desde otra parte no se sabe si la buena es la de antes
          async (j) =>
            desde === g.sistema &&
            (await preguntar({
              titulo: `«${j.nombre}» ya está en ${CONSOLAS_APP[consolaDe(j.sistema)].nombre}`,
              mensaje: `¿Pasarlo a ${CONSOLAS_APP[g.sistema].nombre}? Hazlo solo si el juego es de esta consola: allí no arrancaría.`,
              aceptar: `Pasar a ${CONSOLAS_APP[g.sistema].nombre}`,
            })),
          { sinDescargar, estos },
        )
        contar(r, g.nombreFichero)
      } catch (e) {
        registrar('error', 'No se pudo añadir un disco', (e as Error | null)?.message)
        if (esSinEspacio(e)) sinEspacio = true
        fallidos.push(g.nombreFichero)
      }
    }
    // Ficheros .sbi (v0.51.5): van al disco del mismo nombre de un juego que ya está. Todos los elegidos,
    // también los que venían con un disco que ya estaba en la biblioteca (v0.51.8): esos se descartaban
    // sin avisar, y elegir los discos de un juego con sus .sbi es lo natural. Los de un disco recién
    // añadido ya van con él
    const todosSbi = [...new Set([...Array.from(ficheros).filter((f) => /\.sbi$/i.test(f.name)), ...sbis])]
    if (todosSbi.length) {
      const juegos = (await listarJuegos()).filter((j) => j.sistema === 'psx')
      const porJuego = new Map<string, number>()
      const noEncontrados: string[] = []
      for (const f of todosSbi) {
        const destino = destinoSbi(juegos, f.name)
        if (!destino?.juego.disco) {
          // Los que venían con un disco que no se ha podido añadir ya salen con él
          if (sbis.includes(f)) noEncontrados.push(f.name)
          continue
        }
        if (!sbis.includes(f) && destino.juego.disco.ficheros.includes(destino.sbi) && destino.juego.anadido >= inicio) continue
        try {
          // Primero el fichero y después la ficha, leída y escrita de una vez
          await anadirSbi(destino.juego.disco, destino.sbi, f)
          const nueva = await modificarJuego(destino.juego.id, (j) =>
            j.disco && !j.disco.ficheros.includes(destino.sbi) ? { ...j, disco: { ...j.disco, ficheros: [...j.disco.ficheros, destino.sbi] } } : j,
          )
          if (!nueva) continue
          // Con varios .sbi del mismo juego, el siguiente parte de este
          juegos.splice(juegos.indexOf(destino.juego), 1, nueva)
          porJuego.set(destino.juego.nombre, (porJuego.get(destino.juego.nombre) ?? 0) + 1)
          registrar('info', 'Fichero .sbi añadido', { discos: nueva.disco?.discos ?? 1 })
        } catch (e) {
          registrar('error', 'No se pudo añadir un .sbi', (e as Error)?.message)
          noEncontrados.push(f.name)
        }
      }
      for (const [nombre, n] of porJuego) juntados.push(`${n === 1 ? 'protección del disco añadida' : `protección de ${n} discos añadida`} a «${nombre}»`)
      // Dicho aparte: con el texto de un juego que no se abre, el motivo se perdía (v0.51.8)
      if (noEncontrados.length)
        juntados.push(
          noEncontrados.length === 1
            ? `«${noEncontrados[0]}» no se ha podido añadir: no hay ningún disco de PlayStation con ese nombre (llámalo como el disco)`
            : `${noEncontrados.length} ficheros .sbi no se han podido añadir: no hay ningún disco de PlayStation con su nombre (llámalos como el disco)`,
        )
    }
    for (const [i, f] of resto.entries()) {
      setAnadiendo(total > 1 ? `Añadiendo ${discos.length + i + 1} de ${total}…` : 'Añadiendo…')
      try {
        if (!seLeeEntero(f.name, f.size)) {
          fallidos.push(f.name)
          continue
        }
        // Un disco dentro de un .zip no se abre, y leerlo entero para verlo podía cerrar la app (v0.94.1)
        if (/\.zip$/i.test(f.name) && (await discoEnZip(leerBlob(f), f.size))) {
          motivos.push(`«${f.name}» lleva un disco dentro: descomprímelo antes en Archivos (tócalo una vez) y añade lo que salga`)
          continue
        }
        contar(await anadirFichero(f.name, await f.arrayBuffer(), { sinDescargar, estos }), f.name)
      } catch (e) {
        registrar('error', 'No se pudo añadir un juego', (e as Error | null)?.message)
        if (esSinEspacio(e)) sinEspacio = true
        fallidos.push(f.name)
      }
    }
    setAnadiendo(null)
    if (selector.current) selector.current.value = ''
    registrar('info', 'Juegos añadidos', { ...(sinDescargar ? { sinDescargar } : {}), nuevos, repetidos, fallidos: fallidos.length, discos: discos.length, juntados: juntados.length })
    await alTerminar()
    const quitados = await quitarPendientes(enLaApp)
    const partes: string[] = []
    if (nuevos) {
      // Se dice a qué consola han ido si no es la que se está viendo
      const otra = consolas.size === 1 ? [...consolas][0] : null
      const destino = otra && otra !== desde ? ` a ${CONSOLAS_APP[otra].nombre}` : consolas.size > 1 ? ' a sus consolas' : ''
      partes.push((nuevos === 1 ? 'Juego añadido' : plural(nuevos, 'juego añadido', 'juegos añadidos')) + destino + (sinDescargar ? ', sin descargar' : ''))
    }
    // Con muchos, contados: uno por uno, el aviso tapaba la pantalla (v0.137.0)
    if (vuelven.length) partes.push(vuelven.length < 3 ? vuelven.map((j) => `«${j.nombre}» vuelve a estar en el iPhone`).join(', ') : `${vuelven.length} juegos vuelven a estar en el iPhone`)
    const sinTraer = estos ? (await listarJuegos()).filter((j) => estos.has(j.id) && j.enNube) : []
    if (sinTraer.length) partes.push(`${sinTraer.length === 1 ? `«${sinTraer[0].nombre}» no está` : `${sinTraer.length} de los marcados no están`} en ${cuantos === 1 ? 'ese fichero' : 'esos ficheros'}`)
    if (quitados) partes.push(quitados.texto)
    partes.push(...primeros(juntados), ...primeros(deTexturas))
    if (biosNeoGeo) partes.push('BIOS de Neo Geo guardada: ya puedes jugar a sus juegos')
    partes.push(...primeros(necesitan), ...primeros(motivos))
    if (repetidos) partes.push(repetidos === 1 ? 'uno ya estaba en la biblioteca' : `${repetidos} ya estaban en la biblioteca`)
    if (sinEspacio) partes.push('no queda espacio en el iPhone')
    else if (fallidos.length) partes.push(fallidos.length === 1 ? `«${fallidos[0]}» no es un juego que se pueda abrir` : `${fallidos.length} ficheros no se han reconocido`)
    if (faltan.length) partes.push(`${primeros(faltan).join(', ')}: añádelos cuando quieras y se juntan`)
    const texto = partes.join(', ')
    if (!texto) {
      setAnadiendo(null)
      return
    }
    // Con discos que faltan, el aviso dura más (12 s) y se cierra con «Vale»
    avisar(texto.charAt(0).toUpperCase() + texto.slice(1), quitados ? { texto: 'Devolver', fn: () => void quitados.deshacer().catch(() => avisar('No se ha podido devolver')) } : faltan.length || necesitan.length || motivos.length || deTexturas.length || sinTraer.length ? { texto: 'Vale', fn: () => undefined } : undefined)
    // Carátulas de los nuevos, por detrás
    if (nuevos && leerAjustes().caratulasAuto) {
      const r = await buscarCaratulasPendientes()
      if (r.puestas) {
        await alTerminar()
        // Que no se lleve el «Devolver» de los pendientes
        while (quitados && hayAvisoConBoton()) await new Promise((s) => setTimeout(s, 300))
        avisar(r.puestas === 1 ? 'Carátula puesta' : plural(r.puestas, 'carátula puesta', 'carátulas puestas'))
      }
    }
  }

  const elementos = (
    <>
      {/* Sin filtro de tipo: en el iPhone, Archivos no deja elegir extensiones que no conoce */}
      <input ref={selector} type="file" multiple className="hidden" data-testid="selector" onChange={(e) => void alElegir(e.target.files)} />
      {/* En el body (v0.37.3): el inicio va en su propia capa y lo fijo dentro quedaría atado a ella */}
      {anadiendo &&
        createPortal(
          <div className="velo fixed inset-0 z-50 grid place-items-center bg-black/40" role="alertdialog" aria-label="Añadiendo juegos">
            <p className="rounded-2xl bg-white px-6 py-4 texto-15 dark:bg-zinc-800">{anadiendo}</p>
          </div>,
          document.body,
        )}
    </>
  )

  const abrir = (c: ComoAnadir) => {
    como.current = c
    selector.current?.click()
  }
  return { abrir: () => (EN_ORDENADOR ? void window.dispatchEvent(new Event(ANADIR_EN_ORDENADOR)) : abrir({})), abrirSinDescargar: () => abrir({ sinDescargar: true }), abrirEstos: (ids: Iterable<string>) => abrir({ estos: new Set(ids) }), elementos }
}
