//PuchiEmulator: ver IopInterprete.h. Cada instrucción hace lo mismo que el código que genera Play! para ella con registros
//de 32 bits (MA_MIPSIV.cpp y COP_SCU.cpp), y el final del bloque, lo de CBasicBlock::CompileEpilog

#include "IopInterprete.h"
#include "COP_SCU.h"
#include "MemoryUtils.h"

extern "C"
{
	uint32 LWL_Proxy(uint32, uint32, CMIPS*);
	uint32 LWR_Proxy(uint32, uint32, CMIPS*);
	void SWL_Proxy(uint32, uint32, CMIPS*);
	void SWR_Proxy(uint32, uint32, CMIPS*);
}

namespace PuchiIop
{
	uint32 g_umbral = 100;
	uint32 g_interpretados = 0, g_compilados = 0;

	static const uint32* Codigo(CMIPS& c, uint32 ini, uint32 fin)
	{
		if(!c.m_pageLookup) return nullptr;
		auto a = static_cast<const uint8*>(c.m_pageLookup[ini / MIPS_PAGE_SIZE]), b = static_cast<const uint8*>(c.m_pageLookup[fin / MIPS_PAGE_SIZE]);
		//Un bloque puede cruzar de una página a la siguiente
		if(!a || b != a + (fin / MIPS_PAGE_SIZE - ini / MIPS_PAGE_SIZE) * MIPS_PAGE_SIZE) return nullptr;
		return reinterpret_cast<const uint32*>(a + ini % MIPS_PAGE_SIZE);
	}

	bool Sabe(uint32 op)
	{
		const uint32 rt = (op >> 16) & 31, rd = (op >> 11) & 31;
		if(!op) return true;
		switch(op >> 26)
		{
		case 0x00:
			switch(op & 0x3F)
			{
			case 0x00: case 0x02: case 0x03: case 0x04: case 0x06: case 0x07:
			case 0x08: case 0x09: case 0x0C: case 0x0D: case 0x0F:
			case 0x10: case 0x11: case 0x12: case 0x13:
			case 0x18: case 0x19: case 0x1A: case 0x1B:
			case 0x20: case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: case 0x26: case 0x27:
				return true;
			//Play! escribe el resultado también si el destino es el registro 0
			case 0x2A: case 0x2B: return rd != 0;
			}
			return false;
		case 0x01: return rt == 0 || rt == 1 || rt == 16 || rt == 17;
		case 0x02: case 0x03: case 0x04: case 0x05: case 0x06: case 0x07: return true;
		case 0x08: case 0x0A: case 0x0B: return rt != 0;
		case 0x09: case 0x0C: case 0x0D: case 0x0E: case 0x0F: return true;
		case 0x10:
			switch((op >> 21) & 31)
			{
			case 0: return rt != 0 && rd != 25 && rd != CCOP_SCU::COUNT;
			case 4: return rd != 25;
			}
			return false;
		case 0x20: case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: case 0x26:
		case 0x28: case 0x29: case 0x2A: case 0x2B: case 0x2E:
			return true;
		}
		return false;
	}

	bool Vale(CMIPS& c, uint32 ini, uint32 fin)
	{
		auto p = Codigo(c, ini, fin);
		if(!p) return false;
		for(uint32 i = 0; i <= (fin - ini) / 4; i++)
			if(!Sabe(p[i])) return false;
		return true;
	}

	template <typename T>
	static inline T* Pag(void* const* tabla, uint32 d)
	{
		auto p = static_cast<uint8*>(tabla[d / MIPS_PAGE_SIZE]);
		return p ? reinterpret_cast<T*>(p + (d & (MIPS_PAGE_SIZE - sizeof(T)))) : nullptr;
	}

	//El final de un bloque de n instrucciones
	static inline void Acaba(MIPSSTATE& s, uint32 n)
	{
		s.cycleQuota -= static_cast<int32>(n);
		if(s.cycleQuota <= 0) s.nHasException |= MIPS_EXCEPTION_STATUS_QUOTADONE;
		if(s.nDelayedJumpAddr != MIPS_INVALID_PC)
		{
			s.nPC = s.nDelayedJumpAddr;
			s.nDelayedJumpAddr = MIPS_INVALID_PC;
		}
		else s.nPC += n * 4;
	}

