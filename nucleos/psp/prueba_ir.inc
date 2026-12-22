// Prueba: secuencias al azar de IR, con el intérprete y traducidas (solo en el banco)
#include <cmath>
#include <cstdio>
namespace MIPSComp {
static u32 semilla = 1;
static u32 az() { semilla ^= semilla << 13; semilla ^= semilla >> 17; semilla ^= semilla << 5; return semilla; }
static u32 az(u32 n) { return az() % n; }
static u32 valor()
{
	static const u32 raros[] = { 0, 1, 0xFFFFFFFF, 0x80000000, 0x7FFFFFFF, 0x3F800000, 0xBF800000, 0x7F800000, 0xFF800000, 0x7FC00000, 0xFFC00000, 0x7F800001, 0x00000001, 0x80000001, 0x007FFFFF, 0x4F000000, 0xCF000000, 0x3F000000, 0x40200000, 0xFF, 0xFFFF, 0x8000, 0x80 };
	switch (az(6))
	{
	case 0: return raros[az(sizeof(raros) / 4)];
	case 1: return az(64);
	case 2: return az();
	default: { const float f = ((s32)az() / 2147483648.0f) * powf(10.0f, (float)(s32)az(9) - 3); u32 b; memcpy(&b, &f, 4); return b; }
	}
}
static const IROp saltos[] = { IROp::OptExitToConstIfEqElse, IROp::OptExitToConstIfNeqElse, IROp::OptExitToConstIfGtZElse, IROp::OptExitToConstIfGeZElse, IROp::OptExitToConstIfLtZElse, IROp::OptExitToConstIfLeZElse,
	IROp::ExitToConstIfEq, IROp::ExitToConstIfNeq, IROp::ExitToConstIfGtZ, IROp::ExitToConstIfGeZ, IROp::ExitToConstIfLeZ, IROp::ExitToConstIfLtZ };
static int rG(bool dest) { for (;;) { int r = az(5) == 0 ? 192 + az(4) : az(12); if (az(20) == 0) r = az(32); if (r == 29 || (dest && r == 0)) continue; return r; } }
static int rF() { const int k = az(4); return k == 0 ? az(32) : k == 1 ? 192 + az(16) : 32 + az(24); }
static int rV() { return rF() & ~3; }
static IRInst inst(IROp op)
{
	const IRMeta *m = GetIRMeta(op);
	IRInst i{};
	i.op = op;
	u8 *regs[3] = { &i.dest, &i.src1, &i.src2 };
	i.constant = valor();
	for (int k = 0; k < 3 && m->types[k]; k++)
		switch (m->types[k])
		{
		case 'G': *regs[k] = rG(k == 0 && !(m->flags & IRFLAG_SRC3)); break;
		case 'F': *regs[k] = rF(); break;
		case 'V': *regs[k] = rV(); break;
		case 'M': *regs[k] = 32 + 16 * az(3); break;
		case '2': do *regs[k] = rF(); while (*regs[k] == 207); break;
		case 'T': *regs[k] = 3 + az(6); break;
		case 'I': *regs[k] = az(32); break;
		case 'm': *regs[k] = az(8); break;
		case 'v': *regs[k] = az(7); break;
		case 's': *regs[k] = az(256); break;
		}
	switch (op)
	{
	case IROp::FCvtScaledWS: i.src2 = az(32) | az(4) << 6; break;
	case IROp::FHalfToFloat: i.src2 = az(2); break;
	case IROp::Vec4VfpuMultiDot: i.constant = 1 + az(4) | az(2) << 4 | (az(3) ? 0 : az(16)) << 8; break;
	case IROp::Vec4Blend: i.constant = az(16); break;
	case IROp::FCmovVfpuCC: i.src2 = az(6) | az(2) << 7; break;
	case IROp::FCmpVfpuBit: i.dest = az(6) << 4 | az(16); break;
	case IROp::FCmpVfpuAggregate: i.dest = 1 + az(15); break;
	case IROp::Vec4CmpVfpu: { static const u8 v[] = { VC_EQ, VC_NE, VC_LT, VC_LE, VC_GT, VC_GE }; i.dest = v[az(6)]; break; }
	default: break;
	}
	const std::string n = m->name;
	if (n.rfind("Load", 0) == 0 || n.rfind("Store", 0) == 0)
	{
		i.src1 = az(8) ? 29 : 0;
		u32 d = az(240);
		if (n.find("16") != std::string::npos) d &= ~1;
		if ((n.find("32") != std::string::npos && n.find("Left") == std::string::npos && n.find("Right") == std::string::npos) || n.find("Float") != std::string::npos) d &= ~3;
		if (n.find("Vec4") != std::string::npos) d &= ~15;
		i.constant = i.src1 ? d : 0x08700000 + d;
	}
	return i;
}
extern "C" __attribute__((used, export_name("puchi_prueba"))) int puchi_prueba(int veces, u32 s0)
{
	MIPSState *mips = currentMIPS;
	std::vector<IROp> ops;
	for (int k = 0; k < 256; k++)
	{
		const IRMeta *m = GetIRMeta((IROp)k);
		if (!m || (m->flags & (IRFLAG_EXIT | IRFLAG_BARRIER)) || k == (int)IROp::SetPC || k == (int)IROp::SetPCConst || k == (int)IROp::Downcount) continue;
		if (Traductor::sabe(inst((IROp)k))) ops.push_back((IROp)k);
	}
	static MIPSState guardado, ini, a;
	memcpy(&guardado, mips, sizeof(MIPSState));
	u8 *ram = Memory::base + 0x08700000;
	static u8 ramG[256], ramI[256], ramA[256];
	memcpy(ramG, ram, 256);
	if (s0 == 2)
		for (IROp op : ops)
		{
			IRInst d[2]{}; d[0] = inst(op); d[1].op = IROp::ExitToConst; d[1].constant = 0x08900800;
			char l[128]; DisassembleIR(l, sizeof(l), d[0]); printf("%s\n", l);
			memcpy(mips, &guardado, sizeof(MIPSState)); mips->r[29] = 0x08700000;
			IRInterpret(mips, d, nullptr);
		}
	int malas = 0, nanes = 0; long total = 0; int pasos = 0;
	const int REGS = 256;	// r, f, v, vfpuCtrl, lo, hi...
	for (int v = 0; v < veces && malas < 8; v++)
	{
		semilla = s0 + v * 2654435761u; if (!semilla) semilla = 1; for (int k = 0; k < 8; k++) az();
		const int nb = v % 3 == 0 ? 1 : 1 + az(8);
		std::vector<std::vector<IRInst>> bl(nb);
		const bool corta = v % 5 == 0;
		for (int b = 0; b < nb; b++)
		{
			const int n = corta ? 1 + az(2) : 1 + az(40);
			for (int k = 0; k < n; k++)
			{
				bl[b].push_back(inst(ops[az(ops.size())]));
				if (az(10) == 0)
				{
					// Una instrucción de la consola a mitad de bloque: suma de enteros o de vectores
					IRInst i{}; i.op = IROp::Interpret;
					i.constant = az(2) ? 0x00000021 | az(12) << 21 | az(12) << 16 | (1 + az(11)) << 11 : 0x60008080 | az(8) << 16 | az(8) << 8 | az(8);
					bl[b].push_back(i);
				}
				if (nb > 1 && az(12) == 0) { IRInst i = inst(saltos[6 + az(6)]); i.constant = 0x08900000 + az(nb + 1) * 0x100; if (i.op == IROp::ExitToConstIfFpTrue || i.op == IROp::ExitToConstIfFpFalse) { i.src1 = i.src2 = 0; } bl[b].push_back(i); }
			}
			if (nb > 1 && az(2)) { IRInst i = inst(saltos[az(6)]); i.constant = 0x08900000 + az(nb + 1) * 0x100; bl[b].push_back(i); }
			IRInst f{}; f.op = IROp::ExitToConst; f.constant = nb > 1 ? 0x08900000 + az(nb + 1) * 0x100 : 0x08900800; bl[b].push_back(f);
		}
		total += bl[0].size();
		memcpy(mips, &guardado, sizeof(MIPSState));
		u32 *r = mips->r;
		for (int k = 1; k < 208; k++) r[k] = valor();
		for (int k = 192; k < 208; k++) r[k] = 0;
		for (int k = 224; k < 240; k++) r[k] = 0;
		for (int k = 208; k < 224; k++) r[k] = az(4) ? az(64) : valor();
		r[R_CTRL] = r[R_CTRL + 1] = 0xE4; r[R_CTRL + 2] = 0;	// sin prefijos de vector: los lee la instrucción de la consola
		r[R_LO] = valor(); r[R_HI] = valor(); r[R_FCR31] = az(4) | (az(2) << 23); r[R_FPCOND] = az(2); r[R_LL] = az(2);
		r[29] = 0x08700000 | (az(2) ? 0x40000000 : 0);
		mips->pc = 0x08900000; mips->downcount = 200 + az(200);
		for (int k = 0; k < 256; k += 4) { const u32 x = valor(); memcpy(ram + k, &x, 4); }
		memcpy(&ini, mips, sizeof(MIPSState)); memcpy(ramI, ram, 256);
		// Con el intérprete
		if (v < 0 || s0 == 1) { printf("v%d", v); for (const IRInst& i : bl[0]) { char l[128]; DisassembleIR(l, sizeof(l), i); printf(" | %s", l); } printf("\n"); }
		while (mips->downcount >= 0 && mips->pc < 0x08900000u + nb * 0x100)
		{
			const int b = (mips->pc - 0x08900000) >> 8;
			mips->downcount -= 7 + b;
			mips->pc = IRInterpret(mips, bl[b].data(), nullptr);
			pasos++;
		}
		memcpy(&a, mips, sizeof(MIPSState)); memcpy(ramA, ram, 256);
		// Traducido
		memcpy(mips, &ini, sizeof(MIPSState)); memcpy(ram, ramI, 256);
		Traductor t; t.mips = mips;
		for (int b = 0; b < nb; b++) { t.porPc[0x08900000 + b * 0x100] = b; t.bloques.push_back(Bloque{ b, 0x08900000u + b * 0x100, 7u + b, bl[b].data(), (int)bl[b].size() }); }
		t.casilla = nuevaCasilla();
		std::vector<Codigo> cu; cu.push_back(t.funcion());
		if (!instanciar(cu, { t.casilla })) { malas++; printf("módulo rechazado, vez %d\n", v); casillasLibres.push_back(t.casilla); continue; }
		((void (*)(u32))(uintptr_t)t.casilla)(0);
		casillasLibres.push_back(t.casilla);
		bool mal = false;
		std::string que;
		for (int k = 0; k < REGS; k++)
		{
			if (Traductor::soloLocal(k)) continue;
			const u32 x = a.r[k], y = mips->r[k];
			if (x == y) continue;
			if (((x & 0x7FFFFFFF) > 0x7F800000) && ((y & 0x7FFFFFFF) > 0x7F800000)) { nanes++; continue; }
			mal = true; char l[80]; snprintf(l, 80, " r%d: %08x -> %08x / %08x;", k, ini.r[k], x, y); if (que.size() < 600) que += l;
		}
		if (a.pc != mips->pc || a.downcount != mips->downcount) { mal = true; char l[100]; snprintf(l, 100, " pc %08x/%08x ciclos %d/%d", a.pc, mips->pc, a.downcount, mips->downcount); que += l; }
		if (memcmp(ramA, ram, 256)) { mal = true; que += " memoria"; }
		if (mal)
		{
			malas++;
			printf("vez %d (%d bloques):%s\n", v, nb, que.c_str());
			if (nb == 1 && bl[0].size() < 60) for (const IRInst& i : bl[0]) { char l[128]; DisassembleIR(l, sizeof(l), i); printf("   %s\n", l); }
		}
	}
	memcpy(mips, &guardado, sizeof(MIPSState)); memcpy(ram, ramG, 256);
	printf("%d veces, %d ops distintas, %ld instr, %d pasos, malas %d, nan distintos %d\n", veces, (int)ops.size(), total, pasos, malas, nanes);
	return malas;
}
}
