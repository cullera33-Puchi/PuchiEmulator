package main

import (
	"time"
	"unsafe"
)

// palancaDerecha del mando que se esté moviendo, de -1 a 1 y hacia abajo en positivo
func palancaDerecha() (x, y float64) {
	sdl.Lock()
	x, y = float64(sdl.derecha[0])/32767, float64(sdl.derecha[1])/32767
	sdl.Unlock()
	if pLee.Find() != nil {
		return
	}
	for i := uintptr(0); i < 4; i++ {
		var e struct {
			paquete        uint32
			botones        uint16
			izq, der       uint8
			lx, ly, rx, ry int16
		}
		if r, _, _ := pLee.Call(i, uintptr(unsafe.Pointer(&e))); r != 0 {
			continue
		}
		if a, b := float64(e.rx)/32767, -float64(e.ry)/32767; a*a+b*b > x*x+y*y {
			x, y = a, b
		}
	}
	return
}

type recuadro struct{ x0, y0, x1, y1 int32 }

func ventanaJuego(pid int) (r recuadro) {
	dUser.NewProc("GetWindowRect").Call(ventanaDe(pid), uintptr(unsafe.Pointer(&r)))
	return
}

func anchoDe(pid int) float64 {
	r := ventanaJuego(pid)
	if r.y1 <= r.y0 {
		return 16. / 9
	}
	return float64(r.x1-r.x0) / float64(r.y1-r.y0)
}

var ratonBajo bool

// moverRaton a un punto de la ventana del juego, y su botón
func moverRaton(pid int, x, y float64, toca bool) {
	r := ventanaJuego(pid)
	m := func(n uintptr) float64 {
		v, _, _ := dUser.NewProc("GetSystemMetrics").Call(n)
		return float64(int32(v))
	}
	// Todas las pantallas juntas, que puede ser la de la tele
	vx, vy, vw, vh := m(76), m(77), m(78), m(79)
	if r.x1 <= r.x0 || vw < 2 || vh < 2 {
		return
	}
	px := float64(r.x0) + x*float64(r.x1-r.x0-1)
	py := float64(r.y0) + y*float64(r.y1-r.y0-1)
	e := struct {
		tipo         uint32
		_            uint32
		dx, dy       int32
		rueda, que   uint32
		hora, _hueco uint32
		mas          uintptr
	}{dx: int32((px - vx) * 65535 / (vw - 1)), dy: int32((py - vy) * 65535 / (vh - 1)), que: 0x1 | 0x8000 | 0x4000}
	if toca != ratonBajo {
		if e.que |= 0x4; toca {
			e.que = e.que&^0x4 | 0x2
		}
		ratonBajo = toca
	}
	pManda.Call(1, uintptr(unsafe.Pointer(&e)), unsafe.Sizeof(e))
}

// cambiarPantallaCemu: Ctrl con Tab, que Cemu mira una vez por imagen
func cambiarPantallaCemu() {
	enviarTecla(0xA2, true)
	pulsarTecla(0x09)
	enviarTecla(0xA2, false)
	time.Sleep(20 * time.Millisecond)
}
