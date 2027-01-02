// Traer del iPhone, llevar al iPhone y la copia de seguridad de todo
package main

import (
	"errors"
	"fmt"
	"hash/crc32"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"
)

const (
	delIPhone  = "Partidas del iPhone "
	deWindows  = "Partidas de Windows "
	maxEnvios  = 10
	maxPrevio  = 40
	formaFecha = "2006-01-02 15.04.05"
)

// Fila es un juego en la pantalla del programa
type Fila struct {
	Clave    string `json:"clave"`
	Nombre   string `json:"nombre"`
	Sistema  string `json:"sistema"`
	Emulador string `json:"emulador,omitempty"`
	Decision string `json:"decision"`
	// Motivo por el que no se puede, o «»
	Motivo    string `json:"motivo,omitempty"`
	FechaAlli int64  `json:"fechaAlli,omitempty"`
	FechaAqui int64  `json:"fechaAqui,omitempty"`
	llega     *Partida
	aqui      []Fichero
	huella    string
	e         *Emulador
}

// Programa junta lo que hace falta para trabajar
type Programa struct {
	c  *Config
	e  *Estado
	es []*Emulador
	// sinAcabar: un emulador a medio cambiar de versión. Hasta que acabe no se sabe dónde están sus partidas
	sinAcabar error
	// noLeidas: las que no han podido ir en el último fichero para el iPhone
	noLeidas []string
}

func abrirPrograma() *Programa {
	c := leerConfig()
	red = ""
	err := acabarCambio()
	return &Programa{c: c, e: leerEstado(), es: buscarEmuladores(c), sinAcabar: err}
}

// acabarCambio, antes de mirar ninguna partida: con las carpetas a medio mover, la del usuario puede estar en la versión de antes
func acabarCambio() error {
	var j cambioPendiente
	if leerJSON(ficheroCambio, &j); j.D == "" {
		return nil
	}
	m, err := listaProcesos()
	if err == nil {
		for _, d := range definiciones {
			if d.clave == j.Clave && slices.ContainsFunc(d.exes, func(x string) bool { return m[x] }) {
				err = errors.New("está abierto: ciérralo")
			}
		}
	}
	if err == nil {
		err = terminarCambio()
	}
	if err != nil {
		anotar("Un emulador a medio cambiar: %v", err)
		return fmt.Errorf("Un emulador se quedó a medio actualizar: %v", err)
	}
	return nil
}

// Procesos dice qué programas hay abiertos ahora. Se pregunta justo antes de escribir, no al empezar
type Procesos func() (map[string]bool, error)

// seguroCerrado: si no se puede saber si el emulador está abierto, no se toca
func seguroCerrado(e *Emulador, procesos Procesos) (bool, error) {
	m, err := procesos()
	if err != nil {
		return false, fmt.Errorf("No se puede saber si %s está abierto: %v", e.Nombre, err)
	}
	return !abierto(e, m), nil
}

func (p *Programa) guardar() error {
	if p.e.ilegible != nil {
		// Escribir encima olvidaría todo lo que se sabía
		return fmt.Errorf("No se puede leer lo guardado por el programa: %v", p.e.ilegible)
	}
	return guardarJSON("estado.json", p.e)
}

// ultimoDelIPhone: el fichero más nuevo que ha dejado el iPhone. Llevan la fecha en el nombre
func (p *Programa) ultimoDelIPhone() string { return elUltimo(carpetaPartidas(p.c), delIPhone) }

func elUltimo(d, empieza string) string {
	es, _ := os.ReadDir(d)
	r := ""
	for _, e := range es {
		if n := e.Name(); strings.HasPrefix(n, empieza) && strings.EqualFold(filepath.Ext(n), ".zip") && n > r {
			r = n
		}
	}
	return r
}

// siguienteNombre: siempre detrás del último, aunque la hora haya vuelto atrás (un viaje, el cambio de octubre, una consola recién
// estrenada con la hora de otro sitio)
func siguienteNombre(d, empieza string, t time.Time) string {
	n := empieza + t.Format(formaFecha) + ".zip"
	u := elUltimo(d, empieza)
	if u < n {
		return n
	}
	x, err := time.Parse(formaFecha, strings.TrimSuffix(strings.TrimPrefix(u, empieza), ".zip"))
	if err != nil {
		return n
	}
	return empieza + x.Add(time.Second).Format(formaFecha) + ".zip"
}

