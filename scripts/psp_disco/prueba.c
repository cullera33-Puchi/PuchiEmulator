/*
 * Programa de prueba propio de PSP (v0.88.0). Sin nada de Sony: llama al sistema por el número de cada función (los
 * cuatro primeros bytes del SHA-1 de su nombre, que calcula generar.py) y dibuja con listas del procesador gráfico.
 *
 * Fondo azul, rojo o verde (si hay partida guardada, si no la hay o con triángulo pulsado); un cuadro por botón, que se
 * pone blanco al pulsarlo; la palanca; un cuadro con textura (círculo la cambia); un cuadro en 3D con matrices; un
 * cuadro translúcido; comprobaciones en verde (profundidad, código que cambia, cuentas y partida guardada) y un tono de
 * 441 Hz (882 con cuadrado). Start guarda. Con la cruceta abajo, la imagen la escribe el procesador, sin el gráfico.
 */
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef short s16;

extern int sceDisplaySetMode(int modo, int ancho, int alto), sceDisplaySetFrameBuf(void *dir, int ancho, int formato, int cuando);
extern int sceDisplayWaitVblankStart(void);
extern int sceGeListEnQueue(const void *lista, void *tope, int cb, void *arg), sceGeDrawSync(int modo);
extern int sceCtrlSetSamplingCycle(int c), sceCtrlSetSamplingMode(int m), sceCtrlPeekBufferPositive(void *d, int n);
extern int sceAudioChReserve(int canal, int muestras, int formato), sceAudioOutputBlocking(int canal, int volumen, void *d);
extern int sceKernelStartThread(int id, u32 n, void *p);
extern int sceKernelDcacheWritebackInvalidateAll(void), sceKernelIcacheInvalidateAll(void);
extern int sceIoOpen(const char *f, int modo, int permisos), sceIoClose(int f), sceIoRead(int f, void *d, u32 n), sceIoWrite(int f, const void *d, u32 n);
extern int sceIoMkdir(const char *d, int permisos);

/* La PSP pasa el quinto y el sexto argumento en $t0 y $t1, no en la pila como el compilador */
static int crear_hilo(const char *nombre, void *f, int prioridad, int pila)
{
	register const char *a0 __asm__("$4") = nombre;
	register void *a1 __asm__("$5") = f;
	register int a2 __asm__("$6") = prioridad, a3 __asm__("$7") = pila, t0 __asm__("$8") = 0, t1 __asm__("$9") = 0;
	register int v0 __asm__("$2");
	__asm__ volatile("jal sceKernelCreateThread\nnop" : "=r"(v0), "+r"(a0), "+r"(a1), "+r"(a2), "+r"(a3), "+r"(t0), "+r"(t1)
		:: "$1", "$3", "$10", "$11", "$12", "$13", "$14", "$15", "$24", "$25", "$31", "memory");
	return v0;
}
extern int scePowerSetClockFrequency(int pll, int cpu, int bus);

/* Lo cambia generar.py: marca, modo (1, carga), triángulos y vueltas */
volatile u32 config[4] __attribute__((section(".data"))) = {0x47464350, 0, 0, 0};

/* Para las pruebas: lo leen desde fuera en la memoria de la consola */
struct { u32 marca, imagenes, botones, palanca, suma, comprobaciones; } volatile estado __attribute__((section(".data"))) = {0x49484355, 0, 0, 0, 0, 0};

#define SIN_CACHE(p) ((void *) ((u32) (p) | 0x40000000))
#define FB0 0x04000000
#define FB1 0x04088000
#define FB_DIRECTA 0x04154000	/* detrás de la profundidad (0x04110000) */
#define PROFUNDIDAD 0x04110000

/* ---- Listas del procesador gráfico ---- */

static u32 listas[2][65536] __attribute__((aligned(64)));
static u32 *l;
static inline void orden(u32 c, u32 v) { *l++ = c << 24 | (v & 0xFFFFFF); }
static inline void orden_f(u32 c, float f) { union { float f; u32 u; } x = {f}; *l++ = c << 24 | x.u >> 8; }
static inline void direccion(u32 c, const void *p) { orden(0x10, ((u32) p >> 8) & 0xF0000); orden(c, (u32) p); }

typedef struct { u16 u, v; u32 color; s16 x, y; u16 z, nada; } Vertice;
#define TIPO_DIRECTO (1 << 23 | 2 << 7 | 7 << 2 | 2)

