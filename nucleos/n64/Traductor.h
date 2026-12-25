/* PuchiEmulator: traductor propio del procesador de la Nintendo 64 (R4300) a WebAssembly (v0.143.0).
 *
 * Lo que el intérprete (PuchiInterprete.h) ejecuta muchas veces se junta en regiones de bloques, cada una una función de
 * WebAssembly, con los registros en variables. Con los mismos ciclos que el intérprete en cada salto: el resultado tiene que
 * ser idéntico. Lo que no sabe hacer (registros de la consola, excepciones, memoria sin traducir) lo hace el intérprete:
 * la región sale antes de esa instrucción sin haberla empezado.
 *
 * Quien cambie la RAM por un camino nuevo tiene que avisar (puchi_tr_cambia), como hace invalidate_cached_code_hacktarux. */
#ifndef PUCHI_N64_TRADUCTOR_H
#define PUCHI_N64_TRADUCTOR_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Dónde está cada cosa de la consola */
struct puchi_tr_sitios
{
    int64_t *regs, *hi, *lo;
    uint32_t* cp0;             /* los registros del coprocesador 0 */
    uint64_t* latch;
    int* ciclos;               /* cp0.cycle_count */
    void* cp1;                 /* los de coma flotante, de 8 en 8 bytes */
    uint32_t *fcr31, *fcr0;
    const uint32_t *lut_r, *lut_w;  /* la memoria virtual, por páginas */
    uint8_t* ram;
    uint32_t ram_bytes;
    uint32_t por_instruccion;  /* cp0.count_per_op */
    int corriente;             /* como en puchi_tr_olvida */
};

/* Qué hay en cada dirección: por páginas, una palabra por instrucción */
#define PUCHI_TR_REGION UINT32_C(0x80000000) /* | casilla de la tabla de funciones << 10 | bloque de la región */
#define PUCHI_TR_VISTO UINT32_C(0x40000000)  /* | las veces que ha llegado el intérprete */
#define PUCHI_TR_NUNCA UINT32_C(0x20000000)  /* no se puede empezar aquí */
#define PUCHI_TR_VECES UINT32_C(0x00FFFFFF)
extern uint32_t* puchi_tr_paginas[0x100000];

/* Las líneas de 64 bytes de la RAM con código: 1, descifrado por el intérprete; 2, de una región */
extern uint8_t puchi_tr_marcas[(0x800000 >> 6) + 16];

extern int puchi_tr_activo;
extern uint32_t puchi_tr_calor, puchi_tr_pendientes;

void puchi_tr_empieza(const struct puchi_tr_sitios* sitios); /* al empezar un juego */
void puchi_tr_mira(uint32_t dir);     /* una dirección de la que no se sabe nada */
void puchi_tr_caliente(uint32_t dir); /* ha llegado a puchi_tr_calor */
void puchi_tr_no_entra(uint32_t dir); /* la región de aquí usa la coma flotante, y está apagada */
void puchi_tr_traduce(void);          /* si ya toca */
void puchi_tr_olvida(int corriente);  /* todo ha podido cambiar; si no, la RAM avisa a alguien y no se traduce */
void puchi_tr_cambia(uint32_t fisica, uint32_t bytes); /* se escribe en una línea marcada */
void puchi_tr_descifrado(uint32_t fisica, uint32_t bytes); /* el intérprete ha descifrado esto */
void puchi_tr_sin_descifrar(uint32_t fisica);              /* y lo de esta página ya no vale */
void puchi_tr_descifrada_virtual(uint32_t fisica);         /* por una dirección de la memoria virtual */
void puchi_tr_quita_pagina(uint32_t virtual_);             /* la memoria virtual: antes y después de cambiar una página */
void puchi_tr_pon_pagina(uint32_t virtual_);
extern uint32_t puchi_tr_version[0x800]; /* cambia con cada escritura en el código de una página */
/* Lo que hacen las regiones llamando: el estado, la interrupción de la hora, la TLB y la vuelta de una excepción. Con los
 * ciclos que hay y los que quedan; 0x7fffffff, que lo haga el intérprete */
struct r4300_core;
int puchi_tr_ayuda(struct r4300_core* r4300, uint32_t op, uint32_t valor, int quedan);
extern int puchi_tr_inseguro; /* la interrupción que toca es de cambiar el estado */
void puchi_tr_entradas(uint32_t cuantas, uint32_t a_medias);
double puchi_tr_medida(int que);
#ifdef PUCHI_N64_PORQUE
void puchi_tr_diag_paso(uint32_t desde, uint32_t r);
void puchi_tr_diag(uint32_t dir, uint32_t que); /* banco de pruebas: por qué se sale */
#endif
void puchi_tr_ajuste(int que, int valor);
void puchi_tr_de_nuevo(void); /* que el intérprete también olvide todo: llama a puchi_tr_olvida */

#ifdef __cplusplus
}
#endif
#endif