func clave(j *Juego) string { return j.Sistema + ":" + j.ID }

// conocer apunta los juegos de la biblioteca del iPhone, sin perder lo que ya se sabía de ellos
func (p *Programa) conocer(ind *Indice) {
	// Los que ya no están en el iPhone no se llevan
	for _, k := range p.e.Juegos {
		k.Aparte, k.Con, k.Compartida, k.Mezclada = true, "", false, false
	}
	defer p.repartir(ind)
	for _, j := range ind.Juegos {
		k := p.e.Juegos[clave(&j)]
		if k == nil {
			k = &Conocido{}
			p.e.Juegos[clave(&j)] = k
		}
		previas := k.Previas
		serie := k.Serie
		k.Juego = Juego{ID: j.ID, Nombre: j.Nombre, Sistema: j.Sistema, Serie: j.Serie, Base: j.Base, Previas: previas}
		if k.Serie == "" {
			k.Serie = serie
		}
		k.Abierto = p.e.Abiertos[clave(&j)]
	}
}

// sitioDe: qué partida de Windows le toca. Los dos discos de un juego de GameCube, o dos versiones de uno, pueden ser la misma
func sitioDe(j *Juego) string {
	switch {
	case j.Sistema == "gc" && len(j.Serie) >= 4:
		return "gc:" + j.Serie[:4]
	case slices.Contains([]string{"ps2", "psp", "vita", "psx", "n3ds"}, j.Sistema) && len(codigo(j.Serie)) >= 9:
		return j.Sistema + ":" + codigo(j.Serie)
	case j.Sistema == "gbc":
		return "gb:" + strings.ToLower(j.Base)
	}
	return j.Sistema + ":" + strings.ToLower(j.Base)
}

const motivoMezcla = "RetroArch le da el mismo fichero que a un juego de otra consola que se llama igual. En RetroArch, Ajustes, Guardado, activa «Ordenar las partidas guardadas en carpetas según el nombre del núcleo»"

// sitiosDe: todo lo que ocupa en Windows la partida de un juego. En RetroArch, su fichero, que puede ser el de un juego de otra consola con
// el mismo nombre; en una tarjeta de carpetas, además del código, las carpetas que lleva, que dos discos de un juego comparten
func (p *Programa) sitiosDe(j *Juego) []string {
	if e := deSistema(p.es, p.c, j.Sistema); e != nil {
		if d, ok := e.destino.(*destinoRetro); ok {
			k := p.e.Juegos[clave(j)]
			for _, n := range []string{ficheroPartida, "interna.brm", "placa.bin"} {
				if t := partesRetro(k)[n]; len(t) > 0 {
					f := d.existente(k, t)
					if f == "" {
						f, _ = d.nueva(k, t[0])
					}
					if f != "" {
						return []string{strings.ToLower(f)}
					}
				}
			}
		}
	}
	r := []string{sitioDe(j)}
	if slices.Contains([]string{"ps2", "psp", "vita"}, j.Sistema) {
		for _, f := range j.Ficheros {
			// La configuración de la consola la llevan muchos
			if x := j.Sistema + "/" + strings.ToLower(elementoDe(j.Sistema, f)); !strings.HasSuffix(x, "system") && !slices.Contains(r, x) {
				r = append(r, x)
			}
		}
	}
	return r
}

