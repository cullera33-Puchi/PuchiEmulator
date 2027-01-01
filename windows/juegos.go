// Los juegos de la biblioteca en este ordenador: dónde está el fichero de cada uno, también en iCloud Drive, y traerlo
package main

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
)

// JuegoApp es un juego de la biblioteca, como lo manda la página
type JuegoApp struct {
	ID      string `json:"id"`
	Nombre  string `json:"nombre"`
	Sistema string `json:"sistema"`
	// Fichero: el nombre con el que se añadió. Copia: el de su copia de iCloud, si se sabe
	Fichero string `json:"fichero"`
	Copia   string `json:"copia,omitempty"`
	Tam     int64  `json:"tam"`
	Serie   string `json:"serie,omitempty"`
}

// Hallado es el fichero de un juego en este ordenador
type Hallado struct {
	Ruta string
	// EnNube: está en iCloud Drive y todavía no en el disco
	EnNube bool
	Zip    bool
	// Exacto: pesa lo mismo que el del iPhone. Si no, es otra versión o está en otro formato
	Exacto bool
}

// lleva: en qué consolas se juega desde el ordenador, su carpeta y qué ficheros valen
var lleva = map[string]struct {
	carpeta string
	ext     []string
}{
	"ps2":    {"PS2", []string{".iso", ".chd", ".cso", ".zso", ".gz", ".cue", ".bin"}},
	"gc":     {"GameCube", []string{".m3u", ".rvz", ".iso", ".gcm", ".ciso", ".gcz", ".wia"}},
	"wii":    {"Wii", []string{".rvz", ".wbfs", ".iso", ".ciso", ".gcz", ".wia", ".wad"}},
	"ps3":    {"PS3", []string{".iso", ".pkg"}},
	"switch": {"Switch", []string{".xci", ".nsp"}},
	"x360":   {"Xbox360", []string{".iso", ".zar"}},
	"wiiu":   {"WiiU", []string{".wua", ".wux", ".wud"}},
	"n64":    {"N64", []string{".z64", ".n64", ".v64"}},
	"psx":    {"PS1", []string{".m3u", ".cue", ".chd", ".pbp", ".iso", ".bin"}},
}

func carpetaJuegos(c *Config) string {
	if len(c.CarpetasJuegos) > 0 {
		return c.CarpetasJuegos[0]
	}
	for _, u := range unidades() {
		if d := filepath.Join(u, "Emulacion"); esCarpeta(d) {
			return d
		}
	}
	return filepath.Join(env("USERPROFILE"), "PuchiEmulator")
}

// carpetaSitio: donde la app pone emuladores y juegos sacados. Dentro de iCloud o de OneDrive se subiría todo, partidas incluidas
func carpetaSitio(c *Config) string {
	d := carpetaJuegos(c)
	for _, n := range []string{carpetaICloud(c), env("OneDrive"), env("OneDriveConsumer")} {
		if dentroDe(d, n) {
			return filepath.Join(env("USERPROFILE"), "PuchiEmulator")
		}
	}
	return d
}

var (
	deDisco  = regexp.MustCompile(`(?i)\s*[\(\[]?\b(disc|disk|disco|cd)\s*\.?\s*\d+(\s*(of|de)\s*\d+)?[\)\]]?\s*$`)
	prohibe  = regexp.MustCompile(`[/\\:]`)
	deWindow = regexp.MustCompile(`[<>:"/\\|?*\x00-\x1f]`)
)

// nombresDe: cómo se puede llamar el fichero de un juego, sin la extensión y del más seguro al que menos
func nombresDe(j *JuegoApp) []string {
	var r []string
	poner := func(n string) {
		n = strings.TrimSpace(n)
		if n != "" && !slices.Contains(r, n) {
			r = append(r, n)
		}
	}
	for _, f := range []string{j.Copia, j.Fichero} {
		b := sinExtension(f)
		poner(b)
		// La app quita lo que Archivos no admite, y junta los discos de un juego en un .zip con su nombre
		b = prohibe.ReplaceAllString(b, "-")
		poner(b)
		poner(deDisco.ReplaceAllString(b, ""))
	}
	poner(prohibe.ReplaceAllString(j.Nombre, "-"))
	if len(j.ID) >= 4 {
		for _, n := range slices.Clone(r) {
			poner(n + " [" + j.ID[:4] + "]")
		}
	}
	return r
}

