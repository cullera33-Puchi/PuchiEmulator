// PlayStation 2 (en pruebas): Play! en un solo hilo para un Worker del navegador. La GS dibuja con
// WebGL 2 en el OffscreenCanvas que la página deja en specialHTMLTargets['!lienzo']; el disco se lee
// por su ruta (el Worker lo monta con WORKERFS, sin copiarlo); el sonido se guarda aquí y el Worker lo
// recoge después de cada fotograma; el mando llega como máscara de botones y cuatro ejes.
#include <cstdio>
#include <cstring>
#include <exception>
#include <string>
#include <vector>
#include <emscripten.h>
#include <emscripten/html5.h>
#include "PS2VM.h"
#include "PS2VM_Preferences.h"
#include "AppConfig.h"
#include "ee/PS2OS.h"
#include "GSH_OpenGLJs.h"
#include "PadHandler.h"
#include "ControllerInfo.h"
#include "sound/SoundHandler.h"
#include "Jitter_CodeGen_Wasm.h"
#include "MemoryUtils.h"
#include "BasicBlock.h"
// Ruta base de la configuración de Play! (/work, en la memoria del módulo)
#include "DefaultAppConfig.h"

extern "C" uint32 LWL_Proxy(uint32, uint32, CMIPS*);
extern "C" uint32 LWR_Proxy(uint32, uint32, CMIPS*);
extern "C" uint64 LDL_Proxy(uint32, uint64, CMIPS*);
extern "C" uint64 LDR_Proxy(uint32, uint64, CMIPS*);
extern "C" void SWL_Proxy(uint32, uint32, CMIPS*);
extern "C" void SWR_Proxy(uint32, uint32, CMIPS*);
extern "C" void SDL_Proxy(uint32, uint64, CMIPS*);
extern "C" void SDR_Proxy(uint32, uint64, CMIPS*);

// La máquina de Play! con las funciones que llama el código traducido registradas antes de crearla
class CPs2VmPuchi : public CPS2VM
{
protected:
	void CreateVM() override
	{
		using R = Jitter::CWasmFunctionRegistry;
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&EmptyBlockHandler), "_EmptyBlockHandler", "vi");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_GetByteProxy), "_MemoryUtils_GetByteProxy", "iii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_GetHalfProxy), "_MemoryUtils_GetHalfProxy", "iii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_GetWordProxy), "_MemoryUtils_GetWordProxy", "iii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_GetDoubleProxy), "_MemoryUtils_GetDoubleProxy", "jii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_SetByteProxy), "_MemoryUtils_SetByteProxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_SetHalfProxy), "_MemoryUtils_SetHalfProxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_SetWordProxy), "_MemoryUtils_SetWordProxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_SetDoubleProxy), "_MemoryUtils_SetDoubleProxy", "viji");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&LWL_Proxy), "_LWL_Proxy", "iiii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&LWR_Proxy), "_LWR_Proxy", "iiii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&LDL_Proxy), "_LDL_Proxy", "jiji");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&LDR_Proxy), "_LDR_Proxy", "jiji");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&SWL_Proxy), "_SWL_Proxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&SWR_Proxy), "_SWR_Proxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&SDL_Proxy), "_SDL_Proxy", "viji");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&SDR_Proxy), "_SDR_Proxy", "viji");
		CPS2VM::CreateVM();
	}
};

// Mando: botones en el orden de PS2::CControllerInfo (bit 4 = arriba ... bit 19 = R3) y los cuatro ejes
// de 0 a 255 (128 en el centro). Se pasa a la consola en cada vblank
static uint32 botones = 0;
static uint8 ejes[4] = {0x80, 0x80, 0x80, 0x80};

class CPH_Puchi : public CPadHandler
{
public:
	void Update(uint8* ram) override
	{
		for(auto* interfaz : m_interfaces)
		{
			for(unsigned int i = 0; i < PS2::CControllerInfo::MAX_BUTTONS; i++)
			{
				auto boton = static_cast<PS2::CControllerInfo::BUTTON>(i);
				if(PS2::CControllerInfo::IsAxis(boton))
					interfaz->SetAxisState(0, boton, ejes[i], ram);
				else
					interfaz->SetButtonState(0, boton, (botones >> i) & 1, ram);
			}
		}
	}
};

// Sonido: lo que manda el SPU2 (estéreo, 16 bits), guardado hasta que el Worker lo recoge
static std::vector<int16> sonido;
static unsigned int frecuencia = 44100;

class CSH_Puchi : public CSoundHandler
{
public:
	void Reset() override
	{
		sonido.clear();
	}
	void Write(int16* muestras, unsigned int cuantas, unsigned int hz) override
	{
		frecuencia = hz;
		// Como mucho un segundo guardado: si nadie lo recoge, se descarta lo más viejo
		if(sonido.size() > hz * 2) sonido.erase(sonido.begin(), sonido.begin() + cuantas);
		sonido.insert(sonido.end(), muestras, muestras + cuantas);
	}
	bool HasFreeBuffers() override
	{
		return true;
	}
	void RecycleBuffers() override
	{
	}
};