// repartir: de los juegos que comparten partida en Windows, solo va el que se ha jugado el último
func (p *Programa) repartir(ind *Indice) {
	va := map[string]*Juego{}
	con := map[string]int{}
	// Dos juegos que coinciden en algo son la misma partida, y con ellos los que coincidan con cualquiera de los dos
	une := map[string]string{}
	var de func(s string) string
	de = func(s string) string {
		if x, ok := une[s]; ok && x != s {
			return de(x)
		}
		return s
	}
	suyo := map[*Juego]string{}
	for i := range ind.Juegos {
		l := p.sitiosDe(&ind.Juegos[i])
		suyo[&ind.Juegos[i]] = l[0]
		for _, x := range l[1:] {
			if a, b := de(x), de(l[0]); a != b {
				une[a] = b
			}
		}
	}
	sitioDe := func(j *Juego) string { return de(suyo[j]) }
	for i := range ind.Juegos {
		j := &ind.Juegos[i]
		s := sitioDe(j)
		if j.Huella != "" {
			con[s]++
		}
		if v := va[s]; v == nil || (j.Huella != "" && (v.Huella == "" || j.Fecha > v.Fecha)) {
			va[s] = j
		}
	}
	for i := range ind.Juegos {
		j := &ind.Juegos[i]
		s := sitioDe(j)
		k := p.e.Juegos[clave(j)]
		k.Compartida = con[s] > 1
		if k.Aparte = va[s] != j; k.Aparte {
			k.Con = va[s].Nombre
		}
	}
	// Dos juegos de consolas distintas en el mismo fichero de RetroArch. Con uno de los que abre la app de por medio, lo que se guarde al
	// jugar a uno pasaría por la partida del otro: no va ninguno
	for i := range ind.Juegos {
		for l := i + 1; l < len(ind.Juegos); l++ {
			a, b := &ind.Juegos[i], &ind.Juegos[l]
			if nucleosDe[a.Sistema] == nil && nucleosDe[b.Sistema] == nil || a.Sistema == b.Sistema || suyo[a] != suyo[b] {
				continue
			}
			for _, x := range [][2]*Juego{{a, b}, {b, a}} {
				k := p.e.Juegos[clave(x[0])]
				k.Aparte, k.Mezclada, k.Con = true, true, x[1].Nombre
			}
		}
	}
}

func abierto(e *Emulador, procesos map[string]bool) bool {
	return slices.ContainsFunc(e.Procesos, func(x string) bool { return procesos[x] })
}

// leerAqui: la partida del juego en su emulador
// sinLeer: la partida está, o puede estar, pero no se ha podido leer
type sinLeer struct{ error }

func (e *sinLeer) Unwrap() error { return e.error }

func (p *Programa) leerAqui(j *Conocido, f *Fila) error {
	f.e = deSistema(p.es, p.c, j.Sistema)
	if f.e == nil || f.e.destino == nil {
		return errors.New("no hay emulador para esta consola")
	}
	f.Emulador = f.e.Nombre
	if m := f.e.destino.Problema(); m != "" {
		return errors.New(m)
	}
	fs, fecha, err := f.e.destino.Leer(j)
	if err != nil {
		return &sinLeer{err}
	}
	f.aqui = fs
	if len(fs) > 0 {
		f.huella = huella(j.Sistema, fs)
		f.FechaAqui = fecha.UnixMilli()
	}
	return nil
}

// Mirada es lo que pasaría al traer lo último del iPhone, sin cambiar nada
type Mirada struct {
	Fichero string `json:"fichero"`
	Creado  int64  `json:"creado"`
	Filas   []Fila `json:"filas"`
}

func (p *Programa) mirar() (*Mirada, error) {
	n := p.ultimoDelIPhone()
	if n == "" {
		return &Mirada{Filas: []Fila{}}, nil
	}
	ruta := filepath.Join(carpetaPartidas(p.c), n)
	b, err := leerConTope(ruta, 40*time.Second)
	if err != nil {
		return nil, err
	}
	ind, partidas, err := leerPaquete(b)
	if err != nil {
		return nil, err
	}
	p.conocer(ind)
	m := &Mirada{Fichero: n, Creado: ind.Creado, Filas: []Fila{}}
	for i := range partidas {
		l := &partidas[i]
		k := p.e.Juegos[clave(&l.Juego)]
		// Lo que trae el iPhone dice qué carpetas son del juego
		for _, x := range elementos(l.Sistema, l.Contenido) {
			if !slices.Contains(k.Elementos, x) {
				k.Elementos = append(k.Elementos, x)
			}
		}
		f := Fila{Clave: clave(&l.Juego), Nombre: l.Nombre, Sistema: l.Sistema, FechaAlli: l.Fecha, llega: l}
		if l.Mal != "" {
			f.Decision, f.Motivo = "no", l.Mal
		} else if k.Mezclada {
			f.Decision, f.Motivo = "no", motivoMezcla
		} else if k.Aparte {
			f.Decision, f.Motivo = "no", "en Windows usa la misma partida que «"+k.Con+"», que se ha jugado después"
		} else if err := p.leerAqui(k, &f); err != nil {
			f.Decision, f.Motivo = "no", err.Error()
		} else if f.Decision = decidir(l.Huella, l.Previas, f.huella, k.Previas); f.Decision == dEntra && k.Compartida && len(f.aqui) > 0 {
			// Puede ser la del otro: se pregunta
			f.Decision = dChoque
		}
		if f.Decision != "no" && p.aMedias(f.Clave, f.huella) {
			// Lo que hay aquí es una partida a medio poner: la del iPhone, otra vez
			f.Decision = dEntra
		} else if f.huella == "" && f.Decision == dEntra && k.Borrada == l.Huella {
			// Se deshizo, y no había nada
			f.Decision = dQueda
		}
		m.Filas = append(m.Filas, f)
	}
	sort.SliceStable(m.Filas, func(i, j int) bool { return strings.ToLower(m.Filas[i].Nombre) < strings.ToLower(m.Filas[j].Nombre) })
	return m, nil
}

