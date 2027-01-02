/* PuchiEmulator: bucle del procesador principal de la PlayStation 2 con el traductor propio. Busca lo que toca
 * ejecutar en la dirección actual: una región traducida, un bloque en el intérprete o un bloque de los que hace Play!. */
#include "EeEmisor.h"
#include "EeTraductor.h"
#include "VuTraductor.h"
#include "COP_SCU.h"
#include <algorithm>
#include <cstring>
#include <emscripten.h>
#include <unordered_map>
#include "MIPSArchitecture.h"
#include "ee/EeExecutor.h"
#include "Ps2Const.h"

namespace PuchiEe
{
	bool g_activo = false;
	Opciones g_opciones;
	Medidas g_medidas;
	CMIPS* g_ctx = nullptr;
	u8* g_ram = nullptr;
	const u8* g_bios = nullptr;
	static bool (*g_pendiente)(void*) = nullptr;
	static u32 g_generacion = 0;	//veces que se ha empezado de cero
	static void* g_consola = nullptr;
	static CEeExecutor* g_ejecutor = nullptr;

	static constexpr u32 PAGINAS = TAM_CODIGO >> 12;
	static Bloque** g_paginas[PAGINAS];
	static u32 g_codigo[TAM_CODIGO / 4 / 32];	//un bit por palabra que es código
	static u32 g_escriturasSueltas[PAGINAS];
	std::vector<std::unique_ptr<Region>> g_regiones;
	static std::vector<Bloque*> g_basura;	//quitados con el procesador en marcha
	static void Aprende(const Bloque& b, bool siempre = false);
	static void Recuerda(Bloque& b);
	static bool g_sabeBanderas = false;	//el juego lee las banderas de la unidad vectorial: calcularlas desde el principio

	//---- RAM sin código, en trozos de 64 KB: -1 si ni ese ni los de los lados tienen páginas protegidas (v0.116.0) ----

	s8 g_ramLibre[0x10000];
	u8 g_pisado[0x10000];
	static u32 g_protegidas = 0;	//veces que un trozo ha dejado de estar libre
	static bool g_libreLista = false;

	static void MiraLibre(u32 b)
	{
		if(b == 0 || b >= TAM_MEMORIA / 0x10000 - 1) return;
		s8 libre = -1;
		for(u32 p = (b - 1) * 16; p < (b + 2) * 16; p++)
			if(!g_ctx->m_pageLookupWrite[p]) { libre = 0; break; }
		//Las regiones a medias que lo hayan mirado antes tienen que volver a empezar
		if(g_ramLibre[b] && !libre) g_protegidas++;
		g_ramLibre[b] = libre;
	}
	void PaginasCambian(u32 desde, u32 hasta)
	{
		if(!g_ctx || !g_libreLista || desde >= hasta) return;
		for(u32 b = desde < 0x10000 ? 0 : (desde >> 16) - 1; b <= ((hasta - 1) >> 16) + 1; b++) MiraLibre(b);
	}

	void Ajusta(int cual, int valor)
	{
		switch(cual)
		{
		case 20: g_activo = valor != 0; break;
		case 21: g_opciones.exacto = static_cast<u32>(valor); break;
		case 22: g_opciones.umbral = static_cast<u32>(valor); break;
		case 23: g_opciones.regiones = valor != 0; break;
		case 24: g_opciones.maxInstrucciones = static_cast<u32>(valor); break;
		case 42: g_opciones.bases = valor != 0; break;
		case 55: g_opciones.salidas = valor != 0; break;
		case 59: g_opciones.copias = valor != 0; break;
		case 60: g_opciones.directas = valor != 0; break;
		case 99: g_opciones.base = valor != 0; break;
		case 79: g_opciones.olvida = static_cast<u32>(std::max(valor, 0)); break;
		case 78: g_opciones.parte = std::min(std::max(valor, 0), 2000); break;
		case 77: g_opciones.casos = std::min(std::max(valor, 6), 128); break;
		case 75: g_opciones.huecos = valor != 0; break;
		case 111: g_opciones.sueltas = static_cast<u32>(valor); break;
		case 113: g_fpuEntera = valor != 0; break;
		case 61: g_opciones.tanda = std::max(valor, 1); break;
		case 54: g_pistas = valor != 0; break;
		case 43: g_opciones.porciones = valor != 0; break;
		case 44: g_opciones.hondo = static_cast<u32>(valor); break;
		case 39: g_opciones.enLinea = static_cast<u32>(valor); break;
		case 40: g_opciones.enLineaTotal = static_cast<u32>(valor); break;
		case 122: g_opciones.maxBytes = static_cast<u32>(valor); break;
		case 123: g_opciones.paciencia = static_cast<u32>(valor); break;
		case 41: g_opciones.enLineaHondo = static_cast<u32>(valor); break;
		case 35: g_opciones.dentro = static_cast<u32>(valor); break;
		case 36: g_opciones.lote = static_cast<u32>(valor) & 0xFF; if(valor >> 8) g_opciones.esperaLote = static_cast<u32>(valor) >> 8; break;
		case 37: g_opciones.enSitio = static_cast<u32>(valor); break;
		case 25: g_opciones.banderas = g_banderasVu = valor != 0; break;
		case 26: g_opciones.comparar = valor != 0; break;
		case 27: g_opciones.presupuesto = valor != 0; break;
		}
	}

	void Inicia(CEeExecutor& ejecutor, CMIPS& ctx, u8* ram)
	{
		g_ejecutor = &ejecutor;
		g_ctx = &ctx;
		g_ram = ram;
		g_libreLista = false;
	}

	void PonConsola(const u8* bios, bool (*pendiente)(void*), void* consola)
	{
		g_bios = bios;
		g_pendiente = pendiente;
		g_consola = consola;
	}
	static bool (*g_enSuSitio)(void*, bool) = nullptr;
	void PonEnSuSitio(bool (*hace)(void*, bool)) { g_enSuSitio = hace; }
	bool EnSuSitio(bool sistema) { return g_enSuSitio && g_enSuSitio(g_consola, sistema); }

	bool g_vu0Espera = false, g_ctc2Avisa = false;
	static bool g_quitarTodo = false;
	static bool (*g_senal)(void*) = nullptr;
	void PonSenal(bool (*hace)(void*)) { g_senal = hace; }
	void Senal() { if(g_senal) g_senal(g_consola); }
	bool AvisaCtc2()
	{
		if(g_ctc2Avisa) return false;
		return g_ctc2Avisa = g_quitarTodo = true;
	}

	//---- Porciones sin salir (v0.116.0) ----
	//
	//El procesador trabaja a porciones de 4.800 ciclos y, entre una y otra, avanzan las demás partes de la consola. Al
	//acabarse los ciclos, la región salía al bucle de fuera, y con ella todas las que la habían llamado: después se volvía
	//a la de dentro y, según iban acabando, a cada una de las otras, por la dirección de vuelta. Lo mismo con cada
	//interrupción. En Los Simpson, 13.000 entradas por campo, y cada sitio al que se volvía acababa siendo una región más,
	//con su copia del código. Ahora la región deja sus registros en su sitio, llama a la consola (CPS2VM::PuchiPorcion),
	//que ejecuta ahí mismo la interrupción si la hay, y sigue donde estaba

	static s32 (*g_porcion)(void*, s32) = nullptr;
	static void* g_porcionDe = nullptr;
	static u32 g_colaEspera = 0;	//porciones que lleva esperando la tanda
	static s32 g_desde = 0;	//ciclos al entrar en la región o al empezar esta porción, para la medida
	static u32 g_dentro = 0;	//veces que está Ejecuta, una dentro de otra
	static bool g_sale = false;	//las regiones salen, y se sigue en g_saleA
	static u32 g_saleA = 0;
	static constexpr u32 HONDO_DENTRO = 24;	//llamadas que caben en lo que se ejecuta dentro de una porción
	void PonPorcion(int32_t (*hace)(void*, int32_t), void* de)
	{
		g_porcion = hace;
		g_porcionDe = de;
	}
	s32 Porcion(s32 ciclos, u32 pc)
	{
		//En negativo: tiene que salir (Corta)
		if(ciclos <= -0x20000000 || !g_porcion || g_ctx->m_State.nHasException) return ciclos;
		auto& e = g_ctx->m_State;
		e.nPC = pc;
		const s32 desde = g_desde;
		const u32 cambios = g_cambios + g_protegidas;
		g_medidas.enRegiones += static_cast<u32>(desde - ciclos);
		PuchiMuestrearBloque(pc & 0x1FFFFFFF);
		g_colaEspera++;
		const s32 r = g_porcion(g_porcionDe, ciclos);
		if(r == INT32_MIN)
		{
			g_medidas.enRegiones -= static_cast<u32>(desde - ciclos);
			g_desde = desde;
			return ciclos;	//no ha hecho nada
		}
		g_desde = r;
		if(r <= 0)
		{
			g_sale = true;
			g_saleA = e.nPC;
			return Corta(0);
		}
		g_medidas.porciones++;
		return g_cambios + g_protegidas != cambios ? Corta(r) : r;
	}

