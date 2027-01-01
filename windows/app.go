// El programa puede ser solo PuchiSincro o llevar dentro la app entera (con la etiqueta «app», ver app_dentro.go)
package main

import (
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
)

// laApp: la página de la app, o nil si este programa es solo PuchiSincro. producto: cómo se llama
var (
	laApp    fs.FS
	producto = "PuchiSincro"
)

// puertoApp: siempre el mismo. Los datos de la app los guarda el navegador por dirección, y con otro puerto no se verían
const puertoApp = 47821

const cspApp = "default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' https: blob: data:; img-src 'self' https: blob: data:; frame-ancestors 'none'"

// escalaDe: la vista con mando está pensada para los 402 puntos de alto del iPhone. Así se ve igual de grande en cualquier pantalla
// La app se piensa para 450 puntos de alto; en grande, para 390, que es lo que hace falta desde el sofá
func escalaDe(alto int, grande bool) string {
	de := 450.0
	if grande {
		de = 390
	}
	return strconv.FormatFloat(min(max(float64(alto)/de, 1), 6), 'f', 2, 64)
}

// servirApp da un fichero de la app. Sin clave: no lleva nada del usuario
func servirApp(w http.ResponseWriter, r *http.Request) bool {
	if laApp == nil {
		return false
	}
	n := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if n == "" {
		n = "index.html"
	}
	b, err := fs.ReadFile(laApp, n)
	if err != nil {
		return false
	}
	t := mime.TypeByExtension(path.Ext(n))
	switch path.Ext(n) {
	// Windows puede tener estas cambiadas en su registro, y sin el tipo bueno la página no arranca
	case ".js":
		t = "text/javascript; charset=utf-8"
	case ".css":
		t = "text/css; charset=utf-8"
	case ".html":
		t = "text/html; charset=utf-8"
	case ".svg":
		t = "image/svg+xml"
	case ".json":
		t = "application/json"
	case ".wasm":
		t = "application/wasm"
	}
	w.Header().Set("Content-Security-Policy", cspApp)
	w.Header().Set("Content-Type", t)
	w.Write(b)
	return true
}
