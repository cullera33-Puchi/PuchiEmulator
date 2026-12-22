/**
 * Qué hace cada botón del mando Bluetooth o USB (v0.91.0): dentro de un juego, para todos los de su consola o solo
 * para él. Un botón puede hacer de otro de la consola, con turbo o sin él, o algo de la app (menú, avance rápido…).
 */
import { useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { cambiarAjustes, leerAjustes, useAjustes } from '../lib/ajustes'
import { CAMBIABLES, DE_NINTENDO, destinosDe, deSiempre, modeloDe, nombreFisico, repartoBase, repartoDe, textoDestino, type Destino, type Reparto } from '../lib/mandoFisico'
import { cambiarMandoJuego, mandoDe } from '../lib/mandoJuego'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, consolaDe, SISTEMAS, type Sistema } from '../lib/sistemas'
import { Hoja, Segmentado } from './Interfaz'

export function BotonesMando({ id, sistema }: { id: string; sistema: Sistema }) {
  const a = useAjustes()
  const consola = consolaDe(sistema)
  const m = mandoDe(a.mandos, id, sistema)
  const modelo = modeloDe(a.mandoFisico?.modelo)
  const propio = a.mandos[id]?.reparto
  const deConsola = a.mandoFisico?.repartos?.[consola]
  const hay = (r?: Reparto) => !!r && Object.keys(r).length > 0
  const [abierta, setAbierta] = useState(false)
  const [elegido, setElegido] = useState<number | null>(null)
  const [ambito, setAmbito] = useState<'consola' | 'juego'>(hay(propio) ? 'juego' : 'consola')

  const guardado = ambito === 'juego' ? propio : deConsola
  // En «todos», lo que vale sin lo propio del juego
  const vale = repartoDe(ambito === 'juego' ? a : { ...a, mandos: { ...a.mandos, [id]: { ...a.mandos[id], reparto: undefined } } }, id, sistema, modelo)
  const base = repartoBase(sistema, m, modelo)
  const porEtiqueta = !!a.mandoFisico?.porEtiqueta && DE_NINTENDO.has(sistema)
  const normal = (i: number) => (base[i] ? textoDestino(sistema, base[i], m) : deSiempre(sistema, i, m, porEtiqueta))
  const guardar = (r: Reparto) => {
    if (ambito === 'juego') cambiarMandoJuego(id, { reparto: r })
    else {
      const fisico = leerAjustes().mandoFisico
      cambiarAjustes({ mandoFisico: { ...fisico, repartos: { ...fisico.repartos, [consola]: r } } })
    }
  }
  const poner = (i: number, d: Destino | undefined) => {
    const r: Reparto = { ...guardado }
    if (d === undefined) delete r[i]
    else r[i] = d
    guardar(r)
    registrar('info', 'Botón del mando cambiado', { boton: i, hace: d ?? 'de siempre', para: ambito, consola })
    setElegido(null)
  }
  const nombreConsola = CONSOLAS_APP[consola].titulo
  return (
    <>
      <button className="fila justify-between" onClick={() => setAbierta(true)}>
        <span>Qué hace cada botón</span>
        <span className="flex items-center gap-1 texto-15 text-zinc-500">
          {hay(propio) ? 'De este juego' : hay(deConsola) ? 'Cambiados' : ''}
          <ChevronRight size={18} className="text-zinc-400" />
        </span>
      </button>
      <Hoja oscura abierta={abierta} alCerrar={() => setAbierta(false)} titulo="Qué hace cada botón">
        <Segmentado
          etiqueta="Para qué juegos"
          valor={ambito}
          opciones={[
            ['consola', `Todos los de ${nombreConsola}`],
            ['juego', 'Solo este juego'],
          ]}
          alCambiar={setAmbito}
        />
        <div className="lista mt-3" data-testid="reparto-mando">
          {CAMBIABLES.map((i, n) => (
            <div key={i}>
              {n > 0 && <div className="separador" />}
              <button className="fila justify-between gap-3" aria-label={`${nombreFisico(i, modelo)}: ${vale[i] ? textoDestino(sistema, vale[i], m) : normal(i)}`} onClick={() => setElegido(i)}>
                <span className="min-w-0">{nombreFisico(i, modelo)}</span>
                <span className={`flex shrink-0 items-center gap-1 texto-15 ${guardado?.[i] ? 'font-semibold text-acento dark:text-acento-oscuro' : 'text-zinc-500'}`}>
                  <span className="max-w-[44vw] truncate landscape:max-w-[260px]">{vale[i] ? textoDestino(sistema, vale[i], m) : normal(i)}</span>
                  <ChevronRight size={18} className="text-zinc-400" />
                </span>
              </button>
            </div>
          ))}
        </div>
        {hay(guardado) && (
          <div className="lista mt-3">
            <button className="fila text-red-600 dark:text-red-500" onClick={() => guardar({})}>
              Dejarlos como estaban
            </button>
          </div>
        )}
        <p className="pie-grupo mb-4">
          Toca un botón del mando para cambiar lo que hace. En azul, lo que has cambiado. Lo de «Solo este juego» manda sobre lo de todos. La cruceta, Select y Start no se cambian, para que los atajos funcionen siempre.
        </p>
      </Hoja>
      <Hoja oscura abierta={elegido !== null} alCerrar={() => setElegido(null)} titulo={elegido === null ? '' : nombreFisico(elegido, modelo)}>
        {elegido !== null && (
          <>
            <div className="lista">
              <button className="fila justify-between" onClick={() => poner(elegido, undefined)}>
                <span>
                  Lo de siempre<span className="text-zinc-500">: {normal(elegido)}</span>
                </span>
                {!guardado?.[elegido] && <Check size={20} className="text-acento dark:text-acento-oscuro" />}
              </button>
            </div>
            {destinosDe(sistema, m).map((g) => (
              <div key={g.titulo}>
                <p className="cabecera-grupo mt-4">{g.titulo === 'Botones de la consola' ? `Botones de ${SISTEMAS[sistema].nombre}` : g.titulo}</p>
                <div className="lista">
                  {g.opciones.map(([d, texto], n) => (
                    <div key={d}>
                      {n > 0 && <div className="separador" />}
                      <button className="fila justify-between" onClick={() => poner(elegido, d)}>
                        <span>{texto}</span>
                        {guardado?.[elegido] === d && <Check size={20} className="text-acento dark:text-acento-oscuro" />}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div className="h-4" />
          </>
        )}
      </Hoja>
    </>
  )
}
