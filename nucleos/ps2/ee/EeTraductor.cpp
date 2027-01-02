/* PuchiEmulator: traduce regiones del código del EE a WebAssembly.
 *
 * Una región es la parte de una función del juego a la que se llega con saltos fijos desde un bloque muy usado. Se
 * traduce a una función de WebAssembly con el flujo estructurado (bucles, bloques y condiciones), con los registros en
 * variables mientras se puede. Las llamadas del juego (JAL y JALR) son llamadas de WebAssembly por la tabla de
 * funciones: cada una devuelve la dirección por la que sigue el programa y los ciclos que quedan, y quien llama
 * comprueba que ha vuelto a donde esperaba. */
#include "EeTraductor.h"
#include <algorithm>
#include <cstring>
#include <emscripten.h>
#include <functional>
#include <map>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <wasm_simd128.h>
#include "COP_SCU.h"
#include "EeEmisor.h"
#include "MemoryUtils.h"
#include "Ps2Const.h"

extern bool g_puchiRedondeoCero;

namespace PuchiEe
{
	void PonBanderas(u32 dest, u32 r);
	u32 g_cambios = 0;
	static bool g_cambio = false;	//se ha quitado una región mientras el código traducido estaba en marcha

	//---- Funciones que llama el código traducido ----

	static inline s32 Mira(s32 ciclos) { return (g_ctx->m_State.nHasException || g_cambio) ? Corta(ciclos) : ciclos; }
	static inline u8* PagL(u32 d) { return static_cast<u8*>(g_ctx->m_pageLookup[d >> 12]); }
	static inline u8* PagE(u32 d) { return static_cast<u8*>(g_ctx->m_pageLookupWrite[d >> 12]); }
	template <typename T, typename R>
	static R LeeLenta(u32 d, u32 pc, R (*f)(CMIPS*, u32))
	{
		if(u8* p = PagL(d))
		{
			T v;
			memcpy(&v, p + (d & 0xFFF), sizeof(T));
			return v;
		}
		g_ctx->m_State.nPC = pc;
		return static_cast<T>(f(g_ctx, d));
	}
	static u32 Ay_Lee8(u32 d, u32 pc) { return LeeLenta<u8, uint32>(d, pc, &MemoryUtils_GetByteProxy); }
	static u32 Ay_Lee16(u32 d, u32 pc) { return LeeLenta<u16, uint32>(d, pc, &MemoryUtils_GetHalfProxy); }
	static u32 Ay_Lee32(u32 d, u32 pc) { return LeeLenta<u32, uint32>(d, pc, &MemoryUtils_GetWordProxy); }
	static u64 Ay_Lee64(u32 d, u32 pc) { return LeeLenta<u64, uint64>(d, pc, &MemoryUtils_GetDoubleProxy); }
	static v128_t Ay_Lee128(u32 d, u32 pc)
	{
		if(u8* p = PagL(d)) return wasm_v128_load(p + (d & 0xFF0));
		g_ctx->m_State.nPC = pc;
		const uint128 v = MemoryUtils_GetQuadProxy(g_ctx, d);
		return wasm_v128_load(&v);
	}
	static u32 Ay_Lee32U(u32 d, u32 pc)
	{
		const u32 a = d & ~3u, n = (d & 3) * 8;
		const u32 x = Ay_Lee32(a, pc);
		return n ? (x >> n) | (Ay_Lee32(a + 4, pc) << (32 - n)) : x;
	}
	static u64 Ay_Lee64U(u32 d, u32 pc)
	{
		const u32 a = d & ~7u, n = (d & 7) * 8;
		const u64 x = Ay_Lee64(a, pc);
		return n ? (x >> n) | (Ay_Lee64(a + 8, pc) << (64 - n)) : x;
	}
	template <typename T, typename V>
	static s32 EscribeLenta(u32 d, V v, s32 ciclos, u32 pc, void (*f)(CMIPS*, V, u32))
	{
		if(u8* p = PagE(d))
		{
			const T x = static_cast<T>(v);
			memcpy(p + (d & 0xFFF), &x, sizeof(T));
			return ciclos;
		}
		g_ctx->m_State.nPC = pc;
		f(g_ctx, static_cast<T>(v), d);
		return Mira(ciclos);
	}
	static s32 Ay_G8(u32 d, u32 v, s32 c, u32 pc) { return EscribeLenta<u8, uint32>(d, v, c, pc, &MemoryUtils_SetByteProxy); }
	static s32 Ay_G16(u32 d, u32 v, s32 c, u32 pc) { return EscribeLenta<u16, uint32>(d, v, c, pc, &MemoryUtils_SetHalfProxy); }
	static s32 Ay_G32(u32 d, u32 v, s32 c, u32 pc) { return EscribeLenta<u32, uint32>(d, v, c, pc, &MemoryUtils_SetWordProxy); }
	static s32 Ay_G64(u32 d, u64 v, s32 c, u32 pc) { return EscribeLenta<u64, uint64>(d, v, c, pc, &MemoryUtils_SetDoubleProxy); }
	static s32 Ay_G128(u32 d, v128_t v, s32 c, u32 pc)
	{
		if(u8* p = PagE(d))
		{
			wasm_v128_store(p + (d & 0xFF0), v);
			return c;
		}
		g_ctx->m_State.nPC = pc;
		uint128 x;
		wasm_v128_store(&x, v);
		MemoryUtils_SetQuadProxy(g_ctx, x, d);
		return Mira(c);
	}
	static s32 Ay_G32U(u32 d, u32 v, s32 c, u32 pc)
	{
		for(u32 i = 0; i < 4; i++) c = Ay_G8(d + i, (v >> (8 * i)) & 0xFF, c, pc);
		return c;
	}
	static s32 Ay_G64U(u32 d, u64 v, s32 c, u32 pc)
	{
		for(u32 i = 0; i < 8; i++) c = Ay_G8(d + i, static_cast<u32>(v >> (8 * i)) & 0xFF, c, pc);
		return c;
	}
#ifdef PUCHI_EE_COMPARA
	extern std::unordered_map<u32, u32> g_quien[11];
	extern bool g_cuentaQuien;
#endif
	static s32 Ay_Interpreta(u32 id, u32 op, u32 pc, s32 c)
	{
#ifdef PUCHI_EE_COMPARA
		if(g_cuentaQuien) g_quien[8][id]++;
#endif
		Interpreta(*g_ctx, static_cast<Id>(id), op, pc);
		return Mira(c);
	}
	//SYSCALL y VCALLMS sin salir (v0.112.0): los hace la consola y, si el juego sigue en la instrucción de detrás, la
	//región también. Si no (otro hilo, el procesador parado), sale a donde diga nPC
	static s32 Ay_Sistema(u32 id, u32 op, u32 pc, s32 c)
	{
		auto& e = g_ctx->m_State;
		Interpreta(*g_ctx, static_cast<Id>(id), op, pc);
		e.nPC = pc + 4;
		EnSuSitio(id == I_SYSCALL);
		return e.nPC == pc + 4 ? Mira(c) : Corta(c);
	}
	//Un VCALLMS en el hueco de un salto: después se sigue en su destino (v0.138.0)
	static s32 Ay_Hueco(u32 id, u32 op, u32 pc, u32 destino, s32 c)
	{
		auto& e = g_ctx->m_State;
		Interpreta(*g_ctx, static_cast<Id>(id), op, pc);
		e.nPC = destino;
		EnSuSitio(false);
		return e.nPC == destino ? Mira(c) : Corta(c);
	}
	static s32 Ay_Corta(s32 c) { return Corta(c); }
	static s32 Ay_Porcion(s32 c, u32 pc) { return Porcion(c, pc); }
	static s32 Ay_Mira(s32 c) { return Mira(c); }
	//`ei`: abre las interrupciones. Si hay una esperando, la región tiene que salir
	static s32 Ay_Abre(s32 c)
	{
		auto& e = g_ctx->m_State;
		e.nCOP0[CCOP_SCU::STATUS] |= CMIPS::STATUS_EIE;
		if(!HayInterrupcion()) return c;
		e.nHasException = MIPS_EXCEPTION_CHECKPENDINGINT;
		return Corta(c);
	}
	static void Ay_Banderas(u32 dest, u32 r) { PonBanderas(dest, r); }

	//Lo que hay en la casilla de una función que aún no está traducida: devuelve 1, que no es una dirección
	static u64 Falta(s32 ciclos, u32) { return (static_cast<u64>(static_cast<u32>(ciclos)) << 32) | 1; }

#include "EeRegistros.inc"
#include "EeUsos.inc"
#include "EeInstrucciones.inc"

	//---- Tabla de funciones ----

	EM_JS(int, puchi_ee_reserva, (int n, int falta), {
		const base = wasmTable.length;
		wasmTable.grow(n);
		const f = wasmTable.get(falta);
		for(let i = 0; i < n; i++) wasmTable.set(base + i, f);
		return base;
	});
	EM_JS(void, puchi_ee_suelta, (int casilla, int falta), { wasmTable.set(casilla, wasmTable.get(falta)); });
	//Las funciones de las regiones, también las que no están puestas (v0.133.0)
	EM_JS(void, puchi_ee_pon, (int casilla, int id), { wasmTable.set(casilla, Module['puchiEe'].f.get(id)); });
	EM_JS(void, puchi_ee_olvida, (int id), { Module['puchiEe'].f.delete(id); });
	EM_JS(void, puchi_ee_nada, (), { if(Module['puchiEe']) Module['puchiEe'].f.clear(); });
	//Safari solo suelta el código que ya no se usa cuando recoge la basura, y en un hilo que nunca descansa eso solo pasa si
	//se reserva mucha memoria: aquí se reserva y se suelta sin tocarla. La que se guarda durante la primera recogida hace que
	//la siguiente sea de todo. Los objetos pequeños, porque la recogida va en otro hilo y espera a que este reserve algo
	EM_JS(void, puchi_ee_recoge, (int ms), {
		try
		{
			const t0 = performance.now();
			let guardada = new ArrayBuffer(96 << 20), x;
			for(let i = 0; performance.now() - t0 < ms; i++)
			{
				if(i % 4 == 0) x = new ArrayBuffer(40 << 20);
				if(performance.now() - t0 > ms / 2) guardada = null;
				for(let k = 0; k < 5000; k++) x = [k];
			}
			if(!x) return guardada;
		}
		catch(e) {}
		//Recogidos no es sueltos: Safari destruye los objetos en su bucle, al que este hilo no vuelve, o al crear otros de la
		//misma clase. Y cuando no queda sitio, un módulo nuevo falla antes de llegar a ser un objeto. Los vacíos no piden sitio
		try { for(let k = 0; k < 400; k++) new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); } catch(e) {}
	});
	EM_JS(int, puchi_ee_compartida, (void), { return typeof SharedArrayBuffer !== 'undefined' && wasmMemory.buffer instanceof SharedArrayBuffer ? 1 : 0; });
	EM_JS(int, puchi_ee_modulo, (const void* p, int n, const void* ayudas, int cuantas, const void* casillas, int funciones, int id), {
		try
		{
			let e = Module['puchiEe'];
			if(!e)
			{
				e = Module['puchiEe'] = { e: { m: wasmMemory, t: wasmTable }, f: new Map(), avisos: 0 };
				for(let i = 0; i < cuantas; i++) e.e['a' + i] = wasmTable.get(HEAPU32[(ayudas >> 2) + i]);
			}
			const m = new WebAssembly.Module(HEAPU8.slice(p, p + n));
			const x = new WebAssembly.Instance(m, e).exports;
			for(let i = 0; i < funciones; i++)
			{
				const f = x['f' + i];
				e.f.set(id + i, f);
				wasmTable.set(HEAPU32[(casillas >> 2) + i], f);
			}
			return 1;
		}
		catch(err)
		{
			const sinSitio = /memory/i.test(String(err));
			if(Module['puchiEe'] && Module['puchiEe'].avisos++ < 3) console.error('traductor del EE: ' + err);
			return sinSitio ? -1 : 0;
		}
	});

#ifdef PUCHI_EE_COMPARA
	//Banco de pruebas: guarda el módulo de cada región, para verlo con wasm-dis
	static u32 g_vuelca = 0;	//1, todas; una dirección, solo la suya
	void Vuelca(u32 cual) { g_vuelca = cual; }
	EM_JS(void, puchi_ee_vuelca, (const void* p, int n, int dir), { if(typeof require != 'undefined') require('fs').writeFileSync('region_' + dir.toString(16) + '.wasm', HEAPU8.slice(p, p + n)); });
