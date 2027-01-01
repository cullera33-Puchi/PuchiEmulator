package main

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var ps5DePrueba = Mando{Sdl: true, Nombre: "DualSense Wireless Controller", Guid: "0300aabb4c050000e60c000000006800", Vid: 0x54c, Pid: 0xce6,
	Atado: map[string]string{"b0": "button:1", "b1": "button:2", "b2": "button:0", "b3": "button:3", "b4": "button:8", "b6": "button:9", "b7": "button:10", "b8": "button:11", "b9": "button:4", "b10": "button:5", "b11": "hat:0,direction:up", "a0": "axis:0", "a1": "axis:1", "a2": "axis:2", "a3": "axis:5", "a4": "axis:3", "a5": "axis:4"}}

func TestMandoSwitch(t *testing.T) {
	r := ps5DePrueba.ryubing(nil)
	// Los bytes de SDL en el orden de un GUID de Windows, sin los dos de la suma del nombre
	if r["id"] != "0-00000003-054c-0000-e60c-000000006800" {
		t.Fatal(r["id"])
	}
	der, izq := r["right_joycon"].(map[string]any), r["left_joycon"].(map[string]any)
	// La A de la Switch, a la derecha
	if der["button_a"] != "B" || der["button_b"] != "A" || izq["button_zl"] != "LeftTrigger" || der["button_plus"] != "Plus" || r["left_joycon_stick"].(map[string]any)["stick_button"] != "LeftStick" {
		t.Fatal(r)
	}
	n := ps5DePrueba
	n.Vid = 0x57e
	if x := n.ryubing(nil)["right_joycon"].(map[string]any); x["button_a"] != "A" || x["button_x"] != "X" {
		t.Fatal(x)
	}
	// Con los botones cambiados, y uno sin nada
	if x := ps5DePrueba.ryubing(Botones{"A": {3}})["right_joycon"].(map[string]any); x["button_a"] != "Y" || x["button_b"] != "Unbound" {
		t.Fatal(x)
	}
	v := map[string]string{}
	for _, l := range ps5DePrueba.eden(nil) {
		v[l[0]] = l[1]
	}
	de := `"engine:sdl,port:0,guid:030000004c050000e60c000000006800,`
	for k, q := range map[string]string{
		"player_0_button_a": de + `button:2"`, "player_0_button_zr": de + `axis:4,threshold:0.5,invert:+"`, "player_0_button_dup": de + `hat:0,direction:up"`,
		"player_0_button_ddown": "[empty]", "player_0_rstick": de + `axis_x:2,axis_y:5,offset_x:0,offset_y:0,invert_x:+,invert_y:+,deadzone:0.10"`,
	} {
		if v[k] != q {
			t.Fatal(k, v[k])
		}
	}
}

// nsp: un fichero de prueba con la forma de uno de la consola y nada dentro
func nsp(nombres ...string) []byte {
	var tabla, letras []byte
	for i, n := range nombres {
		b := make([]byte, 24)
		binary.LittleEndian.PutUint64(b[8:], uint64(i+1)*100)
		binary.LittleEndian.PutUint32(b[16:], uint32(len(letras)))
		tabla, letras = append(tabla, b...), append(letras, append([]byte(n), 0)...)
	}
	c := make([]byte, 16)
	copy(c, "PFS0")
	binary.LittleEndian.PutUint32(c[4:], uint32(len(nombres)))
	binary.LittleEndian.PutUint32(c[8:], uint32(len(letras)))
	return append(append(c, tabla...), letras...)
}

