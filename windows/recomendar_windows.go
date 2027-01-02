package main

import (
	"runtime"
	"strings"
	"sync"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	dPdh  = windows.NewLazySystemDLL("pdh.dll")
	dPow  = windows.NewLazySystemDLL("powrprof.dll")
	dKern = windows.NewLazySystemDLL("kernel32.dll")
	dGdi  = windows.NewLazySystemDLL("gdi32.dll")
)

func situacion() Situacion {
	s := Situacion{Bateria: -1, Enchufada: true}
	// Lo que da GetDC lo tiene que devolver el mismo hilo
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if dc, _, _ := dUser.NewProc("GetDC").Call(0); dc != 0 {
		de := func(n uintptr) int { r, _, _ := dGdi.NewProc("GetDeviceCaps").Call(dc, n); return int(int32(r)) }
		// VERTSIZE, en milímetros; DESKTOPVERTRES, y VREFRESH
		s.Tele, s.Alto, s.Hz = de(6) >= 500, de(117), de(116)
		dUser.NewProc("ReleaseDC").Call(0, dc)
	}
	var e struct {
		linea, estado, tanto, ahorro byte
		queda, total                 uint32
	}
	if r, _, _ := dKern.NewProc("GetSystemPowerStatus").Call(uintptr(unsafe.Pointer(&e))); r != 0 {
		// 128, sin batería; 255, no se sabe
		if e.linea == 0 {
			s.Enchufada = false
		}
		if e.tanto <= 100 && e.estado&128 == 0 {
			s.Bateria = int(e.tanto)
		}
	}
	return s
}

// medirGrafica lee los contadores de Windows, los mismos del Administrador de tareas: lo ocupada que va la parte de dibujo en 3D
func medirGrafica() (func() (int, bool), func()) {
	nada := func() (int, bool) { return 0, false }
	var q, c uintptr
	if dPdh.Load() != nil {
		return nada, func() {}
	}
	if r, _, _ := dPdh.NewProc("PdhOpenQueryW").Call(0, 0, uintptr(unsafe.Pointer(&q))); r != 0 {
		return nada, func() {}
	}
	cerrar := func() { dPdh.NewProc("PdhCloseQuery").Call(q) }
	p, _ := windows.UTF16PtrFromString(`\GPU Engine(*)\Utilization Percentage`)
	if r, _, _ := dPdh.NewProc("PdhAddEnglishCounterW").Call(q, uintptr(unsafe.Pointer(p)), 0, uintptr(unsafe.Pointer(&c))); r != 0 {
		anotar("Sin medir la gráfica: %x", r)
		return nada, cerrar
	}
	junta, lista := dPdh.NewProc("PdhCollectQueryData"), dPdh.NewProc("PdhGetFormattedCounterArrayW")
	junta.Call(q)
	type pieza struct {
		nombre *uint16
		estado uint32
		_      uint32
		valor  float64
	}
	return func() (int, bool) {
		if r, _, _ := junta.Call(q); r != 0 {
			return 0, false
		}
		const doble, masDatos = 0x200, 0x800007D2
		var tam, n uint32
		if r, _, _ := lista.Call(c, doble, uintptr(unsafe.Pointer(&tam)), uintptr(unsafe.Pointer(&n)), 0); uint32(r) != masDatos || tam == 0 {
			return 0, false
		}
		b := make([]uint64, tam/8+1)
		if r, _, _ := lista.Call(c, doble, uintptr(unsafe.Pointer(&tam)), uintptr(unsafe.Pointer(&n)), uintptr(unsafe.Pointer(&b[0]))); r != 0 {
			return 0, false
		}
		// Un contador por programa y por motor: se suman los programas de cada motor, y manda el más ocupado
		por := map[string]float64{}
		for _, x := range unsafe.Slice((*pieza)(unsafe.Pointer(&b[0])), n) {
			k := windows.UTF16PtrToString(x.nombre)
			if i := strings.Index(k, "_luid_"); i >= 0 && strings.Contains(k, "engtype_3D") && x.estado <= 1 {
				por[k[i:]] += x.valor
			}
		}
		if len(por) == 0 {
			return 0, false
		}
		m := 0.0
		for _, v := range por {
			m = max(m, v)
		}
		return int(min(m, 100)), true
	}, cerrar
}

