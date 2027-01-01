// Qué emuladores hay en el ordenador, dónde guardan y qué hay que copiar de cada uno
package main

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// Emulador instalado
type Emulador struct {
	Clave  string
	Nombre string
	// Exe, su carpeta, y Datos, donde guarda
	Exe   string
	Datos string
	// Consolas del iPhone que lleva
	Sistemas []string
	Procesos []string
	// Copia: lo que entra en la copia de seguridad, a partir de Datos, con comodines
	Copia []string
	// Estados: los guardados rápidos, que solo se copian si se pide
	Estados []string
	// Carpetas que el usuario ha movido en los ajustes del emulador: «memcards», «saves»…
	Carpetas map[string]string
	destino  Destino
}

type definicion struct {
	clave, nombre string
	exes          []string
	sistemas      []string
	datos         func(exe string) string
	copia         []string
	estados       []string
	destino       func(e *Emulador) Destino
	// movidas lee de los ajustes del emulador las carpetas que no están en su sitio
	movidas func(datos string) map[string]string
}

func env(n string) string { return os.Getenv(n) }

func documentos() string {
	if d := documentosDeWindows(); d != "" {
		return d
	}
	return filepath.Join(env("USERPROFILE"), "Documents")
}

// portable: si junto al .exe hay una de esas marcas, sus datos están en la carpeta que se diga
func portable(exe string, marcas ...string) bool {
	return exe != "" && slices.ContainsFunc(marcas, func(m string) bool { return hay(filepath.Join(exe, m)) })
}

