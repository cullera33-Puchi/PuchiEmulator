package main

import (
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	dUser  = windows.NewLazySystemDLL("user32.dll")
	dXin   = windows.NewLazySystemDLL("xinput1_4.dll")
	dNt    = windows.NewLazySystemDLL("ntdll.dll")
	pLee   = dXin.NewProc("XInputGetState")
	pManda = dUser.NewProc("SendInput")
)

// botonesDelMando: de todos los mandos, con los números de la app
func botonesDelMando() uint32 {
	if pLee.Find() != nil {
		return botonesSdl()
	}
	// Del bit de XInput al botón de la app
	de := [16]int{12, 13, 14, 15, 9, 8, 10, 11, 4, 5, -1, -1, 0, 1, 2, 3}
	var r uint32
	for i := uintptr(0); i < 4; i++ {
		var e struct {
			paquete        uint32
			botones        uint16
			izq, der       uint8
			lx, ly, rx, ry int16
		}
		if x, _, _ := pLee.Call(i, uintptr(unsafe.Pointer(&e))); x != 0 {
			continue
		}
		if e.botones != 0 {
			tocado.Store(int32(i) + 1)
		}
		for b, n := range de {
			if n >= 0 && e.botones&(1<<b) != 0 {
				r |= 1 << n
			}
		}
		if e.izq > 128 {
			r |= 1 << 6
		}
		if e.der > 128 {
			r |= 1 << 7
		}
	}
	return r | botonesSdl()
}

// Lo que se hace con cada ventana. La llamada de Windows es una para todo el programa: Go no las suelta nunca y a las 2.000 se cae
var cadaVentana struct {
	sync.Mutex
	f func(h uintptr, pid uint32, area int)
}

// ventanas que se ven, con su programa
func ventanas(f func(h uintptr, pid uint32, area int)) {
	cadaVentana.Lock()
	defer cadaVentana.Unlock()
	cadaVentana.f = f
	dUser.NewProc("EnumWindows").Call(llamadaVentanas(), 0)
	cadaVentana.f = nil
}

