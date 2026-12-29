package main

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// ordenador de mentira, con los emuladores que se pidan
func ordenador(t *testing.T) string {
	t.Helper()
	d := t.TempDir()
	for k, v := range map[string]string{"USERPROFILE": "casa", "APPDATA": "casa/AppData/Roaming", "LOCALAPPDATA": "casa/AppData/Local", "PUCHI_UNIDAD": "", "ProgramFiles": "programas", "ProgramFiles(x86)": "programas86"} {
		t.Setenv(k, filepath.Join(d, v))
	}
	os.MkdirAll(filepath.Join(d, "casa", "iCloudDrive", "PuchiEmulator", "Partidas"), 0o755)
	romsVistas.lista = nil
	return d
}

func poner(t *testing.T, ruta string, datos []byte) {
	t.Helper()
	if err := escribir(ruta, datos); err != nil {
		t.Fatal(err)
	}
}

func cerrados() (map[string]bool, error) { return map[string]bool{}, nil }

func con(exe string) Procesos {
	return func() (map[string]bool, error) { return map[string]bool{exe: true}, nil }
}

func bien(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

const emus = "Emulacion/Emuladores"

// todos los emuladores que llevan consolas del iPhone, con sus datos junto al programa
func conTodos(t *testing.T, d string) {
	b := filepath.Join(d, emus)
	poner(t, b+"/PCSX2/pcsx2-qt.exe", nil)
	poner(t, b+"/PCSX2/portable.ini", nil)
	poner(t, b+"/PCSX2/inis/PCSX2.ini", []byte("[UI]\r\nTheme = x\r\n\r\n[MemoryCards]\r\nSlot1_Enable = true\r\nSlot1_Filename = Mcd001.ps2\r\n\r\n[Folders]\r\nMemoryCards = memcards\r\n"))
	poner(t, b+"/Dolphin-x64/Dolphin.exe", nil)
	poner(t, b+"/Dolphin-x64/portable.txt", nil)
	poner(t, b+"/Dolphin-x64/User/Config/Dolphin.ini", []byte("[Core]\nSlotA = 8\n"))
	poner(t, b+"/PPSSPP/PPSSPPWindows64.exe", nil)
	poner(t, b+"/PPSSPP/memstick/PSP/SAVEDATA/OTRO00001/X", []byte("x"))
	poner(t, b+"/DuckStation/duckstation-qt-x64-ReleaseLTCG.exe", nil)
	poner(t, b+"/DuckStation/portable.txt", nil)
	poner(t, b+"/DuckStation/settings.ini", []byte("[MemoryCards]\nCard1Type = PerGameFileTitle\n"))
	poner(t, b+"/azahar/azahar.exe", nil)
	poner(t, b+"/azahar/user/config/qt-config.ini", nil)
	poner(t, b+"/Vita3K/Vita3K.exe", nil)
	poner(t, d+"/casa/AppData/Roaming/Vita3K/Vita3K/ux0/user/00/user.xml", []byte("x"))
	poner(t, b+"/RetroArch/retroarch.exe", nil)
	poner(t, b+"/RetroArch/retroarch.cfg", []byte("savefile_directory = \":\\saves\"\r\nsort_savefiles_enable = \"true\"\r\n"))
	poner(t, b+"/RetroArch/config/Genesis Plus GX/Genesis Plus GX.opt", []byte("genesis_plus_gx_system_bram = \"per game\"\ngenesis_plus_gx_cart_bram = \"per game\"\n"))
	poner(t, b+"/RetroArch/config/Flycast/Flycast.opt", []byte("reicast_per_content_vmus = \"VMU A1\"\n"))
	poner(t, b+"/RetroArch/config/FinalBurn Neo/FinalBurn Neo.opt", []byte("fbneo-memcard-mode = \"per-game\"\n"))
}

func delIPhoneDePrueba(t *testing.T, d, fecha string) []byte {
	b, err := os.ReadFile("testdata/del-iphone.zip")
	bien(t, err)
	poner(t, filepath.Join(d, "casa/iCloudDrive/PuchiEmulator/Partidas", delIPhone+fecha+".zip"), b)
	return b
}

func TestHuellasDelIPhone(t *testing.T) {
	b, err := os.ReadFile("testdata/del-iphone.zip")
	bien(t, err)
	// leerPaquete rechaza una partida cuya huella no es la que calculó la app
	ind, ps, err := leerPaquete(b)
	bien(t, err)
	if ind.Origen != "iphone" || len(ps) != 14 {
		t.Fatal(ind.Origen, len(ps))
	}
	for i := range b {
		if i%997 != 0 {
			continue
		}
		c := slices.Clone(b)
		c[i] ^= 0x55
		if _, qs, err := leerPaquete(c); err == nil {
			for k, q := range qs {
				if q.Huella != ps[k].Huella || huella(q.Sistema, q.Contenido) != ps[k].Huella {
					t.Fatal("un paquete dañado ha pasado", i)
				}
			}
		}
	}
	if _, _, err := leerPaquete(b[:len(b)-300]); err == nil {
		t.Fatal("un paquete a medias ha pasado")
	}
}

func decisiones(m *Mirada) map[string]string {
	r := map[string]string{}
	for _, f := range m.Filas {
		r[f.Sistema] = f.Decision
		if f.Motivo != "" {
			r[f.Sistema] += " " + f.Motivo
		}
	}
	return r
}

func preparado(t *testing.T, d string) *Programa {
	conTodos(t, d)
	p := abrirPrograma()
	for _, e := range p.es {
		if e.destino != nil && e.destino.Problema() != "" {
			bien(t, e.destino.Preparar())
		}
	}
	return p
}

// Lo del iPhone llega a los emuladores, se juega y vuelve
func TestIdaYVuelta(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	for s, x := range decisiones(m) {
		if x != dEntra {
			t.Fatal(s, x)
		}
	}
	r, err := p.traer(m, nil, cerrados)
	bien(t, err)
	if len(r.Puestas) != 14 || len(r.Fallos) > 0 {
		t.Fatal(r)
	}
	b := filepath.Join(d, emus)
	for _, f := range []string{
		"PCSX2/memcards/PuchiEmulator.ps2/_pcsx2_superblock", "PCSX2/memcards/PuchiEmulator.ps2/BESCES-51719GAMEDATA/datos.bin",
		"Dolphin-x64/User/GC/EUR/Card A/01-GZLP-gczelda.gci", "Dolphin-x64/User/GC/EUR/Card A/01-GFZP-f_zero.dat.gci",
		"PPSSPP/memstick/PSP/SAVEDATA/ULES01556DATA00/datos.bin", "PPSSPP/memstick/PSP/SAVEDATA/OTRO00001/X",
		"DuckStation/memcards/Prueba psx (Europe)_1.mcd", "azahar/user/sdmc/Nintendo 3DS/0/0/title/00040000/00055d00/data/00000001/datos.bin",
		"RetroArch/saves/mGBA/Prueba gbc (Europe).srm", "RetroArch/saves/mGBA/Prueba gbc (Europe).rtc", "RetroArch/saves/Mupen64Plus-Next/Prueba n64 (Europe).srm",
		"RetroArch/saves/Beetle Saturn/Prueba saturn (Europe).bkr", "RetroArch/saves/Genesis Plus GX/Prueba mcd (Europe).brm", "RetroArch/saves/Flycast/Prueba dc (Europe).A1.bin",
		"RetroArch/saves/FinalBurn Neo/fbneo/Prueba neogeo (Europe).memcard",
	} {
		if !hay(filepath.Join(b, f)) {
			t.Error("falta", f)
		}
	}
	if !hay(filepath.Join(d, "casa/AppData/Roaming/Vita3K/Vita3K/ux0/user/00/savedata/PCSB00245/datos.bin")) {
		t.Error("falta la de Vita")
	}
	// Otra vez, ya son iguales
	p = abrirPrograma()
	m, err = p.mirar()
	bien(t, err)
	for s, x := range decisiones(m) {
		if x != dIgual {
			t.Fatal(s, x)
		}
	}
	// Se juega a uno de PlayStation 2 y se lleva
	poner(t, filepath.Join(b, "PCSX2/memcards/PuchiEmulator.ps2/BESCES-51719GAMEDATA/datos.bin"), []byte("he jugado"))
	n, nuevo, err := p.llevar(cerrados)
	bien(t, err)
	if n != 14 || !nuevo {
		t.Fatal(n, nuevo)
	}
	if _, nuevo, _ = p.llevar(cerrados); nuevo {
		t.Fatal("ha hecho otro fichero sin cambios")
	}
	es, _ := os.ReadDir(carpetaPartidas(p.c))
	ultimo := ""
	for _, x := range es {
		if strings.HasPrefix(x.Name(), deWindows) {
			ultimo = x.Name()
		}
	}
	z, err := os.ReadFile(filepath.Join(carpetaPartidas(p.c), ultimo))
	bien(t, err)
	_, vuelta, err := leerPaquete(z)
	bien(t, err)
	_, ida, _ := leerPaquete(delIPhoneDePrueba(t, d, "2026-12-27 12.00.00"))
	for _, v := range vuelta {
		i := slices.IndexFunc(ida, func(x Partida) bool { return x.ID == v.ID })
		dec := decidir(v.Huella, v.Previas, ida[i].Huella, ida[i].Previas)
		esperado := dIgual
		if v.Sistema == "ps2" {
			esperado = dEntra
		}
		if dec != esperado {
			t.Error(v.Sistema, dec)
		}
	}
	// Con el fichero viejo del iPhone, manda lo de aquí
	m, _ = abrirPrograma().mirar()
	if x := decisiones(m)["ps2"]; x != dQueda {
		t.Fatal(x)
	}
}

func TestChoqueYDeshacer(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	sitio := filepath.Join(d, emus, "RetroArch/saves/mGBA/Prueba gba (Europe).srm")
	poner(t, sitio, []byte("mi partida de la Ally"))
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	if x := decisiones(m)["gba"]; x != dChoque {
		t.Fatal(x)
	}
	r, err := p.traer(m, nil, cerrados)
	bien(t, err)
	if len(r.Choques) != 1 || len(r.Puestas) != 13 {
		t.Fatal(r)
	}
	if b, _ := os.ReadFile(sitio); string(b) != "mi partida de la Ally" {
		t.Fatal("se ha cambiado sin preguntar")
	}
	m, _ = p.mirar()
	r, err = p.traer(m, map[string]string{"gba:id-gba": "iphone"}, cerrados)
	bien(t, err)
	if len(r.Puestas) != 1 {
		t.Fatal(r)
	}
	x, err := p.deshacer(cerrados)
	bien(t, err)
	if b, _ := os.ReadFile(sitio); x.Partidas != 1 || string(b) != "mi partida de la Ally" {
		t.Fatal(x, string(b))
	}
	// Deshecho, no vuelve a entrar sola: manda la de aquí
	m, _ = p.mirar()
	if x := decisiones(m)["gba"]; x != dQueda {
		t.Fatal(x)
	}
	// Si era una que solo iba por delante en el iPhone, al deshacerla se pregunta
	otro := filepath.Join(d, emus, "RetroArch/saves/Mupen64Plus-Next/Prueba n64 (Europe).srm")
	poner(t, otro, []byte("otra"))
	k := p.e.Juegos["n64:id-n64"]
	k.Previas = nil
	m, _ = p.mirar()
	if x := decisiones(m)["n64"]; x != dChoque {
		t.Fatal(x)
	}
	_, err = p.traer(m, map[string]string{"n64:id-n64": "windows"}, cerrados)
	bien(t, err)
	m, _ = p.mirar()
	if x := decisiones(m)["n64"]; x != dQueda {
		t.Fatal(x)
	}
}

func TestEmuladorAbiertoNoSeToca(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, _ := p.mirar()
	r, err := p.traer(m, nil, con("dolphin.exe"))
	bien(t, err)
	if !slices.Contains(r.Abiertos, "Dolphin") || len(r.Puestas) != 12 || p.e.UltimoIPhone != "" {
		t.Fatal(r, p.e.UltimoIPhone)
	}
	if hay(filepath.Join(d, emus, "Dolphin-x64/User/GC/EUR/Card A/01-GZLP-gczelda.gci")) {
		t.Fatal("ha escrito con Dolphin abierto")
	}
}

// tarjetaPs2DePrueba: una tarjeta de 8 MB con su formato, hecha a mano
func tarjetaPs2DePrueba(conEcc bool, datos map[string][]byte) []byte {
	le := binary.LittleEndian
	const clusters = 8192
	t := make([]byte, clusters*1024)
	copy(t, superbloquePs2())
	le.PutUint32(t[8*1024:], 9)
	for i := 1; i < 32; i++ {
		le.PutUint32(t[8*1024+i*4:], uint32(9+i))
	}
	fat := func(n int, v uint32) { le.PutUint32(t[(9+n/256)*1024+n%256*4:], v) }
	for i := 0; i < 8135; i++ {
		fat(i, 0x7fffffff)
	}
	libre := 0
	reservar := func(tam int) int {
		n := max(1, (tam+1023)/1024)
		p := libre
		// A saltos, para que la cadena no vaya seguida
		for i := 0; i < n; i++ {
			s := uint32(0xffffffff)
			if i < n-1 {
				s = 0x80000000 | uint32(p+(i+1)*2)
			}
			fat(p+i*2, s)
		}
		libre = p + n*2
		return p
	}
	poner := func(p int, b []byte) {
		for i := 0; i*1024 < len(b); i++ {
			copy(t[(41+p+i*2)*1024:], b[i*1024:min(len(b), (i+1)*1024)])
		}
	}
	entrada := func(modo uint16, tam, cluster int, n string) []byte {
		e := make([]byte, 512)
		le.PutUint16(e, modo)
		le.PutUint32(e[4:], uint32(tam))
		le.PutUint32(e[16:], uint32(cluster))
		e[0x18+4], e[0x18+5] = 27, 12
		le.PutUint16(e[0x18+6:], 2026)
		copy(e[0x40:], n)
		return e
	}
	raiz := reservar(3 * 512)
	var hijos []byte
	nombres := []string{}
	for n := range datos {
		nombres = append(nombres, n)
	}
	slices.Sort(nombres)
	cj := reservar((2 + len(nombres)) * 512)
	hijos = append(hijos, entrada(0x8427, 0, 0, ".")...)
	hijos = append(hijos, entrada(0x8427, 0, 0, "..")...)
	for _, n := range nombres {
		c := reservar(len(datos[n]))
		poner(c, datos[n])
		hijos = append(hijos, entrada(0x8497, len(datos[n]), c, n)...)
	}
	poner(cj, hijos)
	r := entrada(0x8427, 3, 0, ".")
	r = append(r, entrada(0x8427, 0, 0, "..")...)
	r = append(r, entrada(0x8427, 2+len(nombres), cj, "BESLES-50366")...)
	poner(raiz, r)
	if !conEcc {
		return t
	}
	var x []byte
	for i := 0; i < len(t); i += 512 {
		x = append(x, t[i:i+512]...)
		x = append(x, make([]byte, 16)...)
	}
	return x
}

func TestTarjetaDePcsx2(t *testing.T) {
	grande := bytes.Repeat([]byte("0123456789abcdef"), 5000)
	datos := map[string][]byte{"BESLES-50366": grande, "icon.sys": bytes.Repeat([]byte{7}, 964), "raro:1": []byte("x"), "vacio": {}}
	for _, ecc := range []bool{false, true} {
		d := ordenador(t)
		t.Setenv("PUCHI_UNIDAD", d)
		conTodos(t, d)
		b := filepath.Join(d, emus, "PCSX2")
		vieja := tarjetaPs2DePrueba(ecc, datos)
		poner(t, b+"/memcards/Mcd001.ps2", vieja)
		e := abrirPrograma().emulador("pcsx2")
		if e.destino.Problema() == "" {
			t.Fatal("no ve que es una tarjeta de un fichero")
		}
		bien(t, e.destino.Preparar())
		if m := e.destino.Problema(); m != "" {
			t.Fatal(m)
		}
		ini, _ := os.ReadFile(b + "/inis/PCSX2.ini")
		if !strings.Contains(string(ini), "Slot1_Filename = PuchiEmulator.ps2\r\n") || !strings.Contains(string(ini), "Theme = x") {
			t.Fatal(string(ini))
		}
		if z, _ := os.ReadFile(b + "/memcards/Mcd001.ps2"); !bytes.Equal(z, vieja) {
			t.Fatal("ha tocado la tarjeta de antes")
		}
		f, fecha, err := e.destino.Leer(&Conocido{Juego: Juego{Sistema: "ps2", Serie: "SLES50366"}})
		bien(t, err)
		if len(f) != 4 || !bytes.Equal(deRuta(f, "BESLES-50366/BESLES-50366"), grande) || deRuta(f, "BESLES-50366/raro%3A1") == nil {
			for _, x := range f {
				t.Log(x.Ruta, len(x.Datos))
			}
			t.Fatal("no ha pasado todo")
		}
		if fecha.UTC().Year() != 2026 {
			t.Fatal(fecha)
		}
	}
}

func TestDolphinConTarjeta(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	conTodos(t, d)
	u := filepath.Join(d, emus, "Dolphin-x64/User")
	raw, err := os.ReadFile("testdata/tarjeta.raw.z")
	bien(t, err)
	z, err := zlib.NewReader(bytes.NewReader(raw))
	bien(t, err)
	var b bytes.Buffer
	b.ReadFrom(z)
	poner(t, u+"/GC/MemoryCardA.EUR.raw", b.Bytes())
	// Sin decir qué hay en la ranura, Dolphin usa la carpeta, pero mientras no exista vale lo de la tarjeta: hay que verlo
	zelda := &Conocido{Juego: Juego{Sistema: "gc", Serie: "GZLP01"}}
	poner(t, u+"/Config/Dolphin.ini", []byte("[General]\nX = 1\n"))
	if f, fecha, err := abrirPrograma().emulador("dolphin").destino.Leer(zelda); err != nil || len(f) != 1 || fecha.IsZero() {
		t.Fatal("no ve la que Dolphin aún no ha pasado", f, err)
	}
	poner(t, u+"/Config/Dolphin.ini", []byte("[Core]\nSlotA = 1\nOtra = 3\n[General]\nX = 1\n"))
	e := abrirPrograma().emulador("dolphin")
	if e.destino.Problema() == "" {
		t.Fatal("no ve que es una tarjeta de un fichero")
	}
	bien(t, e.destino.Preparar())
	f, _, err := e.destino.Leer(&Conocido{Juego: Juego{Sistema: "gc", Serie: "GZLP01"}})
	bien(t, err)
	if e.destino.Problema() != "" || len(f) != 1 || f[0].Ruta != "01-GZLP-gczelda.gci" {
		t.Fatal(f)
	}
	if !hay(u + "/GC/EUR/Card A/01-GFZP-f_zero.dat.gci") {
		t.Fatal("no ha pasado la otra")
	}
	// Una copia vieja de la misma partida, hecha a mano: vale la última y la copia no se toca
	vieja := slices.Clone(f[0].Datos)
	binary.BigEndian.PutUint32(vieja[0x28:], 5)
	poner(t, u+"/GC/EUR/Card A/copia.gci", vieja)
	g, _, err := e.destino.Leer(zelda)
	bien(t, err)
	if len(g) != 1 || !bytes.Equal(g[0].Datos, f[0].Datos) {
		t.Fatal("no se queda con la última")
	}
	bien(t, e.destino.Escribir(zelda, f, time.Now()))
	if leido(t, u+"/GC/EUR/Card A/copia.gci") != string(vieja) {
		t.Fatal("ha tocado la copia")
	}
}

// La copia lleva las partidas de todos los emuladores, también las que no están en el iPhone, y nada más
func TestCopiaDeTodo(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	conTodos(t, d)
	b := filepath.Join(d, emus)
	poner(t, b+"/PCSX2/memcards/Mcd001.ps2", []byte("tarjeta"))
	poner(t, b+"/PCSX2/sstates/juego.p2s", []byte("rapido"))
	poner(t, b+"/rpcs3/rpcs3.exe", nil)
	poner(t, b+"/rpcs3/dev_hdd0/home/00000001/savedata/BLES00001/DATA", []byte("ps3"))
	poner(t, b+"/rpcs3/dev_hdd0/game/BLES00001/EBOOT.BIN", []byte("juego"))
	poner(t, b+"/xenia/xenia_canary.exe", nil)
	poner(t, b+"/xenia/content/B13EBABE/4D5307E6/00000001/partida/x", []byte("360"))
	poner(t, b+"/xenia/content/0000000000000000/4D5307E6/00007000/juego", []byte("juego"))
	poner(t, d+"/casa/AppData/Roaming/Ryujinx/bis/user/save/0000000000000001/0/x", []byte("switch"))
	poner(t, d+"/casa/AppData/Roaming/Ryujinx/system/prod.keys", []byte("claves"))
	poner(t, d+"/Emulacion/NDS/Hotel.nds", []byte("rom"))
	poner(t, d+"/Emulacion/NDS/Hotel.sav", []byte("nds"))
	p := abrirPrograma()
	r, err := p.copiarTodo()
	bien(t, err)
	if !r.Nueva || r.SinCopiar > 0 {
		t.Fatal(r)
	}
	z, err := zip.OpenReader(filepath.Join(carpetaCopias(p.c), p.copias()[0]))
	bien(t, err)
	defer z.Close()
	n := []string{}
	for _, f := range z.File {
		n = append(n, f.Name)
	}
	todo := strings.Join(n, "\n")
	for _, x := range []string{"pcsx2/memcards/Mcd001.ps2", "rpcs3/dev_hdd0/home/00000001/savedata/BLES00001/DATA", "xenia/content/B13EBABE/4D5307E6/00000001/partida/x", "ryujinx/bis/user/save/0000000000000001/0/x", "Hotel.sav", "ppsspp/PSP/SAVEDATA/OTRO00001/X"} {
		if !strings.Contains(todo, x) {
			t.Error("falta", x)
		}
	}
	for _, x := range []string{"EBOOT", "00007000", "prod.keys", "Hotel.nds", "p2s"} {
		if strings.Contains(todo, x) {
			t.Error("sobra", x)
		}
	}
	if r, _ = p.copiarTodo(); r.Nueva {
		t.Fatal("ha hecho otra copia sin cambios")
	}
	// Se pierde la partida y se recupera
	copia := p.copias()[0]
	partida := b + "/rpcs3/dev_hdd0/home/00000001/savedata/BLES00001/DATA"
	poner(t, partida, []byte("rota"))
	time.Sleep(1100 * time.Millisecond)
	if _, err := p.recuperar(copia, "rpcs3", con("rpcs3.exe")); err == nil {
		t.Fatal("recupera con el emulador abierto")
	}
	c, err := p.recuperar(copia, "rpcs3", cerrados)
	bien(t, err)
	if x, _ := os.ReadFile(partida); c != 1 || string(x) != "ps3" {
		t.Fatal(c, string(x))
	}
	if len(p.copias()) != 2 {
		t.Fatal("no ha guardado lo que había antes de recuperar")
	}
}

func TestDetalles(t *testing.T) {
	for r, v := range map[string]bool{"a/b": true, "../a": false, "a/../b": false, "/a": false, "c:/a": false, "a/con": false, "a.": false, "a\\b": false, "": false, "a//b": false} {
		if rutaSegura(r) != v {
			t.Error(r)
		}
	}
	var b bytes.Buffer
	b.WriteString("#RZIPv\x01#")
	datos := bytes.Repeat([]byte("abc"), 5000)
	binary.Write(&b, binary.LittleEndian, uint32(8192))
	binary.Write(&b, binary.LittleEndian, uint64(len(datos)))
	for i := 0; i < len(datos); i += 8192 {
		var z bytes.Buffer
		w := zlib.NewWriter(&z)
		w.Write(datos[i:min(len(datos), i+8192)])
		w.Close()
		binary.Write(&b, binary.LittleEndian, uint32(z.Len()))
		b.Write(z.Bytes())
	}
	if x, err := sinRzip(b.Bytes()); err != nil || !bytes.Equal(x, datos) {
		t.Error("rzip", err)
	}
	if _, err := sinRzip(b.Bytes()[:60]); err == nil {
		t.Error("un rzip a medias ha pasado")
	}
	d := t.TempDir()
	for i := 0; i < 14; i++ {
		poner(t, filepath.Join(d, deWindows+time.Date(2026, 12, 1+i, 0, 0, 0, 0, time.Local).Format(formaFecha)+".zip"), nil)
	}
	poner(t, filepath.Join(d, deWindows+"mío.zip"), nil)
	limpiarViejos(d, deWindows, 10)
	if es, _ := os.ReadDir(d); len(es) != 11 {
		t.Error(len(es))
	}
}

// El paquete que hace Windows, para que la app compruebe que lo lee (src/lib/sincro/sincro.test.ts)
func TestDejaLaMuestra(t *testing.T) {
	if os.Getenv("PUCHI_MUESTRAS") == "" {
		t.Skip("solo con PUCHI_MUESTRAS")
	}
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	poner(t, filepath.Join(d, emus, "RetroArch/saves/mGBA/Prueba gbc (Europe).srm"), bytes.Repeat([]byte{9}, 32768))
	_, _, err = p.llevar(cerrados)
	bien(t, err)
	es, _ := os.ReadDir(carpetaPartidas(p.c))
	for _, x := range es {
		if strings.HasPrefix(x.Name(), deWindows) {
			b, err := os.ReadFile(filepath.Join(carpetaPartidas(p.c), x.Name()))
			bien(t, err)
			bien(t, os.WriteFile("testdata/de-windows.zip", b, 0o644))
		}
	}
}

/* ---- Lo que encontró la revisión del 27/12: cada caso podía perder una partida o dejarla sin llegar ---- */

func leido(t *testing.T, ruta string) string {
	t.Helper()
	b, err := os.ReadFile(ruta)
	bien(t, err)
	return string(b)
}

// enRed: si lo que había en un fichero está guardado
func enRed(texto string) bool {
	hay := false
	filepath.WalkDir(filepath.Join(carpetaPrevias(), carpetaRed), func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			if b, _ := os.ReadFile(p); string(b) == texto {
				hay = true
			}
		}
		return nil
	})
	return hay
}

