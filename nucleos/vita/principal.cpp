// Punto de entrada de Vita3K para PuchiEmulator: sin ventana, sin escritorio y sin hilos del sistema.
// La app llama a pv_iniciar una vez, pv_abrir con la carpeta del juego y pv_fotograma en cada imagen.
#include <dynarmic/backend/wasm/medidas.h>
#include "interface.h"

#include "hilos/hilos.h"

#include <app/functions.h>
#include <audio/state.h>
#include <config/functions.h>
#include <config/state.h>
#include <cpu/impl/dynarmic_cpu.h>
#include <cpu/state.h>
#include <ctrl/state.h>
#include <display/functions.h>
#include <display/state.h>
#include <emuenv/state.h>
#include <io/functions.h>
#include <io/state.h>
#include <io/vfs.h>
#include <kernel/state.h>
#include <mem/state.h>
#include <modules/module_parent.h>
#include <packages/sfo.h>
#include <renderer/frame_host.h>
#include <renderer/functions.h>
#include <renderer/state.h>
#include <touch/state.h>
#include <util/fs.h>
#include <util/log.h>

#include <spdlog/sinks/base_sink.h>
#include <spdlog/spdlog.h>

#include <emscripten.h>
#include <emscripten/html5.h>

#include <exception>
#include <memory>

#include "gl/gl_web.h"

extern unsigned puchi_vueltas_de_espera; // dynarmic_cpu.cpp

void pv_mezclar(AudioState &estado, int16_t *salida, int n);
void puchi_cpu_locals();
namespace renderer {
extern double web_ms_translate, web_ms_link, web_ms_texture;
void puchi_locals();
}

namespace {
constexpr uint64_t NS_VBLANK = 1000000000ull / 60;

class Marco final : public renderer::FrameHost {
public:
    EMSCRIPTEN_WEBGL_CONTEXT_HANDLE contexto = 0;
    int ancho = 960, alto = 544;
    uint32_t presentadas = 0;
    renderer::DisplayHandle handle() const override { return {}; }
    int drawable_width() const override { return ancho; }
    int drawable_height() const override { return alto; }
    std::vector<std::string> font_dirs() const override { return {}; }
    void *get_proc_address(const char *nombre) const override { return pv_gl_funcion(nombre); }
    bool make_current() override { return emscripten_webgl_make_context_current(contexto) == EMSCRIPTEN_RESULT_SUCCESS; }
    void swap_buffers() override {
        pv_gl_vacia();
        presentadas++;
    }
    bool set_vsync(bool) override { return true; }
};

// El registro de Vita3K, línea a línea a la consola de la app
class Consola final : public spdlog::sinks::base_sink<spdlog::details::null_mutex> {
protected:
    void sink_it_(const spdlog::details::log_msg &m) override {
        spdlog::memory_buf_t b;
        formatter_->format(m, b);
        fwrite(b.data(), 1, b.size(), m.level >= spdlog::level::warn ? stderr : stdout);
    }
    void flush_() override {}
};

std::unique_ptr<EmuEnvState> env;
Marco marco;
Root rutas;
uint64_t siguiente_imagen = 0;
bool abierto = false;
int16_t sonido[2 * 1024];
} // namespace

