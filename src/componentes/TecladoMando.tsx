/**
 * Un teclado para escribir con el mando (v0.222.0), solo en el ordenador: en la ROG Ally no hay otro a mano. Sale al aceptar en un campo de
 * texto. Con un teclado de verdad se escribe en el campo, como siempre.
 */
import { useEffect, useRef, useState } from 'react'
import { ArrowBigUp, Check, CornerDownLeft, Delete, Space } from 'lucide-react'
import { CAMPO_TEXTO } from '../lib/navegarMando'
import { Hoja } from './Interfaz'

const LETRAS = ['1234567890', 'qwertyuiop', 'asdfghjklñ', 'zxcvbnmáéí', 'óúü¿?¡!.,-']

type Campo = HTMLInputElement | HTMLTextAreaElement

/** Cambia el texto de un campo de React: por su propio «value» no se entera */
function escribir(campo: Campo, texto: string) {
  const proto = campo instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(campo, texto)
  campo.dispatchEvent(new Event('input', { bubbles: true }))
}

export function TecladoMando() {
  const campo = useRef<Campo | null>(null)
  const [texto, setTexto] = useState<string | null>(null)
  const [mayusculas, setMayusculas] = useState(false)
  useEffect(() => {
    const alTocar = (e: MouseEvent) => {
      const c = e.target as Element
      // Solo lo que pulsa el mando: un clic de verdad no abre nada
      if (e.isTrusted || !c.matches?.(CAMPO_TEXTO)) return
      campo.current = c as Campo
      setTexto(fecha() ? (c as Campo).value.split('-').reverse().join('/') : (c as Campo).value)
      setMayusculas(!(c as Campo).value)
    }
    document.addEventListener('click', alTocar)
    return () => document.removeEventListener('click', alTocar)
  }, [])
  const fecha = () => campo.current instanceof HTMLInputElement && campo.current.type === 'date'
  const poner = (t: string) => {
    const c = campo.current
    if (!c?.isConnected) return setTexto(null)
    // Una fecha a medias no vale: se pone entera al acabar
    if (fecha()) return setTexto(t)
    const tope = c.maxLength > 0 ? t.slice(0, c.maxLength) : t
    escribir(c, tope)
    setTexto(tope)
  }
  const teclear = (l: string) => {
    poner((texto ?? '') + (mayusculas ? l.toLocaleUpperCase('es') : l))
    setMayusculas(false)
  }
  const acabar = (listo = false) => {
    const c = campo.current
    setTexto(null)
    if (!c) return
    if (fecha()) {
      const m = /^(\d{1,2})\D(\d{1,2})\D(\d{4})$/.exec((texto ?? '').trim())
      const t = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''
      if (listo && m && (!(c as HTMLInputElement).max || t <= (c as HTMLInputElement).max)) escribir(c, t)
    }
    c.dispatchEvent(new Event('change', { bubbles: true }))
    // Un buscador no hace nada hasta que se envía
    if (listo && c.enterKeyHint === 'search') c.form?.requestSubmit()
  }
  const tecla = 'grid h-11 place-items-center rounded-lg bg-white texto-17 dark:bg-zinc-800'
  return (
    <Hoja abierta={texto !== null} alCerrar={() => acabar()} titulo={campo.current?.getAttribute('aria-label') ?? campo.current?.placeholder ?? 'Escribir'} ancha>
      <p className="mb-3 min-h-11 rounded-xl bg-white px-4 py-2.5 texto-17 break-words whitespace-pre-wrap dark:bg-zinc-800" aria-live="polite" data-testid="texto-teclado">
        {texto}
        <span className="text-acento dark:text-acento-oscuro">|</span>
      </p>
      <div className="grid gap-1.5" data-testid="teclado-mando">
        {LETRAS.map((f, y) => (
          <div key={f} className="grid grid-cols-10 gap-1.5">
            {[...f].map((l) => (
              <button key={l} className={tecla} {...(y === 1 && l === 'q' ? { 'data-foco-inicial': '' } : {})} onClick={() => teclear(l)}>
                {mayusculas ? l.toLocaleUpperCase('es') : l}
              </button>
            ))}
          </div>
        ))}
        <div className="grid grid-cols-5 gap-1.5">
          <button className={`${tecla} ${mayusculas ? 'text-acento dark:text-acento-oscuro' : ''}`} aria-label="Mayúsculas" onClick={() => setMayusculas(!mayusculas)}>
            <ArrowBigUp size={22} />
          </button>
          <button className={tecla} aria-label="Espacio" onClick={() => teclear(' ')}>
            <Space size={22} />
          </button>
          <button className={tecla} aria-label="Borrar" onClick={() => poner([...(texto ?? '')].slice(0, -1).join(''))}>
            <Delete size={22} />
          </button>
          <button className={`${tecla} disabled:opacity-40`} aria-label="Otra línea" disabled={!(campo.current instanceof HTMLTextAreaElement)} onClick={() => teclear('\n')}>
            <CornerDownLeft size={22} />
          </button>
          <button className="grid h-11 place-items-center rounded-lg bg-acento text-white dark:bg-acento-oscuro" aria-label="Listo" onClick={() => acabar(true)}>
            <Check size={22} />
          </button>
        </div>
      </div>
    </Hoja>
  )
}
