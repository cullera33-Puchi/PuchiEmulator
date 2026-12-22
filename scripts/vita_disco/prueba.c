// Programa de prueba propio para PS Vita: imagen por el procesador, mando, táctil, sonido, hilos y partida.
// Sin código de Sony: solo las funciones de la consola por su número y las cabeceras libres de vitasdk.
#include <psp2/ctrl.h>
#include <psp2/display.h>
#include <psp2/audioout.h>
#include <psp2/touch.h>
#include <psp2/io/fcntl.h>
#include <psp2/kernel/clib.h>
#include <psp2/kernel/processmgr.h>
#include <psp2/kernel/sysmem.h>
#include <psp2/kernel/threadmgr.h>

#define ANCHO 960
#define ALTO 544
#define LINEA 960
typedef unsigned int u32;

static u32 *base[2];
static volatile int nota, vueltas_hilo, seguir = 1;
static SceUID semaforo;

void *memcpy(void *d, const void *s, size_t n) { return sceClibMemcpy(d, s, n); }
void *memset(void *d, int v, size_t n) { return sceClibMemset(d, v, n); }

static void rect(u32 *b, int x, int y, int w, int h, u32 c) {
	for (int j = y; j < y + h; j++)
		for (int i = x; i < x + w; i++)
			b[j * LINEA + i] = c;
}

static const unsigned char cifras[10][5] = {
	{ 7, 5, 5, 5, 7 }, { 2, 6, 2, 2, 7 }, { 7, 1, 7, 4, 7 }, { 7, 1, 7, 1, 7 }, { 5, 5, 7, 1, 1 },
	{ 7, 4, 7, 1, 7 }, { 7, 4, 7, 5, 7 }, { 7, 1, 1, 1, 1 }, { 7, 5, 7, 5, 7 }, { 7, 5, 7, 1, 7 } };
static void numero(u32 *b, int x, int y, unsigned v, u32 c) {
	char t[11];
	int n = 0;
	do { t[n++] = v % 10; v /= 10; } while (v);
	while (n--) {
		for (int j = 0; j < 5; j++)
			for (int i = 0; i < 3; i++)
				if (cifras[(int)t[n]][j] & (4 >> i))
					rect(b, x + i * 5, y + j * 5, 5, 5, c);
		x += 20;
	}
}

// Tono de 500 Hz, o de 1.000 con la equis
static int hilo_sonido(SceSize n, void *p) {
	static short m[1024 * 2];
	const int puerto = sceAudioOutOpenPort(SCE_AUDIO_OUT_PORT_TYPE_MAIN, 1024, 48000, SCE_AUDIO_OUT_MODE_STEREO);
	unsigned fase = 0;
	while (seguir) {
		const unsigned paso = nota ? 1000 : 500;
		for (int i = 0; i < 1024; i++) {
			fase = (fase + paso) % 48000;
			// Seno por una parábola
			const int medio = 24000, f = fase % medio;
			int v = (int)((long long)f * (medio - f) * 4 * 12000 / ((long long)medio * medio));
			if (fase >= (unsigned)medio)
				v = -v;
			m[i * 2] = m[i * 2 + 1] = (short)v;
		}
		sceAudioOutOutput(puerto, m);
	}
	return 0;
}

// Cuenta cada vez que el principal lo avisa
static int hilo_aviso(SceSize n, void *p) {
	while (seguir) {
		sceKernelWaitSema(semaforo, 1, 0);
		vueltas_hilo++;
	}
	return 0;
}

static float seno(float x) { // solo para ejercitar la coma flotante
	float r = x, t = x;
	for (int i = 1; i < 6; i++) {
		t = -t * x * x / (float)((2 * i) * (2 * i + 1));
		r += t;
	}
	return r;
}

