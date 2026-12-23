/* Banco de pruebas del traductor de PlayStation (solo con PUCHI_PSX_DIAG): programas al azar que hacen el intérprete y
 * el traductor desde el mismo punto. Registros, GTE, memoria y ciclos tienen que quedar iguales. */

struct Azar {
    u32 x;
    u32 N(u32 n) {
        x = x * 1103515245u + 12345;
        return (x >> 8) % n;
    }
    std::vector<u32> c;
    std::vector<std::pair<u32, u32>> saltos;    //posición del salto y bloque de destino
    std::vector<u32> bloques;
    static constexpr u32 DATOS = 0x80140000;
    u32 BASE = 0x80100000;

    static u32 Rt(u32 op, u32 rs, u32 rt, u32 imm) { return op << 26 | rs << 21 | rt << 16 | (imm & 0xFFFF); }
    static u32 Rr(u32 fn, u32 rs, u32 rt, u32 rd, u32 sa = 0) { return rs << 21 | rt << 16 | rd << 11 | sa << 6 | fn; }
    /// Un registro que se puede ensuciar: at a t7, t8 y t9
    u32 Reg() { const u32 r = N(17); return r < 15 ? r + 1 : r + 9; }
    u32 Lee() { return N(9) ? Reg() : N(2) ? 0 : 16 + N(3); }

