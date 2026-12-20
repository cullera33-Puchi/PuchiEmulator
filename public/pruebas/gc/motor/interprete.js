'use strict';
// Intérprete de referencia propio, pequeño, del Gekko (PowerPC 750CL de GameCube) para los
// programas de prueba de scripts/gc_prueba. Solo la CPU y la RAM (24 MB): sin vídeo, sonido,
// interrupciones ni MMU (las direcciones 0x8xxxxxxx y 0xCxxxxxxx van a la física, como con la
// BAT estándar). Escrito desde cero; la semántica de las instrucciones sigue el manual del
// PowerPC 750CL y, donde el hardware tiene rarezas, lo que hace el intérprete de Dolphin
// (Force25Bit en el multiplicando de las operaciones simples, FMA con un solo redondeo,
// stfs que trunca, psq_st que trunca y satura, fctiw con saturación...).
//
// Uso: node interprete.cjs programa.dol [--max N] [--perfil] [--json] [--volcar dir:bytes]
//
// No emula FPSCR más allá de RN=0 y NI=0: las instrucciones que leen FPSCR (mffs, formas con
// punto de coma flotante) se rechazan. Las instrucciones que no conoce paran con un error.

const RAM_TAM = 24 * 1024 * 1024;
const RES_BASE = 0x80002000;

// ------------------------------------------------------------------ utilidades de bits y FP
const tf = new Float64Array(1);
const tu = new Uint32Array(tf.buffer);   // tu[0] palabra baja, tu[1] alta (anfitrión little-endian)
const tf32 = new Float32Array(1);
const tu32 = new Uint32Array(tf32.buffer);
if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) throw new Error('se espera anfitrión little-endian');

const MASCARAS = new Uint32Array(32 * 32);
for (let mb = 0; mb < 32; mb++) {
  for (let me = 0; me < 32; me++) {
    let m = 0;
    if (mb <= me) {
      for (let b = mb; b <= me; b++) m |= (1 << (31 - b));
    } else {
      for (let b = 0; b < 32; b++) if (b >= mb || b <= me) m |= (1 << (31 - b));
    }
    MASCARAS[mb * 32 + me] = m >>> 0;
  }
}

function rotl(x, n) { n &= 31; return n === 0 ? (x | 0) : ((x << n) | (x >>> (32 - n))); }

function mulhu(a, b) {
  a >>>= 0; b >>>= 0;
  const al = a & 0xFFFF, ah = a >>> 16, bl = b & 0xFFFF, bh = b >>> 16;
  const ll = al * bl, lh = al * bh, hl = ah * bl, hh = ah * bh;
  const mid = (ll >>> 16) + (lh & 0xFFFF) + (hl & 0xFFFF);
  return (hh + (lh >>> 16) + (hl >>> 16) + Math.floor(mid / 65536)) >>> 0;
}
function mulhs(a, b) {
  let h = mulhu(a, b);
  if ((a | 0) < 0) h = (h - (b >>> 0)) >>> 0;
  if ((b | 0) < 0) h = (h - (a >>> 0)) >>> 0;
  return h | 0;
}

// Redondea a la parte de 25 bits como Dolphin (Force25Bit): multiplicando de fmuls, fmadds y ps_*.
function force25(d) {
  tf[0] = d;
  const hi = tu[1], lo = tu[0];
  const exp = (hi >>> 20) & 0x7FF;
  if (exp === 0 && ((hi & 0xFFFFF) !== 0 || lo !== 0)) throw new Error('Force25Bit de un subnormal: no soportado');
  const s = ((lo & 0xF8000000) >>> 0) + ((lo & 0x08000000) >>> 0);
  tu[0] = s >>> 0;
  tu[1] = (hi + (s > 0xFFFFFFFF ? 1 : 0)) >>> 0;
  return tf[0];
}

// --- FMA exacto (un solo redondeo) con BigInt cuando hace falta.
function descomponer(d) {
  tf[0] = d;
  const hi = tu[1], lo = tu[0];
  const s = hi >>> 31, ex = (hi >>> 20) & 0x7FF;
  let M = (BigInt(hi & 0xFFFFF) << 32n) | BigInt(lo);
  let e;
  if (ex === 0) e = -1074; else { M |= 1n << 52n; e = ex - 1075; }
  return [s, M, e];
}
function escalar2(v, e) {
  while (e > 1000) { v *= 2 ** 1000; e -= 1000; }
  while (e < -1000) { v *= 2 ** -1000; e += 1000; }
  return v * 2 ** e;
}
function redondear(neg, M, e, bits, emin) {
  if (M === 0n) return neg ? -0 : 0;
  const len = M.toString(2).length;
  const E = e + len - 1;
  let lsb = E - (bits - 1);
  const minLsb = emin - (bits - 1);
  if (lsb < minLsb) lsb = minLsb;
  const sh = lsb - e;
  if (sh > 0) {
    const shb = BigInt(sh);
    const q = M >> shb;
    const rem = M - (q << shb);
    const half = 1n << (shb - 1n);
    M = (rem > half || (rem === half && (q & 1n) === 1n)) ? q + 1n : q;
    e = lsb;
  }
  const v = escalar2(Number(M), e);
  return neg ? -v : v;
}
function fmaExacto(a, c, b, simple) {
  const [sa, Ma, ea] = descomponer(a);
  const [sc, Mc, ec] = descomponer(c);
  const [sb, Mb, eb] = descomponer(b);
  const P = Ma * Mc, ep = ea + ec, sp = sa ^ sc;
  const e = Math.min(ep, eb);
  const X = (sp ? -P : P) << BigInt(ep - e);
  const Y = (sb ? -Mb : Mb) << BigInt(eb - e);
  let S = X + Y;
  if (S === 0n) {
    if (P === 0n && Mb === 0n) return (sp && sb) ? -0 : 0;
    return 0;
  }
  const neg = S < 0n;
  if (neg) S = -S;
  return simple ? redondear(neg, S, e, 24, -126) : redondear(neg, S, e, 53, -1022);
}
// Error de a*c (Dekker); 0 si el producto es exacto en doble.
function errorProducto(a, c) {
  const p = a * c;
  let t = 134217729 * a; const ah = t - (t - a), al = a - ah;
  t = 134217729 * c; const ch = t - (t - c), cl = c - ch;
  return ((ah * ch - p) + ah * cl + al * ch) + al * cl;
}
// NaN como el Gekko (algoritmo del Interpreter de Dolphin, Interpreter_FPUtils.h): si el resultado
// es NaN, el primer operando NaN en el orden de la instrucción (frA, frB, frC), con el bit de
// silencioso puesto; si ninguno lo es, el NaN por defecto del PowerPC, 0x7FF8000000000000 (en x86
// sale con el signo puesto).
const tnan = new Float64Array(1), unan = new Uint32Array(tnan.buffer);
function nanPpc(r, a, b, c) {
  if (r === r) return r;
  let x;
  if (a !== a) x = a; else if (b !== b) x = b; else if (c !== undefined && c !== c) x = c;
  else { unan[1] = 0x7FF80000; unan[0] = 0; return tnan[0]; }
  tnan[0] = x; unan[1] |= 0x00080000; return tnan[0];
}
let estadFma = { rapidas: 0, exactas: 0 };
// fma(a, c, b) con un redondeo, a doble (simple=false) o a simple (simple=true; el resultado
// ya es un valor de simple precisión).
function fma(a, c, b, simple) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) {
    const r = a * c + b;
    return simple ? Math.fround(r) : r;
  }
  const p = a * c;
  if (Number.isFinite(p) && Math.abs(a) < 1e290 && Math.abs(c) < 1e290 && errorProducto(a, c) === 0) {
    const s = p + b;
    if (!simple) { estadFma.rapidas++; return s; }
    tf[0] = s;
    if ((tu[0] & 0x1FFFFFFF) !== 0x10000000) { estadFma.rapidas++; return Math.fround(s); }
    // empate a simple: vale si la suma en doble ha sido exacta (TwoSum)
    const bp = s - p;
    if ((p - (s - bp)) + (b - bp) === 0) { estadFma.rapidas++; return Math.fround(s); }
  }
  estadFma.exactas++;
  const r = fmaExacto(a, c, b, simple);
  return simple ? Math.fround(r) : r;
}

