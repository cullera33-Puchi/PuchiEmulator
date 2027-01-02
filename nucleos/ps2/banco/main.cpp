// Banco del EE: Play! en un hilo, sin GS (GSH_Null), para medir y comprobar el traductor propio
#include <cstdio>
#include <cstring>
#include <exception>
#include <stdexcept>
#include <string>
#include <vector>
#include <atomic>
#include <emscripten.h>
#include "PS2VM.h"
#include "PS2VM_Preferences.h"
#include "AppConfig.h"
#include "gs/GSH_Null.h"
#include "ee/PS2OS.h"
#include "sound/SoundHandler.h"
#include "PadHandler.h"
#include "Jitter_CodeGen_Wasm.h"
#include "MemoryUtils.h"
#include "BasicBlock.h"
#include "COP_SCU.h"
#include "ee/FpAddTruncate.h"
#include "DefaultAppConfig.h"
#include "StdStreamUtils.h"
#include "registro.inc"
#include "IopTraductor.h"

std::atomic<uint32> g_puchiEjecutados;
#include <map>
static std::map<uint32,uint32> muestras;
void PuchiMuestrearBloque(uint32 d){ muestras[d]++; }
void PuchiMuestrearBloqueIop(uint32){}
static CPs2VmPuchi* maquina = nullptr;
int main() { return 0; }
namespace PuchiEe { extern uint32_t g_espia[8], g_espiadas[8]; void Veces(); void Vuelca(uint32_t); void Llamadas(uint32_t); uint32_t PruebaAzar(uint32_t, uint32_t, uint32_t); extern std::unordered_map<uint32_t, uint32_t> g_quien[11], g_porque; extern bool g_cuentaQuien; extern const char* const g_nombres[]; extern uint32_t g_vigila; extern bool g_cuentaLlamadas; extern uint32_t g_llamadas[2]; }
//El mando: los botones en el orden de Play!, los ejes (lx, ly, rx, ry, de 0 a 255) y la presión de equis y cuadrado
extern uint8 g_puchiPresionEquis, g_puchiPresionCuadrado;
static uint32 s_botones = 0;
static uint8 s_ejes[4] = {128, 128, 128, 128};
class CPH_Banco : public CPadHandler
{
	void Update(uint8* ram) override
	{
		for(auto* interfaz : m_interfaces)
		{
			for(unsigned int i = 0; i < PS2::CControllerInfo::MAX_BUTTONS; i++)
			{
				auto boton = static_cast<PS2::CControllerInfo::BUTTON>(i);
				if(PS2::CControllerInfo::IsAxis(boton)) interfaz->SetAxisState(0, boton, s_ejes[i & 3], ram);
				else interfaz->SetButtonState(0, boton, (s_botones >> i) & 1, ram);
			}
		}
	}
};
//La GS del banco no dibuja; muda, además, ni mira lo que le llega (envios.inc)
static bool s_gsMuda = false;
class CGSH_Banco : public CGSH_Null
{
	void SubmitWriteBufferImpl(const RegisterWrite* ini, const RegisterWrite* fin) override
	{
		if(!s_gsMuda) CGSH_Null::SubmitWriteBufferImpl(ini, fin);
	}
};
extern "C" {
EMSCRIPTEN_KEEPALIVE int b_crear()
{
	try
	{
		maquina = new CPs2VmPuchi();
		maquina->Initialize();
		maquina->CreateGSHandler([]() -> CGSHandler* { return new CGSH_Banco(); });
		maquina->CreatePadHandler([]() -> CPadHandler* { return new CPH_Banco(); });
		maquina->Reset();
		return 0;
	}
	catch(const std::exception& ex) { printf("b_crear: %s\n", ex.what()); return 1; }
}
EMSCRIPTEN_KEEPALIVE int b_elf(const char* ruta)
{
	try { maquina->m_ee->m_os->BootFromFile(ruta); maquina->Resume(); return 0; }
	catch(const std::exception& ex) { printf("b_elf: %s\n", ex.what()); return 1; }
}
EMSCRIPTEN_KEEPALIVE int b_disco(const char* ruta)
{
	try
	{
		CAppConfig::GetInstance().SetPreferencePath(PREF_PS2_CDROM0_PATH, ruta);
		maquina->Reset();
		maquina->m_ee->m_os->BootFromCDROM(); maquina->Resume(); return 0;
	}
	catch(const std::exception& ex) { printf("b_disco: %s\n", ex.what()); return 1; }
}
EMSCRIPTEN_KEEPALIVE int b_estado(const char* ruta)
{
	try { bool b = maquina->LoadState(ruta).get(); maquina->Resume(); return b ? 0 : 1; }
	catch(const std::exception& ex) { printf("b_estado: %s\n", ex.what()); return 1; }
}
EMSCRIPTEN_KEEPALIVE int b_guardar(const char* ruta)
{
	try { return maquina->SaveState(ruta).get() ? 0 : 1; }
	catch(const std::exception& ex) { printf("b_guardar: %s\n", ex.what()); return 1; }
}
EMSCRIPTEN_KEEPALIVE int b_fotograma()
{
	try { maquina->RunFrame(); return 0; }
	catch(const std::exception& ex) { printf("b_fotograma: %s\n", ex.what()); return 1; }
}
EMSCRIPTEN_KEEPALIVE double b_ciclos();
EMSCRIPTEN_KEEPALIVE void b_mando(uint32 botones, int lx, int ly, int equis, int cuadrado)
{
	s_botones = botones;
	s_ejes[0] = static_cast<uint8>(lx);
	s_ejes[1] = static_cast<uint8>(ly);
	g_puchiPresionEquis = static_cast<uint8>(equis);
	g_puchiPresionCuadrado = static_cast<uint8>(cuadrado);
}
EMSCRIPTEN_KEEPALIVE uint8* b_ram() { return maquina->m_ee->m_ram; }
EMSCRIPTEN_KEEPALIVE uint32 b_ram_tam() { return PS2::EE_RAM_SIZE; }
EMSCRIPTEN_KEEPALIVE uint8* b_spr() { return maquina->m_ee->m_spr; }
EMSCRIPTEN_KEEPALIVE uint8* b_iop_ram() { return maquina->m_iop->m_ram; }
EMSCRIPTEN_KEEPALIVE MIPSSTATE* b_ee() { return &maquina->m_ee->m_EE.m_State; }
EMSCRIPTEN_KEEPALIVE MIPSSTATE* b_iop() { return &maquina->m_iop->m_cpu.m_State; }
EMSCRIPTEN_KEEPALIVE uint32 b_iop_ram_tam() { return PS2::IOP_RAM_SIZE; }
EMSCRIPTEN_KEEPALIVE uint32 b_estado_tam() { return sizeof(MIPSSTATE); }
EMSCRIPTEN_KEEPALIVE void b_registro_hw(uint32 dir, uint32 valor) { maquina->m_ee->m_EE.m_pMemoryMap->SetWord(dir, valor); }
EMSCRIPTEN_KEEPALIVE uint32 b_leer_hw(uint32 dir) { return maquina->m_ee->m_EE.m_pMemoryMap->GetWord(dir); }
EMSCRIPTEN_KEEPALIVE int b_ejecutar(int ciclos) { return ciclos - maquina->m_ee->m_EE.m_executor->Execute(ciclos); }
EMSCRIPTEN_KEEPALIVE int b_cpu(int ciclos) { return maquina->m_ee->ExecuteCpu(ciclos); }
EMSCRIPTEN_KEEPALIVE void b_vaciar() { maquina->m_ee->m_EE.m_executor->Reset(); }
//Como cuando el juego escribe en su código
EMSCRIPTEN_KEEPALIVE void b_limpia(uint32 ini, uint32 fin) { maquina->m_ee->m_EE.m_executor->ClearActiveBlocksInRange(ini, fin, false); }
extern std::atomic<uint32> g_puchiUsPartes[7];
extern std::atomic<uint32> g_puchiEeRitmo;
extern std::atomic<uint32> g_puchiPaso, g_puchiImagenes, g_puchiRepetidas;
extern uint32 g_puchiReloj;
extern bool g_puchiVifSeguida, g_puchiGifEntero, g_puchiImagenRapida;
extern bool g_puchiVif, g_puchiGif, g_puchiReposo;
extern bool g_puchiRedondeoCero;
extern bool g_puchiEnLinea;
extern bool g_puchiEsperasDos;
extern bool g_puchiEsperasPuras;
}
extern std::atomic<uint32> g_puchiUsPartes[7];
extern bool g_puchiRedondeoCero;
extern bool g_puchiEnLinea;
extern bool g_puchiEsperasDos;
#include "EeTraductor.h"
#include "VuTraductor.h"
#include "IopInterprete.h"
extern std::atomic<uint32> g_puchiEntradasLote;
extern double g_puchiMsVu1; extern double g_puchiMsXgKick; extern std::atomic<uint32> g_puchiCiclosVu1;
extern "C" EMSCRIPTEN_KEEPALIVE double b_vu1(int k) { return k == 0 ? g_puchiMsVu1 : k == 1 ? g_puchiMsXgKick : double(g_puchiCiclosVu1.load()); }
extern std::atomic<uint32> g_puchiEeTicks, g_puchiEeIdleTicks;
extern "C" EMSCRIPTEN_KEEPALIVE double b_ciclos() { return double(g_puchiEeTicks.load() - g_puchiEeIdleTicks.load()); }
extern uint32 g_puchiKbLotes;
uint32 PuchiLotesVivosEe();
extern uint32 g_puchiAvisosGs[2];
extern "C" {
EMSCRIPTEN_KEEPALIVE uint32 b_avisos(int k) { return g_puchiAvisosGs[k]; }
EMSCRIPTEN_KEEPALIVE uint32 b_partes(int k) { return g_puchiUsPartes[k].load(); }
EMSCRIPTEN_KEEPALIVE void b_ajuste(int k, int v)
{
	if(k == 2) g_puchiRedondeoCero = v != 0;
	if(k == 5) g_puchiLotes = v != 0;
	if(k == 12) g_puchiEnLinea = v != 0;
	if(k == 13) g_puchiEsperasDos = v != 0;
	if(k == 108) g_puchiEsperasPuras = v != 0;
	if((k >= 20 && k < 28) || (k >= 35 && k <= 37) || (k >= 39 && k <= 44) || k == 54 || k == 55 || (k >= 59 && k <= 61) || (k >= 75 && k <= 79) || k == 99 || k == 111 || k == 113 || k == 122 || k == 123) PuchiEe::Ajusta(k, v);
	if(k == 28) PuchiVu::g_activo = v != 0;
	if(k == 103) PuchiVu::g_deVu0 = v != 0;
	if((k >= 90 && k <= 95) || k == 112 || k == 114) PuchiVu::Ajusta(k, v);
	if(k == 32) g_puchiEeRitmo = static_cast<uint32>(v);
	if(k == 76) g_puchiReposo = v != 0;
	if(k == 33) g_puchiPaso = static_cast<uint32>(v);
	if(k == 34) { g_puchiVif = (static_cast<int>(v) & 1) != 0; g_puchiGif = (static_cast<int>(v) & 2) != 0; }
	if(k == 80) g_puchiVifSeguida = v != 0;
	if(k == 81) g_puchiGifEntero = v != 0;
	if(k == 84) g_puchiReloj = static_cast<uint32>(v);
	if(k == 82) g_puchiImagenRapida = v != 0;
	if(k == 83) g_puchiRegistrosEnvio = static_cast<uint32>(v);
	if(k == 31) PuchiIop::g_umbral = static_cast<uint32>(v);
	if(k == 70) PuchiIop::g_regiones = v != 0;
	if(k == 71) PuchiIop::g_calor = static_cast<uint32>(v);
	if(k == 72) PuchiIop::g_reposo = v != 0;
	if(k == 73) PuchiIop::g_llamadas = v != 0;
	if(k == 74) { PuchiIop::g_contadores = (static_cast<int>(v) & 1) != 0; PuchiIop::g_sonido = (static_cast<int>(v) & 2) != 0; }
}
EMSCRIPTEN_KEEPALIVE uint32 b_medida(int k)
{
	switch(k)
	{
	case 0: return g_puchiEjecutados.load();
	case 1: return g_puchiEntradasLote.load();
	case 2: return PuchiLotesVivosEe();
	case 3: return g_puchiKbLotes;
	}
	return 0;
}
EMSCRIPTEN_KEEPALIVE void b_traductor()
{
	auto& m = PuchiEe::g_medidas;
	printf("  traductor: %u bloques (%u de Play!), %u regiones en %u módulos (%u vivas, %u invalidadas, %u fallidas), %u instrucciones, %.0f KB, %.0f ms (%.0f de crear módulos)\n", m.bloques, m.bloquesPlay, m.regiones, m.modulos, m.regionesVivas, m.invalidadas, m.fallidas, m.instrTraducidas, m.kbCodigo, m.msTraducir, m.msModulos);
	printf("  entradas %.0f (regiones %.0f, Play! %.0f), instrucciones: %.0f interpretadas, %.0f en regiones; porciones sin salir %.0f, llamadas dentro %.0f, copias %.0f\n", (double)m.entradas, (double)m.deRegiones, (double)m.dePlay, (double)m.interpretadas, (double)m.enRegiones, (double)m.porciones, (double)m.dentro, (double)m.copias);
	printf("  IOP: %u interpretados, %u compilados\n", PuchiIop::g_interpretados, PuchiIop::g_compilados);
	auto& i = PuchiIop::g_medidas;
	printf("  IOP por regiones: %u en %u módulos (%u vivas, %u reusadas), %u KB, %u instrucciones, %.1f ms; %u entradas, %u interpretadas\n", i.regiones, i.modulos, i.vivas, i.reusadas, i.kb, i.instrucciones, i.ms, i.entradas, i.interpretados);
	m.entradas = m.deRegiones = m.dePlay = m.interpretadas = m.enRegiones = m.porciones = m.dentro = 0;
}
//Lo aprendido del código de una vez para otra (v0.115.0): ponerlo, adelantar las regiones tras un estado y sacarlo
EMSCRIPTEN_KEEPALIVE void b_aprende(const uint8_t* datos, int bytes) { PuchiEe::PonAprendido(datos, static_cast<uint32_t>(bytes)); }
EMSCRIPTEN_KEEPALIVE uint32 b_cuenta_llamadas(int k) { if(k == 2) PuchiEe::g_cuentaLlamadas = true; if(k == 3) PuchiEe::g_llamadas[0] = PuchiEe::g_llamadas[1] = 0; return PuchiEe::g_llamadas[k & 1]; }
EMSCRIPTEN_KEEPALIVE void b_adelanta(double ms) { PuchiEe::Adelanta(ms); }
EMSCRIPTEN_KEEPALIVE void b_saca() { PuchiEe::SacaAprendido(); }
EMSCRIPTEN_KEEPALIVE int b_sacado(int k) { return k ? static_cast<int>(PuchiEe::g_sacado.size()) : static_cast<int>(reinterpret_cast<uintptr_t>(PuchiEe::g_sacado.data())); }
EMSCRIPTEN_KEEPALIVE double b_tr(int k)
{
	auto& m = PuchiEe::g_medidas;
	switch(k)
	{
	case 0: return m.regiones;
	case 3: return static_cast<double>(m.enRegiones);
	case 5: return m.msTraducir;
	case 7: return static_cast<double>(m.interpretadas);
	case 4: return m.kbCodigo;
	case 6: return m.regionesVivas;
	case 8: return static_cast<double>(m.entradas);
	case 19: return m.reactivadas;
	case 18: return m.sinSitio;
	case 20: return m.fallidas;
	case 21: return m.modulos;
	case 22: return m.sabidos;
	case 23: return m.adelantadas;
	case 24: return m.fallos;
	case 25: return m.rehechas;
	}
	return 0;
}
//Imágenes que ha enseñado el juego (0) y las que hacía de más en el mismo campo (1)
EMSCRIPTEN_KEEPALIVE uint32 b_imagenes(int k) { return k ? g_puchiRepetidas : g_puchiImagenes; }
EMSCRIPTEN_KEEPALIVE uint32 b_pantalla(int k) { return k ? maquina->m_ee->m_gs->m_nDISPFB2.value.d0 : maquina->m_ee->m_gs->m_nDISPFB1.value.d0; }
EMSCRIPTEN_KEEPALIVE void b_vigila(uint32 dir) { PuchiEe::g_vigila = dir; }
EMSCRIPTEN_KEEPALIVE uint32 b_espia(int k, uint32 dir) { if(dir) { PuchiEe::g_espia[k] = dir; PuchiEe::g_espiadas[k] = 0; } return PuchiEe::g_espiadas[k]; }
EMSCRIPTEN_KEEPALIVE void b_veces() { PuchiEe::Veces(); }
EMSCRIPTEN_KEEPALIVE void b_llamadas(int campos) { PuchiEe::Llamadas(campos); }
EMSCRIPTEN_KEEPALIVE void b_vuelca(uint32 cual) { PuchiEe::Vuelca(cual); }
EMSCRIPTEN_KEEPALIVE int b_azar(int s, int n, int v) { return PuchiEe::PruebaAzar(s, n, v); }
EMSCRIPTEN_KEEPALIVE void b_quien(int n, int reps)
{
	PuchiEe::g_cuentaQuien = true;
	static const char* q[11] = {"interpretadas", "entradas a regiones", "de Play!", "sigue en", "salidas por acceso", "por corte", "por salto", "desde dentro", "de una en una", "llama dentro a", "y vuelve a"};
	for(int k = 0; k < 11; k++)
	{
		std::vector<std::pair<uint32,uint32>> v; uint64_t t = 0;
		for(auto& m : PuchiEe::g_quien[k]) { v.push_back({m.second, m.first}); t += m.second; }
		std::sort(v.rbegin(), v.rend());
		if(n) printf("  %s: %.0f por vuelta en %u sitios:", q[k], (double)t / reps, (unsigned)v.size());
		for(int i = 0; i < n && i < (int)v.size(); i++)
			if(k == 8) printf(" %s %.0f", PuchiEe::g_nombres[v[i].second], (double)v[i].first / reps);
			else printf(" %08x %.0f", v[i].second, (double)v[i].first / reps);
		if(n) printf("\n");
		if(n && k == 6)
		{
			std::vector<std::pair<uint32,uint32>> w[8]; double s[8] = {};
			for(auto& [veces, dir] : v)
			{
				auto it = PuchiEe::g_porque.find(dir);
				const int r = it == PuchiEe::g_porque.end() ? 0 : it->second;
				w[r].push_back({veces, dir}); s[r] += veces;
			}
			for(int r = 0; r < 8; r++)
				if(s[r])
				{
					printf("    porque %d: %.0f en %u:", r, s[r] / reps, (unsigned)w[r].size());
					for(int i = 0; i < 30 && i < (int)w[r].size(); i++) printf(" %08x %.0f", w[r][i].second, (double)w[r][i].first / reps);
					printf("\n");
				}
		}
		PuchiEe::g_quien[k].clear();
	}
}
EMSCRIPTEN_KEEPALIVE void b_muestras(int n)
{
	std::vector<std::pair<uint32,uint32>> v; uint32 t = 0;
	for(auto& m : muestras) { v.push_back({m.second, m.first}); t += m.second; }
	std::sort(v.rbegin(), v.rend());
	for(int i = 0; i < n && i < (int)v.size(); i++) printf("  %08x %5.1f%%\n", v[i].second, 100.0 * v[i].first / t);
	muestras.clear();
}
}
#include "vu.inc"
#include "iop.inc"
#include "texeles.inc"
#include "FrameDump.h"
#include "paquetes.inc"
#include "envios.inc"
