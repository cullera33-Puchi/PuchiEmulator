/*
 * Cargador (apploader) propio del disco de prueba de GameCube.
 * Escrito desde cero; no se parece al de Nintendo más que en el protocolo que espera el IPL
 * (y Dolphin cuando se salta el IPL): el IPL copia este código del disco (0x2460) a 0x81200000,
 * llama a entrada() para saber dónde están las otras tres funciones, llama a iniciar() con
 * una función para escribir mensajes, llama a principal() hasta que devuelve 0 (cada vez que
 * devuelve 1 lee del disco lo que pide: desplazamiento, dirección y longitud) y, al final,
 * llama a cerrar(), que devuelve dónde empieza el programa.
 *
 * Lo que pide, en orden: la cabecera del disco (desplazamientos del DOL y de la FST), la
 * cabecera del DOL, cada sección del DOL en su dirección y la FST al final de la memoria
 * (su dirección queda en 0x80000038 y su tamaño máximo en 0x8000003C, como en el IPL).
 */
#include <stdint.h>

typedef void (*FuncionInforme)(const char *mensaje, ...);

static uint32_t cabecera[8] __attribute__((aligned(32))); /* disco 0x420: DOL, FST, tamaño, máximo */
static uint8_t dol[0x100] __attribute__((aligned(32)));
static uint32_t paso;
static uint32_t seccion;
static FuncionInforme informe;

static uint32_t leer32(const uint8_t *p)
{
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3];
}

static void vaciar_cache(const void *p, uint32_t n)
{
    uint32_t a = (uint32_t)p & ~31u;
    for (; a < (uint32_t)p + n; a += 32)
        __asm__ volatile("dcbf 0,%0" ::"r"(a) : "memory");
    __asm__ volatile("sync" ::: "memory");
}

static void iniciar(FuncionInforme f)
{
    informe = f;
    paso = 0;
    seccion = 0;
    if (informe)
        informe("PuchiEmulator: cargador propio del disco de prueba\n");
}

static int pedir(uint32_t *dir, uint32_t *longitud, uint32_t *desplazamiento, void *destino,
                 uint32_t n, uint32_t d)
{
    vaciar_cache(destino, n);
    *dir = (uint32_t)destino;
    *longitud = (n + 31) & ~31u;
    *desplazamiento = d;
    return 1;
}

static int principal(uint32_t *dir, uint32_t *longitud, uint32_t *desplazamiento)
{
    switch (paso) {
    case 0:
        paso = 1;
        return pedir(dir, longitud, desplazamiento, cabecera, sizeof(cabecera), 0x420);
    case 1:
        paso = 2;
        return pedir(dir, longitud, desplazamiento, dol, sizeof(dol), cabecera[0]);
    case 2:
        /* Las 18 secciones del DOL: 7 de código y 11 de datos, con desplazamiento,
         * dirección y tamaño en tablas seguidas */
        while (seccion < 18) {
            const uint32_t i = seccion++;
            const uint32_t d = leer32(dol + i * 4);
            const uint32_t a = leer32(dol + 0x48 + i * 4);
            const uint32_t t = leer32(dol + 0x90 + i * 4);
            if (t != 0 && d != 0)
                return pedir(dir, longitud, desplazamiento, (void *)a, t, cabecera[0] + d);
        }
        paso = 3;
        {
            /* La FST, al final de los 24 MB */
            const uint32_t maximo = (cabecera[3] + 31) & ~31u;
            const uint32_t fst = (0x81800000u - maximo) & ~31u;
            *(volatile uint32_t *)0x80000038 = fst;
            *(volatile uint32_t *)0x8000003C = cabecera[3];
            vaciar_cache((void *)0x80000020, 0x20);
            return pedir(dir, longitud, desplazamiento, (void *)fst, cabecera[2], cabecera[1]);
        }
    default:
        return 0;
    }
}

static uint32_t cerrar(void)
{
    if (informe)
        informe("PuchiEmulator: arranca el programa\n");
    return leer32(dol + 0xE0);
}

/* Punto de entrada: deja las tres funciones donde dice el IPL */
__attribute__((section(".text.entrada"))) void entrada(void (**ini)(FuncionInforme),
                                                       int (**pri)(uint32_t *, uint32_t *, uint32_t *),
                                                       uint32_t (**cer)(void))
{
    *ini = iniciar;
    *pri = principal;
    *cer = cerrar;
}
