'use strict';
// Generador de WebAssembly para cada instrucción del Gekko. Semántica tomada del intérprete de
// referencia propio (referencia/interprete.cjs), que a su vez sigue la de Dolphin.
//
// Los registros de la CPU son «ranuras»: 32 GPR, ps0 y ps1 de los 32 FPR, los 8 campos de CR,
// LR, CTR y SO, OV y CA de XER. Cada ranura vive en un local de la función de WebAssembly
// (modo 'locales') o siempre en la memoria compartida (modo 'memoria').
(function (G) {
  const { O } = G.wasm;

  // ---------------------------------------------------------------- disposición de la memoria
  const M = {
    RAM_MASK: 0x01FFFFFF,         // 0x8xxxxxxx y 0xCxxxxxxx a la física (32 MB; la RAM real son 24)
    ESTADO: 0x02010000,           // estado de la CPU (después de un hueco de 64 KB tras la RAM)
    GPR: 0, PS0: 128, PS1: 384, CR: 640, LR: 672, CTR: 676, SO: 680, OV: 684, CA: 688,
    XERB: 692, MSR: 696, PC: 700, DC: 704, ERR: 708, FPSCR: 712,
    SPR: 1024,                    // 1024 palabras
    DECUANT: 5120, CUANT: 5376,   // tablas f32[64] de escala de la cuantización
    TABLAS: 0x3000,               // tablas de fres y frsqrte (las pone el módulo; no se borran al preparar)
    MAPA: 0x02020000,             // dirección -> índice de función en la tabla (una palabra por instrucción)
    // Direcciones que no son RAM: alguno de estos bits puesto (0xCC000000 registros del hardware,
    // 0xE0000000 caché bloqueada...). Con la opción mmio (por defecto) van por las importaciones
    // mmioL(ea, bytes) -> valor y mmioE(ea, valor, bytes); la RAM (0x8..., 0xC... hasta 32 MB) no.
    // Caché bloqueada (0xE0000000) y tubería de órdenes (0xCC008000) directas, con Dolphin (v0.81.13): la caché en la
    // memoria de Dolphin (L1, L1TAM bytes) y el puntero de la tubería (FIFO_PTR, la dirección de gather_pipe_ptr, y
    // FIFO_BASE, su base). A 0, todo eso va por mmioL y mmioE
    L1: 0, L1TAM: 0, FIFO_PTR: 0, FIFO_BASE: 0,
    MMIO: 0x3E000000,
    // Base de la RAM en la memoria de WebAssembly (0 en las pruebas; en Dolphin, donde tiene su RAM)
    RAM: 0,
    SPRD: 0,   // con Dolphin: su vector de SPR (ppc_state.spr)
    EXC: 0,    // con Dolphin: sus excepciones pendientes (ppc_state.Exceptions)
    RELOJ: 0,  // con Dolphin: CoreTiming::Globals (el reloj para mftb, v0.81.14); 0, mftb lo hace Dolphin
    COMPARTIDA: 0,  // 1: la memoria del núcleo es compartida (dolphin2h, v0.81.14): los módulos la importan así
  };
  // Bases para Dolphin: la RAM, el bloque de estado y el mapa viven en la memoria de Dolphin.
  function ponerBases(b) { if (b.ram !== undefined) M.RAM = b.ram >>> 0; if (b.estado !== undefined) M.ESTADO = b.estado >>> 0; if (b.mapa !== undefined) M.MAPA = b.mapa >>> 0; if (b.spr !== undefined) M.SPRD = b.spr >>> 0; if (b.exc !== undefined) M.EXC = b.exc >>> 0; if (b.l1 !== undefined) M.L1 = b.l1 >>> 0; if (b.l1tam !== undefined) M.L1TAM = b.l1tam >>> 0; if (b.fifoPtr !== undefined) M.FIFO_PTR = b.fifoPtr >>> 0; if (b.fifoBase !== undefined) M.FIFO_BASE = b.fifoBase >>> 0; if (b.reloj !== undefined) M.RELOJ = b.reloj >>> 0; if (b.compartida !== undefined) M.COMPARTIDA = b.compartida ? 1 : 0; }
  // Con Dolphin, las SPR se leen y escriben en su propio vector (M.SPRD, sin copiarlas en cada
  // entrada). Se leen todas menos las que Dolphin calcula al leerlas (DEC, tiempo, WPAR, UPMC e
  // IABR) y se escriben solo las que no tienen efectos: DSISR, DAR, SRR0 y 1, SPRG0 a 3 y GQR0 a 7.
  const SPR_LEER_NO = new Set([22, 268, 269, 921, 937, 938, 941, 942, 1010]);
  const SPR_ESCRIBIR = new Set([18, 19, 26, 27, 272, 273, 274, 275, 912, 913, 914, 915, 916, 917, 918, 919]);
  function sprDir(n) { return M.SPRD ? M.SPRD + 4 * n : M.ESTADO + M.SPR + 4 * n; }
  const BYTES = { w: 4, h: 2, ha: 2, b: 1, wbr: 4, hbr: 2 };
  const VACIO = 0x40, I32 = 0x7F, I64 = 0x7E;
  // Bases que se suponen siempre en la RAM (pila y áreas de datos pequeños del EABI): sus accesos
  // no comprueban MMIO. Un juego que use la caché bloqueada como pila con r1 la leería mal.
  const BASE_RAM = new Set([1, 2, 13]);
  const NS = 109;
  const S = { F0: 32, F1: 64, CR: 96, LR: 104, CTR: 105, SO: 106, OV: 107, CA: 108 };
  // FPSCR (Gekko.h de Dolphin)
  const FPRF_MASK = 0x1F << 12, FPCC_MASK = 0xF << 12;
  const FPSCR_FX = 1 << 31, FPSCR_FEX = 1 << 30, FPSCR_VX = 1 << 29;
  const FPSCR_VX_ANY = 0x01F80700, FPSCR_ANY_X = 0x1FF80700, FPSCR_ANY_E = 0xF8;
  // Instrucciones que ponen FPRF en el Interpreter de Dolphin, con la precisión de la clase: 's' (ps0 en
  // simple), 's1' (ps1 en simple), 'd' (doble); 'cmp', las comparaciones, que ponen FPCC
  const FPRF_OPS = {};
  for (const n of ['frsp', 'fmuls', 'fadds', 'fsubs', 'fdivs', 'fmadds', 'fmsubs', 'fnmadds', 'fnmsubs', 'fres', 'ps_div', 'ps_res', 'ps_rsqrte',
    'ps_sub', 'ps_add', 'ps_mul', 'ps_msub', 'ps_madd', 'ps_nmsub', 'ps_nmadd', 'ps_sum0', 'ps_muls0', 'ps_muls1', 'ps_madds0', 'ps_madds1']) FPRF_OPS[n] = 's';
  FPRF_OPS.ps_sum1 = 's1';
  for (const n of ['fmul', 'fmadd', 'fadd', 'fdiv', 'frsqrte', 'fmsub', 'fnmadd', 'fnmsub', 'fsub']) FPRF_OPS[n] = 'd';
  for (const n of ['fcmpu', 'fcmpo', 'ps_cmpu0', 'ps_cmpo0', 'ps_cmpu1', 'ps_cmpo1']) FPRF_OPS[n] = 'cmp';
  function tipoRanura(s) { return (s >= 32 && s < 96) ? 'f64' : 'i32'; }
  function dirRanura(s) {
    if (s < 32) return M.ESTADO + M.GPR + 4 * s;
    if (s < 64) return M.ESTADO + M.PS0 + 8 * (s - 32);
    if (s < 96) return M.ESTADO + M.PS1 + 8 * (s - 64);
    if (s < 104) return M.ESTADO + M.CR + 4 * (s - 96);
    return M.ESTADO + [M.LR, M.CTR, M.SO, M.OV, M.CA][s - 104];
  }
  function nombreRanura(s) {
    if (s < 32) return 'r' + s; if (s < 64) return 'f' + (s - 32) + '.0'; if (s < 96) return 'f' + (s - 64) + '.1';
    if (s < 104) return 'cr' + (s - 96); return ['lr', 'ctr', 'so', 'ov', 'ca'][s - 104];
  }

  const MASCARAS = new Int32Array(32 * 32);
  for (let mb = 0; mb < 32; mb++) for (let me = 0; me < 32; me++) {
    let m = 0;
    if (mb <= me) { for (let b = mb; b <= me; b++) m |= (1 << (31 - b)); }
    else { for (let b = 0; b < 32; b++) if (b >= mb || b <= me) m |= (1 << (31 - b)); }
    MASCARAS[mb * 32 + me] = m;
  }

  // ---------------------------------------------------------------- emisor de una función
  // ctx: { modo, fn (función analizada o null), imp: {fmaD, fmaS, tiempo}, ayu: {cvt, psqL, psqSt},
  //        indiceFuncion(dir) -> índice o -1, tipoFunc, resumen(dir) -> {r, w}, todo }
  class Emisor {
    constructor(ctx, codigo) {
      this.ctx = ctx; this.c = codigo;
      this.locales = [];               // tipos de los locales (sin parámetros)
      this.nParams = 0;
      this.loc = new Int32Array(NS).fill(-1);
      this.pool = { i32: [], i64: [], f64: [] }; this.usoPool = { i32: 0, i64: 0, f64: 0 };
      this.lee = null; this.escribe = null;    // registro de usos (modo grabación)
      this.segura = -1;   // local con una base que siempre es RAM (r1, r2 o r13): sin comprobación MMIO
      this.limpio = new Set();         // ranuras cuyo local coincide con la memoria (en un tramo recto)
      this.pendiente = new Set();      // ranuras que una llamada ha cambiado en memoria: el local está viejo
    }
    // Carga las ranuras pendientes (antes de cualquier instrucción que no sea otra llamada).
    cargarPendientes() { if (this.pendiente.size) { const p = [...this.pendiente]; this.pendiente.clear(); for (const s of p) this.cargarRanura(s); } }
    nuevoLocal(t) { this.locales.push(t); return this.nParams + this.locales.length - 1; }
    t(tipo) {
      const p = this.pool[tipo];
      if (this.usoPool[tipo] >= p.length) p.push(this.nuevoLocal(tipo));
      return p[this.usoPool[tipo]++];
    }
    liberarTemporales() { this.usoPool.i32 = 0; this.usoPool.i64 = 0; this.usoPool.f64 = 0; }

    // --- acceso a ranuras
    R(s) {
      if (this.lee) this.lee.add(s);
      const c = this.c;
      if (this.loc[s] >= 0) { c.get(this.loc[s]); return; }
      c.i32(0); c.mem(tipoRanura(s) === 'f64' ? O.f64_load : O.i32_load, tipoRanura(s) === 'f64' ? 3 : 2, dirRanura(s));
    }
    W(s, f) {
      if (this.escribe) this.escribe.add(s);
      this.limpio.delete(s); this.pendiente.delete(s);
      const c = this.c;
      if (this.loc[s] >= 0) { f(); c.set(this.loc[s]); return; }
      c.i32(0); f(); c.mem(tipoRanura(s) === 'f64' ? O.f64_store : O.i32_store, tipoRanura(s) === 'f64' ? 3 : 2, dirRanura(s));
    }
    // Copia entre local y memoria (prólogo, llamadas, salidas).
    // marcar: el guardado está en el tramo recto (no dentro de una rama que sale)
    guardarRanura(s, marcar) {
      if (this.loc[s] < 0 || this.limpio.has(s) || this.pendiente.has(s)) return;
      const c = this.c; c.i32(0); c.get(this.loc[s]);
      c.mem(tipoRanura(s) === 'f64' ? O.f64_store : O.i32_store, tipoRanura(s) === 'f64' ? 3 : 2, dirRanura(s));
      if (marcar) this.limpio.add(s);
    }
    cargarRanura(s) {
      if (this.loc[s] < 0) return;
      this.limpio.add(s);
      const c = this.c; c.i32(0);
      c.mem(tipoRanura(s) === 'f64' ? O.f64_load : O.i32_load, tipoRanura(s) === 'f64' ? 3 : 2, dirRanura(s));
      c.set(this.loc[s]);
    }
    memI32(off) { this.c.i32(0); this.c.mem(O.i32_load, 2, M.ESTADO + off); }
    ponMemI32(off, f) { this.c.i32(0); f(); this.c.mem(O.i32_store, 2, M.ESTADO + off); }

    // --- utilidades de pila
    bs32() { // intercambia los bytes de la i32 de la cima
      const c = this.c, t = this.t('i32');
      c.tee(t); c.i32(8); c.op(O.i32_rotl); c.i32(0x00FF00FF); c.op(O.i32_and);
      c.get(t); c.i32(8); c.op(O.i32_rotr); c.i32(0xFF00FF00 | 0); c.op(O.i32_and); c.op(O.i32_or);
    }
    bs16() { // 16 bits sin signo en la cima
      const c = this.c, t = this.t('i32');
      c.tee(t); c.i32(0xFF); c.op(O.i32_and); c.i32(8); c.op(O.i32_shl); c.get(t); c.i32(8); c.op(O.i32_shr_u); c.op(O.i32_or);
    }
    bs64() {
      const c = this.c, t = this.t('i64');
      c.tee(t); c.i64(8); c.op(O.i64_shr_u); c.i64(0x00FF00FF00FF00FFn); c.op(O.i64_and);
      c.get(t); c.i64(0x00FF00FF00FF00FFn); c.op(O.i64_and); c.i64(8); c.op(O.i64_shl); c.op(O.i64_or);
      c.tee(t); c.i64(16); c.op(O.i64_shr_u); c.i64(0x0000FFFF0000FFFFn); c.op(O.i64_and);
      c.get(t); c.i64(0x0000FFFF0000FFFFn); c.op(O.i64_and); c.i64(16); c.op(O.i64_shl); c.op(O.i64_or);
      c.i64(32); c.op(O.i64_rotl);
    }
    fround() { this.c.op(O.f32_demote_f64); this.c.op(O.f64_promote_f32); }
    force25() { // doble en la cima -> doble con la mantisa redondeada a 25 bits (Force25Bit)
      const c = this.c, t = this.t('i64');
      c.op(O.i64_reinterpret_f64); c.tee(t); c.i64(-0x8000000n); c.op(O.i64_and);   // 0xFFFFFFFFF8000000
      c.get(t); c.i64(0x08000000n); c.op(O.i64_and); c.op(O.i64_add); c.op(O.f64_reinterpret_i64);
    }
    // Pone el resultado de select(8, select(4, 2, a>b), a<b) | so con a y b en locales i32.
    crCompara(ta, tb, signo) {
      const c = this.c;
      c.i32(8); c.i32(4); c.i32(2); c.get(ta); c.get(tb); c.op(signo ? O.i32_gt_s : O.i32_gt_u); c.op(O.select);
      c.get(ta); c.get(tb); c.op(signo ? O.i32_lt_s : O.i32_lt_u); c.op(O.select);
      this.R(S.SO); c.op(O.i32_or);
    }
    cr0(tv) { // CR0 según el valor del local tv
      const c = this.c;
      this.W(S.CR, () => { c.i32(8); c.i32(4); c.i32(2); c.get(tv); c.i32(0); c.op(O.i32_gt_s); c.op(O.select);
        c.get(tv); c.i32(0); c.op(O.i32_lt_s); c.op(O.select); this.R(S.SO); c.op(O.i32_or); });
    }
    ponOv(tov) { // OV = tov; SO |= tov
      const c = this.c;
      this.W(S.OV, () => c.get(tov));
      this.W(S.SO, () => { this.R(S.SO); c.get(tov); c.op(O.i32_or); });
    }
    // Base de una forma D: { base: local con la dirección (o null si es la constante off), off }.
    // Con desplazamiento positivo, la base es rA y el desplazamiento va en la instrucción.
    baseD(ra, simm) {
      if (ra === 0) return { base: null, off: simm };
      const c = this.c, t = this.t('i32');
      this.R(ra); if (simm < 0) { c.i32(simm); c.op(O.i32_add); }
      c.set(t); if (BASE_RAM.has(ra)) this.segura = t;
      return { base: t, off: simm < 0 ? 0 : simm };
    }
    // EA completa (sin enmascarar) a un local.
    eaD(ra, simm, forzarRa) {
      const c = this.c, t = this.t('i32');
      if (ra === 0 && !forzarRa) c.i32(simm); else { this.R(ra); if (simm) { c.i32(simm); c.op(O.i32_add); } }
      c.set(t); if (ra !== 0 && BASE_RAM.has(ra)) this.segura = t;
      return t;
    }
    eaX(ra, rb, forzarRa) {
      const c = this.c, t = this.t('i32');
      if (ra === 0 && !forzarRa) this.R(rb); else { this.R(ra); this.R(rb); c.op(O.i32_add); }
      c.set(t); return t;
    }
    enmascarar(t) { const c = this.c; c.get(t); c.i32(M.RAM_MASK); c.op(O.i32_and); }
    // Pone en la pila (i32) si la dirección del local t no es RAM: el hardware (0xCC...), la caché
    // bloqueada (0xE0...) y, desde la v0.81.11, lo que no tiene el bit alto (0x0xxxxxxx a 0x7xxxxxxx).
    // Sin MMU, Dolphin no traduce esas direcciones: avisa, lee 0 y no escribe. Antes iban a la RAM
    // física: un puntero nulo leía «GFZE» (la cabecera del disco) en lugar de 0 y F-Zero GX se colgaba.
    noRam(t) { const c = this.c; c.get(t); c.i32(0x80000000 | 0); c.op(O.i32_xor); c.i32((M.MMIO | 0x80000000) | 0); c.op(O.i32_and); }
    // Acceso a la memoria del Gekko en base + off (off >= 0) con resultado de tipo tipo (VACIO, I32, I64).
    // rapido(o): con la dirección física en la pila, el acceso con desplazamiento o.
    // lento(): con la EA completa en la pila, el acceso por las importaciones (MMIO).
    acc(base, off, tipo, rapido, lento) {
      const c = this.c;
      if (base === null) {   // dirección constante
        const ea = off | 0;
        if (this.ctx.mmio && ((ea & M.MMIO) || ea >= 0)) { c.i32(ea); lento(); } else { c.i32(ea & M.RAM_MASK); rapido(M.RAM); }
        return;
      }
      if (!this.ctx.mmio || base === this.segura) { this.enmascarar(base); rapido(off + M.RAM); return; }
      this.noRam(base); c.si(tipo);
      c.get(base); if (off) { c.i32(off); c.op(O.i32_add); } lento();
      c.sino();
      this.enmascarar(base); rapido(off + M.RAM);
      c.fin();
    }

    // Cargas y guardados de enteros: tam = 'w'|'h'|'ha'|'b'|'wbr'|'hbr'
    cargarEn(tam, base, off) {
      const c = this.c;
      this.acc(base, off, I32, (o) => {
        switch (tam) {
          case 'w': c.mem(O.i32_load, 2, o); this.bs32(); break;
          case 'h': c.mem(O.i32_load16_u, 1, o); this.bs16(); break;
          case 'ha': c.mem(O.i32_load16_u, 1, o); this.bs16(); c.op(O.i32_extend16_s); break;
          case 'b': c.mem(O.i32_load8_u, 0, o); break;
          case 'wbr': c.mem(O.i32_load, 2, o); break;
          case 'hbr': c.mem(O.i32_load16_u, 1, o); break;
        }
      }, () => {
        c.i32(BYTES[tam]); c.llamar(this.ctx.imp.mmioL);
        if (tam === 'ha') c.op(O.i32_extend16_s); else if (tam === 'wbr') this.bs32(); else if (tam === 'hbr') this.bs16();
      });
    }
    cargarD(tam, ra, simm) { const { base, off } = this.baseD(ra, simm); this.cargarEn(tam, base, off); }
    guardarEn(tam, base, off, valor) {
      const c = this.c;
      this.acc(base, off, VACIO, (o) => {
        valor();
        switch (tam) {
          case 'w': this.bs32(); c.mem(O.i32_store, 2, o); break;
          case 'h': this.bs16pre(); c.mem(O.i32_store16, 1, o); break;
          case 'b': c.mem(O.i32_store8, 0, o); break;
          case 'wbr': c.mem(O.i32_store, 2, o); break;
          case 'hbr': c.mem(O.i32_store16, 1, o); break;
        }
      }, () => {
        valor();
        if (tam === 'wbr') this.bs32(); else if (tam === 'hbr') this.bs16pre();
        c.i32(BYTES[tam]); c.llamar(this.ctx.imp.mmioE);
      });
    }
    bs16pre() { // valor de 32 bits en la cima: intercambia los dos bytes bajos (los altos dan igual)
      const c = this.c, t = this.t('i32');
      c.tee(t); c.i32(8); c.op(O.i32_shl); c.get(t); c.i32(8); c.op(O.i32_shr_u); c.i32(0xFF); c.op(O.i32_and); c.op(O.i32_or);
    }

    // rD = a + b + cin, como Gekko.suma del intérprete de referencia.
    suma(rd, fa, fb, cin, ponCa, oe, rc) {
      const c = this.c;
      const ta = this.t('i32'), tb = this.t('i32'), tr = this.t('i32');
      fa(); c.set(ta); fb(); c.set(tb);
      if (!ponCa && cin !== 'ca') {
        c.get(ta); c.get(tb); c.op(O.i32_add); if (cin) { c.i32(cin); c.op(O.i32_add); } c.set(tr);
      } else {
        const tl = this.t('i64');
        c.get(ta); c.op(O.i64_extend_i32_u); c.get(tb); c.op(O.i64_extend_i32_u); c.op(O.i64_add);
        if (cin === 'ca') { this.R(S.CA); c.op(O.i64_extend_i32_u); c.op(O.i64_add); }
        else if (cin) { c.i64(cin); c.op(O.i64_add); }
        c.tee(tl); c.op(O.i32_wrap_i64); c.set(tr);
        if (ponCa) this.W(S.CA, () => { c.get(tl); c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); });
      }
      this.W(rd, () => c.get(tr));
      if (oe) {
        const to = this.t('i32');
        c.get(ta); c.get(tr); c.op(O.i32_xor); c.get(tb); c.get(tr); c.op(O.i32_xor); c.op(O.i32_and); c.i32(31); c.op(O.i32_shr_u); c.set(to);
        this.ponOv(to);
      }
      if (rc) this.cr0(tr);
    }
    // Escribe el resultado de f en el GPR r y pone CR0 si rc.
    gprRc(r, rc, f) {
      const c = this.c;
      if (!rc) { this.W(r, f); return; }
      const t = this.t('i32'); f(); c.set(t); this.W(r, () => c.get(t)); this.cr0(t);
    }
    // FPR: escribe ps0 y ps1 con el mismo valor redondeado a simple.
    ponSimple(d, f) {
      const c = this.c, t = this.t('f64');
      f(); this.fround(); c.set(t);
      this.W(S.F0 + d, () => c.get(t)); this.W(S.F1 + d, () => c.get(t));
    }
    // Paired: calcula los dos valores (antes de escribir nada) y los redondea a simple.
    pon2(d, f0, f1, sinRedondeo) {
      const c = this.c, t0 = this.t('f64'), t1 = this.t('f64');
      f0(); if (!sinRedondeo) this.fround(); c.set(t0);
      f1(); if (!sinRedondeo) this.fround(); c.set(t1);
      this.W(S.F0 + d, () => c.get(t0)); this.W(S.F1 + d, () => c.get(t1));
    }
    // FPSCR = f() con VX y FEX recalculados (FPSCRUpdated y UpdateFPExceptionSummary de Dolphin)
    cambiarFpscr(f) {
      const c = this.c, t = this.t('i32');
      f(); c.set(t);
      c.get(t); c.i32(~FPSCR_VX); c.op(O.i32_and); c.i32(FPSCR_VX); c.i32(0); c.get(t); c.i32(FPSCR_VX_ANY); c.op(O.i32_and); c.op(O.select); c.op(O.i32_or); c.set(t);
      c.get(t); c.i32(~FPSCR_FEX); c.op(O.i32_and); c.i32(FPSCR_FEX); c.i32(0);
      c.get(t); c.i32(22); c.op(O.i32_shr_u); c.get(t); c.op(O.i32_and); c.i32(FPSCR_ANY_E); c.op(O.i32_and); c.op(O.select); c.op(O.i32_or); c.set(t);
      this.ponMemI32(M.FPSCR, () => c.get(t));
    }
    fcmp(crf, fa, fb) {
      const c = this.c, ta = this.t('f64'), tb = this.t('f64');
      fa(); c.set(ta); fb(); c.set(tb);
      this.W(S.CR + crf, () => {
        c.i32(8); c.i32(4); c.i32(2); c.i32(1); c.get(ta); c.get(tb); c.op(O.f64_eq); c.op(O.select);
        c.get(ta); c.get(tb); c.op(O.f64_gt); c.op(O.select); c.get(ta); c.get(tb); c.op(O.f64_lt); c.op(O.select);
      });
    }
    // NaN como el Gekko (algoritmo del Interpreter de Dolphin): con el resultado en la pila y los
    // operandos en los locales ops (en el orden de la instrucción: frA, frB, frC), si el resultado
    // es NaN, el primer operando NaN silenciado o, si ninguno lo es, 0x7FF8000000000000 (en
    // WebAssembly el NaN que sale de operandos normales puede llevar cualquier signo).
    nanPpc(ops) {
      if (this.ctx.nanPpc === false) return;   // opción: el NaN que dé el motor (más rápido)
      const c = this.c, t = this.t('f64');
      c.tee(t); c.get(t); c.op(O.f64_ne);
      c.si(0x7C);
      c.i64(0x7FF8000000000000n); c.op(O.f64_reinterpret_i64); c.set(t);
      for (let i = ops.length - 1; i >= 0; i--) {
        const x = ops[i];
        c.get(x); c.op(O.i64_reinterpret_f64); c.i64(0x0008000000000000n); c.op(O.i64_or); c.op(O.f64_reinterpret_i64);
        c.get(t); c.get(x); c.get(x); c.op(O.f64_ne); c.op(O.select); c.set(t);
      }
      c.get(t);
      c.sino(); c.get(t); c.fin();
    }
    // a op b con el NaN del Gekko
    bin(fa, fb, op) {
      const c = this.c, ta = this.t('f64'), tb = this.t('f64');
      fa(); c.set(ta); fb(); c.set(tb); c.get(ta); c.get(tb); c.op(op); this.nanPpc([ta, tb]);
    }
    // fma(a, c, b) (con -b si neg) llamando a la ayuda importada; s = simple.
    fma(fa, fc, fb, simple, negB, negar) {
      const c = this.c;
      const ta = this.t('f64'), tc = this.t('f64'), tb = this.t('f64'), tb0 = negB ? this.t('f64') : tb;
      fa(); c.set(ta); fc(); c.set(tc); fb(); if (negB) { c.tee(tb0); c.op(O.f64_neg); } c.set(tb);
      if (!this.ctx.fmaRapida) {
        c.get(ta); c.get(tc); c.get(tb);
        c.llamar(simple ? this.ctx.imp.fmaS : this.ctx.imp.fmaD);
      } else {
        // Camino rápido: si a y c tienen como mucho 26 bits de mantisa, a*c es exacto en doble y
        // a*c+b redondea una sola vez, igual que la fma. Si no (o en un empate en simple), la ayuda.
        const tp = this.t('f64'), trr = this.t('f64');
        c.get(ta); c.get(tc); c.op(O.f64_mul); c.set(tp);
        c.get(ta); c.op(O.i64_reinterpret_f64); c.get(tc); c.op(O.i64_reinterpret_f64); c.op(O.i64_or);
        c.i64(0x7FFFFFFn); c.op(O.i64_and); c.op(O.i64_eqz);
        c.get(tp); c.op(O.f64_abs); c.f64c(2 ** 1000); c.op(O.f64_lt); c.op(O.i32_and);
        c.get(tp); c.op(O.f64_abs); c.f64c(2 ** -900); c.op(O.f64_ge);
        c.get(ta); c.f64c(0); c.op(O.f64_eq); c.op(O.i32_or); c.get(tc); c.f64c(0); c.op(O.f64_eq); c.op(O.i32_or);
        c.op(O.i32_and);
        const tk = this.t('i32');
        c.set(tk);
        if (simple) {   // empate en simple: a la ayuda
          c.get(tk); c.si();
          c.get(tp); c.get(tb); c.op(O.f64_add); c.tee(trr);
          c.op(O.i64_reinterpret_f64); c.i64(0x1FFFFFFFn); c.op(O.i64_and); c.i64(0x10000000n); c.op(O.i64_ne); c.set(tk);
          c.fin();
        }
        c.get(tk);
        c.si(0x7C);
        if (simple) { c.get(trr); c.op(O.f32_demote_f64); c.op(O.f64_promote_f32); }
        else { c.get(tp); c.get(tb); c.op(O.f64_add); }
        c.sino();
        c.get(ta); c.get(tc); c.get(tb); c.llamar(simple ? this.ctx.imp.fmaS : this.ctx.imp.fmaD);
        c.fin();
      }
      this.nanPpc([ta, tb0, tc]);   // con b sin cambiar de signo, como Dolphin
      if (negar) { // -t salvo NaN
        const t = this.t('f64');
        c.tee(t); c.get(t); c.op(O.f64_neg); c.get(t); c.get(t); c.op(O.f64_ne); c.op(O.select);
      }
    }
    f25(f) { return () => { f(); this.force25(); }; }
    F0(i) { return () => this.R(S.F0 + i); }
    F1(i) { return () => this.R(S.F1 + i); }
    // Bit de CR (0 o 1) en la pila.
    bitCr(bi) {
      const c = this.c;
      this.R(S.CR + (bi >> 2)); c.i32(3 - (bi & 3)); c.op(O.i32_shr_u); c.i32(1); c.op(O.i32_and);
    }
    // fctiw / fctiwz
    fctiw(d, b, truncar) {
      const c = this.c, tb = this.t('f64'), tv = this.t('i32');
      this.R(S.F0 + b); c.set(tb);
      c.i32(0x80000000 | 0);
      c.get(tb);
      if (!truncar) {
        // fctiw redondea según FPSCR[RN], como ConvertToInteger de Dolphin: 0 al más cercano (pares),
        // 1 hacia cero, 2 hacia +inf y 3 hacia -inf (floor de F-Zero GX con mtfsb1 30 y 31)
        const rn = this.t('i32');
        this.memI32(M.FPSCR); c.i32(3); c.op(O.i32_and); c.set(rn);
        c.op(O.f64_floor); c.get(tb); c.op(O.f64_ceil); c.get(rn); c.i32(1); c.op(O.i32_and); c.op(O.select);
        c.get(tb); c.op(O.f64_trunc); c.get(tb); c.op(O.f64_nearest); c.get(rn); c.i32(1); c.op(O.i32_and); c.op(O.select);
        c.get(rn); c.i32(2); c.op(O.i32_and); c.op(O.select);
      }
      c.u8(0xFC); c.u32(2);   // i32.trunc_sat_f64_s
      c.get(tb); c.get(tb); c.op(O.f64_ne); c.op(O.select); c.set(tv);
      this.W(S.F0 + d, () => {
        // palabra alta: 0xFFF80001 si el resultado es 0 y b es negativo (o -0)
        c.i64(0xFFF80001n << 32n); c.i64(0xFFF80000n << 32n);
        c.get(tv); c.op(O.i32_eqz); c.get(tb); c.op(O.i64_reinterpret_f64); c.i64(0); c.op(O.i64_lt_s); c.op(O.i32_and);
        c.op(O.select);   // select(a, b, cond) da a si cond
        c.get(tv); c.op(O.i64_extend_i32_u); c.op(O.i64_or); c.op(O.f64_reinterpret_i64);
      });
    }

    // ------------------------------------------------------------ una instrucción (no de salto)
    // Con this.fprf (funciones que leen el FPSCR con mcrfs o mffs, como las de matemáticas de F-Zero GX),
    // las instrucciones de coma flotante ponen FPRF y las comparaciones FPCC, como el Interpreter de
    // Dolphin; en el resto no se calcula (nadie lo lee antes de que otra lo cambie).
    // mftb y mfspr de TL o TU (v0.81.14): el registro de tiempo como SystemTimers::GetFakeTimeBase de Dolphin,
    // TB = inicio + (global_timer + slice_length - ciclos que quedan - ticks del inicio) / 12, con los ciclos que
    // quedan en el local de la cuenta (dc); como Dolphin, lo deja también en TL y TU. Sin overclock (lo mira el
    // núcleo al dar el reloj). En el análisis no hay cuenta: vale cualquier local (el código no se usa).
    tiempoBase(rd, n) {
      if (n !== 268 && n !== 269) return false;
      const c = this.c, tb = this.t('i64'), dc = this.dc !== undefined ? this.dc : 0;
      c.i32(0); c.mem(O.i64_load, 3, M.RELOJ);
      c.i32(0); c.mem(O.i32_load, 2, M.RELOJ + 8); c.op(O.i64_extend_i32_s); c.op(O.i64_add);
      c.get(dc); c.op(O.i64_extend_i32_s); c.op(O.i64_sub);
      c.i32(0); c.mem(O.i64_load, 3, M.RELOJ + 24); c.op(O.i64_sub);
      c.i64(12); c.op(O.i64_div_u);
      c.i32(0); c.mem(O.i64_load, 3, M.RELOJ + 16); c.op(O.i64_add);
      c.set(tb);
      c.i32(0); c.get(tb); c.mem(O.i64_store, 2, sprDir(268));
      this.W(rd, () => { c.get(tb); if (n === 269) { c.i64(32); c.op(O.i64_shr_u); } c.op(O.i32_wrap_i64); });
      return true;
    }
    instr(d) {
      if (!this.fprf) return this.instrBase(d);
      const clase = FPRF_OPS[d.n];
      if (clase === undefined) return this.instrBase(d);
      if (!this.instrBase(d)) return false;
      const c = this.c;
      if (clase === 'cmp') {   // FPCC = el resultado de la comparación (FL, FG, FE, FU)
        const t = this.t('i32');
        this.R(S.CR + d.crf); c.i32(12); c.op(O.i32_shl); c.set(t);
        this.ponMemI32(M.FPSCR, () => { this.memI32(M.FPSCR); c.i32(~FPCC_MASK); c.op(O.i32_and); c.get(t); c.op(O.i32_or); });
        return true;
      }
      // Clase del resultado (Common::ClassifyFloat y ClassifyDouble): u, la palabra con el signo y el
      // exponente; m, la mantisa (distinta de 0 o no)
      const u = this.t('i32'), m = this.t('i32'), e = this.t('i32'), s = this.t('i32'), k = this.t('i32');
      let EXP;
      if (clase === 'd') {
        const b = this.t('i64');
        this.R(S.F0 + d.rd); c.op(O.i64_reinterpret_f64); c.set(b);
        c.get(b); c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.set(u);
        c.get(u); c.i32(0xFFFFF); c.op(O.i32_and); c.get(b); c.op(O.i32_wrap_i64); c.op(O.i32_or); c.set(m);
        EXP = 0x7FF00000;
      } else {
        this.R((clase === 's1' ? S.F1 : S.F0) + d.rd); c.op(O.f32_demote_f64); c.op(O.i32_reinterpret_f32); c.set(u);
        c.get(u); c.i32(0x7FFFFF); c.op(O.i32_and); c.set(m);
        EXP = 0x7F800000;
      }
      c.get(u); c.i32(31); c.op(O.i32_shr_u); c.set(s);
      c.get(u); c.i32(EXP); c.op(O.i32_and); c.set(e);
      // normal: NN (8) o PN (4)
      c.i32(8); c.i32(4); c.get(s); c.op(O.select);
      // con mantisa: QNAN (0x11) si hay exponente, ND (0x18) o PD (0x14) si no
      c.i32(0x11); c.i32(0x18); c.i32(0x14); c.get(s); c.op(O.select); c.get(e); c.op(O.select);
      // sin mantisa: NINF (9) o PINF (5) si hay exponente, NZ (0x12) o PZ (2) si no
      c.i32(9); c.i32(5); c.get(s); c.op(O.select); c.i32(0x12); c.i32(2); c.get(s); c.op(O.select); c.get(e); c.op(O.select);
      c.get(m); c.op(O.select);
      c.get(e); c.i32(0); c.op(O.i32_ne); c.get(e); c.i32(EXP); c.op(O.i32_ne); c.op(O.i32_and);
      c.op(O.select);
      c.i32(12); c.op(O.i32_shl); c.set(k);
      this.ponMemI32(M.FPSCR, () => { this.memI32(M.FPSCR); c.i32(~FPRF_MASK); c.op(O.i32_and); c.get(k); c.op(O.i32_or); });
      return true;
    }
    instrBase(d) {
      this.liberarTemporales(); this.segura = -1;
      const c = this.c, ctx = this.ctx;
      const { rd, ra, rb, simm, uimm } = d;
      const gp = (r) => () => this.R(r);
      const k = (v) => () => c.i32(v);
      const no = (f) => () => { f(); c.i32(-1); c.op(O.i32_xor); };
      switch (d.n) {
        // ---- aritmética y lógica con inmediato
        case 'mulli': this.W(rd, () => { this.R(ra); c.i32(simm); c.op(O.i32_mul); }); return true;
        case 'subfic': this.suma(rd, no(gp(ra)), k(simm), 1, true, 0, 0); return true;
        case 'addic': this.suma(rd, gp(ra), k(simm), 0, true, 0, 0); return true;
        case 'addic.': this.suma(rd, gp(ra), k(simm), 0, true, 0, 1); return true;
        case 'addi': this.W(rd, () => { if (ra) { this.R(ra); c.i32(simm); c.op(O.i32_add); } else c.i32(simm); }); return true;
        case 'addis': this.W(rd, () => { if (ra) { this.R(ra); c.i32(uimm << 16); c.op(O.i32_add); } else c.i32(uimm << 16); }); return true;
        case 'cmpli': case 'cmpi': {
          const ta = this.t('i32'), tb = this.t('i32');
          this.R(ra); c.set(ta); c.i32(d.n === 'cmpi' ? simm : uimm); c.set(tb);
          this.W(S.CR + d.crf, () => this.crCompara(ta, tb, d.n === 'cmpi'));
          return true;
        }
        case 'ori': this.W(ra, () => { this.R(rd); c.i32(uimm); c.op(O.i32_or); }); return true;
        case 'oris': this.W(ra, () => { this.R(rd); c.i32(uimm << 16); c.op(O.i32_or); }); return true;
        case 'xori': this.W(ra, () => { this.R(rd); c.i32(uimm); c.op(O.i32_xor); }); return true;
        case 'xoris': this.W(ra, () => { this.R(rd); c.i32(uimm << 16); c.op(O.i32_xor); }); return true;
        case 'andi.': this.gprRc(ra, 1, () => { this.R(rd); c.i32(uimm); c.op(O.i32_and); }); return true;
        case 'andis.': this.gprRc(ra, 1, () => { this.R(rd); c.i32(uimm << 16); c.op(O.i32_and); }); return true;
        case 'rlwinm': this.gprRc(ra, d.Rc, () => {
          this.R(rd); if (d.sh) { c.i32(d.sh); c.op(O.i32_rotl); }
          const m = MASCARAS[d.mb * 32 + d.me]; if (m !== -1) { c.i32(m); c.op(O.i32_and); }
        }); return true;
        case 'rlwnm': this.gprRc(ra, d.Rc, () => {
          this.R(rd); this.R(rb); c.op(O.i32_rotl);
          const m = MASCARAS[d.mb * 32 + d.me]; if (m !== -1) { c.i32(m); c.op(O.i32_and); }
        }); return true;
        case 'rlwimi': this.gprRc(ra, d.Rc, () => {
          const m = MASCARAS[d.mb * 32 + d.me];
          this.R(rd); if (d.sh) { c.i32(d.sh); c.op(O.i32_rotl); } c.i32(m); c.op(O.i32_and);
          this.R(ra); c.i32(~m); c.op(O.i32_and); c.op(O.i32_or);
        }); return true;

        // ---- op 31: enteros
        case 'add': this.suma(rd, gp(ra), gp(rb), 0, false, d.oe, d.Rc); return true;
        case 'addc': this.suma(rd, gp(ra), gp(rb), 0, true, d.oe, d.Rc); return true;
        case 'adde': this.suma(rd, gp(ra), gp(rb), 'ca', true, d.oe, d.Rc); return true;
        case 'addme': this.suma(rd, gp(ra), k(-1), 'ca', true, d.oe, d.Rc); return true;
        case 'addze': this.suma(rd, gp(ra), k(0), 'ca', true, d.oe, d.Rc); return true;
        case 'subf': this.suma(rd, no(gp(ra)), gp(rb), 1, false, d.oe, d.Rc); return true;
        case 'subfc': this.suma(rd, no(gp(ra)), gp(rb), 1, true, d.oe, d.Rc); return true;
        case 'subfe': this.suma(rd, no(gp(ra)), gp(rb), 'ca', true, d.oe, d.Rc); return true;
        case 'subfme': this.suma(rd, no(gp(ra)), k(-1), 'ca', true, d.oe, d.Rc); return true;
        case 'subfze': this.suma(rd, no(gp(ra)), k(0), 'ca', true, d.oe, d.Rc); return true;
        case 'neg': this.suma(rd, no(gp(ra)), k(0), 1, false, d.oe, d.Rc); return true;
        case 'mullw': {
          const ta = this.t('i32'), tb = this.t('i32');
          this.R(ra); c.set(ta); this.R(rb); c.set(tb);
          this.gprRc(rd, d.Rc && !d.oe, () => { c.get(ta); c.get(tb); c.op(O.i32_mul); });
          if (d.oe) {
            const tp = this.t('i64'), to = this.t('i32');
            c.get(ta); c.op(O.i64_extend_i32_s); c.get(tb); c.op(O.i64_extend_i32_s); c.op(O.i64_mul); c.tee(tp);
            c.get(tp); c.op(O.i32_wrap_i64); c.op(O.i64_extend_i32_s); c.op(O.i64_ne); c.set(to);
            this.ponOv(to);
            if (d.Rc) { const tr = this.t('i32'); this.R(rd); c.set(tr); this.cr0(tr); }
          }
          return true;
        }
        case 'mulhw': this.gprRc(rd, d.Rc, () => {
          this.R(ra); c.op(O.i64_extend_i32_s); this.R(rb); c.op(O.i64_extend_i32_s); c.op(O.i64_mul);
          c.i64(32); c.op(O.i64_shr_s); c.op(O.i32_wrap_i64);
        }); return true;
        case 'mulhwu': this.gprRc(rd, d.Rc, () => {
          this.R(ra); c.op(O.i64_extend_i32_u); this.R(rb); c.op(O.i64_extend_i32_u); c.op(O.i64_mul);
          c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64);
        }); return true;
        case 'divw': case 'divwu': {
          const ta = this.t('i32'), tb = this.t('i32'), tdes = this.t('i32');
          this.R(ra); c.set(ta); this.R(rb); c.set(tb);
          if (d.n === 'divw') {
            c.get(tb); c.op(O.i32_eqz); c.get(ta); c.i32(0x80000000 | 0); c.op(O.i32_eq); c.get(tb); c.i32(-1); c.op(O.i32_eq);
            c.op(O.i32_and); c.op(O.i32_or); c.set(tdes);
          } else { c.get(tb); c.op(O.i32_eqz); c.set(tdes); }
          this.gprRc(rd, d.Rc && !d.oe, () => {
            c.get(tdes); c.si(0x7F);
            if (d.n === 'divw') { c.get(ta); c.i32(31); c.op(O.i32_shr_s); } else c.i32(0);
            c.sino(); c.get(ta); c.get(tb); c.op(d.n === 'divw' ? O.i32_div_s : O.i32_div_u); c.fin();
          });
          if (d.oe) { this.ponOv(tdes); if (d.Rc) { const tr = this.t('i32'); this.R(rd); c.set(tr); this.cr0(tr); } }
          return true;
        }
        case 'cmp': case 'cmpl': {
          const ta = this.t('i32'), tb = this.t('i32');
          this.R(ra); c.set(ta); this.R(rb); c.set(tb);
          this.W(S.CR + d.crf, () => this.crCompara(ta, tb, d.n === 'cmp'));
          return true;
        }
        case 'and': this.gprRc(ra, d.Rc, () => { this.R(rd); this.R(rb); c.op(O.i32_and); }); return true;
        case 'andc': this.gprRc(ra, d.Rc, () => { this.R(rd); this.R(rb); c.i32(-1); c.op(O.i32_xor); c.op(O.i32_and); }); return true;
        case 'or': this.gprRc(ra, d.Rc, () => { this.R(rd); if (rb !== rd) { this.R(rb); c.op(O.i32_or); } }); return true;
        case 'orc': this.gprRc(ra, d.Rc, () => { this.R(rd); this.R(rb); c.i32(-1); c.op(O.i32_xor); c.op(O.i32_or); }); return true;
        case 'xor': this.gprRc(ra, d.Rc, () => { this.R(rd); this.R(rb); c.op(O.i32_xor); }); return true;
        case 'nand': this.gprRc(ra, d.Rc, () => { this.R(rd); this.R(rb); c.op(O.i32_and); c.i32(-1); c.op(O.i32_xor); }); return true;
        case 'nor': this.gprRc(ra, d.Rc, () => { this.R(rd); this.R(rb); c.op(O.i32_or); c.i32(-1); c.op(O.i32_xor); }); return true;
        case 'eqv': this.gprRc(ra, d.Rc, () => { this.R(rd); this.R(rb); c.op(O.i32_xor); c.i32(-1); c.op(O.i32_xor); }); return true;
        case 'extsb': this.gprRc(ra, d.Rc, () => { this.R(rd); c.op(O.i32_extend8_s); }); return true;
        case 'extsh': this.gprRc(ra, d.Rc, () => { this.R(rd); c.op(O.i32_extend16_s); }); return true;
        case 'cntlzw': this.gprRc(ra, d.Rc, () => { this.R(rd); c.op(O.i32_clz); }); return true;
        case 'slw': case 'srw': {
          const tn = this.t('i32');
          this.R(rb); c.i32(63); c.op(O.i32_and); c.set(tn);
          this.gprRc(ra, d.Rc, () => {
            c.i32(0); this.R(rd); c.get(tn); c.op(d.n === 'slw' ? O.i32_shl : O.i32_shr_u);
            c.get(tn); c.i32(32); c.op(O.i32_and); c.op(O.select);   // n&32 ? 0 : x
          });
          return true;
        }
        case 'sraw': case 'srawi': {
          const tn = this.t('i32'), ts = this.t('i32'), tr = this.t('i32');
          this.R(rd); c.set(ts);
          if (d.n === 'srawi') c.i32(rb); else { this.R(rb); c.i32(63); c.op(O.i32_and); }
          c.set(tn);
          // resultado: s >> min(n, 31)
          c.get(ts); c.i32(31); c.get(tn); c.get(tn); c.i32(32); c.op(O.i32_and); c.op(O.select); c.op(O.i32_shr_s); c.set(tr);
          this.W(ra, () => c.get(tr));
          this.W(S.CA, () => {
            c.get(ts); c.i32(0); c.op(O.i32_lt_s);
            c.get(ts);
            c.i32(-1); c.i32(1); c.get(tn); c.op(O.i32_shl); c.i32(1); c.op(O.i32_sub);
            c.get(tn); c.i32(32); c.op(O.i32_and); c.op(O.select);
            c.op(O.i32_and); c.i32(0); c.op(O.i32_ne); c.op(O.i32_and);
          });
          if (d.Rc) this.cr0(tr);
          return true;
        }
        case 'mfcr': this.W(rd, () => {
          for (let f = 0; f < 8; f++) { this.R(S.CR + f); if (f < 7) { c.i32(28 - 4 * f); c.op(O.i32_shl); } if (f) c.op(O.i32_or); }
        }); return true;
        case 'mtcrf': {
          const tv = this.t('i32'); this.R(rd); c.set(tv);
          for (let f = 0; f < 8; f++) if (d.crm & (0x80 >>> f)) this.W(S.CR + f, () => { c.get(tv); c.i32(28 - 4 * f); c.op(O.i32_shr_u); c.i32(0xF); c.op(O.i32_and); });
          return true;
        }
        case 'mcrxr':
          this.W(S.CR + d.crf, () => { this.R(S.SO); c.i32(3); c.op(O.i32_shl); this.R(S.OV); c.i32(2); c.op(O.i32_shl); c.op(O.i32_or); this.R(S.CA); c.i32(1); c.op(O.i32_shl); c.op(O.i32_or); });
          this.W(S.SO, () => c.i32(0)); this.W(S.OV, () => c.i32(0)); this.W(S.CA, () => c.i32(0));
          return true;
        case 'mfmsr': this.W(rd, () => this.memI32(M.MSR)); return true;
        case 'mtmsr': this.ponMemI32(M.MSR, () => this.R(rd)); return true;
        case 'mftb': return ctx.dolphin && M.RELOJ ? this.tiempoBase(rd, d.spr) : false;
        case 'mfspr': {
          const n = d.spr;
          if (n === 1) this.W(rd, () => {
            this.R(S.SO); c.i32(31); c.op(O.i32_shl); this.R(S.OV); c.i32(30); c.op(O.i32_shl); c.op(O.i32_or);
            this.R(S.CA); c.i32(29); c.op(O.i32_shl); c.op(O.i32_or); this.memI32(M.XERB); c.op(O.i32_or);
          });
          else if (n === 8) this.W(rd, () => this.R(S.LR));
          else if (n === 9) this.W(rd, () => this.R(S.CTR));
          else if ((n === 268 || n === 269) && ctx.dolphin && M.RELOJ) return this.tiempoBase(rd, n);
          else if (ctx.dolphin && SPR_LEER_NO.has(n)) return false;   // lo calcula Dolphin al leerla
          else this.W(rd, () => { c.i32(0); c.mem(O.i32_load, 2, sprDir(n)); });
          return true;
        }
        case 'mtspr': {
          const n = d.spr;
          if (n === 1) {
            const tv = this.t('i32'); this.R(rd); c.set(tv);
            this.W(S.SO, () => { c.get(tv); c.i32(31); c.op(O.i32_shr_u); });
            this.W(S.OV, () => { c.get(tv); c.i32(30); c.op(O.i32_shr_u); c.i32(1); c.op(O.i32_and); });
            this.W(S.CA, () => { c.get(tv); c.i32(29); c.op(O.i32_shr_u); c.i32(1); c.op(O.i32_and); });
            this.ponMemI32(M.XERB, () => { c.get(tv); c.i32(0xFF7F); c.op(O.i32_and); });
          } else if (n === 8) this.W(S.LR, () => this.R(rd));
          else if (n === 9) this.W(S.CTR, () => this.R(rd));
          else if (ctx.dolphin && !SPR_ESCRIBIR.has(n)) return false;   // con efectos: Dolphin (HID, BAT, DMA, DEC...)
          else { c.i32(0); this.R(rd); c.mem(O.i32_store, 2, sprDir(n)); }
          return true;
        }
        // ---- cargas y guardados de enteros
        case 'lwz': case 'lbz': case 'lhz': case 'lha': {
          const tam = { lwz: 'w', lbz: 'b', lhz: 'h', lha: 'ha' }[d.n];
          this.W(rd, () => this.cargarD(tam, ra, simm));
          return true;
        }
        case 'lwzu': case 'lbzu': case 'lhzu': case 'lhau': {
          const tam = { lwzu: 'w', lbzu: 'b', lhzu: 'h', lhau: 'ha' }[d.n];
          const te = this.eaD(ra, simm, true);
          this.W(rd, () => this.cargarEn(tam, te, 0));
          this.W(ra, () => c.get(te));
          return true;
        }
        case 'stw': case 'stb': case 'sth': {
          const tam = { stw: 'w', stb: 'b', sth: 'h' }[d.n];
          const { base, off } = this.baseD(ra, simm);
          this.guardarEn(tam, base, off, () => this.R(rd));
          return true;
        }
        case 'stwu': case 'stbu': case 'sthu': {
          const tam = { stwu: 'w', stbu: 'b', sthu: 'h' }[d.n];
          const te = this.eaD(ra, simm, true);
          this.guardarEn(tam, te, 0, () => this.R(rd));
          this.W(ra, () => c.get(te));
          return true;
        }
        case 'lmw': case 'stmw': {
          const te = this.eaD(ra, simm);
          const tm = this.t('i32');
          const conM = this.ctx.mmio && !BASE_RAM.has(ra);
          if (conM) {   // fuera de la RAM: palabra a palabra por las importaciones
            this.noRam(te); c.si();
            for (let r = rd, o = 0; r < 32; r++, o += 4) {
              if (d.n === 'lmw') this.W(r, () => { c.get(te); c.i32(o); c.op(O.i32_add); c.i32(4); c.llamar(this.ctx.imp.mmioL); });
              else { c.get(te); c.i32(o); c.op(O.i32_add); this.R(r); c.i32(4); c.llamar(this.ctx.imp.mmioE); }
            }
            c.sino();
          }
          this.enmascarar(te); c.set(tm);
          for (let r = rd, o = 0; r < 32; r++, o += 4) {
            if (d.n === 'lmw') this.W(r, () => { c.get(tm); c.mem(O.i32_load, 2, o + M.RAM); this.bs32(); });
            else { c.get(tm); this.R(r); this.bs32(); c.mem(O.i32_store, 2, o + M.RAM); }
          }
          if (conM) c.fin();
          return true;
        }
        case 'lwzx': case 'lbzx': case 'lhzx': case 'lhax': case 'lwbrx': case 'lhbrx': {
          const tam = { lwzx: 'w', lbzx: 'b', lhzx: 'h', lhax: 'ha', lwbrx: 'wbr', lhbrx: 'hbr' }[d.n];
          const te = this.eaX(ra, rb);
          this.W(rd, () => this.cargarEn(tam, te, 0));
          return true;
        }
        case 'lwzux': case 'lbzux': case 'lhzux': case 'lhaux': {
          const tam = { lwzux: 'w', lbzux: 'b', lhzux: 'h', lhaux: 'ha' }[d.n];
          const te = this.eaX(ra, rb, true);
          this.W(rd, () => this.cargarEn(tam, te, 0));
          this.W(ra, () => c.get(te));
          return true;
        }
        case 'stwx': case 'stbx': case 'sthx': case 'stwbrx': case 'sthbrx': {
          const tam = { stwx: 'w', stbx: 'b', sthx: 'h', stwbrx: 'wbr', sthbrx: 'hbr' }[d.n];
          const te = this.eaX(ra, rb);
          this.guardarEn(tam, te, 0, () => this.R(rd));
          return true;
        }
        case 'stwux': case 'stbux': case 'sthux': {
          const tam = { stwux: 'w', stbux: 'b', sthux: 'h' }[d.n];
          const te = this.eaX(ra, rb, true);
          this.guardarEn(tam, te, 0, () => this.R(rd));
          this.W(ra, () => c.get(te));
          return true;
        }
        case 'dcbz': {
          const te = this.eaX(ra, rb);
          const tm = this.t('i32');
          if (this.ctx.mmio) { this.noRam(te); c.si(); c.get(te); c.i32(~31); c.op(O.i32_and); c.i32(0); c.i32(32); c.llamar(this.ctx.imp.mmioE); c.sino(); }
          c.get(te); c.i32(~31 & M.RAM_MASK); c.op(O.i32_and); c.set(tm);
          for (let o = 0; o < 32; o += 8) { c.get(tm); c.i64(0); c.mem(O.i64_store, 3, o + M.RAM); }
          if (this.ctx.mmio) c.fin();
          return true;
        }
        case 'nop': if (ctx.dolphin && d.xo === 982) return false; return true;   // icbi: Dolphin invalida su caché
        case 'isync': return true;

        // ---- coma flotante: cargas y guardados
        case 'lfs': case 'lfsu': case 'lfsx': case 'lfsux': {
          const upd = d.n === 'lfsu' || d.n === 'lfsux', x = d.n === 'lfsx' || d.n === 'lfsux';
          const te = x ? this.eaX(ra, rb, upd) : this.eaD(ra, simm, upd);
          const tv = this.t('f64');
          this.acc(te, 0, I32, (o) => { c.mem(O.i32_load, 2, o); this.bs32(); }, () => { c.i32(4); c.llamar(ctx.imp.mmioL); });
          c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32); c.set(tv);
          this.W(S.F0 + rd, () => c.get(tv)); this.W(S.F1 + rd, () => c.get(tv));
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }
        case 'lfd': case 'lfdu': case 'lfdx': case 'lfdux': {
          const upd = d.n === 'lfdu' || d.n === 'lfdux', x = d.n === 'lfdx' || d.n === 'lfdux';
          const te = x ? this.eaX(ra, rb, upd) : this.eaD(ra, simm, upd);
          this.W(S.F0 + rd, () => {
            this.acc(te, 0, I64, (o) => { c.mem(O.i64_load, 3, o); this.bs64(); }, () => {
              const tq = this.t('i32');
              c.tee(tq); c.i32(4); c.llamar(ctx.imp.mmioL); c.op(O.i64_extend_i32_u); c.i64(32); c.op(O.i64_shl);
              c.get(tq); c.i32(4); c.op(O.i32_add); c.i32(4); c.llamar(ctx.imp.mmioL); c.op(O.i64_extend_i32_u); c.op(O.i64_or);
            });
            c.op(O.f64_reinterpret_i64);
          });
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }
        case 'stfs': case 'stfsu': case 'stfsx': case 'stfsux': {
          const upd = d.n === 'stfsu' || d.n === 'stfsux', x = d.n === 'stfsx' || d.n === 'stfsux';
          const te = x ? this.eaX(ra, rb, upd) : this.eaD(ra, simm, upd);
          const simple = () => { this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); c.i32(0); c.llamar(ctx.ayu.cvt); };
          this.acc(te, 0, VACIO, (o) => { simple(); this.bs32(); c.mem(O.i32_store, 2, o); }, () => { simple(); c.i32(4); c.llamar(ctx.imp.mmioE); });
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }
        case 'stfd': case 'stfdu': case 'stfdx': case 'stfdux': {
          const upd = d.n === 'stfdu' || d.n === 'stfdux', x = d.n === 'stfdx' || d.n === 'stfdux';
          const te = x ? this.eaX(ra, rb, upd) : this.eaD(ra, simm, upd);
          this.acc(te, 0, VACIO, (o) => { this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); this.bs64(); c.mem(O.i64_store, 3, o); }, () => {
            const tq = this.t('i32');
            c.tee(tq); this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.i32(4); c.llamar(ctx.imp.mmioE);
            c.get(tq); c.i32(4); c.op(O.i32_add); this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); c.op(O.i32_wrap_i64); c.i32(4); c.llamar(ctx.imp.mmioE);
          });
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }
        case 'stfiwx': {
          const te = this.eaX(ra, rb);
          const bajo = () => { this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); c.op(O.i32_wrap_i64); };
          this.acc(te, 0, VACIO, (o) => { bajo(); this.bs32(); c.mem(O.i32_store, 2, o); }, () => { bajo(); c.i32(4); c.llamar(ctx.imp.mmioE); });
          return true;
        }
        case 'psq_l': case 'psq_lu': case 'psq_lx': case 'psq_lux': case 'psq_st': case 'psq_stu': case 'psq_stx': case 'psq_stux': {
          const upd = d.n.endsWith('u') || d.n.endsWith('ux'), x = d.n.endsWith('x');
          const te = x ? this.eaX(ra, rb, upd) : this.eaD(ra, d.d12, upd);
          const tg = this.t('i32');
          c.i32(0); c.mem(O.i32_load, 2, sprDir(912 + d.i)); c.set(tg);
          if (d.n.startsWith('psq_l')) {
            const t1 = this.t('f64'), t0 = this.t('f64');
            if (ctx.gqrRapido) {   // tipo 0 (float): en línea; el resto, la ayuda
              const ta = this.t('i32'), tt = this.t('i32');
              c.get(tg); c.i32(0x70000); c.op(O.i32_and);
              if (ctx.mmio) { this.noRam(te); c.op(O.i32_or); }   // fuera de la RAM: la ayuda
              c.op(O.i32_eqz); c.si();
              c.get(te); c.i32(M.RAM_MASK); c.op(O.i32_and); c.tee(ta); c.mem(O.i32_load, 2, M.RAM);
              this.bs32(); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32); c.set(t0);
              if (d.w) { c.f64c(1); c.set(t1); }
              else { c.get(ta); c.mem(O.i32_load, 2, M.RAM + 4); this.bs32(); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32); c.set(t1); }
              void tt;
              c.sino();
            }
            c.get(te); c.get(tg); c.i32(d.w); c.llamar(ctx.ayu.psqL);
            c.set(t1); c.set(t0);
            if (ctx.gqrRapido) c.fin();
            this.W(S.F0 + rd, () => c.get(t0)); this.W(S.F1 + rd, () => c.get(t1));
          } else {
            if (ctx.gqrRapido) {
              const ta = this.t('i32');
              c.get(tg); c.i32(7); c.op(O.i32_and);
              if (ctx.mmio) { this.noRam(te); c.op(O.i32_or); }
              c.op(O.i32_eqz); c.si();
              c.get(te); c.i32(M.RAM_MASK); c.op(O.i32_and); c.tee(ta);
              this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); c.i32(1); c.llamar(ctx.ayu.cvt); this.bs32(); c.mem(O.i32_store, 2, M.RAM);
              if (!d.w) { c.get(ta); this.R(S.F1 + rd); c.op(O.i64_reinterpret_f64); c.i32(1); c.llamar(ctx.ayu.cvt); this.bs32(); c.mem(O.i32_store, 2, M.RAM + 4); }
              c.sino();
            }
            c.get(te); c.get(tg); c.i32(d.w); this.R(S.F0 + rd); this.R(S.F1 + rd); c.llamar(ctx.ayu.psqSt);
            if (ctx.gqrRapido) c.fin();
          }
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }

        // ---- op 19: CR
        case 'mcrf': this.W(S.CR + (rd >> 2), () => this.R(S.CR + (ra >> 2))); return true;
        case 'crand': case 'crandc': case 'creqv': case 'crnand': case 'crnor': case 'cror': case 'crorc': case 'crxor': {
          const ta = this.t('i32'), tb = this.t('i32');
          this.bitCr(ra); c.set(ta); this.bitCr(rb); c.set(tb);
          const f = rd >> 2, sh = 3 - (rd & 3);
          this.W(S.CR + f, () => {
            this.R(S.CR + f); c.i32(~(1 << sh)); c.op(O.i32_and);
            c.get(ta); c.get(tb);
            switch (d.n) {
              case 'crand': c.op(O.i32_and); break;
              case 'crandc': c.i32(1); c.op(O.i32_xor); c.op(O.i32_and); break;
              case 'creqv': c.op(O.i32_xor); c.i32(1); c.op(O.i32_xor); break;
              case 'crnand': c.op(O.i32_and); c.i32(1); c.op(O.i32_xor); break;
              case 'crnor': c.op(O.i32_or); c.i32(1); c.op(O.i32_xor); break;
              case 'cror': c.op(O.i32_or); break;
              case 'crorc': c.i32(1); c.op(O.i32_xor); c.op(O.i32_or); break;
              case 'crxor': c.op(O.i32_xor); break;
            }
            if (sh) { c.i32(sh); c.op(O.i32_shl); }
            c.op(O.i32_or);
          });
          return true;
        }

        // ---- coma flotante simple (59)
        case 'fdivs': this.ponSimple(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_div)); return true;
        case 'fsubs': this.ponSimple(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_sub)); return true;
        case 'fadds': this.ponSimple(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_add)); return true;
        case 'fmuls': this.ponSimple(rd, () => this.bin(this.F0(ra), this.f25(this.F0(d.rc)), O.f64_mul)); return true;
        case 'fmsubs': case 'fmadds': case 'fnmsubs': case 'fnmadds': {
          const sub = d.n === 'fmsubs' || d.n === 'fnmsubs', neg = d.n[1] === 'n';
          this.ponSimple(rd, () => this.fma(this.F0(ra), this.f25(this.F0(d.rc)), this.F0(rb), true, sub, neg));
          return true;
        }
        // ---- coma flotante doble (63)
        case 'fdiv': this.W(S.F0 + rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_div)); return true;
        case 'fsub': this.W(S.F0 + rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_sub)); return true;
        case 'fadd': this.W(S.F0 + rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_add)); return true;
        case 'fmul': this.W(S.F0 + rd, () => this.bin(this.F0(ra), this.F0(d.rc), O.f64_mul)); return true;
        case 'fsel': this.W(S.F0 + rd, () => {
          this.R(S.F0 + d.rc); this.R(S.F0 + rb); this.R(S.F0 + ra); c.f64c(-0); c.op(O.f64_ge); c.op(O.select);
        }); return true;
        case 'fmsub': case 'fmadd': case 'fnmsub': case 'fnmadd': {
          const sub = d.n === 'fmsub' || d.n === 'fnmsub', neg = d.n[1] === 'n';
          this.W(S.F0 + rd, () => this.fma(this.F0(ra), this.F0(d.rc), this.F0(rb), false, sub, neg));
          return true;
        }
        case 'fcmpu': case 'fcmpo': this.fcmp(d.crf, this.F0(ra), this.F0(rb)); return true;
        // estimaciones del hardware (tablas de Dolphin, en las ayudas recip y rsqrte del módulo)
        case 'fres': { const t = this.t('f64'); this.R(S.F0 + rb); c.llamar(ctx.ayu.recip); c.set(t);
          this.W(S.F0 + rd, () => c.get(t)); this.W(S.F1 + rd, () => c.get(t)); return true; }
        case 'frsqrte': this.W(S.F0 + rd, () => { this.R(S.F0 + rb); c.llamar(ctx.ayu.rsqrte); }); return true;
        case 'ps_res': this.pon2(rd, () => { this.R(S.F0 + rb); c.llamar(ctx.ayu.recip); }, () => { this.R(S.F1 + rb); c.llamar(ctx.ayu.recip); }, true); return true;
        case 'ps_rsqrte': this.pon2(rd, () => { this.R(S.F0 + rb); c.llamar(ctx.ayu.rsqrte); }, () => { this.R(S.F1 + rb); c.llamar(ctx.ayu.rsqrte); }); return true;
        case 'frsp': this.ponSimple(rd, () => this.R(S.F0 + rb)); return true;
        case 'fctiw': this.fctiw(rd, rb, false); return true;
        case 'fctiwz': this.fctiw(rd, rb, true); return true;
        case 'fmr': this.W(S.F0 + rd, () => this.R(S.F0 + rb)); return true;
        case 'fneg': this.W(S.F0 + rd, () => { this.R(S.F0 + rb); c.op(O.f64_neg); }); return true;
        case 'fabs': this.W(S.F0 + rd, () => { this.R(S.F0 + rb); c.op(O.f64_abs); }); return true;
        case 'fnabs': this.W(S.F0 + rd, () => { this.R(S.F0 + rb); c.op(O.f64_abs); c.op(O.f64_neg); }); return true;
        case 'mtfsfi': {
          const s = 28 - 4 * d.crf;
          this.cambiarFpscr(() => { this.memI32(M.FPSCR); c.i32(~(0xF << s)); c.op(O.i32_and); c.i32(d.imm << s); c.op(O.i32_or); });
          return true;
        }
        case 'mtfsb0': case 'mtfsb1': {
          const m = 1 << (31 - rd);
          this.cambiarFpscr(() => {
            this.memI32(M.FPSCR);
            if (d.n === 'mtfsb0') { c.i32(~m); c.op(O.i32_and); return; }
            c.i32(m); c.op(O.i32_or);
            // un bit de excepción que no estaba puesto pone también FX (SetFPException)
            if (m & FPSCR_ANY_X) { c.i32(0); c.i32(FPSCR_FX); this.memI32(M.FPSCR); c.i32(m); c.op(O.i32_and); c.op(O.select); c.op(O.i32_or); }
          });
          return true;
        }
        case 'mffs':   // como Interpreter::mffsx de Dolphin: solo PS0
          this.W(S.F0 + rd, () => { this.memI32(M.FPSCR); c.op(O.i64_extend_i32_u); c.i64(0xFFF8000000000000n); c.op(O.i64_or); c.op(O.f64_reinterpret_i64); });
          return true;
        case 'mtfsf': {   // como Interpreter::mtfsfx de Dolphin
          let m = 0;
          for (let i = 0; i < 8; i++) if (d.fm & (1 << i)) m |= 0xF << (i * 4);
          m |= 0;
          this.cambiarFpscr(() => {
            this.memI32(M.FPSCR); c.i32(~m); c.op(O.i32_and);
            this.R(S.F0 + rb); c.op(O.i64_reinterpret_f64); c.op(O.i32_wrap_i64); c.i32(m); c.op(O.i32_and); c.op(O.i32_or);
          });
          return true;
        }
        case 'mcrfs': {   // como Interpreter::mcrfs de Dolphin
          const sh = 4 * (7 - d.crfs);
          this.W(S.CR + d.crf, () => { this.memI32(M.FPSCR); c.i32(sh); c.op(O.i32_shr_u); c.i32(0xF); c.op(O.i32_and); });
          // los bits de excepción leídos se borran
          const borrar = ((0xF << sh) & (FPSCR_FX | FPSCR_ANY_X)) >>> 0;
          if (borrar) this.cambiarFpscr(() => { this.memI32(M.FPSCR); c.i32(~borrar); c.op(O.i32_and); });
          return true;
        }

        // ---- paired singles (4)
        case 'ps_sum0': this.pon2(rd, () => this.bin(this.F0(ra), this.F1(rb), O.f64_add), this.F1(d.rc)); return true;
        case 'ps_sum1': this.pon2(rd, this.F0(d.rc), () => this.bin(this.F0(ra), this.F1(rb), O.f64_add)); return true;
        case 'ps_muls0': case 'ps_muls1': {
          const tc = this.t('f64'); this.R((d.n === 'ps_muls0' ? S.F0 : S.F1) + d.rc); this.force25(); c.set(tc);
          const gc = () => c.get(tc);
          this.pon2(rd, () => this.bin(this.F0(ra), gc, O.f64_mul), () => this.bin(this.F1(ra), gc, O.f64_mul));
          return true;
        }
        case 'ps_madds0': case 'ps_madds1': {
          const tc = this.t('f64'); this.R((d.n === 'ps_madds0' ? S.F0 : S.F1) + d.rc); this.force25(); c.set(tc);
          const gc = () => c.get(tc);
          this.pon2(rd, () => this.fma(this.F0(ra), gc, this.F0(rb), true), () => this.fma(this.F1(ra), gc, this.F1(rb), true));
          return true;
        }
        case 'ps_div': this.pon2(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_div), () => this.bin(this.F1(ra), this.F1(rb), O.f64_div)); return true;
        case 'ps_sub': this.pon2(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_sub), () => this.bin(this.F1(ra), this.F1(rb), O.f64_sub)); return true;
        case 'ps_add': this.pon2(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_add), () => this.bin(this.F1(ra), this.F1(rb), O.f64_add)); return true;
        case 'ps_sel': this.pon2(rd,
          () => { this.R(S.F0 + d.rc); this.R(S.F0 + rb); this.R(S.F0 + ra); c.f64c(-0); c.op(O.f64_ge); c.op(O.select); },
          () => { this.R(S.F1 + d.rc); this.R(S.F1 + rb); this.R(S.F1 + ra); c.f64c(-0); c.op(O.f64_ge); c.op(O.select); }, true); return true;
        case 'ps_mul': this.pon2(rd, () => this.bin(this.F0(ra), this.f25(this.F0(d.rc)), O.f64_mul),
          () => this.bin(this.F1(ra), this.f25(this.F1(d.rc)), O.f64_mul)); return true;
        case 'ps_msub': case 'ps_madd': case 'ps_nmsub': case 'ps_nmadd': {
          const sub = d.n === 'ps_msub' || d.n === 'ps_nmsub', neg = d.n[3] === 'n';
          this.pon2(rd, () => this.fma(this.F0(ra), this.f25(this.F0(d.rc)), this.F0(rb), true, sub, neg),
            () => this.fma(this.F1(ra), this.f25(this.F1(d.rc)), this.F1(rb), true, sub, neg));
          return true;
        }
        case 'ps_cmpu0': case 'ps_cmpo0': this.fcmp(d.crf, this.F0(ra), this.F0(rb)); return true;
        case 'ps_cmpu1': case 'ps_cmpo1': this.fcmp(d.crf, this.F1(ra), this.F1(rb)); return true;
        case 'ps_neg': this.pon2(rd, () => { this.R(S.F0 + rb); c.op(O.f64_neg); }, () => { this.R(S.F1 + rb); c.op(O.f64_neg); }, true); return true;
        case 'ps_mr': this.pon2(rd, this.F0(rb), this.F1(rb), true); return true;
        case 'ps_nabs': this.pon2(rd, () => { this.R(S.F0 + rb); c.op(O.f64_abs); c.op(O.f64_neg); }, () => { this.R(S.F1 + rb); c.op(O.f64_abs); c.op(O.f64_neg); }, true); return true;
        case 'ps_abs': this.pon2(rd, () => { this.R(S.F0 + rb); c.op(O.f64_abs); }, () => { this.R(S.F1 + rb); c.op(O.f64_abs); }, true); return true;
        case 'ps_merge00': this.pon2(rd, this.F0(ra), this.F0(rb), true); return true;
        case 'ps_merge01': this.pon2(rd, this.F0(ra), this.F1(rb), true); return true;
        case 'ps_merge10': this.pon2(rd, this.F1(ra), this.F0(rb), true); return true;
        case 'ps_merge11': this.pon2(rd, this.F1(ra), this.F1(rb), true); return true;
      }
      return false;
    }

    // Condición de un bc/bclr/bcctr: decrementa CTR si toca y deja 0/1 (o distinto de 0) en la pila.
    condicion(bo, bi, decrementa) {
      const c = this.c;
      let partes = 0;
      if (!(bo & 4) && decrementa) this.W(S.CTR, () => { this.R(S.CTR); c.i32(1); c.op(O.i32_sub); });
      if (!(bo & 4)) { this.R(S.CTR); c.i32(0); c.op((bo & 2) ? O.i32_eq : O.i32_ne); partes++; }
      if (!(bo & 16)) {
        this.R(S.CR + (bi >> 2)); c.i32(8 >>> (bi & 3)); c.op(O.i32_and);
        if (!(bo & 8)) c.op(O.i32_eqz); else { c.i32(0); c.op(O.i32_ne); }
        partes++;
      }
      if (partes === 2) c.op(O.i32_and);
      if (partes === 0) c.i32(1);
    }
  }

  G.gen = { M, S, NS, Emisor, tipoRanura, dirRanura, nombreRanura, MASCARAS, ponerBases, sprDir };
})(globalThis.GC || (globalThis.GC = {}));
