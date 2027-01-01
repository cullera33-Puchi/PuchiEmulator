// La PlayStation 3, con RPCS3 (GPLv2). Solo se juega en el ordenador. Un juego es una carpeta con su PS3_GAME, o una imagen .iso ya
// descifrada. El firmware de la consola lo pone el usuario: Sony lo da en su web
package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// juegoPs3: el nombre y el código de la carpeta de un juego, de su PARAM.SFO
func juegoPs3(d string) (titulo, serie string, ok bool) {
	b, err := os.ReadFile(filepath.Join(d, "PS3_GAME", "PARAM.SFO"))
	if err != nil || len(b) < 20 || !bytes.HasPrefix(b, []byte("\x00PSF")) {
		return
	}
	u := func(i int) int {
		if i < 0 || i+4 > len(b) {
			return -1
		}
		return int(binary.LittleEndian.Uint32(b[i:]))
	}
	claves, datos, n := u(8), u(12), u(16)
	for i := 0; i < n && i < 256; i++ {
		e := 20 + i*16
		if e+16 > len(b) {
			break
		}
		k, l, p := claves+int(binary.LittleEndian.Uint16(b[e:])), u(e+4), datos+u(e+12)
		if k < 0 || k >= len(b) || l < 0 || p < 0 || p+l > len(b) {
			continue
		}
		c, _, _ := bytes.Cut(b[k:], []byte{0})
		v := strings.TrimSpace(strings.ReplaceAll(strings.TrimRight(string(b[p:p+l]), "\x00"), "\n", " "))
		switch string(c) {
		case "TITLE":
			titulo = v
		case "TITLE_ID":
			serie = v
		}
	}
	return titulo, serie, true
}

// carpetaPs3: la de un juego que no es un fichero. Se guarda con el nombre de la carpeta y «.ps3»
func carpetaPs3(j *JuegoApp) string {
	if j.Sistema != "ps3" || !strings.EqualFold(filepath.Ext(j.Fichero), ".ps3") {
		return ""
	}
	n := filepath.Base(sinExtension(j.Fichero))
	if n == "." || n == ".." {
		return ""
	}
	d := filepath.Join(carpetaJuegos(leerConfig()), lleva["ps3"].carpeta, n)
	if _, _, ok := juegoPs3(d); !ok {
		return ""
	}
	return d
}

// carpetasPs3: los juegos en carpeta que hay
func carpetasPs3(c *Config) []Nuevo {
	r := []Nuevo{}
	raiz := filepath.Join(carpetaJuegos(c), lleva["ps3"].carpeta)
	es, _ := os.ReadDir(raiz)
	for _, e := range es {
		d := filepath.Join(raiz, e.Name())
		if t, s, ok := juegoPs3(d); ok {
			var tam int64
			filepath.WalkDir(d, func(_ string, f fs.DirEntry, err error) error {
				if err == nil && !f.IsDir() {
					if i, err := f.Info(); err == nil {
						tam += i.Size()
					}
				}
				return nil
			})
			r = append(r, Nuevo{Ruta: d, Nombre: e.Name() + ".ps3", Titulo: t, Sistema: "ps3", Tam: tam, Serie: s})
		}
	}
	return r
}

func conFirmware(e *Emulador) bool {
	return hay(filepath.Join(e.Datos, "dev_flash", "vsh", "etc", "version.txt"))
}

// ponerFirmware: lo instala el propio RPCS3, sin su ventana
func ponerFirmware(e *Emulador, pup string) error {
	o := oculto(ejecutable(e), "--no-gui", "--installfw", pup)
	o.Dir = e.Exe
	if err := o.Start(); err != nil {
		return err
	}
	acaba := make(chan error, 1)
	go func() { acaba <- o.Wait() }()
	// Al terminar se queda abierto, con un aviso
	for t := time.Now(); time.Since(t) < 10*time.Minute; time.Sleep(time.Second) {
		select {
		case <-acaba:
			if conFirmware(e) {
				return nil
			}
			return errors.New("RPCS3 no ha podido instalar el firmware.")
		default:
		}
		if conFirmware(e) {
			// Escribe la versión antes que el resto
			time.Sleep(15 * time.Second)
			pedirCierre(o.Process.Pid)
			select {
			case <-acaba:
			case <-time.After(10 * time.Second):
				o.Process.Kill()
				<-acaba
			}
			return nil
		}
	}
	o.Process.Kill()
	return errors.New("El firmware tarda demasiado en instalarse.")
}

// ajustesPs3: un fichero de ajustes propio para cada vez que se abre, y los del usuario no se tocan
func ajustesPs3(m Imagen) string {
	t := "Video:\n"
	if m.Escala > 0 {
		t += fmt.Sprintf("  Resolution Scale: %d\n", m.Escala*100)
	}
	if m.Mejora == "nitida" {
		t += "  Output Scaling Mode: FidelityFX Super Resolution\n"
	}
	// La pantalla completa exclusiva no dejaría salir el menú encima
	return t + "  Vulkan:\n    Exclusive Fullscreen Mode: Disable\nSystem:\n  Language: Spanish\nMiscellaneous:\n  Exit RPCS3 when process finishes: true\n"
}

const mandoPs3 = `Player 1 Input:
  Handler: XInput
  Device: "XInput Pad #1"
  Config:
    Left Stick Left: LS X-
    Left Stick Down: LS Y-
    Left Stick Right: LS X+
    Left Stick Up: LS Y+
    Right Stick Left: RS X-
    Right Stick Down: RS Y-
    Right Stick Right: RS X+
    Right Stick Up: RS Y+
    Start: Start
    Select: Back
    PS Button: Guide
    Square: X
    Cross: A
    Circle: B
    Triangle: Y
    Left: Left
    Down: Down
    Right: Right
    Up: Up
    R1: RB
    R2: RT
    R3: RS
    L1: LB
    L2: LT
    L3: LS
`
