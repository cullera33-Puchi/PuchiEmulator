# Programa 7, mixto: un bucle que se parece a la lógica de un juego. Cada vuelta (un
# fotograma) recorre 128 entidades de 64 bytes: física con paired singles (gravedad, rebote en
# el suelo, paredes, vuelta en z con ps_sel), caja en s16 con psq_st, puntuación con fctiwz,
# máquina de estados con un switch (bctr) y un comportamiento por tipo con un puntero a función
# (bctrl, con marcos de pila, coma flotante simple y paired singles). Después copia las
# entidades a un búfer de pintado con lmw y stmw y lo suma.
# Entidad: 0 px, py; 8 pz, -; 16 vx, vy; 24 vz, - (float); 32 estado; 36 tipo; 40 contador;
# 44 vida; 48 caja (4 x s16); 56 color; 60 marca.
# Sumas: 0 a 5, acumuladores r14 a r19; 6, suma del búfer de pintado del último fotograma;
# 7, estado del generador (r23). r30 apunta a un temporal de 32 bytes.

        .include "comun.inc"
        INICIO 7, 8

        .set NE, 128

        .data
        .balign 32
constantes:
        .float 0.0, -0.05       # 0: gravedad
        .float 0.5, 0.5         # 8: dt
        .float 1.0, -0.8        # 16: rebote
        .float 100.0, 100.0     # 24
        .float 50.0, 50.0       # 32
        .float 0.0, 0.0         # 40
        .float 16.0, 16.0       # 48
        .float 0.001, 0.001     # 56
tabla_estados:
        .long est0, est1, est2, est3
tabla_tipos:
        .long tipo0, tipo1, tipo2, tipo3

        .bss
        .balign 32
entidades: .space NE*64
pintado:   .space NE*64
temporal:  .space 32

        .text
principal:
        LI32 r3, 0x06070607             # GQR2: s16 /64
        mtspr 914, r3
        LI32 r3, 0x06060606             # GQR6: s8 /64
        mtspr 918, r3
        LI32 r23, 0x31415926
        LI32 r21, 0x0019660D
        LA r30, temporal
        LA r4, entidades
        li r0, NE
        mtctr r0
ini:    mullw r23, r23, r21
        addis r23, r23, 0x3C6F
        addi r23, r23, -0x0CA1
        stw r23, 0(r30)
        psq_l f0, 0(r30), 0, 2           # (px, py) de -512 a 512
        ps_abs f0, f0
        psq_st f0, 0(r4), 0, 0
        psq_l f1, 0(r30), 0, 6           # (vx, vy) de -2 a 2
        psq_st f1, 16(r4), 0, 0
        psq_l f2, 2(r30), 0, 6           # (pz, vz)
        psq_st f2, 8(r4), 1, 0
        ps_merge11 f3, f2, f2
        psq_st f3, 24(r4), 1, 0
        rlwinm r6, r23, 0, 30, 31
        stw r6, 32(r4)                  # estado
        rlwinm r6, r23, 30, 30, 31
        stw r6, 36(r4)                  # tipo
        li r6, 0
        stw r6, 40(r4)
        stw r6, 60(r4)
        rlwinm r6, r23, 24, 24, 31
        addi r6, r6, 100
        stw r6, 44(r4)                  # vida
        stw r23, 56(r4)                 # color
        addi r4, r4, 64
        bdnz ini

        LA r6, constantes
        psq_l f20, 0(r6), 0, 0          # gravedad
        psq_l f21, 8(r6), 0, 0          # dt
        psq_l f22, 16(r6), 0, 0         # rebote
        psq_l f23, 24(r6), 0, 0         # 100
        psq_l f24, 32(r6), 0, 0         # 50
        psq_l f25, 40(r6), 0, 0         # 0
        psq_l f26, 48(r6), 0, 0         # 16
        psq_l f27, 56(r6), 0, 0         # 0.001
        LA r24, tabla_estados
        LA r27, tabla_tipos
        LA r28, entidades
        LA r29, pintado
        li r14, 0
        li r15, 0
        li r16, 0
        li r17, 0
        li r18, 0
        li r19, 0
        LI32 r22, VUELTAS

fotograma:
        mr r4, r28
        li r26, NE
entidad:
        psq_l f0, 0(r4), 0, 0           # (px, py)
        psq_l f1, 16(r4), 0, 0          # (vx, vy)
        psq_l f2, 8(r4), 1, 0           # (pz, 1)
        psq_l f3, 24(r4), 1, 0          # (vz, 1)
        ps_add f1, f1, f20              # gravedad
        ps_madd f0, f1, f21, f0         # p += v * dt
        ps_madd f2, f3, f21, f2
        ps_merge10 f4, f0, f0           # py
        fcmpu cr1, f4, f25
        bge cr1, 1f
        ps_neg f5, f0                   # rebote en el suelo
        ps_merge01 f0, f0, f5
        ps_mul f1, f1, f22
        addi r16, r16, 1