	bool HayInterrupcion()
	{
		//Las condiciones de CPS2OS::HandleInterrupt
		constexpr u32 abiertas = CMIPS::STATUS_IE | CMIPS::STATUS_EIE;
		const u32 status = g_ctx->m_State.nCOP0[CCOP_SCU::STATUS];
		return (status & abiertas) == abiertas && !(status & CMIPS::STATUS_EXL) && g_pendiente(g_consola);
	}

	Bloque* BuscaBloque(u32 f)
	{
		Bloque** p = g_paginas[f >> 12];
		return p ? p[(f & 0xFFF) >> 2] : nullptr;
	}

	void Marca(u32 ini, u32 fin)
	{
		for(u32 a = ini; a < fin && a < TAM_RAM; a += 4) g_codigo[a >> 7] |= 1u << ((a >> 2) & 31);
	}

	bool HayCodigo(u32 ini, u32 fin)
	{
		for(u32 a = ini & ~3u; a < fin && a < TAM_RAM; a += 4)
		{
			if((a & 127) == 0 && a + 128 <= fin && g_codigo[a >> 7] == 0)
			{
				a += 124;
				continue;
			}
			if(g_codigo[a >> 7] & (1u << ((a >> 2) & 31))) return true;
		}
		return false;
	}

	//---- La reserva (v0.133.0) ----
	//
	//Una región que se quita, porque se ha escrito en su código o se ha cargado un estado, no se tira: se guarda, con la suma
	//de sus instrucciones. Si más tarde vuelve a haber lo mismo en esas direcciones, se pone otra vez y ya está. Cargar el
	//guardado rápido rehacía unas cinco mil, y lo peor no era el tiempo: Safari no suelta el código viejo hasta que recoge la
	//basura, en este hilo casi nunca lo hace, y tras unas cuantas cargas contesta que no le queda sitio («Out of executable
	//memory»). Desde ahí, nada nuevo se traducía y el juego iba a la tercera parte (Los Simpson, registro del 24/12)

	static std::unordered_multimap<u32, std::unique_ptr<Region>> g_reserva;	//por la dirección del programa
	static constexpr u64 RESERVA_NORMAL = 20 << 20, RESERVA_JUSTA = 6 << 20;	//en bytes de WebAssembly
	static u64 g_enReserva = 0, g_maxReserva = RESERVA_NORMAL;
	static u32 g_quitadas = 0;	//para saber cuál lleva más tiempo
	static constexpr double KB_LIMPIA = 6 * 1024;
	static double g_kbLimpio = 0;	//lo que se llevaba traducido la última vez que se pidió a Safari que soltara lo viejo

	//Solo la quita de la lista de las vivas: quien recorre la lista por su posición tiene otra en el mismo sitio
	static void QuitaRegion(Region& r, bool guarda = true, std::unique_ptr<Region>* fuera = nullptr)
	{
		if(Bloque* b = BuscaBloque(r.entrada); b && b->region == &r)
		{
			Aprende(*b);
			b->region = nullptr;
			b->casilla = 0;
			b->usos = 0;
			b->enCola = false;
			b->guardada = guarda;
		}
		for(u32 ini : r.propios)
			if(Bloque* x = ini == r.entrada ? nullptr : BuscaBloque(ini); x && x->dentro)
			{
				//Mientras cuenta como de una región: al cargar un estado se quitan antes las regiones que los bloques, y lo que
				//se sabía de los de dentro se perdía (v0.230.0)
				Aprende(*x);
				x->dentro--;
			}
		r.viva = false;
		g_medidas.invalidadas++;
		g_medidas.regionesVivas--;
		SueltaRegion(r);
		const u32 sitio = r.sitio;
		auto suya = std::move(g_regiones[sitio]);
		if(sitio + 1 != g_regiones.size())
		{
			g_regiones[sitio] = std::move(g_regiones.back());
			g_regiones[sitio]->sitio = sitio;
		}
		g_regiones.pop_back();
		if(fuera)
		{
			*fuera = std::move(suya);
			return;
		}
		if(!guarda)
		{
			OlvidaRegion(*suya);
			return;
		}
		suya->cuando = ++g_quitadas;
		g_enReserva += suya->bytes;
		g_reserva.emplace(suya->virt, std::move(suya));
	}
	//Las que llevan más tiempo sin volver, hasta que la reserva quepa en `maximo`
	static void PodaReserva(u64 maximo)
	{
		if(g_enReserva <= maximo) return;
		std::vector<std::pair<u32, u32>> v;	//cuándo y lo que ocupa
		for(auto& [d, r] : g_reserva) v.push_back({r->cuando, r->bytes});
		std::sort(v.begin(), v.end());
		u32 hasta = 0;
		for(auto& [cuando, bytes] : v)
		{
			if(g_enReserva <= maximo / 4 * 3) break;
			g_enReserva -= bytes;
			hasta = cuando;
		}
		for(auto it = g_reserva.begin(); it != g_reserva.end();)
			if(it->second->cuando <= hasta)
			{
				OlvidaRegion(*it->second);
				it = g_reserva.erase(it);
			}
			else ++it;
	}
	//Si en la reserva hay una región para este bloque y su código es el que hay ahora en la memoria, la pone
	static bool Recupera(Bloque& b)
	{
		b.guardada = false;
		if(b.casilla || b.tipo != T_NORMAL) return false;
		auto [a, z] = g_reserva.equal_range(b.virt);
		for(; a != z; ++a)
		{
			Region& r = *a->second;
			if(r.entrada != b.ini || (g_banderasVu && !r.banderas) || SumaRegion(r) != r.suma) continue;
			//Sus bloques, preparados: así se sabe qué páginas tienen código
			for(u32 d : r.bloques) PreparaBloque(d);
			for(u32 ini : r.propios)
				if(Bloque* x = ini == r.entrada ? nullptr : BuscaBloque(ini)) x->dentro++;
			auto suya = std::move(a->second);
			g_reserva.erase(a);
			g_enReserva -= suya->bytes;
			suya->viva = true;
			suya->sitio = static_cast<u32>(g_regiones.size());
			b.region = suya.get();
			b.casilla = suya->casilla;
			b.enCola = false;
			PonRegion(*suya);
			g_regiones.push_back(std::move(suya));
			g_medidas.regionesVivas++;
			g_medidas.reactivadas++;
			return true;
		}
		return false;
	}

	//El juego lee las banderas de la unidad vectorial (CFC2 de STATUS o MAC): desde ahora se calculan, y lo que se
	//había traducido sin ellas no vale. Pocos juegos lo hacen, y calcularlas cuesta más que la propia operación
	static void ConBanderas(bool estado)
	{
		PuchiVu::LeenBanderas(estado);
		g_sabeBanderas = true;
		if(g_banderasVu) return;
		g_banderasVu = true;
		while(!g_regiones.empty()) QuitaRegion(*g_regiones.back(), false);
	}

	//Traducir para el juego: como mucho, una parte del tiempo. Lo que no cabe espera en el intérprete
	static double g_credito = 200, g_ultimoReloj = 0;
	static u32 g_saltar = 0;
	static bool HayTiempo()
	{
		if(!g_opciones.presupuesto) return true;
		if(g_saltar) { g_saltar--; return false; }
		const double t = emscripten_get_now();
		g_credito = std::min(g_credito + (t - g_ultimoReloj) * 0.4, 12.0 + (g_medidas.regiones < 200 ? 60 : 0));
		g_ultimoReloj = t;
		if(g_credito > 0) return true;
		g_saltar = 200;
		return false;
	}

