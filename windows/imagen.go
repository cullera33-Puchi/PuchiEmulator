// Las opciones de imagen de la app (resolución, mejorar imagen y panorámico), en los ajustes de cada emulador. Solo valen mientras dura
// el juego: al cerrarlo, los ajustes del emulador vuelven a ser los de antes
package main

import (
	"errors"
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
func volverImagen() {
	var antes map[string][]byte
	leerJSON(sinVolver, &antes)
	for f, b := range antes {
		if len(b) == 0 {
			os.Remove(f)
		} else if err := escribir(f, b); err != nil {
			anotar("No se pudieron devolver los ajustes de %s: %v", filepath.Base(f), err)
			return
		}
	}
	os.Remove(filepath.Join(carpetaPropia(), sinVolver))
}

// ponerJuego deja listas las opciones de imagen y los botones de un juego y da lo que hay que añadir a la orden
func ponerJuego(e *Emulador, m Imagen, b Botones) ([]string, error) {
	volverImagen()
	if err := b.valido(); err != nil {
		return nil, err
	}
	var cambios []cambioIni
	var args []string
	switch e.Clave {
	case "dolphin":
		args = argsDolphin(m)
	case "pcsx2":
		cambios = cambiosPcsx2(e, m)
	case "retroarch":
		cambios = cambiosSwan(e, m)
	}
	tocados := ficherosDelMando(e)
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
	if err := ponerMando(e, b); err != nil {
		volverImagen()
		return nil, errors.Join(errors.New("No se han podido poner los botones."), err)
	}
	for _, c := range cambios {
		if !hay(c.Fichero) {
			if err := escribir(c.Fichero, nil); err != nil {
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
