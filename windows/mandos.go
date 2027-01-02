// «Qué hace cada botón» de la app, en los ajustes de cada emulador. Como las opciones de imagen, solo mientras dura el juego
package main

import (
	"fmt"
	"path/filepath"
	"slices"
	"sort"
	"strings"
)

// Botones: de cada cosa (un botón de la consola o «app:menu»…), los botones del mando que la hacen, con los números de siempre
type Botones map[string][]int

// enXinput: cómo llama PCSX2 a cada botón de un mando de Xbox
var enXinput = map[int]string{0: "A", 1: "B", 2: "X", 3: "Y", 4: "LeftShoulder", 5: "RightShoulder", 6: "+LeftTrigger", 7: "+RightTrigger", 8: "Back", 9: "Start", 10: "LeftStick", 11: "RightStick"}

// enDolphin: y Dolphin
var enDolphin = map[int]string{0: "Button A", 1: "Button B", 2: "Button X", 3: "Button Y", 4: "Shoulder L", 5: "Shoulder R", 6: "Trigger L", 7: "Trigger R", 8: "Back", 9: "Start", 10: "Thumb L", 11: "Thumb R"}

// dePs2: los botones de la app en PlayStation 2. Por dentro llevan el nombre de los de Super Nintendo que están en su sitio
var dePs2 = map[string]string{"B": "Cross", "A": "Circle", "Y": "Square", "X": "Triangle", "L": "L1", "R": "R1", "L2": "L2", "R2": "R2", "L3": "L3", "R3": "R3", "START": "Start", "SELECT": "Select"}

var deGc = map[string]string{"A": "Buttons/A", "B": "Buttons/B", "X": "Buttons/X", "Y": "Buttons/Y", "Z": "Buttons/Z", "L": "Triggers/L", "R": "Triggers/R", "START": "Buttons/Start"}

// atajo: lo que hace la app con Select y otro botón, igual que en el iPhone, y cómo se llama en cada emulador
var atajos = []struct {
	funcion        string
	boton          int
	pcsx2, dolphin string
}{
	{"app:guardar", 4, "SaveStateToSlot", "Save State/Save to Selected Slot"},
	{"app:cargar", 5, "LoadStateFromSlot", "Load State/Load from Selected Slot"},
	{"app:avance", 7, "ToggleTurbo", ""},
	{"app:avance-mantener", -1, "HoldTurbo", "Emulation Speed/Disable Emulation Speed Limit"},
	{"app:lenta", -1, "ToggleSlowMotion", ""},
}

// mandoPcsx2: las líneas de [Pad1] y [Hotkeys]. Una clave con varias líneas son varios botones para lo mismo
func mandoPcsx2(b Botones) (pad, teclas [][2]string) {
	for _, k := range mandoPs2 {
		suyo := false
		for de, c := range dePs2 {
			if c == k[0] && len(b) > 0 {
				suyo = true
				for _, i := range b[de] {
					pad = append(pad, [2]string{c, "XInput-0/" + enXinput[i]})
				}
			}
		}
		if !suyo {
			pad = append(pad, k)
		}
	}
	for _, a := range atajos {
		if a.boton >= 0 {
			teclas = append(teclas, [2]string{a.pcsx2, "XInput-0/Back & XInput-0/" + enXinput[a.boton]})
		}
		for _, i := range b[a.funcion] {
			teclas = append(teclas, [2]string{a.pcsx2, "XInput-0/" + enXinput[i]})
		}
	}
	// Las del teclado, para quien lo tenga, y la captura de un fotograma
	return pad, append(teclas, [2]string{"SaveStateToSlot", "Keyboard/F5"}, [2]string{"ToggleTurbo", "Keyboard/F6"}, [2]string{"LoadStateFromSlot", "Keyboard/F8"}, [2]string{"SaveStateToSlot10", "Keyboard/F9"}, [2]string{"OpenPauseMenu", "Keyboard/Escape"}, [2]string{"ToggleFullscreen", "Keyboard/Alt & Keyboard/Return"}, [2]string{"GSDumpSingleFrame", "XInput-0/Back & XInput-0/Y"})
}

