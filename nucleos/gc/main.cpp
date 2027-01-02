// PuchiEmulator: envoltura de Dolphin (GPLv2+) para la app, en WebAssembly y en un solo hilo.
//
// La consola corre en una fibra de Emscripten (Asyncify): `gc_fotograma` cambia a ella y Dolphin
// emula hasta el final del siguiente campo de vídeo (VideoInterface::EndField). Allí la CPU vuelve
// al bucle de CPUManager::Run, que cede el control (Puchi::g_ceder) y la app sigue con lo suyo:
// la imagen ya está en el lienzo («!lienzo», WebGL 2), el sonido se saca del mezclador y el mando
// se lee en el siguiente sondeo del SI. Solo las funciones de la cadena de arranque y la del
// cambio de fibra llevan Asyncify (ver gc_asyncify.txt): el resto de Dolphin va sin tocar.
//
// La partida es la tarjeta de memoria de la ranura A, siempre en /tarjeta/A.raw (parche en
// GCMemcardRaw.cpp). Los estados se hacen en memoria entre campos (State::PuchiGuardarEstado).

#include <cstddef>
#include <cstdio>
#include <cstring>
#include <deque>
#include <memory>
#include <new>
#include <span>
#include <sstream>
#include <string>
#include <vector>

#include <emscripten.h>
#include <emscripten/fiber.h>

#include "AudioCommon/AudioCommon.h"
#include "AudioCommon/Mixer.h"
#include "AudioCommon/SoundStream.h"
#include "Common/Buffer.h"
#include "Common/CommonPaths.h"
#include "Common/CommonTypes.h"
#include "Common/Config/Config.h"
#include "Common/FileUtil.h"
#include "Common/GL/GLExtensions/GLExtensions.h"
#include "Common/GL/GLExtensions/PuchiCola.h"
#include "Common/IOFile.h"
#include "Common/Logging/LogManager.h"
#include "Common/MsgHandler.h"
#include "Common/WindowSystemInfo.h"
#include "Core/Boot/Boot.h"
#include "Core/BootManager.h"
#include "Core/Config/GraphicsSettings.h"
#include "Core/Config/MainSettings.h"
#include "Core/Core.h"
#include "Core/CoreTiming.h"
#include "Core/FreeLookManager.h"
#include "Core/HW/CPU.h"
#include "Core/HW/DVD/DVDInterface.h"
#include "Core/HW/EXI/EXI_Device.h"
#include "Core/HW/GBAPad.h"
#include "Core/HW/GPFifo.h"
#include "Core/HW/Memmap.h"
#include "Core/HW/GCKeyboard.h"
#include "Core/HW/GCPad.h"
#include "Core/HW/MMIO.h"
#include "Core/HW/ProcessorInterface.h"
#include "Core/HW/SI/SI.h"
#include "Core/HW/SI/SI_Device.h"
#include "Core/HW/SystemTimers.h"
#include "Core/HW/VideoInterface.h"
#include "Core/Host.h"
#include "Core/PowerPC/PowerPC.h"
#include "Core/Puchi.h"
#include "Core/State.h"
#include "Core/FifoPlayer/FifoDataFile.h"
#include "Core/FifoPlayer/FifoPlayer.h"
#include "Core/FifoPlayer/FifoRecorder.h"
#include "Core/System.h"
#include "Core/HW/Memmap.h"
#include "Core/PowerPC/Interpreter/Interpreter.h"
#include "Core/PowerPC/MMU.h"
#include "DiscIO/DiscUtils.h"
#include "DiscIO/Enums.h"
#include "DiscIO/Volume.h"
#include "InputCommon/ControllerInterface/ControllerInterface.h"
#include "UICommon/UICommon.h"
#include "VideoCommon/CommandProcessor.h"
#include "VideoCommon/Fifo.h"
#include "VideoCommon/OpcodeDecoding.h"
#include "VideoCommon/PuchiHd.h"
#include "VideoCommon/ShaderCache.h"
#include "VideoCommon/VideoConfig.h"
#include "VideoCommon/Widescreen.h"

// ---- Funciones de la interfaz que Dolphin espera (vacías) ----
std::vector<std::string> Host_GetPreferredLocales() { return {}; }
void Host_PPCSymbolsChanged() {}
void Host_PPCBreakpointsChanged() {}
bool Host_UIBlocksControllerState() { return false; }
void Host_Message(const HostMessageID) {}
void Host_UpdateTitle(const std::string&) {}
void Host_UpdateDisasmDialog() {}
void Host_JitCacheInvalidation() {}
void Host_JitProfileDataWiped() {}
void Host_RequestRenderWindowSize(int, int) {}
bool Host_RendererHasFocus() { return true; }
bool Host_RendererHasFullFocus() { return true; }
bool Host_RendererIsFullscreen() { return false; }
bool Host_TASInputHasFocus() { return false; }
void Host_YieldToUI() {}
void Host_TitleChanged() {}
void Host_UpdateDiscordClientID(const std::string&) {}
bool Host_UpdateDiscordPresenceRaw(const std::string&, const std::string&, const std::string&,
                                   const std::string&, const std::string&, const std::string&,
                                   const int64_t, const int64_t, const int, const int)
{
  return false;
}
// Packs de texturas en HD (v0.134.0, nucleos/hd y VideoCommon/TextureCacheBase.cpp)
PUCHI_HD_FUNCIONES

std::unique_ptr<GBAHostInterface> Host_CreateGBAHost(std::weak_ptr<HW::GBA::Core>)
{
  return nullptr;
}

namespace
{
constexpr int FRECUENCIA = 48000;
// Pila de C de la fibra de la consola y pilas de Asyncify (lo que se guarda al cambiar de fibra)
constexpr size_t PILA_C = 8 << 20;
constexpr size_t PILA_ASYNCIFY = 1 << 20;
// Avisos y registro de Dolphin que se guardan para la app (las últimas líneas)
constexpr size_t MAX_LINEAS = 120;

std::string s_error;
std::string s_id;
std::string s_ruta;
// Varios discos (v0.175.0): sus rutas, en el orden de la lista; vacío con uno solo
std::vector<std::string> s_discos;
std::string s_registro;
std::deque<std::string> s_lineas;
int s_resolucion = 1;
bool s_iniciado = false;
bool s_arrancado = false;
bool s_terminado = false;
bool s_registrar = false;

emscripten_fiber_t s_fibra_app;
emscripten_fiber_t s_fibra_consola;
void* s_pila_c = nullptr;
void* s_pila_app = nullptr;
void* s_pila_consola = nullptr;

// Sonido: lo que corresponde al tiempo emulado de cada campo, a 48 kHz
std::vector<s16> s_sonido;
std::vector<s16> s_mezcla;
double s_muestras_pendientes = 0;
u64 s_ticks_antes = 0;
// Sonido directo (v0.81.16, gc_ajuste 7): sin la cola de granos del mezclador de Dolphin
bool s_sonido_directo = true;
int s_campos_sin_sonido = 0;

// Medidas acumuladas
double s_ms_total = 0;
double s_campos = 0;
u32 s_presentadas_total = 0;
// Con dos hilos (gc_ajuste 6)
[[maybe_unused]] bool s_dos_hilos = false;

void Anotar(const std::string& linea)
{
  if (s_lineas.size() >= MAX_LINEAS)
    s_lineas.pop_front();
  s_lineas.push_back(linea);
  if (s_registrar)
    std::fprintf(stderr, "%s\n", linea.c_str());
}

bool AlAviso(const char* caption, const char* text, bool, Common::MsgType)
{
  const std::string linea = std::string("[aviso] ") + (caption ? caption : "") + ": " + (text ? text : "");
  Anotar(linea);
  s_error = text ? text : "";
  return true;
}

class Registro final : public Common::Log::LogListener
{
public:
  void Log(Common::Log::LogLevel, const char* msg) override
  {
    std::string l(msg ? msg : "");
    while (!l.empty() && (l.back() == '\n' || l.back() == '\r'))
      l.pop_back();
    Anotar(l);
  }
};

void Ceder()
{
  emscripten_fiber_swap(&s_fibra_consola, &s_fibra_app);
}

void LeerDol(const DiscIO::Volume& volumen)
{
  Puchi::g_dol.clear();
  const auto off = DiscIO::GetBootDOLOffset(volumen, DiscIO::PARTITION_NONE);
  if (!off)
    return;
  const auto tam = DiscIO::GetBootDOLSize(volumen, DiscIO::PARTITION_NONE, *off);
  if (!tam || *tam >= 0x2000000)
    return;
  Puchi::g_dol.resize(*tam);
  if (!volumen.Read(*off, *tam, Puchi::g_dol.data(), DiscIO::PARTITION_NONE))
    Puchi::g_dol.clear();
}

// Entrada de la fibra de la consola: arranca el disco y no vuelve hasta que se para la CPU
void EntradaConsola(void*)
{
  auto& system = Core::System::GetInstance();
  WindowSystemInfo wsi;
  wsi.type = WindowSystemType::Headless;
  wsi.render_surface_scale = 1.0f;
  // Varios discos (v0.175.0): arranca con el primero, y Dolphin sabe cuáles son los demás
  auto boot = BootParameters::GenerateFromFile(s_discos.size() > 1 ? s_discos : std::vector<std::string>{s_ruta},
                                               BootSessionData());
  if (!boot)
    s_error = "No se puede leer el disco.";
  else if (!BootManager::BootCore(system, std::move(boot), wsi))
    s_error = s_error.empty() ? "Dolphin no ha podido arrancar el disco." : s_error;
  if (s_error.empty())
    s_error = "La consola se ha parado.";
  s_terminado = true;
  for (;;)
    emscripten_fiber_swap(&s_fibra_consola, &s_fibra_app);
}

// La salida de sonido de Dolphin es «No Audio Output» (el sonido lo saca la app con Mix), y NullSound deja
// la frecuencia de salida del mezclador a 0: con 0, el mezclador tira todo lo que le llega y no sonaba nada
// (v0.81.8). Se pone la de la app en cuanto existe el mezclador (y tras cargar un estado).
void FrecuenciaMezclador(Core::System& system)
{
  SoundStream* stream = system.GetSoundStream();
  if (stream && stream->GetMixer() && stream->GetMixer()->GetSampleRate() != FRECUENCIA)
    stream->GetMixer()->SetSampleRate(FRECUENCIA);
}

void SacarSonido(Core::System& system)
{
  const u64 ticks = system.GetCoreTiming().GetTicks();
  const u64 hechos = ticks - s_ticks_antes;
  s_ticks_antes = ticks;
  const double por_segundo = system.GetSystemTimers().GetTicksPerSecond();
  s_muestras_pendientes += FRECUENCIA * (static_cast<double>(hechos) / por_segundo);
  auto n = static_cast<size_t>(s_muestras_pendientes);
  // Como mucho un cuarto de segundo de una vez (tras un estado o un parón)
  if (n > FRECUENCIA / 4)
  {
    n = FRECUENCIA / 4;
    s_muestras_pendientes = n;
  }
  s_muestras_pendientes -= n;
  SoundStream* stream = system.GetSoundStream();
  if (!stream || !stream->GetMixer())
    return;
  FrecuenciaMezclador(system);
  Mixer* mezclador = stream->GetMixer();
  if (mezclador->PuchiEsDirecto() != s_sonido_directo)
    mezclador->PuchiDirecto(s_sonido_directo);
  if (s_sonido_directo)
  {
    // Sonido directo (v0.81.16): lo que ha mandado la consola en este campo, sin la cola de granos del
    // mezclador (unos 50 ms de retraso). Si no llega nada en tres campos seguidos, silencio por el tiempo.
    if (mezclador->PuchiSacar(s_sonido))
      s_campos_sin_sonido = 0;
    else if (++s_campos_sin_sonido >= 3 && n)
      s_sonido.resize(s_sonido.size() + n * 2, 0);
  }
  else if (n)
  {
    s_mezcla.resize(n * 2);
    mezclador->Mix(s_mezcla.data(), n);
    s_sonido.insert(s_sonido.end(), s_mezcla.begin(), s_mezcla.end());
  }
  // Si la app no lo recoge, no crece sin límite
  if (s_sonido.size() > FRECUENCIA)
    s_sonido.erase(s_sonido.begin(), s_sonido.end() - FRECUENCIA);
}
}  // namespace

