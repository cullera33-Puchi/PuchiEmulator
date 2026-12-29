/*
 * Programa del disco de prueba de GameCube de PuchiEmulator.
 * Escrito desde cero (sin libogc, sin el SDK, sin código de Nintendo): habla directamente con
 * el hardware según su documentación pública (YAGCD) y según cómo lo emula Dolphin.
 *
 * Qué hace en cada campo de vídeo (unos 59,94 por segundo, NTSC 480i):
 *   - lee el mando 1 por la SI;
 *   - dibuja con la GPU por la FIFO (tubería de escritura agrupada, registros BP, CP y XF):
 *     cuadrados de colores, un degradado por vértice, un cuadrado con una textura leída del
 *     disco, indicadores de los botones, las palancas y los gatillos, y el contador en bits;
 *   - copia el EFB al XFB (y lo borra para el siguiente) y lo enseña por la VI;
 *   - suena un tono por DMA de sonido (500 Hz; 1000 Hz con A pulsado);
 *   - con Start, guarda un contador en la tarjeta de memoria de la ranura A (un fichero propio
 *     del sistema de ficheros de la tarjeta) y, al arrancar, lo lee;
 *   - deja su estado en la RAM, en 0x80002000 (ver el README).
 * El modo de carga (config.bin del disco o Z pulsado al arrancar) dibuja muchos triángulos y
 * hace trabajo de procesador en cada campo, para medir el rendimiento.
 */
#include <stdint.h>
#include "hw.h"
#include "tono.h" /* generado por generar.py: tono_bajo y tono_alto */

#ifndef SUMA_TEXTURA
#error "generar.py define SUMA_TEXTURA"
#endif

/* ------------------------------------------------------------------------------------------
 * Mapa de memoria (físicas) y estado en la RAM
 * ---------------------------------------------------------------------------------------- */
#define FIFO_FIS 0x00300000u
#define FIFO_TAM 0x00100000u
#define XFB0_FIS 0x00400000u
#define XFB1_FIS 0x00500000u
#define ANCHO 640
#define ALTO 480

/* Bloque de estado en 0x80002000, palabras de 32 bits (big endian) */
#define ESTADO ((volatile uint32_t *)0x80002000)
enum {
    E_FIRMA_BLOQUE = 0,  /* 0x00 'PGC1' */
    E_VERSION,           /* 0x04 1 */
    E_FOTOGRAMAS,        /* 0x08 fotogramas dibujados */
    E_MODO,              /* 0x0C 0 normal, 1 carga */
    E_MANDO_H,           /* 0x10 SI C0INBUFH tal cual */
    E_MANDO_L,           /* 0x14 SI C0INBUFL tal cual */
    E_TARJETA,           /* 0x18 0 sin tarjeta, 1 sin datos, 2 con datos, 3 sin formato */
    E_TARJETA_ARRANQUE,  /* 0x1C contador leído al arrancar */
    E_TARJETA_ACTUAL,    /* 0x20 contador actual */
    E_GUARDADOS,         /* 0x24 guardados bien en esta sesión */
    E_DISCO,             /* 0x28 bits: 1 FST, 2 textura bien, 4 config.bin */
    E_TONO,              /* 0x2C Hz del tono que suena */
    E_TRIANGULOS,        /* 0x30 triángulos de carga por fotograma */
    E_SUMA_CPU,          /* 0x34 resultado del trabajo de procesador */
    E_TARJETA_ID,        /* 0x38 identificador de la tarjeta (megabits) */
    E_CAMPOS,            /* 0x3C campos de vídeo vistos */
    E_FIRMA,             /* 0x40 FNV-1a del estado visible (ver firma()) */
    E_XFB,               /* 0x44 XFB que se enseña (física) */
    E_ESPERAS_VI,        /* 0x48 veces que la VI no avisó a tiempo */
    E_TB_CPU,            /* 0x4C base de tiempos del trabajo de procesador (último fotograma) */
    E_TB_GPU,            /* 0x50 base de tiempos desde el final de la FIFO hasta el testigo */
    E_ERRORES,           /* 0x54 bits: 1 GPU sin testigo, 2 disco, 4 tarjeta al guardar */
#ifdef CAMBIA_CODIGO
    E_CAMBIO,            /* 0x58 lo que devuelve valor_cambiable() (prueba-gc-cambia.iso: 0x2222) */
#endif
    E_ULTIMO
};

/* ------------------------------------------------------------------------------------------
 * Código que el programa cambia al arrancar (prueba-gc-cambia.iso, compilado con CAMBIA_CODIGO)
 *
 * Algunos juegos retocan su propio código al arrancar: el ejecutable que queda en la memoria ya no
 * es el del disco. En la variante, el programa cambia la instrucción «li r3,0x1111» de
 * valor_cambiable() por «li r3,0x2222» antes de nada, y cada fotograma pinta un cuadro verde si
 * la función devuelve 0x2222 y rojo si no. La app tiene que traducir el código tal como queda en
 * la memoria: si tradujera el del disco, el cuadro se volvería rojo.
 * ---------------------------------------------------------------------------------------- */
#ifdef CAMBIA_CODIGO
__attribute__((noipa)) uint32_t valor_cambiable(void)
{
    return 0x1111;
}

static void cambiar_codigo(void)
{
    volatile uint32_t *p = (volatile uint32_t *)(uintptr_t)valor_cambiable;
    for (int i = 0; i < 4; i++)
        if (p[i] == 0x38601111u) { /* li r3,0x1111 */
            p[i] = 0x38602222u;    /* li r3,0x2222 */
            __asm__ volatile("dcbst 0,%0\n\tsync\n\ticbi 0,%0\n\tisync" : : "r"(p + i) : "memory");
            return;
        }
}
#endif

/* ------------------------------------------------------------------------------------------
 * La primera copia de la imagen, encima de la cola de órdenes (prueba-gc-cola.iso, compilado con PISA_COLA): el fondo sale en su color
 * si las órdenes que ya estaban en la cola se leen, y en rojo si la copia las borra antes, como en Resident Evil (v0.181.0).
 *
 * La caché de los 4 GB de direcciones (prueba-gc-cache.iso, compilado con VACIA_CACHE)
 *
 * Hay juegos que al arrancar vacían la caché de todas las direcciones, con memoria o sin ella: 130
 * millones de vueltas de tres instrucciones. De una en una, la app se quedaba varios segundos en negro
 * (Super Mario Sunshine, v0.171.0). Al acabar, un cuadro verde si el bucle ha llegado justo al final.
 * ---------------------------------------------------------------------------------------- */
#ifdef VACIA_CACHE
static int vaciado;

static __attribute__((noinline)) uint32_t vaciar(uint32_t dir, uint32_t lineas)
{
    __asm__ volatile("mtctr %1\n1:\tdcbf 0,%0\n\taddi %0,%0,32\n\tbdnz 1b\n\tsync" : "+b"(dir) : "r"(lineas) : "ctr", "memory");
    return dir;
}

static void vaciar_direcciones(void)
{
    vaciado = vaciar(0, 0x80000000u / 32) == 0x80000000u && vaciar(0x83000000u, 0x7D000000u / 32) == 0;
}
#endif

/* ------------------------------------------------------------------------------------------
 * Utilidades
 * ---------------------------------------------------------------------------------------- */
void *memset(void *d, int c, uint32_t n)
{
    uint8_t *p = d;
    while (n--)
        *p++ = (uint8_t)c;
    return d;
}

void *memcpy(void *d, const void *s, uint32_t n)
{
    uint8_t *p = d;
    const uint8_t *q = s;
    while (n--)
        *p++ = *q++;
    return d;
}

static int iguales(const void *a, const void *b, uint32_t n)
{
    const uint8_t *p = a, *q = b;
    while (n--)
        if (*p++ != *q++)
            return 0;
    return 1;
}

static uint32_t fnv1a(uint32_t h, const void *datos, uint32_t n)
{
    const uint8_t *p = datos;
    while (n--) {
        h ^= *p++;
        h *= 16777619u;
    }
    return h;
}
#define FNV_INICIO 2166136261u

static uint16_t leer16(const uint8_t *p) { return (uint16_t)((p[0] << 8) | p[1]); }
static uint32_t leer32(const uint8_t *p)
{
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3];
}
static void poner16(uint8_t *p, uint16_t v)
{
    p[0] = (uint8_t)(v >> 8);
    p[1] = (uint8_t)v;
}
static void poner32(uint8_t *p, uint32_t v)
{
    p[0] = (uint8_t)(v >> 24);
    p[1] = (uint8_t)(v >> 16);
    p[2] = (uint8_t)(v >> 8);
    p[3] = (uint8_t)v;
}

static int espera_pasada(uint32_t inicio, uint32_t ms) { return base_tiempo() - inicio > ms * TICS_MS; }

/* ------------------------------------------------------------------------------------------
 * GPU: FIFO y registros
 * ---------------------------------------------------------------------------------------- */
union flotante {
    float f;
    uint32_t u;
};

static void bp(uint32_t reg, uint32_t valor)
{
    GX_U8(0x61);
    GX_U32((reg << 24) | (valor & 0xFFFFFF));
}

static void cp(uint32_t reg, uint32_t valor)
{
    GX_U8(0x08);
    GX_U8(reg);
    GX_U32(valor);
}

static void xf(uint32_t dir, uint32_t valor)
{
    GX_U8(0x10);
    GX_U32(dir);
    GX_U32(valor);
}

static void xf_flotantes(uint32_t dir, uint32_t n, const float *v)
{
    union flotante f;
    GX_U8(0x10);
    GX_U32(((n - 1) << 16) | dir);
    for (uint32_t i = 0; i < n; i++) {
        f.f = v[i];
        GX_U32(f.u);
    }
}

static void fifo_iniciar(void)
{
    const uint32_t base = FIFO_FIS, fin = FIFO_FIS + FIFO_TAM;
    R16(CP_CONTROL) = 0;
    R16(CP_BORRAR) = 3;
    R32(PI_FIFO_BASE) = base;
    R32(PI_FIFO_FIN) = fin;
    R32(PI_FIFO_ESCR) = base;
    R16(CP_BASE_L) = (uint16_t)base;
    R16(CP_BASE_H) = (uint16_t)(base >> 16);
    /* El CP lee hasta su fin incluido: el último trozo de 32 bytes empieza en fin - 32 */
    R16(CP_FIN_L) = (uint16_t)(fin - 32);
    R16(CP_FIN_H) = (uint16_t)((fin - 32) >> 16);
    R16(CP_ALTA_L) = (uint16_t)(FIFO_TAM - 16384);
    R16(CP_ALTA_H) = (uint16_t)((FIFO_TAM - 16384) >> 16);
    R16(CP_BAJA_L) = (uint16_t)(FIFO_TAM / 2);
    R16(CP_BAJA_H) = (uint16_t)((FIFO_TAM / 2) >> 16);
    R16(CP_DIST_L) = 0;
    R16(CP_DIST_H) = 0;
    R16(CP_ESCR_L) = (uint16_t)base;
    R16(CP_ESCR_H) = (uint16_t)(base >> 16);
    R16(CP_LECT_L) = (uint16_t)base;
    R16(CP_LECT_H) = (uint16_t)(base >> 16);
    sincronizar();
    R16(CP_CONTROL) = CP_CTRL_LEER | CP_CTRL_ENLAZAR;
}

/* Saca de la tubería lo que quede (trozos de 32 bytes) con órdenes vacías (NOP) */
static void fifo_vaciar(void)
{
    for (int i = 0; i < 8; i++)
        GX_U32(0);
    sincronizar();
}

/* Formato de vértice (VAT 0): posición XY s16, color RGBA8, coordenadas de textura ST s16 con 8
 * bits de fracción (256 = 1,0). Todo directo (sin índices). */
#define VAT_A ((0u << 0) | (3u << 1) | (0u << 4) | (1u << 13) | (5u << 14) | (1u << 21) | \
               (3u << 22) | (8u << 25) | (1u << 30))
