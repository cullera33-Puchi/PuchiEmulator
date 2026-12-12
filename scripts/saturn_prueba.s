! Programa de prueba propio de Saturn (SH-2), en el IP del disco. La BIOS emulada de Yabause
! lo copia a 0x06002000 y salta a 0x06002E00 (la sección de texto empieza ahí).
! Carga: los dos SH-2 trabajando sin parar, el 68000 en marcha y VDP1 dibujando la lista de
! órdenes (polígonos y sprites con textura) en cada imagen. El color de fondo sigue al esclavo.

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
	W16	0x25E7FFFE, 0x7C00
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
	mov.l	k_lista_fin, r3
copia:
	mov.w	@r1+, r0
	mov.w	r0, @r2
	add	#2, r2
	cmp/hs	r3, r1
	bf	copia
	W16	0x25D00004, 2
.if SONIDO
	! 68000: pila, inicio en 0x400 y un bucle que suma
	W32	0x25A00000, 0x0007FF00
	W32	0x25A00004, 0x00000400
	W32	0x25A00400, 0x528060FC
	mov	#6, r4
	bsr	smpc
	nop
.endif
.if ESCLAVO
	W32	0x06000250, esclavo
	mov	#2, r4
	bsr	smpc
	nop
.endif
	mov.l	k_buf_m, r8
	mov	#0, r9
	mov	#0, r12
	mov.l	k_color, r13
	mov.l	k_cont_s, r14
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
	mov.l	k_vueltas_m, r1
	mov.l	r12, @r1
.if REALISTA
	mov.l	k_k, r0
	cmp/hs	r0, r12
	bf	sigue
	mov	#0, r12
	mov.l	k_tvstat, r1
3:	mov.w	@r1, r0
	tst	#8, r0
	bt	3b
4:	mov.w	@r1, r0
	tst	#8, r0
	bf	4b
	mov.l	k_imagenes, r1
	mov.l	@r1, r0
	add	#1, r0
	mov.l	r0, @r1
	mov.l	k_aviso, r1
	mov	#1, r0
	mov.l	r0, @r1
sigue:
.endif
	! Fondo azul con el rojo según las vueltas del esclavo
	mov.l	@r14, r0
	shlr8	r0
	shlr2	r0
	shlr2	r0
	and	#0x1F, r0
	mov.w	k_azul, r1
	or	r1, r0
	mov.w	r0, @r13
	bra	principal
	nop

esclavo:
	mov.l	k_pila_s, r15
	mov.l	k_buf_s, r8
	mov.l	k_cont_s, r13
	mov	#0, r12
s_bucle:
.if REALISTA
	mov.l	k_aviso, r1
5:	mov.l	@r1, r0
	tst	r0, r0
	bt	5b
	mov	#0, r0
	mov.l	r0, @r1
	mov.l	k_m, r9
6:
.endif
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
.if REALISTA
	dt	r9
	bf	6b
.endif
	bra	s_bucle
	nop

	! Orden al SMPC (r4): espera a que esté libre, marca SF, escribe COMREG y espera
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
	.align 2
k_pila_m:	.long	0x060FFFF0
k_pila_s:	.long	0x060EFFF0
k_lista:	.long	lista
k_lista_fin:	.long	lista_fin
k_vdp1:	.long	0x25C00000
k_buf_m:	.long	0x06040000
k_buf_s:	.long	0x06060000
k_color:	.long	0x25E7FFFE
k_cont_s:	.long	0x26080000
k_vueltas_m:	.long	0x26080008
k_imagenes:	.long	0x26080004
k_aviso:	.long	0x26080010
k_tvstat:	.long	0x25F80004
k_k:	.long	VUELTAS_M
k_m:	.long	VUELTAS_S
k_sf:	.long	0x20100063
k_comreg:	.long	0x2010001F

	.align 3
lista:
	.incbin	"lista.bin"
lista_fin:
