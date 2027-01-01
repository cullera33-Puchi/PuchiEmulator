//PuchiEmulator: ver IopTraductor.h

#include "IopTraductor.h"
#include "IopInterprete.h"
#include "COP_SCU.h"
#include "EeEmisor.h"
#include "EeTraductor.h"
#include <algorithm>
#include <atomic>
#include <cstddef>
#include <cstring>
#include <emscripten.h>
#include <memory>
#include <unordered_map>

extern std::atomic<uint32> g_puchiBloquesIop;
void PuchiMuestrearBloqueIop(uint32);

namespace PuchiIop
{
	using namespace PuchiEe;

	bool g_regiones = true;
	uint32 g_calor = 300;
	uint32 g_paciencia = 60000;
	uint32 g_topeKb = 4096;	//de todo lo traducido
#ifdef PUCHI_EE_COMPARA
	uint32 g_rompe = 0;	//banco: uno de cada tantos módulos no se puede crear
#endif
	bool g_reposo = true, g_llamadas = true, g_contadores = true, g_sonido = true;
	Medidas g_medidas = {};

	enum : u32
	{
		TAM = 0x200000,		//la RAM; las copias que hay detrás y el resto, para Play!
		MAX_BLOQUES = 96,	//de una región
		MAX_INSTRUCCIONES = 1200,
		MAX_TANDA = 32,		//regiones en un módulo
		//Lo que se sabe del código que empieza en cada dirección
		REGION = 0x80000000,	//| casilla de la tabla de funciones << 10 | bloque de la región
		VISTO = 0x40000000,	//lo hace el intérprete; las veces que se ha usado, en los 24 bits bajos
		DE_PLAY = 0x20000000,	//el intérprete no sabe alguna de sus instrucciones
		VECES = 0x00FFFFFF,
	};

	//---- Módulos y tabla de funciones ----

	EM_JS(int, puchi_iop_casillas, (int n), {
		const base = wasmTable.length;
		wasmTable.grow(n);
		return base;
	});
	EM_JS(void, puchi_iop_suelta, (int casilla), { wasmTable.set(casilla, null); });
	EM_JS(int, puchi_iop_compartida, (void), { return typeof SharedArrayBuffer !== 'undefined' && wasmMemory.buffer instanceof SharedArrayBuffer ? 1 : 0; });
	EM_JS(int, puchi_iop_modulo, (const void* p, int n, const void* casillas, int funciones), {
		try
		{
			const x = new WebAssembly.Instance(new WebAssembly.Module(HEAPU8.slice(p, p + n)), { e: { m: wasmMemory } }).exports;
			for(let i = 0; i < funciones; i++) wasmTable.set(HEAPU32[(casillas >> 2) + i], x['f' + i]);
			return 1;
		}
		catch(err)
		{
			console.error('traductor del IOP: ' + err);
			return /memory/i.test(String(err)) ? -1 : 0;
		}
	});

	static std::vector<u32> s_libres;
	static u32 Casilla()
	{
		if(s_libres.empty())
		{
			const u32 n = 64, base = static_cast<u32>(puchi_iop_casillas(n));
			for(u32 i = n; i-- > 0;) s_libres.push_back(base + i);
		}
		const u32 c = s_libres.back();
		s_libres.pop_back();
		return c;
	}

	//---- Lo que hay en cada dirección ----

	struct Bloque
	{
		u32 pc, n;	//con el hueco
	};
	struct Region
	{
		u32 casilla;
		std::vector<Bloque> bloques;
		std::vector<u32> codigo;	//el de todos los bloques, seguido, para saber si vuelve a valer
		u32 kb;
		bool puesta;
	};

	static u32 s_nada[1024];		//no se escribe nunca
	static u32* s_paginas[TAM >> 12];	//la miran también las regiones
	static std::vector<std::unique_ptr<Region>> s_regiones;
	static std::unordered_map<u32, Region*> s_dormidas;	//las quitadas, por la dirección de cada bloque
	static std::vector<u32> s_calientes;	//bloques por traducir
	static u32 s_espera = 0;		//salidas al bucle desde que hay alguno
	static u32 s_kb = 0;
	static u32 s_fallos = 0;	//módulos que no ha querido el navegador, seguidos: a la tercera, solo el intérprete
	static constexpr u32 FALLOS_MAX = 3;

	static u32& Donde(u32 pc)
	{
		u32*& p = s_paginas[pc >> 12];
		if(p == s_nada)
		{
			p = new u32[1024];
			memset(p, 0, sizeof(s_nada));
		}
		return p[(pc & 0xFFC) >> 2];
	}
	static u32 Que(u32 pc) { return s_paginas[pc >> 12][(pc & 0xFFC) >> 2]; }
	static const u32* Texto(CMIPS& c, u32 pc) { return reinterpret_cast<const u32*>(static_cast<const u8*>(c.m_pageLookup[pc >> 12]) + (pc & 0xFFC)); }

	void Vacia()
	{
		for(auto& p : s_paginas)
		{
			if(p && p != s_nada) delete[] p;
			p = s_nada;
		}
		for(auto& r : s_regiones)
		{
			puchi_iop_suelta(static_cast<int>(r->casilla));
			s_libres.push_back(r->casilla);
		}
		s_regiones.clear();
		s_dormidas.clear();
		s_calientes.clear();
		s_kb = 0;
		s_fallos = 0;
		g_medidas.vivas = 0;
	}