var definiciones = []definicion{
	{
		clave: "pcsx2", nombre: "PCSX2", exes: []string{"pcsx2-qt.exe", "pcsx2-qtx64.exe", "pcsx2-qtx64-avx2.exe"}, sistemas: []string{"ps2"},
		datos: func(x string) string {
			if portable(x, "portable.ini", "portable.txt") || (x != "" && hay(filepath.Join(x, "inis", "PCSX2.ini"))) {
				return x
			}
			return primera(filepath.Join(documentos(), "PCSX2"))
		},
		copia: []string{"memcards/**"}, estados: []string{"sstates/**"},
		destino: func(e *Emulador) Destino { return &destinoPcsx2{e} },
		movidas: func(d string) map[string]string {
			i := leerIni(filepath.Join(d, "inis", "PCSX2.ini"))
			return movidas(d, "memcards", i["Folders/MemoryCards"], "sstates", i["Folders/Savestates"])
		},
	},
	{
		clave: "dolphin", nombre: "Dolphin", exes: []string{"dolphin.exe"}, sistemas: []string{"gc", "wii"},
		datos: func(x string) string {
			if portable(x, "portable.txt") {
				return filepath.Join(x, "User")
			}
			return primera(rutaDolphin(), filepath.Join(env("APPDATA"), "Dolphin Emulator"), filepath.Join(documentos(), "Dolphin Emulator"))
		},
		copia: []string{"GC/**", "gci/**", "Wii/title/*/*/data/**", "Wii/shared2/**"}, estados: []string{"StateSaves/**"},
		destino: func(e *Emulador) Destino { return &destinoDolphin{e} },
		// La carpeta de partidas que haya elegido el usuario, solo para la copia de seguridad
		movidas: func(d string) map[string]string {
			return movidas(d, "gci", leerIni(filepath.Join(d, "Config", "Dolphin.ini"))["Core/GCIFolderAPath"])
		},
	},
	{
		clave: "ppsspp", nombre: "PPSSPP", exes: []string{"ppssppwindows64.exe", "ppssppwindows.exe"}, sistemas: []string{"psp"},
		datos: func(x string) string {
			if x != "" {
				if b, err := os.ReadFile(filepath.Join(x, "installed.txt")); err == nil {
					if r := strings.TrimSpace(strings.TrimPrefix(string(b), "\ufeff")); r != "" {
						return r
					}
				} else if esCarpeta(filepath.Join(x, "memstick")) {
					return filepath.Join(x, "memstick")
				}
			}
			return primera(filepath.Join(documentos(), "PPSSPP"))
		},
		copia: []string{"PSP/SAVEDATA/**"}, estados: []string{"PSP/PPSSPP_STATE/**"},
		destino: func(e *Emulador) Destino { return &destinoArbol{e, "PSP/SAVEDATA"} },
	},
	{
		clave: "duckstation", nombre: "DuckStation", exes: []string{"duckstation-qt-x64-releaseltcg.exe", "duckstation-qt-x64-releaseltcg-sse2.exe"}, sistemas: []string{"psx"},
		datos: func(x string) string {
			if portable(x, "portable.txt", "settings.ini") {
				return x
			}
			return primera(filepath.Join(env("LOCALAPPDATA"), "DuckStation"), filepath.Join(documentos(), "DuckStation"))
		},
		copia: []string{"memcards/**"}, estados: []string{"savestates/**"},
		destino: func(e *Emulador) Destino { return &destinoDuck{e} },
		movidas: func(d string) map[string]string {
			i := leerIni(filepath.Join(d, "settings.ini"))
			return movidas(d, "memcards", i["MemoryCards/Directory"], "savestates", i["Folders/SaveStates"])
		},
	},
	{
		clave: "azahar", nombre: "Azahar", exes: []string{"azahar.exe", "citra-qt.exe", "lime3ds.exe"}, sistemas: []string{"n3ds"},
		datos: func(x string) string {
			if x != "" && esCarpeta(filepath.Join(x, "user")) {
				return filepath.Join(x, "user")
			}
			return primera(filepath.Join(env("APPDATA"), "Azahar"), filepath.Join(env("APPDATA"), "Lime3DS"), filepath.Join(env("APPDATA"), "Citra"))
		},
		copia: []string{"sdmc/Nintendo 3DS/*/*/title/*/*/data/**", "sdmc/Nintendo 3DS/*/*/extdata/**", "nand/data/**"}, estados: []string{"states/**"},
		destino: func(e *Emulador) Destino { return &destinoArbol{e, "sdmc"} },
	},
	{
		clave: "vita3k", nombre: "Vita3K", exes: []string{"vita3k.exe"}, sistemas: []string{"vita"},
		datos: func(x string) string {
			for _, c := range []string{filepath.Join(x, "config.yml"), filepath.Join(env("APPDATA"), "Vita3K", "config.yml")} {
				if p := leerIni(c)["/pref-path"]; esCarpeta(p) {
					return p
				}
			}
			return primera(filepath.Join(env("APPDATA"), "Vita3K", "Vita3K"))
		},
		copia:   []string{"ux0/user/**"},
		destino: func(e *Emulador) Destino { return &destinoArbol{e, "ux0/user/00/savedata"} },
	},
	{
		clave: "melonds", nombre: "melonDS", exes: []string{"melonds.exe"}, sistemas: []string{"nds"},
		datos: func(x string) string {
			if x != "" && (hay(filepath.Join(x, "melonDS.toml")) || hay(filepath.Join(x, "melonDS.ini"))) {
				return x
			}
			return primera(filepath.Join(env("APPDATA"), "melonDS"), x)
		},
		copia:   []string{"saves/**", "*.sav"},
		destino: func(e *Emulador) Destino { return &destinoMelon{e} },
	},
	{
		clave: "retroarch", nombre: "RetroArch", exes: []string{"retroarch.exe"}, sistemas: []string{"gb", "gbc", "gba", "nes", "snes", "md", "sms", "gg", "mcd", "n64", "psx", "nds", "saturn", "dc", "neogeo"},
		datos: func(x string) string {
			if x != "" && hay(filepath.Join(x, "retroarch.cfg")) {
				return x
			}
			return primera(filepath.Join(env("APPDATA"), "RetroArch"), x)
		},
		copia: []string{"saves/**"}, estados: []string{"states/**"},
		destino: func(e *Emulador) Destino { return &destinoRetro{e} },
		movidas: func(d string) map[string]string {
			i := leerIni(filepath.Join(d, "retroarch.cfg"))
			return movidas(d, "saves", i["/savefile_directory"], "states", i["/savestate_directory"])
		},
	},
	// Los que no tienen pareja en el iPhone: solo copia de seguridad
	{
		clave: "rpcs3", nombre: "RPCS3", exes: []string{"rpcs3.exe"}, sistemas: []string{"ps3"},
		datos: func(x string) string { return primera(filepath.Join(x, "portable"), x) },
		copia: []string{"dev_hdd0/home/*/savedata/**", "dev_hdd0/home/*/trophy/**"}, estados: []string{"savestates/**"},
	},
	{
		clave: "xenia", nombre: "Xenia", exes: []string{"xenia_canary.exe", "xenia.exe"}, sistemas: []string{"x360"},
		datos: func(x string) string {
			if portable(x, "portable.txt") || esCarpeta(filepath.Join(x, "content")) {
				return x
			}
			return primera(filepath.Join(documentos(), "Xenia"))
		},
		// 00000001 son las partidas; el resto de «content», juegos y contenidos instalados
		copia: []string{"content/*/*/00000001/**", "content/*/*/profile/**", "content/*/FFFE07D1/**", "content/*/*/Headers/00000001/**"},
	},
	{
		clave: "ryujinx", nombre: "Ryubing", exes: []string{"ryujinx.exe", "ryujinx.ava.exe"}, sistemas: []string{"switch"},
		datos: func(x string) string {
			return primera(filepath.Join(x, "portable"), filepath.Join(env("APPDATA"), "Ryujinx"))
		},
		copia: []string{"bis/user/save/**", "bis/user/saveMeta/**", "bis/system/save/**", "system/Profiles.json"},
	},
	{
		clave: "eden", nombre: "Eden", exes: []string{"eden.exe"}, sistemas: []string{"switch"},
		datos: func(x string) string {
			return primera(filepath.Join(x, "user"), filepath.Join(env("APPDATA"), "eden"))
		},
		copia: []string{"nand/user/save/**", "nand/system/save/**"},
	},
	{
		clave: "cemu", nombre: "Cemu", exes: []string{"cemu.exe"}, sistemas: []string{"wiiu"},
		datos: func(x string) string {
			return primera(filepath.Join(x, "portable"), ifCarpeta(x, "mlc01"), filepath.Join(env("APPDATA"), "Cemu"))
		},
		copia: []string{"mlc01/usr/save/**"},
	},
	{
		clave: "flycast", nombre: "Flycast (Dreamcast)", exes: []string{"flycast.exe"},
		datos: func(x string) string { return primera(filepath.Join(x, "data"), x) },
		copia: []string{"*vmu_save*.bin"}, estados: []string{"*.state"},
	},
}