// stfs: conversión a simple de Dolphin (trunca la mantisa, no redondea).
function convertirASimple(hi, lo) {
  const exp = (hi >>> 20) & 0x7FF;
  if (exp > 896 || (((hi & 0x7FFFFFFF) | lo) === 0)) {
    return (((hi & 0xC0000000) >>> 0) | (((hi << 3) | (lo >>> 29)) & 0x3FFFFFFF)) >>> 0;
  } else if (exp >= 874) {
    let t = (0x80000000 | (((hi & 0xFFFFF) << 11) | (lo >>> 21))) >>> 0;
    t = t >>> (905 - exp);
    t = (t | (hi & 0x80000000)) >>> 0;
    return t;
  }
  return (((hi & 0xC0000000) >>> 0) | (((hi << 3) | (lo >>> 29)) & 0x3FFFFFFF)) >>> 0;
}
// psq_st de coma flotante: como la anterior, pero los subnormales van a 0.
function convertirASimpleFTZ(hi, lo) {
  const exp = (hi >>> 20) & 0x7FF;
  if (exp > 896 || (((hi & 0x7FFFFFFF) | lo) === 0)) {
    return (((hi & 0xC0000000) >>> 0) | (((hi << 3) | (lo >>> 29)) & 0x3FFFFFFF)) >>> 0;
  }
  return (hi & 0x80000000) >>> 0;
}
function bitsASimple(u) { tu32[0] = u; return tf32[0]; }   // lfs: el valor exacto de la simple

// --- fres, frsqrte, ps_res y ps_rsqrte: las estimaciones del hardware. Tablas y algoritmo de
// Dolphin, Source/Core/Common/FloatUtils.cpp (ApproximateReciprocal y
// ApproximateReciprocalSquareRoot), Copyright 2018 Dolphin Emulator Project, GPL-2.0-or-later;
// este proyecto es GPLv3. Dejan el resultado en tu[1] (palabra alta) y tu[0] (baja).
const FRES_TABLA = [
  0x7ff800, 0x3e1, 0x783800, 0x3a7, 0x70ea00, 0x371, 0x6a0800, 0x340, 0x638800, 0x313,
  0x5d6200, 0x2ea, 0x579000, 0x2c4, 0x520800, 0x2a0, 0x4cc800, 0x27f, 0x47ca00, 0x261,
  0x430800, 0x245, 0x3e8000, 0x22a, 0x3a2c00, 0x212, 0x360800, 0x1fb, 0x321400, 0x1e5,
  0x2e4a00, 0x1d1, 0x2aa800, 0x1be, 0x272c00, 0x1ac, 0x23d600, 0x19b, 0x209e00, 0x18b,
  0x1d8800, 0x17c, 0x1a9000, 0x16e, 0x17ae00, 0x15b, 0x14f800, 0x15b, 0x124400, 0x143,
  0x0fbe00, 0x143, 0x0d3800, 0x12d, 0x0ade00, 0x12d, 0x088400, 0x11a, 0x065000, 0x11a,
  0x041c00, 0x108, 0x020c00, 0x106,
];
const FRSQRTE_TABLA = [
  0x1a7e800, -0x568, 0x17cb800, -0x4f3, 0x1552800, -0x48d, 0x130c000, -0x435,
  0x10f2000, -0x3e7, 0x0eff000, -0x3a2, 0x0d2e000, -0x365, 0x0b7c000, -0x32e,
  0x09e5000, -0x2fc, 0x0867000, -0x2d0, 0x06ff000, -0x2a8, 0x05ab800, -0x283,
  0x046a000, -0x261, 0x0339800, -0x243, 0x0218800, -0x226, 0x0105800, -0x20b,
  0x3ffa000, -0x7a4, 0x3c29000, -0x700, 0x38aa000, -0x670, 0x3572000, -0x5f2,
  0x3279000, -0x584, 0x2fb7000, -0x524, 0x2d26000, -0x4cc, 0x2ac0000, -0x47e,
  0x2881000, -0x43a, 0x2665000, -0x3fa, 0x2468000, -0x3c2, 0x2287000, -0x38e,
  0x20c1000, -0x35e, 0x1f12000, -0x332, 0x1d79000, -0x30a, 0x1bf4000, -0x2e6,
];
function aproxInverso(hi, lo) {
  hi >>>= 0; lo >>>= 0;
  const s = (hi & 0x80000000) >>> 0, e = (hi >>> 20) & 0x7FF, mh = hi & 0xFFFFF;
  if (e === 0 && mh === 0 && lo === 0) { tu[1] = (s | 0x7FF00000) >>> 0; tu[0] = 0; return; }   // ±inf
  if (e === 0x7FF) {
    if (mh === 0 && lo === 0) { tu[1] = s; tu[0] = 0; } else { tu[1] = (hi | 0x80000) >>> 0; tu[0] = lo; }   // ±0, NaN silenciado
    return;
  }
  if (e < 895) { tu[1] = (s | 0x47EFFFFF) >>> 0; tu[0] = 0xE0000000; return; }   // ±FLT_MAX
  if (e >= 1149) { tu[1] = s; tu[0] = 0; return; }
  const i = mh >>> 5, k = (i >>> 10) * 2;
  const v = FRES_TABLA[k] - ((FRES_TABLA[k + 1] * (i & 1023) + 1) >>> 1);
  tu[1] = (s | ((0x7FD - e) << 20) | (v >>> 3)) >>> 0; tu[0] = ((v & 7) << 29) >>> 0;
}
function aproxRaizInversa(hi, lo) {
  hi >>>= 0; lo >>>= 0;
  let e = (hi >>> 20) & 0x7FF, mh = hi & 0xFFFFF, ml = lo;
  const neg = hi >>> 31;
  if (e === 0 && mh === 0 && ml === 0) { tu[1] = neg ? 0xFFF00000 : 0x7FF00000; tu[0] = 0; return; }
  if (e === 0x7FF) {
    if (mh === 0 && ml === 0) { tu[1] = neg ? 0x7FF80000 : 0; tu[0] = 0; } else { tu[1] = (hi | 0x80000) >>> 0; tu[0] = lo; }
    return;
  }
  if (neg) { tu[1] = 0x7FF80000; tu[0] = 0; return; }
  if (e === 0) {   // subnormal: se normaliza
    let m = (BigInt(mh) << 32n) | BigInt(ml), k = 0;
    while (!(m & (1n << 52n))) { m <<= 1n; k++; }
    m &= (1n << 52n) - 1n; e = 1 - k; mh = Number(m >> 32n); ml = Number(m & 0xFFFFFFFFn);
  }
  const ne = ((0xBFC - e) >> 1) & 0x7FF;
  const i = ((e & 1) << 15) | (mh >>> 5), k = (i >>> 11) * 2;
  const v = FRSQRTE_TABLA[k] + FRSQRTE_TABLA[k + 1] * (i & 2047);
  tu[1] = ((ne << 20) | (v >>> 6)) >>> 0; tu[0] = ((v & 63) << 26) >>> 0;
}
// Redondeo a simple de unos bits (tu) como (float) en x86: los NaN conservan su carga alta.
function simpleDeBits() {
  if (((tu[1] >>> 20) & 0x7FF) === 0x7FF && ((tu[1] & 0xFFFFF) | tu[0]) !== 0) { tu[1] = (tu[1] | 0x80000) >>> 0; tu[0] = (tu[0] & 0xE0000000) >>> 0; return; }
  tf[0] = Math.fround(tf[0]);
}

// Tablas de escala de la cuantización (campo de 6 bits con signo).
const DECUANT = new Float32Array(64), CUANT = new Float32Array(64);
for (let i = 0; i < 32; i++) { DECUANT[i] = 2 ** -i; CUANT[i] = 2 ** i; }
for (let i = 32; i < 64; i++) { DECUANT[i] = 2 ** (64 - i); CUANT[i] = 2 ** -(64 - i); }

