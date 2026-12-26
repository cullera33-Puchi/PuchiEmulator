	/* Programas al azar: se hacen en el intérprete y con las regiones y se compara todo (solo en el banco) */
	bool AzarCorre(u32 fin, bool regiones, u32 semilla, s64& ciclos);	//EeDespacho.cpp

	struct Azar
	{
		u32 x;
		u32 R() { x ^= x << 13; x ^= x >> 17; x ^= x << 5; return x; }
		u32 N(u32 n) { return (R() >> 3) % n; }
		std::vector<u32> cod;
		u32 base = 0;
		bool banderas = false, suave = false;	//suave: sin números fuera de rango, para el modo rápido
		static constexpr u32 PROHIBIDOS = 0xFC000001u;	//r0 y de r26 a r31

		u32 Una()
		{
			for(;;)
			{
				static const u8 ops[] = {0, 0, 0, 0, 1, 9, 9, 10, 11, 12, 13, 14, 15, 25, 26, 27, 28, 28, 28, 28, 30, 31, 32, 33, 34, 35, 35, 36, 37, 38, 39, 40, 41, 42, 43, 43, 44, 45, 46, 49, 49, 54, 55, 57, 57, 62, 63, 17, 17, 17, 17, 18, 18, 18, 18, 18, 18};
				const u32 p = ops[N(sizeof(ops))];
				u32 op = (p << 26) | (R() & 0x03FFFFFF);
				if(p == 17) { static const u8 f[] = {0, 2, 4, 6, 16, 16, 16, 16, 16, 16, 20}; op = (op & ~(31u << 21)) | (f[N(sizeof(f))] << 21); }
				if(p == 18 && !(op & (1u << 25))) { static const u8 f[] = {1, 2, 5, 6}; op = (op & ~(31u << 21)) | (f[N(4)] << 21); op &= ~0x7FFu; }
				//Las de LO y HI en vectores, los números al azar de la VU0 y LWL y LWR sueltas (v0.159.0), que si no casi no salen
				if(p == 28 && !N(3))
				{
					static const u32 f[] = {0x10 << 6 | 0x09, 0x10 << 6 | 0x09, 0x1C << 6 | 0x09, 0x1C << 6 | 0x09, 3 << 6 | 0x30, 3 << 6 | 0x30, 4 << 6 | 0x30, 0 << 6 | 0x30, 1 << 6 | 0x30, 0x08 << 6 | 0x09, 0x09 << 6 | 0x09, 0x08 << 6 | 0x29, 0x09 << 6 | 0x29, 0x10, 0x12, 0x11, 0x13};
					op = (op & ~0x7FFu) | f[N(sizeof(f) / 4)];
				}
				if(p == 18 && !N(20)) op = (18u << 26) | (1u << 25) | (R() & 0x01FFF800) | ((16 + N(4)) << 6) | (0x3C + N(4));
				//Pocos registros, para que dependan unos de otros
				if(p != 18 && N(3)) op = (op & ~((31u << 21) | (31u << 16) | (31u << 11))) | (((p == 17) ? RS(op) : N(8)) << 21) | (N(8) << 16) | (N(8) << 11);
				if(p == 18 && (op & (1u << 25)) && N(3)) op = (op & ~((31u << 16) | (31u << 11) | (31u << 6))) | (N(6) << 16) | (N(6) << 11) | (((op & 0x3C) == 0x3C) ? (op & (31u << 6)) : (N(6) << 6));
				const Id id = Decodifica(op);
				if(id == I_NADA && N(8)) continue;
				const u32 f = g_usos[id];
				if(f & (SALTO | CORTA)) continue;
				switch(id)
				{
				case I_MFC0: case I_MTC0: case I_MFBPC: case I_MFPERF: case I_MTPERF: case I_TLBR: case I_TLBWI: case I_TLBWR: case I_EI: case I_DI: continue;
				case I_CFC2: case I_CTC2:
				{
					const u32 r = RD(op);
					if(r >= 23 || r == 19) continue;
					if(!banderas && r >= 16 && r <= 18) continue;
				}
				break;
				default: break;
				}
				if(suave && (id == I_QMTC2 || id == I_MTC1 || id == I_CTC2 || id == I_VRNEXT || id == I_VRGET || id == I_RSQRTS || id == I_VRSQRT || id == I_DIVS || id == I_VDIV)) continue;
				if(suave && (id == I_SB || id == I_SH || id == I_SWL || id == I_SWR || id == I_SDL || id == I_SDR || id == I_SD || id == I_SW || id == I_SQ)) continue;
				if(f & MEM)
				{
					u32 al = 1;
					switch(id)
					{
					case I_LH: case I_LHU: case I_SH: al = 2; break;
					case I_LW: case I_LWU: case I_SW: case I_LWC1: case I_SWC1: al = 4; break;
					case I_LD: case I_SD: al = 8; break;
					case I_LQ: case I_SQ: case I_LQC2: case I_SQC2: al = 16; break;
					default: break;
					}
					op = (op & 0xFC1F0000) | ((N(5) ? 28 : 29) << 21) | (N(0x200) & ~(al - 1));
				}
				Usos u;
				UsosDe(id, op, u);
				if(u.toca.g & (PROHIBIDOS & ~1u)) continue;
				return op;
			}
		}
		void Trozo(u32 n)
		{
			while(n--)
			{
				if(N(14) == 0)
				{
					//Pareja sin alinear
					static const u8 par[4][3] = {{26, 27, 7}, {34, 38, 3}, {44, 45, 7}, {42, 46, 3}};
					const u8* q = par[N(4)];
					const u32 rt = 1 + N(8), imm = N(0x1F0), rs = N(6) ? 28 : 29;
					const u32 a = (u32(q[0]) << 26) | (rs << 21) | (rt << 16) | (imm + q[2]), b = (u32(q[1]) << 26) | (rs << 21) | (rt << 16) | imm;
					const bool v = N(2);
					cod.push_back(v ? a : b);
					if(N(2)) cod.push_back(Una());
					cod.push_back(v ? b : a);
				}
				else cod.push_back(Una());
			}
		}
		//Un bucle que copia o rellena, de los que se hacen 16 bytes de golpe (v0.136.0): con lo que se lee y lo que se escribe
		//cerca o lejos, hacia delante o hacia atrás, y las sumas en cualquier orden
		void Bucle()
		{
			static const u8 ops[7][2] = {{32, 40}, {36, 40}, {33, 41}, {37, 41}, {35, 43}, {55, 63}, {30, 31}};
			static const u8 tams[7] = {1, 1, 2, 2, 4, 8, 16};
			auto I = [](u32 op, u32 rs, u32 rt, s32 i) { return (op << 26) | (rs << 21) | (rt << 16) | (static_cast<u32>(i) & 0xFFFF); };
			const u32 t = N(7), primero = 1 + N(8);
			auto reg = [&](u32 i) { return 1 + (primero + i * 3) % 8; };
			const u32 valor = N(9) ? reg(0) : 0, lee = reg(1), esc = reg(2), cuenta = reg(3), otro = reg(4);
			const bool copia = valor && N(3), lwu = t == 4 && N(3) == 0;
			const s32 tam = tams[t], paso = N(3) ? tam : -tam;
			const u32 vueltas = 1 + N(N(2) ? 40 : 1200 / tam);
			const s32 largo = static_cast<s32>(vueltas) * tam;
			const u32 rapida = N(5) ? 28 : 29;
			//El principio de cada trozo, dentro de lo que se compara
			const s32 a = N(0x20) * 16 + (N(4) ? 0 : N(16 / tam) * tam) + (tam == 16 && N(4) == 0 ? N(16) : 0);
			const s32 b = N(3) ? a + (static_cast<s32>(N(12)) - 4) * tam : N(0x20) * 16;
			const s32 da = paso < 0 ? largo - tam : 0;
			const s32 dl = static_cast<s32>(N(5) - 2) * tam, de = static_cast<s32>(N(5) - 2) * tam;
			cod.push_back(I(9, 28, lee, a + da + 0x40 - dl));
			cod.push_back(I(9, N(3) ? 28 : rapida, esc, b + da + 0x40 - de));
			//Con qué acaba: 0, la cuenta hasta un registro (r0 o -1); 1, positiva; 2, positiva o cero; 3, la dirección hasta su final
			const u32 clase = N(4);
			const s32 dc = clase == 0 && N(3) == 0 ? 1 : N(3) ? -1 : -tam;
			const u32 fin = clase == 0 && N(2) ? 0 : otro;
			if(clase != 3) cod.push_back(I(9, 0, cuenta, dc > 0 ? -static_cast<s32>(vueltas) : clase == 0 && fin ? static_cast<s32>(vueltas) * -dc - 1 : static_cast<s32>(vueltas) * -dc));
			if(clase == 0 && fin) cod.push_back(I(9, 0, fin, dc > 0 ? 0 : -1));
			if(clase == 3) cod.push_back(I(9, esc, fin, static_cast<s32>(vueltas) * paso));
			//Las piezas, con la lectura antes de la escritura
			std::vector<u32> cuerpo;
			cuerpo.push_back(I(9, esc, esc, paso));
			if(copia) cuerpo.push_back(I(9, lee, lee, paso));
			if(clase != 3) cuerpo.push_back(I(9, cuenta, cuenta, dc));
			if(N(2)) cuerpo.push_back(0);
			for(size_t i = cuerpo.size(); i > 1; i--) std::swap(cuerpo[i - 1], cuerpo[N(static_cast<u32>(i))]);
			const u32 sitio = N(static_cast<u32>(cuerpo.size()) + 1);
			cuerpo.insert(cuerpo.begin() + sitio, I(ops[t][1], esc, valor, de));
			if(copia) cuerpo.insert(cuerpo.begin() + N(sitio + 1), I(lwu ? 39 : ops[t][0], lee, valor, dl));
			const u32 inicioBucle = static_cast<u32>(cod.size());
			const u32 hueco = cuerpo.back();
			cuerpo.pop_back();
			for(u32 w : cuerpo) cod.push_back(w);
			const s32 atras = static_cast<s32>(inicioBucle) - static_cast<s32>(cod.size()) - 1;
			const u32 mira = clase == 3 ? esc : cuenta;
			cod.push_back(clase == 0 || clase == 3 ? (N(2) ? I(5, mira, fin, atras) : I(5, fin, mira, atras)) : clase == 1 ? I(7, mira, 0, atras) : I(1, mira, 1, atras));
			cod.push_back(hueco);
		}
		static u32 Lui(u32 r, u32 v) { return (15u << 26) | (r << 16) | (v >> 16); }
		static u32 Ori(u32 r, u32 v) { return (13u << 26) | (r << 21) | (r << 16) | (v & 0xFFFF); }
		struct Arreglo { u32 donde, bloque; u8 clase; };	//0 salto relativo, 1 J, 2 LUI y ORI
		std::vector<Arreglo> arreglos;
		std::vector<u32> inicio;
		u32 Cond(u32 fijo = 0)
		{
			const u32 rs = fijo ? fijo : N(9), rt = N(9);
			switch(fijo ? 3 : N(9))
			{
			case 0: return ((N(2) ? 4u : 20u) << 26) | (rs << 21) | (N(3) ? rt << 16 : 0);
			case 1: return ((N(2) ? 5u : 21u) << 26) | (rs << 21) | (N(3) ? rt << 16 : 0);
			case 2: return ((N(2) ? 6u : 22u) << 26) | (rs << 21);
			case 3: return ((N(2) ? 7u : 23u) << 26) | (rs << 21);
			case 4: return (1u << 26) | (rs << 21) | (N(4) << 16);
			case 5: case 6: case 7: return (17u << 26) | (8u << 21) | (N(4) << 16);
			default: return (4u << 26) | (rs << 21) | (rs << 16);
			}
		}
		void Programa(u32 dir, u32 funciones)
		{
			base = dir;
			cod.clear();
			arreglos.clear();
			inicio.clear();
			const u32 k = 2 + N(9);
			auto llama = [&]() {
				const u32 f = funciones + N(4) * 0x1000;
				if(N(2)) cod.push_back((3u << 26) | (f >> 2));
				else if(N(3) == 0)
				{
					//Por registro, a una función hasta cierta vuelta y a otra después (v0.136.0)
					cod.push_back((10u << 26) | (27u << 21) | (26u << 16) | N(40));	//SLTI
					cod.push_back((26u << 16) | (26u << 11) | (12u << 6));	//SLL
					cod.push_back(Ori(26, 0x8000 | (N(2) << 13)));
					cod.push_back(Lui(5, funciones));
					cod.push_back((26u << 21) | (5u << 16) | (26u << 11) | 0x21);	//ADDU
					cod.push_back((26u << 21) | (31u << 11) | 9);
				}
				else { cod.push_back(Lui(26, f)); cod.push_back(Ori(26, f)); cod.push_back((26u << 21) | ((N(3) ? 31u : 5u) << 11) | 9); if(RD(cod.back()) == 5) cod.back() |= 31u << 11; }
				cod.push_back(Una());
			};
			for(u32 i = 0; i < k; i++)
			{
				inicio.push_back(static_cast<u32>(cod.size()));
				Trozo(N(N(3) ? 7 : 20));
				if(N(5) == 0) Bucle();
				const u32 d = i + 1 + N(std::min(4u, k - i));
				switch(N(11))
				{
				case 0: break;
				case 1: case 2: case 3: case 4: arreglos.push_back({static_cast<u32>(cod.size()), d, 0}); cod.push_back(Cond()); cod.push_back(Una()); break;
				case 5: case 6: case 7:
					cod.push_back((9u << 26) | (27u << 21) | (27u << 16) | 0xFFFF);
					arreglos.push_back({static_cast<u32>(cod.size()), N(i + 1), 0});
					cod.push_back(Cond(27));
					cod.push_back(Una());
					break;
				case 8: arreglos.push_back({static_cast<u32>(cod.size()), d, 1}); cod.push_back(2u << 26); cod.push_back(Una()); break;
				case 9: llama(); break;
				default:
					arreglos.push_back({static_cast<u32>(cod.size()), d, 2});
					cod.push_back(0); cod.push_back(0);
					Trozo(N(3));
					cod.push_back((26u << 21) | 8);
					cod.push_back(Una());
				}
			}
			inicio.push_back(static_cast<u32>(cod.size()));
			cod.push_back((2u << 26) | (0x0A000000 >> 2));
			cod.push_back(Una());
			Arregla();
		}
		void Arregla()
		{
			for(auto& a : arreglos)
			{
				const u32 d = inicio[std::min<size_t>(a.bloque, inicio.size() - 1)];
				if(a.clase == 0) cod[a.donde] |= (d - a.donde - 1) & 0xFFFF;
				else if(a.clase == 1) cod[a.donde] |= (base + d * 4) >> 2;
				else { cod[a.donde] = Lui(26, base + d * 4); cod[a.donde + 1] = Ori(26, base + d * 4); }
			}
		}
		void Funcion(u32 dir, u32 otra)
		{
			base = dir;
			cod.clear();
			arreglos.clear();
			inicio.clear();
			if(otra) cod.push_back((63u << 26) | (30u << 21) | (31u << 16) | (dir >> 8 & 0xF0));
			const u32 k = 1 + N(4);
			for(u32 i = 0; i < k; i++)
			{
				inicio.push_back(static_cast<u32>(cod.size()));
				Trozo(N(8));
				if(N(3)) { arreglos.push_back({static_cast<u32>(cod.size()), i + 1 + N(2), 0}); cod.push_back(Cond()); cod.push_back(Una()); }
				if(otra && N(2)) { cod.push_back((3u << 26) | (otra >> 2)); cod.push_back(Una()); }
			}
			inicio.push_back(static_cast<u32>(cod.size()));
			if(otra) cod.push_back((55u << 26) | (30u << 21) | (31u << 16) | (dir >> 8 & 0xF0));
			//Vuelve una instrucción más allá: la vuelta de una función en línea no siempre es la suya (v0.116.0)
			if(N(20) == 0) cod.push_back((9u << 26) | (31u << 21) | (31u << 16) | 4);
			Trozo(N(3));
			cod.push_back((31u << 21) | 8);
			cod.push_back(Una());
			Arregla();
		}
		void Pon() const { memcpy(g_ram + base, cod.data(), cod.size() * 4); }
		u32 Decimal()
		{
			switch(suave ? 11 : N(12))
			{
			case 0: return R();
			case 1: return N(2) << 31;
			case 2: return 0x7F800000 | (R() & 0x807FFFFF);
			case 3: return R() & 0x807FFFFF;
			case 4: return 0x7F7FFFFF | (R() & 0x80000000);
			default: { const float f = (static_cast<s32>(R()) >> N(28)) / (suave ? 1048576.0f : 256.0f); u32 v; memcpy(&v, &f, 4); return v; }
			}
		}
		void Estado(MIPSSTATE& e)
		{
			e.nGPR[0] = {};
			e.nCOP2[0] = {};
			e.nCOP2[0].nV3 = 0x3F800000;
			for(u32 r = 1; r < 32; r++)
			{
				u32* p = e.nGPR[r].nV;
				for(u32 i = 0; i < 4; i++) p[i] = N(3) ? R() : R() >> N(32);
				if(N(3)) p[1] = static_cast<u32>(static_cast<s32>(p[0]) >> 31);
				if(N(6) == 0) p[0] = p[1] = 0;
			}
			for(u32 r = 0; r < 32; r++) e.nCOP1[r] = Decimal();
			e.nCOP1A = Decimal();
			for(u32 r = 1; r < 32; r++) for(u32 i = 0; i < 4; i++) e.nCOP2[r].nV[i] = Decimal();
			for(u32 i = 0; i < 4; i++) { e.nCOP2A.nV[i] = Decimal(); e.nLO[i & 1] = R(); e.nHI[i & 1] = R(); e.nLO1[i & 1] = R(); e.nHI1[i & 1] = R(); }
			for(u32 i = 1; i < 16; i++) e.nCOP2VI[i] = R() & 0xFFFF;
			e.nCOP2Q = e.pipeQ.heldValue = Decimal();
			e.pipeQ.counter = 0;
			e.nCOP2I = Decimal();
			e.nSA = N(16) * 8;
			e.nGPR[27] = {};
			e.nGPR[27].nV0 = N(40);
			e.nGPR[28] = {};
			e.nGPR[28].nV0 = 0x300000 + (N(3) ? N(0x100) * 16 : 0xE00 + N(32) * 16);
			e.nGPR[29] = {};
			e.nGPR[29].nV0 = 0x70000000 + N(0x100) * 16;
			e.nGPR[30] = {};
			e.nGPR[30].nV0 = 0x303000;
		}
	};
	static void Lista(const std::vector<u32>& c, u32 base)
	{
		for(size_t i = 0; i < c.size(); i++)
		{
			const u32 op = c[i];
			if(!op) continue;
			const Id id = Decodifica(op);
			printf("   %08x %08x %-8s rs%u rt%u rd%u sa%u dest%x", static_cast<unsigned>(base + i * 4), op, g_nombres[id], RS(op), RT(op), RD(op), SA(op), (op >> 21) & 15);
			if(EsSalto(id) && id != I_JR && id != I_JALR) printf(" -> %08x", Destino(id, op, static_cast<u32>(base + i * 4)));
			printf("\n");
		}
	}
	extern std::unordered_map<u32, u32> g_quien[11];
	extern std::vector<std::unique_ptr<Region>> g_regiones;
	//Cuántas veces se ha hecho cada bloque en el intérprete, agrupado: el número que más se repite dice cuántas
	//imágenes ha preparado el juego en ese tiempo
	void Veces()
	{
		std::unordered_map<u32, u32> h;
		for(auto& q : g_quien[0])
			if(Bloque* b = BuscaBloque(DirCodigo(q.first))) if(b->n) h[q.second / b->n]++;
		std::vector<std::pair<u32, u32>> v;
		for(auto& x : h) v.push_back({x.second, x.first});
		std::sort(v.rbegin(), v.rend());
		printf("  veces (bloques):");
		for(size_t i = 0; i < 16 && i < v.size(); i++) printf(" %u (%u)", v[i].second, v[i].first);
		printf("\n");
	}

	//Con todo en el intérprete: a qué funciones se llama y cómo son (v0.115.0)
	void Llamadas(u32 campos)
	{
		//De dónde salen las entradas de las regiones: funciones, vueltas de una llamada (al salir a mitad) u otras
		{
			std::unordered_set<u32> destinos;
			for(auto& q : g_quien[0])
				if(Bloque* b = BuscaBloque(DirCodigo(q.first)); b && b->salto >= 0 && b->ins[b->salto].id == I_JAL)
					destinos.insert(Destino(I_JAL, b->ins[b->salto].op, q.first + b->salto * 4));
			u32 cuantas[3] = {}, instr[3] = {};
			double veces[3] = {};
			std::unordered_map<u32, u32> copias;
			for(auto& r : g_regiones)
			{
				if(!r->viva) continue;
				const u32 antes = r->entrada >= 8 && r->entrada < TAM_RAM ? *reinterpret_cast<const u32*>(g_ram + r->entrada - 8) : 0;
				const int c = destinos.count(r->virt) ? 0 : (antes >> 26) == 3 || ((antes >> 26) == 0 && (antes & 0x3F) == 9) ? 1 : 2;
				cuantas[c]++;
				instr[c] += r->instrucciones;
				if(auto it = g_quien[1].find(r->virt); it != g_quien[1].end()) veces[c] += it->second;
				for(auto& [ini, fin] : r->tramos) for(u32 d = ini; d < fin; d += 4) copias[d]++;
			}
			printf("  regiones: de funciones %u (%u mil instr, %.0f entradas), de vueltas %u (%u mil, %.0f), otras %u (%u mil, %.0f); instrucciones distintas %zu mil\n",
			    cuantas[0], instr[0] / 1000, veces[0] / campos, cuantas[1], instr[1] / 1000, veces[1] / campos, cuantas[2], instr[2] / 1000, veces[2] / campos, copias.size() / 1000);
		}
		std::unordered_map<u32, double> veces;	//de cada bloque
		double instr = 0;
		for(auto& q : g_quien[0])
			if(Bloque* b = BuscaBloque(DirCodigo(q.first))) if(b->n) { veces[q.first] = static_cast<double>(q.second) / b->n; instr += q.second; }
		struct F { double llamadas = 0; u32 n = 0, bloques = 0; bool hoja = true; double dentro = 0; };
		std::unordered_map<u32, F> f;
		double jal = 0, jalr = 0, jr = 0, sola = 0, deCuantos[8] = {};
		std::unordered_map<u32, double> aUna;	//funciones a las que se llama por registro desde un sitio que siempre llama a la misma
		for(auto& [pc, v] : veces)
		{
			Bloque* b = BuscaBloque(DirCodigo(pc));
			if(b->salto < 0) continue;
			const Ins& i = b->ins[b->salto];
			if(i.id == I_JAL) { jal += v; f[Destino(I_JAL, i.op, pc + b->salto * 4)].llamadas += v; }
			else if(i.id == I_JALR)
			{
				jalr += v;
				deCuantos[std::min<size_t>(b->destinos.size(), 7)] += v;
				if(b->destinos.size() == 1) { sola += v; aUna[b->destinos[0]] += v; }
			}
			else if(i.id == I_JR && RS(i.op) != 31) jr += v;
		}
		for(auto& [dir, x] : f)
		{
			std::vector<u32> cola{dir};
			std::unordered_set<u32> vistos{dir};
			for(size_t q = 0; q < cola.size() && x.n < 400; q++)
			{
				Bloque* b = BuscaBloque(DirCodigo(cola[q]));
				if(!b) continue;	//no se ha ejecutado
				x.n += b->n;
				x.bloques++;
				x.dentro += veces[cola[q]] * b->n;
				auto va = [&](u32 d) { if(vistos.insert(d).second) cola.push_back(d); };
				const u32 sigue = cola[q] + b->n * 4;
				if(b->salto < 0) { if(g_usos[b->ins[b->n - 1].id] & CORTA) x.hoja = false; else va(sigue); continue; }
				const Ins& i = b->ins[b->salto];
				if(i.id == I_JAL || i.id == I_JALR) { x.hoja = false; va(sigue); }
				else if(i.id == I_JR) { if(RS(i.op) != 31) x.hoja = false; }
				else { va(Destino(static_cast<Id>(i.id), i.op, cola[q] + b->salto * 4)); if(i.id != I_J) va(sigue); }
			}
		}
		printf("  jalr con 1 a 6 destinos: %.0f %.0f %.0f %.0f %.0f %.0f\n", deCuantos[1] / campos, deCuantos[2] / campos, deCuantos[3] / campos, deCuantos[4] / campos, deCuantos[5] / campos, deCuantos[6] / campos);
		{
			double corta[4] = {};
			for(auto& [dir, v] : aUna)
			{
				u32 n = 0;
				bool hoja = true;
				for(u32 a = DirCodigo(dir); n < 200 && a < TAM_RAM; a += 4)
				{
					n++;
					const Id id = Decodifica(Palabra(a));
					if(id == I_JAL || id == I_JALR) hoja = false;
					if(id == I_JR) { n++; break; }
				}
				corta[n <= 8 ? 0 : n <= 32 ? 1 : 2] += v;
				if(hoja && n <= 32) corta[3] += v;
			}
			printf("  jalr siempre a la misma: hasta 8 instrucciones %.0f, hasta 32 %.0f, más largas %.0f; hojas cortas %.0f\n", corta[0] / campos, corta[1] / campos, corta[2] / campos, corta[3] / campos);
		}
		printf("  por campo: %.0f mil instrucciones, %.0f jal, %.0f jalr, %.0f saltos por registro; funciones %zu\n", instr / campos / 1000, jal / campos, jalr / campos, jr / campos, f.size());
		for(u32 tope : {8u, 16u, 32u, 64u, 128u, 400u})
		{
			double v = 0, d = 0; u32 cuantas = 0;
			for(auto& [dir, x] : f) if(x.hoja && x.n <= tope) { v += x.llamadas; d += x.dentro; cuantas++; }
			printf("  hojas de hasta %u: %u, %.0f llamadas (%.0f %%), %.0f mil instrucciones\n", tope, cuantas, v / campos, 100 * v / jal, d / campos / 1000);
			v = d = 0; cuantas = 0;
			for(auto& [dir, x] : f) if(x.n <= tope) { v += x.llamadas; d += x.dentro; cuantas++; }
			printf("  todas las de hasta %u: %u, %.0f llamadas (%.0f %%), %.0f mil instrucciones\n", tope, cuantas, v / campos, 100 * v / jal, d / campos / 1000);
		}
		//Qué instrucciones se hacen más
		std::unordered_map<std::string, double> clase;
		double escrituras = 0, segundas = 0, enPila = 0;
		double accesos[16] = {};	//por lo que ha visto el intérprete: 1, RAM; 2, la memoria rápida; 4, otra; 8, junto a código
		for(auto& [pc, v] : veces)
		{
			Bloque* b = BuscaBloque(DirCodigo(pc));
			u32 bases = 0;	//registros con los que ya se ha escrito en este bloque, sin cambiar desde entonces
			for(u32 i = 0; i < b->n; i++)
			{
				const Id id = static_cast<Id>(b->ins[i].id);
				clase[g_nombres[id]] += v;
				if(g_usos[id] & MEM) accesos[b->ins[i].visto & 15] += v;
				const u32 op = b->ins[i].op;
				const bool esc = id == I_SB || id == I_SH || id == I_SW || id == I_SD || id == I_SQ || id == I_SWC1 || id == I_SQC2;
				if(esc)
				{
					escrituras += v;
					if(bases & (1u << RS(op))) segundas += v;
					if(RS(op) == 29) enPila += v;
					bases |= 1u << RS(op);
				}
				Usos u;
				if(!EsSalto(id)) UsosDe(id, op, u);
				bases &= ~static_cast<u32>(u.toca.g);
			}
		}
		std::vector<std::pair<double, std::string>> lc;
		for(auto& [c, v] : clase) lc.push_back({v, c});
		std::sort(lc.rbegin(), lc.rend());
		printf("  mezcla:");
		for(size_t i = 0; i < lc.size() && i < 44; i++) printf(" %s %.1f%%", lc[i].second.c_str(), 100 * lc[i].first / instr);
		printf("\n  escrituras %.0f mil por campo; con la base de otra del mismo bloque %.0f %%, en la pila %.0f %%\n", escrituras / campos / 1000, 100 * segundas / escrituras, 100 * enPila / escrituras);
		printf("  accesos, en miles por campo:");
		for(u32 i = 0; i < 16; i++) if(accesos[i] > 0) printf(" %u: %.0f", i, accesos[i] / campos / 1000);
		printf("\n");
		std::vector<std::pair<double, u32>> l;
		for(auto& [dir, x] : f) l.push_back({x.llamadas, dir});
		std::sort(l.rbegin(), l.rend());
		for(size_t i = 0; i < 40 && i < l.size(); i++) { auto& x = f[l[i].second]; printf("   %08x %7.0f %s %u instr %u bloques\n", static_cast<unsigned>(l[i].second), l[i].first / campos, x.hoja ? "hoja" : "    ", x.n, x.bloques); }
	}

	u32 PruebaAzar(u32 semilla, u32 cuantas, u32 enseña)
	{
		auto& e = g_ctx->m_State;
		static MIPSSTATE antes, uno, dos;
		static u8 mem[3][0x8000];
		auto saca = [&](u8* d) { memcpy(d, g_ram + 0x300000, 0x4000); for(u32 i = 0; i < 0x4000; i++) d[0x4000 + i] = static_cast<u8*>(g_ctx->m_pageLookup[(0x70000000 + i) >> 12])[i & 0xFFF]; };
		auto mete = [&](const u8* d) { memcpy(g_ram + 0x300000, d, 0x4000); for(u32 i = 0; i < 0x4000; i++) static_cast<u8*>(g_ctx->m_pageLookupWrite[(0x70000000 + i) >> 12])[i & 0xFFF] = d[0x4000 + i]; };
		u32 mal = 0, sinFin = 0;
		const Opciones op = g_opciones;
		for(u32 s = semilla; s < semilla + cuantas; s++)
		{
			Azar a;
			a.x = s * 2654435761u + 12345;
			for(u32 i = 0; i < 8; i++) a.R();
			a.banderas = g_banderasVu = s & 1;
			a.suave = !(op.exacto & 1);
			std::vector<std::pair<std::vector<u32>, u32>> lista;
			Limpia(0x200000, 0x210000);
			for(u32 f = 0; f < 4; f++) { a.Funcion(0x208000 + f * 0x1000, f < 2 ? 0x20A000 + f * 0x1000 : 0); a.Pon(); lista.push_back({a.cod, a.base}); }
			a.Programa(0x200000, 0x208000);
			a.Pon();
			lista.push_back({a.cod, a.base});
			antes = e;
			antes.nHasException = 0;
			antes.nDelayedJumpAddr = MIPS_INVALID_PC;
			a.Estado(antes);
			antes.nPC = 0x200000;
			for(u32 i = 0; i < sizeof(mem[0]); i += 4) { const u32 v = a.suave ? a.Decimal() : a.R(); memcpy(mem[0] + i, &v, 4); }
			s64 c1, c2;
			bool fin = false, cero = false;
			const u32 umbral = 1 + a.N(3);
			//Un número fuera de rango que se ha acotado antes de tiempo (EstadoDeEntrada)
			auto Tolera = [&]() {
				const bool exacto = g_opciones.exacto & 1;
				auto par = [&](u32& x, u32 y) { if(((x ^ y) & 0xFF800000) == 0 && (x & 0x7F800000) <= 0x00800000 && (x - y + 64) < 129) x = y; if((!exacto || (x & 0x7FFFFFFF) == 0x7F800000 || (x & 0x7FFFFFFF) == 0x7FC00000) && (x & 0x7F800000) == 0x7F800000 && y == (0x7F7FFFFF | (x & 0x80000000))) x = y; };
				u32* x = reinterpret_cast<u32*>(&uno); const u32* y = reinterpret_cast<const u32*>(&dos);
				for(u32 i = offsetof(MIPSSTATE, nCOP1) / 4; i < offsetof(MIPSSTATE, nCOP2R) / 4; i++) par(x[i], y[i]);
				for(u32 i = 0; i < sizeof(mem[1]); i += 4) par(*reinterpret_cast<u32*>(mem[1] + i), *reinterpret_cast<const u32*>(mem[2] + i));
			};
			//Devuelve si sale distinto
			auto prueba = [&]() {
				Limpia(0x200000, 0x210000);
				for(auto& l : lista) memcpy(g_ram + l.second, l.first.data(), l.first.size() * 4);
				mete(mem[0]);
				e = antes;
				g_opciones.umbral = 0x7FFFFFFF;
				if(!AzarCorre(0x0A000000, false, s, c1)) { sinFin++; return false; }
				uno = e;
				saca(mem[1]);
				if(e.nGPR[0].nV0 | e.nGPR[0].nV1 | e.nGPR[0].nV2 | e.nGPR[0].nV3 | e.nCOP2[0].nV0 | e.nCOP2[0].nV1 | e.nCOP2[0].nV2 | (e.nCOP2[0].nV3 ^ 0x3F800000)) { cero = true; return true; }
				mete(mem[0]);
				e = antes;
				g_opciones.umbral = umbral;
				//Al momento o en tandas de varias por módulo (v0.112.0)
				g_opciones.lote = 1 + s % 5;
				g_opciones.esperaLote = 2;
				g_opciones.dentro = 1 + (s & 2);
				fin = AzarCorre(0x0A000000, true, s + 77, c2);
				dos = e;
				saca(mem[2]);
				uno.nDelayedJumpAddr = dos.nDelayedJumpAddr = 0;
				uno.cycleQuota = dos.cycleQuota = 0;
				uno.nCOP2T = dos.nCOP2T;
				uno.nCOP2[32] = dos.nCOP2[32];	//donde el intérprete escribe lo que iba a VF0
				Tolera();
				return !(fin && c1 == c2 && !memcmp(&uno, &dos, sizeof(uno)) && !memcmp(mem[1], mem[2], sizeof(mem[1])));
			};
			if(!prueba()) continue;
			//Lo primero que ha salido distinto, por si al quitar instrucciones deja de pasar
			{
				const u32* x = reinterpret_cast<const u32*>(&uno); const u32* y = reinterpret_cast<const u32*>(&dos);
				printf("semilla %u, entera:%s ciclos %lld y %lld", s, fin ? "" : " no acaba,", c1, c2);
				u32 n = 0;
				for(u32 i = 0; i < sizeof(uno) / 4 && n < 6; i++) if(x[i] != y[i]) { n++; printf("; +%x %08x %08x", i * 4, x[i], y[i]); }
				for(u32 i = 0; i < sizeof(mem[1]) && n < 10; i += 4) if(memcmp(mem[1] + i, mem[2] + i, 4)) { n++; printf("; memoria %x %08x %08x", i, *reinterpret_cast<u32*>(mem[1] + i), *reinterpret_cast<u32*>(mem[2] + i)); }
				printf("\n");
			}
			if(mal++ >= enseña) continue;
			//Se quita lo que sobra
			const u32 sinFinAntes = sinFin;
			for(int vuelta = 0; vuelta < 2 && sinFin < sinFinAntes + 40; vuelta++)
			{
				bool quita = false;
				for(auto& l : lista)
					for(auto& w : l.first)
						if(w && w != 0x277BFFFF && w != 0x03E00008)
						{
							const u32 antes1 = w;
							w = 0;
							if(prueba()) quita = true; else w = antes1;
						}
				if(!quita) break;
			}
			g_vuelca = 1;
			if(!prueba()) printf("(ya no sale distinto)\n");
			g_vuelca = 0;
			printf("--- semilla %u: %s ciclos %lld y %lld\n", s, cero ? "cambia r0 o vf0" : fin ? "" : "no acaba", c1, c2);
			const u32* x = reinterpret_cast<const u32*>(&uno); const u32* y = reinterpret_cast<const u32*>(&dos); const u32* z = reinterpret_cast<const u32*>(&antes);
			for(u32 i = 0; i < sizeof(uno) / 4; i++)
				if(x[i] != y[i])
				{
					const u32 o = i * 4;
					char n[40];
					if(o >= offsetof(MIPSSTATE, nGPR) && o < offsetof(MIPSSTATE, nHI)) sprintf(n, "r%u.%u", (o - (u32)offsetof(MIPSSTATE, nGPR)) / 16, (o / 4) & 3);
					else if(o >= offsetof(MIPSSTATE, nCOP1) && o < offsetof(MIPSSTATE, nCOP1A)) sprintf(n, "f%u", (o - (u32)offsetof(MIPSSTATE, nCOP1)) / 4);
					else if(o >= offsetof(MIPSSTATE, nCOP2) && o < offsetof(MIPSSTATE, nCOP2A)) sprintf(n, "vf%u.%u", (o - (u32)offsetof(MIPSSTATE, nCOP2)) / 16, (o / 4) & 3);
					else if(o >= offsetof(MIPSSTATE, nCOP2VI) && o < offsetof(MIPSSTATE, nCOP2VI) + 64) sprintf(n, "vi%u", (o - (u32)offsetof(MIPSSTATE, nCOP2VI)) / 4);
					else sprintf(n, "+%x%s", o, o == offsetof(MIPSSTATE, nCOP1A) ? " ACC" : o == offsetof(MIPSSTATE, nFCSR) ? " FCSR" : o == offsetof(MIPSSTATE, nCOP2Q) ? " Q" : o == offsetof(MIPSSTATE, nCOP2I) ? " I" : o >= offsetof(MIPSSTATE, nCOP2A) && o < offsetof(MIPSSTATE, nCOP2A) + 16 ? " VACC" : o == offsetof(MIPSSTATE, nCOP2SF) ? " SF" : o == offsetof(MIPSSTATE, nCOP2MF) ? " MF" : o == offsetof(MIPSSTATE, nCOP2CF) ? " CF" : o == offsetof(MIPSSTATE, nCOP2R) ? " R" : "");
					printf("     %s: antes %08x, intérprete %08x, región %08x\n", n, z[i], x[i], y[i]);
				}
			u32 cu = 0;
			for(u32 i = 0; i < sizeof(mem[1]) && cu < 8; i++) if(mem[1][i] != mem[2][i]) { cu++; printf("     memoria %x (%x): %02x y %02x\n", i, i < 0x4000 ? 0x300000 + i : 0x70000000 + i - 0x4000, mem[1][i], mem[2][i]); }
			for(auto& l : lista) Lista(l.first, l.second);
		}
		g_opciones = op;
		g_banderasVu = op.banderas;
		printf("azar: %u programas, %u mal, %u sin acabar\n", cuantas, mal, sinFin);
		return mal;
	}
