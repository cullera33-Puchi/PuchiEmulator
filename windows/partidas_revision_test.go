package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Partidas que se podían perder o mezclar, encontradas por una revisión independiente (v0.233.0)

const hx = "1111111111111111111111111111111111111111"
const hy = "2222222222222222222222222222222222222222"

func juegoDe2(id, n, s, base, serie string, prev []string, fs ...Fichero) Partida {
	j := Juego{ID: id, Nombre: n, Sistema: s, Base: base, Serie: serie}
	if len(fs) > 0 {
		j.Huella = huella(s, fs)
		j.Fecha = time.Now().UnixMilli()
		j.Previas = prev
	}
	return Partida{Juego: j, Contenido: fs}
}

// paquete como lo hace el iPhone: los que no tienen partida, sin carpeta
func dejaElIPhone(t *testing.T, d, fecha string, ps ...Partida) {
	b, err := hacerPaquete(ps, time.Now())
	bien(t, err)
	poner(t, filepath.Join(d, "casa/iCloudDrive/PuchiEmulator/Partidas", delIPhone+fecha+".zip"), b)
}

func ultimoDeWindows(t *testing.T, p *Programa) map[string]Partida {
	c := carpetaPartidas(p.c)
	if elUltimo(c, deWindows) == "" {
		return map[string]Partida{}
	}
	b, err := os.ReadFile(filepath.Join(c, elUltimo(c, deWindows)))
	bien(t, err)
	_, ps, err := leerPaquete(b)
	bien(t, err)
	r := map[string]Partida{}
	for _, x := range ps {
		r[x.Sistema] = x
	}
	return r
}

// Dos juegos con el mismo nombre de fichero, en consolas distintas: la partida de uno nunca llega al otro
func TestMismoNombre(t *testing.T) {
	for _, cfg := range []string{"false", "true"} {
		for _, otra := range []string{"n64", "gba"} {
			d := ordenador(t)
			t.Setenv("PUCHI_UNIDAD", d)
			b := filepath.Join(d, emus)
			poner(t, b+"/RetroArch/retroarch.exe", nil)
			poner(t, b+"/RetroArch/retroarch.cfg", []byte("sort_savefiles_enable = \""+cfg+"\"\r\n"))
			poner(t, b+"/RetroArch/cores/mupen64plus_next_libretro.dll", []byte("x"))
			p := abrirPrograma()
			A := Fichero{ficheroPartida, []byte("partida del GBC, 40 horas")}
			gbc := juegoDe2(hx, "Mario Golf", "gbc", "Mario Golf", "", nil, A)
			n64 := juegoDe2(hy, "Mario Golf", otra, "Mario Golf", "", nil)
			dejaElIPhone(t, d, "2026-12-27 12.00.00", gbc, n64)
			m, err := p.mirar()
			bien(t, err)
			_, err = p.traer(m, nil, cerrados)
			bien(t, err)
			_, _, err = p.llevar(cerrados)
			bien(t, err)
			w := ultimoDeWindows(t, p)
			x, lleva := w[otra]
			if lleva {
				t.Errorf("sort=%s: el de %s se lleva la partida del otro", cfg, otra)
			}
			// El iPhone la pone, se juega allí al otro y se guarda
			B := Fichero{ficheroPartida, []byte("partida nueva del otro juego")}
			n64b := juegoDe2(hy, "Mario Golf", otra, "Mario Golf", "", []string{x.Huella}, B)
			dejaElIPhone(t, d, "2026-12-27 13.00.00", gbc, n64b)
			m, err = p.mirar()
			bien(t, err)
			_, err = p.traer(m, nil, cerrados)
			bien(t, err)
			_, _, err = p.llevar(cerrados)
			bien(t, err)
			g := ultimoDeWindows(t, p)["gbc"]
			if g.Huella != "" && decidir(g.Huella, g.Previas, gbc.Huella, []string{gbc.Huella}) == dEntra {
				t.Errorf("sort=%s %s: la del GBC se cambiaría por %q", cfg, otra, g.Contenido0())
			}
		}
	}
}

func (p Partida) Contenido0() []byte {
	if len(p.Contenido) == 0 {
		return nil
	}
	return p.Contenido[0].Datos
}