	bool PaginaSuelta(u32 pagina)
	{
		const u32 n = ++g_escriturasSueltas[pagina >> 12];
		if(n < 256 || (n & (n - 1))) return false;
		if(Bloque** p = g_paginas[pagina >> 12])
			for(u32 i = 0; i < 1024; i++)
				if(p[i]) return false;
		//Un bloque puede empezar en la página anterior
		if(pagina)
			if(Bloque** p = g_paginas[(pagina >> 12) - 1])
				for(u32 i = 0; i < 1024; i++)
					if(p[i] && p[i]->Alcance() > pagina) return false;
		for(u32 a = pagina; a < pagina + 0x1000; a += 4)
			if(g_ejecutor->PuchiHayBloque(a)) return false;
		for(u32 a = pagina; a < pagina + 0x1000; a += 128) g_codigo[a >> 7] = 0;
		g_escriturasSueltas[pagina >> 12] = 0;
		return true;
	}

	static u64 g_olvidaDesde = 0;	//las porciones que se llevaban al cargar un estado: los bloques empiezan de nuevo a contar
	static void QuitaBloque(Bloque* b)
	{
		Aprende(*b);
		if(b->region) QuitaRegion(*b->region);
		g_paginas[b->ini >> 12][(b->ini & 0xFFF) >> 2] = nullptr;
		g_basura.push_back(b);
	}

	void Limpia(u32 ini, u32 fin)
	{
		if(!g_activo) return;
		fin = std::min(fin, TAM_RAM);
		if(ini >= fin) return;
		if(fin - ini > 0x100000) g_olvidaDesde = g_medidas.porciones;
		//Las regiones cubren también bloques que no empiezan en ellas
		if(HayCodigo(ini, fin))
			for(size_t i = 0; i < g_regiones.size();)
			{
				Region& r = *g_regiones[i];
				const bool toca = std::any_of(r.tramos.begin(), r.tramos.end(), [&](auto& t) { return t.first < fin && t.second > ini; });
				//Al quitarla, en su sitio queda otra sin mirar
				if(toca) QuitaRegion(r); else i++;
			}
		const u32 desde = ini > 0x1000 ? ini - 0x1000 : 0;
		for(u32 pag = desde >> 12; pag <= (fin - 1) >> 12; pag++)
		{
			Bloque** p = g_paginas[pag];
			if(!p) continue;
			for(u32 i = 0; i < 1024; i++)
				if(p[i] && p[i]->ini < fin && p[i]->Alcance() > ini) QuitaBloque(p[i]);
		}
		for(u32 a = ini & ~3u; a < fin; a += 4) g_codigo[a >> 7] &= ~(1u << ((a >> 2) & 31));
	}

	//Accesos que no han ido a donde decía su región, por su dirección. Con la instrucción: en ese sitio puede cargarse otro código
	struct Fallado { u32 op = 0, veces = 0; u8 va = 0; };
	static std::unordered_map<u32, Fallado> g_fallos;
	void Reinicia()
	{
		g_fallos.clear();
		for(auto& p : g_paginas)
		{
			if(!p) continue;
			for(u32 i = 0; i < 1024; i++)
				if(p[i])
				{
					Aprende(*p[i]);
					if(p[i]->region) SueltaRegion(*p[i]->region);
					delete p[i];
				}
			delete[] p;
			p = nullptr;
		}
		for(auto* b : g_basura) delete b;
		g_basura.clear();
		g_regiones.clear();
		g_reserva.clear();
		g_enReserva = 0;
		g_maxReserva = RESERVA_NORMAL;
		ReponSitio();
		g_kbLimpio = 0;
		memset(g_codigo, 0, sizeof(g_codigo));
		memset(g_escriturasSueltas, 0, sizeof(g_escriturasSueltas));
		g_medidas = Medidas();
		g_olvidaDesde = 0;
		g_banderasVu = g_opciones.banderas || g_sabeBanderas;
		g_credito = 200;
		g_ultimoReloj = emscripten_get_now();
		g_saltar = 0;
		ReiniciaTraductor();
		g_generacion++;
	}

	Bloque* PreparaBloque(u32 virt)
	{
		const u32 f = DirCodigo(virt);
		if(f >= TAM_CODIGO) return nullptr;
		if(Bloque* b = BuscaBloque(f)) return b;
		if(!g_libreLista)
		{
			g_libreLista = true;
			PaginasCambian(0, TAM_MEMORIA);
		}
		std::vector<Ins> v;
		s16 salto = -1;
		const u32 tope = f < TAM_RAM ? TAM_RAM : TAM_CODIGO;
		for(u32 a = f; a < tope && a - f < 0x1000; a += 4)
		{
			u32 op = Palabra(a);
			const Id id = Decodifica(op);
			v.push_back({static_cast<u16>(id), 0, 0, op});
			if(id == I_CFC2 && (RD(op) == 16 || RD(op) == 17)) ConBanderas(RD(op) == 16);
			if(EsSalto(id))
			{
				salto = static_cast<s16>(v.size() - 1);
				if(a + 4 < tope)
				{
					op = Palabra(a + 4);
					const Id h = Decodifica(op);
					//Un salto en el hueco no se hace, como en Play!
					if(!EsSalto(h)) v.push_back({static_cast<u16>(h), 1, 0, op});
					if(h == I_CFC2 && (RD(op) == 16 || RD(op) == 17)) ConBanderas(RD(op) == 16);
				}
				break;
			}
			if(g_usos[id] & CORTA) break;
		}
		auto* b = new Bloque;
		b->ini = f;
		b->virt = virt;
		b->n = static_cast<u32>(v.size());
		b->salto = salto;
		b->ins = std::make_unique<Ins[]>(v.size());
		std::copy(v.begin(), v.end(), b->ins.get());
		if(f < TAM_RAM) b->tipo = static_cast<Tipo>(g_ejecutor->PuchiTipoBloque(f, f + (b->n - 1) * 4, b->finEspera));
		if(b->tipo == T_EXACTO)
		{
			for(u32 i = 0; i < b->n; i++)
				if(b->ins[i].id == I_ADDS) b->ins[i].id = I_ADDSX; else if(b->ins[i].id == I_SUBS) b->ins[i].id = I_SUBSX;
			b->tipo = T_NORMAL;
		}
		if(b->tipo == T_PLAY) g_medidas.bloquesPlay++;
		Bloque**& p = g_paginas[f >> 12];
		if(!p)
		{
			p = new Bloque*[1024];
			memset(p, 0, 1024 * sizeof(Bloque*));
		}
		p[(f & 0xFFF) >> 2] = b;
		Recuerda(*b);
		b->guardada = !g_reserva.empty() && g_reserva.count(virt);
		Marca(f, b->Fin());
		if(f >= 0x100000 && f < TAM_RAM) g_ejecutor->PuchiProteger(f, b->n * 4, true);
		g_medidas.bloques++;
		return b;
	}

