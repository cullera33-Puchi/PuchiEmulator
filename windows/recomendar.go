// Los ajustes recomendados (v0.226.0): lo que el usuario deja en «Auto» lo pone la app según dónde se juega (en la mano con batería, en la
// mano enchufada o en la tele) y según cómo ha ido ese mismo juego en esta consola las otras veces. Lo que elige a mano no se toca
package main

import (
	"fmt"
	"slices"
	"sync"
	"time"
)

const (
	enManoBateria = "mano-bateria"
	enMano        = "mano"
	enTele        = "tele"
)

// Estado de la consola al abrir un juego
type Situacion struct {
	// Tele: la pantalla es grande. Alto, sus puntos
	Tele bool `json:"tele"`
	Alto int  `json:"alto"`
	Hz   int  `json:"hz"`
	// Enchufada, y lo que queda de batería en tanto por ciento (-1 si no se sabe)
	Enchufada bool `json:"enchufada"`
	Bateria   int  `json:"bateria"`
}

func (s Situacion) clave() string {
	switch {
	case s.Tele:
		return enTele
	case s.Enchufada:
		return enMano
	}
	return enManoBateria
}

// partidas: por dónde se empieza en cada consola. Alto, las líneas que dibuja de verdad; tope, hasta dónde se puede subir sola
var partidas = map[string]struct {
	alto                 int
	bateria, mano, tele  int
	tope                 int
	mejora, mejoraEnTele string
}{
	"psx": {alto: 240, bateria: 4, mano: 4, tele: 4, tope: 4},
	"n64": {alto: 240, bateria: 4, mano: 4, tele: 4, tope: 4},
	"ps2": {alto: 448, bateria: 2, mano: 3, tele: 3, tope: 4},
	"gc":  {alto: 480, bateria: 2, mano: 3, tele: 3, tope: 4},
	"wii": {alto: 480, bateria: 2, mano: 3, tele: 3, tope: 4},
	// Estas ya dibujan a 720 líneas: antes que más puntos, el escalado de FidelityFX
	"wiiu":   {alto: 720, bateria: 1, mano: 1, tele: 1, tope: 2},
	"x360":   {alto: 720, bateria: 1, mano: 1, tele: 1, tope: 1, mejora: "nitida", mejoraEnTele: "nitida"},
	"ps3":    {alto: 720, bateria: 1, mano: 1, tele: 1, tope: 2, mejora: "nitida", mejoraEnTele: "nitida"},
	"switch": {alto: 720, bateria: 1, mano: 1, tele: 1, tope: 2, mejoraEnTele: "nitida"},
}

// Como ha ido un juego en una situación
type Aprendido struct {
	// Escala con la que se abrirá, y Tope, la mayor que ha aguantado
	Escala int `json:"escala"`
	Tope   int `json:"tope,omitempty"`
	// Portatil: en la tele, la Switch dibuja como en la mano, que es menos
	Portatil bool `json:"portatil,omitempty"`
	// Grafica: lo ocupada que iba la tarjeta gráfica la última vez, en tanto por ciento
	Grafica int `json:"grafica,omitempty"`
	// PorHora: batería por hora, en tanto por ciento
	PorHora int `json:"porHora,omitempty"`
	// Cambio: «sube» o «baja», si la última partida la ha movido
	Cambio  string `json:"cambio,omitempty"`
	Minutos int    `json:"minutos,omitempty"`
}

const ficheroAprendido = "ajustes-aprendidos.json"

var cerrojoAprendido sync.Mutex

func leerAprendido() map[string]map[string]Aprendido {
	r := map[string]map[string]Aprendido{}
	leerJSON(ficheroAprendido, &r)
	return r
}

// Recomendado: lo que se pondría ahora en un juego, y lo que se sabe de él
type Recomendado struct {
	Situacion Situacion `json:"situacion"`
	Donde     string    `json:"donde"`
	Imagen    Imagen    `json:"imagen"`
	Aprendido Aprendido `json:"aprendido"`
	// Activos: los ajustes recomendados no se han quitado en Ajustes
	Activos bool `json:"activos"`
	// MandoWii con el que se empieza en ese juego, si es de Wii
	MandoWii string `json:"mandoWii,omitempty"`
}