/* Los vértices van dentro de la lista, saltándolos */
static void *dentro(u32 bytes) {
	u32 *desde = l + 2;
	u32 *hasta = desde + (bytes + 3) / 4;
	direccion(0x08, hasta);
	l = hasta;
	return desde;
}
static void cuadro_t(int x, int y, int w, int h, int z, u32 color, int tu, int tv) {
	Vertice *v = dentro(2 * sizeof(Vertice));
	v[0] = (Vertice) {0, 0, color, x, y, z, 0};
	v[1] = (Vertice) {tu, tv, color, x + w, y + h, z, 0};
	orden(0x12, TIPO_DIRECTO);
	direccion(0x01, v);
	orden(0x04, 6 << 16 | 2);
}
static void cuadro(int x, int y, int w, int h, int z, u32 color) { cuadro_t(x, y, w, h, z, color, 0, 0); }

static void empezar(u32 fb, u32 fondo) {
	orden(0x9C, fb); orden(0x9D, 512 | (fb >> 8 & 0xFF0000));
	orden(0x9E, PROFUNDIDAD); orden(0x9F, 512 | (PROFUNDIDAD >> 8 & 0xFF0000));
	orden(0xD2, 3);
	orden(0x15, 0); orden(0x16, 271 << 10 | 479);
	orden(0xD4, 0); orden(0xD5, 271 << 10 | 479);
	orden(0x4C, (2048 - 240) * 16); orden(0x4D, (2048 - 136) * 16);
	orden_f(0x42, 240); orden_f(0x43, -136); orden_f(0x44, 32767);
	orden_f(0x45, 2048); orden_f(0x46, 2048); orden_f(0x47, 32767);
	orden(0xD6, 0); orden(0xD7, 0xFFFF);
	orden(0x17, 0); orden(0x1D, 0); orden(0x1E, 0); orden(0x1F, 0); orden(0x21, 0); orden(0x22, 0); orden(0x24, 0); orden(0x27, 0); orden(0x28, 0);
	orden(0x1C, 1); orden(0x50, 1); orden(0xE7, 0); orden(0xE8, 0); orden(0xE9, 0);
	orden(0xD3, 0x701);
	cuadro(0, 0, 480, 272, 0, fondo);
	orden(0xD3, 0);
	orden(0x23, 1); orden(0xDE, 7); /* delante, la z mayor */
}

static u32 textura[64 * 64] __attribute__((aligned(16)));
static void hacer_textura(int variante) {
	static const u32 c[2][4] = {{0xFF0000FF, 0xFF00FF00, 0xFFFF0000, 0xFF00FFFF}, {0xFFFF00FF, 0xFFFFFF00, 0xFFFFFFFF, 0xFF0080FF}};
	for (int y = 0; y < 64; y++)
		for (int x = 0; x < 64; x++) textura[y * 64 + x] = c[variante][(y >= 32) * 2 + (x >= 32)];
	sceKernelDcacheWritebackInvalidateAll();
}

static void matriz(u32 numero, u32 datos, const float *m, int n) {
	orden(numero, 0);
	for (int i = 0; i < n; i++) orden_f(datos, m[i]);
}

/* ---- Unidad vectorial (VFPU), que el compilador no conoce ---- */

#define V(x) "	.word " #x "\n"
extern void vfpu_transformar(const float *m, const float *v, float *r);
extern void vfpu_varias(const float *a, const float *b, float *r);
extern void vfpu_lote(const float *m, const float *e, float *s, int n);
__asm__(
	"	.set noreorder\n	.set noat\n	.section .text\n	.globl vfpu_transformar\n	.globl vfpu_varias\n	.globl vfpu_lote\n"
	"vfpu_transformar:\n"
	V(0xD8800000) V(0xD8810010) V(0xD8820020) V(0xD8830030) /* lv.q C000, C010, C020 y C030, desde a0 */
	V(0xD8A40000)      /* lv.q C100, 0(a1) */
	V(0xF184A088)      /* vtfm4.q C200, E000, C100 */
	"	jr $ra\n"
	V(0xF8C80000)      /* sv.q C200, 0(a2) */
	"vfpu_varias:\n"
	V(0xD8800000)      /* lv.q C000, 0(a0) */
	V(0xD8A10000)      /* lv.q C010, 0(a1) */
	V(0x60018084)      /* vadd.q C100, C000, C010 */
	V(0x64018085)      /* vmul.q C110, C000, C010 */
	V(0x64818086)      /* vdot.q S120, C000, C010 */
	V(0xD0160026)      /* vsqrt.s S121, S000 */
	V(0xD0070046)      /* vone.s S122 */
	V(0xD0110066)      /* vrsq.s S123, S000 */
	V(0xF8C40000)      /* sv.q C100, 0(a2) */
	V(0xF8C50010)      /* sv.q C110, 16(a2) */
	"	jr $ra\n"
	V(0xF8C60020)      /* sv.q C120, 32(a2) */
	"vfpu_lote:\n"
	V(0xD8800000) V(0xD8810010) V(0xD8820020) V(0xD8830030)
	"1:\n"
	V(0xD8A40000)      /* lv.q C100, 0(a1) */
	V(0xF184A088)      /* vtfm4.q C200, E000, C100 */
	V(0xD0106868)      /* vrcp.s S203, S203 */
	V(0x65688808)      /* vscl.t C200, C200, S203 */
	"	addiu $a1, $a1, 16\n"
	V(0xF8C80000)      /* sv.q C200, 0(a2) */
	"	addiu $a3, $a3, -1\n	bnez $a3, 1b\n	addiu $a2, $a2, 16\n"
	"	jr $ra\n	nop\n"
	"	.set reorder\n	.set at\n"
);

