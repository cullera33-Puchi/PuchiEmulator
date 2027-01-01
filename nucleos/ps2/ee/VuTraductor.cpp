//PuchiEmulator: traductor propio de la VU1. Ver VuTraductor.h y nucleos/README.md

#include "VuTraductor.h"
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstring>
#include <emscripten.h>
#include <map>
#include <memory>
#include <string>
#include <vector>
#include "MIPS.h"
#include "MemoryUtils.h"
#include "Ps2Const.h"
#include "ee/MA_VU.h"
#include "ee/VUShared.h"
#include "ee/VuExecutor.h"
#include "ee/Vpu.h"
#include "EeEmisor.h"
#include "EePuente.h"
#include "EeTraductor.h"

//Redondear hacia cero también en la VU: eso solo lo hace Play!
extern bool g_puchiRedondeoVu;

namespace PuchiVu
{
	using namespace PuchiEe;
	Medidas g_medidas;
	static constexpr s32 CICLOS_MAXIMO = 250000;	//500.000 en Play!, que cuenta dos por pareja
	static s32 g_queda = 0;
	bool g_activo = false;
	bool g_exacto = false;
	uint32_t g_tope = 48;	//saltos por registro a sitios desconocidos antes de traducir otra vez con ellos
	static bool g_banderas = true, g_carriles = true, g_direcciones = true, g_limites = true, g_entrada = true, g_cortes = true;
	static bool g_esperas = true;	//las esperas de la VU0 al procesador (v0.169.0)
#ifndef PUCHI_EE_COMPARA
	static constexpr int g_prueba = 0;
#else
	int g_prueba = 0;	//banco: 1 sin recortar infinitos, 4 perfil, 8 tamaños, 64 sin copias recortadas, 128 desnormalizados
	struct Perfil { u32 veces = 0, ciclos = 0, ops = 0; std::string texto; };
	std::vector<Perfil*> g_perfil;
	u32 g_desnormalizados = 0;
	std::vector<u32>* g_tops = nullptr;	//banco: TOP e ITOP de cada microprograma, para las grabaciones
	void MuestraPerfil(int n)
	{
		if(!n) { for(auto* p : g_perfil) p->veces = 0; return; }
		std::sort(g_perfil.begin(), g_perfil.end(), [](Perfil* a, Perfil* b) { return static_cast<double>(a->veces) * a->ciclos > static_cast<double>(b->veces) * b->ciclos; });
		double total = 0, ops = 0, entradas = 0;
		for(auto* p : g_perfil) { total += static_cast<double>(p->veces) * p->ciclos; ops += static_cast<double>(p->veces) * p->ops; entradas += p->veces; }
		printf("  %.0f ciclos, %.2f operaciones por ciclo, %.1f ciclos por bloque\n", total, ops / total, total / entradas);
		for(int i = 0; i < n && i < static_cast<int>(g_perfil.size()); i++) printf("  %4.1f%% x%u %s\n", 100.0 * g_perfil[static_cast<size_t>(i)]->veces * g_perfil[static_cast<size_t>(i)]->ciclos / total, g_perfil[static_cast<size_t>(i)]->veces, g_perfil[static_cast<size_t>(i)]->texto.c_str());
	}
#endif

	//---- Una pareja de instrucciones ----

	enum Clase : u8	//la de arriba
	{
		C_NADA, C_SUMA, C_RESTA, C_MUL, C_MSUMA, C_MRESTA, C_MAX, C_MIN, C_ABS, C_FTOI, C_ITOF, C_CLIP, C_OPMULA, C_OPMSUB, C_MALA
	};
	enum : u8 { B_VEC = 4, B_I = 5, B_Q = 6 };	//el segundo operando: 0 a 3, un carril repetido

