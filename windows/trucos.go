// Los trucos y las texturas en HD de la app, en cada emulador y solo mientras dura el juego
package main

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

// Disco: lo que dice de qué versión es un juego. Suma: en PlayStation 2, la del ejecutable, que es como los nombra PCSX2
type Disco struct {
	Serie string `json:"serie"`
	Suma  string `json:"suma"`
}

const discosVistos = "discos-vistos.json"

var (
	bootPs  = regexp.MustCompile(`(?i)BOOT2?\s*=\s*cdrom0?:\\?([^;\r\n]+)`)
	seriePs = regexp.MustCompile(`([A-Z]{4})[_-]?(\d{3})\.?(\d{2})`)
	crcLog  = regexp.MustCompile(`(?m)\bCRC: ([0-9A-F]{8})\b`)
	serLog  = regexp.MustCompile(`(?m)\bSerial: ([A-Z]{4}-\d{5})\b`)
)

// identificarDisco mira el disco. Los comprimidos de PlayStation no se pueden leer así: valen lo que dijo PCSX2 la última vez
func identificarDisco(j *JuegoApp, ruta string) Disco {
	d := Disco{Serie: j.Serie}
	if ruta != "" && (j.Sistema == "gc" || j.Sistema == "wii") {
		if s, c := discoDe(ruta); s != "" && c != "" {
			d.Serie = c
			if r, ok := revisionDe(ruta); ok {
				d.Suma = fmt.Sprintf("r%d", r)
			}
		}
		return d
	}
	if j.Sistema != "ps2" && j.Sistema != "psx" {
		return d
	}
	if s, c, ok := leerDiscoPs(ruta); ok {
		return Disco{s, c}
	}
	vistos := map[string]Disco{}
	leerJSON(discosVistos, &vistos)
	if v, ok := vistos[j.ID]; ok {
		return v
	}
	return d
}

func revisionDe(ruta string) (byte, bool) {
	d := map[string]int64{".iso": 0, ".gcm": 0, ".wbfs": 0x200, ".rvz": 0x58, ".wia": 0x58}
	p, ok := d[strings.ToLower(filepath.Ext(ruta))]
	if !ok {
		return 0, false
	}
	f, err := os.Open(ruta)
	if err != nil {
		return 0, false
	}
	defer f.Close()
	b := make([]byte, 1)
	_, err = f.ReadAt(b, p+7)
	return b[0], err == nil
}

