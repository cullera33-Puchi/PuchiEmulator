/*
 * Programa de prueba propio de 3DS (v0.89.0). Usa libctru y citro3d (de la comunidad, licencia zlib), sin nada de
 * Nintendo.
 *
 * Arriba: un cubo con luces y textura que gira, otro que lo atraviesa y uno translúcido; cuatro cuadros de comprobación,
 * verdes si va bien (la profundidad, las cuentas, la partida escrita después de pulsar Start y el sonido).
 * Abajo: un cuadro por botón, blanco al pulsarlo; la palanca; un cuadro magenta donde se toca, y uno cian por cada vez
 * que se ha guardado (Start). La franja de abajo es azul si ya había partida al arrancar. Suena un tono de 500 Hz, o de
 * 1.000 Hz con la X.
 */
#include <3ds.h>
#include <citro3d.h>
#include <string.h>
#include <math.h>
#include "componente.h"
#include "luz_shbin.h"
#include "plano_shbin.h"

/* Lo cambia generar.py: marca, cubos de más y vueltas de cuentas (la versión con carga) */
volatile u32 config[3] __attribute__((section(".data"))) = {0x47464350, 0, 0};

typedef struct { float p[3], t[2], n[3]; } Vert;
typedef struct { float p[3]; u8 c[4]; float t[3]; } Plano;
static const float CARAS[6][3][3] = {
	{{0, 0, 1}, {1, 0, 0}, {0, 1, 0}}, {{0, 0, -1}, {-1, 0, 0}, {0, 1, 0}}, {{1, 0, 0}, {0, 0, -1}, {0, 1, 0}},
	{{-1, 0, 0}, {0, 0, 1}, {0, 1, 0}}, {{0, 1, 0}, {1, 0, 0}, {0, 0, -1}}, {{0, -1, 0}, {1, 0, 0}, {0, 0, 1}}};
static Vert *cubo; static u16 *indices; static Plano *planos; static u32 usados;
static C3D_Tex tex[2]; static C3D_RenderTarget *arriba, *abajo;
static shaderProgram_s pLuz, pPlano; static int uProy, uModelo, uTinte, uPlano;
static C3D_LightEnv luces; static C3D_Light luz[2]; static C3D_LightLut lut; static C3D_Mtx orto;

static u32 morton(u32 x, u32 y) { u32 r = 0; for (int i = 0; i < 3; i++) r |= ((x >> i) & 1) << (2 * i) | ((y >> i) & 1) << (2 * i + 1); return r; }

static void preparar(void) {
	for (int k = 0; k < 2; k++) {
		C3D_TexInit(&tex[k], 64, 64, k ? GPU_RGBA4 : GPU_RGBA8);
		for (u32 y = 0; y < 64; y++) for (u32 x = 0; x < 64; x++) {
			bool c = ((x >> 3) + (y >> 3)) & 1; u32 i = ((y >> 3) * 8 + (x >> 3)) * 64 + morton(x & 7, y & 7);
			if (k) ((u16 *)tex[k].data)[i] = (x >> 2) << 12 | (y >> 2) << 8 | (c ? 0xC : 2) << 4 | (c ? 0xF : 6);
			else ((u32 *)tex[k].data)[i] = x < 3 || y < 3 ? 0xFF2828FF : c ? 0xF0E6D2FF : (0x3C5AC8FF + (x << 17));
		}
		GSPGPU_FlushDataCache(tex[k].data, tex[k].size);
		C3D_TexSetFilter(&tex[k], GPU_LINEAR, GPU_LINEAR);
	}
	cubo = linearAlloc(sizeof(Vert) * 24); indices = linearAlloc(72); planos = linearAlloc(sizeof(Plano) * 512);
	for (int c = 0; c < 6; c++) {
		for (int v = 0; v < 4; v++) {
			float a = v == 1 || v == 2 ? 1 : -1, b = v >= 2 ? 1 : -1; Vert *q = &cubo[c * 4 + v];
			for (int i = 0; i < 3; i++) { q->p[i] = CARAS[c][0][i] + a * CARAS[c][1][i] + b * CARAS[c][2][i]; q->n[i] = CARAS[c][0][i]; }
			q->t[0] = a > 0; q->t[1] = b > 0;
		}
		static const u8 o[6] = {0, 1, 2, 0, 2, 3};
		for (int i = 0; i < 6; i++) indices[c * 6 + i] = c * 4 + o[i];
	}
	GSPGPU_FlushDataCache(cubo, sizeof(Vert) * 24); GSPGPU_FlushDataCache(indices, 72);
	DVLB_s *d = DVLB_ParseFile((u32 *)luz_shbin, luz_shbin_size); shaderProgramInit(&pLuz); shaderProgramSetVsh(&pLuz, &d->DVLE[0]);
	uProy = shaderInstanceGetUniformLocation(pLuz.vertexShader, "proy"); uModelo = shaderInstanceGetUniformLocation(pLuz.vertexShader, "modelo"); uTinte = shaderInstanceGetUniformLocation(pLuz.vertexShader, "tinte");
	d = DVLB_ParseFile((u32 *)plano_shbin, plano_shbin_size); shaderProgramInit(&pPlano); shaderProgramSetVsh(&pPlano, &d->DVLE[0]); uPlano = shaderInstanceGetUniformLocation(pPlano.vertexShader, "proy");
	C3D_LightEnvInit(&luces);
	static const C3D_Material mat = {{0.15f, 0.15f, 0.2f}, {0.7f, 0.7f, 0.7f}, {0.6f, 0.6f, 0.5f}, {0, 0, 0}, {0, 0, 0}};
	C3D_LightEnvMaterial(&luces, &mat); LightLut_Phong(&lut, 20); C3D_LightEnvLut(&luces, GPU_LUT_D0, GPU_LUTINPUT_LN, false, &lut);
	for (int i = 0; i < 2; i++) { C3D_FVec p = FVec4_New(i ? 4 : -3, i ? -2 : 3, i ? -2 : 0, 1); C3D_LightInit(&luz[i], &luces); C3D_LightColor(&luz[i], i ? 0.2f : 1, i ? 0.3f : 0.9f, i ? 1 : 0.8f); C3D_LightPosition(&luz[i], &p); }
}

