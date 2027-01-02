// La pantalla del programa y el trabajo en segundo plano, en un solo proceso
package main

import (
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

//go:embed web/index.html web/icono.png
var web embed.FS

type enMarcha struct {
	Puerto  int    `json:"puerto"`
	Clave   string `json:"clave"`
	Version string `json:"version"`
	// Producto: PuchiSincro o PuchiEmulator. Vacío, un PuchiSincro de antes
	Producto string `json:"producto,omitempty"`
}

func (m *enMarcha) url(r string) string { return fmt.Sprintf("http://127.0.0.1:%d/%s", m.Puerto, r) }

func (m *enMarcha) pedir(que string) error {
	q, _ := http.NewRequest("POST", m.url("api/"+que), strings.NewReader("{}"))
	q.Header.Set("X-Clave", m.Clave)
	r, err := (&http.Client{Timeout: 5 * time.Second}).Do(q)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		// Lo que dice el otro: con un juego abierto no se va
		var x struct {
			Error string `json:"error"`
		}
		if json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&x) == nil && x.Error != "" {
			return errors.New(x.Error)
		}
		return errors.New(r.Status)
	}
	return nil
}

func servidorEnMarcha() *enMarcha {
	m := &enMarcha{}
	b, err := os.ReadFile(filepath.Join(carpetaPropia(), "en-marcha.json"))
	if err != nil || json.Unmarshal(b, m) != nil || m.pedir("pulso") != nil {
		return nil
	}
	return m
}

type servidor struct {
	enMarcha
	// trabajo: una sola cosa a la vez
	trabajo sync.Mutex
	que     atomic.Value
	cambios atomic.Int64
	pulso   atomic.Int64
	fin     chan struct{}
	cerrar  sync.Once
}

// acabar quita la ficha lo primero: desde ahí, otro programa ya sabe que este se va
func (s *servidor) acabar() {
	s.cerrar.Do(func() {
		s.quitarFicha()
		close(s.fin)
	})
}

func (s *servidor) quitarFicha() {
	// Al instalar, el programa instalado puede haber puesto ya la suya
	ficha := filepath.Join(carpetaPropia(), "en-marcha.json")
	m := &enMarcha{}
	if b, err := os.ReadFile(ficha); err == nil && json.Unmarshal(b, m) == nil && m.Clave == s.Clave {
		os.Remove(ficha)
	}
}

// conJuego: el programa no se va con un juego abierto, que se quedaría sin menú y sin guardar lo jugado
const conJuego = "Cierra antes el juego que tienes abierto."

func servir(conVentana bool) error {
	donde := "127.0.0.1:0"
	if laApp != nil && env("PUCHI_PUERTO") == "" {
		donde = fmt.Sprintf("127.0.0.1:%d", puertoApp)
	}
	l, err := net.Listen("tcp", donde)
	if err != nil {
		return err
	}
	a := make([]byte, 16)
	rand.Read(a)
	s := &servidor{enMarcha: enMarcha{Puerto: l.Addr().(*net.TCPAddr).Port, Clave: hex.EncodeToString(a), Version: version, Producto: producto}, fin: make(chan struct{})}
	s.que.Store("")
	s.pulso.Store(time.Now().UnixMilli())
	if err := guardarJSON("en-marcha.json", s.enMarcha); err != nil {
		return err
	}
	defer s.quitarFicha()
	// Al quitar o cambiar el programa con el menú abierto, el juego sigue
	defer seguirJuego()
	h := &http.Server{Handler: s, ReadHeaderTimeout: 10 * time.Second}
	go h.Serve(l)
	anotar("En marcha, versión %s", version)
	if conVentana {
		if err := s.ventana(); err != nil {
			return err
		}
	}
	if instalado() {
		os.Remove(rutaInstalado() + ".viejo")
		os.Remove(filepath.Join(carpetaPropia(), producto+"-nuevo.exe"))
		quitarSdlViejas()
	}
	seguirElDeAntes()
	// Si el ordenador se apagó con un juego abierto, sus ajustes de siempre. Con el emulador abierto, no: los escribe él al cerrarse
	if procesos, err := listaProcesos(); err == nil && !slices.ContainsFunc(definiciones, func(d definicion) bool {
		return slices.ContainsFunc(d.exes, func(x string) bool { return procesos[x] })
	}) {
		volverImagen()
	}
	volverRendimiento()
	if err := terminarCambio(); err != nil {
		anotar("Un emulador a medio cambiar: %v", err)
	}
	recordarExes()
	// Adelantado: lo primero que se pida ya sabe dónde está cada emulador
	go func() { buscarEmuladores(leerConfig()) }()
	abrirApp = func() { s.ventana() }
	if laApp != nil {
		go seguirMandos(s.fin, func() bool { return time.Since(time.UnixMilli(s.pulso.Load())) < 150*time.Second })
	}
	vigia := make(chan struct{})
	go func() {
		s.vigilar()
		close(vigia)
	}()
	<-s.fin
	<-vigia
	// Lo que esté a medias, que acabe
	s.trabajo.Lock()
	time.Sleep(200 * time.Millisecond)
	return h.Close()
}

