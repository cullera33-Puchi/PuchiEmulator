//Bloques del IOP al azar: el intérprete propio (IopInterprete.cpp) frente al código que genera Play! para el mismo bloque.
//Compara los registros y la memoria enteros. Lo lanza iop.cjs
#include "BasicBlock.h"
static uint32 s_x;
static uint32 Ra() { s_x ^= s_x << 13; s_x ^= s_x >> 17; s_x ^= s_x << 5; return s_x; }
static uint32 Ra(uint32 n) { return (Ra() >> 3) % n; }
static uint32 ValorAzar()
{
	static const uint32 raros[] = {0, 1, 0xFFFFFFFF, 0x80000000, 0x7FFFFFFF, 0x8000, 0xFFFF8000, 0xFF, 0x80, 31, 32, 33};
	return Ra(3) ? Ra() : raros[Ra(12)];
}
static uint32 s_bloque[33];
extern "C" EMSCRIPTEN_KEEPALIVE uint32* b_azar_iop_bloque() { return s_bloque; }
extern "C" EMSCRIPTEN_KEEPALIVE int b_azar_iop(uint32 semilla, int cuantos, int largo)
{
	auto& c = maquina->m_iop->m_cpu;
	uint8* ram = maquina->m_iop->m_ram;
	static MIPSSTATE antes, uno;
	static uint8 datos[0x3000], datosUno[0x3000];
	const uint32 COD = 0x100F80, DAT = 0x120000; //el código cruza de página a veces
	int malos = 0, hechos = 0;
	s_x = semilla | 1;
	for(int k = 0; k < cuantos; k++)
	{
		const uint32 n = 1 + Ra(static_cast<uint32>(largo)), ini = COD + Ra(40) * 4;
		uint32 op[32];
		for(uint32 i = 0; i < n; i++)
		{
			static const uint8 ops[] = {0, 0, 0, 0, 0, 0, 8, 9, 9, 10, 11, 12, 13, 14, 15, 16, 32, 33, 34, 35, 35, 36, 37, 38, 40, 41, 42, 43, 43, 46};
			static const uint8 fs[] = {0, 2, 3, 4, 6, 7, 13, 15, 16, 17, 18, 19, 24, 25, 26, 27, 32, 33, 34, 35, 36, 37, 38, 39, 42, 43, 12};
			const uint32 p = ops[Ra(sizeof(ops))], sa = Ra(32), rd = Ra(10), rt = Ra(10);
			uint32 rs = Ra(10), imm = Ra() & 0xFFFF;
			if(p >= 32) { rs = 28 + Ra(3); imm = Ra(4) ? Ra(0x800) : 0x10000 - Ra(0x800); imm &= 0xFFFF; }
			uint32 o = p << 26 | rs << 21 | rt << 16 | imm;
			if(p == 0) o = rs << 21 | rt << 16 | rd << 11 | sa << 6 | fs[Ra(sizeof(fs))];
			if(p == 16) o = 16u << 26 | (Ra(2) ? 4u : 0u) << 21 | rt << 16 | (Ra(2) ? 12 : Ra(20)) << 11;
			if(Ra(20) == 0) o = 0x24000000 | Ra(64);
			op[i] = o;
			//Play! no compila un LWL o un LWR cuyo resultado se pisa sin usarse: se guarda detrás
			if((p == 34 || p == 38) && rt)
			{
				if(i + 3 < n) op[++i] = 43u << 26 | 28u << 21 | rt << 16 | Ra(0x100) * 4;
				else op[i] = 0;
			}
		}
		//La penúltima, un salto (la última es su hueco)
		if(n > 1 && Ra(8))
		{
			static const uint8 s[] = {1, 1, 2, 3, 4, 5, 6, 7, 0, 0};
			const uint32 p = s[Ra(10)], rs = Ra(10);
			static const uint8 ri[] = {0, 1, 16, 17};
			op[n - 2] = p == 0 ? rs << 21 | (Ra(2) ? 31u : Ra(10)) << 11 | (Ra(2) ? 8 : 9) : p == 1 ? 1u << 26 | rs << 21 | uint32(ri[Ra(4)]) << 16 | (Ra() & 0xFFFF) : p < 4 ? p << 26 | (Ra() & 0x3FFFFFF) : p << 26 | rs << 21 | Ra(10) << 16 | (Ra() & 0xFFFF);
			//Que a veces vuelva al principio del bloque
			if(p >= 4 && Ra(4) == 0) op[n - 2] = (op[n - 2] & 0xFFFF0000) | ((0u - (n - 1)) & 0xFFFF);
		}
		memcpy(ram + ini, op, n * 4);
		if(!PuchiIop::Vale(c, ini, ini + (n - 1) * 4)) continue;
		hechos++;
		s_bloque[0] = n;
		memcpy(s_bloque + 1, op, n * 4);
		auto& s = c.m_State;
		const MIPSSTATE guardado = s;
		for(uint32 i = 1; i < 32; i++) { s.nGPR[i].nV[0] = ValorAzar(); s.nGPR[i].nV[1] = Ra(); }
		for(uint32 i = 0; i < 2; i++) { s.nHI[i] = Ra(); s.nLO[i] = Ra(); }
		for(uint32 i = 0; i < 3; i++) s.nGPR[28 + i].nV[0] = (i == 1 ? 0x80000000 : i == 2 ? 0xA0000000 : 0) + DAT + 0x1000 + Ra(0x400);
		s.nCOP0[12] = Ra();
		s.nPC = ini + (Ra(2) ? 0x80000000 : 0);
		s.nDelayedJumpAddr = MIPS_INVALID_PC;
		s.nHasException = 0;
		s.cycleQuota = 1 + Ra(60);
		for(uint32 i = 0; i < sizeof(datos); i += 4) *reinterpret_cast<uint32*>(datos + i) = Ra();
		memcpy(ram + DAT, datos, sizeof(datos));
		antes = s;
		const uint32 pc0 = s.nPC;
		//El código de Play! repite dentro el bloque que vuelve a su principio; el intérprete sale cada vez
		for(int v = 0; v < 100; v++)
		{
			PuchiIop::Ejecuta(c, ini, ini + (n - 1) * 4);
			if(s.nPC != pc0 || s.nHasException) break;
		}
		uno = s;
		memcpy(datosUno, ram + DAT, sizeof(datos));
		s = antes;
		memcpy(ram + DAT, datos, sizeof(datos));
		{
			auto b = std::make_shared<CBasicBlock>(c, ini, ini + (n - 1) * 4, BLOCK_CATEGORY_PS2_IOP);
			b->Compile();
			for(int v = 0; v < 100; v++)
			{
				b->Execute();
				if(s.nPC != pc0 || s.nHasException) break;
			}
		}
		if(memcmp(&uno, &s, sizeof(s)) || memcmp(datosUno, ram + DAT, sizeof(datos)))
		{
			if(++malos <= 4)
			{
				printf("distinto: semilla %u bloque %d, %u instrucciones\n", semilla, k, n);
				for(uint32 i = 0; i < n; i++) printf("  %08x", op[i]);
				printf("\n");
				auto a = reinterpret_cast<const uint32*>(&uno), d = reinterpret_cast<const uint32*>(&s), z = reinterpret_cast<const uint32*>(&antes);
				for(uint32 i = 0; i < sizeof(s) / 4; i++) if(a[i] != d[i]) printf("  palabra %u: %08x, Play! %08x, antes %08x\n", i, a[i], d[i], z[i]);
			}
		}
		s = guardado;
	}
	printf("IOP al azar, semilla %u: %d bloques, %d distintos\n", semilla, hechos, malos);
	return malos;
}

