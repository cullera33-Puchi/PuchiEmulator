// La copia de seguridad de las partidas de todos los emuladores, y lo que había antes de cada cambio
package main

import (
	"archive/zip"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	nombreCopia = "Copia de Windows "
	maxCopias   = 7
	// junto: las partidas que algunos emuladores dejan al lado del juego
	junto = "junto-al-juego"
)

type copiable struct {
	ruta, dentro string
	tam          int64
	fecha        time.Time
}

// loCopiable: todos los ficheros de partida del ordenador, con su sitio dentro de la copia
func (p *Programa) loCopiable() []copiable {
	var r []copiable
	vistos := map[string]bool{}
	poner := func(ruta, dentro string) {
		if i, err := os.Stat(ruta); err == nil && !vistos[strings.ToLower(ruta)] {
			vistos[strings.ToLower(ruta)] = true
			r = append(r, copiable{ruta, dentro, i.Size(), i.ModTime()})
		}
	}
	for _, e := range p.es {
		patrones := e.Copia
		if p.c.ConRapidos {
			patrones = append(append([]string{}, patrones...), e.Estados...)
		}
		for _, pat := range patrones {
			// La primera carpeta puede estar en otro sitio
			primero, resto, _ := strings.Cut(pat, "/")
			base, delante, busca := e.Datos, "", pat
			if m := e.Carpetas[primero]; m != "" {
				base, delante, busca = m, primero+"/", resto
			}
			for _, f := range ficherosDe(base, busca) {
				rel, _ := filepath.Rel(base, f)
				poner(f, e.Clave+"/"+delante+filepath.ToSlash(rel))
			}
		}
	}
	romsDe("")
	romsVistas.Lock()
	for _, l := range romsVistas.lista {
		for _, f := range l {
			switch strings.ToLower(filepath.Ext(f)) {
			case ".sav", ".srm", ".rtc", ".dsv":
				if filepath.IsAbs(f) {
					poner(f, junto+"/"+strings.TrimLeft(filepath.ToSlash(strings.Replace(f, ":", "", 1)), "/"))
				}
			}
		}
	}
	romsVistas.Unlock()
	sort.Slice(r, func(i, j int) bool { return r[i].dentro < r[j].dentro })
	return r
}

// CopiaHecha es lo que se cuenta al usuario
type CopiaHecha struct {
	Ficheros    int      `json:"ficheros"`
	Emuladores  []string `json:"emuladores"`
	Nueva       bool     `json:"nueva"`
	Bytes       int64    `json:"bytes"`
	SinCopiar   int      `json:"sinCopiar"`
	EnOrdenador bool     `json:"enOrdenador"`
}

