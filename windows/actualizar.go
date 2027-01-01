// Ponerse al día: mirar si hay otra versión en la página de la app, bajarla, comprobarla e instalarla
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// dondePublica: de ahí se descargó la primera vez. Se puede cambiar en las pruebas
var dondePublica = "https://cullera33-puchi.github.io/PuchiEmulator/windows/"

type publicada struct {
	Version string `json:"version"`
	SHA256  string `json:"sha256"`
}

func masNueva(a, b string) bool {
	var x, y [3]int
	fmt.Sscanf(a, "%d.%d.%d", &x[0], &x[1], &x[2])
	fmt.Sscanf(b, "%d.%d.%d", &y[0], &y[1], &y[2])
	for i := range x {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return false
}

func versionPublicada() (*publicada, error) {
	// Con la hora, para que no venga la de antes guardada por el camino
	t, err := bajarTexto(dondePublica + "version.json?t=" + fmt.Sprint(time.Now().Unix()))
	if err != nil {
		return nil, errors.New("No se ha podido mirar: comprueba la conexión.")
	}
	v := &publicada{}
	if json.Unmarshal([]byte(t), v) != nil || v.Version == "" || len(v.SHA256) != 64 {
		return nil, errors.New("La página de la app no contesta bien. Prueba más tarde.")
	}
	return v, nil
}

// bajarVersion deja la versión nueva en la carpeta del programa, comprobada
func bajarVersion() (string, error) {
	v, err := versionPublicada()
	if err != nil {
		return "", err
	}
	if !masNueva(v.Version, version) {
		return "", errors.New("Ya tienes la última versión.")
	}
	f := filepath.Join(carpetaPropia(), producto+"-nuevo.exe")
	if err := os.MkdirAll(carpetaPropia(), 0o755); err != nil {
		return "", err
	}
	if err := bajarFichero(dondePublica+"PuchiEmulator.exe?v="+v.Version, f); err != nil {
		return "", fmt.Errorf("No se ha podido bajar: %v", err)
	}
	b, err := os.ReadFile(f)
	if err != nil {
		return "", err
	}
	if s := sha256.Sum256(b); hex.EncodeToString(s[:]) != v.SHA256 {
		os.Remove(f)
		return "", errors.New("La descarga no es la que se publicó. No ha cambiado nada.")
	}
	os.Chmod(f, 0o755)
	return f, nil
}
