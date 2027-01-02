//go:build windows && app

package main

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// SDL va dentro del programa, con la app. Todas sus llamadas salen del mismo hilo, que solo trabaja mientras hay un juego
var sdl struct {
	sync.Mutex
	dll *windows.DLL
	// piden: lo que se quiere del hilo
	piden   chan chan []Mando
	parar   chan struct{}
	botones uint32
	// La palanca derecha, para la pantalla del mando de la Wii U
	derecha [2]int16
}

// aquiSdl: donde SDL escribe. Fuera de las funciones, porque Go puede mover la pila en mitad de una llamada. Solo lo toca su hilo
var aquiSdl struct {
	n      int32
	guid   [16]byte
	textos []*byte
}

// abrirSdl deja la biblioteca en la carpeta del programa. Otra versión, otro nombre: la de antes puede estar en uso
func abrirSdl() (*windows.DLL, error) {
	b, err := fs.ReadFile(dentro, "app/SDL3.dll")
	if err != nil {
		return nil, err
	}
	r := filepath.Join(carpetaPropia(), fmt.Sprintf("SDL3-%s.dll", version))
	if i, err := os.Stat(r); err != nil || i.Size() != int64(len(b)) {
		if err := escribir(r, b); err != nil {
			return nil, err
		}
	}
	return windows.LoadDLL(r)
}

// quitarSdlViejas: la que dejó cada versión de antes. Las que estén en uso, otro día
func quitarSdlViejas() {
	l, _ := filepath.Glob(filepath.Join(carpetaPropia(), "SDL3-*.dll"))
	for _, r := range l {
		if filepath.Base(r) != fmt.Sprintf("SDL3-%s.dll", version) {
			os.Remove(r)
		}
	}
}

// ajeno: una dirección de la memoria de SDL, que Go no mueve
func ajeno(p uintptr) unsafe.Pointer { return *(*unsafe.Pointer)(unsafe.Pointer(&p)) }

// atado: la tabla de SDL de un mando (SDL_GamepadBinding, ocho números de 32 bits)
func atado(u func(string, ...uintptr) uintptr, g uintptr) map[string]string {
	n := &aquiSdl.n
	*n = 0
	p := u("SDL_GetGamepadBindings", g, uintptr(unsafe.Pointer(n)))
	if p == 0 {
		return nil
	}
	defer u("SDL_free", p)
	r := map[string]string{}
	for _, b := range unsafe.Slice((**[8]int32)(ajeno(p)), int(*n)) {
		// 1, un botón; 2, un eje; 3, la cruceta de los mandos que la tienen aparte
		que := ""
		switch b[0] {
		case 1:
			que = fmt.Sprintf("button:%d", b[1])
		case 2:
			que = fmt.Sprintf("axis:%d", b[1])
		case 3:
			que = fmt.Sprintf("hat:%d,direction:%s", b[1], map[int32]string{1: "up", 2: "right", 4: "down", 8: "left"}[b[2]])
		}
		k := ""
		if b[4] == 1 {
			k = fmt.Sprintf("b%d", b[5])
		} else if b[4] == 2 {
			k = fmt.Sprintf("a%d", b[5])
		}
		if que != "" && k != "" && r[k] == "" {
			r[k] = que
		}
	}
	return r
}

func hiloSdl(d *windows.DLL, piden chan chan []Mando, parar chan struct{}) {
	runtime.LockOSThread()
	// El hilo no se devuelve: se acaba con la función, y con él lo que SDL haya dejado en él
	u := func(f string, a ...uintptr) uintptr {
		p, err := d.FindProc(f)
		if err != nil {
			return 0
		}
		r, _, _ := p.Call(a...)
		return r
	}
	texto := func(s string) uintptr {
		p, _ := windows.BytePtrFromString(s)
		aquiSdl.textos = append(aquiSdl.textos, p)
		return uintptr(unsafe.Pointer(p))
	}
	for k, v := range map[string]string{
		// Con el juego delante, este programa está detrás
		"SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS": "1", "SDL_JOYSTICK_THREAD": "1",
		// Solo se mira: nada de cambiar el modo del mando, que es cosa del emulador
		"SDL_JOYSTICK_ENHANCED_REPORTS": "0",
	} {
		u("SDL_SetHint", texto(k), texto(v))
	}
	const gamepad = 0x2000
	u("SDL_Init", gamepad)
	defer u("SDL_Quit")
	abiertos := map[uint32]uintptr{}
	lista := func() []Mando {
		n := &aquiSdl.n
		*n = 0
		p := u("SDL_GetGamepads", uintptr(unsafe.Pointer(n)))
		if p == 0 {
			return nil
		}
		defer u("SDL_free", p)
		r := []Mando{}
		siguen := map[uint32]bool{}
		for _, id := range unsafe.Slice((*uint32)(ajeno(p)), int(*n)) {
			u("SDL_GetGamepadGUIDForID", uintptr(unsafe.Pointer(&aquiSdl.guid)), uintptr(id))
			g := aquiSdl.guid
			m := Mando{Sdl: true, Guid: fmt.Sprintf("%x", g), Vid: int(uint16(u("SDL_GetGamepadVendorForID", uintptr(id)))), Pid: int(uint16(u("SDL_GetGamepadProductForID", uintptr(id))))}
			if s := u("SDL_GetGamepadNameForID", uintptr(id)); s != 0 {
				m.Nombre = windows.BytePtrToString((*byte)(ajeno(s)))
			}
			r = append(r, m)
			siguen[id] = true
			g1 := abiertos[id]
			if g1 == 0 {
				if g1 = u("SDL_OpenGamepad", uintptr(id)); g1 == 0 {
					continue
				}
				// Los de Xbox ya se leen por XInput
				if !m.deXbox() {
					abiertos[id] = g1
				}
			}
			r[len(r)-1].Atado = atado(u, g1)
			if abiertos[id] == 0 {
				u("SDL_CloseGamepad", g1)
			}
		}
		for id, g := range abiertos {
			if !siguen[id] {
				u("SDL_CloseGamepad", g)
				delete(abiertos, id)
			}
		}
		return r
	}
	// De los números de SDL a los de la app
	// El 20 es apretar el panel de un mando de PlayStation
	de := [21]int{0, 1, 2, 3, 8, -1, 9, 10, 11, 4, 5, 12, 13, 14, 15, -1, -1, -1, -1, -1, 16}
	toca := time.NewTicker(10 * time.Millisecond)
	defer toca.Stop()
	for i := 0; ; i++ {
		select {
		case <-parar:
			for _, g := range abiertos {
				u("SDL_CloseGamepad", g)
			}
			return
		case r := <-piden:
			u("SDL_UpdateGamepads")
			r <- lista()
		case <-toca.C:
			u("SDL_UpdateGamepads")
			// Se pregunta por cada botón: los avisos que va dejando no los recoge nadie
			u("SDL_FlushEvents", 0, 0xFFFF)
			// Uno que se conecte a media partida
			if i%200 == 199 {
				lista()
			}
			var b uint32
			var derecha [2]int16
			for _, g := range abiertos {
				for k, n := range de {
					if n >= 0 && byte(u("SDL_GetGamepadButton", g, uintptr(k))) != 0 {
						b |= 1 << n
					}
				}
				for k, n := range map[uintptr]int{4: 6, 5: 7} {
					if int16(u("SDL_GetGamepadAxis", g, k)) > 16000 {
						b |= 1 << n
					}
				}
				x, y := int16(u("SDL_GetGamepadAxis", g, 2)), int16(u("SDL_GetGamepadAxis", g, 3))
				if int(x)*int(x)+int(y)*int(y) > int(derecha[0])*int(derecha[0])+int(derecha[1])*int(derecha[1]) {
					derecha = [2]int16{x, y}
				}
			}
			sdl.Lock()
			sdl.botones, sdl.derecha = b, derecha
			sdl.Unlock()
		}
	}
}

