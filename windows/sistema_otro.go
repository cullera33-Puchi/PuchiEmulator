//go:build !windows

// Para las pruebas en Linux: lo que en Windows sale del registro y del sistema, aquí sale de variables
package main

import (
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

func documentosDeWindows() string { return "" }
func rutaDolphin() string         { return "" }

func unidades() []string {
	if u := os.Getenv("PUCHI_UNIDAD"); u != "" {
		return []string{u}
	}
	return nil
}

func listaProcesos() (map[string]bool, error) {
	r := map[string]bool{}
	b, _ := os.ReadFile(filepath.Join(carpetaPropia(), "procesos-prueba.txt"))
	for _, l := range strings.Fields(string(b)) {
		r[l] = true
	}
	return r, nil
}

func rutaDeJunto(resto string) string { return "/" + resto }

func abrirVentana(url string) error {
	return os.WriteFile(filepath.Join(carpetaPropia(), "ventana-prueba.txt"), []byte(url), 0o644)
}
func abrirEnExplorador(string) error          { return nil }
func elegirCarpeta(string) (string, error)    { return os.Getenv("PUCHI_ELEGIDA"), nil }
func ponerAlInicio(bool) error                { return nil }
func instalarEnWindows(exe string) error      { return nil }
func desinstalarDeWindows() error             { return nil }
func lanzar(exe string, args ...string) error { return exec.Command(exe, args...).Start() }

// soloUno: el permiso para trabajar, que tiene un solo programa a la vez y se suelta al cerrarse
func soloUno() (io.Closer, error) {
	os.MkdirAll(carpetaPropia(), 0o755)
	f, err := os.OpenFile(filepath.Join(carpetaPropia(), "en-uso"), os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		f.Close()
		return nil, err
	}
	return f, nil
}

func avisoGrave(titulo, texto string) { os.Stderr.WriteString(titulo + ": " + texto + "\n") }
