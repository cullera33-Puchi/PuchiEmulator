//go:build app

package main

import (
	"testing"
	"time"
)

// Lo que se le pregunta a Windows para los ajustes recomendados, y lo que se le cambia mientras se juega, que tiene que volver
func TestMedidasDeWindows(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	s := situacion()
	t.Logf("situación: %+v", s)
	if s.Alto < 480 || s.Hz < 0 {
		t.Fatalf("%+v", s)
	}
	mide, cerrar := medirGrafica()
	defer cerrar()
	for range 3 {
		time.Sleep(1100 * time.Millisecond)
		n, hay := mide()
		t.Logf("gráfica: %d %v", n, hay)
		if n < 0 || n > 100 {
			t.Fatal(n)
		}
	}
	vuelve := ponerRefresco(60)
	t.Logf("a 60: %+v", situacion())
	vuelve()
	if d := situacion(); d.Hz != s.Hz || d.Alto != s.Alto {
		t.Fatalf("la pantalla no ha vuelto: %+v", d)
	}
	ponerRendimiento()
	volverRendimiento()
}
