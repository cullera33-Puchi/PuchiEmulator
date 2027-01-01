// PuchiEmulator: traductor del código intermedio (IR) de PPSSPP a WebAssembly (GPLv2 o posterior, como PPSSPP)
//
// - Lo frío lo hace el intérprete de PPSSPP, que cuenta las veces que pasa por cada bloque (PuchiCuenta).
//   Cuando uno se repite, se traduce una región: ese bloque y los que alcanza con saltos fijos y ya se han
//   ejecutado, en una sola función de WebAssembly con los registros en variables locales. Un bucle con
//   br_table reparte entre sus bloques; los saltos hacia delante van directos y un bloque que salta a sí
//   mismo es un bucle de verdad.
// - La función devuelve el control (nunca llama a otra región) con la siguiente dirección en pc, cuando el
//   salto sale de la región o se acaba el tramo.
// - La primera instrucción de cada bloque traducido pasa a ser PuchiRegion, con la función y el número de
//   entrada. La tabla de bloques de PPSSPP no cambia, y al invalidar un bloque se devuelve la original.
#include "ppsspp_config.h"

#if defined(__EMSCRIPTEN__)
#include <algorithm>
#include <cstring>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>
#include <emscripten.h>

#include "Common/Log.h"
#include "Common/Math/math_util.h"
#include "Core/Core.h"
#include "Core/CoreTiming.h"
#include "Core/HLE/HLE.h"
#include "Core/HLE/ReplaceTables.h"
#include "Core/MemMap.h"
#include "Core/MIPS/MIPS.h"
#include "Core/MIPS/MIPSTables.h"
#include "Core/MIPS/MIPSVFPUUtils.h"
#include "Core/MIPS/IR/IRInst.h"
#include "Core/MIPS/IR/IRInterpreter.h"
#include "Core/MIPS/IR/IRJit.h"
#include "Core/MIPS/IR/IRWasm.h"
#include "Common/PuchiMedida.h"
#include "Core/ELF/ParamSFO.h"
#include "Core/System.h"

PuchiMedidas puchiMedidas;
int puchiAjustes[8] = { 1, 50, 48, 0, 0, 0, 0, 0 };

EM_JS_DEPS(puchi_traductor, "$wasmTable");
EM_JS(void, puchiQuitarFunciones, (const u32 *p, int n), {
	for (let i = 0; i < n; i++) wasmTable.set(HEAPU32[(p >> 2) + i], null);
});
EM_JS(int, puchiInstanciar, (const u8 *p, int n, const u32 *ayudas, int nAyudas, int tabla), {
	try {
		if (wasmTable.length < tabla) wasmTable.grow(tabla - wasmTable.length + 1024);
		if (!Module.puchiImporta) {
			const e = { m: wasmMemory, t: wasmTable };
			for (let i = 0; i < nAyudas; i++) e['f' + i] = wasmTable.get(HEAPU32[(ayudas >> 2) + i]);
			Module.puchiImporta = { e };
		}
		new WebAssembly.Instance(new WebAssembly.Module(HEAPU8.slice(p, p + n)), Module.puchiImporta);
		return 1;
	} catch (x) {
		err('[traductor] ' + x);
		return 0;
	}
});
EM_JS(int, puchiTamTabla, (), { return wasmTable.length; });

namespace MIPSComp
{
struct Region
{
	u32 casilla;			// en la tabla de funciones
	std::vector<int> bloques;	// todos, también los que son de otra región y aquí van copiados
	std::vector<int> propios;	// los que entran por esta
};

namespace
{
// ---- Lo que el código traducido mira de aquí ----

u32 arena;			// dirección de las instrucciones intermedias, que puede cambiar al crecer
u32 forzar;			// algo ha tirado una región con código en marcha: el bloque vuelve al bucle principal
alignas(16) u32 tmp[32];
std::vector<u32> calientes;	// posiciones en la arena, por traducir
bool nanPositivo;	// 0 por infinito da aquí el mismo NaN que la PSP (en ARM, sí)

// ---- Funciones que llama el código traducido ----

extern "C"
{
void hInterpretar(u32 op) { MIPSInterpret(currentMIPS, MIPSOpcode(op)); }
void hLlamada(u32 op)
{
	CallSyscall(currentMIPS, MIPSOpcode(op));
	if (coreState != CORE_RUNNING_CPU)
		CoreTiming::ForceCheck(currentMIPS);
}
u32 hSustituida(u32 i)
{
	const int ciclos = GetReplacementFunc(i)->replaceFunc(currentMIPS);
	currentMIPS->downcount -= ciclos < 0 ? -ciclos : ciclos;
	return ciclos < 0 ? -1 : 0;
}
float hSin(float x) { return vfpu_sin(x); }
float hCos(float x) { return vfpu_cos(x); }
float hRSqrt(float x) { return vfpu_rsqrt(x); }
float hRcp(float x) { return vfpu_rcp(x); }
float hAsin(float x) { return vfpu_asin(x); }
float hVSqrt(float x) { return vfpu_sqrt(x); }
float hExp2(float x) { return vfpu_exp2(x); }
float hLog2(float x) { return vfpu_log2(x); }
u64 hSinCos(float x)
{
	float r[2];
	vfpu_sincos(x, r[0], r[1]);
	u64 v;
	memcpy(&v, r, 8);
	return v;
}
float hRedondear(float x, u32 modo)
{
	switch (modo & 3)
	{
	case 0: return __builtin_nearbyintf(x);
	case 1: return truncf(x);
	case 2: return ceilf(x);
	default: return floorf(x);
	}
}
u32 hF2H(u32 a, u32 b) { return vfpu_f2h(a) | (u32)vfpu_f2h(b) << 16; }
u32 hH2F(u32 h) { return vfpu_h2f((u16)h); }
float hPunto(u32) { return vfpu_dot((float *)tmp, (float *)tmp + 4); }
void hMultiPunto(u32 k)
{
	float *r = (float *)tmp + 20;
	vfpu_multi_dot(r, (float *)tmp, (float *)tmp + 16, IRMULTIDOT_TERMS(k), (k & IRMULTIDOT_TRANSPOSED) != 0);
	for (int i = 0; i < 4; i++)
		if (IRMULTIDOT_SKIP(k) & (1 << i))
			r[i] = 0.0f;
}
void hCruz(u32) { vfpu_cross((float *)tmp + 8, (float *)tmp, (float *)tmp + 4); }
}

enum Ayuda { H_INTERPRETAR, H_LLAMADA, H_SUSTITUIDA, H_SIN, H_COS, H_RSQRT, H_RCP, H_ASIN, H_VSQRT, H_EXP2, H_LOG2, H_SINCOS, H_REDONDEAR,
	H_F2H, H_H2F, H_PUNTO, H_MULTIPUNTO, H_CRUZ, H_TOTAL };
// Tipos del módulo: 0 (i32), 1 (i32) i32, 2 (f32) f32, 3 (f32 i32) f32, 4 (f32) i64, 5 (i32) f32, 6 (i32 i32) i32
const u8 tipoAyuda[H_TOTAL] = { 0, 0, 1, 2, 2, 2, 2, 2, 2, 2, 2, 4, 3, 6, 1, 5, 0, 0 };

// ---- Emisor de WebAssembly ----

enum Tipo : u8 { I32 = 0x7F, I64 = 0x7E, F32 = 0x7D, F64 = 0x7C, V128 = 0x7B };

struct Codigo
{
	std::vector<u8> b;
	void op(u8 o) { b.push_back(o); }
	void u(u32 v) { do { u8 x = v & 0x7F; v >>= 7; b.push_back(v ? x | 0x80 : x); } while (v); }
	void s(s64 v) { for (;;) { u8 x = v & 0x7F; v >>= 7; if ((v == 0 && !(x & 0x40)) || (v == -1 && (x & 0x40))) { b.push_back(x); return; } b.push_back(x | 0x80); } }
	void op(u8 o, u32 v) { op(o); u(v); }
	void i32(u32 v) { op(0x41); s((s32)v); }
	void i64(s64 v) { op(0x42); s(v); }
	void f32(u32 bits) { op(0x43); for (int i = 0; i < 4; i++) b.push_back(bits >> (8 * i)); }
	// El motor de Safari paga aparte, en cada acceso, un desplazamiento que no cabe en la instrucción de ARM: en las
	// lecturas, lo alto se suma a la dirección (una constante que comparten todos los accesos de la función); en las
	// escrituras, lo hacen `alta` y `baja` antes del valor
	void mem(u8 o, u32 alin, u32 dir) { if (o < 0x36) dir = cerca(dir); op(o); u(alin); u(dir); }
	static u32 alta(u32 dir) { return dir & ~0xFFFu; }
	static u32 baja(u32 dir) { return dir & 0xFFF; }
	u32 cerca(u32 dir) { if (dir < 0x1000) return dir; i32(alta(dir)); op(0x6A); return baja(dir); }
	void simd(u32 o) { op(0xFD); u(o); }
	void simd(u32 o, u8 carril) { simd(o); op(carril); }
	void vmem(u32 o, u32 alin, u32 dir) { if (o == 0) dir = cerca(dir); simd(o); u(alin); u(dir); }
	void vconst(u32 a, u32 b_, u32 c, u32 d) { simd(12); for (u32 v : { a, b_, c, d }) for (int i = 0; i < 4; i++) b.push_back(v >> (8 * i)); }
	void vconst(u32 a) { vconst(a, a, a, a); }
	void bloque(const Codigo& c) { u(c.b.size()); b.insert(b.end(), c.b.begin(), c.b.end()); }
};

enum : u8 { LGET = 0x20, LSET = 0x21, LTEE = 0x22, CALL = 0x10, BR = 0x0C, BRTABLE = 0x0E, SI = 0x04, SINO = 0x05, FIN = 0x0B, BLOQUE = 0x02, BUCLE = 0x03, VACIO = 0x40,
	SELECT = 0x1B, DROP = 0x1A, UNREACH = 0x00, VUELVE = 0x0F,
	L32 = 0x28, LF32 = 0x2A, L8S = 0x2C, L8U = 0x2D, L16S = 0x2E, L16U = 0x2F, E32 = 0x36, EF32 = 0x38, E8 = 0x3A, E16 = 0x3B,
	EQZ = 0x45, EQ = 0x46, NE = 0x47, LT_S = 0x48, LT_U = 0x49, GT_S = 0x4A, GT_U = 0x4B, LE_S = 0x4C, LE_U = 0x4D, GE_S = 0x4E,
	FEQ = 0x5B, FNE = 0x5C, FLT = 0x5D, FGT = 0x5E, FLE = 0x5F, FGE = 0x60,
	CLZ = 0x67, ADD = 0x6A, SUB = 0x6B, MUL = 0x6C, DIV_S = 0x6D, DIV_U = 0x6E, REM_S = 0x6F, REM_U = 0x70, AND = 0x71, OR = 0x72, XOR = 0x73, SHL = 0x74, SHR_S = 0x75,
	SHR_U = 0x76, ROTR = 0x78, FABS = 0x8B, FNEG = 0x8C, FCEIL = 0x8D, FFLOOR = 0x8E, FTRUNC = 0x8F, FNEAR = 0x90, FSQRT = 0x91, FADD = 0x92, FSUB = 0x93, FMUL = 0x94, FDIV = 0x95,
	WRAP = 0xA7, EXT_S = 0xAC, EXT_U = 0xAD, F_DE_S = 0xB2, I_DE_F = 0xBC, F_DE_I = 0xBE, EXT8 = 0xC0, EXT16 = 0xC1 };
enum : u32 { VLOAD = 0, VSTORE = 11, VBARAJA = 13, VSPLAT = 17, FSPLAT = 19, IEXTRAE = 27, IPONE = 28, FEXTRAE = 31, FPONE = 32, IEQ = 55, ILT = 57, FVEQ = 65, FVNE = 66, FVLT = 67, FVGT = 68,
	FVLE = 69, FVGE = 70, VAND = 78, VANDNOT = 79, VOR = 80, VXOR = 81, VELIGE = 82, VMASCARA = 164, VSHL = 171, VSHR_S = 172, VSHR_U = 173, VMAX_S = 184,
	FVABS = 224, FVNEG = 225, FVADD = 228, FVSUB = 229, FVMUL = 230, FVDIV = 231, FVCONV = 250 };

// Registros, por su posición en MIPSState (en palabras de 32 bits)
constexpr int R_CTRL = IRREG_VFPU_CTRL_BASE, R_CC = IRREG_VFPU_CC, R_LO = IRREG_LO, R_HI = IRREG_HI, R_FCR31 = IRREG_FCR31, R_FPCOND = IRREG_FPCOND, R_LL = IRREG_LLBIT;

struct Bloque
{
	int num;
	u32 pc;
	u32 ciclos;		// los de su primera instrucción (Downcount)
	const IRInst *ops;	// sin ella
	int n;
};

struct Traductor
{
	MIPSState *mips;
	std::vector<Bloque> bloques;
	std::unordered_map<u32, int> porPc;
	u32 casilla;

