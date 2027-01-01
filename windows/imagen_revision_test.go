package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Si un fichero de ajustes no se puede devolver, lo de antes sigue apuntado y no se abre otro juego encima
func TestAjustesSinDevolver(t *testing.T) {
	d := ordenador(t)
	a, b := filepath.Join(d, "a", "uno.ini"), filepath.Join(d, "dos.ini")
	// Una carpeta con el nombre del fichero: no se puede escribir
	bien(t, os.MkdirAll(filepath.Join(a, "x"), 0o755))
	bien(t, escribir(b, []byte("cambiado")))
	bien(t, guardarJSON(sinVolver, map[string][]byte{a: []byte("bueno"), b: []byte("bueno")}))
	if err := volverImagen(); err == nil || !strings.Contains(err.Error(), "uno.ini") {
		t.Fatal(err)
	}
	if x, _ := os.ReadFile(b); string(x) != "bueno" {
		t.Fatal("el otro no se ha devuelto", string(x))
	}
	if _, err := ponerJuego(&Emulador{}, Imagen{}, Botones{}); err == nil {
		t.Fatal("se ha abierto encima")
	}
	bien(t, os.RemoveAll(a))
	bien(t, volverImagen())
	if x, _ := os.ReadFile(a); string(x) != "bueno" || hay(filepath.Join(carpetaPropia(), sinVolver)) {
		t.Fatal("no ha vuelto", string(x))
	}
	// Uno que no se entiende no se tira
	bien(t, escribir(filepath.Join(carpetaPropia(), sinVolver), []byte("{a medias")))
	bien(t, volverImagen())
	if !hay(filepath.Join(carpetaPropia(), sinVolver+".roto")) {
		t.Fatal("se ha perdido")
	}
}
