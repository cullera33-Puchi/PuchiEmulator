// Juegos que están en la carpeta y todavía no en la biblioteca. Su identificador es el mismo que les daría el iPhone: el SHA-1 de sus datos
package main

import (
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
)

// Nuevo es un fichero de juego sin ficha
type Nuevo struct {
	Ruta   string `json:"ruta"`
	Nombre string `json:"nombre"`
	// Titulo: el que lleva dentro, si lo dice
	Titulo  string `json:"titulo,omitempty"`
	Sistema string `json:"sistema"`
	Tam     int64  `json:"tam"`
	Serie   string `json:"serie,omitempty"`
}

var otroDisco = regexp.MustCompile(`(?i)\b(disc|disk|disco|cd)\s*([2-9]|\d\d)\b`)

// juegosNuevos mira en las carpetas de cada consola, dentro de la de juegos. Los de iCloud no: llegan con la biblioteca del iPhone
func juegosNuevos(c *Config, tengo []JuegoApp) []Nuevo {
	usados := map[string]bool{}
	for i := range tengo {
		if h := hallar(&tengo[i]); h != nil {
			usados[strings.ToLower(h.Ruta)] = true
			if h.Zip {
				usados[strings.ToLower(sinExtension(h.Ruta))] = true
			}
		}
	}
	r := []Nuevo{}
	for _, s := range []string{"ps2", "gc", "wii", "wiiu", "x360", "ps3", "switch", "psx", "n64"} {
		que := lleva[s]
		raices := []string{filepath.Join(carpetaJuegos(c), que.carpeta)}
		if s == "wii" {
			// También los que estén con los de GameCube, que comparten emulador
			raices = append(raices, filepath.Join(carpetaJuegos(c), lleva["gc"].carpeta))
		}
		// De cada carpeta, los de la extensión que se abre: con una lista o una hoja, sus pistas no son otro juego
		por := map[string][]string{}
		for n, raiz := range raices {
			filepath.WalkDir(raiz, func(p string, e fs.DirEntry, err error) error {
				if err != nil {
					return filepath.SkipDir
				}
				x := strings.ToLower(filepath.Ext(p))
				if e.IsDir() || !slices.Contains(que.ext, x) || otroDisco.MatchString(e.Name()) {
					return nil
				}
				// Las actualizaciones y los contenidos de un juego van en la suya: no son otro
				if (s == "switch" || s == "ps3") && strings.Contains(strings.ToLower(filepath.ToSlash(p)), "/actualizaciones/") {
					return nil
				}
				// Fuera de su carpeta, solo si el disco lo dice
				if d, _ := discoDe(p); n > 0 && d != s {
					return nil
				}
				por[filepath.Dir(p)] = append(por[filepath.Dir(p)], p)
				return nil
			})
		}
		for _, l := range por {
			con := map[string]bool{}
			for _, p := range l {
				con[strings.ToLower(filepath.Ext(p))] = true
			}
			for _, p := range l {
				x := strings.ToLower(filepath.Ext(p))
				if usados[strings.ToLower(p)] || enNube(p) || (x == ".bin" && con[".cue"]) || (x != ".m3u" && con[".m3u"]) || esDeOtra(p, s) {
					continue
				}
				_, serie := discoDe(p)
				if s == "ps3" && x == ".pkg" {
					// Los de un juego en disco son sus actualizaciones
					if serie = seriePkg(p); serie == "" || serie[0] == 'B' {
						continue
					}
				}
				r = append(r, Nuevo{Ruta: p, Nombre: filepath.Base(p), Sistema: s, Tam: pesoDe(p), Serie: serie})
			}
		}
	}
	for _, x := range carpetasDeJuegos(c) {
		if !usados[strings.ToLower(x.Ruta)] {
			r = append(r, x)
		}
	}
	sort.Slice(r, func(a, b int) bool { return strings.ToLower(r[a].Nombre) < strings.ToLower(r[b].Nombre) })
	return r
}

// identificar: el SHA-1 de sus datos, uno detrás de otro: las pistas de la hoja, o los discos de la lista
func identificar(ruta string) (string, error) {
	datos, err := datosDe(ruta, 0)
	if err != nil {
		return "", err
	}
	h := sha1.New()
	for _, d := range datos {
		f, err := os.Open(d)
		if err != nil {
			return "", err
		}
		_, err = io.CopyBuffer(h, f, make([]byte, 4<<20))
		f.Close()
		if err != nil {
			return "", err
		}
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func datosDe(ruta string, hondo int) ([]string, error) {
	if esCarpeta(ruta) {
		return datosDeCarpeta(ruta), nil
	}
	x := strings.ToLower(filepath.Ext(ruta))
	if (x != ".cue" && x != ".m3u") || hondo > 1 {
		return []string{ruta}, nil
	}
	b, err := os.ReadFile(ruta)
	if err != nil {
		return nil, err
	}
	var r []string
	if x == ".cue" {
		for _, m := range piezaCue.FindAllStringSubmatch(string(b), -1) {
			if p := filepath.Join(filepath.Dir(ruta), filepath.Base(m[1]+m[2])); !slices.Contains(r, p) {
				r = append(r, p)
			}
		}
	} else {
		for _, l := range strings.Split(string(b), "\n") {
			if l = strings.TrimSpace(l); l != "" && !strings.HasPrefix(l, "#") {
				d, err := datosDe(filepath.Join(filepath.Dir(ruta), filepath.Base(l)), hondo+1)
				if err != nil {
					return nil, err
				}
				r = append(r, d...)
			}
		}
	}
	if len(r) == 0 {
		return nil, errors.New("El juego no dice cuáles son sus ficheros.")
	}
	return r, nil
}
