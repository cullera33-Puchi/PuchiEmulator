#!/usr/bin/env python3
# azar.py <semilla> <salida.nds>: un programa al azar para el ARM9 (ARM y Thumb; RAM con y sin caché, TCM, vídeo y registros; bucles,
# llamadas, tablas, interrupciones y código que se cambia a sí mismo). Lo compara arm9.mjs con y sin traductor
import random, subprocess, sys, tempfile, os
aqui = os.path.dirname(os.path.abspath(__file__))
semilla, salida = int(sys.argv[1]), sys.argv[2]
R = random.Random(semilla)
C = ['eq','ne','cs','cc','mi','pl','vs','vc','hi','ls','ge','lt','gt','le']
L = ['r0','r1','r2','r3','r4','r5','r6','r7']  # los que se usan a lo loco
def r(): return R.choice(L)
def cond(p=.25): return R.choice(C) if R.random() < p else ''
def imm(): return '#0x%x' % (lambda v, g: ((v >> g) | (v << (32 - g))) & 0xFFFFFFFF)(R.choice([R.randrange(256), 0, 1, 255]), 2 * R.randrange(16) if R.random() < .6 else 0)
def op2(reg=True):
    k = R.random()
    if k < .35: return imm()
    x = R.choice(L + ['sp', 'lr']) if reg else r()
    if k < .6: return x
    if k < .9:
        t = R.choice(['lsl','lsr','asr','ror'])
        return '%s,%s #%d' % (x, t, R.randrange(1, 32)) if R.random() < .9 else x + ',rrx'
    return '%s,%s %s' % (r(), R.choice(['lsl','lsr','asr','ror']), r())
def alu():
    o, s, c = R.choice(['and','eor','sub','rsb','add','adc','sbc','rsc','orr','bic']), 's' * (R.random() < .5), cond()
    k = R.random()
    if k < .5: return '%s%s%s %s,%s,%s' % (o, s, c, r(), R.choice(L + ['pc'] * (R.random() < .1)), op2())
    if k < .75: return '%s%s %s,%s' % (R.choice(['tst','teq','cmp','cmn']), c, r(), op2())
    return '%s%s%s %s,%s' % (R.choice(['mov','mvn']), s, c, r(), op2())
def mul():
    a, b, d, e = R.sample(L, 4); s, c = 's' * (R.random() < .4), cond()
    k = R.randrange(9)
    if k == 0: return 'mul%s%s %s,%s,%s' % (s, c, a, b, d)
    if k == 1: return 'mla%s%s %s,%s,%s,%s' % (s, c, a, b, d, e)
    if k == 2: return '%s%s%s %s,%s,%s,%s' % (R.choice(['umull','umlal','smull','smlal']), s, c, a, b, d, e)
    if k == 3: return 'smla%s%s%s %s,%s,%s,%s' % (R.choice('bt'), R.choice('bt'), c, a, b, d, e)
    if k == 4: return 'smul%s%s%s %s,%s,%s' % (R.choice('bt'), R.choice('bt'), c, a, b, d)
    if k == 5: return R.choice(['smlaw%s%s %s,%s,%s,%s' % (R.choice('bt'), c, a, b, d, e), 'smulw%s%s %s,%s,%s' % (R.choice('bt'), c, a, b, d)])
    if k == 6: return 'clz%s %s,%s' % (c, a, b)
    if k == 7: return '%s%s %s,%s,%s' % (R.choice(['qadd','qsub','qdadd','qdsub']), c, a, b, d)
    return 'smlal%s%s%s %s,%s,%s,%s' % (R.choice('bt'), R.choice('bt'), c, a, b, d, e)
