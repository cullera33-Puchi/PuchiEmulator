// El fichero de partidas que va y viene por iCloud Drive, igual que en src/lib/sincro/paquete.ts
package main

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"time"
)

const (
	formatoSincro = "puchiemulator-sincro"
	versionSincro = 1
	indiceSincro  = "puchiemulator.json"
	maxPrevias    = 40
	tamMaximo     = 600 << 20
)

type Juego struct {
	ID       string   `json:"id"`
	Nombre   string   `json:"nombre"`
	Sistema  string   `json:"sistema"`
	Serie    string   `json:"serie,omitempty"`
	Base     string   `json:"base"`
	Fecha    int64    `json:"fecha,omitempty"`
	Huella   string   `json:"huella,omitempty"`
	Previas  []string `json:"previas,omitempty"`
	Carpeta  string   `json:"carpeta,omitempty"`
	Ficheros []string `json:"ficheros,omitempty"`
}

type Indice struct {
	Formato string  `json:"formato"`
	Version int     `json:"version"`
	Origen  string  `json:"origen"`
	Creado  int64   `json:"creado"`
	Juegos  []Juego `json:"juegos"`
}

type Partida struct {
	Juego
	Contenido []Fichero
	// Mal: por qué no se puede poner en Windows
	Mal string
}

var (
	errDanado  = errors.New("El fichero de partidas está dañado o a medio bajar. Si iCloud aún lo está bajando, espera un momento.")
	errNoEs    = errors.New("No es un fichero de partidas de PuchiEmulator.")
	errVersion = errors.New("El fichero de partidas es de una versión más nueva: actualiza PuchiSincro.")
	reDisco    = regexp.MustCompile(`(?i)^[a-z]:`)
	reReserva  = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$`)
)

// enWindows: la ruta como queda en el disco. PCSX2 cambia los nombres que Windows no admite
func enWindows(sistema, ruta string) string {
	if sistema != "ps2" {
		return ruta
	}
	partes := strings.Split(ruta, "/")
	for i := range partes {
		if partes[i] != "." && partes[i] != ".." {
			partes[i], _ = nombrePcsx2(partes[i])
		}
	}
	return strings.Join(partes, "/")
}

// rutaSegura: una ruta de dentro del paquete que no se sale de su carpeta, tampoco en Windows
func rutaSegura(r string) bool {
	if r == "" || strings.ContainsAny(r, "\\:*?\"<>|") || reDisco.MatchString(r) {
		return false
	}
	for _, c := range r {
		if c < 0x20 {
			return false
		}
	}
	for _, p := range strings.Split(r, "/") {
		if p == "" || p == "." || p == ".." || reReserva.MatchString(p) || strings.HasSuffix(p, ".") || strings.HasSuffix(p, " ") {
			return false
		}
	}
	return true
}

func leerPaquete(b []byte) (*Indice, []Partida, error) {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		return nil, nil, errDanado
	}
	dentro := map[string]*zip.File{}
	var total uint64
	for _, f := range z.File {
		dentro[f.Name] = f
		total += f.UncompressedSize64
	}
	if total > tamMaximo {
		return nil, nil, errNoEs
	}
	leer := func(n string) ([]byte, error) {
		f := dentro[n]
		if f == nil {
			return nil, errDanado
		}
		r, err := f.Open()
		if err != nil {
			return nil, errDanado
		}
		defer r.Close()
		d, err := io.ReadAll(io.LimitReader(r, int64(f.UncompressedSize64)+1))
		if err != nil || uint64(len(d)) != f.UncompressedSize64 {
			return nil, errDanado
		}
		return d, nil
	}
	if dentro[indiceSincro] == nil {
		return nil, nil, errNoEs
	}
	texto, err := leer(indiceSincro)
	if err != nil {
		return nil, nil, err
	}
	var ind Indice
	if json.Unmarshal(texto, &ind) != nil {
		return nil, nil, errDanado
	}
	if ind.Formato != formatoSincro {
		return nil, nil, errNoEs
	}
	if ind.Version > versionSincro {
		return nil, nil, errVersion
	}
	var partidas []Partida
	for _, j := range ind.Juegos {
		if j.Carpeta == "" || j.Huella == "" {
			continue
		}
		p := Partida{Juego: j}
		// Con él se hace el nombre del fichero en la carpeta del emulador: no puede llevar a otra
		if strings.ContainsAny(j.Base, `/\`) {
			p.Mal = "lleva un nombre de fichero que Windows no admite"
		}
		for _, ruta := range j.Ficheros {
			if !rutaSegura(enWindows(j.Sistema, ruta)) {
				p.Mal = "lleva un nombre de fichero que Windows no admite"
			}
			d, err := leer(j.Carpeta + "/" + ruta)
			if err != nil {
				return nil, nil, err
			}
			p.Contenido = append(p.Contenido, Fichero{ruta, d})
		}
		if huella(j.Sistema, p.Contenido) != j.Huella {
			return nil, nil, errDanado
		}
		if p.Fecha == 0 {
			p.Fecha = ind.Creado
		}
		partidas = append(partidas, p)
	}
	return &ind, partidas, nil
}

// deDentro: un fichero suelto del paquete, o nada si no lo lleva
func deDentro(b []byte, nombre string) ([]byte, error) {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		return nil, errDanado
	}
	for _, f := range z.File {
		if f.Name != nombre || f.UncompressedSize64 > maxBiblioteca {
			continue
		}
		r, err := f.Open()
		if err != nil {
			return nil, errDanado
		}
		defer r.Close()
		d, err := io.ReadAll(r)
		if err != nil {
			return nil, errDanado
		}
		return d, nil
	}
	return nil, nil
}

var reIlegal = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]+`)
var reEspacios = regexp.MustCompile(`\s+`)