int principal(void) {
	SceKernelAllocMemBlockOpt opt = { sizeof opt };
	const u32 tam = (LINEA * ALTO * 4 + 0x3FFFF) & ~0x3FFFF;
	for (int i = 0; i < 2; i++) {
		const SceUID bl = sceKernelAllocMemBlock("pantalla", SCE_KERNEL_MEMBLOCK_TYPE_USER_CDRAM_RW, tam, 0);
		sceKernelGetMemBlockBase(bl, (void **)&base[i]);
	}
	semaforo = sceKernelCreateSema("aviso", 0, 0, 1000, 0);
	SceUID h = sceKernelCreateThread("sonido", hilo_sonido, 0x10000100 - 10, 0x10000, 0, 0, 0);
	sceKernelStartThread(h, 0, 0);
	h = sceKernelCreateThread("aviso", hilo_aviso, 0x10000100, 0x10000, 0, 0, 0);
	sceKernelStartThread(h, 0, 0);
	sceCtrlSetSamplingMode(SCE_CTRL_MODE_ANALOG);
	sceTouchSetSamplingState(SCE_TOUCH_PORT_FRONT, SCE_TOUCH_SAMPLING_STATE_START);

	unsigned guardado = 0;
	SceUID f = sceIoOpen("savedata0:contador.bin", SCE_O_RDONLY, 0);
	if (f >= 0) {
		sceIoRead(f, &guardado, 4);
		sceIoClose(f);
	}
	sceClibPrintf("PRUEBA: arranca, guardado %u\n", guardado);

	unsigned n = 0, antes = 0;
	float angulo = 0;
	for (;; n++) {
		SceCtrlData c;
		SceTouchData t;
		sceCtrlPeekBufferPositive(0, &c, 1);
		sceTouchPeek(SCE_TOUCH_PORT_FRONT, &t, 1);
		nota = (c.buttons & SCE_CTRL_CROSS) != 0;
		sceKernelSignalSema(semaforo, 1);
		if ((c.buttons & ~antes) & SCE_CTRL_START) {
			guardado++;
			f = sceIoOpen("savedata0:contador.bin", SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
			sceIoWrite(f, &guardado, 4);
			sceIoClose(f);
			sceClibPrintf("PRUEBA: guardado %u\n", guardado);
		}
		antes = c.buttons;

		u32 *b = base[n & 1];
		rect(b, 0, 0, ANCHO, ALTO, 0xFF402010);
		rect(b, 40, 40, 80, 80, 0xFF0000FF); // rojo
		rect(b, 140, 40, 80, 80, 0xFF00FF00); // verde
		rect(b, 240, 40, 80, 80, 0xFFFF0000); // azul
		// Un cuadro por botón
		static const u32 boton[12] = { SCE_CTRL_UP, SCE_CTRL_DOWN, SCE_CTRL_LEFT, SCE_CTRL_RIGHT, SCE_CTRL_TRIANGLE, SCE_CTRL_CIRCLE,
			SCE_CTRL_CROSS, SCE_CTRL_SQUARE, SCE_CTRL_LTRIGGER, SCE_CTRL_RTRIGGER, SCE_CTRL_SELECT, SCE_CTRL_START };
		for (int i = 0; i < 12; i++)
			rect(b, 40 + i * 60, 160, 40, 40, c.buttons & boton[i] ? 0xFF00FFFF : 0xFF606060);
		rect(b, 100 + (c.lx - 128) / 2, 300 + (c.ly - 128) / 2, 12, 12, 0xFFFFFFFF);
		rect(b, 300 + (c.rx - 128) / 2, 300 + (c.ry - 128) / 2, 12, 12, 0xFFFFFFFF);
		for (int i = 0; i < t.reportNum && i < 6; i++) {
			int x = t.report[i].x / 2, y = t.report[i].y / 2;
			x = x > 940 ? 940 : x, y = y > 524 ? 524 : y;
			rect(b, x, y, 20, 20, 0xFFFF00FF);
		}
		angulo += 0.05f;
		if (angulo > 3.14159f)
			angulo -= 6.28318f;
		rect(b, 700 + (int)(seno(angulo) * 150.f), 300, 20, 20, 0xFF00FFFF);
		numero(b, 40, 440, n, 0xFFFFFFFF);
		numero(b, 40, 490, guardado, 0xFF00FFFF);
		numero(b, 240, 490, vueltas_hilo, 0xFFFFFF00);

		SceDisplayFrameBuf fb = { sizeof fb, b, LINEA, SCE_DISPLAY_PIXELFORMAT_A8B8G8R8, ANCHO, ALTO };
		sceDisplaySetFrameBuf(&fb, SCE_DISPLAY_SETBUF_NEXTFRAME);
		sceDisplayWaitVblankStart();
	}
}

__attribute__((section(".text.inicio"), used)) void _start(void) {
	principal();
	sceKernelExitProcess(0);
}
