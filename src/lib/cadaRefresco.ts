/**
 * Llamar a `paso` en cada refresco de la pantalla y, si no llega ninguno en 50 ms, igual (v0.230.0). Con la página quieta,
 * Safari puede dejar de pedirlos y una pulsación corta del mando se perdía. Devuelve cómo pararlo.
 */
export function cadaRefresco(paso: () => void): () => void {
  let peticion = 0
  let espera = 0
  const siguiente = () => {
    peticion = requestAnimationFrame(uno)
    espera = window.setTimeout(uno, 50)
  }
  const parar = () => {
    cancelAnimationFrame(peticion)
    clearTimeout(espera)
  }
  const uno = () => {
    parar()
    // Antes que `paso`, por si es él quien lo para
    siguiente()
    paso()
  }
  siguiente()
  return parar
}
