/* PuchiEmulator: el intérprete de Nintendo 64 sin una llamada por instrucción (v0.139.0).
 *
 * El de siempre hace cada instrucción con una llamada por puntero a su función, que vuelve a leer y a escribir en la
 * memoria por dónde va el programa; cada lectura y cada escritura de datos son dos llamadas más. Aquí las
 * instrucciones corrientes van seguidas en un solo bucle, con el sitio del programa en una variable, y la RAM de la
 * consola se lee y se escribe directamente si su página es RAM corriente.
 *
 * Lo que no es corriente (registros de la consola, memoria virtual, excepciones, código sin preparar) lo hace la
 * función de siempre: se sale del bucle ANTES de haber tocado nada. En un salto se mira lo mismo de la instrucción que
 * va con él. El bucle no llama a nada que pueda cambiar de corrutina: por eso no está en n64_asyncify.txt.
 *
 * Lo incluye cached_interp.c. Se compara con puchi_n64_ajuste(1, 0), que lo quita (nucleos/README.md). */

static int puchi_seguido(struct r4300_core* r4300);
/* Por un puntero: Binaryen lo metería en run_cached_interpreter, que va con Asyncify */
static int (*puchi_bucle)(struct r4300_core*) = puchi_seguido;
void puchi_n64_interprete(int si) { puchi_bucle = si ? puchi_seguido : NULL; }

/* Qué hace el bucle con cada instrucción (precomp_instr, f.puchi.que). Lo que no se conoce, PI_FUERA */
enum
{
    PI_FUERA = 0, /* su función, desde run_cached_interpreter: puede cambiar de corrutina */
    PI_LLAMA,     /* su función, desde el bucle */
    PI_NOP, PI_ADDU, PI_ADDIU, PI_SUBU, PI_DADDU, PI_DADDIU, PI_SLT, PI_SLTU, PI_SLTI, PI_SLTIU, PI_AND, PI_ANDI, PI_OR, PI_ORI,
    PI_XOR, PI_XORI, PI_NOR, PI_LUI, PI_SLL, PI_SRL, PI_SRA, PI_SLLV, PI_SRLV, PI_SRAV, PI_DSLL32, PI_DSRA32, PI_DSRL32, PI_MFLO, PI_MFHI,
    PI_MULT, PI_MULTU,
    PI_LW, PI_LWU, PI_LH, PI_LHU, PI_LB, PI_LBU, PI_LD, PI_SW, PI_SH, PI_SB, PI_SD,
    PI_LWC1, PI_SWC1, PI_LDC1, PI_SDC1, PI_MTC1, PI_MFC1,
    PI_ADD_S, PI_SUB_S, PI_MUL_S, PI_DIV_S, PI_MOV_S, PI_NEG_S, PI_ADD_D, PI_SUB_D, PI_MUL_D, PI_CVT_S_W, PI_CVT_D_S, PI_CVT_S_D,
    PI_TRUNC_W_S, PI_C_LT_S, PI_C_LE_S, PI_C_EQ_S,
    /* Saltos: dentro de la página y, con _OUT, a cualquier sitio */
    PI_J, PI_J_OUT, PI_JAL, PI_JAL_OUT, PI_JR_OUT, PI_JALR_OUT,
    PI_BEQ, PI_BEQ_OUT, PI_BNE, PI_BNE_OUT, PI_BLEZ, PI_BLEZ_OUT, PI_BGTZ, PI_BGTZ_OUT, PI_BLTZ, PI_BLTZ_OUT, PI_BGEZ, PI_BGEZ_OUT,
    PI_BEQL, PI_BEQL_OUT, PI_BNEL, PI_BNEL_OUT, PI_BLEZL, PI_BLEZL_OUT, PI_BGTZL, PI_BGTZL_OUT, PI_BLTZL, PI_BLTZL_OUT, PI_BGEZL, PI_BGEZL_OUT,
    PI_BC1T, PI_BC1T_OUT, PI_BC1F, PI_BC1F_OUT, PI_BC1TL, PI_BC1TL_OUT, PI_BC1FL, PI_BC1FL_OUT
};