var piezaCue = regexp.MustCompile(`(?im)^\s*FILE\s+(?:"([^"]+)"|(\S+))`)

// pesoDe: lo que pesa un juego, con las pistas de su hoja y los discos de su lista
func pesoDe(ruta string) int64 {
	i, err := os.Stat(ruta)
	if err != nil {
		return 0
	}
	x := strings.ToLower(filepath.Ext(ruta))
	if (x != ".cue" && x != ".m3u") || i.Size() > 1<<20 || enNube(ruta) {
		return i.Size()
	}
	b, err := os.ReadFile(ruta)
	if err != nil {
		return 0
	}
	var total int64
	if x == ".cue" {
		for _, m := range piezaCue.FindAllStringSubmatch(string(b), -1) {
			if k, err := os.Stat(filepath.Join(filepath.Dir(ruta), filepath.Base(m[1]+m[2]))); err == nil {
				total += k.Size()
			}
		}
		return total
	}
	for _, l := range strings.Split(string(b), "\n") {
		if l = strings.TrimSpace(l); l != "" && !strings.HasPrefix(l, "#") && !strings.HasSuffix(strings.ToLower(l), ".m3u") {
			total += pesoDe(filepath.Join(filepath.Dir(ruta), filepath.Base(l)))
		}
	}
	return total
}

// esDeOtra: el fichero, si ya está en el disco, dice que es de otra consola
func esDeOtra(ruta, sistema string) bool {
	if d, _ := discoDe(ruta); d != "" {
		return d != sistema
	}
	x := strings.ToLower(filepath.Ext(ruta))
	return (sistema == "gc" || sistema == "wii") && (x == ".iso" || x == ".gcm")
}

// hallar busca el fichero de un juego: antes el que ya está en el disco, y antes el que es igual que el del iPhone
func hallar(j *JuegoApp) *Hallado {
	que, ok := lleva[j.Sistema]
	if !ok {
		return nil
	}
	if d := carpetaDe(j); d != "" {
		return &Hallado{Ruta: d, Exacto: true}
	}
	var r *Hallado
	mejor := -1
	for n, nombre := range nombresDe(j) {
		for _, p := range romsDe(nombre) {
			x := strings.ToLower(filepath.Ext(p))
			h := &Hallado{Ruta: p, EnNube: enNube(p), Zip: x == ".zip"}
			orden := slices.Index(que.ext, x)
			if orden < 0 && !h.Zip {
				continue
			}
			peso := pesoDe(p)
			h.Exacto = peso == j.Tam || (h.Zip && peso > j.Tam && peso < j.Tam+j.Tam/50+(4<<20))
			if (h.Zip && !h.Exacto) || (!h.EnNube && esDeOtra(p, j.Sistema)) {
				continue
			}
			puntos := 40 - n - orden
			if h.Exacto {
				puntos += 100
			}
			if !h.EnNube {
				puntos += 200
			}
			if h.Zip {
				puntos -= 60
			}
			if puntos > mejor {
				r, mejor = h, puntos
			}
		}
	}
	return r
}

// Avance: lo que se lleva hecho, de 0 a 1. Con false, el usuario lo ha parado
type Avance func(hecho float64) bool

var errParado = errors.New("Parado.")

// bajar lee el fichero entero, que es lo que hace que iCloud lo traiga al disco, y pide que se quede
func bajar(ruta string, avance Avance) error {
	f, err := os.Open(ruta)
	if err != nil {
		return err
	}
	i, err := f.Stat()
	if err != nil {
		f.Close()
		return err
	}
	quedarse(ruta, true)
	// Leer en otro hilo: sin conexión, iCloud puede no contestar nunca, y cancelar tiene que poder cancelar
	type trozo struct {
		n   int
		err error
	}
	trozos, basta := make(chan trozo), make(chan struct{})
	defer close(basta)
	go func() {
		defer f.Close()
		b := make([]byte, 4<<20)
		for {
			n, err := f.Read(b)
			select {
			case trozos <- trozo{n, err}:
			case <-basta:
				return
			}
			if err != nil {
				return
			}
		}
	}()
	var van int64
	for {
		var t trozo
		llega := false
		select {
		case t = <-trozos:
			llega = true
		case <-time.After(300 * time.Millisecond):
		}
		van += int64(t.n)
		if !avance(float64(van) / float64(max(i.Size(), 1))) {
			return errParado
		}
		if !llega {
			continue
		}
		err := t.err
		if err == io.EOF {
			break
		}
		if err != nil {
			return fmt.Errorf("iCloud no ha podido traer el juego: %v", err)
		}
	}
	if van != i.Size() {
		return errors.New("iCloud no ha traído el juego entero. Vuelve a probar.")
	}
	return nil
}

