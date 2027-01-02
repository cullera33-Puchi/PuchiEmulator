// La resolución de la Wii U. Cemu la cambia con los paquetes gráficos de su comunidad, uno por juego. Como solo activa el del juego que
// se abre, se pone lo elegido en todos los que saben de resolución
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

func carpetaPaquetes(e *Emulador) string {
	return filepath.Join(e.Datos, "graphicPacks", "downloadedGraphicPacks")
}

// traerPaquetes baja los paquetes de su repositorio, si no están. Los que haya bajado ya Cemu valen
func traerPaquetes(e *Emulador) error {
	d := carpetaPaquetes(e)
	if es, _ := os.ReadDir(d); len(es) > 20 {
		return nil
	}
	t, err := bajarTexto("https://api.github.com/repos/cemu-project/cemu_graphic_packs/releases/latest")
	if err != nil {
		return err
	}
	var v struct {
		Assets []struct {
			Name string `json:"name"`
			URL  string `json:"browser_download_url"`
		} `json:"assets"`
	}
	if err := json.Unmarshal([]byte(t), &v); err != nil {
		return err
	}
	for _, a := range v.Assets {
		if !strings.HasSuffix(strings.ToLower(a.Name), ".zip") {
			continue
		}
		tmp, err := os.MkdirTemp("", "puchi")
		if err != nil {
			return err
		}
		defer os.RemoveAll(tmp)
		f := filepath.Join(tmp, "paquetes.zip")
		if err := bajarFichero(a.URL, f); err != nil {
			return err
		}
		// Aparte hasta que estén todos: a medias, los que faltan no se volverían a pedir
		medio := d + ".a-medias"
		os.RemoveAll(medio)
		if err := sacarZip(f, medio); err != nil {
			os.RemoveAll(medio)
			return err
		}
		if !existe(d) {
			return renombrar(medio, d)
		}
		es, err := os.ReadDir(medio)
		if err != nil {
			return err
		}
		for _, x := range es {
			os.RemoveAll(filepath.Join(d, x.Name()))
			if err := renombrar(filepath.Join(medio, x.Name()), filepath.Join(d, x.Name())); err != nil {
				return err
			}
		}
		return os.RemoveAll(medio)
	}
	return errors.New("no encuentro los paquetes gráficos de Cemu")
}

var reMedida = regexp.MustCompile(`^(\d+)x(\d+)`)

// presetDe: de las resoluciones de un paquete, la que pide la escala: 720 líneas por cada paso, que es como dibuja la Wii U. Si no la
// tiene, la mayor que no se pase
func presetDe(reglas string, escala int) (categoria, nombre string) {
	mejor := 0
	for _, t := range strings.Split(strings.ReplaceAll(reglas, "\r\n", "\n"), "[Preset]")[1:] {
		if i := strings.Index(t, "\n["); i >= 0 {
			t = t[:i]
		}
		v := map[string]string{}
		for _, l := range strings.Split(t, "\n") {
			if k, x, ok := strings.Cut(l, "="); ok {
				x, _, _ = strings.Cut(x, "#")
				v[strings.TrimSpace(k)] = strings.Trim(strings.TrimSpace(x), `"`)
			}
		}
		c := strings.ToLower(v["category"])
		m := reMedida.FindStringSubmatch(v["name"])
		if m == nil || (c != "resolution" && c != "tv resolution") {
			continue
		}
		ancho, _ := strconv.Atoi(m[1])
		alto, _ := strconv.Atoi(m[2])
		// Solo las de 16:9: las demás las reparte el paquete por otra parte
		if ancho*9 < alto*16-20 || ancho*9 > alto*16+20 {
			continue
		}
		if alto <= 720*escala && alto > mejor {
			mejor, categoria, nombre = alto, v["category"], v["name"]
		}
	}
	return
}

var (
	rePaquetes = regexp.MustCompile(`(?s)[ \t]*<GraphicPack>.*?</GraphicPack>\r?\n?|[ \t]*<GraphicPack\s*/>\r?\n?`)
	rePieza    = regexp.MustCompile(`(?s)<Entry [^>]*filename="([^"]*)".*?(?:</Entry>|/>)`)
)

// resolucionCemu: el settings.xml con la resolución en todos los paquetes que la tienen. Los demás que tuviera activos se quedan
func resolucionCemu(e *Emulador, antes string, escala int) (string, error) {
	if err := traerPaquetes(e); err != nil {
		return "", err
	}
	nuestras, ya := "", map[string]bool{}
	esc := strings.NewReplacer("&", "&amp;", `"`, "&quot;", "<", "&lt;", ">", "&gt;")
	filepath.WalkDir(carpetaPaquetes(e), func(p string, x fs.DirEntry, err error) error {
		if err != nil {
			return filepath.SkipDir
		}
		if x.IsDir() || x.Name() != "rules.txt" {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return nil
		}
		c, n := presetDe(string(b), escala)
		r, err := filepath.Rel(e.Datos, p)
		if n == "" || err != nil {
			return nil
		}
		r = filepath.ToSlash(r)
		ya[strings.ToLower(r)] = true
		nuestras += fmt.Sprintf("\t\t<Entry filename=\"%s\">\n\t\t\t<Preset>\n\t\t\t\t<category>%s</category>\n\t\t\t\t<preset>%s</preset>\n\t\t\t</Preset>\n\t\t</Entry>\n", esc.Replace(r), esc.Replace(c), esc.Replace(n))
		return nil
	})
	for _, m := range rePieza.FindAllStringSubmatch(rePaquetes.FindString(antes), -1) {
		if !ya[strings.ToLower(strings.ReplaceAll(m[1], `\`, "/"))] {
			nuestras += "\t\t" + m[0] + "\n"
		}
	}
	t := rePaquetes.ReplaceAllString(antes, "")
	i := strings.LastIndex(t, "</content>")
	if i < 0 {
		return "", errors.New("los ajustes de Cemu no se entienden")
	}
	return t[:i] + "\t<GraphicPack>\n" + nuestras + "\t</GraphicPack>\n" + t[i:], nil
}
