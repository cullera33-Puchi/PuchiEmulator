.cpu arm7tdmi
.arm
.section .inicio,"ax"
.global _start
.type _start,%function
_start:
  mov r0,#0x04000000
  str r0,[r0,#0x208]
  msr cpsr_c,#0xD2
  ldr sp,=0x0380FF80
  msr cpsr_c,#0x1F
  ldr sp,=0x0380FD00
  ldr r1,=__bss_ini
  ldr r2,=__bss_fin
  mov r3,#0
2: cmp r1,r2
  strlo r3,[r1],#4
  blo 2b
  ldr r0,=irq7
  ldr r1,=0x0380FFFC
  str r0,[r1]
  ldr r0,=principal7
  bx r0
irq7:
  mov r0,#0x04000000
  ldr r1,[r0,#0x210]
  ldr r2,[r0,#0x214]
  and r1,r1,r2
  str r1,[r0,#0x214]
  ldr r3,=pendiente
  ldr r2,[r3]
  orr r2,r2,r1
  str r2,[r3]
  bx lr
.global para7
.type para7,%function
para7:
  swi 0x060000
  bx lr
.ltorg
