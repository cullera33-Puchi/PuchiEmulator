// Prueba del traductor: programas al azar, primero con el intérprete y después traducidos
#include <cstdio>
#include "core/core.h"
#include "core/core_timing.h"

namespace Core::FastInterp {
struct PuchiPrueba {
    static constexpr u32 CODIGO = 0x00100000, DATOS = 0x00200000, FIN_ = 0x00300000;
    ARM_FastInterp& cpu;
    std::vector<u8> codigo, datos;
    u32 r = 1;
    u32 azar() {
        r ^= r << 13;
        r ^= r >> 17;
        r ^= r << 5;
        return r;
    }
    u32 a(u32 n) {
        return azar() % n;
    }
    u32 valor() {
        static const u32 raros[] = {0, 1, 0xFFFFFFFF, 0x80000000, 0x7FFFFFFF, 0xFF, 0x100, 31, 32, 33, 0x8000, 0xFFFF8000};
        return a(3) == 0 ? raros[a(std::size(raros))] : azar();
    }
    u32 real() {
        static const float raros[] = {0.0f, -0.0f, 1.0f, -1.0f, 1e30f, -1e30f, 0.5f, 3e9f, -3e9f, INFINITY, -INFINITY, NAN};
        if (a(4) == 0)
            return std::bit_cast<u32>(raros[a(std::size(raros))]);
        return std::bit_cast<u32>((static_cast<s32>(azar()) >> a(24)) * 0.01f);
    }
    int reg() { // cualquiera menos las bases, el contador, pc y lr
        static const int t[] = {0, 1, 2, 3, 4, 5, 6, 7, 11};
        return t[a(9)];
    }
    int base() {
        return 8 + a(3);
    }
    u32 cond() {
        return a(3) ? 0xE : a(14);
    }

