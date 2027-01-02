package main

import (
	"testing"
	"unsafe"
)

// El ratón, a donde se le dice. El escritorio hace de ventana del juego
func TestMoverRaton(t *testing.T) {
	s, _, _ := dUser.NewProc("GetShellWindow").Call()
	var pid uint32
	dUser.NewProc("GetWindowThreadProcessId").Call(s, uintptr(unsafe.Pointer(&pid)))
	if s == 0 || ventanaDe(int(pid)) == 0 {
		t.Skip("sin escritorio")
	}
	r := ventanaJuego(int(pid))
	for _, q := range []float64{.25, .75} {
		moverRaton(int(pid), q, q, false)
		var p struct{ x, y int32 }
		if v, _, _ := dUser.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&p))); v == 0 {
			t.Skip("sin ratón")
		}
		x, y := r.x0+int32(q*float64(r.x1-r.x0)), r.y0+int32(q*float64(r.y1-r.y0))
		if p.x < x-3 || p.x > x+3 || p.y < y-3 || p.y > y+3 {
			t.Fatalf("en %v, y tenía que estar en %d, %d", p, x, y)
		}
	}
}

// Go se cae a las 2.000 llamadas distintas para Windows, y el puntero busca la ventana del juego muchas veces por segundo
func TestVentanasMuchasVeces(t *testing.T) {
	for range 2500 {
		ventanaDe(1)
	}
}