    u32 Una(bool hueco) {
        static const u32 alu[] = {33, 35, 36, 37, 38, 39, 42, 43, 4, 6, 7};
        static const u32 imm[] = {9, 10, 11, 12, 13, 14};
        static const u32 gte[] = {0x0180001, 0x0280030, 0x1400006, 0x0e80413, 0x0f8002a, 0x0108041b, 0x158002d, 0x168002e, 0x190003d, 0x1a0003e, 0x0486012, 0x0480012, 0x0a80428, 0x0c8041e, 0x0780010};
        switch (N(22)) {
        case 0: case 1: case 2: case 3: return Rr(alu[N(11)], Lee(), Lee(), N(20) ? Reg() : 0);
        case 4: case 5: case 6: return Rt(imm[N(6)], Lee(), Reg(), N(65536));
        case 7: return Rr(N(3) == 0 ? 0 : N(2) + 2, 0, Lee(), Reg(), N(32));
        case 8: return Rt(15, 0, Reg(), N(65536));
        case 9: case 10: case 11: {    //lecturas
            static const u32 op[] = {32, 33, 35, 36, 37, 34, 38};
            const u32 o = op[N(7)];
            u32 d = N(0x200);
            if (o == 33 || o == 37) d &= ~1u;
            if (o == 35) d &= ~3u;
            return Rt(o, 16 + N(3), Reg(), d);
        }
        case 12: case 13: case 14: {
            static const u32 op[] = {40, 41, 43, 42, 46};
            const u32 o = op[N(5)];
            u32 d = N(0x200);
            if (o == 41) d &= ~1u;
            if (o == 43) d &= ~3u;
            return Rt(o, 16 + N(3), Lee(), d);
        }
        case 15: return Rr(24 + N(4), Lee(), Lee(), 0);
        case 16: return Rr(N(2) ? 16 : 18, 0, 0, Reg());
        case 17: return N(3) ? Rr(N(2) ? 16 : 18, 0, 0, Reg()) : Rr(N(2) ? 17 : 19, Lee(), 0, 0);
        case 18: return 18u << 26 | (N(2) ? 4 : 6) << 21 | Lee() << 16 | N(32) << 11;
        case 19: return N(2) ? 18u << 26 | (N(2) ? 0 : 2) << 21 | Reg() << 16 | N(32) << 11 : N(2) ? Rt(50, 16 + N(2), N(32), N(0x80) * 4) : Rt(58, 16 + N(2), N(32), N(0x80) * 4);
        case 20: return 0x4A000000 | gte[N(15)];
        default:
            if (hueco || N(2)) return 0;
            return N(2) ? Rt(8, Lee(), Reg(), N(65536)) : Rr(N(2) ? 32 : 34, Lee(), Lee(), Reg());
        }
    }
    void Cuerpo(u32 k) {
        for (u32 i = 0; i < k; i++) c.push_back(Una(false));
    }
    void Hueco() { c.push_back(N(3) ? Una(true) : 0); }
    void Programa_() {
        const u32 nb = 4 + N(14);
        //Tres funciones hoja, detrás del programa: se llaman con JAL y JALR
        std::vector<std::pair<u32, u32>> llamadas;    //posición, función; con el bit alto, JALR
        for (u32 b = 0; b < nb; b++) {
            bloques.push_back(static_cast<u32>(c.size()));
            const bool bucle = !N(4);
            if (bucle) c.push_back(Rt(9, 0, 23, 2 + N(5)));
            const u32 dentro = static_cast<u32>(c.size());
            Cuerpo(1 + N(10));
            if (bucle) {
                if (!N(3)) { llamadas.push_back({static_cast<u32>(c.size()), N(3)}); c.push_back(0); Hueco(); Cuerpo(N(3)); }
                if (!N(2)) {    //una condición dentro
                    const u32 d = 2 + N(4);
                    c.push_back(Rt(4 + N(2), Lee(), Lee(), d));
                    Hueco();
                    Cuerpo(d - 1);
                }
                c.push_back(Rt(9, 23, 23, ~0u));
                c.push_back(Rt(5, 23, 0, dentro - static_cast<u32>(c.size()) - 1));
                Hueco();
                continue;
            }
            switch (N(6)) {
            case 0: break;
            case 1: llamadas.push_back({static_cast<u32>(c.size()), N(3) | (N(2) ? 0x80000000 : 0)}); c.push_back(0); c.push_back(0); c.push_back(0); Hueco(); break;
            case 2: saltos.push_back({static_cast<u32>(c.size()), b + 1 + N(nb - b)}); c.push_back(2u << 26); Hueco(); break;
            default: {
                static const u32 op[] = {4, 5, 6, 7, 1, 1};
                const u32 o = op[N(6)];
                saltos.push_back({static_cast<u32>(c.size()), b + 1 + N(nb - b)});
                c.push_back(Rt(o, Lee(), o < 6 && o > 1 ? Lee() : o == 1 ? N(2) : 0, 0));
                Hueco();
            }
            }
        }
        bloques.push_back(static_cast<u32>(c.size()));
        const u32 fin = static_cast<u32>(c.size());
        c.push_back(2u << 26 | ((BASE + fin * 4) >> 2 & 0x3FFFFFF));
        c.push_back(0);
        u32 f[3];
        for (u32& y : f) {
            y = static_cast<u32>(c.size());
            Cuerpo(1 + N(8));
            c.push_back(Rr(8, 31, 0, 0));
            Hueco();
        }
        for (auto& [p, b] : saltos) {
            const u32 d = bloques[b];
            if (c[p] >> 26 == 2) c[p] |= (BASE + d * 4) >> 2 & 0x3FFFFFF;
            else c[p] |= (d - p - 1) & 0xFFFF;
        }
        for (auto& [p, q] : llamadas) {
            const u32 d = BASE + f[q & 3] * 4;
            if (q >> 31) {
                c[p] = Rt(15, 0, 25, d >> 16);
                c[p + 1] = Rt(13, 25, 25, d);
                c[p + 2] = Rr(9, 25, 0, 31);
            } else if (c[p + 1] == 0 && c[p + 2] == 0 && !(q >> 31)) {
                //JAL o BAL, que en la RAM y en la BIOS se traducen igual
                c[p] = x & 0x100 ? 1u << 26 | 17u << 16 | ((f[q & 3] - p - 1) & 0xFFFF) : 3u << 26 | (d >> 2 & 0x3FFFFFF);
            } else c[p] = 3u << 26 | (d >> 2 & 0x3FFFFFF);
        }
        final = BASE + fin * 4;
    }
    u32 final = 0;
};

