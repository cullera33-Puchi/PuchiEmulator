// Hilos cooperativos para Vita3K en un solo hilo del navegador.
//
// Vita3K usa un hilo del sistema por cada hilo del juego, más los suyos (dibujo, refresco de pantalla,
// temporizadores). Aquí cada uno es una pila de WebAssembly suspendida con JSPI y solo corre uno a la vez.
// Este fichero da las funciones de pthread, el reloj y las esperas que usa la biblioteca de C++, así que
// Vita3K no cambia. El tiempo es el de la consola: avanza con las instrucciones ejecutadas (pv_gastar) y,
// cuando todos duermen, salta al siguiente que tenga que despertar.
#include "hilos.h"

#include <emscripten.h>
#include <emscripten/stack.h>

#include <cassert>
#include <cerrno>
#include <climits>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <deque>
#include <pthread.h>
#include <sys/time.h>
#include <unistd.h>
#include <vector>

extern "C" {
void *pv_tp_principal(void);
void *pv_tp_nuevo(int tid);
void pv_tp_poner(void *p);
// En vita.js: suspende el hilo «yo» y sigue con «otro» (o lo empieza)
void pv_js_cambiar(int yo, int otro, int empezar);
void pv_js_despertar(int otro, int empezar);
void *__cxa_get_globals(void);
void _emscripten_stack_restore(uintptr_t p);
double emscripten_date_now(void);
}

