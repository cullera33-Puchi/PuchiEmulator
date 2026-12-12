# Test B: realistic mix. Several basic blocks per iteration, an alternating
# conditional branch (data independent) and a subroutine call (jal/jr), so the
# dispatcher runs between blocks as in game code.
    .include "common.inc"
outer:
    addiu $t0, $zero, 256      # 2 instructions
    move  $t1, $s1
inner:
    lw    $t2, 0($t1)          # block 1: 11 instructions
    lw    $t3, 4($t1)
    addu  $t4, $t2, $t9
    xor   $t5, $t3, $t4
    sll   $t6, $t5, 3
    srl   $t7, $t5, 5
    or    $t8, $t6, $t7
    addu  $t9, $t9, $t8
    andi  $at, $t0, 1
    beq   $at, $zero, skip
    sw    $t8, 0($t1)          # delay slot
    addiu $t9, $t9, 1          # block 2 (every other iteration): 1 instruction
skip:
    jal   mix                  # block 3: 2 instructions
    move  $a0, $t9             # delay slot
    addu  $t9, $t9, $v0        # block 4: 4 instructions
    addiu $t0, $t0, -1
    bne   $t0, $zero, inner
    addiu $t1, $t1, 8          # delay slot
    lw    $t2, 0($s0)          # outer tail: 5 instructions
    addiu $t2, $t2, 1
    sw    $t2, 0($s0)
    b     outer
    nop
mix:                           # 6 instructions
    srl   $v0, $a0, 7
    xor   $v0, $v0, $a0
    sll   $v1, $v0, 2
    subu  $v0, $v0, $v1
    jr    $ra
    andi  $v0, $v0, 0xFF       # delay slot
