/** Botones: tamaño, distribución (dos manos o una), mano y opacidad en horizontal, y el modo JRPG del juego. La imagen va aparte, en AjustesPantalla. */
import { useState } from 'react'
import { cambiarAjustes, useAjustes } from '../lib/ajustes'
import { registrar } from '../lib/registro'
import { usandoMando } from '../lib/usoMando'
import {
  botonesTurbo,
  cambiarMandoJuego,
  controlesDe,
  correrDe,
  ETIQUETAS_SATURN,
  ETIQUETAS_SEIS,
  aceptarDe,
  admiteJrpg,
  conLapiz,
  conVolante,
  conSimbolos,
  mandoDe,
  menusDe,
  nombreBoton,
  otroAceptar,
  tieneControlesPropios,
  usarControlesGenerales,
  CLAVES_MANDO,
  type ControlesMando,
  type MandoJuego,
} from '../lib/mandoJuego'
import { admiteSeis, SISTEMAS, type Sistema } from '../lib/sistemas'
import type { NombreBoton } from '../emulador/botones'
import { Interruptor, Segmentado } from './Interfaz'
import { BotonesMando } from './BotonesMando'
import { MandoQueTapa, TEXTO_TAPA } from './MandoQueTapa'
import { VolanteIPhone } from './VolanteIPhone'

export const ESCALAS: [number, string][] = [
  [0.8, 'Pequeños'],
  [1, 'Normales'],
  [1.15, 'Grandes'],
  [1.3, 'Enormes'],
]

const AYUDA_PSX =
  'Solo para este juego. Los cuatro botones en su sitio del mando de la consola, con el de aceptar más grande: ✕ en la mayoría de los juegos europeos y americanos, ○ en los japoneses y en algunos otros. «Correr» deja pulsado el botón elegido (en casi todos, el de cancelar); tócalo otra vez para soltarlo.'
const AYUDA_DC =
  'Solo para este juego. Los cuatro botones en su sitio del mando de la consola, con el de aceptar más grande: A en casi todos los juegos. «Correr» deja pulsado el botón elegido (en muchos se corre con la palanca y no hace falta); tócalo otra vez para soltarlo.'
const AYUDA_SATURN =
  'Solo para este juego. El botón de aceptar, A o C, más grande donde descansa el pulgar, con B para cancelar debajo, el de menú arriba y los demás, pequeños. «Correr» deja pulsado el botón elegido; tócalo otra vez para soltarlo.'

