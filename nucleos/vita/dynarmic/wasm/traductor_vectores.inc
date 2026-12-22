// PuchiEmulator: parte de la clase Emisor (traductor.cpp). NEON con las
// instrucciones de vectores de WebAssembly. Lo que no tiene una equivalencia
// corta lo hace la ayuda en C++.
// SPDX-License-Identifier: GPL-2.0-or-later

    /// VTBL y VTBX: hasta cuatro registros D de tabla.
    void BuscaTabla(const IR::Inst& i) {
        const IR::Inst& t = *i.GetArg(1).GetInst();
        u32 cuantos = 0;
        for (size_t k = 0; k < t.NumArgs(); k++)
            cuantos += t.GetArg(k).IsEmpty() ? 0 : 1;
        const IR::Value defecto = i.GetArg(0), indices = i.GetArg(2);
        Repite(indices, V128);
        const u32 v = Temporal(V128);
        Codigo in;
        Usa(in, indices, V128);
        Codigo s;
        for (u32 k = 0; k < cuantos; k += 2) {
            Usa(s, t.GetArg(k), V128);
            if (k + 1 < cuantos) {
                Usa(s, t.GetArg(k + 1), V128);
                MezclaD(s, 1, 0);
            } else {
                s.Vector(~u64(0), 0);
                s.V(V_and);
            }
            s.Mete(in);
            if (k) {
                s.Vector(0x1010101010101010, 0x1010101010101010);
                s.V(V_i8x16_sub);
            }
            s.V(V_swizzle);
            if (k)
                s.V(V_or);
        }
        if (!(defecto.IsImmediate() && defecto.GetU64() == 0)) {
            const u64 tope = 0x0101010101010101 * (cuantos * 8);
            Usa(s, defecto, V128);
            s.Mete(in);
            s.Vector(tope, tope);
            s.V(V_i8x16_lt_u);
            s.V(V_bitselect);
        }
        o.Mete(s);
        o.Pon(v);
        Val& r = Nuevo(i, V128);
        r.c.Lee(v);
        r.barato = true;
    }

    void VDesplaza(const IR::Inst& i, u32 op, u32 bits, bool con_signo) {
        u32 k = i.GetArg(1).GetU8();
        Val& r = Nuevo(i, V128);
        if (con_signo)
            k = std::min(k, bits - 1);
        if (k >= bits) {
            if (!i.GetArg(0).IsImmediate())
                De(i.GetArg(0)).quedan--;
            r.c.Vector(0, 0);
            r.barato = true;
            return;
        }
        Arg(r, i.GetArg(0), V128);
        if (k) {
            r.c.I(k);
            r.c.V(op);
        }
        Listo(i);
    }

    template<class Fn>
    void VMezcla2(const IR::Inst& i, Fn&& f) {
        Val& r = Nuevo(i, V128);
        Arg(r, i.GetArg(0), V128);
        Arg(r, i.GetArg(1), V128);
        r.c.Mezcla(f);
        Listo(i);
    }

    template<class Fn>
    void VMezcla1(const IR::Inst& i, Fn&& f) {
        Repite(i.GetArg(0), V128);
        Val& r = Nuevo(i, V128);
        Depende(r, i.GetArg(0));
        Codigo s;
        Usa(s, i.GetArg(0), V128);
        r.c.Mete(s);
        r.c.Mete(s);
        r.c.Mezcla(f);
        Listo(i);
    }

    /// Los dos operandos, repetidos las veces que haga falta.
    void VDos(const IR::Inst& i, Codigo& x, Codigo& y) {
        const IR::Value a = i.GetArg(0), b = i.GetArg(1);
        Repite(a, V128);
        Repite(b, V128);
        Usa(x, a, V128);
        Usa(y, b, V128);
    }

    Val& VNuevoDos(const IR::Inst& i) {
        Val& r = Nuevo(i, V128);
        for (size_t k = 0; k < 2; k++)
            Depende(r, i.GetArg(k));
        return r;
    }

    /// Junta parejas de elementos vecinos con una operación: a0+a1, a2+a3...
    void VParejas(const IR::Inst& i, u32 tam, bool bajos, u32 op, bool fp = false) {
        Codigo x, y;
        VDos(i, x, y);
        Val& r = VNuevoDos(i);
        for (u32 parte = 0; parte < 2; parte++) {
            r.c.Mete(x);
            r.c.Mete(y);
            r.c.Mezcla([&](int j) { return Pareja(static_cast<u32>(j), tam, bajos, parte); });
        }
        r.c.V(op);
        if (fp)
            Canoniza(i);
        Listo(i);
    }

    /// Byte `j` de los elementos pares (0) o impares (1) de dos vectores seguidos.
    static u32 Pareja(u32 j, u32 tam, bool bajos, u32 parte) {
        const u32 e = j / tam, medio = bajos ? 8 / tam : 16 / tam;
        const u32 mitad = medio / 2;
        const u32 k = e % medio;
        // Con solo las mitades bajas, la de arriba del resultado no importa.
        const u32 vector = k >= mitad ? 1 : 0;
        const u32 en = (k % std::max(mitad, 1u)) * 2 + parte;
        return vector * 16 + (en * tam + j % tam) % 16;
    }

    static u64 Repetido(u64 v, u32 tam) {
        u64 r = 0;
        for (u32 k = 0; k < 8; k += tam)
            r |= v << (k * 8);
        return r;
    }

    void VMedia(const IR::Inst& i, u32 tam, bool con_signo, bool resta) {
        // Suma: (a y b) + (a ox b) / 2. Resta: (a ox b) / 2 - (no a y b).
        static constexpr u32 sh[3][2] = {{V_i8x16_shr_u, V_i8x16_shr_s}, {V_i16x8_shr_u, V_i16x8_shr_s}, {V_i32x4_shr_u, V_i32x4_shr_s}};
        static constexpr u32 mas[3] = {V_i8x16_add, V_i16x8_add, V_i32x4_add};
        static constexpr u32 menos[3] = {V_i8x16_sub, V_i16x8_sub, V_i32x4_sub};
        const u32 t = static_cast<u32>(std::countr_zero(tam));
        Codigo x, y;
        VDos(i, x, y);
        Val& r = VNuevoDos(i);
        r.c.Mete(x);
        r.c.Mete(y);
        r.c.V(V_xor);
        r.c.I(1);
        r.c.V(sh[t][con_signo]);
        if (resta) {
            r.c.Mete(y);
            r.c.Mete(x);
            r.c.V(V_andnot);
            r.c.V(menos[t]);
        } else {
            r.c.Mete(x);
            r.c.Mete(y);
            r.c.V(V_and);
            r.c.V(mas[t]);
        }
        Listo(i);
    }

    void VMediaRedonda(const IR::Inst& i, u32 tam, bool con_signo) {
        // (a o b) - (a ox b) / 2
        static constexpr u32 sh[3][2] = {{V_i8x16_shr_u, V_i8x16_shr_s}, {V_i16x8_shr_u, V_i16x8_shr_s}, {V_i32x4_shr_u, V_i32x4_shr_s}};
        static constexpr u32 menos[3] = {V_i8x16_sub, V_i16x8_sub, V_i32x4_sub};
        const u32 t = static_cast<u32>(std::countr_zero(tam));
        Codigo x, y;
        VDos(i, x, y);
        Val& r = VNuevoDos(i);
        r.c.Mete(x);
        r.c.Mete(y);
        r.c.V(V_or);
        r.c.Mete(x);
        r.c.Mete(y);
        r.c.V(V_xor);
        r.c.I(1);
        r.c.V(sh[t][con_signo]);
        r.c.V(menos[t]);
        Listo(i);
    }

    /// Valor absoluto de la diferencia: el mayor menos el menor.
    void VDistancia(const IR::Inst& i, u32 mayor, u32 menor, u32 resta) {
        Codigo x, y;
        VDos(i, x, y);
        Val& r = VNuevoDos(i);
        r.c.Mete(x);
        r.c.Mete(y);
        r.c.V(mayor);
        r.c.Mete(x);
        r.c.Mete(y);
        r.c.V(menor);
        r.c.V(resta);
        Listo(i);
    }

    /// VRECPS (2 - x*y) y VRSQRTS ((3 - x*y) / 2), con cero por infinito igual a cero.
    void VPaso(const IR::Inst& i, bool raiz) {
        if (paso_exacto) {
            Ayudada(i);
            return;
        }
        Codigo x, y;
        VDos(i, x, y);
        const u32 k = raiz ? 0x40400000 : 0x40000000;
        const u64 kk = u64(k) << 32 | k;
        const u32 p = Temporal(V128);
        o.Mete(x);
        o.Mete(y);
        o.V(V_f32x4_mul);
        o.Pon(p);
        Val& r = Nuevo(i, V128);
        r.c.Vector(kk, kk);
        // El producto, salvo que no sea un número y los factores sí.
        r.c.Lee(p);
        r.c.Lee(p);
        r.c.Lee(p);
        r.c.V(V_f32x4_eq);
        r.c.Mete(x);
        r.c.Mete(x);
        r.c.V(V_f32x4_eq);
        r.c.Mete(y);
        r.c.Mete(y);
        r.c.V(V_f32x4_eq);
        r.c.V(V_and);
        r.c.V(V_not);
        r.c.V(V_or);
        r.c.V(V_and);
        r.c.V(V_f32x4_sub);
        if (raiz) {
            r.c.Vector(0x3F0000003F000000, 0x3F0000003F000000);
            r.c.V(V_f32x4_mul);
        }
        Canoniza(i);
        // Lee variables sin apuntarlo: se guarda ya.
        vals[i.GetName()].dep_s = ~u64(0);
        Fija(vals[i.GetName()]);
    }

    /// VRECPE y VRSQRTE de f32. La estimación tiene 9 bits y sale igual que la
    /// de la tabla (comprobado con las 256 y 512 entradas). Lo que no sea
    /// normal o cero lo hace la ayuda en C++.
    void VEstima(const IR::Inst& i, bool raiz) {
        const IR::Value a = i.GetArg(0);
        if (a.IsImmediate()) {
            Ayudada(i);
            return;
        }
        Repite(a, V128);
        Codigo x;
        Saca(x, De(a), V128);
        const auto k = [&](u32 v) { o.Vector(u64(v) << 32 | v, u64(v) << 32 | v); };
        const u32 cero = Temporal(V128), sale = Temporal(V128);
        // ¿Todos cero o normales (y positivos, para la raíz)?
        o.Mete(x);
        k(0x7FFFFFFF);
        o.V(V_and);
        o.Vector(0, 0);
        o.V(V_i32x4_eq);
        o.Pon(cero);
        o.Mete(x);
        if (!raiz) {
            k(0x7FFFFFFF);
            o.V(V_and);
        }
        k(0x00800000);
        o.V(V_i32x4_sub);
        k(raiz ? 0x7F000000 : 0x7E000000);
        o.V(V_i32x4_lt_u);
        o.Lee(cero);
        o.V(V_or);
        o.V(V_i32x4_all_true);
        AbreSi();
        // Un cero da infinito con su signo.
        o.Mete(x);
        k(0x7F800000);
        o.V(V_or);
        // Exponente.
        if (raiz) {
            k(380);
            o.Mete(x);
            o.I(23);
            o.V(V_i32x4_shr_u);
            o.V(V_i32x4_sub);
            o.I(1);
            o.V(V_i32x4_shr_u);
        } else {
            k(253);
            o.Mete(x);
            o.I(23);
            o.V(V_i32x4_shr_u);
            k(0xFF);
            o.V(V_and);
            o.V(V_i32x4_sub);
        }
        o.I(23);
        o.V(V_i32x4_shl);
        // Mantisa.
        if (raiz) {
            const u32 m = Temporal(V128);
            k(0x4D800000);  // 2^28
            o.Mete(x);
            o.I(15);
            o.V(V_i32x4_shr_u);
            k(0xFF);
            o.V(V_and);
            k(0x101);
            o.V(V_or);
            o.Pon(m);
            // Con el exponente par, el doble.
            o.Lee(m);
            o.Lee(m);
            o.Mete(x);
            k(0x00800000);
            o.V(V_and);
            o.Vector(0, 0);
            o.V(V_i32x4_eq);
            o.V(V_and);
            o.V(V_i32x4_add);
            o.V(V_f32x4_convert_s);
            o.V(V_f32x4_div);
            o.V(V_f32x4_sqrt);
            o.V(V_f32x4_ceil);
            o.V(V_i32x4_trunc_sat_s);
        } else {
            k(0x49000000);  // 2^19
            o.Mete(x);
            o.I(14);
            o.V(V_i32x4_shr_u);
            k(0x1FE);
            o.V(V_and);
            k(0x201);
            o.V(V_or);
            o.V(V_f32x4_convert_s);
            o.V(V_f32x4_div);
            o.V(V_i32x4_trunc_sat_s);
            k(1);
            o.V(V_i32x4_add);
        }
        o.I(1);
        o.V(V_i32x4_shr_u);
        k(0xFF);
        o.V(V_and);
        o.I(15);
        o.V(V_i32x4_shl);
        o.V(V_or);
        if (!raiz) {
            o.Mete(x);
            k(0x80000000);
            o.V(V_and);
            o.V(V_or);
        }
        o.Lee(cero);
        o.V(V_bitselect);
        o.Pon(sale);
        o.O(W_SINO);
        Ayudada(i);
        o.Mete(vals[i.GetName()].c);
        o.Pon(sale);
        CierraSi();
        Val& r = Nuevo(i, V128);
        r.c.Lee(sale);
        r.barato = true;
    }

    /// Suma o resta de 32 bits con saturación.
    void VSatura(const IR::Inst& i, bool resta, bool con_signo) {
        Codigo x, y;
        VDos(i, x, y);
        const u32 t = Temporal(V128);
        Val& r = VNuevoDos(i);
        if (!con_signo) {
            r.c.Mete(x);
            r.c.Mete(y);
            if (resta) {
                r.c.V(V_i32x4_max_u);
                r.c.Mete(y);
                r.c.V(V_i32x4_sub);
            } else {
                r.c.V(V_i32x4_add);
                r.c.PonYLee(t);
                r.c.Lee(t);
                r.c.Mete(x);
                r.c.V(V_i32x4_lt_u);
                r.c.V(V_or);
            }
            Listo(i);
            return;
        }
        // Si se pasa, el tope con el signo de `a`.
        r.c.Mete(x);
        r.c.I(31);
        r.c.V(V_i32x4_shr_s);
        r.c.Vector(0x7FFFFFFF7FFFFFFF, 0x7FFFFFFF7FFFFFFF);
        r.c.V(V_xor);
        r.c.Mete(x);
        r.c.Mete(y);
        r.c.V(resta ? V_i32x4_sub : V_i32x4_add);
        r.c.PonYLee(t);
        r.c.Mete(x);
        r.c.Lee(t);
        r.c.V(V_xor);
        r.c.Mete(y);
        if (resta)
            r.c.Mete(x);
        else
            r.c.Lee(t);
        r.c.V(V_xor);
        r.c.V(V_and);
        r.c.I(31);
        r.c.V(V_i32x4_shr_s);
        r.c.V(V_bitselect);
        Listo(i);
    }

    void VAFijo(const IR::Inst& i, bool sin_signo) {
        const auto modo = static_cast<FP::RoundingMode>(Redondeo(i.GetArg(2)));
        const u32 fbits = i.GetArg(1).GetU8();
        u8 op[2];
        u32 ov;
        if (!OpRedondeo(modo, op, ov)) {
            Ayudada(i);
            return;
        }
        Val& r = Nuevo(i, V128);
        Arg(r, i.GetArg(0), V128);
        if (fbits) {
            const u32 k = std::bit_cast<u32>(std::ldexp(1.0f, static_cast<int>(fbits)));
            const u64 kk = u64(k) << 32 | k;
            r.c.Vector(kk, kk);
            r.c.V(V_f32x4_mul);
        }
        if (modo != FP::RoundingMode::TowardsZero)
            r.c.V(ov);
        r.c.V(sin_signo ? V_i32x4_trunc_sat_u : V_i32x4_trunc_sat_s);
        Listo(i);
    }

    void VDeFijo(const IR::Inst& i, bool sin_signo) {
        if (static_cast<FP::RoundingMode>(Redondeo(i.GetArg(2))) != FP::RoundingMode::ToNearest_TieEven) {
            Ayudada(i);
            return;
        }
        const u32 fbits = i.GetArg(1).GetU8();
        Val& r = Nuevo(i, V128);
        Arg(r, i.GetArg(0), V128);
        r.c.V(sin_signo ? V_f32x4_convert_u : V_f32x4_convert_s);
        if (fbits) {
            const u32 k = std::bit_cast<u32>(std::ldexp(1.0f, -static_cast<int>(fbits)));
            const u64 kk = u64(k) << 32 | k;
            r.c.Vector(kk, kk);
            r.c.V(V_f32x4_mul);
        }
        Listo(i);
    }

    void VElemento(const IR::Inst& i, u32 tam) {
        const u8 k = i.GetArg(1).GetU8();
        Val& r = Nuevo(i, tam == 8 ? I64 : I32);
        Arg(r, i.GetArg(0), V128);
        if (tam >= 4) {
            r.k = VAL_CARRIL;
            r.tam = static_cast<u8>(tam);
            r.carril = k;
            if (prefiere[i.GetName()])
                r.t = static_cast<TipoW>(prefiere[i.GetName()]);
        } else {
            r.c.VCarril(tam == 1 ? V_i8x16_extract_u : V_i16x8_extract_u, k);
        }
        Listo(i);
    }

    void VPonElemento(const IR::Inst& i, u32 tam) {
        const u8 k = i.GetArg(1).GetU8();
        const IR::Value v = i.GetArg(2);
        Val& r = Nuevo(i, V128);
        const bool f = !v.IsImmediate() && (De(v).t == F32 || De(v).t == F64);
        if (tam == 4 && !v.IsImmediate() && De(v).k == VAL_CARGA) {
            Depende(r, v);
            Val& x = De(v);
            r.c.Mete(x.c);
            x.quedan--;
            Arg(r, i.GetArg(0), V128);
            r.c.MV(V_load32_lane, x.desp);
            r.c.O(k);
            Listo(i);
            return;
        }
        Arg(r, i.GetArg(0), V128);
        if (tam <= 2) {
            Arg(r, v, I32, false);
            r.c.VCarril(tam == 1 ? V_i8x16_replace : V_i16x8_replace, k);
        } else if (tam == 4) {
            Arg(r, v, f ? F32 : I32);
            r.c.VCarril(f ? V_f32x4_replace : V_i32x4_replace, k);
        } else {
            Arg(r, v, f ? F64 : I64);
            r.c.VCarril(f ? V_f64x2_replace : V_i64x2_replace, k);
        }
        Listo(i);
    }

    void VRepiteValor(const IR::Inst& i, u32 tam) {
        const IR::Value v = i.GetArg(0);
        Val& r = Nuevo(i, V128);
        const bool carga = !v.IsImmediate() && De(v).k == VAL_CARGA && De(v).tam == tam;
        if (carga) {
            static constexpr u32 ops[4] = {7, 8, V_load32_splat, V_load64_splat};
            Depende(r, v);
            Val& x = De(v);
            r.c.Mete(x.c);
            r.c.MV(ops[std::countr_zero(tam)], x.desp);
            x.quedan--;
            Listo(i);
            return;
        }
        const bool f = !v.IsImmediate() && (De(v).t == F32 || De(v).t == F64);
        if (tam <= 2) {
            Arg(r, v, I32, false);
            r.c.V(tam == 1 ? V_i8x16_splat : V_i16x8_splat);
        } else if (tam == 4) {
            Arg(r, v, f ? F32 : I32);
            r.c.V(f ? V_f32x4_splat : V_i32x4_splat);
        } else {
            Arg(r, v, f ? F64 : I64);
            r.c.V(f ? V_f64x2_splat : V_i64x2_splat);
        }
        Listo(i);
    }

    void VRepiteElemento(const IR::Inst& i, u32 tam) {
        const u32 k = i.GetArg(1).GetU8();
        if (tam == 4) {
            Val& r = Nuevo(i, V128);
            Arg(r, i.GetArg(0), V128);
            r.c.VCarril(V_f32x4_extract, static_cast<u8>(k));
            r.c.V(V_f32x4_splat);
            Listo(i);
            return;
        }
        VMezcla1(i, [&](int j) { return k * tam + static_cast<u32>(j) % tam; });
    }

    /// Verdadero si la ha traducido.
    bool DeVector(const IR::Inst& i) {
        switch (i.GetOpcode()) {
#define UNA(nombre, op)          \
    case Opcode::nombre:         \
        Vector1(i, op);          \
        return true
#define DOS(nombre, op)          \
    case Opcode::nombre:         \
        Vector2(i, op);          \
        return true
#define TRES_TAM(nombre, op)     \
    DOS(nombre##8, V_i8x16_##op); \
    DOS(nombre##16, V_i16x8_##op); \
    DOS(nombre##32, V_i32x4_##op)
#define CUATRO_TAM(nombre, op)   \
    TRES_TAM(nombre, op);        \
    DOS(nombre##64, V_i64x2_##op)
#define TAMANOS(nombre, ...)     \
    case Opcode::nombre##8: {    \
        constexpr u32 T = 1;     \
        __VA_ARGS__;             \
        return true;             \
    }                            \
    case Opcode::nombre##16: {   \
        constexpr u32 T = 2;     \
        __VA_ARGS__;             \
        return true;             \
    }                            \
    case Opcode::nombre##32: {   \
        constexpr u32 T = 4;     \
        __VA_ARGS__;             \
        return true;             \
    }
#define TAMANOS4(nombre, ...)    \
    TAMANOS(nombre, __VA_ARGS__) \
    case Opcode::nombre##64: {   \
        constexpr u32 T = 8;     \
        __VA_ARGS__;             \
        return true;             \
    }

        case Opcode::FPVectorRecipEstimate32:
        case Opcode::FPVectorRSqrtEstimate32:
            VEstima(i, i.GetOpcode() == Opcode::FPVectorRSqrtEstimate32);
            return true;
        case Opcode::VectorSignedSaturatedAdd32:
        case Opcode::VectorSignedSaturatedSub32:
            VSatura(i, i.GetOpcode() == Opcode::VectorSignedSaturatedSub32, true);
            return true;
        case Opcode::VectorUnsignedSaturatedAdd32:
        case Opcode::VectorUnsignedSaturatedSub32:
            VSatura(i, i.GetOpcode() == Opcode::VectorUnsignedSaturatedSub32, false);
            return true;

            CUATRO_TAM(VectorAdd, add);
            CUATRO_TAM(VectorSub, sub);
            CUATRO_TAM(VectorEqual, eq);
            CUATRO_TAM(VectorGreaterS, gt_s);
            TRES_TAM(VectorMaxS, max_s);
            TRES_TAM(VectorMaxU, max_u);
            TRES_TAM(VectorMinS, min_s);
            TRES_TAM(VectorMinU, min_u);
            DOS(VectorAnd, V_and);
            DOS(VectorAndNot, V_andnot);
            DOS(VectorOr, V_or);
            DOS(VectorEor, V_xor);
            UNA(VectorNot, V_not);
            UNA(VectorAbs8, V_i8x16_abs);
            UNA(VectorAbs16, V_i16x8_abs);
            UNA(VectorAbs32, V_i32x4_abs);
            UNA(VectorAbs64, V_i64x2_abs);
            UNA(VectorPopulationCount, V_popcnt);
            DOS(VectorMultiply16, V_i16x8_mul);
            DOS(VectorMultiply32, V_i32x4_mul);
            DOS(VectorSignedSaturatedAdd8, V_i8x16_add_sat_s);
            DOS(VectorSignedSaturatedAdd16, V_i16x8_add_sat_s);
            DOS(VectorUnsignedSaturatedAdd8, V_i8x16_add_sat_u);
            DOS(VectorUnsignedSaturatedAdd16, V_i16x8_add_sat_u);
            DOS(VectorSignedSaturatedSub8, V_i8x16_sub_sat_s);
            DOS(VectorSignedSaturatedSub16, V_i16x8_sub_sat_s);
            DOS(VectorUnsignedSaturatedSub8, V_i8x16_sub_sat_u);
            DOS(VectorUnsignedSaturatedSub16, V_i16x8_sub_sat_u);
            DOS(VectorSignedSaturatedDoublingMultiplyHighRounding16, V_i16x8_q15mulr);
            DOS(VectorMultiplySignedWiden8, V_i16x8_extmul_low_s);
            DOS(VectorMultiplySignedWiden16, V_i32x4_extmul_low_s);
            DOS(VectorMultiplySignedWiden32, V_i64x2_extmul_low_s);
            DOS(VectorMultiplyUnsignedWiden8, V_i16x8_extmul_low_u);
            DOS(VectorMultiplyUnsignedWiden16, V_i32x4_extmul_low_u);
            DOS(VectorMultiplyUnsignedWiden32, V_i64x2_extmul_low_u);
            UNA(VectorSignExtend8, V_i16x8_extend_low_s);
            UNA(VectorSignExtend16, V_i32x4_extend_low_s);
            UNA(VectorSignExtend32, V_i64x2_extend_low_s);
            UNA(VectorZeroExtend8, V_i16x8_extend_low_u);
            UNA(VectorZeroExtend16, V_i32x4_extend_low_u);
            UNA(VectorZeroExtend32, V_i64x2_extend_low_u);
            UNA(VectorPairedAddSignedWiden8, V_i16x8_extadd_s);
            UNA(VectorPairedAddSignedWiden16, V_i32x4_extadd_s);
            UNA(VectorPairedAddUnsignedWiden8, V_i16x8_extadd_u);
            UNA(VectorPairedAddUnsignedWiden16, V_i32x4_extadd_u);
            DOS(VectorRoundingHalvingAddU8, V_i8x16_avgr_u);
            DOS(VectorRoundingHalvingAddU16, V_i16x8_avgr_u);
            UNA(FPVectorAbs32, V_f32x4_abs);
            UNA(FPVectorNeg32, V_f32x4_neg);
            DOS(FPVectorEqual32, V_f32x4_eq);
            DOS(FPVectorGreater32, V_f32x4_gt);
            DOS(FPVectorGreaterEqual32, V_f32x4_ge);

        case Opcode::VectorRoundingHalvingAddU32:
            VMediaRedonda(i, 4, false);
            return true;
            TAMANOS(VectorRoundingHalvingAddS, VMediaRedonda(i, T, true))
            TAMANOS(VectorHalvingAddU, VMedia(i, T, false, false))
            TAMANOS(VectorHalvingAddS, VMedia(i, T, true, false))
            TAMANOS(VectorHalvingSubU, VMedia(i, T, false, true))
            TAMANOS(VectorHalvingSubS, VMedia(i, T, true, true))
        case Opcode::VectorUnsignedAbsoluteDifference8:
            VDistancia(i, V_i8x16_max_u, V_i8x16_min_u, V_i8x16_sub);
            return true;
        case Opcode::VectorUnsignedAbsoluteDifference16:
            VDistancia(i, V_i16x8_max_u, V_i16x8_min_u, V_i16x8_sub);
            return true;
        case Opcode::VectorUnsignedAbsoluteDifference32:
            VDistancia(i, V_i32x4_max_u, V_i32x4_min_u, V_i32x4_sub);
            return true;
        case Opcode::VectorSignedAbsoluteDifference8:
            VDistancia(i, V_i8x16_max_s, V_i8x16_min_s, V_i8x16_sub);
            return true;
        case Opcode::VectorSignedAbsoluteDifference16:
            VDistancia(i, V_i16x8_max_s, V_i16x8_min_s, V_i16x8_sub);
            return true;
        case Opcode::VectorSignedAbsoluteDifference32:
            VDistancia(i, V_i32x4_max_s, V_i32x4_min_s, V_i32x4_sub);
            return true;

        case Opcode::VectorArithmeticShiftRight8:
            VDesplaza(i, V_i8x16_shr_s, 8, true);
            return true;
        case Opcode::VectorArithmeticShiftRight16:
            VDesplaza(i, V_i16x8_shr_s, 16, true);
            return true;
        case Opcode::VectorArithmeticShiftRight32:
            VDesplaza(i, V_i32x4_shr_s, 32, true);
            return true;
        case Opcode::VectorArithmeticShiftRight64:
            VDesplaza(i, V_i64x2_shr_s, 64, true);
            return true;
        case Opcode::VectorLogicalShiftRight8:
            VDesplaza(i, V_i8x16_shr_u, 8, false);
            return true;
        case Opcode::VectorLogicalShiftRight16:
            VDesplaza(i, V_i16x8_shr_u, 16, false);
            return true;
        case Opcode::VectorLogicalShiftRight32:
            VDesplaza(i, V_i32x4_shr_u, 32, false);
            return true;
        case Opcode::VectorLogicalShiftRight64:
            VDesplaza(i, V_i64x2_shr_u, 64, false);
            return true;
        case Opcode::VectorLogicalShiftLeft8:
            VDesplaza(i, V_i8x16_shl, 8, false);
            return true;
        case Opcode::VectorLogicalShiftLeft16:
            VDesplaza(i, V_i16x8_shl, 16, false);
            return true;
        case Opcode::VectorLogicalShiftLeft32:
            VDesplaza(i, V_i32x4_shl, 32, false);
            return true;
        case Opcode::VectorLogicalShiftLeft64:
            VDesplaza(i, V_i64x2_shl, 64, false);
            return true;

        case Opcode::VectorMultiply8: {
            Codigo x, y;
            VDos(i, x, y);
            Val& r = VNuevoDos(i);
            r.c.Mete(x);
            r.c.Mete(y);
            r.c.V(V_i16x8_extmul_low_u);
            r.c.Mete(x);
            r.c.Mete(y);
            r.c.V(V_i16x8_extmul_high_u);
            r.c.Mezcla([](int j) { return j * 2; });
            Listo(i);
            return true;
        }
        case Opcode::VectorSignedSaturatedDoublingMultiplyHigh16: {
            Codigo x, y;
            VDos(i, x, y);
            Val& r = VNuevoDos(i);
            for (u32 op : {V_i32x4_extmul_low_s, V_i32x4_extmul_high_s}) {
                r.c.Mete(x);
                r.c.Mete(y);
                r.c.V(op);
                r.c.I(15);
                r.c.V(V_i32x4_shr_s);
            }
            r.c.V(V_i16x8_narrow_s);
            Listo(i);
            return true;
        }
        case Opcode::VectorSignedSaturatedDoublingMultiplyLong16: {
            // El doble solo se pasa con el mínimo por el mínimo.
            const u32 t = Temporal(V128);
            Val& r = Nuevo(i, V128);
            Arg(r, i.GetArg(0), V128);
            Arg(r, i.GetArg(1), V128);
            r.c.V(V_i32x4_extmul_low_s);
            r.c.I(1);
            r.c.V(V_i32x4_shl);
            r.c.PonYLee(t);
            r.c.Lee(t);
            r.c.Vector(0x8000000080000000, 0x8000000080000000);
            r.c.V(V_i32x4_eq);
            r.c.V(V_xor);
            Listo(i);
            return true;
        }
        case Opcode::VectorSignedSaturatedNeg8:
        case Opcode::VectorSignedSaturatedNeg16: {
            Val& r = Nuevo(i, V128);
            r.c.Vector(0, 0);
            Arg(r, i.GetArg(0), V128);
            r.c.V(i.GetOpcode() == Opcode::VectorSignedSaturatedNeg8 ? V_i8x16_sub_sat_s : V_i16x8_sub_sat_s);
            Listo(i);
            return true;
        }
        case Opcode::VectorSignedSaturatedAbs8:
        case Opcode::VectorSignedSaturatedAbs16: {
            const bool b = i.GetOpcode() == Opcode::VectorSignedSaturatedAbs8;
            Repite(i.GetArg(0), V128);
            Val& r = Nuevo(i, V128);
            Depende(r, i.GetArg(0));
            Codigo s;
            Usa(s, i.GetArg(0), V128);
            r.c.Mete(s);
            r.c.Vector(0, 0);
            r.c.Mete(s);
            r.c.V(b ? V_i8x16_sub_sat_s : V_i16x8_sub_sat_s);
            r.c.V(b ? V_i8x16_max_s : V_i16x8_max_s);
            Listo(i);
            return true;
        }

        case Opcode::VectorNarrow16:
            VMezcla1(i, [](int j) { return (j & 7) * 2; });
            return true;
        case Opcode::VectorNarrow32:
            VMezcla1(i, [](int j) { return (j & 6) * 2 + (j & 1); });
            return true;
        case Opcode::VectorNarrow64:
            VMezcla1(i, [](int j) { return (j & 4) * 2 + (j & 3); });
            return true;
        case Opcode::VectorSignedSaturatedNarrowToSigned16:
        case Opcode::VectorSignedSaturatedNarrowToSigned32:
        case Opcode::VectorSignedSaturatedNarrowToUnsigned16:
        case Opcode::VectorSignedSaturatedNarrowToUnsigned32:
        case Opcode::VectorUnsignedSaturatedNarrow16:
        case Opcode::VectorUnsignedSaturatedNarrow32: {
            const Opcode op = i.GetOpcode();
            const bool b = op == Opcode::VectorSignedSaturatedNarrowToSigned16 || op == Opcode::VectorSignedSaturatedNarrowToUnsigned16 || op == Opcode::VectorUnsignedSaturatedNarrow16;
            const bool a_signo = op == Opcode::VectorSignedSaturatedNarrowToSigned16 || op == Opcode::VectorSignedSaturatedNarrowToSigned32;
            Val& r = Nuevo(i, V128);
            Arg(r, i.GetArg(0), V128);
            if (op == Opcode::VectorUnsignedSaturatedNarrow16 || op == Opcode::VectorUnsignedSaturatedNarrow32) {
                const u64 k = b ? 0x00FF00FF00FF00FF : 0x0000FFFF0000FFFF;
                r.c.Vector(k, k);
                r.c.V(b ? V_i16x8_min_u : V_i32x4_min_u);
            }
            r.c.Vector(0, 0);
            r.c.V(b ? (a_signo ? V_i8x16_narrow_s : V_i8x16_narrow_u) : (a_signo ? V_i16x8_narrow_s : V_i16x8_narrow_u));
            Listo(i);
            return true;
        }

        case Opcode::VectorPairedAddSignedWiden32:
        case Opcode::VectorPairedAddUnsignedWiden32: {
            const bool con_signo = i.GetOpcode() == Opcode::VectorPairedAddSignedWiden32;
            Repite(i.GetArg(0), V128);
            Val& r = Nuevo(i, V128);
            Depende(r, i.GetArg(0));
            Codigo s;
            Usa(s, i.GetArg(0), V128);
            r.c.Mete(s);
            if (con_signo) {
                r.c.I(32);
                r.c.V(V_i64x2_shl);
                r.c.I(32);
                r.c.V(V_i64x2_shr_s);
            } else {
                r.c.Vector(0xFFFFFFFF, 0xFFFFFFFF);
                r.c.V(V_and);
            }
            r.c.Mete(s);
            r.c.I(32);
            r.c.V(con_signo ? V_i64x2_shr_s : V_i64x2_shr_u);
            r.c.V(V_i64x2_add);
            Listo(i);
            return true;
        }

#define PAREJAS(nombre, op)                          \
    case Opcode::nombre##8:                          \
        VParejas(i, 1, false, V_i8x16_##op);         \
        return true;                                 \
    case Opcode::nombre##16:                         \
        VParejas(i, 2, false, V_i16x8_##op);         \
        return true;                                 \
    case Opcode::nombre##32:                         \
        VParejas(i, 4, false, V_i32x4_##op);         \
        return true
#define PAREJAS_BAJAS(nombre, op)                    \
    case Opcode::nombre##8:                          \
        VParejas(i, 1, true, V_i8x16_##op);          \
        return true;                                 \
    case Opcode::nombre##16:                         \
        VParejas(i, 2, true, V_i16x8_##op);          \
        return true;                                 \
    case Opcode::nombre##32:                         \
        VParejas(i, 4, true, V_i32x4_##op);          \
        return true
            PAREJAS(VectorPairedAdd, add);
            PAREJAS_BAJAS(VectorPairedAddLower, add);
            PAREJAS_BAJAS(VectorPairedMaxLowerS, max_s);
            PAREJAS_BAJAS(VectorPairedMaxLowerU, max_u);
            PAREJAS_BAJAS(VectorPairedMinLowerS, min_s);
            PAREJAS_BAJAS(VectorPairedMinLowerU, min_u);
        case Opcode::FPVectorPairedAdd32:
            VParejas(i, 4, false, V_f32x4_add, true);
            return true;
        case Opcode::FPVectorPairedAddLower32:
            VParejas(i, 4, true, V_f32x4_add, true);
            return true;

            TAMANOS4(VectorDeinterleaveEven, VMezcla2(i, [](int j) { return Pareja(static_cast<u32>(j), T, false, 0); }))
            TAMANOS4(VectorDeinterleaveOdd, VMezcla2(i, [](int j) { return Pareja(static_cast<u32>(j), T, false, 1); }))
            TAMANOS(VectorDeinterleaveEvenLower, VMezcla2(i, [](int j) { return Pareja(static_cast<u32>(j), T, true, 0); }))
            TAMANOS(VectorDeinterleaveOddLower, VMezcla2(i, [](int j) { return Pareja(static_cast<u32>(j), T, true, 1); }))
            TAMANOS4(VectorInterleaveLower, VMezcla2(i, [](int j) {
                         const u32 u = static_cast<u32>(j), e = u / T;
                         return (e & 1) * 16 + (e / 2) * T + u % T;
                     }))
            TAMANOS4(VectorInterleaveUpper, VMezcla2(i, [](int j) {
                         const u32 u = static_cast<u32>(j), e = u / T;
                         return (e & 1) * 16 + (e / 2) * T + u % T + 8;
                     }))
            TAMANOS4(VectorTranspose, const u32 parte = i.GetArg(2).GetU1() ? 1 : 0; VMezcla2(i, [&](int j) {
                         const u32 u = static_cast<u32>(j), e = u / T;
                         return (e & 1) * 16 + ((e & ~1u) + parte) * T + u % T;
                     }))
            TAMANOS4(VectorBroadcastElement, VRepiteElemento(i, T))
            TAMANOS(VectorBroadcastElementLower, VRepiteElemento(i, T))
            TAMANOS4(VectorBroadcast, VRepiteValor(i, T))
            TAMANOS(VectorBroadcastLower, VRepiteValor(i, T))
            TAMANOS4(VectorGetElement, VElemento(i, T))
            TAMANOS4(VectorSetElement, VPonElemento(i, T))

        case Opcode::VectorReverseElementsInHalfGroups8:
            VMezcla1(i, [](int j) { return j ^ 1; });
            return true;
        case Opcode::VectorReverseElementsInWordGroups8:
            VMezcla1(i, [](int j) { return j ^ 3; });
            return true;
        case Opcode::VectorReverseElementsInWordGroups16:
            VMezcla1(i, [](int j) { return j ^ 2; });
            return true;
        case Opcode::VectorReverseElementsInLongGroups8:
            VMezcla1(i, [](int j) { return j ^ 7; });
            return true;
        case Opcode::VectorReverseElementsInLongGroups16:
            VMezcla1(i, [](int j) { return j ^ 6; });
            return true;
        case Opcode::VectorReverseElementsInLongGroups32:
            VMezcla1(i, [](int j) { return j ^ 4; });
            return true;

        case Opcode::VectorExtract: {
            const u32 k = i.GetArg(2).GetU8() / 8;
            if (i.GetArg(2).GetU8() & 7)
                return false;
            VMezcla2(i, [&](int j) { return static_cast<u32>(j) + k; });
            return true;
        }
        case Opcode::VectorExtractLower: {
            const u32 k = i.GetArg(2).GetU8() / 8;
            if (i.GetArg(2).GetU8() & 7)
                return false;
            VMezcla2(i, [&](int j) {
                const u32 u = (static_cast<u32>(j) & 7) + k;
                return u < 8 ? u : 16 + (u & 7);
            });
            return true;
        }
        case Opcode::VectorRotateWholeVectorRight: {
            const u32 k = i.GetArg(1).GetU8() / 8;
            VMezcla1(i, [&](int j) { return (static_cast<u32>(j) + k) & 15; });
            return true;
        }

        case Opcode::ZeroVector: {
            Val& r = Nuevo(i, V128);
            r.c.Vector(0, 0);
            r.barato = true;
            return true;
        }
        case Opcode::ZeroExtendLongToQuad: {
            const IR::Value a = i.GetArg(0);
            Val& r = Nuevo(i, V128);
            if (a.IsImmediate()) {
                r.c.Vector(a.GetU64(), 0);
            } else if (De(a).k == VAL_CARGA && De(a).tam == 8) {
                Arg(r, a, V128);
            } else if ((De(a).k == VAL_CARRIL && De(a).tam == 8) || (De(a).k == VAL_EXPR && De(a).t == V128)) {
                Arg(r, a, V128);
                r.c.Vector(~u64(0), 0);
                r.c.V(V_and);
            } else {
                const bool f = De(a).t == F64;
                r.c.Vector(0, 0);
                Arg(r, a, f ? F64 : I64);
                r.c.VCarril(f ? V_f64x2_replace : V_i64x2_replace, 0);
            }
            Listo(i);
            return true;
        }
        case Opcode::VectorZeroUpper: {
            Val& r = Nuevo(i, V128);
            Arg(r, i.GetArg(0), V128);
            r.c.Vector(~u64(0), 0);
            r.c.V(V_and);
            Listo(i);
            return true;
        }
        case Opcode::Pack2x64To1x128: {
            Val& r = Nuevo(i, V128);
            Arg(r, i.GetArg(0), V128);
            Arg(r, i.GetArg(1), V128);
            MezclaD(r.c, 1, 0);
            Listo(i);
            return true;
        }

        case Opcode::FPVectorAdd32:
            VFlotante2(i, V_f32x4_add);
            return true;
        case Opcode::FPVectorSub32:
            VFlotante2(i, V_f32x4_sub);
            return true;
        case Opcode::FPVectorMul32:
            VFlotante2(i, V_f32x4_mul);
            return true;
        case Opcode::FPVectorDiv32:
            VFlotante2(i, V_f32x4_div);
            return true;
        case Opcode::FPVectorMax32:
            VFlotante2(i, V_f32x4_max);
            return true;
        case Opcode::FPVectorMin32:
            VFlotante2(i, V_f32x4_min);
            return true;
        case Opcode::FPVectorSqrt32:
            VFlotante1(i, V_f32x4_sqrt);
            return true;
        case Opcode::FPVectorRecipStepFused32:
            VPaso(i, false);
            return true;
        case Opcode::FPVectorRSqrtStepFused32:
            VPaso(i, true);
            return true;
        case Opcode::FPVectorToSignedFixed32:
            VAFijo(i, false);
            return true;
        case Opcode::FPVectorToUnsignedFixed32:
            VAFijo(i, true);
            return true;
        case Opcode::FPVectorFromSignedFixed32:
            VDeFijo(i, false);
            return true;
        case Opcode::FPVectorFromUnsignedFixed32:
            VDeFijo(i, true);
            return true;
        default:
            return false;
        }
#undef UNA
#undef DOS
#undef TRES_TAM
#undef CUATRO_TAM
#undef TAMANOS
#undef TAMANOS4
#undef PAREJAS
#undef PAREJAS_BAJAS
    }
