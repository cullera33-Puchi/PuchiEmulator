package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestRecordarExes(t *testing.T) {
	defer func() { exes.activo = false; olvidarExes() }()
	recordarExes()
	olvidarExes()
	d := t.TempDir()
	pon := func(n string) { bien(t, escribir(filepath.Join(d, n), []byte("x"))) }
	pon("uno/pcsx2-qt.exe")
	busca := func() map[string]string { return buscarExes([]string{d}) }
	if r := busca(); r["pcsx2"] == "" || r["dolphin"] != "" {
		t.Fatal(r)
	}
	// Uno puesto a mano: no se ve al momento, y sí cuando toca mirar, sin esperar
	pon("dos/dolphin.exe")
	if busca()["dolphin"] != "" {
		t.Fatal("ha mirado otra vez")
	}
	exes.Lock()
	exes.cuando = time.Now().Add(-time.Hour)
	exes.Unlock()
	for i := 0; busca()["dolphin"] == ""; i++ {
		if i > 200 {
			t.Fatal("no aparece")
		}
		time.Sleep(5 * time.Millisecond)
	}
	// Uno movido se busca al momento
	bien(t, os.Rename(filepath.Join(d, "uno"), filepath.Join(d, "otra")))
	if r := busca()["pcsx2"]; r != filepath.Join(d, "otra") {
		t.Fatal(r)
	}
	// Y otra lista de carpetas es otra búsqueda
	if r := buscarExes([]string{t.TempDir()}); len(r) != 0 {
		t.Fatal(r)
	}
}