/* ---- Comprobaciones ---- */

static int casi(float a, float b) { float d = a - b; return d < 0.01f && d > -0.01f; }

static u32 codigo[16] __attribute__((aligned(64)));
/* Escribe una función, la llama, la cambia y la vuelve a llamar (como los cargadores de los juegos) */
static int prueba_codigo(int vuelta) {
	int bien = 1;
	for (int k = 0; k < 3; k++) {
		int v = (vuelta * 7 + k * 13) & 0x7FFF;
		codigo[0] = 0x24020000 | v;       /* li v0, v */
		codigo[1] = 0x03E00008;           /* jr ra */
		codigo[2] = 0x24420000 | (k + 1); /* addiu v0, v0, k + 1 */
		sceKernelDcacheWritebackInvalidateAll();
		sceKernelIcacheInvalidateAll();
		if (((int (*)(void)) codigo)() != v + k + 1) bien = 0;
	}
	return bien;
}

static int prueba_cuentas(void) {
	static float m[16] __attribute__((aligned(16))) = {2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 10, 20, 30, 1};
	static float v[4] __attribute__((aligned(16))) = {1, 2, 3, 1}, w[4] __attribute__((aligned(16))) = {4, 2, 3, 1}, r[12] __attribute__((aligned(16)));
	vfpu_transformar(m, v, r);
	int bien = casi(r[0], 12) && casi(r[1], 24) && casi(r[2], 36) && casi(r[3], 1);
	vfpu_varias(w, v, r);
	bien = bien && casi(r[0], 5) && casi(r[1], 4) && casi(r[2], 6) && casi(r[3], 2);
	bien = bien && casi(r[4], 4) && casi(r[5], 4) && casi(r[6], 9) && casi(r[7], 1);
	bien = bien && casi(r[8], 18) && casi(r[9], 2) && casi(r[10], 1) && casi(r[11], 0.5f);
	volatile int a = -1234567, b = 789;
	volatile u32 ua = 0xFEDCBA98, ub = 12345;
	bien = bien && a / b == -1564 && a % b == -571 && ua / ub == 346365 && ua % ub == 2627;
	volatile float f = 2.5f, g = -7.75f;
	bien = bien && f * g == -19.375f && (int) g == -7 && f / 0.5f == 5 && g < f;
	/* Lecturas y escrituras sin alinear (lwl, lwr, swl y swr) */
	static u8 d[12] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12};
	u32 x;
	__asm__ volatile("lwl %0, 3(%1)\n	lwr %0, 0(%1)" : "=&r"(x) : "r"(d + 1) : "memory");
	bien = bien && x == 0x05040302;
	__asm__ volatile("swl %0, 3(%1)\n	swr %0, 0(%1)" : : "r"(0xAABBCCDD), "r"(d + 6) : "memory");
	return bien && d[5] == 6 && d[6] == 0xDD && d[7] == 0xCC && d[8] == 0xBB && d[9] == 0xAA && d[10] == 11;
}

/* Carga: lo que hace un juego en 3D por imagen: transformar vértices, comparar, copiar y llamar */
static float entrada[256][4] __attribute__((aligned(16))), salida[256][4] __attribute__((aligned(16)));
static u32 copia[1024];
static __attribute__((noinline)) u32 mezclar(u32 a, u32 b) { return (a << 5 | a >> 27) ^ b * 0x9E3779B1; }
static u32 trabajo(u32 vueltas) {
	static float m[16] __attribute__((aligned(16)));
	u32 h = 1;
	if (entrada[0][3] == 0)
		for (int i = 0; i < 256; i++) {
			entrada[i][0] = (i & 15) - 8; entrada[i][1] = (i >> 4) - 8; entrada[i][2] = i * 7 & 31; entrada[i][3] = 1;
		}
	for (u32 n = 0; n < vueltas; n++) {
		float s = (float) (n & 31) / 32, c = 1 - s * s / 2;
		for (int i = 0; i < 16; i++) m[i] = 0;
		m[0] = c; m[2] = s; m[5] = 1; m[8] = -s; m[10] = c; m[11] = 0.1f; m[14] = 5; m[15] = 5;
		vfpu_lote(m, entrada[0], salida[0], 256);
		for (int i = 0; i < 256; i++) h = mezclar(h, (u32) (int) (salida[i][0] * 16) + (salida[i][1] > salida[i][2] ? 3 : 5));
		for (int i = 0; i < 1024; i++) copia[i] = copia[(i * 7 + 1) & 1023] + i;
		for (int i = 0; i < 256; i++) h = i & 1 ? mezclar(h, copia[i]) : h > 0x80000000 ? h - copia[i] : h + (copia[i] >> 3);
	}
	return h;
}

