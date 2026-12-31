/* PuchiEmulator: intérprete propio del EE. Hace el código que se usa poco (sin crear un módulo de WebAssembly por
 * bloque, como hacía Play!) y las instrucciones raras dentro del código traducido. Con el mismo resultado que la
 * traducción de Play!, bit a bit, que es como se comprueba. */
#include "EeTraductor.h"
#include <cmath>
#include <cstring>
#include <wasm_simd128.h>
#include "COP_SCU.h"
#include "MemoryUtils.h"
#include "ee/FpAddTruncate.h"
#include "ee/Vpu.h"
#include "ee/VUShared.h"

extern bool g_puchiRedondeoCero;

namespace PuchiEe
{
	const u32 g_usos[I_CUANTAS] = {
#define X(n, f) static_cast<u32>(f),
	    PUCHI_EE_INSTRUCCIONES(X)
#undef X
	};
	const char* const g_nombres[I_CUANTAS] = {
#define X(n, f) #n,
	    PUCHI_EE_INSTRUCCIONES(X)
#undef X
	};

	//---- Decodificación ----

#define N I_NADA
	static const u16 g_general[64] = {
	    N, N, I_J, I_JAL, I_BEQ, I_BNE, I_BLEZ, I_BGTZ,
	    I_ADDIU, I_ADDIU, I_SLTI, I_SLTIU, I_ANDI, I_ORI, I_XORI, I_LUI,
	    N, N, N, N, I_BEQL, I_BNEL, I_BLEZL, I_BGTZL,
	    I_DADDIU, I_DADDIU, I_LDL, I_LDR, N, N, I_LQ, I_SQ,
	    I_LB, I_LH, I_LWL, I_LW, I_LBU, I_LHU, I_LWR, I_LWU,
	    I_SB, I_SH, I_SWL, I_SW, I_SDL, I_SDR, I_SWR, N,
	    N, I_LWC1, N, N, N, N, I_LQC2, I_LD,
	    N, I_SWC1, N, N, N, N, I_SQC2, I_SD};
	static const u16 g_special[64] = {
	    I_SLL, N, I_SRL, I_SRA, I_SLLV, N, I_SRLV, I_SRAV,
	    I_JR, I_JALR, I_MOVZ, I_MOVN, I_SYSCALL, N, N, N,
	    I_MFHI, I_MTHI, I_MFLO, I_MTLO, I_DSLLV, N, I_DSRLV, I_DSRAV,
	    I_MULT, I_MULTU, I_DIV, I_DIVU, N, N, N, N,
	    I_ADDU, I_ADDU, I_SUBU, I_SUBU, I_AND, I_OR, I_XOR, I_NOR,
	    I_MFSA, I_MTSA, I_SLT, I_SLTU, I_DADDU, I_DADDU, I_DSUBU, I_DSUBU,
	    N, N, N, N, N, N, N, N,
	    I_DSLL, N, I_DSRL, I_DSRA, I_DSLL32, N, I_DSRL32, I_DSRA32};
	static const u16 g_regimm[32] = {
	    I_BLTZ, I_BGEZ, I_BLTZL, I_BGEZL, N, N, N, N, N, N, N, N, N, N, N, N,
	    I_BLTZAL, I_BGEZAL, I_BLTZALL, I_BGEZALL, N, N, N, N, I_MTSAB, I_MTSAH, N, N, N, N, N, N};
	static const u16 g_mmi0[32] = {
	    I_PADDW, I_PSUBW, I_PCGTW, I_PMAXW, I_PADDH, I_PSUBH, I_PCGTH, I_PMAXH, I_PADDB, I_PSUBB, I_PCGTB, N, N, N, N, N,
	    I_PADDSW, I_PSUBSW, I_PEXTLW, I_PPACW, I_PADDSH, I_PSUBSH, I_PEXTLH, I_PPACH, I_PADDSB, I_PSUBSB, I_PEXTLB, I_PPACB, N, N, I_PEXT5, I_PPAC5};
	static const u16 g_mmi1[32] = {
	    N, I_PABSW, I_PCEQW, I_PMINW, N, I_PABSH, I_PCEQH, I_PMINH, N, N, I_PCEQB, N, N, N, N, N,
	    I_PADDUW, I_PSUBUW, I_PEXTUW, N, I_PADDUH, I_PSUBUH, I_PEXTUH, N, I_PADDUB, I_PSUBUB, I_PEXTUB, I_QFSRV, N, N, N, N};
	static const u16 g_mmi2[32] = {
	    N, N, I_PSLLVW, I_PSRLVW, N, N, N, N, I_PMFHI, I_PMFLO, I_PINTH, N, I_PMULTW, I_PDIVW, I_PCPYLD, N,
	    I_PMADDH, I_PHMADH, I_PAND, I_PXOR, N, I_PHMSBH, N, N, N, N, I_PEXEH, I_PREVH, I_PMULTH, I_PDIVBW, I_PEXEW, I_PROT3W};
	static const u16 g_mmi3[32] = {
	    N, N, N, I_PSRAVW, N, N, N, N, I_PMTHI, I_PMTLO, I_PINTEH, N, I_PMULTUW, I_PDIVUW, I_PCPYUD, N,
	    N, N, I_POR, I_PNOR, N, N, N, N, N, N, I_PEXCH, I_PCPYH, N, N, I_PEXCW, N};
	static const u16 g_fpuS[64] = {
	    I_ADDS, I_SUBS, I_MULS, I_DIVS, I_SQRTS, I_ABSS, I_MOVS, I_NEGS, N, N, N, N, N, I_CVTWS, N, N,
	    N, N, N, N, N, N, I_RSQRTS, N, I_ADDAS, I_SUBAS, I_MULAS, N, I_MADDS, I_MSUBS, I_MADDAS, I_MSUBAS,
	    N, N, N, N, I_CVTWS, N, N, N, I_MAXS, I_MINS, N, N, N, N, N, N,
	    I_CFS, N, I_CEQS, N, I_CLTS, N, I_CLES, N, N, N, N, N, I_CLTS, N, N, N};
	static const u16 g_vu[64] = {
	    I_VSUMA, I_VSUMA, I_VSUMA, I_VSUMA, I_VRESTA, I_VRESTA, I_VRESTA, I_VRESTA,
	    I_VMADD, I_VMADD, I_VMADD, I_VMADD, I_VMSUB, I_VMSUB, I_VMSUB, I_VMSUB,
	    I_VMAX, I_VMAX, I_VMAX, I_VMAX, I_VMINI, I_VMINI, I_VMINI, I_VMINI,
	    I_VMUL, I_VMUL, I_VMUL, I_VMUL, I_VMUL, I_VMAX, I_VMUL, I_VMINI,
	    I_VSUMA, I_VMADD, I_VSUMA, I_VMADD, I_VRESTA, I_VMSUB, I_VRESTA, I_VMSUB,
	    I_VSUMA, I_VMADD, I_VMUL, I_VMAX, I_VRESTA, I_VMSUB, I_VOPMSUB, I_VMINI,
	    I_VIADD, I_VISUB, I_VIADDI, N, I_VIAND, I_VIOR, N, N,
	    I_VCALLMS, I_VCALLMSR, N, N, N, N, N, N};
	//Por (op >> 6 & 31) * 4 + (op & 3)
	static const u16 g_vuX[128] = {
	    I_VSUMAA, I_VSUMAA, I_VSUMAA, I_VSUMAA, I_VRESTAA, I_VRESTAA, I_VRESTAA, I_VRESTAA,
	    I_VMADDA, I_VMADDA, I_VMADDA, I_VMADDA, I_VMSUBA, I_VMSUBA, I_VMSUBA, I_VMSUBA,
	    I_VITOF, I_VITOF, I_VITOF, I_VITOF, I_VFTOI, I_VFTOI, I_VFTOI, I_VFTOI,
	    I_VMULA, I_VMULA, I_VMULA, I_VMULA, I_VMULA, I_VABS, I_VMULA, I_VCLIP,
	    I_VSUMAA, I_VMADDA, I_VSUMAA, I_VMADDA, N, I_VMSUBA, I_VRESTAA, I_VMSUBA,
	    I_VSUMAA, I_VMADDA, I_VMULA, N, I_VRESTAA, I_VMSUBA, I_VOPMULA, N,
	    I_VMOVE, I_VMR32, N, N, I_VLQI, I_VSQI, I_VLQD, I_VSQD,
	    I_VDIV, I_VSQRT, I_VRSQRT, I_VWAITQ, I_VMTIR, I_VMFIR, I_VILWR, I_VISWR,
	    I_VRNEXT, I_VRGET, I_VRINIT, I_VRXOR, N, N, N, N,
	    N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N,
	    N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N, N,
	    N, N, N, N, N, N, N, N};

