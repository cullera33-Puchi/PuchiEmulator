// Banco de la VU1: repite los microprogramas grabados en una captura con Play! y con el traductor propio
#include "VuTraductor.h"
#include "ee/Vif1.h"
namespace PuchiVu { extern int g_prueba; extern size_t g_maximoBytes; void MuestraPerfil(int); extern uint32_t g_desnormalizados; extern std::vector<uint32_t>* g_tops; }
struct Prog { uint32 dir; const uint8* estado; const uint8* mem; const uint8* micro; uint32 us, ciclos; uint32 top = 0, itop = 0; bool sabe = false; };
static std::vector<Prog> progs;
static const uint8* microAhora = nullptr;
static uint64_t hPatadas; static uint32 nPatadas;
static uint64_t Mezcla(uint64_t h, const void* p, size_t n)
{
	auto q = reinterpret_cast<const uint64_t*>(p);
	for(size_t i = 0; i < n / 8; i++) h = (h ^ q[i]) * 0x9E3779B97F4A7C15ull, h ^= h >> 29;
	return h;
}
extern void (*g_puchiPatada)(uint32, const uint8*);
static bool conHash = true;
//Qué mandan los microprogramas a la GS: cada etiqueta, por su forma (v0.138.0)
static std::map<std::pair<uint64_t, uint32>, std::pair<double, double>> etiquetasGif;
static bool cuentaGif = false;
static void MiraGif(uint32 a, const uint8* m)
{
	for(uint32 q = a & 0x3FF, n = 0; n < 0x400;)
	{
		const uint64_t* t = reinterpret_cast<const uint64_t*>(m + (q & 0x3FF) * 16);
		const uint32 vueltas = t[0] & 0x7FFF, forma = (t[0] >> 58) & 3, nreg = (t[0] >> 60) ? t[0] >> 60 : 16;
		const uint32 largo = forma == 0 ? vueltas * nreg : forma == 1 ? (vueltas * nreg + 1) / 2 : vueltas;
		auto& e = etiquetasGif[{nreg == 16 ? t[1] : t[1] & ((1ull << (nreg * 4)) - 1), nreg | forma << 8 | ((t[0] >> 46) & 1) << 12}];
		e.first++;
		e.second += largo;
		q += 1 + largo; n += 1 + largo;
		if((t[0] >> 15) & 1) break;
	}
}
static void Patada(uint32 a, const uint8* m)
{
	if(cuentaGif) MiraGif(a, m);
	nPatadas++;
	hPatadas = hPatadas * 31 + (a & 0x3FF);
	if(conHash) hPatadas = Mezcla(hPatadas, m, 16384);
}
//La VU1 o, con «azar0», la VU0 (v0.148.0): 4 KB de programas y de datos, y sus registros van y vienen del procesador
static int cualVu = 1;
static uint32 Tam() { return cualVu ? 16384 : 4096; }
static CVpu& V1() { return cualVu ? *maquina->m_ee->m_vpu1 : *maquina->m_ee->m_vpu0; }
static uint32 g_malaTop;
static void Pon(const Prog& p, bool todo = true)
{
	auto& v = V1();
	if(p.micro != microAhora)
	{
		memcpy(v.m_microMem, p.micro, Tam());
		v.InvalidateMicroProgram();
		microAhora = p.micro;
	}
	memcpy(v.m_vuMem, p.mem, Tam());
	memcpy(&v.m_ctx->m_State, p.estado, sizeof(MIPSSTATE));
	if(cualVu) static_cast<CVif1&>(*v.m_vif).m_TOP = p.top;
	else memcpy(&maquina->m_ee->m_EE.m_State, p.estado, sizeof(MIPSSTATE));
	v.m_vif->m_ITOP = p.itop;
}
static uint32 Corre(const Prog& p)
{
	extern std::atomic<uint32> g_puchiCiclosVu1;
	const uint32 c = ::g_puchiCiclosVu1.load();
	V1().ExecuteMicroProgram(p.dir);
	return ::g_puchiCiclosVu1.load() - c;
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int vu_carga(uint8* d, uint32 n)
{
	progs.clear(); microAhora = nullptr;
	const uint8* micro = nullptr;
	uint32 i = 0;
	g_puchiPatada = &Patada;
	while(i + 16 <= n)
	{
		auto c = reinterpret_cast<uint32*>(d + i);
		if(c[0] != 0x50315556 || c[3] != sizeof(MIPSSTATE)) { printf("formato %x %u\n", c[0], c[3]); break; }
		Prog p; p.dir = c[1]; i += 16;
		p.estado = d + i; i += c[3];
		p.mem = d + i; i += 16384;
		if(c[2]) { micro = d + i; i += 16384; }
		p.micro = micro;
		if(i + 12 > n) break;
		c = reinterpret_cast<uint32*>(d + i);
		if(c[0] != 0x214E4946) { printf("sin fin en %u\n", i); break; }
		p.us = c[1]; p.ciclos = c[2]; i += 12;
		progs.push_back(p);
	}
	return progs.size();
}
// TOP no va en la grabación: el que da los mismos ciclos que en el iPhone
EMSCRIPTEN_KEEPALIVE uint32 vu_top(int i, int v) { if(v >= 0) { progs[i].top = v & 0x3FF; progs[i].itop = (v >> 10) & 0x3FF; progs[i].sabe = (v >> 20) & 1; } return progs[i].top | progs[i].itop << 10 | (progs[i].sabe ? 1u << 20 : 0); }
EMSCRIPTEN_KEEPALIVE int vu_tops()
{
	extern unsigned int g_puchiTrozosVu;
	PuchiVu::g_activo = false;
	conHash = false;
	std::vector<std::pair<uint32, uint32>> usados = {{0, 0}};
	std::vector<uint32> tops = {0}, itops = {0};
	int bien = 0;
	auto esta = [](std::vector<uint32>& v, uint32 x) { return std::find(v.begin(), v.end(), x) != v.end(); };
	const double inicio = emscripten_get_now();
	for(size_t i = 0; i < progs.size(); i++)
	{
		auto& p = progs[i];
		g_puchiTrozosVu = p.ciclos / 5000 + 2;
		auto prueba = [&](uint32 t, uint32 it) {
			p.top = t; p.itop = it; Pon(p);
			if(Corre(p) != p.ciclos) return false;
			p.sabe = true;
			if(!esta(tops, t)) { tops.push_back(t); }
			if(!esta(itops, it)) { itops.push_back(it); }
			for(auto& u : usados) if(u.first == t && u.second == it) { std::swap(u, usados[0]); return true; }
			usados.insert(usados.begin(), {t, it});
			return true;
		};
		//Candidatos a TOP: dónde empieza lo que ha cambiado desde el anterior
		std::vector<uint32> c;
		if(i)
			for(uint32 q = 0; q < 1024; q++)
			{
				const bool d = memcmp(p.mem + q * 16, progs[i - 1].mem + q * 16, 16) != 0;
				const bool a = q && memcmp(p.mem + q * 16 - 16, progs[i - 1].mem + q * 16 - 16, 16) != 0;
				if(d && !a) for(uint32 k = 0; k < 4 && k <= q; k++) if(!esta(c, q - k) && c.size() < 60) c.push_back(q - k);
			}
		//Mejor con el TOP de lo que ha cambiado
		for(auto [t, it] : std::vector<std::pair<uint32, uint32>>(usados)) if(esta(c, t) && prueba(t, it)) break;
		if(!p.sabe) for(auto [t, it] : std::vector<std::pair<uint32, uint32>>(usados)) if(prueba(t, it)) break;
		if(!p.sabe) for(uint32 t : c) { for(uint32 it : std::vector<uint32>(itops)) if(prueba(t, it)) break; if(p.sabe) break; }
		if(!p.sabe && emscripten_get_now() - inicio < 150000)
		{
			for(uint32 t : std::vector<uint32>(tops)) { if(p.sabe) break; for(uint32 it = 0; it < 1024 && !prueba(t, it); it++); }
			for(uint32 t : c) { if(p.sabe) break; for(uint32 it = 0; it < 256 && !prueba(t, it); it++); }
		}
		bien += p.sabe;
	}
	g_puchiTrozosVu = 100;
	printf("  TOP encontrado en %d de %d; TOP", bien, (int)progs.size());
	for(uint32 t : tops) printf(" %u", t);
	printf("; ITOP");
	for(uint32 t : itops) printf(" %u", t);
	printf("\n");
	conHash = true;
	return bien;
}
EMSCRIPTEN_KEEPALIVE int vu_compara(int cuantos)
{
	int mal = 0, propios = 0; std::map<std::string, int> porque;
	std::vector<uint8> mem(16384);
	PuchiVu::g_exacto = !(PuchiVu::g_prueba & 16); PuchiVu::Reinicia();
	for(size_t i = 0; i < progs.size(); i++)
	{
		auto& p = progs[i];
		if(!p.sabe) { porque["sin TOP"]++; continue; }
		auto& v = V1();
		auto& s = v.m_ctx->m_State;
		PuchiVu::g_activo = false;
		hPatadas = nPatadas = 0; Pon(p); const uint32 c0 = Corre(p);
		MIPSSTATE a = s; memcpy(mem.data(), v.m_vuMem, 16384); const uint64_t h = hPatadas; const uint32 np = nPatadas;
		PuchiVu::g_activo = true;
		const uint32 antes = PuchiVu::g_medidas.programas;
		hPatadas = nPatadas = 0; Pon(p); const uint32 c1 = Corre(p);
		if(PuchiVu::g_medidas.programas == antes) { const char* q = PuchiVu::PorQueNo(p.dir); porque[q ? q : "?"]++; continue; }
		propios++;
		std::string d; char b[200];
		auto U = [&](const char* n, uint32 x, uint32 y) { if(x != y) { snprintf(b, sizeof b, " %s %x/%x", n, x, y); d += b; } };
		for(int r = 1; r < 32; r++) for(int k = 0; k < 4; k++) { snprintf(b + 100, 20, "vf%d.%d", r, k); U(b + 100, a.nCOP2[r].nV[k], s.nCOP2[r].nV[k]); }
		for(int k = 0; k < 4; k++) U("acc", a.nCOP2A.nV[k], s.nCOP2A.nV[k]);
		for(int r = 1; r < 16; r++) { snprintf(b + 100, 20, "vi%d", r); U(b + 100, a.nCOP2VI[r], s.nCOP2VI[r]); }
		U("q", a.pipeQ.counter ? a.pipeQ.heldValue : a.nCOP2Q, s.nCOP2Q);
		U("p", a.pipeP.counter ? a.pipeP.heldValue : a.nCOP2P, s.nCOP2P);
		U("i", a.nCOP2I, s.nCOP2I); U("r", a.nCOP2R, s.nCOP2R);
		U("clip", a.pipeClip.values[(a.pipeClip.index - 1) & 7], s.pipeClip.values[(s.pipeClip.index - 1) & 7]);
		U("npc", a.nPC & 0x3FFF, s.nPC & 0x3FFF); U("patadas", np, nPatadas);
		if(h != hPatadas) d += " (patadas distintas)";
		int m = 0; for(int k = 0; k < 4096; k++) { uint32 x = ((uint32*)mem.data())[k], y = ((uint32*)v.m_vuMem)[k]; if(x != y && m++ < 3) { snprintf(b, sizeof b, " [%x] %x/%x", k * 4, x, y); d += b; } }
		if(m) { snprintf(b, sizeof b, " memoria %d", m); d += b; }
		if(!d.empty() && mal < 3) { auto e = reinterpret_cast<const MIPSSTATE*>(p.estado); printf("  Q al empezar %x c %u held %x; Play! acaba Q %x c %u held %x t %u; propio Q %x\n", e->nCOP2Q, e->pipeQ.counter, e->pipeQ.heldValue, a.nCOP2Q, a.pipeQ.counter, a.pipeQ.heldValue, a.pipeTime, s.nCOP2Q); }
		if(!d.empty()) { mal++; if(mal <= cuantos) printf("  %d en %x (%u/%u ciclos):%.600s\n", (int)i, p.dir, c0, c1, d.c_str()); }
	}
	printf("  %d programas, %d propios, %d mal;", (int)progs.size(), propios, mal);
	for(auto& [q, n] : porque) printf(" %s: %d", q.c_str(), n);
	auto& g = PuchiVu::g_medidas;
	printf("\n  %u unidades, %u parejas, %.0f KB, %.0f ms (%.0f de módulos)\n", g.unidades, g.pares, g.kb, g.ms, g.msModulos);
	return mal;
}
EMSCRIPTEN_KEEPALIVE double vu_mide(int modo, int veces)
{
	PuchiVu::g_exacto = false; PuchiVu::Reinicia();
	PuchiVu::g_activo = modo == 1; conHash = false;
	std::vector<double> v;
	for(int r = 0; r < veces; r++)
	{
		const double t = emscripten_get_now();
		if(modo == 2) for(auto& p : progs) { if(p.sabe) Pon(p); }
		else for(auto& p : progs) if(p.sabe) { Pon(p); V1().ExecuteMicroProgram(p.dir); }
		const double x = emscripten_get_now() - t;
		if((PuchiVu::g_prueba & 128) && r < 2) { printf("  desnormalizados: %u\n", PuchiVu::g_desnormalizados); PuchiVu::g_desnormalizados = 0; }
		if((PuchiVu::g_prueba & 32) && r < 6) { static uint32 c = 0; printf("  modo %d vuelta %d: %u ciclos, %u programas propios\n", modo, r, ::g_puchiCiclosVu1.load() - c, PuchiVu::g_medidas.programas); c = ::g_puchiCiclosVu1.load(); }
		if(r >= veces / 2) v.push_back(x);
	}
	if(PuchiVu::g_prueba & 4) { static uint32 antes = 0; printf("  modo %d: %u ciclos en %d vueltas\n", modo, ::g_puchiCiclosVu1.load() - antes, veces); antes = ::g_puchiCiclosVu1.load(); }
	std::sort(v.begin(), v.end());
	return v[v.size() / 10];	//el décimo más rápido: aquí hay ruido
}
//Lo mismo sin empezar de nuevo, para medir con el código ya compilado del todo (v0.138.0). modo 2: solo poner la memoria
EMSCRIPTEN_KEEPALIVE uint32 vu_repite(int modo, int veces)
{
	PuchiVu::g_exacto = false; PuchiVu::g_activo = modo == 1; conHash = false;
	const uint32 c = ::g_puchiCiclosVu1.load();
	for(int r = 0; r < veces; r++) for(auto& p : progs) if(p.sabe) { Pon(p); if(modo != 2) V1().ExecuteMicroProgram(p.dir); }
	return ::g_puchiCiclosVu1.load() - c;
}
EMSCRIPTEN_KEEPALIVE void vu_prueba(int v) { PuchiVu::g_prueba = v; }
EMSCRIPTEN_KEEPALIVE void vu_maximo(int n) { PuchiVu::g_maximoBytes = static_cast<size_t>(n); }
// Un programa grabado, y lo que manda a la GS: cada envío, la dirección y la memoria entera de ese momento (v0.133.0)
static std::vector<uint8> enviado;
EMSCRIPTEN_KEEPALIVE int vu_envia(int i, int propio)
{
	enviado.clear();
	const bool antes = PuchiVu::g_activo;
	PuchiVu::g_activo = propio != 0;
	g_puchiPatada = [](uint32 a, const uint8* m) {
		const uint32 q = a & 0x3FF;
		enviado.insert(enviado.end(), reinterpret_cast<const uint8*>(&q), reinterpret_cast<const uint8*>(&q) + 4);
		enviado.insert(enviado.end(), m, m + 16384);
	};
	Pon(progs[i]);
	Corre(progs[i]);
	g_puchiPatada = &Patada;
	PuchiVu::g_activo = antes;
	return enviado.size() / 16388;
}
EMSCRIPTEN_KEEPALIVE const uint8* vu_enviado() { return enviado.data(); }
// Graba los microprogramas de los campos que se ejecuten, con su TOP y su ITOP (v0.138.0): 1 empieza y 0 acaba
extern std::vector<uint8> g_puchiGrabacionVu1; extern std::atomic<bool> g_puchiGrabarVu1;
static std::vector<uint32_t> topsGrabados;
EMSCRIPTEN_KEEPALIVE void vu_graba(int si) { if(si) { g_puchiGrabacionVu1.clear(); topsGrabados.clear(); } PuchiVu::g_tops = si ? &topsGrabados : nullptr; g_puchiGrabarVu1 = si != 0; }
EMSCRIPTEN_KEEPALIVE uint32 vu_grabado(int k) { return k == 0 ? reinterpret_cast<uintptr_t>(g_puchiGrabacionVu1.data()) : k == 1 ? g_puchiGrabacionVu1.size() : k == 2 ? reinterpret_cast<uintptr_t>(topsGrabados.data()) : topsGrabados.size(); }
//Dónde están la memoria y los registros de la VU1, para ejecutar un módulo suelto en otro sitio
EMSCRIPTEN_KEEPALIVE uint32 vu_dirs(int k) { return k == 0 ? reinterpret_cast<uintptr_t>(V1().m_vuMem) : k == 1 ? reinterpret_cast<uintptr_t>(&V1().m_ctx->m_State) : sizeof(MIPSSTATE); }
EMSCRIPTEN_KEEPALIVE void vu_gif(int si)
{
	cuentaGif = si != 0;
	if(si) { etiquetasGif.clear(); return; }
	std::vector<std::pair<double, std::string>> v;
	double total = 0, eti = 0;
	for(auto& [k, e] : etiquetasGif)
	{
		char b[120];
		snprintf(b, sizeof(b), "%llx (%u registros, forma %u%s): %.0f etiquetas, %.0f palabras", (unsigned long long)k.first, k.second & 0xFF, (k.second >> 8) & 3, k.second >> 12 ? ", con PRIM" : "", e.first, e.second);
		v.push_back({-e.second, b}); total += e.second; eti += e.first;
	}
	std::sort(v.begin(), v.end());
	printf("  %u patadas, %.0f etiquetas, %.0f palabras\n", nPatadas, eti, total);
	for(size_t i = 0; i < v.size() && i < 14; i++) printf("    %4.1f%% %s\n", -100 * v[i].first / total, v[i].second.c_str());
}
EMSCRIPTEN_KEEPALIVE void vu_perfil(int n) { PuchiVu::MuestraPerfil(n); }
EMSCRIPTEN_KEEPALIVE double vu_cuenta(int k) { double t = 0; for(auto& p : progs) t += k ? p.ciclos : p.us; return t; }
}