// ------------------------------------------------------------------ DOL
function cargarDol(buf, ram) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const secciones = [];
  for (let i = 0; i < 18; i++) {
    const off = dv.getUint32(i * 4), dir = dv.getUint32(0x48 + i * 4), tam = dv.getUint32(0x90 + i * 4);
    if (tam === 0) continue;
    secciones.push({ tipo: i < 7 ? 'texto' : 'datos', off, dir, tam });
    const p = dir & 0x3FFFFFFF;
    if (p + tam > RAM_TAM) throw new Error('sección fuera de la RAM');
    ram.set(buf.subarray(off, off + tam), p);
  }
  const bss = dv.getUint32(0xD8), bssTam = dv.getUint32(0xDC);
  if (bssTam) ram.fill(0, bss & 0x3FFFFFFF, (bss & 0x3FFFFFFF) + bssTam);
  return { entrada: dv.getUint32(0xE0), secciones, bss, bssTam };
}

// ------------------------------------------------------------------ CPU
class Gekko {
  constructor() {
    this.ram = new Uint8Array(RAM_TAM);
    this.dv = new DataView(this.ram.buffer);
    this.r = new Int32Array(32);
    this.b0 = new ArrayBuffer(32 * 8); this.b1 = new ArrayBuffer(32 * 8);
    this.f0 = new Float64Array(this.b0); this.u0 = new Uint32Array(this.b0);   // ps0
    this.f1 = new Float64Array(this.b1); this.u1 = new Uint32Array(this.b1);   // ps1
    this.pc = 0; this.lr = 0; this.ctr = 0; this.cr = 0;
    this.so = 0; this.ov = 0; this.ca = 0; this.xerBajo = 0;
    this.msr = 0x00002030; this.fpscr = 0;
    this.spr = new Uint32Array(1024);
    this.spr[920] = 0xE0000000;    // HID2 como lo deja Dolphin (el programa lo vuelve a poner)
    this.instrucciones = 0;
    this.mmioL = 0; this.mmioE = 0;
    this.perfil = null;
  }

  fis(a) {
    if ((a >>> 30) === 1) throw new Error('dirección no mapeada 0x' + (a >>> 0).toString(16));
    const p = a & 0x3FFFFFFF;
    if (p >= RAM_TAM) throw new Error('dirección fuera de la RAM 0x' + (a >>> 0).toString(16));
    return p;
  }
  // Fuera de la RAM (algún bit de 0x3E000000: 0xCC000000 registros del hardware, 0xE0000000 caché
  // bloqueada...): como el traductor con la opción mmio, leer da 0 y escribir no hace nada (se cuentan).
  mmio(a, escribe) { if ((a & 0x3E000000) === 0) return false; if (escribe) this.mmioE++; else this.mmioL++; return true; }
  l32(a) { return this.mmio(a) ? 0 : this.dv.getUint32(this.fis(a)) | 0; }
  l16(a) { return this.mmio(a) ? 0 : this.dv.getUint16(this.fis(a)); }
  l8(a) { return this.mmio(a) ? 0 : this.ram[this.fis(a)]; }
  e32(a, v) { if (!this.mmio(a, 1)) this.dv.setUint32(this.fis(a), v >>> 0); }
  e16(a, v) { if (!this.mmio(a, 1)) this.dv.setUint16(this.fis(a), v & 0xFFFF); }
  e8(a, v) { if (!this.mmio(a, 1)) this.ram[this.fis(a)] = v & 0xFF; }

  xer() { return ((this.so << 31) | (this.ov << 30) | (this.ca << 29) | this.xerBajo) >>> 0; }
  ponXer(v) { this.so = (v >>> 31) & 1; this.ov = (v >>> 30) & 1; this.ca = (v >>> 29) & 1; this.xerBajo = v & 0xFF7F; }
  ponCr(campo, v) { const s = 28 - 4 * campo; this.cr = (this.cr & ~(0xF << s)) | ((v & 0xF) << s); }
  cr0(x) { x |= 0; this.ponCr(0, (x < 0 ? 8 : x > 0 ? 4 : 2) | this.so); }
  ponOv(o) { this.ov = o; if (o) this.so = 1; }

  // rD = a + b + cin (todo sin signo); devuelve el resultado; acarreo y desbordamiento aparte.
  suma(rd, a, b, cin, ponCa, ins, xo) {
    a >>>= 0; b >>>= 0;
    const s = a + b + cin;
    const res = s >>> 0;
    this.r[rd] = res;
    if (ponCa) this.ca = s > 0xFFFFFFFF ? 1 : 0;
    if (xo) {
      if (ins & 0x400) this.ponOv(((a ^ res) & (b ^ res)) >>> 31);
      if (ins & 1) this.cr0(res);
    }
  }

  // Simple precisión: el resultado va a ps0 y ps1 (Fill).
  ponSimple(d, v) { v = Math.fround(v); this.f0[d] = v; this.f1[d] = v; }
  noFpscr(ins) { if (ins & 1) throw new Error('forma con punto de coma flotante (lee FPSCR): no soportada'); }
  exigePs() { if (!(this.spr[920] & 0x20000000)) throw new Error('paired single sin HID2[PSE]'); }
  exigeLsq() { if (!(this.spr[920] & 0x80000000)) throw new Error('psq sin HID2[LSQE]'); }
  exigeFp() { if (!(this.msr & 0x2000)) throw new Error('coma flotante con MSR[FP]=0'); }

  fcmp(campo, a, b) {
    let v;
    if (Number.isNaN(a) || Number.isNaN(b)) v = 1; else if (a < b) v = 8; else if (a > b) v = 4; else v = 2;
    this.fpscr = (this.fpscr & ~0xF000) | (v << 12);
    this.ponCr(campo, v);
  }

  fctiw(d, b, truncar) {
    let red;
    if (truncar) red = Math.trunc(b);
    else { const ip = b < 0 || Object.is(b, -0) ? -4503599627370496 : 4503599627370496; red = (b + ip) - ip; }
    let v;
    if (Number.isNaN(b)) v = 0x80000000;
    else if (red >= 2147483648) v = 0x7FFFFFFF;
    else if (red < -2147483648) v = 0x80000000;
    else v = red | 0;
    v >>>= 0;
    this.u0[2 * d] = v;
    this.u0[2 * d + 1] = (v === 0 && (b < 0 || Object.is(b, -0))) ? 0xFFF80001 : 0xFFF80000;
  }

  // --- cuantización (GQR)
  decuantizar(d, ea, w, i) {
    const gqr = this.spr[912 + i];
    const tipo = (gqr >>> 16) & 7, esc = DECUANT[(gqr >>> 24) & 0x3F];
    let p0, p1;
    switch (tipo) {
      case 0:
        p0 = bitsASimple(this.l32(ea) >>> 0);
        p1 = w ? 1 : bitsASimple(this.l32(ea + 4) >>> 0);
        break;
      case 4: p0 = Math.fround(this.l8(ea) * esc); p1 = w ? 1 : Math.fround(this.l8(ea + 1) * esc); break;
      case 5: p0 = Math.fround(this.l16(ea) * esc); p1 = w ? 1 : Math.fround(this.l16(ea + 2) * esc); break;
      case 6: p0 = Math.fround(((this.l8(ea) << 24) >> 24) * esc); p1 = w ? 1 : Math.fround(((this.l8(ea + 1) << 24) >> 24) * esc); break;
      case 7: p0 = Math.fround(((this.l16(ea) << 16) >> 16) * esc); p1 = w ? 1 : Math.fround(((this.l16(ea + 2) << 16) >> 16) * esc); break;
      default: throw new Error('tipo de cuantización no válido ' + tipo);
    }
    this.f0[d] = p0; this.f1[d] = p1;
  }
  cuantizar(s, ea, w, i) {
    const gqr = this.spr[912 + i];
    const tipo = gqr & 7, esc = CUANT[(gqr >>> 8) & 0x3F];
    const q = (v, min, max) => {
      let c = Math.fround(Math.fround(v) * esc);
      if (c < min) c = min; else if (c > max) c = max;   // clamp de float; NaN no aparece aquí
      return Math.trunc(c);
    };
    switch (tipo) {
      case 0:
        this.e32(ea, convertirASimpleFTZ(this.u0[2 * s + 1], this.u0[2 * s]));
        if (!w) this.e32(ea + 4, convertirASimpleFTZ(this.u1[2 * s + 1], this.u1[2 * s]));
        break;
      case 4: this.e8(ea, q(this.f0[s], 0, 255)); if (!w) this.e8(ea + 1, q(this.f1[s], 0, 255)); break;
      case 5: this.e16(ea, q(this.f0[s], 0, 65535)); if (!w) this.e16(ea + 2, q(this.f1[s], 0, 65535)); break;
      case 6: this.e8(ea, q(this.f0[s], -128, 127)); if (!w) this.e8(ea + 1, q(this.f1[s], -128, 127)); break;
      case 7: this.e16(ea, q(this.f0[s], -32768, 32767)); if (!w) this.e16(ea + 2, q(this.f1[s], -32768, 32767)); break;
      default: throw new Error('tipo de cuantización no válido ' + tipo);
    }
  }

