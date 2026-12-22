@ Arranque del programa de prueba de 3DS (propio)
	.arm
	.section .text.inicio,"ax"
	.global _start
_start:
	ldr r0, =__bss_start
	ldr r1, =__bss_end
	mov r2, #0
1:	cmp r0, r1
	strlo r2, [r0], #4
	blo 1b
	bl arranque
	bl main
	svc 0x03
	b .
	.global __aeabi_read_tp
__aeabi_read_tp:
	mrc p15, 0, r0, c13, c0, 3
	ldr r0, [r0, #0xC]
	bx lr