/** Modo JRPG del juego abierto: se guarda por juego. */
function MandoDelJuego({ id, sistema }: { id: string; sistema: Sistema }) {
  const a = useAjustes()
  const m = mandoDe(a.mandos, id, sistema)
  const cambiar = (cambio: Partial<MandoJuego>) => cambiarMandoJuego(id, { ...m, ...cambio })
  const correr = correrDe(sistema)
  const aceptar = aceptarDe(sistema)
  const ayuda = SISTEMAS[sistema].saturn ? AYUDA_SATURN : SISTEMAS[sistema].dc ? AYUDA_DC : conSimbolos(sistema) ? AYUDA_PSX : undefined
  return (
    <>
      <p className="cabecera-grupo">Este juego</p>
      <div className="lista">
        <div className="fila justify-between">
          <span>Mando para juegos de rol</span>
          <Interruptor etiqueta="Mando para juegos de rol" activo={m.jrpg} alCambiar={(v) => cambiar({ jrpg: v })} />
        </div>
        {m.jrpg && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Botón de menú</span>
              <Segmentado
                etiqueta="Botón de menú"
                valor={m.menu}
                opciones={menusDe(sistema).map((b) => [b, nombreBoton(sistema, b)])}
                alCambiar={(v) => cambiar({ menu: v })}
              />
            </div>
            {aceptar.length > 1 && (
              <>
                <div className="separador" />
                <div className="fila flex-col items-stretch gap-2 py-3">
                  <span>Aceptar con</span>
                  {/* Al cambiar el de aceptar, si se corría con él, se pasa a correr con el otro (el de cancelar) */}
                  <Segmentado
                    etiqueta="Aceptar con"
                    valor={m.aceptar}
                    opciones={aceptar.map((b) => [b, nombreBoton(sistema, b)])}
                    alCambiar={(v) => cambiar({ aceptar: v, correr: m.correr === v ? otroAceptar(v) : m.correr })}
                  />
                </div>
              </>
            )}
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Cruceta</span>
              <Segmentado
                etiqueta="Direcciones de la cruceta"
                valor={m.direcciones}
                opciones={[
                  [8, 'Con diagonales'],
                  [4, 'Sin diagonales'],
                ]}
                alCambiar={(v) => cambiar({ direcciones: v })}
              />
            </div>
            {correr.length > 1 && (
              <>
                <div className="separador" />
                <div className="fila flex-col items-stretch gap-2 py-3">
                  <span>Correr con</span>
                  <Segmentado etiqueta="Correr con" valor={m.correr} opciones={correr.map((b) => [b, nombreBoton(sistema, b)])} alCambiar={(v) => cambiar({ correr: v })} />
                </div>
              </>
            )}
          </>
        )}
      </div>
      {SISTEMAS[sistema].psx && (
        <>
          <div className="lista mt-4">
            <div className="fila justify-between">
              <span>Palancas analógicas</span>
              <Interruptor etiqueta="Palancas analógicas" activo={m.palancas} alCambiar={(v) => cambiar({ palancas: v })} />
            </div>
          </div>
          <p className="pie-grupo">
            Para los juegos que usan las palancas del mando DualShock. La izquierda sustituye a la cruceta y la derecha va sobre los botones; las dos siguen al pulgar. Un toque corto en una palanca la pulsa (L3 y R3). Si un juego no las reconoce, pulsa L1, R1 y Select a la vez: es el botón ANALOG del mando.
          </p>
        </>
      )}
      <p className="pie-grupo mb-4">
        {ayuda ??
          `Solo para este juego. A más grande donde descansa el pulgar, y B y el botón de menú a su alrededor. «Correr», debajo de la A, deja ${correr.length > 1 ? 'el botón elegido' : 'B'} pulsado; tócalo otra vez para soltarlo.`}{' '}
        Sin diagonales, la cruceta solo da arriba, abajo, izquierda y derecha: va mejor en los juegos que se mueven por casillas.
      </p>
      {admiteSeis(sistema) && (
        <>
          <div className="lista">
            <div className="fila justify-between">
              <span>Mando de seis botones</span>
              <Interruptor etiqueta="Mando de seis botones" activo={m.seis} alCambiar={(v) => cambiar({ seis: v })} />
            </div>
          </div>
          <p className="pie-grupo mb-4">
            Para los juegos que usan X, Y y Z, como los de lucha. Salen encima de A, B y C, y Mode va en el sitio de Select. Algunos juegos antiguos no funcionan bien con este mando: si alguno hace cosas raras, déjalo apagado. Con un mando Bluetooth, X y Z van en L y R, e Y en el botón de arriba.
          </p>
        </>
      )}
    </>
  )
}

/**
 * Botones. Dentro de un juego, los cambios son solo para ese juego; en Ajustes, son los de por
 * defecto para los juegos que no tienen los suyos.
 */