	static void Tira(Region* r)
	{
		for(auto& b : r->bloques)
		{
			auto it = s_dormidas.find(b.pc);
			if(it != s_dormidas.end() && it->second == r) s_dormidas.erase(it);
		}
		puchi_iop_suelta(static_cast<int>(r->casilla));
		s_libres.push_back(r->casilla);
		s_kb -= r->kb;
		s_regiones.erase(std::find_if(s_regiones.begin(), s_regiones.end(), [r](auto& x) { return x.get() == r; }));
	}

	static void Quita(Region* r)
	{
		if(!r->puesta) return;
		r->puesta = false;
		g_medidas.vivas--;
		for(u32 i = 0; i < r->bloques.size(); i++)
		{
			const u32 pc = r->bloques[i].pc;
			if((Que(pc) >> 10) == (REGION >> 10 | r->casilla)) Donde(pc) = 0;
			s_dormidas[pc] = r;
		}
	}

	static void Pon(Region* r)
	{
		r->puesta = true;
		g_medidas.vivas++;
		for(u32 i = 0; i < r->bloques.size(); i++)
		{
			const u32 pc = r->bloques[i].pc;
			if(!(Que(pc) & REGION)) Donde(pc) = REGION | r->casilla << 10 | i;
			auto it = s_dormidas.find(pc);
			if(it != s_dormidas.end() && it->second == r) s_dormidas.erase(it);
		}
	}

	void Olvida(u32 ini, u32 fin)
	{
		if(!s_paginas[0] || ini >= TAM) return;
		fin = std::min<u32>(fin, TAM - 1);
		//Un bloque de antes puede llegar hasta aquí
		const u32 desde = ini > (MAX_BLOQUE + 1) * 4 ? ini - (MAX_BLOQUE + 1) * 4 : 0;
		for(auto& r : s_regiones)
		{
			if(!r->puesta) continue;
			for(auto& b : r->bloques)
				//Y la que viene detrás: un salto con otro en el hueco acaba el bloque antes
				if(b.pc <= fin && b.pc + (b.n + 1) * 4 > ini)
				{
					Quita(r.get());
					break;
				}
		}
		for(u32 pag = desde >> 12; pag <= fin >> 12; pag++)
		{
			if(s_paginas[pag] == s_nada) continue;
			for(u32 i = 0; i < 1024; i++)
			{
				const u32 pc = pag << 12 | i << 2;
				if(pc >= desde && pc <= fin && !(s_paginas[pag][i] & REGION)) s_paginas[pag][i] = 0;
			}
		}
	}

	//Un bloque como los de Play!: instrucciones hasta el salto y su hueco. 0, el intérprete no puede con él
	static u32 Largo(CMIPS& c, u32 pc)
	{
		if(pc + (MAX_BLOQUE + 2) * 4 >= TAM) return 0;
		auto* p = Texto(c, pc);
		for(u32 i = 0; i < 512; i++)
		{
			if(!Sabe(p[i])) return 0;
			if(Salta(p[i])) return Salta(p[i + 1]) ? i + 1 : Sabe(p[i + 1]) ? i + 2 : 0;
			if((p[i] & 0xFC00003F) == 0x0000000C) return i + 1;
		}
		return 0;
	}

	//Una dirección que no se había visto, o cuyo código puede haber cambiado
	static void Mira(CMIPS& c, u32 pc)
	{
		for(auto it = s_dormidas.find(pc); it != s_dormidas.end(); it = s_dormidas.find(pc))
		{
			Region* r = it->second;
			bool igual = true;
			const u32* v = r->codigo.data();
			for(auto& b : r->bloques)
			{
				//El largo depende también de lo que viene detrás
				if(memcmp(v, Texto(c, b.pc), b.n * 4) || Largo(c, b.pc) != b.n) { igual = false; break; }
				v += b.n;
			}
			if(!igual) { Tira(r); continue; }
			Pon(r);
			g_medidas.reusadas++;
			if(Que(pc) & REGION) return;
			break;
		}
		Donde(pc) = Largo(c, pc) ? VISTO : DE_PLAY;
	}

	//---- La traducción de una región ----

	namespace
	{
		constexpr u32 GPR = offsetof(MIPSSTATE, nGPR), HI = offsetof(MIPSSTATE, nHI), LO = offsetof(MIPSSTATE, nLO), C0 = offsetof(MIPSSTATE, nCOP0);
		constexpr u32 PC = offsetof(MIPSSTATE, nPC), DEMORA = offsetof(MIPSSTATE, nDelayedJumpAddr), EXC = offsetof(MIPSSTATE, nHasException), CICLOS = offsetof(MIPSSTATE, cycleQuota);

		struct Traduccion : Codigo
		{
			//Variables: el estado, por qué bloque se entra, los ciclos que quedan, dos de paso, la condición o el destino del
			//salto, el PC con el que se sale, los registros y una de 64 bits
			enum { ESTADO, ENTRADA, QUEDAN, T1, T2, SALTO, SALE, REG, LARGA = REG + 32 };
			CMIPS& c;
			Region& r;
			std::unordered_map<u32, u32> indice;	//el bloque que empieza en cada dirección
			std::vector<u32> entran;	//registros que ya están en su variable al llegar a cada bloque desde los de antes
			std::vector<bool> visto;
			u32 valen = 0, fijos = 0, valor[32] = {};	//en su variable, y con un valor conocido
			u32 etiquetas = 0, hechas = 0, dentro = 0;	//para contar los niveles de los saltos
			u32 base;	//desplazamiento de m_State