#define VAT_B 0x80000000u /* VCacheEnhance */
#define VCD_BAJO ((1u << 9) | (1u << 13)) /* posición y color 0 directos */
#define VCD_ALTO (1u << 0)                /* textura 0 directa */

/* Registros BP */
#define BP_MODO_GEN 0x00
#define BP_TIJERA_ARRIBA 0x20
#define BP_TIJERA_ABAJO 0x21
#define BP_ORDEN_TEV0 0x28
#define BP_ESCALA_S0 0x30
#define BP_ESCALA_T0 0x31
#define BP_MODO_Z 0x40
#define BP_MEZCLA 0x41
#define BP_CONTROL_PE 0x43
#define BP_MASCARA_CAMPO 0x44
#define BP_TESTIGO 0x47
#define BP_COPIA_ORIGEN 0x49
#define BP_COPIA_TAMANO 0x4A
#define BP_COPIA_DESTINO 0x4B
#define BP_COPIA_PASO 0x4D
#define BP_COPIA_ESCALA_Y 0x4E
#define BP_BORRADO_AR 0x4F
#define BP_BORRADO_GB 0x50
#define BP_BORRADO_Z 0x51
#define BP_COPIA 0x52
#define BP_FILTRO0 0x53
#define BP_FILTRO1 0x54
#define BP_TIJERA_DESPL 0x59
#define BP_TEX_MODO0 0x80
#define BP_TEX_MODO1 0x84
#define BP_TEX_IMAGEN0 0x88
#define BP_TEX_IMAGEN1 0x8C
#define BP_TEX_IMAGEN2 0x90
#define BP_TEX_IMAGEN3 0x94
#define BP_TEV_COLOR0 0xC0
#define BP_TEV_ALFA0 0xC1
#define BP_PRUEBA_ALFA 0xF3
#define BP_KSEL0 0xF6

/* Combinadores del TEV: d + ((1 - c) * a + c * b), sin desplazamiento, escala 1, con límite */
#define TEV_COLOR(a, b, c, d) (((d) << 0) | ((c) << 4) | ((b) << 8) | ((a) << 12) | (1u << 19))
#define TEV_ALFA(a, b, c, d) (((d) << 4) | ((c) << 7) | ((b) << 10) | ((a) << 13) | (1u << 19))
#define CC_TEXC 8
#define CC_RASC 10
#define CC_CERO 15
#define CA_TEXA 4
#define CA_RASA 5
#define CA_CERO 7

static const float matriz_identidad[12] = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0};

static void gx_iniciar(void)
{
    /* Vértices */
    cp(0x30, 0 | (60u << 6) | (60u << 12) | (60u << 18) | (60u << 24)); /* índices de matriz A */
    cp(0x40, 60u | (60u << 6) | (60u << 12) | (60u << 18));             /* índices de matriz B */
    cp(0x50, VCD_BAJO);
    cp(0x60, VCD_ALTO);
    cp(0x70, VAT_A);
    cp(0x80, VAT_B);
    cp(0x90, 0);
    /* VAT 1: lo mismo con la posición XYZ (para la prueba de profundidad) */
    cp(0x71, VAT_A | 1u);
    cp(0x81, VAT_B);
    cp(0x91, 0);

    /* Transformación: matriz de posición 0 identidad, matriz de textura 60 identidad */
    xf_flotantes(0x000, 12, matriz_identidad);
    xf_flotantes(0x0F0, 12, matriz_identidad);
    xf(0x1018, 0 | (60u << 6) | (60u << 12) | (60u << 18) | (60u << 24));
    xf(0x1019, 60u | (60u << 6) | (60u << 12) | (60u << 18));
    xf(0x1008, 1u | (1u << 4)); /* un color y una textura de entrada */
    xf(0x1009, 1);              /* un canal de color */
    xf(0x100A, 0x000000FF);     /* ambiente */
    xf(0x100C, 0xFFFFFFFF);     /* material */
    xf(0x100E, 1);              /* color 0 del vértice, sin luces */
    xf(0x1010, 1);              /* alfa 0 del vértice, sin luces */
    xf(0x1012, 0);              /* sin segunda transformación de textura */
    xf(0x1040, 5u << 7);        /* textura 0: ST de la coordenada 0 */
    xf(0x1050, 61);
    xf(0x103F, 0);

    /* Proyección ortográfica: x' = 2x/640 - 1, y' = 1 - 2y/480, z' = -0,5 */
    {
        const float proy[6] = {2.0f / ANCHO, -1.0f, -2.0f / ALTO, 1.0f, 0.0f, -0.5f};
        xf_flotantes(0x1020, 6, proy);
        xf(0x1026, 1); /* ortográfica */
    }
    /* Ventana: 640 x 480 desde (0, 0) */
    {
        const float vista[6] = {ANCHO / 2.0f, -ALTO / 2.0f, 16777215.0f,
                                342.0f + ANCHO / 2.0f, 342.0f + ALTO / 2.0f, 16777215.0f};
        xf_flotantes(0x101A, 6, vista);
    }

    /* Rasterización y TEV */
    bp(BP_MODO_GEN, (1u << 4)); /* sin texturas, un canal, una etapa, sin descarte */
    bp(BP_TIJERA_ARRIBA, 342u | (342u << 12));
    bp(BP_TIJERA_ABAJO, (342u + ALTO - 1) | ((342u + ANCHO - 1) << 12));
    bp(BP_TIJERA_DESPL, 171u | (171u << 10));
    bp(BP_MASCARA_CAMPO, 3);
    bp(BP_CONTROL_PE, 0);           /* RGB8 y Z24 */
    bp(BP_MODO_Z, 0);               /* sin prueba ni escritura de Z */
    bp(BP_MEZCLA, (1u << 3) | (1u << 4)); /* escribe color y alfa, sin mezcla */
    bp(BP_PRUEBA_ALFA, (7u << 16) | (7u << 19)); /* siempre pasa */
    for (int i = 0; i < 8; i += 2) {       /* tablas de cambio de canales: identidad */
        bp(BP_KSEL0 + i, 0 | (1u << 2));
        bp(BP_KSEL0 + i + 1, 2 | (3u << 2));
    }
    bp(BP_ESCALA_S0, 15); /* textura de 16 x 16 */
    bp(BP_ESCALA_T0, 15);
    bp(BP_TEX_MODO0, 0);  /* sin repetir, filtro más cercano */
    bp(BP_TEX_MODO1, 0);
    bp(BP_TEX_IMAGEN0, 15u | (15u << 10) | (4u << 20)); /* 16 x 16, RGB565 */
    bp(BP_TEX_IMAGEN1, 0 | (3u << 15) | (3u << 18));
    bp(BP_TEX_IMAGEN2, 0x4000 | (3u << 15) | (3u << 18));

    /* Copia del EFB: filtro vertical neutro, escala 1 */
    bp(BP_FILTRO0, (21u << 12) | (22u << 18));
    bp(BP_FILTRO1, 21u);
    bp(BP_COPIA_ORIGEN, 0);
    bp(BP_COPIA_TAMANO, (ANCHO - 1) | ((ALTO - 1) << 10));
    bp(BP_COPIA_PASO, ANCHO * 2 / 32);
    bp(BP_COPIA_ESCALA_Y, 0x100);
}

/* Etapa del TEV: solo el color de los vértices, o solo la textura */
static void tev_color(void)
{
    bp(BP_MODO_GEN, (1u << 4));
    xf(0x103F, 0);
    bp(BP_ORDEN_TEV0, 0 | (0 << 3) | (0 << 6) | (0 << 7) | (7u << 19));
    bp(BP_TEV_COLOR0, TEV_COLOR(CC_CERO, CC_CERO, CC_CERO, CC_RASC));
    bp(BP_TEV_ALFA0, TEV_ALFA(CA_CERO, CA_CERO, CA_CERO, CA_RASA));
}

static void tev_textura(uint32_t textura_fis)
{
    bp(BP_TEX_IMAGEN3, textura_fis >> 5);
    bp(BP_MODO_GEN, 1u | (1u << 4));
    xf(0x103F, 1);
    bp(BP_ORDEN_TEV0, 0 | (0 << 3) | (1u << 6) | (0 << 7) | (7u << 19));
    bp(BP_TEV_COLOR0, TEV_COLOR(CC_CERO, CC_CERO, CC_CERO, CC_TEXC));
    bp(BP_TEV_ALFA0, TEV_ALFA(CA_CERO, CA_CERO, CA_CERO, CA_TEXA));
}

static inline void vertice(int x, int y, uint32_t rgba, int s, int t)
{
    GX_U16(x);
    GX_U16(y);
    GX_U32(rgba);
    GX_U16(s);
    GX_U16(t);
}

#define RGB(r, g, b) (((uint32_t)(r) << 24) | ((uint32_t)(g) << 16) | ((uint32_t)(b) << 8) | 0xFF)

/* Cuadrado de color liso (x, y: esquina de arriba a la izquierda) */
static void cuadro(int x, int y, int an, int al, uint32_t c)
{
    GX_U8(0x80); /* cuadriláteros, VAT 0 */
    GX_U16(4);
    vertice(x, y, c, 0, 0);
    vertice(x + an, y, c, 256, 0);
    vertice(x + an, y + al, c, 256, 256);
    vertice(x, y + al, c, 0, 256);
}

/* Cuadrado de color liso a la profundidad z (VAT 1, posición XYZ) */
static void cuadro_z(int x, int y, int an, int al, int z, uint32_t c)
{
    GX_U8(0x81); /* cuadriláteros, VAT 1 */
    GX_U16(4);
    const int xs[4] = {x, x + an, x + an, x};
    const int ys[4] = {y, y, y + al, y + al};
    for (int i = 0; i < 4; i++) {
        GX_U16(xs[i]);
        GX_U16(ys[i]);
        GX_U16(z);
        GX_U32(c);
        GX_U16(0);
        GX_U16(0);
    }
}

/* Proyección ortográfica de la pantalla, con z' = zz·z − 0,5 */
static void proyeccion(float zz)
{
    const float proy[6] = {2.0f / ANCHO, -1.0f, -2.0f / ALTO, 1.0f, zz, -0.5f};
    xf_flotantes(0x1020, 6, proy);
    xf(0x1026, 1); /* ortográfica */
}

/* Prueba de profundidad (v0.81.10): un cuadrado verde cercano y, encima, uno rojo lejano, con la prueba
 * «menor o igual» y escritura de Z. Bien hecho, se ve verde; con la profundidad al revés, rojo. */
static void profundidad(int x, int y, int an, int al, uint32_t cerca, uint32_t lejos)
{
    proyeccion(-1.0f / 1000.0f);
    bp(BP_MODO_Z, 1u | (3u << 1) | (1u << 4));
    cuadro_z(x, y, an, al, 200, cerca);  /* z' = -0,7 */
    cuadro_z(x, y, an, al, -200, lejos); /* z' = -0,3 */
    bp(BP_MODO_Z, 0);
    proyeccion(0.0f);
}

/* Copia del EFB leída como textura con paleta (v0.81.19). Twilight Princess dibuja el mapa en el EFB, lo
 * copia a una textura de 8 bits y la pinta como C8, con paleta. Aquí: un cuadrado de 16 x 16 con rojo = 1
 * (el índice 1), copiado a la RAM como R8 (I8) y leído como C8 con una paleta en la que el 1 es verde y el
 * resto rojo. Bien hecho, verde; si la copia no pasa por la paleta, la textura se lee de la RAM (a cero,
 * con las copias solo en texturas) y sale el índice 0, rojo. */
#define BP_CARGA_TLUT0 0x64
#define BP_CARGA_TLUT1 0x65
#define BP_TEX_TLUT0 0x98
#define TLUT_TMEM 0x200 /* en unidades de 512 bytes */
static uint8_t copia_c8[16 * 16] __attribute__((aligned(32)));
static uint16_t paleta_c8[256] __attribute__((aligned(32)));

