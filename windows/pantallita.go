// La pantalla del mando de la Wii U (v0.230.0). Select con R3 la pone en lugar de la de la tele, y otra vez para volver. Mientras está, la
// palanca derecha mueve el puntero y al apretarla se toca, como el lápiz de la DS y la 3DS en el iPhone. Cemu toma por dedo el botón del
// ratón sobre la imagen; con la pantalla táctil de la Ally se toca sin más
package main

import (
	"math"
	"time"
)

// Con qué se toca: R3 o, en un mando de PlayStation, apretar su panel
const (
	bR3    = 1 << 11
	bPanel = 1 << 16
	bCual  = 1<<8 | bR3
)

// Pantallita: cómo está. El puntero va de 0 a 1 sobre la ventana del juego
type Pantallita struct {
	puesta, toca bool
	x, y         float64
	antes        uint32
}

// orden para el emulador. Con cambia, su Ctrl con Tab; si no, el ratón
type ordenRaton struct {
	cambia, toca bool
	x, y         float64
}

// Mitad de la pantalla en medio segundo con la palanca a fondo, y fino cerca del centro
const prisa = 1.1

func (p *Pantallita) cambiar() []ordenRaton {
	r := []ordenRaton{}
	if p.toca {
		p.toca = false
		r = append(r, ordenRaton{x: p.x, y: p.y})
	}
	if p.puesta = !p.puesta; p.puesta {
		p.x, p.y = .5, .5
	} else {
		// Que no se quede en medio de la otra
		p.x, p.y = 1, 1
	}
	return append(r, ordenRaton{cambia: true}, ordenRaton{x: p.x, y: p.y})
}

// paso: lo que toca con el mando como está. «ancho» es cuánto más ancha que alta es la ventana, para ir igual en los dos sentidos
func (p *Pantallita) paso(b uint32, px, py float64, dt time.Duration, ancho float64) []ordenRaton {
	antes := p.antes
	p.antes = b
	if b&bCual == bCual && antes&bCual != bCual {
		return p.cambiar()
	}
	if !p.puesta {
		return nil
	}
	toca := b&(bR3|bPanel) != 0
	if !p.toca && (b&(1<<8) != 0 || b&^antes&(bR3|bPanel) == 0) {
		// Solo al apretar: al poner la pantalla se suele soltar Select antes que R3
		toca = false
	}
	x, y := p.x, p.y
	if l := math.Hypot(px, py); l > .18 {
		n := min((l-.18)/.82, 1)
		v := n * n * prisa * min(dt.Seconds(), .05) / l
		x, y = min(max(x+px*v, 0), 1), min(max(y+py*v*max(ancho, .1), 0), 1)
	}
	if x == p.x && y == p.y && toca == p.toca {
		return nil
	}
	p.x, p.y, p.toca = x, y, toca
	return []ordenRaton{{x: x, y: y, toca: toca}}
}

// pidenPantallita: desde el menú
var pidenPantallita = make(chan struct{}, 1)

func vigilarPantallita(pid int, acaba <-chan struct{}) {
	p := Pantallita{antes: bCual}
	hacer := func(l []ordenRaton) {
		for _, o := range l {
			if o.cambia {
				cambiarPantallaCemu()
			} else {
				moverRaton(pid, o.x, o.y, o.toca)
			}
		}
	}
	select {
	case <-pidenPantallita:
	default:
	}
	ultimo, pide, ancho := time.Now(), false, 16./9
	for vuelta := 0; ; vuelta++ {
		// El puntero, suave; sin él basta con ver si se pide
		cada := 25 * time.Millisecond
		if p.puesta {
			cada = 8 * time.Millisecond
		}
		select {
		case <-acaba:
			if p.toca {
				moverRaton(pid, p.x, p.y, false)
			}
			return
		case <-pidenPantallita:
			pide = true
		case <-time.After(cada):
			if m := marcha(); m == nil || m.Menu || !estaDelante(pid) {
				// El mando es de la página o de otra ventana, y el ratón también
				if p.toca {
					p.toca = false
					moverRaton(pid, p.x, p.y, false)
				}
				p.antes = bCual | bPanel
				ultimo = time.Now()
				continue
			}
			if pide {
				pide = false
				hacer(p.cambiar())
				p.antes = bCual | bPanel
				ultimo = time.Now()
				continue
			}
			ahora := time.Now()
			x, y := palancaDerecha()
			if p.puesta && vuelta%64 == 0 {
				ancho = anchoDe(pid)
			}
			hacer(p.paso(botonesDelMando(), x, y, ahora.Sub(ultimo), ancho))
			ultimo = ahora
		}
	}
}
