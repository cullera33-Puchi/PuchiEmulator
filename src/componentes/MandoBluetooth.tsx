/**
 * Mando Bluetooth en Ajustes, Mando (v0.50.0): A y B por su sitio o por su nombre en las consolas de
 * Nintendo, ocultar los botones de la pantalla al usarlo, configurar los botones pulsándolos (para los
 * mandos que iOS no reconoce del todo) y probar el mando. Es general: vale para todos los juegos.
 */
import { useEffect, useState } from 'react'
import { cambiarAjustes, leerAjustes, useAjustes } from '../lib/ajustes'
import { modeloDe } from '../lib/mandoFisico'
import { registrar } from '../lib/registro'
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

/** Lo que se está pulsando ahora en el mando, para probarlo */
function Prueba() {
  const [texto, setTexto] = useState('')
  useEffect(() => {
    let peticion = 0
    const mirar = () => {
      peticion = requestAnimationFrame(mirar)
      const tabla = leerAjustes().mandoFisico?.tabla
      const nombres: string[] = []
      try {
        for (const m of navigator.getGamepads?.() ?? []) {
          if (!m) continue
          for (let i = 0; i <= 16; i++) if (m.buttons[tabla?.[i] ?? i]?.pressed) nombres.push(NOMBRES[i])
        }
      } catch {
        // sin mandos
      }
      const t = nombres.join(', ')
      setTexto((v) => (v === t ? v : t))
    }
    peticion = requestAnimationFrame(mirar)
    return () => cancelAnimationFrame(peticion)
  }, [])
  return (
    <div className="fila justify-between">
      <span>Pulsado ahora</span>
      <span className="text-zinc-500" data-testid="prueba-mando">
        {texto || 'Nada'}
      </span>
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
        Con eso, el izquierdo hace avance rápido mientras lo mantienes y el derecho abre el menú. En PlayStation 2 y en los juegos de PlayStation con palancas hacen de L3 y R3; en la DS, soplar y cambiar de pantalla, y en la 3DS, avance rápido y cambiar de pantalla. Todo se cambia en Menú, Mando, «Qué hace cada botón». Compruébalo arriba, en «Pulsado ahora».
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
        {modelo.nombre && (
          <>
            <div className="fila justify-between">
              <span>Último mando</span>
              <span className="min-w-0 truncate text-zinc-500" data-testid="modelo-mando">
                {modelo.nombre}
              </span>
            </div>
            <div className="separador" />
          </>
        )}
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
        <div className="separador" />
        <div className="fila justify-between">
          <span>Ocultar los botones de la pantalla</span>
          <Interruptor etiqueta="Ocultar los botones de la pantalla al usar el mando" activo={fisico.ocultarBotones !== false} alCambiar={(v) => cambiar({ ocultarBotones: v })} />
        </div>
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
        <div className="separador" />
        <Prueba />
      </div>
      <p className="pie-grupo">
        Para todos los juegos. «Solo la imagen» quita los botones, el menú y el fondo de color mientras juegas con el mando; en automático, con los que se enganchan al iPhone, como el Razer Kishi. Qué hace cada botón se cambia dentro de un juego, en Menú, Mando. «Por su sitio»: A es el botón de la derecha, como en los mandos de Nintendo. «Por su nombre»: A es el de abajo, como en Xbox. En el resto de consolas, los botones van siempre por su sitio. Si al probar el mando un botón sale con otro nombre, configúralos pulsándolos uno a uno. Fuera de los juegos, la cruceta o la palanca se mueven por la app, A abre, B vuelve, X o Y enseñan las opciones del juego marcado y L y R bajan y suben más deprisa. Atajos dentro de un juego: Select y Start abren el menú del juego, donde la cruceta se mueve, A elige, B vuelve y Start lo cierra; Select y L guardan rápido; Select y R cargan; Select y el gatillo derecho, avance rápido; Select y el izquierdo, cámara lenta. Palanca izquierda pulsada: soplar en la DS. Palanca derecha pulsada: cambiar la pantalla grande de la DS y la 3DS o correr, en el mando para juegos de rol. Al tocar la pantalla vuelven sus botones.
      </p>
      {modelo.kishi && <TraserosKishi />}
      <div className="lista mt-3">
        <MandoQueTapa />
      </div>
      <p className="pie-grupo">{TEXTO_TAPA}</p>
      <Hoja abierta={configurando} alCerrar={() => setConfigurando(false)} titulo="Configurar los botones">
        <Configurar alTerminar={() => setConfigurando(false)} />
      </Hoja>
    </>
  )
}