struct Foto {
    psxRegisters r;
    std::vector<u8> datos, scratch;
    void Haz() {
        //La carga que aún va de camino: da igual que ya haya llegado
        for (int k = 0; k < 2; k++) {
            if (R.dloadReg[k]) R.GPR.r[R.dloadReg[k]] = R.dloadVal[k];
            R.dloadReg[k] = 0;
            R.dloadVal[k] = 0;
        }
        r = R;
        datos.assign(R.ptrs.psxM + 0x140000, R.ptrs.psxM + 0x142000);
        scratch.assign(R.ptrs.psxH, R.ptrs.psxH + 0x400);
    }
    void Pon() const {
        R = r;
        memcpy(R.ptrs.psxM + 0x140000, datos.data(), datos.size());
        memcpy(R.ptrs.psxH, scratch.data(), scratch.size());
    }
};

extern "C" EMSCRIPTEN_KEEPALIVE int puchi_azar_psx(int semilla, int cuantos, int vueltas) {
    int mal = 0;
    std::vector<u8> bios(R.ptrs.psxR, R.ptrs.psxR + 0x80000);
    static Foto antes, uno, dos;
    Foto juego;
    juego.Haz();
    std::vector<u8> ram(R.ptrs.psxM, R.ptrs.psxM + 0x200000);
    const auto o = g_o;
    g_o.umbral = 1;
    g_o.presupuesto = false;
    for (int s = semilla; s < semilla + cuantos && mal < 5; s++) {
        Azar a;
        a.x = static_cast<u32>(s) * 747796405u + 1;
        //En la RAM por sus tres caminos y en la BIOS
        static const u32 donde[] = {0x80100000, 0x80100000, 0x00100000, 0xA0100000, 0xBFC10000, 0x9FC20000};
        a.BASE = donde[a.N(6)];
        a.Programa_();
        const bool enBios = (a.BASE & 0x1FFFFFFF) >= 0x1FC00000;
        u32* const codigo = reinterpret_cast<u32*>(enBios ? R.ptrs.psxR + (a.BASE & 0x7FFFF) : R.ptrs.psxM + (a.BASE & 0x1FFFFF));
        memcpy(codigo, a.c.data(), a.c.size() * 4);
        //La excepción de una suma que se desborda: sigue en la instrucción siguiente
        static const u32 vector[] = {0x401A7000, 0x00000000, 0x275A0004, 0x03400008, 0x42000010};
        memcpy(R.ptrs.psxM + 0x80, vector, sizeof(vector));
        puchi_olvida();
        g_parar = a.final;
        for (int v = 0; v < vueltas; v++) {
            //Código que cambia: como lo hace un juego, escribiendo encima
            if (v && !enBios && a.N(2)) {
                for (u32 q = 1 + a.N(3); q--;) {
                    const u32 k = a.N(static_cast<u32>(a.c.size()));
                    const u32 op = a.c[k] >> 26, fn = a.c[k] & 63;
                    if ((op >= 1 && op <= 7) || (!op && (fn == 8 || fn == 9)) || (op == 9 && RT(a.c[k]) == 23) || RT(a.c[k]) == 25) continue;
                    a.c[k] = a.Una(true);
                    psxMemWrite32(&R, a.BASE + k * 4, a.c[k]);
                }
            }
            for (u32 r = 1; r < 34; r++) R.GPR.r[r] = a.N(3) ? a.N(256) - 128 : a.x * 2654435761u;
            for (u32 r = 0; r < 32; r++) { R.CP2D.r[r] = a.N(2) ? a.N(4096) - 2048 : a.x * 2654435761u; R.CP2C.r[r] = a.N(2) ? a.N(8192) - 4096 : a.x * 40503u; }
            R.GPR.r[16] = Azar::DATOS;
            R.GPR.r[17] = 0x1F800000 + a.N(0x80) * 4;
            R.GPR.r[18] = (a.N(2) ? 0x80000000 : 0xA0000000) + 0x140000 + a.N(0x40) * 4;
            R.GPR.r[31] = 0x80010000;
            for (u32 i = 0; i < 0x2000; i += 4) *reinterpret_cast<u32*>(R.ptrs.psxM + 0x140000 + i) = a.N(4) ? a.N(65536) * 0x10001 : a.x;
            for (u32 i = 0; i < 0x400; i += 4) *reinterpret_cast<u32*>(R.ptrs.psxH + i) = a.x * (i + 1);
            R.pc = a.BASE;
            R.CP0.n.SR = 0x40000000;
            R.CP0.n.Cause = 0;
            R.dloadReg[0] = R.dloadReg[1] = 0;
            R.dloadVal[0] = R.dloadVal[1] = 0;
            R.dloadSel = 0;
            R.branching = 0;
            R.interrupt = 1u << PSXINT_NEWDRC_CHECK;
            R.cycle = a.N(2) ? a.N(100000) : 0xFFFFFF00 + a.N(256);
            R.subCycle = a.N(65536);
            R.muldivBusyCycle = R.gteBusyCycle = R.cycle - 1;
            R.event_cycles[PSXINT_NEWDRC_CHECK] = R.cycle + 1 + a.N(a.N(2) ? 40 : 2000);
            R.psxNextsCounter = R.cycle;
            R.psxNextCounter = 0x7000000;
            R.stop = 0;
            *reinterpret_cast<u32*>(R.ptrs.psxH + 0x1070) = 0;
            antes.Haz();
            int pasos = 0;
            while (R.pc != g_parar && pasos++ < 5000) puchi_interpreta(&R);
            uno.Haz();
            antes.Pon();
            puchi_ejecuta(&R);
            dos.Haz();
            bool igual = pasos < 5000 && uno.datos == dos.datos && uno.scratch == dos.scratch && uno.r.cycle == dos.r.cycle && uno.r.subCycle == dos.r.subCycle && uno.r.pc == dos.r.pc;
            igual &= !memcmp(&uno.r.GPR, &dos.r.GPR, sizeof(uno.r.GPR)) && !memcmp(&uno.r.CP2, &dos.r.CP2, sizeof(uno.r.CP2)) && !memcmp(&uno.r.CP0, &dos.r.CP0, sizeof(uno.r.CP0));
            if (igual) continue;
            printf("semilla %d, vuelta %d: distinto. ciclos %u %u, pc %08x %08x, pasos %d, memoria %d %d\n", s, v, uno.r.cycle - antes.r.cycle, dos.r.cycle - antes.r.cycle, uno.r.pc, dos.r.pc, pasos, uno.datos == dos.datos, uno.scratch == dos.scratch);
            for (u32 r = 0; r < 34; r++) if (uno.r.GPR.r[r] != dos.r.GPR.r[r]) printf("  r%u: antes %08x, intérprete %08x, traductor %08x\n", r, antes.r.GPR.r[r], uno.r.GPR.r[r], dos.r.GPR.r[r]);
            for (u32 r = 0; r < 64; r++) if (uno.r.CP2D.r[r] != dos.r.CP2D.r[r]) printf("  gte%u: %08x %08x\n", r, uno.r.CP2D.r[r], dos.r.CP2D.r[r]);
            if (mal++ < 2) for (size_t i = 0; i < a.c.size(); i++) printf("%s%x:%08x", i % 8 ? " " : "\n   ", static_cast<unsigned>(i), a.c[i]);
            printf("\n");
            break;
        }
    }
    g_parar = 0;
    g_o = o;
    memcpy(R.ptrs.psxM, ram.data(), ram.size());
    memcpy(R.ptrs.psxR, bios.data(), bios.size());
    juego.Pon();
    puchi_olvida();
    return mal;
}