static void copia_con_paleta(int x, int y, int an, int al)
{
    if (paleta_c8[0] == 0) {
        for (int i = 0; i < 256; i++)
            paleta_c8[i] = i == 1 ? 0x07E0 : 0xF800; /* RGB565: verde el 1, rojo el resto */
        vaciar_cache(paleta_c8, sizeof(paleta_c8));
    }
    tev_color();
    cuadro(x, y, 16, 16, RGB(1, 0, 0));
    /* Copia a la textura: origen, tamaño, destino y paso (dos bloques de 8 x 4 de 32 bytes por fila) */
    bp(BP_COPIA_ORIGEN, (uint32_t)x | ((uint32_t)y << 10));
    bp(BP_COPIA_TAMANO, 15u | (15u << 10));
    bp(BP_COPIA_DESTINO, FISICA(copia_c8) >> 5);
    bp(BP_COPIA_PASO, 2);
    bp(BP_COPIA, 3u | (1u << 3)); /* recorta, formato R8 (el 8: campo 1), a una textura, sin borrar */
    /* Lo de siempre para la copia al XFB */
    bp(BP_COPIA_ORIGEN, 0);
    bp(BP_COPIA_TAMANO, (ANCHO - 1) | ((ALTO - 1) << 10));
    bp(BP_COPIA_PASO, ANCHO * 2 / 32);
    /* La paleta a la TMEM (16 líneas de 32 bytes: 256 entradas) y la textura C8 de 16 x 16 con ella */
    bp(BP_CARGA_TLUT0, FISICA(paleta_c8) >> 5);
    bp(BP_CARGA_TLUT1, TLUT_TMEM | (16u << 10));
    bp(BP_TEX_TLUT0, TLUT_TMEM | (1u << 10)); /* RGB565 */
    bp(BP_TEX_IMAGEN0, 15u | (15u << 10) | (9u << 20)); /* 16 x 16, C8 */
    tev_textura(FISICA(copia_c8));
    cuadro(x, y, an, al, RGB(255, 255, 255));
    bp(BP_TEX_IMAGEN0, 15u | (15u << 10) | (4u << 20)); /* otra vez RGB565, la de la textura del disco */
    tev_color();
}

#ifdef COPIAS_SUELTAS
/* Copias de la imagen que no se hacen siempre (v0.122.0). Con «Ahorrar batería» la app no dibuja una de cada dos imágenes, y
 * estas copias no se pueden perder. Las seis primeras, una sola vez cada una, de la imagen 60 en adelante cada once (así
 * unas caen en las que no se dibujan y otras no): un cuadrado verde que solo está en esa imagen, copiado y tapado en rojo,
 * como el marcador de Mario Power Tennis. Desde entonces se pinta lo copiado. Y desde la 130, dos texturas que se turnan:
 * cada imagen pinta un cuadrado verde, lo copia a una, lo tapa y enseña la otra, la de la imagen anterior. Se turnan hasta la
 * 149. El octavo cuadro solo es verde en cuatro imágenes, y en cada una el programa se para, como un juego en un «Cargando…»:
 * seis campos y, en la última, para siempre. Están a 18 y 19 imágenes, que es lo que tarda Dolphin en volver a saltar: así
 * unas caen en las que no se dibujan y otras no. Bien hecho, los ocho cuadros verdes; antes de sus imágenes, grises. */
#define TURNOS_DESDE 130
#define TURNOS_HASTA 149
#define PARADA_ULTIMA 215
#define ES_PARADA(f) ((f) == 160 || (f) == 178 || (f) == 197 || (f) == PARADA_ULTIMA)
#define SUELTAS 6
static uint8_t copia_suelta[SUELTAS + 2][16 * 16 * 2] __attribute__((aligned(32)));

static void copiar_verde(int y, void *destino)
{
    cuadro(0, y, 16, 16, RGB(0, 255, 0));
    bp(BP_COPIA_ORIGEN, (uint32_t)y << 10);
    bp(BP_COPIA_TAMANO, 15u | (15u << 10));
    bp(BP_COPIA_DESTINO, FISICA(destino) >> 5);
    bp(BP_COPIA_PASO, 4); /* cuatro bloques de 4 x 4 por fila */
    bp(BP_COPIA, 3u | (4u << 4)); /* recorta, RGB565 (el 4), a una textura, sin borrar */
    bp(BP_COPIA_ORIGEN, 0);
    bp(BP_COPIA_TAMANO, (ANCHO - 1) | ((ALTO - 1) << 10));
    bp(BP_COPIA_PASO, ANCHO * 2 / 32);
    cuadro(0, y, 16, 16, RGB(255, 0, 0));
}

static void pintar_copia(int x, int hay, const void *origen)
{
    if (!hay) {
        cuadro(x, 450, 14, 24, RGB(128, 128, 128));
        return;
    }
    bp(BP_TEX_IMAGEN0, 15u | (15u << 10) | (4u << 20));
    tev_textura(FISICA(origen));
    cuadro(x, 450, 14, 24, RGB(255, 255, 255));
    tev_color();
}

static void copias_sueltas(uint32_t fotograma)
{
    tev_color();
    for (uint32_t i = 0; i < SUELTAS; i++) {
        if (fotograma == 60 + 11 * i)
            copiar_verde(16, copia_suelta[i]);
        pintar_copia(500 + 17 * (int)i, fotograma > 60 + 11 * i, copia_suelta[i]);
    }
    if (fotograma >= TURNOS_DESDE && fotograma <= TURNOS_HASTA)
        copiar_verde(0, copia_suelta[SUELTAS + (fotograma & 1)]);
    const uint32_t otra = fotograma <= TURNOS_HASTA ? fotograma + 1 : TURNOS_HASTA;
    pintar_copia(500 + 17 * SUELTAS, fotograma > TURNOS_DESDE, copia_suelta[SUELTAS + (otra & 1)]);
    cuadro(500 + 17 * (SUELTAS + 1), 450, 14, 24, ES_PARADA(fotograma) ? RGB(0, 255, 0) : RGB(128, 128, 128));
}
#endif

#ifdef PANORAMICO
/* Panorámico (v0.180.0): dos cuadros en perspectiva, a la altura de la fila de abajo. A 4:3, el verde va de la columna 560 a la
 * 640 y el cian cae fuera de la imagen. Con la escena un tercio más ancha, el verde va de la 500 a la 560 y el cian entra por
 * la derecha. La Y hace que el juego lo dibuje así él mismo, como los que traen el panorámico: el forzado no debe sumarse. */
static int panoramico_propio;
static void panoramico(void)
{
    const float a = panoramico_propio ? 0.75f : 1.0f;
    const float proy[6] = {a * 200.0f / ANCHO, a, -200.0f / ALTO, -1.0f, 0.0f, -50.0f};
    xf_flotantes(0x1020, 6, proy);
    xf(0x1026, 0); /* en perspectiva: con z = -100, x' = a (2x/640 - 1) */
    cuadro_z(560, 450, 80, 24, -100, RGB(0, 255, 0));
    cuadro_z(660, 450, 120, 24, -100, RGB(0, 255, 255));
    proyeccion(0.0f);
}
#endif

#if defined(BORRADOS) || defined(APARTE) || defined(JUNTAR)
/* Lo que la app deja para después o ya no manda a la tarjeta gráfica (v0.138.0). Ocho cuadros, todos verdes si va bien:
 * 0, un trozo copiado y borrado en la misma orden: lo copiado es lo de antes de borrar;
 * 1, el mismo trozo copiado otra vez sin dibujar nada (F-Zero GX, con cada coche pequeño): es del color de borrar, también
 *    si la copia de antes, en el mismo sitio, era de lo dibujado o de otro color;
 * 2, uno borrado en el que ya no se dibuja: tiene que verse borrado;
 * 3, uno borrado en el que se dibuja después;
 * 4, una copia que coge un trozo recién borrado y el de al lado;
 * 5, uno borrado también en profundidad: lo lejano se vuelve a ver;
 * 6, una textura con las coordenadas a otra escala que su medida;
 * 7, una constante que cambia mientras dibuja un sombreador que no la lee. */
#define BP_REGISTRO0_L 0xE0
#define BP_REGISTRO0_H 0xE1
#define FORMATO_COPIA (3u | (4u << 4)) /* recorta, RGB565, a una textura */
#define Y_CUADROS 450
#define X_CUADRO(i) (500 + 17 * (i))
#define VERDE RGB(0, 255, 0)
#define ROJO RGB(255, 0, 0)
#ifdef APARTE
#define COPIAS_BORRADOS 8
#else
#define COPIAS_BORRADOS 5
#endif
static uint8_t copia_borrados[COPIAS_BORRADOS][32 * 32 * 2] __attribute__((aligned(32)));

static void copiar_trozo(int x, int y, int an, int al, int n, uint32_t mas)
{
    bp(BP_COPIA_ORIGEN, (uint32_t)x | ((uint32_t)y << 10));
    bp(BP_COPIA_TAMANO, (uint32_t)(an - 1) | ((uint32_t)(al - 1) << 10));
    bp(BP_COPIA_DESTINO, FISICA(copia_borrados[n]) >> 5);
    bp(BP_COPIA_PASO, (uint32_t)an / 4);
    bp(BP_COPIA, FORMATO_COPIA | mas);
}

static void color_de_borrar(uint32_t c)
{
    bp(BP_BORRADO_AR, 0xFF00u | c >> 24);
    bp(BP_BORRADO_GB, (c >> 8) & 0xFFFF);
}

static void pintar_trozo(int i, int n, int an, int al)
{
    bp(BP_TEX_IMAGEN0, (uint32_t)(an - 1) | ((uint32_t)(al - 1) << 10) | (4u << 20));
    bp(BP_ESCALA_S0, an - 1);
    bp(BP_ESCALA_T0, al - 1);
    tev_textura(FISICA(copia_borrados[n]));
    cuadro(X_CUADRO(i), Y_CUADROS, 14, 24, RGB(255, 255, 255));
    bp(BP_ESCALA_S0, 15);
    bp(BP_ESCALA_T0, 15);
    tev_color();
}

#ifdef BORRADOS
/* La constante 0 del combinador, y una etapa que solo la pinta a ella */
static void constante(uint32_t c)
{
    bp(BP_REGISTRO0_L, c >> 24 | 0xFFu << 12 | 1u << 23);
    bp(BP_REGISTRO0_H, (c >> 8 & 0xFF) | (c >> 16 & 0xFF) << 12 | 1u << 23);
}
static void tev_constante(void)
{
    tev_color();
    bp(BP_KSEL0, 0 | (1u << 2) | (0x0Cu << 4) | (0x1Cu << 9));
    bp(BP_TEV_COLOR0, TEV_COLOR(CC_CERO, CC_CERO, CC_CERO, 14));
    bp(BP_TEV_ALFA0, TEV_ALFA(CA_CERO, CA_CERO, CA_CERO, 6));
}
#endif

#ifdef APARTE
/* Lo que la app dibuja en una imagen pequeña porque el juego solo lo quiere para copiarlo (v0.141.0; en F-Zero GX, los retratos
 * de los seis primeros). Cada trozo empieza borrado, se dibuja con la tijera puesta en él, se copia y se vuelve a borrar. Ocho
 * cuadros, todos verdes si va bien:
 * 0, con profundidad: lo de cerca, y detrás lo de lejos, que no se ve;
 * 1, copiado a la mitad;
 * 2, lo que no se dibuja es del color de borrar;
 * 3 a 5, una vez de cada 80 el juego hace otra cosa y hay que llevar lo dibujado a la imagen: no lo copia y dibuja fuera; deja
 *    también la profundidad; y copia un rectángulo más grande que el trozo. Lo de esa vez se guarda en una textura;
 * 6, dos copias del mismo trozo, con otro dibujo en medio;
 * 7, el trozo queda borrado a la vista, sin rastro de lo dibujado. */
