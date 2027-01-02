//go:build !windows

package main

import (
	"os"
	"strings"
	"testing"
)

// Un juego parado con el menú: una vez, y otra vez en marcha aunque el programa se haya caído
func TestParado(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	os.MkdirAll(carpetaPropia(), 0o755)
	yo := os.Getpid()
	veces := func(si string) int {
		b, _ := os.ReadFile(carpetaPropia() + "/teclas-prueba.txt")
		return strings.Count(string(b), "parado "+si)
	}
	dormirJuego(yo)
	dormirJuego(yo)
	if veces("true") != 1 {
		t.Fatal(veces("true"))
	}
	seguirJuego()
	seguirJuego()
	if veces("false") != 1 {
		t.Fatal(veces("false"))
	}
	// Se cae con el menú abierto
	dormirJuego(yo)
	seguirElDeAntes()
	if veces("false") != 2 {
		t.Fatal(veces("false"))
	}
	seguirElDeAntes()
	// Otro programa con el mismo número no se toca
	guardarJSON(ficheroParado, Parado{yo, "otro.exe"})
	seguirElDeAntes()
	if veces("false") != 2 {
		t.Fatal(veces("false"))
	}
	parado.p = Parado{}
}