// mandoDolphin: los dos ficheros, el del mando de GameCube y el de los atajos
func mandoDolphin(b Botones) (pad, teclas string) {
	pad = mandoGc
	if len(b) > 0 {
		lineas := strings.Split(strings.TrimRight(mandoGc, "\r\n"), "\r\n")
		claves := make([]string, 0, len(deGc))
		for de := range deGc {
			claves = append(claves, de)
		}
		sort.Strings(claves)
		for _, de := range claves {
			var de2 []string
			for _, i := range b[de] {
				de2 = append(de2, "`"+enDolphin[i]+"`")
			}
			lineas = ponerLinea(lineas, deGc[de], strings.Join(de2, " | "))
			if de == "L" || de == "R" {
				// El recorrido del gatillo va con su botón
				lineas = ponerLinea(lineas, deGc[de]+"-Analog", strings.Join(de2, " | "))
			}
		}
		pad = strings.Join(lineas, "\r\n") + "\r\n"
	}
	teclas = "[Hotkeys]\r\nDevice = XInput/0/Gamepad\r\n"
	for _, a := range atajos {
		if a.dolphin == "" {
			continue
		}
		var l []string
		if a.boton >= 0 {
			l = append(l, "(Back & `"+enDolphin[a.boton]+"`)")
		}
		if a.funcion == "app:avance-mantener" {
			// Dolphin solo acelera mientras se mantiene
			l = append(l, "(Back & `Trigger R`)")
		}
		for _, f := range []string{a.funcion, map[string]string{"app:avance-mantener": "app:avance"}[a.funcion]} {
			for _, i := range b[f] {
				l = append(l, "`"+enDolphin[i]+"`")
			}
		}
		if t := map[string]string{"app:guardar": "F5", "app:cargar": "F8"}[a.funcion]; t != "" {
			l = append(l, "`DInput/0/Keyboard Mouse:"+t+"`")
		}
		if len(l) > 0 {
			teclas += a.dolphin + " = " + strings.Join(l, " | ") + "\r\n"
		}
	}
	return pad, teclas + "Save State/Save State Slot 10 = `DInput/0/Keyboard Mouse:F9`\r\n"
}

func ponerLinea(l []string, clave, valor string) []string {
	i := slices.IndexFunc(l, func(x string) bool { return strings.HasPrefix(x, clave+" = ") })
	if i < 0 {
		return append(l, clave+" = "+valor)
	}
	l[i] = clave + " = " + valor
	return l
}

// seccionEntera cambia una sección de un fichero de ajustes por otra
func seccionEntera(texto, seccion string, lineas [][2]string) string {
	var r []string
	dentro := false
	for _, l := range strings.Split(strings.ReplaceAll(texto, "\r\n", "\n"), "\n") {
		if t := strings.TrimSpace(l); strings.HasPrefix(t, "[") {
			dentro = strings.EqualFold(strings.Trim(t, "[]"), seccion)
		}
		if !dentro {
			r = append(r, l)
		}
	}
	t := strings.TrimRight(strings.Join(r, "\n"), "\n") + "\n\n[" + seccion + "]\n"
	for _, l := range lineas {
		t += l[0] + " = " + l[1] + "\n"
	}
	return strings.ReplaceAll(t, "\n", "\r\n")
}

