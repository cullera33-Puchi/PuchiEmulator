// Leer y poner la partida de un juego en cada emulador
package main

import (
	"bytes"
	"cmp"
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Destino es un emulador que lleva consolas del iPhone
type Destino interface {
	// Leer da la partida del juego, o nada si no tiene
	Leer(j *Conocido) ([]Fichero, time.Time, error)
	// Escribir pone la partida; quita del juego lo que ya no esté en ella
	Escribir(j *Conocido, f []Fichero, fecha time.Time) error
	// Problema que impide sincronizar, o «»; Preparar lo arregla
	Problema() string
	Preparar() error
}

// elementoDe: la carpeta o el fichero de la tarjeta al que pertenece una ruta. En 3DS, los datos de cada título: a su lado
// puede estar el juego instalado, que no se toca
func elementoDe(sistema, ruta string) string {
	p := strings.Split(ruta, "/")
	n := 1
	if sistema == "n3ds" {
		n = 6
		if len(p) > 3 && p[3] == "title" {
			n = 7
		}
	}
	return strings.Join(p[:min(n, len(p))], "/")
}

func elementos(sistema string, f []Fichero) []string {
	var r []string
	for _, x := range f {
		if e := elementoDe(sistema, x.Ruta); !slices.Contains(r, e) {
			r = append(r, e)
		}
	}
	return r
}

var noAlfa = regexp.MustCompile(`[^A-Za-z0-9]`)

func codigo(t string) string { return strings.ToUpper(noAlfa.ReplaceAllString(t, "")) }

func dePcsx2(n string) bool { return strings.HasPrefix(n, "_pcsx2_") }

// suyos: lo que hay en la carpeta de partidas que es del juego, por su código o porque ya lo era
func suyos(j *Conocido, raiz string) ([]string, error) {
	r := []string{}
	serie := codigo(j.Serie)
	es, err := listar(raiz)
	if err != nil {
		return nil, err
	}
	for _, e := range es {
		if dePcsx2(e.Name()) {
			continue
		}
		if (len(serie) >= 9 && strings.Contains(codigo(e.Name()), serie)) || slices.ContainsFunc(j.Elementos, func(x string) bool { return strings.EqualFold(x, e.Name()) }) {
			r = append(r, e.Name())
		}
	}
	for _, x := range j.Elementos {
		if strings.Contains(x, "/") && hay(filepath.Join(raiz, filepath.FromSlash(x))) {
			r = append(r, x)
		}
	}
	return r, nil
}

func leerArbol(j *Conocido, raiz string) ([]Fichero, time.Time, error) {
	var r []Fichero
	var fecha time.Time
	es, err := suyos(j, raiz)
	if err != nil {
		return nil, fecha, err
	}
	for _, e := range es {
		p := filepath.Join(raiz, filepath.FromSlash(e))
		if !esCarpeta(p) {
			b, err := os.ReadFile(p)
			if err != nil {
				return nil, fecha, err
			}
			r = append(r, Fichero{e, b})
			if i, err := os.Stat(p); err == nil && i.ModTime().After(fecha) {
				fecha = i.ModTime()
			}
			continue
		}
		f, t, err := arbol(p, e+"/", dePcsx2)
		if err != nil {
			return nil, fecha, err
		}
		r = append(r, f...)
		if t.After(fecha) {
			fecha = t
		}
	}
	return ordenar(r), fecha, nil
}

// escribirArbol pone lo nuevo antes de quitar lo que sobra: si algo falla a medias, no se pierde lo que había
func escribirArbol(j *Conocido, raiz string, f []Fichero, fecha time.Time) error {
	nuevos := map[string]bool{}
	antes, err := suyos(j, raiz)
	if err != nil {
		return err
	}
	for _, x := range f {
		nuevos[strings.ToLower(x.Ruta)] = true
		if err := escribirFechado(filepath.Join(raiz, filepath.FromSlash(x.Ruta)), x.Datos, fecha); err != nil {
			return err
		}
	}
	quedan := elementos(j.Sistema, f)
	for _, e := range antes {
		p := filepath.Join(raiz, filepath.FromSlash(e))
		if !slices.ContainsFunc(quedan, func(x string) bool { return strings.EqualFold(x, e) }) {
			if err := quitar(p); err != nil {
				return err
			}
			continue
		}
		if !esCarpeta(p) {
			continue
		}
		viejos, _, err := arbol(p, e+"/", dePcsx2)
		if err != nil {
			return err
		}
		for _, v := range viejos {
			if !nuevos[strings.ToLower(v.Ruta)] {
				if err := quitar(filepath.Join(raiz, filepath.FromSlash(v.Ruta))); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

/* ---- PSP, 3DS y PS Vita: carpetas ---- */

type destinoArbol struct {
	e    *Emulador
	raiz string
}

func (d *destinoArbol) Problema() string { return "" }
func (d *destinoArbol) Preparar() error  { return nil }
func (d *destinoArbol) Leer(j *Conocido) ([]Fichero, time.Time, error) {
	return leerArbol(j, d.e.ruta(d.raiz))
}
func (d *destinoArbol) Escribir(j *Conocido, f []Fichero, fecha time.Time) error {
	return escribirArbol(j, d.e.ruta(d.raiz), f, fecha)
}

/* ---- PlayStation 2 ---- */

type destinoPcsx2 struct{ e *Emulador }

const tarjetaPropia = "PuchiEmulator.ps2"

func (d *destinoPcsx2) ini() string { return filepath.Join(d.e.Datos, "inis", "PCSX2.ini") }

func (d *destinoPcsx2) tarjeta() string {
	n := leerIni(d.ini())["MemoryCards/Slot1_Filename"]
	if n == "" {
		n = "Mcd001.ps2"
	}
	return filepath.Join(d.e.ruta("memcards"), n)
}

func (d *destinoPcsx2) Problema() string {
	if !hay(d.ini()) {
		return "Abre PCSX2 una vez para que cree su configuración."
	}
	if t := d.tarjeta(); !esCarpeta(t) {
		return "PCSX2 guarda en una tarjeta cerrada, en un solo fichero. Hay que pasarla a una carpeta: se copia todo lo que tiene y la de antes no se toca."
	}
	return ""
}

// Preparar hace una tarjeta en forma de carpeta con todo lo que hay en la de ahora y la pone en la ranura 1
func (d *destinoPcsx2) Preparar() error {
	vieja := d.tarjeta()
	if esCarpeta(vieja) || !hay(d.ini()) {
		return nil
	}
	nombre := tarjetaPropia
	if hay(filepath.Join(d.e.ruta("memcards"), nombre)) {
		// Es de otra vez: desde entonces se ha jugado en la de ahora, que es la que vale
		nombre = strings.TrimSuffix(tarjetaPropia, ".ps2") + " " + time.Now().Format(formaFecha) + ".ps2"
	}
	nueva := filepath.Join(d.e.ruta("memcards"), nombre)
	{
		super := superbloquePs2()
		var todo []entradaPs2
		b, err := leerSiHay(vieja)
		if err != nil {
			return fmt.Errorf("no se puede leer la tarjeta de PCSX2: %w", err)
		}
		// Sin formato (todo 0xFF), está vacía y no hay nada que pasar
		if len(bytes.TrimLeft(b, "\xff")) > 0 {
			t, err := abrirTarjetaPs2(b)
			if err != nil {
				return err
			}
			if todo, err = t.todo(); err != nil {
				return err
			}
			super = t.superbloque
		}
		// Se hace al lado y se pone entera, para no dejar nunca una tarjeta a medias
		tmp := nueva + ".tmp-puchisincro"
		if err := os.RemoveAll(tmp); err != nil {
			return err
		}
		if err := escribir(filepath.Join(tmp, "_pcsx2_superblock"), super); err != nil {
			return err
		}
		for _, e := range todo {
			if err := ponerPs2(tmp, e.Ruta, e.Datos, e.Ficha, e.EsDir, fechaPs2(e.Ficha[0x18:])); err != nil {
				return err
			}
		}
		if err := renombrar(tmp, nueva); err != nil {
			return err
		}
	}
	if err := cambiarIni(d.ini(), "MemoryCards", "Slot1_Enable", "true"); err != nil {
		return err
	}
	return cambiarIni(d.ini(), "MemoryCards", "Slot1_Filename", nombre)
}

func fechaPs2(b []byte) time.Time {
	a := int(binary.LittleEndian.Uint16(b[6:]))
	if a < 1990 || a > 2100 {
		return time.Time{}
	}
	return time.Date(a, time.Month(b[5]), int(b[4]), int(b[3]), int(b[2]), int(b[1]), 0, time.FixedZone("JST", 9*3600))
}

// nombrePcsx2: PCSX2 cambia por «_» lo que Windows no admite y guarda el nombre de verdad aparte
func nombrePcsx2(n string) (limpio, original string) {
	original = strings.NewReplacer("%3A", ":", "%5C", `\`).Replace(n)
	limpio = strings.Map(func(c rune) rune {
		if strings.ContainsRune(`\%:|"<>`, c) {
			return '_'
		}
		return c
	}, original)
	for i := len(limpio); i > 0 && (limpio[i-1] == ' ' || limpio[i-1] == '.'); i-- {
		limpio = limpio[:i-1] + "_" + limpio[i:]
	}
	return
}

// ponerPs2 deja una carpeta o un fichero en la tarjeta de PCSX2, con su ficha si su nombre no cabe en Windows
func ponerPs2(raiz, ruta string, datos, ficha []byte, esDir bool, fecha time.Time) error {
	partes := strings.Split(ruta, "/")
	dir := raiz
	for i, p := range partes {
		limpio, original := nombrePcsx2(p)
		ultimo := i == len(partes)-1
		if ultimo && !esDir {
			if limpio != original {
				if ficha == nil {
					ficha = fichaPs2(original, len(datos), false)
				}
				if err := escribir(filepath.Join(dir, "_pcsx2_meta", limpio), ficha); err != nil {
					return err
				}
			}
			return escribirFechado(filepath.Join(dir, limpio), datos, fecha)
		}
		dir = filepath.Join(dir, limpio)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
		if limpio != original && !hay(filepath.Join(dir, "_pcsx2_meta_directory")) {
			f := ficha
			if f == nil || !ultimo {
				f = fichaPs2(original, 0, true)
			}
			if err := escribir(filepath.Join(dir, "_pcsx2_meta_directory"), f); err != nil {
				return err
			}
		}
	}
	return nil
}

func fichaPs2(nombre string, tam int, esDir bool) []byte {
	b := make([]byte, 512)
	modo := uint16(0x8497)
	if esDir {
		modo = 0x8427
	}
	binary.LittleEndian.PutUint16(b, modo)
	binary.LittleEndian.PutUint32(b[4:], uint32(tam))
	copy(b[0x40:0x60], nombre)
	return b
}

// nombresPs2 devuelve a cada fichero su nombre de verdad
func nombresPs2(raiz string, f []Fichero) []Fichero {
	cache := map[string]string{}
	nombre := func(ficha, n string) string {
		if v, ok := cache[ficha]; ok {
			return v
		}
		v := n
		if b, err := os.ReadFile(ficha); err == nil && len(b) >= 0x60 {
			v = nombrePs2(textoC(b[0x40:0x60]))
		}
		cache[ficha] = v
		return v
	}
	r := make([]Fichero, len(f))
	for i, x := range f {
		partes := strings.Split(x.Ruta, "/")
		dir := raiz
		salida := make([]string, len(partes))
		for k, p := range partes {
			if k == len(partes)-1 {
				salida[k] = nombre(filepath.Join(dir, "_pcsx2_meta", p), p)
			} else {
				dir = filepath.Join(dir, p)
				salida[k] = nombre(filepath.Join(dir, "_pcsx2_meta_directory"), p)
			}
		}
		r[i] = Fichero{strings.Join(salida, "/"), x.Datos}
	}
	return ordenar(r)
}

// enDisco: el juego con los nombres que tienen sus carpetas en la tarjeta de PCSX2
func enDisco(j *Conocido) *Conocido {
	c := *j
	c.Elementos = nil
	for _, e := range j.Elementos {
		l, _ := nombrePcsx2(e)
		c.Elementos = append(c.Elementos, l)
	}
	return &c
}

func (d *destinoPcsx2) Leer(j *Conocido) ([]Fichero, time.Time, error) {
	t := d.tarjeta()
	f, fecha, err := leerArbol(enDisco(j), t)
	return nombresPs2(t, f), fecha, err
}

func (d *destinoPcsx2) Escribir(j *Conocido, f []Fichero, fecha time.Time) error {
	t := d.tarjeta()
	if !esCarpeta(t) {
		return errors.New(d.Problema())
	}
	if !hay(filepath.Join(t, "_pcsx2_superblock")) {
		if err := escribir(filepath.Join(t, "_pcsx2_superblock"), superbloquePs2()); err != nil {
			return err
		}
	}
	limpios := make([]Fichero, len(f))
	for i, x := range f {
		if err := ponerPs2(t, x.Ruta, x.Datos, nil, false, fecha); err != nil {
			return err
		}
		partes := strings.Split(x.Ruta, "/")
		for k := range partes {
			partes[k], _ = nombrePcsx2(partes[k])
		}
		limpios[i] = Fichero{strings.Join(partes, "/"), x.Datos}
	}
	return escribirArbol(enDisco(j), t, limpios, fecha)
}

/* ---- GameCube ---- */

type destinoDolphin struct{ e *Emulador }

func regionGc(serie string) string {
	if len(serie) >= 4 {
		switch serie[3] {
		case 'E', 'N', 'B':
			return "USA"
		case 'J', 'W', 'K', 'Q', 'T':
			return "JAP"
		}
	}
	return "EUR"
}

func (d *destinoDolphin) ini() map[string]string {
	return leerIni(filepath.Join(d.e.Datos, "Config", "Dolphin.ini"))
}

func (d *destinoDolphin) carpeta(region string) string {
	if p := strings.TrimRight(strings.ReplaceAll(d.ini()["Core/GCIFolderAPath"], `\`, "/"), "/"); p != "" {
		for _, r := range []string{"/USA", "/JAP", "/JPN", "/EUR", "/DEV"} {
			p = strings.TrimSuffix(p, r)
		}
		// En una carpeta elegida por el usuario, Dolphin usa otro nombre para Japón
		if region == "JAP" {
			region = "JPN"
		}
		return filepath.Join(filepath.FromSlash(p), region)
	}
	return filepath.Join(d.e.ruta("GC"), region, "Card A")
}

func (d *destinoDolphin) enCarpeta() bool {
	s := d.ini()["Core/SlotA"]
	return s == "" || s == "8"
}

func (d *destinoDolphin) Problema() string {
	if !d.enCarpeta() {
		return "Dolphin guarda en una tarjeta cerrada, en un solo fichero. Hay que cambiarlo a «Carpeta GCI»: se copia todo lo que tiene y la de antes no se toca."
	}
	return ""
}

func (d *destinoDolphin) crudas(region string) []string {
	r := []string{filepath.Join(d.e.ruta("GC"), "MemoryCardA."+region+".raw")}
	if p := d.ini()["Core/MemcardAPath"]; p != "" {
		r = append(r, filepath.FromSlash(strings.ReplaceAll(p, `\`, "/")))
	}
	return r
}

// pasarCrudas copia a la carpeta lo que haya en la tarjeta de un solo fichero. Si una partida está en los dos sitios, se
// queda la más nueva
func (d *destinoDolphin) pasarCrudas(region string) error {
	for _, c := range d.crudas(region) {
		b, err := leerSiHay(c)
		if err != nil {
			return fmt.Errorf("no se puede leer la tarjeta de Dolphin: %w", err)
		}
		if len(bytes.TrimLeft(b, "\xff\x00")) == 0 {
			continue
		}
		gs, err := partidasDeTarjetaGc(b)
		if err != nil {
			return err
		}
		for _, g := range gs {
			if regionGc(codigoGci(g)) != region {
				continue
			}
			p := filepath.Join(d.carpeta(region), nombreGci(g))
			q, err := leerSiHay(p)
			if err != nil {
				return err
			}
			if esGci(q) && !fechaGci(g).After(fechaGci(q)) {
				continue
			}
			if err := escribirFechado(p, g, fechaGci(g)); err != nil {
				return err
			}
		}
	}
	return nil
}

func fechaGci(g []byte) time.Time {
	return time.Date(2000, 1, 1, 0, 0, 0, 0, time.Local).Add(time.Duration(binary.BigEndian.Uint32(g[0x28:])) * time.Second)
}

func (d *destinoDolphin) Preparar() error {
	if d.enCarpeta() {
		return nil
	}
	for _, r := range []string{"EUR", "USA", "JAP"} {
		if err := d.pasarCrudas(r); err != nil {
			return err
		}
	}
	return cambiarIni(filepath.Join(d.e.Datos, "Config", "Dolphin.ini"), "Core", "SlotA", "8")
}

// suyas: las partidas del juego que hay en la carpeta, una de cada. Si hay dos ficheros de la misma (una copia hecha a mano, una
// bajada), vale la última; la otra ni se lleva ni se toca (v0.181.0)
func (d *destinoDolphin) suyas(j *Conocido) (map[string][]byte, error) {
	r := map[string][]byte{}
	if len(j.Serie) < 4 {
		return r, nil
	}
	dir := d.carpeta(regionGc(j.Serie))
	es, err := listar(dir)
	if err != nil {
		return nil, err
	}
	for _, e := range es {
		if e.IsDir() || !strings.EqualFold(filepath.Ext(e.Name()), ".gci") {
			continue
		}
		p := filepath.Join(dir, e.Name())
		b, err := os.ReadFile(p)
		if err != nil {
			return nil, err
		}
		if !esGci(b) || codigoGci(b) != j.Serie[:4] {
			continue
		}
		sigue := true
		for q, otra := range r {
			if nombreGci(otra) != nombreGci(b) {
				continue
			}
			if fechaGci(b).After(fechaGci(otra)) {
				delete(r, q)
			} else {
				sigue = false
			}
		}
		if sigue {
			r[p] = b
		}
	}
	return r, nil
}

// enCrudas: las que Dolphin aún tiene en la tarjeta de un solo fichero. Mientras no exista la carpeta, son las que valen
func (d *destinoDolphin) enCrudas(j *Conocido) (map[string][]byte, error) {
	r := map[string][]byte{}
	if len(j.Serie) < 4 || esCarpeta(d.carpeta(regionGc(j.Serie))) {
		return r, nil
	}
	for _, c := range d.crudas(regionGc(j.Serie)) {
		b, err := leerSiHay(c)
		if err != nil {
			return nil, fmt.Errorf("no se puede leer la tarjeta de Dolphin: %w", err)
		}
		if len(bytes.TrimLeft(b, "\xff\x00")) == 0 {
			continue
		}
		gs, err := partidasDeTarjetaGc(b)
		if err != nil {
			return nil, err
		}
		for _, g := range gs {
			if n := nombreGci(g); codigoGci(g) == j.Serie[:4] && (r[n] == nil || fechaGci(g).After(fechaGci(r[n]))) {
				r[n] = g
			}
		}
	}
	return r, nil
}

func (d *destinoDolphin) Leer(j *Conocido) ([]Fichero, time.Time, error) {
	var r []Fichero
	var fecha time.Time
	suyas, err := d.suyas(j)
	if err != nil {
		return nil, fecha, err
	}
	for p, b := range suyas {
		r = append(r, Fichero{nombreGci(b), b})
		if i, err := os.Stat(p); err == nil && i.ModTime().After(fecha) {
			fecha = i.ModTime()
		}
	}
	crudas, err := d.enCrudas(j)
	if err != nil {
		return nil, fecha, err
	}
	for n, b := range crudas {
		r = append(r, Fichero{n, b})
		if f := fechaGci(b); f.After(fecha) {
			fecha = f
		}
	}
	return ordenar(r), fecha, nil
}

func (d *destinoDolphin) Escribir(j *Conocido, f []Fichero, fecha time.Time) error {
	if len(j.Serie) < 4 {
		if len(f) == 0 || !esGci(f[0].Datos) {
			return errors.New("no se sabe de qué juego de GameCube es la partida")
		}
		c := *j
		c.Serie = codigoGci(f[0].Datos)
		j = &c
	}
	region := regionGc(j.Serie)
	dir := d.carpeta(region)
	// Sin la carpeta, Dolphin pasa él mismo la tarjeta antigua la primera vez: al crearla, hay que hacerlo aquí
	if !esCarpeta(dir) {
		if err := d.pasarCrudas(region); err != nil {
			return err
		}
	}
	antes, err := d.suyas(j)
	if err != nil {
		return err
	}
	for _, x := range f {
		if !esGci(x.Datos) {
			return errors.New("una partida de GameCube no se entiende")
		}
		if codigoGci(x.Datos) != j.Serie[:4] {
			return errors.New("la partida es de otro juego")
		}
	}
	usadas := map[string]bool{}
	for _, x := range f {
		destino := filepath.Join(dir, nombreGci(x.Datos))
		for p, b := range antes {
			if nombreGci(b) == nombreGci(x.Datos) && !usadas[p] {
				destino = p
				break
			}
		}
		if err := escribirFechado(destino, x.Datos, fecha); err != nil {
			return err
		}
		usadas[destino] = true
	}
	for p := range antes {
		if !usadas[p] {
			if err := quitar(p); err != nil {
				return err
			}
		}
	}
	return nil
}

/* ---- PlayStation: DuckStation ---- */

type destinoDuck struct{ e *Emulador }

func (d *destinoDuck) Problema() string {
	if t := d.tipo(); t == "None" || t == "Shared" {
		return "DuckStation usa una tarjeta para todos los juegos. En sus ajustes, Tarjetas de memoria, elige una por juego en la ranura 1."
	}
	return ""
}
func (d *destinoDuck) Preparar() error { return errors.New("hay que cambiarlo en DuckStation") }
func (d *destinoDuck) tipo() string {
	return leerIni(filepath.Join(d.e.Datos, "settings.ini"))["MemoryCards/Card1Type"]
}

// llevaSerie: si las partidas de la tarjeta son de ese disco («BESLES-02965…»), o al menos la mayoría. En la de un juego puede
// haber alguna de otro: la de Suikoden II lleva copiada la de Suikoden (v0.181.0)
func llevaSerie(b []byte, serie string) bool {
	if len(b) != 0x20000 || len(serie) < 9 {
		return false
	}
	suyas, otras := 0, 0
	for i := 1; i < 16; i++ {
		// 0x51, el primer bloque de cada partida: los demás no llevan nombre
		if e := b[i*128 : (i+1)*128]; e[0] != 0x51 {
			continue
		} else if strings.Contains(codigo(textoC(e[10:31])), serie) {
			suyas++
		} else {
			otras++
		}
	}
	return suyas > otras
}

// fichero: la tarjeta del juego, por su nombre o por lo que lleva dentro. Puede haber más de una, la que puso este programa
// y la que ha hecho DuckStation con el título que él le da: vale la última que se ha usado
func (d *destinoDuck) fichero(j *Conocido) (string, []byte, error) {
	dir := d.e.ruta("memcards")
	es, err := listar(dir)
	if err != nil {
		return "", nil, err
	}
	serie := codigo(j.Serie)
	directos := []string{j.Nombre, j.Base}
	if len(serie) >= 9 {
		directos = append(directos, serie[:4]+"-"+serie[4:])
	}
	mejor, datos, cuando := "", []byte(nil), time.Time{}
	for _, e := range es {
		n := strings.ToLower(e.Name())
		if e.IsDir() || !strings.HasSuffix(n, "_1.mcd") || strings.HasPrefix(n, "shared_card") {
			continue
		}
		p := filepath.Join(dir, e.Name())
		b, err := os.ReadFile(p)
		if err != nil {
			return "", nil, err
		}
		if !slices.ContainsFunc(directos, func(x string) bool { return mismoNombre(e.Name(), nombreLimpio(x)+"_1.mcd") }) && !llevaSerie(b, serie) {
			continue
		}
		i, err := e.Info()
		if err != nil {
			return "", nil, err
		}
		if mejor == "" || i.ModTime().After(cuando) {
			mejor, datos, cuando = p, b, i.ModTime()
		}
	}
	return mejor, datos, nil
}

func (d *destinoDuck) Leer(j *Conocido) ([]Fichero, time.Time, error) {
	p, b, err := d.fichero(j)
	if err != nil {
		return nil, time.Time{}, err
	}
	if t := d.tipo(); p == "" && (t == "" || t == "PerGameTitle") {
		// El título lo pone DuckStation de su lista: puesta con otro nombre, no la vería
		return nil, time.Time{}, errors.New("abre el juego en DuckStation y guarda una vez, para que cree su tarjeta")
	}
	return unSolo(p, b)
}

func unSolo(p string, b []byte) ([]Fichero, time.Time, error) {
	if len(b) == 0 {
		return nil, time.Time{}, nil
	}
	i, err := os.Stat(p)
	if err != nil {
		return nil, time.Time{}, err
	}
	return []Fichero{{ficheroPartida, b}}, i.ModTime(), nil
}

func deRuta(f []Fichero, ruta string) []byte {
	for _, x := range f {
		if x.Ruta == ruta {
			return x.Datos
		}
	}
	return nil
}

func (d *destinoDuck) Escribir(j *Conocido, f []Fichero, fecha time.Time) error {
	p, _, err := d.fichero(j)
	if err != nil {
		return err
	}
	if p == "" {
		n := j.Nombre
		serie := codigo(j.Serie)
		switch t := d.tipo(); {
		case t == "PerGame" && len(serie) >= 9:
			n = serie[:4] + "-" + serie[4:]
		case t == "PerGameFileTitle":
			n = j.Base
		}
		p = filepath.Join(d.e.ruta("memcards"), nombreLimpio(n)+"_1.mcd")
	}
	return ponerSuelto(p, deRuta(f, ficheroPartida), fecha, func() string {
		q, _, _ := d.fichero(j)
		return q
	})
}

// ponerSuelto escribe una partida de un solo fichero, o la quita si no hay. Si al buscarla sale otra más nueva, la fecha de la
// que se acaba de poner pasa a ser la de ahora
func ponerSuelto(p string, b []byte, fecha time.Time, buscar func() string) error {
	if len(b) == 0 {
		return quitar(p)
	}
	if err := escribirFechado(p, b, fecha); err != nil {
		return err
	}
	if buscar() != p {
		ahora := time.Now()
		return os.Chtimes(p, ahora, ahora)
	}
	return nil
}

/* ---- Nintendo DS: melonDS ---- */

type destinoMelon struct{ e *Emulador }

func (d *destinoMelon) Problema() string { return "" }
func (d *destinoMelon) Preparar() error  { return nil }

func (d *destinoMelon) ruta(j *Conocido) string {
	for _, c := range []string{"melonDS.toml", "melonDS.ini"} {
		for k, v := range leerIni(filepath.Join(d.e.Datos, c)) {
			if strings.HasSuffix(k, "/SaveFilePath") && v != "" {
				return filepath.Join(resolver(d.e.Datos, strings.ReplaceAll(v, `\\`, `\`)), j.Base+".sav")
			}
		}
	}
	if r := buscarRom(j.Base, ".nds", ".zip", ".7z"); r != "" {
		return sinExtension(r) + ".sav"
	}
	return ""
}

func (d *destinoMelon) Leer(j *Conocido) ([]Fichero, time.Time, error) {
	p := d.ruta(j)
	b, err := leerSiHay(p)
	if err != nil {
		return nil, time.Time{}, err
	}
	return unSolo(p, b)
}

func (d *destinoMelon) Escribir(j *Conocido, f []Fichero, fecha time.Time) error {
	p := d.ruta(j)
	if p == "" {
		return errSinJuego
	}
	return ponerSuelto(p, deRuta(f, ficheroPartida), fecha, func() string { return p })
}

var errSinJuego = errors.New("el juego no está en este ordenador")

/* ---- RetroArch ---- */

type destinoRetro struct{ e *Emulador }

func (d *destinoRetro) Problema() string { return "" }
func (d *destinoRetro) Preparar() error  { return nil }

// nucleosRetro: la carpeta que usa RetroArch por núcleo, primero el mismo que lleva la app
var nucleosRetro = map[string][]string{
	"gb": {"mGBA", "Gambatte", "SameBoy", "VBA-M"}, "gbc": {"mGBA", "Gambatte", "SameBoy", "VBA-M"}, "gba": {"mGBA", "VBA-M", "gpSP"},
	"nes": {"FCEUmm", "Nestopia", "Mesen"}, "snes": {"Snes9x", "bsnes", "bsnes-hd beta", "Mesen-S"},
	"md": {"Genesis Plus GX", "Genesis Plus GX Wide", "PicoDrive"}, "sms": {"Genesis Plus GX", "PicoDrive"}, "gg": {"Genesis Plus GX", "Gearsystem"}, "mcd": {"Genesis Plus GX"},
	"n64": {"Mupen64Plus-Next"}, "psx": {"PCSX-ReARMed", "Beetle PSX", "Beetle PSX HW", "SwanStation"}, "nds": {"melonDS", "melonDS DS"},
	"saturn": {"Beetle Saturn"}, "dc": {"Flycast"}, "neogeo": {"FinalBurn Neo"},
}

// partesRetro: cada fichero de la partida, con la terminación que le da RetroArch
func partesRetro(j *Conocido) map[string][]string {
	switch j.Sistema {
	case "saturn":
		return map[string][]string{ficheroPartida: {".bkr"}}
	case "mcd":
		return map[string][]string{"interna.brm": {".brm"}, "cartucho.brm": {"_512Kbit_cart.brm"}}
	case "dc":
		return map[string][]string{ficheroPartida: {".A1.bin"}}
	case "neogeo":
		return map[string][]string{"placa.bin": {".fs"}, "tarjeta.bin": {".memcard"}}
	case "nds":
		return map[string][]string{ficheroPartida: {".sav", ".srm"}}
	case "gb", "gbc":
		return map[string][]string{ficheroPartida: {".srm"}, ficheroReloj: {".rtc"}}
	}
	return map[string][]string{ficheroPartida: {".srm"}}
}

// extensionesRetro: las de los juegos de cada consola. El mismo nombre puede ser de dos consolas distintas
var extensionesRetro = map[string]string{
	"gb": ".gb.gbc", "gbc": ".gbc.gb", "gba": ".gba", "nes": ".nes.fds.unf", "snes": ".sfc.smc", "md": ".md.gen.bin.smd", "sms": ".sms", "gg": ".gg",
	"mcd": ".cue.chd.iso.m3u", "n64": ".z64.n64.v64", "psx": ".cue.chd.pbp.m3u.iso.bin", "nds": ".nds", "saturn": ".cue.chd.m3u.iso", "dc": ".gdi.chd.cdi.cue.m3u", "neogeo": "",
}

func (d *destinoRetro) roms(j *Conocido) []string {
	l := slices.Clone(romsDe(j.Base))
	if j.Abierto != "" {
		l = append(slices.Clone(romsDe(j.Abierto)), l...)
	}
	return slices.DeleteFunc(l, func(r string) bool {
		x := strings.ToLower(filepath.Ext(r))
		return x != ".zip" && x != ".7z" && !slices.Contains(strings.Split(extensionesRetro[j.Sistema], "."), strings.TrimPrefix(x, "."))
	})
}

// opcionesRetro: lo que tiene que valer en las opciones de un núcleo para que cada juego guarde en su fichero
var opcionesRetro = map[string]struct {
	claves map[string][]string
	aviso  string
}{
	"mcd":    {map[string][]string{"genesis_plus_gx_system_bram": {"per game"}, "genesis_plus_gx_cart_bram": {"per game"}}, "en RetroArch, opciones del núcleo Genesis Plus GX, pon «CD System BRAM» y «CD Backup Cart BRAM» en «Per-Game»"},
	"dc":     {map[string][]string{"reicast_per_content_vmus": {"VMU A1", "All VMUs"}, "flycast_per_content_vmus": {"VMU A1", "All VMUs"}}, "en RetroArch, opciones del núcleo Flycast, pon «Per-Game VMUs» en «VMU A1»"},
	"neogeo": {map[string][]string{"fbneo-memcard-mode": {"per-game"}}, "en RetroArch, opciones del núcleo FinalBurn Neo, pon «Memory Card Mode» en «per-game»"},
}

func (d *destinoRetro) porJuego(j *Conocido) error {
	o, ok := opcionesRetro[j.Sistema]
	if !ok {
		return nil
	}
	n := nucleosRetro[j.Sistema][0]
	v := leerIni(filepath.Join(d.e.Datos, "retroarch-core-options.cfg"))
	for k, x := range leerIni(filepath.Join(d.e.Datos, "config", n, n+".opt")) {
		v[k] = x
	}
	bien := 0
	for k, valen := range o.claves {
		if slices.Contains(valen, v["/"+k]) {
			bien++
		}
	}
	// Flycast ha cambiado el nombre de las suyas: vale cualquiera de los dos
	if bien == len(o.claves) || (j.Sistema == "dc" && bien > 0) {
		return nil
	}
	return errors.New(o.aviso)
}

// existente: los ficheros de RetroArch con el nombre del juego, en la carpeta de partidas o junto al juego
func (d *destinoRetro) existente(j *Conocido, terminaciones []string) string {
	// Si se sabe cuál va a leer RetroArch, esa: otra más nueva de otro núcleo no es la que se juega
	if p := d.enSuSitio(j, terminaciones); p != "" {
		return p
	}
	raiz := d.e.ruta("saves")
	carpetas := []string{}
	// RetroArch puede ordenarlas por carpeta del juego, por núcleo o por las dos cosas
	raices := []string{raiz}
	for _, r := range d.roms(j) {
		carpetas = append(carpetas, filepath.Dir(r))
		raices = append(raices, filepath.Join(raiz, filepath.Base(filepath.Dir(r))))
	}
	for _, c := range raices {
		carpetas = append(carpetas, c, filepath.Join(c, "fbneo"))
		for _, n := range nucleosRetro[j.Sistema] {
			carpetas = append(carpetas, filepath.Join(c, n), filepath.Join(c, n, "fbneo"))
		}
	}
	mejor, cuando := "", time.Time{}
	for _, c := range carpetas {
		for _, t := range terminaciones {
			p := filepath.Join(c, cmp.Or(j.Abierto, j.Base)+t)
			if i, err := os.Stat(p); err == nil && !i.IsDir() && (mejor == "" || i.ModTime().After(cuando)) {
				mejor, cuando = p, i.ModTime()
			}
		}
	}
	return mejor
}

func (d *destinoRetro) nueva(j *Conocido, terminacion string) (string, error) {
	cfg := leerIni(filepath.Join(d.e.Datos, "retroarch.cfg"))
	si := func(k string) bool { return cfg["/"+k] == "true" }
	raiz := d.e.ruta("saves")
	roms := d.roms(j)
	if si("savefiles_in_content_dir") {
		if len(roms) == 0 {
			return "", errSinJuego
		}
		return filepath.Join(filepath.Dir(roms[0]), cmp.Or(j.Abierto, j.Base)+terminacion), nil
	}
	if si("sort_savefiles_by_content_enable") {
		if len(roms) == 0 {
			return "", errSinJuego
		}
		raiz = filepath.Join(raiz, filepath.Base(filepath.Dir(roms[0])))
	}
	if si("sort_savefiles_enable") {
		raiz = filepath.Join(raiz, carpetaNucleo(d.e, j.Sistema))
	}
	if j.Sistema == "neogeo" {
		raiz = filepath.Join(raiz, "fbneo")
	}
	return filepath.Join(raiz, cmp.Or(j.Abierto, j.Base)+terminacion), nil
}

// carpetasNucleo: cómo llama RetroArch a la carpeta de cada núcleo que abre la app
var carpetasNucleo = map[string]string{"swanstation": "SwanStation", "mednafen_psx_hw": "Beetle PSX HW", "mednafen_psx": "Beetle PSX", "pcsx_rearmed": "PCSX-ReARMed", "mupen64plus_next": "Mupen64Plus-Next"}

func carpetaNucleo(e *Emulador, sistema string) string {
	if n := strings.TrimSuffix(filepath.Base(nucleoDe(e, sistema)), "_libretro.dll"); carpetasNucleo[n] != "" {
		return carpetasNucleo[n]
	}
	return nucleosRetro[sistema][0]
}

// enSuSitio: el fichero que va a leer RetroArch al abrir el juego, si está
func (d *destinoRetro) enSuSitio(j *Conocido, terminaciones []string) string {
	if nucleoDe(d.e, j.Sistema) == "" {
		return ""
	}
	for _, t := range terminaciones {
		if p, err := d.nueva(j, t); err == nil && hay(p) {
			return p
		}
	}
	return ""
}

// apuntarAbierto: con qué nombre abre RetroArch un juego, que es el que le da a su partida. Un juego de varios discos se abre con la
// lista, y los repetidos llevan algo más en su copia de iCloud. La partida que hubiera con otro nombre, o en la carpeta de otro núcleo,
// pasa a donde la va a leer
func (p *Programa) apuntarAbierto(e *Emulador, j *JuegoApp, ruta string) error {
	d, ok := e.destino.(*destinoRetro)
	if !ok || ruta == "" {
		return nil
	}
	c, n := j.Sistema+":"+j.ID, sinExtension(filepath.Base(ruta))
	// Las instalaciones de antes guardaban todas las consolas juntas: dos juegos que se llaman igual tenían el mismo fichero
	if r := filepath.Join(d.e.Datos, "retroarch.cfg"); p.suya("retroarch") != "" && leerIni(r)["/sort_savefiles_enable"] == "false" {
		b, err := os.ReadFile(r)
		if err == nil {
			err = escribir(r, reOrden.ReplaceAll(b, []byte(`sort_savefiles_enable = "true"`)))
		}
		if err != nil {
			return fmt.Errorf("No se puede cambiar la configuración de RetroArch: %v", err)
		}
	}
	sabido := p.e.Abiertos[c]
	k := p.e.Juegos[c]
	if k == nil {
		// El iPhone aún no ha dicho nada de él
		k = &Conocido{Juego: Juego{ID: j.ID, Nombre: j.Nombre, Sistema: j.Sistema, Base: cmp.Or(sabido, n)}}
	}
	antes := *k
	antes.Abierto = sabido
	k.Abierto = n
	for _, t := range partesRetro(k) {
		v := d.existente(&antes, t)
		aqui := d.enSuSitio(k, t)
		a, err := d.nueva(k, t[0])
		if v == "" || v == aqui || v == a || err != nil {
			continue
		}
		b, err := os.ReadFile(v)
		if err != nil {
			return err
		}
		i, err := os.Stat(v)
		if err != nil {
			return err
		}
		if t[0] == ".srm" && p.esDeOtro(c, huella(j.Sistema, []Fichero{{ficheroPartida, b}})) {
			continue
		}
		if aqui != "" {
			if sabido == "" || sabido == n {
				continue
			}
			// Con el nombre de ahora ya se jugó hace tiempo: la buena es la del que se usaba hasta hoy, y la otra se guarda
			viejos, fecha, err := d.Leer(k)
			if err != nil {
				return err
			}
			// Y cuál es la que se pone, para que «Deshacer» sepa si se ha jugado después
			nuevos, _, err := d.Leer(&antes)
			if err != nil {
				return err
			}
			if err := guardarPrevias([]guardada{{Clave: c, Nombre: j.Nombre, Sistema: j.Sistema, Emulador: e.Clave, Fecha: fecha.UnixMilli(), ficheros: viejos, puesta: huella(j.Sistema, nuevos)}}, time.Now()); err != nil {
				return err
			}
			a = aqui
		}
		if err := escribirFechado(a, b, i.ModTime()); err != nil {
			return err
		}
	}
	if sabido == n {
		return nil
	}
	if sabido == "" && len(k.Previas) > 0 {
		// La primera vez que se sabe qué fichero lee: si no es una partida conocida, pudo empezarse de cero sin la del iPhone. Que se pregunte
		f := Fila{}
		if err := p.leerAqui(k, &f); err != nil || (f.huella != "" && !slices.Contains(k.Previas, f.huella)) {
			k.Previas = nil
		}
	}
	if p.e.Abiertos == nil {
		p.e.Abiertos = map[string]string{}
	}
	p.e.Abiertos[c] = n
	return p.guardar()
}

var reOrden = regexp.MustCompile(`(?m)^sort_savefiles_enable = "false"`)

// esDeOtro: una partida que ya se sabe que es de otro juego, y no de este
func (p *Programa) esDeOtro(c, h string) bool {
	if k := p.e.Juegos[c]; k != nil && slices.Contains(k.Previas, h) {
		return false
	}
	for x, k := range p.e.Juegos {
		if x != c && slices.Contains(k.Previas, h) {
			return true
		}
	}
	return false
}

func (d *destinoRetro) Leer(j *Conocido) ([]Fichero, time.Time, error) {
	var r []Fichero
	var fecha time.Time
	if err := d.porJuego(j); err != nil {
		return nil, fecha, err
	}
	for ruta, t := range partesRetro(j) {
		p := d.existente(j, t)
		if p == "" {
			continue
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return nil, fecha, err
		}
		if b, err = sinRzip(b); err != nil {
			return nil, fecha, err
		}
		if ruta == "tarjeta.bin" {
			b = sinCabeceraFb(b)
		}
		if len(b) == 0 {
			continue
		}
		r = append(r, Fichero{ruta, b})
		if i, err := os.Stat(p); err == nil && ruta != ficheroReloj && i.ModTime().After(fecha) {
			fecha = i.ModTime()
		}
	}
	if len(r) == 1 && r[0].Ruta == ficheroReloj {
		return nil, fecha, nil
	}
	return ordenar(r), fecha, nil
}

func (d *destinoRetro) Escribir(j *Conocido, f []Fichero, fecha time.Time) error {
	for ruta, t := range partesRetro(j) {
		b := deRuta(f, ruta)
		p := d.existente(j, t)
		if nucleoDe(d.e, j.Sistema) != "" && len(b) > 0 {
			// Donde la va a leer, aunque haya otra de otro núcleo
			if q, err := d.nueva(j, t[0]); err == nil && p != q {
				p = ""
			}
		}
		if len(b) == 0 {
			// Sin partida, se quita entera; si solo falta una parte, como el reloj, la que hay se queda
			if len(f) == 0 && p != "" {
				if err := quitar(p); err != nil {
					return err
				}
			}
			continue
		}
		if p == "" {
			var err error
			if p, err = d.nueva(j, t[0]); err != nil {
				return err
			}
		}
		if ruta == "tarjeta.bin" {
			b = conCabeceraFb(b)
		}
		if err := ponerSuelto(p, b, fecha, func() string { return d.existente(j, t) }); err != nil {
			return err
		}
	}
	return nil
}

// La tarjeta de memoria de Neo Geo, con la cabecera de FinalBurn Neo
func conCabeceraFb(b []byte) []byte {
	c := make([]byte, 32, 32+len(b))
	copy(c, "FB1 FC1 ")
	le := binary.LittleEndian
	le.PutUint32(c[8:], uint32(len(b)+32))
	le.PutUint32(c[12:], 0x029713)
	le.PutUint32(c[16:], 0x029713)
	return append(c, b...)
}

func sinCabeceraFb(b []byte) []byte {
	if bytes.HasPrefix(b, []byte("FB1 FC1 ")) && len(b) > 32 {
		return b[32:]
	}
	return nil
}
