// Los juegos que son una carpeta y no un fichero: los de PlayStation 3, con su PS3_GAME, y los de Wii U, con su code y su meta
package main

import (
	"encoding/xml"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var titulosWiiU = regexp.MustCompile(`(?s)<(longname_es|longname_en|longname_ja|title_id)[^>]*>(.*?)</`)

// juegoWiiU: el nombre y el código de la carpeta de un juego
func juegoWiiU(d string) (titulo, serie string, ok bool) {
	if l, _ := filepath.Glob(filepath.Join(d, "code", "*.rpx")); len(l) == 0 {
		return
	}
	b, err := os.ReadFile(filepath.Join(d, "meta", "meta.xml"))
	if err != nil {
		return
	}
	v := map[string]string{}
	for _, m := range titulosWiiU.FindAllStringSubmatch(string(b), -1) {
		var t string
		if xml.Unmarshal([]byte("<a>"+m[2]+"</a>"), &t) == nil {
			v[m[1]] = strings.Join(strings.Fields(t), " ")
		}
	}
	for _, k := range []string{"longname_es", "longname_en", "longname_ja"} {
		if titulo == "" {
			titulo = v[k]
		}
	}
	return titulo, strings.ToLower(v["title_id"]), true
}

var enCarpeta = map[string]func(string) (string, string, bool){"ps3": juegoPs3, "wiiu": juegoWiiU}

// carpetaDe: la de un juego que no es un fichero. Se guarda con el nombre de la carpeta y la consola de extensión
func carpetaDe(j *JuegoApp) string {
	es := enCarpeta[j.Sistema]
	if es == nil || !strings.EqualFold(filepath.Ext(j.Fichero), "."+j.Sistema) {
		return ""
	}
	n := filepath.Base(sinExtension(j.Fichero))
	if n == "." || n == ".." {
		return ""
	}
	d := filepath.Join(carpetaJuegos(leerConfig()), lleva[j.Sistema].carpeta, n)
	if _, _, ok := es(d); !ok {
		return ""
	}
	return d
}

// carpetasDeJuegos: los que hay
func carpetasDeJuegos(c *Config) []Nuevo {
	r := []Nuevo{}
	for _, sistema := range []string{"ps3", "wiiu"} {
		raiz := filepath.Join(carpetaJuegos(c), lleva[sistema].carpeta)
		es, _ := os.ReadDir(raiz)
		for _, e := range es {
			d := filepath.Join(raiz, e.Name())
			t, s, ok := enCarpeta[sistema](d)
			// En la Wii U, una actualización o un contenido tienen la misma forma: el código del juego empieza por 00050000
			if !ok || sistema == "wiiu" && s != "" && !strings.HasPrefix(s, "00050000") {
				continue
			}
			var tam int64
			filepath.WalkDir(d, func(_ string, f fs.DirEntry, err error) error {
				if err == nil && !f.IsDir() {
					if i, err := f.Info(); err == nil {
						tam += i.Size()
					}
				}
				return nil
			})
			r = append(r, Nuevo{Ruta: d, Nombre: e.Name() + "." + sistema, Titulo: t, Sistema: sistema, Tam: tam, Serie: s})
		}
	}
	return r
}

// datosDeCarpeta: los ficheros que dicen qué juego es
func datosDeCarpeta(d string) []string {
	if l, _ := filepath.Glob(filepath.Join(d, "code", "*.rpx")); len(l) > 0 {
		return []string{filepath.Join(d, "meta", "meta.xml"), l[0]}
	}
	return []string{filepath.Join(d, "PS3_GAME", "PARAM.SFO"), filepath.Join(d, "PS3_GAME", "USRDIR", "EBOOT.BIN")}
}