func traido(t *testing.T) (*Programa, string) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	return p, filepath.Join(d, emus)
}

func TestDeshacerNoPisaLoJugado(t *testing.T) {
	p, b := traido(t)
	gba, n64 := b+"/RetroArch/saves/mGBA/Prueba gba (Europe).srm", b+"/RetroArch/saves/Mupen64Plus-Next/Prueba n64 (Europe).srm"
	duck := b + "/DuckStation/memcards/Prueba psx (Europe)_1.mcd"
	deN64 := leido(t, n64)
	poner(t, gba, []byte("toda la semana jugando"))
	x, err := p.deshacer(cerrados)
	bien(t, err)
	if len(x.Jugadas) != 1 || x.Partidas != 13 || leido(t, gba) != "toda la semana jugando" {
		t.Fatal(x)
	}
	// Lo que antes no existía se quita entero, sin dejar ficheros vacíos
	if hay(n64) || hay(duck) {
		t.Fatal("quedan ficheros de partidas que no había")
	}
	// Y se puede volver a lo de ahora
	x, err = p.deshacer(cerrados)
	bien(t, err)
	if x.Partidas != 13 || leido(t, n64) != deN64 {
		t.Fatal(x)
	}
}

func TestLaMismaPartidaParaDosJuegos(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	_, ps, err := leerPaquete(delIPhoneDePrueba(t, d, "2026-12-27 12.00.00"))
	bien(t, err)
	i := slices.IndexFunc(ps, func(x Partida) bool { return x.ID == "id-gc" })
	uno := ps[i]
	dos := uno
	dos.ID, dos.Nombre, dos.Fecha = "id-disco-2", "Disco 2", uno.Fecha+1000
	dos.Contenido = []Fichero{{uno.Contenido[0].Ruta, append(slices.Clone(uno.Contenido[0].Datos[:9000]), uno.Contenido[0].Datos[9000:]...)}}
	dos.Contenido[0].Datos[9000] ^= 1
	dos.Huella = huella("gc", dos.Contenido)
	b, err := hacerPaquete([]Partida{uno, dos}, time.Now())
	bien(t, err)
	poner(t, filepath.Join(carpetaPartidas(p.c), delIPhone+"2026-12-27 13.00.00.zip"), b)
	m, err := p.mirar()
	bien(t, err)
	que := map[string]string{}
	for _, f := range m.Filas {
		que[f.Nombre] = f.Decision
	}
	if que["Disco 2"] != dEntra || que[uno.Nombre] != "no" {
		t.Fatal(que)
	}
	_, err = p.traer(m, nil, cerrados)
	bien(t, err)
	if n, _, err := p.llevar(cerrados); err != nil || n != 1 {
		t.Fatal("ha llevado la misma para los dos", n, err)
	}
}