func TestSwitchEntera(t *testing.T) {
	d := ordenador(t)
	c := leerConfig()
	juegos := filepath.Join(carpetaJuegos(c), "Switch")
	for clave, exe := range map[string]string{"Ryubing": "Ryujinx.exe", "Eden": "eden.exe"} {
		poner(t, filepath.Join(carpetaJuegos(c), "Emuladores", clave, exe), nil)
		bien(t, dejarListo(map[string]string{"Ryubing": "ryujinx", "Eden": "eden"}[clave], filepath.Join(carpetaJuegos(c), "Emuladores", clave)))
	}
	c.CarpetasEmuladores = []string{filepath.Join(carpetaJuegos(c), "Emuladores")}
	p := &Programa{c: c, es: buscarEmuladores(c)}
	ry, ed := p.emulador("ryujinx"), p.emulador("eden")
	if ry == nil || ed == nil {
		t.Fatal("no se ven", d)
	}
	if faltaSwitch(ry) != "claves" || ponerSwitch(c, ry) == nil {
		t.Fatal("sin claves tiene que decirlo")
	}
	poner(t, filepath.Join(juegos, "Sistema", "prod.keys"), []byte("inventada = 00"))
	if err := ponerSwitch(c, ry); err == nil || faltaSwitch(ry) != "firmware" {
		t.Fatal(err)
	}
	// El firmware, en un .zip: unas piezas sueltas y otras en su carpeta
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for i := range 130 {
		n := fmt.Sprintf("%032x.nca", i)
		if i%2 == 1 {
			n = fmt.Sprintf("%032x.cnmt.nca", i)
		}
		if i%3 == 0 {
			n += "/00"
		}
		f, _ := z.Create(n)
		fmt.Fprint(f, i)
	}
	z.Close()
	poner(t, filepath.Join(juegos, "Sistema", "Firmware 1.zip"), b.Bytes())
	for _, e := range []*Emulador{ry, ed} {
		bien(t, ponerSwitch(c, e))
		bien(t, faltaBios(e, "switch"))
		// Otra vez encima
		bien(t, ponerSwitch(c, e))
	}
	for _, f := range []string{filepath.Join(firmwareSwitch(ry), fmt.Sprintf("%032x.nca", 5), "00"), filepath.Join(firmwareSwitch(ed), fmt.Sprintf("%032x.cnmt.nca", 5))} {
		if x, err := os.ReadFile(f); err != nil || string(x) != "5" {
			t.Fatal(f, err)
		}
	}
	// Una actualización y un contenido: no son otros juegos, y se le dan a cada emulador a su manera
	act, dlc := filepath.Join(juegos, "Actualizaciones", "Parche.nsp"), filepath.Join(juegos, "Actualizaciones", "Contenido.nsp")
	poner(t, act, nsp("0100f2c0115b68000000000000000005.tik", "a.cnmt.nca", "b.nca"))
	poner(t, dlc, nsp("0100f2c0115b70010000000000000005.tik", "c.nca", "d.nca", "e.cnmt.nca"))
	poner(t, filepath.Join(juegos, "Juego.nsp"), nsp("f.nca"))
	if l := juegosNuevos(c, nil); len(l) != 1 || l[0].Nombre != "Juego.nsp" {
		t.Fatal(l)
	}
	for range 2 {
		bien(t, ponerExtras(ry, extrasSwitch(c)))
	}
	ficha := filepath.Join(ry.Datos, "games", "0100f2c0115b6000")
	var v struct {
		Selected string
		Paths    []string
	}
	x, _ := os.ReadFile(filepath.Join(ficha, "updates.json"))
	bien(t, json.Unmarshal(x, &v))
	if v.Selected != act || len(v.Paths) != 1 {
		t.Fatal(string(x))
	}
	x, _ = os.ReadFile(filepath.Join(ficha, "dlc.json"))
	if t2 := string(x); !strings.Contains(t2, `"/d.nca"`) || !strings.Contains(t2, fmt.Sprint(uint64(0x0100f2c0115b7001))) || strings.Count(t2, "is_enabled") != 1 {
		t.Fatal(t2)
	}
	// Los ajustes del juego, y después los de antes
	antes, _ := os.ReadFile(filepath.Join(ry.Datos, "Config.json"))
	a, err := ponerJuego(ry, Imagen{Escala: 2, Mejora: "nitida", Consola: "tele", mando: ps5DePrueba}, nil)
	if err != nil || len(a) != 0 {
		t.Fatal(a, err)
	}
	var j map[string]any
	x, _ = os.ReadFile(filepath.Join(ry.Datos, "Config.json"))
	bien(t, json.Unmarshal(x, &j))
	if j["res_scale"] != 2.0 || j["scaling_filter"] != "Fsr" || j["docked_mode"] != true || len(j["input_config"].([]any)) != 1 || j["version"] != 73.0 {
		t.Fatal(string(x))
	}
	volverImagen()
	if x, _ = os.ReadFile(filepath.Join(ry.Datos, "Config.json")); !bytes.Equal(x, antes) {
		t.Fatal("no ha vuelto")
	}
	_, err = ponerJuego(ed, Imagen{Escala: 3, Mejora: "bordes", Consola: "portatil", extras: carpetaExtras(c), mando: ps5DePrueba}, nil)
	bien(t, err)
	i := leerIni(filepath.Join(ed.Datos, "config", "qt-config.ini"))
	if i["Renderer/resolution_setup"] != "7" || i[`Renderer/resolution_setup\default`] != "false" || i["System/use_docked_mode"] != "0" || i[`UI/Paths\external_content_dirs\size`] != "1" || i[`UI/Paths\external_content_dirs\1\path`] != filepath.ToSlash(carpetaExtras(c)) || !strings.Contains(i["Controls/player_0_button_a"], "button:2") {
		t.Fatal(i)
	}
	volverImagen()
}

func TestFicheroDeSwitch(t *testing.T) {
	l := []string{"Eden-Linux-v0.2.1-amd64-clang-pgo.zip", "Eden-Windows-v0.2.1-amd64-clang-pgo.zip", "Eden-Windows-v0.2.1-rog-ally-clang-pgo.zip"}
	if ficheroDe("eden", l, false) != 1 || ficheroDe("eden", l, true) != 2 || ficheroDe("ryujinx", []string{"ryujinx-1.4.0-linux_x64.tar.gz", "ryujinx-1.4.0-win_x64.zip"}, true) != 1 || ficheroDe("ryujinx", l, true) != -1 {
		t.Fatal("no es ese")
	}
}

