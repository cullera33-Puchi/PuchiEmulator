// Lo mínimo que piden libctru y newlib para el programa de prueba (propio)
#include <3ds.h>
#include <errno.h>
#include <string.h>
#include <sys/reent.h>
#include <malloc.h>

u32 __ctru_heap, __ctru_linear_heap;
u32 __ctru_heap_size = 4 << 20, __ctru_linear_heap_size = 24 << 20;
static u8 *monton, *finMonton;
char *fake_heap_start, *fake_heap_end;
Result __sync_init(void);
u32 __apt_appid = 0x300, __system_runflags = 0; void *__service_ptr = 0;
extern u8 __tdata_lma[], __tdata_lma_end[], __tls_start[], __tls_end[];

// Datos propios de cada hilo: los de libctru van en la zona del hilo (ver internal.h de libctru)
typedef struct { u32 magic; void *hilo; struct _reent *reent; void *tls; u32 fsMagic; Handle fs; bool espera; } Vars;
static void ponerVars(Vars *v, void *hilo, struct _reent *r, void *tls) {
  v->magic = 0x21545624; v->hilo = hilo; v->reent = r; v->tls = (u8 *)tls - 8; v->espera = false;
}
struct Thread_tag { Handle handle; ThreadFunc ep; void *arg; int rc; bool detached, finished; struct _reent reent; void *stacktop; };
void initThreadVars(struct Thread_tag *t) { ponerVars(getThreadLocalStorage(), t, t ? &t->reent : _impure_ptr, t ? t->stacktop : __tls_start); }

void *_sbrk(ptrdiff_t n) {
  u8 *a = monton;
  if (a + n > finMonton) { errno = ENOMEM; return (void *)-1; }
  monton += n;
  return a;
}
void _exit(int c) { svcExitProcess(); for (;;); }
int _kill(int a, int b) { return -1; }
int _getpid(void) { return 1; }
int _write(int f, const void *d, size_t n) { svcOutputDebugString(d, n); return n; }
int _read(int f, void *d, size_t n) { return 0; }
int _close(int f) { return -1; }
int _isatty(int f) { return 1; }
int _fstat(int f, void *s) { return -1; }
off_t _lseek(int f, off_t o, int w) { return 0; }

void arranque(void) {
  memcpy(__tls_start, __tdata_lma, __tdata_lma_end - __tdata_lma);
  initThreadVars(NULL);
  __sync_init();
  svcControlMemory(&__ctru_heap, OS_HEAP_AREA_BEGIN, 0, __ctru_heap_size, MEMOP_ALLOC, MEMPERM_READWRITE);
  svcControlMemory(&__ctru_linear_heap, 0, 0, __ctru_linear_heap_size, MEMOP_ALLOC_LINEAR, MEMPERM_READWRITE);
  mappableInit(OS_MAP_AREA_BEGIN, OS_MAP_AREA_END);
  monton = (u8 *)__ctru_heap; finMonton = monton + __ctru_heap_size;
  fake_heap_start = (char *)monton; fake_heap_end = (char *)finMonton;
}