	__attribute__((noinline)) static void Interpreta(Bloque& b)
	{
		CMIPS& c = *g_ctx;
		auto& e = c.m_State;
		const u32 pc = e.nPC;
		Ins* ins = b.ins.get();
		auto mira = [&](Ins& i) {
			if(!(g_usos[i.id] & MEM)) return;
			const u32 dir = e.nGPR[RS(i.op)].nV0 + IMM(i.op);
			i.visto |= dir < TAM_RAM - 64 ? (g_ramLibre[dir >> 16] ? VISTO_RAM : VISTO_RAM | VISTO_PEGADA) : dir - 0x70000000 < 0x4000 - 64 ? VISTO_SPR : VISTO_OTRA;
		};
		u32 destino = MIPS_INVALID_PC;
		const u32 hasta = b.salto >= 0 ? static_cast<u32>(b.salto) : b.n;
		for(u32 i = 0; i < hasta; i++)
		{
			mira(ins[i]);
			Interpreta(c, static_cast<Id>(ins[i].id), ins[i].op, pc + i * 4);
		}
		if(b.salto >= 0)
		{
			const u32 i = static_cast<u32>(b.salto), op = ins[i].op, dir = pc + i * 4;
			const Id id = static_cast<Id>(ins[i].id);
			const bool salta = Salta(c, id, op);
			if(salta) destino = (id == I_JR || id == I_JALR) ? e.nGPR[RS(op)].nV0 : Destino(id, op, dir);
			if((id == I_JALR || (id == I_JR && RS(op) != 31)) && b.destinos.size() < (id == I_JR ? g_opciones.casos : 6) &&
			   std::find(b.destinos.begin(), b.destinos.end(), destino) == b.destinos.end()) b.destinos.push_back(destino);
			//Play! solo escribe los 32 bits bajos; la consola, los 64
			if(g_usos[id] & ERA) { e.nGPR[31].nV0 = dir + 8; e.nGPR[31].nV1 = 0; }
			if(id == I_JALR && RD(op)) { e.nGPR[RD(op)].nV0 = dir + 8; e.nGPR[RD(op)].nV1 = 0; }
			if(i + 1 < b.n) mira(ins[i + 1]);
			if(i + 1 < b.n && (salta || !(g_usos[id] & PROBABLE))) Interpreta(c, static_cast<Id>(ins[i + 1].id), ins[i + 1].op, dir + 4);
		}
		else if(e.nDelayedJumpAddr != MIPS_INVALID_PC) //ERET
		{
			destino = e.nDelayedJumpAddr;
			e.nDelayedJumpAddr = MIPS_INVALID_PC;
		}
		if(b.tipo == T_ESPERA) e.nHasException = MIPS_EXCEPTION_IDLE;
		e.cycleQuota -= static_cast<s32>(b.n);
		if(e.cycleQuota <= 0) e.nHasException |= MIPS_EXCEPTION_STATUS_QUOTADONE;
		e.nPC = destino != MIPS_INVALID_PC ? destino : pc + b.n * 4;
		//Las esperas no cuentan: la consola parada no es código sin traducir
		if(b.tipo != T_ESPERA) g_medidas.interpretadas += b.n;
	}

#ifdef PUCHI_EE_COMPARA
	//Hace el bloque en el intérprete y otra vez con la traducción de Play!, desde el mismo sitio, y compara
	u32 g_comparar = 0;
	static void Compara(Bloque& b)
	{
		auto& e = g_ctx->m_State;
		static MIPSSTATE antes, mio;
		bool raro = false;
		for(u32 i = 0; i < b.n; i++)
		{
			const u32 id = b.ins[i].id;
			raro |= id == I_VLQI || id == I_VSQI || id == I_VLQD || id == I_VSQD || id == I_VISWR || id == I_SWL || id == I_SWR || id == I_SDL || id == I_SDR || id == I_MFC0;
		}
		if(raro || b.tipo != T_NORMAL) { Interpreta(b); return; }
		//Una sola vuelta: Play! repite los bloques que saltan a sí mismos sin salir
		const s32 ciclos = e.cycleQuota;
		struct Fin { MIPSSTATE& e; s32 q; ~Fin() { e.cycleQuota += q - 1; if(e.cycleQuota > 0) e.nHasException &= ~MIPS_EXCEPTION_STATUS_QUOTADONE; } } fin{e, ciclos};
		e.cycleQuota = 1;
		antes = e;
		g_diario.clear();
		g_diarioActivo = true;
		g_diarioLento = false;
		Interpreta(b);
		g_diarioActivo = false;
		if(g_diarioLento) return;
		mio = e;
		std::vector<Diario> nuevo = g_diario;
		for(auto& d : nuevo) memcpy(d.b, d.p, 16);
		for(size_t i = g_diario.size(); i-- > 0;) memcpy(g_diario[i].p, g_diario[i].b, 16);
		e = antes;
		g_ejecutor->PuchiEjecutarBloque(Fisica(b.ini));
		mio.nCOP2T = e.nCOP2T; //variable auxiliar de Play!
		bool mal = memcmp(&mio, &e, sizeof(e)) != 0;
		for(auto& d : nuevo) if(memcmp(d.b, d.p, 16)) { mal = true; if(g_comparar < 4) printf("memoria distinta en %x\n", unsigned(d.p - g_ram)); }
		if(!mal) return;
		if(++g_comparar > 4) return;
		printf("--- distinto en %08x\n", b.virt);
		for(u32 i = 0; i < b.n; i++) printf("   %08x %-8s rs%u rt%u rd%u sa%u dest%x\n", b.ins[i].op, g_nombres[b.ins[i].id], RS(b.ins[i].op), RT(b.ins[i].op), RD(b.ins[i].op), SA(b.ins[i].op), (b.ins[i].op >> 21) & 15);
		const u32* x = reinterpret_cast<const u32*>(&mio); const u32* y = reinterpret_cast<const u32*>(&e); const u32* z = reinterpret_cast<const u32*>(&antes);
		for(u32 i = 0; i < sizeof(e) / 4; i++)
			if(x[i] != y[i])
			{
				const u32 o = i * 4;
				char n[40];
				if(o >= offsetof(MIPSSTATE, nGPR) && o < offsetof(MIPSSTATE, nHI)) sprintf(n, "r%u.%u", (o - (u32)offsetof(MIPSSTATE, nGPR)) / 16, (o / 4) & 3);
				else if(o >= offsetof(MIPSSTATE, nCOP1) && o < offsetof(MIPSSTATE, nCOP1A)) sprintf(n, "f%u", (o - (u32)offsetof(MIPSSTATE, nCOP1)) / 4);
				else if(o >= offsetof(MIPSSTATE, nCOP2) && o < offsetof(MIPSSTATE, nCOP2A)) sprintf(n, "vf%u.%u", (o - (u32)offsetof(MIPSSTATE, nCOP2)) / 16, (o / 4) & 3);
				else sprintf(n, "+%x (pipeMac %x sticky %x clip %x q %x)", o, (u32)offsetof(MIPSSTATE, pipeMac), (u32)offsetof(MIPSSTATE, pipeSticky), (u32)offsetof(MIPSSTATE, pipeClip), (u32)offsetof(MIPSSTATE, nCOP2Q));
				printf("     %s: antes %08x, yo %08x, Play! %08x\n", n, z[i], x[i], y[i]);
			}
	}
#endif

#ifdef PUCHI_EE_COMPARA
	std::unordered_map<u32, u32> g_quien[11];	//para el banco: 0 interpretados, 1 regiones, 2 Play!, 3 vuelta que sigue en, 4 a 7 por qué ha salido (acceso, corte, salto, dentro), 8 instrucciones que las regiones dejan al intérprete, 9 y 10 a dónde y a qué vuelta llama LlamaDentro
	u32 g_parar = 0;
	u32 g_espia[8] = {}, g_espiadas[8] = {};	//direcciones que se quieren ver pasar (en el intérprete), y cuántas veces
	u32 g_vigila = 0;	//palabra de la RAM: se dice quién la cambia (b_vigila)
	static void Vigila(u32 pc, const char* quien)
	{
		static u32 antes = 0;
		if(!g_vigila) return;
		const u32 ahora = *reinterpret_cast<u32*>(g_ram + g_vigila);
		if(ahora != antes) printf("%08x: %08x -> %08x en %08x (%s)\n", g_vigila, antes, ahora, pc, quien);
		antes = ahora;
	}
	bool g_cuentaQuien = false;	//solo cuando se pide (b_quien): cuesta como el despacho
#define QUIEN(k, a, n) do { if(g_cuentaQuien) g_quien[k][a] += n; } while(0)
#else
#define QUIEN(k, a, n)
#endif

	//Las entradas que esperan a traducirse juntas (v0.112.0)
	static std::vector<u32> g_cola;