	Codigo c;
	std::vector<u8> locales;	// tipos, sin contar el parámetro
	int loc[256];
	int cuad[64];				// de 4 en 4, los que se usan como vector
	bool usado[256], escrito[256], esCuad[64];
	int lCiclos, lA, lB, lC, lPc, lL, lF, lV, lW;
	int hondo;				// etiquetas abiertas desde la salida (que es la 0)
	int etqBucle, etqBloque0;
	int actual, bucle;
	bool barrera;			// el bloque ha llamado a algo que puede haber tirado esta región
	bool pcPuesto;

	int local(Tipo t) { locales.push_back(t); return locales.size(); }
	u32 dir(int r) const { return (u32)(uintptr_t)&mips->r[0] + 4 * r; }
	static bool soloLocal(int r) { return (r >= 192 && r < 208) || (r >= 224 && r < 240); }
	static bool enLocal(int r) { return (r > 0 && r < 208) || r == R_CC || (r >= 224 && r < 240) || r == R_LO || r == R_HI || r == R_FPCOND; }

	// ---- Qué se puede traducir ----

	static bool sabe(const IRInst& i)
	{
		switch (i.op)
		{
		case IROp::Load32Linked: case IROp::Store32Conditional: return true;
		case IROp::LoadKernel8: case IROp::LoadKernel8Ext: case IROp::LoadKernel16: case IROp::LoadKernel16Ext: case IROp::LoadKernel32:
		case IROp::StoreKernel8: case IROp::StoreKernel16: case IROp::StoreKernel32:
		case IROp::SyscallUnresolved: case IROp::Break: case IROp::Breakpoint: case IROp::MemoryCheck: case IROp::LogIRBlock:
		case IROp::Nop: case IROp::Bad: case IROp::PuchiCuenta: case IROp::PuchiRegion:
			return false;
		case IROp::Vec4VfpuDot: case IROp::Vec4VfpuCross:
			return (i.src1 & 3) == 0 && (i.src2 & 3) == 0;
		default: break;
		}
		const IRMeta *m = GetIRMeta(i.op);
		if (m == nullptr)
			return false;
		const u8 regs[3] = { i.dest, i.src1, i.src2 };
		for (int k = 0; k < 3 && m->types[k]; k++)
		{
			const char t = m->types[k];
			if ((t == 'V' || t == 'M') && ((regs[k] & 3) || regs[k] >= 208))
				return false;
			if (t == 'G' && regs[k] >= 32 && regs[k] < 192)
				return false;
		}
		return true;
	}
	static bool sabe(const IRInst *ops, int n)
	{
		for (int i = 0; i < n; i++)
			if (!sabe(ops[i]))
				return false;
		return true;
	}

	// ---- Registros ----

	void marca(int r, bool w) { if (r == 0 || !enLocal(r)) return; usado[r] = true; if (w) escrito[r] = true; }
	void marcaCuad(int r, bool w) { esCuad[r >> 2] = true; for (int i = 0; i < 4; i++) marca(r + i, w); }
	void marcaTipo(char t, u8 r, bool w)
	{
		switch (t)
		{
		case 'G': marca(r, w); break;
		case 'F': marca(32 + r, w); break;
		case '2': marca(32 + r, w); marca(33 + r, w); break;
		case 'V': marcaCuad(32 + r, w); break;
		case 'M': for (int i = 0; i < 16; i += 4) marcaCuad(32 + r + i, w); break;
		case 'T': marca(R_CTRL + r, w); break;
		}
	}
	void anotar()
	{
		memset(usado, 0, sizeof(usado)); memset(escrito, 0, sizeof(escrito)); memset(esCuad, 0, sizeof(esCuad));
		for (const Bloque& b : bloques)
			for (int i = 0; i < b.n; i++)
			{
				const IRInst& o = b.ops[i];
				const IRMeta *m = GetIRMeta(o.op);
				if (m->types[0])
				{
					marcaTipo(m->types[0], o.dest, !(m->flags & IRFLAG_SRC3));
					if (m->types[1])
					{
						marcaTipo(m->types[1], o.src1, false);
						if (m->types[2]) marcaTipo(m->types[2], o.src2, false);
					}
				}
				switch (o.op)
				{
				case IROp::Mult: case IROp::MultU: case IROp::Madd: case IROp::MaddU: case IROp::Msub: case IROp::MsubU: case IROp::Div: case IROp::DivU:
					marca(R_LO, true); marca(R_HI, true); break;
				case IROp::MtLo: marca(R_LO, true); break;
				case IROp::MtHi: marca(R_HI, true); break;
				case IROp::MfLo: marca(R_LO, false); break;
				case IROp::MfHi: marca(R_HI, false); break;
				case IROp::FCmp: case IROp::FpCondFromReg: case IROp::FpCtrlFromReg: marca(R_FPCOND, true); break;
				case IROp::FpCondToReg: case IROp::FpCtrlToReg: case IROp::ExitToConstIfFpTrue: case IROp::ExitToConstIfFpFalse: marca(R_FPCOND, false); break;
				case IROp::FCmpVfpuBit: case IROp::FCmpVfpuAggregate: case IROp::Vec4CmpVfpu: marca(R_CC, true); break;
				case IROp::FCmovVfpuCC: marca(R_CC, false); break;
				default: break;
				}
			}
		memset(loc, -1, sizeof(loc)); memset(cuad, -1, sizeof(cuad));
		for (int q = 0; q < 64; q++)
			if (esCuad[q]) cuad[q] = local(V128);
		for (int r = 1; r < 256; r++)
			if (usado[r] && !esCuad[r >> 2])
				loc[r] = local((r >= 32 && r < 192) || r >= 224 && r < 240 ? F32 : I32);
	}
	void recargar(Codigo& k)
	{
		for (int r = 1; r < 256; r++)
		{
			if (!usado[r] || soloLocal(r)) continue;
			if (esCuad[r >> 2])
			{
				k.i32(0); k.vmem(VLOAD, 4, dir(r & ~3)); k.op(LSET, cuad[r >> 2]); r |= 3;
			}
			else
			{
				k.i32(0); k.mem(r >= 32 && r < 192 ? LF32 : L32, 2, dir(r)); k.op(LSET, loc[r]);
			}
		}
		k.i32(0); k.mem(L32, 2, (u32)(uintptr_t)&mips->downcount); k.op(LSET, lCiclos);
	}
	void guardar(Codigo& k)
	{
		for (int r = 1; r < 256; r++)
		{
			if (soloLocal(r)) continue;
			if (esCuad[r >> 2])
			{
				bool w = false;
				for (int i = r; i <= (r | 3); i++) w = w || escrito[i];
				if (w) { k.i32(Codigo::alta(dir(r & ~3))); k.op(LGET, cuad[r >> 2]); k.vmem(VSTORE, 4, Codigo::baja(dir(r & ~3))); }
				r |= 3;
			}
			else if (escrito[r])
			{
				k.i32(Codigo::alta(dir(r))); k.op(LGET, loc[r]); k.mem(r >= 32 && r < 192 ? EF32 : E32, 2, Codigo::baja(dir(r)));
			}
		}
		k.i32(Codigo::alta((u32)(uintptr_t)&mips->downcount)); k.op(LGET, lCiclos); k.mem(E32, 2, Codigo::baja((u32)(uintptr_t)&mips->downcount));
	}

	// Enteros
	void gi(int r)
	{
		if (r == 0) c.i32(0);
		else if (loc[r] >= 0) c.op(LGET, loc[r]);
		else { c.i32(0); c.mem(L32, 2, dir(r)); }
	}
	void ini(int r) { if (r != 0 && loc[r] < 0) c.i32(Codigo::alta(dir(r))); }
	void fin(int r)
	{
		if (r == 0) c.op(DROP);
		else if (loc[r] >= 0) c.op(LSET, loc[r]);
		else c.mem(E32, 2, Codigo::baja(dir(r)));
	}
	// Decimales: n es el índice en mips->f
	void gf(int n) { const int r = 32 + n; if (esCuad[r >> 2]) { c.op(LGET, cuad[r >> 2]); c.simd(FEXTRAE, r & 3); } else c.op(LGET, loc[r]); }
	void gfi(int n) { const int r = 32 + n; if (esCuad[r >> 2]) { c.op(LGET, cuad[r >> 2]); c.simd(IEXTRAE, r & 3); } else { c.op(LGET, loc[r]); c.op(I_DE_F); } }
	void iniF(int n) { const int r = 32 + n; if (esCuad[r >> 2]) c.op(LGET, cuad[r >> 2]); }
	void finF(int n) { const int r = 32 + n; if (esCuad[r >> 2]) { c.simd(FPONE, r & 3); c.op(LSET, cuad[r >> 2]); } else c.op(LSET, loc[r]); }
	void finFi(int n) { const int r = 32 + n; if (esCuad[r >> 2]) { c.simd(IPONE, r & 3); c.op(LSET, cuad[r >> 2]); } else { c.op(F_DE_I); c.op(LSET, loc[r]); } }
	void gv(int n) { c.op(LGET, cuad[(32 + n) >> 2]); }
	void sv(int n) { c.op(LSET, cuad[(32 + n) >> 2]); }

