# Arranque y final comunes de los programas de prueba de GameCube.
# Programas propios, escritos desde cero; sin código ni datos de Nintendo.
#
# Convenio de resultados (RAM, direcciones virtuales con la BAT estándar):
#   0x80002000  firma 'GCPR' (0x47435052), escrita al empezar
#   0x80002004  número del programa (1 a 7)
#   0x80002008  número de vueltas (VUELTAS)
#   0x8000200C  cuántas sumas de comprobación escribe (hasta 8)
#   0x80002010  sumas de comprobación de 32 bits, 0 a 7 (0x80002010 + 4*i)
#   0x80002040  marca de fin 'FIN!' (0x46494E21): 0 al empezar, se escribe la última
# Después de la marca, un bucle infinito (b .) en la etiqueta fin_bucle.
#
# Arranque: BAT 0 de instrucciones y datos para 0x80000000 (256 MB, a la física 0) y BAT 1
# de datos para 0xC0000000 (sin caché), como deja el IPL; MSR con FP, IR y DR y sin EE (sin
# interrupciones); HID2 con LSQE y PSE (cuantización y paired singles); GQR0 a GQR7 a 0;
# FPSCR, XER y CR a 0; pila en 0x80E00000 hacia abajo. VUELTAS lo define el generador
# (--defsym VUELTAS=n).

        .set RES_BASE,    0x80002000
        .set RES_FIRMA,   0x00
        .set RES_ID,      0x04
        .set RES_VUELTAS, 0x08
        .set RES_NSUMAS,  0x0C
        .set RES_SUMAS,   0x10
        .set RES_FIN,     0x40
        .set FIRMA,       0x47435052
        .set MARCA_FIN,   0x46494E21
        .set PILA,        0x80E00000

        .macro LI32 reg, val
        lis \reg, (\val)@h
        ori \reg, \reg, (\val)@l
        .endm

        # Dirección de un símbolo en un registro.
        .macro LA reg, sym
        lis \reg, \sym@ha
        addi \reg, \reg, \sym@l
        .endm

        # Guarda la suma i (registro reg) en la zona de resultados; usa tmp.
        .macro GUARDA i, reg, tmp
        lis \tmp, (RES_BASE + RES_SUMAS + 4*\i)@ha
        stw \reg, (RES_BASE + RES_SUMAS + 4*\i)@l(\tmp)
        .endm

        .macro INICIO id, nsumas
        .text
        .globl _start
_start:
        LI32 r3, 0x80001FFF
        mtspr 528, r3           # IBAT0U
        mtspr 536, r3           # DBAT0U
        li r3, 0x0002
        mtspr 529, r3           # IBAT0L
        mtspr 537, r3           # DBAT0L
        LI32 r3, 0xC0001FFF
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
        oris r3, r3, 0xA000     # LSQE y PSE
        mtspr 920, r3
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
        mtfsfi 0, 0
        mtfsfi 1, 0
        mtfsfi 2, 0
        mtfsfi 3, 0
        mtfsfi 4, 0
        mtfsfi 5, 0
        mtfsfi 6, 0
        mtfsfi 7, 0
        LI32 r1, PILA - 64
        stw r3, 0(r1)           # fin de la cadena de marcos
        LI32 r31, RES_BASE
        LI32 r4, FIRMA
        stw r4, RES_FIRMA(r31)
        li r4, \id
        stw r4, RES_ID(r31)
        LI32 r4, VUELTAS
        stw r4, RES_VUELTAS(r31)
        li r4, \nsumas
        stw r4, RES_NSUMAS(r31)
        stw r3, RES_FIN(r31)
        stw r3, RES_SUMAS+0(r31)
        stw r3, RES_SUMAS+4(r31)
        stw r3, RES_SUMAS+8(r31)
        stw r3, RES_SUMAS+12(r31)
        stw r3, RES_SUMAS+16(r31)
        stw r3, RES_SUMAS+20(r31)
        stw r3, RES_SUMAS+24(r31)
        stw r3, RES_SUMAS+28(r31)
        b principal

        .globl terminar
terminar:
        sync
        LI32 r31, RES_BASE
        LI32 r4, MARCA_FIN
        stw r4, RES_FIN(r31)
        dcbf 0, r31             # a la RAM, por si se mira desde fuera de la CPU
        addi r5, r31, 0x20
        dcbf 0, r5
        addi r5, r31, 0x40
        dcbf 0, r5
        sync
        .globl fin_bucle
fin_bucle:
        b fin_bucle
        .endm
