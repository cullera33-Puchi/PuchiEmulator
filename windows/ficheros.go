package main

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// escribir deja el fichero entero o no lo toca: primero al lado y después en su sitio
func escribir(ruta string, datos []byte) error {
	if err := os.MkdirAll(filepath.Dir(ruta), 0o755); err != nil {
		return err
	}
	tmp := ruta + ".tmp-puchisincro"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	_, err = f.Write(datos)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = renombrar(tmp, ruta)
	}
	if err != nil {
		os.Remove(tmp)
	}
	return err
}

// renombrar insiste un poco: en Windows falla mientras el antivirus o iCloud tienen abierto cualquiera de los dos
func renombrar(de, a string) error {
	var err error
	for i := 0; i < 20; i++ {
		if err = os.Rename(de, a); err == nil || os.IsNotExist(err) {
			return err
		}
		time.Sleep(100 * time.Millisecond)
	}
	return err
}

// leerSiHay: nada si el fichero no está. Uno que está y no se deja leer es un error, nunca «no hay partida»
func leerSiHay(ruta string) ([]byte, error) {
	if ruta == "" {
		return nil, nil
	}
	b, err := os.ReadFile(ruta)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	return b, err
}

func listar(carpeta string) ([]os.DirEntry, error) {
	es, err := os.ReadDir(carpeta)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	return es, err
}

/* ---- La red: ningún fichero de un emulador se cambia ni se borra sin guardar antes el que había ---- */

const (
	carpetaRed = "ficheros"
	maxRed     = 60
)

// red es la carpeta donde se guarda lo que se va cambiando en este trabajo
var red string

func empezarRed() {
	base := filepath.Join(carpetaPrevias(), carpetaRed)
	red = filepath.Join(base, time.Now().Format(formaFecha+".000"))
	es, _ := os.ReadDir(base)
	for i := 0; i < len(es)-maxRed; i++ {
		os.RemoveAll(filepath.Join(base, es[i].Name()))
	}
}

func guardarEnRed(ruta string, nuevo []byte) error {
	b, err := leerSiHay(ruta)
	if err != nil {
		return fmt.Errorf("no se puede leer lo que hay en %s: %w", ruta, err)
	}
	if len(b) == 0 || bytes.Equal(b, nuevo) {
		return nil
	}
	if red == "" {
		empezarRed()
	}
	return escribir(filepath.Join(red, strings.Replace(ruta, ":", "", 1)), b)
}

// quitar borra un fichero o una carpeta de un emulador
func quitar(ruta string) error {
	err := filepath.WalkDir(ruta, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		return guardarEnRed(p, nil)
	})
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return os.RemoveAll(ruta)
}

func escribirFechado(ruta string, datos []byte, fecha time.Time) error {
	if err := guardarEnRed(ruta, datos); err != nil {
		return err
	}
	if err := escribir(ruta, datos); err != nil {
		return err
	}
	if !fecha.IsZero() {
		// Con la hora del otro aparato adelantada parecería guardada después de todo lo que se guarde aquí
		if a := time.Now(); fecha.After(a) {
			fecha = a
		}
		os.Chtimes(ruta, fecha, fecha)
	}
	return nil
}

func hay(ruta string) bool {
	_, err := os.Stat(ruta)
	return ruta != "" && err == nil
}

func esCarpeta(ruta string) bool {
	i, err := os.Stat(ruta)
	return ruta != "" && err == nil && i.IsDir()
}

func primera(rutas ...string) string {
	for _, r := range rutas {
		if esCarpeta(r) {
			return r
		}
	}
	return ""
}

// arbol lee todos los ficheros de una carpeta, con sus rutas con «/» y la fecha del más reciente
func arbol(carpeta, delante string, saltar func(nombre string) bool) ([]Fichero, time.Time, error) {
	var r []Fichero
	var fecha time.Time
	err := filepath.WalkDir(carpeta, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if p != carpeta && saltar != nil && saltar(d.Name()) {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		if i, err := d.Info(); err == nil && i.ModTime().After(fecha) {
			fecha = i.ModTime()
		}
		rel, _ := filepath.Rel(carpeta, p)
		r = append(r, Fichero{delante + filepath.ToSlash(rel), b})
		return nil
	})
	return r, fecha, err
}

func sinExtension(n string) string { return strings.TrimSuffix(n, filepath.Ext(n)) }

func mismoNombre(a, b string) bool {
	return strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b))
}