1:      fabs f5, f0                     # |px|
        fcmpu cr2, f5, f23
        ble cr2, 2f
        ps_neg f6, f1                   # pared
        ps_merge01 f1, f6, f1
        addi r17, r17, 1
2:      ps_sub f6, f2, f24
        ps_sub f7, f2, f23
        ps_sel f2, f6, f7, f2           # pz > 50 ? pz - 100 : pz
        psq_st f0, 0(r4), 0, 0
        psq_st f1, 16(r4), 0, 0
        psq_st f2, 8(r4), 1, 0
        psq_st f0, 48(r4), 0, 2         # caja en s16 *64
        psq_st f2, 52(r4), 0, 2
        fmuls f8, f2, f26
        fctiwz f8, f8
        stfd f8, 0(r30)
        lwz r9, 4(r30)
        add r14, r14, r9
        # máquina de estados
        lwz r6, 32(r4)
        lwz r7, 40(r4)
        lwz r8, 44(r4)
        slwi r0, r6, 2
        lwzx r0, r24, r0
        mtctr r0
        bctr
est0:   addi r7, r7, 1                  # quieto
        cmpwi r7, 20
        blt fin_est
        li r6, 1
        li r7, 0
        b fin_est
est1:   addi r7, r7, 1                  # anda: pierde vida
        rlwinm r9, r7, 0, 30, 31
        subf r8, r9, r8
        cmpwi r8, 0
        bge fin_est
        li r6, 2
        li r7, 0
        b fin_est
est2:   addi r8, r8, 50                 # golpeado
        mulli r9, r8, 3                 # vida tras el golpe
        add r18, r18, r9
        li r6, 3
        b fin_est
est3:   addi r7, r7, 2                  # vuelve
        cmplwi r7, 40
        ble fin_est
        li r6, 0
        li r7, 0
fin_est:
        stw r6, 32(r4)
        stw r7, 40(r4)
        stw r8, 44(r4)
        # comportamiento por tipo
        lwz r6, 36(r4)
        slwi r0, r6, 2
        lwzx r12, r27, r0
        mtctr r12
        mr r3, r4
        bctrl
        add r15, r15, r3
        addi r4, r4, 64
        addic. r26, r26, -1
        bne entidad

        # copia al búfer de pintado y suma
        li r0, NE*2
        mtctr r0
        mr r6, r28
        mr r7, r29
copia:  lmw r24, 0(r6)
        stmw r24, 0(r7)
        addi r6, r6, 32
        addi r7, r7, 32
        bdnz copia
        LA r24, tabla_estados           # lmw ha pisado r24 a r31
        LA r27, tabla_tipos
        LA r28, entidades
        LA r29, pintado
        LA r30, temporal
        li r0, NE*16
        mtctr r0
        addi r6, r29, -4
        li r20, 0
suma:   lwzu r7, 4(r6)
        add r20, r20, r7
        rotlwi r20, r20, 1
        bdnz suma
        xor r19, r19, r20
        mullw r23, r23, r21
        addis r23, r23, 0x3C6F
        addi r23, r23, -0x0CA1
        addic. r22, r22, -1
        bne fotograma

        GUARDA 0, r14, r9
        GUARDA 1, r15, r9
        GUARDA 2, r16, r9
        GUARDA 3, r17, r9
        GUARDA 4, r18, r9
        GUARDA 5, r19, r9
        GUARDA 6, r20, r9
        GUARDA 7, r23, r9
        b terminar

# --- comportamientos (r3 = entidad; devuelven un valor en r3)
tipo0:  lwz r5, 56(r3)                  # gira el color
        rotlwi r5, r5, 1
        stw r5, 56(r3)
        mr r3, r5
        blr

tipo1:  stwu r1, -32(r1)                # marco, llama a una hoja
        mflr r0
        stw r0, 36(r1)
        stmw r29, 20(r1)
        mr r31, r3
        lwz r3, 44(r31)
        bl mezcla
        stw r3, 60(r31)
        lwz r30, 40(r31)
        add r3, r3, r30
        lmw r29, 20(r1)
        lwz r0, 36(r1)
        mtlr r0
        addi r1, r1, 32
        blr

mezcla: mulli r3, r3, 2654
        xori r3, r3, 0x1F2E
        srawi r0, r3, 5
        add r3, r3, r0
        blr

tipo2:  lfs f9, 0(r3)                   # distancia al origen al cuadrado, en simple
        lfs f10, 4(r3)
        lfs f11, 8(r3)
        fmuls f12, f9, f9
        fmadds f12, f10, f10, f12
        fmadds f12, f11, f11, f12
        fmuls f12, f12, f27             # * 0.001
        fctiwz f12, f12
        stfd f12, 8(r30)
        lwz r3, 12(r30)
        blr

tipo3:  psq_l f9, 16(r3), 0, 0          # velocidad al cuadrado con paired singles
        ps_mul f10, f9, f9
        ps_sum0 f11, f10, f10, f10
        ps_muls0 f11, f11, f26
        psq_st f11, 60(r3), 1, 2        # marca: s16 *64 con saturación
        lha r3, 60(r3)
        blr
