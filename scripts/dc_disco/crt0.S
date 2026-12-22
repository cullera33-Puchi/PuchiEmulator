! Arranque del programa de prueba propio de Dreamcast (SH-4, v0.87.0). Se carga en 0x8C010000
	.section .text.inicio,"ax"
	.globl _inicio
_inicio:
	! Interrupciones cerradas, banco 0 y privilegio. El compilador espera la doble precisión puesta
	mov.l	k_sr, r0
	ldc	r0, sr
	mov.l	k_pila, r15
	mov.l	k_fpscr, r0
	lds	r0, fpscr
	! BSS a cero
	mov.l	k_bss, r1
	mov.l	k_fin, r2
	mov	#0, r0
1:	cmp/hs	r2, r1
	bt	2f
	mov.l	r0, @r1
	bra	1b
	add	#4, r1
2:	mov.l	k_vbr, r0
	ldc	r0, vbr
	mov.l	k_main, r0
	jsr	@r0
	nop
3:	bra	3b
	nop
	.align 2
k_sr:	.long	0x400000F0
k_pila:	.long	0x8CFF0000
k_fpscr:	.long	0x000C0001
k_bss:	.long	__bss_start
k_fin:	.long	_end
k_vbr:	.long	_tabla
k_main:	.long	main

! Tabla de excepciones: solo se usa la entrada de las interrupciones (VBR + 0x600)
	.align 8
	.globl _tabla
_tabla:
	.space	0x100
	! Excepción: se queda aquí, con el código en la RAM
	mov.l	k_expevt, r0
	mov.l	@r0, r0
	mov.l	k_err, r1
	mov.l	r0, @r1
4:	bra	4b
	nop
	.align 2
k_expevt:	.long	0xFF000024
k_err:	.long	excepcion
	.space	0x600 - (. - _tabla)
	! TMU0: cuenta y quita el aviso. Usa el banco 1 de registros, que pone la propia interrupción
	mov.l	k_tcr, r0
	mov.w	@r0, r1
	mov.w	k_unf, r2
	and	r2, r1
	mov.w	r1, @r0
	mov.l	k_tics, r0
	mov.l	@r0, r1
	add	#1, r1
	mov.l	r1, @r0
	rte
	nop
k_unf:	.word	0xFEFF
	.align 2
k_tcr:	.long	0xFFD80010
k_tics:	.long	tics

! ---- Coma flotante con las instrucciones propias del SH-4 ----
! El compilador entra en cada función con la doble precisión puesta (PR); estas instrucciones la piden
! quitada, así que cada función la quita y la vuelve a poner
	.macro SIMPLE
	sts	fpscr, r1
	mov.l	9f, r0
	xor	r0, r1
	lds	r1, fpscr
	.endm
	.macro DOBLE
	sts	fpscr, r1
	mov.l	9f, r0
	xor	r0, r1
	lds	r1, fpscr
	.endm

	.align 2
	.globl cargar_matriz
cargar_matriz:	! (const float m[16])
	SIMPLE
	frchg
	.irp r, 0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15
	fmov.s	@r4+, fr\r
	.endr
	frchg
	DOBLE
	rts
	nop
	.align 2
9:	.long	0x00080000

	.globl transformar
transformar:	! (float v[4])
	SIMPLE
	fmov.s	@r4+, fr0
	fmov.s	@r4+, fr1
	fmov.s	@r4+, fr2
	fmov.s	@r4+, fr3
	ftrv	xmtrx, fv0
	fmov.s	fr3, @-r4
	fmov.s	fr2, @-r4
	fmov.s	fr1, @-r4
	fmov.s	fr0, @-r4
	DOBLE
	rts
	nop
	.align 2
9:	.long	0x00080000

	.globl seno_coseno
seno_coseno:	! (unsigned angulo, float sc[2])
	SIMPLE
	lds	r4, fpul
	fsca	fpul, dr4
	fmov.s	fr4, @r5
	add	#4, r5
	fmov.s	fr5, @r5
	DOBLE
	rts
	nop
	.align 2
9:	.long	0x00080000

	.globl raiz_inversa
raiz_inversa:	! (float *f)
	SIMPLE
	fmov.s	@r4, fr0
	fsrra	fr0
	fmov.s	fr0, @r4
	DOBLE
	rts
	nop
	.align 2
9:	.long	0x00080000
! Lote de vértices, como el de un juego: transforma, divide por la profundidad, multiplica por la
! pantalla y guarda. (const float *entrada, float *salida, int n, const float escala[2])
	.globl lote
lote:
	SIMPLE
	fmov.s	fr12, @-r15
	fmov.s	fr13, @-r15
	fmov.s	@r7+, fr12
	fmov.s	@r7, fr13
	mov	#0, r3
5:	fmov.s	@r4+, fr0
	pref	@r4
	fmov.s	@r4+, fr1
	fldi1	fr3
	fmov.s	@r4+, fr2
	fldi1	fr5
	ftrv	xmtrx, fv0
	fdiv	fr3, fr5
	fmov	fr12, fr6
	fmul	fr5, fr0
	fmov	fr13, fr7
	fmul	fr5, fr1
	fmac	fr0, fr12, fr6
	fmov.s	fr6, @r5
	add	#4, r5
	fmov	fr1, fr0
	fmac	fr0, fr13, fr7
	fmov.s	fr7, @r5
	add	#4, r5
	fldi0	fr8
	fmov.s	fr5, @r5
	add	#4, r5
	fcmp/gt	fr6, fr8
	bf	6f
	add	#1, r3
6:	ftrc	fr6, fpul
	sts	fpul, r0
	add	r0, r3
	add	#4, r4
	dt	r6
	bf/s	5b
	add	#4, r5
	fmov.s	@r15+, fr13
	fmov.s	@r15+, fr12
	DOBLE
	rts
	mov	r3, r0
	.align 2
9:	.long	0x00080000
