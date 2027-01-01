/**
 * El resumen de un mes o de un año como imagen para compartir (v0.229.0): las horas, los juegos terminados con su carátula y su nota, y a
 * qué se ha jugado más. Se dibuja en el iPhone y sale solo por la hoja de compartir. `repartir` decide qué va; `dibujarResumen`, dónde
 */
import { duracion } from './estadisticas'
import { plural } from './formato'
import { textoMedia, textoNota } from './diario'
import { nombreTramo, type ResumenTramo, type Tramo } from './resumen'

export const ANCHO = 1080
export const ALTO = 1920
const MARGEN = 84
const LETRA = '-apple-system, "SF Pro Display", "Segoe UI", system-ui, sans-serif'

export interface Estampa {
  id: string
  nombre: string
  detalle: string
  nota?: string
}
export interface ContenidoImagen {
  titulo: string
  horas: string
  cifras: [string, string][]
  /** Hasta seis con carátula; si no se ha terminado ninguno, los más jugados */
  apartado: string
  estampas: Estampa[]
  /** Los que no caben */
  mas: number
  lista?: { titulo: string; filas: [string, string][] }
}

export function repartir(r: ResumenTramo, t: Tramo): ContenidoImagen {
  const acabados = r.terminados.length > 0
  const estampas = acabados
    ? [...r.terminados].sort((a, b) => (b.entrada.nota ?? -1) - (a.entrada.nota ?? -1) || b.ms - a.ms).map((j): Estampa => ({ id: j.entrada.id, nombre: j.entrada.nombre, detalle: j.ms >= 60_000 ? duracion(j.ms) : '', ...(j.entrada.nota === undefined ? {} : { nota: textoNota(j.entrada.nota) }) }))
    : r.jugados.map((j): Estampa => ({ id: j.juegoId, nombre: j.nombre, detalle: duracion(j.ms) }))
  const filas = acabados ? r.jugados.slice(0, 3).map((j): [string, string] => [j.nombre, duracion(j.ms)]) : []
  return {
    titulo: nombreTramo(t),
    horas: r.ms ? duracion(r.ms) : '',
    cifras: [
      [String(r.jugados.length), r.jugados.length === 1 ? 'juego' : 'juegos'],
      [String(r.terminados.length), r.terminados.length === 1 ? 'terminado' : 'terminados'],
      ...(r.media === null ? [] : [[textoMedia(r.media), 'nota media'] as [string, string]]),
    ],
    apartado: acabados ? 'Terminados' : 'A lo que más he jugado',
    estampas: estampas.slice(0, 6),
    mas: Math.max(0, estampas.length - 6),
    ...(filas.length ? { lista: { titulo: 'A lo que más he jugado', filas } } : {}),
  }
}

/** Parte un texto en las líneas que caben; la última, con puntos suspensivos si falta algo */
export function enLineas(texto: string, ancho: number, lineas: number, mide: (t: string) => number): string[] {
  const r: string[] = []
  let va = ''
  const palabras = texto.split(/\s+/).filter(Boolean)
  for (const [i, p] of palabras.entries()) {
    const con = va ? `${va} ${p}` : p
    if (!va || mide(con) <= ancho) {
      va = con
      continue
    }
    if (r.length === lineas - 1) {
      va = `${va} ${palabras.slice(i).join(' ')}`
      break
    }
    r.push(va)
    va = p
  }
  if (va) r.push(va)
  const ultima = r[r.length - 1] ?? ''
  if (mide(ultima) > ancho) {
    let corta = ultima
    while (corta && mide(`${corta}…`) > ancho) corta = corta.slice(0, -1)
    r[r.length - 1] = `${corta.trimEnd()}…`
  }
  return r
}

const imagenDe = (url: string): Promise<HTMLImageElement | null> =>
  new Promise((bien) => {
    const i = new Image()
    i.onload = () => bien(i)
    i.onerror = () => bien(null)
    i.src = url
  })

