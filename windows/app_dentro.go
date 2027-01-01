//go:build app

package main

import (
	"embed"
	"io/fs"
)

// La deja aquí «npm run build:ordenador»: la misma app, sin los emuladores del iPhone
//
//go:embed all:app
var dentro embed.FS

func init() {
	laApp, _ = fs.Sub(dentro, "app")
	producto = "PuchiEmulator"
}
