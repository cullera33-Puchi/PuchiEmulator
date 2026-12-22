// Lo que Vita3K tiene en ficheros que aquí no se compilan, con lo justo para esta app: sin cámara, sin depurador por
// red, sin desensamblador y sin claves de la consola. Un juego cifrado no se abre: el registro lo dice.
#include <app/session_controller.h>
#include <camera/camera.h>
#include <config/state.h>
#include <cpu/disasm/functions.h>
#include <cpu/disasm/state.h>
#include <emuenv/state.h>
#include <packages/sce_types.h>
#include <util/hash.h>
#include <util/log.h>
#include <util/net_utils.h>
#include <util/sysinfo.h>

#include <emscripten/heap.h>
#include <fmt/format.h>

#include <bit>
#include <cstring>

// ------------------------------------------------------------------ ejecutables
std::vector<uint8_t> decrypt_fself(const std::vector<uint8_t> &f, const uint8_t *, std::optional<SceSelfAuthInfo> *info) {
    if (info)
        info->reset();
    const auto entero = [&](size_t d) {
        uint64_t v = 0;
        if (d + 8 <= f.size())
            memcpy(&v, &f[d], 8);
        return v;
    };
    if (f.size() < 0x90 || memcmp(f.data(), "SCE\0", 4)) {
        LOG_ERROR("El ejecutable no es de una PS Vita o sigue cifrado");
        return {};
    }
    // Cada trozo del fichero dice si va cifrado (1) o no (2)
    const uint64_t trozos = entero(0x58);
    if (trozos + 32 > f.size() || entero(trozos + 24) != 2) {
        LOG_ERROR("El ejecutable está cifrado: hay que descifrarlo antes de añadirlo");
        return {};
    }
    return f;
}