// copiarTodo guarda en iCloud las partidas de todos los emuladores. Si nada ha cambiado desde la última copia, no hace otra
func (p *Programa) copiarTodo() (*CopiaHecha, error) {
	lista := p.loCopiable()
	h := sha1.New()
	r := &CopiaHecha{Ficheros: len(lista), Emuladores: []string{}, EnOrdenador: carpetaICloud(p.c) == ""}
	for _, x := range lista {
		fmt.Fprintf(h, "%s|%d|%d\n", x.dentro, x.tam, x.fecha.UnixNano())
		n := p.nombreDe(strings.SplitN(x.dentro, "/", 2)[0])
		if len(r.Emuladores) == 0 || r.Emuladores[len(r.Emuladores)-1] != n {
			r.Emuladores = append(r.Emuladores, n)
		}
	}
	firma := hex.EncodeToString(h.Sum(nil))
	d := carpetaCopias(p.c)
	ahora := time.Now()
	p.e.FechaRevision = ahora.UnixMilli()
	if len(lista) == 0 || (firma == p.e.FirmaCopia && len(p.copias()) > 0) {
		return r, p.guardar()
	}
	destino := filepath.Join(d, nombreCopia+ahora.Format(formaFecha)+".zip")
	if err := os.MkdirAll(d, 0o755); err != nil {
		return nil, err
	}
	tmp := destino + ".tmp-puchisincro"
	f, err := os.Create(tmp)
	if err != nil {
		return nil, fmt.Errorf("No se pudo hacer la copia de seguridad: %v", err)
	}
	z := zip.NewWriter(f)
	fallo := func(err error) (*CopiaHecha, error) {
		f.Close()
		os.Remove(tmp)
		return nil, fmt.Errorf("No se pudo hacer la copia de seguridad: %v", err)
	}
	for _, x := range lista {
		o, err := os.Open(x.ruta)
		if err != nil {
			anotar("Sin copiar %s: %v", x.ruta, err)
			r.SinCopiar++
			continue
		}
		w, err := z.CreateHeader(&zip.FileHeader{Name: x.dentro, Method: zip.Deflate, Modified: x.fecha})
		if err == nil {
			_, err = io.Copy(w, o)
		}
		o.Close()
		if err != nil {
			return fallo(err)
		}
	}
	if err := z.Close(); err != nil {
		return fallo(err)
	}
	if err := f.Sync(); err != nil {
		return fallo(err)
	}
	if i, err := f.Stat(); err == nil {
		r.Bytes = i.Size()
	}
	if err := f.Close(); err != nil {
		return fallo(err)
	}
	if err := renombrar(tmp, destino); err != nil {
		os.Remove(tmp)
		return nil, err
	}
	r.Nueva = true
	limpiarViejos(d, nombreCopia, maxCopias)
	// Con algo sin copiar, la próxima vez se vuelve a intentar
	if r.SinCopiar == 0 {
		p.e.FirmaCopia = firma
	}
	p.e.FechaCopia = ahora.UnixMilli()
	anotar("Copia de seguridad: %d ficheros de %s, %d KB, %d sin copiar", r.Ficheros, strings.Join(r.Emuladores, ", "), r.Bytes/1024, r.SinCopiar)
	return r, p.guardar()
}

func (p *Programa) nombreDe(clave string) string {
	if clave == junto {
		return "Partidas junto a los juegos"
	}
	for _, d := range definiciones {
		if d.clave == clave {
			return d.nombre
		}
	}
	return clave
}

func (p *Programa) copias() []string {
	es, _ := os.ReadDir(carpetaCopias(p.c))
	r := []string{}
	for _, e := range es {
		if strings.HasPrefix(e.Name(), nombreCopia) && strings.HasSuffix(e.Name(), ".zip") {
			r = append(r, e.Name())
		}
	}
	sort.Sort(sort.Reverse(sort.StringSlice(r)))
	return r
}

// ParteCopia es lo que hay de un emulador en una copia
type ParteCopia struct {
	Clave    string `json:"clave"`
	Nombre   string `json:"nombre"`
	Ficheros int    `json:"ficheros"`
	// Esta: el emulador está en el ordenador y se puede recuperar
	Esta bool `json:"esta"`
}

func (p *Programa) abrirCopia(nombre string) (*zip.ReadCloser, error) {
	if nombre != filepath.Base(nombre) || !strings.HasPrefix(nombre, nombreCopia) {
		return nil, errors.New("Esa copia no existe.")
	}
	z, err := zip.OpenReader(filepath.Join(carpetaCopias(p.c), nombre))
	if err != nil {
		return nil, errors.New("La copia está dañada o iCloud aún la está bajando.")
	}
	return z, nil
}

func (p *Programa) partesDeCopia(nombre string) ([]ParteCopia, error) {
	z, err := p.abrirCopia(nombre)
	if err != nil {
		return nil, err
	}
	defer z.Close()
	r := []ParteCopia{}
	por := map[string]int{}
	for _, f := range z.File {
		c, _, _ := strings.Cut(f.Name, "/")
		if _, ok := por[c]; !ok {
			por[c] = len(r)
			r = append(r, ParteCopia{Clave: c, Nombre: p.nombreDe(c), Esta: c == junto || p.emulador(c) != nil})
		}
		r[por[c]].Ficheros++
	}
	return r, nil
}