	// ---- Control ----

	void br(int etiqueta) { c.op(BR, hondo - 1 - etiqueta); }
	void abrir(u8 o, u8 t = VACIO) { c.op(o, t); hondo++; }
	void cerrar() { c.op(FIN); hondo--; }
	void fijarPc(u32 pc) { c.i32(Codigo::alta((u32)(uintptr_t)&mips->pc)); c.i32(pc); c.mem(E32, 2, Codigo::baja((u32)(uintptr_t)&mips->pc)); }
	void mirarForzar(bool fija, u32 pc)
	{
		if (!barrera) return;
		c.i32(0); c.mem(L32, 2, (u32)(uintptr_t)&forzar);
		abrir(SI);
		if (fija) fijarPc(pc); else { c.i32(Codigo::alta((u32)(uintptr_t)&mips->pc)); c.op(LGET, lPc); c.mem(E32, 2, Codigo::baja((u32)(uintptr_t)&mips->pc)); }
		br(0);
		cerrar();
	}
	void irA(u32 pc)
	{
		const auto it = porPc.find(pc);
		if (it == porPc.end()) { fijarPc(pc); br(0); return; }
		mirarForzar(true, pc);
		const int k = it->second;
		if (k == actual && bucle >= 0) { br(bucle); return; }
		if (k > actual) { br(etqBloque0 - k); return; }
		c.i32(k); c.op(LSET, 0);
		br(etqBucle);
	}
	void irAReg(int r)
	{
		gi(r); c.op(LSET, lPc);
		mirarForzar(false, 0);
		// ¿Es una entrada de esta misma región? (la vuelta de una función que va dentro)
		if (bloques.size() > 1)
		{
			c.op(LGET, lPc); c.i32(0x3C000003); c.op(AND); c.i32(0x08000000); c.op(EQ);
			abrir(SI);
			c.i32(0); c.mem(L32, 2, (u32)(uintptr_t)&arena);
			c.op(LGET, lPc); c.i32(0x03FFFFFC); c.op(AND); c.mem(L32, 2, (u32)(uintptr_t)Memory::blockShadow);
			c.i32(3); c.op(SHL); c.op(ADD); c.op(LTEE, lA);
			c.mem(L32, 2, 0); c.i32((u32)IROp::PuchiRegion | casilla << 8); c.op(EQ);
			abrir(SI);
			c.op(LGET, lA); c.mem(L32, 2, 4); c.op(LSET, 0);
			br(etqBucle);
			cerrar();
			cerrar();
		}
		c.i32(Codigo::alta((u32)(uintptr_t)&mips->pc)); c.op(LGET, lPc); c.mem(E32, 2, Codigo::baja((u32)(uintptr_t)&mips->pc));
		br(0);
	}
	void condicional(u32 pc) { abrir(SI); irA(pc); cerrar(); }
	void llamarFuera(const Bloque& b)
	{
		if (!pcPuesto) fijarPc(b.pc);
		guardar(c);
	}

	// ---- Instrucciones ----

	// La dirección de la consola, sin salirse de sus 256 MB, en la memoria del núcleo. Con una fija, su página: el resto
	// (`fijo`) va en el acceso
	void dirMem(const IRInst& o, bool entera = false)
	{
		if (o.src1 == 0)
		{
			const u32 d = base() + (o.constant & Memory::MEMVIEW32_MASK);
			c.i32(entera ? d : Codigo::alta(d));
			return;
		}
		gi(o.src1);
		if (o.constant) { c.i32(o.constant); c.op(ADD); }
		c.i32(Memory::MEMVIEW32_MASK); c.op(AND);
		c.i32(base()); c.op(ADD);
	}
	static u32 fijo(const IRInst& o) { return o.src1 == 0 ? Codigo::baja(base() + (o.constant & Memory::MEMVIEW32_MASK)) : 0; }
	static u32 base() { return (u32)(uintptr_t)Memory::base; }
	void bin(const IRInst& o, u8 op) { ini(o.dest); gi(o.src1); gi(o.src2); c.op(op); fin(o.dest); }
	void binC(const IRInst& o, int a, u8 op, u32 k) { ini(o.dest); gi(a); c.i32(k); c.op(op); fin(o.dest); }
	void fbin(const IRInst& o, u8 op) { iniF(o.dest); gf(o.src1); gf(o.src2); c.op(op); finF(o.dest); }
	void funo(const IRInst& o, u8 op) { iniF(o.dest); gf(o.src1); c.op(op); finF(o.dest); }
	void fayuda(const IRInst& o, Ayuda h) { iniF(o.dest); gf(o.src1); c.op(CALL, h); finF(o.dest); }
	void vbin(const IRInst& o, u32 op) { gv(o.src1); gv(o.src2); c.simd(op); sv(o.dest); }
	// De la pila, un decimal ya redondeado, a entero con los topes de la PSP (y NaN al máximo)
	void aEntero()
	{
		c.op(LTEE, lF); c.op(0xFC); c.u(0);
		c.i32(0x7FFFFFFF);
		c.op(LGET, lF); c.op(LGET, lF); c.op(FEQ);
		c.op(SELECT);
	}
	void claveMinMax(int l)
	{
		c.i32(0);
		c.op(LGET, l); c.op(LGET, l); c.i32(31); c.op(SHR_S); c.i32(1); c.op(SHR_U); c.op(XOR);
		c.op(LGET, l); c.i32(0x7F800000); c.op(AND); c.op(EQZ);
		c.op(SELECT);
	}
	void claveMinMaxV(int l)
	{
		// (x ^ ((x >> 31) >>> 1)), a cero donde el exponente es cero
		c.op(LGET, l); c.op(LGET, l); c.i32(31); c.simd(VSHR_S); c.i32(1); c.simd(VSHR_U); c.simd(VXOR);
		c.op(LGET, l); c.vconst(0x7F800000); c.simd(VAND); c.vconst(0); c.simd(IEQ);
		c.simd(VANDNOT);
	}
	void baraja(const u8 (&carriles)[4])
	{
		c.simd(VBARAJA);
		for (u8 k : carriles) for (int j = 0; j < 4; j++) c.op(k * 4 + j);
	}
	void producto(const IRInst& o, bool conSigno, int suma)
	{
		if (suma)
		{
			c.op(LGET, loc[R_LO]); c.op(EXT_U); c.op(LGET, loc[R_HI]); c.op(EXT_U); c.i64(32); c.op(0x86); c.op(0x84);
		}
		gi(o.src1); c.op(conSigno ? EXT_S : EXT_U); gi(o.src2); c.op(conSigno ? EXT_S : EXT_U); c.op(0x7E);
		if (suma) c.op(suma > 0 ? 0x7C : 0x7D);
		c.op(LTEE, lL); c.op(WRAP); c.op(LSET, loc[R_LO]);
		c.op(LGET, lL); c.i64(32); c.op(0x88); c.op(WRAP); c.op(LSET, loc[R_HI]);
	}
	void division(const IRInst& o, bool conSigno)
	{
		gi(o.src1); c.op(LSET, lA); gi(o.src2); c.op(LSET, lB);
		c.op(LGET, lB); c.op(EQZ);
		abrir(SI);
		if (conSigno) { c.i32(1); c.i32(-1); c.op(LGET, lA); c.i32(0); c.op(LT_S); }
		else { c.i32(0xFFFF); c.i32(-1); c.op(LGET, lA); c.i32(0xFFFF); c.op(LE_U); }
		c.op(SELECT); c.op(LSET, loc[R_LO]);
		c.op(LGET, lA); c.op(LSET, loc[R_HI]);
		c.op(SINO);
		if (conSigno)
		{
			c.op(LGET, lA); c.i32(0x80000000); c.op(EQ); c.op(LGET, lB); c.i32(-1); c.op(EQ); c.op(AND);
			abrir(SI);
			c.i32(0x80000000); c.op(LSET, loc[R_LO]); c.i32(0); c.op(LSET, loc[R_HI]);
			c.op(SINO);
		}
		c.op(LGET, lA); c.op(LGET, lB); c.op(conSigno ? DIV_S : DIV_U); c.op(LSET, loc[R_LO]);
		c.op(LGET, lA); c.op(LGET, lB); c.op(conSigno ? REM_S : REM_U); c.op(LSET, loc[R_HI]);
		if (conSigno) cerrar();
		cerrar();
	}
	// Deja en la pila 1 o 0
	void comparacionVfpu(int op, int a, int b)
	{
		switch (op)
		{
		case VC_EQ: gf(a); gf(b); c.op(FEQ); break;
		case VC_NE: gf(a); gf(b); c.op(FNE); break;
		case VC_LT: gf(a); gf(b); c.op(FLT); break;
		case VC_LE: gf(a); gf(b); c.op(FLE); break;
		case VC_GT: gf(a); gf(b); c.op(FGT); break;
		case VC_GE: gf(a); gf(b); c.op(FGE); break;
		case VC_EZ: gf(a); c.f32(0); c.op(FEQ); break;
		case VC_NZ: gf(a); c.f32(0); c.op(FNE); break;
		case VC_EN: case VC_NN: gf(a); gf(a); c.op(op == VC_EN ? FNE : FEQ); break;
		case VC_EI: case VC_NI: gfi(a); c.i32(0x7FFFFFFF); c.op(AND); c.i32(0x7F800000); c.op(op == VC_EI ? EQ : NE); break;
		case VC_ES: case VC_NS: gfi(a); c.i32(0x7F800000); c.op(AND); c.i32(0x7F800000); c.op(op == VC_ES ? EQ : NE); break;
		case VC_TR: c.i32(1); break;
		default: c.i32(0); break;
		}
	}