	struct Arriba
	{
		Clase clase = C_NADA;
		bool acu = false;	//el destino es el acumulador
		u8 b = B_VEC;
		u8 dest = 0, fd = 0, fs = 0, ft = 0;
		u8 n = 0;			//decimales de FTOI e ITOF
	};
	static Arriba DescifraArriba(u32 op)
	{
		Arriba a;
		a.dest = (op >> 21) & 15;
		a.ft = (op >> 16) & 31;
		a.fs = (op >> 11) & 31;
		a.fd = (op >> 6) & 31;
		const u8 bc = op & 3, f = op & 63;
		auto pon = [&](Clase c, u8 b, bool acu = false) { a.clase = c; a.b = b; a.acu = acu; };
		static const Clase deBc[8] = {C_SUMA, C_RESTA, C_MSUMA, C_MRESTA, C_MAX, C_MIN, C_MUL, C_MALA};
		if(f < 0x1C) pon(deBc[f >> 2], bc);
		else switch(f)
		{
		case 0x1C: pon(C_MUL, B_Q); break;
		case 0x1D: pon(C_MAX, B_I); break;
		case 0x1E: pon(C_MUL, B_I); break;
		case 0x1F: pon(C_MIN, B_I); break;
		case 0x20: pon(C_SUMA, B_Q); break;
		case 0x21: pon(C_MSUMA, B_Q); break;
		case 0x22: pon(C_SUMA, B_I); break;
		case 0x23: pon(C_MSUMA, B_I); break;
		case 0x24: pon(C_RESTA, B_Q); break;
		case 0x25: pon(C_MRESTA, B_Q); break;
		case 0x26: pon(C_RESTA, B_I); break;
		case 0x27: pon(C_MRESTA, B_I); break;
		case 0x28: pon(C_SUMA, B_VEC); break;
		case 0x29: pon(C_MSUMA, B_VEC); break;
		case 0x2A: pon(C_MUL, B_VEC); break;
		case 0x2B: pon(C_MAX, B_VEC); break;
		case 0x2C: pon(C_RESTA, B_VEC); break;
		case 0x2D: pon(C_MRESTA, B_VEC); break;
		case 0x2E: pon(C_OPMSUB, B_VEC); break;
		case 0x2F: pon(C_MIN, B_VEC); break;
		case 0x3C: case 0x3D: case 0x3E: case 0x3F:
		{
			static const u8 n[4] = {0, 4, 12, 15};
			switch((op >> 6) & 31)
			{
			case 0: pon(C_SUMA, bc, true); break;
			case 1: pon(C_RESTA, bc, true); break;
			case 2: pon(C_MSUMA, bc, true); break;
			case 3: pon(C_MRESTA, bc, true); break;
			case 4: pon(C_ITOF, B_VEC); a.n = n[bc]; break;
			case 5: pon(C_FTOI, B_VEC); a.n = n[bc]; break;
			case 6: pon(C_MUL, bc, true); break;
			case 7:
				if(bc == 0) pon(C_MUL, B_Q, true);
				else if(bc == 1) pon(C_ABS, B_VEC);
				else if(bc == 2) pon(C_MUL, B_I, true);
				else pon(C_CLIP, B_VEC);
				break;
			case 8: pon(bc & 1 ? C_MSUMA : C_SUMA, bc & 2 ? B_I : B_Q, true); break;
			case 9: pon(bc & 1 ? C_MRESTA : C_RESTA, bc & 2 ? B_I : B_Q, true); break;
			case 10:
				if(bc == 3) a.clase = C_MALA;
				else pon(bc == 0 ? C_SUMA : bc == 1 ? C_MSUMA : C_MUL, B_VEC, true);
				break;
			case 11:
				if(bc == 3) a.clase = C_NADA;
				else if(bc == 2) pon(C_OPMULA, B_VEC, true);
				else pon(bc == 0 ? C_RESTA : C_MRESTA, B_VEC, true);
				break;
			default: a.clase = C_MALA;
			}
			break;
		}
		default: a.clase = C_MALA;
		}
		return a;
	}

