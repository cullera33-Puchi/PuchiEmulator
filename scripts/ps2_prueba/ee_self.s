# Test A: best case. Inner loop is one basic block that branches to itself
# (Play! compiles it as a loop inside one wasm function).
    .include "common.inc"
outer:
    addiu $t0, $zero, 256      # inner iterations
    move  $t1, $s1             # pointer
inner:                         # 12 instructions per iteration (incl. delay slot)
    lw    $t2, 0($t1)
    lw    $t3, 4($t1)
    addu  $t4, $t2, $t9
    xor   $t5, $t3, $t4
    sll   $t6, $t5, 3
    srl   $t7, $t5, 5
    or    $t8, $t6, $t7
    addu  $t9, $t9, $t8
    sw    $t8, 0($t1)
    addiu $t0, $t0, -1
    bne   $t0, $zero, inner
    addiu $t1, $t1, 8          # delay slot
    lw    $t2, 0($s0)          # outer tail: 6 instructions
    addiu $t2, $t2, 1
    sw    $t2, 0($s0)
    b     outer
    nop