// movidas: pares de nombre y ruta de los ajustes; solo quedan las que no son la de siempre
func movidas(datos string, pares ...string) map[string]string {
	r := map[string]string{}
	for i := 0; i < len(pares); i += 2 {
		if v := pares[i+1]; v != "" && v != "default" {
			if d := resolver(datos, v); d != filepath.Join(datos, pares[i]) {
				r[pares[i]] = d
			}
		}
	}
	return r
}

// ruta de una carpeta del emulador, esté donde esté
func (e *Emulador) ruta(partes string) string {
	primero, resto, _ := strings.Cut(partes, "/")
	if m := e.Carpetas[primero]; m != "" {
		return filepath.Join(m, filepath.FromSlash(resto))
	}
	return filepath.Join(e.Datos, filepath.FromSlash(partes))
}

func ifCarpeta(base, dentro string) string {
	if base != "" && esCarpeta(filepath.Join(base, dentro)) {
		return base
	}
	return ""
}

// raices donde se buscan los emuladores: la carpeta Emulacion en cualquier unidad, EmuDeck y los sitios de Windows
func raices(c *Config) []string {
	r := append([]string{}, c.CarpetasEmuladores...)
	for _, u := range unidades() {
		r = append(r, filepath.Join(u, "Emulacion"), filepath.Join(u, "Emulation"), filepath.Join(u, "Emuladores"), filepath.Join(u, "Emulators"), filepath.Join(u, "RetroArch-Win64"), filepath.Join(u, "RetroArch"))
	}
	r = append(r,
		filepath.Join(env("APPDATA"), "EmuDeck", "Emulators"), filepath.Join(env("USERPROFILE"), "EmuDeck"),
		filepath.Join(env("LOCALAPPDATA"), "Programs"), env("ProgramFiles"), env("ProgramFiles(x86)"),
		filepath.Join(env("USERPROFILE"), "Desktop"), filepath.Join(env("USERPROFILE"), "Downloads"))
	return r
}

// noEntrar: carpetas enormes donde no hay emuladores
var noEntrar = regexp.MustCompile(`(?i)^(windowsapps|common files|microsoft.*|windows.*|dev_hdd0|dev_flash|content|bis|nand|mlc01|roms|switch|ps[1-3]|xbox360|gamecube|node_modules|\..*|cache|shaders?|textures?|sys|docs|steam|steamapps|.*\.(anterior|vieja|a-medias|bajado))$`)

