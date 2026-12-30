import { useLayoutEffect, useRef } from 'react'
import { pintarRetro, puntosRetro, tipoRetro } from '../lib/retro'
import type { Sistema } from '../lib/sistemas'

/** El efecto retro encima de la imagen del juego (v0.205.0). `enPantalla`: lo que ocupa la imagen, en puntos del iPhone */
export function EfectoRetro({ sistema, enPantalla, nativo }: { sistema: Sistema; enPantalla: { ancho: number; alto: number }; nativo: { ancho: number; alto: number } }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const tipo = tipoRetro(sistema)
  const { ancho, alto } = enPantalla
  const puntos = puntosRetro(sistema, nativo)
  useLayoutEffect(() => {
    const c = lienzo.current
    if (!c || !tipo || ancho <= 0 || alto <= 0) return
    c.width = ancho
    c.height = alto
    c.getContext('2d')?.putImageData(new ImageData(pintarRetro(tipo, ancho, alto, puntos), ancho, alto), 0, 0)
  }, [tipo, ancho, alto, puntos.ancho, puntos.alto])
  return tipo && <canvas ref={lienzo} className="efecto-retro" data-testid="efecto-retro" data-tipo={tipo} data-lineas={puntos.alto} aria-hidden />
}