  anotar(ins) {
    const op = ins >>> 26;
    let k = op;
    if (op === 31 || op === 19 || op === 63 || op === 4) k = op * 10000 + ((ins >>> 1) & 0x3FF);
    else if (op === 59) k = op * 10000 + ((ins >>> 1) & 0x1F);
    this.perfil.set(k, (this.perfil.get(k) || 0) + 1);
  }

  // Ejecuta hasta llegar a «b .» (bucle infinito, no se cuenta) o hasta max instrucciones.
  ejecutar(max) {
    const r = this.r, f0 = this.f0, f1 = this.f1, u0 = this.u0, u1 = this.u1;
    let pc = this.pc | 0, n = this.instrucciones;
    const limite = n + max;
    const dv = this.dv;
    try {
    for (;;) {
      if (n >= limite) { this.pc = pc; this.instrucciones = n; return 'limite'; }
      if ((pc >>> 30) === 1 || (pc & 3)) throw new Error('pc no válido 0x' + (pc >>> 0).toString(16));
      const ins = dv.getUint32(pc & 0x3FFFFFFF);
      if (ins === 0x48000000) { this.pc = pc; this.instrucciones = n; return 'fin'; }
      n++;
      if (this.perfil) this.anotar(ins);
      let npc = (pc + 4) | 0;
      const op = ins >>> 26;
      const rd = (ins >>> 21) & 31, ra = (ins >>> 16) & 31, rb = (ins >>> 11) & 31;
      const simm = (ins << 16) >> 16, uimm = ins & 0xFFFF;
      switch (op) {
        case 4: this.op4(ins, rd, ra, rb); break;
        case 7: r[rd] = Math.imul(r[ra], simm); break;                                  // mulli
        case 8: this.suma(rd, ~r[ra], simm, 1, true, 0, false); break;                   // subfic
        case 10: {                                                                       // cmpli
          const a = r[ra] >>> 0;
          this.ponCr((ins >>> 23) & 7, (a < uimm ? 8 : a > uimm ? 4 : 2) | this.so); break;
        }
        case 11: {                                                                       // cmpi
          const a = r[ra];
          this.ponCr((ins >>> 23) & 7, (a < simm ? 8 : a > simm ? 4 : 2) | this.so); break;
        }
        case 12: this.suma(rd, r[ra], simm, 0, true, 0, false); break;                   // addic
        case 13: this.suma(rd, r[ra], simm, 0, true, 0, false); this.cr0(r[rd]); break;  // addic.
        case 14: r[rd] = ra ? (r[ra] + simm) | 0 : simm; break;                          // addi
        case 15: r[rd] = ra ? (r[ra] + (uimm << 16)) | 0 : (uimm << 16); break;          // addis
        case 16: {                                                                       // bc
          const bo = rd, bi = ra;
          if (!(bo & 4)) this.ctr = (this.ctr - 1) | 0;
          const ctrOk = (bo & 4) || (((this.ctr !== 0) ? 1 : 0) ^ ((bo >>> 1) & 1));
          const condOk = (bo & 16) || (((this.cr >>> (31 - bi)) & 1) === ((bo >>> 3) & 1));
          if (ins & 1) this.lr = npc;
          if (ctrOk && condOk) {
            const bd = ((ins & 0xFFFC) << 16) >> 16;
            npc = (ins & 2) ? bd : (pc + bd) | 0;
          }
          break;
        }
        case 18: {                                                                       // b
          const li = ((ins & 0x03FFFFFC) << 6) >> 6;
          if (ins & 1) this.lr = npc;
          npc = (ins & 2) ? li : (pc + li) | 0;
          break;
        }
        case 19: npc = this.op19(ins, rd, ra, rb, npc); break;
        case 20: {                                                                       // rlwimi
          const m = MASCARAS[((ins >>> 6) & 31) * 32 + ((ins >>> 1) & 31)] | 0;
          r[ra] = (rotl(r[rd], rb) & m) | (r[ra] & ~m);
          if (ins & 1) this.cr0(r[ra]);
          break;
        }
        case 21: {                                                                       // rlwinm
          r[ra] = rotl(r[rd], rb) & MASCARAS[((ins >>> 6) & 31) * 32 + ((ins >>> 1) & 31)];
          if (ins & 1) this.cr0(r[ra]);
          break;
        }
        case 23: {                                                                       // rlwnm
          r[ra] = rotl(r[rd], r[rb] & 31) & MASCARAS[((ins >>> 6) & 31) * 32 + ((ins >>> 1) & 31)];
          if (ins & 1) this.cr0(r[ra]);
          break;
        }
        case 24: r[ra] = r[rd] | uimm; break;                                            // ori
        case 25: r[ra] = r[rd] | (uimm << 16); break;                                    // oris
        case 26: r[ra] = r[rd] ^ uimm; break;                                            // xori
        case 27: r[ra] = r[rd] ^ (uimm << 16); break;                                    // xoris
        case 28: r[ra] = r[rd] & uimm; this.cr0(r[ra]); break;                           // andi.
        case 29: r[ra] = r[rd] & (uimm << 16); this.cr0(r[ra]); break;                   // andis.
        case 31: this.op31(ins, rd, ra, rb); break;
        case 32: r[rd] = this.l32(ra ? (r[ra] + simm) | 0 : simm); break;                // lwz
        case 33: { const ea = (r[ra] + simm) | 0; r[rd] = this.l32(ea); r[ra] = ea; break; }   // lwzu
        case 34: r[rd] = this.l8(ra ? (r[ra] + simm) | 0 : simm); break;                 // lbz
        case 35: { const ea = (r[ra] + simm) | 0; r[rd] = this.l8(ea); r[ra] = ea; break; }    // lbzu
        case 36: this.e32(ra ? (r[ra] + simm) | 0 : simm, r[rd]); break;                 // stw
        case 37: { const ea = (r[ra] + simm) | 0; this.e32(ea, r[rd]); r[ra] = ea; break; }    // stwu
        case 38: this.e8(ra ? (r[ra] + simm) | 0 : simm, r[rd]); break;                  // stb
        case 39: { const ea = (r[ra] + simm) | 0; this.e8(ea, r[rd]); r[ra] = ea; break; }     // stbu
        case 40: r[rd] = this.l16(ra ? (r[ra] + simm) | 0 : simm); break;                // lhz
        case 41: { const ea = (r[ra] + simm) | 0; r[rd] = this.l16(ea); r[ra] = ea; break; }   // lhzu
        case 42: r[rd] = (this.l16(ra ? (r[ra] + simm) | 0 : simm) << 16) >> 16; break;  // lha
        case 43: { const ea = (r[ra] + simm) | 0; r[rd] = (this.l16(ea) << 16) >> 16; r[ra] = ea; break; } // lhau
        case 44: this.e16(ra ? (r[ra] + simm) | 0 : simm, r[rd]); break;                 // sth
        case 45: { const ea = (r[ra] + simm) | 0; this.e16(ea, r[rd]); r[ra] = ea; break; }    // sthu
        case 46: {                                                                       // lmw
          let ea = ra ? (r[ra] + simm) | 0 : simm;
          for (let k = rd; k < 32; k++, ea = (ea + 4) | 0) r[k] = this.l32(ea);
          break;
        }
        case 47: {                                                                       // stmw
          let ea = ra ? (r[ra] + simm) | 0 : simm;
          for (let k = rd; k < 32; k++, ea = (ea + 4) | 0) this.e32(ea, r[k]);
          break;
        }
        case 48: case 49: {                                                              // lfs, lfsu
          this.exigeFp();
          const ea = (op === 49 || ra) ? (r[ra] + simm) | 0 : simm;
          const v = bitsASimple(this.l32(ea) >>> 0);
          f0[rd] = v; f1[rd] = v;
          if (op === 49) r[ra] = ea;
          break;
        }
        case 50: case 51: {                                                              // lfd, lfdu
          this.exigeFp();
          const ea = (op === 51 || ra) ? (r[ra] + simm) | 0 : simm;
          u0[2 * rd + 1] = this.l32(ea); u0[2 * rd] = this.l32(ea + 4);
          if (op === 51) r[ra] = ea;
          break;
        }
        case 52: case 53: {                                                              // stfs, stfsu
          this.exigeFp();
          const ea = (op === 53 || ra) ? (r[ra] + simm) | 0 : simm;
          this.e32(ea, convertirASimple(u0[2 * rd + 1], u0[2 * rd]));
          if (op === 53) r[ra] = ea;
          break;
        }
        case 54: case 55: {                                                              // stfd, stfdu
          this.exigeFp();
          const ea = (op === 55 || ra) ? (r[ra] + simm) | 0 : simm;
          this.e32(ea, u0[2 * rd + 1]); this.e32(ea + 4, u0[2 * rd]);
          if (op === 55) r[ra] = ea;
          break;
        }
        case 56: case 57: case 60: case 61: {                                            // psq_l(u), psq_st(u)
          this.exigeLsq();
          const d12 = (ins << 20) >> 20;
          const upd = op === 57 || op === 61;
          const ea = (upd || ra) ? (r[ra] + d12) | 0 : d12;
          const w = (ins >>> 15) & 1, i = (ins >>> 12) & 7;
          if (op < 60) this.decuantizar(rd, ea, w, i); else this.cuantizar(rd, ea, w, i);
          if (upd) r[ra] = ea;
          break;
        }
        case 59: this.op59(ins, rd, ra, rb); break;
        case 63: this.op63(ins, rd, ra, rb); break;
        default: throw this.desconocida(ins, pc);
      }
      pc = npc;
    }
    } catch (e) {
      this.pc = pc; this.instrucciones = n;
      e.message += ' (pc 0x' + (pc >>> 0).toString(16) + ', instrucción ' + n + ')';
      throw e;
    }
  }

