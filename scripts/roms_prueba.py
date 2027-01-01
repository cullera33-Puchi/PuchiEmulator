#!/usr/bin/env python3
"""Genera las ROMs de prueba de tests/fixtures (prueba.gba, prueba.gb, prueba.sfc, prueba.nds, prueba.nes, prueba.md, prueba.sms, prueba.gg, prueba.z64, prueba.zip, el CD de PlayStation: prueba-psx.bin y .cue, y prueba-psx.chd, y prueba-psx-2.bin, un segundo disco, y la Neo Geo: prueba-neogeo.zip y su BIOS, prueba-neogeo-bios.zip).

Son programas propios y mínimos, sin código ni gráficos de Nintendo: pintan la pantalla de un
color y cambian de color mientras se pulsa A. Sirven para comprobar imagen, botones y partida guardada
de punta a punta. El código máquina se ensambló con llvm-mc (armv4t) y a mano (Game Boy); va comentado.
"""
import pathlib
import random
import shutil
import struct
import subprocess
import zipfile

SALIDA = pathlib.Path(__file__).resolve().parent.parent / 'tests' / 'fixtures'

# GBA (ARM). Modo 3 con el fondo 2. Pinta la pantalla de azul, o de rojo si la partida guardada
# (SRAM) ya tiene la marca 0x5A; con A pulsado pinta de verde y escribe la marca en la SRAM.
GBA_CODIGO = bytes.fromhex(
    '0103a0e3'  # mov   r0, #0x04000000      registros de E/S
    '011ba0e3'  # mov   r1, #0x400
    '031081e3'  # orr   r1, r1, #3           DISPCNT = modo 3 con BG2
    'b010c0e1'  # strh  r1, [r0]
    '133e80e2'  # add   r3, r0, #0x130       KEYINPUT
    '0e84a0e3'  # mov   r8, #0x0E000000      SRAM
    '0090d8e5'  # ldrb  r9, [r8]
    '5a0059e3'  # cmp   r9, #0x5A            ¿partida con la marca?
    '1fa0a003'  # moveq r10, #0x1F           rojo
    '1faba013'  # movne r10, #0x7C00         azul
    'b040d3e1'  # bucle: ldrh r4, [r3]
    '010014e3'  # tst   r4, #1               bit 0 = A (0 si está pulsado)
    '3e5ea003'  # moveq r5, #0x3E0           verde
    '0a50a011'  # movne r5, r10
    '5a90a003'  # moveq r9, #0x5A
    '0090c805'  # strbeq r9, [r8]            con A, marca en la SRAM
    '055885e1'  # orr   r5, r5, r5, lsl #16  dos píxeles por palabra
    '0664a0e3'  # mov   r6, #0x06000000      VRAM
    '4b7ca0e3'  # mov   r7, #0x4B00          240 x 160 / 2 palabras
    '045086e4'  # relleno: str r5, [r6], #4
    '017057e2'  # subs  r7, r7, #1
    'fcffff1a'  # bne   relleno
    'f2ffffea'  # b     bucle
)


def gba() -> bytes:
    rom = bytearray(0x8000)
    rom[0:4] = bytes.fromhex('2e0000ea')  # b 0x080000C0 (el byte 3, 0xEA, identifica la ROM)
    rom[0xA0:0xAC] = b'PUCHIPRUEBA '
    rom[0xAC:0xB0] = b'PPRU'
    rom[0xB0:0xB2] = b'00'
    rom[0xB2] = 0x96
    rom[0xBD] = (-(sum(rom[0xA0:0xBD]) + 0x19)) & 0xFF
    rom[0xC0:0xC0 + len(GBA_CODIGO)] = GBA_CODIGO
    return bytes(rom)


# Game Boy (SM83). Paleta de fondo blanca, o negra con A pulsado.
GB_CODIGO = bytes([
    0x3E, 0x10,  # 0150 bucle: ld a, $10    selecciona los botones de acción
    0xE0, 0x00,  # 0152 ldh ($00), a
    0xF0, 0x00,  # 0154 ldh a, ($00)
    0xF0, 0x00,  # 0156 ldh a, ($00)       segunda lectura, ya estable
    0xE6, 0x01,  # 0158 and $01            bit 0 = A (0 si está pulsado)
    0x28, 0x05,  # 015A jr z, pulsado
    0xAF,        # 015C xor a              BGP = $00, todo blanco
    0xE0, 0x47,  # 015D ldh ($47), a
    0x18, 0xEF,  # 015F jr bucle
    0x3E, 0xFF,  # 0161 pulsado: ld a, $FF  BGP = $FF, todo negro
    0xE0, 0x47,  # 0163 ldh ($47), a
    0x18, 0xE9,  # 0165 jr bucle
])


def gb() -> bytes:
    rom = bytearray(0x8000)
    rom[0x100:0x104] = bytes([0x00, 0xC3, 0x50, 0x01])  # nop; jp $0150
    # Solo los 4 primeros bytes de la cabecera, que es lo que mira el núcleo para reconocer la ROM
    rom[0x104:0x108] = bytes([0xCE, 0xED, 0x66, 0x66])
    rom[0x134:0x13F] = b'PUCHIPRUEBA'
    rom[0x147] = 0x00  # solo ROM
    rom[0x148] = 0x00  # 32 KB
    rom[0x149] = 0x00  # sin RAM
    suma = 0
    for i in range(0x134, 0x14D):
        suma = (suma - rom[i] - 1) & 0xFF
    rom[0x14D] = suma
    rom[0x150:0x150 + len(GB_CODIGO)] = GB_CODIGO
    return bytes(rom)


# Super Nintendo (65816, LoROM). Mismo comportamiento que la de GBA: azul, o rojo si la SRAM ya tiene
# la marca 0x5A; con A, verde y la marca en la SRAM. El color va en el fondo (color 0 de la CGRAM),
# que se escribe durante el retrazado vertical. Ensamblado a mano con etiquetas.
def _snes_codigo() -> bytes:
    p: list = [
        0x78,              # sei
        0x18, 0xFB,        # clc; xce          modo nativo
        0xE2, 0x30,        # sep #$30          A, X e Y de 8 bits
        0xA9, 0x8F, 0x8D, 0x00, 0x21,  # lda #$8F; sta $2100   pantalla apagada
        0xA9, 0x01, 0x8D, 0x00, 0x42,  # lda #$01; sta $4200   lectura automática del mando
        0xAF, 0x00, 0x00, 0x70,        # lda $700000           primer byte de la SRAM
        0xC9, 0x5A,        # cmp #$5A
        0xD0, ('rel', 'azul'),
        0xA9, 0x1F, 0x85, 0x00,        # rojo: color 0x001F en $00 y $01
        0xA9, 0x00, 0x85, 0x01,
        0x80, ('rel', 'encender'),
        'azul',
        0xA9, 0x00, 0x85, 0x00,        # azul: color 0x7C00
        0xA9, 0x7C, 0x85, 0x01,
        'encender',
        0xA9, 0x0F, 0x8D, 0x00, 0x21,  # lda #$0F; sta $2100   pantalla encendida
        'bucle',
        0xAD, 0x10, 0x42,  # lda $4210         ¿retrazado vertical?
        0x10, ('rel', 'bucle'),
        0xAD, 0x18, 0x42,  # lda $4218         mando 1: bit 7 = A
        0x29, 0x80,        # and #$80
        0xF0, ('rel', 'sin_a'),
        0xA9, 0x5A, 0x8F, 0x00, 0x00, 0x70,  # lda #$5A; sta $700000   marca en la SRAM
        0xA9, 0xE0, 0xA2, 0x03,        # verde: 0x03E0
        0x80, ('rel', 'escribir'),
        'sin_a',
        0xA5, 0x00, 0xA6, 0x01,        # lda $00; ldx $01
        'escribir',
        0x9C, 0x21, 0x21,  # stz $2121         CGRAM, color 0
        0x8D, 0x22, 0x21,  # sta $2122
        0x8E, 0x22, 0x21,  # stx $2122
        0x80, ('rel', 'bucle'),
    ]
    etiquetas = {}
    pos = 0
    for x in p:
        if isinstance(x, str):
            etiquetas[x] = pos
        else:
            pos += 1
    out = bytearray()
    for x in p:
        if isinstance(x, str):
            continue
        if isinstance(x, tuple):
            destino = etiquetas[x[1]] - (len(out) + 1)
            assert -128 <= destino <= 127
            out.append(destino & 0xFF)
        else:
            out.append(x)
    return bytes(out)


def snes() -> bytes:
    rom = bytearray(0x8000)
    codigo = _snes_codigo()
    rom[0:len(codigo)] = codigo
    rom[0x7FC0:0x7FD5] = b'PUCHIPRUEBA'.ljust(21)
    rom[0x7FD5] = 0x20  # LoROM
    rom[0x7FD6] = 0x02  # ROM, RAM y pila
    rom[0x7FD7] = 0x05  # 32 KB
    rom[0x7FD8] = 0x01  # 2 KB de SRAM
    rom[0x7FD9] = 0x02  # Europa
    rom[0x7FDA] = 0x00
    rom[0x7FDB] = 0x00
    rom[0x7FFC:0x7FFE] = bytes([0x00, 0x80])  # vector de reinicio: $8000
    rom[0x7FDC:0x7FE0] = bytes([0xFF, 0xFF, 0x00, 0x00])
    suma = sum(rom) & 0xFFFF
    rom[0x7FDC:0x7FDE] = (suma ^ 0xFFFF).to_bytes(2, 'little')
    rom[0x7FDE:0x7FE0] = suma.to_bytes(2, 'little')
    return bytes(rom)


# Nintendo DS. ARM9 (ensamblado con llvm-mc, armv5te): pantalla de arriba en modo VRAM (banco A) y,
# sin parar, toda la pantalla de verde con A pulsado; si no, de azul si el idioma de la consola es el
# español (byte 0x64 de los datos del usuario, que melonDS deja en 0x027FFC80) o de rojo si es otro.
# El bucle mantiene el procesador ocupado, como un juego, para medir la velocidad. El ARM7 se queda
# en un bucle vacío.
NDS_ARM9 = bytes.fromhex(
    '60009fe5'  # ldr   r0, =0x04000304      POWCNT1
    '60109fe5'  # ldr   r1, =0x8003          motores encendidos; el A en la pantalla de arriba
    'b010c0e1'  # strh  r1, [r0]
    '5c009fe5'  # ldr   r0, =0x04000240      VRAMCNT_A
    '8010a0e3'  # mov   r1, #0x80            banco A para la pantalla
    '0010c0e5'  # strb  r1, [r0]
    '0103a0e3'  # mov   r0, #0x04000000      DISPCNT del motor A
    '0218a0e3'  # mov   r1, #0x00020000      modo VRAM con el banco A
    '001080e5'  # str   r1, [r0]
    '48309fe5'  # ldr   r3, =0x04000130      KEYINPUT
    '48809fe5'  # ldr   r8, =0x027FFCE4      idioma de la consola
    'b040d3e1'  # bucle: ldrh r4, [r3]
    '010014e3'  # tst   r4, #1               bit 0 = A (0 si está pulsado)
    '40509f05'  # ldreq r5, =0x03E003E0      verde
    '0400000a'  # beq   pintar
    '0090d8e5'  # ldrb  r9, [r8]
    '079009e2'  # and   r9, r9, #7
    '050059e3'  # cmp   r9, #5               5 = español
    '30509f05'  # ldreq r5, =0x7C007C00      azul
    '30509f15'  # ldrne r5, =0x001F001F      rojo
    '1a65a0e3'  # pintar: mov r6, #0x06800000  VRAM del banco A
    '067aa0e3'  # mov   r7, #0x6000          256 x 192 / 2 palabras
    '045086e4'  # relleno: str r5, [r6], #4
    '017057e2'  # subs  r7, r7, #1
    'fcffff1a'  # bne   relleno
    'f0ffffea'  # b     bucle
    '04030004' '03800000' '40020004' '30010004' 'e4fc7f02' 'e003e003' '007c007c' '1f001f00'  # constantes
)
NDS_ARM7 = bytes.fromhex('feffffea')  # b .


def _crc16(datos: bytes) -> int:
    crc = 0xFFFF
    for b in datos:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def nds() -> bytes:
    rom = bytearray(0x20000)  # 128 KB
    rom[0x000:0x00C] = b'PUCHIPRUEBA '
    rom[0x00C:0x010] = b'PPRU'
    rom[0x010:0x012] = b'00'
    rom[0x014] = 0x00  # capacidad: 128 KB
    arm9_off, arm7_off = 0x200, 0x400
    rom[arm9_off:arm9_off + len(NDS_ARM9)] = NDS_ARM9
    rom[arm7_off:arm7_off + len(NDS_ARM7)] = NDS_ARM7
    cabecera = [
        (0x020, arm9_off), (0x024, 0x02000000), (0x028, 0x02000000), (0x02C, 0x200),
        (0x030, arm7_off), (0x034, 0x037F8000), (0x038, 0x037F8000), (0x03C, 0x200),
        (0x080, 0x600), (0x084, 0x200),
    ]
    for o, v in cabecera:
        rom[o:o + 4] = v.to_bytes(4, 'little')
    rom[0x15E:0x160] = _crc16(bytes(rom[0:0x15E])).to_bytes(2, 'little')
    return bytes(rom)


# NES (6502 a mano, mapper 0 con 16 KB de programa, CHR-RAM y memoria de partida con pila).
# Con el dibujo apagado, la NES enseña el color de fondo ($3F00): azul al arrancar, verde mientras
# se pulsa A (y deja una marca en la memoria de partida, $6000) y rojo al arrancar si ya estaba la
# marca. Sin gráficos ni código de nadie.
def _nes_codigo() -> bytes:
    p = [
        0x78, 0xD8, 0xA2, 0xFF, 0x9A,          # sei; cld; ldx #$ff; txs
        'vb1', 0x2C, 0x02, 0x20, 0x10, ('rel', 'vb1'),  # espera al primer retrazado
        'vb2', 0x2C, 0x02, 0x20, 0x10, ('rel', 'vb2'),
        0xA9, 0x00, 0x8D, 0x00, 0x20, 0x8D, 0x01, 0x20,  # PPU apagada
        0xA9, 0x12, 0x85, 0x00,                # color de arranque: azul
        0xAD, 0x00, 0x60, 0xC9, 0x5A,          # lda $6000; cmp #$5a
        0xD0, ('rel', 'bucle'),
        0xA9, 0x16, 0x85, 0x00,                # con la marca, rojo
        'bucle', 0x2C, 0x02, 0x20, 0x10, ('rel', 'bucle'),
        0xA9, 0x01, 0x8D, 0x16, 0x40, 0xA9, 0x00, 0x8D, 0x16, 0x40,  # lee el mando
        0xAD, 0x16, 0x40, 0x29, 0x01,          # primer bit: A
        0xF0, ('rel', 'sin_a'),
        0xA9, 0x5A, 0x8D, 0x00, 0x60,          # marca en la memoria de partida
        0xA2, 0x1A,                            # verde
        0x4C, ('abs', 'poner'),
        'sin_a', 0xA6, 0x00,                   # el color de arranque
        'poner', 0xA9, 0x3F, 0x8D, 0x06, 0x20, 0xA9, 0x00, 0x8D, 0x06, 0x20,
        0x8E, 0x07, 0x20,                      # paleta $3F00
        0xA9, 0x3F, 0x8D, 0x06, 0x20, 0xA9, 0x00, 0x8D, 0x06, 0x20,  # la PPU vuelve a $3F00
        0x4C, ('abs', 'bucle'),
        'nmi', 0x40,                           # rti
    ]
    base = 0xC000
    etiquetas = {}
    pos = 0
    for x in p:
        if isinstance(x, str):
            etiquetas[x] = pos
        elif isinstance(x, tuple):
            pos += 1 if x[0] == 'rel' else 2
        else:
            pos += 1
    out = bytearray()
    for x in p:
        if isinstance(x, str):
            continue
        if isinstance(x, tuple):
            if x[0] == 'rel':
                destino = etiquetas[x[1]] - (len(out) + 1)
                assert -128 <= destino <= 127
                out.append(destino & 0xFF)
            else:
                out += (base + etiquetas[x[1]]).to_bytes(2, 'little')
        else:
            out.append(x)
    return bytes(out), base + etiquetas['nmi']


def nes() -> bytes:
    codigo, nmi = _nes_codigo()
    prg = bytearray(0x4000)
    prg[0:len(codigo)] = codigo
    prg[0x3FFA:0x3FFC] = nmi.to_bytes(2, 'little')       # NMI
    prg[0x3FFC:0x3FFE] = (0xC000).to_bytes(2, 'little')  # arranque
    prg[0x3FFE:0x4000] = nmi.to_bytes(2, 'little')       # IRQ
    cabecera = b'NES\x1a' + bytes([1, 0, 0x02, 0]) + bytes(8)  # 16 KB, CHR-RAM, con pila
    return cabecera + bytes(prg)


# Mega Drive (68000; ensamblado con llvm-mc -triple=m68k y la primera instrucción, «move.w
# #$2700,sr», escrita a mano porque LLVM no la admite). Con la pantalla apagada, el VDP enseña el color
# de fondo (CRAM 0): azul al arrancar, verde mientras se pulsa A del mando de Mega Drive (y deja una
# marca en la memoria de partida, $200001) y rojo al arrancar si ya estaba la marca.
MD_CODIGO = bytes.fromhex(
    '46fc2700'                                  # move.w #$2700,sr
    '207c00c00004' '227c00c00000'               # a0 = control del VDP; a1 = datos del VDP
    '247c00a10003' '267c00200001' '287c00a10009'  # a2 = mando 1; a3 = memoria de partida; a4 = control del mando
    '30bc8004' '30bc8104' '30bc8700'            # registro 0: paleta completa; 1: pantalla apagada; 7: fondo, color 0
    '18bc0040'                                  # TH del mando como salida
    '343c0e00'                                  # color de arranque: azul
    '0c13005a' '6604' '343c000e'                # con la marca, rojo
    '14bc0000' '4e71' '4e71' '1012'             # bucle: TH = 0 y lee A y Start
    '08000004' '660a'                           # bit 4 = A (0 si está pulsado)
    '16bc005a' '323c00e0' '6002'                # marca y verde
    '3202'                                      # sin A: el color de arranque
    '20bcc0000000' '3281' '60da'                # CRAM 0 = color; vuelta al bucle (los saltos son relativos)
)


def md() -> bytes:
    rom = bytearray(0x10000)  # 64 KB
    rom[0:4] = (0x00FFFE00).to_bytes(4, 'big')  # pila
    for v in range(1, 64):
        rom[v * 4:v * 4 + 4] = (0x200).to_bytes(4, 'big')  # arranque y el resto de vectores
    rom[0x100:0x110] = b'SEGA MEGA DRIVE '
    rom[0x120:0x150] = b'PUCHIPRUEBA'.ljust(48)
    rom[0x150:0x180] = b'PUCHIPRUEBA'.ljust(48)
    rom[0x1A0:0x1A8] = (0).to_bytes(4, 'big') + (len(rom) - 1).to_bytes(4, 'big')
    rom[0x1A8:0x1B0] = (0xFF0000).to_bytes(4, 'big') + (0xFFFFFF).to_bytes(4, 'big')
    rom[0x1B0:0x1BC] = b'RA' + bytes([0xF8, 0x20]) + (0x200001).to_bytes(4, 'big') + (0x20FFFF).to_bytes(4, 'big')
    rom[0x1F0:0x1F3] = b'JUE'
    rom[0x200:0x200 + len(MD_CODIGO)] = MD_CODIGO
    return bytes(rom)


def _z80(p: list) -> bytes:
    """Ensambla una lista de bytes y etiquetas; ('rel', etiqueta) es un salto relativo y ('abs', etiqueta), una dirección."""
    etiquetas = {}
    pos = 0
    for x in p:
        if isinstance(x, str):
            etiquetas[x] = pos
        elif isinstance(x, tuple):
            pos += 1 if x[0] == 'rel' else 2
        else:
            pos += 1
    out = bytearray()
    for x in p:
        if isinstance(x, str):
            continue
        if isinstance(x, tuple):
            if x[0] == 'rel':
                destino = etiquetas[x[1]] - (len(out) + 1)
                assert -128 <= destino <= 127
                out.append(destino & 0xFF)
            else:
                out += (0x100 + etiquetas[x[1]]).to_bytes(2, 'little')
        else:
            out.append(x)
    return bytes(out)


# Master System y Game Gear (Z80 a mano). Con la pantalla apagada, el VDP enseña el color del borde
# (entrada 16 de la paleta): azul al arrancar, verde mientras se pulsa el botón 1 (y deja una marca en
# la RAM del cartucho, $8000) y rojo al arrancar si ya estaba la marca. La Game Gear usa colores de
# dos bytes; la Master System, de uno.
def _sega8(gg: bool) -> bytes:
    def color(sms: int, gg_color: int) -> list:
        if gg:
            return [0x3E, 0x20, 0xD3, 0xBF, 0x3E, 0xC0, 0xD3, 0xBF,          # paleta, entrada 16 (byte 32)
                    0x3E, gg_color & 0xFF, 0xD3, 0xBE, 0x3E, gg_color >> 8, 0xD3, 0xBE]
        return [0x3E, 0x10, 0xD3, 0xBF, 0x3E, 0xC0, 0xD3, 0xBF, 0x3E, sms, 0xD3, 0xBE]

    p = [
        0x3E, 0x08, 0x32, 0xFC, 0xFF,          # ld a,$08; ld ($fffc),a: RAM del cartucho en $8000
        0x3E, 0x80, 0xD3, 0xBF, 0x3E, 0x81, 0xD3, 0xBF,  # registro 1: pantalla apagada
        0x3E, 0x00, 0xD3, 0xBF, 0x3E, 0x87, 0xD3, 0xBF,  # registro 7: borde con la entrada 16
        0x3A, 0x00, 0x80, 0xFE, 0x5A,          # ld a,($8000); cp $5a
        0x20, ('rel', 'sin_marca'),
        0x3E, 0x02, 0x32, 0x00, 0xC0,          # color de arranque 2: rojo
        0x18, ('rel', 'bucle'),
        'sin_marca', 0x3E, 0x00, 0x32, 0x00, 0xC0,  # color de arranque 0: azul
        'bucle', 0xDB, 0xDC,                   # in a,($dc)
        0xCB, 0x67,                            # bit 4,a: botón 1 (0 si está pulsado)
        0x20, ('rel', 'sin_boton'),
        0x3E, 0x5A, 0x32, 0x00, 0x80,          # marca
        *color(0x0C, 0x00F0),                  # verde
        0x18, ('rel', 'bucle'),
        'sin_boton', 0x3A, 0x00, 0xC0, 0xB7,   # ld a,($c000); or a
        0x20, ('rel', 'rojo'),
        *color(0x30, 0x0F00),                  # azul
        0x18, ('rel', 'bucle'),
        'rojo', *color(0x03, 0x000F),
        0x18, ('rel', 'bucle'),
    ]
    codigo = _z80(p)
    # 128 KB: con menos de 48 KB, Genesis Plus GX no pone el chip de cartucho que da la RAM de partida
    rom = bytearray(0x20000)
    rom[0:7] = bytes([0xF3, 0x31, 0xF0, 0xDF, 0xC3, 0x00, 0x01])  # di; ld sp,$dff0; jp $0100
    rom[0x66:0x68] = bytes([0xED, 0x45])       # retn (botón de pausa)
    rom[0x100:0x100 + len(codigo)] = codigo
    rom[0x7FF0:0x7FF8] = b'TMR SEGA'
    rom[0x7FFF] = 0x6F if gg else 0x4F        # Game Gear o Master System de exportación, 128 KB
    return bytes(rom)


def sms() -> bytes:
    return _sega8(False)


def gg() -> bytes:
    return _sega8(True)


# Nintendo 64 (MIPS, ensamblado con llvm-mc -triple=mips -mcpu=mips3 desde scripts/n64_prueba.s; solo
# llamadas relativas, así que no hace falta enlazar). Va donde iría el código de arranque de la consola
# (0x40 a 0x1000), que el emulador copia y ejecuta en 0xA4000040 sin comprobarlo: no lleva nada de
# Nintendo. Pantalla de 320 x 240: azul al arrancar, verde al pulsar A (deja 0x5A en la EEPROM) y rojo
# al arrancar si ya estaba la marca; amarillo con la palanca a la derecha y magenta con un botón C; con
# B, un rectángulo rojo y un triángulo cian dibujados por el RDP (por GLideN64, con la tarjeta gráfica).
N64_CODIGO = bytes.fromhex(
    '3c08a4402409320ead0900003c090010ad09000424090140ad09000824090002'
    'ad09000c3c0903e535292239ad0900142409020dad09001824090c15ad09001c'
    '3c090c1535290c15ad0900203c09006c352902ecad0900243c090025352901ff'
    'ad0900283c09000e35290204ad09002c24090200ad09003024090400ad090034'
    '3c04a020ac8000003c09020835290400ac8900042409ffffac890008ac89000c'
    '3c09fe00ac890010041100a600000000041100ae000000008c89000800094e02'
    '240a005a2410003f152a0002000000003410f801041100ba0000000000008825'
    '000090253c19a020af201000000098253c19a0208f3910001333000900000000'
    '032098250200a025132000020000000003208025041100aa0000000002808025'
    '3c04a0203c09ff0135290401ac8900002409ffffac8900043c09fe00ac890008'
    'ac80000cac8000100411007e0000000004110086000000008c8f0004000fc400'
    '0018c6032b18002917000004000000003419ffc110000006000000003c18000f'
    '01f8c02413000007000000003419f83f13300004000000000320802504110088'
    '000000003c18400001f8c0241300000600000000164000040000000024120001'
    '0411001b000000003c0a800001ea48241120ffc7000000001620ffc500000000'
    '24110001241007c104110075000000003c04a020ac8000003c090a0135290500'
    'ac8900043c095a00ac890008ac80000c3c09fffeac8900100411004a00000000'
    '04110052000000001000ffb1000000003c05a02034a501003c09ff103529013f'
    'aca900003c090010aca900043c09ed00aca900083c090050352903c0aca9000c'
    '3c09ef30aca90010aca000143c09f700aca900183c09f8013529f801aca9001c'
    '3c09f64b35290398aca900203c09000235298028aca900243c09ef00aca90028'
    'aca0002c3c09fcff3529ffffaca900303c09fffd3529f6fbaca900343c09fa00'
    'aca900383c0900ff3529ffffaca9003c3c09c88035290320aca900403c090320'
    '352900a0aca900443c090104aca90048aca0004c3c0900a0aca900503c09ffff'
    '35296000aca900543c0900a0aca900583409a000aca9005c3c09e900aca90060'
    'aca000643c0da4103c09002035290100ada9000035290168ada9000403e00008'
    '00000000248b0014248c003cad600000256b0004156cfffd0000000024090001'
    'ac89003c03e00008000000003c0da4803c090020ada900003c091fc0352907c0'
    'ada900108da90018312900031520fffd000000003c090020ada900003c091fc0'
    '352907c0ada900048da90018312900031520fffd0000000003e0000800000000'
    '00104c00013048253c0ba0103c0ca012358c5800ad690000256b0004156cfffd'
    '0000000003e0000800000000'
)


def n64() -> bytes:
    rom = bytearray(0x100000)  # 1 MB
    rom[0:4] = (0x80371240).to_bytes(4, 'big')  # configuración del bus y orden de bytes (.z64)
    rom[4:8] = (0x0F).to_bytes(4, 'big')
    rom[8:12] = (0x80000400).to_bytes(4, 'big')  # punto de entrada (no se usa: el código va en 0x40)
    rom[0x20:0x34] = b'PUCHIPRUEBA'.ljust(20)
    rom[0x3B:0x40] = b'NPPE\x00'  # cartucho, «PP», NTSC
    rom[0x40:0x40 + len(N64_CODIGO)] = N64_CODIGO
    return bytes(rom)


# PlayStation (MIPS, ensamblado con llvm-mc -triple=mipsel -mcpu=mips2 desde scripts/psx_prueba.s; solo
# llamadas relativas). Va como PSX.EXE en un CD propio (ISO 9660 con SYSTEM.CNF), sin nada de Sony: el
# núcleo lo arranca con su BIOS libre. Azul al arrancar (rojo si la tarjeta de memoria tiene la marca),
# verde con la X (y escribe la marca), amarillo con la derecha, magenta con el triángulo y cian con R2.
PSX_CODIGO = bytes.fromhex(
    '801f103c141800ae0008083c01000835141808aec606083c60020835141808ae'
    '0407083c10000835141808ae0005083c141808ae0003083c141808ae00e1083c'
    '00040835101808ae00e3083c101808ae03e4083c3fbd0835101808ae00e5083c'
    '101808ae0d000824481008a6880008244e1008a6d800110400000000dd001104'
    '81000424db00110452000424d900110425200000d700110425200000d5001104'
    '25200000d30011043f00042405001224d000110425200000ffff5226fcff4016'
    '0000000025984000c700110400000000ff00113c5a0008240200681600000000'
    'ff001124280013247010088e0000000001000831fcff001100000000feff0824'
    '701008ae37001104000000000600601200000000ffff73260300601600000000'
    '760011040000000025c820020040493005002011000000004d00110400000000'
    '00ff113425c82002200049300200201100000000ffff19340010493003002011'
    '00000000ff00193cff003937000249300300201100000000ff00193c00ff3937'
    '730008240e00481600000000c000c92e0300201500000000ff00193cffff3937'
    'c000c92f020020150000000025c80000020089320200201100000000ff001924'
    '0002083c25401901101808ae101800aef000083c40010835101808aec2ff0010'
    '0000000025b8e0037b0011040000000080001104010004247e00110442000424'
    '259040007b00110425200000790011042520000025a040007600110425200000'
    '001202002510540027104000ffff423025a040006f0011042520000025f04000'
    '6c001104252000006a0011042520000025b04000670011042520000062001104'
    '00000000251080020800e0020000000025b8e00358001104000000005d001104'
    '810004245b001104570004245900110425200000570011042520000055001104'
    '25200000530011043f000424510011045a0004247f0015244e00110425200000'
    'ffffb526fcffa016000000004900110465000424030015244600110425200000'
    'ffffb526fcffa016000000003e001104000000000800e0020000000025b8e003'
    '35001104000000003a0011040100042438001104430004243600110425200000'
    '340011040100042432001104252000002d001104000000002700110400000000'
    '2c001104010004242a0011044400042428001104252000002600110401000424'
    '2400110403000424040015242100110425200000ffffb526fcffa01600000000'
    '1900110400000000130011040000000018001104010004241600110443000424'
    '14001104252000001200110425200000050015240f0011045a000424ffffb526'
    'fcffa0160000000007001104000000000800e00200000000030008244a1008a6'
    '0800e003000000004a1000a60800e00300000000401004a2401002920800e003'
    '00000000'
)
PSX_DIRECCION = 0x80010000


# Segundo disco (v0.38.0, para probar el cambio de disco): el mismo programa, pero arranca en amarillo.
# Cambia «lui $s1, 0x00FF» (azul) por «ori $s1, $zero, 0xFFFF» (amarillo, en BBGGRR)
PSX_AZUL = bytes.fromhex('ff00113c')
PSX_AMARILLO = bytes.fromhex('ffff1134')


# Tercer disco (v0.103.0): una escena con texturas, transparencias y figuras, para comparar el dibujo por software con el
# de la tarjeta gráfica y para los packs de texturas. El programa es scripts/psx_dibujo.s; las listas, psx_escena
PSX_DIBUJO = bytes.fromhex(
    '801f103c141800ae0008083c01000835141808aec606083c60020835141808ae0407083c10000835141808ae0005083c141808ae0003083c141808ae0180113c'
    '000431360e00110400000000259020027010088e0000000001000831fcff001100000000feff0824701008ae258840020300110400000000f5ff001000000000'
    '0000298e040031261418088e00100a3c24400a01fcff0011000000000000288effff2925101808aef7ff2015040031260800e00300000000'
)


