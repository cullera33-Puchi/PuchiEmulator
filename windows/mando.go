// El mando con el que se juega. Los de Xbox, y los controles de la Ally, van por XInput; el de PlayStation 5 y todos los demás, por SDL,
// la biblioteca de mandos que llevan también los emuladores. A cada emulador se le prepara el mando con el que se ha abierto el juego
package main

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

type Mando struct {
	// Sdl: si no, es de XInput
	Sdl bool
	// Indice en XInput. Con SDL es siempre el 0: al emulador solo se le deja ver ese
	Indice int
	Nombre string
	// Guid, las 32 cifras con que SDL reconoce el modelo
	Guid     string
	Vid, Pid int
	// Atado: cada botón («b» y su número de SDL) o eje («a»), a lo que es en el aparato: «button:3», «axis:4» o «hat:0,direction:up»
	Atado map[string]string
}

var deChrome = regexp.MustCompile(`(?i)Vendor:\s*([0-9a-f]{4})\s+Product:\s*([0-9a-f]{4})`)

// elegirMando: el que dice la app, que es el último que se ha tocado. Sin él (con el ratón o con el dedo), el que no sea el de la propia
// máquina si hay uno, porque quien conecta un mando es para jugar con él
func elegirMando(id string, hay []Mando, xinput int) Mando {
	// El de la Wii de verdad lo lleva el emulador por su cuenta: aquí no es un mando más
	hay = slices.DeleteFunc(slices.Clone(hay), func(s Mando) bool { return s.Vid == 0x057e && (s.Pid == 0x0306 || s.Pid == 0x0330) })
	x := Mando{Indice: max(xinput, 0)}
	// Ryubing y Eden llevan también los de Xbox por SDL
	for _, s := range hay {
		if s.deXbox() && s.Guid != "" {
			x.Nombre, x.Guid, x.Vid, x.Pid, x.Atado = s.Nombre, s.Guid, s.Vid, s.Pid, s.Atado
			break
		}
	}
	if m := deChrome.FindStringSubmatch(id); m != nil {
		v, _ := strconv.ParseInt(m[1], 16, 32)
		p, _ := strconv.ParseInt(m[2], 16, 32)
		for _, s := range hay {
			if s.Vid == int(v) && s.Pid == int(p) {
				return s
			}
		}
	}
	if strings.Contains(id, "XInput") {
		return x
	}
	for _, s := range hay {
		if !s.deXbox() {
			return s
		}
	}
	return x
}

// deXbox: los que ya ve XInput, y los controles de la Ally
func (m Mando) deXbox() bool {
	return m.Vid == 0x045e || m.Vid == 0x0b05 || m.Vid == 0 || strings.Contains(strings.ToLower(m.Nombre), "xinput") || strings.Contains(strings.ToLower(m.Nombre), "xbox")
}

// entorno: SDL mira esta variable en todos los programas. Así el mando es siempre el primero, aunque haya más conectados
func (m Mando) entorno() []string {
	if !m.Sdl || m.Vid == 0 {
		return nil
	}
	return []string{fmt.Sprintf("SDL_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT=0x%04x/0x%04x", m.Vid, m.Pid)}
}

/* ---- Cómo se llama cada cosa en cada emulador ---- */

// enSdl: los nombres de PCSX2 con SDL. Los gatillos y las palancas se llaman igual que en XInput
var enSdl = map[int]string{0: "FaceSouth", 1: "FaceEast", 2: "FaceWest", 3: "FaceNorth"}

// pcsx2: el nombre de un botón de este mando. Recibe el de XInput, con su «XInput-0/»
func (m Mando) pcsx2(linea string) string {
	if !m.Sdl {
		return strings.ReplaceAll(linea, "XInput-0/", fmt.Sprintf("XInput-%d/", m.Indice))
	}
	partes := strings.Split(linea, " & ")
	for i, p := range partes {
		n, ok := strings.CutPrefix(p, "XInput-0/")
		if !ok {
			continue
		}
		for k, v := range enXinput {
			if v == n && enSdl[k] != "" {
				n = enSdl[k]
			}
		}
		partes[i] = "SDL-0/" + n
	}
	return strings.Join(partes, " & ")
}

