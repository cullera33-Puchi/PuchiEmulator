	//---- Una instrucción que no es salto ----

	enum Ayuda : u32
	{
		A_LEE8, A_LEE16, A_LEE32, A_LEE64, A_LEE128, A_LEE32U, A_LEE64U,
		A_G8, A_G16, A_G32, A_G64, A_G128, A_G32U, A_G64U,
		A_INTERPRETA, A_CORTA, A_BANDERAS, A_MIRA, A_ABRE, A_SISTEMA, A_PORCION, A_LLAMA, A_HUECO, AYUDAS
	};

	struct Instrucciones : Registros
	{
		u32 vCiclos = 0, vHondo = 1;	//variables que son parámetros de la función
		u32 iniBloque = 0;		//dirección del bloque, para los registros del hardware que la miran
		s32 saK = -1;			//el registro SA, si se sabe
		bool banderas = false;		//las de la VU0 las lee alguien

		void Llama(Ayuda a) { c->O(W_LLAMA, a); }
		void Descarta() { c->O(W_TIRA); }

		void PorW(u32 rd, u32 a, u32 b, u8 op)
		{
			LeeW(a);
			LeeW(b);
			c->O(op);
			EscW(rd);
		}
		void PorL(u32 rd, u32 a, u32 b, u8 op)
		{
			LeeL(a);
			LeeL(b);
			c->O(op);
			EscL(rd);
		}
		void Logica(u32 rd, u32 a, u32 b, u8 op32, u8 op64)
		{
			if(EsW(a) && EsW(b)) PorW(rd, a, b, op32);
			else PorL(rd, a, b, op64);
		}
		void Vectores(u32 rd, u32 a, u32 b, u32 op)
		{
			LeeV(a);
			LeeV(b);
			c->V(op);
			EscV(rd);
		}
		template <typename Fn>
		void Baraja(u32 rd, u32 a, u32 b, Fn&& f)
		{
			LeeV(a);
			LeeV(b);
			c->Mezcla(f);
			EscV(rd);
		}
		//Elementos de `bits` bits: índice del primero (0 a n-1) o del segundo (n a 2n-1)
		void BarajaDe(u32 rd, u32 a, u32 b, u32 bytes, std::initializer_list<u8> idx)
		{
			const u8* p = idx.begin();
			Baraja(rd, a, b, [&](int i) { return p[i / bytes] * bytes + i % bytes; });
		}

		//---- Memoria ----

		static u32 DirRam() { return static_cast<u32>(reinterpret_cast<uintptr_t>(g_ram)); }
		static u32 DirSpr() { return static_cast<u32>(reinterpret_cast<uintptr_t>(g_ctx->m_pageLookup[0x70000])); }
		static u32 TablaLee() { return static_cast<u32>(reinterpret_cast<uintptr_t>(g_ctx->m_pageLookup)); }
		static u32 TablaEscribe() { return static_cast<u32>(reinterpret_cast<uintptr_t>(g_ctx->m_pageLookupWrite)); }

		//La dirección (alineada o no) en una variable nueva. Verdadero si es una constante, que queda en `k`
		bool Direccion(u32 rs, s32 imm, bool de16, u32& var, u32& k)
		{
			if(EsK(rs))
			{
				k = static_cast<u32>(K(rs)) + imm;
				if(de16) k &= ~15u;
				return true;
			}
			var = T32();
			LeeW(rs);
			if(imm) { c->I(imm); c->O(W_SUMA); }
			if(de16) { c->I(~15u); c->O(W_Y); }
			c->Pon(var);
			return false;
		}
		//---- Una comprobación para varios accesos (v0.116.0) ----
		//
		//Cada escritura mira en la tabla de páginas si su página tiene código, y cada lectura, si está en la RAM. Casi todas
		//van con la misma base que otra de al lado (la pila, un objeto): se mira una vez, para la base, y vale para todo lo
		//que haya a menos de 64 KB, porque g_ramLibre dice que ni ese trozo ni los de los lados tienen código

		static u32 TablaLibre() { return static_cast<u32>(reinterpret_cast<uintptr_t>(g_ramLibre)); }
		static bool SoloRam(const Ins& ins) { return (ins.visto & ~VISTO_RAM) == 0; }
		//La variable de la base de `rs`, o 0
		u32 BaseQ(const Ins& ins, u32 rs, bool calcula)
		{
			if(rs == 0 || EsK(rs) || !g_opciones.bases || !SoloRam(ins) || (DirRam() & 15)) return 0;
			if(s.q[rs]) return s.q[rs];
			if(!calcula || !ins.visto) return 0;
			const u32 k = RanuraQ();
			LeeW(rs);
			c->I(16);
			c->O(W_SHR_U);
			c->M(W_L8S, TablaLibre());
			LeeW(rs);
			c->I(DirRam());
			c->O(W_SUMA);
			c->O(W_Y);
			if(Directo(ins)) { c->PonYLee(Var(C_Q, k)); SaleSiNo(); }
			else c->Pon(Var(C_Q, k));
			s.q[rs] = static_cast<u8>(k);
			s.qd[rs] = 0;
			return k;
		}
		//Deja la dirección en la pila y devuelve lo que falta por sumar en la propia instrucción
		u32 DirQ(u32 k, s32 d, bool de16)
		{
			c->Lee(Var(C_Q, k));
			if(!de16 && d >= 0) return static_cast<u32>(d);
			if(d) { c->I(d); c->O(W_SUMA); }
			if(de16) { c->I(~15u); c->O(W_Y); }
			return 0;
		}
		static bool EsEscritura(u32 id) { return id == I_SB || id == I_SH || id == I_SW || id == I_SD || id == I_SQ || id == I_SQC2 || id == I_SWC1; }
		//Si detrás hay bastantes accesos con la misma base como para mirarla ya en una lectura
		const Bloque* bAct = nullptr;
		u32 iAct = 0;
		bool Compensa(u32 rs) const
		{
			if(!bAct) return false;
			u32 puntos = 0;
			for(u32 j = iAct + 1; j < bAct->n; j++)
			{
				const Ins& y = bAct->ins[j];
				if(EsSalto(static_cast<Id>(y.id))) continue;
				if((g_usos[y.id] & MEM) && RS(y.op) == rs && y.visto && SoloRam(y)) puntos += EsEscritura(y.id) ? 2 : 1;
				if(puntos >= 2) return true;
				Usos u;
				UsosDe(static_cast<Id>(y.id), y.op, u);
				if((u.toca.g >> rs) & 1) break;
			}
			return false;
		}

		//---- Salir en lugar de llamar (v0.135.0) ----
		//
		//Una llamada, aunque no se haga nunca, estropea lo que la rodea: el motor de Safari solo puede dejar en registros,
		//al pasar por ella, unos pocos valores, y ninguno de los de 128 bits; los demás van a la pila y vuelven en cada
		//acceso. Con lo que se ha visto en el intérprete se sabe qué accesos van siempre a la RAM o a la memoria rápida: en
		//esos, el camino raro guarda los registros y sale de la región. El intérprete hace la instrucción y, si pasa a
		//menudo, la región se traduce otra vez con la llamada (Fallo, en EeDespacho.cpp)

		u32 pcFallo = 0;	//por dónde sigue el intérprete: la instrucción, o el salto si va en su hueco
		u32 cuentaFallo = 0;	//las instrucciones del bloque que ya se han hecho, o las que sobran en la cuenta
		static bool Directo(const Ins& ins) { return g_opciones.salidas && !(ins.visto & VISTO_OTRA); }
		//Con la condición de que todo va bien en la pila
		void SaleSiNo();

		//Lee de la memoria y deja el valor en la pila. `op` es la instrucción de WebAssembly (o la vectorial)
		void Lectura(const Ins& ins, u32 rs, s32 imm, u32 op, bool vec, TipoW tipo, Ayuda lenta, bool de16 = false, u32 cruza = 0)
		{
			u32 a = 0, k = 0;
			auto lee = [&](u32 desp) { if(vec) c->MV(op, desp); else c->M(static_cast<u8>(op), desp); };
			auto llama = [&]() {
				c->I(iniBloque);
				Llama(lenta);
				//Una espera a un registro del hardware (Play! la reconoce al leerlo): la región sale (v0.106.0)
				c->Lee(vCiclos);
				Llama(A_MIRA);
				c->Pon(vCiclos);
				//La ayuda da el valor sin signo: se extiende como la instrucción
				switch(op)
				{
				case W_L8S: if(!vec) c->O(W_EXT8_S); break;
				case W_L16S: if(!vec) c->O(W_EXT16_S); break;
				case V_load32_zero: if(vec) { c->V(V_i32x4_splat); } break;
				}
			};
			const bool sale = Directo(ins);
			if(const u32 q = BaseQ(ins, rs, ins.visto && Compensa(rs)))
			{
				if(sale) { lee(DirQ(q, s.qd[rs] + imm, de16)); return; }
				ListoW(rs);
				c->Lee(Var(C_Q, q));
				c->CasiSiempre();
				c->O(W_SI, tipo);
				lee(DirQ(q, s.qd[rs] + imm, de16));
				c->O(W_SINO);
				LeeW(rs);
				if(imm) { c->I(imm); c->O(W_SUMA); }
				if(de16) { c->I(~15u); c->O(W_Y); }
				llama();
				c->O(W_FIN);
				return;
			}
			if(Direccion(rs, imm, de16, a, k))
			{
				if(k < TAM_RAM - 64) { c->I(k); lee(DirRam()); }
				else if(k - 0x70000000 < 0x4000 - 64) { c->I(k - 0x70000000); lee(DirSpr()); }
				else { c->I(k); llama(); }
				return;
			}
			if(ins.visto == VISTO_SPR)
			{
				const u32 b = T32();
				c->Lee(a);
				c->I(0x90000000u);
				c->O(W_SUMA);
				c->PonYLee(b);
				c->I(0x4000 - 64);
				c->O(W_LT_U);
				if(sale)
				{
					SaleSiNo();
					c->Lee(b);
					lee(DirSpr());
					return;
				}
				c->CasiSiempre();
				c->O(W_SI, tipo);
				c->Lee(b);
				lee(DirSpr());
			}
			else if(ins.visto & ~(VISTO_RAM | VISTO_PEGADA))
			{
				const u32 p = T32();
				c->Lee(a);
				c->I(12);
				c->O(W_SHR_U);
				c->I(2);
				c->O(W_SHL);
				c->M(W_L32, TablaLee());
				c->PonYLee(p);
				if(cruza)
				{
					c->I(0);
					c->O(W_NE);
					c->Lee(a);
					c->I(0xFFF);
					c->O(W_Y);
					c->I(0x1000 - cruza);
					c->O(W_LE_U);
					c->O(W_Y);
				}
				if(sale)
				{
					SaleSiNo();
					c->Lee(p);
					c->Lee(a);
					c->I(0xFFF);
					c->O(W_Y);
					c->O(W_SUMA);
					lee(0);
					return;
				}
				c->O(W_SI, tipo);
				c->Lee(p);
				c->Lee(a);
				c->I(0xFFF);
				c->O(W_Y);
				c->O(W_SUMA);
				lee(0);
			}
			else
			{
				c->Lee(a);
				c->I(TAM_RAM - 64);
				c->O(W_LT_U);
				if(sale)
				{
					SaleSiNo();
					c->Lee(a);
					lee(DirRam());
					return;
				}
				c->CasiSiempre();
				c->O(W_SI, tipo);
				c->Lee(a);
				lee(DirRam());
			}
			c->O(W_SINO);
			c->Lee(a);
			llama();
			c->O(W_FIN);
		}
		//La escritura en sí, con la dirección y el valor en la pila
		void GuardaM(u32 op, bool vec, u32 desp)
		{
			if(!vec) c->M(static_cast<u8>(op), desp);
			else if(op == V_store) c->MV(op, desp);
			else c->MVCarril(op, desp, 0);
		}
		//Escribe. `valor` deja en la pila lo que se escribe, sin cambiar dónde está cada registro
		template <typename Fn>
		void Escritura(const Ins& ins, u32 rs, s32 imm, u32 op, bool vec, Fn&& valor, Ayuda lenta, bool de16 = false, u32 cruza = 0)
		{
			u32 a = 0, k = 0;
			if(const u32 q = BaseQ(ins, rs, true))
			{
				if(Directo(ins))
				{
					const u32 desp = DirQ(q, s.qd[rs] + imm, de16);
					valor();
					GuardaM(op, vec, desp);
					return;
				}
				ListoW(rs);
				c->Lee(Var(C_Q, q));
				c->CasiSiempre();
				c->O(W_SI, 0x40);
				const u32 desp = DirQ(q, s.qd[rs] + imm, de16);
				valor();
				GuardaM(op, vec, desp);
				c->O(W_SINO);
				LeeW(rs);
				if(imm) { c->I(imm); c->O(W_SUMA); }
				if(de16) { c->I(~15u); c->O(W_Y); }
				valor();
				if(vec && op == V_store32_lane) c->VCarril(V_i32x4_extract, 0);
				c->Lee(vCiclos);
				c->I(iniBloque);
				Llama(lenta);
				c->Pon(vCiclos);
				c->O(W_FIN);
				return;
			}
			const bool fija = Direccion(rs, imm, de16, a, k);
			auto dir = [&]() { if(fija) c->I(k); else c->Lee(a); };
			const bool sale = Directo(ins) && (!fija || k < TAM_RAM - 64);
			if(!fija && ins.visto == VISTO_SPR)
			{
				//La memoria rápida (v0.132.0): ahí no hay código, no hace falta mirar la tabla de páginas
				const u32 b = T32();
				c->Lee(a);
				c->I(0x90000000u);
				c->O(W_SUMA);
				c->PonYLee(b);
				c->I(0x4000 - 64);
				c->O(W_LT_U);
				if(sale)
				{
					SaleSiNo();
					c->I(Codigo::Alta(DirSpr()));
					c->Lee(b);
					c->O(W_SUMA);
					valor();
					GuardaM(op, vec, Codigo::Baja(DirSpr()));
					return;
				}
				c->CasiSiempre();
				c->O(W_SI, 0x40);
				c->I(Codigo::Alta(DirSpr()));
				c->Lee(b);
				c->O(W_SUMA);
				valor();
				GuardaM(op, vec, Codigo::Baja(DirSpr()));
				c->O(W_SINO);
				dir();
				valor();
				if(vec && op == V_store32_lane) c->VCarril(V_i32x4_extract, 0);
				c->Lee(vCiclos);
				c->I(iniBloque);
				Llama(lenta);
				c->Pon(vCiclos);
				c->O(W_FIN);
				return;
			}
			const u32 p = T32();
			if(fija) c->I((k >> 12) << 2);
			else
			{
				c->Lee(a);
				c->I(12);
				c->O(W_SHR_U);
				c->I(2);
				c->O(W_SHL);
			}
			c->M(W_L32, TablaEscribe());
			c->PonYLee(p);
			if(cruza)
			{
				//Sin alinear: también que no pase a la página siguiente
				c->I(0);
				c->O(W_NE);
				dir();
				c->I(0xFFF);
				c->O(W_Y);
				c->I(0x1000 - cruza);
				c->O(W_LE_U);
				c->O(W_Y);
			}
			if(sale)
			{
				SaleSiNo();
				c->Lee(p);
				dir();
				c->I(0xFFF);
				c->O(W_Y);
				c->O(W_SUMA);
				valor();
				GuardaM(op, vec, 0);
				return;
			}
			if(!(ins.visto & VISTO_OTRA)) c->CasiSiempre();
			c->O(W_SI, 0x40);
			c->Lee(p);
			dir();
			c->I(0xFFF);
			c->O(W_Y);
			c->O(W_SUMA);
			valor();
			GuardaM(op, vec, 0);
			c->O(W_SINO);
			dir();
			valor();
			if(vec && op == V_store32_lane) c->VCarril(V_i32x4_extract, 0);
			c->Lee(vCiclos);
			c->I(iniBloque);
			Llama(lenta);
			c->Pon(vCiclos);
			c->O(W_FIN);
		}
		//El registro ya en su variable, para poder leerlo dentro de un `if` sin cambiar nada
		void ListoW(u32 r) { if(!EsK(r)) { LeeW(r); Descarta(); } }
		void ListoL(u32 r) { if(!EsK(r)) { LeeL(r); Descarta(); } }
		void ListoV(u32 r) { if(r) { LeeV(r); Descarta(); } }

		//---- Con el intérprete ----

		void PorInterprete(Id id, u32 op, u32 pc)
		{
			Usos u;
			UsosDe(id, op, u);
			for(u32 r = 1; r < NG; r++)
				if((((u.lee.g | u.toca.g) >> r) & 1)) VuelcaG(r);
			for(u32 r = 0; r < NF; r++)
				if(((u.lee.f | u.toca.f) >> r) & 1) VuelcaF(r);
			for(u32 r = 1; r < NV; r++)
				if(u.lee.V(r) | u.toca.V(r)) VuelcaV(r);
			c->I(id);
			c->I(op);
			c->I(pc);
			c->Lee(vCiclos);
			Llama(A_INTERPRETA);
			c->Pon(vCiclos);
			for(u32 r = 1; r < NG; r++)
				if((u.toca.g >> r) & 1) { s.g[r] = gM | gH; SinQ(r); }
			for(u32 r = 0; r < NF; r++)
				if((u.toca.f >> r) & 1) s.f[r] = fM;
			for(u32 r = 1; r < NV; r++)
				if(const u32 x = u.toca.V(r)) { s.vm[r] |= x; s.vv[r] &= ~x; s.vd[r] &= ~x; }
		}

		//---- Coma flotante ----

		void OpF(u32 a, u32 b, u32 op, u32 d)
		{
			LeeD(a);
			LeeD(b);
			c->V(op);
			RecortaF();
			EscD(d);
		}
		void SumaProducto(u32 a, u32 b, bool resta, u32 d)
		{
			LeeD(F_ACC);
			LeeD(a);
			LeeD(b);
			c->V(V_f64x2_mul);
			RecortaF();
			c->V(resta ? V_f64x2_sub : V_f64x2_add);
			RecortaF();
			EscD(d);
		}
		//a / b con los dos en variables (doble precisión). Con b a cero (o casi), el mayor valor con el signo de los dos
		void Cociente(u32 a, u32 b, bool fpu)
		{
			SinCero(a, b, [&]() {
				c->Lee(a);
				c->Lee(b);
				c->V(V_f64x2_div);
			}, fpu);
		}
		//a / raíz de b, con b sin su signo, como la consola (v0.106.0)
		void RaizInversa(u32 a, u32 b, bool fpu)
		{
			SinCero(a, b, [&]() {
				c->Lee(a);
				if(fpu && entera)
				{
					c->Lee(b);
					c->V(V_f64x2_abs);
					c->V(V_f64x2_sqrt);
					c->V(V_f64x2_div);
					return;
				}
				c->Vector(0x3F8000003F800000ULL, 0x3F8000003F800000ULL);
				c->Lee(b);
				c->V(V_demote_zero);
				c->V(V_f32x4_abs);
				c->V(V_f32x4_sqrt);
				c->V(V_f32x4_div);
				c->V(V_promote_low);
				c->V(V_f64x2_mul);
			}, fpu);
		}
		template <typename Fn>
		void SinCero(u32 a, u32 b, Fn&& cuenta, bool fpu)
		{
			c->Lee(b);
			c->V(V_f64x2_abs);
			c->VCarril(V_f64x2_extract, 0);
			c->D(0x3810000000000000ULL); //2^-126
			c->O(W_DLT);
			c->CasiNunca();
			c->O(W_SI, V128);
			c->Lee(a);
			c->Lee(b);
			c->V(V_xor);
			c->Vector(0x8000000000000000ULL, 0x8000000000000000ULL);
			c->V(V_and);
			const u64 mayor = fpu && entera ? 0x47FFFFFFE0000000ULL : 0x47EFFFFFE0000000ULL;
			c->Vector(mayor, mayor);
			c->V(V_or);
			c->O(W_SINO);
			cuenta();
			if(fpu) RecortaF(); else Recorta();
			c->O(W_FIN);
		}

		//---- Unidad vectorial en modo macro ----

		//El operando ft de la mitad `h`, en doble precisión
		void OperandoFt(FtVu cual, u32 ft, u32 h, u32 hace)
		{
			if(cual == FT_ENTERO) LeeVd(ft, h, hace);
			else if(cual == FT_I || cual == FT_Q)
			{
				LeeD(cual == FT_I ? F_I : F_Q);
				c->VCarril(V_f64x2_extract, 0);
				c->V(V_f64x2_splat);
			}
			else LeeVbc(ft, cual - FT_X);
		}
		void MueveVf(u32 d, u32 r, u32 el)
		{
			if(d == 0) return;
			if((el & ~s.vd[r]) == 0 && (el & ~s.vv[r]) != 0 && r != 0)
			{
				for(u32 h = 0; h < 2; h++)
					if(const u32 x = (el >> (h * 2)) & 3) { LeeVd(r, h, x); EscVd(d, h, x); }
				return;
			}
			LeeVf(r, el);
			EscVf(d, el);
		}
		//Solo en doble precisión: sus bits no están en ningún otro sitio
		bool SoloD(u32 r) const { return (s.f[r] & (fM | fR | fD)) == fD; }
		//El mayor o el menor, comparando los bits como la consola: también con enteros o con números fuera del rango
		void EligeVu(bool maximo, u32 a, u32 b, bool d64)
		{
			auto clave = [&](u32 v) {
				c->Lee(v);
				c->Lee(v);
				c->I(d64 ? 63 : 31);
				c->V(d64 ? V_i64x2_shr_s : V_i32x4_shr_s);
				c->I(1);
				c->V(d64 ? V_i64x2_shr_u : V_i32x4_shr_u);
				c->V(V_xor);
			};
			c->Lee(a);
			c->Lee(b);
			clave(maximo ? a : b);
			clave(maximo ? b : a);
			c->V(d64 ? V_i64x2_gt_s : V_i32x4_gt_s);
			c->V(V_bitselect);
		}
		void MaximoVu(Id id, u32 op)
		{
			const u32 el = Elementos((op >> 21) & 15), ft = RT(op), fs = RD(op), fd = SA(op);
			const FtVu cual = OperandoVu(id, op);
			if(fd == 0 || el == 0) return;
			auto enD = [&](u32 r, u32 e) { return r == 0 || (e & ~s.vd[r]) == 0; };
			//Si los bits también están a mano, mejor con ellos: en doble precisión pueden estar acotados
			auto soloD = [&](u32 r, u32 e) { return r == 0 || (e & (s.vv[r] | s.vm[r])) == 0; };
			const u32 a = TV(), b = TV();
			const u32 elT = cual == FT_ENTERO ? el : cual == FT_I || cual == FT_Q ? 0 : 1u << (cual - FT_X);
			const bool s1 = soloD(fs, el), s2 = elT && soloD(ft, elT);
			if(elT && enD(fs, el) && enD(ft, elT) && (exacto ? s1 && s2 : (s1 && fs) || (s2 && ft)))
			{
				u32 r[2] = {};
				for(u32 h = 0; h < 2; h++)
					if(const u32 hace = (el >> (h * 2)) & 3)
					{
						LeeVd(fs, h, hace);
						c->Pon(a);
						OperandoFt(cual, ft, h, hace);
						c->Pon(b);
						EligeVu(id == I_VMAX, a, b, true);
						r[h] = TV();
						c->Pon(r[h]);
					}
				for(u32 h = 0; h < 2; h++)
					if(const u32 x = (el >> (h * 2)) & 3) { c->Lee(r[h]); EscVd(fd, h, x); }
				return;
			}
			LeeVf(fs, el);
			c->Pon(a);
			const u32 k = cual == FT_ENTERO || cual == FT_I || cual == FT_Q ? 0 : cual - FT_X;
			if(cual == FT_ENTERO) LeeVf(ft, el);
			else
			{
				if(cual == FT_I || cual == FT_Q) LeeR(cual == FT_I ? F_I : F_Q);
				else LeeVf(ft, 1u << k);
				c->Vector(0, 0);
				c->Mezcla([&](int i) { return static_cast<int>(k * 4) + (i & 3); });
			}
			c->Pon(b);
			EligeVu(id == I_VMAX, a, b, false);
			EscVf(fd, el);
		}
		void Fmac(Id id, u32 op)
		{
			const u32 el = Elementos((op >> 21) & 15), ft = RT(op), fs = RD(op), fd = SA(op);
			const FtVu cual = OperandoVu(id, op);
			const bool acum = AcumuladorVu(id);
			const u32 d = acum ? static_cast<u32>(V_ACC) : fd;
			if((d == 0 || el == 0) && !banderas) return;
			if(d == 0 || el == 0) { VuelcaVuPara(id, op); return; }
			if(id == I_VSUMA && ft == 0 && cual >= FT_X && cual <= FT_Z) MueveVf(d, fs, el);
			else if(id == I_VRESTA && cual == FT_ENTERO && fs == ft)
			{
				c->Vector(0, 0);
				EscVf(d, el);
			}
			else
			{
				u32 t[2] = {};
				const bool uno = ft == 0 && cual == FT_W; //por 1
				for(u32 h = 0; h < 2; h++)
				{
					const u32 hace = (el >> (h * 2)) & 3;
					if(!hace) continue;
					t[h] = TV();
					if(SumaProductoVu(id)) LeeVd(V_ACC, h, hace);
					LeeVd(fs, h, hace);
					switch(id)
					{
					case I_VSUMA: case I_VSUMAA: OperandoFt(cual, ft, h, hace); c->V(V_f64x2_add); Recorta(); break;
					case I_VRESTA: case I_VRESTAA: OperandoFt(cual, ft, h, hace); c->V(V_f64x2_sub); Recorta(); break;
					default:
						if(!uno) { OperandoFt(cual, ft, h, hace); c->V(V_f64x2_mul); Recorta(); }
						if(SumaProductoVu(id))
						{
							c->V((id == I_VMSUB || id == I_VMSUBA) ? V_f64x2_sub : V_f64x2_add);
							Recorta();
						}
						break;
					}
					c->Pon(t[h]);
				}
				for(u32 h = 0; h < 2; h++)
					if(const u32 x = (el >> (h * 2)) & 3) { c->Lee(t[h]); EscVd(d, h, x); }
			}
			if(banderas)
			{
				VuelcaV(d);
				c->I((op >> 21) & 15);
				c->I(d);
				Llama(A_BANDERAS);
			}
		}
		//Una operación cuyo resultado no se guarda pero sí sus banderas
		void VuelcaVuPara(Id id, u32 op) { PorInterprete(id, op, 0); }

		void ProductoExterior(Id id, u32 op)
		{
			const u32 ft = RT(op), fs = RD(op), fd = SA(op);
			if(id == I_VOPMSUB && fd == 0 && !banderas) return;
			if(id == I_VOPMSUB && banderas) { PorInterprete(id, op, 0); return; }
			const u32 a = TV(), b = TV();
			auto mezcla = [&](u32 r, u32 x, u32 y) {
				//Los elementos x e y de un registro, juntos
				LeeVd(r, x >> 1, 1u << (x & 1));
				LeeVd(r, y >> 1, 1u << (y & 1));
				c->Mezcla([&](int i) { return i < 8 ? (x & 1) * 8 + i : 16 + (y & 1) * 8 + (i - 8); });
			};
			if(id == I_VOPMSUB) LeeVd(V_ACC, 0, 3);
			mezcla(fs, 1, 2);
			mezcla(ft, 2, 0);
			c->V(V_f64x2_mul);
			Recorta();
			if(id == I_VOPMSUB) { c->V(V_f64x2_sub); Recorta(); }
			c->Pon(a);
			if(id == I_VOPMSUB) LeeVd(V_ACC, 1, 1);
			LeeVd(fs, 0, 1);
			LeeVbc(ft, 1);
			c->V(V_f64x2_mul);
			Recorta();
			if(id == I_VOPMSUB) { c->V(V_f64x2_sub); Recorta(); }
			c->Pon(b);
			const u32 d = id == I_VOPMULA ? static_cast<u32>(V_ACC) : fd;
			c->Lee(a);
			EscVd(d, 0, 3);
			c->Lee(b);
			EscVd(d, 1, 1);
		}

		void ProductoHiLo(Id id, u32 op)
		{
			const bool uno = id == I_MULT1 || id == I_MULTU1 || id == I_MADD1 || id == I_MADDU1;
			const bool sin = id == I_MULTU || id == I_MULTU1 || id == I_MADDU || id == I_MADDU1;
			const bool suma = id == I_MADD || id == I_MADD1 || id == I_MADDU || id == I_MADDU1;
			const u32 hi = uno ? G_HI1 : G_HI, lo = uno ? G_LO1 : G_LO, p = T64();
			LeeW(RS(op));
			c->O(sin ? W_EXT_U : W_EXT_S);
			LeeW(RT(op));
			c->O(sin ? W_EXT_U : W_EXT_S);
			c->O(W_MUL64);
			if(suma)
			{
				LeeW(hi);
				c->O(W_EXT_U);
				c->L(32);
				c->O(W_SHL64);
				LeeW(lo);
				c->O(W_EXT_U);
				c->O(W_O64);
				c->O(W_SUMA64);
			}
			c->Pon(p);
			c->Lee(p);
			c->O(W_BAJA);
			EscW(lo);
			c->Lee(p);
			c->L(32);
			c->O(W_SHR_U64);
			c->O(W_BAJA);
			EscW(hi);
			if(RD(op))
			{
				c->Lee(p);
				c->O(W_BAJA);
				EscW(RD(op));
			}
		}
		void Division(Id id, u32 op)
		{
			const bool uno = id == I_DIV1 || id == I_DIVU1, signo = id == I_DIV || id == I_DIV1;
			const u32 hi = uno ? G_HI1 : G_HI, lo = uno ? G_LO1 : G_LO;
			const u32 a = T32(), b = T32(), q = T32(), r = T32();
			LeeW(RS(op));
			c->Pon(a);
			LeeW(RT(op));
			c->PonYLee(b);
			c->CasiSiempre();
			c->O(W_SI, 0x40);
			for(u32 i = 0; i < 2; i++)
			{
				c->Lee(a);
				if(signo) c->O(W_EXT_S);
				c->Lee(b);
				if(signo)
				{
					c->O(W_EXT_S);
					c->O(i ? 0x81 : 0x7F); //i64.rem_s, i64.div_s: así 0x80000000 / -1 no falla
					c->O(W_BAJA);
				}
				else c->O(i ? W_RESTO_U : W_DIV_U);
				c->Pon(i ? r : q);
			}
			c->O(W_SINO);
			if(signo)
			{
				c->I(1);
				c->I(~0u);
				c->Lee(a);
				c->I(0);
				c->O(W_LT_S);
				c->O(W_ELIGE);
			}
			else c->I(~0u);
			c->Pon(q);
			c->Lee(a);
			c->Pon(r);
			c->O(W_FIN);
			c->Lee(q);
			EscW(lo);
			c->Lee(r);
			EscW(hi);
		}

		//LDL y LDR (o LWL y LWR) de la misma palabra sin alinear, en una lectura. `ins` es la de la derecha, que lleva la
		//dirección de la palabra
		void ParejaLee(const Ins& ins, bool doble)
		{
			t32 = t64 = tv = 0;
			if(doble) { Lectura(ins, RS(ins.op), IMM(ins.op), W_L64, false, I64, A_LEE64U, false, 8); EscL(RT(ins.op)); }
			else { Lectura(ins, RS(ins.op), IMM(ins.op), W_L32, false, I32, A_LEE32U, false, 4); EscW(RT(ins.op)); }
		}
		void ParejaEscribe(const Ins& ins, bool doble)
		{
			t32 = t64 = tv = 0;
			const u32 rt = RT(ins.op);
			if(doble) { ListoL(rt); Escritura(ins, RS(ins.op), IMM(ins.op), W_E64, false, [&]() { LeeL(rt); }, A_G64U, false, 8); }
			else { ListoW(rt); Escritura(ins, RS(ins.op), IMM(ins.op), W_E32, false, [&]() { LeeW(rt); }, A_G32U, false, 4); }
		}

		//Ocho productos de 16 bits: los cuatro primeros van a LO y HI, y los otros a LO1 y HI1. Al destino, los pares (v0.159.0)
		void ProductosH(Id id, u32 op)
		{
			const u32 rs = RS(op), rt = RT(op), rd = RD(op);
			for(u32 i = 0; i < 2; i++)
			{
				const u32 lo = i ? G_LO1 : G_LO;
				if(id == I_PMADDH) LeePar(lo);
				LeeV(rs);
				LeeV(rt);
				c->V(i ? V_i32x4_extmul_high_s : V_i32x4_extmul_low_s);
				if(id == I_PMADDH) c->V(V_i32x4_add);
				EscPar(lo);
			}
			if(!rd) return;
			LeePar(G_LO);
			LeePar(G_LO1);
			c->Mezcla([](int k) { return (k >> 2) * 8 + (k & 3); });
			EscV(rd);
		}
		//El registro de números al azar de la VU0 (v0.159.0)
		void AzarVu(Id id, u32 op)
		{
			const u32 dir = Ctx(offsetof(MIPSSTATE, nCOP2R)), rd = RD(op), rt = RT(op), x = T32();
			if(id == I_VRXOR || id == I_VRINIT)
			{
				const u32 e = (op >> 21) & 3;
				c->I(Codigo::Alta(dir));
				LeeVf(rd, 1u << e);
				c->VCarril(V_i32x4_extract, e);
				if(id == I_VRXOR) { CargaI(W_L32, dir); c->O(W_OX); }
				c->I(0x7FFFFF);
				c->O(W_Y);
				c->M(W_E32, Codigo::Baja(dir));
				return;
			}
			CargaI(W_L32, dir);
			c->Pon(x);
			if(id == I_VRNEXT)
			{
				c->Lee(x);
				c->I(1);
				c->O(W_SHL);
				c->Lee(x);
				c->I(4);
				c->O(W_SHR_U);
				c->Lee(x);
				c->I(22);
				c->O(W_SHR_U);
				c->O(W_OX);
				c->I(1);
				c->O(W_Y);
				c->O(W_OX);
				c->I(0x7FFFFF);
				c->O(W_Y);
				c->Pon(x);
				c->I(Codigo::Alta(dir));
				c->Lee(x);
				c->M(W_E32, Codigo::Baja(dir));
			}
			if(!rt) return;
			c->Lee(x);
			c->I(0x3F800000);
			c->O(W_O);
			c->V(V_i32x4_splat);
			EscVf(rt, Elementos((op >> 21) & 15));
		}
		//LWL o LWR sin su pareja, de la memoria normal (v0.159.0): la palabra entera y lo que quede del registro
		bool MediaPalabra(const Ins& ins)
		{
			if(!(g_opciones.sueltas & 2) || !Directo(ins) || (ins.visto & ~(VISTO_RAM | VISTO_PEGADA))) return false;
			const u32 rs = RS(ins.op), rt = RT(ins.op), a = T32(), n = T32(), v = T32();
			const bool izq = ins.id == I_LWL;
			LeeW(rs);
			if(const s32 imm = IMM(ins.op)) { c->I(imm); c->O(W_SUMA); }
			c->PonYLee(a);
			c->I(TAM_RAM - 64);
			c->O(W_LT_U);
			SaleSiNo();
			c->Lee(a);
			c->I(~3u);
			c->O(W_Y);
			c->M(W_L32, DirRam());
			c->Pon(v);
			if(!rt) return true;
			//Lo que se corre: 8 veces los bytes que faltan hasta el final de la palabra (LWL) o desde el principio (LWR)
			c->Lee(a);
			if(izq) { c->I(~0u); c->O(W_OX); }
			c->I(3);
			c->O(W_Y);
			c->I(3);
			c->O(W_SHL);
			c->Pon(n);
			c->Lee(v);
			c->Lee(n);
			c->O(izq ? W_SHL : W_SHR_U);
			LeeW(rt);
			c->I(~0u);
			c->Lee(n);
			c->O(izq ? W_SHL : W_SHR_U);
			c->I(~0u);
			c->O(W_OX);
			c->O(W_Y);
			c->O(W_O);
			EscW(rt);
			return true;
		}

		void Instruccion(const Ins& ins, u32 pc)
		{
			const Id id = static_cast<Id>(ins.id);
			const u32 op = ins.op, rs = RS(op), rt = RT(op), rd = RD(op), sa = SA(op);
			const s32 imm = IMM(op);
			t32 = t64 = tv = 0;
			//Un registro cero como destino: nada que hacer (las cargas sí se hacen, por el hardware)
			const u32 usos = g_usos[id];
			//Lo que usan las funciones que cierran y abren las interrupciones, que son muchas (v0.110.0)
			if(id == I_DI)
			{
				const u32 status = Ctx(offsetof(MIPSSTATE, nCOP0) + CCOP_SCU::STATUS * 4);
				c->I(Codigo::Alta(status));
				c->I(Codigo::Alta(status));
				c->M(W_L32, Codigo::Baja(status));
				c->I(~static_cast<u32>(CMIPS::STATUS_EIE));
				c->O(W_Y);
				c->M(W_E32, Codigo::Baja(status));
				return;
			}
			if(id == I_MFC0 && rd != 25 && rd != CCOP_SCU::COUNT)
			{
				if(!rt) return;
				const u32 dir = Ctx(offsetof(MIPSSTATE, nCOP0) + rd * 4);
				c->I(Codigo::Alta(dir));
				c->M(W_L32, Codigo::Baja(dir));
				EscW(rt);
				return;
			}
			if((usos & RARO) && id != I_PMFHL && id != I_PEXT5 && id != I_PPAC5)
			{
				if((g_opciones.sueltas & 1) && (id == I_PMULTH || id == I_PMADDH)) ProductosH(id, op);
				else if((g_opciones.sueltas & 8) && (id == I_VRGET || id == I_VRNEXT || id == I_VRXOR || id == I_VRINIT)) AzarVu(id, op);
				else PorInterprete(id, op, pc);
				return;
			}
			if((usos & (ERD | VRD)) && rd == 0 && !(usos & (EHL | EH1))) return;
			if((usos & (ERT | VRT)) && rt == 0 && !(usos & MEM)) return;
			switch(id)
			{
			case I_NADA: break;
			case I_SLL:
				if(EsK(rt)) { EscK(rd, static_cast<u64>(static_cast<s64>(static_cast<s32>(static_cast<u32>(K(rt)) << sa)))); break; }
				LeeW(rt); if(sa) { c->I(sa); c->O(W_SHL); } EscW(rd); break;
			case I_SRL: LeeW(rt); if(sa) { c->I(sa); c->O(W_SHR_U); } EscW(rd); break;
			case I_SRA: LeeW(rt); if(sa) { c->I(sa); c->O(W_SHR_S); } EscW(rd); break;
			case I_SLLV: PorW(rd, rt, rs, W_SHL); break;
			case I_SRLV: PorW(rd, rt, rs, W_SHR_U); break;
			case I_SRAV: PorW(rd, rt, rs, W_SHR_S); break;
			case I_MOVZ: case I_MOVN:
			{
				const bool w = EsW(rs) && EsW(rd);
				if(w) { LeeW(rs); LeeW(rd); } else { LeeL(rs); LeeL(rd); }
				if(EsW(rt)) { LeeW(rt); if(id == I_MOVZ) c->O(W_EQZ); }
				else { LeeL(rt); c->O(W_EQZ64); if(id == I_MOVN) c->O(W_EQZ); }
				c->O(W_ELIGE);
				if(w) EscW(rd); else EscL(rd);
			}
			break;
			case I_MFHI: Mueve(rd, G_HI); break;
			case I_MFLO: Mueve(rd, G_LO); break;
			case I_MFHI1: Mueve(rd, G_HI1); break;
			case I_MFLO1: Mueve(rd, G_LO1); break;
			case I_MTHI: Mueve(G_HI, rs); break;
			case I_MTLO: Mueve(G_LO, rs); break;
			case I_MTHI1: Mueve(G_HI1, rs); break;
			case I_MTLO1: Mueve(G_LO1, rs); break;
			case I_DSLLV: case I_DSRLV: case I_DSRAV:
				LeeL(rt);
				LeeW(rs);
				c->O(W_EXT_U);
				c->O(id == I_DSLLV ? W_SHL64 : id == I_DSRLV ? W_SHR_U64 : W_SHR_S64);
				EscL(rd);
				break;
			case I_MULT: case I_MULTU: case I_MULT1: case I_MULTU1:
			case I_MADD: case I_MADDU: case I_MADD1: case I_MADDU1: ProductoHiLo(id, op); break;
			case I_DIV: case I_DIVU: case I_DIV1: case I_DIVU1: Division(id, op); break;
			case I_ADDU:
				if(EsK(rs) && EsK(rt)) { EscK(rd, static_cast<u64>(static_cast<s64>(static_cast<s32>(static_cast<u32>(K(rs)) + static_cast<u32>(K(rt)))))); break; }
				if(rt == 0 || rs == 0)
				{
					const u32 r = rt ? rt : rs;
					if(EsW(r)) Mueve(rd, r);
					else
					{
						//La base de su puntero también pasa: si solo pasara con el registro de 32 bits, lo que un bucle da por
						//sabido en la primera pasada no valdría en la última (v0.119.0)
						const u32 q = r < 32 ? s.q[r] : 0;
						const s32 d = r < 32 ? s.qd[r] : 0;
						LeeW(r);
						EscW(rd);
						PasaQ(rd, q, d);
					}
					break;
				}
				PorW(rd, rs, rt, W_SUMA);
				break;
			case I_SUBU: PorW(rd, rs, rt, W_RESTA); break;
			case I_AND: if(!rs || !rt) EscK(rd, 0); else Logica(rd, rs, rt, W_Y, W_Y64); break;
			case I_OR: if(!rs || !rt) Mueve(rd, rs ? rs : rt); else Logica(rd, rs, rt, W_O, W_O64); break;
			case I_XOR: if(!rs || !rt) Mueve(rd, rs ? rs : rt); else Logica(rd, rs, rt, W_OX, W_OX64); break;
			case I_NOR:
				if(EsW(rs) && EsW(rt))
				{
					LeeW(rs);
					if(rt) { LeeW(rt); c->O(W_O); }
					c->I(~0u);
					c->O(W_OX);
					EscW(rd);
				}
				else
				{
					LeeL(rs);
					if(rt) { LeeL(rt); c->O(W_O64); }
					c->L(~0ULL);
					c->O(W_OX64);
					EscL(rd);
				}
				break;
			case I_MFSA: CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nSA))); c->I(3); c->O(W_SHR_U); EscW(rd); break;
			case I_MTSA: case I_MTSAB: case I_MTSAH:
			{
				const u32 m = id == I_MTSAH ? 7 : 15, x = id == I_MTSA ? 0 : op & m, d = id == I_MTSAH ? 4 : 3;
				saK = EsK(rs) ? static_cast<s32>(((static_cast<u32>(K(rs)) & m) ^ x) << d) : -1;
				c->I(Codigo::Alta(Ctx(offsetof(MIPSSTATE, nSA))));
				LeeW(rs);
				c->I(m);
				c->O(W_Y);
				if(x) { c->I(x); c->O(W_OX); }
				c->I(d);
				c->O(W_SHL);
				c->M(W_E32, Codigo::Baja(Ctx(offsetof(MIPSSTATE, nSA))));
			}
			break;
			case I_SLT: case I_SLTU:
			{
				const bool u = id == I_SLTU;
				if(EsW(rs) && EsW(rt)) PorW(rd, rs, rt, u ? W_LT_U : W_LT_S);
				else { LeeL(rs); LeeL(rt); c->O(u ? W_LT_U64 : W_LT_S64); EscW(rd); }
			}
			break;
			case I_DADDU:
				if(!rs || !rt) { Mueve(rd, rs ? rs : rt); break; }
				PorL(rd, rs, rt, W_SUMA64);
				break;
			case I_DSUBU: PorL(rd, rs, rt, W_RESTA64); break;
			case I_DSLL: LeeL(rt); if(sa) { c->L(sa); c->O(W_SHL64); } EscL(rd); break;
			case I_DSRL: LeeL(rt); if(sa) { c->L(sa); c->O(W_SHR_U64); } EscL(rd); break;
			case I_DSRA: LeeL(rt); if(sa) { c->L(sa); c->O(W_SHR_S64); } EscL(rd); break;
			case I_DSLL32: LeeW(rt); c->O(W_EXT_U); c->L(sa + 32); c->O(W_SHL64); EscL(rd); break;
			case I_DSRL32:
				LeeL(rt);
				c->L(sa + 32);
				c->O(W_SHR_U64);
				if(sa) { c->O(W_BAJA); EscW(rd); } else EscL(rd);
				break;
			case I_DSRA32: LeeL(rt); c->L(sa + 32); c->O(W_SHR_S64); c->O(W_BAJA); EscW(rd); break;
			case I_ADDIU:
				if(EsK(rs)) { EscK(rt, static_cast<u64>(static_cast<s64>(static_cast<s32>(static_cast<u32>(K(rs)) + imm)))); break; }
				if(imm == 0 && EsW(rs)) { Mueve(rt, rs); break; }
			{
				const u32 q = s.q[rs];
				const s32 d = s.qd[rs] + imm;
				LeeW(rs);
				if(imm) { c->I(imm); c->O(W_SUMA); }
				EscW(rt);
				PasaQ(rt, q, d);
			}
				break;
			case I_SLTI: case I_SLTIU:
			{
				const bool u = id == I_SLTIU;
				if(EsW(rs)) { LeeW(rs); c->I(imm); c->O(u ? W_LT_U : W_LT_S); }
				else { LeeL(rs); c->L(static_cast<u64>(static_cast<s64>(imm))); c->O(u ? W_LT_U64 : W_LT_S64); }
				EscW(rt);
			}
			break;
			case I_ANDI: LeeW(rs); c->I(op & 0xFFFF); c->O(W_Y); EscW(rt); break;
			case I_ORI: case I_XORI:
			{
				const u32 k = op & 0xFFFF;
				if(EsK(rs)) { EscK(rt, id == I_ORI ? K(rs) | k : K(rs) ^ k); break; }
				if(EsW(rs)) { LeeW(rs); c->I(k); c->O(id == I_ORI ? W_O : W_OX); EscW(rt); }
				else { LeeL(rs); c->L(k); c->O(id == I_ORI ? W_O64 : W_OX64); EscL(rt); }
			}
			break;
			case I_LUI: EscK(rt, static_cast<u64>(static_cast<s64>(static_cast<s32>(op << 16)))); break;
			case I_DADDIU:
				if(EsK(rs)) { EscK(rt, K(rs) + static_cast<u64>(static_cast<s64>(imm))); break; }
				if(imm == 0) { Mueve(rt, rs); break; }
				LeeL(rs);
				c->L(static_cast<u64>(static_cast<s64>(imm)));
				c->O(W_SUMA64);
				EscL(rt);
				break;

			case I_LB: Lectura(ins, rs, imm, W_L8S, false, I32, A_LEE8); EscW(rt); break;
			case I_LBU: Lectura(ins, rs, imm, W_L8U, false, I32, A_LEE8); EscW(rt); break;
			case I_LH: Lectura(ins, rs, imm, W_L16S, false, I32, A_LEE16); EscW(rt); break;
			case I_LHU: Lectura(ins, rs, imm, W_L16U, false, I32, A_LEE16); EscW(rt); break;
			case I_LW: Lectura(ins, rs, imm, W_L32, false, I32, A_LEE32); EscW(rt); break;
			case I_LWU: Lectura(ins, rs, imm, W_L32, false, I32, A_LEE32); c->O(W_EXT_U); EscL(rt); break;
			case I_LD: Lectura(ins, rs, imm, W_L64, false, I64, A_LEE64); EscL(rt); break;
			case I_LQ: Lectura(ins, rs, imm, V_load, true, V128, A_LEE128, true); EscV(rt); break;
			case I_LQC2: Lectura(ins, rs, imm, V_load, true, V128, A_LEE128, true); if(rt) EscVf(rt, 15); else Descarta(); break;
			case I_LWC1: Lectura(ins, rs, imm, V_load32_zero, true, V128, A_LEE32); EscR(rt); break;
			case I_SB: ListoW(rt); Escritura(ins, rs, imm, W_E8, false, [&]() { LeeW(rt); }, A_G8); break;
			case I_SH: ListoW(rt); Escritura(ins, rs, imm, W_E16, false, [&]() { LeeW(rt); }, A_G16); break;
			case I_SW: ListoW(rt); Escritura(ins, rs, imm, W_E32, false, [&]() { LeeW(rt); }, A_G32); break;
			case I_SD: ListoL(rt); Escritura(ins, rs, imm, W_E64, false, [&]() { LeeL(rt); }, A_G64); break;
			case I_SQ: ListoV(rt); Escritura(ins, rs, imm, V_store, true, [&]() { LeeV(rt); }, A_G128, true); break;
			case I_SQC2: LeeVf(rt, 15); Descarta(); Escritura(ins, rs, imm, V_store, true, [&]() { LeeVf(rt, 15); }, A_G128, true); break;
			case I_SWC1: LeeR(rt); Descarta(); Escritura(ins, rs, imm, V_store32_lane, true, [&]() { LeeR(rt); }, A_G32); break;
			case I_LWL: case I_LWR: if(!MediaPalabra(ins)) PorInterprete(id, op, pc); break;
			case I_LDL: case I_LDR: case I_SWL: case I_SWR: case I_SDL: case I_SDR: PorInterprete(id, op, pc); break;

			case I_MFC1: LeeR(rd); c->VCarril(V_i32x4_extract, 0); EscW(rt); break;
			case I_MTC1: LeeW(rt); c->V(V_i32x4_splat); EscR(rd); break;
			case I_CFC1:
				if(rd < 16) { EscK(rt, 0x2E30); break; }
				VuelcaG(G_CC);
				CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nFCSR)));
				EscW(rt);
				break;
			case I_CTC1:
				if(rd != 31) break;
				c->I(Codigo::Alta(Ctx(offsetof(MIPSSTATE, nFCSR))));
				LeeW(rt);
				c->I(0x0083C078);
				c->O(W_Y);
				CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nFCSR)));
				c->I(~0x0083C078u);
				c->O(W_Y);
				c->O(W_O);
				c->M(W_E32, Codigo::Baja(Ctx(offsetof(MIPSSTATE, nFCSR))));
				s.g[G_CC] = gM | gH;
				break;
			case I_ADDS: OpF(rd, rt, V_f64x2_add, sa); break;
			case I_SUBS: OpF(rd, rt, V_f64x2_sub, sa); break;
			case I_MULS: OpF(rd, rt, V_f64x2_mul, sa); break;
			case I_ADDAS: OpF(rd, rt, V_f64x2_add, F_ACC); break;
			case I_SUBAS: OpF(rd, rt, V_f64x2_sub, F_ACC); break;
			case I_MULAS: OpF(rd, rt, V_f64x2_mul, F_ACC); break;
			case I_MADDS: SumaProducto(rd, rt, false, sa); break;
			case I_MSUBS: SumaProducto(rd, rt, true, sa); break;
			case I_MADDAS: SumaProducto(rd, rt, false, F_ACC); break;
			case I_MSUBAS: SumaProducto(rd, rt, true, F_ACC); break;
			case I_DIVS:
				LeeD(rd);
				Descarta();
				LeeD(rt);
				Descarta();
				Cociente(Var(C_D, rd), Var(C_D, rt), true);
				EscD(sa);
				break;
			case I_SQRTS: LeeD(rt); c->V(V_f64x2_abs); c->V(V_f64x2_sqrt); RecortaF(); EscD(sa); break;
			case I_RSQRTS:
				LeeD(rd);
				Descarta();
				LeeD(rt);
				Descarta();
				RaizInversa(Var(C_D, rd), Var(C_D, rt), true);
				EscD(sa);
				break;
			case I_ABSS:
				if(SoloD(rd)) { LeeD(rd); c->V(V_f64x2_abs); EscD(sa); }
				else { LeeR(rd); c->V(V_f32x4_abs); EscR(sa); }
				break;
			case I_NEGS:
				if(SoloD(rd)) { LeeD(rd); c->V(V_f64x2_neg); EscD(sa); }
				else { LeeR(rd); c->V(V_f32x4_neg); EscR(sa); }
				break;
			case I_MOVS:
				if(rd == sa) break;
				if(SoloD(rd)) { LeeD(rd); EscD(sa); }
				else { LeeR(rd); EscR(sa); }
				break;
			case I_MAXS: LeeD(rd); LeeD(rt); c->V(V_f64x2_max); EscD(sa); break;
			case I_MINS: LeeD(rd); LeeD(rt); c->V(V_f64x2_min); EscD(sa); break;
			case I_CVTWS:
				if(entera || ((s.f[rd] & fD) && !(s.f[rd] & fR) && !exacto)) { LeeD(rd); c->V(V_i32x4_trunc_sat_f64x2_s_zero); }
				else { LeeR(rd); c->V(V_i32x4_trunc_sat_s); }
				EscR(sa);
				break;
			case I_CVTSW: LeeR(rd); c->V(V_f32x4_convert_s); c->V(V_promote_low); EscD(sa); break;
			case I_CFS: case I_CEQS: case I_CLTS: case I_CLES:
				if((op >> 8) & 7) { PorInterprete(id, op, pc); break; }
				if(id == I_CFS) c->I(0);
				else
				{
					LeeD(rd);
					c->VCarril(V_f64x2_extract, 0);
					LeeD(rt);
					c->VCarril(V_f64x2_extract, 0);
					c->O(id == I_CEQS ? W_DEQ : id == I_CLTS ? W_DLT : W_DLE);
				}
				EscCC();
				break;

			case I_PLZCW:
			{
				const u32 x = T32();
				for(u32 i = 0; i < 2; i++)
				{
					if(i) { LeeL(rs); c->L(32); c->O(W_SHR_U64); c->O(W_BAJA); } else LeeW(rs);
					c->PonYLee(x);
					c->Lee(x);
					c->I(31);
					c->O(W_SHR_S);
					c->O(W_OX);
					c->O(W_CLZ);
					c->I(1);
					c->O(W_RESTA);
					c->O(W_EXT_U);
					if(i) { c->L(32); c->O(W_SHL64); c->O(W_O64); }
				}
				EscL(rd);
			}
			break;
			case I_PMFHL:
				if(sa > 4 || sa == 2 || (sa > 1 && !(g_opciones.sueltas & 1))) { PorInterprete(id, op, pc); break; }
				if(g_opciones.sueltas & 1)
				{
					LeePar(G_LO);
					LeePar(G_LO1);
					if(sa == 4) c->V(V_i16x8_narrow_s);
					else if(sa == 3) c->Mezcla([](int k) { return (k >> 1) * 4 + (k & 1); });
					else c->Mezcla([&](int k) { return (k >> 2) * 8 + (k & 3) + (sa ? 4 : 0); });
					EscV(rd);
					break;
				}
				//Las palabras 0 (o 1) de LO, HI, LO1 y HI1
				for(u32 i = 0; i < 2; i++)
				{
					LeeL(i ? G_LO1 : G_LO);
					c->V(V_i64x2_splat);
					LeeL(i ? G_HI1 : G_HI);
					c->V(V_i64x2_splat);
					c->Mezcla([&](int k) { return (k & 4 ? 16 : 0) + (sa ? 4 : 0) + (k & 3) + (k & 8); });
				}
				c->Mezcla([&](int k) { return k < 8 ? k : k + 8; });
				EscV(rd);
				break;
			case I_PSLLH: LeeV(rt); c->I(sa & 15); c->V(V_i16x8_shl); EscV(rd); break;
			case I_PSRLH: LeeV(rt); c->I(sa & 15); c->V(V_i16x8_shr_u); EscV(rd); break;
			case I_PSRAH: LeeV(rt); c->I(sa & 15); c->V(V_i16x8_shr_s); EscV(rd); break;
			case I_PSLLW: LeeV(rt); c->I(sa); c->V(V_i32x4_shl); EscV(rd); break;
			case I_PSRLW: LeeV(rt); c->I(sa); c->V(V_i32x4_shr_u); EscV(rd); break;
			case I_PSRAW: LeeV(rt); c->I(sa); c->V(V_i32x4_shr_s); EscV(rd); break;
			case I_PADDW: Vectores(rd, rs, rt, V_i32x4_add); break;
			case I_PSUBW: Vectores(rd, rs, rt, V_i32x4_sub); break;
			case I_PCGTW: Vectores(rd, rs, rt, V_i32x4_gt_s); break;
			case I_PMAXW: Vectores(rd, rs, rt, V_i32x4_max_s); break;
			case I_PMINW: Vectores(rd, rs, rt, V_i32x4_min_s); break;
			case I_PADDH: Vectores(rd, rs, rt, V_i16x8_add); break;
			case I_PSUBH: Vectores(rd, rs, rt, V_i16x8_sub); break;
			case I_PCGTH: Vectores(rd, rs, rt, V_i16x8_gt_s); break;
			case I_PMAXH: Vectores(rd, rs, rt, V_i16x8_max_s); break;
			case I_PMINH: Vectores(rd, rs, rt, V_i16x8_min_s); break;
			case I_PADDB: Vectores(rd, rs, rt, V_i8x16_add); break;
			case I_PSUBB: Vectores(rd, rs, rt, V_i8x16_sub); break;
			case I_PCGTB: Vectores(rd, rs, rt, V_i8x16_gt_s); break;
			case I_PADDSH: Vectores(rd, rs, rt, V_i16x8_add_sat_s); break;
			case I_PSUBSH: Vectores(rd, rs, rt, V_i16x8_sub_sat_s); break;
			case I_PADDSB: Vectores(rd, rs, rt, V_i8x16_add_sat_s); break;
			case I_PSUBSB: Vectores(rd, rs, rt, V_i8x16_sub_sat_s); break;
			case I_PADDUH: Vectores(rd, rs, rt, V_i16x8_add_sat_u); break;
			case I_PSUBUH: Vectores(rd, rs, rt, V_i16x8_sub_sat_u); break;
			case I_PADDUB: Vectores(rd, rs, rt, V_i8x16_add_sat_u); break;
			case I_PSUBUB: Vectores(rd, rs, rt, V_i8x16_sub_sat_u); break;
			case I_PADDUW: //a + min(b, ~a)
				LeeV(rs);
				LeeV(rt);
				LeeV(rs);
				c->V(V_not);
				c->V(V_i32x4_min_u);
				c->V(V_i32x4_add);
				EscV(rd);
				break;
			case I_PSUBUW: //max(a, b) - b
				LeeV(rs);
				LeeV(rt);
				c->V(V_i32x4_max_u);
				LeeV(rt);
				c->V(V_i32x4_sub);
				EscV(rd);
				break;
			case I_PEXTLW: BarajaDe(rd, rt, rs, 4, {0, 4, 1, 5}); break;
			case I_PEXTUW: BarajaDe(rd, rt, rs, 4, {2, 6, 3, 7}); break;
			case I_PEXTLH: BarajaDe(rd, rt, rs, 2, {0, 8, 1, 9, 2, 10, 3, 11}); break;
			case I_PEXTUH: BarajaDe(rd, rt, rs, 2, {4, 12, 5, 13, 6, 14, 7, 15}); break;
			case I_PEXTLB: BarajaDe(rd, rt, rs, 1, {0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23}); break;
			case I_PEXTUB: BarajaDe(rd, rt, rs, 1, {8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31}); break;
			case I_PPACW: BarajaDe(rd, rt, rs, 4, {0, 2, 4, 6}); break;
			case I_PPACH: BarajaDe(rd, rt, rs, 2, {0, 2, 4, 6, 8, 10, 12, 14}); break;
			case I_PPACB: BarajaDe(rd, rt, rs, 1, {0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30}); break;
			case I_PEXT5:
			case I_PPAC5:
			{
				const u32 x = TV();
				LeeV(rt);
				c->Pon(x);
				auto parte = [&](u32 mascara, s32 izq, bool primera) {
					c->Lee(x);
					c->Vector(mascara | static_cast<u64>(mascara) << 32, mascara | static_cast<u64>(mascara) << 32);
					c->V(V_and);
					c->I(izq > 0 ? izq : -izq);
					c->V(izq > 0 ? V_i32x4_shl : V_i32x4_shr_u);
					if(!primera) c->V(V_or);
				};
				if(id == I_PEXT5) { parte(0x1F, 3, true); parte(0x3E0, 6, false); parte(0x7C00, 9, false); parte(0x8000, 16, false); }
				else { parte(0xF8, -3, true); parte(0xF800, -6, false); parte(0xF80000, -9, false); parte(0x80000000, -16, false); }
				EscV(rd);
			}
			break;
			case I_PABSW: LeeV(rt); c->V(V_i32x4_abs); c->Vector(0x7FFFFFFF7FFFFFFFULL, 0x7FFFFFFF7FFFFFFFULL); c->V(V_i32x4_min_u); EscV(rd); break;
			case I_PABSH: LeeV(rt); c->V(V_i16x8_abs); c->Vector(0x7FFF7FFF7FFF7FFFULL, 0x7FFF7FFF7FFF7FFFULL); c->V(V_i16x8_min_u); EscV(rd); break;
			case I_PCEQW: Vectores(rd, rs, rt, V_i32x4_eq); break;
			case I_PCEQH: Vectores(rd, rs, rt, V_i16x8_eq); break;
			case I_PCEQB: Vectores(rd, rs, rt, V_i8x16_eq); break;
			case I_QFSRV:
				if(saK >= 0)
				{
					const u32 n = (static_cast<u32>(saK) & 0x7F) >> 3;
					Baraja(rd, rt, rs, [&](int i) { return i + n; });
					break;
				}
				{
					const u32 idx = TV();
					CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nSA)));
					c->I(3);
					c->O(W_SHR_U);
					c->I(15);
					c->O(W_Y);
					c->V(V_i8x16_splat);
					c->Vector(0x0706050403020100ULL, 0x0F0E0D0C0B0A0908ULL);
					c->V(V_i8x16_add);
					c->Pon(idx);
					LeeV(rt);
					c->Lee(idx);
					c->V(V_swizzle);
					LeeV(rs);
					c->Lee(idx);
					c->Vector(0x1010101010101010ULL, 0x1010101010101010ULL);
					c->V(V_i8x16_sub);
					c->V(V_swizzle);
					c->V(V_or);
					EscV(rd);
				}
				break;
			case I_PMFHI: case I_PMFLO:
				LeeL(id == I_PMFHI ? G_HI : G_LO);
				c->V(V_i64x2_splat);
				LeeL(id == I_PMFHI ? G_HI1 : G_LO1);
				c->VCarril(V_i64x2_replace, 1);
				EscV(rd);
				break;
			case I_PMTHI: case I_PMTLO:
				LeeV(rs);
				c->VCarril(V_i64x2_extract, 0);
				EscL(id == I_PMTHI ? G_HI : G_LO);
				LeeV(rs);
				c->VCarril(V_i64x2_extract, 1);
				EscL(id == I_PMTHI ? G_HI1 : G_LO1);
				break;
			case I_PINTH: BarajaDe(rd, rt, rs, 2, {0, 12, 1, 13, 2, 14, 3, 15}); break;
			case I_PINTEH: BarajaDe(rd, rt, rs, 2, {0, 8, 2, 10, 4, 12, 6, 14}); break;
			case I_PCPYLD:
				//Dos mitades bajas: sin cargar las altas si no están
				if(!(s.g[rt] & gV) || !(s.g[rs] & gV))
				{
					LeeL(rt);
					c->V(V_i64x2_splat);
					LeeL(rs);
					c->VCarril(V_i64x2_replace, 1);
					EscV(rd);
					break;
				}
				Baraja(rd, rt, rs, [](int i) { return i < 8 ? i : i + 8; });
				break;
			case I_PCPYUD: Baraja(rd, rs, rt, [](int i) { return i < 8 ? i + 8 : i + 16; }); break;
			case I_PAND: Vectores(rd, rs, rt, V_and); break;
			case I_PXOR: Vectores(rd, rs, rt, V_xor); break;
			case I_POR: Vectores(rd, rs, rt, V_or); break;
			case I_PNOR: LeeV(rs); LeeV(rt); c->V(V_or); c->V(V_not); EscV(rd); break;
			case I_PEXEH: BarajaDe(rd, rt, rt, 2, {2, 1, 0, 3, 6, 5, 4, 7}); break;
			case I_PREVH: BarajaDe(rd, rt, rt, 2, {3, 2, 1, 0, 7, 6, 5, 4}); break;
			case I_PEXCH: BarajaDe(rd, rt, rt, 2, {0, 2, 1, 3, 4, 6, 5, 7}); break;
			case I_PCPYH: BarajaDe(rd, rt, rt, 2, {0, 0, 0, 0, 4, 4, 4, 4}); break;
			case I_PEXEW: BarajaDe(rd, rt, rt, 4, {2, 1, 0, 3}); break;
			case I_PEXCW: BarajaDe(rd, rt, rt, 4, {0, 2, 1, 3}); break;
			case I_PROT3W: BarajaDe(rd, rt, rt, 4, {1, 2, 0, 3}); break;

			case I_QMFC2: LeeVf(rd, 15); EscV(rt); break;
			case I_QMTC2: if(rd) { LeeV(rt); EscVf(rd, 15); } break;
			case I_CFC2:
				if(rd < 16)
				{
					CargaI(W_L32, Ctx(offsetof(MIPSSTATE, nCOP2VI)) + rd * 4);
					c->I(0xFFFF);
					c->O(W_Y);
					EscW(rt);
				}
				else PorInterprete(id, op, pc);
				break;
			case I_CTC2:
				if(rd == 0) break;
				if(rd < 16 && !g_ctc2Avisa)
				{
					c->I(Codigo::Alta(Ctx(offsetof(MIPSSTATE, nCOP2VI)) + rd * 4));
					LeeW(rt);
					c->I(0xFFFF);
					c->O(W_Y);
					c->M(W_E32, Codigo::Baja(Ctx(offsetof(MIPSSTATE, nCOP2VI)) + rd * 4));
				}
				else PorInterprete(id, op, pc);
				break;
			case I_VSUMA: case I_VRESTA: case I_VMADD: case I_VMSUB: case I_VMUL:
			case I_VSUMAA: case I_VRESTAA: case I_VMADDA: case I_VMSUBA: case I_VMULA: Fmac(id, op); break;
			case I_VMAX: case I_VMINI: MaximoVu(id, op); break;
			case I_VOPMULA: case I_VOPMSUB: ProductoExterior(id, op); break;
			case I_VIADD: case I_VISUB: case I_VIADDI: case I_VIAND: case I_VIOR: case I_VMTIR: case I_VCLIP: PorInterprete(id, op, pc); break;
			case I_VITOF:
			{
				const u32 el = Elementos((op >> 21) & 15);
				static const u32 k[4] = {0, 0x3D800000, 0x39800000, 0x38000000};
				if(rt == 0) break;
				LeeVf(rd, el);
				c->V(V_f32x4_convert_s);
				if(const u64 m = k[op & 3]) { c->Vector(m | m << 32, m | m << 32); c->V(V_f32x4_mul); }
				EscVf(rt, el);
			}
			break;
			case I_VFTOI:
			{
				const u32 el = Elementos((op >> 21) & 15);
				static const u32 k[4] = {0, 0x41800000, 0x45800000, 0x47000000};
				static const u64 kd[4] = {0, 0x4030000000000000ULL, 0x40B0000000000000ULL, 0x40E0000000000000ULL};
				if(rt == 0) break;
				if(!exacto && rd && (el & ~s.vd[rd]) == 0 && (el & ~s.vv[rd]) != 0)
				{
					for(u32 h = 0; h < 2; h++)
					{
						const u32 hace = (el >> (h * 2)) & 3;
						if(hace)
						{
							LeeVd(rd, h, hace);
							if(op & 3) { c->Vector(kd[op & 3], kd[op & 3]); c->V(V_f64x2_mul); }
							c->V(V_i32x4_trunc_sat_f64x2_s_zero);
						}
						else c->Vector(0, 0);
					}
					c->Mezcla([](int i) { return i < 8 ? i : i + 8; });
				}
				else
				{
					LeeVf(rd, el);
					if(const u64 m = k[op & 3]) { c->Vector(m | m << 32, m | m << 32); c->V(V_f32x4_mul); }
					c->V(V_i32x4_trunc_sat_s);
				}
				EscVf(rt, el);
			}
			break;
			case I_VMOVE: MueveVf(rt, rd, Elementos((op >> 21) & 15)); break;
			case I_VMR32:
			{
				const u32 el = Elementos((op >> 21) & 15), quiere = ((el << 1) | (el >> 3)) & 15;
				if(rt == 0 || el == 0) break;
				if(rd && (quiere & ~s.vd[rd]) == 0 && (quiere & ~s.vv[rd]) != 0)
				{
					u32 t[2] = {};
					for(u32 h = 0; h < 2; h++)
						if((el >> (h * 2)) & 3)
						{
							t[h] = TV();
							LeeVd(rd, h, 0);
							LeeVd(rd, h ^ 1, 0);
							c->Mezcla([](int i) { return i + 8; });
							c->Pon(t[h]);
						}
					for(u32 h = 0; h < 2; h++)
						if(const u32 x = (el >> (h * 2)) & 3) { c->Lee(t[h]); EscVd(rt, h, x); }
					break;
				}
				const u32 v = TV();
				LeeVf(rd, quiere);
				c->PonYLee(v);
				c->Lee(v);
				c->Mezcla([](int i) { return (i + 4) & 15; });
				EscVf(rt, el);
			}
			break;
			case I_VABS:
			{
				const u32 el = Elementos((op >> 21) & 15);
				if(rt == 0) break;
				LeeVf(rd, el);
				c->V(V_f32x4_abs);
				EscVf(rt, el);
			}
			break;
			case I_VMFIR:
				if(rt == 0) break;
				if(rd & 15) CargaI(W_L16S, Ctx(offsetof(MIPSSTATE, nCOP2VI)) + (rd & 15) * 4); else c->I(0);
				c->V(V_i32x4_splat);
				EscVf(rt, Elementos((op >> 21) & 15));
				break;
			case I_VDIV: case I_VSQRT: case I_VRSQRT:
			{
				const u32 fsf = (op >> 21) & 3, ftf = (op >> 23) & 3, a = TV(), b = TV(), z = T32();
				if(id != I_VSQRT) { LeeVbc(rd, fsf); c->Pon(a); }
				LeeVbc(rt, ftf);
				if(id == I_VSQRT)
				{
					c->V(V_f64x2_abs);
					c->V(V_f64x2_sqrt);
					Recorta();
					EscD(F_Q);
					c->I(Codigo::Alta(Ctx(offsetof(MIPSSTATE, nCOP2DF))));
					c->I(0);
					c->M(W_E32, Codigo::Baja(Ctx(offsetof(MIPSSTATE, nCOP2DF))));
					break;
				}
				c->PonYLee(b);
				c->V(V_f64x2_abs);
				c->VCarril(V_f64x2_extract, 0);
				c->D(0x3810000000000000ULL);
				c->O(W_DLT);
				c->Pon(z);
				if(id == I_VDIV) Cociente(a, b, false);
				else RaizInversa(a, b, false);
				EscD(F_Q);
				c->I(Codigo::Alta(Ctx(offsetof(MIPSSTATE, nCOP2DF))));
				c->Lee(z);
				c->M(W_E32, Codigo::Baja(Ctx(offsetof(MIPSSTATE, nCOP2DF))));
			}
			break;
			case I_VWAITQ:
				if(!(s.f[F_Q] & fM)) break; //la división está en esta misma región
				CargaV(V_load32_zero, Ctx(offsetof(MIPSSTATE, pipeQ.heldValue)));
				EscR(F_Q);
				break;
			default: PorInterprete(id, op, pc); break;
			}
		}
	};
