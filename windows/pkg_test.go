//go:build app

package main

import (
	"path/filepath"
	"testing"
)

// Un paquete cuya instalación se corta se vuelve a instalar; uno entero, no
func TestPkgAMedias(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	defer func(f func(*Emulador, string) error) { instalarPkg = f }(instalarPkg)
	e, d := &Emulador{Clave: "rpcs3", Datos: t.TempDir()}, t.TempDir()
	b := make([]byte, 0x100)
	copy(b, "\x7fPKG")
	copy(b[0x30:], "EP0001-NPEB00001_00-PRUEBA0000000000")
	f, x := filepath.Join(d, "juego.pkg"), filepath.Join(discoDuroPs3(e, "NPEB00001"), "USRDIR", "EBOOT.BIN")
	bien(t, escribir(f, b))
	veces, corta := 0, true
	instalarPkg = func(*Emulador, string) error {
		veces++
		bien(t, escribir(x, []byte("x")))
		if corta {
			panic("se va la luz")
		}
		return nil
	}
	func() {
		defer func() { recover() }()
		ponerPkg(e, f)
	}()
	corta = false
	for range 2 {
		if a, err := ponerPkg(e, f); err != nil || a != x {
			t.Fatal(a, err)
		}
	}
	if veces != 2 {
		t.Fatalf("instalado %d veces", veces)
	}
}