			Traduccion(CMIPS& ctx, Region& reg) : c(ctx), r(reg), base(static_cast<u32>(reinterpret_cast<u8*>(&ctx.m_State) - reinterpret_cast<u8*>(&ctx)))
			{
				for(u32 i = 0; i < r.bloques.size(); i++) indice.emplace(r.bloques[i].pc, i);
				entran.resize(r.bloques.size());
				visto.resize(r.bloques.size());
				etiquetas = static_cast<u32>(r.bloques.size()) * 2;
			}

			void E(u8 op, u32 desp) { O(op); U(2); U(base + desp); }	//acceso al estado, con la dirección debajo
			void Estado(u32 desp) { Lee(ESTADO); E(W_L32, desp); }
			static u32 Alto(u32 reg) { return GPR + reg * 16 + 4; }

			void R(u32 x)
			{
				if(!x) return I(0);
				if(fijos >> x & 1) return I(valor[x]);
				if(valen >> x & 1) return Lee(REG + x);
				Estado(GPR + x * 16);
				PonYLee(REG + x);
				valen |= 1u << x;
			}
			//Entre los dos, el valor
			void Va() { Lee(ESTADO); }
			void Queda(u32 x)
			{
				PonYLee(REG + x);
				E(W_E32, GPR + x * 16);
				valen |= 1u << x;
				fijos &= ~(1u << x);
			}
			void Fijo(u32 x, u32 v)
			{
				Va();
				I(v);
				Queda(x);
				fijos |= 1u << x;
				valor[x] = v;
			}
			bool Sabido(u32 x) const { return !x || (fijos >> x & 1); }
			u32 Valor(u32 x) const { return x ? valor[x] : 0; }

			//Niveles hasta la etiqueta de un bloque, hasta el bucle y hasta las tres salidas
			u32 A(u32 bloque) const { return bloque * 2 + 1 - hechas + dentro; }
			u32 Bucle() const { return etiquetas - hechas + dentro; }
			enum { SIN_CICLOS = 1, A_MEDIAS, FUERA };
			u32 Salida(u32 cual) const { return Bucle() + cual; }

			//Lo que no se puede hacer aquí: el intérprete sigue desde la instrucción i del bloque
			struct Sitio
			{
				u32 pc, i;
				bool hueco;	//la del hueco: SALTO lleva la condición, o el destino si va por un registro
				u32 si;
				int clase;	//0 fijo (o sin salto), 1 condición, 2 registro
			};
			Sitio donde = {};
			void AMedias()
			{
				if(donde.hueco)
				{
					Lee(ESTADO);
					Destino();
					E(W_E32, DEMORA);
				}
				I(donde.pc);
				Pon(SALE);
				I(donde.i + 1);
				Pon(T1);
				O(W_BR, Salida(A_MEDIAS));
			}
			//El destino del salto, como lo deja Play!: 1, sigue detrás
			void Destino()
			{
				if(donde.clase == 2) return Lee(SALTO);
				I(donde.si);
				if(donde.clase == 0) return;
				I(MIPS_INVALID_PC);
				Lee(SALTO);
				O(W_ELIGE);
			}

			void Direccion(u32 op)
			{
				const u32 rs = (op >> 21) & 31, con = static_cast<u32>(static_cast<s32>(static_cast<s16>(op)));
				if(Sabido(rs)) return I(Valor(rs) + con);
				R(rs);
				if(con)
				{
					I(con);
					O(W_SUMA);
				}
			}
			//Deja en la pila la dirección de verdad, con los bits bajos a cero según el tamaño, o sale. true: se ha salido siempre
			bool Memoria(u32 op, bool escribe, u32 tam, bool deja = true)
			{
				const u32 rs = (op >> 21) & 31, con = static_cast<u32>(static_cast<s32>(static_cast<s16>(op)));
				void** tabla = escribe ? c.m_pageLookupWrite : c.m_pageLookup;
				if(Sabido(rs))
				{
					const u32 d = Valor(rs) + con;
					auto p = static_cast<u8*>(tabla[d >> 12]);
					if(!p)
					{
						AMedias();
						return true;
					}
					if(deja) I(static_cast<u32>(reinterpret_cast<uintptr_t>(p)) + (d & (MIPS_PAGE_SIZE - tam)));
					return false;
				}
				Direccion(op);
				PonYLee(T1);
				I(12);
				O(W_SHR_U);
				I(2);
				O(W_SHL);
				const u32 t = static_cast<u32>(reinterpret_cast<uintptr_t>(tabla));
				I(Alta(t));
				O(W_SUMA);
				O(W_L32);
				U(2);
				U(Baja(t));
				PonYLee(T2);
				O(W_EQZ);
				CasiNunca();
				O(W_SI);
				O(0x40);
				dentro++;
				AMedias();
				dentro--;
				O(W_FIN);
				if(deja)
				{
					Lee(T2);
					Lee(T1);
					I(MIPS_PAGE_SIZE - tam);
					O(W_Y);
					O(W_SUMA);
				}
				return false;
			}
			void AccesoRam(u8 op) { O(op); U(0); U(0); }

