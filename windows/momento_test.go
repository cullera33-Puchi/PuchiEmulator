//go:build app

package main

import (
	"net"
	"strings"
	"testing"
	"time"
)

// Un RetroArch que va a lo que se le diga por imagen: lee todo lo que ha llegado, y una orden solo vale si en la imagen anterior no estaba
func retroDeMentira(t *testing.T, imagen time.Duration, callaA int) (net.Conn, func() (ranura int, guardadas []int)) {
	s, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	bien(t, err)
	para, hecho := make(chan struct{}), make(chan struct{})
	ranura, guardadas, ordenes := 0, []int{}, 0
	go func() {
		defer close(hecho)
		antes := map[string]bool{}
		b := make([]byte, 4096)
		for {
			select {
			case <-para:
				return
			case <-time.After(imagen):
			}
			ahora := map[string]bool{}
			for {
				s.SetReadDeadline(time.Now().Add(time.Millisecond))
				n, de, err := s.ReadFromUDP(b)
				if err != nil {
					break
				}
				x := strings.TrimSpace(string(b[:n]))
				if x != "GET_STATUS" {
					ahora[x] = true
					ordenes++
				} else if callaA == 0 || ordenes < callaA {
					s.WriteToUDP([]byte("GET_STATUS PLAYING psx,Juego,crc32=0\n"), de)
				}
			}
			if ahora["STATE_SLOT_PLUS"] && !antes["STATE_SLOT_PLUS"] {
				ranura++
			}
			if ahora["STATE_SLOT_MINUS"] && !antes["STATE_SLOT_MINUS"] {
				ranura--
			}
			if ahora["SAVE_STATE"] && !antes["SAVE_STATE"] {
				guardadas = append(guardadas, ranura)
			}
			antes = ahora
		}
	}()
	c, err := net.Dial("udp", s.LocalAddr().String())
	bien(t, err)
	return c, func() (int, []int) {
		time.Sleep(3 * imagen)
		close(para)
		<-hecho
		s.Close()
		return ranura, guardadas
	}
}

func TestElMomentoVaSiempreALaRanura10(t *testing.T) {
	for _, imagen := range []time.Duration{time.Millisecond, 16 * time.Millisecond, 40 * time.Millisecond} {
		c, fin := retroDeMentira(t, imagen, 0)
		bien(t, momentoRetro(c))
		if r, g := fin(); r != 0 || len(g) != 1 || g[0] != 10 {
			t.Fatalf("a %v: ranura %d, guardado en %v", imagen, r, g)
		}
	}
	// Si deja de contestar a mitad, no se guarda en ninguna
	c, fin := retroDeMentira(t, time.Millisecond, 6)
	if momentoRetro(c) == nil {
		t.Fatal("tenía que decirlo")
	}
	if _, g := fin(); len(g) != 0 {
		t.Fatal(g)
	}
}
