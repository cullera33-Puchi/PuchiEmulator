/**
 * Lo común de «Juego de PS Vita» y «Juego de Nintendo 3DS» (v0.186.0): pegar una petición del chat y guardar los .zip
 * preparados, uno a uno o todos.
 */
import { useState } from 'react'
import { compartirFicheros } from '../lib/copias'
import { tamano } from '../lib/formato'
import { useInterfaz } from './Interfaz'

export function PeticionChat({ ocupado, alPreparar }: { ocupado: boolean; alPreparar: (peticion: string) => void }) {
  const [peticion, setPeticion] = useState('')
  return (
    <>
      <p className="cabecera-grupo mt-5">Petición del chat</p>
      <div className="lista">
        <textarea
          aria-label="Petición del chat"
          className="block w-full resize-none bg-transparent px-4 py-3 font-mono texto-13 outline-none"
          rows={4}
          placeholder="Pega aquí el texto que te dé en el chat"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={peticion}
          onChange={(e) => setPeticion(e.target.value)}
        />
        <div className="separador" />
        <button className="fila text-acento disabled:text-zinc-400 dark:text-acento-oscuro" disabled={ocupado || !peticion.trim()} onClick={() => alPreparar(peticion)}>
          Preparar lo que pide
        </button>
      </div>
      <p className="pie-grupo">Para los trozos del juego que necesite después, sin mandar el juego entero.</p>
    </>
  )
}

export function PartesChat({ partes, testid }: { partes: File[]; testid: string }) {
  const { avisar } = useInterfaz()
  const guardar = async (ficheros: File[]) => {
    const r = await compartirFicheros(ficheros, { sinPermiso: true })
    if (r === 'sin-permiso') avisar('Toca «Guardar» otra vez')
    else if (r === 'descargado') avisar(ficheros.length > 1 ? 'Ficheros descargados' : 'Fichero descargado')
  }
  if (!partes.length) return null
  return (
    <>
      <p className="cabecera-grupo mt-5">Listo para el chat</p>
      <div className="lista" data-testid={testid}>
        {partes.map((f, i) => (
          <div key={f.name}>
            {i > 0 && <div className="separador" />}
            <button className="fila justify-between gap-3" onClick={() => void guardar([f])}>
              <span className="text-acento dark:text-acento-oscuro">{partes.length > 1 ? `Guardar la parte ${i + 1} de ${partes.length}` : 'Guardar'}</span>
              <span className="shrink-0 text-zinc-500">{tamano(f.size)}</span>
            </button>
          </div>
        ))}
        {partes.length > 1 && (
          <>
            <div className="separador" />
            <button className="fila font-semibold text-acento dark:text-acento-oscuro" onClick={() => void guardar(partes)}>
              Guardar todas
            </button>
          </>
        )}
      </div>
      <p className="pie-grupo">Guárdalas en Archivos y adjúntalas en el chat.</p>
    </>
  )
}