func TestRetroArchPorCarpetaYNucleo(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	b := filepath.Join(d, emus)
	poner(t, b+"/RetroArch/retroarch.cfg", []byte("sort_savefiles_enable = \"true\"\nsort_savefiles_by_content_enable = \"true\"\n"))
	poner(t, d+"/Emulacion/GBA/Prueba gba (Europe).gba", []byte("rom"))
	mia := b + "/RetroArch/saves/GBA/mGBA/Prueba gba (Europe).srm"
	poner(t, mia, []byte("mía"))
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	if x := decisiones(m)["gba"]; x != dChoque {
		t.Fatal(x)
	}
	// Aunque algo la tapara, lo que había en el fichero queda guardado
	_, err = p.traer(m, map[string]string{"gba:id-gba": "iphone"}, cerrados)
	bien(t, err)
	if leido(t, mia) == "mía" || !enRed("mía") {
		t.Fatal("sin copia de la que había")
	}
}

func TestSeAbreMientrasTanto(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, _ := p.mirar()
	n := 0
	r, err := p.traer(m, nil, func() (map[string]bool, error) {
		n++
		return map[string]bool{"dolphin.exe": n > 14}, nil
	})
	bien(t, err)
	if !slices.Contains(r.Abiertos, "Dolphin") || hay(filepath.Join(d, emus, "Dolphin-x64/User/GC/EUR/Card A/01-GZLP-gczelda.gci")) {
		t.Fatal(r)
	}
	// Si Windows no dice qué hay abierto, no se escribe
	if _, err := p.traer(m, nil, func() (map[string]bool, error) { return nil, os.ErrPermission }); err == nil {
		t.Fatal("escribe sin saber si está abierto")
	}
	if _, _, err := p.llevar(con("dolphin.exe")); err == nil {
		t.Fatal("lleva con Dolphin abierto")
	}
}