	enum Bajo : u8
	{
		A_NADA, A_LQ, A_SQ, A_ILW, A_ISW, A_IADDIU, A_ISUBIU, A_FCEQ, A_FCSET, A_FCAND, A_FCOR, A_FMEQ, A_FMAND, A_FMOR, A_FSAND, A_FCGET,
		A_B, A_BAL, A_JR, A_JALR, A_IBEQ, A_IBNE, A_IBLTZ, A_IBGTZ, A_IBLEZ, A_IBGEZ,
		A_IADD, A_ISUB, A_IADDI, A_IAND, A_IOR, A_MOVE, A_LQI, A_DIV, A_MTIR, A_RNEXT, A_MFP, A_XTOP, A_XGKICK, A_ESADD, A_EATANXY, A_ESQRT, A_ESIN,
		A_MR32, A_SQI, A_SQRT, A_MFIR, A_RGET, A_XITOP, A_ERSADD, A_EATANXZ, A_ERSQRT, A_LQD, A_RSQRT, A_ILWR, A_RINIT, A_ELENG, A_ESUM, A_ERCPR, A_EEXP,
		A_SQD, A_WAITQ, A_ISWR, A_RXOR, A_ERLENG, A_WAITP, A_MALA
	};
	static Bajo DescifraBajo(u32 op)
	{
		if(op == 0x8000033C) return A_NADA;
		switch(op >> 25)
		{
		case 0x00: return A_LQ;
		case 0x01: return A_SQ;
		case 0x04: return A_ILW;
		case 0x05: return A_ISW;
		case 0x08: return A_IADDIU;
		case 0x09: return A_ISUBIU;
		case 0x10: return A_FCEQ;
		case 0x11: return A_FCSET;
		case 0x12: return A_FCAND;
		case 0x13: return A_FCOR;
		//La bandera de estado (v0.148.0): el cero y el signo del último resultado salen de las MAC. Las acumuladas y las de
		//la división, no: ese programa lo hace Play!. El desborde, que Play! no pone, tampoco sale aquí
		case 0x16: return (op & 0x007FF) & ~0xFu || op & 0x00200000 ? A_MALA : A_FSAND;
		case 0x18: return A_FMEQ;
		case 0x1A: return A_FMAND;
		case 0x1B: return A_FMOR;
		case 0x1C: return A_FCGET;
		case 0x20: return A_B;
		case 0x21: return A_BAL;
		case 0x24: return A_JR;
		case 0x25: return A_JALR;
		case 0x28: return A_IBEQ;
		case 0x29: return A_IBNE;
		case 0x2C: return A_IBLTZ;
		case 0x2D: return A_IBGTZ;
		case 0x2E: return A_IBLEZ;
		case 0x2F: return A_IBGEZ;
		case 0x40: break;
		default: return A_MALA;
		}
		switch(op & 63)
		{
		case 0x30: return A_IADD;
		case 0x31: return A_ISUB;
		case 0x32: return A_IADDI;
		case 0x34: return A_IAND;
		case 0x35: return A_IOR;
		case 0x3C: case 0x3D: case 0x3E: case 0x3F: break;
		default: return A_MALA;
		}
		switch((((op >> 6) & 31) << 2) | (op & 3))
		{
#define X(i, t, n) case (i << 2) | t: return n;
			X(0x0C, 0, A_MOVE) X(0x0D, 0, A_LQI) X(0x0E, 0, A_DIV) X(0x0F, 0, A_MTIR) X(0x10, 0, A_RNEXT) X(0x19, 0, A_MFP) X(0x1A, 0, A_XTOP)
			X(0x1B, 0, A_XGKICK) X(0x1C, 0, A_ESADD) X(0x1D, 0, A_EATANXY) X(0x1E, 0, A_ESQRT) X(0x1F, 0, A_ESIN)
			X(0x0C, 1, A_MR32) X(0x0D, 1, A_SQI) X(0x0E, 1, A_SQRT) X(0x0F, 1, A_MFIR) X(0x10, 1, A_RGET) X(0x1A, 1, A_XITOP) X(0x1C, 1, A_ERSADD)
			X(0x1D, 1, A_EATANXZ) X(0x1E, 1, A_ERSQRT)
			X(0x0D, 2, A_LQD) X(0x0E, 2, A_RSQRT) X(0x0F, 2, A_ILWR) X(0x10, 2, A_RINIT) X(0x1C, 2, A_ELENG) X(0x1D, 2, A_ESUM) X(0x1E, 2, A_ERCPR)
			X(0x1F, 2, A_EEXP)
			X(0x0D, 3, A_SQD) X(0x0E, 3, A_WAITQ) X(0x0F, 3, A_ISWR) X(0x10, 3, A_RXOR) X(0x1C, 3, A_ERLENG) X(0x1E, 3, A_WAITP)
#undef X
		}
		return A_MALA;
	}
	static bool LeeMac(Bajo b) { return b == A_FMEQ || b == A_FMAND || b == A_FMOR || b == A_FSAND; }
	static bool EsRama(Bajo b) { return b >= A_B && b <= A_IBGEZ; }
	static bool EsCondicional(Bajo b) { return b >= A_IBEQ && b <= A_IBGEZ; }

	struct Pareja
	{
		bool vista = false;
		u32 lo = 0, hi = 0;
		Arriba arriba;
		Bajo bajo = A_NADA;
		VUShared::OPERANDSET oLo = {}, oHi = {};
		bool I = false, E = false, DT = false;
	};

	//---- Código intermedio ----
	//Registros vectoriales: 0 a 31, VF; 32, el acumulador; desde 33, los mismos ya recortados, y desde 65, pasajeros de
	//un bloque. Sueltos: los de abajo, y
	//desde S_LIBRE, pasajeros de un bloque
	enum : s16
	{
		V_ACU = 32, V_REC = 33, V_LIBRE = 65,
		S_I = 16, S_R = 17, S_M0 = 18, S_C0 = 23, S_VUELVE = 28, S_Q = 29, S_QH = 30, S_P = 31, S_PH = 32, S_LIBRE = 33
	};
	static bool EsF32(s16 s) { return s >= S_Q && s <= S_PH; }

