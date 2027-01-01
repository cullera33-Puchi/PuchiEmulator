//go:build app

package main

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func loDe(t *testing.T, d string) map[string]string {
	r := map[string]string{}
	bien(t, filepath.WalkDir(d, func(f string, x fs.DirEntry, err error) error {
		if err != nil || x.IsDir() {
			return err
		}
		b, err := os.ReadFile(f)
		rel, _ := filepath.Rel(d, f)
		r[filepath.ToSlash(rel)] = string(b)
		return err
	}))
	return r
}

func ponerArbol(t *testing.T, d string, m map[string]string) {
	for f, x := range m {
		bien(t, escribir(filepath.Join(d, filepath.FromSlash(f)), []byte(x)))
	}
}

var (
	deAntes   = map[string]string{"Dolphin.exe": "1", "Sys/a.ini": "1", "User/Config/Dolphin.ini": "mío", "User/GC/Carta.gci": "mía", "portable.txt": "", "notas.txt": "mías"}
	deFabrica = map[string]string{"Dolphin.exe": "2", "Sys/b.ini": "2", "User/Config/Dolphin.ini": "de fábrica"}
)

// unoDeLosDos: todo lo del usuario, y el programa entero de una versión o de la otra, sin mezclas
func unoDeLosDos(t *testing.T, d string) string {
	x := loDe(t, d)
	v := x["Dolphin.exe"]
	if x["User/Config/Dolphin.ini"] != "mío" || x["User/GC/Carta.gci"] != "mía" || x["notas.txt"] != "mías" || (x["Sys/a.ini"] == "1") != (v == "1") || (x["Sys/b.ini"] == "2") != (v == "2") || v == "" {
		t.Fatal(x)
	}
	return v
}

func conDolphin(t *testing.T) (*Programa, string, string) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	p := &Programa{c: &Config{CarpetasJuegos: []string{t.TempDir()}}}
	d := filepath.Join(carpetaJuegos(p.c), "Emuladores", "Dolphin")
	ponerArbol(t, d, deAntes)
	nueva := d + ".a-medias"
	ponerArbol(t, nueva, deFabrica)
	p.es = []*Emulador{{Clave: "dolphin", Nombre: "Dolphin", Exe: d}}
	apuntarPuesto("dolphin", "url 1")
	return p, d, nueva
}

func TestActualizarYVolver(t *testing.T) {
	p, d, nueva := conDolphin(t)
	bien(t, p.ponerVersion("dolphin", nueva, d, "url 2"))
	if unoDeLosDos(t, d) != "2" || leerPuestos()["dolphin"].URL != "url 2" || !p.versiones(false)[0].Volver {
		t.Fatal("no es la 2")
	}
	// Ni la guardada ni las de a medias pasan por el emulador instalado
	p.c.CarpetasEmuladores = []string{filepath.Dir(d)}
	if x := buscarExes(raices(p.c))["dolphin"]; x != d {
		t.Fatal(x)
	}
	bien(t, p.volverEmulador("dolphin"))
	if unoDeLosDos(t, d) != "1" || leerPuestos()["dolphin"].URL != "url 1" {
		t.Fatal("no es la 1")
	}
	bien(t, p.volverEmulador("dolphin"))
	if unoDeLosDos(t, d) != "2" || existe(nueva) {
		t.Fatal("no es la 2 otra vez")
	}
}

// Se va la luz en cada uno de los pasos: al arrancar otra vez se acaba, y lo del usuario está entero
func TestActualizarConCortes(t *testing.T) {
	defer func() { mover = renombrar }()
	for corte := 1; ; corte++ {
		p, d, nueva := conDolphin(t)
		ponerArbol(t, anteriorDe(d), map[string]string{"Dolphin.exe": "0"})
		n := 0
		mover = func(de, a string) error {
			if n++; n >= corte {
				panic("corte")
			}
			return renombrar(de, a)
		}
		acabado := func() (bien bool) {
			defer func() { bien = recover() == nil }()
			cambiarVersion("dolphin", nueva, d)
			return
		}()
		mover = renombrar
		bien(t, terminarCambio())
		if v := unoDeLosDos(t, d); v != "2" {
			t.Fatalf("corte %d: versión %s", corte, v)
		}
		if existe(propio(ficheroCambio)) || existe(nueva) || loDe(t, anteriorDe(d))["Dolphin.exe"] != "1" {
			t.Fatalf("corte %d: ha quedado algo", corte)
		}
		_ = p
		if acabado {
			if corte < 5 {
				t.Fatal(corte)
			}
			return
		}
	}
}

// Windows no deja mover uno: o no ha cambiado nada, o se acaba después
func TestActualizarConAlgoEnUso(t *testing.T) {
	defer func() { mover = renombrar }()
	for falla := 1; falla <= 5; falla++ {
		_, d, nueva := conDolphin(t)
		n := 0
		mover = func(de, a string) error {
			if n++; n == falla {
				return os.ErrPermission
			}
			return renombrar(de, a)
		}
		if err := cambiarVersion("dolphin", nueva, d); err == nil {
			t.Fatalf("%d: tenía que decirlo", falla)
		}
		mover = renombrar
		bien(t, terminarCambio())
		unoDeLosDos(t, d)
	}
}
