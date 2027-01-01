/**
 * Al abrir un juego que lleva semanas sin tocarse, lo último que el usuario apuntó de él (v0.229.0). Solo si hay una nota: sin nada que
 * recordar, se abre sin más
 */
import { Play } from 'lucide-react'
import { altavoz } from '../emulador/audio'
import { leerAjustes } from '../lib/ajustes'
import { leerNota, listarSesiones, type Juego } from '../lib/almacen'
import { duracion, duracionCorta } from '../lib/estadisticas'
import { cuando } from '../lib/formato'
import { MS_OLVIDADO, textoOlvidado } from '../lib/queJuego'
import { Hoja } from './Interfaz'

export interface Olvidado {
  juego: Juego
  nota: string
  apuntada: number
  /** Todo lo jugado, y la última vez */
  ms: number
  ultimo?: number
  abrir: () => void
}

export const pudoOlvidarse = (j: Juego, ahora = Date.now()): boolean => !!j.ultimaVez && ahora - j.ultimaVez >= MS_OLVIDADO

export async function mirarOlvidado(juego: Juego, abrir: () => void): Promise<Olvidado | null> {
  const n = await leerNota(juego.id)
  if (!n?.texto.trim()) return null
  const suyas = (await listarSesiones()).filter((s) => s.juegoId === juego.id)
  return { juego, nota: n.texto.trim(), apuntada: n.fecha, ms: suyas.reduce((a, s) => a + s.ms, 0), ultimo: suyas.sort((a, b) => b.fin - a.fin)[0]?.ms, abrir }
}

export function HojaOlvidado({ de, alCerrar }: { de: Olvidado | null; alCerrar: () => void }) {
  return (
    <Hoja abierta={!!de} alCerrar={alCerrar} titulo={de?.juego.nombre}>
      {de && (
        <div data-testid="olvidado">
          <p className="texto-15 text-zinc-500">
            {textoOlvidado(de.juego.ultimaVez ?? 0, Date.now())} que no juegas.
            {de.ms >= 60_000 && ` Llevas ${duracion(de.ms)}${de.ultimo && de.ultimo < de.ms ? `; la última vez, ${duracionCorta(de.ultimo)}` : ''}.`}
          </p>
          <p className="cabecera-grupo mt-4">Tus notas</p>
          <div className="lista px-4 py-3">
            <p className="texto-17 break-words whitespace-pre-wrap">{de.nota}</p>
          </div>
          <p className="pie-grupo">Apuntado {cuando(de.apuntada).toLowerCase()}</p>
          <div data-pie className="pie-hoja -mx-4 mt-4 bg-[#F2F2F7] px-4 pt-3 dark:bg-zinc-950">
          <button
            className="boton-lleno w-full"
            data-foco-inicial
            onClick={() => {
              void altavoz.activar(leerAjustes().sonarEnSilencio)
              alCerrar()
              de.abrir()
            }}
          >
            <Play size={19} fill="currentColor" /> Jugar
          </button>
          </div>
        </div>
      )}
    </Hoja>
  )
}
