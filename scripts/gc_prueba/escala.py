#!/usr/bin/env python3
"""Programa sintético grande (propio) para medir la traducción a escala de un juego:
N funciones hoja como las de «bloques» de scripts/gc_prueba/generar.py, llamadas desde
funciones de grupo de 64 llamadas (con marco de pila), y estas desde el bucle principal.
Uso: python3 scripts/gc_prueba/escala.py N VUELTAS [SALIDA] -> SALIDA/escala_N.dol
(por defecto, en .nucleos/gc/pruebas, como generar.py)."""
import os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import generar as g

def fuente(ruta, n):
    rnd = random.Random(0x5CA1A + n)
    l = []; w = l.append
    w('        .include "comun.inc"')
    w('        INICIO 6, 4')
    w('        .data')
    w('        .balign 32')
    w('tabla:')
    for k in range(8000):
        w('        .long 0x%08X' % rnd.getrandbits(32))
    w('        .text')
    w('principal:')
    w('        LI32 r3, 0x2468ACE1')
    w('        li r4, 0')
    w('        LA r30, tabla')
    w('        LI32 r22, VUELTAS')
    ngr = (n + 63) // 64
    w('vuelta:')
    for gi in range(ngr):
        w('        bl grupo_%d' % gi)
    w('        addic. r22, r22, -1')
    w('        bne vuelta')
    w('        li r0, 8000')
    w('        mtctr r0')
    w('        addi r5, r30, -4')
    w('        li r6, 0')
    w('        li r7, 0')
    w('suma_tabla:')
    w('        lwzu r8, 4(r5)')
    w('        add r6, r6, r8')
    w('        xor r7, r7, r8')
    w('        bdnz suma_tabla')
    w('        GUARDA 0, r4, r9')
    w('        GUARDA 1, r3, r9')
    w('        GUARDA 2, r6, r9')
    w('        GUARDA 3, r7, r9')
    w('        b terminar')
    for gi in range(ngr):
        w('grupo_%d:' % gi)
        w('        stwu r1, -16(r1)')
        w('        mflr r0')
        w('        stw r0, 20(r1)')
        for k in range(gi * 64, min(n, gi * 64 + 64)):
            w('        bl f_%d' % k)
        w('        lwz r0, 20(r1)')
        w('        mtlr r0')
        w('        addi r1, r1, 16')
        w('        blr')
    def operacion():
        t = rnd.randrange(16); i = rnd.randrange(1, 0x7FFF); s = rnd.randrange(1, 31)
        return [['addi r3, r3, %d' % (i - 0x4000)], ['xori r3, r3, 0x%X' % i], ['rotlwi r3, r3, %d' % s],
                ['mullw r3, r3, r5'], ['add r3, r3, r5'], ['subf r3, r5, r3'], ['xor r3, r3, r5'],
                ['srawi r6, r3, %d' % s, 'add r3, r3, r6'], ['mulli r3, r3, %d' % (i | 1)],
                ['slwi r6, r5, %d' % s, 'xor r3, r3, r6'], ['andi. r6, r3, 0x%X' % i, 'add r3, r3, r6'],
                ['rlwimi r3, r5, %d, %d, %d' % (s, s // 2, 16 + s // 2)],
                ['addic r3, r3, %d' % (i - 0x4000), 'addze r3, r3'], ['nor r6, r3, r5', 'add r3, r3, r6'],
                ['cntlzw r6, r5', 'rlwnm r3, r3, r6, 0, 31'], ['mulhwu r6, r3, r5', 'add r3, r3, r6']][t]
    conds = [('cmpwi r3, %d', 'blt'), ('cmpwi r3, %d', 'bgt'), ('cmplwi r3, %d', 'bge'),
             ('cmpwi r3, %d', 'beq'), ('cmplwi r3, %d', 'ble'), ('cmpwi r3, %d', 'bne')]
    for k in range(n):
        off = 4 * (k % 8000)
        w('f_%d:' % k)
        w('        lwz r5, %d(r30)' % off)
        for o in operacion() + operacion(): w('        ' + o)
        c, b = rnd.choice(conds)
        w('        ' + c % rnd.randrange(0, 0x7FFF))
        w('        %s 1f' % b)
        for o in operacion(): w('        ' + o)
        w('        b 2f')
        w('1:')
        for o in operacion(): w('        ' + o)
        w('2:      stw r3, %d(r30)' % off)
        w('        add r4, r4, r3')
        w('        blr')
    open(ruta, 'w').write('\n'.join(l) + '\n')

n, vueltas = int(sys.argv[1]), int(sys.argv[2])
aqui = sys.argv[3] if len(sys.argv) > 3 else g.SALIDA
src = os.path.join(aqui, 'obj', 'escala_%d.s' % n)
os.makedirs(os.path.dirname(src), exist_ok=True)
fuente(src, n)
print(g.construir('escala_%d' % n, src, vueltas, '', aqui))
