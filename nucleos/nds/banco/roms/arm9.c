#include "comun.h"
#ifndef TRABAJO
#define TRABAJO 1
#endif
Ent ents[96]; s16 seno[1024]; u16 oam[2][512]; u32 semilla = 12345;
volatile u32 vblanks;
#ifdef TRES_D
#define HAY3D 1
#else
#define HAY3D 0
#endif
u8 lz[4096], suelto[8192]; u32 bloque[2048], bloque2[2048];
static u8 programa[256]; static s32 vars[16];
void para_irq(void), espera_vbl(void);
u32 azar(void) { semilla = semilla * 1664525u + 1013904223u; return semilla >> 8; }
void mueve_a(Ent *e) {
  e->vx += mul12(seno[e->ang & 1023], 0x180); e->vz += mul12(seno[(e->ang + 256) & 1023], 0x180);
  e->vx -= e->vx >> 4; e->vz -= e->vz >> 4;
  e->x += e->vx; e->z += e->vz; e->ang += 7;
  if (e->x < 0) { e->x = 0; e->vx = -e->vx; } else if (e->x > 240 << 12) { e->x = 240 << 12; e->vx = -e->vx; }
  if (++e->t > 90) { e->t = 0; e->f = mueve_b; }
}
void mueve_b(Ent *e) {
  s32 dx = ents[0].x - e->x, dy = ents[0].y - e->y;
  s32 d = (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy);
  if (d > 0x4000) { e->vx += dx > 0 ? 0x80 : -0x80; e->vy += dy > 0 ? 0x80 : -0x80; }
  else { e->vx = -e->vx; e->vida--; }
  e->x += e->vx; e->y += e->vy;
  if (e->y < 0 || e->y > 160 << 12) { e->vy = -e->vy; e->y += 2 * e->vy; }
  if (e->vida < 0) e->vida = 100;
  if (++e->t > 60) { e->t = 0; e->f = mueve_c; }
}
void mueve_c(Ent *e) { e->y += mul12(seno[(e->t * 11) & 1023], 0x1000); e->tile = (e->tile & ~3) | ((e->t >> 3) & 3); if (++e->t > 120) { e->t = 0; e->f = mueve_a; } }
static int choques(void) {
  int n = 0;
  for (int i = 0; i < 96; i += 2) for (int j = i + 1; j < 96; j += 5) {
    s32 dx = (ents[i].x - ents[j].x) >> 12, dy = (ents[i].y - ents[j].y) >> 12;
    if (dx * dx + dy * dy < 144) { n++; ents[i].estado ^= 1; }
  }
  return n;
}
static void matriz(s32 *m, const s32 *a, const s32 *b) {
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) { s64 s = 0; for (int k = 0; k < 3; k++) s += (s64)a[i * 3 + k] * b[k * 3 + j]; m[i * 3 + j] = (s32)(s >> 12); }
}
static void dibuja_oam(int f) {
  for (int s = 0; s < 2; s++) for (int i = 0; i < 128; i++) {
    Ent *e = &ents[(i + s * 40) % 96]; u16 *o = &oam[s][i * 4];
    int y = (e->y >> 12) + (i >> 4), x = (e->x >> 12) - (i & 15);
    if (HAY3D && !s && i > 40) { o[0] = 0x200; continue; }
    o[0] = (y & 255) | (i & 7 ? 0 : 0x400); o[1] = (x & 511) | (i & 3 ? 0x8000 : 0x4000) | (e->vx < 0 ? 0x1000 : 0); o[2] = (e->tile * 4 & 1023) | (i & 3) << 10 | (i & 15) << 12;
  }
  copia32((void *)0x07000000, oam[0], 1024); copia32((void *)0x07000400, oam[1], 1024);
}
u32 sale;
static void trabaja(int f) {
#ifdef SOLO_PULGAR
  sale += guion(programa, vars, 1200); sale += descomprime(lz, suelto); sale += suma_texto("Una frase de un cuadro de texto, como las de un juego de rol, con su cuenta letra a letra."); return;
#endif
  static s32 m[9] = {4096, 0, 0, 0, 4096, 0, 0, 0, 4096}, q[9];
  for (int i = 0; i < 96; i++) ents[i].f(&ents[i]);
  sale += choques();
  sale += guion(programa, vars, 1200);
  m[0] = seno[f & 1023]; m[4] = seno[(f + 256) & 1023];
  for (int i = 0; i < 24; i++) { matriz(q, m, m); sale += q[i % 9]; }
  sale += descomprime(lz, suelto);
  copia32(bloque2, bloque, 8192);
  sale += suma_texto("Una frase de un cuadro de texto, como las de un juego de rol, con su cuenta letra a letra.");
}
#ifdef TRES_D
u32 lista[60000]; u32 nlista;
static void orden(u32 c, int n, const u32 *p) { lista[nlista++] = c; while (n--) lista[nlista++] = *p++; }
static void malla(void) {
  // Tiras de cuadriláteros con textura, color e iluminación apagada; CARAS por imagen
  nlista = 0;
  for (int k = 0; k < CARAS; k++) {
    int gx = k % 40, gy = (k / 40) % 30, tam = TAMANO;
    s32 x = (gx * 2 - 39) * 90, y = (gy * 2 - 29) * 92, z = ((gx * 7 + gy * 13) & 31) * 40 - 600;
    u32 v[8] = { 0x7FFF - (gx * 12 & 31) - ((gy * 20 & 31) << 5) };
    orden(0x20, 1, v); 
    static const s8 c[4][2] = {{-1, -1}, {1, -1}, {1, 1}, {-1, 1}};
    for (int i = 0; i < 4; i++) {
      u32 t = (c[i][0] > 0 ? 64 << 4 : 0) | (c[i][1] > 0 ? 64 << 4 : 0) << 16; orden(0x22, 1, &t);
      u32 w[2] = { ((x + c[i][0] * tam) & 0xFFFF) | (u32)(y + c[i][1] * tam) << 16, (z + i * 20) & 0xFFFF }; orden(0x23, 2, w);
    }
  }
}
static void pinta3d(int f) {
  R32(0x04000440) = 0; R32(0x04000454) = 0;  // proyección: identidad y escala
  s32 e[3] = {5600, 5600 * 4 / 3, 2048}; for (int i = 0; i < 3; i++) R32(0x0400046C) = e[i];
  R32(0x04000440) = 2; R32(0x04000454) = 0;
  s32 c = seno[(f * 2 + 256) & 1023], s = seno[(f * 2) & 1023]; c = 3600 + (c >> 4); s >>= 5;
  s32 r[9] = {c, s, 0, -s, c, 0, 0, 0, 4096}; for (int i = 0; i < 9; i++) R32(0x04000468) = r[i];
  R32(0x040004A4) = (31 << 16) | 0xC0;             // caras por los dos lados, opacas
  R32(0x040004A8) = 0 | (3 << 20) | (3 << 23) | (4 << 26) | 3 << 16; // 64x64, 256 colores
  R32(0x040004AC) = 0;
  R32(0x04000500) = 1;                             // cuadriláteros
  R32(0x040000B0) = (u32)lista; R32(0x040000B4) = 0x04000400;
  R32(0x040000B8) = 0xBC400000 | nlista;           // DMA a la cola de geometría
  while (R32(0x040000B8) >> 31) ;
  R32(0x04000504) = 0; R32(0x04000540) = 0;
}
#endif
static void video(void) {
  R16(0x04000304) = 0x820F;
  R8(0x04000242) = 0x84; R8(0x04000243) = 0x84;       // C: fondos de B; D: objetos de B
#ifdef TRES_D
  R8(0x04000240) = 0x80; R8(0x04000244) = 0x80; R8(0x04000241) = 0x82; R8(0x04000245) = 0x81; // A y E, para llenarlos; B: objetos; F: fondo
  for (int i = 0; i < 64 * 64 / 2; i++) R16(0x06800000 + i * 2) = ((i ^ i >> 5) & 127) * 257 + 1;
  for (int i = 0; i < 256; i++) R16(0x06880000 + i * 2) = i * 97 + 0x1084;
  R8(0x04000240) = 0x83; R8(0x04000244) = 0x83;
  R16(0x04000304) = 0x820F; 
  R16(0x04000060) = 1 | 1 << 4;                       // texturas y suavizado de bordes
  R32(0x04000350) = 31 << 16 | 0x3000; R16(0x04000354) = 0x7FFF; R32(0x04000580) = 0xBFFF0000;
#else
  R8(0x04000240) = 0x81; R8(0x04000241) = 0x82;       // A: fondos de A; B: objetos de A
#endif
  for (int p = 0; p < 1024; p++) R16(0x05000000 + p * 2) = p * 211 + (p >> 3);
  for (int s = 0; s < 2; s++) {
    u32 bg = 0x06000000 + s * 0x200000, ob = 0x06400000 + s * 0x200000, io = 0x04000000 + s * 0x1000;
#ifdef TRES_D
    u32 lim = s ? 0x10000 : 0x4000;
#else
    u32 lim = 0x10000;
#endif
    for (u32 i = 0; i < lim; i += 2) R16(bg + i) = (i * 37 ^ i >> 6) & (i & 64 ? 0xFFFF : 0x0FF0);
    if (!s && HAY3D) for (u32 i = 0x3000 + 64 * 3; i < 0x3000 + 64 * 32; i += 2) R16(bg + i) = 0; // marcador: solo tres filas
    if (!s && HAY3D) for (u32 i = 0; i < 32; i += 2) R16(bg + i) = 0;
    for (u32 i = 0; i < 0x10000; i += 2) R16(ob + i) = (i * 53 ^ i >> 5) & (i & 32 ? 0xFFFF : 0x0FF0);
    if (s || !HAY3D) {
      for (int b = 0; b < 4; b++) R16(io + 8 + b * 2) = b | (b == 3 ? 0x80 : 0) | (b & 1) << 2 | (24 + b) << 8;
      R32(io) = 0x00011F10 | 0;                       // modo 0, cuatro fondos y objetos
    } else {
      R16(io + 8) = 1; R16(io + 10) = 0 | 6 << 8; R32(io) = 0x00011318;  // fondo 0: 3D; fondo 1 y objetos
    }
    R16(io + 0x50) = 0x3F44; R16(io + 0x52) = 0x0A08; // mezcla
  }
}
void principal(void) {
  for (int i = 0; i < 1024; i++) { int k = i & 511, v = (k * (512 - k)) >> 4; seno[i] = i < 512 ? v : -v; }
  for (int i = 0; i < 96; i++) { Ent *e = &ents[i]; e->x = (azar() % 240) << 12; e->y = (azar() % 160) << 12; e->f = i % 3 == 0 ? mueve_a : i % 3 == 1 ? mueve_b : mueve_c; e->t = i; e->vida = 50; e->ang = i * 40; e->tile = i * 5; }
  for (int i = 0; i < 256; i++) programa[i] = azar();
  for (int i = 0; i < 2048; i++) bloque[i] = azar();
  { u8 *o = lz + 4; lz[0] = 0x10; lz[1] = 0x00; lz[2] = 0x10; u32 h = 0; while (h < 4096) { u8 *mm = o++; *mm = 0; for (int i = 0; i < 8 && h < 4096; i++) if (h > 64 && azar() % 3) { u32 l = azar() % 15, s = azar() % 60 + 3; *mm |= 0x80 >> i; *o++ = l << 4 | s >> 8; *o++ = s; h += l + 3; } else { *o++ = azar(); h++; } } }
  video();
#ifdef TRES_D
  malla();
#endif
  R16(0x04000004) |= 8; R32(0x04000210) = 1; R32(0x04000208) = 1;
  volatile u32 *cuenta = (u32 *)0x023F0000;
  for (int f = 0;; f++) {
    for (int s = 0; s < 2; s++) for (int b = HAY3D && !s ? 2 : 0; b < 4; b++) R32(0x04000010 + s * 0x1000 + b * 4) = (f >> b & 511) | (f >> (b + 1) & 511) << 16;
#ifdef SOLO_PULGAR
    if (!f)
#endif
    dibuja_oam(f);
#ifdef TRES_D
    pinta3d(f);
#endif
    for (int i = 0; i < TRABAJO; i++) trabaja(f + i);
    cuenta[0]++; cuenta[1] = R16(0x04000006); cuenta[2] = vblanks; cuenta[3] = sale; cuenta[4] = R32(0x04000604); cuenta[5]=R32(0x04000600);
#ifdef PARA
    u32 v = vblanks; while (vblanks == v) para_irq();
#elif !defined(SIN_ESPERA)
    espera_vbl();
#endif
#ifdef CAPTURA
    { // recoge lo capturado, pide otra captura uno de cada CAPTURA fotogramas y cambia un banco de uso para escribir en él
      u32 h = cuenta[6]; if (f % CAPTURA == 1 % CAPTURA) *(volatile u8 *)0x04000242 = 0x80; if (f % CAPTURA == 1 % CAPTURA) for (int i = 0; i < 0x18000; i += 64) h = h * 31 + R32(0x06840000 + i); cuenta[6] = h;
      R16(0x04000048) = 0x3F1F; R16(0x0400004A) = 0x1F3B; R16(0x04000040) = 0xC020; R16(0x04000044) = (f & 63) << 8 | 160; R32(0x04000000) |= 1 << 13;

      *(volatile u8 *)0x04000240 = 0x80; R32(0x06800000 + (f * 36 & 0xFFFC)) = azar(); *(volatile u8 *)0x04000240 = MODO_A;
      *(volatile u8 *)0x04000242 = f % CAPTURA == 0 ? 0x80 : 0x84;
      if (f % CAPTURA == 0) R32(0x04000064) = 0x80000000 | 3 << 20 | 2 << 16 | 16;
    }
#endif
  }
}
