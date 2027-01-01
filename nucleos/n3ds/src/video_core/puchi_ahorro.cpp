// PuchiEmulator: ver puchi_ahorro.h
#include <algorithm>
#include <cstring>
#include "common/puchi_pantallas.h"
#include "core/perf_stats.h"
#include "video_core/pica/pica_core.h"
#include "video_core/puchi_ahorro.h"
#include "video_core/rasterizer_interface.h"

namespace VideoCore {

namespace {
u32 BytesPorPunto(Pica::PixelFormat f) {
    return f == Pica::PixelFormat::RGBA8 ? 4 : f == Pica::PixelFormat::RGB8 ? 3 : 2;
}
bool Pisa(PAddr a, PAddr a_fin, PAddr b, PAddr b_fin) {
    return a < b_fin && b < a_fin;
}
} // namespace

/// Todo lo que hace falta para volver a dar unas órdenes de dibujo desde el mismo punto
struct PuchiAhorro::Foto {
    Pica::PicaCore::Regs regs{};
    Pica::ShaderSetup vs, gs;
    Pica::PicaCore::ProcTex proctex;
    Pica::PicaCore::Lighting luz;
    Pica::PicaCore::Fog niebla;
    Pica::AttributeBuffer fijos{};
    Pica::PicaCore::ImmediateModeState inmediato;
    Pica::DelayGenerator espera;
    Pica::PrimitiveAssembler::Montaje montaje;

