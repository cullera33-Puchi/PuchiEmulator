/* PuchiEmulator: traductor propio del procesador principal de la PlayStation 2 (EE) a WebAssembly.
 * Instrucciones del EE: nombres, registros que usa cada una y decodificación. */
#pragma once

#include <cstddef>
#include <cstdint>
#include "MIPS.h"

namespace PuchiEe
{
	typedef uint8_t u8;
	typedef uint16_t u16;
	typedef uint32_t u32;
	typedef uint64_t u64;
	typedef int8_t s8;
	typedef int16_t s16;
	typedef int32_t s32;
	typedef int64_t s64;

	enum : u32
	{
		//Lee: los 64 bits bajos de un registro o los 128
		LRS = 1 << 0, LRT = 1 << 1, LRD = 1 << 2,
		QRS = 1 << 3, QRT = 1 << 4,
		//Escribe
		ERD = 1 << 5, ERT = 1 << 6, ERA = 1 << 7,
		VRD = 1 << 8, VRT = 1 << 9,
		LHL = 1 << 10, EHL = 1 << 11, LH1 = 1 << 12, EH1 = 1 << 13,
		//FPU: fs en el campo rd, ft en rt y fd en sa
		LFS = 1 << 14, LFT = 1 << 15, LFA = 1 << 16,
		EFD = 1 << 17, EFS = 1 << 18, EFT = 1 << 19, EFA = 1 << 20,
		MEM = 1 << 21,		//accede a la memoria
		SALTO = 1 << 22,	//con hueco
		PROBABLE = 1 << 23,	//el hueco solo va si salta
		VU = 1 << 24,		//unidad vectorial (los registros, en UsosVu)
		RARO = 1 << 25,		//la hace siempre el intérprete, también dentro de una región
		CORTA = 1 << 26,	//acaba el bloque sin hueco
	};

#define PUCHI_EE_INSTRUCCIONES(X) \
	X(NADA, 0) \
	X(SLL, LRT | ERD) X(SRL, LRT | ERD) X(SRA, LRT | ERD) \
	X(SLLV, LRS | LRT | ERD) X(SRLV, LRS | LRT | ERD) X(SRAV, LRS | LRT | ERD) \
	X(JR, LRS | SALTO) X(JALR, LRS | ERD | SALTO) \
	X(MOVZ, LRS | LRT | LRD | ERD) X(MOVN, LRS | LRT | LRD | ERD) \
	X(SYSCALL, CORTA | RARO) \
	X(MFHI, LHL | ERD) X(MTHI, LRS | LHL | EHL) X(MFLO, LHL | ERD) X(MTLO, LRS | LHL | EHL) \
	X(DSLLV, LRS | LRT | ERD) X(DSRLV, LRS | LRT | ERD) X(DSRAV, LRS | LRT | ERD) \
	X(MULT, LRS | LRT | EHL | ERD) X(MULTU, LRS | LRT | EHL | ERD) X(DIV, LRS | LRT | EHL) X(DIVU, LRS | LRT | EHL) \
	X(ADDU, LRS | LRT | ERD) X(SUBU, LRS | LRT | ERD) \
	X(AND, LRS | LRT | ERD) X(OR, LRS | LRT | ERD) X(XOR, LRS | LRT | ERD) X(NOR, LRS | LRT | ERD) \
	X(MFSA, ERD) X(MTSA, LRS) \
	X(SLT, LRS | LRT | ERD) X(SLTU, LRS | LRT | ERD) \
	X(DADDU, LRS | LRT | ERD) X(DSUBU, LRS | LRT | ERD) \
	X(DSLL, LRT | ERD) X(DSRL, LRT | ERD) X(DSRA, LRT | ERD) \
	X(DSLL32, LRT | ERD) X(DSRL32, LRT | ERD) X(DSRA32, LRT | ERD) \
	X(BLTZ, LRS | SALTO) X(BGEZ, LRS | SALTO) X(BLTZL, LRS | SALTO | PROBABLE) X(BGEZL, LRS | SALTO | PROBABLE) \
	X(BLTZAL, LRS | ERA | SALTO) X(BGEZAL, LRS | ERA | SALTO) \
	X(BLTZALL, LRS | ERA | SALTO | PROBABLE) X(BGEZALL, LRS | ERA | SALTO | PROBABLE) \
	X(MTSAB, LRS) X(MTSAH, LRS) \
	X(J, SALTO) X(JAL, ERA | SALTO) \
	X(BEQ, LRS | LRT | SALTO) X(BNE, LRS | LRT | SALTO) X(BLEZ, LRS | SALTO) X(BGTZ, LRS | SALTO) \
	X(BEQL, LRS | LRT | SALTO | PROBABLE) X(BNEL, LRS | LRT | SALTO | PROBABLE) \
	X(BLEZL, LRS | SALTO | PROBABLE) X(BGTZL, LRS | SALTO | PROBABLE) \
	X(ADDIU, LRS | ERT) X(SLTI, LRS | ERT) X(SLTIU, LRS | ERT) \
	X(ANDI, LRS | ERT) X(ORI, LRS | ERT) X(XORI, LRS | ERT) X(LUI, ERT) X(DADDIU, LRS | ERT) \
	X(LDL, LRS | LRT | ERT | MEM) X(LDR, LRS | LRT | ERT | MEM) X(LQ, LRS | VRT | MEM) X(SQ, LRS | QRT | MEM) \
	X(LB, LRS | ERT | MEM) X(LH, LRS | ERT | MEM) X(LWL, LRS | LRT | ERT | MEM) X(LW, LRS | ERT | MEM) \
	X(LBU, LRS | ERT | MEM) X(LHU, LRS | ERT | MEM) X(LWR, LRS | LRT | ERT | MEM) X(LWU, LRS | ERT | MEM) \
	X(SB, LRS | LRT | MEM) X(SH, LRS | LRT | MEM) X(SWL, LRS | LRT | MEM) X(SW, LRS | LRT | MEM) \
	X(SDL, LRS | LRT | MEM) X(SDR, LRS | LRT | MEM) X(SWR, LRS | LRT | MEM) \
	X(LWC1, LRS | EFT | MEM) X(LQC2, LRS | VU | MEM) X(LD, LRS | ERT | MEM) \
	X(SWC1, LRS | LFT | MEM) X(SQC2, LRS | VU | MEM) X(SD, LRS | LRT | MEM) \
	/* COP0 */ \
	X(MFC0, ERT | RARO) X(MTC0, LRT | RARO) X(MFBPC, ERT | RARO) X(MFPERF, ERT | RARO) X(MTPERF, LRT | RARO) \
	X(BC0F, SALTO) X(BC0T, SALTO) X(BC0FL, SALTO | PROBABLE) X(BC0TL, SALTO | PROBABLE) \
	X(TLBR, RARO) X(TLBWI, RARO) X(TLBWR, RARO) X(ERET, CORTA | RARO) X(EI, RARO) X(DI, RARO) \
	/* COP1 */ \
	X(MFC1, LFS | ERT) X(CFC1, ERT) X(MTC1, LRT | EFS) X(CTC1, LRT) \
	X(BC1F, SALTO) X(BC1T, SALTO) X(BC1FL, SALTO | PROBABLE) X(BC1TL, SALTO | PROBABLE) \
	X(ADDS, LFS | LFT | EFD) X(SUBS, LFS | LFT | EFD) X(MULS, LFS | LFT | EFD) X(DIVS, LFS | LFT | EFD) \
	X(SQRTS, LFT | EFD) X(ABSS, LFS | EFD) X(MOVS, LFS | EFD) X(NEGS, LFS | EFD) X(RSQRTS, LFS | LFT | EFD) \
	X(ADDAS, LFS | LFT | EFA) X(SUBAS, LFS | LFT | EFA) X(MULAS, LFS | LFT | EFA) \
	X(MADDS, LFS | LFT | LFA | EFD) X(MSUBS, LFS | LFT | LFA | EFD) X(MADDAS, LFS | LFT | LFA | EFA) X(MSUBAS, LFS | LFT | LFA | EFA) \
	X(ADDSX, LFS | LFT | EFD) X(SUBSX, LFS | LFT | EFD) \
	X(CVTWS, LFS | EFD) X(MAXS, LFS | LFT | EFD) X(MINS, LFS | LFT | EFD) \
	X(CFS, 0) X(CEQS, LFS | LFT) X(CLTS, LFS | LFT) X(CLES, LFS | LFT) X(CVTSW, LFS | EFD) \
	/* MMI */ \
	X(MADD, LRS | LRT | LHL | EHL | ERD) X(MADDU, LRS | LRT | LHL | EHL | ERD) X(PLZCW, LRS | ERD) \
	X(MFHI1, LH1 | ERD) X(MTHI1, LRS | LH1 | EH1) X(MFLO1, LH1 | ERD) X(MTLO1, LRS | LH1 | EH1) \
	X(MULT1, LRS | LRT | EH1 | ERD) X(MULTU1, LRS | LRT | EH1 | ERD) X(DIV1, LRS | LRT | EH1) X(DIVU1, LRS | LRT | EH1) \
	X(MADD1, LRS | LRT | LH1 | EH1 | ERD) X(MADDU1, LRS | LRT | LH1 | EH1 | ERD) \
	X(PMFHL, LHL | LH1 | VRD | RARO) X(PMTHL, QRS | LHL | LH1 | EHL | EH1 | RARO) \
	X(PSLLH, QRT | VRD) X(PSRLH, QRT | VRD) X(PSRAH, QRT | VRD) X(PSLLW, QRT | VRD) X(PSRLW, QRT | VRD) X(PSRAW, QRT | VRD) \
	/* MMI0 */ \
	X(PADDW, QRS | QRT | VRD) X(PSUBW, QRS | QRT | VRD) X(PCGTW, QRS | QRT | VRD) X(PMAXW, QRS | QRT | VRD) \
	X(PADDH, QRS | QRT | VRD) X(PSUBH, QRS | QRT | VRD) X(PCGTH, QRS | QRT | VRD) X(PMAXH, QRS | QRT | VRD) \
	X(PADDB, QRS | QRT | VRD) X(PSUBB, QRS | QRT | VRD) X(PCGTB, QRS | QRT | VRD) \
	X(PADDSW, QRS | QRT | VRD | RARO) X(PSUBSW, QRS | QRT | VRD | RARO) X(PEXTLW, QRS | QRT | VRD) X(PPACW, QRS | QRT | VRD) \
	X(PADDSH, QRS | QRT | VRD) X(PSUBSH, QRS | QRT | VRD) X(PEXTLH, QRS | QRT | VRD) X(PPACH, QRS | QRT | VRD) \
	X(PADDSB, QRS | QRT | VRD) X(PSUBSB, QRS | QRT | VRD) X(PEXTLB, QRS | QRT | VRD) X(PPACB, QRS | QRT | VRD) \
	X(PEXT5, QRT | VRD | RARO) X(PPAC5, QRT | VRD | RARO) \
	/* MMI1 */ \
	X(PABSW, QRT | VRD) X(PCEQW, QRS | QRT | VRD) X(PMINW, QRS | QRT | VRD) X(PABSH, QRT | VRD) X(PCEQH, QRS | QRT | VRD) X(PMINH, QRS | QRT | VRD) \
	X(PCEQB, QRS | QRT | VRD) X(PADDUW, QRS | QRT | VRD) X(PSUBUW, QRS | QRT | VRD) X(PEXTUW, QRS | QRT | VRD) \
	X(PADDUH, QRS | QRT | VRD) X(PSUBUH, QRS | QRT | VRD) X(PEXTUH, QRS | QRT | VRD) \
	X(PADDUB, QRS | QRT | VRD) X(PSUBUB, QRS | QRT | VRD) X(PEXTUB, QRS | QRT | VRD) X(QFSRV, QRS | QRT | VRD) \
	/* MMI2 */ \
	X(PSLLVW, QRS | QRT | VRD | RARO) X(PSRLVW, QRS | QRT | VRD | RARO) X(PMFHI, LHL | LH1 | VRD) X(PMFLO, LHL | LH1 | VRD) \
	X(PINTH, QRS | QRT | VRD) X(PMULTW, QRS | QRT | VRD | EHL | EH1 | RARO) X(PDIVW, QRS | QRT | EHL | EH1 | RARO) \
	X(PCPYLD, QRS | QRT | VRD) X(PMADDH, QRS | QRT | LHL | LH1 | VRD | EHL | EH1 | RARO) X(PHMADH, QRS | QRT | VRD | EHL | EH1 | RARO) \
	X(PAND, QRS | QRT | VRD) X(PXOR, QRS | QRT | VRD) X(PHMSBH, QRS | QRT | VRD | EHL | EH1 | RARO) \
	X(PEXEH, QRT | VRD) X(PREVH, QRT | VRD) X(PMULTH, QRS | QRT | VRD | EHL | EH1 | RARO) X(PDIVBW, QRS | QRT | EHL | EH1 | RARO) \
	X(PEXEW, QRT | VRD) X(PROT3W, QRT | VRD) \
	/* MMI3 */ \
	X(PSRAVW, QRS | QRT | VRD | RARO) X(PMTHI, QRS | EHL | EH1) X(PMTLO, QRS | EHL | EH1) X(PINTEH, QRS | QRT | VRD) \
	X(PMULTUW, QRS | QRT | VRD | EHL | EH1 | RARO) X(PDIVUW, QRS | QRT | EHL | EH1 | RARO) \
	X(PCPYUD, QRS | QRT | VRD) X(POR, QRS | QRT | VRD) X(PNOR, QRS | QRT | VRD) X(PEXCH, QRT | VRD) X(PCPYH, QRT | VRD) X(PEXCW, QRT | VRD) \
	/* COP2 (unidad vectorial 0, modo macro) */ \
	X(QMFC2, VRT | VU) X(CFC2, ERT | VU) X(QMTC2, QRT | VU) X(CTC2, LRT | VU) \
	X(BC2F, SALTO) X(BC2T, SALTO) X(BC2FL, SALTO | PROBABLE) X(BC2TL, SALTO | PROBABLE) \
	X(VSUMA, VU) X(VRESTA, VU) X(VMADD, VU) X(VMSUB, VU) X(VMAX, VU) X(VMINI, VU) X(VMUL, VU) \
	X(VSUMAA, VU) X(VRESTAA, VU) X(VMADDA, VU) X(VMSUBA, VU) X(VMULA, VU) \
	X(VOPMULA, VU) X(VOPMSUB, VU) \
	X(VIADD, VU) X(VISUB, VU) X(VIADDI, VU) X(VIAND, VU) X(VIOR, VU) \
	X(VCALLMS, VU | CORTA | RARO) X(VCALLMSR, VU | CORTA | RARO) \
	X(VITOF, VU) X(VFTOI, VU) X(VMOVE, VU) X(VMR32, VU) X(VABS, VU) X(VCLIP, VU) \
	X(VLQI, VU | RARO) X(VSQI, VU | RARO) X(VLQD, VU | RARO) X(VSQD, VU | RARO) X(VILWR, VU | RARO) X(VISWR, VU | RARO) \
	X(VDIV, VU) X(VSQRT, VU) X(VRSQRT, VU) X(VWAITQ, VU) \
	X(VMTIR, VU) X(VMFIR, VU) X(VRNEXT, VU | RARO) X(VRGET, VU | RARO) X(VRINIT, VU | RARO) X(VRXOR, VU | RARO)

