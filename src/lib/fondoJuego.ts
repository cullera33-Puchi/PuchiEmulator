import { useEffect, useState } from 'react'
import { leerCapturas } from './capturas'

/** La captura de la partida, si la app la tiene; si no, la carátula, que va desenfocada */
export function useFondo(id: string | undefined, caratula: string | undefined): { url: string; captura: boolean } | null {
  const [f, setF] = useState<{ id: string; url: string } | null>(null)
  useEffect(() => {
    if (!id) return
    let vivo = true
    let url = ''
    // Al pasar deprisa por la fila no se lee la de cada juego
    const t = setTimeout(
      () =>
        void leerCapturas(id).then(
          (c) => {
            const b = c?.partida ?? c?.titulo
            if (!vivo || !b) return
            url = URL.createObjectURL(b)
            setF({ id, url })
          },
          () => undefined,
        ),
      120,
    )
    return () => {
      vivo = false
      clearTimeout(t)
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])
  if (f && f.id === id) return { url: f.url, captura: true }
  return caratula ? { url: caratula, captura: false } : null
}
