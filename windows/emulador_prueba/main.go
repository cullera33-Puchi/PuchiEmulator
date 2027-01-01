// Un emulador de mentira para las pruebas: apunta con qué se ha abierto y con qué ajustes, y se queda abierto un rato
package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

func main() {
	yo, _ := os.Executable()
	d := filepath.Dir(yo)
	v := map[string]any{"args": os.Args[1:]}
	for _, f := range []string{"inis/PCSX2.ini", "User/Config/GCPadNew.ini", "User/Config/Hotkeys.ini"} {
		if b, err := os.ReadFile(filepath.Join(d, f)); err == nil {
			v[filepath.Base(f)] = string(b)
		}
	}
	b, _ := json.Marshal(v)
	os.WriteFile(filepath.Join(d, "abierto.json"), b, 0o644)
	ms, _ := strconv.Atoi(os.Getenv("PUCHI_EMU_MS"))
	time.Sleep(time.Duration(ms) * time.Millisecond)
}