// principalDe: el fichero que se abre de una carpeta con los de un juego. Con varios discos, la lista, que se hace si falta
func principalDe(carpeta, base, sistema string) (string, error) {
	es, err := os.ReadDir(carpeta)
	if err != nil {
		return "", err
	}
	que := lleva[sistema].ext
	por := map[string][]string{}
	for _, e := range es {
		x := strings.ToLower(filepath.Ext(e.Name()))
		por[x] = append(por[x], e.Name())
	}
	for _, x := range que {
		l := por[x]
		if len(l) == 0 {
			continue
		}
		if len(l) == 1 || sistema == "ps2" {
			return filepath.Join(carpeta, l[0]), nil
		}
		if x == ".bin" {
			return "", errors.New("Al juego le falta su .cue.")
		}
		sort.Slice(l, func(a, b int) bool { return natural(l[a]) < natural(l[b]) })
		m := filepath.Join(carpeta, base+".m3u")
		return m, escribir(m, []byte(strings.Join(l, "\n")+"\n"))
	}
	return "", errors.New("Dentro no hay ningún disco de esa consola.")
}

var cifras = regexp.MustCompile(`\d+`)

// natural: «Disc 10» detrás de «Disc 2»
func natural(n string) string {
	return cifras.ReplaceAllStringFunc(strings.ToLower(n), func(c string) string { return fmt.Sprintf("%08s", c) })
}

