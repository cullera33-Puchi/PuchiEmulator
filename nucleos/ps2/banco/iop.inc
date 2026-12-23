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
