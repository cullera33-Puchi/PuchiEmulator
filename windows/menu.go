// El menú de la app encima del juego. Select con Start la trae delante; el emulador, al perder el foco, se para solo. Lo que se
// toca llega al emulador por sus atajos de teclado, y lo que no sabe cambiar en marcha se hace
// guardando el momento, cerrándolo y abriéndolo otra vez ahí
package main

import (
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// Teclas que se ponen en cada emulador para mandarle cosas, con su número de Windows
const (
	tGuardar = 0x74 // F5
	tAvance  = 0x75 // F6
	tCargar  = 0x77 // F8
	tMomento = 0x78 // F9, en la ranura 10, que no usa nadie más
)

var delJuego struct {
	sync.Mutex
	e    *Emulador
	o    *exec.Cmd
	otra *pedido // con qué se abre otra vez, si es lo que toca
	// desde: el momento guardado con el que se sigue
	desde string
	// queriendo: lo ha cerrado el usuario en el menú, y no es que el emulador no arranque
	queriendo bool
	// cerrando: ya se le ha pedido. Dos veces, Dolphin lo toma por apagar sin esperar al juego
	cerrando bool
	// xinput: el número del mando de Xbox con el que se abrió, o -1
	xinput int
}

// Dos a la vez se pisarían el momento
var reabriendo sync.Mutex

func elAbierto() (*Emulador, int) {
	delJuego.Lock()
	defer delJuego.Unlock()
	if delJuego.o == nil || delJuego.o.Process == nil {
		return nil, 0
	}
	return delJuego.e, delJuego.o.Process.Pid
}

// vigilarMenu mira el mando mientras dura el juego. Con el menú delante, el mando es de la página
func vigilarMenu(acaba <-chan struct{}, suyos []int) {
	antes := true
	for {
		select {
		case <-acaba:
			return
		case <-time.After(25 * time.Millisecond):
		}
		b := botonesDelMando()
		ya := b&(1<<8) != 0 && b&(1<<9) != 0
		for _, i := range suyos {
			ya = ya || b&(1<<i) != 0
		}
		if ya && !antes {
			if m := marcha(); m != nil && !m.Menu {
				abrirMenu()
			} else if m != nil {
				// Puesto ya, pero con otra cosa delante, o con la ventana de la app cerrada
				enfoque.Lock()
				if m := marcha(); m != nil && m.Menu {
					ponerApp()
				}
				enfoque.Unlock()
			}
		}
		antes = ya
	}
}

// asomar: Windows deja a veces detrás la ventana de un programa que abre otro. El juego, delante en cuanto la tenga; y otra vez al
// rato, porque algunos abren primero una pequeña y después la de la imagen
func asomar(pid int, acaba <-chan struct{}) {
	visto := 0
	for i := 0; i < 80 && visto < 12; i++ {
		select {
		case <-acaba:
			return
		case <-time.After(250 * time.Millisecond):
		}
		if m := marcha(); m == nil || m.Menu {
			return
		}
		if hayVentana(pid) {
			if visto++; visto == 1 || visto == 6 || visto == 12 {
				enfoque.Lock()
				if m := marcha(); m != nil && !m.Menu {
					traerDelante(pid)
				}
				enfoque.Unlock()
			}
		}
	}
}

// abrirApp abre la ventana de la app; la pone el servidor
var abrirApp func()

// enfoque: quien cambia de ventana, de uno en uno. El juego que se asoma al abrirse y el menú se quitarían el sitio
var enfoque sync.Mutex

// ponerApp delante. Si se ha cerrado su ventana, se abre otra vez
func ponerApp() bool {
	if traerApp(true) {
		return true
	}
	if abrirApp != nil {
		abrirApp()
	}
	for range 40 {
		time.Sleep(250 * time.Millisecond)
		if traerApp(true) {
			return true
		}
	}
	return false
}

// Parado: el emulador parado del todo mientras está el menú. También en el disco: si este programa se cayera, nadie lo pondría en marcha
type Parado struct {
	Pid int
	Exe string
}

var parado struct {
	sync.Mutex
	p Parado
}

const ficheroParado = "parado.json"

// dormirJuego una sola vez: Windows cuenta las veces que se para, y habría que soltarlo otras tantas
func dormirJuego(pid int) {
	parado.Lock()
	defer parado.Unlock()
	if parado.p.Pid == pid {
		return
	}
	parado.p = Parado{pid, exeDe(pid)}
	guardarJSON(ficheroParado, parado.p)
	congelar(pid, true)
}

func seguirJuego() {
	parado.Lock()
	defer parado.Unlock()
	if parado.p.Pid != 0 {
		congelar(parado.p.Pid, false)
		parado.p = Parado{}
	}
	os.Remove(filepath.Join(carpetaPropia(), ficheroParado))
}

// seguirElDeAntes: el que dejó parado este programa si se cayó con el menú abierto, si aún es el mismo
func seguirElDeAntes() {
	// Con el menú abierto se había quedado además por encima de todo
	soltarApp()
	var p Parado
	if leerJSON(ficheroParado, &p); p.Pid != 0 && p.Exe != "" && exeDe(p.Pid) == p.Exe {
		anotar("Un emulador se había quedado parado: sigue")
		congelar(p.Pid, false)
	}
	os.Remove(filepath.Join(carpetaPropia(), ficheroParado))
}

func abrirMenu() {
	e, pid := elAbierto()
	if e == nil {
		return
	}
	cambiar(func(m *Marcha) { m.Menu = true })
	// Antes de que la app esté delante, o lo recibiría ella
	soltarRaton()
	enfoque.Lock()
	defer enfoque.Unlock()
	if !ponerApp() {
		// Sin ella no se para el juego, que se quedaría parado y sin menú
		cambiar(func(m *Marcha) { m.Menu = false })
		traerDelante(pid)
		return
	}
	if _, p := elAbierto(); p != pid {
		// Se ha cerrado justo ahora: la app no puede quedarse por encima del siguiente
		soltarApp()
		return
	}
	if sinPausa(e) {
		// Los que no se paran solos
		dormirJuego(pid)
	}
}

// volverAlJuego: se espera a que se suelte el mando, para que el botón de la app no lo reciba también el juego
func volverAlJuego() {
	e, pid := elAbierto()
	for i := 0; i < 50 && botonesDelMando() != 0; i++ {
		time.Sleep(20 * time.Millisecond)
	}
	enfoque.Lock()
	defer enfoque.Unlock()
	if e != nil {
		seguirJuego()
		soltarApp()
		// Recién puesto en marcha puede tardar en tener otra vez su ventana
		for i := 0; i < 20 && !hayVentana(pid); i++ {
			time.Sleep(100 * time.Millisecond)
		}
		traerDelante(pid)
	}
	cambiar(func(m *Marcha) { m.Menu = false })
}

// teclasRetro: las de RetroArch son otras, las suyas de siempre. Por su puerto, que es como iban, el cortafuegos de Windows preguntaba la
// primera vez, encima del juego y solo con la pantalla táctil, aunque nadie de fuera hablara con él (v0.230.0)
var teclasRetro = map[uint16]uint16{tGuardar: 0x71, tCargar: 0x73, tAvance: 0x20, tMomento: 0x71} // F2, F4, espacio y F2

// mandar: una orden al emulador, que ya está delante
func mandar(e *Emulador, tecla uint16) {
	// Lo que tarda en volver a estar en marcha tras recuperar el foco
	time.Sleep(250 * time.Millisecond)
	if t := teclasRetro[tecla]; e.Clave == "retroarch" && t != 0 {
		tecla = t
	}
	pulsarTecla(tecla)
}

const aparte = ".antes"

func estadosRetro(e *Emulador, fin string, hacer func(f string)) {
	filepath.WalkDir(e.ruta("states"), func(f string, x fs.DirEntry, err error) error {
		if err != nil {
			return filepath.SkipDir
		}
		if !x.IsDir() && strings.HasSuffix(strings.ToLower(x.Name()), fin) {
			hacer(f)
		}
		return nil
	})
}

// devolverRapidos pone otra vez en su sitio los guardados rápidos apartados. También al abrir, por si se cortó a medias
func devolverRapidos(e *Emulador) {
	estadosRetro(e, ".state"+aparte, func(f string) {
		suyo := strings.TrimSuffix(f, aparte)
		if a, err := os.Stat(suyo); err == nil {
			if b, err := os.Stat(f); err == nil && a.ModTime().After(b.ModTime()) {
				// Ha guardado otro después, mientras el de antes no se podía devolver: manda el nuevo
				os.Remove(f)
				return
			}
		}
		if err := os.Rename(f, suyo); err != nil {
			anotar("Guardado rápido sin devolver: %v", err)
		}
	})
}

// guardarMomento escribe el momento en la ranura 10, que no usa nadie más. RetroArch no sabe guardar en una que se le diga: se apartan los
// guardados rápidos del usuario, se guarda como uno de esos, pasa a ser el de la 10 y se devuelven los suyos
func guardarMomento(e *Emulador) string {
	if e.Clave != "retroarch" {
		t := time.Now()
		mandar(e, tMomento)
		return esperarEstado(e, t, 10*time.Second, ".10.p2s", ".s10")
	}
	defer devolverRapidos(e)
	bien := true
	estadosRetro(e, ".state", func(f string) { bien = os.Rename(f, f+aparte) == nil && bien })
	if !bien {
		return ""
	}
	t := time.Now()
	f := ""
	// Mira el teclado una vez por imagen: si va muy lento, puede no haberse enterado
	for i := 0; i < 3 && f == ""; i++ {
		mandar(e, tMomento)
		f = esperarEstado(e, t, 4*time.Second, ".state")
	}
	if f == "" || os.Rename(f, f+"10") != nil {
		return ""
	}
	return f + "10"
}

// accion del menú
func (s *servidor) deMenu(que string, q pedido) error {
	e, pid := elAbierto()
	if e == nil {
		return errors.New("El juego ya está cerrado.")
	}
	anotar("Menú del juego: %s", que)
	switch que {
	case "seguir":
		volverAlJuego()
		return nil
	case "abrir":
		abrirMenu()
		return nil
	case "cerrar":
		seguirJuego()
		delJuego.Lock()
		// También si se iba a abrir otra vez
		delJuego.queriendo, delJuego.otra = true, nil
		delJuego.Unlock()
		go cerrarJuego(pid)
		return nil
	}
	if que == "pantalla" && e.Clave == "cemu" {
		volverAlJuego()
		time.Sleep(250 * time.Millisecond)
		select {
		case pidenPantallita <- struct{}{}:
		default:
		}
		return nil
	}
	if sinRapidos(e) {
		return errors.New("En esta consola no se puede: su emulador no tiene guardados rápidos.")
	}
	if t := map[string]uint16{"guardar": tGuardar, "cargar": tCargar, "avance": tAvance}[que]; t != 0 {
		antes := time.Now()
		volverAlJuego()
		mandar(e, t)
		// Que no crea que ha guardado si no es así
		if que == "guardar" && esperarEstado(e, antes, 6*time.Second, deRapidos[e.Clave]...) == "" {
			abrirMenu()
			return errors.New("El emulador no ha guardado. Prueba otra vez.")
		}
		return nil
	}
	if que != "reabrir" {
		return errors.New("No sé hacer eso.")
	}
	if !reabriendo.TryLock() {
		return errors.New("Ya se está abriendo otra vez.")
	}
	defer reabriendo.Unlock()
	// El momento va en la ranura 10: el guardado rápido del usuario no se toca
	volverAlJuego()
	f := guardarMomento(e)
	if f == "" {
		abrirMenu()
		return errors.New("El emulador no ha guardado el momento: nada ha cambiado. Lo nuevo se pondrá la próxima vez que abras el juego.")
	}
	delJuego.Lock()
	if !delJuego.queriendo {
		delJuego.otra, delJuego.desde = &q, f
	}
	delJuego.Unlock()
	cerrarJuego(pid)
	return nil
}

// deRapidos: cómo acaban los guardados rápidos de cada uno
var deRapidos = map[string][]string{"retroarch": {".state"}, "pcsx2": {".p2s"}, "dolphin": {".s01", ".s02", ".s03", ".s04", ".s05", ".s06", ".s07", ".s08"}}

// esperarEstado: el que acaba de escribir el emulador, cuando ya está entero
func esperarEstado(e *Emulador, desde time.Time, plazo time.Duration, fines ...string) string {
	tam, quieto, cual := int64(-1), 0, ""
	for t := time.Now(); time.Since(t) < plazo || quieto > 0; time.Sleep(100 * time.Millisecond) {
		f, n := "", int64(0)
		for _, d := range []string{"sstates", "StateSaves", "states"} {
			filepath.WalkDir(e.ruta(d), func(p string, x fs.DirEntry, err error) error {
				if err != nil {
					return filepath.SkipDir
				}
				if b := strings.ToLower(x.Name()); x.IsDir() || !slices.ContainsFunc(fines, func(s string) bool { return strings.HasSuffix(b, s) }) {
					return nil
				}
				if i, err := x.Info(); err == nil && i.Size() > 0 && i.ModTime().After(desde.Add(-50*time.Millisecond)) {
					f, n = p, i.Size()
				}
				return nil
			})
		}
		if f != "" && f == cual && n == tam {
			if quieto++; quieto >= 4 {
				return f
			}
			continue
		}
		cual, tam, quieto = f, n, 0
	}
	return ""
}

// argsDesde: cómo se le dice a cada uno que empiece en un momento guardado
func argsDesde(e *Emulador, f string) []string {
	switch e.Clave {
	case "pcsx2":
		return []string{"-statefile", f}
	case "dolphin":
		return []string{"-s", f}
	case "retroarch":
		// RetroArch solo empieza en uno que acabe en «.entry»
		if b, err := os.ReadFile(f); err == nil && escribir(f+".entry", b) == nil {
			return []string{"-e", "10"}
		}
	}
	return nil
}

// cerrarJuego lo pide por las buenas, que es cuando el emulador acaba de escribir la partida, y solo si no hace caso lo corta
func cerrarJuego(pid int) {
	delJuego.Lock()
	ya, e := delJuego.cerrando, delJuego.e
	delJuego.cerrando = true
	delJuego.Unlock()
	if ya {
		return
	}
	pedido := pedirCierre(pid)
	// RetroArch escribe la partida al cerrarse: se le da tiempo de sobra
	for i := 0; i < 300; i++ {
		if _, p := elAbierto(); p != pid {
			return
		}
		time.Sleep(100 * time.Millisecond)
		if !pedido && i%5 == 4 {
			// No había ventana a la que pedírselo. Una vez pedido, no se repite: Dolphin lo tomaría por cerrar sin guardar
			pedido = pedirCierre(pid)
		}
		if i == 250 && e != nil && e.Clave == "dolphin" {
			// El juego no ha hecho caso en 25 segundos: esta vez sí, que apague. Es más limpio que cortarlo
			pedirCierre(pid)
		}
	}
	if p, err := os.FindProcess(pid); err == nil {
		anotar("El emulador no se cerraba: cortado")
		p.Kill()
	}
}
