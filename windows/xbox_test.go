//go:build app

package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestXboxEnEspanol(t *testing.T) {
	d := t.TempDir()
	e, f := &Emulador{Exe: filepath.Join(d, "xenia_canary.exe")}, filepath.Join(d, "xconfig.settings")
	enEspanol(e)
	b := make([]byte, 6000)
	b[2325], b[2342] = 1, 103
	bien(t, escribir(f, b))
	enEspanol(e)
	if x, _ := os.ReadFile(f); x[2325] != 5 || len(x) != 6000 {
		t.Fatal(x[2322:2326])
	}
	// Lo que ha elegido el usuario, o un fichero con otra forma, no se toca
	b[2325] = 4
	bien(t, escribir(f, b))
	enEspanol(e)
	if x, _ := os.ReadFile(f); x[2325] != 4 {
		t.Fatal("ha cambiado el francés")
	}
}