static void tijera(int x, int y, int an, int al)
{
    bp(BP_TIJERA_ARRIBA, (uint32_t)(y + 342) | (uint32_t)(x + 342) << 12);
    bp(BP_TIJERA_ABAJO, (uint32_t)(y + al - 1 + 342) | (uint32_t)(x + an - 1 + 342) << 12);
}

static void aparte(uint32_t fotograma, uint32_t fondo)
{
    const uint32_t borra = 1u << 11, mitad = 1u << 9;
    const int otra = fotograma % 80 == 79;
    tev_color();
    bp(BP_BORRADO_Z, 0xFFFFFF);
    /* 0. Como en F-Zero GX: el trozo baja más que la pantalla (y que la vista, que corta lo de abajo), así que al empezar lo de abajo está borrado de la imagen
     * anterior, y la profundidad (que solo se borra si se puede escribir en ella) no se borra aquí */
    color_de_borrar(ROJO);
    copiar_trozo(320, 456, 32, 32, 7, borra);
    tijera(320, 456, 32, 32);
    proyeccion(-1.0f / 1000.0f);
    bp(BP_MODO_Z, 1u | (3u << 1) | (1u << 4));
    cuadro_z(320, 456, 32, 32, 200, VERDE);
    cuadro_z(300, 440, 64, 64, -200, ROJO);
    bp(BP_MODO_Z, 0);
    proyeccion(0.0f);
    bp(BP_MODO_Z, 1u | (7u << 1) | (1u << 4));
    color_de_borrar(fondo);
    copiar_trozo(320, 456, 32, 32, 0, borra);
    bp(BP_MODO_Z, 0);
    color_de_borrar(ROJO);
    copiar_trozo(0, 0, 32, 32, 7, borra);
    tijera(0, 0, 32, 32);
    /* 1 */
    cuadro(0, 0, 32, 32, VERDE);
    bp(BP_COPIA_DESTINO, FISICA(copia_borrados[1]) >> 5);
    bp(BP_COPIA_PASO, 16 / 4);
    bp(BP_COPIA, FORMATO_COPIA | borra | mitad); /* el origen y la medida, los de la copia anterior */
    /* 2 */
    color_de_borrar(VERDE);
    copiar_trozo(0, 0, 32, 32, 7, borra);
    cuadro(16, 0, 16, 32, ROJO);
    copiar_trozo(0, 0, 32, 32, 2, borra);
    /* 6 */
    cuadro(0, 0, 32, 32, ROJO);
    copiar_trozo(0, 0, 32, 32, 7, 0);
    cuadro(0, 0, 32, 32, VERDE);
    copiar_trozo(0, 0, 32, 32, 6, borra);
    /* 3 */
    color_de_borrar(ROJO);
    tijera(64, 0, 16, 16);
    copiar_trozo(64, 0, 16, 16, 7, borra);
    cuadro(64, 0, 16, 16, VERDE);
    if (otra) {
        tijera(0, 0, ANCHO, ALTO);
        cuadro(300, 0, 16, 16, ROJO);
        copiar_trozo(64, 0, 16, 16, 3, 0);
    } else {
        copiar_trozo(64, 0, 16, 16, 7, borra);
    }
    /* 4 */
    tijera(96, 0, 16, 16);
    bp(BP_MODO_Z, 1u | (7u << 1) | (1u << 4));
    copiar_trozo(96, 0, 16, 16, 7, borra);
    proyeccion(-1.0f / 1000.0f);
    bp(BP_MODO_Z, 1u | (3u << 1) | (1u << 4));
    cuadro_z(96, 0, 16, 16, 200, VERDE);
    if (otra) {
        tijera(0, 0, ANCHO, ALTO);
        cuadro_z(90, 0, 30, 16, -200, ROJO);
        copiar_trozo(96, 0, 16, 16, 4, 0);
    } else {
        copiar_trozo(96, 0, 16, 16, 7, borra);
    }
    bp(BP_MODO_Z, 0);
    proyeccion(0.0f);
    /* 5 */
    tijera(0, 0, ANCHO, ALTO);
    cuadro(144, 0, 16, 16, VERDE);
    tijera(128, 0, 16, 16);
    copiar_trozo(128, 0, 16, 16, 7, borra);
    cuadro(128, 0, 16, 16, VERDE);
    if (otra)
        copiar_trozo(128, 0, 32, 16, 5, 0);
    copiar_trozo(128, 0, 16, 16, 7, borra);
    /* 7 */
    color_de_borrar(VERDE);
    tijera(620, Y_CUADROS, 12, 24);
    copiar_trozo(620, Y_CUADROS, 12, 24, 7, borra);
    cuadro(620, Y_CUADROS, 12, 24, ROJO);
    copiar_trozo(620, Y_CUADROS, 12, 24, 7, borra);
    tijera(0, 0, ANCHO, ALTO);
    /* Lo de siempre para la copia al XFB */
    color_de_borrar(fondo);
    bp(BP_COPIA_ORIGEN, 0);
    bp(BP_COPIA_TAMANO, (ANCHO - 1) | ((ALTO - 1) << 10));
    bp(BP_COPIA_PASO, ANCHO * 2 / 32);

    pintar_trozo(0, 0, 32, 32);
    pintar_trozo(1, 1, 16, 16);
    pintar_trozo(3, 3, 16, 16);
    pintar_trozo(4, 4, 16, 16);
    pintar_trozo(5, 5, 32, 16);
    pintar_trozo(6, 6, 32, 32);
    /* Del 2, solo la mitad izquierda, donde no se dibuja */
    bp(BP_TEX_IMAGEN0, 31u | (31u << 10) | (4u << 20));
    bp(BP_ESCALA_S0, 15);
    bp(BP_ESCALA_T0, 31);
    tev_textura(FISICA(copia_borrados[2]));
    cuadro(X_CUADRO(2), Y_CUADROS, 14, 24, RGB(255, 255, 255));
    bp(BP_TEX_IMAGEN0, 15u | (15u << 10) | (4u << 20));
    bp(BP_ESCALA_T0, 15);
    tev_color();
}
#endif

#ifdef JUNTAR
/* La app une los dibujos pequeños con otro anterior del mismo estado si nada de lo dibujado en medio los toca (v0.144.0). Ocho
 * cuadros, todos verdes si el orden sigue siendo el del juego. `A` pinta sin mezcla y `B` con ella (uno por uno): el color
 * es el mismo, pero el estado no, así que cada cambio corta el dibujo. En la fila de arriba van los dibujos que sí se unen.
 * 0, rojo con A y verde con B encima;
 * 1, rojo con B y verde con A encima, con otro de A antes;
 * 2, igual, pero el verde solo tapa una parte del rojo;
 * 3, un rojo que la tijera no deja ver;
 * 4, dos sumas de medio verde, con otro dibujo en medio;
 * 5, dos tiras rojas, una a cada lado de los cuadros, que no se pueden enlazar;
 * 6, el verde llega a su sitio porque se mueve la ventana;
 * 7, rojo y verde de dos texturas. */
static uint16_t tex_junta[2][64] __attribute__((aligned(32)));

static void mezcla(int suma, int activa)
{
    bp(BP_MEZCLA, (uint32_t)activa | 3u << 3 | (suma ? 1u << 5 : 0) | 1u << 8);
}
static void estado_a(void) { bp(BP_MEZCLA, 3u << 3); }
static void estado_b(void) { mezcla(0, 1); }
static void aqui(int i, uint32_t c) { cuadro(X_CUADRO(i), Y_CUADROS, 14, 24, c); }
static void suelto(int k, uint32_t c) { cuadro(330 + 10 * k, 440, 8, 8, c); }
static void tira(int x, int y, int an, int al, uint32_t c)
{
    GX_U8(0x98); /* tira de triángulos, VAT 0 */
    GX_U16(4);
    vertice(x, y, c, 0, 0);
    vertice(x + an, y, c, 0, 0);
    vertice(x, y + al, c, 0, 0);
    vertice(x + an, y + al, c, 0, 0);
}
static void ventana(int dx)
{
    const float vista[6] = {ANCHO / 2.0f, -ALTO / 2.0f, 16777215.0f,
                            342.0f + ANCHO / 2.0f + dx, 342.0f + ALTO / 2.0f, 16777215.0f};
    xf_flotantes(0x101A, 6, vista);
}
static void con_textura(int cual)
{
    bp(BP_TEX_IMAGEN0, 7u | (7u << 10) | (4u << 20));
    bp(BP_ESCALA_S0, 7);
    bp(BP_ESCALA_T0, 7);
    tev_textura(FISICA(tex_junta[cual]));
}

static void juntar(void)
{
    static int texturas_hechas;
    const uint32_t azul = RGB(40, 60, 200);
    if (!texturas_hechas) {
        texturas_hechas = 1;
        for (int i = 0; i < 64; i++) {
            tex_junta[0][i] = 0x07E0;
            tex_junta[1][i] = 0xF800;
        }
        vaciar_cache(tex_junta, sizeof(tex_junta));
    }
    tev_color();
    /* 0 */
    estado_a(); aqui(0, ROJO); suelto(0, azul);
    estado_b(); aqui(0, VERDE); suelto(1, azul);
    /* 1 */
    estado_a(); suelto(2, azul);
    estado_b(); aqui(1, ROJO);
    estado_a(); aqui(1, VERDE);
    /* 2 */
    estado_b(); aqui(2, ROJO);
    estado_a(); cuadro(X_CUADRO(2) + 4, Y_CUADROS, 10, 24, VERDE);
    /* 3 */
    estado_b(); aqui(3, VERDE);
    estado_a();
    bp(BP_TIJERA_ARRIBA, (uint32_t)(400 + 342) | (uint32_t)(330 + 342) << 12);
    bp(BP_TIJERA_ABAJO, (uint32_t)(407 + 342) | (uint32_t)(337 + 342) << 12);
    aqui(3, ROJO);
    bp(BP_TIJERA_ARRIBA, 342u | (342u << 12));
    bp(BP_TIJERA_ABAJO, (342u + ALTO - 1) | ((342u + ANCHO - 1) << 12));
    suelto(3, azul);
    /* 4 */
    aqui(4, RGB(0, 0, 0));
    mezcla(1, 1); aqui(4, RGB(0, 120, 0));
    estado_a(); suelto(4, azul);
    mezcla(1, 1); aqui(4, RGB(0, 120, 0));
    /* 6: la ventana se corre 200 puntos a la derecha */
    estado_b(); aqui(6, ROJO);
    estado_a(); ventana(200); cuadro(X_CUADRO(6) - 200, Y_CUADROS, 14, 24, VERDE); ventana(0);
    suelto(5, azul);
    /* 7 */
    con_textura(0); suelto(6, RGB(255, 255, 255));
    con_textura(1); aqui(7, RGB(255, 255, 255));
    con_textura(0); aqui(7, RGB(255, 255, 255));
    con_textura(1); suelto(7, RGB(255, 255, 255));
    bp(BP_TEX_IMAGEN0, 15u | (15u << 10) | (4u << 20));
    bp(BP_ESCALA_S0, 15);
    bp(BP_ESCALA_T0, 15);
    tev_color();
    /* 5 */
    estado_b(); aqui(5, VERDE);
    estado_a(); tira(480, 446, 8, 32, ROJO);
    estado_b(); suelto(8, azul);
    estado_a(); tira(637, 446, 3, 32, ROJO);
    estado_b(); suelto(9, azul);
    estado_a();
}
#endif