	static bool TraduceTanda(const std::vector<Bloque*>& bloques, u32 largo = 4000)
	{
		const double antes = g_medidas.msTraducir;
		if(SinSitioAhora())
		{
			//Vuelven a empezar a contar: al acabar la espera se pedirán otra vez las que sigan haciendo falta
			for(Bloque* b : bloques) { b->enCola = false; b->usos = 0; }
			return false;
		}
		auto regiones = TraduceRegiones(bloques, largo);
		if(g_sinSitio)
		{
			//A Safari no le queda sitio para más código: fuera todo lo que se guarda por si acaso, y otra vez. Desde ahora la
			//reserva es más pequeña
			g_maxReserva = RESERVA_JUSTA;
			PodaReserva(0);
			if(HazSitio())
			{
				g_kbLimpio = g_medidas.kbCodigo;
				regiones = TraduceRegiones(bloques, largo);
				if(g_sinSitio) SigueSinSitio();
			}
			if(g_sinSitio)
			{
				for(Bloque* b : bloques) { b->enCola = false; b->usos = 0; }
				return false;
			}
		}
		bool alguna = false;
		for(size_t i = 0; i < bloques.size(); i++)
		{
			Bloque& b = *bloques[i];
			Region* r = regiones[i];
			if(!r)
			{
				if(b.enCola) g_medidas.fallidas++;
				continue;
			}
			alguna = true;
			r->sitio = static_cast<u32>(g_regiones.size());
			g_regiones.emplace_back(r);
			b.region = r;
			b.casilla = r->casilla;
			for(u32 ini : r->propios)
				if(Bloque* x = ini == r->entrada ? nullptr : BuscaBloque(ini)) x->dentro++;
			g_medidas.regiones++;
			g_medidas.regionesVivas++;
		}
		g_credito -= g_medidas.msTraducir - antes;
		//Si el navegador no ha querido el módulo, de una en una: que una mala no deje fuera a las demás
		if(!alguna && bloques.size() > 1)
			for(Bloque* b : bloques) if(b->enCola) alguna |= TraduceTanda({b});
		return alguna;
	}

	//---- Lo aprendido de una vez para otra (v0.115.0) ----
	//
	//Un bloque se traduce tras 200 pasadas por el intérprete, y las 200 sirven para saber a qué memoria accede y a dónde
	//saltan sus tablas de casos. Al abrir un juego, eso son varios segundos con el procesador muy por debajo de su
	//velocidad, y todas las veces se aprende lo mismo. Aquí se guarda, por dirección y suma de las instrucciones: si el
	//código es el mismo, el bloque empieza sabiéndolo. Son solo pistas: lo que se traduce sale siempre de la memoria

	struct Sabido
	{
		u32 suma = 0;
		u16 n = 0;
		u8 calor = 0;		//lo que se ha usado, en potencias de dos
		u8 edad = 0;		//sesiones desde que se vio
		bool entrada = false;	//es entrada de una región
		std::vector<u8> visto;
		std::vector<u32> destinos;
	};
	static std::unordered_multimap<u32, Sabido> g_sabido;	//por la dirección del programa
	std::vector<uint8_t> g_sacado;
	static constexpr u32 MAGIA_SABIDO = 0x31454550, SABIDOS_MAX = 40000;	//«PEE1»

	static u32 SumaCodigo(u32 f, u32 n)
	{
		u32 h = 0x811C9DC5 ^ n;
		for(u32 i = 0; i < n; i++)
		{
			h = (h ^ Palabra(f + i * 4)) * 0x9E3779B1;
			h ^= h >> 15;
		}
		return h;
	}
	static u32 SumaBloque(const Bloque& b)
	{
		u32 h = 0x811C9DC5 ^ b.n;
		for(u32 i = 0; i < b.n; i++)
		{
			h = (h ^ b.ins[i].op) * 0x9E3779B1;
			h ^= h >> 15;
		}
		return h;
	}
	static Sabido* BuscaSabido(u32 virt, u32 n, u32 suma)
	{
		auto [a, z] = g_sabido.equal_range(virt);
		for(; a != z; ++a)
			if(a->second.n == n && a->second.suma == suma) return &a->second;
		return nullptr;
	}

	//Lo que se sabe de un bloque que se quita, o al guardar
	static void Aprende(const Bloque& b, bool siempre)
	{
		if(b.tipo != T_NORMAL || b.ini >= TAM_RAM) return;
		const bool entrada = b.region != nullptr || b.enCola;
		//Y las funciones cortas que solo van en línea, para saber otra vez que son el destino de un JALR
		bool visto = !b.destinos.empty() || (b.salto >= 0 && b.ins[b.salto].id == I_JR);
		for(u32 i = 0; i < b.n && !visto; i++) visto = b.ins[i].visto != 0;
		if(!siempre && !entrada && !b.dentro && !(b.usos >= 16 && visto)) return;
		const u32 suma = SumaBloque(b);
		Sabido* s = BuscaSabido(b.virt, b.n, suma);
		if(!s)
		{
			if(g_sabido.size() >= SABIDOS_MAX) return;
			s = &g_sabido.emplace(b.virt, Sabido())->second;
			s->suma = suma;
			s->n = static_cast<u16>(b.n);
			s->visto.resize(b.n);
		}
		s->edad = 0;
		s->entrada |= entrada;
		for(u32 i = 0; i < b.n; i++) s->visto[i] |= b.ins[i].visto;
		const size_t maximo = b.salto >= 0 && b.ins[b.salto].id == I_JR ? g_opciones.casos : 6;
		for(u32 k = 0; k < b.destinos.size() && s->destinos.size() < maximo; k++)
			if(std::find(s->destinos.begin(), s->destinos.end(), b.destinos[k]) == s->destinos.end()) s->destinos.push_back(b.destinos[k]);
		u8 calor = 0;
		for(u32 u = b.usos; u; u >>= 1) calor++;
		if(g_pisado[SitioPisado(b.ini)]) calor = std::max<u8>(calor, 1);
		s->calor = std::max(s->calor, calor);
	}
	static u32 UsosGanados() { return g_opciones.umbral * std::max(g_opciones.dentro, 1u); }
	static void Recuerda(Bloque& b)
	{
		if(g_sabido.empty() || b.tipo != T_NORMAL || b.ini >= TAM_RAM) return;
		auto [a, z] = g_sabido.equal_range(b.virt);
		if(a == z) return;
		Sabido* s = BuscaSabido(b.virt, b.n, SumaBloque(b));
		if(!s) return;
		s->edad = 0;
		b.sabido = true;
		b.calor = s->calor;
		g_medidas.sabidos++;
		for(u32 i = 0; i < b.n; i++) b.ins[i].visto = s->visto[i];
		//Un destino, solo si allí está ahora el código que había: puede ser de otra parte del juego, sin cargar
		for(u32 d : s->destinos)
		{
			const u32 f = DirCodigo(d);
			auto [x, y] = g_sabido.equal_range(d);
			for(; x != y; ++x)
				if(f + x->second.n * 4 <= TAM_RAM && SumaCodigo(f, x->second.n) == x->second.suma) { b.destinos.push_back(d); break; }
		}
		//Ya se ganó su región: a la cola en cuanto se use
		if(s->entrada) b.usos = UsosGanados();
	}