func TestWiiUyPaquetes(t *testing.T) {
	ordenador(t)
	c := leerConfig()
	wiiu := filepath.Join(carpetaJuegos(c), "WiiU", "Juego con espacios")
	poner(t, filepath.Join(wiiu, "code", "juego.rpx"), []byte("x"))
	poner(t, filepath.Join(wiiu, "meta", "meta.xml"), []byte("<menu><title_id type=\"hexBinary\">0005000012345600</title_id><longname_en type=\"string\">Game &amp;\nMore</longname_en><longname_es type=\"string\"></longname_es></menu>"))
	act := filepath.Join(carpetaJuegos(c), "WiiU", "Parche")
	poner(t, filepath.Join(act, "code", "juego.rpx"), []byte("x"))
	poner(t, filepath.Join(act, "meta", "meta.xml"), []byte("<title_id>0005000e12345600</title_id>"))
	// Un juego de la tienda de PlayStation 3, y la actualización de uno en disco
	pkg := func(id string) []byte { b := make([]byte, 0x80); copy(b, "\x7fPKG"); copy(b[0x30:], id); return b }
	poner(t, filepath.Join(carpetaJuegos(c), "PS3", "Juego.pkg"), pkg("EP0000-NPEB00001_00-0000000000000000"))
	poner(t, filepath.Join(carpetaJuegos(c), "PS3", "Parche.pkg"), pkg("EP0000-BLES00001_00-0000000000000000"))
	l := juegosNuevos(c, nil)
	if len(l) != 2 || l[0].Nombre != "Juego con espacios.wiiu" || l[0].Titulo != "Game & More" || l[1].Serie != "NPEB00001" {
		t.Fatal(l)
	}
	if h := hallar(&JuegoApp{Sistema: "wiiu", Fichero: l[0].Nombre}); h == nil || h.Ruta != wiiu {
		t.Fatal(h)
	}
	if _, err := identificar(wiiu); err != nil {
		t.Fatal(err)
	}
	// La resolución: 720 líneas por paso, y solo la de la tele
	reglas := "[Definition]\ntitleIds = 0\n[Preset]\nname = 1280x720 (Default)\ncategory = TV Resolution\ndefault = 1\n\n[Preset]\nname = 2560x1440\ncategory = TV Resolution\n[Preset]\nname = 3440x1440\ncategory = TV Resolution\n[Preset]\nname = 5120x2880\ncategory = Shadow Resolution\n[TextureRedefine]\nname = 7680x4320\n"
	for escala, q := range map[int]string{1: "1280x720 (Default)", 2: "2560x1440", 4: "2560x1440"} {
		if k, n := presetDe(reglas, escala); k != "TV Resolution" || n != q {
			t.Fatal(escala, k, n)
		}
	}
	e := &Emulador{Datos: t.TempDir()}
	for i := range 21 {
		poner(t, filepath.Join(carpetaPaquetes(e), fmt.Sprintf("Juego%d", i), "Graphics", "rules.txt"), []byte(reglas))
	}
	suyo := `<?xml version="1.0"?>
<content>
	<GraphicPack>
		<Entry filename="graphicPacks/downloadedGraphicPacks/Juego3/Graphics/rules.txt"><Preset><preset>1280x720</preset></Preset></Entry>
		<Entry filename="graphicPacks/otro/rules.txt"/>
	</GraphicPack>
	<fullscreen>true</fullscreen>
</content>
`
	s, err := resolucionCemu(e, suyo, 2)
	bien(t, err)
	if strings.Count(s, "<Entry ") != 22 || strings.Count(s, "<preset>2560x1440</preset>") != 21 || !strings.Contains(s, "graphicPacks/otro/rules.txt") || strings.Count(s, "<GraphicPack>") != 1 || !strings.Contains(s, "<fullscreen>true") {
		t.Fatal(s)
	}
	if x := (Mando{}).cemu(Botones{"A": {0}, "L2": {4}}); !strings.Contains(x, "<mapping>1</mapping>\n\t\t\t\t<button>12</button>") || !strings.Contains(x, "<mapping>7</mapping>\n\t\t\t\t<button>8</button>") || strings.Contains(x, "<mapping>2</mapping>") || !strings.Contains(x, "<mapping>17</mapping>") {
		t.Fatal(x)
	}
	if x := ps5DePrueba.rpcs3(Botones{"B": {1}, "L2": {6}}); !strings.Contains(x, "    Cross: East\n") || !strings.Contains(x, "    L2: LT\n") || !strings.Contains(x, "    Circle: \"\"\n") || !strings.Contains(x, "    Left Stick Up: LS Y+\n") {
		t.Fatal(x)
	}
}
