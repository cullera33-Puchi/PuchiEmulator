/** Las listas del usuario (v0.229.0): poner un juego en ellas, crearlas y cambiarlas. Lo que se guarda, en `listas.ts` */
import { Check, ListPlus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { listarJuegos, listarListas, type Juego, type ListaJuegos } from '../lib/almacen'
import { estadoDe } from '../lib/biblioteca'
import type { JuegoExplorado } from '../lib/explorar'
import { plural } from '../lib/formato'
import { borrarLista, cambiarEnLista, crearLista, enLista, juegosDe, limpiarNombre, MAXIMO_NOMBRE_LISTA, renombrarLista, vivas } from '../lib/listas'
import { registrar } from '../lib/registro'
import { SISTEMAS } from '../lib/sistemas'
import { ElegirJuegos } from './ElegirJuegos'
import { Hoja, useInterfaz } from './Interfaz'

export function useListas(): [ListaJuegos[], () => Promise<void>] {
  const [listas, setListas] = useState<ListaJuegos[]>([])
  const leer = useCallback(() => listarListas().then((l) => setListas(vivas(l)), (e: Error) => registrar('error', 'Sin leer las listas', e.message)), [])
  useEffect(() => void leer(), [leer])
  return [listas, leer]
}

/** Los juegos que hay en la biblioteca: los que se quitaron siguen apuntados en sus listas, pero no cuentan */
function useEnLaBiblioteca(al: unknown): string[] {
  const [ids, setIds] = useState<string[]>([])
  useEffect(() => {
    if (al) void listarJuegos().then((l) => setIds(l.map((j) => j.id)), () => undefined)
  }, [al])
  return ids
}

function Nombre({ valor, boton, alAceptar }: { valor: string; boton: string; alAceptar: (nombre: string) => Promise<void> }) {
  const [texto, setTexto] = useState(valor)
  const nombre = limpiarNombre(texto)
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (nombre && nombre !== valor) void alAceptar(nombre).then(() => !valor && setTexto(''))
      }}
    >
      <input
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        maxLength={MAXIMO_NOMBRE_LISTA}
        placeholder="Para el verano"
        aria-label="Nombre de la lista"
        enterKeyHint="done"
        className="h-11 min-w-0 flex-1 rounded-xl bg-white px-3 texto-17 outline-none placeholder:text-zinc-400 dark:bg-zinc-800"
      />
      <button className="boton-lleno h-11 px-4 disabled:opacity-40" disabled={!nombre || nombre === valor}>
        {boton}
      </button>
    </form>
  )
}

