/**
 * Mando Bluetooth o USB en Ajustes, Mando (v0.50.0): qué hace cada botón por consola, cómo responden las palancas, A y B
 * por su sitio o por su nombre en las consolas de Nintendo, qué se ve al usarlo, los atajos y configurar los botones
 * pulsándolos (para los mandos que iOS no reconoce del todo). Es general: vale para todos los juegos. Desde la v0.95.0,
 * con el mando dibujado arriba, que se mueve con el de verdad.
 */
import { useEffect, useState } from 'react'
import { cambiarAjustes, leerAjustes, useAjustes } from '../lib/ajustes'
import { aceptaAbajo, modeloDe, type RespuestaPalanca, type ZonaMuerta } from '../lib/mandoFisico'
import { registrar } from '../lib/registro'
import { Glifo } from './AyudaMando'
import { BotonesPorConsola } from './BotonesMando'
import { DibujoMando, useEstadoMando } from './DibujoMando'
import { Hoja, Interruptor, Segmentado } from './Interfaz'
import { MandoQueTapa, TEXTO_TAPA } from './MandoQueTapa'

/** Los botones que se configuran, en la distribución estándar, con cómo se llaman en cada mando */
export const PASOS: [indice: number, texto: string][] = [
  [0, 'El botón de abajo (A en Xbox, X en PlayStation, B en Nintendo)'],
  [1, 'El botón de la derecha (B en Xbox, círculo en PlayStation, A en Nintendo)'],
  [2, 'El botón de la izquierda (X en Xbox, cuadrado en PlayStation, Y en Nintendo)'],
  [3, 'El botón de arriba (Y en Xbox, triángulo en PlayStation, X en Nintendo)'],
  [4, 'L1, el botón de hombro izquierdo'],
  [5, 'R1, el botón de hombro derecho'],
  [6, 'L2, el gatillo izquierdo'],
  [7, 'R2, el gatillo derecho'],
  [8, 'Select (Vista, Share o −)'],
  [9, 'Start (Menú, Options o +)'],
]

/** Nombre de los botones estándar para la prueba */
const NOMBRES: Record<number, string> = {
  0: 'Abajo',
  1: 'Derecha',
  2: 'Izquierda',
  3: 'Arriba',
  4: 'L1',
  5: 'R1',
  6: 'L2',
  7: 'R2',
  8: 'Select',
  9: 'Start',
  10: 'L3',
  11: 'R3',
  12: 'Cruceta arriba',
  13: 'Cruceta abajo',
  14: 'Cruceta izquierda',
  15: 'Cruceta derecha',
  16: 'Central',
}

/** Índices de los botones del mando pulsados ahora (sin tabla: los de verdad) */
function pulsadosCrudos(): number[] {
  const r = new Set<number>()
  try {
    for (const m of navigator.getGamepads?.() ?? []) m?.buttons.forEach((b, i) => b.pressed && r.add(i))
  } catch {
    // sin mandos
  }
  return [...r]
}

/** La tabla con un paso cambiado: el botón estándar `indice` lo hace el botón del mando `crudo` */
export function asignar(tabla: readonly number[] | undefined, indice: number, crudo: number): number[] {
  const t = Array.from({ length: 17 }, (_, i) => tabla?.[i] ?? i)
  t[indice] = crudo
  return t
}