# Bases: r8 RAM con caché, r9 DTCM, r10 la que toque. r11 de paso
SITIOS = ['0x02200000', '0x027E2000', '0x06800000', '0x05000000', '0x02600000', '0x04000280', '0x04000290', '0x01FFC000', '0x02200FF0']
def mem():
    b, c = R.choice(['r8','r8','r9','r9','r10']), cond()
    d = r()
    t = R.choice(['ldr','ldr','str','ldrb','strb','ldrh','strh','ldrsb','ldrsh'])
    corto = t[3:] in ('h','sb','sh')
    k = R.random()
    if k < .5:
        off = R.randrange(256 if corto else 0x3FF); s = R.choice(['', '-']) if b != 'r10' and R.random() < .2 else ''
        if b == 'r10': off &= 15
        elif t in ('ldr','str') and R.random() < .8: off &= ~3
        return '%s%s %s,[%s,#%s%d]' % (t, c, d, b, s, off)
    if k < .75:
        q = 'and r11,%s,#%d\n' % (r(), 15 if b == 'r10' else 255)
        if corto: return q + '%s%s %s,[%s,r11]' % (t, c, d, b)
        z = R.choice(['', ',lsl #1', ',lsr #2', ',asr #1', ',ror #30', ',rrx' if False else '']) if b != 'r10' else ''
        return q + '%s%s %s,[%s,%sr11%s]' % (t, c, d, b, R.choice(['','-']) if b != 'r10' else '', z)
    b = R.choice(['r8','r9'])
    o = R.randrange(64)
    return '%s%s %s,%s' % (t, c, d, R.choice(['[%s,#%s%d]!' % (b, R.choice(['','-']), o), '[%s],#%s%d' % (b, R.choice(['','-']), o)]))
def varios():
    b, c = R.choice(['r8','r9','r9','r10']), cond(.15)
    ls = sorted(R.sample(range(8), R.randrange(1, 8 if b != 'r10' else 3)))
    regs = '{' + ','.join('r%d' % i for i in ls) + '}'
    w = '!' if b != 'r10' and R.random() < .5 else ''
    if b == 'r10': return '%sia%s %s,%s' % (R.choice(['ldm','stm']), c, b, regs)
    return '%s%s%s %s%s,%s' % (R.choice(['ldm','stm']), R.choice(['ia','ib','da','db']), c, b, w, regs)
def raro():
    k = R.randrange(10)
    a, b = R.sample(L, 2)
    if k == 9: return 'ldr %s,=0x%x\n%s %s,[%s]' % (a, R.choice([0x04000100, 0x04000104, 0x04000004, 0x04000006, 0x04000214]), R.choice(['ldr', 'ldrh']), a, a) if R.random() < .7 else 'mov r11,#0x04000000\nldrh %s,[r11,#6]' % a
    if k == 0: return 'swp%s %s,%s,[%s]' % (R.choice(['', 'b']), a, b, R.choice(['r8','r9']))
    if k == 1: return '%sd r%d,[%s,#%d]' % (R.choice(['ldr','str']), R.choice([0,2,4,6]), R.choice(['r8','r9']), 4 * R.randrange(60))
    if k == 2: return 'mrs r11,cpsr\norr r11,r11,#0x80\nmsr cpsr_c,r11\n%s\nbic r11,r11,#0x80\nmsr cpsr_c,r11' % alu()
    if k == 3: return 'mrs %s,cpsr' % a
    if k == 4: return 'msr cpsr_f,%s' % R.choice([a, '#0x%x0000000' % R.randrange(16)])
    if k == 5: return 'mcr p15,0,r8,c7,%s,1' % R.choice(['c10','c6','c5'])
    if k == 6: return 'mrc p15,0,%s,c1,c0,0' % a
    if k == 7: return 'ldr %s,=0x%x' % (a, R.randrange(1 << 32))
    return 'mrs r11,cpsr\nmsr cpsr_c,#0x92\nmov %s,sp\nmsr cpsr_c,r11' % a
def instr():
    k = R.random()
    return alu() if k < .48 else mul() if k < .58 else mem() if k < .84 else varios() if k < .92 else raro()