#ifdef BORRADOS
static void borrados(uint32_t fondo)
{
    const uint32_t borra = 1u << 11;
    tev_color();
    /* 0 y 1 */
    cuadro(0, 0, 16, 16, VERDE);
    color_de_borrar(ROJO);
    copiar_trozo(0, 0, 16, 16, 0, borra);
    cuadro(0, 0, 16, 16, ROJO);
    copiar_trozo(0, 0, 16, 16, 1, borra);
    color_de_borrar(VERDE);
    copiar_trozo(0, 0, 16, 16, 1, borra);
    copiar_trozo(0, 0, 16, 16, 1, borra);
    color_de_borrar(ROJO);
    copiar_trozo(0, 0, 16, 16, 4, borra);
    /* 2 */
    cuadro(X_CUADRO(2), Y_CUADROS, 14, 24, ROJO);
    color_de_borrar(VERDE);
    copiar_trozo(X_CUADRO(2) & ~1, Y_CUADROS, 16, 24, 4, borra);
    /* 3 */
    cuadro(X_CUADRO(3), Y_CUADROS, 14, 24, ROJO);
    color_de_borrar(ROJO);
    copiar_trozo((X_CUADRO(3) + 1) & ~1, Y_CUADROS, 16, 24, 4, borra);
    cuadro(X_CUADRO(3), Y_CUADROS, 14, 24, VERDE);
    /* 4 */
    cuadro(0, 0, 16, 16, ROJO);
    cuadro(16, 0, 16, 16, VERDE);
    color_de_borrar(VERDE);
    copiar_trozo(0, 0, 16, 16, 4, borra);
    copiar_trozo(0, 0, 32, 16, 2, 0);
    /* 5 */
    proyeccion(-1.0f / 1000.0f);
    bp(BP_MODO_Z, 1u | (3u << 1) | (1u << 4));
    cuadro_z(X_CUADRO(5), Y_CUADROS, 14, 24, 200, ROJO);
    color_de_borrar(ROJO);
    bp(BP_BORRADO_Z, 0xFFFFFF);
    copiar_trozo((X_CUADRO(5) + 1) & ~1, Y_CUADROS, 16, 24, 4, borra);
    cuadro_z(X_CUADRO(5), Y_CUADROS, 14, 24, -200, VERDE);
    bp(BP_MODO_Z, 0);
    proyeccion(0.0f);
    /* 6: la mitad izquierda, verde; la derecha, roja. Con la escala a la mitad solo se ve la izquierda */
    cuadro(0, 0, 8, 16, VERDE);
    cuadro(8, 0, 8, 16, ROJO);
    copiar_trozo(0, 0, 16, 16, 3, 0);
    cuadro(0, 0, 32, 16, ROJO);
    /* Lo de siempre para la copia al XFB */
    color_de_borrar(fondo);
    bp(BP_COPIA_ORIGEN, 0);
    bp(BP_COPIA_TAMANO, (ANCHO - 1) | ((ALTO - 1) << 10));
    bp(BP_COPIA_PASO, ANCHO * 2 / 32);

    pintar_trozo(0, 0, 16, 16);
    pintar_trozo(1, 1, 16, 16);
    pintar_trozo(4, 2, 32, 16);
    bp(BP_TEX_IMAGEN0, 15u | (15u << 10) | (4u << 20));
    bp(BP_ESCALA_S0, 7);
    tev_textura(FISICA(copia_borrados[3]));
    cuadro(X_CUADRO(6), Y_CUADROS, 14, 24, RGB(255, 255, 255));
    bp(BP_ESCALA_S0, 15);
    /* 7 */
    constante(ROJO);
    tev_constante();
    cuadro(X_CUADRO(7), Y_CUADROS, 14, 24, VERDE);
    tev_color();
    constante(VERDE);
    cuadro(X_CUADRO(7), Y_CUADROS, 14, 24, ROJO);
    tev_constante();
    cuadro(X_CUADRO(7), Y_CUADROS, 14, 24, ROJO);
    bp(BP_KSEL0, 0 | (1u << 2));
    tev_color();
}
#endif
#endif

/* Alfa de destino constante a 0 (v0.113.0). Mario Golf borra así el alfa de donde luego pone a Mario, y lo dibuja
 * contando con ese alfa. Aquí: un cuadrado rojo con alfa 1, encima uno verde mezclado por su alfa que deja 0 en el de
 * la imagen, y encima uno rojo que solo se ve donde el alfa de la imagen no es 0. Bien hecho, verde; si el alfa
 * constante se pierde y queda el del dibujo, rojo. */
#define BP_ALFA_DESTINO 0x42
static void alfa_de_destino(int x, int y, int an, int al)
{
    const uint32_t escribe = (1u << 3) | (1u << 4);
    tev_color();
    bp(BP_CONTROL_PE, 1); /* RGBA6 y Z24: la imagen tiene alfa */
    cuadro(x, y, an, al, RGB(255, 0, 0));
    bp(BP_ALFA_DESTINO, 1u << 8);
    bp(BP_MEZCLA, 1u | escribe | (5u << 5) | (4u << 8)); /* alfa del dibujo y su contrario */
    cuadro(x, y, an, al, RGB(0, 255, 0));
    bp(BP_ALFA_DESTINO, 0);
    bp(BP_MEZCLA, 1u | escribe | (7u << 5) | (6u << 8)); /* alfa de la imagen y su contrario */
    cuadro(x, y, an, al, RGB(255, 0, 0));
    bp(BP_MEZCLA, escribe);
    bp(BP_CONTROL_PE, 0);
}

/* Caras que se descartan (v0.117.0). F-Zero GX cambia entre descartar la de delante y la de detrás en uno de cada cuatro
 * dibujos, y el emulador los une dando la vuelta a los triángulos. Aquí: cuatro filas (cuadriláteros, triángulos, tira
 * y abanico) en dos columnas, la izquierda descartando la cara de detrás y la derecha la de delante. En cada hueco, sobre
 * rojo, uno verde por la cara que se ve y otro rojo por la que no. Bien hecho, todo verde. */
#define DESCARTA(modo) ((1u << 4) | ((modo) << 14)) /* 1, la de detrás; 2, la de delante */
static void pieza(int forma, int x, int y, int an, int al, int reves, uint32_t c)
{
    /* Las cuatro esquinas en el sentido de las agujas del reloj (la cara de delante) o al revés */
    const int xs[4] = {x, x + an, x + an, x};
    const int ys[4] = {y, y, y + al, y + al};
    static const uint8_t orden[4][6] = {{0, 1, 2, 3}, {0, 1, 2, 0, 2, 3}, {0, 1, 3, 2}, {0, 1, 2, 3}};
    static const uint8_t orden_reves[4][6] = {{3, 2, 1, 0}, {2, 1, 0, 3, 2, 0}, {1, 0, 2, 3}, {3, 2, 1, 0}};
    static const uint8_t gx[4] = {0x80, 0x90, 0x98, 0xA0};
    const uint8_t *o = reves ? orden_reves[forma] : orden[forma];
    const int n = forma == 1 ? 6 : 4;
    GX_U8(gx[forma]);
    GX_U16(n);
    for (int i = 0; i < n; i++)
        vertice(xs[o[i]], ys[o[i]], c, 0, 0);
}

static void caras(int x, int y, int an, int al)
{
    tev_color();
    cuadro(x, y, an, al, RGB(255, 0, 0));
    for (int f = 0; f < 4; f++) {
        for (int lado = 0; lado < 2; lado++) {
            const int px = x + lado * an / 2, py = y + f * al / 4;
            bp(BP_MODO_GEN, DESCARTA(lado ? 2u : 1u));
            pieza(f, px, py, an / 2, al / 4, lado, RGB(0, 255, 0));
            pieza(f, px, py, an / 2, al / 4, !lado, RGB(255, 0, 0));
        }
    }
    bp(BP_MODO_GEN, 1u << 4);
}

/* Cuadrado con un color a la izquierda y otro a la derecha */
static void degradado(int x, int y, int an, int al, uint32_t izq, uint32_t der)
{
    GX_U8(0x80);
    GX_U16(4);
    vertice(x, y, izq, 0, 0);
    vertice(x + an, y, der, 256, 0);
    vertice(x + an, y + al, der, 256, 256);
    vertice(x, y + al, izq, 0, 256);
}

/* ------------------------------------------------------------------------------------------
 * Vídeo (VI): NTSC 480i, 640 x 480, XFB entero de 640 x 480 (cada campo, líneas alternas)
 * ---------------------------------------------------------------------------------------- */
static void vi_poner_xfb(uint32_t fis)
{
    const uint32_t arriba = (1u << 28) | (fis >> 5);
    const uint32_t abajo = (1u << 28) | ((fis + ANCHO * 2) >> 5);
    R16(VI_TFBL_H) = (uint16_t)(arriba >> 16);
    R16(VI_TFBL_L) = (uint16_t)arriba;
    R16(VI_BFBL_H) = (uint16_t)(abajo >> 16);
    R16(VI_BFBL_L) = (uint16_t)abajo;
    ESTADO[E_XFB] = fis;
}

static void xfb_negro(uint32_t fis)
{
    volatile uint32_t *p = VIRTUAL(fis);
    for (uint32_t i = 0; i < ANCHO * ALTO / 2; i++)
        p[i] = 0x10801080; /* Y 16, Cb 128, Cr 128: negro */
    vaciar_cache(VIRTUAL(fis), ANCHO * ALTO * 2);
}

static void vi_iniciar(void)
{
    R16(VI_DCR) = 0;
    R16(VI_RELOJ) = 0;                       /* 27 MHz */
    R16(VI_VTR) = 6 | (240u << 4);           /* 6 de igualación, 240 líneas activas por campo */
    R16(VI_HTR0_H) = 105 | (71u << 8);       /* HCE y HCS */
    R16(VI_HTR0_L) = 429;                    /* media línea */
    R16(VI_HTR1_H) = (uint16_t)((64u | (162u << 7) | (373u << 17)) >> 16);
    R16(VI_HTR1_L) = (uint16_t)(64u | (162u << 7) | (373u << 17));
    R16(VI_VTO_H) = 3;                       /* campo impar: PSB 3, PRB 24 */
    R16(VI_VTO_L) = 24;
    R16(VI_VTE_H) = 2;                       /* campo par: PSB 2, PRB 25 */
    R16(VI_VTE_L) = 25;
    R16(VI_BBOI_H) = 12 | (520u << 5);
    R16(VI_BBOI_L) = 12 | (520u << 5);
    R16(VI_BBEI_H) = 13 | (519u << 5);
    R16(VI_BBEI_L) = 13 | (519u << 5);
    R16(VI_IMAGEN) = 80 | (40u << 8);        /* paso de 2 líneas por campo, 640 de ancho */
    R16(VI_ESCALA) = 0;
    /* Avisos: DI1 al empezar el campo impar, DI0 al empezar el par */
    R16(VI_DI0_H) = VI_INT_MASCARA | 263;
    R16(VI_DI0_L) = 430;
    R16(VI_DI1_H) = VI_INT_MASCARA | 1;
    R16(VI_DI1_L) = 1;
    R16(VI_DI2_H) = 0;
    R16(VI_DI2_L) = 0;
    R16(VI_DI3_H) = 0;
    R16(VI_DI3_L) = 0;
    xfb_negro(XFB0_FIS);
    xfb_negro(XFB1_FIS);
    vi_poner_xfb(XFB0_FIS);
    R16(VI_DCR) = 1; /* activa, entrelazado, NTSC */
}

/* Espera al siguiente campo; devuelve 0 si la VI no avisa en 50 ms */
static int vi_esperar_campo(void)
{
    const uint32_t inicio = base_tiempo();
    for (;;) {
        uint16_t d0 = R16(VI_DI0_H), d1 = R16(VI_DI1_H);
        if ((d0 | d1) & VI_INT_ACTIVA) {
            if (d0 & VI_INT_ACTIVA)
                R16(VI_DI0_H) = d0 & ~VI_INT_ACTIVA;
            if (d1 & VI_INT_ACTIVA)
                R16(VI_DI1_H) = d1 & ~VI_INT_ACTIVA;
            ESTADO[E_CAMPOS]++;
            return 1;
        }
        if (espera_pasada(inicio, 50)) {
            ESTADO[E_ESPERAS_VI]++;
            return 0;
        }
    }
}