	bool op(const Bloque& b, int i);
	void bloque(int i);
	Codigo funcion();
};

// Devuelve false si el bloque termina ahí
bool Traductor::op(const Bloque& b, int i)
{
	const IRInst& o = b.ops[i];
	switch (o.op)
	{
	case IROp::SetConst: ini(o.dest); c.i32(o.constant); fin(o.dest); break;
	case IROp::SetConstF: iniF(o.dest); c.f32(o.constant); finF(o.dest); break;
	case IROp::Mov: ini(o.dest); gi(o.src1); fin(o.dest); break;
	case IROp::Add: bin(o, ADD); break;
	case IROp::Sub: bin(o, SUB); break;
	case IROp::And: bin(o, AND); break;
	case IROp::Or: bin(o, OR); break;
	case IROp::Xor: bin(o, XOR); break;
	case IROp::AddConst: binC(o, o.src1, ADD, o.constant); break;
	case IROp::OptAddConst: binC(o, o.dest, ADD, o.constant); break;
	case IROp::SubConst: binC(o, o.src1, SUB, o.constant); break;
	case IROp::AndConst: binC(o, o.src1, AND, o.constant); break;
	case IROp::OptAndConst: binC(o, o.dest, AND, o.constant); break;
	case IROp::OrConst: binC(o, o.src1, OR, o.constant); break;
	case IROp::OptOrConst: binC(o, o.dest, OR, o.constant); break;
	case IROp::XorConst: binC(o, o.src1, XOR, o.constant); break;
	case IROp::Neg: ini(o.dest); c.i32(0); gi(o.src1); c.op(SUB); fin(o.dest); break;
	case IROp::Not: binC(o, o.src1, XOR, -1); break;
	case IROp::Ext8to32: ini(o.dest); gi(o.src1); c.op(EXT8); fin(o.dest); break;
	case IROp::Ext16to32: ini(o.dest); gi(o.src1); c.op(EXT16); fin(o.dest); break;
	case IROp::ReverseBits:
		gi(o.src1); c.op(LSET, lA);
		for (auto [m, s] : { std::pair<u32, u32>{ 0x55555555, 1 }, { 0x33333333, 2 }, { 0x0F0F0F0F, 4 }, { 0x00FF00FF, 8 } })
		{
			c.op(LGET, lA); c.i32(s); c.op(SHR_U); c.i32(m); c.op(AND);
			c.op(LGET, lA); c.i32(m); c.op(AND); c.i32(s); c.op(SHL); c.op(OR); c.op(LSET, lA);
		}
		ini(o.dest); c.op(LGET, lA); c.i32(16); c.op(ROTR); fin(o.dest);
		break;
	case IROp::Shl: bin(o, SHL); break;
	case IROp::Shr: bin(o, SHR_U); break;
	case IROp::Sar: bin(o, SHR_S); break;
	case IROp::Ror: bin(o, ROTR); break;
	case IROp::ShlImm: binC(o, o.src1, SHL, o.src2); break;
	case IROp::ShrImm: binC(o, o.src1, SHR_U, o.src2); break;
	case IROp::SarImm: binC(o, o.src1, SHR_S, o.src2); break;
	case IROp::RorImm: binC(o, o.src1, ROTR, o.src2); break;
	case IROp::Slt: bin(o, LT_S); break;
	case IROp::SltU: bin(o, LT_U); break;
	case IROp::SltConst: binC(o, o.src1, LT_S, o.constant); break;
	case IROp::SltUConst: binC(o, o.src1, LT_U, o.constant); break;
	case IROp::Clz: ini(o.dest); gi(o.src1); c.op(CLZ); fin(o.dest); break;
	case IROp::MovZ: ini(o.dest); gi(o.dest); gi(o.src2); gi(o.src1); c.op(SELECT); fin(o.dest); break;
	case IROp::MovNZ: ini(o.dest); gi(o.src2); gi(o.dest); gi(o.src1); c.op(SELECT); fin(o.dest); break;
	case IROp::Max: ini(o.dest); gi(o.src1); gi(o.src2); gi(o.src1); gi(o.src2); c.op(GT_S); c.op(SELECT); fin(o.dest); break;
	case IROp::Min: ini(o.dest); gi(o.src1); gi(o.src2); gi(o.src1); gi(o.src2); c.op(LT_S); c.op(SELECT); fin(o.dest); break;
	case IROp::BSwap16:
		ini(o.dest);
		gi(o.src1); c.i32(8); c.op(SHR_U); c.i32(0x00FF00FF); c.op(AND);
		gi(o.src1); c.i32(0x00FF00FF); c.op(AND); c.i32(8); c.op(SHL); c.op(OR);
		fin(o.dest);
		break;
	case IROp::BSwap32:
		ini(o.dest);
		gi(o.src1); c.i32(0x00FF00FF); c.op(AND); c.i32(8); c.op(ROTR);
		gi(o.src1); c.i32(24); c.op(ROTR); c.i32(0x00FF00FF); c.op(AND); c.op(OR);
		fin(o.dest);
		break;
	case IROp::MtLo: gi(o.src1); c.op(LSET, loc[R_LO]); break;
	case IROp::MtHi: gi(o.src1); c.op(LSET, loc[R_HI]); break;
	case IROp::MfLo: ini(o.dest); c.op(LGET, loc[R_LO]); fin(o.dest); break;
	case IROp::MfHi: ini(o.dest); c.op(LGET, loc[R_HI]); fin(o.dest); break;
	case IROp::Mult: producto(o, true, 0); break;
	case IROp::MultU: producto(o, false, 0); break;
	case IROp::Madd: producto(o, true, 1); break;
	case IROp::MaddU: producto(o, false, 1); break;
	case IROp::Msub: producto(o, true, -1); break;
	case IROp::MsubU: producto(o, false, -1); break;
	case IROp::Div: division(o, true); break;
	case IROp::DivU: division(o, false); break;

	// Memoria
	case IROp::Load8: ini(o.dest); dirMem(o); c.mem(L8U, 0, fijo(o)); fin(o.dest); break;
	case IROp::Load8Ext: ini(o.dest); dirMem(o); c.mem(L8S, 0, fijo(o)); fin(o.dest); break;
	case IROp::Load16: ini(o.dest); dirMem(o); c.mem(L16U, 1, fijo(o)); fin(o.dest); break;
	case IROp::Load16Ext: ini(o.dest); dirMem(o); c.mem(L16S, 1, fijo(o)); fin(o.dest); break;
	case IROp::Load32: ini(o.dest); dirMem(o); c.mem(L32, 2, fijo(o)); fin(o.dest); break;
	case IROp::LoadFloat: iniF(o.dest); dirMem(o); c.mem(LF32, 2, fijo(o)); finF(o.dest); break;
	case IROp::LoadVec4: dirMem(o); c.vmem(VLOAD, 2, fijo(o)); sv(o.dest); break;
	case IROp::Store8: dirMem(o); gi(o.src3); c.mem(E8, 0, fijo(o)); break;
	case IROp::Store16: dirMem(o); gi(o.src3); c.mem(E16, 1, fijo(o)); break;
	case IROp::Store32: dirMem(o); gi(o.src3); c.mem(E32, 2, fijo(o)); break;
	case IROp::StoreFloat: dirMem(o); gf(o.src3); c.mem(EF32, 2, fijo(o)); break;
	case IROp::StoreVec4: dirMem(o); gv(o.dest); c.vmem(VSTORE, 2, fijo(o)); break;
	case IROp::Load32Left: case IROp::Load32Right: case IROp::Store32Left: case IROp::Store32Right:
	{
		dirMem(o, true); c.op(LTEE, lA); c.i32(3); c.op(AND); c.i32(3); c.op(SHL); c.op(LSET, lB);	// lB: desplazamiento
		c.op(LGET, lA); c.i32(~3); c.op(AND); c.op(LSET, lA);
		const bool carga = o.op == IROp::Load32Left || o.op == IROp::Load32Right, izq = o.op == IROp::Load32Left || o.op == IROp::Store32Left;
		if (carga) ini(o.dest); else c.op(LGET, lA);
		auto mem = [&] { c.op(LGET, lA); c.mem(L32, 2, 0); };
		auto inverso = [&] { c.i32(24); c.op(LGET, lB); c.op(SUB); };
		if (o.op == IROp::Load32Left)
		{
			gi(o.dest); c.i32(0x00FFFFFF); c.op(LGET, lB); c.op(SHR_U); c.op(AND);
			mem(); inverso(); c.op(SHL); c.op(OR);
		}
		else if (o.op == IROp::Load32Right)
		{
			gi(o.dest); c.i32(0xFFFFFF00); inverso(); c.op(SHL); c.op(AND);
			mem(); c.op(LGET, lB); c.op(SHR_U); c.op(OR);
		}
		else if (izq)
		{
			gi(o.src3); inverso(); c.op(SHR_U);
			mem(); c.i32(0xFFFFFF00); c.op(LGET, lB); c.op(SHL); c.op(AND); c.op(OR);
		}
		else
		{
			gi(o.src3); c.op(LGET, lB); c.op(SHL);
			mem(); c.i32(0x00FFFFFF); inverso(); c.op(SHR_U); c.op(AND); c.op(OR);
		}
		if (carga) fin(o.dest); else c.mem(E32, 2, 0);
		break;
	}
	case IROp::Load32Linked:
		if (o.dest) { ini(o.dest); dirMem(o); c.mem(L32, 2, fijo(o)); fin(o.dest); }
		c.i32(Codigo::alta(dir(R_LL))); c.i32(1); c.mem(E32, 2, Codigo::baja(dir(R_LL)));
		break;
	case IROp::Store32Conditional:
		c.i32(0); c.mem(L32, 2, dir(R_LL)); c.op(LTEE, lC);
		abrir(SI); dirMem(o); gi(o.src3); c.mem(E32, 2, fijo(o)); cerrar();
		if (o.dest) { ini(o.dest); c.op(LGET, lC); c.i32(0); c.op(NE); fin(o.dest); }
		break;

	// Decimales
	case IROp::FAdd: fbin(o, FADD); break;
	case IROp::FSub: fbin(o, FSUB); break;
	case IROp::FDiv: fbin(o, FDIV); break;
	case IROp::FMul:
		if (nanPositivo) { fbin(o, FMUL); break; }
		iniF(o.dest);
		gf(o.src1); gf(o.src2); c.op(FMUL); c.op(LTEE, lF); c.f32(0x7FC00000);
		c.op(LGET, lF); c.op(LGET, lF); c.op(FEQ); gf(o.src1); gf(o.src1); c.op(FNE); c.op(OR); gf(o.src2); gf(o.src2); c.op(FNE); c.op(OR);
		c.op(SELECT);
		finF(o.dest);
		break;
	case IROp::FMin: case IROp::FMax:
		gfi(o.src1); c.op(LSET, lA); gfi(o.src2); c.op(LSET, lB);
		iniF(o.dest);
		c.op(LGET, lA); c.op(LGET, lB);
		claveMinMax(lA); claveMinMax(lB); c.op(o.op == IROp::FMin ? LT_S : GT_S); c.op(SELECT);
		finFi(o.dest);
		break;
	case IROp::FMov: iniF(o.dest); gf(o.src1); finF(o.dest); break;
	case IROp::FAbs: funo(o, FABS); break;
	case IROp::FNeg: funo(o, FNEG); break;
	case IROp::FSqrt:
		gf(o.src1); c.op(LSET, lF);
		iniF(o.dest); c.f32(0x7FC00000); c.op(LGET, lF); c.op(FSQRT); c.op(LGET, lF); c.f32(0); c.op(FLT); c.op(SELECT); finF(o.dest);
		break;
	case IROp::FSat0_1: case IROp::FSatMinus1_1:
	{
		const u32 menor = o.op == IROp::FSat0_1 ? 0 : 0xBF800000;
		gf(o.src1); c.op(LSET, lF);
		iniF(o.dest);
		c.f32(0x3F800000);
		c.f32(menor); c.op(LGET, lF); c.op(LGET, lF); c.f32(menor); c.op(FLE); c.op(SELECT);
		c.op(LGET, lF); c.f32(0x3F800000); c.op(FGE); c.op(SELECT);
		finF(o.dest);
		break;
	}
	case IROp::FSign:
		gfi(o.src1); c.op(LSET, lA);
		iniF(o.dest);
		c.i32(0); c.op(LGET, lA); c.i32(0x80000000); c.op(AND); c.i32(0x3F800000); c.op(OR);
		c.op(LGET, lA); c.i32(0x7F800000); c.op(AND); c.op(EQZ); c.op(SELECT);
		finFi(o.dest);
		break;
	case IROp::FRound: iniF(o.dest); gf(o.src1); c.op(FNEAR); aEntero(); finFi(o.dest); break;
	case IROp::FTrunc: iniF(o.dest); gf(o.src1); c.op(FTRUNC); aEntero(); finFi(o.dest); break;
	case IROp::FCeil: iniF(o.dest); gf(o.src1); c.op(FCEIL); aEntero(); finFi(o.dest); break;
	case IROp::FFloor: iniF(o.dest); gf(o.src1); c.op(FFLOOR); aEntero(); finFi(o.dest); break;
	case IROp::FCvtSW: iniF(o.dest); gfi(o.src1); c.op(F_DE_S); finF(o.dest); break;
	case IROp::FCvtWS:
		iniF(o.dest);
		gfi(o.src1); c.op(LSET, lA);
		c.i32(0); c.mem(L32, 2, dir(R_FCR31)); c.i32(3); c.op(AND); c.op(LTEE, lB);
		abrir(SI, F32);
		c.op(LGET, lA); c.op(F_DE_I); c.op(LGET, lB); c.op(CALL, H_REDONDEAR);
		c.op(SINO);
		c.op(LGET, lA); c.op(F_DE_I); c.op(FNEAR);
		cerrar();
		aEntero();
		finFi(o.dest);
		break;
	case IROp::FCvtScaledSW:
	{
		const float k = 1.0f / (1UL << (o.src2 & 0x1F));
		u32 kb; memcpy(&kb, &k, 4);
		iniF(o.dest); gfi(o.src1); c.op(F_DE_S); c.f32(kb); c.op(FMUL); finF(o.dest);
		break;
	}
	case IROp::FCvtScaledWS:
	{
		const float k = (float)(1UL << (o.src2 & 0x1F));
		u32 kb; memcpy(&kb, &k, 4);
		static const u8 redondeo[4] = { FNEAR, FTRUNC, FCEIL, FFLOOR };
		iniF(o.dest); gf(o.src1); c.f32(kb); c.op(FMUL); c.op(redondeo[o.src2 >> 6]); aEntero(); finFi(o.dest);
		break;
	}
	case IROp::FMovFromGPR: iniF(o.dest); gi(o.src1); finFi(o.dest); break;
	case IROp::OptFCvtSWFromGPR: iniF(o.dest); gi(o.src1); c.op(F_DE_S); finF(o.dest); break;
	case IROp::FMovToGPR: ini(o.dest); gfi(o.src1); fin(o.dest); break;
	case IROp::OptFMovToGPRShr8: ini(o.dest); gfi(o.src1); c.i32(8); c.op(SHR_U); fin(o.dest); break;
	case IROp::FCmp:
		switch (o.dest)
		{
		case IRFpCompareMode::False: c.i32(0); break;
		case IRFpCompareMode::EitherUnordered: gf(o.src1); gf(o.src1); c.op(FNE); gf(o.src2); gf(o.src2); c.op(FNE); c.op(OR); break;
		case IRFpCompareMode::EqualOrdered: gf(o.src1); gf(o.src2); c.op(FEQ); break;
		case IRFpCompareMode::EqualUnordered: gf(o.src1); gf(o.src2); c.op(FEQ); gf(o.src1); gf(o.src1); c.op(FNE); c.op(OR); gf(o.src2); gf(o.src2); c.op(FNE); c.op(OR); break;
		case IRFpCompareMode::LessOrdered: gf(o.src1); gf(o.src2); c.op(FLT); break;
		case IRFpCompareMode::LessUnordered: gf(o.src1); gf(o.src2); c.op(FGE); c.op(EQZ); break;
		case IRFpCompareMode::LessEqualOrdered: gf(o.src1); gf(o.src2); c.op(FLE); break;
		default: gf(o.src1); gf(o.src2); c.op(FGT); c.op(EQZ); break;
		}
		c.op(LSET, loc[R_FPCOND]);
		break;
	case IROp::FpCondFromReg: gi(o.src1); c.op(LSET, loc[R_FPCOND]); break;
	case IROp::FpCondToReg: ini(o.dest); c.op(LGET, loc[R_FPCOND]); fin(o.dest); break;
	case IROp::FpCtrlFromReg:
		c.i32(Codigo::alta(dir(R_FCR31))); gi(o.src1); c.i32(0x0181FFFF); c.op(AND); c.op(LTEE, lA); c.mem(E32, 2, Codigo::baja(dir(R_FCR31)));
		c.op(LGET, lA); c.i32(23); c.op(SHR_U); c.i32(1); c.op(AND); c.op(LSET, loc[R_FPCOND]);
		break;
	case IROp::FpCtrlToReg:
		c.i32(0); c.mem(L32, 2, dir(R_FCR31)); c.i32(~(1 << 23)); c.op(AND); c.op(LGET, loc[R_FPCOND]); c.i32(1); c.op(AND); c.i32(23); c.op(SHL); c.op(OR); c.op(LSET, lA);
		c.i32(Codigo::alta(dir(R_FCR31))); c.op(LGET, lA); c.mem(E32, 2, Codigo::baja(dir(R_FCR31)));
		ini(o.dest); c.op(LGET, lA); fin(o.dest);
		break;
	case IROp::VfpuCtrlToReg: ini(o.dest); gi(R_CTRL + o.src1); fin(o.dest); break;
	case IROp::SetCtrlVFPU: ini(R_CTRL + o.dest); c.i32(o.constant); fin(R_CTRL + o.dest); break;
	case IROp::SetCtrlVFPUReg: ini(R_CTRL + o.dest); gi(o.src1); fin(R_CTRL + o.dest); break;
	case IROp::SetCtrlVFPUFReg: ini(R_CTRL + o.dest); gfi(o.src1); fin(R_CTRL + o.dest); break;

	case IROp::FCmovVfpuCC:
		// Se copia si el bit de la condición es el que pide
		iniF(o.dest);
		if (o.src2 >> 7) { gf(o.src1); gf(o.dest); } else { gf(o.dest); gf(o.src1); }
		c.op(LGET, loc[R_CC]); c.i32(1 << (o.src2 & 0xF)); c.op(AND); c.op(SELECT);
		finF(o.dest);
		break;
	case IROp::FCmpVfpuBit:
	{
		const int bit = o.dest >> 4;
		c.op(LGET, loc[R_CC]); c.i32(~(1u << bit)); c.op(AND);
		comparacionVfpu(o.dest & 0xF, o.src1, o.src2);
		c.i32(bit); c.op(SHL); c.op(OR); c.op(LSET, loc[R_CC]);
		break;
	}
	case IROp::FCmpVfpuAggregate:
		c.op(LGET, loc[R_CC]); c.i32(~0x30); c.op(AND);
		c.op(LGET, loc[R_CC]); c.i32(o.dest); c.op(AND); c.op(LTEE, lA); c.i32(0); c.op(NE); c.i32(4); c.op(SHL); c.op(OR);
		c.op(LGET, lA); c.i32(o.dest); c.op(EQ); c.i32(5); c.op(SHL); c.op(OR);
		c.op(LSET, loc[R_CC]);
		break;
	case IROp::Vec4CmpVfpu:
	{
		u32 k = FVGE;
		switch (o.dest) { case VC_EQ: k = FVEQ; break; case VC_NE: k = FVNE; break; case VC_LT: k = FVLT; break; case VC_LE: k = FVLE; break; case VC_GT: k = FVGT; break; }
		gv(o.src1); gv(o.src2); c.simd(k); c.simd(VMASCARA); c.op(LSET, lA);
		c.op(LGET, loc[R_CC]); c.i32(~0x3F); c.op(AND); c.op(LGET, lA); c.op(OR);
		c.op(LGET, lA); c.i32(0); c.op(NE); c.i32(4); c.op(SHL); c.op(OR);
		c.op(LGET, lA); c.i32(0xF); c.op(EQ); c.i32(5); c.op(SHL); c.op(OR);
		c.op(LSET, loc[R_CC]);
		break;
	}

	// Vectores
	case IROp::Vec4Init:
	{
		static const u32 U = 0x3F800000, M = 0xBF800000;
		static const u32 v[7][4] = { { 0, 0, 0, 0 }, { U, U, U, U }, { M, M, M, M }, { U, 0, 0, 0 }, { 0, U, 0, 0 }, { 0, 0, U, 0 }, { 0, 0, 0, U } };
		c.vconst(v[o.src1][0], v[o.src1][1], v[o.src1][2], v[o.src1][3]); sv(o.dest);
		break;
	}
	case IROp::Vec4Shuffle:
		gv(o.src1); gv(o.src1);
		baraja({ (u8)(o.src2 & 3), (u8)(o.src2 >> 2 & 3), (u8)(o.src2 >> 4 & 3), (u8)(o.src2 >> 6) });
		sv(o.dest);
		break;
	case IROp::Vec4Blend:
		gv(o.src1); gv(o.src2);
		baraja({ (u8)(o.constant & 1 ? 4 : 0), (u8)(o.constant & 2 ? 5 : 1), (u8)(o.constant & 4 ? 6 : 2), (u8)(o.constant & 8 ? 7 : 3) });
		sv(o.dest);
		break;
	case IROp::Vec4Mov: gv(o.src1); sv(o.dest); break;
	case IROp::Vec4Add: vbin(o, FVADD); break;
	case IROp::Vec4Sub: vbin(o, FVSUB); break;
	case IROp::Vec4Mul: vbin(o, FVMUL); break;
	case IROp::Vec4Div: vbin(o, FVDIV); break;
	case IROp::Vec4Scale: gv(o.src1); gf(o.src2); c.simd(FSPLAT); c.simd(FVMUL); sv(o.dest); break;
	case IROp::Vec4Neg: gv(o.src1); c.simd(FVNEG); sv(o.dest); break;
	case IROp::Vec4Abs: gv(o.src1); c.simd(FVABS); sv(o.dest); break;
	case IROp::Vec4Min: case IROp::Vec4Max:
		gv(o.src1); c.op(LSET, lV); gv(o.src2); c.op(LSET, lW);
		c.op(LGET, lV); c.op(LGET, lW);
		if (o.op == IROp::Vec4Min) { claveMinMaxV(lV); claveMinMaxV(lW); } else { claveMinMaxV(lW); claveMinMaxV(lV); }
		c.simd(ILT); c.simd(VELIGE); sv(o.dest);
		break;
	case IROp::Vec4Slt: gv(o.src1); gv(o.src2); c.simd(FVLT); c.vconst(0x3F800000); c.simd(VAND); sv(o.dest); break;
	case IROp::Vec4Sge: gv(o.src1); gv(o.src2); c.simd(FVGE); c.vconst(0x3F800000); c.simd(VAND); sv(o.dest); break;
	case IROp::Vec4CvtScaledSW:
	{
		const float k = 1.0f / (1UL << (o.src2 & 0x1F));
		u32 kb; memcpy(&kb, &k, 4);
		gv(o.src1); c.simd(FVCONV); c.vconst(kb); c.simd(FVMUL); sv(o.dest);
		break;
	}
	case IROp::Vec2Unpack16To31: case IROp::Vec2Unpack16To32:
		gfi(o.src1); c.op(LSET, lA);
		for (int k = 0; k < 2; k++)
		{
			iniF(o.dest + k); c.op(LGET, lA);
			if (k) { c.i32(0xFFFF0000); c.op(AND); } else { c.i32(16); c.op(SHL); }
			if (o.op == IROp::Vec2Unpack16To31) { c.i32(1); c.op(SHR_U); }
			finFi(o.dest + k);
		}
		break;
	case IROp::Vec4Unpack8To32:
		// Cada byte, al más alto de su palabra
		gfi(o.src1); c.simd(VSPLAT); c.vconst(0);
		c.simd(VBARAJA); for (int k = 0; k < 4; k++) { c.op(16); c.op(16); c.op(16); c.op(k); }
		sv(o.dest);
		break;
	case IROp::Vec4DuplicateUpperBitsAndShift1:
		gv(o.src1); c.op(LTEE, lV); c.op(LGET, lV); c.i32(8); c.simd(VSHR_U); c.simd(VOR); c.op(LTEE, lV);
		c.op(LGET, lV); c.i32(16); c.simd(VSHR_U); c.simd(VOR); c.i32(1); c.simd(VSHR_U);
		sv(o.dest);
		break;
	case IROp::Vec4Pack32To8: case IROp::Vec4Pack31To8:
		iniF(o.dest);
		gv(o.src1);
		if (o.op == IROp::Vec4Pack31To8) { c.vconst(0); c.simd(VMAX_S); c.i32(1); c.simd(VSHL); }
		c.op(LTEE, lV); c.op(LGET, lV);
		c.simd(VBARAJA); for (int k = 0; k < 16; k++) c.op((k & 3) * 4 + 3);
		c.simd(IEXTRAE, 0);
		finFi(o.dest);
		break;
	case IROp::Vec2Pack32To16:
		iniF(o.dest);
		gfi(o.src1); c.i32(16); c.op(SHR_U); gfi(o.src1 + 1); c.i32(0xFFFF0000); c.op(AND); c.op(OR);
		finFi(o.dest);
		break;
	case IROp::Vec2Pack31To16:
		gfi(o.src1); c.op(LSET, lA); gfi(o.src1 + 1); c.op(LSET, lB);
		iniF(o.dest);
		c.i32(0); c.op(LGET, lA); c.op(LGET, lA); c.i32(0); c.op(LT_S); c.op(SELECT); c.i32(15); c.op(SHR_U); c.i32(0xFFFF); c.op(AND);
		c.i32(0); c.op(LGET, lB); c.op(LGET, lB); c.i32(0); c.op(LT_S); c.op(SELECT); c.i32(1); c.op(SHL); c.i32(0xFFFF0000); c.op(AND);
		c.op(OR);
		finFi(o.dest);
		break;
	case IROp::Vec4VfpuDot:
		c.i32(Codigo::alta((u32)(uintptr_t)tmp)); gv(o.src1); c.vmem(VSTORE, 4, Codigo::baja((u32)(uintptr_t)tmp)); c.i32(Codigo::alta((u32)(uintptr_t)tmp + 16)); gv(o.src2); c.vmem(VSTORE, 4, Codigo::baja((u32)(uintptr_t)tmp + 16));
		iniF(o.dest); c.i32(0); c.op(CALL, H_PUNTO); finF(o.dest);
		break;
	case IROp::Vec4VfpuMultiDot:
		for (int k = 0; k < 4; k++) { c.i32(Codigo::alta((u32)(uintptr_t)tmp + 16 * k)); gv(o.src1 + 4 * k); c.vmem(VSTORE, 4, Codigo::baja((u32)(uintptr_t)tmp + 16 * k)); }
		c.i32(Codigo::alta((u32)(uintptr_t)tmp + 64)); gv(o.src2); c.vmem(VSTORE, 4, Codigo::baja((u32)(uintptr_t)tmp + 64));
		c.i32(o.constant); c.op(CALL, H_MULTIPUNTO);
		c.i32(0); c.vmem(VLOAD, 4, (u32)(uintptr_t)tmp + 80); sv(o.dest);
		break;
	case IROp::Vec4VfpuCross:
		c.i32(Codigo::alta((u32)(uintptr_t)tmp)); gv(o.src1); c.vmem(VSTORE, 4, Codigo::baja((u32)(uintptr_t)tmp)); c.i32(Codigo::alta((u32)(uintptr_t)tmp + 16)); gv(o.src2); c.vmem(VSTORE, 4, Codigo::baja((u32)(uintptr_t)tmp + 16));
		c.i32(0); c.op(CALL, H_CRUZ);
		c.i32(0); c.vmem(VLOAD, 4, (u32)(uintptr_t)tmp + 32); sv(o.dest);
		break;

	case IROp::FSin: fayuda(o, H_SIN); break;
	case IROp::FCos: fayuda(o, H_COS); break;
	case IROp::FRSqrt: fayuda(o, H_RSQRT); break;
	case IROp::FRecip: fayuda(o, H_RCP); break;
	case IROp::FAsin: fayuda(o, H_ASIN); break;
	case IROp::FVSqrt: fayuda(o, H_VSQRT); break;
	case IROp::FExp2: fayuda(o, H_EXP2); break;
	case IROp::FLog2: fayuda(o, H_LOG2); break;
	case IROp::FSinCos:
		gf(o.src1); c.op(CALL, H_SINCOS); c.op(LSET, lL);
		iniF(o.dest); c.op(LGET, lL); c.op(WRAP); finFi(o.dest);
		iniF(o.dest + 1); c.op(LGET, lL); c.i64(32); c.op(0x88); c.op(WRAP); finFi(o.dest + 1);
		break;
	case IROp::FFloatToHalf2: iniF(o.dest); gfi(o.src1); gfi(o.src2); c.op(CALL, H_F2H); finFi(o.dest); break;
	case IROp::FHalfToFloat: iniF(o.dest); gfi(o.src1); if (o.src2) { c.i32(16); c.op(SHR_U); } else { c.i32(0xFFFF); c.op(AND); } c.op(CALL, H_H2F); finFi(o.dest); break;

	// Sistema
	case IROp::Downcount: c.op(LGET, lCiclos); c.i32(o.constant); c.op(SUB); c.op(LSET, lCiclos); break;
	case IROp::SetPC: c.i32(Codigo::alta((u32)(uintptr_t)&mips->pc)); gi(o.src1); c.mem(E32, 2, Codigo::baja((u32)(uintptr_t)&mips->pc)); pcPuesto = true; break;
	case IROp::SetPCConst: fijarPc(o.constant); pcPuesto = true; break;
	case IROp::Syscall:
	{
		llamarFuera(b);
		c.i32(o.constant); c.op(CALL, H_LLAMADA);
		// Lo normal: después solo queda descontar sus ciclos y seguir donde diga el sistema
		u32 ciclos = 0;
		for (int k = i + 1; k < b.n; k++)
		{
			const IROp sig = b.ops[k].op;
			if (sig == IROp::Downcount) ciclos += b.ops[k].constant;
			else if (sig == IROp::ExitToPC)
			{
				if (ciclos)
				{
					c.i32(Codigo::alta((u32)(uintptr_t)&mips->downcount)); c.i32(0); c.mem(L32, 2, (u32)(uintptr_t)&mips->downcount); c.i32(ciclos); c.op(SUB); c.mem(E32, 2, Codigo::baja((u32)(uintptr_t)&mips->downcount));
				}
				c.op(VUELVE);
				return false;
			}
			else if (sig != IROp::ApplyRoundingMode && sig != IROp::RestoreRoundingMode)
				break;
		}
		recargar(c);
		barrera = true;
		break;
	}
	case IROp::Interpret:
		llamarFuera(b);
		c.i32(o.constant); c.op(CALL, H_INTERPRETAR);
		recargar(c);
		barrera = true;
		break;
	case IROp::CallReplacement:
		llamarFuera(b);
		c.i32(o.constant); c.op(CALL, H_SUSTITUIDA); c.op(LSET, lA);
		recargar(c);
		ini(o.dest); c.op(LGET, lA); fin(o.dest);
		barrera = true;
		break;
	case IROp::ApplyRoundingMode: case IROp::RestoreRoundingMode: case IROp::UpdateRoundingMode:
	case IROp::ValidateAddress8: case IROp::ValidateAddress16: case IROp::ValidateAddress32: case IROp::ValidateAddress128:
		break;

	// Saltos
	case IROp::ExitToConst: irA(o.constant); return false;
	case IROp::ExitToReg: irAReg(o.src1); return false;
	case IROp::ExitToPC: br(0); return false;
	case IROp::ExitToConstIfEq: case IROp::OptExitToConstIfEqElse: gi(o.src1); gi(o.src2); c.op(EQ); condicional(o.constant); break;
	case IROp::ExitToConstIfNeq: case IROp::OptExitToConstIfNeqElse: gi(o.src1); gi(o.src2); c.op(NE); condicional(o.constant); break;
	case IROp::ExitToConstIfGtZ: case IROp::OptExitToConstIfGtZElse: gi(o.src1); c.i32(0); c.op(GT_S); condicional(o.constant); break;
	case IROp::ExitToConstIfGeZ: case IROp::OptExitToConstIfGeZElse: gi(o.src1); c.i32(0); c.op(GE_S); condicional(o.constant); break;
	case IROp::ExitToConstIfLtZ: case IROp::OptExitToConstIfLtZElse: gi(o.src1); c.i32(0); c.op(LT_S); condicional(o.constant); break;
	case IROp::ExitToConstIfLeZ: case IROp::OptExitToConstIfLeZElse: gi(o.src1); c.i32(0); c.op(LE_S); condicional(o.constant); break;
	case IROp::ExitToConstIfFpTrue: c.op(LGET, loc[R_FPCOND]); condicional(o.constant); break;
	case IROp::ExitToConstIfFpFalse: c.op(LGET, loc[R_FPCOND]); c.op(EQZ); condicional(o.constant); break;
	default:
		_assert_msg_(false, "IR sin traducir: %s", GetIRMeta(o.op)->name);
	}
	return true;
}

void Traductor::bloque(int i)
{
	const Bloque& b = bloques[i];
	actual = i;
	barrera = pcPuesto = false;
	bucle = -1;
	const int fuera = hondo;
	bool propio = false;
	for (int k = 0; k < b.n; k++)
		if ((GetIRMeta(b.ops[k].op)->flags & IRFLAG_EXIT) && GetIRMeta(b.ops[k].op)->types[0] == 'C' && b.ops[k].constant == b.pc)
			propio = true;
	if (propio) { bucle = hondo; abrir(BUCLE); }

	// ¿Se ha acabado el tramo?
	c.op(LGET, lCiclos); c.i32(0); c.op(LT_S);
	abrir(SI);
	fijarPc(b.pc); br(0);
	cerrar();
	if (b.ciclos) { c.op(LGET, lCiclos); c.i32(b.ciclos); c.op(SUB); c.op(LSET, lCiclos); }
	bool sigue = true;
	for (int k = 0; k < b.n && sigue; k++)
		sigue = op(b, k);
	if (sigue) { fijarPc(0); br(0); }	// un bloque sin salida: el intérprete también acabaría en 0
	if (propio) cerrar();
	c.op(UNREACH);
	_assert_(hondo == fuera);
}

Codigo Traductor::funcion()
{
	anotar();
	lCiclos = local(I32); lA = local(I32); lB = local(I32); lC = local(I32); lPc = local(I32);
	lL = local(I64); lF = local(F32); lV = local(V128); lW = local(V128);
	const int n = bloques.size();
	hondo = 0;
	abrir(BLOQUE);					// 0: salida
	etqBucle = hondo; abrir(BUCLE);	// 1: bucle principal
	etqBloque0 = hondo + n - 1;
	for (int i = 0; i < n; i++) abrir(BLOQUE);	// el último abierto es el del bloque 0
	if (n > 1)
	{
		c.op(LGET, 0); c.op(BRTABLE); c.u(n - 1);
		for (int i = 0; i < n; i++) c.u(i);
	}
	else
		br(etqBloque0);
	for (int i = 0; i < n; i++)
	{
		cerrar();
		bloque(i);
	}
	cerrar();
	c.op(UNREACH);
	cerrar();
	_assert_(hondo == 0);

	Codigo f;
	// Los locales, juntando los seguidos del mismo tipo
	Codigo l;
	int grupos = 0;
	for (size_t i = 0; i < locales.size();)
	{
		size_t j = i;
		while (j < locales.size() && locales[j] == locales[i]) j++;
		l.u(j - i); l.op(locales[i]); grupos++;
		i = j;
	}
	f.u(grupos);
	f.b.insert(f.b.end(), l.b.begin(), l.b.end());
	recargar(f);
	f.b.insert(f.b.end(), c.b.begin(), c.b.end());
	guardar(f);
	f.op(FIN);
	return f;
}

// ---- Módulo con varias regiones ----

std::vector<u32> casillasLibres;

void seccion(Codigo& m, u8 id, const Codigo& c) { m.op(id); m.bloque(c); }

u32 nuevaCasilla()
{
	if (casillasLibres.empty())
	{
		static u32 siguiente = 0;
		if (siguiente == 0)
			siguiente = puchiTamTabla();
		for (u32 i = 0; i < 256; i++)
			casillasLibres.push_back(siguiente + 255 - i);
		siguiente += 256;
	}
	const u32 c = casillasLibres.back();
	casillasLibres.pop_back();
	return c;
}

bool instanciar(const std::vector<Codigo>& cuerpos, const std::vector<u32>& casillas)
{
	Codigo m;
	static const u8 cabecera[8] = { 0, 'a', 's', 'm', 1, 0, 0, 0 };
	m.b.assign(cabecera, cabecera + 8);
	Codigo s;
	s.u(7);
	auto tipo = [&](std::initializer_list<u8> e, std::initializer_list<u8> r) { s.op(0x60); s.u(e.size()); for (u8 x : e) s.op(x); s.u(r.size()); for (u8 x : r) s.op(x); };
	tipo({ I32 }, {}); tipo({ I32 }, { I32 }); tipo({ F32 }, { F32 }); tipo({ F32, I32 }, { F32 }); tipo({ F32 }, { I64 }); tipo({ I32 }, { F32 }); tipo({ I32, I32 }, { I32 });
	seccion(m, 1, s);
	s = {};
	s.u(H_TOTAL + 2);
	auto nombre = [&](const std::string& n) { s.u(1); s.op('e'); s.u(n.size()); for (char x : n) s.op(x); };
	for (int i = 0; i < H_TOTAL; i++) { nombre("f" + std::to_string(i)); s.op(0); s.u(tipoAyuda[i]); }
	nombre("m"); s.op(2); s.op(0); s.u(0);
	nombre("t"); s.op(1); s.op(0x70); s.op(0); s.u(0);
	seccion(m, 2, s);
	s = {};
	s.u(cuerpos.size());
	for (size_t i = 0; i < cuerpos.size(); i++) s.u(0);
	seccion(m, 3, s);
	s = {};
	s.u(cuerpos.size());
	u32 mayor = 0;
	for (size_t i = 0; i < cuerpos.size(); i++)
	{
		s.u(0); s.i32(casillas[i]); s.op(FIN); s.u(1); s.u(H_TOTAL + i);
		mayor = std::max(mayor, casillas[i]);
	}
	seccion(m, 9, s);
	s = {};
	s.u(cuerpos.size());
	for (const Codigo& f : cuerpos) s.bloque(f);
	seccion(m, 10, s);

	static const u32 ayudas[H_TOTAL] = {
		(u32)(uintptr_t)&hInterpretar, (u32)(uintptr_t)&hLlamada, (u32)(uintptr_t)&hSustituida, (u32)(uintptr_t)&hSin, (u32)(uintptr_t)&hCos, (u32)(uintptr_t)&hRSqrt,
		(u32)(uintptr_t)&hRcp, (u32)(uintptr_t)&hAsin, (u32)(uintptr_t)&hVSqrt, (u32)(uintptr_t)&hExp2, (u32)(uintptr_t)&hLog2, (u32)(uintptr_t)&hSinCos,
		(u32)(uintptr_t)&hRedondear, (u32)(uintptr_t)&hF2H, (u32)(uintptr_t)&hH2F, (u32)(uintptr_t)&hPunto, (u32)(uintptr_t)&hMultiPunto, (u32)(uintptr_t)&hCruz,
	};
	const bool bien = puchiInstanciar(m.b.data(), m.b.size(), ayudas, H_TOTAL, mayor + 1);
	puchiMedidas.modulos++;
	puchiMedidas.kb += m.b.size() / 1024;
	return bien;
}
}

void puchiCaliente(const IRInst *inst, const IRInst *deLaArena)
{
	if (deLaArena)
		calientes.push_back(inst - deLaArena);
}

// ---- El procesador ----

IRWasmJit::IRWasmJit(MIPSState *mipsState) : IRInterpreterJit(mipsState)
{
	volatile float cero = 0.0f, infinito = INFINITY;
	const float nan = cero * infinito;
	u32 b;
	memcpy(&b, &nan, 4);
	nanPositivo = b == 0x7FC00000;
	calientes.clear();
	forzar = 0;
}

IRWasmJit::~IRWasmJit()
{
	quitarTodas();
}

IRJit::CompileResult IRWasmJit::CompileTargetBlock(int num, const std::vector<IRInst> &instructions)
{
	const CompileResult r = IRInterpreterJit::CompileTargetBlock(num, instructions);
	if (r != CompileResult::OK)
		return r;
	arena = (u32)(uintptr_t)arena_.data();
	const u32 entrada = blocks_.GetBlock(num)->GetEntry();
	IRInst& i = arena_[entrada];
	if ((int)ciclos_.size() <= num)
		ciclos_.resize(num + 1, NO_TRADUCIR);
	ciclos_[num] = NO_TRADUCIR;
	if (puchiAjustes[0] && i.op == IROp::Downcount && i.constant < NO_TRADUCIR && Traductor::sabe(&i + 1, instructions.size() - 1))
	{
		ciclos_[num] = i.constant;
		contar(num);
	}
	return r;
}

// La primera instrucción del bloque vuelve a contar las veces que se pasa por él
void IRWasmJit::contar(int num)
{
	const JitBlock *b = blocks_.GetBlock(num);
	u32 veces = puchiAjustes[1];
	const auto it = tiradas_.find(b->GetOriginalStart());
	if (it != tiradas_.end())
		veces = std::min<u32>(veces << std::min<u32>(it->second, 10), 0xFFFF);
	arena_[b->GetEntry()] = IRInst{ IROp::PuchiCuenta, { 0 }, 0, 0, ciclos_[num] | std::max(1u, veces) << 16 };
}

void IRWasmJit::quitar(Region *r, bool restaurar)
{
	if (restaurar)
		for (int num : r->propios)
			if (blocks_.IsValidBlock(num))
				contar(num);
	for (int num : r->bloques)
	{
		auto it = porBloque_.find(num);
		if (it == porBloque_.end())
			continue;
		auto& v = it->second;
		v.erase(std::remove(v.begin(), v.end(), r), v.end());
		if (v.empty())
			porBloque_.erase(it);
	}
	regiones_.erase(r);
	muertas_.push_back(r);
	puchiMedidas.vivas--;
	if (dentro_)
		forzar = 1;
}

void IRWasmJit::enterrar()
{
	if (muertas_.empty() || dentro_)
		return;
	std::vector<u32> cs;
	for (Region *r : muertas_)
	{
		cs.push_back(r->casilla);
		casillasLibres.push_back(r->casilla);
		delete r;
	}
	puchiQuitarFunciones(cs.data(), cs.size());
	muertas_.clear();
}

void IRWasmJit::quitarTodas()
{
	for (Region *r : regiones_)
		muertas_.push_back(r);
	regiones_.clear();
	porBloque_.clear();
	calientes.clear();
	puchiMedidas.vivas = 0;
	if (dentro_)
		forzar = 1;
	enterrar();
}

void IRWasmJit::InvalidateTargetBlock(int num)
{
	const JitBlock *b = blocks_.GetBlock(num);
	const auto it = porBloque_.find(num);
	if (it == porBloque_.end() || !b->IsValid())
		return;
	puchiMedidas.invalidadas++;
	tiradas_[b->GetOriginalStart()]++;
	const std::vector<Region *> suyas = it->second;
	for (Region *r : suyas)
		quitar(r, true);
}

void IRWasmJit::ClearCache()
{
	quitarTodas();
	IRInterpreterJit::ClearCache();
	ciclos_.clear();
	arena = (u32)(uintptr_t)arena_.data();
	puchiMedidas.vaciados++;
	puchiMedidas.kb = 0;
}

void IRWasmJit::traducir()
{
	const double t0 = emscripten_get_now();
	std::vector<u32> lote;
	lote.swap(calientes);
	std::vector<Region *> nuevas;
	std::vector<Codigo> cuerpos;
	std::vector<u32> casillas;
	for (u32 pos : lote)
	{
		const int primero = blocks_.FindByEntry(pos);
		if (primero < 0 || !blocks_.IsValidBlock(primero) || arena_[pos].op == IROp::PuchiRegion)
			continue;
		Traductor t;
		t.mips = mips_;
		std::vector<int> porMirar{ primero };
		int ops = 0;
		for (size_t i = 0; i < porMirar.size() && (int)t.bloques.size() < puchiAjustes[2] && ops < 2500; i++)
		{
			const int num = porMirar[i];
			const JitBlock *b = blocks_.GetBlock(num);
			if (num >= (int)ciclos_.size() || ciclos_[num] == NO_TRADUCIR || t.porPc.count(b->GetOriginalStart()))
				continue;
			// Un código que el juego cambia una y otra vez, en su propia región
			if (i > 0)
			{
				const auto it = tiradas_.find(b->GetOriginalStart());
				if (it != tiradas_.end() && it->second > 1)
					continue;
			}
			const Bloque nuevo{ num, b->GetOriginalStart(), ciclos_[num], &arena_[b->GetEntry() + 1], b->GetNumIRInstructions() - 1 };
			t.porPc[nuevo.pc] = t.bloques.size();
			t.bloques.push_back(nuevo);
			ops += nuevo.n;
			for (int k = 0; k < nuevo.n; k++)
			{
				const IRInst& o = nuevo.ops[k];
				const IRMeta *m = GetIRMeta(o.op);
				u32 a = 0;
				if ((m->flags & IRFLAG_EXIT) && m->types[0] == 'C')
					a = o.constant;
				else if (o.op == IROp::SetConst && o.dest == MIPS_REG_RA)
					a = o.constant;		// la vuelta de una llamada
				if (a == 0 || !mips_->space->IsValid4AlignedAddress(a))
					continue;
				const u32 e = *mips_->space->GetBlockShadowEntry(a);
				if (e <= Memory::BLOCK_SHADOW_HOOK_NO_JIT)
					continue;
				const int sig = blocks_.FindByEntry(e);
				// La tabla junta los espejos de la memoria: tiene que ser la misma dirección
				if (sig >= 0 && blocks_.GetBlock(sig)->GetOriginalStart() == a)
					porMirar.push_back(sig);
			}
		}
		// En el orden del programa: los saltos hacia delante van directos
		std::sort(t.bloques.begin(), t.bloques.end(), [](const Bloque& a, const Bloque& b) { return a.pc < b.pc; });
		for (size_t i = 0; i < t.bloques.size(); i++)
			t.porPc[t.bloques[i].pc] = i;
		Region *r = new Region;
		r->casilla = t.casilla = nuevaCasilla();
		cuerpos.push_back(t.funcion());
		casillas.push_back(r->casilla);
		for (size_t i = 0; i < t.bloques.size(); i++)
		{
			const int num = t.bloques[i].num;
			r->bloques.push_back(num);
			porBloque_[num].push_back(r);
			IRInst& p = arena_[blocks_.GetBlock(num)->GetEntry()];
			if (p.op == IROp::PuchiRegion)
				continue;
			r->propios.push_back(num);
			p = IRInst{ IROp::PuchiRegion, { (u8)r->casilla }, (u8)(r->casilla >> 8), (u8)(r->casilla >> 16), (u32)i };
		}
		regiones_.insert(r);
		nuevas.push_back(r);
		puchiMedidas.bloques += t.bloques.size();
		puchiMedidas.instrucciones += ops;
	}
	if (nuevas.empty())
		return;
	puchiMedidas.vivas += nuevas.size();
	puchiMedidas.regiones += nuevas.size();
	if (!instanciar(cuerpos, casillas))
	{
		// No debería pasar. Esos bloques se quedan en el intérprete
		ERROR_LOG(Log::JIT, "Módulo rechazado: %d regiones, desde %08x", (int)nuevas.size(), blocks_.GetBlock(nuevas[0]->propios[0])->GetOriginalStart());
		for (Region *r : nuevas)
		{
			for (int num : r->propios)
				arena_[blocks_.GetBlock(num)->GetEntry()] = IRInst{ IROp::Downcount, { 0 }, 0, 0, ciclos_[num] };
			quitar(r, false);
		}
	}
	puchiMedidas.ms += emscripten_get_now() - t0;
}

// Bloques seguidos hasta que se acaba el tramo (como IRInterpreterJit::RunBlocksUntilDowncount)
void IRWasmJit::tramo()
{
	MIPSState *mips = mips_;
	if (!mips->space->IsValid4AlignedAddress(mips->pc))
	{
		Core_ExecException(mips->pc, mips->pc, ExecExceptionType::JUMP);
		return;
	}
	while (mips->downcount >= 0)
	{
		const u32 pos = *mips->space->GetBlockShadowEntry(mips->pc);
		if (pos > Memory::BLOCK_SHADOW_HOOK_NO_JIT)
		{
			const IRInst *i = arena_.data() + pos;
			if (i->op == IROp::PuchiRegion)
			{
				puchiMedidas.entradas++;
				const bool antes = dentro_;
				dentro_ = true;
				((void (*)(u32))(uintptr_t)(i->dest | i->src1 << 8 | i->src2 << 16))(i->constant);
				dentro_ = antes;
				if (!antes)
					forzar = 0;
			}
			else
			{
				puchiMedidas.interpretados++;
				if (i->op == IROp::Downcount)
				{
					mips->downcount -= i->constant;
					i++;
				}
				mips->pc = IRInterpret(mips, i, arena_.data());
			}
			if (!mips->space->IsValid4AlignedAddress(mips->pc))
			{
				const JitBlock *b = blocks_.GetBlock(blocks_.FindByEntry(pos));
				Core_ExecException(mips->pc, b ? b->GetOriginalStart() : mips->pc, ExecExceptionType::JUMP);
				return;
			}
		}
		else
		{
			if (!mips->space->IsValid4AlignedAddress(mips->pc))
			{
				Core_ExecException(mips->pc, mips->pc, ExecExceptionType::JUMP);
				return;
			}
			Compile(mips->pc);
		}
	}
}

void IRWasmJit::RunLoopUntil(u64 globalticks)
{
	MIPSState *mips = mips_;
	while (true)
	{
		CoreTiming::Advance(mips);
		if (coreState != 0)
			break;
		tramo();
		if (dentro_)
			continue;
		if (!muertas_.empty())
			enterrar();
		if (!calientes.empty() && (calientes.size() >= 24 || ++espera_ >= 40))
		{
			espera_ = 0;
			if (puchiMedidas.kb > 48 * 1024 || puchiMedidas.vivas > 12000)
				ClearCache();
			else
				traducir();
		}
	}
}

void IRWasmJit::RunDowncount()
{
	tramo();
}
}