func TestLoQueNoSeLeeNoSePisa(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	b := filepath.Join(d, emus)
	// Un enlace roto hacia sí mismo: está, pero no se puede leer
	malo := func(ruta string) {
		os.MkdirAll(filepath.Dir(ruta), 0o755)
		bien(t, os.Symlink(filepath.Base(ruta), ruta))
	}
	malo(b + "/DuckStation/memcards/Prueba psx (Europe)_1.mcd")
	malo(b + "/Dolphin-x64/User/GC/EUR/Card A/01-GZLP-gczelda.gci")
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	for _, f := range m.Filas {
		if (f.Sistema == "psx" || f.Sistema == "gc") && f.Decision != "no" {
			t.Fatal(f.Nombre, f.Decision)
		}
	}
	if err := escribirFechado(b+"/DuckStation/memcards/Prueba psx (Europe)_1.mcd", []byte("x"), time.Now()); err == nil {
		t.Fatal("ha pisado lo que no se podía leer")
	}
	os.Remove(b + "/PCSX2/memcards/Mcd001.ps2")
	malo(b + "/PCSX2/memcards/Mcd001.ps2")
	bien(t, cambiarIni(b+"/PCSX2/inis/PCSX2.ini", "MemoryCards", "Slot1_Filename", "Mcd001.ps2"))
	if err := p.emulador("pcsx2").destino.Preparar(); err == nil {
		t.Fatal("prepara una tarjeta vacía")
	}
	if !strings.Contains(leido(t, b+"/PCSX2/inis/PCSX2.ini"), "Mcd001.ps2") {
		t.Fatal("ha cambiado los ajustes")
	}
}

