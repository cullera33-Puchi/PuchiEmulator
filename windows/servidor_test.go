package main

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func arrancar(t *testing.T) *enMarcha {
	t.Helper()
	fin := make(chan error, 1)
	go func() { fin <- servir(false) }()
	var m *enMarcha
	for i := 0; i < 100 && m == nil; i++ {
		time.Sleep(20 * time.Millisecond)
		m = servidorEnMarcha()
	}
	if m == nil {
		t.Fatal("no arranca")
	}
	t.Cleanup(func() {
		m.pedir("cerrar")
		if err := <-fin; err != nil {
			t.Error(err)
		}
		if servidorEnMarcha() != nil {
			t.Error("sigue en marcha")
		}
	})
	return m
}

func (m *enMarcha) preguntar(t *testing.T, que, cuerpo string) map[string]any {
	t.Helper()
	q, _ := http.NewRequest("POST", m.url("api/"+que), strings.NewReader(cuerpo))
	q.Header.Set("X-Clave", m.Clave)
	r, err := http.DefaultClient.Do(q)
	bien(t, err)
	defer r.Body.Close()
	var v map[string]any
	bien(t, json.NewDecoder(r.Body).Decode(&v))
	return v
}

func TestPantalla(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	preparado(t, d)
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m := arrancar(t)
	// Sin la clave, o con otro nombre de servidor, nada
	for _, f := range []func(*http.Request){func(q *http.Request) {}, func(q *http.Request) { q.Header.Set("X-Clave", m.Clave); q.Host = "malo.example" }} {
		q, _ := http.NewRequest("POST", m.url("api/estado"), nil)
		f(q)
		r, err := http.DefaultClient.Do(q)
		bien(t, err)
		if r.StatusCode != 403 {
			t.Fatal(r.StatusCode)
		}
	}
	v := m.preguntar(t, "estado", "{}")
	if n := len(v["mirada"].(map[string]any)["filas"].([]any)); n != 14 {
		t.Fatal(n)
	}
	r := m.preguntar(t, "sincronizar", "{}")
	if n := len(r["traido"].(map[string]any)["puestas"].([]any)); n != 14 || r["nuevo"] != true {
		t.Fatal(r)
	}
	r = m.preguntar(t, "sincronizar", "{}")
	if r["nuevo"] != false {
		t.Fatal(r)
	}
	if e := m.preguntar(t, "loquesea", "{}")["error"]; e == nil {
		t.Fatal("acepta cualquier cosa")
	}
}

// En segundo plano: llega un fichero del iPhone y se pone; se cierra un emulador y se lleva lo jugado
func TestVigilar(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	t.Setenv("PUCHI_AUTOMATICO", "1")
	antes := pausa
	pausa = 50 * time.Millisecond
	t.Cleanup(func() { pausa = antes })
	p := preparado(t, d)
	procesos := filepath.Join(carpetaPropia(), "procesos-prueba.txt")
	poner(t, procesos, []byte("pcsx2-qt.exe"))
	arrancar(t)
	esperar := func(que string, f func() bool) {
		t.Helper()
		for i := 0; i < 150; i++ {
			if f() {
				return
			}
			time.Sleep(50 * time.Millisecond)
		}
		b, _ := os.ReadFile(filepath.Join(carpetaPropia(), "registro.txt"))
		t.Fatal("no llega: "+que, string(b))
	}
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	b := filepath.Join(d, emus)
	ps2 := filepath.Join(b, "PCSX2/memcards/PuchiEmulator.ps2/BESCES-51719GAMEDATA/datos.bin")
	esperar("la de GameCube", func() bool { return hay(filepath.Join(b, "Dolphin-x64/User/GC/EUR/Card A/01-GZLP-gczelda.gci")) })
	time.Sleep(200 * time.Millisecond)
	if hay(ps2) {
		t.Fatal("ha escrito con PCSX2 abierto")
	}
	poner(t, procesos, nil)
	esperar("la de PlayStation 2, al cerrarlo", func() bool { return hay(ps2) })
	esperar("la copia", func() bool { return len(p.copias()) > 0 })
	poner(t, procesos, []byte("pcsx2-qt.exe"))
	time.Sleep(200 * time.Millisecond)
	poner(t, ps2, []byte("he jugado"))
	marca := time.Now().UnixMilli()
	poner(t, procesos, nil)
	esperar("lo jugado", func() bool { return leerEstado().FechaEnviado >= marca })
}
