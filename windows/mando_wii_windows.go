//go:build windows

// Emparejar el mando de la Wii: los pasos son los de Dolphin (Core/HW/WiimoteReal/IOWin.cpp, GPLv2 o posterior, del proyecto Dolphin). Con
// el botón rojo, el mando espera por clave la dirección del Bluetooth de la máquina, y eso la ventana de Windows no lo sabe hacer
package main

import (
	"fmt"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	bth             = windows.NewLazySystemDLL("bthprops.cpl")
	primeraRadio    = bth.NewProc("BluetoothFindFirstRadio")
	siguienteRadio  = bth.NewProc("BluetoothFindNextRadio")
	cerrarRadios    = bth.NewProc("BluetoothFindRadioClose")
	datosRadio      = bth.NewProc("BluetoothGetRadioInfo")
	primerAparato   = bth.NewProc("BluetoothFindFirstDevice")
	siguienteApar   = bth.NewProc("BluetoothFindNextDevice")
	cerrarAparatos  = bth.NewProc("BluetoothFindDeviceClose")
	autenticar      = bth.NewProc("BluetoothAuthenticateDevice")
	serviciosDe     = bth.NewProc("BluetoothEnumerateInstalledServices")
	ponerServicio   = bth.NewProc("BluetoothSetServiceState")
	quitarAparato   = bth.NewProc("BluetoothRemoveDevice")
	cfgmgr          = windows.NewLazySystemDLL("cfgmgr32.dll")
	tamInterfaces   = cfgmgr.NewProc("CM_Get_Device_Interface_List_SizeW")
	listaInterfaces = cfgmgr.NewProc("CM_Get_Device_Interface_ListW")
	guidHid         = windows.GUID{Data1: 0x4D1E55B2, Data2: 0xF16F, Data3: 0x11CF, Data4: [8]byte{0x88, 0xCB, 0x00, 0x11, 0x11, 0x00, 0x00, 0x30}}
	servicioHid     = windows.GUID{Data1: 0x00001124, Data2: 0x0000, Data3: 0x1000, Data4: [8]byte{0x80, 0x00, 0x00, 0x80, 0x5F, 0x9B, 0x34, 0xFB}}
)

// Las cuatro de bluetoothapis.h, con sus huecos
type (
	btRadios struct{ tam uint32 }
	btRadio  struct {
		tam       uint32
		_         uint32
		direccion [8]byte
		nombre    [248]uint16
		clase     uint32
		_         [2]uint16
	}
	btBusca struct {
		tam                                                  uint32
		autenticados, recordados, nuevos, conectados, llamar int32
		tope                                                 uint8
		_                                                    [7]byte
		radio                                                windows.Handle
	}
	btAparato struct {
		tam                               uint32
		_                                 uint32
		direccion                         [8]byte
		clase                             uint32
		conectado, recordado, autenticado int32
		visto, usado                      [8]uint16
		nombre                            [248]uint16
	}
)

// deLaWii: el mando, también el que lleva dentro el Motion Plus. El Pro de la Wii U se llama casi igual y no es uno de estos
func deLaWii(n string) bool { return n == "Nintendo RVL-CNT-01" || n == "Nintendo RVL-CNT-01-TR" }

func cadaRadio(f func(r windows.Handle, d *btRadio)) (hay bool) {
	p := btRadios{tam: uint32(unsafe.Sizeof(btRadios{}))}
	var r windows.Handle
	busca, _, _ := primeraRadio.Call(uintptr(unsafe.Pointer(&p)), uintptr(unsafe.Pointer(&r)))
	if busca == 0 {
		return false
	}
	defer cerrarRadios.Call(busca)
	for {
		d := btRadio{tam: uint32(unsafe.Sizeof(btRadio{}))}
		if x, _, _ := datosRadio.Call(uintptr(r), uintptr(unsafe.Pointer(&d))); x == 0 {
			hay = true
			f(r, &d)
		}
		windows.CloseHandle(r)
		if x, _, _ := siguienteRadio.Call(busca, uintptr(unsafe.Pointer(&r))); x == 0 {
			return hay
		}
	}
}

// cadaMando: los de la Wii que conoce Windows y, con `llamar`, los que contesten en unos cuatro segundos
func cadaMando(r windows.Handle, llamar bool, f func(a *btAparato)) {
	b := btBusca{tam: uint32(unsafe.Sizeof(btBusca{})), autenticados: 1, recordados: 1, nuevos: 1, conectados: 1, radio: r}
	if llamar {
		b.llamar, b.tope = 1, 3
	}
	a := btAparato{tam: uint32(unsafe.Sizeof(btAparato{}))}
	busca, _, _ := primerAparato.Call(uintptr(unsafe.Pointer(&b)), uintptr(unsafe.Pointer(&a)))
	if busca == 0 {
		return
	}
	defer cerrarAparatos.Call(busca)
	for {
		if deLaWii(syscall.UTF16ToString(a.nombre[:])) {
			f(&a)
		}
		if x, _, _ := siguienteApar.Call(busca, uintptr(unsafe.Pointer(&a))); x == 0 {
			return
		}
	}
}