	void PonAprendido(const uint8_t* d, uint32_t bytes)
	{
		g_sabido.clear();
		auto u32de = [&](u32 p) { u32 v; memcpy(&v, d + p, 4); return v; };
		g_sabeBanderas = false;
		if(bytes < 12 || u32de(0) != MAGIA_SABIDO) return;
		const u32 cuantos = std::min(u32de(4), SABIDOS_MAX);
		g_sabeBanderas = u32de(8) & 1;
		u32 p = 12;
		for(u32 i = 0; i < cuantos; i++)
		{
			if(p + 16 > bytes) break;
			const u32 virt = u32de(p);
			Sabido s;
			s.suma = u32de(p + 4);
			memcpy(&s.n, d + p + 8, 2);
			s.calor = d[p + 10];
			s.edad = static_cast<u8>(std::min(d[p + 11] + 1, 255));
			s.entrada = d[p + 12] != 0;
			const u32 destinos = d[p + 13], vistos = (s.n + 1) / 2;
			p += 16;
			if(!s.n || s.n > 0x401 || destinos > CASOS_MAX || p + destinos * 4 + vistos > bytes) break;
			for(u32 k = 0; k < destinos; k++, p += 4) s.destinos.push_back(u32de(p));
			s.visto.resize(s.n);
			for(u32 k = 0; k < s.n; k++) s.visto[k] = (d[p + k / 2] >> ((k & 1) * 4)) & 15;
			p += vistos;
			//Lo que lleva muchas sesiones sin salir, fuera
			if(s.edad < 20) g_sabido.emplace(virt, std::move(s));
		}
	}
	//Regiones que se han adelantado y a las que nadie ha entrado: no empiezan en una función a la que se llame, y por el
	//bucle tampoco se ha pasado. Casi todas eran sitios por los que se salía de otra región y ya no se sale; cada una es otra
	//copia del final de su función, y eran la tercera parte de las que se preparan al abrir (v0.138.0)
	static void Olvida()
	{
		if(!g_opciones.olvida || g_medidas.porciones - g_olvidaDesde < g_opciones.olvida || g_sabido.empty()) return;
		std::unordered_set<u32> llamadas;
		auto todos = [](auto&& f) {
			for(auto& p : g_paginas)
				for(u32 i = 0; p && i < 1024; i++)
					if(p[i]) f(*p[i]);
		};
		todos([&](const Bloque& b) {
			if(b.salto < 0) return;
			const Ins& i = b.ins[b.salto];
			if(i.id == I_JAL) llamadas.insert(Destino(I_JAL, i.op, b.virt + b.salto * 4));
			else if(i.id == I_JALR) llamadas.insert(b.destinos.begin(), b.destinos.end());
		});
		todos([&](const Bloque& b) {
			if(!b.sabido || !b.region || b.usos != UsosGanados() || llamadas.count(b.virt)) return;
			if(Sabido* s = BuscaSabido(b.virt, b.n, SumaBloque(b))) s->entrada = false;
		});
	}
	void SacaAprendido()
	{
		for(auto& p : g_paginas)
			for(u32 i = 0; p && i < 1024; i++)
				if(p[i]) Aprende(*p[i]);
		Olvida();
		auto& v = g_sacado;
		v.clear();
		auto pon = [&](u32 x) { v.insert(v.end(), reinterpret_cast<const uint8_t*>(&x), reinterpret_cast<const uint8_t*>(&x) + 4); };
		pon(MAGIA_SABIDO);
		pon(static_cast<u32>(g_sabido.size()));
		pon(g_sabeBanderas ? 1 : 0);
		for(auto& [virt, s] : g_sabido)
		{
			pon(virt);
			pon(s.suma);
			pon(s.n | (static_cast<u32>(s.calor) << 16) | (static_cast<u32>(s.edad) << 24));
			pon((s.entrada ? 1u : 0u) | (static_cast<u32>(s.destinos.size()) << 8));
			for(u32 d : s.destinos) pon(d);
			for(u32 k = 0; k < s.n; k += 2) v.push_back(static_cast<uint8_t>(s.visto[k] | (k + 1 < s.n ? s.visto[k + 1] << 4 : 0)));
		}
	}

	//A qué funciones se llama desde la que empieza en `f`, leyendo su código seguido hasta que acaba (v0.136.0)
	static void DestinosDe(u32 f, const std::unordered_map<u32, u32>& previstos, std::vector<u32>& destinos)
	{
		destinos.clear();
		u32 lejos = f;	//hasta dónde llega el salto hacia delante más largo
		for(u32 a = f; a < f + 4000 && a < TAM_RAM; a += 4)
		{
			const u32 op = Palabra(a);
			const Id id = Decodifica(op);
			if(!EsSalto(id)) continue;
			if(id == I_JAL || id == I_JALR)
			{
				u32 d = 0;
				if(id == I_JAL) d = Destino(id, op, a);
				else if(auto it = previstos.find(a); it != previstos.end()) d = it->second;
				if(d && std::find(destinos.begin(), destinos.end(), d) == destinos.end()) destinos.push_back(d);
			}
			else if(id == I_JR || id == I_J)
			{
				if(a >= lejos) return;
			}
			else lejos = std::max(lejos, DirCodigo(Destino(id, op, a)));
		}
	}

	void Adelanta(double ms)
	{
		if(!g_activo || !g_opciones.regiones || g_opciones.lote <= 1) return;
		//Al cargar un estado el juego ya está parado: es el momento de que Safari suelte lo que se ha ido rehaciendo, sin esperar
		//a que se quede sin sitio en plena partida. Y si ya no lo había, se prueba otra vez desde cero (v0.230.0)
		if(SinSitioAhora() || g_medidas.kbCodigo - g_kbLimpio > KB_LIMPIA)
		{
			PideMemoria(SinSitioAhora() ? 400 : 150);
			ReponSitio();
			g_kbLimpio = g_medidas.kbCodigo;
		}
		if(g_sabido.empty()) return;
		std::vector<std::pair<u32, const Sabido*>> lista;
		for(auto& [virt, s] : g_sabido)
			if(s.entrada) lista.push_back({virt, &s});
		std::sort(lista.begin(), lista.end(), [](auto& a, auto& b) { return a.second->calor != b.second->calor ? a.second->calor > b.second->calor : a.first < b.first; });
		const double t0 = emscripten_get_now(), credito = g_credito;
		std::vector<Bloque*> tanda;
		auto traduce = [&]() {
			if(tanda.empty()) return;
			const u32 antes = g_medidas.regiones;
			TraduceTanda(tanda, g_opciones.tanda * 470);
			g_medidas.adelantadas += g_medidas.regiones - antes;
			tanda.clear();
		};
		//Cada función, seguida de las que llama: así van en el mismo módulo, y las llamadas son directas (v0.136.0)
		if(g_opciones.directas)
		{
			std::unordered_map<u32, u32> previstos;	//a dónde ha ido siempre cada JALR, que es la penúltima de su bloque
			for(auto& [virt, s] : g_sabido)
				if(s.destinos.size() == 1 && s.n >= 2) previstos.emplace(DirCodigo(virt) + (s.n - 2) * 4, s.destinos[0]);
			std::unordered_multimap<u32, size_t> donde;
			for(size_t i = 0; i < lista.size(); i++) donde.emplace(lista[i].first, i);
			std::vector<std::pair<u32, const Sabido*>> orden;
			std::vector<bool> puesta(lista.size());
			std::vector<size_t> pila;
			std::vector<u32> destinos;
			for(size_t i = 0; i < lista.size(); i++)
			{
				pila.push_back(i);
				while(!pila.empty())
				{
					const size_t k = pila.back();
					pila.pop_back();
					if(puesta[k]) continue;
					puesta[k] = true;
					orden.push_back(lista[k]);
					const u32 f = DirCodigo(lista[k].first);
					if(f >= TAM_RAM) continue;
					DestinosDe(f, previstos, destinos);
					//La primera que llama, la primera que sale de la pila
					for(size_t d = destinos.size(); d-- > 0;)
						for(auto [a, z] = donde.equal_range(destinos[d]); a != z; ++a)
							if(!puesta[a->second]) pila.push_back(a->second);
				}
			}
			lista.swap(orden);
		}
		for(auto& [virt, s] : lista)
		{
			const u32 f = DirCodigo(virt);
			if(f >= TAM_RAM || f + s->n * 4 > TAM_RAM || SumaCodigo(f, s->n) != s->suma) continue;
			Bloque* b = PreparaBloque(virt);
			if(!b || b->virt != virt || b->tipo != T_NORMAL || b->casilla || b->enCola || !b->sabido) continue;
			//Con el mismo código que había, la misma región: solo se traduce lo que falte
			if(b->guardada && Recupera(*b)) continue;
			b->enCola = true;
			tanda.push_back(b);
			if(tanda.size() >= g_opciones.tanda)
			{
				traduce();
				if(emscripten_get_now() - t0 > ms) break;
			}
		}
		traduce();
		PodaReserva(g_maxReserva);
		g_credito = credito;
		g_ultimoReloj = emscripten_get_now();
		if(!g_kbLimpio) g_kbLimpio = g_medidas.kbCodigo;	//lo de abrir el juego, que se usa todo
	}