  desconocida(ins, pc) {
    return new Error('instrucción no soportada 0x' + (ins >>> 0).toString(16).padStart(8, '0') +
      '');
  }

  op19(ins, bo, bi, rb, npc) {
    const xo = (ins >>> 1) & 0x3FF;
    switch (xo) {
      case 16: case 528: {                                    // bclr, bcctr
        if (xo === 16 && !(bo & 4)) this.ctr = (this.ctr - 1) | 0;
        if (xo === 528 && !(bo & 4)) throw new Error('bcctr con BO que decrementa CTR');
        const ctrOk = (bo & 4) || (((this.ctr !== 0) ? 1 : 0) ^ ((bo >>> 1) & 1));
        const condOk = (bo & 16) || (((this.cr >>> (31 - bi)) & 1) === ((bo >>> 3) & 1));
        const destino = (xo === 16 ? this.lr : this.ctr) & ~3;
        if (ins & 1) this.lr = npc;
        return (ctrOk && condOk) ? destino : npc;
      }
      case 0: {                                               // mcrf
        const s = (ins >>> 18) & 7;
        this.ponCr((ins >>> 23) & 7, (this.cr >>> (28 - 4 * s)) & 0xF);
        return npc;
      }
      case 150: return npc;                                   // isync
      case 33: case 129: case 193: case 225: case 257: case 289: case 417: case 449: {
        const a = (this.cr >>> (31 - bi)) & 1, b = (this.cr >>> (31 - rb)) & 1;
        let v;
        switch (xo) {
          case 257: v = a & b; break;         // crand
          case 129: v = a & (b ^ 1); break;   // crandc
          case 289: v = (a ^ b) ^ 1; break;   // creqv
          case 225: v = (a & b) ^ 1; break;   // crnand
          case 33: v = (a | b) ^ 1; break;    // crnor
          case 449: v = a | b; break;         // cror
          case 417: v = a | (b ^ 1); break;   // crorc
          case 193: v = a ^ b; break;         // crxor
        }
        const m = 1 << (31 - bo);
        this.cr = v ? (this.cr | m) : (this.cr & ~m);
        return npc;
      }
      default: throw this.desconocida(ins);
    }
  }