/* ---- En segundo plano ---- */

// automatico: el programa instalado, si no se ha desactivado
func (s *servidor) automatico(c *Config) bool {
	return !c.SinAutomatico && (instalado() || env("PUCHI_AUTOMATICO") != "")
}

var pausa = 10 * time.Second

func (s *servidor) vigilar() {
	antes := map[string]bool{}
	revisada := time.Time{}
	// Lo jugado justo antes de apagar el ordenador se lleva ahora
	pendiente := time.Now()
	probado, reintento := "", time.Time{}
	for {
		select {
		case <-s.fin:
			return
		case <-time.After(pausa):
		}
		c := leerConfig()
		// Con un juego delante, Edge casi para la página
		sinVentana := time.Since(time.UnixMilli(s.pulso.Load())) > 150*time.Second && !jugando()
		if !s.automatico(c) {
			if sinVentana {
				s.acabar()
				return
			}
			continue
		}
		procesos, err := listaProcesos()
		if err != nil {
			continue
		}
		abiertos := map[string]bool{}
		for _, d := range definiciones {
			if slices.ContainsFunc(d.exes, func(x string) bool { return procesos[x] }) {
				abiertos[d.clave] = true
			}
		}
		for k := range antes {
			if !abiertos[k] {
				// Un emulador que se cierra: lo que ha guardado se lleva en la siguiente vuelta, ya escrito del todo
				pendiente = time.Now()
				probado = ""
			}
		}
		antes = abiertos
		if len(abiertos) == 0 && !jugando() && hay(propio(sinVolver)) {
			// El programa se cayó con un juego abierto y hasta ahora no se ha cerrado: sus ajustes de siempre
			s.hacer("", func(*Programa) {
				if !jugando() {
					volverImagen()
				}
			})
		}
		// Con otro emulador abierto se espera: su partida puede estar a medio escribir
		if !pendiente.IsZero() && len(abiertos) == 0 && !jugando() && time.Since(pendiente) >= pausa/2 {
			pendiente = time.Time{}
			s.hacer("Guardando lo que has jugado", func(p *Programa) {
				if _, _, err := p.llevar(listaProcesos); err != nil {
					anotar("Sin llevar: %v", err)
				}
				if _, err := p.copiarTodo(); err != nil {
					anotar("Sin copia de seguridad: %v", err)
				}
			})
		}
		e := leerEstado()
		n := (&Programa{c: c, e: e}).ultimoDelIPhone()
		// Con un juego a medias, tampoco si su emulador está cerrado un momento, para abrirse otra vez con otra imagen: seguiría desde la
		// partida de antes y la guardaría encima de la que se acaba de poner (v0.232.0)
		if n != "" && !jugando() && n != e.UltimoIPhone && n != e.Fallido && (n != probado || time.Now().After(reintento)) {
			probado, reintento = n, time.Now().Add(5*time.Minute)
			s.hacer("Trayendo las partidas del iPhone", func(p *Programa) {
				m, err := p.mirar()
				if err != nil {
					anotar("Sin traer: %v", err)
					return
				}
				r, err := p.traer(m, nil, listaProcesos)
				if err != nil {
					anotar("Sin traer: %v", err)
					return
				}
				if aviso := m.Fichero + strings.Join(r.Choques, "|"); len(r.Choques) > 0 && aviso != p.e.Avisado && len(abiertos) == 0 {
					p.e.Avisado = aviso
					p.guardar()
					// En la app se elige al abrir el juego
					if laApp == nil {
						s.ventana()
					}
				}
			})
		}
		if len(abiertos) == 0 && time.Since(time.UnixMilli(e.FechaRevision)) > 24*time.Hour && time.Since(revisada) > time.Hour {
			revisada = time.Now()
			s.hacer("Haciendo la copia de seguridad", func(p *Programa) {
				if _, err := p.copiarTodo(); err != nil {
					anotar("Sin copia de seguridad: %v", err)
				}
			})
		}
	}
}

