// Un emulador de mentira para las pruebas: apunta con qué se ha abierto y con qué ajustes, y se queda abierto un rato
package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func main() {
	yo, _ := os.Executable()
	d := filepath.Dir(yo)
	v := map[string]any{"args": os.Args[1:]}
	for _, f := range []string{"inis/PCSX2.ini", "User/Config/GCPadNew.ini", "User/Config/Hotkeys.ini", "User/Config/WiimoteNew.ini"} {
		if b, err := os.ReadFile(filepath.Join(d, f)); err == nil {
			v[filepath.Base(f)] = string(b)
		}
	}
	b, _ := json.Marshal(v)
	os.WriteFile(filepath.Join(d, "abierto.json"), b, 0o644)
	ms, _ := strconv.Atoi(os.Getenv("PUCHI_EMU_MS"))
	// Hace caso a la tecla del momento: lo guarda en la ranura 10, como los de verdad
	teclas := filepath.Join(os.Getenv("LOCALAPPDATA"), "PuchiSincro", "teclas-prueba.txt")
	os.Remove(teclas)
	for t := time.Now(); time.Since(t) < time.Duration(ms)*time.Millisecond; time.Sleep(20 * time.Millisecond) {
		if b, err := os.ReadFile(teclas); err == nil && strings.Contains(string(b), "120") {
			os.Remove(teclas)
			os.MkdirAll(filepath.Join(d, "User", "StateSaves"), 0o755)
			os.WriteFile(filepath.Join(d, "User", "StateSaves", "GPRU01.s10"), []byte("momento"), 0o644)
		}
	}
}
