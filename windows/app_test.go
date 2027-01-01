package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// programa: un ejecutable de mentira
func programa(t *testing.T, ruta, guion string) {
	t.Helper()
	poner(t, ruta, []byte("#!/bin/sh\n"+guion+"\n"))
	bien(t, os.Chmod(ruta, 0o755))
}

func unZip(t *testing.T, f map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for n, d := range f {
		w, err := z.CreateHeader(&zip.FileHeader{Name: n, Method: zip.Store})
		bien(t, err)
		io.WriteString(w, d)
	}
	bien(t, z.Close())
	return b.Bytes()
}

func iso(gc bool, tam int) []byte {
	b := make([]byte, tam)
	if gc {
		copy(b[28:], []byte{0xc2, 0x33, 0x9f, 0x3d})
	}
	return b
}

func sinPrisa(string) Avance { return func(float64) bool { return true } }

func TestHallar(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	nube := carpetaICloud(leerConfig())
	if nube == "" {
		t.Fatal("sin iCloud de prueba")
	}
	e := filepath.Join(d, "Emulacion")
	// Dos consolas con el mismo nombre de juego
	poner(t, filepath.Join(e, "PS2", "Burnout.iso"), iso(false, 3000))
	poner(t, filepath.Join(nube, "Juegos", "Burnout.iso"), iso(true, 5000))
	// Uno que solo está en iCloud, y guardado con la marca de los nombres repetidos
	poner(t, filepath.Join(nube, "Juegos", "F-Zero GX [abcd].iso"), iso(true, 7000))
	bien(t, quedarse(filepath.Join(nube, "Juegos", "F-Zero GX [abcd].iso"), false))
	olvidarRoms()
	if h := hallar(&JuegoApp{ID: "1111", Sistema: "gc", Fichero: "Burnout.iso", Tam: 5000}); h == nil || !strings.Contains(h.Ruta, "Juegos") || !h.Exacto {
		t.Fatalf("GameCube: %+v", h)
	}
	if h := hallar(&JuegoApp{ID: "1111", Sistema: "ps2", Fichero: "Burnout.iso", Tam: 3000}); h == nil || !strings.Contains(h.Ruta, "PS2") {
		t.Fatalf("PlayStation 2: %+v", h)
	}
	j := &JuegoApp{ID: "abcd99", Sistema: "gc", Fichero: "F-Zero GX.iso", Tam: 7000}
	h := hallar(j)
	if h == nil || !h.EnNube || !h.Exacto {
		t.Fatalf("iCloud: %+v", h)
	}
	r, err := preparar(leerConfig(), j, sinPrisa)
	bien(t, err)
	if r != h.Ruta || enNube(r) {
		t.Fatal("no se ha traído")
	}
	// Liberar lo deja en iCloud, sin borrarlo
	bien(t, liberar(leerConfig(), j))
	if !enNube(r) || !hay(r) {
		t.Fatal("no se ha liberado")
	}
	// Uno que solo está en el ordenador no se quita
	if liberar(leerConfig(), &JuegoApp{ID: "1", Sistema: "ps2", Fichero: "Burnout.iso", Tam: 3000}) == nil {
		t.Fatal("se ha quitado el único que había")
	}
	if hallar(&JuegoApp{ID: "1", Sistema: "gc", Fichero: "No está.iso", Nombre: "No está"}) != nil {
		t.Fatal("encuentra lo que no hay")
	}
}