/* ---- Dibujo ---- */

static void combinador(int textura, bool conLuz) {
	C3D_TexEnv *e = C3D_GetTexEnv(0); C3D_TexEnvInit(e);
	C3D_TexEnvSrc(e, C3D_Both, textura ? GPU_TEXTURE0 : GPU_PRIMARY_COLOR, conLuz ? GPU_FRAGMENT_PRIMARY_COLOR : GPU_PRIMARY_COLOR, 0);
	C3D_TexEnvFunc(e, C3D_Both, textura ? GPU_MODULATE : GPU_REPLACE);
	e = C3D_GetTexEnv(1); C3D_TexEnvInit(e);
	if (conLuz) { C3D_TexEnvSrc(e, C3D_RGB, GPU_PREVIOUS, GPU_FRAGMENT_SECONDARY_COLOR, 0); C3D_TexEnvFunc(e, C3D_RGB, GPU_ADD); }
}
static void un_cubo(const C3D_Mtx *m, float r, float g, float b, float a) {
	C3D_FVUnifMtx4x4(GPU_VERTEX_SHADER, uModelo, m); C3D_FVUnifSet(GPU_VERTEX_SHADER, uTinte, r, g, b, a);
	C3D_DrawElements(GPU_TRIANGLES, 36, C3D_UNSIGNED_SHORT, indices);
}
static void cubos(u32 foto) {
	C3D_BindProgram(&pLuz);
	C3D_AttrInfo *at = C3D_GetAttrInfo(); AttrInfo_Init(at); AttrInfo_AddLoader(at, 0, GPU_FLOAT, 3); AttrInfo_AddLoader(at, 1, GPU_FLOAT, 2); AttrInfo_AddLoader(at, 2, GPU_FLOAT, 3);
	C3D_BufInfo *bu = C3D_GetBufInfo(); BufInfo_Init(bu); BufInfo_Add(bu, cubo, sizeof(Vert), 3, 0x210);
	C3D_Mtx p, m; Mtx_PerspTilt(&p, C3D_AngleFromDegrees(50), C3D_AspectRatioTop, 0.5f, 60, false); C3D_FVUnifMtx4x4(GPU_VERTEX_SHADER, uProy, &p);
	C3D_DepthTest(true, GPU_GREATER, GPU_WRITE_ALL); C3D_CullFace(GPU_CULL_BACK_CCW);
	C3D_AlphaBlend(GPU_BLEND_ADD, GPU_BLEND_ADD, GPU_ONE, GPU_ZERO, GPU_ONE, GPU_ZERO);
	C3D_LightEnvBind(&luces); combinador(1, true); C3D_TexBind(0, &tex[0]);
	float an = foto * 0.02f;
	for (u32 i = 0; i < config[1]; i++) { Mtx_Identity(&m); Mtx_Translate(&m, (i % 16) * 2.6f - 19.5f, (i / 16) * 2.6f - 12, -32, true); Mtx_RotateY(&m, an + i, true); Mtx_RotateX(&m, an * 0.7f + 0.5f, true); un_cubo(&m, 1, 1, 1, 1); }
	Mtx_Identity(&m); Mtx_Translate(&m, 0, 0, -5, true); Mtx_RotateY(&m, an, true); Mtx_RotateX(&m, an * 0.7f + 0.5f, true); un_cubo(&m, 1, 1, 1, 1);
	Mtx_Identity(&m); Mtx_Translate(&m, 1.4f, 0.4f, -5.5f, true); Mtx_RotateZ(&m, an, true); Mtx_Scale(&m, 0.7f, 1.6f, 0.7f); un_cubo(&m, 1, 0.5f, 0.4f, 1);
	C3D_AlphaBlend(GPU_BLEND_ADD, GPU_BLEND_ADD, GPU_SRC_ALPHA, GPU_ONE_MINUS_SRC_ALPHA, GPU_ONE, GPU_ZERO);
	C3D_LightEnvBind(NULL); combinador(1, false); C3D_TexBind(0, &tex[1]);
	Mtx_Identity(&m); Mtx_Translate(&m, -1.5f, -0.6f, -4.f, true); Mtx_RotateY(&m, -an, true); Mtx_Scale(&m, 0.6f, 0.6f, 0.6f); un_cubo(&m, 0.6f, 1, 0.7f, 0.6f);
}
static void modo_plano(int ancho) {
	Mtx_OrthoTilt(&orto, 0, ancho, 240, 0, 0, 1, true);
	C3D_BindProgram(&pPlano); C3D_FVUnifMtx4x4(GPU_VERTEX_SHADER, uPlano, &orto);
	C3D_AttrInfo *a = C3D_GetAttrInfo(); AttrInfo_Init(a); AttrInfo_AddLoader(a, 0, GPU_FLOAT, 3); AttrInfo_AddLoader(a, 1, GPU_UNSIGNED_BYTE, 4); AttrInfo_AddLoader(a, 2, GPU_FLOAT, 3);
	C3D_BufInfo *b = C3D_GetBufInfo(); BufInfo_Init(b); BufInfo_Add(b, planos, sizeof(Plano), 3, 0x210);
	C3D_CullFace(GPU_CULL_NONE); C3D_DepthTest(true, GPU_GEQUAL, GPU_WRITE_ALL);
	C3D_AlphaBlend(GPU_BLEND_ADD, GPU_BLEND_ADD, GPU_ONE, GPU_ZERO, GPU_ONE, GPU_ZERO); C3D_LightEnvBind(NULL); combinador(0, false);
}
/* z, de 0 (al fondo) a 1 (delante) */
static void cuadro(float x, float y, float w, float h, float z, u32 c) {
	Plano *v = &planos[usados];
	for (int i = 0; i < 4; i++) v[i] = (Plano){{x + (i & 1) * w, y + (i >> 1) * h, 1 - z}, {c >> 24, c >> 16, c >> 8, c}, {0, 0, 0}};
	C3D_DrawArrays(GPU_TRIANGLE_STRIP, usados, 4);
	usados += 4;
}

