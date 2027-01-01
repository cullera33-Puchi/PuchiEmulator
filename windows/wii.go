// La Wii, con un mando normal: el juego lo ve como el mando clásico y como el de GameCube. Apuntar y mover el mando de la Wii,
// pendiente
package main

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// mandoWii: WiimoteNew.ini entero, con el mando clásico puesto. Los nombres son los de Dolphin
func mandoWii() string {
	t := "[Wiimote1]\r\nSource = 1\r\nDevice = XInput/0/Gamepad\r\nExtension = Classic\r\nRumble/Motor = `Motor L` | `Motor R`\r\n"
	pon := func(k, v string) { t += "Classic/" + k + " = " + v + "\r\n" }
	for _, x := range [][2]string{{"A", "Button B"}, {"B", "Button A"}, {"X", "Button Y"}, {"Y", "Button X"}, {"ZL", "Shoulder L"}, {"ZR", "Shoulder R"}, {"Home", "Thumb R"}} {
		pon("Buttons/"+x[0], "`"+x[1]+"`")
	}
	pon("Buttons/-", "Back & !Start")
	pon("Buttons/+", "Start & !Back")
	for _, x := range []string{"Left", "Right"} {
		for _, d := range [][2]string{{"Up", "Y+"}, {"Down", "Y-"}, {"Left", "X-"}, {"Right", "X+"}} {
			pon(x+" Stick/"+d[0], "`"+x+" "+d[1]+"`")
		}
	}
	for _, x := range []string{"L", "R"} {
		pon("Triggers/"+x, "`Trigger "+x+"`")
		pon("Triggers/"+x+"-Analog", "`Trigger "+x+"`")
	}
	for _, d := range [][2]string{{"Up", "N"}, {"Down", "S"}, {"Left", "W"}, {"Right", "E"}} {
		pon("D-Pad/"+d[0], "`Pad "+d[1]+"`")
	}
	return t + "[Wiimote2]\r\nSource = 0\r\n[Wiimote3]\r\nSource = 0\r\n[Wiimote4]\r\nSource = 0\r\n"
}

// discoDe: de qué consola es un disco, por su cabecera: «gc», «wii» o nada si no lo es o no se sabe. Y su código, si se ve
func discoDe(ruta string) (sistema, serie string) {
	f, err := os.Open(ruta)
	if err != nil {
		return "", ""
	}
	defer f.Close()
	b := make([]byte, 0x400)
	n, _ := io.ReadFull(f, b)
	b = b[:n]
	mira := func(d int) (string, string) {
		if len(b) < d+32 {
			return "", ""
		}
		c := b[d:]
		s := ""
		if bytes.Equal(c[28:32], []byte{0xc2, 0x33, 0x9f, 0x3d}) {
			s = "gc"
		} else if bytes.Equal(c[24:28], []byte{0x5d, 0x1c, 0x9e, 0xa3}) {
			s = "wii"
		} else {
			return "", ""
		}
		if esCodigo(c[:6]) {
			return s, string(c[:6])
		}
		return s, ""
	}
	switch strings.ToLower(filepath.Ext(ruta)) {
	case ".iso", ".gcm":
		return mira(0)
	case ".wbfs":
		s, c := mira(0x200)
		if s == "" {
			s = "wii"
		}
		return s, c
	case ".rvz", ".wia":
		// El tipo de disco va al empezar la segunda cabecera, y detrás de ella, el principio del disco
		if len(b) > 0x58+6 && (bytes.HasPrefix(b, []byte("RVZ\x01")) || bytes.HasPrefix(b, []byte("WIA\x01"))) {
			s := map[byte]string{1: "gc", 2: "wii"}[b[0x4b]]
			if esCodigo(b[0x58:0x5e]) {
				return s, string(b[0x58:0x5e])
			}
			return s, ""
		}
	}
	return "", ""
}

func esCodigo(b []byte) bool {
	for _, c := range b {
		if (c < 'A' || c > 'Z') && (c < '0' || c > '9') {
			return false
		}
	}
	return len(b) == 6
}
