// Lo que pide la página de la app
package main

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"
)

// deLaApp atiende lo de la app, y dice si era suyo
func (s *servidor) deLaApp(w http.ResponseWriter, r *http.Request) bool {
	que, si := strings.CutPrefix(r.URL.Path, "/app-api/")
	if !si {
		return false
	}
	s.pulso.Store(time.Now().UnixMilli())
	mal := func(err error) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(400)
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
	}
	// Los que mueven ficheros, sin pasar por JSON
	switch que {
	case "biblioteca":
		if err := guardarBiblioteca(r.Body, r.URL.Query().Get("firma")); err != nil {
			mal(err)
			return true
		}
		// Con un juego abierto se lleva al cerrarlo
		if !jugando() {
			lleva := func() {
				s.hacer("Guardando tu biblioteca", func(p *Programa) {
					if _, _, err := p.llevar(listaProcesos); err != nil {
						anotar("Sin llevar: %v", err)
					}
				})
			}
			// Al sincronizar se espera: lo que se sube justo después tiene que ser esto y no lo anterior
			if r.URL.Query().Get("espera") != "" {
				lleva()
			} else {
				go lleva()
			}
		}
		w.Write([]byte("{}"))
		return true
	case "biblioteca-iphone":
		var n string
		var b []byte
		var err error
		s.hacer("Mirando lo nuevo del iPhone", func(p *Programa) {
			defer s.cambios.Add(-1)
			n, b, err = p.bibliotecaDelIPhone(r.URL.Query().Get("tiene"))
		})
		if err != nil {
			mal(err)
			return true
		}
		w.Header().Set("X-Nombre", url.PathEscape(n))
		w.Write(b)
		return true
	case "paquete":
		if err := s.recibir(io.LimitReader(r.Body, 512<<20)); err != nil {
			mal(err)
			return true
		}
		w.Write([]byte("{}"))
		return true
	case "paquete-mio":
		d := carpetaPartidas(leerConfig())
		var n string
		var b []byte
		var err error
		// Detrás de lo que se esté escribiendo
		s.hacer("Preparando lo que se sincroniza", func(*Programa) {
			defer s.cambios.Add(-1)
			if n = elUltimo(d, deWindows); n != "" {
				b, err = leerConTope(filepath.Join(d, n), 40*time.Second)
			}
		})
		if n == "" {
			return true
		}
		if err != nil {
			mal(err)
			return true
		}
		w.Header().Set("X-Nombre", url.PathEscape(n))
		w.Write(b)
		return true
	case "leer-copia":
		f, err := abrirCopiaApp(leerConfig(), r.URL.Query().Get("nombre"))
		if err != nil {
			mal(err)
			return true
		}
		defer f.Close()
		io.Copy(w, f)
		return true
	}
	cuerpo, _ := io.ReadAll(io.LimitReader(r.Body, 8<<20))
	a, err := s.accionApp(que, cuerpo)
	if err != nil {
		mal(err)
		return true
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(a)
	return true
}

// Consola: una de las que se juegan en el ordenador, con su emulador
type Consola struct {
	Sistema  string `json:"sistema"`
	Emulador string `json:"emulador"`
	Listo    bool   `json:"listo"`
	// Falta: «emulador», «nucleo», «tarjeta» o «bios»
	Falta string `json:"falta,omitempty"`
	Clave string `json:"clave,omitempty"`
	// Otro: el segundo emulador de una consola, que se elige por juego
	Otro string `json:"otro,omitempty"`
}