func TestPrepararOtraVez(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	conTodos(t, d)
	b := filepath.Join(d, emus, "PCSX2")
	e := abrirPrograma().emulador("pcsx2")
	leer := func() string {
		f, _, err := e.destino.Leer(&Conocido{Juego: Juego{Sistema: "ps2", Serie: "SLES50366"}})
		bien(t, err)
		return string(deRuta(f, "BESLES-50366/BESLES-50366"))
	}
	for _, v := range []string{"primera", "segunda"} {
		poner(t, b+"/memcards/Mcd001.ps2", tarjetaPs2DePrueba(false, map[string][]byte{"BESLES-50366": []byte(v)}))
		bien(t, cambiarIni(b+"/inis/PCSX2.ini", "MemoryCards", "Slot1_Filename", "Mcd001.ps2"))
		bien(t, e.destino.Preparar())
		if x := leer(); x != v {
			t.Fatal(x)
		}
	}
}

func TestLaDeOtroJuegoNoEntra(t *testing.T) {
	p, _ := traido(t)
	_, ps, err := leerPaquete(func() []byte { b, _ := os.ReadFile("testdata/del-iphone.zip"); return b }())
	bien(t, err)
	i := slices.IndexFunc(ps, func(x Partida) bool { return x.ID == "id-gc" })
	if err := p.emulador("dolphin").destino.Escribir(p.e.Juegos["gc:id-gcf"], ps[i].Contenido, time.Now()); err == nil {
		t.Fatal("ha puesto una partida de Zelda como de F-Zero")
	}
}