			//Cada instrucción, como en IopInterprete.cpp. true: el bloque se ha acabado saliendo
			bool Una(u32 op, u32 pc)
			{
				if(!op) return false;
				const u32 rs = (op >> 21) & 31, rt = (op >> 16) & 31, rd = (op >> 11) & 31, sa = (op >> 6) & 31;
				const u32 con = static_cast<u32>(static_cast<s32>(static_cast<s16>(op))), sin = op & 0xFFFF;
				auto dos = [&](u8 w) {
					if(!rd) return;
					Va();
					R(rs);
					R(rt);
					O(w);
					Queda(rd);
				};
				auto gira = [&](u8 w, bool fijo) {
					if(!rd) return;
					Va();
					R(rt);
					if(fijo) I(sa);
					else R(rs);	//WebAssembly se queda con los 5 bits bajos, como el IOP
					O(w);
					Queda(rd);
				};
				auto inmediato = [&](u8 w, u32 v) {
					if(!rt) return;
					Va();
					R(rs);
					I(v);
					O(w);
					Queda(rt);
				};
				auto copiaAlto = [&](u32 de, u32 a) {
					Lee(ESTADO);
					Estado(de);
					E(W_E32, a);
				};
				auto condicion = [&](u8 w, bool conCero) {
					R(rs);
					if(conCero) I(0);
					else R(rt);
					O(w);
					Pon(SALTO);
				};
				switch(op >> 26)
				{
				case 0x00:
					switch(op & 0x3F)
					{
					case 0x00: gira(W_SHL, true); return false;
					case 0x02: gira(W_SHR_U, true); return false;
					case 0x03: gira(W_SHR_S, true); return false;
					case 0x04: gira(W_SHL, false); return false;
					case 0x06: gira(W_SHR_U, false); return false;
					case 0x07: gira(W_SHR_S, false); return false;
					case 0x08:
					case 0x09:
						R(rs);
						Pon(SALTO);
						if((op & 1) && rd) Fijo(rd, pc + 8);
						return false;
					case 0x0C: Excepcion(pc); return false;
					case 0x0D: case 0x0F: return false;
					case 0x10: case 0x12:
					{
						if(!rd) return false;
						const u32 de = (op & 0x3F) == 0x10 ? HI : LO;
						copiaAlto(de + 4, Alto(rd));
						Va();
						Estado(de);
						Queda(rd);
						return false;
					}
					case 0x11: case 0x13:
					{
						const u32 a = (op & 0x3F) == 0x11 ? HI : LO;
						Lee(ESTADO);
						R(rs);
						E(W_E32, a);
						copiaAlto(Alto(rs), a + 4);
						return false;
					}
					case 0x18: case 0x19:
					{
						const u8 ext = (op & 1) ? W_EXT_U : W_EXT_S;
						R(rs);
						O(ext);
						R(rt);
						O(ext);
						O(W_MUL64);
						Pon(LARGA);
						Lee(ESTADO);
						Lee(LARGA);
						O(W_BAJA);
						E(W_E32, LO);
						Lee(ESTADO);
						Lee(LARGA);
						L(32);
						O(W_SHR_U64);
						O(W_BAJA);
						E(W_E32, HI);
						if(!rd) return false;
						copiaAlto(LO + 4, Alto(rd));
						Va();
						Lee(LARGA);
						O(W_BAJA);
						Queda(rd);
						return false;
					}
					case 0x1A: case 0x1B: Divide(rs, rt, !(op & 1)); return false;
					case 0x20: case 0x21:
						if(rd && Sabido(rs) && Sabido(rt)) { Fijo(rd, Valor(rs) + Valor(rt)); return false; }
						if(rd && !rt) { Mueve(rd, rs); return false; }
						if(rd && !rs) { Mueve(rd, rt); return false; }
						dos(W_SUMA);
						return false;
					case 0x22: case 0x23: dos(W_RESTA); return false;
					case 0x24: dos(W_Y); return false;
					case 0x25:
						if(rd && !rt) { Mueve(rd, rs); return false; }
						if(rd && !rs) { Mueve(rd, rt); return false; }
						dos(W_O);
						return false;
					case 0x26: dos(W_OX); return false;
					case 0x27:
						if(!rd) return false;
						Va();
						R(rs);
						if(rt)
						{
							R(rt);
							O(W_O);
						}
						I(~0u);
						O(W_OX);
						Queda(rd);
						return false;
					case 0x2A: dos(W_LT_S); return false;
					case 0x2B: dos(W_LT_U); return false;
					}
					return false;
				case 0x01:
					if(rt & 16) Fijo(31, pc + 8);
					condicion((rt & 1) ? W_GE_S : W_LT_S, true);
					return false;
				case 0x03: Fijo(31, pc + 8); return false;
				case 0x02: return false;
				case 0x04: condicion(W_EQ, false); return false;
				case 0x05: condicion(W_NE, false); return false;
				case 0x06: condicion(W_LE_S, true); return false;
				case 0x07: condicion(W_GT_S, true); return false;
				case 0x08: case 0x09:
					if(!rt)
					{
						//Los módulos del IOP llaman así a las funciones de otros módulos
						if(!rs && (op >> 26) == 0x09) Excepcion(pc);
						return false;
					}
					if(Sabido(rs)) { Fijo(rt, Valor(rs) + con); return false; }
					if(!con) { Mueve(rt, rs); return false; }
					inmediato(W_SUMA, con);
					return false;
				case 0x0A: inmediato(W_LT_S, con); return false;
				case 0x0B: inmediato(W_LT_U, con); return false;
				case 0x0C: inmediato(W_Y, sin); return false;
				case 0x0D:
					if(rt && Sabido(rs)) { Fijo(rt, Valor(rs) | sin); return false; }
					inmediato(W_O, sin);
					return false;
				case 0x0E:
					if(!rt) return false;
					inmediato(W_OX, sin);
					copiaAlto(Alto(rs), Alto(rt));
					return false;
				case 0x0F:
					if(rt) Fijo(rt, sin << 16);
					return false;
				case 0x10:
					if(rs == 0)
					{
						Va();
						Estado(C0 + rd * 4);
						Queda(rt);
						return false;
					}
					Lee(ESTADO);
					R(rt);
					if(rd == CCOP_SCU::STATUS)
					{
						Estado(C0 + rd * 4);
						I(CMIPS::STATUS_EXL);
						O(W_Y);
						O(W_O);
					}
					E(W_E32, C0 + rd * 4);
					return false;

				case 0x20: case 0x21: case 0x23: case 0x24: case 0x25:
				{
					if(!rt) return false;
					static const u8 w[] = {W_L8S, W_L16S, 0, W_L32, W_L8U, W_L16U};
					const u32 k = (op >> 26) - 0x20, tam = k == 3 ? 4 : (k & 1) ? 2 : 1;
					if(Memoria(op, false, tam)) return true;
					AccesoRam(w[k]);
					Pon(T1);
					Va();
					Lee(T1);
					Queda(rt);
					return false;
				}
				case 0x22: case 0x26:
				{
					//Media palabra de cada vez
					if(!rt) return false;
					const bool izq = (op >> 26) == 0x22;
					if(Memoria(op, false, 4)) return true;
					AccesoRam(W_L32);
					Pon(T2);
					Va();
					Lee(T2);
					Giro(op, izq);
					O(izq ? W_SHL : W_SHR_U);
					R(rt);
					Mascara(op, izq, izq);
					O(W_Y);
					O(W_O);
					Queda(rt);
					return false;
				}
				case 0x28: case 0x29: case 0x2B:
				{
					const u32 k = (op >> 26) - 0x28, tam = k == 3 ? 4 : k + 1;
					//Antes de la dirección: leer un registro no cambia nada
					if(Memoria(op, true, tam)) return true;
					R(rt);
					AccesoRam(k == 3 ? W_E32 : k ? W_E16 : W_E8);
					return false;
				}
				case 0x2A: case 0x2E:
				{
					const bool izq = (op >> 26) == 0x2A;
					if(Memoria(op, true, 4)) return true;
					PonYLee(T2);
					Lee(T2);
					AccesoRam(W_L32);
					Mascara(op, izq, !izq);
					O(W_Y);
					R(rt);
					Giro(op, izq);
					O(izq ? W_SHR_U : W_SHL);
					O(W_O);
					AccesoRam(W_E32);
					return false;
				}
				}
				return false;
			}
			void Mueve(u32 a, u32 de)
			{
				if(Sabido(de)) return Fijo(a, Valor(de));
				Va();
				R(de);
				Queda(a);
			}
			//Los bits que se corre la palabra en LWL y SWL (3 - los dos bits bajos de la dirección) o en LWR y SWR
			void Giro(u32 op, bool izq)
			{
				Direccion(op);
				if(izq)
				{
					I(~0u);
					O(W_OX);
				}
				I(3);
				O(W_Y);
				I(3);
				O(W_SHL);
			}
			//Lo que se conserva: los bits bajos (o los altos) que no toca la instrucción
			void Mascara(u32 op, bool izq, bool bajos)
			{
				//LWL: (1 << giro) - 1. LWR: ~(~0 >> giro). SWL: ~(~0 >> giro). SWR: (1 << giro) - 1
				if(bajos)
				{
					I(1);
					Giro(op, izq);
					O(W_SHL);
					I(1);
					O(W_RESTA);
					return;
				}
				I(~0u);
				Giro(op, izq);
				O(W_SHR_U);
				I(~0u);
				O(W_OX);
			}
			void Divide(u32 rs, u32 rt, bool signo)
			{
				R(rs);
				Pon(T1);
				R(rt);
				PonYLee(T2);
				O(W_EQZ);
				CasiNunca();
				O(W_SI);
				O(0x40);
				Lee(ESTADO);
				if(signo)
				{
					I(1);
					I(~0u);
					Lee(T1);
					I(0);
					O(W_LT_S);
					O(W_ELIGE);
				}
				else I(~0u);
				E(W_E32, LO);
				Lee(ESTADO);
				Lee(T1);
				E(W_E32, HI);
				O(W_SINO);
				if(signo)
				{
					//El menor número entre -1 no cabe
					Lee(T1);
					I(0x80000000);
					O(W_EQ);
					Lee(T2);
					I(~0u);
					O(W_EQ);
					O(W_Y);
					CasiNunca();
					O(W_SI);
					O(0x40);
					Lee(ESTADO);
					I(0x80000000);
					E(W_E32, LO);
					Lee(ESTADO);
					I(0);
					E(W_E32, HI);
					O(W_SINO);
				}
				Lee(ESTADO);
				Lee(T1);
				Lee(T2);
				O(signo ? W_DIV_S : W_DIV_U);
				E(W_E32, LO);
				Lee(ESTADO);
				Lee(T1);
				Lee(T2);
				O(signo ? W_RESTO_S : W_RESTO_U);
				E(W_E32, HI);
				if(signo) O(W_FIN);
				O(W_FIN);
			}
			void Excepcion(u32 pc)
			{
				Lee(ESTADO);
				I(pc);
				E(W_E32, C0 + CCOP_SCU::EPC * 4);
				Lee(ESTADO);
				I(MIPS_EXCEPTION_SYSCALL);
				E(W_E32, EXC);
			}

