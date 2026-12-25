# Escena de prueba de Nintendo 64 (propia, sin código de Nintendo). Se ejecuta desde 0xA4000040, como n64_prueba.s.
# scripts/n64_escena.py deja en el cartucho los datos (vértices, texturas y listas de dibujo) y las matrices de cada
# imagen. Aquí solo se copian a la RAM, se pide cada imagen al procesador gráfico y se enseña cuando acaba.
	.set noreorder
	.set noat
	.text
inicio:
	lui	$t0, 0xA440            # VI, como en n64_prueba.s
	li	$t1, 0x0000320E
	sw	$t1, 0x00($t0)
	lui	$t1, 0x0010
	sw	$t1, 0x04($t0)
	li	$t1, 320
	sw	$t1, 0x08($t0)
	li	$t1, 2
	sw	$t1, 0x0C($t0)
	li	$t1, 0x03E52239
	sw	$t1, 0x14($t0)
	li	$t1, 0x0000020D
	sw	$t1, 0x18($t0)
	li	$t1, 0x00000C15
	sw	$t1, 0x1C($t0)
	li	$t1, 0x0C150C15
	sw	$t1, 0x20($t0)
	li	$t1, 0x006C02EC
	sw	$t1, 0x24($t0)
	li	$t1, 0x002501FF
	sw	$t1, 0x28($t0)
	li	$t1, 0x000E0204
	sw	$t1, 0x2C($t0)
	li	$t1, 0x00000200
	sw	$t1, 0x30($t0)
	li	$t1, 0x00000400
	sw	$t1, 0x34($t0)

	# Los datos: del cartucho (0x1000) a la RAM (0x00200000)
	lui	$a0, 0x0020
	lui	$a1, 0x1000
	ori	$a1, $a1, 0x1000
	lui	$a2, 0x0004            # 256 KB
	bal	copiar
	nop
	move	$s0, $zero             # imagen
bucle:
	# Las matrices de esta imagen: 4 KB desde 0x00041000 del cartucho a 0x00240000. Hay 32 imágenes
	lui	$a0, 0x0024
	andi	$t1, $s0, 31
	sll	$t1, $t1, 12
	lui	$a1, 0x1004
	ori	$a1, $a1, 0x1000
	addu	$a1, $a1, $t1
	li	$a2, 0x1000
	bal	copiar
	nop
	# La tarea para el procesador gráfico, en 0xA4000FC0. Las direcciones, al principio de los datos
	lui	$t0, 0xA400
	ori	$t0, $t0, 0x0FC0
	lui	$t2, 0xA020
	li	$t1, 1                 # lista de dibujo
	sw	$t1, 0x00($t0)
	sw	$zero, 0x04($t0)
	lw	$t1, 0x00($t2)         # programa (no hay: el emulador solo mira su nombre)
	sw	$t1, 0x08($t0)
	li	$t3, 0x100
	sw	$t3, 0x0C($t0)
	sw	$t1, 0x10($t0)
	li	$t3, 0x1000
	sw	$t3, 0x14($t0)
	lw	$t1, 0x04($t2)         # sus datos, con el nombre
	sw	$t1, 0x18($t0)
	li	$t3, 0x800
	sw	$t3, 0x1C($t0)
	sw	$zero, 0x20($t0)
	sw	$zero, 0x24($t0)
	sw	$zero, 0x28($t0)
	sw	$zero, 0x2C($t0)
	andi	$t1, $s0, 1            # la lista de esta pantalla (hay dos)
	sll	$t1, $t1, 2
	addu	$t1, $t1, $t2
	lw	$t1, 0x08($t1)
	sw	$t1, 0x30($t0)
	li	$t3, 0x800
	sw	$t3, 0x34($t0)
	sw	$zero, 0x38($t0)
	sw	$zero, 0x3C($t0)
	# Fuera el aviso de antes, y en marcha
	lui	$t3, 0xA430
	li	$t1, 0x0800
	sw	$t1, 0x00($t3)
	lui	$t4, 0xA404
	li	$t1, 0x012D
	sw	$t1, 0x10($t4)
espera:
	lw	$t1, 0x08($t3)
	andi	$t1, $t1, 0x20
	beq	$t1, $zero, espera
	nop
	# Enseña lo dibujado (0x00100000 o 0x00128000) y espera al final de la pantalla
	lui	$t0, 0xA440
	andi	$t1, $s0, 1
	lui	$t2, 0x0010
	beq	$t1, $zero, 1f
	nop
	lui	$t2, 0x0012
	ori	$t2, $t2, 0x8000
1:	sw	$t2, 0x04($t0)
	.ifdef CAMPOS                  # cada imagen, durante varias pantallas: un juego a 30 o a 20
	li	$t5, CAMPOS
	.endif
2:
	.ifdef APAGA                   # y la penúltima pantalla de cada imagen, apagada
	li	$t6, 2
	lui	$t7, 0x006C
	bne	$t5, $t6, 4f
	ori	$t7, $t7, 0x02EC
	move	$t7, $zero
4:	sw	$t7, 0x24($t0)
	.endif
5:	lw	$t1, 0x10($t0)
	slti	$t1, $t1, 0x100
	bne	$t1, $zero, 5b         # hasta la mitad de abajo
	nop
3:	lw	$t1, 0x10($t0)
	slti	$t1, $t1, 0x100
	beq	$t1, $zero, 3b         # y hasta la de arriba de la siguiente
	nop
	.ifdef CAMPOS
	addiu	$t5, $t5, -1
	bne	$t5, $zero, 2b
	nop
	.endif
	b	bucle
	addiu	$s0, $s0, 1

# Copia $a2 bytes del cartucho ($a1) a la RAM ($a0) por la PI
copiar:
	lui	$t0, 0xA460
	sw	$a0, 0x00($t0)
	sw	$a1, 0x04($t0)
	addiu	$t1, $a2, -1
	sw	$t1, 0x0C($t0)
1:	lw	$t1, 0x10($t0)
	andi	$t1, $t1, 3
	bne	$t1, $zero, 1b
	nop
	jr	$ra
	nop
