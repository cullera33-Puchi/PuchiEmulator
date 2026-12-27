package main

import (
	"os"
	"strings"
)

// leerIni lee «Seccion/Clave» de un .ini; sin secciones (retroarch.cfg, .yml sencillos), la sección es «»
func leerIni(ruta string) map[string]string {
	r := map[string]string{}
	b, err := os.ReadFile(ruta)
	if err != nil {
		return r
	}
	seccion := ""
	for _, l := range strings.Split(strings.TrimPrefix(string(b), "\ufeff"), "\n") {
		l = strings.TrimSpace(l)
		if l == "" || l[0] == ';' || l[0] == '#' {
			continue
		}
		if l[0] == '[' && strings.HasSuffix(l, "]") {
			seccion = strings.Trim(l, "[]")
			continue
		}
		i := strings.IndexAny(l, "=")
		if j := strings.Index(l, ": "); i < 0 && j > 0 {
			i = j
		}
		if i > 0 {
			r[seccion+"/"+strings.TrimSpace(l[:i])] = strings.Trim(strings.TrimSpace(l[i+1:]), `"'`)
		}
	}
	return r
}

// cambiarIni pone una clave, con una copia del fichero de antes al lado
func cambiarIni(ruta, seccion, clave, valor string) error {
	b, err := os.ReadFile(ruta)
	if err != nil {
		return err
	}
	if _, err := os.Stat(ruta + ".puchisincro"); err != nil {
		if err := os.WriteFile(ruta+".puchisincro", b, 0o644); err != nil {
			return err
		}
	}
	fin := "\n"
	if strings.Contains(string(b), "\r\n") {
		fin = "\r\n"
	}
	lineas := strings.Split(strings.ReplaceAll(string(b), "\r\n", "\n"), "\n")
	dentro, ultima := false, -1
	for i, l := range lineas {
		t := strings.TrimSpace(strings.TrimPrefix(l, "\ufeff"))
		if strings.HasPrefix(t, "[") {
			dentro = strings.EqualFold(strings.Trim(t, "[]"), seccion)
			if dentro {
				ultima = i
			}
			continue
		}
		if !dentro {
			continue
		}
		if t != "" {
			ultima = i
		}
		if k, _, ok := strings.Cut(t, "="); ok && strings.TrimSpace(k) == clave {
			lineas[i] = clave + " = " + valor
			return escribir(ruta, []byte(strings.Join(lineas, fin)))
		}
	}
	nueva := clave + " = " + valor
	if ultima < 0 {
		lineas = append(lineas, "["+seccion+"]", nueva)
	} else {
		lineas = append(lineas[:ultima+1], append([]string{nueva}, lineas[ultima+1:]...)...)
	}
	return escribir(ruta, []byte(strings.Join(lineas, fin)))
}
