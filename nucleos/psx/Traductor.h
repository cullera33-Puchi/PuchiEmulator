/* PuchiEmulator: traductor propio del procesador de la PlayStation (R3000A) a WebAssembly. Lo que llama PCSX ReARMed. */
#pragma once

#ifdef __cplusplus
extern "C" {
#endif

struct psxRegisters;

/* Una marca por cada 64 bytes de la RAM (y sus espejos): si hay código traducido */
extern unsigned char puchi_marcas[0x200000 / 64];
/* Lo elige la app antes de arrancar el juego (pcsx_rearmed_puchi_traductor) */
extern int puchi_traductor;

/* Un paso del bucle: una región, o un bloque con el intérprete */
void puchi_bloque(struct psxRegisters* regs);
void puchi_ejecuta(struct psxRegisters *regs);
/* Se ha escrito en la memoria: si ha cambiado código traducido, se quita */
void puchi_limpia(unsigned dir, unsigned palabras);
/* Opciones del procesador cambiadas, estado cargado con otra configuración o reinicio: todo fuera */
void puchi_olvida(void);
/* Un salto por registro a una tabla de casos, visto en el intérprete */
void puchi_salto(unsigned pc, unsigned destino);

/* En psxinterpreter.c */
void puchi_interpreta(struct psxRegisters *regs);
void puchi_rara(struct psxRegisters *regs, unsigned op);

double puchi_medida(int cual);

#ifdef __cplusplus
}
#endif