func TestVariosDiscosEnZip(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	c := leerConfig()
	z := filepath.Join(carpetaICloud(c), "Juego largo.zip")
	pista := strings.Repeat("x", 9000)
	f := map[string]string{"../../fuera.txt": "no"}
	for _, n := range []string{"1", "2", "10"} {
		b := "Juego largo (Disc " + n + ")"
		f[b+".bin"] = pista
		f[b+".cue"] = `FILE "` + b + `.bin" BINARY`
	}
	poner(t, z, unZip(t, f))
	bien(t, quedarse(z, false))
	olvidarRoms()
	j := &JuegoApp{ID: "abcd99", Sistema: "psx", Fichero: "Juego largo (Disc 1).cue", Tam: 27000}
	parado := func(string) Avance { return func(x float64) bool { return x > 2 } }
	if _, err := preparar(c, j, parado); err != errParado {
		t.Fatal("no se para:", err)
	}
	r, err := preparar(c, j, sinPrisa)
	bien(t, err)
	b, _ := os.ReadFile(r)
	if string(b) != "Juego largo (Disc 1).cue\nJuego largo (Disc 2).cue\nJuego largo (Disc 10).cue\n" {
		t.Fatalf("%s: %q", r, b)
	}
	if hay(filepath.Join(d, "fuera.txt")) || hay(filepath.Join(d, "Emulacion", "fuera.txt")) {
		t.Fatal("se ha salido de su carpeta")
	}
	if !enNube(z) {
		t.Fatal("el .zip sigue ocupando sitio")
	}
	// La segunda vez, el que ya está sacado
	h := hallar(j)
	if h == nil || h.Zip || h.EnNube || !h.Exacto {
		t.Fatalf("%+v", h)
	}
	bien(t, liberar(c, j))
	if hay(r) || !hay(z) {
		t.Fatal("liberar tenía que quitar la carpeta y dejar el .zip")
	}
}

func (m *enMarcha) app(t *testing.T, que, cuerpo string) (*http.Response, []byte) {
	t.Helper()
	q, _ := http.NewRequest("POST", m.url("app-api/"+que), strings.NewReader(cuerpo))
	q.Header.Set("X-Clave", m.Clave)
	r, err := http.DefaultClient.Do(q)
	bien(t, err)
	defer r.Body.Close()
	b, _ := io.ReadAll(r.Body)
	return r, b
}

