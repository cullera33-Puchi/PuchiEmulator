package main

import (
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

func delRegistro(ruta, nombre string) string {
	k, err := registry.OpenKey(registry.CURRENT_USER, ruta, registry.QUERY_VALUE)
	if err != nil {
		return ""
	}
	defer k.Close()
	v, _, err := k.GetStringValue(nombre)
	if err != nil {
		return ""
	}
	if x, err := registry.ExpandString(v); err == nil {
		return x
	}
	return v
}

func documentosDeWindows() string {
	return delRegistro(`Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders`, "Personal")
}

func rutaDolphin() string { return delRegistro(`Software\Dolphin Emulator`, "UserConfigPath") }

// unidades: los discos y las tarjetas, sin las de red
func unidades() []string {
	var r []string
	m, err := windows.GetLogicalDrives()
	if err != nil {
		return []string{`C:\`}
	}
	for i := 0; i < 26; i++ {
		if m&(1<<i) == 0 {
			continue
		}
		u := string(rune('A'+i)) + `:\`
		p, _ := windows.UTF16PtrFromString(u)
		if t := windows.GetDriveType(p); t == windows.DRIVE_FIXED || t == windows.DRIVE_REMOVABLE {
			r = append(r, u)
		}
	}
	return r
}

func listaProcesos() (map[string]bool, error) {
	r := map[string]bool{}
	h, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(h)
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(h, &e); err == nil; err = windows.Process32Next(h, &e) {
		r[strings.ToLower(windows.UTF16ToString(e.ExeFile[:]))] = true
	}
	if len(r) == 0 {
		return nil, errors.New("Windows no da la lista de programas abiertos")
	}
	return r, nil
}

func rutaDeJunto(resto string) string {
	u, d, ok := strings.Cut(resto, "/")
	if !ok || len(u) != 1 {
		return ""
	}
	return filepath.Join(u+`:\`, filepath.FromSlash(d))
}

func oculto(nombre string, args ...string) *exec.Cmd {
	c := exec.Command(nombre, args...)
	// Sin consola. Con HideWindow, además, la ventana de elegir carpeta podría no verse
	// Fuera de la carpeta del programa, o Windows no la deja borrar al quitarlo
	c.Dir = os.TempDir()
	c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
	return c
}

func lanzar(exe string, args ...string) error {
	c := exec.Command(exe, args...)
	c.Dir = filepath.Dir(exe)
	return c.Start()
}

// abrirVentana: Edge sin barras, que está en todos los Windows 11; si no, el navegador que haya
func abrirVentana(url string) error {
	for _, b := range []string{env("ProgramFiles(x86)"), env("ProgramFiles"), env("LOCALAPPDATA")} {
		if e := filepath.Join(b, "Microsoft", "Edge", "Application", "msedge.exe"); b != "" && hay(e) {
			return exec.Command(e, "--app="+url, "--window-size=1100,760", "--user-data-dir="+filepath.Join(carpetaPropia(), "ventana"), "--no-first-run", "--no-default-browser-check").Start()
		}
	}
	return abrirConWindows(url)
}

func abrirConWindows(que string) error {
	p, err := windows.UTF16PtrFromString(que)
	if err != nil {
		return err
	}
	abrir, _ := windows.UTF16PtrFromString("open")
	return windows.ShellExecute(0, abrir, p, nil, nil, windows.SW_SHOWNORMAL)
}

func abrirEnExplorador(d string) error { return abrirConWindows(d) }

// psTexto: un texto dentro de un guion de PowerShell, sin que nada de dentro se ejecute
// PowerShell toma también las comillas tipográficas por comillas simples
func psTexto(t string) string {
	return "'" + strings.NewReplacer("'", "''", "‘", "‘‘", "’", "’’", "‚", "‚‚", "‛", "‛‛").Replace(t) + "'"
}

func powershell(guion string) (string, error) {
	b, err := oculto("powershell.exe", "-NoProfile", "-STA", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='Stop'; "+guion).Output()
	return strings.TrimSpace(string(b)), err
}

func elegirCarpeta(titulo string) (string, error) {
	return powershell("Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.Form; $f.TopMost=$true; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description=" + psTexto(titulo) + "; if($d.ShowDialog($f) -eq 'OK'){ $d.SelectedPath }")
}

const (
	claveInicio  = `Software\Microsoft\Windows\CurrentVersion\Run`
	claveQuitar  = `Software\Microsoft\Windows\CurrentVersion\Uninstall\PuchiSincro`
	nombreAccion = "PuchiSincro"
)

func ponerAlInicio(si bool) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, claveInicio, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if !si {
		if err := k.DeleteValue(nombreAccion); err != nil && err != registry.ErrNotExist {
			return err
		}
		return nil
	}
	return k.SetStringValue(nombreAccion, `"`+rutaInstalado()+`" fondo`)
}

func accesos() []string {
	escritorio := delRegistro(`Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders`, "Desktop")
	if escritorio == "" {
		escritorio = filepath.Join(env("USERPROFILE"), "Desktop")
	}
	return []string{filepath.Join(escritorio, "PuchiSincro.lnk"), filepath.Join(env("APPDATA"), "Microsoft", "Windows", "Start Menu", "Programs", "PuchiSincro.lnk")}
}

func instalarEnWindows(exe string) error {
	g := "$w=New-Object -ComObject WScript.Shell; "
	for _, a := range accesos() {
		g += "$s=$w.CreateShortcut(" + psTexto(a) + "); $s.TargetPath=" + psTexto(exe) + "; $s.WorkingDirectory=" + psTexto(filepath.Dir(exe)) + "; $s.Description='Partidas entre el iPhone y este ordenador'; $s.Save(); "
	}
	if _, err := powershell(g); err != nil {
		anotar("Sin accesos directos: %v", err)
	}
	k, _, err := registry.CreateKey(registry.CURRENT_USER, claveQuitar, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	for n, v := range map[string]string{"DisplayName": "PuchiSincro", "DisplayVersion": version, "Publisher": "PuchiEmulator", "DisplayIcon": exe, "InstallLocation": filepath.Dir(exe), "UninstallString": `"` + exe + `" quitar`} {
		if err := k.SetStringValue(n, v); err != nil {
			return err
		}
	}
	k.SetDWordValue("NoModify", 1)
	return k.SetDWordValue("NoRepair", 1)
}

// desinstalarDeWindows quita el programa. Las partidas, las copias de iCloud y las de antes de cada cambio se quedan
func desinstalarDeWindows() error {
	if err := ponerAlInicio(false); err != nil {
		return err
	}
	for _, a := range accesos() {
		os.Remove(a)
	}
	if err := registry.DeleteKey(registry.CURRENT_USER, claveQuitar); err != nil && err != registry.ErrNotExist {
		return err
	}
	// Un programa abierto no se puede borrar a sí mismo: lo hace Windows al cerrarse
	exe := rutaInstalado()
	return oculto("powershell.exe", "-NoProfile", "-Command", "Start-Sleep 4; Remove-Item -LiteralPath "+psTexto(exe)+","+psTexto(exe+".viejo")+" -Force -ErrorAction SilentlyContinue; Remove-Item -LiteralPath "+psTexto(filepath.Dir(exe))+" -ErrorAction SilentlyContinue").Start()
}

// soloUno: el permiso para trabajar, que tiene un solo programa a la vez y Windows suelta al cerrarse, aunque sea de golpe
func soloUno() (io.Closer, error) {
	os.MkdirAll(carpetaPropia(), 0o755)
	p, err := windows.UTF16PtrFromString(filepath.Join(carpetaPropia(), "en-uso"))
	if err != nil {
		return nil, err
	}
	// Sin compartir: el segundo que lo abre recibe un error
	h, err := windows.CreateFile(p, windows.GENERIC_READ|windows.GENERIC_WRITE, 0, nil, windows.OPEN_ALWAYS, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(h), "en-uso"), nil
}

func avisoGrave(titulo, texto string) {
	a, _ := windows.UTF16PtrFromString(titulo)
	b, _ := windows.UTF16PtrFromString(texto)
	windows.MessageBox(0, b, a, windows.MB_ICONERROR)
}