func (p *Programa) emulador(clave string) *Emulador {
	for _, e := range p.es {
		if e.Clave == clave {
			return e
		}
	}
	return nil
}

// recuperar pone en un emulador lo que hay en la copia, encima de lo que tenga. Antes hace una copia de lo de ahora
func (p *Programa) recuperar(nombre, clave string, procesos Procesos) (int, error) {
	e := p.emulador(clave)
	if e == nil && clave != junto {
		return 0, errors.New("Ese emulador no está en el ordenador.")
	}
	// Las que van junto al juego son de estos dos
	de := []*Emulador{e}
	if e == nil {
		de = []*Emulador{p.emulador("retroarch"), p.emulador("melonds")}
	}
	cerrados := func() error {
		for _, x := range de {
			if x == nil {
				continue
			}
			if cerrado, err := seguroCerrado(x, procesos); err != nil {
				return err
			} else if !cerrado {
				return fmt.Errorf("Cierra %s antes de recuperar sus partidas.", x.Nombre)
			}
		}
		return nil
	}
	if err := cerrados(); err != nil {
		return 0, err
	}
	z, err := p.abrirCopia(nombre)
	if err != nil {
		return 0, err
	}
	defer z.Close()
	// También los guardados rápidos: la copia que se recupera puede llevarlos
	rapidos := p.c.ConRapidos
	p.c.ConRapidos = true
	c, err := p.copiarTodo()
	p.c.ConRapidos = rapidos
	if err != nil {
		return 0, err
	}
	if c.SinCopiar > 0 {
		return 0, errors.New("No se ha recuperado nada: hay partidas de ahora que no se pueden leer para copiarlas antes. Cierra los emuladores y repite.")
	}
	if err := cerrados(); err != nil {
		return 0, err
	}
	n := 0
	for _, f := range z.File {
		c, resto, _ := strings.Cut(f.Name, "/")
		if c != clave || !rutaDentro(resto) {
			continue
		}
		destino := ""
		if e != nil {
			destino = e.ruta(resto)
		} else if destino = rutaDeJunto(resto); destino == "" {
			continue
		}
		o, err := f.Open()
		if err != nil {
			return n, err
		}
		b, err := io.ReadAll(o)
		o.Close()
		if err != nil {
			return n, errors.New("La copia está dañada: se ha recuperado solo una parte.")
		}
		if err := escribirFechado(destino, b, f.Modified); err != nil {
			return n, err
		}
		n++
	}
	anotar("Recuperado de %s: %d ficheros de %s", nombre, n, clave)
	return n, nil
}