/* ---- Cuentas ---- */

static int casi(float a, float b) { return fabsf(a - b) < 0.001f; }
static bool cuentas(void) {
	volatile float a = 2.5f, b = -7.75f, c = 2; volatile double d = 1.0 / 3; volatile int e = -1234567, f = 789; volatile u32 g = 0xFEDCBA98;
	bool ok = casi(a * b, -19.375f) && (int)b == -7 && casi(sqrtf(c), 1.41421356f) && fabs(d * 3 - 1) < 1e-12;
	ok = ok && e / f == -1564 && e % f == -571 && g / 12345 == 346365 && (u32)(((u64)g * g) >> 32) == 0xFDBAC096;
	u32 x; __asm__("rev %0, %1" : "=r"(x) : "r"(g)); ok = ok && x == 0x98BADCFE;
	__asm__("uadd8 %0, %1, %2" : "=r"(x) : "r"(0x01FF7F80), "r"(0x01020304)); ok = ok && x == 0x02018284;
	__asm__("smlabb %0, %1, %2, %3" : "=r"(x) : "r"(0x0001FFFE), "r"(0x00000003), "r"(10)); ok = ok && x == 4;
	return ok;
}
static float m1[16], m2[16], m3[16];
static u32 trabajo(u32 vueltas) {
	static u32 copia[1024]; u32 h = 1;
	for (u32 v = 0; v < vueltas; v++) {
		for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) { float s = 0; for (int k = 0; k < 4; k++) s += m1[i * 4 + k] * m2[k * 4 + j]; m3[i * 4 + j] = s; }
		m1[v & 15] = m3[(v * 7) & 15] * 0.25f + 1; m2[(v * 3) & 15] = 0.5f;
		for (int i = 0; i < 64; i++) { h = (h << 5 | h >> 27) ^ (copia[(h >> 7) & 1023] + i); copia[i + (v & 15) * 64] = h; }
	}
	return h;
}

