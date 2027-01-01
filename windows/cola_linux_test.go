//go:build app

package main

import (
	"os"
	"syscall"
)

var cola *os.File

// hacerCola: un fichero que se abre y no da nada, como uno de iCloud sin conexión
func hacerCola(f string) error {
	if err := syscall.Mkfifo(f, 0o600); err != nil {
		return err
	}
	var err error
	cola, err = os.OpenFile(f, os.O_RDWR, 0)
	return err
}
