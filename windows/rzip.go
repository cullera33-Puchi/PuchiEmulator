package main

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"io"
)

// sinRzip: las partidas de RetroArch con «Compresión de archivos de guardado» activada
func sinRzip(b []byte) ([]byte, error) {
	if len(b) < 20 || !bytes.HasPrefix(b, []byte("#RZIPv")) || b[7] != '#' {
		return b, nil
	}
	if b[6] != 1 {
		return nil, errors.New("la partida de RetroArch está comprimida de una forma que no se entiende: desactiva la compresión de partidas en sus ajustes")
	}
	malo := errors.New("la partida de RetroArch está dañada")
	total := binary.LittleEndian.Uint64(b[12:])
	if total > 64<<20 {
		return nil, malo
	}
	var r []byte
	for i := 20; i+4 <= len(b) && uint64(len(r)) < total; {
		n := int(binary.LittleEndian.Uint32(b[i:]))
		i += 4
		if n < 0 || i+n > len(b) {
			return nil, malo
		}
		z, err := zlib.NewReader(bytes.NewReader(b[i : i+n]))
		if err != nil {
			return nil, malo
		}
		d, err := io.ReadAll(io.LimitReader(z, int64(total)+1))
		if err != nil {
			return nil, malo
		}
		r = append(r, d...)
		i += n
	}
	if uint64(len(r)) != total {
		return nil, malo
	}
	return r, nil
}
