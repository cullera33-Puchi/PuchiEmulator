//go:build windows && app

package main

import (
	"os"
	"testing"
	"time"
	"unsafe"
)

// Un mando que imita la propia SDL: se ve, se reconoce y se leen sus botones
func TestSdl(t *testing.T) {
	// Windows no deja borrar la DLL mientras siga cargada: en una carpeta aparte, que no se mira si se queda
	casa, err := os.MkdirTemp("", "puchi-sdl")
	bien(t, err)
	t.Setenv("LOCALAPPDATA", casa)
	defer os.RemoveAll(casa)
	d, err := abrirSdl()
	bien(t, err)
	t0 := time.Now()
	t.Log(mandosSdl(), time.Since(t0))
	u := func(f string, a ...uintptr) uintptr { r, _, _ := d.MustFindProc(f).Call(a...); return r }
	nombre := append([]byte("Mando de prueba"), 0)
	desc := struct {
		version                                                   uint32
		tipo, _, vendor, product, ejes, botones, bolas, sombreros uint16
		tactiles, sensores                                        uint16
		_                                                         [2]uint16
		mascaraBotones, mascaraEjes                               uint32
		nombre                                                    uintptr
		resto                                                     [11]uintptr
	}{tipo: 1, vendor: 0x1234, product: 0x5678, ejes: 6, botones: 15, nombre: uintptr(unsafe.Pointer(&nombre[0]))}
	desc.version = uint32(unsafe.Sizeof(desc))
	id := u("SDL_AttachVirtualJoystick", uintptr(unsafe.Pointer(&desc)))
	t.Log("imitado", uint32(id), desc.version)
	time.Sleep(300 * time.Millisecond)
	l := mandosSdl()
	t.Log(l)
	if len(l) == 0 || l[len(l)-1].Nombre != "Mando de prueba" || l[len(l)-1].Vid != 0x1234 || len(l[len(l)-1].Guid) != 32 {
		t.Fatal("no se ve")
	}
	if x := l[len(l)-1].Atado; x["b0"] == "" || x["a0"] == "" {
		t.Fatal("sin la tabla", x)
	}
	dejarSdl()
	time.Sleep(200 * time.Millisecond)
	d.Release()
}