// topeDe: a más líneas que la pantalla no se ve mejor
func topeDe(sistema string, s Situacion) int {
	p := partidas[sistema]
	if s.Alto <= 0 || p.alto == 0 {
		return p.tope
	}
	return max(1, min(p.tope, (s.Alto+p.alto-1)/p.alto))
}

func recomendar(j *JuegoApp, s Situacion, ap Aprendido) Imagen {
	p, ok := partidas[j.Sistema]
	if !ok {
		return Imagen{}
	}
	m := Imagen{Escala: map[string]int{enManoBateria: p.bateria, enMano: p.mano, enTele: p.tele}[s.clave()], Mejora: p.mejora}
	if s.Tele {
		m.Mejora = p.mejoraEnTele
	}
	if j.Sistema == "switch" {
		m.Consola = "portatil"
		if s.Tele && !ap.Portatil {
			m.Consola = "tele"
		}
	}
	if ap.Escala > 0 {
		m.Escala = ap.Escala
	}
	m.Escala = min(m.Escala, topeDe(j.Sistema, s))
	return m
}

func recomendado(c *Config, j *JuegoApp) Recomendado {
	s := situacion()
	cerrojoAprendido.Lock()
	ap := leerAprendido()[j.ID][s.clave()]
	cerrojoAprendido.Unlock()
	r := Recomendado{Situacion: s, Donde: s.clave(), Imagen: recomendar(j, s, ap), Aprendido: ap, Activos: !c.SinRecomendados}
	if j.Sistema == "wii" {
		r.MandoWii = mandoWiiDe(j.Serie)
	}
	return r
}

// completar pone lo recomendado en lo que el usuario ha dejado en «Auto». Dice si la resolución la ha puesto la app, que es cuando aprende
func completar(m *Imagen, r Recomendado) (sola bool) {
	if !r.Activos {
		return false
	}
	if m.Escala == 0 {
		m.Escala, sola = r.Imagen.Escala, r.Imagen.Escala > 0
	}
	if m.Mejora == "" {
		m.Mejora = r.Imagen.Mejora
	}
	if m.Consola == "" {
		m.Consola = r.Imagen.Consola
	}
	return sola
}

const (
	// Lo primero de cada juego no cuenta: carga, y prepara los gráficos
	sinContar = 45 * time.Second
	// Con menos, no se saca nada en claro
	minimoContado = 3 * time.Minute
	cadaMedida    = 2 * time.Second
)

// aprender decide con lo medido. La tarjeta gráfica casi siempre llena es que no llega: se baja, y ahí se queda. Si sobra tanto que con un
// paso más seguiría sobrando, se sube. Con batería se pide más margen, para que dure
func aprender(antes Aprendido, sistema string, s Situacion, escala int, consolaSola bool, graficas []int, contado time.Duration) Aprendido {
	r := antes
	r.Cambio = ""
	r.Minutos += int(contado.Minutes())
	if len(graficas) < 10 || contado < minimoContado {
		return r
	}
	l := slices.Clone(graficas)
	slices.Sort(l)
	// Lo que pasa en una de cada cuatro medidas: las escenas cargadas mandan, y un pico suelto no
	g := l[len(l)*3/4]
	r.Grafica, r.Escala = g, escala
	techo := 80
	if s.clave() == enManoBateria {
		techo = 60
	}
	switch mas := escala + 1; {
	case g >= 95 && escala > 1:
		r.Escala, r.Tope, r.Cambio = escala-1, escala-1, "baja"
	case g >= 95 && sistema == "switch" && s.Tele && consolaSola && !r.Portatil:
		// A x1 no hay resolución que bajar: se baja la consola, que en la base dibuja más del doble
		r.Portatil, r.Tope, r.Cambio = true, 1, "baja"
	case g > 0 && mas <= topeDe(sistema, s) && (r.Tope == 0 || mas <= r.Tope) && g*mas*mas/(escala*escala) < techo:
		r.Escala, r.Cambio = mas, "sube"
	}
	return r
}