func (s *servidor) ventana() error {
	if laApp != nil {
		return abrirVentanaApp(s.url("?c=" + s.Clave))
	}
	return abrirVentana(s.url("?c=" + s.Clave))
}

func (s *servidor) hacer(que string, f func(p *Programa)) {
	s.trabajo.Lock()
	defer s.trabajo.Unlock()
	s.que.Store(que)
	defer func() {
		s.que.Store("")
		s.cambios.Add(1)
	}()
	f(abrirPrograma())
}

/* ---- La pantalla ---- */

type vistaEmulador struct {
	Clave    string   `json:"clave"`
	Nombre   string   `json:"nombre"`
	Datos    string   `json:"datos"`
	Problema string   `json:"problema,omitempty"`
	Arregla  bool     `json:"arregla,omitempty"`
	Abierto  bool     `json:"abierto"`
	ConPhone bool     `json:"conIPhone"`
	Sistemas []string `json:"sistemas"`
}

type vista struct {
	Version    string          `json:"version"`
	Instalado  bool            `json:"instalado"`
	ICloud     string          `json:"icloud"`
	Automatico bool            `json:"automatico"`
	ConRapidos bool            `json:"conRapidos"`
	Emuladores []vistaEmulador `json:"emuladores"`
	Mirada     *Mirada         `json:"mirada"`
	Error      string          `json:"error,omitempty"`
	Enviado    int64           `json:"enviado"`
	Copia      int64           `json:"copia"`
	Copias     []string        `json:"copias"`
	Deshacer   bool            `json:"deshacer"`
	Cambios    int64           `json:"cambios"`
	Biblioteca int             `json:"biblioteca"`
}

func (s *servidor) vista(p *Programa) vista {
	procesos, _ := listaProcesos()
	v := vista{Version: version, Instalado: instalado() || env("PUCHI_AUTOMATICO") != "", ICloud: carpetaICloud(p.c), Automatico: !p.c.SinAutomatico, ConRapidos: p.c.ConRapidos, Emuladores: []vistaEmulador{}, Copias: p.copias(), Deshacer: ultimaPrevia() != "", Enviado: p.e.FechaEnviado, Copia: p.e.FechaCopia}
	for _, e := range p.es {
		x := vistaEmulador{Clave: e.Clave, Nombre: e.Nombre, Datos: e.Datos, Abierto: abierto(e, procesos), ConPhone: e.destino != nil, Sistemas: e.Sistemas}
		if e.destino != nil {
			x.Problema = e.destino.Problema()
			x.Arregla = x.Problema != "" && (e.Clave == "dolphin" || (e.Clave == "pcsx2" && hay(filepath.Join(e.Datos, "inis", "PCSX2.ini"))))
		}
		v.Emuladores = append(v.Emuladores, x)
	}
	m, err := p.mirar()
	if err != nil {
		v.Error = err.Error()
		m = &Mirada{Filas: []Fila{}}
	}
	v.Mirada = m
	v.Biblioteca = len(p.e.Juegos)
	v.Cambios = s.cambios.Load()
	return v
}

