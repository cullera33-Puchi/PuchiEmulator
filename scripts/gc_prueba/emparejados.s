# Programa 4, paired singles: como un juego en 3D transforma vértices y los ilumina.
# Cada vuelta arma una matriz 3x4 (base + incremento * (vuelta & 255) / 256) y, para 512
# vértices, carga la posición en s16 con escala (psq_l), multiplica por la matriz (ps_mul,
# ps_madd, ps_sum0, ps_sum1, ps_merge), guarda en float y en s16 con escala y saturación
# (psq_st), ilumina con la normal en s8 con escala y el color en u8 (ps_muls0, ps_madds0,
# ps_sel) y guarda el color en u8 con saturación. También ps_div, ps_msub, ps_nmadd, ps_nmsub,
# ps_neg, ps_abs, ps_nabs, ps_cmpu0 y ps_cmpo1, y las formas con actualización e indexadas.
# GQR: 2 = s16 /64 (carga y guardado); 3 = u8; 4 = carga u8 /256; 5 = carga s16 /16, guardado
# s16 *128; 6 = s8 /128 y *128; 7 = carga u16 *16, guardado s8 /64.
# Sumas: 0 a 6, acumuladores r14 a r20; 7, bits de un acumulado en paired single.

        .include "comun.inc"
        INICIO 4, 8

        .set NV, 512

        .data
        .balign 32
matriz_base:
        .float 0.8, -0.6, 0.0, 10.0
        .float 0.6, 0.8, 0.0, -5.0
        .float 0.0, 0.0, 1.0, 2.5
matriz_inc:
        .float 0.01, 0.02, -0.03, 1.0
        .float -0.02, 0.01, 0.04, -1.0
        .float 0.03, -0.01, 0.02, 0.5
luz:    .float 0.5, 0.7         # l0, l1
        .float -0.4, 0.3        # l2, ambiente
pares:  .float 2.0, 4.0
        .float 0.0, 0.0

        .bss
        .balign 32
vertices: .space NV*8           # x, y, z, 0 en s16
normales: .space NV*4           # nx, ny, nz, 0 en s8
colores:  .space NV*4           # r, g, b, a en u8
sal_f:    .space NV*16          # X, Y, Z, - en float
sal_s16:  .space NV*8           # X, Y, Z, - en s16
sal_col:  .space NV*4           # u8
sal_n:    .space NV*2           # s8
temporal: .space 32

        .text
principal:
        # GQR
        LI32 r3, 0x06070607
        mtspr 914, r3
        LI32 r3, 0x00040004
        mtspr 915, r3
        LI32 r3, 0x08040004
        mtspr 916, r3
        LI32 r3, 0x04070707
        mtspr 917, r3
        LI32 r3, 0x07060706
        mtspr 918, r3
        LI32 r3, 0x3C053A06
        mtspr 919, r3
        # datos de entrada con el generador
        LI32 r3, 0x0BADBEEF
        LI32 r21, 0x0019660D
        li r0, NV
        mtctr r0
        LA r4, vertices
        LA r8, normales
        LA r9, colores
gen:    mullw r3, r3, r21
        addis r3, r3, 0x3C6F
        addi r3, r3, -0x0CA1
        srawi r5, r3, 18                # de -8192 a 8191
        sth r5, 0(r4)
        rlwinm r5, r3, 14, 0, 31
        srawi r5, r5, 18
        sth r5, 2(r4)
        rlwinm r5, r3, 28, 0, 31
        srawi r5, r5, 18
        sth r5, 4(r4)
        li r5, 0
        sth r5, 6(r4)
        stw r3, 0(r9)                   # color
        rlwinm r5, r3, 7, 0, 31
        stw r5, 0(r8)                   # normal (el cuarto byte no se usa)
        addi r4, r4, 8
        addi r8, r8, 4
        addi r9, r9, 4
        bdnz gen

        LA r5, temporal
        LA r24, matriz_base
        LA r25, matriz_inc
        LA r26, luz
        psq_l f16, 0(r26), 0, 0         # (l0, l1)
        psq_l f17, 8(r26), 0, 0         # (l2, ambiente)
        ps_merge11 f21, f17, f17        # (ambiente, ambiente)
        psq_l f23, 16(r26), 0, 0        # (2, 4)
        psq_l f29, 24(r26), 0, 0        # (0, 0)
        ps_mr f26, f29
        ps_mr f27, f29
        li r30, 2
        li r31, 4
        li r14, 0
        li r15, 0
        li r16, 0
        li r17, 0
        li r18, 0
        li r19, 0
        li r20, 0
        LI32 r22, VUELTAS
        li r23, 0