func (m *enMarcha) hasta(t *testing.T, fases ...string) Marcha {
	t.Helper()
	for i := 0; i < 300; i++ {
		_, b := m.app(t, "marcha", "")
		var v struct{ Marcha *Marcha }
		bien(t, json.Unmarshal(b, &v))
		for _, f := range fases {
			if v.Marcha != nil && v.Marcha.Fase == f {
				return *v.Marcha
			}
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("no llega a ", fases, marcha())
	return Marcha{}
}

// Jugar de punta a punta, con un Dolphin de mentira que guarda la orden con la que se abre
func TestJugar(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	preparado(t, d)
	e := filepath.Join(d, "Emulacion", "Emuladores", "Dolphin-x64")
	orden := filepath.Join(d, "orden.txt")
	programa(t, filepath.Join(e, "Dolphin.exe"), "echo \"$@\" > '"+orden+"'")
	poner(t, filepath.Join(d, "Emulacion", "GameCube", "Prueba.iso"), iso(true, 4000))
	olvidarRoms()
	m := arrancar(t)
	pedido := `{"juego":{"id":"abcd99","nombre":"Prueba","sistema":"gc","fichero":"Prueba.iso","tam":4000}}`
	_, b := m.app(t, "sitios", `{"juegos":[{"id":"abcd99","sistema":"gc","fichero":"Prueba.iso","tam":4000},{"id":"x","sistema":"gc","fichero":"Otro.iso"}]}`)
	if strings.TrimSpace(string(b)) != `{"abcd99":"aqui"}` {
		t.Fatalf("%s", b)
	}
	m.app(t, "jugar", pedido)
	// Se cierra al momento: se dice, y no cuenta como jugado
	if v := m.hasta(t, "fallo"); !strings.Contains(v.Error, "nada más abrirse") {
		t.Fatal(v)
	}
	o, _ := os.ReadFile(orden)
	if !strings.Contains(string(o), "-b") || !strings.Contains(string(o), filepath.Join("GameCube", "Prueba.iso")) {
		t.Fatalf("%s", o)
	}
	if len(jugadas()) != 0 {
		t.Fatal("no se ha jugado")
	}
	bien(t, apuntar(Jugada{JuegoID: "abcd99", Inicio: 5, Ms: 20000}))
	_, b = m.app(t, "marcha", "")
	if !strings.Contains(string(b), `"ms":20000`) {
		t.Fatalf("%s", b)
	}
	m.app(t, "apuntadas", `{"inicios":[5]}`)
	if len(jugadas()) != 0 {
		t.Fatal("sigue apuntada")
	}
	// Un juego que no está
	m.app(t, "jugar", `{"juego":{"id":"z","nombre":"Nada","sistema":"gc","fichero":"Nada.iso","tam":1}}`)
	if v := m.hasta(t, "fallo"); !strings.Contains(v.Error, "No encuentro") {
		t.Fatal(v)
	}
}

func TestBibliotecaVaYViene(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	preparado(t, d)
	m := arrancar(t)
	if r, _ := m.app(t, "biblioteca?firma=a", "esto no es una biblioteca de la app"); r.StatusCode != 400 {
		t.Fatal("la acepta")
	}
	suya := "PUCHICP5{}" + strings.Repeat("\x00", 8) + "PUCHIFIN"
	m.app(t, "biblioteca?firma=a", suya)
	var n string
	for i := 0; i < 200 && n == ""; i++ {
		time.Sleep(20 * time.Millisecond)
		es, _ := os.ReadDir(carpetaPartidas(leerConfig()))
		for _, e := range es {
			if strings.HasPrefix(e.Name(), deWindows) {
				n = e.Name()
			}
		}
	}
	z, err := os.ReadFile(filepath.Join(carpetaPartidas(leerConfig()), n))
	bien(t, err)
	b, err := deDentro(z, dentroBiblioteca)
	bien(t, err)
	if string(b) != suya {
		t.Fatalf("%q", b)
	}
	// Del iPhone, una sola vez
	p, err := hacerPaqueteCon(nil, []byte(suya), time.Now())
	bien(t, err)
	poner(t, filepath.Join(carpetaPartidas(leerConfig()), "Partidas del iPhone 2027-01-01 10.00.00.zip"), bytes.Replace(p, []byte(`x`), []byte(`x`), 1))
	r, b := m.app(t, "biblioteca-iphone?tiene=", "")
	if r.Header.Get("X-Nombre") == "" || string(b) != suya {
		t.Fatalf("%v %q", r.Header, b)
	}
	if r, b := m.app(t, "biblioteca-iphone?tiene="+r.Header.Get("X-Nombre"), ""); r.Header.Get("X-Nombre") != "" || len(b) != 0 {
		t.Fatal("otra vez la misma")
	}
}

func TestEnviar(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	e := filepath.Join(d, "Emulacion", "Emuladores", "Dolphin")
	poner(t, filepath.Join(e, "Dolphin.exe"), nil)
	poner(t, filepath.Join(e, "portable.txt"), nil)
	poner(t, filepath.Join(e, "User", "Logs", "dolphin.log"), []byte("Loading "+env("USERPROFILE")+"/x"))
	poner(t, filepath.Join(e, "User", "StateSaves", "GFZE01.s01"), []byte("uno"))
	poner(t, filepath.Join(e, "User", "StateSaves", "GM4E01.s01"), []byte("otro"))
	p := abrirPrograma()
	r, err := p.paraEnviar(&JuegoApp{ID: "1", Sistema: "gc", Serie: "GFZE01", Nombre: "F-Zero"}, true, "lo de la app")
	bien(t, err)
	if len(r.Ficheros) != 2 {
		t.Fatal(r.Ficheros)
	}
	dentro := map[string]string{}
	for _, f := range r.Ficheros {
		z, err := zip.OpenReader(filepath.Join(r.Carpeta, f))
		bien(t, err)
		for _, x := range z.File {
			g, _ := x.Open()
			b, _ := io.ReadAll(g)
			dentro[x.Name] = string(b)
		}
		z.Close()
	}
	if dentro["dolphin/dolphin.log"] != "Loading ~/x" || dentro["app.txt"] != "lo de la app" || dentro["GFZE01.s01"] != "uno" || dentro["GM4E01.s01"] != "" {
		t.Fatal(dentro)
	}
}

// Las opciones de un juego valen mientras está abierto, y después el emulador queda como estaba
func TestImagen(t *testing.T) {
	d := ordenador(t)
	ini := filepath.Join(d, "inis", "PCSX2.ini")
	antes := "[UI]\r\nTheme = x\r\n\r\n[EmuCore/GS]\r\nupscale_multiplier = 1\r\n"
	poner(t, ini, []byte(antes))
	e := &Emulador{Clave: "pcsx2", Datos: d}
	_, err := ponerJuego(e, Imagen{Escala: 3, Mejora: "nitida", Panoramico: "forzado"}, Botones{"B": {0, 10}, "A": {1}, "app:menu": {11}})
	bien(t, err)
	v := leerIni(ini)
	if v["EmuCore/GS/upscale_multiplier"] != "3" || v["EmuCore/GS/CASMode"] != "2" || v["Patches/Enable"] != "Widescreen 16:9" || v["UI/Theme"] != "x" {
		t.Fatal(v)
	}
	crudo, _ := os.ReadFile(ini)
	for _, x := range []string{"Cross = XInput-0/A\r\nCross = XInput-0/LeftStick\r\n", "Circle = XInput-0/B\r\n", "LUp = XInput-0/-LeftY\r\n", "OpenPauseMenu = XInput-0/Back & XInput-0/Start\r\n", "OpenPauseMenu = XInput-0/RightStick\r\n", "SaveStateToSlot = XInput-0/Back & XInput-0/LeftShoulder\r\n"} {
		if !strings.Contains(string(crudo), x) {
			t.Fatalf("falta %q en\n%s", x, crudo)
		}
	}
	if strings.Contains(string(crudo), "Square =") {
		t.Fatal("un botón sin nadie que lo haga no se pone")
	}
	// Otro juego, sin haber cerrado bien el de antes
	_, err = ponerJuego(e, Imagen{Mejora: "bordes"}, nil)
	bien(t, err)
	if v := leerIni(ini); v["EmuCore/GS/upscale_multiplier"] != "1" || v["EmuCore/GS/fxaa"] != "true" || v["Patches/Enable"] != "" {
		t.Fatal(v)
	}
	volverImagen()
	if b, _ := os.ReadFile(ini); string(b) != antes {
		t.Fatalf("%q", b)
	}
	// RetroArch, sin fichero de opciones todavía: no queda ninguno
	r := &Emulador{Clave: "retroarch", Datos: d}
	_, err = ponerJuego(r, Imagen{Escala: 4, Panoramico: "juego"}, nil)
	bien(t, err)
	o := filepath.Join(d, "config", "SwanStation", "SwanStation.opt")
	if b, _ := os.ReadFile(o); string(b) != "swanstation_GPU_ResolutionScale = \"4\"\nswanstation_GPU_WidescreenHack = \"false\"\nswanstation_Display_AspectRatio = \"16:9\"\n" {
		t.Fatalf("%q", b)
	}
	volverImagen()
	if hay(o) {
		t.Fatal("ha quedado el fichero")
	}
	g := &Emulador{Clave: "dolphin", Datos: d}
	a, err := ponerJuego(g, Imagen{Escala: 2}, Botones{"A": {0}, "B": {2}, "X": {1}, "Y": {3}, "Z": {4, 5}, "L": {6}, "R": {7}, "START": {9}, "app:guardar": {10}})
	bien(t, err)
	if strings.Join(a, " ") != "-C Graphics.Settings.InternalResolution=2" {
		t.Fatal(a)
	}
	p, _ := os.ReadFile(filepath.Join(d, "Config", "GCPadNew.ini"))
	h, _ := os.ReadFile(filepath.Join(d, "Config", "Hotkeys.ini"))
	for _, x := range []string{"Buttons/Z = `Shoulder L` | `Shoulder R`\r\n", "Buttons/B = `Button X`\r\n", "Triggers/L-Analog = `Trigger L`\r\n", "Main Stick/Up = `Left Y+`\r\n"} {
		if !strings.Contains(string(p), x) {
			t.Fatalf("falta %q en\n%s", x, p)
		}
	}
	if !strings.Contains(string(h), "Save State/Save to Selected Slot = (Back & `Shoulder L`) | `Thumb L`\r\n") {
		t.Fatalf("%s", h)
	}
	volverImagen()
	if hay(filepath.Join(d, "Config", "GCPadNew.ini")) {
		t.Fatal("ha quedado el mando de la app")
	}
	if _, err := ponerJuego(g, Imagen{}, Botones{"A": {40}}); err == nil {
		t.Fatal("acepta un botón que no existe")
	}
}

func TestEscala(t *testing.T) {
	for alto, x := range map[int]string{0: "1.00", 1080: "2.40", 2160: "4.80"} {
		if v := escalaDe(alto); v != x {
			t.Fatal(alto, v)
		}
	}
}

func TestActualizar(t *testing.T) {
	ordenador(t)
	antes, v := dondePublica, version
	t.Cleanup(func() { dondePublica, version = antes, v })
	version = "0.222.0"
	nuevo := "programa nuevo"
	suma := sha256.Sum256([]byte(nuevo))
	ficha := `{"version":"0.222.1","sha256":"` + hex.EncodeToString(suma[:]) + `"}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "version.json") {
			io.WriteString(w, ficha)
		} else {
			io.WriteString(w, nuevo)
		}
	}))
	defer srv.Close()
	dondePublica = srv.URL + "/"
	f, err := bajarVersion()
	bien(t, err)
	if b, _ := os.ReadFile(f); string(b) != nuevo {
		t.Fatalf("%q", b)
	}
	// Una descarga cambiada no se instala
	nuevo = "otra cosa"
	if _, err := bajarVersion(); err == nil || hay(f) {
		t.Fatal("se queda con una descarga que no es la publicada")
	}
	version = "0.223.0"
	if _, err := bajarVersion(); err == nil {
		t.Fatal("vuelve a una versión anterior")
	}
}

func TestJuegosNuevos(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	g := iso(true, 4000)
	copy(g, "GFZE01")
	poner(t, filepath.Join(d, "Emulacion", "GameCube", "F-Zero GX.iso"), g)
	poner(t, filepath.Join(d, "Emulacion", "PS2", "Conocido.iso"), iso(false, 3000))
	b := filepath.Join(d, "Emulacion", "PS1", "Juego")
	poner(t, filepath.Join(b, "Juego.cue"), []byte("FILE \"Juego (Track 1).bin\" BINARY\nFILE \"Juego (Track 2).bin\" BINARY\n"))
	poner(t, filepath.Join(b, "Juego (Track 1).bin"), []byte("uno"))
	poner(t, filepath.Join(b, "Juego (Track 2).bin"), []byte("dos"))
	l := juegosNuevos(leerConfig(), []JuegoApp{{ID: "aaaa", Sistema: "ps2", Fichero: "Conocido.iso", Tam: 3000}})
	if len(l) != 2 || l[0].Serie != "GFZE01" || l[1].Nombre != "Juego.cue" || l[1].Tam != 6 {
		t.Fatalf("%+v", l)
	}
	id, err := identificar(l[1].Ruta)
	bien(t, err)
	if s := sha1.Sum([]byte("unodos")); id != hex.EncodeToString(s[:]) {
		t.Fatal(id)
	}
}