	enum Op : u8
	{
		O_FMAC,		//d.dest = clase(a, b)
		O_MM,		//máximo o mínimo
		O_ABS, O_FTOI, O_ITOF, O_MUEVE, O_CERO, O_MR32, O_OPMULA, O_OPMSUB,
		O_RECORTA,	//d = a sin infinitos
		O_JUNTA,	//d = los carriles dest de a y los demás de bb (v0.138.0); n, los que hacen falta
		O_BAND,		//sd = banderas MAC de a, con dest
		O_CLIP,		//sd = (sa << 6) | recorte de a con b.w
		O_LQ, O_SQ,	//a o d vector; sa, base; imm
		O_ILW, O_ISW,
		O_ENT,		//sd = sa (n) sb; n: suma, resta, y, o
		O_ENTI,		//sd = sa + imm
		O_MTIR, O_MFIR, O_MFP, O_CTE, O_COPIA,
		O_DIV, O_RAIZ, O_RSQRT, O_EFU,
		O_RSIG, O_RPON, O_RINI, O_RXOR,
		O_FC, O_FM,	//lectura de banderas
		O_TOP, O_ITOP, O_PATEA, O_COND, O_DESTINO,
	};
	struct Ir
	{
		Op op;
		u8 dest = 0, b = B_VEC, n = 0;
		s16 d = -1, a = -1, bb = -1;		//vectores
		s16 sd = -1, sa = -1, sb = -1;		//sueltos
		u32 imm = 0;
		Clase clase = C_NADA;
		bool ra = false, rb = false;		//recortar infinitos y no números de cada operando
		s16 ac = V_ACU;		//dónde está el acumulador que lee
		bool corta = false;	//suma o resta que se redondea hacia cero, como en la consola (v0.138.0)
	};

	//Carriles que no pasan del mayor número, y carriles que no bajan del menor
	struct Limite { u8 mas = 0, menos = 0; };

	//Lo que hay a medias al entrar en un bloque
	struct Clave
	{
		u32 pc = 0;
		u32 fmac[3][4] = {};	//registros que se están escribiendo, en 1, 2 y 3 ciclos
		u8 q = 0, p = 0;		//ciclos que faltan
		u8 nM = 0, nC = 0;
		u8 m[4] = {}, c[4] = {};
		u8 entero = 0;			//registro cuyo valor anterior ve el salto con el que empieza el bloque
		u8 enlace = 0;			//registro con una vuelta conocida (BAL)
		u16 vuelta = 0;
		bool operator<(const Clave& o) const { return memcmp(this, &o, sizeof(*this)) < 0; }
	};
	static_assert(sizeof(Clave) == 4 + 48 + 4 + 8 + 4);

	struct Vivo
	{
		u8 v[V_LIBRE] = {};
		u64 s = 0;
		bool Une(const Vivo& o)
		{
			bool cambia = false;
			for(int i = 0; i < V_LIBRE; i++)
			{
				const u8 x = v[i] | o.v[i];
				cambia |= x != v[i];
				v[i] = x;
			}
			const u64 y = s | o.s;
			cambia |= y != s;
			s = y;
			return cambia;
		}
	};

	struct Bloque
	{
		Clave k;
		bool corta = false;	//aquí se sale: sigue otro programa (v0.165.0)
		u32 fin = 0;	//dirección de detrás
		u32 ciclos = 0;
		std::vector<Ir> ir;
		bool acaba = false;
		s16 cond = -1, destino = -1;	//condición y destino por registro
		u32 saltaA = 0;
		bool salta = false;		//salta siempre
		s32 si = -1, no = -1;	//bloques siguientes; -1, sale
		struct Destino { u32 pc; s32 k, mesa; };
		std::vector<Destino> destinos;	//a dónde se ha visto ir el salto por registro
		std::vector<std::pair<s16, s16>> alSalir;	//lo que estaba a medias, si el salto sale de aquí
		u32 sitio = 0;
		s32 siMesa = -1, noMesa = -1;	//si va por una mesa, a cuál de sus destinos
		std::vector<s32> mesa;	//reparte entre las entradas de un bucle que tiene varias
		bool deMesa = false;
		Vivo entra, usa;	//lo que hace falta al entrar; de los vectores, los que están en su variable
		u64 guarda = 0, sigue = 0;	//vectores que se guardan al final, y los que siguen en su variable
		u64 guardaS = 0, sigueS = 0;	//y enteros
		std::vector<u8> vVivos;	//carriles vivos detrás de cada operación que escribe un vector
		std::vector<bool> muerta;
		s32 nV = 0, nS = 0;
		//árbol
		s32 orden = -1, idom = -1, entradas = 0, hondo = 0;
		std::vector<s32> sig;	//los siguientes, sin mesas
		bool cabecera = false;
		std::vector<s32> hijos;
	};

