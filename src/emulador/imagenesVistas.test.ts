import { describe, expect, it } from 'vitest'
import { VistasHilo, VistasPagina } from './imagenesVistas'

describe('imágenes recibidas, por la memoria compartida (v0.138.0)', () => {
  it('el hilo cuenta las nuevas y la página solo avisa si se lo ha pedido', () => {
    const pagina = VistasPagina.crear()!
    // Hasta que el hilo tiene la memoria, un mensaje por imagen
    expect(pagina.sumar()).toBe(true)
    expect(pagina.sumar()).toBe(true)
    const hilo = new VistasHilo(pagina.memoria)
    // Las de antes de abrir este juego no cuentan
    expect(hilo.nuevas()).toBe(0)
    expect(pagina.sumar()).toBe(false)
    expect(pagina.sumar()).toBe(false)
    expect(hilo.nuevas()).toBe(2)
    expect(hilo.nuevas()).toBe(0)
    hilo.pedirAviso()
    expect(pagina.sumar()).toBe(true)
    expect(pagina.sumar()).toBe(false)
    expect(hilo.nuevas()).toBe(2)
  })
})
