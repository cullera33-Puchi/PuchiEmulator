/*
 * Programa de prueba propio de Dreamcast (v0.87.0), sin código de Sega ni de KallistiOS: habla
 * directamente con el hardware. Lo que hace cada registro sale de la documentación pública y de cómo
 * lo emula Flycast.
 *
 * Pantalla (640 x 480): fondo azul (rojo si la tarjeta de memoria ya tenía la marca al arrancar, verde
 * mientras se pulsa A); una fila de cuadros, uno por botón, que se encienden al pulsarlos; un cuadro que
 * sigue a la palanca; dos barras con los gatillos; una textura de cuatro colores, que cambia con B; y
 * tres cuadros de comprobación, verdes si va bien: la profundidad, el código que se cambia a sí mismo y
 * las cuentas. Start escribe la marca en la tarjeta. Suena un tono de 441 Hz (882 con X).
 */
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef volatile u32 v32;

#define REG(d) (*(v32 *) (d))
#define PVR(d) REG(0xA05F8000 | (d))
#define VRAM32 0xA5000000
#define VRAM64 0xA4000000

/* Lo rellena generar.py: 0 normal, 1 carga */
__attribute__((section(".config"))) volatile u32 config[4] = {0x47464350, 0, 0, 0};

/* Estado para las pruebas, en una dirección fija (0x8C00E000) */
struct Estado {
	u32 marca, imagenes, botones, tarjeta, tics, comprobaciones, suma, vueltas;
};
#define ESTADO ((volatile struct Estado *) 0xAC00E000)

volatile u32 tics, excepcion;

/* ---- Dibujo ---- */

static void sq(const u32 *p, u32 n) { /* n paquetes de 32 bytes al TA por las colas de escritura */
	u32 *d = (u32 *) 0xE0000000;
	while (n--) {
		for (int i = 0; i < 8; i++) d[i] = p[i];
		__asm__ volatile("pref @%0" : : "r"(d));
		d += 8;
		p += 8;
	}
}

union Pal { float f; u32 u; };
static u32 f2u(float f) { union Pal p; p.f = f; return p.u; }

static void cabecera(int lista, u32 textura, int alfa) {
	u32 p[8] = {0x80840000 | (u32) lista << 24, 0xC0000000, 0x20800000, 0, 0, 0, 0, 0};
	if (alfa) p[2] = 0x94900000; /* alfa del origen y 1 - alfa */
	if (textura) {
		p[0] |= 8;
		p[1] |= 1 << 25;
		p[2] |= 1 << 6 | 1 << 3 | 1; /* 16 x 16 modulada */
		p[3] = 1 << 27 | (textura >> 3);
	}
	sq(p, 1);
}

static void vertice(float x, float y, float z, float u, float v, u32 color, int fin) {
	u32 p[8] = {0xE0000000 | (fin ? 1 << 28 : 0), f2u(x), f2u(y), f2u(z), f2u(u), f2u(v), color, 0};
	sq(p, 1);
}

static void cuadro(float x, float y, float w, float h, float z, u32 color) {
	vertice(x, y, z, 0, 0, color, 0);
	vertice(x + w, y, z, 1, 0, color, 0);
	vertice(x, y + h, z, 0, 1, color, 0);
	vertice(x + w, y + h, z, 1, 1, color, 1);
}

static void fin_lista(void) {
	u32 p[8] = {0};
	sq(p, 1);
}

#define OPB 0x100000   /* listas de objetos */
#define PARAM 0x200000 /* vértices que guarda el TA */
#define REGION 0x0F0000
#define FB0 0x300000
#define FB1 0x400000
#define FB2 0x500000   /* la imagen que escribe el procesador */
#define TEXTURA 0x600000
#define FONDO 0x0E0000

