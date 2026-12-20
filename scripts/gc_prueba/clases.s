# Programa 8, clases de coma flotante: FPRF y FPCC del FPSCR leídos con mcrfs y mffs después de
# operaciones que dan resultados normales, ceros, subnormales, infinitos y NaN, en doble, en
# simple y en paired singles, y comparaciones (como las funciones de matemáticas de F-Zero GX, que
# clasifican el resultado de frsp, fmuls o fmadds con mcrfs). También mcrfs, mtfsb0, mtfsb1 y
# mtfsfi con los bits de excepción (FX, VX y FEX recalculados). No se leen los bits de excepción
# que ponen las operaciones (ni FI ni FR): ni el código traducido ni este programa los usan.
# Sumas: 0 y 1, clases leídas con mcrfs (bits de C y FPCC); 2, FPRF leído con mffs; 3, mcrfs en
# una función hoja; 4, campos 0 y 3 tras poner y borrar excepciones a mano; 5, vueltas hechas.

        .include "comun.inc"
        INICIO 8, 6

        .data
        .balign 8
valores:
        .double 1.5                     # 0: f1
        .double -2.25                   # 8: f2
        .double 0.0                     # 16: f3
        .double 1.0e-20                 # 24: f4
        .double 1.0e300                 # 32: f5
        .long 0x7FF80000, 0             # 40: f6, NaN silencioso
        .double -0.0                    # 48: f7
        .double 3.0                     # 56: f8
        .long 0, 1                      # 64: f9, subnormal en doble
        .double 1.0e-40                 # 72: f13, subnormal en simple

        .bss
        .balign 32
temporal: .space 64

        # C (bit 3 de CR0) y FPCC (CR1) tras mcrfs, a las sumas 0 y 1
        .macro LEE
        mcrfs 1, 4
        mcrfs 0, 3
        mfcr r3
        rlwinm r3, r3, 0, 3, 7
        mulli r14, r14, 31
        add r14, r14, r3
        rotlwi r15, r15, 3
        add r15, r15, r3
        .endm

        # FPRF leído con mffs, a la suma 2
        .macro LEEFFS
        mffs f12
        stfd f12, 0(r5)
        lwz r3, 4(r5)
        rlwinm r3, r3, 0, 15, 19
        rotlwi r16, r16, 3
        xor r16, r16, r3
        .endm

        .text
principal:
        LA r4, valores
        LA r5, temporal
        li r14, 0
        li r15, 0
        li r16, 0
        li r17, 0
        li r18, 0
        li r6, 0
        LI32 r22, VUELTAS
        mtctr r22
bucle:
        lfd f1, 0(r4)
        lfd f2, 8(r4)
        lfd f3, 16(r4)
        lfd f4, 24(r4)
        lfd f5, 32(r4)
        lfd f6, 40(r4)
        lfd f7, 48(r4)
        lfd f8, 56(r4)
        lfd f9, 64(r4)
        lfd f13, 72(r4)
        # doble
        fadd f10, f1, f2                # normal negativo
        LEE
        fsub f10, f1, f1                # +0
        LEE
        fmul f10, f5, f5                # +infinito
        LEE
        fdiv f10, f3, f3                # NaN
        LEE
        fmul f10, f7, f1                # -0
        LEE
        fmadd f10, f1, f8, f2           # normal positivo
        LEE
        fnmsub f10, f1, f8, f2
        LEE
        frsqrte f10, f8
        LEE
        # simple
        fmuls f10, f4, f4               # subnormal en simple
        LEE
        fadds f10, f5, f5               # +infinito en simple
        LEE
        frsp f10, f9                    # subnormal en doble: +0 en simple
        LEE
        frsp f10, f13                   # subnormal en simple
        LEE
        frsp f10, f2
        LEE
        fmadds f10, f1, f8, f2
        LEE
        fnmsubs f10, f1, f8, f2
        LEE
        fres f10, f8
        LEE
        fsubs f10, f2, f1
        LEE
        fdivs f10, f1, f3               # +infinito
        LEE
        # comparaciones (FPCC)
        fcmpu cr2, f1, f2
        LEE
        fcmpu cr2, f6, f1               # sin orden
        LEE
        fcmpu cr2, f3, f7               # +0 y -0: iguales
        LEE
        # paired singles
        ps_merge00 f11, f1, f2
        ps_merge00 f14, f8, f4
        ps_add f10, f11, f14
        LEE
        ps_sum1 f10, f11, f11, f11      # la clase de ps1
        LEE
        ps_sum0 f10, f14, f11, f11
        LEE
        ps_muls1 f10, f11, f14
        LEE
        ps_madds0 f10, f11, f14, f11
        LEE
        ps_div f10, f11, f14
        LEE
        ps_res f10, f14
        LEE
        ps_rsqrte f10, f14
        LEE
        ps_nmadd f10, f11, f14, f11
        LEE
        ps_sub f10, f2, f2
        LEE
        ps_cmpo0 cr3, f11, f14
        LEE
        # mffs
        fadd f10, f1, f8
        LEEFFS
        fdiv f10, f3, f3
        LEEFFS
        fmuls f10, f4, f4
        LEEFFS
        # una función hoja que clasifica con mcrfs
        bl hoja
        rotlwi r17, r17, 7
        xor r17, r17, r3
        # excepciones a mano: todo a 0; VXVC (bit 12: FX y VX), OE (bit 25, un permiso: no es de las X)
        # y OX (bit 3: con OE, FEX). El MSR no deja que salte la excepción (FE0 y FE1 a 0)
        mtfsfi 0, 0
        mtfsfi 1, 0
        mtfsfi 2, 0
        mtfsfi 3, 0
        mtfsfi 4, 0
        mtfsfi 5, 0
        mtfsfi 6, 0
        mtfsfi 7, 0
        mtfsb1 12
        mtfsb1 25
        mtfsb1 3
        mcrfs 6, 0                      # FX, FEX, VX y OX (y los borra: FX y OX)
        mcrfs 7, 3                      # VXVC, FR, FI y C (borra VXVC: VX a 0)
        mcrfs 5, 0                      # de nuevo, ya sin FX ni VX
        mtfsb0 25
        mtfsb1 23                       # VXCVI: VX y FX otra vez
        mcrfs 4, 0
        mfcr r3
        rlwinm r3, r3, 0, 16, 31
        rotlwi r18, r18, 9
        xor r18, r18, r3
        mtfsfi 0, 0
        mtfsfi 5, 0
        addi r6, r6, 1
        bdnz bucle

        GUARDA 0, r14, r9
        GUARDA 1, r15, r9
        GUARDA 2, r16, r9
        GUARDA 3, r17, r9
        GUARDA 4, r18, r9
        GUARDA 5, r6, r9
        b terminar

hoja:
        frsp f10, f4
        mcrfs 1, 4
        mcrfs 0, 3
        mfcr r3
        rlwinm r3, r3, 0, 3, 7
        blr