static CPs2VmPuchi* maquina = nullptr;
static EMSCRIPTEN_WEBGL_CONTEXT_HANDLE contexto = 0;
static CGSHandler::NewFrameEvent::Connection conexionImagen;
static uint32 imagenes = 0;
static uint32 dibujos = 0;
static std::string ultimoError;
// Tiempo de la GS (dibujo y transferencias a su memoria), que mide el parche en CGSHandler::SendGSCall
extern double g_puchiMsGs;

static int fallo(const char* donde, const std::exception& ex)
{
	ultimoError = std::string(donde) + ": " + ex.what();
	printf("%s\n", ultimoError.c_str());
	return 1;
}

int main()
{
	return 0;
}

// Crea la consola y su contexto de WebGL 2 sobre el lienzo (ancho y alto en puntos de la imagen)
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_iniciar(int ancho, int alto)
{
	try
	{
		EmscriptenWebGLContextAttributes a;
		emscripten_webgl_init_context_attributes(&a);
		a.majorVersion = 2;
		a.minorVersion = 0;
		a.alpha = false;
		a.antialias = false;
		a.depth = true;
		a.stencil = false;
		a.preserveDrawingBuffer = false;
		contexto = emscripten_webgl_create_context("!lienzo", &a);
		if(contexto <= 0)
		{
			ultimoError = "sin WebGL 2";
			return 2;
		}
		emscripten_webgl_make_context_current(contexto);
		maquina = new CPs2VmPuchi();
		maquina->Initialize();
		maquina->CreateGSHandler(CGSH_OpenGLJs::GetFactoryFunction(contexto));
		CGSHandler::PRESENTATION_PARAMS p;
		p.mode = CGSHandler::PRESENTATION_MODE_FIT;
		p.windowWidth = ancho;
		p.windowHeight = alto;
		maquina->m_ee->m_gs->SetPresentationParams(p);
		maquina->CreatePadHandler([]() { return new CPH_Puchi(); });
		maquina->CreateSoundHandler([]() { return new CSH_Puchi(); });
		conexionImagen = maquina->m_ee->m_gs->OnNewFrame.Connect([](uint32 llamadas) {
			imagenes++;
			dibujos += llamadas;
		});
		return 0;
	}
	catch(const std::exception& ex)
	{
		return fallo("ps2_iniciar", ex);
	}
}

// Arranca el disco (ISO, CHD, CSO o CUE) desde su ruta en el sistema de ficheros del módulo
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_arrancar(const char* ruta)
{
	try
	{
		CAppConfig::GetInstance().SetPreferencePath(PREF_PS2_CDROM0_PATH, ruta);
		maquina->Reset();
		maquina->m_ee->m_os->BootFromCDROM();
		maquina->Resume();
		return 0;
	}
	catch(const std::exception& ex)
	{
		return fallo("ps2_arrancar", ex);
	}
}

// Un fotograma de la consola (hasta el siguiente vblank). 0 si va bien
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_fotograma()
{
	try
	{
		maquina->RunFrame();
		return 0;
	}
	catch(const std::exception& ex)
	{
		return fallo("ps2_fotograma", ex);
	}
}

extern "C" EMSCRIPTEN_KEEPALIVE void ps2_mando(uint32 mascara, int lx, int ly, int rx, int ry)
{
	botones = mascara;
	ejes[0] = static_cast<uint8>(lx);
	ejes[1] = static_cast<uint8>(ly);
	ejes[2] = static_cast<uint8>(rx);
	ejes[3] = static_cast<uint8>(ry);
}

extern "C" EMSCRIPTEN_KEEPALIVE int16* ps2_audio()
{
	return sonido.data();
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_audio_muestras()
{
	return static_cast<uint32>(sonido.size());
}

extern "C" EMSCRIPTEN_KEEPALIVE void ps2_audio_vaciar()
{
	sonido.clear();
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_frecuencia()
{
	return frecuencia;
}

// Imágenes por segundo de la consola: 50 en PAL, 60 en NTSC
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_hz()
{
	return maquina && maquina->m_ee->m_gs ? maquina->m_ee->m_gs->GetCrtFrameRate() : 60;
}

// Imágenes que ha terminado el juego (las que dibuja de verdad) y llamadas de dibujo, desde la última vez
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_imagenes()
{
	uint32 n = imagenes;
	imagenes = 0;
	return n;
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_dibujos()
{
	uint32 n = dibujos;
	dibujos = 0;
	return n;
}

// Tamaño de la imagen de la consola: ancho en los 16 bits de arriba, alto en los de abajo
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_tamano()
{
	if(!maquina || !maquina->m_ee->m_gs) return 0;
	return (maquina->m_ee->m_gs->GetCrtWidth() << 16) | (maquina->m_ee->m_gs->GetCrtHeight() & 0xFFFF);
}

// ms de trabajo de la GS desde la última vez
extern "C" EMSCRIPTEN_KEEPALIVE double ps2_ms_gs()
{
	double ms = g_puchiMsGs;
	g_puchiMsGs = 0;
	return ms;
}

extern "C" EMSCRIPTEN_KEEPALIVE const char* ps2_error()
{
	return ultimoError.c_str();
}
