// Las partidas como las guarda cada emulador y su huella. Lo mismo que hace la app del iPhone en src/lib/sincro/formas.ts y
// tarjetaGc.ts: un cambio aquí va también allí (lo comprueba TestHuellasDelIPhone con un paquete hecho por la app).
package main

import (
	"bytes"
	"crypto/sha1"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strings"
)

// Fichero es uno de los que forman la partida de un juego, con su ruta dentro de ella
type Fichero struct {
	Ruta  string
	Datos []byte
}

const (
	ficheroPartida = "partida.bin"
	ficheroReloj   = "reloj.bin"
	bloqueGc       = 0x2000
	entradaGc      = 64
	primeroGc      = 5
)

func ordenar(f []Fichero) []Fichero {
	r := append([]Fichero(nil), f...)
	sort.Slice(r, func(i, j int) bool { return r[i].Ruta < r[j].Ruta })
	return r
}

// huella: 16 cifras del SHA-1 de los ficheros en orden, sin el reloj ni lo que cambia al pasar una partida de GameCube de
// una tarjeta a otra
func huella(sistema string, ficheros []Fichero) string {
	h := sha1.New()
	for _, f := range ordenar(ficheros) {
		if f.Ruta == ficheroReloj {
			continue
		}
		datos := f.Datos
		if sistema == "gc" && esGci(datos) {
			datos = gciSinTarjeta(datos)
		}
		fmt.Fprintf(h, "%s\x00%d\x00", f.Ruta, len(datos))
		h.Write(datos)
	}
	return hex.EncodeToString(h.Sum(nil))[:16]
}

/* ---- GameCube ---- */

func textoC(b []byte) string {
	if i := bytes.IndexByte(b, 0); i >= 0 {
		b = b[:i]
	}
	r := make([]rune, len(b))
	for i, c := range b {
		r[i] = rune(c)
	}
	return string(r)
}

func codigoGci(g []byte) string   { return textoC(g[:4]) }
func interiorGci(g []byte) string { return textoC(g[8:40]) }

func esGci(g []byte) bool {
	return len(g) > entradaGc && (len(g)-entradaGc)%bloqueGc == 0 && int(binary.BigEndian.Uint16(g[0x38:]))*bloqueGc == len(g)-entradaGc && len([]rune(codigoGci(g))) == 4
}

// nombreGci: como nombra Dolphin sus ficheros, «01-GFZE-f_zero.dat.gci»
func nombreGci(g []byte) string {
	limpio := func(t string) string {
		return strings.Map(func(c rune) rune {
			if c < 0x20 || c >= 0x7f || strings.ContainsRune(`"*/:<>?\|`, c) {
				return '_'
			}
			return c
		}, t)
	}
	return fmt.Sprintf("%s-%s-%s.gci", limpio(textoC(g[4:6])), limpio(codigoGci(g)), limpio(interiorGci(g)))
}

func gciSinTarjeta(g []byte) []byte {
	c := append([]byte(nil), g...)
	cero := func(desde, n int) {
		for i := desde; i < desde+n; i++ {
			c[i] = 0
		}
	}
	cero(0x35, 3)
	b := func(bloque, d int) int { return entradaGc + bloque*bloqueGc + d }
	switch n := interiorGci(g); {
	case n == "f_zero.dat" && len(g) == entradaGc+4*bloqueGc:
		for _, d := range []int{b(0, 0), b(1, 0x60), b(1, 0x66), b(1, 0x200), b(3, 0x1580)} {
			cero(d, 2)
		}
	case (n == "PSO_SYSTEM" || n == "PSO3_SYSTEM") && len(g) >= entradaGc+2*bloqueGc:
		cero(b(1, 0x48), 4)
		cero(b(1, 0x158), 8)
	}
	return c
}

func sumasGc(b []byte) (uint16, uint16) {
	var s, i uint16
	for k := 0; k+1 < len(b); k += 2 {
		x := binary.BigEndian.Uint16(b[k:])
		s += x
		i += x ^ 0xffff
	}
	if s == 0xffff {
		s = 0
	}
	if i == 0xffff {
		i = 0
	}
	return s, i
}