func (s *servidor) accionApp(que string, cuerpo []byte) (res any, err error) {
	var q struct {
		pedido
		Juegos  []JuegoApp `json:"juegos"`
		Inicios []int64    `json:"inicios"`
		Clave   string     `json:"clave"`
		Todo    bool       `json:"todo"`
		Texto   string     `json:"texto"`
		Ruta    string     `json:"ruta"`
		Nombre  string     `json:"nombre"`
		Que     string     `json:"que"`
	}
	if len(cuerpo) > 0 {
		if err := json.Unmarshal(cuerpo, &q); err != nil {
			return nil, err
		}
	}
	hecho := map[string]bool{"bien": true}
	switch que {
	case "jugar":
		return hecho, s.jugar(q.pedido)
	case "accion":
		// Lo que se toca en el menú, con el juego abierto
		return hecho, s.deMenu(q.Que, q.pedido)
	case "parar":
		if m := marcha(); m != nil && m.Fase == "jugando" {
			return hecho, s.deMenu("cerrar", q.pedido)
		}
		pararJuego()
		return hecho, nil
	case "marcha":
		m := marcha()
		if m != nil && m.Fase == "jugando" {
			u := ultimoXinput()
			delJuego.Lock()
			m.Cerrando = delJuego.cerrando && delJuego.queriendo
			m.OtroMando = delJuego.xinput >= 0 && u >= 0 && u != delJuego.xinput
			delJuego.Unlock()
		}
		r := map[string]any{"marcha": m, "jugadas": jugadas(), "que": s.que.Load()}
		if f := filepath.Join(carpetaPropia(), sinActualizar); hay(f) {
			b, _ := os.ReadFile(f)
			os.Remove(f)
			r["sinActualizar"] = string(b)
		}
		return r, nil
	case "apuntadas":
		return hecho, jugadasApuntadas(q.Inicios)
	case "disco":
		// Qué versión es, para buscar sus trucos, y si ya tiene un pack
		d, e := s.discoDelJuego(&q.Juego)
		t := carpetaTexturas(e, d)
		return map[string]any{"serie": d.Serie, "suma": d.Suma, "texturas": t != "" && esCarpeta(t)}, nil
	case "packs":
		return map[string]any{"packs": packs(leerConfig()), "carpeta": filepath.Join(carpetaJuegos(leerConfig()), "Texturas")}, nil
	case "sitios":
		// «aqui», «icloud» o nada, de cada juego
		r := map[string]string{}
		for i := range q.Juegos {
			if h := hallar(&q.Juegos[i]); h != nil && h.EnNube {
				r[q.Juegos[i].ID] = "icloud"
			} else if h != nil {
				r[q.Juegos[i].ID] = "aqui"
			}
		}
		return r, nil
	case "nuevos":
		olvidarRoms()
		return juegosNuevos(leerConfig(), q.Juegos), nil
	case "identificar":
		if !slices.ContainsFunc(juegosNuevos(leerConfig(), nil), func(n Nuevo) bool { return n.Ruta == q.Ruta }) {
			return nil, errors.New("Ese juego ya no está en la carpeta.")
		}
		id, err := identificar(q.Ruta)
		return map[string]string{"id": id}, err
	case "liberar":
		if jugando() {
			return nil, errors.New("Cierra antes el juego.")
		}
		return hecho, liberar(leerConfig(), &q.Juego)
	case "recomendado":
		return recomendado(leerConfig(), &q.Juego), nil
	case "olvidar-aprendido":
		return hecho, olvidarAprendido(q.Juego.ID)
	case "recomendados":
		if !slices.Contains([]string{"imagen", "sin-imagen", "pantalla", "sin-pantalla"}, q.Clave) {
			return nil, errors.New("No sé hacer eso.")
		}
		s.hacer("", func(p *Programa) {
			switch q.Clave {
			case "imagen", "sin-imagen":
				p.c.SinRecomendados = q.Clave == "sin-imagen"
			default:
				p.c.SinPantalla = q.Clave == "sin-pantalla"
			}
			err = guardarJSON("ajustes.json", p.c)
		})
		return hecho, err
	case "energia":
		if !slices.Contains([]string{"suspender", "apagar", "reiniciar"}, q.Clave) {
			return nil, errors.New("No sé hacer eso.")
		}
		if jugando() {
			return nil, errors.New("Cierra antes el juego.")
		}
		// Detrás de lo que esté guardando
		s.hacer("Guardando", func(p *Programa) { err = ponerEnergia(q.Clave) })
		return hecho, err
	case "otra-ventana":
		if jugando() {
			return nil, errors.New("Cierra antes el juego.")
		}
		if q.Clave != "" {
			if !slices.Contains([]string{"auto", "normal", "grande"}, q.Clave) {
				return nil, errors.New("No sé hacer eso.")
			}
			s.hacer("", func(p *Programa) {
				p.c.Tamano = strings.TrimPrefix(q.Clave, "auto")
				err = guardarJSON("ajustes.json", p.c)
			})
			if err != nil {
				return nil, err
			}
		}
		// Edge no cambia de tamaño con otra ventana suya abierta: se espera a que la página cierre la de antes
		go func() {
			time.Sleep(2500 * time.Millisecond)
			if err := s.ventana(); err != nil {
				anotar("Sin abrir otra ventana: %v", err)
			}
		}()
		return hecho, nil
	case "copias":
		return copiasApp(leerConfig()), nil
	case "version-nueva":
		v, err := versionPublicada()
		if err != nil {
			return nil, err
		}
		return map[string]any{"version": v.Version, "hay": masNueva(v.Version, version)}, nil
	case "actualizar":
		if jugando() {
			return nil, errors.New("Cierra antes el juego.")
		}
		f, err := bajarVersion()
		if err != nil {
			return nil, err
		}
		anotar("Actualizando desde la %s", version)
		if err := lanzar(f, "actualizar"); err != nil {
			return nil, err
		}
		time.AfterFunc(time.Second, s.acabar)
		return hecho, nil
	case "mando-wii":
		return emparejarWii(q.Clave)
	case "ver-carpeta":
		return verCarpeta(q.Ruta)
	}
	nombres := map[string]string{"poner-pack": "Poniendo las texturas", "quitar-pack": "Quitando las texturas", "poner": "Instalando el emulador", "poner-visual": "Instalando lo de Microsoft", "versiones": "Mirando si hay versiones nuevas", "al-dia": "Actualizando el emulador", "volver-version": "Volviendo a la versión de antes", "enviar": "Preparando lo que se envía"}
	s.hacer(nombres[que], func(p *Programa) {
		switch que {
		case "consolas":
			defer s.cambios.Add(-1)
			l := []Consola{}
			for _, x := range []string{"ps2", "gc", "wii", "wiiu", "x360", "ps3", "switch", "eden", "psx", "n64"} {
				k := Consola{Sistema: x}
				e := deSistema(p.es, p.c, x)
				if x == "switch" && p.emulador("ryujinx") != nil {
					e = p.emulador("ryujinx")
				}
				if x == "eden" {
					// El otro de la Switch, para los juegos que no vayan bien con el primero
					x, e = "switch", p.emulador("eden")
					k = Consola{Sistema: x, Otro: "eden"}
				}
				switch {
				case e == nil || e.Exe == "":
					k.Falta = "emulador"
				case e.Clave == "retroarch" && nucleoDe(e, x) == "":
					k.Emulador, k.Falta = e.Nombre, "nucleo"
				case e.destino != nil && e.destino.Problema() != "" && (e.Clave == "dolphin" || e.Clave == "pcsx2" && hay(filepath.Join(e.Datos, "inis", "PCSX2.ini"))):
					// Uno que ya tenía el usuario, con las partidas de todos los juegos en un solo fichero
					k.Emulador, k.Falta, k.Clave = e.Nombre, "tarjeta", e.Clave
				case faltaBios(e, x) != nil:
					k.Emulador, k.Falta = e.Nombre, "bios"
				default:
					k.Emulador, k.Listo = e.Nombre, true
				}
				l = append(l, k)
			}
			res = map[string]any{"consolas": l, "icloud": carpetaICloud(p.c) != "", "juegos": carpetaJuegos(p.c), "instalado": instalado(), "version": version, "tamano": cmp.Or(p.c.Tamano, "auto"), "recomendados": !p.c.SinRecomendados, "pantalla": !p.c.SinPantalla, "visual": !faltaVisual(), "puestos": p.versiones(false)}
		case "poner":
			c, ok := deCada[q.Clave]
			if q.Clave == "eden" {
				c, ok = "eden", true
			}
			if !ok {
				err = errors.New("No sé qué emulador poner.")
				return
			}
			err, res = p.ponerEmulador(c), hecho
			if err != nil {
				anotar("Emulador sin poner (%s): %v", c, err)
			}
		case "poner-visual":
			err, res = ponerVisual(), hecho
		case "versiones":
			defer s.cambios.Add(-1)
			res = p.versiones(true)
		case "al-dia", "volver-version":
			if jugando() {
				err = errors.New("Cierra antes el juego.")
				return
			}
			if res = hecho; que == "al-dia" {
				err = p.actualizarEmulador(q.Clave)
			} else {
				err = p.volverEmulador(q.Clave)
			}
			if err != nil {
				anotar("%s, %s: %v", que, q.Clave, err)
			}
		case "poner-pack", "quitar-pack":
			c := ""
			if h := hallar(&q.Juego); h != nil && !h.EnNube {
				c = h.Ruta
			}
			e := deSistema(p.es, p.c, q.Juego.Sistema)
			if e == nil {
				err = errors.New("Falta el emulador de esa consola.")
				return
			}
			d := carpetaTexturas(e, identificarDisco(&q.Juego, c))
			if res = hecho; que == "poner-pack" {
				err = ponerPack(q.Ruta, d)
			} else if d != "" {
				err = os.RemoveAll(d)
			}
		case "anteriores":
			defer s.cambios.Add(-1)
			res = p.anteriores(&q.Juego)
		case "volver-partida":
			if jugando() {
				err = errors.New("Cierra antes el juego.")
				return
			}
			err, res = p.volverPartida(&q.Juego, q.Nombre, listaProcesos), hecho
		case "bios-halladas":
			defer s.cambios.Add(-1)
			res = biosHalladas(p.c, q.Clave)
		case "usar-carpeta":
			if !esCarpeta(q.Ruta) {
				err = errors.New("Esa carpeta ya no está.")
				return
			}
			switch q.Clave {
			case "icloud":
				p.c.ICloud = q.Ruta
			case "juegos":
				p.c.CarpetasJuegos = append([]string{q.Ruta}, slices.DeleteFunc(p.c.CarpetasJuegos, func(x string) bool { return x == q.Ruta })...)
			}
			olvidarRoms()
			err, res = guardarJSON("ajustes.json", p.c), hecho
		case "bios":
			e := deSistema(p.es, p.c, q.Clave)
			if q.Clave == "ps3" && e != nil && slices.Contains(biosHalladas(p.c, q.Clave), q.Ruta) {
				if err, res = bajar(q.Ruta, func(float64) bool { return true }), hecho; err == nil {
					err = ponerFirmware(e, q.Ruta)
				}
				return
			}
			if q.Clave == "switch" && e != nil {
				res = hecho
				for _, e := range p.es {
					if e.Exe != "" && slices.Contains(e.Sistemas, "switch") {
						err = errors.Join(err, ponerSwitch(p.c, e))
					}
				}
				return
			}
			if e == nil || carpetaBios(e) == "" {
				err = errors.New("Pon antes el emulador.")
				return
			}
			f := q.Ruta
			if !slices.Contains(biosHalladas(p.c, q.Clave), f) {
				err = errors.New("Esa BIOS ya no está donde estaba.")
				return
			}
			var b []byte
			if b, err = os.ReadFile(f); err != nil {
				return
			}
			if err = escribir(filepath.Join(carpetaBios(e), filepath.Base(f)), b); err == nil {
				err, res = faltaBios(e, q.Clave), hecho
			}
		case "enviar":
			var j *JuegoApp
			if q.Juego.ID != "" {
				j = &q.Juego
			}
			res, err = p.paraEnviar(j, q.Todo, q.Texto)
		default:
			err = errors.New("No sé hacer eso.")
		}
	})
	return
}