	struct Unidad
	{
		u32 pc = 0;
		typedef u32 (*Fn)(u32, u32, u32, u32);	//TOP, ITOP y dónde están la memoria de la VU1 y sus registros
		Fn fn = nullptr;
		bool clip = false, mac = false;		//escribe las banderas
		const char* porQueNo = nullptr;
		std::vector<std::pair<u32, u32>> tramos;	//código del que depende
		std::vector<u8> codigo;
		u32 casilla = 0;
		size_t bytes = 0;
		double hasta = 0;	//no cabía en Safari: cuándo se intenta otra vez (v0.230.0)
		u32 salidas = 0, tope = g_tope;	//saltos por registro a sitios que no conoce
	};

	//Un juego que cambia algo de un microprograma cada vez que lo usa: traducirlo entero siempre sale caro, y se
	//queda con Play!, que solo rehace los bloques que cambian
	struct Cuenta { u32 traducciones = 0, usos = 0; };

	//Destinos vistos de cada salto por registro, con el código que había (la memoria de microprogramas cambia)
	struct Visto { u32 sitio, destino; u64 codigoSitio, codigoDestino; u32 veces; };

	//Lo de cada una de las dos VU (v0.148.0). La VU0, la del procesador principal, tiene 4 KB de programas y 4 de datos
	struct Una
	{
		CMIPS* ctx = nullptr;
		const u8* micro = nullptr;
		u32 tam = 0, tamMem = 0;
		std::vector<std::unique_ptr<Unidad>> unidades;
		Unidad* porPc[PS2::MICROMEM1SIZE / 8] = {};
		bool cambiada = true;
		Cuenta cuentas[PS2::MICROMEM1SIZE / 8];
		std::vector<Visto> vistos;
		u32 vaciados = 0;	//veces que se han quitado todas las unidades
		size_t bytes = 0;	//de los módulos vivos
		bool leeMacEntrada = false;	//algún microprograma lee las banderas MAC del anterior
	};
	static Una g_las[2];
	static Una* g_una = &g_las[1];	//la que se está traduciendo o ejecutando
#define g_ctx g_una->ctx
#define g_micro g_una->micro
#define g_tam g_una->tam
#define g_unidades g_una->unidades
#define g_porPc g_una->porPc
#define g_cambiada g_una->cambiada
#define g_cuentas g_una->cuentas
#define g_vistos g_una->vistos
#define g_vaciados g_una->vaciados
#define g_bytes g_una->bytes
#define g_leeMacEntrada g_una->leeMacEntrada
	static u64 Pareja64(u32 a)
	{
		u64 x;
		memcpy(&x, g_micro + a, 8);
		return x;
	}
	static void Apunta(u32 sitio, u32 destino)
	{
		const Visto v = {sitio, destino, Pareja64(sitio), Pareja64(destino), 1};
		for(auto& x : g_vistos)
			if(x.sitio == v.sitio && x.destino == v.destino && x.codigoSitio == v.codigoSitio && x.codigoDestino == v.codigoDestino) { x.veces++; return; }
		if(g_vistos.size() < 2000) g_vistos.push_back(v);
	}

	EM_JS(int, puchi_vu_compartida, (void), { return typeof SharedArrayBuffer !== 'undefined' && wasmMemory.buffer instanceof SharedArrayBuffer ? 1 : 0; });
	static void Patea(u32 dir) { MemoryUtils_SetWordProxy(g_ctx, dir, CVpu::VU_ADDR_XGKICK); }

#include "VuGenera.inc"

	//---- Módulo ----

	EM_JS(int, puchi_vu_modulo, (const void* p, int n, int patea, int casilla), {
		try
		{
			const x = new WebAssembly.Instance(new WebAssembly.Module(HEAPU8.slice(p, p + n)), { e: { m: wasmMemory, p: wasmTable.get(patea) } }).exports;
			if(casilla < 0) casilla = wasmTable.grow(1);
			wasmTable.set(casilla, x.f);
			return casilla;
		}
		catch(err)
		{
			console.error('traductor de la VU1: ' + err);
			return /memory/i.test(String(err)) ? -2 : -1;
		}
	});
	EM_JS(void, puchi_vu_suelta, (int casilla, int nada), { wasmTable.set(casilla, wasmTable.get(nada)); });
#ifdef PUCHI_EE_COMPARA
	EM_JS(void, puchi_vu_vuelca, (const void* p, int n, int dir), { if(typeof require != 'undefined' && globalThis.VUELCA_VU) require('fs').writeFileSync(globalThis.VUELCA_VU + '/vu_' + dir.toString(16) + '.wasm', HEAPU8.slice(p, p + n)); });
#endif
	static std::vector<u32> g_libres;
	static void Suelta(Unidad& u)
	{
		if(!u.fn) return;
		g_bytes -= u.bytes;
		puchi_vu_suelta(static_cast<int>(u.casilla), static_cast<int>(reinterpret_cast<uintptr_t>(&Patea)));
		g_libres.push_back(u.casilla);
	}

