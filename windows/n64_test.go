package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Nintendo 64: su núcleo, sus opciones y cada botón en lo que lee el núcleo. Al cerrar, todo como estaba
func TestNintendo64(t *testing.T) {
	d := ordenador(t)
	e := &Emulador{Clave: "retroarch", Nombre: "RetroArch", Datos: d, Exe: d, Procesos: []string{"retroarch.exe"}}
	bien(t, escribir(filepath.Join(d, "retroarch.exe"), []byte("x")))
	bien(t, escribir(filepath.Join(d, "retroarch.cfg"), []byte("input_player1_b_btn = \"5\"\r\nvideo_vsync = \"true\"\r\n")))
	if _, err := ordenDe(e, "n64", "juego.z64", nil); err == nil || !strings.Contains(err.Error(), "Nintendo 64") {
		t.Fatal(err)
	}
	bien(t, escribir(filepath.Join(d, "cores", "mupen64plus_next_libretro.dll"), []byte("x")))
	o, err := ordenDe(e, "n64", "juego.z64", nil)
	bien(t, err)
	if x := strings.Join(o.Args, " "); !strings.Contains(x, "mupen64plus_next") || !strings.HasSuffix(x, "juego.z64") {
		t.Fatal(x)
	}
	antes, _ := os.ReadFile(filepath.Join(d, "retroarch.cfg"))
	_, err = ponerJuego(e, Imagen{Escala: 3, Mejora: "bordes", Panoramico: "forzado", sistema: "n64"}, Botones{"A": {0}, "B": {2}, "C_ABAJO": {1}, "C_IZQUIERDA": {3}, "L": {4}, "R": {5, 7}, "Z": {6}, "START": {9}, "C_ARRIBA": {10}})
	bien(t, err)
	c := leerIni(filepath.Join(d, "retroarch.cfg"))
	for k, v := range map[string]string{"b_btn": "0", "y_btn": "2", "a_btn": "1", "l_btn": "3", "select_btn": "4", "r2_btn": "5", "r2_axis": "+5", "l2_btn": "nul", "l2_axis": "+4", "x_btn": "8", "start_btn": "6", "up_btn": "h0up", "l_y_plus_axis": "-1"} {
		if x := c["/input_player1_"+k]; x != v {
			t.Errorf("%s: %q y no %q", k, x, v)
		}
	}
	// Con Select (el 7 de XInput), y no con Start
	if c["/input_enable_hotkey_btn"] != "7" || c["/input_save_state_btn"] != "4" {
		t.Error(c["/input_enable_hotkey_btn"])
	}
	m := leerIni(filepath.Join(d, "config", "Mupen64Plus-Next", "Mupen64Plus-Next.opt"))
	if m["/mupen64plus-EnableNativeResFactor"] != "3" || m["/mupen64plus-MultiSampling"] != "4" || m["/mupen64plus-aspect"] != "16:9 adjusted" {
		t.Error(m)
	}
	bien(t, volverImagen())
	if x, _ := os.ReadFile(filepath.Join(d, "retroarch.cfg")); string(x) != string(antes) {
		t.Error("los ajustes no han vuelto")
	}
}

// PlayStation: un botón cambiado deja de hacer lo de antes, también con un mando de Bluetooth
func TestBotonesRetro(t *testing.T) {
	de := func(m Mando, b Botones) map[string]string {
		r := map[string]string{}
		for _, x := range m.retroarch("psx", b) {
			r[strings.TrimPrefix(x[0], "input_player1_")] = x[1]
		}
		return r
	}
	x := de(Mando{}, Botones{"B": {1}, "A": {0}})
	if x["b_btn"] != "1" || x["a_btn"] != "0" || x["l3_btn"] != "8" || x["r2_axis"] != "+5" || x["select_btn"] != "7" {
		t.Error(x)
	}
	y := de(Mando{Sdl: true}, Botones{"B": {10}})
	if y["b_btn"] != "7" || y["l3_btn"] != "nul" || y["a_btn"] != "1" || y["l_btn"] != "9" || y["up_btn"] != "11" || y["r_y_plus_axis"] != "+3" || y["input_enable_hotkey_btn"] != "4" {
		t.Error(y)
	}
}