export function AjustesMando({ juego, alEditar }: { juego?: { id: string; sistema: Sistema }; alEditar?: () => void } = {}) {
  const ajustes = useAjustes()
  const a = juego ? controlesDe(ajustes, juego.id) : ajustes
  const cambiar = (cambio: Partial<ControlesMando>) => (juego ? cambiarMandoJuego(juego.id, cambio) : cambiarAjustes(cambio))
  // Con el mando en la mano, lo suyo va lo primero (v0.95.0). Lo decide al abrir la hoja: un toque no lo mueve de sitio
  const [mandoPrimero] = useState(usandoMando)
  const delMando = juego && (
    <>
      <p className={`cabecera-grupo ${mandoPrimero ? '' : 'mt-5'}`}>Mando Bluetooth o USB</p>
      <div className={`lista ${mandoPrimero ? 'mb-5' : 'mb-3'}`}>
        <BotonesMando id={juego.id} sistema={juego.sistema} />
        {conLapiz(juego.sistema) && (
          <>
            <div className="separador" />
            <div className="fila justify-between">
              <span>Palanca derecha como lápiz</span>
              <Interruptor etiqueta="Palanca derecha como lápiz" activo={mandoDe(ajustes.mandos, juego.id, juego.sistema).lapiz} alCambiar={(v) => cambiarMandoJuego(juego.id, { lapiz: v })} />
            </div>
          </>
        )}
        {SISTEMAS[juego.sistema].ps2 && (
          <>
            <div className="separador" />
            <div className="fila justify-between">
              <span>Gatillos como acelerador y freno</span>
              <Interruptor
                etiqueta="Gatillos como acelerador y freno"
                activo={mandoDe(ajustes.mandos, juego.id, juego.sistema).gatillos}
                alCambiar={(v) => {
                  cambiarMandoJuego(juego.id, { gatillos: v })
                  registrar('info', 'Gatillos como acelerador y freno', { activo: v })
                }}
              />
            </div>
          </>
        )}
      </div>
      {SISTEMAS[juego.sistema].ps2 && (
        <p className="pie-grupo mb-4">
          Para los juegos de coches, solo en este juego. Con el volante se ponen solos. El gatillo derecho acelera (✕) y el izquierdo frena (□) según lo que los aprietes, como los botones del mando de la consola. ✕ y □ siguen yendo del todo. L2 y R2 del juego pasan a pulsar las palancas (L3 y R3), y puedes ponerlos en otro botón en «Qué hace cada botón».
        </p>
      )}
      {conLapiz(juego.sistema) && (
        <p className="pie-grupo mb-4">
          Mueve la palanca derecha y sale un cursor en la pantalla táctil; toca con el gatillo derecho o pulsando la palanca, y mantén para arrastrar. A los pocos segundos de no usarlo se va, y esos botones vuelven a hacer lo de siempre.
        </p>
      )}
      {juego.sistema === 'n3ds' && (
        <p className="pie-grupo mb-4">
          Algunos juegos usan la segunda palanca de la New 3DS, como Super Smash Bros. y Majora’s Mask 3D. Para usarla en este, quita el lápiz y vuelve a abrir el juego: la palanca derecha pasa a ser la palanca C, y los gatillos, ZL y ZR. Guarda antes dentro del juego, porque los estados de una 3DS no valen en la otra: el punto donde lo dejaste pasa a una ranura y se empieza con tu partida.
        </p>
      )}
    </>
  )
  return (
    <>
      {mandoPrimero && delMando}
      {juego && admiteJrpg(juego.sistema) && <MandoDelJuego id={juego.id} sistema={juego.sistema} />}
      {juego && conVolante(juego.sistema, mandoDe(ajustes.mandos, juego.id, juego.sistema).palancas) && <VolanteIPhone id={juego.id} sistema={juego.sistema} />}
      {juego && SISTEMAS[juego.sistema].neogeo && <PalancaArcade id={juego.id} sistema={juego.sistema} />}
      {juego && <p className="cabecera-grupo">Botones de este juego</p>}
      {juego && alEditar && (
        <>
          <div className="lista mb-1">
            <button className="fila text-acento dark:text-acento-oscuro" onClick={alEditar}>
              Mover y cambiar de tamaño los botones
            </button>
          </div>
          <p className="pie-grupo mb-4">Arrastra cada botón a donde te venga mejor el pulgar. Se guarda para este juego, por separado en vertical y en horizontal.</p>
        </>
      )}
      <div className="lista">
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>Tamaño de los botones</span>
          <Segmentado etiqueta="Tamaño de los botones" valor={a.escalaMando} opciones={ESCALAS} alCambiar={(v) => cambiar({ escalaMando: v })} />
        </div>
        <div className="separador" />
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>Distribución</span>
          <Segmentado
            etiqueta="Distribución del mando"
            valor={a.modoMando}
            opciones={[
              ['dos-manos', 'Dos manos'],
              ['una-mano', 'Una mano'],
            ]}
            alCambiar={(v) => cambiar({ modoMando: v })}
          />
          {a.modoMando === 'una-mano' && (
            <Segmentado
              etiqueta="Mano"
              valor={a.mano}
              opciones={[
                ['izquierda', 'Mano izquierda'],
                ['derecha', 'Mano derecha'],
              ]}
              alCambiar={(v) => cambiar({ mano: v })}
            />
          )}
        </div>
        <div className="separador" />
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>Botones en horizontal</span>
          <Segmentado
            etiqueta="Opacidad de los botones en horizontal"
            valor={a.opacidadMando}
            opciones={[
              [0.3, 'Discretos'],
              [0.6, 'Normales'],
              [1, 'Opacos'],
            ]}
            alCambiar={(v) => cambiar({ opacidadMando: v })}
          />
        </div>
      </div>
      {juego && <Turbo id={juego.id} sistema={juego.sistema} />}
      {/* Dentro del juego, también aquí (v0.52.0): para cambiar rápido entre un mando que tapa y otro normal */}
      {juego && (
        <>
          {!mandoPrimero && delMando}
          <div className={mandoPrimero ? 'lista mt-5' : 'lista'}>
            <MandoQueTapa />
          </div>
          <p className="pie-grupo">{TEXTO_TAPA}</p>
        </>
      )}
      {juego && tieneControlesPropios(ajustes, juego.id, CLAVES_MANDO) && (
        <div className="lista mt-3">
          <button className="fila text-acento dark:text-acento-oscuro" onClick={() => usarControlesGenerales(juego.id, CLAVES_MANDO)}>
            Usar los ajustes generales
          </button>
        </div>
      )}
      <p className="pie-grupo">
        {juego
          ? 'Solo para este juego; el resto sigue con los suyos. Los de por defecto se cambian en Ajustes, Mando. '
          : 'Para los juegos que no tengan los suyos: dentro de cada juego, en Menú, Mando, se cambian solo para ese juego. '}
        Con «Una mano», en vertical todo queda abajo, al alcance del pulgar; en horizontal, la pantalla se pega al otro lado y los botones van en una columna translúcida. Cómodo para juegos de rol y de estrategia.
      </p>
    </>
  )
}

