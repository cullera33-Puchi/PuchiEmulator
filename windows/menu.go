// El menú de la app encima del juego. Select con Start la trae delante; el emulador, al perder el foco, se para solo. Lo que se
// toca llega al emulador por sus atajos de teclado (RetroArch, por su puerto), y lo que no sabe cambiar en marcha se hace
// guardando el momento, cerrándolo y abriéndolo otra vez ahí
package main

import (
	"errors"
	"io/fs"
	"net"
	"os"
	"os/exec"
	"path/filepath"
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

const puertoRetro = "55355"

var delJuego struct {
	sync.Mutex
	e    *Emulador
	o    *exec.Cmd
	otra *pedido // con qué se abre otra vez, si es lo que toca
	// desde: el momento guardado con el que se sigue
	desde string
	// queriendo: lo ha cerrado el usuario en el menú, y no es que el emulador no arranque
	queriendo bool
}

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
				// Puesto ya, pero con otra cosa delante
				traerApp(true)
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
				traerDelante(pid)
			}
		}
	}
}

// abrirApp abre la ventana de la app; la pone el servidor
var abrirApp func()

func abrirMenu() {
	e, pid := elAbierto()
	if e == nil {
		return
	}
	cambiar(func(m *Marcha) { m.Menu = true })
	if !traerApp(true) {
		// Se ha cerrado la ventana de la app: se abre otra vez. Sin ella no se para el juego, que se quedaría parado y sin menú
		if abrirApp != nil {
			abrirApp()
		}
		esta := false
		for i := 0; i < 40 && !esta; i++ {
			time.Sleep(250 * time.Millisecond)
			esta = traerApp(true)
		}
		if !esta {
			cambiar(func(m *Marcha) { m.Menu = false })
			traerDelante(pid)
			return
		}
	}
	if _, p := elAbierto(); p != pid {
		return
	}
	if sinPausa(e) {
		// Los que no se paran solos
		congelar(pid, true)
	}
}

// volverAlJuego: se espera a que se suelte el mando, para que el botón de la app no lo reciba también el juego
func volverAlJuego() {
	e, pid := elAbierto()
	for i := 0; i < 50 && botonesDelMando() != 0; i++ {
		time.Sleep(20 * time.Millisecond)
	}
	if e != nil {
		if sinPausa(e) {
			congelar(pid, false)
		}
		soltarApp()
		traerDelante(pid)
	}
	cambiar(func(m *Marcha) { m.Menu = false })
}

// mandar: una orden al emulador, que ya está delante
func mandar(e *Emulador, tecla uint16) error {
	if e.Clave != "retroarch" {
		// Lo que tarda en volver a estar en marcha tras recuperar el foco
		time.Sleep(250 * time.Millisecond)
		pulsarTecla(tecla)
		return nil
	}
	c, err := net.Dial("udp", "127.0.0.1:"+puertoRetro)
	if err != nil {
		return err
	}
	defer c.Close()
	manda := func(x string) { c.Write([]byte(x + "\n")) }
	if tecla == tMomento {
		return momentoRetro(c)
	}
	manda(map[uint16]string{tGuardar: "SAVE_STATE", tCargar: "LOAD_STATE", tAvance: "FAST_FORWARD"}[tecla])
	return nil
}

// momentoRetro guarda en la ranura 10. RetroArch no sabe guardar en una que se le diga: se va de una en una, y una orden solo cuenta si en
// la imagen anterior no estaba. Por eso se le pregunta después de cada una: la segunda respuesta es de una imagen posterior. Sin
// respuesta no se guarda nada, que iría a parar a otra ranura
func momentoRetro(c net.Conn) error {
	b := make([]byte, 4096)
	pregunta := func(vale string, plazo time.Duration) bool {
		for t := time.Now(); time.Since(t) < plazo; {
			c.Write([]byte("GET_STATUS\n"))
			c.SetReadDeadline(time.Now().Add(plazo - time.Since(t)))
			n, err := c.Read(b)
			if err != nil {
				return false
			}
			if strings.Contains(string(b[:n]), vale) {
				return true
			}
			time.Sleep(20 * time.Millisecond)
		}
		return false
	}
	orden := func(x string) bool {
		c.Write([]byte(x + "\n"))
		for range 2 {
			if !pregunta("GET_STATUS", 2*time.Second) {
				return false
			}
			// Que acabe de leer lo de esa imagen: lo que se mande ahora tiene que ser de otra
			time.Sleep(4 * time.Millisecond)
		}
		return true
	}
	// Tarda un momento en seguir tras recuperar el foco
	if !pregunta("PLAYING", 5*time.Second) {
		return errors.New("El emulador no contesta: nada ha cambiado.")
	}
	n := 0
	for n < 10 && orden("STATE_SLOT_PLUS") {
		n++
	}
	bien := n == 10 && orden("SAVE_STATE")
	for ; n > 0; n-- {
		orden("STATE_SLOT_MINUS")
	}
	if !bien {
		return errors.New("El emulador no contesta: nada ha cambiado.")
	}
	return nil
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
		if sinPausa(e) {
			congelar(pid, false)
		}
		delJuego.Lock()
		delJuego.queriendo = true
		delJuego.Unlock()
		go cerrarJuego(pid)
		return nil
	}
	if sinRapidos(e) {
		return errors.New("En esta consola no se puede: su emulador no tiene guardados rápidos.")
	}
	if t := map[string]uint16{"guardar": tGuardar, "cargar": tCargar, "avance": tAvance}[que]; t != 0 {
		volverAlJuego()
		return mandar(e, t)
	}
	if que != "reabrir" {
		return errors.New("No sé hacer eso.")
	}
	// El momento va en la ranura 10: el guardado rápido del usuario no se toca
	antes := time.Now()
	volverAlJuego()
	if err := mandar(e, tMomento); err != nil {
		abrirMenu()
		return err
	}
	f := esperarMomento(e, antes)
	if f == "" {
		abrirMenu()
		return errors.New("El emulador no ha guardado el momento: nada ha cambiado. Lo nuevo se pondrá la próxima vez que abras el juego.")
	}
	delJuego.Lock()
	delJuego.otra, delJuego.desde = &q, f
	delJuego.Unlock()
	cerrarJuego(pid)
	return nil
}

// esperarMomento: el estado que acaba de escribir el emulador, cuando ya está entero
func esperarMomento(e *Emulador, desde time.Time) string {
	tam, quieto, cual := int64(-1), 0, ""
	for t := time.Now(); time.Since(t) < 10*time.Second; time.Sleep(100 * time.Millisecond) {
		f, n := "", int64(0)
		for _, d := range []string{"sstates", "StateSaves", "states"} {
			filepath.WalkDir(e.ruta(d), func(p string, x fs.DirEntry, err error) error {
				if err != nil {
					return filepath.SkipDir
				}
				if b := strings.ToLower(x.Name()); x.IsDir() || !(strings.HasSuffix(b, ".10.p2s") || strings.HasSuffix(b, ".s10") || strings.HasSuffix(b, ".state10")) {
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
	pedirCierre(pid)
	// RetroArch escribe la partida al cerrarse: se le da tiempo de sobra
	for i := 0; i < 300; i++ {
		if _, p := elAbierto(); p != pid {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	if p, err := os.FindProcess(pid); err == nil {
		anotar("El emulador no se cerraba: cortado")
		p.Kill()
	}
}