/* ---- Sonido, en su propio hilo de la consola ---- */

static volatile int agudo;
static s16 onda[2][1024 * 2] __attribute__((aligned(64)));
static int hilo_sonido(u32 n, void *p) {
	(void) n; (void) p;
	int canal = sceAudioChReserve(-1, 1024, 0), b = 0, fase = 0;
	for (;;) {
		for (int i = 0; i < 1024; i++) {
			fase = (fase + (agudo ? 2 : 1)) % 100; /* 441 Hz a 44.100 */
			int v = fase < 50 ? fase * 400 - 10000 : 30000 - fase * 400;
			onda[b][i * 2] = onda[b][i * 2 + 1] = v;
		}
		sceAudioOutputBlocking(canal, 0x8000, onda[b]);
		b ^= 1;
	}
	return 0;
}

/* ---- Partida guardada ---- */

#define CARPETA "ms0:/PSP/SAVEDATA/PUCH00001"
static int leer_marca(void) {
	u32 d = 0;
	int f = sceIoOpen(CARPETA "/DATOS.BIN", 1, 0777);
	if (f < 0) return 0;
	sceIoRead(f, &d, 4);
	sceIoClose(f);
	return d == 0x49484355;
}
static int escribir_marca(void) {
	u32 d = 0x49484355;
	sceIoMkdir("ms0:/PSP", 0777); sceIoMkdir("ms0:/PSP/SAVEDATA", 0777); sceIoMkdir(CARPETA, 0777);
	int f = sceIoOpen(CARPETA "/DATOS.BIN", 0x602, 0777);
	if (f < 0) return -1;
	int n = sceIoWrite(f, &d, 4);
	sceIoClose(f);
	return n == 4 ? 1 : -1;
}

/* La imagen la escribe el procesador: cuatro cuadrantes, amarillo, magenta, cian y blanco (como los vídeos) */
static void directa(u32 fb) {
	static const u32 color[4] = {0xFF00FFFF, 0xFFFF00FF, 0xFFFFFF00, 0xFFFFFFFF};
	u32 *p = SIN_CACHE(fb);
	for (int y = 0; y < 272; y++)
		for (int x = 0; x < 480; x++) p[y * 512 + x] = color[(y >= 136) * 2 + (x >= 240)];
}

#ifdef ESCENA
/* ---- Una escena como las de los juegos (v0.120.0): unos 250 dibujos por imagen, con cuatro formas de vértice, tres texturas,
   luces, niebla, mezclas, recorte por alfa, índices, tiras y un marcador con letras. Solo depende del número de imagen ---- */

typedef struct { float u, v; u32 c; float x, y, z; } VerticeA;	/* textura, color y posición */
typedef struct { u32 c; float x, y, z; } VerticeB;	/* color y posición */
typedef struct { u16 u, v; s16 x, y, z; } VerticeC;	/* textura y posición en enteros */
typedef struct { float nx, ny, nz, x, y, z; } VerticeD;	/* normal y posición */
static VerticeA cuboA[24] __attribute__((aligned(16)));
static VerticeB cuboB[36] __attribute__((aligned(16)));
static VerticeC tiraC[16] __attribute__((aligned(16)));
static VerticeD cuboD[36] __attribute__((aligned(16)));
static u16 indices[36] __attribute__((aligned(16)));
static u16 textura2[64 * 64] __attribute__((aligned(16)));
static u32 textura3[64 * 64] __attribute__((aligned(16)));

static float seno(int g) { /* de 0 a 255, una vuelta */
	g &= 255;
	float s = 1;
	if (g >= 128) { g -= 128; s = -1; }
	float x = g / 128.0f;
	return s * 4 * x * (1 - x) * (0.775f + 0.225f * 4 * x * (1 - x));
}