//Programas enteros del IOP al azar (v0.138.0): funciones con bucles, saltos en los huecos, llamadas, registros de los aparatos,
//interrupciones y llamadas a otros módulos, a porciones de ciclos al azar. Primero con Play! compilando cada bloque y después
//con las regiones (IopTraductor.cpp): tras cada porción tienen que coincidir los registros, los ciclos que quedan y la memoria.
//Entre porciones cambia a veces el código, avisando como al cargar un módulo
struct ProgramaIop
{
	static constexpr uint32 COD = 0x102F00, DAT = 0x120000;
	std::vector<uint32> op;
	std::vector<uint32> funciones;
	void Mete(uint32 o) { op.push_back(o); }
	uint32 Aqui() const { return COD + static_cast<uint32>(op.size()) * 4; }
	void Una()
	{
		static const uint8 ops[] = {0, 0, 0, 0, 0, 0, 8, 9, 9, 9, 10, 11, 12, 13, 14, 15, 16, 32, 33, 34, 35, 35, 36, 37, 38, 40, 41, 42, 43, 43, 46};
		static const uint8 fs[] = {0, 2, 3, 4, 6, 7, 13, 15, 16, 17, 18, 19, 24, 25, 26, 27, 32, 33, 34, 35, 36, 37, 38, 39, 42, 43};
		const uint32 p = ops[Ra(sizeof(ops))], sa = Ra(32), rd = Ra(10), rt = Ra(10);
		uint32 rs = Ra(10), imm = Ra() & 0xFFFF;
		if(p >= 32) { rs = 28 + Ra(3); imm = Ra(4) ? Ra(0x800) : 0x10000 - Ra(0x800); imm &= 0xFFFF; }
		uint32 o = p << 26 | rs << 21 | rt << 16 | imm;
		if(p == 0) o = rs << 21 | rt << 16 | (rd ? rd : 1) << 11 | sa << 6 | fs[Ra(sizeof(fs))];
		if((p == 8 || p == 10 || p == 11) && !rt) o |= 1 << 16;
		if(p == 16) o = 16u << 26 | (Ra(2) ? 4u : 0u) << 21 | (rt ? rt : 1) << 16 | (Ra(2) ? 13u : 8u) << 11;
		if((p == 9 || p == 13) && Ra(3) == 0) o = p << 26 | rt << 16 | imm;	//una constante
		Mete(o);
		//Play! no compila un LWL o un LWR cuyo resultado se pisa sin usarse: se guarda detrás
		if((p == 34 || p == 38) && rt) Mete(43u << 26 | 28u << 21 | rt << 16 | Ra(0x100) * 4);
	}
	//Un registro de los aparatos: interrupciones y contadores
	void Aparato()
	{
		static const uint32 dirs[] = {0x070, 0x074, 0x078, 0x07C, 0x100, 0x104, 0x108, 0x110, 0x114, 0x120, 0x480, 0x484, 0x488, 0x490};
		const uint32 d = dirs[Ra(14)], rt = 1 + Ra(9), cual = Ra(4);
		if(Ra(2)) Mete(0x3C0B0000 | (Ra(2) ? 0x1F80 : 0x9F80));	//lui t3
		Mete((cual < 2 ? 35u : cual == 2 ? 43u : 37u) << 26 | 11u << 21 | rt << 16 | (0x1000 + d));
	}
	void Hueco()
	{
		if(Ra(4) == 0) return Mete(0);
		const uint32 r = 1 + Ra(9);
		switch(Ra(5))
		{
		case 0: Mete(0x24000000 | r << 21 | r << 16 | (Ra() & 0xFFFF)); return;
		case 1: Mete(43u << 26 | (28 + Ra(3)) << 21 | r << 16 | Ra(0x200) * 4); return;
		case 2: Mete(35u << 26 | (28 + Ra(3)) << 21 | r << 16 | Ra(0x200) * 4); return;
		case 3: Mete((Ra(2) ? 35u : 43u) << 26 | 11u << 21 | r << 16 | (Ra(2) ? 0x1070 : 0x1100)); return;
		default: Mete(0x24000000 | Ra(64)); return;
		}
	}
	void Haz(uint32 cuantas)
	{
		op.clear();
		funciones.clear();
		for(uint32 f = 0; f < cuantas; f++)
		{
			funciones.push_back(Aqui());
			const uint32 ini = static_cast<uint32>(op.size()), trozos = 2 + Ra(7);
			std::vector<uint32> inicios, porPoner;
			for(uint32 t = 0; t < trozos; t++)
			{
				inicios.push_back(static_cast<uint32>(op.size()));
				for(uint32 i = Ra(7); i--;) Una();
				if(Ra(5) == 0) Aparato();
				const uint32 rs = Ra(10), rt = Ra(10), aqui = static_cast<uint32>(op.size());
				switch(Ra(9))
				{
				case 0: case 1:	//hacia delante o hacia atrás, dentro de la función
				case 2: case 3:
				{
					static const uint8 s[] = {1, 1, 4, 5, 6, 7};
					static const uint8 ri[] = {0, 1, 16, 17};
					const uint32 p = s[Ra(6)];
					const uint32 o = p << 26 | rs << 21 | (p == 1 ? uint32(ri[Ra(4)]) : p < 6 ? rt : 0u) << 16;
					if(Ra(2)) Mete(o | ((inicios[Ra(static_cast<uint32>(inicios.size()))] - aqui - 1) & 0xFFFF));
					else { porPoner.push_back(aqui); Mete(o); }
					//A veces, con otro salto en el hueco
					if(Ra(12)) Hueco();
					break;
				}
				case 4: Mete(2u << 26 | (COD / 4 + inicios[Ra(static_cast<uint32>(inicios.size()))])); Hueco(); break;
				case 5: case 6: Mete(3u << 26 | funciones[Ra(static_cast<uint32>(funciones.size()))] / 4); Hueco(); break;
				case 7:
				{
					const uint32 d = funciones[Ra(static_cast<uint32>(funciones.size()))];
					Mete(0x3C0A0000 | d >> 16);
					Mete(0x354A0000 | (d & 0xFFFF));
					Mete(10u << 21 | 31u << 11 | 9u);
					Hueco();
					break;
				}
				case 8: Mete(Ra(2) ? 0x0000000C : 0x24000000 | Ra(64)); break;
				}
			}
			//El final: vuelve, a veces llamando a otro módulo en el hueco
			const uint32 fin = static_cast<uint32>(op.size());
			Mete(0x03E00008);
			Mete(Ra(3) ? 0 : 0x24000000 | Ra(64));
			for(uint32 a : porPoner)
			{
				uint32 d = a + 1 + Ra(fin - a);
				op[a] |= (d - a - 1) & 0xFFFF;
			}
			(void)ini;
		}
		Mete(2u << 26 | COD / 4);
		Mete(0);
		Mete(2u << 26 | COD / 4);
		Mete(0);
	}
};
extern "C" EMSCRIPTEN_KEEPALIVE int b_azar_iop_programas(uint32 semilla, int cuantos)
{
	auto& iop = *maquina->m_iop;
	auto& c = iop.m_cpu;
	auto& s = c.m_State;
	uint8* ram = iop.m_ram;
	constexpr uint32 PORCIONES = 90, TAM_DAT = 0x3000;
	struct Foto { MIPSSTATE s; int quedan; uint32 suma, estado[2]; };
	static std::vector<Foto> fotos(PORCIONES);
	static uint8 datos[TAM_DAT];
	const bool regionesAntes = PuchiIop::g_regiones, contadoresAntes = PuchiIop::g_contadores;
	const uint32 umbral = PuchiIop::g_umbral, calor = PuchiIop::g_calor, paciencia = PuchiIop::g_paciencia, tope = PuchiIop::g_topeKb;
	int malos = 0, viejos = 0;
	double pasos = 0;
	s_x = semilla | 1;
	for(int k = 0; k < cuantos; k++)
	{
		//Dos módulos que se cargan en el mismo sitio, uno detrás de otro
		ProgramaIop modulo[2];
		for(auto& m : modulo) m.Haz(1 + Ra(5));
		while(modulo[0].op.size() < modulo[1].op.size()) modulo[0].Mete(0);
		while(modulo[1].op.size() < modulo[0].op.size()) modulo[1].Mete(0);
		const ProgramaIop& p = modulo[0];
		const uint32 bytes = static_cast<uint32>(p.op.size()) * 4;
		MIPSSTATE inicio = s;
		for(uint32 i = 1; i < 32; i++) { inicio.nGPR[i].nV[0] = ValorAzar(); inicio.nGPR[i].nV[1] = Ra(); }
		for(uint32 i = 0; i < 3; i++) inicio.nGPR[28 + i].nV[0] = (i == 1 ? 0x80000000 : i == 2 ? 0xA0000000 : 0) + ProgramaIop::DAT + 0x1000 + Ra(0x400);
		if(Ra(4) == 0) inicio.nGPR[29].nV[0] = 0x1F800080;	//la memoria pequeña
		inicio.nGPR[11].nV[0] = 0x1F800000;
		inicio.nGPR[31].nV[0] = p.funciones[Ra(static_cast<uint32>(p.funciones.size()))];
		inicio.nCOP0[12] = Ra(3) ? 1 : 0;
		inicio.nPC = ProgramaIop::COD;
		inicio.nDelayedJumpAddr = MIPS_INVALID_PC;
		inicio.nHasException = 0;
		for(uint32 i = 0; i < TAM_DAT; i += 4) *reinterpret_cast<uint32*>(datos + i) = Ra();
		const uint32 azar = Ra() | 1;
		//Primero Play!, después las regiones y, si no coinciden, Play! compilándolo todo de nuevo en cada porción: a veces se
		//queda con un bloque viejo cuando le cambian lo que tenía detrás
		Foto nuestra = {};
		uint32 donde = PORCIONES;
		std::vector<uint32> antes(bytes / 4);
		for(int v = 0; v < (donde < PORCIONES ? 3 : 2); v++)
		{
			PuchiIop::g_regiones = PuchiIop::g_contadores = v == 1;
			PuchiIop::g_umbral = 0;
			PuchiIop::g_calor = azar & 3;
			PuchiIop::g_paciencia = azar >> 2 & 7;
			//A veces, con el sitio justo, y a veces con módulos que el navegador no quiere
			PuchiIop::g_topeKb = (azar >> 5 & 3) == 0 ? 1 + (azar >> 7 & 15) : tope;
			PuchiIop::g_rompe = (azar >> 11 & 3) == 0 ? 2 + (azar >> 13 & 3) : 0;
			uint32 cargado = 0;
			c.m_executor->Reset();
			iop.m_intc.Reset();
			iop.m_counters.Reset();
			memset(iop.m_scratchPad, 0x5A, PS2::IOP_SCRATCH_SIZE);
			memcpy(ram + ProgramaIop::COD, p.op.data(), bytes);
			memcpy(ram + ProgramaIop::DAT, datos, TAM_DAT);
			s = inicio;
			s_x = azar;
			for(uint32 i = 0; i < PORCIONES; i++)
			{
				if(v == 2) c.m_executor->Reset();
				const int ciclos = 1 + Ra(Ra(3) ? 60 : 900);
				int quedan = c.m_executor->Execute(ciclos);
				Foto f = {s, quedan, 0, {}};
				for(uint32 d = 0; d < TAM_DAT; d += 4) f.suma = f.suma * 31 + *reinterpret_cast<uint32*>(ram + ProgramaIop::DAT + d);
				for(uint32 d = 0; d < PS2::IOP_SCRATCH_SIZE; d += 4) f.suma = f.suma * 31 + *reinterpret_cast<uint32*>(iop.m_scratchPad + d);
				f.estado[0] = iop.m_intc.ReadRegister(0x1F801070);
				//Leer un contador los pone todos al día: solo a veces
				if(i % 7 == 6)
					for(uint32 r : {0x1F801100, 0x1F801110, 0x1F801120, 0x1F801480, 0x1F801490, 0x1F8014A0}) f.estado[1] = f.estado[1] * 31 + iop.m_counters.ReadRegister(r);
				if(v == 2 && i == donde) memcpy(antes.data(), ram + ProgramaIop::COD, bytes);
				s.nHasException = 0;
				//Lo que pasa fuera: una interrupción, otro código o los contadores
				const uint32 que = Ra(12);
				if(que == 0) s.nCOP0[12] ^= 1;
				if(que == 1) iop.m_intc.AssertLine(Ra(11));
				if(que == 2)
				{
					const uint32 a = Ra(bytes / 4 - 4), n = 1 + Ra(3);
					const uint32 previa = a ? reinterpret_cast<uint32*>(ram + ProgramaIop::COD)[a - 1] >> 26 : 0;
					//Ver ProgramaIop::Una
					if(previa != 34 && previa != 38)
						for(uint32 j = 0; j < n; j++) reinterpret_cast<uint32*>(ram + ProgramaIop::COD)[a + j] = 0x24000000 | (1 + Ra(9)) << 21 | (1 + Ra(9)) << 16 | (Ra() & 0xFFFF);
					//Desde dos antes: Play! no mira que un bloque puede haber acabado por lo que tenía detrás
					c.m_executor->ClearActiveBlocksInRange(ProgramaIop::COD + (a > 2 ? a - 2 : 0) * 4, ProgramaIop::COD + (a + n) * 4, false);
				}
				//Otro módulo en el mismo sitio, que empieza por una de sus funciones; o el mismo, cargado otra vez
				if(que == 6)
				{
					if(Ra(4)) cargado ^= 1;
					const auto& m = modulo[cargado];
					memcpy(ram + ProgramaIop::COD, m.op.data(), bytes);
					c.m_executor->ClearActiveBlocksInRange(ProgramaIop::COD, ProgramaIop::COD + bytes, false);
					s.nPC = m.funciones[Ra(static_cast<uint32>(m.funciones.size()))];
					s.nGPR[31].nV[0] = m.funciones[Ra(static_cast<uint32>(m.funciones.size()))];
				}
				if(que == 7 && Ra(4) == 0) c.m_executor->Reset();
				if(que >= 3 && que < 6) iop.m_counters.PuchiPasa(1 + Ra(que == 3 ? 3000 : 90000));
				if(v == 0) { fotos[i] = f; continue; }
				auto distintas = [](const Foto& f, const Foto& g) { return memcmp(&f.s, &g.s, offsetof(MIPSSTATE, nCOP1)) || f.quedan != g.quedan || f.suma != g.suma || f.estado[0] != g.estado[0] || f.estado[1] != g.estado[1]; };
				if(v == 1)
				{
					pasos += ciclos - quedan;
					if(!distintas(f, fotos[i])) continue;
					nuestra = f;
					donde = i;
					break;
				}
				if(i == donde)
				{
					const Foto g = f;
					f = nuestra;
					if(!distintas(f, g)) { viejos++; break; }
					if(++malos <= 3)
					{
						printf("distinto: semilla %u programa %d, porción %u; quedan %d, Play! %d; memoria %s; aparatos %s\n", semilla, k, i, f.quedan, g.quedan, f.suma != g.suma ? "distinta" : "igual", f.estado[0] != g.estado[0] || f.estado[1] != g.estado[1] ? "distintos" : "iguales");
						auto a = reinterpret_cast<const uint32*>(&f.s), b = reinterpret_cast<const uint32*>(&g.s), z = reinterpret_cast<const uint32*>(i ? &fotos[i - 1].s : &inicio);
						for(uint32 j = 0; j < offsetof(MIPSSTATE, nCOP1) / 4; j++) if(a[j] != b[j]) printf("  palabra %u: %08x, Play! %08x, antes %08x\n", j, a[j], b[j], z[j]);
						const auto& previa = i ? fotos[i - 1].s : inicio;
						printf("  de %08x a %08x, gp %08x sp %08x fp %08x; %u KB, %u de cada tantos módulos sin crear", previa.nPC, f.s.nPC, f.s.nGPR[28].nV[0], f.s.nGPR[29].nV[0], f.s.nGPR[30].nV[0], PuchiIop::g_topeKb, PuchiIop::g_rompe);
						for(uint32 j = 0; j < bytes / 4; j++) printf("%s%08x", j % 12 ? " " : "\n  ", antes[j]);
						printf("\n");
					}
					break;
				}
			}
		}
	}
	PuchiIop::g_regiones = regionesAntes;
	PuchiIop::g_contadores = contadoresAntes;
	PuchiIop::g_umbral = umbral;
	PuchiIop::g_calor = calor;
	PuchiIop::g_paciencia = paciencia;
	PuchiIop::g_topeKb = tope;
	PuchiIop::g_rompe = 0;
	c.m_executor->Reset();
	const auto& m = PuchiIop::g_medidas;
	printf("IOP, programas al azar, semilla %u: %d programas, %.0f ciclos, %d distintos y %d en los que Play! usa un bloque viejo (%u regiones en %u módulos, %u reusadas, %u bloques interpretados de %u)\n", semilla, cuantos, pasos, malos, viejos, m.regiones, m.modulos, m.reusadas, m.interpretados, m.entradas);
	return malos;
}