// Medidor de una partida, mientras dura
type medidor struct {
	sync.Mutex
	graficas []int
	contado  time.Duration
	// La batería al empezar a gastarla y cuánto se lleva así
	bateria int
	conPila time.Duration
	gastado int
	situado Situacion
}

func (x *medidor) hasta(acaba <-chan struct{}) {
	mide, cerrar := medirGrafica()
	defer cerrar()
	inicio, antes := time.Now(), time.Now()
	toca := time.NewTicker(cadaMedida)
	defer toca.Stop()
	for {
		select {
		case <-acaba:
			return
		case <-toca.C:
		}
		paso := time.Since(antes)
		antes = time.Now()
		if m := marcha(); m == nil || m.Menu || time.Since(inicio) < sinContar {
			continue
		}
		s := situacion()
		if paso > 5*cadaMedida {
			// Ha estado suspendida: ni ese rato ni lo que ha bajado la batería son del juego
			x.Lock()
			x.bateria = -1
			x.Unlock()
			continue
		}
		x.Lock()
		// Si se enchufa o se pasa a la tele a media partida, lo de antes y lo de después no se mezclan
		if s.clave() == x.situado.clave() {
			if g, ok := mide(); ok {
				x.graficas = append(x.graficas, g)
				x.contado += paso
			}
		}
		if s.Enchufada || s.Bateria < 0 {
			x.bateria = -1
		} else {
			if x.bateria >= 0 {
				x.conPila += paso
				x.gastado += max(0, x.bateria-s.Bateria)
			}
			x.bateria = s.Bateria
		}
		x.Unlock()
	}
}

// apuntarAprendido guarda cómo ha ido. `sola`: la resolución la puso la app
func (x *medidor) apuntarAprendido(j *JuegoApp, escala int, sola, consolaSola bool) {
	x.Lock()
	defer x.Unlock()
	cerrojoAprendido.Lock()
	defer cerrojoAprendido.Unlock()
	todo := leerAprendido()
	k := x.situado.clave()
	r := todo[j.ID][k]
	if sola {
		r = aprender(r, j.Sistema, x.situado, escala, consolaSola, x.graficas, x.contado)
	}
	if x.conPila >= 10*time.Minute && x.gastado > 0 {
		h := int(float64(x.gastado) / x.conPila.Hours())
		if r.PorHora > 0 {
			h = (h + r.PorHora) / 2
		}
		r.PorHora = h
	}
	anotar("Cómo ha ido: %s, x%d, gráfica %d %% en %d medidas, batería %d %% en %d min, %s", k, escala, r.Grafica, len(x.graficas), x.gastado, int(x.conPila.Minutes()), fmt.Sprintf("ahora x%d", r.Escala))
	if r == (Aprendido{}) {
		return
	}
	if todo[j.ID] == nil {
		todo[j.ID] = map[string]Aprendido{}
	}
	todo[j.ID][k] = r
	if err := guardarJSON(ficheroAprendido, todo); err != nil {
		anotar("Sin guardar cómo ha ido: %v", err)
	}
}

// olvidarAprendido: empezar de cero con un juego
func olvidarAprendido(id string) error {
	cerrojoAprendido.Lock()
	defer cerrojoAprendido.Unlock()
	todo := leerAprendido()
	delete(todo, id)
	return guardarJSON(ficheroAprendido, todo)
}

// conRefresco: qué refresco conviene a un juego. Casi todos van a 30 o a 60, y a 60 no hay tirones y se gasta menos. Los europeos de
// PlayStation y PlayStation 2 van a 50: a esos, el de siempre, que a 120 reparte mejor las imágenes
func conRefresco(j *JuegoApp, s Situacion) int {
	if s.Hz <= 65 {
		return 0
	}
	if (j.Sistema == "psx" || j.Sistema == "ps2") && len(j.Serie) > 2 && (j.Serie[2] == 'E' || j.Serie[2] == 'e') {
		return 0
	}
	return 60
}
