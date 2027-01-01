// La Switch, con Ryubing (MIT) o Eden (GPLv3). Solo se juega en el ordenador. Las claves y el firmware son los de la consola del
// usuario: los pone él, y aquí solo se llevan a su sitio
package main

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

/* ---- Dónde bajan ---- */

// forjaDe: los dos están en su propio Forgejo, que contesta como GitHub
var forjaDe = map[string]string{"ryujinx": "https://git.ryujinx.app/api/v1/repos/projects/Ryubing", "eden": "https://git.eden-emu.dev/api/v1/repos/eden-emu/eden"}

// ficheroDe: de los de una versión, el de Windows. Eden tiene uno compilado para la ROG Ally
func ficheroDe(clave string, nombres []string, ally bool) int {
	buenos := map[string][]string{"ryujinx": {"-win_x64.zip"}, "eden": {"-amd64-clang-pgo.zip", "-amd64-msvc-standard.zip", "-amd64.zip"}}[clave]
	if clave == "eden" && ally {
		buenos = append([]string{"-rog-ally-clang-pgo.zip"}, buenos...)
	}
	for _, b := range buenos {
		if i := slices.IndexFunc(nombres, func(n string) bool {
			n = strings.ToLower(n)
			return strings.HasSuffix(n, b) && (clave != "eden" || strings.Contains(n, "windows"))
		}); i >= 0 {
			return i
		}
	}
	return -1
}

/* ---- Las claves y el firmware ---- */

func clavesSwitch(e *Emulador) string {
	if e.Clave == "eden" {
		return filepath.Join(e.Datos, "keys")
	}
	return filepath.Join(e.Datos, "system")
}

func firmwareSwitch(e *Emulador) string {
	if e.Clave == "eden" {
		return filepath.Join(e.Datos, "nand", "system", "Contents", "registered")
	}
	return filepath.Join(e.Datos, "bis", "system", "Contents", "registered")
}

func faltaSwitch(e *Emulador) string {
	if !hay(filepath.Join(clavesSwitch(e), "prod.keys")) {
		return "claves"
	}
	if es, _ := os.ReadDir(firmwareSwitch(e)); len(es) < 20 {
		return "firmware"
	}
	return ""
}

var reNca = regexp.MustCompile(`(?i)^([0-9a-f]{32})(\.cnmt)?\.nca$`)