// partidasDeTarjetaGc saca los .gci de una tarjeta entera de Dolphin (.raw)
func partidasDeTarjetaGc(t []byte) ([][]byte, error) {
	mala := errors.New("la tarjeta de memoria de GameCube no se entiende")
	if len(t) < 16*bloqueGc || len(t)%bloqueGc != 0 {
		return nil, mala
	}
	total := len(t) / bloqueGc
	bloque := func(n int) []byte { return t[n*bloqueGc : (n+1)*bloqueGc] }
	be := binary.BigEndian
	vigente := func(a, b []byte, cuadra func([]byte) bool, contador int) []byte {
		va, vb := cuadra(a), cuadra(b)
		if va && (!vb || int16(be.Uint16(a[contador:])) >= int16(be.Uint16(b[contador:]))) {
			return a
		}
		if vb {
			return b
		}
		return nil
	}
	dir := vigente(bloque(1), bloque(2), func(b []byte) bool {
		s, i := sumasGc(b[:0x1ffc])
		return be.Uint16(b[0x1ffc:]) == s && be.Uint16(b[0x1ffe:]) == i
	}, 0x1ffa)
	mapa := vigente(bloque(3), bloque(4), func(b []byte) bool {
		s, i := sumasGc(b[4:])
		return be.Uint16(b) == s && be.Uint16(b[2:]) == i
	}, 4)
	if dir == nil || mapa == nil {
		return nil, mala
	}
	var salida [][]byte
	for i := 0; i < 127; i++ {
		e := dir[i*entradaGc : (i+1)*entradaGc]
		if be.Uint32(e) == 0xffffffff {
			continue
		}
		n := int(be.Uint16(e[0x38:]))
		g := append([]byte(nil), e...)
		b := int(be.Uint16(e[0x36:]))
		for k := 0; k < n; k++ {
			if b < primeroGc || b >= total {
				return nil, mala
			}
			g = append(g, bloque(b)...)
			b = int(be.Uint16(mapa[0x0a+(b-primeroGc)*2:]))
		}
		if !esGci(g) {
			return nil, mala
		}
		salida = append(salida, g)
	}
	return salida, nil
}

/* ---- PlayStation 2: la tarjeta en un solo fichero (.ps2) ---- */

type tarjetaPs2 struct {
	b                      []byte
	conEcc                 bool
	pagina, porCluster     int
	inicio, raiz, clusters int
	indirecta              []uint32
	superbloque            []byte
}

func (t *tarjetaPs2) leerPagina(n int) []byte {
	paso := t.pagina
	if t.conEcc {
		paso += 16
	}
	if n < 0 || (n+1)*paso > len(t.b) {
		return nil
	}
	return t.b[n*paso : n*paso+t.pagina]
}

func (t *tarjetaPs2) cluster(n int) []byte {
	var r []byte
	for i := 0; i < t.porCluster; i++ {
		p := t.leerPagina(n*t.porCluster + i)
		if p == nil {
			return nil
		}
		r = append(r, p...)
	}
	return r
}

func (t *tarjetaPs2) siguiente(n int) (int, bool) {
	por := t.pagina * t.porCluster / 4
	fat := n / por
	if fat/por >= len(t.indirecta) {
		return 0, false
	}
	ind := t.cluster(int(t.indirecta[fat/por]))
	if ind == nil {
		return 0, false
	}
	c := t.cluster(int(binary.LittleEndian.Uint32(ind[fat%por*4:])))
	if c == nil {
		return 0, false
	}
	v := binary.LittleEndian.Uint32(c[n%por*4:])
	if v == 0xffffffff || v&0x80000000 == 0 {
		return 0, false
	}
	return int(v & 0x7fffffff), true
}

func (t *tarjetaPs2) leer(n, tam int) ([]byte, error) {
	r := make([]byte, 0, tam)
	for paso := 0; len(r) < tam; paso++ {
		c := t.cluster(t.inicio + n)
		if c == nil || paso > t.clusters {
			return nil, errors.New("la tarjeta de PlayStation 2 está dañada")
		}
		r = append(r, c...)
		if len(r) >= tam {
			break
		}
		s, ok := t.siguiente(n)
		if !ok {
			return nil, errors.New("la tarjeta de PlayStation 2 está dañada")
		}
		n = s
	}
	return r[:tam], nil
}

