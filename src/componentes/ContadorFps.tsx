import { useEffect, useState } from 'react'
import { MedidorFps, type LecturaFps } from '../lib/contadorFps'
import type { Sesion } from '../emulador/sesion'

/**
 * Contador de imágenes por segundo en la esquina de la imagen (v0.81.18, PlayStation 2 y GameCube): las
 * imágenes que se ven y, debajo, la velocidad del juego frente a la consola. Se pinta en la página, no en
 * el lienzo: no sale en las capturas de los estados
 */
export function ContadorFps({ sesion }: { sesion: React.RefObject<Sesion | null> }) {
  const [lectura, setLectura] = useState<LecturaFps | null>(null)
  useEffect(() => {
    const medidor = new MedidorFps()
    const id = window.setInterval(() => {
      const s = sesion.current
      if (!s || !s.enMarcha) {
        medidor.reiniciar()
        return
      }
      const c = s.cuentas
      const l = medidor.medir(performance.now(), c.imagenes, c.juego, c.consolaHz)
      if (!l) return
      const nueva = { fps: Math.round(l.fps), juego: Math.round(l.juego) }
      setLectura((a) => (a && a.fps === nueva.fps && a.juego === nueva.juego ? a : nueva))
    }, 500)
    return () => window.clearInterval(id)
  }, [sesion])
  return (
    <span className="contador-fps" data-testid="contador-fps" aria-hidden>
      <span className="fps">{lectura ? lectura.fps : '–'} FPS</span>
      <span className="velocidad">juego {lectura ? lectura.juego : '–'} %</span>
    </span>
  )
}