func rutaDentro(r string) bool {
	return r != "" && !strings.Contains(r, `\`) && filepath.IsLocal(filepath.FromSlash(r))
}

/* ---- Lo que había antes de traer ---- */

type guardada struct {
	Clave, Nombre, Sistema, Emulador string
	Fecha                            int64
	// puesta: la huella de la que ocupa su sitio
	puesta   string
	ficheros []Fichero
}

func carpetaPrevias() string { return filepath.Join(carpetaPropia(), "antes") }

func guardarPrevias(gs []guardada, ahora time.Time) error {
	var ps []Partida
	for _, g := range gs {
		_, id, _ := strings.Cut(g.Clave, ":")
		j := Juego{ID: id, Nombre: g.Nombre, Sistema: g.Sistema, Serie: g.Emulador, Base: g.puesta, Fecha: g.Fecha}
		if len(g.ficheros) > 0 {
			j.Huella = huella(g.Sistema, g.ficheros)
		}
		ps = append(ps, Partida{Juego: j, Contenido: g.ficheros})
	}
	b, err := hacerPaquete(ps, ahora)
	if err != nil {
		return err
	}
	f := filepath.Join(carpetaPrevias(), "Antes "+ahora.Format(formaFecha)+".zip")
	// Dos en el mismo segundo: la segunda, con el siguiente
	for hay(f) {
		ahora = ahora.Add(time.Second)
		f = filepath.Join(carpetaPrevias(), "Antes "+ahora.Format(formaFecha)+".zip")
	}
	if err := escribir(f, b); err != nil {
		return err
	}
	limpiarViejos(carpetaPrevias(), "Antes ", maxPrevio)
	return nil
}

func ultimaPrevia() string {
	es, _ := os.ReadDir(carpetaPrevias())
	r := ""
	for _, e := range es {
		if strings.HasSuffix(e.Name(), ".zip") && e.Name() > r {
			r = e.Name()
		}
	}
	return r
}

// Deshecho dice qué partidas han vuelto y cuáles no, porque se ha jugado después
type Deshecho struct {
	Partidas int      `json:"partidas"`
	Jugadas  []string `json:"jugadas"`
}

// deshacer devuelve las partidas que había antes de la última vez que se trajo del iPhone. Lo que hay ahora se guarda igual:
// deshacer otra vez vuelve a lo de ahora
func (p *Programa) deshacer(procesos Procesos) (*Deshecho, error) {
	n := ultimaPrevia()
	if n == "" {
		return nil, errors.New("No hay nada que deshacer.")
	}
	ruta := filepath.Join(carpetaPrevias(), n)
	b, err := os.ReadFile(ruta)
	if err != nil {
		return nil, err
	}
	ind, ps, err := leerPaquete(b)
	if err != nil {
		return nil, err
	}
	contenido := map[string]*Partida{}
	for i := range ps {
		contenido[clave(&ps[i].Juego)] = &ps[i]
	}
	r := &Deshecho{Jugadas: []string{}}
	type paso struct {
		j *Juego
		k *Conocido
		e *Emulador
	}
	var pasos []paso
	var ahora []guardada
	for i := range ind.Juegos {
		j := &ind.Juegos[i]
		k, e := p.e.Juegos[clave(j)], p.emulador(j.Serie)
		if k == nil || e == nil || e.destino == nil {
			continue
		}
		if cerrado, err := seguroCerrado(e, procesos); err != nil {
			return nil, err
		} else if !cerrado {
			return nil, fmt.Errorf("Cierra %s antes de deshacer.", e.Nombre)
		}
		fs, fecha, err := e.destino.Leer(k)
		if err != nil {
			return nil, fmt.Errorf("%s: %v", j.Nombre, err)
		}
		// En Base va la huella de la que se puso entonces
		h := ""
		if len(fs) > 0 {
			h = huella(k.Sistema, fs)
		}
		if h != j.Base {
			r.Jugadas = append(r.Jugadas, j.Nombre)
			continue
		}
		ahora = append(ahora, guardada{Clave: clave(j), Nombre: j.Nombre, Sistema: j.Sistema, Emulador: e.Clave, Fecha: fecha.UnixMilli(), puesta: j.Huella, ficheros: fs})
		pasos = append(pasos, paso{j, k, e})
	}
	if len(pasos) == 0 {
		return r, nil
	}
	// Con una fecha posterior, para que sea la última aunque se haga en el mismo segundo
	cuando := time.Now()
	for "Antes "+cuando.Format(formaFecha)+".zip" <= n {
		cuando = cuando.Add(time.Second)
	}
	if err := guardarPrevias(ahora, cuando); err != nil {
		return nil, err
	}
	for _, x := range pasos {
		var fs []Fichero
		if c := contenido[clave(x.j)]; c != nil {
			fs = c.Contenido
		}
		if err := x.e.destino.Escribir(x.k, fs, time.UnixMilli(x.j.Fecha)); err != nil {
			return nil, fmt.Errorf("%s: %v", x.j.Nombre, err)
		}
		// La del iPhone se queda entre las de antes: así no vuelve a entrar sola
		x.k.Previas = conHuella(x.k.Previas, x.j.Huella)
		r.Partidas++
	}
	os.Remove(ruta)
	anotar("Deshecho: %d partidas de %s, %d jugadas después", r.Partidas, n, len(r.Jugadas))
	return r, p.guardar()
}
