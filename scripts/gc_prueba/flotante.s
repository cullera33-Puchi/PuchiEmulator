# Programa 3, coma flotante: doble y simple precisión (fadd, fsub, fmul, fdiv, fmadd, fmsub,
# fnmadd, fnmsub, fsel, fabs, fneg, fnabs, fmr, frsp y sus formas simples), conversión de
# entero a doble con el número mágico 2^52 + 2^31 (como hacen los compiladores), fctiwz y fctiw
# (con saturación), fcmpu y fcmpo con saltos, lfd, lfs, stfd y stfs (que trunca un doble).
# Los valores quedan acotados (contracciones), sin NaN, infinitos ni subnormales.
# Sumas: 0 a 6, acumuladores r14 a r20; 7, número de vueltas hechas (r6).

        .include "comun.inc"
        INICIO 3, 8

        .data
        .balign 8
constantes:
        .long 0x43300000, 0x80000000    # 0: 2^52 + 2^31
        .double 0.0009765625            # 8: 1/1024
        .double 0.999                   # 16
        .double 0.3333333333333333      # 24
        .double 1.5                     # 32
        .double 3.0e9                   # 40
        .double 0.5                     # 48
        .double 0.25                    # 56
        .double 1.0                     # 64: x inicial
        .double 0.5                     # 72: y inicial
        .double -2.0                    # 80: z inicial
        .float 0.75                     # 88
        .float 1.25                     # 92
        .float 0.5                      # 96: s inicial
        .float 0.0                      # 100

        .bss
        .balign 32
temporal: .space 64

        .text
principal:
        LA r4, constantes
        LA r5, temporal
        lfd f30, 0(r4)
        lfd f29, 8(r4)
        lfd f28, 16(r4)
        lfd f27, 24(r4)
        lfd f26, 32(r4)
        lfd f25, 40(r4)
        lfd f24, 48(r4)
        lfd f23, 56(r4)
        lfd f1, 64(r4)
        lfd f2, 72(r4)
        lfd f3, 80(r4)
        lfs f22, 88(r4)
        lfs f21, 92(r4)
        lfsu f16, 96(r4)        # r4 = constantes + 96
        li r11, 4
        lfsx f4, r4, r11        # 0.0
        fmr f15, f4
        LI32 r21, 0x9E3779B1
        lis r24, 0x4330
        li r6, 0
        li r14, 0
        li r15, 0
        li r16, 0
        li r17, 0
        li r18, 0
        li r19, 0
        li r20, 0
        LI32 r22, VUELTAS
        mtctr r22
bucle:
        # entero a doble: (double) r7, r7 = (i * 0x9E3779B1) >> 12
        mullw r7, r6, r21
        srawi r7, r7, 12
        xoris r8, r7, 0x8000
        stw r24, 0(r5)
        stw r8, 4(r5)
        lfd f5, 0(r5)
        fsub f5, f5, f30
        fmul f6, f5, f29        # t = r7 / 1024
        # doble precisión
        fmadd f1, f1, f28, f6   # x = x*0.999 + t
        fmsub f7, f6, f27, f2   # u = t/3 - y
        fnmadd f8, f7, f28, f1  # v = -(u*0.999 + x)
        fnmsub f9, f8, f27, f6  # w = -(v/3 - t)
        fabs f10, f9
        fadd f10, f10, f26      # |w| + 1.5
        fdiv f11, f1, f10       # q = x / (|w| + 1.5)
        fmul f12, f7, f23
        fmsub f2, f11, f24, f12 # y = q/2 - u/4
        fneg f12, f2
        fsel f13, f12, f1, f9   # -y >= 0 ? x : w
        fmr f14, f13
        fmadd f3, f3, f28, f14  # z = z*0.999 + f14
        fnabs f15, f14
        fadd f15, f15, f1
        # simple precisión (con entradas simples)
        frsp f17, f6
        fmadds f16, f16, f22, f17   # s = s*0.75 + t
        fmuls f18, f16, f21
        fadds f19, f18, f17
        fsubs f20, f19, f16
        fabs f31, f16
        fadds f31, f31, f26
        fdivs f0, f20, f31
        fmsubs f4, f0, f21, f17
        fnmadds f4, f4, f22, f0
        fnmsubs f4, f4, f21, f16
        # conversión a entero
        fctiwz f5, f1
        stfd f5, 8(r5)
        lwz r9, 12(r5)
        lwz r10, 8(r5)
        add r14, r14, r9
        xor r15, r15, r10
        fmul f5, f1, f25        # x * 3e9: casi siempre se satura
        fctiwz f5, f5
        stfd f5, 16(r5)
        lwz r9, 20(r5)
        add r15, r15, r9
        fctiw f5, f11           # al más cercano (FPSCR[RN] = 0)
        stfd f5, 24(r5)
        lwz r9, 28(r5)
        add r16, r16, r9
        # comparaciones y saltos
        fcmpu cr1, f1, f2
        fcmpo cr2, f16, f18
        fcmpu cr3, f4, f15
        mfcr r0
        add r17, r17, r0
        bge cr1, 1f
        fadd f1, f1, f27
1:      ble cr2, 2f
        fsubs f16, f16, f22
2:      bng cr3, 3f
        fadd f3, f3, f24
3:
        # sumas de comprobación de los valores
        stfd f1, 32(r5)
        lwz r9, 32(r5)
        lwz r10, 36(r5)
        add r18, r18, r9
        xor r18, r18, r10
        li r11, 40
        stfdx f3, r5, r11
        lwz r9, 44(r5)
        add r19, r19, r9
        stfs f4, 48(r5)
        lwz r9, 48(r5)
        add r20, r20, r9
        stfs f2, 52(r5)         # doble sin redondear: stfs trunca
        lwz r9, 52(r5)
        xor r20, r20, r9
        lfd f5, 32(r5)
        fadd f5, f5, f16
        stfdu f5, 56(r5)        # r5 += 56
        lwz r9, 4(r5)
        add r19, r19, r9
        addi r5, r5, -56
        addi r6, r6, 1
        bdnz bucle

        GUARDA 0, r14, r9
        GUARDA 1, r15, r9
        GUARDA 2, r16, r9
        GUARDA 3, r17, r9
        GUARDA 4, r18, r9
        GUARDA 5, r19, r9
        GUARDA 6, r20, r9
        GUARDA 7, r6, r9
        b terminar
