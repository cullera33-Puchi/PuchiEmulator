# Generates ee_blocks.s: N distinct basic blocks of 6 instructions executed in
# sequence, then the outer counter. Measures JIT compile cost, memory per block
# and dispatch-heavy steady state over a large code footprint.
import sys
n = int(sys.argv[1]) if len(sys.argv) > 1 else 30000
out = ['    .include "common.inc"', 'outer:']
for i in range(n):
    off = (i * 4) % 2048
    out += [f'blk{i}:',
            f'    lw    $t2, {off}($s1)',
            f'    addu  $t3, $t3, $t2',
            f'    xori  $t4, $t3, {i & 0xFFFF}',
            f'    sw    $t4, {off}($s1)',
            f'    beq   $t4, $t5, blk{i+1}',
            f'    addiu $t5, $t5, 1']
out += [f'blk{n}:',
        '    lw    $t2, 0($s0)',
        '    addiu $t2, $t2, 1',
        '    sw    $t2, 0($s0)',
        '    j     outer',
        '    nop']
open('ee_blocks.s', 'w').write('\n'.join(out) + '\n')
print(f'blocks={n} instr_per_pass={n*6+5}')
