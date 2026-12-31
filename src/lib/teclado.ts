/**
 * El teclado del iPhone con una hoja abierta (v0.202.0). Sale por encima de la página sin cambiarle el alto y, si el campo que se
 * toca queda debajo, iOS empuja la pantalla entera para enseñarlo; con las hojas, que van fijas, la empujaba dos veces y el campo
 * se iba por arriba. Aquí la hoja se encoge por encima del teclado en cuanto se toca el campo, y el campo ya se ve: no hay nada que
 * empujar. Lo que aun así se haya movido, vuelve a su sitio.
 */
const CLAVE = 'puchiemulator-teclado'
/** Entre el campo y el teclado o el borde de arriba de la hoja */
const AIRE = 16
const SIN_TECLADO = /^(range|file|checkbox|radio|button|submit|color|date|time|month|week|datetime-local)$/

export function conTeclado(e: EventTarget | null): e is HTMLElement {
  if (!(e instanceof HTMLElement)) return false
  return e instanceof HTMLTextAreaElement || e.isContentEditable || (e instanceof HTMLInputElement && !SIN_TECLADO.test(e.type))
}

/** Lo que tapa el teclado: el de la última vez con el iPhone así puesto; la primera, lo normal en un iPhone */
export function altoSupuesto(ancho: number, alto: number, guardado: string | null): number {
  const de = alto > ancho ? 'v' : 'h'
  try {
    const n = Number((JSON.parse(guardado ?? '{}') as Record<string, number>)[de])
    if (n > 100 && n < alto * 0.8) return n
  } catch {
    // Lo guardado no vale: lo normal
  }
  return Math.round(alto * (de === 'v' ? 0.42 : 0.6))
}

/** Cuánto hay que desplazar lo de dentro de la hoja para que el campo se vea entero; si no cabe, manda su principio */
export function desplazarHasta(campo: { top: number; bottom: number }, hueco: { top: number; bottom: number }): number {
  const [arriba, abajo] = [hueco.top + AIRE, hueco.bottom - AIRE]
  if (campo.top < arriba || campo.bottom - campo.top > abajo - arriba) return campo.top - arriba
  return Math.max(0, campo.bottom - abajo)
}

/** Con la hoja abierta. Devuelve cómo dejarlo */
export function seguirTeclado(capa: HTMLElement, hoja: HTMLElement): () => void {
  const vista = window.visualViewport
  if (!vista) return () => undefined
  let relojes: number[] = []
  const luego = (ms: number, f: () => void) => void relojes.push(window.setTimeout(f, ms))
  const parar = () => {
    relojes.forEach((r) => window.clearTimeout(r))
    relojes = []
  }
  const tapado = () => Math.max(0, Math.round(window.innerHeight - vista.height))
  const poner = (alto: number) => {
    if (alto > 0) capa.style.setProperty('--teclado', `${alto}px`)
    else capa.style.removeProperty('--teclado')
    capa.classList.toggle('con-teclado', alto > 0)
  }
  const enSuSitio = () => {
    if (vista.offsetTop > 0 || window.scrollY > 0) window.scrollTo(0, 0)
  }
  const enVista = () => {
    const campo = document.activeElement
    if (conTeclado(campo) && hoja.contains(campo)) hoja.scrollTop += desplazarHasta(campo.getBoundingClientRect(), hoja.getBoundingClientRect())
  }
  const recolocar = () => {
    const alto = tapado()
    const campo = document.activeElement
    if (alto <= 100 && !conTeclado(campo)) {
      // Safari no avisa con `focusout` si el campo se ha quitado de la página: la hoja se quedaba levantada (v0.214.0)
      parar()
      poner(0)
    } else if (alto > 100 && conTeclado(campo) && hoja.contains(campo)) {
      poner(alto)
      enVista()
      try {
        const antes = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Record<string, number>
        localStorage.setItem(CLAVE, JSON.stringify({ ...antes, [window.innerHeight > window.innerWidth ? 'v' : 'h']: alto }))
      } catch {
        // Sin sitio para guardarlo: la próxima vez se vuelve a suponer
      }
    }
    enSuSitio()
  }
  const alEntrar = (e: FocusEvent) => {
    if (!conTeclado(e.target)) return
    parar()
    // Antes de que salga: iOS decide si tiene que empujar la pantalla con lo que hay ahora
    if (navigator.maxTouchPoints > 0 && tapado() < 100) poner(altoSupuesto(window.innerWidth, window.innerHeight, localStorage.getItem(CLAVE)))
    enVista()
    for (const ms of [60, 200, 400]) luego(ms, enSuSitio)
    // Con un teclado de verdad conectado no sale ninguno: la hoja, como estaba
    luego(1000, () => (tapado() < 100 ? poner(0) : recolocar()))
  }
  const alSalir = () => {
    // De un campo a otro, el teclado se queda
    luego(120, () => {
      if (conTeclado(document.activeElement)) return
      parar()
      poner(0)
      enSuSitio()
    })
  }
  hoja.addEventListener('focusin', alEntrar)
  hoja.addEventListener('focusout', alSalir)
  vista.addEventListener('resize', recolocar)
  vista.addEventListener('scroll', enSuSitio)
  // Un campo con el foco desde que se abre (autoFocus)
  if (conTeclado(document.activeElement) && hoja.contains(document.activeElement)) alEntrar({ target: document.activeElement } as unknown as FocusEvent)
  return () => {
    parar()
    hoja.removeEventListener('focusin', alEntrar)
    hoja.removeEventListener('focusout', alSalir)
    vista.removeEventListener('resize', recolocar)
    vista.removeEventListener('scroll', enSuSitio)
    enSuSitio()
  }
}
