// PuchiEmulator: parte de la clase Emisor (traductor.cpp). Las operaciones de
// la representación intermedia de un nodo.
// SPDX-License-Identifier: GPL-2.0-or-later

    // ==== Valores ===============================================================

    Val& De(const IR::Value& v) { return vals[v.GetInst()->GetName()]; }

    static void Constante(Codigo& s, u64 v, TipoW t) {
        switch (t) {
        case I32:
            s.I(static_cast<u32>(v));
            break;
        case I64:
            s.L(v);
            break;
        case F32:
            s.F(static_cast<u32>(v));
            break;
        case F64:
            s.D(v);
            break;
        default:
            s.Vector(v, 0);
            break;
        }
    }

    static void Convierte(Codigo& s, TipoW de, TipoW a) {
        if (de == a)
            return;
        switch (a) {
        case I32:
            if (de == F32) {
                s.O(W_I_COMO_F);
            } else if (de == V128) {
                s.VCarril(V_i32x4_extract, 0);
            } else {
                if (de == F64)
                    s.O(W_L_COMO_D);
                s.O(W_BAJA);
            }
            break;
        case I64:
            if (de == F64) {
                s.O(W_L_COMO_D);
            } else if (de == V128) {
                s.VCarril(V_i64x2_extract, 0);
            } else {
                if (de == F32)
                    s.O(W_I_COMO_F);
                s.O(W_EXT_U);
            }
            break;
        case F32:
            if (de == V128) {
                s.VCarril(V_f32x4_extract, 0);
            } else {
                if (de == F64)
                    s.O(W_L_COMO_D);
                if (de != I32)
                    s.O(W_BAJA);
                s.O(W_F_COMO_I);
            }
            break;
        case F64:
            if (de == V128) {
                s.VCarril(V_f64x2_extract, 0);
            } else {
                if (de == F32)
                    s.O(W_I_COMO_F);
                if (de != I64)
                    s.O(W_EXT_U);
                s.O(W_D_COMO_L);
            }
            break;
        default:  // V128: solo valen los bits de abajo.
            s.V(de == I32 ? V_i32x4_splat : de == I64 ? V_i64x2_splat : de == F32 ? V_f32x4_splat : V_f64x2_splat);
            break;
        }
    }

    /// Código que deja el valor en la pila con el tipo que se pide.
    static void Saca(Codigo& s, const Val& x, TipoW t) {
        switch (x.k) {
        case VAL_CTE:
            Constante(s, x.cte, t);
            return;
        case VAL_EXPR:
            s.Mete(x.c);
            if (x.suma) {
                s.I(x.suma);
                s.O(W_SUMA);
            }
            Convierte(s, x.t, t);
            return;
        case VAL_CARGA:
            s.Mete(x.c);
            switch (x.tam) {
            case 1:
                s.M(x.signo ? W_L8S : W_L8U, x.desp);
                Convierte(s, I32, t);
                return;
            case 2:
                s.M(x.signo ? W_L16S : W_L16U, x.desp);
                Convierte(s, I32, t);
                return;
            case 4:
                if (t == F32)
                    s.M(W_LF32, x.desp);
                else if (t == I64)
                    s.M(W_L64_32U, x.desp);
                else if (t == V128)
                    s.MV(V_load32_zero, x.desp);
                else {
                    s.M(W_L32, x.desp);
                    Convierte(s, I32, t);
                }
                return;
            default:
                if (t == F64)
                    s.M(W_LF64, x.desp);
                else if (t == V128)
                    s.MV(V_load64_zero, x.desp);
                else {
                    s.M(W_L64, x.desp);
                    Convierte(s, I64, t);
                }
                return;
            }
        case VAL_CARRIL:
            s.Mete(x.c);
            if (x.tam == 4) {
                if (t == F32) {
                    s.VCarril(V_f32x4_extract, x.carril);
                } else {
                    s.VCarril(V_i32x4_extract, x.carril);
                    Convierte(s, I32, t);
                }
            } else if (t == F64) {
                s.VCarril(V_f64x2_extract, x.carril);
            } else if (t == V128) {
                if (x.carril) {
                    if (x.c.b.size() <= 3)
                        s.Mete(x.c);
                    else
                        s.Vector(0, 0);
                    s.Mezcla([](int i) { return 8 + (i & 7); });
                }
            } else {
                s.VCarril(V_i64x2_extract, x.carril);
                Convierte(s, I64, t);
            }
            return;
        case VAL_PAR:
            s.Mete(x.c);
            Convierte(s, I64, t);
            return;
        default:
            ASSERT_MSG(false, "Valor sin calcular");
        }
    }

    /// Lo guarda en una variable, para usarlo varias veces o más tarde.
    void Fija(Val& x, TipoW quiere = I32, bool con_tipo = false) {
        if (x.k == VAL_CTE)
            return;
        TipoW t = x.t;
        if (con_tipo)
            t = quiere;
        else if (x.k == VAL_CARGA || x.k == VAL_CARRIL || x.k == VAL_PAR)
            t = x.k == VAL_CARGA && x.tam < 4 ? I32 : x.tam == 4 ? (x.t == F32 ? F32 : I32) : x.t == F64 ? F64 : I64;
        if (x.k == VAL_EXPR && x.barato && x.dep == 0 && x.dep_s == 0 && !x.dep_mem && x.t == t)
            return;
        const u32 suma = x.suma;
        if (x.k == VAL_EXPR && t == I32)
            x.suma = 0;
        Codigo s;
        Saca(s, x, t);
        const u32 v = Temporal(t);
        o.Mete(s);
        o.Pon(v);
        x.k = VAL_EXPR;
        x.t = t;
        x.c = {};
        x.c.Lee(v);
        x.suma = t == I32 ? suma : 0;
        x.barato = true;
        x.signo = false;
        x.dep = 0;
        x.dep_s = 0;
        x.dep_mem = false;
    }

    /// Guarda los valores pendientes que leen algo que se va a cambiar.
    void Suelta(u32 dep, u64 dep_s, bool memoria) {
        for (u32 i : pendientes) {
            Val& x = vals[i];
            if (x.quedan > 0 && x.k != VAL_PSEUDO && ((x.dep & dep) || (x.dep_s & dep_s) || (memoria && x.dep_mem)))
                Fija(x);
        }
        if (pendientes.size() > 32) {
            std::erase_if(pendientes, [&](u32 i) {
                const Val& x = vals[i];
                return x.quedan <= 0 || (x.dep == 0 && x.dep_s == 0 && !x.dep_mem);
            });
        }
    }
    std::vector<u32> pendientes;

    /// Valor de un argumento en la pila de `s`.
    void Usa(Codigo& s, const IR::Value& v, TipoW t, bool limpio = true) {
        if (v.IsImmediate()) {
            Constante(s, Inmediato(v), t);
            return;
        }
        Val& x = De(v);
        Saca(s, x, t);
        if (limpio && x.sucio) {
            s.I(v.GetType() == IR::Type::U8 ? 0xFF : 0xFFFF);
            s.O(W_Y);
        }
        x.quedan--;
    }

    /// Lo mismo, dentro de la expresión de otro valor.
    void Arg(Val& r, const IR::Value& v, TipoW t, bool limpio = true) {
        Depende(r, v);
        Usa(r.c, v, t, limpio);
    }

    void Depende(Val& r, const IR::Value& v) {
        if (v.IsImmediate())
            return;
        const Val& x = De(v);
        r.dep |= x.dep;
        r.dep_s |= x.dep_s;
        r.dep_mem = r.dep_mem || x.dep_mem;
    }

    static u64 Inmediato(const IR::Value& v) {
        if (v.IsEmpty() || v.GetType() == IR::Type::NZCVFlags)
            return 0;
        return v.GetImmediateAsU64();
    }

    static bool EsInm(const IR::Value& v) { return v.IsImmediate(); }

    /// Deja el argumento en una variable (o constante) para usarlo varias veces.
    void Repite(const IR::Value& v, TipoW t) {
        if (v.IsImmediate())
            return;
        Val& x = De(v);
        if (x.sucio) {
            Codigo s;
            Saca(s, x, I32);
            s.I(v.GetType() == IR::Type::U8 ? 0xFF : 0xFFFF);
            s.O(W_Y);
            x = NuevoComo(x, I32);
            x.c = s;
        }
        if (x.k == VAL_EXPR && x.barato && x.t == t && x.suma == 0)
            return;
        if (x.suma) {
            Codigo s;
            Saca(s, x, I32);
            x.suma = 0;
            x.c = s;
            x.barato = false;
        }
        Fija(x, t, true);
    }

    static Val NuevoComo(const Val& x, TipoW t) {
        Val r;
        r.k = VAL_EXPR;
        r.t = t;
        r.quedan = x.quedan;
        r.dep = x.dep;
        r.dep_s = x.dep_s;
        r.dep_mem = x.dep_mem;
        return r;
    }

    Val& Nuevo(const IR::Inst& i, TipoW t) {
        Val& r = vals[i.GetName()];
        r = {};
        r.k = VAL_EXPR;
        r.t = t;
        r.quedan = cuenta[i.GetName()];
        return r;
    }

    /// El valor ya tiene su código: se guarda si se usa más de una vez.
    void Listo(const IR::Inst& i) {
        Val& x = vals[i.GetName()];
        if (x.quedan > 1 && !x.barato) {
            const u8 p = prefiere[i.GetName()];
            if ((x.k == VAL_CARGA || x.k == VAL_CARRIL) && x.tam >= 4 && p)
                Fija(x, static_cast<TipoW>(p), true);
            else
                Fija(x);
        } else if (x.dep || x.dep_s || x.dep_mem) {
            pendientes.push_back(i.GetName());
        }
    }

    // ==== Registros ==============================================================

    void PonReg(u32 r, const IR::Value& v) {
        if (!v.IsImmediate()) {
            const Val& x = De(v);
            // El mismo registro sin cambios.
            Codigo igual;
            igual.Lee(l_reg[r]);
            if (x.k == VAL_EXPR && x.t == I32 && x.suma == 0 && x.c.b == igual.b) {
                De(v).quedan--;
                return;
            }
        }
        Codigo s;
        Usa(s, v, I32);
        Suelta(1u << r, 0, false);
        o.Mete(s);
        o.Pon(l_reg[r]);
    }

    static u32 NumExt(A32::ExtReg r) { return static_cast<u32>(A32::RegNumber(r)); }

    void LeeS(const IR::Inst& i, u32 k) {
        Val& r = Nuevo(i, I32);
        const ClaseQ c = clase[k / 4];
        switch (c) {
        case Q_F4:
            r.t = F32;
            r.c.Lee(l_s[k]);
            r.barato = true;
            r.dep_s = u64(1) << k;
            break;
        case Q_D2:
            r.c.Lee(l_d[k / 2]);
            r.c.O(W_L_COMO_D);
            if (k & 1) {
                r.c.L(32);
                r.c.O(W_SHR_U64);
            }
            r.c.O(W_BAJA);
            r.dep_s = u64(3) << (k & ~1u);
            break;
        default:
            r.k = VAL_CARRIL;
            r.t = F32;
            r.tam = 4;
            r.c.Lee(c == Q_V1 ? l_q[k / 4] : l_d[k / 2]);
            r.carril = static_cast<u8>(c == Q_V1 ? k & 3 : k & 1);
            r.dep_s = c == Q_V1 ? u64(15) << (k & ~3u) : u64(3) << (k & ~1u);
            break;
        }
        Listo(i);
    }

    void PonS(u32 k, const IR::Value& v) {
        const ClaseQ c = clase[k / 4];
        Codigo s;
        if (c == Q_F4) {
            Usa(s, v, F32);
            Suelta(0, u64(1) << k, false);
            o.Mete(s);
            o.Pon(l_s[k]);
            return;
        }
        if (c == Q_D2) {
            const u32 d = l_d[k / 2];
            s.Lee(d);
            s.O(W_L_COMO_D);
            s.L(k & 1 ? 0xFFFFFFFF : 0xFFFFFFFF00000000);
            s.O(W_Y64);
            Usa(s, v, I64);
            if (k & 1) {
                s.L(32);
                s.O(W_SHL64);
            }
            s.O(W_O64);
            s.O(W_D_COMO_L);
            Suelta(0, u64(3) << (k & ~1u), false);
            o.Mete(s);
            o.Pon(d);
            return;
        }
        const u32 q = c == Q_V1 ? l_q[k / 4] : l_d[k / 2];
        const u8 carril = static_cast<u8>(c == Q_V1 ? k & 3 : k & 1);
        if (!v.IsImmediate() && De(v).k == VAL_CARGA && De(v).tam == 4) {
            s.Mete(De(v).c);
            s.Lee(q);
            s.MV(V_load32_lane, De(v).desp);
            s.O(carril);
            De(v).quedan--;
        } else {
            const bool entero = v.IsImmediate() || (De(v).k == VAL_EXPR && De(v).t == I32);
            s.Lee(q);
            Usa(s, v, entero ? I32 : F32);
            s.VCarril(entero ? V_i32x4_replace : V_f32x4_replace, carril);
        }
        Suelta(0, c == Q_V1 ? u64(15) << (k & ~3u) : u64(3) << (k & ~1u), false);
        o.Mete(s);
        o.Pon(q);
    }

    void LeeD(const IR::Inst& i, u32 k) {
        Val& r = Nuevo(i, I64);
        const ClaseQ c = clase[k / 2];
        r.dep_s = u64(3) << (k * 2);
        switch (c) {
        case Q_F4:
            r.k = VAL_PAR;
            r.tam = 8;
            r.carril = static_cast<u8>(k * 2);
            r.c.Lee(l_s[k * 2]);
            r.c.O(W_I_COMO_F);
            r.c.O(W_EXT_U);
            r.c.Lee(l_s[k * 2 + 1]);
            r.c.O(W_I_COMO_F);
            r.c.O(W_EXT_U);
            r.c.L(32);
            r.c.O(W_SHL64);
            r.c.O(W_O64);
            break;
        case Q_D2:
            r.t = F64;
            r.barato = true;
            r.c.Lee(l_d[k]);
            break;
        default:
            r.k = VAL_CARRIL;
            r.tam = 8;
            r.c.Lee(c == Q_V1 ? l_q[k / 2] : l_d[k]);
            r.carril = static_cast<u8>(c == Q_V1 ? k & 1 : 0);
            if (c == Q_V1)
                r.dep_s = u64(15) << ((k & ~1u) * 2);
            break;
        }
        Listo(i);
    }

    void PonD(u32 k, const IR::Value& v) {
        const ClaseQ c = clase[k / 2];
        const u64 suyos = u64(3) << (k * 2);
        Codigo s;
        const bool carga = !v.IsImmediate() && De(v).k == VAL_CARGA && De(v).tam == 8;
        switch (c) {
        case Q_F4: {
            if (v.IsImmediate()) {
                Suelta(0, suyos, false);
                o.F(static_cast<u32>(v.GetU64()));
                o.Pon(l_s[k * 2]);
                o.F(static_cast<u32>(v.GetU64() >> 32));
                o.Pon(l_s[k * 2 + 1]);
                return;
            }
            Val& x = De(v);
            if (carga) {
                const u32 dir = Temporal(I32);
                Codigo a = x.c;
                const u32 desp = x.desp;
                x.quedan--;
                Suelta(0, suyos, false);
                o.Mete(a);
                o.PonYLee(dir);
                o.M(W_LF32, desp);
                o.Pon(l_s[k * 2]);
                o.Lee(dir);
                o.M(W_LF32, desp + 4);
                o.Pon(l_s[k * 2 + 1]);
                return;
            }
            Repite(v, I64);
            Usa(s, v, I64);
            Suelta(0, suyos, false);
            o.Mete(s);
            o.O(W_BAJA);
            o.O(W_F_COMO_I);
            o.Pon(l_s[k * 2]);
            o.Mete(s);
            o.L(32);
            o.O(W_SHR_U64);
            o.O(W_BAJA);
            o.O(W_F_COMO_I);
            o.Pon(l_s[k * 2 + 1]);
            return;
        }
        case Q_D2:
            Usa(s, v, F64);
            Suelta(0, suyos, false);
            o.Mete(s);
            o.Pon(l_d[k]);
            return;
        case Q_W2:
            Usa(s, v, V128);
            Suelta(0, suyos, false);
            o.Mete(s);
            o.Pon(l_d[k]);
            return;
        default: {
            const u32 q = l_q[k / 2];
            const u8 carril = static_cast<u8>(k & 1);
            if (carga) {
                s.Mete(De(v).c);
                s.Lee(q);
                s.MV(V_load64_lane, De(v).desp);
                s.O(carril);
                De(v).quedan--;
            } else if (!v.IsImmediate() && ((De(v).k == VAL_CARRIL && De(v).tam == 8) || (De(v).k == VAL_EXPR && De(v).t == V128))) {
                const u8 de = De(v).k == VAL_CARRIL ? De(v).carril : 0;
                s.Lee(q);
                s.Mete(De(v).c);
                De(v).quedan--;
                MezclaD(s, carril, de);
            } else {
                const bool entero = v.IsImmediate() || De(v).t != F64;
                s.Lee(q);
                Usa(s, v, entero ? I64 : F64);
                s.VCarril(entero ? V_i64x2_replace : V_f64x2_replace, carril);
            }
            Suelta(0, u64(15) << ((k & ~1u) * 2), false);
            o.Mete(s);
            o.Pon(q);
            return;
        }
        }
    }

    /// Con dos vectores en la pila: el primero, con la mitad `a` cambiada por la `de` del segundo.
    static void MezclaD(Codigo& s, u32 a, u32 de) {
        s.Mezcla([&](int i) {
            const u32 u = static_cast<u32>(i);
            return u / 8 == a ? 16 + de * 8 + (u & 7) : u;
        });
    }

    void LeeV(const IR::Inst& i, A32::ExtReg reg) {
        Val& r = Nuevo(i, V128);
        const u32 k = NumExt(reg);
        if (A32::IsQuadExtReg(reg)) {
            r.dep_s = u64(15) << (k * 4);
            switch (clase[k]) {
            case Q_V1:
                r.c.Lee(l_q[k]);
                r.barato = true;
                break;
            case Q_W2:
                r.c.Lee(l_d[k * 2]);
                r.c.Lee(l_d[k * 2 + 1]);
                MezclaD(r.c, 1, 0);
                break;
            case Q_D2:
                r.c.Lee(l_d[k * 2]);
                r.c.V(V_f64x2_splat);
                r.c.Lee(l_d[k * 2 + 1]);
                r.c.VCarril(V_f64x2_replace, 1);
                break;
            default:
                r.c.Lee(l_s[k * 4]);
                r.c.V(V_f32x4_splat);
                for (u32 j = 1; j < 4; j++) {
                    r.c.Lee(l_s[k * 4 + j]);
                    r.c.VCarril(V_f32x4_replace, static_cast<u8>(j));
                }
                break;
            }
        } else {
            r.dep_s = u64(3) << (k * 2);
            switch (clase[k / 2]) {
            case Q_V1:
                r.c.Lee(l_q[k / 2]);
                r.dep_s = u64(15) << ((k & ~1u) * 2);
                if (k & 1) {
                    r.c.Lee(l_q[k / 2]);
                    r.c.Mezcla([](int j) { return 8 + (j & 7); });
                } else
                    r.barato = true;
                break;
            case Q_W2:
                r.c.Lee(l_d[k]);
                r.barato = true;
                break;
            case Q_D2:
                r.c.Lee(l_d[k]);
                r.c.V(V_f64x2_splat);
                break;
            default:
                r.c.Lee(l_s[k * 2]);
                r.c.V(V_f32x4_splat);
                r.c.Lee(l_s[k * 2 + 1]);
                r.c.VCarril(V_f32x4_replace, 1);
                break;
            }
        }
        Listo(i);
    }

    void PonV(A32::ExtReg reg, const IR::Value& v) {
        const u32 k = NumExt(reg);
        Codigo s;
        if (!A32::IsQuadExtReg(reg)) {
            if (clase[k / 2] == Q_F4) {
                Repite(v, V128);
                Usa(s, v, V128);
                Suelta(0, u64(3) << (k * 2), false);
                for (u32 j = 0; j < 2; j++) {
                    o.Mete(s);
                    o.VCarril(V_f32x4_extract, static_cast<u8>(j));
                    o.Pon(l_s[k * 2 + j]);
                }
                return;
            }
            PonD(k, v);
            return;
        }
        const u64 suyos = u64(15) << (k * 4);
        switch (clase[k]) {
        case Q_V1:
            Usa(s, v, V128);
            Suelta(0, suyos, false);
            o.Mete(s);
            o.Pon(l_q[k]);
            return;
        case Q_W2:
            Repite(v, V128);
            Usa(s, v, V128);
            Suelta(0, suyos, false);
            o.Mete(s);
            o.Mete(s);
            o.Mezcla([](int j) { return 8 + (j & 7); });
            o.Pon(l_d[k * 2 + 1]);
            o.Mete(s);
            o.Pon(l_d[k * 2]);
            return;
        case Q_D2:
            Repite(v, V128);
            Usa(s, v, V128);
            Suelta(0, suyos, false);
            for (u32 j = 0; j < 2; j++) {
                o.Mete(s);
                o.VCarril(V_f64x2_extract, static_cast<u8>(j));
                o.Pon(l_d[k * 2 + j]);
            }
            return;
        default:
            Repite(v, V128);
            Usa(s, v, V128);
            Suelta(0, suyos, false);
            for (u32 j = 0; j < 4; j++) {
                o.Mete(s);
                o.VCarril(V_f32x4_extract, static_cast<u8>(j));
                o.Pon(l_s[k * 4 + j]);
            }
            return;
        }
    }

    // ==== Memoria ================================================================

    void Enmascara(Codigo& s) const {
        if (mascara != 0xFFFFFFFF) {
            s.I(mascara);
            s.O(W_Y);
        }
    }

    /// Código de la dirección y desplazamiento fijo del acceso.
    u32 Direccion(Codigo& s, const IR::Value& dir) {
        if (dir.IsImmediate()) {
            s.I(0);
            return mem + (dir.GetU32() & mascara);
        }
        Val& x = De(dir);
        const s32 k = static_cast<s32>(x.suma);
        u32 desp = mem;
        if (x.k == VAL_EXPR && k != 0 && std::abs(s64(k)) <= margen && s64(mem) + k >= 0) {
            const u32 suma = x.suma;
            x.suma = 0;
            Saca(s, x, I32);
            x.suma = suma;
            desp = static_cast<u32>(s64(mem) + k);
        } else {
            Saca(s, x, I32);
        }
        x.quedan--;
        Enmascara(s);
        return desp;
    }

    void Lectura(const IR::Inst& i, u8 tam) {
        Val& r = Nuevo(i, tam == 8 ? I64 : I32);
        const IR::Value dir = i.GetArg(1);
        r.k = VAL_CARGA;
        r.tam = tam;
        if (tam >= 4 && prefiere[i.GetName()])
            r.t = static_cast<TipoW>(prefiere[i.GetName()]);
        Depende(r, dir);
        r.dep_mem = true;
        r.desp = Direccion(r.c, dir);
        Listo(i);
    }

    void Escritura(const IR::Inst& i, u8 tam) {
        const IR::Value v = i.GetArg(2);
        Codigo s;
        const u32 desp = Direccion(s, i.GetArg(1));
        if (tam < 4) {
            Usa(s, v, I32, false);
            Suelta(0, 0, true);
            o.Mete(s);
            o.M(tam == 1 ? W_E8 : W_E16, desp);
            return;
        }
        const Val* x = v.IsImmediate() ? nullptr : &De(v);
        if (tam == 4) {
            const bool f = x && x->t == F32;
            Usa(s, v, f ? F32 : I32);
            Suelta(0, 0, true);
            o.Mete(s);
            o.M(f ? W_EF32 : W_E32, desp);
            return;
        }
        if (x && x->k == VAL_PAR) {
            const u32 k = x->carril;
            De(v).quedan--;
            Suelta(0, 0, true);
            const u32 dir = Temporal(I32);
            o.Mete(s);
            o.PonYLee(dir);
            o.Lee(l_s[k]);
            o.M(W_EF32, desp);
            o.Lee(dir);
            o.Lee(l_s[k + 1]);
            o.M(W_EF32, desp + 4);
            return;
        }
        if (x && ((x->k == VAL_CARRIL && x->tam == 8) || (x->k == VAL_EXPR && x->t == V128))) {
            const u8 carril = x->k == VAL_CARRIL ? x->carril : 0;
            s.Mete(x->c);
            De(v).quedan--;
            Suelta(0, 0, true);
            o.Mete(s);
            o.MV(V_store64_lane, desp);
            o.O(carril);
            return;
        }
        const bool f = x && x->t == F64;
        Usa(s, v, f ? F64 : I64);
        Suelta(0, 0, true);
        o.Mete(s);
        o.M(f ? W_EF64 : W_E64, desp);
    }

    static u8 OpLee(u8 tam) { return tam == 1 ? W_L8U : tam == 2 ? W_L16U : tam == 4 ? W_L32 : W_L64; }

    void LecturaExclusiva(const IR::Inst& i, u8 tam) {
        const IR::Value dir = i.GetArg(1);
        Repite(dir, I32);
        Codigo d;
        Usa(d, dir, I32);
        const TipoW t = tam == 8 ? I64 : I32;
        const u32 v = Temporal(t);
        o.Mete(d);
        Enmascara(o);
        o.M(OpLee(tam), mem);
        o.Pon(v);
        o.Lee(L_EST);
        o.I(tam);
        o.M(W_E32, offsetof(Estado, ex_tam));
        o.Lee(L_EST);
        o.Mete(d);
        o.M(W_E32, offsetof(Estado, ex_dir));
        o.Lee(L_EST);
        o.Lee(v);
        if (t == I32)
            o.O(W_EXT_U);
        o.M(W_E64, offsetof(Estado, ex_valor));
        Val& r = Nuevo(i, t);
        r.c.Lee(v);
        r.barato = true;
    }

    void EscrituraExclusiva(const IR::Inst& i, u8 tam) {
        const IR::Value dir = i.GetArg(1), v = i.GetArg(2);
        const TipoW t = tam == 8 ? I64 : I32;
        Repite(dir, I32);
        Repite(v, t);
        Codigo d, x;
        Usa(d, dir, I32);
        Usa(x, v, t);
        Suelta(0, 0, true);
        const u32 res = Temporal(I32);
        o.I(1);
        o.Pon(res);
        o.Lee(L_EST);
        o.M(W_L32, offsetof(Estado, ex_tam));
        o.I(tam);
        o.O(W_EQ);
        o.Lee(L_EST);
        o.M(W_L32, offsetof(Estado, ex_dir));
        o.Mete(d);
        o.O(W_EQ);
        o.O(W_Y);
        AbreSi();
        o.Mete(d);
        Enmascara(o);
        o.M(OpLee(tam), mem);
        if (t == I32)
            o.O(W_EXT_U);
        o.Lee(L_EST);
        o.M(W_L64, offsetof(Estado, ex_valor));
        o.O(W_EQ64);
        AbreSi();
        o.Mete(d);
        Enmascara(o);
        o.Mete(x);
        o.M(tam == 1 ? W_E8 : tam == 2 ? W_E16 : tam == 4 ? W_E32 : W_E64, mem);
        o.I(0);
        o.Pon(res);
        CierraSi();
        CierraSi();
        o.Lee(L_EST);
        o.I(0);
        o.M(W_E32, offsetof(Estado, ex_tam));
        Val& r = Nuevo(i, I32);
        r.c.Lee(res);
        r.barato = true;
    }

    // ==== Nodo ===================================================================

    static bool EsDerivada(Opcode op) {
        return op == Opcode::GetCarryFromOp || op == Opcode::GetOverflowFromOp || op == Opcode::GetGEFromOp || op == Opcode::GetNZCVFromOp;
    }

    static bool EsRaiz(const IR::Inst& i) {
        if (i.GetType() == IR::Type::Void)
            return true;
        const Opcode op = i.GetOpcode();
        return op >= Opcode::A32ExclusiveReadMemory8 && op <= Opcode::A32ExclusiveWriteMemory64;
    }

    /// Lo que ya no se usa no se calcula, y lo demás se cuenta.
    void Cuenta() {
        insts.clear();
        for (auto& i : *n->ir)
            insts.push_back(&i);
        cuenta.assign(insts.size(), 0);
        prefiere.assign(insts.size(), 0);
        vals.assign(insts.size(), {});
        pendientes.clear();
        const auto mas = [&](const IR::Value& v, u8 p = 0) {
            if (v.IsImmediate() || v.IsEmpty())
                return;
            const u32 k = v.GetInst()->GetName();
            cuenta[k]++;
            if (p)
                prefiere[k] = p;
        };
        for (size_t k = insts.size(); k-- > 0;) {
            const IR::Inst& i = *insts[k];
            if (!EsRaiz(i) && cuenta[k] == 0)
                continue;
            const Opcode op = i.GetOpcode();
            // Las marcas se calculan en cada sitio que las usa: sus operandos
            // hacen falta tantas veces.
            const u32 veces = op == Opcode::GetNZCVFromOp || op == Opcode::GetNZFromOp || op == Opcode::FPCompare32 || op == Opcode::FPCompare64 ? cuenta[k] : 1;
            if (EsDerivada(op) && !i.GetArg(0).IsImmediate()) {
                const IR::Inst& p = *i.GetArg(0).GetInst();
                for (u32 v = 0; v < veces; v++) {
                    for (size_t a = 0; a < p.NumArgs(); a++)
                        mas(p.GetArg(a));
                }
                continue;
            }
            if (op == Opcode::VectorTableLookup64) {
                mas(i.GetArg(0));
                mas(i.GetArg(2));
                const IR::Inst& p = *i.GetArg(1).GetInst();
                for (size_t a = 0; a < p.NumArgs(); a++)
                    mas(p.GetArg(a));
                continue;
            }
            if (op == Opcode::A32SetCpsrNZC && std::find(n->sin_acarreo.begin(), n->sin_acarreo.end(), k) != n->sin_acarreo.end()) {
                mas(i.GetArg(0));
                continue;
            }
            const bool fp = op >= Opcode::FPAbs16 && op <= Opcode::FPSingleToFixedU64;
            for (size_t a = 0; a < i.NumArgs() * veces; a++) {
                const IR::Value v = i.GetArg(a % i.NumArgs());
                u8 p = 0;
                if ((fp || op == Opcode::A32SetExtendedRegister32 || op == Opcode::A32SetExtendedRegister64) && !v.IsImmediate())
                    p = v.GetType() == IR::Type::U32 ? F32 : v.GetType() == IR::Type::U64 ? F64 : 0;
                mas(v, p);
            }
        }
    }

    void Cuerpo() {
        Cuenta();
        fpscr = n->b->fpscr;
        suceso = 0;
        pc_puesto = false;
        comprueba = {};
        for (size_t k = 0; k < insts.size(); k++) {
            const IR::Inst& i = *insts[k];
            if (!EsRaiz(i) && cuenta[k] == 0)
                continue;
            Una(i);
        }
    }

    void UnNodo(int id, const std::vector<int>& detras, bool elige) {
        n = &nodos[static_cast<size_t>(id)];
        for (const auto& [t, v] : del_nodo)
            libres[IndTipo(t)].push_back(v);
        del_nodo.clear();
        marcas = n->marcas;
        fmarcas = n->fmarcas;
        sucios = n->sucios;
        sucios_s = n->sucios_s;
        const Bloque& b = *n->b;
        if (n->cabeza) {
            o.Lee(l_pres);
            o.I(0);
            o.O(W_LE_S);
            AbreSi();
            Sale(b.Pc(), b.Upper());
            CierraSi();
        }
        if (b.cond != static_cast<u8>(IR::Cond::AL)) {
            Codigo s;
            if (b.fin == FIN_SALTO && n->falla.n >= 0 && n->falla.n == n->si.n) {
                // Tramo condicional: se sigue por el mismo sitio.
                const Nodo& d = nodos[static_cast<size_t>(n->si.n)];
                const Tipos m = marcas, f = fmarcas;
                Cumple(s, b.cond);
                o.Mete(s);
                AbreSi();
                Cuerpo();
                Gasta(b.n_inst);
                Ajusta(d);
                marcas = m;
                fmarcas = f;
                if (b.n_falla || HayQueAjustar(d)) {
                    o.O(W_SINO);
                    Gasta(b.n_falla);
                    Ajusta(d);
                }
                CierraSi();
                marcas = d.marcas;
                fmarcas = d.fmarcas;
                VaAlFinal(n->si, detras, elige);
                return;
            }
            Cumple(s, b.cond ^ 1u);
            o.Mete(s);
            AbreSi();
            Gasta(b.n_falla);
            Va(n->falla);
            CierraSi();
        }
        Cuerpo();
        sucios |= n->pone;
        sucios_s |= n->pone_s;
        Gasta(b.n_inst);
        switch (b.fin) {
        case FIN_SALTO:
            if (n->llama && n->si.n < 0 && n->si.upper < 2) {
                o.I(n->si.pc | n->si.upper);
                o.Pon(l_ret);
                Llama(b.vuelta, detras, elige);
                break;
            }
            VaAlFinal(n->si, detras, elige);
            break;
        case FIN_CONDICION:
        case FIN_COMPRUEBA: {
            const bool cond = b.fin == FIN_CONDICION;
            // Al que va justo detrás se llega sin saltar.
            const bool cambia = n->si.n >= 0 && Esta(detras, n->si.n) && !EsCabezaAbierta(n->si.n);
            Codigo s;
            if (cond) {
                Cumple(s, b.cond_final ^ (cambia ? 1u : 0u));
            } else {
                Usa(s, comprueba, I32);
                if (cambia)
                    s.O(W_EQZ);
            }
            o.Mete(s);
            VaSi(cambia ? n->no : n->si);
            VaAlFinal(cambia ? n->si : n->no, detras, elige);
            break;
        }
        default: {
            ASSERT_MSG(pc_puesto, "Final sin PC");
            const u32 upper = static_cast<u32>(A32::LocationDescriptor{n->ir->EndLocation()}.SetSingleStepping(false).UniqueHash() >> 32) & 0xFFFE;
            if (!upper) {
                for (const auto& [pc, a] : n->adivinas) {
                    o.Lee(l_ret);
                    o.I(pc);
                    o.O(W_EQ);
                    VaSi(a);
                }
            }
            if (n->llama && !upper) {
                Llama(b.vuelta, detras, elige);
                break;
            }
            GuardaMarcas();
            if (upper) {
                // A mitad de un IT o con los datos al revés: el estado, escrito.
                o.Lee(L_EST);
                o.Lee(l_ret);
                o.I(~3u);
                o.Lee(l_ret);
                o.I(1);
                o.O(W_Y);
                o.I(1);
                o.O(W_SHL);
                o.O(W_O);
                o.O(W_Y);
                o.M(W_E32, kRegs + 60);
                o.Lee(L_EST);
                o.Lee(l_ret);
                o.I(1);
                o.O(W_Y);
                o.I(upper);
                o.O(W_O);
                o.M(W_E32, offsetof(Estado, upper));
                o.I(1);
                o.Pon(l_ret);
            }
            Vuelve();
            break;
        }
        }
    }

    // ==== Ayudas en C++ ===========================================================

    static TipoW TipoIR(IR::Type t) {
        switch (t) {
        case IR::Type::U64:
            return I64;
        case IR::Type::U128:
            return V128;
        default:
            return I32;
        }
    }

    /// Una operación por la función de C++ que la imita.
    void PorAyuda(const IR::Inst& i, const IR::Inst& de, u32 cod) {
        const FichaOp& f = FichaDe(cod);
        ASSERT_MSG(f.fn, "Operación sin ayuda: {} ({})", IR::GetNameOf(static_cast<Opcode>(cod % kNumOps)), cod / kNumOps);
        puchi_medidas_arm.opsConAyuda++;
        constexpr u32 base = offsetof(Estado, ranuras);
        for (size_t k = 0; k < std::min<size_t>(de.NumArgs(), 4); k++) {
            const IR::Value v = de.GetArg(k);
            if (v.IsEmpty())
                continue;
            TipoW t = TipoIR(v.GetType());
            if (t == I64 && !v.IsImmediate() && (De(v).t == F64 || De(v).k == VAL_CARRIL))
                t = F64;
            if (t == I32 && !v.IsImmediate() && De(v).t == F32)
                t = F32;
            Codigo s;
            Usa(s, v, t);
            o.Lee(L_EST);
            o.Mete(s);
            const u32 pos = base + static_cast<u32>(k) * 16;
            if (t == V128)
                o.MV(V_store, pos);
            else
                o.M(t == I32 ? W_E32 : t == I64 ? W_E64 : t == F32 ? W_EF32 : W_EF64, pos);
        }
        o.I(fpscr);
        for (u32 k : {4u, 0u, 1u, 2u, 3u}) {
            o.Lee(L_EST);
            o.I(base + k * 16);
            o.O(W_SUMA);
        }
        o.I(Puntero(f.fn));
        o.O(W_LLAMA_IND, T_AYUDA);
        o.O(0);
        const TipoW t = f.salida == 16 ? V128 : f.salida == 8 ? (prefiere[i.GetName()] == F64 ? F64 : I64) : prefiere[i.GetName()] == F32 ? F32 : I32;
        const u32 v = Temporal(t);
        o.Lee(L_EST);
        if (t == V128)
            o.MV(V_load, base + 64);
        else
            o.M(t == I32 ? W_L32 : t == I64 ? W_L64 : t == F32 ? W_LF32 : W_LF64, base + 64);
        o.Pon(v);
        Val& r = Nuevo(i, t);
        r.c.Lee(v);
        r.barato = true;
    }

    void Ayudada(const IR::Inst& i) { PorAyuda(i, i, static_cast<u32>(i.GetOpcode())); }

    // ==== Trozos comunes ==========================================================

    void Unaria(const IR::Inst& i, TipoW entra, u8 op, TipoW sale) {
        Val& r = Nuevo(i, sale);
        Arg(r, i.GetArg(0), entra);
        r.c.O(op);
        Listo(i);
    }

    void Binaria(const IR::Inst& i, TipoW t, u8 op) { Binaria(i, t, op, t); }

    void Binaria(const IR::Inst& i, TipoW entra, u8 op, TipoW sale) {
        Val& r = Nuevo(i, sale);
        Arg(r, i.GetArg(0), entra);
        Arg(r, i.GetArg(1), entra);
        r.c.O(op);
        Listo(i);
    }

    void Vector1(const IR::Inst& i, u32 op) {
        Val& r = Nuevo(i, V128);
        Arg(r, i.GetArg(0), V128);
        r.c.V(op);
        Listo(i);
    }

    void Vector2(const IR::Inst& i, u32 op, bool al_reves = false) {
        Val& r = Nuevo(i, V128);
        Arg(r, i.GetArg(al_reves ? 1 : 0), V128);
        Arg(r, i.GetArg(al_reves ? 0 : 1), V128);
        r.c.V(op);
        Listo(i);
    }

    /// Los NaN, con el valor por defecto (solo en las pruebas).
    void Canoniza(const IR::Inst& i, u32 carriles = 0) {
        if (!nan_fijo)
            return;
        Val& r = vals[i.GetName()];
        const u32 v = Temporal(r.t);
        Codigo s;
        if (r.t == V128) {
            s.Mete(r.c);
            s.PonYLee(v);
            if (carriles == 8)
                s.Vector(0x7FF8000000000000, 0x7FF8000000000000);
            else
                s.Vector(0x7FC000007FC00000, 0x7FC000007FC00000);
            s.Lee(v);
            s.Lee(v);
            s.V(carriles == 8 ? V_f64x2_eq : V_f32x4_eq);
            s.V(V_bitselect);
        } else {
            s.Mete(r.c);
            s.PonYLee(v);
            if (r.t == F32)
                s.F(0x7FC00000);
            else
                s.D(0x7FF8000000000000);
            s.Lee(v);
            s.Lee(v);
            s.O(r.t == F32 ? W_FEQ : W_DEQ);
            s.O(W_ELIGE);
        }
        r.c = s;
    }

    void Flotante1(const IR::Inst& i, TipoW entra, u8 op, TipoW sale) {
        Val& r = Nuevo(i, sale);
        Arg(r, i.GetArg(0), entra);
        r.c.O(op);
        Canoniza(i);
        Listo(i);
    }

    void Flotante2(const IR::Inst& i, TipoW t, u8 op) {
        Val& r = Nuevo(i, t);
        Arg(r, i.GetArg(0), t);
        Arg(r, i.GetArg(1), t);
        r.c.O(op);
        Canoniza(i);
        Listo(i);
    }

    void VFlotante1(const IR::Inst& i, u32 op) {
        Val& r = Nuevo(i, V128);
        Arg(r, i.GetArg(0), V128);
        r.c.V(op);
        Canoniza(i);
        Listo(i);
    }

    void VFlotante2(const IR::Inst& i, u32 op) {
        Val& r = Nuevo(i, V128);
        Arg(r, i.GetArg(0), V128);
        Arg(r, i.GetArg(1), V128);
        r.c.V(op);
        Canoniza(i);
        Listo(i);
    }

    /// Suma y resta de 32 bits con las constantes aparte, para las direcciones.
    void SumaResta(const IR::Inst& i, bool resta) {
        const IR::Value a = i.GetArg(0), b = i.GetArg(1), c = i.GetArg(2);
        Val& r = Nuevo(i, I32);
        const bool sin_acarreo = c.IsImmediate() && c.GetU1() == resta;
        if (sin_acarreo && b.IsImmediate() && !a.IsImmediate()) {
            Suma(r, a, resta ? 0u - b.GetU32() : b.GetU32());
            Listo(i);
            return;
        }
        if (sin_acarreo && !resta && a.IsImmediate() && !b.IsImmediate()) {
            Suma(r, b, a.GetU32());
            Listo(i);
            return;
        }
        Arg(r, a, I32);
        Arg(r, b, I32);
        r.c.O(resta ? W_RESTA : W_SUMA);
        if (!sin_acarreo) {
            Arg(r, c, I32);
            r.c.O(W_SUMA);
            if (resta)
                r.suma = 0xFFFFFFFF;
        }
        Listo(i);
    }

    void Suma(Val& r, const IR::Value& a, u32 k) {
        Val& x = De(a);
        Depende(r, a);
        if (x.k == VAL_EXPR && x.t == I32 && !x.sucio) {
            r.c = x.c;
            r.suma = x.suma + k;
            r.barato = x.barato;
            x.quedan--;
        } else {
            Usa(r.c, a, I32);
            r.suma = k;
        }
    }

    void Desplaza(const IR::Inst& i, u8 op) {
        const IR::Value a = i.GetArg(0), k = i.GetArg(1);
        Val& r = Nuevo(i, I32);
        if (k.IsImmediate()) {
            u32 v = k.GetU8();
            if (op == W_ROTR)
                v &= 31;
            if (op == W_SHR_S)
                v = std::min(v, 31u);
            if (v > 31) {
                if (!a.IsImmediate())
                    De(a).quedan--;
                r.k = VAL_CTE;
                r.cte = 0;
                return;
            }
            Arg(r, a, I32);
            if (v) {
                r.c.I(v);
                r.c.O(op);
            }
            Listo(i);
            return;
        }
        if (op == W_ROTR) {
            Arg(r, a, I32);
            Arg(r, k, I32, false);
            r.c.O(op);
            Listo(i);
            return;
        }
        Repite(k, I32);
        if (op == W_SHR_S) {
            Arg(r, a, I32);
            Depende(r, k);
            Codigo s;
            Usa(s, k, I32);
            r.c.Mete(s);
            r.c.I(31);
            r.c.Mete(s);
            r.c.I(31);
            r.c.O(W_LT_U);
            r.c.O(W_ELIGE);
            r.c.O(op);
        } else {
            Arg(r, a, I32);
            Depende(r, k);
            Codigo s;
            Usa(s, k, I32);
            r.c.Mete(s);
            r.c.O(op);
            r.c.I(0);
            r.c.Mete(s);
            r.c.I(32);
            r.c.O(W_LT_U);
            r.c.O(W_ELIGE);
        }
        Listo(i);
    }

    /// Acarreo de un desplazamiento.
    void AcarreoDesplaza(const IR::Inst& i, const IR::Inst& p) {
        const Opcode po = p.GetOpcode();
        const IR::Value a = p.GetArg(0), k = p.GetArg(1), c = p.GetArg(2);
        Val& r = Nuevo(i, I32);
        const auto bit = [&](u32 b) {
            Arg(r, a, I32);
            r.c.I(b);
            r.c.O(W_SHR_U);
            r.c.I(1);
            r.c.O(W_Y);
        };
        if (k.IsImmediate()) {
            const u32 v = k.GetU8();
            if (v == 0) {
                Arg(r, c, I32);
                r.c.I(1);
                r.c.O(W_Y);
            } else if (po == Opcode::RotateRight32) {
                bit((v - 1) & 31);
            } else if (po == Opcode::ArithmeticShiftRight32) {
                bit(std::min(v, 32u) - 1);
            } else if (v > 32) {
                r.k = VAL_CTE;
                r.cte = 0;
                return;
            } else {
                bit(po == Opcode::LogicalShiftLeft32 ? 32 - v : v - 1);
            }
            Listo(i);
            return;
        }
        Repite(k, I32);
        Depende(r, k);
        Codigo n_;
        Usa(n_, k, I32);
        // (valor >> cuál) & 1, con los casos de fuera aparte.
        Arg(r, a, I32);
        if (po == Opcode::LogicalShiftLeft32) {
            r.c.I(0);
            r.c.Mete(n_);
            r.c.O(W_RESTA);
        } else if (po == Opcode::ArithmeticShiftRight32) {
            r.c.Mete(n_);
            r.c.I(32);
            r.c.Mete(n_);
            r.c.I(32);
            r.c.O(W_LT_U);
            r.c.O(W_ELIGE);
            r.c.I(1);
            r.c.O(W_RESTA);
        } else {
            r.c.Mete(n_);
            r.c.I(1);
            r.c.O(W_RESTA);
        }
        r.c.O(W_SHR_U);
        r.c.I(1);
        r.c.O(W_Y);
        if (po == Opcode::LogicalShiftLeft32 || po == Opcode::LogicalShiftRight32) {
            r.c.I(0);
            r.c.Mete(n_);
            r.c.I(32);
            r.c.O(W_LE_U);
            r.c.O(W_ELIGE);
        }
        Arg(r, c, I32);
        r.c.Mete(n_);
        r.c.O(W_ELIGE);
        Listo(i);
    }

    void Derivada(const IR::Inst& i) {
        const Opcode op = i.GetOpcode();
        if (i.GetArg(0).IsImmediate()) {
            Val& r = Nuevo(i, I32);
            r.k = VAL_CTE;
            return;
        }
        const IR::Inst& p = *i.GetArg(0).GetInst();
        const Opcode po = p.GetOpcode();
        if (op == Opcode::GetNZCVFromOp) {
            vals[i.GetName()].k = VAL_PSEUDO;  // En SetCpsrNZCV.
            vals[i.GetName()].quedan = cuenta[i.GetName()];
            if (cuenta[i.GetName()] > 1)
                Empaquetado(i);
            return;
        }
        if (op == Opcode::GetCarryFromOp) {
            switch (po) {
            case Opcode::LogicalShiftLeft32:
            case Opcode::LogicalShiftRight32:
            case Opcode::ArithmeticShiftRight32:
            case Opcode::RotateRight32:
                AcarreoDesplaza(i, p);
                return;
            case Opcode::RotateRightExtended:
            case Opcode::MostSignificantWord: {
                Val& r = Nuevo(i, I32);
                Arg(r, p.GetArg(0), I32);
                if (po == Opcode::RotateRightExtended) {
                    r.c.I(1);
                    r.c.O(W_Y);
                } else {
                    r.c.I(31);
                    r.c.O(W_SHR_U);
                }
                Listo(i);
                return;
            }
            default:
                break;
            }
        }
        if (op == Opcode::GetOverflowFromOp) {
            const IR::Value a = p.GetArg(0), b = p.GetArg(1);
            switch (po) {
            case Opcode::Add32:
            case Opcode::Sub32:
            case Opcode::SignedSaturatedAddWithFlag32:
            case Opcode::SignedSaturatedSubWithFlag32: {
                const bool resta = po == Opcode::Sub32 || po == Opcode::SignedSaturatedSubWithFlag32;
                const bool con_c = po == Opcode::Add32 || po == Opcode::Sub32;
                Repite(a, I32);
                Repite(b, I32);
                Val& r = Nuevo(i, I32);
                Depende(r, a);
                Depende(r, b);
                Codigo x, y;
                Usa(x, a, I32);
                Usa(y, b, I32);
                const u32 t = Temporal(I32);
                r.c.Mete(x);
                r.c.Mete(y);
                r.c.O(resta ? W_RESTA : W_SUMA);
                if (con_c) {
                    Arg(r, p.GetArg(2), I32);
                    r.c.O(W_SUMA);
                    if (resta) {
                        r.c.I(1);
                        r.c.O(W_RESTA);
                    }
                }
                r.c.PonYLee(t);
                r.c.Mete(x);
                r.c.O(W_OX);
                r.c.Mete(resta ? x : Codigo{});
                if (resta) {
                    r.c.Mete(y);
                    r.c.O(W_OX);
                } else {
                    r.c.Lee(t);
                    r.c.Mete(y);
                    r.c.O(W_OX);
                }
                r.c.O(W_Y);
                r.c.I(31);
                r.c.O(W_SHR_U);
                Listo(i);
                return;
            }
            case Opcode::SignedSaturation:
            case Opcode::UnsignedSaturation: {
                const u32 k = b.GetU8();
                Val& r = Nuevo(i, I32);
                if (po == Opcode::SignedSaturation && k >= 32) {
                    if (!a.IsImmediate())
                        De(a).quedan--;
                    r.k = VAL_CTE;
                    return;
                }
                Arg(r, a, I32);
                if (po == Opcode::SignedSaturation) {
                    r.c.I(1u << (k - 1));
                    r.c.O(W_SUMA);
                }
                r.c.I(1u << k);
                r.c.O(W_GE_U);
                Listo(i);
                return;
            }
            default:
                break;
            }
        }
        if (op == Opcode::GetGEFromOp && GeDePar(i, p))
            return;
        PorAyuda(i, p, kOpDerivada + static_cast<u32>(po));
    }

    // Sumas y restas de cuatro bytes o dos mitades: en un vector.

    void Par(const IR::Inst& i, u32 op) {
        Val& r = Nuevo(i, I32);
        for (size_t k = 0; k < 2; k++) {
            Arg(r, i.GetArg(k), I32);
            r.c.V(V_i32x4_splat);
        }
        r.c.V(op);
        r.c.VCarril(V_i32x4_extract, 0);
        Listo(i);
    }

    /// La mitad de la suma o de la resta. Suma: (a y b) + (a ox b) / 2;
    /// resta: (a ox b) / 2 - (no a y b).
    void ParMedia(const IR::Inst& i, u32 tam, bool con_signo, bool resta) {
        const IR::Value a = i.GetArg(0), b = i.GetArg(1);
        Repite(a, I32);
        Repite(b, I32);
        Codigo x, y;
        Usa(x, a, I32);
        Usa(y, b, I32);
        Val& r = Nuevo(i, I32);
        Depende(r, a);
        Depende(r, b);
        r.c.Mete(x);
        r.c.Mete(y);
        r.c.O(W_OX);
        r.c.V(V_i32x4_splat);
        r.c.I(1);
        r.c.V(tam == 1 ? (con_signo ? V_i8x16_shr_s : V_i8x16_shr_u) : (con_signo ? V_i16x8_shr_s : V_i16x8_shr_u));
        r.c.Mete(x);
        if (resta) {
            r.c.I(0xFFFFFFFF);
            r.c.O(W_OX);
        }
        r.c.Mete(y);
        r.c.O(W_Y);
        r.c.V(V_i32x4_splat);
        r.c.V(tam == 1 ? (resta ? V_i8x16_sub : V_i8x16_add) : (resta ? V_i16x8_sub : V_i16x8_add));
        r.c.VCarril(V_i32x4_extract, 0);
        Listo(i);
    }

    /// Marcas GE de una de ellas: un byte de unos donde no hay acarreo de la
    /// resta, hay acarreo de la suma o el resultado con signo no es negativo.
    bool GeDePar(const IR::Inst& i, const IR::Inst& p) {
        u32 op, comp;
        bool con_cero = false, con_a = false;
        switch (p.GetOpcode()) {
        case Opcode::PackedAddU8:
            op = V_i8x16_add, comp = V_i8x16_lt_u, con_a = true;
            break;
        case Opcode::PackedAddU16:
            op = V_i16x8_add, comp = V_i16x8_lt_u, con_a = true;
            break;
        case Opcode::PackedAddS8:
            op = V_i8x16_add_sat_s, comp = V_i8x16_ge_s, con_cero = true;
            break;
        case Opcode::PackedAddS16:
            op = V_i16x8_add_sat_s, comp = V_i16x8_ge_s, con_cero = true;
            break;
        case Opcode::PackedSubU8:
            op = 0, comp = V_i8x16_ge_u;
            break;
        case Opcode::PackedSubU16:
            op = 0, comp = V_i16x8_ge_u;
            break;
        case Opcode::PackedSubS8:
            op = 0, comp = V_i8x16_ge_s;
            break;
        case Opcode::PackedSubS16:
            op = 0, comp = V_i16x8_ge_s;
            break;
        default:
            return false;
        }
        const IR::Value a = p.GetArg(0), b = p.GetArg(1);
        if (con_a)
            Repite(a, I32);
        Val& r = Nuevo(i, I32);
        Codigo x;
        if (con_a) {
            Depende(r, a);
            Usa(x, a, I32);
            r.c.Mete(x);
        } else {
            Arg(r, a, I32);
        }
        r.c.V(V_i32x4_splat);
        Arg(r, b, I32);
        r.c.V(V_i32x4_splat);
        if (op)
            r.c.V(op);
        if (con_a) {
            r.c.Mete(x);
            r.c.V(V_i32x4_splat);
        } else if (con_cero) {
            r.c.Vector(0, 0);
        }
        r.c.V(comp);
        r.c.VCarril(V_i32x4_extract, 0);
        Listo(i);
        return true;
    }

    /// NZCV de una suma o resta con acarreo, o de cualquier otra cosa.
    void Empaquetado(const IR::Inst& i) {
        const IR::Inst& p = *i.GetArg(0).GetInst();
        const bool resta = p.GetOpcode() == Opcode::Sub32;
        ASSERT_MSG(resta || p.GetOpcode() == Opcode::Add32, "NZCV de una operación que no se conoce");
        const IR::Value a = p.GetArg(0), b = p.GetArg(1), c = p.GetArg(2);
        const u32 x = Temporal(I32), y = Temporal(I32), r = Temporal(I32), v = Temporal(I32), l = Temporal(I64);
        const auto pon = [&](const IR::Value& w, u32 t) {
            Codigo s;
            Usa(s, w, I32);
            o.Mete(s);
            o.Pon(t);
        };
        pon(a, x);
        {
            Codigo s;
            Usa(s, b, I32);
            o.Mete(s);
            if (resta) {
                o.I(0xFFFFFFFF);
                o.O(W_OX);
            }
            o.Pon(y);
        }
        o.Lee(x);
        o.O(W_EXT_U);
        o.Lee(y);
        o.O(W_EXT_U);
        o.O(W_SUMA64);
        {
            Codigo s;
            Usa(s, c, I32);
            o.Mete(s);
        }
        o.O(W_EXT_U);
        o.O(W_SUMA64);
        o.PonYLee(l);
        o.O(W_BAJA);
        o.PonYLee(r);
        NzDe(r);
        o.Lee(l);
        o.L(3);
        o.O(W_SHR_U64);
        o.O(W_BAJA);
        o.I(0x20000000);
        o.O(W_Y);
        o.O(W_O);
        o.Lee(x);
        o.Lee(r);
        o.O(W_OX);
        o.Lee(y);
        o.Lee(r);
        o.O(W_OX);
        o.O(W_Y);
        o.I(3);
        o.O(W_SHR_U);
        o.I(0x10000000);
        o.O(W_Y);
        o.O(W_O);
        o.Pon(v);
        Val& q = vals[i.GetName()];
        const s32 quedan = q.quedan;
        q = {};
        q.k = VAL_EXPR;
        q.t = I32;
        q.quedan = quedan;
        q.barato = true;
        q.c.Lee(v);
    }

    /// Deja en la pila de `s` las marcas de un valor NZCV, empaquetadas.
    void UsaNzcv(Codigo& s, const IR::Value& v) {
        if (v.IsImmediate()) {
            s.I(0);
            return;
        }
        if (De(v).k == VAL_PSEUDO) {
            IR::Inst& i = *v.GetInst();
            if (i.GetOpcode() == Opcode::GetNZCVFromOp) {
                Empaquetado(i);
            } else if (i.GetOpcode() == Opcode::GetNZFromOp) {
                const IR::Value a = i.GetArg(0);
                const u32 r = Temporal(I32), t = Temporal(I32);
                Codigo c;
                UsaNz(c, a);
                o.Mete(c);
                o.PonYLee(r);
                NzDe(r);
                o.Pon(t);
                Val& q = De(v);
                q.k = VAL_EXPR;
                q.t = I32;
                q.barato = true;
                q.c = {};
                q.c.Lee(t);
            } else {
                const bool d = i.GetOpcode() == Opcode::FPCompare64;
                const TipoW t = d ? F64 : F32;
                const u32 x = Temporal(t), y = Temporal(t), z = Temporal(I32);
                Codigo c;
                Usa(c, i.GetArg(0), t);
                c.Pon(x);
                Usa(c, i.GetArg(1), t);
                c.Pon(y);
                o.Mete(c);
                ComparaF(o, d, x, y);
                o.Pon(z);
                Val& q = De(v);
                q.k = VAL_EXPR;
                q.t = I32;
                q.barato = true;
                q.c = {};
                q.c.Lee(z);
            }
        }
        Usa(s, v, I32);
    }

    /// Valor de 32 bits con el mismo signo y que es cero cuando lo es `a`.
    void UsaNz(Codigo& s, const IR::Value& a) {
        if (a.GetType() != IR::Type::U64) {
            Usa(s, a, I32);
            return;
        }
        Repite(a, I64);
        Codigo x;
        Usa(x, a, I64);
        s.Mete(x);
        s.L(32);
        s.O(W_SHR_U64);
        s.O(W_BAJA);
        s.Mete(x);
        s.O(W_BAJA);
        s.I(0);
        s.O(W_NE);
        s.O(W_O);
    }

    void PonNzcv(const IR::Value& v, u32 tipo) {
        // Antes de tocar las marcas, lo que las lee.
        if (tipo == MARCAS_RESTA || tipo == MARCAS_SUMA) {
            const IR::Inst& p = *v.GetInst()->GetArg(0).GetInst();
            Codigo a, b;
            Usa(a, p.GetArg(0), I32);
            Usa(b, p.GetArg(1), I32);
            Suelta(kDepMarcas, 0, false);
            De(v).quedan--;
            // `b` puede leer las marcas de antes (SBC): los dos, antes de escribir.
            o.Mete(a);
            o.Mete(b);
            o.Pon(fl_b);
            o.Pon(fl_a);
            return;
        }
        Codigo s;
        UsaNzcv(s, v);
        Suelta(kDepMarcas, 0, false);
        o.Mete(s);
        o.Pon(fl_a);
    }

    void PonNz(const IR::Value& nz) {
        Codigo s;
        if (!nz.IsImmediate() && De(nz).k == VAL_PSEUDO && nz.GetInst()->GetOpcode() == Opcode::GetNZFromOp) {
            UsaNz(s, nz.GetInst()->GetArg(0));
            De(nz).quedan--;
        } else {
            // De unas marcas empaquetadas: N en el signo y cero si Z.
            UsaNzcv(s, nz);
            const u32 t = Temporal(I32);
            s.PonYLee(t);
            s.I(0x80000000);
            s.O(W_Y);
            s.Lee(t);
            s.I(0x40000000);
            s.O(W_Y);
            s.O(W_EQZ);
            s.O(W_O);
        }
        Suelta(kDepMarcas, 0, false);
        o.Mete(s);
        o.Pon(fl_r);
    }

    static u32 Redondeo(const IR::Value& v) { return v.GetU8(); }

    /// Redondeo a entero antes de convertir. Falso: no hay instrucción para ese modo.
    static bool OpRedondeo(FP::RoundingMode m, u8 (&op)[2], u32& v) {
        switch (m) {
        case FP::RoundingMode::ToNearest_TieEven:
            op[0] = W_FCERCA, op[1] = W_DCERCA, v = V_f32x4_nearest;
            return true;
        case FP::RoundingMode::TowardsPlusInfinity:
            op[0] = W_FARRIBA, op[1] = W_DARRIBA, v = V_f32x4_ceil;
            return true;
        case FP::RoundingMode::TowardsMinusInfinity:
            op[0] = W_FABAJO, op[1] = W_DABAJO, v = V_f32x4_floor;
            return true;
        case FP::RoundingMode::TowardsZero:
            op[0] = W_FTRUNCA, op[1] = W_DTRUNCA, v = V_f32x4_trunc;
            return true;
        default:
            return false;
        }
    }

    void AFijo(const IR::Inst& i, bool doble, bool sin_signo) {
        const auto modo = static_cast<FP::RoundingMode>(Redondeo(i.GetArg(2)));
        const u32 fbits = i.GetArg(1).GetU8();
        u8 op[2];
        u32 ov;
        if (!OpRedondeo(modo, op, ov)) {
            Ayudada(i);
            return;
        }
        Val& r = Nuevo(i, I32);
        bool d = doble;
        Arg(r, i.GetArg(0), doble ? F64 : F32);
        if (fbits) {
            if (!d)
                r.c.O(W_D_DE_F32);
            d = true;
            r.c.D(std::bit_cast<u64>(std::ldexp(1.0, static_cast<int>(fbits))));
            r.c.O(W_DMUL);
        }
        if (modo != FP::RoundingMode::TowardsZero)
            r.c.O(op[d]);
        r.c.O(W_VARIAS);
        r.c.O(static_cast<u8>((d ? S_I32_DE_F64S : S_I32_DE_F32S) + (sin_signo ? 1 : 0)));
        Listo(i);
    }

    void DeFijo(const IR::Inst& i, bool doble, bool sin_signo, u32 bits) {
        const auto modo = static_cast<FP::RoundingMode>(Redondeo(i.GetArg(2)));
        const u32 fbits = i.GetArg(1).GetU8();
        if (!doble && bits == 32 && modo != FP::RoundingMode::ToNearest_TieEven) {
            Ayudada(i);
            return;
        }
        Val& r = Nuevo(i, doble ? F64 : F32);
        Arg(r, i.GetArg(0), I32);
        if (bits == 16 && !sin_signo)
            r.c.O(W_EXT16_S);
        r.c.O(doble ? (sin_signo ? W_D_DE_I32U : W_D_DE_I32S) : (sin_signo ? W_F_DE_I32U : W_F_DE_I32S));
        if (fbits) {
            if (doble) {
                r.c.D(std::bit_cast<u64>(std::ldexp(1.0, -static_cast<int>(fbits))));
                r.c.O(W_DMUL);
            } else {
                r.c.F(std::bit_cast<u32>(std::ldexp(1.0f, -static_cast<int>(fbits))));
                r.c.O(W_FMUL);
            }
        }
        Listo(i);
    }

    // ==== Una operación ===========================================================

    void Una(const IR::Inst& i) {
        const Opcode op = i.GetOpcode();
        if (EsDerivada(op)) {
            Derivada(i);
            return;
        }
        switch (op) {
        case Opcode::Void:
        case Opcode::Breakpoint:
        case Opcode::PushRSB:
        case Opcode::A32DataSynchronizationBarrier:
        case Opcode::A32DataMemoryBarrier:
        case Opcode::A32InstructionSynchronizationBarrier:
        case Opcode::A32UpdateUpperLocationDescriptor:
            return;

        case Opcode::A32GetRegister: {
            const u32 r = NumReg(i.GetArg(0));
            Val& v = Nuevo(i, I32);
            v.c.Lee(l_reg[r]);
            v.barato = true;
            v.dep = 1u << r;
            Listo(i);
            return;
        }
        case Opcode::A32SetRegister: {
            const u32 r = NumReg(i.GetArg(0));
            if (r < 15) {
                PonReg(r, i.GetArg(1));
                return;
            }
            Codigo s;
            Usa(s, i.GetArg(1), I32);
            if (A32::LocationDescriptor{n->ir->EndLocation()}.TFlag()) {
                s.I(1);
                s.O(W_O);
            }
            o.Mete(s);
            o.Pon(l_ret);
            pc_puesto = true;
            return;
        }
        case Opcode::A32BXWritePC: {
            // Con el bit de Thumb. Si no lo lleva y no está alineado a 4, lo
            // arregla quien lo reciba: no saldrá en ninguna tabla.
            Codigo s;
            Usa(s, i.GetArg(0), I32);
            o.Mete(s);
            o.Pon(l_ret);
            pc_puesto = true;
            return;
        }
        case Opcode::A32GetExtendedRegister32:
            LeeS(i, NumExt(i.GetArg(0).GetA32ExtRegRef()));
            return;
        case Opcode::A32GetExtendedRegister64:
            LeeD(i, NumExt(i.GetArg(0).GetA32ExtRegRef()));
            return;
        case Opcode::A32GetVector:
            LeeV(i, i.GetArg(0).GetA32ExtRegRef());
            return;
        case Opcode::A32SetExtendedRegister32:
            PonS(NumExt(i.GetArg(0).GetA32ExtRegRef()), i.GetArg(1));
            return;
        case Opcode::A32SetExtendedRegister64:
            PonD(NumExt(i.GetArg(0).GetA32ExtRegRef()), i.GetArg(1));
            return;
        case Opcode::A32SetVector:
            PonV(i.GetArg(0).GetA32ExtRegRef(), i.GetArg(1));
            return;

        case Opcode::A32SetCpsrNZCV: {
            const u8 s = SiguienteSuceso();
            PonNzcv(i.GetArg(0), s);
            AplicaSuceso(s);
            return;
        }
        case Opcode::A32SetCpsrNZCVRaw: {
            const u8 s = SiguienteSuceso();
            const IR::Value v = i.GetArg(0);
            if (s == SUC_DE_FPSCR) {
                Suelta(kDepMarcas, 0, false);
                De(v).quedan--;
                if (fmarcas == UnTipo(MARCAS_F32) || fmarcas == UnTipo(MARCAS_F64)) {
                    const bool d = fmarcas == UnTipo(MARCAS_F64);
                    o.Lee(d ? ff_da : ff_fa);
                    o.Pon(d ? fl_da : fl_fa);
                    o.Lee(d ? ff_db : ff_fb);
                    o.Pon(d ? fl_db : fl_fb);
                } else {
                    o.Lee(Empaqueta(true));
                    o.Pon(fl_a);
                }
            } else {
                Codigo c;
                Usa(c, v, I32);
                Suelta(kDepMarcas, 0, false);
                o.Mete(c);
                o.I(0xF0000000);
                o.O(W_Y);
                o.Pon(fl_a);
            }
            AplicaSuceso(s);
            return;
        }
        case Opcode::A32SetCpsrNZCVQ: {
            const u8 s = SiguienteSuceso();
            Repite(i.GetArg(0), I32);
            Codigo c;
            Usa(c, i.GetArg(0), I32);
            Suelta(kDepMarcas, 0, false);
            o.Lee(L_EST);
            o.Mete(c);
            o.I(27);
            o.O(W_SHR_U);
            o.I(1);
            o.O(W_Y);
            o.M(W_E32, offsetof(Estado, q));
            o.Mete(c);
            o.I(0xF0000000);
            o.O(W_Y);
            o.Pon(fl_a);
            AplicaSuceso(s);
            return;
        }
        case Opcode::A32SetCpsrNZ:
            PonNz(i.GetArg(0));
            AplicaSuceso(SiguienteSuceso());
            return;
        case Opcode::A32SetCpsrNZC: {
            const u8 s = SiguienteSuceso();
            const IR::Value c = i.GetArg(1);
            if (s == SUC_NZ) {
                PonNz(i.GetArg(0));  // El acarreo es el que ya había.
            } else {
                Codigo x;
                Usa(x, c, I32);
                PonNz(i.GetArg(0));
                Suelta(kDepMarcas, 0, false);
                o.Mete(x);
                o.Pon(fl_c);
            }
            AplicaSuceso(s);
            return;
        }
        case Opcode::A32GetCFlag: {
            Val& r = Nuevo(i, I32);
            Codigo s;
            Acarreo(s);
            r.c = s;
            r.dep = kDepMarcas;
            Listo(i);
            return;
        }
        case Opcode::A32OrQFlag: {
            Codigo s;
            Usa(s, i.GetArg(0), I32);
            o.Lee(L_EST);
            o.Lee(L_EST);
            o.M(W_L32, offsetof(Estado, q));
            o.Mete(s);
            o.O(W_O);
            o.M(W_E32, offsetof(Estado, q));
            return;
        }
        case Opcode::A32GetGEFlags: {
            const u32 v = Temporal(I32);
            o.Lee(L_EST);
            o.M(W_L32, offsetof(Estado, ge));
            o.Pon(v);
            Val& r = Nuevo(i, I32);
            r.c.Lee(v);
            r.barato = true;
            return;
        }
        case Opcode::A32SetGEFlags: {
            Codigo s;
            Usa(s, i.GetArg(0), I32);
            o.Lee(L_EST);
            o.Mete(s);
            o.M(W_E32, offsetof(Estado, ge));
            return;
        }
        case Opcode::A32SetGEFlagsCompressed: {
            // Bits 16 a 19, cada uno a un byte entero.
            Codigo s;
            Usa(s, i.GetArg(0), I32);
            o.Lee(L_EST);
            o.Mete(s);
            o.I(16);
            o.O(W_SHR_U);
            o.I(15);
            o.O(W_Y);
            o.I(0x00204081);
            o.O(W_MUL);
            o.I(0x01010101);
            o.O(W_Y);
            o.I(255);
            o.O(W_MUL);
            o.M(W_E32, offsetof(Estado, ge));
            return;
        }
        case Opcode::A32SetCheckBit:
            comprueba = i.GetArg(0);
            return;
        case Opcode::A32GetFpscrNZCV: {
            // Copiarlas al CPSR se hace allí, sin calcularlas.
            Val& r = Nuevo(i, I32);
            r.k = VAL_PSEUDO;
            if (cuenta[i.GetName()] == 1 && suceso < n->sucesos.size() && n->sucesos[suceso] == SUC_DE_FPSCR)
                return;
            const u32 v = Empaqueta(true);
            r.k = VAL_EXPR;
            r.c.Lee(v);
            r.barato = true;
            return;
        }
        case Opcode::A32SetFpscrNZCV: {
            const u8 s = SiguienteSuceso();
            const IR::Value v = i.GetArg(0);
            if (s == SUC_FBASE + MARCAS_F32 || s == SUC_FBASE + MARCAS_F64) {
                const bool d = s == SUC_FBASE + MARCAS_F64;
                const IR::Inst& p = *v.GetInst();
                Codigo c;
                Usa(c, p.GetArg(0), d ? F64 : F32);
                Usa(c, p.GetArg(1), d ? F64 : F32);
                De(v).quedan--;
                o.Mete(c);
                o.Pon(d ? ff_db : ff_fb);
                o.Pon(d ? ff_da : ff_fa);
            } else {
                Codigo c;
                UsaNzcv(c, v);
                o.Mete(c);
                o.Pon(ff_a);
            }
            AplicaSuceso(s);
            return;
        }
        case Opcode::GetNZFromOp:
        case Opcode::FPCompare32:
        case Opcode::FPCompare64: {
            // Se calcula donde se usa; sus argumentos se guardan solos si hace falta.
            Val& r = Nuevo(i, I32);
            r.k = VAL_PSEUDO;
            if (r.quedan > 1) {
                Codigo s;
                UsaNzcv(s, IR::Value{const_cast<IR::Inst*>(&i)});
                r.quedan++;
            }
            return;
        }
        case Opcode::NZCVFromPackedFlags: {
            Val& r = Nuevo(i, I32);
            Arg(r, i.GetArg(0), I32);
            r.c.I(0xF0000000);
            r.c.O(W_Y);
            Listo(i);
            return;
        }
        case Opcode::GetCFlagFromNZCV: {
            Codigo s;
            UsaNzcv(s, i.GetArg(0));
            const u32 v = Temporal(I32);
            o.Mete(s);
            o.I(29);
            o.O(W_SHR_U);
            o.I(1);
            o.O(W_Y);
            o.Pon(v);
            Val& r = Nuevo(i, I32);
            r.c.Lee(v);
            r.barato = true;
            return;
        }
        case Opcode::ConditionalSelect32:
        case Opcode::ConditionalSelect64:
        case Opcode::ConditionalSelectNZCV: {
            const bool nzcv = op == Opcode::ConditionalSelectNZCV;
            const TipoW t = op == Opcode::ConditionalSelect64 ? I64 : I32;
            Codigo c, a, b;
            Cumple(c, static_cast<u32>(i.GetArg(0).GetCond()));
            if (nzcv) {
                UsaNzcv(a, i.GetArg(1));
                UsaNzcv(b, i.GetArg(2));
            } else {
                Usa(a, i.GetArg(1), t);
                Usa(b, i.GetArg(2), t);
            }
            const u32 v = Temporal(t);
            o.Mete(a);
            o.Mete(b);
            o.Mete(c);
            o.O(W_ELIGE);
            o.Pon(v);
            Val& r = Nuevo(i, t);
            r.c.Lee(v);
            r.barato = true;
            return;
        }

        case Opcode::A32ReadMemory8:
            Lectura(i, 1);
            return;
        case Opcode::A32ReadMemory16:
            Lectura(i, 2);
            return;
        case Opcode::A32ReadMemory32:
            Lectura(i, 4);
            return;
        case Opcode::A32ReadMemory64:
            Lectura(i, 8);
            return;
        case Opcode::A32WriteMemory8:
            Escritura(i, 1);
            return;
        case Opcode::A32WriteMemory16:
            Escritura(i, 2);
            return;
        case Opcode::A32WriteMemory32:
            Escritura(i, 4);
            return;
        case Opcode::A32WriteMemory64:
            Escritura(i, 8);
            return;
        case Opcode::A32ExclusiveReadMemory8:
            LecturaExclusiva(i, 1);
            return;
        case Opcode::A32ExclusiveReadMemory16:
            LecturaExclusiva(i, 2);
            return;
        case Opcode::A32ExclusiveReadMemory32:
            LecturaExclusiva(i, 4);
            return;
        case Opcode::A32ExclusiveReadMemory64:
            LecturaExclusiva(i, 8);
            return;
        case Opcode::A32ExclusiveWriteMemory8:
            EscrituraExclusiva(i, 1);
            return;
        case Opcode::A32ExclusiveWriteMemory16:
            EscrituraExclusiva(i, 2);
            return;
        case Opcode::A32ExclusiveWriteMemory32:
            EscrituraExclusiva(i, 4);
            return;
        case Opcode::A32ExclusiveWriteMemory64:
            EscrituraExclusiva(i, 8);
            return;
        case Opcode::A32ClearExclusive:
            o.Lee(L_EST);
            o.I(0);
            o.M(W_E32, offsetof(Estado, ex_tam));
            return;

        case Opcode::A32CoprocGetOneWord: {
            const int hilo = RegistroDeHilo(i.GetArg(0).GetCoprocInfo());
            ASSERT(hilo);
            const u32 v = Temporal(I32);
            o.Lee(L_EST);
            o.M(W_L32, hilo == 1 ? offsetof(Estado, tpidruro) : offsetof(Estado, tpidrurw));
            o.Pon(v);
            Val& r = Nuevo(i, I32);
            r.c.Lee(v);
            r.barato = true;
            return;
        }
        case Opcode::A32CoprocSendOneWord: {
            const int hilo = RegistroDeHilo(i.GetArg(0).GetCoprocInfo());
            ASSERT(hilo);
            Codigo s;
            Usa(s, i.GetArg(1), I32);
            o.Lee(L_EST);
            o.Mete(s);
            o.M(W_E32, hilo == 1 ? offsetof(Estado, tpidruro) : offsetof(Estado, tpidrurw));
            return;
        }

        // ---- Enteros ----
        case Opcode::Add32:
            SumaResta(i, false);
            return;
        case Opcode::Sub32:
            SumaResta(i, true);
            return;
        case Opcode::Mul32:
            Binaria(i, I32, W_MUL);
            return;
        case Opcode::And32:
            Binaria(i, I32, W_Y);
            return;
        case Opcode::Or32:
            Binaria(i, I32, W_O);
            return;
        case Opcode::Eor32:
            Binaria(i, I32, W_OX);
            return;
        case Opcode::And64:
            Binaria(i, I64, W_Y64);
            return;
        case Opcode::Or64:
            Binaria(i, I64, W_O64);
            return;
        case Opcode::Eor64:
            Binaria(i, I64, W_OX64);
            return;
        case Opcode::Mul64:
            Binaria(i, I64, W_MUL64);
            return;
        case Opcode::AndNot32:
        case Opcode::AndNot64: {
            const bool l = op == Opcode::AndNot64;
            Val& r = Nuevo(i, l ? I64 : I32);
            Arg(r, i.GetArg(0), r.t);
            Arg(r, i.GetArg(1), r.t);
            if (l)
                r.c.L(~u64(0));
            else
                r.c.I(0xFFFFFFFF);
            r.c.O(l ? W_OX64 : W_OX);
            r.c.O(l ? W_Y64 : W_Y);
            Listo(i);
            return;
        }
        case Opcode::Not32:
        case Opcode::Not64: {
            const bool l = op == Opcode::Not64;
            Val& r = Nuevo(i, l ? I64 : I32);
            Arg(r, i.GetArg(0), r.t);
            if (l)
                r.c.L(~u64(0));
            else
                r.c.I(0xFFFFFFFF);
            r.c.O(l ? W_OX64 : W_OX);
            Listo(i);
            return;
        }
        case Opcode::Add64:
        case Opcode::Sub64: {
            const bool resta = op == Opcode::Sub64;
            const IR::Value c = i.GetArg(2);
            Val& r = Nuevo(i, I64);
            Arg(r, i.GetArg(0), I64);
            Arg(r, i.GetArg(1), I64);
            r.c.O(resta ? W_RESTA64 : W_SUMA64);
            if (!c.IsImmediate() || c.GetU1() != resta) {
                Arg(r, c, I64);
                r.c.O(W_SUMA64);
                if (resta) {
                    r.c.L(1);
                    r.c.O(W_RESTA64);
                }
            }
            Listo(i);
            return;
        }
        case Opcode::LogicalShiftLeft32:
            Desplaza(i, W_SHL);
            return;
        case Opcode::LogicalShiftRight32:
            Desplaza(i, W_SHR_U);
            return;
        case Opcode::ArithmeticShiftRight32:
            Desplaza(i, W_SHR_S);
            return;
        case Opcode::RotateRight32:
            Desplaza(i, W_ROTR);
            return;
        case Opcode::RotateRightExtended: {
            Val& r = Nuevo(i, I32);
            Arg(r, i.GetArg(0), I32);
            r.c.I(1);
            r.c.O(W_SHR_U);
            Arg(r, i.GetArg(1), I32);
            r.c.I(31);
            r.c.O(W_SHL);
            r.c.O(W_O);
            Listo(i);
            return;
        }
        case Opcode::LogicalShiftLeft64:
        case Opcode::LogicalShiftRight64:
        case Opcode::ArithmeticShiftRight64: {
            const IR::Value k = i.GetArg(1);
            if (!k.IsImmediate()) {
                Ayudada(i);
                return;
            }
            u32 v = k.GetU8();
            Val& r = Nuevo(i, I64);
            if (op == Opcode::ArithmeticShiftRight64)
                v = std::min(v, 63u);
            if (v > 63) {
                if (!i.GetArg(0).IsImmediate())
                    De(i.GetArg(0)).quedan--;
                r.k = VAL_CTE;
                return;
            }
            Arg(r, i.GetArg(0), I64);
            if (v) {
                r.c.L(v);
                r.c.O(op == Opcode::LogicalShiftLeft64 ? W_SHL64 : op == Opcode::LogicalShiftRight64 ? W_SHR_U64 : W_SHR_S64);
            }
            Listo(i);
            return;
        }
        case Opcode::UnsignedDiv32:
        case Opcode::SignedDiv32: {
            const bool con_signo = op == Opcode::SignedDiv32;
            const IR::Value a = i.GetArg(0), b = i.GetArg(1);
            Repite(a, I32);
            Repite(b, I32);
            Codigo x, y;
            Usa(x, a, I32);
            Usa(y, b, I32);
            const u32 v = Temporal(I32);
            if (con_signo) {
                // Entre -1 es cambiar de signo: con el mínimo, WebAssembly para.
                o.Mete(y);
                o.I(0xFFFFFFFF);
                o.O(W_EQ);
                AbreSi();
                o.I(0);
                o.Mete(x);
                o.O(W_RESTA);
                o.Pon(v);
                o.O(W_SINO);
            }
            o.I(0);
            o.Pon(v);
            o.Mete(y);
            AbreSi();
            o.Mete(x);
            o.Mete(y);
            o.O(con_signo ? W_DIV_S : W_DIV_U);
            o.Pon(v);
            CierraSi();
            if (con_signo)
                CierraSi();
            Val& r = Nuevo(i, I32);
            r.c.Lee(v);
            r.barato = true;
            return;
        }
        case Opcode::Pack2x32To1x64: {
            Val& r = Nuevo(i, I64);
            Arg(r, i.GetArg(0), I64);
            Arg(r, i.GetArg(1), I64);
            r.c.L(32);
            r.c.O(W_SHL64);
            r.c.O(W_O64);
            Listo(i);
            return;
        }
        case Opcode::LeastSignificantWord: {
            Val& r = Nuevo(i, I32);
            const IR::Value a = i.GetArg(0);
            if (!a.IsImmediate() && (De(a).k == VAL_CARRIL && De(a).tam == 8)) {
                Mitad(r, a, 0);
            } else {
                Arg(r, a, I32);
            }
            Listo(i);
            return;
        }
        case Opcode::MostSignificantWord: {
            Val& r = Nuevo(i, I32);
            const IR::Value a = i.GetArg(0);
            if (!a.IsImmediate() && (De(a).k == VAL_CARRIL && De(a).tam == 8)) {
                Mitad(r, a, 1);
            } else {
                Arg(r, a, I64);
                r.c.L(32);
                r.c.O(W_SHR_U64);
                r.c.O(W_BAJA);
            }
            Listo(i);
            return;
        }
        case Opcode::LeastSignificantHalf:
        case Opcode::LeastSignificantByte: {
            Val& r = Nuevo(i, I32);
            Arg(r, i.GetArg(0), I32, false);
            r.sucio = true;
            Listo(i);
            return;
        }
        case Opcode::MostSignificantBit: {
            Val& r = Nuevo(i, I32);
            Arg(r, i.GetArg(0), I32);
            r.c.I(31);
            r.c.O(W_SHR_U);
            Listo(i);
            return;
        }
        case Opcode::IsZero32:
            Unaria(i, I32, W_EQZ, I32);
            return;
        case Opcode::IsZero64:
            Unaria(i, I64, W_EQZ64, I32);
            return;
        case Opcode::TestBit: {
            const IR::Value k = i.GetArg(1);
            if (!k.IsImmediate()) {
                Ayudada(i);
                return;
            }
            Val& r = Nuevo(i, I32);
            Arg(r, i.GetArg(0), I64);
            r.c.L(k.GetU8());
            r.c.O(W_SHR_U64);
            r.c.O(W_BAJA);
            r.c.I(1);
            r.c.O(W_Y);
            Listo(i);
            return;
        }
        case Opcode::SignExtendByteToWord:
        case Opcode::SignExtendHalfToWord:
        case Opcode::ZeroExtendByteToWord:
        case Opcode::ZeroExtendHalfToWord:
        case Opcode::SignExtendByteToLong:
        case Opcode::SignExtendHalfToLong:
        case Opcode::ZeroExtendByteToLong:
        case Opcode::ZeroExtendHalfToLong:
            Extiende(i);
            return;
        case Opcode::SignExtendWordToLong:
            Unaria(i, I32, W_EXT_S, I64);
            return;
        case Opcode::ZeroExtendWordToLong: {
            Val& r = Nuevo(i, I64);
            Arg(r, i.GetArg(0), I64);
            Listo(i);
            return;
        }
        case Opcode::ByteReverseWord: {
            Repite(i.GetArg(0), I32);
            Val& r = Nuevo(i, I32);
            Depende(r, i.GetArg(0));
            Codigo s;
            Usa(s, i.GetArg(0), I32);
            r.c.Mete(s);
            r.c.I(8);
            r.c.O(W_ROTL);
            r.c.I(0x00FF00FF);
            r.c.O(W_Y);
            r.c.Mete(s);
            r.c.I(8);
            r.c.O(W_ROTR);
            r.c.I(0xFF00FF00);
            r.c.O(W_Y);
            r.c.O(W_O);
            Listo(i);
            return;
        }
        case Opcode::ByteReverseHalf: {
            Repite(i.GetArg(0), I32);
            Val& r = Nuevo(i, I32);
            Depende(r, i.GetArg(0));
            Codigo s;
            Usa(s, i.GetArg(0), I32);
            r.c.Mete(s);
            r.c.I(8);
            r.c.O(W_SHR_U);
            r.c.Mete(s);
            r.c.I(8);
            r.c.O(W_SHL);
            r.c.O(W_O);
            r.sucio = true;
            Listo(i);
            return;
        }
        case Opcode::CountLeadingZeros32:
            Unaria(i, I32, W_CLZ, I32);
            return;
        case Opcode::SignedSaturation:
        case Opcode::UnsignedSaturation: {
            const IR::Value a = i.GetArg(0);
            const u32 k = i.GetArg(1).GetU8();
            const bool con_signo = op == Opcode::SignedSaturation;
            if (con_signo && k >= 32) {
                Val& r = Nuevo(i, I32);
                Arg(r, a, I32);
                Listo(i);
                return;
            }
            const u32 bajo = con_signo ? 0u - (1u << (k - 1)) : 0;
            const u32 alto = con_signo ? (1u << (k - 1)) - 1 : (k >= 32 ? 0xFFFFFFFF : (1u << k) - 1);
            Repite(a, I32);
            Val& r = Nuevo(i, I32);
            Depende(r, a);
            Codigo s;
            Usa(s, a, I32);
            r.c.I(bajo);
            r.c.I(alto);
            r.c.Mete(s);
            r.c.Mete(s);
            r.c.I(alto);
            r.c.O(W_GT_S);
            r.c.O(W_ELIGE);
            r.c.Mete(s);
            r.c.I(bajo);
            r.c.O(W_LT_S);
            r.c.O(W_ELIGE);
            Listo(i);
            return;
        }
        case Opcode::SignedSaturatedAddWithFlag32:
        case Opcode::SignedSaturatedSubWithFlag32: {
            Val& r = Nuevo(i, I32);
            const u32 l = Temporal(I64), t = Temporal(I32);
            Arg(r, i.GetArg(0), I32);
            r.c.O(W_EXT_S);
            Arg(r, i.GetArg(1), I32);
            r.c.O(W_EXT_S);
            r.c.O(op == Opcode::SignedSaturatedAddWithFlag32 ? W_SUMA64 : W_RESTA64);
            r.c.PonYLee(l);
            r.c.O(W_BAJA);
            r.c.PonYLee(t);
            // El signo del resultado de 64 bits dice hacia dónde se pasa.
            r.c.Lee(l);
            r.c.L(63);
            r.c.O(W_SHR_S64);
            r.c.O(W_BAJA);
            r.c.I(0x7FFFFFFF);
            r.c.O(W_OX);
            r.c.Lee(t);
            r.c.O(W_EXT_S);
            r.c.Lee(l);
            r.c.O(W_EQ64);
            r.c.O(W_ELIGE);
            Listo(i);
            return;
        }
        case Opcode::PackedAddU8:
        case Opcode::PackedAddS8:
            Par(i, V_i8x16_add);
            return;
        case Opcode::PackedAddU16:
        case Opcode::PackedAddS16:
            Par(i, V_i16x8_add);
            return;
        case Opcode::PackedSubU8:
        case Opcode::PackedSubS8:
            Par(i, V_i8x16_sub);
            return;
        case Opcode::PackedSubU16:
        case Opcode::PackedSubS16:
            Par(i, V_i16x8_sub);
            return;
        case Opcode::PackedSaturatedAddU8:
            Par(i, V_i8x16_add_sat_u);
            return;
        case Opcode::PackedSaturatedAddS8:
            Par(i, V_i8x16_add_sat_s);
            return;
        case Opcode::PackedSaturatedSubU8:
            Par(i, V_i8x16_sub_sat_u);
            return;
        case Opcode::PackedSaturatedSubS8:
            Par(i, V_i8x16_sub_sat_s);
            return;
        case Opcode::PackedSaturatedAddU16:
            Par(i, V_i16x8_add_sat_u);
            return;
        case Opcode::PackedSaturatedAddS16:
            Par(i, V_i16x8_add_sat_s);
            return;
        case Opcode::PackedSaturatedSubU16:
            Par(i, V_i16x8_sub_sat_u);
            return;
        case Opcode::PackedSaturatedSubS16:
            Par(i, V_i16x8_sub_sat_s);
            return;
        case Opcode::PackedHalvingAddU8:
        case Opcode::PackedHalvingAddS8:
            ParMedia(i, 1, op == Opcode::PackedHalvingAddS8, false);
            return;
        case Opcode::PackedHalvingAddU16:
        case Opcode::PackedHalvingAddS16:
            ParMedia(i, 2, op == Opcode::PackedHalvingAddS16, false);
            return;
        case Opcode::PackedHalvingSubU8:
        case Opcode::PackedHalvingSubS8:
            ParMedia(i, 1, op == Opcode::PackedHalvingSubS8, true);
            return;
        case Opcode::PackedHalvingSubU16:
        case Opcode::PackedHalvingSubS16:
            ParMedia(i, 2, op == Opcode::PackedHalvingSubS16, true);
            return;
        case Opcode::PackedSelect: {
            // (GE y b) o (no GE y a)
            const IR::Value g = i.GetArg(0);
            Repite(g, I32);
            Val& r = Nuevo(i, I32);
            Depende(r, g);
            Codigo s;
            Usa(s, g, I32);
            Arg(r, i.GetArg(1), I32);
            r.c.Mete(s);
            r.c.I(0xFFFFFFFF);
            r.c.O(W_OX);
            r.c.O(W_Y);
            Arg(r, i.GetArg(2), I32);
            r.c.Mete(s);
            r.c.O(W_Y);
            r.c.O(W_O);
            Listo(i);
            return;
        }

        // ---- Coma flotante ----
        case Opcode::FPAdd32:
            Flotante2(i, F32, W_FSUMA);
            return;
        case Opcode::FPSub32:
            Flotante2(i, F32, W_FRESTA);
            return;
        case Opcode::FPMul32:
            Flotante2(i, F32, W_FMUL);
            return;
        case Opcode::FPDiv32:
            Flotante2(i, F32, W_FDIV);
            return;
        case Opcode::FPAdd64:
            Flotante2(i, F64, W_DSUMA);
            return;
        case Opcode::FPSub64:
            Flotante2(i, F64, W_DRESTA);
            return;
        case Opcode::FPMul64:
            Flotante2(i, F64, W_DMUL);
            return;
        case Opcode::FPDiv64:
            Flotante2(i, F64, W_DDIV);
            return;
        case Opcode::FPMax32:
            Flotante2(i, F32, W_FMAX);
            return;
        case Opcode::FPMin32:
            Flotante2(i, F32, W_FMIN);
            return;
        case Opcode::FPMax64:
            Flotante2(i, F64, W_DMAX);
            return;
        case Opcode::FPMin64:
            Flotante2(i, F64, W_DMIN);
            return;
        case Opcode::FPSqrt32:
            Flotante1(i, F32, W_FRAIZ, F32);
            return;
        case Opcode::FPSqrt64:
            Flotante1(i, F64, W_DRAIZ, F64);
            return;
        case Opcode::FPNeg32:
            Unaria(i, F32, W_FNEG, F32);
            return;
        case Opcode::FPNeg64:
            Unaria(i, F64, W_DNEG, F64);
            return;
        case Opcode::FPAbs32:
            Unaria(i, F32, W_FABS, F32);
            return;
        case Opcode::FPAbs64:
            Unaria(i, F64, W_DABS, F64);
            return;
        case Opcode::FPSingleToDouble:
            Flotante1(i, F32, W_D_DE_F32, F64);
            return;
        case Opcode::FPDoubleToSingle:
            if (static_cast<FP::RoundingMode>(Redondeo(i.GetArg(1))) == FP::RoundingMode::ToNearest_TieEven)
                Flotante1(i, F64, W_F_DE_F64, F32);
            else
                Ayudada(i);
            return;
        case Opcode::FPSingleToFixedS32:
            AFijo(i, false, false);
            return;
        case Opcode::FPSingleToFixedU32:
            AFijo(i, false, true);
            return;
        case Opcode::FPDoubleToFixedS32:
            AFijo(i, true, false);
            return;
        case Opcode::FPDoubleToFixedU32:
            AFijo(i, true, true);
            return;
        case Opcode::FPFixedS32ToSingle:
            DeFijo(i, false, false, 32);
            return;
        case Opcode::FPFixedU32ToSingle:
            DeFijo(i, false, true, 32);
            return;
        case Opcode::FPFixedS32ToDouble:
            DeFijo(i, true, false, 32);
            return;
        case Opcode::FPFixedU32ToDouble:
            DeFijo(i, true, true, 32);
            return;
        case Opcode::FPFixedS16ToSingle:
            DeFijo(i, false, false, 16);
            return;
        case Opcode::FPFixedU16ToSingle:
            DeFijo(i, false, true, 16);
            return;
        case Opcode::FPFixedS16ToDouble:
            DeFijo(i, true, false, 16);
            return;
        case Opcode::FPFixedU16ToDouble:
            DeFijo(i, true, true, 16);
            return;

        case Opcode::VectorTable:
            vals[i.GetName()].k = VAL_PSEUDO;
            return;
        case Opcode::VectorTableLookup64:
            BuscaTabla(i);
            return;

        default:
            if (!DeVector(i))
                Ayudada(i);
            return;
        }
    }

    /// La mitad de un trozo de 64 bits de un vector.
    void Mitad(Val& r, const IR::Value& a, u32 cual) {
        Val& x = De(a);
        Depende(r, a);
        r.k = VAL_CARRIL;
        r.tam = 4;
        r.c = x.c;
        r.carril = static_cast<u8>(x.carril * 2 + cual);
        x.quedan--;
    }

    void Extiende(const IR::Inst& i) {
        const Opcode op = i.GetOpcode();
        const bool largo = op == Opcode::SignExtendByteToLong || op == Opcode::SignExtendHalfToLong || op == Opcode::ZeroExtendByteToLong || op == Opcode::ZeroExtendHalfToLong;
        const bool byte = op == Opcode::SignExtendByteToWord || op == Opcode::ZeroExtendByteToWord || op == Opcode::SignExtendByteToLong || op == Opcode::ZeroExtendByteToLong;
        const bool signo = op == Opcode::SignExtendByteToWord || op == Opcode::SignExtendHalfToWord || op == Opcode::SignExtendByteToLong || op == Opcode::SignExtendHalfToLong;
        const IR::Value a = i.GetArg(0);
        Val& r = Nuevo(i, I32);
        if (!largo && !a.IsImmediate() && De(a).k == VAL_CARGA && De(a).tam == (byte ? 1 : 2) && !De(a).signo) {
            Val& x = De(a);
            const s32 quedan = r.quedan;
            x.quedan--;
            r = x;
            r.quedan = quedan;
            r.signo = signo;
            Listo(i);
            return;
        }
        Arg(r, a, I32, !signo);
        if (signo)
            r.c.O(byte ? W_EXT8_S : W_EXT16_S);
        if (largo) {
            r.c.O(signo ? W_EXT_S : W_EXT_U);
            r.t = I64;
        }
        Listo(i);
    }

#include "dynarmic/backend/wasm/traductor_vectores.inc"
