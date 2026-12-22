/** La captura de un estado guardado, para reconocerlo en una lista */
import { useEffect, useState } from 'react'
import type { ResumenEstado } from '../lib/almacen'

export function CapturaEstado({ estado }: { estado?: ResumenEstado }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!estado?.captura) {
      setUrl(null)
      return
    }
    const u = URL.createObjectURL(new Blob([estado.captura], { type: 'image/png' }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [estado])
  return (
    <span className="grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-md bg-zinc-200 dark:bg-zinc-800">
      {url && <img src={url} alt="" className="h-full w-full object-cover [image-rendering:pixelated]" />}
    </span>
  )
}
