import type { ReactNode } from 'react'
import { EN_ORDENADOR } from '../lib/ordenador'

/** Un enlace a la web. En el ordenador, solo el texto: abriría otra ventana de Edge, y con el mando no habría forma de volver (v0.233.0) */
export const Enlace = ({ href, className, children }: { href: string; className: string; children: ReactNode }) =>
  EN_ORDENADOR ? (
    <div className={className}>{children}</div>
  ) : (
    <a className={className} href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