/* ---- Partida ---- */

static FS_Archive archivo; static bool hay; static u32 cuenta; static bool guardada;
static bool escribir(void) {
	Handle f; u32 n = 0; bool ok = false;
	if (R_SUCCEEDED(FSUSER_OpenFile(&f, archivo, fsMakePath(PATH_ASCII, "/cuenta"), FS_OPEN_CREATE | FS_OPEN_WRITE, 0))) {
		FSFILE_SetSize(f, 4); ok = R_SUCCEEDED(FSFILE_Write(f, &n, 0, &cuenta, 4, FS_WRITE_FLUSH)) && n == 4; FSFILE_Close(f);
	}
	FSUSER_ControlArchive(archivo, ARCHIVE_ACTION_COMMIT_SAVE_DATA, NULL, 0, NULL, 0);
	return ok;
}
static void abrir_partida(void) {
	Handle f; u32 n = 0;
	if (R_FAILED(FSUSER_OpenArchive(&archivo, ARCHIVE_SAVEDATA, fsMakePath(PATH_EMPTY, "")))) {
		FSUSER_FormatSaveData(ARCHIVE_SAVEDATA, fsMakePath(PATH_EMPTY, ""), 512, 8, 8, 11, 11, false);
		FSUSER_OpenArchive(&archivo, ARCHIVE_SAVEDATA, fsMakePath(PATH_EMPTY, ""));
	}
	if (R_SUCCEEDED(FSUSER_OpenFile(&f, archivo, fsMakePath(PATH_ASCII, "/cuenta"), FS_OPEN_READ, 0))) {
		hay = R_SUCCEEDED(FSFILE_Read(f, &n, 0, &cuenta, 4)) && n == 4; FSFILE_Close(f);
	}
}

/* ---- Sonido ---- */

#define MUESTRAS 1024
static ndspWaveBuf ondas[2]; static s16 *muestras; static bool conSonido; static u32 fase;
static void rellenar(ndspWaveBuf *o, u32 frecuencia) {
	for (int i = 0; i < MUESTRAS; i++) { fase += (u32)(4294967296.0 / 32000 * frecuencia); o->data_pcm16[i] = fase >> 31 ? 6000 : -6000; }
	DSP_FlushDataCache(o->data_pcm16, MUESTRAS * 2); ndspChnWaveBufAdd(0, o);
}
static void sonido(void) {
	ndspUseComponent(componente, sizeof(componente), 0xFF, 0xFF);
	if (R_FAILED(ndspInit())) return;
	conSonido = true;
	ndspSetOutputMode(NDSP_OUTPUT_STEREO); ndspChnSetInterp(0, NDSP_INTERP_NONE); ndspChnSetRate(0, 32000); ndspChnSetFormat(0, NDSP_FORMAT_MONO_PCM16);
	float mezcla[12] = {0.8f, 0.8f}; ndspChnSetMix(0, mezcla);
	muestras = linearAlloc(MUESTRAS * 4);
	for (int i = 0; i < 2; i++) { memset(&ondas[i], 0, sizeof(ondas[i])); ondas[i].data_pcm16 = muestras + i * MUESTRAS; ondas[i].nsamples = MUESTRAS; rellenar(&ondas[i], 500); }
}