static void iniciar_video(void) {
	PVR(0x08) = 7; PVR(0x08) = 0;
	PVR(0x30) = 0x101;
	PVR(0x44) = 0x00800005;           /* se lee en 565, con la imagen encendida (VGA) */
	PVR(0x48) = 0x00000001;           /* se escribe en 565 */
	PVR(0x4C) = 640 * 2 / 8;
	PVR(0x50) = FB0; PVR(0x54) = FB0 + 1280;
	PVR(0x5C) = 1 << 20 | 479 << 10 | (640 * 2 / 4 - 1);
	PVR(0x68) = 639 << 16; PVR(0x6C) = 479 << 16;
	PVR(0x74) = 1; PVR(0x78) = f2u(1.0f); PVR(0x7C) = 0x0027DF77; PVR(0x80) = 7; PVR(0x84) = 0;
	PVR(0x88) = f2u(0.0001f);
	PVR(0x98) = 0x00800408;
	PVR(0xCC) = 0x00150208; PVR(0xD0) = 0x00000100; PVR(0xD4) = 0x007E0345; PVR(0xD8) = 0x020C0359;
	PVR(0xDC) = 0x00280208; PVR(0xE0) = 0x03F1933F; PVR(0xE8) = 0x00160000; PVR(0xEC) = 0xA8; PVR(0xF0) = 0x00280028;
	PVR(0xF4) = 0x400;
	PVR(0x40) = 0;
	/* Tabla de regiones: 20 x 15 bloques, con listas opacas y translúcidas de 8 palabras */
	v32 *r = (v32 *) (VRAM32 + REGION);
	for (int y = 0; y < 15; y++)
		for (int x = 0; x < 20; x++) {
			int n = y * 20 + x;
			*r++ = (n == 299 ? 1u << 31 : 0) | y << 8 | x << 2;
			*r++ = OPB + n * 32;
			*r++ = 0x80000000;
			*r++ = OPB + 300 * 32 + n * 32;
			*r++ = 0x80000000;
			*r++ = 0x80000000;
		}
	/* Colas de escritura al TA */
	REG(0xFF000038) = 0x10; REG(0xFF00003C) = 0x10;
}

static void color_fondo(u32 color) {
	v32 *f = (v32 *) (VRAM32 + FONDO);
	*f++ = 0x90800000; *f++ = 0x20800000; *f++ = 0;
	static const float xy[3][2] = {{0, 0}, {640, 0}, {0, 480}};
	for (int i = 0; i < 3; i++) {
		*f++ = f2u(xy[i][0]); *f++ = f2u(xy[i][1]); *f++ = f2u(0.0001f); *f++ = color;
	}
}

static u32 trenzar(u32 x, u32 y) {
	u32 r = 0;
	for (int i = 0; i < 4; i++) r |= (y >> i & 1) << (2 * i) | (x >> i & 1) << (2 * i + 1);
	return r;
}

static void textura(int variante) {
	static const u16 colores[2][4] = {{0x07FF, 0xF81F, 0xFC00, 0xFFFF}, {0xFFE0, 0x001F, 0x07E0, 0xF800}};
	volatile u16 *t = (volatile u16 *) (VRAM64 + TEXTURA);
	for (int y = 0; y < 16; y++)
		for (int x = 0; x < 16; x++)
			t[trenzar(x, y)] = colores[variante][(y >= 8) * 2 + (x >= 8)];
}

static void empezar_escena(void) {
	PVR(0x124) = OPB; PVR(0x128) = PARAM; PVR(0x12C) = OPB + 0x80000; PVR(0x130) = PARAM + 0x100000;
	PVR(0x13C) = 14 << 16 | 19;
	PVR(0x140) = 0x00000101; /* opaca y translúcida, de 8 palabras */
	PVR(0x164) = OPB + 0x80000;
	PVR(0x144) = 0x80000000;
	(void) PVR(0x144);
}

static void pintar(int bufer) {
	PVR(0x60) = bufer ? FB1 : FB0; PVR(0x64) = (bufer ? FB1 : FB0) + 1280;
	PVR(0x20) = FONDO & 0xF00000;
	PVR(0x2C) = REGION;
	PVR(0x8C) = 1 << 24 | (FONDO & 0xFFFFF) >> 2 << 3;
	PVR(0x14) = 0xFFFFFFFF;
}

