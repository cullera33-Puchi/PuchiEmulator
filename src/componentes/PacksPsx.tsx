/**
 * Texturas en HD de PlayStation (v0.101.0): de momento, mirar un pack y contar qué lleva para el chat. No copia nada
 * al iPhone ni toca el juego ni su partida.
 */
import { useRef, useState } from 'react'
import { ErrorComprimido } from '../lib/comprimidos'
import { plural, tamano } from '../lib/formato'
import { packsElegidos, resumirPackPsx } from '../lib/packsTexturas'
import { copiarTexto, registrar } from '../lib/registro'
import { Hoja, useInterfaz } from './Interfaz'

export function PacksPsx({ abierta, alCerrar }: { abierta: boolean; alCerrar: () => void }) {
  const { avisar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const [marcha, setMarcha] = useState('')
  const [error, setError] = useState('')
  const [resumen, setResumen] = useState<{ texturas: number; texto: string } | null>(null)

  const mirar = async (ficheros: File[]) => {
    if (selector.current) selector.current.value = ''
    if (!ficheros.length) return
    setError('')
    setResumen(null)
    const { packs } = packsElegidos(ficheros)
    if (packs.length !== 1) return setError('Elige un solo pack: un .zip, un .rar o un .7z, con todas sus partes.')
    setMarcha('Mirando el pack…')
    const antes = performance.now()
    try {
      const r = await resumirPackPsx(packs[0], (x) => setMarcha(`Mirando el pack, ${Math.floor(x * 100)} %`))
      setResumen({ ...r, texto: `Pack de PlayStation de ${tamano(packs[0].tam)}\n${r.texto}` })
      registrar('info', 'Pack de PlayStation mirado', { mb: Math.round(packs[0].tam / 1048576), texturas: r.texturas, segundos: Math.round((performance.now() - antes) / 1000) })
    } catch (e) {
      setError(`${e instanceof ErrorComprimido ? e.message : 'No se ha podido mirar el pack'}.`)
      registrar('error', 'No se pudo mirar el pack de PlayStation', (e as Error)?.message ?? String(e))
    } finally {
      setMarcha('')
    }
  }

  return (
    <Hoja abierta={abierta} alCerrar={alCerrar} titulo="Texturas en HD">
      <p className="pie-grupo mb-3">
        En preparación: la app aún no dibuja estos packs. Mira el tuyo y pega el resultado en el chat para ajustar la app a él. No se copia nada, y el juego y su partida no cambian.
      </p>
      <div className="lista">
        <button className="fila text-acento dark:text-acento-oscuro" disabled={!!marcha} onClick={() => selector.current?.click()}>
          {marcha || 'Mirar un pack (.rar, .7z o .zip)'}
        </button>
        {resumen && (
          <>
            <div className="separador" />
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void copiarTexto(resumen.texto).then((ok) => avisar(ok ? 'Copiado: pégalo en el chat' : 'No se ha podido copiar'))}>
              Copiar el resultado
            </button>
          </>
        )}
      </div>
      <input ref={selector} type="file" multiple className="hidden" data-testid="selector-pack-psx" onChange={(e) => void mirar(Array.from(e.target.files ?? []))} />
      {error && <p className="mt-4 texto-15 text-red-600 dark:text-red-500">{error}</p>}
      {resumen && (
        <>
          <p className="cabecera-grupo mt-4">{resumen.texturas ? `${plural(resumen.texturas, 'textura', 'texturas')} de DuckStation` : 'No lleva texturas de DuckStation'}</p>
          <pre className="lista max-h-60 overflow-auto whitespace-pre-wrap break-all p-3 texto-12" data-testid="resumen-pack">
            {resumen.texto}
          </pre>
        </>
      )}
    </Hoja>
  )
}
