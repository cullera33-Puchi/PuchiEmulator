# Programa 1, enteros: aritmética, rotaciones con máscara, comparaciones y CR, carry de XER,
# multiplicación y división, formas con registro (punto) y desbordamiento (o), bucle con bdnz.
# Sumas: 0 a 6, acumuladores r14 a r20; 7, estado final del generador (r3).

        .include "comun.inc"
        INICIO 1, 8

principal:
        LI32 r3, 0x12345678     # estado del generador lineal congruencial
        LI32 r21, 0x0019660D    # multiplicador 1664525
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
        mullw r3, r3, r21       # x = x * 1664525 + 1013904223
        addis r3, r3, 0x3C6F
        addi r3, r3, -0x0CA1
        rotlwi r4, r3, 13
        xor r5, r3, r4
        rlwinm r6, r5, 5, 19, 26
        rlwimi r6, r3, 24, 0, 7
        rlwnm r7, r3, r5, 4, 27
        srawi r8, r3, 7         # CA si negativo y se pierden unos
        addze r14, r14
        addc r9, r3, r5
        adde r15, r15, r6
        subfc r10, r4, r3
        subfe r16, r7, r16
        mullw r11, r5, r6
        mulhw r12, r3, r4
        mulhwu r0, r3, r4
        add r17, r17, r11
        xor r17, r17, r12
        add r17, r17, r0
        add r17, r17, r9
        add r17, r17, r10
        # división: divisor de -3 a 252 (cero una vez de cada 256)
        clrlwi r9, r3, 24
        addi r9, r9, -3
        divw r10, r5, r9
        divwu r11, r5, r9
        add r18, r18, r10
        subf r18, r11, r18
        # división con desbordamiento: 0x80000000 / -1
        lis r12, 0x8000
        li r11, -1
        divwo. r12, r12, r11
        mfxer r0
        add r18, r18, r12
        xor r18, r18, r0
        li r0, 0
        mtxer r0
        # comparaciones y lógica de CR
        cmpw cr1, r3, r5
        cmplw cr2, r4, r6
        cmpwi cr3, r7, 0
        cmplwi cr4, r8, 1000
        crxor 4*cr5+eq, 4*cr1+lt, 4*cr2+gt
        cror 4*cr5+lt, 4*cr3+eq, 4*cr4+lt
        crand 4*cr5+gt, 4*cr1+gt, 4*cr3+lt
        crnand 4*cr6+lt, 4*cr2+lt, 4*cr4+gt
        crnor 4*cr6+gt, 4*cr1+eq, 4*cr3+gt
        creqv 4*cr6+eq, 4*cr2+eq, 4*cr5+lt
        crandc 4*cr7+lt, 4*cr1+lt, 4*cr4+eq
        crorc 4*cr7+gt, 4*cr3+lt, 4*cr2+lt
        mcrf cr0, cr6
        mfcr r0
        add r19, r19, r0
        bgt cr1, 1f
        addi r19, r19, 7
1:      blt cr2, 2f
        xori r19, r19, 0x55
2:      bng cr5, 3f
        rotlwi r19, r19, 1
3:      bns cr6, 4f
        addi r19, r19, 11
4:
        # formas con punto, desbordamiento y SO
        add. r10, r3, r4
        bge 5f
        addi r20, r20, 1
5:      and. r10, r5, r6
        beq 6f
        addi r20, r20, 3
6:      rlwinm. r10, r3, 0, 0, 3
        bne 7f
        addi r20, r20, -5
7:      addo. r10, r3, r5
        mfcr r0
        add r20, r20, r0
        mfxer r11
        add r20, r20, r11
        subfo r10, r4, r3
        nego r11, r10
        mfxer r0
        xor r20, r20, r0
        or. r10, r10, r11
        mfcr r0
        add r20, r20, r0
        mullwo r12, r3, r5
        mfxer r0
        add r20, r20, r0
        li r0, 0
        mtxer r0
        # recuentos, extensiones y desplazamientos
        cntlzw r9, r3
        add r20, r20, r9
        extsb r9, r3
        extsh r10, r4
        add r14, r14, r9
        add r15, r15, r10
        slw r9, r5, r6          # r6 & 63: de 32 a 63 da 0
        srw r10, r5, r7
        sraw r11, r3, r4        # CA
        addze r16, r16
        add r17, r17, r9
        xor r18, r18, r10
        add r19, r19, r11
        nand r9, r3, r4
        nor r10, r5, r6
        andc r11, r7, r8
        orc r12, r3, r6
        eqv r0, r4, r7
        xor r9, r9, r10
        xor r11, r11, r12
        add r9, r9, r11
        add r9, r9, r0
        add r14, r14, r9
        neg r9, r3
        subfic r10, r9, 1000    # CA
        addme r15, r15          # r15 + CA - 1
        addic. r11, r10, -1
        subfze r16, r16
        subfme r12, r11
        add r17, r17, r12
        mulli r12, r3, -77
        add r17, r17, r12
        andi. r0, r3, 0x0F0F
        andis. r9, r3, 0xF0F0
        add r18, r18, r0
        add r18, r18, r9
        ori r9, r4, 0x1234
        oris r10, r5, 0x8001
        xoris r11, r6, 0x5A5A
        add r9, r9, r10
        add r19, r19, r9
        add r19, r19, r11
        mtcrf 0x81, r3
        mfcr r0
        add r20, r20, r0
        addic r9, r3, 0x7000    # CA
        addze r14, r14
        bdnz bucle

        GUARDA 0, r14, r9
        GUARDA 1, r15, r9
        GUARDA 2, r16, r9
        GUARDA 3, r17, r9
        GUARDA 4, r18, r9
        GUARDA 5, r19, r9
        GUARDA 6, r20, r9
        GUARDA 7, r3, r9
        b terminar
