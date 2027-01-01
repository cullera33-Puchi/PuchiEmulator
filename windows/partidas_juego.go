// Las partidas anteriores de un juego (v0.225.0): al cerrarlo se guarda lo que ha cambiado, y desde la app se vuelve a una de antes sin
// tocar las de los demás juegos. Qué es suyo lo dice el propio emulador: las carpetas de partidas en las que ha escrito mientras se jugaba
package main

import (
	"archive/zip"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"
)

// hondoDe: en cada emulador, cuántas carpetas hasta la de una partida. Con menos, el fichero es la partida
var hondoDe = map[string]map[string]int{
	"pcsx2": {"memcards": 3}, "dolphin": {"GC": 4, "gci": 2, "Wii": 4}, "retroarch": {"saves": 9}, "duckstation": {"memcards": 9},
	"rpcs3": {"dev_hdd0": 5}, "cemu": {"mlc01": 5}, "xenia": {"content": 3}, "ryujinx": {"bis": 4}, "eden": {"nand": 6},
}

// piezaDe: la carpeta o el fichero de la partida al que pertenece uno, o nada si es de toda la consola
func piezaDe(clave, ruta string) string {
	p := strings.Split(ruta, "/")
	n := hondoDe[clave][p[0]]
	baja := strings.ToLower(ruta)
	switch {
	case n == 0 || len(p) < n && (clave == "rpcs3" || clave == "cemu" || clave == "xenia" || clave == "ryujinx" || clave == "eden"):
		return ""
	case clave == "pcsx2" && (len(p) < 3 || dePcsx2(p[2])):
		// La lista de la tarjeta y su formato los rehace el emulador. Una tarjeta en un solo fichero es de todos los juegos
		return ""
	case clave == "rpcs3" && p[3] != "savedata", clave == "ryujinx" && p[2] != "save", clave == "ryujinx" && p[1] != "user", clave == "eden" && p[1] != "user":
		return ""
	case clave == "xenia" && strings.EqualFold(p[2], "FFFE07D1"):
		// El perfil del jugador
		return ""
	case clave == "dolphin" && p[0] == "Wii" && (p[1] != "title" || p[2] == "00000001"), clave == "dolphin" && p[0] == "GC" && (len(p) < 4 || !strings.HasSuffix(baja, ".gci")):
		return ""
	}
	return strings.Join(p[:min(n, len(p))], "/")
}

func carpetaDelJuego(c *Config, id string) string {
	return filepath.Join(carpetaCopias(c), "Por juego", id)
}

const maxAnteriores = 15

// Anterior es una partida de antes de un juego
type Anterior struct {
	Nombre string `json:"nombre"`
	Fecha  int64  `json:"fecha"`
	Tam    int64  `json:"tam"`
}

// fichaCopia va dentro de cada una
type fichaCopia struct {
	Juego    string   `json:"juego"`
	Sistema  string   `json:"sistema"`
	Emulador string   `json:"emulador"`
	Piezas   []string `json:"piezas"`
	Suma     string   `json:"suma"`
}

var esID = func(id string) bool {
	return len(id) >= 8 && len(id) <= 64 && !strings.ContainsFunc(id, func(r rune) bool { return !strings.ContainsRune("0123456789abcdefghijklmnopqrstuvwxyz-", r) })
}

func (p *Programa) anteriores(j *JuegoApp) []Anterior {
	r := []Anterior{}
	if !esID(j.ID) {
		return r
	}
	es, _ := os.ReadDir(carpetaDelJuego(p.c, j.ID))
	for _, e := range es {
		f, err := time.ParseInLocation(formaFecha, strings.TrimSuffix(e.Name(), ".zip"), time.Local)
		if i, e2 := e.Info(); err == nil && e2 == nil && strings.HasSuffix(e.Name(), ".zip") {
			r = append(r, Anterior{e.Name(), f.UnixMilli(), i.Size()})
		}
	}
	sort.Slice(r, func(a, b int) bool { return r[a].Nombre > r[b].Nombre })
	return r
}

func leerFicha(ruta string) (*zip.ReadCloser, *fichaCopia, error) {
	z, err := zip.OpenReader(ruta)
	if err != nil {
		return nil, nil, errors.New("Esa partida está dañada o iCloud aún la está bajando.")
	}
	f := &fichaCopia{}
	if err := json.Unmarshal([]byte(z.Comment), f); err != nil || len(f.Piezas) == 0 {
		z.Close()
		return nil, nil, errors.New("Esa partida está dañada.")
	}
	return z, f, nil
}

// ficherosDePiezas: lo que hay ahora en las partidas que se digan, con su sitio en el emulador
func (p *Programa) ficherosDePiezas(e *Emulador, piezas []string) []copiable {
	var r []copiable
	for _, x := range p.loCopiable() {
		if c, resto, _ := strings.Cut(x.dentro, "/"); c == e.Clave && slices.Contains(piezas, piezaDe(c, resto)) {
			x.dentro = resto
			r = append(r, x)
		}
	}
	return r
}