/** Neo Geo: palanca de recreativa en lugar de la cruceta, solo de este juego (v0.82.1). */
function PalancaArcade({ id, sistema }: { id: string; sistema: Sistema }) {
  const a = useAjustes()
  return (
    <>
      <div className="lista">
        <div className="fila justify-between">
          <span>Palanca de recreativa</span>
          <Interruptor etiqueta="Palanca de recreativa" activo={mandoDe(a.mandos, id, sistema).arcade} alCambiar={(v) => cambiarMandoJuego(id, { arcade: v })} />
        </div>
      </div>
      <p className="pie-grupo mb-4">
        Solo para este juego. Sustituye a la cruceta y da las mismas ocho direcciones. El centro es donde apoyas el pulgar: no hace falta mirar. Si prefieres botones fijos, déjala apagada.
      </p>
    </>
  )
}

/** Turbo por botón, solo de este juego (v0.19.0). */
function Turbo({ id, sistema }: { id: string; sistema: Sistema }) {
  const a = useAjustes()
  const seis = mandoDe(a.mandos, id, sistema).seis
  const etiqueta = (b: NombreBoton) => (seis ? ETIQUETAS_SEIS[b] : SISTEMAS[sistema].saturn ? ETIQUETAS_SATURN[b] : undefined) ?? SISTEMAS[sistema].etiquetas?.[b as 'A'] ?? b
  const activos = a.mandos[id]?.turbo ?? []
  const cambiar = (b: NombreBoton) =>
    cambiarMandoJuego(id, { turbo: activos.includes(b) ? activos.filter((x) => x !== b) : [...activos, b] })
  return (
    <>
      <p className="cabecera-grupo mt-5">Turbo</p>
      <div className="lista flex flex-wrap gap-2 p-3" role="group" aria-label="Botones con turbo">
        {botonesTurbo(sistema, seis).map((b) => {
          const activo = activos.includes(b)
          return (
            <button
              key={b}
              role="switch"
              aria-checked={activo}
              aria-label={`Turbo en ${etiqueta(b)}`}
              onClick={() => cambiar(b)}
              className={`h-10 min-w-12 rounded-full px-4 texto-15 font-semibold ${activo ? 'bg-acento text-white dark:bg-acento-oscuro' : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'}`}
            >
              {etiqueta(b)}
            </button>
          )
        })}
      </div>
      <p className="pie-grupo mb-4">Solo para este juego. Mientras mantienes un botón con turbo, se pulsa y se suelta solo unas diez veces por segundo; en pantalla lleva una «T».</p>
    </>
  )
}