#define ISTNRM REG(0xA05F6900)
static void esperar(u32 bit) {
	for (u32 i = 0; i < 40000000 && !(ISTNRM & bit); i++) ;
	ISTNRM = bit;
}

/* ---- Mando y tarjeta (Maple) ---- */

static u32 maple_env[64] __attribute__((aligned(32)));
static u32 maple_rec[256] __attribute__((aligned(32)));
#define P2(p) ((v32 *) ((u32) (p) & 0x1FFFFFFF | 0xA0000000))

static int maple(u32 destino, u32 orden, const u32 *datos, u32 n) {
	v32 *e = P2(maple_env), *r = P2(maple_rec);
	e[0] = 0x80000000 | n;
	e[1] = (u32) maple_rec & 0x1FFFFFE0;
	e[2] = orden | destino << 8 | n << 24;
	for (u32 i = 0; i < n; i++) e[3 + i] = datos[i];
	r[0] = 0xFFFFFFFF;
	REG(0xA05F6C8C) = 0x6155407F;
	REG(0xA05F6C80) = 0xC3500000;
	REG(0xA05F6C10) = 0;
	REG(0xA05F6C04) = (u32) maple_env & 0x1FFFFFE0;
	REG(0xA05F6C14) = 1;
	REG(0xA05F6C18) = 1;
	for (u32 i = 0; i < 4000000 && REG(0xA05F6C18) & 1; i++) ;
	return r[0] == 0xFFFFFFFF ? -1 : (int) (r[0] & 0xFF);
}

#define BLOQUE 0 /* el primer bloque de la tarjeta, sin fichero: solo es una marca */
static int leer_marca(void) {
	u32 d[2] = {0x02000000, BLOQUE << 24};
	if (maple(1, 0x0B, d, 2) != 8) return -1;
	return P2(maple_rec)[3] == 0x49484355; /* "UCHI" */
}
static int escribir_marca(void) {
	u32 d[34];
	for (int fase = 0; fase < 4; fase++) {
		d[0] = 0x02000000;
		d[1] = BLOQUE << 24 | fase << 8;
		for (int i = 0; i < 32; i++) d[2 + i] = 0x49484355 + fase * 256 + i * 65536 * (fase + i > 0);
		if (maple(1, 0x0C, d, 34) != 7) return -1;
	}
	d[1] = BLOQUE << 24 | 4 << 8;
	return maple(1, 0x0D, d, 2) == 7;
}

/* ---- Sonido (AICA) ---- */

#define AICA(d) REG(0xA0700000 + (d))
static void iniciar_sonido(void) {
	AICA(0x2C00) = AICA(0x2C00) | 1; /* el procesador de sonido, parado */
	volatile u32 *m = (v32 *) 0xA0810000;
	/* Una onda triangular de 100 muestras: 441 Hz a 44.100 */
	for (int i = 0; i < 100; i += 2) {
		int a = i < 50 ? i * 800 - 20000 : 60000 - i * 800, b = i + 1 < 50 ? (i + 1) * 800 - 20000 : 60000 - (i + 1) * 800;
		*m++ = (a & 0xFFFF) | (u32) b << 16;
	}
	for (int c = 0; c < 64; c++) AICA(c * 0x80) = 0x8000;
	AICA(0x04) = 0; AICA(0x08) = 0; AICA(0x0C) = 100;
	AICA(0x10) = 0x1F; AICA(0x14) = 0x1F; AICA(0x18) = 0; AICA(0x1C) = 0; AICA(0x20) = 0;
	AICA(0x24) = 0xF00; AICA(0x28) = 0x24;
	for (int i = 0; i < 5; i++) AICA(0x2C + i * 4) = 0x1FFF;
	AICA(0x2800) = 0xF;
	AICA(0x00) = 0xC000 | 1 << 9 | 1;
}

/* ---- Comprobaciones ---- */