func emparejarUno(r windows.Handle, d *btRadio, a *btAparato) error {
	// La clave son los seis bytes de la dirección, tal cual, y puede llevar ceros
	var clave [6]uint16
	for i := range clave {
		clave[i] = uint16(d.direccion[i])
	}
	if x, _, _ := autenticar.Call(0, uintptr(r), uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&clave[0])), 6); x != 0 {
		return fmt.Errorf("sin autenticar: %d", x)
	}
	// Sin esto, el mando no se acuerda de la máquina
	var n uint32
	if x, _, _ := serviciosDe.Call(uintptr(r), uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&n)), 0); x != 0 && x != uintptr(windows.ERROR_MORE_DATA) {
		return fmt.Errorf("sin servicios: %d", x)
	}
	if x, _, _ := ponerServicio.Call(uintptr(r), uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&servicioHid)), 1); x != 0 {
		return fmt.Errorf("sin activar: %d", x)
	}
	return nil
}

// wiiConectados: los que contestan ahora mismo. Por Bluetooth lo dice Windows, que guarda minutos lo demás de uno ya apagado. Un receptor por
// USB enseña siempre sus cuatro sitios, haya mando o no: se les pide cómo están, y el que está vacío no lo admite
func wiiConectados() int {
	hay := 0
	cadaRadio(func(r windows.Handle, _ *btRadio) {
		cadaMando(r, false, func(a *btAparato) {
			if a.conectado != 0 {
				hay++
			}
		})
	})
	var n uint32
	if x, _, _ := tamInterfaces.Call(uintptr(unsafe.Pointer(&n)), uintptr(unsafe.Pointer(&guidHid)), 0, 0); x != 0 || n < 2 {
		return hay
	}
	b := make([]uint16, n)
	if x, _, _ := listaInterfaces.Call(uintptr(unsafe.Pointer(&guidHid)), 0, uintptr(unsafe.Pointer(&b[0])), uintptr(n), 0); x != 0 {
		return hay
	}
	for _, r := range strings.Split(strings.ToLower(string(utf16Runas(b))), "\x00") {
		if strings.Contains(r, "vid_057e") && (strings.Contains(r, "pid_0306") || strings.Contains(r, "pid_0330")) && contesta(r) {
			hay++
		}
	}
	return hay
}

// contesta: si hay un mando detrás. El 0x15 es «dime cómo estás»
func contesta(ruta string) bool {
	p, err := windows.UTF16PtrFromString(ruta)
	if err != nil {
		return false
	}
	h, err := windows.CreateFile(p, windows.GENERIC_READ|windows.GENERIC_WRITE, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OVERLAPPED, 0)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(h)
	e, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(e)
	// Fuera de la pila: Windows escribe aquí después de volver
	o := &windows.Overlapped{HEvent: e}
	d := make([]byte, 22)
	d[0] = 0x15
	var n uint32
	err = windows.WriteFile(h, d, &n, o)
	if err == windows.ERROR_IO_PENDING {
		if x, _ := windows.WaitForSingleObject(e, 500); x != windows.WAIT_OBJECT_0 {
			windows.CancelIoEx(h, o)
		}
		err = windows.GetOverlappedResult(h, o, &n, true)
	}
	runtime.KeepAlive(d)
	return err == nil
}

func utf16Runas(b []uint16) []rune {
	r := make([]rune, len(b))
	for i, x := range b {
		r[i] = rune(x)
	}
	return r
}

// buscarMandosWii: «mirar», solo los que hay; «olvidar», los que Windows recuerda y no están; y, sin nada, emparejar uno
func buscarMandosWii(que string) MandosWii {
	var m MandosWii
	if bth.Load() != nil {
		m.Error = "esta Windows no trae Bluetooth"
		return m
	}
	m.Bluetooth = cadaRadio(func(r windows.Handle, _ *btRadio) {
		cadaMando(r, false, func(a *btAparato) {
			if a.conectado != 0 {
				return
			}
			// Los que recuerda a medias no se pueden volver a conectar
			if que == "olvidar" || que == "" && a.recordado != 0 && a.autenticado == 0 {
				quitarAparato.Call(uintptr(unsafe.Pointer(&a.direccion)))
				return
			}
			if a.autenticado != 0 {
				m.Recordados++
			}
		})
	})
	m.Conectados = wiiConectados()
	if que != "" || !m.Bluetooth {
		return m
	}
	antes := m.Conectados
	for fin := time.Now().Add(topeMandoWii); time.Now().Before(fin) && m.Emparejados == 0; {
		cadaRadio(func(r windows.Handle, d *btRadio) {
			cadaMando(r, true, func(a *btAparato) {
				// Uno ya emparejado se conecta él solo al encenderlo
				if a.conectado != 0 || a.autenticado != 0 {
					return
				}
				if err := emparejarUno(r, d, a); err != nil {
					m.Error = err.Error()
					return
				}
				m.Emparejados++
			})
		})
		if m.Conectados = wiiConectados(); m.Conectados > antes {
			break
		}
	}
	// Windows tarda un poco en tenerlo listo
	for i := 0; i < 20 && m.Emparejados > 0 && m.Conectados <= antes; i++ {
		time.Sleep(250 * time.Millisecond)
		m.Conectados = wiiConectados()
	}
	return m
}
