// Lo que en los juegos va en Thumb: guion por bytes, descompresión LZ y texto
#include "comun.h"
int guion(const u8 *p, s32 *v, int pasos) {
  int i = 0, n = 0; s32 a = 0;
  while (n++ < pasos) {
    u8 o = p[i & 255], b = p[(i + 1) & 255] & 15;
    i += 2;
    switch (o & 15) {
      case 0: a = v[b]; break;
      case 1: v[b] = a; break;
      case 2: a += v[b]; break;
      case 3: a -= v[b]; break;
      case 4: a = b; break;
      case 5: if (a > 0) i += b * 2; break;
      case 6: a <<= b & 7; break;
      case 7: a >>= b & 7; break;
      case 8: a ^= v[b]; break;
      case 9: a *= v[b]; break;
      case 10: if (a == v[b]) i -= 2 * b; break;
      case 11: a &= v[b]; break;
      case 12: v[b]++; break;
      case 13: a = -a; break;
      case 14: a |= b; break;
      default: v[b & 7] = v[b]; break;
    }
  }
  return a;
}
u32 descomprime(const u8 *o, u8 *d) {
  u32 n = o[1] | o[2] << 8, h = 0;
  o += 4;
  while (h < n) {
    u32 m = *o++;
    for (int i = 0; i < 8 && h < n; i++, m <<= 1) {
      if (m & 0x80) {
        u32 l = (o[0] >> 4) + 3, s = ((o[0] & 15) << 8 | o[1]) + 1;
        o += 2;
        while (l-- && h < n) { d[h] = d[h - s]; h++; }
      } else d[h++] = *o++;
    }
  }
  return h;
}
u32 suma_texto(const char *s) { u32 h = 5381; while (*s) h = h * 33 ^ *s++; return h; }
