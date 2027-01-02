// Abrir un juego de la biblioteca en su emulador: encontrarlo, traerlo de iCloud, poner la partida del iPhone, esperar a que
// se cierre y apuntar lo jugado
package main

import (
	"cmp"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// Jugada es un rato de juego, para las estadísticas de la app
type Jugada struct {
	JuegoID string `json:"juegoId"`
	Nombre  string `json:"nombre"`
	Sistema string `json:"sistema"`
	Inicio  int64  `json:"inicio"`
	Fin     int64  `json:"fin"`
	Ms      int64  `json:"ms"`
}

// Marcha es el juego que se está abriendo, o que está abierto
type Marcha struct {
	ID string `json:"id"`
	// Fase: «buscando», «trayendo», «sacando», «partidas», «elegir», «jugando», «listo», «cerrado» o «fallo»
	Fase     string  `json:"fase"`
	Hecho    float64 `json:"hecho"`
	Error    string  `json:"error,omitempty"`
	Emulador string  `json:"emulador,omitempty"`
	Ms       int64   `json:"ms"`
	// Menu: el de la app está encima del juego
	Menu bool `json:"menu,omitempty"`
	// OtroMando: de dos mandos de Xbox, que en la página se llaman igual, el último que se ha tocado no es el del juego
	OtroMando bool `json:"otroMando,omitempty"`
	// Cerrando: se le ha pedido al juego que se cierre
	Cerrando bool `json:"cerrando,omitempty"`
	// Con «elegir»: cuándo es cada partida
	FechaAlli int64    `json:"fechaAlli,omitempty"`
	FechaAqui int64    `json:"fechaAqui,omitempty"`
	Avisos    []string `json:"avisos,omitempty"`
}

var enMarchaJuego struct {
	sync.Mutex
	m     *Marcha
	parar chan struct{}
}

func marcha() *Marcha {
	enMarchaJuego.Lock()
	defer enMarchaJuego.Unlock()
	if enMarchaJuego.m == nil {
		return nil
	}
	m := *enMarchaJuego.m
	return &m
}

func jugando() bool { return marcha().sigue() }

func (m *Marcha) sigue() bool {
	return m != nil && m.Fase != "cerrado" && m.Fase != "fallo" && m.Fase != "listo" && m.Fase != "elegir"
}

func cambiar(f func(m *Marcha)) {
	enMarchaJuego.Lock()
	defer enMarchaJuego.Unlock()
	if enMarchaJuego.m != nil {
		f(enMarchaJuego.m)
	}
}

// pedido de la página. Elegida: con qué partida se queda, «iphone» o «windows», si se ha jugado en los dos sitios. «aqui»: no se ha podido
// poner la del iPhone, y se juega con la que hay sin decidir nada
type pedido struct {
	Juego    JuegoApp `json:"juego"`
	Elegida  string   `json:"elegida"`
	SoloBaja bool     `json:"soloBajar"`
	Imagen   Imagen   `json:"imagen"`
	Botones  Botones  `json:"botones"`
	// Trucos puestos, como los guarda la app
	Trucos []string `json:"trucos"`
	// Mando: cómo llama el navegador al último que se ha tocado
	Mando string `json:"mando"`
}

func (s *servidor) jugar(q pedido) error {
	if _, ok := lleva[q.Juego.Sistema]; !ok {
		return errors.New("Esa consola todavía no está en el ordenador.")
	}
	enMarchaJuego.Lock()
	if enMarchaJuego.m.sigue() {
		enMarchaJuego.Unlock()
		return errors.New("Ya hay un juego abierto.")
	}
	enMarchaJuego.m = &Marcha{ID: q.Juego.ID, Fase: "buscando"}
	enMarchaJuego.parar = make(chan struct{})
	parar := enMarchaJuego.parar
	enMarchaJuego.Unlock()
	go func() {
		if err := s.hacerJuego(q, parar); err == errParado {
			cambiar(func(m *Marcha) { m.Fase = "cerrado" })
		} else if err != nil {
			anotar("Juego sin abrir (%s): %v", q.Juego.Sistema, err)
			cambiar(func(m *Marcha) { m.Fase, m.Error = "fallo", err.Error() })
		}
	}()
	return nil
}

func pararJuego() {
	enMarchaJuego.Lock()
	defer enMarchaJuego.Unlock()
	if p := enMarchaJuego.parar; p != nil && enMarchaJuego.m.Fase != "jugando" {
		select {
		case <-p:
		default:
			close(p)
		}
	}
}

func (s *servidor) hacerJuego(q pedido, parar chan struct{}) error {
	c := leerConfig()
	j := &q.Juego
	t0 := time.Now()
	ruta, err := preparar(c, j, func(que string) Avance {
		cambiar(func(m *Marcha) { m.Fase, m.Hecho = que, 0 })
		return func(x float64) bool {
			select {
			case <-parar:
				return false
			default:
			}
			cambiar(func(m *Marcha) { m.Hecho = x })
			return true
		}
	})
	if err != nil {
		return err
	}
	if q.SoloBaja {
		cambiar(func(m *Marcha) { m.Fase = "listo" })
		return nil
	}
	cambiar(func(m *Marcha) { m.Fase = "partidas" })
	var e *Emulador
	espera := false
	s.hacer("Preparando la partida", func(p *Programa) {
		if err = p.sinAcabar; err != nil {
			return
		}
		e = deSistema(p.es, p.c, j.Sistema)
		if x := q.Imagen.Emulador; x != "" {
			if e = p.emulador(x); e == nil || e.Exe == "" || !slices.Contains(e.Sistemas, j.Sistema) {
				err = errors.New("Este juego se abre con otro emulador, y no está. En Ajustes, Este ordenador, se instala con un toque.")
				return
			}
		}
		if e == nil || e.Exe == "" {
			err = fmt.Errorf("Falta el emulador de %s. En Ajustes, Este ordenador, se instala con un toque.", nombreSistema[j.Sistema])
			return
		}
		if err = faltaBios(e, j.Sistema); err != nil {
			return
		}
		if j.Sistema == "ps3" {
			// Instalar un .pkg puede ser media hora: se puede cancelar
			pararPkg = parar
			defer func() { pararPkg = nil }()
			serie := j.Serie
			if strings.EqualFold(filepath.Ext(ruta), ".pkg") {
				serie = seriePkg(ruta)
				if ruta, err = ponerPkg(e, ruta); err != nil {
					return
				}
			} else if esCarpeta(ruta) {
				_, serie, _ = juegoPs3(ruta)
			}
			ponerPaquetesDe(p.c, e, serie)
		}
		if err = p.apuntarAbierto(e, j, ruta); err != nil {
			return
		}
		espera, err = p.partidaAntes(j, q.Elegida)
	})
	if err != nil {
		return err
	}
	if espera {
		return nil
	}
	select {
	case <-parar:
		return errParado
	default:
	}
	if err := terminarCambio(); err != nil {
		return fmt.Errorf("Un emulador se quedó a medio actualizar: %v", err)
	}
	anotar("Abriendo un juego de %s con %s, %d ms desde el toque", j.Sistema, e.Nombre, time.Since(t0).Milliseconds())
	inicio := time.Now()
	dejarDeContar := contarJugado()
	// Cada vuelta es el emulador abierto una vez: cambiar la imagen o los botones lo cierra y lo abre en el mismo punto
	desde := ""
	if j.Sistema == "switch" {
		if err := ponerExtras(e, extrasSwitch(c)); err != nil {
			anotar("Sin poner las actualizaciones: %v", err)
		}
	}
	var sinAbrir error
	// La pantalla y la energía, para todo lo que dure, aunque se abra más de una vez
	if !c.SinPantalla {
		if hz := conRefresco(j, situacion()); hz > 0 {
			defer ponerRefresco(hz)()
		}
		if situacion().Enchufada {
			ponerRendimiento()
			defer volverRendimiento()
		}
	}
	for {
		elegida := q.Imagen
		rec := recomendado(c, j)
		sola := completar(&q.Imagen, rec)
		anotar("Ajustes: %s, x%d, %s %s", rec.Donde, q.Imagen.Escala, q.Imagen.Mejora, q.Imagen.Consola)
		if j.Sistema == "switch" {
			q.Imagen.extras = carpetaExtras(c)
		}
		q.Imagen.Wii, q.Imagen.sistema = j.Sistema == "wii", j.Sistema
		if q.Imagen.Wii && q.Imagen.MandoWii == "" {
			// El de la ficha es el que ha visto el usuario en las opciones
			q.Imagen.MandoWii = mandoWiiDe(cmp.Or(j.Serie, identificarDisco(j, ruta).Serie))
		}
		if j.Sistema == "n64" {
			// Los del iPhone van con un motor de la app, que aquí no está
			q.Trucos = nil
		}
		if q.Imagen.deTrucos, err = ficherosDeTrucos(e, identificarDisco(j, ruta), ruta, q.Trucos); err != nil {
			// Se juega sin ellos, y se dice
			cambiar(func(m *Marcha) { m.Avisos = append(m.Avisos, err.Error()) })
		}
		mide := &medidor{bateria: -1, situado: rec.Situacion}
		para := make(chan struct{})
		go mide.hasta(para)
		otra, momento, err := abrirUnaVez(e, j, ruta, desde, q, parar)
		close(para)
		if err == nil {
			mide.apuntarAprendido(j, q.Imagen.Escala, sola, elegida.Consola == "")
		}
		q.Imagen = elegida
		if err != nil {
			if desde == "" {
				dejarSdl()
				dejarDeContar()
				return err
			}
			// Ya se había jugado: lo jugado se apunta y se guarda igual
			sinAbrir = err
			break
		}
		if otra == nil {
			break
		}
		q.Imagen, q.Botones, q.Trucos, q.Mando, desde = otra.Imagen, otra.Botones, otra.Trucos, otra.Mando, momento
		anotar("Otra vez en el mismo punto: %s", e.Nombre)
	}
	dejarSdl()
	enfoque.Lock()
	trae := traerApp(false)
	enfoque.Unlock()
	if !trae && abrirApp != nil {
		// Su ventana se ha cerrado mientras se jugaba
		abrirApp()
	}
	apuntarDisco(e, j)
	fin := time.Now()
	ms := dejarDeContar().Milliseconds()
	anotar("Cerrado %s tras %d s", e.Nombre, ms/1000)
	if ms >= 10_000 {
		if err := apuntar(Jugada{JuegoID: j.ID, Nombre: j.Nombre, Sistema: j.Sistema, Inicio: inicio.UnixMilli(), Fin: fin.UnixMilli(), Ms: ms}); err != nil {
			anotar("Sin apuntar lo jugado: %v", err)
		}
	}
	// Lo que ha guardado el juego, al iPhone
	avisos := []string{}
	s.hacer("Guardando lo que has jugado", func(p *Programa) {
		if _, err := p.guardarDelJuego(e, j, inicio); err != nil {
			avisos = append(avisos, "No se ha podido guardar la copia de la partida: "+err.Error())
			anotar("Sin copia de la partida: %v", err)
		}
		if carpetaPartidas(p.c) == "" {
			return
		}
		if _, _, err := p.llevar(listaProcesos); err != nil {
			avisos = append(avisos, err.Error())
			anotar("Sin llevar: %v", err)
		}
	})
	if sinAbrir != nil {
		return sinAbrir
	}
	cambiar(func(m *Marcha) { m.Fase, m.Ms, m.Avisos = "cerrado", ms, append(m.Avisos, avisos...) })
	delJuego.Lock()
	queriendo := delJuego.queriendo
	delJuego.Unlock()
	if ms < 10_000 && !queriendo {
		return fmt.Errorf("%s se ha cerrado nada más abrirse. En Ajustes, Este ordenador, «Enviar el registro» dice por qué.", e.Nombre)
	}
	return nil
}

// abrirUnaVez abre el emulador y espera a que se cierre. Si es para abrirlo otra vez, da con qué y desde dónde
func abrirUnaVez(e *Emulador, j *JuegoApp, ruta, desde string, q pedido, parar <-chan struct{}) (*pedido, string, error) {
	// Antes de elegir se mira cuáles hay, porque se puede haber conectado otro
	q.Imagen.mando = elegirMando(q.Mando, mandosSdl(), ultimoXinput())
	deImagen, err := ponerJuego(e, q.Imagen, q.Botones)
	if err != nil {
		return nil, "", err
	}
	defer volverImagen()
	if e.Clave == "retroarch" {
		devolverRapidos(e)
	}
	if desde != "" {
		deImagen = append(deImagen, argsDesde(e, desde)...)
	}
	orden, err := ordenDe(e, j.Sistema, ruta, deImagen)
	if err != nil {
		return nil, "", err
	}
	anotar("Mando: %s", q.Imagen.mando)
	if x := q.Imagen.mando.entorno(); x != nil {
		if orden.Env == nil {
			orden.Env = os.Environ()
		}
		orden.Env = append(orden.Env, x...)
	}
	// Cancelado en el último momento: a la vez que se deja de poder cancelar
	if !entraEnJuego(parar, e.Nombre) {
		return nil, "", errParado
	}
	if err := orden.Start(); err != nil {
		return nil, "", fmt.Errorf("No se ha podido abrir %s: %v", e.Nombre, err)
	}
	delJuego.Lock()
	delJuego.e, delJuego.o, delJuego.otra, delJuego.desde, delJuego.queriendo, delJuego.cerrando = e, orden, nil, "", false, false
	delJuego.xinput = -1
	if !q.Imagen.mando.Sdl {
		delJuego.xinput = q.Imagen.mando.Indice
	}
	delJuego.Unlock()
	acaba := make(chan struct{})
	go vigilarMenu(acaba, q.Botones["app:menu"])
	if e.Clave == "cemu" {
		go vigilarPantallita(orden.Process.Pid, acaba)
	}
	go asomar(orden.Process.Pid, acaba)
	err = orden.Wait()
	close(acaba)
	anotar("%s cerrado (%v)", e.Nombre, err)
	delJuego.Lock()
	defer delJuego.Unlock()
	delJuego.o = nil
	return delJuego.otra, delJuego.desde, nil
}

// entraEnJuego: o se ha cancelado, o ya no se puede
func entraEnJuego(parar <-chan struct{}, nombre string) bool {
	enMarchaJuego.Lock()
	defer enMarchaJuego.Unlock()
	select {
	case <-parar:
		return false
	default:
	}
	if m := enMarchaJuego.m; m != nil {
		m.Fase, m.Emulador, m.Menu = "jugando", nombre, false
	}
	return true
}

// contarJugado cuenta a trozos: con la consola suspendida y el juego abierto, el reloj sigue y nadie está jugando. En el menú tampoco
func contarJugado() func() time.Duration {
	para, hecho := make(chan struct{}), make(chan time.Duration)
	go func() {
		var t time.Duration
		antes := time.Now()
		suma := func() {
			if d := time.Since(antes); d < 5*time.Second {
				if m := marcha(); m == nil || !m.Menu {
					t += d
				}
			}
			antes = time.Now()
		}
		toca := time.NewTicker(500 * time.Millisecond)
		defer toca.Stop()
		for {
			select {
			case <-para:
				suma()
				hecho <- t
				return
			case <-toca.C:
				suma()
			}
		}
	}()
	return func() time.Duration { close(para); return <-hecho }
}

// partidaAntes trae lo nuevo del iPhone antes de jugar. Si este juego se ha jugado en los dos sitios, hay que elegir
// sinMirar: cuándo no ha contestado iCloud
var sinMirar time.Time

func (p *Programa) partidaAntes(j *JuegoApp, elegida string) (espera bool, err error) {
	if carpetaPartidas(p.c) == "" {
		return false, nil
	}
	// Si no se ha podido poner la del iPhone, se dice antes de jugar: después ya son dos partidas
	preguntar := func(por string) {
		cambiar(func(x *Marcha) { x.Fase, x.Error, x.FechaAlli, x.FechaAqui = "elegir", por, 0, 0 })
	}
	if elegida == "aqui" && time.Since(sinMirar) < 10*time.Minute {
		// Ya ha dicho que con la de aquí: no se le hace esperar otra vez a que no conteste
		return false, nil
	}
	m, err := p.mirar()
	if err != nil {
		sinMirar = time.Now()
		// Elegida la del iPhone, tampoco se juega con otra sin decirlo
		if n := p.ultimoDelIPhone(); n != "" && n != p.e.UltimoIPhone && (elegida == "" || elegida == "iphone") {
			preguntar(err.Error())
			return true, nil
		}
		cambiar(func(x *Marcha) { x.Avisos = append(x.Avisos, err.Error()) })
		return false, nil
	}
	if m.Fichero == "" {
		return false, nil
	}
	k := j.Sistema + ":" + j.ID
	i := slices.IndexFunc(m.Filas, func(f Fila) bool { return f.Clave == k })
	if x := p.e.Juegos[k]; x != nil && x.Mezclada && elegida == "" {
		preguntar(motivoMezcla + ".")
		return true, nil
	}
	if i >= 0 && m.Filas[i].Decision == dChoque && elegida != "iphone" && elegida != "windows" {
		f := m.Filas[i]
		cambiar(func(x *Marcha) { x.Fase, x.FechaAlli, x.FechaAqui = "elegir", f.FechaAlli, f.FechaAqui })
		return true, nil
	}
	if i >= 0 && m.Filas[i].Decision == "no" {
		f, x := m.Filas[i], p.e.Juegos[k]
		// La misma que ya se dijo, la que ya se tenía o la que comparte con otro juego no se vuelven a preguntar
		if h := f.llega.Huella; !x.Aparte && x.SinPoner != h && !slices.Contains(x.Previas, h) {
			if elegida == "" {
				preguntar(f.Motivo)
				return true, nil
			}
			x.SinPoner = h
		}
	}
	if elegida == "aqui" {
		// Juega con la de aquí y no se toca nada: si la del iPhone va por delante, al cerrar serán dos y se preguntará
		return false, p.guardar()
	}
	r, err := p.traer(m, map[string]string{k: elegida}, listaProcesos)
	if err != nil || i < 0 || r.clavesPuestas[k] {
		return false, err
	}
	// Elegida la del iPhone, no se juega con otra sin decirlo
	if d := m.Filas[i].Decision; d == dEntra || (d == dChoque && elegida == "iphone") {
		por := "Hay un emulador abierto: ciérralo para poner la partida del iPhone."
		if t := r.porQue[k]; t != "" {
			por = t
		}
		preguntar(por)
		return true, nil
	}
	return false, nil
}

var nombreSistema = map[string]string{"ps2": "PlayStation 2", "gc": "GameCube", "wii": "Wii", "wiiu": "Wii U", "x360": "Xbox 360", "ps3": "PlayStation 3", "switch": "Switch", "psx": "PlayStation", "n64": "Nintendo 64"}

// nucleosDe: los de RetroArch que valen para cada consola, por orden. El primero es el que instala la app, con su nombre para RetroArch
var nucleosDe = map[string][]string{"psx": {"swanstation", "mednafen_psx_hw", "mednafen_psx", "pcsx_rearmed"}, "n64": {"mupen64plus_next"}}

func nucleoDe(e *Emulador, sistema string) string {
	for _, n := range nucleosDe[sistema] {
		if p := filepath.Join(e.Datos, "cores", n+"_libretro.dll"); hay(p) {
			return p
		}
	}
	return ""
}

// ejecutable de un emulador, en su carpeta
func ejecutable(e *Emulador) string {
	es, _ := os.ReadDir(e.Exe)
	for _, x := range e.Procesos {
		for _, f := range es {
			if strings.EqualFold(f.Name(), x) {
				return filepath.Join(e.Exe, f.Name())
			}
		}
	}
	return ""
}

func ordenDe(e *Emulador, sistema, ruta string, deImagen []string) (*exec.Cmd, error) {
	x := ejecutable(e)
	if x == "" {
		return nil, fmt.Errorf("No encuentro el programa de %s.", e.Nombre)
	}
	var args []string
	switch e.Clave {
	case "pcsx2", "duckstation":
		args = append(append([]string{"-batch", "-nogui", "-fullscreen"}, deImagen...), "--", ruta)
	case "dolphin":
		args = append([]string{"-b", "-C", "Dolphin.Display.Fullscreen=True"}, append(deImagen, "-e", ruta)...)
	case "ryujinx":
		args = []string{"--fullscreen", ruta}
	case "eden":
		args = []string{"-f", "-g", ruta}
	case "rpcs3":
		args = append(append([]string{"--no-gui", "--fullscreen"}, deImagen...), ruta)
	case "xenia":
		args = append(deImagen, ruta)
	case "cemu":
		if err := faltaClave(e, ruta); err != nil {
			return nil, err
		}
		args = []string{"-f", "-g", ruta}
	case "retroarch":
		n := nucleoDe(e, sistema)
		if n == "" {
			return nil, fmt.Errorf("A RetroArch le falta el emulador de %s. En Ajustes, Este ordenador, se instala con un toque.", nombreSistema[sistema])
		}
		args = append(append([]string{"-f", "-L", n}, deImagen...), ruta)
	default:
		return nil, fmt.Errorf("No sé abrir juegos con %s.", e.Nombre)
	}
	o := exec.Command(x, args...)
	o.Dir = e.Exe
	return o, nil
}

// faltaBios: PlayStation y PlayStation 2 necesitan la suya, que pone el usuario
func faltaBios(e *Emulador, sistema string) error {
	if sistema == "ps3" {
		if conFirmware(e) {
			return nil
		}
		return errors.New("Falta el firmware de PlayStation 3. Descarga PS3UPDAT.PUP de la web de PlayStation, déjalo en la carpeta de juegos y, en Ajustes, Este ordenador, toca «Buscar la BIOS».")
	}
	if sistema == "switch" {
		switch faltaSwitch(e) {
		case "claves":
			return errors.New("Faltan las claves de tu Switch (prod.keys). Déjalas en la carpeta de juegos, dentro de «Switch», y en Ajustes, Este ordenador, toca «Buscar las claves».")
		case "firmware":
			return errors.New("Falta el firmware de tu Switch. Déjalo en la carpeta de juegos, dentro de «Switch», y en Ajustes, Este ordenador, toca «Buscar las claves».")
		}
		return nil
	}
	d := carpetaBios(e)
	if d == "" || sistema == "gc" || sistema == "wii" || sistema == "n64" {
		return nil
	}
	es, _ := os.ReadDir(d)
	for _, f := range es {
		i, err := f.Info()
		if err != nil || f.IsDir() {
			continue
		}
		if (sistema == "ps2" && i.Size() >= 4<<20 && i.Size() <= 9<<20) || (sistema == "psx" && i.Size() == 512<<10) {
			return nil
		}
	}
	return fmt.Errorf("Falta la BIOS de %s. En Ajustes, Este ordenador, se elige el fichero.", nombreSistema[sistema])
}

func carpetaBios(e *Emulador) string {
	switch e.Clave {
	case "pcsx2":
		if v := leerIni(filepath.Join(e.Datos, "inis", "PCSX2.ini"))["Folders/Bios"]; v != "" {
			return resolver(e.Datos, v)
		}
		return filepath.Join(e.Datos, "bios")
	case "duckstation":
		return filepath.Join(e.Datos, "bios")
	case "retroarch":
		if v := leerIni(filepath.Join(e.Datos, "retroarch.cfg"))["/system_directory"]; v != "" && v != "default" {
			return resolver(e.Datos, v)
		}
		return filepath.Join(e.Datos, "system")
	}
	return ""
}

/* ---- Lo jugado ---- */

var cerrojoJugadas sync.Mutex

// apuntar guarda el rato en un fichero hasta que la página dice que ya lo tiene, aunque esté cerrada
func apuntar(j Jugada) error {
	cerrojoJugadas.Lock()
	defer cerrojoJugadas.Unlock()
	var l []Jugada
	leerJSON("jugadas.json", &l)
	return guardarJSON("jugadas.json", append(l, j))
}

func jugadas() []Jugada {
	cerrojoJugadas.Lock()
	defer cerrojoJugadas.Unlock()
	l := []Jugada{}
	leerJSON("jugadas.json", &l)
	return l
}

func jugadasApuntadas(inicios []int64) error {
	cerrojoJugadas.Lock()
	defer cerrojoJugadas.Unlock()
	var l []Jugada
	leerJSON("jugadas.json", &l)
	return guardarJSON("jugadas.json", slices.DeleteFunc(l, func(j Jugada) bool { return slices.Contains(inicios, j.Inicio) }))
}

/* ---- La biblioteca: horas, notas, diario, plan y lista de juegos ---- */

const (
	// dentroBiblioteca: en el paquete que va y viene con el iPhone
	dentroBiblioteca = "biblioteca.puchicopia"
	maxBiblioteca    = 200 << 20
)

// guardarBiblioteca: lo que da la página para que vaya al iPhone. La firma dice si ha cambiado algo
func guardarBiblioteca(r io.Reader, firma string) error {
	b, err := io.ReadAll(io.LimitReader(r, maxBiblioteca+1))
	if err != nil {
		return err
	}
	if len(b) > maxBiblioteca || len(b) < 24 || string(b[len(b)-8:]) != "PUCHIFIN" {
		return errors.New("No es la biblioteca de la app.")
	}
	if err := escribir(filepath.Join(carpetaPropia(), dentroBiblioteca), b); err != nil {
		return err
	}
	return escribir(filepath.Join(carpetaPropia(), dentroBiblioteca+".firma"), []byte(firma))
}

// bibliotecaDeAqui y su firma, o nada si la página aún no la ha dado
func bibliotecaDeAqui() ([]byte, string) {
	f, err := os.ReadFile(filepath.Join(carpetaPropia(), dentroBiblioteca+".firma"))
	if err != nil {
		return nil, ""
	}
	b, err := os.ReadFile(filepath.Join(carpetaPropia(), dentroBiblioteca))
	if err != nil {
		return nil, ""
	}
	return b, string(f)
}

// bibliotecaDelIPhone: la del último fichero que dejó el iPhone, si no es la que la página ya tiene
func (p *Programa) bibliotecaDelIPhone(yaTiene string) (nombre string, b []byte, err error) {
	if nombre = p.ultimoDelIPhone(); nombre == "" || nombre == yaTiene {
		return "", nil, nil
	}
	z, err := leerConTope(filepath.Join(carpetaPartidas(p.c), nombre), 40*time.Second)
	if err != nil {
		return "", nil, err
	}
	b, err = deDentro(z, dentroBiblioteca)
	return nombre, b, err
}