  op31(ins, rd, ra, rb) {
    const r = this.r;
    let xo = (ins >>> 1) & 0x3FF;
    const rc = ins & 1;
    // formas XO con OE (bit 21)
    if (xo & 0x200) {
      const x9 = xo & 0x1FF;
      if (x9 === 8 || x9 === 10 || x9 === 40 || x9 === 104 || x9 === 136 || x9 === 138 || x9 === 200 ||
          x9 === 202 || x9 === 232 || x9 === 234 || x9 === 235 || x9 === 266 || x9 === 459 || x9 === 491) xo = x9;
    }
    const oe = (ins >>> 10) & 1;
    const ea = () => (ra ? (r[ra] + r[rb]) | 0 : r[rb]);
    switch (xo) {
      case 266: this.suma(rd, r[ra], r[rb], 0, false, ins, true); break;            // add
      case 10: this.suma(rd, r[ra], r[rb], 0, true, ins, true); break;              // addc
      case 138: this.suma(rd, r[ra], r[rb], this.ca, true, ins, true); break;       // adde
      case 234: this.suma(rd, r[ra], -1, this.ca, true, ins, true); break;          // addme
      case 202: this.suma(rd, r[ra], 0, this.ca, true, ins, true); break;           // addze
      case 40: this.suma(rd, ~r[ra], r[rb], 1, false, ins, true); break;            // subf
      case 8: this.suma(rd, ~r[ra], r[rb], 1, true, ins, true); break;              // subfc
      case 136: this.suma(rd, ~r[ra], r[rb], this.ca, true, ins, true); break;      // subfe
      case 232: this.suma(rd, ~r[ra], -1, this.ca, true, ins, true); break;         // subfme
      case 200: this.suma(rd, ~r[ra], 0, this.ca, true, ins, true); break;          // subfze
      case 104: this.suma(rd, ~r[ra], 0, 1, false, ins, true); break;               // neg
      case 235: {                                                                    // mullw
        const a = r[ra], b = r[rb];
        r[rd] = Math.imul(a, b);
        if (oe) { const p = BigInt(a) * BigInt(b); this.ponOv(p < -2147483648n || p > 2147483647n ? 1 : 0); }
        if (rc) this.cr0(r[rd]);
        break;
      }
      case 75: r[rd] = mulhs(r[ra], r[rb]); if (rc) this.cr0(r[rd]); break;          // mulhw
      case 11: r[rd] = mulhu(r[ra], r[rb]); if (rc) this.cr0(r[rd]); break;          // mulhwu
      case 491: {                                                                    // divw
        const a = r[ra], b = r[rb];
        const des = b === 0 || (a === -2147483648 && b === -1);
        r[rd] = des ? (a < 0 ? -1 : 0) : (a / b) | 0;
        if (oe) this.ponOv(des ? 1 : 0);
        if (rc) this.cr0(r[rd]);
        break;
      }
      case 459: {                                                                    // divwu
        const a = r[ra] >>> 0, b = r[rb] >>> 0;
        r[rd] = b === 0 ? 0 : Math.floor(a / b);
        if (oe) this.ponOv(b === 0 ? 1 : 0);
        if (rc) this.cr0(r[rd]);
        break;
      }
      case 0: case 32: {                                                             // cmp, cmpl
        let a = r[ra], b = r[rb];
        if (xo === 32) { a >>>= 0; b >>>= 0; }
        this.ponCr((ins >>> 23) & 7, (a < b ? 8 : a > b ? 4 : 2) | this.so);
        break;
      }
      case 28: r[ra] = r[rd] & r[rb]; if (rc) this.cr0(r[ra]); break;               // and
      case 60: r[ra] = r[rd] & ~r[rb]; if (rc) this.cr0(r[ra]); break;              // andc
      case 444: r[ra] = r[rd] | r[rb]; if (rc) this.cr0(r[ra]); break;              // or
      case 412: r[ra] = r[rd] | ~r[rb]; if (rc) this.cr0(r[ra]); break;             // orc
      case 316: r[ra] = r[rd] ^ r[rb]; if (rc) this.cr0(r[ra]); break;              // xor
      case 476: r[ra] = ~(r[rd] & r[rb]); if (rc) this.cr0(r[ra]); break;           // nand
      case 124: r[ra] = ~(r[rd] | r[rb]); if (rc) this.cr0(r[ra]); break;           // nor
      case 284: r[ra] = ~(r[rd] ^ r[rb]); if (rc) this.cr0(r[ra]); break;           // eqv
      case 954: r[ra] = (r[rd] << 24) >> 24; if (rc) this.cr0(r[ra]); break;        // extsb
      case 922: r[ra] = (r[rd] << 16) >> 16; if (rc) this.cr0(r[ra]); break;        // extsh
      case 26: r[ra] = Math.clz32(r[rd]); if (rc) this.cr0(r[ra]); break;           // cntlzw
      case 24: { const n = r[rb] & 63; r[ra] = n & 32 ? 0 : r[rd] << n; if (rc) this.cr0(r[ra]); break; }   // slw
      case 536: { const n = r[rb] & 63; r[ra] = n & 32 ? 0 : r[rd] >>> n; if (rc) this.cr0(r[ra]); break; } // srw
      case 792: {                                                                    // sraw
        const n = r[rb] & 63, s = r[rd];
        if (n & 32) { r[ra] = s < 0 ? -1 : 0; this.ca = s < 0 ? 1 : 0; }
        else { r[ra] = s >> n; this.ca = (s < 0 && n > 0 && (s << (32 - n)) !== 0) ? 1 : 0; }
        if (rc) this.cr0(r[ra]);
        break;
      }
      case 824: {                                                                    // srawi
        const n = rb, s = r[rd];
        r[ra] = s >> n;
        this.ca = (s < 0 && n > 0 && (s << (32 - n)) !== 0) ? 1 : 0;
        if (rc) this.cr0(r[ra]);
        break;
      }
      case 19: r[rd] = this.cr; break;                                               // mfcr
      case 144: {                                                                    // mtcrf
        const crm = (ins >>> 12) & 0xFF;
        let m = 0;
        for (let k = 0; k < 8; k++) if (crm & (0x80 >>> k)) m |= 0xF << (28 - 4 * k);
        this.cr = (this.cr & ~m) | (r[rd] & m);
        break;
      }
      case 512: {                                                                    // mcrxr
        this.ponCr((ins >>> 23) & 7, (this.xer() >>> 28) & 0xF);
        this.so = 0; this.ov = 0; this.ca = 0;
        break;
      }
      case 83: r[rd] = this.msr; break;                                              // mfmsr
      case 146: this.msr = r[rd] >>> 0; break;                                       // mtmsr
      case 339: case 371: {                                                          // mfspr, mftb
        const n = ((ins >>> 16) & 31) | (((ins >>> 11) & 31) << 5);
        if (xo === 371) { r[rd] = n === 268 ? this.instrucciones | 0 : 0; break; }
        if (n === 1) r[rd] = this.xer();
        else if (n === 8) r[rd] = this.lr;
        else if (n === 9) r[rd] = this.ctr;
        else r[rd] = this.spr[n];
        break;
      }
      case 467: {                                                                    // mtspr
        const n = ((ins >>> 16) & 31) | (((ins >>> 11) & 31) << 5);
        if (n === 1) this.ponXer(r[rd] >>> 0);
        else if (n === 8) this.lr = r[rd];
        else if (n === 9) this.ctr = r[rd];
        else this.spr[n] = r[rd] >>> 0;
        break;
      }
      // cargas y guardados indexados
      case 23: r[rd] = this.l32(ea()); break;                                        // lwzx
      case 55: { const e = (r[ra] + r[rb]) | 0; r[rd] = this.l32(e); r[ra] = e; break; }  // lwzux
      case 87: r[rd] = this.l8(ea()); break;                                         // lbzx
      case 119: { const e = (r[ra] + r[rb]) | 0; r[rd] = this.l8(e); r[ra] = e; break; }  // lbzux
      case 279: r[rd] = this.l16(ea()); break;                                       // lhzx
      case 311: { const e = (r[ra] + r[rb]) | 0; r[rd] = this.l16(e); r[ra] = e; break; } // lhzux
      case 343: r[rd] = (this.l16(ea()) << 16) >> 16; break;                         // lhax
      case 375: { const e = (r[ra] + r[rb]) | 0; r[rd] = (this.l16(e) << 16) >> 16; r[ra] = e; break; } // lhaux
      case 151: this.e32(ea(), r[rd]); break;                                        // stwx
      case 183: { const e = (r[ra] + r[rb]) | 0; this.e32(e, r[rd]); r[ra] = e; break; } // stwux
      case 215: this.e8(ea(), r[rd]); break;                                         // stbx
      case 247: { const e = (r[ra] + r[rb]) | 0; this.e8(e, r[rd]); r[ra] = e; break; }  // stbux
      case 407: this.e16(ea(), r[rd]); break;                                        // sthx
      case 439: { const e = (r[ra] + r[rb]) | 0; this.e16(e, r[rd]); r[ra] = e; break; } // sthux
      case 534: { const e = ea(); r[rd] = this.mmio(e) ? 0 : this.dv.getUint32(this.fis(e), true) | 0; break; }          // lwbrx
      case 790: { const e = ea(); r[rd] = this.mmio(e) ? 0 : this.dv.getUint16(this.fis(e), true); break; }              // lhbrx
      case 662: { const e = ea(); if (!this.mmio(e, 1)) this.dv.setUint32(this.fis(e), r[rd] >>> 0, true); break; }     // stwbrx
      case 918: { const e = ea(); if (!this.mmio(e, 1)) this.dv.setUint16(this.fis(e), r[rd] & 0xFFFF, true); break; }   // sthbrx
      case 535: case 567: {                                                          // lfsx, lfsux
        this.exigeFp();
        const e = xo === 567 ? (r[ra] + r[rb]) | 0 : ea();
        const v = bitsASimple(this.l32(e) >>> 0); this.f0[rd] = v; this.f1[rd] = v;
        if (xo === 567) r[ra] = e;
        break;
      }
      case 599: case 631: {                                                          // lfdx, lfdux
        this.exigeFp();
        const e = xo === 631 ? (r[ra] + r[rb]) | 0 : ea();
        this.u0[2 * rd + 1] = this.l32(e); this.u0[2 * rd] = this.l32(e + 4);
        if (xo === 631) r[ra] = e;
        break;
      }
      case 663: case 695: {                                                          // stfsx, stfsux
        this.exigeFp();
        const e = xo === 695 ? (r[ra] + r[rb]) | 0 : ea();
        this.e32(e, convertirASimple(this.u0[2 * rd + 1], this.u0[2 * rd]));
        if (xo === 695) r[ra] = e;
        break;
      }
      case 727: case 759: {                                                          // stfdx, stfdux
        this.exigeFp();
        const e = xo === 759 ? (r[ra] + r[rb]) | 0 : ea();
        this.e32(e, this.u0[2 * rd + 1]); this.e32(e + 4, this.u0[2 * rd]);
        if (xo === 759) r[ra] = e;
        break;
      }
      case 983: this.exigeFp(); this.e32(ea(), this.u0[2 * rd]); break;              // stfiwx
      case 1014: {                                                                   // dcbz
        const e = ea() & ~31;
        for (let k = 0; k < 32; k += 4) this.e32(e + k, 0);
        break;
      }
      case 54: case 86: case 278: case 246: case 470: case 982: case 598: case 854: break; // dcbst dcbf dcbt dcbtst dcbi icbi sync eieio
      default: throw this.desconocida(ins);
    }
  }