static uint8_t puchi_que(enum r4300_opcode op, void (*ops)(void))
{
#define UNA(o, q) case R4300_OP_##o: return q;
#define CON(o, de_s, de_d) case R4300_OP_CP1_##o: return ops == cached_interp_##o##_S ? de_s : ops == cached_interp_##o##_D ? de_d : PI_LLAMA;
#define SALTO(o) case R4300_OP_##o: return PI_##o; case R4300_OP_##o##_OUT: return PI_##o##_OUT;
    switch (op)
    {
    UNA(NOP, PI_NOP) UNA(ADD, PI_ADDU) UNA(ADDU, PI_ADDU) UNA(ADDI, PI_ADDIU) UNA(ADDIU, PI_ADDIU) UNA(SUB, PI_SUBU) UNA(SUBU, PI_SUBU)
    UNA(DADD, PI_DADDU) UNA(DADDU, PI_DADDU) UNA(DADDI, PI_DADDIU) UNA(DADDIU, PI_DADDIU) UNA(SLT, PI_SLT) UNA(SLTU, PI_SLTU)
    UNA(SLTI, PI_SLTI) UNA(SLTIU, PI_SLTIU) UNA(AND, PI_AND) UNA(ANDI, PI_ANDI) UNA(OR, PI_OR) UNA(ORI, PI_ORI) UNA(XOR, PI_XOR)
    UNA(XORI, PI_XORI) UNA(NOR, PI_NOR) UNA(LUI, PI_LUI) UNA(SLL, PI_SLL) UNA(SRL, PI_SRL) UNA(SRA, PI_SRA) UNA(SLLV, PI_SLLV)
    UNA(SRLV, PI_SRLV) UNA(SRAV, PI_SRAV) UNA(DSLL32, PI_DSLL32) UNA(DSRA32, PI_DSRA32) UNA(DSRL32, PI_DSRL32) UNA(MFLO, PI_MFLO)
    UNA(MFHI, PI_MFHI) UNA(MULT, PI_MULT) UNA(MULTU, PI_MULTU)
    UNA(LW, PI_LW) UNA(LWU, PI_LWU) UNA(LH, PI_LH) UNA(LHU, PI_LHU) UNA(LB, PI_LB) UNA(LBU, PI_LBU) UNA(LD, PI_LD)
    UNA(SW, PI_SW) UNA(SH, PI_SH) UNA(SB, PI_SB) UNA(SD, PI_SD) UNA(LWC1, PI_LWC1) UNA(SWC1, PI_SWC1) UNA(LDC1, PI_LDC1)
    UNA(SDC1, PI_SDC1) UNA(MTC1, PI_MTC1) UNA(MFC1, PI_MFC1)
    CON(ADD, PI_ADD_S, PI_ADD_D) CON(SUB, PI_SUB_S, PI_SUB_D) CON(MUL, PI_MUL_S, PI_MUL_D) CON(DIV, PI_DIV_S, PI_LLAMA)
    CON(MOV, PI_MOV_S, PI_LLAMA) CON(NEG, PI_NEG_S, PI_LLAMA) CON(TRUNC_W, PI_TRUNC_W_S, PI_LLAMA) CON(C_LT, PI_C_LT_S, PI_LLAMA)
    CON(C_LE, PI_C_LE_S, PI_LLAMA) CON(C_EQ, PI_C_EQ_S, PI_LLAMA)
    case R4300_OP_CP1_CVT_S: return ops == cached_interp_CVT_S_W ? PI_CVT_S_W : ops == cached_interp_CVT_S_D ? PI_CVT_S_D : PI_LLAMA;
    case R4300_OP_CP1_CVT_D: return ops == cached_interp_CVT_D_S ? PI_CVT_D_S : PI_LLAMA;
    /* Las que solo cambian registros y no llegan a gen_interrupt */
    UNA(DSLL, PI_LLAMA) UNA(DSRL, PI_LLAMA) UNA(DSRA, PI_LLAMA) UNA(DSLLV, PI_LLAMA) UNA(DSRLV, PI_LLAMA) UNA(DSRAV, PI_LLAMA)
    UNA(DSUB, PI_LLAMA) UNA(DSUBU, PI_LLAMA) UNA(DIV, PI_LLAMA) UNA(DIVU, PI_LLAMA) UNA(DMULT, PI_LLAMA) UNA(DMULTU, PI_LLAMA)
    UNA(DDIV, PI_LLAMA) UNA(DDIVU, PI_LLAMA) UNA(MTLO, PI_LLAMA) UNA(MTHI, PI_LLAMA) UNA(CACHE, PI_LLAMA) UNA(SYNC, PI_LLAMA)
    UNA(CP1_SQRT, PI_LLAMA) UNA(CP1_ABS, PI_LLAMA) UNA(CP1_ROUND_W, PI_LLAMA) UNA(CP1_FLOOR_W, PI_LLAMA) UNA(CP1_CEIL_W, PI_LLAMA)
    UNA(CP1_CVT_W, PI_LLAMA) UNA(CFC1, PI_LLAMA) UNA(CTC1, PI_LLAMA) UNA(DMTC1, PI_LLAMA) UNA(DMFC1, PI_LLAMA)
    UNA(JR_OUT, PI_JR_OUT) UNA(JALR_OUT, PI_JALR_OUT)
    SALTO(J) SALTO(JAL) SALTO(BEQ) SALTO(BNE) SALTO(BLEZ) SALTO(BGTZ) SALTO(BLTZ) SALTO(BGEZ) SALTO(BEQL) SALTO(BNEL) SALTO(BLEZL)
    SALTO(BGTZL) SALTO(BLTZL) SALTO(BGEZL) SALTO(BC1T) SALTO(BC1F) SALTO(BC1TL) SALTO(BC1FL)
    default: return PI_FUERA;
    }
#undef UNA
#undef CON
#undef SALTO
}

