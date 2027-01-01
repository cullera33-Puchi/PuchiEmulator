package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows/registry"
)

// El «Visual C++» de Microsoft, que usan casi todos los emuladores. Windows no lo trae, y sin él no se abren o se cierran al momento
const visualWeb = "https://aka.ms/vs/17/release/vc_redist.x64.exe"

func faltaVisual() bool {
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64`, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return true
	}
	defer k.Close()
	de := func(n string) uint64 { v, _, _ := k.GetIntegerValue(n); return v }
	// Con uno de hace años, los emuladores de ahora se cierran solos
	return de("Installed") != 1 || de("Major") < 14 || de("Major") == 14 && de("Minor") < 40
}

func ponerVisual() error {
	if !faltaVisual() {
		return nil
	}
	tmp, err := os.MkdirTemp("", "puchi")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	f := filepath.Join(tmp, "vc_redist.x64.exe")
	if err := bajarFichero(visualWeb, f); err != nil {
		return fmt.Errorf("No se ha podido bajar de Microsoft: %v", err)
	}
	ps := func(x string) (string, error) {
		b, err := oculto("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", x).Output()
		return strings.TrimSpace(string(b)), err
	}
	// Va con permisos de administrador: solo si lo firma Microsoft
	firma, err := ps(`$s=Get-AuthenticodeSignature '` + strings.ReplaceAll(f, "'", "''") + `'; "$($s.Status)|$($s.SignerCertificate.Subject)"`)
	if err != nil || !strings.HasPrefix(firma, "Valid|") || !strings.Contains(firma, "O=Microsoft Corporation") {
		anotar("Visual C++ sin firma de Microsoft: %s %v", firma, err)
		return errors.New("Lo que se ha bajado no lleva la firma de Microsoft: no se instala.")
	}
	_, err = ps(`try { $p=Start-Process -FilePath '` + strings.ReplaceAll(f, "'", "''") + `' -ArgumentList '/install','/quiet','/norestart' -Verb RunAs -Wait -PassThru; exit $p.ExitCode } catch { exit 1223 }`)
	codigo := 0
	var x *exec.ExitError
	if errors.As(err, &x) {
		codigo = x.ExitCode()
	} else if err != nil {
		return err
	}
	anotar("Visual C++: %d", codigo)
	switch {
	case codigo == 1223:
		return errors.New("Windows ha pedido permiso y no se le ha dado. Sin esto, varios emuladores no se abren.")
	case codigo == 3010 || !faltaVisual():
		return nil
	}
	return fmt.Errorf("No se ha podido instalar (%d).", codigo)
}