// ------------------------------------------------------------------ resumen SHA-256 (FIPS 180-4)
Sha256Hash sha256(const void *datos, size_t n) {
    static const uint32_t K[64] = {
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    };
    uint32_t h[8] = { 0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19 };
    const auto bloque = [&](const uint8_t *p) {
        uint32_t w[64];
        for (int i = 0; i < 16; i++) {
            memcpy(&w[i], p + i * 4, 4);
            w[i] = __builtin_bswap32(w[i]);
        }
        for (int i = 16; i < 64; i++) {
            const uint32_t a = w[i - 15], b = w[i - 2];
            w[i] = w[i - 16] + (std::rotr(a, 7) ^ std::rotr(a, 18) ^ (a >> 3)) + w[i - 7] + (std::rotr(b, 17) ^ std::rotr(b, 19) ^ (b >> 10));
        }
        uint32_t v[8];
        memcpy(v, h, sizeof v);
        for (int i = 0; i < 64; i++) {
            const uint32_t t1 = v[7] + (std::rotr(v[4], 6) ^ std::rotr(v[4], 11) ^ std::rotr(v[4], 25)) + ((v[4] & v[5]) ^ (~v[4] & v[6])) + K[i] + w[i];
            const uint32_t t2 = (std::rotr(v[0], 2) ^ std::rotr(v[0], 13) ^ std::rotr(v[0], 22)) + ((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
            memmove(v + 1, v, 7 * sizeof(uint32_t));
            v[4] += t1;
            v[0] = t1 + t2;
        }
        for (int i = 0; i < 8; i++)
            h[i] += v[i];
    };
    const auto *p = static_cast<const uint8_t *>(datos);
    size_t resto = n;
    for (; resto >= 64; resto -= 64, p += 64)
        bloque(p);
    uint8_t fin[128] = {};
    if (resto)
        memcpy(fin, p, resto);
    fin[resto] = 0x80;
    const size_t total = resto < 56 ? 64 : 128;
    const uint64_t bits = __builtin_bswap64(static_cast<uint64_t>(n) * 8);
    memcpy(fin + total - 8, &bits, 8);
    for (size_t i = 0; i < total; i += 64)
        bloque(fin + i);
    Sha256Hash r;
    for (int i = 0; i < 8; i++) {
        const uint32_t x = __builtin_bswap32(h[i]);
        memcpy(&r[i * 4], &x, 4);
    }
    return r;
}

void hex_buf(const std::uint8_t *h, char *d, const std::size_t n) {
    for (size_t i = 0; i < n; i++) {
        *d++ = "0123456789abcdef"[h[i] >> 4];
        *d++ = "0123456789abcdef"[h[i] & 15];
    }
    *d = 0;
}

// ------------------------------------------------------------------ lo que no hay en el iPhone
bool init(DisasmState &) { return true; }
std::string disassemble(DisasmState &, const uint8_t *codigo, size_t, uint64_t, bool, uint16_t *bytes) {
    uint32_t v;
    memcpy(&v, codigo, 4);
    if (bytes)
        *bytes = 4;
    return fmt::format("{:08x}", v);
}

class Camera::CameraImpl {};
Camera::Camera() = default;
Camera::~Camera() = default;
int Camera::get_attribute(CameraAttributes) { return 0; }
int Camera::set_attribute(CameraAttributes, int) { return 0; }
int Camera::open(SceCameraInfo *) { return SCE_CAMERA_ERROR_NOT_MOUNTED; }
int Camera::close() { return 0; }
int Camera::start() { return SCE_CAMERA_ERROR_NOT_OPEN; }
int Camera::stop() { return 0; }
int Camera::read(SceCameraRead *, void *, void *, void *, SceSize, SceSize, SceSize, uint64_t) { return SCE_CAMERA_ERROR_NOT_OPEN; }
void Camera::update_config(int, const std::string &, const std::string &, uint32_t) {}
void init_default_cameras(Config &) {}

void server_open(EmuEnvState &) {}
void load_taihen_plugins_for_title(EmuEnvState &, const std::string &) {}
namespace util {
uint64_t get_process_memory_usage() { return emscripten_get_heap_size(); }
}
namespace net_utils {
void init_address(int32_t &, uint32_t &a, uint32_t &b) { a = b = 0; }
AssignedAddr get_selected_assigned_addr(int32_t &) { return { "lo", "127.0.0.1", "255.0.0.0" }; }
}
namespace app {
void AppSessionController::request_stop() {}
bool AppSessionController::set_pause_reason(AppSessionPauseReason, bool) { return false; }
const std::string AppSessionController::get_active_app_title() { return {}; }
}

extern "C" int pthread_setname_np(pthread_t, const char *) { return 0; }

// SDL solo se usa para preguntas sueltas: ni ventana, ni mandos, ni sonido
#include <SDL3/SDL_cpuinfo.h>
#include <SDL3/SDL_power.h>
extern "C" {
int SDL_GetNumLogicalCPUCores(void) { return 1; }
SDL_PowerState SDL_GetPowerInfo(int *segundos, int *tanto) {
    if (segundos)
        *segundos = -1;
    if (tanto)
        *tanto = 100;
    return SDL_POWERSTATE_CHARGED;
}
}

// Y para leer ficheros enteros
#include <SDL3/SDL_iostream.h>
#include <cstdio>
struct SDL_IOStream {
    FILE *f;
};
extern "C" {
SDL_IOStream *SDL_IOFromFile(const char *ruta, const char *modo) {
    FILE *f = fopen(ruta, modo);
    return f ? new SDL_IOStream{ f } : nullptr;
}
Sint64 SDL_GetIOSize(SDL_IOStream *s) {
    const long aqui = ftell(s->f);
    fseek(s->f, 0, SEEK_END);
    const long n = ftell(s->f);
    fseek(s->f, aqui, SEEK_SET);
    return n;
}
size_t SDL_ReadIO(SDL_IOStream *s, void *d, size_t n) { return fread(d, 1, n, s->f); }
bool SDL_CloseIO(SDL_IOStream *s) {
    fclose(s->f);
    delete s;
    return true;
}
}

// Ni mandos, ni sensores, ni micrófono por SDL
#include <SDL3/SDL_audio.h>
#include <SDL3/SDL_gamepad.h>
#include <SDL3/SDL_sensor.h>
extern "C" {
SDL_AudioStream *SDL_OpenAudioDeviceStream(SDL_AudioDeviceID, const SDL_AudioSpec *, SDL_AudioStreamCallback, void *) { return nullptr; }
void SDL_DestroyAudioStream(SDL_AudioStream *) {}
bool SDL_ResumeAudioStreamDevice(SDL_AudioStream *) { return false; }
int SDL_GetAudioStreamData(SDL_AudioStream *, void *, int) { return 0; }
Sint16 SDL_GetGamepadAxis(SDL_Gamepad *, SDL_GamepadAxis) { return 0; }
bool SDL_GetGamepadButton(SDL_Gamepad *, SDL_GamepadButton) { return false; }
SDL_GamepadType SDL_GetGamepadType(SDL_Gamepad *) { return SDL_GAMEPAD_TYPE_UNKNOWN; }
bool SDL_RumbleGamepad(SDL_Gamepad *, Uint16, Uint16, Uint32) { return false; }
SDL_Sensor *SDL_OpenSensor(SDL_SensorID) { return nullptr; }
void SDL_CloseSensor(SDL_Sensor *) {}
// FFmpeg, compilado sin AV1
void ff_aom_uninit_film_grain_params(void *) {}
}