// ponerRefresco cambia el de la pantalla mientras dura el juego. No se guarda en Windows: si el programa muere, vuelve solo
func ponerRefresco(hz int) func() {
	var m struct {
		nombre                          [32]uint16
		version, driver, tam, extra     uint16
		campos                          uint32
		_                               [16]byte
		_                               [5]int16
		_                               [32]uint16
		_                               uint16
		bits, ancho, alto, banderas, hz uint32
		_                               [8]uint32
	}
	m.tam = uint16(unsafe.Sizeof(m))
	const actual = ^uintptr(0)
	if r, _, _ := dUser.NewProc("EnumDisplaySettingsW").Call(0, actual, uintptr(unsafe.Pointer(&m))); r == 0 || m.hz == uint32(hz) {
		return func() {}
	}
	m.hz = uint32(hz)
	m.campos = 0x400000 | 0x80000 | 0x100000 // refresco, ancho y alto
	cambia := dUser.NewProc("ChangeDisplaySettingsExW")
	const prueba, mientras = 2, 4
	if r, _, _ := cambia.Call(0, uintptr(unsafe.Pointer(&m)), 0, prueba, 0); r != 0 {
		return func() {}
	}
	if r, _, _ := cambia.Call(0, uintptr(unsafe.Pointer(&m)), 0, mientras, 0); r != 0 {
		anotar("La pantalla no pasa a %d: %d", hz, int32(r))
		return func() {}
	}
	return func() { cambia.Call(0, 0, 0, 0, 0) }
}

// El modo de energía de Windows, el que se elige en sus ajustes: «Máximo rendimiento»
var rendimiento = windows.GUID{Data1: 0xded574b5, Data2: 0x45a0, Data3: 0x4f42, Data4: [8]byte{0x87, 0x37, 0x46, 0x34, 0x5c, 0x09, 0xc2, 0x38}}

const energiaSinVolver = "energia-sin-volver.json"

// sinVolverEnergia: Windows guarda un modo para la corriente y otro para la batería, y solo se cambia el de ahora
type sinVolverEnergia struct {
	Antes     windows.GUID
	Enchufada bool
}

func ponerRendimiento() {
	lee, pon := dPow.NewProc("PowerGetActualOverlayScheme"), dPow.NewProc("PowerSetActiveOverlayScheme")
	if lee.Find() != nil {
		// El que manda ahora, que con el ahorro de energía no es el elegido
		lee = dPow.NewProc("PowerGetEffectiveOverlayScheme")
	}
	if lee.Find() != nil || pon.Find() != nil {
		return
	}
	var antes windows.GUID
	if r, _, _ := lee.Call(uintptr(unsafe.Pointer(&antes))); r != 0 || antes == rendimiento {
		return
	}
	if guardarJSON(energiaSinVolver, sinVolverEnergia{antes, situacion().Enchufada}) != nil {
		return
	}
	if r, _, _ := pon.Call(uintptr(unsafe.Pointer(&rendimiento))); r != 0 {
		anotar("Sin poner el máximo rendimiento: %d", r)
		volverRendimiento()
	}
}

// esperaEnergia: uno solo a la vez
var esperaEnergia struct {
	sync.Mutex
	t *time.Timer
}

func volverRendimiento() {
	esperaEnergia.Lock()
	defer esperaEnergia.Unlock()
	if esperaEnergia.t != nil {
		esperaEnergia.t.Stop()
		esperaEnergia.t = nil
	}
	var x sinVolverEnergia
	b, err := leerSiHay(propio(energiaSinVolver))
	if err != nil || b == nil {
		return
	}
	leerJSON(energiaSinVolver, &x)
	if x.Enchufada != situacion().Enchufada {
		// Se ha desenchufado, o al revés: cuando vuelva a estar como entonces y no se esté jugando a otra cosa
		esperaEnergia.t = time.AfterFunc(time.Minute, func() {
			if jugando() {
				esperaEnergia.Lock()
				esperaEnergia.t = time.AfterFunc(time.Minute, volverRendimiento)
				esperaEnergia.Unlock()
				return
			}
			volverRendimiento()
		})
		return
	}
	pon := dPow.NewProc("PowerSetActiveOverlayScheme")
	if pon.Find() == nil {
		// En 64 bits, un GUID pasado por valor va por su dirección
		pon.Call(uintptr(unsafe.Pointer(&x.Antes)))
	}
	borrarPropio(energiaSinVolver)
}