    u32 arm(int quedan) {
        const u32 cc = cond() << 28;
        if (!a(14))
            return cc | 0x0320F000 | a(3); // NOP, YIELD y WFE (v0.234.0): los juegos las llevan delante de muchas funciones
        const int rd = reg(), rn = reg(), rm = reg(), rs = reg();
        const int sd = a(32), sn = a(32), sm = a(32), dd = a(16), dn = a(16), dm = a(16);
        auto S = [](int x, int alto, int bajo) { return (static_cast<u32>(x) >> 1) << alto | (static_cast<u32>(x) & 1) << bajo; };
        switch (a(34)) {
        case 0: case 1: case 2: case 3: case 4: { // aritmética
            const u32 op = a(16);
            const bool prueba = op >= 8 && op < 12;
            const u32 s = prueba ? 1 : a(2);
            u32 i = cc | op << 21 | s << 20 | (prueba ? 0 : rd << 12) | (op == 13 || op == 15 ? 0 : (a(12) ? rn : 15) << 16);
            switch (a(3)) {
            case 0: return i | 1u << 25 | a(16) << 8 | a(256);
            case 1: return i | a(32) << 7 | a(4) << 5 | rm;
            default:
                if (((i >> 16) & 15) == 15)
                    i &= ~(15u << 16);
                return i | rs << 8 | a(4) << 5 | 1 << 4 | rm;
            }
        }
        case 5: { // mul, mla
            const bool mla = a(2);
            return cc | mla << 21 | a(2) << 20 | rd << 16 | (mla ? rn << 12 : 0) | rs << 8 | 9 << 4 | rm;
        }
        case 6: { // largas
            int hi = reg();
            if (hi == rd)
                hi = (rd + 1) & 7;
            return cc | 1 << 23 | a(8) << 20 | hi << 16 | rd << 12 | rs << 8 | 9 << 4 | rm;
        }
        case 7: { // de 16 bits
            const u32 op = a(4);
            int hi = reg();
            if (hi == rd)
                hi = (rd + 1) & 7;
            const u32 xy = a(4) << 5;
            if (op == 0) return cc | 0x01000080 | rd << 16 | rn << 12 | rs << 8 | xy | rm;
            if (op == 1) return cc | 0x01200080 | rd << 16 | (xy & 0x20 ? 0 : rn << 12) | rs << 8 | xy | rm;
            if (op == 2) return cc | 0x01400080 | hi << 16 | rd << 12 | rs << 8 | xy | rm;
            return cc | 0x01600080 | rd << 16 | rs << 8 | xy | rm;
        }
        case 8: case 9: case 10: { // ldr, str, con la base y un desplazamiento pequeño
            const u32 pw = a(3); // sin, antes, después
            const u32 p = pw != 2, w = pw == 1;
            if (a(8) == 0) // una constante del código
                return cc | 0x05100000 | a(2) << 23 | a(2) << 22 | 15 << 16 | rd << 12 | (a(2) ? a(0x100) : a(0x1000));
            u32 i = cc | 1 << 26 | p << 24 | a(2) << 23 | a(2) << 22 | w << 21 | a(2) << 20 | base() << 16 | rd << 12;
            return i | (a(3) ? a(64) : (1u << 25 | a(3) << 7 | 12));
        }
        case 11: case 12: { // medias palabras, con signo, dobles
            const u32 pw = a(3), p = pw != 2, w = pw == 1;
            static const u32 sh[] = {1, 2, 3};
            const u32 t = sh[a(3)], l = a(2);
            int d = rd;
            if (!l && t != 1)
                d = 2 * a(3);
            u32 i = cc | p << 24 | a(2) << 23 | w << 21 | l << 20 | base() << 16 | d << 12 | 1 << 7 | t << 5 | 1 << 4;
            return a(3) ? i | 1 << 22 | a(3) << 8 | a(16) : i | 12;
        }
        case 13: case 14: { // ldm, stm
            u32 lista = azar() & 0x08FF;
            if (!lista)
                lista = 3;
            return cc | 1 << 27 | a(4) << 23 | a(2) << 21 | a(2) << 20 | base() << 16 | lista;
        }
        case 15: { // extender
            const u32 op[] = {0x06A00070, 0x06B00070, 0x06E00070, 0x06F00070};
            return cc | op[a(4)] | (a(2) ? 15 : rn) << 16 | rd << 12 | a(4) << 10 | rm;
        }
        case 16: { // varias
            switch (a(9)) {
            case 0: return cc | 0x016F0F10 | rd << 12 | rm;
            case 1: return cc | 0x06BF0F30 | rd << 12 | rm;
            case 2: return cc | 0x06BF0FB0 | rd << 12 | rm;
            case 3: return cc | 0x06FF0FB0 | rd << 12 | rm;
            case 4: return cc | 0x06800010 | rn << 16 | rd << 12 | a(32) << 7 | a(2) << 6 | rm;
            case 5: return cc | 0x06A00010 | a(32) << 16 | rd << 12 | a(32) << 7 | a(2) << 6 | rm;
            case 6: return cc | 0x06E00010 | a(32) << 16 | rd << 12 | a(32) << 7 | a(2) << 6 | rm;
            case 7: return cc | 0x01000050 | a(4) << 21 | rn << 16 | rd << 12 | rm;
            default: return cc | 0x06800FB0 | rn << 16 | rd << 12 | rm;
            }
        }
        case 17: { // paralelas
            static const u32 o1[] = {1, 2, 3, 5, 6, 7}, o2[] = {0, 3, 4, 7};
            return cc | 0x06000F10 | o1[a(6)] << 20 | o2[a(4)] << 5 | rn << 16 | rd << 12 | rm;
        }
        case 18: case 19: case 20: case 21: { // coma flotante sencilla
            const u32 z = S(sd, 12, 22) | S(sn, 16, 7) | S(sm, 0, 5);
            static const u32 op[] = {0x0E000A00, 0x0E000A40, 0x0E100A00, 0x0E100A40, 0x0E200A00, 0x0E200A40, 0x0E300A00, 0x0E300A40, 0x0E800A00};
            return cc | op[a(9)] | z;
        }
        case 22: { // doble
            const u32 z = dd << 12 | dn << 16 | dm;
            static const u32 op[] = {0x0E000B00, 0x0E000B40, 0x0E100B00, 0x0E100B40, 0x0E200B00, 0x0E200B40, 0x0E300B00, 0x0E300B40, 0x0E800B00};
            return cc | op[a(9)] | z;
        }
        case 23: { // de un operando
            static const u32 op[] = {0x0EB00A40, 0x0EB00AC0, 0x0EB10A40, 0x0EB10AC0};
            return a(2) ? cc | op[a(4)] | S(sd, 12, 22) | S(sm, 0, 5) : cc | (op[a(4)] | 0x100) | dd << 12 | dm;
        }
        case 24: case 25: // comparar
            switch (a(4)) {
            case 0: return cc | 0x0EB40A40 | S(sd, 12, 22) | S(sm, 0, 5);
            case 1: return cc | 0x0EB50A40 | S(sd, 12, 22);
            case 2: return cc | 0x0EB40B40 | dd << 12 | dm;
            default: return cc | 0x0EB50B40 | dd << 12;
            }
        case 26: // vmrs, vmsr
            return a(4) == 0 ? cc | 0x0EF10A10 | rd << 12 : cc | 0x0EF1FA10;
        case 27: { // convertir
            switch (a(6)) {
            case 0: return cc | 0x0EBD0AC0 | S(sd, 12, 22) | S(sm, 0, 5);
            case 1: return cc | 0x0EBC0AC0 | S(sd, 12, 22) | S(sm, 0, 5);
            case 2: return cc | 0x0EB80A40 | a(2) << 7 | S(sd, 12, 22) | S(sm, 0, 5);
            case 3: return cc | 0x0EB70AC0 | dd << 12 | S(sm, 0, 5);
            case 4: return cc | 0x0EB70BC0 | S(sd, 12, 22) | dm;
            default: return cc | 0x0EB80B40 | a(2) << 7 | dd << 12 | S(sm, 0, 5);
            }
        }
        case 28: // pasar
            switch (a(3)) {
            case 0: return cc | 0x0E000A10 | a(2) << 20 | S(sn, 16, 7) | rd << 12;
            case 1: return cc | 0x0C400B10 | a(2) << 20 | ((rd + 1) & 7) << 16 | (rd & 7) << 12 | dm;
            default: return cc | 0x0EB00A00 | a(16) << 16 | S(sd, 12, 22) | a(16);
            }
        case 29: case 30: { // vldr, vstr
            if (a(8) == 0)
                return cc | 0x0D900A00 | 15 << 16 | (a(2) ? S(sd, 12, 22) : dd << 12 | 0x100) | a(256);
            return cc | 0x0D000A00 | a(2) << 23 | a(2) << 20 | base() << 16 | (a(2) ? S(sd, 12, 22) : dd << 12 | 0x100) | a(16);
        }
        case 31: { // vldm, vstm
            const u32 n = 1 + a(8);
            const bool doble = a(2), antes = a(2);
            const u32 pu = antes ? 0x01200000 : 0x00800000 | a(2) << 21;
            if (doble)
                return cc | 0x0C000B00 | pu | a(2) << 20 | base() << 16 | (dd % (17 - n)) << 12 | n * 2;
            return cc | 0x0C000A00 | pu | a(2) << 20 | base() << 16 | S(sd % (33 - n), 12, 22) | n;
        }
        default: // salto hacia delante
            if (quedan > 2)
                return cc | 0x0A000000 | (a(quedan - 1));
            return 0xE1A00000;
        }
    }