func TestDuckStationConSuTitulo(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	conTodos(t, d)
	b := filepath.Join(d, emus, "DuckStation")
	poner(t, b+"/settings.ini", []byte("[MemoryCards]\nCard1Type = PerGameTitle\n"))
	e := abrirPrograma().emulador("duckstation")
	j := &Conocido{Juego: Juego{Sistema: "psx", Nombre: "Xeno", Base: "Xeno", Serie: "SLUS00664"}}
	if _, _, err := e.destino.Leer(j); err == nil {
		t.Fatal("la pone con un nombre que DuckStation no mira")
	}
	tarjeta := func(v byte) []byte {
		c := make([]byte, 0x20000)
		c[128] = 0x51
		copy(c[138:], "BASLUS-00664XENO")
		c[0x2000] = v
		return c
	}
	bien(t, escribirFechado(b+"/memcards/Xeno_1.mcd", tarjeta(1), time.Now().Add(-time.Hour)))
	poner(t, b+"/memcards/Xenogears (USA)_1.mcd", tarjeta(2))
	f, _, err := e.destino.Leer(j)
	bien(t, err)
	if f[0].Datos[0x2000] != 2 {
		t.Fatal("no lee la última que se ha jugado")
	}
	// Una más vieja del iPhone, elegida por el usuario, tiene que quedar como la de ahora
	bien(t, e.destino.Escribir(j, []Fichero{{ficheroPartida, tarjeta(3)}}, time.Now().Add(-48*time.Hour)))
	if f, _, _ = e.destino.Leer(j); f[0].Datos[0x2000] != 3 {
		t.Fatal("no lee la que se acaba de poner")
	}
	// La tarjeta de la segunda parte lleva copiada la partida de la primera: no es la suya
	otra := tarjeta(9)
	copy(otra[128+10:], "BASLUS-00958XENO2")
	otra[256] = 0x51
	copy(otra[256+10:], "BASLUS-00664XENO")
	poner(t, b+"/memcards/Xenogears 2 (USA)_1.mcd", otra)
	if f, _, _ = e.destino.Leer(j); f[0].Datos[0x2000] != 3 {
		t.Fatal("lee la tarjeta de otro juego")
	}
}