//Que todo lo que se usa mucho acabe traducido (v0.138.0): cien funciones que se llaman por una tabla, cada una en su región, y que
//se calientan todas a la vez, más de las que caben en un módulo. Y lo mismo con su código cambiado muchas veces y poco sitio: lo
//que ya no está no puede ocupar el de lo nuevo. Devuelve cuántas cosas han fallado
extern "C" EMSCRIPTEN_KEEPALIVE int b_iop_cola()
{
	auto& iop = *maquina->m_iop;
	auto& c = iop.m_cpu;
	auto& s = c.m_State;
	constexpr uint32 COD = 0x102F00, TABLA = 0x120000, FUNCIONES = 0x104000, N = 100;
	const bool regiones = PuchiIop::g_regiones;
	const uint32 calor = PuchiIop::g_calor, paciencia = PuchiIop::g_paciencia, tope = PuchiIop::g_topeKb;
	PuchiIop::g_regiones = true;
	PuchiIop::g_calor = 20;
	PuchiIop::g_paciencia = 30;
	PuchiIop::g_topeKb = 250;
	c.m_executor->Reset();
	auto pon = [&](uint32 d, uint32 v) { *reinterpret_cast<uint32*>(iop.m_ram + d) = v; };
	const uint32 bucle[] = {0x3C090012, 0x240A0000 | N, 0x8D2B0000, 0x25290004, 0x00000000, 0x0160F809, 0x00000000, 0x254AFFFF, 0x1540FFF9, 0x00000000, 0x08000000 | COD / 4, 0x00000000};
	for(uint32 i = 0; i < sizeof(bucle) / 4; i++) pon(COD + i * 4, bucle[i]);
	s.nPC = COD;
	s.nDelayedJumpAddr = MIPS_INVALID_PC;
	s.nHasException = 0;
	int malos = 0;
	for(uint32 v = 0; v < 12; v++)
	{
		for(uint32 i = 0; i < N; i++)
		{
			const uint32 d = FUNCIONES + i * 32;
			pon(TABLA + i * 4, d);
			pon(d, 0x24420000 | (v * N + i));	//suma lo suyo a v0
			pon(d + 4, 0x03E00008);
			pon(d + 8, 0);
		}
		c.m_executor->ClearActiveBlocksInRange(FUNCIONES, FUNCIONES + N * 32, false);
		auto corre = [&](uint32 veces, int ciclos) { while(veces--) { c.m_executor->Execute(ciclos); s.nHasException = 0; } };
		corre(1, 60000);
		corre(200, 700);
		const uint32 antes = PuchiIop::g_medidas.interpretados;
		corre(50, 700);
		const uint32 quedan = PuchiIop::g_medidas.interpretados - antes;
		if(quedan) { malos++; printf("  vuelta %u: %u bloques siguen con el intérprete\n", v, quedan); }
	}
	PuchiIop::g_regiones = regiones;
	PuchiIop::g_calor = calor;
	PuchiIop::g_paciencia = paciencia;
	PuchiIop::g_topeKb = tope;
	c.m_executor->Reset();
	printf("IOP, cien funciones que se calientan a la vez y cambian: %s\n", malos ? "MAL" : "BIEN");
	return malos;
}

//El IOP solo, desde un estado (v0.138.0): campos de 1.229 porciones, con sus avisos de la pantalla y su sonido, sin el EE. Para
//medir y comparar solo su parte
static uint32 sumaSonido = 0;
extern "C" EMSCRIPTEN_KEEPALIVE void b_iop_solo(int campos)
{
	auto& m = *maquina;
	for(int k = 0; k < campos; k++)
	{
		for(int i = 0; i < 1229; i++)
		{
			if(i == 1100) m.m_iop->NotifyVBlankStart();
			if(i == 0) m.m_iop->NotifyVBlankEnd();
			m.m_iopExecutionTicks += 600;
			m.UpdateIop();
			if(i % 26 == 0)
			{
				const auto donde = m.m_currentSpuBlock;
				m.UpdateSpu();
				for(unsigned int k = 0; k < CPS2VM::BLOCK_SIZE; k++) sumaSonido = sumaSonido * 31 + static_cast<uint16>(m.m_samples[donde * CPS2VM::BLOCK_SIZE + k]);
			}
		}
	}
}
extern "C" EMSCRIPTEN_KEEPALIVE uint32 b_suma_sonido()
{
	return sumaSonido;
}
