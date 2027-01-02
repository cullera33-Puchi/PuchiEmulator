// Poner los emuladores que usa la app: bajarlos de su web oficial, dejarlos listos para el mando y la pantalla de la consola,
// y juntar lo que hace falta para estudiar un problema
package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
)

// deCada: el emulador que se pone para cada consola. Todos son de código libre: se pueden modificar
var deCada = map[string]string{"ps2": "pcsx2", "gc": "dolphin", "wii": "dolphin", "wiiu": "cemu", "x360": "xenia", "ps3": "rpcs3", "switch": "ryujinx", "psx": "retroarch", "n64": "retroarch"}

func bajarTexto(url string) (string, error) {
	q, _ := http.NewRequest("GET", url, nil)
	q.Header.Set("User-Agent", "PuchiEmulator")
	r, err := (&http.Client{Timeout: 30 * time.Second, CheckRedirect: soloSeguro}).Do(q)
	if err != nil {
		return "", err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return "", fmt.Errorf("%s: %s", url, r.Status)
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, 8<<20))
	return string(b), err
}

func bajarFichero(url, destino string) error {
	q, _ := http.NewRequest("GET", url, nil)
	q.Header.Set("User-Agent", "PuchiEmulator")
	r, err := (&http.Client{Timeout: 20 * time.Minute, CheckRedirect: soloSeguro}).Do(q)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return fmt.Errorf("%s: %s", url, r.Status)
	}
	f, err := os.Create(destino)
	if err != nil {
		return err
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), r.Body)
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil && r.ContentLength > 0 && n != r.ContentLength {
		err = errors.New("la descarga se ha cortado")
	}
	if s, ok := sumas.Load(url); ok && err == nil && hex.EncodeToString(h.Sum(nil)) != s {
		err = errors.New("la descarga no es la que publicaron")
	}
	return err
}

// sumas: la de cada fichero, cuando la web de donde sale la dice
var sumas sync.Map

func apuntarSuma(url, digest string) {
	if s, ok := strings.CutPrefix(digest, "sha256:"); ok && len(s) == 64 {
		sumas.Store(url, strings.ToLower(s))
	}
}

// soloSeguro: una web segura no puede mandar a una que no lo es
func soloSeguro(q *http.Request, antes []*http.Request) error {
	if len(antes) > 10 {
		return errors.New("demasiadas vueltas")
	}
	if antes[0].URL.Scheme == "https" && q.URL.Scheme != "https" {
		return errors.New("la descarga no es segura")
	}
	return nil
}

var (
	reDolphin = regexp.MustCompile(`https://dl\.dolphin-emu\.org/releases/[^"']+?-x64\.7z`)
	reRetro   = regexp.MustCompile(`/stable/(\d+)\.(\d+)\.(\d+)/`)
)

const retroWeb = "https://buildbot.libretro.com"