/** En qué listas está un juego */
export function HojaListasDe({ juego, alCerrar, alCambiar }: { juego: Juego | null; alCerrar: () => void; alCambiar: () => void | Promise<void> }) {
  const { avisar } = useInterfaz()
  const [listas, leer] = useListas()
  const estan = useEnLaBiblioteca(juego)
  useEffect(() => {
    if (juego) void leer()
  }, [juego, leer])
  const hacer = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await leer()
      await alCambiar()
    } catch (e) {
      registrar('error', 'Sin cambiar la lista', (e as Error).message)
      avisar((e as Error).message || 'No se ha podido cambiar')
    }
  }
  return (
    <Hoja abierta={!!juego} alCerrar={alCerrar} titulo="Listas">
      {juego && (
        <div data-testid="listas-del-juego">
          {listas.length > 0 && (
            <div className="lista mb-5">
              {listas.map((l, i) => {
                const esta = enLista(l, juego.id)
                return (
                  <div key={l.id}>
                    {i > 0 && <div className="separador" />}
                    <button className="fila" role="checkbox" aria-checked={esta} onClick={() => void hacer(() => cambiarEnLista(l.id, [juego.id], !esta))}>
                      <span className="min-w-0 flex-1 truncate">{l.nombre}</span>
                      <span className="texto-15 text-zinc-500">{juegosDe(l).filter((id) => estan.includes(id)).length}</span>
                      <span className="grid w-6 place-items-center">{esta && <Check size={20} strokeWidth={2.5} className="text-acento dark:text-acento-oscuro" />}</span>
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          <p className="cabecera-grupo">Lista nueva</p>
          <Nombre
            valor=""
            boton="Crear"
            alAceptar={(n) =>
              hacer(async () => {
                await crearLista(n, [juego.id])
                avisar(`«${juego.nombre}» está en «${n}»`)
              })
            }
          />
          <p className="pie-grupo">Una lista junta juegos de cualquier consola. Las ves en «Todos los juegos» y en cada biblioteca.</p>
        </div>
      )}
    </Hoja>
  )
}

/** Cambiar una lista: su nombre, sus juegos y borrarla */
export function HojaLista({ lista, juegos, otros, caratulas, alCerrar, alCambiar, alBorrar }: { lista: ListaJuegos | null; juegos: Juego[]; /** No son todos: solo los de una consola */ otros: boolean; caratulas: Map<string, string>; alCerrar: () => void; alCambiar: () => Promise<void>; alBorrar: () => void }) {
  const { avisar, confirmar } = useInterfaz()
  const [anadiendo, setAnadiendo] = useState(false)
  useEffect(() => setAnadiendo(false), [lista?.id])
  const todos = useEnLaBiblioteca(lista)
  const paraElegir = useMemo(() => juegos.map((j): JuegoExplorado => ({ id: j.id, nombre: j.nombre, sistema: j.sistema, lugar: SISTEMAS[j.sistema].nombre, estado: estadoDe(j) }) as JuegoExplorado), [juegos])
  if (!lista) return <Hoja abierta={false} alCerrar={alCerrar}>{null}</Hoja>
  const suyos = juegos.filter((j) => enLista(lista, j.id))
  const deOtras = otros ? todos.filter((id) => enLista(lista, id)).length - suyos.length : 0
  return (
    <Hoja abierta alCerrar={() => (anadiendo ? setAnadiendo(false) : alCerrar())} titulo={anadiendo ? `Añadir a «${lista.nombre}»` : 'Cambiar la lista'}>
      {anadiendo ? (
        <ElegirJuegos
          juegos={paraElegir}
          ya={new Set(suyos.map((j) => j.id))}
          textoYa="ya está en la lista"
          caratulas={caratulas}
          boton={(e) => (e.length ? `Añadir ${plural(e.length, 'juego', 'juegos')}` : 'Elige uno o varios')}
          alAceptar={async (e) => {
            await cambiarEnLista(lista.id, e.map((j) => j.id), true)
            setAnadiendo(false)
            await alCambiar()
            avisar(plural(e.length, 'juego añadido', 'juegos añadidos'))
          }}
        />
      ) : (
        <div data-testid="cambiar-lista">
          <p className="cabecera-grupo">Nombre</p>
          <Nombre key={lista.nombre} valor={lista.nombre} boton="Cambiar" alAceptar={async (n) => (await renombrarLista(lista.id, n), await alCambiar())} />
          <div className="lista mt-5">
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setAnadiendo(true)}>
              <ListPlus size={20} />
              <span className="flex-1">Añadir juegos</span>
            </button>
            {suyos.map((j) => (
              <div key={j.id}>
                <div className="separador" />
                <div className="fila">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{j.nombre}</span>
                    <span className="block truncate texto-13 text-zinc-500">{SISTEMAS[j.sistema].nombre}</span>
                  </span>
                  <button
                    className="boton-texto shrink-0 texto-15 text-red-600 dark:text-red-500"
                    aria-label={`Quitar ${j.nombre} de la lista`}
                    onClick={() =>
                      void cambiarEnLista(lista.id, [j.id], false)
                        .then(alCambiar)
                        .then(() => avisar('Quitado de la lista', { fn: () => void cambiarEnLista(lista.id, [j.id], true).then(alCambiar) }))
                    }
                  >
                    Quitar
                  </button>
                </div>
              </div>
            ))}
          </div>
          {deOtras > 0 && <p className="pie-grupo">Y {plural(deOtras, 'juego', 'juegos')} de otras consolas. Los ves en «Todos los juegos».</p>}
          <div className="lista mt-5">
            <button
              className="fila text-red-600 dark:text-red-500"
              onClick={async () => {
                if (!(await confirmar({ titulo: `¿Borrar la lista «${lista.nombre}»?`, mensaje: 'Los juegos siguen en la biblioteca. Al sincronizar, se borra también en tu otro aparato.', aceptar: 'Borrar' }))) return
                const volver = await borrarLista(lista.id)
                alBorrar()
                await alCambiar()
                avisar('Lista borrada', { fn: () => void volver().then(alCambiar) })
              }}
            >
              Borrar la lista
            </button>
          </div>
        </div>
      )}
    </Hoja>
  )
}
