/**
 * Con qué se juega a un juego de Wii en el ordenador (v0.233.0): con un mando normal que hace del de la Wii, o con el de verdad, que se
 * empareja desde aquí. En la Wii U, el de verdad. Lo que hace cada botón tiene que decir lo mismo que `windows/mando_wii.go`.
 */
import { useCallback, useEffect, useState } from 'react'
import { useAjustes } from '../lib/ajustes'
import type { Juego } from '../lib/almacen'
import { emparejarMandoWii, ponerImagen, recomendadoPara, type MandoWii } from '../lib/ordenador'
import { registrar } from '../lib/registro'
import { Segmentado, useInterfaz } from './Interfaz'

const DE_WII: [MandoWii | 'auto', string][] = [
  ['auto', 'Auto'],
  ['nunchuk', 'Nunchuk'],
  ['horizontal', 'De lado'],
  ['clasico', 'Clásico'],
  ['real', 'De verdad'],
]
const DE_WIIU: [MandoWii | 'auto', string][] = [
  ['auto', 'No'],
  ['real', 'Solo'],
  ['real-nunchuk', 'Con Nunchuk'],
]
const NOMBRE: Record<MandoWii, string> = { nunchuk: 'el de la Wii con el Nunchuk', horizontal: 'el de la Wii cogido de lado', clasico: 'el mando clásico', real: 'el de la Wii de verdad', 'real-nunchuk': 'el de la Wii de verdad' }
const QUE_HACE: Partial<Record<MandoWii, string>> = {
  nunchuk:
    'Tu mando hace del de la Wii y del Nunchuk. El botón de abajo es A, y el de la derecha o R2, B. L1 es C y L2, Z. R1 agita el mando, y la palanca izquierda apretada, el Nunchuk. Se apunta moviendo el mando de PlayStation 5, o con la palanca derecha en los demás; apretándola, el puntero vuelve al centro.',
  horizontal: 'Tu mando hace del de la Wii cogido de lado: el botón de abajo es 2, el de la izquierda, 1, y el de la derecha, A. R2 es B, R1 lo agita y la palanca derecha lo inclina.',
  clasico: 'El juego ve el mando clásico de la Wii y el de GameCube. No todos los juegos los admiten: si este no responde, elige «Nunchuk».',
}
const REAL = 'Para apuntar hace falta una barra de luces encendida delante de la pantalla: sirve una con USB o a pilas. El menú sigue en Select con Start, con los controles de la consola.'

export function MandoDeLaWii({ juego }: { juego: Juego }) {
  const { avisar } = useInterfaz()
  const { imagenOrdenador } = useAjustes()
  const suya = imagenOrdenador?.[juego.id] ?? {}
  const deWii = juego.sistema === 'wii'
  const [auto, setAuto] = useState<MandoWii>('nunchuk')
  const [conectados, setConectados] = useState<number | null>(null)
  const [recordados, setRecordados] = useState(0)
  const [buscando, setBuscando] = useState(false)
  const vale = suya.mandoWii ?? (deWii ? auto : undefined)
  const real = vale === 'real' || vale === 'real-nunchuk'
  useEffect(() => {
    if (deWii) void recomendadoPara(juego).then((r) => r.mandoWii && setAuto(r.mandoWii), () => undefined)
  }, [juego, deWii])
  const mirar = useCallback(() => void emparejarMandoWii('mirar').then((r) => setConectados(r.conectados), () => undefined), [])
  useEffect(() => {
    if (real) mirar()
  }, [real, mirar])

  const emparejar = async (olvidar = false) => {
    setBuscando(true)
    try {
      if (olvidar) await emparejarMandoWii('olvidar')
      const r = await emparejarMandoWii()
      setRecordados(r.conectados ? 0 : r.recordados)
      registrar('info', 'Mando de la Wii', { ...r })
      setConectados(r.conectados)
      avisar(!r.bluetooth && !r.conectados ? 'El Bluetooth está apagado o no hay' : r.conectados ? 'Mando de la Wii conectado' : 'No se ha encontrado. Pulsa el botón rojo justo antes de buscar y vuelve a probar')
    } catch (e) {
      avisar((e as Error).message)
    } finally {
      setBuscando(false)
    }
  }

  return (
    <>
      <p className="cabecera-grupo mt-5">{deWii ? 'Mando' : 'Mando de la Wii'}</p>
      <div className="lista" data-testid="mando-wii">
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>{deWii ? 'Jugar con' : 'Jugar también con el de la Wii'}</span>
          <Segmentado<MandoWii | 'auto'>
            etiqueta={deWii ? 'Jugar con' : 'Jugar también con el de la Wii'}
            valor={suya.mandoWii ?? 'auto'}
            opciones={deWii ? DE_WII : DE_WIIU}
            alCambiar={(v) => ponerImagen(juego.id, { mandoWii: v === 'auto' ? undefined : v })}
          />
        </div>
        {real && (
          <>
            <div className="separador" />
            <button className="fila justify-between disabled:opacity-40" disabled={buscando} onClick={() => void emparejar()}>
              <span className="text-acento dark:text-acento-oscuro">{buscando ? 'Buscando… Pulsa el botón rojo' : 'Emparejar el mando de la Wii'}</span>
              <span className="shrink-0 text-zinc-500">{conectados === null ? '' : conectados ? (conectados === 1 ? 'Conectado' : `${conectados} conectados`) : 'Ninguno conectado'}</span>
            </button>
            {recordados > 0 && !buscando && (
              <>
                <div className="separador" />
                <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void emparejar(true)}>
                  Olvidar el de antes y buscar otra vez
                </button>
              </>
            )}
          </>
        )}
      </div>
      <p className="pie-grupo" data-testid="que-hace-wii">
        {real && recordados > 0 ? 'Windows recuerda un mando de la Wii que no contesta. Si lo has usado después con tu Wii, olvídalo y empareja otra vez. ' : ''}
        {deWii && !suya.mandoWii ? `En este juego, «Auto» es ${NOMBRE[auto]}. ` : ''}
        {real ? `El botón rojo está debajo de la tapa de las pilas. Solo hay que emparejarlo una vez: después se enciende con cualquier botón. ${REAL}` : vale ? QUE_HACE[vale] : 'Para los juegos de Wii U que se juegan con el mando de la Wii. El de siempre sigue haciendo del mando con pantalla.'}
      </p>
    </>
  )
}