func TestAMedias(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	b := filepath.Join(d, emus)
	poner(t, b+"/PPSSPP/PPSSPPWindows64.exe", nil)
	save := b + "/PPSSPP/memstick/PSP/SAVEDATA"
	os.MkdirAll(save, 0o755)
	p := abrirPrograma()
	fs := []Fichero{{"ULES01557DATA00/DATA.BIN", []byte("datos buenos")}, {"ULES01557DATA00/PARAM.SFO", []byte("param")}}
	j := juegoDe2(hx, "P3P", "psp", "P3P", "ULES01557", nil, fs...)
	dejaElIPhone(t, d, "2026-12-27 12.00.00", j)
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	// Se reinstala PPSSPP: sin partidas
	os.RemoveAll(save)
	// El segundo fichero no se puede escribir
	os.MkdirAll(save+"/ULES01557DATA00/PARAM.SFO.tmp-puchisincro/x", 0o755)
	p = abrirPrograma()
	r, err := p.sincronizar(nil, cerrados)
	bien(t, err)
	t.Logf("fallos %v, llevadas %d", r.Traido.Fallos, r.Llevadas)
	x := ultimoDeWindows(t, p)["psp"]
	if len(r.Traido.Fallos) != 1 || x.Huella != "" {
		t.Errorf("fallos %v, y al iPhone van %d ficheros", r.Traido.Fallos, len(x.Contenido))
	}
	// Con la luz cortada a mitad no hay quien devuelva nada: lo que haya quedado tampoco se lleva, y se vuelve a poner entera
	os.RemoveAll(save + "/ULES01557DATA00/PARAM.SFO.tmp-puchisincro")
	poner(t, save+"/ULES01557DATA00/DATA.BIN", []byte("datos buenos"))
	p = abrirPrograma()
	p.e.AMedias = map[string]MediaPartida{"psp:" + hx: {"", j.Huella}}
	bien(t, p.guardar())
	p = abrirPrograma()
	_, _, err = p.llevar(cerrados)
	bien(t, err)
	if x := ultimoDeWindows(t, p)["psp"]; x.Huella != "" {
		t.Error("se lleva una partida a medio poner")
	}
	_, err = p.sincronizar(nil, cerrados)
	bien(t, err)
	if x := ultimoDeWindows(t, p)["psp"]; x.Huella != j.Huella || len(p.e.AMedias) > 0 {
		t.Errorf("no se ha puesto entera: %d ficheros, %v", len(x.Contenido), p.e.AMedias)
	}
}

func TestRelojAtras(t *testing.T) {
	d := ordenador(t)
	c := carpetaPrevias()
	_ = d
	f := []Fichero{{ficheroPartida, []byte("a")}}
	ahora := time.Now()
	for i := 0; i < maxPrevio; i++ {
		bien(t, guardarPrevias([]guardada{{Clave: "gba:x", ficheros: f}}, ahora.Add(time.Duration(i)*time.Second)))
	}
	u := ultimaPrevia()
	bien(t, guardarPrevias([]guardada{{Clave: "gba:nueva", ficheros: f}}, ahora.Add(-6*time.Hour)))
	_, ps, err := leerPaquete([]byte(leido(t, filepath.Join(c, ultimaPrevia()))))
	bien(t, err)
	if ultimaPrevia() == u || ps[0].ID != "nueva" {
		t.Error("la última no es la que se acaba de guardar")
	}
}

func TestDeshacerSinNada(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	r, err := p.deshacer(cerrados)
	bien(t, err)
	m, err = p.mirar()
	bien(t, err)
	for _, f := range m.Filas {
		if f.Decision == dEntra {
			t.Errorf("%s vuelve sola tras deshacer", f.Nombre)
		}
	}
	if r.Partidas == 0 {
		t.Error("no se ha deshecho nada")
	}
}

// Como lo hace hacerJuego: partidaAntes y, después, terminarCambio
func TestCambioAMedias(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	D := filepath.Join(d, emus, "RetroArch")
	poner(t, D+"/retroarch.exe", []byte("viejo"))
	poner(t, D+"/retroarch.cfg", []byte("sort_savefiles_enable = \"false\"\r\n"))
	poner(t, D+"/cores/mupen64plus_next_libretro.dll", []byte("x"))
	p := abrirPrograma()
	O := Fichero{ficheroPartida, []byte("vieja O")}
	dejaElIPhone(t, d, "2026-12-27 12.00.00", juegoDe2(hx, "Zelda", "n64", "Zelda", "", nil, O))
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	// Actualización que se para en «cores»: el antivirus lo tiene cogido
	poner(t, D+".a-medias/retroarch.exe", []byte("nuevo"))
	mover = func(de, a string) error {
		if strings.HasSuffix(de, "cores") {
			return errors.New("en uso")
		}
		return renombrar(de, a)
	}
	if cambiarVersion("retroarch", D+".a-medias", D) == nil {
		t.Fatal("no se ha parado a mitad")
	}
	mover = renombrar
	// En el iPhone se ha seguido: L
	L := Fichero{ficheroPartida, []byte("nueva L, del iPhone")}
	lj := juegoDe2(hx, "Zelda", "n64", "Zelda", "", []string{huella("n64", []Fichero{O})}, L)
	dejaElIPhone(t, d, "2026-12-28 12.00.00", lj)
	p = abrirPrograma()
	m, err = p.mirar()
	bien(t, err)
	r, err := p.traer(m, map[string]string{}, cerrados)
	bien(t, err)
	bien(t, terminarCambio())
	if b := leido(t, D+"/saves/Zelda.srm"); len(r.Puestas) != 1 || string(b) != string(L.Datos) {
		t.Errorf("puestas %v, y el emulador abre con %q", r.Puestas, b)
	}
	// Se juega desde ahí
	poner(t, D+"/saves/Zelda.srm", []byte("jugado desde L"))
	p = abrirPrograma()
	_, _, err = p.llevar(cerrados)
	bien(t, err)
	x := ultimoDeWindows(t, p)["n64"]
	if d := decidir(x.Huella, x.Previas, lj.Huella, append(lj.Previas, lj.Huella)); d != dEntra || string(x.Contenido0()) != "jugado desde L" {
		t.Errorf("al iPhone va %q: %s", x.Contenido0(), d)
	}
}

