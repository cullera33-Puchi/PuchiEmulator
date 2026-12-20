# Arranque del programa del disco de prueba de GameCube.
# Código propio, escrito desde cero; sin código ni datos de Nintendo.
#
# El cargador del disco (cargador.c) salta aquí al acabar. Se deja la máquina como la deja
# el IPL: BAT 0 de instrucciones y datos para 0x80000000 (256 MB, física 0, con caché), BAT 1
# de datos para 0xC0000000 (sin caché, guardado: registros del hardware en 0xCC000000);
# MSR con FP, IR y DR y sin EE (sin interrupciones: el programa espera mirando registros);
# HID2 con LSQE, WPE y PSE (cuantización, tubería de escritura agrupada y paired singles);
# WPAR apuntando a la tubería de escritura agrupada (0x0C008000); GQR a 0; pila en
# 0x80F00000 hacia abajo; .bss a cero. Después llama a principal(), que no vuelve.

        .set PILA, 0x80F00000

        .section .text.arranque, "ax"
        .globl _inicio
_inicio:
        lis r3, 0x8000
        ori r3, r3, 0x1FFF
        mtspr 528, r3           # IBAT0U
        mtspr 536, r3           # DBAT0U
        li r3, 0x0002
        mtspr 529, r3           # IBAT0L
        mtspr 537, r3           # DBAT0L
        lis r3, 0xC000
        ori r3, r3, 0x1FFF
        mtspr 538, r3           # DBAT1U
        li r3, 0x002A
        mtspr 539, r3           # DBAT1L (sin caché, guardado)
        isync
        mfmsr r3
        ori r3, r3, 0x2030      # FP, IR, DR
        rlwinm r3, r3, 0, 17, 15 # sin EE
        mtmsr r3
        isync
        mfspr r3, 920           # HID2
        oris r3, r3, 0xE000     # LSQE, WPE y PSE
        mtspr 920, r3
        lis r3, 0x0C00
        ori r3, r3, 0x8000
        mtspr 921, r3           # WPAR: tubería de escritura agrupada
        isync
        li r3, 0
        mtspr 912, r3           # GQR0 a GQR7
        mtspr 913, r3
        mtspr 914, r3
        mtspr 915, r3
        mtspr 916, r3
        mtspr 917, r3
        mtspr 918, r3
        mtspr 919, r3
        mtxer r3
        mtcrf 0xFF, r3
        # FPSCR a cero (redondeo al más cercano, sin excepciones)
        lis r3, PILA@h
        li r4, 0
        stw r4, -4(r3)
        stw r4, -8(r3)
        lfd f0, -8(r3)
        mtfsf 0xFF, f0
        # Pila
        lis r1, PILA@h
        addi r1, r1, -64
        li r0, 0
        stw r0, 0(r1)
        # .bss a cero
        lis r3, __bss_inicio@ha
        addi r3, r3, __bss_inicio@l
        lis r4, __bss_fin@ha
        addi r4, r4, __bss_fin@l
1:      cmplw r3, r4
        bge 2f
        stw r0, 0(r3)
        addi r3, r3, 4
        b 1b
2:      bl principal
3:      b 3b

        .section .note.GNU-stack,"",@progbits
