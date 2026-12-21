| Mega CD (v0.75.0): BIOS de prueba propia, sin nada de Sega, para las pruebas de la app.
| Ensamblada con m68k-linux-gnu-as y pasada a binario con m68k-linux-gnu-objcopy (scripts/roms_prueba.py
| guarda el resultado en hexadecimal, como el de la Saturn).
|
| El procesador principal arranca aquí: apaga la pantalla, copia el programa del procesador secundario
| a su memoria de programa (PRG-RAM) y lo pone en marcha. Después, en bucle, lee el mando, pasa al
| secundario si A está pulsado (palabra de órdenes 0) y pinta el fondo del color que le da el secundario
| (palabra de estado 0).
|
| El procesador secundario pide al lector el índice del disco (orden 2, primera y última pista) y lee la
| memoria de partida (la memoria interna de la consola). Color: azul si el disco tiene dos pistas (la de
| datos y una de música), magenta si no; rojo al arrancar si la memoria ya tenía la marca 0x5A; verde
| mientras se pulsa A, y escribe la marca. Con un color en 0xFF1000 (v0.84.0, para comprobar los trucos),
| ese; a cero, el de siempre.

	.text
	.globl	_start
_start:
	.long	0x00FFFE00		| pila del procesador principal
	.long	inicio
	.rept	62
	.long	vacio
	.endr

	.org	0x100
	.ascii	"SEGA MEGA DRIVE "
	.ascii	"(C)PUCH 2026.DEC"
	.ascii	"PUCHIEMULATOR BIOS DE PRUEBA                    "
	.ascii	"PUCHIEMULATOR BIOS DE PRUEBA                    "
	.ascii	"BR PRUEBA-00   "

	.org	0x200
inicio:
	move.w	#0x2700, %sr
	lea	0xC00004, %a0		| control del VDP
	lea	0xC00000, %a1		| datos del VDP
	move.w	#0x8004, (%a0)		| registro 0: paleta completa
	move.w	#0x8104, (%a0)		| registro 1: pantalla apagada (se ve el fondo)
	move.w	#0x8700, (%a0)		| registro 7: fondo, color 0
	move.l	#0xC0000000, (%a0)	| CRAM 0 = negro mientras arranca
	move.w	#0, (%a1)

	move.w	#0, 0xFF1000		| sin color puesto por un truco
	lea	0xA12000, %a2		| registros del Mega CD
	move.b	#0x02, 1(%a2)		| secundario parado y en reset; el principal tiene su bus
1:	btst	#1, 1(%a2)
	beq	1b
	move.b	#0, 2(%a2)		| sin protección de escritura en PRG-RAM
	move.b	#0, 3(%a2)		| banco 0 de PRG-RAM en 0x020000
	lea	sub_programa(%pc), %a3
	lea	0x020000, %a4
	move.w	#(sub_fin - sub_programa) / 4 - 1, %d7
2:	move.l	(%a3)+, (%a4)+
	dbra	%d7, 2b
	move.w	#0, 0x10(%a2)		| órdenes: A suelto
	move.b	#0x01, 1(%a2)		| fin del reset: el secundario arranca

	lea	0xA10003, %a5		| mando 1
	move.b	#0x40, 0xA10009		| TH del mando como salida
bucle:
	move.b	#0, (%a5)		| TH = 0: A y Start
	nop
	nop
	move.b	(%a5), %d0
	moveq	#0, %d1
	btst	#4, %d0			| A (0 si está pulsado)
	bne	3f
	moveq	#1, %d1
3:	move.w	%d1, 0x10(%a2)		| palabra de órdenes 0, al secundario
	move.w	0x20(%a2), %d2		| palabra de estado 0: el color
	move.w	0xFF1000, %d3
	beq	4f
	move.w	%d3, %d2
4:
	move.l	#0xC0000000, (%a0)
	move.w	%d2, (%a1)		| CRAM 0
	bra	bucle

vacio:
	rte

| Programa del procesador secundario: se copia al principio de la PRG-RAM, que es su dirección 0
	.balign	4
sub_programa:
	.long	0x00080000		| pila: el final de la PRG-RAM (512 KB)
	.long	sub_inicio - sub_programa
	.rept	62
	.long	sub_vacio - sub_programa
	.endr
sub_inicio:
	move.w	#0x2700, %sr
	lea	0xFF8000, %a5		| registros del Mega CD vistos desde el secundario
	move.w	#0x0200, 0x42(%a5)	| orden 2 del lector: informe del índice
	move.w	#0x0004, 0x44(%a5)	| primera y última pista
	move.w	#0, 0x46(%a5)
	move.w	#0, 0x48(%a5)
	move.w	#0, 0x4A(%a5)		| la última palabra lanza la orden
	move.b	0x3D(%a5), %d3		| última pista (unidades, en BCD)
	move.w	#0x0E00, %d4		| azul
	cmpi.b	#2, %d3
	beq	4f
	move.w	#0x0E0E, %d4		| magenta: el disco no tiene las dos pistas
4:	lea	0xFE0001, %a6		| primer byte de la memoria de partida
	cmpi.b	#0x5A, (%a6)
	bne	sub_bucle
	move.w	#0x000E, %d4		| rojo: ya tenía la marca
sub_bucle:
	move.w	0x10(%a5), %d0		| palabra de órdenes 0, del principal
	move.w	%d4, %d1
	tst.w	%d0
	beq	5f
	move.b	#0x5A, (%a6)		| marca en la memoria de partida
	move.w	#0x00E0, %d1		| verde
5:	move.w	%d1, 0x20(%a5)		| palabra de estado 0, al principal
	bra	sub_bucle
sub_vacio:
	rte
	.balign	4
sub_fin:
