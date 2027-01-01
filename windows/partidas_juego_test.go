package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestPiezas(t *testing.T) {
	for _, x := range [][3]string{
		{"rpcs3", "dev_hdd0/home/00000001/savedata/BLES00001-1/PARAM.SFO", "dev_hdd0/home/00000001/savedata/BLES00001-1"},
		{"rpcs3", "dev_hdd0/home/00000001/trophy/X/TROPUSR.DAT", ""},
		{"cemu", "mlc01/usr/save/00050000/12345678/user/80000001/a", "mlc01/usr/save/00050000/12345678"},
		{"xenia", "content/E0/12345678/00000001/Partida/a", "content/E0/12345678"},
		{"xenia", "content/E0/FFFE07D1/00010000/E0/a", ""},
		{"ryujinx", "bis/user/save/0000000000000005/0/a", "bis/user/save/0000000000000005"},
		{"ryujinx", "bis/user/saveMeta/0000000000000005/0/a", ""}, {"ryujinx", "system/Profiles.json", ""},
		{"eden", "nand/user/save/0000000000000000/U/0100000000010000/a/b", "nand/user/save/0000000000000000/U/0100000000010000"},
		{"dolphin", "Wii/title/00010000/52534245/data/a.bin", "Wii/title/00010000/52534245"}, {"dolphin", "Wii/title/00000001/00000002/data/a", ""}, {"dolphin", "Wii/shared2/sys/SYSCONF", ""},
		{"dolphin", "GC/EUR/Card A/01-GFZP-f.gci", "GC/EUR/Card A/01-GFZP-f.gci"}, {"dolphin", "GC/SRAM.raw", ""},
		{"pcsx2", "memcards/Puchi.ps2/BESLES-1/a", "memcards/Puchi.ps2/BESLES-1"}, {"pcsx2", "memcards/Mcd001.ps2", ""}, {"pcsx2", "memcards/Puchi.ps2/_pcsx2_superblock", ""},
		{"retroarch", "saves/Juego.srm", "saves/Juego.srm"},
	} {
		if p := piezaDe(x[0], x[1]); p != x[2] {
			t.Fatal(x, p)
		}
	}
}

func TestPartidasAnteriores(t *testing.T) {
	d := ordenador(t)
	e := &Emulador{Clave: "rpcs3", Nombre: "RPCS3", Datos: filepath.Join(d, "R"), Copia: []string{"dev_hdd0/home/*/savedata/**", "dev_hdd0/home/*/trophy/**"}, Procesos: []string{"rpcs3.exe"}}
	p := &Programa{c: leerConfig(), e: &Estado{}, es: []*Emulador{e}}
	mio, otro := filepath.Join(d, "R", "dev_hdd0", "home", "00000001", "savedata", "BLES00001"), filepath.Join(d, "R", "dev_hdd0", "home", "00000001", "savedata", "BLES00002")
	j := &JuegoApp{ID: "aaaaaaaaaaaa", Sistema: "ps3"}
	viejo := time.Now().Add(-time.Hour)
	poner(t, filepath.Join(otro, "DATA"), []byte("de otro"))
	bien(t, os.Chtimes(filepath.Join(otro, "DATA"), viejo, viejo))
	guarda := func(quiere bool) {
		t.Helper()
		if si, err := p.guardarDelJuego(e, j, time.Now()); err != nil || si != quiere {
			t.Fatal(si, err)
		}
	}
	guarda(false)
	poner(t, filepath.Join(mio, "DATA"), []byte("uno"))
	poner(t, filepath.Join(mio, "VIEJO"), []byte("solo antes"))
	guarda(true)
	// Nada nuevo, nada que copiar
	guarda(false)
	poner(t, filepath.Join(mio, "DATA"), []byte("dos"))
	poner(t, filepath.Join(mio, "NUEVO"), []byte("solo ahora"))
	bien(t, os.Remove(filepath.Join(mio, "VIEJO")))
	guarda(true)
	poner(t, filepath.Join(otro, "DATA"), []byte("de otro, después"))
	l := p.anteriores(j)
	if len(l) != 2 {
		t.Fatal(l)
	}
	nadie := func() (map[string]bool, error) { return map[string]bool{}, nil }
	if p.volverPartida(j, l[1].Nombre, func() (map[string]bool, error) { return map[string]bool{"rpcs3.exe": true}, nil }) == nil {
		t.Fatal("con el emulador abierto, no")
	}
	poner(t, filepath.Join(mio, "DATA"), []byte("tres, sin copiar aún"))
	bien(t, p.volverPartida(j, l[1].Nombre, nadie))
	lee := func(f string) string { b, _ := os.ReadFile(f); return string(b) }
	if lee(filepath.Join(mio, "DATA")) != "uno" || lee(filepath.Join(mio, "VIEJO")) != "solo antes" || hay(filepath.Join(mio, "NUEVO")) || lee(filepath.Join(otro, "DATA")) != "de otro, después" {
		t.Fatal("no está como antes")
	}
	// La de ahora no se ha perdido, y se puede volver a ella
	l = p.anteriores(j)
	if len(l) != 3 {
		t.Fatal(l)
	}
	bien(t, p.volverPartida(j, l[0].Nombre, nadie))
	if lee(filepath.Join(mio, "DATA")) != "tres, sin copiar aún" || !hay(filepath.Join(mio, "NUEVO")) {
		t.Fatal("no ha vuelto")
	}
	if p.volverPartida(j, "../otra.zip", nadie) == nil || len(p.anteriores(&JuegoApp{ID: "../../x"})) != 0 {
		t.Fatal("fuera de su carpeta")
	}
}
