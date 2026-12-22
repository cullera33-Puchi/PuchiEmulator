// El bloque «struct pthread» de cada hilo cooperativo: musl guarda ahí el idioma y poco más
#include "pthread_impl.h"
#include <stdlib.h>
#include <string.h>

static struct pthread principal;
static struct pthread *actual = &principal;

uintptr_t __get_tp(void) { return (uintptr_t)actual; }
pthread_t emscripten_main_runtime_thread_id(void) { return &principal; }

__attribute__((constructor(101))) static void iniciar(void) {
  principal.locale = &libc.global_locale;
  principal.tid = 1;
}

void *pv_tp_principal(void) { return &principal; }
void *pv_tp_nuevo(int tid) {
  struct pthread *p = calloc(1, sizeof *p);
  p->locale = &libc.global_locale;
  p->tid = tid;
  return p;
}
void pv_tp_poner(void *p) { actual = p; }
