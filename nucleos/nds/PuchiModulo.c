// PuchiEmulator: los módulos de WebAssembly del traductor del ARM9 (PuchiArm9.cpp)
#include <emscripten.h>

EM_JS_DEPS(puchi_arm9, "$wasmTable");
EM_JS(void, puchiArm9Quitar, (const unsigned* p, int n), {
    for (let i = 0; i < n; i++) wasmTable.set(HEAPU32[(p >> 2) + i], null);
});
EM_JS(int, puchiArm9Instanciar, (const unsigned char* p, int n, const unsigned* ayudas, int nAyudas, int tabla), {
    try {
        if (wasmTable.length < tabla) wasmTable.grow(tabla - wasmTable.length + 512);
        if (!Module.puchiArm9Importa) {
            const e = { m: wasmMemory, t: wasmTable };
            for (let i = 0; i < nAyudas; i++) e['f' + i] = wasmTable.get(HEAPU32[(ayudas >> 2) + i]);
            Module.puchiArm9Importa = { e };
        }
        new WebAssembly.Instance(new WebAssembly.Module(HEAPU8.slice(p, p + n)), Module.puchiArm9Importa);
        return 1;
    } catch (x) {
        err('[traductor] ' + x);
        if (Module.puchiModuloMalo) Module.puchiModuloMalo(HEAPU8.slice(p, p + n));
        return 0;
    }
});
EM_JS(int, puchiArm9Tabla, (), { return wasmTable.length; });

void puchi_modulo_quitar(const unsigned* casillas, int n) { puchiArm9Quitar(casillas, n); }
int puchi_modulo_poner(const unsigned char* p, int n, const unsigned* ayudas, int nAyudas, int tabla) { return puchiArm9Instanciar(p, n, ayudas, nAyudas, tabla); }
int puchi_modulo_tabla(void) { return puchiArm9Tabla(); }