// leerConTope: abrir un fichero que iCloud aún no ha bajado lo baja, y sin conexión puede no acabar nunca
func leerConTope(ruta string, tope time.Duration) ([]byte, error) {
	type r struct {
		b   []byte
		err error
	}
	c := make(chan r, 1)
	go func() {
		b, err := os.ReadFile(ruta)
		c <- r{b, err}
	}()
	select {
	case x := <-c:
		if x.err != nil {
			return nil, fmt.Errorf("No se puede abrir «%s»: %v", filepath.Base(ruta), x.err)
		}
		return x.b, nil
	case <-time.After(tope):
		return nil, errors.New("iCloud no ha terminado de bajar las partidas del iPhone. Mira la conexión y vuelve a probar.")
	}
}

// Resultado de traer
type Resultado struct {
	// Por juego, que dos se pueden llamar igual: las puestas, y por qué no las otras
	clavesPuestas map[string]bool
	porQue        map[string]string
	Puestas       []string `json:"puestas"`
	Choques       []string `json:"choques"`
	Fallos        []string `json:"fallos"`
	Abiertos      []string `json:"abiertos"`
}

// traer pone lo que va por delante en el iPhone. `elegido` dice qué hacer con los juegos que se han jugado en los dos sitios:
// «iphone» o «windows»; los que no estén se quedan como están
func (p *Programa) traer(m *Mirada, elegido map[string]string, procesos Procesos) (*Resultado, error) {
	r := &Resultado{clavesPuestas: map[string]bool{}, porQue: map[string]string{}}
	if p.sinAcabar != nil {
		return nil, p.sinAcabar
	}
	falla := func(f *Fila, motivo string) {
		r.porQue[f.Clave] = motivo
		r.Fallos = append(r.Fallos, motivo)
	}
	var guardadas []guardada
	ahora := time.Now()
	poner := []*Fila{}
	for i := range m.Filas {
		f := &m.Filas[i]
		k := p.e.Juegos[f.Clave]
		switch f.Decision {
		case dIgual:
			k.Previas = conHuella(f.llega.Previas, append(append([]string{}, k.Previas...), f.huella)...)
		case dEntra:
			poner = append(poner, f)
		case dChoque:
			switch elegido[f.Clave] {
			case "iphone":
				poner = append(poner, f)
			case "windows":
				// La del iPhone, la penúltima: con la lista llena se cae la más vieja
				k.Previas = conHuella(append(append([]string{}, f.llega.Previas...), k.Previas...), f.llega.Huella, f.huella)
			default:
				r.Choques = append(r.Choques, f.Nombre)
			}
		}
	}
	listas := []*Fila{}
	for _, f := range poner {
		cerrado, err := seguroCerrado(f.e, procesos)
		if err != nil {
			return nil, err
		}
		if !cerrado {
			anadirNombre(&r.Abiertos, f.e.Nombre)
			continue
		}
		guardadas = append(guardadas, guardada{Clave: f.Clave, Nombre: f.Nombre, Sistema: f.Sistema, Emulador: f.e.Clave, Fecha: f.FechaAqui, puesta: f.llega.Huella, ficheros: f.aqui})
		listas = append(listas, f)
	}
	if len(listas) > 0 {
		// Antes de cambiar nada, lo que había. Si no se puede guardar, no se toca
		if err := guardarPrevias(guardadas, ahora); err != nil {
			return nil, fmt.Errorf("No se ha cambiado nada: no se pudo guardar una copia de lo que había (%v)", err)
		}
		// Si se va la luz a mitad, la media partida que quede no es de nadie: ni se lleva al iPhone ni se da por jugada aquí
		p.e.AMedias = map[string]MediaPartida{}
		for _, f := range listas {
			p.e.AMedias[f.Clave] = MediaPartida{f.huella, f.llega.Huella}
		}
		if err := p.guardar(); err != nil {
			return nil, err
		}
	}
	for _, f := range listas {
		k := p.e.Juegos[f.Clave]
		// Entre medias se ha podido abrir, y guardar algo
		if cerrado, err := seguroCerrado(f.e, procesos); err != nil || !cerrado {
			anadirNombre(&r.Abiertos, f.e.Nombre)
			delete(p.e.AMedias, f.Clave)
			continue
		}
		if q, _, err := f.e.destino.Leer(k); err != nil || (len(q) > 0 && huella(k.Sistema, q) != f.huella) || (len(q) == 0 && f.huella != "") {
			falla(f, f.Nombre+": acaba de cambiar en este ordenador. Vuelve a probar.")
			delete(p.e.AMedias, f.Clave)
			continue
		}
		if err := f.e.destino.Escribir(k, f.llega.Contenido, time.UnixMilli(f.llega.Fecha)); err != nil {
			anotar("No se pudo poner una partida de %s: %v", k.Sistema, err)
			falla(f, fmt.Sprintf("%s: %v", f.Nombre, err))
			p.devolver(f, k)
			continue
		}
		// Lo que ha quedado tiene que ser lo que llegó: si no, la próxima vez parecería jugado aquí
		k.Elementos = elementos(k.Sistema, f.llega.Contenido)
		if q, _, err := f.e.destino.Leer(k); err != nil || huella(k.Sistema, q) != f.llega.Huella {
			anotar("una partida de %s no ha quedado igual que en el iPhone (%d ficheros, %v)", k.Sistema, len(q), err)
			falla(f, f.Nombre+": no ha quedado igual que en el iPhone")
			p.devolver(f, k)
			continue
		}
		delete(p.e.AMedias, f.Clave)
		k.Borrada = ""
		r.clavesPuestas[f.Clave] = true
		k.Previas = conHuella(append(append([]string{}, k.Previas...), f.llega.Previas...), f.huella, f.llega.Huella)
		r.Puestas = append(r.Puestas, f.Nombre)
	}
	if len(r.Abiertos) == 0 && len(r.Fallos) == 0 {
		p.e.UltimoIPhone, p.e.CreadoIPhone = m.Fichero, m.Creado
	}
	if p.e.Fallido = ""; len(r.Fallos) > 0 {
		p.e.Fallido = m.Fichero
	}
	anotar("Traído del iPhone (%s): %d puestas, %d por decidir, %d fallos, abiertos %v", m.Fichero, len(r.Puestas), len(r.Choques), len(r.Fallos), r.Abiertos)
	return r, p.guardar()
}

