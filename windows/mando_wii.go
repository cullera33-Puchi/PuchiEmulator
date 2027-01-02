// El mando de la Wii (v0.233.0): el de verdad, por Bluetooth, o el de la app haciendo de él, que apunta y se mueve con el giroscopio si el
// mando lo tiene (el de PlayStation 5 sí) o con la palanca derecha. En la Wii con Dolphin y, el de verdad, también en la Wii U con Cemu
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"
)

// Cómo se juega a uno de Wii. En la Wii U, «real» y «real-nunchuk»: Cemu necesita saber qué lleva enchufado
const (
	wiiClasico    = "clasico"
	wiiNunchuk    = "nunchuk"
	wiiHorizontal = "horizontal"
	wiiReal       = "real"
	wiiRealNun    = "real-nunchuk"
)

// deSerie: los que admiten el mando clásico y los que se juegan con el de la Wii en horizontal, por las tres primeras letras del código.
// Es solo por dónde se empieza: en los demás, el de la Wii con el Nunchuk, que es el único que admiten todos
var deSerie = map[string]string{
	// Smash Bros. Brawl, Mario Kart, Xenoblade, The Last Story, Pandora's Tower, Fire Emblem, Tatsunoko, Resident Evil 4, Monster Hunter Tri,
	// Sin and Punishment 2 y GoldenEye
	"RSB": wiiClasico, "RMC": wiiClasico, "SX4": wiiClasico, "SLS": wiiClasico, "SX3": wiiClasico, "RFE": wiiClasico, "STK": wiiClasico, "RB4": wiiClasico, "RMH": wiiClasico, "R2V": wiiClasico, "SJB": wiiClasico,
	// New Super Mario Bros., los dos de Kirby, Super Paper Mario, Metroid Other M, Wario Land y Donkey Kong Country Returns
	"SMN": wiiHorizontal, "SUK": wiiHorizontal, "RK5": wiiHorizontal, "R8P": wiiHorizontal, "R3O": wiiHorizontal, "RWL": wiiHorizontal, "SF8": wiiHorizontal,
}

func mandoWiiDe(serie string) string {
	if len(serie) >= 3 {
		if m := deSerie[strings.ToUpper(serie[:3])]; m != "" {
			return m
		}
	}
	return wiiNunchuk
}

const sinLosOtros = "[Wiimote2]\r\nSource = 0\r\n[Wiimote3]\r\nSource = 0\r\n[Wiimote4]\r\nSource = 0\r\n"

// wiimote: WiimoteNew.ini entero. Los nombres son los de Dolphin con un mando de Xbox; Mando.dolphin los pasa a los del que se use
func (m Mando) wiimote(que string) string {
	if que == wiiReal || que == wiiRealNun {
		return "[Wiimote1]\r\nSource = 2\r\n" + sinLosOtros
	}
	if que != wiiNunchuk && que != wiiHorizontal {
		return mandoWii()
	}
	t := "[Wiimote1]\r\nSource = 1\r\nDevice = XInput/0/Gamepad\r\nRumble/Motor = `Motor L` | `Motor R`\r\n"
	pon := func(k, v string) { t += k + " = " + v + "\r\n" }
	pon("Buttons/-", "Back & !Start")
	pon("Buttons/+", "Start & !Back")
	// El menú de la consola, con Select y la palanca izquierda apretada: Select con los demás es de la app
	pon("Buttons/Home", "Back & `Thumb L`")
	pon("Shake/X", "`Shoulder R`")
	pon("Shake/Y", "`Shoulder R`")
	pon("Shake/Z", "`Shoulder R`")
	if que == wiiHorizontal {
		// Cogido de lado: 2 salta y 1 corre, en los botones de abajo y de la izquierda. Inclinarlo, con la palanca derecha
		pon("Options/Sideways Wiimote", "True")
		for _, x := range [][2]string{{"2", "Button A"}, {"1", "Button X"}, {"A", "Button B"}, {"B", "Trigger R"}} {
			pon("Buttons/"+x[0], "`"+x[1]+"`")
		}
		for _, d := range [][3]string{{"Up", "N", "Y+"}, {"Down", "S", "Y-"}, {"Left", "W", "X-"}, {"Right", "E", "X+"}} {
			pon("D-Pad/"+d[0], "`Pad "+d[1]+"` | `Left "+d[2]+"`")
		}
		pon("Tilt/Left", "`Right X-`")
		pon("Tilt/Right", "`Right X+`")
		pon("Tilt/Forward", "`Right Y+`")
		pon("Tilt/Backward", "`Right Y-`")
		return t + sinLosOtros
	}
	for _, x := range [][2]string{{"A", "`Button A`"}, {"B", "`Trigger R` | `Button B`"}, {"1", "`Button X`"}, {"2", "`Button Y`"}} {
		pon("Buttons/"+x[0], x[1])
	}
	for _, d := range [][3]string{{"Up", "N", "Y+"}, {"Down", "S", "Y-"}, {"Left", "W", "X-"}, {"Right", "E", "X+"}} {
		pon("D-Pad/"+d[0], "`Pad "+d[1]+"`")
		// El puntero se queda donde se deja: con el pulgar en la palanca no se puede pulsar A
		pon("IR/"+d[0], "`Right "+d[2]+"`")
		pon("Nunchuk/Stick/"+d[0], "`Left "+d[2]+"`")
	}
	pon("IR/Relative Input", "True")
	pon("IR/Recenter", "`Thumb R`")
	pon("Extension", "Nunchuk")
	pon("Nunchuk/Buttons/C", "`Shoulder L`")
	pon("Nunchuk/Buttons/Z", "`Trigger L`")
	for _, e := range []string{"X", "Y", "Z"} {
		pon("Nunchuk/Shake/"+e, "`Thumb L` & !Back")
	}
	if m.Sdl {
		// Los que no tienen giroscopio no dan estos nombres, y Dolphin los deja a cero
		pon("IMUIR/Recenter", "`Thumb R`")
		for _, d := range []string{"Up", "Down", "Left", "Right", "Forward", "Backward"} {
			pon("IMUAccelerometer/"+d, "`Accel "+d+"`")
		}
		for _, d := range []string{"Pitch Up", "Pitch Down", "Roll Left", "Roll Right", "Yaw Left", "Yaw Right"} {
			pon("IMUGyroscope/"+d, "`Gyro "+d+"`")
		}
	}
	return t + sinLosOtros
}