extern "C" {
EMSCRIPTEN_KEEPALIVE int pv_iniciar(const char *raiz, int nivel_registro) {
    auto registro = std::make_shared<spdlog::logger>("vita", std::make_shared<Consola>());
    registro->set_pattern("[%n] %l: %v");
    registro->set_level(static_cast<spdlog::level::level_enum>(nivel_registro));
    spdlog::set_default_logger(registro);
    // Las llamadas cortas a la consola, sin salir del código traducido
    puchi_directa = is_short_import;
    puchi_importa = [](Dynarmic::A32::UserCallbacks *cb, bool para) { return DynarmicCPU::import_inside(cb, para); };

    const fs::path base = raiz;
    rutas.set_static_assets_path(base);
    rutas.set_vita_fs_path(base / "vita");
    rutas.set_log_path(base / "tmp");
    rutas.set_config_path(base / "tmp");
    rutas.set_shared_path(base / "tmp");
    rutas.set_cache_path(base / "cache");
    rutas.set_patch_path(base / "parches");
    rutas.set_cheat_path(base / "trucos");
    for (const char *c : { "vita", "tmp", "cache", "parches", "trucos" })
        fs::create_directories(base / c);

    puchi_cpu_locals();
    renderer::puchi_locals();
    env = std::make_unique<EmuEnvState>();
    Config cfg;
    cfg.config_path = base / "tmp" / "config.yml";
    cfg.backend_renderer = "OpenGL";
    cfg.audio_backend = "SDL";
    cfg.console = true;
    cfg.log_level = nivel_registro;
    cfg.vita_fs_path = "";
    cfg.disable_mask_bit = true; // WebGL no escribe imágenes desde el sombreador
    cfg.async_pipeline_compilation = false;
    cfg.check_for_updates = false;
    cfg.show_compile_shaders = false;
    cfg.sys_lang = SCE_SYSTEM_PARAM_LANG_SPANISH;
    if (!app::init(*env, cfg, rutas)) {
        LOG_ERROR("No se ha podido preparar la consola");
        return 0;
    }
    init_libraries(*env);
    // Un usuario, siempre el 00: las partidas van en ux0/user/00/savedata
    app::load_users(*env);
    app::ensure_current_user(*env);
    env->touch.renderer_focused = true;
    return 1;
}

static int abrir(const std::string &carpeta) {
    env->io.app_path = carpeta;
    vfs::FileBuffer sfo;
    if (!vfs::read_app_file(sfo, env->vita_fs_path, carpeta, "sce_sys/param.sfo")) {
        LOG_ERROR("Falta sce_sys/param.sfo");
        return 0;
    }
    sfo::get_param_info(env->app_info, sfo, env->cfg.sys_lang);
    env->io.title_id = env->app_info.app_title_id;
    env->io.addcont = env->app_info.app_addcont;
    env->io.content_id = env->app_info.app_content_id;
    env->io.savedata = env->app_info.app_savedata;
    env->current_app_title = env->app_info.app_title;
    app::set_current_config(*env, carpeta);

    EmscriptenWebGLContextAttributes a;
    emscripten_webgl_init_context_attributes(&a);
    a.alpha = false;
    a.depth = a.stencil = a.antialias = false;
    a.majorVersion = 2;
    a.minorVersion = 0;
    a.enableExtensionsByDefault = true;
    marco.contexto = emscripten_webgl_create_context("#vita", &a);
    if (marco.contexto <= 0) {
        LOG_ERROR("Sin WebGL 2");
        return 0;
    }
    marco.make_current();
    if (!renderer::init(marco, env->renderer, env->backend_renderer, env->cfg, env->get_root_paths()))
        return 0;
    app::apply_renderer_config(*env);
    if (!app::late_init(*env))
        return 0;

    int32_t principal = 0;
    const AppLaunchRequest peticion{ .app_path = carpeta };
    if (load_app(principal, *env, peticion) != Success)
        return 0;
    env->renderer->set_app(env->io.title_id.c_str(), env->self_name.c_str());
    app::prepare_game_launch_overlay(*env); // los sombreadores de la vez anterior, si la app los ha dejado
    env->renderer->precompile_bg_path.clear();
    if (run_app(*env, principal, peticion) != Success)
        return 0;
    renderer::start_render_thread(*env->renderer, env->display, env->gxm, env->mem, env->cfg);
    siguiente_imagen = pv_reloj() + NS_VBLANK;
    abierto = true;
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pv_abrir(const char *carpeta) {
    try {
        return abrir(carpeta);
    } catch (const std::exception &e) {
        LOG_ERROR("Excepción al abrir: {}", e.what());
        return 0;
    }
}

// Hace correr la consola hasta el siguiente refresco de pantalla
EMSCRIPTEN_KEEPALIVE int pv_fotograma() {
    if (!abierto)
        return 0;
    const uint32_t antes = marco.presentadas;
    pv_dormir_hasta(siguiente_imagen);
    siguiente_imagen += NS_VBLANK;
    return marco.presentadas - antes;
}

EMSCRIPTEN_KEEPALIVE int16_t *pv_sonido(int n) {
    if (n > 1024)
        n = 1024;
    pv_mezclar(env->audio, sonido, n);
    return sonido;
}

EMSCRIPTEN_KEEPALIVE void pv_mando(uint32_t botones, float lx, float ly, float rx, float ry) {
    auto &k = env->ctrl.keyboard_state;
    k.buttons = botones;
    k.buttons_ext = botones;
    k.axes[0] = lx;
    k.axes[1] = ly;
    k.axes[2] = rx;
    k.axes[3] = ry;
}

// Un dedo en la pantalla (0) o en el panel de atrás (1), de 0 a 1; con x negativa, sin tocar
EMSCRIPTEN_KEEPALIVE void pv_tactil(int atras, float x, float y) {
    auto &t = env->touch;
    // Los diálogos de la consola se dibujan encima del juego y se tocan aparte
    if (!atras) {
        auto &d = env->ctrl.overlay_mouse;
        if (x >= 0) {
            d.x = x * 960;
            d.y = y * 544;
        }
        d.pressed = x >= 0;
    }
    if (x < 0) {
        if (t.touchscreen_port == atras)
            t.finger_count = 0;
        return;
    }
    t.touchscreen_port = atras ? SCE_TOUCH_PORT_BACK : SCE_TOUCH_PORT_FRONT;
    t.finger_buffer[0].touchID = 0;
    t.finger_buffer[0].x = x;
    t.finger_buffer[0].y = y;
    t.finger_count = 1;
}

EMSCRIPTEN_KEEPALIVE double pv_medida(int cual) {
    switch (cual) {
    case 0: return static_cast<double>(pv_reloj());
    case 1: return static_cast<double>(pv_cuentas.cambios);
    case 2: return pv_cuentas.vivos;
    case 3: return static_cast<double>(pv_cuentas.saltos_reloj);
    case 4: return marco.presentadas;
    case 40: return static_cast<double>(pv_gl.dibujos);
    case 41: return static_cast<double>(pv_gl.lotes);
    case 42: return static_cast<double>(pv_gl.ordenes);
    case 43: return static_cast<double>(pv_gl.unidos);
    // Lo que se ha ido en sombreadores nuevos (traducir y enlazar) y en texturas
    case 44: return renderer::web_ms_translate;
    case 45: return renderer::web_ms_link;
    case 46: return renderer::web_ms_texture;
    case 47: return env && env->renderer ? static_cast<double>(env->renderer->shaders_cache_hashs.size()) : 0;
    // Si hace falta la variante que descarta una cara (se guarda con la lista)
    case 49: return env && env->renderer && env->renderer->side_disable_used;
    case 48: return env && env->renderer ? static_cast<double>(env->renderer->programs_count_pre_compiled) : 0;
    case 5: return env ? static_cast<double>(env->display.vblank_count.load()) : 0;
    // El procesador: lo que hace el intérprete y lo que va en código traducido
    case 10: return static_cast<double>(puchi_medidas_arm.instrInterprete);
    case 11: return static_cast<double>(puchi_medidas_arm.instrTraducido);
    case 12: return puchi_medidas_arm.msTraducir;
    case 13: return puchi_medidas_arm.regiones;
    case 14: return puchi_medidas_arm.regionesVivas;
    case 15: return puchi_medidas_arm.bytesWasm;
    case 16: return puchi_medidas_arm.entradas;
    case 17: return puchi_medidas_arm.entradasInterprete;
    case 22: return puchi_medidas_arm.directas;
    // Turnos en los que el juego solo esperaba a otro de sus hilos (v0.232.0)
    case 23: return puchi_vueltas_de_espera;
    case 18: return puchi_medidas_arm.invalidaciones;
    case 19: return puchi_medidas_arm.regionesInvalidadas;
    case 20: return puchi_medidas_arm.fallosTraducir;
    case 21: return puchi_medidas_arm.modulos;
    default: return 0;
    }
}
/// Ajustes del traductor (PuchiAjusteArm); el 0 a 0 lo deja todo en el intérprete
EMSCRIPTEN_KEEPALIVE void pv_ajuste_arm(int cual, int valor) {
    if (cual >= 0 && cual < PUCHI_ARM_NUM_AJUSTES)
        puchi_ajustes_arm[cual] = valor;
}
EMSCRIPTEN_KEEPALIVE void pv_hilos() { pv_volcar_hilos(); }
}

int main() { return 0; }