extern "C" {

// Configuración y entrada; antes de arrancar. `ancho` y `alto`, el lienzo (para el registro).
EMSCRIPTEN_KEEPALIVE int gc_iniciar(int ancho, int alto)
{
  if (s_iniciado)
    return 0;
  Common::RegisterMsgAlertHandler(AlAviso);
  UICommon::SetUserDirectory("/usuario");
  UICommon::Init();
  // Lo que el núcleo lleva de la carpeta Sys de Dolphin (--embed-file en /puchisys) se pasa a donde
  // Dolphin lo busca. Lo que pone la app (Config::SetCurrent) manda sobre los ajustes de cada juego.
  // - GameSettings (v0.81.5): los ajustes y parches de Dolphin para cada juego de GameCube (antes, en la
  //   v0.81.2, solo GFZ.ini de F-Zero GX, escrito aquí). Entre ellos, «Fix startup hang» de Eternal
  //   Darkness, sin el que el juego se queda al arrancar.
  // - GC (v0.81.4): las fuentes libres de la IPL. Sin la BIOS de la consola, los juegos leen de ahí el
  //   texto del sistema (F-Zero GX y Eternal Darkness leían basura al prepararlo).
  for (const char* sub : {GAMESETTINGS_DIR, GC_SYS_DIR})
  {
    const std::string origen = std::string("/puchisys/") + sub;
    const std::string destino = File::GetSysDirectory() + sub + DIR_SEP;
    File::CreateFullPath(destino);
    const File::FSTEntry arbol = File::ScanDirectoryTree(origen, false);
    for (const File::FSTEntry& f : arbol.children)
    {
      if (!f.isDirectory)
        File::Rename(f.physicalName, destino + f.virtualName);
    }
  }
  auto* log = Common::Log::LogManager::GetInstance();
  if (log)
  {
    log->RegisterListener(Common::Log::LogListener::LOG_WINDOW_LISTENER,
                          std::make_unique<Registro>());
    log->EnableListener(Common::Log::LogListener::LOG_WINDOW_LISTENER, true);
    log->EnableListener(Common::Log::LogListener::CONSOLE_LISTENER, false);
    log->EnableListener(Common::Log::LogListener::FILE_LISTENER, false);
    log->SetConfigLogLevel(Common::Log::LogLevel::LWARNING);
    for (auto t : {Common::Log::LogType::BOOT, Common::Log::LogType::VIDEO,
                   Common::Log::LogType::CORE, Common::Log::LogType::DVDINTERFACE,
                   Common::Log::LogType::HOST_GPU, Common::Log::LogType::MASTER_LOG,
                   Common::Log::LogType::OSREPORT, Common::Log::LogType::EXPANSIONINTERFACE})
      log->SetEnable(t, true);
  }

  Config::SetCurrent(Config::MAIN_CPU_CORE, PowerPC::CPUCore::CachedInterpreter);
  Config::SetCurrent(Config::MAIN_CPU_THREAD, false);
  Config::SetCurrent(Config::MAIN_EMULATION_SPEED, 0.0f);
  Config::SetCurrent(Config::MAIN_GFX_BACKEND, std::string("OGL"));
  Config::SetCurrent(Config::MAIN_AUDIO_BACKEND, std::string("No Audio Output"));
  Config::SetCurrent(Config::MAIN_DSP_HLE, true);
  Config::SetCurrent(Config::MAIN_SKIP_IPL, true);
  Config::SetCurrent(Config::MAIN_TIME_TRACKING, false);
  Config::SetCurrent(Config::MAIN_OSD_MESSAGES, false);
  Config::SetCurrent(Config::MAIN_FASTMEM, false);
  Config::SetCurrent(Config::MAIN_FASTMEM_ARENA, false);
  Config::SetCurrent(Config::MAIN_ENABLE_CHEATS, false);
  Config::SetCurrent(Config::MAIN_GC_LANGUAGE, 3);  // español en los juegos europeos
  // Tarjeta de 251 bloques (16 Mbit, 2 MB) en la ranura A, sin nada en la B
  Config::SetCurrent(Config::MAIN_SLOT_A, ExpansionInterface::EXIDeviceType::MemoryCard);
  Config::SetCurrent(Config::MAIN_SLOT_B, ExpansionInterface::EXIDeviceType::None);
  Config::SetCurrent(Config::MAIN_SERIAL_PORT_1, ExpansionInterface::EXIDeviceType::None);
  Config::SetCurrent(Config::MAIN_MEMORY_CARD_SIZE, 2);
  Config::SetCurrent(Config::GetInfoForSIDevice(0), SerialInterface::SIDEVICE_GC_CONTROLLER);
  for (int i = 1; i < 4; i++)
    Config::SetCurrent(Config::GetInfoForSIDevice(i), SerialInterface::SIDEVICE_NONE);

  // Vídeo: todo en este hilo, la imagen estirada a todo el lienzo (4:3)
  Config::SetCurrent(Config::GFX_BACKEND_MULTITHREADING, false);
  Config::SetCurrent(Config::GFX_ASPECT_RATIO, AspectMode::Stretch);
  Config::SetCurrent(Config::GFX_SHOW_FPS, false);
  Config::SetCurrent(Config::GFX_ENABLE_GPU_TEXTURE_DECODING, false);
  Config::SetCurrent(Config::GFX_SHADER_COMPILATION_MODE, ShaderCompilationMode::Synchronous);
  // Sin hilos de compilación (en WebAssembly no hay contextos compartidos); con gc_ajuste 8 (v0.81.17),
  // en mitad de la partida se compila sin esperar a la tarjeta gráfica
  Config::SetCurrent(Config::GFX_SHADER_COMPILER_THREADS, 0);
  Config::SetCurrent(Config::GFX_SHADER_PRECOMPILER_THREADS, 0);
  Config::SetCurrent(Config::GFX_WAIT_FOR_SHADERS_BEFORE_STARTING, false);
  // Lista de combinaciones de sombreadores por juego (v0.81.15): Dolphin la escribe en
  // /usuario/Cache/<código>.uidcache, la app la guarda y la devuelve antes de arrancar, y Dolphin las
  // prepara todas al arrancar (parche en ShaderCache.cpp). Sin cachés binarias: WebGL no las tiene.
  Config::SetCurrent(Config::GFX_SHADER_CACHE, true);
  File::CreateFullPath(File::GetUserPath(D_CACHE_IDX));
  // Algún juego pide en sus ajustes de Dolphin suavizado de bordes (MSAA): en el iPhone, sin él
  Config::SetCurrent(Config::GFX_MSAA, 1u);
  Config::SetCurrent(Config::GFX_SSAA, false);

  WindowSystemInfo wsi;
  wsi.type = WindowSystemType::Headless;
  g_controller_interface.Initialize(wsi);
  Pad::Initialize();
  Pad::InitializeGBA();
  Keyboard::Initialize();
  FreeLook::Initialize();

  Puchi::g_mando = GCPadStatus{};
  Puchi::g_mando.isConnected = true;
  Puchi::g_ceder = Ceder;
  Puchi::g_lienzo_ancho = ancho > 0 ? ancho : 640;
  Puchi::g_lienzo_alto = alto > 0 ? alto : 480;
  Anotar("[puchi] lienzo " + std::to_string(ancho) + "x" + std::to_string(alto));
  s_iniciado = true;
  return 0;
}
static bool s_registros_directos = true;  // gc_ajuste 39

// Ajustes antes de arrancar. 1: resolución interna (1 a 3); 9, en centésimas (150 es x1,5). 2: medir. 3: registro a la consola. 4: dibujo por
// software (para el reproductor de capturas). 6: dos hilos (solo en dolphin2h, v0.81.14): el dibujo de Dolphin
// en su propio hilo, a la vez que el procesador; devuelve si se ha puesto (gc_dos_hilos). 7: sonido directo
// (v0.81.16), sin la cola de granos del mezclador de Dolphin. 8: sombreadores sin parar el juego (v0.81.17):
// en mitad de la partida, Dolphin pide compilar y no espera; los dibujos que los necesitan se saltan hasta
// que la tarjeta gráfica acaba.
EMSCRIPTEN_KEEPALIVE void gc_ajuste(int clave, int valor)
{
  switch (clave)
  {
  case 1:
    s_resolucion = valor < 1 ? 1 : valor > 3 ? 3 : valor;
    Config::SetCurrent(Config::GFX_EFB_SCALE, s_resolucion);
    Puchi::g_escala_efb = 0;
    break;
  case 9:  // resolución interna en centésimas (v0.140.0: 125 es x1,25; hasta entonces, en décimas), después de la 1
  {
    const int d = valor < 100 ? 100 : valor > 300 ? 300 : valor;
    // Los ajustes de Dolphin, con la entera de encima (no es x1 para lo que cambia con la escala)
    s_resolucion = (d + 99) / 100;
    Config::SetCurrent(Config::GFX_EFB_SCALE, s_resolucion);
    Puchi::g_escala_efb = d % 100 ? d / 100.0f : 0.0f;
    // Con el juego en marcha (v0.129.0): Dolphin rehace su framebuffer al acabar la imagen, y el lienzo toma la medida nueva
    // antes de la siguiente
    if (Puchi::g_lienzo_ancho != 640 * d / 100)
    {
      Puchi::g_lienzo_ancho = 640 * d / 100;
      Puchi::g_lienzo_alto = 480 * d / 100;
      PuchiGL::g_lienzo_nuevo = true;
    }
    break;
  }
  case 3:
    s_registrar = valor != 0;
    break;
  case 4:  // solo para reproducir capturas aquí: el dibujo por software de Dolphin, su referencia de la GPU
    Config::SetCurrent(Config::MAIN_GFX_BACKEND, std::string(valor ? "Software Renderer" : "OGL"));
    // Lo de las caras es para WebGL: con el dibujo por software descartaba las que no eran (v0.134.0)
    if (valor)
      Puchi::g_unir_caras = false;
    break;
  case 5:  // alfa de destino sin mezcla de dos fuentes (Puchi::g_alfa_destino)
    Puchi::g_alfa_destino = valor;
    break;
  case 6:
#ifdef __EMSCRIPTEN_PTHREADS__
    if (Puchi::g_orden)
      break;  // la 11 manda
    s_dos_hilos = valor != 0;
    // Por debajo de los ajustes de cada juego: si Dolphin juega uno con un hilo (CPUThread = False, como
    // F-Zero GX), manda el del juego. gc_medida(13) dice después si ha arrancado con dos
    if (s_dos_hilos)
    {
      Config::SetBase(Config::MAIN_CPU_THREAD, true);
      Config::GetLayer(Config::LayerType::CurrentRun)->DeleteKey(Config::MAIN_CPU_THREAD.GetLocation());
    }
    else
    {
      Config::SetCurrent(Config::MAIN_CPU_THREAD, false);
    }
#endif
    break;
  case 7:  // sonido directo (1, por defecto) o con la cola de granos del mezclador de Dolphin (0)
    s_sonido_directo = valor != 0;
    break;
  case 8:  // sombreadores sin parar el juego (v0.81.17)
    Puchi::g_somb_sin_esperar = valor != 0;
    Config::SetCurrent(Config::GFX_SHADER_COMPILATION_MODE,
                       valor ? ShaderCompilationMode::AsynchronousSkipRendering :
                               ShaderCompilationMode::Synchronous);
    break;
  case 10:  // traza del código traducido: una de cada 2^valor entradas (0: nada)
    Puchi::g_tr_traza = valor > 0 && valor < 63 ? (1ull << valor) : 0;
    break;
  case 11:  // dos hilos con las órdenes en su sitio (v0.95.1, Puchi::g_orden), después de la 6
#ifdef __EMSCRIPTEN_PTHREADS__
    Puchi::g_orden = valor < 0 ? 0 : valor;
    if (valor)
    {
      // Por encima de los ajustes del juego: así pueden ir con dos hilos los que Dolphin juega con uno
      s_dos_hilos = true;
      Config::SetCurrent(Config::MAIN_CPU_THREAD, true);
      Config::SetCurrent(Config::MAIN_GPU_DETERMINISM_MODE, std::string("fake-completion"));
    }
#endif
    break;
  case 12:  // con la 11, sin esperar al dibujo (v0.95.2, Puchi::g_orden_libre)
#ifdef __EMSCRIPTEN_PTHREADS__
    Puchi::g_orden_libre = valor != 0;
#endif
    break;
  case 13:  // con la 11, cada cuántos ciclos se repasa la tubería de órdenes (v0.95.3; 30.000 por defecto)
    Puchi::g_orden_ciclos = valor < 1000 ? 1000 : valor > 200000 ? 200000 : valor;
    break;
  case 14:  // dibujos por lote como mucho (v0.95.3; 128 por defecto, 0: cada uno por su cuenta)
    PuchiGL::g_dibujos_por_lote = valor < 0 ? 0 : valor;
    break;
  case 15:  // los bloques de parámetros enteros, para comparar (v0.114.0)
    Puchi::g_parametros_enteros = valor != 0;
    break;
  case 16:  // un dibujo nuevo cada vez que cambia la cara que se descarta, como Dolphin (0; antes de arrancar)
    Puchi::g_unir_caras = valor != 0;
    break;
  case 17:  // un muestreador en cada dibujo, como Dolphin (0; antes de arrancar)
    PuchiGL::g_vestir = valor != 0;
    break;
  case 18:  // ahorrar batería (v0.122.0): en los juegos a 60 imágenes por segundo, dibujar una de cada dos
    Puchi::g_ahorro.store(valor != 0, std::memory_order_relaxed);
    break;
  case 19:  // «Mejorar imagen» (v0.126.0): 0 nada, 1 bordes suaves, 2 además escalada a la medida de la 20 y la 21
    PuchiGL::g_mejora.store(valor < 0 || valor > 2 ? 0 : valor, std::memory_order_relaxed);
    break;
  case 20:  // la imagen en la pantalla, en puntos: ancho
    PuchiGL::g_mejora_salida[0].store(valor, std::memory_order_relaxed);
    break;
  case 21:  // y alto
    PuchiGL::g_mejora_salida[1].store(valor, std::memory_order_relaxed);
    break;
  case 22:  // la nitidez, en porcentaje
    PuchiGL::g_mejora_fuerza.store(valor, std::memory_order_relaxed);
    break;
  case 30:  // cada sombreador declara solo las texturas que usa (v0.138.0); 0, siempre las ocho. Antes de arrancar
    Puchi::g_texturas_sueltas = valor != 0;
    break;
  case 31:  // la medida de cada textura, preguntada a ella y no en los parámetros (v0.138.0). Antes de arrancar
    Puchi::g_medida_textura = valor != 0;
    break;
  case 32:  // de los parámetros de píxeles, solo cuenta lo que lee el sombreador de cada dibujo (v0.138.0)
    Puchi::g_pixeles_justos = valor != 0;
    break;
  case 33:  // borrar un trozo de la imagen, cuando se vuelva a ella (v0.138.0); 0, al momento
    PuchiGL::g_borrar_tarde = valor != 0;
    break;
  case 34:  // la copia de un trozo borrado en una textura ya llena de ese color no se repite (v0.138.0); 0, siempre
    Puchi::g_copias_repetidas = valor != 0;
    break;
  case 23:  // finales de porción sin salir del código traducido (v0.130.0); 0, saliendo siempre, como antes
    Puchi::g_tr_porciones = valor != 0;
    break;
  case 38:  // lo que hace cada interrupción, sin el intérprete (v0.138.0); 0, como antes. Antes de traducir
    Puchi::g_tr_interrup = valor != 0;
    break;
  case 40:  // lo que el juego dibuja en un trozo para copiarlo, en una imagen pequeña (v0.141.0; 0, como antes)
    PuchiGL::g_aparte = valor != 0;
    break;
  case 43:  // menos trabajo por dibujo (v0.144.0): un bit por cosa (Core/Puchi.h, MENOS_*; 0, como antes)
    Puchi::g_menos = static_cast<u32>(valor);
    PuchiGL::g_cajas = (valor & Puchi::MENOS_CAJAS) != 0;
    break;
  case 45:  // el primer dibujo con unos sombreadores nuevos, cuando no quede ninguno compilándose (v0.171.0; 0, como antes)
    Puchi::g_estreno_solo = valor != 0;
    break;
  case 46:  // el campo acaba en la copia de la imagen y empieza con el mando recién leído (v0.174.0; 0, como antes)
    Puchi::g_corte = valor != 0;
    Puchi::g_corte_espera = false;
    Puchi::g_corte_hecho = 0;
    break;
  case 47:  // panorámico forzado (v0.180.0): la escena, con más ancho
    Puchi::g_panoramico = valor != 0;
    break;
  case 44:  // con FSR, las texturas más definidas (v0.145.0; 0, como antes)
    PuchiGL::g_mejora_detalle = valor != 0;
    break;
  case 42:  // los filtros leen la imagen sin copiarla antes (v0.142.0; 0, como antes)
    PuchiGL::g_mejora_directa = valor != 0;
    break;
  case 41:  // lo que la tarjeta gráfica no tiene que leer ni guardar (v0.141.0; 0, como antes)
    PuchiGL::g_justo = valor != 0;
    break;
  case 48:  // los envíos de 32 bytes de órdenes en los que no cambia nada, por el camino corto (v0.215.0; 0, como antes)
    CommandProcessor::g_puchi_rafagas = valor != 0;
    break;
  case 49:  // las tandas de vértices que llegan a trozos, sin volver a empezarlas con cada uno (v0.215.0; 0, como antes)
    Fifo::g_puchi_seguidos = valor != 0;
    break;
  case 39:  // los registros del hardware, sin la MMU (v0.138.0); 0, como antes
    s_registros_directos = valor != 0;
    break;
  case 35:  // con la 11, bytes de órdenes que se juntan antes de despertar al hilo de dibujo (v0.138.0; 0, ninguno)
    Puchi::g_avisos_juntos = valor < 0 ? 0 : valor;
    break;
  default:
    break;
  }
}

// Comprueba el disco (sin arrancarlo todavía): tiene que ser de GameCube
EMSCRIPTEN_KEEPALIVE int gc_arrancar(const char* ruta)
{
  if (!s_iniciado)
  {
    s_error = "Falta gc_iniciar.";
    return 1;
  }
  s_ruta = ruta ? ruta : "";
  // Para pruebas: un ejecutable suelto (.dol) arranca sin disco
  Puchi::g_dol.clear();
  // Para pruebas (v0.81.9): una grabación de «Capturar fotograma» (.dff) la reproduce el FifoPlayer de
  // Dolphin, un fotograma grabado por cada gc_fotograma
  if (s_ruta.size() > 4 && s_ruta.compare(s_ruta.size() - 4, 4, ".dff") == 0)
  {
    s_id = "DFF";
    return 0;
  }
  if (s_ruta.size() > 4 && s_ruta.compare(s_ruta.size() - 4, 4, ".dol") == 0)
  {
    s_id = "DOL";
    File::IOFile f(s_ruta, "rb");
    if (f)
    {
      Puchi::g_dol.resize(f.GetSize());
      if (!f.ReadBytes(Puchi::g_dol.data(), Puchi::g_dol.size()))
        Puchi::g_dol.clear();
    }
    return 0;
  }
  // Varios discos (v0.175.0): la lista que escribe la app, un fichero por línea
  s_discos.clear();
  if (s_ruta.size() > 4 && s_ruta.compare(s_ruta.size() - 4, 4, ".m3u") == 0)
  {
    std::string lista;
    File::ReadFileToString(s_ruta, lista);
    const std::string carpeta = s_ruta.substr(0, s_ruta.rfind('/') + 1);
    std::istringstream lineas(lista);
    for (std::string linea; std::getline(lineas, linea);)
    {
      if (!linea.empty())
        s_discos.push_back(carpeta + linea);
    }
    if (s_discos.empty())
    {
      s_error = "La lista de discos está vacía.";
      return 2;
    }
    s_ruta = s_discos.front();
    // Cuando el juego pide el otro disco (para el motor y espera la tapa), se le pone solo
    Config::SetBase(Config::MAIN_AUTO_DISC_CHANGE, true);
  }
  std::unique_ptr<DiscIO::Volume> volumen = DiscIO::CreateVolume(s_ruta);
  if (!volumen)
  {
    s_error = "No se reconoce el disco.";
    return 2;
  }
  if (volumen->GetVolumeType() != DiscIO::Platform::GameCubeDisc)
  {
    s_error = "No es un disco de GameCube.";
    return 3;
  }
  s_id = volumen->GetGameID();
  Anotar("[puchi] disco " + s_id);
  // El ejecutable principal, para traducirlo a WebAssembly (lo hace la app en el hilo del motor)
  LeerDol(*volumen);
  return 0;
}

// Varios discos (v0.175.0)
EMSCRIPTEN_KEEPALIVE int gc_discos()
{
  return static_cast<int>(s_discos.size());
}

// El disco puesto o el que está entrando, desde 0
EMSCRIPTEN_KEEPALIVE int gc_disco_puesto()
{
  if (s_discos.size() < 2 || !s_arrancado || s_terminado)
    return 0;
  const std::string ruta = Core::System::GetInstance().GetDVDInterface().PuchiDiscoPuesto();
  for (std::size_t i = 0; i < s_discos.size(); i++)
  {
    if (s_discos[i] == ruta)
      return static_cast<int>(i);
  }
  return 0;
}

// Pone un disco: abriendo la tapa, como en la consola, o al momento (`ya`: antes de cargar un estado). 1 si bien
EMSCRIPTEN_KEEPALIVE int gc_disco_poner(int i, int ya)
{
  if (!s_arrancado || s_terminado || i < 0 || i >= static_cast<int>(s_discos.size()))
    return 0;
  auto& system = Core::System::GetInstance();
  auto& di = system.GetDVDInterface();
  if (ya)
    return di.PuchiPonerDisco(s_discos[i]) ? 1 : 0;
  di.PuchiCambiarDisco(Core::CPUThreadGuard{system}, s_discos[i]);
  return 1;
}

// El ejecutable de otro disco del juego, para el traductor: hay juegos que lo cargan al cambiar. 1 si bien
EMSCRIPTEN_KEEPALIVE int gc_disco_dol(int i)
{
  if (i < 0 || i >= static_cast<int>(s_discos.size()))
    return 0;
  const std::unique_ptr<DiscIO::Volume> volumen = DiscIO::CreateVolume(s_discos[i]);
  if (!volumen)
    return 0;
  LeerDol(*volumen);
  return Puchi::g_dol.empty() ? 0 : 1;
}

// Un campo de vídeo; el primero arranca la consola. 0 si bien.
/*
 * Trucos (v0.181.0), con el motor de la app (nucleos/trucos_prog.h), después de cada campo. El código nuevo de los de Gecko (C2) va
 * entre 0x80001800 y 0x80003000, donde Dolphin pone el suyo y ningún juego guarda nada.
 */
#define TRP_GRANDE 1
#define TRP_CODIGO_LO 0x1800u
#define TRP_CODIGO_HI 0x3000u
#include "../trucos_prog.h"
static bool s_truco_en_codigo = false;
// Las veces que un truco ha cambiado código traducido: la app no las cuenta como cambios del juego
static u32 s_trucos_codigo = 0;
static uint8_t* puchi_ram(uint32_t* tam)
{
  if (!s_arrancado || s_terminado)
    return nullptr;
  auto& memoria = Core::System::GetInstance().GetMemory();
  *tam = memoria.GetRamSizeReal();
  return memoria.GetRAM();
}
static bool puchi_sitio(uint32_t dir, uint32_t tam, uint32_t* off)
{
  const uint32_t todo = Core::System::GetInstance().GetMemory().GetRamSizeReal();
  *off = dir & 0x3FFFFFFF;
  return ((dir >> 28) == 0x8 || (dir >> 28) == 0xC) && *off < todo && tam <= todo - *off;
}
static void puchi_cambia(uint32_t off, uint32_t tam)
{
  // Como el «icbi» del juego: fuera lo que Dolphin y la app tengan traducido de ahí
  const u32 lo = off & ~31u;
  auto& sistema = Core::System::GetInstance();
  sistema.GetJitInterface().InvalidateICache(0x80000000 | lo, (off + tam - lo + 31) & ~31u, true);
  // Y la caché de instrucciones de la consola, de donde lee el intérprete: sin esto, el truco no se notaba hasta que la app
  // volvía a traducir esa función (v0.183.0)
  for (u32 d = lo; d < off + tam; d += 32)
    sistema.GetPPCState().iCache.Invalidate(sistema.GetMemory(), sistema.GetJitInterface(), 0x80000000 | d);
  const u32 texto = Puchi::g_tr_lo & 0x01FFFFFF;
  if (off + tam > texto && off < texto + Puchi::g_tr_len)
  {
    s_truco_en_codigo = true;
    s_trucos_codigo++;
  }
}
static uint32_t puchi_botones(void) { return 0; }
// b y bl
static uint32_t puchi_salto(uint32_t off, uint32_t instr)
{
  return (instr >> 26) == 18 ? 0x80000000u + off + static_cast<uint32_t>(static_cast<int32_t>(instr << 6) >> 6 & ~3) : 0;
}

// La lista entera de los puestos, un programa por línea
EMSCRIPTEN_KEEPALIVE void gc_trucos(const char* texto)
{
  trpLista(texto);
}

EMSCRIPTEN_KEEPALIVE int gc_fotograma()
{
  if (s_terminado)
    return 1;
  if (!s_arrancado)
  {
    if (s_ruta.empty())
    {
      s_error = "Falta el disco.";
      return 1;
    }
    // A 16 bytes (v0.95.1): malloc solo asegura 8, y con la pila de C a 8 el código compilado se equivoca al
    // leer lo que guarda en ella (salían mal las texturas comprimidas, según cayera la memoria al abrir)
    s_pila_c = std::aligned_alloc(16, PILA_C);
    s_pila_app = std::aligned_alloc(16, PILA_ASYNCIFY);
    s_pila_consola = std::aligned_alloc(16, PILA_ASYNCIFY);
    if (!s_pila_c || !s_pila_app || !s_pila_consola)
    {
      s_error = "Sin memoria para arrancar la consola.";
      return 1;
    }
    emscripten_fiber_init_from_current_context(&s_fibra_app, s_pila_app, PILA_ASYNCIFY);
    emscripten_fiber_init(&s_fibra_consola, EntradaConsola, nullptr, s_pila_c, PILA_C,
                          s_pila_consola, PILA_ASYNCIFY);
    s_arrancado = true;
  }
  FrecuenciaMezclador(Core::System::GetInstance());
  const double t = Puchi::Ahora();
  auto& sistema = Core::System::GetInstance();
  // Con el corte en la copia de la imagen (v0.174.0), el juego mira el mando justo al seguir: se le da el de ahora
  if (Puchi::g_corte && Puchi::g_corte_hecho == 2)
    sistema.GetSerialInterface().UpdateDevices();
  emscripten_fiber_swap(&s_fibra_app, &s_fibra_consola);
  if (Puchi::g_corte && Puchi::g_corte_hecho == 1 && !s_terminado)
    sistema.GetVideoInterface().PuchiSacar();
  if (g_shader_cache)
    g_shader_cache->PuchiEscribirUids();
  s_ms_total += (Puchi::Ahora() - t) / 1000.0;
  if (s_terminado)
    return 1;
  s_campos++;
  SacarSonido(Core::System::GetInstance());
  trpAplicar();
  // Lo que un truco cambia en el código del juego se mira al momento
  if (Puchi::g_tr_activo && (static_cast<u64>(s_campos) % 60 == 0 || s_truco_en_codigo))
    Puchi::TraducidoComprobar(Core::System::GetInstance());
  s_truco_en_codigo = false;
  return 0;
}

// Capturar fotograma (v0.81.9): el grabador de Dolphin (FifoRecorder) guarda lo que la consola manda a la
// tarjeta gráfica durante `imagenes` imágenes, con los registros y la memoria que usa (texturas, vértices y
// listas). Se reproduce fuera con el FifoPlayer de Dolphin. 0 si empieza
static int s_captura = 0;  // 0 nada, 1 grabando, 2 escrita en RUTA_CAPTURA, 3 fallo
static bool s_captura_grabada = false;
static const char* const RUTA_CAPTURA = "/captura.dff";
EMSCRIPTEN_KEEPALIVE int gc_capturar(int imagenes)
{
  if (!s_arrancado || s_terminado)
    return 1;
  // Una captura anterior que no terminó (el juego no acabó ninguna imagen en el tiempo de la app) se corta
  if (s_captura == 1)
    Core::System::GetInstance().GetFifoRecorder().PuchiLiberar();
  File::Delete(RUTA_CAPTURA);
  s_captura = 1;
  s_captura_grabada = false;
  Core::System::GetInstance().GetFifoRecorder().StartRecording(imagenes < 1 ? 1 : imagenes,
                                                               [] { s_captura_grabada = true; });
  return 0;
}

// 0 mientras se graba; 2 escrita en /captura.dff; 3 fallo. La copia de la memoria del grabador se suelta
// cuando Dolphin deja de grabar del todo (un campo después de la última imagen)
EMSCRIPTEN_KEEPALIVE int gc_captura_lista()
{
  if (s_captura != 1)
    return s_captura;
  if (s_terminado)
    return s_captura = 3;
  auto& grabador = Core::System::GetInstance().GetFifoRecorder();
  if (!s_captura_grabada || OpcodeDecoder::g_record_fifo_data)
    return 0;
  FifoDataFile* f = grabador.GetRecordedFile();
  const bool ok = f && f->GetFrameCount() > 0 && f->Save(RUTA_CAPTURA);
  grabador.PuchiLiberar();
  s_captura = ok ? 2 : 3;
  if (!ok)
    s_error = "No se ha podido grabar el fotograma.";
  return s_captura;
}

// Para reproducir una captura (scripts/reproducir_fotograma_gc.mjs), después del primer campo: 1 y 2, el
// primer y el último dibujo que se hacen de cada imagen (para encontrar el que sale mal); 3 y 4, la primera y
// la última imagen; 5, cuántos dibujos tiene la imagen `valor`; 6, cuántas imágenes hay. -1 sin grabación
EMSCRIPTEN_KEEPALIVE int gc_fifo(int clave, int valor)
{
  FifoPlayer& f = Core::System::GetInstance().GetFifoPlayer();
  if (!f.GetFile())
    return -1;
  switch (clave)
  {
  case 1:
    f.SetObjectRangeStart(static_cast<u32>(valor));
    return 0;
  case 2:
    f.SetObjectRangeEnd(static_cast<u32>(valor));
    return 0;
  case 3:
    f.SetFrameRangeStart(static_cast<u32>(valor));
    return 0;
  case 4:
    f.SetFrameRangeEnd(static_cast<u32>(valor));
    return 0;
  case 5:
    return static_cast<int>(f.GetFrameObjectCount(static_cast<u32>(valor)));
  case 6:
    return static_cast<int>(f.GetFile()->GetFrameCount());
  default:
    return -1;
  }
}

// Imágenes dibujadas en el lienzo desde la llamada anterior
EMSCRIPTEN_KEEPALIVE int gc_presentadas()
{
  const u32 n = Puchi::g_presentadas;
  Puchi::g_presentadas = 0;
  s_presentadas_total += n;
  return static_cast<int>(n);
}

// Mando 1: botones con los bits de Dolphin, palancas y gatillos de 0 a 255 (centro 128, arriba es mayor)
EMSCRIPTEN_KEEPALIVE void gc_mando(int botones, int sx, int sy, int cx, int cy, int l, int r)
{
  GCPadStatus& m = Puchi::g_mando;
  m.button = static_cast<u16>(botones);
  m.stickX = static_cast<u8>(sx);
  m.stickY = static_cast<u8>(sy);
  m.substickX = static_cast<u8>(cx);
  m.substickY = static_cast<u8>(cy);
  m.triggerLeft = static_cast<u8>(l);
  m.triggerRight = static_cast<u8>(r);
  m.analogA = (botones & PAD_BUTTON_A) ? 0xFF : 0;
  m.analogB = (botones & PAD_BUTTON_B) ? 0xFF : 0;
  m.isConnected = true;
}

// Sonido desde la llamada anterior (estéreo intercalado); devuelve cuántos valores
EMSCRIPTEN_KEEPALIVE int gc_audio_copiar(s16* destino, int max)
{
  const int n = static_cast<int>(std::min<size_t>(s_sonido.size(), static_cast<size_t>(max) & ~1u));
  if (n > 0)
  {
    std::memcpy(destino, s_sonido.data(), n * sizeof(s16));
    s_sonido.erase(s_sonido.begin(), s_sonido.begin() + n);
  }
  return n;
}

EMSCRIPTEN_KEEPALIVE int gc_frecuencia()
{
  return FRECUENCIA;
}

EMSCRIPTEN_KEEPALIVE double gc_hz()
{
  if (!s_arrancado || s_terminado)
    return 60.0;
  const double hz = Core::System::GetInstance().GetVideoInterface().GetTargetRefreshRate();
  return hz > 1 ? hz : 60.0;
}

// Escribe la tarjeta en /tarjeta/A.raw; devuelve su tamaño (0 si aún no hay tarjeta)
EMSCRIPTEN_KEEPALIVE int gc_tarjeta_volcar()
{
  return PuchiTarjetaVolcar();
}

// Con dos hilos (v0.81.14), el hilo de dibujo se para mientras se guarda o se carga un estado, como hace
// Dolphin con su PauseAndLock: si no, sigue leyendo la tubería de órdenes con los punteros de antes y los
// escribe encima de los cargados (la GPU se desincroniza: «FIFO: Unknown Opcode»)
struct PausaDibujo
{
  bool dos = Core::System::GetInstance().IsDualCoreMode();
  PausaDibujo()
  {
    if (dos)
      Core::System::GetInstance().GetFifo().PauseAndLock();
  }
  ~PausaDibujo()
  {
    if (dos)
      Core::System::GetInstance().GetFifo().RestoreState(true);
  }
};

// Los estados, en la memoria del núcleo y sin fichero (v0.235.0): son 92 MB, y por el sistema de ficheros de Emscripten se
// copiaban tres veces más. Se guardan solo las páginas con algo (src/emulador/estadoComprimido.ts), que se juntan al principio
// de la misma copia, y eso puede ir a ratos con el juego ya en marcha
namespace
{
constexpr std::size_t PAGINA_ESTADO = 4096;
Common::UniqueBuffer<u8> s_estado;
std::size_t s_estado_n = 0;      // lo que ocupa entero
std::size_t s_estado_hecho = 0;  // hasta dónde se ha mirado
std::size_t s_estado_junto = 0;  // lo que ocupan las páginas con algo
std::vector<u8> s_estado_mapa;

void SoltarEstado()
{
  s_estado.reset();
  s_estado_n = s_estado_hecho = s_estado_junto = 0;
  std::vector<u8>().swap(s_estado_mapa);
}

int CopiarEstado()
{
  if (!s_arrancado || s_terminado)
    return 1;
  SoltarEstado();
  std::size_t trucos;
  {
    PausaDibujo pausa;
    // Primero la lista de la app: quitar un truco en el menú y guardar en seguida
    trucos = trpTam();
    s_estado_n = State::PuchiGuardarEstado(Core::System::GetInstance(), s_estado, trucos);
  }
  if (!s_estado_n)
  {
    SoltarEstado();
    s_error = "No se ha podido guardar el estado.";
    return 2;
  }
  // Detrás, lo que había antes de los trucos (v0.181.0). Es de este mismo momento: nada ha corrido entre medias
  if (trucos)
  {
    trpGuardar(s_estado.data() + s_estado_n);
    s_estado_n += trucos;
  }
  s_estado_mapa.assign((s_estado_n + PAGINA_ESTADO * 8 - 1) / (PAGINA_ESTADO * 8), 0);
  return 0;
}

// true cuando ya están todas las páginas
bool JuntarEstado(double ms)
{
  const double hasta = emscripten_get_now() + ms;
  u8* const datos = s_estado.data();
  while (s_estado_hecho < s_estado_n)
  {
    for (int k = 0; k < 64 && s_estado_hecho < s_estado_n; k++)
    {
      const std::size_t pagina = s_estado_hecho / PAGINA_ESTADO;
      const std::size_t n = std::min(PAGINA_ESTADO, s_estado_n - s_estado_hecho);
      const u8* p = datos + s_estado_hecho;
      u64 algo = 0;
      std::size_t i = 0;
      for (; i + 64 <= n && !algo; i += 64)
      {
        u64 v[8];
        std::memcpy(v, p + i, 64);
        algo = v[0] | v[1] | v[2] | v[3] | v[4] | v[5] | v[6] | v[7];
      }
      for (; i < n && !algo; i++)
        algo = p[i];
      if (algo)
      {
        s_estado_mapa[pagina >> 3] |= static_cast<u8>(1 << (pagina & 7));
        if (s_estado_junto != s_estado_hecho)
          std::memmove(datos + s_estado_junto, p, n);
        s_estado_junto += n;
      }
      s_estado_hecho += n;
    }
    if (emscripten_get_now() >= hasta)
      break;
  }
  return s_estado_hecho >= s_estado_n;
}
}  // namespace

// 0, copiar el momento (0 si va bien); 1, juntar las páginas con algo durante `n` ms como mucho (1 cuando están todas); 2, lo que
// ocupa entero; 3, lo juntado; 4 y 5, dónde está el mapa de páginas y cuánto ocupa; 6, dónde están los datos; 7, soltarlo; 8, sitio
// para `n` bytes, que carga después gc_estado_cargar(""): dónde está, o 0
EMSCRIPTEN_KEEPALIVE u32 gc_estado_memoria(int que, u32 n)
{
  const auto donde = [](const void* p) { return static_cast<u32>(reinterpret_cast<uintptr_t>(p)); };
  switch (que)
  {
  case 0:
    return static_cast<u32>(CopiarEstado());
  case 1:
    return JuntarEstado(n) ? 1 : 0;
  case 2:
    return static_cast<u32>(s_estado_n);
  case 3:
    return static_cast<u32>(s_estado_junto);
  case 4:
    return donde(s_estado_mapa.data());
  case 5:
    return static_cast<u32>(s_estado_mapa.size());
  case 6:
    return donde(s_estado.data());
  case 7:
    SoltarEstado();
    return 0;
  case 8:
    SoltarEstado();
    if (auto p = std::unique_ptr<u8[]>(new (std::nothrow) u8[n]))
      s_estado.assign(std::move(p), n);
    else
      return 0;
    s_estado_n = n;
    return donde(s_estado.data());
  }
  return 0;
}

// Con ruta, a un fichero (herramientas de prueba)
EMSCRIPTEN_KEEPALIVE int gc_estado_guardar(const char* ruta)
{
  if (const int r = CopiarEstado())
    return r;
  File::IOFile f(ruta, "wb");
  const bool bien = f && f.WriteBytes(s_estado.data(), s_estado_n);
  SoltarEstado();
  return bien ? 0 : 3;
}

EMSCRIPTEN_KEEPALIVE int gc_estado_cargar(const char* ruta)
{
  if (!s_arrancado || s_terminado)
    return 1;
  if (*ruta)
  {
    File::IOFile f(ruta, "rb");
    if (!f)
      return 2;
    SoltarEstado();
    s_estado_n = f.GetSize();
    s_estado.reset(s_estado_n);
    if (!f.ReadBytes(s_estado.data(), s_estado_n))
      return 2;
  }
  struct Suelta
  {
    ~Suelta() { SoltarEstado(); }
  } al_acabar;
  const std::span<u8> entero(s_estado.data(), s_estado_n);
  const size_t trucos = trpBuscar(entero.data(), entero.size());
  const std::span<u8> datos = entero.first(entero.size() - trucos), pie = entero.last(trucos);
  // Con la tapa abierta (a mitad de un cambio de disco), el estado se encontraría la unidad vacía (v0.175.0)
  auto& di = Core::System::GetInstance().GetDVDInterface();
  const bool tapa = s_discos.size() > 1 && !di.IsDiscInside();
  if (tapa)
    di.PuchiPonerDisco(di.PuchiDiscoPuesto());
  bool bien;
  {
    PausaDibujo pausa;
    bien = State::PuchiCargarEstado(Core::System::GetInstance(), datos);
  }
  if (!bien)
  {
    // El juego sigue, y nadie más le iba a decir que la tapa ya está cerrada (v0.181.0)
    if (tapa)
      di.PuchiCerrar();
    s_error = "El estado no es de esta versión o de este juego.";
    return 3;
  }
  trpCargado(pie.data(), pie.size());
  // El código del estado puede no ser el traducido (v0.113.0)
  Puchi::TraducidoComprobar(Core::System::GetInstance());
  s_muestras_pendientes = 0;
  s_ticks_antes = Core::System::GetInstance().GetCoreTiming().GetTicks();
  s_sonido.clear();
  return 0;
}

// El botón de reinicio de la consola (el juego decide qué hace)
EMSCRIPTEN_KEEPALIVE int gc_reiniciar()
{
  if (!s_arrancado || s_terminado)
    return 1;
  trpReinicia();
  Core::System::GetInstance().GetProcessorInterface().ResetButton_Tap();
  return 0;
}

EMSCRIPTEN_KEEPALIVE const char* gc_error()
{
  return s_error.c_str();
}

// La revisión del disco (v0.181.0): los trucos de Dolphin pueden ser de una sola
EMSCRIPTEN_KEEPALIVE int gc_revision()
{
  return SConfig::GetInstance().GetRevision();
}

EMSCRIPTEN_KEEPALIVE const char* gc_id()
{
  return s_id.c_str();
}

// Las últimas líneas del registro de Dolphin, separadas por saltos de línea
EMSCRIPTEN_KEEPALIVE const char* gc_registro()
{
  s_registro.clear();
  for (const auto& l : s_lineas)
    s_registro += l + "\n";
  return s_registro.c_str();
}

// Contadores acumulados: 0 ms dentro de la consola, 1 ms de GPU, 2 dibujos, 3 sombreadores,
// 4 KB leídos del disco, 5 imágenes presentadas, 6 campos. Con dos hilos (v0.81.14): 11 ms que trabaja el
// hilo de dibujo, 12 ms que el procesador lo espera y 13, 1 si la consola va con dos hilos
EMSCRIPTEN_KEEPALIVE double gc_medida(int cual)
{
  switch (cual)
  {
  case 0:
    return s_ms_total;
  case 1:
    return Puchi::g_us_gpu / 1000.0;
  case 2:
    return static_cast<double>(Puchi::g_dibujos);
  case 3:
    return static_cast<double>(Puchi::g_sombreadores);
  case 4:
    return static_cast<double>(Puchi::g_bytes_disco) / 1024.0;
  case 5:
    return s_presentadas_total + Puchi::g_presentadas;
  case 6:
    return s_campos;
  case 7:
    return static_cast<double>(Puchi::g_dsp_crc);
  case 8:
    return static_cast<double>(Puchi::g_ax_listas);
  case 9:
    return static_cast<double>(Puchi::g_ai_bloques);
  case 10:
  {
    // Mayor valor del sonido del DMA desde la última lectura
    const u32 m = Puchi::g_ai_max;
    Puchi::g_ai_max = 0;
    return static_cast<double>(m);
  }
  case 11:
    return Puchi::g_us_gpu_hilo / 1000.0;
  case 12:
    return Puchi::g_us_espera_gpu / 1000.0;
  case 13:
    return s_arrancado && Core::System::GetInstance().IsDualCoreMode() ? 1 : 0;
  case 14:  // combinaciones de sombreadores de la lista de la vez anterior
    return static_cast<double>(Puchi::g_lista_sombreadores);
  case 15:  // ms en prepararlas al arrancar
    return Puchi::g_ms_lista_sombreadores;
  case 16:  // KB de parámetros de los sombreadores subidos a la tarjeta gráfica
    return static_cast<double>(Puchi::g_bytes_parametros) / 1024.0;
  case 17:  // KB de vértices e índices
    return static_cast<double>(Puchi::g_bytes_vertices) / 1024.0;
  case 18:  // órdenes que van a WebGL (v0.117.0; hasta entonces, las que no cambiaban nada)
    return static_cast<double>(PuchiGL::g_cuenta.ordenes);
  case 19:  // veces que el mezclador de Dolphin se ha quedado sin sonido y ha repetido lo anterior
    return static_cast<double>(Puchi::g_mez_bucles);
  case 20:  // veces que el mezclador ha saltado sonido por tener de más
    return static_cast<double>(Puchi::g_mez_saltos);
  case 21:  // suma del nivel de la cola del mezclador (en medios granos) al sacar cada grano
    return static_cast<double>(Puchi::g_mez_nivel_suma);
  case 22:  // granos sacados
    return static_cast<double>(Puchi::g_mez_nivel_n);
  // Sombreadores sin parar el juego (v0.81.17). 23: 0 apagado, 1 activo sin KHR_parallel_shader_compile (se
  // espera al acabar la imagen), 2 activo con ella
  case 23:
    return Puchi::g_somb_diferir ? (Puchi::g_somb_kpsc ? 2 : 1) : 0;
  case 24:  // programas enlazados sin esperar
    return static_cast<double>(Puchi::g_somb_diferidos);
  case 25:  // comprobados y preparados
    return static_cast<double>(Puchi::g_somb_listos);
  case 26:  // dibujos saltados mientras se compilaban
    return static_cast<double>(Puchi::g_somb_saltados);
  case 27:  // pendientes ahora
    return Puchi::g_somb_pendientes;
  case 28:  // ms en pedirlos (generar el código y las llamadas a WebGL)
    return Puchi::g_somb_us_compilar / 1000.0;
  case 29:  // ms en preguntar si ya están
    return Puchi::g_somb_us_consulta / 1000.0;
  case 30:  // ms en comprobarlos y prepararlos
    return Puchi::g_somb_us_terminar / 1000.0;
  case 31:  // lo más que se ha tardado en una imagen en recogerlos, desde la última lectura
  {
    const double m = Puchi::g_somb_us_max;
    Puchi::g_somb_us_max = 0;
    return m / 1000.0;
  }
  case 32:  // los que no se han podido enlazar
    return static_cast<double>(Puchi::g_somb_fallidos);
  case 33:  // paletas aplicadas a copias del EFB (v0.81.19)
    return static_cast<double>(Puchi::g_paletas);
  case 34:  // texturas creadas por Dolphin, sin una igual libre en su grupo (v0.81.20)
    return static_cast<double>(Puchi::g_texturas_nuevas);
  case 35:  // copias del EFB reinterpretadas o con paleta reutilizadas en lugar de rehacerlas (v0.81.20)
    return static_cast<double>(Puchi::g_derivadas_reusadas);
  // Dos hilos con las órdenes en su sitio (v0.95.1). 36: si va así; 37: avisos de token y finish; 38: los que
  // han esperado al dibujo; 39: lecturas de la imagen (también con un hilo)
  case 36:
    return s_arrancado && Core::System::GetInstance().GetFifo().PuchiOrden() ? 1 : 0;
  case 37:
    return static_cast<double>(Puchi::g_orden_avisos);
  case 38:
    return static_cast<double>(Puchi::g_orden_esperas);
  case 39:
    return static_cast<double>(Puchi::g_orden_lecturas);
  // Órdenes de OpenGL en lotes (v0.95.3). 40: lotes; 41: dibujos; 42: unidos al anterior; 43: subidas de datos
  case 40:
    return static_cast<double>(PuchiGL::g_cuenta.lotes);
  case 41:
    return static_cast<double>(PuchiGL::g_cuenta.dibujos);
  case 42:
    return static_cast<double>(PuchiGL::g_cuenta.fundidos);
  case 43:
    return static_cast<double>(PuchiGL::g_cuenta.subidas);
  case 44:  // de la lista de combinaciones de la vez anterior, las que aún no están (v0.98.1)
    return Puchi::g_lista_pendientes;
  case 45:  // cambios de mezcla con un alfa de destino constante que WebGL no puede escribir (v0.113.0)
    return static_cast<double>(Puchi::g_alfa_sin_poner);
  case 46:  // KB subidos de verdad a la tarjeta gráfica, con las medidas redondas (v0.114.0)
    return static_cast<double>(PuchiGL::g_cuenta.bytes) / 1024.0;
  case 47:  // ms en dar a WebGL las órdenes de los lotes
    return PuchiGL::g_cuenta.ms;
  case 48:  // ms en entregar las imágenes a la app, con el dibujo en su hilo
    return Puchi::g_ms_entrega;
  case 49:  // cambios de la cara que se descarta sin dibujo nuevo (v0.117.0)
    return static_cast<double>(Puchi::g_caras_unidas);
  case 50:  // imágenes que no se han dibujado, ahorrando batería (v0.122.0)
    return static_cast<double>(Puchi::g_saltadas);
  case 51:  // copias de esas imágenes que no se conocían: la imagen se ha rehecho
    return static_cast<double>(Puchi::g_copias_sueltas);
  case 52:  // y las que se han dibujado después, porque el juego se ha parado en ellas
    return static_cast<double>(Puchi::g_rematadas);
  case 53:  // y las que se han dibujado pudiendo no hacerlo, por qué (Puchi.h)
  case 54:
  case 55:
  case 56:
    return static_cast<double>(Puchi::g_sin_ahorro[cual - 53]);
  case 57:  // la resolución con la que se dibuja de verdad (v0.129.0)
    return Puchi::g_escala_real;
  case 58:  // primeros dibujos con unos sombreadores recién compilados (v0.135.0)
    return static_cast<double>(Puchi::g_estrenos);
  case 59:  // dibujos que han esperado a la imagen siguiente porque en esta ya había bastantes
    return static_cast<double>(Puchi::g_estrenos_saltados);
  case 60:
    return Puchi::g_estreno_us / 1000.0;
  case 61:  // y lo más que han ocupado en una imagen, desde la última lectura
  {
    const double m = Puchi::g_estreno_us_max;
    Puchi::g_estreno_us_max = 0;
    return m / 1000.0;
  }
  case 62:  // cambios de destino del dibujo (v0.138.0): en el iPhone, cada uno es una pasada
    return static_cast<double>(PuchiGL::g_cuenta.destinos);
  case 70:  // veces que se ha despertado al hilo de dibujo (v0.138.0)
    return static_cast<double>(Puchi::g_despertares);
  case 71:  // y las que se ha dejado para cuando haya más
    return static_cast<double>(Puchi::g_avisos_guardados);
  case 73:  // trozos dibujados aparte (v0.141.0)
    return static_cast<double>(PuchiGL::g_cuenta.apartes);
  case 74:  // y los que ha habido que llevar a la imagen
    return static_cast<double>(PuchiGL::g_cuenta.pegados);
  case 75:  // cargas de la geometría que ya estaban igual (v0.144.0)
    return static_cast<double>(Puchi::g_xf_iguales);
  case 76:  // dibujos con la combinación de sombreadores calculada entera, y los que en el banco no han coincidido
    return static_cast<double>(Puchi::g_buscados);
  case 77:
    return static_cast<double>(Puchi::g_buscados_mal);
  case 78:  // dibujos juntados con otro que no era el anterior
    return static_cast<double>(PuchiGL::g_cuenta.juntados);
  case 79:  // la entrega por partes, una imagen de cada 32 (v0.151.0): ms esperando las órdenes, la tarjeta y la imagen
  case 80:
  case 81:
    return Puchi::g_entrega_partes[cual - 79];
  case 82:  // imágenes medidas así
    return static_cast<double>(Puchi::g_entrega_muestras);
  case 83:  // y las que tenían un error de WebGL apuntado
    return static_cast<double>(Puchi::g_entrega_errores);
  case 85:  // dibujos que han esperado a que no quedara ningún sombreador compilándose (v0.171.0)
    return static_cast<double>(Puchi::g_estrenos_esperados);
  case 89:  // campos cortados en la copia de la imagen (v0.174.0)
    return static_cast<double>(Puchi::g_cortes);
  case 90:  // copias de la imagen pedidas al abrir (v0.179.0)
    return static_cast<double>(Puchi::g_copias_pedidas);
  case 92:  // veces que un truco ha cambiado código traducido (v0.181.0)
    return static_cast<double>(s_trucos_codigo);
  case 91:  // si el juego dibuja en panorámico, por sus proyecciones (v0.180.0)
    return g_widescreen && g_widescreen->IsGameWidescreen() ? 1 : 0;
  case 86:  // sombreadores propios de Dolphin compilados esperando en mitad de la partida
    return static_cast<double>(Puchi::g_somb_directos);
  case 87:  // sus ms
    return Puchi::g_somb_directos_us / 1000.0;
  case 88:  // y lo más que ha tardado uno desde la última lectura
  {
    const double m = Puchi::g_somb_directos_us_max;
    Puchi::g_somb_directos_us_max = 0;
    return m / 1000.0;
  }
  case 84:  // la cuarta parte de la entrega: ms mandando la imagen al motor (v0.152.0)
    return Puchi::g_entrega_partes[3];
  case 72:  // copias de la pantalla rotas que se han quitado al cargar un estado antiguo (v0.140.0)
    return static_cast<double>(Puchi::g_copias_rotas);
  default:
    return 0;
  }
}

// ------------------------------------------------------------------ código traducido
// El DOL del disco (vacío si no se pudo leer)
EMSCRIPTEN_KEEPALIVE int gc_dol_tam()
{
  return static_cast<int>(Puchi::g_dol.size());
}
EMSCRIPTEN_KEEPALIVE u8* gc_dol()
{
  return Puchi::g_dol.data();
}
// Dirección de la RAM de la consola en la memoria de WebAssembly (después de arrancar)
EMSCRIPTEN_KEEPALIVE u8* gc_tr_ram()
{
  if (!s_arrancado || s_terminado)
    return nullptr;
  return Core::System::GetInstance().GetMemory().GetRAM();
}
// Reserva el bloque de estado (64 KB) y el primer nivel del mapa (v0.81.11: toda la RAM, en páginas de
// 4 KB; las páginas del mapa, con gc_tr_pagina). [lo, lo + len): el texto del DOL. Devuelve el bloque.
// El bloque de estado y el primer nivel del mapa, fijos (v0.81.14): el código traducido lleva sus direcciones
// dentro, y con una dirección que no cambia entre sesiones el de una sesión vale para la siguiente (caché)
alignas(65536) static u8 s_tr_estado[65536];
static u32 s_tr_mapa[0x01800000 >> 12];

EMSCRIPTEN_KEEPALIVE u8* gc_tr_preparar(u32 lo, u32 len)
{
  Puchi::g_tr_activo = false;
  Puchi::LiberarMapa();
  Puchi::g_tr_estado = s_tr_estado;
  Puchi::g_tr_mapa = s_tr_mapa;
  std::memset(s_tr_estado, 0, sizeof(s_tr_estado));
  std::memset(s_tr_mapa, 0, sizeof(s_tr_mapa));
  Puchi::g_tr_lo = lo;
  Puchi::g_tr_len = len;
  Puchi::g_tr_est = {};
  return Puchi::g_tr_estado;
}
// El vector de SPR de Dolphin: el código traducido las lee y escribe ahí directamente
EMSCRIPTEN_KEEPALIVE u32* gc_tr_spr()
{
  return Core::System::GetInstance().GetPPCState().spr;
}
// Las excepciones pendientes del procesador (ppc_state.Exceptions): el código traducido las mira al activar MSR[EE]
EMSCRIPTEN_KEEPALIVE u32* gc_tr_excepciones()
{
  return &Core::System::GetInstance().GetPPCState().Exceptions;
}
// Dónde está el procesador de la consola, para el rastro del arranque (v0.81.5).
// 0: PC, 1: LR, 2: MSR, 3: SRR0 (PC de la última excepción), 4: hilo del sistema en marcha (0x800000E4),
// 5: parches aplicados al DOL, 6: MMU.
EMSCRIPTEN_KEEPALIVE u32 gc_cpu(int cual)
{
  if (!s_arrancado || s_terminado)
    return 0;
  auto& system = Core::System::GetInstance();
  auto& p = system.GetPPCState();
  Puchi::Soltar(p);
  switch (cual)
  {
  case 0:
    return p.pc;
  case 1:
    return p.spr[SPR_LR];
  case 2:
    return p.msr.Hex;
  case 3:
    return p.spr[SPR_SRR0];
  case 4:
  {
    const u8* ram = system.GetMemory().GetRAM();
    return ram ? (u32(ram[0xE4]) << 24) | (u32(ram[0xE5]) << 16) | (u32(ram[0xE6]) << 8) | ram[0xE7] : 0;
  }
  case 5:  // parches del juego aplicados al ejecutable que se traduce
    return Puchi::g_parches_dol;
  case 6:  // el juego necesita la MMU (sus ajustes en Dolphin): el código traducido no la lleva
    return Config::Get(Config::MAIN_MMU) ? 1 : 0;
  default:
    // 32 a 63: los registros generales (para recorrer la pila en las pruebas)
    return cual >= 32 && cual < 64 ? p.gpr[cual - 32] : 0;
  }
}
EMSCRIPTEN_KEEPALIVE u32* gc_tr_mapa()
{
  return Puchi::g_tr_mapa;
}
// La página del mapa de la dirección (la crea si no existe): 1024 casillas, una por instrucción
EMSCRIPTEN_KEEPALIVE u32* gc_tr_pagina(u32 direccion)
{
  return Puchi::PaginaMapa(direccion, true);
}
// Módulo del juego traducido (v0.81.11): poner (1) o quitar (0) su texto [lo, lo + len) del mapa.
// Con 2, si sigue en el mapa (una invalidación de la caché de instrucciones lo quita).
EMSCRIPTEN_KEEPALIVE int gc_tr_region(u32 lo, u32 len, int que)
{
  if (que == 1)
    Puchi::RegionModulo(lo, len);
  else if (que == 0)
    Puchi::QuitarRegion(lo, len);
  else if (que == 3)
    Puchi::LimpiarNo(lo, len);
  return Puchi::RegionActiva(lo) ? 1 : 0;
}
// Direcciones más repetidas (v0.81.12): tabla 0, bloques del intérprete de Dolphin; 1, vueltas por una
// instrucción que no hace el código traducido; 2, saltos a direcciones sin traducir; desde la v0.81.13, 3 y 4,
// lecturas y escrituras del código traducido fuera de la RAM (una de cada 16, con los bytes en los ciclos). Escribe en `salida` las
// `max` primeras (pc, veces y ciclos) y vacía la tabla; devuelve cuántas
EMSCRIPTEN_KEEPALIVE int gc_tr_calientes(int tabla, u32* salida, int max)
{
  return Puchi::Calientes(tabla, salida, max);
}
// Accesos a direcciones que no existen desde la última vez (v0.81.22): en salida[0] cuántos y, detrás, los más
// repetidos (pc, dirección con el bit 0 a 1 si escribe, y veces); devuelve cuántas parejas
EMSCRIPTEN_KEEPALIVE int gc_invalidos(u32* salida, int max)
{
  return Puchi::AccesosInvalidos(salida, max);
}

// Activa el código traducido con su despachador (una función de la tabla); 0 lo quita
EMSCRIPTEN_KEEPALIVE void gc_tr_activar(int funcion)
{
  Puchi::g_tr_correr = reinterpret_cast<u32 (*)(u32)>(static_cast<uintptr_t>(funcion));
  Puchi::g_tr_activo = funcion != 0 && Puchi::g_tr_estado && Puchi::g_tr_mapa;
}
// Los tramos del ejecutable que se han traducido (dirección y bytes, v0.113.0): los que hay que vigilar por si cambian
EMSCRIPTEN_KEEPALIVE void gc_tr_codigo(const u32* tramos, int n)
{
  Puchi::CodigoTraducido(tramos, n);
}
EMSCRIPTEN_KEEPALIVE int gc_tr_activo()
{
  return Puchi::g_tr_activo ? 1 : 0;
}
// Los registros del hardware, sin pasar por la MMU (v0.138.0): la dirección, con la tabla de los BAT como hace ella. false: otra
// cosa (la imagen, la tubería, otra zona, sin alinear) y va por el camino de siempre
static inline bool RegistroDirecto(Core::System& system, u32 ea, u32 bytes, u32* dir)
{
  if ((ea >> 16) != 0xCC00 || (ea & 0xF000) == 0x8000 || (ea & (bytes - 1)) || bytes > 4 || bytes == 3 ||
      !s_registros_directos || !system.GetPPCState().msr.DR)
    return false;
  const u32 bat = system.GetMMU().GetDBATTable()[ea >> PowerPC::BAT_INDEX_SHIFT];
  *dir = (bat & PowerPC::BAT_RESULT_MASK) | (ea & (PowerPC::BAT_PAGE_SIZE - 1));
  return (bat & PowerPC::BAT_MAPPED_BIT) && (*dir >> 16) == 0x0C00;
}
// Accesos del código traducido fuera de la RAM (registros del hardware, caché bloqueada...)
EMSCRIPTEN_KEEPALIVE u32 gc_mmio_leer(u32 ea, u32 bytes)
{
  const Puchi::EnDolphin en_dolphin;
  auto& system = Core::System::GetInstance();
  auto& mmu = system.GetMMU();
  // Una de cada 16 en la tabla de las más repetidas (v0.81.13), con el tamaño en la columna de los ciclos
  if ((++Puchi::g_tr_est.mmioL & 15) == 0)
    Puchi::ContarCaliente(3, ea, static_cast<s32>(bytes));
  if (u32 dir; RegistroDirecto(system, ea, bytes, &dir))
  {
    auto* const io = system.GetMemory().GetMMIOMapping();
    return bytes == 2 ? io->Read<u16>(system, dir) : bytes == 4 ? io->Read<u32>(system, dir) : io->Read<u8>(system, dir);
  }
  switch (bytes)
  {
  case 1:
    return mmu.Read<u8>(ea);
  case 2:
    return mmu.Read<u16>(ea);
  default:
    return mmu.Read<u32>(ea);
  }
}
EMSCRIPTEN_KEEPALIVE void gc_mmio_escribir(u32 ea, u32 valor, u32 bytes)
{
  const Puchi::EnDolphin en_dolphin;
  auto& system = Core::System::GetInstance();
  auto& mmu = system.GetMMU();
  if ((++Puchi::g_tr_est.mmioE & 15) == 0)
    Puchi::ContarCaliente(4, ea, static_cast<s32>(bytes));
  if (u32 dir; RegistroDirecto(system, ea, bytes, &dir))
  {
    auto* const io = system.GetMemory().GetMMIOMapping();
    if (bytes == 2)
      io->Write<u16>(system, dir, static_cast<u16>(valor));
    else if (bytes == 4)
      io->Write<u32>(system, dir, valor);
    else
      io->Write<u8>(system, dir, static_cast<u8>(valor));
    return;
  }
  switch (bytes)
  {
  case 1:
    mmu.Write<u8>(valor, ea);
    break;
  case 2:
    mmu.Write<u16>(valor, ea);
    break;
  case 32:  // dcbz
    for (u32 k = 0; k < 32; k += 4)
      mmu.Write<u32>(0, ea + k);
    break;
  case 0x100:  // una SPR con efectos (v0.130.0; generador.js, SPR_EFECTOS): su número, en `ea`
  {
    auto& p = system.GetPPCState();
    const u32 n = ea & 0x3FF, r0 = p.gpr[0];
    p.gpr[0] = valor;
    Interpreter::mtspr(system.GetInterpreter(), UGeckoInstruction{0x7C0003A6 | ((n & 31) << 16) | ((n >> 5) << 11)});
    p.gpr[0] = r0;
    break;
  }
  default:
    mmu.Write<u32>(valor, ea);
    break;
  }
}
// La tubería de órdenes de dibujo y la caché bloqueada para el código traducido (v0.81.13): escribe en la tubería y
// lee y escribe la caché bloqueada él mismo, como hacen los recompiladores de Dolphin, y solo llama a gc_tr_fifo
// cuando la tubería tiene 32 bytes o más. Salida: dirección de gather_pipe_ptr, su base, gc_tr_fifo (en la tabla),
// la caché bloqueada y su tamaño (0 si no hay)
EMSCRIPTEN_KEEPALIVE void gc_tr_fifo()
{
  const Puchi::EnDolphin en_dolphin;
  Core::System::GetInstance().GetGPFifo().FastCheckGatherPipe();
}
EMSCRIPTEN_KEEPALIVE void gc_tr_hardware(u32* salida)
{
  auto& system = Core::System::GetInstance();
  auto& ppc = system.GetPPCState();
  auto& memory = system.GetMemory();
  salida[0] = static_cast<u32>(reinterpret_cast<uintptr_t>(&ppc.gather_pipe_ptr));
  salida[1] = static_cast<u32>(reinterpret_cast<uintptr_t>(ppc.gather_pipe_base_ptr));
  salida[2] = static_cast<u32>(reinterpret_cast<uintptr_t>(&gc_tr_fifo));
  salida[3] = static_cast<u32>(reinterpret_cast<uintptr_t>(memory.GetL1Cache()));
  salida[4] = memory.GetL1Cache() ? memory.GetL1CacheSize() : 0;
}
// El reloj de Dolphin para mftb en el código traducido (v0.81.14): la dirección de CoreTiming::Globals, o 0 con
// overclock (el código traducido cuenta los ciclos que quedan sin el factor de DowncountToCycles)
static_assert(offsetof(CoreTiming::Globals, global_timer) == 0);
static_assert(offsetof(CoreTiming::Globals, slice_length) == 8);
static_assert(offsetof(CoreTiming::Globals, fake_TB_start_value) == 16);
static_assert(offsetof(CoreTiming::Globals, fake_TB_start_ticks) == 24);
EMSCRIPTEN_KEEPALIVE u32 gc_tr_reloj()
{
  auto& g = Core::System::GetInstance().GetCoreTiming().GetGlobals();
  if (g.last_OC_factor_inverted != 1.0f)
    return 0;
  return static_cast<u32>(reinterpret_cast<uintptr_t>(&g));
}
// Punteros (en la tabla de funciones) de los accesos fuera de la RAM, para importarlos sin JavaScript
EMSCRIPTEN_KEEPALIVE void gc_tr_funciones(int* salida)
{
  salida[0] = static_cast<int>(reinterpret_cast<uintptr_t>(&gc_mmio_leer));
  salida[1] = static_cast<int>(reinterpret_cast<uintptr_t>(&gc_mmio_escribir));
  salida[2] = static_cast<int>(reinterpret_cast<uintptr_t>(&Puchi::Porcion));
  salida[3] = Puchi::g_tr_interrup;   // rfi y WPAR sin salir (v0.138.0)
}
// Contadores del código traducido: 0 entradas, 1 no soportadas, 2 sin traducir, 3 pausas,
// 4 paradas, 5 continuaciones, 6 sin continuación, 7 ciclos traducidos, 8 ciclos de Dolphin,
// 9 bloques de Dolphin, 10 lecturas fuera de la RAM, 11 escrituras, 12 invalidaciones en el texto,
// 13 su primera dirección, 14 cambios del texto, 15 su dirección, 16 activo, 17 esperas, 18 módulos
// quitados por una invalidación, 19 la dirección de la última, 20 pedidas, 21 porciones sin salir,
// 22 excepciones que han entrado sin el intérprete
EMSCRIPTEN_KEEPALIVE double gc_tr_medida(int cual)
{
  const auto& e = Puchi::g_tr_est;
  const u64 v[] = {e.entradas, e.noSoportadas, e.sinTraducir, e.pausas, e.paradas, e.continuaciones,
                   e.sinContinuacion, e.ciclosTr, e.ciclosInt, e.bloquesInt, e.mmioL, e.mmioE,
                   e.invalidadas, e.invalidadaDir, e.cambios, e.cambioDir, Puchi::g_tr_activo ? 1u : 0u,
                   e.esperas, e.modulosQuitados, e.moduloQuitadoDir, e.pedidas, e.porciones,
                   e.vectores};
  return cual >= 0 && cual < static_cast<int>(std::size(v)) ? static_cast<double>(v[cual]) : 0;
}

// Para la consola y suelta lo que se pueda (el lienzo lo suelta la app)
EMSCRIPTEN_KEEPALIVE void gc_descargar()
{
  Puchi::g_tr_activo = false;
  if (!s_arrancado || s_terminado)
    return;
  auto& system = Core::System::GetInstance();
  Core::Stop(system);
  // La fibra sale del bucle de la CPU y deshace el arranque (vídeo, sonido, tarjeta)
  emscripten_fiber_swap(&s_fibra_app, &s_fibra_consola);
}

int main()
{
  return 0;
}
}  // extern "C"