			//El paso de un bloque a otro
			void Arista(u32 pc, u32 yo)
			{
				auto it = indice.find(pc);
				if(it == indice.end())
				{
					I(pc);
					Pon(SALE);
					O(W_BR, Salida(FUERA));
				}
				else if(it->second > yo)
				{
					Llega(it->second);
					O(W_BR, A(it->second));
				}
				else
				{
					I(it->second);
					Pon(ENTRADA);
					O(W_BR, Bucle());
				}
			}
			void Llega(u32 k)
			{
				entran[k] = visto[k] ? entran[k] & valen : valen;
				visto[k] = true;
			}

			void HazBloque(u32 yo, const u32* codigo)
			{
				const u32 pc = r.bloques[yo].pc, n = r.bloques[yo].n;
				//Quien entra por aquí desde fuera, o desde más abajo, trae los registros en la memoria
				O(W_FIN);
				hechas++;
				const u32 e = visto[yo] ? entran[yo] : 0;
				for(u32 x = 1; x < 32; x++)
					if(e >> x & 1)
					{
						Estado(GPR + x * 16);
						Pon(REG + x);
					}
				O(W_FIN);
				hechas++;
				valen = e;
				fijos = 0;
				//El salto y su hueco
				u32 s = n;
				if(n >= 2 && Salta(codigo[n - 2])) s = n - 2;
				else if(Salta(codigo[n - 1])) s = n - 1;
				const u32 opS = s < n ? codigo[s] : 0, pcS = pc + s * 4;
				donde = {pc, 0, false, pc + n * 4, 0};
				bool vuelve = false;	//un bloque que salta a su principio: con su propio bucle
				bool llama = false;
				if(s < n)
				{
					const u32 p = opS >> 26;
					if(p == 0) donde.clase = 2;
					else if(p == 2 || p == 3) donde.si = (pcS & 0xF0000000) | (opS & 0x03FFFFFF) << 2;
					else
					{
						donde.clase = 1;
						donde.si = pcS + 4 + (static_cast<u32>(static_cast<s32>(static_cast<s16>(opS))) << 2);
						vuelve = donde.si == pc;
					}
				}
				if(vuelve)
				{
					O(W_BUCLE);
					O(0x40);
					dentro++;
				}
				bool fin = false;
				for(u32 i = 0; i < n && !fin; i++)
				{
					donde.i = i;
					donde.hueco = s < n && i == s + 1;
					if((codigo[i] & 0xFC00003F) == 0x0000000C || (codigo[i] >> 16) == 0x2400) llama = true;
					fin = Una(codigo[i], pc + i * 4);
				}
				if(!fin) Acaba(yo, pc, n, vuelve, llama);
				if(vuelve)
				{
					O(W_FIN);
					dentro--;
					O(W_INALCANZABLE);
				}
			}
			void Acaba(u32 yo, u32 pc, u32 n, bool vuelve, bool llama)
			{
				const u32 sigue = pc + n * 4;
				auto adonde = [&] {
					if(donde.clase == 2) return Lee(SALTO);
					I(donde.si);
					if(donde.clase == 0) return;
					I(sigue);
					Lee(SALTO);
					O(W_ELIGE);
				};
				Lee(QUEDAN);
				I(n);
				O(W_RESTA);
				PonYLee(QUEDAN);
				I(0);
				O(W_LE_S);
				if(llama)
				{
					//La excepción ya está puesta: solo falta decir si además se han acabado los ciclos
					Pon(T1);
					Lee(ESTADO);
					Lee(T1);
					I(7);
					O(W_SHL);
					I(MIPS_EXCEPTION_SYSCALL);
					O(W_O);
					E(W_E32, EXC);
					adonde();
					Pon(SALE);
					O(W_BR, Salida(FUERA));
					return;
				}
				CasiNunca();
				O(W_SI);
				O(0x40);
				dentro++;
				adonde();
				Pon(SALE);
				O(W_BR, Salida(SIN_CICLOS));
				dentro--;
				O(W_FIN);
				if(donde.clase == 0) return Arista(donde.si, yo);
				if(donde.clase == 1)
				{
					if(vuelve)
					{
						Lee(SALTO);
						O(W_BR_SI, 0);
						return Arista(sigue, yo);
					}
					Lee(SALTO);
					auto it = indice.find(donde.si);
					if(it != indice.end() && it->second > yo)
					{
						Llega(it->second);
						O(W_BR_SI, A(it->second));
					}
					else
					{
						O(W_SI);
						O(0x40);
						dentro++;
						Arista(donde.si, yo);
						dentro--;
						O(W_FIN);
					}
					return Arista(sigue, yo);
				}
				//Por un registro (casi siempre, la vuelta de una función): si el destino está en esta región, sin salir
				Lee(SALTO);
				I(~(TAM - 4));
				O(W_Y);
				O(W_EQZ);
				O(W_SI);
				O(0x40);
				dentro++;
				Lee(SALTO);
				I(12);
				O(W_SHR_U);
				I(2);
				O(W_SHL);
				const u32 t = static_cast<u32>(reinterpret_cast<uintptr_t>(s_paginas));
				I(Alta(t));
				O(W_SUMA);
				O(W_L32);
				U(2);
				U(Baja(t));
				Lee(SALTO);
				I(0xFFC);
				O(W_Y);
				O(W_SUMA);
				O(W_L32);
				U(2);
				U(0);
				PonYLee(T1);
				I(10);
				O(W_SHR_U);
				I(REGION >> 10 | r.casilla);
				O(W_EQ);
				O(W_SI);
				O(0x40);
				dentro++;
				Lee(T1);
				I(1023);
				O(W_Y);
				Pon(ENTRADA);
				O(W_BR, Bucle());
				dentro--;
				O(W_FIN);
				dentro--;
				O(W_FIN);
				Lee(SALTO);
				Pon(SALE);
				O(W_BR, Salida(FUERA));
			}