#ifdef PUCHI_PRUEBAS
#include "prueba_ir.inc"
#endif

double puchiMsListas = 0, puchiMsWebgl = 0, puchiMsSombreadores = 0;
unsigned puchiSombreadores = 0;

// El código del disco («ULES00151»), de su PARAM.SFO; vacío hasta que el juego ha arrancado
extern "C" __attribute__((used, export_name("puchi_id"))) const char* puchi_id()
{
	static std::string id;
	id = g_paramSFO.GetValueString("DISC_ID");
	return id.c_str();
}

// El dibujo (v0.120.0, parche en GLQueueRunner.cpp y libretro.cpp): dibujos del juego, los unidos al anterior y las imágenes
// repetidas que no se han vuelto a pintar
extern int g_puchiDibujo, g_puchiRepetidas;
extern uint32_t g_puchiGlDibujos, g_puchiGlFundidos, g_puchiSinPintar;
// La lista de sombreadores de la vez anterior (v0.177.0): cuántos, los ms de espera al abrir y los que quedaban por acabar
extern unsigned puchiProgramasLista, puchiListaPendientes;
extern double puchiMsLista;
extern int g_puchiListaTope;
// Los dibujos que no se hacen porque su sombreador aún se está compilando (v0.219.0)
extern int g_puchiSaltar;
extern uint32_t g_puchiSaltados;

