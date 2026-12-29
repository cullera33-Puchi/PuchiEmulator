/*
 * Registros del hardware de GameCube que usa el disco de prueba.
 * Escrito desde cero a partir de la documentación pública del hardware (YAGCD) y de cómo lo
 * emula Dolphin; sin código ni cabeceras de Nintendo (ni libogc ni el SDK).
 *
 * Los registros se leen y escriben por la BAT 1 de datos (0xC0000000, sin caché): el hardware
 * empieza en la física 0x0C000000, así que queda en 0xCC000000.
 */
#ifndef PUCHI_GC_HW_H
#define PUCHI_GC_HW_H

#include <stdint.h>

#define R8(a) (*(volatile uint8_t *)(a))
#define R16(a) (*(volatile uint16_t *)(a))
#define R32(a) (*(volatile uint32_t *)(a))

/* Dirección física de un puntero de la BAT 0 (0x80000000) y al revés */
#define FISICA(p) ((uint32_t)(p) & 0x3FFFFFFF)
#define VIRTUAL(f) ((void *)((uint32_t)(f) | 0x80000000))

/* ---- Procesador de comandos (CP), 16 bits; la mitad baja va en la dirección menor ---- */
#define CP_ESTADO 0xCC000000
#define CP_CONTROL 0xCC000002
#define CP_BORRAR 0xCC000004
#define CP_BASE_L 0xCC000020
#define CP_BASE_H 0xCC000022
#define CP_FIN_L 0xCC000024
#define CP_FIN_H 0xCC000026
#define CP_ALTA_L 0xCC000028 /* marca de agua alta */
#define CP_ALTA_H 0xCC00002A
#define CP_BAJA_L 0xCC00002C /* marca de agua baja */
#define CP_BAJA_H 0xCC00002E
#define CP_DIST_L 0xCC000030 /* distancia entre lectura y escritura */
#define CP_DIST_H 0xCC000032
#define CP_ESCR_L 0xCC000034
#define CP_ESCR_H 0xCC000036
#define CP_LECT_L 0xCC000038
#define CP_LECT_H 0xCC00003A
#define CP_CTRL_LEER 0x0001     /* GPReadEnable */
#define CP_CTRL_ENLAZAR 0x0010  /* GPLinkEnable: la tubería escribe en la FIFO del CP */

/* ---- Motor de píxeles (PE) ---- */
#define PE_CONTROL 0xCC00100A
#define PE_TESTIGO 0xCC00100E

/* ---- Interfaz del procesador (PI), 32 bits ---- */
#define PI_CAUSA 0xCC003000
#define PI_MASCARA 0xCC003004
#define PI_FIFO_BASE 0xCC00300C
#define PI_FIFO_FIN 0xCC003010
#define PI_FIFO_ESCR 0xCC003014
#define PI_REINICIO 0xCC003024 /* bit 2 a cero: reinicia la unidad de disco */

/* ---- Interfaz de vídeo (VI), 16 bits; la mitad alta va en la dirección menor ---- */
#define VI_VTR 0xCC002000
#define VI_DCR 0xCC002002
#define VI_HTR0_H 0xCC002004
#define VI_HTR0_L 0xCC002006
#define VI_HTR1_H 0xCC002008
#define VI_HTR1_L 0xCC00200A
#define VI_VTO_H 0xCC00200C
#define VI_VTO_L 0xCC00200E
#define VI_VTE_H 0xCC002010
#define VI_VTE_L 0xCC002012
#define VI_BBOI_H 0xCC002014
#define VI_BBOI_L 0xCC002016
#define VI_BBEI_H 0xCC002018
#define VI_BBEI_L 0xCC00201A
#define VI_TFBL_H 0xCC00201C
#define VI_TFBL_L 0xCC00201E
#define VI_BFBL_H 0xCC002024
#define VI_BFBL_L 0xCC002026
#define VI_DI0_H 0xCC002030
#define VI_DI0_L 0xCC002032
#define VI_DI1_H 0xCC002034
#define VI_DI1_L 0xCC002036
#define VI_DI2_H 0xCC002038
#define VI_DI2_L 0xCC00203A
#define VI_DI3_H 0xCC00203C
#define VI_DI3_L 0xCC00203E
#define VI_IMAGEN 0xCC002048 /* PICCONF: STD (bits 0-7) y WPL (8-14) */
#define VI_ESCALA 0xCC00204A /* HSCALER */
#define VI_RELOJ 0xCC00206C  /* 0 = 27 MHz (entrelazado), 1 = 54 MHz (progresivo) */
#define VI_INT_ACTIVA 0x8000 /* IR_INT en la mitad alta de DIn */
#define VI_INT_MASCARA 0x1000

