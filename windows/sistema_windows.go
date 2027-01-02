package main

import (
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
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
	// Solo en las pruebas
	if u := os.Getenv("PUCHI_UNIDAD"); u != "" {
		return []string{u}
	}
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
	claveInicio = `Software\Microsoft\Windows\CurrentVersion\Run`
	claveQuitar = `Software\Microsoft\Windows\CurrentVersion\Uninstall\`
)

func ponerAlInicio(si bool) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, claveInicio, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if !si {
		if err := k.DeleteValue(producto); err != nil && err != registry.ErrNotExist {
			return err
		}
		return nil
	}
	return k.SetStringValue(producto, `"`+rutaInstalado()+`" fondo`)
}

func accesos(producto string) []string {
	escritorio := delRegistro(`Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders`, "Desktop")
	if escritorio == "" {
		escritorio = filepath.Join(env("USERPROFILE"), "Desktop")
	}
	return []string{filepath.Join(escritorio, producto+".lnk"), filepath.Join(env("APPDATA"), "Microsoft", "Windows", "Start Menu", "Programs", producto+".lnk")}
}

func instalarEnWindows(exe string) error {
	g := "$w=New-Object -ComObject WScript.Shell; "
	for _, a := range accesos(producto) {
		g += "$s=$w.CreateShortcut(" + psTexto(a) + "); $s.TargetPath=" + psTexto(exe) + "; $s.WorkingDirectory=" + psTexto(filepath.Dir(exe)) + "; $s.Description='Juegos y partidas, iguales en el iPhone y en este ordenador'; $s.Save(); "
	}
	if _, err := powershell(g); err != nil {
		anotar("Sin accesos directos: %v", err)
	}
	k, _, err := registry.CreateKey(registry.CURRENT_USER, claveQuitar+producto, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	for n, v := range map[string]string{"DisplayName": producto, "DisplayVersion": version, "Publisher": "PuchiEmulator", "DisplayIcon": exe, "InstallLocation": filepath.Dir(exe), "UninstallString": `"` + exe + `" quitar`} {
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
	for _, a := range accesos(producto) {
		os.Remove(a)
	}
	if err := registry.DeleteKey(registry.CURRENT_USER, claveQuitar+producto); err != nil && err != registry.ErrNotExist {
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
	windows.MessageBox(0, b, a, windows.MB_ICONERROR|windows.MB_TOPMOST|windows.MB_SETFOREGROUND)
}

const (
	atrFuera    = 0x1000   // FILE_ATTRIBUTE_OFFLINE
	atrFijado   = 0x80000  // FILE_ATTRIBUTE_PINNED: «Mantener siempre en este dispositivo»
	atrSuelto   = 0x100000 // FILE_ATTRIBUTE_UNPINNED: «Liberar espacio»
	atrSeTraera = 0x400000 // FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS
)

// enNube: el fichero se ve en iCloud Drive, pero sus datos no están en el disco
func enNube(ruta string) bool {
	p, err := windows.UTF16PtrFromString(ruta)
	if err != nil {
		return false
	}
	a, err := windows.GetFileAttributes(p)
	return err == nil && a&(atrFuera|atrSeTraera) != 0
}

// quedarse pide a iCloud que tenga el fichero siempre en el disco, o que libere su sitio. El fichero de iCloud no se toca
func quedarse(ruta string, si bool) error {
	p, err := windows.UTF16PtrFromString(ruta)
	if err != nil {
		return err
	}
	a, err := windows.GetFileAttributes(p)
	if err != nil {
		return err
	}
	// Solo los atributos que se pueden poner
	a &= windows.FILE_ATTRIBUTE_READONLY | windows.FILE_ATTRIBUTE_HIDDEN | windows.FILE_ATTRIBUTE_SYSTEM | windows.FILE_ATTRIBUTE_ARCHIVE | windows.FILE_ATTRIBUTE_NOT_CONTENT_INDEXED
	if si {
		a |= atrFijado
	} else {
		a |= atrSuelto
	}
	return windows.SetFileAttributes(p, a)
}

func espacioLibre(carpeta string) int64 {
	for !esCarpeta(carpeta) && filepath.Dir(carpeta) != carpeta {
		carpeta = filepath.Dir(carpeta)
	}
	p, err := windows.UTF16PtrFromString(carpeta)
	if err != nil {
		return 0
	}
	var libre uint64
	if windows.GetDiskFreeSpaceEx(p, &libre, nil, nil) != nil {
		return 0
	}
	return int64(libre)
}

// abrirVentanaApp: la app a pantalla completa. Con su propia carpeta de Edge, donde quedan sus datos
func abrirVentanaApp(url string) error {
	for _, b := range []string{env("ProgramFiles(x86)"), env("ProgramFiles"), env("LOCALAPPDATA")} {
		if e := filepath.Join(b, "Microsoft", "Edge", "Application", "msedge.exe"); b != "" && hay(e) {
			return exec.Command(e, "--app="+url, "--start-fullscreen", "--disable-popup-blocking", "--disable-features=Translate", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--force-device-scale-factor="+escalaDe(altoPantalla(), enGrande()), "--user-data-dir="+filepath.Join(carpetaPropia(), "app"), "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required").Start()
		}
	}
	return abrirConWindows(url)
}

// enGrande: lo elegido o, en «Auto», si la pantalla mide medio metro de alto o más, que ya es una tele
func enGrande() bool {
	if t := leerConfig().Tamano; t != "" {
		return t == "grande"
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	u, g := windows.NewLazySystemDLL("user32.dll"), windows.NewLazySystemDLL("gdi32.dll")
	dc, _, _ := u.NewProc("GetDC").Call(0)
	if dc == 0 {
		return false
	}
	defer u.NewProc("ReleaseDC").Call(0, dc)
	const vertSize = 6
	mm, _, _ := g.NewProc("GetDeviceCaps").Call(dc, vertSize)
	return int32(mm) >= 500
}

// ponerEnergia suspende, apaga o reinicia
func ponerEnergia(que string) error {
	if que == "suspender" {
		// Vuelve al despertar
		go dormir()
		return nil
	}
	return oculto("shutdown.exe", map[string]string{"apagar": "/s", "reiniciar": "/r"}[que], "/t", "0").Start()
}

// dormir: suspender y no hibernar. Con rundll32 los números no llegan y Windows hiberna. Las consolas como la Ally no tienen la
// suspensión de siempre, sino la de los móviles, y a esa se entra apagando la pantalla
func dormir() {
	var t windows.Token
	if windows.OpenProcessToken(windows.CurrentProcess(), windows.TOKEN_ADJUST_PRIVILEGES|windows.TOKEN_QUERY, &t) == nil {
		p := windows.Tokenprivileges{PrivilegeCount: 1}
		p.Privileges[0].Attributes = windows.SE_PRIVILEGE_ENABLED
		if windows.LookupPrivilegeValue(nil, windows.StringToUTF16Ptr("SeShutdownPrivilege"), &p.Privileges[0].Luid) == nil {
			windows.AdjustTokenPrivileges(t, false, &p, 0, nil, nil)
		}
		t.Close()
	}
	if r, _, err := windows.NewLazySystemDLL("powrprof.dll").NewProc("SetSuspendState").Call(0, 0, 0); r&0xff == 0 {
		anotar("Suspender, apagando la pantalla (%v)", err)
		const todas, orden, pantalla, apagada = 0xFFFF, 0x112, 0xF170, 2
		windows.NewLazySystemDLL("user32.dll").NewProc("PostMessageW").Call(todas, orden, pantalla, apagada)
	}
}

// altoPantalla: los puntos de verdad de la pantalla principal, sin el tamaño de texto de Windows. 0 si no se sabe
func altoPantalla() int {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	u, g := windows.NewLazySystemDLL("user32.dll"), windows.NewLazySystemDLL("gdi32.dll")
	dc, _, _ := u.NewProc("GetDC").Call(0)
	if dc == 0 {
		return 0
	}
	defer u.NewProc("ReleaseDC").Call(0, dc)
	const desktopVertRes = 117
	n, _, _ := g.NewProc("GetDeviceCaps").Call(dc, desktopVertRes)
	return int(n)
}

// quitarPuchiSincro: este programa hace lo mismo y más. Sus datos se conservan, que son los de este
func quitarPuchiSincro() {
	if k, err := registry.OpenKey(registry.CURRENT_USER, claveInicio, registry.SET_VALUE); err == nil {
		k.DeleteValue("PuchiSincro")
		k.Close()
	}
	for _, a := range accesos("PuchiSincro") {
		os.Remove(a)
	}
	registry.DeleteKey(registry.CURRENT_USER, claveQuitar+"PuchiSincro")
	d := filepath.Join(env("LOCALAPPDATA"), "Programs", "PuchiSincro")
	for _, n := range []string{"PuchiSincro.exe", "PuchiSincro.exe.viejo"} {
		os.Remove(filepath.Join(d, n))
	}
	os.Remove(d)
}

// esAlly: la ROG Ally, cualquiera de sus modelos
func esAlly() bool { return strings.Contains(strings.ToLower(datosDelEquipo()), "ally") }

func datosDelEquipo() string {
	leer := func(ruta, nombre string) string {
		k, err := registry.OpenKey(registry.LOCAL_MACHINE, ruta, registry.QUERY_VALUE)
		if err != nil {
			return ""
		}
		defer k.Close()
		v, _, _ := k.GetStringValue(nombre)
		return v
	}
	return strings.Join([]string{
		"Equipo: " + leer(`HARDWARE\DESCRIPTION\System\BIOS`, "SystemProductName"),
		"Procesador: " + leer(`HARDWARE\DESCRIPTION\System\CentralProcessor\0`, "ProcessorNameString"),
		"Gráfica: " + leer(`SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0000`, "DriverDesc") + ", " + leer(`SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0000`, "DriverVersion"),
		"Windows: " + leer(`SOFTWARE\Microsoft\Windows NT\CurrentVersion`, "CurrentBuild"),
	}, "\r\n")
}