// topeRecibir: la app espera 25 segundos a que se pueda jugar
var topeRecibir = 10 * time.Second

// recibir deja un paquete del iPhone que ha llegado por Google Drive en la carpeta de siempre, con la fecha en la que se hizo
func (s *servidor) recibir(r io.Reader) error {
	b, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	ind, _, err := leerPaquete(b)
	if err != nil {
		return err
	}
	if ind.Origen != "iphone" || ind.Creado <= 0 {
		return errors.New("No es un fichero de partidas del iPhone.")
	}
	n := delIPhone + time.UnixMilli(ind.Creado).Format(formaFecha) + ".zip"
	s.hacer("Recibiendo lo del iPhone", func(p *Programa) {
		defer s.cambios.Add(-1)
		d := carpetaPartidas(p.c)
		if hay(filepath.Join(d, n)) {
			return
		}
		// El último por el nombre es el que vale, y la hora de aquí puede haber vuelto atrás: uno más nuevo va siempre detrás
		if u := elUltimo(d, delIPhone); u >= n {
			// Sin saber cuál es más nuevo no se pone ninguno por delante: se vuelve a mirar la próxima vez
			var ya []byte
			if ya, err = leerConTope(filepath.Join(d, u), topeRecibir); err != nil {
				return
			}
			if ult, _, mal := leerPaquete(ya); mal == nil && ult.Creado == ind.Creado {
				return
			} else if mal != nil || ult.Creado < ind.Creado {
				n = siguienteNombre(d, delIPhone, time.UnixMilli(ind.Creado))
			}
		}
		if err = escribir(filepath.Join(d, n), b); err == nil {
			anotar("Recibido del iPhone por Google Drive, %d KB", len(b)/1024)
			limpiarViejos(d, delIPhone, maxEnvios)
		}
	})
	return err
}

