typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64;
typedef signed char s8; typedef short s16; typedef int s32; typedef long long s64;
#define R32(a) (*(volatile u32 *)(a))
#define R16(a) (*(volatile u16 *)(a))
#define R8(a) (*(volatile u8 *)(a))
typedef struct Ent { s32 x, y, z, vx, vy, vz; void (*f)(struct Ent *); u16 estado, t; s32 vida; u16 ang, tile; } Ent;
extern Ent ents[96];
extern s16 seno[1024];
extern u16 oam[2][512];
extern u32 semilla;
static inline s32 mul12(s32 a, s32 b) { return (s32)(((s64)a * b) >> 12); }
u32 azar(void);
void mueve_a(Ent *), mueve_b(Ent *), mueve_c(Ent *);
int guion(const u8 *p, s32 *v, int pasos);   // Thumb
u32 descomprime(const u8 *o, u8 *d);          // Thumb
u32 suma_texto(const char *s);                // Thumb
void copia32(void *d, const void *o, u32 n);