	Id Decodifica(u32 op)
	{
		const u32 f = op & 63;
		switch(op >> 26)
		{
		case 0x00: return op ? static_cast<Id>(g_special[f]) : I_NADA;
		case 0x01: return static_cast<Id>(g_regimm[RT(op)]);
		case 0x10:
			switch(RS(op))
			{
			case 0: return I_MFC0;
			case 4: return I_MTC0;
			case 8:
			{
				static const u16 bc0[4] = {I_BC0F, I_BC0T, I_BC0FL, N};
				return RT(op) < 4 ? static_cast<Id>(bc0[RT(op)]) : I_NADA;
			}
			case 16:
				switch(f)
				{
				case 1: return I_TLBR;
				case 2: return I_TLBWI;
				case 24: return I_ERET;
				case 56: return I_EI;
				case 57: return I_DI;
				}
				return I_NADA;
			}
			return I_NADA;
		case 0x11:
			switch(RS(op))
			{
			case 0: return I_MFC1;
			case 2: return I_CFC1;
			case 4: return I_MTC1;
			case 6: return I_CTC1;
			case 8:
			{
				static const u16 bc1[4] = {I_BC1F, I_BC1T, I_BC1FL, I_BC1TL};
				return static_cast<Id>(bc1[RT(op) & 3]);
			}
			case 16: return static_cast<Id>(g_fpuS[f]);
			case 20: return f == 0x20 ? I_CVTSW : I_NADA;
			}
			return I_NADA;
		case 0x12:
			if(op & 0x02000000)
			{
				if(f < 60) return static_cast<Id>(g_vu[f]);
				return static_cast<Id>(g_vuX[SA(op) * 4 + (op & 3)]);
			}
			switch(RS(op))
			{
			case 1: return I_QMFC2;
			case 2: return I_CFC2;
			case 5: return I_QMTC2;
			case 6: return I_CTC2;
			case 8:
			{
				static const u16 bc2[4] = {I_BC2F, I_BC2T, I_BC2FL, I_BC2TL};
				return static_cast<Id>(bc2[RT(op) & 3]);
			}
			}
			return I_NADA;
		case 0x1C:
			switch(f)
			{
			case 0x00: return I_MADD;
			case 0x01: return I_MADDU;
			case 0x04: return I_PLZCW;
			case 0x08: return static_cast<Id>(g_mmi0[SA(op)]);
			case 0x09: return static_cast<Id>(g_mmi2[SA(op)]);
			case 0x10: return I_MFHI1;
			case 0x11: return I_MTHI1;
			case 0x12: return I_MFLO1;
			case 0x13: return I_MTLO1;
			case 0x18: return I_MULT1;
			case 0x19: return I_MULTU1;
			case 0x1A: return I_DIV1;
			case 0x1B: return I_DIVU1;
			case 0x20: return I_MADD1;
			case 0x21: return I_MADDU1;
			case 0x28: return static_cast<Id>(g_mmi1[SA(op)]);
			case 0x29: return static_cast<Id>(g_mmi3[SA(op)]);
			case 0x30: return I_PMFHL;
			case 0x31: return I_PMTHL;
			case 0x34: return I_PSLLH;
			case 0x36: return I_PSRLH;
			case 0x37: return I_PSRAH;
			case 0x3C: return I_PSLLW;
			case 0x3E: return I_PSRLW;
			case 0x3F: return I_PSRAW;
			}
			return I_NADA;
		default: return static_cast<Id>(g_general[op >> 26]);
		}
	}
#undef N

	FtVu OperandoVu(Id id, u32 op)
	{
		const u32 f = op & 63;
		if(f < 60)
		{
			if(f < 0x1C) return static_cast<FtVu>(FT_X + (f & 3));
			switch(f)
			{
			case 0x1C: case 0x20: case 0x21: case 0x24: case 0x25: return FT_Q;
			case 0x1D: case 0x1E: case 0x1F: case 0x22: case 0x23: case 0x26: case 0x27: return FT_I;
			}
			return FT_ENTERO;
		}
		const u32 i = SA(op), b = op & 3;
		if(i < 4 || i == 6) return static_cast<FtVu>(FT_X + b);
		if(i == 7) return b == 0 ? FT_Q : b == 2 ? FT_I : FT_ENTERO;
		if(i == 8) return b < 2 ? FT_Q : FT_I;
		if(i == 9) return b < 2 ? FT_Q : FT_I;
		return FT_ENTERO;
	}

	//---- Coma flotante ----

	static inline u32 Acota(u32 v)
	{
		const s32 a = static_cast<s32>(v) < 0x7F7FFFFF ? static_cast<s32>(v) : 0x7F7FFFFF;
		const u32 b = static_cast<u32>(a);
		return b < 0xFF7FFFFF ? b : 0xFF7FFFFF;
	}
	static inline float F(u32 v)
	{
		float f;
		memcpy(&f, &v, 4);
		return f;
	}
	static inline u32 B(float f)
	{
		u32 v;
		memcpy(&v, &f, 4);
		return v;
	}
	//Resultado hacia cero: el más cercano y, si se ha pasado del de doble precisión, el anterior
	static inline u32 Rtz(float r, double d)
	{
		const u32 v = B(r);
		return (g_puchiRedondeoCero && (std::fabs(static_cast<double>(r)) > std::fabs(d))) ? v - 1 : v;
	}
	static inline u32 Suma(u32 a, u32 b) { return Rtz(F(a) + F(b), static_cast<double>(F(a)) + F(b)); }
	static inline u32 Resta(u32 a, u32 b) { return Rtz(F(a) - F(b), static_cast<double>(F(a)) - F(b)); }
	static inline u32 Mul(u32 a, u32 b) { return Rtz(F(a) * F(b), static_cast<double>(F(a)) * F(b)); }
	static inline u32 Div(u32 a, u32 b) { return Rtz(F(a) / F(b), static_cast<double>(F(a)) / F(b)); }
	static inline u32 Raiz(u32 a) { return Rtz(std::sqrt(F(a)), std::sqrt(static_cast<double>(F(a)))); }
	static inline s32 AEntero(u32 v)
	{
		const float f = F(v);
		if(f != f) return 0;
		if(f >= 2147483648.f) return 0x7FFFFFFF;
		if(f < -2147483648.f) return static_cast<s32>(0x80000000);
		return static_cast<s32>(f);
	}
	//---- La FPU con todo el alcance de la consola (v0.168.0, ps2_ajuste 113) ----
	//
	//En la PlayStation 2 no hay infinitos ni «no es un número»: con el exponente más alto, los números siguen creciendo hasta
	//casi el doble. Los demás juegos no lo notan y se acotan al mayor de los de ahora, que es más barato; pero hay unos cuantos
	//que guardan ahí un valor especial y lo comparan (la valla de X-Men Origins: Wolverine, que solo se veía en una imagen de
	//cada ocho). Con esto, las cuentas van en doble precisión, donde caben todos, y ningún valor se pierde al ir y volver.
	//La unidad vectorial sigue como estaba
	bool g_fpuEntera = false;
	static inline double Doble(u32 v)
	{
		const u64 b = (static_cast<u64>(v & 0x80000000) << 32) | (static_cast<u64>(v & 0x7FFFFFFF) << 29);
		double d;
		memcpy(&d, &b, 8);
		return d * 0x1p896;
	}
	static inline u32 DeDoble(double d)
	{
		constexpr double mayor = 0x1.fffffep128;
		d = (d > mayor ? mayor : d < -mayor ? -mayor : d) * 0x1p-896;
		u64 b;
		memcpy(&b, &d, 8);
		return (static_cast<u32>(b >> 32) & 0x80000000) | (static_cast<u32>(b >> 29) & 0x7FFFFFFF);
	}
	static inline s32 AEnteroPs2(u32 v)
	{
		if((v & 0x7F800000) <= 0x4E800000) return static_cast<s32>(F(v));
		return (v >> 31) ? static_cast<s32>(0x80000000) : 0x7FFFFFFF;
	}
	//VMAX y VMINI comparan los bits, como la consola (en Play!, además, el 0 y el -0 son iguales)
	static inline s32 Comparable(u32 v) { return static_cast<s32>(v ^ (static_cast<u32>(static_cast<s32>(v) >> 31) >> 1)); }

	//---- Memoria ----

	static inline u8* Pagina(CMIPS& c, u32 dir) { return static_cast<u8*>(c.m_pageLookup[dir >> 12]); }
#ifdef PUCHI_EE_COMPARA
	//Banco de pruebas: lo que había en la memoria antes de cada escritura, y si se ha tocado algo que no es memoria
	std::vector<Diario> g_diario;
	bool g_diarioActivo = false, g_diarioLento = false;
	static u8* PaginaE(CMIPS& c, u32 dir)
	{
		u8* p = static_cast<u8*>(c.m_pageLookupWrite[dir >> 12]);
		if(g_diarioActivo)
		{
			if(!p) g_diarioLento = true;
			else
			{
				Diario d;
				d.p = p + (dir & 0xFF0);
				memcpy(d.b, d.p, 16);
				g_diario.push_back(d);
			}
		}
		return p;
	}
#else
	static inline u8* PaginaE(CMIPS& c, u32 dir) { return static_cast<u8*>(c.m_pageLookupWrite[dir >> 12]); }
#endif

	template <typename T>
	static inline T Lee(CMIPS& c, u32 dir, u32 (*lenta)(CMIPS*, u32))
	{
		if(u8* p = Pagina(c, dir))
		{
			T v;
			memcpy(&v, p + (dir & 0xFFF), sizeof(T));
			return v;
		}
		return static_cast<T>(lenta(&c, dir));
	}
	template <typename T>
	static inline void Escribe(CMIPS& c, u32 dir, T v, void (*lenta)(CMIPS*, u32, u32))
	{
		if(u8* p = PaginaE(c, dir))
		{
			memcpy(p + (dir & 0xFFF), &v, sizeof(T));
			return;
		}
		lenta(&c, v, dir);
	}
	static inline u32 L32(CMIPS& c, u32 d) { return Lee<u32>(c, d, &MemoryUtils_GetWordProxy); }
	static inline void E32(CMIPS& c, u32 d, u32 v) { Escribe<u32>(c, d, v, &MemoryUtils_SetWordProxy); }