extern "C" __attribute__((used, export_name("puchi_medida"))) double puchi_medida(int i)
{
	const PuchiMedidas& m = puchiMedidas;
	const double v[] = { (double)m.regiones, (double)m.vivas, (double)m.bloques, (double)m.instrucciones, (double)m.invalidadas, (double)m.modulos,
		(double)m.kb, m.ms, (double)m.entradas, (double)m.interpretados, (double)m.vaciados,
		puchiMsListas, puchiMsWebgl, puchiMsSombreadores, (double)puchiSombreadores, (double)g_puchiGlDibujos, (double)g_puchiGlFundidos, (double)g_puchiSinPintar, (double)puchiProgramasLista, puchiMsLista, (double)puchiListaPendientes, (double)g_puchiSaltados };
	return i >= 0 && i < (int)std::size(v) ? v[i] : 0;
}
// Para comparar (v0.120.0): bit 0, los dibujos con sus atributos guardados y unidos; bit 1, sin pintar las imágenes repetidas
extern "C" __attribute__((used, export_name("puchi_dibujo"))) void puchi_dibujo(int v)
{
	g_puchiDibujo = v & 1;
	g_puchiRepetidas = v >> 1 & 1;
}
extern "C" __attribute__((used, export_name("puchi_ajuste"))) void puchi_ajuste(int i, int v)
{
	if (i == 100) // los ms que se esperan al abrir los sombreadores de la vez anterior, para las pruebas
		g_puchiListaTope = v;
	if (i == 101) // 0, esperar siempre a los sombreadores nuevos
		g_puchiSaltar = v;
	if (i >= 0 && i < (int)std::size(puchiAjustes))
		puchiAjustes[i] = v;
}
#endif