static u16 codigo[16] __attribute__((aligned(32)));
static void vaciar_instrucciones(void);
__asm__(
	"	.align 5\n"
	"vaciar_p2:\n"
	"	mov.l	1f, r1\n	mov.l	@r1, r0\n	or	#0, r0\n	mov.l	2f, r2\n	or	r2, r0\n	mov.l	r0, @r1\n"
	"	nop\n	nop\n	nop\n	nop\n	nop\n	nop\n	nop\n	nop\n	rts\n	nop\n"
	"	.align 2\n"
	"1:	.long	0xFF00001C\n"
	"2:	.long	0x00000808\n"
);
extern void vaciar_p2(void);
static void vaciar_instrucciones(void) {
	((void (*)(void)) ((u32) vaciar_p2 | 0x20000000))();
}

/* Escribe una función, la llama, la cambia y la vuelve a llamar (como los cargadores de los juegos) */
static int prueba_codigo(int vuelta) {
	int bien = 1;
	for (int k = 0; k < 3; k++) {
		int v = (vuelta * 7 + k * 13) & 0x7F;
		codigo[0] = 0xE000 | v; /* mov #v, r0 */
		codigo[1] = 0x7001;     /* add #1, r0 */
		codigo[2] = 0x000B;     /* rts */
		codigo[3] = 0x7000 | (k + 1);
		__asm__ volatile("ocbwb @%0" : : "r"(codigo) : "memory");
		vaciar_instrucciones();
		if (((int (*)(void)) codigo)() != v + 1 + k + 1) bien = 0;
	}
	return bien;
}

static float matriz[16] __attribute__((aligned(8)));
extern void cargar_matriz(const float *m), transformar(float *v), seno_coseno(u32 angulo, float *sc), raiz_inversa(float *f);
extern u32 lote(const float *entrada, float *salida, int n, const float *escala);

static int casi(float a, float b) { float d = a - b; return d < 0.001f && d > -0.001f; }

static int prueba_cuentas(void) {
	float sc[2], v[4] = {1, 2, 3, 1}, ri = 4;
	seno_coseno(0x4000, sc);
	raiz_inversa(&ri);
	int bien = casi(sc[0], 1) && casi(sc[1], 0) && casi(ri, 0.5f);
	for (int i = 0; i < 16; i++) matriz[i] = i % 5 == 0 ? 2 : 0;
	matriz[12] = 10; matriz[13] = 20; matriz[14] = 30; matriz[15] = 1;
	cargar_matriz(matriz);
	transformar(v);
	bien = bien && casi(v[0], 12) && casi(v[1], 24) && casi(v[2], 36) && casi(v[3], 1);
	/* División y resto con div1 (los hace el compilador), y productos de 64 bits */
	volatile int a = -1234567, b = 789;
	volatile u32 ua = 0xFEDCBA98, ub = 12345;
	bien = bien && a / b == -1564 && a % b == -571 && ua / ub == 346365 && ua % ub == 2627;
	volatile long long la = -5000000011LL; volatile int lb = 3;
	bien = bien && la * lb == -15000000033LL;
	return bien;
}

/* Carga: lo que hace un juego en 3D por imagen: transformar vértices, comparar, copiar y llamar */
static float entrada[256][4] __attribute__((aligned(32))), salida[256][4] __attribute__((aligned(32)));
static u32 copia[1024] __attribute__((aligned(32)));
static __attribute__((noinline)) u32 mezclar(u32 a, u32 b) { return (a << 5 | a >> 27) ^ b * 0x9E3779B1; }
static u32 trabajo(u32 vueltas) {
	static const float escala[2] = {320, 240};
	u32 h = 1;
	if (entrada[0][3] == 0)
		for (int i = 0; i < 256; i++) {
			entrada[i][0] = (i & 15) - 8; entrada[i][1] = (i >> 4) - 8; entrada[i][2] = i * 7 & 31; entrada[i][3] = 1;
		}
	for (u32 n = 0; n < vueltas; n++) {
		float sc[2];
		seno_coseno(n * 257, sc);
		for (int i = 0; i < 16; i++) matriz[i] = 0;
		matriz[0] = sc[1]; matriz[2] = sc[0]; matriz[5] = 1; matriz[8] = -sc[0]; matriz[10] = sc[1]; matriz[11] = 0.1f; matriz[14] = 5; matriz[15] = 5;
		cargar_matriz(matriz);
		h = mezclar(h, lote(entrada[0], salida[0], 256, escala));
		for (int i = 0; i < 1024; i++) copia[i] = copia[(i * 7 + 1) & 1023] + i;
		for (int i = 0; i < 256; i++) h = i & 1 ? mezclar(h, copia[i]) : h > 0x80000000 ? h - copia[i] : h + (copia[i] >> 3);
	}
	return h;
}

