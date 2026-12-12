! Programa de prueba propio de Saturn (SH-2, v0.54.0), en el IP del disco. La BIOS emulada de Yabause
! lo copia a 0x06002000 y salta a 0x06002E00, donde empieza la sección de texto. Se ensambla con
! sh4-linux-gnu-as --isa=sh2 -big y se enlaza en 0x06002E00; scripts/roms_prueba.py lleva el resultado y
! le añade detrás la configuración (bloque «config») y la lista de órdenes de VDP1.
!
! - Fondo azul; rojo si la RAM de respaldo (la partida) tiene la marca 0x5A en su último byte.
! - Con A, verde, y escribe la marca; con Z, amarillo; con R, magenta (botones leídos con INTBACK).
! - Carga: el maestro hace «vm» vueltas de trabajo por imagen y espera a la siguiente (con vm a 0, no
!   para nunca); el esclavo hace «vs» vueltas cada vez que el maestro le avisa. El 68000 suma en un
!   bucle y VDP1 dibuja en cada imagen la lista que va detrás del programa.

	.macro W16 dir, val
	mov.l	1f, r1
	mov.l	2f, r0
	bra	3f
	mov.w	r0, @r1
	.align 2
1:	.long	\dir
2:	.long	\val
3:
	.endm

	.macro W32 dir, val
	mov.l	1f, r1
	mov.l	2f, r0
	bra	3f
	mov.l	r0, @r1
	.align 2
1:	.long	\dir
2:	.long	\val
3:
	.endm

	.text
inicio:
	mov.l	k_pila_m, r15
	! VDP2: imagen encendida a 320 x 224, color de fondo en la VRAM y sprites de VDP1 delante
	W16	0x25F80000, 0x8000
	W16	0x25F800AC, 0x0003
	W16	0x25F800AE, 0xFFFF
	W16	0x25F800E0, 0x0020
	W16	0x25F800F0, 0x0707
	W16	0x25F800F2, 0x0707
	W16	0x25F800F4, 0x0707
	W16	0x25F800F6, 0x0707
	! VDP1: búfer de 16 bits, borrado a transparente en toda la imagen
	W16	0x25D00000, 0
	W16	0x25D00002, 0
	W16	0x25D00006, 0
	W16	0x25D00008, 0
	W16	0x25D0000A, 0x50DF
	! Lista de órdenes y texturas a la VRAM de VDP1
	mov.l	k_lista, r1
	mov.l	k_vdp1, r2
	mov.l	k_tam_lista, r3
	mov.l	@r3, r3
	add	r1, r3
copia:
	mov.w	@r1+, r0
	mov.w	r0, @r2
	add	#2, r2
	cmp/hs	r3, r1
	bf	copia
	W16	0x25D00004, 2
	! Color de base: rojo si la partida tiene la marca, azul si no
	mov.l	k_marca, r1
	mov.b	@r1, r0
	extu.b	r0, r0
	cmp/eq	#0x5A, r0
	mov.w	k_azul, r0
	bf	1f
	mov	#0x1F, r0
1:	mov.l	k_base, r1
	mov.l	r0, @r1
	mov.l	k_color, r1
	mov.w	r0, @r1
	! 68000: pila, inicio en 0x400 y un bucle que suma
	mov.l	k_sonido, r0
	mov.l	@r0, r0
	tst	r0, r0
	bt	sin_sonido
	W32	0x25A00000, 0x0007FF00
	W32	0x25A00004, 0x00000400
	W32	0x25A00400, 0x528060FC
	mov	#6, r4
	bsr	smpc
	nop
sin_sonido:
	mov.l	k_esclavo, r0
	mov.l	@r0, r0
	tst	r0, r0
	bt	sin_esclavo
	W32	0x06000250, esclavo
	mov	#2, r4
	bsr	smpc
	nop
sin_esclavo:
	mov.l	k_buf_m, r8
	mov	#0, r9
	mov	#0, r12
	mov.l	k_vm, r14
	mov.l	@r14, r14
principal:
	mov	r8, r10
	mov.w	k_n, r11
interior:
	mov.l	@r10, r0
	add	r9, r0
	xor	r12, r0
	shll	r0
	mov.l	r0, @r10
	add	r0, r9
	add	#4, r10
	dt	r11
	bf	interior
	add	#1, r12
	tst	r14, r14
	bt	principal
	cmp/hs	r14, r12
	bf	principal
	mov	#0, r12
	! Espera a la imagen siguiente (fin de la zona visible), avisa al esclavo y lee el mando
	mov.l	k_tvstat, r1
