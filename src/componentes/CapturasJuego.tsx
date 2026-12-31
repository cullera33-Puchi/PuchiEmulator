/** Las capturas de un juego en su ficha (v0.214.0): la partida y el título. Un toque la enseña a todo lo ancho. */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { leerAjustes } from '../lib/ajustes'
import type { Juego } from '../lib/almacen'
import { bajarCapturas, bajarTodasLasCapturas, leerCapturas, oirCapturas, progresoCapturas, TIPOS_CAPTURA, type Capturas, type TipoCaptura } from '../lib/capturas'
import { plural } from '../lib/formato'
import { useInterfaz } from './Interfaz'

const NOMBRE: Record<TipoCaptura, string> = { partida: 'Captura de la partida', titulo: 'Pantalla de título' }

export function CapturasJuego({ juego }: { juego: Juego }) {
  const [urls, setUrls] = useState<Partial<Record<TipoCaptura, string>>>({})
  const [buscando, setBuscando] = useState(false)
  const [grande, setGrande] = useState<TipoCaptura | null>(null)

  useEffect(() => {
    let vivo = true
    const creadas: string[] = []
    const poner = (c: Capturas) => {
      if (!vivo) return
      const u: Partial<Record<TipoCaptura, string>> = {}
      for (const t of TIPOS_CAPTURA) {
        const b = c[t]
        if (b) creadas.push((u[t] = URL.createObjectURL(b)))
      }
      setUrls(u)
    }
    void (async () => {
      try {
        const hay = await leerCapturas(juego.id)
        if (hay) return poner(hay)
        // Con las carátulas a mano no se baja nada sin pedirlo (Ajustes, Carátulas)
        if (!vivo || !leerAjustes().caratulasAuto || navigator.onLine === false) return
        setBuscando(true)
        poner(await bajarCapturas(juego))
      } catch {
        // Sin conexión: se vuelve a intentar la próxima vez
      } finally {
        if (vivo) setBuscando(false)
      }
    })()
    return () => {
      vivo = false
      for (const u of creadas) URL.revokeObjectURL(u)
    }
    // Solo cambia con el juego: la ficha se vuelve a leer con cada cambio
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [juego.id])

  const hay = TIPOS_CAPTURA.filter((t) => urls[t])
  if (!hay.length && !buscando) return null
  return (
    <div className="mb-5 flex flex-wrap justify-center gap-2" data-testid="capturas">
      {!hay.length && <span className="h-28 w-full animate-pulse rounded-[10px] bg-zinc-200 dark:bg-zinc-800" aria-label="Buscando capturas" />}
      {hay.map((t) => (
        <button
          key={t}
          className={`overflow-hidden rounded-[10px] bg-black active:opacity-70 ${grande === t ? 'order-first w-full' : 'h-28 max-w-[48%]'}`}
          aria-label={NOMBRE[t]}
          aria-pressed={grande === t}
          onClick={() => setGrande((g) => (g === t ? null : t))}
        >
          <img src={urls[t]} alt="" className={grande === t ? 'max-h-[60vh] w-full object-contain' : 'h-full w-auto max-w-full object-contain'} />
        </button>
      ))}
    </div>
  )
}

/** Ajustes, Carátulas: las capturas de toda la biblioteca de una vez */
export function CapturasDeTodos() {
  const { avisar } = useInterfaz()
  const progreso = useSyncExternalStore(oirCapturas, progresoCapturas)
  const buscar = async () => {
    try {
      const r = await bajarTodasLasCapturas()
      const partes: string[] = []
      if (r.puestas) partes.push(`${plural(r.puestas, 'juego', 'juegos')} con capturas nuevas`)
      if (r.sinCapturas) partes.push(`${r.sinCapturas} sin capturas en el archivo`)
      if (r.fallidas) partes.push(`${r.fallidas} sin conexión`)
      avisar(partes.length ? partes.join(', ') : 'No falta ninguna captura')
    } catch {
      avisar('No se han podido buscar las capturas')
    }
  }
  return (
    <>
      <div className="lista mt-5">
        <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!!progreso} onClick={() => void buscar()}>
          {progreso ? `Buscando capturas… ${progreso.hechos} de ${progreso.total}` : 'Buscar las capturas de todos los juegos'}
        </button>
      </div>
      <p className="pie-grupo">Una de la partida y otra del título, del mismo archivo, para la ficha de cada juego. Puedes salir de aquí mientras se buscan. Sin este botón, las de cada juego se bajan la primera vez que abres su ficha. No van en la copia de la app: se vuelven a bajar.</p>
    </>
  )
}
