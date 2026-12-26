// ARM7: como el de los juegos, parado salvo el reloj del sonido (192 veces por segundo) y el retrazado
#include "comun.h"
#ifndef CANALES
#define CANALES 12
#endif
#ifndef SON
#define SON 1
#endif
volatile u32 pendiente; void para7(void);
static struct { s32 vol, env, nota, cnt; const u8 *p; } pistas[16];
static const u8 partitura[32] = {3, 7, 1, 9, 4, 4, 2, 8, 5, 6, 1, 3, 9, 2, 7, 5, 3, 3, 8, 1, 6, 2, 4, 9, 7, 5, 1, 2, 6, 8, 4, 3};
static void sonido(void) {
  for (int i = 0; i < 16; i++) {
    if (--pistas[i].cnt < 0) { pistas[i].cnt = pistas[i].p[0] * 4; pistas[i].nota = pistas[i].p[1] * 5; pistas[i].env = 127 << 8; if (++pistas[i].p >= partitura + 31) pistas[i].p = partitura; }
    pistas[i].env -= pistas[i].env >> 6;
    int v = (pistas[i].env * pistas[i].vol) >> 15;
    if (i < CANALES) { R8(0x04000400 + i * 16) = v > 127 ? 127 : v; R16(0x04000408 + i * 16) = -(700 + pistas[i].nota * 9); }
  }
}
void principal7(void) {
  R16(0x04000304) = 1; R16(0x04000500) = 0x807F; R16(0x04000504) = 0x200;
  for (int i = 0; i < 1024; i++) R32(0x02300000 + i * 4) = (u32)i * 0x01234567u ^ (u32)i << 13;
  for (int i = 0; i < 16; i++) { pistas[i].vol = 100; pistas[i].p = partitura + i; }
  for (int i = 0; i < CANALES; i++) {
    u32 b = 0x04000400 + i * 16; R32(b + 4) = 0x02300000; R16(b + 8) = -(700 + i * 40); R16(b + 10) = 1; R32(b + 12) = 900;
    R32(b) = 0x88000000 | (i % 3 == 0 ? 0 : i % 3 == 1 ? 1 : 2) << 29 | (i * 8) << 16 | 60;
  }
  R16(0x04000004) |= 8; R16(0x04000100) = -(2728); R16(0x04000102) = 0xC1;  // 33,5 MHz / 64 / 2728 = 192 Hz
  R32(0x04000210) = 1 | 8; R32(0x04000208) = 1;
  volatile u32 *cuenta = (u32 *)0x023F0020; u32 teclas = 0;
  for (;;) {
    while (!pendiente) para7();
    R32(0x04000208) = 0; u32 p = pendiente; pendiente = 0; R32(0x04000208) = 1;
    if (p & 8) { for (int k = 0; k < SON; k++) sonido(); cuenta[0]++; }
    if (p & 1) { for (int i = 0; i < 40; i++) teclas = teclas * 5 + R16(0x04000136); cuenta[1]++; cuenta[2] = teclas; }
  }
}