	extern "C"
	{
		uint32 LWL_Proxy(uint32, uint32, CMIPS*);
		uint32 LWR_Proxy(uint32, uint32, CMIPS*);
		uint64 LDL_Proxy(uint32, uint64, CMIPS*);
		uint64 LDR_Proxy(uint32, uint64, CMIPS*);
		void SWL_Proxy(uint32, uint32, CMIPS*);
		void SWR_Proxy(uint32, uint32, CMIPS*);
		void SDL_Proxy(uint32, uint64, CMIPS*);
		void SDR_Proxy(uint32, uint64, CMIPS*);
	}

	//---- Unidad vectorial ----

	static void Cola(CMIPS& c, FLAG_PIPELINE& p, u32 valor)
	{
		p.pipeTimes[p.index] = c.m_State.pipeTime + VUShared::LATENCY_MAC;
		p.values[p.index] = valor;
		p.index = (p.index + 1) & (FLAG_PIPELINE_SLOTS - 1);
	}
	static inline u32 Ultimo(const FLAG_PIPELINE& p) { return p.values[(p.index - 1) & (FLAG_PIPELINE_SLOTS - 1)]; }
	static void Mira(CMIPS& c, FLAG_PIPELINE& p, uint32& valor)
	{
		for(u32 i = 0; i < FLAG_PIPELINE_SLOTS; i++)
		{
			const u32 k = (p.index - 1 - i) & (FLAG_PIPELINE_SLOTS - 1);
			if(p.pipeTimes[k] <= c.m_State.pipeTime + VUShared::LATENCY_MAC)
			{
				valor = p.values[k];
				return;
			}
		}
	}
	static void Llena(FLAG_PIPELINE& p, u32 valor)
	{
		for(u32 i = 0; i < FLAG_PIPELINE_SLOTS; i++)
		{
			p.pipeTimes[i] = 0;
			p.values[i] = valor;
		}
	}
	static void Banderas(CMIPS& c, u32 dest, const uint128& r)
	{
		if(!g_banderasVu) return;
		u32 v = 0;
		for(u32 i = 0; i < 4; i++)
		{
			const u32 x = r.nV[i];
			if(x & 0x80000000) v |= 0x80 >> i;
			if((x & 0x7FFFFFFF) == 0) v |= 8 >> i;
		}
		v &= (dest << 4) | dest;
		Cola(c, c.m_State.pipeSticky, v | Ultimo(c.m_State.pipeSticky));
		Cola(c, c.m_State.pipeMac, v);
	}
	//Las de un resultado que ya está en memoria (32, el acumulador), para el código traducido
	void PonBanderas(u32 dest, u32 r)
	{
		auto& e = g_ctx->m_State;
		Banderas(*g_ctx, dest, r == 32 ? e.nCOP2A : e.nCOP2[r]);
	}
	static inline bool Tiene(u32 dest, u32 i) { return (dest & (8 >> i)) != 0; }
	static inline void PonVu(uint128& d, u32 dest, const uint128& v)
	{
		for(u32 i = 0; i < 4; i++)
			if(Tiene(dest, i)) d.nV[i] = v.nV[i];
	}

	static void Fmac(CMIPS& c, Id id, u32 op)
	{
		auto& e = c.m_State;
		const u32 dest = (op >> 21) & 15, ft = RT(op), fs = RD(op), fd = SA(op);
		const FtVu cual = OperandoVu(id, op);
		uint128 t;
		if(cual == FT_ENTERO)
			t = e.nCOP2[ft];
		else
		{
			const u32 v = cual == FT_I ? e.nCOP2I : cual == FT_Q ? e.nCOP2Q : e.nCOP2[ft].nV[cual - FT_X];
			for(u32 i = 0; i < 4; i++) t.nV[i] = v;
		}
		const uint128 s = e.nCOP2[fs];
		const uint128& a = e.nCOP2A;
		uint128 r;
		bool acum = false;
		if(id == I_VSUMA && fd != 0 && ft == 0 && cual >= FT_X && cual <= FT_Z)
			r = s; //sumar 0 es mover, sin tocar los valores
		else if(id == I_VRESTA && cual == FT_ENTERO && fs == ft)
			memset(&r, 0, sizeof(r));
		else
			for(u32 i = 0; i < 4; i++)
			{
				const u32 x = Acota(s.nV[i]), y = Acota(t.nV[i]), z = Acota(a.nV[i]);
				switch(id)
				{
				case I_VSUMAA: acum = true; [[fallthrough]];
				case I_VSUMA: r.nV[i] = Suma(x, y); break;
				case I_VRESTAA: acum = true; [[fallthrough]];
				case I_VRESTA: r.nV[i] = Resta(x, y); break;
				case I_VMULA: acum = true; [[fallthrough]];
				case I_VMUL: r.nV[i] = Mul(x, y); break;
				case I_VMADDA: acum = true; [[fallthrough]];
				case I_VMADD: r.nV[i] = Suma(z, Mul(x, y)); break;
				case I_VMSUBA: acum = true; [[fallthrough]];
				case I_VMSUB: r.nV[i] = Resta(z, Mul(x, y)); break;
				default: break;
				}
			}
		uint128& d = acum ? e.nCOP2A : e.nCOP2[fd ? fd : 32];
		PonVu(d, dest, r);
		Banderas(c, dest, d);
	}

	static void DivideVu(CMIPS& c, Id id, u32 op)
	{
		auto& e = c.m_State;
		const u32 ft = e.nCOP2[RT(op)].nV[(op >> 23) & 3], fs = e.nCOP2[RD(op)].nV[(op >> 21) & 3];
		if(id == I_VSQRT)
		{
			e.pipeQ.heldValue = Raiz(Acota(ft & 0x7FFFFFFF));
			e.nCOP2DF = 0;
		}
		else if((ft & 0x7F800000) == 0)
		{
			e.pipeQ.heldValue = 0x7F7FFFFF | ((fs ^ ft) & 0x80000000);
			e.nCOP2DF = 1;
		}
		else
		{
			e.pipeQ.heldValue = id == I_VDIV ? Div(Acota(fs), Acota(ft)) : Mul(Acota(fs), B(1.f / std::sqrt(F(Acota(ft) & 0x7FFFFFFF))));
			e.nCOP2DF = 0;
		}
		e.pipeQ.counter = 0;
		e.nCOP2Q = e.pipeQ.heldValue;
	}

	static void MemoriaVu(CMIPS& c, Id id, u32 op)
	{
		auto& e = c.m_State;
		const u32 dest = (op >> 21) & 15;
		const bool lee = id == I_VLQI || id == I_VLQD || id == I_VILWR;
		const bool entera = id == I_VILWR || id == I_VISWR;
		//El registro con la dirección: `is` al leer (y en ILWR e ISWR) e `it` al escribir
		const u32 base = (lee || entera) ? RD(op) : RT(op);
		const u32 dato = (lee || entera) ? RT(op) : RD(op);
		if((id == I_VLQD || id == I_VSQD) && (base & 15)) e.nCOP2VI[base & 15]--;
		const u32 vi = (base & 15) ? e.nCOP2VI[base & 15] : 0;
		if((id == I_VLQI || id == I_VSQI) && e.nCOP2VI[base & 15] >= (CVpu::VU_ADDR_VU1AREA_START >> 4))
		{
			u32 dir = e.nCOP2VI[base & 15] * 16 - CVpu::VU_ADDR_VU1AREA_START + CVpu::EE_ADDR_VU1AREA_START;
			for(u32 i = 0; i < 4; i++, dir += 4)
				if(lee)
				{
					const u32 v = MemoryUtils_GetWordProxy(&c, dir);
					if(dato) e.nCOP2[dato].nV[i] = v;	//VF0 no cambia
				}
				else MemoryUtils_SetWordProxy(&c, e.nCOP2[dato].nV[i], dir);
		}
		else
		{
			auto* p = reinterpret_cast<uint128*>(static_cast<u8*>(c.m_vuMem) + ((vi * 16) & 0xFFF));
			if(id == I_VILWR)
			{
				if(dato & 15)
					for(u32 i = 0; i < 4; i++)
						if(Tiene(dest, i)) { e.nCOP2VI[dato & 15] = p->nV[i] & 0xFFFF; break; }
			}
			else if(id == I_VISWR)
			{
				const u32 v = (dato & 15) ? e.nCOP2VI[dato & 15] & 0xFFFF : 0;
				for(u32 i = 0; i < 4; i++)
					if(Tiene(dest, i)) p->nV[i] = v;
			}
			else if(lee)
			{
				if(dato) PonVu(e.nCOP2[dato], dest, *p);
			}
			else
				PonVu(*p, dest, e.nCOP2[dato]);
		}
		if((id == I_VLQI || id == I_VSQI) && (base & 15)) e.nCOP2VI[base & 15]++;
	}

	//---- Enteros ----

	static inline s64 Ext(u32 v) { return static_cast<s32>(v); }

	template <typename T>
	static inline T* V(uint128& v) { return reinterpret_cast<T*>(&v); }
	template <typename T>
	static inline const T* V(const uint128& v) { return reinterpret_cast<const T*>(&v); }

	static void Divide(uint32* hi, uint32* lo, u32 a, u32 b, bool signo)
	{
		s64 c, r;
		if(b == 0)
		{
			c = (signo && static_cast<s32>(a) < 0) ? 1 : -1;
			r = Ext(a);
		}
		else if(signo && a == 0x80000000 && b == 0xFFFFFFFF)
		{
			c = Ext(0x80000000);
			r = 0;
		}
		else if(signo)
		{
			c = static_cast<s32>(a) / static_cast<s32>(b);
			r = static_cast<s32>(a) % static_cast<s32>(b);
		}
		else
		{
			c = Ext(a / b);
			r = Ext(a % b);
		}
		memcpy(lo, &c, 8);
		memcpy(hi, &r, 8);
	}

