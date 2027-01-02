// Las opciones de imagen de la app (resolución, mejorar imagen y panorámico), en los ajustes de cada emulador. Solo valen mientras dura
// el juego: al cerrarlo, los ajustes del emulador vuelven a ser los de antes
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

// Imagen: lo elegido para un juego. Vacío, como esté en el emulador
type Imagen struct {
	// Escala sobre la resolución de la consola, de 1 a 6
	Escala int `json:"escala,omitempty"`
	// Mejora: «no», «bordes» o «nitida»
	Mejora string `json:"mejora,omitempty"`
	// Panoramico: «no», «juego» (el juego ya lo da) o «forzado» (el emulador enseña más escena)
	Panoramico string `json:"panoramico,omitempty"`
	// Consola, en la Switch: «portatil» o «tele», que dibuja a más puntos y gasta más
	Consola string `json:"consola,omitempty"`
	// Emulador, si el juego se abre con otro que el de siempre de su consola: «eden», en la Switch
	Emulador string `json:"emulador,omitempty"`
	// Wii: el juego es de Wii y lleva su mando y el idioma de la consola
	Wii     bool `json:"-"`
	sistema string
	// MandoWii: con qué se juega en la Wii («clasico», «nunchuk», «horizontal» o «real») y en la Wii U («real» o «real-nunchuk»)
	MandoWii string `json:"mandoWii,omitempty"`
	// Texturas: con su pack en HD, si lo tiene
	Texturas bool `json:"texturas,omitempty"`
	// De los trucos: los ficheros que se escriben
	deTrucos []ficheroDeJuego
	// extras: la carpeta de actualizaciones de la Switch
	extras string
	// El mando con el que se juega
	mando Mando
}

// cambioIni: una clave de un fichero de ajustes. Crudo, sin secciones, como los de RetroArch
type cambioIni struct {
	Fichero string `json:"fichero"`
	Seccion string `json:"seccion"`
	Clave   string `json:"clave"`
	Valor   string `json:"valor"`
}

const sinVolver = "imagen-sin-volver.json"

func cambiosPcsx2(e *Emulador, m Imagen) []cambioIni {
	f := filepath.Join(e.Datos, "inis", "PCSX2.ini")
	var r []cambioIni
	gs := func(k, v string) { r = append(r, cambioIni{f, "EmuCore/GS", k, v}) }
	if m.Escala > 0 {
		gs("upscale_multiplier", strconv.Itoa(m.Escala))
	}
	switch m.Mejora {
	case "no":
		gs("fxaa", "false")
		gs("CASMode", "0")
	case "bordes":
		gs("fxaa", "true")
		gs("CASMode", "0")
	case "nitida":
		// Bordes suaves y la nitidez de FidelityFX, llevada a los puntos de la pantalla
		gs("fxaa", "true")
		gs("CASMode", "2")
		gs("CASSharpness", "50")
	}
	switch m.Panoramico {
	case "no":
		gs("AspectRatio", "Auto 4:3/3:2")
	case "juego", "forzado":
		gs("AspectRatio", "16:9")
	}
	if m.Panoramico == "forzado" {
		r = append(r, cambioIni{f, "Patches", "Enable", "Widescreen 16:9"})
	}
	return r
}