var caraDolphin = strings.NewReplacer("`Button A`", "`Button S`", "`Button B`", "`Button E`", "`Button X`", "`Button W`", "`Button Y`", "`Button N`")

// dolphin: un fichero entero de Dolphin, para este mando
func (m Mando) dolphin(t string) string {
	if !m.Sdl {
		return strings.ReplaceAll(t, "XInput/0/Gamepad", fmt.Sprintf("XInput/%d/Gamepad", m.Indice))
	}
	return caraDolphin.Replace(strings.ReplaceAll(t, "XInput/0/Gamepad", "SDL/0/"+m.Nombre))
}

// enCemu: los botones de SDL en lugar de los de XInput. Las palancas y los gatillos llevan el mismo número
var enCemu = map[int]int{12: 0, 13: 1, 14: 2, 15: 3, 8: 9, 9: 10, 4: 6, 5: 4, 0: 11, 1: 12, 2: 13, 3: 14, 6: 7, 7: 8}

func (m Mando) cemu(b Botones) string {
	t := mandoCemu(b)
	if !m.Sdl {
		return strings.Replace(t, "<uuid>0</uuid>", fmt.Sprintf("<uuid>%d</uuid>", m.Indice), 1)
	}
	t = strings.Replace(strings.Replace(t, "<api>XInput</api>", "<api>SDLController</api>", 1), "<uuid>0</uuid>", "<uuid>0_"+m.Guid+"</uuid>", 1)
	return regexp.MustCompile(`<button>(\d+)</button>`).ReplaceAllStringFunc(t, func(x string) string {
		n, _ := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(x, "<button>"), "</button>"))
		if s, ok := enCemu[n]; ok {
			n = s
		}
		return fmt.Sprintf("<button>%d</button>", n)
	})
}

// dePs3: los botones de la app en PlayStation 3, y cómo llama RPCS3 a los del mando
var (
	dePs3   = map[string]string{"B": "Cross", "A": "Circle", "Y": "Square", "X": "Triangle", "L": "L1", "R": "R1", "L2": "L2", "R2": "R2", "L3": "L3", "R3": "R3", "START": "Start", "SELECT": "Select"}
	enRpcs3 = map[int]string{-1: `""`, 0: "A", 1: "B", 2: "X", 3: "Y", 4: "LB", 5: "RB", 6: "LT", 7: "RT", 8: "Back", 9: "Start", 10: "LS", 11: "RS"}
)

func (m Mando) rpcs3(b Botones) string {
	t := mandoPs3
	if m.Sdl {
		enRpcs3 := map[string]string{"A": "South", "B": "East", "X": "West", "Y": "North"}
		t = regexp.MustCompile(`(?m)^(    (?:Cross|Circle|Square|Triangle): )(\w)$`).ReplaceAllStringFunc(t, func(x string) string {
			return x[:len(x)-1] + enRpcs3[x[len(x)-1:]]
		})
	}
	if len(b) > 0 {
		for de, c := range dePs3 {
			n := enRpcs3[b.uno(de, -1)]
			if cara := map[string]string{"A": "South", "B": "East", "X": "West", "Y": "North"}[n]; m.Sdl && cara != "" {
				n = cara
			}
			t = regexp.MustCompile(`(?m)^    `+c+`: .*$`).ReplaceAllLiteralString(t, "    "+c+": "+n)
		}
	}
	if !m.Sdl {
		return strings.Replace(t, "XInput Pad #1", fmt.Sprintf("XInput Pad #%d", m.Indice+1), 1)
	}
	return strings.NewReplacer("Handler: XInput", "Handler: SDL", "XInput Pad #1", strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(m.Nombre)+" 1").Replace(t)
}

// retroarch: todo escrito, también con XInput (v0.226.0): lo que no se escribe lo pone RetroArch por su cuenta, y un botón cambiado haría
// las dos cosas. Cada mando tiene sus números: los del navegador, a los de SDL o a los de XInput
func (m Mando) retroarch(sistema string, b Botones) [][2]string {
	num := [12]string{"0", "1", "2", "3", "4", "5", "", "", "7", "6", "8", "9"}
	r := [][2]string{{"input_autodetect_enable", "false"}, {"input_toggle_fast_forward_axis", "+5"}}
	if m.Sdl {
		num = [12]string{"0", "1", "2", "3", "9", "10", "", "", "4", "6", "7", "8"}
		r = append(r, [2]string{"input_joypad_driver", "sdl2"}, [2]string{"input_player1_joypad_index", "0"})
	} else {
		r = append(r, [2]string{"input_joypad_driver", "xinput"}, [2]string{"input_player1_joypad_index", strconv.Itoa(m.Indice)})
	}
	r = append(r, [2]string{"input_enable_hotkey_btn", num[8]}, [2]string{"input_save_state_btn", num[4]}, [2]string{"input_load_state_btn", num[5]})
	// Del botón de la consola al que lee el núcleo en ese sitio
	de := map[string]string{"B": "b", "A": "a", "Y": "y", "X": "x", "L": "l", "R": "r", "L2": "l2", "R2": "r2", "L3": "l3", "R3": "r3", "SELECT": "select", "START": "start"}
	siempre := Botones{"B": {0}, "A": {1}, "Y": {2}, "X": {3}, "L": {4}, "R": {5}, "L2": {6}, "R2": {7}, "SELECT": {8}, "START": {9}, "L3": {10}, "R3": {11}}
	if sistema == "n64" {
		de = map[string]string{"A": "b", "B": "y", "Z": "l2", "L": "select", "R": "r2", "START": "start", "C_ABAJO": "a", "C_ARRIBA": "x", "C_IZQUIERDA": "l", "C_DERECHA": "r"}
		siempre = Botones{"A": {0}, "B": {2}, "C_ABAJO": {1}, "C_IZQUIERDA": {3}, "L": {4}, "R": {5, 7}, "Z": {6}, "START": {9}}
	}
	// Lo que no venga, en su sitio de siempre si nadie lo ha cogido
	usados, todos := map[int]bool{}, Botones{}
	for _, l := range b {
		for _, x := range l {
			usados[x] = true
		}
	}
	for c := range de {
		if todos[c] = b[c]; len(b[c]) == 0 {
			for _, x := range siempre[c] {
				if !usados[x] {
					todos[c] = append(todos[c], x)
				}
			}
		}
	}
	b = todos
	for c, n := range de {
		btn, eje := "nul", "nul"
		for _, x := range b[c] {
			switch {
			case x == 6:
				eje = "+4"
			case x == 7:
				eje = "+5"
			case x >= 0 && x < len(num) && btn == "nul":
				btn = num[x]
			}
		}
		r = append(r, [2]string{"input_player1_" + n + "_btn", btn}, [2]string{"input_player1_" + n + "_axis", eje})
	}
	for i, n := range []string{"up", "down", "left", "right"} {
		x := "h0" + n
		if m.Sdl {
			x = strconv.Itoa(11 + i)
		}
		r = append(r, [2]string{"input_player1_" + n + "_btn", x})
	}
	// En XInput, hacia arriba es positivo; en SDL, hacia abajo
	for i, n := range []string{"l_x", "l_y", "r_x", "r_y"} {
		mas, menos := "+", "-"
		if !m.Sdl && i%2 == 1 {
			mas, menos = menos, mas
		}
		r = append(r, [2]string{"input_player1_" + n + "_plus_axis", mas + strconv.Itoa(i)}, [2]string{"input_player1_" + n + "_minus_axis", menos + strconv.Itoa(i)})
	}
	return r
}

func (m Mando) String() string {
	if !m.Sdl {
		return fmt.Sprintf("XInput %d", m.Indice)
	}
	return fmt.Sprintf("SDL %s (%04x:%04x)", m.Nombre, m.Vid, m.Pid)
}
