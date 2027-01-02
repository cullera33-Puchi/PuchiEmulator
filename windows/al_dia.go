// Poner al día los emuladores que instala la app (v0.227.0). Solo esos: los que ya tenía el usuario no se tocan. Se cambian los ficheros del
// programa y nada de lo del usuario, y lo cambiado se guarda al lado para poder volver
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Puesto: de dónde salió el que hay
type Puesto struct {
	URL   string    `json:"url"`
	Fecha time.Time `json:"fecha"`
}

const ficheroPuestos = "emuladores-puestos.json"

func leerPuestos() map[string]Puesto {
	r := map[string]Puesto{}
	leerJSON(ficheroPuestos, &r)
	return r
}

func apuntarPuesto(clave, url string) {
	p := leerPuestos()
	p[clave] = Puesto{url, time.Now()}
	if err := guardarJSON(ficheroPuestos, p); err != nil {
		anotar("Sin apuntar la versión de %s: %v", clave, err)
	}
}

var suCarpeta = map[string]string{"pcsx2": "PCSX2", "dolphin": "Dolphin", "retroarch": "RetroArch", "cemu": "Cemu", "xenia": "Xenia", "rpcs3": "RPCS3", "ryujinx": "Ryubing", "eden": "Eden"}

// delUsuario: lo que hay dentro de cada emulador que no es del programa. Si ya está, el de la versión nueva no lo pisa
var delUsuario = map[string][]string{
	"pcsx2":     {"inis", "memcards", "sstates", "bios", "textures", "cheats", "gamesettings", "snaps", "logs", "cache", "covers", "portable.ini", "portable.txt"},
	"dolphin":   {"User", "portable.txt"},
	"retroarch": {"autoconfig", "cheats", "cores", "retroarch.cfg", "retroarch-core-options.cfg", "config", "saves", "states", "system", "logs", "playlists", "screenshots"},
	"cemu":      {"portable", "settings.xml", "keys.txt", "mlc01"},
	"xenia":     {"portable.txt", "content", "cache", "xenia-canary.config.toml", "xconfig.settings", "config"},
	"rpcs3":     {"portable", "config", "GuiConfigs", "dev_hdd0", "dev_hdd1", "dev_flash"},
	"ryujinx":   {"portable"},
	"eden":      {"user"},
}

func esDelUsuario(clave, rel string) bool {
	primero, _, _ := strings.Cut(filepath.ToSlash(rel), "/")
	for _, x := range delUsuario[clave] {
		if strings.EqualFold(primero, x) {
			return true
		}
	}
	return false
}

func anteriorDe(d string) string { return d + ".anterior" }

// suya es la carpeta de un emulador que ha puesto la app, o nada
func (p *Programa) suya(clave string) string {
	e, d := p.emulador(clave), filepath.Join(carpetaSitio(p.c), "Emuladores", suCarpeta[clave])
	if e == nil || e.Exe == "" || suCarpeta[clave] == "" {
		return ""
	}
	if r, err := filepath.Rel(d, e.Exe); err != nil || !filepath.IsLocal(r) {
		return ""
	}
	if _, si := leerPuestos()[clave]; !si {
		return ""
	}
	return d
}

// EmuladorPuesto: lo que se enseña de cada uno
type EmuladorPuesto struct {
	Clave  string `json:"clave"`
	Nombre string `json:"nombre"`
	// Nueva: hay otra versión en su web. Volver: se guarda la de antes
	Nueva  bool   `json:"nueva,omitempty"`
	Volver bool   `json:"volver,omitempty"`
	Error  string `json:"error,omitempty"`
}

// versiones mira en la web de cada uno
func (p *Programa) versiones(mirar bool) []EmuladorPuesto {
	r, puestos := []EmuladorPuesto{}, leerPuestos()
	for _, c := range []string{"pcsx2", "dolphin", "retroarch", "cemu", "xenia", "rpcs3", "ryujinx", "eden"} {
		d := p.suya(c)
		if d == "" {
			continue
		}
		x := EmuladorPuesto{Clave: c, Nombre: p.emulador(c).Nombre, Volver: tieneExe(c, anteriorDe(d))}
		if mirar {
			if u, err := dondeBajar(c); err != nil {
				x.Error = err.Error()
			} else {
				x.Nueva = u != puestos[c].URL
			}
		}
		r = append(r, x)
	}
	return r
}

