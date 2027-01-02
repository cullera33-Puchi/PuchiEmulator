package main

import (
	"math"
	"sync"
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

// estaDelante: la ventana que se está usando es la del juego, y no la de la Xbox Game Bar, Armoury Crate u otra
func estaDelante(pid int) bool {
	h, _, _ := dUser.NewProc("GetForegroundWindow").Call()
	var p uint32
	dUser.NewProc("GetWindowThreadProcessId").Call(h, uintptr(unsafe.Pointer(&p)))
	return int(p) == pid
}

var raton botonRaton

type botonRaton struct {
	sync.Mutex
	bajo bool
	// Dónde y cuándo se apretó la última vez
	x    float64
	hora time.Time
}

type avisoRaton struct {
	tipo         uint32
	_            uint32
	dx, dy       int32
	rueda, que   uint32
	hora, _hueco uint32
	mas          uintptr
}

func (e avisoRaton) manda() { pManda.Call(1, uintptr(unsafe.Pointer(&e)), unsafe.Sizeof(e)) }

// soltarRaton donde esté
func soltarRaton() {
	raton.Lock()
	defer raton.Unlock()
	raton.suelta()
}

func (r *botonRaton) suelta() {
	if r.bajo {
		r.bajo = false
		avisoRaton{que: 0x4}.manda()
	}
}

// moverRaton a un punto de la ventana del juego, y su botón
func moverRaton(pid int, x, y float64, toca bool) {
	raton.Lock()
	defer raton.Unlock()
	// Con el menú abierto no se aprieta nada: lo recibiría la app
	if j := marcha(); toca && (j == nil || j.Menu) {
		toca = false
	}
	if !toca {
		// Antes de mirar la ventana, que puede haberse cerrado
		raton.suelta()
	}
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
	que := uint32(0x1 | 0x8000 | 0x4000)
	if toca && !raton.bajo {
		// Dos toques seguidos en el mismo sitio serían un doble clic, que Cemu no toma por dedo
		if time.Since(raton.hora) < 600*time.Millisecond && math.Abs(px-raton.x) < 6 {
			if px += 6; px > float64(r.x1-1) {
				px -= 12
			}
		}
		raton.bajo, raton.x, raton.hora = true, px, time.Now()
		que |= 0x2
	}
	avisoRaton{dx: int32((px - vx) * 65535 / (vw - 1)), dy: int32((py - vy) * 65535 / (vh - 1)), que: que}.manda()
}

// cambiarPantallaCemu: Ctrl con Tab, que Cemu mira una vez por imagen y solo cuenta al apretarse. Un cuarto de segundo, para que no se
// pierda en una carga
func cambiarPantallaCemu() {
	enviarTecla(0xA2, true)
	enviarTecla(0x09, true)
	time.Sleep(250 * time.Millisecond)
	enviarTecla(0x09, false)
	enviarTecla(0xA2, false)
	time.Sleep(20 * time.Millisecond)
}