			void Haz()
			{
				const u32 n = static_cast<u32>(r.bloques.size());
				Estado(CICLOS);
				Pon(QUEDAN);
				for(int i = 0; i < 3; i++) { O(W_BLOQUE); O(0x40); }
				O(W_BUCLE);
				O(0x40);
				for(u32 i = 0; i < n * 2; i++) { O(W_BLOQUE); O(0x40); }
				Lee(ENTRADA);
				O(W_BR_TABLA);
				U(n - 1);
				for(u32 i = 0; i < n; i++) U(i * 2);
				const u32* v = r.codigo.data();
				for(u32 i = 0; i < n; i++)
				{
					HazBloque(i, v);
					v += r.bloques[i].n;
				}
				O(W_FIN);
				O(W_INALCANZABLE);
				O(W_FIN);
				//Sin ciclos
				Lee(ESTADO);
				I(MIPS_EXCEPTION_STATUS_QUOTADONE);
				E(W_E32, EXC);
				O(W_BR, 1);
				O(W_FIN);
				//A medias
				auto deja = [&] {
					Lee(ESTADO);
					Lee(SALE);
					E(W_E32, PC);
					Lee(ESTADO);
					Lee(QUEDAN);
					E(W_E32, CICLOS);
				};
				deja();
				Lee(T1);
				O(W_VUELVE);
				O(W_FIN);
				deja();
				I(0);
				O(W_FIN);
			}
		};
	}

