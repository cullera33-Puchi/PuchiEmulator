//go:build !windows

package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
)

// En las pruebas de Linux, el mando y el teclado son dos ficheros
func botonesDelMando() uint32 {
	b, _ := os.ReadFile(filepath.Join(carpetaPropia(), "mando-prueba.txt"))
	n, _ := strconv.Atoi(strings.TrimSpace(string(b)))
	return uint32(n)
}

func pulsarTecla(vk uint16) {
	anotarPrueba(strconv.Itoa(int(vk)))
}

// La palanca es otro fichero («x y»), y el ratón se apunta con las teclas
func palancaDerecha() (x, y float64) {
	b, _ := os.ReadFile(filepath.Join(carpetaPropia(), "palanca-prueba.txt"))
	fmt.Sscan(string(b), &x, &y)
	return
}

func anotarPrueba(s string) {
	if f, err := os.OpenFile(filepath.Join(carpetaPropia(), "teclas-prueba.txt"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
		f.WriteString(s + "\n")
		f.Close()
	}
}

func anchoDe(int) float64 { return 16. / 9 }
func moverRaton(_ int, x, y float64, toca bool) {
	anotarPrueba(fmt.Sprintf("raton %.2f %.2f %v", x, y, toca))
}
func estaDelante(int) bool { return true }
func soltarRaton()         {}
func cambiarPantallaCemu() { anotarPrueba("pantalla del mando") }

func traerApp(bool) bool { return true }
func soltarApp()         {}
func traerDelante(int)   {}
func congelar(pid int, si bool) {
	anotarPrueba(fmt.Sprintf("parado %v", si))
}
func exeDe(pid int) string {
	r, _ := os.Readlink(fmt.Sprintf("/proc/%d/exe", pid))
	return r
}
func pedirCierre(pid int) bool { return syscall.Kill(pid, syscall.SIGTERM) == nil }
func hayVentana(int) bool      { return true }