	//Safari no pasa a su nivel rápido las funciones de más de 100.000 bytes
	size_t g_maximoBytes = 95000;
	static bool g_partidos = true;
	//Tope de lo traducido a la vez: el código que genera el navegador ocupa varias veces más
	static constexpr size_t MAXIMO_VIVO = 12 * 1024 * 1024;

	static void Vacia()
	{
		for(auto& x : g_unidades) Suelta(*x);
		g_unidades.clear();
		memset(g_porPc, 0, sizeof(g_porPc));
		g_vaciados++;
	}

	static Unidad* TraduceUnidad(u32 pc, bool conVistos = true, bool conEnlaces = true, bool conEntrada = true, u32 minimo = 0, size_t maxBloques = 0)
	{
		const double antes = emscripten_get_now();
		auto u = std::make_unique<Unidad>();
		u->pc = pc;
		Traduccion t(pc, conVistos);
		t.conEnlaces = conEnlaces;
		t.conEntrada = conEntrada;
		t.minimo = minimo;
		t.maxBloques = maxBloques;
		if(!t.Prepara())
		{
			//Puede que un destino de otro momento ya no sea código
			if(conVistos && !g_vistos.empty()) return TraduceUnidad(pc, false, conEnlaces, conEntrada, minimo, maxBloques);
			u->porQueNo = t.porQueNo;
		}
		else
		{
			Codigo m;
			t.Genera(m);
			//Guardar en cada salida ocupa: si es mucho, todo al final
			if(t.entrada && t.guardados * 8 > m.b.size() / 6) return TraduceUnidad(pc, conVistos, conEnlaces, false, minimo, maxBloques);
			//Demasiado grande: sin una copia de cada subrutina por llamada; si no basta (v0.163.0), con lo que se guarda en cada
			//salida todo al final y, después, dejando fuera los destinos que menos salen, que siguen por su propio programa
			if(m.b.size() > g_maximoBytes)
			{
				if(conEnlaces) return TraduceUnidad(pc, conVistos, false, conEntrada, minimo);
				if(t.entrada) return TraduceUnidad(pc, conVistos, false, false, minimo, maxBloques);
				if(g_partidos)
				{
					const size_t menos = std::min(t.B.size() - 1, t.B.size() * g_maximoBytes / m.b.size() * 9 / 10);
					if(menos >= 8 && (!maxBloques || menos < maxBloques)) return TraduceUnidad(pc, conVistos, false, false, minimo, menos);
				}
				if(conVistos && !g_vistos.empty())
				{
					u32 mas = 0;
					for(auto& v : g_vistos) mas = std::max(mas, v.veces);
					if(minimo <= mas) return TraduceUnidad(pc, true, false, false, minimo ? minimo * 4 : 2);
				}
				g_medidas.grandes++;
			}
			g_medidas.mayor = std::max(g_medidas.mayor, static_cast<u32>(m.b.size()));
			const double antesModulo = emscripten_get_now();
			int libre = -1;
			if(!g_libres.empty()) { libre = static_cast<int>(g_libres.back()); g_libres.pop_back(); }
			auto pide = [&]() { return puchi_vu_modulo(m.b.data(), static_cast<int>(m.b.size()), static_cast<int>(reinterpret_cast<uintptr_t>(&Patea)), libre); };
			int c = pide();
			if(c == -2 && PuchiEe::HazSitio() && (c = pide()) == -2) PuchiEe::SigueSinSitio();
			if(c == -2) u->hasta = emscripten_get_now() + 5000;
			if(c < 0 && libre >= 0) g_libres.push_back(static_cast<u32>(libre));
#ifdef PUCHI_EE_COMPARA
			puchi_vu_vuelca(m.b.data(), static_cast<int>(m.b.size()), static_cast<int>(pc));
#endif
			g_medidas.msModulos += emscripten_get_now() - antesModulo;
			g_medidas.kb += static_cast<double>(m.b.size()) / 1024;
#ifdef PUCHI_EE_COMPARA
			if(g_prueba & 8) printf("    %x: %u bytes, %u bloques, %u parejas (%u distintas), %u constantes, %u guardados%s\n", pc, (unsigned)m.b.size(), (unsigned)t.B.size(), t.pares, t.Distintas(), t.Constantes(), t.guardados, t.entrada ? " (antes)" : "");
#endif
#ifdef PUCHI_EE_COMPARA
			if(g_prueba & 512) t.MuestraBucles();
#endif
			g_medidas.unidades++;
			g_medidas.pares += t.pares;
			if(c < 0) u->porQueNo = "no compila";
			else
			{
				u->casilla = static_cast<u32>(c);
				u->bytes = m.b.size();
				g_bytes += u->bytes;
				u->fn = reinterpret_cast<Unidad::Fn>(static_cast<uintptr_t>(c));
			}
			u->clip = t.escribeClip;
			u->mac = t.escribeMac;
		}
		if((t.leeMac || t.porQueNo || t.cortados) && !g_leeMacEntrada)
		{
			//Hasta ahora nadie leía las banderas del microprograma anterior: los traducidos no las guardan
			g_leeMacEntrada = true;
			Suelta(*u);
			Vacia();
			return TraduceUnidad(pc, conVistos, conEnlaces, conEntrada, minimo, maxBloques);
		}
		u->tramos = t.Tramos();
		for(auto& [a, b] : u->tramos) u->codigo.insert(u->codigo.end(), g_micro + a, g_micro + b);
		g_medidas.ms += emscripten_get_now() - antes;
		g_unidades.push_back(std::move(u));
		return g_unidades.back().get();
	}