func mirarExes(donde []string) map[string]string {
	buscado := map[string]string{}
	for _, d := range definiciones {
		for _, x := range d.exes {
			buscado[x] = d.clave
		}
	}
	r := map[string]string{}
	vistas := 0
	var mirar func(dir string, hondo int)
	mirar = func(dir string, hondo int) {
		if vistas > 6000 {
			return
		}
		vistas++
		es, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, e := range es {
			if clave, ok := buscado[strings.ToLower(e.Name())]; ok && !e.IsDir() && r[clave] == "" {
				r[clave] = dir
			}
		}
		if hondo == 0 {
			return
		}
		for _, e := range es {
			if e.IsDir() && !noEntrar.MatchString(e.Name()) {
				mirar(filepath.Join(dir, e.Name()), hondo-1)
			}
		}
	}
	hechas := map[string]bool{}
	for _, d := range donde {
		if d != "" && !hechas[strings.ToLower(d)] && esCarpeta(d) {
			hechas[strings.ToLower(d)] = true
			mirar(d, 4)
		}
	}
	return r
}

// buscarEmuladores: los que están instalados o ya han guardado algo en este ordenador
func buscarEmuladores(c *Config) []*Emulador {
	exes := buscarExes(raices(c))
	var r []*Emulador
	for _, d := range definiciones {
		exe := exes[d.clave]
		datos := c.Datos[d.clave]
		if datos == "" {
			datos = d.datos(exe)
		}
		if datos == "" && exe != "" {
			// Instalado y sin abrir todavía: donde va a guardar
			datos = map[string]string{"pcsx2": filepath.Join(documentos(), "PCSX2"), "dolphin": filepath.Join(env("APPDATA"), "Dolphin Emulator")}[d.clave]
		}
		if datos == "" || (exe == "" && !esCarpeta(datos)) {
			continue
		}
		e := &Emulador{Clave: d.clave, Nombre: d.nombre, Exe: exe, Datos: datos, Sistemas: d.sistemas, Procesos: d.exes, Copia: d.copia, Estados: d.estados}
		if d.movidas != nil {
			e.Carpetas = d.movidas(datos)
		}
		if d.destino != nil {
			e.destino = d.destino(e)
		}
		r = append(r, e)
	}
	return r
}

// deSistema: el emulador que lleva una consola. El suyo propio va antes que RetroArch
func deSistema(es []*Emulador, c *Config, sistema string) *Emulador {
	var r *Emulador
	for _, e := range es {
		if !slices.Contains(e.Sistemas, sistema) {
			continue
		}
		if c.Preferido[sistema] == e.Clave {
			return e
		}
		if r == nil {
			r = e
		}
	}
	return r
}

// carpetasDe: las carpetas que ha movido el usuario en los ajustes del emulador (relativas o no)
func resolver(base, r string) string {
	r = strings.ReplaceAll(r, `\`, "/")
	if strings.HasPrefix(r, ":/") {
		r = r[2:]
	}
	r = strings.TrimPrefix(r, "~/")
	if filepath.IsAbs(filepath.FromSlash(r)) && !strings.HasPrefix(r, "/") || (strings.HasPrefix(r, "/") && esCarpeta(filepath.FromSlash(r))) {
		return filepath.FromSlash(r)
	}
	return filepath.Join(base, filepath.FromSlash(r))
}

// casan los ficheros de una carpeta con un patrón: «*» es un nombre y «**», al final, todo lo de dentro
func ficherosDe(base, patron string) []string {
	partes := strings.Split(patron, "/")
	carpetas := []string{base}
	for i, p := range partes {
		var sig []string
		ultimo := i == len(partes)-1
		for _, c := range carpetas {
			switch {
			case p == "**":
				filepath.WalkDir(c, func(r string, d fs.DirEntry, err error) error {
					if err == nil && d.Type().IsRegular() && !strings.Contains(d.Name(), "tmp-puchisincro") {
						sig = append(sig, r)
					}
					return nil
				})
			case strings.Contains(p, "*"):
				es, _ := os.ReadDir(c)
				for _, e := range es {
					if ok, _ := filepath.Match(strings.ToLower(p), strings.ToLower(e.Name())); ok && e.IsDir() != ultimo {
						sig = append(sig, filepath.Join(c, e.Name()))
					}
				}
			default:
				if r := filepath.Join(c, p); hay(r) && (ultimo != esCarpeta(r)) {
					sig = append(sig, r)
				}
			}
		}
		carpetas = sig
	}
	return carpetas
}
