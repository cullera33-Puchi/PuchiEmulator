//go:build !windows || !app

package main

func mandosSdl() []Mando                        { return nil }
func botonesSdl() uint32                        { return 0 }
func dejarSdl()                                 {}
func ultimoXinput() int                         { return 0 }
func seguirMandos(<-chan struct{}, func() bool) {}