/* ---- DSP y DMA de sonido (AI), 16 bits ---- */
#define DSP_CONTROL 0xCC00500A
#define AI_DMA_INICIO_H 0xCC005030
#define AI_DMA_INICIO_L 0xCC005032
#define AI_DMA_CONTROL 0xCC005036 /* bit 15: activo; bits 0-14: bloques de 32 bytes */
#define AI_DMA_QUEDAN 0xCC00503A

/* ---- Interfaz de audio (AI), 32 bits ---- */
#define AI_CONTROL 0xCC006C00
#define AI_CONTROL_AIDFR 0x40 /* DMA a 32 kHz (0: 48 kHz) */

/* ---- Interfaz del disco (DI), 32 bits ---- */
#define DI_ESTADO 0xCC006000
#define DI_TAPA 0xCC006004
#define DI_CMD0 0xCC006008
#define DI_CMD1 0xCC00600C
#define DI_CMD2 0xCC006010
#define DI_DIR 0xCC006014
#define DI_LONG 0xCC006018
#define DI_CONTROL 0xCC00601C
#define DI_INMEDIATO 0xCC006020
#define DI_EST_DEINT 0x04 /* error */
#define DI_EST_TCINT 0x10 /* transferencia acabada */
#define DI_EST_BRKINT 0x40
#define DI_CTRL_EMPEZAR 0x01
#define DI_CTRL_DMA 0x02

/* ---- Interfaz serie (SI): mandos, 32 bits ---- */
#define SI_C0_SALIDA 0xCC006400
#define SI_C0_ENTRADA_H 0xCC006404
#define SI_C0_ENTRADA_L 0xCC006408
#define SI_SONDEO 0xCC006430
#define SI_COMCSR 0xCC006434
#define SI_ESTADO 0xCC006438
#define SI_ESTADO_WR 0x80000000

/* Botones en la mitad alta de la palabra de entrada (bits 16 a 31) */
#define BOTON_IZQUIERDA 0x0001
#define BOTON_DERECHA 0x0002
#define BOTON_ABAJO 0x0004
#define BOTON_ARRIBA 0x0008
#define BOTON_Z 0x0010
#define BOTON_R 0x0020
#define BOTON_L 0x0040
#define BOTON_A 0x0100
#define BOTON_B 0x0200
#define BOTON_X 0x0400
#define BOTON_Y 0x0800
#define BOTON_START 0x1000

/* ---- Interfaz de expansión (EXI), canal 0 = ranura A; 32 bits ---- */
#define EXI0_ESTADO 0xCC006800
#define EXI0_DIR 0xCC006804
#define EXI0_LONG 0xCC006808
#define EXI0_CONTROL 0xCC00680C
#define EXI0_DATOS 0xCC006810
#define EXI_EST_TCINT 0x0008
#define EXI_EST_DISP0 0x0080 /* CS del dispositivo 0 */
#define EXI_EST_EXT 0x1000   /* hay algo enchufado */
#define EXI_CTRL_EMPEZAR 0x01
#define EXI_CTRL_DMA 0x02
#define EXI_LEER 0x00
#define EXI_ESCRIBIR 0x04
#define EXI_LEER_ESCRIBIR 0x08

/* ---- Tubería de escritura agrupada: la FIFO de la GPU ---- */
#define TUBERIA 0xCC008000
#define GX_U8(x) (R8(TUBERIA) = (uint8_t)(x))
#define GX_U16(x) (R16(TUBERIA) = (uint16_t)(x))
#define GX_U32(x) (R32(TUBERIA) = (uint32_t)(x))
#define GX_F32(x) (*(volatile float *)TUBERIA = (float)(x))

/* ---- Utilidades del procesador ---- */
static inline uint32_t base_tiempo(void)
{
    uint32_t t;
    __asm__ volatile("mftb %0" : "=r"(t));
    return t;
}

/* La base de tiempos va a 40,5 MHz (bus de 162 MHz entre 4) */
#define TICS_MS 40500u

static inline void sincronizar(void) { __asm__ volatile("sync" ::: "memory"); }

/* Vacía la caché de datos de un trozo de memoria (antes y después de una DMA) */
static inline void vaciar_cache(const void *p, uint32_t n)
{
    uint32_t a = (uint32_t)p & ~31u;
    uint32_t fin = (uint32_t)p + n;
    for (; a < fin; a += 32)
        __asm__ volatile("dcbf 0,%0" ::"r"(a) : "memory");
    sincronizar();
}

#endif