  // Coma flotante de simple precisión (opcode 59).
  op59(ins, d, a, b) {
    this.exigeFp(); this.noFpscr(ins);
    const f0 = this.f0, c = (ins >>> 6) & 31;
    switch ((ins >>> 1) & 31) {
      case 18: this.ponSimple(d, nanPpc(f0[a] / f0[b], f0[a], f0[b])); break;      // fdivs
      case 20: this.ponSimple(d, nanPpc(f0[a] - f0[b], f0[a], f0[b])); break;      // fsubs
      case 21: this.ponSimple(d, nanPpc(f0[a] + f0[b], f0[a], f0[b])); break;      // fadds
      case 25: { const cc = force25(f0[c]); this.ponSimple(d, nanPpc(f0[a] * cc, f0[a], cc)); break; } // fmuls
      case 24: { const u0 = this.u0, u1 = this.u1; aproxInverso(u0[2 * b + 1], u0[2 * b]);           // fres
        u0[2 * d] = u1[2 * d] = tu[0]; u0[2 * d + 1] = u1[2 * d + 1] = tu[1]; break; }
      case 28: { const cc = force25(f0[c]); this.ponSimple(d, nanPpc(fma(f0[a], cc, -f0[b], true), f0[a], f0[b], cc)); break; } // fmsubs
      case 29: { const cc = force25(f0[c]); this.ponSimple(d, nanPpc(fma(f0[a], cc, f0[b], true), f0[a], f0[b], cc)); break; } // fmadds
      case 30: { const cc = force25(f0[c]), t = nanPpc(fma(f0[a], cc, -f0[b], true), f0[a], f0[b], cc); this.ponSimple(d, Number.isNaN(t) ? t : -t); break; } // fnmsubs
      case 31: { const cc = force25(f0[c]), t = nanPpc(fma(f0[a], cc, f0[b], true), f0[a], f0[b], cc); this.ponSimple(d, Number.isNaN(t) ? t : -t); break; }  // fnmadds
      default: throw this.desconocida(ins);
    }
  }

  // Coma flotante de doble precisión (opcode 63): solo ps0.
  op63(ins, d, a, b) {
    this.exigeFp();
    const f0 = this.f0, u0 = this.u0, c = (ins >>> 6) & 31;
    const x5 = (ins >>> 1) & 31;
    if (x5 >= 18 && x5 !== 22 && x5 !== 24 && x5 !== 27) {
      this.noFpscr(ins);
      switch (x5) {
        case 18: f0[d] = nanPpc(f0[a] / f0[b], f0[a], f0[b]); return;            // fdiv
        case 20: f0[d] = nanPpc(f0[a] - f0[b], f0[a], f0[b]); return;            // fsub
        case 21: f0[d] = nanPpc(f0[a] + f0[b], f0[a], f0[b]); return;            // fadd
        case 23: f0[d] = (f0[a] >= -0) ? f0[c] : f0[b]; return;                   // fsel
        case 25: f0[d] = nanPpc(f0[a] * f0[c], f0[a], f0[c]); return;            // fmul
        case 26: aproxRaizInversa(u0[2 * b + 1], u0[2 * b]); u0[2 * d] = tu[0]; u0[2 * d + 1] = tu[1]; return;   // frsqrte
        case 28: f0[d] = nanPpc(fma(f0[a], f0[c], -f0[b], false), f0[a], f0[b], f0[c]); return; // fmsub
        case 29: f0[d] = nanPpc(fma(f0[a], f0[c], f0[b], false), f0[a], f0[b], f0[c]); return;  // fmadd
        case 30: { const t = nanPpc(fma(f0[a], f0[c], -f0[b], false), f0[a], f0[b], f0[c]); f0[d] = Number.isNaN(t) ? t : -t; return; } // fnmsub
        case 31: { const t = nanPpc(fma(f0[a], f0[c], f0[b], false), f0[a], f0[b], f0[c]); f0[d] = Number.isNaN(t) ? t : -t; return; }  // fnmadd
        default: throw this.desconocida(ins);
      }
    }
    const xo = (ins >>> 1) & 0x3FF;
    switch (xo) {
      case 0: this.fcmp((ins >>> 23) & 7, f0[a], f0[b]); return;                 // fcmpu
      case 32: this.fcmp((ins >>> 23) & 7, f0[a], f0[b]); return;                // fcmpo (sin NaN)
      case 12: this.noFpscr(ins); this.ponSimple(d, f0[b]); return;              // frsp
      case 14: this.noFpscr(ins); this.fctiw(d, f0[b], false); return;           // fctiw (RN=0)
      case 15: this.noFpscr(ins); this.fctiw(d, f0[b], true); return;            // fctiwz
      case 72: this.noFpscr(ins); u0[2 * d] = u0[2 * b]; u0[2 * d + 1] = u0[2 * b + 1]; return;            // fmr
      case 40: this.noFpscr(ins); u0[2 * d] = u0[2 * b]; u0[2 * d + 1] = (u0[2 * b + 1] ^ 0x80000000) >>> 0; return; // fneg
      case 264: this.noFpscr(ins); u0[2 * d] = u0[2 * b]; u0[2 * d + 1] = u0[2 * b + 1] & 0x7FFFFFFF; return;      // fabs
      case 136: this.noFpscr(ins); u0[2 * d] = u0[2 * b]; u0[2 * d + 1] = (u0[2 * b + 1] | 0x80000000) >>> 0; return; // fnabs
      case 134: {                                                                // mtfsfi
        const campo = (ins >>> 23) & 7, imm = (ins >>> 12) & 0xF;
        if (campo === 7 && imm !== 0) throw new Error('mtfsfi con RN o NI distinto de 0: no soportado');
        const s = 28 - 4 * campo;
        this.fpscr = (this.fpscr & ~(0xF << s)) | (imm << s);
        return;
      }
      case 70: case 38: {                                                        // mtfsb0, mtfsb1
        if (xo === 38 && d >= 29) throw new Error('mtfsb1 de RN o NI: no soportado');
        const m = 1 << (31 - d);
        this.fpscr = xo === 38 ? (this.fpscr | m) : (this.fpscr & ~m);
        return;
      }
      default: throw new Error('instrucción de coma flotante no soportada (o lee FPSCR) 0x' + (ins >>> 0).toString(16));
    }
  }