/* La palabra de la RAM en esa dirección, o NULL si la tiene que buscar r4300_read_aligned_word. «cuantos» bytes */
static osal_inline uint32_t* puchi_lee(const struct r4300_core* r4300, uint32_t dir, uint32_t cuantos)
{
    const uint32_t f = dir & UINT32_C(0x1ffffffc);
    const struct rdram* const rdram = r4300->rdram;
    if ((dir & UINT32_C(0xc0000000)) != UINT32_C(0x80000000) || f + cuantos > rdram->dram_size) { return NULL; }
    /* Hay páginas que avisan al dibujo (dp/fb.c) y, al arrancar, RAM sin ajustar */
    if (r4300->mem->handlers[f >> 16].read32 != read_rdram_dram) { return NULL; }
    return rdram->dram + (f >> 2);
}
static osal_inline uint32_t* puchi_escribe(struct r4300_core* r4300, uint32_t dir, uint32_t cuantos)
{
    const uint32_t f = dir & UINT32_C(0x1ffffffc);
    const struct rdram* const rdram = r4300->rdram;
    const char* const viejo = r4300->cached_interp.invalid_code;
    if ((dir & UINT32_C(0xc0000000)) != UINT32_C(0x80000000) || f + cuantos > rdram->dram_size) { return NULL; }
    /* Ocho bytes sin alinear pueden caer en dos páginas de código */
    if (cuantos == 8 && (dir & 4)) { return NULL; }
    if (r4300->mem->handlers[f >> 16].write32 != write_rdram_dram) { return NULL; }
    /* Una página con código preparado: puede haber cambiado */
    if (!viejo[dir >> 12] || !viejo[(dir ^ UINT32_C(0x20000000)) >> 12])
    {
        invalidate_cached_code_hacktarux(r4300, dir, cuantos);
        invalidate_cached_code_hacktarux(r4300, dir ^ UINT32_C(0x20000000), cuantos);
    }
    return rdram->dram + (f >> 2);
}

#define PU_RS32 (*(uint32_t*) i->f.r.rs)
#define PU_RT32 (*(uint32_t*) i->f.r.rt)
#define PU_DIR ((uint32_t) (*(uint32_t*) i->f.i.rs + (uint32_t) i->f.i.immediate))
#define PU_DIRF ((uint32_t) (*(uint32_t*) &r4300->regs[i->f.lf.base] + (uint32_t) i->f.lf.offset))
#define PU_COP1 if (!(r4300->cp0.regs[CP0_STATUS_REG] & CP0_STATUS_CU1)) { return 0; }
#define PU_S(x) (r4300->cp1.regs_simple[i->f.cf.x])
#define PU_D(x) (r4300->cp1.regs_double[i->f.cf.x])
#define PU_FCR (&r4300->cp1.fcr31)