func TestUnNombreRaroNoParaElResto(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	hacer := func(id, sistema, ruta string) Partida {
		f := []Fichero{{ruta, []byte("x")}}
		return Partida{Juego: Juego{ID: id, Nombre: id, Sistema: sistema, Base: id, Serie: map[string]string{"ps2": "SLES50366", "psp": "ULES01556"}[sistema], Huella: huella(sistema, f), Fecha: 1}, Contenido: f}
	}
	b, err := hacerPaquete([]Partida{hacer("a", "ps2", "BESLES-50366/raro<1|."), hacer("b", "psp", "ULES01556/raro|"), hacer("c", "ps2", "../fuera")}, time.Now())
	bien(t, err)
	poner(t, filepath.Join(carpetaPartidas(p.c), delIPhone+"2026-12-27 13.00.00.zip"), b)
	m, err := p.mirar()
	bien(t, err)
	q := []string{}
	for _, f := range m.Filas {
		q = append(q, f.Decision)
	}
	if strings.Join(q, " ") != "entra no no" {
		t.Fatal(q)
	}
	r, err := p.traer(m, nil, cerrados)
	bien(t, err)
	if len(r.Puestas) != 1 || !hay(filepath.Join(d, emus, "PCSX2/memcards/PuchiEmulator.ps2/BESLES-50366/raro_1__")) {
		t.Fatal(r)
	}
}