// ficherosDelMando: los que cambia ponerMando, para poder volver
func ficherosDelMando(e *Emulador) []string {
	switch e.Clave {
	case "pcsx2":
		return []string{filepath.Join(e.Datos, "inis", "PCSX2.ini")}
	case "dolphin":
		return []string{filepath.Join(e.Datos, "Config", "GCPadNew.ini"), filepath.Join(e.Datos, "Config", "Hotkeys.ini"), filepath.Join(e.Datos, "Config", "WiimoteNew.ini")}
	case "cemu":
		return []string{filepath.Join(e.Datos, "controllerProfiles", "controller0.xml"), filepath.Join(e.Datos, "settings.xml"), filepath.Join(e.Datos, "controllerProfiles", "controller1.xml")}
	case "ryujinx":
		return []string{filepath.Join(e.Datos, "Config.json")}
	case "rpcs3":
		return []string{filepath.Join(e.Datos, "config", "input_configs", "global", "Default.yml")}
	}
	return nil
}

func ponerMando(e *Emulador, b Botones, m Imagen) error {
	f := ficherosDelMando(e)
	switch e.Clave {
	case "pcsx2":
		t, err := leerSiHay(f[0])
		if err != nil {
			return err
		}
		if len(t) == 0 {
			// PCSX2 aún no se ha abierto nunca: los hará él
			return nil
		}
		pad, teclas := mandoPcsx2(b)
		for _, l := range [][][2]string{pad, teclas} {
			for i := range l {
				l[i][1] = m.mando.pcsx2(l[i][1])
			}
		}
		if err := escribir(f[0], []byte(seccionEntera(seccionEntera(string(t), "Pad1", pad), "Hotkeys", teclas))); err != nil {
			return err
		}
		si := "XInput"
		if m.mando.Sdl {
			si = "SDL"
		}
		return cambiarIni(f[0], "InputSources", si, "true")
	case "dolphin":
		pad, teclas := mandoDolphin(b)
		if m.Wii {
			// Lo que manda la página no lleva la Z ni la A en su sitio: para los juegos de Wii que admiten el mando de GameCube, el de siempre
			pad = mandoGc
		}
		if err := escribir(f[0], []byte(m.mando.dolphin(pad))); err != nil {
			return err
		}
		if m.Wii {
			if err := escribir(f[2], []byte(m.mando.dolphin(m.mando.wiimote(m.MandoWii)))); err != nil {
				return err
			}
		}
		return escribir(f[1], []byte(m.mando.dolphin(teclas)))
	case "cemu":
		if t, err := leerSiHay(f[1]); err == nil {
			if n := atajosCemu(string(t), m.mando); n != string(t) {
				if err := escribir(f[1], []byte(n)); err != nil {
					return err
				}
			}
		}
		if m.Escala > 1 {
			t, err := leerSiHay(f[1])
			if err == nil && len(t) == 0 {
				t = []byte(ajustesCemu)
			}
			n := ""
			if err == nil {
				n, err = resolucionCemu(e, string(t), m.Escala)
			}
			if err == nil {
				err = escribir(f[1], []byte(n))
			}
			if err != nil {
				// Se juega como siempre, y se dice
				anotar("Resolución de la Wii U sin poner: %v", err)
				cambiar(func(m *Marcha) {
					m.Avisos = append(m.Avisos, "No se ha podido subir la resolución: hace falta Internet la primera vez.")
				})
			}
		}
		if m.MandoWii == wiiReal || m.MandoWii == wiiRealNun {
			if err := escribir(f[2], []byte(wiimoteCemu(m.MandoWii == wiiRealNun))); err != nil {
				return err
			}
		}
		return escribir(f[0], []byte(m.mando.cemu(b)))
	case "ryujinx":
		t, err := leerSiHay(f[0])
		if err == nil {
			t, err = ajustesRyubing(t, b, m)
		}
		if err != nil {
			return err
		}
		return escribir(f[0], t)
	case "rpcs3":
		return escribir(f[0], []byte(m.mando.rpcs3(b)))
	}
	return nil
}

func (b Botones) valido() error {
	for k, l := range b {
		for _, i := range l {
			if enXinput[i] == "" {
				return fmt.Errorf("El botón %d de «%s» no existe.", i, k)
			}
		}
	}
	return nil
}