/*
 * Con la cruceta abajo, la imagen la escribe el procesador, a 320 x 240 y sin el PowerVR: cuatro cuadrantes, amarillo,
 * magenta, cian y blanco (como los vídeos y los menús de algunos juegos)
 */
static void directa(void) {
	static const u16 color[4] = {0xFFE0, 0xF81F, 0x07FF, 0xFFFF};
	esperar(1 << 3);
	v32 *p = (v32 *) (VRAM32 + FB2);
	for (int y = 0; y < 240; y++)
		for (int x = 0; x < 160; x++) *p++ = color[(y >= 120) * 2 + (x >= 80)] * 0x10001u;
	PVR(0x44) = 0x00800007;           /* 565 y cada línea dos veces */
	PVR(0x5C) = 1 << 20 | 239 << 10 | (320 * 2 / 4 - 1);
	PVR(0xE8) = 0x00160100;           /* cada punto dos veces */
	PVR(0x50) = FB2; PVR(0x54) = FB2 + 640;
}
static void normal(void) {
	PVR(0x44) = 0x00800005;
	PVR(0x5C) = 1 << 20 | 479 << 10 | (640 * 2 / 4 - 1);
	PVR(0xE8) = 0x00160000;
}

static u32 ruido = 7;
static u32 azar(void) { ruido = ruido * 1103515245 + 12345; return ruido >> 16 & 0x7FFF; }