4:	mov.w	@r1, r0
	tst	#8, r0
	bt	4b
5:	mov.w	@r1, r0
	tst	#8, r0
	bf	5b
	mov.l	k_aviso, r1
	mov	#1, r0
	mov.l	r0, @r1
	bsr	mando
	nop
	bra	principal
	nop

	! Mando: INTBACK con los datos de los periféricos; OREG2 y OREG3 son los botones (0, pulsado)
mando:
	sts.l	pr, @-r15
	mov.l	k_ireg0, r1
	mov	#0, r0
	mov.b	r0, @r1
	mov	#0x0A, r0
	mov.b	r0, @(2, r1)
	mov	#-16, r0
	mov.b	r0, @(4, r1)
	mov	#0x10, r4
	bsr	smpc
	nop
	mov.l	k_oreg2, r1
	mov.b	@r1, r5
	mov.b	@(2, r1), r0
	mov	r0, r6
	mov.l	k_base, r1
	mov.l	@r1, r7
	! A: verde y la marca en la partida
	mov	r5, r0
	tst	#4, r0
	bf	6f
	mov.w	k_verde, r7
	mov.l	k_marca, r1
	mov	#0x5A, r0
	mov.b	r0, @r1
6:	! Z: amarillo
	mov	r6, r0
	tst	#0x10, r0
	bf	7f
	mov.w	k_amarillo, r7
7:	! R: magenta
	mov	r6, r0
	tst	#0x80, r0
	bf	8f
	mov.w	k_magenta, r7
8:	mov.l	k_color, r1
	mov.w	r7, @r1
	lds.l	@r15+, pr
	rts
	nop

esclavo:
	mov.l	k_pila_s, r15
	mov.l	k_buf_s, r8
	mov.l	k_cont_s, r13
	mov	#0, r12
	mov.l	k_vs, r14
	mov.l	@r14, r14
s_bucle:
	! Con vs, espera el aviso del maestro
	tst	r14, r14
	bt	s_trabajo
	mov.l	k_aviso, r1
1:	mov.l	@r1, r0
	tst	r0, r0
	bt	1b
	mov	#0, r0
	mov.l	r0, @r1
	mov	r14, r9
s_trabajo:
	mov	r8, r10
	mov.w	k_n, r11
s_interior:
	mov.l	@r10, r0
	add	r12, r0
	not	r0, r0
	mov.l	r0, @r10
	add	#4, r10
	dt	r11
	bf	s_interior
	add	#1, r12
	mov.l	r12, @r13
	tst	r14, r14
	bt	s_trabajo
	dt	r9
	bf	s_trabajo
	bra	s_bucle
	nop

	! Orden al SMPC (r4): espera a que esté libre, marca SF, escribe COMREG y espera a que acabe
smpc:
	mov.l	k_sf, r1
	mov.l	k_comreg, r2
1:	mov.b	@r1, r0
	tst	#1, r0
	bf	1b
	mov	#1, r0
	mov.b	r0, @r1
	mov.b	r4, @r2
2:	mov.b	@r1, r0
	tst	#1, r0
	bf	2b
	rts
	nop

	.align 2
k_n:	.word	512
k_azul:	.word	0x7C00
k_verde:	.word	0x03E0
k_amarillo:	.word	0x03FF
k_magenta:	.word	0x7C1F
	.align 2
k_pila_m:	.long	0x060FFFF0
k_pila_s:	.long	0x060EFFF0
k_lista:	.long	lista
k_tam_lista:	.long	tam_lista
k_vm:	.long	vm
k_vs:	.long	vs
k_esclavo:	.long	con_esclavo
k_sonido:	.long	con_sonido
k_vdp1:	.long	0x25C00000
k_buf_m:	.long	0x06040000
k_buf_s:	.long	0x06060000
k_color:	.long	0x25E7FFFE
k_base:	.long	0x26080014
k_cont_s:	.long	0x26080000
k_aviso:	.long	0x26080010
k_tvstat:	.long	0x25F80004
k_marca:	.long	0x0018FFFF
k_ireg0:	.long	0x20100001
k_oreg2:	.long	0x20100025
k_sf:	.long	0x20100063
k_comreg:	.long	0x2010001F

	! Configuración: la rellena scripts/roms_prueba.py
	.align 3
vm:	.long	0
vs:	.long	0
con_esclavo:	.long	1
con_sonido:	.long	1
tam_lista:	.long	0
	.long	0
lista:
