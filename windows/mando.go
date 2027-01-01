// El mando con el que se juega. Los de Xbox, y los controles de la Ally, van por XInput; el de PlayStation 5 y todos los demás, por SDL,
// la biblioteca de mandos que llevan también los emuladores. A cada emulador se le prepara el mando con el que se ha abierto el juego
package main

import (
	"fmt"
	"regexp"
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
	x := Mando{Indice: max(xinput, 0)}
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

func (m Mando) cemu() string {
	t := mandoCemu()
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

func (m Mando) rpcs3() string {
	if !m.Sdl {
		return strings.Replace(mandoPs3, "XInput Pad #1", fmt.Sprintf("XInput Pad #%d", m.Indice+1), 1)
	}
	return strings.NewReplacer("Handler: XInput", "Handler: SDL", "XInput Pad #1", strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(m.Nombre)+" 1",
		"Square: X", "Square: West", "Cross: A", "Cross: South", "Circle: B", "Circle: East", "Triangle: Y", "Triangle: North").Replace(mandoPs3)
}

// retroarch: con SDL, los números de SDL; los de XInput son los que reconoce solo
func (m Mando) retroarch() [][2]string {
	if !m.Sdl {
		return [][2]string{{"input_player1_joypad_index", strconv.Itoa(m.Indice)}}
	}
	r := [][2]string{{"input_joypad_driver", "sdl2"}, {"input_player1_joypad_index", "0"}, {"input_autodetect_enable", "false"},
		{"input_enable_hotkey_btn", "4"}, {"input_save_state_btn", "9"}, {"input_load_state_btn", "10"}, {"input_toggle_fast_forward_axis", "+5"},
		{"input_player1_l2_axis", "+4"}, {"input_player1_r2_axis", "+5"}}
	for i, n := range []string{"b", "a", "y", "x", "select", "", "start", "l3", "r3", "l", "r", "up", "down", "left", "right"} {
		if n != "" {
			r = append(r, [2]string{"input_player1_" + n + "_btn", strconv.Itoa(i)})
		}
	}
	for i, n := range []string{"l_x", "l_y", "r_x", "r_y"} {
		r = append(r, [2]string{"input_player1_" + n + "_plus_axis", "+" + strconv.Itoa(i)}, [2]string{"input_player1_" + n + "_minus_axis", "-" + strconv.Itoa(i)})
	}
	return r
}

func (m Mando) String() string {
	if !m.Sdl {
		return fmt.Sprintf("XInput %d", m.Indice)
	}
	return fmt.Sprintf("SDL %s (%04x:%04x)", m.Nombre, m.Vid, m.Pid)
}