	bool g_banderasVu = false;

	//Siempre aparte: con la compilación guiada se copiaba varias veces en Bucle, que pasaba de los 100.000 bytes de Safari
	__attribute__((noinline)) void Interpreta(CMIPS& c, Id id, u32 op, u32 pc)
	{
		auto& e = c.m_State;
		const u32 rs = RS(op), rt = RT(op), rd = RD(op), sa = SA(op);
		auto g64 = [&](u32 r) -> u64& { return e.nGPR[r].nD0; };
		auto g32 = [&](u32 r) -> u32 { return e.nGPR[r].nV0; };
		auto pon = [&](u32 r, u64 v) { if(r) e.nGPR[r].nD0 = v; };
		auto ponS = [&](u32 r, u32 v) { if(r) e.nGPR[r].nD0 = static_cast<u64>(Ext(v)); };
		auto pon128 = [&](u32 r, const uint128& v) { if(r) e.nGPR[r] = v; };
		auto ponV = [&](u32 r, v128_t v) { if(r) wasm_v128_store(&e.nGPR[r], v); };
		auto vS = [&]() { return wasm_v128_load(&e.nGPR[rs]); };
		auto vT = [&]() { return wasm_v128_load(&e.nGPR[rt]); };
		auto dir = [&]() { return g32(rs) + IMM(op); };
		auto hilo = [&](uint32* hi, uint32* lo, u64 v) {
			const s64 l = Ext(static_cast<u32>(v)), h = Ext(static_cast<u32>(v >> 32));
			memcpy(lo, &l, 8);
			memcpy(hi, &h, 8);
		};
		auto acum = [&](uint32* hi, uint32* lo) { return (static_cast<u64>(hi[0]) << 32) | lo[0]; };
		auto fpu = [&](u32 r) { return Acota(e.nCOP1[r]); };
		switch(id)
		{
		case I_NADA: break;
		case I_SLL: ponS(rd, g32(rt) << sa); break;
		case I_SRL: ponS(rd, g32(rt) >> sa); break;
		case I_SRA: ponS(rd, static_cast<s32>(g32(rt)) >> sa); break;
		case I_SLLV: ponS(rd, g32(rt) << (g32(rs) & 31)); break;
		case I_SRLV: ponS(rd, g32(rt) >> (g32(rs) & 31)); break;
		case I_SRAV: ponS(rd, static_cast<s32>(g32(rt)) >> (g32(rs) & 31)); break;
		case I_MOVZ: if(g64(rt) == 0) pon(rd, g64(rs)); break;
		case I_MOVN: if(g64(rt) != 0) pon(rd, g64(rs)); break;
		case I_SYSCALL:
			e.nCOP0[CCOP_SCU::EPC] = pc;
			e.nHasException = MIPS_EXCEPTION_SYSCALL;
			break;
		case I_MFHI: { u64 v; memcpy(&v, e.nHI, 8); pon(rd, v); } break;
		case I_MFLO: { u64 v; memcpy(&v, e.nLO, 8); pon(rd, v); } break;
		case I_MFHI1: { u64 v; memcpy(&v, e.nHI1, 8); pon(rd, v); } break;
		case I_MFLO1: { u64 v; memcpy(&v, e.nLO1, 8); pon(rd, v); } break;
		case I_MTHI: memcpy(e.nHI, &g64(rs), 8); break;
		case I_MTLO: memcpy(e.nLO, &g64(rs), 8); break;
		case I_MTHI1: memcpy(e.nHI1, &g64(rs), 8); break;
		case I_MTLO1: memcpy(e.nLO1, &g64(rs), 8); break;
		case I_DSLLV: pon(rd, g64(rt) << (g32(rs) & 63)); break;
		case I_DSRLV: pon(rd, g64(rt) >> (g32(rs) & 63)); break;
		case I_DSRAV: pon(rd, static_cast<s64>(g64(rt)) >> (g32(rs) & 63)); break;
		case I_MULT: case I_MULT1: case I_MADD: case I_MADD1: case I_MULTU: case I_MULTU1: case I_MADDU: case I_MADDU1:
		{
			const bool uno = id == I_MULT1 || id == I_MULTU1 || id == I_MADD1 || id == I_MADDU1;
			const bool sin = id == I_MULTU || id == I_MULTU1 || id == I_MADDU || id == I_MADDU1;
			uint32* hi = uno ? e.nHI1 : e.nHI;
			uint32* lo = uno ? e.nLO1 : e.nLO;
			u64 v = sin ? static_cast<u64>(g32(rs)) * g32(rt) : static_cast<u64>(Ext(g32(rs)) * Ext(g32(rt)));
			if(id == I_MADD || id == I_MADD1 || id == I_MADDU || id == I_MADDU1) v += acum(hi, lo);
			hilo(hi, lo, v);
			ponS(rd, static_cast<u32>(v));
		}
		break;
		case I_DIV: Divide(e.nHI, e.nLO, g32(rs), g32(rt), true); break;
		case I_DIVU: Divide(e.nHI, e.nLO, g32(rs), g32(rt), false); break;
		case I_DIV1: Divide(e.nHI1, e.nLO1, g32(rs), g32(rt), true); break;
		case I_DIVU1: Divide(e.nHI1, e.nLO1, g32(rs), g32(rt), false); break;
		case I_ADDU: ponS(rd, g32(rs) + g32(rt)); break;
		case I_SUBU: ponS(rd, g32(rs) - g32(rt)); break;
		case I_AND: pon(rd, g64(rs) & g64(rt)); break;
		case I_OR: pon(rd, g64(rs) | g64(rt)); break;
		case I_XOR: pon(rd, g64(rs) ^ g64(rt)); break;
		case I_NOR: pon(rd, ~(g64(rs) | g64(rt))); break;
		case I_MFSA: pon(rd, e.nSA >> 3); break;
		case I_MTSA: e.nSA = (g32(rs) & 15) << 3; break;
		case I_MTSAB: e.nSA = ((g32(rs) & 15) ^ (op & 15)) << 3; break;
		case I_MTSAH: e.nSA = ((g32(rs) & 7) ^ (op & 7)) << 4; break;
		case I_SLT: pon(rd, static_cast<s64>(g64(rs)) < static_cast<s64>(g64(rt))); break;
		case I_SLTU: pon(rd, g64(rs) < g64(rt)); break;
		case I_DADDU: pon(rd, g64(rs) + g64(rt)); break;
		case I_DSUBU: pon(rd, g64(rs) - g64(rt)); break;
		case I_DSLL: pon(rd, g64(rt) << sa); break;
		case I_DSRL: pon(rd, g64(rt) >> sa); break;
		case I_DSRA: pon(rd, static_cast<s64>(g64(rt)) >> sa); break;
		case I_DSLL32: pon(rd, g64(rt) << (sa + 32)); break;
		case I_DSRL32: pon(rd, g64(rt) >> (sa + 32)); break;
		case I_DSRA32: pon(rd, static_cast<s64>(g64(rt)) >> (sa + 32)); break;
		case I_ADDIU: ponS(rt, g32(rs) + IMM(op)); break;
		case I_SLTI: pon(rt, static_cast<s64>(g64(rs)) < IMM(op)); break;
		case I_SLTIU: pon(rt, g64(rs) < static_cast<u64>(static_cast<s64>(IMM(op)))); break;
		case I_ANDI: pon(rt, g64(rs) & (op & 0xFFFF)); break;
		case I_ORI: pon(rt, g64(rs) | (op & 0xFFFF)); break;
		case I_XORI: pon(rt, g64(rs) ^ (op & 0xFFFF)); break;
		case I_LUI: ponS(rt, op << 16); break;
		case I_DADDIU: pon(rt, g64(rs) + static_cast<s64>(IMM(op))); break;

		case I_LB: { const u32 v = Lee<u8>(c, dir(), &MemoryUtils_GetByteProxy); pon(rt, static_cast<u64>(static_cast<s64>(static_cast<s8>(v)))); } break;
		case I_LBU: { const u32 v = Lee<u8>(c, dir(), &MemoryUtils_GetByteProxy); pon(rt, v); } break;
		case I_LH: { const u32 v = Lee<u16>(c, dir(), &MemoryUtils_GetHalfProxy); pon(rt, static_cast<u64>(static_cast<s64>(static_cast<s16>(v)))); } break;
		case I_LHU: { const u32 v = Lee<u16>(c, dir(), &MemoryUtils_GetHalfProxy); pon(rt, v); } break;
		case I_LW: ponS(rt, L32(c, dir())); break;
		case I_LWU: pon(rt, L32(c, dir())); break;
		case I_LD:
		{
			u64 v;
			if(u8* p = Pagina(c, dir())) memcpy(&v, p + (dir() & 0xFFF), 8);
			else v = MemoryUtils_GetDoubleProxy(&c, dir());
			pon(rt, v);
		}
		break;
		case I_LQ:
		case I_LQC2:
		{
			uint128 v;
			if(u8* p = Pagina(c, dir())) memcpy(&v, p + (dir() & 0xFF0), 16);
			else v = MemoryUtils_GetQuadProxy(&c, dir());
			if(id == I_LQ) pon128(rt, v);
			else if(rt) e.nCOP2[rt] = v;
		}
		break;
		case I_SQ:
		case I_SQC2:
		{
			const uint128 v = id == I_SQ ? e.nGPR[rt] : e.nCOP2[rt];
			if(u8* p = PaginaE(c, dir())) memcpy(p + (dir() & 0xFF0), &v, 16);
			else MemoryUtils_SetQuadProxy(&c, v, dir());
		}
		break;
		case I_SB: Escribe<u8>(c, dir(), static_cast<u8>(g32(rt)), &MemoryUtils_SetByteProxy); break;
		case I_SH: Escribe<u16>(c, dir(), static_cast<u16>(g32(rt)), &MemoryUtils_SetHalfProxy); break;
		case I_SW: E32(c, dir(), g32(rt)); break;
		case I_SD:
			if(u8* p = PaginaE(c, dir())) memcpy(p + (dir() & 0xFFF), &g64(rt), 8);
			else MemoryUtils_SetDoubleProxy(&c, g64(rt), dir());
			break;
		case I_LWL: ponS(rt, LWL_Proxy(dir(), g32(rt), &c)); break;
		case I_LWR: ponS(rt, LWR_Proxy(dir(), g32(rt), &c)); break;
		case I_LDL: pon(rt, LDL_Proxy(dir(), g64(rt), &c)); break;
		case I_LDR: pon(rt, LDR_Proxy(dir(), g64(rt), &c)); break;
		case I_SWL: SWL_Proxy(dir(), g32(rt), &c); break;
		case I_SWR: SWR_Proxy(dir(), g32(rt), &c); break;
		case I_SDL: SDL_Proxy(dir(), g64(rt), &c); break;
		case I_SDR: SDR_Proxy(dir(), g64(rt), &c); break;
		case I_LWC1: e.nCOP1[rt] = L32(c, dir()); break;
		case I_SWC1: E32(c, dir(), e.nCOP1[rt]); break;

		case I_MFC0:
			if(rd == 25) ponS(rt, (op & 1) ? e.cop0_pcr[(op >> 1) & 1] : e.cop0_pccr);
			else
			{
				if(rd == CCOP_SCU::COUNT) e.nCOP0[CCOP_SCU::COUNT]++;
				ponS(rt, e.nCOP0[rd]);
			}
			break;
		case I_MTC0:
		{
			u32 v = g32(rt);
			if(rd == CCOP_SCU::STATUS) v |= e.nCOP0[rd] & CMIPS::STATUS_EXL;
			if(rd != 25) e.nCOP0[rd] = v;
			else if(op & 1) e.cop0_pcr[(op >> 1) & 1] = v;
			else if(((op >> 1) & 31) == 0) e.cop0_pccr = v & 0x800FFBFE;
		}
		break;
		case I_ERET:
			if(e.nCOP0[CCOP_SCU::STATUS] & CMIPS::STATUS_ERL)
			{
				e.nDelayedJumpAddr = e.nCOP0[CCOP_SCU::ERROREPC];
				e.nCOP0[CCOP_SCU::STATUS] &= ~CMIPS::STATUS_ERL;
			}
			else
			{
				e.nDelayedJumpAddr = e.nCOP0[CCOP_SCU::EPC];
				e.nCOP0[CCOP_SCU::STATUS] &= ~CMIPS::STATUS_EXL;
			}
			e.nHasException = MIPS_EXCEPTION_RETURNFROMEXCEPTION;
			break;
		case I_EI:
			e.nCOP0[CCOP_SCU::STATUS] |= CMIPS::STATUS_EIE;
			e.nHasException = MIPS_EXCEPTION_CHECKPENDINGINT;
			break;
		case I_TLBR: CCOP_SCU::HandleTLBRead(&c); break;
		case I_TLBWI: CCOP_SCU::HandleTLBWrite(&c); break;
		case I_DI: e.nCOP0[CCOP_SCU::STATUS] &= ~CMIPS::STATUS_EIE; break;

		case I_MFC1: ponS(rt, e.nCOP1[rd]); break;
		case I_MTC1: e.nCOP1[rd] = g32(rt); break;
		case I_CFC1: ponS(rt, rd < 16 ? 0x2E30 : e.nFCSR); break;
		case I_CTC1: if(rd == 31) e.nFCSR = (g32(rt) & 0x0083C078) | (e.nFCSR & ~0x0083C078); break;
		case I_ADDS:
			if(g_fpuEntera) { e.nCOP1[sa] = DeDoble(Doble(e.nCOP1[rd]) + Doble(e.nCOP1[rt])); break; }
			e.nCOP1[sa] = Suma(fpu(rd), fpu(rt)); break;
		//Las exactas de GameConfig.xml (Kingdom Hearts II), sin acotar, como en Play!
		case I_ADDSX: e.nCOP1[sa] = FpAddTruncate(e.nCOP1[rd], e.nCOP1[rt]); break;
		case I_SUBSX: e.nCOP1[sa] = FpAddTruncate(e.nCOP1[rd], e.nCOP1[rt] ^ 0x80000000); break;
		case I_SUBS:
			if(g_fpuEntera) { e.nCOP1[sa] = DeDoble(Doble(e.nCOP1[rd]) - Doble(e.nCOP1[rt])); break; }
			e.nCOP1[sa] = Resta(fpu(rd), fpu(rt)); break;
		case I_MULS:
			if(g_fpuEntera) { e.nCOP1[sa] = DeDoble(Doble(e.nCOP1[rd]) * Doble(e.nCOP1[rt])); break; }
			e.nCOP1[sa] = Mul(fpu(rd), fpu(rt)); break;
		case I_DIVS:
			if(g_fpuEntera)
			{
				if((e.nCOP1[rt] & 0x7F800000) == 0) e.nCOP1[sa] = 0x7FFFFFFF | ((e.nCOP1[rd] ^ e.nCOP1[rt]) & 0x80000000);
				else e.nCOP1[sa] = DeDoble(Doble(e.nCOP1[rd]) / Doble(e.nCOP1[rt]));
				break;
			}
			if((e.nCOP1[rt] & 0x7F800000) == 0) e.nCOP1[sa] = 0x7F7FFFFF | ((e.nCOP1[rd] ^ e.nCOP1[rt]) & 0x80000000);
			else e.nCOP1[sa] = Div(fpu(rd), fpu(rt));
			break;
		case I_SQRTS:
			if(g_fpuEntera) { e.nCOP1[sa] = DeDoble(std::sqrt(Doble(e.nCOP1[rt] & 0x7FFFFFFF))); break; }
			e.nCOP1[sa] = Raiz(Acota(e.nCOP1[rt] & 0x7FFFFFFF)); break;
		case I_ABSS: e.nCOP1[sa] = e.nCOP1[rd] & 0x7FFFFFFF; break;
		case I_MOVS: e.nCOP1[sa] = e.nCOP1[rd]; break;
		case I_NEGS: e.nCOP1[sa] = e.nCOP1[rd] ^ 0x80000000; break;
		case I_RSQRTS:
			//Con un número negativo, la consola usa su valor sin signo; con cero, el mayor número (v0.106.0)
			if((e.nCOP1[rt] & 0x7F800000) == 0) e.nCOP1[sa] = (g_fpuEntera ? 0x7FFFFFFF : 0x7F7FFFFF) | ((e.nCOP1[rd] ^ e.nCOP1[rt]) & 0x80000000);
			else if(g_fpuEntera) e.nCOP1[sa] = DeDoble(Doble(e.nCOP1[rd]) / std::sqrt(Doble(e.nCOP1[rt] & 0x7FFFFFFF)));
			else e.nCOP1[sa] = Mul(fpu(rd), B(1.f / std::sqrt(F(fpu(rt) & 0x7FFFFFFF))));
			break;
		case I_ADDAS: e.nCOP1A = g_fpuEntera ? DeDoble(Doble(e.nCOP1[rd]) + Doble(e.nCOP1[rt])) : Suma(fpu(rd), fpu(rt)); break;
		case I_SUBAS: e.nCOP1A = g_fpuEntera ? DeDoble(Doble(e.nCOP1[rd]) - Doble(e.nCOP1[rt])) : Resta(fpu(rd), fpu(rt)); break;
		case I_MULAS: e.nCOP1A = g_fpuEntera ? DeDoble(Doble(e.nCOP1[rd]) * Doble(e.nCOP1[rt])) : Mul(fpu(rd), fpu(rt)); break;
		case I_MADDS: e.nCOP1[sa] = g_fpuEntera ? DeDoble(Doble(e.nCOP1A) + Doble(DeDoble(Doble(e.nCOP1[rd]) * Doble(e.nCOP1[rt])))) : Suma(Acota(e.nCOP1A), Mul(fpu(rd), fpu(rt))); break;
		case I_MSUBS: e.nCOP1[sa] = g_fpuEntera ? DeDoble(Doble(e.nCOP1A) - Doble(DeDoble(Doble(e.nCOP1[rd]) * Doble(e.nCOP1[rt])))) : Resta(Acota(e.nCOP1A), Mul(fpu(rd), fpu(rt))); break;
		case I_MADDAS: e.nCOP1A = g_fpuEntera ? DeDoble(Doble(e.nCOP1A) + Doble(DeDoble(Doble(e.nCOP1[rd]) * Doble(e.nCOP1[rt])))) : Suma(Acota(e.nCOP1A), Mul(fpu(rd), fpu(rt))); break;
		case I_MSUBAS: e.nCOP1A = g_fpuEntera ? DeDoble(Doble(e.nCOP1A) - Doble(DeDoble(Doble(e.nCOP1[rd]) * Doble(e.nCOP1[rt])))) : Resta(Acota(e.nCOP1A), Mul(fpu(rd), fpu(rt))); break;
		case I_CVTWS:
			if(g_fpuEntera) { e.nCOP1[sa] = static_cast<u32>(AEnteroPs2(e.nCOP1[rd])); break; }
			e.nCOP1[sa] = static_cast<u32>(AEntero(e.nCOP1[rd])); break;
		case I_CVTSW: e.nCOP1[sa] = B(static_cast<float>(static_cast<s32>(e.nCOP1[rd]))); break;
		case I_MAXS: case I_MINS:
			if(g_fpuEntera)
			{
				const v128_t a = wasm_f64x2_splat(Doble(e.nCOP1[rd])), b = wasm_f64x2_splat(Doble(e.nCOP1[rt]));
				e.nCOP1[sa] = DeDoble(wasm_f64x2_extract_lane(id == I_MAXS ? wasm_f64x2_max(a, b) : wasm_f64x2_min(a, b), 0));
				break;
			}
			if(id == I_MAXS) { e.nCOP1[sa] = B(wasm_f32x4_extract_lane(wasm_f32x4_max(wasm_f32x4_splat(F(fpu(rd))), wasm_f32x4_splat(F(fpu(rt)))), 0)); break; }
			e.nCOP1[sa] = B(wasm_f32x4_extract_lane(wasm_f32x4_min(wasm_f32x4_splat(F(fpu(rd))), wasm_f32x4_splat(F(fpu(rt)))), 0)); break;
		case I_CFS: case I_CEQS: case I_CLTS: case I_CLES:
		{
			static const u32 mascaras[8] = {0x00800000, 0x02000000, 0x04000000, 0x08000000, 0x10000000, 0x20000000, 0x40000000, 0x80000000};
			const u32 m = mascaras[(op >> 8) & 7];
			const double a = g_fpuEntera ? Doble(e.nCOP1[rd]) : F(fpu(rd)), b = g_fpuEntera ? Doble(e.nCOP1[rt]) : F(fpu(rt));
			const bool si = id == I_CEQS ? a == b : id == I_CLTS ? a < b : id == I_CLES ? a <= b : false;
			e.nFCSR = si ? e.nFCSR | m : e.nFCSR & ~m;
		}
		break;

		case I_PLZCW:
			if(rd)
				for(u32 i = 0; i < 2; i++)
				{
					const u32 v = e.nGPR[rs].nV[i], x = (v & 0x80000000) ? ~v : v;
					e.nGPR[rd].nV[i] = (x ? __builtin_clz(x) : 32) - 1;
				}
			break;
		case I_PMFHL:
		{
			const u32 h[4] = {e.nHI[0], e.nHI[1], e.nHI1[0], e.nHI1[1]}, l[4] = {e.nLO[0], e.nLO[1], e.nLO1[0], e.nLO1[1]};
			uint128 v = e.nGPR[rd];
			switch(sa)
			{
			case 0: v.nV[0] = l[0]; v.nV[1] = h[0]; v.nV[2] = l[2]; v.nV[3] = h[2]; break;
			case 1: v.nV[0] = l[1]; v.nV[1] = h[1]; v.nV[2] = l[3]; v.nV[3] = h[3]; break;
			case 3:
				V<u16>(v)[0] = l[0]; V<u16>(v)[1] = l[1]; V<u16>(v)[2] = h[0]; V<u16>(v)[3] = h[1];
				V<u16>(v)[4] = l[2]; V<u16>(v)[5] = l[3]; V<u16>(v)[6] = h[2]; V<u16>(v)[7] = h[3];
				break;
			case 4:
			{
				auto s = [](u32 x) { const s32 y = static_cast<s32>(x); return static_cast<u16>(y > 0x7FFF ? 0x7FFF : y < -0x8000 ? -0x8000 : y); };
				V<u16>(v)[0] = s(l[0]); V<u16>(v)[1] = s(l[1]); V<u16>(v)[2] = s(h[0]); V<u16>(v)[3] = s(h[1]);
				V<u16>(v)[4] = s(l[2]); V<u16>(v)[5] = s(l[3]); V<u16>(v)[6] = s(h[2]); V<u16>(v)[7] = s(h[3]);
			}
			break;
			}
			pon128(rd, v);
		}
		break;
		case I_PMTHL:
			if(sa == 0)
			{
				e.nLO[0] = e.nGPR[rs].nV[0]; e.nHI[0] = e.nGPR[rs].nV[1];
				e.nLO1[0] = e.nGPR[rs].nV[2]; e.nHI1[0] = e.nGPR[rs].nV[3];
			}
			break;
		case I_PSLLH: ponV(rd, wasm_i16x8_shl(vT(), sa & 15)); break;
		case I_PSRLH: ponV(rd, wasm_u16x8_shr(vT(), sa & 15)); break;
		case I_PSRAH: ponV(rd, wasm_i16x8_shr(vT(), sa & 15)); break;
		case I_PSLLW: ponV(rd, wasm_i32x4_shl(vT(), sa)); break;
		case I_PSRLW: ponV(rd, wasm_u32x4_shr(vT(), sa)); break;
		case I_PSRAW: ponV(rd, wasm_i32x4_shr(vT(), sa)); break;

		case I_PADDW: ponV(rd, wasm_i32x4_add(vS(), vT())); break;
		case I_PSUBW: ponV(rd, wasm_i32x4_sub(vS(), vT())); break;
		case I_PCGTW: ponV(rd, wasm_i32x4_gt(vS(), vT())); break;
		case I_PMAXW: ponV(rd, wasm_i32x4_max(vS(), vT())); break;
		case I_PADDH: ponV(rd, wasm_i16x8_add(vS(), vT())); break;
		case I_PSUBH: ponV(rd, wasm_i16x8_sub(vS(), vT())); break;
		case I_PCGTH: ponV(rd, wasm_i16x8_gt(vS(), vT())); break;
		case I_PMAXH: ponV(rd, wasm_i16x8_max(vS(), vT())); break;
		case I_PADDB: ponV(rd, wasm_i8x16_add(vS(), vT())); break;
		case I_PSUBB: ponV(rd, wasm_i8x16_sub(vS(), vT())); break;
		case I_PCGTB: ponV(rd, wasm_i8x16_gt(vS(), vT())); break;
		case I_PADDSW: case I_PSUBSW: case I_PADDUW: case I_PSUBUW:
		{
			uint128 v;
			for(u32 i = 0; i < 4; i++)
			{
				const u32 a = e.nGPR[rs].nV[i], b = e.nGPR[rt].nV[i];
				const s64 x = id == I_PADDSW ? Ext(a) + Ext(b) : id == I_PSUBSW ? Ext(a) - Ext(b) : id == I_PADDUW ? static_cast<s64>(a) + b : static_cast<s64>(a) - b;
				if(id == I_PADDSW || id == I_PSUBSW) v.nV[i] = static_cast<u32>(x > 0x7FFFFFFFLL ? 0x7FFFFFFFLL : x < -0x80000000LL ? -0x80000000LL : x);
				else v.nV[i] = static_cast<u32>(x > 0xFFFFFFFFLL ? 0xFFFFFFFFLL : x < 0 ? 0 : x);
			}
			pon128(rd, v);
		}
		break;
		case I_PADDSH: ponV(rd, wasm_i16x8_add_sat(vS(), vT())); break;
		case I_PSUBSH: ponV(rd, wasm_i16x8_sub_sat(vS(), vT())); break;
		case I_PADDSB: ponV(rd, wasm_i8x16_add_sat(vS(), vT())); break;
		case I_PSUBSB: ponV(rd, wasm_i8x16_sub_sat(vS(), vT())); break;
		case I_PADDUH: ponV(rd, wasm_u16x8_add_sat(vS(), vT())); break;
		case I_PSUBUH: ponV(rd, wasm_u16x8_sub_sat(vS(), vT())); break;
		case I_PADDUB: ponV(rd, wasm_u8x16_add_sat(vS(), vT())); break;
		case I_PSUBUB: ponV(rd, wasm_u8x16_sub_sat(vS(), vT())); break;
		case I_PEXTLW: ponV(rd, wasm_i32x4_shuffle(vT(), vS(), 0, 4, 1, 5)); break;
		case I_PEXTUW: ponV(rd, wasm_i32x4_shuffle(vT(), vS(), 2, 6, 3, 7)); break;
		case I_PEXTLH: ponV(rd, wasm_i16x8_shuffle(vT(), vS(), 0, 8, 1, 9, 2, 10, 3, 11)); break;
		case I_PEXTUH: ponV(rd, wasm_i16x8_shuffle(vT(), vS(), 4, 12, 5, 13, 6, 14, 7, 15)); break;
		case I_PEXTLB: ponV(rd, wasm_i8x16_shuffle(vT(), vS(), 0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23)); break;
		case I_PEXTUB: ponV(rd, wasm_i8x16_shuffle(vT(), vS(), 8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31)); break;
		case I_PPACW: ponV(rd, wasm_i32x4_shuffle(vT(), vS(), 0, 2, 4, 6)); break;
		case I_PPACH: ponV(rd, wasm_i16x8_shuffle(vT(), vS(), 0, 2, 4, 6, 8, 10, 12, 14)); break;
		case I_PPACB: ponV(rd, wasm_i8x16_shuffle(vT(), vS(), 0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30)); break;
		case I_PEXT5:
		case I_PPAC5:
		{
			uint128 v;
			for(u32 i = 0; i < 4; i++)
			{
				const u32 x = e.nGPR[rt].nV[i];
				v.nV[i] = id == I_PEXT5 ? ((x & 0x1F) << 3) | ((x & 0x3E0) << 6) | ((x & 0x7C00) << 9) | ((x & 0x8000) << 16)
				                        : ((x & 0x80000000) >> 16) | ((x & 0xF80000) >> 9) | ((x & 0xF800) >> 6) | ((x & 0xF8) >> 3);
			}
			pon128(rd, v);
		}
		break;
		case I_PABSW: ponV(rd, wasm_u32x4_min(wasm_i32x4_abs(vT()), wasm_i32x4_splat(0x7FFFFFFF))); break;
		case I_PABSH: ponV(rd, wasm_u16x8_min(wasm_i16x8_abs(vT()), wasm_i16x8_splat(0x7FFF))); break;
		case I_PCEQW: ponV(rd, wasm_i32x4_eq(vS(), vT())); break;
		case I_PCEQH: ponV(rd, wasm_i16x8_eq(vS(), vT())); break;
		case I_PCEQB: ponV(rd, wasm_i8x16_eq(vS(), vT())); break;
		case I_PMINW: ponV(rd, wasm_i32x4_min(vS(), vT())); break;
		case I_PMINH: ponV(rd, wasm_i16x8_min(vS(), vT())); break;
		case I_QFSRV:
		{
			u8 b[32];
			memcpy(b, &e.nGPR[rt], 16);
			memcpy(b + 16, &e.nGPR[rs], 16);
			uint128 v;
			memcpy(&v, b + ((e.nSA & 0x7F) >> 3), 16);
			pon128(rd, v);
		}
		break;
		case I_PSLLVW: case I_PSRLVW: case I_PSRAVW:
		{
			uint128 v;
			for(u32 i = 0; i < 2; i++)
			{
				const u32 x = e.nGPR[rt].nV[i * 2], n = e.nGPR[rs].nV[i * 2] & 31;
				const s64 r = Ext(id == I_PSLLVW ? x << n : id == I_PSRLVW ? x >> n : static_cast<u32>(static_cast<s32>(x) >> n));
				(i ? v.nD1 : v.nD0) = static_cast<u64>(r);
			}
			pon128(rd, v);
		}
		break;
		case I_PMFHI: { uint128 v; memcpy(&v.nD0, e.nHI, 8); memcpy(&v.nD1, e.nHI1, 8); pon128(rd, v); } break;
		case I_PMFLO: { uint128 v; memcpy(&v.nD0, e.nLO, 8); memcpy(&v.nD1, e.nLO1, 8); pon128(rd, v); } break;
		case I_PMTHI: memcpy(e.nHI, &e.nGPR[rs].nD0, 8); memcpy(e.nHI1, &e.nGPR[rs].nD1, 8); break;
		case I_PMTLO: memcpy(e.nLO, &e.nGPR[rs].nD0, 8); memcpy(e.nLO1, &e.nGPR[rs].nD1, 8); break;
		case I_PINTH: ponV(rd, wasm_i16x8_shuffle(vT(), vS(), 0, 12, 1, 13, 2, 14, 3, 15)); break;
		case I_PINTEH: ponV(rd, wasm_i16x8_shuffle(vT(), vS(), 0, 8, 2, 10, 4, 12, 6, 14)); break;
		case I_PMULTW: case I_PMULTUW:
		{
			uint128 v;
			for(u32 i = 0; i < 2; i++)
			{
				const u32 a = e.nGPR[rs].nV[i * 2], b = e.nGPR[rt].nV[i * 2];
				const u64 r = id == I_PMULTW ? static_cast<u64>(Ext(a) * Ext(b)) : static_cast<u64>(a) * b;
				hilo(i ? e.nHI1 : e.nHI, i ? e.nLO1 : e.nLO, r);
				(i ? v.nD1 : v.nD0) = r;
			}
			pon128(rd, v);
		}
		break;
		case I_PDIVW: case I_PDIVUW:
			for(u32 i = 0; i < 2; i++)
				Divide(i ? e.nHI1 : e.nHI, i ? e.nLO1 : e.nLO, e.nGPR[rs].nV[i * 2], e.nGPR[rt].nV[i * 2], id == I_PDIVW);
			break;
		case I_PDIVBW:
		{
			const s32 b = static_cast<s16>(e.nGPR[rt].nV0);
			const uint128 a = e.nGPR[rs];
			uint32* lo[4] = {&e.nLO[0], &e.nLO[1], &e.nLO1[0], &e.nLO1[1]};
			uint32* hi[4] = {&e.nHI[0], &e.nHI[1], &e.nHI1[0], &e.nHI1[1]};
			for(u32 i = 0; i < 4; i++)
			{
				const s32 x = static_cast<s32>(a.nV[i]);
				if(b == 0) { *lo[i] = x < 0 ? 1 : ~0u; *hi[i] = x; }
				else if(b == -1 && a.nV[i] == 0x80000000) { *lo[i] = 0x80000000; *hi[i] = 0; }
				else { *lo[i] = x / b; *hi[i] = static_cast<s32>(static_cast<s16>(x % b)); }
			}
		}
		break;
		case I_PCPYLD: { uint128 v; v.nD0 = e.nGPR[rt].nD0; v.nD1 = e.nGPR[rs].nD0; pon128(rd, v); } break;
		case I_PCPYUD: { uint128 v; v.nD0 = e.nGPR[rs].nD1; v.nD1 = e.nGPR[rt].nD1; pon128(rd, v); } break;
		case I_PMADDH: case I_PMULTH:
		{
			uint32* o[8] = {&e.nLO[0], &e.nLO[1], &e.nHI[0], &e.nHI[1], &e.nLO1[0], &e.nLO1[1], &e.nHI1[0], &e.nHI1[1]};
			for(u32 i = 0; i < 8; i++)
			{
				const u32 r = static_cast<s32>(V<s16>(e.nGPR[rs])[i]) * V<s16>(e.nGPR[rt])[i];
				*o[i] = id == I_PMADDH ? *o[i] + r : r;
			}
			if(rd)
			{
				uint128 v;
				v.nV[0] = e.nLO[0]; v.nV[1] = e.nHI[0]; v.nV[2] = e.nLO1[0]; v.nV[3] = e.nHI1[0];
				e.nGPR[rd] = v;
			}
		}
		break;
		case I_PHMADH: case I_PHMSBH:
		{
			uint32* o[4] = {e.nLO, e.nHI, e.nLO1, e.nHI1};
			uint128 v;
			for(u32 i = 0; i < 4; i++)
			{
				const s16* a = V<s16>(e.nGPR[rs]) + i * 2;
				const s16* b = V<s16>(e.nGPR[rt]) + i * 2;
				const u32 p = static_cast<u32>(a[0] * b[0]), q = static_cast<u32>(a[1] * b[1]);
				v.nV[i] = id == I_PHMADH ? q + p : q - p;
			}
			for(u32 i = 0; i < 4; i++)
			{
				o[i][0] = v.nV[i];
				o[i][1] = 0;
			}
			pon128(rd, v);
		}
		break;
		case I_PAND: ponV(rd, wasm_v128_and(vS(), vT())); break;
		case I_PXOR: ponV(rd, wasm_v128_xor(vS(), vT())); break;
		case I_POR: ponV(rd, wasm_v128_or(vS(), vT())); break;
		case I_PNOR: ponV(rd, wasm_v128_not(wasm_v128_or(vS(), vT()))); break;
		case I_PEXEH: ponV(rd, wasm_i16x8_shuffle(vT(), vT(), 2, 1, 0, 3, 6, 5, 4, 7)); break;
		case I_PREVH: ponV(rd, wasm_i16x8_shuffle(vT(), vT(), 3, 2, 1, 0, 7, 6, 5, 4)); break;
		case I_PEXCH: ponV(rd, wasm_i16x8_shuffle(vT(), vT(), 0, 2, 1, 3, 4, 6, 5, 7)); break;
		case I_PCPYH: ponV(rd, wasm_i16x8_shuffle(vT(), vT(), 0, 0, 0, 0, 4, 4, 4, 4)); break;
		case I_PEXEW: ponV(rd, wasm_i32x4_shuffle(vT(), vT(), 2, 1, 0, 3)); break;
		case I_PEXCW: ponV(rd, wasm_i32x4_shuffle(vT(), vT(), 0, 2, 1, 3)); break;
		case I_PROT3W: ponV(rd, wasm_i32x4_shuffle(vT(), vT(), 1, 2, 0, 3)); break;

		case I_QMFC2: pon128(rt, e.nCOP2[rd]); break;
		case I_QMTC2: if(rd) e.nCOP2[rd] = e.nGPR[rt]; break;
		case I_CFC2:
			if(rt == 0) break;
			if(rd < 16) { ponS(rt, e.nCOP2VI[rd] & 0xFFFF); break; }
			switch(rd)
			{
			case 16:
			{
				Mira(c, e.pipeMac, e.nCOP2MF);
				Mira(c, e.pipeSticky, e.nCOP2SF);
				u32 v = 0;
				if(e.nCOP2MF & 0x0F) v |= 1;
				if(e.nCOP2MF & 0xF0) v |= 2;
				if(e.nCOP2SF & 0x0F) v |= 0x40;
				if(e.nCOP2SF & 0xF0) v |= 0x80;
				if(e.nCOP2DF) v |= 0x20;
				e.nCOP2T = v;
				ponS(rt, v);
			}
			break;
			case 17: Mira(c, e.pipeMac, e.nCOP2MF); ponS(rt, e.nCOP2MF); break;
			case 18: Mira(c, e.pipeClip, e.nCOP2CF); ponS(rt, e.nCOP2CF); break;
			case 20: ponS(rt, e.nCOP2R); break;
			case 21: ponS(rt, e.nCOP2I); break;
			case 22: ponS(rt, e.nCOP2Q); break;
			case 26: ponS(rt, e.callMsAddr >> 3); break;
			case 29: ponS(rt, g_vu0Espera ? 1 : 0); break;	//VPU-STAT: la VU0, en marcha
			default: ponS(rt, 0); break;
			}
			break;
		case I_CTC2:
		{
			const u32 v = g32(rt);
			if(rd == 0) break;
			if(rd < 16)
			{
				e.nCOP2VI[rd] = v & 0xFFFF;
				if(g_vu0Espera) Senal();
				break;
			}
			switch(rd)
			{
			case 16:
				e.nCOP2SF = ((v & 0x40) ? 0x0F : 0) | ((v & 0x80) ? 0xF0 : 0);
				Llena(e.pipeSticky, e.nCOP2SF);
				break;
			case 18:
				e.nCOP2CF = v & 0xFFFFFF;
				Llena(e.pipeClip, e.nCOP2CF);
				break;
			case 20: e.nCOP2R = v & 0x7FFFFF; break;
			case 21: e.nCOP2I = v; break;
			case 22: e.pipeQ.heldValue = v; e.pipeQ.counter = 0; e.nCOP2Q = v; break;
			case 27: e.cmsar0 = v & 0xFFFF; break;
			case 28: MemoryUtils_SetWordProxy(&c, v, CVpu::EE_ADDR_VU_FBRST); break;
			case 31: MemoryUtils_SetWordProxy(&c, v & 0xFFFF, CVpu::EE_ADDR_VU_CMSAR1); break;
			}
		}
		break;
		case I_VSUMA: case I_VRESTA: case I_VMADD: case I_VMSUB: case I_VMUL:
		case I_VSUMAA: case I_VRESTAA: case I_VMADDA: case I_VMSUBA: case I_VMULA:
			Fmac(c, id, op);
			break;
		case I_VMAX: case I_VMINI:
		{
			const u32 dest = (op >> 21) & 15;
			const FtVu cual = OperandoVu(id, op);
			if(sa == 0) break;
			uint128 r;
			for(u32 i = 0; i < 4; i++)
			{
				const u32 s = e.nCOP2[rd].nV[i], t = cual == FT_ENTERO ? e.nCOP2[rt].nV[i] : cual == FT_I ? e.nCOP2I : e.nCOP2[rt].nV[cual - FT_X];
				const bool mayor = Comparable(s) > Comparable(t);
				r.nV[i] = id == I_VMAX ? (mayor ? s : t) : (Comparable(t) > Comparable(s) ? s : t);
			}
			PonVu(e.nCOP2[sa], dest, r);
		}
		break;
		case I_VOPMULA: case I_VOPMSUB:
		{
			const uint128 s = e.nCOP2[rd], t = e.nCOP2[rt];
			static const u8 ks[3] = {1, 2, 0}, kt[3] = {2, 0, 1};
			uint128 r = e.nCOP2[32];
			for(u32 i = 0; i < 3; i++)
			{
				const u32 m = Mul(Acota(s.nV[ks[i]]), Acota(t.nV[kt[i]]));
				if(id == I_VOPMULA) e.nCOP2A.nV[i] = m;
				else r.nV[i] = Resta(Acota(e.nCOP2A.nV[i]), m);
			}
			if(id == I_VOPMSUB)
			{
				e.nCOP2[32] = r;
				Banderas(c, 14, r);
				if(sa) PonVu(e.nCOP2[sa], 14, r);
			}
		}
		break;
		case I_VIADD: case I_VISUB: case I_VIAND: case I_VIOR:
		{
			const u32 a = (rd & 15) ? e.nCOP2VI[rd & 15] : 0, b = (rt & 15) ? e.nCOP2VI[rt & 15] : 0;
			if(sa & 15) e.nCOP2VI[sa & 15] = id == I_VIADD ? a + b : id == I_VISUB ? a - b : id == I_VIAND ? a & b : a | b;
		}
		break;
		case I_VIADDI:
			if(rt & 15) e.nCOP2VI[rt & 15] = ((rd & 15) ? e.nCOP2VI[rd & 15] : 0) + static_cast<u32>(static_cast<s32>(sa << 27) >> 27);
			break;
		case I_VCALLMS:
			e.callMsEnabled = 1;
			e.callMsAddr = ((op >> 6) & 0x7FFF) << 3;
			e.nHasException = MIPS_EXCEPTION_VU_CALLMS;
			break;
		case I_VCALLMSR:
			e.callMsEnabled = 1;
			e.callMsAddr = e.cmsar0 << 3;
			e.nHasException = MIPS_EXCEPTION_VU_CALLMS;
			break;
		case I_VITOF: case I_VFTOI:
			if(rt)
			{
				static const float k[4] = {1.f, 16.f, 4096.f, 32768.f};
				const float m = k[op & 3];
				uint128 r;
				for(u32 i = 0; i < 4; i++)
				{
					const u32 v = e.nCOP2[rd].nV[i];
					if(id == I_VITOF) r.nV[i] = (op & 3) ? B(static_cast<float>(static_cast<s32>(v)) / m) : B(static_cast<float>(static_cast<s32>(v)));
					else r.nV[i] = static_cast<u32>(AEntero((op & 3) ? Mul(v, B(m)) : v));
				}
				PonVu(e.nCOP2[rt], (op >> 21) & 15, r);
			}
			break;
		case I_VMOVE: if(rt) PonVu(e.nCOP2[rt], (op >> 21) & 15, uint128(e.nCOP2[rd])); break;
		case I_VMR32:
			if(rt)
			{
				const uint128 s = e.nCOP2[rd];
				uint128 r;
				r.nV[0] = s.nV[1]; r.nV[1] = s.nV[2]; r.nV[2] = s.nV[3]; r.nV[3] = s.nV[0];
				PonVu(e.nCOP2[rt], (op >> 21) & 15, r);
			}
			break;
		case I_VABS:
			if(rt)
			{
				uint128 r;
				for(u32 i = 0; i < 4; i++) r.nV[i] = e.nCOP2[rd].nV[i] & 0x7FFFFFFF;
				PonVu(e.nCOP2[rt], (op >> 21) & 15, r);
			}
			break;
		case I_VCLIP:
		{
			u32 v = Ultimo(e.pipeClip) << 6;
			const float w = std::fabs(F(e.nCOP2[rt].nV[3]));
			for(u32 i = 0; i < 3; i++)
			{
				const float x = F(e.nCOP2[rd].nV[i]);
				if(x > w) v |= 1 << (i * 2);
				if(x < -w) v |= 2 << (i * 2);
			}
			Cola(c, e.pipeClip, v);
		}
		break;
		case I_VLQI: case I_VSQI: case I_VLQD: case I_VSQD: case I_VILWR: case I_VISWR: MemoriaVu(c, id, op); break;
		case I_VDIV: case I_VSQRT: case I_VRSQRT: DivideVu(c, id, op); break;
		case I_VWAITQ: e.pipeQ.counter = 0; e.nCOP2Q = e.pipeQ.heldValue; break;
		case I_VMTIR: if(rt & 15) e.nCOP2VI[rt & 15] = e.nCOP2[rd].nV[(op >> 21) & 3]; break;
		case I_VMFIR:
			if(rt)
			{
				const u32 v = (rd & 15) ? static_cast<u32>(static_cast<s32>(static_cast<s16>(e.nCOP2VI[rd & 15]))) : 0;
				uint128 r;
				for(u32 i = 0; i < 4; i++) r.nV[i] = v;
				PonVu(e.nCOP2[rt], (op >> 21) & 15, r);
			}
			break;
		case I_VRNEXT:
			e.nCOP2R = ((e.nCOP2R << 1) ^ ((e.nCOP2R >> 4) & 1) ^ ((e.nCOP2R >> 22) & 1)) & 0x7FFFFF;
			[[fallthrough]];
		case I_VRGET:
			if(rt)
			{
				uint128 r;
				for(u32 i = 0; i < 4; i++) r.nV[i] = e.nCOP2R | 0x3F800000;
				PonVu(e.nCOP2[rt], (op >> 21) & 15, r);
			}
			break;
		case I_VRINIT: e.nCOP2R = e.nCOP2[rd].nV[(op >> 21) & 3] & 0x7FFFFF; break;
		case I_VRXOR: e.nCOP2R = (e.nCOP2R ^ e.nCOP2[rd].nV[(op >> 21) & 3]) & 0x7FFFFF; break;
		default: break;
		}
	}

