/**
 * Lo que se ha quitado en el otro aparato y aquí sigue (v0.226.0): se pregunta una vez si se quita también. Nunca solo, y nunca un
 * juego cuyo fichero está nada más que en el iPhone, o con un pack de texturas o una traducción: se perderían
 */
import { useEffect, useRef } from 'react'
import { leerJuego, listarFuera, ponerFuera } from '../lib/almacen'
import { quitarDeLaBiblioteca } from '../lib/biblioteca'
import { HAY_QUITADOS, quitadosAlli, quitadosResueltos, type Quitado } from '../lib/borrados'
import { EN_ORDENADOR } from '../lib/ordenador'
import { registrar } from '../lib/registro'
import { useInterfaz } from './Interfaz'
import { avisarJuegosCambiados } from './JuegosEnNube'

export function QuitadosAlli({ sinJuego }: { sinJuego: () => boolean }) {
  const { elegir, avisar } = useInterfaz()
  const ocupado = useRef(false)
  useEffect(() => {
    const mirar = async () => {
      if (ocupado.current || !sinJuego() || !quitadosAlli().length) return
      ocupado.current = true
      try {
        const fuera = new Map((await listarFuera()).map((j) => [j.id, j]))
        const estan: { q: Quitado; nombre: string; quitar: () => Promise<unknown>; volver: () => Promise<unknown> }[] = []
        for (const q of quitadosAlli()) {
          const f = q.tipo === 'fuera' ? fuera.get(q.id) : undefined
          if (f && f.cambiado <= q.fecha) estan.push({ q, nombre: f.nombre, quitar: () => ponerFuera([], [f.id]), volver: () => ponerFuera([f]) })
          const j = q.tipo === 'juego' ? await leerJuego(q.id) : undefined
          // Jugado, cambiado o vuelto a añadir aquí después: se queda
          if (!j || Math.max(j.anadido || 0, j.fichaCambiada ?? 0, j.ultimaVez ?? 0) > q.fecha || (!EN_ORDENADOR && ((!j.enNube && !j.copiaNube) || j.texturas || j.traduccion))) continue
          let deshacer = async () => undefined as void
          estan.push({ q, nombre: j.nombre, quitar: async () => void (deshacer = await quitarDeLaBiblioteca(j)), volver: () => deshacer() })
        }
        if (!estan.length) return quitadosResueltos([])
        const nombres = estan.map((x) => x.nombre)
        const cual = await elegir({
          titulo: `En el ${EN_ORDENADOR ? 'iPhone' : 'ordenador'} has quitado ${nombres.length === 1 ? `«${nombres[0]}»` : `${nombres.length} juegos`}`,
          mensaje: `${nombres.length > 1 ? `${nombres.slice(0, 5).join(', ')}${nombres.length > 5 ? ` y ${nombres.length - 5} más` : ''}. ` : ''}Si ${nombres.length === 1 ? 'lo quitas' : 'los quitas'} también aquí, sus partidas, sus horas y sus notas se conservan.`,
          opciones: ['Quitar también aquí', nombres.length === 1 ? 'Dejarlo aquí' : 'Dejarlos aquí'],
        })
        // «Cancelar»: otro día
        if (cual === null) return
        if (cual === 0) {
          // Si uno falla, los demás siguen, y «Deshacer» devuelve los que se han quitado
          const hechos: typeof estan = []
          for (const x of estan) await x.quitar().then(() => hechos.push(x), (e: Error) => registrar('error', 'Un quitado en el otro aparato no se ha podido quitar', e.message))
          avisarJuegosCambiados()
          avisar(hechos.length === 1 ? `«${hechos[0].nombre}» quitado` : `${hechos.length} juegos quitados`, {
            fn: () =>
              void (async () => {
                for (const x of hechos) await x.volver()
                quitadosResueltos(hechos.map((x) => x.q))
                avisarJuegosCambiados()
              })(),
          })
        }
        quitadosResueltos(cual === 1 ? estan.map((x) => x.q) : [])
        registrar('info', 'Quitados en el otro aparato', { cuantos: estan.length, quitados: cual === 0 })
      } catch (e) {
        registrar('error', 'Quitados en el otro aparato, sin resolver', (e as Error).message)
      } finally {
        ocupado.current = false
      }
    }
    const t = window.setTimeout(() => void mirar(), 4000)
    const alLlegar = () => void mirar()
    window.addEventListener(HAY_QUITADOS, alLlegar)
    return () => {
      clearTimeout(t)
      window.removeEventListener(HAY_QUITADOS, alLlegar)
    }
  }, [sinJuego, elegir, avisar])
  return null
}