static void preparar_escena(void) {
	static const s16 cara[6][3] = {{1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, -1, 0}, {0, 0, 1}, {0, 0, -1}};
	static const u32 color[6] = {0xFF4040FF, 0xFF40FF40, 0xFFFF4040, 0xFF40FFFF, 0xFFFF40FF, 0xFFFFFF40};
	static const u8 orden_v[6] = {0, 1, 2, 2, 1, 3};
	for (int f = 0; f < 6; f++) {
		float n[3] = {cara[f][0], cara[f][1], cara[f][2]}, a[3] = {n[1], n[2], n[0]}, b[3] = {n[2], n[0], n[1]};
		for (int i = 0; i < 4; i++) {
			float s = i & 1 ? 0.5f : -0.5f, t = i & 2 ? 0.5f : -0.5f;
			VerticeA *v = &cuboA[f * 4 + i];
			v->u = s + 0.5f; v->v = t + 0.5f; v->c = 0xFFFFFFFF - (f * 0x101010);
			v->x = n[0] * 0.5f + a[0] * s + b[0] * t; v->y = n[1] * 0.5f + a[1] * s + b[1] * t; v->z = n[2] * 0.5f + a[2] * s + b[2] * t;
		}
		for (int i = 0; i < 6; i++) {
			VerticeA *v = &cuboA[f * 4 + orden_v[i]];
			indices[f * 6 + i] = f * 4 + orden_v[i];
			cuboB[f * 6 + i] = (VerticeB) {color[(f + i / 5) % 6], v->x, v->y, v->z};
			cuboD[f * 6 + i] = (VerticeD) {n[0], n[1], n[2], v->x, v->y, v->z};
		}
	}
	for (int i = 0; i < 16; i++) /* una cinta ondulada */
		tiraC[i] = (VerticeC) {i / 2 * 32767 / 7, i & 1 ? 32767 : 0, (i / 2 - 3) * 6000, i & 1 ? 9000 : -9000, (i / 2 & 1) * 6000};
	for (int y = 0; y < 64; y++)
		for (int x = 0; x < 64; x++) {
			int d = (x - 32) * (x - 32) + (y - 32) * (y - 32);
			textura2[y * 64 + x] = (d < 700 && d > 200 ? 0x8000 : 0) | (x / 2) | (31 - y / 2) << 5 | 12 << 10; /* 5551: un aro */
			textura3[y * 64 + x] = 0xFF000000 | ((x ^ y) * 4) << 16 | ((x >> 3 ^ y >> 3) & 1 ? 0x80FF : 0x2040);
		}
}

static void poner_textura(int cual) {
	const void *t = cual == 0 ? (void *) textura : cual == 1 ? (void *) textura2 : (void *) textura3;
	orden(0xC2, 0); orden(0xC3, cual == 1 ? 1 : 3); orden(0xC6, cual == 2 ? 0x101 : 0); orden(0xC7, cual == 2 ? 0 : 0x101); orden(0xB8, 6 << 8 | 6);
	orden(0xA0, (u32) t); orden(0xA8, 64 | ((u32) t >> 8 & 0xF0000));
	orden(0xCB, 0); orden(0xCC, 0);
}

static void dibujar(u32 tipo, const void *v, const u16 *i, u32 prim, u32 n) {
	orden(0x12, tipo);
	direccion(0x01, v);
	if (i) direccion(0x02, i);
	orden(0x04, prim << 16 | n);
}