/* ---- Elegir sin la ventana de Windows, que pide ratón ---- */

type carpetaVista struct {
	Nombre string `json:"nombre"`
	Ruta   string `json:"ruta"`
}

func verCarpeta(ruta string) (any, error) {
	l := []carpetaVista{}
	if ruta == "" {
		for _, u := range unidades() {
			l = append(l, carpetaVista{u, u})
		}
		c := leerConfig()
		for _, x := range []struct{ n, r string }{{"iCloud Drive", carpetaICloud(c)}, {"Carpeta de usuario", env("USERPROFILE")}, {"Descargas", filepath.Join(env("USERPROFILE"), "Downloads")}} {
			if esCarpeta(x.r) {
				l = append(l, carpetaVista{x.n, x.r})
			}
		}
		return map[string]any{"ruta": "", "arriba": "", "carpetas": l}, nil
	}
	es, err := os.ReadDir(ruta)
	if err != nil {
		return nil, errors.New("Esa carpeta no se puede abrir.")
	}
	for _, e := range es {
		if n := e.Name(); e.IsDir() && !strings.HasPrefix(n, ".") && !strings.HasPrefix(n, "$") {
			l = append(l, carpetaVista{n, filepath.Join(ruta, n)})
		}
	}
	arriba := filepath.Dir(ruta)
	if arriba == ruta {
		arriba = ""
	}
	return map[string]any{"ruta": ruta, "arriba": arriba, "carpetas": l}, nil
}

