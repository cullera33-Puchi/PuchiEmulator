package main

import (
	"strings"
	"testing"
	"time"
)

func TestPantallita(t *testing.T) {
	p := Pantallita{}
	paso := func(b uint32, x, y float64) []ordenRaton { return p.paso(b, x, y, 10*time.Millisecond, 2) }
	// Sin ella, la palanca y R3 son del juego
	if r := paso(bR3, 1, 0); len(r) != 0 {
		t.Fatal(r)
	}
	paso(0, 0, 0)
	r := paso(bCual, 0, 0)
	if len(r) != 2 || !r[0].cambia || r[1].x != .5 || r[1].toca {
		t.Fatal(r)
	}
	// Se sigue apretando la combinación, y se suelta Select antes que R3: ni vuelve a cambiar ni toca
	if r := paso(bCual, 0, 0); len(r) != 0 {
		t.Fatal(r)
	}
	for range 3 {
		if r := paso(bR3, 0, 0); len(r) != 0 || p.toca {
			t.Fatal(r)
		}
	}
	paso(0, 0, 0)
	for i := 0; i < 20; i++ {
		paso(0, 1, 0)
	}
	if p.x < .65 || p.x > .8 || p.y != .5 {
		t.Fatal(p)
	}
	for i := 0; i < 200; i++ {
		paso(0, 1, 1)
	}
	if p.x != 1 || p.y != 1 {
		t.Fatal(p)
	}
	// Cerca del centro no se mueve sola
	if r := paso(0, .1, .1); len(r) != 0 {
		t.Fatal(r)
	}
	if r := paso(bR3, 0, 0); len(r) != 1 || !r[0].toca {
		t.Fatal(r)
	}
	// Arrastrar: se mueve sin soltar
	if r := paso(bR3, -1, 0); len(r) != 1 || !r[0].toca || r[0].x >= 1 {
		t.Fatal(r)
	}
	if r := paso(0, 0, 0); len(r) != 1 || r[0].toca {
		t.Fatal(r)
	}
	// Apretar el panel de un mando de PlayStation también toca, y al quitar la pantalla se suelta antes
	paso(bPanel, 0, 0)
	if r := paso(bPanel|bCual, 0, 0); len(r) != 3 || r[0].toca || !r[1].cambia || p.puesta {
		t.Fatal(r)
	}
}

func TestAtajosCemu(t *testing.T) {
	if strings.Contains(ajustesCemu, "ExitApplication") {
		t.Fatal("Select con Start cerraría el juego detrás del menú")
	}
	viejo := "<Hotkeys>\n<modifiers>0 5</modifiers>\n<ToggleFastForward>0 43</ToggleFastForward>\n<ExitApplication>0 4</ExitApplication></Hotkeys>"
	if r := atajosCemu(viejo, Mando{}); !strings.Contains(r, "<ExitApplication>0 -1</ExitApplication>") || !strings.Contains(r, "<modifiers>0 5<") {
		t.Fatal(r)
	}
	if r := atajosCemu(viejo, Mando{Sdl: true}); !strings.Contains(r, "<modifiers>0 4<") {
		t.Fatal(r)
	}
	// Lo que el usuario haya puesto en Cemu se queda
	suyo := "<modifiers>0 9</modifiers><ExitApplication>27 -1</ExitApplication>"
	if r := atajosCemu(suyo, Mando{Sdl: true}); r != suyo {
		t.Fatal(r)
	}
}