// dondeBajar: la última versión estable, mirada en la web o el repositorio oficial
func dondeBajar(clave string) (string, error) {
	switch clave {
	case "pcsx2", "cemu", "xenia", "rpcs3", "ryujinx", "eden":
		u := forjaDe[clave]
		if u == "" {
			u = "https://api.github.com/repos/" + map[string]string{"pcsx2": "PCSX2/pcsx2", "cemu": "cemu-project/Cemu", "xenia": "xenia-canary/xenia-canary", "rpcs3": "RPCS3/rpcs3-binaries-win"}[clave]
		}
		t, err := bajarTexto(u + "/releases/latest")
		if err != nil {
			return "", err
		}
		var v struct {
			Assets []struct {
				Name string `json:"name"`
				URL  string `json:"browser_download_url"`
				Suma string `json:"digest"`
			} `json:"assets"`
		}
		if err := json.Unmarshal([]byte(t), &v); err != nil {
			return "", err
		}
		for _, a := range v.Assets {
			apuntarSuma(a.URL, a.Suma)
		}
		if forjaDe[clave] != "" {
			var l []string
			for _, a := range v.Assets {
				l = append(l, a.Name)
			}
			if i := ficheroDe(clave, l, esAlly()); i >= 0 {
				return v.Assets[i].URL, nil
			}
			break
		}
		for _, a := range v.Assets {
			if n := strings.ToLower(a.Name); strings.Contains(n, "windows-x64") && (strings.HasSuffix(n, "qt.7z") || (clave == "cemu" && strings.HasSuffix(n, ".zip"))) || clave == "xenia" && strings.Contains(n, "windows") && (strings.HasSuffix(n, ".7z") || strings.HasSuffix(n, ".zip")) || clave == "rpcs3" && strings.Contains(n, "win64") && !strings.Contains(n, "clang") && strings.HasSuffix(n, ".7z") {
				return a.URL, nil
			}
		}
	case "dolphin":
		t, err := bajarTexto("https://dolphin-emu.org/download/")
		if u := reDolphin.FindString(t); u != "" {
			return u, nil
		}
		// Si su página no contesta, la última versión se sabe por su repositorio. El fichero sale igual de su servidor de descargas
		if t, e := bajarTexto("https://api.github.com/repos/dolphin-emu/dolphin/git/matching-refs/tags/2"); e == nil {
			if v := ultimaDolphin(t); v != "" {
				return "https://dl.dolphin-emu.org/releases/" + v + "/dolphin-" + v + "-x64.7z", nil
			}
		}
		if err != nil {
			return "", err
		}
	case "retroarch":
		t, err := bajarTexto(retroWeb + "/stable/")
		if err != nil {
			return "", err
		}
		mejor, n := "", 0
		for _, m := range reRetro.FindAllStringSubmatch(t, -1) {
			var a, b, c int
			fmt.Sscan(m[1]+" "+m[2]+" "+m[3], &a, &b, &c)
			if v := a*1000000 + b*1000 + c; v > n {
				mejor, n = m[1]+"."+m[2]+"."+m[3], v
			}
		}
		if mejor != "" {
			return retroWeb + "/stable/" + mejor + "/windows/x86_64/RetroArch.7z", nil
		}
	}
	return "", errors.New("la web oficial ha cambiado y no encuentro la descarga")
}

var reVersion = regexp.MustCompile(`"refs/tags/(2\d{3}[a-z]?)"`)

// ultimaDolphin: las versiones de Dolphin llevan el año y el mes, y una letra si hay otra detrás
func ultimaDolphin(t string) string {
	v := ""
	for _, m := range reVersion.FindAllStringSubmatch(t, -1) {
		v = max(v, m[1])
	}
	return v
}