// biosHalladas: las de una consola que haya en la carpeta de juegos o en iCloud Drive, reconocidas por su tamaño y por lo que llevan dentro
func biosHalladas(c *Config, sistema string) []string {
	que := map[string]struct {
		tam   int64
		marca string
	}{"ps2": {4 << 20, "ROMDIR"}, "psx": {512 << 10, "Sony Computer Entertainment"}, "ps3": {-1, ""}}[sistema]
	r := []string{}
	if sistema == "switch" {
		claves, firmware := deSwitchHallado(c)
		return append(append(r, claves...), firmware...)
	}
	if que.tam == 0 {
		return r
	}
	// Con iCloud sin contestar no se sigue esperando fichero a fichero
	sinNube := false
	for _, raiz := range []string{carpetaJuegos(c), carpetaICloud(c), filepath.Join(env("USERPROFILE"), "Downloads")} {
		if raiz == "" {
			continue
		}
		vistos := 0
		filepath.WalkDir(raiz, func(p string, e os.DirEntry, err error) error {
			if vistos++; err != nil || vistos > 50000 {
				return filepath.SkipDir
			}
			if e.IsDir() {
				if strings.Count(strings.TrimPrefix(p, raiz), string(filepath.Separator)) > 5 {
					return filepath.SkipDir
				}
				return nil
			}
			if sistema == "ps3" {
				if strings.EqualFold(e.Name(), "PS3UPDAT.PUP") && !slices.Contains(r, p) {
					r = append(r, p)
				}
				return nil
			}
			i, err := e.Info()
			if err != nil || i.Size() != que.tam || slices.Contains(r, p) {
				return nil
			}
			// Un juego pequeño puede pesar lo mismo, y mirarlo lo bajaría de iCloud
			nube := enNube(p)
			if !slices.Contains([]string{".bin", ".rom", ".bios", ""}, strings.ToLower(filepath.Ext(p))) || (nube && sinNube) {
				return nil
			}
			b, err := leerConTope(p, 20*time.Second)
			if err == nil && strings.Contains(string(b), que.marca) {
				r = append(r, p)
			}
			sinNube = sinNube || (nube && err != nil)
			return nil
		})
	}
	return r
}