func TestRetroArchConUnaParaTodos(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	bien(t, os.RemoveAll(filepath.Join(d, emus, "RetroArch/config")))
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, _ := p.mirar()
	for _, s := range []string{"mcd", "dc", "neogeo"} {
		if x := decisiones(m)[s]; !strings.HasPrefix(x, "no en RetroArch, opciones del núcleo") {
			t.Error(s, x)
		}
	}
}

func TestRecuperarGuardaLosRapidos(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	conTodos(t, d)
	b := filepath.Join(d, emus)
	poner(t, b+"/PCSX2/memcards/Mcd001.ps2", []byte("tarjeta"))
	poner(t, b+"/PCSX2/sstates/juego.p2s", []byte("rápido viejo"))
	p := abrirPrograma()
	p.c.ConRapidos = true
	_, err := p.copiarTodo()
	bien(t, err)
	p.c.ConRapidos = false
	copia := p.copias()[0]
	poner(t, b+"/PCSX2/sstates/juego.p2s", []byte("rápido nuevo"))
	time.Sleep(1100 * time.Millisecond)
	_, err = p.recuperar(copia, "pcsx2", cerrados)
	bien(t, err)
	if leido(t, b+"/PCSX2/sstates/juego.p2s") != "rápido viejo" || !enRed("rápido nuevo") || p.c.ConRapidos {
		t.Fatal("no queda el que había")
	}
}

func TestElegidaVaPorDelante(t *testing.T) {
	d := ordenador(t)
	t.Setenv("PUCHI_UNIDAD", d)
	p := preparado(t, d)
	poner(t, filepath.Join(d, emus, "RetroArch/saves/mGBA/Prueba gba (Europe).srm"), []byte("mía"))
	delIPhoneDePrueba(t, d, "2026-12-27 12.00.00")
	m, err := p.mirar()
	bien(t, err)
	k := p.e.Juegos["gba:id-gba"]
	for i := 0; i < maxPrevias; i++ {
		k.Previas = append(k.Previas, strings.Repeat("a", 14)+string(rune('a'+i/26))+string(rune('a'+i%26)))
	}
	_, err = p.traer(m, map[string]string{"gba:id-gba": "windows"}, cerrados)
	bien(t, err)
	m, _ = p.mirar()
	if x := decisiones(m)["gba"]; x != dQueda {
		t.Fatal(x)
	}
}