// devolver: lo que había, otra vez en su sitio, aunque fuera nada. Si tampoco se puede, sigue apuntada como a medias
func (p *Programa) devolver(f *Fila, k *Conocido) {
	if e := f.e.destino.Escribir(k, f.aqui, time.UnixMilli(f.FechaAqui)); e != nil {
		anotar("Tampoco se pudo devolver una partida de %s: %v", k.Sistema, e)
	}
	q, _, err := f.e.destino.Leer(k)
	h := ""
	if len(q) > 0 {
		h = huella(k.Sistema, q)
	}
	if err == nil && h == f.huella {
		delete(p.e.AMedias, f.Clave)
	}
}

// aMedias: si lo que hay en el emulador es lo que quedó de poner una partida sin acabar
func (p *Programa) aMedias(c, h string) bool {
	m, ok := p.e.AMedias[c]
	if ok && (h == m.Antes || h == m.Puesta) {
		delete(p.e.AMedias, c)
		ok = false
	}
	return ok
}

func anadirNombre(l *[]string, n string) {
	if !slices.Contains(*l, n) {
		*l = append(*l, n)
	}
}

// ErrAbiertos: no se lleva nada con un emulador abierto. Su partida podría estar a medio escribir, y un fichero sin ella
// sería el más nuevo del iPhone y le faltaría
type ErrAbiertos struct{ Nombres []string }

func (e *ErrAbiertos) Error() string {
	return "Cierra " + strings.Join(e.Nombres, " y ") + " para llevar sus partidas al iPhone."
}

