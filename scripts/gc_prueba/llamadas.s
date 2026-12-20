# Programa 5, llamadas: funciones pequeñas con bl y blr, marcos de pila con stwu, mflr, mtlr,
# stmw y lmw, recursión (Fibonacci), llamadas indirectas por una tabla con mtctr y bctrl,
# un intérprete de código de bytes con un switch por tabla de saltos (bctr), blrl y retornos
# condicionales (beqlr, bltlr, bgtlr).
# Sumas: 0 a 4, acumuladores r14 a r18; 5, estado del generador (r25); 6, puntero de pila al
# final (r1, debe volver a su sitio); 7, suma del código de bytes al final.

        .include "comun.inc"
        INICIO 5, 8

        .data
        .balign 4
tabla_fun:
        .long hoja_a, hoja_b, hoja_c, hoja_d, marco_a, marco_b, hoja_e, marco_c
tabla_sw:
        .long op0, op1, op2, op3, op4, op5, op6, op7

        .bss
        .balign 32
codigo: .space 64

        .text
principal:
        LI32 r25, 0x13579BDF
        LI32 r21, 0x0019660D
        LA r27, tabla_fun
        LA r24, tabla_sw
        LA r28, codigo
        LA r29, hoja_cond
        # código de bytes: 63 operaciones de 0 a 7 y un 8 al final
        li r0, 63
        mtctr r0
        addi r4, r28, -1
        mr r3, r25
ini:    mullw r3, r3, r21
        addis r3, r3, 0x3C6F
        addi r3, r3, -0x0CA1
        rlwinm r5, r3, 3, 29, 31
        stbu r5, 1(r4)
        bdnz ini
        li r5, 8
        stb r5, 1(r4)
        li r14, 0
        li r15, 0
        li r16, 0
        li r17, 0
        li r18, 0
        LI32 r22, VUELTAS

vuelta:
        # llamadas directas
        mr r3, r25
        bl hoja_a
        bl marco_a
        bl marco_c
        add r14, r14, r3
        # recursión: fib(6) a fib(9)
        clrlwi r3, r25, 30
        addi r3, r3, 6
        bl fib
        add r15, r15, r3
        # 16 llamadas indirectas por la tabla
        li r26, 16
        mr r23, r25
ind:    rotlwi r23, r23, 3
        rlwinm r0, r23, 2, 27, 29
        lwzx r12, r27, r0
        mtctr r12
        mr r3, r23
        bctrl
        add r16, r16, r3
        addic. r26, r26, -1
        bne ind
        # switch con tabla de saltos
        rlwinm r5, r25, 24, 27, 31      # posición de 0 a 31
        rlwinm r6, r25, 0, 29, 31       # operación de 0 a 7
        stbx r6, r28, r5
        mr r3, r25
        bl interpretar
        add r17, r17, r3
        # blrl y retornos condicionales
        mtlr r29
        mr r3, r25
        blrl
        add r18, r18, r3
        # siguiente estado
        mullw r25, r25, r21
        addis r25, r25, 0x3C6F
        addi r25, r25, -0x0CA1
        addic. r22, r22, -1
        bne vuelta

        li r0, 64
        mtctr r0
        addi r4, r28, -1
        li r19, 0
suma_cod:
        lbzu r5, 1(r4)
        add r19, r19, r5
        rotlwi r19, r19, 3
        bdnz suma_cod
        GUARDA 0, r14, r9
        GUARDA 1, r15, r9
        GUARDA 2, r16, r9
        GUARDA 3, r17, r9
        GUARDA 4, r18, r9
        GUARDA 5, r25, r9
        GUARDA 6, r1, r9
        GUARDA 7, r19, r9
        b terminar

# --- funciones hoja (r3 entra y sale; r4 y r0 de temporales)
hoja_a: rotlwi r3, r3, 5
        addi r3, r3, 77
        blr
hoja_b: mulli r3, r3, 13
        xori r3, r3, 0x3C
        blr
hoja_c: srawi r4, r3, 3
        add r3, r3, r4
        blr
hoja_d: neg r3, r3
        addi r3, r3, -9
        blr
hoja_e: cntlzw r4, r3
        slw r0, r3, r4
        add r3, r0, r4
        blr

# --- funciones con marco de pila
marco_a:
        stwu r1, -32(r1)
        mflr r0
        stw r0, 36(r1)
        stmw r29, 20(r1)
        mr r31, r3
        bl hoja_b
        mr r30, r3
        mr r3, r31
        bl hoja_c
        add r3, r3, r30
        lmw r29, 20(r1)
        lwz r0, 36(r1)
        mtlr r0
        addi r1, r1, 32
        blr

marco_b:
        stwu r1, -48(r1)
        mflr r0
        stw r0, 52(r1)
        stw r31, 44(r1)
        stw r30, 40(r1)
        mr r31, r3
        rlwinm r0, r3, 2, 28, 29        # una de las cuatro primeras (hojas)
        lwzx r12, r27, r0
        mtctr r12
        bctrl
        mr r30, r3
        mr r3, r31
        bl hoja_a
        xor r3, r3, r30
        lwz r30, 40(r1)
        lwz r31, 44(r1)
        lwz r0, 52(r1)
        mtlr r0
        addi r1, r1, 48
        blr

marco_c:
        stwu r1, -24(r1)
        mflr r0
        stw r0, 28(r1)
        stw r31, 20(r1)
        bl marco_a
        mr r31, r3
        bl hoja_d
        subf r3, r31, r3
        lwz r31, 20(r1)
        lwz r0, 28(r1)
        mtlr r0
        addi r1, r1, 24
        blr

# --- recursión
fib:    cmpwi r3, 2
        bltlr
        stwu r1, -32(r1)
        mflr r0
        stw r0, 36(r1)
        stmw r30, 24(r1)
        mr r31, r3
        addi r3, r3, -1
        bl fib
        mr r30, r3
        addi r3, r31, -2
        bl fib
        add r3, r3, r30
        lmw r30, 24(r1)
        lwz r0, 36(r1)
        mtlr r0
        addi r1, r1, 32
        blr

# --- retornos condicionales
hoja_cond:
        andi. r0, r3, 3
        beqlr
        cmpwi cr1, r3, 0
        addi r3, r3, 5
        bltlr cr1
        xori r3, r3, 0xFF
        cmplwi cr7, r0, 2
        bgtlr cr7
        li r0, 3
        mtctr r0
1:      rotlwi r3, r3, 1
        bdnz 1b
        blr

# --- intérprete de código de bytes (switch con bctr); r3 acumulador
interpretar:
        addi r6, r28, -1
bucle_i:
        lbzu r5, 1(r6)
        cmplwi r5, 7
        bgtlr
        slwi r0, r5, 2
        lwzx r0, r24, r0
        mtctr r0
        bctr
op0:    addi r3, r3, 1
        b bucle_i
op1:    rotlwi r3, r3, 7
        b bucle_i
op2:    xori r3, r3, 0x5A5A
        b bucle_i
op3:    mulli r3, r3, 3
        b bucle_i
op4:    srawi r0, r3, 2
        add r3, r3, r0
        b bucle_i
op5:    lbz r0, 1(r6)
        add r3, r3, r0
        b bucle_i
op6:    neg r3, r3
        b bucle_i
op7:    andi. r0, r3, 1
        beq bucle_i
        addi r3, r3, 3
        b bucle_i