	//Una instrucción, sin contar sus ciclos
	static inline void Una(CMIPS& c, uint32 op, uint32 pc)
	{
		if(!op) return;
		auto& s = c.m_State;
#define R(x) s.nGPR[x].nV[0]
		const uint32 rs = (op >> 21) & 31, rt = (op >> 16) & 31, rd = (op >> 11) & 31, sa = (op >> 6) & 31;
		const uint32 con = static_cast<uint32>(static_cast<int32>(static_cast<int16>(op)));
		const uint32 sin = op & 0xFFFF;
		auto salta = [&](bool si) { s.nDelayedJumpAddr = si ? pc + 4 + (con << 2) : MIPS_INVALID_PC; };
		switch(op >> 26)
		{
		case 0x00:
		{
			const uint32 a = R(rs), b = R(rt);
			uint32 r;
			switch(op & 0x3F)
			{
			case 0x00: r = b << sa; break;
			case 0x02: r = b >> sa; break;
			case 0x03: r = static_cast<uint32>(static_cast<int32>(b) >> sa); break;
			case 0x04: r = b << (a & 31); break;
			case 0x06: r = b >> (a & 31); break;
			case 0x07: r = static_cast<uint32>(static_cast<int32>(b) >> (a & 31)); break;
			case 0x08: s.nDelayedJumpAddr = a; return;
			case 0x09: s.nDelayedJumpAddr = a; r = pc + 8; break;
			case 0x0C:
				s.nCOP0[CCOP_SCU::EPC] = pc;
				s.nHasException = MIPS_EXCEPTION_SYSCALL;
				return;
			case 0x10: if(rd) s.nGPR[rd].nV[1] = s.nHI[1]; r = s.nHI[0]; break;
			case 0x11: s.nHI[0] = a; s.nHI[1] = s.nGPR[rs].nV[1]; return;
			case 0x12: if(rd) s.nGPR[rd].nV[1] = s.nLO[1]; r = s.nLO[0]; break;
			case 0x13: s.nLO[0] = a; s.nLO[1] = s.nGPR[rs].nV[1]; return;
			case 0x18: case 0x19:
			{
				const uint64 m = (op & 1) ? static_cast<uint64>(a) * b : static_cast<uint64>(static_cast<int64>(static_cast<int32>(a)) * static_cast<int32>(b));
				s.nLO[0] = static_cast<uint32>(m);
				s.nHI[0] = static_cast<uint32>(m >> 32);
				if(rd) s.nGPR[rd].nV[1] = s.nLO[1];
				r = s.nLO[0];
				break;
			}
			case 0x1A:
				if(!b) { s.nLO[0] = static_cast<int32>(a) < 0 ? 1 : ~0u; s.nHI[0] = a; }
				else if(a == 0x80000000 && b == 0xFFFFFFFF) { s.nLO[0] = 0x80000000; s.nHI[0] = 0; }
				else { s.nLO[0] = static_cast<uint32>(static_cast<int32>(a) / static_cast<int32>(b)); s.nHI[0] = static_cast<uint32>(static_cast<int32>(a) % static_cast<int32>(b)); }
				return;
			case 0x1B:
				if(!b) { s.nLO[0] = ~0u; s.nHI[0] = a; }
				else { s.nLO[0] = a / b; s.nHI[0] = a % b; }
				return;
			case 0x20: case 0x21: r = a + b; break;
			case 0x22: case 0x23: r = a - b; break;
			case 0x24: r = a & b; break;
			case 0x25: r = a | b; break;
			case 0x26: r = a ^ b; break;
			case 0x27: r = ~(a | b); break;
			case 0x2A: r = static_cast<int32>(a) < static_cast<int32>(b); break;
			case 0x2B: r = a < b; break;
			default: return; //BREAK y SYNC
			}
			if(rd) R(rd) = r;
			return;
		}
		case 0x01:
			if(rt & 16) R(31) = pc + 8;
			salta((static_cast<int32>(R(rs)) >= 0) == ((rt & 1) != 0));
			return;
		case 0x03: R(31) = pc + 8; [[fallthrough]];
		case 0x02: s.nDelayedJumpAddr = (pc & 0xF0000000) | ((op & 0x03FFFFFF) << 2); return;
		case 0x04: salta(R(rs) == R(rt)); return;
		case 0x05: salta(R(rs) != R(rt)); return;
		case 0x06: salta(static_cast<int32>(R(rs)) <= 0); return;
		case 0x07: salta(static_cast<int32>(R(rs)) > 0); return;
		case 0x08: R(rt) = R(rs) + con; return;
		case 0x09:
			if(rt) R(rt) = R(rs) + con;
			else if(!rs)
			{
				//Los módulos del IOP llaman así a las funciones de otros módulos
				s.nCOP0[CCOP_SCU::EPC] = pc;
				s.nHasException = MIPS_EXCEPTION_SYSCALL;
			}
			return;
		case 0x0A: R(rt) = static_cast<int32>(R(rs)) < static_cast<int32>(con); return;
		case 0x0B: R(rt) = R(rs) < con; return;
		case 0x0C: if(rt) R(rt) = R(rs) & sin; return;
		case 0x0D: if(rt) R(rt) = R(rs) | sin; return;
		case 0x0E: if(rt) { R(rt) = R(rs) ^ sin; s.nGPR[rt].nV[1] = s.nGPR[rs].nV[1]; } return;
		case 0x0F: if(rt) R(rt) = sin << 16; return;
		case 0x10:
			if(rs == 0) R(rt) = s.nCOP0[rd];
			else s.nCOP0[rd] = rd == CCOP_SCU::STATUS ? R(rt) | (s.nCOP0[rd] & CMIPS::STATUS_EXL) : R(rt);
			return;
		}
		const uint32 d = R(rs) + con;
		uint32 r;
		switch(op >> 26)
		{
		case 0x20: case 0x24:
			if(!rt) return;
			if(auto p = Pag<uint8>(c.m_pageLookup, d)) r = *p; else r = MemoryUtils_GetByteProxy(&c, d);
			if((op >> 26) == 0x20) r = static_cast<uint32>(static_cast<int32>(static_cast<int8>(r)));
			break;
		case 0x21: case 0x25:
			if(!rt) return;
			if(auto p = Pag<uint16>(c.m_pageLookup, d)) r = *p; else r = MemoryUtils_GetHalfProxy(&c, d);
			if((op >> 26) == 0x21) r = static_cast<uint32>(static_cast<int32>(static_cast<int16>(r)));
			break;
		case 0x23:
			if(!rt) return;
			if(auto p = Pag<uint32>(c.m_pageLookup, d)) r = *p; else r = MemoryUtils_GetWordProxy(&c, d);
			break;
		case 0x22: if(!rt) return; r = LWL_Proxy(d, R(rt), &c); break;
		case 0x26: if(!rt) return; r = LWR_Proxy(d, R(rt), &c); break;
		case 0x28: if(auto p = Pag<uint8>(c.m_pageLookupWrite, d)) *p = static_cast<uint8>(R(rt)); else MemoryUtils_SetByteProxy(&c, R(rt), d); return;
		case 0x29: if(auto p = Pag<uint16>(c.m_pageLookupWrite, d)) *p = static_cast<uint16>(R(rt)); else MemoryUtils_SetHalfProxy(&c, R(rt), d); return;
		case 0x2B: if(auto p = Pag<uint32>(c.m_pageLookupWrite, d)) *p = R(rt); else MemoryUtils_SetWordProxy(&c, R(rt), d); return;
		case 0x2A: SWL_Proxy(d, R(rt), &c); return;
		case 0x2E: SWR_Proxy(d, R(rt), &c); return;
		default: return;
		}
		R(rt) = r;
#undef R
	}

