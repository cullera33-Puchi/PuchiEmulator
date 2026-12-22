// PuchiEmulator: parte de la clase Emisor (traductor.cpp). Marcas NZCV del CPSR
// y del FPSCR: en lugar de calcularlas se guardan los operandos de la última
// comparación, y cada condición se traduce a la comparación que pide.
// SPDX-License-Identifier: GPL-2.0-or-later

    static constexpr u32 kCpsr = offsetof(Estado, cpsr);
    static constexpr u32 kFpscr = offsetof(Estado, fpscr);
    static constexpr u32 kMezcla = offsetof(Estado, mezcla);

    void GuardaCampo(u32 base, u32 campo, u32 local, u8 op = W_E32) {
        o.Lee(L_EST);
        o.Lee(local);
        o.M(op, base + campo);
    }

    /// Escribe en `base` los campos que usan esos tipos de marcas.
    void GuardaCampos(u32 base, Tipos t, bool fp) {
        bool a = false, b = false, f = false, d = false, r = false, c = false;
        for (u32 i = 0; i < 24; i++) {
            if (!((t >> i) & 1))
                continue;
            const u32 bb = i / 4;
            a = a || bb <= MARCAS_SUMA;
            b = b || bb == MARCAS_RESTA || bb == MARCAS_SUMA;
            f = f || bb == MARCAS_F32;
            d = d || bb == MARCAS_F64;
            r = r || (i & 1);
            c = c || (i & 2);
        }
        if (a)
            GuardaCampo(base, offsetof(Marcas, a), fp ? ff_a : fl_a);
        if (b)
            GuardaCampo(base, offsetof(Marcas, b), fl_b);
        // De 32 y de 64 bits comparten sitio: si caben los dos, decide el tipo.
        if (f && d) {
            o.Lee(fp ? ff_tipo : fl_tipo);
            o.I(MARCAS_BASE);
            o.O(W_Y);
            o.I(MARCAS_F64);
            o.O(W_EQ);
            AbreSi();
        }
        if (d) {
            GuardaCampo(base, offsetof(Marcas, fa), fp ? ff_da : fl_da, W_EF64);
            GuardaCampo(base, offsetof(Marcas, fb), fp ? ff_db : fl_db, W_EF64);
        }
        if (f && d)
            o.O(W_SINO);
        if (f) {
            GuardaCampo(base, offsetof(Marcas, fa), fp ? ff_fa : fl_fa, W_EF32);
            GuardaCampo(base, offsetof(Marcas, fb), fp ? ff_fb : fl_fb, W_EF32);
        }
        if (f && d)
            CierraSi();
        if (r)
            GuardaCampo(base, offsetof(Marcas, r), fl_r);
        if (c)
            GuardaCampo(base, offsetof(Marcas, c), fl_c);
    }

    void GuardaUnas(Tipos t, bool fp) {
        const u32 base = fp ? kFpscr : kCpsr;
        if (t == UnTipo(MARCAS_INTACTAS))
            return;
        if (Unico(t)) {
            const u32 tipo = TipoDe(t);
            GuardaCampos(base, t, fp);
            o.Lee(L_EST);
            if ((tipo & MARCAS_BASE) == MARCAS_INTACTAS) {
                o.Lee(L_EST);
                o.M(W_L32, base + offsetof(Marcas, tipo));
                o.I(tipo & ~MARCAS_BASE);
                o.O(W_O);
            } else {
                o.I(tipo);
            }
            o.M(W_E32, base + offsetof(Marcas, tipo));
            return;
        }
        GuardaCampos(kMezcla, t, fp);
        o.Lee(L_EST);
        o.Lee(fp ? ff_tipo : fl_tipo);
        o.I(fp ? 1 : 0);
        o.I(Puntero(&GuardaMezcla));
        o.O(W_LLAMA_IND, T_MEZCLA_G);
        o.O(0);
    }

    void GuardaMarcas() {
        GuardaUnas(marcas, false);
        GuardaUnas(fmarcas, true);
    }

    /// NZCV empaquetadas, en una variable nueva. Puede emitir código antes.
    u32 Empaqueta(bool fp) {
        const Tipos t = fp ? fmarcas : marcas;
        const u32 v = Temporal(I32);
        if (!Unico(t)) {
            GuardaCampos(kMezcla, t, fp);
            o.Lee(L_EST);
            o.Lee(fp ? ff_tipo : fl_tipo);
            o.I(fp ? 1 : 0);
            o.I(Puntero(&LeeMezcla));
            o.O(W_LLAMA_IND, T_MEZCLA_L);
            o.O(0);
            o.Pon(v);
            return v;
        }
        const u32 tipo = TipoDe(t);
        const u32 a = fp ? ff_a : fl_a;
        switch (tipo & MARCAS_BASE) {
        case MARCAS_INTACTAS:
            o.Lee(L_EST);
            o.I(fp ? kFpscr : kCpsr);
            o.O(W_SUMA);
            o.I(Puntero(&LeeMarcas));
            o.O(W_LLAMA_IND, T_LEE);
            o.O(0);
            break;
        case MARCAS_EMPAQUETADAS:
            o.Lee(a);
            break;
        case MARCAS_RESTA:
        case MARCAS_SUMA: {
            const bool suma = (tipo & MARCAS_BASE) == MARCAS_SUMA;
            const u32 r = Temporal(I32);
            o.Lee(a);
            o.Lee(fl_b);
            o.O(suma ? W_SUMA : W_RESTA);
            o.PonYLee(r);
            NzDe(r);
            // C
            if (suma) {
                o.Lee(r);
                o.Lee(a);
                o.O(W_LT_U);
            } else {
                o.Lee(a);
                o.Lee(fl_b);
                o.O(W_GE_U);
            }
            o.I(29);
            o.O(W_SHL);
            o.O(W_O);
            // V
            o.Lee(a);
            o.Lee(fl_b);
            o.O(W_OX);
            if (suma) {
                o.I(0xFFFFFFFF);
                o.O(W_OX);
            }
            o.Lee(a);
            o.Lee(r);
            o.O(W_OX);
            o.O(W_Y);
            o.I(3);
            o.O(W_SHR_U);
            o.I(0x10000000);
            o.O(W_Y);
            o.O(W_O);
            break;
        }
        default: {
            const bool d = (tipo & MARCAS_BASE) == MARCAS_F64;
            const u32 x = d ? (fp ? ff_da : fl_da) : (fp ? ff_fa : fl_fa);
            const u32 y = d ? (fp ? ff_db : fl_db) : (fp ? ff_fb : fl_fb);
            ComparaF(o, d, x, y);
            break;
        }
        }
        if (tipo & MARCAS_CON_NZ) {
            o.I(0x30000000);
            o.O(W_Y);
            o.Lee(fl_r);
            NzDe(fl_r);
            o.O(W_O);
        }
        if (tipo & MARCAS_CON_C) {
            o.I(~0x20000000u);
            o.O(W_Y);
            o.Lee(fl_c);
            o.I(1);
            o.O(W_Y);
            o.I(29);
            o.O(W_SHL);
            o.O(W_O);
        }
        o.Pon(v);
        return v;
    }

    /// Con r en la pila (y en su variable), N y Z en su sitio.
    void NzDe(u32 r) {
        o.I(0x80000000);
        o.O(W_Y);
        o.Lee(r);
        o.O(W_EQZ);
        o.I(30);
        o.O(W_SHL);
        o.O(W_O);
    }

    /// NZCV de comparar dos valores en coma flotante.
    void ComparaF(Codigo& s, bool d, u32 x, u32 y) {
        // 8: menor; 6: igual; 2: mayor; 3: sin orden.
        s.I(0x80000000);
        s.I(0x60000000);
        s.I(0x20000000);
        s.I(0x30000000);
        s.Lee(x);
        s.Lee(y);
        s.O(d ? W_DGT : W_FGT);
        s.O(W_ELIGE);
        s.Lee(x);
        s.Lee(y);
        s.O(d ? W_DEQ : W_FEQ);
        s.O(W_ELIGE);
        s.Lee(x);
        s.Lee(y);
        s.O(d ? W_DLT : W_FLT);
        s.O(W_ELIGE);
    }

    /// La condición sobre unas marcas empaquetadas.
    static void CumpleEmpaquetadas(Codigo& s, u32 p, u32 cond) {
        const bool no = cond & 1;
        const auto bit = [&](u32 k) {
            s.Lee(p);
            s.I(1u << k);
            s.O(W_Y);
            if (no)
                s.O(W_EQZ);
        };
        switch (cond >> 1) {
        case 0:
            bit(30);
            return;
        case 1:
            bit(29);
            return;
        case 2:
            s.Lee(p);
            s.I(0);
            s.O(no ? W_GE_S : W_LT_S);
            return;
        case 3:
            bit(28);
            return;
        case 4:  // C y no Z
            s.Lee(p);
            s.I(0x60000000);
            s.O(W_Y);
            s.I(0x20000000);
            s.O(no ? W_NE : W_EQ);
            return;
        default:  // N igual que V (y no Z)
            s.Lee(p);
            s.Lee(p);
            s.I(3);
            s.O(W_SHL);
            s.O(W_OX);
            if ((cond >> 1) == 6) {
                s.Lee(p);
                s.I(1);
                s.O(W_SHL);
                s.O(W_O);
            }
            s.I(0);
            s.O(no ? W_LT_S : W_GE_S);
            return;
        }
    }

    /// Deja en `s` un valor distinto de cero si se cumple la condición. Puede
    /// emitir antes código en `o`.
    void Cumple(Codigo& s, u32 cond) {
        if (cond >= 14) {
            s.I(1);
            return;
        }
        if (Unico(marcas)) {
            const u32 tipo = TipoDe(marcas), base = tipo & MARCAS_BASE;
            const u32 par = cond >> 1;
            const bool no = cond & 1;
            const auto dos = [&](u32 x, u32 y, u8 op) {
                s.Lee(x);
                s.Lee(y);
                s.O(op);
            };
            if ((tipo & MARCAS_CON_NZ) && (par == 0 || par == 2)) {
                s.Lee(fl_r);
                if (par == 0) {
                    if (!no)
                        s.O(W_EQZ);
                } else {
                    s.I(0);
                    s.O(no ? W_GE_S : W_LT_S);
                }
                return;
            }
            if ((tipo & MARCAS_CON_C) && par == 1) {
                s.Lee(fl_c);
                if (no)
                    s.O(W_EQZ);
                return;
            }
            if (!(tipo & MARCAS_CON_NZ) && (!(tipo & MARCAS_CON_C) || (par != 1 && par != 4))) {
                if (base == MARCAS_RESTA) {
                    static constexpr u8 ops[7][2] = {{W_EQ, W_NE}, {W_GE_U, W_LT_U}, {0, 0}, {0, 0}, {W_GT_U, W_LE_U}, {W_GE_S, W_LT_S}, {W_GT_S, W_LE_S}};
                    if (ops[par][0]) {
                        dos(fl_a, fl_b, ops[par][no]);
                        return;
                    }
                    if (par == 2) {
                        dos(fl_a, fl_b, W_RESTA);
                        s.I(0);
                        s.O(no ? W_GE_S : W_LT_S);
                        return;
                    }
                } else if (base == MARCAS_SUMA && par <= 2) {
                    dos(fl_a, fl_b, W_SUMA);
                    if (par == 0) {
                        if (!no)
                            s.O(W_EQZ);
                    } else if (par == 1) {
                        s.Lee(fl_a);
                        s.O(no ? W_GE_U : W_LT_U);
                    } else {
                        s.I(0);
                        s.O(no ? W_GE_S : W_LT_S);
                    }
                    return;
                } else if (base == MARCAS_F32 || base == MARCAS_F64) {
                    const bool d = base == MARCAS_F64;
                    const u32 x = d ? fl_da : fl_fa, y = d ? fl_db : fl_fb;
                    // Comparación y si hay que negarla: sin orden, todas dan falso.
                    static constexpr struct {
                        u8 op[2];
                        bool niega;
                    } t[7] = {{{W_FEQ, W_DEQ}, false}, {{W_FLT, W_DLT}, true}, {{W_FLT, W_DLT}, false}, {{0, 0}, false}, {{W_FLE, W_DLE}, true}, {{W_FGE, W_DGE}, false}, {{W_FGT, W_DGT}, false}};
                    if (par == 3) {
                        dos(x, x, d ? W_DNE : W_FNE);
                        dos(y, y, d ? W_DNE : W_FNE);
                        s.O(W_O);
                        if (no)
                            s.O(W_EQZ);
                    } else {
                        dos(x, y, t[par].op[d]);
                        if (t[par].niega != no)
                            s.O(W_EQZ);
                    }
                    return;
                }
            }
        }
        const u32 p = Empaqueta(false);
        CumpleEmpaquetadas(s, p, cond);
    }

    /// El acarreo, 0 o 1.
    void Acarreo(Codigo& s) {
        if (Unico(marcas)) {
            const u32 tipo = TipoDe(marcas), base = tipo & MARCAS_BASE;
            if (tipo & MARCAS_CON_C) {
                s.Lee(fl_c);
                return;
            }
            if (base == MARCAS_RESTA) {
                s.Lee(fl_a);
                s.Lee(fl_b);
                s.O(W_GE_U);
                return;
            }
            if (base == MARCAS_SUMA) {
                s.Lee(fl_a);
                s.Lee(fl_b);
                s.O(W_SUMA);
                s.Lee(fl_a);
                s.O(W_LT_U);
                return;
            }
        }
        const u32 p = Empaqueta(false);
        s.Lee(p);
        s.I(29);
        s.O(W_SHR_U);
        s.I(1);
        s.O(W_Y);
    }

    /// Un cambio de marcas de los que se apuntaron al preparar el nodo.
    u8 SiguienteSuceso() {
        ASSERT(suceso < n->sucesos.size());
        const u8 s = n->sucesos[suceso++];
        return s;
    }

    void AplicaSuceso(u8 s) {
        // Con el tipo solo conocido al ejecutar, los añadidos se apuntan ahí.
        if ((s == SUC_NZ || s == SUC_NZC) && !Unico(marcas)) {
            o.Lee(fl_tipo);
            o.I(s == SUC_NZ ? MARCAS_CON_NZ : MARCAS_CON_NZ | MARCAS_CON_C);
            o.O(W_O);
            o.Pon(fl_tipo);
        }
        Aplica(s, marcas, fmarcas);
    }
