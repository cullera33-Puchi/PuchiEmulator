// Programa propio para lo que se deja de dibujar (v0.198.0): la escena de arriba, dos veces, una por ojo y en la misma imagen
// (OJO: 0, sin efecto 3D; 1, así; 2, cada ojo en su imagen; 3, los dos en una del doble de alto), y cada PAUSA imágenes se
// queda parado un rato con la última, que tiene que verse entera también con «Ahorrar batería». ESCENA elige qué se dibuja
// VARIANTE (v0.214.0): 1, borra la imagen siguiente nada más copiar la última y se para (cada 61 imágenes, en la que diga
// CUANDO; con PAUSA 0); 2, en la pausa enseña una captura de la última, como el fondo de un menú; 3 (v0.221.0), con OJO 0, la
// profundidad de arriba y una imagen de color con otro ancho comparten memoria, y cada una empieza con lo que dejó la otra
#include <3ds.h>
#include <citro3d.h>
#include <string.h>
#include <math.h>
#include "luz_shbin.h"
#ifndef ESCENA
#define ESCENA 1
#endif
#ifndef PAUSA
#define PAUSA 61
#endif
#ifndef VARIANTE
#define VARIANTE 0
#endif
#ifndef CUANDO
#define CUANDO 20
#endif
#ifndef CUBOS
#define CUBOS 1
#endif
typedef struct { float p[3], t[2], n[3]; } Vert;
static const float caras[6][3][3] = { // eje de la normal, u, v
  {{0,0,1},{1,0,0},{0,1,0}}, {{0,0,-1},{-1,0,0},{0,1,0}}, {{1,0,0},{0,0,-1},{0,1,0}},
  {{-1,0,0},{0,0,1},{0,1,0}}, {{0,1,0},{1,0,0},{0,0,-1}}, {{0,-1,0},{1,0,0},{0,0,1}} };
static Vert *cubo; static u16 *indices; static u8 *indices8;
static C3D_Tex tex[4]; static C3D_Tex texImagen;
static C3D_RenderTarget *arriba, *abajo, *fuera, *derecho; static float ojo; static bool borrada;
#ifndef OJO
#define OJO 1
#endif
static DVLB_s *dvlb; static shaderProgram_s prog; static int uProy, uModelo, uTinte;
static C3D_LightEnv luces; static C3D_Light luz[2]; static C3D_LightLut lut; static C3D_FogLut niebla;
static C3D_ProcTex proc; static C3D_ProcTexLut procMapa, procRuido; static C3D_ProcTexColorLut procColor;