/* ---- Las copias de toda la app que guarda el iPhone ---- */

// CopiaApp es un fichero .puchicopia de iCloud Drive
type CopiaApp struct {
	Nombre string `json:"nombre"`
	Tam    int64  `json:"tam"`
	Fecha  int64  `json:"fecha"`
	ruta   string
}

func copiasApp(c *Config) []CopiaApp {
	r := []CopiaApp{}
	raiz := carpetaICloud(c)
	if raiz == "" {
		return r
	}
	filepath.WalkDir(raiz, func(p string, e os.DirEntry, err error) error {
		if err != nil {
			return filepath.SkipDir
		}
		if e.IsDir() {
			if n := strings.Count(strings.TrimPrefix(p, raiz), string(filepath.Separator)); n > 4 {
				return filepath.SkipDir
			}
			return nil
		}
		if strings.EqualFold(filepath.Ext(p), ".puchicopia") {
			if i, err := e.Info(); err == nil {
				r = append(r, CopiaApp{e.Name(), i.Size(), i.ModTime().UnixMilli(), p})
			}
		}
		return nil
	})
	// El nombre lleva la fecha y la hora
	sort.Slice(r, func(a, b int) bool { return r[a].Nombre > r[b].Nombre })
	return r
}

func abrirCopiaApp(c *Config, nombre string) (*os.File, error) {
	l := copiasApp(c)
	i := slices.IndexFunc(l, func(x CopiaApp) bool { return x.Nombre == nombre })
	if i < 0 {
		return nil, fmt.Errorf("Esa copia ya no está en iCloud Drive.")
	}
	return os.Open(l[i].ruta)
}

func (s *servidor) discoDelJuego(j *JuegoApp) (d Disco, e *Emulador) {
	c := leerConfig()
	ruta := ""
	if h := hallar(j); h != nil && !h.EnNube && !h.Zip {
		ruta = h.Ruta
	}
	if e = deSistema(buscarEmuladores(c), c, j.Sistema); e == nil {
		e = &Emulador{}
	}
	return identificarDisco(j, ruta), e
}