/* cp0_update_count, con la dirección de la instrucción a la que se ha llegado */
static osal_inline void cp0_update_count_puchi(struct r4300_core* r4300, uint32_t dir)
{
    struct cp0* const cp0 = &r4300->cp0;
    uint32_t cuenta = ((dir - cp0->last_addr) >> 2) * cp0->count_per_op;
    if (cp0->count_per_op_denom_pot)
    {
        cuenta += (1 << cp0->count_per_op_denom_pot) - 1;
        cuenta >>= cp0->count_per_op_denom_pot;
    }
    cp0->regs[CP0_COUNT_REG] += cuenta;
    cp0->cycle_count += cuenta;
    cp0->last_addr = dir;
}

/* Una instrucción que no salta. 0: no se ha tocado nada y le toca a su función */
static inline __attribute__((always_inline)) int puchi_una(struct r4300_core* r4300, const struct precomp_instr* i)
{
    uint32_t* p;
    uint32_t dir;
    switch (i->f.puchi.que)
    {
    case PI_NOP: return 1;
    case PI_ADDU: *i->f.r.rd = SE32(PU_RS32 + PU_RT32); return 1;
    case PI_ADDIU: *i->f.i.rt = SE32(PU_RS32 + (uint32_t) i->f.i.immediate); return 1;
    case PI_SUBU: *i->f.r.rd = SE32(PU_RS32 - PU_RT32); return 1;
    case PI_DADDU: *i->f.r.rd = (uint64_t) *i->f.r.rs + (uint64_t) *i->f.r.rt; return 1;
    case PI_DADDIU: *i->f.i.rt = (uint64_t) *i->f.i.rs + (uint64_t) i->f.i.immediate; return 1;
    case PI_SLT: *i->f.r.rd = *i->f.r.rs < *i->f.r.rt; return 1;
    case PI_SLTU: *i->f.r.rd = (uint64_t) *i->f.r.rs < (uint64_t) *i->f.r.rt; return 1;
    case PI_SLTI: *i->f.i.rt = *i->f.i.rs < i->f.i.immediate; return 1;
    case PI_SLTIU: *i->f.i.rt = (uint64_t) *i->f.i.rs < (uint64_t) (int64_t) i->f.i.immediate; return 1;
    case PI_AND: *i->f.r.rd = *i->f.r.rs & *i->f.r.rt; return 1;
    case PI_ANDI: *i->f.i.rt = *i->f.i.rs & (uint16_t) i->f.i.immediate; return 1;
    case PI_OR: *i->f.r.rd = *i->f.r.rs | *i->f.r.rt; return 1;
    case PI_ORI: *i->f.i.rt = *i->f.i.rs | (uint16_t) i->f.i.immediate; return 1;
    case PI_XOR: *i->f.r.rd = *i->f.r.rs ^ *i->f.r.rt; return 1;
    case PI_XORI: *i->f.i.rt = *i->f.i.rs ^ (uint16_t) i->f.i.immediate; return 1;
    case PI_NOR: *i->f.r.rd = ~(*i->f.r.rs | *i->f.r.rt); return 1;
    case PI_LUI: *i->f.i.rt = SE32((uint32_t) i->f.i.immediate << 16); return 1;
    case PI_SLL: *i->f.r.rd = SE32(PU_RT32 << i->f.r.sa); return 1;
    case PI_SRL: *i->f.r.rd = SE32(PU_RT32 >> i->f.r.sa); return 1;
    case PI_SRA: *i->f.r.rd = SE32(*i->f.r.rt >> i->f.r.sa); return 1;
    case PI_SLLV: *i->f.r.rd = SE32(PU_RT32 << (PU_RS32 & 0x1F)); return 1;
    case PI_SRLV: *i->f.r.rd = SE32(PU_RT32 >> (PU_RS32 & 0x1F)); return 1;
    case PI_SRAV: *i->f.r.rd = SE32(*i->f.r.rt >> (PU_RS32 & 0x1F)); return 1;
    case PI_DSLL32: *i->f.r.rd = (uint64_t) *i->f.r.rt << (32 + i->f.r.sa); return 1;
    case PI_DSRA32: *i->f.r.rd = *i->f.r.rt >> (32 + i->f.r.sa); return 1;
    case PI_DSRL32: *i->f.r.rd = (uint64_t) *i->f.r.rt >> (32 + i->f.r.sa); return 1;
    case PI_MFLO: *i->f.r.rd = r4300->lo; return 1;
    case PI_MFHI: *i->f.r.rd = r4300->hi; return 1;
    case PI_MULT:
    {
        const int64_t v = (int32_t) PU_RS32 * (int64_t) (int32_t) PU_RT32;
        r4300->hi = v >> 32;
        r4300->lo = SE32(v);
        return 1;
    }
    case PI_MULTU:
    {
        const uint64_t v = PU_RS32 * (uint64_t) PU_RT32;
        r4300->hi = (int64_t) v >> 32;
        r4300->lo = SE32(v);
        return 1;
    }
    case PI_LW: if (!(p = puchi_lee(r4300, PU_DIR, 4))) { return 0; } *i->f.i.rt = SE32(*p); return 1;
    case PI_LWU: if (!(p = puchi_lee(r4300, PU_DIR, 4))) { return 0; } *i->f.i.rt = *p; return 1;
    case PI_LH: dir = PU_DIR; if (!(p = puchi_lee(r4300, dir, 4))) { return 0; } *i->f.i.rt = SE16((*p >> hshift(dir)) & 0xffff); return 1;
    case PI_LHU: dir = PU_DIR; if (!(p = puchi_lee(r4300, dir, 4))) { return 0; } *i->f.i.rt = (*p >> hshift(dir)) & 0xffff; return 1;
    case PI_LB: dir = PU_DIR; if (!(p = puchi_lee(r4300, dir, 4))) { return 0; } *i->f.i.rt = SE8((*p >> bshift(dir)) & 0xff); return 1;
    case PI_LBU: dir = PU_DIR; if (!(p = puchi_lee(r4300, dir, 4))) { return 0; } *i->f.i.rt = (*p >> bshift(dir)) & 0xff; return 1;
    case PI_LD: if (!(p = puchi_lee(r4300, PU_DIR, 8))) { return 0; } *i->f.i.rt = (uint64_t) p[0] << 32 | p[1]; return 1;
    case PI_SW: if (!(p = puchi_escribe(r4300, PU_DIR, 4))) { return 0; } *p = (uint32_t) *i->f.i.rt; return 1;
    case PI_SH: dir = PU_DIR; if (!(p = puchi_escribe(r4300, dir, 4))) { return 0; } masked_write(p, (uint32_t) *i->f.i.rt << hshift(dir), UINT32_C(0xffff) << hshift(dir)); return 1;
    case PI_SB: dir = PU_DIR; if (!(p = puchi_escribe(r4300, dir, 4))) { return 0; } masked_write(p, (uint32_t) *i->f.i.rt << bshift(dir), UINT32_C(0xff) << bshift(dir)); return 1;
    case PI_SD: if (!(p = puchi_escribe(r4300, PU_DIR, 8))) { return 0; } p[0] = (uint64_t) *i->f.i.rt >> 32; p[1] = (uint32_t) *i->f.i.rt; return 1;
    case PI_LWC1: PU_COP1 if (!(p = puchi_lee(r4300, PU_DIRF, 4))) { return 0; } *(uint32_t*) r4300->cp1.regs_simple[i->f.lf.ft] = *p; return 1;
    case PI_LDC1: PU_COP1 if (!(p = puchi_lee(r4300, PU_DIRF, 8))) { return 0; } *(uint64_t*) r4300->cp1.regs_double[i->f.lf.ft] = (uint64_t) p[0] << 32 | p[1]; return 1;
    case PI_SWC1: PU_COP1 if (!(p = puchi_escribe(r4300, PU_DIRF, 4))) { return 0; } *p = *(uint32_t*) r4300->cp1.regs_simple[i->f.lf.ft]; return 1;
    case PI_SDC1:
    {
        PU_COP1
        if (!(p = puchi_escribe(r4300, PU_DIRF, 8))) { return 0; }
        const uint64_t v = *(uint64_t*) r4300->cp1.regs_double[i->f.lf.ft];
        p[0] = v >> 32;
        p[1] = (uint32_t) v;
        return 1;
    }
    case PI_MTC1: PU_COP1 *(int32_t*) r4300->cp1.regs_simple[i->f.r.nrd] = PU_RT32; return 1;
    case PI_MFC1: PU_COP1 *i->f.r.rt = SE32(*(int32_t*) r4300->cp1.regs_simple[i->f.r.nrd]); return 1;
    case PI_ADD_S: PU_COP1 add_s(PU_FCR, PU_S(fs), PU_S(ft), PU_S(fd)); return 1;
    case PI_SUB_S: PU_COP1 sub_s(PU_FCR, PU_S(fs), PU_S(ft), PU_S(fd)); return 1;
    case PI_MUL_S: PU_COP1 mul_s(PU_FCR, PU_S(fs), PU_S(ft), PU_S(fd)); return 1;
    case PI_DIV_S: PU_COP1 div_s(PU_FCR, PU_S(fs), PU_S(ft), PU_S(fd)); return 1;
    case PI_MOV_S: PU_COP1 mov_s(PU_S(fs), PU_S(fd)); return 1;
    case PI_NEG_S: PU_COP1 neg_s(PU_FCR, PU_S(fs), PU_S(fd)); return 1;
    case PI_ADD_D: PU_COP1 add_d(PU_FCR, PU_D(fs), PU_D(ft), PU_D(fd)); return 1;
    case PI_SUB_D: PU_COP1 sub_d(PU_FCR, PU_D(fs), PU_D(ft), PU_D(fd)); return 1;
    case PI_MUL_D: PU_COP1 mul_d(PU_FCR, PU_D(fs), PU_D(ft), PU_D(fd)); return 1;
    case PI_CVT_S_W: PU_COP1 cvt_s_w(PU_FCR, (int32_t*) PU_S(fs), PU_S(fd)); return 1;
    case PI_CVT_D_S: PU_COP1 cvt_d_s(PU_FCR, PU_S(fs), PU_D(fd)); return 1;
    case PI_CVT_S_D: PU_COP1 cvt_s_d(PU_FCR, PU_D(fs), PU_S(fd)); return 1;
    case PI_TRUNC_W_S: PU_COP1 trunc_w_s(PU_S(fs), (int32_t*) PU_S(fd)); return 1;
    case PI_C_LT_S: PU_COP1 c_lt_s(PU_FCR, PU_S(fs), PU_S(ft)); return 1;
    case PI_C_LE_S: PU_COP1 c_le_s(PU_FCR, PU_S(fs), PU_S(ft)); return 1;
    case PI_C_EQ_S: PU_COP1 c_eq_s(PU_FCR, PU_S(fs), PU_S(ft)); return 1;
    default: return 0;
    }
}