// wiimoteCemu: controller1.xml, el primero de los mandos que no son el GamePad. Los números son los de Cemu
func wiimoteCemu(nunchuk bool) string {
	m := [][2]int{{1, 11}, {2, 10}, {3, 9}, {4, 8}, {7, 4}, {8, 12}, {9, 3}, {10, 2}, {11, 0}, {12, 1}, {17, 15}}
	// 5, con Motion Plus; 6, además con el Nunchuk
	tipo := 5
	if nunchuk {
		tipo = 6
		m = append(m, [][2]int{{5, 17}, {6, 16}, {13, 39}, {14, 45}, {15, 44}, {16, 38}}...)
	}
	t := fmt.Sprintf("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<emulated_controller>\n\t<type>Wiimote</type>\n\t<device_type>%d</device_type>\n\t<controller>\n\t\t<api>Wiimote</api>\n\t\t<uuid>0</uuid>\n\t\t<display_name>Controller 1</display_name>\n\t\t<motion>true</motion>\n\t\t<rumble>0.5</rumble>\n\t\t<mappings>\n", tipo)
	for _, x := range m {
		t += fmt.Sprintf("\t\t\t<entry>\n\t\t\t\t<mapping>%d</mapping>\n\t\t\t\t<button>%d</button>\n\t\t\t</entry>\n", x[0], x[1])
	}
	return t + "\t\t</mappings>\n\t</controller>\n</emulated_controller>\n"
}

func (m Imagen) mandoWiiValido() error {
	switch m.MandoWii {
	case "", wiiClasico, wiiNunchuk, wiiHorizontal, wiiReal, wiiRealNun:
		return nil
	}
	return errors.New("No sé qué mando es ese.")
}

/* ---- Emparejarlo ---- */

// MandosWii: lo que dice el otro proceso
type MandosWii struct {
	// Bluetooth: hay, y está encendido
	Bluetooth   bool `json:"bluetooth"`
	Emparejados int  `json:"emparejados"`
	Conectados  int  `json:"conectados"`
	// Recordados: los que Windows cree emparejados y no están. Si es el mando el que se ha olvidado de la máquina, no hay otra que olvidarlos
	Recordados int `json:"recordados"`
	// Error del último intento, para el registro
	Error string `json:"error,omitempty"`
}

const (
	argMandoWii  = "mando-wii"
	topeMandoWii = 30 * time.Second
)

var cerrojoMandoWii sync.Mutex

// emparejarWii busca un mando con el botón rojo pulsado. Va en otro proceso: son llamadas a Windows con memoria a mano, y un fallo ahí no
// puede cerrar la app con una partida abierta
func emparejarWii(solo string) (r MandosWii, err error) {
	if !cerrojoMandoWii.TryLock() {
		return r, errors.New("Ya se está buscando el mando.")
	}
	defer cerrojoMandoWii.Unlock()
	yo, err := os.Executable()
	if err != nil {
		return r, err
	}
	o := oculto(yo, argMandoWii, solo)
	t := time.AfterFunc(topeMandoWii+30*time.Second, func() { o.Process.Kill() })
	b, err := o.Output()
	t.Stop()
	if err == nil {
		err = json.Unmarshal(b, &r)
	}
	if err != nil {
		anotar("Mando de la Wii: %v", err)
		return r, errors.New("No se ha podido buscar el mando.")
	}
	anotar("Mando de la Wii: Bluetooth %v, emparejados %d, conectados %d %s", r.Bluetooth, r.Emparejados, r.Conectados, r.Error)
	return r, nil
}

// procesoMandoWii es ese otro proceso
func procesoMandoWii(args []string) {
	que := ""
	if len(args) > 0 {
		que = args[0]
	}
	r := buscarMandosWii(que)
	b, _ := json.Marshal(r)
	os.Stdout.Write(b)
}
