import type { ButtonHTMLAttributes } from 'react'
import { usePulsacionLarga } from './gestos'

/** Un botón con otra acción al mantenerlo pulsado (v0.86.0) */
export function BotonLargo({ alMantener, onClick, className, ...resto }: { alMantener: () => void } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const { fueLarga, ...gestos } = usePulsacionLarga(alMantener)
  return (
    <button
      {...resto}
      {...gestos}
      className={`${className ?? ''} touch-manipulation`}
      onClick={(e) => {
        if (!fueLarga()) onClick?.(e)
      }}
    />
  )
}