#endif
	static u32 Puntero(const void* f) { return static_cast<u32>(reinterpret_cast<uintptr_t>(f)); }
	static std::unordered_map<u32, u32> g_casillas;
	static u32 g_libre = 0, g_libres = 0;
	static int DirFalta() { return static_cast<int>(reinterpret_cast<uintptr_t>(&Falta)); }

	//Casilla de cada dirección de la RAM, para los saltos por registro: por páginas de 4 KB
	static u32* g_mapa[(TAM_RAM >> 12)];
	static u32 g_nada[1024];

	static void PreparaMapa()
	{
		if(g_nada[0]) return;
		for(auto& x : g_nada) x = static_cast<u32>(DirFalta());
		for(auto& p : g_mapa) p = g_nada;
	}

	u32 CasillaDe(u32 virt)
	{
		auto it = g_casillas.find(virt);
		if(it != g_casillas.end()) return it->second;
		if(g_libres == 0)
		{
			g_libres = 512;
			g_libre = static_cast<u32>(puchi_ee_reserva(static_cast<int>(g_libres), DirFalta()));
		}
		g_libres--;
		const u32 n = g_libre++;
		g_casillas.emplace(virt, n);
		if(virt < TAM_RAM)
		{
			u32*& p = g_mapa[virt >> 12];
			if(p == g_nada)
			{
				p = new u32[1024];
				memcpy(p, g_nada, sizeof(g_nada));
			}
			p[(virt & 0xFFF) >> 2] = n;
		}
		return n;
	}

	bool g_sinSitio = false;
	static u32 g_ultimaRegion = 0;

	//---- Llamadas directas (v0.136.0) ----
	//
	//Una llamada por la tabla de funciones son unas 35 instrucciones de ARM solo para saber a dónde va: el tamaño de la tabla,
	//la función, su tipo, de qué módulo es. Dentro de un módulo, Safari salta directamente. Los Simpson: Hit & Run hace unas
	//90.000 por imagen. Cada región tiene una marca, que se quita a la vez que su función de la tabla: con ella a 0, la llamada
	//va por la tabla, donde estará la nueva o la de «no está»

#ifdef PUCHI_EE_COMPARA
	bool g_cuentaLlamadas = false;	//banco: cuántas van por la tabla (0) y cuántas directas (1)
	u32 g_llamadas[2] = {};
#endif
	struct Directa
	{
		u32 funcion;	//cuál es en el módulo
		u32* puesta;
	};
	//Las marcas no se sueltan nunca: puede quedar código en marcha que las mire
	static u32* MarcaNueva()
	{
		static std::vector<std::unique_ptr<u32[]>> trozos;
		static u32 quedan = 0;
		if(!quedan)
		{
			quedan = 4096;
			trozos.push_back(std::make_unique<u32[]>(quedan));
		}
		return &trozos.back()[--quedan];
	}

	void SueltaRegion(Region& r)
	{
		if(!r.casilla) return;
		*r.puesta = 0;
		puchi_ee_suelta(static_cast<int>(r.casilla), DirFalta());
		g_cambio = true;
		g_cambios++;
	}
	void PonRegion(Region& r)
	{
		puchi_ee_pon(static_cast<int>(r.casilla), static_cast<int>(r.id));
		*r.puesta = 1;
	}
	void OlvidaRegion(Region& r) { puchi_ee_olvida(static_cast<int>(r.id)); }
	void PideMemoria(int ms) { puchi_ee_recoge(ms); }
	static constexpr double ENTRE_LIMPIEZAS = 3000, ESPERA_MAX = 30000;
	static double g_hastaSitio = 0, g_cuantoEspera = ENTRE_LIMPIEZAS, g_limpiado = -1e9;
	bool SinSitioAhora() { return g_hastaSitio && emscripten_get_now() < g_hastaSitio; }
	void ReponSitio()
	{
		g_hastaSitio = 0;
		g_cuantoEspera = ENTRE_LIMPIEZAS;
	}
	bool HazSitio()
	{
		const double t = emscripten_get_now();
		if(SinSitioAhora()) return false;
		if(t - g_limpiado < ENTRE_LIMPIEZAS)
		{
			g_hastaSitio = g_limpiado + ENTRE_LIMPIEZAS;
			return false;
		}
		//Un buen rato sin que falte: como la primera vez
		if(t - g_limpiado > ESPERA_MAX * 2) ReponSitio();
		PideMemoria(g_cuantoEspera > ENTRE_LIMPIEZAS ? 400 : 150);
		g_limpiado = emscripten_get_now();
		g_medidas.sinSitio++;
		return true;
	}
	void SigueSinSitio()
	{
		g_medidas.sigueSinSitio++;
		g_hastaSitio = emscripten_get_now() + g_cuantoEspera;
		g_cuantoEspera = std::min(g_cuantoEspera * 2, ESPERA_MAX);
	}
	void ReiniciaTraductor()
	{
		puchi_ee_nada();
		g_cambio = true;
		g_cambios++;
	}
	u64 SumaRegion(const Region& r)
	{
		u64 h = 0xCBF29CE484222325ULL;
		for(const auto& [ini, fin] : r.tramos)
			for(u32 a = ini; a < fin; a += 4)
			{
				h = (h ^ Palabra(a)) * 0x9E3779B97F4A7C15ULL;
				h ^= h >> 29;
			}
		return h;
	}
	void SinCambios() { g_cambio = false; }

	//---- La región ----

	enum Final : u8
	{
		F_CAE,		//sigue en el bloque de detrás
		F_SALTA,	//siempre salta
		F_COND,
		F_LLAMA,	//JAL
		F_LLAMA_R,	//JALR
		F_DENTRO,	//JAL a una función en línea: sigue por ella
		F_DENTRO_R,	//JALR que siempre ha ido a la misma función, corta: si va a esa, sigue por ella en línea
		F_REGISTRO,	//JR
		F_CORTA,	//SYSCALL, VCALLMS
		F_SISTEMA,	//los mismos, siguiendo detrás
	};

	struct Nodo
	{
		u32 dir = 0;
		Bloque* b = nullptr;
		bool fuera = false;		//no se traduce: la región sale a su dirección
		s32 marco = 0;			//en qué función en línea está; 0, en ninguna
		Final fin = F_CAE;
		s32 cae = -1, salta = -1;
		std::vector<s32> casos;		//destinos conocidos de un JR
		u32 previsto = 0;		//a dónde ha ido siempre un JALR
		u32 parte = 0;			//solo estas instrucciones del bloque: lo demás lo hace el nodo de detrás (Parte)
		std::vector<s32> sig;		//todos los siguientes que están en la región
		std::vector<s32> ant;
		s32 orden = -1;			//en postorden inverso
		s32 idom = -1;
		std::vector<s32> hijos;		//encuentros que domina
		u32 llegadas = 0;		//caminos hacia delante
		bool cabecera = false, encuentro = false;
		Usos usos;			//de todo el bloque
		Conjunto vivos, usados;		//al entrar
		bool llama = false;
		//Bucle que empieza aquí
		Conjunto bToca, bUsa;
		bool bLlama = false;
		bool fija = false;	//su estado de entrada ya está decidido
		std::vector<std::unique_ptr<Estado>> llegan, vuelven;
		std::unique_ptr<Estado> entrada;
	};

	//Un microprograma de la VU0 en el hueco de un salto que siempre salta: `jr ra` con VCALLMS es como acaban las funciones
	//de matrices de algunos juegos (Gran Turismo 4). Antes, el bloque se quedaba en el intérprete y su excepción deshacía
	//todas las llamadas en marcha (v0.138.0)
	static bool MicroEnHueco(const Bloque& b)
	{
		if(!g_opciones.huecos || g_opciones.exacto || !(g_opciones.enSitio & 1) || b.salto < 0 || static_cast<u32>(b.salto) + 1 >= b.n) return false;
		const Ins& salto = b.ins[b.salto];
		const u32 hueco = b.ins[b.salto + 1].id;
		if(hueco != I_VCALLMS && hueco != I_VCALLMSR) return false;
		if(salto.id == I_JR || salto.id == I_J || (salto.id == I_BEQ && RS(salto.op) == RT(salto.op))) return true;
		//Un salto condicional: así calcula Jak and Daxter las luces de sus personajes, unas 2.000 veces por campo (v0.159.0)
		if(!(g_opciones.sueltas & 4)) return false;
		switch(salto.id)
		{
		case I_BEQ: case I_BNE: case I_BLEZ: case I_BGTZ: case I_BLTZ: case I_BGEZ: return true;
		default: return false;
		}
	}

	static bool Sirve(const Bloque& b)
	{
		if(b.tipo != T_NORMAL) return false;
		for(u32 i = 0; i < b.n; i++)
			switch(b.ins[i].id)
			{
			case I_TLBR: case I_TLBWI: case I_TLBWR: case I_ERET:
			case I_BLTZAL: case I_BGEZAL: case I_BLTZALL: case I_BGEZALL: return false;
			case I_BC1F: case I_BC1T: case I_BC1FL: case I_BC1TL:
				if((b.ins[i].op >> 18) & 7) return false;
				break;
			//Una interrupción pendiente se atiende en el `ei` (Cuerpo). Para comparar con Play!, que lo hace al acabar el
			//bloque, y en el hueco de un salto, el bloque se queda en el intérprete
			case I_EI:
				if(g_opciones.exacto || b.ins[i].hueco) return false;
				break;
			case I_SYSCALL:
				if(b.ins[i].hueco) return false;
				break;
			case I_VCALLMS: case I_VCALLMSR:
				if(b.ins[i].hueco && !MicroEnHueco(b)) return false;
				break;
			}
		//Un salto sin su hueco (otro salto detrás)
		if(b.salto >= 0 && static_cast<u32>(b.salto) + 1 >= b.n) return false;
		return true;
	}

#ifdef PUCHI_EE_COMPARA
	std::unordered_map<u32, u32> g_porque;	//para el banco: por qué se sale de la región ahí. 3, de Play! o espera; 4, instrucción que no se traduce; 5, región llena; 6, bucle con dos entradas
