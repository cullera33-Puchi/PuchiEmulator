// La Wii U, con Cemu (MPL 2.0). Solo se juega en el ordenador
package main

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// mandoCemu: controller0.xml, el GamePad con un mando de Xbox, cada botón en su sitio. Los números son los de Cemu: a la
// izquierda, los del GamePad; a la derecha, los de XInput (los botones, su bit; los ejes, desde el 38)
func mandoCemu(b Botones) string {
	m := [][2]int{
		{1, 13}, {2, 12}, {3, 15}, {4, 14}, // A, B, X, Y
		{5, 8}, {6, 9}, {7, 42}, {8, 43}, // L, R, ZL, ZR
		{9, 4}, {10, 5}, // + y -
		{11, 0}, {12, 1}, {13, 2}, {14, 3}, // Cruceta
		{15, 6}, {16, 7}, // Pulsar las palancas
		{17, 39}, {18, 45}, {19, 44}, {20, 38}, // Palanca izquierda
		{21, 41}, {22, 47}, {23, 46}, {24, 40}, // Palanca derecha
	}
	// Los que reparte la app, por el número del GamePad
	deWiiU := map[int]string{1: "A", 2: "B", 3: "X", 4: "Y", 5: "L", 6: "R", 7: "L2", 8: "R2", 9: "START", 10: "SELECT", 15: "L3", 16: "R3"}
	enX := map[int]int{0: 12, 1: 13, 2: 14, 3: 15, 4: 8, 5: 9, 6: 42, 7: 43, 8: 5, 9: 4, 10: 6, 11: 7}
	var l [][2]int
	for _, x := range m {
		if n := deWiiU[x[0]]; n != "" && len(b) > 0 {
			i := b.uno(n, -1)
			if i < 0 {
				continue
			}
			x[1] = enX[i]
		}
		l = append(l, x)
	}
	t := "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<emulated_controller>\n\t<type>Wii U GamePad</type>\n\t<controller>\n\t\t<api>XInput</api>\n\t\t<uuid>0</uuid>\n\t\t<display_name>Controller 1</display_name>\n\t\t<rumble>0.5</rumble>\n"
	for _, e := range []string{"axis", "rotation", "trigger"} {
		t += "\t\t<" + e + ">\n\t\t\t<deadzone>0.15</deadzone>\n\t\t\t<range>1</range>\n\t\t</" + e + ">\n"
	}
	t += "\t\t<mappings>\n"
	for _, x := range l {
		t += fmt.Sprintf("\t\t\t<entry>\n\t\t\t\t<mapping>%d</mapping>\n\t\t\t\t<button>%d</button>\n\t\t\t</entry>\n", x[0], x[1])
	}
	return t + "\t\t</mappings>\n\t</controller>\n</emulated_controller>\n"
}

// ajustesCemu: settings.xml. Vulkan, en español, sin sus preguntas de la primera vez. Select con R2, avance
// rápido. Hasta la v0.229.0, Select con Start era además su orden de cerrar: con el menú de la app, el juego se cerraba detrás (atajosCemu)
const ajustesCemu = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<content>\n\t<check_update>false</check_update>\n\t<gp_download>true</gp_download>\n\t<vk_warning>true</vk_warning>\n\t<use_discord_presence>false</use_discord_presence>\n\t<fullscreen>true</fullscreen>\n\t<console_language>5</console_language>\n" +
	"\t<Graphic>\n\t\t<api>1</api>\n\t\t<VSync>1</VSync>\n\t\t<AsyncCompile>true</AsyncCompile>\n\t</Graphic>\n" +
	"\t<Hotkeys>\n\t\t<modifiers>0 5</modifiers>\n\t\t<ToggleFastForward>0 43</ToggleFastForward>\n\t</Hotkeys>\n</content>\n"

// atajosCemu quita esa orden a quien la tenga de antes, y pone Select con su número, que con SDL es otro
func atajosCemu(t string, m Mando) string {
	if strings.Contains(t, "<ToggleFastForward>0 43<") {
		n := "5"
		if m.Sdl {
			n = "4"
		}
		t = regexp.MustCompile(`<modifiers>0 [45]</modifiers>`).ReplaceAllString(t, "<modifiers>0 "+n+"</modifiers>")
	}
	return regexp.MustCompile(`<ExitApplication>\s*(-?\d+) 4\s*</ExitApplication>`).ReplaceAllString(t, "<ExitApplication>$1 -1</ExitApplication>")
}

// faltaClave: los .wud y .wux van cifrados y Cemu los abre con el keys.txt de la consola del usuario, que pone él
func faltaClave(e *Emulador, ruta string) error {
	x := strings.ToLower(filepath.Ext(ruta))
	if x != ".wud" && x != ".wux" {
		return nil
	}
	if b, _ := os.ReadFile(filepath.Join(e.Datos, "keys.txt")); len(strings.TrimSpace(string(b))) >= 32 {
		for _, l := range strings.Split(string(b), "\n") {
			if l = strings.TrimSpace(strings.SplitN(l, "#", 2)[0]); len(l) >= 32 {
				return nil
			}
		}
	}
	return fmt.Errorf("Este juego va cifrado. Pon el keys.txt de tu consola en «%s», o usa el juego en .wua.", e.Datos)
}