	static bool Vale(const Unidad& u)
	{
		size_t i = 0;
		for(auto& [a, b] : u.tramos)
		{
			if(memcmp(g_micro + a, u.codigo.data() + i, b - a)) return false;
			i += b - a;
		}
		return true;
	}

	static Unidad* Busca(u32 pc)
	{
		if(Unidad* u = g_porPc[pc >> 3])
		{
			if(!u->hasta || emscripten_get_now() < u->hasta) return u;
			for(auto& x : g_porPc)
				if(x == u) x = nullptr;
			for(size_t i = 0; i < g_unidades.size(); i++)
				if(g_unidades[i].get() == u) { g_unidades.erase(g_unidades.begin() + static_cast<long>(i)); break; }
		}
		Unidad* vale = nullptr;
		for(auto& u : g_unidades)
			if(u->pc == pc && Vale(*u)) { vale = u.get(); break; }
		if(!vale)
		{
			if(g_unidades.size() >= 1024 || g_bytes >= MAXIMO_VIVO) Vacia();
			vale = TraduceUnidad(pc);
			g_cuentas[pc >> 3].traducciones++;
		}
		g_porPc[pc >> 3] = vale;
		return vale;
	}

	void Cambia(int cual) { g_las[cual].cambiada = true; }
	void Reinicia()
	{
		Vacia();
		for(auto& x : g_cuentas) x = {};
		g_vistos.clear();
		g_cambiada = true;
	}
	//Un programa que sale mucho por saltos por registro se traduce otra vez con los destinos vistos dentro
	static void Rehaz(Unidad* u)
	{
		const u32 pc = u->pc, tope = u->tope;
		Suelta(*u);
		for(auto& x : g_porPc)
			if(x == u) x = nullptr;
		for(size_t i = 0; i < g_unidades.size(); i++)
			if(g_unidades[i].get() == u) { g_unidades.erase(g_unidades.begin() + static_cast<long>(i)); break; }
		Unidad* n = Busca(pc);
		n->tope = std::min(tope * 4, 1u << 30);
	}
	void Ajusta(int clave, int valor)
	{
		bool* const que[7] = {&g_banderas, &g_carriles, &g_direcciones, &g_limites, &g_entrada, &g_cortes, &g_partidos};
		if(clave == 114)
		{
			if(g_esperas == (valor != 0)) return;
			g_esperas = valor != 0;
			g_una = &g_las[0];
			if(g_ctx) Reinicia();
			return;
		}
		if(clave == 112) clave = 96;
		else if(clave > 95) return;
		if(clave < 90 || *que[clave - 90] == (valor != 0)) return;
		*que[clave - 90] = valor != 0;
		for(auto& una : g_las)
		{
			g_una = &una;
			if(g_ctx) Reinicia();
		}
	}
	const char* PorQueNo(uint32_t pc)
	{
		const Unidad* u = g_porPc[(pc & (PS2::MICROMEM1SIZE - 1)) >> 3];
		return u ? u->porQueNo : nullptr;
	}

	template <typename T>
	static void AsientaCola(T& cola, u32& valor)
	{
		valor = cola.values[(cola.index - 1) & (FLAG_PIPELINE_SLOTS - 1)];
	}
	template <typename T>
	static bool PorLlegar(const T& cola, u32 ahora)
	{
		return cola.pipeTimes[(cola.index - 1) & (FLAG_PIPELINE_SLOTS - 1)] > ahora;
	}
	template <typename T>
	static void PonCola(T& cola, u32 valor)
	{
		for(u32 i = 0; i < FLAG_PIPELINE_SLOTS; i++)
		{
			cola.values[i] = valor;
			cola.pipeTimes[i] = 0;
		}
	}

	bool g_deVu0 = true;
	u32 g_enEspera = 0;
	static bool g_leenEstado = false;
	void LeenBanderas(bool estado)
	{
		g_leenEstado |= estado;
		if(g_las[0].leeMacEntrada) return;
		g_una = &g_las[0];
		g_leeMacEntrada = true;
		if(g_ctx) Reinicia();
	}