/** Configurar los botones pulsándolos, uno a uno */
function Configurar({ alTerminar }: { alTerminar: () => void }) {
  const [paso, setPaso] = useState(0)
  const [tabla, setTabla] = useState<number[]>(() => Array.from({ length: 17 }, (_, i) => leerAjustes().mandoFisico?.tabla?.[i] ?? i))
  useEffect(() => {
    if (paso >= PASOS.length) return
    let peticion = 0
    // Hay que soltar lo que estuviera pulsado antes de que cuente uno nuevo
    let antes = new Set(pulsadosCrudos())
    const mirar = () => {
      peticion = requestAnimationFrame(mirar)
      const ahora = pulsadosCrudos()
      const nuevo = ahora.find((i) => !antes.has(i))
      antes = new Set(ahora)
      if (nuevo === undefined) return
      setTabla((t) => asignar(t, PASOS[paso][0], nuevo))
      setPaso((p) => p + 1)
    }
    peticion = requestAnimationFrame(mirar)
    return () => cancelAnimationFrame(peticion)
  }, [paso])
  const terminado = paso >= PASOS.length
  return (
    <div className="px-1 pb-2" data-prueba-mando={terminado ? undefined : ''}>
      {!terminado ? (
        <>
          <p className="text-center texto-13 text-zinc-500">
            {paso + 1} de {PASOS.length}
          </p>
          <p className="my-4 text-center texto-19 font-semibold" data-testid="paso-mando">
            Pulsa {PASOS[paso][1].charAt(0).toLowerCase() + PASOS[paso][1].slice(1)}
          </p>
          <div className="flex justify-center gap-3">
            <button className="boton-texto" onClick={() => setPaso((p) => p + 1)}>
              Saltar
            </button>
            <button className="boton-texto" onClick={alTerminar}>
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="my-4 text-center texto-17">Listo. Pruébalo en un juego; si algo no va, vuelve a configurarlo o restablécelo.</p>
          <button
            className="boton-lleno w-full"
            onClick={() => {
              cambiarAjustes({ mandoFisico: { ...leerAjustes().mandoFisico, tabla } })
              registrar('info', 'Botones del mando configurados', { cambiados: tabla.filter((v, i) => v !== i).length })
              alTerminar()
            }}
          >
            Guardar
          </button>
        </>
      )}
    </div>
  )
}

/** El mando dibujado, que se mueve con el de verdad, con su nombre y lo que se está pulsando (v0.95.0; antes, solo el texto) */
function TuMando() {
  const a = useAjustes()
  const estado = useEstadoMando()
  const modelo = modeloDe(a.mandoFisico?.modelo)
  const nombres = Object.entries(NOMBRES).flatMap(([i, n]) => (estado.pulsados & (1 << Number(i)) ? [n] : []))
  return (
    <div className="tu-mando">
      <DibujoMando letras={modelo.letras} estado={estado} />
      <div className="min-w-0">
        {modelo.nombre && (
          <p className="texto-17 font-semibold" data-testid="modelo-mando">
            {modelo.nombre}
          </p>
        )}
        <p className="texto-13 text-zinc-500">{estado.hay ? 'Conectado' : 'Conéctalo al iPhone y pulsa cualquier botón'}</p>
        <p className="mt-1.5 texto-15">
          Pulsado ahora:{' '}
          <span className="text-zinc-500" data-testid="prueba-mando">
            {nombres.join(', ') || 'Nada'}
          </span>
        </p>
      </div>
    </div>
  )
}

