//go:build app

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// La partida del iPhone va a la carpeta del núcleo que se abre y con el nombre del fichero que se abre
func TestPartidaDondeLaLeeRetroArch(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	b := filepath.Join(d, emus, "RetroArch")
	poner(t, b+"/cores/swanstation_libretro.dll", []byte("x"))
	p.c.Preferido["psx"] = "retroarch"
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	base := b + "/saves/SwanStation/Prueba psx (Europe).srm"
	if !hay(base) {
		t.Fatal("no está donde la lee SwanStation")
	}
	// Otra más nueva de otro núcleo no es la que se juega
	poner(t, b+"/saves/PCSX-ReARMed/Prueba psx (Europe).srm", []byte("de otro"))
	m, err = p.mirar()
	bien(t, err)
	if x := decisiones(m)["psx"]; x != dIgual {
		t.Fatal(x)
	}
	// De varios discos: se abre la lista, y la partida pasa a su nombre
	j := &JuegoApp{ID: "id-psx", Sistema: "psx"}
	bien(t, p.apuntarAbierto(p.emulador("retroarch"), j, filepath.Join(d, "Emulacion/PlayStation/Prueba/Prueba.m3u")))
	nuevo := b + "/saves/SwanStation/Prueba.srm"
	if leido(t, nuevo) != leido(t, base) {
		t.Fatal("no pasa al nombre de la lista")
	}
	bien(t, p.guardar())
	p = abrirPrograma()
	p.c.Preferido["psx"] = "retroarch"
	m, err = p.mirar()
	bien(t, err)
	if x := decisiones(m)["psx"]; x != dIgual {
		t.Fatal("tras volver a abrir", x)
	}
	// Lo que se guarda al jugar es lo que se lleva, y volver a apuntarlo no lo pisa
	poner(t, nuevo, []byte("jugado aquí"))
	bien(t, p.apuntarAbierto(p.emulador("retroarch"), j, "Prueba.m3u"))
	m, err = p.mirar()
	bien(t, err)
	if x := decisiones(m)["psx"]; x != dQueda || leido(t, nuevo) != "jugado aquí" {
		t.Fatal(x)
	}
}

func TestAbiertoAntesDeConocerlo(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	b := filepath.Join(d, emus, "RetroArch")
	poner(t, b+"/cores/swanstation_libretro.dll", []byte("x"))
	p.c.Preferido["psx"] = "retroarch"
	bien(t, p.apuntarAbierto(p.emulador("retroarch"), &JuegoApp{ID: "id-psx", Sistema: "psx"}, "Prueba.m3u"))
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	if !hay(b + "/saves/SwanStation/Prueba.srm") {
		t.Fatal("no va al nombre que se abre")
	}
}

// Si la partida del iPhone no se puede poner, se pregunta una vez y antes de jugar
func TestAvisaAntesDeJugar(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	bien(t, os.RemoveAll(filepath.Join(d, emus, "RetroArch/config")))
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	j := &JuegoApp{ID: "id-dc", Sistema: "dc"}
	defer func() { enMarchaJuego.m = nil }()
	enMarchaJuego.m = &Marcha{ID: j.ID, Fase: "partidas"}
	espera, err := p.partidaAntes(j, "")
	bien(t, err)
	if m := marcha(); !espera || m.Fase != "elegir" || !strings.Contains(m.Error, "RetroArch") || jugando() {
		t.Fatal(espera, m)
	}
	espera, err = p.partidaAntes(j, "aqui")
	bien(t, err)
	if espera {
		t.Fatal("ya ha dicho que juega")
	}
	if espera, err = p.partidaAntes(j, ""); err != nil || espera {
		t.Fatal("pregunta otra vez por la misma", err)
	}
}