// Programas al azar: Play! contra el traductor propio, con todos los registros, la memoria y las patadas
static uint32 semilla;
static uint32 Az(uint32 n) { semilla ^= semilla << 13; semilla ^= semilla >> 17; semilla ^= semilla << 5; return (semilla >> 3) % n; }
static uint32 NumeroAzar()
{
	switch(Az(24))
	{
	case 0: return 0;
	case 1: return 0x80000000;
	case 2: return 0x7F800000 | Az(1u << 23) | Az(2) << 31;
	case 3: return Az(1u << 28) << 4 | Az(16);
	case 4: return Az(64);
	default: { float f = (float(Az(20000)) - 10000.f) / float(1 + Az(300)); uint32 x; memcpy(&x, &f, 4); return x; }
	}
}
static std::string Diferencia(const Prog& p, bool& propio, const char*& porque)
{
	std::string d;
	propio = true;
	auto& v = V1(); auto& st = v.m_ctx->m_State;
	microAhora = nullptr;
	PuchiVu::g_activo = false; hPatadas = nPatadas = 0; Pon(p); const uint32 suyos = Corre(p); if(suyos > 400000 || v.m_vuState != CVpu::VU_STATE_READY) return d;
	//Un salto por registro fuera de los 16 KB: Play! guarda la dirección entera en la vuelta de JALR
	if(st.nPC > 0x3FFF) return d;
	const MIPSSTATE a = st, ee = maquina->m_ee->m_EE.m_State; static uint8 fin[16384]; memcpy(fin, v.m_vuMem, Tam()); const uint64_t h = hPatadas; const uint32 np = nPatadas;
	PuchiVu::g_activo = true;
	//Dos veces: en la segunda, con los destinos de los saltos por registro ya dentro. La VU0, otra más sobre los registros del
	//procesador, como la llama el código traducido
	for(int vez = 0; vez < (cualVu ? 2 : 3) && d.empty(); vez++)
	{
		const uint32 antes = PuchiVu::g_medidas.programas + PuchiVu::g_medidas.deVu0, saltos = PuchiVu::g_medidas.saltos;
		hPatadas = nPatadas = 0; Pon(p);
		if(vez < 2) Corre(p);
		else
		{
			auto& ss = *maquina->m_ee; auto& ee = ss.m_EE.m_State;
			memset(st.nCOP2, 0xA5, sizeof st.nCOP2);
			ee.callMsAddr = p.dir; ee.callMsEnabled = 1;
			ss.PuchiEnSuSitio(false);
			ss.CopyVuState(ss.m_VU0, ss.m_EE);
		}
		if(PuchiVu::g_prueba & 512) printf("   vez %d: r %x (Play! %x, al entrar %x), saltos %u, unidades %u, npc %x/%x, ciclos %u\n", vez, st.nCOP2R, a.nCOP2R, reinterpret_cast<const MIPSSTATE*>(p.estado)->nCOP2R, PuchiVu::g_medidas.saltos - saltos, PuchiVu::g_medidas.unidades, st.nPC, a.nPC, suyos);
		if(PuchiVu::g_medidas.programas + PuchiVu::g_medidas.deVu0 == antes) { porque = PuchiVu::PorQueNo(0); propio = false; return d; }
		//Un destino nuevo de un salto por registro: exacto a partir de la siguiente vez
		if(PuchiVu::g_medidas.saltos != saltos && vez == 0) continue;
		char b[100];
		auto igual = [](uint32 x, uint32 y) { return x == y || ((x & 0x7F800000) == 0x7F800000 && (x & 0x7FFFFF) && (y & 0x7F800000) == 0x7F800000 && (y & 0x7FFFFF)); };
		auto U = [&](const char* n, uint32 x, uint32 y) { if(!igual(x, y)) { snprintf(b, sizeof b, " %s %x/%x", n, x, y); d += b; } };
		char q[20];
		for(int r = 0; r < 32; r++) for(int k = 0; k < 4; k++) { snprintf(q, 20, "vf%d.%d", r, k); U(q, a.nCOP2[r].nV[k], st.nCOP2[r].nV[k]); }
		for(int k = 0; k < 4; k++) U("acc", a.nCOP2A.nV[k], st.nCOP2A.nV[k]);
		for(int r = 0; r < 16; r++)
		{
			const uint32 x = a.nCOP2VI[r] & 0xFFFF, y = st.nCOP2VI[r] & 0xFFFF;
			//La vuelta de un JALR hecho después de un salto fuera de los 16 KB: Play! no la recorta, y el chip sí
			bool vuelta = false;
			if(x > 0x7FF && (x & 0x7FF) == y) for(int i = 0; i < 16384; i += 8) { const uint32 w = *reinterpret_cast<const uint32*>(p.micro + i); vuelta |= (w >> 25) == 0x25 && ((w >> 16) & 15) == uint32(r); }
			if(!vuelta) { snprintf(q, 20, "vi%d", r); U(q, x, y); }
		}
		U("q", a.pipeQ.counter ? a.pipeQ.heldValue : a.nCOP2Q, st.pipeQ.counter ? st.pipeQ.heldValue : st.nCOP2Q);
		U("p", a.pipeP.counter ? a.pipeP.heldValue : a.nCOP2P, st.pipeP.counter ? st.pipeP.heldValue : st.nCOP2P);
		U("i", a.nCOP2I, st.nCOP2I); U("r", a.nCOP2R, st.nCOP2R);
		U("clip", a.pipeClip.values[(a.pipeClip.index - 1) & 7] & 0xFFFFFF, st.pipeClip.values[(st.pipeClip.index - 1) & 7] & 0xFFFFFF);
		//Play! no calcula las banderas de OPMULA, y la consola sí
		bool opmula = false;
		if(!cualVu) for(int i = 4; i < 4096; i += 8) opmula |= (*reinterpret_cast<const uint32*>(p.micro + i) & 0x7FF) == 0x2FE;
		if(!cualVu) { const auto& e = maquina->m_ee->m_EE.m_State; if(!opmula) U("mac", ee.nCOP2MF, e.nCOP2MF); U("clipEe", ee.nCOP2CF & 0xFFFFFF, e.nCOP2CF & 0xFFFFFF); U("qEe", ee.nCOP2Q, e.nCOP2Q); }
		U("npc", a.nPC & (Tam() - 1), st.nPC & (Tam() - 1)); U("patadas", np, nPatadas);
		int m = 0; for(uint32 k = 0; k < Tam() / 4; k++) { uint32 x = ((uint32*)fin)[k], y = ((uint32*)v.m_vuMem)[k]; if(!igual(x, y) && m++ < 3) { snprintf(b, sizeof b, " [%x] %x/%x", k * 4, x, y); d += b; } }
		if(!d.empty())
		{
			//Un NaN que sale de una cuenta: el signo depende del orden, y en ARM es otro
			bool nan = false;
			for(int r = 1; r < 33; r++) for(int k = 0; k < 4; k++) nan |= ((r < 32 ? a.nCOP2[r] : a.nCOP2A).nV[k] & 0x7FFFFFFF) == 0x7FC00000 || ((r < 32 ? st.nCOP2[r] : st.nCOP2A).nV[k] & 0x7FFFFFFF) == 0x7FC00000;
			if(nan) return "";
		}
		if(d.empty() && h != hPatadas) d += " (patadas distintas)";
		if(!d.empty())
			for(int r = 1; r < 33; r++) for(int k = 0; k < 4; k++)
			{
				const uint32 x = (r < 32 ? a.nCOP2[r] : a.nCOP2A).nV[k], y = (r < 32 ? st.nCOP2[r] : st.nCOP2A).nV[k];
				if(x != y || (x & 0x7F800000) == 0x7F800000 && x & 0x7FFFFF) { snprintf(b, sizeof b, " {%d.%d %x %x}", r, k, x, y); d += b; }
			}
		if(!d.empty() && PuchiVu::g_prueba & 512) d += " ciclos " + std::to_string(suyos);
		if(!d.empty()) d = (vez > 1 ? " [en el procesador]" : vez ? " [2.a vez]" : " [1.a vez]") + d;
	}
	return d;
}
extern "C" EMSCRIPTEN_KEEPALIVE int vu_azar(int desde, int cuantos, int muestra, int cual)
{
	cualVu = cual;
	//Como en un juego que lee las banderas de la VU0 con el procesador
	if(!cual) { PuchiEe::g_activo = true; PuchiVu::LeenBanderas(false); }
	static uint8 micro[16384], mem[16384];
	static MIPSSTATE est;
	g_puchiPatada = &Patada; conHash = true;
	PuchiVu::g_exacto = true; PuchiVu::g_tope = 1;
	static const uint8 altas[] = {0x3C, 0x3D, 0x3E, 0x3F};
	static const uint8 bajas2[] = {0x30, 0x31, 0x32, 0x34, 0x35};
	static const uint16 bajas3[] = {0x0C0, 0x0D0, 0x0E0, 0x0F0, 0x100, 0x190, 0x1A0, 0x1B0, 0x1C0, 0x1D0, 0x1E0, 0x1F0, 0x0C1, 0x0D1, 0x0E1, 0x0F1, 0x101, 0x1A1, 0x1C1, 0x1D1, 0x1E1, 0x0D2, 0x0E2, 0x0F2, 0x102, 0x1C2, 0x1D2, 0x1E2, 0x1F2, 0x0D3, 0x0E3, 0x0F3, 0x103, 0x1C3, 0x1E3};
	static const uint8 bajas1[] = {0, 0, 1, 1, 4, 5, 8, 9, 0x10, 0x11, 0x12, 0x13, 0x16, 0x18, 0x1A, 0x1B, 0x1C};
	int mal = 0, propios = 0; std::map<std::string, int> porque;
	for(int s = desde; s < desde + cuantos; s++)
	{
		semilla = 0x9E3779B9u * (s + 1) | 1;
		auto* w = reinterpret_cast<uint32*>(micro);
		for(int i = 0; i < 4096; i += 2) { w[i] = 0x8000033C; w[i + 1] = 0x2FF; }
		const int n = 12 + Az(60);
		const int vueltas = 1 + Az(4);
		int libre = 0;	//hueco de un salto o reservada
		for(int i = 0; i < n; i++)
		{
			uint32 hi = 0x2FF, lo = 0x8000033C;
			//Arriba
			if(Az(6))
			{
				const uint32 r = Az(15) << 21 | (Az(32) << 16) | (Az(32) << 11);
				const uint32 dest = (1 + Az(15)) << 21;
				hi = (r & 0x1FFFFF) | (Az(3) ? 0xFu << 21 : dest);
				bool xyz = false;	//OPMSUB, OPMULA y CLIP
				if(Az(3))
				{
					const uint32 f = Az(0x30);
					hi |= Az(32) << 6 | f;
					xyz = f == 0x2E;
				}
				else
				{
					uint32 k = Az(12), b = Az(4);
					if((k == 10 || k == 11) && b == 3) b = 0;
					if(k == 9 && b == 0) b = 1;		//SUBAq no está en Play!
					hi |= altas[b] | k << 6;
					xyz = (k == 11 && b == 2) || (k == 7 && b == 3);
				}
				if(xyz) hi = (hi & ~(15u << 21)) | 0xEu << 21;
			}
			//Las banderas MAC no salen igual en Play! detrás de OPMULA (no las pone) ni si espera a la EFU (se salta
			//las que cree que nadie lee): los programas pares, con quien las lee; los impares, con lo otro
			if(!(s & 1) && (hi & 0x7FF) == 0x2FE) hi = 0x2FF;
			//Abajo
			const uint32 vi = 1 + Az(13);
			const bool hueco = libre > 0;
			if(Az(5))
			{
				const uint32 k = Az(10);
				if(k < 4)
				{
					const uint32 o = bajas1[Az(sizeof(bajas1))];
					lo = o << 25 | Az(16) << 21 | (o < 2 ? Az(32) << 16 | Az(32) << 11 : vi << 16 | Az(14) << 11) | Az(2048);
					if(o == 0) lo = (lo & ~(31u << 11)) | Az(14) << 11;		//LQ: la base es entera
					if(o == 1) lo = (lo & ~(31u << 16)) | Az(14) << 16;		//SQ
					if(o >= 0x10 && o <= 0x13) lo = o << 25 | Az(1 << 24);	//FC*
				}
				else if(k < 6) lo = 0x80000000u | (1 + Az(13)) << 16 | Az(14) << 11 | (1 + Az(13)) << 6 | bajas2[Az(5)];
				else if(k < 9)
				{
					const uint32 b = bajas3[Az(sizeof(bajas3) / 2)];
					const uint32 fd = b >> 4, bc = b & 15;
					lo = 0x80000000u | Az(16) << 21 | (fd << 6) | 0x3C | bc;
					//Quién es VI y quién VF
					const bool itVi = (fd == 0xD && (bc == 1 || bc == 3)) || (fd == 0xF && bc != 1) || fd == 0x1A;
					const bool isVi = (fd == 0xD && (bc == 0 || bc == 2)) || (fd == 0xF && bc != 0) || fd == 0x1B;
					lo |= (itVi ? 1 + Az(13) : Az(32)) << 16 | (isVi ? 1 + Az(13) : Az(32)) << 11;
					if(fd == 0x19 && !(lo >> 16 & 31)) lo |= 1 << 16;	//MFP a vf0: Play! lo escribe
					if(fd == 0x1B) lo = 0x800006FC | Az(14) << 11;
				}
				else if(!Az(4)) { hi |= 0x80000000u; lo = NumeroAzar(); }
			}
			if(!(hi & 0x80000000))
			{
				const uint32 o = lo >> 25, f = lo & 0x7FF;
				//La VU0 no tiene la unidad de funciones ni manda nada a la GS
				if(!cualVu && o == 0x40 && (f & 0x3C) == 0x3C && ((f >> 6) >= 0x1B || (f >> 6) == 0x19 || (f & 0x7C3) == 0x680)) lo = 0x8000033C;
				if((s & 1) && (o == 0x16 || o == 0x18 || o == 0x1A || o == 0x1B)) lo = 0x8000033C;
				else if(o == 0x16) lo &= 0xFFDFF80F;	//FSAND, solo con las banderas que no se acumulan
				if(!(s & 1) && o == 0x40 && (f & 0x3C) == 0x3C && (f >> 6) >= 0x1C) lo = 0x8000033C;
			}
			if(!hueco && i + 3 < n && !Az(6))
			{
				//Salto hacia delante
				static const uint8 ramas[] = {0x20, 0x21, 0x28, 0x29, 0x2C, 0x2D, 0x2E, 0x2F, 0x28, 0x29};
				hi &= 0x7FFFFFFF;
				const uint32 r = ramas[Az(10)];
				lo = r << 25 | (1 + Az(13)) << 16 | (1 + Az(13)) << 11 | (1 + Az(std::min(8, n - i - 2)));
				libre = 1;
			}
			else if(!hueco && i + 6 < n && !Az(20))
			{
				//Por registro: el destino, una pareja en medio y el salto
				const uint32 reg = 1 + Az(13), dest = i + 4 + Az(n - i - 4);
				lo = 0x08u << 25 | reg << 16 | (dest + 2) & 0x7FF; hi &= 0x7FFFFFFF;
				w[(i + 2) * 2] = lo; w[(i + 2) * 2 + 1] = hi;
				i++;
				lo = (Az(3) ? 0x24u : 0x25u) << 25 | (reg == 13 ? 1 : reg + 1) << 16 | reg << 11; hi = 0x2FF;
				libre = 1;
			}
			else libre = 0;
			w[(i + 2) * 2] = lo; w[(i + 2) * 2 + 1] = hi;
		}
		//Vuelve al principio unas cuantas veces, con vi14
		w[0] = 0x08u << 25 | 14 << 16 | vueltas; w[1] = 0x2FF;
		const int f = n + 4;
		w[f * 2] = 0x09u << 25 | 14 << 16 | 14 << 11 | 1; w[f * 2 + 1] = 0x2FF;
		w[(f + 2) * 2] = 0x29u << 25 | 14 << 16 | ((2 - (f + 3)) & 0x7FF);
		w[(f + 5) * 2 + 1] = 0x400002FF;
		for(int i = 0; i < 4096; i++) reinterpret_cast<uint32*>(mem)[i] = NumeroAzar();
		memset(&est, 0, sizeof est);
		est.nCOP2[0].nV[3] = 0x3F800000; est.nDelayedJumpAddr = MIPS_INVALID_PC;
		for(int r = 1; r < 32; r++) for(int k = 0; k < 4; k++) est.nCOP2[r].nV[k] = NumeroAzar();
		for(int k = 0; k < 4; k++) est.nCOP2A.nV[k] = NumeroAzar();
		for(int r = 1; r < 14; r++) est.nCOP2VI[r] = Az(3) || r == 10 ? Az(1024) : Az(65536);
		est.nCOP2I = NumeroAzar(); est.nCOP2Q = NumeroAzar(); est.nCOP2P = NumeroAzar(); est.nCOP2R = Az(1 << 23);
		est.pipeQ.heldValue = est.nCOP2Q; est.pipeP.heldValue = est.nCOP2P;
		Prog p; p.dir = 0; p.estado = (const uint8*)&est; p.mem = mem; p.micro = micro; p.top = Az(1024); p.itop = Az(1024);
		bool propio = false; const char* q = nullptr;
		std::string d = Diferencia(p, propio, q);
		if(!propio) { porque[q ? q : "?"]++; continue; }
		propios++;
		if(d.empty()) continue;
		mal++;
		if(mal > muestra) continue;
		printf("  semilla %d, %d parejas:%.300s\n", s, n, d.c_str());
		//Se quita todo lo que no haga falta para que falle
		for(bool cambia = true; cambia;)
		{
			cambia = false;
			for(int k = 0; k < (n + 8) * 2; k++)
			{
				const uint32 antes = w[k], nada = k & 1 ? 0x2FFu : 0x8000033Cu;
				if(antes == nada || antes == 0x400002FF || ((k & 1) == 0 && w[k + 1] & 0x80000000)) continue;
				w[k] = nada;
				if(Diferencia(p, propio, q).empty() || !propio) w[k] = antes;
				else cambia = true;
			}
		}
		printf("    mínimo:%.300s\n", Diferencia(p, propio, q).c_str());
		if(PuchiVu::g_prueba & 4) { PuchiVu::MuestraPerfil(0); w[3] ^= 1 << 16; Diferencia(p, propio, q); PuchiVu::MuestraPerfil(20); w[3] ^= 1 << 16; }
		for(int k = 0; k < (n + 8) * 2; k += 2) if(w[k] != 0x8000033C || w[k + 1] != 0x2FF) printf("      @%04x %08x %08x\n", k * 4, w[k], w[k + 1]);
	}
	PuchiVu::g_tope = 48;
	printf("  azar: %d programas, %d propios, %d mal;", cuantos, propios, mal);
	for(auto& [q, n] : porque) printf(" %s: %d", q.c_str(), n);
	printf("\n");
	return mal;
}
extern "C" EMSCRIPTEN_KEEPALIVE uint32 vu_hechos() { return PuchiVu::g_medidas.programas + PuchiVu::g_medidas.deVu0; }
extern "C" EMSCRIPTEN_KEEPALIVE uint32 vu_cortados() { return PuchiVu::g_medidas.cortados; }
extern "C" EMSCRIPTEN_KEEPALIVE uint8* vu_micro() { return V1().m_microMem; }
// Los decimales que se quitan sumando un número enorme y volviéndolo a restar: la consola corta (v0.138.0). Cuatro maneras,
// con el resultado de la consola, que Play! no da
extern "C" EMSCRIPTEN_KEEPALIVE int vu_cortes()
{
	static uint8 micro[16384], mem[16384]; static MIPSSTATE est;
	const float K = 8388608.f, x[4] = {2.75f, 0.6f, 1234.99f, 63.99f}, neg[4] = {-2.75f, -0.6f, 0.f, 7.f};
	enum { X = 8, Y = 4, Z = 2, W = 1, TODO = 15 };
	auto A = [](uint32 op, uint32 dest, uint32 fd, uint32 fs, uint32 ft) { return dest << 21 | ft << 16 | fs << 11 | fd << 6 | op; };
	const uint32 NADA = 0x2FF, NOP = 0x8000033C, I = 0x80000000u;
	auto LQ = [](uint32 ft, uint32 imm) { return 15u << 21 | ft << 16 | imm; };
	auto SQ = [](uint32 fs, uint32 imm) { return 1u << 25 | 15u << 21 | fs << 11 | imm; };
	uint32 k; memcpy(&k, &K, 4);
	int mal = 0;
	for(int caso = 0; caso < 6; caso++)
	{
		std::vector<std::pair<uint32, uint32>> p;	//abajo y arriba
		auto pon = [&](uint32 bajo, uint32 alto, int esperas = 0) { p.push_back({bajo, alto}); while(esperas--) p.push_back({NOP, NADA}); };
		pon(LQ(2, 0), NADA); pon(LQ(3, 1), NADA, 4);
		switch(caso)
		{
		case 0:	//Burnout 3: ADDAy ACC, x, K; MSUBAy ACC, 1, K; MSUBAw ACC, x, 1; MADDx d, 1, 0
			pon(k, I | NADA); pon(NOP, A(0x1D, Y, 4, 0, 0)); pon(NOP, A(0x13, TODO, 5, 0, 0), 4);
			pon(NOP, A(0x3D, TODO, 0, 2, 4)); pon(NOP, A(0x3D, TODO, 3, 5, 4)); pon(NOP, A(0x3F, TODO, 3, 2, 0)); pon(NOP, A(0x08, TODO, 6, 5, 0), 4);
			pon(NOP, A(0x2C, TODO, 6, 0, 6)); pon(NOP, NADA, 4); break;
		case 1: pon(k, I | NADA); pon(NOP, A(0x22, TODO, 6, 2, 0), 4); pon(NOP, A(0x26, TODO, 6, 6, 0), 4); break;	//con el registro I
		case 2: pon(NOP, A(0x00, TODO, 6, 2, 3), 4); pon(NOP, A(0x04, TODO, 6, 6, 3), 4); break;	//con K en la memoria
		case 3: pon(NOP, A(0x28, TODO, 6, 2, 3), 4); pon(NOP, A(0x2C, TODO, 6, 6, 3), 4); break;	//y en los cuatro carriles
		case 4: pon(LQ(2, 2), NADA, 4); pon(NOP, A(0x00, TODO, 6, 2, 3), 4); pon(NOP, A(0x04, TODO, 6, 6, 3), 4); break;	//negativos
		case 5: pon(NOP, A(0x04, TODO, 6, 2, 3), 4); pon(NOP, A(0x00, TODO, 6, 6, 3), 4); break;	//al revés
		}
		pon(SQ(6, 8), NADA); pon(NOP, 0x400002FF); pon(NOP, NADA);
		memset(micro, 0, sizeof micro); memset(mem, 0, sizeof mem);
		for(size_t i = 0; i < p.size(); i++) { memcpy(micro + i * 8, &p[i].first, 4); memcpy(micro + i * 8 + 4, &p[i].second, 4); }
		float* m = reinterpret_cast<float*>(mem);
		for(int c = 0; c < 4; c++) { m[c] = x[c]; m[4 + c] = K; m[8 + c] = neg[c]; }
		memset(&est, 0, sizeof est);
		est.nCOP2[0].nV[3] = 0x3F800000; est.nDelayedJumpAddr = MIPS_INVALID_PC;
		Prog g; g.dir = 0; g.estado = reinterpret_cast<const uint8*>(&est); g.mem = mem; g.micro = micro;
		microAhora = nullptr;
		PuchiVu::g_exacto = false; PuchiVu::g_activo = true; PuchiVu::Reinicia();
		const uint32 antes = PuchiVu::g_medidas.programas;
		Pon(g); Corre(g);
		const float* r = reinterpret_cast<const float*>(V1().m_vuMem) + 32;
		for(int c = 0; c < 4; c++)
		{
			//Cortar es ir hacia el cero del resultado de la suma, que es enorme: por debajo de 8.388.608 le queda medio
			const double v = caso == 4 ? neg[c] : caso == 5 ? -double(x[c]) : x[c], s = v + (double)K, paso = s < K ? 0.5 : 1;
			double bien = std::floor(s / paso) * paso - K;
			if(caso == 5) bien = -bien;
			if(caso == 0) bien = x[c] - bien + (c == 3);	//f0.w es 1
			if(std::fabs(r[c] - bien) > 0.0002) { mal++; printf("  corte %d.%d: %g y tenía que ser %g\n", caso, c, r[c], bien); }
		}
		if(PuchiVu::g_medidas.programas == antes) { mal++; printf("  corte %d: no lo ha hecho el traductor\n", caso); }
	}
	microAhora = nullptr;
	printf(mal ? "  cortes: %d mal\n" : "  cortes: BIEN\n", mal);
	return mal;
}