def tins():
    a, b, c = r(), r(), r(); k = R.randrange(20)
    if k < 3: return '%s %s,%s,#%d' % (R.choice(['lsls','lsrs','asrs']), a, b, R.randrange(1, 32))
    if k < 5: return '%s %s,%s,%s' % (R.choice(['adds','subs']), a, b, R.choice([c, '#%d' % R.randrange(8)]))
    if k < 8: return '%s %s,#%d' % (R.choice(['movs','cmp','adds','subs']), a, R.randrange(256))
    if k < 12: return '%s %s,%s' % (R.choice(['ands','eors','lsls','lsrs','asrs','adcs','sbcs','rors','tst','cmp','cmn','orrs','bics','mvns']), a, b)
    if k == 12: return 'muls %s,%s' % (a, b)
    if k == 13: return R.choice(['negs %s,%s' % (a, b), 'mov %s,r8' % a, 'add %s,r9' % a, 'cmp %s,r8' % a, 'mov r11,%s' % a, 'add %s,sp,#%d' % (a, 4 * R.randrange(20)), 'add %s,pc,#%d' % (a, 4 * R.randrange(20)), 'ldr %s,=0x%x' % (a, R.randrange(1 << 32))])
    if k == 14: return 'str %s,[sp,#%d]\nldr %s,[sp,#%d]' % (a, 4 * R.randrange(8), b, 4 * R.randrange(8))
    if k == 15:
        ls = sorted(R.sample(range(7), R.randrange(1, 6)))
        return 'mov r7,r%d\n%s r7!,{%s}' % (R.choice([8, 9]), R.choice(['ldmia', 'stmia']), ','.join('r%d' % i for i in ls))
    x = R.choice(['r8','r9','r9','r10']); t = R.choice(['ldr','str','ldrb','strb','ldrh','strh']); m = {'': 4, 'b': 1, 'h': 2}[t[3:]]
    q = 'mov r7,%s\n' % x
    d = R.choice(L[:7])
    if k < 18: return q + '%s %s,[r7,#%d]' % (t, d, m * R.randrange(4 if x == 'r10' else 31))
    e = R.choice([z for z in L[:7]])
    return q + 'movs %s,#%d\n%s %s,[r7,%s]' % (e, R.randrange(15 if x == 'r10' else 255), R.choice([t, 'ldrsb', 'ldrsh']), d, e)
sal = []; P = sal.append
nf, nt, contador, parche = 7, 5, [0], []
def bases():
    P('ldr r8,=0x%x' % (0x02200000 + R.choice([0x800, 0x1000, 0xFF0, 0x2004])))
    P('ldr r9,=0x03000%x' % R.choice([0x800, 0x1000, 0xFFC]))
    P('ldr r10,=%s' % R.choice(SITIOS))
def salta_atras(et, pulgar=False):
    n = contador[0]; contador[0] += 4
    P('ldr r7,=contadores+%d\nldr r6,[r7]\nsub%s r6,#1\n%s\nstr r6,[r7]' % (n, 's' if pulgar else 's r6,', 'bgt 77f\nmovs r6,#%d\nstr r6,[r7]\nb 78f\n77: str r6,[r7]\nb %s\n78:' % (R.randrange(2, 9), et) if pulgar else 'movle r6,#%d' % R.randrange(2, 9)) + ('' if pulgar else '\nbgt %s' % et))
def cuerpo(nombre, bloques, pulgar, llama):
    hechas = 0
    for b in range(bloques):
        P('%s_%d:' % (nombre, b))
        if not pulgar and R.random() < .3 or b == 0 and not pulgar: bases()
        for _ in range(R.randrange(1, 14)): P(tins() if pulgar else instr())
        k = R.random()
        if k < .4 and b + 1 < bloques: P('b%s %s_%d' % (R.choice(C), nombre, R.randrange(b + 1, min(b + 4, bloques))))
        elif k < .6 and b > 0: salta_atras('%s_%d' % (nombre, R.randrange(max(0, b - 3), b + 1)), pulgar)
        elif k < .8 and llama and hechas < 4:
            hechas += 1; f = R.choice(llama)
            if pulgar: P('bl %s' % f if f[0] == 't' else 'blx %s' % f)
            elif R.random() < .3: P('ldr r11,=%s%s\nblx r11' % (f, '+0x400000' if f[0] != 'i' and R.random() < .6 else ''))
            else: P(('blx %s' if f[0] == 't' else 'bl%s ' % cond(.3) + '%s') % f)
        elif k < .9 and not pulgar and b + 4 < bloques:
            P('and r11,%s,#3\nadd pc,pc,r11,lsl #2\nnop\n' % r() + '\n'.join('b %s_%d' % (nombre, b + 1 + i) for i in range(4)))
        elif k < .93 and not pulgar:
            i = len(parche); parche.append(i)
            P('ldr r11,=parche%d\nldr r7,=0x%08x\nldr r6,[r11]\neor r6,r6,r7\nstr r6,[r11]\n%s\nnop\nparche%d: add r5,r5,#1' % (i, 0xE2855001 ^ 0xE2455003, '\n'.join(alu() for _ in range(R.randrange(3))), i))