	void Ejecuta(CMIPS& c, uint32 ini, uint32 fin)
	{
		auto& s = c.m_State;
		auto* codigo = Codigo(c, ini, fin);
		const uint32 n = (fin - ini) / 4 + 1;
		g_interpretados++;
		for(uint32 i = 0; i < n; i++) Una(c, codigo[i], s.nPC + i * 4);
		Acaba(s, n);
	}

	//Un salto con hueco, también los que el intérprete no hace: con uno detrás de otro, el bloque acaba en el primero
	bool Salta(uint32 op)
	{
		const uint32 rt = (op >> 16) & 31, f = op & 0x3F;
		switch(op >> 26)
		{
		case 0x00: return f == 0x08 || f == 0x09;
		case 0x01: return (rt & 0x0C) == 0 && op != 0;
		case 0x02: case 0x03: case 0x04: case 0x05: case 0x06: case 0x07:
		case 0x14: case 0x15: case 0x16: case 0x17:
			return true;
		case 0x10: case 0x11: case 0x12: return ((op >> 21) & 31) == 8;
		}
		return false;
	}

	//El bloque que empieza en el PC, hasta donde acabaría el de Play! (CGenericMipsExecutor::PartitionFunction), desde su
	//instrucción «desde»: las anteriores ya las ha hecho una región (v0.138.0)
	void Interpreta(CMIPS& c, uint32 desde)
	{
		auto& s = c.m_State;
		auto* codigo = reinterpret_cast<const uint32*>(static_cast<const uint8*>(c.m_pageLookup[s.nPC / MIPS_PAGE_SIZE]) + s.nPC % MIPS_PAGE_SIZE);
		uint32 i = desde;
		if(desde && Salta(codigo[desde - 1])) Una(c, codigo[i++], s.nPC + desde * 4);
		else
			for(;;)
			{
				const uint32 op = codigo[i];
				Una(c, op, s.nPC + i * 4);
				i++;
				if(Salta(op))
				{
					if(!Salta(codigo[i]))
					{
						Una(c, codigo[i], s.nPC + i * 4);
						i++;
					}
					break;
				}
				if((op & 0xFC00003F) == 0x0000000C || i > MAX_BLOQUE) break;
			}
		Acaba(s, i);
	}
}