// mandosSdl: los que hay conectados. A partir de aquí se leen sus botones, hasta dejarSdl
func mandosSdl() []Mando {
	sdl.Lock()
	if sdl.parar == nil {
		if sdl.dll == nil {
			d, err := abrirSdl()
			if err != nil {
				sdl.Unlock()
				anotar("Sin SDL: %v", err)
				return nil
			}
			sdl.dll = d
		}
		sdl.piden, sdl.parar = make(chan chan []Mando), make(chan struct{})
		go hiloSdl(sdl.dll, sdl.piden, sdl.parar)
	}
	piden := sdl.piden
	sdl.Unlock()
	r := make(chan []Mando, 1)
	select {
	case piden <- r:
	case <-time.After(5 * time.Second):
		anotar("SDL no contesta")
		return nil
	}
	select {
	case m := <-r:
		return m
	case <-time.After(5 * time.Second):
		// Un mando a medio desconectar: el juego se abre igual
		anotar("SDL no dice qué mandos hay")
		return nil
	}
}

func botonesSdl() uint32 {
	sdl.Lock()
	defer sdl.Unlock()
	return sdl.botones
}

func dejarSdl() {
	sdl.Lock()
	defer sdl.Unlock()
	if sdl.parar != nil {
		close(sdl.parar)
		sdl.parar, sdl.piden, sdl.botones = nil, nil, 0
		sdl.derecha = [2]int16{}
	}
}

// tocado: el último mando de Xbox en el que se ha pulsado algo, más uno
var tocado atomic.Int32

// mirarXinput mira en cuál de los cuatro sitios hay mando, y si tiene algo pulsado
func mirarXinput(mira func(i uintptr) bool, hay func(i uintptr, si bool)) {
	if pLee.Find() != nil {
		return
	}
	for i := uintptr(0); i < 4; i++ {
		if !mira(i) {
			continue
		}
		var e struct {
			paquete uint32
			botones uint16
			resto   [10]byte
		}
		x, _, _ := pLee.Call(i, uintptr(unsafe.Pointer(&e)))
		hay(i, x == 0)
		if x == 0 && e.botones != 0 {
			tocado.Store(int32(i) + 1)
		}
	}
}

// ultimoXinput: de los mandos de Xbox que hay, el último que se ha tocado; si no se sabe, el primero, o -1
func ultimoXinput() int {
	r, sigue := -1, false
	mirarXinput(func(uintptr) bool { return true }, func(i uintptr, si bool) {
		if si && r < 0 {
			r = int(i)
		}
		sigue = sigue || si && int32(i)+1 == tocado.Load()
	})
	if t := int(tocado.Load()) - 1; t >= 0 && sigue {
		return t
	}
	return r
}

// seguirMandos: con la app delante. La página ve dos mandos de Xbox con el mismo nombre, y para abrir el juego hay que saber cuál es
func seguirMandos(fin <-chan struct{}, viva func() bool) {
	var hay [4]bool
	for v := 0; ; v++ {
		select {
		case <-fin:
			return
		case <-time.After(40 * time.Millisecond):
		}
		if jugando() || !viva() {
			continue
		}
		// Preguntar por un sitio vacío es lento: de vez en cuando
		mirarXinput(func(i uintptr) bool { return hay[i] || v%50 == 0 }, func(i uintptr, si bool) { hay[i] = si })
	}
}