vuelta:
        stw r23, 0(r5)
        psq_l f9, 3(r5), 1, 4           # ((vuelta & 255) / 256, 1)
        ps_merge00 f9, f9, f9
        psq_l f30, 0(r24), 0, 0
        psq_l f31, 0(r25), 0, 0
        ps_madd f10, f31, f9, f30
        psq_l f30, 8(r24), 0, 0
        psq_l f31, 8(r25), 0, 0
        ps_madd f11, f31, f9, f30
        psq_l f30, 16(r24), 0, 0
        psq_l f31, 16(r25), 0, 0
        ps_madd f12, f31, f9, f30
        psq_l f30, 24(r24), 0, 0
        psq_l f31, 24(r25), 0, 0
        ps_madd f13, f31, f9, f30
        psq_l f30, 32(r24), 0, 0
        psq_l f31, 32(r25), 0, 0
        ps_madd f14, f31, f9, f30
        psq_l f30, 40(r24), 0, 0
        psq_l f31, 40(r25), 0, 0
        ps_madd f15, f31, f9, f30

        li r0, NV
        mtctr r0
        LA r4, (vertices - 8)
        LA r6, sal_f
        LA r7, sal_s16
        LA r8, (normales - 4)
        LA r9, colores
        LA r10, (sal_col - 4)
        LA r11, sal_n
vertice:
        psq_lu f0, 8(r4), 0, 2          # (x, y)
        psq_l f1, 4(r4), 1, 2           # (z, 1)
        ps_mul f2, f10, f0
        ps_madd f2, f11, f1, f2
        ps_sum0 f2, f2, f2, f2          # X en ps0
        ps_mul f3, f12, f0
        ps_madd f3, f13, f1, f3
        ps_sum1 f3, f3, f3, f3          # Y en ps1
        ps_merge01 f4, f2, f3           # (X, Y)
        ps_mul f5, f14, f0
        ps_madd f5, f15, f1, f5
        ps_sum0 f5, f5, f5, f5          # Z en ps0
        psq_st f4, 0(r6), 0, 0
        psq_st f5, 8(r6), 1, 0
        psq_st f4, 0(r7), 0, 5          # s16 *128 con saturación
        psq_st f5, 4(r7), 1, 5
        # iluminación
        psq_lux f6, r8, r31, 0, 6       # (nx, ny)
        psq_lx f7, r8, r30, 1, 6        # (nz, 1)
        ps_mul f18, f6, f16
        ps_sum0 f19, f18, f18, f18      # nx*l0 + ny*l1
        ps_madds0 f19, f7, f17, f19     # + nz*l2
        ps_sel f19, f19, f19, f29       # max(0, ...)
        ps_merge00 f19, f19, f19
        ps_add f19, f19, f21            # + ambiente
        psq_l f6, 0(r9), 0, 3           # (r, g)
        psq_l f7, 2(r9), 0, 3           # (b, a)
        ps_mul f6, f6, f19
        ps_muls0 f7, f7, f19
        psq_stux f6, r10, r31, 0, 3     # u8 con saturación
        psq_stx f7, r10, r30, 0, 3
        # más operaciones
        ps_div f22, f4, f23
        ps_merge10 f22, f22, f22
        ps_msub f22, f22, f23, f4
        ps_nmadd f24, f22, f23, f4
        ps_nmsub f25, f24, f23, f22
        ps_nabs f28, f25
        ps_abs f20, f24
        ps_sub f25, f28, f20
        ps_neg f25, f25
        ps_muls1 f25, f25, f23
        ps_madds1 f25, f25, f23, f5
        psq_st f25, 0(r11), 0, 7        # s8 /64 con saturación
        ps_cmpu0 cr1, f4, f22
        ps_cmpo1 cr2, f4, f22
        mfcr r0
        add r18, r18, r0
        ps_add f26, f26, f4
        psq_l f28, 0(r7), 0, 7          # s16 guardados, leídos como u16 *16
        ps_add f27, f27, f28
        # sumas enteras de lo guardado
        lwz r12, 0(r7)
        add r14, r14, r12
        lwz r12, 4(r7)
        xor r15, r15, r12
        lwz r12, 0(r10)
        add r16, r16, r12
        lhz r12, 0(r11)
        add r17, r17, r12
        lwz r12, 4(r6)
        add r19, r19, r12
        lwz r12, 8(r6)
        xor r20, r20, r12
        addi r6, r6, 16
        addi r7, r7, 8
        addi r9, r9, 4
        addi r11, r11, 2
        bdnz vertice

        addi r23, r23, 1
        cmpw r23, r22
        blt vuelta

        psq_st f26, 0(r5), 0, 0
        psq_st f27, 8(r5), 0, 0
        lwz r12, 0(r5)
        lwz r13, 4(r5)
        xor r12, r12, r13
        lwz r13, 8(r5)
        add r12, r12, r13
        lwz r13, 12(r5)
        xor r12, r12, r13
        GUARDA 0, r14, r9
        GUARDA 1, r15, r9
        GUARDA 2, r16, r9
        GUARDA 3, r17, r9
        GUARDA 4, r18, r9
        GUARDA 5, r19, r9
        GUARDA 6, r20, r9
        GUARDA 7, r12, r9
        b terminar