    u32 thumb(int quedan) {
        const u32 rd = a(8), rn = a(8), rm = a(8);
        switch (a(16)) {
        case 0: case 1: return a(3) << 11 | a(32) << 6 | rn << 3 | rd;
        case 2: return 0x1800 | a(4) << 9 | rm << 6 | rn << 3 | rd;
        case 3: case 4: return 0x2000 | a(4) << 11 | rd << 8 | a(256);
        case 5: case 6: case 7: case 8: return 0x4000 | a(16) << 6 | rn << 3 | rd;
        case 9: { // registros altos
            const u32 op = a(3);
            const u32 alto = a(2) ? 11 : rd;
            return 0x4400 | op << 8 | (alto >> 3) << 7 | (alto & 7) | (a(2) ? 8 + a(3) : rm) << 3;
        }
        case 10: return 0xB200 | a(4) << 6 | rn << 3 | rd;
        case 11: { static const u32 t[] = {0, 1, 3}; return 0xBA00 | t[a(3)] << 6 | rn << 3 | rd; }
        case 12: return 0x9000 | a(2) << 11 | rd << 8 | a(64);
        case 13: return a(2) ? 0xB400 | (1 + a(255)) : 0xBC00 | (1 + a(255));
        case 14: return 0xA800 | rd << 8 | a(256);
        default: return quedan > 3 ? 0xD000 | a(14) << 8 | a(quedan - 2) : 0x46C0;
        }
    }

    struct Foto {
        InterpreterState e;
        std::vector<u8> d;
        u64 ticks;
    };
    int dudosas = 0;
    static bool nan(u32 x) {
        return (x & 0x7FFFFFFF) > 0x7F800000;
    }

    explicit PuchiPrueba(ARM_FastInterp& c) : cpu(c), codigo(0x2000), datos(0x4000) {}

    int probar(u32 semilla, int veces, int ajusteThumb) {
        auto tabla = std::make_shared<Memory::PageTable>();
        tabla->Clear();
        auto& p = tabla->GetPointerArray();
        for (int i = 0; i < 2; i++)
            p[(CODIGO >> 12) + i] = MemoryRef(codigo, i * 0x1000);
        for (int i = 0; i < 4; i++)
            p[(DATOS >> 12) + i] = MemoryRef(datos, i * 0x1000);
        (void)p;
        return correr(tabla, semilla, veces, ajusteThumb);
    }
    static u8* MemoryRef(std::vector<u8>& v, u32 d) {
        return v.data() + d;
    }

