# Programa 2, memoria: cargas y guardados big-endian de 8, 16 y 32 bits (con signo, con
# actualización, indexados, de bytes invertidos), lmw y stmw, sobre dos búferes de 256 KB.
# Cada vuelta: copia A a B con lmw/stmw, suma B por medias palabras y bytes, modifica A en
# 4.096 sitios elegidos por el generador y pasa 64 KB de B a una zona de A con actualización.
# Sumas: 0 a 5, acumuladores r14 a r19; 6, suma de A al final; 7, estado del generador (r3).

        .include "comun.inc"
        INICIO 2, 8

        .set TAM, 0x40000       # 256 KB por búfer

        .bss
        .balign 32
bufA:   .space TAM
bufB:   .space TAM

        .text
principal:
        LI32 r3, 0x9E3779B9     # estado del generador
        LI32 r21, 0x0019660D
        LA r13, bufA            # bases fuera de r24 a r31, que pisa lmw
        LA r2, bufB
        # A con valores del generador, B a cero
        lis r0, (TAM/4)@h
        ori r0, r0, (TAM/4)@l
        mtctr r0
        addi r4, r13, -4
        addi r5, r2, -4
        li r6, 0
ini:    mullw r3, r3, r21
        addis r3, r3, 0x3C6F
        addi r3, r3, -0x0CA1
        stwu r3, 4(r4)
        stwu r6, 4(r5)
        bdnz ini
        li r14, 0
        li r15, 0
        li r16, 0
        li r17, 0
        li r18, 0
        li r19, 0
        LI32 r22, VUELTAS
        li r23, 0               # vuelta actual

vuelta:
        # (a) copia A -> B, 32 bytes por paso
        li r0, TAM/32
        mtctr r0
        mr r4, r13
        mr r5, r2
copia:  lmw r24, 0(r4)
        stmw r24, 0(r5)
        addi r4, r4, 32
        addi r5, r5, 32
        bdnz copia

        # (b) suma de B por medias palabras, bytes y palabras, 16 bytes por paso
        li r0, TAM/16
        mtctr r0
        mr r4, r2
        li r12, 12
sumab:  lhz r6, 0(r4)
        lha r7, 2(r4)
        lbz r8, 4(r4)
        lbz r9, 7(r4)
        lwz r10, 8(r4)
        lwbrx r11, r12, r4
        add r14, r14, r6
        add r15, r15, r7
        add r16, r16, r8
        xor r16, r16, r9
        add r17, r17, r10
        xor r18, r18, r11
        addi r4, r4, 16
        bdnz sumab

        # (c) 4.096 lecturas y escrituras dispersas en A
        li r0, 4096
        mtctr r0
disp:   mullw r3, r3, r21
        addis r3, r3, 0x3C6F
        addi r3, r3, -0x0CA1
        rlwinm r6, r3, 0, 14, 29        # palabra: 0 a 0x3FFFC
        lwzx r7, r13, r6
        add r7, r7, r3
        stwx r7, r13, r6
        rlwinm r8, r3, 16, 14, 30       # media palabra
        lhzx r9, r13, r8
        addi r9, r9, 1
        sthx r9, r13, r8
        lhax r10, r2, r8
        add r19, r19, r10
        rlwinm r10, r3, 8, 14, 31       # byte
        lbzx r11, r13, r10
        add r11, r11, r23
        stbx r11, r13, r10
        lhbrx r12, r2, r6
        add r17, r17, r12
        rlwinm r8, r3, 24, 14, 30
        sthbrx r3, r13, r8
        rlwinm r6, r3, 4, 14, 29
        stwbrx r7, r13, r6
        bdnz disp

        # (d) 64 KB de B a A + 128 KB, con actualización (16 bytes por paso)
        li r0, 4096
        mtctr r0
        addi r4, r2, -4
        addis r5, r13, 2                 # A + 0x20000
        addi r5, r5, -4
paso:   lwzu r6, 4(r4)                   # B+0
        lhzu r7, 4(r4)                   # B+4
        lhau r8, 2(r4)                   # B+6
        lbzu r9, 2(r4)                   # B+8
        lbzu r10, 1(r4)                  # B+9
        lwz r11, 3(r4)                   # B+12
        addi r4, r4, 3                   # r4 = B+12
        add r6, r6, r23
        stwu r6, 4(r5)                   # A+0
        sthu r7, 4(r5)                   # A+4
        sthu r8, 2(r5)                   # A+6
        stbu r9, 2(r5)                   # A+8
        stbu r10, 1(r5)                  # A+9
        stw r11, 3(r5)                   # A+12
        addi r5, r5, 3
        add r18, r18, r8
        add r19, r19, r9
        bdnz paso

        # (e) indexados con actualización: lwzux, stwux, lbzux, stbux, lhzux, sthux
        li r0, 1024
        mtctr r0
        addi r4, r13, 0
        addis r5, r2, 1                 # B + 64 KB
        li r6, 64
        li r7, 1
idx:    lwzux r8, r4, r6
        stwux r8, r5, r6
        lbzux r9, r4, r7
        stbux r9, r5, r7
        lhzux r10, r4, r7
        sthux r10, r5, r7
        add r14, r14, r8
        add r15, r15, r10
        addi r4, r4, -2
        addi r5, r5, -2
        bdnz idx

        addi r23, r23, 1
        cmpw r23, r22
        blt vuelta

        # suma final de A
        lis r0, (TAM/4)@h
        ori r0, r0, (TAM/4)@l
        mtctr r0
        addi r4, r13, -4
        li r20, 0
final:  lwzu r6, 4(r4)
        add r20, r20, r6
        rotlwi r20, r20, 1
        bdnz final

        GUARDA 0, r14, r9
        GUARDA 1, r15, r9
        GUARDA 2, r16, r9
        GUARDA 3, r17, r9
        GUARDA 4, r18, r9
        GUARDA 5, r19, r9
        GUARDA 6, r20, r9
        GUARDA 7, r3, r9
        b terminar