namespace {
constexpr uint64_t NUNCA = UINT64_MAX;
constexpr size_t PILA = 4096 * 1024;
constexpr int MAX_CLAVES = 64;

struct Local {
    void *zona;
    size_t bytes;
};

struct Hilo {
    int id = 0;
    void *(*funcion)(void *) = nullptr;
    void *argumento = nullptr;
    void *resultado = nullptr;
    void *tp = nullptr;
    uint8_t *pila = nullptr;
    bool empezado = false, terminado = false, separado = false, listo = false, senal = false;
    uint64_t despertar = NUNCA; // hora a la que se despierta solo
    const void *espera = nullptr; // lo que espera: un cerrojo, una condición, el final de otro hilo
    const char *nombre = "";
    void *claves[MAX_CLAVES] = {};
    std::vector<uint8_t> locales;
    uint8_t cxa[8] = {};
};

std::vector<Hilo *> hilos; // por número; el 0 es el que llama desde JavaScript
std::deque<Hilo *> listos;
Hilo *actual = nullptr;
Hilo *difunto = nullptr; // su pila se suelta cuando ya no se usa
uint64_t reloj = 0;
uint64_t siguiente_despertar = NUNCA;
uint64_t base_real = 0; // microsegundos de 1970 al abrir

std::vector<Local> &locales() {
    static std::vector<Local> l;
    return l;
}
bool clave_usada[MAX_CLAVES];
void (*clave_fin[MAX_CLAVES])(void *);

void asegurar() {
    if (actual)
        return;
    static Hilo primero; // sin pedir memoria: quien la da puede preguntar aquí por el hilo
    actual = &primero;
    actual->tp = pv_tp_principal();
    actual->empezado = true;
    actual->nombre = "principal";
    hilos.push_back(actual);
    base_real = static_cast<uint64_t>(emscripten_date_now() * 1000.0);
}

void poner_listo(Hilo *h, bool delante = false) {
    if (h->listo || h->terminado)
        return;
    h->listo = true;
    h->despertar = NUNCA;
    h->espera = nullptr;
    if (delante)
        listos.push_front(h);
    else
        listos.push_back(h);
}

void despertar_a_los_que_toca() {
    if (reloj < siguiente_despertar)
        return;
    siguiente_despertar = NUNCA;
    for (Hilo *h : hilos) {
        if (!h || h->listo || h->despertar == NUNCA)
            continue;
        if (h->despertar <= reloj)
            poner_listo(h, h->id == 0);
        else if (h->despertar < siguiente_despertar)
            siguiente_despertar = h->despertar;
    }
}

Hilo *elegir() {
    despertar_a_los_que_toca();
    // La hora apuntada puede ser de un hilo al que ya han despertado antes: se mira otra vez
    while (listos.empty()) {
        if (siguiente_despertar == NUNCA) {
            fprintf(stderr, "Hilos parados: nadie puede seguir\n");
            pv_volcar_hilos();
            abort();
        }
        pv_cuentas.saltos_reloj++;
        reloj = siguiente_despertar;
        despertar_a_los_que_toca();
    }
    Hilo *h = listos.front();
    listos.pop_front();
    h->listo = false;
    return h;
}

void guardar(Hilo *h) {
    size_t n = 0;
    for (const Local &l : locales())
        n += l.bytes;
    if (h->locales.size() < n)
        h->locales.resize(n);
    size_t p = 0;
    for (const Local &l : locales()) {
        memcpy(h->locales.data() + p, l.zona, l.bytes);
        p += l.bytes;
    }
    memcpy(h->cxa, __cxa_get_globals(), 8);
}

void reponer(Hilo *h) {
    size_t p = 0;
    for (const Local &l : locales()) {
        if (p + l.bytes <= h->locales.size())
            memcpy(l.zona, h->locales.data() + p, l.bytes);
        else
            memset(l.zona, 0, l.bytes);
        p += l.bytes;
    }
    memcpy(__cxa_get_globals(), h->cxa, 8);
    pv_tp_poner(h->tp);
}

void soltar_difunto() {
    if (!difunto)
        return;
    free(difunto->pila);
    difunto->pila = nullptr;
    if (difunto->separado) {
        hilos[difunto->id] = nullptr;
        free(difunto->tp);
        delete difunto;
    }
    difunto = nullptr;
}

// El hilo actual ya está apuntado en lo que espera (o en la cola): sigue otro
void cambiar() {
    Hilo *yo = actual;
    Hilo *otro = elegir();
    if (otro == yo)
        return;
    pv_cuentas.cambios++;
    guardar(yo);
    const uintptr_t sp = emscripten_stack_get_current();
    const int empezar = !otro->empezado;
    otro->empezado = true;
    actual = otro;
    reponer(otro);
    pv_js_cambiar(yo->id, otro->id, empezar);
    // De vuelta: quien nos despierta ya ha puesto «actual» y lo nuestro
    _emscripten_stack_restore(sp);
    soltar_difunto();
}

void esperar(const void *que, uint64_t hasta) {
    actual->espera = que;
    actual->senal = false;
    actual->despertar = hasta;
    if (hasta < siguiente_despertar)
        siguiente_despertar = hasta;
    cambiar();
}

// Despierta a los que esperan «que»; devuelve cuántos
int avisar(const void *que, bool todos) {
    int n = 0;
    for (Hilo *h : hilos) {
        if (!h || h->espera != que || h->listo)
            continue;
        h->senal = true;
        poner_listo(h);
        n++;
        if (!todos)
            break;
    }
    return n;
}

struct Cerrojo {
    int tipo, dueno, veces, esperan;
};
Cerrojo *de(pthread_mutex_t *m) { return reinterpret_cast<Cerrojo *>(m); }

uint64_t reloj_de(const timespec *t) {
    const int64_t us = static_cast<int64_t>(t->tv_sec) * 1000000 + t->tv_nsec / 1000 - static_cast<int64_t>(base_real);
    // system_clock va en microsegundos: sin este margen se despertaría un poco antes de la hora
    return us <= 0 ? 0 : static_cast<uint64_t>(us) * 1000 + static_cast<uint64_t>(t->tv_nsec % 1000) + 2000;
}
} // namespace

extern "C" __attribute__((weak)) void __asan_init();
PvCuentas pv_cuentas;

uint64_t pv_reloj() { return reloj; }
void pv_gastar(uint64_t ns) { reloj += ns; }
int pv_hilo_actual() { return actual ? actual->id : 0; }
void pv_nombre_hilo(const char *nombre) {
    asegurar();
    actual->nombre = strdup(nombre);
}
void pv_local_de_hilo(void *zona, size_t bytes) { locales().push_back({ zona, bytes }); }

void pv_ceder() {
    asegurar();
    despertar_a_los_que_toca();
    if (listos.empty()) {
        // Nadie más puede seguir: quien espera dando vueltas necesita que pase el tiempo
        reloj += 1000;
        return;
    }
    poner_listo(actual);
    cambiar();
}

void pv_dormir_hasta(uint64_t ns) {
    asegurar();
    if (ns <= reloj) {
        pv_ceder();
        return;
    }
    esperar(nullptr, ns);
}

void pv_volcar_hilos() {
    fprintf(stderr, "Hilos (reloj %llu us, %llu cambios):\n", reloj / 1000, pv_cuentas.cambios);
    for (Hilo *h : hilos) {
        if (h && !h->terminado)
            fprintf(stderr, "  %d %s%s%s espera %p hasta %lld us\n", h->id, h->nombre, h == actual ? " (actual)" : "", h->listo ? " listo" : "",
                h->espera, h->despertar == NUNCA ? -1ll : static_cast<long long>(h->despertar / 1000));
    }
}

