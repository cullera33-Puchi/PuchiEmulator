//Parte de VuTraductor.cpp: un microprograma entero, del código de la VU1 a un módulo de WebAssembly.
//
//Un bloque es lo mismo que en Play! (hasta un salto y su hueco, o hasta el bit E y su hueco) y se identifica con su
//dirección y con lo que hay a medias al entrar: qué registros se están escribiendo, cuánto falta para que se vean Q, P
//y las banderas. Así todo lo que depende del tiempo se decide aquí y no al ejecutar. Lo que nadie va a leer a tiempo no
//cuenta, y por eso casi siempre hay uno o dos estados por dirección.

	class Traduccion
	{
	public:
		bool conEnlaces = true, conEntrada = true;
		u32 minimo = 0;	//de los destinos vistos, solo los que han salido al menos estas veces (v0.163.0)
		size_t maxBloques = 0;	//desde aquí, los bloques a los que se llega sin nada a medias van en otro programa (v0.165.0)
		bool cortados = false;
		bool entrada = false;	//lo que solo hace falta al acabar se guarda antes (Guardados)
		u32 guardados = 0;	//cuántas veces, en todo el módulo
		Traduccion(u32 pc, bool conVistos) : pc0(pc), vistos(conVistos) { par.resize(g_tam / 8); }

		const char* porQueNo = nullptr;
		u32 pares = 0;
		bool escribeClip = false, escribeMac = false, leeMac = false;

		std::vector<std::pair<u32, u32>> Tramos() const
		{
			std::vector<std::pair<u32, u32>> t;
			for(u32 i = 0; i < par.size(); i++)
			{
				if(!par[i].vista) continue;
				if(!t.empty() && t.back().second == i * 8) t.back().second += 8;
				else t.push_back({i * 8, i * 8 + 8});
			}
			return t;
		}

		bool Prepara()
		{
			Clave k;
			k.pc = pc0;
			Nodo(k);
			for(size_t i = 0; i < B.size() && !porQueNo; i++) Simula(static_cast<s32>(i));
			if(porQueNo) return false;
			if(g_cortes && !g_exacto) Cortes();
			for(size_t i = 0; i < B.size(); i++) B[i].sig = Siguientes(static_cast<s32>(i));
			if(!Ordena()) return false;
			Vida();
			if(!(g_prueba & 64) && Recortes()) Vida();
			if(g_carriles)
				for(auto& x : B) Carriles(x);
			Resumen();
			entrada = g_entrada && conEntrada && Guardados();
			return true;
		}

		std::vector<Bloque> B;
		u32 Distintas() const { u32 n = 0; for(auto& p : par) n += p.vista; return n; }
		u32 Constantes() const { return static_cast<u32>(constantes.size()); }

	private:
		u32 pc0;
		bool vistos;
		std::vector<Pareja> par;
		std::map<Clave, s32> indice;

		Pareja& P(u32 a)
		{
			a &= g_tam - 8;
			Pareja& p = par[a / 8];
			if(p.vista) return p;
			p.vista = true;
			memcpy(&p.lo, g_micro + a, 4);
			memcpy(&p.hi, g_micro + a + 4, 4);
			p.I = (p.hi >> 31) & 1;
			p.E = (p.hi >> 30) & 1;
			p.DT = (p.hi & (VUShared::VU_UPPEROP_BIT_D | VUShared::VU_UPPEROP_BIT_T)) != 0;
			p.arriba = DescifraArriba(p.hi);
			p.bajo = p.I ? A_NADA : DescifraBajo(p.lo);
			auto* arq = static_cast<CMA_VU*>(g_ctx->m_pArch);
			p.oLo = arq->GetAffectedOperands(g_ctx, a, p.lo);
			p.oHi = arq->GetAffectedOperands(g_ctx, a + 4, p.hi);
			//SUBAq no está en Play!
			if(p.arriba.clase == C_RESTA && p.arriba.acu && p.arriba.b == B_Q)
			{
				p.oHi.readF0 = p.arriba.fs;
				p.oHi.readElemF0 = p.arriba.dest;
				p.oHi.readQ = true;
			}
			return p;
		}

		s32 Nodo(const Clave& k)
		{
			auto it = indice.find(k);
			if(it != indice.end()) return it->second;
			const s32 n = static_cast<s32>(B.size());
			if(n >= 3000)
			{
				porQueNo = "demasiados bloques";
				return -1;
			}
			indice.emplace(k, n);
			B.emplace_back();
			B.back().k = k;
			//Espera a una señal del procesador (EsperaVacia): sale, y sigue por su propio programa cuando llegue
			if(k.vuelta == ESPERA) B.back().corta = true;
			//Programa demasiado grande: a partir de aquí sigue por el suyo, pero solo donde no queda nada a medias (v0.165.0)
			if(maxBloques && B.size() > maxBloques && Limpia(k)) B.back().corta = true;
			return n;
		}

		//Un bucle que solo mira registros enteros y vuelve a empezar (v0.169.0): en la VU0 espera a que el procesador principal
		//cambie uno con CTC2. Ratchet & Clank transforma así sus vértices, con la VU0 y el procesador a la vez. `rama` es la
		//pareja que vuelve atrás y `a`, a donde vuelve
		static constexpr u16 ESPERA = 1;	//en `vuelta`, que sin `enlace` no se usa
		static bool SinNada(const Pareja& p)
		{
			return p.bajo == A_NADA || (p.bajo == A_MOVE && (!((p.lo >> 16) & 31) || !((p.lo >> 21) & 15)));
		}
		bool EsperaVacia(u32 rama, u32 a)
		{
			if(g_una != &g_las[0] || !g_esperas || a > rama || rama + 16 > g_tam) return false;
			for(u32 x = a; x <= rama + 8; x += 8)
			{
				const Pareja& p = P(x);
				if(p.arriba.clase != C_NADA || p.I || p.E || p.DT) return false;
				if(x == rama || SinNada(p)) continue;
				if(!EsCondicional(p.bajo)) return false;
			}
			return true;
		}

		static bool Limpia(const Clave& k)
		{
			if(k.q || k.p || k.nM || k.nC || k.entero || k.enlace) return false;
			for(auto& w : k.fmac)
				for(u32 x : w)
					if(x) return false;
			return true;
		}

		//Dirección de detrás del bloque
		u32 Fin(u32 pc)
		{
			for(u32 a = pc; a < pc + 0x1000 - 4 && a + 8 <= g_tam; a += 8)
			{
				Pareja& p = P(a);
				if(p.E || EsRama(p.bajo)) return a + 16;
				if(p.DT) return a + 8;
			}
			return std::min(pc + 0x1000, g_tam);
		}

		//---- ¿Se va a leer a tiempo? ----

		enum Que { QUE_Q, QUE_P, QUE_MAC, QUE_CLIP };
		bool SeLee(u32 pc, int ciclos, Que que, int prof = 0)
		{
			if(prof > 8) return true;
			for(; ciclos > 0; ciclos--, pc += 8)
			{
				pc &= g_tam - 8;
				Pareja& p = P(pc);
				switch(que)
				{
				case QUE_Q:
					if(p.oHi.readQ) return true;
					if(p.oLo.syncQ || p.bajo == A_WAITQ) return false;
					break;
				case QUE_P:
					if(p.oLo.readP || p.oLo.syncP || p.bajo == A_WAITP) return true;
					break;
				case QUE_MAC:
					if(LeeMac(p.bajo)) return true;
					break;
				case QUE_CLIP:
					if(p.bajo == A_FCEQ || p.bajo == A_FCAND || p.bajo == A_FCOR || p.bajo == A_FCGET) return true;
					if(p.bajo == A_FCSET) return false;
					break;
				}
				if(!EsRama(p.bajo) && !p.E) continue;
				//El hueco, y a cada lado
				if(ciclos < 2) return false;
				const bool acaba = p.E;
				const Bajo b = p.bajo;
				const u32 a = SaltaA(pc, p.lo);
				Pareja& h = P(pc + 8);
				if(que == QUE_Q && h.oHi.readQ) return true;
				if(que == QUE_Q && (h.oLo.syncQ || h.bajo == A_WAITQ)) return false;
				if(que == QUE_P && (h.oLo.readP || h.oLo.syncP || h.bajo == A_WAITP)) return true;
				if(que == QUE_MAC && LeeMac(h.bajo)) return true;
				if(que == QUE_CLIP && (h.bajo == A_FCEQ || h.bajo == A_FCAND || h.bajo == A_FCOR || h.bajo == A_FCGET)) return true;
				if(que == QUE_CLIP && h.bajo == A_FCSET) return false;
				if(acaba) return false;
				if(b == A_JR || b == A_JALR) return true;
				if(SeLee(a, ciclos - 2, que, prof + 1)) return true;
				if(!EsCondicional(b)) return false;
				return SeLee(pc + 16, ciclos - 2, que, prof + 1);
			}
			return false;
		}

		u32 SaltaA(u32 a, u32 op) const { return (a + 8 + static_cast<u32>(VUShared::GetBranch(op & 0x7FF))) & (g_tam - 8); }

		//---- De instrucciones a código intermedio, con los tiempos de Play! ----

		struct Cola { u32 t; s16 s; };
		Bloque* b = nullptr;	//el que se está haciendo

		s16 NuevoV() { return static_cast<s16>(b->nV++); }
		s16 NuevoS() { return static_cast<s16>(b->nS++); }
		Ir& Mete(Op op)
		{
			b->ir.push_back(Ir{op});
			return b->ir.back();
		}
		void Copia(s16 d, s16 a)
		{
			if(d == a) return;
			Ir& o = Mete(O_COPIA);
			o.sd = d;
			o.sa = a;
		}
		void Cte(s16 d, u32 v)
		{
			Ir& o = Mete(O_CTE);
			o.sd = d;
			o.imm = v;
		}
		void Mueve(s16 d, s16 a, u8 dest)
		{
			if(d == a || !dest) return;
			Ir& o = Mete(O_MUEVE);
			o.d = d;
			o.a = a;
			o.dest = dest;
		}

		void Simula(s32 k)
		{
			Bloque nuevo;
			b = &nuevo;
			const Clave e = B[k].k;
			nuevo.k = e;
			nuevo.nV = V_LIBRE;
			nuevo.nS = S_LIBRE;
			if(B[k].corta)
			{
				nuevo.corta = nuevo.acaba = true;
				cortados = true;
				B[k] = std::move(nuevo);
				return;
			}
			const u32 pc = e.pc, fin = Fin(pc);
			nuevo.fin = fin;
			if(fin > g_tam) { porQueNo = "se sale de la memoria"; return; }
			const u32 n = (fin - pc) / 8;
			pares += n;
			for(u32 i = 0; i < n; i++)
			{
				Pareja& p = P(pc + i * 8);
				if(p.arriba.clase == C_MALA) { porQueNo = "instrucción de arriba"; return; }
				if(p.bajo == A_MALA) { porQueNo = "instrucción de abajo"; return; }
				if(p.DT) { porQueNo = "bits D o T"; return; }
			}

			const bool sinRecortar = static_cast<const CVuExecutor*>(g_ctx->m_executor.get())->PuchiSinRecortar(g_micro + pc, fin - pc);

			//Paradas por registros que aún se están escribiendo, dentro del bloque
			std::vector<u32> paradas(n);
			u32 wF[32][4] = {}, wI[32][4] = {};
			u32 r = 0;
			auto espera = [&](u32 (*w)[4], u32 dest, u32 reg) {
				if(reg == 0) return;
				for(int i = 0; i < 4; i++)
					if(dest & (1 << i)) r = std::max(r, w[reg & 31][i]);
			};
			for(u32 i = 0; i < n; i++)
			{
				Pareja& p = P(pc + i * 8);
				const u32 antes = r;
				espera(wF, p.oLo.readElemF0, p.oLo.readF0);
				espera(wF, p.oLo.readElemF1, p.oLo.readF1);
				espera(wF, p.oHi.readElemF0, p.oHi.readF0);
				espera(wF, p.oHi.readElemF1, p.oHi.readF1);
				espera(wI, 0xF, p.oLo.readI0);
				espera(wI, 0xF, p.oLo.readI1);
				paradas[i] = r - antes;
				if(p.oLo.writeF)
					for(int j = 0; j < 4; j++)
						if((p.lo >> 21) & (1 << j)) wF[p.oLo.writeF][j] = r + 4;
				if(p.oLo.writeILsu)
					for(int j = 0; j < 4; j++) wI[p.oLo.writeILsu & 31][j] = r + 4;
				if(p.oHi.writeF)
					for(int j = 0; j < 4; j++)
						if((p.hi >> 21) & (1 << j)) wF[p.oHi.writeF][j] = r + 4;
				r++;
			}

			//Un salto condicional justo detrás de cambiar su registro ve el valor de antes
			const u32 ultimo = fin - 8, rama = fin - 16;
			u32 regRama = 0, guarda = ~0u, usa = ~0u, regCola = 0;
			if(n >= 3 && EsCondicional(P(rama).bajo))
			{
				auto& antes = P(rama - 8).oLo;
				auto& esta = P(rama).oLo;
				if(antes.writeI && !antes.branchValue && paradas[n - 2] == 0 && (esta.readI0 == antes.writeI || esta.readI1 == antes.writeI) && !BucleDeEnteros(pc, n, antes.writeI))
				{
					regRama = antes.writeI;
					guarda = ultimo >= pc + 40 ? ultimo - 40 : pc;
					usa = rama;
				}
			}
			if(n > 1)
			{
				auto& o = P(ultimo).oLo;
				if(o.writeI && !o.branchValue && paradas[n - 2] == 0) regCola = o.writeI;
			}

			u32 f[3][4];
			memcpy(f, e.fmac, sizeof(f));
			u32 t = 0, q = e.q, pp = e.p;
			std::vector<Cola> mac, clip;
			s16 macVe = S_M0, clipVe = S_C0;
			for(int i = 0; i < e.nM; i++) mac.push_back({e.m[i], static_cast<s16>(S_M0 + 1 + i)});
			for(int i = 0; i < e.nC; i++) clip.push_back({e.c[i], static_cast<s16>(S_C0 + 1 + i)});
			auto ve = [](std::vector<Cola>& c, s16& visible, u32 ahora) {
				for(size_t i = c.size(); i-- > 0;)
				{
					if(c[i].t > ahora) continue;
					visible = c[i].s;
					c.erase(c.begin(), c.begin() + static_cast<long>(i) + 1);
					return;
				}
			};
			auto ultimaClip = [&]() { return clip.empty() ? clipVe : clip.back().s; };
			u8 enlace = e.enlace;
			u16 vuelta = e.vuelta;
			s16 guardado = -1, patada = -1;
			bool acaba = false;
			auto sueltaQ = [&]() { if(q) { Copia(S_Q, S_QH); q = 0; } };
			auto sueltaP = [&]() { if(pp) { Copia(S_P, S_PH); pp = 0; } };
			auto patea = [&]() { Mete(O_PATEA).sa = patada; patada = -1; };

			for(u32 i = 0; i < n; i++)
			{
				const u32 a = pc + i * 8;
				Pareja& p = P(a);
				if(i < 3)
				{
					u32 m[4] = {};
					auto lee = [&](u32 reg, u32 dest) { if(reg) m[reg / 8] |= dest << ((reg & 7) * 4); };
					lee(p.oHi.readF0, p.oHi.readElemF0);
					lee(p.oHi.readF1, p.oHi.readElemF1);
					lee(p.oLo.readF0, p.oLo.readElemF0);
					lee(p.oLo.readF1, p.oLo.readElemF1);
					for(u32 j = i; j < 3; j++)
						for(int w = 0; w < 4; w++)
							if(f[j][w] & m[w])
							{
								memset(f[j], 0, 16);
								t++;
							}
					memset(f[i], 0, 16);
				}
				if(p.oLo.syncQ) sueltaQ();
				if(p.oLo.syncP)
				{
					//La espera acaba un ciclo antes de que se vea el resultado (v0.133.0)
					if(pp) t = std::max(t, pp - 1);
					sueltaP();
				}
				t += paradas[i];
				if(p.oHi.readQ && q && q <= t) sueltaQ();
				if(p.oLo.readP && pp && pp <= t) sueltaP();
				if(a == guarda)
				{
					guardado = NuevoS();
					Copia(guardado, static_cast<s16>(regRama & 15));
				}
				if(regCola && a == ultimo) Copia(S_VUELVE, static_cast<s16>(regCola & 15));

				//Las dos a la vez: la de abajo no ve lo que escribe la de arriba
				const u32 wf = p.oHi.writeF;
				const bool choca = wf && (wf == p.oLo.readF0 || wf == p.oLo.readF1);
				s16 aparte = -1;
				if(choca)
				{
					aparte = NuevoV();
					Mueve(aparte, static_cast<s16>(wf), 0xF);
				}
				HazArriba(p, aparte, t, mac, clip, ultimaClip());
				if(p.I) Cte(S_I, p.lo);

				if(p.bajo == A_XGKICK && patada >= 0) patea();
				const bool esPatada = p.bajo == A_XGKICK;
				s16 nuevaPatada = -1;
				HazAbajo(p, a, i == 0 ? e.entero : 0, a == usa ? regRama : 0, guardado, t, q, pp, mac, macVe, clip, clipVe, ve, sueltaQ, sueltaP, enlace, vuelta, nuevaPatada);
				if(choca) Mueve(static_cast<s16>(wf), aparte, 0xF);
				if(patada >= 0) patea();
				if(esPatada) patada = nuevaPatada;
				if(p.E)
				{
					if(i == n - 1) { porQueNo = "bit E en el hueco"; return; }
					acaba = true;
				}
				if(i == n - 1 && n > 1 && EsRama(p.bajo)) { porQueNo = "salto en el hueco"; return; }
				t++;
			}
			if(patada >= 0) patea();
			if(porQueNo) return;
			nuevo.ciclos = t;
			if(sinRecortar)
				for(auto& o : nuevo.ir) o.ra = o.rb = false;

			//---- Cómo queda ----
			nuevo.acaba = acaba;
			const bool cae = !nuevo.salta;
			const bool porRegistro = nuevo.destino >= 0;
			const bool salta = (nuevo.salta || nuevo.cond >= 0) && !porRegistro;
			std::vector<u32> aDonde;
			if(porRegistro && !acaba && vistos)
				for(auto& v : g_vistos)
					if(v.sitio == nuevo.sitio && v.codigoSitio == Pareja64(v.sitio) && v.codigoDestino == Pareja64(v.destino) && v.veces >= minimo && aDonde.size() < 12) aDonde.push_back(v.destino);
			const bool fuera = acaba || (porRegistro && aDonde.empty());
			auto alguno = [&](int ciclos, Que que) {
				if(fuera) return false;
				for(u32 a : aDonde)
					if(SeLee(a, ciclos, que)) return true;
				return (salta && SeLee(nuevo.saltaA, ciclos, que)) || (cae && SeLee(fin, ciclos, que));
			};
			if(!fuera && cae && fin >= g_tam) { porQueNo = "se sale de la memoria"; return; }
			Clave s;
			const u32 restoQ = q > t ? q - t : 0, restoP = pp > t ? pp - t : 0;
			if(q && (!restoQ || !alguno(static_cast<int>(restoQ), QUE_Q))) sueltaQ();
			if(pp && (!restoP || !alguno(static_cast<int>(restoP), QUE_P))) sueltaP();
			s.q = static_cast<u8>(q ? restoQ : 0);
			s.p = static_cast<u8>(pp ? restoP : 0);
			auto deja = [&](std::vector<Cola>& c, s16& visible, Que que, s16 base, u8& cuantas, u8* resto) {
				ve(c, visible, t);
				if(!c.empty() && !alguno(static_cast<int>(c.back().t - t), que)) ve(c, visible, ~0u);
				Copia(base, visible);
				if(c.size() > 4) { porQueNo = "demasiadas banderas a medias"; return; }
				for(auto& x : c)
				{
					Copia(static_cast<s16>(base + 1 + cuantas), x.s);
					resto[cuantas++] = static_cast<u8>(x.t - t);
				}
			};
			deja(mac, macVe, QUE_MAC, S_M0, s.nM, s.m);
			deja(clip, clipVe, QUE_CLIP, S_C0, s.nC, s.c);
			if(porQueNo) return;

			if(!fuera)
			{
				u32 g[3][4] = {};
				for(u32 j = 0; j < 3; j++)
					for(u32 x = 4; x < 128; x++)
						if(wF[x / 4][x & 3] > r + j) g[j][x / 32] |= 1u << (x & 31);
				auto sigue = [&](u32 a, bool espera = false) {
					Clave c = s;
					c.pc = a;
					//Solo cuentan los registros que se leen en las tres primeras parejas
					u32 leidos[4] = {};
					const u32 nn = (Fin(a) - a) / 8;
					for(u32 j = 0; j < 3; j++)
					{
						if(j < nn)
						{
							Pareja& p = P(a + j * 8);
							auto lee = [&](u32 reg, u32 dest) { if(reg) leidos[reg / 8] |= dest << ((reg & 7) * 4); };
							lee(p.oHi.readF0, p.oHi.readElemF0);
							lee(p.oHi.readF1, p.oHi.readElemF1);
							lee(p.oLo.readF0, p.oLo.readElemF0);
							lee(p.oLo.readF1, p.oLo.readElemF1);
						}
						for(int w = 0; w < 4; w++) c.fmac[j][w] = g[j][w] & leidos[w];
					}
					//Una parada solo se nota en lo que está a medias: Q, P o banderas
					if(!c.q && !c.p && !c.nM && !c.nC)
					{
						bool importa = false;
						for(u32 j = 0; j < 2 && j < nn; j++) importa |= Lento(P(a + j * 8));
						if(!importa) memset(c.fmac, 0, sizeof(c.fmac));
					}
					Pareja& p = P(a);
					if(regCola && EsCondicional(p.bajo) && (p.oLo.readI0 == regCola || p.oLo.readI1 == regCola)) c.entero = static_cast<u8>(regCola);
					//La vuelta de una llamada, solo mientras falte por hacerla
					c.enlace = enlace && conEnlaces && Vuelve(a, enlace) ? enlace : static_cast<u8>(0);
					c.vuelta = c.enlace ? vuelta : 0;
					if(espera)
					{
						Clave d = c;
						d.enlace = 0;
						d.vuelta = ESPERA;
						if(Limpia(d)) return Nodo(d);
					}
					return Nodo(c);
				};
				for(u32 a : aDonde) nuevo.destinos.push_back({a, sigue(a), -1});
				if(porRegistro)
				{
					if(s.q) nuevo.alSalir.push_back({S_Q, S_QH});
					if(s.p) nuevo.alSalir.push_back({S_P, S_PH});
					if(s.nM) nuevo.alSalir.push_back({S_M0, static_cast<s16>(S_M0 + s.nM)});
					if(s.nC) nuevo.alSalir.push_back({S_C0, static_cast<s16>(S_C0 + s.nC)});
				}
				if(salta) nuevo.si = sigue(nuevo.saltaA, EsperaVacia(rama, nuevo.saltaA));
				if(cae) nuevo.no = sigue(fin);
			}
			B[k] = std::move(nuevo);
		}

		//¿Se llega a un salto por este registro antes de cambiarlo?
		std::map<std::pair<u32, u32>, bool> vuelven;
		bool Vuelve(u32 desde, u32 reg)
		{
			auto it = vuelven.find({desde, reg});
			if(it != vuelven.end()) return it->second;
			std::vector<u32> pila = {desde};
			std::vector<bool> visto(g_tam / 8);
			bool si = false;
			while(!pila.empty() && !si)
			{
				u32 a = pila.back();
				pila.pop_back();
				bool sigue = true;
				while(sigue)
				{
					a &= g_tam - 8;
					if(visto[a / 8]) break;
					visto[a / 8] = true;
					Pareja& p = P(a);
					if((p.bajo == A_JR || p.bajo == A_JALR) && p.oLo.readI0 == reg) { si = true; break; }
					if(p.oLo.writeI == reg && !p.oLo.branchValue) break;
					if(EsRama(p.bajo) || p.E)
					{
						//El hueco también puede cambiarlo
						if(P(a + 8).oLo.writeI == reg && !P(a + 8).oLo.branchValue) break;
						if(p.E) break;
						if(p.bajo == A_BAL && ((p.lo >> 16) & 15) == reg) break;
						if(p.bajo == A_JR || p.bajo == A_JALR)
						{
							for(auto& v : g_vistos)
								if(v.sitio == a) pila.push_back(v.destino);
							break;
						}
						pila.push_back(SaltaA(a, p.lo));
						sigue = EsCondicional(p.bajo);
						a += 8;
					}
					a += 8;
				}
			}
			vuelven[{desde, reg}] = si;
			return si;
		}

		//Deja algo que se ve más tarde
		static bool Lento(const Pareja& p)
		{
			return p.arriba.clase == C_CLIP || p.bajo == A_DIV || p.bajo == A_SQRT || p.bajo == A_RSQRT || p.oLo.syncP;
		}

		//Bucle de cinco parejas en el que todas menos el salto cambian el registro que mira (Baldur's Gate, en Play!)
		bool BucleDeEnteros(u32 pc, u32 n, u32 reg)
		{
			if(n != 5) return false;
			for(u32 i = 0; i < 5; i++)
			{
				Pareja& p = P(pc + i * 8);
				if(i == 3)
				{
					if(SaltaA(pc + i * 8, p.lo) != pc) return false;
				}
				else if(p.oLo.writeI != reg) return false;
			}
			return true;
		}

		void HazArriba(Pareja& p, s16 aparte, u32 t, std::vector<Cola>& mac, std::vector<Cola>& clip, s16 ultimaClip)
		{
			const Arriba& a = p.arriba;
			auto banderas = [&](s16 v, u8 dest) {
				Ir& o = Mete(O_BAND);
				o.a = v;
				o.dest = dest;
				o.sd = NuevoS();
				mac.push_back({t + 4, o.sd});
				if(mac.size() > 5) mac.erase(mac.begin());	//sin lector, solo valen las últimas
			};
			const s16 fd = aparte >= 0 ? aparte : a.fd ? static_cast<s16>(a.fd) : static_cast<s16>(-1);
			const s16 ft = aparte >= 0 ? aparte : a.ft ? static_cast<s16>(a.ft) : static_cast<s16>(-1);
			switch(a.clase)
			{
			case C_NADA: case C_MALA: return;
			case C_SUMA: case C_RESTA: case C_MUL: case C_MSUMA: case C_MRESTA:
			{
				const s16 d = a.acu ? static_cast<s16>(V_ACU) : fd >= 0 ? fd : NuevoV();
				if(a.dest)
				{
					if(a.clase == C_SUMA && !a.acu && a.fd && a.b < 3 && a.ft == 0) Mueve(d, a.fs, a.dest);
					else if(a.clase == C_RESTA && !a.acu && a.b == B_VEC && a.fs == a.ft)
					{
						Ir& o = Mete(O_CERO);
						o.d = d;
						o.dest = a.dest;
					}
					else
					{
						Ir& o = Mete(O_FMAC);
						o.clase = a.clase;
						o.d = d;
						o.dest = a.dest;
						o.b = a.b;
						o.a = a.fs;
						o.bb = a.b <= B_VEC ? static_cast<s16>(a.ft) : static_cast<s16>(-1);
						switch(a.clase)
						{
						case C_SUMA: o.ra = !a.acu && a.b != B_I; break;
						case C_RESTA: o.ra = o.rb = !a.acu; break;
						case C_MUL: o.ra = true; o.rb = !a.acu; break;
						case C_MSUMA: o.ra = true; o.rb = a.acu || a.b != B_VEC; break;
						default: break;
						}
					}
				}
				banderas(d, a.dest);
				return;
			}
			case C_MAX: case C_MIN:
			{
				if(fd < 0 || !a.dest) return;
				Ir& o = Mete(O_MM);
				o.clase = a.clase;
				o.d = fd;
				o.dest = a.dest;
				o.b = a.b;
				o.a = a.fs;
				o.bb = a.b <= B_VEC ? static_cast<s16>(a.ft) : static_cast<s16>(-1);
				return;
			}
			case C_ABS: case C_FTOI: case C_ITOF:
			{
				if(ft < 0 || !a.dest) return;
				Ir& o = Mete(a.clase == C_ABS ? O_ABS : a.clase == C_FTOI ? O_FTOI : O_ITOF);
				o.d = ft;
				o.dest = a.dest;
				o.a = a.fs;
				o.n = a.n;
				return;
			}
			case C_CLIP:
			{
				Ir& o = Mete(O_CLIP);
				o.a = a.fs;
				o.bb = a.ft;
				o.sa = ultimaClip;
				o.sd = NuevoS();
				clip.push_back({t + 4, o.sd});
				if(clip.size() > 5) clip.erase(clip.begin());
				return;
			}
			case C_OPMULA:
			{
				Ir& o = Mete(O_OPMULA);
				o.d = V_ACU;
				o.dest = 0xE;
				o.a = a.fs;
				o.bb = a.ft;
				banderas(V_ACU, 0xE);	//Play! no las pone
				return;
			}
			case C_OPMSUB:
			{
				const s16 d = NuevoV();
				Ir& o = Mete(O_OPMSUB);
				o.d = d;
				o.dest = 0xE;
				o.a = a.fs;
				o.bb = a.ft;
				banderas(d, 0xE);
				if(fd >= 0) Mueve(fd, d, 0xE);
				return;
			}
			}
		}

		template <typename Ve, typename SQ, typename SP>
		void HazAbajo(Pareja& p, u32 a, u32 entero, u32 regRama, s16 guardado, u32 t, u32& q, u32& pp, std::vector<Cola>& mac, s16& macVe, std::vector<Cola>& clip, s16& clipVe, Ve& ve, SQ& sueltaQ, SP& sueltaP, u8& enlace, u16& vuelta, s16& nuevaPatada)
		{
			const u32 op = p.lo;
			const u8 dest = (op >> 21) & 15, fsf = dest & 3, ftf = dest >> 2;
			const u8 it = (op >> 16) & 31, is = (op >> 11) & 31, id = (op >> 6) & 31;
			const s16 vit = it & 15, vis = is & 15, vid = id & 15;
			const u32 imm11 = static_cast<u32>(VUShared::GetImm11Offset(op & 0x7FF));
			const u32 imm15 = (op & 0x7FF) | ((op & 0x01E00000) >> 10);
			const u32 imm24 = op & 0xFFFFFF;
			auto escribe = [&](s16 v) { if(v == enlace) enlace = 0; };
			//Los saltos condicionales pueden ver un valor anterior
			auto lee = [&](s16 v) -> s16 {
				if(v && entero && static_cast<u32>(v) == (entero & 15)) return S_VUELVE;
				if(v && regRama && static_cast<u32>(v) == (regRama & 15)) return guardado;
				return v;
			};
			auto carga = [&](s16 d, s16 base, u32 imm) {
				if(!d || !dest) return;
				Ir& o = Mete(O_LQ);
				o.d = d;
				o.dest = dest;
				o.sa = base;
				o.imm = imm;
			};
			auto guarda = [&](s16 v, s16 base, u32 imm) {
				if(!dest) return;
				Ir& o = Mete(O_SQ);
				o.a = v;
				o.dest = dest;
				o.sa = base;
				o.imm = imm;
			};
			auto suma = [&](s16 d, s16 s, u32 imm) {
				if(!d) return;
				Ir& o = Mete(O_ENTI);
				o.sd = d;
				o.sa = s;
				o.imm = imm;
				escribe(d);
			};
			auto entero2 = [&](u8 n) {
				if(!vid) return;
				Ir& o = Mete(O_ENT);
				o.sd = vid;
				o.sa = vis;
				o.sb = vit;
				o.n = n;
				escribe(vid);
			};
			auto banderaClip = [&](u8 n, s16 d) {
				ve(clip, clipVe, t);
				if(!d) return;
				Ir& o = Mete(O_FC);
				o.n = n;
				o.sa = clipVe;
				o.imm = imm24;
				o.sd = d;
				escribe(d);
			};
			auto banderaMac = [&](u8 n) {
				if(!vit) return;
				ve(mac, macVe, t);
				Ir& o = Mete(O_FM);
				o.n = n;
				o.sa = macVe;
				if(n == 3) o.imm = op & 3;
				else o.sb = vis;
				o.sd = vit;
				escribe(vit);
			};
			auto efu = [&](u32 ciclos) {
				Ir& o = Mete(O_EFU);
				o.n = p.bajo;
				o.a = is;
				o.b = fsf;
				o.sd = S_PH;
				pp = t + ciclos;
			};
			auto condicion = [&]() {
				Ir& o = Mete(O_COND);
				o.n = p.bajo;
				o.sa = lee(vis);
				o.sb = lee(vit);
				o.sd = NuevoS();
				b->cond = o.sd;
				b->saltaA = SaltaA(a, op);
			};
			switch(p.bajo)
			{
			case A_NADA: case A_MALA: break;
			case A_LQ: carga(it, vis, imm11); break;
			case A_SQ: guarda(is, vit, imm11); break;
			case A_LQI:
				carga(it, vis, 0);
				suma(vis, vis, 1);
				break;
			case A_LQD:
				suma(vis, vis, ~0u);
				carga(it, vis, 0);
				break;
			case A_SQI:
				guarda(is, vit, 0);
				suma(vit, vit, 1);
				break;
			case A_SQD:
				suma(vit, vit, ~0u);
				guarda(is, vit, 0);
				break;
			case A_ILW: case A_ILWR:
			{
				if(!vit) break;
				Ir& o = Mete(O_ILW);
				o.sd = vit;
				o.sa = vis;
				o.imm = p.bajo == A_ILW ? imm11 : 0;
				o.n = dest & 1 ? 12 : dest & 2 ? 8 : dest & 4 ? 4 : 0;
				escribe(vit);
				break;
			}
			case A_ISW: case A_ISWR:
			{
				if(!dest) break;
				Ir& o = Mete(O_ISW);
				o.sb = vit;
				o.sa = vis;
				o.imm = p.bajo == A_ISW ? imm11 : 0;
				o.dest = dest;
				break;
			}
			case A_IADDIU: suma(vit, vis, imm15); break;
			case A_ISUBIU: suma(vit, vis, 0 - imm15); break;
			case A_IADDI: suma(vit, vis, static_cast<u32>(static_cast<s32>(id << 27) >> 27)); break;
			case A_IADD: entero2(0); break;
			case A_ISUB: entero2(1); break;
			case A_IAND: entero2(2); break;
			case A_IOR: entero2(3); break;
			case A_FCEQ: banderaClip(0, 1); break;
			case A_FCAND: banderaClip(1, 1); break;
			case A_FCOR: banderaClip(2, 1); break;
			case A_FCGET: if(vit) banderaClip(3, vit); break;
			case A_FCSET:
				clip.clear();
				clipVe = NuevoS();
				Cte(clipVe, imm24);
				break;
			case A_FMEQ: banderaMac(0); break;
			case A_FMAND: banderaMac(1); break;
			case A_FMOR: banderaMac(2); break;
			case A_FSAND: banderaMac(3); break;
			case A_B:
				b->salta = true;
				b->saltaA = SaltaA(a, op);
				break;
			case A_BAL:
				b->salta = true;
				b->saltaA = SaltaA(a, op);
				if(vit)
				{
					Cte(vit, (a + 16) >> 3);
					enlace = static_cast<u8>(vit);
					vuelta = static_cast<u16>(a + 16);
				}
				break;
			case A_JR: case A_JALR:
				b->salta = true;
				if(vis && vis == enlace)
				{
					b->saltaA = vuelta & (g_tam - 8);
					enlace = 0;
				}
				else
				{
					Ir& o = Mete(O_DESTINO);
					o.sa = vis;
					o.sd = NuevoS();
					b->destino = o.sd;
					b->sitio = a;
				}
				if(p.bajo == A_JALR && vit)
				{
					Cte(vit, (a + 16) >> 3);
					enlace = static_cast<u8>(vit);
					vuelta = static_cast<u16>(a + 16);
				}
				break;
			case A_IBEQ: case A_IBNE: case A_IBLTZ: case A_IBGTZ: case A_IBLEZ: case A_IBGEZ: condicion(); break;
			case A_MOVE: if(it) Mueve(it, is, dest); break;
			case A_MR32:
			{
				if(!it || !dest) break;
				Ir& o = Mete(O_MR32);
				o.d = it;
				o.a = is;
				o.dest = dest;
				break;
			}
			case A_MTIR:
			{
				if(!vit) break;
				Ir& o = Mete(O_MTIR);
				o.sd = vit;
				o.a = is;
				o.n = fsf;
				escribe(vit);
				break;
			}
			case A_MFIR: case A_MFP: case A_RGET:
			{
				if(!it || !dest) break;
				Ir& o = Mete(p.bajo == A_MFIR ? O_MFIR : p.bajo == A_MFP ? O_MFP : O_RPON);
				o.d = it;
				o.dest = dest;
				o.sa = p.bajo == A_MFIR ? vis : p.bajo == A_MFP ? static_cast<s16>(S_P) : static_cast<s16>(S_R);
				break;
			}
			case A_RNEXT:
			{
				Ir& o = Mete(O_RSIG);
				o.sd = o.sa = S_R;
				if(!it || !dest) break;
				Ir& x = Mete(O_RPON);
				x.d = it;
				x.dest = dest;
				x.sa = S_R;
				break;
			}
			case A_RINIT: case A_RXOR:
			{
				Ir& o = Mete(p.bajo == A_RINIT ? O_RINI : O_RXOR);
				o.sd = S_R;
				if(p.bajo == A_RXOR) o.sa = S_R;
				o.a = is;
				o.n = fsf;
				break;
			}
			case A_DIV: case A_RSQRT:
			{
				Ir& o = Mete(p.bajo == A_DIV ? O_DIV : O_RSQRT);
				o.a = is;
				o.n = fsf;
				o.bb = it;
				o.b = ftf;
				o.sd = S_QH;
				q = t + (p.bajo == A_DIV ? VUShared::LATENCY_DIV : VUShared::LATENCY_RSQRT);
				break;
			}
			case A_SQRT:
			{
				Ir& o = Mete(O_RAIZ);
				o.bb = it;
				o.b = ftf;
				o.sd = S_QH;
				q = t + VUShared::LATENCY_SQRT;
				break;
			}
			case A_WAITQ: sueltaQ(); break;
			case A_WAITP: sueltaP(); break;
			case A_ESADD: efu(11); break;
			case A_ERSADD: efu(18); break;
			case A_ELENG: efu(18); break;
			case A_ERLENG: efu(24); break;
			case A_EATANXY: case A_EATANXZ: efu(54); break;
			case A_ESQRT: efu(12); break;
			case A_ERSQRT: efu(18); break;
			case A_ESIN: efu(29); break;
			case A_ESUM: efu(12); break;
			case A_ERCPR: efu(12); break;
			case A_EEXP: efu(44); break;
			case A_XTOP: case A_XITOP:
			{
				if(!vit) break;
				Mete(p.bajo == A_XTOP ? O_TOP : O_ITOP).sd = vit;
				escribe(vit);
				break;
			}
			case A_XGKICK:
				nuevaPatada = NuevoS();
				if(vis) Copia(nuevaPatada, vis);
				else Cte(nuevaPatada, 0);
				break;
			}
		}

		//---- Qué valores se van a leer ----

		struct Est
		{
			std::vector<u8> v, s;
		};
		static Vivo AlSalir()
		{
			Vivo x;
			for(int i = 1; i < V_REC; i++) x.v[i] = 0xF;
			for(int i = 1; i < 16; i++) x.s |= 1ull << i;
			x.s |= 1ull << S_I | 1ull << S_R | 1ull << S_Q | 1ull << S_P | 1ull << S_C0;
			if(g_leeMacEntrada) x.s |= 1ull << S_M0;
			return x;
		}

		static u8 Carril(u8 n) { return static_cast<u8>(8 >> n); }

		//Los vectores que lee una operación, y qué carriles de cada uno, si de su destino solo hacen falta los de L
		template <typename I, typename F>
		static void Lecturas(I& o, u8 L, F&& v)
		{
			switch(o.op)
			{
			case O_FMAC: case O_MM:
				v(o.a, L);
				if(o.b == B_VEC) v(o.bb, L);
				else if(o.b < 4) v(o.bb, Carril(o.b));
				if(o.clase == C_MSUMA || o.clase == C_MRESTA) v(o.ac, L);
				break;
			case O_ABS: case O_FTOI: case O_ITOF: case O_MUEVE: case O_RECORTA: v(o.a, L); break;
			case O_JUNTA: v(o.a, L & o.n); v(o.bb, L & ~o.n & 0xF); break;
			case O_MR32: v(o.a, static_cast<u8>(((L >> 1) & 7) | ((L & 1) << 3))); break;
			case O_OPMULA: v(o.a, 0xE); v(o.bb, 0xE); break;
			case O_OPMSUB: v(o.a, 0xE); v(o.bb, 0xE); v(o.ac, 0xE); break;
			case O_BAND: v(o.a, o.dest); break;
			case O_CLIP: v(o.a, 0xE); v(o.bb, 1); break;
			case O_SQ: v(o.a, o.dest); break;
			case O_MTIR: case O_RINI: case O_RXOR: v(o.a, Carril(o.n)); break;
			case O_DIV: case O_RSQRT: v(o.a, Carril(o.n)); v(o.bb, Carril(o.b)); break;
			case O_RAIZ: v(o.bb, Carril(o.b)); break;
			case O_EFU: v(o.a, 0xF); break;
			default: break;
			}
		}

		//Atrás: qué necesita cada operación. Devuelve si hace falta; `vivos`, los carriles de su destino que se leen después
		static bool Mira(const Ir& o, Est& e, u8& vivos)
		{
			vivos = o.d >= 0 ? e.v[static_cast<size_t>(o.d)] : 0;
			const u8 L = o.d >= 0 ? vivos & o.dest : 0;
			const bool efecto = o.op == O_SQ || o.op == O_ISW || o.op == O_PATEA;
			if(!efecto && !L && !(o.sd >= 0 && e.s[static_cast<size_t>(o.sd)])) return false;
			if(o.d >= 0) e.v[static_cast<size_t>(o.d)] &= static_cast<u8>(~o.dest);
			if(o.sd >= 0) e.s[static_cast<size_t>(o.sd)] = 0;
			auto s = [&](s16 r) { if(r > 0) e.s[static_cast<size_t>(r)] = 1; };
			s(o.sa);
			s(o.sb);
			if((o.op == O_FMAC || o.op == O_MM) && o.b > B_VEC) s(o.b == B_I ? static_cast<s16>(S_I) : static_cast<s16>(S_Q));
			Lecturas(o, L, [&](s16 r, u8 carriles) { if(r > 0) e.v[static_cast<size_t>(r)] |= carriles; });
			return true;
		}

		Vivo Recorre(Bloque& x, bool apunta)
		{
			Est e;
			e.v.assign(static_cast<size_t>(x.nV), 0);
			e.s.assign(static_cast<size_t>(x.nS), 0);
			Vivo sale;
			if(x.acaba || x.destino >= 0) sale = AlSalir();
			for(auto [d, s] : x.alSalir)
				if((sale.s >> d) & 1) sale.s = (sale.s & ~(1ull << d)) | 1ull << s;
			for(s32 h : x.sig) sale.Une(B[static_cast<size_t>(h)].entra);
			for(int i = 0; i < V_LIBRE; i++) e.v[static_cast<size_t>(i)] = sale.v[i];
			for(int i = 0; i < S_LIBRE; i++) e.s[static_cast<size_t>(i)] = (sale.s >> i) & 1;
			if(x.cond >= 0) e.s[static_cast<size_t>(x.cond)] = 1;
			if(x.destino >= 0) e.s[static_cast<size_t>(x.destino)] = 1;
			if(apunta)
			{
				x.vVivos.assign(x.ir.size(), 0);
				x.muerta.assign(x.ir.size(), false);
			}
			for(size_t i = x.ir.size(); i-- > 0;)
			{
				u8 vivos;
				const bool hace = Mira(x.ir[i], e, vivos);
				if(apunta)
				{
					x.vVivos[i] = vivos;
					x.muerta[i] = !hace;
				}
			}
			Vivo entra;
			for(int i = 1; i < V_LIBRE; i++) entra.v[i] = e.v[static_cast<size_t>(i)];
			for(int i = 1; i < S_LIBRE; i++)
				if(e.s[static_cast<size_t>(i)]) entra.s |= 1ull << i;
			return entra;
		}

		//Las sumas y productos no admiten infinitos y Play! recorta los operandos en cada uso. Un registro que se usa más
		//veces de las que se escribe (las matrices, dentro de un bucle) se recorta al escribirlo y se guarda aparte
		bool Recortes()
		{
			//Vida de las copias recortadas, como si todos los registros la tuvieran
			struct Rec { u32 v[4] = {}; };	//por carril, un bit por registro
			std::vector<Rec> entra(B.size());
			std::vector<double> usos(V_REC), escrituras(V_REC);
			auto recorre = [&](size_t k, bool cuenta) {
				const Bloque& x = B[k];
				Rec e;
				for(s32 h : x.sig)
					for(int c = 0; c < 4; c++) e.v[c] |= entra[static_cast<size_t>(h)].v[c];
				const double peso = std::pow(8.0, std::min(x.hondo, 5));
				for(size_t i = x.ir.size(); i-- > 0;)
				{
					if(x.muerta[i]) continue;
					const Ir& o = x.ir[i];
					if(o.d > 0 && o.d < V_REC)
					{
						bool viva = false;
						for(int c = 0; c < 4; c++)
							if(o.dest & (8 >> c)) { viva |= (e.v[c] >> (o.d & 31)) & 1; if(o.d < 32) e.v[c] &= ~(1u << o.d); }
						if(viva && o.d < 32 && cuenta) escrituras[static_cast<size_t>(o.d)] += peso;
					}
					if(o.op != O_FMAC) continue;
					const u8 L = x.vVivos[i] & o.dest;
					auto usa = [&](s16 v, u8 carriles) {
						if(v <= 0 || v >= 32) return;
						for(int c = 0; c < 4; c++)
							if(carriles & (8 >> c)) e.v[c] |= 1u << v;
						if(cuenta) usos[static_cast<size_t>(v)] += peso;
					};
					if(o.ra) usa(o.a, L);
					if(o.rb && o.b <= B_VEC) usa(o.bb, o.b == B_VEC ? L : Carril(o.b));
				}
				return e;
			};
			for(bool cambia = true; cambia;)
			{
				cambia = false;
				for(size_t k = B.size(); k-- > 0;)
				{
					const Rec e = recorre(k, false);
					for(int c = 0; c < 4; c++)
						if(e.v[c] & ~entra[k].v[c]) { entra[k].v[c] |= e.v[c]; cambia = true; }
				}
			}
			for(size_t k = 0; k < B.size(); k++) recorre(k, true);
			u32 si = 0;
			for(u32 v = 1; v < 32; v++)
			{
				//Al entrar en el programa también hay que recortarlo
				for(int c = 0; c < 4; c++)
					if((entra[0].v[c] >> v) & 1) { escrituras[v] += 1; break; }
				if(escrituras[v] < usos[v]) si |= 1u << v;
			}
			if(!si) return false;
			for(auto& x : B)
			{
				std::vector<Ir> ir;
				ir.reserve(x.ir.size() + 16);
				for(size_t i = 0; i < x.ir.size(); i++)
				{
					if(x.muerta[i]) continue;
					Ir o = x.ir[i];
					if(o.op == O_FMAC)
					{
						if(o.ra && o.a > 0 && o.a < 32 && (si >> o.a) & 1) { o.a = static_cast<s16>(o.a + V_REC - 1); o.ra = false; }
						if(o.rb && o.b <= B_VEC && o.bb > 0 && o.bb < 32 && (si >> o.bb) & 1) { o.bb = static_cast<s16>(o.bb + V_REC - 1); o.rb = false; }
					}
					ir.push_back(o);
					if(o.d <= 0 || o.d >= 32 || !((si >> o.d) & 1)) continue;
					Ir n{O_RECORTA};
					n.d = static_cast<s16>(o.d + V_REC - 1);
					n.dest = o.dest;
					n.a = o.d;
					//Lo que ya no puede ser infinito, sin recortar
					if(o.op == O_ITOF || o.op == O_CERO) n.op = O_MUEVE;
					if(o.op == O_MUEVE && o.a > 0 && o.a < 32 && (si >> o.a) & 1) { n.op = O_MUEVE; n.a = static_cast<s16>(o.a + V_REC - 1); }
					if(o.op == O_MUEVE && o.a == 0) n.op = O_MUEVE;
					ir.push_back(n);
				}
				x.ir = std::move(ir);
			}
			recortados = si;
			return true;
		}
		u32 recortados = 0;

		//La consola redondea hacia cero y aquí se redondea al más cercano: casi siempre es el último bit, pero los juegos
		//quitan los decimales de un número sumándole uno enorme (8.388.608) y volviéndolo a restar, y sin esto sale el entero
		//más cercano y no el de debajo. Un ángulo queda fuera de una vuelta y el seno y el coseno, en cualquier sitio: el humo
		//de Burnout 3 llenaba la pantalla (v0.138.0). Se marcan esas sumas: a las que se les quita después lo mismo, también
		//al otro lado de un salto, y las de una constante enorme que está en el propio microprograma
		struct Sabido { u8 sabe = 0; u32 v[4] = {}; };
		static void Aprende(const Ir& o, bool sabeI, u32 valorI, std::vector<Sabido>& cte)
		{
			Sabido& t = cte[static_cast<size_t>(o.d)];
			Sabido n = t;
			n.sabe &= static_cast<u8>(~o.dest);
			if(sabeI && o.a == 0 && o.b == B_I && (o.op == O_MM || (o.op == O_FMAC && o.clase == C_SUMA)))
			{
				//f0 es 0, 0, 0 y 1
				const bool neg = valorI >> 31;
				for(int c = 0; c < 3; c++)
				{
					if(!(o.dest & (8 >> c))) continue;
					n.v[c] = o.op == O_FMAC || (o.clase == C_MAX) != neg ? valorI : 0;
					n.sabe |= static_cast<u8>(8 >> c);
				}
			}
			else if(o.op == O_MUEVE && o.a >= 0)
			{
				const Sabido& de = cte[static_cast<size_t>(o.a)];
				for(int c = 0; c < 4; c++)
					if(o.dest & de.sabe & (8 >> c)) { n.v[c] = de.v[c]; n.sabe |= static_cast<u8>(8 >> c); }
			}
			t = n;
		}
		void Cortes()
		{
			//Los carriles en los que todo el microprograma escribe siempre la misma constante
			std::vector<Sabido> fija(V_LIBRE);
			u8 otra[V_LIBRE] = {};
			std::vector<Sabido> cte;
			for(auto& x : B)
			{
				cte.assign(static_cast<size_t>(std::max<s32>(x.nV, V_LIBRE)), Sabido());
				bool sabe = false;
				u32 valor = 0;
				for(auto& o : x.ir)
				{
					if(o.op == O_CTE && o.sd == S_I) { sabe = true; valor = o.imm; }
					if(o.d < 0) continue;
					Aprende(o, sabe, valor, cte);
					if(o.d >= V_LIBRE) continue;
					const Sabido& t = cte[static_cast<size_t>(o.d)];
					Sabido& g = fija[static_cast<size_t>(o.d)];
					for(int c = 0; c < 4; c++)
					{
						const u8 bit = static_cast<u8>(8 >> c);
						if(!(o.dest & bit)) continue;
						if(!(t.sabe & bit) || ((g.sabe & bit) && g.v[c] != t.v[c])) otra[o.d] |= bit;
						g.v[c] = t.v[c];
						g.sabe |= bit;
					}
				}
			}
			for(int r = 0; r < V_LIBRE; r++) fija[static_cast<size_t>(r)].sabe &= static_cast<u8>(~otra[r]);
			auto enorme = [](u32 v) { return (v & 0x7FFFFFFF) >= 0x4A800000 && (v & 0x7FFFFFFF) < 0x4F000000; };
			for(size_t n = 0; n < B.size(); n++)
			{
				Bloque& x = B[n];
				cte = fija;
				cte.resize(static_cast<size_t>(std::max<s32>(x.nV, V_LIBRE)));
				bool sabe = false;
				u32 valor = 0;
				for(size_t i = 0; i < x.ir.size(); i++)
				{
					Ir& o = x.ir[i];
					if(o.op == O_FMAC && (o.clase == C_SUMA || o.clase == C_RESTA) && o.b != B_Q && !(o.b <= B_VEC && o.bb <= 0))
					{
						if(o.b == B_I) o.corta = sabe && enorme(valor);
						else
							for(int c = 0; c < 4; c++)
							{
								const int k = o.b == B_VEC ? c : o.b;
								const Sabido& t = cte[static_cast<size_t>(o.bb)];
								if((o.dest & (8 >> c)) && (t.sabe & (8 >> k)) && enorme(t.v[k])) o.corta = true;
							}
						if(!o.corta)
						{
							const s16 donde[4] = {o.d, -1, -1, -1};
							o.corta = SeDeshace(o, static_cast<s32>(n), i + 1, donde, 40, 0);
						}
					}
					if(o.op == O_CTE && o.sd == S_I) { sabe = true; valor = o.imm; }
					if(o.d >= 0) Aprende(o, sabe, valor, cte);
				}
			}
		}
		//Si a lo que da esta suma (que está en «sitios») se le quita después lo mismo que se le ha sumado
		bool SeDeshace(const Ir& p, s32 bloque, size_t desde, const s16* sitios, int quedan, int prof) const
		{
			const Bloque& x = B[static_cast<size_t>(bloque)];
			s16 donde[4] = {sitios[0], sitios[1], sitios[2], sitios[3]};
			const u8 k = p.b == B_VEC ? p.dest : p.b < 4 ? Carril(p.b) : 0;
			auto es = [&](s16 v) { return v >= 0 && (v == donde[0] || v == donde[1] || v == donde[2] || v == donde[3]); };
			for(size_t j = desde; j < x.ir.size(); j++)
			{
				if(!quedan--) return false;
				const Ir& o = x.ir[j];
				if(o.op == O_FMAC && o.b == p.b && o.bb == p.bb && (o.dest & p.dest))
				{
					if(p.clase == C_SUMA ? (o.clase == C_RESTA && es(o.a)) || (o.clase == C_MRESTA && es(o.ac)) : (o.clase == C_SUMA && es(o.a)) || (o.clase == C_MSUMA && es(o.ac))) return true;
				}
				if(p.b == B_I && o.op == O_CTE && o.sd == S_I) return false;
				if(o.d < 0) continue;
				if(p.b != B_I && o.d == p.bb && (o.dest & k)) return false;
				const bool copia = o.op == O_MUEVE && es(o.a);
				for(s16& s : donde)
					if(s == o.d && (o.dest & p.dest)) s = -1;
				if(copia)
					for(s16& s : donde)
						if(s < 0) { s = o.d; break; }
				if(donde[0] < 0 && donde[1] < 0 && donde[2] < 0 && donde[3] < 0) return false;
			}
			//Lo que se ha sumado sigue, si acaso, en un registro de los de verdad
			if(prof == 3 || (p.b <= B_VEC && p.bb >= V_LIBRE)) return false;
			bool hay = false;
			for(s16& s : donde) { if(s >= V_LIBRE) s = -1; hay |= s >= 0; }
			if(!hay) return false;
			for(const s32 h : {x.si, x.no})
				if(h >= 0 && SeDeshace(p, h, 0, donde, quedan, prof + 1)) return true;
			return false;
		}

		//Un registro que se escribe a trozos (las sumas en horizontal, las cargas de xy) no se junta en cada escritura: cada
		//trozo se queda donde se calcula, y solo se juntan los que alguien lee a la vez (v0.138.0)
		void Carriles(Bloque& x)
		{
			bool hay = false;
			for(size_t i = 0; i < x.ir.size() && !hay; i++)
				hay = !x.muerta[i] && x.ir[i].d > 0 && x.ir[i].d < V_LIBRE && (x.vVivos[i] & ~x.ir[i].dest & 0xF);
			if(!hay) return;
			Vivo sale;
			if(x.acaba || x.destino >= 0) sale = AlSalir();
			for(s32 h : x.sig) sale.Une(B[static_cast<size_t>(h)].entra);
			struct Sitio { s16 c[4]; };
			std::vector<Sitio> donde(V_LIBRE);
			for(s16 r = 0; r < V_LIBRE; r++) donde[static_cast<size_t>(r)] = {{r, r, r, r}};
			std::vector<Ir> ir;
			ir.reserve(x.ir.size() + 16);
			//Un registro con todos los carriles de L; si están en varios, se juntan
			auto junto = [&](s16 r, u8 L) -> s16 {
				auto& s = donde[static_cast<size_t>(r)];
				s16 t = -1;
				u8 deT = 0;
				for(int i = 0; i < 4; i++)
					if(L & (8 >> i))
					{
						if(t < 0) t = s.c[i];
						if(s.c[i] == t) deT |= static_cast<u8>(8 >> i);
					}
				while(deT != L)
				{
					s16 u = -1;
					u8 deU = 0;
					for(int i = 0; i < 4; i++)
						if(L & ~deT & (8 >> i))
						{
							if(u < 0) u = s.c[i];
							if(s.c[i] == u) deU |= static_cast<u8>(8 >> i);
						}
					Ir o{O_JUNTA};
					o.d = static_cast<s16>(x.nV++);
					o.dest = deT | deU;
					o.a = t;
					o.n = deT;
					o.bb = u;
					ir.push_back(o);
					deT |= deU;
					t = o.d;
					for(int i = 0; i < 4; i++)
						if(deT & (8 >> i)) s.c[i] = t;
				}
				return t;
			};
			for(size_t i = 0; i < x.ir.size(); i++)
			{
				if(x.muerta[i]) continue;
				Ir o = x.ir[i];
				const u8 vivos = o.d >= 0 ? x.vVivos[i] : 0, L = vivos & o.dest;
				Lecturas(o, L, [&](s16& r, u8 carriles) { if(r > 0 && r < V_LIBRE && (carriles & 0xF)) r = junto(r, carriles & 0xF); });
				if(o.d > 0 && o.d < V_LIBRE)
				{
					auto& s = donde[static_cast<size_t>(o.d)];
					if(vivos & ~o.dest & 0xF)
					{
						const s16 t = static_cast<s16>(x.nV++);
						for(int c = 0; c < 4; c++)
							if(o.dest & (8 >> c)) s.c[c] = t;
						o.d = t;
					}
					else s = {{o.d, o.d, o.d, o.d}};
				}
				ir.push_back(o);
			}
			for(s16 r = 1; r < V_LIBRE; r++)
			{
				if(!sale.v[r]) continue;
				const s16 t = junto(r, sale.v[r]);
				if(t == r) continue;
				Ir o{O_MUEVE};
				o.d = r;
				o.dest = sale.v[r];
				o.a = t;
				ir.push_back(o);
			}
			x.ir = std::move(ir);
			Recorre(x, true);
		}

		void Vida()
		{
			for(auto& x : B) x.entra = Vivo();
			for(bool cambia = true; cambia;)
			{
				cambia = false;
				for(size_t i = B.size(); i-- > 0;) cambia |= B[i].entra.Une(Recorre(B[i], false));
			}
			for(auto& x : B) Recorre(x, true);
		}
		void Resumen()
		{
			leeMac = (B[0].entra.s >> S_M0) & 1 && !g_leeMacEntrada;
			for(auto& x : B)
				for(size_t i = 0; i < x.ir.size(); i++)
				{
					if(x.muerta[i]) continue;
					const s16 d = x.ir[i].sd;
					if(d == S_C0) escribeClip = true;
					if(d == S_M0) escribeMac = true;
					if(d >= 0 && d < S_LIBRE) escritosS |= 1ull << d;
					if(x.ir[i].d >= 0 && x.ir[i].d < V_REC) escritosV |= 1ull << x.ir[i].d;
				}
			for(auto& x : B)
				for(auto [d, s] : x.alSalir)
				{
					escritosS |= 1ull << d;
					if(d == S_C0) escribeClip = true;
					if(d == S_M0 && g_leeMacEntrada) escribeMac = true;
				}
		}
		u64 escritosV = 0, escritosS = 0;

		//---- Lo que solo hace falta al acabar ----
		//Un registro que ya nadie va a leer en el programa, pero que tiene que quedar en la consola, se guarda en cuanto se
		//sabe y deja de ocupar sitio: si no, cada vuelta de un bucle lo saca y lo mete en la pila (v0.138.0).
		//`usa` dice qué registros están en su variable al entrar en cada bloque; los demás que se han escrito están ya en
		//la memoria de la consola. Al acabar el bloque se guardan los de `guarda`, y al ir a otro, los que allí no se usan.
		//Con los enteros (VI1 a VI15), lo mismo.
		static constexpr u64 ENTEROS = 0xFFFE;
		static constexpr int MUCHOS = 20;	//vectores a la vez, contando las constantes de siempre, con los que ya falta sitio
		s32 Llega(s32 a, s32 cual) const
		{
			for(;;)
			{
				const auto& x = B[static_cast<size_t>(a)];
				if(!x.mesa.empty()) { a = x.mesa[static_cast<size_t>(std::max(cual, 0))]; cual = -1; continue; }
				if(x.deMesa && x.ir.empty() && !x.ciclos && x.no >= 0 && x.noMesa >= 0) { cual = x.noMesa; a = x.no; continue; }
				return a;
			}
		}
		void Entradas(s32 m, std::vector<s32>& e) const
		{
			for(size_t i = 0; i < B[static_cast<size_t>(m)].mesa.size(); i++) e.push_back(Llega(m, static_cast<s32>(i)));
		}
		//Los vectores que hacen falta al entrar en x. Con apunta, deja en x.guarda y x.sigue lo de su final
		void Atras(Bloque& x, u8 (&entra)[V_REC], u64& entraS, bool apunta)
		{
			u8 e[V_REC] = {}, fin[V_REC] = {};
			u64 es = 0, finS = 0, tocaS = 0;
			for(s32 h : x.sig)
			{
				for(int v = 1; v < V_REC; v++)
				{
					e[v] |= B[static_cast<size_t>(h)].usa.v[v];
					fin[v] |= B[static_cast<size_t>(h)].entra.v[v];
				}
				es |= B[static_cast<size_t>(h)].usa.s & ENTEROS;
				finS |= B[static_cast<size_t>(h)].entra.s & ENTEROS;
			}
			if(x.acaba || x.destino >= 0)
			{
				for(int v = 1; v < V_REC; v++) fin[v] = 0xF;
				finS = ENTEROS;
			}
			u64 toca = 0, guarda = 0, sigue = 0;
			auto entero = [](s16 q) -> u64 { return q > 0 && q < 16 ? 1ull << q : 0; };
			const u64 alFinal = entero(x.cond) | entero(x.destino);
			//Lo que está en su variable al entrar también, aunque aquí no se toque (los de una mesa y los de un bucle)
			tocaS = alFinal | x.usa.s;
			for(int v = 1; v < V_REC; v++)
				if(x.usa.v[v]) toca |= 1ull << v;
			for(size_t i = 0; i < x.ir.size(); i++)
			{
				if(x.muerta[i]) continue;
				const Ir& o = x.ir[i];
				if(o.d > 0 && o.d < V_REC) toca |= 1ull << o.d;
				tocaS |= entero(o.sd) | entero(o.sa) | entero(o.sb);
				Lecturas(o, o.d >= 0 ? x.vVivos[i] & o.dest : 0, [&](s16 q, u8 l) { if(q > 0 && q < V_REC && (l & 0xF)) toca |= 1ull << q; });
			}
			for(int v = 1; v < V_REC; v++)
			{
				if(e[v]) { e[v] |= fin[v]; sigue |= 1ull << v; }
				else if((toca & escritosV) >> v & 1 && fin[v]) { e[v] = fin[v]; guarda |= 1ull << v; }
			}
			const u64 guardaS = tocaS & escritosS & finS & ~es;
			if(apunta) { x.guarda = guarda; x.sigue = sigue; x.guardaS = guardaS; x.sigueS = es; }
			es |= guardaS | alFinal;
			for(size_t i = x.ir.size(); i-- > 0;)
			{
				if(x.muerta[i]) continue;
				const Ir& o = x.ir[i];
				if(o.d > 0 && o.d < V_REC) e[o.d] &= static_cast<u8>(~o.dest);
				es = (es & ~entero(o.sd)) | entero(o.sa) | entero(o.sb);
				Lecturas(o, o.d >= 0 ? x.vVivos[i] & o.dest : 0, [&](s16 q, u8 l) { if(q > 0 && q < V_REC) e[q] |= l & 0xF; });
			}
			memcpy(entra, e, sizeof(entra));
			entraS = es;
		}
		//Devuelve si merece la pena: que en algún bucle falte sitio y sobre algo de lo que está
		bool Guardados()
		{
			for(auto& x : B) x.usa = Vivo();
			//En los bucles de dentro que no van justos de sitio, lo que se escribe se queda en su variable hasta salir
			std::vector<std::vector<s32>> antes(B.size());
			for(size_t i = 0; i < B.size(); i++)
				for(s32 h : B[i].sig) antes[static_cast<size_t>(h)].push_back(static_cast<s32>(i));
			std::vector<u64> queda(B.size()), quedaS(B.size());
			for(size_t k = 0; k < B.size(); k++)
			{
				if(!B[k].cabecera || !B[k].mesa.empty()) continue;
				std::vector<bool> d(B.size());
				std::vector<s32> p;
				d[k] = true;
				for(s32 a : antes[k])
					if(B[static_cast<size_t>(a)].orden >= B[k].orden) p.push_back(a);
				bool dentro = false;
				u64 escribe = 0, escribeS = 0;
				while(!p.empty())
				{
					const s32 a = p.back();
					p.pop_back();
					if(d[static_cast<size_t>(a)]) continue;
					d[static_cast<size_t>(a)] = true;
					for(s32 b : antes[static_cast<size_t>(a)]) p.push_back(b);
				}
				for(size_t i = 0; i < B.size(); i++)
				{
					if(!d[i]) continue;
					dentro |= i != k && B[i].cabecera;
					for(size_t j = 0; j < B[i].ir.size(); j++)
					{
						if(B[i].muerta[j]) continue;
						if(B[i].ir[j].d > 0 && B[i].ir[j].d < V_REC) escribe |= 1ull << B[i].ir[j].d;
						if(B[i].ir[j].sd > 0 && B[i].ir[j].sd < 16) escribeS |= 1ull << B[i].ir[j].sd;
					}
				}
				if(!dentro) { queda[k] = escribe; quedaS[k] = escribeS; }
			}
			for(int vez = 0; vez < 2; vez++)
			{
				for(bool cambia = true; cambia;)
				{
					cambia = false;
					for(size_t i = B.size(); i-- > 0;)
					{
						Bloque& x = B[i];
						if(!x.mesa.empty())
						{
							//Desde una mesa se puede salir sin saber a cuál iba: todas sus entradas, con lo mismo
							std::vector<s32> e;
							Entradas(static_cast<s32>(i), e);
							for(int v = 1; v < V_REC; v++)
							{
								u8 u = 0;
								for(s32 h : e) u |= B[static_cast<size_t>(h)].usa.v[v];
								if(!u) continue;
								for(s32 h : e)
								{
									const u8 y = B[static_cast<size_t>(h)].usa.v[v] | (B[static_cast<size_t>(h)].entra.v[v] ? B[static_cast<size_t>(h)].entra.v[v] : 0xF);
									cambia |= y != B[static_cast<size_t>(h)].usa.v[v];
									B[static_cast<size_t>(h)].usa.v[v] = y;
								}
							}
							u64 u = 0;
							for(s32 h : e) u |= B[static_cast<size_t>(h)].usa.s;
							for(s32 h : e)
							{
								cambia |= (u & ~B[static_cast<size_t>(h)].usa.s) != 0;
								B[static_cast<size_t>(h)].usa.s |= u;
							}
							continue;
						}
						u8 e[V_REC];
						u64 es;
						Atras(x, e, es, false);
						if(vez) es |= quedaS[i] & x.entra.s;
						cambia |= (es & ~x.usa.s) != 0;
						x.usa.s |= es;
						for(int v = 1; v < V_REC; v++)
						{
							u8 y = x.usa.v[v] | e[v];
							if(vez && (queda[i] >> v) & 1) y |= x.entra.v[v];
							cambia |= y != x.usa.v[v];
							x.usa.v[v] = y;
						}
					}
				}
				if(vez) break;
				bool hay = false, falta = false;
				for(size_t k = 0; k < B.size(); k++)
				{
					int n = 0, sobran = 0;
					for(int v = 1; v < V_LIBRE; v++)
					{
						const bool usado = v < V_REC ? B[k].usa.v[v] != 0 : B[k].entra.v[v] != 0;
						n += usado;
						sobran += !usado && v < V_REC && (escritosV >> v & 1) && B[k].entra.v[v];
					}
					falta |= B[k].cabecera && B[k].mesa.empty() && sobran && n + sobran > MUCHOS;
					if(n > MUCHOS) queda[k] = 0;
					hay |= (queda[k] | quedaS[k]) != 0;
				}
				if(!falta) return false;
				if(!hay) break;
			}
			for(auto& x : B)
			{
				u8 e[V_REC];
				u64 es;
				if(x.mesa.empty()) Atras(x, e, es, true);
			}
			return true;
		}
		//Los registros de la consola: desde un parámetro con el principio de su estado, una instrucción cada uno; con la
		//dirección entera, tres
		u32 Estado(u32 dir)
		{
			if(g_direcciones) { c.Lee(L_EST); return dir - static_cast<u32>(reinterpret_cast<uintptr_t>(&g_ctx->m_State)); }
			c.I(Codigo::Alta(dir));
			return Codigo::Baja(dir);
		}
		void GuardaV(int v) { guardados++; const u32 d = Estado(DirV(static_cast<s16>(v))); c.Lee(LocalV(static_cast<s16>(v))); c.MV(V_store, d); }
		void GuardaS(s16 r) { guardados++; const u32 d = Estado(DirS(r)); c.Lee(LocalS(r)); c.M(EsF32(r) ? W_EF32 : W_E32, d); }
		//Los que están en su variable al final de x y en a ya no se usan
		void GuardaAlIr(const Bloque& x, s32 a, s32 cual)
		{
			if(!entrada) return;
			const Bloque& y = B[static_cast<size_t>(Llega(a, cual))];
			for(int v = 1; v < V_REC; v++)
				if((x.sigue & escritosV) >> v & 1 && !y.usa.v[v] && y.entra.v[v]) GuardaV(v);
			for(s16 r = 1; r < 16; r++)
				if((x.sigueS & escritosS & ~y.usa.s & y.entra.s) >> r & 1) GuardaS(r);
		}
		//Al salir del programa
		void GuardaAlSalir(u64 estan, u64 enteros)
		{
			if(!entrada) return;
			for(int v = 1; v < V_REC; v++)
				if((estan & escritosV) >> v & 1) GuardaV(v);
			for(s16 r = 1; r < 16; r++)
				if((enteros & escritosS) >> r & 1) GuardaS(r);
		}
		//Los que están en su variable en la cabecera de un bucle
		std::pair<u64, u64> EnCabecera(s32 k) const
		{
			const Bloque& x = B[static_cast<size_t>(k)];
			std::vector<s32> e;
			if(x.mesa.empty()) e.push_back(k);
			else Entradas(k, e);
			u64 m = 0, enteros = 0;
			for(s32 h : e)
			{
				for(int v = 1; v < V_REC; v++)
					if(B[static_cast<size_t>(h)].usa.v[v]) m |= 1ull << v;
				enteros |= B[static_cast<size_t>(h)].usa.s;
			}
			return {m, enteros};
		}

		//---- Árbol de dominadores ----

		std::vector<s32> porOrden;

		//WebAssembly solo tiene bucles con una entrada. A los que tienen varias se les pone delante una mesa, que
		//reparte según por dónde se entre
		void UnaEntrada(std::vector<s32> nodos)
		{
			std::vector<s32> num(B.size(), -2), bajo(B.size()), pila;	//-2, fuera de aquí; -1, sin ver
			std::vector<bool> enPila(B.size());
			for(s32 k : nodos) num[static_cast<size_t>(k)] = -1;
			std::vector<std::vector<s32>> grupos;
			s32 cuenta = 0;
			struct Paso { s32 k; size_t i; };
			for(s32 raiz : nodos)
			{
				if(num[static_cast<size_t>(raiz)] != -1) continue;
				std::vector<Paso> pasos = {{raiz, 0}};
				while(!pasos.empty())
				{
					const s32 k = pasos.back().k;
					const auto K = static_cast<size_t>(k);
					if(pasos.back().i == 0)
					{
						num[K] = bajo[K] = cuenta++;
						pila.push_back(k);
						enPila[K] = true;
					}
					const auto s = Siguientes(k);
					if(pasos.back().i < s.size())
					{
						const s32 h = s[pasos.back().i++];
						const auto H = static_cast<size_t>(h);
						if(num[H] == -1) pasos.push_back({h, 0});
						else if(num[H] >= 0 && enPila[H]) bajo[K] = std::min(bajo[K], num[H]);
						continue;
					}
					pasos.pop_back();
					if(!pasos.empty()) bajo[static_cast<size_t>(pasos.back().k)] = std::min(bajo[static_cast<size_t>(pasos.back().k)], bajo[K]);
					if(bajo[K] != num[K]) continue;
					std::vector<s32> g;
					for(;;)
					{
						const s32 x = pila.back();
						pila.pop_back();
						enPila[static_cast<size_t>(x)] = false;
						g.push_back(x);
						if(x == k) break;
					}
					bool bucle = g.size() > 1;
					for(s32 h : Siguientes(k)) bucle |= h == k;
					if(bucle) grupos.push_back(g);
				}
			}
			for(auto& g : grupos)
			{
				std::vector<bool> dentro(B.size());
				for(s32 k : g) dentro[static_cast<size_t>(k)] = true;
				std::vector<s32> entradas;
				if(dentro[0]) entradas.push_back(0);
				for(size_t k = 0; k < B.size(); k++)
				{
					if(dentro[k]) continue;
					for(s32 h : Siguientes(static_cast<s32>(k)))
						if(dentro[static_cast<size_t>(h)] && std::find(entradas.begin(), entradas.end(), h) == entradas.end()) entradas.push_back(h);
				}
				if(entradas.empty()) continue;
				s32 cabeza = entradas[0];
				if(entradas.size() > 1)
				{
					cabeza = static_cast<s32>(B.size());
					const size_t antes = B.size();
					B.emplace_back();
					B.back().k.pc = B[static_cast<size_t>(entradas[0])].k.pc;
					B.back().mesa = entradas;
					for(size_t k = 0; k < antes; k++)
						for(size_t e = 0; e < entradas.size(); e++)
						{
							if(B[k].si == entradas[e]) { B[k].si = cabeza; B[k].siMesa = static_cast<s32>(e); }
							if(B[k].no == entradas[e]) { B[k].no = cabeza; B[k].noMesa = static_cast<s32>(e); }
							for(auto& d : B[k].destinos)
								if(d.k == entradas[e]) { d.k = cabeza; d.mesa = static_cast<s32>(e); }
							//Una mesa de un bucle de fuera: va a esta por un bloque vacío
							for(size_t m = 0; m < B[k].mesa.size(); m++)
							{
								if(B[k].mesa[m] != entradas[e]) continue;
								const s32 puente = static_cast<s32>(B.size());
								B.emplace_back();
								B.back().k.pc = B[static_cast<size_t>(entradas[e])].k.pc;
								B.back().no = cabeza;
								B.back().noMesa = static_cast<s32>(e);
								B.back().deMesa = true;
								B[k].mesa[m] = puente;
							}
						}
					for(s32 h : entradas) B[static_cast<size_t>(h)].deMesa = true;
				}
				//Dentro, sin la vuelta a la cabeza
				std::vector<s32> resto;
				for(s32 k : g)
					if(k != cabeza) resto.push_back(k);
				if(!resto.empty()) UnaEntrada(resto);
			}
		}
		std::vector<s32> Siguientes(s32 k) const
		{
			const auto& x = B[static_cast<size_t>(k)];
			std::vector<s32> s;
			if(x.si >= 0) s.push_back(x.si);
			if(x.no >= 0) s.push_back(x.no);
			for(s32 h : x.mesa) s.push_back(h);
			for(auto& d : x.destinos) s.push_back(d.k);
			return s;
		}

		bool Ordena()
		{
			if(Ordena1()) return true;
			std::vector<s32> todos(B.size());
			for(size_t i = 0; i < todos.size(); i++) todos[i] = static_cast<s32>(i);
			UnaEntrada(todos);
			for(auto& x : B)
			{
				x.orden = x.idom = -1;
				x.entradas = 0;
				x.cabecera = false;
				x.hijos.clear();
			}
			if(Ordena1()) return true;
			porQueNo = "bucle con varias entradas";
			return false;
		}
		bool Ordena1()
		{
			std::vector<std::pair<s32, int>> pila;
			std::vector<u8> visto(B.size());
			std::vector<s32> post;
			pila.push_back({0, 0});
			visto[0] = 1;
			while(!pila.empty())
			{
				auto& [k, i] = pila.back();
				//El que cae, el último, para que en el orden vaya delante
				const auto s = Siguientes(k);
				const s32 h = static_cast<size_t>(i) < s.size() ? s[static_cast<size_t>(i)] : -1;
				if(h < 0)
				{
					post.push_back(k);
					pila.pop_back();
					continue;
				}
				i++;
				if(!visto[static_cast<size_t>(h)])
				{
					visto[static_cast<size_t>(h)] = 1;
					pila.push_back({h, 0});
				}
			}
			porOrden.assign(post.rbegin(), post.rend());
			for(size_t i = 0; i < porOrden.size(); i++) B[static_cast<size_t>(porOrden[i])].orden = static_cast<s32>(i);
			std::vector<std::vector<s32>> antes(B.size());
			for(s32 k : porOrden)
				for(s32 h : Siguientes(k)) antes[static_cast<size_t>(h)].push_back(k);
			auto O = [&](s32 k) { return B[static_cast<size_t>(k)].orden; };
			B[0].idom = 0;
			for(bool cambia = true; cambia;)
			{
				cambia = false;
				for(s32 k : porOrden)
				{
					if(k == 0) continue;
					s32 d = -1;
					for(s32 p : antes[static_cast<size_t>(k)])
					{
						if(B[static_cast<size_t>(p)].idom < 0) continue;
						if(d < 0) { d = p; continue; }
						s32 x = p, y = d;
						while(x != y)
						{
							while(O(x) > O(y)) x = B[static_cast<size_t>(x)].idom;
							while(O(y) > O(x)) y = B[static_cast<size_t>(y)].idom;
						}
						d = x;
					}
					if(d != B[static_cast<size_t>(k)].idom)
					{
						B[static_cast<size_t>(k)].idom = d;
						cambia = true;
					}
				}
			}
			for(s32 k : porOrden)
			{
				if(k) B[static_cast<size_t>(B[static_cast<size_t>(k)].idom)].hijos.push_back(k);
				for(s32 p : antes[static_cast<size_t>(k)])
				{
					if(O(p) < O(k)) { B[static_cast<size_t>(k)].entradas++; continue; }
					//Hacia atrás: la cabecera tiene que dominar
					s32 x = p;
					while(x != k && x != 0) x = B[static_cast<size_t>(x)].idom;
					if(x != k) return false;
					B[static_cast<size_t>(k)].cabecera = true;
				}
			}
			//Cuántos bucles hay alrededor de cada bloque
			std::vector<s32> ultimo(B.size(), -1);
			for(s32 k : porOrden)
			{
				if(!B[static_cast<size_t>(k)].cabecera) continue;
				std::vector<s32> pendientes;
				ultimo[static_cast<size_t>(k)] = k;
				B[static_cast<size_t>(k)].hondo++;
				for(s32 p : antes[static_cast<size_t>(k)])
					if(O(p) >= O(k)) pendientes.push_back(p);
				while(!pendientes.empty())
				{
					const s32 x = pendientes.back();
					pendientes.pop_back();
					if(ultimo[static_cast<size_t>(x)] == k) continue;
					ultimo[static_cast<size_t>(x)] = k;
					B[static_cast<size_t>(x)].hondo++;
					for(s32 p : antes[static_cast<size_t>(x)]) pendientes.push_back(p);
				}
			}
			return true;
		}

#ifdef PUCHI_EE_COMPARA
	public:
		//Banco: qué registros cambian en cada bucle y están vivos en su cabecera
		void MuestraBucles()
		{
			std::vector<std::vector<s32>> antes(B.size());
			for(size_t i = 0; i < B.size(); i++) for(s32 h : Siguientes(static_cast<s32>(i))) antes[static_cast<size_t>(h)].push_back(static_cast<s32>(i));
			for(size_t k = 0; k < B.size(); k++)
			{
				if(!B[k].cabecera) continue;
				std::vector<bool> d(B.size());
				std::vector<s32> p;
				d[k] = true;
				for(s32 a : antes[k]) if(B[static_cast<size_t>(a)].orden >= B[k].orden) p.push_back(a);
				while(!p.empty()) { const s32 x = p.back(); p.pop_back(); if(d[static_cast<size_t>(x)]) continue; d[static_cast<size_t>(x)] = true; for(s32 a : antes[static_cast<size_t>(x)]) p.push_back(a); }
				std::string t; int fijos = 0, cambian = 0, reales = 0, n = 0;
				for(size_t i = 0; i < B.size(); i++) n += d[i];
				for(s16 v = 1; v < V_LIBRE; v++)
				{
					if(!B[k].entra.v[v]) continue;
					int e = 0, l = 0;
					for(size_t i = 0; i < B.size(); i++)
						if(d[i])
							for(size_t j = 0; j < B[i].ir.size(); j++)
							{
								if(B[i].muerta[j]) continue;
								if(B[i].ir[j].d == v) e++;
								Lecturas(B[i].ir[j], B[i].ir[j].d >= 0 ? B[i].vVivos[j] & B[i].ir[j].dest : 0, [&](s16 r, u8 c) { if(r == v && c) l++; });
							}
					if(e) { cambian++; reales += B[k].usa.v[v] != 0; t += (B[k].usa.v[v] ? " " : " -") + (v < 32 ? "vf" + std::to_string(v) : v == 32 ? "acu" : "rec" + std::to_string(v - 32)) + ":" + std::to_string(e) + "e" + std::to_string(l) + "l"; } else fijos++;
				}
				printf("    bucle %x (hondo %d, %d bloques): %d vectores que no cambian, %d que sí (%d que se leen):%s\n", B[k].k.pc, B[k].hondo, n, fijos, cambian, reales, t.c_str());
			}
		}
	private:
#endif

		//---- WebAssembly ----

		Codigo c;
		std::vector<std::pair<char, s32>> etiquetas;	//'B' bucle, 'M' mezcla, 'S' salida, 'I' condición
		enum : u32 { L_TOP = 0, L_ITOP = 1, L_MEM = 2, L_EST = 3, L_SIG = 4, L_CUENTA = 5, L_MESA = 6, L_S = 7, MAX_CTES = 100 };
		u32 nS = 0, nV = 0;
		u32 LocalS(s16 s) const { return s >= S_Q && s <= S_PH ? L_S + nS + static_cast<u32>(s - S_Q) : L_S + static_cast<u32>(s); }
		u32 LocalV(s16 v) const { return L_S + nS + 4 + static_cast<u32>(v); }
		u32 LocalLargo() const { return L_S + nS + 4 + nV + 3; }
		//Al final (v0.163.0): delante, con su sitio reservado, casi todas las demás variables pasaban de la 127 y cada uso
		//ocupaba un byte más, con lo que los programas grandes no cabían en el nivel rápido de Safari
		u32 LocalCte(size_t i) const { return LocalLargo() + 1 + static_cast<u32>(i); }

		bool sabeI = false;
		u32 valorI = 0;

		static u32 DirV(s16 v) { return static_cast<u32>(reinterpret_cast<uintptr_t>(v == V_ACU ? &g_ctx->m_State.nCOP2A : &g_ctx->m_State.nCOP2[v])); }
		static u32 DirS(s16 s)
		{
			auto& e = g_ctx->m_State;
			const u32* p = s < 16 ? &e.nCOP2VI[s] : s == S_I ? &e.nCOP2I : s == S_R ? &e.nCOP2R : s == S_M0 ? &e.nCOP2MF : s == S_C0 ? &e.nCOP2CF : s == S_Q ? &e.nCOP2Q : s == S_P ? &e.nCOP2P : nullptr;
			return static_cast<u32>(reinterpret_cast<uintptr_t>(p));
		}

		void Br(char tipo, s32 id)
		{
			for(size_t i = etiquetas.size(); i-- > 0;)
				if(etiquetas[i].first == tipo && etiquetas[i].second == id)
				{
					c.O(W_BR, static_cast<u32>(etiquetas.size() - 1 - i));
					return;
				}
			c.O(W_INALCANZABLE);
		}

		void LeeS(s16 s)
		{
			if(s == 0) c.I(0);
			else if(s == S_I && sabeI) c.I(valorI);
			else c.Lee(LocalS(s));
		}
		void LeeV(s16 v)
		{
			if(v == 0) Constante2(0, 0x3F80000000000000ull);
			else c.Lee(LocalV(v));
		}
		//Las constantes vectoriales van en variables locales: cada una ocupa 18 bytes, y Safari deja en su nivel lento
		//las funciones de más de 100.000
		std::vector<std::pair<u64, u64>> constantes;
		void Constante2(u64 lo, u64 hi)
		{
			size_t i = 0;
			while(i < constantes.size() && constantes[i] != std::make_pair(lo, hi)) i++;
			if(i == constantes.size())
			{
				if(i == MAX_CTES) { c.Vector(lo, hi); return; }
				constantes.push_back({lo, hi});
			}
			c.Lee(LocalCte(i));
		}
		void Splat(u32 x) { const u64 y = x | (static_cast<u64>(x) << 32); Constante2(y, y); }
		static u32 Recorta(u32 x)
		{
			x = static_cast<u32>(std::min(static_cast<s32>(x), 0x7F7FFFFF));
			return std::min(x, 0xFF7FFFFFu);
		}
		//Los carriles de L de lo que hay en la pila, sin infinitos. Lo que ya se sabe que no puede salir no se mira (v0.138.0)
		void Recorte(Limite l = {}, u8 L = 0xF)
		{
			if(g_prueba & 1) return;
			if(~l.mas & L)
			{
				Splat(0x7F7FFFFF);
				c.V(V_i32x4_min_s);
			}
			if(~l.menos & L)
			{
				Splat(0xFF7FFFFF);
				c.V(V_i32x4_min_u);
			}
		}
		std::vector<Limite> limites;	//de cada registro, en el bloque que se escribe
		Limite nuevo;		//de lo que se va a guardar
		Limite De(s16 v) const { return v == 0 || (g_limites && v >= V_REC && v < V_LIBRE) ? Limite{0xF, 0xF} : v < 0 || !g_limites ? Limite() : limites[static_cast<size_t>(v)]; }
		//Los de un carril repetido
		static Limite Repite(Limite l, u8 n) { return {static_cast<u8>(l.mas & Carril(n) ? 0xF : 0), static_cast<u8>(l.menos & Carril(n) ? 0xF : 0)}; }
		//El segundo operando. Si se sabe cuánto vale, lo devuelve
		bool Constante(const Ir& o, u32& x) const
		{
			if(o.b < 4 && o.bb == 0) { x = o.b == 3 ? 0x3F800000 : 0; return true; }
			if(o.b == B_I && sabeI) { x = valorI; return true; }
			return false;
		}
		void LeeB(const Ir& o, bool recorta, u8 L = 0xF)
		{
			u32 x;
			if(Constante(o, x)) { Splat(recorta ? Recorta(x) : x); return; }
			if(o.b == B_VEC) LeeV(o.bb);
			else if(o.b < 4)
			{
				LeeV(o.bb);
				LeeV(o.bb);
				c.Mezcla([&](int i) { return o.b * 4 + (i & 3); });
			}
			else if(o.b == B_I) { LeeS(S_I); c.V(V_i32x4_splat); }
			else { LeeS(S_Q); c.V(V_f32x4_splat); }
			if(recorta) Recorte(LimiteB(o), L);
		}
		Limite LimiteB(const Ir& o) const { return o.b < 4 ? Repite(De(o.bb), o.b) : o.b == B_VEC ? De(o.bb) : Limite(); }
		//Los carriles de dest de lo que hay en la pila, a d
		void PonV(s16 d, u8 dest, u8 vivos)
		{
			if(vivos & ~dest & 0xF)
			{
				c.Lee(LocalV(d));
				auto m = [&](u8 bit) -> u64 { return dest & bit ? 0xFFFFFFFFull : 0; };
				Constante2(m(8) | (m(4) << 32), m(2) | (m(1) << 32));
				c.V(V_bitselect);
				nuevo.mas = static_cast<u8>((nuevo.mas & dest) | (limites[static_cast<size_t>(d)].mas & ~dest));
				nuevo.menos = static_cast<u8>((nuevo.menos & dest) | (limites[static_cast<size_t>(d)].menos & ~dest));
			}
			c.Pon(LocalV(d));
			limites[static_cast<size_t>(d)] = nuevo;
			nuevo = {};
		}
		//Deja la dirección en la pila y devuelve lo que falta por sumarle
		u32 Dir(s16 base, u32 imm)
		{
			if(!base && g_direcciones) { c.Lee(L_MEM); return (imm << 4) & (g_una->tamMem - 16); }
			LeeS(base);
			if(imm) { c.I(imm); c.O(W_SUMA); }
			c.I(4);
			c.O(W_SHL);
			c.I(g_una->tamMem - 16);
			c.O(W_Y);
			//Como parámetro ocupa un registro; como constante, el compilador la vuelve a hacer en cada bloque, con dos instrucciones
			if(g_direcciones) c.Lee(L_MEM);
			else c.I(Mem());
			c.O(W_SUMA);
			return 0;
		}
		static u32 Mem() { return static_cast<u32>(reinterpret_cast<uintptr_t>(g_ctx->m_vuMem)); }

		//Un número que se compara como entero con signo en el orden de los decimales
		void Comparable()
		{
			if(!g_exacto)
			{
				c.PonYLee(LocalV(static_cast<s16>(nV)));
				c.Lee(LocalV(static_cast<s16>(nV)));
				c.I(31);
				c.V(V_i32x4_shr_s);
				c.I(1);
				c.V(V_i32x4_shr_u);
				c.V(V_xor);
				return;
			}
			//Como Play!: los dos ceros, iguales
			const u32 x = LocalV(static_cast<s16>(nV));
			c.Pon(x);
			Splat(0xFFFFFFFF); c.Lee(x); c.V(V_i32x4_sub);
			Splat(0x7FFFFFFF); c.Lee(x); c.V(V_i32x4_add);
			c.Lee(x); c.I(31); c.V(V_i32x4_shr_s);
			c.V(V_bitselect);
			Splat(0x80000000); c.V(V_i32x4_sub);
		}

		//Los bits de cada carril de lo que hay en la pila, todos juntos en un número
		void JuntaBits()
		{
			const u32 v = LocalV(static_cast<s16>(nV)), x = LocalLargo();
			c.PonYLee(v);
			c.VCarril(V_i64x2_extract, 0);
			c.Lee(v);
			c.VCarril(V_i64x2_extract, 1);
			c.O(W_O64);
			c.PonYLee(x);
			c.Lee(x);
			c.L(32);
			c.O(W_SHR_U64);
			c.O(W_O64);
			c.O(W_BAJA);
		}

		void Hace(const Ir& o, u8 vivos)
		{
			auto carrilF = [&](s16 v, u8 n) { LeeV(v); c.VCarril(V_f32x4_extract, n); };
			auto carrilI = [&](s16 v, u8 n) { LeeV(v); c.VCarril(V_i32x4_extract, n); };
			switch(o.op)
			{
			case O_FMAC:
			{
				const bool acu = o.clase == C_MSUMA || o.clase == C_MRESTA;
				u32 x;
				const bool porUno = (acu || o.clase == C_MUL) && Constante(o, x) && x == 0x3F800000;
				const u8 L = vivos & o.dest;
				if(acu) LeeV(o.ac);
				LeeV(o.a);
				if(o.ra && o.a) Recorte(De(o.a), L);
				if(!porUno) LeeB(o, o.rb, L);
				if(g_limites)
				{
					//Lo que se sabe del resultado: con los dos operandos sin infinitos, nunca es «no es un número»
					const Limite a = o.ra ? Limite{0xF, 0xF} : De(o.a);
					const u8 finito = a.mas & a.menos;
					if(porUno && !acu) nuevo = a;
					else if(!acu && Constante(o, x))
					{
						//Por algo que no pasa de uno, o más algo que se pierde al redondear al lado del mayor número
						const u32 abs = x & 0x7FFFFFFF;
						if(o.clase == C_MUL ? abs <= 0x3F800000 : abs < 0x70000000) nuevo = {finito, finito};
					}
					//Un cuadrado no es negativo
					else if(o.clase == C_MUL && o.b == B_VEC && o.a == o.bb) nuevo.menos = o.rb ? finito : static_cast<u8>(De(o.a).mas & De(o.a).menos);
				}
				if(o.clase == C_SUMA) c.V(V_f32x4_add);
				else if(o.clase == C_RESTA) c.V(V_f32x4_sub);
				else if(!porUno) c.V(V_f32x4_mul);
				if(acu) c.V(o.clase == C_MSUMA ? V_f32x4_add : V_f32x4_sub);
				if(o.corta)
				{
					//Lo que ha faltado o sobrado al redondear, exacto; si el resultado se ha pasado, el número anterior
					const u32 r = LocalV(static_cast<s16>(nV + 1)), t = LocalV(static_cast<s16>(nV + 2));
					c.PonYLee(r);
					LeeV(o.a); c.V(V_f32x4_sub); c.Pon(t);
					LeeV(o.a); c.Lee(r); c.Lee(t); c.V(V_f32x4_sub); c.V(V_f32x4_sub);
					LeeB(o, false); c.Lee(t); c.V(o.clase == C_SUMA ? V_f32x4_sub : V_f32x4_add);
					c.V(o.clase == C_SUMA ? V_f32x4_add : V_f32x4_sub);
					c.Pon(t);
					//(con algo que no es un número, la comparación da falso y se queda como estaba)
					Splat(0); c.Lee(t); c.Lee(r); Splat(0x80000000); c.V(V_and); c.V(V_xor); c.V(V_f32x4_gt);
					c.Lee(r); c.V(V_i32x4_add);
					g_medidas.cortes++;
				}
#ifdef PUCHI_EE_COMPARA
				if(g_prueba & 128)
				{
					//Cuenta los resultados desnormalizados, que en este equipo cuestan mucho y en el iPhone nada
					const u32 x = LocalV(static_cast<s16>(nV));
					c.Pon(x);
					c.I(0);
					c.I(0);
					c.M(W_L32, static_cast<u32>(reinterpret_cast<uintptr_t>(&g_desnormalizados)));
					c.Lee(x); Splat(0x7F800000); c.V(V_and); Splat(0); c.V(V_i32x4_eq);
					c.Lee(x); Splat(0x7FFFFF); c.V(V_and); Splat(0); c.V(V_i32x4_eq); c.V(V_not);
					c.V(V_and);
					c.V(V_i32x4_bitmask);
					c.I(0);
					c.O(W_NE);
					c.O(W_SUMA);
					c.M(W_E32, static_cast<u32>(reinterpret_cast<uintptr_t>(&g_desnormalizados)));
					c.Lee(x);
				}
#endif
				PonV(o.d, o.dest, vivos);
				break;
			}
			case O_MM:
			{
				u32 x;
				const bool sabe = Constante(o, x);
				const bool maximo = o.clase == C_MAX;
				if(sabe && static_cast<s32>(x) >= 0 && (!g_exacto || x))
				{
					//Con una constante positiva, el orden de los enteros vale
					LeeV(o.a);
					Splat(x);
					c.V(maximo ? V_i32x4_max_s : V_i32x4_min_s);
					const Limite a = De(o.a);
					const u8 f = x <= 0x7F7FFFFF ? 0xF : 0;
					nuevo = maximo ? Limite{static_cast<u8>(a.mas & f), 0xF} : Limite{static_cast<u8>(a.mas | f), a.menos};
				}
				else
				{
					const u32 a = LocalV(static_cast<s16>(nV + 1)), bb = LocalV(static_cast<s16>(nV + 2));
					LeeV(o.a);
					c.Pon(a);
					LeeB(o, false);
					c.Pon(bb);
					const Limite la = De(o.a), lb = LimiteB(o);
					if(maximo) nuevo = {static_cast<u8>(la.mas & lb.mas), static_cast<u8>(la.menos | lb.menos)};
					else nuevo = {static_cast<u8>(la.mas | lb.mas), static_cast<u8>(la.menos & lb.menos)};
					if(g_banderas && !g_exacto)
					{
						//Como enteros, los negativos van al revés: con los dos negativos, la comparación se vuelve (v0.138.0)
						c.Lee(maximo ? a : bb);
						c.Lee(maximo ? bb : a);
						c.Lee(a); c.Lee(bb); c.V(V_i32x4_gt_s);
						c.Lee(a); c.Lee(bb); c.V(V_and); c.I(31); c.V(V_i32x4_shr_s);
						c.V(V_xor);
						c.V(V_bitselect);
						PonV(o.d, o.dest, vivos);
						break;
					}
					c.Lee(a);
					c.Lee(bb);
					c.Lee(maximo ? a : bb);
					Comparable();
					c.Lee(maximo ? bb : a);
					Comparable();
					c.V(V_i32x4_gt_s);
					c.V(V_bitselect);
				}
				PonV(o.d, o.dest, vivos);
				break;
			}
			case O_ABS:
				LeeV(o.a);
				c.V(V_f32x4_abs);
				nuevo = {static_cast<u8>(De(o.a).mas & De(o.a).menos), 0xF};
				PonV(o.d, o.dest, vivos);
				break;
			case O_FTOI:
				LeeV(o.a);
				if(o.n) { Splat(o.n == 4 ? 0x41800000 : o.n == 12 ? 0x45800000 : 0x47000000); c.V(V_f32x4_mul); }
				c.V(V_i32x4_trunc_sat_s);
				PonV(o.d, o.dest, vivos);
				break;
			case O_ITOF:
				LeeV(o.a);
				c.V(V_f32x4_convert_s);
				//Dividir por una potencia de dos es lo mismo que multiplicar por su inversa
				if(o.n) { Splat(o.n == 4 ? 0x3D800000 : o.n == 12 ? 0x39800000 : 0x38000000); c.V(V_f32x4_mul); }
				nuevo = {0xF, 0xF};
				PonV(o.d, o.dest, vivos);
				break;
			case O_RECORTA:
				LeeV(o.a);
				Recorte(De(o.a), vivos & o.dest);
				nuevo = {0xF, 0xF};
				PonV(o.d, o.dest, vivos);
				break;
			case O_MUEVE:
				LeeV(o.a);
				nuevo = De(o.a);
				PonV(o.d, o.dest, vivos);
				break;
			case O_CERO:
				Splat(0);
				nuevo = {0xF, 0xF};
				PonV(o.d, o.dest, vivos);
				break;
			case O_JUNTA:
			{
				const u8 deA = o.n & vivos, deB = o.dest & ~o.n & vivos;
				const Limite la = De(o.a), lb = De(o.bb);
				nuevo = {static_cast<u8>((la.mas & deA) | (lb.mas & deB)), static_cast<u8>((la.menos & deA) | (lb.menos & deB))};
				//Un trozo del principio (x o xy) entra con una instrucción; el resto, con dos
				auto mete = [&](s16 base, s16 v, u8 bits) {
					if(bits == 8) { LeeV(base); LeeV(v); c.VCarril(V_f32x4_extract, 0); c.VCarril(V_f32x4_replace, 0); }
					else { LeeV(base); LeeV(v); c.VCarril(V_f64x2_extract, 0); c.VCarril(V_f64x2_replace, 0); }
				};
				if(!deB) LeeV(o.a);
				else if(!deA) LeeV(o.bb);
				else if(deA == 8) mete(o.bb, o.a, 8);
				else if(deB == 8) mete(o.a, o.bb, 8);
				else if(!(deA & 3) && !(deB & 0xC)) mete(o.bb, o.a, 0xC);
				else if(!(deB & 3) && !(deA & 0xC)) mete(o.a, o.bb, 0xC);
				else
				{
					LeeV(o.a);
					LeeV(o.bb);
					auto m = [&](u8 bit) -> u64 { return deA & bit ? 0xFFFFFFFFull : 0; };
					Constante2(m(8) | (m(4) << 32), m(2) | (m(1) << 32));
					c.V(V_bitselect);
				}
				PonV(o.d, 0xF, 0xF);
				break;
			}
			case O_MR32:
				LeeV(o.a);
				LeeV(o.a);
				c.Mezcla([](int i) { return (i + 4) & 15; });
				{
					const Limite a = De(o.a);
					auto gira = [](u8 x) { return static_cast<u8>(((x << 1) | (x >> 3)) & 0xF); };
					nuevo = {gira(a.mas), gira(a.menos)};
				}
				PonV(o.d, o.dest, vivos);
				break;
			case O_OPMULA: case O_OPMSUB:
				if(o.op == O_OPMSUB) LeeV(o.ac);
				LeeV(o.a);
				LeeV(o.a);
				c.Mezcla([](int i) { return (i < 4 ? 4 : i < 8 ? 8 : i < 12 ? 0 : 12) + (i & 3); });	//y z x
				LeeV(o.bb);
				LeeV(o.bb);
				c.Mezcla([](int i) { return (i < 4 ? 8 : i < 8 ? 0 : i < 12 ? 4 : 12) + (i & 3); });	//z x y
				c.V(V_f32x4_mul);
				if(o.op == O_OPMSUB) c.V(V_f32x4_sub);
				PonV(o.d, o.dest, vivos);
				break;
			case O_BAND:
				if(!o.dest) { c.I(0); c.Pon(LocalS(o.sd)); break; }
				if(g_banderas && !(o.dest & (o.dest - 1)))
				{
					//Un carril solo, en los registros enteros: sin ninguna constante vectorial (v0.138.0)
					const u32 n = o.dest == 8 ? 0 : o.dest == 4 ? 1 : o.dest == 2 ? 2 : 3;
					carrilI(o.a, static_cast<u8>(n));
					c.PonYLee(LocalS(o.sd));
					c.I(24 + n);
					c.O(W_SHR_U);
					c.I(0x80 >> n);
					c.O(W_Y);
					c.Lee(LocalS(o.sd));
					c.I(0x7FFFFFFF);
					c.O(W_Y);
					c.O(W_EQZ);
					if(n < 3) { c.I(3 - n); c.O(W_SHL); }
					c.O(W_O);
					c.Pon(LocalS(o.sd));
					break;
				}
				if(g_banderas)
				{
					//Cada carril se queda con sus bits, y se juntan ya en los registros enteros (v0.138.0)
					auto bits = [&](u32 x, u32 y, u32 z, u32 w) { Constante2((o.dest & 8 ? x : 0) | static_cast<u64>(o.dest & 4 ? y : 0) << 32, (o.dest & 2 ? z : 0) | static_cast<u64>(o.dest & 1 ? w : 0) << 32); };
					LeeV(o.a);
					c.I(31);
					c.V(V_i32x4_shr_s);
					bits(0x80, 0x40, 0x20, 0x10);
					c.V(V_and);
					LeeV(o.a);
					Splat(0);
					c.V(V_f32x4_eq);
					bits(8, 4, 2, 1);
					c.V(V_and);
					c.V(V_or);
					JuntaBits();
					c.Pon(LocalS(o.sd));
					break;
				}
				LeeV(o.a);
				c.I(31);
				c.V(V_i32x4_shr_s);
				LeeV(o.a);
				Splat(0);
				c.V(V_f32x4_eq);
				c.Mezcla([](int i) { return 0x1E - 2 * i; });
				c.V(132);	//i16x8.bitmask
				if(o.dest != 0xF) { c.I(static_cast<u32>((o.dest << 4) | o.dest)); c.O(W_Y); }
				c.Pon(LocalS(o.sd));
				break;
			case O_CLIP:
			{
				LeeS(o.sa);
				c.I(6);
				c.O(W_SHL);
				if(o.a || o.bb)
				{
					const u32 w = LocalV(static_cast<s16>(nV));
					if(o.bb == 0) Splat(0x3F800000);
					else
					{
						LeeV(o.bb);
						LeeV(o.bb);
						c.Mezcla([](int i) { return 12 + (i & 3); });
						c.V(V_f32x4_abs);
					}
					c.Pon(w);
					if(g_banderas)
					{
						//Se sale el que en valor absoluto pasa de w, por el lado de su signo (v0.138.0)
						Constante2(2 | 8ull << 32, 32);
						Constante2(1 | 4ull << 32, 16);
						LeeV(o.a);
						c.I(31);
						c.V(V_i32x4_shr_s);
						c.V(V_bitselect);
						LeeV(o.a);
						c.V(V_f32x4_abs);
						c.Lee(w);
						c.V(V_f32x4_gt);
						c.V(V_and);
						JuntaBits();
						c.O(W_O);
						c.Pon(LocalS(o.sd));
						break;
					}
					LeeV(o.a);
					c.Lee(w);
					c.V(V_f32x4_gt);
					LeeV(o.a);
					c.Lee(w);
					c.V(V_f32x4_neg);
					c.V(V_f32x4_lt);
					static const u8 m[16] = {0x00, 0x02, 0x10, 0x12, 0x04, 0x06, 0x14, 0x16, 0x08, 0x0A, 0x18, 0x1A, 0x0C, 0x0E, 0x1C, 0x1E};
					c.Mezcla([](int i) { return m[i]; });
					c.V(132);
					c.I(0x3F);
					c.O(W_Y);
					c.O(W_O);
				}
				c.Pon(LocalS(o.sd));
				break;
			}
			case O_LQ:
				c.MV(V_load, Dir(o.sa, o.imm));
				PonV(o.d, o.dest, vivos);
				break;
			case O_SQ:
			{
				const u32 mas = Dir(o.sa, o.imm);
				if(o.dest == 0xF)
				{
					LeeV(o.a);
					c.MV(V_store, mas);
					break;
				}
				const u32 x = LocalS(static_cast<s16>(S_LIBRE + extraS));
				c.Pon(x);
				auto carril = [&](u32 op, u8 k, u32 desp) {
					c.Lee(x);
					LeeV(o.a);
					c.MVCarril(op, mas + desp, k);
				};
				u8 falta = o.dest;
				if(g_banderas)
				{
					//El principio, como un número suelto: sin pasarlo antes a los registros enteros (v0.138.0)
					if((falta & 0xC) == 0xC) { c.Lee(x); LeeV(o.a); c.VCarril(V_f64x2_extract, 0); c.M(W_EF64, mas); falta &= 3; }
					else if(falta & 8) { c.Lee(x); LeeV(o.a); c.VCarril(V_f32x4_extract, 0); c.M(W_EF32, mas); falta &= 7; }
				}
				if((falta & 0xC) == 0xC) { carril(V_store64_lane, 0, 0); falta &= 3; }
				if((falta & 3) == 3) { carril(V_store64_lane, 1, 8); falta &= 0xC; }
				for(u8 k = 0; k < 4; k++)
					if(falta & Carril(k)) carril(V_store32_lane, k, k * 4);
				break;
			}
			case O_ILW:
			{
				const u32 mas = Dir(o.sa, o.imm);
				c.M(W_L32, mas + o.n);
				c.Pon(LocalS(o.sd));
				break;
			}
			case O_ISW:
			{
				const u32 x = LocalS(static_cast<s16>(S_LIBRE + extraS));
				const u32 mas = Dir(o.sa, o.imm);
				c.Pon(x);
				for(u8 k = 0; k < 4; k++)
				{
					if(!(o.dest & Carril(k))) continue;
					c.Lee(x);
					LeeS(o.sb);
					c.I(0xFFFF);
					c.O(W_Y);
					c.M(W_E32, mas + k * 4);
				}
				break;
			}
			case O_ENT:
			{
				static const u8 ops[4] = {W_SUMA, W_RESTA, W_Y, W_O};
				LeeS(o.sa);
				LeeS(o.sb);
				c.O(ops[o.n]);
				c.Pon(LocalS(o.sd));
				break;
			}
			case O_ENTI:
				if(o.sa == 0) c.I(o.imm);
				else
				{
					LeeS(o.sa);
					if(o.imm) { c.I(o.imm); c.O(W_SUMA); }
				}
				c.Pon(LocalS(o.sd));
				break;
			case O_MTIR:
				carrilI(o.a, o.n);
				c.Pon(LocalS(o.sd));
				break;
			case O_MFIR:
				LeeS(o.sa);
				c.O(W_EXT16_S);
				c.V(V_i32x4_splat);
				PonV(o.d, o.dest, vivos);
				break;
			case O_MFP:
				LeeS(o.sa);
				c.V(V_f32x4_splat);
				PonV(o.d, o.dest, vivos);
				break;
			case O_CTE:
				if(o.sd == S_I)
				{
					sabeI = true;
					valorI = o.imm;
				}
				c.I(o.imm);
				c.Pon(LocalS(o.sd));
				break;
			case O_COPIA:
				LeeS(o.sa);
				c.Pon(LocalS(o.sd));
				break;
			case O_DIV: case O_RSQRT:
				//Entre cero, el mayor número con el signo del resultado
				if(o.op == O_DIV)
				{
					carrilF(o.a, o.n);
					carrilF(o.bb, o.b);
					c.O(W_FDIV);
				}
				else
				{
					carrilF(o.a, o.n);
					c.F(0x3F800000);
					carrilF(o.bb, o.b);
					c.O(W_FABS);
					c.O(W_FRAIZ);
					c.O(W_FDIV);
					c.O(W_FMUL);
				}
				if(g_banderas)
				{
					//Dividir por cero, aparte: casi nunca pasa (v0.138.0)
					c.Pon(LocalS(o.sd));
					carrilI(o.bb, o.b);
					c.I(0x7F800000);
					c.O(W_Y);
					c.O(W_EQZ);
					c.CasiNunca();
					c.O(W_SI, 0x40);
					carrilI(o.a, o.n);
					carrilI(o.bb, o.b);
					c.O(W_OX);
					c.I(0x80000000);
					c.O(W_Y);
					c.I(0x7F7FFFFF);
					c.O(W_O);
					c.O(W_F_COMO_I);
					c.Pon(LocalS(o.sd));
					c.O(W_FIN);
					break;
				}
				carrilI(o.a, o.n);
				carrilI(o.bb, o.b);
				c.O(W_OX);
				c.I(0x80000000);
				c.O(W_Y);
				c.I(0x7F7FFFFF);
				c.O(W_O);
				c.O(W_F_COMO_I);
				carrilI(o.bb, o.b);
				c.I(0x7F800000);
				c.O(W_Y);
				c.O(W_ELIGE);
				c.Pon(LocalS(o.sd));
				break;
			case O_RAIZ:
				carrilF(o.bb, o.b);
				c.O(W_FABS);
				c.O(W_FRAIZ);
				c.Pon(LocalS(o.sd));
				break;
			case O_EFU: Efu(o); break;
			case O_RSIG:
				LeeS(S_R); c.I(4); c.O(W_SHR_U); c.I(1); c.O(W_Y);
				LeeS(S_R); c.I(22); c.O(W_SHR_U); c.I(1); c.O(W_Y);
				LeeS(S_R); c.I(1); c.O(W_SHL);
				c.O(W_OX);
				c.O(W_OX);
				c.I(0x7FFFFF);
				c.O(W_Y);
				c.Pon(LocalS(S_R));
				break;
			case O_RPON:
				LeeS(S_R);
				c.I(0x3F800000);
				c.O(W_O);
				c.V(V_i32x4_splat);
				PonV(o.d, o.dest, vivos);
				break;
			case O_RINI: case O_RXOR:
				carrilI(o.a, o.n);
				if(o.op == O_RXOR) { LeeS(S_R); c.O(W_OX); }
				c.I(0x7FFFFF);
				c.O(W_Y);
				c.Pon(LocalS(S_R));
				break;
			case O_FC:
				LeeS(o.sa);
				switch(o.n)
				{
				case 0: c.I(0xFFFFFF); c.O(W_Y); c.I(o.imm); c.O(W_EQ); break;
				case 1: c.I(o.imm); c.O(W_Y); c.I(0); c.O(W_NE); break;
				case 2: c.I(o.imm); c.O(W_O); c.I(0xFFFFFF); c.O(W_Y); c.I(0xFFFFFF); c.O(W_EQ); break;
				default: c.I(0xFFF); c.O(W_Y); break;
				}
				c.Pon(LocalS(o.sd));
				break;
			case O_FM:
				if(o.n == 3)
				{
					//Cero (bit 0) y signo (bit 1), de cualquiera de los cuatro carriles
					for(u32 k = 0; k < 2; k++)
					{
						if(!((o.imm >> k) & 1)) continue;
						LeeS(o.sa); c.I(0xF << (k * 4)); c.O(W_Y); c.I(0); c.O(W_NE);
						if(k) { c.I(1); c.O(W_SHL); }
						if(o.imm == 3 && k) c.O(W_O);
					}
					if(!o.imm) c.I(0);
					c.Pon(LocalS(o.sd));
					break;
				}
				LeeS(o.sa);
				LeeS(o.sb);
				c.O(o.n == 0 ? W_EQ : o.n == 1 ? W_Y : W_O);
				c.Pon(LocalS(o.sd));
				break;
			case O_TOP: c.Lee(L_TOP); c.Pon(LocalS(o.sd)); break;
			case O_ITOP: c.Lee(L_ITOP); c.Pon(LocalS(o.sd)); break;
			case O_PATEA: LeeS(o.sa); c.O(W_LLAMA, 0); break;
			case O_COND:
				LeeS(o.sa);
				switch(o.n)
				{
				case A_IBEQ: case A_IBNE:
					LeeS(o.sb);
					c.O(W_OX);
					c.I(0xFFFF);
					c.O(W_Y);
					if(o.n == A_IBEQ) c.O(W_EQZ);
					break;
				case A_IBLTZ: c.I(0x8000); c.O(W_Y); break;
				case A_IBGEZ: c.I(0x8000); c.O(W_Y); c.O(W_EQZ); break;
				case A_IBGTZ: c.O(W_EXT16_S); c.I(0); c.O(W_GT_S); break;
				default: c.O(W_EXT16_S); c.I(0); c.O(W_LE_S); break;
				}
				c.Pon(LocalS(o.sd));
				break;
			case O_DESTINO:
				LeeS(o.sa);
				c.I(g_tam / 8 - 1);
				c.O(W_Y);
				c.I(3);
				c.O(W_SHL);
				c.Pon(LocalS(o.sd));
				break;
			}
		}
		u32 extraS = 0;

		void Efu(const Ir& o)
		{
			auto car = [&](u8 n) { LeeV(o.a); c.VCarril(V_f32x4_extract, n); };
			auto cuadrados = [&]() {
				for(u8 i = 0; i < 3; i++) { car(i); car(i); c.O(W_FMUL); }
				c.O(W_FSUMA);
				c.O(W_FSUMA);
			};
			const u32 f = LocalS(S_PH);	//es el destino: sirve de apoyo
			auto serie = [&](const u32* k, const u8* exp, int n) {
				for(int i = 0; i < n; i++)
				{
					c.Lee(f);
					for(int j = 1; j < exp[i]; j++) { c.Lee(f); c.O(W_FMUL); }
					c.F(k[i]);
					c.O(W_FMUL);
					if(i) c.O(W_FSUMA);
				}
			};
			//1 / x, con x en la pila
			auto inverso = [&]() { c.Pon(f); c.F(0x3F800000); c.Lee(f); c.O(W_FDIV); };
			switch(o.n)
			{
			case A_ESADD: cuadrados(); break;
			case A_ERSADD: cuadrados(); inverso(); break;
			case A_ELENG: cuadrados(); c.O(W_FRAIZ); break;
			case A_ERLENG: cuadrados(); c.O(W_FRAIZ); inverso(); break;
			case A_ESQRT: car(o.b); c.O(W_FRAIZ); break;
			case A_ERSQRT: car(o.b); c.O(W_FRAIZ); inverso(); break;
			case A_ERCPR: car(o.b); inverso(); break;
			case A_ESUM:
				for(u8 i = 0; i < 4; i++) car(i);
				for(int i = 0; i < 3; i++) c.O(W_FSUMA);
				break;
			case A_EATANXY: case A_EATANXZ:
			{
				static const u32 k[8] = {0x3F7FFFF5, 0xBEAAA61C, 0x3E4C40A6, 0xBE0E6C63, 0x3DC577DF, 0xBD6501C4, 0x3CB31652, 0xBB84D7E7};
				static const u8 e[8] = {1, 3, 5, 7, 9, 11, 13, 15};
				const u8 y = o.n == A_EATANXY ? 1 : 2;
				car(y); car(0); c.O(W_FRESTA);
				car(y); car(0); c.O(W_FSUMA);
				c.O(W_FDIV);
				c.Pon(f);
				serie(k, e, 8);
				c.F(0x3F490FDB);
				c.O(W_FSUMA);
				break;
			}
			case A_ESIN:
			{
				static const u32 k[5] = {0x3F800000, 0xBE2AAAA4, 0x3C08873E, 0xB94FB21F, 0x362E9C14};
				static const u8 e[5] = {1, 3, 5, 7, 9};
				car(o.b);
				c.Pon(f);
				serie(k, e, 5);
				break;
			}
			default:	//EEXP
			{
				static const u32 k[6] = {0x3E7FFFA8, 0x3D0007F4, 0x3B29D3FF, 0x3933E553, 0x36B63510, 0x353961AC};
				static const u8 e[6] = {1, 2, 3, 4, 5, 6};
				car(o.b);
				c.Pon(f);
				serie(k, e, 6);
				c.F(0x3F800000);
				c.O(W_FSUMA);
				c.Pon(f);
				for(int i = 0; i < 4; i++) c.Lee(f);
				for(int i = 0; i < 3; i++) c.O(W_FMUL);
				inverso();
				break;
			}
			}
			c.Pon(f);
		}

#ifdef PUCHI_EE_COMPARA
		static std::string Texto(const Ir& o, u8 vivos)
		{
			static const char* n[] = {"fmac", "mm", "abs", "ftoi", "itof", "mueve", "cero", "mr32", "opmula", "opmsub", "recorta", "junta", "band", "clip", "lq", "sq", "ilw", "isw", "ent", "enti", "mtir", "mfir", "mfp", "cte", "copia", "div", "raiz", "rsqrt", "efu", "rsig", "rpon", "rini", "rxor", "fc", "fm", "top", "itop", "patea", "cond", "destino"};
			static const char* cl[] = {"", "+", "-", "*", "a+*", "a-*", "max", "min"};
			auto S = [](s16 s) -> std::string {
				static const char* e[] = {"I", "R", "M0", "M1", "M2", "M3", "M4", "C0", "C1", "C2", "C3", "C4", "VUELVE", "Q", "QH", "P", "PH"};
				return s < 0 ? "" : s < 16 ? "vi" + std::to_string(s) : s < S_LIBRE ? e[s - 16] : "s" + std::to_string(s - S_LIBRE);
			};
			auto V = [](s16 v) -> std::string { return v < 0 ? "" : v < 32 ? "vf" + std::to_string(v) : v == V_ACU ? "acu" : v < V_LIBRE ? "rec" + std::to_string(v - V_REC + 1) : "v" + std::to_string(v - V_LIBRE); };
			auto D = [](u8 d) { std::string s; for(int i = 0; i < 4; i++) if(d & (8 >> i)) s += "xyzw"[i]; return s; };
			std::string t = n[o.op];
			t += o.clase <= C_MIN ? cl[o.clase] : "";
			t += " " + V(o.d) + S(o.sd) + (o.dest ? "." + D(o.dest) : "") + (o.d >= 0 && vivos != o.dest ? "(viven " + D(vivos) + ")" : "") + " = " + V(o.a) + " " + V(o.bb);
			t += o.b < 4 ? std::string(".") + "xyzw"[o.b] : o.b == B_I ? "I" : o.b == B_Q ? "Q" : "";
			t += " " + S(o.sa) + " " + S(o.sb) + (o.imm ? " #" + std::to_string(static_cast<s32>(o.imm)) : "") + (o.ra ? " ra" : "") + (o.rb ? " rb" : "");
			return t;
		}
		u32* Apunta(s32 k)
		{
			const Bloque& x = B[static_cast<size_t>(k)];
			auto* p = new Perfil;
			char b[200];
			snprintf(b, sizeof(b), "%x (programa %x): %u ciclos, entradas q%u p%u mac%u clip%u entero%u enlace%u/%x", x.k.pc, pc0, x.ciclos, x.k.q, x.k.p, x.k.nM, x.k.nC, x.k.entero, x.k.enlace, x.k.vuelta);
			p->texto = b;
			p->ciclos = x.ciclos;
			for(size_t i = 0; i < x.ir.size(); i++)
				if(!x.muerta[i]) { p->texto += "\n      " + Texto(x.ir[i], x.vVivos[i]); p->ops++; }
			g_perfil.push_back(p);
			return &p->veces;
		}
#endif
		bool Mezcla(s32 k) const { return B[static_cast<size_t>(k)].entradas >= 2 || B[static_cast<size_t>(k)].deMesa; }

		//Los ciclos de un bloque se descuentan al ir a un sitio al que se llega por varios caminos, con los de los bloques
		//de delante, y no en cada uno (v0.138.0)
		u32 debe = 0;
		void Descuenta()
		{
			if(!debe) return;
			c.Lee(L_CUENTA);
			c.I(debe);
			c.O(W_RESTA);
			c.Pon(L_CUENTA);
			debe = 0;
		}
		void Arista(s32 de, s32 a, s32 cual)
		{
			const u32 antes = debe;
			const auto& y = B[static_cast<size_t>(a)];
			if(y.orden <= B[static_cast<size_t>(de)].orden || Mezcla(a) || y.cabecera || !y.mesa.empty()) Descuenta();
			GuardaAlIr(B[static_cast<size_t>(de)], a, cual);
			if(cual >= 0) { c.I(static_cast<u32>(cual)); c.Pon(L_MESA); }
			if(B[static_cast<size_t>(a)].orden <= B[static_cast<size_t>(de)].orden) Br('B', a);
			else if(Mezcla(a)) Br('M', a);
			else Arbol(a);
			debe = antes;	//para el otro camino
		}

		void Cuerpo(s32 k)
		{
			Bloque& x = B[static_cast<size_t>(k)];
			if(!x.mesa.empty())
			{
				c.Lee(L_MESA);
				c.O(W_BR_TABLA, static_cast<u32>(x.mesa.size() - 1));
				for(s32 h : x.mesa)
					for(size_t i = etiquetas.size(); i-- > 0;)
						if(etiquetas[i].first == 'M' && etiquetas[i].second == h) { c.U(static_cast<u32>(etiquetas.size() - 1 - i)); break; }
				return;
			}
#ifdef PUCHI_EE_COMPARA
			if((g_prueba & 4) && !x.ir.empty())
			{
				auto* cuenta = Apunta(k);
				c.I(0);
				c.I(0);
				c.M(W_L32, static_cast<u32>(reinterpret_cast<uintptr_t>(cuenta)));
				c.I(1);
				c.O(W_SUMA);
				c.M(W_E32, static_cast<u32>(reinterpret_cast<uintptr_t>(cuenta)));
			}
#endif
			sabeI = false;
			debe += x.ciclos;
			if(!g_direcciones) Descuenta();
			std::fill(limites.begin(), limites.end(), Limite());
			for(size_t i = 0; i < x.ir.size(); i++)
				if(!x.muerta[i]) Hace(x.ir[i], x.vVivos[i]);
			GuardaAlSalir(x.guarda, x.guardaS);
			if(x.acaba)
			{
				Descuenta();
				//Sigue por aquí si el siguiente programa se lanza sin dirección
				if(x.corta) c.I(x.k.pc | (x.k.vuelta == ESPERA ? 7 : 1));
				else if(x.destino >= 0) c.Lee(LocalS(x.destino));
				else if(x.salta) c.I(x.saltaA);
				else
				{
					if(x.cond >= 0) c.I(x.saltaA);
					c.I(x.fin);
					if(x.cond >= 0) { c.Lee(LocalS(x.cond)); c.O(W_ELIGE); }
				}
				c.Pon(L_SIG);
				Br('S', 0);
			}
			else if(x.destino >= 0)
			{
				for(auto& d : x.destinos)
				{
					c.Lee(LocalS(x.destino));
					c.I(d.pc);
					c.O(W_EQ);
					c.O(W_SI, 0x40);
					etiquetas.push_back({'I', k});
					Arista(k, d.k, d.mesa);
					etiquetas.pop_back();
					c.O(W_FIN);
				}
				Descuenta();
				GuardaAlSalir(x.sigue, x.sigueS);
				for(auto [d, s] : x.alSalir) { c.Lee(LocalS(s)); c.Pon(LocalS(d)); }
				c.Lee(LocalS(x.destino));
				c.I(x.sitio << 14 | 1);
				c.O(W_O);
				c.Pon(L_SIG);
				Br('S', 0);
			}
			else if(x.cond >= 0)
			{
				c.Lee(LocalS(x.cond));
				c.O(W_SI, 0x40);
				etiquetas.push_back({'I', k});
				Arista(k, x.si, x.siMesa);
				c.O(W_SINO);
				Arista(k, x.no, x.noMesa);
				etiquetas.pop_back();
				c.O(W_FIN);
				c.O(W_INALCANZABLE);
			}
			else if(x.salta) Arista(k, x.si, x.siMesa);
			else Arista(k, x.no, x.noMesa);
		}

		void Arbol(s32 k)
		{
			Bloque& x = B[static_cast<size_t>(k)];
			std::vector<s32> ys;
			for(s32 h : x.hijos)
				if(Mezcla(h)) ys.push_back(h);
			std::sort(ys.begin(), ys.end(), [&](s32 p, s32 q) { return B[static_cast<size_t>(p)].orden < B[static_cast<size_t>(q)].orden; });
			if(x.cabecera)
			{
				c.O(W_BUCLE, 0x40);
				etiquetas.push_back({'B', k});
				//Un programa que no acaba no cuelga la consola
				c.Lee(L_CUENTA);
				c.I(0);
				c.O(W_LT_S);
				c.CasiNunca();
				c.O(W_SI, 0x40);
				etiquetas.push_back({'I', k});
				const auto estan = EnCabecera(k);
				GuardaAlSalir(estan.first, estan.second);
				c.I(x.k.pc | 3);
				c.Pon(L_SIG);
				Br('S', 0);
				etiquetas.pop_back();
				c.O(W_FIN);
			}
			for(size_t i = ys.size(); i-- > 0;)
			{
				c.O(W_BLOQUE, 0x40);
				etiquetas.push_back({'M', ys[i]});
			}
			Cuerpo(k);
			for(s32 y : ys)
			{
				etiquetas.pop_back();
				c.O(W_FIN);
				debe = 0;
				Arbol(y);
			}
			if(x.cabecera)
			{
				etiquetas.pop_back();
				c.O(W_FIN);
				c.O(W_INALCANZABLE);
			}
		}

	public:
		void Genera(Codigo& m)
		{
			s32 maxS = S_LIBRE, maxV = V_LIBRE;
			for(auto& x : B) { maxS = std::max(maxS, x.nS); maxV = std::max(maxV, x.nV); }
			extraS = static_cast<u32>(maxS - S_LIBRE);
			nS = static_cast<u32>(maxS) + 1;
			nV = static_cast<u32>(maxV);
			limites.assign(nV + 3, {});
			const Vivo& e = B[0].entra;
			for(s16 v = 1; v < V_REC; v++)
				if(entrada ? B[0].usa.v[v] : e.v[v]) { const u32 d = Estado(DirV(v)); c.MV(V_load, d); c.Pon(LocalV(v)); }
			for(s16 v = V_REC; v < V_LIBRE; v++)
				if(e.v[v]) { const u32 d = Estado(DirV(static_cast<s16>(v - V_REC + 1))); c.MV(V_load, d); Recorte(); c.Pon(LocalV(v)); }
			for(s16 s = 1; s < S_LIBRE; s++)
				if(((entrada && s < 16 ? B[0].usa.s : e.s) >> s) & 1 && DirS(s)) { const u32 d = Estado(DirS(s)); c.M(EsF32(s) ? W_LF32 : W_L32, d); c.Pon(LocalS(s)); }
			c.I(static_cast<u32>(CICLOS_MAXIMO));
			c.Pon(L_CUENTA);
			c.O(W_BLOQUE, 0x40);
			etiquetas.push_back({'S', 0});
			Arbol(0);
			etiquetas.pop_back();
			c.O(W_FIN);
			const Vivo sale = AlSalir();
			for(s16 v = 1; v < V_REC; v++)
				if(!entrada && (escritosV >> v) & 1) GuardaV(v);
			for(s16 s = 1; s < S_LIBRE; s++)
				if(!(entrada && s < 16) && (escritosS >> s) & 1 && (sale.s >> s) & 1 && DirS(s)) GuardaS(s);
			const u32 queda = static_cast<u32>(reinterpret_cast<uintptr_t>(&g_queda));
			c.I(Codigo::Alta(queda));
			c.Lee(L_CUENTA);
			c.M(W_E32, Codigo::Baja(queda));
			c.Lee(L_SIG);
			c.O(W_FIN);

			static const u8 cab[] = {0, 'a', 's', 'm', 1, 0, 0, 0};
			m.b.assign(cab, cab + 8);
			Codigo s;
			s.U(2);
			s.O(0x60); s.U(1); s.O(I32); s.U(0);				//0: patada
			s.O(0x60); s.U(4); for(int i = 0; i < 4; i++) s.O(I32); s.U(1); s.O(I32);	//1: programa
			m.Seccion(1, s);
			s.b.clear();
			s.U(2);
			s.Nombre("e"); s.Nombre("m"); s.O(2); Limites(s);
			s.Nombre("e"); s.Nombre("p"); s.O(0); s.U(0);
			m.Seccion(2, s);
			s.b.clear();
			s.U(1); s.U(1);
			m.Seccion(3, s);
			s.b.clear();
			s.U(1); s.Nombre("f"); s.O(0); s.U(1);
			m.Seccion(7, s);
			Codigo f;
			f.U(6);
			f.U(3); f.O(I32);
			f.U(nS); f.O(I32);
			f.U(4); f.O(F32);
			f.U(nV + 3); f.O(V128);
			f.U(1); f.O(I64);
			f.U(static_cast<u32>(constantes.size())); f.O(V128);
			Codigo ctes;
			for(size_t i = 0; i < constantes.size(); i++)
			{
				ctes.Vector(constantes[i].first, constantes[i].second);
				ctes.Pon(LocalCte(i));
			}
			f.Mete(ctes);
			Pistas(m, {{&c, static_cast<u32>(f.b.size())}}, 1);
			f.Mete(c);
			s.b.clear();
			s.U(1);
			s.Trozo(f);
			m.Seccion(10, s);
		}

	private:
		static void Limites(Codigo& s)
		{
			static const bool compartida = puchi_vu_compartida();
			s.O(compartida ? 3 : 0);
			s.U(1);
			if(compartida) s.U(65536);
		}
	};
