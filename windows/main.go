// PuchiSincro: las partidas de los emuladores de este ordenador y las de PuchiEmulator en el iPhone, siempre al día por
// iCloud Drive, y una copia de seguridad de todas. Un solo programa que se queda en segundo plano y enseña su pantalla en
// una ventana de Edge. Ver README.md.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// version la pone la compilación
var version = "prueba"

func main() {
	args := os.Args[1:]
	if slices.Contains(args, "version") {
		fmt.Println(version)
		return
	}
	if len(args) > 0 && args[0] == argMandoWii {
		procesoMandoWii(args[1:])
		return
	}
	enFondo := slices.Contains(args, "fondo")
	// Desde «Aplicaciones instaladas» de Windows
	if slices.Contains(args, "quitar") {
		// El que está abierto acaba lo que tenga a medias: borrarlo en marcha lo dejaría puesto y sin forma de quitarlo
		p := turno(false)
		if p == nil {
			return
		}
		p.Close()
		if err := desinstalarDeWindows(); err != nil {
			avisoGrave(producto, "No se ha podido quitar: "+err.Error())
		}
		return
	}
	permiso := turno(enFondo)
	if permiso == nil {
		return
	}
	defer permiso.Close()
	// Una versión nueva, recién bajada por la de antes: se instala y sigue la instalada
	if slices.Contains(args, "actualizar") && !instalado() {
		err := instalar()
		if err != nil {
			// Se sigue con la de antes, que es quien lo dice: aquí solo saldría una ventana de Windows
			anotar("Sin actualizar: %v", err)
			escribir(filepath.Join(carpetaPropia(), sinActualizar), []byte(err.Error()))
		}
		if e := lanzar(rutaInstalado()); e != nil {
			avisoGrave(producto, "No se ha podido actualizar: "+errors.Join(err, e).Error())
		}
		return
	}
	if err := servir(!enFondo); err != nil {
		anotar("No se pudo empezar: %v", err)
		avisoGrave(producto, "No se ha podido abrir: "+err.Error())
		os.Exit(1)
	}
}

// turno espera a ser el único programa que trabaja, o da nil si ya hay otro que se encarga. Dos a la vez se pisarían
func turno(enFondo bool) io.Closer {
	for i := 0; i < 600; i++ {
		if p, err := soloUno(); err == nil {
			return p
		}
		if otro := servidorEnMarcha(); otro != nil {
			if enFondo {
				return nil
			}
			// Ya hay uno en marcha: que enseñe su ventana. Uno recién bajado, de otra versión, pide paso para instalarse
			if !slices.Contains(os.Args[1:], "quitar") && (otro.Producto == producto || otro.Producto == "" && laApp == nil) && (instalado() || otro.Version == version) && otro.pedir("ventana") == nil {
				return nil
			}
			if err := otro.pedir("cerrar"); err != nil && strings.Contains(err.Error(), conJuego) {
				avisoGrave(producto, conJuego)
				return nil
			}
		}
		// El que se va puede estar acabando una copia
		time.Sleep(200 * time.Millisecond)
	}
	avisoGrave(producto, "El programa que ya estaba abierto no termina. Reinicia el ordenador y vuelve a abrirlo.")
	return nil
}

// sinActualizar: por qué no se pudo la última vez, para que lo enseñe la app
const sinActualizar = "sin-actualizar.txt"

func rutaInstalado() string {
	return filepath.Join(env("LOCALAPPDATA"), "Programs", producto, producto+".exe")
}

// instalado: si este es el programa instalado y no el que se acaba de bajar
func instalado() bool {
	yo, err := os.Executable()
	if err != nil {
		return false
	}
	a, e1 := os.Stat(yo)
	b, e2 := os.Stat(rutaInstalado())
	return e1 == nil && e2 == nil && os.SameFile(a, b)
}

// instalar copia el programa a su sitio, crea los accesos y lo abre desde allí
func instalar() error {
	yo, err := os.Executable()
	if err != nil {
		return err
	}
	destino := rutaInstalado()
	if !instalado() {
		b, err := os.ReadFile(yo)
		if err != nil {
			return err
		}
		// Windows no deja escribir encima de un programa abierto, pero sí cambiarle el nombre
		os.Remove(destino + ".viejo")
		if hay(destino) {
			if err := os.Rename(destino, destino+".viejo"); err != nil {
				return err
			}
		}
		if err := escribir(destino, b); err != nil {
			os.Rename(destino+".viejo", destino)
			return err
		}
		os.Chmod(destino, 0o755)
	}
	if err := instalarEnWindows(destino); err != nil {
		return err
	}
	if laApp != nil {
		quitarPuchiSincro()
	}
	c := leerConfig()
	if err := ponerAlInicio(!c.SinAutomatico); err != nil {
		return err
	}
	if d := carpetaPartidas(c); d != "" {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return err
		}
	}
	anotar("Instalada la versión %s", version)
	return nil
}
