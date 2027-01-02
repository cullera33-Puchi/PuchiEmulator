//go:build windows

package main

import (
	"testing"
	"unsafe"
)

// Lo que mide cada cosa en bluetoothapis.h, en 64 bits: un hueco de menos y Windows escribiría fuera
func TestMedidasBluetooth(t *testing.T) {
	for _, x := range [][2]uintptr{{unsafe.Sizeof(btRadios{}), 4}, {unsafe.Sizeof(btRadio{}), 520}, {unsafe.Sizeof(btBusca{}), 40}, {unsafe.Sizeof(btAparato{}), 560}, {unsafe.Offsetof(btBusca{}.radio), 32}, {unsafe.Offsetof(btAparato{}.direccion), 8}, {unsafe.Offsetof(btAparato{}.conectado), 20}, {unsafe.Offsetof(btAparato{}.nombre), 64}} {
		if x[0] != x[1] {
			t.Errorf("mide %d, no %d", x[0], x[1])
		}
	}
	// Sin Bluetooth, como en la máquina de las pruebas, no falla y lo dice
	t.Logf("%+v", buscarMandosWii("mirar"))
	t.Logf("%+v", buscarMandosWii(""))
}
