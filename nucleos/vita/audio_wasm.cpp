// El sonido de la consola (sustituye a vita3k/audio): cada puerto deja sus muestras en una cola y, al acabar
// cada imagen, se mezclan todos a 48 kHz en estéreo para la app. Quien manda sonido espera con el reloj de la
// consola, como si lo estuviera oyendo.
#include <audio/state.h>

#include "hilos/hilos.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <deque>
#include <thread>

namespace {
struct Puerto : AudioOutPort {
    int canales = 2;
    std::deque<int16_t> cola;
    uint64_t fin = 0; // hora de la consola a la que se acaba lo mandado
    double fase = 0;
    int16_t antes[2] = {}, ahora[2] = {};
};

class Salida final : public AudioAdapter {
public:
    using AudioAdapter::AudioAdapter;
    bool init() override { return true; }
    AudioOutPortPtr open_port(int canales, int freq, int muestras) override {
        auto p = std::make_shared<Puerto>();
        p->canales = canales;
        p->len_bytes = muestras * canales * 2;
        return p;
    }
    void audio_output(AudioOutPort &salida, const void *datos) override {
        Puerto &p = static_cast<Puerto &>(salida);
        const int freq = p.freq > 0 ? p.freq : 48000;
        const int muestras = p.len_bytes / 2 / p.canales;
        const uint64_t dura = static_cast<uint64_t>(muestras) * 1000000000ull / freq;
        const uint64_t hora = pv_reloj();
        if (p.fin < hora)
            p.fin = hora;
        // Un bloque sonando y otro esperando, como la consola
        if (p.fin > hora + dura)
            pv_dormir_hasta(p.fin - dura);
        if (p.stopping)
            return;
        p.fin = std::max(p.fin, pv_reloj());
        if (datos) {
            const int16_t *m = static_cast<const int16_t *>(datos);
            p.cola.insert(p.cola.end(), m, m + muestras * p.canales);
            p.fin += dura;
        } else {
            pv_dormir_hasta(p.fin);
        }
    }
    int get_rest_sample(AudioOutPort &salida) override {
        Puerto &p = static_cast<Puerto &>(salida);
        const uint64_t hora = pv_reloj();
        return p.fin <= hora ? 0 : static_cast<int>((p.fin - hora) * (p.freq > 0 ? p.freq : 48000) / 1000000000ull);
    }
};
} // namespace

// Mezcla «n» muestras estéreo a 48 kHz de todos los puertos
void pv_mezclar(AudioState &estado, int16_t *salida, int n) {
    static std::vector<float> mezcla;
    mezcla.assign(static_cast<size_t>(n) * 2, 0.f);
    for (auto &[_, puerto] : estado.out_ports) {
        Puerto &p = static_cast<Puerto &>(*puerto);
        const double paso = (p.freq > 0 ? p.freq : 48000) / 48000.0;
        const float vi = p.volume * estado.global_volume * p.left_channel_volume / 32768.f;
        const float vd = p.volume * estado.global_volume * p.right_channel_volume / 32768.f;
        for (int i = 0; i < n; i++) {
            p.fase += paso;
            while (p.fase >= 1.0) {
                p.fase -= 1.0;
                p.antes[0] = p.ahora[0];
                p.antes[1] = p.ahora[1];
                if (p.cola.size() >= static_cast<size_t>(p.canales)) {
                    p.ahora[0] = p.cola[0];
                    p.ahora[1] = p.cola[p.canales - 1];
                    p.cola.erase(p.cola.begin(), p.cola.begin() + p.canales);
                } else {
                    p.ahora[0] = p.ahora[1] = 0;
                }
            }
            const float f = static_cast<float>(p.fase);
            mezcla[i * 2] += (p.antes[0] + (p.ahora[0] - p.antes[0]) * f) * vi;
            mezcla[i * 2 + 1] += (p.antes[1] + (p.ahora[1] - p.antes[1]) * f) * vd;
        }
    }
    for (int i = 0; i < n * 2; i++)
        salida[i] = static_cast<int16_t>(std::clamp(mezcla[i], -32768.f, 32767.f));
}

bool AudioState::init(const std::string &nombre) {
    set_backend(nombre);
    return true;
}
void AudioState::set_backend(const std::string &nombre) {
    if (!adapter)
        adapter = std::make_unique<Salida>(*this);
    audio_backend = nombre;
}
void AudioState::stop_all_ports() {
    for (auto &[_, p] : out_ports)
        p->stopping = true;
}
void AudioState::wake_all_ports() { stop_all_ports(); }
void AudioState::deinit() {
    stop_all_ports();
    out_ports.clear();
    in_port = {};
    next_port_id = 1;
}
AudioOutPortPtr AudioState::open_port(int canales, int freq, int muestras) { return adapter->open_port(canales, freq, muestras); }
void AudioState::audio_output(AudioOutPort &p, const void *datos) {
    if (!p.stopping)
        adapter->audio_output(p, datos);
}
void AudioState::set_volume(AudioOutPort &p, float v) { p.volume = v; }
void AudioState::set_global_volume(float v) { global_volume = v; }
void AudioState::switch_state(const bool) {}
int AudioState::get_rest_sample(AudioOutPort &p) { return adapter->get_rest_sample(p); }