/** Los atajos con Select dentro de un juego y lo que hace cada botón por la app (v0.95.0; antes, todo en un párrafo) */
function Atajos() {
  const a = useAjustes()
  const { letras } = modeloDe(a.mandoFisico?.modelo)
  const abajo = aceptaAbajo(a.mandoFisico)
  const grupos: [titulo: string, filas: [botones: number[], texto: string][]][] = [
    [
      'Dentro de un juego',
      [
        [[8, 9], 'Menú'],
        [[8, 4], 'Guardar'],
        [[8, 5], 'Cargar'],
        [[8, 7], 'Avance rápido'],
        [[8, 6], 'Cámara lenta'],
      ],
    ],
    [
      'Por la app',
      [
        [[abajo ? 0 : 1], 'Elegir'],
        [[abajo ? 1 : 0], 'Volver'],
        [[2], 'Opciones'],
        [[3], 'Favorito'],
        [[4, 5], 'Otra consola'],
        [[6, 7], 'Saltar filas'],
      ],
    ],
  ]
  return (
    <div className="grid gap-x-3 grid-cols-2" data-testid="lista-atajos">
      {grupos.map(([titulo, filas]) => (
        <div key={titulo}>
          <p className="cabecera-grupo mt-5">{titulo}</p>
          <div className="lista">
            {filas.map(([botones, texto], n) => (
              <div key={texto}>
                {n > 0 && <div className="separador" />}
                <div className="flex min-h-10 items-center justify-between gap-3 px-4 py-1.5 texto-15">
                  <span>{texto}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {botones.map((b) => (
                      <Glifo key={b} boton={b} letras={letras} />
                    ))}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Los dos botones traseros del Kishi (v0.91.0): Safari no los enseña, así que se asignan en el mando a L3 y R3, que
 * casi ningún juego usa, y la app les da una función. Los pasos son los del manual de Razer
 */
function TraserosKishi() {
  return (
    <div data-testid="traseros-kishi">
      <p className="cabecera-grupo mt-5">Botones traseros del Kishi</p>
      <div className="lista px-4 py-3 texto-15">
        <p>El iPhone no se los enseña a la app por separado: se les da en el mando el papel de otro botón. Se hace una vez:</p>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5">
          <li>Mantén a la vez el botón de Razer (el que abre su app) y el trasero izquierdo hasta que la luz parpadee en blanco.</li>
          <li>Pulsa la palanca izquierda hacia dentro (L3). La luz parpadea en verde: ya está.</li>
          <li>Lo mismo con el trasero derecho y la palanca derecha (R3).</li>
        </ol>
      </div>
      <p className="pie-grupo">
        Con eso, el izquierdo hace avance rápido mientras lo mantienes y el derecho abre el menú (con el mando para juegos de rol, corre). En PlayStation 2 y en los juegos de PlayStation con palancas hacen de L3 y R3; en la DS, soplar y cambiar de pantalla, y en la 3DS, avance rápido y cambiar de pantalla. Todo se cambia en «Qué hace cada botón». Compruébalo arriba: al pulsarlos se iluminan las palancas del dibujo.
      </p>
    </div>
  )
}

export function MandoBluetooth() {
  const a = useAjustes()
  const fisico = a.mandoFisico ?? { porEtiqueta: false, ocultarBotones: true }
  const [configurando, setConfigurando] = useState(false)
  const cambiar = (c: Partial<typeof fisico>) => cambiarAjustes({ mandoFisico: { ...fisico, ...c } })
  const configurado = !!fisico.tabla?.some((v, i) => v !== i)
  const modelo = modeloDe(fisico.modelo)
  return (
    <>
      <p className="cabecera-grupo mt-5">Mando Bluetooth o USB</p>
      <div className="lista">
        <TuMando />
        <div className="separador" />
        <BotonesPorConsola />
        <div className="separador" />
        <button className="fila justify-between text-acento dark:text-acento-oscuro" onClick={() => setConfigurando(true)}>
          <span>Configurar los botones</span>
          {configurado && <span className="texto-15 text-zinc-500">Configurados</span>}
        </button>
        {configurado && (
          <>
            <div className="separador" />
            <button className="fila text-red-600 dark:text-red-500" onClick={() => cambiar({ tabla: undefined })}>
              Restablecer los botones
            </button>
          </>
        )}
      </div>
      <p className="pie-grupo">Para todos los juegos. «Configurar los botones» solo hace falta si en el dibujo se ilumina otro distinto del que pulsas.</p>

      <p className="cabecera-grupo mt-5">Palancas</p>
      <div className="lista">
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>Zona muerta</span>
          <Segmentado
            etiqueta="Zona muerta de las palancas"
            valor={fisico.zonaMuerta ?? 'auto'}
            opciones={
              [
                ['auto', 'Automática'],
                ['pequena', 'Pequeña'],
                ['normal', 'Normal'],
                ['grande', 'Grande'],
              ] as [ZonaMuerta, string][]
            }
            alCambiar={(v) => cambiar({ zonaMuerta: v })}
          />
        </div>
        <div className="separador" />
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>Respuesta</span>
          <Segmentado
            etiqueta="Respuesta de las palancas"
            valor={fisico.respuesta ?? 'directa'}
            opciones={
              [
                ['directa', 'Directa'],
                ['precisa', 'Precisa'],
              ] as [RespuestaPalanca, string][]
            }
            alCambiar={(v) => cambiar({ respuesta: v })}
          />
        </div>
      </div>
      <p className="pie-grupo">
        En las consolas con palanca analógica. La zona muerta es lo que hay que mover la palanca para que el juego lo note{modelo.kishi ? ': en automático es pequeña, porque las del Kishi no tienen holgura' : ''}. Si el personaje se mueve solo, súbela. «Precisa»: los movimientos pequeños giran menos, para apuntar o trazar curvas; al fondo, lo mismo.
      </p>

      <p className="cabecera-grupo mt-5">Al usar el mando</p>
      <div className="lista">
        <div className="fila justify-between">
          <span>Vista de consola en horizontal</span>
          <Interruptor etiqueta="Vista de consola en horizontal" activo={fisico.vista !== false} alCambiar={(v) => cambiar({ vista: v })} />
        </div>
        <div className="separador" />
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>Solo la imagen al jugar con el mando</span>
          <Segmentado
            etiqueta="Solo la imagen al jugar con el mando"
            valor={fisico.soloImagen ?? 'auto'}
            opciones={[
              ['auto', 'Automático'],
              ['si', 'Siempre'],
              ['no', 'Nunca'],
            ]}
            alCambiar={(v) => cambiar({ soloImagen: v })}
          />
        </div>
        <div className="separador" />
        <div className="fila justify-between">
          <span>Ocultar los botones de la pantalla</span>
          <Interruptor etiqueta="Ocultar los botones de la pantalla al usar el mando" activo={fisico.ocultarBotones !== false} alCambiar={(v) => cambiar({ ocultarBotones: v })} />
        </div>
        <div className="separador" />
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>A y B en las consolas de Nintendo</span>
          <Segmentado
            etiqueta="A y B en las consolas de Nintendo"
            valor={fisico.porEtiqueta ? 'nombre' : 'sitio'}
            opciones={[
              ['sitio', 'Por su sitio'],
              ['nombre', 'Por su nombre'],
            ]}
            alCambiar={(v) => cambiar({ porEtiqueta: v === 'nombre' })}
          />
        </div>
      </div>
      <p className="pie-grupo">
        «Vista de consola»: con un mando de los que se enganchan al iPhone, el inicio y las bibliotecas van en filas, todo a la vista. «Solo la imagen» quita los botones, el menú y el fondo de color mientras juegas; en automático, con esos mismos mandos. Al tocar la pantalla vuelven. «Por su sitio»: en los juegos de Nintendo, A es el botón de la derecha, como en sus mandos. «Por su nombre»: A es el que lleva la A. En el resto de consolas van siempre por su sitio, y en los menús de la app elige siempre el {aceptaAbajo(a.mandoFisico) ? 'de abajo' : 'de la derecha'}{modelo.conocido ? (modelo.letras === 'playstation' ? ', la ✕' : modelo.letras === 'xbox' || !a.mandoFisico?.porEtiqueta ? ', la A' : '') : ''}.
      </p>

      <Atajos />
      {modelo.kishi && <TraserosKishi />}
      <div className="lista mt-5">
        <MandoQueTapa />
      </div>
      <p className="pie-grupo">{TEXTO_TAPA}</p>
      <Hoja abierta={configurando} alCerrar={() => setConfigurando(false)} titulo="Configurar los botones">
        <Configurar alTerminar={() => setConfigurando(false)} />
      </Hoja>
    </>
  )
}