func nombreLimpio(t string) string {
	n := strings.TrimRight(strings.TrimSpace(reEspacios.ReplaceAllString(reIlegal.ReplaceAllString(t, " "), " ")), ". ")
	if r := []rune(n); len(r) > 80 {
		n = strings.TrimRight(string(r[:80]), ". ")
	}
	if n == "" || reReserva.MatchString(n) {
		n = strings.TrimSpace("juego " + n)
	}
	return n
}

func hacerPaquete(partidas []Partida, ahora time.Time) ([]byte, error) {
	return hacerPaqueteCon(partidas, nil, ahora)
}

// hacerPaqueteCon: con la biblioteca de la app de este ordenador (horas, notas, diario, plan), si la hay
func hacerPaqueteCon(partidas []Partida, biblioteca []byte, ahora time.Time) ([]byte, error) {
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	z.RegisterCompressor(zip.Deflate, func(w io.Writer) (io.WriteCloser, error) { return flate.NewWriter(w, 6) })
	ind := Indice{Formato: formatoSincro, Version: versionSincro, Origen: "windows", Creado: ahora.UnixMilli(), Juegos: []Juego{}}
	poner := func(n string, d []byte) error {
		w, err := z.CreateHeader(&zip.FileHeader{Name: n, Method: zip.Deflate, Modified: ahora})
		if err == nil {
			_, err = w.Write(d)
		}
		return err
	}
	for _, p := range partidas {
		j := p.Juego
		corto := j.ID
		if len(corto) > 6 {
			corto = corto[:6]
		}
		j.Carpeta = fmt.Sprintf("%s/%s %s", j.Sistema, nombreLimpio(j.Nombre), corto)
		j.Ficheros = nil
		for _, f := range p.Contenido {
			if err := poner(j.Carpeta+"/"+f.Ruta, f.Datos); err != nil {
				return nil, err
			}
			j.Ficheros = append(j.Ficheros, f.Ruta)
		}
		ind.Juegos = append(ind.Juegos, j)
	}
	if len(biblioteca) > 0 {
		if err := poner(dentroBiblioteca, biblioteca); err != nil {
			return nil, err
		}
	}
	t, err := json.Marshal(ind)
	if err == nil {
		err = poner(indiceSincro, t)
	}
	if err == nil {
		err = z.Close()
	}
	return b.Bytes(), err
}

// conHuella añade huellas al final de las de antes; la que ya estaba pasa a ser la última
func conHuella(previas []string, nuevas ...string) []string {
	r := append([]string(nil), previas...)
	for _, n := range nuevas {
		if n == "" {
			continue
		}
		r = slices.DeleteFunc(r, func(x string) bool { return x == n })
		r = append(r, n)
	}
	if len(r) > maxPrevias {
		r = r[len(r)-maxPrevias:]
	}
	return r
}

const (
	dIgual  = "igual"
	dEntra  = "entra"
	dQueda  = "queda"
	dChoque = "choque"
)

// decidir: qué hacer con la partida que llega frente a la de aquí
func decidir(llega string, previasLlega []string, aqui string, previasAqui []string) string {
	if aqui == "" {
		return dEntra
	}
	if llega == aqui {
		return dIgual
	}
	sigue, detras := slices.Contains(previasLlega, aqui), slices.Contains(previasAqui, llega)
	if sigue == detras {
		return dChoque
	}
	if sigue {
		return dEntra
	}
	return dQueda
}
