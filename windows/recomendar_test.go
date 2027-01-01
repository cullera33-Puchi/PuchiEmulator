package main

import (
	"testing"
	"time"
)

func repetidas(n, g int) []int {
	r := make([]int, n)
	for i := range r {
		r[i] = g
	}
	return r
}

func TestRecomendar(t *testing.T) {
	ps2, sw := &JuegoApp{Sistema: "ps2"}, &JuegoApp{Sistema: "switch"}
	pila, mano, tele := Situacion{Alto: 1080}, Situacion{Alto: 1080, Enchufada: true}, Situacion{Alto: 2160, Tele: true, Enchufada: true}
	if a, b, c := recomendar(ps2, pila, Aprendido{}), recomendar(ps2, mano, Aprendido{}), recomendar(ps2, tele, Aprendido{}); a.Escala != 2 || b.Escala != 3 || c.Escala != 3 {
		t.Error(a, b, c)
	}
	// A más puntos que la pantalla, no
	if m := recomendar(ps2, mano, Aprendido{Escala: 4}); m.Escala != 3 {
		t.Error(m)
	}
	if m := recomendar(sw, pila, Aprendido{}); m.Consola != "portatil" || m.Mejora != "" {
		t.Error(m)
	}
	if m := recomendar(sw, tele, Aprendido{}); m.Consola != "tele" || m.Mejora != "nitida" {
		t.Error(m)
	}
	// Lo elegido a mano manda, y entonces no se aprende
	m := Imagen{Escala: 1, Mejora: "no"}
	if completar(&m, Recomendado{Activos: true, Imagen: Imagen{Escala: 3, Mejora: "nitida"}}) || m.Escala != 1 || m.Mejora != "no" {
		t.Error(m)
	}
	if m := (Imagen{}); completar(&m, Recomendado{Imagen: Imagen{Escala: 3}}) || m.Escala != 0 {
		t.Error("quitados, y ha puesto", m)
	}
}

func TestAprender(t *testing.T) {
	pila, tele := Situacion{Alto: 1080}, Situacion{Alto: 2160, Tele: true, Enchufada: true}
	rato := 10 * time.Minute
	// Al límite: baja, y no vuelve a subir ahí aunque otro día vaya sobrada
	r := aprender(Aprendido{}, "ps2", tele, 3, true, repetidas(100, 98), rato)
	if r.Escala != 2 || r.Tope != 2 || r.Cambio != "baja" {
		t.Error(r)
	}
	if r = aprender(r, "ps2", tele, 2, true, repetidas(100, 20), rato); r.Escala != 2 || r.Cambio != "" {
		t.Error(r)
	}
	// Muy sobrada en la tele: de x3 a x4, un 78 % más de puntos
	if r := aprender(Aprendido{}, "ps2", tele, 3, true, repetidas(100, 40), rato); r.Escala != 4 || r.Cambio != "sube" {
		t.Error(r)
	}
	if r := aprender(Aprendido{}, "ps2", tele, 3, true, repetidas(100, 50), rato); r.Escala != 3 {
		t.Error(r)
	}
	// Con batería, más margen
	if r := aprender(Aprendido{}, "ps2", pila, 2, true, repetidas(100, 30), rato); r.Escala != 2 {
		t.Error(r)
	}
	// Un pico suelto no cuenta, y un rato corto tampoco
	if r := aprender(Aprendido{}, "gc", tele, 3, true, append(repetidas(90, 60), repetidas(10, 100)...), rato); r.Escala != 3 {
		t.Error(r)
	}
	if r := aprender(Aprendido{}, "gc", tele, 3, true, repetidas(100, 99), time.Minute); r.Escala != 0 {
		t.Error(r)
	}
	// La Xbox 360 no sube de x1, y nada baja de ahí
	if r := aprender(Aprendido{}, "x360", tele, 1, true, repetidas(100, 5), rato); r.Escala != 1 {
		t.Error(r)
	}
	// La Switch en la tele: lo que se baja es la consola, y ya no vuelve a subir sola
	r = aprender(Aprendido{}, "switch", tele, 1, true, repetidas(100, 99), rato)
	if m := recomendar(&JuegoApp{Sistema: "switch"}, tele, r); m.Consola != "portatil" || m.Escala != 1 || r.Cambio != "baja" {
		t.Fatalf("%+v %+v", r, m)
	}
	if r = aprender(r, "switch", tele, 1, true, repetidas(100, 10), rato); r.Escala != 1 || !r.Portatil {
		t.Fatalf("%+v", r)
	}
	if r := aprender(Aprendido{}, "ps3", tele, 1, true, repetidas(100, 100), rato); r.Escala != 1 || r.Cambio != "" {
		t.Error(r)
	}
}

func TestComoHaIdo(t *testing.T) {
	ordenador(t)
	j := &JuegoApp{ID: "uno", Sistema: "gc"}
	m := &medidor{situado: Situacion{Alto: 2160, Tele: true, Enchufada: true}, graficas: repetidas(200, 97), contado: 10 * time.Minute}
	m.apuntarAprendido(j, 3, true, true)
	if r := leerAprendido()["uno"][enTele]; r.Escala != 2 {
		t.Error(r)
	}
	// Con la resolución puesta a mano solo se apunta la batería
	m = &medidor{situado: Situacion{Alto: 1080}, graficas: repetidas(200, 97), contado: 30 * time.Minute, conPila: 30 * time.Minute, gastado: 10}
	m.apuntarAprendido(j, 4, false, true)
	if r := leerAprendido()["uno"][enManoBateria]; r.Escala != 0 || r.PorHora != 20 {
		t.Error(r)
	}
	bien(t, olvidarAprendido("uno"))
	if len(leerAprendido()) != 0 {
		t.Error("no se ha olvidado")
	}
	if conRefresco(j, Situacion{Hz: 120}) != 60 || conRefresco(j, Situacion{Hz: 60}) != 0 || conRefresco(&JuegoApp{Sistema: "ps2", Serie: "SLES-50001"}, Situacion{Hz: 120}) != 0 {
		t.Error("refresco")
	}
}