	//Una región ha salido en mitad de un bloque: un acceso a memoria no ha ido a donde siempre. Si se repite, se apunta a
	//dónde va y la región se traduce otra vez
	u32 g_fallo = 0;
	static void Fallo(u32 pc)
	{
		const u32 region = g_fallo;
		g_fallo = 0;
		g_medidas.fallos++;
		const u32 f = DirCodigo(pc), fr = DirCodigo(region);
		if(f >= TAM_CODIGO || fr >= TAM_CODIGO) return;
		//El acceso, o el salto que lo lleva en su hueco
		u32 op = Palabra(f);
		Id id = Decodifica(op);
		if(!(g_usos[id] & MEM))
		{
			pc += 4;
			op = Palabra(f + 4);
			id = Decodifica(op);
			if(!(g_usos[id] & MEM)) return;
		}
		const u32 dir = g_ctx->m_State.nGPR[RS(op)].nV0 + IMM(op);
		//Uno sin alinear que cruza de una página a otra: es normal, no va a ningún sitio raro
		if((id == I_LDL || id == I_LDR || id == I_SDL || id == I_SDR || id == I_LWL || id == I_LWR || id == I_SWL || id == I_SWR) && dir < TAM_RAM - 64 && ((dir + 8) & 0xFFF) < 16) return;
		Bloque* e = BuscaBloque(fr);
		//Si ya espera a traducirse otra vez, sigue fallando la de antes: no dice nada nuevo (v0.230.0)
		if(!e || !e->region || e->virt != region || e->rehacer) return;
		const u8 va = dir < TAM_RAM - 64 ? (g_ramLibre[dir >> 16] ? VISTO_RAM : VISTO_RAM | VISTO_PEGADA) : dir - 0x70000000 < 0x4000 - 64 ? VISTO_SPR : VISTO_OTRA;
		Fallado& este = g_fallos[pc];
		if(este.op != op) este = {op};
		este.veces++;
		este.va |= va;
		e->fallos++;
		//Un fallo son un par de microsegundos, y rehacer una región, una décima de milisegundo por KB: se espera a que compense,
		//y el doble cada vez. Mientras, se apuntan todos los suyos, y al rehacerla va con lo aprendido de una vez (v0.231.0)
		if(g_opciones.paciencia ? e->fallos < (std::max<u32>(e->region->bytes / g_opciones.paciencia, 8) << std::min<u32>(e->repasos, 6)) : este.veces < 8) return;
		e->fallos = 0;
		if(e->repasos < 255) e->repasos++;
		//Desde ahí ha seguido el intérprete, con su propio bloque, y ha visto también a dónde van los demás accesos hasta el
		//salto. Sin contar con ellos, la región se traducía otra vez por cada uno: la de Jak and Daxter que dibuja el personaje,
		//de 150 KB, más de veinte veces (v0.230.0)
		const u32 minimo = g_opciones.paciencia ? 8 : 0;
		std::vector<u32> vistos;
		for(u32 d : e->region->bloques)
		{
			const u32 fd = DirCodigo(d);
			Bloque* b = fd < TAM_CODIGO ? BuscaBloque(fd) : nullptr;
			if(!b) continue;
			bool nuevo = false;
			for(u32 i = 0; i < b->n; i++)
			{
				const u32 p = d + i * 4;
				if(!minimo && p != pc) continue;
				auto it = g_fallos.find(p);
				if(it == g_fallos.end() || it->second.op != b->ins[i].op) continue;
				const Fallado x = it->second;
				vistos.push_back(p);
				nuevo = true;
				u8& v = b->ins[i].visto;
				//Lo que ya se sabía no ha bastado: primero sin la comprobación de la base, y después, con la llamada
				if((v | x.va) != v) v |= x.va;
				else if(p == pc || x.veces >= minimo) v |= (x.va & VISTO_RAM) && !(v & VISTO_PEGADA) ? VISTO_PEGADA : VISTO_OTRA;
				const u32 fp = DirCodigo(p);
				const Bloque* sigue = fp < TAM_CODIGO ? BuscaBloque(fp) : nullptr;
				if(sigue)
					for(u32 k = i + 1, l = 1 + (p - sigue->virt) / 4; k < b->n && l < sigue->n && b->ins[k].op == sigue->ins[l].op; k++, l++) b->ins[k].visto |= sigue->ins[l].visto;
			}
			//Si se carga un estado, que no haya que aprenderlo otra vez
			if(nuevo) Aprende(*b, true);
		}
		for(u32 p : vistos) g_fallos.erase(p);
		e->rehacer = true;
		g_cola.push_back(e->virt);
	}

	//Una región ha saltado por un registro a un caso que no conocía al traducirse: se apunta y, si se repite, se traduce otra
	//vez con todos los que se han visto. Gran Turismo 4 lee así su música y sus menús, con una tabla de 91 casos: con seis
	//conocidos, un tercio de las entradas a regiones eran de ahí (v0.138.0)
	u32 g_saltoDe = 0, g_saltoA = 0, g_saltoRegion = 0;
	static void CasoNuevo(u32 destino)
	{
		const u32 de = g_saltoDe, region = g_saltoRegion, f = DirCodigo(de), fr = DirCodigo(region);
		g_saltoDe = 0;
		if(destino != g_saltoA || f >= TAM_CODIGO || fr >= TAM_CODIGO || DirCodigo(destino) >= TAM_CODIGO) return;
		Bloque* b = BuscaBloque(f);
		Bloque* e = BuscaBloque(fr);
		if(!b || b->virt != de || !e || !e->region || e->virt != region) return;
		if(std::find(b->destinos.begin(), b->destinos.end(), destino) == b->destinos.end())
		{
			if(b->destinos.size() >= g_opciones.casos) return;
			b->destinos.push_back(destino);
			e->region->casosNuevos = true;
		}
		//Cada vez que se rehace, el doble de paciencia: los casos raros no pueden traducir la región una y otra vez
		if(++e->saltos < (g_opciones.umbral << std::min<u32>(e->rehechas, 8)) || !e->region->casosNuevos || e->rehacer) return;
		e->saltos = 0;
		e->rehechas++;
		e->rehacer = true;
		g_cola.push_back(e->virt);
	}

	//Entre porciones del procesador: una tanda, si ya hay bastantes o llevan un campo esperando
	static void TraduceCola()
	{
		g_colaEspera++;
		if((g_cola.size() < g_opciones.lote && g_colaEspera < g_opciones.esperaLote) || !HayTiempo()) return;
		//Sin sitio en Safari, esperan en la cola (v0.230.0)
		if(SinSitioAhora()) return;
		g_colaEspera = 0;
		std::vector<Bloque*> bloques;
		//Las que se rehacen: si la nueva no cabe, vuelve la de antes, que solo era algo más lenta (v0.230.0)
		std::vector<std::pair<u32, std::unique_ptr<Region>>> viejas;
		size_t i = 0;
		for(; i < g_cola.size() && bloques.size() < g_opciones.lote; i++)
		{
			//Puede que el juego haya cambiado ese código mientras esperaba
			Bloque* b = BuscaBloque(DirCodigo(g_cola[i]));
			if(b && b->rehacer && b->virt == g_cola[i])
			{
				b->rehacer = false;
				if(b->region)
				{
					std::unique_ptr<Region> vieja;
					QuitaRegion(*b->region, false, &vieja);
					viejas.emplace_back(b->virt, std::move(vieja));
					b->enCola = true;
					b->usos = UsosGanados() + 1;
					g_medidas.rehechas++;
				}
			}
			if(!b || !b->enCola || b->virt != g_cola[i] || b->casilla || b->tipo != T_NORMAL) continue;
			if(b->guardada && Recupera(*b)) continue;
			if(b->dentro && b->usos < g_opciones.umbral * g_opciones.dentro) b->enCola = false;
			else if(std::find(bloques.begin(), bloques.end(), b) == bloques.end()) bloques.push_back(b);
		}
		g_cola.erase(g_cola.begin(), g_cola.begin() + i);
		if(!bloques.empty()) TraduceTanda(bloques);
		for(auto& [virt, r] : viejas)
		{
			Bloque* b = BuscaBloque(DirCodigo(virt));
			if(!b || b->virt != virt || b->casilla)
			{
				OlvidaRegion(*r);
				continue;
			}
			r->cuando = ++g_quitadas;
			g_enReserva += r->bytes;
			g_reserva.emplace(virt, std::move(r));
			Recupera(*b);
		}
	}