// descomprimir saca los ficheros de un .zip de la app a la carpeta de juegos. Cada uno se comprueba con su suma
func descomprimir(ruta, carpeta string, avance Avance) error {
	z, err := zip.OpenReader(ruta)
	if err != nil {
		return fmt.Errorf("El .zip no se puede abrir: %v", err)
	}
	defer z.Close()
	var total, van int64
	for _, f := range z.File {
		total += int64(f.UncompressedSize64)
	}
	if libre := espacioLibre(filepath.Dir(carpeta)); libre > 0 && libre < total+(512<<20) {
		return fmt.Errorf("No cabe: hacen falta %d GB libres.", (total>>30)+1)
	}
	tmp := carpeta + ".a-medias"
	os.RemoveAll(tmp)
	if err := os.MkdirAll(tmp, 0o755); err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	b := make([]byte, 4<<20)
	for _, f := range z.File {
		// Solo el nombre: nada de dentro puede salir de su carpeta
		n := deWindow.ReplaceAllString(filepath.Base(filepath.FromSlash(strings.ReplaceAll(f.Name, `\`, "/"))), "-")
		if f.FileInfo().IsDir() || n == "." || n == ".." || n == "" {
			continue
		}
		err := func() error {
			e, err := f.Open()
			if err != nil {
				return err
			}
			defer e.Close()
			s, err := os.OpenFile(filepath.Join(tmp, n), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
			if err != nil {
				return err
			}
			defer s.Close()
			for {
				k, err := e.Read(b)
				if k > 0 {
					if _, err := s.Write(b[:k]); err != nil {
						return err
					}
					van += int64(k)
					if !avance(float64(van) / float64(max(total, 1))) {
						return errParado
					}
				}
				if err == io.EOF {
					return s.Close()
				}
				if err != nil {
					return err
				}
			}
		}()
		if err == errParado {
			return err
		}
		if err != nil {
			return fmt.Errorf("No se ha podido sacar «%s»: %v", n, err)
		}
	}
	if esCarpeta(carpeta) {
		return errors.New("Ya hay una carpeta con ese juego.")
	}
	return renombrar(tmp, carpeta)
}

// preparar deja el juego listo para abrirlo y dice qué fichero es
func preparar(c *Config, j *JuegoApp, fase func(que string) Avance) (string, error) {
	h := hallar(j)
	if h == nil {
		olvidarRoms()
		if h = hallar(j); h == nil {
			return "", fmt.Errorf("No encuentro el juego. Se busca por su nombre, «%s», en la carpeta de juegos y en iCloud Drive.", primero(j.Copia, j.Fichero, j.Nombre))
		}
	}
	if h.EnNube {
		if libre := espacioLibre(filepath.Dir(h.Ruta)); libre > 0 && libre < j.Tam+(512<<20) {
			return "", fmt.Errorf("No cabe: hacen falta %d GB libres.", (j.Tam>>30)+1)
		}
		if err := bajar(h.Ruta, fase("trayendo")); err != nil {
			quedarse(h.Ruta, false)
			return "", err
		}
	}
	// La hoja de un disco, o la lista de varios, no es el juego: también lo que nombra
	if l, err := datosDe(h.Ruta, 0); err == nil && !h.Zip && !esCarpeta(h.Ruta) {
		for _, f := range l {
			if f != h.Ruta && enNube(f) {
				if err := bajar(f, fase("trayendo")); err != nil {
					quedarse(f, false)
					return "", err
				}
			}
		}
	}
	if !h.Zip {
		if esDeOtra(h.Ruta, j.Sistema) {
			return "", errors.New("El fichero con ese nombre es de otra consola.")
		}
		return h.Ruta, nil
	}
	base := strings.TrimRight(deWindow.ReplaceAllString(sinExtension(filepath.Base(h.Ruta)), "-"), ". ")
	d := filepath.Join(carpetaSitio(c), lleva[j.Sistema].carpeta, base)
	if err := os.MkdirAll(filepath.Dir(d), 0o755); err != nil {
		return "", err
	}
	if !esCarpeta(d) {
		if err := descomprimir(h.Ruta, d, fase("sacando")); err != nil {
			return "", err
		}
		escribir(filepath.Join(d, marcaSacado), []byte(h.Ruta))
	}
	// El .zip ya no hace falta en el disco: se queda solo en iCloud
	if dentroDe(h.Ruta, carpetaICloud(c)) {
		quedarse(h.Ruta, false)
	}
	olvidarRoms()
	return principalDe(d, base, j.Sistema)
}

// marcaSacado: la carpeta la ha hecho el programa, a partir del .zip que dice
const marcaSacado = ".puchiemulator"

func primero(t ...string) string {
	for _, x := range t {
		if x != "" {
			return x
		}
	}
	return ""
}

func dentroDe(ruta, carpeta string) bool {
	if carpeta == "" {
		return false
	}
	r, err := filepath.Rel(carpeta, ruta)
	return err == nil && r != ".." && !strings.HasPrefix(r, ".."+string(filepath.Separator))
}

// liberar quita el juego del disco, y solo si sigue en iCloud: o es su fichero de iCloud, o se sacó de un .zip que está allí
func liberar(c *Config, j *JuegoApp) error {
	h := hallar(j)
	if h == nil || h.EnNube {
		return nil
	}
	if esCarpeta(h.Ruta) {
		return errors.New("Los juegos en carpeta no se quitan desde aquí: si no hay otra copia, se pierden.")
	}
	nube := carpetaICloud(c)
	if dentroDe(h.Ruta, nube) {
		return quedarse(h.Ruta, false)
	}
	d := filepath.Dir(h.Ruta)
	b, err := os.ReadFile(filepath.Join(d, marcaSacado))
	if err != nil {
		return errors.New("Ese juego no está en iCloud Drive: si se quita, se pierde.")
	}
	z := string(b)
	if i, err := os.Stat(z); err != nil || !dentroDe(z, nube) || i.Size() < j.Tam {
		return errors.New("Su .zip ya no está en iCloud Drive: si se quita, se pierde.")
	}
	// RetroArch puede guardar la partida junto al juego
	es, err := os.ReadDir(d)
	if err != nil {
		return err
	}
	for _, x := range es {
		e := strings.ToLower(filepath.Ext(x.Name()))
		if slices.Contains([]string{".srm", ".sav", ".rtc", ".dsv", ".mcr", ".mcd", ".eep", ".fla"}, e) || strings.HasPrefix(e, ".state") {
			return errors.New("En la carpeta de ese juego está también su partida: no se quita.")
		}
	}
	defer olvidarRoms()
	return os.RemoveAll(d)
}