// argsDolphin: Dolphin admite cambiar un ajuste solo para esta vez
func argsDolphin(m Imagen) []string {
	var r []string
	pon := func(k, v string) { r = append(r, "-C", "Graphics."+k+"="+v) }
	if m.Escala > 0 {
		pon("Settings.InternalResolution", strconv.Itoa(m.Escala))
	}
	switch m.Mejora {
	case "no":
		pon("Enhancements.PostProcessingShader", "")
		pon("Settings.MSAA", "1")
	case "bordes":
		pon("Enhancements.PostProcessingShader", "FXAA")
	case "nitida":
		pon("Enhancements.PostProcessingShader", "FXAA")
		// Catmull-Rom: la más definida de las que trae
		pon("Enhancements.OutputResampling", "4")
	}
	if m.Wii {
		// La Wii, en español y a 16:9, como estaría en casa
		r = append(r, "-C", "SYSCONF.IPL.LNG=4", "-C", "SYSCONF.IPL.AR=True")
		if m.MandoWii == wiiReal {
			// Que encuentre el mando aunque se encienda con el juego ya abierto
			r = append(r, "-C", "Dolphin.Core.WiimoteContinuousScanning=True")
		}
	}
	switch m.Panoramico {
	case "no":
		pon("Settings.wideScreenHack", "False")
	case "juego":
		pon("Settings.AspectRatio", "1")
		pon("Settings.wideScreenHack", "False")
	case "forzado":
		pon("Settings.AspectRatio", "1")
		pon("Settings.wideScreenHack", "True")
	}
	return r
}

// cambiosMupen: Nintendo 64. Los botones C se pueden poner en cualquiera, y no solo en la palanca derecha
func cambiosMupen(e *Emulador, m Imagen) []cambioIni {
	f := filepath.Join(e.Datos, "config", "Mupen64Plus-Next", "Mupen64Plus-Next.opt")
	r := []cambioIni{{f, "", "mupen64plus-alt-map", `"True"`}}
	pon := func(k, v string) { r = append(r, cambioIni{f, "", "mupen64plus-" + k, `"` + v + `"`}) }
	if m.Escala > 0 {
		pon("EnableNativeResFactor", strconv.Itoa(m.Escala))
	}
	switch m.Mejora {
	case "no":
		pon("MultiSampling", "0")
	case "bordes", "nitida":
		pon("MultiSampling", "4")
	}
	switch m.Panoramico {
	case "no":
		pon("aspect", "4:3")
	case "juego":
		pon("aspect", "16:9")
	case "forzado":
		pon("aspect", "16:9 adjusted")
	}
	return r
}

func cambiosSwan(e *Emulador, m Imagen) []cambioIni {
	f := filepath.Join(e.Datos, "config", "SwanStation", "SwanStation.opt")
	var r []cambioIni
	pon := func(k, v string) { r = append(r, cambioIni{f, "", "swanstation_" + k, `"` + v + `"`}) }
	if m.Escala > 0 {
		pon("GPU_ResolutionScale", strconv.Itoa(m.Escala))
	}
	switch m.Mejora {
	case "no":
		pon("GPU_MSAA", "1")
	case "bordes", "nitida":
		pon("GPU_MSAA", "4")
	}
	switch m.Panoramico {
	case "no":
		pon("GPU_WidescreenHack", "false")
		pon("Display_AspectRatio", "4:3")
	case "juego":
		pon("GPU_WidescreenHack", "false")
		pon("Display_AspectRatio", "16:9")
	case "forzado":
		pon("GPU_WidescreenHack", "true")
		pon("Display_AspectRatio", "16:9")
	}
	return r
}

// volverImagen deja los ajustes como estaban antes del último juego, también si el ordenador se apagó con él abierto
// El fallo es que algo sigue sin devolver: queda apuntado, y hasta entonces no se cambia nada más
func volverImagen() error {
	f := filepath.Join(carpetaPropia(), sinVolver)
	b, err := leerSiHay(f)
	if err != nil {
		return fmt.Errorf("No se pueden leer los ajustes de antes del último juego: %w", err)
	}
	if b == nil {
		return nil
	}
	antes := map[string][]byte{}
	if err := json.Unmarshal(b, &antes); err != nil {
		// No tiene arreglo, pero no se tira
		anotar("No se entiende %s: %v", sinVolver, err)
		return os.Rename(f, f+".roto")
	}
	quedan := map[string][]byte{}
	var fallo error
	for f, b := range antes {
		var err error
		if len(b) == 0 {
			if err = os.Remove(f); errors.Is(err, fs.ErrNotExist) {
				err = nil
			}
		} else {
			err = escribir(f, b)
		}
		if err != nil {
			anotar("No se pudieron devolver los ajustes de %s: %v", filepath.Base(f), err)
			quedan[f] = b
			fallo = fmt.Errorf("No se han podido devolver los ajustes de %s, de antes del último juego. Cierra el emulador y vuelve a probar.", filepath.Base(f))
		}
	}
	if fallo != nil {
		return errors.Join(fallo, guardarJSON(sinVolver, quedan))
	}
	return os.Remove(f)
}