P('.syntax unified\n.cpu arm946e-s')
nombre_a = lambda j: ('i%d' if j in (2, 5) else 'a%d') % j
for i in range(nf):
    n = nombre_a(i)
    P('.section %s,"ax"\n.arm\n.type %s,%%function\n%s:' % ('.itcm' if n[0] == 'i' else '.text', n, n))
    hoja = i == 0 or R.random() < .3
    if not hoja: P('push {r4-r7,lr}')
    cuerpo(n, R.randrange(2, 9), False, [] if hoja else [nombre_a(j) for j in range(i)][-3:] + ['t%d' % j for j in range(min(i, nt))][-2:])
    P('bx lr' if hoja and (i == 0 or R.random() < .5) else 'mov pc,lr' if hoja else R.choice(['pop {r4-r7,pc}', 'pop {r4-r7,lr}\nbx lr', 'ldmia sp!,{r4-r7,pc}', 'ldmia sp,{r4-r7}\nadd sp,sp,#16\nldr pc,[sp],#4']))
    P('.ltorg')
for i in range(nt):
    P('.text\n.thumb\n.thumb_func\nt%d: push {r4-r7,lr}\nsub sp,#64' % i)
    cuerpo('t%d' % i, R.randrange(2, 8), True, [nombre_a(0)] + ['t%d' % j for j in range(i)][-1:])
    P('add sp,#64\npop {r4-r7,pc}\n.align 2\n.ltorg')
todas = [nombre_a(j) for j in range(nf)] + ['t%d' % j for j in range(nt)]
P('.text\n.arm\n.global principal\n.type principal,%function\nprincipal:')
P('mov r0,#0x04000000\nmov r1,#0x80\nstrb r1,[r0,#0x240]\nldr r1,=0x8203\nstr r1,[r0,#0x304]\nmov r1,#1\nstr r1,[r0,#0x208]\nldr r1,=0x19\nstr r1,[r0,#0x210]\nmov r1,#8\nstrh r1,[r0,#4]\nadd r2,r0,#0x100\nldr r1,=0x00C0%04x\nstr r1,[r2]\nldr r1,=0x00C1%04x\nstr r1,[r2,#4]' % (R.randrange(0x8000, 0xFF80), R.randrange(0x8000, 0xFFF0)))
for i, x in enumerate(L): P('ldr %s,=0x%x' % (x, R.randrange(1 << 32)))
P('vuelta:')
cuerpo('p', 30, False, todas)
P('ldr r0,=vueltas\nldr r1,[r0]\nadd r1,r1,#1\nstr r1,[r0]\nb vuelta\n.ltorg')
P('.bss\n.global vblanks\nvblanks: .space 4\nvueltas: .space 4\ncontadores: .space %d' % (contador[0] + 4))
t = tempfile.mkdtemp()
open(t + '/azar.s', 'w').write('\n'.join(sal) + '\n')
if os.environ.get('VER'): open(os.environ['VER'], 'w').write('\n'.join(sal) + '\n')
sys.exit(subprocess.call(['bash', aqui + '/roms/monta.sh', os.path.abspath(salida)[:-4], '-DTRABAJO=0', '-DAZAR=' + t + '/azar.s'], stdout=subprocess.DEVNULL))
