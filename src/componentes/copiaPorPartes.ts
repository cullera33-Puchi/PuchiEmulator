import { useCallback, useEffect, useRef, useState } from 'react'
import { copiaDeTodas, guardarCopia, prepararCopia, type CopiaPreparada } from '../lib/copias'
import { plural } from '../lib/formato'
import { registrar } from '../lib/registro'
import { APP_VERSION } from '../lib/version'
import { useInterfaz } from './Interfaz'

/**
 * La copia de toda la app, en los ficheros que hagan falta (v0.137.0; común desde la v0.192.1): el primero lleva todo menos los
 * estados que no quepan, y los demás, esos estados. Cada uno se guarda con un toque, porque el iPhone no deja abrir la hoja si
 * ha pasado mucho desde el anterior
 */
export function useCopiaPorPartes(decir: (c: CopiaPreparada) => string, conEstados = true) {
  const { avisar } = useInterfaz()
  /** Un texto mientras se prepara; después, la copia lista para guardarla */
  const [copia, setCopia] = useState<string | CopiaPreparada | null>(null)
  const parte = useRef(1)
  /** Cambia al dejarlo: una copia a medias no sigue, que después puede haber un juego abierto */
  const vuelta = useRef(0)

  const dejar = useCallback(() => {
    vuelta.current++
    parte.current = 1
    setCopia(null)
  }, [])
  useEffect(
    () => () => {
      vuelta.current++
    },
    [],
  )

  /** Prepara una parte; null si no hay nada que copiar o si se ha dejado */
  const preparar = async (): Promise<CopiaPreparada | null> => {
    const esta = vuelta.current
    const que = parte.current > 1 ? `la parte ${parte.current}` : 'la copia'
    setCopia(`Preparando ${que}…`)
    const alAvanzar = (hechos: number, total: number) => {
      if (vuelta.current === esta && total) setCopia(`Preparando ${que}: ${hechos} de ${plural(total, 'estado', 'estados')}`)
    }
    const c = conEstados ? await copiaDeTodas(APP_VERSION, { siempre: true, parte: parte.current, sigue: () => vuelta.current === esta, alAvanzar }) : await prepararCopia(false, APP_VERSION)
    if (vuelta.current !== esta) return null
    setCopia(c)
    return c
  }

  const guardar = async () => {
    const esta = vuelta.current
    if (typeof copia === 'string') return
    try {
      const c = copia ?? (await preparar())
      if (vuelta.current !== esta) return
      if (!c) return avisar('Aún no hay nada que copiar')
      const r = await guardarCopia(c)
      if (r === 'sin-permiso' || r === 'cancelado' || vuelta.current !== esta) return
      setCopia(null)
      if (!c.sinCopiar) {
        parte.current = 1
        return avisar(decir(c))
      }
      // Los estados que no cabían van en otro fichero, con otro toque
      avisar(`${decir(c)}. ${plural(c.sinCopiar, 'estado no cabía y va', 'estados no cabían y van')} en otro fichero`)
      parte.current++
      await preparar()
    } catch (e) {
      if (vuelta.current !== esta) return
      setCopia(null)
      registrar('error', 'No se pudo guardar la copia', (e as Error)?.message ?? String(e))
      avisar('No se ha podido crear la copia')
    }
  }

  return { copia, parte: parte.current, guardar, dejar }
}
