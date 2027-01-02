package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMandoDeLaWii(t *testing.T) {
	d := ordenador(t)
	for s, m := range map[string]string{"RSBP01": wiiClasico, "SMNP01": wiiHorizontal, "RMGP01": wiiNunchuk, "": wiiNunchuk, "R": wiiNunchuk} {
		if mandoWiiDe(s) != m {
			t.Errorf("%s: %s", s, mandoWiiDe(s))
		}
	}
	g := &Emulador{Clave: "dolphin", Datos: filepath.Join(d, "dol")}
	f := filepath.Join(d, "dol", "Config", "WiimoteNew.ini")
	ver := func(m Imagen) (string, string) {
		m.Wii = true
		a, err := ponerJuego(g, m, nil)
		bien(t, err)
		b, err := os.ReadFile(f)
		bien(t, err)
		volverImagen()
		return string(b), strings.Join(a, " ")
	}
	tiene := func(t *testing.T, b string, l ...string) {
		t.Helper()
		for _, x := range l {
			if !strings.Contains(b, x+"\r\n") {
				t.Errorf("falta «%s» en\n%s", x, b)
			}
		}
	}
	// Con los controles de la consola: la palanca derecha apunta, y sin giroscopio
	b, _ := ver(Imagen{MandoWii: wiiNunchuk})
	tiene(t, b, "Source = 1", "Device = XInput/0/Gamepad", "Extension = Nunchuk", "Buttons/A = `Button A`", "IR/Up = `Right Y+`", "IR/Relative Input = True", "Nunchuk/Stick/Left = `Left X-`", "Nunchuk/Buttons/Z = `Trigger L`")
	if strings.Contains(b, "Gyro") || strings.Contains(b, "Sideways") {
		t.Error(b)
	}
	// Con el de PlayStation 5, además, moviéndolo
	b, _ = ver(Imagen{MandoWii: wiiNunchuk, mando: Mando{Sdl: true, Nombre: "DualSense Wireless Controller", Vid: 0x54c, Pid: 0xce6}})
	tiene(t, b, "Device = SDL/0/DualSense Wireless Controller", "Buttons/A = `Button S`", "IMUGyroscope/Yaw Left = `Gyro Yaw Left`", "IMUAccelerometer/Forward = `Accel Forward`", "IMUIR/Recenter = `Thumb R`")
	b, _ = ver(Imagen{MandoWii: wiiHorizontal})
	tiene(t, b, "Options/Sideways Wiimote = True", "Buttons/2 = `Button A`", "D-Pad/Left = `Pad W` | `Left X-`")
	b, a := ver(Imagen{MandoWii: wiiReal})
	tiene(t, b, "[Wiimote1]", "Source = 2")
	if strings.Contains(b, "Device") || !strings.Contains(a, "WiimoteContinuousScanning=True") {
		t.Error(a, b)
	}
	b, a = ver(Imagen{MandoWii: wiiClasico})
	tiene(t, b, "Extension = Classic")
	if strings.Contains(a, "Scanning") {
		t.Error(a)
	}
	// Nada repetido: Dolphin se queda con una de las dos
	for _, m := range []string{wiiNunchuk, wiiHorizontal, wiiReal} {
		vistas := map[string]bool{}
		for _, l := range strings.Split(strings.Split(Mando{Sdl: true}.wiimote(m), "[Wiimote2]")[0], "\r\n") {
			k, _, si := strings.Cut(l, " = ")
			if si && vistas[k] {
				t.Errorf("%s: %s dos veces", m, k)
			}
			vistas[k] = true
		}
	}
	if _, err := ponerJuego(g, Imagen{MandoWii: "../x"}, nil); err == nil {
		t.Error("vale cualquier cosa")
	}
}

func TestMandoDeLaWiiEnCemu(t *testing.T) {
	d := ordenador(t)
	e := &Emulador{Clave: "cemu", Datos: filepath.Join(d, "cemu")}
	f := filepath.Join(d, "cemu", "controllerProfiles", "controller1.xml")
	poner(t, f, []byte("el suyo"))
	for m, q := range map[string]string{"": "el suyo", wiiReal: "<device_type>5<", wiiRealNun: "<device_type>6<"} {
		_, err := ponerJuego(e, Imagen{MandoWii: m}, nil)
		bien(t, err)
		if b, _ := os.ReadFile(f); !strings.Contains(string(b), q) {
			t.Errorf("%q: %s", m, b)
		}
		volverImagen()
		if b, _ := os.ReadFile(f); string(b) != "el suyo" {
			t.Errorf("%q: no ha vuelto el suyo", m)
		}
	}
}

func TestElDeLaWiiNoEsUnMandoMas(t *testing.T) {
	wii, ps5 := Mando{Sdl: true, Nombre: "Wii", Vid: 0x057e, Pid: 0x0306}, Mando{Sdl: true, Nombre: "PS5", Vid: 0x54c, Pid: 0xce6}
	if m := elegirMando("", []Mando{wii, ps5}, 0); m.Nombre != "PS5" {
		t.Errorf("%+v", m)
	}
	if m := elegirMando("Nintendo (Vendor: 057e Product: 0306)", []Mando{wii}, 1); m.Sdl || m.Indice != 1 {
		t.Errorf("%+v", m)
	}
}