/* Las instrucciones seguidas hasta que toque una interrupción (1) o una que haga su función (0) */
static int puchi_seguido(struct r4300_core* r4300)
{
    struct precomp_instr* i = r4300->pc;
    int toma;
    if (r4300->delay_slot | r4300->skip_jump) { return 0; }
    for (;;)
    {
        switch (i->f.puchi.que)
        {
        case PI_LLAMA:
            r4300->pc = i;
            i->ops();
            i = r4300->pc;
            continue;
#define SALTO(o, condicion) case PI_##o: toma = condicion; goto salto; case PI_##o##_OUT: toma = condicion; goto salto_fuera;
#define PROBABLE(o, condicion) case PI_##o: toma = condicion; if (!toma) { goto anulada; } goto salto; case PI_##o##_OUT: toma = condicion; if (!toma) { goto anulada; } goto salto_fuera;
#define PU_CMP (r4300->cp1.fcr31 & FCR31_CMP_BIT)
#define PU_CU1 if (!(r4300->cp0.regs[CP0_STATUS_REG] & CP0_STATUS_CU1)) { goto fuera; }
        SALTO(BEQ, *i->f.i.rs == *i->f.i.rt)
        SALTO(BNE, *i->f.i.rs != *i->f.i.rt)
        SALTO(BLEZ, *i->f.i.rs <= 0)
        SALTO(BGTZ, *i->f.i.rs > 0)
        SALTO(BLTZ, *i->f.i.rs < 0)
        SALTO(BGEZ, *i->f.i.rs >= 0)
        PROBABLE(BEQL, *i->f.i.rs == *i->f.i.rt)
        PROBABLE(BNEL, *i->f.i.rs != *i->f.i.rt)
        PROBABLE(BLEZL, *i->f.i.rs <= 0)
        PROBABLE(BGTZL, *i->f.i.rs > 0)
        PROBABLE(BLTZL, *i->f.i.rs < 0)
        PROBABLE(BGEZL, *i->f.i.rs >= 0)
        case PI_BC1T: PU_CU1 toma = PU_CMP != 0; goto salto;
        case PI_BC1F: PU_CU1 toma = PU_CMP == 0; goto salto;
        case PI_BC1T_OUT: PU_CU1 toma = PU_CMP != 0; goto salto_fuera;
        case PI_BC1F_OUT: PU_CU1 toma = PU_CMP == 0; goto salto_fuera;
        case PI_BC1TL: PU_CU1 toma = PU_CMP != 0; if (!toma) { goto anulada; } goto salto;
        case PI_BC1FL: PU_CU1 toma = PU_CMP == 0; if (!toma) { goto anulada; } goto salto;
        case PI_BC1TL_OUT: PU_CU1 toma = PU_CMP != 0; if (!toma) { goto anulada; } goto salto_fuera;
        case PI_BC1FL_OUT: PU_CU1 toma = PU_CMP == 0; if (!toma) { goto anulada; } goto salto_fuera;
        case PI_J: case PI_J_OUT: case PI_JAL: case PI_JAL_OUT: case PI_JR_OUT: case PI_JALR_OUT: goto absoluto;
        default:
            if (!puchi_una(r4300, i)) { goto fuera; }
            i++;
            continue;
        }

        {
            struct precomp_instr* sitio;
            uint32_t dir;
            int64_t* enlace;
            int64_t antes;
        salto:
            /* Dentro de la página */
            if (!puchi_una(r4300, i + 1)) { goto fuera; }
            sitio = i + 2;
            cp0_update_count_puchi(r4300, sitio->addr);
            i = toma ? i + 1 + i->f.i.immediate : sitio;
            r4300->cp0.last_addr = i->addr;
            goto hecho;
        anulada:
            /* Un salto «likely» que no se toma se salta también la siguiente */
            i += 2;
            cp0_update_count_puchi(r4300, i->addr);
            goto hecho;
        salto_fuera:
            dir = i->addr + (uint32_t) (i->f.i.immediate + 1) * 4;
            enlace = NULL;
            goto lejos;
        absoluto:
            toma = 1;
            enlace = NULL;
            switch (i->f.puchi.que)
            {
            case PI_JR_OUT: dir = PU_RS32; break;
            case PI_JALR_OUT: dir = PU_RS32; if (i->f.r.rd != &r4300->regs[0]) { enlace = i->f.r.rd; } break;
            case PI_JAL: case PI_JAL_OUT: enlace = &r4300->regs[31]; /* sigue */
            default: dir = i->f.j.inst_index << 2 | ((i->addr + 4) & UINT32_C(0xf0000000)); break;
            }
        lejos:
            /* A la memoria virtual, con la función de siempre: puede dar una excepción */
            if (toma && (dir & UINT32_C(0xc0000000)) != UINT32_C(0x80000000)) { goto fuera; }
            if (enlace)
            {
                antes = *enlace;
                *enlace = SE32(i->addr + 8);
                if (!puchi_una(r4300, i + 1)) { *enlace = antes; goto fuera; }
            }
            else if (!puchi_una(r4300, i + 1)) { goto fuera; }
            {
                const int cerca = i->f.puchi.que == PI_J || i->f.puchi.que == PI_JAL;
                sitio = i + 2;
                cp0_update_count_puchi(r4300, sitio->addr);
                if (!toma) { i = sitio; }
                else if (cerca) { i = r4300->cached_interp.actual->block + ((dir - r4300->cached_interp.actual->start) >> 2); }
                else if (!r4300->cached_interp.invalid_code[dir >> 12] && !r4300->cached_interp.invalid_code[(dir ^ UINT32_C(0x20000000)) >> 12])
                {
                    struct precomp_block* const bloque = r4300->cached_interp.blocks[dir >> 12];
                    r4300->cached_interp.actual = bloque;
                    i = bloque->block + ((dir - bloque->start) >> 2);
                }
                else
                {
                    r4300->pc = sitio;
                    cached_interpreter_jump_to(r4300, dir);
                    i = r4300->pc;
                }
                r4300->cp0.last_addr = i->addr;
            }
        }
    hecho:
        if (r4300->cp0.cycle_count >= 0) { r4300->pc = i; return 1; }
    }
fuera:
    r4300->pc = i;
    return 0;
}
#undef SALTO
#undef PROBABLE