// leerDiscoPs lee SYSTEM.CNF y el ejecutable que nombra, de una imagen sin comprimir, sea de DVD o de CD
func leerDiscoPs(ruta string) (serie, suma string, ok bool) {
	datos, err := datosDe(ruta, 0)
	if err != nil || len(datos) == 0 {
		return
	}
	if x := strings.ToLower(filepath.Ext(datos[0])); x != ".iso" && x != ".bin" {
		return
	}
	f, err := os.Open(datos[0])
	if err != nil {
		return
	}
	defer f.Close()
	// Cada sector, seguido o con sus bytes de CD alrededor
	paso, salto := int64(2048), int64(0)
	b := make([]byte, 16)
	if _, err := f.ReadAt(b, 0); err != nil {
		return
	}
	if string(b[:12]) == "\x00\xff\xff\xff\xff\xff\xff\xff\xff\xff\xff\x00" {
		paso, salto = 2352, 24
		if b[15] == 1 {
			salto = 16
		}
	}
	lee := func(sector uint32, n int) []byte {
		if n <= 0 || n > 64<<20 {
			return nil
		}
		r := make([]byte, (n+2047)/2048*2048)
		if paso == 2048 {
			if k, err := f.ReadAt(r, int64(sector)*2048); err != nil && !errors.Is(err, io.EOF) || k < n {
				return nil
			}
			return r[:n]
		}
		for i := 0; i < len(r)/2048; i++ {
			if _, err := f.ReadAt(r[i*2048:(i+1)*2048], (int64(sector)+int64(i))*paso+salto); err != nil {
				return nil
			}
		}
		return r[:n]
	}
	busca := func(sector uint32, tam int, nombre string) (uint32, int) {
		dir := lee(sector, tam)
		for p := 0; p+33 < len(dir); {
			l := int(dir[p])
			if l == 0 {
				p = (p/2048 + 1) * 2048
				continue
			}
			n := int(dir[p+32])
			if p+33+n > len(dir) {
				break
			}
			if x, _, _ := strings.Cut(string(dir[p+33:p+33+n]), ";"); strings.EqualFold(x, nombre) {
				return binary.LittleEndian.Uint32(dir[p+2:]), int(binary.LittleEndian.Uint32(dir[p+10:]))
			}
			p += l
		}
		return 0, 0
	}
	pvd := lee(16, 2048)
	if pvd == nil || string(pvd[1:6]) != "CD001" {
		return
	}
	s, n := binary.LittleEndian.Uint32(pvd[158:]), int(binary.LittleEndian.Uint32(pvd[166:]))
	cs, cn := busca(s, n, "SYSTEM.CNF")
	m := bootPs.FindSubmatch(lee(cs, cn))
	if m == nil {
		return
	}
	es, en := s, n
	for _, x := range strings.Split(strings.Trim(strings.ReplaceAll(string(m[1]), `\`, "/"), " /"), "/") {
		if es, en = busca(es, en, strings.TrimSpace(x)); en == 0 {
			return
		}
	}
	if k := seriePs.FindStringSubmatch(strings.ToUpper(path.Base(strings.ReplaceAll(string(m[1]), `\`, "/")))); k != nil {
		serie = k[1] + "-" + k[2] + k[3]
	}
	elf := lee(es, en)
	if elf == nil {
		return
	}
	var x uint32
	for i := 0; i+4 <= len(elf); i += 4 {
		x ^= binary.LittleEndian.Uint32(elf[i:])
	}
	return serie, fmt.Sprintf("%08X", x), true
}

// apuntarDisco: tras jugar, lo que ha dicho PCSX2 de un disco que aquí no se sabe leer
func apuntarDisco(e *Emulador, j *JuegoApp) {
	if e.Clave != "pcsx2" {
		return
	}
	b, err := os.ReadFile(filepath.Join(e.Datos, "logs", "emulog.txt"))
	if err != nil {
		return
	}
	c, s := crcLog.FindAllSubmatch(b, -1), serLog.FindAllSubmatch(b, -1)
	if len(c) == 0 || len(s) == 0 {
		return
	}
	vistos := map[string]Disco{}
	leerJSON(discosVistos, &vistos)
	vistos[j.ID] = Disco{string(s[len(s)-1][1]), string(c[len(c)-1][1])}
	guardarJSON(discosVistos, vistos)
}

/* ---- Trucos ---- */

var parPs2 = regexp.MustCompile(`^[0-9A-Fa-f]{8} [0-9A-Fa-f]{8}$`)

// pnach: los códigos en crudo de PlayStation 2, como los escribe PCSX2. Sin nombre van siempre puestos
func pnach(codigos []string) string {
	t := "// PuchiEmulator: se quita al cerrar el juego\r\n"
	for _, c := range codigos {
		for _, l := range strings.Split(c, "+") {
			l = strings.TrimSpace(l)
			if parPs2.MatchString(l) {
				t += "patch=1,EE," + strings.ToUpper(l[:8]) + ",extended," + strings.ToUpper(l[9:]) + "\r\n"
			} else if strings.HasPrefix(strings.ToLower(l), "patch") {
				t += l + "\r\n"
			}
		}
	}
	return t
}

// enSeccion añade líneas a una sección de un .ini, sin quitar lo que tenga
func enSeccion(t, seccion, lineas string) string {
	if i := strings.Index(t, "["+seccion+"]"); i >= 0 {
		if k := strings.Index(t[i:], "\n"); k >= 0 {
			return t[:i+k+1] + lineas + t[i+k+1:]
		}
		return t + "\r\n" + lineas
	}
	if t != "" && !strings.HasSuffix(t, "\n") {
		t += "\r\n"
	}
	return t + "[" + seccion + "]\r\n" + lineas
}

// iniDolphin: los trucos de Dolphin, que van por su tipo y cada uno puesto en su lista
func iniDolphin(t string, codigos []string) string {
	for i, c := range codigos {
		tipo, resto, si := strings.Cut(c, ":")
		seccion := map[string]string{"ar": "ActionReplay", "gecko": "Gecko"}[tipo]
		if !si || seccion == "" {
			continue
		}
		n := fmt.Sprintf("$Puchi %d\r\n", i+1)
		t = enSeccion(t, seccion, n+strings.ReplaceAll(resto, "+", "\r\n")+"\r\n")
		t = enSeccion(t, seccion+"_Enabled", n)
	}
	return t
}

func cht(codigos []string) string {
	t := fmt.Sprintf("cheats = %d\n", len(codigos))
	for i, c := range codigos {
		t += fmt.Sprintf("cheat%d_desc = \"Puchi %d\"\ncheat%d_code = \"%s\"\ncheat%d_enable = true\n", i, i+1, i, strings.ReplaceAll(c, `"`, ""), i)
	}
	return t
}

// ficheroDeJuego: uno que se escribe para un juego y se devuelve a como estaba al cerrarlo
type ficheroDeJuego struct {
	ruta string
	con  func(antes string) string
}

// ficherosDeTrucos: lo que hay que escribir para que el emulador ponga los trucos
func ficherosDeTrucos(e *Emulador, d Disco, ruta string, codigos []string) ([]ficheroDeJuego, error) {
	if len(codigos) == 0 {
		return nil, nil
	}
	switch e.Clave {
	case "pcsx2":
		if d.Serie == "" || d.Suma == "" {
			return nil, errors.New("Para los trucos hay que saber la versión exacta, y este disco va comprimido. Juega una vez sin ellos y ya estará.")
		}
		return []ficheroDeJuego{{filepath.Join(e.ruta("cheats"), d.Serie+"_"+d.Suma+".pnach"), func(string) string { return pnach(codigos) }}}, nil
	case "dolphin":
		if d.Serie == "" {
			return nil, errors.New("No se sabe qué versión del juego es: los trucos no se pueden poner.")
		}
		return []ficheroDeJuego{{filepath.Join(e.Datos, "GameSettings", d.Serie+".ini"), func(t string) string { return iniDolphin(t, codigos) }}}, nil
	case "retroarch":
		return []ficheroDeJuego{{filepath.Join(e.Datos, "cheats", "SwanStation", sinExtension(filepath.Base(ruta))+".cht"), func(string) string { return cht(codigos) }}}, nil
	}
	return nil, nil
}

/* ---- Texturas en HD ---- */

// carpetaTexturas: donde busca cada emulador el pack de un juego
func carpetaTexturas(e *Emulador, d Disco) string {
	switch {
	case d.Serie == "":
		return ""
	case e.Clave == "pcsx2":
		return filepath.Join(e.ruta("textures"), d.Serie, "replacements")
	case e.Clave == "dolphin":
		return filepath.Join(e.Datos, "Load", "Textures", d.Serie)
	}
	return ""
}

// Pack que se puede poner: un comprimido de la carpeta Texturas, en la de juegos o en iCloud
type Pack struct {
	Ruta   string `json:"ruta"`
	Nombre string `json:"nombre"`
	Tam    int64  `json:"tam"`
}

func packs(c *Config) []Pack {
	r := []Pack{}
	for _, d := range []string{filepath.Join(carpetaJuegos(c), "Texturas"), filepath.Join(carpetaICloud(c), "PuchiEmulator", "Texturas")} {
		es, _ := os.ReadDir(d)
		for _, f := range es {
			if x := strings.ToLower(filepath.Ext(f.Name())); !f.IsDir() && (x == ".zip" || x == ".7z" || x == ".rar") {
				p := filepath.Join(d, f.Name())
				r = append(r, Pack{p, f.Name(), pesoDe(p)})
			}
		}
	}
	return r
}

// ponerPack lo saca en la carpeta del juego. Antes estaba otro: se cambia solo cuando el nuevo está entero
func ponerPack(pack, destino string) error {
	if destino == "" {
		return errors.New("No se sabe qué versión del juego es: ábrelo una vez y vuelve a probar.")
	}
	if enNube(pack) {
		if err := bajar(pack, func(float64) bool { return true }); err != nil {
			return err
		}
	}
	junto := destino + ".a-medias"
	os.RemoveAll(junto)
	defer os.RemoveAll(junto)
	if err := sacar7z(pack, junto); err != nil {
		return err
	}
	viejo := destino + ".viejo"
	os.RemoveAll(viejo)
	if hay(destino) {
		if err := renombrar(destino, viejo); err != nil {
			return err
		}
	}
	if err := renombrar(junto, destino); err != nil {
		renombrar(viejo, destino)
		return err
	}
	os.RemoveAll(viejo)
	return nil
}