static void escena(u32 n) {
	static const float vista[12] = {1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -11};
	static const float perspectiva[16] = {0.99f, 0, 0, 0, 0, 1.75f, 0, 0, 0, 0, -1.0202f, -1, 0, 0, -2.0202f, 0};
	matriz(0x3C, 0x3D, vista, 12); matriz(0x3E, 0x3F, perspectiva, 16);
	orden_f(0x48, 1); orden_f(0x49, 1); orden_f(0x4A, 0); orden_f(0x4B, 0);
	/* Niebla, luz y material */
	orden_f(0xCD, 22); orden_f(0xCE, 0.08f); orden(0xCF, 0x806040);
	orden(0x5C, 0x404040); orden(0x5D, 0xFF); orden(0x55, 0xC0C0C0); orden(0x56, 0xFFFFFF); orden(0x57, 0); orden(0x58, 0xFF); orden(0x53, 0);
	orden(0x5F, 0); orden_f(0x63, 0.4f); orden_f(0x64, 0.8f); orden_f(0x65, 0.6f); orden(0x8F, 0x202020); orden(0x90, 0xFFFFFF); orden(0x91, 0);
	orden(0x18, 1);
	orden(0xE0, 0x808080); orden(0xE1, 0xFFFFFF);
	orden(0xDB, 6 | 0x80 << 8 | 0xFF << 16);
	for (int i = 0; i < 160; i++) {
		int fila = i / 16, col = i % 16, forma = i % 7;
		float s = seno(n * 2 + i * 23), c = seno(n * 2 + i * 23 + 64), s2 = seno(n + i * 11), c2 = seno(n + i * 11 + 64);
		float mundo[12] = {c, 0, -s, s * s2, c2, c * s2, s * c2, -s2, c * c2, (col - 7.5f) * 1.3f, (fila - 4.5f) * 1.2f, (i * 5 % 9) * -0.7f};
		matriz(0x3A, 0x3B, mundo, 12);
		orden(0x1F, i % 3 == 0);
		orden(0x17, forma == 3);
		if (forma == 0 || forma == 4) { /* con índices y textura; uno de cada dos, translúcido */
			orden(0x1E, 1); orden(0xC9, 0x100); poner_textura(i % 2 * 2);
			orden(0x21, forma == 4); orden(0xDF, 3 << 4 | 2);
			dibujar(3 | 7 << 2 | 3 << 7 | 2 << 11, cuboA, indices, 3, 36);
			orden(0x21, 0); orden(0x1E, 0);
		} else if (forma == 5) { /* cinta con textura recortada por alfa, en tira y con enteros */
			orden(0x1E, 1); orden(0xC9, 0x100); poner_textura(1); orden(0x22, 1);
			dibujar(2 | 2 << 7, tiraC, 0, 4, 16);
			orden(0x22, 0); orden(0x1E, 0);
		} else if (forma == 3) {
			dibujar(3 << 5 | 3 << 7, cuboD, 0, 3, 36);
		} else if (forma == 6) { /* suma de luz */
			orden(0x21, 1); orden(0xDF, 10 << 4 | 10);
			dibujar(7 << 2 | 3 << 7, cuboB, 0, 3, 36);
			orden(0x21, 0);
		} else {
			dibujar(7 << 2 | 3 << 7, cuboB, 0, 3, 36);
		}
	}
	/* Triángulos con vértices de más (v0.122.0): los dos últimos no forman ninguno, y el dibujo siguiente, igual en todo lo
	   demás, no puede empezar por ellos */
	for (int i = 0; i < 6; i++) {
		float mundo[12] = {1.5f, 0, 0, 0, 1.5f, 0, 0, 0, 1.5f, (i - 2.5f) * 2, 0, 1};
		orden(0x1F, 0); orden(0x17, 0);
		matriz(0x3A, 0x3B, mundo, 12);
		dibujar(7 << 2 | 3 << 7, cuboB, 0, 3, 12);
		orden(0x04, 3 << 16 | 8);
		orden(0x1F, 1); orden(0x1F, 0);	/* nada cambia, pero el emulador cierra el dibujo */
		dibujar(7 << 2 | 3 << 7, cuboB, 0, 3, 36);
	}
	/* El marcador: letras sueltas con dos texturas que se alternan y una barra */
	orden(0x1F, 0); orden(0x17, 0); orden(0x1E, 1); orden(0xC9, 0x100); orden(0x22, 1);
	for (int i = 0; i < 90; i++) {
		if (i % 15 == 0) poner_textura(i / 15 % 2 + 1);
		Vertice *v = dentro(2 * sizeof(Vertice));
		int x = 8 + i % 45 * 10, y = 8 + i / 45 * 12, t = (i + n / 8) % 8 * 8;
		v[0] = (Vertice) {t, 0, 0xFFFFFFFF, x, y, 60000, 0};
		v[1] = (Vertice) {t + 8, 16, 0xFFFFFFFF, x + 9, y + 11, 60000, 0};
		orden(0x12, TIPO_DIRECTO);
		direccion(0x01, v);
		orden(0x04, 6 << 16 | 2);
	}
	orden(0x22, 0); orden(0x1E, 0);
	cuadro(8, 250, 40 + n % 400, 12, 60000, 0xFF20C0FF);
}
#endif

#ifdef UNA_VEZ
/* ---- Una textura que el juego dibuja una sola vez (v0.122.0), como los textos de algunos menús: con la pantalla quieta, pinta
   un cuadro verde de 64 por 64 en la memoria de vídeo, y algo más de un segundo después lo usa. La mitad derecha de la
   pantalla, verde si se guardó y negra si se perdió; la izquierda, siempre verde ---- */