int main(void) {
	srvInit(); aptInit(); hidInit(); fsInit(); gfxInitDefault(); C3D_Init(C3D_DEFAULT_CMDBUF_SIZE * 4);
	arriba = C3D_RenderTargetCreate(240, 400, GPU_RB_RGBA8, GPU_RB_DEPTH24_STENCIL8); abajo = C3D_RenderTargetCreate(240, 320, GPU_RB_RGBA8, GPU_RB_DEPTH24_STENCIL8);
	u32 f = GX_TRANSFER_IN_FORMAT(GX_TRANSFER_FMT_RGBA8) | GX_TRANSFER_OUT_FORMAT(GX_TRANSFER_FMT_RGB8);
	C3D_RenderTargetSetOutput(arriba, GFX_TOP, GFX_LEFT, f); C3D_RenderTargetSetOutput(abajo, GFX_BOTTOM, GFX_LEFT, f);
	preparar(); abrir_partida(); sonido();
	const bool bien = cuentas(), habia = hay;
	static const u32 TECLAS[12] = {KEY_A, KEY_B, KEY_X, KEY_Y, KEY_L, KEY_R, KEY_START, KEY_SELECT, KEY_DUP, KEY_DDOWN, KEY_DLEFT, KEY_DRIGHT};
	u32 foto = 0, suma = 0;
	bool nueva = false; APT_CheckNew3DS(&nueva);
	while (aptMainLoop()) {
		hidScanInput();
		u32 t = hidKeysHeld(); circlePosition c; touchPosition toque; hidCircleRead(&c); hidTouchRead(&toque);
		if (hidKeysDown() & KEY_START) { cuenta++; guardada = escribir(); }
		if (conSonido) for (int i = 0; i < 2; i++) if (ondas[i].status == NDSP_WBUF_DONE) rellenar(&ondas[i], t & KEY_X ? 1000 : 500);
		suma += trabajo(config[2]);
		C3D_FrameBegin(C3D_FRAME_SYNCDRAW); usados = 0;
		C3D_RenderTargetClear(arriba, C3D_CLEAR_ALL, 0x203040FF, 0); C3D_FrameDrawOn(arriba); cubos(foto); modo_plano(400);
		cuadro(8, 8, 16, 16, 0.9f, 0x20C040FF); cuadro(8, 8, 16, 16, 0.4f, 0xE02020FF);
		cuadro(30, 8, 16, 16, 0.9f, bien ? 0x20C040FF : 0xE02020FF); cuadro(52, 8, 16, 16, 0.9f, guardada ? 0x20C040FF : 0x606060FF); cuadro(74, 8, 16, 16, 0.9f, conSonido ? 0x20C040FF : 0xE02020FF);
		C3D_RenderTargetClear(abajo, C3D_CLEAR_ALL, 0x403020FF, 0); C3D_FrameDrawOn(abajo); modo_plano(320);
		for (int i = 0; i < 12; i++) cuadro(8 + 26 * i, 8, 20, 20, 0.5f, t & TECLAS[i] ? 0xFFFFFFFF : 0x585858FF);
		cuadro(8, 40, 80, 80, 0.4f, 0x202020FF); cuadro(8 + 34 + c.dx * 34.f / 156, 40 + 34 - c.dy * 34.f / 156, 12, 12, 0.5f, 0xF0D020FF);
		// La segunda palanca y ZL y ZR de la New 3DS (v0.220.0): un recuadro azul si la consola lo es, con su cuadro naranja, y dos botones
		if (nueva) {
			circlePosition p; irrstCstickRead(&p);
			cuadro(200, 40, 80, 80, 0.4f, 0x203060FF); cuadro(200 + 34 + p.dx * 34.f / 156, 40 + 34 - p.dy * 34.f / 156, 12, 12, 0.5f, 0xF08020FF);
			cuadro(200, 126, 20, 20, 0.5f, t & KEY_ZL ? 0xFFFFFFFF : 0x585858FF); cuadro(226, 126, 20, 20, 0.5f, t & KEY_ZR ? 0xFFFFFFFF : 0x585858FF);
		}
		for (u32 i = 0; i < cuenta % 10; i++) cuadro(8 + 26 * i, 200, 18, 18, 0.5f, 0x20C0D0FF);
		cuadro(0, 232, 320, 8, 0.4f, habia ? 0x2060E0FF : 0x804010FF);
		if (t & KEY_TOUCH) cuadro(toque.px - 7, toque.py - 7, 14, 14, 0.8f, 0xE020C0FF);
		GSPGPU_FlushDataCache(planos, sizeof(Plano) * usados); C3D_FrameEnd(0);
		foto++;
	}
	return suma & 1;
}