func TestCopiaRelojAtras(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	c := carpetaCopias(p.c)
	for i := 0; i < maxCopias; i++ {
		poner(t, filepath.Join(c, nombreCopia+time.Now().AddDate(0, 0, i+1).Format(formaFecha)+".zip"), []byte("x"))
	}
	antes := strings.Join(p.copias(), "|")
	r, err := p.copiarTodo()
	bien(t, err)
	if !r.Nueva || antes == strings.Join(p.copias(), "|") {
		t.Error("la copia recién hecha no está")
	}
}

func TestCarpeta(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	F := "BASLUS-20892XENO2/SAVE"
	a := juegoDe2(hx, "Xeno II D1", "ps2", "D1", "SLUS-20892", nil, Fichero{F, []byte("disco 1")})
	b := juegoDe2(hy, "Xeno II D2", "ps2", "D2", "SLUS-21133", nil, Fichero{F, []byte("disco 2, otra partida")})
	dejaElIPhone(t, d, "2026-12-27 12.00.00", a, b)
	m, err := p.mirar()
	bien(t, err)
	r, err := p.traer(m, nil, cerrados)
	bien(t, err)
	if len(r.Puestas) != 1 {
		t.Errorf("dos discos con la misma carpeta: %v", r.Puestas)
	}
	m, err = p.mirar()
	bien(t, err)
	_, err = p.traer(m, map[string]string{"ps2:" + hy: "iphone"}, cerrados)
	bien(t, err)
	_, _, err = p.llevar(cerrados)
	bien(t, err)
	c := carpetaPartidas(p.c)
	by, err := leerConTope(filepath.Join(c, elUltimo(c, deWindows)), 1e10)
	bien(t, err)
	_, ps, err := leerPaquete(by)
	bien(t, err)
	for _, x := range ps {
		h := a.Huella
		if x.ID == hy {
			h = b.Huella
		}
		if decidir(x.Huella, x.Previas, h, []string{h}) == dEntra && x.Huella != "" {
			t.Errorf("%s cambiaría solo en el iPhone", x.Nombre)
		}
	}
}

// Se juega al de N64 en la Ally y RetroArch escribe su fichero: lo que le llega al de GBC del iPhone
func TestJugando(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	b := filepath.Join(d, emus)
	poner(t, b+"/RetroArch/retroarch.exe", nil)
	poner(t, b+"/RetroArch/retroarch.cfg", []byte("sort_savefiles_enable = \"false\"\r\n"))
	poner(t, b+"/RetroArch/cores/mupen64plus_next_libretro.dll", []byte("x"))
	p := abrirPrograma()
	gbc := juegoDe2(hx, "Mario Golf", "gbc", "Mario Golf", "", nil, Fichero{ficheroPartida, []byte("GBC, 40 h")})
	n64 := juegoDe2(hy, "Mario Golf", "n64", "Mario Golf", "", nil, Fichero{ficheroPartida, []byte("N64, 20 h")})
	dejaElIPhone(t, d, "2026-12-27 12.00.00", gbc, n64)
	enMarchaJuego.m = &Marcha{ID: hy, Fase: "partidas"}
	defer func() { enMarchaJuego.m = nil }()
	j := &JuegoApp{ID: hy, Nombre: "Mario Golf", Sistema: "n64"}
	bien(t, p.apuntarAbierto(p.emulador("retroarch"), j, "X/Mario Golf.z64"))
	espera, err := p.partidaAntes(j, "")
	bien(t, err)
	suyo := p.emulador("retroarch").destino.(*destinoRetro).existente(p.e.Juegos["n64:"+hy], []string{".srm"})
	if b, _ := os.ReadFile(suyo); !espera && string(b) != "N64, 20 h" {
		t.Errorf("RetroArch abre el de N64 con %q", b)
	}
	poner(t, b+"/RetroArch/saves/Mario Golf.srm", []byte("N64 jugado en la Ally"))
	_, _, err = p.llevar(cerrados)
	bien(t, err)
	g := ultimoDeWindows(t, p)["gbc"]
	if g.Huella != "" && decidir(g.Huella, g.Previas, gbc.Huella, []string{gbc.Huella}) == dEntra {
		t.Errorf("la del GBC se cambiaría por %q", g.Contenido0())
	}
}