#define UNA_FB 0x04154000
static void una_vez(void) {
	for (int i = 0; i < 64 * 64; i++) textura[i] = 0xFF00FF00;
	sceKernelDcacheWritebackInvalidateAll();
	u32 *p = SIN_CACHE(UNA_FB);
	for (int i = 0; i < 64 * 64; i++) p[i] = 0xFF000000;
	for (int paso = 0; paso < 3; paso++) {
		l = SIN_CACHE(listas[paso & 1]);
		if (paso == 1) {
			empezar(FB1, 0xFF404040);
			orden(0x9C, UNA_FB); orden(0x9D, 64 | (UNA_FB >> 8 & 0xFF0000));
			orden(0x15, 0); orden(0x16, 63 << 10 | 63); orden(0xD4, 0); orden(0xD5, 63 << 10 | 63);
			orden(0x23, 0);
		} else {
			empezar(paso ? FB1 : FB0, paso ? 0xFF00FF00 : 0xFF404040);
		}
		if (paso) {
			u32 t = paso == 1 ? (u32) textura : UNA_FB;
			orden(0x1E, 1);
			orden(0xC2, 0); orden(0xC3, 3); orden(0xC6, 0); orden(0xC7, 0x101); orden(0xC9, 3); orden(0xB8, 6 << 8 | 6);
			orden(0xA0, t); orden(0xA8, 64 | (t >> 8 & 0xF0000));
			orden(0xCB, 0); orden(0xCC, 0);
			if (paso == 1) cuadro_t(0, 0, 64, 64, 1500, 0xFFFFFFFF, 64, 64);
			else cuadro_t(240, 0, 240, 272, 1500, 0xFFFFFFFF, 64, 64);
			orden(0x1E, 0);
		}
		orden(0x0F, 0); orden(0x0C, 0);
		sceGeListEnQueue(listas[paso & 1], 0, -1, 0);
		sceGeDrawSync(0);
		sceDisplayWaitVblankStart();
		if (paso != 1) sceDisplaySetFrameBuf((void *) (paso ? FB1 : FB0), 512, 3, 0);
		for (int i = 0; i < 46; i++) sceDisplayWaitVblankStart();
		/* Unas cuantas imágenes en movimiento: el emulador se deshace de lo que lleva tiempo sin usarse */
		for (int i = 0; paso == 1 && i < 30; i++) {
			u32 fb = i & 1 ? FB1 : FB0;
			l = SIN_CACHE(listas[i & 1]);
			empezar(fb, 0xFF404040 + i);
			orden(0x0F, 0); orden(0x0C, 0);
			sceGeListEnQueue(listas[i & 1], 0, -1, 0);
			sceGeDrawSync(0);
			sceDisplayWaitVblankStart();
			sceDisplaySetFrameBuf((void *) fb, 512, 3, 0);
		}
	}
	estado.imagenes = 1;
	for (;;) sceDisplayWaitVblankStart();
}
#endif

static u32 ruido = 7;
static u32 azar(void) { ruido = ruido * 1103515245 + 12345; return ruido >> 16 & 0x7FFF; }