	bool Salta(CMIPS& c, Id id, u32 op)
	{
		auto& e = c.m_State;
		const s64 s = static_cast<s64>(e.nGPR[RS(op)].nD0), t = static_cast<s64>(e.nGPR[RT(op)].nD0);
		static const u32 mascaras[8] = {0x00800000, 0x02000000, 0x04000000, 0x08000000, 0x10000000, 0x20000000, 0x40000000, 0x80000000};
		switch(id)
		{
		case I_J: case I_JAL: case I_JR: case I_JALR: return true;
		case I_BEQ: case I_BEQL: return s == t;
		case I_BNE: case I_BNEL: return s != t;
		case I_BLEZ: case I_BLEZL: return s <= 0;
		case I_BGTZ: case I_BGTZL: return s > 0;
		case I_BLTZ: case I_BLTZL: case I_BLTZAL: case I_BLTZALL: return s < 0;
		case I_BGEZ: case I_BGEZL: case I_BGEZAL: case I_BGEZALL: return s >= 0;
		case I_BC1F: case I_BC1FL: return (e.nFCSR & mascaras[(op >> 18) & 7]) == 0;
		case I_BC1T: case I_BC1TL: return (e.nFCSR & mascaras[(op >> 18) & 7]) != 0;
		case I_BC2F: case I_BC2FL: return true;
		case I_BC0F: case I_BC0FL: return e.nCOP0[CCOP_SCU::CPCOND0] == 0;
		case I_BC0T: return e.nCOP0[CCOP_SCU::CPCOND0] != 0;
		default: return false;
		}
	}
}