func (s *servidor) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Solo esta máquina y con la clave: una página de internet no puede pedir nada
	if r.Host != fmt.Sprintf("127.0.0.1:%d", s.Puerto) {
		http.Error(w, "no", 403)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'")
	if r.Method == "GET" {
		if servirApp(w, r) {
			return
		}
		switch r.URL.Path {
		case "/", "/sincro":
			b, _ := web.ReadFile("web/index.html")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(b)
		case "/icono.png":
			b, _ := web.ReadFile("web/icono.png")
			w.Header().Set("Content-Type", "image/png")
			w.Write(b)
		default:
			http.NotFound(w, r)
		}
		return
	}
	if r.Header.Get("X-Clave") != s.Clave {
		http.Error(w, "no", 403)
		return
	}
	if s.deLaApp(w, r) {
		return
	}
	cuerpo, _ := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	a, err := s.accion(strings.TrimPrefix(r.URL.Path, "/api/"), cuerpo)
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		w.WriteHeader(400)
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}
	json.NewEncoder(w).Encode(a)
}

type sincronizado struct {
	Copia    *CopiaHecha `json:"copia"`
	Traido   *Resultado  `json:"traido"`
	Llevadas int         `json:"llevadas"`
	Nuevo    bool        `json:"nuevo"`
	Avisos   []string    `json:"avisos"`
}

func (s *servidor) accion(que string, cuerpo []byte) (res any, err error) {
	var q struct {
		Elegido map[string]string `json:"elegido"`
		Clave   string            `json:"clave"`
		Nombre  string            `json:"nombre"`
		Valor   bool              `json:"valor"`
	}
	json.Unmarshal(cuerpo, &q)
	hecho := map[string]bool{"bien": true}
	switch que {
	case "pulso":
		return map[string]any{"que": s.que.Load(), "cambios": s.cambios.Load()}, nil
	case "ventana":
		// Con la app abierta, su ventana: con dos, el menú del juego podía salir en la otra
		viva := time.Since(time.UnixMilli(s.pulso.Load())) < 150*time.Second || jugando()
		s.pulso.Store(time.Now().UnixMilli())
		if laApp != nil && viva && traerApp(false) {
			return hecho, nil
		}
		return hecho, s.ventana()
	case "sigo":
		// La ventana está abierta
		s.pulso.Store(time.Now().UnixMilli())
		return map[string]any{"que": s.que.Load(), "cambios": s.cambios.Load()}, nil
	case "cerrar":
		if jugando() {
			return nil, errors.New(conJuego)
		}
		s.acabar()
		return hecho, nil
	case "abrir":
		c := leerConfig()
		d := map[string]string{"partidas": carpetaPartidas(c), "copias": carpetaCopias(c), "registro": carpetaPropia()}[q.Clave]
		if d == "" {
			return nil, errors.New("Esa carpeta no está.")
		}
		os.MkdirAll(d, 0o755)
		return hecho, abrirEnExplorador(d)
	}
	nombres := map[string]string{"estado": "", "sincronizar": "Sincronizando", "copiar": "Haciendo la copia de seguridad", "preparar": "Preparando el emulador", "deshacer": "Deshaciendo", "recuperar": "Recuperando", "instalar": "Instalando"}
	s.hacer(nombres[que], func(p *Programa) {
		if que == "estado" || que == "partes" {
			// Mirar no es un cambio
			defer s.cambios.Add(-1)
		}
		switch que {
		case "estado":
			res = s.vista(p)
		case "sincronizar":
			if jugando() {
				err = errors.New("Con un juego abierto no se cambia ninguna partida.")
				return
			}
			res, err = p.sincronizar(q.Elegido, listaProcesos)
		case "copiar":
			res, err = p.copiarTodo()
		case "partes":
			res, err = p.partesDeCopia(q.Nombre)
		case "recuperar":
			var n int
			n, err = p.recuperar(q.Nombre, q.Clave, listaProcesos)
			res = map[string]int{"ficheros": n}
		case "deshacer":
			res, err = p.deshacer(listaProcesos)
		case "preparar":
			e := p.emulador(q.Clave)
			if e == nil || e.destino == nil {
				err = errors.New("Ese emulador no está en el ordenador.")
				return
			}
			// Antes de tocar sus ajustes, copia de todo
			if _, err = p.copiarTodo(); err != nil {
				return
			}
			var cerrado bool
			if cerrado, err = seguroCerrado(e, listaProcesos); err == nil && !cerrado {
				err = fmt.Errorf("Cierra %s antes de prepararlo.", e.Nombre)
			}
			if err != nil {
				return
			}
			err = e.destino.Preparar()
			anotar("Preparado %s: %v", e.Nombre, err)
			res = hecho
		case "ajuste":
			switch q.Clave {
			case "automatico":
				p.c.SinAutomatico = !q.Valor
				if instalado() {
					err = ponerAlInicio(q.Valor)
				}
			case "rapidos":
				p.c.ConRapidos = q.Valor
			}
			if err == nil {
				err = guardarJSON("ajustes.json", p.c)
			}
			res = hecho
		case "carpeta":
			var d string
			d, err = elegirCarpeta(map[string]string{"icloud": "La carpeta de iCloud Drive", "emuladores": "Una carpeta con emuladores", "juegos": "Una carpeta con juegos"}[q.Clave])
			if err != nil || d == "" {
				res = map[string]string{"carpeta": ""}
				return
			}
			switch q.Clave {
			case "icloud":
				p.c.ICloud = d
			case "emuladores":
				p.c.CarpetasEmuladores = append(p.c.CarpetasEmuladores, d)
			case "juegos":
				p.c.CarpetasJuegos = append(p.c.CarpetasJuegos, d)
			}
			err = guardarJSON("ajustes.json", p.c)
			res = map[string]string{"carpeta": d}
		case "instalar":
			if err = instalar(); err == nil && !instalado() {
				// Sigue el instalado, con su propia ventana
				os.Remove(filepath.Join(carpetaPropia(), "en-marcha.json"))
				err = lanzar(rutaInstalado())
				time.AfterFunc(time.Second, s.acabar)
			}
			res = hecho
		case "desinstalar":
			if jugando() {
				err = errors.New(conJuego)
				return
			}
			if err = desinstalarDeWindows(); err != nil {
				return
			}
			time.AfterFunc(time.Second, s.acabar)
			res = hecho
		default:
			err = errors.New("No sé hacer eso.")
		}
	})
	return
}