    // Lo traducido, guardado y vuelto a poner como al abrir el juego otro día (v0.202.0)
    bool porLaBodega(u32 k) {
        auto& t = *cpu.puchi_;
        if (!t.buscar(k))
            return true;
        hacerBodega();
        std::vector<u8> b;
        b.swap(bodega);
        t.vaciar();
        t.olvidar(t.guardadas.size());
        t.enterrar();
        bodegaEnSeguida = true;
        const u32 n = ponerBodega(b.data(), static_cast<u32>(b.size()));
        // Un byte cambiado y no se pone nada
        b[b.size() / 2] ^= 1;
        const u32 rota = ponerBodega(b.data(), static_cast<u32>(b.size()));
        bodegaEnSeguida = false;
        PuchiRecogerCodigo();
        if (!n || rota || !t.recuperar(k)) {
            printf("bodega mal: %u %u\n", n, rota);
            return false;
        }
        return true;
    }

    int correr(std::shared_ptr<Memory::PageTable> tabla, u32 semilla, int veces, int esThumb) {
        const auto antesTabla = cpu.page_table_;
        const InterpreterState antes = cpu.state_;
        const int ajuste = puchiAjustes[0];
        const auto antesMemoria = cpu.memory_.GetCurrentPageTable();
        cpu.memory_.SetCurrentPageTable(tabla);
        cpu.SetPageTable(tabla);
        int malas = 0;
        for (int v = 0; v < veces && malas < 5; v++) {
            r = (semilla + v) * 2654435761u | 1;
            const int n = 4 + a(24);
            std::fill(codigo.begin(), codigo.end(), 0);
            std::vector<u32> palabras;
            const int lazo = a(3) == 0 ? a(n) : -1; // bucle: desde aquí hasta el final
            if (!esThumb) {
                for (int i = 0; i < n; i++)
                    palabras.push_back(arm(n - i));
                if (lazo >= 0) {
                    palabras.push_back(0xE25CC001); // subs r12, r12, #1
                    palabras.push_back(0x1A000000 | ((lazo - (n + 1) - 2) & 0xFFFFFF));
                }
                if (a(4) == 0) { // llamada a una función que hay detrás
                    palabras.push_back(0xEB000001);
                    palabras.push_back(arm(1));
                    palabras.push_back(0xEA000000 | (((FIN_ - CODIGO) / 4 - palabras.size() - 2) & 0xFFFFFF));
                    for (int i = 0; i < 3; i++)
                        palabras.push_back(arm(1));
                    palabras.push_back(a(2) ? 0xE12FFF1E : 0xE1A0F00E); // bx lr, mov pc, lr
                } else
                    palabras.push_back(0xEA000000 | (((FIN_ - CODIGO) / 4 - palabras.size() - 2) & 0xFFFFFF));
                std::memcpy(codigo.data(), palabras.data(), palabras.size() * 4);
            } else {
                std::vector<u16> m;
                for (int i = 0; i < n; i++)
                    m.push_back(static_cast<u16>(thumb(n - i)));
                m.push_back(0x4770); // bx lr
                std::memcpy(codigo.data(), m.data(), m.size() * 2);
                for (u16 x : m)
                    palabras.push_back(x);
            }
            for (u8& x : datos)
                x = static_cast<u8>(a(4) ? azar() : 0);
            InterpreterState e = cpu.state_;
            for (int i = 0; i < 16; i++)
                e.regs[i] = valor();
            for (int i = 8; i < 11; i++)
                e.regs[i] = DATOS + 0x1000 + a(2) * 0xF80 + a(16) * 4;
            e.regs[12] = 1 + a(6);
            e.regs[13] = DATOS + 0x1800;
            e.regs[14] = FIN_;
            e.regs[15] = CODIGO;
            for (u32& x : e.vfp_regs)
                x = real();
            e.fpscr = a(16) << 28;
            e.cpsr_other = 0x10 | a(16) << 16;
            e.thumb_mode = esThumb;
            e.lazy_flags = LazyFlags{};
            e.lazy_flags.nzcv = a(16) << 28;
            const std::vector<u8> datos0 = datos;
            const int cruce = a(3) == 0 ? 1 + a(3) : 0; // páginas que no van seguidas en la memoria
            Foto foto[2];
            for (int modo = 0; modo < 2; modo++) {
                datos = datos0;
                for (int i = 0; i < 4; i++)
                    tabla->GetPointerArray()[(DATOS >> 12) + i] = MemoryRef(datos, (i ^ cruce) * 0x1000);
                cpu.state_ = e;
                cpu.cache_.Clear();
                cpu.puchi_->vaciar();
                cpu.puchi_->enterrar();
                u64 ticks = 0;
                if (modo == 0) {
                    puchiAjustes[1] = 1 << 30;
                    for (int k = 0; k < 400 && (cpu.state_.PC() & ~1u) != FIN_; k++) {
                        bool acierto;
                        const u32 pc = cpu.state_.PC();
                        BasicBlock* b = cpu.cache_.LookupOrAllocate(pc, acierto);
                        if (!acierto)
                            cpu.DecodeBlockInto(b, pc);
                        ticks += cpu.ExecuteBlock(b);
                    }
                } else {
                    for (u32 i = 0; i < 0x200; i += esThumb ? 2 : 4)
                        cpu.puchi_->ver((CODIGO + i) | esThumb);
                    cpu.puchi_->calientes = {CODIGO | static_cast<u32>(esThumb)};
                    cpu.puchi_->veces.clear();
                    // Algunas instrucciones, con su llamada dentro; y en la mitad de los programas, páginas que el código
                    // traducido no puede tocar: tiene que salir, hacerlo el intérprete y seguir (v0.190.0)
                    cpu.puchi_->lentas.clear();
                    cpu.puchi_->salidas.clear();
                    cpu.puchi_->cabezas.clear();
                    cpu.puchi_->nivelJunta.clear();
                    for (int i = a(2) ? 0x80 : 0; i > 0; i--)
                        cpu.puchi_->nivelJunta[(CODIGO + i * (esThumb ? 2 : 4)) | static_cast<u32>(esThumb)] = 1;
                    for (int i = a(4) == 0 ? 20 : 0; i > 0; i--)
                        cpu.puchi_->lentas.insert((CODIGO + a(esThumb ? 0x80 : 0x40) * (esThumb ? 2 : 4)) | static_cast<u32>(esThumb));
                    static std::vector<u8*> sombra(1 << 20);
                    u8** const deVerdad = cpu.state_.page_pointers;
                    sombra[CODIGO >> 12] = deVerdad[CODIGO >> 12];
                    sombra[(CODIGO >> 12) + 1] = deVerdad[(CODIGO >> 12) + 1];
                    const bool vigiladas = a(2);
                    for (int i = 0; i < 4; i++)
                        sombra[(DATOS >> 12) + i] = vigiladas && a(2) ? nullptr : deVerdad[(DATOS >> 12) + i];
                    cpu.puchi_->traducir(cpu);
                    if (v & 1)
                        malas += !porLaBodega(CODIGO | static_cast<u32>(esThumb));
                    const auto* x = cpu.puchi_->buscar(CODIGO | esThumb);
                    if (!x) {
                        printf("sin traducir %u\n", semilla + v);
                        malas++;
                        break;
                    }
                    const int trozo = a(3) == 0 ? 40 : 1000000;
                    for (int k = 0; k < 100000 && (cpu.state_.PC() & ~1u) != FIN_ && x; k++) {
                        cpu.state_.page_pointers = sombra.data();
                        const s32 q = reinterpret_cast<s32 (*)(InterpreterState*, u32, s32)>(static_cast<uintptr_t>(x->casilla))(&cpu.state_, x->numero, trozo);
                        ticks += trozo - q;
                        cpu.state_.page_pointers = deVerdad;
                        if (puchiSalida) {
                            salidas++;
                            if (puchiSalida != (cpu.state_.PC() | (cpu.state_.thumb_mode ? 1u : 0u))) {
                                printf("salida mal %u\n", semilla + v);
                                malas++;
                            }
                            puchiSalida = 0;
                            // Hasta que se pueda volver a entrar
                            do {
                                bool acierto;
                                const u32 pc = cpu.state_.PC();
                                BasicBlock* b = cpu.cache_.LookupOrAllocate(pc, acierto);
                                if (!acierto)
                                    cpu.DecodeBlockInto(b, pc);
                                ticks += cpu.ExecuteBlock(b);
                            } while ((cpu.state_.PC() & ~1u) != FIN_ && !cpu.puchi_->buscar(cpu.state_.PC() | (cpu.state_.thumb_mode ? 1 : 0)));
                        }
                        cpu.state_.lazy_flags.Materialize();
                        x = cpu.puchi_->buscar(cpu.state_.PC() | (cpu.state_.thumb_mode ? 1 : 0));
                    }
                }
                cpu.state_.GetCPSR();
                foto[modo] = {cpu.state_, datos, ticks};
            }
            std::string que;
            char l[200];
            for (int i = 0; i < 16; i++)
                if (foto[0].e.regs[i] != foto[1].e.regs[i] && !(nan(foto[0].e.regs[i]) && nan(foto[1].e.regs[i])))
                    snprintf(l, 200, " r%d %08x %08x", i, foto[0].e.regs[i], foto[1].e.regs[i]), que += l;
            for (int i = 0; i < 32; i++)
                if (foto[0].e.vfp_regs[i] != foto[1].e.vfp_regs[i] && !(nan(foto[0].e.vfp_regs[i]) && nan(foto[1].e.vfp_regs[i])))
                    snprintf(l, 200, " s%d %08x %08x", i, foto[0].e.vfp_regs[i], foto[1].e.vfp_regs[i]), que += l;
            const u32 c0 = foto[0].e.GetCPSR(), c1 = foto[1].e.GetCPSR();
            if (c0 != c1)
                snprintf(l, 200, " cpsr %08x %08x", c0, c1), que += l;
            if (foto[0].e.fpscr != foto[1].e.fpscr)
                snprintf(l, 200, " fpscr %08x %08x", foto[0].e.fpscr, foto[1].e.fpscr), que += l;
            if (foto[0].ticks != foto[1].ticks)
                snprintf(l, 200, " ticks %d %d", (int)foto[0].ticks, (int)foto[1].ticks), que += l;
            for (std::size_t i = 0; i < datos.size(); i += 4) {
                u32 x, y;
                std::memcpy(&x, &foto[0].d[i], 4);
                std::memcpy(&y, &foto[1].d[i], 4);
                if (x != y && !(nan(x) && nan(y))) {
                    snprintf(l, 200, " mem %x %08x %08x", (int)i, x, y), que += l;
                    break;
                }
            }
            // Los bits de un NaN no están fijados en WebAssembly, y por mitades llegan a otros registros
            bool hayNan = false;
            for (int m = 0; m < 2; m++)
                for (int i = 0; i < 32; i++)
                    hayNan |= nan(foto[m].e.vfp_regs[i]);
            if (!que.empty() && hayNan && que.find(" cpsr") == std::string::npos && que.find(" fpscr") == std::string::npos && que.find(" ticks") == std::string::npos) {
                dudosas++;
                que.clear();
            }
            if (!que.empty()) {
                malas++;
                printf("semilla %u:%s\n ", semilla + v, que.c_str());
                for (u32 w : palabras)
                    printf(" %0*x", esThumb ? 4 : 8, w);
                printf("\n");
            }
        }
        printf("dudosas por NaN: %d, salidas: %d\n", dudosas, salidas);
        puchiAjustes[0] = ajuste;
        puchiAjustes[1] = 60;
        cpu.memory_.SetCurrentPageTable(antesMemoria);
        cpu.SetPageTable(antesTabla);
        cpu.state_ = antes;
        return malas;
    }