// guardarDelJuego hace la copia de las partidas que ha tocado el juego desde que se abrió. Da si ha hecho una
func (p *Programa) guardarDelJuego(e *Emulador, j *JuegoApp, desde time.Time) (bool, error) {
	if !esID(j.ID) {
		return false, nil
	}
	var piezas []string
	for _, x := range p.loCopiable() {
		c, resto, _ := strings.Cut(x.dentro, "/")
		if c != e.Clave || x.fecha.Before(desde.Add(-2*time.Second)) {
			continue
		}
		if k := piezaDe(c, resto); k != "" && !slices.Contains(piezas, k) {
			piezas = append(piezas, k)
		}
	}
	if len(piezas) == 0 {
		return false, nil
	}
	return p.copiarPiezas(e, j, piezas, "")
}

func (p *Programa) copiarPiezas(e *Emulador, j *JuegoApp, piezas []string, nota string) (bool, error) {
	type dato struct {
		copiable
		b []byte
	}
	var l []dato
	h := sha1.New()
	for _, x := range p.ficherosDePiezas(e, piezas) {
		b, err := os.ReadFile(x.ruta)
		if err != nil {
			return false, fmt.Errorf("No se ha podido leer la partida: %v", err)
		}
		fmt.Fprintf(h, "%s|%d|", x.dentro, len(b))
		h.Write(b)
		l = append(l, dato{x, b})
	}
	if len(l) == 0 {
		return false, nil
	}
	f := fichaCopia{j.ID, j.Sistema, e.Clave, piezas, hex.EncodeToString(h.Sum(nil))}
	d := carpetaDelJuego(p.c, j.ID)
	if a := p.anteriores(j); len(a) > 0 {
		if z, u, err := leerFicha(filepath.Join(d, a[0].Nombre)); err == nil {
			z.Close()
			if u.Suma == f.Suma {
				return false, nil
			}
		}
	}
	if err := os.MkdirAll(d, 0o755); err != nil {
		return false, err
	}
	nombre := time.Now().Format(formaFecha) + ".zip"
	for i := 1; hay(filepath.Join(d, nombre)); i++ {
		nombre = time.Now().Add(time.Duration(i)*time.Second).Format(formaFecha) + ".zip"
	}
	tmp := filepath.Join(d, nombre+".a-medias")
	s, err := os.Create(tmp)
	if err != nil {
		return false, err
	}
	defer os.Remove(tmp)
	z := zip.NewWriter(s)
	for _, x := range l {
		var w io.Writer
		if w, err = z.CreateHeader(&zip.FileHeader{Name: x.dentro, Method: zip.Deflate, Modified: x.fecha}); err == nil {
			_, err = w.Write(x.b)
		}
		if err != nil {
			break
		}
	}
	if err == nil {
		t, _ := json.Marshal(f)
		z.SetComment(string(t))
		err = z.Close()
	}
	if err == nil {
		err = s.Sync()
	}
	if e := s.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = renombrar(tmp, filepath.Join(d, nombre))
	}
	if err != nil {
		return false, err
	}
	limpiarViejos(d, "", maxAnteriores)
	anotar("Partida de un juego de %s guardada en la copia%s: %d ficheros", j.Sistema, nota, len(l))
	return true, nil
}

// volverPartida deja las partidas de un juego como estaban en una copia. Lo de ahora se guarda antes, también como partida anterior
func (p *Programa) volverPartida(j *JuegoApp, nombre string, procesos Procesos) error {
	if !slices.ContainsFunc(p.anteriores(j), func(a Anterior) bool { return a.Nombre == nombre }) {
		return errors.New("Esa partida ya no está.")
	}
	z, f, err := leerFicha(filepath.Join(carpetaDelJuego(p.c, j.ID), nombre))
	if err != nil {
		return err
	}
	defer z.Close()
	e := p.emulador(f.Emulador)
	if e == nil || f.Juego != j.ID {
		return errors.New("El emulador de esa partida no está en el ordenador.")
	}
	if cerrado, err := seguroCerrado(e, procesos); err != nil {
		return err
	} else if !cerrado {
		return fmt.Errorf("Cierra %s antes de volver a esa partida.", e.Nombre)
	}
	// Todo leído y comprobado antes de tocar nada
	type dato struct {
		ruta  string
		b     []byte
		fecha time.Time
	}
	var l []dato
	queda := map[string]bool{}
	for _, x := range z.File {
		if !rutaDentro(x.Name) || !slices.Contains(f.Piezas, piezaDe(e.Clave, x.Name)) {
			return errors.New("Esa partida está dañada: no se ha cambiado nada.")
		}
		o, err := x.Open()
		if err != nil {
			return errors.New("Esa partida está dañada: no se ha cambiado nada.")
		}
		b, err := io.ReadAll(o)
		o.Close()
		if err != nil {
			return errors.New("Esa partida está dañada: no se ha cambiado nada.")
		}
		r := e.ruta(x.Name)
		queda[strings.ToLower(r)] = true
		l = append(l, dato{r, b, x.Modified})
	}
	if _, err := p.copiarPiezas(e, j, f.Piezas, ", antes de volver a otra"); err != nil {
		return fmt.Errorf("No se ha cambiado nada: %v", err)
	}
	sobra := p.ficherosDePiezas(e, f.Piezas)
	for _, x := range l {
		if err := escribirFechado(x.ruta, x.b, x.fecha); err != nil {
			return fmt.Errorf("No se ha podido volver del todo: %v. La de ahora está la primera en la lista.", err)
		}
	}
	for _, x := range sobra {
		if !queda[strings.ToLower(x.ruta)] {
			os.Remove(x.ruta)
		}
	}
	anotar("Vuelta a una partida anterior de un juego de %s: %d ficheros", j.Sistema, len(l))
	return nil
}