int main(void) {
	iniciar_video();
	iniciar_sonido();
	textura(0);
	/* TMU0: una interrupción cada centésima (50 MHz entre 4) */
	*(volatile u8 *) 0xFFD80004 = 0;
	REG(0xFFD80008) = 125000; REG(0xFFD8000C) = 125000;
	*(volatile u16 *) 0xFFD80010 = 0x20;
	*(volatile u16 *) 0xFFD00004 = 0xF000; /* IPRA: TMU0 con la prioridad más alta */
	*(volatile u8 *) 0xFFD80004 = 1;
	__asm__ volatile("ldc %0, sr" : : "r"(0x40000000));

	int habia = leer_marca() == 1, bufer = 0, variante = 0, guardada = 0;
	u32 antes = 0, comprobaciones = 0;
	if (prueba_cuentas()) comprobaciones |= 4;
	ESTADO->marca = 0x49484355;
	ISTNRM = 0xFFFFFFFF;
	for (u32 imagen = 0;; imagen++) {
		u32 func = 0x01000000, bot = 0, gat = 0, pal = 0x80808080;
		if (maple(0x20, 9, &func, 1) == 8) {
			bot = ~P2(maple_rec)[2] & 0xFFFF;
			gat = P2(maple_rec)[2] >> 16;
			pal = P2(maple_rec)[3];
		}
		if (bot & 2 && !(antes & 2)) textura(variante ^= 1);
		/* Al encender, el mando y la tarjeta tardan unas imágenes en contestar */
		if (!habia && !guardada && imagen < 90 && imagen % 10 == 9) habia = leer_marca() == 1;
		if (bot & 8 && !(antes & 8)) guardada = escribir_marca();
		if ((bot ^ antes) & 0x400) AICA(0x18) = bot & 0x400 ? 1 << 11 : 0;
		antes = bot;
		comprobaciones = (comprobaciones & 4) | (prueba_codigo(imagen) ? 2 : 0);

		if (bot & 0x20) {
			directa();
			continue;
		}
		color_fondo(bot & 4 ? 0xFF00C000 : habia ? 0xFFC00000 : 0xFF0000C0);
		empezar_escena();
		cabecera(0, 0, 0);
		/* A, B, X, Y, Start, arriba, abajo, izquierda y derecha */
		static const u16 mascara[9] = {4, 2, 0x400, 0x200, 8, 0x10, 0x20, 0x40, 0x80};
		for (int i = 0; i < 9; i++) cuadro(40 + i * 62, 40, 50, 50, 0.5f, bot & mascara[i] ? 0xFFFFFFFF : 0xFF404040);
		/* Palanca y gatillos (izquierdo y derecho) */
		cuadro(60, 330, 110, 110, 0.4f, 0xFF202020);
		cuadro(105 + ((int) (pal & 0xFF) - 128) * 45 / 128, 375 + ((int) (pal >> 8 & 0xFF) - 128) * 45 / 128, 20, 20, 0.5f, 0xFFFFFF00);
		cuadro(200, 330, 20, 1 + (gat >> 8 & 0xFF) * 110 / 255, 0.5f, 0xFFFF8000);
		cuadro(230, 330, 20, 1 + (gat & 0xFF) * 110 / 255, 0.5f, 0xFFFF8000);
		/* Profundidad: el verde está delante aunque se dibuje antes; código y cuentas */
		cuadro(500, 330, 40, 40, 0.6f, 0xFF00FF00);
		cuadro(500, 330, 40, 40, 0.5f, 0xFFFF0000);
		cuadro(550, 330, 40, 40, 0.5f, comprobaciones & 2 ? 0xFF00FF00 : 0xFFFF0000);
		cuadro(500, 380, 40, 40, 0.5f, comprobaciones & 4 ? 0xFF00FF00 : 0xFFFF0000);
		cuadro(550, 380, 40, 40, 0.5f, guardada > 0 ? 0xFF00FF00 : guardada < 0 ? 0xFFFF0000 : 0xFF404040);
		if (config[1] == 1) {
			/* Carga: tiras de triángulos */
			for (u32 i = 0; i < config[2]; i++) {
				float x = azar() % 600, y = 120 + azar() % 160;
				vertice(x, y, 0.2f, 0, 0, 0xFF000000 | azar() << 8, 0);
				vertice(x + 12, y, 0.2f, 0, 0, 0xFF000000 | azar() << 8, 0);
				vertice(x, y + 12, 0.2f, 0, 0, 0xFF000000 | azar() << 8, 1);
			}
		}
		cabecera(0, TEXTURA, 0);
		cuadro(280, 120, 160, 160, 0.5f, 0xFFFFFFFF);
		fin_lista();
		cabecera(2, 0, 1);
		cuadro(480, 120, 100, 100, 0.7f, 0x80FFFFFF);
		fin_lista();
		esperar(1 << 9);
		if (bot & 0x10) {
			/* Con la cruceta arriba, como los juegos que van con una imagen de adelanto: en el refresco se enseña la ya
			   dibujada y en el mismo momento se empieza la siguiente; una de cada dos veces, no llega y empieza un
			   refresco después */
			esperar(1 << 3);
			PVR(0x50) = bufer ? FB0 : FB1; PVR(0x54) = (bufer ? FB0 : FB1) + 1280;
			if (imagen & 1) esperar(1 << 3);
			pintar(bufer);
			esperar(1 << 2);
			bufer ^= 1;
			continue;
		}
		pintar(bufer);
		esperar(1 << 2);
		if (config[1] == 1) ESTADO->suma = trabajo(config[3]);
		esperar(1 << 3);
		normal();
		PVR(0x50) = bufer ? FB1 : FB0; PVR(0x54) = (bufer ? FB1 : FB0) + 1280;
		bufer ^= 1;
		ESTADO->imagenes = imagen + 1; ESTADO->botones = bot | gat << 16; ESTADO->tarjeta = habia | guardada << 8;
		ESTADO->tics = tics; ESTADO->comprobaciones = comprobaciones;
	}
}