/* ------------------------------------------------------------------------------------------
 * Mando 1 (SI, canal 0) en modo 3: botones y las dos palancas y los gatillos en 8 bits
 * ---------------------------------------------------------------------------------------- */
typedef struct {
    uint32_t conectado;
    uint32_t botones;
    uint32_t px, py, cx, cy, gl, gr;
} Mando;

static void si_iniciar(void)
{
    R32(SI_SONDEO) = 0;
    R32(SI_C0_SALIDA) = 0x00400300; /* orden 0x40: sondeo en modo 3, sin vibración */
    R32(SI_ESTADO) = SI_ESTADO_WR;
    sincronizar();
    /* Sondeo del canal 0 dos veces por campo (cada 131 líneas) */
    R32(SI_SONDEO) = (131u << 16) | (2u << 8) | 0x80;
}

static void leer_mando(Mando *m)
{
    const uint32_t h = R32(SI_C0_ENTRADA_H);
    const uint32_t l = R32(SI_C0_ENTRADA_L);
    ESTADO[E_MANDO_H] = h;
    ESTADO[E_MANDO_L] = l;
    m->conectado = !(h & 0x80000000) && (h & 0x00800000); /* sin error y con el bit de origen */
    if (!m->conectado) {
        m->botones = 0;
        m->px = m->py = m->cx = m->cy = 128;
        m->gl = m->gr = 0;
        return;
    }
    m->botones = (h >> 16) & 0x1F7F;
    m->px = (h >> 8) & 0xFF;
    m->py = h & 0xFF;
    m->cx = (l >> 24) & 0xFF;
    m->cy = (l >> 16) & 0xFF;
    m->gl = (l >> 8) & 0xFF;
    m->gr = l & 0xFF;
}

/* ------------------------------------------------------------------------------------------
 * Sonido: DMA del AI desde la RAM a 32 kHz, en bucle (sin microcódigo del DSP)
 * ---------------------------------------------------------------------------------------- */
static void sonido_poner(const int16_t *muestras)
{
    const uint32_t fis = FISICA(muestras);
    R16(AI_DMA_INICIO_H) = (uint16_t)(fis >> 16);
    R16(AI_DMA_INICIO_L) = (uint16_t)fis;
}

static void sonido_iniciar(void)
{
    vaciar_cache(tono_bajo, sizeof(tono_bajo));
    vaciar_cache(tono_alto, sizeof(tono_alto));
    R32(AI_CONTROL) = AI_CONTROL_AIDFR;
    sonido_poner(tono_bajo);
    R16(AI_DMA_CONTROL) = 0x8000 | (sizeof(tono_bajo) / 32);
}

/* ------------------------------------------------------------------------------------------
 * Disco (DI): lectura por DMA y búsqueda en la FST que dejó el cargador
 * ---------------------------------------------------------------------------------------- */
static int leer_disco(uint32_t desplazamiento, void *destino, uint32_t longitud)
{
    longitud = (longitud + 31) & ~31u;
    vaciar_cache(destino, longitud);
    R32(DI_ESTADO) = DI_EST_DEINT | DI_EST_TCINT | DI_EST_BRKINT; /* borra los avisos */
    R32(DI_CMD0) = 0xA8000000;
    R32(DI_CMD1) = desplazamiento >> 2;
    R32(DI_CMD2) = longitud;
    R32(DI_DIR) = FISICA(destino);
    R32(DI_LONG) = longitud;
    R32(DI_CONTROL) = DI_CTRL_DMA | DI_CTRL_EMPEZAR;
    const uint32_t inicio = base_tiempo();
    while (R32(DI_CONTROL) & DI_CTRL_EMPEZAR)
        if (espera_pasada(inicio, 3000))
            return 0;
    if (R32(DI_ESTADO) & DI_EST_DEINT)
        return 0;
    R32(DI_ESTADO) = DI_EST_TCINT;
    return 1;
}

/* Busca un fichero en la raíz de la FST; devuelve 1 y su desplazamiento y tamaño */
static int buscar_fichero(const char *nombre, uint32_t *desplazamiento, uint32_t *tamano)
{
    const uint8_t *fst = (const uint8_t *)*(volatile uint32_t *)0x80000038;
    if (((uint32_t)fst & 0xFE000000) != 0x80000000)
        return 0;
    if (fst[0] != 1)
        return 0;
    const uint32_t n = leer32(fst + 8);
    if (n < 1 || n > 1000)
        return 0;
    const char *cadenas = (const char *)fst + n * 12;
    for (uint32_t i = 1; i < n; i++) {
        const uint8_t *e = fst + i * 12;
        if (e[0] != 0)
            continue;
        const char *c = cadenas + (leer32(e) & 0xFFFFFF);
        const char *b = nombre;
        while (*b && *b == *c) {
            b++;
            c++;
        }
        if (*b == 0 && *c == 0) {
            *desplazamiento = leer32(e + 4);
            *tamano = leer32(e + 8);
            return 1;
        }
    }
    return 0;
}

static uint8_t textura[512] __attribute__((aligned(32)));
static uint8_t config[32] __attribute__((aligned(32)));

/* Configuración por defecto (config.bin puede cambiarla) */
static uint32_t modo_carga = 0;
static uint32_t triangulos_carga = 4000;
static uint32_t vueltas_carga = 100000;

static void disco_iniciar(void)
{
    uint32_t d, t, banderas = 0;
    if (buscar_fichero("textura.bin", &d, &t)) {
        banderas |= 1;
        if (t == sizeof(textura) && leer_disco(d, textura, sizeof(textura)) &&
            fnv1a(FNV_INICIO, textura, sizeof(textura)) == SUMA_TEXTURA)
            banderas |= 2;
    }
    if (buscar_fichero("config.bin", &d, &t) && t == sizeof(config) &&
        leer_disco(d, config, sizeof(config)) && leer32(config) == 0x50434647 /* PCFG */) {
        banderas |= 4;
        modo_carga = leer32(config + 8);
        triangulos_carga = leer32(config + 12);
        vueltas_carga = leer32(config + 16);
        if (triangulos_carga > 20000)
            triangulos_carga = 20000;
    }
    if (!(banderas & 2))
        ESTADO[E_ERRORES] |= 2;
    ESTADO[E_DISCO] = banderas;
}

/* ------------------------------------------------------------------------------------------
 * Dos discos (prueba-gc-disco1.iso y prueba-gc-disco2.iso, compilados con DOS_DISCOS)
 *
 * El programa mira la tapa en cada fotograma. Al cerrarse, lee el identificador del disco (el número va en
 * su byte 6) y un fichero de ese disco. Con Y pide el otro disco como los juegos: para el motor y espera.
 * El cuadro de abajo: azul con el disco 1, verde con el 2, rojo con la tapa abierta y gris si no se lee.
 * ---------------------------------------------------------------------------------------- */
#ifdef DOS_DISCOS
static uint8_t ident[32] __attribute__((aligned(32)));
static uint8_t cual[32] __attribute__((aligned(32)));
static uint32_t disco_puesto = 1; /* 0, sin leer; 1 o 2; 3, tapa abierta */

static int orden_disco(uint32_t orden, void *destino)
{
    R32(DI_ESTADO) = DI_EST_DEINT | DI_EST_TCINT | DI_EST_BRKINT;
    R32(DI_CMD0) = orden;
    R32(DI_CMD1) = 0;
    R32(DI_CMD2) = 0x20;
    if (destino) {
        vaciar_cache(destino, 0x20);
        R32(DI_DIR) = FISICA(destino);
        R32(DI_LONG) = 0x20;
    }
    R32(DI_CONTROL) = (destino ? DI_CTRL_DMA : 0) | DI_CTRL_EMPEZAR;
    const uint32_t inicio = base_tiempo();
    while (R32(DI_CONTROL) & DI_CTRL_EMPEZAR)
        if (espera_pasada(inicio, 3000))
            return 0;
    return !(R32(DI_ESTADO) & DI_EST_DEINT);
}

static void mirar_disco(int pedir)
{
    if (R32(DI_TAPA) & 1) {
        disco_puesto = 3;
        return;
    }
    if (disco_puesto == 3) {
        /* La FST que dejó el cargador es la del disco 1: los dos discos tienen los ficheros en el mismo sitio */
        uint32_t d, t;
        disco_puesto = 0;
        /* Con un disco recién puesto, la unidad no lee nada hasta que se la reinicia */
        R32(PI_REINICIO) = 1;
        const uint32_t t0 = base_tiempo();
        while (!espera_pasada(t0, 1))
            ;
        R32(PI_REINICIO) = 5;
        if (orden_disco(0xA8000040, ident) && buscar_fichero("cual.bin", &d, &t) && leer_disco(d, cual, 32) &&
            leer32(cual) == ident[6] + 1u)
            disco_puesto = ident[6] + 1u;
    }
    if (pedir)
        orden_disco(0xE3000000, 0);
}
#endif

/* ------------------------------------------------------------------------------------------
 * Tarjeta de memoria en la ranura A (EXI canal 0, dispositivo 0)
 * Guarda un fichero propio en el sistema de ficheros de la tarjeta: directorio y tabla de
 * bloques (dos copias de cada uno, se escribe la inactiva con el contador más alto), así el
 * fichero vale igual en una tarjeta en bruto que en una carpeta de Dolphin (ficheros GCI).
 * ---------------------------------------------------------------------------------------- */
#define BLOQUE 0x2000u
#define TARJETA_JUEGO 0x5A504345u /* 'ZPCE' */
#define TARJETA_EMPRESA 0x3939u   /* '99' */
static const char tarjeta_nombre[32] = "PuchiEmulator prueba GC";
static const char registro_marca[8] = {'P', 'U', 'C', 'H', 'I', 'G', 'C', '1'};

static uint8_t dir[2][BLOQUE] __attribute__((aligned(32)));
static uint8_t tab[2][BLOQUE] __attribute__((aligned(32)));
static uint8_t sector[512] __attribute__((aligned(32)));
static uint8_t pagina[128] __attribute__((aligned(32)));

static uint32_t tarjeta_bloques; /* bloques de 8 KB de la tarjeta */
static int dir_activo, tab_activa;
static int tarjeta_bloque_datos; /* primer bloque de nuestro fichero, 0 si no hay */
static int tarjeta_lista;        /* 1 si se puede usar */

static int exi_esperar(void)
{
    const uint32_t inicio = base_tiempo();
    while (R32(EXI0_CONTROL) & EXI_CTRL_EMPEZAR)
        if (espera_pasada(inicio, 500))
            return 0;
    return 1;
}

static void exi_seleccionar(void) { R32(EXI0_ESTADO) = (4u << 4) | EXI_EST_DISP0; /* 16 MHz */ }
static void exi_soltar(void) { R32(EXI0_ESTADO) = 0; }

static int exi_escribir(uint32_t dato, int n)
{
    R32(EXI0_DATOS) = dato;
    R32(EXI0_CONTROL) = ((uint32_t)(n - 1) << 4) | EXI_ESCRIBIR | EXI_CTRL_EMPEZAR;
    return exi_esperar();
}

static uint32_t exi_leer(int n)
{
    R32(EXI0_DATOS) = 0;
    R32(EXI0_CONTROL) = ((uint32_t)(n - 1) << 4) | EXI_LEER | EXI_CTRL_EMPEZAR;
    exi_esperar();
    return R32(EXI0_DATOS);
}

static int exi_dma(void *buf, uint32_t n, int escribir)
{
    vaciar_cache(buf, n);
    R32(EXI0_DIR) = FISICA(buf);
    R32(EXI0_LONG) = n;
    R32(EXI0_CONTROL) = (escribir ? EXI_ESCRIBIR : EXI_LEER) | EXI_CTRL_DMA | EXI_CTRL_EMPEZAR;
    return exi_esperar();
}

