/**
 * Después de añadir juegos (v0.201.0): los que estaban pendientes fuera de la app salen de esa lista. Los seguros, solos; los que
 * estaban en otra plataforma o con el nombre algo distinto, preguntando una vez.
 */
import { listarFuera, type Juego } from '../lib/almacen'
import { pasarALaApp, pendientesEnLaApp, type Pareja } from '../lib/pendientes'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, consolaDe } from '../lib/sistemas'
import { useInterfaz } from './Interfaz'

export interface PendientesQuitados {
  /** Para el aviso: «“Okami” ya no está en tus pendientes» */
  texto: string
  deshacer: () => Promise<void>
}

const donde = ({ fuera }: Pareja) => (fuera.plataforma ? `en ${fuera.plataforma}` : 'sin plataforma')

export function useQuitarPendientes() {
  const { confirmar, elegir } = useInterfaz()

  const preguntar = async (dudosos: Pareja[]): Promise<Pareja[]> => {
    const uno = (p: Pareja) =>
      confirmar({
        titulo: `¿Quitar «${p.fuera.nombre}» de tus pendientes?`,
        mensaje: `Lo tenías apuntado ${donde(p)} y has añadido «${p.juego.nombre}» a ${CONSOLAS_APP[consolaDe(p.juego.sistema)].nombre}.`,
        aceptar: 'Quitar de pendientes',
      })
    if (dudosos.length > 1) {
      const cual = await elegir({
        titulo: `${dudosos.length} pendientes se parecen a lo que has añadido`,
        mensaje: `${dudosos.slice(0, 4).map((p) => `${p.fuera.nombre} (${donde(p)})`).join(', ')}${dudosos.length > 4 ? ` y ${dudosos.length - 4} más` : ''}.`,
        opciones: [`Quitar los ${dudosos.length} de pendientes`, 'Decidir uno a uno'],
      })
      if (cual !== 1) return cual === 0 ? dudosos : []
    }
    const si: Pareja[] = []
    for (const p of dudosos) if (await uno(p)) si.push(p)
    return si
  }

  /** `anadidos`, los juegos que se acaban de añadir. Un fallo aquí no es un fallo al añadir: se apunta y ya está */
  return async (anadidos: Juego[]): Promise<PendientesQuitados | null> => {
    if (!anadidos.length) return null
    try {
      const { seguros, dudosos } = pendientesEnLaApp(await listarFuera(), anadidos)
      const quitar = [...seguros, ...(dudosos.length ? await preguntar(dudosos) : [])]
      if (!quitar.length) return null
      const deshacer = await pasarALaApp(quitar)
      return { texto: quitar.length === 1 ? `«${quitar[0].fuera.nombre}» ya no está en tus pendientes` : `${quitar.length} ya no están en tus pendientes`, deshacer }
    } catch (e) {
      registrar('error', 'No se han podido quitar los pendientes que ya están en la app', (e as Error | null)?.message)
      return null
    }
  }
}
