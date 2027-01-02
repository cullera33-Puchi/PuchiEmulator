package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// La hora vuelve atrás: lo nuevo sigue siendo lo último, que se elige por el nombre
func TestHoraAtras(t *testing.T) {
	d := t.TempDir()
	antes := time.Date(2027, 1, 2, 15, 0, 0, 0, time.Local)
	n := siguienteNombre(d, deWindows, antes)
	if n != deWindows+"2027-01-02 15.00.00.zip" {
		t.Fatal(n)
	}
	poner(t, filepath.Join(d, n), []byte("x"))
	n = siguienteNombre(d, deWindows, antes.Add(-6*time.Hour))
	if n != deWindows+"2027-01-02 15.00.01.zip" {
		t.Fatal(n)
	}
	poner(t, filepath.Join(d, n), []byte("x"))
	if elUltimo(d, deWindows) != n {
		t.Fatal("no es el último")
	}
	// Dos en el mismo segundo no se tapan
	if n = siguienteNombre(d, deWindows, antes.Add(time.Second)); n != deWindows+"2027-01-02 15.00.02.zip" {
		t.Fatal(n)
	}
}

func TestRecibirConLaHoraAtras(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	s := &servidor{}
	s.que.Store("")
	paquete := func(t0 time.Time) []byte {
		ind, err := json.Marshal(Indice{Formato: formatoSincro, Version: versionSincro, Origen: "iphone", Creado: t0.UnixMilli(), Juegos: []Juego{}})
		bien(t, err)
		return unZip(t, map[string]string{indiceSincro: string(ind)})
	}
	c := carpetaPartidas(leerConfig())
	primero := time.Date(2027, 1, 2, 15, 0, 0, 0, time.Local)
	bien(t, s.recibir(bytes.NewReader(paquete(primero))))
	// Con la zona de la consola seis horas por delante, el de antes se llamaría más tarde que el de ahora
	viejo := filepath.Join(c, delIPhone+"2027-01-02 21.00.00.zip")
	bien(t, os.Rename(filepath.Join(c, elUltimo(c, delIPhone)), viejo))
	nuevo := primero.Add(time.Hour)
	bien(t, s.recibir(bytes.NewReader(paquete(nuevo))))
	u := elUltimo(c, delIPhone)
	if u != delIPhone+"2027-01-02 21.00.01.zip" {
		t.Fatal(u)
	}
	// El mismo otra vez no es otro, y uno más viejo no pasa delante
	bien(t, s.recibir(bytes.NewReader(paquete(nuevo))))
	bien(t, s.recibir(bytes.NewReader(paquete(primero.Add(time.Minute)))))
	if x := elUltimo(c, delIPhone); x != u {
		t.Fatal(x)
	}
}
