// Prueba de viabilidad de PlayStation 2: Play! en un solo hilo y sin GS, para medir en el navegador
// la velocidad del EE (el procesador principal) con programas de prueba propios. No es un núcleo de
// la app. El Worker de public/pruebas/ps2 llama a ps2_iniciar y después a ps2_fotograma en bucle, y
// lee el contador que el programa sube en la RAM de la consola (0x00200000).
#include <cstdio>
#include <exception>
#include <emscripten.h>
#include "PS2VM.h"
#include "gs/GSH_Null.h"
#include "ee/PS2OS.h"
#include "Jitter_CodeGen_Wasm.h"
#include "MemoryUtils.h"
#include "BasicBlock.h"
// Ruta base de la configuración de Play! (la de por defecto; aquí no se guarda nada)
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
class CPs2VmUnHilo : public CPS2VM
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

static CPs2VmUnHilo* maquina = nullptr;
static volatile uint32* contador = nullptr;

int main()
{
	return 0;
}

// Arranca un programa de prueba (embebido en /<nombre>.elf) con la BIOS imitada de Play!. 0 si va bien
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_iniciar(const char* elf)
{
	try
	{
		maquina = new CPs2VmUnHilo();
		maquina->Initialize();
		maquina->CreateGSHandler(CGSH_Null::GetFactoryFunction());
		maquina->Reset();
		maquina->m_ee->m_os->BootFromFile(elf);
		maquina->Resume();
		contador = reinterpret_cast<volatile uint32*>(maquina->m_ee->m_ram + 0x00200000);
		return 0;
	}
	catch(const std::exception& ex)
	{
		printf("ps2_iniciar: %s\n", ex.what());
		return 1;
	}
}

// Un fotograma de la consola (unos 4,9 millones de ciclos del EE). 0 si va bien
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_fotograma()
{
	try
	{
		maquina->RunFrame();
		return 0;
	}
	catch(const std::exception& ex)
	{
		printf("ps2_fotograma: %s\n", ex.what());
		return 1;
	}
}

// Vueltas que ha dado el bucle del programa de prueba
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_contador()
{
	return contador ? *contador : 0;
}
