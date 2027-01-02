/**
 * «Ratos sueltos» del plan (v0.214.0, pedido por el usuario): los juegos a los que echa un rato de vez en cuando, como los de
 * carreras. Van sumando lo que juega, sin mes, sin duración y sin contar para el reparto del año. Las cuentas, `ratosSueltos`.
 */
import { ChevronRight, History, Plus } from 'lucide-react'
import { useState } from 'react'
import { plural } from '../lib/formato'
import { lugarDe, MAXIMO_HORAS } from '../lib/fuera'
import { textoHorasPlan as h, type RatoSuelto } from '../lib/plan'
import { Caratula } from './Diario'
import { Hoja } from './Interfaz'

export const horasEscritas = (t: string, maximo: number): number | undefined => {
  const n = Number(t.trim().replace(',', '.'))
  return t.trim() && Number.isFinite(n) && n > 0 ? Math.min(maximo, Math.round(n * 100) / 100) || undefined : undefined
}

/** Las horas de uno de fuera, que se ponen a mano: las mismas de su ficha */
export function HorasJugadas({ valor, pie, alPoner }: { valor: number; pie: string; alPoner: (horas: number | undefined) => void }) {
  const [texto, setTexto] = useState(valor ? String(valor).replace('.', ',') : '')
  return (
    <>
      <p className="cabecera-grupo mt-5">Lo que llevas</p>
      <div className="lista">
        <label className="fila justify-between gap-3">
          <span>Horas jugadas</span>
          <input
            className="w-24 bg-transparent text-right text-zinc-500 outline-none"
            aria-label="Horas jugadas"
            inputMode="decimal"
            placeholder="Ninguna"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value)
              alPoner(horasEscritas(e.target.value, MAXIMO_HORAS))
            }}
          />
        </label>
      </div>
      <p className="pie-grupo">{pie}</p>
    </>
  )
}

interface Props {
  ratos: RatoSuelto[]
  ano: number
  /** El año ya ha pasado: solo se mira */
  pasado: boolean
  /** Es el año de ahora: se dice lo de este mes */
  esEste: boolean
  caratulas: Map<string, string>
  /** Los del año anterior con los que aún no se ha seguido (v0.233.0) */
  deAntes: number
  alSeguir: () => void
  alAnadir: () => void
  alPasarAlPlan: (r: RatoSuelto) => void
  alQuitar: (r: RatoSuelto) => void
  abrirFicha: (r: RatoSuelto) => (() => void) | undefined
  /** Solo en los de fuera: las de la app se cuentan solas */
  ponerJugadas: (r: RatoSuelto) => ((horas: number | undefined) => void) | undefined
}

export function RatosSueltos({ ratos, ano, pasado, esEste, caratulas, deAntes, alSeguir, alAnadir, alPasarAlPlan, alQuitar, abrirFicha, ponerJugadas }: Props) {
  const [abierto, setAbierto] = useState<string | null>(null)
  if (pasado && !ratos.length) return null
  const total = ratos.reduce((n, r) => n + r.ano, 0)
  const r = ratos.find((x) => x.p.clave === abierto)
  const ficha = r && abrirFicha(r)
  const poner = r && ponerJugadas(r)
  const cerrar = (y: () => void) => () => {
    setAbierto(null)
    y()
  }
  return (
    <section className="mb-5" data-testid="ratos-sueltos">
      <div className="cabecera-grupo flex items-baseline justify-between">
        <span>Ratos sueltos</span>
        {total > 0 && <span className="normal-case tabular-nums">{h(total)}</span>}
      </div>
      <div className="lista">
        {ratos.map((x) => (
          <div key={x.p.clave}>
            <button className="flex w-full items-center gap-3 px-4 py-2 text-left active:bg-zinc-100 dark:active:bg-zinc-800" data-testid="fila-rato" onClick={() => setAbierto(x.p.clave)}>
              <Caratula sistema={x.p.sistema} plataforma={x.p.plataforma} imagen={caratulas.get(x.p.id)} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 texto-16 leading-tight">{x.p.nombre}</span>
                <span className="mt-0.5 block texto-12 leading-snug text-zinc-500">{`${lugarDe(x.p)}${esEste && x.mes > 0 ? `, ${h(x.mes)} este mes` : ''}`}</span>
              </span>
              <span className="shrink-0 texto-15 font-semibold tabular-nums">{x.ano > 0 ? h(x.ano) : <span className="font-normal text-zinc-500">Sin jugar</span>}</span>
            </button>
            {!pasado && <div className="separador" />}
          </div>
        ))}
        {!pasado && deAntes > 0 && (
          <>
            <button className="fila gap-2 text-acento dark:text-acento-oscuro" onClick={alSeguir}>
              <History size={20} aria-hidden />
              {deAntes === 1 ? `Seguir con el de ${ano - 1}` : `Seguir con los ${deAntes} de ${ano - 1}`}
            </button>
            <div className="separador" />
          </>
        )}
        {!pasado && (
          <button className="fila gap-2 text-acento dark:text-acento-oscuro" onClick={alAnadir}>
            <Plus size={20} aria-hidden />
            Añadir a ratos sueltos
          </button>
        )}
      </div>
      <p className="pie-grupo">{ratos.length ? `${plural(ratos.length, 'juego', 'juegos')} para jugar de vez en cuando. Suman lo que juegas en ${ano}, pero no gastan horas del plan.` : 'Para los juegos a los que echas un rato de vez en cuando, como los de carreras. Suman lo que juegas, pero no entran en los meses ni gastan horas del plan.'}</p>

      <Hoja abierta={!!r} alCerrar={() => setAbierto(null)} titulo={r?.p.nombre}>
        {r && (
          <div className="pb-2" data-testid="editor-rato" key={r.p.clave}>
            <p className="px-1 texto-15 text-zinc-600 dark:text-zinc-400">
              {r.ano > 0 ? `Llevas ${h(r.ano)} en ${ano}${r.total > r.ano + 0.05 ? ` y ${h(r.total)} en total` : ''}.` : r.total > 0 ? `Llevas ${h(r.total)} en total, y nada aún en ${ano}.` : 'Aún no lo has jugado.'}
            </p>
            {poner && <HorasJugadas valor={r.total} pie="Son las mismas de su ficha: en ratos sueltos cuentan las que pongas desde que lo añadiste." alPoner={poner} />}
            <div className="lista mt-5">
              {ficha && (
                <>
                  <button className="fila" onClick={cerrar(ficha)}>
                    <span className="flex-1 text-acento dark:text-acento-oscuro">Ver su ficha</span>
                    <ChevronRight size={18} className="text-zinc-400" />
                  </button>
                  <div className="separador" />
                </>
              )}
              {!pasado && (
                <>
                  <button className="fila text-acento dark:text-acento-oscuro" onClick={cerrar(() => alPasarAlPlan(r))}>
                    Pasarlo al plan de {ano}
                  </button>
                  <div className="separador" />
                </>
              )}
              <button className="fila text-red-600 dark:text-red-500" onClick={cerrar(() => alQuitar(r))}>
                Quitar de ratos sueltos
              </button>
            </div>
          </div>
        )}
      </Hoja>
    </section>
  )
}