int inicio(void) {
	scePowerSetClockFrequency(333, 333, 166);
	sceDisplaySetMode(0, 480, 272);
	sceCtrlSetSamplingCycle(0);
	sceCtrlSetSamplingMode(1);
	hacer_textura(0);
#ifdef UNA_VEZ
	una_vez();
#endif
#ifdef ESCENA
	preparar_escena();
	sceKernelDcacheWritebackInvalidateAll();
	for (u32 imagen = 0;; imagen++) {
		u32 fb = imagen & 1 ? FB1 : FB0;
		l = SIN_CACHE(listas[imagen & 1]);
		empezar(fb, 0xFF806040);
		escena(imagen);
		orden(0x0F, 0); orden(0x0C, 0);
		sceGeListEnQueue(listas[imagen & 1], 0, -1, 0);
		sceGeDrawSync(0);
		sceDisplayWaitVblankStart();
		sceDisplaySetFrameBuf((void *) fb, 512, 3, 0);
		estado.imagenes = imagen + 1;
	}
#endif
	int h = crear_hilo("sonido", hilo_sonido, 0x12, 0x4000);
	sceKernelStartThread(h, 0, 0);

	int habia = leer_marca(), guardada = 0, variante = 0, bufer = 0;
	u32 antes = 0, comprobaciones = prueba_cuentas() ? 4 : 0;
	for (u32 imagen = 0;; imagen++) {
		struct { u32 tiempo, botones; u8 x, y, nada[6]; } mando = {0, 0, 128, 128, {0}};
		sceCtrlPeekBufferPositive(&mando, 1);
		u32 bot = mando.botones;
		if (bot & 0x2000 && !(antes & 0x2000)) hacer_textura(variante ^= 1);
		if (bot & 8 && !(antes & 8)) guardada = escribir_marca();
		agudo = (bot & 0x8000) != 0;
		antes = bot;
		comprobaciones = (comprobaciones & 4) | (prueba_codigo(imagen) ? 2 : 0);
		u32 fb = bufer ? FB1 : FB0;

		if (bot & 0x40) {
			directa(fb = FB_DIRECTA);
		} else {
			l = SIN_CACHE(listas[bufer]);
			u32 *desde = l;
			empezar(fb, bot & 0x1000 ? 0xFF00C000 : habia ? 0xFFC00000 : 0xFF0000C0);
			/* Equis, círculo, cuadrado, triángulo, L, R, Start, Select, arriba, derecha, abajo e izquierda */
			static const u32 mascara[12] = {0x4000, 0x2000, 0x8000, 0x1000, 0x100, 0x200, 8, 1, 0x10, 0x20, 0x40, 0x80};
			for (int i = 0; i < 12; i++) cuadro(16 + i * 38, 16, 30, 30, 1000, bot & mascara[i] ? 0xFFFFFFFF : 0xFF404040);
			cuadro(20, 170, 80, 80, 1000, 0xFF202020);
			cuadro(52 + (mando.x - 128) * 32 / 128, 202 + (mando.y - 128) * 32 / 128, 16, 16, 2000, 0xFF00FFFF);
			/* Profundidad: el verde está delante aunque se dibuje antes */
			cuadro(340, 170, 30, 30, 3000, 0xFF00FF00);
			cuadro(340, 170, 30, 30, 2000, 0xFF0000FF);
			cuadro(380, 170, 30, 30, 1000, comprobaciones & 2 ? 0xFF00FF00 : 0xFF0000FF);
			cuadro(340, 210, 30, 30, 1000, comprobaciones & 4 ? 0xFF00FF00 : 0xFF0000FF);
			cuadro(380, 210, 30, 30, 1000, guardada > 0 ? 0xFF00FF00 : guardada < 0 ? 0xFF0000FF : 0xFF404040);
			if (config[1] == 1)
				for (u32 i = 0; i < config[2]; i++) {
					Vertice *v = dentro(3 * sizeof(Vertice));
					int x = azar() % 460, y = 60 + azar() % 90;
					u32 c = 0xFF000000 | azar() << 8;
					v[0] = (Vertice) {0, 0, c, x, y, 500, 0};
					v[1] = (Vertice) {0, 0, c ^ 0xFFFF, x + 12, y, 500, 0};
					v[2] = (Vertice) {0, 0, c, x, y + 12, 500, 0};
					orden(0x12, TIPO_DIRECTO);
					direccion(0x01, v);
					orden(0x04, 3 << 16 | 3);
				}
			/* Con textura */
			orden(0x1E, 1);
			orden(0xC2, 0); orden(0xC3, 3); orden(0xC6, 0); orden(0xC7, 0x101); orden(0xC9, 3); orden(0xB8, 6 << 8 | 6);
			orden(0xA0, (u32) textura); orden(0xA8, 64 | ((u32) textura >> 8 & 0xF0000));
			orden(0xCB, 0); orden(0xCC, 0);
			cuadro_t(190, 70, 80, 80, 1500, 0xFFFFFFFF, 64, 64);
			orden(0x1E, 0);
			/* En 3D: un cuadro magenta con las tres matrices (perspectiva de 90 grados) */
			static const float identidad[12] = {1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0}, mundo[12] = {1, 0, 0, 0, 1, 0, 0, 0, 1, 2.5f, 0.5f, -4};
			static const float perspectiva[16] = {0.5667f, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1.0202f, -1, 0, 0, -2.0202f, 0};
			matriz(0x3A, 0x3B, mundo, 12); matriz(0x3C, 0x3D, identidad, 12); matriz(0x3E, 0x3F, perspectiva, 16);
			float *p = dentro(6 * 16);
			static const float esquinas[6][2] = {{-1, -1}, {1, -1}, {-1, 1}, {1, -1}, {1, 1}, {-1, 1}};
			for (int i = 0; i < 6; i++) {
				((u32 *) p)[i * 4] = 0xFFFF00FF;
				p[i * 4 + 1] = esquinas[i][0]; p[i * 4 + 2] = esquinas[i][1]; p[i * 4 + 3] = 0;
			}
			orden(0x23, 0);
			orden(0x12, 3 << 7 | 7 << 2);
			direccion(0x01, p);
			orden(0x04, 3 << 16 | 6);
			/* Translúcido: mitad blanco, mitad lo de debajo */
			orden(0x21, 1); orden(0xDF, 0 << 8 | 3 << 4 | 2);
			cuadro(130, 180, 60, 60, 1500, 0x80FFFFFF);
			orden(0x21, 0);
			orden(0x0F, 0); orden(0x0C, 0);
			(void) desde;
			sceGeListEnQueue(listas[bufer], 0, -1, 0);
			if (config[1] == 1) estado.suma = trabajo(config[3]);
			sceGeDrawSync(0);
		}
		sceDisplayWaitVblankStart();
		sceDisplaySetFrameBuf((void *) fb, 512, 3, 0);
		/* Con la cruceta arriba, a menos imágenes y sin ritmo fijo (una de cada dos dura tres refrescos y la otra, uno) */
		if (bot & 0x10 && imagen & 1) { sceDisplayWaitVblankStart(); sceDisplayWaitVblankStart(); }
		bufer ^= 1;
		estado.imagenes = imagen + 1; estado.botones = bot; estado.palanca = mando.x | mando.y << 8; estado.comprobaciones = comprobaciones | habia << 4 | (guardada & 3) << 8;
	}
	return 0;
}