var llamadaVentanas = sync.OnceValue(func() uintptr {
	return syscall.NewCallback(func(h, _ uintptr) uintptr {
		if v, _, _ := dUser.NewProc("IsWindowVisible").Call(h); v == 0 {
			return 1
		}
		var pid uint32
		dUser.NewProc("GetWindowThreadProcessId").Call(h, uintptr(unsafe.Pointer(&pid)))
		var r struct{ x0, y0, x1, y1 int32 }
		dUser.NewProc("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&r)))
		cadaVentana.f(h, pid, int(r.x1-r.x0)*int(r.y1-r.y0))
		return 1
	})
})

func ventanaDe(pid int) uintptr {
	var r uintptr
	mayor := 0
	ventanas(func(h uintptr, p uint32, area int) {
		if int(p) == pid && area > mayor {
			r, mayor = h, area
		}
	})
	return r
}

func textoDe(h uintptr, f string) string {
	b := make([]uint16, 200)
	dUser.NewProc(f).Call(h, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
	return windows.UTF16ToString(b)
}

func delante(h uintptr) {
	if h == 0 {
		return
	}
	u := func(f string, a ...uintptr) uintptr { r, _, _ := dUser.NewProc(f).Call(a...); return r }
	if u("IsIconic", h) != 0 {
		u("ShowWindowAsync", h, 9)
	}
	for i := 0; i < 10 && u("GetForegroundWindow") != h; i++ {
		// Windows solo deja cambiar de ventana a quien acaba de recibir una tecla: una que no hace nada
		enviarTecla(0xE8, true)
		enviarTecla(0xE8, false)
		u("SetForegroundWindow", h)
		if sinEsperar(h) == 0 {
			u("BringWindowToTop", h)
		}
		time.Sleep(30 * time.Millisecond)
	}
	if u("GetForegroundWindow") != h {
		anotar("La ventana no ha pasado delante")
	}
}

// traerApp pone la app delante. Con el menú del juego va además por encima de todo: la ventana de un emulador a pantalla completa se
// queda arriba aunque la app tenga el foco, y solo se vería negro
func traerApp(encima bool) bool {
	var h uintptr
	ventanas(func(x uintptr, _ uint32, _ int) {
		// La de más arriba, que es la que se estaba usando
		if h == 0 && textoDe(x, "GetClassNameW") == "Chrome_WidgetWin_1" && textoDe(x, "GetWindowTextW") == "PuchiEmulator" {
			h = x
		}
	})
	if h == 0 {
		anotar("No encuentro la ventana de la app")
		return false
	}
	delante(h)
	ponerEncima(h, encima)
	return true
}

// sinEsperar: con una ventana que no contesta, lo que se le pida se quedaría esperando con ella, y con él el menú
func sinEsperar(h uintptr) uintptr {
	if r, _, _ := dUser.NewProc("IsHungAppWindow").Call(h); r != 0 {
		return 0x4000 // SWP_ASYNCWINDOWPOS
	}
	return 0
}

// ponerEncima: o deja de estarlo. Sin moverla, sin cambiar su tamaño y sin quitar el foco a nadie
func ponerEncima(h uintptr, si bool) {
	donde := ^uintptr(1) // HWND_NOTOPMOST
	if si {
		donde = ^uintptr(0) // HWND_TOPMOST
	}
	dUser.NewProc("SetWindowPos").Call(h, donde, 0, 0, 0, 0, 0x1|0x2|0x10|sinEsperar(h))
}

// soltarApp: la app, otra vez como cualquier ventana, para que el juego se vea
func soltarApp() {
	var l []uintptr
	ventanas(func(x uintptr, _ uint32, _ int) {
		if textoDe(x, "GetClassNameW") == "Chrome_WidgetWin_1" && textoDe(x, "GetWindowTextW") == "PuchiEmulator" {
			l = append(l, x)
		}
	})
	for _, x := range l {
		ponerEncima(x, false)
	}
}

func hayVentana(pid int) bool { return ventanaDe(pid) != 0 }
func traerDelante(pid int)    { delante(ventanaDe(pid)) }

func enviarTecla(vk uint16, baja bool) {
	sc, _, _ := dUser.NewProc("MapVirtualKeyW").Call(uintptr(vk), 0)
	e := struct {
		tipo   uint32
		_      uint32
		vk, sc uint16
		que    uint32
		hora   uint32
		_      uint32
		mas    uintptr
		_      [8]byte
	}{tipo: 1, vk: vk, sc: uint16(sc)}
	if !baja {
		e.que = 2
	}
	pManda.Call(1, uintptr(unsafe.Pointer(&e)), unsafe.Sizeof(e))
}

func pulsarTecla(vk uint16) {
	enviarTecla(vk, true)
	// Los emuladores miran el teclado una vez por imagen
	time.Sleep(80 * time.Millisecond)
	enviarTecla(vk, false)
}

// congelar para un programa entero, o lo deja seguir
func congelar(pid int, si bool) {
	h, err := windows.OpenProcess(0x0800, false, uint32(pid))
	if err != nil {
		return
	}
	defer windows.CloseHandle(h)
	f := "NtResumeProcess"
	if si {
		f = "NtSuspendProcess"
	}
	dNt.NewProc(f).Call(uintptr(h))
}

// pedirCierre: o no tiene ventana ahora mismo
func pedirCierre(pid int) bool {
	h := ventanaDe(pid)
	if h == 0 {
		return false
	}
	r, _, _ := dUser.NewProc("PostMessageW").Call(h, 0x10, 0, 0)
	return r != 0
}

// exeDe: el programa de un proceso, o nada si ya no está
func exeDe(pid int) string {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)
	b := make([]uint16, 1024)
	n := uint32(len(b))
	if windows.QueryFullProcessImageName(h, 0, &b[0], &n) != nil {
		return ""
	}
	return windows.UTF16ToString(b[:n])
}