	bool Ejecuta(int cual, CMIPS& ctx, const uint8_t* micro, uint32_t tamMicro, uint32_t pc, uint32_t top, uint32_t itop, bool* terminado, uint32_t& ciclos, MIPSSTATE* en)
	{
		//Al acabar un programa de la VU0, el juego puede leer sus banderas (CFC2). Las del último resultado se llevan desde que
		//aparece un código que las lee; las acumuladas, no: si las lee, los programas de la VU0 los hace Play!
		g_enEspera = 0;
		if(!cual && (!g_deVu0 || g_leenEstado || !PuchiEe::g_activo)) return false;
		if(en && !g_direcciones) return false;
		g_una = &g_las[cual];
		if(g_puchiRedondeoVu)
		{
			g_medidas.dePlay++;
			return false;
		}
		if(g_ctx != &ctx || g_micro != micro)
		{
			g_ctx = &ctx;
			g_micro = micro;
			g_tam = tamMicro;
			g_una->tamMem = cual ? PS2::VUMEM1SIZE : PS2::VUMEM0SIZE;
			Reinicia();
		}
		if(g_cambiada)
		{
			memset(g_porPc, 0, sizeof(g_porPc));
			g_cambiada = false;
		}
#ifdef PUCHI_EE_COMPARA
		if(g_tops) g_tops->push_back((top & 0x3FF) | (itop & 0x3FF) << 10 | 1u << 20);
#endif
		auto& s = en ? *en : ctx.m_State;
		pc &= tamMicro - 8;
		Cuenta& cuenta = g_cuentas[pc >> 3];
		if(cuenta.traducciones >= 64 && cuenta.usos < cuenta.traducciones * 8 && !g_exacto)
		{
			g_medidas.dePlay++;
			return false;
		}
		cuenta.usos++;
		Unidad* u = Busca(pc);
		if(!u->fn)
		{
			g_medidas.dePlay++;
			return false;
		}
		//Lo que dejó a medias Play!, si el anterior lo hizo él
		if(s.pipeQ.counter) { s.nCOP2Q = s.pipeQ.heldValue; s.pipeQ.counter = 0; }
		if(s.pipeP.counter) { s.nCOP2P = s.pipeP.heldValue; s.pipeP.counter = 0; }
		AsientaCola(s.pipeClip, s.nCOP2CF);
		AsientaCola(s.pipeMac, s.nCOP2MF);
		//Las del procesador que aún no tocaban, ya valen al acabar el programa
		const bool colaClip = en && PorLlegar(s.pipeClip, s.pipeTime), colaMac = en && PorLlegar(s.pipeMac, s.pipeTime);
		if(cual) g_medidas.programas++;
		else g_medidas.deVu0++;
		bool clip = false, mac = false;
		Unidad* primera = u;
		const u32 vaciados = g_vaciados;
		for(;;)
		{
			const u32 r = u->fn(top, itop, static_cast<u32>(reinterpret_cast<uintptr_t>(g_ctx->m_vuMem)), static_cast<u32>(reinterpret_cast<uintptr_t>(&s)));
			ciclos += static_cast<u32>(CICLOS_MAXIMO - g_queda) * 2;
			clip |= u->clip;
			mac |= u->mac;
			if(!(r & 1))
			{
				ctx.m_State.nPC = r;
				*terminado = true;
				break;
			}
			//Sale a medias: un salto por registro o un bucle sin fin
			pc = r & (tamMicro - 8);
			ctx.m_State.nPC = pc;
			//Espera una señal del procesador (v0.169.0)
			if(r & 4)
			{
				g_enEspera = pc | 1;
				*terminado = false;
				break;
			}
			if(const u32 sitio = (r >> 14) & (tamMicro - 8))
			{
				Apunta(sitio, pc);
				g_medidas.saltos++;
				if(primera) primera->salidas++;
			}
			else if(!(r & 2)) g_medidas.cortados++;
			if((r & 2) || ciclos > static_cast<u32>(CICLOS_MAXIMO) * 2) { *terminado = false; break; }
			u = Busca(pc);
			if(vaciados != g_vaciados) primera = nullptr;
			if(!u->fn) { *terminado = false; break; }
		}
		s.pipeQ.heldValue = s.nCOP2Q;
		s.pipeP.heldValue = s.nCOP2P;
		if(clip || colaClip) PonCola(s.pipeClip, s.nCOP2CF);
		if(mac || colaMac) PonCola(s.pipeMac, s.nCOP2MF);
		if(primera && primera->salidas >= primera->tope) Rehaz(primera);
		return true;
	}
}