def psx_escena() -> bytes:
    """Las dos listas de órdenes de la tarjeta gráfica: lo que se manda una vez y la escena de cada imagen."""
    def xy(x: int, y: int) -> int:
        return (x & 0xFFFF) | (y & 0xFFFF) << 16

    def color(r: int, g: int, b: int) -> int:
        return r | g << 5 | b << 10

    def envio(x: int, y: int, w: int, h: int, puntos: list[int]) -> list[int]:
        assert len(puntos) == w * h and w * h % 2 == 0
        return [0xA0000000, xy(x, y), xy(w, h)] + [puntos[i] | puntos[i + 1] << 16 for i in range(0, w * h, 2)]

    # Textura de 16 colores y 64 x 64 en (640, 0): un marco, un aspa y cuadros; el 0 no se dibuja
    def cuatro(x: int, y: int) -> int:
        if x < 4 or y < 4 or x > 59 or y > 59:
            return 1
        if abs(x - y) < 4 or abs(63 - x - y) < 4:
            return 2
        return 0 if (x - 32) ** 2 + (y - 32) ** 2 < 100 else 3 + (x // 8 + y // 8) % 4
    una = [sum(cuatro(x * 4 + k, y) << k * 4 for k in range(4)) for y in range(64) for x in range(16)]
    paleta = [0, color(31, 31, 31), color(31, 4, 4), color(4, 20, 8), color(6, 24, 10), color(4, 20, 8), color(8, 28, 12)] + [color(16, 16, 16)] * 9
    # Textura de 256 colores y 64 x 64 en (704, 0): un degradado. La mitad de abajo, semitransparente si el dibujo lo pide
    otra = [(y * 4 + (x * 2) // 16) | (y * 4 + (x * 2 + 1) // 16) << 8 for y in range(64) for x in range(32)]
    paleta2 = [max(1, color(i // 8, 31 - i // 8, (i * 5) % 32)) | (0x8000 if i >= 128 else 0) for i in range(256)]
    una_vez = envio(640, 0, 16, 64, una) + envio(0, 480, 16, 1, paleta) + envio(704, 0, 32, 64, otra) + envio(0, 481, 256, 1, paleta2)
    p1, p2, p3 = 10, 11 | 1 << 7, 8 | 2 << 7  # páginas: 16 colores en 640, 256 en 704 y color directo en 512
    cl1, cl2 = 480 << 6, 481 << 6

    def cuadro(orden: int, luz: int, x: int, y: int, w: int, h: int, pagina: int, paleta: int, lado: int = 64) -> list[int]:
        return [orden << 24 | luz, xy(x, y), paleta << 16, xy(x + w, y), pagina << 16 | lado, xy(x, y + h), lado << 8, xy(x + w, y + h), lado << 8 | lado]
    zona = [0xE3000000, 0xE4000000 | 319 | 239 << 10, 0xE5000000]
    escena = [
        0xE1000400, 0xE2000000, 0xE6000000, *zona,
        0x02602010, 0, xy(320, 240),
        # A su tamaño, ampliada al doble y con luz
        *cuadro(0x2D, 0x808080, 16, 16, 64, 64, p1, cl1),
        *cuadro(0x2D, 0x808080, 96, 16, 128, 128, p1, cl1),
        *cuadro(0x2C, 0x4080FF, 16, 96, 64, 64, p2, cl2),
        # Girada: aquí se nota la resolución
        0x2D808080, xy(270, 20), cl1 << 16, xy(310, 60), p1 << 16 | 64, xy(230, 60), 64 << 8, xy(270, 100), 64 << 8 | 64,
        # Semitransparentes: a medias, sumando y restando
        0xE1000400, 0x22FF8040, xy(100, 120), xy(200, 100), xy(150, 200),
        0xE1000420, 0x62404040, xy(20, 170), xy(60, 40),
        0xE1000440, 0x62604020, xy(60, 180), xy(60, 40),
        *cuadro(0x2E, 0x808080, 236, 110, 64, 64, p2 | 1 << 5, cl2),
        # Con un color por vértice, y líneas
        0x300000FF, xy(140, 230), 0x0000FF00, xy(180, 170), 0x00FF0000, xy(220, 230),
        0x40FFFFFF, xy(10, 235), xy(130, 220), 0x5000FFFF, xy(230, 235), 0x00FF00FF, xy(310, 180),
        # Dibujado fuera de la pantalla y usado como textura
        0xE3000000 | 512, 0xE4000000 | 575 | 63 << 10, 0xE5000000 | 512,
        0x02004000, xy(512, 0), xy(64, 64), 0x2000FFFF, xy(4, 4), xy(60, 8), xy(20, 60),
        *zona, *cuadro(0x2D, 0x808080, 246, 184, 48, 48, p3, 0),
    ]
    return b''.join(n.to_bytes(4, 'little') for lista in (una_vez, escena) for n in [len(lista), *lista])


def psx_exe(segundo: bool = False, dibujo: bool = False) -> bytes:
    """Ejecutable de PlayStation: cabecera de 2 KB y el código, en bloques de 2 KB."""
    codigo = PSX_DIBUJO.ljust(0x400, b'\0') + psx_escena() if dibujo else PSX_CODIGO
    if segundo:
        assert codigo.count(PSX_AZUL) == 1
        codigo = codigo.replace(PSX_AZUL, PSX_AMARILLO)
    codigo = codigo.ljust((len(codigo) + 2047) // 2048 * 2048, b'\0')
    cabecera = bytearray(2048)
    cabecera[0:8] = b'PS-X EXE'
    cabecera[0x10:0x14] = PSX_DIRECCION.to_bytes(4, 'little')  # inicio
    cabecera[0x18:0x1C] = PSX_DIRECCION.to_bytes(4, 'little')  # dónde se carga
    cabecera[0x1C:0x20] = len(codigo).to_bytes(4, 'little')
    cabecera[0x30:0x34] = (0x801FFFF0).to_bytes(4, 'little')  # pila
    cabecera[0x4C:0x4C + 21] = b'PuchiEmulator prueba.'
    return bytes(cabecera) + codigo


def _ambos(n: int, bytes_: int) -> bytes:
    """Número en los dos órdenes de bytes, como los pide ISO 9660."""
    return n.to_bytes(bytes_, 'little') + n.to_bytes(bytes_, 'big')


def _registro(nombre: bytes, sector: int, tam: int, carpeta: bool) -> bytes:
    r = bytearray(33 + len(nombre) + (len(nombre) + 1) % 2)
    r[0] = len(r)
    r[2:10] = _ambos(sector, 4)
    r[10:18] = _ambos(tam, 4)
    r[18:25] = bytes([126, 11, 16, 12, 0, 0, 0])  # 16/11/2026
    r[25] = 2 if carpeta else 0
    r[28:32] = _ambos(1, 2)
    r[32] = len(nombre)
    r[33:33 + len(nombre)] = nombre
    return bytes(r)


def psx_iso(segundo: bool = False, dibujo: bool = False) -> bytes:
    """CD de datos en ISO 9660 (sectores de 2 KB) con SYSTEM.CNF y PSX.EXE en la raíz."""
    exe = psx_exe(segundo, dibujo)
    cnf = b'BOOT = cdrom:\\PSX.EXE;1\r\nTCB = 4\r\nEVENT = 10\r\nSTACK = 801FFFF0\r\n'
    RAIZ, CNF, EXE = 20, 21, 22
    total = EXE + len(exe) // 2048 + 8
    raiz = b''.join([
        _registro(b'\0', RAIZ, 2048, True),
        _registro(b'\1', RAIZ, 2048, True),
        _registro(b'PSX.EXE;1', EXE, len(exe), False),
        _registro(b'SYSTEM.CNF;1', CNF, len(cnf), False),
    ]).ljust(2048, b'\0')
    tabla = bytes([1, 0]) + RAIZ.to_bytes(4, 'little') + (1).to_bytes(2, 'little') + b'\0\0'
    tabla_m = bytes([1, 0]) + RAIZ.to_bytes(4, 'big') + (1).to_bytes(2, 'big') + b'\0\0'
    pvd = bytearray(2048)
    pvd[0:6] = b'\x01CD001'
    pvd[6] = 1
    pvd[8:40] = b'PLAYSTATION'.ljust(32)
    pvd[40:72] = b'PUCHIPRUEBA'.ljust(32)
    pvd[80:88] = _ambos(total, 4)
    pvd[120:124] = _ambos(1, 2)
    pvd[124:128] = _ambos(1, 2)
    pvd[128:132] = _ambos(2048, 2)
    pvd[132:140] = _ambos(len(tabla), 4)
    pvd[140:144] = (18).to_bytes(4, 'little')
    pvd[148:152] = (19).to_bytes(4, 'big')
    pvd[156:190] = _registro(b'\0', RAIZ, 2048, True)
    pvd[190:318] = b' ' * 128
    pvd[881] = 1
    fin = bytearray(2048)
    fin[0:7] = b'\xffCD001\x01'
    sectores = [bytes(2048)] * 16 + [bytes(pvd), bytes(fin), tabla.ljust(2048, b'\0'), tabla_m.ljust(2048, b'\0'),
                                      raiz, cnf.ljust(2048, b'\0')]
    sectores += [exe[i:i + 2048] for i in range(0, len(exe), 2048)]
    sectores += [bytes(2048)] * (total - len(sectores))
    return b''.join(sectores)


def _bcd(n: int) -> int:
    return (n // 10) << 4 | n % 10


def psx_bin(segundo: bool = False, dibujo: bool = False) -> bytes:
    """El CD como imagen de 2352 bytes por sector (modo 2, forma 1), como las copias en BIN y CUE.
    Sin códigos de corrección, que el emulador no comprueba."""
    iso = psx_iso(segundo, dibujo)
    salida = bytearray()
    for lba in range(len(iso) // 2048):
        m, resto = divmod(lba + 150, 75 * 60)
        segundo, sector = divmod(resto, 75)
        salida += b'\0' + b'\xff' * 10 + b'\0'
        salida += bytes([_bcd(m), _bcd(segundo), _bcd(sector), 2])
        salida += bytes([0, 0, 8, 0]) * 2
        salida += iso[lba * 2048:(lba + 1) * 2048]
        salida += bytes(4 + 276)
    return bytes(salida)


PSX_CUE = 'FILE "prueba-psx.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n'


# Saturn (v0.54.0). El programa de scripts/saturn_prueba.s (SH-2, ensamblado con sh4-linux-gnu-as
# --isa=sh2 -big y enlazado en 0x06002E00) va en el IP de un CD propio (ISO 9660 mínimo, sin nada de
# Sega): la BIOS emulada de Yabause lo copia a 0x06002000 y salta a 0x06002E00. Con la BIOS real no
# arranca (no lleva el código de seguridad de los discos con licencia). Azul al arrancar (rojo si la
# partida tiene la marca), verde con A (y escribe la marca), amarillo con Z y magenta con R. Detrás del
# programa, su configuración (los últimos 24 bytes) y la lista de órdenes de VDP1 con una textura.
SATURN_CODIGO = bytes.fromhex(
    'df99d102d002a0052101000925f8000000008000d101d002a004210125f800ac'
    '00000003d101d002a004210125f800ae0000ffffd101d002a004210125f800e0'
    '00000020d101d002a004210125f800f000000707d101d002a004210125f800f2'
    '00000707d101d002a004210125f800f400000707d101d002a004210125f800f6'
    '00000707d101d002a004210125d0000000000000d101d002a004210125d00002'
    '00000000d101d002a004210125d0000600000000d101d002a004210125d00008'
    '00000000d101d002a004210125d0000a000050dfd166d26cd3666332331c6015'
    '2201720231328bfad101d002a004210125d0000400000002d16b6010600c885a'
    '90ad8b00e01fd1642102d1622101d05d60022008891bd102d002a00521020009'
    '25a000000007ff00d101d002a004210225a0000400000400d101d002a0042102'
    '25a00400528060fce406b0790009d04c60022008890bd102d002a00521020009'
    '0600025006003000e402b0690009d847e900ec00de406ee26a839b6f60a2309c'
    '20ca40002a02390c7a044b108bf67c012ee889f13ce28befec00d1426011c808'
    '89fc6011c8088bfcd13de0012102b0020009afe100094f22d13ce0002100e00a'
    '8012e0f08014e410b03a0009d138651084126603d13067126053c8048b03973f'
    'd131e05a21006063c8108b0097396063c8808b009736d12721714f26000b0009'
    'df1ad823dd25ec00de1c6ee22ee88906d1236012200889fce000210269e36a83'
    '9b1c60a230cc60072a027a044b108bf87c012dc22ee889f249108bf0afe60009'
    'd11cd21d6010c8018bfce001210022406010c8018bfc000b0009000902007c00'
    '03e003ff7c1f0009060ffff0060efff0060030d8060030d0060030c0060030c4'
    '060030c8060030cc25c00000060400000606000025e7fffe2608001426080000'
    '2608001025f800040018ffff2010000120100025201000632010001f00090009'
    '000000000000000000000001000000010000000000000000'
)
SATURN_CONFIG = 0x2C0


def _saturn_lista(figuras: int, lado: int) -> bytes:
    """Lista de órdenes de VDP1: recorte, coordenadas, polígonos y sprites deformados con textura."""
    def orden(ctrl: int, pmod: int = 0, colr: int = 0, srca: int = 0, size: int = 0, xy=(0,) * 8) -> bytes:
        return struct.pack('>HHHHHH8hHH', ctrl, 0, pmod, colr, srca, size, *xy, 0, 0)
    azar = random.Random(7)
    cuerpo = []
    for i in range(figuras):
        # Sin tapar el centro de la imagen, donde las pruebas miran el color de fondo
        while True:
            x, y = azar.randrange(0, 320 - lado), azar.randrange(0, 224 - lado)
            if x + lado + 6 < 130 or x - 6 > 190 or y + lado + 6 < 82 or y - 6 > 142:
                break
        d = azar.randrange(-6, 7)
        xy = (x + d, y, x + lado, y + d, x + lado - d, y + lado, x, y + lado - d)
        cuerpo.append((i % 2 == 0, 0x8000 | azar.randrange(0, 0x8000), xy))
    total = 2 + len(cuerpo) + 1
    textura = (total * 32 + 7) // 8 * 8
    lista = orden(0x0009, xy=(0, 0, 0, 0, 319, 223, 0, 0)) + orden(0x000A)
    for poligono, color, xy in cuerpo:
        lista += orden(0x0004, 0x00C0, color, 0, 0, xy) if poligono else orden(0x0002, 0x00E8, 0, textura // 8, (16 // 8) << 8 | 16, xy)
    lista += orden(0x8000)
    lista += bytes(textura - len(lista))
    for yy in range(16):
        for xx in range(16):
            lista += struct.pack('>H', 0x8000 | ((xx * 2) << 10) | ((yy * 2) << 5) | ((xx ^ yy) & 1) * 31)
    return lista


def saturn_iso(vm: int = 8, vs: int = 8, figuras: int = 40, lado: int = 24, regiones: str = 'JTUE') -> bytes:
    """El CD en sectores de 2048 bytes: IP (cabecera, programa, configuración y lista) en los sectores
    0 a 15, descriptor de volumen en el 16 y la carpeta raíz con un primer fichero, que la BIOS emulada
    carga en 0x06070000."""
    codigo = bytearray(SATURN_CODIGO)
    codigo[SATURN_CONFIG:SATURN_CONFIG + 24] = struct.pack('>6I', vm, vs, 1, 1, 0, 0)
    lista = _saturn_lista(figuras, lado)
    struct.pack_into('>I', codigo, SATURN_CONFIG + 16, len(lista))
    ip = bytearray(0xE00)
    for desde, texto in ((0x00, 'SEGA SEGASATURN '), (0x10, 'SEGA TP PUCHI   '), (0x20, 'T-00000   '), (0x2A, 'V1.000'),
                         (0x30, '20261212'), (0x38, 'CD-1/1  '), (0x40, regiones.ljust(10)), (0x50, 'J               '),
                         (0x60, 'PUCHIEMULATOR PRUEBA'.ljust(112))):
        ip[desde:desde + len(texto)] = texto.encode('ascii')
    ip += codigo + lista
    ip += bytes((-len(ip)) % 2048)
    assert len(ip) <= 16 * 2048, 'el IP no cabe en la zona de sistema'
    struct.pack_into('>IIIIII', ip, 0xE0, len(ip), 0, 0, 0, 0x06070000, 2048)
    raiz = _registro(b'\0', 18, 2048, True) + _registro(b'\1', 18, 2048, True) + _registro(b'0.BIN;1', 19, 2048, False)
    pvd = bytearray(2048)
    pvd[0:7] = b'\x01CD001\x01'
    pvd[8:40] = b' ' * 32
    pvd[40:72] = b'PRUEBA'.ljust(32)
    pvd[80:88] = _ambos(20, 4)
    pvd[120:124] = _ambos(1, 2)
    pvd[124:128] = _ambos(1, 2)
    pvd[128:132] = _ambos(2048, 2)
    pvd[156:190] = _registro(b'\0', 18, 2048, True)
    pvd[881] = 1
    fin = bytearray(2048)
    fin[0:7] = b'\xffCD001\x01'
    return bytes(ip) + bytes(16 * 2048 - len(ip)) + bytes(pvd) + bytes(fin) + raiz.ljust(2048, b'\0') + bytes(2048)


def saturn_bin(**carga) -> bytes:
    """El CD como imagen de 2352 bytes por sector (modo 1), como las copias en BIN y CUE, sin códigos de
    corrección, que el emulador no comprueba."""
    iso = saturn_iso(**carga)
    salida = bytearray()
    for lba in range(len(iso) // 2048):
        m, resto = divmod(lba + 150, 75 * 60)
        segundo, sector = divmod(resto, 75)
        salida += b'\0' + b'\xff' * 10 + b'\0'
        salida += bytes([_bcd(m), _bcd(segundo), _bcd(sector), 1])
        salida += iso[lba * 2048:(lba + 1) * 2048]
        salida += bytes(288)
    return bytes(salida)


def saturn_cue(bin_: str) -> str:
    return f'FILE "{bin_}" BINARY\r\n  TRACK 01 MODE1/2352\r\n    INDEX 01 00:00:00\r\n'


# Mega CD (v0.75.0). La BIOS de prueba (scripts/mcd_prueba.s, 68000, ensamblada con m68k-linux-gnu-as y
# enlazada en 0) es propia, sin nada de Sega: el núcleo la carga como la de la región del disco y no
# mira lo que lleva. El procesador principal pone en marcha al secundario; este pide al lector el índice
# del disco y lee la memoria interna de la consola (la partida). Azul si el disco tiene dos pistas
# (datos y música), magenta si no; rojo al arrancar si la partida tiene la marca y verde con A (y
# escribe la marca). El disco solo lleva la cabecera de los del Mega CD («SEGADISCSYSTEM») con el byte
# de la región, del que el núcleo saca la BIOS que carga (0x64, Europa; 0xA1, Japón; otro, Estados Unidos).
MCD_BIOS = bytes.fromhex(
    '00fffe0000000200000002b4000002b4000002b4000002b4000002b4000002b4'
    '000002b4000002b4000002b4000002b4000002b4000002b4000002b4000002b4'
    '000002b4000002b4000002b4000002b4000002b4000002b4000002b4000002b4'
    '000002b4000002b4000002b4000002b4000002b4000002b4000002b4000002b4'
    '000002b4000002b4000002b4000002b4000002b4000002b4000002b4000002b4'
    '000002b4000002b4000002b4000002b4000002b4000002b4000002b4000002b4'
    '000002b4000002b4000002b4000002b4000002b4000002b4000002b4000002b4'
    '000002b4000002b4000002b4000002b4000002b4000002b4000002b4000002b4'
    '53454741204d454741204452495645202843295055434820323032362e444543'
    '5055434849454d554c41544f522042494f532044452050525545424120202020'
    '202020202020202020202020202020205055434849454d554c41544f52204249'
    '4f53204445205052554542412020202020202020202020202020202020202020'
    '4252205052554542412d30302020200000000000000000000000000000000000'
    '0000000000000000000000000000000000000000000000000000000000000000'
    '0000000000000000000000000000000000000000000000000000000000000000'
    '0000000000000000000000000000000000000000000000000000000000000000'
    '46fc270041f900c0000443f900c0000030bc800430bc810430bc870020bcc000'
    '000032bc000033fc000000ff100045f900a12000157c00020001082a00010001'
    '6700fff8157c00000002157c0000000347fa006649f9000200003e3c005a28db'
    '51cffffc357c00000010157c000100014bf900a1000313fc004000a100091abc'
    '00004e714e71101572000800000466000004720135410010342a0020363900ff'
    '100067000004340320bcc000000032826000ffcc4e7300000008000000000100'
    '0000016a0000016a0000016a0000016a0000016a0000016a0000016a0000016a'
    '0000016a0000016a0000016a0000016a0000016a0000016a0000016a0000016a'
    '0000016a0000016a0000016a0000016a0000016a0000016a0000016a0000016a'
    '0000016a0000016a0000016a0000016a0000016a0000016a0000016a0000016a'
    '0000016a0000016a0000016a0000016a0000016a0000016a0000016a0000016a'
    '0000016a0000016a0000016a0000016a0000016a0000016a0000016a0000016a'
    '0000016a0000016a0000016a0000016a0000016a0000016a0000016a0000016a'
    '0000016a0000016a0000016a0000016a0000016a0000016a46fc27004bf900ff'
    '80003b7c020000423b7c000400443b7c000000463b7c000000483b7c0000004a'
    '162d003d383c0e000c03000267000006383c0e0e4df900fe00010c16005a6600'
    '0006383c000e302d001032044a406700000a1cbc005a323c00e03b4100206000'
    'ffe64e73'
)


def mcd_bios() -> bytes:
    return MCD_BIOS + bytes(0x20000 - len(MCD_BIOS))


def mcd_iso(region: int = 0x00, sectores: int = 32) -> bytes:
    """La pista de datos en sectores de 2048 bytes: la cabecera del disco en el primero y el resto a cero."""
    cab = bytearray(2048)
    for desde, texto in ((0x000, 'SEGADISCSYSTEM  '), (0x010, 'PUCHIPRUEBA'.ljust(11)), (0x020, 'PUCHIPRUEBA'.ljust(11)),
                         (0x100, 'SEGA MEGA DRIVE '), (0x110, '(C)PUCH 2026.DEC'), (0x120, 'PUCHIEMULATOR PRUEBA'.ljust(48)),
                         (0x150, 'PUCHIEMULATOR PRUEBA'.ljust(48)), (0x180, 'GM 00000000-00'), (0x1F0, {0x64: 'E', 0xA1: 'J'}.get(region, 'U'))):
        cab[desde:desde + len(texto)] = texto.encode('ascii')
    cab[0x20B] = region
    return bytes(cab) + bytes((sectores - 1) * 2048)


def mcd_bin(region: int = 0x00) -> bytes:
    """La pista de datos en bruto (2352 bytes por sector, modo 1), sin códigos de corrección."""
    iso = mcd_iso(region)
    salida = bytearray()
    for lba in range(len(iso) // 2048):
        m, resto = divmod(lba + 150, 75 * 60)
        segundo, sector = divmod(resto, 75)
        salida += b'\0' + b'\xff' * 10 + b'\0' + bytes([_bcd(m), _bcd(segundo), _bcd(sector), 1])
        salida += iso[lba * 2048:(lba + 1) * 2048] + bytes(288)
    return bytes(salida)


def mcd_musica() -> bytes:
    """La pista de música: un segundo (75 sectores) de un tono suave, en PCM de 16 bits estéreo."""
    import math
    muestras = 75 * 588
    return b''.join(struct.pack('<hh', v, v) for v in (int(1200 * math.sin(2 * math.pi * 440 * i / 44100)) for i in range(muestras)))


def mcd_cue(datos: str, musica: str) -> str:
    return (f'FILE "{datos}" BINARY\r\n  TRACK 01 MODE1/2352\r\n    INDEX 01 00:00:00\r\n'
            f'FILE "{musica}" BINARY\r\n  TRACK 02 AUDIO\r\n    INDEX 01 00:00:00\r\n')


# Neo Geo (v0.53.0). FinalBurn Neo reconoce el juego por el nombre del ZIP y el de sus ficheros, y
# exige la BIOS (neogeo.zip). Con su opción de romsets modificados (carpeta fbneo/patched del sistema)
# no mira el contenido, solo los nombres y los tamaños: la BIOS y el juego de prueba llevan código
# propio. Toda la prueba está en la BIOS (68000, ensamblada a mano): pinta el fondo de azul, o de rojo
# si la tarjeta de memoria ya tiene la marca 0x5A; con A, de verde, y escribe la marca en la tarjeta.
# El juego (los nombres y tamaños de un romset casero de demostración que trae FinalBurn Neo) va a ceros.
NEOGEO_JUEGO = 'beast'
NEOGEO_FICHEROS_JUEGO = [('2002-p1.bin', 0x80000), ('2002-s1.bin', 0x20000), ('2002-c1.bin', 0x80000),
                         ('2002-c2.bin', 0x80000), ('nnp-m1.rom', 0x10000), ('nnp-v1.rom', 0x80000)]


def _neogeo_codigo() -> bytes:
    """Código de la BIOS de prueba en 0xC00800, en el orden de bytes del 68000 (big endian)."""
    p: list = [
        ('w', 0x46FC), ('w', 0x2700),                       # move.w #$2700,sr        sin interrupciones
        ('w', 0x1039), ('l', 0x00800001),                   # move.b ($800001).l,d0   tarjeta de memoria
        ('w', 0x0C00), ('w', 0x005A),                       # cmpi.b #$5A,d0
        ('b', 0x66, 'azul'),                                # bne.s  azul
        ('w', 0x3E3C), ('w', 0x0F00),                       # move.w #$0F00,d7        rojo
        ('b', 0x60, 'bucle'),                               # bra.s  bucle
        'azul',
        ('w', 0x3E3C), ('w', 0x000F),                       # move.w #$000F,d7        azul
        'bucle',
        # El color va por la memoria (v0.84.0), para comprobar los trucos
        ('w', 0x33C7), ('l', 0x00100000),                   # move.w d7,($100000).l
        'vuelta',
        ('w', 0x13C0), ('l', 0x00300001),                   # move.b d0,($300001).l   perro guardián
        ('w', 0x1039), ('l', 0x00300000),                   # move.b ($300000).l,d0   mando 1 (a 0 = pulsado)
        ('w', 0x0800), ('w', 0x0004),                       # btst   #4,d0            A
        ('b', 0x66, 'sin_a'),                               # bne.s  sin_a
        ('w', 0x13FC), ('w', 0x005A), ('l', 0x00800001),    # move.b #$5A,($800001).l marca en la tarjeta
        ('w', 0x33FC), ('w', 0x00F0), ('l', 0x00401FFE),    # move.w #$00F0,($401FFE).l  fondo verde
        ('b', 0x60, 'vuelta'),                              # bra.s  vuelta
        'sin_a',
        ('w', 0x33F9), ('l', 0x00100000), ('l', 0x00401FFE),  # move.w ($100000).l,($401FFE).l
        ('b', 0x60, 'vuelta'),                              # bra.s  vuelta
        'rte',
        ('w', 0x4E73),                                      # rte
    ]
    etiquetas = {}
    pos = 0
    for x in p:
        if isinstance(x, str):
            etiquetas[x] = pos
        else:
            pos += {'w': 2, 'l': 4, 'b': 2}[x[0]]
    salida = bytearray()
    for x in p:
        if isinstance(x, str):
            continue
        if x[0] == 'w':
            salida += x[1].to_bytes(2, 'big')
        elif x[0] == 'l':
            salida += x[1].to_bytes(4, 'big')
        else:
            desp = etiquetas[x[2]] - (len(salida) + 2)
            salida += bytes([x[1], desp & 0xFF])
    return bytes(salida), 0x800 + etiquetas['rte']


def neogeo_bios_68k() -> bytes:
    """BIOS de 128 KB: vectores (pila y arranque en 0xC00800, el resto a un RTE) y el código."""
    codigo, rte = _neogeo_codigo()
    rom = bytearray(0x20000)
    rom[0:4] = (0x0010F300).to_bytes(4, 'big')
    rom[4:8] = (0x00C00800).to_bytes(4, 'big')
    for v in range(2, 256):
        rom[v * 4:v * 4 + 4] = (0x00C00000 + rte).to_bytes(4, 'big')
    rom[0x800:0x800 + len(codigo)] = codigo
    # Los programas del 68000 de la Neo Geo van con los bytes de cada palabra cambiados de orden
    for i in range(0, len(rom), 2):
        rom[i], rom[i + 1] = rom[i + 1], rom[i]
    return bytes(rom)


def neogeo_bios_zip() -> bytes:
    import io
    z80 = bytearray(0x20000)
    z80[0:2] = bytes([0x18, 0xFE])  # jr $: el procesador de sonido se queda quieto
    datos = io.BytesIO()
    with zipfile.ZipFile(datos, 'w', zipfile.ZIP_DEFLATED) as z:
        # La misma BIOS de prueba para la recreativa (sp-s3.sp1) y la consola de casa (neo-epo.bin)
        z.writestr('sp-s3.sp1', neogeo_bios_68k())
        z.writestr('neo-epo.bin', neogeo_bios_68k())
        z.writestr('sm1.sm1', bytes(z80))
        z.writestr('sfix.sfix', bytes(0x20000))
    return datos.getvalue()


def neogeo_juego_zip() -> bytes:
    import io
    datos = io.BytesIO()
    with zipfile.ZipFile(datos, 'w', zipfile.ZIP_DEFLATED) as z:
        for nombre, tam in NEOGEO_FICHEROS_JUEGO:
            z.writestr(nombre, bytes(tam))
    return datos.getvalue()


# PlayStation 2 (v0.57.0, en pruebas). Disco DVD propio en ISO 9660 con SYSTEM.CNF y un programa del EE
# (MIPS, ensamblado aquí) que pone el modo de vídeo (SetGsCrt), los registros de la GS (PMODE, SMODE2,
# DISPFB1 y DISPLAY1) y, en cada vblank (CSR, VSINT), manda por DMA a la GIF un paquete que pinta el
# fondo, cuyo color cambia con cada imagen, y un cuadrado verde en el centro. Sube un contador en
# 0x00200000. Sin código ni datos de Sony: la BIOS la imita Play!.
_R = {'zero': 0, 'v0': 2, 'v1': 3, 'a0': 4, 'a1': 5, 'a2': 6, 'a3': 7, 't0': 8, 't1': 9, 't2': 10, 't3': 11, 't4': 12, 't5': 13, 't6': 14, 't7': 15, 's0': 16, 's1': 17, 's2': 18,
      's3': 19, 's4': 20, 's5': 21, 's6': 22, 'ra': 31}
PS2_BASE = 0x00100000
PS2_PAQUETE = 0x00101000


def _mips(programa: list) -> bytes:
    """Ensamblador mínimo de MIPS (las pocas instrucciones del programa de prueba), con etiquetas."""
    etiquetas, pc = {}, PS2_BASE
    for ins in programa:
        if isinstance(ins, str) and ins.endswith(':'):
            etiquetas[ins[:-1]] = pc
        else:
            pc += 4
    salida, pc = bytearray(), PS2_BASE

    def i_(op, rs, rt, imm):
        return op << 26 | _R[rs] << 21 | _R[rt] << 16 | (imm & 0xFFFF)
    for ins in programa:
        if isinstance(ins, str):
            continue
        op, *a = ins
        if op == 'nop':
            w = 0
        elif op == 'syscall':
            w = 0x0C
        elif op == 'addu':
            w = _R[a[1]] << 21 | _R[a[2]] << 16 | _R[a[0]] << 11 | 0x21
        elif op == 'srl':
            w = _R[a[1]] << 16 | _R[a[0]] << 11 | a[2] << 6 | 0x02
        elif op == 'lui':
            w = i_(15, 'zero', a[0], a[1])
        elif op in ('ori', 'andi', 'addiu'):
            w = i_({'ori': 13, 'andi': 12, 'addiu': 9}[op], a[1], a[0], a[2])
        elif op in ('sw', 'lw'):
            w = i_(43 if op == 'sw' else 35, a[2], a[0], a[1])
        elif op in ('beq', 'bne', 'beql'):
            w = i_({'beq': 4, 'bne': 5, 'beql': 20}[op], a[0], a[1], (etiquetas[a[2]] - (pc + 4)) >> 2)
        elif op in ('j', 'jal'):
            destino = a[0] if isinstance(a[0], int) else etiquetas[a[0]]
            w = (2 if op == 'j' else 3) << 26 | (destino >> 2) & 0x3FFFFFF
        elif op == 'jr':
            w = _R[a[0]] << 21 | 0x08
        elif op == '.word':
            w = a[0]
        else:
            raise ValueError(op)
        salida += struct.pack('<I', w)
        pc += 4
    return bytes(salida)


def _li(reg: str, valor: int) -> list:
    return [('lui', reg, valor >> 16), ('ori', reg, reg, valor & 0xFFFF)]


# Paquete de la GIF (modo PACKED, un registro por cuádruple palabra con A+D): (registro, valor de 64 bits)
PS2_FONDO = 7  # posición del RGBAQ del fondo en la lista: su color cambia en cada imagen
PS2_GIF = [
    (0x4C, 10 << 16),                              # FRAME_1: 640 de ancho, 32 bits
    (0x4E, 140 | 1 << 32),                         # ZBUF_1: detrás de la imagen (página 140), sin escribirla
    (0x18, 0),                                     # XYOFFSET_1
    (0x40, 639 << 16 | (447 << 16) << 32),         # SCISSOR_1: 640 x 448
    (0x47, 0x30000),                               # TEST_1: profundidad siempre
    (0x1A, 1),                                     # PRMODECONT
    (0x00, 6),                                     # PRIM: sprite
    (0x01, 0x80800020 | 0x3F800000 << 32),         # RGBAQ del fondo
    (0x05, 0),                                     # XYZ2 (0, 0)
    (0x05, (448 << 4) << 16 | 640 << 4),           # XYZ2 (640, 448)
    (0x01, 0x8000FF00 | 0x3F800000 << 32),         # RGBAQ: verde
    (0x05, (144 << 4) << 16 | 240 << 4),           # XYZ2 (240, 144)
    (0x05, (304 << 4) << 16 | 400 << 4),           # XYZ2 (400, 304)
]


def _ps2_carga(dibujos: int) -> list:
    """Muchos sprites pequeños en rejilla, cada uno con un cambio de TEST_1 delante (como los cambios de
    estado de un juego, que obligan a la GS a dibujarlos por separado), encima del fondo y debajo del
    cuadrado verde."""
    lista = []
    for i in range(dibujos):
        x, y = (i % 50) * 12 + 10, (i // 50) % 36 * 12 + 10
        lista += [
            (0x47, 0x30000 | (i & 1)),                                  # TEST_1 (alterna la prueba de alfa)
            (0x01, 0x80000000 | (i * 37 & 0xFF) << 8 | (i * 91 & 0xFF) | 0x3F800000 << 32),
            (0x05, (y << 4) << 16 | x << 4),
            (0x05, ((y + 10) << 4) << 16 | (x + 10) << 4),
        ]
    return lista


# Texturas (v0.58.2): 8 texturas de 128 x 64 en 8 bits con paleta, detrás de la imagen y de la profundidad
# (bloques de 256 bytes desde el 8960), y sus 8 paletas de 16 x 16 colores de 32 bits
PS2_TEXTURAS = 8
PS2_BLOQUE_TEXTURAS = 8960


def _ps2_ad(lista: list, eop: bool = False) -> bytes:
    """Escrituras A+D en modo PACKED. Una cabecera de la GIF admite como mucho 32.767 (NLOOP, 15 bits):
    las listas largas van en varias, y solo la última lleva EOP."""
    paquete = b''
    trozos = [lista[i:i + 32000] for i in range(0, len(lista), 32000)] or [[]]
    for n, trozo in enumerate(trozos):
        ultimo = eop and n == len(trozos) - 1
        paquete += struct.pack('<QQ', len(trozo) | (1 << 15 if ultimo else 0) | 1 << 60, 0xE)
        for registro, valor in trozo:
            paquete += struct.pack('<QQ', valor, registro)
    return paquete


def _ps2_imagen(datos: bytes, bloque: int, ancho: int, alto: int, psm: int, eop: bool) -> bytes:
    """Transferencia a la memoria de la GS: BITBLTBUF, TRXPOS, TRXREG, TRXDIR y los datos en modo IMAGE."""
    cabecera = _ps2_ad([(0x50, (bloque << 32) | (max(ancho // 64, 1) << 48) | (psm << 56)), (0x51, 0),
                        (0x52, ancho | alto << 32), (0x53, 0)])
    cuadruples = len(datos) // 16
    return cabecera + struct.pack('<QQ', cuadruples | (1 << 15 if eop else 0) | 2 << 58, 0) + datos


def _ps2_imagen4(datos: bytes, bloque: int, ancho: int, alto: int) -> bytes:
    """Lo mismo con índices de 4 bits (PSMT4), dos en cada byte"""
    cabecera = _ps2_ad([(0x50, bloque << 32 | ancho // 64 << 48 | 0x14 << 56), (0x51, 0), (0x52, ancho | alto << 32), (0x53, 0)])
    return cabecera + struct.pack('<QQ', len(datos) // 16 | 2 << 58, 0) + datos


def _ps2_subida() -> bytes:
    paquete = b''
    for t in range(PS2_TEXTURAS):
        textura = bytes((x * 2 + y + t * 31) & 0xFF for y in range(64) for x in range(128))
        paquete += _ps2_imagen(textura, PS2_BLOQUE_TEXTURAS + t * 32, 128, 64, 0x13, False)
    for t in range(PS2_TEXTURAS):
        paleta = b''.join(struct.pack('<I', 0x80000000 | ((i * (t + 1)) & 0xFF) << 16 | (255 - i) << 8 | (i * 3 & 0xFF))
                          for i in range(256))
        paquete += _ps2_imagen(paleta, PS2_BLOQUE_TEXTURAS + PS2_TEXTURAS * 32 + t * 4, 16, 16, 0x00, t == PS2_TEXTURAS - 1)
    return paquete


def _ps2_texturizados(lotes: int) -> list:
    """Lotes de tiras de triángulos con textura (UV), cada uno con otra textura y paleta (TEX0), como un
    juego en 3D: cada cambio de textura obliga a la GS a dibujar aparte."""
    lista = []
    for i in range(lotes):
        t = i % PS2_TEXTURAS
        tex0 = ((PS2_BLOQUE_TEXTURAS + t * 32) | 2 << 14 | 0x13 << 20 | 7 << 26 | 6 << 30 | 1 << 34
                | (PS2_BLOQUE_TEXTURAS + PS2_TEXTURAS * 32 + t * 4) << 37 | 1 << 61)
        lista += [(0x06, tex0), (0x00, 4 | 1 << 3 | 1 << 4 | 1 << 8)]   # TEX0_1 y PRIM: tira, Gouraud, textura, UV
        x0, y0 = (i % 40) * 15 + 10, (i // 40) % 28 * 15 + 10
        for v in range(12):
            x, y = x0 + (v // 2) * 2, y0 + (v % 2) * 12
            lista += [(0x01, 0x80808080 | 0x3F800000 << 32), (0x03, ((v * 16) << 4) | ((v % 2) * 60 << 4) << 16),
                      (0x05, (y << 4) << 16 | x << 4)]
    return lista


# Código reescrito (v0.58.3): una función en 0x00180000 que devuelve 1, 2 o 3 según la versión. El programa
# la escribe, la llama (Play! la traduce), la reescribe con el procesador y la llama, y la reescribe por DMA
# desde la memoria rápida (scratchpad) y la llama. Si Play! ejecuta la traducción vieja en alguna de las dos,
# el cuadrado del centro sale rojo en lugar de verde
PS2_FUNCION = 0x00180000
PS2_VERDE = 10  # posición del RGBAQ del cuadrado verde en PS2_GIF


def _ps2_funcion(valor: int) -> list:
    return [0x24020000 | valor, 0x03E00008, 0, 0]  # addiu v0, zero, valor; jr ra; nop; nop


def _ps2_codigo_reescrito() -> list:
    rojo = PS2_PAQUETE + 16 * (1 + PS2_VERDE)
    programa = [*_li('s3', PS2_FUNCION)]
    for i, w in enumerate(_ps2_funcion(1)):
        programa += [*_li('t1', w), ('sw', 't1', i * 4, 's3')]
    programa += [('jal', PS2_FUNCION), ('nop',)]
    # Con el procesador: solo cambia la primera instrucción (la página ya tiene código traducido)
    programa += [*_li('t1', _ps2_funcion(2)[0]), ('sw', 't1', 0, 's3'), ('jal', PS2_FUNCION), ('nop',),
                 ('addu', 's4', 'v0', 'zero')]
    # Por DMA: la versión 3 en la memoria rápida (0x70000000) y el canal 8 la lleva a 0x00180000
    programa += [('lui', 't0', 0x7000)]
    for i, w in enumerate(_ps2_funcion(3)):
        programa += [*_li('t1', w), ('sw', 't1', i * 4, 't0')]
    programa += [
        *_li('t0', 0x1000D000), ('sw', 's3', 0x10, 't0'), ('sw', 'zero', 0x80, 't0'),     # D8_MADR y D8_SADR
        ('addiu', 't1', 'zero', 1), ('sw', 't1', 0x20, 't0'),                                # D8_QWC
        ('addiu', 't1', 'zero', 0x100), ('sw', 't1', 0x00, 't0'),                            # D8_CHCR: en marcha
        'spr:', ('lw', 't1', 0x00, 't0'), ('andi', 't1', 't1', 0x100), ('bne', 't1', 'zero', 'spr'), ('nop',),
        ('jal', PS2_FUNCION), ('nop',),
        ('addiu', 't2', 'zero', 2), ('bne', 's4', 't2', 'fallo'), ('nop',),
        ('addiu', 't2', 'zero', 3), ('bne', 'v0', 't2', 'fallo'), ('nop',),
        ('j', 'sigue'), ('nop',),
        'fallo:', *_li('t0', rojo), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'sigue:',
    ]
    return programa


# Código ya juntado en un lote que se reescribe (v0.62.0): la función de 0x00180000 (versión 1) se llama 100
# veces en cada imagen, así que entra en un lote de código en las primeras imágenes y los bloques que la llaman
# saltan a ella sin volver al bucle de Play!. A las 900 imágenes (15 s) se reescribe con el procesador
# (versión 2) y a las 960 por DMA (versión 3). Si se ejecutara la traducción vieja que está en el lote, el
# cuadrado del centro saldría rojo
PS2_LOTE_CPU = 900
PS2_LOTE_DMA = 960


def _ps2_lote_preparar() -> list:
    programa = [*_li('s3', PS2_FUNCION), ('addiu', 's6', 'zero', 1)]
    for i, w in enumerate(_ps2_funcion(1)):
        programa += [*_li('t1', w), ('sw', 't1', i * 4, 's3')]
    return programa


def _ps2_lote_en_bucle() -> list:
    rojo = PS2_PAQUETE + 16 * (1 + PS2_VERDE)
    dma = [('lui', 't0', 0x7000)]
    for i, w in enumerate(_ps2_funcion(3)):
        dma += [*_li('t1', w), ('sw', 't1', i * 4, 't0')]
    return [
        *_li('t2', PS2_LOTE_CPU), ('bne', 's0', 't2', 'lote_no_cpu'), ('nop',),
        *_li('t1', _ps2_funcion(2)[0]), ('sw', 't1', 0, 's3'), ('addiu', 's6', 'zero', 2),
        'lote_no_cpu:',
        *_li('t2', PS2_LOTE_DMA), ('bne', 's0', 't2', 'lote_no_dma'), ('nop',),
        *dma,
        *_li('t0', 0x1000D000), ('sw', 's3', 0x10, 't0'), ('sw', 'zero', 0x80, 't0'),       # D8_MADR y D8_SADR
        ('addiu', 't1', 'zero', 1), ('sw', 't1', 0x20, 't0'),                                  # D8_QWC
        ('addiu', 't1', 'zero', 0x100), ('sw', 't1', 0x00, 't0'),                              # D8_CHCR
        'lote_spr:', ('lw', 't1', 0x00, 't0'), ('andi', 't1', 't1', 0x100), ('bne', 't1', 'zero', 'lote_spr'), ('nop',),
        ('addiu', 's6', 'zero', 3),
        'lote_no_dma:',
        ('addiu', 's5', 'zero', 100),
        'lote_llamada:',
        ('jal', PS2_FUNCION), ('nop',),
        ('bne', 'v0', 's6', 'lote_mal'), ('nop',),
        ('addiu', 's5', 's5', -1), ('bne', 's5', 'zero', 'lote_llamada'), ('nop',),
        ('j', 'lote_bien'), ('nop',),
        'lote_mal:', *_li('t0', rojo), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'lote_bien:',
    ]


# Redondeo hacia cero (v0.59.2): la PS2 redondea hacia cero en la FPU y en las unidades vectoriales,
# y WebAssembly solo al más cercano. Cada cuenta da un resultado distinto con cada modo; si alguna
# sale como al más cercano, el cuadrado del centro se pinta de rojo.
PS2_DATOS = 0x00190000


def _fpu(funcion: int, fd: int, fs: int, ft: int) -> tuple:
    return ('.word', 0x11 << 26 | 0x10 << 21 | ft << 16 | fs << 11 | fd << 6 | funcion)


def _vu(funcion: int, fd: int, fs: int, ft: int) -> tuple:
    # VADD (0x28) y VMUL (0x2A) del VU0 en modo macro, con las cuatro componentes
    return ('.word', 0x12 << 26 | 1 << 25 | 0xF << 21 | ft << 16 | fs << 11 | fd << 6 | funcion)


def _cop_mem(opcode: int, reg: int, desp: int) -> tuple:
    # lwc1 (0x31), swc1 (0x39), lqc2 (0x36) y sqc2 (0x3E) con la base en s3
    return ('.word', opcode << 26 | _R['s3'] << 21 | reg << 16 | desp)


PS2_REDONDEO = [
    # (desplazamiento del resultado, lo que da hacia cero, lo que daría al más cercano)
    (0x40, 0x3EAAAAAA, 0x3EAAAAAB),  # 1 / 3
    (0x44, 0x3F800000, 0x3F800001),  # 1 + 3·2^-25
    (0x48, 0x3FE38E39, 0x3FE38E3A),  # 1,3333334 · 1,3333334
    (0x4C, 0x400F1BBC, 0x400F1BBD),  # raíz de 5
    (0xA0, 0x3F800000, 0x3F800001),  # vectores: x de 1 + 3·2^-25
    (0xA4, 0x3FE38E39, 0x3FE38E3A),  # y de 1,3333334 · 1,3333334 (con VMUL)
    (0xA8, 0x3F800000, 0x3F800001),  # z (mitad alta)
    (0xAC, 0x3F800000, 0x3F800001),  # w (mitad alta)
]


# Lo mismo con un microprograma del VU0 (v0.59.4): las mismas sumas y productos de vectores que en modo
# macro, pero en el código de las unidades vectoriales, que es el de la VU1. Play! lo ejecuta entero al
# llamarlo (VCALLMS). Cada instrucción del VU son dos palabras: la de abajo y la de arriba.
PS2_VU_NOP = (0x8000033C, 0x000002FF)


def _ps2_redondeo_micro(rojo: int) -> list:
    micro = [
        (PS2_VU_NOP[0], 0xF << 21 | 2 << 16 | 1 << 11 | 3 << 6 | 0x28),            # ADD.xyzw vf3, vf1, vf2
        (PS2_VU_NOP[0], 1 << 30 | 0xF << 21 | 2 << 16 | 1 << 11 | 4 << 6 | 0x2A),  # MUL.xyzw vf4, vf1, vf2 y fin
        PS2_VU_NOP,
    ]
    programa = [('lui', 't0', 0x1100)]
    for i, (abajo, arriba) in enumerate(micro):
        programa += [*_li('t1', abajo), ('sw', 't1', i * 8, 't0'), *_li('t1', arriba), ('sw', 't1', i * 8 + 4, 't0')]
    programa += [
        _cop_mem(0x36, 1, 0x80), _cop_mem(0x36, 2, 0x90),
        ('.word', 0x12 << 26 | 1 << 25 | 0x38),                                     # VCALLMS 0
        'micro:', ('.word', 0x12 << 26 | 0x02 << 21 | _R['t1'] << 16 | 29 << 11),   # CFC2 t1, VPU-STAT
        ('andi', 't1', 't1', 1), ('bne', 't1', 'zero', 'micro'), ('nop',),
        _cop_mem(0x3E, 3, 0xA0), _cop_mem(0x3E, 4, 0xB0),
        ('lw', 't1', 0xB4, 's3'), ('sw', 't1', 0xA4, 's3'),
    ]
    for desp, hacia_cero, _ in PS2_REDONDEO[4:]:
        programa += [('lw', 't1', desp, 's3'), *_li('t2', hacia_cero), ('bne', 't1', 't2', 'redondeo_mal'), ('nop',)]
    programa += [
        ('j', 'redondeo_bien'), ('nop',),
        'redondeo_mal:', *_li('t0', rojo), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'redondeo_bien:',
    ]
    return programa


def _ps2_redondeo(vu: bool = False) -> list:
    rojo = PS2_PAQUETE + 16 * (1 + PS2_VERDE)
    datos = {
        0x00: 0x3F800000, 0x04: 0x40400000, 0x08: 0x33C00000, 0x0C: 0x3FAAAAAB, 0x10: 0x40A00000,
        # Vectores: vf1 = (1, 1,3333334, 1, 1) y vf2 = (3·2^-25, 1,3333334, 3·2^-25, 3·2^-25)
        0x80: 0x3F800000, 0x84: 0x3FAAAAAB, 0x88: 0x3F800000, 0x8C: 0x3F800000,
        0x90: 0x33C00000, 0x94: 0x3FAAAAAB, 0x98: 0x33C00000, 0x9C: 0x33C00000,
    }
    programa = [*_li('s3', PS2_DATOS)]
    for desp, valor in datos.items():
        programa += [*_li('t1', valor), ('sw', 't1', desp, 's3')]
    if vu:
        return programa + _ps2_redondeo_micro(rojo)
    programa += [
        _cop_mem(0x31, 1, 0x00), _cop_mem(0x31, 2, 0x04), _fpu(0x03, 3, 1, 2), _cop_mem(0x39, 3, 0x40),
        _cop_mem(0x31, 4, 0x08), _fpu(0x00, 5, 1, 4), _cop_mem(0x39, 5, 0x44),
        _cop_mem(0x31, 6, 0x0C), _fpu(0x02, 7, 6, 6), _cop_mem(0x39, 7, 0x48),
        _cop_mem(0x31, 8, 0x10), _fpu(0x04, 9, 0, 8), _cop_mem(0x39, 9, 0x4C),       # sqrt.s usa ft
        _cop_mem(0x36, 1, 0x80), _cop_mem(0x36, 2, 0x90),
        _vu(0x28, 3, 1, 2), _vu(0x2A, 4, 1, 2), ('nop',),
        _cop_mem(0x3E, 3, 0xA0), _cop_mem(0x3E, 4, 0xB0),
        # La y del producto va a la y de la suma (0xA4), que en la suma no se comprueba
        ('lw', 't1', 0xB4, 's3'), ('sw', 't1', 0xA4, 's3'),
    ]
    for desp, hacia_cero, _ in PS2_REDONDEO:
        programa += [('lw', 't1', desp, 's3'), *_li('t2', hacia_cero), ('bne', 't1', 't2', 'redondeo_mal'), ('nop',)]
    programa += [
        ('j', 'redondeo_bien'), ('nop',),
        'redondeo_mal:', *_li('t0', rojo), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'redondeo_bien:',
    ]
    return programa


# Lo dibujado usado como textura (v0.60.0): una zona aparte de 128 x 64 en la página 200, detrás de la imagen
# (páginas 0 a 139) y de la profundidad, y antes de las texturas (página 280)
PS2_PAGINA_DIBUJADO = 200


def _ps2_dibujado() -> list:
    """Pinta de verde una zona aparte de 128 de ancho y la usa como textura con 256 de ancho de buffer para
    el cuadrado del centro. Play! no la reconoce como lo dibujado (otro ancho) y lee la textura de la memoria
    de la GS, que la tarjeta gráfica no actualiza: sin copiar lo dibujado, el cuadrado sale negro. Las
    primeras páginas de la textura con ese ancho son las mismas que las de la zona, así que la consola
    pintaría verde."""
    p = PS2_PAGINA_DIBUJADO
    zona = [
        (0x4C, p | 2 << 16),                           # FRAME_1: la zona, 128 de ancho, 32 bits
        (0x40, 127 << 16 | (63 << 16) << 32),          # SCISSOR_1: 128 x 64
        (0x01, 0x8000FF00 | 0x3F800000 << 32),         # RGBAQ: verde
        (0x05, 0),                                     # XYZ2 (0, 0)
        (0x05, (64 << 4) << 16 | 128 << 4),            # XYZ2 (128, 64)
        PS2_GIF[0], PS2_GIF[3],                        # vuelta a la imagen: FRAME_1 y SCISSOR_1
    ]
    tex0 = p * 32 | 4 << 14 | 8 << 26 | 6 << 30 | 1 << 34 | 1 << 35   # 256 de ancho, 32 bits, 256 x 64, calco
    cuadrado = [
        (0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 8),     # TEX0_1 y PRIM: sprite con textura y coordenadas UV
        (0x01, 0x80808080 | 0x3F800000 << 32),
        (0x03, 0), (0x05, (144 << 4) << 16 | 240 << 4),
        (0x03, (64 << 4) | (32 << 4) << 16), (0x05, (304 << 4) << 16 | 400 << 4),
    ]
    return PS2_GIF[:10] + zona + cuadrado


def _ps2_pantalla() -> list:
    """Como Beyond Good & Evil (v0.76.0), tres cosas que Play! no hacía en WebGL:
    - la imagen da la vuelta al final de la memoria: dibuja en un búfer que empieza 32 filas antes del final (página
      0x1F6, 0x3EC000), con el recorte desde la fila 32, que es la dirección 0, y la pantalla enseña la página 0.
      Play! enseñaba un búfer nuevo leído de la memoria, en negro;
    - borra la profundidad pintando un color en su memoria (página 140) con mezcla y sombreado, y dibuja todo con
      la prueba «mayor o igual». Play! solo lo reconocía sin mezcla ni sombreado, y en WebGL la profundidad empieza
      al fondo: ningún dibujo pasaba, pantalla negra;
    - copia al centro, como textura, un trozo verde de la misma imagen en la que dibuja (el desenfoque del juego).
      WebGL no hace un dibujo que lee el framebuffer en el que dibuja: quedaba el fondo.
    Con los tres arreglos, el centro, verde."""
    fila = lambda y: (y + 32) << 4 << 16
    tex0 = 0x3EC0 | 10 << 14 | 10 << 26 | 10 << 30 | 1 << 34 | 1 << 35   # el mismo búfer, 1024 x 1024, calco
    return [
        (0x4C, 0x1F6 | 10 << 16),                      # FRAME_1: 0x3EC000, 640 de ancho, 32 bits
        (0x4E, 140 | 1 << 32),                         # ZBUF_1: página 140, sin escribirla todavía
        (0x18, 0),                                     # XYOFFSET_1
        (0x40, 639 << 16 | (32 | 479 << 16) << 32),    # SCISSOR_1: filas 32 a 479 (la 32 es la dirección 0)
        (0x47, 0x30000),                               # TEST_1: siempre
        (0x1A, 1),                                     # PRMODECONT
        (0x00, 6),                                     # PRIM: sprite
        PS2_GIF[7],                                    # RGBAQ del fondo (cambia en cada imagen): se pinta después
        # Borrado de la profundidad como lo hace el juego: la página 140 como imagen, un sprite negro con sombreado,
        # coordenadas UV y mezcla (ALPHA_1 0x29 con FIX 0: deja el color del sprite)
        (0x4C, 140 | 10 << 16), (0x42, 0x29), (0x00, 6 | 1 << 3 | 1 << 6 | 1 << 8),
        (0x01, 0x3F800000 << 32),
        (0x05, fila(0)), (0x05, fila(448) | 640 << 4),
        # Vuelta a la imagen, escribiendo la profundidad y con la prueba «mayor o igual» (Z 0 pasa sobre 0)
        (0x4C, 0x1F6 | 10 << 16), (0x4E, 140), (0x47, 0x50000), (0x00, 6),
        (0x01, 0x80802080 | 0x3F800000 << 32),         # el fondo, aquí de color fijo
        (0x05, fila(0)),                               # XYZ2 (0, 32)
        (0x05, fila(448) | 640 << 4),                  # XYZ2 (640, 480)
        (0x01, 0x8000FF00 | 0x3F800000 << 32),         # RGBAQ: verde
        (0x05, fila(16) | 16 << 4),                    # un cuadro de 64 x 64 arriba a la izquierda
        (0x05, fila(80) | 80 << 4),
        (0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 8),     # TEX0_1 y PRIM: sprite con textura y coordenadas UV
        (0x01, 0x80808080 | 0x3F800000 << 32),
        (0x03, 24 << 4 | (48 + 8) << 4 << 16), (0x05, fila(144) | 240 << 4),
        (0x03, 72 << 4 | (112 - 8) << 4 << 16), (0x05, fila(304) | 400 << 4),
    ]


def _ps2_recorte() -> list:
    """Recorte de una textura que es lo dibujado (v0.63.0): pinta una zona aparte de 128 x 128 de verde con las
    filas 120 a 126 en rojo, y la usa como textura de 128 x 128 con CLAMP para el cuadrado del centro, leyendo
    filas de más abajo (de la 200 a la 300). La consola recorta a la última fila, la 127: verde. Play! guarda
    lo dibujado en una textura de 1024 filas y truncaba el límite (127 · 128 / 1024 = 15,875, 15): leía la
    fila 120, roja. Es lo que estiraba la sombra de Rayman 2 en una raya y las rayas del haz de Kingdom Hearts."""
    p = PS2_PAGINA_DIBUJADO
    zona = [
        (0x4C, p | 2 << 16),                           # FRAME_1: la zona, 128 de ancho, 32 bits
        (0x40, 127 << 16 | (127 << 16) << 32),         # SCISSOR_1: 128 x 128
        (0x01, 0x8000FF00 | 0x3F800000 << 32),         # RGBAQ: verde
        (0x05, 0),                                     # XYZ2 (0, 0)
        (0x05, (128 << 4) << 16 | 128 << 4),           # XYZ2 (128, 128)
        (0x01, 0x800000FF | 0x3F800000 << 32),         # RGBAQ: rojo
        (0x05, (120 << 4) << 16),                      # XYZ2 (0, 120)
        (0x05, (127 << 4) << 16 | 128 << 4),           # XYZ2 (128, 127): filas 120 a 126
        PS2_GIF[0], PS2_GIF[3],                        # vuelta a la imagen: FRAME_1 y SCISSOR_1
    ]
    tex0 = p * 32 | 2 << 14 | 7 << 26 | 7 << 30 | 1 << 34 | 1 << 35   # 128 de ancho, 32 bits, 128 x 128, calco
    cuadrado = [
        (0x06, tex0), (0x08, 1 | 1 << 2),              # TEX0_1 y CLAMP_1: CLAMP en las dos direcciones
        (0x00, 6 | 1 << 4 | 1 << 8),                   # PRIM: sprite con textura y coordenadas UV
        (0x01, 0x80808080 | 0x3F800000 << 32),
        (0x03, (200 << 4) << 16), (0x05, (144 << 4) << 16 | 240 << 4),
        (0x03, 128 << 4 | (300 << 4) << 16), (0x05, (304 << 4) << 16 | 400 << 4),
    ]
    return PS2_GIF[:10] + zona + cuadrado


def _ps2_llamadas() -> list:
    """Llamadas al sistema seguidas (v0.64.0), como el bucle de Los Simpson: 200 GetThreadId (0x2F) por imagen.
    Play! sigue tras cada una sin volver a su bucle principal; el cuadrado sigue verde y el registro las cuenta."""
    return [
        ('addiu', 's6', 'zero', 200),
        'llamada:',
        ('addiu', 'v1', 'zero', 0x2F), ('syscall',), ('nop',),
        ('addiu', 's6', 's6', -1), ('bne', 's6', 'zero', 'llamada'), ('nop',),
        # Los ajustes de la consola (GetOsdConfigParam, 0x4B), en español (v0.167.0): con otro idioma, el cuadrado sale rojo
        *_li('s6', PS2_EN_LINEA_DATOS), ('addu', 'a0', 's6', 'zero'), ('addiu', 'v1', 'zero', 0x4B), ('syscall',), ('nop',),
        ('lw', 't1', 0, 's6'), ('srl', 't1', 't1', 16), ('andi', 't1', 't1', 0x1F), ('addiu', 't2', 'zero', 3), ('beq', 't1', 't2', 'espanol'), ('nop',),
        *_li('t1', PS2_PAQUETE + 16 * (1 + PS2_VERDE)), *_li('t2', 0x800000FF), ('sw', 't2', 0, 't1'),
        'espanol:',
    ]


# Funciones minúsculas en línea (v0.72.0): una que borra 16 bytes («sq zero», como la más usada de Manhunt 2) y
# otra que copia 8 (como la de Los Simpson), llamadas muchas veces en cada imagen y con el resultado comprobado.
# Play! las traduce dentro del bloque que las llama. A las 300 imágenes, la de copiar se reescribe (el segundo
# lw lee la primera palabra): si se siguiera usando la traducción vieja, la segunda palabra no cambiaría y el
# cuadrado del centro saldría rojo
PS2_EN_LINEA = 0x001A0000
PS2_EN_LINEA_DATOS = 0x001A1000
PS2_EN_LINEA_CAMBIO = 300
PS2_BORRAR = [0x7C800000, 0x03E00008, 0]                                        # sq zero, 0(a0); jr ra; nop
PS2_COPIAR = [0x8CA30000, 0x00801021, 0xAC830000, 0x8CA30004, 0x03E00008, 0xAC830004]
# lw v1, 0(a1); move v0, a0; sw v1, 0(a0); lw v1, 4(a1); jr ra; sw v1, 4(a0)


def _ps2_en_linea_preparar() -> list:
    programa = [*_li('s3', PS2_EN_LINEA), *_li('s4', PS2_EN_LINEA_DATOS), ('addu', 's6', 'zero', 'zero')]
    for i, w in enumerate(PS2_BORRAR):
        programa += [*_li('t1', w), ('sw', 't1', i * 4, 's3')]
    for i, w in enumerate(PS2_COPIAR):
        programa += [*_li('t1', w), ('sw', 't1', 0x40 + i * 4, 's3')]
    return programa


def _ps2_en_linea_bucle(veces: int) -> list:
    rojo = PS2_PAQUETE + 16 * (1 + PS2_VERDE)
    return [
        *_li('t2', PS2_EN_LINEA_CAMBIO), ('bne', 's0', 't2', 'el_sin_cambio'), ('nop',),
        *_li('t1', 0x8CA30000), ('sw', 't1', 0x40 + 12, 's3'), ('addiu', 's6', 'zero', 1),   # lw v1, 0(a1)
        'el_sin_cambio:',
        ('addiu', 's5', 'zero', veces),
        'el_llamada:',
        ('addiu', 't1', 's5', 7), ('sw', 's5', 0x100, 's4'), ('sw', 't1', 0x104, 's4'),
        ('addiu', 'a0', 's4', 0), ('addiu', 'a1', 's4', 0x100),
        ('jal', PS2_EN_LINEA + 0x40), ('nop',),
        ('lw', 't1', 0, 's4'), ('bne', 't1', 's5', 'el_mal'), ('nop',),
        ('addiu', 't2', 's5', 7), ('beq', 's6', 'zero', 'el_antes'), ('nop',), ('addu', 't2', 's5', 'zero'),
        'el_antes:',
        ('lw', 't1', 4, 's4'), ('bne', 't1', 't2', 'el_mal'), ('nop',),
        ('bne', 'v0', 's4', 'el_mal'), ('nop',),
        ('sw', 's5', 8, 's4'), ('sw', 's5', 12, 's4'), ('addiu', 'a0', 's4', 0),
        ('jal', PS2_EN_LINEA), ('nop',),
        ('lw', 't1', 0, 's4'), ('bne', 't1', 'zero', 'el_mal'), ('nop',),
        ('lw', 't1', 4, 's4'), ('bne', 't1', 'zero', 'el_mal'), ('nop',),
        ('lw', 't1', 8, 's4'), ('bne', 't1', 'zero', 'el_mal'), ('nop',),
        ('lw', 't1', 12, 's4'), ('bne', 't1', 'zero', 'el_mal'), ('nop',),
        ('addiu', 's5', 's5', -1), ('bne', 's5', 'zero', 'el_llamada'), ('nop',),
        ('j', 'el_bien'), ('nop',),
        'el_mal:', *_li('t0', rojo), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'el_bien:',
    ]


# Banderas de la VU1 (v0.65.0). Play! se salta el cálculo de las banderas MAC y de estado si ningún microprograma
# de la VU1 las lee. El programa A (sin lectores) va primero; después se escribe el B, que resta y lee la bandera
# de signo con FMAND, y se ejecuta. Si la app no vuelve a traducir con banderas al aparecer el B, FMAND lee 0 y
# el cuadrado sale rojo
PS2_VU1_MICRO = 0x11008000
PS2_VU1_DATOS = 0x1100C000


def _ps2_banderas() -> list:
    xyzw = 0xF << 21
    lq = lambda ft, imm: xyzw | ft << 16 | imm                                  # LQ.xyzw vfT, imm(vi0)
    sq = lambda fs, imm: 0x02000000 | xyzw | fs << 11 | imm                     # SQ.xyzw vfS, imm(vi0)
    sub_ = xyzw | 2 << 16 | 1 << 11 | 3 << 6 | 0x2C                             # SUB.xyzw vf3, vf1, vf2
    nop = PS2_VU_NOP
    fin = (nop[0], nop[1] | 1 << 30)
    programa_a = [(lq(1, 0), nop[1]), (lq(2, 1), nop[1]), (nop[0], sub_), nop, nop, nop, (sq(3, 2), nop[1]), fin, nop]
    programa_b = [
        (lq(1, 0), nop[1]), (lq(2, 1), nop[1]),
        (0x10000000 | 2 << 16 | 0xFF, sub_),                                    # IADDIU vi2, vi0, 0xFF | SUB
        nop, nop, nop, nop,
        (0x34000000 | 1 << 16 | 2 << 11, nop[1]),                               # FMAND vi1, vi2
        (0x0A000000 | 1 << 24 | 1 << 16 | 3, nop[1]),                           # ISW.x vi1, 3(vi0)
        fin, nop,
    ]
    # El C (v0.66.0) lee el estado con FSAND: con signo (S, bit 1) y signo acumulado (SS, bit 7). Hasta que llega,
    # nadie lee el estado y Play! no acumula; al llegar, se vuelve a traducir con las acumuladas
    programa_c = [
        (lq(1, 0), nop[1]), (lq(2, 1), nop[1]),
        (nop[0], sub_),
        nop, nop, nop, nop,
        (0x2C000000 | 1 << 16 | 0x82, nop[1]),                                  # FSAND vi1, 0x82
        (0x0A000000 | 1 << 24 | 1 << 16 | 4, nop[1]),                           # ISW.x vi1, 4(vi0)
        fin, nop,
    ]

    def escribir(micro: list, base: int) -> list:
        salida = []
        for i, (abajo, arriba) in enumerate(micro):
            salida += [*_li('t1', abajo), ('sw', 't1', base + i * 8, 't0'), *_li('t1', arriba), ('sw', 't1', base + i * 8 + 4, 't0')]
        return salida

    rojo = PS2_PAQUETE + 16 * (1 + PS2_VERDE)
    datos = {0x00: 0x3F800000, 0x04: 0x40000000, 0x08: 0x40400000, 0x0C: 0x40800000,    # vf1 = (1, 2, 3, 4)
             0x10: 0x40000000, 0x14: 0x3F800000, 0x18: 0x3F800000, 0x1C: 0x3F800000}    # vf2 = (2, 1, 1, 1)
    programa = [*_li('t2', PS2_VU1_DATOS)]
    for desp, valor in datos.items():
        programa += [*_li('t1', valor), ('sw', 't1', desp, 't2')]
    programa += [*_li('t0', PS2_VU1_MICRO), *escribir(programa_a, 0)]
    programa += [('.word', 0x48C0F800)]                                         # CTC2 zero, vi31: la VU1 empieza en 0
    programa += escribir(programa_b, 0x100)
    programa += [('addiu', 't1', 'zero', 0x100), ('.word', 0x48C0F800 | _R['t1'] << 16)]   # y ahora en 0x100
    programa += escribir(programa_c, 0x200)
    programa += [('addiu', 't1', 'zero', 0x200), ('.word', 0x48C0F800 | _R['t1'] << 16)]   # y el C en 0x200
    programa += [
        ('lw', 't1', 0x20, 't2'), *_li('t0', 0xBF800000), ('bne', 't1', 't0', 'banderas_mal'), ('nop',),  # A: x = -1
        ('lw', 't1', 0x30, 't2'), ('addiu', 't0', 'zero', 0x80), ('bne', 't1', 't0', 'banderas_mal'), ('nop',),  # B: signo de x
        ('lw', 't1', 0x40, 't2'), ('addiu', 't0', 'zero', 0x82), ('bne', 't1', 't0', 'banderas_mal'), ('nop',),  # C: S y SS
        ('j', 'banderas_bien'), ('nop',),
        'banderas_mal:', *_li('t0', rojo), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'banderas_bien:',
    ]
    return programa


# Los números más grandes de la consola (v0.168.0): 0x7FFFFFFF no es «no es un número», sino casi el doble que 0x7F7FFFFF. X-Men
# Origins: Wolverine guarda ahí un valor especial y lo compara. Sin las cuentas con todo su alcance (ps2_ajuste 113), rojo
def _ps2_decimales() -> list:
    # c.lt.s y c.eq.s dejan su resultado en el bit 23 de FCR31
    comparar = lambda funcion, fs, ft: [_fpu(funcion, 0, fs, ft), ('nop',), ('nop',),
                                        ('.word', 0x11 << 26 | 2 << 21 | _R['t1'] << 16 | 31 << 11),
                                        ('srl', 't1', 't1', 23), ('andi', 't1', 't1', 1)]
    poner = lambda valor, f: [*_li('t1', valor), ('.word', 0x11 << 26 | 4 << 21 | _R['t1'] << 16 | f << 11), ('nop',)]
    leer = lambda f: [('nop',), ('.word', 0x11 << 26 | _R['t1'] << 16 | f << 11), ('nop',)]
    debe = lambda valor: [*_li('t2', valor), ('bne', 't1', 't2', 'decimales_mal'), ('nop',)]
    return [
        # Muchas veces: primero las hace el intérprete y después el código traducido
        ('ori', 't3', 'zero', 4000),
        'decimales:', *poner(0x7FFFFFFF, 1), *poner(0x7F7FFFFF, 2), *poner(0, 3),
        *comparar(0x34, 2, 1), *debe(1), *comparar(0x32, 1, 2), *debe(0), *comparar(0x32, 1, 1), *debe(1),
        _fpu(0x01, 4, 1, 2), *comparar(0x34, 3, 4), *debe(1),                    # la diferencia no es cero
        _fpu(0x00, 5, 1, 3), *leer(5), *debe(0x7FFFFFFF),                        # y sumar cero no lo cambia
        _fpu(0x24, 6, 1, 0), *leer(6), *debe(0x7FFFFFFF),                        # el entero más grande
        ('addiu', 't3', 't3', -1), ('bne', 't3', 'zero', 'decimales'), ('nop',),
        ('j', 'decimales_bien'), ('nop',),
        'decimales_mal:', *_li('t0', PS2_PAQUETE + 16 * (1 + PS2_VERDE)), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'decimales_bien:',
    ]


# La VU0 a la vez que el procesador (v0.169.0), como Ratchet & Clank: su programa suma un dato y se queda mirando un registro
# hasta que el juego, con el siguiente ya puesto, lo pone a cero. Play! lo hacía entero con el procesador parado, así que no
# acababa nunca y el juego se colgaba. 200 veces, con 20 datos cada una: del intérprete al código traducido
def _ps2_vu0() -> list:
    nop = PS2_VU_NOP
    abajo = lambda n: (n, nop[1])
    ctc2 = lambda t, vi: ('.word', 0x12 << 26 | 6 << 21 | _R[t] << 16 | vi << 11)
    cfc2 = lambda t, vi: ('.word', 0x12 << 26 | 2 << 21 | _R[t] << 16 | vi << 11)
    micro = [
        abajo(8 << 25 | 1 << 16 | 1),                                       # IADDIU vi1, vi0, 1
        abajo(0x80000000 | 2 << 16 | 4 << 11 | 4 << 6 | 0x30),              # IADD vi4, vi4, vi2: el dato
        abajo(0x28 << 25 | 1 << 16 | 3), nop,                               # espera: IBEQ vi1, vi0, sigue
        abajo(0x20 << 25 | (-3 & 0x7FF)), nop,                              # B espera
        abajo(9 << 25 | 3 << 16 | 3 << 11 | 1), nop,                        # sigue: ISUBIU vi3, vi3, 1
        abajo(0x29 << 25 | 3 << 16 | (-9 & 0x7FF)), nop,                    # IBNE vi3, vi0, principio
        (nop[0], nop[1] | 1 << 30), nop,
    ]
    programa = [('lui', 't0', 0x1100)]
    for i, (a, b) in enumerate(micro):
        programa += [*_li('t1', a), ('sw', 't1', i * 8, 't0'), *_li('t1', b), ('sw', 't1', i * 8 + 4, 't0')]
    return [
        *programa, ctc2('zero', 4), ('ori', 't3', 'zero', 200), ('addu', 't4', 'zero', 'zero'), ('addu', 't5', 'zero', 'zero'),
        'vu0:', ('ori', 't2', 'zero', 20), ctc2('t2', 3), ('addiu', 't4', 't4', 1), ctc2('t4', 2),
        ('.word', 0x12 << 26 | 1 << 25 | 0x38),                             # VCALLMS 0
        'vu0_dato:', ('addu', 't5', 't5', 't4'), ('andi', 't5', 't5', 0xFFFF),
        cfc2('t1', 4), ('bne', 't1', 't5', 'vu0_mal'), ('nop',),            # el dato, ya sumado
        ('addiu', 't4', 't4', 1), ctc2('t4', 2), ctc2('zero', 1),           # el siguiente, y la señal
        ('addiu', 't2', 't2', -1), ('bne', 't2', 'zero', 'vu0_dato'), ('nop',),
        cfc2('t1', 29), ('andi', 't1', 't1', 1), ('bne', 't1', 'zero', 'vu0_mal'), ('nop',),    # ha acabado
        ('addiu', 't3', 't3', -1), ('bne', 't3', 'zero', 'vu0'), ('nop',),
        ('j', 'vu0_bien'), ('nop',),
        'vu0_mal:', *_li('t0', PS2_PAQUETE + 16 * (1 + PS2_VERDE)), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'vu0_bien:',
    ]


# Las raíces de la VU1 (v0.133.0), como el reflejo de los coches de Burnout 3: su bucle pide una (ESQRT, 12 ciclos) y lee
# el resultado de la anterior 11 ciclos después, y el suyo en el siguiente. Play! lo daba por hecho un ciclo antes y uno de
# cada cuatro vértices llevaba el de otra cuenta. También, que pedir otra un ciclo antes de que acabe la primera no la pierde
def _ps2_efu() -> list:
    nop = PS2_VU_NOP
    abajo = lambda n: (n, nop[1])
    raiz = lambda campo: abajo(0x80000000 | campo << 21 | 1 << 11 | 0x1E << 6 | 0x3C)        # ESQRT P, vf1.campo
    inversa = lambda campo: abajo(0x80000000 | campo << 21 | 1 << 11 | 0x1E << 6 | 0x3D)     # ERSQRT P, vf1.campo
    mfp = lambda dest: abajo(0x80000000 | dest << 21 | 4 << 16 | 0x19 << 6 | 0x3C)           # MFP.dest vf4, P
    micro = [
        abajo(0xF << 21 | 1 << 16), nop, nop, nop,                              # LQ vf1, 0(vi0) = (4, 9, 16, 1)
        inversa(0), *[nop] * 16, raiz(1), *[nop] * 10, mfp(8), mfp(4),          # x = 1/2, la de antes; y = 3
        *[nop] * 12, inversa(2), *[nop] * 16, inversa(3), mfp(2),               # z = 1/4, con la otra ya pedida
        *[nop] * 4, abajo(0x02000000 | 0xF << 21 | 4 << 11 | 2),                # SQ vf4, 2(vi0)
        (nop[0], nop[1] | 1 << 30), nop,
    ]
    programa = [*_li('t2', PS2_VU1_DATOS)]
    for i, valor in enumerate((0x40800000, 0x41100000, 0x41800000, 0x3F800000)):
        programa += [*_li('t1', valor), ('sw', 't1', i * 4, 't2')]
    programa += [*_li('t0', PS2_VU1_MICRO)]
    for i, (a, b) in enumerate(micro):
        programa += [*_li('t1', a), ('sw', 't1', i * 8, 't0'), *_li('t1', b), ('sw', 't1', i * 8 + 4, 't0')]
    programa += [('.word', 0x48C0F800)]                                         # CTC2 zero, vi31: la VU1 empieza en 0
    for i, valor in enumerate((0x3F000000, 0x40400000, 0x3E800000)):
        programa += [('lw', 't1', 0x20 + i * 4, 't2'), *_li('t0', valor), ('bne', 't1', 't0', 'efu_mal'), ('nop',)]
    return [
        *programa, ('j', 'efu_bien'), ('nop',),
        'efu_mal:', *_li('t0', PS2_PAQUETE + 16 * (1 + PS2_VERDE)), *_li('t1', 0x800000FF), ('sw', 't1', 0, 't0'),
        'efu_bien:',
    ]


# Profundidad subida por el procesador (v0.68.0), como Shin Megami Tensei: Nocturne: tras el fondo y un cuadrado
# rojo (sin prueba de profundidad), sube a la profundidad (página 140, PSMZ32) un cuadro de 160 x 160 con 0x4000
# encima del cuadrado y dibuja, con la prueba «mayor o igual» y sin escribir profundidad, un cuadrado verde con
# 0x4000 (pasa si la profundidad es como mucho 0x4000) y otro rojo con 0x3000 (pasa si es como mucho 0x3000). Solo
# con la profundidad subida queda el verde; sin ella (Play! no la escribía), según lo que hubiera, sale rojo
PS2_BLOQUE_Z = 140 * 32


def _ps2_profundidad() -> bytes:
    rojo = 0x800000FF | 0x3F800000 << 32
    verde = 0x8000FF00 | 0x3F800000 << 32
    cuadro = lambda z: [(0x05, (144 << 4) << 16 | 240 << 4 | z << 32), (0x05, (304 << 4) << 16 | 400 << 4 | z << 32)]
    antes = PS2_GIF[:PS2_VERDE] + [(0x01, rojo)] + cuadro(0)
    z = struct.pack('<I', 0x4000) * (160 * 160)
    cabecera = _ps2_ad([(0x50, (PS2_BLOQUE_Z << 32) | (10 << 48) | (0x30 << 56)), (0x51, (240 << 32) | (144 << 48)),
                        (0x52, 160 | 160 << 32), (0x53, 0)])
    imagen = cabecera + struct.pack('<QQ', len(z) // 16 | 2 << 58, 0) + z
    despues = [(0x47, 0x50000), (0x01, verde)] + cuadro(0x4000) + [(0x01, rojo)] + cuadro(0x3000)
    return _ps2_ad(antes) + imagen + _ps2_ad(despues, eop=True)


# Profundidad dibujada que el juego lee como textura (v0.78.0), como la profundidad de campo de Tales of the Abyss: sube
# un cuadro rojo (PSMCT32) a la memoria de la profundidad (página 140), dibuja encima, sin tocar la imagen, la
# profundidad 0x0000FF00 (PSMZ32, que leída como color es verde) y pinta el cuadrado del centro con esa memoria como
# textura. Son páginas enteras (192 x 160), así que la consola lee verde. Play! no pasaba la profundidad de la tarjeta
# gráfica a la memoria: quedaba el rojo subido
def _ps2_profundidad_leida() -> bytes:
    rojo = struct.pack('<I', 0x800000FF) * (192 * 160)
    cabecera = _ps2_ad([(0x50, (PS2_BLOQUE_Z << 32) | (10 << 48)), (0x51, 0), (0x52, 192 | 160 << 32), (0x53, 0)])
    imagen = cabecera + struct.pack('<QQ', len(rojo) // 16 | 2 << 58, 0) + rojo
    tex0 = PS2_BLOQUE_Z | 10 << 14 | 10 << 26 | 10 << 30 | 1 << 34 | 1 << 35   # 640 de ancho, 32 bits, calco
    despues = [
        (0x4C, 10 << 16 | 0xFFFFFFFF << 32),           # FRAME_1 sin escribir la imagen
        (0x4E, 140), (0x47, 0x30000),                  # ZBUF_1 (PSMZ32, escribiéndola) y prueba «siempre»
        (0x05, 0 | 0xFF00 << 32), (0x05, (160 << 4) << 16 | 192 << 4 | 0xFF00 << 32),
        (0x4C, 10 << 16), (0x4E, 140 | 1 << 32),       # vuelta a la imagen, sin escribir la profundidad
        (0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 8),     # TEX0_1 y PRIM: sprite con textura y coordenadas UV
        (0x01, 0x80808080 | 0x3F800000 << 32),
        (0x03, 8 | 8 << 16), (0x05, (144 << 4) << 16 | 240 << 4),
        (0x03, (152 << 4) | (152 << 4) << 16), (0x05, (304 << 4) << 16 | 400 << 4),
    ]
    return _ps2_ad(PS2_GIF[:10]) + imagen + _ps2_ad(despues, eop=True)


# Una imagen dibujada en 32 bits y leída como textura de 24 (v0.130.0), como Burnout 3: Takedown, que pasa así cada imagen a
# la pantalla. Una textura de 24 bits no tiene alfa: vale siempre TA0 (aquí 0x80, opaca). Si la app mezcla el de la imagen
# con TA1 (aquí 0), el verde sale transparente y se ve el rojo de debajo
def _ps2_alfa_24() -> bytes:
    p = PS2_PAGINA_DIBUJADO
    verde, rojo = 0x8000FF00 | 0x3F800000 << 32, 0x800000FF | 0x3F800000 << 32
    tex0 = p * 32 | 2 << 14 | 1 << 20 | 7 << 26 | 6 << 30 | 1 << 34 | 1 << 35   # 128 x 64, 24 bits, con alfa, calco
    return _ps2_ad(PS2_GIF[:10] + [
        (0x4C, p | 2 << 16), (0x40, 127 << 16 | (63 << 16) << 32), (0x47, 0x30000), (0x00, 6),   # FRAME_1, SCISSOR_1, TEST_1 y PRIM
        (0x01, verde), (0x05, 0), (0x05, (64 << 4) << 16 | 128 << 4),
        PS2_GIF[0], PS2_GIF[3],                                                                   # vuelta a la imagen
        (0x01, rojo), (0x05, (144 << 4) << 16 | 240 << 4), (0x05, (304 << 4) << 16 | 400 << 4),
        (0x3B, 0x80), (0x42, 0x44), (0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 6 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
        (0x03, 0), (0x05, (144 << 4) << 16 | 240 << 4), (0x03, 128 << 4 | 64 << 4 << 16), (0x05, (304 << 4) << 16 | 400 << 4),
        (0x00, 6)], eop=True)


# Piezas de los discos de la v0.131.0: el cuadrado del centro en franjas, cada una verde solo si su truco sale bien
def _ps2_marco(pagina: int, ancho: int, psm: int = 0, mascara: int = 0, filas: int = 64) -> list:
    """FRAME_1 (el ancho, en páginas de 64 puntos) y un SCISSOR_1 con esas filas"""
    return [(0x4C, pagina | ancho << 16 | psm << 24 | mascara << 32), (0x40, (ancho * 64 - 1) << 16 | ((filas - 1) << 16) << 32)]


def _ps2_caja(color: int, x0: int, y0: int, x1: int, y1: int, z: int = 0) -> list:
    return [(0x00, 6), (0x01, color | 0x3F800000 << 32), (0x05, y0 << 4 << 16 | x0 << 4 | z << 32), (0x05, y1 << 4 << 16 | x1 << 4 | z << 32)]


def _ps2_con_textura(tex0: int, uv: tuple, xy: tuple, prim: int = 0, color: int = 0x80808080) -> list:
    """Un sprite con textura y coordenadas en puntos: (u0, v0, u1, v1) a (x0, y0, x1, y1)"""
    u0, v0, u1, v1 = uv
    x0, y0, x1, y1 = xy
    return [(0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 8 | prim), (0x01, color | 0x3F800000 << 32),
            (0x03, v0 << 4 << 16 | u0 << 4), (0x05, y0 << 4 << 16 | x0 << 4), (0x03, v1 << 4 << 16 | u1 << 4), (0x05, y1 << 4 << 16 | x1 << 4)]


def _ps2_franjas(trucos: list) -> list:
    """Cada truco es (lo que dibuja en su memoria, TEX0, (u0, v0, u1, v1)); después, su textura en su franja del centro, sin
    los dos puntos del borde (a más resolución, el último punto puede coger lo que hay al lado)"""
    lista = []
    for i, (dibujos, tex0, uv) in enumerate(trucos):
        lista += dibujos + [PS2_GIF[0], PS2_GIF[1], PS2_GIF[3], (0x47, 0x30000), (0x3B, 0x80 | 0x80 << 32), (0x08, 0), (0x42, 0x44)]
        lista += _ps2_con_textura(tex0, (uv[0] + 2, uv[1] + 2, uv[2] - 2, uv[3] - 2), (240, 144 + 160 * i // len(trucos), 400, 144 + 160 * (i + 1) // len(trucos)))
    return lista + [(0x00, 6)]


PS2_TEX = 1 << 34 | 1 << 35   # TEX0: con alfa y calco


# Texturas que empiezan a mitad de una página (v0.147.0), como el mar de Jak and Daxter: el juego dibuja en una página todos los
# niveles de una textura, cada uno a partir del anterior, y los usa por su bloque. En una página de 64 x 32, el bloque 16 es el
# cuadro de 32 x 32 de la derecha, el 8, el de 16 x 16 de abajo a la izquierda y el 12, el de su lado. Cuatro franjas, cada una
# en verde solo si su textura se lee de donde toca, y ninguna necesita leer de la tarjeta gráfica
def _ps2_trozos() -> bytes:
    p, verde, rojo = PS2_PAGINA_DIBUJADO, 0x8000FF00, 0x800000FF
    tex = lambda bloque, ancho, alto: bloque | 1 << 14 | ancho << 26 | alto << 30 | PS2_TEX
    pinta = lambda pagina, *cajas: _ps2_marco(pagina, 1, filas=32) + _ps2_caja(rojo, 0, 0, 64, 32) + sum([_ps2_caja(verde, *c) for c in cajas], [])
    copia = lambda bloque, lado, xy: _ps2_con_textura(tex(bloque, lado, lado), (0, 0, 1 << lado, 1 << lado), xy)
    lista = PS2_GIF[:10] + _ps2_franjas([
        (pinta(p, (32, 0, 64, 32)), tex(p * 32 + 16, 5, 5), (0, 0, 32, 32)),
        (pinta(p + 1, (0, 16, 16, 32)), tex((p + 1) * 32 + 8, 4, 4), (0, 0, 16, 16)),
        (pinta(p + 2, (32, 0, 64, 32)) + copia((p + 2) * 32 + 16, 5, (16, 16, 32, 32)) + copia((p + 2) * 32 + 12, 4, (0, 0, 8, 8)),
         tex((p + 2) * 32, 3, 3), (0, 0, 8, 8)),
        (pinta(p + 3) + [_ps2_imagen(struct.pack('<I', verde) * 1024, (p + 3) * 32 + 16, 32, 32, 0, False)], tex((p + 3) * 32 + 16, 5, 5), (0, 0, 32, 32)),
    ])
    paquete, seguidos = b'', []
    for cosa in lista + [None]:
        if isinstance(cosa, tuple):
            seguidos.append(cosa)
            continue
        paquete += _ps2_ad(seguidos, eop=cosa is None) + (cosa or b'')
        seguidos = []
    return paquete


# Objetos opacos con sus texturas alternadas (v0.147.0), como Jak and Daxter: la app los pinta por montones, uno por textura.
# Una fila de cuadros de 16 x 16 por caso, que la prueba de navegador compara con hacer los dibujos de uno en uno. Cada dibujo
# es (qué, textura, distancia): o, tapa; k, la prueba de alfa quita los puntos sin alfa (la textura 7); f, igual, pero pinta el
# color sin la profundidad (los que tienen alfa, los dos; sin alfa, Play! no sabe); p, tapa y es plano, a una distancia para toda la pieza; m, tapa solo el rojo; t, transparente
PS2_MONTONES = ('oa1 ob2 oc3', 'oc3 ob2 oa1', 'oa1 ob1 oa1 oc1', 'oa2 kh3 kb1 kc3', 'oa1 fd3 fb2 oc3', 'pa1 pb1 pa1 pd1', 'oa1 mb2 tc2 od1 oe2')
PS2_COLORES = (0x80802040, 0x80208060, 0x80604080, 0x80408020, 0x80708010, 0x80107080, 0x80808080, 0x00404040)


def _ps2_montones() -> bytes:
    con_z, sin_z, bloque = (0x4E, 140), (0x4E, 140 | 1 << 32), 7000
    subidas = [_ps2_imagen(struct.pack('<I', c) * 256, bloque + 8 * i, 16, 16, 0, False) for i, c in enumerate(PS2_COLORES)]
    lista = PS2_GIF[:10] + [con_z, (0x01, 0x80000000 | 0x3F800000 << 32), (0x05, 16 << 4 << 16), (0x05, (16 + 112) << 4 << 16 | 640 << 4),
                            (0x3B, 0x80 | 0x80 << 32), (0x08, 0), (0x14, 0)]
    # Las filas 2, 3 y 5, dibujo a dibujo: los triángulos repetidos no van seguidos (seguidos, son capas)
    filas = [[(f * 40 + c, d) for d in caso.split() for c in range(40)] if f in (2, 3, 5) else [(f * 40 + c, d) for c in range(40) for d in caso.split()]
             for f, caso in enumerate(PS2_MONTONES)]
    for n, (que, textura, lejos) in sum(filas, []):
        x, y = n % 40 * 16, 16 + n // 40 * 16
        i = 7 if textura == 'h' else (ord(textura) - 97 + n) % 7
        z = int(lejos) * 0x1000
        prueba = {'k': 1 | 6 << 1, 'f': 1 | 6 << 1 | 1 << 12}.get(que, 0)
        lista += [(0x4C, 10 << 16 | (0xFFFFFF00 << 32 if que == 'm' else 0)), sin_z if que == 't' else con_z, (0x47, 0x50000 | prueba), (0x42, 0x44 | 0x80 << 32),
                  (0x06, bloque + 8 * i | 1 << 14 | 4 << 26 | 4 << 30 | 1 << 34), (0x00, 3 | 1 << 4 | 1 << 8 | (1 << 6 if que == 't' else 0)),
                  (0x01, 0x40000000 | (0x40 + n % 3 * 0x20) * 0x10101 | 0x3F800000 << 32)]
        for a, b in ((0, 0), (1, 0), (0, 1), (1, 0), (0, 1), (1, 1)):
            lista += [(0x03, b << 8 << 16 | a << 8), (0x05, (y + 16 * b) << 4 << 16 | (x + 16 * a) << 4 | (z + (0 if que == 'p' else 8 * a + 4 * b)) << 32)]
    lista += [PS2_GIF[0], sin_z, PS2_GIF[4], (0x42, 0x44), (0x00, 6), PS2_GIF[10], PS2_GIF[11], PS2_GIF[12]]
    return b''.join(subidas) + _ps2_ad(lista, eop=True)


# Los bytes de un punto cambiados de sitio con dibujos de 16 bits (v0.131.0), como Need for Speed: Most Wanted y Burnout 3:
# un punto de 32 bits son dos de 16, así que en tiras de 8 puntos se puede llevar un byte del color, o de la profundidad, al
# alfa y usarlo de índice de una paleta (la distancia, para el desenfoque y la niebla). Tres franjas: el verde del punto al
# alfa, un byte de la profundidad al alfa y un alfa de más de 0x80 (la app lo guardaba al doble y no cabía)
def _ps2_bytes() -> bytes:
    p = PS2_PAGINA_DIBUJADO
    paleta = b''.join(struct.pack('<I', 0x8000FF00 if i in (0x5A, 0xC0) else 0x800000FF) for i in range(256))
    indice = lambda pagina: pagina * 32 | 1 << 14 | 0x1B << 20 | 6 << 26 | 5 << 30 | PS2_TEX | PS2_BLOQUE_TEXTURAS << 37 | 1 << 61
    al_alfa = lambda pagina, psm, prim: [(0x3B, 0x80 << 32), (0x42, 0)] + sum(
        [_ps2_con_textura(pagina * 32 | 1 << 14 | psm << 20 | 6 << 26 | 6 << 30 | PS2_TEX, (x - 8, 0, x, 64), (x, 0, x + 8, 64), prim) for x in (8, 24, 40, 56)], [])
    solo_z = [(0x4C, (p + 2) | 1 << 16 | 0xFFFFFFFF << 32), (0x4E, (p + 1) | 1 << 24)]
    sin_z = (0x4E, 140 | 1 << 32)
    return _ps2_ad(PS2_GIF[:10]) + _ps2_imagen(paleta, PS2_BLOQUE_TEXTURAS, 16, 16, 0x00, False) + _ps2_ad(_ps2_franjas([
        (_ps2_marco(p, 1) + _ps2_caja(0x80005A10, 0, 0, 64, 32) + _ps2_marco(p, 1, 2, 0x3FFF) + al_alfa(p, 2, 0), indice(p), (0, 0, 64, 32)),
        (_ps2_marco(p + 2, 1) + _ps2_caja(0x80103020, 0, 0, 64, 32) + solo_z + _ps2_caja(0, 0, 0, 64, 32, 0x225A10) +
         [sin_z] + _ps2_marco(p + 2, 1, 2, 0x3FFF) + al_alfa(p + 1, 0x32, 1 << 6), indice(p + 2), (0, 0, 64, 32)),
        (_ps2_marco(p + 4, 1, 0, 0, 128) + _ps2_caja(0xC0000010, 0, 0, 64, 128), indice(p + 4), (0, 0, 64, 32)),
    ]), eop=True)


# La memoria de la GS usada de dos formas a la vez (v0.131.0). Cinco franjas: una paleta dibujada (la mitad, punto a punto, como
# la niebla de Burnout 3); una imagen que es la segunda columna de páginas de otra, leída desde la otra, y una imagen borrada
# escribiendo profundidad en su memoria (los brillos de Burnout 3); una profundidad copiada a otra con un dibujo, y los colores
# pasados por una tabla página a página (Gran Turismo 4)
def _ps2_memoria() -> bytes:
    p, t = PS2_PAGINA_DIBUJADO, PS2_BLOQUE_TEXTURAS
    verde, rojo = 0x8000FF00, 0x800000FF
    puntos = [(0x00, 0), (0x01, verde | 0x3F800000 << 32)] + [(0x05, y << 4 << 16 | x << 4) for y in range(8) for x in range(16)]
    en_paleta = t | 2 << 14 | 0x13 << 20 | 7 << 26 | 6 << 30 | PS2_TEX | (p * 32) << 37 | 1 << 61
    imagen = lambda pagina, ancho, psm=0: pagina * 32 | ancho << 14 | psm << 20 | (6 if ancho == 1 else 7) << 26 | 5 << 30 | PS2_TEX
    solo_z = lambda pagina: [(0x4C, (p + 6) | 1 << 16 | 0xFFFFFFFF << 32), (0x4E, pagina | 1 << 24)]
    sin_z = (0x4E, 140 | 1 << 32)
    # La tabla: 0x20 pasa a 0xFF y 0x60 a 0. La imagen es (0x60, 0x20, 0x60): verde solo si los tres canales la han pasado
    tabla = b''.join(struct.pack('<I', 0x80000000 | {0x20: 0xFF, 0x60: 0}.get(i, 0x80) * 0x10101) for i in range(256))
    foto, trabajo, indices = p + 12, p + 14, t + 40
    por_tabla = foto * 32 | 2 << 14 | 0x13 << 20 | 7 << 26 | 6 << 30 | 1 << 34 | (t + 36) << 37 | 1 << 61   # 128 x 64, 8 bits, modulada
    curva = _ps2_marco(foto, 1) + _ps2_caja(0x80602060, 0, 0, 64, 32) + _ps2_marco(trabajo, 1, 0, 0xFF000000) + [(0x14, 1), (0x42, 0x68 | 0x80 << 32)]
    for color, prim, du, dv, clamp in ((0x80, 0, 0, 0, 0), (0x800000, 1 << 6, 8, 0, 0), (0x8000, 1 << 6, 4, 2, 0x3F73)):
        curva += [(0x08, clamp)]
        for i in range(16):
            u, v, x, y = (i >> 1) * 16 + du, (i & 1) + dv, (i & 7) * 8, (i >> 3) * 16
            curva += _ps2_con_textura(por_tabla, (u, v, u + 8, v + 64), (x, y, x + 8, y + 16), prim, color)
    curva += [(0x08, 0)] + _ps2_marco(foto, 1, 1, 0xFF000000)
    for i, de in enumerate((0, 4, 0x10, 0x14, 8, 0xC, 0x18, 0x1C)):
        curva += _ps2_con_textura(indices | 1 << 14 | 0x13 << 20 | 3 << 26 | 5 << 30 | PS2_TEX | (trabajo * 32 + de) << 37 | 1 << 61, (0, 0, 8, 32), (i * 8, 0, i * 8 + 8, 32))
    subidas = _ps2_imagen(bytes((x + y * 5) & 0xFF for y in range(64) for x in range(128)), t, 128, 64, 0x13, False) + \
        _ps2_imagen(tabla, t + 36, 16, 16, 0x00, False) + _ps2_imagen(bytes(range(256)), indices, 8, 32, 0x13, False)
    return _ps2_ad(PS2_GIF[:10]) + subidas + _ps2_ad(_ps2_franjas([
        (_ps2_marco(p, 1) + _ps2_caja(rojo, 0, 0, 64, 32) + puntos + _ps2_caja(verde, 0, 8, 16, 16), en_paleta, (0, 0, 128, 64)),
        (_ps2_marco(p + 2, 2) + _ps2_caja(rojo, 0, 0, 128, 32) + _ps2_marco(p + 3, 2) + _ps2_caja(verde, 0, 0, 64, 32), imagen(p + 2, 2), (64, 0, 128, 32)),
        (_ps2_marco(p + 7, 1) + _ps2_caja(rojo, 0, 0, 64, 32) + solo_z(p + 7) + _ps2_caja(0, 0, 0, 64, 32, 0x00FF00) + [sin_z] +
         _ps2_marco(p + 7, 1) + _ps2_caja(verde, 0, 0, 8, 8), imagen(p + 7, 1, 1), (0, 0, 64, 32)),
        (solo_z(p + 9) + _ps2_caja(0, 0, 0, 64, 32, 0) + solo_z(p + 8) + _ps2_caja(0, 0, 0, 64, 32, 0xF000) + [sin_z] + _ps2_marco(p + 9, 1, 0x31) +
         _ps2_con_textura(imagen(p + 8, 1, 0x31), (0, 0, 64, 32), (0, 0, 64, 32)) + _ps2_marco(p + 10, 1) + _ps2_caja(verde, 0, 0, 64, 32) +
         [(0x4E, (p + 9) | 1 << 24 | 1 << 32), (0x47, 0x50000)] + _ps2_caja(rojo, 0, 0, 64, 32, 0x8000), imagen(p + 10, 1), (0, 0, 64, 32)),
        (curva, imagen(foto, 1, 1), (0, 0, 64, 32)),
    ]), eop=True)


# Los reflejos y los brillos de Burnout 3 (v0.138.0). Cuatro franjas: una profundidad de 128 puntos de ancho borrada con un sprite
# de 32 en una imagen de 64 sobre la misma memoria (media página como color y media como profundidad, con el mismo valor); la
# misma forma de borrar una imagen de 128, y una imagen que es la segunda columna de páginas de otra, dibujada una vez dentro
# y otra suelta (la prueba de profundidad la saca), que se lee desde la grande. La última, con solo un trozo de esa columna
# dibujado: el resto es lo que ya tenía la grande
def _ps2_mitades() -> bytes:
    p = PS2_PAGINA_DIBUJADO
    verde, rojo = 0x8000FF00, 0x800000FF
    sin_z, siempre, mayor = (0x4E, 140 | 1 << 32), (0x47, 0x30000), (0x47, 0x50000)
    imagen = lambda pagina: pagina * 32 | 2 << 14 | 7 << 26 | 6 << 30 | PS2_TEX
    # Media página de cada una de las cuatro (128 x 64 puntos): 64 de ancho y 128 de alto
    a_medias = lambda pagina, valor: _ps2_marco(pagina, 1, 0, 0, 128) + [(0x4E, pagina)] + _ps2_caja(valor, 0, 0, 32, 128, valor) + [sin_z]
    suelta = lambda color, y0, y1: [(0x4E, (p + 16) | 1 << 32), mayor] + _ps2_caja(color, 0, y0, 64, y1, 0xFFFFFF) + [siempre, sin_z]
    grande = _ps2_marco(p + 12, 2) + [(0x4E, p + 16)] + _ps2_caja(rojo, 0, 0, 128, 32) + _ps2_marco(p + 13, 2) + suelta(rojo, 0, 32)
    lee = _ps2_marco(p + 20, 1) + _ps2_con_textura(imagen(p + 12), (64, 0, 128, 32), (0, 0, 64, 32))
    verdes = _ps2_marco(p + 24, 2) + _ps2_caja(verde, 0, 0, 128, 32) + _ps2_marco(p + 25, 2)
    trozo = verdes + suelta(rojo, 0, 32) + verdes + _ps2_caja(verde, 0, 0, 16, 16)
    return _ps2_ad(PS2_GIF[:10] + _ps2_franjas([
        (_ps2_marco(p, 2) + [(0x4E, (p + 4) | 1 << 24)] + _ps2_caja(rojo, 0, 0, 128, 64, 0xF00000) + a_medias(p + 4, 0) +
         _ps2_marco(p, 2) + [(0x4E, (p + 4) | 1 << 24), mayor] + _ps2_caja(verde, 0, 0, 128, 64, 0x8000) + [siempre, sin_z],
         imagen(p), (0, 0, 128, 64)),
        (_ps2_marco(p + 8, 2) + _ps2_caja(rojo, 0, 0, 128, 64) + a_medias(p + 8, verde), imagen(p + 8), (0, 0, 128, 64)),
        (grande + lee + _ps2_marco(p + 13, 2) + _ps2_caja(verde, 0, 0, 64, 16) + suelta(verde, 16, 32), imagen(p + 12), (64, 0, 128, 32)),
        (trozo + _ps2_marco(p + 20, 1) + _ps2_con_textura(imagen(p + 24), (64, 0, 128, 32), (0, 0, 64, 32)), imagen(p + 24), (0, 0, 128, 32)),
    ]), eop=True)


# La profundidad borrada con medio rectángulo (v0.167.0), como X-Men Origins: Wolverine: la mitad de arriba la escribe la
# profundidad y la de abajo, a la vez, el color, que apunta a las páginas de detrás. Dos franjas: borrada a cero, y borrada con lo
# más cercano en la mitad de abajo, donde después no se puede pintar nada
def _ps2_media_z() -> bytes:
    p = PS2_PAGINA_DIBUJADO
    verde, rojo = 0x8000FF00, 0x800000FF
    imagen = lambda pagina: pagina * 32 | 2 << 14 | 7 << 26 | 6 << 30 | PS2_TEX
    sin_z, siempre, mayor = (0x4E, 140 | 1 << 32), (0x47, 0x30000), (0x47, 0x50000)

    def franja(pagina, antes, z_antes, color, encima, filas):
        z = pagina + 4
        borra = _ps2_marco(z + 2, 2) + [(0x4E, z | 1 << 24)]
        for x in range(0, 128, 32):
            borra += _ps2_caja(color, x, 0, x + 32, 32, 0)
        return (_ps2_marco(pagina, 2) + [(0x4E, z | 1 << 24)] + _ps2_caja(antes, 0, 0, 128, 64, z_antes) + borra + [sin_z] +
                _ps2_marco(pagina, 2) + [(0x4E, z | 1 << 24), mayor] + _ps2_caja(encima, 0, filas, 128, 64, 0x8000) + [siempre, sin_z],
                imagen(pagina), (0, 0, 128, 64))

    return _ps2_ad(PS2_GIF[:10] + _ps2_franjas([
        franja(p, rojo, 0xF00000, 0, verde, 0),
        franja(p + 8, verde, 0, 0xFFFFFF, rojo, 32),
    ]), eop=True)


# Imágenes que comparten columnas de páginas (v0.139.0): cada página es de la que la dibujó la última. Cuatro franjas: una suelta
# que en la segunda columna de la grande solo cambia el alfa; otra que solo pinta dos trozos de esa página; una suelta de dos
# columnas en la que la segunda no cabe en la grande, y una suelta que es columna de otra que es columna de la grande
def _ps2_columnas() -> bytes:
    p = PS2_PAGINA_DIBUJADO
    verde, rojo = 0x8000FF00, 0x800000FF
    imagen = lambda pagina, ancho=2: pagina * 32 | ancho << 14 | (7 if ancho == 2 else 8) << 26 | 6 << 30 | PS2_TEX
    lee = lambda pagina, uv, ancho=2: _ps2_marco(p + 40, 1) + _ps2_con_textura(imagen(pagina, ancho), uv, (0, 0, 64, 32))
    z = p + 44
    # La prueba de profundidad saca la suelta de la grande en cada imagen: desde ahí, cada una tiene lo suyo
    fondo = _ps2_marco(p + 48, 2) + [(0x4E, z)] + _ps2_caja(rojo, 0, 0, 128, 32) + [(0x4E, z | 1 << 32)]
    saca = lambda pagina: _ps2_marco(pagina, 2) + [(0x47, 0x50000)] + _ps2_caja(rojo, 0, 0, 64, 32, 0xFFFFFF) + [(0x47, 0x30000)]
    grande = lambda pagina: _ps2_marco(pagina, 2) + _ps2_caja(verde, 0, 0, 128, 32)
    alfa = fondo + saca(p + 1) + grande(p) + _ps2_marco(p + 1, 2) + [(0x4C, (p + 1) | 2 << 16 | 0xFFFFFF << 32)] + _ps2_caja(rojo, 0, 0, 64, 32)
    trozos = saca(p + 9) + grande(p + 8) + _ps2_marco(p + 9, 2) + _ps2_caja(verde, 0, 0, 32, 8) + _ps2_caja(verde, 32, 8, 64, 32)
    ancha = (_ps2_marco(p + 17, 2) + _ps2_caja(verde, 0, 0, 128, 32) + _ps2_marco(p + 16, 2) + _ps2_caja(rojo, 0, 0, 64, 32) + _ps2_caja(verde, 64, 0, 128, 32) +
             lee(p + 16, (64, 0, 128, 32)))
    tercera = (_ps2_marco(p + 24, 4) + _ps2_caja(rojo, 0, 0, 256, 32) + _ps2_marco(p + 27, 4) + _ps2_caja(verde, 0, 0, 64, 32) +
               lee(p + 25, (128, 0, 192, 32), 4))
    return _ps2_ad(PS2_GIF[:10] + _ps2_franjas([
        (alfa, imagen(p), (64, 0, 128, 32)),
        (trozos, imagen(p + 8), (64, 0, 128, 32)),
        (ancha, imagen(p + 17), (0, 0, 128, 32)),
        (tercera, imagen(p + 24, 4), (192, 0, 256, 32)),
    ]), eop=True)


# Texturas en el hueco de una imagen (v0.146.0), como Burnout 3: el brillo ocupa 160 columnas de una memoria de 192, y en las
# que sobran hay texturas y paletas. Por páginas parecían dibujadas y la app esperaba a la tarjeta gráfica para leerlas. Cinco
# franjas: una textura en el hueco; una paleta; una textura en el hueco de una imagen de 16 bits; lo dibujado al lado de un hueco
# que se vuelve a subir después de usarlo, y una textura mitad dibujada y mitad subida. Las subidas van en la lista, como bytes
def _ps2_huecos() -> bytes:
    p, verde, rojo = PS2_PAGINA_DIBUJADO, 0x8000FF00, 0x800000FF
    solido = lambda color, bloque, ancho, alto: _ps2_imagen(struct.pack('<I', color) * (ancho * alto), bloque, ancho, alto, 0, False)
    tex = lambda bloque, ancho, alto=5, psm=0: bloque | 1 << 14 | psm << 20 | ancho << 26 | alto << 30 | PS2_TEX
    brillo = lambda pagina, color: _ps2_marco(pagina, 3) + _ps2_caja(color, 0, 0, 160, 32)
    usa = lambda t: _ps2_marco(p + 40, 1) + _ps2_con_textura(t, (0, 0, 32, 32), (0, 0, 32, 32))
    hueco = lambda pagina: (pagina + 2) * 32 + 16
    indices = _ps2_imagen(bytes(64 * 32), (p + 41) * 32, 64, 32, 0x13, False)
    con_paleta = tex((p + 41) * 32, 6, 5, 0x13) | hueco(p + 4) << 37 | 1 << 61
    de16 = _ps2_imagen(struct.pack('<H', 0x83E0) * (32 * 32), (p + 10) * 32 + 8, 32, 32, 2, False)
    marco16 = _ps2_marco(p + 8, 3, 2) + _ps2_caja(rojo, 0, 0, 160, 32)
    lista = PS2_GIF[:10] + _ps2_franjas([
        ([solido(verde, hueco(p), 32, 32)] + brillo(p, rojo), tex(hueco(p), 5), (0, 0, 32, 32)),
        ([indices, solido(verde, hueco(p + 4), 16, 16)] + brillo(p + 4, rojo), con_paleta, (0, 0, 64, 32)),
        ([de16] + marco16, tex((p + 10) * 32 + 8, 5, 5, 2), (0, 0, 32, 32)),
        ([solido(rojo, (p + 18) * 32, 64, 32)] + brillo(p + 16, verde) + usa(tex(hueco(p + 16), 5)) + [solido(rojo, hueco(p + 16), 32, 32)],
         tex((p + 18) * 32, 5), (0, 0, 32, 32)),
        ([solido(rojo, (p + 22) * 32, 64, 32), solido(verde, hueco(p + 20), 32, 32)] + brillo(p + 20, verde), tex((p + 22) * 32, 6), (0, 0, 64, 32)),
    ])
    paquete, seguidos = b'', []
    for cosa in lista + [None]:
        if isinstance(cosa, tuple):
            seguidos.append(cosa)
            continue
        paquete += _ps2_ad(seguidos, eop=cosa is None) + (cosa or b'')
        seguidos = []
    return paquete


# Copias dentro de la memoria de la GS entre dos formatos (v0.148.0), como las letras de Jak and Daxter: de 4 bits a los dos
# lados del byte de arriba de una profundidad de 24 bits, que se escribe antes y después. Seis franjas: esos dos, de 8 bits al
# byte de arriba, de 16 bits a los otros 16, un trozo de una imagen que solo tiene la tarjeta gráfica y otro dentro de la
# misma textura. Las texturas son verdes solo en el rectángulo que se lee, para que un punto de otro sitio salga rojo
def _ps2_copia() -> bytes:
    p, t, verde, rojo = PS2_PAGINA_DIBUJADO, PS2_BLOQUE_TEXTURAS, 0x8000FF00, 0x800000FF
    dentro = lambda x, y, si, no: si if 16 <= x < 112 and 8 <= y < 24 else no
    de4 = lambda bloque, si: _ps2_imagen4(bytes(dentro(x, y, si, 5) | dentro(x + 1, y, si, 5) << 4 for y in range(32) for x in range(0, 128, 2)), bloque, 128, 32)
    paleta = lambda bloque, si, lado, alto: _ps2_imagen(b''.join(struct.pack('<I', verde if i == si else rojo) for i in range(lado * alto)), bloque, lado, alto, 0, False)
    copia = lambda de, psm, a, psm2, ancho, zona, xy=(0, 0): [(0x50, de | ancho << 16 | psm << 24 | a << 32 | ancho << 48 | psm2 << 56),
                                                             (0x51, zona[0] | zona[1] << 16 | xy[0] << 32 | xy[1] << 48), (0x52, zona[2] | zona[3] << 32), (0x53, 2)]
    tex = lambda bloque, psm, ancho=2, tw=7, cbp=0: bloque | ancho << 14 | psm << 20 | tw << 26 | 5 << 30 | PS2_TEX | (cbp << 37 | 1 << 61 if cbp else 0)
    z = lambda lejos: [(0x4C, (p + 16) | 2 << 16 | 0xFFFFFFFF << 32), (0x40, 127 << 16 | (31 << 16) << 32), (0x4E, p | 1 << 24)] + _ps2_caja(0, 0, 0, 128, 32, lejos) + [(0x4E, 140 | 1 << 32)]
    en8 = _ps2_imagen(bytes(dentro(x, y, 3, 5) for y in range(32) for x in range(128)), t + 64, 128, 32, 0x13, False)
    en16 = _ps2_imagen(b''.join(struct.pack('<H', 0x83E0 if x < 56 and y < 28 else 0x801F) for y in range(32) for x in range(64)), t + 96, 64, 32, 2, False)
    uv = (16, 8, 112, 24)
    lista = PS2_GIF[:10] + _ps2_franjas([
        ([de4(t, 1), de4(t + 32, 2), en8, en16, paleta(t + 128, 1, 8, 2), paleta(t + 129, 2, 8, 2), paleta(t + 132, 3, 16, 16)] + z(0x123456) +
         copia(t, 0x14, p * 32, 0x24, 2, (0, 0, 128, 32)) + copia(t + 32, 0x14, p * 32, 0x2C, 2, (0, 0, 128, 32)) + z(0x654321), tex(p * 32, 0x24, cbp=t + 128), uv),
        ([], tex(p * 32, 0x2C, cbp=t + 129), uv),
        (copia(t + 64, 0x13, (p + 4) * 32, 0x1B, 2, (0, 0, 128, 32)), tex((p + 4) * 32, 0x1B, cbp=t + 132), uv),
        (copia(t + 96, 2, (p + 6) * 32, 0xA, 1, (0, 0, 64, 32)), tex((p + 6) * 32, 0xA, 1, 6), (0, 0, 56, 28)),
        (_ps2_marco(p + 8, 2, filas=32) + _ps2_caja(rojo, 0, 0, 64, 32) + _ps2_caja(verde, 64, 0, 128, 32) + copia((p + 9) * 32, 0, (p + 12) * 32, 0, 1, (0, 0, 64, 32)),
         tex((p + 12) * 32, 0, 1, 6), (0, 0, 64, 32)),
        (copia(t + 64, 0x13, t + 64, 0x13, 2, (16, 8, 48, 16), (72, 16)), tex(t + 64, 0x13, cbp=t + 132), (72, 16, 120, 32)),
    ])
    paquete, seguidos = b'', []
    for cosa in lista + [None]:
        if isinstance(cosa, tuple):
            seguidos.append(cosa)
            continue
        paquete += _ps2_ad(seguidos, eop=cosa is None) + (cosa or b'')
        seguidos = []
    return paquete


# Las 81 mezclas de la GS, ((A - B) * C >> 7) + D, con FIX a 0x40, 0x80 y 0xFF (v0.131.0): a Play! le faltaban varias, como
# (Cs - Cd) * FIX, la de los brillos de Burnout 3, y WebGL no multiplica por más de 1. Un cuadro de 16 x 16 puntos por mezcla
# y valor, en filas de 40, que la prueba de navegador compara con la cuenta
PS2_MEZCLA = ((0x60, 0x90, 0x20, 0x60), (0x30, 0x50, 0xA0, 0x40))   # lo que se dibuja y lo que hay: rojo, verde, azul y alfa


def _ps2_mezclas() -> list:
    encima, debajo = (r | g << 8 | b << 16 | a << 24 | 0x3F800000 << 32 for r, g, b, a in PS2_MEZCLA)
    lista = PS2_GIF[:10] + [(0x46, 1), (0x01, debajo), (0x05, 16 << 4 << 16), (0x05, (16 + 112) << 4 << 16 | 640 << 4),
                            (0x00, 6 | 1 << 6), (0x01, encima)]
    for n in range(243):
        x, y, fix = n % 40 * 16, 16 + n // 40 * 16, (0x40, 0x80, 0xFF)[n // 81]
        a, b, c, d = n % 81 // 27, n % 27 // 9, n % 9 // 3, n % 3
        lista += [(0x42, a | b << 2 | c << 4 | d << 6 | fix << 32), (0x05, y << 4 << 16 | x << 4), (0x05, (y + 16) << 4 << 16 | (x + 16) << 4)]
    return lista + [(0x42, 0x44), (0x00, 6), PS2_GIF[10], PS2_GIF[11], PS2_GIF[12]]


# Objetos pintados en capas (v0.135.0), como Need for Speed: Most Wanted y Viewtiful Joe: cada uno manda sus triángulos con su
# color y otra vez, los mismos, con la luz y el brillo sumando. La app junta las capas de muchos objetos. Una fila de cuadros
# de 16 x 16 por caso, con objetos delante y detrás, que la prueba de navegador compara con hacer los dibujos de uno en uno.
# Cada dibujo es (qué, distancia): b, tapa; s, suma; z, suma y escribe la profundidad; h, la prueba de alfa lo quita entero;
# m, tapa solo el rojo; t, transparente
PS2_CAPAS = ('b1 s1 z1 b2 s2 z2', 'b2 s2 z2 b1 s1 z1', 'b1 s1 s1 b1 s1 s1', 'b1 s1 h3 s3 b2 s2', 'b1 s1 s1 m2 s2 s2', 'b1 s1 s1 t2 s2 s2',
             'b1 s1 s1 s1 s1 s1 b2 s2')


# Con «vanas» (v0.146.0), como lo hace Need for Speed: Most Wanted: antes, un dibujo en otra imagen deja puesta la memoria de la
# pantalla como profundidad, sin probarla ni escribirla, y todos los objetos llevan una prueba de alfa que nunca quita nada
def _ps2_capas(vanas: bool = False) -> list:
    con_z, sin_z = (0x4E, 140), (0x4E, 140 | 1 << 32)
    antes = [*PS2_GIF[2:7], (0x4E, 1 << 32), *_ps2_marco(PS2_PAGINA_DIBUJADO, 10), *_ps2_caja(0x80808080, 0, 0, 16, 16)] if vanas else []
    pasa = lambda n, k: 1 | 5 << 1 | (0x40 if (n + k) % 3 == 0 else 0) << 4 if vanas else 0
    lista = antes + PS2_GIF[:10] + [con_z, (0x01, 0x80000000 | 0x3F800000 << 32), (0x05, 16 << 4 << 16), (0x05, (16 + 112) << 4 << 16 | 640 << 4)]
    for n in range(280):
        x, y = n % 40 * 16, 16 + n // 40 * 16
        for k, (que, lejos) in enumerate(PS2_CAPAS[n // 40].split()):
            r, g, b = (n * 5 + k * 37) & 0x7F, (n * 11 + k * 53) & 0x7F, (n * 3 + k * 71) & 0x7F
            z = int(lejos) * 0x1000
            lista += [(0x4C, 10 << 16 | (0xFFFFFF00 << 32 if que == 'm' else 0)), sin_z if que in 'st' else con_z,
                      (0x47, 0x50000 | (1 | 5 << 1 | 0x80 << 4 if que == 'h' else pasa(n, k))), (0x42, 0x44 if que == 't' else 0x48),
                      (0x00, 3 | (1 << 6 if que in 'szt' else 0)), (0x01, r | g << 8 | b << 16 | (0x80 if que in 'bm' else 0x40) << 24 | 0x3F800000 << 32)]
            esquina = lambda i, j: (0x05, (y + 16 * j) << 4 << 16 | (x + 16 * i) << 4 | (z + 8 * i + 4 * j) << 32)
            lista += [esquina(0, 0), esquina(1, 0), esquina(0, 1), esquina(1, 0), esquina(0, 1), esquina(1, 1)]
    return lista + [PS2_GIF[0], sin_z, PS2_GIF[4], (0x42, 0x44), (0x00, 6), PS2_GIF[10], PS2_GIF[11], PS2_GIF[12]]


# Dibujos que solo pintan donde el alfa de la imagen lo dice (v0.138.0), como los coches de Gran Turismo 4: muchos objetos
# seguidos, cada uno con varias pasadas que leen lo que han dejado las de antes. La app hace de una vez las copias de los que
# no se tocan. Un cuadro por caso, que la prueba de navegador compara con hacer los dibujos de uno en uno. Cada dibujo es
# (qué, alfa que deja: 8, puesto, o 4): b, siempre; n, donde está puesto; o, donde no; d, donde no y sumando por ese alfa
# El registro de la mezcla lleva el número de la pasada en su valor fijo, que nadie lee: sin eso, dos pasadas seguidas con lo mismo
# irían en un solo dibujo, y la segunda no vería el alfa de la primera (como en Play!, también antes de juntar las copias)
PS2_ESPERAS = ('b8 n4 n8', 'b4 o8 o4', 'b8 n4 b8 n4', 'b4 d4 o8 d4', 'b8 n4 o8 n8 o4', 'b4 b8 n8 n4 o4', 'b8 o4 n4 d8 n8')


def _ps2_esperas() -> list:
    lista = PS2_GIF[:10] + [(0x01, 0x40000000 | 0x3F800000 << 32), (0x05, 16 << 4 << 16), (0x05, (16 + 112) << 4 << 16 | 640 << 4)]
    for fila, caso in enumerate(PS2_ESPERAS):
        pasos = [(columna, k) for columna in range(40) for k in range(len(caso.split()))]
        if fila % 2:
            pasos.sort(key=lambda p: (p[0] // 8, p[1], p[0]))     # en grupos de ocho objetos, una pasada de todos y la siguiente
        for columna, k in pasos:
            que, alfa = caso.split()[k]
            n, x, y = fila * 40 + columna, columna * 16, 16 + fila * 16
            r, g, b = (n * 5 + k * 37) & 0x7F, (n * 11 + k * 53) & 0x7F, (n * 3 + k * 71) & 0x7F
            lista += [(0x47, {'b': 0x30000, 'n': 0x3C000}.get(que, 0x34000)), (0x42, 2 << 2 | 1 << 4 | 1 << 6 | k << 32),
                      (0x00, 3 | (1 << 6 if que == 'd' else 0)), (0x01, r | g << 8 | b << 16 | int(alfa) << 28 | 0x3F800000 << 32)]
            esquina = lambda i, j: (0x05, (y + 2 + 12 * j) << 4 << 16 | (x + 2 + 12 * i) << 4)
            lista += [esquina(0, 0), esquina(1, 0), esquina(0, 1), esquina(1, 0), esquina(0, 1), esquina(1, 1)]
    return lista + [PS2_GIF[4], (0x42, 0x44), (0x00, 6), PS2_GIF[10], PS2_GIF[11], PS2_GIF[12]]


# Imágenes pequeñas dibujadas a la vez que la pantalla (v0.138.0), como los reflejos de los coches de Need for Speed: Most
# Wanted y Burnout 3: un trozo en la pantalla, otro en una imagen, otro en otra... La app junta lo de cada una. Cinco filas de
# 40 cuadros que la prueba de navegador compara: la primera, los de la pantalla; las dos siguientes, lo dibujado mientras en
# cada imagen; la cuarta, una imagen que se lee, se vuelve a pintar y se vuelve a leer (arriba lo primero y abajo lo segundo),
# y la quinta, una imagen que lee la pantalla justo antes de que cambie (a la izquierda, lo que había)
def _ps2_apartes() -> list:
    a, b = PS2_PAGINA_DIBUJADO, PS2_PAGINA_DIBUJADO + 4
    color = lambda n, k: 0x80 << 24 | ((n * 5 + k * 37) & 0x7F) | ((n * 11 + k * 53) & 0x7F) << 8 | ((n * 3 + k * 71) & 0x7F) << 16
    pantalla = [PS2_GIF[0], PS2_GIF[3]]
    imagen = lambda p: p * 32 | 1 << 14 | 6 << 26 | 6 << 30 | PS2_TEX
    lista = PS2_GIF[:10] + [(0x08, 0), (0x42, 0x44)]
    sitio = lambda n: (n % 40 * 16, 16 + n // 40 * 16)
    trozo = lambda c: (c % 8 * 8, c // 8 * 8, c % 8 * 8 + 8, c // 8 * 8 + 8)
    for c in range(40):
        x, y = sitio(c)
        lista += pantalla + _ps2_caja(color(c, 0), x, y, x + 16, y + 16)
        lista += _ps2_marco(a, 1) + _ps2_caja(color(c, 1), *trozo(c)) + _ps2_marco(b, 1) + _ps2_caja(color(c, 2), *trozo(c))
    lista += pantalla
    for c in range(80):
        x, y = sitio(40 + c)
        lista += _ps2_con_textura(imagen(a if c < 40 else b), trozo(c % 40), (x, y, x + 16, y + 16))
    for c in range(40):
        x, y = sitio(120 + c)
        for k in (0, 1):
            lista += _ps2_marco(a, 1) + _ps2_caja(color(120 + c, k), 0, 0, 16, 16) + pantalla + \
                _ps2_con_textura(imagen(a), (0, 0, 16, 8), (x, y + 8 * k, x + 16, y + 8 * k + 8))
    for c in range(40):
        x, y = sitio(160 + c)
        lista += _ps2_caja(color(160 + c, 0), x, y, x + 16, y + 16) + _ps2_marco(b, 1) + \
            _ps2_con_textura(10 << 14 | 10 << 26 | 9 << 30 | PS2_TEX, (x, y, x + 16, y + 16), (0, 0, 16, 16)) + pantalla + \
            _ps2_caja(color(160 + c, 1), x, y, x + 16, y + 16) + _ps2_con_textura(imagen(b), (0, 0, 8, 16), (x, y, x + 8, y + 16))
    return lista + [(0x00, 6), PS2_GIF[10], PS2_GIF[11], PS2_GIF[12]]


# La misma zona de profundidad con dos formatos (v0.130.0), como Need for Speed: Most Wanted: 24 bits en las carreras y 16 en
# los menús, que ocupan la mitad, con texturas en la otra mitad. En cada imagen, una esquina en 24 bits, y después cuatro
# veces toda la pantalla en 16 (z = 0xFF) y una franja del cuadrado del centro con una textura verde que está detrás de la
# zona de 16 bits, pero dentro de la que tendría en 24. Si la app se queda con el primer formato, cada textura pide de vuelta
# la profundidad y la escribe encima: 0x0000FF, rojo
def _ps2_formatos_z() -> bytes:
    bloque = (140 + 90) * 32
    verde = struct.pack('<I', 0x8000FF00) * (64 * 64)
    sube = _ps2_ad([(0x50, (bloque << 32) | (1 << 48)), (0x51, 0), (0x52, 64 | 64 << 32), (0x53, 0)]) + struct.pack('<QQ', len(verde) // 16 | 2 << 58, 0) + verde
    tex0 = bloque | 1 << 14 | 6 << 26 | 6 << 30 | 1 << 34 | 1 << 35   # 64 x 64, 32 bits, calco
    sin_imagen, con_imagen = (0x4C, 10 << 16 | 0xFFFFFFFF << 32), (0x4C, 10 << 16)
    pinta = lambda formato, x, y: [sin_imagen, (0x4E, 140 | formato << 24), (0x47, 0x30000), (0x00, 6),
                                   (0x05, 0 | 0xFF << 32), (0x05, (y << 4) << 16 | x << 4 | 0xFF << 32)]
    lista = pinta(1, 16, 16)
    for i in range(4):
        lista += pinta(2, 640, 448) + [
            con_imagen, (0x4E, 140 | 2 << 24 | 1 << 32), (0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
            (0x03, 8 | 8 << 16), (0x05, ((144 + i * 40) << 4) << 16 | 240 << 4),
            (0x03, 56 << 4 | 56 << 4 << 16), (0x05, ((184 + i * 40) << 4) << 16 | 400 << 4)]
    return _ps2_ad(PS2_GIF[:10]) + sube + _ps2_ad(lista + [(0x4E, 140 | 1 << 32), (0x00, 6)], eop=True)


# El alfa de lo dibujado como índice de una paleta (v0.98.0, PSMT8H), como las sombras y los brillos de muchos juegos
# (Yakuza): pinta una zona aparte con el rojo a 0x10, media con el alfa 0x40 y media con 0x80, y la usa como textura
# para el cuadrado del centro. La paleta es verde en esos dos índices y roja en los demás. Play! pide leer el alfa
# con TEXTURE_SWIZZLE, que WebGL no tiene: leía el rojo (índice 0x10) y el cuadrado salía rojo
def _ps2_alfa_indice() -> bytes:
    paleta = b''.join(struct.pack('<I', 0x8000FF00 if i in (0x40, 0x80) else 0x800000FF) for i in range(256))
    p = PS2_PAGINA_DIBUJADO
    zona = [
        (0x4C, p | 2 << 16), (0x40, 127 << 16 | (63 << 16) << 32),      # FRAME_1 (128 de ancho, 32 bits) y SCISSOR_1
        (0x01, 0x40000010 | 0x3F800000 << 32), (0x05, 0), (0x05, (64 << 4) << 16 | 64 << 4),
        (0x01, 0x80000010 | 0x3F800000 << 32), (0x05, 64 << 4), (0x05, (64 << 4) << 16 | 128 << 4),
        PS2_GIF[0], PS2_GIF[3],                                          # vuelta a la imagen
    ]
    tex0 = p * 32 | 2 << 14 | 0x1B << 20 | 7 << 26 | 6 << 30 | 1 << 34 | 1 << 35 | PS2_BLOQUE_TEXTURAS << 37 | 1 << 61
    cuadrado = [
        (0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
        (0x03, 0), (0x05, (144 << 4) << 16 | 240 << 4),
        (0x03, (128 << 4) | (64 << 4) << 16), (0x05, (304 << 4) << 16 | 400 << 4),
    ]
    return _ps2_ad(PS2_GIF[:10]) + _ps2_imagen(paleta, PS2_BLOQUE_TEXTURAS, 16, 16, 0x00, False) + _ps2_ad(zona + cuadrado, eop=True)


# Un trozo de lo dibujado usado como textura (v0.119.0), como Beyond Good & Evil: pinta una zona aparte de 256 de ancho y usa
# como textura de 128 x 64 lo que empieza en su sexta página (columna 64, fila 32). El cuadrado del centro son cuatro cuartos
# verdes: en cada mitad, uno que solo sale verde si la textura es la de lo dibujado (debajo es rojo) y otro que solo lo es si
# su alfa, 0x40, no pasa de 0x60 (la app guarda el alfa al doble). Entre la mitad de arriba y la de abajo, la zona se pinta al
# revés: con la copia de antes, la de abajo saldría roja
def _ps2_ventana() -> list:
    verde, rojo = 0x8000FF00 | 0x3F800000 << 32, 0x800000FF | 0x3F800000 << 32
    rojo_transparente = 0x400000FF | 0x3F800000 << 32
    p = PS2_PAGINA_DIBUJADO
    caja = lambda color, x0, y0, x1, y1: [(0x01, color), (0x05, y0 << 4 << 16 | x0 << 4), (0x05, y1 << 4 << 16 | x1 << 4)]
    tex0 = (p + 5) * 32 | 4 << 14 | 7 << 26 | 6 << 30 | 1 << 34 | 1 << 35   # 256 de ancho, 32 bits, 128 x 64, calco
    def zona(izquierda: int, derecha: int) -> list:
        return [
            (0x4C, p | 4 << 16), (0x40, 255 << 16 | (95 << 16) << 32), (0x47, 0x30000), (0x00, 6),   # FRAME_1, SCISSOR_1, TEST_1 y PRIM
            *caja(0x80FF0000 | 0x3F800000 << 32, 0, 0, 256, 96), *caja(izquierda, 64, 32, 128, 96), *caja(derecha, 128, 32, 192, 96),
            PS2_GIF[0], PS2_GIF[3],
        ]
    def mitad(y: int, izquierda: int, derecha: int) -> list:
        return [
            *caja(izquierda, 240, y, 320, y + 80), *caja(derecha, 320, y, 400, y + 80),
            (0x47, 0x30000 | 1 | 5 << 1 | 0x60 << 4),      # TEST_1: solo con el alfa de 0x60 o más
            (0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
            (0x03, 0), (0x05, y << 4 << 16 | 240 << 4), (0x03, 128 << 4 | 64 << 4 << 16), (0x05, (y + 80) << 4 << 16 | 400 << 4),
        ]
    return PS2_GIF[:10] + zona(verde, rojo_transparente) + mitad(144, rojo, verde) + zona(rojo_transparente, verde) + \
        mitad(224, verde, rojo) + [(0x47, 0x30000)]


# Texturas distintas en el mismo sitio de la memoria de la GS (v0.114.0), como Los Simpson: Hit & Run: el juego sube cada
# una encima de la anterior justo antes de dibujar con ella, y en cada imagen otra vez las mismas. El cuadrado del centro
# son 16 franjas de 10 filas. Arriba, ocho con cuatro texturas verdes que se repiten y, entre una y otra, una roja que se
# dibuja fuera del centro. Abajo, una textura de 64 x 256 que empieza roja y se rellena de verde a trozos de una página
# (64 x 32), dibujando con cada uno. Si la app usara la textura de antes, la franja saldría roja
def _ps2_mismo_sitio() -> bytes:
    liso = lambda color, filas: struct.pack('<I', color) * (64 * filas)
    tex0 = lambda alto: PS2_BLOQUE_TEXTURAS | 1 << 14 | 6 << 26 | alto << 30 | 1 << 34 | 1 << 35   # 64 de ancho, 32 bits, calco
    def dibuja(alto: int, x0: int, y0: int, x1: int, y1: int, v0: int, v1: int) -> bytes:
        return _ps2_ad([(0x3F, 0), (0x06, tex0(alto)), (0x00, 6 | 1 << 4 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
                        (0x03, 8 | v0 << 4 << 16), (0x05, (y0 << 4) << 16 | x0 << 4),
                        (0x03, 56 << 4 | v1 << 4 << 16), (0x05, (y1 << 4) << 16 | x1 << 4)])
    sube = lambda datos, filas, y=0: _ps2_ad([(0x50, (PS2_BLOQUE_TEXTURAS << 32) | (1 << 48)), (0x51, y << 48),
                                              (0x52, 64 | filas << 32), (0x53, 0)]) + struct.pack('<QQ', len(datos) // 16 | 2 << 58, 0) + datos
    rojo = 0x800000FF
    paquete = _ps2_ad(PS2_GIF[:10])
    for i in range(8):
        paquete += sube(liso(rojo, 32), 32) + dibuja(5, 40, 40, 100, 100, 2, 30)
        paquete += sube(liso(0x8000F800 + (i % 4), 32), 32) + dibuja(5, 240, 144 + i * 10, 400, 154 + i * 10, 2, 30)
    paquete += sube(liso(rojo, 256), 256) + dibuja(8, 40, 340, 100, 400, 2, 250)
    for i in range(8):
        paquete += sube(liso(0x8000F810 + i, 32), 32, i * 32)
        paquete += dibuja(8, 240, 224 + i * 10, 400, 234 + i * 10, i * 32 + 2, i * 32 + 30)
    return paquete + _ps2_ad([(0x47, 0x30000)], eop=True)


# Una hoja de letras (v0.173.0), como los menús de Berserk: el juego escribe cada letra en un hueco de una hoja grande y la
# dibuja recortando la textura a ese hueco. El cuadrado del centro son 40 letras verdes en 5 filas, con hojas de 4 y de 8 bits,
# como rectángulos y como triángulos con perspectiva. Los huecos se vuelven a usar: antes de cada letra verde, en el suyo se
# escribe y se dibuja (fuera del centro) una roja, y el borde de cada hueco es rojo. Si la app usara la letra de antes u otro
# trozo de la hoja, saldría roja
def _ps2_letras() -> bytes:
    hoja4, hoja8 = PS2_BLOQUE_TEXTURAS, PS2_BLOQUE_TEXTURAS + 256
    clut = PS2_BLOQUE_TEXTURAS + 256 + 64
    q = lambda x: struct.unpack('<I', struct.pack('<f', x))[0]
    # 4 bits, 256 x 512; 8 bits, 128 x 128. Con filtro, y TEX1 con los dos en lineal
    tex0 = lambda de8: (hoja8 | 2 << 14 | 0x13 << 20 | 7 << 26 | 7 << 30 if de8 else hoja4 | 4 << 14 | 0x14 << 20 | 8 << 26 | 9 << 30) | 1 << 34 | 1 << 35 | clut << 37 | 1 << 61
    colores = [0x800000FF, 0x8000FF00, 0x8008F808, 0x8010F010, 0x8000F008] + [0x800000FF] * 251
    paquete = _ps2_ad(PS2_GIF[:10]) + _ps2_imagen(struct.pack('<256I', *colores), clut, 16, 16, 0x00, False)
    def letra(i: int, color: int, x: int, y: int) -> bytes:
        de8 = (i // 8) in (2, 3)
        hueco = i % 8
        hx, hy = (32 * (hueco % 4), 28 * (hueco // 4)) if de8 else (32 * hueco, 28 * (1 + i // 8))
        ancho, alto = (128, 128) if de8 else (256, 512)
        dentro = lambda u, v: 3 <= u < 27 and 2 <= v < 25
        puntos = [color if dentro(u, v) else 0 for v in range(28) for u in range(32)]
        datos = bytes(puntos) if de8 else bytes(puntos[k] | puntos[k + 1] << 4 for k in range(0, len(puntos), 2))
        sube = _ps2_ad([(0x50, (hoja8 if de8 else hoja4) << 32 | (2 if de8 else 4) << 48 | (0x13 if de8 else 0x14) << 56), (0x51, hx << 32 | hy << 48),
                        (0x52, 32 | 28 << 32), (0x53, 0)]) + struct.pack('<QQ', len(datos) // 16 | 2 << 58, 0) + datos
        recorte = 2 | 2 << 2 | (hx + 3) << 4 | (hx + 26) << 14 | (hy + 2) << 24 | (hy + 24) << 34
        lista = [(0x3F, 0), (0x06, tex0(de8)), (0x14, 0x60), (0x08, recorte)]
        # Las coordenadas se salen del hueco: el recorte las deja dentro
        u0, v0, u1, v1 = hx + 1, hy + 1, hx + 29, hy + 27
        if (i // 8) % 2 == 0:
            lista += [(0x00, 6 | 1 << 4 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
                      (0x03, u0 << 4 | v0 << 20), (0x05, y << 20 | x << 4), (0x03, u1 << 4 | v1 << 20), (0x05, (y + 32) << 20 | (x + 20) << 4)]
        else:
            lista += [(0x00, 4 | 1 << 4), (0x01, 0x80808080 | q(0.5) << 32)]
            for px, py, u, v in ((x, y, u0, v0), (x + 20, y, u1, v0), (x, y + 32, u0, v1), (x + 20, y + 32, u1, v1)):
                lista += [(0x02, q(u / ancho * 0.5) | q(v / alto * 0.5) << 32), (0x05, py << 20 | px << 4)]
        return sube + _ps2_ad(lista)
    for i in range(40):
        paquete += letra(i, 0, 60, 60) + letra(i, 1 + i % 4, 240 + 20 * (i % 8), 144 + 32 * (i // 8))
    return paquete + _ps2_ad([(0x08, 0), (0x47, 0x30000)], eop=True)


# Pintar solo el alfa de la imagen (v0.173.0), como los marcadores y el mapa de Berserk: el juego pone de FRAME la misma memoria
# con el formato de los 8 bits altos (PSMT8H), que en la GS escribe el alfa y deja el color. Play! lo tomaba por otra imagen y
# pisaba trozos de la de verdad. Cuatro franjas, verdes si todo va bien: el alfa escrito así en dos piezas y un verde que se
# mezcla con él encima de un rojo; el color, intacto debajo de lo escrito; lo mismo con los 4 bits más altos (PSMT4HH); y
# letreros vacíos, de tamaño cero, con la propia imagen puesta de profundidad (daban por borrada su memoria)
def _ps2_solo_altos() -> list:
    verde, rojo, p = 0x0000FF00, 0x000000FF, PS2_PAGINA_DIBUJADO
    altos = lambda psm: (0x4C, 10 << 16 | psm << 24)
    normal = PS2_GIF[0]
    mezcla = lambda *caja: [(0x42, 0x54), (0x00, 6 | 1 << 6), *_ps2_caja(verde | 0x80 << 24, *caja)[1:], (0x00, 6)]   # (Cs - Cd) * Ad + Cd
    return PS2_GIF[:10] + [
        *_ps2_caja(rojo, 240, 144, 400, 184), altos(0x1B), *_ps2_caja(rojo | 0x80 << 24, 240, 144, 320, 184), *_ps2_caja(0x80 << 24, 320, 144, 400, 184),
        normal, *mezcla(240, 144, 400, 184),
        *_ps2_caja(verde, 240, 184, 400, 224), altos(0x1B), *_ps2_caja(rojo | 0x80 << 24, 250, 190, 390, 218),
        normal, *_ps2_caja(verde, 240, 224, 400, 264), altos(0x2C), *_ps2_caja(rojo | 0x80 << 24, 250, 230, 390, 258),
        # Dos páginas, una debajo de otra, que se leen con otro ancho: de la memoria, y no de la imagen
        *_ps2_marco(p, 1), (0x42, 0x44), *_ps2_caja(verde | 0x80 << 24, 0, 0, 64, 64), (0x4E, p | 1 << 24 | 1 << 32), (0x47, 0x33001),
        *_ps2_caja(verde | 0x80 << 24, 0, 0, 64, 64), (0x47, 0x30000), *_ps2_caja(0, 20, 30, 20, 30), (0x47, 0x33001), *_ps2_caja(0, 30, 30, 40, 30),
        PS2_GIF[1], PS2_GIF[3], normal, (0x3F, 0), (0x47, 0x30000), (0x08, 0),
        *_ps2_con_textura(p * 32 | 2 << 14 | 7 << 26 | 5 << 30 | PS2_TEX, (2, 2, 126, 30), (240, 264, 400, 304)), (0x00, 6), PS2_GIF[1]]


# Una hoja de iconos guardada en el alfa de una imagen (v0.176.0), como el marcador de Berserk: índices de 8 bits (PSMT8H) en el
# byte que el color no toca. Encima se dibuja solo el color y, después, el alfa de un trozo. Cuatro franjas, verdes si todo va
# bien: una página con el alfa escrito en una sola fila (el resto de sus índices, de más de 0x80, tiene que seguir), otra con
# el alfa escrito entero, otra sin tocar y otra con dos trozos sueltos de la misma columna
def _ps2_alfa_fila() -> bytes:
    p, clut = PS2_PAGINA_DIBUJADO, PS2_BLOQUE_TEXTURAS + 32
    colores = [0x800000FF] * 256
    colores[0xE8] = colores[0x40] = 0x8000FF00   # las entradas 0xF0 y 0x40 (los bits 3 y 4 van cambiados)
    indices = bytes((0x10 if 32 <= y < 64 else 0xF0) for y in range(128) for _ in range(128))
    alfa = lambda color, *caja: _ps2_caja(color << 24, *caja)
    tex0 = p * 32 | 2 << 14 | 0x1B << 20 | 7 << 26 | 7 << 30 | PS2_TEX | clut << 37 | 1 << 61
    lista = [*_ps2_marco(p, 2, mascara=0xFF000000, filas=128), (0x47, 0x30000), *_ps2_caja(0x00402010, 0, 0, 128, 128),
             *_ps2_marco(p, 2, mascara=0x00FFFFFF, filas=128), *alfa(0x80, 0, 0, 128, 1), *alfa(0x40, 0, 32, 128, 64),
             *alfa(0x40, 0, 96, 128, 100), *alfa(0x40, 0, 124, 128, 128), PS2_GIF[0], PS2_GIF[1], PS2_GIF[3], (0x3F, 0), (0x47, 0x30000), (0x08, 0), (0x42, 0x44)]
    for i in range(4):
        # De la última, solo los puntos de los dos trozos: lo de en medio lo cubre el mismo rectángulo
        filas = (2, 30) if i < 3 else (1, 3)
        lista += _ps2_con_textura(tex0, (2, 32 * i + filas[0], 126, 32 * i + filas[1]), (240, 144 + 40 * i, 400, 184 + 40 * i))
    return _ps2_ad(PS2_GIF[:10]) + _ps2_imagen(indices, p * 32, 128, 128, 0x1B, False) \
        + _ps2_imagen(struct.pack('<256I', *colores), clut, 16, 16, 0x00, False) + _ps2_ad(lista + [(0x00, 6), PS2_GIF[1]], eop=True)


# Un dibujo repetido con la prueba de alfa de destino (v0.121.0), como los reflejos de los coches de Los Simpson: Hit & Run:
# cada pieza va opaca y con su alfa como máscara, y después otra vez entera, con otro color, solo donde el bit 7 del alfa está
# puesto (arriba, DATM 1) o no (abajo, DATM 0). El cuadrado del centro son cuatro cuartos verdes: a la izquierda, la pieza es
# roja y la repetición verde, y tiene que verse; a la derecha, al revés, y no. El de abajo a la derecha tiene delante otro
# cuadrado verde: ni la pieza ni su repetición se tienen que ver. La app lo hace sin copiar la imagen
def _ps2_repaso() -> list:
    verde, rojo = 0x0000FF00, 0x000000FF
    def pieza(y: int, izquierda: int, derecha: int, z: int = 5) -> list:
        lista = []
        for color, x0 in ((izquierda, 240), (derecha, 320)):
            lista += [(0x01, color | 0x3F800000 << 32)]
            for x, f in ((x0, y), (x0 + 80, y), (x0, y + 80), (x0 + 80, y), (x0, y + 80), (x0 + 80, y + 80)):
                lista += [(0x05, (f << 4) << 16 | x << 4 | z << 32)]
        return lista
    con, sin = 0x80000000, 0x40000000
    zbuf = lambda escribe: (0x4E, 140 | (0 if escribe else 1) << 32)
    return PS2_GIF[:10] + [
        # La profundidad, a cero en toda la imagen; TEST_1 siempre
        zbuf(True), (0x01, 0x80800020 | 0x3F800000 << 32), (0x05, 0), (0x05, (448 << 4) << 16 | 640 << 4),
        (0x01, con | verde | 0x3F800000 << 32), (0x05, (224 << 4) << 16 | 320 << 4 | 9 << 32), (0x05, (304 << 4) << 16 | 400 << 4 | 9 << 32),
        (0x00, 3), (0x47, 0x50000), *pieza(144, con | rojo, sin | verde),       # PRIM: triángulos; TEST_1: GEQUAL
        (0x47, 0x5C000), *pieza(144, con | verde, con | rojo),                  # y con DATE y DATM 1
        (0x47, 0x50000), *pieza(224, sin | rojo, con | rojo),
        (0x47, 0x54000), *pieza(224, con | verde, con | rojo),                  # DATM 0
        zbuf(False), (0x47, 0x30000)]


# Paletas que cambian de sitio (v0.121.0). La memoria de paletas de la GS tiene varios sitios (CSA): primero va la verde en
# el 0 y la roja en el 1, y se dibuja con las dos; después, al revés, y se dibuja con la del 0 y, en el centro, con la del 1.
# Play! guardaba la textura de cada paleta con el sitio en que la vio primero, y daba la roja. Sin textura que subir: la
# memoria está a cero y todos los puntos son el color 0
def _ps2_niveles() -> bytes:
    """Los niveles de detalle de una textura (v0.145.0), como Burnout 3: una de 64 x 64 con paleta, en cuadros verdes y rojos de
    un punto, en cuatro franjas que piden el nivel 2 o el 3 de cuatro formas (K fija, K con Q a 1, con Q a un cuarto y con L a 1).
    Mezclados son un verde apagado (0x80, 0x80); con la textura entera, como la leía Play!, cada punto sale verde o rojo.
    Dos franjas van con sombreado: la app hace su segundo triángulo por el camino rápido (v0.146.0)"""
    # (v0.155.0) Con sus niveles subidos, como hace un juego: mezclados, el color 2 de la paleta. La app lee los del juego, ve
    # que son los mismos que saldrían de la textura entera y usa los suyos (los de _ps2_niveles_juego no lo son)
    paleta = struct.pack('<III', 0x8000FF00, 0x800000FF, 0x80008080) + struct.pack('<II', 0x8000FF00, 0x800000FF)[4:] + struct.pack('<II', 0x8000FF00, 0x800000FF) * 126
    indices = bytes((x + y) & 1 for y in range(64) for x in range(64))
    bloque, clut = PS2_BLOQUE_TEXTURAS, PS2_BLOQUE_TEXTURAS + 32
    tex0 = bloque | 1 << 14 | 0x13 << 20 | 6 << 26 | 6 << 30 | 1 << 34 | 1 << 35 | clut << 37 | 1 << 61
    reducidos, miptbp1 = _ps2_reducidos(bloque, 2)
    # TEX1: LCM, MXL, MMAG lineal, MMIN lineal con niveles, L y K (en dieciseisavos)
    tex1 = lambda fija, l, k: fija | 3 << 2 | 1 << 5 | 5 << 6 | l << 19 | (k & 0xFFF) << 32
    q = lambda x: struct.unpack('<I', struct.pack('<f', x))[0]
    lista = [(0x06, tex0), (0x08, 0)]
    for i, (t1, de) in enumerate([(tex1(1, 0, 48), 1.0), (tex1(0, 0, 32), 1.0), (tex1(0, 0, 0), 0.25), (tex1(0, 1, 0), 0.5)]):
        y0, y1 = 144 + 40 * i, 184 + 40 * i
        punto = lambda x, y: [(0x01, 0x80808080 | q(de) << 32), (0x02, q(2.5 * de * (x == 400)) | q(0.625 * de * (y == y1)) << 32), (0x05, y << 20 | x << 4)]
        lista += [(0x14, t1)] + ([(0x00, 6 | 1 << 4)] + punto(240, y0) + punto(400, y1) if t1 & 1 else [(0x00, 3 | 1 << 4 | (i & 1) << 3)] + punto(240, y0) + punto(400, y0)
                                 + punto(240, y1) + punto(400, y0) + punto(240, y1) + punto(400, y1))
    return _ps2_ad(PS2_GIF[:10]) + _ps2_imagen(indices, bloque, 64, 64, 0x13, False) + reducidos + _ps2_imagen(paleta, clut, 16, 16, 0x00, False) \
        + _ps2_ad([(0x34, miptbp1)] + lista + [(0x14, 0x60), (0x00, 6)], eop=True)


# Los brillos que miran el alfa que ha dejado el dibujo anterior (v0.170.0), como los jugadores de NBA Street Vol. 2: cada pieza
# va mezclada, con su textura y escribiendo el alfa aunque no pase la prueba, y otra vez entera con otro color, solo donde el
# bit 7 de ese alfa está puesto (o no). La app leía una copia de la imagen para cada brillo; ahora lee otra vez la textura de la
# pieza. Tres franjas: en la de arriba, el brillo verde tapa la mitad roja y no la otra; en la del centro lo mismo con el bit a
# cero, en tira, con la textura recortada y la Q a la mitad; en la de abajo la pieza es transparente del todo, deja el alfa a
# cero sobre un fondo verde y el brillo, rojo, no se tiene que ver (antes se veía)
def _ps2_pareja() -> bytes:
    paleta = struct.pack('<IIIII', 0x800000FF, 0x7F00FF00, 0x8000FF00, 0x7F0000FF, 0x000000FF).ljust(1024, b'\0')
    indices = bytes(min(x // 12, 4) for y in range(64) for x in range(64))
    bloque, clut = PS2_BLOQUE_TEXTURAS, PS2_BLOQUE_TEXTURAS + 32
    tex0 = bloque | 1 << 14 | 0x13 << 20 | 6 << 26 | 6 << 30 | 1 << 34 | clut << 37 | 1 << 61
    q = lambda x: struct.unpack('<I', struct.pack('<f', x))[0]
    verde, rojo = 0x8000FF00, 0x800000FF
    def pieza(x0: int, y0: int, x1: int, y1: int, color: int, franja: int = -1, de: float = 1.0, tira: bool = False) -> list:
        esquinas = [(x0, y0), (x1, y0), (x0, y1), (x1, y1)]
        lista = [(0x00, (4 if tira else 3) | 1 << 3 | (1 << 4 | 1 << 6 if franja >= 0 else 0))]
        for i in ((0, 1, 2, 3) if tira else (0, 1, 2, 1, 2, 3)):
            x, y = esquinas[i]
            s = (12 * franja + (8 if x == x1 else 4)) / 64
            lista += [(0x01, color | q(de) << 32), (0x02, q(s * de) | q((0.75 if y == y1 else 0.25) * de) << 32), (0x05, y << 20 | x << 4 | 5 << 32)]
        return lista
    normal = 0x80808080
    lista = [(0x4E, 140), (0x47, 0x30000), (0x00, 6), (0x01, 0x80800020 | q(1) << 32), (0x05, 0), (0x05, (448 << 4) << 16 | 640 << 4),
             (0x06, tex0), (0x14, 0x60), (0x42, 0x44), (0x08, 0),
             (0x47, 0x5140D), *pieza(240, 144, 320, 196, normal, 0), (0x47, 0x5C000), *pieza(240, 144, 320, 196, verde),
             (0x47, 0x5140D), *pieza(320, 144, 400, 196, normal, 1), (0x47, 0x5C000), *pieza(320, 144, 400, 196, rojo),
             (0x08, 5),
             (0x47, 0x5140D), *pieza(240, 196, 320, 248, normal, 2, 0.5, True), (0x47, 0x54000), *pieza(240, 196, 320, 248, rojo, -1, 0.5, True),
             (0x47, 0x5140D), *pieza(320, 196, 400, 248, normal, 3, 0.5, True), (0x47, 0x54000), *pieza(320, 196, 400, 248, verde, -1, 0.5, True),
             (0x08, 0), (0x47, 0x50000), *pieza(240, 248, 400, 304, verde),
             (0x47, 0x5140D), *pieza(240, 248, 400, 304, normal, 4), (0x47, 0x5C000), *pieza(240, 248, 400, 304, rojo),
             (0x4E, 140 | 1 << 32), (0x47, 0x30000), (0x00, 6)]
    return _ps2_ad(PS2_GIF[:10]) + _ps2_imagen(indices, bloque, 64, 64, 0x13, False) + _ps2_imagen(paleta, clut, 16, 16, 0x00, False) + _ps2_ad(lista, eop=True)


# Una textura que se sube una y otra vez al sitio de una imagen vieja (v0.170.0), como el vídeo de los menús de Burnout 3
# después de una carrera: la app la pasaba a la imagen y la leía de ella, y cada trozo cortaba la pasada. Las cuatro franjas
# leen ese sitio: la primera, lo recién subido (verde; lo dibujado antes era rojo); en las otras tres manda lo dibujado encima
# de una subida roja: entero, solo la mitad de abajo, y la mitad de arriba subida después en verde
def _ps2_video() -> bytes:
    p, verde, rojo = PS2_PAGINA_DIBUJADO, 0x8000FF00, 0x800000FF
    tex0 = p * 32 | 1 << 14 | 6 << 26 | 6 << 30 | PS2_TEX
    sube = lambda color, alto=64: _ps2_imagen(struct.pack('<I', color) * (64 * alto), p * 32, 64, alto, 0x00, False)
    vieja, pantalla = _ps2_marco(p, 1, filas=64), _ps2_marco(0, 10, filas=448)
    franja = lambda i, uv: _ps2_con_textura(tex0, uv, (240, 144 + 40 * i, 400, 184 + 40 * i))
    return _ps2_ad(PS2_GIF[:10] + vieja + _ps2_caja(rojo, 0, 0, 64, 64) + pantalla) \
        + sube(verde) + _ps2_ad(franja(0, (0, 0, 64, 64))) \
        + sube(rojo) + _ps2_ad(vieja + _ps2_caja(verde, 0, 0, 64, 64) + pantalla + franja(1, (0, 0, 64, 64))) \
        + sube(rojo) + _ps2_ad(vieja + _ps2_caja(verde, 0, 32, 64, 64) + pantalla + franja(2, (0, 34, 64, 62))) \
        + sube(verde, 32) + _ps2_ad(franja(3, (0, 0, 64, 64)) + [(0x00, 6)], eop=True)


# La curva de color de Manhunt 2 (v0.172.0): cada canal de la imagen, página a página, pasa por una tabla de colores enteros y
# las tres se suman en una página de trabajo, que se copia a su sitio. Cada página de la imagen es de un color, y solo si cada
# canal busca en su tabla sale verde: con cualquier otra entrada, rojo. La franja de abajo es una textura de una sola fila de
# páginas (128 x 32) sacada de una imagen de otro ancho (640), como la que ese juego lee en cada imagen. Ninguna de las dos
# necesita leer de la tarjeta gráfica
def _ps2_curva_suma() -> bytes:
    foto, trabajo, ancha, verde, rojo = PS2_PAGINA_DIBUJADO, PS2_PAGINA_DIBUJADO + 4, PS2_PAGINA_DIBUJADO + 5, 0x8000FF00, 0x800000FF
    clut = PS2_BLOQUE_TEXTURAS
    # Los colores de las cuatro páginas, y lo que pone cada canal: el verde, a trozos, y la última pasándose
    colores = [(0x10, 0x20, 0x30), (0x41, 0x52, 0x63), (0x74, 0x85, 0x96), (0xA7, 0xB8, 0xC9)]
    partes = [(0x55, 0x55, 0x55), (0xFF, 0, 0), (0, 0x0F, 0xF0), (0xF0, 0xF1, 0xF2)]
    subidas = b''
    for canal in range(3):
        tabla = [rojo] * 256
        for c, q in zip(colores, partes):
            tabla[c[canal]] = 0x80000000 | q[canal] << 8
        tabla = [tabla[(i & 0xE7) | (i & 8) << 1 | (i & 16) >> 1] for i in range(256)]   # el orden de las paletas de 256 colores
        subidas += _ps2_imagen(struct.pack('<256I', *tabla), clut + 4 * canal, 16, 16, 0x00, False)
    sin_z = (0x4E, 140 | 1 << 32)
    lista = [sin_z, (0x47, 0x30000), (0x14, 0), (0x46, 1), (0x3B, 0x80 << 32)] + _ps2_marco(foto, 2, filas=64)
    for i, (r, g, b) in enumerate(colores):
        x, y = i % 2 * 64, i // 2 * 32
        lista += _ps2_caja(0x80000000 | b << 16 | g << 8 | r, x, y, x + 64, y + 32)
    for pagina in range(4):
        # De abajo arriba, como el juego: azul, verde y rojo. Una columna de 8 x 2 puntos de 32 bits son 16 x 4 de 8
        for paso, canal in enumerate((2, 1, 0)):
            lista += _ps2_marco(trabajo, 1, filas=512)
            lista += [(0x42, 0x68 | 0x80 << 32 if paso else 0x2A | 0x80 << 32), (0x08, 3 | 0xF7 << 4 | (8 << 14 if canal == 2 else 0))]
            tex0 = (foto + pagina) * 32 | 2 << 14 | 0x13 << 20 | 10 << 26 | 10 << 30 | PS2_TEX | (clut + 4 * canal) << 37 | 1 << 61
            for columna in range(16):
                v, y = columna * 4 + (2 if canal == 1 else 0), columna * 2
                for x in range(0, 64, 8):
                    u = x * 2
                    if (columna % 2 == 1) != (canal == 1):
                        lista += _ps2_con_textura(tex0, (u + 4, v, u + 8, v + 2), (x, y, x + 4, y + 2), 1 << 6)
                        lista += _ps2_con_textura(tex0, (u, v, u + 4, v + 2), (x + 4, y, x + 8, y + 2), 1 << 6)
                    else:
                        lista += _ps2_con_textura(tex0, (u, v, u + 8, v + 2), (x, y, x + 8, y + 2), 1 << 6)
        lista += _ps2_marco(foto + pagina, 2, filas=512) + [(0x42, 0x2A | 0x80 << 32), (0x08, 0)]
        lista += _ps2_con_textura(trabajo * 32 | 1 << 14 | 10 << 26 | 10 << 30 | PS2_TEX, (0, 0, 64, 32), (0, 0, 64, 32), 1 << 6)
    una = [sin_z, (0x47, 0x30000)] + _ps2_marco(ancha, 10, filas=32) + _ps2_caja(verde, 0, 0, 128, 32)
    return _ps2_ad(PS2_GIF[:10]) + subidas + _ps2_ad(_ps2_franjas([
        (lista, foto * 32 | 2 << 14 | 7 << 26 | 6 << 30 | PS2_TEX, (0, 0, 128, 64)),
        (una, ancha * 32 | 2 << 14 | 7 << 26 | 5 << 30 | PS2_TEX, (0, 0, 128, 32)),
    ]), eop=True)


def _ps2_reducidos(bloque: int, indice: int) -> tuple:
    """Los tres niveles reducidos de una textura de 64 x 64 con paleta, de un solo color, cada uno en su página (64, 96 y 128
    bloques más allá), y su registro MIPTBP1"""
    sitios = [bloque + 64, bloque + 96, bloque + 128]
    subidas = b''.join(_ps2_imagen(bytes([indice]) * (lado * lado), sitio, lado, lado, 0x13, False) for sitio, lado in zip(sitios, (32, 16, 8)))
    return subidas, sitios[0] | 1 << 14 | sitios[1] << 20 | 1 << 34 | sitios[2] << 40 | 1 << 54


# Los niveles de detalle que sube el juego (v0.155.0), como Jak and Daxter: de la hierba lejana solo sube a la memoria de vídeo
# los niveles pequeños, y donde iría la textura entera quedan restos de otra. La app hacía los niveles a partir de la entera
# (v0.145.0) y la hierba salía blanca. Aquí la entera es roja y los tres niveles reducidos, verdes: arriba, dos triángulos que
# piden el nivel 2 con la Q; abajo, un sprite, que lo pide con la K
def _ps2_niveles_juego() -> bytes:
    paleta = struct.pack('<II', 0x8000FF00, 0x800000FF) * 128
    bloque, clut = PS2_BLOQUE_TEXTURAS, PS2_BLOQUE_TEXTURAS + 32
    tex0 = bloque | 1 << 14 | 0x13 << 20 | 6 << 26 | 6 << 30 | 1 << 34 | 1 << 35 | clut << 37 | 1 << 61
    reducidos, miptbp1 = _ps2_reducidos(bloque, 0)
    tex1 = lambda mmin, k: 3 << 2 | 1 << 5 | mmin << 6 | (k & 0xFFF) << 32
    q = lambda x: struct.unpack('<I', struct.pack('<f', x))[0]
    punto = lambda x, y: [(0x01, 0x80808080 | q(0.25) << 32), (0x02, q(0.25 * (x == 400)) | q(0.25 * (y == 224)) << 32), (0x05, y << 20 | x << 4)]
    lista = [(0x06, tex0), (0x34, miptbp1), (0x08, 0), (0x14, tex1(5, 0)), (0x00, 3 | 1 << 4)]
    lista += punto(240, 144) + punto(400, 144) + punto(240, 224) + punto(400, 144) + punto(240, 224) + punto(400, 224)
    lista += [(0x14, tex1(4, 32))] + _ps2_con_textura(tex0, (0, 0, 64, 64), (240, 224, 400, 304))
    return _ps2_ad(PS2_GIF[:10]) + _ps2_imagen(bytes([1]) * 4096, bloque, 64, 64, 0x13, False) + reducidos + _ps2_imagen(paleta, clut, 16, 16, 0x00, False) \
        + _ps2_ad(lista + [(0x14, 0x60), (0x00, 6)], eop=True)


# Una textura que dibuja el propio juego, con sus versiones reducidas dibujadas también (v0.162.0), como el mar de Jak and
# Daxter: en cada imagen dibuja la entera, de 128 x 128, y la reduce, apagando el brillo en las pequeñas. La app leía siempre la
# entera, y lo lejano salía con motas. Aquí la entera y la primera reducida son rojas, y las otras dos, verdes, las dos en la
# misma página (la de 16 x 16, en su bloque 16). Antes de dibujar el cuadrado, la segunda se usa en rojo en una esquina y se
# vuelve a pintar en verde sin tocar la entera: la copia de la app deja de valer. Arriba, dos triángulos que piden el nivel 2 con
# la Q; debajo, un sprite, que pide el 3 con la K
def _ps2_niveles_dibujados() -> list:
    p, verde, rojo = PS2_PAGINA_DIBUJADO, 0x8000FF00, 0x800000FF
    tex0 = p * 32 | 2 << 14 | 7 << 26 | 7 << 30 | PS2_TEX
    miptbp1 = (p + 8) * 32 | 1 << 14 | (p + 10) * 32 << 20 | 1 << 34 | ((p + 10) * 32 + 16) << 40 | 1 << 54
    tex1 = lambda mmin, k: 3 << 2 | 1 << 5 | mmin << 6 | (k & 0xFFF) << 32
    q = lambda x: struct.unpack('<I', struct.pack('<f', x))[0]
    segunda = lambda color: _ps2_marco(p + 10, 1, filas=32) + _ps2_caja(color, 0, 0, 32, 32)
    pantalla = _ps2_marco(0, 10, filas=448)
    punto = lambda x, y: [(0x01, 0x80808080 | q(0.25) << 32), (0x02, q(0.25 * (x == 400)) | q(0.25 * (y == 224)) << 32), (0x05, y << 20 | x << 4)]
    return PS2_GIF[:10] + _ps2_marco(p, 2, filas=128) + _ps2_caja(rojo, 0, 0, 128, 128) + _ps2_marco(p + 8, 1) + _ps2_caja(rojo, 0, 0, 64, 64) \
        + segunda(rojo) + _ps2_caja(verde, 32, 0, 48, 16) + pantalla + [(0x34, miptbp1), (0x08, 0), (0x14, tex1(4, 32))] \
        + _ps2_con_textura(tex0, (0, 0, 128, 128), (40, 40, 80, 80)) + segunda(verde) + pantalla \
        + [(0x14, tex1(5, 0)), (0x06, tex0), (0x00, 3 | 1 << 4)] \
        + punto(240, 144) + punto(400, 144) + punto(240, 224) + punto(400, 144) + punto(240, 224) + punto(400, 224) \
        + [(0x14, tex1(4, 48))] + _ps2_con_textura(tex0, (0, 0, 128, 128), (240, 224, 400, 304)) + [(0x14, 0x60), (0x00, 6)]


# La prueba de alfa que, si falla, deja pintar el color y no la profundidad (v0.155.0), como el marco del menú de Jak and
# Daxter: casi todo él es transparente, y WebGL no sabe pintar el color sin la profundidad. Play! pinta las dos, y el texto
# del menú, que va después y por detrás, se quedaba sin pintar bajo lo transparente. Aquí: el centro en rojo y al fondo; un
# cuadro transparente por delante, que no pasa la prueba; y otro verde entre los dos, que solo sale si el transparente no ha
# escrito la profundidad
def _ps2_alfa_nula() -> list:
    q = 0x3F800000 << 32
    caja = lambda z: [(0x05, (144 << 4) << 16 | 240 << 4 | z << 32), (0x05, (304 << 4) << 16 | 400 << 4 | z << 32)]
    return [(0x4E, 140), (0x47, 0x30000), (0x00, 6), (0x01, 0x800000FF | q), *caja(0),
            (0x42, 0x44), (0x47, 0x5126B), (0x00, 6 | 1 << 6), (0x01, 0x00FFFFFF | q), *caja(1000),
            (0x47, 0x50000), (0x00, 6), (0x01, 0x8000FF00 | q), *caja(500),
            (0x4E, 140 | 1 << 32), (0x47, 0x30000)]


# Vértices que no dibujan (v0.156.0), como los objetos que Gran Turismo 4 y Los Simpson descartan por estar fuera de la
# pantalla: llegan con XYZ3, que mete el vértice en la cola sin pintar el triángulo, y son más de la mitad de los que mandan. La
# app se salta las tandas largas y rehace solo el final de la cola. Aquí, el cuadrado en rojo y encima seis franjas verdes, cada
# una detrás de una tanda larga de vértices rojos que no dibujan y con parte de sus propios vértices también sin dibujar: tres en
# tira (tandas de 10, 11 y 12, con los dos primeros vértices de la franja dentro) y tres con triángulos sueltos (tandas de 9, 13
# y 17, con ninguno, uno o dos dentro). El verde lo pone el último vértice de la tanda y los que dibujan no lo repiten. Si la
# cola o el color no quedan como recorriéndolos uno a uno, alguna franja se queda roja
def _ps2_descartados() -> list:
    q = 0x3F800000 << 32
    rojo, verde = 0x800000FF | q, 0x8000FF00 | q
    xy = lambda x, y: y << 20 | x << 4
    basura = lambda n: [par for k in range(n) for par in ((0x01, rojo), (0x0D, xy(8 + 6 * k, 8 + (k & 3))))]
    lista = [(0x00, 6), (0x01, rojo), (0x05, xy(240, 144)), (0x05, xy(400, 304))]
    for i in range(6):
        y0, y1 = 144 + 27 * i, min(304, 171 + 27 * i)
        if i < 3:
            # Tira: los dos de arriba no dibujan y los dos de abajo cierran un triángulo cada uno
            lista += [(0x00, 4 | 1 << 3)] + basura(8 + i) + [(0x01, verde), (0x0D, xy(240, y0)), (0x0D, xy(400, y0)), (0x05, xy(240, y1)), (0x05, xy(400, y1))]
        else:
            # Sueltos: de los seis vértices de los dos triángulos, los primeros j van sin dibujar
            j = i - 3
            puntos = [xy(240, y0), xy(400, y0), xy(240, y1), xy(400, y0), xy(240, y1), xy(400, y1)]
            lista += [(0x00, 3 | 1 << 3)] + basura(9 + 3 * j) + [(0x01, verde)] + [(0x0D if k < j else 0x05, v) for k, v in enumerate(puntos)]
    return lista + [(0x00, 6)]


def _ps2_campos() -> list:
    """Media imagen por campo (v0.145.0), como Gran Turismo 4: 224 líneas, con todo media línea más arriba en los impares (lo
    pone el programa en el XYOFFSET, la tercera orden). La tele bajaba esos media línea; la app los enseñaba en el mismo sitio y
    la imagen vibraba. En el centro, ocho franjas que pasan de negro a verde en diez líneas: con cada campo en su sitio, el
    color de un punto no cambia"""
    lista = [(r, 639 << 16 | (223 << 16) << 32) if r == 0x40 else (r, v) for r, v in PS2_GIF[:9]] + [(0x05, (232 << 4) << 16 | 640 << 4), (0x00, 3 | 1 << 3)]
    for i in range(8):
        y0, y1 = 72 + 10 * i, 82 + 10 * i
        punto = lambda x, y: [(0x01, (0x8000F000 if y == y1 else 0x80000000) | 0x3F800000 << 32), (0x05, y << 20 | x << 4)]
        lista += punto(240, y0) + punto(400, y0) + punto(240, y1) + punto(400, y0) + punto(240, y1) + punto(400, y1)
    return lista + [(0x00, 6)]


def _ps2_paletas() -> bytes:
    verde, rojo = PS2_BLOQUE_TEXTURAS + 64, PS2_BLOQUE_TEXTURAS + 65
    tex0 = lambda paleta, sitio, carga: (PS2_BLOQUE_TEXTURAS | 2 << 14 | 0x14 << 20 | 7 << 26 | 7 << 30 | 1 << 34 | 1 << 35
                                         | paleta << 37 | sitio << 56 | carga << 61)
    sube = lambda bloque, color: _ps2_ad([(0x50, bloque << 32 | 1 << 48), (0x51, 0), (0x52, 8 | 2 << 32), (0x53, 0)]) \
        + struct.pack('<QQ', 4 | 2 << 58, 0) + struct.pack('<I', color) * 16
    def dibuja(sitio: int, x0: int, y0: int, x1: int, y1: int) -> list:
        return [(0x06, tex0(verde, sitio, 0)), (0x00, 6 | 1 << 4 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
                (0x03, 2 << 4 | 2 << 20), (0x05, y0 << 20 | x0 << 4), (0x03, 60 << 4 | 60 << 20), (0x05, y1 << 20 | x1 << 4)]
    return _ps2_ad(PS2_GIF[:10]) + sube(verde, 0x8000FF00) + sube(rojo, 0x800000FF) + _ps2_ad([
        (0x3F, 0), (0x06, tex0(verde, 0, 1)), (0x06, tex0(rojo, 1, 1)), *dibuja(0, 40, 40, 100, 100), *dibuja(1, 540, 40, 600, 100),
        (0x06, tex0(rojo, 0, 1)), (0x06, tex0(verde, 1, 1)), *dibuja(0, 40, 340, 100, 400), *dibuja(1, 240, 144, 400, 304)], eop=True)


# Borrar la profundidad pintando en su memoria (v0.121.0), con la imagen y la profundidad de distintas filas: la imagen es de
# 640 x 448 y el borrado va con otro recorte (256 filas) y con otra profundidad puesta. En cada imagen se borra la mitad
# izquierda y después la derecha, se dibuja el cuadrado verde con GEQUAL y muy atrás, y encima, sin color, otro muy delante. Si
# la profundidad no se borra, al siguiente el verde no se ve
def _ps2_borrado() -> list:
    verde, cero = 0x8000FF00, 0x3F800000 << 32
    z = lambda pagina, escribe=True: (0x4E, pagina | (0 if escribe else 1) << 32)
    def sprite(x0: int, y0: int, x1: int, y1: int, fondo: int = 0) -> list:
        return [(0x05, y0 << 20 | x0 << 4 | fondo << 32), (0x05, y1 << 20 | x1 << 4 | fondo << 32)]
    borra = []
    for x0, x1 in ((0, 320), (320, 640)):
        borra += [(0x40, x0 | (x1 - 1) << 16 | (255 << 16) << 32), (0x01, cero), *sprite(x0, 0, x1, 256)]
    return PS2_GIF[:10] + [
        (0x4C, 140 | 10 << 16), z(300, False), *borra,                                   # FRAME_1: la profundidad
        (0x4C, 10 << 16), z(140), (0x40, 639 << 16 | (447 << 16) << 32), (0x47, 0x50000),   # GEQUAL
        (0x01, verde | cero), *sprite(240, 144, 400, 250, 5),
        (0x4C, 10 << 16 | 0xFFFFFFFF << 32), *sprite(240, 144, 400, 250, 1000),
        (0x4C, 10 << 16), z(140, False), (0x47, 0x30000)]


# Imágenes con las filas justas (v0.121.0): la app las hace del tamaño que usa el juego y crecen si hace falta. Al arrancar, y
# una sola vez, se sube un trozo verde a las filas 600 a 631 de una zona aparte de 256 de ancho, se pintan de verde las 96
# primeras con el recorte en ellas y después las 200 a 299 con uno más grande. En cada imagen, los cuatro cuartos del centro
# leen la zona como una textura de 1024 filas: dos de las primeras filas, las de en medio y las subidas. Si al crecer se
# perdiera lo dibujado, o no se leyera la memoria, saldrían negros
def _ps2_filas_subida() -> bytes:
    p = PS2_PAGINA_DIBUJADO
    verde = 0x8000FF00
    caja = lambda y0, y1: [(0x01, verde | 0x3F800000 << 32), (0x05, y0 << 4 << 16), (0x05, y1 << 4 << 16 | 256 << 4)]
    sube = _ps2_ad([(0x50, (p * 32) << 32 | 4 << 48), (0x51, 600 << 48), (0x52, 256 | 32 << 32), (0x53, 0)])
    datos = struct.pack('<I', verde) * (256 * 32)
    return _ps2_ad(PS2_GIF[:7]) + sube + struct.pack('<QQ', len(datos) // 16 | 2 << 58, 0) + datos + _ps2_ad([
        (0x4C, p | 4 << 16), (0x40, 255 << 16 | (95 << 16) << 32), *caja(0, 96),
        (0x40, 255 << 16 | (299 << 16) << 32), *caja(200, 300)], eop=True)


def _ps2_filas() -> list:
    tex0 = PS2_PAGINA_DIBUJADO * 32 | 4 << 14 | 8 << 26 | 10 << 30 | 1 << 34 | 1 << 35   # 256 x 1024, 32 bits, calco
    def cuarto(x: int, y: int, v0: int, v1: int) -> list:
        return [(0x03, 8 | v0 << 4 << 16), (0x05, y << 4 << 16 | x << 4), (0x03, 200 << 4 | v1 << 4 << 16), (0x05, (y + 80) << 4 << 16 | (x + 80) << 4)]
    return PS2_GIF[:10] + [(0x3F, 0), (0x06, tex0), (0x00, 6 | 1 << 4 | 1 << 8), (0x01, 0x80808080 | 0x3F800000 << 32),
        *cuarto(240, 144, 4, 40), *cuarto(320, 144, 50, 90), *cuarto(240, 224, 204, 296), *cuarto(320, 224, 604, 628)]


# Prueba de alfa de destino (v0.68.0), como la sombra de Shin Megami Tensei: Nocturne: el fondo con alfa 0 y el
# cuadrado verde con alfa 0x80; después, un cuadrado rojo más grande que solo se dibuja donde el alfa del destino
# es 0 (DATE, DATM 0). Con la prueba, el centro sigue verde; si se ignora (WebGL no tiene la extensión), sale rojo.
# Desde la v0.69.0, como la sombra de verdad (dos pasadas, 0x80 y 0x40): el centro del verde pasa a alfa 0x40 sin
# tocar el color (FBMSK) y otro cuadrado rojo solo se dibuja donde el bit 7 del alfa está puesto (DATM 1). 0x40 no
# lo tiene: sigue verde. Con la v0.68.0 (el alfa se guarda al doble y 0x40 quedaba en 128, «puesto») salía rojo
def _ps2_alfa_destino() -> list:
    rojo = 0x800000FF | 0x3F800000 << 32
    centro = [(0x05, (184 << 4) << 16 | 280 << 4), (0x05, (264 << 4) << 16 | 360 << 4)]
    return [(0x47, 0x34000), (0x01, rojo), (0x05, (100 << 4) << 16 | 200 << 4), (0x05, (350 << 4) << 16 | 440 << 4),
            (0x4C, 10 << 16 | 0x00FFFFFF << 32), (0x47, 0x30000), (0x01, 0x40000000 | 0x3F800000 << 32), *centro,
            (0x4C, 10 << 16), (0x47, 0x3C000), (0x01, rojo), *centro]


# Prueba de alfa (v0.129.0): sobre el centro en rojo, un cuadrado rojo que no la pasa y no se dibuja (AFAIL KEEP) y uno verde
# que tampoco la pasa, pero escribe el color igual (AFAIL FB_ONLY). Lo único que cambia entre los dos es qué hacer cuando
# falla. Play! comparaba solo la mitad de lo que decide el sombreador y no se enteraba: el verde no salía
def _ps2_alfa_fallo() -> list:
    rojo, verde = 0x400000FF | 0x3F800000 << 32, 0x4000FF00 | 0x3F800000 << 32
    centro = [(0x05, (184 << 4) << 16 | 280 << 4), (0x05, (264 << 4) << 16 | 360 << 4)]
    return [(0x47, 0x30000), (0x01, rojo), *centro, (0x47, 0x30FFB), *centro, (0x47, 0x31FFB), (0x01, verde), *centro]


# Sombras contadas en el alfa de la imagen (v0.150.0), como Jak and Daxter: el juego deja el alfa a 0x60, dibuja el volumen de
# cada sombra solo en el alfa, con la propia imagen por textura (las caras de delante multiplican por 0x82, que suma uno, y las
# de detrás por 0x7F, que lo resta), y al final oscurece lo que no ha quedado en 0x60. Todas las caras van en un solo dibujo, y
# la app leía una copia de la imagen hecha antes: las de detrás no veían lo sumado por las de delante y dejaban 0x5F, una cuña
# oscura. Aquí, dos caras de delante sobre todo el cuadro y dos de detrás sobre su parte derecha. Después, leyendo ese alfa:
# azul donde hay sombra (0x61 o más), rojo donde ha bajado de 0x60 y verde donde se ha quedado en 0x60 (el centro)
def _ps2_sombras() -> list:
    q = 0x3F800000 << 32
    propia = 10 << 14 | 10 << 26 | 9 << 30 | 1 << 34   # TEX0: la pantalla, con su alfa, multiplicando
    punto = lambda x, y: [(0x03, (y << 4 | 8) << 16 | (x << 4 | 8)), (0x05, y << 4 << 16 | x << 4)]
    cara = lambda alfa, puntos: [(0x01, 0x00808080 | alfa << 24 | q)] + [r for x, y in puntos for r in punto(x, y)]
    lista = PS2_GIF[:10] + _ps2_caja(0x60808080, 240, 144, 400, 304)
    lista += [(0x4C, 10 << 16 | 0x00FFFFFF << 32), (0x14, 0), (0x08, 0), (0x06, propia), (0x00, 3 | 1 << 4 | 1 << 8)]
    lista += cara(0x82, [(240, 144), (400, 144), (240, 304)]) + cara(0x82, [(400, 144), (400, 304), (240, 304)])
    lista += cara(0x7F, [(296, 144), (400, 144), (296, 304)]) + cara(0x7F, [(400, 144), (400, 304), (296, 304)])
    lista += [(0x4C, 10 << 16 | 0xFF000000 << 32)]
    for prueba, color in ((1 | 5 << 1 | 0x61 << 4, 0x80FF0000), (1 | 2 << 1 | 0x60 << 4, 0x800000FF), (1 | 4 << 1 | 0x60 << 4, 0x8000FF00)):
        lista += [(0x47, 0x30000 | prueba), (0x00, 6 | 1 << 4 | 1 << 8), (0x01, color | q), *punto(240, 144), *punto(400, 304)]
    return lista + [PS2_GIF[0], PS2_GIF[4], (0x00, 6)]


# Una imagen suavizada por tiras (v0.150.0), como Jak and Daxter: cada tira de 32 puntos se copia con filtro a una imagen
# pequeña (la ida) y se pinta mezclada encima de la pantalla (la vuelta), y la copia de cada tira lee una columna de la
# anterior, ya mezclada. La app junta las idas y las vueltas. Dos zonas con las mismas barras de colores: en la de la
# izquierda, las ocho tiras seguidas; en la de la derecha, con un dibujo cualquiera detrás de cada una, que es hacerlas de una
# en una. La prueba de navegador compara las dos, punto por punto
PS2_TIRAS = (32, 336, 16, 96)   # dónde empieza cada zona, la fila y el alto


def _ps2_tiras() -> list:
    q = 0x3F800000 << 32
    izquierda, derecha, y0, alto = PS2_TIRAS
    pequena = PS2_PAGINA_DIBUJADO
    pantalla = 10 << 14 | 10 << 26 | 9 << 30 | 1 << 34            # TEX0: la pantalla, tal cual
    suya = pequena * 32 | 1 << 14 | 1 << 20 | 5 << 26 | 7 << 30   # TEX0: la pequeña, en 24 bits (el alfa, el del vértice)
    lista = PS2_GIF[:10]
    for x0 in (izquierda, derecha):
        for banda in range(alto // 16):
            for i in range(-1, 33):
                color = 0x80 << 24 | (i * 53 + banda * 29) % 200 | (i * 97 + banda * 61) % 200 << 8 | (i * 31 + banda * 83) % 200 << 16
                lista += _ps2_caja(color, x0 + i * 8, y0 + banda * 16, x0 + i * 8 + 8, y0 + banda * 16 + 16)
    for x0 in (izquierda, derecha):
        for k in range(8):
            x = x0 + 32 * k
            lista += _ps2_marco(pequena, 1, filas=alto) + [(0x47, 0x30000), (0x14, 0x60), (0x08, 5), (0x06, pantalla), (0x00, 6 | 1 << 4 | 1 << 8),
                                                         (0x01, 0x80808080 | q), (0x03, y0 << 4 << 16 | x << 4), (0x05, 0),
                                                         (0x03, (y0 + alto) << 4 << 16 | (x + 32) << 4), (0x05, alto << 4 << 16 | 32 << 4)]
            lista += [(0x4C, 10 << 16 | 0xFF000000 << 32), PS2_GIF[3], (0x42, 0x44), (0x06, suya), (0x00, 6 | 1 << 4 | 1 << 6 | 1 << 8),
                      (0x01, 0x40808080 | q), (0x03, 0), (0x05, y0 << 4 << 16 | x << 4),
                      (0x03, ((alto << 4) - 1) << 16 | ((32 << 4) - 1)), (0x05, (y0 + alto) << 4 << 16 | (x + 32) << 4)]
            if x0 == derecha:
                lista += _ps2_caja(0x80800020, 0, 440, 8, 448)
    return lista + [PS2_GIF[0], PS2_GIF[3], PS2_GIF[4], (0x14, 0), (0x08, 0), (0x00, 6), PS2_GIF[10], PS2_GIF[11], PS2_GIF[12]]


# Una tira suelta con un dibujo de prueba de alfa de destino detrás (v0.151.0). Con menos de tres tiras, la app las repite por
# donde iban, y lo que viene después tiene que ver lo que han pintado. Aquí el centro empieza rojo y con el alfa a cero; una
# tira (ida a la imagen pequeña y vuelta) deja el alfa a 0x80 en su trozo, y un cuadrado verde solo se dibuja donde el alfa
# tiene el bit 7: la tira, que pasa por el centro. Si el dibujo probara el alfa de antes de la tira, el centro seguiría rojo
def _ps2_tira_suelta() -> list:
    q = 0x3F800000 << 32
    x, y0, alto = 304, 176, 96
    pequena = PS2_PAGINA_DIBUJADO
    pantalla = 10 << 14 | 10 << 26 | 9 << 30 | 1 << 34            # TEX0: la pantalla, tal cual
    suya = pequena * 32 | 1 << 14 | 1 << 20 | 5 << 26 | 7 << 30   # TEX0: la pequeña, en 24 bits (el alfa, el del vértice)
    lista = PS2_GIF[:10] + _ps2_caja(0x000000FF, 240, 144, 400, 304)
    lista += _ps2_marco(pequena, 1, filas=alto) + [(0x14, 0x60), (0x08, 5), (0x06, pantalla), (0x00, 6 | 1 << 4 | 1 << 8),
                                                 (0x01, 0x80808080 | q), (0x03, y0 << 4 << 16 | x << 4), (0x05, 0),
                                                 (0x03, (y0 + alto) << 4 << 16 | (x + 32) << 4), (0x05, alto << 4 << 16 | 32 << 4)]
    lista += [PS2_GIF[0], PS2_GIF[3], (0x06, suya), (0x00, 6 | 1 << 4 | 1 << 8),
              (0x01, 0x80808080 | q), (0x03, 0), (0x05, y0 << 4 << 16 | x << 4),
              (0x03, ((alto << 4) - 1) << 16 | ((32 << 4) - 1)), (0x05, (y0 + alto) << 4 << 16 | (x + 32) << 4)]
    return lista + [(0x47, 0x3C000), (0x14, 0), (0x08, 0)] + _ps2_caja(0x8000FF00, 240, 144, 400, 304) + [(0x47, 0x30000)]


def ps2_elf(dibujos: int = 0, texturas: int = 0, codigo: bool = False, redondeo: bool | str = False, dibujado: bool = False,
            lote: bool = False, recorte: bool = False, llamadas: bool = False, banderas: bool = False,
            cuelgue: bool = False, profundidad: bool | str = False, alfa_destino: bool = False, en_linea: int = 0,
            espera_dos: bool = False, pantalla: bool | str = False, alfa_indice: bool = False, sin_esperar: bool = False,
            mismo_sitio: bool = False, ventana: bool = False, repaso: bool = False, filas: bool = False,
            borrado: bool = False, paletas: bool = False, alfa_fallo: bool = False, alfa_24: bool = False, truco: str = '') -> bytes:
    # Con carga, el TEST_1 vuelve a su valor antes del cuadrado verde (el último sprite deja la prueba de alfa)
    if pantalla:
        gif = _ps2_pantalla()
    elif recorte:
        gif = _ps2_recorte()
    elif dibujado:
        gif = _ps2_dibujado()
    elif ventana:
        gif = _ps2_ventana()
    elif repaso:
        gif = _ps2_repaso()
    elif filas:
        gif = _ps2_filas()
    elif borrado:
        gif = _ps2_borrado()
    elif texturas:
        # El cuadrado verde vuelve a ser un sprite sin textura
        gif = PS2_GIF[:10] + _ps2_texturizados(texturas) + [(0x00, 6)] + PS2_GIF[10:]
    elif dibujos:
        gif = PS2_GIF[:10] + _ps2_carga(dibujos) + [(0x47, 0x30000)] + PS2_GIF[10:]
    else:
        gif = PS2_GIF
    if alfa_destino:
        gif = gif + _ps2_alfa_destino()
    if alfa_fallo:
        gif = gif + _ps2_alfa_fallo()
    paquete = (_ps2_profundidad_leida() if profundidad == 'leida' else _ps2_formatos_z() if profundidad == 'formatos' else _ps2_profundidad()) if profundidad else _ps2_ad(gif, eop=True)
    if alfa_indice:
        paquete = _ps2_alfa_indice()
    if mismo_sitio:
        paquete = _ps2_mismo_sitio()
    if paletas:
        paquete = _ps2_paletas()
    if alfa_24:
        paquete = _ps2_alfa_24()
    if truco == 'mitades':
        paquete = _ps2_mitades()
    if truco == 'media-z':
        paquete = _ps2_media_z()
    if truco == 'columnas':
        paquete = _ps2_columnas()
    if truco == 'huecos':
        paquete = _ps2_huecos()
    if truco in ('trozos', 'montones'):
        paquete = _ps2_trozos() if truco == 'trozos' else _ps2_montones()
    if truco == 'copia':
        paquete = _ps2_copia()
    if truco == 'niveles':
        paquete = _ps2_niveles()
    if truco == 'niveles-juego':
        paquete = _ps2_niveles_juego()
    if truco == 'niveles-dibujados':
        paquete = _ps2_ad(_ps2_niveles_dibujados(), eop=True)
    if truco == 'video':
        paquete = _ps2_video()
    if truco == 'solo-altos':
        paquete = _ps2_ad(_ps2_solo_altos(), eop=True)
    if truco == 'alfa-fila':
        paquete = _ps2_alfa_fila()
    if truco == 'letras':
        paquete = _ps2_letras()
    if truco == 'curva-suma':
        paquete = _ps2_curva_suma()
    if truco == 'pareja':
        paquete = _ps2_pareja()
    if truco == 'alfa-nula':
        paquete = _ps2_ad(PS2_GIF[:10] + _ps2_alfa_nula(), eop=True)
    if truco == 'campos':
        paquete = _ps2_ad(_ps2_campos(), eop=True)
    if truco == 'descartados':
        paquete = _ps2_ad(PS2_GIF[:10] + _ps2_descartados(), eop=True)
    if truco in ('capas', 'vanas'):
        paquete = _ps2_ad(_ps2_capas(truco == 'vanas'), eop=True)
    if truco in ('sombras', 'tiras', 'tira-suelta'):
        paquete = _ps2_ad({'sombras': _ps2_sombras, 'tiras': _ps2_tiras, 'tira-suelta': _ps2_tira_suelta}[truco](), eop=True)
    if truco in ('esperas', 'apartes'):
        paquete = _ps2_ad(_ps2_esperas() if truco == 'esperas' else _ps2_apartes(), eop=True)
    if truco in ('bytes', 'memoria', 'mezclas'):
        paquete = _ps2_bytes() if truco == 'bytes' else _ps2_memoria() if truco == 'memoria' else _ps2_ad(_ps2_mezclas(), eop=True)
    if truco == 'texturas':
        # Las texturas en HD (v0.133.0): el disco y sus packs los hace scripts/ps2_texturas.py
        from ps2_texturas import paquete as con_texturas
        paquete = con_texturas(_ps2_ad, _ps2_imagen, PS2_GIF)
    cuadruples = len(paquete) // 16
    subida = _ps2_subida() if texturas else _ps2_filas_subida() if filas else b''
    dir_subida = PS2_PAQUETE + len(paquete)
    color = PS2_PAQUETE + 16 * (1 + PS2_FONDO)
    # Con espera pura (v0.155.0), delante de todo y en un sitio fijo, la rutina del retrazado, que cuenta en 0x00200020, y la
    # función a la que llama el bucle de espera por puntero, como la de Burnout 3: apunta el menor valor que le pasan
    # Con contador (v0.219.0), como The Warriors: la espera cuenta las vueltas, y la función vuelve a escribir en cada una lo que
    # ya estaba. Antes, otra que solo acaba al pasar de 2000 vueltas: si no acaba en la 2001 justa, el juego se queda parado
    # Con la memoria rápida (v0.220.0), como Need for Speed: Most Wanted: en cada vuelta lee también su pila, que tiene ahí
    rapida = truco == 'espera-rapida'
    contador = truco == 'espera-contador' or rapida
    pura = truco == 'espera-pura' or contador
    PURA_RUTINA, PURA_FUNCION = PS2_BASE + 8, PS2_BASE + 8 + 6 * 4
    programa = [
        *([('j', 'inicio'), ('nop',),
           ('lui', 't0', 0x0020), ('lw', 't1', 0x20, 't0'), ('addiu', 't1', 't1', 1), ('sw', 't1', 0x20, 't0'),
           ('jr', 'ra'), ('addu', 'v0', 'zero', 'zero'),
           ('lui', 'v1', 0x0020), ('lw', 'v1', 0x34, 'v1'), ('.word', 0x0083182B),          # sltu v1,a0,v1
           ('bne', 'v1', 'zero', 'pura_guarda'), ('nop',),
           'pura_fin:', ('jr', 'ra'), ('nop',),
           'pura_guarda:', ('lui', 'v1', 0x0020), ('beq', 'zero', 'zero', 'pura_fin'), ('sw', 'a0', 0x34, 'v1'),
           'inicio:'] if pura else []),
        ('addiu', 'v1', 'zero', 2), ('addiu', 'a0', 'zero', 1), ('addiu', 'a1', 'zero', 2), ('addiu', 'a2', 'zero', 1 if truco == 'campos' else 0),
        ('syscall',), ('nop',),                                      # SetGsCrt(entrelazado, NTSC, campo; o la imagen entera en cada uno)
        ('lui', 't0', 0x1200),
        ('ori', 't1', 'zero', 0xFF25), ('sw', 't1', 0x00, 't0'), ('sw', 'zero', 0x04, 't0'),        # PMODE
        ('addiu', 't1', 'zero', 3 if truco == 'campos' else 1), ('sw', 't1', 0x20, 't0'), ('sw', 'zero', 0x24, 't0'),          # SMODE2
        # DISPFB1: página 0, 640 de ancho. Con pantalla «dby» (v0.77.0, Beyond Good & Evil), la página 0x1F6 desde
        # la fila 32 (DBY), que Play! no miraba: enseñaba las 32 filas de arriba, sin dibujar, y cortaba las de abajo
        *([('ori', 't1', 'zero', 0x1400 | 0x1F6), ('sw', 't1', 0x70, 't0'), ('lui', 't1', 32 << 11 >> 16),
           ('sw', 't1', 0x74, 't0')] if pantalla == 'dby' else
          [('ori', 't1', 'zero', 0x1400), ('sw', 't1', 0x70, 't0'), ('sw', 'zero', 0x74, 't0')]),
        *_li('t1', 0x0183227C), ('sw', 't1', 0x80, 't0'),                                             # DISPLAY1
        *_li('t1', 0x001BF9FF), ('sw', 't1', 0x84, 't0'),
        ('sw', 'zero', 0xE0, 't0'), ('sw', 'zero', 0xE4, 't0'),                                     # BGCOLOR
        # Con texturas: las sube una vez a la memoria de la GS antes de empezar
        *([*_li('t0', 0x1000A000), *_li('t1', dir_subida), ('sw', 't1', 0x10, 't0'),
           ('ori', 't1', 'zero', len(subida) // 16), ('sw', 't1', 0x20, 't0'),
           ('addiu', 't1', 'zero', 0x101), ('sw', 't1', 0x00, 't0'),
           'subida:', ('lw', 't1', 0x00, 't0'), ('andi', 't1', 't1', 0x100), ('bne', 't1', 'zero', 'subida'), ('nop',)]
          if subida else []),
        *(_ps2_codigo_reescrito() if codigo else []),
        *(_ps2_redondeo(redondeo == 'vu') if redondeo else []),
        *(_ps2_lote_preparar() if lote else []),
        *(_ps2_banderas() if banderas else []),
        *(_ps2_efu() if truco == 'efu' else []),
        *(_ps2_decimales() if truco == 'decimales' else []),
        *(_ps2_vu0() if truco == 'vu0' else []),
        # Una orden de vídeo de la IPU que se queda esperando datos que no llegan (v0.172.0), como deja Manhunt 2 tras su último
        # vídeo: FDEC con la cola vacía. Seguir desde un estado con ella cerraba el juego
        *([*_li('t0', 0x10002010), ('lui', 't1', 0x4000), ('sw', 't1', 0, 't0'), *_li('t0', 0x10002000), ('sw', 't1', 0, 't0')] if truco == 'ipu' else []),
        # Otra a medias de verdad (v0.181.0): SETIQ lee 64 bytes y aquí solo le llegan 32. Los demás, a las 600 imágenes
        *([*_li('t0', 0x10002010), ('lui', 't1', 0x4000), ('sw', 't1', 0, 't0'), *_li('t0', 0x10002000), ('lui', 't1', 0x5000), ('sw', 't1', 0, 't0'),
           *_li('t0', 0x10007010), *([('sw', 't1', 0, 't0')] * 8)] if truco == 'ipu-mitad' else []),
        *(_ps2_en_linea_preparar() if en_linea else []),
        # SetupThread, como el arranque de cualquier juego: sin hilo principal, la app no puede pararlo
        *([('addiu', 'v1', 'zero', 0x3C), ('addu', 'a0', 'zero', 'zero'), *_li('a1', 0x00700000), *_li('a2', 0x10000),
           *_li('a3', 0x00720000), ('syscall',), ('nop',)] if sin_esperar else []),
        # Con espera pura: AddIntcHandler(2, rutina, 0, 0), EnableIntc(2) y el puntero a la función, en 0x00200030
        *([('addiu', 'v1', 'zero', 0x10), ('addiu', 'a0', 'zero', 2), *_li('a1', PURA_RUTINA), ('addu', 'a2', 'zero', 'zero'),
           ('addu', 'a3', 'zero', 'zero'), ('syscall',), ('nop',),
           ('addiu', 'v1', 'zero', 0x14), ('addiu', 'a0', 'zero', 2), ('syscall',), ('nop',),
           ('lui', 't4', 0x0020), *_li('t5', PURA_FUNCION), ('sw', 't5', 0x30, 't4')] if pura else []),
        ('addu', 's0', 'zero', 'zero'),
        ('lui', 's1', 0x0020),                                       # contador en 0x00200000
        *_li('s2', color),
        'imagen:',
        ('lui', 't0', 0x1200),
        # Con espera de dos bloques (v0.73.0), la espera a la pantalla como la de Manhunt 2: «beql t1,t3,fuera» con
        # una lectura en el hueco (solo al salir) y otro bloque que lee y vuelve con un salto fijo. Play! no la
        # reconocía; si el núcleo la marca mal, el juego se queda sin imágenes
        *([('addiu', 't3', 'zero', 8), ('addu', 't1', 'zero', 'zero'),
           'espera_dos:', ('beql', 't1', 't3', 'fuera_espera'), ('lw', 't2', 0x1000, 't0'),
           ('lw', 't1', 0x1000, 't0'), ('andi', 't1', 't1', 8), ('beq', 'zero', 'zero', 'espera_dos'), ('nop',),
           'fuera_espera:'] if espera_dos else
          # Sin esperar a la pantalla (v0.110.0), como Los Simpson: Hit & Run: enseña cada imagen en cuanto la acaba, con
          # un cambio de una fila (DBY), y trabaja unos 2,4 millones de ciclos en cada una (medio campo; la palabra es sll t1,t1,11)
          [('andi', 't1', 's0', 1), ('.word', 0x00094AC0), ('ori', 't2', 'zero', 0x1400), ('sw', 't2', 0x70, 't0'),
           ('sw', 't1', 0x74, 't0'), *_li('t1', 600_000), 'trabajo:', ('addiu', 't1', 't1', -1), ('addu', 't2', 't2', 't1'),
           ('bne', 't1', 'zero', 'trabajo'), ('nop',)] if sin_esperar else
          # Con espera pura (v0.155.0), como Burnout 3: no mira el hardware, sino una cuenta que sube la rutina del retrazado,
          # en un bucle de varios bloques con una llamada por puntero. Ni Play! ni la espera de dos bloques lo reconocen
          [('lui', 't4', 0x0020), ('lw', 't5', 0x24, 't4'),
           *([('addu', 's4', 'zero', 'zero'), ('ori', 's5', 'zero', 2000), ('sw', 'zero', 0x38, 't4'),
              'cuenta:', ('sw', 's5', 0x3C, 't4'), ('lw', 't6', 0x38, 't4'), ('bne', 't6', 'zero', 'cuenta_mal'), ('addiu', 's4', 's4', 1),
              ('addu', 'v0', 's4', 'zero'), ('.word', 0x02A2102B),                            # sltu v0,s5,v0
              ('beq', 'v0', 'zero', 'cuenta'), ('nop',),
              ('addiu', 't6', 'zero', 2001), ('beq', 's4', 't6', 'cuenta_bien'), ('nop',),
              'cuenta_mal:', ('j', 'cuenta_mal'), ('nop',),
              'cuenta_bien:', ('addu', 's4', 'zero', 'zero'), *_li('s5', 0xFFFFFF)] if contador else []),
           *([('lui', 's6', 0x7000), ('sw', 's5', 0x3440, 's6')] if rapida else []),
           'pura:', *([('lw', 't7', 0x3440, 's6')] if rapida else []), ('lw', 't6', 0x20, 't4'), ('addu', 's3', 'zero', 'zero'),
           ('beql', 't6', 't5', 'pura_igual'), ('addiu', 's3', 'zero', 1),
           'pura_igual:', ('lw', 'v0', 0x30, 't4'), ('beq', 'v0', 'zero', 'pura_sin'), ('addu', 'a0', 's3', 'zero'),
           ('.word', 0x0040F809), ('nop',),                                                  # jalr v0
           'pura_sin:', *([('addu', 'v0', 's4', 'zero'), ('.word', 0x02A2102B), ('bne', 'v0', 'zero', 'cuenta_mal'),
                           ('addiu', 's4', 's4', 1), ('sw', 's5', 0x3C, 't4')] if contador else []),
           ('bne', 's3', 'zero', 'pura'), ('nop',),
           ('sw', 't6', 0x24, 't4')] if pura else
          ['espera:', ('lw', 't1', 0x1000, 't0'), ('andi', 't1', 't1', 8), ('beq', 't1', 'zero', 'espera'), ('nop',)]),
        ('addiu', 't1', 'zero', 8), ('sw', 't1', 0x1000, 't0'),     # borra VSINT
        ('addiu', 's0', 's0', 1), ('sw', 's0', 0, 's1'),
        # Con cuelgue (v0.67.0), como Rogue Galaxy: a las 300 imágenes el procesador se queda en un bucle sin
        # esperar a la pantalla ni dibujar. «Capturar fotograma» tiene que terminar igual
        *([('addiu', 't1', 'zero', 300), ('bne', 's0', 't1', 'sigue'), ('nop',),
           'colgado:', ('addiu', 't2', 't2', 1), ('j', 'colgado'), ('nop',), 'sigue:'] if cuelgue else []),
        *(_ps2_lote_en_bucle() if lote else []),
        *(_ps2_llamadas() if llamadas else []),
        *(_ps2_en_linea_bucle(en_linea) if en_linea else []),
        # Con banderas, el microprograma A de la VU1 en cada imagen (v0.66.0: la captura lo graba)
        *([('.word', 0x48C0F800)] if banderas else []),
        # Color del fondo: rojo que sube con cada imagen, algo de verde y azul
        # (con alfa de destino, el fondo con alfa 0: solo el cuadrado verde lo lleva)
        ('andi', 't1', 's0', 0xFF), ('lui', 't2', 0x0080 if alfa_destino else 0x8080), ('ori', 't2', 't2', 0x2000),
        ('addu', 't1', 't1', 't2'), ('sw', 't1', 0, 's2'),
        # (la palabra es sltiu t1,s0,620) Llegan 48 bytes: 32 acaban la orden y sobra un grupo de 16 (IPU_CTRL, 1). Verde; si la orden ha vuelto a empezar, rojo
        *([('addiu', 't1', 'zero', 600), ('bne', 's0', 't1', 'ipu_mira'), ('nop',),
           *_li('t0', 0x10007010), *([('sw', 't1', 0, 't0')] * 12),
           'ipu_mira:', ('.word', 0x2E09026C), ('bne', 't1', 'zero', 'ipu_sigue'), ('nop',),
           *_li('t0', 0x10002010), ('lw', 't1', 0, 't0'), ('addiu', 't2', 'zero', 1), ('bne', 't1', 't2', 'ipu_mal'), ('nop',),
           *_li('t1', 0x8000FF00), ('beq', 'zero', 'zero', 'ipu_sigue'), ('sw', 't1', 0, 's2'),
           'ipu_mal:', *_li('t1', 0x800000FF), ('sw', 't1', 0, 's2'),
           'ipu_sigue:'] if truco == 'ipu-mitad' else []),
        # Los campos impares, media línea más arriba: OFY a 8 dieciseisavos (la palabra es sll t1,t1,3)
        *([('andi', 't1', 's0', 1), ('.word', 0x000948C0), *_li('t0', PS2_PAQUETE + 16 * 3 + 4), ('sw', 't1', 0, 't0')] if truco == 'campos' else []),
        *_li('t0', 0x1000A000),                                      # DMA de la GIF (canal 2)
        *_li('t1', PS2_PAQUETE), ('sw', 't1', 0x10, 't0'),          # D2_MADR
        ('ori', 't1', 'zero', cuadruples), ('sw', 't1', 0x20, 't0'),    # D2_QWC
        ('addiu', 't1', 'zero', 0x101), ('sw', 't1', 0x00, 't0'),   # D2_CHCR: desde memoria, en marcha
        'dma:',
        ('lw', 't1', 0x00, 't0'), ('andi', 't1', 't1', 0x100), ('bne', 't1', 'zero', 'dma'), ('nop',),
        ('j', 'imagen'), ('nop',),
    ]
    codigo = _mips(programa)
    assert len(codigo) <= PS2_PAQUETE - PS2_BASE
    segmento = codigo + bytes(PS2_PAQUETE - PS2_BASE - len(codigo)) + paquete + subida
    assert PS2_BASE + len(segmento) <= 0x00200000, 'el programa pisaría el contador'
    cabecera = bytearray(52)
    cabecera[0:16] = b'\x7fELF\x01\x01\x01' + bytes(9)
    struct.pack_into('<HHIIIIIHHHHHH', cabecera, 16, 2, 8, 1, PS2_BASE, 52, 0, 0, 52, 32, 1, 40, 0, 0)
    programa_h = struct.pack('<IIIIIIII', 1, 0x80, PS2_BASE, PS2_BASE, len(segmento), len(segmento), 7, 0x10)
    elf = bytes(cabecera) + programa_h
    return elf + bytes(0x80 - len(elf)) + segmento


def ps2_iso(dibujos: int = 0, texturas: int = 0, codigo: bool = False, redondeo: bool | str = False, dibujado: bool = False,
            lote: bool = False, recorte: bool = False, llamadas: bool = False, banderas: bool = False,
            cuelgue: bool = False, profundidad: bool | str = False, alfa_destino: bool = False, en_linea: int = 0,
            espera_dos: bool = False, pantalla: bool | str = False, alfa_indice: bool = False, sin_esperar: bool = False,
            mismo_sitio: bool = False, ventana: bool = False, repaso: bool = False, filas: bool = False,
            borrado: bool = False, paletas: bool = False, alfa_fallo: bool = False, alfa_24: bool = False, truco: str = '') -> bytes:
    """DVD en ISO 9660 (sectores de 2 KB) con SYSTEM.CNF y el programa en la raíz. Con dibujos, el de la
    prueba de carga (v0.58.0); con texturas, el de los lotes con textura (v0.58.2); con código, el que se
    reescribe a sí mismo (v0.58.3)."""
    elf = ps2_elf(dibujos, texturas, codigo, redondeo, dibujado, lote, recorte, llamadas, banderas, cuelgue,
                  profundidad, alfa_destino, en_linea, espera_dos, pantalla, alfa_indice, sin_esperar, mismo_sitio, ventana, repaso, filas, borrado,
                  paletas, alfa_fallo, alfa_24, truco)
    # Las cuentas con todo el alcance de la consola van por juego (src/emulador/decimalesPs2.ts): ese disco lleva otro código
    codigo_disco = b'PUCH_000.01' if truco == 'decimales' else b'SLUS_000.01'
    cnf = b'BOOT2 = cdrom0:\\' + codigo_disco + b';1\r\nVER = 1.00\r\nVMODE = NTSC\r\n'
    RAIZ, CNF, ELF = 20, 21, 22
    total = ELF + (len(elf) + 2047) // 2048 + 8
    raiz = b''.join([
        _registro(b'\0', RAIZ, 2048, True),
        _registro(b'\1', RAIZ, 2048, True),
        _registro(codigo_disco + b';1', ELF, len(elf), False),
        _registro(b'SYSTEM.CNF;1', CNF, len(cnf), False),
    ]).ljust(2048, b'\0')
    tabla = bytes([1, 0]) + RAIZ.to_bytes(4, 'little') + (1).to_bytes(2, 'little') + b'\0\0'
    tabla_m = bytes([1, 0]) + RAIZ.to_bytes(4, 'big') + (1).to_bytes(2, 'big') + b'\0\0'
    pvd = bytearray(2048)
    pvd[0:6] = b'\x01CD001'
    pvd[6] = 1
    pvd[8:40] = b'PLAYSTATION'.ljust(32)
    pvd[40:72] = b'PUCHIPRUEBA2'.ljust(32)
    pvd[80:88] = _ambos(total, 4)
    pvd[120:124] = _ambos(1, 2)
    pvd[124:128] = _ambos(1, 2)
    pvd[128:132] = _ambos(2048, 2)
    pvd[132:140] = _ambos(len(tabla), 4)
    pvd[140:144] = (18).to_bytes(4, 'little')
    pvd[148:152] = (19).to_bytes(4, 'big')
    pvd[156:190] = _registro(b'\0', RAIZ, 2048, True)
    pvd[190:318] = b' ' * 128
    pvd[881] = 1
    fin = bytearray(2048)
    fin[0:7] = b'\xffCD001\x01'
    sectores = [bytes(2048)] * 16 + [bytes(pvd), bytes(fin), tabla.ljust(2048, b'\0'), tabla_m.ljust(2048, b'\0'),
                                      raiz, cnf.ljust(2048, b'\0')]
    sectores += [elf[i:i + 2048].ljust(2048, b'\0') for i in range(0, len(elf), 2048)]
    sectores += [bytes(2048)] * (total - len(sectores))
    return b''.join(sectores)


def main() -> None:
    SALIDA.mkdir(parents=True, exist_ok=True)
    (SALIDA / 'prueba.gba').write_bytes(gba())
    (SALIDA / 'prueba.gb').write_bytes(gb())
    (SALIDA / 'prueba.sfc').write_bytes(snes())
    (SALIDA / 'prueba.nds').write_bytes(nds())
    (SALIDA / 'prueba.nes').write_bytes(nes())
    (SALIDA / 'prueba.md').write_bytes(md())
    (SALIDA / 'prueba.sms').write_bytes(sms())
    (SALIDA / 'prueba.gg').write_bytes(gg())
    (SALIDA / 'prueba.z64').write_bytes(n64())
    (SALIDA / 'prueba-psx.bin').write_bytes(psx_bin())
    (SALIDA / 'prueba-psx.cue').write_text(PSX_CUE, newline='')
    (SALIDA / 'prueba-psx-2.bin').write_bytes(psx_bin(segundo=True))
    (SALIDA / 'prueba-psx-dibujo.bin').write_bytes(psx_bin(dibujo=True))
    # El mismo CD en CHD (comprimido), con chdman (de MAME), si está instalado
    if shutil.which('chdman'):
        chd = SALIDA / 'prueba-psx.chd'
        chd.unlink(missing_ok=True)
        subprocess.run(['chdman', 'createcd', '-i', str(SALIDA / 'prueba-psx.cue'), '-o', str(chd)], check=True,
                       stdout=subprocess.DEVNULL)
    else:
        print('Sin chdman: prueba-psx.chd no se ha regenerado')
    # Saturn: el disco de las pruebas (poca carga) en BIN y CUE y en CHD, y el de la prueba de
    # rendimiento, con el reparto de un juego típico (el maestro 48 vueltas de 79 por imagen, el esclavo
    # 48 de 97 y 300 figuras de 24 x 24)
    (SALIDA / 'prueba-saturn.bin').write_bytes(saturn_bin())
    (SALIDA / 'prueba-saturn.cue').write_text(saturn_cue('prueba-saturn.bin'), newline='')
    # Un disco europeo (v0.54.1), para comprobar que el núcleo emula a 50 Hz los juegos de esa región
    (SALIDA / 'prueba-saturn-pal.bin').write_bytes(saturn_bin(regiones='E'))
    (SALIDA / 'prueba-saturn-pal.cue').write_text(saturn_cue('prueba-saturn-pal.bin'), newline='')
    (SALIDA / 'prueba-saturn-carga.bin').write_bytes(saturn_bin(vm=48, vs=48, figuras=300, lado=24))
    (SALIDA / 'prueba-saturn-carga.cue').write_text(saturn_cue('prueba-saturn-carga.bin'), newline='')
    if shutil.which('chdman'):
        chd = SALIDA / 'prueba-saturn.chd'
        chd.unlink(missing_ok=True)
        subprocess.run(['chdman', 'createcd', '-i', str(SALIDA / 'prueba-saturn.cue'), '-o', str(chd)], check=True,
                       stdout=subprocess.DEVNULL)
    else:
        print('Sin chdman: prueba-saturn.chd no se ha regenerado')
    # Mega CD (v0.75.0): la BIOS de prueba y el disco de Estados Unidos, en BIN y CUE (datos y música) y en
    # CHD, y uno europeo, para comprobar que la app pide la BIOS de la región del disco
    (SALIDA / 'prueba-mcd-bios.bin').write_bytes(mcd_bios())
    (SALIDA / 'prueba-mcd.bin').write_bytes(mcd_bin())
    (SALIDA / 'prueba-mcd-musica.bin').write_bytes(mcd_musica())
    (SALIDA / 'prueba-mcd.cue').write_text(mcd_cue('prueba-mcd.bin', 'prueba-mcd-musica.bin'), newline='')
    (SALIDA / 'prueba-mcd-eur.bin').write_bytes(mcd_bin(0x64))
    (SALIDA / 'prueba-mcd-eur.cue').write_text(mcd_cue('prueba-mcd-eur.bin', 'prueba-mcd-musica.bin'), newline='')
    if shutil.which('chdman'):
        chd = SALIDA / 'prueba-mcd.chd'
        chd.unlink(missing_ok=True)
        subprocess.run(['chdman', 'createcd', '-i', str(SALIDA / 'prueba-mcd.cue'), '-o', str(chd)], check=True,
                       stdout=subprocess.DEVNULL)
    else:
        print('Sin chdman: prueba-mcd.chd no se ha regenerado')
    with zipfile.ZipFile(SALIDA / 'prueba.zip', 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('LEEME.txt', 'ROM de prueba comprimida')
        z.writestr('Prueba comprimida.gba', gba())
    (SALIDA / 'prueba-neogeo-bios.zip').write_bytes(neogeo_bios_zip())
    (SALIDA / 'prueba-neogeo.zip').write_bytes(neogeo_juego_zip())
    # PlayStation 2 (v0.57.0): el DVD de prueba en ISO y en CHD (createdvd)
    (SALIDA / 'prueba-ps2.iso').write_bytes(ps2_iso())
    # Con 1.500 dibujos por imagen, como un juego en 3D, para medir el dibujo (v0.58.0)
    (SALIDA / 'prueba-ps2-carga.iso').write_bytes(ps2_iso(dibujos=1500))
    # Con 1.000 lotes de triángulos con textura y paleta por imagen, como un juego en 3D (v0.58.2)
    (SALIDA / 'prueba-ps2-texturas.iso').write_bytes(ps2_iso(texturas=1000))
    # Con código que se reescribe, con el procesador y por DMA, como al cargar otra parte de un juego (v0.58.3)
    (SALIDA / 'prueba-ps2-codigo.iso').write_bytes(ps2_iso(codigo=True))
    (SALIDA / 'prueba-ps2-redondeo.iso').write_bytes(ps2_iso(redondeo=True))
    (SALIDA / 'prueba-ps2-redondeo-vu.iso').write_bytes(ps2_iso(redondeo='vu'))
    # Lo dibujado usado como textura con otro ancho, como las sombras y los efectos de muchos juegos (v0.60.0)
    (SALIDA / 'prueba-ps2-dibujado.iso').write_bytes(ps2_iso(dibujado=True))
    # Un trozo de lo dibujado usado como textura, copiado dentro de la tarjeta gráfica (v0.119.0)
    (SALIDA / 'prueba-ps2-ventana.iso').write_bytes(ps2_iso(ventana=True))
    # Recorte de una textura que es lo dibujado, sin truncar el límite (v0.63.0)
    (SALIDA / 'prueba-ps2-recorte.iso').write_bytes(ps2_iso(recorte=True))
    # Llamadas al sistema seguidas, sin volver al bucle de Play! (v0.64.0)
    (SALIDA / 'prueba-ps2-llamadas.iso').write_bytes(ps2_iso(llamadas=True))
    # Banderas de la VU1: un microprograma que no las lee y después otro que sí (v0.65.0)
    (SALIDA / 'prueba-ps2-banderas.iso').write_bytes(ps2_iso(banderas=True))
    # Las raíces de la VU1, leídas justo en el ciclo en que cambian (v0.133.0)
    (SALIDA / 'prueba-ps2-efu.iso').write_bytes(ps2_iso(truco='efu'))
    # Los números más grandes de la consola, que no son infinitos (v0.168.0, X-Men Origins: Wolverine)
    (SALIDA / 'prueba-ps2-decimales.iso').write_bytes(ps2_iso(truco='decimales'))
    # Un programa de la VU0 que espera señales del procesador (v0.169.0, Ratchet & Clank)
    (SALIDA / 'prueba-ps2-vu0.iso').write_bytes(ps2_iso(truco='vu0'))
    (SALIDA / 'prueba-ps2-cuelgue.iso').write_bytes(ps2_iso(cuelgue=True))
    (SALIDA / 'prueba-ps2-profundidad.iso').write_bytes(ps2_iso(profundidad=True))
    (SALIDA / 'prueba-ps2-alfa-destino.iso').write_bytes(ps2_iso(alfa_destino=True))
    (SALIDA / 'prueba-ps2-alfa-fallo.iso').write_bytes(ps2_iso(alfa_fallo=True))
    # El alfa de lo dibujado como índice de una paleta (v0.98.0)
    (SALIDA / 'prueba-ps2-alfa-indice.iso').write_bytes(ps2_iso(alfa_indice=True))
    # Texturas distintas subidas al mismo sitio, una por dibujo (v0.114.0)
    (SALIDA / 'prueba-ps2-mismo-sitio.iso').write_bytes(ps2_iso(mismo_sitio=True))
    # Un dibujo repetido con la prueba de alfa de destino, y las imágenes con las filas justas (v0.121.0)
    (SALIDA / 'prueba-ps2-repaso.iso').write_bytes(ps2_iso(repaso=True))
    (SALIDA / 'prueba-ps2-filas.iso').write_bytes(ps2_iso(filas=True))
    (SALIDA / 'prueba-ps2-borrado.iso').write_bytes(ps2_iso(borrado=True))
    (SALIDA / 'prueba-ps2-paletas.iso').write_bytes(ps2_iso(paletas=True))
    # Profundidad dibujada leída como textura (v0.78.0, Tales of the Abyss)
    (SALIDA / 'prueba-ps2-profundidad-leida.iso').write_bytes(ps2_iso(profundidad='leida'))
    # Una imagen de 32 bits leída como textura de 24 (v0.130.0, Burnout 3: Takedown)
    (SALIDA / 'prueba-ps2-alfa-24.iso').write_bytes(ps2_iso(alfa_24=True))
    # Los trucos de memoria y las mezclas de Need for Speed: Most Wanted, Burnout 3 y Gran Turismo 4 (v0.131.0)
    # y los objetos pintados en capas (v0.135.0), los que leen el alfa de la
    # imagen, las imágenes pequeñas dibujadas a la vez que la pantalla y las páginas borradas a medias (v0.138.0)
    # y las sombras contadas en el alfa y la imagen suavizada por tiras de Jak and Daxter (v0.150.0)
    for truco in ('bytes', 'memoria', 'mezclas', 'capas', 'vanas', 'esperas', 'apartes', 'mitades', 'columnas', 'huecos', 'trozos', 'montones', 'pareja', 'video', 'curva-suma', 'ipu', 'ipu-mitad', 'letras', 'solo-altos', 'alfa-fila', 'copia', 'niveles', 'niveles-juego', 'niveles-dibujados', 'alfa-nula', 'espera-pura', 'espera-contador', 'espera-rapida', 'campos',
                  'sombras', 'tiras', 'tira-suelta', 'descartados', 'media-z'):
        (SALIDA / f'prueba-ps2-{truco}.iso').write_bytes(ps2_iso(truco=truco))
    # Dos formatos en la misma zona de profundidad (v0.130.0, Need for Speed: Most Wanted)
    (SALIDA / 'prueba-ps2-formatos-z.iso').write_bytes(ps2_iso(profundidad='formatos'))
    (SALIDA / 'prueba-ps2-pantalla.iso').write_bytes(ps2_iso(pantalla=True))
    # La misma imagen enseñada con DBY = 32 (v0.77.0)
    (SALIDA / 'prueba-ps2-pantalla-dby.iso').write_bytes(ps2_iso(pantalla='dby'))
    (SALIDA / 'prueba-ps2-lote.iso').write_bytes(ps2_iso(lote=True))
    # Funciones minúsculas en línea, y una que se reescribe (v0.72.0)
    (SALIDA / 'prueba-ps2-enlinea.iso').write_bytes(ps2_iso(en_linea=500))
    # Espera de dos bloques (v0.73.0), como la de Manhunt 2
    (SALIDA / 'prueba-ps2-espera.iso').write_bytes(ps2_iso(espera_dos=True))
    (SALIDA / 'prueba-ps2-sin-esperar.iso').write_bytes(ps2_iso(sin_esperar=True))
    if shutil.which('chdman'):
        chd = SALIDA / 'prueba-ps2.chd'
        chd.unlink(missing_ok=True)
        subprocess.run(['chdman', 'createdvd', '-i', str(SALIDA / 'prueba-ps2.iso'), '-o', str(chd)], check=True,
                       stdout=subprocess.DEVNULL)
    else:
        print('Sin chdman: prueba-ps2.chd no se ha regenerado')
    print('ROMs de prueba en', SALIDA)


if __name__ == '__main__':
    main()