// firmwareEn: las piezas del firmware que hay en una carpeta o en un .zip, y cómo abrirlas
func firmwareEn(ruta string) (map[string]func() (io.ReadCloser, error), func(), error) {
	r := map[string]func() (io.ReadCloser, error){}
	if esCarpeta(ruta) {
		es, err := os.ReadDir(ruta)
		for _, x := range es {
			if p := filepath.Join(ruta, x.Name()); !x.IsDir() && reNca.MatchString(x.Name()) {
				r[x.Name()] = func() (io.ReadCloser, error) { return os.Open(p) }
			}
		}
		return r, func() {}, err
	}
	z, err := zip.OpenReader(ruta)
	if err != nil {
		return nil, nil, err
	}
	for _, f := range z.File {
		partes := strings.Split(strings.ReplaceAll(f.Name, `\`, "/"), "/")
		n := partes[len(partes)-1]
		if n == "00" && len(partes) > 1 {
			n = partes[len(partes)-2]
		}
		if reNca.MatchString(n) {
			r[n] = f.Open
		}
	}
	return r, func() { z.Close() }, nil
}

// deSwitchHallado: las claves y el firmware que haya en la carpeta de juegos, en iCloud Drive o en las descargas
func deSwitchHallado(c *Config) (claves, firmware []string) {
	por := map[string]int{}
	vistos := 0
	for _, raiz := range []string{carpetaJuegos(c), carpetaICloud(c), filepath.Join(env("USERPROFILE"), "Downloads")} {
		if raiz == "" {
			continue
		}
		filepath.WalkDir(raiz, func(p string, e os.DirEntry, err error) error {
			if vistos++; err != nil || vistos > 80000 {
				return filepath.SkipDir
			}
			n := strings.ToLower(e.Name())
			if e.IsDir() {
				// Dentro de los emuladores están las que ya se pusieron
				if n == "emuladores" || strings.Count(strings.TrimPrefix(p, raiz), string(filepath.Separator)) > 5 {
					return filepath.SkipDir
				}
				return nil
			}
			switch {
			case n == "prod.keys":
				claves = append(claves, p)
			case reNca.MatchString(n):
				por[filepath.Dir(p)]++
			case strings.HasSuffix(n, ".zip") && strings.Contains(n, "firmware"):
				if enNube(p) {
					// Abrirlo lo baja: aquí, y mientras avance
					va, desde := 0.0, time.Now()
					if bajar(p, func(x float64) bool {
						if x > va {
							va, desde = x, time.Now()
						}
						return time.Since(desde) < 45*time.Second
					}) != nil {
						return nil
					}
				}
				if f, cerrar, err := firmwareEn(p); err == nil {
					cerrar()
					if len(f) > 100 {
						firmware = append(firmware, p)
					}
				}
			}
			return nil
		})
	}
	for d, n := range por {
		if n > 100 {
			firmware = append(firmware, d)
		}
	}
	sort.Slice(firmware, func(i, j int) bool { return filepath.Base(firmware[i]) < filepath.Base(firmware[j]) })
	return claves, firmware
}

// ponerSwitch lleva las claves y el firmware a un emulador. Si ya había firmware, el de antes solo se quita con el nuevo entero
func ponerSwitch(c *Config, e *Emulador) error {
	claves, firmware := deSwitchHallado(c)
	if len(claves) > 0 {
		for _, n := range []string{"prod.keys", "title.keys"} {
			f := filepath.Join(filepath.Dir(claves[0]), n)
			if !hay(f) {
				continue
			}
			if err := bajar(f, func(float64) bool { return true }); err != nil {
				return err
			}
			b, err := os.ReadFile(f)
			if err == nil {
				// Las que hubiera, al lado
				a := filepath.Join(clavesSwitch(e), n)
				if ya, e := leerSiHay(a); e != nil {
					err = e
				} else if len(ya) > 0 && !bytes.Equal(ya, b) {
					err = escribir(a+".antes", ya)
				}
				if err == nil {
					err = escribir(a, b)
				}
			}
			if err != nil {
				return err
			}
		}
	}
	falta := faltaSwitch(e)
	if falta == "claves" {
		return errors.New("No encuentro prod.keys. Sácalo de tu consola y déjalo en la carpeta de juegos, dentro de «Switch».")
	}
	if len(firmware) == 0 {
		if falta == "" {
			return nil
		}
		return errors.New("Las claves están puestas. Falta el firmware de tu consola: deja su .zip, con «firmware» en el nombre, o su carpeta en la de juegos, dentro de «Switch».")
	}
	// El último por su nombre: suelen llevar la versión
	return ponerFirmwareSwitch(e, firmware[len(firmware)-1])
}

func ponerFirmwareSwitch(e *Emulador, de string) error {
	if !esCarpeta(de) {
		if err := bajar(de, func(float64) bool { return true }); err != nil {
			return err
		}
	}
	piezas, cerrar, err := firmwareEn(de)
	if err != nil {
		return err
	}
	defer cerrar()
	if len(piezas) < 20 {
		return errors.New("Ese firmware no está entero.")
	}
	d := firmwareSwitch(e)
	nuevo := d + ".a-medias"
	os.RemoveAll(nuevo)
	defer os.RemoveAll(nuevo)
	for n, abrir := range piezas {
		n = strings.ToLower(n)
		sitio := filepath.Join(nuevo, n)
		if e.Clave == "ryujinx" {
			// Cada pieza, en una carpeta con su nombre
			sitio = filepath.Join(nuevo, n[:32]+".nca", "00")
		}
		if err := func() error {
			r, err := abrir()
			if err != nil {
				return err
			}
			defer r.Close()
			if err := os.MkdirAll(filepath.Dir(sitio), 0o755); err != nil {
				return err
			}
			f, err := os.Create(sitio)
			if err != nil {
				return err
			}
			_, err = io.Copy(f, r)
			if e := f.Close(); err == nil {
				err = e
			}
			return err
		}(); err != nil {
			return fmt.Errorf("No se ha podido copiar el firmware: %v", err)
		}
	}
	viejo := d + ".antes"
	os.RemoveAll(viejo)
	if esCarpeta(d) {
		if err := renombrar(d, viejo); err != nil {
			return err
		}
	}
	if err := renombrar(nuevo, d); err != nil {
		renombrar(viejo, d)
		return err
	}
	os.RemoveAll(viejo)
	anotar("Firmware de Switch puesto en %s: %d piezas", e.Nombre, len(piezas))
	return nil
}

/* ---- Actualizaciones y contenidos ---- */

// piezaNsp: un fichero de dentro de un .nsp, que es una lista de ficheros sin cifrar
type piezaNsp struct {
	nombre string
	tam    uint64
}

func dentroDeNsp(r io.ReaderAt) ([]piezaNsp, error) {
	var c [16]byte
	if _, err := r.ReadAt(c[:], 0); err != nil {
		return nil, err
	}
	n, t := int(binary.LittleEndian.Uint32(c[4:])), int(binary.LittleEndian.Uint32(c[8:]))
	if string(c[:4]) != "PFS0" || n > 10000 || t > 4<<20 {
		return nil, errors.New("no es un .nsp")
	}
	b := make([]byte, n*24+t)
	if _, err := r.ReadAt(b, 16); err != nil {
		return nil, err
	}
	l := make([]piezaNsp, 0, n)
	for i := range n {
		o := int(binary.LittleEndian.Uint32(b[i*24+16:]))
		if o >= t {
			return nil, errors.New("el .nsp está estropeado")
		}
		x, _, _ := strings.Cut(string(b[n*24+o:]), "\x00")
		l = append(l, piezaNsp{x, binary.LittleEndian.Uint64(b[i*24+8:])})
	}
	return l, nil
}

var (
	reTik  = regexp.MustCompile(`(?i)^(01[0-9a-f]{14})[0-9a-f]{16}\.(tik|cert)$`)
	reDeID = regexp.MustCompile(`(?i)\[(01[0-9a-f]{14})\]`)
)

// Extra de un juego: una actualización o un contenido adicional
type Extra struct {
	Ruta string
	ID   uint64
	// Trozo: el fichero de dentro que lleva los datos, en un contenido
	Trozo string
}

// actualiza: los identificadores de las actualizaciones acaban en 800; los del juego, en 000, y los de los contenidos, en lo demás
func (x Extra) actualiza() bool { return x.ID&0xfff == 0x800 }

func (x Extra) juego() uint64 {
	if x.actualiza() {
		return x.ID &^ 0xfff
	}
	return (x.ID &^ 0xfff) - 0x1000
}

// queExtra: el juego lo dice el billete que lleva dentro o, si no, el nombre del fichero
func queExtra(ruta string) (Extra, bool) {
	x := Extra{Ruta: ruta}
	f, err := os.Open(ruta)
	if err != nil {
		return x, false
	}
	defer f.Close()
	l, err := dentroDeNsp(f)
	if err != nil {
		return x, false
	}
	id := ""
	if m := reDeID.FindStringSubmatch(filepath.Base(ruta)); m != nil {
		id = m[1]
	}
	var mayor uint64
	for _, p := range l {
		if m := reTik.FindStringSubmatch(p.nombre); m != nil {
			id = m[1]
		}
		if strings.HasSuffix(strings.ToLower(p.nombre), ".nca") && !strings.Contains(strings.ToLower(p.nombre), ".cnmt") && p.tam > mayor {
			mayor, x.Trozo = p.tam, "/"+p.nombre
		}
	}
	x.ID, err = strconv.ParseUint(id, 16, 64)
	return x, err == nil && x.ID&0xfff != 0 && x.Trozo != ""
}

// carpetaExtras: «Actualizaciones», dentro de la de Switch, si está
func carpetaExtras(c *Config) string {
	if d := filepath.Join(carpetaJuegos(c), lleva["switch"].carpeta, "Actualizaciones"); esCarpeta(d) {
		return d
	}
	return ""
}

// extrasSwitch: los de la carpeta «Actualizaciones» de la de Switch
func extrasSwitch(c *Config) []Extra {
	var r []Extra
	filepath.WalkDir(filepath.Join(carpetaJuegos(c), lleva["switch"].carpeta), func(p string, e os.DirEntry, err error) error {
		if err != nil {
			return filepath.SkipDir
		}
		if !e.IsDir() && strings.EqualFold(filepath.Ext(p), ".nsp") && strings.Contains(strings.ToLower(filepath.ToSlash(p)), "/actualizaciones/") && !enNube(p) {
			if x, ok := queExtra(p); ok {
				r = append(r, x)
			}
		}
		return nil
	})
	return r
}

// ponerExtras se los da al emulador, sin copiarlos: a Ryubing, en la ficha de cada juego. De las actualizaciones vale la última, que por el
// nombre suele ser la última de la lista. Lo que el usuario tuviera puesto se queda
func ponerExtras(e *Emulador, l []Extra) error {
	if e.Clave != "ryujinx" {
		return nil
	}
	type pieza struct {
		Ruta string `json:"path"`
		ID   uint64 `json:"title_id"`
		Si   bool   `json:"is_enabled"`
	}
	type caja struct {
		Ruta   string  `json:"path"`
		Piezas []pieza `json:"dlc_nca_list"`
	}
	type versiones struct {
		Puesta string   `json:"selected"`
		Rutas  []string `json:"paths"`
	}
	por := map[uint64][]Extra{}
	for _, x := range l {
		por[x.juego()] = append(por[x.juego()], x)
	}
	for id, l := range por {
		d := filepath.Join(e.Datos, "games", fmt.Sprintf("%016x", id))
		var v versiones
		var cajas []caja
		leer := func(n string, a any) error {
			b, err := leerSiHay(filepath.Join(d, n))
			if err != nil || b == nil {
				return err
			}
			return json.Unmarshal(b, a)
		}
		// Si no se entienden, no se tocan
		if err := errors.Join(leer("updates.json", &v), leer("dlc.json", &cajas)); err != nil {
			return err
		}
		cambia := [2]bool{}
		for _, x := range l {
			if x.actualiza() {
				if !slices.Contains(v.Rutas, x.Ruta) {
					v.Rutas, v.Puesta, cambia[0] = append(v.Rutas, x.Ruta), x.Ruta, true
				}
			} else if !slices.ContainsFunc(cajas, func(c caja) bool { return c.Ruta == x.Ruta }) {
				cajas, cambia[1] = append(cajas, caja{x.Ruta, []pieza{{x.Trozo, x.ID, true}}}), true
			}
		}
		for i, q := range []struct {
			n string
			a any
		}{{"updates.json", v}, {"dlc.json", cajas}} {
			if !cambia[i] {
				continue
			}
			b, err := json.MarshalIndent(q.a, "", "  ")
			if err == nil {
				err = escribir(filepath.Join(d, q.n), b)
			}
			if err != nil {
				return err
			}
		}
	}
	return nil
}

/* ---- Los botones ---- */

// deNintendo: el botón de la app, su nombre en Ryubing y en Eden, y el del mando si no se cambia, que es el que está en su sitio
var deNintendo = []struct {
	app, lado, ryubing, eden string
	siempre                  int
}{
	{"A", "right", "button_a", "button_a", 1}, {"B", "right", "button_b", "button_b", 0}, {"X", "right", "button_x", "button_x", 3}, {"Y", "right", "button_y", "button_y", 2},
	{"L", "left", "button_l", "button_l", 4}, {"R", "right", "button_r", "button_r", 5}, {"L2", "left", "button_zl", "button_zl", 6}, {"R2", "right", "button_zr", "button_zr", 7},
	{"SELECT", "left", "button_minus", "button_minus", 8}, {"START", "right", "button_plus", "button_plus", 9},
	{"L3", "left", "stick_button", "button_lstick", 10}, {"R3", "right", "stick_button", "button_rstick", 11},
}

// uno: el botón del mando que hace una cosa de la consola. Estos emuladores solo admiten uno para cada una
func (b Botones) uno(app string, siempre int) int {
	if len(b) == 0 {
		return siempre
	}
	if l := b[app]; len(l) > 0 {
		return l[0]
	}
	return -1
}

var enRyubing = map[int]string{-1: "Unbound", 0: "A", 1: "B", 2: "X", 3: "Y", 4: "LeftShoulder", 5: "RightShoulder", 6: "LeftTrigger", 7: "RightTrigger", 8: "Minus", 9: "Plus", 10: "LeftStick", 11: "RightStick"}

// ryubing: su ficha del mando, con el identificador que le da él: el orden y el modelo de SDL sin la suma del nombre
func (m Mando) ryubing(b Botones) map[string]any {
	g := m.Guid
	if len(g) < 32 {
		return nil
	}
	palanca := func(l string) map[string]any {
		return map[string]any{"joystick": l, "invert_stick_x": false, "invert_stick_y": false, "rotate90_cw": false}
	}
	r := map[string]any{
		"version": 1, "backend": "GamepadSDL3", "name": m.Nombre,
		"id":              "0-0000" + g[2:4] + g[0:2] + "-" + g[10:12] + g[8:10] + "-" + g[14:16] + g[12:14] + "-" + g[16:20] + "-" + g[20:32],
		"controller_type": "ProController", "player_index": "Player1",
		"deadzone_left": 0.1, "deadzone_right": 0.1, "range_left": 1, "range_right": 1, "trigger_threshold": 0.5,
		"motion":             map[string]any{"motion_backend": "GamepadDriver", "sensitivity": 100, "gyro_deadzone": 1, "enable_motion": true},
		"rumble":             map[string]any{"strong_rumble": 1, "weak_rumble": 1, "enable_rumble": true},
		"led":                map[string]any{"enable_led": false, "turn_off_led": false, "use_rainbow": false, "led_color": 0},
		"left_joycon_stick":  palanca("Left"),
		"right_joycon_stick": palanca("Right"),
		"left_joycon":        map[string]any{"button_sl": "Unbound", "button_sr": "Unbound", "dpad_up": "DpadUp", "dpad_down": "DpadDown", "dpad_left": "DpadLeft", "dpad_right": "DpadRight"},
		"right_joycon":       map[string]any{"button_sl": "Unbound", "button_sr": "Unbound"},
	}
	// El de Nintendo lleva las letras al revés, y Ryubing mira las letras
	nintendo := m.Vid == 0x057e
	for _, x := range deNintendo {
		i := b.uno(x.app, x.siempre)
		if nintendo && i >= 0 && i < 4 {
			i ^= 1
		}
		sitio := x.lado + "_joycon"
		if x.ryubing == "stick_button" {
			sitio += "_stick"
		}
		r[sitio].(map[string]any)[x.ryubing] = enRyubing[i]
	}
	return r
}

// enBotonSdl: los números de siempre, en los de SDL. Los gatillos son ejes
var enBotonSdl = map[int]string{0: "b0", 1: "b1", 2: "b2", 3: "b3", 4: "b9", 5: "b10", 6: "a4", 7: "a5", 8: "b4", 9: "b6", 10: "b7", 11: "b8", 12: "b11", 13: "b12", 14: "b13", 15: "b14"}

// eden: sus líneas de [Controls]. Nombra los botones por lo que son en el aparato
func (m Mando) eden(b Botones) [][2]string {
	if len(m.Guid) < 32 || len(m.Atado) == 0 {
		return nil
	}
	de := "engine:sdl,port:0,guid:" + m.Guid[:4] + "0000" + m.Guid[8:]
	boton := func(i int) string {
		x := m.Atado[enBotonSdl[i]]
		if x == "" {
			return "[empty]"
		}
		if strings.HasPrefix(x, "axis:") {
			x += ",threshold:0.5,invert:+"
		}
		return `"` + de + "," + x + `"`
	}
	r := [][2]string{{"player_0_type", "0"}, {"player_0_connected", "true"}, {"player_0_vibration_enabled", "true"}}
	for _, x := range deNintendo {
		r = append(r, [2]string{"player_0_" + x.eden, boton(b.uno(x.app, x.siempre))})
	}
	for i, n := range []string{"button_dup", "button_ddown", "button_dleft", "button_dright"} {
		r = append(r, [2]string{"player_0_" + n, boton(12 + i)})
	}
	for i, n := range []string{"lstick", "rstick"} {
		x, y := strings.TrimPrefix(m.Atado["a"+strconv.Itoa(i*2)], "axis:"), strings.TrimPrefix(m.Atado["a"+strconv.Itoa(i*2+1)], "axis:")
		if x != "" && y != "" {
			r = append(r, [2]string{"player_0_" + n, `"` + de + ",axis_x:" + x + ",axis_y:" + y + `,offset_x:0,offset_y:0,invert_x:+,invert_y:+,deadzone:0.10"`})
		}
	}
	for _, n := range []string{"motionleft", "motionright"} {
		r = append(r, [2]string{"player_0_" + n, `"` + de + `,motion:0"`})
	}
	return r
}

/* ---- La imagen ---- */

// ajustesRyubing: su Config.json con lo del juego. Sin el fichero, el que pondría él la primera vez
func ajustesRyubing(antes []byte, b Botones, m Imagen) ([]byte, error) {
	t := antes
	if len(t) == 0 {
		t = []byte(plantillaRyubing)
	}
	var c map[string]any
	d := json.NewDecoder(strings.NewReader(strings.TrimPrefix(string(t), "\ufeff")))
	d.UseNumber()
	if err := d.Decode(&c); err != nil {
		return nil, fmt.Errorf("los ajustes de Ryubing no se entienden: %v", err)
	}
	if m.Escala > 0 {
		c["res_scale"], c["res_scale_custom"] = min(m.Escala, 4), 1
	}
	switch m.Mejora {
	case "no":
		c["anti_aliasing"], c["scaling_filter"] = "None", "Bilinear"
	case "bordes":
		c["anti_aliasing"], c["scaling_filter"] = "SmaaUltra", "Bilinear"
	case "nitida":
		c["anti_aliasing"], c["scaling_filter"], c["scaling_filter_level"] = "SmaaUltra", "Fsr", 80
	}
	switch m.Consola {
	case "portatil":
		c["docked_mode"] = false
	case "tele":
		c["docked_mode"] = true
	}
	// Mientras está el menú se para entero: que no haga nada al perder el foco
	c["focus_lost_action_type"] = "DoNothing"
	c["show_confirm_exit"], c["check_updates_on_start"], c["update_checker_type"] = false, false, "Off"
	if x := m.mando.ryubing(b); x != nil {
		c["input_config"] = []any{x}
		c["player_input_assignments"] = []any{map[string]any{"player_index": "Player1", "enable_dynamic_input_swap": false, "devices": []any{map[string]any{"type": "Controller", "id": x["id"]}}}}
	}
	return json.MarshalIndent(c, "", "  ")
}

// cambiosEden: cada clave va con otra que dice si es la de siempre
func cambiosEden(e *Emulador, b Botones, m Imagen) []cambioIni {
	f := filepath.Join(e.Datos, "config", "qt-config.ini")
	var r []cambioIni
	pon := func(s, k, v string) {
		r = append(r, cambioIni{f, s, k + `\default`, "false"}, cambioIni{f, s, k, v})
	}
	if m.Escala > 0 {
		pon("Renderer", "resolution_setup", map[int]string{1: "3", 2: "6", 3: "7", 4: "8", 5: "9", 6: "10"}[min(m.Escala, 6)])
	}
	switch m.Mejora {
	case "no":
		pon("Renderer", "anti_aliasing", "0")
		pon("Renderer", "scaling_filter", "1")
	case "bordes":
		pon("Renderer", "anti_aliasing", "2")
		pon("Renderer", "scaling_filter", "1")
	case "nitida":
		pon("Renderer", "anti_aliasing", "2")
		pon("Renderer", "scaling_filter", "6")
	}
	switch m.Consola {
	case "portatil":
		pon("System", "use_docked_mode", "0")
	case "tele":
		pon("System", "use_docked_mode", "1")
	}
	pon("UI", "pauseWhenInBackground", "false")
	pon("UI", "confirmStop", "2")
	pon("UI", "check_for_updates", "false")
	// Las actualizaciones y los contenidos los busca él en las carpetas que se le digan
	if d := m.extras; d != "" {
		n, _ := strconv.Atoi(leerIni(f)[`UI/Paths\external_content_dirs\size`])
		ya := false
		for i := 1; i <= n; i++ {
			ya = ya || filepath.Clean(filepath.FromSlash(leerIni(f)[fmt.Sprintf(`UI/Paths\external_content_dirs\%d\path`, i)])) == d
		}
		if !ya {
			k := fmt.Sprintf(`Paths\external_content_dirs\%d\path`, n+1)
			r = append(r, cambioIni{f, "UI", k, filepath.ToSlash(d)}, cambioIni{f, "UI", `Paths\external_content_dirs\size`, strconv.Itoa(n + 1)})
		}
	}
	for _, l := range m.mando.eden(b) {
		pon("Controls", l[0], l[1])
	}
	return r
}