// sincronizar es el botón: copia de seguridad de todo, traer lo del iPhone y llevar lo de aquí
func (p *Programa) sincronizar(elegido map[string]string, procesos Procesos) (*sincronizado, error) {
	r := &sincronizado{Avisos: []string{}, Traido: &Resultado{}}
	var err error
	if r.Copia, err = p.copiarTodo(); err != nil {
		return nil, err
	}
	if carpetaPartidas(p.c) == "" {
		r.Avisos = append(r.Avisos, "No encuentro iCloud Drive: la copia se ha quedado en el ordenador y no se han pasado partidas con el iPhone.")
		return r, nil
	}
	if m, err := p.mirar(); err != nil {
		r.Avisos = append(r.Avisos, err.Error())
	} else if m.Fichero != "" {
		if r.Traido, err = p.traer(m, elegido, procesos); err != nil {
			return nil, err
		}
	} else {
		r.Avisos = append(r.Avisos, "Aún no hay partidas del iPhone. En la app: Ajustes, Partidas con Windows, «Llevar mis partidas a Windows».")
		return r, nil
	}
	var abiertos *ErrAbiertos
	if r.Llevadas, r.Nuevo, err = p.llevar(procesos); errors.As(err, &abiertos) {
		r.Avisos = append(r.Avisos, err.Error())
	} else if err != nil {
		return nil, err
	}
	if len(p.noLeidas) > 0 {
		r.Avisos = append(r.Avisos, "No se ha podido leer la partida de "+strings.Join(p.noLeidas, ", ")+": no va en el fichero para el iPhone.")
	}
	return r, nil
}