#endif
	struct Traduccion : Instrucciones
	{
		std::vector<Nodo> n;
		std::vector<s32> rpo;
		Codigo cuerpo;
		std::vector<u8> tipos;	//de las variables, después de los dos parámetros
		bool usaEstado = false;	//lee la dirección del estado: la saca del global al empezar
		u32 total = 0;
		int pasada = 1;
		bool porBloques = false;	//mira los ciclos al acabar cada bloque, como Play!
		const std::unordered_map<u32, Directa>* directas = nullptr;	//las funciones que van en el mismo módulo
		u32 pend = 0;		//ciclos sin restar todavía
		struct Marca { u8 tipo; s32 nodo; };	//0 if, 1 bloque, 2 bucle
		std::vector<Marca> pila;
		bool hayFallos = false;	//alguna salida por un acceso a memoria
		//Lo que guardan esas salidas (v0.135.0). Casi todas guardan casi lo mismo, así que comparten el código: cada
		//registro es un eslabón que lleva al siguiente, los que más se repiten van los últimos y cada salida entra por el
		//suyo. En la primera pasada se apunta qué guarda cada una; en la segunda, los eslabones ya están puestos
		//Cada registro, con el código que lo guarda como clave (con las variables numeradas siempre igual: el número de
		//verdad cambia de una pasada a otra) y dónde está su valor, para generarlo
		struct Suelto
		{
			std::string clave;
			u8 tipo = 0, r = 0, m = 0, vv = 0, vd = 0;
			u64 k = 0;
			u32 puesto = ~0u;	//el de su clave, de más a menos repetida
		};
		typedef std::vector<Suelto> Guardado;
		struct Eslabon
		{
			Suelto x;
			s32 sigue = -1;
			std::vector<std::pair<u32, s32>> antes;		//por el puesto; casi siempre, uno o dos
			s32 Busca(u32 puesto) const
			{
				for(auto& [q, k] : antes) if(q == puesto) return k;
				return -1;
			}
		};
		std::vector<Guardado> guardados;
		std::unordered_map<std::string, u32> puestos;
		std::vector<Eslabon> eslabones;		//cada uno, detrás del que le sigue

		//De más a menos repetido. Las claves se comparan una vez por región y no en cada salida (v0.216.0): en una con
		//cientos de accesos a memoria, ordenarlas en cada una era lo que más costaba de traducirla
		void Ordena(Guardado& g) const
		{
			for(auto& x : g)
				if(const auto i = puestos.find(x.clave); i != puestos.end()) x.puesto = i->second;
			std::sort(g.begin(), g.end(), [](const Suelto& a, const Suelto& b) {
				return a.puesto != b.puesto ? a.puesto < b.puesto : a.clave < b.clave;
			});
		}
		void PreparaEslabones()
		{
			puestos.clear();
			eslabones.clear();
			for(auto& g : guardados)
				for(auto& x : g) puestos[x.clave]++;	//de momento, cuántas veces
			std::vector<std::pair<const std::string, u32>*> v;
			v.reserve(puestos.size());
			for(auto& x : puestos) v.push_back(&x);
			std::sort(v.begin(), v.end(), [](const auto* a, const auto* b) {
				return a->second != b->second ? a->second > b->second : a->first < b->first;
			});
			for(size_t i = 0; i < v.size(); i++) v[i]->second = static_cast<u32>(i);
			eslabones.emplace_back();	//la raíz: ya está todo guardado
			for(auto& g : guardados)
			{
				Ordena(g);
				s32 k = 0;
				for(auto& x : g)
				{
					s32 sig = eslabones[k].Busca(x.puesto);
					if(sig < 0)
					{
						sig = static_cast<s32>(eslabones.size());
						eslabones[k].antes.push_back({x.puesto, sig});
						eslabones.emplace_back();
						eslabones.back().x = x;
						eslabones.back().sigue = k;
					}
					k = sig;
				}
			}
			guardados.clear();
		}
		//Los registros que faltan por guardar
		Guardado Sueltos()
		{
			Guardado g;
			Codigo suelto;
			Codigo* const antes = c;
			c = &suelto;
			fijas = true;
			const Estado e = s;
			auto apunta = [&](u8 tipo, u32 r) {
				if(suelto.b.empty()) return;
				Suelto x;
				x.clave.assign(suelto.b.begin(), suelto.b.end());
				x.tipo = tipo;
				x.r = static_cast<u8>(r);
				x.m = tipo == 0 ? e.g[r] : tipo == 1 ? e.f[r] : e.vm[r];
				if(tipo == 0) x.k = e.k[r];
				if(tipo == 2) { x.vv = e.vv[r]; x.vd = e.vd[r]; }
				g.push_back(std::move(x));
				suelto.b.clear();
			};
			for(u32 r = 1; r < NG; r++) { VuelcaG(r); apunta(0, r); }
			for(u32 r = 0; r < NF; r++) { VuelcaF(r); apunta(1, r); }
			for(u32 r = 1; r < NV; r++) { VuelcaV(r); apunta(2, r); }
			fijas = false;
			c = antes;
			return g;
		}
		void Guarda(const Suelto& x)
		{
			switch(x.tipo)
			{
			case 0: s.g[x.r] = x.m; s.k[x.r] = x.k; VuelcaG(x.r); break;
			case 1: s.f[x.r] = x.m; VuelcaF(x.r); break;
			case 2: s.vm[x.r] = x.m; s.vv[x.r] = x.vv; s.vd[x.r] = x.vd; VuelcaV(x.r); break;
			}
		}

		//---- Funciones en línea (v0.116.0) ----
		//
		//Llamar a una función cuesta dejar todos los registros en la memoria, pasar por la tabla y volver a leerlos: en
		//Los Simpson, más de cien mil veces por campo, la mitad a funciones de menos de 32 instrucciones. Las pequeñas se
		//traducen dentro de quien las llama, una copia por llamada, y la vuelta es un camino más de la región. Si se sale
		//a mitad, todo está como si se hubiera llamado: r31 lleva su dirección de vuelta

		struct Marco
		{
			s32 padre = -1;
			u32 funcion = 0, vuelta = 0, hondo = 0;
			bool cambiaRa = false;	//la vuelta se compara: la función guarda r31 y lo recupera
		};
		std::vector<Marco> marcos{Marco()};
		struct Funcion { bool sirve = false, cambiaRa = false; u32 n = 0; };
		std::unordered_map<u32, Funcion> funciones;
		u32 enLinea = 0;	//instrucciones de más, por las copias
		u32 maxTotal = g_opciones.maxInstrucciones, maxEnLinea = g_opciones.enLineaTotal;

		const Funcion& Mira(u32 dir)
		{
			auto [it, nueva] = funciones.try_emplace(dir);
			Funcion& f = it->second;
			if(!nueva) return f;
			std::vector<u32> cola{dir};
			for(size_t q = 0; q < cola.size(); q++)
			{
				const u32 d = cola[q];
				Bloque* b = (d & 3) || q >= 16 ? nullptr : PreparaBloque(d);
				if(!b || b->virt != d || !Sirve(*b) || (f.n += b->n) > g_opciones.enLinea) return f;
				for(u32 i = 0; i < b->n; i++)
				{
					Usos u;
					if(!EsSalto(static_cast<Id>(b->ins[i].id))) UsosDe(static_cast<Id>(b->ins[i].id), b->ins[i].op, u);
					if((u.toca.g >> 31) & 1) f.cambiaRa = true;
				}
				auto va = [&](u32 x) { if(std::find(cola.begin(), cola.end(), x) == cola.end()) cola.push_back(x); };
				const u32 sigue = d + b->n * 4;
				if(b->salto < 0)
				{
					if(g_usos[b->ins[b->n - 1].id] & CORTA) return f;
					va(sigue);
					continue;
				}
				const Ins& i = b->ins[b->salto];
				switch(i.id)
				{
				case I_J: va(Destino(I_J, i.op, d + b->salto * 4)); break;
				case I_JAL: case I_JALR: f.cambiaRa = true; va(sigue); break;
				case I_JR: if(RS(i.op) != 31) return f; break;
				default: va(Destino(static_cast<Id>(i.id), i.op, d + b->salto * 4)); va(sigue);
				}
			}
			f.sirve = true;
			return f;
		}
		//El marco de una llamada que va en línea, o 0
		s32 EnLinea(const Nodo& x, u32 destino, u32 vuelta)
		{
			if(!g_opciones.enLinea || !(x.b->usos || x.b->calor || x.b->region)) return 0;
			if(marcos[x.marco].hondo >= g_opciones.enLineaHondo || destino == n[0].dir) return 0;
			for(s32 m = x.marco; m > 0; m = marcos[m].padre) if(marcos[m].funcion == destino) return 0;
			const Funcion& f = Mira(destino);
			if(!f.sirve || enLinea + f.n > maxEnLinea) return 0;
			enLinea += f.n;
			Marco m;
			m.padre = x.marco;
			m.funcion = destino;
			m.vuelta = vuelta;
			m.hondo = marcos[x.marco].hondo + 1;
			m.cambiaRa = f.cambiaRa;
			marcos.push_back(m);
			return static_cast<s32>(marcos.size() - 1);
		}

		//---- Descubrir el código ----

		bool Descubre(Bloque& e)
		{
			std::unordered_map<u64, s32> num;
			std::vector<s32> cola;
			auto nodoEn = [&](u32 dir, s32 marco) {
				const u64 clave = (static_cast<u64>(marco) << 32) | dir;
				auto it = num.find(clave);
				if(it != num.end()) return it->second;
				const s32 k = static_cast<s32>(n.size());
				num.emplace(clave, k);
				n.emplace_back();
				n[k].dir = dir;
				n[k].marco = marco;
				cola.push_back(k);
				return k;
			};
			nodoEn(e.virt, 0);
			for(size_t q = 0; q < cola.size(); q++)
			{
				const s32 k = cola[q];
				const u32 dir = n[k].dir;
				const s32 marco = n[k].marco;
				auto nodo = [&](u32 d) { return nodoEn(d, marco); };
				Bloque* b = (dir & 3) ? nullptr : PreparaBloque(dir);
				if(b && g_opciones.parte) Comparte(*b);
				if(!b || b->virt != dir || !Sirve(*b) || (q && total + b->n > maxTotal + enLinea))
				{
					n[k].fuera = true;
#ifdef PUCHI_EE_COMPARA
					g_porque[dir] = !b ? 1 : b->virt != dir ? 2 : b->tipo != T_NORMAL ? 3 : !Sirve(*b) ? 4 : 5;
#endif
					continue;
				}
				total += b->n;
				n[k].b = b;
				const u32 sigue = dir + b->n * 4;
				if(b->salto < 0)
				{
					const u32 id = b->ins[b->n - 1].id;
					const u32 sitio = g_opciones.exacto ? 0 : g_opciones.enSitio;
					if((id == I_SYSCALL && (sitio & 2)) || ((id == I_VCALLMS || id == I_VCALLMSR) && (sitio & 1))) { n[k].fin = F_SISTEMA; const s32 x = nodo(sigue); n[k].cae = x; }
					else if(g_usos[id] & CORTA) n[k].fin = F_CORTA;
					else { n[k].fin = F_CAE; const s32 x = nodo(sigue); n[k].cae = x; }
					continue;
				}
				const Ins& i = b->ins[b->salto];
				const u32 pc = dir + b->salto * 4;
				switch(i.id)
				{
				case I_J: { n[k].fin = F_SALTA; const s32 x = nodo(Destino(I_J, i.op, pc)); n[k].salta = x; } break;
				case I_JAL:
				{
					const u32 destino = Destino(I_JAL, i.op, pc);
					if(const s32 m = EnLinea(n[k], destino, sigue)) { n[k].fin = F_DENTRO; const s32 x = nodoEn(destino, m); n[k].salta = x; }
					else { n[k].fin = F_LLAMA; const s32 x = nodo(sigue); n[k].cae = x; }
				}
				break;
				case I_JALR:
				{
					//Los métodos de los juegos en C++: casi todos los sitios llaman siempre a la misma función (v0.136.0)
					n[k].fin = F_LLAMA_R;
					if(g_opciones.directas && b->destinos.size() == 1 && RD(i.op) == 31 && ((b->destinos[0] ^ dir) & 0xE0000003) == 0)
					{
						n[k].previsto = b->destinos[0];
						if(const s32 m = EnLinea(n[k], n[k].previsto, sigue)) { n[k].fin = F_DENTRO_R; const s32 x = nodoEn(n[k].previsto, m); n[k].salta = x; }
					}
					const s32 x = nodo(sigue);
					n[k].cae = x;
				}
				break;
				case I_JR:
					if(marco && RS(i.op) == 31)
					{
						const s32 x = nodoEn(marcos[marco].vuelta, marcos[marco].padre);
						if(!marcos[marco].cambiaRa) { n[k].fin = F_SALTA; n[k].salta = x; }
						else { n[k].fin = F_REGISTRO; n[k].casos.push_back(x); }
						break;
					}
					n[k].fin = F_REGISTRO;
					for(size_t d = 0; d < b->destinos.size(); d++)
						if(((b->destinos[d] ^ dir) & 0xE0000000) == 0) { const s32 x = nodo(b->destinos[d]); n[k].casos.push_back(x); }
					break;
				default:
				{
					const bool siempre = ((i.id == I_BEQ || i.id == I_BEQL || i.id == I_BGEZ || i.id == I_BGEZL || i.id == I_BLEZ || i.id == I_BLEZL) && RS(i.op) == (i.id == I_BEQ || i.id == I_BEQL ? RT(i.op) : 0)) || i.id == I_BC2F || i.id == I_BC2FL;
					n[k].fin = siempre ? F_SALTA : F_COND;
					const s32 x = nodo(Destino(static_cast<Id>(i.id), i.op, pc));
					n[k].salta = x;
					if(!siempre) { const s32 y = nodo(sigue); n[k].cae = y; }
				}
				}
			}
			if(n[0].fuera) return false;
			if(g_opciones.parte) Parte();
			return true;
		}

		//---- Bucles con dos entradas (v0.138.0) ----
		//
		//Un bloque va desde su dirección hasta el primer salto. Los compiladores de la época copian la primera instrucción del
		//bucle en el hueco del salto que vuelve, así que se vuelve a la segunda: el bloque de antes del bucle y el del principio
		//del bucle acaban en el mismo sitio, y al bucle se entraba por los dos. Uno de los caminos salía de la región en cada
		//vuelta. Ahora el primero acaba donde empieza el segundo

		//Lo que se ha visto de las mismas instrucciones en los bloques que empiezan antes y acaban en el mismo sitio: a qué
		//memoria van, a dónde saltan y si se ha pasado por ahí. Todos esos caminos van a pasar por este
		static void Comparte(Bloque& b)
		{
			if(b.tipo != T_NORMAL || b.ini < 8 || b.ini >= TAM_RAM) return;
			for(u32 a = b.ini - 4; a >= 4 && a + 64 * 4 >= b.ini; a -= 4)
			{
				const Id id = Decodifica(Palabra(a));
				if(EsSalto(id) || (g_usos[id] & CORTA)) break;
				const Bloque* x = BuscaBloque(a);
				if(!x || x->tipo != T_NORMAL || x->Fin() != b.Fin() || b.virt - x->virt != b.ini - a) continue;
				const u32 desde = (b.ini - a) / 4;
				for(u32 i = 0; i < b.n; i++) b.ins[i].visto |= x->ins[desde + i].visto;
				for(u32 d : x->destinos)
					if(b.destinos.size() < CASOS_MAX && std::find(b.destinos.begin(), b.destinos.end(), d) == b.destinos.end()) b.destinos.push_back(d);
				if(!b.calor && Pisado(*x)) b.calor = 1;
			}
		}
		void Parte()
		{
			std::vector<std::pair<u64, s32>> v;
			for(size_t k = 0; k < n.size(); k++)
				if(!n[k].fuera) v.push_back({(static_cast<u64>(n[k].marco) << 32) | n[k].dir, static_cast<s32>(k)});
			std::sort(v.begin(), v.end());
			for(size_t i = 0; i + 1 < v.size(); i++)
			{
				Nodo& x = n[v[i].second];
				const Nodo& y = n[v[i + 1].second];
				const Bloque& b = *x.b;
				if(x.marco != y.marco || y.dir - x.dir > (b.salto >= 0 ? static_cast<u32>(b.salto) : b.n - 1) * 4 || y.dir + y.b->n * 4 != x.dir + b.n * 4) continue;
				x.parte = (y.dir - x.dir) / 4;
				total -= b.n - x.parte;
				x.fin = F_CAE;
				x.salta = -1;
				x.cae = v[i + 1].second;
				x.casos.clear();
				x.previsto = 0;
			}
		}
		//Los demás: otra copia del bloque para ese camino, y así hasta que al bucle se entre por un solo sitio
		u32 copiadas = 0;
		s32 Copiado(s32 k)
		{
			const u32 cuantas = n[k].parte ? n[k].parte : n[k].b->n;
			if(!g_opciones.parte || copiadas + cuantas > g_opciones.parte || total + cuantas > maxTotal + enLinea) return Salida(k);
			copiadas += cuantas;
			total += cuantas;
			Nodo x;
			x.dir = n[k].dir;
			x.b = n[k].b;
			x.marco = n[k].marco;
			x.fin = n[k].fin;
			x.cae = n[k].cae;
			x.salta = n[k].salta;
			x.casos = n[k].casos;
			x.previsto = n[k].previsto;
			x.parte = n[k].parte;
			n.push_back(std::move(x));
			return static_cast<s32>(n.size() - 1);
		}

		//---- Orden, dominadores y bucles ----

		void Siguientes(Nodo& x)
		{
			x.sig.clear();
			auto pon = [&](s32& k) {
				if(k < 0 || n[k].fuera) return;
				if(std::find(x.sig.begin(), x.sig.end(), k) == x.sig.end()) x.sig.push_back(k);
			};
			pon(x.salta);
			pon(x.cae);
			for(s32& k : x.casos) pon(k);
		}
		bool Domina(s32 a, s32 b) const
		{
			while(n[b].orden > n[a].orden) b = n[b].idom;
			return a == b;
		}
		//Deja de seguir dentro de la región por un camino: se sale a la dirección
		s32 Salida(s32 k)
		{
			n.emplace_back();
			n.back().dir = n[k].dir;
			n.back().fuera = true;
#ifdef PUCHI_EE_COMPARA
			g_porque[n[k].dir] = 6;
#endif
			return static_cast<s32>(n.size() - 1);
		}
		void Ordena()
		{
			for(;;)
			{
				for(auto& x : n)
				{
					x.orden = -1;
					x.idom = -1;
					x.ant.clear();
					x.hijos.clear();
					x.llegadas = 0;
					x.cabecera = x.encuentro = false;
				}
				for(auto& x : n) if(x.b) Siguientes(x);
				//Postorden, sin recursión
				rpo.clear();
				std::vector<std::pair<s32, u32>> p{{0, 0}};
				std::vector<u8> visto(n.size());
				visto[0] = 1;
				while(!p.empty())
				{
					auto& [k, i] = p.back();
					if(i < n[k].sig.size())
					{
						const s32 s = n[k].sig[i++];
						if(!visto[s]) { visto[s] = 1; p.push_back({s, 0}); }
					}
					else { rpo.push_back(k); p.pop_back(); }
				}
				std::reverse(rpo.begin(), rpo.end());
				for(size_t i = 0; i < rpo.size(); i++) n[rpo[i]].orden = static_cast<s32>(i);
				for(s32 k : rpo)
					for(s32 s : n[k].sig) n[s].ant.push_back(k);
				n[0].idom = 0;
				bool cambia = true;
				while(cambia)
				{
					cambia = false;
					for(size_t i = 1; i < rpo.size(); i++)
					{
						Nodo& x = n[rpo[i]];
						s32 d = -1;
						for(s32 a : x.ant)
						{
							if(n[a].idom < 0) continue;
							if(d < 0) { d = a; continue; }
							s32 u = a, v = d;
							while(u != v)
							{
								while(n[u].orden > n[v].orden) u = n[u].idom;
								while(n[v].orden > n[u].orden) v = n[v].idom;
							}
							d = u;
						}
						if(d != x.idom) { x.idom = d; cambia = true; }
					}
				}
				//Caminos hacia atrás a un sitio que no los domina (dos entradas en un bucle)
				bool raro = false;
				for(size_t i = 0; i < rpo.size() && !raro; i++)
				{
					const s32 k = rpo[i];
					for(s32 s : n[k].sig)
						if(n[s].orden <= n[k].orden && !Domina(s, k))
						{
							const s32 f = Copiado(s);
							Nodo& x = n[k];
							if(x.salta == s) x.salta = f;
							if(x.cae == s) x.cae = f;
							for(s32& c : x.casos) if(c == s) c = f;
							raro = true;
							break;
						}
				}
				if(!raro) break;
			}
			for(s32 k : rpo)
				for(s32 s : n[k].sig)
				{
					if(n[s].orden <= n[k].orden) n[s].cabecera = true;
					else n[s].llegadas++;
				}
			//Un mismo salto que llega dos veces por caminos distintos (los dos lados de una condición) cuenta como dos
			for(s32 k : rpo)
			{
				Nodo& x = n[k];
				std::vector<s32> todos;
				if(x.salta >= 0) todos.push_back(x.salta);
				if(x.cae >= 0) todos.push_back(x.cae);
				for(s32 c : x.casos) todos.push_back(c);
				std::sort(todos.begin(), todos.end());
				for(size_t i = 1; i < todos.size(); i++)
					if(todos[i] == todos[i - 1] && !n[todos[i]].fuera && n[todos[i]].orden > x.orden) n[todos[i]].llegadas++;
			}
			for(size_t i = 1; i < rpo.size(); i++)
			{
				Nodo& x = n[rpo[i]];
				x.encuentro = x.llegadas >= 2;
				if(x.encuentro) n[x.idom].hijos.push_back(rpo[i]);
			}
		}

		//---- Qué registros hacen falta ----

		void Resume()
		{
			for(s32 k : rpo)
			{
				Nodo& x = n[k];
				Bloque& b = *x.b;
				x.usos = Usos();
				x.llama = x.fin == F_LLAMA || x.fin == F_LLAMA_R || x.fin == F_DENTRO_R || x.fin == F_SISTEMA || (!x.parte && MicroEnHueco(b));
				for(s32 i = static_cast<s32>(x.parte ? x.parte : b.n) - 1; i >= 0; i--)
				{
					Usos u;
					const Id id = static_cast<Id>(b.ins[i].id);
					if(EsSalto(id))
					{
						const u32 f = g_usos[id];
						if(f & LRS) u.lee.g |= 1ULL << RS(b.ins[i].op);
						if(f & LRT) u.lee.g |= 1ULL << RT(b.ins[i].op);
						if(id == I_BC1F || id == I_BC1T || id == I_BC1FL || id == I_BC1TL) u.lee.g |= 1ULL << G_CC;
						if(f & ERA) { u.mata.g |= 1ULL << 31; u.toca.g |= 1ULL << 31; }
						if(f & ERD) { u.mata.g |= 1ULL << RD(b.ins[i].op); u.toca.g |= 1ULL << RD(b.ins[i].op); }
					}
					else UsosDe(id, b.ins[i].op, u);
					//El hueco de un salto probable no siempre se hace
					if(b.ins[i].hueco && (g_usos[b.ins[b.salto].id] & PROBABLE)) u.mata = Conjunto();
					x.usos.lee.Quita(u.mata);
					x.usos.lee.Une(u.lee);
					x.usos.mata.Une(u.mata);
					x.usos.toca.Une(u.toca);
				}
			}
			Conjunto todo;
			todo.Todo();
			for(auto& x : n) { x.vivos = Conjunto(); x.usados = Conjunto(); }
			bool cambia = true;
			while(cambia)
			{
				cambia = false;
				for(size_t i = rpo.size(); i-- > 0;)
				{
					Nodo& x = n[rpo[i]];
					Conjunto v, u;
					bool sale = x.llama || x.fin == F_REGISTRO || x.fin == F_CORTA || x.cabecera;
					for(s32 s : {x.salta, x.cae})
						if(s >= 0)
						{
							if(n[s].fuera) sale = true;
							else { v.Une(n[s].vivos); if(!x.llama) u.Une(n[s].usados); }
						}
					for(s32 s : x.casos) if(!n[s].fuera) u.Une(n[s].usados);
					if(sale || porBloques) v = todo;
					v.Quita(x.usos.mata);
					v.Une(x.usos.lee);
					u.Quita(x.usos.mata);
					u.Une(x.usos.lee);
					if(x.cabecera) v = todo;
					if(!(v == x.vivos) || !(u == x.usados)) { x.vivos = v; x.usados = u; cambia = true; }
				}
			}
			//Lo que pasa dentro de cada bucle
			for(s32 k : rpo)
			{
				Nodo& h = n[k];
				if(!h.cabecera) continue;
				std::vector<u8> dentro(n.size());
				std::vector<s32> p;
				dentro[k] = 1;
				for(s32 a : h.ant)
					if(n[a].orden >= h.orden && !dentro[a]) { dentro[a] = 1; p.push_back(a); }
				while(!p.empty())
				{
					const s32 x = p.back();
					p.pop_back();
					for(s32 a : n[x].ant) if(!dentro[a]) { dentro[a] = 1; p.push_back(a); }
				}
				h.bToca = h.bUsa = Conjunto();
				h.bLlama = false;
				for(size_t i = 0; i < n.size(); i++)
					if(dentro[i])
					{
						h.bToca.Une(n[i].usos.toca);
						h.bUsa.Une(n[i].usos.lee);
						h.bLlama |= n[i].llama;
					}
			}
		}

		//---- Estado al entrar en un encuentro o en un bucle ----

		static bool ConstanteComun(const std::vector<Estado*>& e, u32 r)
		{
			for(auto* x : e) if(!(x->g[r] & gK) || x->k[r] != e[0]->k[r]) return false;
			return true;
		}
		//Qué valores tienen ya en común varios caminos, y si no tienen ninguno, el que conviene
		void Fusiona(const std::vector<Estado*>& e, const Conjunto& vivos, const Conjunto& usados, Estado& d)
		{
			d.EnMemoria();
			for(u32 r = 1; r < NG; r++)
			{
				if(!((vivos.g >> r) & 1)) continue;
				u8 a = 0xFF, p = 0xFF, alguno = 0;
				for(auto* x : e)
				{
					u8 m = x->g[r], q = m;
					if(m & gK) q |= gL | (EsExt(x->k[r]) ? gW | gP : 0);
					if(m & gW) q |= gL;
					a &= m;
					p &= q;
					alguno |= m;
				}
				if((a & gK) && !ConstanteComun(e, r)) a &= ~gK;
				if(!(a & (gM | gL | gW | gV | gK)))
				{
					const bool h = a & gH;
					if(r == G_CC) a = ((usados.g >> r) & 1) ? gW : gM;
					else if(p & gW) a = gW | gP;
					else if(p & gL) a = gL;
					else if((usados.g >> r) & 1) a = (alguno & gV) && !(alguno & (gL | gW)) && !EsHiLo(r) ? gV : gL;
					else a = gM;
					if(h) a |= gH;
				}
				if(!(a & gV)) a |= gH;
				if(r == G_CC) a &= ~gP;
				d.g[r] = a;
				if(a & gK) d.k[r] = e[0]->k[r];
			}
			for(u32 r = 1; r < 32; r++)
			{
				bool igual = e[0]->q[r] != 0;
				for(auto* x : e) igual &= x->q[r] == e[0]->q[r] && x->qd[r] == e[0]->qd[r];
				if(igual) { d.q[r] = e[0]->q[r]; d.qd[r] = e[0]->qd[r]; }
			}
			for(u32 r = 0; r < NF; r++)
			{
				if(!((vivos.f >> r) & 1)) continue;
				u8 a = 0xFF, alguno = 0;
				for(auto* x : e) { a &= x->f[r]; alguno |= x->f[r]; }
				if(exacto && (a & (fM | fR | fD)) == fD && (alguno & (fM | fR))) a = fR;
				if(!(a & (fM | fR | fD))) a = ((usados.f >> r) & 1) ? ((alguno & fD) && !exacto ? fD : fR) : fM;
				d.f[r] = a & (fM | fR | fD);
			}
			for(u32 r = 1; r < NV; r++)
			{
				const u32 v = vivos.V(r);
				if(!v) continue;
				u8 am = 15, av = 15, ad = 15, od = 0;
				for(auto* x : e) { am &= x->vm[r]; av &= x->vv[r]; ad &= x->vd[r]; od |= x->vd[r]; }
				const u32 falta = v & ~(am | av | ad), usa = usados.V(r);
				if(exacto)
				{
					u8 raw = 0;
					for(auto* x : e) raw |= (x->vm[r] | x->vv[r]) & x->vd[r];
					raw &= ad & ~(am | av);
					ad &= ~raw;
					av |= raw;
					od = 0;
				}
				ad |= falta & usa & od;
				av |= falta & usa & ~od;
				am |= falta & ~usa;
				d.vm[r] = static_cast<u8>(am | (15 & ~v));
				d.vv[r] = av;
				d.vd[r] = ad;
			}
		}
		void EstadoDeEntrada(s32 k, bool final)
		{
			Nodo& x = n[k];
			if(x.fija) return;
			auto d = std::make_unique<Estado>();
			std::vector<Estado*> e, b;
			for(auto& p : x.llegan) e.push_back(p.get());
			for(auto& p : x.vuelven) b.push_back(p.get());
			if(!x.cabecera) Fusiona(e, x.vivos, x.usados, *d);
			else if(x.bLlama || e.empty()) d->EnMemoria();
			else
			{
				Conjunto usa = x.usados;
				usa.Une(x.bUsa);
				Fusiona(e, x.vivos, usa, *d);
				for(u32 r = 1; r < 32; r++) if((x.bToca.g >> r) & 1) d->q[r] = 0;
				for(u32 r = 1; r < NG; r++)
				{
					u8& m = d->g[r];
					const bool toca = (x.bToca.g >> r) & 1, usa1 = (x.bUsa.g >> r) & 1;
					if(!toca)
					{
						//No cambia en el bucle: si se usa, cargado antes de empezar
						if(usa1 && !(m & (gL | gW | gV | gK | gP)))
						{
							bool v = false;
							for(auto* p : b) v |= (p->g[r] & gV) && !(p->g[r] & (gL | gW | gP));
							m |= r == G_CC ? gW : !final ? 0 : v && !EsHiLo(r) ? gV : UsoCorto(x, r) ? gP : gL;
						}
						continue;
					}
					if(m & gK)
					{
						m &= ~gK;
						if(!(m & (gL | gW | gV)) || EsHiLo(r)) m |= EsExt(d->k[r]) ? gW | gP : gL;
					}
					m &= ~(gM | gP);
					if(r == G_CC) { m = gW | gH; continue; }
					if(final && !b.empty())
					{
						u8 a = 0xFF, o = 0;
						for(auto* p : b) { u8 q = p->g[r]; if((q & gK) && EsExt(p->k[r])) q |= gW; a &= q; o |= q; }
						bool fw = true;
						for(auto* p : e) fw &= (p->g[r] & gW) || ((p->g[r] & gK) && EsExt(p->k[r]));
						if((a & gW) && fw) m = gW | gP | gH;
						else if((o & gV) && !(a & (gL | gW | gM)) && !EsHiLo(r)) m = gV;
						else m = gL | gH;
					}
					else if(m & gW) m = gW | gP | gH;
					else if((m & gV) && !EsHiLo(r)) m = gV;
					else m = gL | gH;
				}
				for(u32 r = 0; r < NF; r++)
				{
					u8& m = d->f[r];
					const bool toca = (x.bToca.f >> r) & 1, usa1 = (x.bUsa.f >> r) & 1;
					u8 o = 0;
					for(auto* p : b) o |= p->f[r];
					//Pasar a doble precisión acota los números fuera de rango (enteros guardados ahí). Comparando, solo si ya
					//lo están en todos los caminos
					bool ya = true;
					for(auto* p : e) ya &= (p->f[r] & (fM | fR | fD)) == fD;
					if(exacto && toca) { m = ya && (m & fD) ? fD : fR; continue; }
					if(exacto) { if(usa1 && m == fM) m |= fR; continue; }
					if(!toca) { if(usa1 && m == fM) m |= (o & fD) || !final ? fD : fR; }
					else m = (m & fD) || (o & fD) ? fD : fR;
				}
				for(u32 r = 1; r < NV; r++)
				{
					const u32 toca = x.bToca.V(r), usa1 = x.bUsa.V(r);
					if(!(toca | usa1)) continue;
					u8 od = 0;
					for(auto* p : b) od |= p->vd[r];
					//Los que no cambian y se usan, cargados antes; los que cambian, solo en variables
					const u32 pone = (usa1 & ~toca & ~(d->vv[r] | d->vd[r])) | toca;
					u32 enD = final ? (od | d->vd[r]) & pone : pone;
					if(exacto) for(auto* p : e) enD &= p->vd[r] & ~(p->vv[r] | p->vm[r]);
					d->vm[r] &= ~toca;
					d->vv[r] = static_cast<u8>((d->vv[r] & ~toca) | (pone & ~enD));
					d->vd[r] = static_cast<u8>((d->vd[r] & ~toca) | enD);
				}
			}
			x.entrada = std::move(d);
		}
		//Si en el bucle solo se usan los 32 bits bajos (direcciones y sumas)
		bool UsoCorto(const Nodo& x, u32 r) const
		{
			for(auto& p : x.vuelven) if(!(p->g[r] & gP) || (p->g[r] & gL)) return false;
			return !x.vuelven.empty();
		}

		//---- Salir de la región ----

		void RestaCiclos()
		{
			if(!pend) return;
			c->Lee(vCiclos);
			c->I(pend);
			c->O(W_RESTA);
			c->Pon(vCiclos);
			pend = 0;
		}
		template <typename Fn>
		void Sale(Fn&& dir)
		{
			VuelcaTodo();
			RestaCiclos();
			c->Lee(vCiclos);
			c->O(W_EXT_U);
			c->L(32);
			c->O(W_SHL64);
			dir();
			c->O(W_O64);
			c->O(W_VUELVE);
		}
		void SaleA(u32 dir) { Sale([&]() { c->L(dir); }); }
		void SaleVar(u32 v) { Sale([&]() { c->Lee(v); c->O(W_EXT_U); }); }

		//---- Caminos ----

		u32 Prof(u8 tipo, s32 nodo) const
		{
			for(size_t i = pila.size(); i-- > 0;)
				if(pila[i].tipo == tipo && pila[i].nodo == nodo) return static_cast<u32>(pila.size() - 1 - i);
			return ~0u;
		}
		void Si() { c->O(W_SI, 0x40); pila.push_back({0, -1}); }
		void Fin() { c->O(W_FIN); pila.pop_back(); }

		struct Copia
		{
			Traduccion& t;
			std::unique_ptr<Estado> s;
			u32 pend;
			s32 saK;
			explicit Copia(Traduccion& x) : t(x), s(std::make_unique<Estado>(x.s)), pend(x.pend), saK(x.saK) {}
			void Vuelve() { t.s = *s; t.pend = pend; t.saK = saK; }
		};

		//Con los ciclos acabados y los registros en su sitio: la consola avanza y, si se puede seguir en la misma instrucción,
		//los vuelve a leer como los tiene `d` y salta a `etiqueta` (v0.116.0)
		template <typename Fn>
		void OtraPorcion(u32 etiqueta, const Estado& d, const Conjunto& vivos, Fn&& dir)
		{
			if(!g_opciones.porciones) return;
			VuelcaTodo();
			RestaCiclos();
			c->Lee(vCiclos);
			dir();
			Llama(A_PORCION);
			c->PonYLee(vCiclos);
			c->I(0);
			c->O(W_GT_S);
			c->CasiSiempre();
			Si();
			{
				Copia copia(*this);
				OlvidaTodo();
				Convierte(d, vivos);
				c->O(W_BR, etiqueta + 1);
				copia.Vuelve();
			}
			Fin();
		}
		//Sale si se han acabado los ciclos, como Play! al acabar cada bloque (solo para comparar con Play!)
		template <typename Fn, typename Dir>
		void MiraCiclos(Fn&& sale, Dir&& dir)
		{
			Conjunto todos;
			todos.Todo();
			RestaCiclos();
			c->Lee(vCiclos);
			c->I(0);
			c->O(W_LE_S);
			c->CasiNunca();
			Si();
			Copia copia(*this);
			OtraPorcion(0, *copia.s, todos, dir);
			sale();
			copia.Vuelve();
			Fin();
		}

		//Con `seguro`, vuelve a la cabecera sin mirar los ciclos: ya se sabe que quedan
		void Arista(s32 de, s32 a, bool seguro = false)
		{
			Nodo& x = n[a];
			if(x.fuera) { SaleA(x.dir); return; }
			const bool atras = x.orden <= n[de].orden;
			if(porBloques && !n[de].parte) MiraCiclos([&]() { SaleA(x.dir); }, [&]() { c->I(x.dir); });
			if(!atras && !x.encuentro && !x.cabecera) { Arbol(a); return; }
			RestaCiclos();
			if(pasada == 1)
			{
				(atras ? x.vuelven : x.llegan).push_back(std::make_unique<Estado>(s));
				if(!atras && !x.encuentro)
				{
					EstadoDeEntrada(a, false);
					s = *x.entrada;
					saK = -1;
					Arbol(a);
				}
				else c->O(W_BR, Prof(atras ? 2 : 1, a));
				return;
			}
			Convierte(*x.entrada, x.vivos);
			if(atras)
			{
				if(porBloques || seguro) { c->O(W_BR, Prof(2, a)); return; }
				c->Lee(vCiclos);
				c->I(0);
				c->O(W_GT_S);
				c->CasiSiempre();
				c->O(W_BR_SI, Prof(2, a));
				s = *x.entrada;
				OtraPorcion(Prof(2, a), *x.entrada, x.vivos, [&]() { c->I(x.dir); });
				SaleA(x.dir);
			}
			else if(x.encuentro) c->O(W_BR, Prof(1, a));
			else
			{
				s = *x.entrada;
				saK = -1;
				Arbol(a);
			}
		}

		void Arbol(s32 k)
		{
			Nodo& x = n[k];
			std::vector<s32> ys = x.hijos;
			std::sort(ys.begin(), ys.end(), [&](s32 a, s32 b) { return n[a].orden > n[b].orden; });
			if(x.cabecera)
			{
				c->O(W_BUCLE, 0x40);
				pila.push_back({2, k});
			}
			for(s32 y : ys)
			{
				c->O(W_BLOQUE, 0x40);
				pila.push_back({1, y});
			}
			Cuerpo(k);
			for(size_t i = ys.size(); i-- > 0;)
			{
				Fin();
				Nodo& y = n[ys[i]];
				if(pasada == 1) EstadoDeEntrada(ys[i], false);
				s = *y.entrada;
				pend = 0;
				saK = -1;
				Arbol(ys[i]);
			}
			if(x.cabecera) Fin();
		}

		//---- Un bloque y su salto ----

		void Condicion(const Ins& i)
		{
			const u32 rs = RS(i.op), rt = RT(i.op);
			u8 op32 = 0, op64 = 0;
			switch(i.id)
			{
			case I_BEQ: case I_BEQL: case I_BNE: case I_BNEL:
			{
				const bool igual = i.id == I_BEQ || i.id == I_BEQL;
				if(rs == 0 || rt == 0)
				{
					const u32 r = rs ? rs : rt;
					if(EsW(r)) { LeeW(r); if(igual) c->O(W_EQZ); }
					else { LeeL(r); c->O(W_EQZ64); if(!igual) c->O(W_EQZ); }
				}
				else if(EsW(rs) && EsW(rt)) { LeeW(rs); LeeW(rt); c->O(igual ? W_EQ : W_NE); }
				else { LeeL(rs); LeeL(rt); c->O(igual ? W_EQ64 : W_NE64); }
			}
			return;
			case I_BLEZ: case I_BLEZL: op32 = W_LE_S; op64 = W_LE_S64; break;
			case I_BGTZ: case I_BGTZL: op32 = W_GT_S; op64 = W_GT_S64; break;
			case I_BLTZ: case I_BLTZL: op32 = W_LT_S; op64 = W_LT_S64; break;
			case I_BGEZ: case I_BGEZL: op32 = W_GE_S; op64 = W_GE_S64; break;
			case I_BC1T: case I_BC1TL: LeeCC(); return;
			case I_BC1F: case I_BC1FL: LeeCC(); c->O(W_EQZ); return;
			case I_BC0T: CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nCOP0)) + CCOP_SCU::CPCOND0 * 4); return;
			case I_BC0F: case I_BC0FL: CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nCOP0)) + CCOP_SCU::CPCOND0 * 4); c->O(W_EQZ); return;
			default: c->I(0); return; //BC2T: nunca
			}
			if(EsW(rs)) { LeeW(rs); c->I(0); c->O(op32); }
			else { LeeL(rs); c->L(0); c->O(op64); }
		}
		const Bloque* BloqueDe(s32 k) const
		{
			const u32 f = DirCodigo(n[k].dir);
			return n[k].b ? n[k].b : f < TAM_CODIGO && !(f & 3) ? BuscaBloque(f) : nullptr;
		}
		bool SeHaPisado(s32 k) const
		{
			const Bloque* b = BloqueDe(k);
			return b && Pisado(*b);
		}
		void MarcaPisado(s32 k)
		{
			const Bloque* b = BloqueDe(k);
			if(!b || !g_pistas) return;
			const u32 dir = static_cast<u32>(reinterpret_cast<uintptr_t>(g_pisado + SitioPisado(b->ini)));
			c->I(Codigo::Alta(dir));
			c->I(1);
			c->M(W_E8, Codigo::Baja(dir));
		}
		void Hueco(const Bloque& b, u32 dir)
		{
			const u32 h = static_cast<u32>(b.salto) + 1;
			//La cuenta lleva ya el bloque entero, y el salto se vuelve a hacer
			pcFallo = dir + h * 4 - 4;
			cuentaFallo = static_cast<u32>(b.salto) - b.n;
			Instruccion(b.ins[h], dir + h * 4);
		}
		//Con el bloque ya contado
		template <typename Fn>
		void HuecoMicro(const Bloque& b, u32 dir, Fn&& destino)
		{
			const u32 h = static_cast<u32>(b.salto) + 1;
			VuelcaTodo();
			RestaCiclos();
			c->I(b.ins[h].id);
			c->I(b.ins[h].op);
			c->I(dir + h * 4);
			destino();
			c->Lee(vCiclos);
			Llama(A_HUECO);
			c->PonYLee(vCiclos);
			OlvidaTodo();
			saK = -1;
			c->I(0);
			c->O(W_LE_S);
			c->CasiNunca();
			Si();
			Copia copia(*this);
			Sale([&]() { CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nPC))); c->O(W_EXT_U); });
			copia.Vuelve();
			Fin();
		}
		//Los casos de un salto por registro, ordenados si son muchos: se parte por la mitad hasta quedarse con cuatro
		void Casos(s32 k, u32 t, const std::vector<s32>& casos, size_t desde, size_t hasta)
		{
			if(hasta - desde > 4)
			{
				const size_t mitad = (desde + hasta) / 2;
				c->Lee(t);
				c->I(n[casos[mitad]].dir);
				c->O(W_LT_U);
				Si();
				{
					Copia copia(*this);
					Casos(k, t, casos, desde, mitad);
					copia.Vuelve();
				}
				Fin();
				desde = mitad;
				Casos(k, t, casos, desde, hasta);
				return;
			}
			for(size_t i = desde; i < hasta; i++)
			{
				c->Lee(t);
				c->I(n[casos[i]].dir);
				c->O(W_EQ);
				Si();
				Copia copia(*this);
				Arista(k, casos[i]);
				copia.Vuelve();
				Fin();
			}
		}
		//Llama a la función de la casilla que está en la pila y sigue en `vuelta`, si vuelve ahí. Si va en este mismo módulo,
		//la llamada es directa mientras valga
		template <typename Fn>
		void Llamada(s32 k, u32 vuelta, Fn&& destino, Fn&& casilla, const Directa* directa = nullptr, u32 previsto = 0)
		{
			VuelcaTodo();
			OlvidaTodo();
			RestaCiclos();
			saK = -1;
			if(porBloques) MiraCiclos([&]() { Sale([&]() { destino(); c->O(W_EXT_U); }); }, destino);
			//Muchas llamadas una dentro de otra: se sale, y el bucle de fuera sigue por la función
			c->Lee(vHondo);
			c->I(g_opciones.hondo);
			c->O(W_GE_U);
			c->CasiNunca();
			Si();
			{
				Copia copia(*this);
				Sale([&]() { destino(); c->O(W_EXT_U); });
				copia.Vuelve();
			}
			Fin();
			const u32 r = Var(C_VUELTA, 0), pc = Var(C_PC, 0);
#ifdef PUCHI_EE_COMPARA
			if(g_cuentaLlamadas)
			{
				const u32 d = Puntero(&g_llamadas[directa ? 1 : 0]);
				c->I(d); c->I(d); c->M(W_L32, 0); c->I(1); c->O(W_SUMA); c->M(W_E32, 0);
			}
#endif
			auto parametros = [&]() {
				c->Lee(vCiclos);
				c->Lee(vHondo);
				c->I(1);
				c->O(W_SUMA);
			};
			if(directa)
			{
				c->I(Codigo::Alta(Puntero(directa->puesta)));
				c->M(W_L32, Codigo::Baja(Puntero(directa->puesta)));
				if(previsto)
				{
					destino();
					c->I(previsto);
					c->O(W_EQ);
					c->O(W_Y);
				}
				c->CasiSiempre();
				c->O(W_SI, I64);
				parametros();
				c->O(W_LLAMA);
				c->U(AYUDAS + directa->funcion);
				c->O(W_SINO);
			}
			parametros();
			casilla();
			c->O(W_LLAMA_IND, 0);
			c->U(0);
			if(directa) c->O(W_FIN);
			c->PonYLee(r);
			c->L(32);
			c->O(W_SHR_U64);
			c->O(W_BAJA);
			c->Pon(vCiclos);
			c->Lee(r);
			c->O(W_BAJA);
			c->PonYLee(pc);
			c->I(vuelta);
			c->O(W_NE);
			c->Lee(vCiclos);
			c->I(0);
			c->O(W_LE_S);
			c->O(W_O);
			c->CasiNunca();
			Si();
			if(g_opciones.porciones)
			{
				c->O(W_BLOQUE, 0x40);
				c->Lee(pc);
				c->I(vuelta);
				c->O(W_EQ);
				c->O(W_BR_SI, 0);
				//No ha vuelto: la función no está traducida, o ha seguido por código de fuera de su región. Se sigue desde aquí
				//dentro hasta que vuelva, en lugar de deshacer todas las llamadas
				c->Lee(vCiclos);
				destino();
				c->Lee(pc);
				c->Lee(pc);
				c->I(1);
				c->O(W_EQ);
				c->O(W_ELIGE);
				c->I(vuelta);
				c->Lee(vHondo);
				Llama(A_LLAMA);
				c->PonYLee(vCiclos);
				c->I(0);
				c->O(W_GT_S);
				c->O(W_BR_SI, 1);
				c->O(W_FIN);
				static const std::unique_ptr<Estado> enMemoria = []() { auto e = std::make_unique<Estado>(); e->EnMemoria(); return e; }();
				OtraPorcion(0, *enMemoria, Conjunto(), [&]() { c->I(vuelta); });
				c->Lee(vCiclos);
				c->O(W_EXT_U);
				c->L(32);
				c->O(W_SHL64);
				c->L(vuelta);
				c->O(W_O64);
				c->O(W_VUELVE);
			}
			else
			{
			//Una función que no está traducida devuelve 1: se sigue por ella en el bucle de fuera
			c->Lee(pc);
			c->I(1);
			c->O(W_EQ);
			c->O(W_SI, I64);
			c->Lee(r);
			c->L(0xFFFFFFFF00000000ULL);
			c->O(W_Y64);
			destino();
			c->O(W_EXT_U);
			c->O(W_O64);
			c->O(W_SINO);
			c->Lee(r);
			c->O(W_FIN);
			c->O(W_VUELVE);
			}
			Fin();
			Arista(k, n[k].cae);
		}
		//Las dos mitades de un acceso sin alinear. Devuelve dónde está la otra, o 0 si no se pueden juntar
		static u32 Pareja(const Bloque& b, u32 i, u32 hasta)
		{
			const Ins& x = b.ins[i];
			u16 otra;
			s32 dif;	//de la otra a esta
			switch(x.id)
			{
			case I_LDL: otra = I_LDR; dif = -7; break;
			case I_LDR: otra = I_LDL; dif = 7; break;
			case I_SDL: otra = I_SDR; dif = -7; break;
			case I_SDR: otra = I_SDL; dif = 7; break;
			case I_LWL: otra = I_LWR; dif = -3; break;
			case I_LWR: otra = I_LWL; dif = 3; break;
			case I_SWL: otra = I_SWR; dif = -3; break;
			case I_SWR: otra = I_SWL; dif = 3; break;
			default: return 0;
			}
			const bool carga = g_usos[x.id] & ERT;
			const u32 rs = RS(x.op), rt = RT(x.op);
			if(carga && rs == rt) return 0;
			for(u32 j = i + 1; j < hasta && j < i + 9; j++)
			{
				const Ins& y = b.ins[j];
				if(y.id == otra && RS(y.op) == rs && RT(y.op) == rt && IMM(y.op) == IMM(x.op) + dif) return j;
				//Entre medias, nada que toque los registros ni la memoria
				const u32 f = g_usos[y.id];
				if(f & RARO) return 0;
				if((f & MEM) && !(carga && (f & (ERT | VRT | EFT)))) return 0;
				Usos u;
				UsosDe(static_cast<Id>(y.id), y.op, u);
				if(((u.toca.g >> rs) & 1) || ((u.toca.g >> rt) & 1) || (carga && ((u.lee.g >> rt) & 1))) return 0;
			}
			return 0;
		}
		//---- Copias y rellenos, 16 bytes de golpe (v0.136.0) ----
		//
		//Los juegos copian y borran memoria con bucles de un solo bloque que van elemento a elemento. El memcpy de Los Simpson:
		//Hit & Run copia byte a byte lo que lee del disco, y es hasta la cuarta parte de lo que hace el procesador. Si quedan
		//bastantes vueltas y ciclos para ellas, y las dos direcciones son memoria normal, se hacen 16 bytes (o 64, si el bucle ya
		//va de 16 en 16) y se vuelve a la cabecera con los registros, la memoria y los ciclos que dejarían esas vueltas. Lo que
		//sobra al final, y lo raro, lo hace el bucle de siempre

		struct EnBloque
		{
			bool copia = false, escribe = false;	//lee, escribe
			u32 baseLee = 0, baseEsc = 0, valor = 0, tam = 0;
			s32 dLee = 0, dEsc = 0;	//desde la base al empezar la vuelta
			s32 paso = 0;
			bool distinto = false;	//sigue mientras la cuenta sea distinta de `otro`; si no, mientras sea positiva
			u32 cuenta = 0, otro = 0;
			s32 suma[32] = {};	//lo que cambia cada registro en una vuelta
		};
		static u32 TamMemoria(u32 id)
		{
			switch(id)
			{
			case I_LB: case I_LBU: case I_SB: return 1;
			case I_LH: case I_LHU: case I_SH: return 2;
			case I_LW: case I_LWU: case I_SW: return 4;
			case I_LD: case I_SD: return 8;
			case I_LQ: case I_SQ: return 16;
			}
			return 0;
		}
		bool EsCopia(s32 k, EnBloque& o) const
		{
			const Nodo& x = n[k];
			const Bloque& b = *x.b;
			if(!g_opciones.copias || g_opciones.comparar || porBloques || !x.cabecera || x.fin != F_COND || x.salta != k || b.salto < 0 || b.n > 16) return false;
			for(u32 i = 0; i < b.n; i++)
			{
				if(static_cast<s32>(i) == b.salto) continue;
				const Ins& y = b.ins[i];
				if(y.op == 0) continue;
				const u32 rs = RS(y.op), rt = RT(y.op), tam = TamMemoria(y.id);
				if(y.id == I_ADDIU)
				{
					if(rs != rt || rt == 0) return false;
					o.suma[rt] += IMM(y.op);
				}
				else if(tam && EsEscritura(y.id))
				{
					if(o.tam && (!o.copia || o.escribe || o.tam != tam || o.valor != rt)) return false;
					o.escribe = true;
					o.tam = tam;
					o.valor = rt;
					o.baseEsc = rs;
					o.dEsc = o.suma[rs] + IMM(y.op);
				}
				else if(tam)
				{
					if(o.tam || rt == 0 || rt == rs) return false;
					o.copia = true;
					o.tam = tam;
					o.valor = rt;
					o.baseLee = rs;
					o.dLee = o.suma[rs] + IMM(y.op);
				}
				else return false;
			}
			if(!o.escribe || o.suma[o.valor] || o.baseEsc == 0 || (o.copia && (o.baseLee == 0 || o.baseEsc == o.valor))) return false;
			o.paso = o.suma[o.baseEsc];
			if((o.paso != static_cast<s32>(o.tam) && o.paso != -static_cast<s32>(o.tam)) || (o.copia && o.suma[o.baseLee] != o.paso)) return false;
			const Ins& salto = b.ins[b.salto];
			const u32 rs = RS(salto.op), rt = RT(salto.op);
			switch(salto.id)
			{
			case I_BNE:
				o.distinto = true;
				o.cuenta = o.suma[rs] ? rs : rt;
				o.otro = o.suma[rs] ? rt : rs;
				if(o.suma[o.otro] || (o.copia && o.otro == o.valor)) return false;
				break;
			case I_BGTZ: case I_BGEZ:
				o.cuenta = rs;
				if(o.suma[rs] >= 0) return false;
				break;
			default: return false;
			}
			return o.suma[o.cuenta] != 0;
		}
		void CopiaEnBloque(s32 k)
		{
			EnBloque o;
			if(pend || !EsCopia(k, o) || (!o.distinto && !EsW(o.cuenta))) return;
			const u32 trozo = o.tam == 16 ? 64 : 16, vueltas = trozo / o.tam, ciclos = vueltas * n[k].b->n;
			//Que ninguna de esas vueltas sea la última. Una de más, por si la cuenta cambia en el hueco del salto
			const s32 da = o.suma[o.cuenta];
			LeeW(o.distinto && da > 0 ? o.otro : o.cuenta);
			if(o.distinto) { LeeW(da > 0 ? o.cuenta : o.otro); c->O(W_RESTA); }
			c->I(vueltas * static_cast<u32>(da < 0 ? -da : da));
			c->O(o.distinto ? W_GT_U : W_GT_S);
			c->Lee(vCiclos);
			c->I(ciclos);
			c->O(W_GT_S);
			c->O(W_Y);
			Si();
			Copia copia(*this);
			const u32 pE = T32(), pL = T32();
			//La dirección de verdad del trozo. En la pila, si está entero en una página de memoria normal (y sin código, para escribir)
			auto mira = [&](u32 base, s32 desp, u32 tabla, u32 sitio) {
				const u32 a = T32();
				LeeW(base);
				if(o.paso < 0) desp -= trozo - o.tam;
				if(desp) { c->I(desp); c->O(W_SUMA); }
				if(o.tam == 16) { c->I(~15u); c->O(W_Y); }
				c->PonYLee(a);
				c->I(12);
				c->O(W_SHR_U);
				c->I(2);
				c->O(W_SHL);
				c->M(W_L32, tabla);
				c->PonYLee(sitio);
				c->I(0);
				c->O(W_NE);
				c->Lee(a);
				c->I(0xFFF);
				c->O(W_Y);
				c->PonYLee(a);
				c->I(0x1000 - trozo);
				c->O(W_LE_U);
				c->O(W_Y);
				c->Lee(sitio);
				c->Lee(a);
				c->O(W_SUMA);
				c->Pon(sitio);
			};
			mira(o.baseEsc, o.dEsc, TablaEscribe(), pE);
			if(o.copia)
			{
				mira(o.baseLee, o.dLee, TablaLee(), pL);
				c->O(W_Y);
				//Dos trozos que se pisan: vuelta a vuelta, cada una puede leer lo que ha escrito otra
				c->Lee(pE);
				c->Lee(pL);
				c->O(W_RESTA);
				c->I(trozo - 1);
				c->O(W_SUMA);
				c->I(2 * trozo - 2);
				c->O(W_GT_U);
				c->O(W_Y);
			}
			c->CasiSiempre();
			Si();
			const u32 v[4] = {TV(), TV(), TV(), TV()};
			const u32 cuantos = trozo / 16;
			if(o.copia)
				for(u32 i = 0; i < cuantos; i++) { c->Lee(pL); c->MV(V_load, i * 16); c->Pon(v[i]); }
			else
			{
				if(o.tam == 16) LeeV(o.valor);
				else if(o.tam == 8) { LeeL(o.valor); c->V(V_i64x2_splat); }
				else { LeeW(o.valor); c->V(o.tam == 1 ? V_i8x16_splat : o.tam == 2 ? V_i16x8_splat : V_i32x4_splat); }
				c->Pon(v[0]);
			}
			for(u32 i = 0; i < cuantos; i++) { c->Lee(pE); c->Lee(v[o.copia ? i : 0]); c->MV(V_store, i * 16); }
			//Lo último que se ha leído no hace falta en su registro: siempre queda otra vuelta, que empieza leyendo
			for(u32 r = 1; r < 32; r++)
			{
				if(!o.suma[r]) continue;
				LeeW(r);
				c->I(static_cast<u32>(o.suma[r]) * vueltas);
				c->O(W_SUMA);
				EscW(r);
			}
			pend = ciclos;
			Arista(k, k, true);
			Fin();
			copia.Vuelve();
			Fin();
			g_medidas.copias++;
		}

		void Cuerpo(s32 k)
		{
			Nodo& x = n[k];
			const Bloque& b = *x.b;
			iniBloque = x.dir;
			CopiaEnBloque(k);
			const u32 hasta = x.parte ? x.parte : b.salto >= 0 ? static_cast<u32>(b.salto) : b.n;
			std::vector<bool> hecha(b.n);
			for(u32 i = 0; i < hasta; i++)
			{
				if(hecha[i]) continue;
				bAct = &b;
				iAct = i;
				pcFallo = x.dir + i * 4;
				cuentaFallo = i;
				if(const u32 j = Pareja(b, i, hasta))
				{
					const u16 id = b.ins[i].id;
					const bool derecha = id == I_LDR || id == I_LWR || id == I_SDR || id == I_SWR;
					Ins una = b.ins[derecha ? i : j];
					una.visto = b.ins[i].visto | b.ins[j].visto;
					const bool doble = id == I_LDL || id == I_LDR || id == I_SDL || id == I_SDR;
					if(g_usos[id] & ERT) ParejaLee(una, doble); else ParejaEscribe(una, doble);
					hecha[j] = true;
					continue;
				}
				if((x.fin == F_CORTA || x.fin == F_SISTEMA) && i + 1 == b.n)
				{
					pend += b.n;
					VuelcaTodo();
					const u32 pc = x.dir + i * 4;
					c->I(b.ins[i].id);
					c->I(b.ins[i].op);
					c->I(pc);
					if(x.fin == F_CORTA)
					{
						c->Lee(vCiclos);
						Llama(A_INTERPRETA);
						c->Pon(vCiclos);
						SaleA(pc + 4);
						return;
					}
					RestaCiclos();
					c->Lee(vCiclos);
					Llama(A_SISTEMA);
					c->PonYLee(vCiclos);
					OlvidaTodo();
					saK = -1;
					c->I(0);
					c->O(W_LE_S);
					c->CasiNunca();
					Si();
					Copia copia(*this);
					Sale([&]() { CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nPC))); c->O(W_EXT_U); });
					copia.Vuelve();
					Fin();
					Arista(k, x.cae);
					return;
				}
				if(b.ins[i].id == I_EI)
				{
					//Si hay una interrupción esperando, se sale aquí mismo para atenderla: más adelante, el juego podría
					//haberlas cerrado otra vez y no se atendería nunca (v0.106.0). Si no la hay, se sigue (v0.110.0)
					c->Lee(vCiclos);
					Llama(A_ABRE);
					c->PonYLee(vCiclos);
					c->I(static_cast<u32>(-0x20000000));
					c->O(W_LT_S);
					c->CasiNunca();
					Si();
					Copia copia(*this);
					pend += i + 1;
					SaleA(x.dir + (i + 1) * 4);
					copia.Vuelve();
					Fin();
					continue;
				}
				Instruccion(b.ins[i], x.dir + i * 4);
			}
			bAct = nullptr;
			pend += x.parte ? x.parte : b.n;
			if(x.parte || b.salto < 0) { Arista(k, x.cae); return; }
			const Ins& salto = b.ins[b.salto];
			const u32 pcSalto = x.dir + b.salto * 4;
			switch(x.fin)
			{
			case F_SALTA:
				if(MicroEnHueco(b)) HuecoMicro(b, x.dir, [&]() { c->I(n[x.salta].dir); });
				else Hueco(b, x.dir);
				Arista(k, x.salta);
				break;
			case F_DENTRO:
				EscK(31, pcSalto + 8);
				Hueco(b, x.dir);
				Arista(k, x.salta);
				break;
			case F_COND:
			{
				const bool probable = g_usos[salto.id] & PROBABLE;
				const u32 q = Var(C_COND, 0);
				Condicion(salto);
				if(!probable)
				{
					c->Pon(q);
					if(MicroEnHueco(b))
						HuecoMicro(b, x.dir, [&]() {
							c->I(n[x.salta].dir);
							c->I(n[x.cae].dir);
							c->Lee(q);
							c->O(W_ELIGE);
						});
					else Hueco(b, x.dir);
					c->Lee(q);
				}
				//Un camino que nadie ha pisado, cuando el otro sí: el motor lo pone aparte (v0.132.0)
				const bool vaS = SeHaPisado(x.salta), vaC = SeHaPisado(x.cae);
				if(vaS != vaC) { if(vaS) c->CasiSiempre(); else c->CasiNunca(); }
				Si();
				Copia copia(*this);
				if(!vaS && vaC) MarcaPisado(x.salta);
				if(probable) Hueco(b, x.dir);
				Arista(k, x.salta);
				copia.Vuelve();
				Fin();
				if(vaS && !vaC) MarcaPisado(x.cae);
				Arista(k, x.cae);
			}
			break;
			case F_LLAMA:
			{
				const u32 destino = Destino(I_JAL, salto.op, pcSalto);
				EscK(31, pcSalto + 8);
				Hueco(b, x.dir);
				const u32 cas = CasillaDe(destino);
				const Directa* directa = nullptr;
				if(directas)
					if(auto it = directas->find(destino); it != directas->end()) directa = &it->second;
				Llamada<std::function<void()>>(k, pcSalto + 8, [&]() { c->I(destino); }, [&]() { c->I(cas); }, directa);
			}
			break;
			case F_LLAMA_R:
			case F_DENTRO_R:
			{
				const u32 t = Var(C_JR, 0);
				LeeW(RS(salto.op));
				c->Pon(t);
				if(RD(salto.op)) EscK(RD(salto.op), pcSalto + 8);
				Hueco(b, x.dir);
				if(x.fin == F_DENTRO_R && !n[x.salta].fuera)
				{
					c->Lee(t);
					c->I(x.previsto);
					c->O(W_EQ);
					c->CasiSiempre();
					Si();
					Copia copia(*this);
					Arista(k, x.salta);
					copia.Vuelve();
					Fin();
				}
				const Directa* directa = nullptr;
				if(directas && x.previsto && x.fin == F_LLAMA_R)
					if(auto it = directas->find(x.previsto); it != directas->end()) directa = &it->second;
				Llamada<std::function<void()>>(k, pcSalto + 8, [&]() { c->Lee(t); }, [&]() {
					//mapa[(t >> 12) & 0x1FFF][(t & 0xFFC) >> 2]; con una dirección rara, la de «no está»
					c->Lee(t);
					c->I(TAM_RAM);
					c->O(W_LT_U);
					c->CasiSiempre();
					c->O(W_SI, I32);
					c->Lee(t);
					c->I(10);
					c->O(W_SHR_U);
					c->I(~3u);
					c->O(W_Y);
					c->M(W_L32, Puntero(g_mapa));
					c->Lee(t);
					c->I(0xFFC);
					c->O(W_Y);
					c->O(W_SUMA);
					c->M(W_L32, 0);
					c->O(W_SINO);
					c->I(static_cast<u32>(DirFalta()));
					c->O(W_FIN);
				}, directa, x.previsto);
			}
			break;
			case F_REGISTRO:
			{
				const u32 t = Var(C_JR, 0);
				LeeW(RS(salto.op));
				c->Pon(t);
				if(MicroEnHueco(b)) HuecoMicro(b, x.dir, [&]() { c->Lee(t); });
				else Hueco(b, x.dir);
				std::vector<s32> casos;
				for(s32 d : x.casos) if(!n[d].fuera) casos.push_back(d);
				if(casos.size() > 4) std::sort(casos.begin(), casos.end(), [&](s32 a, s32 b) { return n[a].dir < n[b].dir; });
				Casos(k, t, casos, 0, casos.size());
				if(RS(salto.op) != 31 && g_opciones.casos > 6)
				{
					//Por si es una tabla de casos con uno que no se conoce (CasoNuevo)
					auto pon = [&](u32* p) { c->I(Codigo::Alta(Puntero(p))); };
					pon(&g_saltoDe);
					c->I(x.dir);
					c->M(W_E32, Codigo::Baja(Puntero(&g_saltoDe)));
					pon(&g_saltoA);
					c->Lee(t);
					c->M(W_E32, Codigo::Baja(Puntero(&g_saltoA)));
					pon(&g_saltoRegion);
					c->I(n[0].dir);
					c->M(W_E32, Codigo::Baja(Puntero(&g_saltoRegion)));
				}
				SaleVar(t);
			}
			break;
			default: break;
			}
		}

		//Lo que un bucle espera al entrar y algún camino no trae: que los 32 bits bajos valgan por los 64, o una constante
		bool Corrige()
		{
			bool cambia = false;
			for(s32 k : rpo)
			{
				Nodo& x = n[k];
				if(!x.cabecera) continue;
				Estado& d = *x.entrada;
				for(u32 r = 1; r < NG; r++)
				{
					if(r == G_CC || !(d.g[r] & (gW | gK))) continue;
					bool w = true, igual = true;
					auto mira = [&](const Estado& p) {
						w &= (p.g[r] & gW) || ((p.g[r] & gK) && EsExt(p.k[r]));
						igual &= (p.g[r] & gK) && p.k[r] == d.k[r];
					};
					for(auto& p : x.llegan) mira(*p);
					for(auto& p : x.vuelven) mira(*p);
					if((d.g[r] & gK) && !igual) { d.g[r] = static_cast<u8>((d.g[r] & ~gK) | gL); cambia = true; }
					if((d.g[r] & gW) && !w) { d.g[r] = static_cast<u8>((d.g[r] & ~(gW | gP)) | gL); cambia = true; }
				}
				//Y las bases de los punteros (v0.119.0): una que no traigan todos los caminos no vale
				for(u32 r = 1; r < 32; r++)
				{
					if(!d.q[r]) continue;
					bool igual = true;
					for(auto& p : x.llegan) igual &= p->q[r] == d.q[r] && p->qd[r] == d.qd[r];
					for(auto& p : x.vuelven) igual &= p->q[r] == d.q[r] && p->qd[r] == d.qd[r];
					if(!igual) { d.q[r] = 0; cambia = true; }
				}
				if(!exacto) continue;
				for(auto& p : x.llegan)
				{
					for(u32 r = 0; r < NF; r++)
						if((d.f[r] & (fM | fR | fD)) == fD && (p->f[r] & (fM | fR))) { d.f[r] = fR; cambia = true; }
					for(u32 r = 1; r < NV; r++)
						if(const u8 q = d.vd[r] & ~(d.vv[r] | d.vm[r]) & (p->vv[r] | p->vm[r])) { d.vd[r] &= ~q; d.vv[r] |= q; cambia = true; }
				}
			}
			return cambia;
		}
		//Primero, sin guardar el código: con qué registros se llega a cada encuentro y a cada bucle. Lo que se decide
		//para los bucles cambia lo que llega después, así que se repite hasta que todo cuadra
		void Traduce()
		{
			Genera(1);
			bool bucles = false;
			for(s32 k : rpo)
				if(n[k].cabecera) { EstadoDeEntrada(k, true); n[k].fija = true; bucles = true; }
			for(int v = 0; bucles; v++)
			{
				for(s32 k : rpo) { n[k].llegan.clear(); n[k].vuelven.clear(); }
				Genera(1);
				if(!Corrige()) break;
				if(v == 8)
					for(s32 k : rpo) if(n[k].cabecera) n[k].entrada->EnMemoria();
			}
			Genera(2);
		}
		void Genera(int p)
		{
			pasada = p;
			cuerpo.b.clear();
			cuerpo.pistas.clear();
			tipos.clear();
			tipos.push_back(I32);	//la dirección del estado
			Codigo::estado = g_opciones.base ? Ctx(0) : 0;
			Codigo::localEstado = 2;
			Codigo::estadoUsado = false;
			memset(usada, 0, sizeof(usada));
			c = &cuerpo;
			pend = 0;
			saK = -1;
			pila.clear();
			s.EnMemoria();
			hayFallos = false;
			c->O(W_BLOQUE, 0x40);
			pila.push_back({3, -1});
			if(p == 2) PreparaEslabones();
			else { guardados.clear(); eslabones.clear(); }
			for(size_t i = 1; i < eslabones.size(); i++)
			{
				c->O(W_BLOQUE, 0x40);
				pila.push_back({4, static_cast<s32>(i)});
			}
			if(n[0].cabecera)
			{
				//El bucle empieza en la entrada
				if(p == 1)
				{
					n[0].llegan.push_back(std::make_unique<Estado>(s));
					EstadoDeEntrada(0, false);
					s = *n[0].entrada;
				}
				else
				{
					Convierte(*n[0].entrada, n[0].vivos);
					s = *n[0].entrada;
				}
			}
			Arbol(0);
			c->O(W_INALCANZABLE);
			for(size_t i = eslabones.size(); i-- > 1;)
			{
				Fin();
				Guarda(eslabones[i].x);
				if(eslabones[i].sigue != static_cast<s32>(i) - 1) c->O(W_BR, eslabones[i].sigue ? Prof(4, eslabones[i].sigue) : Prof(3, -1));
			}
			Fin();
			//Aquí se sale por un acceso a memoria que no va a donde siempre (SaleSiNo)
			if(hayFallos)
			{
				const u32 dir = static_cast<u32>(reinterpret_cast<uintptr_t>(&g_fallo));
				c->I(Codigo::Alta(dir));
				c->I(n[0].dir);
				c->M(W_E32, Codigo::Baja(dir));
				s.EnMemoria();
				pend = 0;
				SaleVar(Var(C_PC, 0));
			}
			c->O(W_INALCANZABLE);
			c->O(W_FIN);
			usaEstado = Codigo::estadoUsado;
			Codigo::estado = 0;
		}
	};

	void Instrucciones::SaleSiNo()
	{
		auto& t = *static_cast<Traduccion*>(this);
		c->O(W_EQZ);
		c->CasiNunca();
		t.Si();
		Traduccion::Copia copia(t);
		t.pend += cuentaFallo;
		t.RestaCiclos();
		c->I(pcFallo);
		c->Pon(Var(C_PC, 0));
		auto g = t.Sueltos();
		//Entra por su eslabón. Lo que no esté en la cadena (no debería pasar) se guarda aquí
		s32 k = 0;
		if(t.pasada == 2)
		{
			t.Ordena(g);
			size_t i = 0;
			for(; i < g.size(); i++)
			{
				const s32 sig = t.eslabones[k].Busca(g[i].puesto);
				if(sig < 0) break;
				k = sig;
			}
			for(; i < g.size(); i++) t.Guarda(g[i]);
		}
		else t.guardados.push_back(std::move(g));
		c->O(W_BR, k ? t.Prof(4, k) : t.Prof(3, -1));
		copia.Vuelve();
		t.Fin();
		t.hayFallos = true;
	}

	u32 Registros::Var(Clase cl, u32 r)
	{
		if(fijas) return 0x2000 + cl * 64 + r;
		if(!usada[cl][r])
		{
			auto* t = static_cast<Traduccion*>(this);
			usada[cl][r] = true;
			static const u8 tipo[CLASES] = {I64, I32, V128, V128, V128, V128, V128, V128, I32, I64, V128, I32, I32, I64, I32, I32};
			numero[cl][r] = static_cast<u16>(2 + t->tipos.size());
			t->tipos.push_back(tipo[cl]);
		}
		return numero[cl][r];
	}

	static const void* const g_ayudas[AYUDAS] = {
	    (const void*)&Ay_Lee8, (const void*)&Ay_Lee16, (const void*)&Ay_Lee32, (const void*)&Ay_Lee64, (const void*)&Ay_Lee128, (const void*)&Ay_Lee32U, (const void*)&Ay_Lee64U,
	    (const void*)&Ay_G8, (const void*)&Ay_G16, (const void*)&Ay_G32, (const void*)&Ay_G64, (const void*)&Ay_G128, (const void*)&Ay_G32U, (const void*)&Ay_G64U,
	    (const void*)&Ay_Interpreta, (const void*)&Ay_Corta, (const void*)&Ay_Banderas, (const void*)&Ay_Mira, (const void*)&Ay_Abre, (const void*)&Ay_Sistema, (const void*)&Ay_Porcion, (const void*)&LlamaDentro, (const void*)&Ay_Hueco};

	//Un módulo con una función por región
	static void Modulo(Codigo& m, const std::vector<Traduccion*>& f)
	{
		static const bool compartida = puchi_ee_compartida();
		m.b = {0, 'a', 's', 'm', 1, 0, 0, 0};
		Codigo s;
		//Tipos: 0 región, 1 y 2 lecturas de 32 y 64, 3 vectorial, 4 a 6 escrituras, 7 intérprete, 8 corte, 9 banderas
		auto tipo = [&](std::initializer_list<u8> p, std::initializer_list<u8> r) {
			s.O(0x60);
			s.U(static_cast<u32>(p.size()));
			for(u8 x : p) s.O(x);
			s.U(static_cast<u32>(r.size()));
			for(u8 x : r) s.O(x);
		};
		s.U(11);
		tipo({I32, I32}, {I64});
		tipo({I32, I32}, {I32});
		tipo({I32, I32}, {I64});
		tipo({I32, I32}, {V128});
		tipo({I32, I32, I32, I32}, {I32});
		tipo({I32, I64, I32, I32}, {I32});
		tipo({I32, V128, I32, I32}, {I32});
		tipo({I32, I32, I32, I32}, {I32});
		tipo({I32}, {I32});
		tipo({I32, I32}, {});
		tipo({I32, I32, I32, I32, I32}, {I32});
		m.Seccion(1, s);
		static const u8 deAyuda[AYUDAS] = {1, 1, 1, 2, 3, 1, 2, 4, 4, 4, 5, 6, 4, 5, 7, 8, 9, 8, 8, 7, 1, 7, 10};
		s.b.clear();
		s.U(AYUDAS + 2);
		s.Nombre("e");
		s.Nombre("m");
		s.O(2);
		s.O(compartida ? 3 : 0);
		s.U(1);
		if(compartida) s.U(65536);
		s.Nombre("e");
		s.Nombre("t");
		s.O(1);
		s.O(0x70);
		s.O(0);
		s.U(0);
		for(u32 i = 0; i < AYUDAS; i++)
		{
			char nom[8];
			snprintf(nom, sizeof(nom), "a%u", i);
			s.Nombre("e");
			s.Nombre(nom);
			s.O(0);
			s.U(deAyuda[i]);
		}
		m.Seccion(2, s);
		s.b.clear();
		s.U(static_cast<u32>(f.size()));
		for(size_t i = 0; i < f.size(); i++) s.U(0);
		m.Seccion(3, s);
		//Un global que se puede cambiar (aunque nadie lo haga): su valor, el motor no lo da por sabido
		s.b.clear();
		s.U(1);
		s.O(I32);
		s.O(1);
		s.I(Registros::Ctx(0));
		s.O(W_FIN);
		m.Seccion(6, s);
		s.b.clear();
		s.U(static_cast<u32>(f.size()));
		for(size_t i = 0; i < f.size(); i++)
		{
			char nom[12];
			snprintf(nom, sizeof(nom), "f%u", static_cast<unsigned>(i));
			s.Nombre(nom);
			s.O(0);
			s.U(static_cast<u32>(AYUDAS + i));
		}
		m.Seccion(7, s);
		//Cada variable va con dos bytes (cuántas y de qué tipo), detrás del número de variables
		std::vector<std::pair<const Codigo*, u32>> pistas;
		for(auto* t : f)
		{
			Codigo cuantas;
			cuantas.U(static_cast<u32>(t->tipos.size()));
			pistas.emplace_back(&t->cuerpo, static_cast<u32>(cuantas.b.size() + t->tipos.size() * 2 + (t->usaEstado ? 4 : 0)));
		}
		Pistas(m, pistas, AYUDAS);
		s.b.clear();
		s.U(static_cast<u32>(f.size()));
		for(auto* t : f)
		{
			Codigo fn;
			fn.U(static_cast<u32>(t->tipos.size()));
			for(u8 x : t->tipos) { fn.U(1); fn.O(x); }
			if(t->usaEstado)
			{
				fn.O(W_LEE_GLOBAL, 0);
				fn.Pon(2);
			}
			fn.Mete(t->cuerpo);
			s.Trozo(fn);
		}
		m.Seccion(10, s);
#ifdef PUCHI_EE_COMPARA
		//Banco de pruebas: cada función, con la dirección de su región, para los perfiles
		s.b.clear();
		s.Nombre("name");
		Codigo nombres;
		nombres.U(static_cast<u32>(f.size()));
		for(size_t i = 0; i < f.size(); i++)
		{
			char nom[20];
			snprintf(nom, sizeof(nom), "r_%08x", f[i]->n[0].dir);
			nombres.U(static_cast<u32>(AYUDAS + i));
			nombres.Nombre(nom);
		}
		s.O(1);
		s.Trozo(nombres);
		m.Seccion(0, s);
#endif
	}

	//La región que empieza en un bloque, con su código descubierto
	static std::unique_ptr<Traduccion> Nueva(Bloque& e)
	{
		auto t = std::make_unique<Traduccion>();
		t->exacto = g_opciones.exacto & 1;
		t->porBloques = g_opciones.exacto & 2;
		t->redondeo = g_puchiRedondeoCero;
		t->entera = g_fpuEntera;
		if(e.tope && g_opciones.maxBytes)
		{
			//Lo que va en línea no cuenta para el tope de siempre: aquí se reparten los dos
			t->maxTotal = e.tope * 2u / 3;
			t->maxEnLinea = std::min<u32>(e.tope / 3, t->maxEnLinea);
		}
		if(!t->Descubre(e)) return nullptr;
		return t;
	}

	std::vector<Region*> TraduceRegiones(const std::vector<Bloque*>& entradas, u32 maximo)
	{
		const double t0 = emscripten_get_now();
		PreparaMapa();
		std::vector<Region*> hechas(entradas.size());
		std::vector<std::unique_ptr<Traduccion>> ts;
		std::vector<size_t> cual;
		std::unordered_set<u32> cubiertos;
		g_sinSitio = false;
		u32 largo = 0;
		for(size_t i = 0; i < entradas.size(); i++)
		{
			Bloque& e = *entradas[i];
			//Tampoco una tanda tan larga que se note al traducirla
			if(largo > maximo || (cubiertos.count(e.ini) && e.usos < g_opciones.umbral * g_opciones.dentro))
			{
				e.enCola = false;
				continue;
			}
			auto t = Nueva(e);
			if(!t) continue;
			for(auto& x : t->n) if(x.b && !x.marco) cubiertos.insert(x.b->ini);
			largo += t->total;
			ts.push_back(std::move(t));
			cual.push_back(i);
		}
		if(ts.empty()) return hechas;
		std::vector<Traduccion*> f;
		std::vector<u32> casillas;
		std::unordered_map<u32, Directa> directas;
		std::vector<u32*> marcas;
		for(size_t i = 0; i < ts.size(); i++)
		{
			marcas.push_back(MarcaNueva());
			directas.emplace(entradas[cual[i]]->virt, Directa{static_cast<u32>(i), marcas.back()});
		}
		const bool banderas = g_banderasVu;
		for(size_t i = 0; i < ts.size(); i++)
		{
			for(u32 vez = 0;; vez++)
			{
				ts[i]->banderas = g_banderasVu;	//después: al descubrir el código se puede ver que el juego las lee
				ts[i]->directas = g_opciones.directas ? &directas : nullptr;
				ts[i]->Ordena();
				ts[i]->Resume();
				ts[i]->Traduce();
				//En Jak and Daxter había regiones de hasta 372 KB, que se quedaban en el nivel lento de Safari, tardaban más de
				//30 ms en crearse y llenaban su sitio. Con menos bloques, los que no caben son otra región (v0.231.0)
				const size_t bytes = ts[i]->cuerpo.b.size();
				if(!g_opciones.maxBytes || bytes <= g_opciones.maxBytes || vez == 4) break;
				Bloque& e = *entradas[cual[i]];
				const u32 antes = ts[i]->total;
				e.tope = static_cast<u16>(std::max<u64>(static_cast<u64>(antes) * g_opciones.maxBytes / bytes * 9 / 10, 16));
				auto t = Nueva(e);
				if(!t || t->total >= antes) { if(t) { ts[i] = std::move(t); vez = 3; continue; } break; }
				ts[i] = std::move(t);
			}
			f.push_back(ts[i].get());
			casillas.push_back(CasillaDe(entradas[cual[i]]->virt));
		}
		//Al recortar una se ha visto por primera vez que el juego lee las banderas, y las de antes van sin ellas: otra vez todas.
		//Solo puede pasar una, y los topes ya están puestos
		if(g_banderasVu != banderas) return TraduceRegiones(entradas, maximo);
		Codigo m;
		Modulo(m, f);
#ifdef PUCHI_EE_COMPARA
		for(size_t i : cual)
			if(g_vuelca == 1 || (g_vuelca && g_vuelca == entradas[i]->virt)) puchi_ee_vuelca(m.b.data(), static_cast<int>(m.b.size()), static_cast<int>(entradas[i]->virt));
#endif
		const double t1 = emscripten_get_now();
		const int bien = puchi_ee_modulo(m.b.data(), static_cast<int>(m.b.size()), g_ayudas, AYUDAS, casillas.data(), static_cast<int>(casillas.size()), static_cast<int>(g_ultimaRegion + 1));
		g_sinSitio = bien < 0;
		if(bien <= 0) return hechas;
		for(size_t i = 0; i < ts.size(); i++)
		{
			auto& t = *ts[i];
			auto* r = new Region;
			r->entrada = entradas[cual[i]]->ini;
			r->virt = entradas[cual[i]]->virt;
			r->casilla = casillas[i];
			r->id = ++g_ultimaRegion;
			r->puesta = marcas[i];
			*r->puesta = 1;
			r->bytes = static_cast<u32>(t.cuerpo.b.size());
			r->banderas = t.banderas;
			for(s32 k : t.rpo)
			{
				r->tramos.push_back({t.n[k].b->ini, t.n[k].b->Fin()});
				r->bloques.push_back(t.n[k].b->virt);
				if(!t.n[k].marco) r->propios.push_back(t.n[k].b->ini);
			}
			std::sort(r->bloques.begin(), r->bloques.end());
			r->bloques.erase(std::unique(r->bloques.begin(), r->bloques.end()), r->bloques.end());
			std::sort(r->tramos.begin(), r->tramos.end());
			r->tramos.erase(std::unique(r->tramos.begin(), r->tramos.end()), r->tramos.end());
			r->suma = SumaRegion(*r);
			r->instrucciones = t.total;
			entradas[cual[i]]->fallos = 0;
			g_medidas.instrTraducidas += t.total;
			hechas[cual[i]] = r;
		}
		g_medidas.modulos++;
		g_medidas.kbCodigo += static_cast<double>(m.b.size()) / 1024;
		const double t2 = emscripten_get_now();
		g_medidas.msTraducir += t2 - t0;
		g_medidas.msModulos += t2 - t1;
		return hechas;
	}
#ifdef PUCHI_EE_COMPARA
#include "EeAzar.inc"
#endif
}