static u32 morton(u32 x, u32 y) { u32 r = 0; for (int i = 0; i < 3; i++) r |= ((x >> i) & 1) << (2 * i) | ((y >> i) & 1) << (2 * i + 1); return r; }
static void pon(C3D_Tex *t, u32 x, u32 y, u32 r, u32 g, u32 b, u32 a) {
  u32 i = ((y >> 3) * (t->width >> 3) + (x >> 3)) * 64 + morton(x & 7, y & 7);
  if (t->fmt == GPU_RGBA8) ((u32 *)t->data)[i] = r << 24 | g << 16 | b << 8 | a;
  else if (t->fmt == GPU_RGB565) ((u16 *)t->data)[i] = (r >> 3) << 11 | (g >> 2) << 5 | b >> 3;
  else if (t->fmt == GPU_RGBA4) ((u16 *)t->data)[i] = (r >> 4) << 12 | (g >> 4) << 8 | (b >> 4) << 4 | a >> 4;
  else if (t->fmt == GPU_LA8) ((u16 *)t->data)[i] = r << 8 | a;
}
static void texturas(void) {
  static const GPU_TEXCOLOR f[4] = {GPU_RGBA8, GPU_RGB565, GPU_RGBA4, GPU_LA8};
  for (int k = 0; k < 4; k++) {
    C3D_TexInit(&tex[k], 64, 64, f[k]);
    for (u32 y = 0; y < 64; y++) for (u32 x = 0; x < 64; x++) {
      bool c = ((x >> 3) + (y >> 3)) & 1; bool borde = x < 3 || y < 3;
      if (k == 0) pon(&tex[k], x, y, borde ? 255 : c ? 240 : 60, borde ? 40 : c ? 230 : 90 + x * 2, borde ? 40 : c ? 210 : 200, 255);
      else pon(&tex[k], x, y, x * 4, y * 4, c ? 200 : 40, c ? 255 : 90);
    }
    GSPGPU_FlushDataCache(tex[k].data, tex[k].size);
    C3D_TexSetFilter(&tex[k], k & 1 ? GPU_NEAREST : GPU_LINEAR, k & 1 ? GPU_NEAREST : GPU_LINEAR);
    C3D_TexSetWrap(&tex[k], GPU_REPEAT, GPU_MIRRORED_REPEAT);
  }
}
static void geometria(void) {
  cubo = linearAlloc(sizeof(Vert) * 24); indices = linearAlloc(72); indices8 = linearAlloc(36);
  for (int c = 0; c < 6; c++) {
    for (int v = 0; v < 4; v++) {
      float a = v == 1 || v == 2 ? 1 : -1, b = v >= 2 ? 1 : -1; Vert *q = &cubo[c * 4 + v];
      for (int i = 0; i < 3; i++) { q->p[i] = caras[c][0][i] + a * caras[c][1][i] + b * caras[c][2][i]; q->n[i] = caras[c][0][i]; }
      q->t[0] = a > 0; q->t[1] = b > 0;
    }
    static const u8 o[6] = {0, 1, 2, 0, 2, 3};
    for (int i = 0; i < 6; i++) indices[c * 6 + i] = indices8[c * 6 + i] = c * 4 + o[i];
  }
}
static void combinador(bool conLuz) {
  C3D_TexEnv *e = C3D_GetTexEnv(0);
  C3D_TexEnvInit(e); C3D_TexEnvSrc(e, C3D_Both, GPU_TEXTURE0, conLuz ? GPU_FRAGMENT_PRIMARY_COLOR : GPU_PRIMARY_COLOR, 0); C3D_TexEnvFunc(e, C3D_Both, GPU_MODULATE);
  e = C3D_GetTexEnv(1); C3D_TexEnvInit(e);
  if (conLuz) { C3D_TexEnvSrc(e, C3D_RGB, GPU_PREVIOUS, GPU_FRAGMENT_SECONDARY_COLOR, 0); C3D_TexEnvFunc(e, C3D_RGB, GPU_ADD); }
}
static void pinta(const C3D_Mtx *m, float r, float g, float b, float a) {
  C3D_FVUnifMtx4x4(GPU_VERTEX_SHADER, uModelo, m); C3D_FVUnifSet(GPU_VERTEX_SHADER, uTinte, r, g, b, a);
  C3D_DrawElements(GPU_TRIANGLES, 36, C3D_UNSIGNED_SHORT, indices);
}
static u32 foto; static int textura;
static void escena(C3D_RenderTarget *t, float aspecto, bool pequena) {
  C3D_FrameDrawOn(t);
#if OJO == 3
  if (t == arriba) C3D_SetViewport(0, ojo != 0 ? 400 : 0, 240, 400);
#endif
  C3D_BindProgram(&prog);
  C3D_AttrInfo *at = C3D_GetAttrInfo(); AttrInfo_Init(at); AttrInfo_AddLoader(at, 0, GPU_FLOAT, 3); AttrInfo_AddLoader(at, 1, GPU_FLOAT, 2); AttrInfo_AddLoader(at, 2, GPU_FLOAT, 3);
  C3D_BufInfo *bu = C3D_GetBufInfo(); BufInfo_Init(bu); BufInfo_Add(bu, cubo, sizeof(Vert), 3, 0x210);
  C3D_Mtx p, m; if (pequena) Mtx_Persp(&p, C3D_AngleFromDegrees(50), aspecto, 0.5f, 60, false); else Mtx_PerspTilt(&p, C3D_AngleFromDegrees(50), aspecto, 0.5f, 60, false);
  C3D_FVUnifMtx4x4(GPU_VERTEX_SHADER, uProy, &p);
  C3D_DepthTest(true, GPU_GREATER, GPU_WRITE_ALL);
  C3D_CullFace(GPU_CULL_BACK_CCW);
  C3D_AlphaBlend(GPU_BLEND_ADD, GPU_BLEND_ADD, GPU_ONE, GPU_ZERO, GPU_ONE, GPU_ZERO);
  bool conLuz = ESCENA >= 1;
  C3D_LightEnvBind(conLuz ? &luces : NULL);
  combinador(conLuz);
  C3D_TexBind(0, ESCENA == 3 && !pequena ? &texImagen : &tex[textura]);
  if (ESCENA == 2) C3D_FogGasMode(GPU_FOG, GPU_PLAIN_DENSITY, false), C3D_FogColor(0x806040), C3D_FogLutBind(&niebla);
  float an = foto * 0.02f + ojo;
  for (int i = 0; i < CUBOS; i++) {
    Mtx_Identity(&m); Mtx_Translate(&m, CUBOS > 1 ? (i % 12) * 2.6f - 14.3f : 0, CUBOS > 1 ? (i / 12) * 2.6f - 7.f : 0, CUBOS > 1 ? -24 : -5, true); Mtx_RotateY(&m, an + i, true); Mtx_RotateX(&m, an * 0.7f + 0.5f, true);
    pinta(&m, 1, 1, 1, 1);
  }
  if (CUBOS == 1) { // otro que lo atraviesa y uno translúcido delante
    Mtx_Identity(&m); Mtx_Translate(&m, 1.4f, 0.4f, -5.5f, true); Mtx_RotateZ(&m, an, true); Mtx_Scale(&m, 0.7f, 1.6f, 0.7f); pinta(&m, 1, 0.5f, 0.4f, 1);
    C3D_AlphaBlend(GPU_BLEND_ADD, GPU_BLEND_ADD, GPU_SRC_ALPHA, GPU_ONE_MINUS_SRC_ALPHA, GPU_ONE, GPU_ZERO);
    C3D_LightEnvBind(NULL); combinador(false); C3D_TexBind(0, &tex[2]);
    Mtx_Identity(&m); Mtx_Translate(&m, -1.5f, -0.6f, -4.f, true); Mtx_RotateY(&m, -an, true); Mtx_Scale(&m, 0.6f, 0.6f, 0.6f); pinta(&m, 0.6f, 1, 0.7f, 0.6f);
    if (ESCENA == 4 || ESCENA == 5) { // estarcido: marca un cubo y pinta encima solo donde está
      C3D_StencilTest(true, GPU_ALWAYS, 0x5A, 0xFF, 0xFF); C3D_StencilOp(GPU_STENCIL_KEEP, GPU_STENCIL_KEEP, GPU_STENCIL_REPLACE);
      Mtx_Identity(&m); Mtx_Translate(&m, 0, 1.5f, -4.f, true); Mtx_Scale(&m, 0.5f, 0.3f, 0.3f); pinta(&m, 0.2f, 0.2f, 1, 1);
      C3D_StencilTest(true, GPU_EQUAL, 0x5A, 0xFF, 0x00); C3D_StencilOp(GPU_STENCIL_KEEP, GPU_STENCIL_KEEP, GPU_STENCIL_KEEP); C3D_DepthTest(false, GPU_ALWAYS, GPU_WRITE_COLOR);
      Mtx_Translate(&m, 1.f, 0, 0, true); pinta(&m, 1, 1, 0, 1);
      C3D_StencilTest(false, GPU_ALWAYS, 0, 0, 0);
    }
    if (ESCENA == 6) { // recorte con un plano y operación lógica
      C3D_ColorLogicOp(GPU_LOGICOP_XOR);
      Mtx_Identity(&m); Mtx_Translate(&m, 0, -1.4f, -4.f, true); Mtx_Scale(&m, 1.5f, 0.2f, 0.3f); pinta(&m, 1, 1, 1, 1);
    }
  }
  C3D_FogGasMode(GPU_NO_FOG, GPU_PLAIN_DENSITY, false);
}
#if VARIANTE == 3
static C3D_RenderTarget *otra; static u8 *bloque;
// MITAD: la otra, de 16 bits (1, RGB565; 2, RGB5A1; 3, RGBA4; v0.229.0)
#if MITAD == 1
#define COLOR_OTRA GPU_RB_RGB565
#define SALE_OTRA GX_TRANSFER_FMT_RGB565
#elif MITAD == 2
#define COLOR_OTRA GPU_RB_RGBA5551
#define SALE_OTRA GX_TRANSFER_FMT_RGB5A1
#elif MITAD == 3
#define COLOR_OTRA GPU_RB_RGBA4
#define SALE_OTRA GX_TRANSFER_FMT_RGBA4
#else
#define COLOR_OTRA GPU_RB_RGBA8
#define SALE_OTRA GX_TRANSFER_FMT_RGBA8
#endif
static void comparte(void) {
  // otra: 256 x 320 desde el principio; la profundidad de arriba, 240 x 400 desde 64 KB más allá
  bloque = vramAlloc(0x80000); otra = C3D_RenderTargetCreate(256, 320, COLOR_OTRA, GPU_RB_DEPTH24_STENCIL8);
  vramFree(otra->frameBuf.colorBuf); vramFree(arriba->frameBuf.depthBuf);
  otra->frameBuf.colorBuf = bloque; arriba->frameBuf.depthBuf = bloque + 0x10000;
  C3D_SyncMemoryFill((u32 *)bloque, 0x40C08020, (u32 *)(bloque + 0x80000), GX_FILL_TRIGGER | GX_FILL_32BIT_DEPTH, NULL, 0, NULL, 0);
}
static void con_lo_de_la_otra(void) {
  // Un tramo borrado en medio, para que haya de todo: dibujado, borrado y lo de la memoria
  C3D_FrameSplit(0); GX_MemoryFill((u32 *)(bloque + 0x58000), 0x7F301010u + foto * 0x01000000u, (u32 *)(bloque + 0x60000), GX_FILL_TRIGGER | GX_FILL_32BIT_DEPTH, NULL, 0, NULL, 0);
#ifdef MITAD
  C3D_RenderTargetClear(arriba, C3D_CLEAR_ALL, 0x203040FF, 0); // de 16 bits, la otra solo mira lo que dejó la profundidad
#else
  C3D_RenderTargetClear(otra, C3D_CLEAR_ALL, 0x305070FF, 0); escena(otra, 0.8f, true); // deja su color donde va la profundidad
  C3D_RenderTargetClear(arriba, C3D_CLEAR_COLOR, 0x203040FF, 0);
#endif
  escena(arriba, C3D_AspectRatioTop, false);
  C3D_Mtx m; C3D_LightEnvBind(NULL); combinador(false); C3D_TexBind(0, &tex[1]); // y el estarcido
  C3D_DepthTest(false, GPU_ALWAYS, GPU_WRITE_COLOR); C3D_StencilTest(true, GPU_GREATER, 0x60, 0xFF, 0x00); C3D_StencilOp(GPU_STENCIL_KEEP, GPU_STENCIL_KEEP, GPU_STENCIL_KEEP);
  Mtx_Identity(&m); Mtx_Translate(&m, 1.2f, -0.6f, -4.f, true); Mtx_Scale(&m, 1.5f, 1.1f, 0.3f); pinta(&m, 1, 1, 0.4f, 1);
  C3D_StencilTest(false, GPU_ALWAYS, 0, 0, 0);
  // Al revés: un cubo pequeño encima de lo que dejó la profundidad, mirado como color, y a la pantalla de abajo
  C3D_DepthTest(false, GPU_ALWAYS, GPU_WRITE_COLOR); C3D_FrameDrawOn(otra); C3D_TexBind(0, &tex[0]);
  Mtx_Identity(&m); Mtx_Translate(&m, -2.f, 1.f, -6.f, true); Mtx_RotateY(&m, foto * 0.03f, true); Mtx_Scale(&m, 0.4f, 0.4f, 0.4f); pinta(&m, 1, 1, 1, 1);
  C3D_SyncDisplayTransfer((u32 *)bloque, GX_BUFFER_DIM(256, 320), (u32 *)gfxGetFramebuffer(GFX_BOTTOM, GFX_LEFT, NULL, NULL), GX_BUFFER_DIM(240, 320),
    GX_TRANSFER_IN_FORMAT(SALE_OTRA) | GX_TRANSFER_OUT_FORMAT(GX_TRANSFER_FMT_RGB8) | GX_TRANSFER_OUT_TILED(0));
}
#endif
int main(void) {
  srvInit(); aptInit(); hidInit(); gfxInitDefault();
  C3D_Init(C3D_DEFAULT_CMDBUF_SIZE * 2);
  GPU_DEPTHBUF prof = ESCENA == 5 ? GPU_RB_DEPTH16 : ESCENA == 2 ? GPU_RB_DEPTH24 : GPU_RB_DEPTH24_STENCIL8;
  arriba = C3D_RenderTargetCreate(240, OJO == 3 ? 800 : 400, ESCENA == 5 ? GPU_RB_RGB565 : GPU_RB_RGBA8, prof);
  abajo = C3D_RenderTargetCreate(240, 320, GPU_RB_RGBA8, GPU_RB_DEPTH24_STENCIL8);
  u32 f = GX_TRANSFER_IN_FORMAT(ESCENA == 5 ? GX_TRANSFER_FMT_RGB565 : GX_TRANSFER_FMT_RGBA8) | GX_TRANSFER_OUT_FORMAT(GX_TRANSFER_FMT_RGB8);
#ifdef COMUN
  abajo->frameBuf.depthBuf = arriba->frameBuf.depthBuf;
#if COMUN > 1
  abajo->frameBuf.colorBuf = arriba->frameBuf.colorBuf;
#endif
#endif
  gfxSet3D(OJO > 0);
#if OJO != 1 && OJO != 3
  C3D_RenderTargetSetOutput(arriba, GFX_TOP, GFX_LEFT, f);
#endif
#if OJO == 2
  derecho = C3D_RenderTargetCreate(240, 400, GPU_RB_RGBA8, prof);
  C3D_RenderTargetSetOutput(derecho, GFX_TOP, GFX_RIGHT, f);
#endif
#if VARIANTE != 3
  C3D_RenderTargetSetOutput(abajo, GFX_BOTTOM, GFX_LEFT, GX_TRANSFER_IN_FORMAT(GX_TRANSFER_FMT_RGBA8) | GX_TRANSFER_OUT_FORMAT(GX_TRANSFER_FMT_RGB8));
#else
  comparte();
#endif
  C3D_TexInitVRAM(&texImagen, 128, 128, GPU_RGBA8); fuera = C3D_RenderTargetCreateFromTex(&texImagen, GPU_TEXFACE_2D, 0, GPU_RB_DEPTH16);
  dvlb = DVLB_ParseFile((u32 *)luz_shbin, luz_shbin_size); shaderProgramInit(&prog); shaderProgramSetVsh(&prog, &dvlb->DVLE[0]);
  uProy = shaderInstanceGetUniformLocation(prog.vertexShader, "proy"); uModelo = shaderInstanceGetUniformLocation(prog.vertexShader, "modelo"); uTinte = shaderInstanceGetUniformLocation(prog.vertexShader, "tinte");
  texturas(); geometria();
  C3D_LightEnvInit(&luces);
  static const C3D_Material mat = {{0.15f, 0.15f, 0.2f}, {0.7f, 0.7f, 0.7f}, {0.6f, 0.6f, 0.5f}, {0, 0, 0}, {0, 0, 0}};
  C3D_LightEnvMaterial(&luces, &mat); LightLut_Phong(&lut, 20); C3D_LightEnvLut(&luces, GPU_LUT_D0, GPU_LUTINPUT_LN, false, &lut);
  for (int i = 0; i < 2; i++) { C3D_FVec p = FVec4_New(i ? 4 : -3, i ? -2 : 3, i ? -2 : 0, 1); C3D_LightInit(&luz[i], &luces); C3D_LightColor(&luz[i], i ? 0.2f : 1, i ? 0.3f : 0.9f, i ? 1 : 0.8f); C3D_LightPosition(&luz[i], &p); }
  FogLut_Exp(&niebla, 0.12f, 1.5f, 0.5f, 60);
  bool una = false;
  while (aptMainLoop()) {
    hidScanInput(); u32 k = hidKeysDown(); if (k & KEY_A) textura = (textura + 1) & 3;
    if (k & KEY_X) una = true;
#if PAUSA
    // De cada 97 imágenes, 20 refrescos sin dibujar nada
    static int parado; if (foto % PAUSA == PAUSA - 1 && parado < 20) {
#if VARIANTE == 2
      // La captura de la última imagen, a una memoria aparte, y a la pantalla desde ahí
      if (!parado) { static u32 *copia; if (!copia) copia = vramAlloc(240 * 400 * 4);
        C3D_SyncTextureCopy((u32 *)arriba->frameBuf.colorBuf, GX_BUFFER_DIM(0, 0), copia, GX_BUFFER_DIM(0, 0), 240 * 400 * 4, 8);
        C3D_SyncDisplayTransfer(copia, GX_BUFFER_DIM(240, 400), (u32 *)gfxGetFramebuffer(GFX_TOP, GFX_LEFT, NULL, NULL), GX_BUFFER_DIM(240, 400), f);
        gfxScreenSwapBuffers(GFX_TOP, false); }
#endif
      parado++; gspWaitForVBlank(); continue; } parado = 0;
#endif
    C3D_FrameBegin(C3D_FRAME_SYNCDRAW);
#if OJO == 1 || OJO == 3
    if (foto) gfxScreenSwapBuffers(GFX_TOP, true); // la anterior, ya acabada
#endif
    if (ESCENA == 3) { C3D_RenderTargetClear(fuera, C3D_CLEAR_ALL, 0x304060FF, 0); escena(fuera, 1, true); }
#if VARIANTE == 3
    con_lo_de_la_otra(); C3D_FrameEnd(0); gfxScreenSwapBuffers(GFX_BOTTOM, false); foto++; continue;
#endif
#if VARIANTE == 1
    if (!borrada)
#endif
    C3D_RenderTargetClear(arriba, C3D_CLEAR_ALL, ESCENA == 5 ? 0x31C6 : 0x203040FF, 0);
    borrada = false; escena(arriba, C3D_AspectRatioTop, false);
#if OJO == 1
    // Los dos ojos en la misma imagen, uno detrás de otro
    #define COPIA(l) C3D_SyncDisplayTransfer((u32 *)arriba->frameBuf.colorBuf, GX_BUFFER_DIM(240, 400), (u32 *)gfxGetFramebuffer(GFX_TOP, l, NULL, NULL), GX_BUFFER_DIM(240, 400), f)
    COPIA(GFX_LEFT);
    ojo = 0.7f; C3D_RenderTargetClear(arriba, C3D_CLEAR_ALL, 0x902020FF, 0); escena(arriba, C3D_AspectRatioTop, false); ojo = 0;
    COPIA(GFX_RIGHT);
#elif OJO == 3
    // Los dos en una imagen del doble de alto
    #define COPIA(k, l) C3D_SyncDisplayTransfer((u32 *)((u8 *)arriba->frameBuf.colorBuf + 240 * 400 * 4 * (k)), GX_BUFFER_DIM(240, 400), (u32 *)gfxGetFramebuffer(GFX_TOP, l, NULL, NULL), GX_BUFFER_DIM(240, 400), f)
    ojo = 0.7f; escena(arriba, C3D_AspectRatioTop, false); ojo = 0;
    COPIA(1, GFX_LEFT); COPIA(0, GFX_RIGHT);
#elif OJO == 2
    ojo = 0.7f; C3D_RenderTargetClear(derecho, C3D_CLEAR_ALL, 0x902020FF, 0); escena(derecho, C3D_AspectRatioTop, false); ojo = 0;
#endif
#ifdef LENTA
    if (foto % LENTA == 0)
#endif
    { C3D_RenderTargetClear(abajo, C3D_CLEAR_ALL, 0x403020FF, 0); escena(abajo, C3D_AspectRatioBot, false); }
    C3D_FrameEnd(0);
#if VARIANTE == 1
    if (foto % 61 == CUANDO) { // la siguiente, borrada ya, y un parón
      C3D_SyncMemoryFill((u32 *)arriba->frameBuf.colorBuf, 0x203040FF, (u32 *)arriba->frameBuf.colorBuf + 240 * 400, GX_FILL_TRIGGER | GX_FILL_32BIT_DEPTH, (u32 *)arriba->frameBuf.depthBuf, 0, (u32 *)arriba->frameBuf.depthBuf + 240 * 400, GX_FILL_TRIGGER | GX_FILL_32BIT_DEPTH);
      for (int i = 0; i < 3; i++) gspWaitForVBlank();
      borrada = true; }
#endif
    foto++;
  }
  return 0;
}
