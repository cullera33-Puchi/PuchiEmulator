// Arranque del ARM9: PU con cachés como un juego (RAM principal cacheable, DTCM, ITCM) e interrupciones en ITCM
.cpu arm946e-s
.arm
.section .inicio,"ax"
.global _start
.type _start,%function
_start:
  mov r0,#0x04000000
  str r0,[r0,#0x208]          // IME=0
  mrc p15,0,r1,c1,c0,0
  bic r1,r1,#1                // PU apagada mientras se configura
  mcr p15,0,r1,c1,c0,0
  ldr r2,=(0x04000000|(25<<1)|1)   // 0: E/S y vídeo, 64 MB, sin caché
  mcr p15,0,r2,c6,c0,0
  ldr r2,=(0x02000000|(21<<1)|1)   // 1: RAM principal, 4 MB, con cachés
  mcr p15,0,r2,c6,c1,0
  ldr r2,=(0x027E0000|(15<<1)|1)   // 2: compartida, sin caché
  mcr p15,0,r2,c6,c2,0
  ldr r2,=(0xFFFF0000|(14<<1)|1)   // 3: BIOS, con caché
  mcr p15,0,r2,c6,c3,0
  ldr r2,=(0x01FF8000|(14<<1)|1)   // 4: ITCM
  mcr p15,0,r2,c6,c4,0
  mov r2,#0x0A                 // datos con caché: 1 y 3
  mcr p15,0,r2,c2,c0,0
  mcr p15,0,r2,c2,c0,1
  mov r2,#0x02
  mcr p15,0,r2,c3,c0,0
  ldr r2,=0x33333333
  mcr p15,0,r2,c5,c0,2
  mcr p15,0,r2,c5,c0,3
  mrc p15,0,r1,c1,c0,0
  ldr r2,=0x1005
  orr r1,r1,r2
  mcr p15,0,r1,c1,c0,0
  // pilas
  msr cpsr_c,#0xD2
  ldr sp,=0x03003F80
  msr cpsr_c,#0x1F
  ldr sp,=0x03003E00
  // ITCM: copia el código de interrupciones
  ldr r0,=__itcm_carga
  ldr r1,=__itcm_ini
  ldr r2,=__itcm_fin
1: cmp r1,r2
  ldrlo r3,[r0],#4
  strlo r3,[r1],#4
  blo 1b
  ldr r1,=__bss_ini
  ldr r2,=__bss_fin
  mov r3,#0
2: cmp r1,r2
  strlo r3,[r1],#4
  blo 2b
  ldr r0,=irq9
  ldr r1,=0x03003FFC
  str r0,[r1]
  ldr r0,=principal
  bx r0
.ltorg
.section .itcm,"ax"
irq9:
  push {r0-r3,r12,lr}
  mov r0,#0x04000000
  ldr r1,[r0,#0x210]
  ldr r2,[r0,#0x214]
  and r1,r1,r2
  str r1,[r0,#0x214]
  ldr r3,=0x03003FF8
  ldr r2,[r3]
  orr r2,r2,r1
  str r2,[r3]
  ldr r3,=vblanks
  tst r1,#1
  ldrne r2,[r3]
  addne r2,r2,#1
  strne r2,[r3]
  pop {r0-r3,r12,lr}
  bx lr
.ltorg
.text
.global copia32
.type copia32,%function
// copia por bloques, como la memcpy de los juegos: r0 destino, r1 origen, r2 bytes (múltiplo de 32)
copia32:
  push {r4-r10,lr}
1: ldmia r1!,{r3-r10}
  stmia r0!,{r3-r10}
  subs r2,r2,#32
  bgt 1b
  pop {r4-r10,pc}
.global para_irq
.type para_irq,%function
para_irq:                      // «Wait For Interrupt», lo que usa el sistema de los juegos en su hilo parado
  mov r0,#0
  mcr p15,0,r0,c7,c0,4
  bx lr
.global espera_vbl
.type espera_vbl,%function
espera_vbl:
  swi 0x050000
  bx lr
