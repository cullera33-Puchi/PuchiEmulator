//go:build app

package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// retroDeMentira escribe «Prueba.state» cada vez que le llega su tecla, como RetroArch; con `sordo`, no se entera de las primeras
func retroDeMentira(t *testing.T, e *Emulador, sordo int) func() {
	para, hecho := make(chan struct{}), make(chan struct{})
	teclas := filepath.Join(carpetaPropia(), "teclas-prueba.txt")
	os.MkdirAll(carpetaPropia(), 0o755)
	os.Remove(teclas)
	go func() {
		defer close(hecho)
		vistas := 0
		for {
			select {
			case <-para:
				return
			case <-time.After(5 * time.Millisecond):
			}
			b, _ := os.ReadFile(teclas)
			for n := len(b) / 4; vistas < n; {
				if vistas++; vistas > sordo && string(b[:4]) == "113\n" {
					escribir(filepath.Join(e.Datos, "states", "Prueba.state"), []byte("el momento"))
				}
			}
		}
	}()
	return func() { close(para); <-hecho }
}

func TestElMomentoNoTocaLosGuardadosRapidos(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	for _, sordo := range []int{0, 1} {
		e := &Emulador{Clave: "retroarch", Datos: t.TempDir()}
		suyo, otro := filepath.Join(e.Datos, "states", "Prueba.state"), filepath.Join(e.Datos, "states", "nucleo", "Otro.state")
		bien(t, escribir(suyo, []byte("el del usuario")))
		bien(t, escribir(otro, []byte("otro suyo")))
		fin := retroDeMentira(t, e, sordo)
		f := guardarMomento(e)
		fin()
		if f != suyo+"10" {
			t.Fatalf("momento en %q", f)
		}
		for ruta, vale := range map[string]string{suyo: "el del usuario", otro: "otro suyo", f: "el momento"} {
			if b, _ := os.ReadFile(ruta); string(b) != vale {
				t.Fatalf("%s: %q", ruta, b)
			}
		}
	}
}

func TestLosRapidosVuelvenSiSeCortoAMedias(t *testing.T) {
	e := &Emulador{Clave: "retroarch", Datos: t.TempDir()}
	f := filepath.Join(e.Datos, "states", "Prueba.state")
	bien(t, escribir(f+aparte, []byte("el del usuario")))
	bien(t, escribir(f, []byte("el momento")))
	devolverRapidos(e)
	if b, _ := os.ReadFile(f); string(b) != "el del usuario" || hay(f+aparte) {
		t.Fatalf("%q", b)
	}
}
