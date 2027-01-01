// La Xbox 360, con Xenia Canary (BSD). Solo se juega en el ordenador. El mando es el suyo: no hay nada que repartir
package main

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"slices"
	"strconv"
)

// sinPausa: los que siguen andando aunque pierdan el foco. Mientras está el menú, se paran enteros
func sinPausa(e *Emulador) bool { return sinRapidos(e) }

// sinRapidos: los que no saben guardar un momento, así que tampoco volver a él
func sinRapidos(e *Emulador) bool {
	return slices.Contains([]string{"cemu", "xenia", "rpcs3", "ryujinx", "eden"}, e.Clave)
}

// argsXenia: todo va en la orden, y así sus ajustes no se tocan
func argsXenia(m Imagen) []string {
	r := []string{"--fullscreen=true", "--discord=false"}
	if m.Escala > 0 {
		// Más de x3 no lo admite
		n := strconv.Itoa(min(m.Escala, 3))
		r = append(r, "--draw_resolution_scale_x="+n, "--draw_resolution_scale_y="+n)
	}
	switch m.Mejora {
	case "no":
		r = append(r, "--postprocess_antialiasing=none", "--postprocess_scaling_and_sharpening=bilinear")
	case "bordes":
		r = append(r, "--postprocess_antialiasing=fxaa", "--postprocess_scaling_and_sharpening=bilinear")
	case "nitida":
		r = append(r, "--postprocess_antialiasing=fxaa", "--postprocess_scaling_and_sharpening=fsr")
	}
	return r
}

// enEspanol pone la consola en español. Xenia lo guarda en un fichero suyo, que crea la primera vez que se abre: desde la segunda. Solo se
// cambia si sigue como viene de fábrica, en inglés y en Estados Unidos, que dice además que los sitios son esos (v0.227.0)
func enEspanol(e *Emulador) {
	const idioma, pais, espanol = 2322, 2342, 5
	f := filepath.Join(filepath.Dir(e.Exe), "xconfig.settings")
	b, err := os.ReadFile(f)
	if err != nil || len(b) <= pais || binary.BigEndian.Uint32(b[idioma:]) != 1 || b[pais] != 103 {
		return
	}
	binary.BigEndian.PutUint32(b[idioma:], espanol)
	if err := escribir(f, b); err != nil {
		anotar("La Xbox 360 sigue en inglés: %v", err)
	}
}