  // Paired singles (opcode 4).
  op4(ins, d, a, b) {
    this.exigeFp(); this.exigePs(); this.noFpscr(ins);
    const f0 = this.f0, f1 = this.f1, u0 = this.u0, u1 = this.u1, r = this.r, c = (ins >>> 6) & 31;
    const x5 = (ins >>> 1) & 31, x6 = (ins >>> 1) & 63, x10 = (ins >>> 1) & 0x3FF;
    const pon = (p0, p1) => { f0[d] = Math.fround(p0); f1[d] = Math.fround(p1); };
    switch (x5) {
      case 10: pon(nanPpc(f0[a] + f1[b], f0[a], f1[b]), f1[c]); return;           // ps_sum0
      case 11: pon(f0[c], nanPpc(f0[a] + f1[b], f0[a], f1[b])); return;           // ps_sum1
      case 12: { const c0 = force25(f0[c]); pon(nanPpc(f0[a] * c0, f0[a], c0), nanPpc(f1[a] * c0, f1[a], c0)); return; } // ps_muls0
      case 13: { const c1 = force25(f1[c]); pon(nanPpc(f0[a] * c1, f0[a], c1), nanPpc(f1[a] * c1, f1[a], c1)); return; } // ps_muls1
      case 14: { const cc = force25(f0[c]); pon(nanPpc(fma(f0[a], cc, f0[b], true), f0[a], f0[b], cc), nanPpc(fma(f1[a], cc, f1[b], true), f1[a], f1[b], cc)); return; } // ps_madds0
      case 15: { const cc = force25(f1[c]); pon(nanPpc(fma(f0[a], cc, f0[b], true), f0[a], f0[b], cc), nanPpc(fma(f1[a], cc, f1[b], true), f1[a], f1[b], cc)); return; } // ps_madds1
      case 18: pon(nanPpc(f0[a] / f0[b], f0[a], f0[b]), nanPpc(f1[a] / f1[b], f1[a], f1[b])); return; // ps_div
      case 20: pon(nanPpc(f0[a] - f0[b], f0[a], f0[b]), nanPpc(f1[a] - f1[b], f1[a], f1[b])); return; // ps_sub
      case 21: pon(nanPpc(f0[a] + f0[b], f0[a], f0[b]), nanPpc(f1[a] + f1[b], f1[a], f1[b])); return; // ps_add
      case 23: {                                                                   // ps_sel
        const p0 = f0[a] >= -0 ? f0[c] : f0[b], p1 = f1[a] >= -0 ? f1[c] : f1[b];
        f0[d] = p0; f1[d] = p1; return;
      }
      case 25: { const c0 = force25(f0[c]), c1 = force25(f1[c]); pon(nanPpc(f0[a] * c0, f0[a], c0), nanPpc(f1[a] * c1, f1[a], c1)); return; } // ps_mul
      case 28: { const c0 = force25(f0[c]), c1 = force25(f1[c]); pon(nanPpc(fma(f0[a], c0, -f0[b], true), f0[a], f0[b], c0), nanPpc(fma(f1[a], c1, -f1[b], true), f1[a], f1[b], c1)); return; } // ps_msub
      case 29: { const c0 = force25(f0[c]), c1 = force25(f1[c]); pon(nanPpc(fma(f0[a], c0, f0[b], true), f0[a], f0[b], c0), nanPpc(fma(f1[a], c1, f1[b], true), f1[a], f1[b], c1)); return; } // ps_madd
      case 30: case 31: {                                                          // ps_nmsub, ps_nmadd
        const s = x5 === 30 ? -1 : 1;
        const c0 = force25(f0[c]), c1 = force25(f1[c]);
        const t0 = nanPpc(fma(f0[a], c0, s * f0[b], true), f0[a], f0[b], c0), t1 = nanPpc(fma(f1[a], c1, s * f1[b], true), f1[a], f1[b], c1);
        pon(Number.isNaN(t0) ? t0 : -t0, Number.isNaN(t1) ? t1 : -t1); return;
      }
      case 24: case 26: {                                                          // ps_res, ps_rsqrte
        const f = x5 === 24 ? aproxInverso : aproxRaizInversa;
        f(u0[2 * b + 1], u0[2 * b]); if (x5 === 26) simpleDeBits(); const h0 = tu[1], l0 = tu[0];
        f(u1[2 * b + 1], u1[2 * b]); if (x5 === 26) simpleDeBits();
        u0[2 * d] = l0; u0[2 * d + 1] = h0; u1[2 * d] = tu[0]; u1[2 * d + 1] = tu[1]; return;
      }
    }
    if (x6 === 6 || x6 === 7 || x6 === 38 || x6 === 39) {                         // psq_lx, psq_stx, psq_lux, psq_stux
      this.exigeLsq();
      const upd = x6 >= 38;
      const ea = (upd || a) ? (r[a] + r[b]) | 0 : r[b];
      const w = (ins >>> 10) & 1, i = (ins >>> 7) & 7;
      if (x6 === 6 || x6 === 38) this.decuantizar(d, ea, w, i); else this.cuantizar(d, ea, w, i);
      if (upd) r[a] = ea;
      return;
    }
    switch (x10) {
      case 0: case 32: this.fcmp((ins >>> 23) & 7, f0[a], f0[b]); return;          // ps_cmpu0, ps_cmpo0
      case 64: case 96: this.fcmp((ins >>> 23) & 7, f1[a], f1[b]); return;         // ps_cmpu1, ps_cmpo1
      case 40: u0[2 * d] = u0[2 * b]; u0[2 * d + 1] = (u0[2 * b + 1] ^ 0x80000000) >>> 0;   // ps_neg
        u1[2 * d] = u1[2 * b]; u1[2 * d + 1] = (u1[2 * b + 1] ^ 0x80000000) >>> 0; return;
      case 72: u0[2 * d] = u0[2 * b]; u0[2 * d + 1] = u0[2 * b + 1];               // ps_mr
        u1[2 * d] = u1[2 * b]; u1[2 * d + 1] = u1[2 * b + 1]; return;
      case 136: u0[2 * d] = u0[2 * b]; u0[2 * d + 1] = (u0[2 * b + 1] | 0x80000000) >>> 0;  // ps_nabs
        u1[2 * d] = u1[2 * b]; u1[2 * d + 1] = (u1[2 * b + 1] | 0x80000000) >>> 0; return;
      case 264: u0[2 * d] = u0[2 * b]; u0[2 * d + 1] = u0[2 * b + 1] & 0x7FFFFFFF;  // ps_abs
        u1[2 * d] = u1[2 * b]; u1[2 * d + 1] = u1[2 * b + 1] & 0x7FFFFFFF; return;
      case 528: case 560: case 592: case 624: {                                    // ps_merge00/01/10/11
        const pa = x10 === 592 || x10 === 624 ? f1[a] : f0[a];
        const pb = x10 === 560 || x10 === 624 ? f1[b] : f0[b];
        f0[d] = pa; f1[d] = pb; return;
      }
      default: throw this.desconocida(ins);
    }
  }

  resultados() {
    const l = (o) => this.dv.getUint32((RES_BASE + o) & 0x3FFFFFFF);
    const nsumas = Math.min(8, l(0x0C));
    const sumas = [];
    for (let i = 0; i < nsumas; i++) sumas.push('0x' + l(0x10 + 4 * i).toString(16).padStart(8, '0'));
    return {
      firma: l(0) === 0x47435052, id: l(4), vueltas: l(8), sumas,
      fin: l(0x40) === 0x46494E21,
    };
  }
}

function ejecutarDol(ruta, opciones = {}) {
  const fs = require('fs');
  const cpu = new Gekko();
  const dol = cargarDol(new Uint8Array(fs.readFileSync(ruta)), cpu.ram);
  cpu.pc = dol.entrada | 0;
  if (opciones.perfil) cpu.perfil = new Map();
  estadFma = { rapidas: 0, exactas: 0 };
  const t0 = process.hrtime.bigint();
  const estado = cpu.ejecutar(opciones.max || 2e10);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { cpu, estado, ms, res: cpu.resultados(), instrucciones: cpu.instrucciones, fma: estadFma };
}

module.exports = { Gekko, cargarDol, ejecutarDol, fma, force25 };

if (require.main === module) {
  const args = process.argv.slice(2);
  const ruta = args.find((a) => !a.startsWith('--'));
  if (!ruta) { console.error('uso: node interprete.cjs programa.dol [--max N] [--perfil] [--json]'); process.exit(2); }
  const i = args.indexOf('--max');
  const max = i >= 0 ? Number(args[i + 1]) : undefined;
  const r = ejecutarDol(ruta, { max, perfil: args.includes('--perfil') });
  const salida = {
    programa: require('path').basename(ruta), estado: r.estado, ...r.res,
    instrucciones: r.instrucciones, ms: Math.round(r.ms),
    mips: +(r.instrucciones / r.ms / 1000).toFixed(1), fma: r.fma,
  };
  const iv = args.indexOf('--volcar');
  if (iv >= 0) {
    const [dir, tam] = args[iv + 1].split(':').map(Number);
    const p = dir & 0x3FFFFFFF;
    salida.volcado = Buffer.from(r.cpu.ram.subarray(p, p + tam)).toString('hex');
  }
  if (args.includes('--json')) console.log(JSON.stringify(salida));
  else console.log(salida);
  if (r.cpu.perfil) {
    const l = [...r.cpu.perfil.entries()].sort((x, y) => y[1] - x[1]).slice(0, 40);
    for (const [k, v] of l) console.log(String(k).padStart(8), (100 * v / r.instrucciones).toFixed(2) + ' %');
  }
}