	enum Id : u16
	{
#define X(n, f) I_##n,
		PUCHI_EE_INSTRUCCIONES(X)
#undef X
		I_CUANTAS
	};

	extern const u32 g_usos[I_CUANTAS];
	extern const char* const g_nombres[I_CUANTAS];

	//Si se calculan las banderas MAC y las acumuladas de la VU0 en modo macro
	extern bool g_banderasVu;
	//La VU0 espera una señal del procesador, y si un CTC2 puede dársela: entonces lo hace el intérprete (v0.169.0)
	extern bool g_vu0Espera, g_ctc2Avisa;
	void Senal();
	extern bool g_fpuEntera; //las cuentas con decimales, con todo el alcance de la consola (EeInterprete.cpp)

	Id Decodifica(u32 op);

	inline u32 RS(u32 op) { return (op >> 21) & 31; }
	inline u32 RT(u32 op) { return (op >> 16) & 31; }
	inline u32 RD(u32 op) { return (op >> 11) & 31; }
	inline u32 SA(u32 op) { return (op >> 6) & 31; }
	inline s32 IMM(u32 op) { return static_cast<s16>(op); }

	//Operando ft de una operación de la unidad vectorial: el registro entero, uno de sus elementos, I o Q
	enum FtVu : u8
	{
		FT_ENTERO, FT_X, FT_Y, FT_Z, FT_W, FT_I, FT_Q
	};
	FtVu OperandoVu(Id id, u32 op);

	//Destino de un salto fijo o condicional (no de JR ni JALR)
	inline u32 Destino(Id id, u32 op, u32 pc)
	{
		if(id == I_J || id == I_JAL) return (pc & 0xF0000000) | ((op & 0x03FFFFFF) << 2);
		return pc + 4 + (static_cast<s32>(static_cast<s16>(op)) * 4);
	}
	inline bool EsSalto(Id id) { return (g_usos[id] & SALTO) != 0; }

	//Una instrucción que no es salto, en el intérprete. `pc` solo lo usa SYSCALL
	void Interpreta(CMIPS& ctx, Id id, u32 op, u32 pc);
	//Si un salto condicional salta
	bool Salta(CMIPS& ctx, Id id, u32 op);
}