/* Dirección de la tarjeta en los 4 bytes de las órdenes de lectura y escritura */
#define DIR_TARJETA(a) ((((a) >> 17) & 0x7F) << 24 | (((a) >> 9) & 0xFF) << 16 | \
                        (((a) >> 7) & 3) << 8 | ((a) & 0x7F))

static uint32_t tarjeta_estado(void)
{
    exi_seleccionar();
    exi_escribir(0x83000000, 2);
    const uint32_t e = exi_leer(1) >> 24;
    exi_soltar();
    return e;
}

static int tarjeta_esperar_lista(void)
{
    const uint32_t inicio = base_tiempo();
    for (;;) {
        const uint32_t e = tarjeta_estado();
        if ((e & 0x01) && !(e & 0x80))
            return !(e & 0x18);
        if (espera_pasada(inicio, 500))
            return 0;
    }
}

static int tarjeta_leer(uint32_t a, uint8_t *destino, uint32_t n)
{
    for (uint32_t i = 0; i < n; i += 512) {
        const uint32_t d = DIR_TARJETA(a + i);
        exi_seleccionar();
        int bien = exi_escribir(0x52000000 | (d >> 8), 4) && exi_escribir(d << 24, 4) &&
                   exi_escribir(0, 1) && exi_dma(destino + i, 512, 0);
        exi_soltar();
        if (!bien)
            return 0;
    }
    return 1;
}

static int tarjeta_borrar(uint32_t a)
{
    const uint32_t d = DIR_TARJETA(a);
    exi_seleccionar();
    int bien = exi_escribir(0xF1000000 | (d >> 8 & 0xFFFF00), 3);
    exi_soltar();
    return bien && tarjeta_esperar_lista();
}

static int tarjeta_programar(uint32_t a, uint8_t *datos)
{
    const uint32_t d = DIR_TARJETA(a);
    exi_seleccionar();
    int bien = exi_escribir(0xF2000000 | (d >> 8), 4) && exi_escribir(d << 24, 1) &&
               exi_dma(datos, 128, 1);
    exi_soltar();
    return bien && tarjeta_esperar_lista();
}

static int tarjeta_escribir_bloque(uint32_t bloque, const uint8_t *datos)
{
    if (!tarjeta_borrar(bloque * BLOQUE))
        return 0;
    for (uint32_t i = 0; i < BLOQUE; i += 128) {
        memcpy(pagina, datos + i, 128);
        if (!tarjeta_programar(bloque * BLOQUE + i, pagina))
            return 0;
    }
    return 1;
}

/* Suma y suma inversa de palabras de 16 bits (0xFFFF pasa a 0) */
static void sumas(const uint8_t *p, uint32_t n, uint16_t *suma, uint16_t *inversa)
{
    uint16_t s = 0, v = 0;
    for (uint32_t i = 0; i < n; i += 2) {
        const uint16_t w = leer16(p + i);
        s += w;
        v += (uint16_t)(w ^ 0xFFFF);
    }
    *suma = s == 0xFFFF ? 0 : s;
    *inversa = v == 0xFFFF ? 0 : v;
}

static int dir_bien(const uint8_t *d)
{
    uint16_t s, v;
    sumas(d, 0x1FFC, &s, &v);
    return s == leer16(d + 0x1FFC) && v == leer16(d + 0x1FFE);
}

static int tab_bien(const uint8_t *t)
{
    uint16_t s, v;
    sumas(t + 4, 0x1FFC, &s, &v);
    return s == leer16(t) && v == leer16(t + 2);
}

static void dir_sumar(uint8_t *d)
{
    uint16_t s, v;
    sumas(d, 0x1FFC, &s, &v);
    poner16(d + 0x1FFC, s);
    poner16(d + 0x1FFE, v);
}

static void tab_sumar(uint8_t *t)
{
    uint16_t s, v;
    sumas(t + 4, 0x1FFC, &s, &v);
    poner16(t, s);
    poner16(t + 2, v);
}

/* Elige la copia buena con el contador más alto (comparación con signo, como da la vuelta) */
static int elegir(int bien0, int bien1, uint16_t c0, uint16_t c1)
{
    if (bien0 && bien1)
        return (int16_t)(c1 - c0) > 0 ? 1 : 0;
    if (bien1)
        return 1;
    return bien0 ? 0 : -1;
}

static int buscar_entrada(const uint8_t *d)
{
    for (int i = 0; i < 127; i++) {
        const uint8_t *e = d + i * 64;
        if (leer32(e) == TARJETA_JUEGO && leer16(e + 4) == TARJETA_EMPRESA &&
            iguales(e + 8, tarjeta_nombre, 32))
            return i;
    }
    return -1;
}

static void tarjeta_iniciar(void)
{
    ESTADO[E_TARJETA] = 0;
    tarjeta_lista = 0;
    if (!(R32(EXI0_ESTADO) & EXI_EST_EXT))
        return;
    exi_seleccionar();
    exi_escribir(0, 2);
    const uint32_t id = exi_leer(4);
    exi_soltar();
    ESTADO[E_TARJETA_ID] = id;
    if (id != 4 && id != 8 && id != 16 && id != 32 && id != 64 && id != 128)
        return;
    tarjeta_bloques = id * 16;
    /* Borra los avisos de error del estado */
    exi_seleccionar();
    exi_escribir(0x89000000, 1);
    exi_soltar();

    ESTADO[E_TARJETA] = 3; /* sin formato, si algo sale mal a partir de aquí */
    if (!tarjeta_leer(1 * BLOQUE, dir[0], BLOQUE) || !tarjeta_leer(2 * BLOQUE, dir[1], BLOQUE) ||
        !tarjeta_leer(3 * BLOQUE, tab[0], BLOQUE) || !tarjeta_leer(4 * BLOQUE, tab[1], BLOQUE))
        return;
    dir_activo = elegir(dir_bien(dir[0]), dir_bien(dir[1]), leer16(dir[0] + 0x1FFA),
                        leer16(dir[1] + 0x1FFA));
    tab_activa = elegir(tab_bien(tab[0]), tab_bien(tab[1]), leer16(tab[0] + 4), leer16(tab[1] + 4));
    if (dir_activo < 0 || tab_activa < 0)
        return;
    tarjeta_lista = 1;
    ESTADO[E_TARJETA] = 1;
    tarjeta_bloque_datos = 0;
    const int e = buscar_entrada(dir[dir_activo]);
    if (e < 0)
        return;
    tarjeta_bloque_datos = leer16(dir[dir_activo] + e * 64 + 0x36);
    if (tarjeta_bloque_datos < 5 || (uint32_t)tarjeta_bloque_datos >= tarjeta_bloques) {
        tarjeta_bloque_datos = 0;
        return;
    }
    if (!tarjeta_leer(tarjeta_bloque_datos * BLOQUE, sector, 512))
        return;
    if (iguales(sector, registro_marca, 8) && (leer32(sector + 8) ^ leer32(sector + 12)) == 0xFFFFFFFF) {
        ESTADO[E_TARJETA] = 2;
        ESTADO[E_TARJETA_ARRANQUE] = leer32(sector + 8);
        ESTADO[E_TARJETA_ACTUAL] = leer32(sector + 8);
    }
}

/* Crea nuestro fichero de un bloque: tabla primero, después el directorio (Dolphin, con la
 * tarjeta en carpeta, solo admite datos en bloques que ya son de un fichero) */
static int tarjeta_crear_fichero(void)
{
    const uint8_t *ta = tab[tab_activa];
    uint8_t *tn = tab[tab_activa ^ 1];
    uint32_t libre = 0;
    for (uint32_t b = 5; b < tarjeta_bloques; b++)
        if (leer16(ta + 0x0A + (b - 5) * 2) == 0) {
            libre = b;
            break;
        }
    if (libre == 0)
        return 0;
    memcpy(tn, ta, BLOQUE);
    poner16(tn + 4, leer16(ta + 4) + 1);
    poner16(tn + 6, leer16(ta + 6) - 1);
    poner16(tn + 8, (uint16_t)libre);
    poner16(tn + 0x0A + (libre - 5) * 2, 0xFFFF);
    tab_sumar(tn);

    const uint8_t *da = dir[dir_activo];
    uint8_t *dn = dir[dir_activo ^ 1];
    int hueco = -1;
    for (int i = 0; i < 127; i++)
        if (leer32(da + i * 64) == 0xFFFFFFFF) {
            hueco = i;
            break;
        }
    if (hueco < 0)
        return 0;
    memcpy(dn, da, BLOQUE);
    uint8_t *e = dn + hueco * 64;
    memset(e, 0xFF, 64);
    poner32(e + 0x00, TARJETA_JUEGO);
    poner16(e + 0x04, TARJETA_EMPRESA);
    e[0x07] = 0; /* sin cartel */
    memcpy(e + 0x08, tarjeta_nombre, 32);
    poner32(e + 0x28, 0); /* hora de modificación */
    poner32(e + 0x2C, 0); /* sin imágenes */
    poner16(e + 0x30, 0);
    poner16(e + 0x32, 0);
    e[0x34] = 0x04; /* público */
    e[0x35] = 0;
    poner16(e + 0x36, (uint16_t)libre);
    poner16(e + 0x38, 1);
    poner32(e + 0x3C, 0); /* comentario al principio del bloque */
    poner16(dn + 0x1FFA, leer16(da + 0x1FFA) + 1);
    dir_sumar(dn);

    if (!tarjeta_escribir_bloque(3 + (tab_activa ^ 1), tn))
        return 0;
    tab_activa ^= 1;
    if (!tarjeta_escribir_bloque(1 + (dir_activo ^ 1), dn))
        return 0;
    dir_activo ^= 1;
    tarjeta_bloque_datos = (int)libre;
    return 1;
}

static int tarjeta_guardar(uint32_t contador)
{
    if (!tarjeta_lista)
        return 0;
    if (tarjeta_bloque_datos == 0 && !tarjeta_crear_fichero())
        return 0;
    if (!tarjeta_borrar(tarjeta_bloque_datos * BLOQUE))
        return 0;
    memset(pagina, 0, sizeof(pagina));
    memcpy(pagina, registro_marca, 8);
    poner32(pagina + 8, contador);
    poner32(pagina + 12, ~contador);
    memcpy(pagina + 16, tarjeta_nombre, 32);
    return tarjeta_programar(tarjeta_bloque_datos * BLOQUE, pagina);
}

/* ------------------------------------------------------------------------------------------
 * Trabajo de procesador del modo de carga (enteros y coma flotante)
 * ---------------------------------------------------------------------------------------- */
static uint32_t trabajo_cpu(uint32_t vueltas, uint32_t semilla)
{
    uint32_t x = semilla | 1;
    float f = 1.0f;
    for (uint32_t i = 0; i < vueltas; i++) {
        x = x * 1664525u + 1013904223u;
        f = f * 0.999f + (float)(x >> 24) * 0.001f;
    }
    union flotante u;
    u.f = f;
    return x ^ u.u;
}

/* ------------------------------------------------------------------------------------------
 * Pantalla
 * ---------------------------------------------------------------------------------------- */
#define C_FONDO RGB(24, 24, 64)
#define C_FONDO_CARGA RGB(64, 24, 24)
#define C_APAGADO RGB(64, 64, 64)
#define C_ENCENDIDO RGB(240, 240, 240)
#define C_CAJA RGB(48, 48, 48)
#define C_ROJO RGB(220, 40, 40)
#define C_VERDE RGB(40, 200, 40)
#define C_AZUL RGB(40, 80, 220)
#define C_AMARILLO RGB(230, 220, 40)
#define C_NARANJA RGB(240, 140, 20)
#define C_CIAN RGB(40, 200, 220)
#define C_GRIS RGB(128, 128, 128)
#define C_GATILLO RGB(200, 200, 255)
#define C_CARGA RGB(160, 60, 200)
#define C_BIT_APAGADO RGB(80, 80, 80)

