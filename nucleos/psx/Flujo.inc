/* Dentro de Traduccion (Traductor.cpp): descubre la región, la ordena y escribe su función. Como el del EE. */

    /// Lo que se suma a los ciclos para que también salgan las funciones que han llamado a esta
    static constexpr s64 CORTE = 1ll << 60;

    //---- Descubrir el código ----

    /// BAL: BGEZAL con el registro 0, una llamada relativa
    static bool EsBal(u32 op) { return OP(op) == 1 && RT(op) == 17 && !RS(op); }
    bool Decodifica(Nodo& x) {
        if (!(x.cod = Codigo_(x.dir))) return false;
        const u32 f = x.dir & 0x1FFFFFFF;
        const u32 quedan = (f < 0x800000 ? 0x200000 - (f & 0x1FFFFF) : 0x80000 - (f - 0x1FC00000)) / 4;
        const bool cop2 = (R.CP0.n.SR & (1u << 30)) || g_cambiosCop2 >= 16;
        for (u32 i = 0; i < quedan; i++) {
            const u32 op = x.cod[i];
            const Usos u = UsosDe(op);
            const bool rara = !u.conocida || (OP(op) == 18 && !cop2);
            if (EsSalto(op)) {
                if (!u.salto || i + 1 >= quedan) return false;
                if (OP(op) == 1 && (RT(op) == 16 || RT(op) == 17) && !EsBal(op)) return false;
                const u32 h = x.cod[i + 1];
                if (EsSalto(h) || !UsosDe(h).conocida || (OP(h) == 18 && !cop2)) return false;
                x.salto = static_cast<s32>(i);
                x.n = i + 2;
                return true;
            }
            if (rara) {
                x.n = i + 1;
                x.fin = F_RARA;
                return true;
            }
            if (i >= 160 && !u.carga) {
                x.n = i + 1;
                x.fin = F_CAE;
                return true;
            }
        }
        return false;
    }
    bool Descubre(u32 entrada) {
        std::unordered_map<u32, s32> num;
        std::vector<s32> cola;
        auto nodo = [&](u32 dir) {
            auto it = num.find(dir);
            if (it != num.end()) return it->second;
            const s32 k = static_cast<s32>(n.size());
            n.emplace_back();
            n[k].dir = dir;
            if (dir == R.biosBranchCheck && k) { n[k].fuera = true; return k; }
#ifdef PUCHI_PSX_DIAG
            if (dir == g_parar) { n[k].fuera = true; return k; }
#endif
            if (dir != R.biosBranchCheck) num.emplace(dir, k);
            cola.push_back(k);
            return k;
        };
        nodo(entrada);
        for (size_t q = 0; q < cola.size(); q++) {
            const s32 k = cola[q];
            if (!Decodifica(n[k]) || (q && total + n[k].n > g_o.maxInstrucciones)) { n[k].fuera = true; continue; }
            total += n[k].n;
            const u32 dir = n[k].dir, sigue = dir + n[k].n * 4;
            if (n[k].salto < 0) {
                if (n[k].fin == F_CAE) { const s32 x = nodo(sigue); n[k].cae = x; }
                continue;
            }
            const u32 op = n[k].cod[n[k].salto], pc = dir + static_cast<u32>(n[k].salto) * 4;
            switch (OP(op)) {
            case 0:
                if (FN(op) == 9) { n[k].fin = F_LLAMA_R; const s32 x = nodo(sigue); n[k].cae = x; break; }
                n[k].fin = F_REGISTRO;
                if (RS(op) != 31)
                    if (auto it = g_saltos.find(pc); it != g_saltos.end())
                        for (u32 d : it->second)
                            if (((d ^ dir) & 0xFFE00000) == 0) { const s32 x = nodo(d); n[k].casos.push_back(x); }
                break;
            case 2: { n[k].fin = F_SALTA; const s32 x = nodo(Destino(op, pc)); n[k].salta = x; } break;
            case 3: { n[k].fin = F_LLAMA; const s32 x = nodo(sigue); n[k].cae = x; } break;
            default: {
                if (EsBal(op)) { n[k].fin = F_LLAMA; const s32 x = nodo(sigue); n[k].cae = x; break; }
                const bool siempre = (OP(op) == 4 && RS(op) == RT(op)) || ((OP(op) == 6 || (OP(op) == 1 && (RT(op) & 1))) && !RS(op));
                n[k].fin = siempre ? F_SALTA : F_COND;
                const s32 x = nodo(Destino(op, pc));
                n[k].salta = x;
                if (!siempre) { const s32 y = nodo(sigue); n[k].cae = y; }
            }
            }
        }
        return !n[0].fuera;
    }

    //---- Orden, dominadores y bucles ----

    void Siguientes(Nodo& x) {
        x.sig.clear();
        auto pon = [&](s32 k) {
            if (k < 0 || n[k].fuera) return;
            if (std::find(x.sig.begin(), x.sig.end(), k) == x.sig.end()) x.sig.push_back(k);
        };
        pon(x.salta);
        pon(x.cae);
        for (s32 k : x.casos) pon(k);
    }
    bool Domina(s32 a, s32 b) const {
        while (n[b].orden > n[a].orden) b = n[b].idom;
        return a == b;
    }
    s32 Salida(s32 k) {
        n.emplace_back();
        n.back().dir = n[k].dir;
        n.back().fuera = true;
        return static_cast<s32>(n.size() - 1);
    }
    void Ordena() {
        for (;;) {
            for (auto& x : n) {
                x.orden = x.idom = -1;
                x.ant.clear();
                x.hijos.clear();
                x.llegadas = 0;
                x.cabecera = x.encuentro = false;
            }
            for (auto& x : n) if (!x.fuera) Siguientes(x);
            rpo.clear();
            std::vector<std::pair<s32, u32>> p{{0, 0}};
            std::vector<u8> visto(n.size());
            visto[0] = 1;
            while (!p.empty()) {
                auto& [k, i] = p.back();
                if (i < n[k].sig.size()) {
                    const s32 x = n[k].sig[i++];
                    if (!visto[x]) { visto[x] = 1; p.push_back({x, 0}); }
                } else { rpo.push_back(k); p.pop_back(); }
            }
            std::reverse(rpo.begin(), rpo.end());
            for (size_t i = 0; i < rpo.size(); i++) n[rpo[i]].orden = static_cast<s32>(i);
            for (s32 k : rpo) for (s32 x : n[k].sig) n[x].ant.push_back(k);
            n[0].idom = 0;
            for (bool cambia = true; cambia;) {
                cambia = false;
                for (size_t i = 1; i < rpo.size(); i++) {
                    Nodo& x = n[rpo[i]];
                    s32 d = -1;
                    for (s32 a : x.ant) {
                        if (n[a].idom < 0) continue;
                        if (d < 0) { d = a; continue; }
                        s32 u = a, v = d;
                        while (u != v) {
                            while (n[u].orden > n[v].orden) u = n[u].idom;
                            while (n[v].orden > n[u].orden) v = n[v].idom;
                        }
                        d = u;
                    }
                    if (d != x.idom) { x.idom = d; cambia = true; }
                }
            }
            //Caminos hacia atrás a un sitio que no los domina (dos entradas en un bucle): por fuera
            bool raro = false;
            for (size_t i = 0; i < rpo.size() && !raro; i++) {
                const s32 k = rpo[i];
                for (s32 x : n[k].sig)
                    if (n[x].orden <= n[k].orden && !Domina(x, k)) {
                        const s32 f = Salida(x);
                        Nodo& y = n[k];
                        if (y.salta == x) y.salta = f;
                        if (y.cae == x) y.cae = f;
                        for (s32& z : y.casos) if (z == x) z = f;
                        raro = true;
                        break;
                    }
            }
            if (!raro) break;
        }
        for (s32 k : rpo) {
            Nodo& x = n[k];
            std::vector<s32> todos = x.casos;
            if (x.salta >= 0) todos.push_back(x.salta);
            if (x.cae >= 0) todos.push_back(x.cae);
            for (s32 y : todos) {
                if (n[y].fuera) continue;
                if (n[y].orden <= x.orden) n[y].cabecera = true;
                else n[y].llegadas++;    //los dos lados de una condición al mismo sitio cuentan como dos
            }
        }
        for (size_t i = 1; i < rpo.size(); i++) {
            Nodo& x = n[rpo[i]];
            x.encuentro = x.llegadas >= 2;
            if (x.encuentro) n[x.idom].hijos.push_back(rpo[i]);
        }
    }

    //---- Qué registros hacen falta ----

    /// 1, lee las banderas del GTE; 2, las pisa
    static u32 Banderas(u32 i) {
        if (OP(i) != 18) return 0;
        if (RS(i) & 16) return gteGetHandler(i) ? 2 : 0;
        if (RD(i) != 31) return 0;
        return RS(i) == 2 ? 1 : RS(i) == 6 ? 2 : 0;
    }
    bool BanderasDespues(const Nodo& x) const {
        if (x.fin == F_RARA || x.fin == F_REGISTRO || x.llama) return true;
        for (s32 y : {x.salta, x.cae})
            if (y >= 0 && (n[y].fuera || n[y].bandLee || (!n[y].bandMata && n[y].bandViva))) return true;
        return false;
    }

    bool BanderasVivas(const Nodo& x, u32 i) const {
        for (; i < x.n; i++)
            if (const u32 f = Banderas(x.cod[i])) return f == 1;
        return x.bandViva;
    }
    void Resume() {
        for (s32 k : rpo) {
            Nodo& x = n[k];
            x.llama = x.fin == F_LLAMA || x.fin == F_LLAMA_R;
            for (u32 i = x.n; i-- > 0;) {
                const Usos u = UsosDe(x.cod[i]);
                x.lee = (x.lee & ~u.escribe) | u.lee;
                x.mata |= u.escribe;
                x.toca |= u.escribe;
                if (OP(x.cod[i]) == 0 && FN(x.cod[i]) >= 24 && FN(x.cod[i]) <= 27) x.toca |= 1ull << LO | 1ull << HI;
            }
        }
        for (bool cambia = true; cambia;) {
            cambia = false;
            for (size_t i = rpo.size(); i-- > 0;) {
                Nodo& x = n[rpo[i]];
                u64 u = 0;
                if (!x.llama) for (s32 y : x.sig) u |= n[y].usados;
                u = (u & ~x.mata) | x.lee;
                if (u != x.usados) { x.usados = u; cambia = true; }
            }
        }
        //Las banderas del GTE: si otra orden las pisa antes de que se lean, no hace falta calcularlas
        for (s32 k : rpo) {
            Nodo& x = n[k];
            for (u32 i = x.n; i-- > 0;) {
                const u32 f = Banderas(x.cod[i]);
                if (f == 2) { x.bandLee = false; x.bandMata = true; }
                if (f == 1) x.bandLee = true;
            }
        }
        for (bool cambia = true; cambia;) {
            cambia = false;
            for (size_t i = rpo.size(); i-- > 0;) {
                Nodo& x = n[rpo[i]];
                const bool v = BanderasDespues(x);
                if (v != x.bandViva) { x.bandViva = v; cambia = true; }
            }
        }
        for (s32 k : rpo) {
            Nodo& h = n[k];
            if (!h.cabecera) continue;
            std::vector<u8> dentro(n.size());
            std::vector<s32> p;
            dentro[k] = 1;
            for (s32 a : h.ant) if (n[a].orden >= h.orden && !dentro[a]) { dentro[a] = 1; p.push_back(a); }
            while (!p.empty()) {
                const s32 x = p.back();
                p.pop_back();
                for (s32 a : n[x].ant) if (!dentro[a]) { dentro[a] = 1; p.push_back(a); }
            }
            for (size_t i = 0; i < n.size(); i++)
                if (dentro[i]) {
                    h.bToca |= n[i].toca;
                    h.bUsa |= n[i].lee;
                    h.bLlama |= n[i].llama;
                }
        }
    }

    //---- Estado al entrar en un encuentro o en un bucle ----

    /// Lo que tienen ya en común varios caminos; si no hay nada, lo que conviene
    static void Fusiona(const std::vector<Estado*>& e, u64 usados, Estado& d) {
        d.EnMemoria();
        for (u32 r = 1; r < NR; r++) {
            u8 a = 0xFF;
            for (auto* x : e) a &= x->g[r];
            if (a & gK) for (auto* x : e) if (x->k[r] != e[0]->k[r]) a &= ~gK;
            if (!a) a = ((usados >> r) & 1) ? gL : gM;
            d.g[r] = a;
            if (a & gK) d.k[r] = e[0]->k[r];
        }
    }
    void EstadoDeEntrada(s32 k, bool final) {
        Nodo& x = n[k];
        if (x.fija) return;
        auto d = std::make_unique<Estado>();
        std::vector<Estado*> e, b;
        for (auto& p : x.llegan) e.push_back(p.get());
        for (auto& p : x.vuelven) b.push_back(p.get());
        if (!x.cabecera) Fusiona(e, x.usados, *d);
        else if (x.bLlama || e.empty()) d->EnMemoria();
        else {
            Fusiona(e, x.usados | x.bUsa, *d);
            for (u32 r = 1; r < NR; r++) {
                u8& m = d->g[r];
                if (!((x.bToca >> r) & 1)) {
                    //No cambia en el bucle: si se usa, cargado antes de empezar
                    if (((x.bUsa >> r) & 1) && !(m & (gL | gK))) m |= gL;
                    continue;
                }
                //Cambia: solo en su variable, salvo que el bucle lo deje siempre en la memoria (una división)
                bool enMem = final && !b.empty();
                for (auto* p : b) enMem &= (p->g[r] & (gM | gL | gK)) == gM;
                m = enMem ? gM : gL;
            }
        }
        x.entrada = std::move(d);
    }
    /// Deja los registros como los espera el sitio al que se va
    void Convierte(const Estado& d) {
        for (u32 r = 1; r < NR; r++) {
            const u8 q = d.g[r];
            if ((q & gM) && !(s.g[r] & gM)) Vuelca(r);
            if ((q & gL) && !(s.g[r] & gL)) {
                if (s.g[r] & gK) c->I(s.k[r]);
                else { c->I(0); c->M(W_L32, Dir(r)); }
                c->Pon(Var(r));
                s.g[r] |= gL;
            }
        }
    }

    //---- Salir de la región ----

    void Devuelve(bool corta) {
        c->Lee(V_D);
        if (corta) { c->L(CORTE); c->O(W_SUMA64); }
        c->O(W_VUELVE);
    }
    template<class Fn>
    void Sale(Fn&& dir, bool corta = false) {
        VuelcaTodo();
        SumaCiclos();
        c->I(Codigo::Alta(Puntero(&R.pc)));
        dir();
        c->M(W_E32, Codigo::Baja(Puntero(&R.pc)));
        Devuelve(corta);
    }
    void SaleA(u32 dir) { Sale([&]() { c->I(dir); }); }
    /// Si ya toca un suceso, sale después del salto, como el intérprete
    template<class Fn>
    void MiraCiclos(Fn&& dir) {
        SumaCiclos();
        c->Lee(V_D);
        c->L(0);
        c->O(W_GE_S64);
        Si();
        const Estado copia = s;
        Sale(dir);
        s = copia;
        Fin();
    }

    //---- Caminos ----

    struct Marca { u8 tipo; s32 nodo; };    //0 si, 1 bloque, 2 bucle
    std::vector<Marca> pila;
    u32 Prof(u8 tipo, s32 nodo) const {
        for (size_t i = pila.size(); i-- > 0;)
            if (pila[i].tipo == tipo && pila[i].nodo == nodo) return static_cast<u32>(pila.size() - 1 - i);
        return ~0u;
    }
    void Si() { c->O(W_SI, 0x40); pila.push_back({0, -1}); }
    void Fin() { c->O(W_FIN); pila.pop_back(); }

    void Arista(s32 de, s32 a) {
        Nodo& x = n[a];
        if (x.fuera) {
            //A mitad de un bloque partido: el siguiente trozo, desde el bucle de fuera
            if (n[de].fin == F_CAE) { PonMem(&g_salida, 1); Sale([&]() { c->I(x.dir); }, true); }
            else SaleA(x.dir);
            return;
        }
        const bool atras = x.orden <= n[de].orden;
        if (!atras && !x.encuentro && !x.cabecera) { Arbol(a); return; }
        SumaCiclos();
        if (pasada == 1) {
            (atras ? x.vuelven : x.llegan).push_back(std::make_unique<Estado>(s));
            if (!atras && !x.encuentro) {
                EstadoDeEntrada(a, false);
                s = *x.entrada;
                Arbol(a);
            } else c->O(W_BR, Prof(atras ? 2 : 1, a));
            return;
        }
        Convierte(*x.entrada);
        if (atras) c->O(W_BR, Prof(2, a));
        else if (x.encuentro) c->O(W_BR, Prof(1, a));
        else {
            s = *x.entrada;
            Arbol(a);
        }
    }
    void Arbol(s32 k) {
        Nodo& x = n[k];
        std::vector<s32> ys = x.hijos;
        std::sort(ys.begin(), ys.end(), [&](s32 a, s32 b) { return n[a].orden > n[b].orden; });
        if (x.cabecera) { c->O(W_BUCLE, 0x40); pila.push_back({2, k}); }
        for (s32 y : ys) { c->O(W_BLOQUE, 0x40); pila.push_back({1, y}); }
        Cuerpo(k);
        for (size_t i = ys.size(); i-- > 0;) {
            Fin();
            Nodo& y = n[ys[i]];
            if (pasada == 1) EstadoDeEntrada(ys[i], false);
            s = *y.entrada;
            pend = 0;
            Arbol(ys[i]);
        }
        if (x.cabecera) Fin();
    }

    //---- Un bloque y su salto ----

    void Condicion(u32 i) {
        const u32 rs = RS(i), rt = RT(i);
        switch (OP(i)) {
        case 4: case 5:
            if (!rs || !rt) { Lee(rs ? rs : rt); if (OP(i) == 4) c->O(W_EQZ); }
            else { Lee(rs); Lee(rt); c->O(OP(i) == 4 ? W_EQ : W_NE); }
            return;
        case 6: Lee(rs); c->I(0); c->O(W_LE_S); return;
        case 7: Lee(rs); c->I(0); c->O(W_GT_S); return;
        default: Lee(rs); c->I(0); c->O(rt & 1 ? W_GE_S : W_LT_S); return;
        }
    }
    /// El hueco del salto. False si la carga que lleva la ve la instrucción de destino con el valor viejo: ya se ha salido
    template<class Fn>
    bool Hueco(Nodo& x, std::initializer_list<u32> destinos, bool sabido, Fn&& dir) {
        const u32 h = static_cast<u32>(x.salto) + 1;
        if (Banderas(x.cod[h]) == 2) sinBanderas = !BanderasVivas(x, h + 1);
        Paso(x.cod[h], x.dir + h * 4, true, true);
        if (!pr) return true;
        bool ve = !sabido;
        for (u32 d : destinos) {
            const u32* q = Codigo_(d);
            ve |= !q || VeViejo(*q, pr);
        }
        if (!ve) { LlegaCarga(); return true; }
        if (!sabido) {
            //Según lo que haya allí
            SumaCiclos();
            c->I(pr);
            dir();
            c->L(0);
            Llama(A_VECARGA);
            c->O(W_BAJA);
            Si();
        }
        const Estado copia = s;
        const u32 r = pr;
        PonMem(&g_salida, 3);
        CargaAlInterprete(1);
        pr = 0;
        Sale(dir, true);
        if (sabido) return false;
        s = copia;
        pr = r;
        Fin();
        LlegaCarga();
        return true;
    }
    /// La casilla de la función que está en `t`
    void CasillaDeRegistro(u32 t) {
        c->Lee(t);
        c->I(0x80000000);
        c->O(W_RESTA);
        c->I(0x200000);
        c->O(W_LT_U);
        c->O(W_SI, I32);
        c->Lee(t);
        c->I(10);
        c->O(W_SHR_U);
        c->I(0x7FC);
        c->O(W_Y);
        c->M(W_L32, Puntero(g_mapa));
        c->Lee(t);
        c->I(0xFFC);
        c->O(W_Y);
        c->O(W_SUMA);
        c->M(W_L32, 0);
        c->O(W_SINO);
        c->I(static_cast<u32>(DirFalta()));
        c->O(W_FIN);
    }
    template<class D, class C>
    void Llamada(s32 k, u32 vuelta, D&& destino, C&& casilla) {
        MiraCiclos(destino);
        VuelcaTodo();
        OlvidaTodo();
        c->I(Codigo::Alta(Puntero(&R.pc)));
        destino();
        c->M(W_E32, Codigo::Baja(Puntero(&R.pc)));
        //Muchas llamadas una dentro de otra: se sale, y el bucle de fuera sigue por la función
        c->Lee(V_HONDO);
        c->I(48);
        c->O(W_GE_U);
        Si();
        Devuelve(false);
        Fin();
        c->Lee(V_D);
        c->Lee(V_HONDO);
        c->I(1);
        c->O(W_SUMA);
        casilla();
        c->O(W_LLAMA_IND, 0);
        c->U(0);
        c->PonYLee(V_D);
        c->L(0);
        c->O(W_GE_S64);
        c->I(0);
        c->M(W_L32, Puntero(&R.pc));
        c->I(vuelta);
        c->O(W_NE);
        c->O(W_O);
        Si();
        Devuelve(false);
        Fin();
        sinEspera = false;
        Arista(k, n[k].cae);
    }
    void Cuerpo(s32 k) {
        Nodo& x = n[k];
        pr = 0;
        sinEspera = false;
        const u32 hasta = x.salto >= 0 ? static_cast<u32>(x.salto) : x.n;
        for (u32 i = 0; i < hasta; i++) {
            const u32 op = x.cod[i], pc = x.dir + i * 4;
            if (x.fin == F_RARA && i + 1 == x.n) {
                pend++;
                if (pr) CargaAlInterprete(0);
                pr = 0;
                VuelcaTodo();
                c->I(op);
                c->I(pc);
                LeeD();
                Llama(A_RARA);
                c->L(CORTE);
                c->O(W_SUMA64);
                c->O(W_VUELVE);
                pend = 0;
                return;
            }
            const bool carga = UsosDe(op).carga;
            if (Banderas(op) == 2) sinBanderas = !BanderasVivas(x, i + 1);
            Paso(op, pc, false, carga && i + 1 < x.n && VeViejo(x.cod[i + 1], RT(op)));
        }
        if (x.salto < 0) { Arista(k, x.cae); return; }
        const u32 op = x.cod[x.salto], pc = x.dir + static_cast<u32>(x.salto) * 4;
        pend++;
        switch (x.fin) {
        case F_SALTA: {
            LlegaCarga();
            const u32 d = Destino(op, pc);
            if (!Hueco(x, {d}, true, [&]() { c->I(d); })) return;
            MiraCiclos([&]() { c->I(d); });
            Arista(k, x.salta);
            break;
        }
        case F_COND: {
            const u32 q = Tmp(T_JR), a = Destino(op, pc), b = pc + 8;
            Condicion(op);
            c->Pon(q);
            LlegaCarga();
            auto dir = [&]() { c->I(a); c->I(b); c->Lee(q); c->O(W_ELIGE); };
            if (!Hueco(x, {a, b}, true, dir)) return;
            MiraCiclos(dir);
            c->Lee(q);
            Si();
            const Estado copia = s;
            const bool se = sinEspera;
            Arista(k, x.salta);
            s = copia;
            sinEspera = se;
            pend = 0;
            Fin();
            Arista(k, x.cae);
            break;
        }
        case F_LLAMA: {
            LlegaCarga();
            const u32 d = Destino(op, pc);
            EscK(31, pc + 8);
            if (!Hueco(x, {d}, true, [&]() { c->I(d); })) return;
            const u32 cas = CasillaDe(d);
            Llamada(k, pc + 8, [&]() { c->I(d); }, [&]() { c->I(cas); });
            break;
        }
        case F_LLAMA_R: {
            const u32 t = Tmp(T_JR);
            Lee(RS(op));
            c->I(~3u);
            c->O(W_Y);
            c->Pon(t);
            LlegaCarga();
            EscK(RD(op), pc + 8);
            if (!Hueco(x, {}, false, [&]() { c->Lee(t); })) return;
            Llamada(k, pc + 8, [&]() { c->Lee(t); }, [&]() { CasillaDeRegistro(t); });
            break;
        }
        case F_REGISTRO: {
            const u32 t = Tmp(T_JR);
            Lee(RS(op));
            c->I(~3u);
            c->O(W_Y);
            c->Pon(t);
            LlegaCarga();
            if (!Hueco(x, {}, false, [&]() { c->Lee(t); })) return;
            bool dentro = false;
            for (s32 d : x.casos) dentro |= !n[d].fuera;
            if (dentro) {
                MiraCiclos([&]() { c->Lee(t); });
                for (s32 d : x.casos) {
                    if (n[d].fuera) continue;
                    c->Lee(t);
                    c->I(n[d].dir);
                    c->O(W_EQ);
                    Si();
                    const Estado copia = s;
                    Arista(k, d);
                    s = copia;
                    pend = 0;
                    Fin();
                }
            }
            if (RS(op) == 31) { Sale([&]() { c->Lee(t); }); break; }
            //Otro sitio de una tabla de saltos: se sigue por él y se devuelve lo que devuelva
            if (!dentro) MiraCiclos([&]() { c->Lee(t); });
            VuelcaTodo();
            c->I(Codigo::Alta(Puntero(&R.pc)));
            c->Lee(t);
            c->M(W_E32, Codigo::Baja(Puntero(&R.pc)));
            c->Lee(V_HONDO);
            c->I(48);
            c->O(W_GE_U);
            Si();
            Devuelve(false);
            Fin();
            c->Lee(V_D);
            c->Lee(V_HONDO);
            c->I(1);
            c->O(W_SUMA);
            CasillaDeRegistro(t);
            c->O(W_LLAMA_IND, 0);
            c->U(0);
            c->O(W_VUELVE);
            break;
        }
        default: break;
        }
    }

    //---- Las pasadas ----

    /// Una constante que un bucle espera al entrar y algún camino no trae
    bool Corrige() {
        bool cambia = false;
        for (s32 k : rpo) {
            Nodo& x = n[k];
            if (!x.cabecera) continue;
            Estado& d = *x.entrada;
            for (u32 r = 1; r < NR; r++) {
                if (!(d.g[r] & gK)) continue;
                bool igual = true;
                auto mira = [&](const Estado& p) { igual &= (p.g[r] & gK) && p.k[r] == d.k[r]; };
                for (auto& p : x.llegan) mira(*p);
                for (auto& p : x.vuelven) mira(*p);
                if (!igual) { d.g[r] = static_cast<u8>((d.g[r] & ~gK) | gL); cambia = true; }
            }
        }
        return cambia;
    }
    /// Primero, sin guardar el código: con qué registros se llega a cada encuentro y a cada bucle
    void Genera_() {
        Genera(1);
        bool bucles = false;
        for (s32 k : rpo) if (n[k].cabecera) { EstadoDeEntrada(k, true); n[k].fija = true; bucles = true; }
        for (int v = 0; bucles; v++) {
            for (s32 k : rpo) { n[k].llegan.clear(); n[k].vuelven.clear(); }
            Genera(1);
            if (!Corrige()) break;
            if (v == 8) for (s32 k : rpo) if (n[k].cabecera) n[k].entrada->EnMemoria();
        }
        Genera(2);
    }
    void Genera(int p) {
        pasada = p;
        cuerpo.b.clear();
        tipos.clear();
        for (auto& x : reg) x = ~0u;
        for (auto& x : temp) x = ~0u;
        pend = 0;
        pr = npr = 0;
        pila.clear();
        s.EnMemoria();
        if (n[0].cabecera) {
            if (p == 1) {
                n[0].llegan.push_back(std::make_unique<Estado>(s));
                EstadoDeEntrada(0, false);
            } else Convierte(*n[0].entrada);
            s = *n[0].entrada;
        }
        Arbol(0);
        c->O(W_INALCANZABLE);
        c->O(W_FIN);
    }