extern "C" {
// La primera función de cada hilo, en su propia pila
__attribute__((noinline)) static void cuerpo(Hilo *h) {
    soltar_difunto();
    h->resultado = h->funcion(h->argumento);
    for (int i = 0; i < MAX_CLAVES; i++)
        if (clave_usada[i] && clave_fin[i] && h->claves[i]) {
            void *v = h->claves[i];
            h->claves[i] = nullptr;
            clave_fin[i](v);
        }
    h->terminado = true;
    pv_cuentas.vivos--;
    avisar(h, true);
    Hilo *otro = elegir();
    const int empezar = !otro->empezado;
    otro->empezado = true;
    difunto = h;
    actual = otro;
    reponer(otro);
    pv_js_despertar(otro->id, empezar);
}

EMSCRIPTEN_KEEPALIVE void pv_hilo_inicio(int id) {
    Hilo *h = hilos[id];
    _emscripten_stack_restore(reinterpret_cast<uintptr_t>(h->pila) + PILA - 64);
    cuerpo(h);
}

// ---------------------------------------------------------------- pthread

int pthread_create(pthread_t *t, const pthread_attr_t *, void *(*f)(void *), void *arg) {
    asegurar();
    size_t id = 1;
    while (id < hilos.size() && hilos[id])
        id++;
    if (id == hilos.size())
        hilos.push_back(nullptr);
    Hilo *h = new Hilo;
    h->id = static_cast<int>(id);
    h->funcion = f;
    h->argumento = arg;
    h->pila = static_cast<uint8_t *>(aligned_alloc(64, PILA));
    h->tp = pv_tp_nuevo(h->id + 1);
    hilos[id] = h;
    *t = reinterpret_cast<pthread_t>(h->tp);
    pv_cuentas.vivos++;
    if (pv_cuentas.vivos > pv_cuentas.maximo)
        pv_cuentas.maximo = pv_cuentas.vivos;
    poner_listo(h);
    return 0;
}

static Hilo *hilo_de(pthread_t t) {
    for (Hilo *h : hilos)
        if (h && h->tp == reinterpret_cast<void *>(t))
            return h;
    return nullptr;
}

int pthread_join(pthread_t t, void **r) {
    asegurar();
    Hilo *h = hilo_de(t);
    if (!h)
        return ESRCH;
    while (!h->terminado)
        esperar(h, NUNCA);
    if (r)
        *r = h->resultado;
    if (difunto == h)
        soltar_difunto();
    hilos[h->id] = nullptr;
    free(h->pila);
    free(h->tp);
    delete h;
    return 0;
}

int pthread_detach(pthread_t t) {
    Hilo *h = hilo_de(t);
    if (!h)
        return ESRCH;
    h->separado = true;
    if (h->terminado && difunto != h) {
        hilos[h->id] = nullptr;
        free(h->pila);
        free(h->tp);
        delete h;
    }
    return 0;
}

int pthread_mutexattr_init(pthread_mutexattr_t *a) {
    memset(a, 0, sizeof *a);
    return 0;
}
int pthread_mutexattr_settype(pthread_mutexattr_t *a, int tipo) {
    *reinterpret_cast<int *>(a) = tipo;
    return 0;
}
int pthread_mutexattr_destroy(pthread_mutexattr_t *) { return 0; }
int pthread_mutex_init(pthread_mutex_t *m, const pthread_mutexattr_t *a) {
    memset(m, 0, sizeof *m);
    de(m)->tipo = a ? *reinterpret_cast<const int *>(a) : 0;
    return 0;
}
int pthread_mutex_destroy(pthread_mutex_t *) { return 0; }

int pthread_mutex_lock(pthread_mutex_t *m) {
    asegurar();
    Cerrojo *c = de(m);
    const int yo = actual->id + 1;
    if (c->dueno == yo) {
        if (c->tipo == PTHREAD_MUTEX_RECURSIVE) {
            c->veces++;
            return 0;
        }
        fprintf(stderr, "Cerrojo %p pedido dos veces por el hilo %d (%s)\n", m, actual->id, actual->nombre);
        abort();
    }
    while (c->dueno) {
        c->esperan++;
        esperar(m, NUNCA);
        c->esperan--;
    }
    c->dueno = yo;
    c->veces = 1;
    return 0;
}

int pthread_mutex_trylock(pthread_mutex_t *m) {
    asegurar();
    Cerrojo *c = de(m);
    const int yo = actual->id + 1;
    if (c->dueno == yo && c->tipo == PTHREAD_MUTEX_RECURSIVE) {
        c->veces++;
        return 0;
    }
    if (c->dueno)
        return EBUSY;
    c->dueno = yo;
    c->veces = 1;
    return 0;
}

int pthread_mutex_unlock(pthread_mutex_t *m) {
    Cerrojo *c = de(m);
    if (c->veces > 1) {
        c->veces--;
        return 0;
    }
    c->veces = 0;
    c->dueno = 0;
    if (c->esperan)
        avisar(m, false);
    return 0;
}

int pthread_cond_init(pthread_cond_t *c, const pthread_condattr_t *) {
    memset(c, 0, sizeof *c);
    return 0;
}
int pthread_cond_destroy(pthread_cond_t *) { return 0; }
int pthread_cond_wait(pthread_cond_t *c, pthread_mutex_t *m) {
    pthread_mutex_unlock(m);
    esperar(c, NUNCA);
    pthread_mutex_lock(m);
    return 0;
}
int pthread_cond_timedwait(pthread_cond_t *c, pthread_mutex_t *m, const timespec *t) {
    asegurar();
    const uint64_t hasta = reloj_de(t);
    pthread_mutex_unlock(m);
    bool senal = false;
    if (hasta > reloj) {
        esperar(c, hasta);
        senal = actual->senal;
    } else {
        pv_ceder();
    }
    pthread_mutex_lock(m);
    return senal ? 0 : ETIMEDOUT;
}
int pthread_cond_signal(pthread_cond_t *c) {
    avisar(c, false);
    return 0;
}
int pthread_cond_broadcast(pthread_cond_t *c) {
    avisar(c, true);
    return 0;
}

int pthread_key_create(pthread_key_t *k, void (*fin)(void *)) {
    for (int i = 1; i < MAX_CLAVES; i++)
        if (!clave_usada[i]) {
            clave_usada[i] = true;
            clave_fin[i] = fin;
            *k = i;
            return 0;
        }
    return EAGAIN;
}
int pthread_key_delete(pthread_key_t k) {
    clave_usada[k] = false;
    return 0;
}
void *pthread_getspecific(pthread_key_t k) {
    if (!actual)
        return nullptr;
    if (__asan_init && !actual->claves[k] && k == 0)
        return hilos[0]->claves[k]; // solo con el comprobador de memoria
    return actual->claves[k];
}
int pthread_setspecific(pthread_key_t k, const void *v) {
    asegurar();
    actual->claves[k] = const_cast<void *>(v);
    return 0;
}
int pthread_once(pthread_once_t *o, void (*f)(void)) {
    if (!*o) {
        *o = 1;
        f();
    }
    return 0;
}
int pthread_equal(pthread_t a, pthread_t b) { return a == b; }

// ---------------------------------------------------------------- reloj y esperas

int clock_gettime(clockid_t cual, timespec *t) {
    asegurar();
    // Preguntar la hora también cuesta: un bucle que solo mira el reloj tiene que ver que avanza
    reloj += 50;
    const uint64_t ns = cual == CLOCK_REALTIME ? base_real % 1000000 * 1000 + reloj : reloj + 1000000000ull;
    t->tv_sec = static_cast<time_t>(ns / 1000000000ull + (cual == CLOCK_REALTIME ? base_real / 1000000 : 0));
    t->tv_nsec = static_cast<long>(ns % 1000000000ull);
    return 0;
}
int gettimeofday(timeval *tv, void *) {
    timespec t;
    clock_gettime(CLOCK_REALTIME, &t);
    tv->tv_sec = t.tv_sec;
    tv->tv_usec = t.tv_nsec / 1000;
    return 0;
}
time_t time(time_t *p) {
    timespec t;
    clock_gettime(CLOCK_REALTIME, &t);
    if (p)
        *p = t.tv_sec;
    return t.tv_sec;
}
int nanosleep(const timespec *t, timespec *) {
    asegurar();
    pv_dormir_hasta(reloj + static_cast<uint64_t>(t->tv_sec) * 1000000000ull + static_cast<uint64_t>(t->tv_nsec));
    return 0;
}
int usleep(useconds_t us) {
    asegurar();
    pv_dormir_hasta(reloj + us * 1000ull);
    return 0;
}
int sched_yield(void) {
    pv_ceder();
    return 0;
}
}

