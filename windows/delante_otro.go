//go:build !windows

package main

import (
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
	if f, err := os.OpenFile(filepath.Join(carpetaPropia(), "teclas-prueba.txt"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
		f.WriteString(strconv.Itoa(int(vk)) + "\n")
		f.Close()
	}
}

func traerApp(bool) bool  { return true }
func soltarApp()          {}
func traerDelante(int)    {}
func congelar(int, bool)  {}
func pedirCierre(pid int) { syscall.Kill(pid, syscall.SIGTERM) }
func hayVentana(int) bool { return true }