    // Código que se carga una y otra vez en el mismo sitio, trozos pequeños que se invalidan y el tope (v0.94.1)
    int recarga() {
        auto tabla = std::make_shared<Memory::PageTable>();
        tabla->Clear();
        for (int i = 0; i < 2; i++)
            tabla->GetPointerArray()[(CODIGO >> 12) + i] = MemoryRef(codigo, i * 0x1000);
        const auto antesTabla = cpu.page_table_;
        const InterpreterState antes = cpu.state_;
        const auto antesMemoria = cpu.memory_.GetCurrentPageTable();
        cpu.memory_.SetCurrentPageTable(tabla);
        cpu.SetPageTable(tabla);
        auto& t = *cpu.puchi_;
        int malas = 0;
        const auto espera = [&](bool bien, const char* que, int k) {
            if (!bien) {
                malas++;
                printf("recarga: %s (%d)\n", que, k);
            }
        };
        const auto pone = [&](u32 k) {
            const u32 c[4] = {0xE3A00000 | k, 0xE2800001, 0xE2800001, 0xEA000000 | (((FIN_ - CODIGO) / 4 - 3 - 2) & 0xFFFFFF)}; // mov r0, #k; add; add; b
            std::memcpy(codigo.data(), c, sizeof c);
        };
        const auto traduce = [&] {
            bool acierto;
            cpu.state_.regs[15] = CODIGO;
            cpu.state_.thumb_mode = false;
            BasicBlock* b = cpu.cache_.LookupOrAllocate(CODIGO, acierto);
            if (!acierto)
                cpu.DecodeBlockInto(b, CODIGO);
            t.calientes = {CODIGO};
            t.traducir(cpu);
            return t.buscar(CODIGO) != nullptr;
        };
        const auto corre = [&] {
            const auto* x = t.buscar(CODIGO);
            cpu.state_.regs[15] = CODIGO;
            reinterpret_cast<s32 (*)(InterpreterState*, u32, s32)>(static_cast<uintptr_t>(x->casilla))(&cpu.state_, x->numero, 1000);
            return cpu.state_.regs[0];
        };
        cpu.ClearInstructionCache();
        t.olvidar(t.guardadas.size()); // lo del programa que hubiera antes
        for (int k = 0; k < 20; k++) {
            pone(k);
            espera(traduce(), "sin traducir al recargar", k);
            espera(t.buscar(CODIGO) && corre() == static_cast<u32>(k + 2), "código viejo", k);
            cpu.InvalidateCacheRange(CODIGO, 0x1000);
            espera(!t.buscar(CODIGO) && t.regiones.empty() && t.porPagina.empty() && t.vistos.empty(), "queda algo tras descargar", k);
            espera(!cpu.puchi_paginas_[CODIGO >> 12] && !cpu.cache_.Lookup(CODIGO), "queda algo en el intérprete", k);
        }
        // Cuatro bytes de fuera no la tocan; los de dentro, sí. Lo que cambia a cada momento acaba en el intérprete
        espera(traduce(), "sin traducir", 0);
        cpu.InvalidateCacheRange(CODIGO + 0x40, 4);
        espera(t.buscar(CODIGO), "tirada sin tocarla", 0);
        int veces = 0;
        for (int k = 0; k < 10; k++) {
            pone(30 + k);
            cpu.InvalidateCacheRange(CODIGO + 4, 4);
            espera(!t.buscar(CODIGO) && !cpu.cache_.Lookup(CODIGO), "sigue tras cambiarla", k);
            veces += traduce();
        }
        espera(veces > 0 && veces < 5, "sin freno", veces);
        cpu.InvalidateCacheRange(CODIGO, 0x1000);
        espera(traduce(), "el freno sigue tras cargar otro código", 0);
        // La reserva (v0.199.0): el mismo código en el mismo sitio vuelve sin traducirse, y con otro no vale el viejo
        for (int k = 0; k < 40; k++) {
            const bool viejo = k >= 3;
            pone(50 + k % 3);
            cpu.InvalidateCacheRange(CODIGO + (k & 1 ? 0 : 4), k & 1 ? 0x1000 : 4);
            const u32 modulos = puchiMedidas.modulos;
            const u32 vivas = puchiMedidas.vivas;
            espera(!t.buscar(CODIGO), "sigue puesto lo de antes", k);
            espera(traduce() && corre() == static_cast<u32>(52 + k % 3), "código que no es", k);
            espera(!viejo || puchiMedidas.modulos == modulos, "traducido otra vez", k);
            espera(puchiMedidas.vivas == vivas + 1, "cuenta de vivas", k);
            espera(t.regiones.size() == 1 && t.regiones[0]->sitio == 0 && t.guardadas.size() <= 4, "de más", static_cast<int>(t.guardadas.size()));
            t.enterrar();
        }
        t.olvidar(t.guardadas.size());
        espera(t.guardadas.empty() && t.reserva.empty() && t.buscar(CODIGO), "la reserva no se vacía", 0);
        t.enterrar();
        pone(19);
        cpu.InvalidateCacheRange(CODIGO, 0x1000);
        espera(traduce(), "sin traducir después de la reserva", 0);
        t.olvidar(t.guardadas.size());
        t.enterrar();
        // El tope
        const int tope = puchiAjustes[4];
        puchiMedidas.kb += 100;
        puchiAjustes[4] = 0;
        espera(t.lleno(), "no se llena", 0);
        puchiMedidas.kb -= 100;
        puchiAjustes[4] = tope;
        // Aligerar: fuera lo que no se usa, y lo demás sigue
        {
            const u32 antesKb = puchiMedidas.kb;
            for (int i = 0; i < 10; i++) {
                auto m = std::make_shared<PuchiEspacio::Modulo>();
                m->kb = 10240;
                m->vivas = 2;
                puchiMedidas.kb += m->kb;
                for (int j = 0; j < 2; j++) {
                    auto r = std::make_unique<PuchiEspacio::Region>();
                    r->modulo = m;
                    r->casilla = t.regiones[0]->casilla; // en la tabla no se toca hasta enterrar
                    r->sitio = static_cast<u32>(t.regiones.size());
                    r->entradas = {static_cast<u32>(0x700000 + i * 8 + j * 4)};
                    r->paginas = {0x700};
                    t.todas[r->entradas[0]] = {r->entradas[0], r->casilla, 0};
                    t.porPagina[0x700].push_back(r.get());
                    t.veces[r->entradas[0]] = 3;
                    puchiMedidas.vivas++;
                    t.regiones.push_back(std::move(r));
                }
            }
            const u32 vivas = puchiMedidas.vivas;
            const std::size_t antesMuertas = t.muertas.size();
            // El uso va por casilla, y aquí todas tienen la misma: se quitan módulos hasta que cabe, sea cual sea
            t.aligerar();
            espera(!t.lleno() && puchiMedidas.kb <= static_cast<u32>(puchiAjustes[4]) * 1024 / 5 * 3 && puchiMedidas.kb > antesKb, "aligerar no deja lo que debe", puchiMedidas.kb);
            u32 kb = 0;
            std::unordered_set<PuchiEspacio::Modulo*> vistosM;
            for (std::size_t i = 0; i < t.regiones.size(); i++) {
                espera(t.regiones[i]->sitio == i, "sitio mal", static_cast<int>(i));
                espera(t.buscar(t.regiones[i]->entradas[0]) != nullptr, "sin entrada", static_cast<int>(i));
                if (vistosM.insert(t.regiones[i]->modulo.get()).second)
                    kb += t.regiones[i]->modulo->kb;
            }
            espera(kb == puchiMedidas.kb && vivas - puchiMedidas.vivas == t.muertas.size() - antesMuertas, "cuentas mal", kb);
            t.muertas.clear();
            t.vaciar();
            t.muertas.clear();
        }
        t.vaciar();
        t.enterrar();
        cpu.cache_.Clear();
        espera(!t.lleno() && !t.buscar(CODIGO) && puchiMedidas.kb == 0, "sin vaciar", 0);
        espera(traduce() && corre() == 21, "sin traducir después de vaciar", 0);
        // Vaciar con reserva (v0.200.0), como al cargar un estado: vuelve sin traducirse, y si el código es otro, no
        for (int k = 0; k < 6; k++) {
            const u32 modulos = puchiMedidas.modulos;
            if (k == 3)
                pone(70);
            cpu.ClearInstructionCache();
            espera(!t.buscar(CODIGO) && t.regiones.empty() && t.guardadas.size() == (k > 3 ? 2 : 1), "mal vaciado", static_cast<int>(t.guardadas.size()));
            espera(traduce() && corre() == (k < 3 ? 21u : 72u), "código que no es tras vaciar", k);
            espera(puchiMedidas.modulos == modulos + (k == 3), "traducido otra vez tras vaciar", k);
        }
        // La caché de bloques del intérprete: lo rápido, igual que recorrerla entera
        for (int v = 0; v < 400; v++) {
            cpu.cache_.Clear();
            std::vector<std::pair<u32, u32>> puestos;
            for (int i = 0; i < 40; i++) {
                bool acierto;
                const u32 pc = CODIGO + a(0x300) * 2;
                BasicBlock* b = cpu.cache_.LookupOrAllocate(pc, acierto);
                b->end_pc = pc + 2 + a(127) * 2;
                b->inst_count = 1;
                puestos.push_back({pc, b->end_pc});
            }
            const u32 d = CODIGO + a(0x700), n = 1 + a(64);
            cpu.cache_.InvalidateRange(d, n);
            for (std::size_t i = 0; i < puestos.size(); i++) {
                const auto [pc, fin] = puestos[i];
                bool ultimo = true;
                for (std::size_t j = i + 1; j < puestos.size(); j++)
                    ultimo &= puestos[j].first != pc;
                if (ultimo && (cpu.cache_.Lookup(pc) == nullptr) != (pc < d + n && fin > d) && !(pc >= d + n || fin <= d))
                    espera(false, "bloque sin invalidar", v);
                if (ultimo && (pc >= d + n || fin <= d) && !cpu.cache_.Lookup(pc))
                    sobran++;
            }
        }
        espera(sobran < 40, "invalida de más", sobran); // alguno lo echa otro del mismo sitio
        cpu.ClearInstructionCache();
        cpu.memory_.SetCurrentPageTable(antesMemoria);
        cpu.SetPageTable(antesTabla);
        cpu.state_ = antes;
        return malas;
    }
    int sobran = 0, salidas = 0;
    int donde(int que, u32 k) {
        const auto* e = que < 2 ? cpu.puchi_->buscar(k) : nullptr;
        const u32 v[] = {e ? e->casilla : 0, e ? e->numero : 0, static_cast<u32>(reinterpret_cast<uintptr_t>(&cpu.state_)),
                         static_cast<u32>(reinterpret_cast<uintptr_t>(&puchiSalida)), E_REGS, E_THUMB, E_FOP, E_FR, E_FA, E_FB, E_FNZCV};
        return static_cast<int>(v[que]);
    }
};
} // namespace Core::FastInterp

extern "C" __attribute__((used, export_name("puchi_prueba"))) int puchi_prueba(u32 semilla, int veces, int thumb) {
    auto& cpu = static_cast<Core::FastInterp::ARM_FastInterp&>(Core::System::GetInstance().GetCore(0));
    Core::FastInterp::PuchiPrueba p(cpu);
    return p.probar(semilla, veces, thumb);
}

extern "C" __attribute__((used, export_name("puchi_prueba_recarga"))) int puchi_prueba_recarga() {
    auto& cpu = static_cast<Core::FastInterp::ARM_FastInterp&>(Core::System::GetInstance().GetCore(0));
    Core::FastInterp::PuchiPrueba p(cpu);
    return p.recarga();
}

// Para sacar el código traducido y repetirlo suelto (3ds/com/saca.mjs): dónde está cada cosa
extern "C" __attribute__((used, export_name("puchi_donde"))) int puchi_donde(int que, u32 clave) {
    auto& cpu = static_cast<Core::FastInterp::ARM_FastInterp&>(Core::System::GetInstance().GetCore(0));
    return Core::FastInterp::PuchiPrueba(cpu).donde(que, clave);
}
