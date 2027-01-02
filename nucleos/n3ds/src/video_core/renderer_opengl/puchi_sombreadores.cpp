// PuchiEmulator: sombreadores sin parar el juego (KHR_parallel_shader_compile) y su lista por juego
#ifdef __EMSCRIPTEN__

#include <cstdio>
#include <cstring>
#include <deque>
#include <algorithm>
#include <map>
#include <string>
#include <unordered_map>
#include <vector>
#include <emscripten.h>
#include <emscripten/html5_webgl.h>
#include <sys/stat.h>
#include <utility>
#include "common/puchi_motivo.h"
#include "common/puchi_reloj.h"
#include "common/puchi_pantallas.h"
#include "video_core/puchi_ahorro.h"
#include <fmt/format.h>
#include "common/hash.h"
#include "common/logging/log.h"
#include "common/zstd_compression.h"
#include "video_core/renderer_opengl/gl_shader_util.h"
#include "video_core/renderer_opengl/gl_state.h"
#include "video_core/renderer_opengl/gl_stream_buffer.h"
#include "video_core/renderer_opengl/puchi_sombreadores.h"

namespace OpenGL::Puchi {
namespace {
constexpr GLenum TERMINADO = 0x91B1; // COMPLETION_STATUS_KHR
constexpr u32 MAGIA = 0x31535550;    // PUS1
constexpr std::size_t MAX_PROGRAMAS = 800;

struct Sombreador {
    GLuint id = 0;
    GLenum tipo = 0;
    std::string texto;
    Enlaces enlaces;
};
struct UnPrograma {
    GLuint id = 0;
    bool listo = false;
    bool fallo = false;
    u64 vertices = 0, fragmentos = 0;
};
std::unordered_map<u64, Sombreador> sombreadores;
std::unordered_map<GLuint, u64> deId;
std::unordered_map<u64, UnPrograma> programas;
std::vector<u64> orden;        ///< Claves de los programas según se piden
std::deque<u64> pendientes;
int esperadas = 0;      ///< Imágenes con alguno en marcha
std::size_t vistos = 0; ///< Cuántos de los pendientes, desde el primero, han acabado ya
bool hayParalelo = false;
bool sinEsperar = true;
std::size_t guardados = 0;
EMSCRIPTEN_WEBGL_CONTEXT_HANDLE contexto = 0;
bool listaPuesta = false;

u64 Clave(u64 vertices, u64 fragmentos) {
    const std::array<u64, 2> d{vertices, fragmentos};
    return Common::ComputeHash64(d.data(), sizeof(d));
}

void Registrar(GLuint id, bool programa, const std::string* texto) {
    std::array<char, 2048> aviso{};
    if (programa)
        glGetProgramInfoLog(id, static_cast<GLsizei>(aviso.size()) - 1, nullptr, aviso.data());
    else
        glGetShaderInfoLog(id, static_cast<GLsizei>(aviso.size()) - 1, nullptr, aviso.data());
    if (aviso[0])
        LOG_ERROR(Render_OpenGL, "{} que no vale:\n{}", programa ? "Programa" : "Sombreador",
                  aviso.data());
    if (texto && aviso[0])
        LOG_DEBUG(Render_OpenGL, "{}", *texto);
}

/// Mira el resultado (aquí sí se espera, si no ha acabado) y une bloques y texturas con su sitio
void Terminar(UnPrograma& p) {
    p.listo = true;
    GLint ok = GL_FALSE;
    glGetProgramiv(p.id, GL_LINK_STATUS, &ok);
    const auto& v = sombreadores[p.vertices];
    const auto& f = sombreadores[p.fragmentos];
    if (ok != GL_TRUE) {
        p.fallo = true;
        puchiGl.fallidos++;
        Registrar(v.id, false, &v.texto);
        Registrar(f.id, false, &f.texto);
        Registrar(p.id, true, nullptr);
        return;
    }
    PuchiEnlazar(p.id, {&v.enlaces, &f.enlaces});
}

UnPrograma& Pedir(u64 vertices, u64 fragmentos) {
    const u64 clave = Clave(vertices, fragmentos);
    auto [it, nuevo] = programas.try_emplace(clave);
    auto& p = it->second;
    if (nuevo) {
        p.vertices = vertices;
        p.fragmentos = fragmentos;
        p.id = glCreateProgram();
        glAttachShader(p.id, sombreadores[vertices].id);
        glAttachShader(p.id, sombreadores[fragmentos].id);
        glLinkProgram(p.id);
        orden.push_back(clave);
        pendientes.push_back(clave);
        puchiGl.programas++;
    }
    return p;
}
} // Anonymous namespace

void ReiniciarSombreadores() {
    // Al cargar un estado, Azahar rehace todo el dibujo en el mismo contexto: los sombreadores valen igual. Hasta la v0.235.0 se
    // compilaban otra vez todos los de la lista, esperándolos, y los de antes se quedaban en la tarjeta gráfica
    const auto este = emscripten_webgl_get_current_context();
    if (este && este == contexto)
        return;
    contexto = este;
    listaPuesta = false;
    sombreadores.clear();
    deId.clear();
    programas.clear();
    orden.clear();
    pendientes.clear();
    vistos = 0;
    esperadas = 0;
    guardados = 0;
    hayParalelo = emscripten_webgl_enable_extension(emscripten_webgl_get_current_context(),
                                                    "KHR_parallel_shader_compile");
    puchiGl.sinEsperar = !sinEsperar ? 0 : hayParalelo ? 2 : 1;
}

GLuint Compilar(std::string_view texto, GLenum tipo) {
    const u64 clave = Common::ComputeHash64(texto.data(), texto.size());
    auto [it, nuevo] = sombreadores.try_emplace(clave);
    auto& s = it->second;
    if (nuevo) {
        const double t0 = emscripten_get_now();
        s.tipo = tipo;
        s.texto = texto;
        s.id = PuchiPedirSombreador(texto, tipo, s.enlaces);
        deId[s.id] = clave;
        const double ms = emscripten_get_now() - t0;
        puchiGl.msSombreadores += ms;
        puchiGl.msSombMax = std::max(puchiGl.msSombMax, ms);
    }
    return s.id;
}

GLuint Programa(GLuint vertices, GLuint fragmentos) {
    auto& p = Pedir(deId[vertices], deId[fragmentos]);
    if (!p.listo) {
        if (sinEsperar && hayParalelo) {
            puchiGl.saltados++;
            return 0;
        }
        const double t0 = emscripten_get_now();
        Terminar(p);
        puchiGl.msSombreadores += emscripten_get_now() - t0;
    }
    return p.fallo ? 0 : p.id;
}

void RevisarPendientes() {
    if (pendientes.empty())
        return;
    const double t0 = emscripten_get_now();
    if (hayParalelo) {
        // En Safari, lo primero que se le pide a un programa nuevo espera también a los demás que se estén compilando: paradas
        // de más de cuatro segundos en Super Mario 3D Land. Ninguno se estrena hasta que no queda otro en marcha, con un tope
        // de imágenes (v0.189.0, como en GameCube). Se preguntan en orden y no se vuelve a mirar lo que ya está
        while (vistos < pendientes.size() && emscripten_get_now() - t0 < 2) {
            GLint hecho = GL_FALSE;
            const auto& p = programas[pendientes[vistos]];
            if (!p.listo)
                glGetProgramiv(p.id, TERMINADO, &hecho);
            if (!p.listo && !hecho)
                break;
            vistos++;
        }
        if (vistos < pendientes.size()) {
            if (++esperadas < 90) {
                puchiGl.msSombreadores += emscripten_get_now() - t0;
                return;
            }
            // Los que ya están, delante, aunque haya otro que tarda (v0.203.0)
            const auto resto = std::stable_partition(pendientes.begin(), pendientes.end(), [](u64 c) {
                GLint hecho = GL_FALSE;
                const auto& p = programas[c];
                if (!p.listo)
                    glGetProgramiv(p.id, TERMINADO, &hecho);
                return p.listo || hecho;
            });
            vistos = static_cast<std::size_t>(resto - pendientes.begin());
        }
        while (vistos > 0 && emscripten_get_now() - t0 < 6) {
            auto& p = programas[pendientes.front()];
            if (!p.listo)
                Terminar(p);
            pendientes.pop_front();
            vistos--;
        }
        if (vistos == 0)
            esperadas = 0;
    }
    if (!hayParalelo)
        pendientes.clear();
    const double ms = emscripten_get_now() - t0;
    puchiGl.msSombreadores += ms;
    puchiGl.msSombMax = std::max(puchiGl.msSombMax, ms);
}

void PrepararLista() {
    if (std::exchange(listaPuesta, true))
        return;
    std::FILE* f = std::fopen(LISTA_SOMBREADORES, "rb");
    if (!f)
        return;
    const double t0 = emscripten_get_now();
    std::fseek(f, 0, SEEK_END);
    std::vector<u8> crudo(std::ftell(f));
    std::fseek(f, 0, SEEK_SET);
    const bool leido = std::fread(crudo.data(), 1, crudo.size(), f) == crudo.size();
    std::fclose(f);
    u32 magia = 0;
    if (!leido || crudo.size() < 8)
        return;
    std::memcpy(&magia, crudo.data(), 4);
    if (magia != MAGIA)
        return;
    const auto d = Common::Compression::DecompressDataZSTD({crudo.data() + 4, crudo.size() - 4});
    std::size_t k = 0;
    const auto entero = [&]() -> u32 {
        u32 v = 0;
        if (k + 4 <= d.size())
            std::memcpy(&v, d.data() + k, 4);
        k += 4;
        return v;
    };
    std::vector<u64> claves;
    const u32 ns = entero();
    for (u32 i = 0; i < ns && k < d.size(); i++) {
        const GLenum tipo = entero();
        const u32 n = entero();
        if (n > d.size() - std::min(k, d.size()))
            return;
        const std::string_view texto{reinterpret_cast<const char*>(d.data() + k), n};
        k += n;
        Compilar(texto, tipo);
        claves.push_back(Common::ComputeHash64(texto.data(), texto.size()));
    }
    const u32 np = entero();
    for (u32 i = 0; i < np && k < d.size(); i++) {
        const u32 v = entero(), g = entero();
        if (v < claves.size() && g < claves.size())
            Pedir(claves[v], claves[g]);
    }
    // Se esperan hasta 6 s; lo que quede se termina durante la partida
    while (!pendientes.empty() && emscripten_get_now() - t0 < 6000) {
        auto& p = programas[pendientes.front()];
        Terminar(p);
        pendientes.pop_front();
    }
    guardados = orden.size();
    puchiGl.lista = static_cast<double>(orden.size());
    puchiGl.msLista = emscripten_get_now() - t0;
}

/// Deja la lista en su fichero si hay programas nuevos. Devuelve cuántos lleva
extern "C" EMSCRIPTEN_KEEPALIVE int puchi_guardar_sombreadores() {
    if (orden.size() == guardados)
        return static_cast<int>(guardados);
    std::vector<u8> d;
    const auto entero = [&d](u32 v) {
        const auto* p = reinterpret_cast<const u8*>(&v);
        d.insert(d.end(), p, p + 4);
    };
    std::unordered_map<u64, u32> sitio;
    std::vector<u64> usados;
    // Los más recientes, si no caben todos
    const std::size_t desde = orden.size() > MAX_PROGRAMAS ? orden.size() - MAX_PROGRAMAS : 0;
    u32 buenos = 0;
    for (std::size_t i = desde; i < orden.size(); i++) {
        const auto& p = programas[orden[i]];
        if (p.fallo)
            continue;
        buenos++;
        for (const u64 c : {p.vertices, p.fragmentos}) {
            if (sitio.try_emplace(c, static_cast<u32>(usados.size())).second)
                usados.push_back(c);
        }
    }
    entero(static_cast<u32>(usados.size()));
    for (const u64 c : usados) {
        const auto& s = sombreadores[c];
        entero(s.tipo);
        entero(static_cast<u32>(s.texto.size()));
        d.insert(d.end(), s.texto.begin(), s.texto.end());
    }
    entero(buenos);
    for (std::size_t i = desde; i < orden.size(); i++) {
        const auto& p = programas[orden[i]];
        if (!p.fallo) {
            entero(sitio[p.vertices]);
            entero(sitio[p.fragmentos]);
        }
    }
    const auto z = Common::Compression::CompressDataZSTD(d, 1);
    ::mkdir("/sistema/sombreadores", 0777);
    std::FILE* f = std::fopen(LISTA_SOMBREADORES, "wb");
    if (!f)
        return -1;
    std::fwrite(&MAGIA, 1, 4, f);
    std::fwrite(z.data(), 1, z.size(), f);
    std::fclose(f);
    guardados = orden.size();
    return static_cast<int>(guardados);
}

// Qué imágenes pide el juego de vuelta, para el registro (v0.200.0): cada una hace esperar a la tarjeta gráfica
static std::map<std::string, int> leidas;
void ApuntarLectura(unsigned ancho, unsigned alto, std::string_view formato, unsigned dir) {
    if (leidas.size() >= 200)
        return;
    const auto& m = Common::puchi_motivo;
    leidas[m.quien == 'm' || m.quien == 'e' ? fmt::format("{}x{} {} {:08x} {} {:x}", ancho, alto, formato, dir, m.quien, m.bytes)
                                            : fmt::format("{}x{} {} {:08x} {} {}x{} {} {:x}", ancho, alto, formato, dir, m.quien, m.ancho, m.alto, m.formato, m.bytes)]++;
}
/// Las tres que más, desde la última vez
extern "C" EMSCRIPTEN_KEEPALIVE const char* puchi_lecturas() {
    static std::string s;
    s.clear();
    std::vector<std::pair<int, std::string>> orden;
    for (const auto& [k, n] : leidas)
        orden.push_back({-n, k});
    std::sort(orden.begin(), orden.end());
    for (std::size_t i = 0; i < orden.size() && i < 3; i++)
        s += fmt::format("{}{} veces {}", i ? ", " : "", -orden[i].first, orden[i].second);
    leidas.clear();
    return s.c_str();
}

/// Medidas del dibujo, por orden de PuchiGl
extern "C" EMSCRIPTEN_KEEPALIVE double puchi_gl(int i) {
    const double v[] = {puchiGl.dibujos,        puchiGl.triangulos, puchiGl.kb / 1024,
                        puchiGl.programas,      puchiGl.lecturas,   puchiGl.tablas,
                        puchiGl.copias,         puchiGl.sinAcelerar, puchiGl.mallas,
                        puchiGl.repetidas,      puchiGl.msDibujo,   puchiGl.msSombreadores,
                        puchiGl.msLecturas,     puchiGl.saltados,   puchiGl.fallidos,
                        puchiGl.sinEsperar,     puchiGl.lista,      puchiGl.msLista,
                        static_cast<double>(pendientes.size()), static_cast<double>(puchiGl.campo),
                        puchiGl.sinPintar,
                        static_cast<double>(Common::puchi_pantallas.compartidas), puchiGl.msSombMax,
                        static_cast<double>(Common::puchi_reloj.medidos), Common::puchi_reloj.ms[0], Common::puchi_reloj.ms[1],
                        Common::puchi_reloj.ms[2],  Common::puchi_reloj.ms[3], Common::puchi_reloj.ms[4],
                        Common::puchi_reloj.ms[5],  Common::puchi_reloj.ms[6], puchiGl.borrados, puchiGl.borradosJuntos,
                        static_cast<double>(VideoCore::puchi_ahorro.saltadas), static_cast<double>(VideoCore::puchi_ahorro.dibujosSaltados),
                        static_cast<double>(VideoCore::puchi_ahorro.rehechas), static_cast<double>(VideoCore::puchi_ahorro.ojos),
                        static_cast<double>(Common::puchi_reloj.veces), puchiGl.recolocadas};
    if (i == 22)
        puchiGl.msSombMax = 0; // la más larga desde la medida anterior
    return i >= 0 && i < static_cast<int>(std::size(v)) ? v[i] : 0;
}

/// «Ahorrar batería»: la mitad de las imágenes, sin dibujar
extern "C" EMSCRIPTEN_KEEPALIVE void puchi_ahorrar(int si) {
    VideoCore::puchi_ahorro.Pide(si != 0);
}

extern "C" EMSCRIPTEN_KEEPALIVE void puchi_sin_esperar(int si) {
    sinEsperar = si != 0;
    puchiGl.sinEsperar = !sinEsperar ? 0 : hayParalelo ? 2 : 1;
}
} // namespace OpenGL::Puchi

#endif
