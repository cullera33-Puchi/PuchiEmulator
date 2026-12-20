# Programa 9, redondeo: fctiw con los cuatro modos de FPSCR[RN] (al más cercano, hacia cero,
# hacia +inf y hacia -inf), puestos con mtfsfi, con mtfsb1 y con mtfsf, y la función floor de
# F-Zero GX (mffs para guardar el FPSCR, mtfsb1 30 y 31, fctiw y mtfsf 255 para devolverlo).
# Valores con mitades exactas, negativos, -0, NaN y fuera del rango de 32 bits.
# No se leen FX, XX, FI, FR ni VXCVI: Dolphin los pone en fctiw y el código traducido no.
# Sumas: 0, fctiw con RN de 0 a 3 (palabras alta y baja); 1, floor en una función; 2, mtfsf con
# máscaras parciales leído con mcrfs y fctiw; 3, mffs sin los bits de excepción ni FPRF; 4, vueltas.

        .include "comun.inc"
        INICIO 9, 5

        .data
        .balign 8
valores:
        .double 2.5
        .double 3.5
        .double -2.5
        .double -3.5
        .double 2.7
        .double -2.7
        .double 0.3
        .double -0.3
        .double -0.0
        .double 1.0e10
        .double -1.0e10
        .long 0x7FF80000, 0             # NaN
        .double 2147483647.5
        .double -2147483648.5
        .double 1.0
        .double -1.0
        .set NVALORES, 16
modos:
        .long 0xFFF80000, 0x00000002    # RN = 2 (para mtfsf 0x01)
        .long 0xFFF80000, 0x90000000    # FX y OX (para mtfsf 0x80)
        .long 0xFFF80000, 0x00000000

        .bss
        .balign 32
temporal: .space 64

        # suma = suma * 31 + palabra alta y baja de f10 (fctiw)
        .macro SUMA reg
        stfd f10, 0(r5)
        lwz r3, 0(r5)
        lwz r7, 4(r5)
        mulli \reg, \reg, 31
        add \reg, \reg, r3
        rotlwi \reg, \reg, 5
        xor \reg, \reg, r7
        .endm

        .text
principal:
        LA r4, valores
        LA r5, temporal
        LA r8, modos
        li r14, 0
        li r15, 0
        li r16, 0
        li r17, 0
        li r6, 0
        LI32 r22, VUELTAS
        mtctr r22
bucle:
        # 0: fctiw con cada modo (mtfsfi 7, n)
        li r9, 0
1:      slwi r10, r9, 3
        lfdx f1, r4, r10
        mtfsfi 7, 0
        fctiw f10, f1
        SUMA r14
        mtfsfi 7, 1
        fctiw f10, f1
        SUMA r14
        mtfsfi 7, 2
        fctiw f10, f1
        SUMA r14
        mtfsfi 7, 3
        fctiw f10, f1
        SUMA r14
        mtfsfi 7, 0
        fctiwz f10, f1
        SUMA r14
        addi r9, r9, 1
        cmpwi r9, NVALORES
        blt 1b

        # 1: floor en una función (como la de F-Zero GX), con RN a 0 al volver
        li r9, 0
2:      slwi r10, r9, 3
        lfdx f1, r4, r10
        bl piso
        mulli r15, r15, 31
        add r15, r15, r3
        mcrfs 7, 7
        mfcr r3
        rlwinm r3, r3, 0, 28, 31
        rotlwi r15, r15, 3
        xor r15, r15, r3
        addi r9, r9, 1
        cmpwi r9, NVALORES
        blt 2b

        # 2: mtfsf con máscaras parciales
        mtfsfi 0, 0                     # sin las excepciones que Dolphin pone en fctiw (VXCVI, XX)
        mtfsfi 1, 0
        mtfsfi 3, 0
        mtfsfi 5, 0
        lfd f2, 0(r8)                   # RN = 2
        mtfsf 0x01, f2
        lfd f1, 0(r4)                   # 2.5 hacia +inf: 3
        fctiw f10, f1
        SUMA r16
        lfd f1, 16(r4)                  # -2.5 hacia +inf: -2
        fctiw f10, f1
        SUMA r16
        mcrfs 2, 7
        lfd f2, 8(r8)                   # FX y OX en el campo 0
        mtfsf 0x80, f2
        mcrfs 3, 0                      # FX, FEX, VX y OX (y borra FX y OX)
        mcrfs 4, 0
        lfd f2, 16(r8)                  # todo a 0 en el campo 7
        mtfsf 0x01, f2
        mcrfs 5, 7
        mfcr r3
        rlwinm r3, r3, 0, 8, 23
        rotlwi r16, r16, 7
        xor r16, r16, r3
        lfd f1, 0(r4)                   # 2.5 al más cercano: 2
        fctiw f10, f1
        SUMA r16

        # 3: mffs sin FX, XX, FI, FR, VXCVI ni FPRF (solo los permisos, NI y RN)
        mtfsfi 7, 3
        mffs f12
        stfd f12, 0(r5)
        lwz r3, 4(r5)
        lwz r7, 0(r5)
        rlwinm r3, r3, 0, 24, 31
        mulli r17, r17, 31
        add r17, r17, r3
        xor r17, r17, r7
        mtfsb1 24                       # VE
        mffs f12
        stfd f12, 0(r5)
        lwz r3, 4(r5)
        rlwinm r3, r3, 0, 24, 31
        mulli r17, r17, 31
        add r17, r17, r3
        mtfsb0 24
        mtfsfi 7, 0

        mtfsfi 0, 0
        mtfsfi 1, 0
        mtfsfi 2, 0
        mtfsfi 3, 0
        mtfsfi 4, 0
        mtfsfi 5, 0
        mtfsfi 6, 0
        addi r6, r6, 1
        bdnz bucle

        GUARDA 0, r14, r9
        GUARDA 1, r15, r9
        GUARDA 2, r16, r9
        GUARDA 3, r17, r9
        GUARDA 4, r6, r9
        b terminar

        # r3 = floor(f1), con el FPSCR guardado y devuelto
piso:
        mffs f0
        mtfsb1 30
        mtfsb1 31
        fctiw f2, f1
        stfd f2, 8(r5)
        mtfsf 255, f0
        lwz r3, 12(r5)
        blr