	//El módulo con una tanda de regiones
	static bool Modulo(const std::vector<std::unique_ptr<Traduccion>>& f)
	{
		static const bool compartida = puchi_iop_compartida();
		const u32 n = static_cast<u32>(f.size());
		PuchiEe::Codigo m, s;
		m.b = {0, 'a', 's', 'm', 1, 0, 0, 0};
		s.b = {1, 0x60, 2, I32, I32, 1, I32};
		m.Seccion(1, s);
		s.b.clear();
		s.U(1);
		s.Nombre("e");
		s.Nombre("m");
		s.O(2);
		s.O(compartida ? 3 : 0);
		s.U(1);
		if(compartida) s.U(65536);
		m.Seccion(2, s);
		s.b.clear();
		s.U(n);
		for(u32 i = 0; i < n; i++) s.U(0);
		m.Seccion(3, s);
		s.b.clear();
		s.U(n);
		std::vector<u32> casillas;
		for(u32 i = 0; i < n; i++)
		{
			char nom[12];
			snprintf(nom, sizeof(nom), "f%u", static_cast<unsigned>(i));
			s.Nombre(nom);
			s.O(0);
			s.U(i);
			casillas.push_back(f[i]->r.casilla);
		}
		m.Seccion(7, s);
		//Las variables: las de paso y los registros, de 32 bits, y una de 64
		static const u8 variables[] = {2, Traduccion::LARGA - 2, I32, 1, I64};
		std::vector<std::pair<const PuchiEe::Codigo*, u32>> pistas;
		for(auto& t : f) pistas.emplace_back(t.get(), static_cast<u32>(sizeof(variables)));
		Pistas(m, pistas, 0);
		s.b.clear();
		s.U(n);
		for(auto& t : f)
		{
			PuchiEe::Codigo fn;
			fn.b.assign(variables, variables + sizeof(variables));
			fn.Mete(*t);
			s.Trozo(fn);
			t->r.kb = static_cast<u32>(t->b.size() + 1023) / 1024;
			s_kb += t->r.kb;
		}
		m.Seccion(10, s);
#ifdef PUCHI_EE_COMPARA
		//Banco de pruebas: el nombre de cada región, para los perfiles
		s.b.clear();
		s.Nombre("name");
		PuchiEe::Codigo nombres;
		nombres.U(n);
		for(u32 i = 0; i < n; i++)
		{
			char nom[20];
			snprintf(nom, sizeof(nom), "iop_%06x", static_cast<unsigned>(f[i]->r.bloques[0].pc));
			nombres.U(i);
			nombres.Nombre(nom);
		}
		s.Seccion(1, nombres);
		m.Seccion(0, s);
#endif
		g_medidas.modulos++;
		g_medidas.kb += static_cast<uint32>(m.b.size() / 1024);
#ifdef PUCHI_EE_COMPARA
		if(g_rompe && g_medidas.modulos % g_rompe == 0) return false;
#endif
		auto pide = [&]() { return puchi_iop_modulo(m.b.data(), static_cast<int>(m.b.size()), casillas.data(), static_cast<int>(n)); };
		int bien = pide();
		if(bien < 0 && PuchiEe::HazSitio() && (bien = pide()) < 0) PuchiEe::SigueSinSitio();
		return bien > 0;
	}

