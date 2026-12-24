'use strict';
// Decodificador de instrucciones del Gekko (PowerPC 750CL) para el traductor estático.
// Escrito desde cero a partir del manual del 750CL; la lista de instrucciones es la del
// intérprete de referencia propio (referencia/interprete.cjs).
(function (G) {
  // Formas XO de op 31 que admiten OE (bit 21).
  const XO_OE = new Set([8, 10, 40, 104, 136, 138, 200, 202, 232, 234, 235, 266, 459, 491]);

  const OP31 = {
    266: 'add', 10: 'addc', 138: 'adde', 234: 'addme', 202: 'addze', 40: 'subf', 8: 'subfc', 136: 'subfe',
    232: 'subfme', 200: 'subfze', 104: 'neg', 235: 'mullw', 75: 'mulhw', 11: 'mulhwu', 491: 'divw', 459: 'divwu',
    0: 'cmp', 32: 'cmpl', 28: 'and', 60: 'andc', 444: 'or', 412: 'orc', 316: 'xor', 476: 'nand', 124: 'nor',
    284: 'eqv', 954: 'extsb', 922: 'extsh', 26: 'cntlzw', 24: 'slw', 536: 'srw', 792: 'sraw', 824: 'srawi',
    19: 'mfcr', 144: 'mtcrf', 512: 'mcrxr', 83: 'mfmsr', 146: 'mtmsr', 339: 'mfspr', 371: 'mftb', 467: 'mtspr',
    23: 'lwzx', 55: 'lwzux', 87: 'lbzx', 119: 'lbzux', 279: 'lhzx', 311: 'lhzux', 343: 'lhax', 375: 'lhaux',
    151: 'stwx', 183: 'stwux', 215: 'stbx', 247: 'stbux', 407: 'sthx', 439: 'sthux',
    534: 'lwbrx', 790: 'lhbrx', 662: 'stwbrx', 918: 'sthbrx',
    535: 'lfsx', 567: 'lfsux', 599: 'lfdx', 631: 'lfdux', 663: 'stfsx', 695: 'stfsux', 727: 'stfdx', 759: 'stfdux',
    983: 'stfiwx', 1014: 'dcbz',
    54: 'nop', 86: 'nop', 278: 'nop', 246: 'nop', 470: 'nop', 982: 'nop', 598: 'nop', 854: 'nop', 597: 'lswi', 725: 'stswi',
  };
  const OPD = {
    7: 'mulli', 8: 'subfic', 10: 'cmpli', 11: 'cmpi', 12: 'addic', 13: 'addic.', 14: 'addi', 15: 'addis',
    20: 'rlwimi', 21: 'rlwinm', 23: 'rlwnm', 24: 'ori', 25: 'oris', 26: 'xori', 27: 'xoris', 28: 'andi.', 29: 'andis.',
    32: 'lwz', 33: 'lwzu', 34: 'lbz', 35: 'lbzu', 36: 'stw', 37: 'stwu', 38: 'stb', 39: 'stbu', 40: 'lhz', 41: 'lhzu',
    42: 'lha', 43: 'lhau', 44: 'sth', 45: 'sthu', 46: 'lmw', 47: 'stmw', 48: 'lfs', 49: 'lfsu', 50: 'lfd', 51: 'lfdu',
    52: 'stfs', 53: 'stfsu', 54: 'stfd', 55: 'stfdu', 56: 'psq_l', 57: 'psq_lu', 60: 'psq_st', 61: 'psq_stu',
  };
  const OP59 = { 24: 'fres', 18: 'fdivs', 20: 'fsubs', 21: 'fadds', 25: 'fmuls', 28: 'fmsubs', 29: 'fmadds', 30: 'fnmsubs', 31: 'fnmadds' };
  const OP63A = { 26: 'frsqrte', 18: 'fdiv', 20: 'fsub', 21: 'fadd', 23: 'fsel', 25: 'fmul', 28: 'fmsub', 29: 'fmadd', 30: 'fnmsub', 31: 'fnmadd' };
  const OP63B = { 0: 'fcmpu', 32: 'fcmpo', 12: 'frsp', 14: 'fctiw', 15: 'fctiwz', 72: 'fmr', 40: 'fneg', 264: 'fabs', 136: 'fnabs',
    134: 'mtfsfi', 70: 'mtfsb0', 38: 'mtfsb1', 64: 'mcrfs', 583: 'mffs', 711: 'mtfsf' };
  const OP4A = { 24: 'ps_res', 26: 'ps_rsqrte', 10: 'ps_sum0', 11: 'ps_sum1', 12: 'ps_muls0', 13: 'ps_muls1', 14: 'ps_madds0', 15: 'ps_madds1', 18: 'ps_div',
    20: 'ps_sub', 21: 'ps_add', 23: 'ps_sel', 25: 'ps_mul', 28: 'ps_msub', 29: 'ps_madd', 30: 'ps_nmsub', 31: 'ps_nmadd' };
  const OP4B = { 0: 'ps_cmpu0', 32: 'ps_cmpo0', 64: 'ps_cmpu1', 96: 'ps_cmpo1', 40: 'ps_neg', 72: 'ps_mr', 136: 'ps_nabs',
    264: 'ps_abs', 528: 'ps_merge00', 560: 'ps_merge01', 592: 'ps_merge10', 624: 'ps_merge11' };
  const OP19 = { 0: 'mcrf', 150: 'isync', 33: 'crnor', 129: 'crandc', 193: 'crxor', 225: 'crnand', 257: 'crand',
    289: 'creqv', 417: 'crorc', 449: 'cror', 16: 'bclr', 528: 'bcctr' };

  // Devuelve un objeto con el nombre (n) y los campos. n = '?' si no se conoce.
  function decodificar(ins, pc) {
    ins >>>= 0;
    const op = ins >>> 26;
    const d = {
      ins, pc, op, n: '?',
      rd: (ins >>> 21) & 31, ra: (ins >>> 16) & 31, rb: (ins >>> 11) & 31, rc: (ins >>> 6) & 31,
      simm: (ins << 16) >> 16, uimm: ins & 0xFFFF, Rc: ins & 1, oe: 0,
    };
    if (op === 18) { d.n = 'b'; d.li = ((ins & 0x03FFFFFC) << 6) >> 6; d.aa = (ins >>> 1) & 1; d.lk = ins & 1;
      d.destino = (d.aa ? d.li : (pc + d.li)) >>> 0; return d; }
    if (op === 16) { d.n = 'bc'; d.bo = d.rd; d.bi = d.ra; d.aa = (ins >>> 1) & 1; d.lk = ins & 1;
      const bd = ((ins & 0xFFFC) << 16) >> 16; d.destino = (d.aa ? bd : (pc + bd)) >>> 0; return d; }
    if (op === 17 && ins === 0x44000002) { d.n = 'sc'; return d; }
    if (op === 19) {
      const xo = (ins >>> 1) & 0x3FF; d.n = OP19[xo] || '?'; d.bo = d.rd; d.bi = d.ra; d.lk = ins & 1; d.xo = xo;
      return d;
    }
    if (op === 31) {
      let xo = (ins >>> 1) & 0x3FF;
      if ((xo & 0x200) && XO_OE.has(xo & 0x1FF)) xo &= 0x1FF;
      d.xo = xo; d.oe = XO_OE.has(xo) ? (ins >>> 10) & 1 : 0;
      d.n = OP31[xo] || '?';
      if (d.n === 'mfspr' || d.n === 'mtspr' || d.n === 'mftb') d.spr = ((ins >>> 16) & 31) | (((ins >>> 11) & 31) << 5);
      if (d.n === 'lswi' || d.n === 'stswi') { d.nb = d.rb || 32; d.simm = 0; }   // bytes
      if (d.n === 'mtcrf') d.crm = (ins >>> 12) & 0xFF;
      if (d.n === 'cmp' || d.n === 'cmpl' || d.n === 'mcrxr') d.crf = (ins >>> 23) & 7;
      return d;
    }
    if (op === 59) { d.n = OP59[(ins >>> 1) & 31] || '?'; if (d.Rc) d.n = '?'; return d; }
    if (op === 63) {
      const x5 = (ins >>> 1) & 31;
      if (x5 >= 18 && x5 !== 22 && x5 !== 24 && x5 !== 27) d.n = OP63A[x5] || '?';
      else { const xo = (ins >>> 1) & 0x3FF; d.n = OP63B[xo] || '?'; d.crf = (ins >>> 23) & 7; d.crfs = (ins >>> 18) & 7; d.imm = (ins >>> 12) & 0xF; d.fm = (ins >>> 17) & 0xFF; }
      if (d.Rc && d.n !== 'fcmpu' && d.n !== 'fcmpo') d.n = '?';
      return d;
    }
    if (op === 4) {
      const x5 = (ins >>> 1) & 31, x6 = (ins >>> 1) & 63, x10 = (ins >>> 1) & 0x3FF;
      if (OP4A[x5]) d.n = OP4A[x5];
      else if (x6 === 6 || x6 === 7 || x6 === 38 || x6 === 39) {
        d.n = { 6: 'psq_lx', 7: 'psq_stx', 38: 'psq_lux', 39: 'psq_stux' }[x6];
        d.w = (ins >>> 10) & 1; d.i = (ins >>> 7) & 7;
      } else { d.n = OP4B[x10] || '?'; d.crf = (ins >>> 23) & 7; }
      if (d.Rc) d.n = '?';
      return d;
    }
    if (OPD[op]) {
      d.n = OPD[op];
      if (op === 10 || op === 11) d.crf = (ins >>> 23) & 7;
      if (op >= 20 && op <= 23) { d.sh = d.rb; d.mb = (ins >>> 6) & 31; d.me = (ins >>> 1) & 31; }
      if (op >= 56 && op <= 61) { d.d12 = (ins << 20) >> 20; d.w = (ins >>> 15) & 1; d.i = (ins >>> 12) & 7; }
      return d;
    }
    return d;
  }

  // Clase de control de flujo de una instrucción decodificada.
  //  'salto'    b sin enlace (destino fijo)
  //  'llamada'  bl (destino fijo)
  //  'cond'     bc sin enlace
  //  'condll'   bc con enlace (bcl)
  //  'ret'      bclr sin enlace (blr y variantes condicionales)
  //  'retll'    bclr con enlace (blrl)
  //  'ctr'      bcctr sin enlace (bctr)
  //  'ctrll'    bcctr con enlace (bctrl)
  //  'parar'    b . (bucle infinito: fin del programa)
  //  null       el resto
  function claseFlujo(d) {
    if (d.n === 'b') { if (d.ins === 0x48000000) return 'parar'; return d.lk ? 'llamada' : 'salto'; }
    if (d.n === 'bc') return d.lk ? 'condll' : 'cond';
    if (d.n === 'bclr') return d.lk ? 'retll' : 'ret';
    if (d.n === 'bcctr') return d.lk ? 'ctrll' : 'ctr';
    return null;
  }
  // ¿El salto condicional es en realidad incondicional?
  function siempre(bo) { return (bo & 0x14) === 0x14; }

  G.ppc = { decodificar, claseFlujo, siempre };
})(globalThis.GC || (globalThis.GC = {}));