// Lo que ya estaba mal antes: una partida empezada de cero junto a la del iPhone. Nunca la sustituye sin preguntar
func TestEmpezadaDeCeroSePregunta(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	b := filepath.Join(d, emus, "RetroArch")
	poner(t, b+"/cores/swanstation_libretro.dll", []byte("x"))
	p.c.Preferido["psx"] = "retroarch"
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	e, j := p.emulador("retroarch"), &JuegoApp{ID: "id-psx", Sistema: "psx"}
	lista := b + "/saves/SwanStation/Prueba.srm"
	poner(t, lista, []byte("de cero"))
	bien(t, p.apuntarAbierto(e, j, "Prueba.m3u"))
	m, err = p.mirar()
	bien(t, err)
	if x := decisiones(m)["psx"]; x != dChoque {
		t.Fatal("va al iPhone sin preguntar", x)
	}
	// «Jugar con la de aquí» sin haber visto las dos fechas no decide
	defer func() { enMarchaJuego.m = nil }()
	enMarchaJuego.m = &Marcha{ID: j.ID, Fase: "partidas"}
	if espera, err := p.partidaAntes(j, "aqui"); err != nil || !espera || marcha().Error != "" {
		t.Fatal(espera, err, marcha())
	}
	// Cambia de nombre y vuelve: sigue la última, y la otra queda guardada
	bien(t, p.apuntarAbierto(e, j, "Prueba [ab].m3u"))
	poner(t, b+"/saves/SwanStation/Prueba [ab].srm", []byte("la última"))
	bien(t, p.apuntarAbierto(e, j, "Prueba.m3u"))
	if leido(t, lista) != "la última" || !enRed("de cero") {
		t.Fatal("se queda con la vieja")
	}
}

// La que está en la carpeta de otro núcleo pasa a la del que se abre, aunque el nombre sea el mismo
func TestPartidaDeOtroNucleo(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	b := filepath.Join(d, emus, "RetroArch")
	p.c.Preferido["psx"] = "retroarch"
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	// Sin el núcleo puesto todavía, va a la de siempre
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	vieja := b + "/saves/PCSX-ReARMed/Prueba psx (Europe).srm"
	if !hay(vieja) {
		t.Fatal("no está donde se esperaba")
	}
	poner(t, b+"/cores/swanstation_libretro.dll", []byte("x"))
	bien(t, p.apuntarAbierto(p.emulador("retroarch"), &JuegoApp{ID: "id-psx", Sistema: "psx"}, "Prueba psx (Europe).chd"))
	if leido(t, b+"/saves/SwanStation/Prueba psx (Europe).srm") != leido(t, vieja) {
		t.Fatal("no pasa")
	}
}

func TestCancelarEnElUltimoMomento(t *testing.T) {
	defer func() { enMarchaJuego.m = nil }()
	enMarchaJuego.m = &Marcha{ID: "x", Fase: "partidas"}
	enMarchaJuego.parar = make(chan struct{})
	pararJuego()
	if entraEnJuego(enMarchaJuego.parar, "X") || marcha().Fase != "partidas" {
		t.Fatal("se abre cancelado")
	}
	enMarchaJuego.parar = make(chan struct{})
	if !entraEnJuego(enMarchaJuego.parar, "X") {
		t.Fatal("no se abre")
	}
	// Ya no se puede cancelar: el canal sigue abierto
	pararJuego()
	select {
	case <-enMarchaJuego.parar:
		t.Fatal("cancela un juego abierto")
	default:
	}
}

// Traer de iCloud y cancelar sin que iCloud conteste
func TestCancelarLoQueNoLlega(t *testing.T) {
	f := filepath.Join(t.TempDir(), "juego.iso")
	if err := hacerCola(f); err != nil {
		t.Skip("aquí no hay ficheros que no contesten")
	}
	t0 := time.Now()
	if err := bajar(f, func(float64) bool { return time.Since(t0) < 400*time.Millisecond }); err != errParado || time.Since(t0) > 3*time.Second {
		t.Fatal(err, time.Since(t0))
	}
}

func TestEmuladoresFueraDeICloud(t *testing.T) {
	d := ordenador(t)
	n := filepath.Join(d, "casa/iCloudDrive")
	bien(t, os.MkdirAll(filepath.Join(n, "Juegos"), 0o755))
	if x := carpetaSitio(&Config{CarpetasJuegos: []string{filepath.Join(n, "Juegos")}}); dentroDe(x, n) {
		t.Fatal(x)
	}
	if x := carpetaSitio(&Config{CarpetasJuegos: []string{d}}); x != d {
		t.Fatal(x)
	}
}