// ponerJuego deja listas las opciones de imagen y los botones de un juego y da lo que hay que añadir a la orden
func ponerJuego(e *Emulador, m Imagen, b Botones) ([]string, error) {
	if err := volverImagen(); err != nil {
		return nil, err
	}
	if err := errors.Join(b.valido(), m.mandoWiiValido()); err != nil {
		return nil, err
	}
	var cambios []cambioIni
	var args []string
	switch e.Clave {
	case "dolphin":
		args = append([]string{"-C", "Dolphin.Interface.PauseOnFocusLost=True", "-C", "Dolphin.Interface.ConfirmStop=False"}, argsDolphin(m)...)
	case "rpcs3":
		f := filepath.Join(carpetaPropia(), "rpcs3.yml")
		if err := escribir(f, []byte(ajustesPs3(m))); err != nil {
			return nil, err
		}
		args = []string{"--config", f}
	case "xenia":
		args = argsXenia(m)
		if _, suyo := leerPuestos()["xenia"]; suyo {
			enEspanol(e)
		}
		if m.mando.Sdl {
			args = append(args, "--hid=sdl")
		} else {
			args = append(args, "--hid=xinput")
		}
	case "eden":
		cambios = cambiosEden(e, b, m)
	case "pcsx2":
		if f := filepath.Join(e.Datos, "inis", "PCSX2.ini"); !hay(f) {
			// Instalado y sin abrir nunca: con un fichero a medias pregunta si lo restablece, en una ventana que pide ratón
			if err := escribir(f, []byte(iniPcsx2())); err != nil {
				return nil, err
			}
		}
		cambios = append(cambiosPcsx2(e, m), cambioIni{filepath.Join(e.Datos, "inis", "PCSX2.ini"), "UI", "PauseOnFocusLoss", "true"}, cambioIni{filepath.Join(e.Datos, "inis", "PCSX2.ini"), "UI", "ConfirmShutdown", "false"})
	case "retroarch":
		// Se para al perder el foco, y las órdenes del menú le llegan por sus teclas (menu.go). Sin puerto abierto, el cortafuegos no pregunta
		f := filepath.Join(e.Datos, "retroarch.cfg")
		cambios = cambiosSwan(e, m)
		if m.sistema == "n64" {
			cambios = cambiosMupen(e, m)
		}
		cambios = append(cambios, cambioIni{f, "", "pause_nonactive", `"true"`}, cambioIni{f, "", "network_cmd_enable", `"false"`}, cambioIni{f, "", "input_menu_toggle_btn", `"nul"`}, cambioIni{f, "", "state_slot", `"0"`}, cambioIni{f, "", "savestate_auto_index", `"false"`},
			cambioIni{f, "", "input_save_state", `"f2"`}, cambioIni{f, "", "input_load_state", `"f4"`}, cambioIni{f, "", "input_toggle_fast_forward", `"space"`}, cambioIni{f, "", "input_enable_hotkey", `"nul"`}, cambioIni{f, "", "input_hotkey_device_merge", `"false"`},
			// Siempre en la ranura del guardado rápido
			cambioIni{f, "", "input_state_slot_increase", `"nul"`}, cambioIni{f, "", "input_state_slot_decrease", `"nul"`}, cambioIni{f, "", "input_state_slot_increase_btn", `"nul"`}, cambioIni{f, "", "input_state_slot_decrease_btn", `"nul"`},
			// Lo guardado dentro del juego, al disco a los diez segundos: si no, solo al cerrar, y sin batería se perdía
			cambioIni{f, "", "autosave_interval", `"10"`})
		for _, x := range m.mando.retroarch(m.sistema, b) {
			cambios = append(cambios, cambioIni{f, "", x[0], `"` + x[1] + `"`})
		}
	}
	if len(m.deTrucos) > 0 {
		switch e.Clave {
		case "dolphin":
			args = append(args, "-C", "Dolphin.Core.EnableCheats=True")
		case "pcsx2":
			cambios = append(cambios, cambioIni{filepath.Join(e.Datos, "inis", "PCSX2.ini"), "EmuCore", "EnableCheats", "true"})
		case "retroarch":
			cambios = append(cambios, cambioIni{filepath.Join(e.Datos, "retroarch.cfg"), "", "apply_cheats_after_load", `"true"`})
		}
	}
	if m.Texturas {
		switch e.Clave {
		case "dolphin":
			args = append(args, "-C", "Graphics.Settings.HiresTextures=True")
		case "pcsx2":
			f := filepath.Join(e.Datos, "inis", "PCSX2.ini")
			cambios = append(cambios, cambioIni{f, "EmuCore/GS", "LoadTextureReplacements", "true"}, cambioIni{f, "EmuCore/GS", "LoadTextureReplacementsAsync", "true"})
		}
	}
	tocados := ficherosDelMando(e)
	for _, t := range m.deTrucos {
		tocados = append(tocados, t.ruta)
	}
	for _, c := range cambios {
		tocados = append(tocados, c.Fichero)
	}
	if len(tocados) == 0 {
		return args, nil
	}
	antes := map[string][]byte{}
	for _, f := range tocados {
		if _, ya := antes[f]; ya {
			continue
		}
		b, err := leerSiHay(f)
		if err != nil {
			return nil, err
		}
		antes[f] = b
	}
	// Primero, cómo volver
	if err := guardarJSON(sinVolver, antes); err != nil {
		return nil, err
	}
	if err := ponerMando(e, b, m); err != nil {
		volverImagen()
		return nil, errors.Join(errors.New("No se han podido poner los botones."), err)
	}
	for _, t := range m.deTrucos {
		if err := escribir(t.ruta, []byte(t.con(string(antes[t.ruta])))); err != nil {
			volverImagen()
			return nil, errors.Join(errors.New("No se han podido poner los trucos."), err)
		}
	}
	for _, c := range cambios {
		if !hay(c.Fichero) {
			if err := escribir(c.Fichero, nil); err != nil {
				volverImagen()
				return nil, err
			}
		}
		poner := cambiarIni
		if c.Seccion == "" {
			poner = func(f, _, k, v string) error { return cambiarSuelto(f, k, v) }
		}
		if err := poner(c.Fichero, c.Seccion, c.Clave, c.Valor); err != nil {
			volverImagen()
			return nil, errors.Join(errors.New("No se han podido poner las opciones de imagen."), err)
		}
	}
	return args, nil
}

// cambiarSuelto: una clave de un fichero sin secciones
func cambiarSuelto(ruta, clave, valor string) error {
	b, err := os.ReadFile(ruta)
	if err != nil {
		return err
	}
	lineas := strings.Split(strings.TrimRight(strings.ReplaceAll(string(b), "\r\n", "\n"), "\n"), "\n")
	i := slices.IndexFunc(lineas, func(l string) bool {
		k, _, si := strings.Cut(l, "=")
		return si && strings.TrimSpace(k) == clave
	})
	if i < 0 {
		lineas = append(lineas, "")
		i = len(lineas) - 1
	}
	lineas[i] = clave + " = " + valor
	return escribir(ruta, []byte(strings.TrimLeft(strings.Join(lineas, "\n"), "\n")+"\n"))
}
