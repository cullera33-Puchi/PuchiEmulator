//go:build !windows

package main

import (
	"encoding/json"
	"os"
)

// situacion: en las pruebas, la que diga su fichero
func situacion() Situacion {
	s := Situacion{Alto: 1080, Hz: 120, Enchufada: true, Bateria: 80}
	if b, err := os.ReadFile(propio("situacion-prueba.json")); err == nil {
		json.Unmarshal(b, &s)
	}
	return s
}
func medirGrafica() (func() (int, bool), func()) {
	return func() (int, bool) { return 0, false }, func() {}
}
func ponerRefresco(hz int) func() {
	anotar("Pantalla a %d", hz)
	return func() { anotar("Pantalla como estaba") }
}
func ponerRendimiento()  { anotar("Máximo rendimiento") }
func volverRendimiento() {}

// faltaVisual: en las pruebas, un fichero dice que no está
func faltaVisual() bool { return hay(propio("sin-visual-prueba.txt")) }
func ponerVisual() error {
	borrarPropio("sin-visual-prueba.txt")
	return nil
}
