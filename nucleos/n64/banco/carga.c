/* Trabajo como el de un juego de Nintendo 64, propio (v0.139.0), para medir el intérprete: matrices y vértices, una
 * lista de dibujo, objetos con choques, ordenar, descomprimir, copiar y borrar memoria y tablas de senos.
 * nucleos/n64/banco/carga.sh lo compila y lo pone en un cartucho. */
typedef unsigned char u8; typedef unsigned short u16; typedef short s16; typedef unsigned int u32; typedef int s32; typedef unsigned long long u64;
extern int main_(void);
__asm__(".section .text.inicio,\"ax\"\n.globl inicio\n.set noreorder\ninicio:\n lui $sp,0x8038\n lui $t0,%hi(main_)\n addiu $t0,$t0,%lo(main_)\n jalr $t0\n nop\n1: b 1b\n nop\n.set reorder\n.text\n");
#define VUELTAS (*(volatile u32*) 0x80390000)
typedef struct { float m[4][4]; } Mat;
typedef struct { s16 x, y, z, f, s, t; u8 r, g, b, a; } Vtx;
typedef struct Obj { struct Obj* sig; float x, y, z, vx, vz, radio; s16 giro, tipo; u32 estado; } Obj;
static Mat pila[16]; static Vtx vert[512], salida[512]; static Obj obj[64]; static Obj* lista; static u64 dl[2048]; static s16 seno[1024]; static u32 orden[128];
static u8 fuente[4096], destino[8192]; static u32 azar = 12345;
static u32 al(void) { azar = azar * 1103515245u + 12345u; return azar >> 8; }
void* memset(void* d, int v, u32 n) { u32* p = d; for (; n >= 4; n -= 4) *p++ = v; return d; }
void* memcpy(void* d, const void* f, u32 n) { u32* p = d; const u32* q = f; for (; n >= 16; n -= 16, p += 4, q += 4) { u32 a = q[0], b = q[1], c = q[2], e = q[3]; p[0] = a; p[1] = b; p[2] = c; p[3] = e; } for (; n >= 4; n -= 4) *p++ = *q++; return d; }
static __attribute__((noinline)) void mul(Mat* r, const Mat* a, const Mat* b) { Mat t; for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) t.m[i][j] = a->m[i][0] * b->m[0][j] + a->m[i][1] * b->m[1][j] + a->m[i][2] * b->m[2][j] + a->m[i][3] * b->m[3][j]; *r = t; }
static __attribute__((noinline)) void gira(Mat* r, s16 a, float x, float y, float z) { float s = seno[(u16) a >> 6] * (1.0f / 32768), c = seno[(((u16) a >> 6) + 256) & 1023] * (1.0f / 32768); memset(r, 0, sizeof *r); r->m[0][0] = c; r->m[0][2] = -s; r->m[1][1] = 1; r->m[2][0] = s; r->m[2][2] = c; r->m[3][0] = x; r->m[3][1] = y; r->m[3][2] = z; r->m[3][3] = 1; }
static __attribute__((noinline)) void vertices(const Mat* m, const Vtx* v, Vtx* o, int n) { for (; n-- > 0; v++, o++) { float x = v->x, y = v->y, z = v->z; float w = x * m->m[0][3] + y * m->m[1][3] + z * m->m[2][3] + m->m[3][3]; float i = w > 0.01f || w < -0.01f ? 1.0f / w : 1.0f; o->x = (s16) (int) ((x * m->m[0][0] + y * m->m[1][0] + z * m->m[2][0] + m->m[3][0]) * i); o->y = (s16) (int) ((x * m->m[0][1] + y * m->m[1][1] + z * m->m[2][1] + m->m[3][1]) * i); o->z = (s16) (int) ((x * m->m[0][2] + y * m->m[1][2] + z * m->m[2][2] + m->m[3][2]) * i); o->s = v->s; o->t = v->t; o->r = v->r; } }
static __attribute__((noinline)) int choques(void) { int n = 0; for (Obj* a = lista; a; a = a->sig) for (Obj* b = a->sig; b; b = b->sig) { float dx = a->x - b->x, dz = a->z - b->z, s = a->radio + b->radio; if (dx * dx + dz * dz < s * s) { float t = a->vx; a->vx = b->vx; b->vx = t; a->estado |= 1; n++; } } return n; }
static __attribute__((noinline)) void ordenar(u32* a, int n) { for (int h = n / 2; h; h /= 2) for (int i = h; i < n; i++) { u32 v = a[i]; int j = i; while (j >= h && a[j - h] > v) { a[j] = a[j - h]; j -= h; } a[j] = v; } }
static __attribute__((noinline)) u32 descomprime(const u8* f, u8* d, u32 n) { u32 p = 0; u8* o = d; while (o < d + n) { u8 c = f[p++ & 4095]; if (c & 0x80) { u32 l = (c & 15) + 3, a = f[p++ & 4095] + 1; if (a > (u32) (o - d)) a = 1; if (o == d) { *o++ = c; continue; } while (l--) { *o = o[-(s32) a]; o++; } } else *o++ = c; } return p; }
static __attribute__((noinline)) void mueve(Obj* o) { switch (o->tipo & 3) { case 0: o->x += o->vx; break; case 1: o->z += o->vz; o->giro += 300; break; case 2: o->x += o->vx * 0.5f; o->z -= o->vz; break; default: if (o->estado & 1) { o->estado &= ~1u; o->giro = -o->giro; } o->y += 1.0f; if (o->y > 100.0f) o->y = 0; } if (o->x > 1000.0f || o->x < -1000.0f) o->vx = -o->vx; if (o->z > 1000.0f || o->z < -1000.0f) o->vz = -o->vz; }
int main_(void)
{
	for (int i = 0; i < 1024; i++) { int x = (i & 511) - 256; int v = 32767 - x * x / 2; seno[i] = i & 512 ? -v : v; }
	for (int i = 0; i < 512; i++) { vert[i].x = al() & 255; vert[i].y = al() & 255; vert[i].z = al() & 255; vert[i].r = al(); }
	for (int i = 0; i < 64; i++) { obj[i].sig = lista; lista = &obj[i]; obj[i].x = (int) (al() & 1023) - 512; obj[i].z = (int) (al() & 1023) - 512; obj[i].vx = 3; obj[i].vz = 2; obj[i].radio = 20; obj[i].tipo = i; }
	for (int i = 0; i < 4096; i++) fuente[i] = al();
	for (;;) {
		u64* g = dl; gira(&pila[0], VUELTAS * 100, 0, 0, -500);
		for (Obj* o = lista; o; o = o->sig) { mueve(o); gira(&pila[1], o->giro, o->x, o->y, o->z); mul(&pila[2], &pila[1], &pila[0]); vertices(&pila[2], vert + (o->tipo & 7) * 32, salida, 24); *g++ = (u64) 0x01020040 << 32 | (u32) &pila[2]; for (int k = 0; k < 12; k++) *g++ = (u64) (0x06000000 | k << 17 | (k + 1) << 9) << 32 | (u32) (k * 2 << 16 | k << 8); }
		choques(); for (int i = 0; i < 128; i++) orden[i] = al(); ordenar(orden, 128); descomprime(fuente, destino, 4096); memcpy(destino + 4096, destino, 4096); memset(salida, 0, sizeof salida);
		VUELTAS++;
	}
}
