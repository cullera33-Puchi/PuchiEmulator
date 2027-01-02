// La PlayStation 3, con RPCS3 (GPLv2). Solo se juega en el ordenador. Un juego es una carpeta con su PS3_GAME, o una imagen .iso ya
// descifrada. El firmware de la consola lo pone el usuario: Sony lo da en su web
package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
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

func conFirmware(e *Emulador) bool {
	return hay(filepath.Join(e.Datos, "dev_flash", "vsh", "etc", "version.txt"))
}

// conRpcs3: RPCS3 haciendo algo sin ventana. Con «--no-gui» no instala nada: tiene que ser «--headless», que se cierra al acabar
// pararPkg: la cancelación del juego que se está abriendo
var pararPkg <-chan struct{}

func conRpcs3(e *Emulador, plazo time.Duration, args ...string) error {
	o := oculto(ejecutable(e), append([]string{"--headless"}, args...)...)
	o.Dir = e.Exe
	if err := o.Start(); err != nil {
		return err
	}
	acaba := make(chan error, 1)
	go func() { acaba <- o.Wait() }()
	select {
	case err := <-acaba:
		return err
	case <-pararPkg:
		o.Process.Kill()
		<-acaba
		return errParado
	case <-time.After(plazo):
		o.Process.Kill()
		<-acaba
		return errors.New("tarda demasiado")
	}
}

func ponerFirmware(e *Emulador, pup string) error {
	err := conRpcs3(e, 15*time.Minute, "--installfw", pup)
	if conFirmware(e) {
		return nil
	}
	anotar("Firmware de PlayStation 3 sin poner: %v", err)
	return errors.New("RPCS3 no ha podido instalar el firmware.")
}

/* ---- Los juegos en .pkg, los de la tienda ---- */

var reContenido = regexp.MustCompile(`^[A-Z]{2}\d{4}-([A-Z]{4}\d{5})_\d\d-`)

// seriePkg: el código del juego de un paquete. Va en la cabecera, sin cifrar
func seriePkg(ruta string) string {
	f, err := os.Open(ruta)
	if err != nil {
		return ""
	}
	defer f.Close()
	b := make([]byte, 0x60)
	if _, err := io.ReadFull(f, b); err != nil || !bytes.HasPrefix(b, []byte("\x7fPKG")) {
		return ""
	}
	if m := reContenido.FindSubmatch(b[0x30:]); m != nil {
		return string(m[1])
	}
	return ""
}

func discoDuroPs3(e *Emulador, serie string) string {
	return filepath.Join(e.Datos, "dev_hdd0", "game", serie)
}

// aMedias: un paquete que se ha empezado a instalar y no se sabe que haya acabado
const aMedias = -1

var instalarPkg = func(e *Emulador, ruta string) error { return conRpcs3(e, 40*time.Minute, "--installpkg", ruta) }

// ponerPkg instala en RPCS3 el paquete de un juego, si no lo está, y da qué hay que abrir. Las licencias (.rap) que haya a su lado van con él
func ponerPkg(e *Emulador, ruta string) (string, error) {
	s := seriePkg(ruta)
	if s == "" {
		return "", errors.New("Ese .pkg no es de un juego de PlayStation 3.")
	}
	raps, _ := filepath.Glob(filepath.Join(filepath.Dir(ruta), "*.[rR][aA][pP]"))
	for _, r := range raps {
		b, err := os.ReadFile(r)
		if err != nil || len(b) != 16 {
			continue
		}
		if d := filepath.Join(e.Datos, "dev_hdd0", "home", "00000001", "exdata", sinExtension(filepath.Base(r))+".rap"); !hay(d) {
			if err := escribir(d, b); err != nil {
				return "", err
			}
		}
	}
	x := filepath.Join(discoDuroPs3(e, s), "USRDIR", "EBOOT.BIN")
	// Se apunta antes de empezar: si se va la luz a mitad, el programa del juego puede estar y faltarle lo demás
	puestos := map[string]int64{}
	leerJSON("paquetes-ps3.json", &puestos)
	n := filepath.Base(ruta)
	if !hay(x) || puestos[n] == aMedias {
		puestos[n] = aMedias
		if err := guardarJSON("paquetes-ps3.json", puestos); err != nil {
			return "", err
		}
		if i, err := os.Stat(ruta); err == nil {
			if libre := espacioLibre(e.Exe); libre > 0 && libre < i.Size()+(1<<30) {
				return "", fmt.Errorf("No cabe: hacen falta %d GB libres.", (i.Size()>>30)+2)
			}
		}
		if err := instalarPkg(e, ruta); err != nil {
			anotar("Instalando un .pkg: %v", err)
			if errors.Is(err, errParado) {
				return "", err
			}
			return "", errors.New("El juego no se ha instalado entero. Vuelve a abrirlo para probar otra vez.")
		}
		if !hay(x) {
			return "", errors.New("RPCS3 no ha podido instalar el juego.")
		}
		delete(puestos, n)
		guardarJSON("paquetes-ps3.json", puestos)
	}
	return x, nil
}

// ponerPaquetesDe instala las actualizaciones y los contenidos de un juego que haya en «Actualizaciones», una vez cada uno
func ponerPaquetesDe(c *Config, e *Emulador, serie string) {
	if serie == "" {
		return
	}
	puestos := map[string]int64{}
	leerJSON("paquetes-ps3.json", &puestos)
	l, _ := filepath.Glob(filepath.Join(carpetaJuegos(c), lleva["ps3"].carpeta, "Actualizaciones", "*.[pP][kK][gG]"))
	// Por su nombre, que lleva la versión: una se pone encima de la otra
	sort.Strings(l)
	for _, f := range l {
		i, err := os.Stat(f)
		if err != nil || enNube(f) || seriePkg(f) != serie || puestos[filepath.Base(f)] == i.Size() {
			continue
		}
		if err := conRpcs3(e, 40*time.Minute, "--installpkg", f); err != nil {
			anotar("Actualización de PlayStation 3 sin poner: %v", err)
			if errors.Is(err, errParado) {
				return
			}
			continue
		}
		puestos[filepath.Base(f)] = i.Size()
		guardarJSON("paquetes-ps3.json", puestos)
	}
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
