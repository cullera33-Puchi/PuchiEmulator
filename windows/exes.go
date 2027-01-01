package main

import (
	"maps"
	"strings"
	"sync"
	"time"
)

// exes: dónde está cada emulador. Mirar el disco entero tarda segundos en Windows, y antes se hacía con cada cosa que se pedía (v0.227.0)
var exes struct {
	sync.Mutex
	// activo: solo con la app abierta. Lo demás mira cada vez
	activo, mirando bool
	donde           string
	cuando          time.Time
	hay             map[string]string
	// vez cambia al olvidar: lo que se estaba mirando entonces ya no vale
	vez int
}

const exesFrescos = 20 * time.Second

func recordarExes() {
	exes.Lock()
	exes.activo = true
	exes.Unlock()
}

// olvidarExes: la app acaba de poner o de quitar un emulador
func olvidarExes() {
	exes.Lock()
	exes.hay = nil
	exes.vez++
	exes.Unlock()
}

func buscarExes(donde []string) map[string]string {
	exes.Lock()
	defer exes.Unlock()
	if !exes.activo {
		return mirarExes(donde)
	}
	k := strings.Join(donde, "|")
	if exes.hay == nil || exes.donde != k || !siguen(exes.hay) {
		exes.hay, exes.donde, exes.cuando = mirarExes(donde), k, time.Now()
	} else if time.Since(exes.cuando) > exesFrescos && !exes.mirando {
		// Uno instalado a mano aparece a la siguiente, sin hacer esperar a esta
		exes.mirando = true
		vez := exes.vez
		go func() {
			r := mirarExes(donde)
			exes.Lock()
			defer exes.Unlock()
			exes.mirando = false
			if exes.vez == vez && exes.donde == k {
				exes.hay, exes.cuando = r, time.Now()
			}
		}()
	}
	return maps.Clone(exes.hay)
}

// siguen: los que se encontraron están donde estaban
func siguen(r map[string]string) bool {
	for clave, d := range r {
		if !tieneExe(clave, d) {
			return false
		}
	}
	return true
}