func abrirTarjetaPs2(b []byte) (*tarjetaPs2, error) {
	if len(b) < 0x2000 || !bytes.HasPrefix(b, []byte("Sony PS2 Memory Card Format")) {
		return nil, errors.New("no es una tarjeta de PlayStation 2 con formato")
	}
	le := binary.LittleEndian
	t := &tarjetaPs2{b: b, pagina: int(le.Uint16(b[0x28:])), porCluster: int(le.Uint16(b[0x2a:])), clusters: int(le.Uint32(b[0x30:])), inicio: int(le.Uint32(b[0x34:])), raiz: int(le.Uint32(b[0x3c:]))}
	if t.pagina != 512 || t.porCluster < 1 || t.porCluster > 8 {
		return nil, errors.New("la tarjeta de PlayStation 2 tiene un formato desconocido")
	}
	t.conEcc = len(b)%(528*16) == 0 && len(b)/528 >= t.clusters*t.porCluster
	for i := 0; i < 32; i++ {
		t.indirecta = append(t.indirecta, le.Uint32(b[0x50+i*4:]))
	}
	for i := 0; i < 16; i++ {
		t.superbloque = append(t.superbloque, t.leerPagina(i)...)
	}
	return t, nil
}

// entradaPs2 es una carpeta o un fichero de la tarjeta, con su ficha original de 512 bytes
type entradaPs2 struct {
	Fichero
	Ficha []byte
	EsDir bool
}

func (t *tarjetaPs2) carpeta(cluster, cuantas int, ruta string, hondo int) ([]entradaPs2, error) {
	if hondo > 8 || cuantas > 4096 {
		return nil, errors.New("la tarjeta de PlayStation 2 está dañada")
	}
	d, err := t.leer(cluster, cuantas*512)
	if err != nil {
		return nil, err
	}
	le := binary.LittleEndian
	var r []entradaPs2
	for i := 0; i < cuantas; i++ {
		e := d[i*512 : (i+1)*512]
		modo := le.Uint16(e)
		nombre := textoC(e[0x40:0x60])
		if modo&0x8000 == 0 || nombre == "." || nombre == ".." || nombre == "" {
			continue
		}
		suya := nombrePs2(nombre)
		if ruta != "" {
			suya = ruta + "/" + suya
		}
		tam, c := int(le.Uint32(e[4:])), int(le.Uint32(e[0x10:]))
		if modo&0x20 != 0 {
			r = append(r, entradaPs2{Fichero{Ruta: suya}, append([]byte(nil), e...), true})
			dentro, err := t.carpeta(c, tam, suya, hondo+1)
			if err != nil {
				return nil, err
			}
			r = append(r, dentro...)
			continue
		}
		if tam > len(t.b) {
			return nil, errors.New("la tarjeta de PlayStation 2 está dañada")
		}
		datos := []byte{}
		if tam > 0 {
			if datos, err = t.leer(c, tam); err != nil {
				return nil, err
			}
		}
		r = append(r, entradaPs2{Fichero{suya, datos}, append([]byte(nil), e...), false})
	}
	return r, nil
}

func (t *tarjetaPs2) todo() ([]entradaPs2, error) {
	raiz, err := t.leer(t.raiz, 512)
	if err != nil {
		return nil, err
	}
	return t.carpeta(t.raiz, int(binary.LittleEndian.Uint32(raiz[4:])), "", 0)
}

// nombrePs2: el nombre como lo lleva la app (Play!), que escribe así lo que no admite Windows
func nombrePs2(n string) string {
	return strings.NewReplacer(":", "%3A", `\`, "%5C").Replace(n)
}

// superbloquePs2: el de una tarjeta de 8 MB recién formateada, para una carpeta de PCSX2 nueva
func superbloquePs2() []byte {
	b := bytes.Repeat([]byte{0xff}, 0x2000)
	copy(b, make([]byte, 0x154))
	copy(b, "Sony PS2 Memory Card Format 1.2.0.0")
	le := binary.LittleEndian
	le.PutUint16(b[0x28:], 512)
	le.PutUint16(b[0x2a:], 2)
	le.PutUint16(b[0x2c:], 16)
	le.PutUint16(b[0x2e:], 0xff00)
	le.PutUint32(b[0x30:], 8192)
	le.PutUint32(b[0x34:], 41)
	le.PutUint32(b[0x38:], 8135)
	le.PutUint32(b[0x3c:], 0)
	le.PutUint32(b[0x40:], 1023)
	le.PutUint32(b[0x44:], 1022)
	le.PutUint32(b[0x50:], 8)
	for i := 0; i < 32; i++ {
		le.PutUint32(b[0xd0+i*4:], 0xffffffff)
	}
	b[0x150] = 2
	b[0x151] = 0x52
	return b
}