    void Saca(const Pica::PicaCore& p) {
        regs = p.regs;
        vs = p.vs_setup;
        gs = p.gs_setup;
        proctex = p.proctex;
        luz = p.lighting;
        niebla = p.fog;
        fijos = p.input_default_attributes;
        inmediato = p.immediate;
        espera = p.delay_generator;
        montaje = p.PuchiMontador().PuchiSaca();
    }
    void Pon(Pica::PicaCore& p) const {
        p.regs = regs;
        p.vs_setup = vs;
        p.gs_setup = gs;
        p.proctex = proctex;
        p.lighting = luz;
        p.fog = niebla;
        p.input_default_attributes = fijos;
        p.immediate = inmediato;
        p.delay_generator = espera;
        p.PuchiMontador().PuchiPon(montaje);
        // Lo que ya estaba en la tarjeta gráfica es de otro momento
        p.dirty_regs.SetAllDirty();
        p.vs_setup.uniforms_dirty = p.gs_setup.uniforms_dirty = true;
        p.vs_setup.cached_shader = p.gs_setup.cached_shader = nullptr;
        p.lighting.lut_dirty = p.lighting.LutAllDirty;
        p.fog.lut_dirty = true;
        p.proctex.table_dirty = p.proctex.TableAllDirty;
    }
};

PuchiAhorro::PuchiAhorro() = default;
PuchiAhorro::~PuchiAhorro() = default;

void PuchiAhorro::Tanda::Vacia() {
    ordenes.clear();
    trozos.clear();
    datos.clear();
}

void PuchiAhorro::Olvida() {
    la_pica = nullptr;
    en_lista = false;
    imagenes = {};
    sustitutas.clear();
    previa.Vacia();
    n_registro = 0;
    salta = registro_abierto = false;
    no_pantalla = 0;
    desde_campo = campo;
    activo = pedido;
}

PuchiAhorro::Imagen* PuchiAhorro::Busca(PAddr dir, u32 alto) {
    for (Imagen& i : imagenes) {
        if (i.color == dir && i.alto == alto && dir != 0)
            return &i;
    }
    return nullptr;
}

PuchiAhorro::Imagen* PuchiAhorro::Alta(PAddr dir, u32 alto, u32 bytes) {
    // El sitio de la que lleva más tiempo sin copiarse
    Imagen* sitio = &imagenes[0];
    for (Imagen& i : imagenes) {
        if (i.debe || i.empezada)
            continue;
        if (sitio->debe || sitio->empezada || i.copias[(i.n + 31) & 31] < sitio->copias[(sitio->n + 31) & 31])
            sitio = &i;
    }
    if (sitio->debe || sitio->empezada)
        return nullptr;
    std::erase_if(sustitutas, [&](const Sustituta& s) { return &imagenes[s.imagen] == sitio; });
    *sitio = {};
    sitio->color = dir;
    sitio->color_fin = dir + bytes;
    sitio->alto = alto;
    return sitio;
}

/// Se puede saltar la que empieza ahora: a más de 45 por segundo, borrada antes de dibujar y sin más uso que verse
bool PuchiAhorro::Vale(const Imagen& i) const {
    return i.buena != 0 && i.n >= 32 && campo - i.copias[i.n & 31] <= 43 && campo - i.limpia <= 2 &&
           (i.leida == 0 || campo - i.leida > i.castigo);
}

void PuchiAhorro::Lista(Pica::PicaCore& pica, PAddr dir, u32 bytes) {
    if (!Apunta())
        return;
    if (std::none_of(previa.ordenes.begin(), previa.ordenes.end(), [](const Orden& o) { return o.tipo == Orden::Dibujar; })) {
        if (!previa.foto)
            previa.foto = std::make_unique<Foto>();
        previa.foto->Saca(pica);
    }
    previa.ordenes.push_back({.tipo = Orden::Dibujar, .dir = dir, .bytes = bytes});
    // Un juego que nunca enseña nada: que no crezca sin fin
    if (previa.datos.size() > 16 * 1024 * 1024)
        previa.Vacia();
}

const u8* PuchiAhorro::Cabeza(const u8* datos, u32 bytes) {
    if (rehaciendo) {
        if (trozo < leyendo->trozos.size() && leyendo->trozos[trozo].bytes == bytes)
            return leyendo->datos.data() + leyendo->trozos[trozo++].desde;
        return datos;
    }
    if (Apunta() && datos && !previa.ordenes.empty()) {
        // Las órdenes se leen de 32 en 32 bits
        previa.trozos.push_back({previa.datos.size(), bytes});
        previa.datos.insert(previa.datos.end(), datos, datos + bytes);
        previa.datos.resize((previa.datos.size() + 15) & ~std::size_t{15});
    }
    return datos;
}

void PuchiAhorro::NuevaVuelta() {
    vuelta++;
    const bool quedan = std::any_of(imagenes.begin(), imagenes.end(), [](const Imagen& i) { return i.debe; });
    // Nunca dos seguidas, ni antes de haber mirado cómo trabaja el juego
    salta = pedido && !salta && !quedan && campo - desde_campo > 90;
    registro_abierto = salta;
    if (salta)
        n_registro = 0;
}

bool PuchiAhorro::Dibujo(const Pica::RegsInternal& regs) {
    const auto& fb = regs.framebuffer.framebuffer;
    const PAddr color = fb.GetColorBufferPhysicalAddress();
    const u32 alto = fb.GetHeight();
    Imagen* i = Busca(color, alto);
    if (rehaciendo)
        return !i || !i->rehacer;

    // Lo que ya se dibujó, usado como textura
    for (const auto& t : regs.texturing.GetTextures()) {
        if (t.enabled)
            Lee(t.config.GetPhysicalAddress(), 1);
    }
    if (!i) {
        if (color == 0 || (color == no_pantalla && alto == no_pantalla_alto && campo - no_pantalla_campo < 30))
            return false;
        if (!Common::puchi_pantallas.EsDePantalla(color, alto)) {
            no_pantalla = color;
            no_pantalla_alto = alto;
            no_pantalla_campo = campo;
            return false;
        }
        const auto f = fb.color_format.Value();
        const u32 punto = static_cast<u32>(f) <= static_cast<u32>(Pica::FramebufferRegs::ColorFormat::RGBA4)
                              ? Pica::FramebufferRegs::BytesPerColorPixel(f)
                              : 4;
        i = Alta(color, alto, fb.GetWidth() * alto * punto);
        if (!i)
            return false;
    }
    if (!i->empezada) {
        if (i->vuelta == vuelta)
            NuevaVuelta();
        i->empezada = true;
        i->prof = fb.GetDepthBufferPhysicalAddress();
        i->prof_fin = i->prof + fb.GetWidth() * alto * 4;
        i->saltando = salta && Vale(*i);
    }
    if (i->saltando)
        dibujosSaltados++;
    return i->saltando;
}

void PuchiAhorro::Relleno(const Pica::MemoryFillConfig& c) {
    const PAddr desde = c.GetStartAddress(), hasta = c.GetEndAddress();
    if (Apunta())
        previa.ordenes.push_back({.tipo = Orden::Rellenar, .relleno = c});
    for (Imagen& i : imagenes) {
        if (i.color && (Pisa(desde, hasta, i.color, i.color_fin) || Pisa(desde, hasta, i.prof, i.prof_fin))) {
            i.limpia = campo;
            if (i.borrados.size() < 16)
                i.borrados.push_back(c);
        }
    }
    Escribe(desde, hasta - desde);
}

bool PuchiAhorro::Envio(const Pica::DisplayTransferConfig& c) {
    const PAddr desde = c.GetPhysicalInputAddress(), hasta = c.GetPhysicalOutputAddress();
    const u32 ancho = c.output_width >> (c.scaling != c.NoScale ? 1 : 0),
              alto = c.output_height >> (c.scaling == c.ScaleXY ? 1 : 0);
    const u32 bytes = ancho * alto * BytesPorPunto(c.output_format);
    Imagen* i = Busca(desde, c.input_height);
    if (!i || std::find(salidas.begin(), salidas.end(), hasta) == salidas.end()) {
        Lee(desde, 1);
        Escribe(hasta, bytes);
        return false;
    }
    if (Apunta())
        previa.ordenes.push_back({.tipo = Orden::Enviar, .envio = c});
    const bool nueva = i->empezada;
    i->borrados.clear();
    if (nueva) {
        i->copias[i->n++ & 31] = campo;
        i->vuelta = vuelta;
    }
    Escribe(hasta, bytes);
    // La misma imagen copiada otra vez, y es la que falta: sigue faltando
    const bool falta = nueva ? i->saltando : i->debe;
    if (falta) {
        if (nueva) {
            i->saltada = campo;
            saltadas++;
        }
        i->debe = true;
        sustitutas.push_back({hasta, hasta + bytes, static_cast<u32>(i - imagenes.data())});
    } else {
        i->debe = false;
        i->buena = hasta;
    }
    i->empezada = i->saltando = false;
    // Con esto acaba la tanda
    if (registro_abierto) {
        if (registro.size() <= n_registro)
            registro.emplace_back();
        std::swap(registro[n_registro++], previa);
    }
    previa.Vacia();
    return falta;
}

void PuchiAhorro::Lee(PAddr desde, u32 bytes) {
    if (rehaciendo)
        return;
    bool alguna = false;
    for (Imagen& i : imagenes) {
        if (i.color && (Pisa(desde, desde + bytes, i.color, i.color_fin) || Pisa(desde, desde + bytes, i.prof, i.prof_fin))) {
            // Le ha faltado lo que no se dibujó: la próxima vez se espera más
            if ((i.debe || i.saltando) && i.leida != campo && i.castigo < 100000)
                i.castigo *= 4;
            i.leida = campo;
            alguna |= (i.rehacer = SePuede(i));
        }
    }
    // Se dibuja antes de que la lea (v0.214.0): el fondo de una pausa salía vacío. Usada como textura no se puede, porque las
    // órdenes de esa lista ya van por la mitad
    if (alguna) {
        Rehaz();
        // La pantalla puede estar enseñando la que faltaba: hay que volver a pintarla (v0.218.0)
        Core::PerfStats::game_frames_updated = true;
    }
}

void PuchiAhorro::Escribe(PAddr desde, u32 bytes) {
    if (!sustitutas.empty())
        std::erase_if(sustitutas, [&](const Sustituta& s) { return Pisa(desde, desde + bytes, s.desde, s.hasta); });
}

bool PuchiAhorro::Cambia(PAddr dir) {
    if (std::find(salidas.begin(), salidas.end(), dir) == salidas.end())
        salidas[salida++ % salidas.size()] = dir;
    return Ensenada(dir) == dir;
}

PAddr PuchiAhorro::Ensenada(PAddr dir) const {
    for (const Sustituta& s : sustitutas) {
        if (dir >= s.desde && dir < s.hasta)
            return imagenes[s.imagen].buena + (dir - s.desde);
    }
    return dir;
}

/// Ninguna a medias usa su memoria, ni la del color ni la de la profundidad
bool PuchiAhorro::SePuede(const Imagen& i) const {
    return i.debe && la_pica && el_dibujo && !en_lista && !rehaciendo &&
           std::none_of(imagenes.begin(), imagenes.end(), [&](const Imagen& o) {
               return o.empezada && (Pisa(i.color, i.color_fin, o.color, o.color_fin) || Pisa(i.color, i.color_fin, o.prof, o.prof_fin) ||
                                     Pisa(i.prof, i.prof_fin, o.color, o.color_fin) || Pisa(i.prof, i.prof_fin, o.prof, o.prof_fin));
           });
}

/// Se dan otra vez las órdenes guardadas, y solo se dibuja lo que va a las que tienen `rehacer`
void PuchiAhorro::Rehaz() {
    static Foto ahora;
    ahora.Saca(*la_pica);
    rehaciendo = true;
    std::vector<Pica::MemoryFillConfig> borrados;
    for (std::size_t k = 0; k < n_registro; k++) {
        const Tanda& t = registro[k];
        leyendo = &t;
        trozo = 0;
        bool puesta = false;
        for (const Orden& o : t.ordenes) {
            if (o.tipo == Orden::Dibujar) {
                if (!puesta)
                    t.foto->Pon(*la_pica);
                puesta = true;
                la_pica->ProcessCmdList(o.dir, o.bytes);
            } else if (o.tipo == Orden::Rellenar) {
                const PAddr desde = o.relleno.GetStartAddress(), hasta = o.relleno.GetEndAddress();
                if (std::any_of(imagenes.begin(), imagenes.end(), [&](const Imagen& i) {
                        return i.rehacer && (Pisa(desde, hasta, i.color, i.color_fin) || Pisa(desde, hasta, i.prof, i.prof_fin));
                    }))
                    el_dibujo->AccelerateFill(o.relleno);
            } else if (Imagen* i = Busca(o.envio.GetPhysicalInputAddress(), o.envio.input_height); i && i->rehacer) {
                el_dibujo->AccelerateDisplayTransfer(o.envio);
                i->buena = o.envio.GetPhysicalOutputAddress();
                std::erase_if(sustitutas, [&](const Sustituta& s) { return s.desde == i->buena; });
                i->debe = i->rehacer = false;
                borrados.insert(borrados.end(), i->borrados.begin(), i->borrados.end());
                rehechas++;
            }
        }
    }
    // El juego ya la había borrado para la siguiente (v0.214.0): sin esto, la siguiente se dibujaría encima de esta
    for (const auto& c : borrados)
        el_dibujo->AccelerateFill(c);
    leyendo = nullptr;
    rehaciendo = false;
    ahora.Pon(*la_pica);
    for (Imagen& i : imagenes)
        i.debe = i.debe && !i.rehacer, i.rehacer = false;
}

bool PuchiAhorro::Campo(Pica::PicaCore& pica, RasterizerInterface& rasterizer) {
    campo++;
    la_pica = &pica;
    el_dibujo = &rasterizer;
    bool alguna = false, debe = false;
    for (Imagen& i : imagenes) {
        i.rehacer = (campo - i.saltada >= 2 || !pedido) && SePuede(i);
        alguna |= i.rehacer;
        debe |= i.debe && !i.rehacer;
    }
    if (alguna)
        Rehaz();
    if (!pedido && !debe && sustitutas.empty())
        activo = false;
    return alguna;
}

} // namespace VideoCore
