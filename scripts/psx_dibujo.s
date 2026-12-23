# Segundo programa de prueba de PlayStation (propio, sin código de Sony): manda a la tarjeta gráfica las listas de
# palabras que le deja detrás scripts/roms_prueba.py (psx_escena). La primera, una vez: texturas y paletas. La segunda, en
# cada imagen: la escena. Cada lista empieza por cuántas palabras lleva. Sirve para comparar el dibujo por software con el
# de la tarjeta gráfica (v0.103.0) y para los packs de texturas.
# Ensamblado con llvm-mc -triple=mipsel -mcpu=mips2, como psx_prueba.s. Las listas van en 0x80010400.
	.set noreorder
	.set noat
	.text
inicio:
	lui	$s0, 0x1F80            # registros de entrada y salida
	sw	$zero, 0x1814($s0)     # GP1: reinicio
	lui	$t0, 0x0800
	ori	$t0, $t0, 0x0001
	sw	$t0, 0x1814($s0)       # GP1 08: 320 de ancho, 240 líneas
	lui	$t0, 0x06C6
	ori	$t0, $t0, 0x0260
	sw	$t0, 0x1814($s0)       # GP1 06: margen horizontal
	lui	$t0, 0x0704
	ori	$t0, $t0, 0x0010
	sw	$t0, 0x1814($s0)       # GP1 07: margen vertical
	lui	$t0, 0x0500
	sw	$t0, 0x1814($s0)       # GP1 05: la imagen empieza en (0, 0)
	lui	$t0, 0x0300
	sw	$t0, 0x1814($s0)       # GP1 03: imagen encendida
	lui	$s1, 0x8001
	ori	$s1, $s1, 0x0400
	bal	mandar                 # la primera lista, una vez
	nop
	move	$s2, $s1               # la segunda empieza donde acaba la primera
bucle:
	lw	$t0, 0x1070($s0)       # espera al barrido vertical (bit 0 de I_STAT) y lo borra
	nop
	andi	$t0, $t0, 1
	beqz	$t0, bucle
	nop
	li	$t0, -2
	sw	$t0, 0x1070($s0)
	move	$s1, $s2
	bal	mandar
	nop
	b	bucle
	nop

# Manda la lista de $s1 y lo deja en la palabra siguiente a la última
mandar:
	lw	$t1, 0($s1)
	addiu	$s1, $s1, 4
1:	lw	$t0, 0x1814($s0)       # ¿sitio para otra palabra? (bit 28 de GPUSTAT)
	lui	$t2, 0x1000
	and	$t0, $t0, $t2
	beqz	$t0, 1b
	nop
	lw	$t0, 0($s1)
	addiu	$t1, $t1, -1
	sw	$t0, 0x1810($s0)
	bnez	$t1, 1b
	addiu	$s1, $s1, 4
	jr	$ra
	nop