// bajarEmulador lo deja descomprimido en una carpeta nueva
func bajarEmulador(u, a string) error {
	tmp, err := os.MkdirTemp("", "puchi")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	f := filepath.Join(tmp, "emulador.7z")
	if err := bajarFichero(u, f); err != nil {
		return fmt.Errorf("No se ha podido bajar: %v", err)
	}
	if strings.HasSuffix(strings.ToLower(u), ".zip") {
		return sacarZip(f, a)
	}
	return sacar7z(f, a)
}

// cambioPendiente: un cambio de versión en marcha. Se apunta antes de mover nada, para acabarlo si se va la luz
type cambioPendiente struct {
	Clave string   `json:"clave"`
	Nueva string   `json:"nueva"`
	D     string   `json:"d"`
	Pasar []string `json:"pasar"`
}

const (
	ficheroCambio = "cambio-de-emulador.json"
	// Dentro de la versión guardada: de dónde salió, y los ajustes que llevaba, que otra más nueva puede haber cambiado de forma
	deDonde  = "puchi-version.txt"
	entonces = "puchi-ajustes"
	apartado = "puchi-apartado"
)

var ajustesDeVersion = map[string]string{"ryujinx": "portable/Config.json", "eden": "user/config/qt-config.ini", "pcsx2": "inis/PCSX2.ini"}

// mover: en las pruebas se corta a mitad
var mover = renombrar

func existe(f string) bool { _, err := os.Lstat(f); return !errors.Is(err, fs.ErrNotExist) }

// terminarCambio hace lo que falte, sea cual sea el punto en que se quedó: la versión nueva pasa a ser la carpeta del emulador, la de
// antes queda al lado, y lo del usuario pasa de una a otra
func terminarCambio() error {
	defer olvidarExes()
	b, err := leerSiHay(propio(ficheroCambio))
	if err != nil || b == nil {
		return err
	}
	var j cambioPendiente
	if json.Unmarshal(b, &j) != nil || j.D == "" {
		borrarPropio(ficheroCambio)
		return nil
	}
	antes := anteriorDe(j.D)
	vieja := antes + ".vieja"
	if existe(j.Nueva) {
		if existe(j.D) {
			if existe(antes) {
				os.RemoveAll(vieja)
				if err := mover(antes, vieja); err != nil {
					borrarPropio(ficheroCambio)
					return err
				}
			}
			if err := mover(j.D, antes); err != nil {
				// Con algo abierto, Windows no deja: no ha cambiado nada
				if existe(vieja) {
					mover(vieja, antes)
				}
				borrarPropio(ficheroCambio)
				return fmt.Errorf("el emulador está en uso: ciérralo y prueba otra vez")
			}
		}
		if err := mover(j.Nueva, j.D); err != nil {
			if mover(antes, j.D) == nil {
				if existe(vieja) {
					mover(vieja, antes)
				}
				borrarPropio(ficheroCambio)
			}
			return err
		}
	}
	for _, x := range j.Pasar {
		de, a := filepath.Join(antes, x), filepath.Join(j.D, x)
		if !existe(de) {
			continue
		}
		// El que trae la versión nueva, de fábrica: manda el del usuario. No se borra: si el cambio se quedó a medias, el emulador se ha
		// podido abrir por su cuenta y guardar ahí
		if existe(a) {
			b := filepath.Join(antes, apartado, x)
			os.RemoveAll(b)
			if err := os.MkdirAll(filepath.Dir(b), 0o755); err != nil {
				return err
			}
			if err := mover(a, b); err != nil {
				return err
			}
		}
		if err := mover(de, a); err != nil {
			return err
		}
	}
	os.RemoveAll(vieja)
	borrarPropio(ficheroCambio)
	return nil
}

// cambiarVersion pone `nueva` en lugar de `d`
func cambiarVersion(clave, nueva, d string) error {
	defer olvidarExes()
	if err := terminarCambio(); err != nil {
		return err
	}
	es, err := os.ReadDir(d)
	if err != nil {
		return err
	}
	j := cambioPendiente{clave, nueva, d, []string{}}
	for _, x := range es {
		// Lo que no viene en la otra tampoco es suyo: algo que ha dejado el usuario, o un núcleo que puso la app
		if n := x.Name(); n != entonces && n != deDonde && n != apartado && (esDelUsuario(clave, n) || !existe(filepath.Join(nueva, n))) {
			j.Pasar = append(j.Pasar, n)
		}
	}
	if err := guardarJSON(ficheroCambio, j); err != nil {
		return err
	}
	return terminarCambio()
}

// listoParaCambiar: con el emulador cerrado. Windows deja cambiar de nombre un programa abierto, así que se mira antes
func (p *Programa) listoParaCambiar(clave string) error {
	if si, err := seguroCerrado(p.emulador(clave), listaProcesos); err != nil {
		return err
	} else if !si {
		return fmt.Errorf("%s está abierto: ciérralo y prueba otra vez.", p.emulador(clave).Nombre)
	}
	return nil
}

func (p *Programa) actualizarEmulador(clave string) error {
	d := p.suya(clave)
	if d == "" {
		return errors.New("Ese emulador no lo ha puesto la app: actualízalo desde él.")
	}
	u, err := dondeBajar(clave)
	if err != nil {
		return fmt.Errorf("No se ha podido mirar: %v", err)
	}
	junto := d + ".a-medias"
	os.RemoveAll(junto)
	if err := bajarEmulador(u, junto+".bajado"); err != nil {
		os.RemoveAll(junto + ".bajado")
		return err
	}
	defer os.RemoveAll(junto + ".bajado")
	if err := renombrar(unaDentro(junto+".bajado"), junto); err != nil {
		return err
	}
	if !tieneExe(clave, junto) {
		os.RemoveAll(junto)
		return errors.New("Lo que se ha bajado no trae el emulador: no se cambia nada.")
	}
	if err := p.listoParaCambiar(clave); err != nil {
		os.RemoveAll(junto)
		return err
	}
	if _, err := p.copiarTodo(); err != nil {
		anotar("Sin copia antes de actualizar %s: %v", clave, err)
	}
	return p.ponerVersion(clave, junto, d, u)
}

func tieneExe(clave, d string) bool {
	es, _ := os.ReadDir(d)
	for _, x := range es {
		for _, y := range definiciones {
			if y.clave != clave {
				continue
			}
			for _, n := range y.exes {
				if i, err := x.Info(); err == nil && strings.EqualFold(n, x.Name()) && i.Size() > 0 {
					return true
				}
			}
		}
	}
	return false
}

func (p *Programa) ponerVersion(clave, nueva, d, u string) error {
	ajustes, era := []byte(nil), leerPuestos()[clave].URL
	f := filepath.FromSlash(ajustesDeVersion[clave])
	if f != "" {
		ajustes, _ = os.ReadFile(filepath.Join(d, f))
	}
	if err := cambiarVersion(clave, nueva, d); err != nil {
		return fmt.Errorf("No se ha podido cambiar: %v", err)
	}
	// La que se guarda, con su procedencia y los ajustes con los que iba
	escribir(filepath.Join(anteriorDe(d), deDonde), []byte(era))
	if ajustes != nil {
		escribir(filepath.Join(anteriorDe(d), entonces, f), ajustes)
	}
	// Y si vuelve una de antes, con los suyos
	if b, err := os.ReadFile(filepath.Join(d, entonces, f)); f != "" && err == nil {
		escribir(filepath.Join(d, f), b)
	}
	os.RemoveAll(filepath.Join(d, entonces))
	os.Remove(filepath.Join(d, deDonde))
	apuntarPuesto(clave, u)
	anotar("Cambiado %s, de %s", clave, u)
	return nil
}

// volverEmulador: la versión de antes. La de ahora queda guardada en su sitio, así que se puede volver a ella igual
func (p *Programa) volverEmulador(clave string) error {
	d := p.suya(clave)
	antes := anteriorDe(d)
	if d == "" || !tieneExe(clave, antes) {
		return errors.New("No se guarda ninguna versión anterior.")
	}
	if err := p.listoParaCambiar(clave); err != nil {
		return err
	}
	u, _ := os.ReadFile(filepath.Join(antes, deDonde))
	junto := d + ".a-medias"
	os.RemoveAll(junto)
	if err := renombrar(antes, junto); err != nil {
		return err
	}
	if err := p.ponerVersion(clave, junto, d, string(u)); err != nil {
		if !existe(propio(ficheroCambio)) && existe(junto) {
			renombrar(junto, antes)
		}
		return err
	}
	return nil
}
