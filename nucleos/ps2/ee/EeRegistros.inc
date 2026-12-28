	//---- Registros: dónde está el valor de cada uno en cada momento ----
	//
	//Cada registro puede tener su valor en la memoria del procesador, en una variable de WebAssembly o en varias a la
	//vez, y se convierte solo cuando hace falta:
	//  Enteros: M (64 bits bajos en la memoria), H (los altos), L (i64), W (i32, con el valor extendido con signo),
	//  P (i32 con los 32 bajos, sin saber los altos), V (los 128 en un v128) y K (constante conocida)
	//  FPU: M, R (los bits en un v128) y D (en doble precisión, que es como se opera)
	//  Unidad vectorial, por elemento: m (memoria), v (bits en un v128) y d (doble precisión, en dos v128)

	enum : u8 { gM = 1, gH = 2, gL = 4, gW = 8, gV = 16, gK = 32, gP = 64 };
	enum : u8 { fM = 1, fR = 2, fD = 4 };
	enum : u32
	{
		G_HI = 32, G_LO, G_HI1, G_LO1, G_CC, NG,
		F_ACC = 32, F_Q, F_I, NF,
		V_ACC = 32, NV
	};

	struct Estado
	{
		u8 g[NG];
		u8 f[NF];
		u8 vm[NV], vv[NV], vd[NV];
		u64 k[NG];
		//Bases ya comprobadas (v0.116.0): la variable con su sitio en la memoria de la app, o 0 si no está en la RAM sin
		//código, y cuánto ha cambiado el registro desde entonces
		u8 q[32];
		s32 qd[32];

		void EnMemoria()
		{
			memset(q, 0, sizeof(q));
			memset(qd, 0, sizeof(qd));
			memset(g, gM | gH, sizeof(g));
			memset(f, fM, sizeof(f));
			memset(vm, 15, sizeof(vm));
			memset(vv, 0, sizeof(vv));
			memset(vd, 0, sizeof(vd));
			memset(k, 0, sizeof(k));
		}
	};

	//Conjunto de registros (los vectoriales, por elemento)
	struct Conjunto
	{
		u64 g = 0, f = 0, v[3] = {};
		void Todo() { g = f = v[0] = v[1] = v[2] = ~0ULL; }
		void V(u32 r, u32 mascara) { v[r >> 4] |= static_cast<u64>(mascara) << ((r & 15) * 4); }
		u32 V(u32 r) const { return (v[r >> 4] >> ((r & 15) * 4)) & 15; }
		void Une(const Conjunto& o) { g |= o.g; f |= o.f; for(int i = 0; i < 3; i++) v[i] |= o.v[i]; }
		void Quita(const Conjunto& o) { g &= ~o.g; f &= ~o.f; for(int i = 0; i < 3; i++) v[i] &= ~o.v[i]; }
		bool operator==(const Conjunto& o) const { return g == o.g && f == o.f && v[0] == o.v[0] && v[1] == o.v[1] && v[2] == o.v[2]; }
	};

	static inline u32 Elementos(u32 dest) { return ((dest >> 3) & 1) | ((dest >> 1) & 2) | ((dest << 1) & 4) | ((dest << 3) & 8); }
	static inline bool EsExt(u64 k) { return static_cast<u64>(static_cast<s64>(static_cast<s32>(k))) == k; }

	struct Registros
	{
		Codigo* c = nullptr;
		Estado s;
		bool exacto = false;
		bool redondeo = true;
		bool entera = false; //g_fpuEntera
		bool fijas = false;	//con las variables numeradas siempre igual, solo para comparar (v0.135.0)

		//Variables: cada una se crea la primera vez que se usa
		enum Clase { C_L, C_W, C_V, C_R, C_D, C_VV, C_D0, C_D1, C_T32, C_T64, C_TV, C_COND, C_JR, C_VUELTA, C_PC, C_Q, CLASES };
		bool usada[CLASES][64] = {};
		u16 numero[CLASES][64] = {};
		u32 t32 = 0, t64 = 0, tv = 0;

		u32 Var(Clase cl, u32 r);
		u32 T32() { return Var(C_T32, t32++); }
		u32 T64() { return Var(C_T64, t64++); }
		u32 TV() { return Var(C_TV, tv++); }

		static u32 Ctx(size_t desp) { return static_cast<u32>(reinterpret_cast<uintptr_t>(&g_ctx->m_State) + desp); }
		static u32 DirG(u32 r)
		{
			switch(r)
			{
			case G_HI: return Ctx(offsetof(MIPSSTATE, nHI));
			case G_LO: return Ctx(offsetof(MIPSSTATE, nLO));
			case G_HI1: return Ctx(offsetof(MIPSSTATE, nHI1));
			case G_LO1: return Ctx(offsetof(MIPSSTATE, nLO1));
			}
			return Ctx(offsetof(MIPSSTATE, nGPR)) + r * 16;
		}
		static u32 DirF(u32 r)
		{
			switch(r)
			{
			case F_ACC: return Ctx(offsetof(MIPSSTATE, nCOP1A));
			case F_Q: return Ctx(offsetof(MIPSSTATE, nCOP2Q));
			case F_I: return Ctx(offsetof(MIPSSTATE, nCOP2I));
			}
			return Ctx(offsetof(MIPSSTATE, nCOP1)) + r * 4;
		}
		static u32 DirV(u32 r) { return r == V_ACC ? Ctx(offsetof(MIPSSTATE, nCOP2A)) : Ctx(offsetof(MIPSSTATE, nCOP2)) + r * 16; }

		void CargaI(u8 op, u32 dir) { c->I(0); c->M(op, dir); }
		void CargaV(u32 op, u32 dir) { c->I(0); c->MV(op, dir); }

		//---- Enteros ----

		static constexpr s32 QMAX = 30000;	//con los 16 bits de un acceso, no llega a 64 KB
		void SinQ(u32 r) { if(r < 32) s.q[r] = 0; }
		void PasaQ(u32 r, u32 q, s32 d) { if(r && r < 32 && q && d > -QMAX && d < QMAX) { s.q[r] = static_cast<u8>(q); s.qd[r] = d; } }
		//Una variable que no use ningún registro
		u32 RanuraQ() const
		{
			u64 u = 1;
			for(u32 r = 0; r < 32; r++) u |= 1ULL << s.q[r];
			return static_cast<u32>(__builtin_ctzll(~u));
		}

		//LO y HI (y LO1 y HI1) juntos en un vector, LO en la mitad baja: es como los dejan PMULTH y PMADDH (v0.159.0). Con gV,
		//la mitad de ese vector vale; gH está siempre, porque no tienen mitad alta propia
		static bool EsHiLo(u32 r) { return r >= G_HI && r <= G_LO1; }
		static u32 VarV(u32 r) { return EsHiLo(r) ? r | 1 : r; }
		static u8 Mitad(u32 r) { return EsHiLo(r) && !(r & 1) ? 1 : 0; }
		void LeePar(u32 lo)
		{
			const u32 hi = lo - 1, v = Var(C_V, lo);
			if(!(s.g[lo] & s.g[hi] & gV))
			{
				LeeL(lo);
				c->V(V_i64x2_splat);
				LeeL(hi);
				c->VCarril(V_i64x2_replace, 1);
				c->Pon(v);
				s.g[lo] |= gV;
				s.g[hi] |= gV;
			}
			c->Lee(v);
		}
		void EscPar(u32 lo)
		{
			c->Pon(Var(C_V, lo));
			s.g[lo] = s.g[lo - 1] = gV | gH;
		}

		bool EsW(u32 r) const { return r == 0 || (s.g[r] & gW) || ((s.g[r] & gK) && EsExt(s.k[r])); }
		bool EsK(u32 r) const { return r == 0 || (s.g[r] & gK); }
		u64 K(u32 r) const { return r == 0 ? 0 : s.k[r]; }

		void LeeW(u32 r)
		{
			u8& m = s.g[r];
			if(EsK(r)) c->I(static_cast<u32>(K(r)));
			else if(m & (gW | gP)) c->Lee(Var(C_W, r));
			else if(m & gL) { c->Lee(Var(C_L, r)); c->O(W_BAJA); }
			else if(m & gV)
			{
				c->Lee(Var(C_V, VarV(r)));
				c->VCarril(V_i32x4_extract, Mitad(r) * 2);
				c->PonYLee(Var(C_W, r));
				m |= gP;
			}
			else
			{
				CargaI(W_L32, DirG(r));
				c->PonYLee(Var(C_W, r));
				m |= gP;
			}
		}
		void LeeL(u32 r)
		{
			u8& m = s.g[r];
			if(EsK(r)) c->L(K(r));
			else if(m & gL) c->Lee(Var(C_L, r));
			else
			{
				if(m & gW) { c->Lee(Var(C_W, r)); c->O(W_EXT_S); }
				else if(m & gV) { c->Lee(Var(C_V, VarV(r))); c->VCarril(V_i64x2_extract, Mitad(r)); }
				else CargaI(W_L64, DirG(r));
				c->PonYLee(Var(C_L, r));
				m |= gL;
			}
		}
		void LeeV(u32 r)
		{
			u8& m = s.g[r];
			if(r == 0) { c->Vector(0, 0); return; }
			if(m & gV) { c->Lee(Var(C_V, r)); return; }
			if(m & gM) CargaV(V_load, DirG(r));
			else
			{
				c->I(Codigo::Alta(DirG(r) + 8));
				LeeL(r);
				c->V(V_i64x2_splat);
				c->MV(V_load64_lane, Codigo::Baja(DirG(r) + 8));
				c->O(1);
			}
			c->PonYLee(Var(C_V, r));
			m |= gV;
		}
		//Antes de cambiar los 64 bits bajos: que los altos no se pierdan
		void GuardaAltos(u32 r)
		{
			u8& m = s.g[r];
			if((m & gV) && !(m & gH))
			{
				c->I(Codigo::Alta(DirG(r) + 8));
				c->Lee(Var(C_V, r));
				c->MV(V_store64_lane, Codigo::Baja(DirG(r) + 8));
				c->O(1);
				m |= gH;
			}
		}
		void EscW(u32 r)
		{
			if(r == 0) { c->O(W_TIRA); return; }
			GuardaAltos(r);
			SinQ(r);
			c->Pon(Var(C_W, r));
			s.g[r] = (s.g[r] & gH) | gW | gP;
		}
		void EscL(u32 r)
		{
			if(r == 0) { c->O(W_TIRA); return; }
			GuardaAltos(r);
			SinQ(r);
			c->Pon(Var(C_L, r));
			s.g[r] = (s.g[r] & gH) | gL;
		}
		void EscV(u32 r)
		{
			if(r == 0) { c->O(W_TIRA); return; }
			SinQ(r);
			c->Pon(Var(C_V, r));
			s.g[r] = gV;
		}
		void EscK(u32 r, u64 k)
		{
			if(r == 0) return;
			GuardaAltos(r);
			SinQ(r);
			s.g[r] = (s.g[r] & gH) | gK;
			s.k[r] = k;
		}
		//rd = rs, los 64 bits bajos
		void Mueve(u32 rd, u32 rs)
		{
			if(rd == rs || rd == 0) return;
			if(EsK(rs)) EscK(rd, K(rs));
			else if(s.g[rs] & gW) { LeeW(rs); EscW(rd); }
			else { LeeL(rs); EscL(rd); }
			if(rs < 32) PasaQ(rd, s.q[rs], s.qd[rs]);
		}
		void VuelcaG(u32 r)
		{
			u8& m = s.g[r];
			if(r == 0) return;
			if(r == G_CC)
			{
				if(m & gM) return;
				c->I(Codigo::Alta(Ctx(offsetof(MIPSSTATE, nFCSR))));
				CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nFCSR)));
				c->I(~0x00800000u);
				c->O(W_Y);
				c->Lee(Var(C_W, r));
				c->I(23);
				c->O(W_SHL);
				c->O(W_O);
				c->M(W_E32, Codigo::Baja(Ctx(offsetof(MIPSSTATE, nFCSR))));
				m |= gM;
				return;
			}
			if((m & gV) && !(m & (gM | gH)))
			{
				c->I(Codigo::Alta(DirG(r)));
				c->Lee(Var(C_V, r));
				c->MV(V_store, Codigo::Baja(DirG(r)));
				m |= gM | gH;
				return;
			}
			if(!(m & gM))
			{
				c->I(Codigo::Alta(DirG(r)));
				if(m & gK) c->L(s.k[r]);
				else if(m & gL) c->Lee(Var(C_L, r));
				else if(m & gW) { c->Lee(Var(C_W, r)); c->O(W_EXT_S); }
				else { c->Lee(Var(C_V, VarV(r))); c->VCarril(V_i64x2_extract, Mitad(r)); }
				c->M(W_E64, Codigo::Baja(DirG(r)));
				m |= gM;
			}
			GuardaAltos(r);
		}
		void LeeCC()
		{
			u8& m = s.g[G_CC];
			if(m & gW) { c->Lee(Var(C_W, G_CC)); return; }
			CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nFCSR)));
			c->I(23);
			c->O(W_SHR_U);
			c->I(1);
			c->O(W_Y);
			c->PonYLee(Var(C_W, G_CC));
			m |= gW;
		}
		void EscCC()
		{
			c->Pon(Var(C_W, G_CC));
			s.g[G_CC] = gW | gH;
		}

		//---- FPU ----

		//Infinitos y NaN no existen en la PS2: el mayor valor posible
		void Acota()
		{
			c->Vector(0x7F7FFFFF7F7FFFFFULL, 0x7F7FFFFF7F7FFFFFULL);
			c->V(V_i32x4_min_s);
			c->Vector(0xFF7FFFFFFF7FFFFFULL, 0xFF7FFFFFFF7FFFFFULL);
			c->V(V_i32x4_min_u);
		}
		//Con todo el alcance de la consola (g_fpuEntera): los bits de un registro, en doble precisión y sin perder ninguno. Los
		//63 bits de arriba, puestos en su sitio de la doble precisión con el exponente tal cual, y el exponente se corrige
		//multiplicando: así los ceros y los más pequeños también salen exactos
		bool Entera(u32 r) const { return entera && r != F_I && r != F_Q; }
		void DobleDeBits()
		{
			c->V(V_i64x2_extend_low_s);
			c->I(29);
			c->V(V_i64x2_shl);
			c->Vector(0x8FFFFFFFE0000000ULL, 0x8FFFFFFFE0000000ULL);
			c->V(V_and);
			c->Vector(0x77F0000000000000ULL, 0x77F0000000000000ULL); //2^896
			c->V(V_f64x2_mul);
		}
		//Y al revés, desde la variable `x`. Sin variables nuevas: también se usa en las salidas, que se escriben al final
		void BitsDeDoble(u32 x)
		{
			c->Lee(x);
			c->Lee(x);
			c->Vector(0x47FFFFFFE0000000ULL, 0x47FFFFFFE0000000ULL); //0x7FFFFFFF, el mayor de la consola
			c->V(V_f64x2_min);
			c->Vector(0xC7FFFFFFE0000000ULL, 0xC7FFFFFFE0000000ULL);
			c->V(V_f64x2_max);
			c->Vector(0x07F0000000000000ULL, 0x07F0000000000000ULL); //2^-896
			c->V(V_f64x2_mul);
			c->I(3);
			c->V(V_i64x2_shl);
			c->Vector(0x8000000000000000ULL, 0x8000000000000000ULL);
			c->V(V_bitselect);
			c->Vector(0, 0);
			c->Mezcla([](int i) { return (i & 3) + 4; });
		}
		//Lo mismo que Recorta, para la FPU
		void RecortaF()
		{
			if(!entera) { Recorta(); return; }
			if(redondeo)
			{
				c->Vector(0xFFFFFFFFE0000000ULL, 0xFFFFFFFFE0000000ULL);
				c->V(V_and);
			}
			if(exacto || !redondeo)
			{
				const u32 x = TV();
				c->Pon(x);
				BitsDeDoble(x);
				DobleDeBits();
			}
		}
		//El resultado de una operación en doble precisión, a los 24 bits de la consola y hacia cero
		void Recorta()
		{
			if(redondeo)
			{
				c->Vector(0xFFFFFFFFE0000000ULL, 0xFFFFFFFFE0000000ULL);
				c->V(V_and);
			}
			if(exacto || !redondeo)
			{
				c->V(V_demote_zero);
				Acota();
				c->V(V_promote_low);
			}
		}
		void LeeR(u32 r)
		{
			u8& m = s.f[r];
			if(m & fR) { c->Lee(Var(C_R, r)); return; }
			if((m & fD) && !(m & fM))	//lo de la memoria manda: en doble precisión puede estar acotado
			{
				if(Entera(r)) BitsDeDoble(Var(C_D, r));
				else
				{
					c->Lee(Var(C_D, r));
					c->V(V_demote_zero);
					Acota();
				}
			}
			else CargaV(V_load32_zero, DirF(r));
			c->PonYLee(Var(C_R, r));
			m |= fR;
		}
		void LeeD(u32 r)
		{
			u8& m = s.f[r];
			if(m & fD) { c->Lee(Var(C_D, r)); return; }
			if(m & fR) c->Lee(Var(C_R, r));
			else CargaV(V_load32_zero, DirF(r));
			if(Entera(r)) DobleDeBits();
			else
			{
				Acota();
				c->V(V_promote_low);
			}
			c->PonYLee(Var(C_D, r));
			m |= fD;
		}
		void EscR(u32 r) { c->Pon(Var(C_R, r)); s.f[r] = fR; }
		void EscD(u32 r) { c->Pon(Var(C_D, r)); s.f[r] = fD; }
		void VuelcaF(u32 r)
		{
			u8& m = s.f[r];
			if(m & fM) return;
			c->I(Codigo::Alta(DirF(r)));
			LeeR(r);
			c->MVCarril(V_store32_lane, Codigo::Baja(DirF(r)), 0);
			if(r == F_Q)
			{
				c->I(Codigo::Alta(Ctx(offsetof(MIPSSTATE, pipeQ.heldValue))));
				LeeR(r);
				c->MVCarril(V_store32_lane, Codigo::Baja(Ctx(offsetof(MIPSSTATE, pipeQ.heldValue))), 0);
				c->I(Codigo::Alta(Ctx(offsetof(MIPSSTATE, pipeQ.counter))));
				c->I(0);
				c->M(W_E32, Codigo::Baja(Ctx(offsetof(MIPSSTATE, pipeQ.counter))));
			}
			m |= fM;
		}

		//---- Unidad vectorial ----

		//De los dos vectores de la pila, los elementos de `mascara` del segundo y el resto del primero
		void Junta(u32 mascara)
		{
			c->Mezcla([&](int i) { return ((mascara >> (i >> 2)) & 1) ? 16 + i : i; });
		}
		//Los elementos `hace` de VF, con sus bits, en la pila (los demás, con cualquier cosa)
		void LeeVf(u32 r, u32 hace)
		{
			if(r == 0) { c->Vector(0, 0x3F80000000000000ULL); return; }
			u8 &m = s.vm[r], &v = s.vv[r];
			const u32 falta = hace & ~v;
			if(falta)
			{
				const u32 var = Var(C_VV, r);
				const u32 deM = falta & m, deD = falta & ~m;
				if(deM)
				{
					if(v == 0)
					{
						CargaV(V_load, DirV(r));
						v = m;
					}
					else
					{
						c->Lee(var);
						CargaV(V_load, DirV(r));
						Junta(deM);
						v |= deM;
					}
					c->Pon(var);
				}
				if(deD)
				{
					const bool junta = v != 0;
					if(junta) c->Lee(var);
					if((deD & 3) && (deD & 12))
					{
						c->Lee(Var(C_D0, r));
						c->V(V_demote_zero);
						c->Lee(Var(C_D1, r));
						c->V(V_demote_zero);
						c->Mezcla([](int i) { return i < 8 ? i : i + 8; });
					}
					else if(deD & 3)
					{
						c->Lee(Var(C_D0, r));
						c->V(V_demote_zero);
					}
					else
					{
						c->Lee(Var(C_D1, r));
						c->V(V_demote_zero);
						c->Vector(0, 0);
						c->Mezcla([](int i) { return i & 7; });
					}
					Acota();
					if(junta) Junta(deD);
					c->Pon(var);
					v |= deD;
				}
			}
			c->Lee(Var(C_VV, r));
		}
		//La mitad `h` (xy o zw) en doble precisión, con al menos los elementos `hace` (dos bits)
		void LeeVd(u32 r, u32 h, u32 hace)
		{
			if(r == 0) { c->Vector(0, h ? 0x3FF0000000000000ULL : 0); return; }
			const u32 var = Var(h ? C_D1 : C_D0, r);
			const u32 d = (s.vd[r] >> (h * 2)) & 3;
			if((hace & ~d) == 0) { c->Lee(var); return; }
			const u32 bits = ((s.vv[r] | s.vm[r]) >> (h * 2)) & 3;
			LeeVf(r, bits << (h * 2));
			Acota();
			if(h) { c->Vector(0, 0); c->Mezcla([](int i) { return (i & 7) + 8; }); }
			c->V(V_promote_low);
			const u32 solo = d & ~bits;
			if(solo)
			{
				c->Lee(var);
				c->Mezcla([&](int i) { return ((solo >> (i >> 3)) & 1) ? 16 + i : i; });
			}
			c->PonYLee(var);
			s.vd[r] = static_cast<u8>((s.vd[r] & ~(3 << (h * 2))) | ((bits | solo) << (h * 2)));
		}
		//Un elemento repetido en los dos carriles
		void LeeVbc(u32 r, u32 e)
		{
			if(r == 0) { const u64 k = e == 3 ? 0x3FF0000000000000ULL : 0; c->Vector(k, k); return; }
			LeeVd(r, e >> 1, 1u << (e & 1));
			c->VCarril(V_f64x2_extract, e & 1);
			c->V(V_f64x2_splat);
		}
		//Pone la mitad `h` de VF, los elementos `cuales` (dos bits)
		void EscVd(u32 r, u32 h, u32 cuales)
		{
			const u32 var = Var(h ? C_D1 : C_D0, r);
			const u32 otro = 3 & ~cuales;
			const u32 d = (s.vd[r] >> (h * 2)) & 3, bits = ((s.vv[r] | s.vm[r]) >> (h * 2)) & 3;
			const u32 solo = otro & d & ~bits;
			if(solo)
			{
				c->Lee(var);
				c->Mezcla([&](int i) { return ((solo >> (i >> 3)) & 1) ? 16 + i : i; });
			}
			c->Pon(var);
			s.vd[r] = static_cast<u8>((s.vd[r] & ~(3 << (h * 2))) | ((cuales | solo) << (h * 2)));
			s.vv[r] &= ~(cuales << (h * 2));
			s.vm[r] &= ~(cuales << (h * 2));
		}
		//Pone los elementos `cuales` de VF, con sus bits
		void EscVf(u32 r, u32 cuales)
		{
			const u32 var = Var(C_VV, r);
			const u32 otros = s.vv[r] & ~cuales;
			if(otros)
			{
				c->Lee(var);
				Junta(otros);
			}
			c->Pon(var);
			s.vv[r] = static_cast<u8>(otros | cuales);
			s.vd[r] &= ~cuales;
			s.vm[r] &= ~cuales;
		}
		void VuelcaV(u32 r, u32 cuales = 15)
		{
			const u32 falta = cuales & ~s.vm[r];
			if(!falta || r == 0) return;
			c->I(Codigo::Alta(DirV(r)));
			if(falta == 15 || (s.vv[r] == 15))
			{
				LeeVf(r, 15);
				c->MV(V_store, Codigo::Baja(DirV(r)));
				s.vm[r] = 15;
				return;
			}
			LeeVf(r, falta);
			const u32 var = Var(C_VV, r);
			bool primero = true;
			auto guarda = [&](u32 op, u32 carril, u32 desp) {
				if(!primero) { c->I(Codigo::Alta(DirV(r))); c->Lee(var); }
				primero = false;
				c->MVCarril(op, Codigo::Baja(DirV(r)) + desp, static_cast<u8>(carril));
			};
			for(u32 h = 0; h < 2; h++)
			{
				const u32 x = (falta >> (h * 2)) & 3;
				if(x == 3) guarda(V_store64_lane, h, h * 8);
				else if(x) guarda(V_store32_lane, h * 2 + (x >> 1), h * 8 + (x >> 1) * 4);
			}
			s.vm[r] |= falta;
		}

		void VuelcaTodo()
		{
			for(u32 r = 1; r < NG; r++) VuelcaG(r);
			for(u32 r = 0; r < NF; r++) VuelcaF(r);
			for(u32 r = 1; r < NV; r++) VuelcaV(r);
		}
		void OlvidaTodo() { s.EnMemoria(); }

		//---- Encuentros de caminos ----

		//Deja los registros vivos como los espera el destino
		void Convierte(const Estado& d, const Conjunto& vivos)
		{
			for(u32 r = 1; r < NG; r++)
			{
				u8& m = s.g[r];
				const u8 q = d.g[r];
				if((q & gH) && !(m & gH)) GuardaAltos(r);
				if(!((vivos.g >> r) & 1)) continue;
				if((q & gM) && !(m & gM)) VuelcaG(r);
				if((q & gV) && !(m & gV)) { LeeV(r); c->O(W_TIRA); }
				if((q & gL) && !(m & gL))
				{
					if(m & gK) { c->L(s.k[r]); c->Pon(Var(C_L, r)); m |= gL; }
					else { LeeL(r); c->O(W_TIRA); }
				}
				if((q & (gW | gP)) && !(m & (q & gW ? gW : gW | gP)))
				{
					if(r == G_CC) { LeeCC(); c->O(W_TIRA); }
					else if((m & gK) || (m & gL))
					{
						LeeW(r);
						c->Pon(Var(C_W, r));
						m |= gP;
					}
					else { LeeW(r); c->O(W_TIRA); }
				}
			}
			for(u32 r = 0; r < NF; r++)
			{
				if(!((vivos.f >> r) & 1)) continue;
				const u8 q = d.f[r];
				if((q & fM) && !(s.f[r] & fM)) VuelcaF(r);
				if((q & fR) && !(s.f[r] & fR)) { LeeR(r); c->O(W_TIRA); }
				if((q & fD) && !(s.f[r] & fD)) { LeeD(r); c->O(W_TIRA); }
			}
			for(u32 r = 1; r < NV; r++)
			{
				const u32 vivo = vivos.V(r);
				if(!vivo) continue;
				if(const u32 x = d.vm[r] & vivo & ~s.vm[r]) VuelcaV(r, x);
				if(const u32 x = d.vv[r] & vivo; x & ~s.vv[r]) { LeeVf(r, x); c->O(W_TIRA); }
				for(u32 h = 0; h < 2; h++)
					if(const u32 x = (d.vd[r] & vivo) >> (h * 2) & 3; x & ~(s.vd[r] >> (h * 2) & 3)) { LeeVd(r, h, x); c->O(W_TIRA); }
			}
		}
	};