	//Ejecuta desde nPC hasta que se acaban los ciclos, hay una excepción o llega a `hasta`. Las regiones que llama empiezan
	//con `hondo` llamadas. `sp` es la pila en medio de la función que tiene que volver ahí: al volver ha soltado la suya, y
	//otra llamada desde el mismo sitio, si es recursiva, vuelve más abajo
	static void Bucle(u32 hasta, u32 sp, u32 hondo)
	{
		auto& e = g_ctx->m_State;
		while(e.nHasException == 0)
		{
			const u32 pc = e.nPC, f = DirCodigo(pc);
			//Lo que ha hecho salir a la región lo hace el intérprete, aunque empiece ahí otra (o la misma)
			const bool fallo = g_fallo != 0;
			if(fallo) Fallo(pc);
			if(pc == hasta && e.nGPR[29].nV0 >= sp) return;
			g_medidas.entradas++;
#ifdef PUCHI_EE_COMPARA
			if(g_parar && pc == g_parar) break;
			for(u32 k = 0; k < 8; k++)
				if(g_espia[k] && pc == g_espia[k] && g_espiadas[k]++ < 6) printf("en %08x: ra %08x a0 %08x a1 %08x a2 %08x v0 %08x v1 %08x f0 %08x f1 %08x\n", pc, e.nGPR[31].nV0, e.nGPR[4].nV0, e.nGPR[5].nV0, e.nGPR[6].nV0, e.nGPR[2].nV0, e.nGPR[3].nV0, e.nCOP1[0], e.nCOP1[1]);
#endif
			Bloque* b = f < TAM_CODIGO ? BuscaBloque(f) : nullptr;
			if(!b && f < TAM_CODIGO) b = PreparaBloque(pc);
			if(b && b->guardada && b->virt == pc) Recupera(*b);
			if(!b || b->tipo == T_PLAY)
			{
				g_medidas.dePlay++;
				QUIEN(2, pc, 1);
				g_ejecutor->PuchiEjecutarBloque(pc & 0x1FFFFFFF);
				continue;
			}
			if(b->casilla && !fallo && b->virt == pc)
			{
				typedef u64 (*Fn)(s32, u32);
				g_desde = e.cycleQuota;
				const u32 generacion = g_generacion;
				const u64 r = reinterpret_cast<Fn>(b->casilla)(e.cycleQuota, hondo);
				s32 quedan = static_cast<s32>(r >> 32);
#ifdef PUCHI_EE_COMPARA
				const bool cortada = quedan < -0x20000000;
#endif
				e.nPC = g_sale ? g_saleA : static_cast<u32>(r);
				if(g_saltoDe) CasoNuevo(static_cast<u32>(r));
				//Una excepción o un cambio en el código: la región sale con los ciclos en negativo (EeTraductor.cpp)
				if(quedan < -0x20000000) quedan += CORTE;
				e.cycleQuota = quedan;
				SinCambios();
				g_medidas.enRegiones += static_cast<u32>(g_desde - quedan);
				g_medidas.deRegiones++;
#ifdef PUCHI_EE_COMPARA
				Vigila(pc, "región");
#endif
				if(generacion == g_generacion) b->usos++;
				QUIEN(1, pc, 1);
				if(quedan > 0) QUIEN(3, e.nPC, 1);
				if(quedan > 0) QUIEN(g_fallo ? 4 : g_sale ? 7 : cortada ? 5 : 6, e.nPC, 1);
				//Si ha salido en mitad de un bloque, lo acaba antes de dejarlo
				if(quedan <= 0 && !g_fallo) e.nHasException |= MIPS_EXCEPTION_STATUS_QUOTADONE;
				if(g_sale) return;
				continue;
			}
			b->usos++;
			QUIEN(0, pc, b->n);
			if(b->usos >= (b->dentro ? g_opciones.umbral * g_opciones.dentro : g_opciones.umbral) && g_opciones.regiones && b->tipo == T_NORMAL && b->virt == pc && !b->enCola && !b->casilla && (g_opciones.lote > 1 || HayTiempo()))
			{
				b->enCola = true;
				if(g_opciones.lote > 1) g_cola.push_back(pc);
				else if(TraduceTanda({b})) continue;
			}
#ifdef PUCHI_EE_COMPARA
			if(g_opciones.comparar)
			{
				Compara(*b);
				continue;
			}
#endif
			Interpreta(*b);
#ifdef PUCHI_EE_COMPARA
			Vigila(pc, "bloque");
#endif
		}
	}

	//Una región ha llamado a una función y no ha vuelto a `vuelta`: no está traducida, o ha saltado a código de fuera de su
	//región. Sigue por ella aquí dentro hasta que vuelva y devuelve los ciclos que quedan. Si no puede, las regiones salen
	//(v0.116.0). Antes salían siempre, y después se volvía a cada una por el bucle de fuera
	s32 LlamaDentro(s32 ciclos, u32 destino, u32 vuelta, u32 hondo)
	{
		//En negativo: ya están saliendo
		auto& e = g_ctx->m_State;
		if(ciclos <= -0x20000000)
		{
			if(!g_sale)
			{
				g_sale = true;
				g_saleA = destino;
			}
			return ciclos;
		}
		if(g_saltoDe) CasoNuevo(destino);
		QUIEN(9, destino, 1);
		QUIEN(10, vuelta, 1);
		e.nPC = destino;
		s32 quedan = ciclos;
		if(hondo + 1 < g_opciones.hondo && !e.nHasException)
		{
			const u32 sp = e.nGPR[29].nV0, cambios = g_cambios;
			g_medidas.enRegiones += static_cast<u32>(g_desde - ciclos);
			g_medidas.dentro++;
			g_dentro++;
			e.cycleQuota = ciclos;
			if(ciclos <= 0 && !g_fallo) e.nHasException |= MIPS_EXCEPTION_STATUS_QUOTADONE;
			while(true)
			{
				Bucle(vuelta, sp, hondo + 1);
				if(g_sale || e.nHasException != MIPS_EXCEPTION_STATUS_QUOTADONE) break;
				e.nHasException = 0;
				g_desde = e.cycleQuota;
				const s32 r = Porcion(e.cycleQuota, e.nPC);
				e.cycleQuota = r < -0x20000000 ? r + CORTE : r;
				if(r <= 0) break;
			}
			g_dentro--;
			quedan = e.cycleQuota;
			g_desde = quedan;
			if(!g_sale && !e.nHasException && e.nPC == vuelta && cambios == g_cambios) return quedan;
			e.nHasException &= ~MIPS_EXCEPTION_STATUS_QUOTADONE;
		}
		if(!g_sale)
		{
			g_sale = true;
			g_saleA = e.nPC;
		}
		return Corta(quedan);
	}

	int Ejecuta(int ciclos)
	{
		auto& e = g_ctx->m_State;
		e.cycleQuota = ciclos;
		//Lo traducido antes de saber que un CTC2 puede despertar a la VU0
		if(g_quitarTodo && !g_dentro)
		{
			g_quitarTodo = false;
			while(!g_regiones.empty()) QuitaRegion(*g_regiones.back(), false);
		}
		g_dentro++;
		while(e.nHasException == 0)
		{
			Bucle(~0u, 0, g_dentro > 1 ? g_opciones.hondo - HONDO_DENTRO : 0);
			g_sale = false;
#ifdef PUCHI_EE_COMPARA
			if(g_parar && e.nPC == g_parar) break;
#endif
		}
		//Dónde está el juego al acabarse cada porción: es una muestra por tiempo, la de «Rendimiento» (calienteDir)
		if(e.nHasException == MIPS_EXCEPTION_STATUS_QUOTADONE) PuchiMuestrearBloque(e.nPC & 0x1FFFFFFF);
		e.nHasException &= ~MIPS_EXCEPTION_STATUS_QUOTADONE;
		if(e.nHasException) QUIEN(2, (e.nHasException << 24) | (e.nHasException == MIPS_EXCEPTION_SYSCALL ? e.nGPR[3].nV0 & 0xFFFFFF : 0), 1);
		//Traducir gasta mucha pila: nunca dentro de una región
		if(g_dentro == 1 && !g_cola.empty()) TraduceCola();
		if(--g_dentro == 0)
		{
			if(!g_basura.empty())
			{
				for(auto* b : g_basura) delete b;
				g_basura.clear();
			}
			if(g_enReserva > g_maxReserva) PodaReserva(g_maxReserva);
		}
		return e.cycleQuota;
	}
	void Empieza()
	{
		g_dentro = 0;
		g_sale = false;
	}

#ifdef PUCHI_EE_COMPARA
	bool AzarCorre(u32 fin, bool regiones, u32 semilla, s64& ciclos)
	{
		auto& e = g_ctx->m_State;
		ciclos = 0;
		g_opciones.regiones = regiones;
		u32 x = semilla * 747796405u + 1;
		for(u32 v = 0; v < 20000; v++)
		{
			x = x * 1103515245u + 12345;
			const s32 q = 1 + static_cast<s32>((x >> 16) % ((x >> 8) & 1 ? 40 : 3000));
			e.nHasException = 0;
			g_parar = fin;
			const s32 r = Ejecuta(q);
			g_parar = 0;
			ciclos += q - r;
			if(e.nPC == fin) { e.nHasException = 0; return true; }
		}
		return false;
	}
#endif
}
