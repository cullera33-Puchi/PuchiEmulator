# Common prologue: SetupThread like a crt0 (makes this the main thread), then
# writes a 16-byte signature at 0x00200010 so the host can find EE RAM in the
# wasm heap. Counter word lives at 0x00200000.
    .set noreorder
    .set noat
    .text
    .globl _start
_start:
    lui   $a3, 0x0028          # args buffer 0x00280000
    move  $a0, $zero           # gp
    addiu $a1, $zero, -1       # stack base = -1 (auto)
    move  $a2, $zero           # stack size
    move  $t0, $zero           # root func
    addiu $v1, $zero, 0x3C     # SetupThread
    syscall
    nop
    move  $sp, $v0
    lui   $s0, 0x0020          # $s0 = 0x00200000 (counter)
    sw    $zero, 0($s0)
    sw    $zero, 4($s0)
    lui   $t1, 0x5053
    ori   $t1, $t1, 0x3254     # 'PS2T'
    sw    $t1, 16($s0)
    lui   $t1, 0x1234
    ori   $t1, $t1, 0xABCD
    sw    $t1, 20($s0)
    lui   $t1, 0x89AB
    ori   $t1, $t1, 0xCDEF
    sw    $t1, 24($s0)
    lui   $t1, 0x0F1E
    ori   $t1, $t1, 0x2D3C
    sw    $t1, 28($s0)
    lui   $s1, 0x0030          # $s1 = 0x00300000 (data buffer, 2 KB)
    lui   $t9, 0x1357
    ori   $t9, $t9, 0x9BDF     # seed