// sacarZip: el tar de Windows no puede con algunos
func sacarZip(fichero, carpeta string) error {
	z, err := zip.OpenReader(fichero)
	if err != nil {
		return err
	}
	defer z.Close()
	for _, f := range z.File {
		n := filepath.FromSlash(strings.ReplaceAll(f.Name, `\`, "/"))
		if f.FileInfo().IsDir() || strings.HasSuffix(n, string(filepath.Separator)) {
			continue
		}
		if !filepath.IsLocal(n) {
			return errors.New("el .zip no es de fiar")
		}
		a := filepath.Join(carpeta, n)
		if err := os.MkdirAll(filepath.Dir(a), 0o755); err != nil {
			return err
		}
		if err := func() error {
			e, err := f.Open()
			if err != nil {
				return err
			}
			defer e.Close()
			s, err := os.Create(a)
			if err != nil {
				return err
			}
			if _, err = io.Copy(s, e); err != nil {
				s.Close()
				return err
			}
			return s.Close()
		}(); err != nil {
			return fmt.Errorf("no se ha podido descomprimir: %v", err)
		}
	}
	return nil
}

// sacar7z: con el tar de Windows 11, que los abre
func sacar7z(fichero, carpeta string) error {
	if err := os.MkdirAll(carpeta, 0o755); err != nil {
		return err
	}
	tar := filepath.Join(env("SystemRoot"), "System32", "tar.exe")
	if b, err := oculto(tar, "-xf", fichero, "-C", carpeta).CombinedOutput(); err != nil {
		return fmt.Errorf("no se ha podido descomprimir: %s", strings.TrimSpace(string(b)))
	}
	return nil
}

// unaDentro: muchos .7z traen una sola carpeta con todo
func unaDentro(d string) string {
	if es, _ := os.ReadDir(d); len(es) == 1 && es[0].IsDir() {
		return filepath.Join(d, es[0].Name())
	}
	return d
}

// ponerEmulador instala el de una consola, portátil y en su carpeta, sin tocar los que ya haya
func (p *Programa) ponerEmulador(clave string) error {
	d := filepath.Join(carpetaSitio(p.c), "Emuladores", suCarpeta[clave])
	e := p.emulador(clave)
	if e == nil || e.Exe == "" {
		if esCarpeta(d) {
			return fmt.Errorf("Ya hay una carpeta «%s» sin el emulador dentro.", d)
		}
		u, err := dondeBajar(clave)
		if err != nil {
			return fmt.Errorf("No se ha podido bajar: %v", err)
		}
		junto := d + ".a-medias"
		os.RemoveAll(junto)
		defer os.RemoveAll(junto)
		if err := bajarEmulador(u, junto); err != nil {
			return err
		}
		if err := renombrar(unaDentro(junto), d); err != nil {
			return err
		}
		anotar("Puesto %s, de %s", clave, u)
		apuntarPuesto(clave, u)
		if err := dejarListo(clave, d); err != nil {
			return err
		}
		if !slices.Contains(p.c.CarpetasEmuladores, filepath.Dir(d)) {
			p.c.CarpetasEmuladores = append(p.c.CarpetasEmuladores, filepath.Dir(d))
		}
		olvidarExes()
		p.es = buscarEmuladores(p.c)
		e = p.emulador(clave)
	}
	if clave == "retroarch" && e != nil {
		// Un fallo con una consola no deja sin la otra
		var fallos []error
		for _, x := range []string{"psx", "n64"} {
			if err := ponerNucleo(e, x); err != nil {
				fallos = append(fallos, err)
				continue
			}
			// La sincronización tiene que mirar las partidas en el mismo emulador que se abre
			p.c.Preferido[x] = "retroarch"
		}
		if err := errors.Join(fallos...); err != nil {
			guardarJSON("ajustes.json", p.c)
			return err
		}
	}
	// La tarjeta, en carpeta: es como se pasan las partidas de un juego sin tocar las de los demás
	if e = p.emulador(clave); e != nil && e.destino != nil && e.destino.Problema() != "" {
		if err := e.destino.Preparar(); err != nil {
			anotar("Tarjeta de %s sin preparar: %v", clave, err)
		}
	}
	return guardarJSON("ajustes.json", p.c)
}

// ponerNucleo baja el núcleo de RetroArch de una consola, de la web de RetroArch
func ponerNucleo(e *Emulador, sistema string) error {
	if nucleoDe(e, sistema) != "" {
		return nil
	}
	n := nucleosDe[sistema][0] + "_libretro.dll"
	tmp, err := os.MkdirTemp("", "puchi")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	f := filepath.Join(tmp, "nucleo.zip")
	if err := bajarFichero(retroWeb+"/nightly/windows/x86_64/latest/"+n+".zip", f); err != nil {
		return fmt.Errorf("No se ha podido bajar el emulador de %s: %v", nombreSistema[sistema], err)
	}
	z, err := zip.OpenReader(f)
	if err != nil {
		return err
	}
	defer z.Close()
	for _, x := range z.File {
		if filepath.Base(x.Name) != n {
			continue
		}
		r, err := x.Open()
		if err != nil {
			return err
		}
		b, err := io.ReadAll(r)
		r.Close()
		if err != nil {
			return err
		}
		return escribir(filepath.Join(e.Datos, "cores", n), b)
	}
	return fmt.Errorf("No se ha podido poner el emulador de %s.", nombreSistema[sistema])
}

/* ---- Los ajustes para la consola ---- */

// mandoPs2: cada botón del DualShock 2 en el mando de la consola, que Windows ve como uno de Xbox
var mandoPs2 = [][2]string{
	{"Type", "DualShock2"}, {"Up", "XInput-0/DPadUp"}, {"Right", "XInput-0/DPadRight"}, {"Down", "XInput-0/DPadDown"}, {"Left", "XInput-0/DPadLeft"},
	{"Triangle", "XInput-0/Y"}, {"Circle", "XInput-0/B"}, {"Cross", "XInput-0/A"}, {"Square", "XInput-0/X"}, {"Select", "XInput-0/Back"}, {"Start", "XInput-0/Start"},
	{"L1", "XInput-0/LeftShoulder"}, {"L2", "XInput-0/+LeftTrigger"}, {"R1", "XInput-0/RightShoulder"}, {"R2", "XInput-0/+RightTrigger"}, {"L3", "XInput-0/LeftStick"}, {"R3", "XInput-0/RightStick"},
	{"LUp", "XInput-0/-LeftY"}, {"LRight", "XInput-0/+LeftX"}, {"LDown", "XInput-0/+LeftY"}, {"LLeft", "XInput-0/-LeftX"},
	{"RUp", "XInput-0/-RightY"}, {"RRight", "XInput-0/+RightX"}, {"RDown", "XInput-0/+RightY"}, {"RLeft", "XInput-0/-RightX"},
	{"LargeMotor", "XInput-0/LargeMotor"}, {"SmallMotor", "XInput-0/SmallMotor"},
}

// mandoGc: por su sitio, no por su letra. Z, en el botón de arriba a la derecha
const mandoGc = "[GCPad1]\r\nDevice = XInput/0/Gamepad\r\nButtons/A = `Button A`\r\nButtons/B = `Button X`\r\nButtons/X = `Button B`\r\nButtons/Y = `Button Y`\r\nButtons/Z = `Shoulder R`\r\nButtons/Start = Start\r\n" +
	"Main Stick/Up = `Left Y+`\r\nMain Stick/Down = `Left Y-`\r\nMain Stick/Left = `Left X-`\r\nMain Stick/Right = `Left X+`\r\nC-Stick/Up = `Right Y+`\r\nC-Stick/Down = `Right Y-`\r\nC-Stick/Left = `Right X-`\r\nC-Stick/Right = `Right X+`\r\n" +
	"Triggers/L = `Trigger L`\r\nTriggers/R = `Trigger R`\r\nTriggers/L-Analog = `Trigger L`\r\nTriggers/R-Analog = `Trigger R`\r\nD-Pad/Up = `Pad N`\r\nD-Pad/Down = `Pad S`\r\nD-Pad/Left = `Pad W`\r\nD-Pad/Right = `Pad E`\r\nRumble/Motor = `Motor L` | `Motor R`\r\n"

// iniPcsx2: la configuración de PCSX2 con todo lo que pregunta la primera vez ya contestado
func iniPcsx2() string {
	t := "[UI]\r\nSettingsVersion = 1\r\nSetupWizardIncomplete = false\r\nStartFullscreen = true\r\nConfirmShutdown = false\r\n\r\n" +
		"[AutoUpdater]\r\nCheckAtStartup = false\r\n\r\n[EmuCore]\r\nEnableWideScreenPatches = false\r\n\r\n[EmuCore/GS]\r\nRenderer = 14\r\nupscale_multiplier = 2\r\nVsyncEnable = true\r\n\r\n" +
		"[InputSources]\r\nKeyboard = true\r\nMouse = true\r\nSDL = false\r\nXInput = true\r\n\r\n" +
		"[Filenames]\r\nBIOS = \r\n"
	pad, teclas := mandoPcsx2(nil)
	return seccionEntera(seccionEntera(t, "Pad1", pad), "Hotkeys", teclas)
}

// dejarListo: un emulador recién puesto, con el mando, a pantalla completa y al doble de resolución. Solo se hace con los que
// instala este programa: los ajustes de los que ya tenía el usuario no se tocan
func dejarListo(clave, d string) error {
	poner := func(r, t string) error { return escribir(filepath.Join(d, filepath.FromSlash(r)), []byte(t)) }
	switch clave {
	case "pcsx2":
		if err := poner("inis/PCSX2.ini", iniPcsx2()); err != nil {
			return err
		}
		return poner("portable.ini", "")
	case "dolphin":
		pad, teclas := mandoDolphin(nil)
		for r, t := range map[string]string{
			"portable.txt":                "",
			"User/Config/Dolphin.ini":     "[Analytics]\r\nEnabled = False\r\nPermissionAsked = True\r\n[AutoUpdate]\r\nUpdateTrack = \r\n[Core]\r\nGFXBackend = Vulkan\r\nSIDevice0 = 6\r\nSlotA = 8\r\nCPUThread = True\r\n[Display]\r\nFullscreen = True\r\n[Interface]\r\nConfirmStop = False\r\n",
			"User/Config/GFX.ini":         "[Settings]\r\nInternalResolution = 2\r\nShaderCompilationMode = 2\r\nWaitForShadersBeforeStarting = False\r\n[Hardware]\r\nVSync = True\r\n",
			"User/Config/GCPadNew.ini":    pad,
			"User/Config/Logger.ini":      "[Options]\r\nVerbosity = 2\r\nWriteToFile = True\r\n[Logs]\r\nBOOT = True\r\nCORE = True\r\nVideo = True\r\nHost GPU = True\r\n",
			"User/Config/WiimoteNew.ini":  Mando{}.wiimote(wiiNunchuk),
			"User/Config/Hotkeys.ini":     teclas,
			"User/GameSettings/.conserva": "",
		} {
			if err := poner(r, t); err != nil {
				return err
			}
		}
	case "rpcs3":
		// Sin sus avisos de la primera vez ni buscar versiones al abrirse
		if err := poner("portable/GuiConfigs/CurrentSettings.ini", "[main_window]\r\ninfoBoxEnabledWelcome=false\r\ninfoBoxEnabledInstallPUP=false\r\nconfirmationBoxExitGame=false\r\nconfirmationBoxBootGame=false\r\n\r\n[Meta]\r\ncheckUpdateStart=false\r\n"); err != nil {
			return err
		}
		return poner("portable/config/input_configs/global/Default.yml", mandoPs3)
	case "ryujinx":
		return poner("portable/Config.json", plantillaRyubing)
	case "eden":
		return poner("user/config/qt-config.ini", plantillaEden)
	case "xenia":
		// Con sus cosas al lado, y no en Documentos
		return poner("portable.txt", "")
	case "cemu":
		if err := poner("portable/settings.xml", ajustesCemu); err != nil {
			return err
		}
		return poner("portable/controllerProfiles/controller0.xml", mandoCemu(nil))
	case "retroarch":
		return poner("retroarch.cfg", "video_fullscreen = \"true\"\r\nvideo_driver = \"vulkan\"\r\nvideo_vsync = \"true\"\r\npause_nonactive = \"false\"\r\nuser_language = \"3\"\r\nquit_press_twice = \"false\"\r\nlog_to_file = \"true\"\r\nlog_to_file_timestamp = \"false\"\r\nlibretro_log_level = \"1\"\r\n"+
			"input_enable_hotkey_btn = \"7\"\r\ninput_menu_toggle_btn = \"nul\"\r\ninput_save_state_btn = \"4\"\r\ninput_load_state_btn = \"5\"\r\ninput_toggle_fast_forward_axis = \"+5\"\r\nsort_savefiles_enable = \"true\"\r\nautosave_interval = \"10\"\r\nsort_savestates_enable = \"false\"\r\n")
	}
	return nil
}

/* ---- Enviar para estudiarlo ---- */

// tamParte: el chat no admite ficheros de más de 30 MB
const tamParte = 24 << 20

var registrosDe = map[string][]string{
	"pcsx2": {"logs/emulog.txt", "inis/PCSX2.ini"}, "dolphin": {"Logs/dolphin.log", "Config/Dolphin.ini", "Config/GFX.ini"},
	"retroarch": {"logs/retroarch.log", "retroarch.cfg", "retroarch-core-options.cfg", "config/SwanStation/SwanStation.opt", "config/Mupen64Plus-Next/Mupen64Plus-Next.opt"}, "duckstation": {"duckstation.log", "settings.ini"},
}

// capturasDe: los fotogramas capturados con el atajo de PCSX2, y las grabaciones de Dolphin guardadas en su carpeta
var capturasDe = map[string][]string{"pcsx2": {"snaps/*.gs*", "snaps/*.zst", "snaps/*.xz"}, "dolphin": {"*.dff", "Dump/*.dff"}}

// sinNombre quita de un texto el nombre de usuario de Windows, que sale en las rutas
func sinNombre(t string) string {
	u := env("USERPROFILE")
	if u == "" {
		return t
	}
	for _, x := range []string{u, strings.ReplaceAll(u, `\`, "/"), strings.ReplaceAll(u, `\`, `\\`)} {
		t = regexp.MustCompile("(?i)"+regexp.QuoteMeta(x)).ReplaceAllLiteralString(t, "~")
	}
	return t
}

func colaDe(ruta string, cuanto int) string {
	b, err := os.ReadFile(ruta)
	if err != nil {
		return ""
	}
	if len(b) > cuanto {
		b = b[len(b)-cuanto:]
	}
	return sinNombre(strings.ToValidUTF8(string(b), "?"))
}

// Enviado: los ficheros preparados, y la carpeta donde están
type Enviado struct {
	Carpeta  string   `json:"carpeta"`
	Ficheros []string `json:"ficheros"`
	// Grandes: los que pasan del tope y no se pueden adjuntar
	Grandes []string `json:"grandes"`
}

// paraEnviar junta el registro del programa y del emulador y, si se piden, los guardados rápidos y las capturas de un juego
func (p *Programa) paraEnviar(j *JuegoApp, conGuardados bool, deLaApp string) (*Enviado, error) {
	d := filepath.Join(carpetaPropia(), "para enviar")
	if i := carpetaICloud(p.c); i != "" {
		d = filepath.Join(i, "PuchiEmulator", "Para enviar")
	}
	if err := os.MkdirAll(d, 0o755); err != nil {
		return nil, err
	}
	r := &Enviado{Carpeta: d, Ficheros: []string{}, Grandes: []string{}}
	ahora := time.Now().Format(formaFecha)
	type pieza struct {
		nombre, ruta string
		tam          int64
	}
	var textos [][2]string
	var piezas []pieza
	textos = append(textos, [2]string{"programa.txt", colaDe(filepath.Join(carpetaPropia(), "registro.txt"), 200<<10)}, [2]string{"app.txt", deLaApp}, [2]string{"equipo.txt", equipo(p)})
	for _, e := range p.es {
		if j != nil && deSistema(p.es, p.c, j.Sistema) != e {
			continue
		}
		for _, x := range registrosDe[e.Clave] {
			if t := colaDe(filepath.Join(e.Datos, filepath.FromSlash(x)), 400<<10); t != "" {
				textos = append(textos, [2]string{e.Clave + "/" + filepath.Base(x), t})
			}
		}
		if j == nil || !conGuardados {
			continue
		}
		var l []string
		for _, x := range e.Estados {
			for _, f := range ficherosDe(filepath.Dir(e.ruta(strings.SplitN(x, "/", 2)[0])), x) {
				if esEstadoDe(filepath.Base(f), j) {
					l = append(l, f)
				}
			}
		}
		for _, x := range capturasDe[e.Clave] {
			for _, f := range ficherosDe(e.Datos, x) {
				// Las de hoy: las capturas no siempre dicen de qué juego son
				if i, err := os.Stat(f); err == nil && time.Since(i.ModTime()) < 24*time.Hour && !slices.Contains(l, f) {
					l = append(l, f)
				}
			}
		}
		for _, f := range l {
			if i, err := os.Stat(f); err == nil {
				piezas = append(piezas, pieza{filepath.Base(f), f, i.Size()})
			}
		}
	}
	sort.Slice(piezas, func(a, b int) bool { return piezas[a].tam < piezas[b].tam })
	hacer := func(nombre string, f func(z *zip.Writer) error) error {
		s, err := os.Create(filepath.Join(d, nombre))
		if err != nil {
			return err
		}
		z := zip.NewWriter(s)
		err = f(z)
		if e := z.Close(); err == nil {
			err = e
		}
		if e := s.Close(); err == nil {
			err = e
		}
		if err != nil {
			os.Remove(s.Name())
			return err
		}
		r.Ficheros = append(r.Ficheros, nombre)
		if i, err := os.Stat(s.Name()); err == nil && i.Size() > 30_000_000 {
			r.Grandes = append(r.Grandes, nombre)
		}
		return nil
	}
	if err := hacer("Registro "+ahora+".zip", func(z *zip.Writer) error {
		for _, t := range textos {
			w, err := z.Create(t[0])
			if err == nil {
				_, err = io.WriteString(w, t[1])
			}
			if err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return nil, err
	}
	for parte := 1; len(piezas) > 0; parte++ {
		n, peso := 0, int64(0)
		for n < len(piezas) && (n == 0 || peso+piezas[n].tam < tamParte) {
			peso += piezas[n].tam
			n++
		}
		estas := piezas[:n]
		piezas = piezas[n:]
		if err := hacer(fmt.Sprintf("Guardados %s, parte %d.zip", ahora, parte), func(z *zip.Writer) error {
			for _, x := range estas {
				f, err := os.Open(x.ruta)
				if err != nil {
					return err
				}
				w, err := z.Create(x.nombre)
				if err == nil {
					_, err = io.Copy(w, f)
				}
				f.Close()
				if err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return nil, err
		}
	}
	return r, nil
}

// esEstadoDe: PCSX2 y Dolphin llaman a los guardados por el código del disco, y RetroArch por el nombre del juego
func esEstadoDe(nombre string, j *JuegoApp) bool {
	if s := codigo(j.Serie); len(s) >= 6 && strings.HasPrefix(codigo(nombre), s) {
		return true
	}
	n := strings.ToLower(nombre)
	for _, b := range nombresDe(j) {
		if strings.HasPrefix(n, strings.ToLower(b)+".") {
			return true
		}
	}
	return false
}

func equipo(p *Programa) string {
	t := fmt.Sprintf("%s %s\r\nProcesadores: %d\r\n%s\r\n", producto, version, runtime.NumCPU(), datosDelEquipo())
	for _, e := range p.es {
		t += e.Nombre + ": " + sinNombre(e.Exe) + "\r\n"
	}
	return t
}