	//Los bloques a los que se llega desde el primero sin salir de lo que ya se ha ejecutado alguna vez y no está en otra
	//región, en un orden en el que casi todos los saltos van hacia delante
	static std::unique_ptr<Region> Forma(CMIPS& c, u32 pc)
	{
		auto r = std::make_unique<Region>();
		std::vector<Bloque> orden;
		std::unordered_map<u32, u32> largo;
		u32 instrucciones = 0;
		struct Paso { u32 pc, sig[2], cuantos, cual; };
		std::vector<Paso> pila;
		auto entra = [&](u32 d) {
			if(d >= TAM || (d & 3) || largo.count(d) || largo.size() >= MAX_BLOQUES || instrucciones >= MAX_INSTRUCCIONES) return;
			const u32 q = Que(d);
			if(!(q & VISTO) || (q & REGION)) return;
			const u32 n = Largo(c, d);
			if(!n) return;
			largo.emplace(d, n);
			instrucciones += n;
			auto* p = Texto(c, d);
			Paso x = {d, {}, 0, 0};
			const u32 sigue = d + n * 4;
			u32 s = n;
			if(n >= 2 && Salta(p[n - 2])) s = n - 2;
			else if(Salta(p[n - 1])) s = n - 1;
			//Lo que se visita lo último queda el primero en el orden
			if(s == n) x.sig[x.cuantos++] = sigue;
			else
			{
				const u32 op = p[s], k = op >> 26, pcS = d + s * 4;
				if(k == 2) x.sig[x.cuantos++] = (op & 0x03FFFFFF) << 2;
				else if(k == 3 || (k == 0 && (op & 0x3F) == 9))
				{
					x.sig[x.cuantos++] = sigue;
					if(k == 3) x.sig[x.cuantos++] = (op & 0x03FFFFFF) << 2;
				}
				else if(k)
				{
					x.sig[x.cuantos++] = pcS + 4 + (static_cast<u32>(static_cast<s32>(static_cast<s16>(op))) << 2);
					x.sig[x.cuantos++] = sigue;
				}
			}
			pila.push_back(x);
		};
		entra(pc);
		while(!pila.empty())
		{
			auto& x = pila.back();
			if(x.cual < x.cuantos)
			{
				const u32 d = x.sig[x.cual++];
				entra(d);
				continue;
			}
			orden.push_back({x.pc, largo[x.pc]});
			pila.pop_back();
		}
		if(orden.empty()) return nullptr;
		r->bloques.assign(orden.rbegin(), orden.rend());
		for(auto& b : r->bloques)
		{
			auto* p = Texto(c, b.pc);
			r->codigo.insert(r->codigo.end(), p, p + b.n);
		}
		r->puesta = false;
		r->kb = 0;
		return r;
	}

	static void Traduce(CMIPS& c)
	{
		const double t0 = emscripten_get_now();
		//Sin sitio: fuera las que se quitaron y no han vuelto a hacer falta, que son de módulos que el juego ya no tiene
		if(s_kb >= g_topeKb)
			for(size_t i = s_regiones.size(); i-- > 0;)
				if(!s_regiones[i]->puesta) Tira(s_regiones[i].get());
		std::vector<std::unique_ptr<Region>> nuevas;
		std::vector<std::unique_ptr<Traduccion>> f;
		size_t vistos = 0;
		for(; vistos < s_calientes.size() && f.size() < MAX_TANDA && s_kb < g_topeKb; vistos++)
		{
			const u32 pc = s_calientes[vistos];
			//Ya dentro de otra, o su código ha cambiado mientras esperaba
			if(!(Que(pc) & VISTO) || (Que(pc) & REGION)) continue;
			auto r = Forma(c, pc);
			if(!r) continue;
			r->casilla = Casilla();
			auto t = std::make_unique<Traduccion>(c, *r);
			t->Haz();
			g_medidas.instrucciones += static_cast<uint32>(r->codigo.size());
			//Desde ya, para que las siguientes no la repitan
			Pon(r.get());
			nuevas.push_back(std::move(r));
			f.push_back(std::move(t));
		}
		//Las que no han cabido en este módulo, para el siguiente
		if(s_kb >= g_topeKb) vistos = s_calientes.size();
		s_calientes.erase(s_calientes.begin(), s_calientes.begin() + static_cast<std::ptrdiff_t>(vistos));
		s_espera = 0;
		if(f.empty()) return;
		if(!Modulo(f))
		{
			//Sin sitio para más código: lo de siempre, con el intérprete
			s_fallos++;
			for(auto& r : nuevas)
			{
				Quita(r.get());
				s_regiones.push_back(std::move(r));
				Tira(s_regiones.back().get());
			}
			return;
		}
		s_fallos = 0;
		g_medidas.regiones += static_cast<uint32>(f.size());
		for(auto& r : nuevas) s_regiones.push_back(std::move(r));
		g_medidas.ms += emscripten_get_now() - t0;
	}

	bool Corre(CMIPS& c)
	{
		auto& s = c.m_State;
		if(!s_paginas[0]) Vacia();
		//Pocos módulos: se espera a que haya varias regiones, o un rato
		if(!s_calientes.empty() && (++s_espera > g_paciencia || s_calientes.size() >= MAX_TANDA)) Traduce(c);
		u32 pasos = 0, interpretados = 0;
		bool sabe = true;
		do
		{
			const u32 pc = s.nPC;
			if(pc & ~(TAM - 4)) { sabe = false; break; }
			const u32 q = s_paginas[pc >> 12][pc >> 2 & 1023];
			pasos++;
			if(q & REGION)
			{
				const u32 resto = reinterpret_cast<u32 (*)(CMIPS*, u32)>(static_cast<uintptr_t>(q >> 10 & 0x1FFFFF))(&c, q & 1023);
				if(resto) Interpreta(c, resto - 1);
				continue;
			}
			if(q & VISTO)
			{
				u32& veces = s_paginas[pc >> 12][pc >> 2 & 1023];
				if((q & VECES) != VECES) veces++;
				if((q & VECES) == g_calor && s_fallos < FALLOS_MAX) s_calientes.push_back(pc);
				interpretados++;
				Interpreta(c, 0);
				continue;
			}
			if(q & DE_PLAY) { sabe = false; break; }
			Mira(c, pc);
			pasos--;
		} while(!s.nHasException);
		g_medidas.entradas += pasos;
		g_medidas.interpretados += interpretados;
		const u32 antes = g_puchiBloquesIop.load(std::memory_order_relaxed), ahora = antes + pasos;
		g_puchiBloquesIop.store(ahora, std::memory_order_relaxed);
		if((antes ^ ahora) >> 8) PuchiMuestrearBloqueIop(s.nPC);
		return sabe;
	}
}