// llevar deja en iCloud las partidas de los juegos que están en el iPhone. Si no ha cambiado ninguna, no hace otro fichero
func (p *Programa) llevar(procesos Procesos) (int, bool, error) {
	d := carpetaPartidas(p.c)
	if d == "" {
		return 0, false, errors.New("No encuentro iCloud Drive en este ordenador.")
	}
	if p.sinAcabar != nil {
		return 0, false, p.sinAcabar
	}
	claves := make([]string, 0, len(p.e.Juegos))
	for k := range p.e.Juegos {
		claves = append(claves, k)
	}
	sort.Strings(claves)
	abiertos := &ErrAbiertos{}
	for _, c := range claves {
		if k := p.e.Juegos[c]; !k.Aparte {
			if e := deSistema(p.es, p.c, k.Sistema); e != nil && e.destino != nil {
				if cerrado, err := seguroCerrado(e, procesos); err != nil {
					return 0, false, err
				} else if !cerrado {
					anadirNombre(&abiertos.Nombres, e.Nombre)
				}
			}
		}
	}
	if len(abiertos.Nombres) > 0 {
		return 0, false, abiertos
	}
	var ps []Partida
	p.noLeidas = nil
	firma := ""
	for _, c := range claves {
		k := p.e.Juegos[c]
		if k.Aparte {
			continue
		}
		f := Fila{}
		if err := p.leerAqui(k, &f); err != nil || len(f.aqui) == 0 {
			// Que falte en el fichero una que ya se llevaba tiene que saberse (v0.181.0)
			var no *sinLeer
			if errors.As(err, &no) && len(k.Previas) > 0 {
				p.noLeidas = append(p.noLeidas, k.Nombre)
				anotar("No se puede leer una partida de %s: %v", k.Sistema, err)
			}
			continue
		}
		if p.aMedias(c, f.huella) {
			p.noLeidas = append(p.noLeidas, k.Nombre)
			anotar("Una partida de %s se quedó a medio poner: no se lleva", k.Sistema)
			continue
		}
		k.Previas = conHuella(k.Previas, f.huella)
		k.Elementos = elementos(k.Sistema, f.aqui)
		j := k.Juego
		j.Fecha, j.Huella, j.Previas = f.FechaAqui, f.huella, k.Previas[:len(k.Previas)-1]
		ps = append(ps, Partida{Juego: j, Contenido: f.aqui})
		firma += c + "=" + f.huella + "/" + fmt.Sprintf("%d.%08x", len(k.Previas), crc32.ChecksumIEEE([]byte(strings.Join(k.Previas, " ")))) + ";"
	}
	biblioteca, suya := bibliotecaDeAqui()
	if suya != "" {
		firma += "biblioteca=" + suya + ";"
	}
	if (len(ps) == 0 && suya == "") || (firma == p.e.Enviado && hay(filepath.Join(d, p.e.FicheroEnviado)) && p.e.FicheroEnviado != "") {
		return len(ps), false, p.guardar()
	}
	ahora := time.Now()
	b, err := hacerPaqueteCon(ps, biblioteca, ahora)
	if err != nil {
		return 0, false, err
	}
	n := siguienteNombre(d, deWindows, ahora)
	if err := escribir(filepath.Join(d, n), b); err != nil {
		return 0, false, fmt.Errorf("No se pudo dejar el fichero en iCloud: %v", err)
	}
	p.e.Enviado, p.e.FicheroEnviado, p.e.FechaEnviado = firma, n, ahora.UnixMilli()
	limpiarViejos(d, deWindows, maxEnvios)
	limpiarViejos(d, delIPhone, maxEnvios)
	anotar("Llevado al iPhone: %d partidas, %d KB", len(ps), len(b)/1024)
	return len(ps), true, p.guardar()
}

// limpiarViejos deja los últimos ficheros de partidas. Solo los que tienen el nombre que ponen la app y este programa
func limpiarViejos(d, prefijo string, cuantos int) {
	es, _ := os.ReadDir(d)
	var ns []string
	for _, e := range es {
		n := e.Name()
		if e.IsDir() || !strings.HasPrefix(n, prefijo) || !strings.HasSuffix(n, ".zip") {
			continue
		}
		if _, err := time.Parse(formaFecha, strings.TrimSuffix(strings.TrimPrefix(n, prefijo), ".zip")); err == nil {
			ns = append(ns, n)
		}
	}
	sort.Strings(ns)
	for len(ns) > cuantos {
		os.Remove(filepath.Join(d, ns[0]))
		ns = ns[1:]
	}
}