export async function dibujarResumen(c: ContenidoImagen, caratulas: Map<string, string>): Promise<Blob> {
  const imagenes = await Promise.all(c.estampas.map((e) => (caratulas.has(e.id) ? imagenDe(caratulas.get(e.id)!) : null)))
  const lienzo = document.createElement('canvas')
  lienzo.width = ANCHO
  lienzo.height = ALTO
  const g = lienzo.getContext('2d')
  if (!g) throw new Error('Sin lienzo')
  const letra = (px: number, peso = 400) => (g.font = `${peso} ${px}px ${LETRA}`)
  const mide = (t: string) => g.measureText(t).width
  const fondo = g.createLinearGradient(0, 0, ANCHO, ALTO)
  fondo.addColorStop(0, '#1b1b3a')
  fondo.addColorStop(0.55, '#0c0c14')
  fondo.addColorStop(1, '#000')
  g.fillStyle = fondo
  g.fillRect(0, 0, ANCHO, ALTO)
  g.textBaseline = 'alphabetic'

  let y = 170
  g.fillStyle = '#a5b4fc'
  letra(44, 600)
  g.fillText('Mis juegos', MARGEN, y)
  g.fillStyle = '#fff'
  letra(c.titulo.length > 8 ? 92 : 150, 800)
  y += c.titulo.length > 8 ? 108 : 148
  g.fillText(c.titulo, MARGEN, y)
  if (c.horas) {
    y += 92
    letra(54, 600)
    g.fillText(c.horas, MARGEN, y)
    const x = MARGEN + mide(c.horas) + 18
    letra(54, 400)
    g.fillStyle = '#9ca3af'
    g.fillText('jugando', x, y)
  }
  y += 130
  const cada = (ANCHO - 2 * MARGEN) / 3
  for (const [i, [valor, que]] of c.cifras.entries()) {
    g.fillStyle = '#fff'
    letra(76, 700)
    g.fillText(valor, MARGEN + i * cada, y)
    g.fillStyle = '#9ca3af'
    letra(34)
    g.fillText(que, MARGEN + i * cada, y + 48)
  }
  y += 140

  const apartado = (t: string) => {
    g.fillStyle = '#a5b4fc'
    letra(36, 600)
    g.fillText(t, MARGEN, y)
  }
  if (c.estampas.length) {
    apartado(c.mas ? `${c.apartado}, y ${plural(c.mas, 'más', 'más')}` : c.apartado)
    y += 34
    const hueco = 30
    const lado = (ANCHO - 2 * MARGEN - 2 * hueco) / 3
    for (const [i, e] of c.estampas.entries()) {
      const [x, arriba] = [MARGEN + (i % 3) * (lado + hueco), y + Math.floor(i / 3) * (lado + 128)]
      const img = imagenes[i]
      g.save()
      if (img && img.naturalWidth) {
        // Entera y apoyada abajo, cada una con su forma
        const k = Math.min(lado / img.naturalWidth, lado / img.naturalHeight)
        const [w, h] = [img.naturalWidth * k, img.naturalHeight * k]
        g.beginPath()
        g.roundRect(x, arriba + lado - h, w, h, 18)
        g.clip()
        g.drawImage(img, x, arriba + lado - h, w, h)
      } else {
        g.beginPath()
        g.roundRect(x, arriba, lado, lado, 18)
        g.fillStyle = '#27272a'
        g.fill()
        g.fillStyle = '#fff'
        letra(34, 600)
        for (const [n, l] of enLineas(e.nombre, lado - 40, 4, mide).entries()) g.fillText(l, x + 20, arriba + 56 + n * 42)
      }
      g.restore()
      if (e.nota) {
        letra(34, 700)
        const w = mide(e.nota) + 32
        g.beginPath()
        g.roundRect(x + 12, arriba + lado - 62, w, 50, 12)
        g.fillStyle = '#7c3aed'
        g.fill()
        g.fillStyle = '#fff'
        g.fillText(e.nota, x + 28, arriba + lado - 25)
      }
      g.fillStyle = '#fff'
      letra(30, 600)
      g.fillText(enLineas(e.nombre, lado, 1, mide)[0] ?? '', x, arriba + lado + 42)
      if (e.detalle) {
        g.fillStyle = '#9ca3af'
        letra(28)
        g.fillText(e.detalle, x, arriba + lado + 80)
      }
    }
    y += Math.ceil(c.estampas.length / 3) * (lado + 128) + 46
  }
  if (c.lista && y + 60 + c.lista.filas.length * 62 < ALTO - 60) {
    apartado(c.lista.titulo)
    y += 64
    for (const [nombre, horas] of c.lista.filas) {
      letra(38)
      const w = mide(horas)
      g.fillStyle = '#9ca3af'
      g.fillText(horas, ANCHO - MARGEN - w, y)
      g.fillStyle = '#fff'
      letra(38, 600)
      g.fillText(enLineas(nombre, ANCHO - 2 * MARGEN - w - 40, 1, mide)[0] ?? '', MARGEN, y)
      y += 62
    }
  }
  return new Promise((bien, mal) => lienzo.toBlob((b) => (b ? bien(b) : mal(new Error('Sin imagen'))), 'image/png'))
}