static const uint16_t orden_botones[12] = {BOTON_A,     BOTON_B,         BOTON_X,       BOTON_Y,
                                           BOTON_Z,     BOTON_L,         BOTON_R,       BOTON_START,
                                           BOTON_ARRIBA, BOTON_ABAJO, BOTON_IZQUIERDA, BOTON_DERECHA};

static int limitar(int v, int a, int b) { return v < a ? a : (v > b ? b : v); }

static void palanca(int cx, int cy, uint32_t vx, uint32_t vy, uint32_t color)
{
    cuadro(cx - 80, cy - 80, 160, 160, C_CAJA);
    const int x = cx + limitar(((int)vx - 128) / 2, -64, 64);
    const int y = cy - limitar(((int)vy - 128) / 2, -64, 64);
    cuadro(x - 12, y - 12, 24, 24, color);
}

static void gatillo(int x, uint32_t v)
{
    cuadro(x, 280, 30, 160, C_CAJA);
    const int al = (int)(v * 5 / 8);
    if (al > 0)
        cuadro(x, 440 - al, 30, al, C_GATILLO);
}

static void bits(int x, uint32_t valor)
{
    for (int i = 0; i < 8; i++)
        cuadro(x + i * 20, 456, 16, 16, (valor >> (7 - i)) & 1 ? C_ENCENDIDO : C_BIT_APAGADO);
}

static uint32_t firma(void)
{
    uint32_t datos[7] = {ESTADO[E_MODO],   ESTADO[E_MANDO_H], ESTADO[E_MANDO_L], ESTADO[E_TARJETA],
                         ESTADO[E_DISCO],  ESTADO[E_TONO],    ESTADO[E_TARJETA_ACTUAL]};
    return fnv1a(FNV_INICIO, datos, sizeof(datos));
}

void principal(void)
{
#ifdef CAMBIA_CODIGO
    cambiar_codigo();
#endif
#ifdef VACIA_CACHE
    vaciar_direcciones();
#endif
    volatile uint32_t *e = ESTADO;
    for (int i = 0; i < E_ULTIMO; i++)
        e[i] = 0;
    e[E_FIRMA_BLOQUE] = 0x50474331; /* 'PGC1' */
    e[E_VERSION] = 1;

    R32(PI_MASCARA) = 0; /* sin interrupciones del hardware */
    vi_iniciar();
    si_iniciar();
    sonido_iniciar();
    e[E_TONO] = 500;
    disco_iniciar();
    tarjeta_iniciar();
    fifo_iniciar();
    gx_iniciar();

    /* Z pulsado al arrancar también pide el modo de carga */
    Mando m;
    for (int i = 0; i < 3; i++)
        vi_esperar_campo();
    leer_mando(&m);
    if (m.botones & BOTON_Z)
        modo_carga = 1;
    e[E_MODO] = modo_carga ? 1 : 0;
    e[E_TRIANGULOS] = modo_carga ? triangulos_carga : 0;
    const uint32_t fondo = modo_carga ? C_FONDO_CARGA : C_FONDO;
    bp(BP_BORRADO_AR, 0xFF00 | (fondo >> 24));
    bp(BP_BORRADO_GB, (fondo >> 8) & 0xFFFF);
    bp(BP_BORRADO_Z, 0xFFFFFF);
    /* Borrado inicial del EFB (copia a un XFB que aún no se enseña) */
#ifdef PISA_COLA
    /* La copia cae encima de la cola de órdenes y lo que sigue está ya en ella, sin leer (Resident Evil): el fondo de siempre, que con
       la cola pisada se queda en rojo */
    bp(BP_BORRADO_AR, 0xFFC0);
    bp(BP_BORRADO_GB, 0);
    bp(BP_COPIA_DESTINO, FIFO_FIS >> 5);
    bp(BP_COPIA, 0x4803);
    for (int i = 0; i < 6; i++)
        bp(BP_BORRADO_Z, 0xFFFFFF);
    bp(BP_BORRADO_AR, 0xFF00 | (fondo >> 24));
    bp(BP_BORRADO_GB, (fondo >> 8) & 0xFFFF);
    /* Y se manda todo: la tubería va de 32 en 32 bytes */
    for (int i = 0; i < 14; i++)
        bp(BP_BORRADO_Z, 0xFFFFFF);
#else
    bp(BP_COPIA_DESTINO, XFB1_FIS >> 5);
    bp(BP_COPIA, 0x4803);
#endif

    uint32_t xfb = XFB1_FIS, botones_antes = 0, contador = e[E_TARJETA_ACTUAL];
    uint32_t guardado_visto = 0, guardado_mal = 0;
    for (uint32_t fotograma = 1;; fotograma++) {
        vi_esperar_campo();
        leer_mando(&m);
        const uint32_t nuevos = m.botones & ~botones_antes;
        botones_antes = m.botones;

        /* Tono: 1000 Hz mientras se mantiene A */
        const int alto = (m.botones & BOTON_A) != 0;
        if ((e[E_TONO] == 1000) != alto) {
            sonido_poner(alto ? tono_alto : tono_bajo);
            e[E_TONO] = alto ? 1000 : 500;
        }

        /* Start: guarda el contador + 1 en la tarjeta */
        if (nuevos & BOTON_START) {
            if (tarjeta_guardar(contador + 1)) {
                contador++;
                e[E_TARJETA_ACTUAL] = contador;
                e[E_GUARDADOS]++;
                guardado_visto = 60;
                guardado_mal = 0;
            } else {
                e[E_ERRORES] |= 4;
                guardado_mal = 1;
                guardado_visto = 0;
            }
        }

        /* Trabajo de procesador del modo de carga */
        if (modo_carga) {
            const uint32_t t0 = base_tiempo();
            e[E_SUMA_CPU] = trabajo_cpu(vueltas_carga, fotograma);
            e[E_TB_CPU] = base_tiempo() - t0;
        }

        /* ---- Dibujo ---- */
        tev_color();
        /* Fila de cuadrados de colores */
        cuadro(40, 40, 80, 80, C_ROJO);
        cuadro(140, 40, 80, 80, C_VERDE);
        cuadro(240, 40, 80, 80, C_AZUL);
        cuadro(340, 40, 80, 80, C_AMARILLO);
        /* Degradado de negro a blanco */
        degradado(40, 140, 256, 60, RGB(0, 0, 0), RGB(255, 255, 255));
        /* Triángulos del modo de carga */
        if (modo_carga) {
            uint32_t quedan = triangulos_carga;
            while (quedan) {
                const uint32_t n = quedan > 1000 ? 1000 : quedan; /* triángulos por orden */
                GX_U8(0x90);
                GX_U16(n * 3);
                for (uint32_t i = 0; i < n; i++) {
                    const uint32_t celda = (quedan - i) % 60;
                    const int x = 320 + (int)(celda % 10) * 10, y = 140 + (int)(celda / 10) * 10;
                    if (i & 1) {
                        vertice(x + 10, y, C_CARGA, 0, 0);
                        vertice(x + 10, y + 10, C_CARGA, 0, 0);
                        vertice(x, y + 10, C_CARGA, 0, 0);
                    } else {
                        vertice(x, y, C_CARGA, 0, 0);
                        vertice(x + 10, y, C_CARGA, 0, 0);
                        vertice(x, y + 10, C_CARGA, 0, 0);
                    }
                }
                quedan -= n;
            }
        }
        /* Botones */
        for (int i = 0; i < 12; i++)
            cuadro(40 + i * 48, 220, 40, 40, (m.botones & orden_botones[i]) ? C_ENCENDIDO : C_APAGADO);
        /* Palancas y gatillos */
        palanca(120, 360, m.px, m.py, C_AMARILLO);
        palanca(300, 360, m.cx, m.cy, C_NARANJA);
        gatillo(400, m.gl);
        gatillo(440, m.gr);
        /* Indicadores */
        {
            const uint32_t t = e[E_TARJETA];
            cuadro(490, 280, 50, 50, t == 0 ? C_GRIS : (t == 2 ? C_VERDE : (t == 3 ? C_AMARILLO : C_ROJO)));
            cuadro(550, 280, 50, 50, guardado_mal ? C_ROJO : (guardado_visto ? C_ENCENDIDO : C_APAGADO));
            cuadro(490, 340, 50, 50, alto ? C_CIAN : C_APAGADO);
            cuadro(550, 340, 50, 50, (e[E_DISCO] & 2) ? C_VERDE : C_ROJO);
            cuadro(490, 400, 50, 40, m.conectado ? C_VERDE : C_ROJO);
            cuadro(550, 400, 50, 40, modo_carga ? C_NARANJA : C_APAGADO);
        }
#ifdef CAMBIA_CODIGO
        /* El código cambiado al arrancar: verde si se usa tal como quedó en la memoria */
        e[E_CAMBIO] = valor_cambiable();
        cuadro(500, 450, 100, 24, e[E_CAMBIO] == 0x2222 ? C_VERDE : C_ROJO);
#endif
#ifdef DOS_DISCOS
        mirar_disco((nuevos & BOTON_Y) != 0);
        cuadro(500, 450, 100, 24, disco_puesto == 3 ? C_ROJO : disco_puesto == 2 ? C_VERDE : disco_puesto == 1 ? C_AZUL : C_GRIS);
#endif
#ifdef VACIA_CACHE
        cuadro(500, 450, 100, 24, vaciado ? C_VERDE : C_ROJO);
#endif
#ifdef COPIAS_SUELTAS
        copias_sueltas(fotograma);
#endif
#ifdef BORRADOS
        borrados(fondo);
#endif
#ifdef APARTE
        aparte(fotograma, fondo);
#endif
#ifdef JUNTAR
        juntar();
#endif
#ifdef PANORAMICO
        if (nuevos & BOTON_Y)
            panoramico_propio = !panoramico_propio;
        panoramico();
#endif
        if (guardado_visto)
            guardado_visto--;
        /* Contadores en bits: fotograma y tarjeta */
        bits(40, fotograma);
        bits(240, contador);
        /* Cuadrado con textura (o gris si no se pudo leer del disco) */
        if (e[E_DISCO] & 2) {
            tev_textura(FISICA(textura));
            cuadro(440, 40, 160, 160, RGB(255, 255, 255));
        } else {
            cuadro(440, 40, 160, 160, C_GRIS);
        }
        /* Profundidad: verde si la prueba de Z va bien */
        tev_color();
        profundidad(608, 40, 24, 80, C_VERDE, C_ROJO);
        /* Copia del EFB con paleta: verde si va bien */
        copia_con_paleta(608, 140, 24, 60);
        /* Alfa de destino constante a 0: verde si va bien */
        alfa_de_destino(612, 210, 24, 60);
        /* Caras que se descartan: verde si va bien */
        caras(612, 280, 24, 160);

        /* Copia al XFB, borrado y testigo */
        xfb = (xfb == XFB0_FIS) ? XFB1_FIS : XFB0_FIS;
        bp(BP_COPIA_DESTINO, xfb >> 5);
        bp(BP_COPIA, 0x4803); /* recorta arriba y abajo, borra, copia al XFB */
        const uint16_t testigo = (uint16_t)(fotograma & 0xFFFF);
        bp(BP_TESTIGO, testigo);
        fifo_vaciar();
        const uint32_t t0 = base_tiempo();
        while (R16(PE_TESTIGO) != testigo) {
            if (espera_pasada(t0, 1000)) {
                e[E_ERRORES] |= 1;
                break;
            }
        }
        e[E_TB_GPU] = base_tiempo() - t0;
        vi_poner_xfb(xfb);
#ifdef COPIAS_SUELTAS
        for (int i = 0; i < 6 && ES_PARADA(fotograma); i++)
            vi_esperar_campo();
        while (fotograma == PARADA_ULTIMA)
            vi_esperar_campo();
#endif

        e[E_FOTOGRAMAS] = fotograma;
        e[E_FIRMA] = firma();
        vaciar_cache((const void *)e, E_ULTIMO * 4);
    }
}
