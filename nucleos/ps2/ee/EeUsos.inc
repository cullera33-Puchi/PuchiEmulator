	//---- Qué lee y qué escribe cada instrucción ----

	//`mata` es lo que cambia seguro y entero; `toca`, lo que puede cambiar
	struct Usos
	{
		Conjunto lee, mata, toca;
	};

	static void TodosVf(Conjunto& c)
	{
		c.v[0] = c.v[1] = ~0ULL;
		c.v[2] = 15;
	}

	static bool EsFmac(Id id)
	{
		switch(id)
		{
		case I_VSUMA: case I_VRESTA: case I_VMADD: case I_VMSUB: case I_VMUL:
		case I_VSUMAA: case I_VRESTAA: case I_VMADDA: case I_VMSUBA: case I_VMULA:
			return true;
		default: return false;
		}
	}
	static bool AcumuladorVu(Id id) { return id == I_VSUMAA || id == I_VRESTAA || id == I_VMADDA || id == I_VMSUBA || id == I_VMULA; }
	static bool SumaProductoVu(Id id) { return id == I_VMADD || id == I_VMSUB || id == I_VMADDA || id == I_VMSUBA; }

	static void UsosDe(Id id, u32 op, Usos& u)
	{
		const u32 f = g_usos[id], rs = RS(op), rt = RT(op), rd = RD(op), sa = SA(op);
		auto G = [](u32 r) { return 1ULL << r; };
		auto escribe = [&](u64 g) { u.mata.g |= g; u.toca.g |= g; };
		auto escribeF = [&](u64 g) { u.mata.f |= g; u.toca.f |= g; };
		if(f & (LRS | QRS)) u.lee.g |= G(rs);
		if(f & (LRT | QRT)) u.lee.g |= G(rt);
		if(f & LRD) u.lee.g |= G(rd);
		//Con 64 bits cambia solo la mitad baja; de la alta se ocupa Registros (GuardaAltos), esté viva o no
		if(f & ERD) escribe(G(rd));
		if(f & ERT) escribe(G(rt));
		if(f & ERA) escribe(G(31));
		if(f & VRD) escribe(G(rd));
		if(f & VRT) escribe(G(rt));
		if(f & LHL) u.lee.g |= G(G_HI) | G(G_LO);
		if(f & LH1) u.lee.g |= G(G_HI1) | G(G_LO1);
		//PMTHL solo cambia parte: por la memoria. PMULTH y PMADDH los cambian enteros
		const bool enteros = !(f & RARO) || id == I_PMULTH || id == I_PMADDH;
		if(f & EHL) { if(!enteros) u.toca.g |= G(G_HI) | G(G_LO); else if(id == I_MTHI) escribe(G(G_HI)); else if(id == I_MTLO) escribe(G(G_LO)); else escribe(id == I_PMTHI ? G(G_HI) : id == I_PMTLO ? G(G_LO) : G(G_HI) | G(G_LO)); }
		if(f & EH1) { if(!enteros) u.toca.g |= G(G_HI1) | G(G_LO1); else if(id == I_MTHI1) escribe(G(G_HI1)); else if(id == I_MTLO1) escribe(G(G_LO1)); else escribe(id == I_PMTHI ? G(G_HI1) : id == I_PMTLO ? G(G_LO1) : G(G_HI1) | G(G_LO1)); }
		if(f & LFS) u.lee.f |= G(rd);
		if(f & LFT) u.lee.f |= G(rt);
		if(f & LFA) u.lee.f |= G(F_ACC);
		if(f & EFD) escribeF(G(sa));
		if(f & EFS) escribeF(G(rd));
		if(f & EFT) escribeF(G(rt));
		if(f & EFA) escribeF(G(F_ACC));
		switch(id)
		{
		case I_CFS: case I_CEQS: case I_CLTS: case I_CLES:
			if((op >> 8) & 7) { u.lee.g |= G(G_CC); u.toca.g |= G(G_CC); }	//otra condición: solo cambia su bit
			else escribe(G(G_CC));
			break;
		case I_PMFHL: if(sa == 2 || sa > 4) { u.mata.g = 0; u.lee.g |= G(rd); } break;
		case I_CTC1: if(rd == 31) escribe(G(G_CC)); break;
		case I_CFC1: case I_BC1F: case I_BC1T: case I_BC1FL: case I_BC1TL: u.lee.g |= G(G_CC); break;
		default: break;
		}
		if(f & VU)
		{
			const u32 dest = Elementos((op >> 21) & 15);
			auto escribeV = [&](u32 r, u32 cuales) { if(r) { u.mata.V(r, cuales); u.toca.V(r, cuales); } };
			switch(id)
			{
			case I_LQC2: escribeV(rt, 15); break;
			case I_SQC2: u.lee.V(rt, 15); break;
			case I_QMFC2: u.lee.V(rd, 15); break;
			case I_QMTC2: escribeV(rd, 15); break;
			case I_CFC2: u.lee.f |= G(F_Q) | G(F_I); break;
			case I_CTC2:
				u.toca.f |= G(F_Q) | G(F_I);
				//Puede seguir un programa de la VU0, que lee y cambia cualquiera de sus registros (v0.169.0)
				if(g_ctc2Avisa && rd < 16)
				{
					TodosVf(u.lee);
					TodosVf(u.toca);
					u.lee.f |= G(F_Q) | G(F_I);
				}
				break;
			case I_VMAX: case I_VMINI:
			case I_VSUMA: case I_VRESTA: case I_VMADD: case I_VMSUB: case I_VMUL:
			case I_VSUMAA: case I_VRESTAA: case I_VMADDA: case I_VMSUBA: case I_VMULA:
			{
				u.lee.V(rd, dest);
				const FtVu cual = OperandoVu(id, op);
				if(cual == FT_ENTERO) u.lee.V(rt, dest);
				else if(cual == FT_I) u.lee.f |= G(F_I);
				else if(cual == FT_Q) u.lee.f |= G(F_Q);
				else u.lee.V(rt, 1u << (cual - FT_X));
				if(SumaProductoVu(id)) u.lee.V(V_ACC, dest);
				escribeV(AcumuladorVu(id) ? static_cast<u32>(V_ACC) : sa, dest);
			}
			break;
			case I_VOPMULA: u.lee.V(rd, 7); u.lee.V(rt, 7); escribeV(V_ACC, 7); break;
			case I_VOPMSUB: u.lee.V(rd, 7); u.lee.V(rt, 7); u.lee.V(V_ACC, 7); escribeV(sa, 7); break;
			case I_VITOF: case I_VFTOI: case I_VMOVE: case I_VABS: u.lee.V(rd, dest); escribeV(rt, dest); break;
			case I_VMR32: u.lee.V(rd, 15); escribeV(rt, dest); break;
			case I_VMFIR: escribeV(rt, dest); break;
			case I_VMTIR: u.lee.V(rd, 1u << ((op >> 21) & 3)); break;
			case I_VCLIP: u.lee.V(rd, 7); u.lee.V(rt, 8); break;
			case I_VDIV: case I_VRSQRT: u.lee.V(rd, 1u << ((op >> 21) & 3)); [[fallthrough]];
			case I_VSQRT: u.lee.V(rt, 1u << ((op >> 23) & 3)); escribeF(G(F_Q)); break;
			case I_VWAITQ: u.lee.f |= G(F_Q); u.toca.f |= G(F_Q); break;
			case I_VRXOR: case I_VRINIT: u.lee.V(rd, 1u << ((op >> 21) & 3)); break;
			case I_VRGET: case I_VRNEXT: escribeV(rt, dest); break;
			case I_VIADD: case I_VISUB: case I_VIADDI: case I_VIAND: case I_VIOR: break;
			default: //las hace el intérprete
				TodosVf(u.lee);
				TodosVf(u.toca);
				u.lee.f |= G(F_Q) | G(F_I);
				u.toca.f |= G(F_Q) | G(F_I);
				break;
			}
		}
		u.toca.g &= ~1ULL;
		u.mata.g &= ~1ULL;
	}
