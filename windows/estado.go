package main

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Config es lo que elige el usuario
type Config struct {
	// Carpeta de iCloud Drive; vacía, la de siempre
	ICloud             string            `json:"icloud,omitempty"`
	CarpetasEmuladores []string          `json:"carpetasEmuladores,omitempty"`
	CarpetasJuegos     []string          `json:"carpetasJuegos,omitempty"`
	Datos              map[string]string `json:"datos,omitempty"`
	Preferido          map[string]string `json:"preferido,omitempty"`
	// SinAutomatico: no hacer nada en segundo plano
	SinAutomatico bool `json:"sinAutomatico,omitempty"`
	// ConRapidos: la copia de seguridad lleva también los guardados rápidos
	ConRapidos bool `json:"conRapidos,omitempty"`
	// Tamano de la app: «normal» o «grande». Vacío, según la pantalla
	Tamano string `json:"tamano,omitempty"`
	// SinRecomendados: lo que está en «Auto» se queda como esté en el emulador. SinPantalla: no se cambia el refresco ni la energía
	SinRecomendados bool `json:"sinRecomendados,omitempty"`
	SinPantalla     bool `json:"sinPantalla,omitempty"`
}

// Conocido es un juego del iPhone y lo que se sabe de su partida en este ordenador
type Conocido struct {
	Juego
	// Elementos: las carpetas o ficheros de la tarjeta que son suyos
	Elementos []string `json:"elementos,omitempty"`
	// Aparte: no se lleva al iPhone. Ya no está allí, o su partida de Windows es la misma que la de otro juego
	Aparte bool `json:"aparte,omitempty"`
	// Con: el juego con el que comparte la partida
	Con string `json:"con,omitempty"`
	// Compartida: hay más de un juego del iPhone con partida para este sitio
	Compartida bool `json:"compartida,omitempty"`
	// Mezclada: con la de un juego de otra consola, en el mismo fichero
	Mezclada bool `json:"mezclada,omitempty"`
	// Abierto: el nombre del fichero que se abre aquí, sin extensión, si no es el del iPhone
	Abierto string `json:"abierto,omitempty"`
	// Borrada: la del iPhone que se quitó al deshacer, cuando antes no había ninguna. No vuelve sola
	Borrada string `json:"borrada,omitempty"`
	// SinPoner: la partida del iPhone que no se ha podido poner, y con la que el usuario ya ha dicho que juega con la de aquí
	SinPoner string `json:"sinPoner,omitempty"`
}

// MediaPartida: la que había y la que se iba a poner
type MediaPartida struct {
	Antes  string `json:"antes,omitempty"`
	Puesta string `json:"puesta"`
}

// Estado es lo que recuerda el programa de una vez a otra
type Estado struct {
	Juegos map[string]*Conocido `json:"juegos"`
	// Abiertos: el nombre del fichero con que se abrió cada juego. Aparte, porque puede abrirse antes de saber de él por el iPhone
	Abiertos map[string]string `json:"abiertos,omitempty"`
	// UltimoIPhone: el último fichero del iPhone que se puso, y cuándo lo hizo el iPhone
	UltimoIPhone string `json:"ultimoIPhone,omitempty"`
	CreadoIPhone int64  `json:"creadoIPhone,omitempty"`
	// Enviado: las huellas del último fichero que se dejó al iPhone
	Enviado        string `json:"enviado,omitempty"`
	FicheroEnviado string `json:"ficheroEnviado,omitempty"`
	FechaEnviado   int64  `json:"fechaEnviado,omitempty"`
	// AMedias: las que se están poniendo ahora mismo, o se quedaron sin acabar
	AMedias map[string]MediaPartida `json:"aMedias,omitempty"`
	// ilegible: el fichero está y no se ha podido leer
	ilegible error
	// FirmaCopia: cómo estaban los ficheros en la última copia de seguridad
	FirmaCopia string `json:"firmaCopia,omitempty"`
	FechaCopia int64  `json:"fechaCopia,omitempty"`
	// FechaRevision: la última vez que se miró si había algo que copiar
	FechaRevision int64 `json:"fechaRevision,omitempty"`
	// Fallido: el fichero del iPhone que no se pudo poner entero. En segundo plano no se vuelve a intentar
	Fallido string `json:"fallido,omitempty"`
	// Avisado: los choques de los que ya se ha avisado
	Avisado string `json:"avisado,omitempty"`
}

func propio(n string) string { return filepath.Join(carpetaPropia(), n) }
func borrarPropio(n string)  { os.Remove(propio(n)) }

func carpetaPropia() string { return filepath.Join(env("LOCALAPPDATA"), "PuchiSincro") }

// leerJSON insiste un poco: el antivirus puede tenerlo cogido un momento. Da el error si está y no se puede leer; si no está, nada
func leerJSON(nombre string, v any) error {
	var b []byte
	var err error
	for i := range 10 {
		if b, err = leerSiHay(filepath.Join(carpetaPropia(), nombre)); err == nil {
			break
		}
		time.Sleep(time.Duration(i*20) * time.Millisecond)
	}
	if err != nil || b == nil {
		return err
	}
	if err := json.Unmarshal(b, v); err != nil {
		anotar("No se entiende %s: %v", nombre, err)
	}
	return nil
}

func guardarJSON(nombre string, v any) error {
	b, err := json.MarshalIndent(v, "", " ")
	if err != nil {
		return err
	}
	return escribir(filepath.Join(carpetaPropia(), nombre), b)
}

func leerConfig() *Config {
	c := &Config{}
	leerJSON("ajustes.json", c)
	if c.Datos == nil {
		c.Datos = map[string]string{}
	}
	if c.Preferido == nil {
		c.Preferido = map[string]string{}
	}
	return c
}

func leerEstado() *Estado {
	e := &Estado{}
	e.ilegible = leerJSON("estado.json", e)
	if e.Juegos == nil {
		e.Juegos = map[string]*Conocido{}
	}
	return e
}

/* ---- Registro ---- */

var cerrojoRegistro sync.Mutex

func anotar(f string, a ...any) {
	cerrojoRegistro.Lock()
	defer cerrojoRegistro.Unlock()
	p := filepath.Join(carpetaPropia(), "registro.txt")
	os.MkdirAll(carpetaPropia(), 0o755)
	if i, err := os.Stat(p); err == nil && i.Size() > 512<<10 {
		os.Rename(p, filepath.Join(carpetaPropia(), "registro-anterior.txt"))
	}
	if h, err := os.OpenFile(p, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
		fmt.Fprintf(h, "%s  %s\r\n", time.Now().Format("2006-01-02 15:04:05"), fmt.Sprintf(f, a...))
		h.Close()
	}
}

/* ---- iCloud ---- */

// carpetaICloud: la de iCloud Drive en Windows, o «» si no está
func carpetaICloud(c *Config) string {
	return primera(c.ICloud, filepath.Join(env("USERPROFILE"), "iCloudDrive"), filepath.Join(env("USERPROFILE"), "iCloud Drive"))
}

func carpetaPartidas(c *Config) string {
	if i := carpetaICloud(c); i != "" {
		return filepath.Join(i, "PuchiEmulator", "Partidas")
	}
	if laApp != nil {
		// Sin iCloud, aquí mismo: la app las lleva y las trae por Google Drive
		return filepath.Join(carpetaPropia(), "Partidas")
	}
	return ""
}

func carpetaCopias(c *Config) string {
	if i := carpetaICloud(c); i != "" {
		return filepath.Join(i, "PuchiEmulator", "Copias de Windows")
	}
	return filepath.Join(carpetaPropia(), "copias")
}

/* ---- Los juegos del ordenador ---- */

var romsVistas struct {
	sync.Mutex
	cuando time.Time
	lista  map[string][]string
}

// romsDe: los ficheros de juego con ese nombre, sin la extensión
func romsDe(base string) []string {
	romsVistas.Lock()
	defer romsVistas.Unlock()
	if romsVistas.lista == nil || time.Since(romsVistas.cuando) > 2*time.Minute {
		c := leerConfig()
		romsVistas.lista = map[string][]string{}
		carpetas := append([]string{}, c.CarpetasJuegos...)
		carpetas = append(carpetas, carpetaJuegos(c), carpetaSitio(c))
		for _, u := range unidades() {
			carpetas = append(carpetas, filepath.Join(u, "Emulacion"), filepath.Join(u, "Emulation", "roms"), filepath.Join(u, "Roms"))
		}
		carpetas = append(carpetas, filepath.Join(env("USERPROFILE"), "ROMs"), filepath.Join(env("USERPROFILE"), "ES-DE", "ROMs"))
		for _, r := range []string{filepath.Join(env("USERPROFILE"), "ES-DE", "settings", "es_settings.xml")} {
			if d := rutaRomsEsde(r); d != "" {
				carpetas = append(carpetas, d)
			}
		}
		if i := carpetaICloud(c); i != "" {
			carpetas = append(carpetas, i)
		}
		vistos := 0
		for _, d := range carpetas {
			filepath.WalkDir(d, func(p string, e fs.DirEntry, err error) error {
				if err != nil || vistos > 200000 {
					return filepath.SkipDir
				}
				vistos++
				if e.IsDir() {
					if n := strings.ToLower(e.Name()); p != d && (n == "emuladores" || n == "saves" || n == "partidas" || n == "copias de windows" || strings.HasPrefix(n, "dev_") || strings.Count(p[len(d):], string(filepath.Separator)) > 5) {
						return filepath.SkipDir
					}
					return nil
				}
				k := strings.ToLower(sinExtension(e.Name()))
				romsVistas.lista[k] = append(romsVistas.lista[k], p)
				return nil
			})
		}
		romsVistas.cuando = time.Now()
	}
	var r []string
	for _, p := range romsVistas.lista[strings.ToLower(base)] {
		switch strings.ToLower(filepath.Ext(p)) {
		case ".srm", ".sav", ".rtc", ".state", ".png", ".jpg", ".txt", ".xml", ".pdf", ".mp4", ".bkr", ".brm":
		default:
			r = append(r, p)
		}
	}
	return r
}

// olvidarRoms: han cambiado los ficheros, que se vuelvan a mirar
func olvidarRoms() {
	romsVistas.Lock()
	romsVistas.lista = nil
	romsVistas.Unlock()
}

func buscarRom(base string, extensiones ...string) string {
	for _, p := range romsDe(base) {
		for _, x := range extensiones {
			if strings.EqualFold(filepath.Ext(p), x) {
				return p
			}
		}
	}
	return ""
}

func rutaRomsEsde(ajustes string) string {
	b, err := os.ReadFile(ajustes)
	if err != nil {
		return ""
	}
	_, r, ok := strings.Cut(string(b), `name="ROMDirectory" value="`)
	if !ok {
		return ""
	}
	r, _, _ = strings.Cut(r, `"`)
	r = strings.ReplaceAll(strings.ReplaceAll(r, "&amp;", "&"), "~", env("USERPROFILE"))
	return primera(filepath.FromSlash(r))
}
