'use strict';
// Generador de WebAssembly para cada instrucción del Gekko. Semántica tomada del intérprete de
// referencia propio (referencia/interprete.cjs), que a su vez sigue la de Dolphin.
//
// Los registros de la CPU son «ranuras»: 32 GPR, ps0 y ps1 de los 32 FPR, los 8 campos de CR,
// LR, CTR y SO, OV y CA de XER. Cada ranura vive en un local de la función de WebAssembly
// (modo 'locales') o siempre en la memoria compartida (modo 'memoria').
(function (G) {
  const { O, V } = G.wasm;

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
    INTERRUP: 0,    // 1 (con Dolphin, v0.138.0): rfi y WPAR, lo que hace cada interrupción, sin salir
    PORCION: 0,     // 1 (con Dolphin, v0.130.0): los finales de porción, las llamadas del sistema y las SPR con efectos, sin salir
    COMPARTIDA: 0,  // 1: la memoria del núcleo es compartida (dolphin2h, v0.81.14): los módulos la importan así
  };
  // Bases para Dolphin: la RAM, el bloque de estado y el mapa viven en la memoria de Dolphin.
  function ponerBases(b) { if (b.ram !== undefined) M.RAM = b.ram >>> 0; if (b.estado !== undefined) M.ESTADO = b.estado >>> 0; if (b.mapa !== undefined) M.MAPA = b.mapa >>> 0; if (b.spr !== undefined) M.SPRD = b.spr >>> 0; if (b.exc !== undefined) M.EXC = b.exc >>> 0; if (b.l1 !== undefined) M.L1 = b.l1 >>> 0; if (b.l1tam !== undefined) M.L1TAM = b.l1tam >>> 0; if (b.fifoPtr !== undefined) M.FIFO_PTR = b.fifoPtr >>> 0; if (b.fifoBase !== undefined) M.FIFO_BASE = b.fifoBase >>> 0; if (b.reloj !== undefined) M.RELOJ = b.reloj >>> 0; if (b.compartida !== undefined) M.COMPARTIDA = b.compartida ? 1 : 0; if (b.porcion !== undefined) M.PORCION = b.porcion ? 1 : 0; if (b.interrup !== undefined) M.INTERRUP = b.interrup ? 1 : 0; medirRam(); }
  // La RAM de la consola en 32 MB justos (v0.144.0): sumarla es poner un bit, y una dirección se mira con una máscara. Hasta los
  // 32 MB es memoria de Dolphin (los de más se repiten, MMU::ReadFromHardware) y detrás queda un hueco antes de la caché bloqueada
  function medirRam() { M.ANCHA = M.RAM !== 0 && (M.RAM & 0x1FFFFFF) === 0 && !(M.L1TAM > 0 && (M.L1 >>> 0) >= (M.RAM >>> 0) && (M.L1 >>> 0) < (M.RAM >>> 0) + 0x2000000 + HUECO_RAM) ? 1 : 0; }
  const HUECO_RAM = 0x10000;
  // Con una dirección dentro de la RAM en la pila, dónde está en la memoria del anfitrión. Siempre aparte y no en el
  // desplazamiento del acceso: con uno de 8 MB o más, Safari comprueba el resultado con seis instrucciones
  function sumaRam(c) { if (M.RAM) { c.i32(M.RAM | 0); c.op(M.ANCHA ? O.i32_or : O.i32_add); } }
  // Con Dolphin, las SPR se leen y escriben en su propio vector (M.SPRD, sin copiarlas en cada
  // entrada). Se leen todas menos las que Dolphin calcula al leerlas (DEC, tiempo, WPAR, UPMC e
  // IABR) y se escriben solo las que no tienen efectos: DSISR, DAR, SRR0 y 1, SPRG0 a 3 y GQR0 a 7.
  const SPR_LEER_NO = new Set([22, 268, 269, 921, 937, 938, 941, 942, 1010]);
  const SPR_ESCRIBIR = new Set([18, 19, 26, 27, 272, 273, 274, 275, 912, 913, 914, 915, 916, 917, 918, 919]);
  // Con efectos que Dolphin hace en el sitio, sin salir (v0.130.0; F-Zero GX, unas 50 vueltas a Dolphin por campo): el
  // decrementador, HID2 y la DMA de la caché bloqueada. Van por la función del hardware, con una dirección que no existe
  // (SPR_HW más el número) y BYTES_SPR. DMAU no tiene efectos
  const SPR_EFECTOS = new Set([22, 920, 923]), SPR_HW = 0xCC00F000, BYTES_SPR = 0x100;
  // La llamada del sistema (sc) salta a 0xC00. El sistema de la consola pone allí siempre lo mismo: HID0 con y sin el bit
  // que espera a la memoria, y vuelve. Los parches de Dolphin para F-Zero GX dejan solo la vuelta
  const VECTOR_SC = [0x7D30FAA6, 0x612A0008, 0x7D50FBA6, 0x4C00012C, 0x7C0004AC, 0x7D30FBA6, 0x4C000064], RFI = 0x4C000064;
  const alReves = (x) => (((x & 0xFF) << 24) | ((x & 0xFF00) << 8) | ((x >>> 8) & 0xFF00) | (x >>> 24)) | 0;
  // El acceso a una ranura: con la dirección de su bloque en la pila (M.ESTADO) y un desplazamiento pequeño (v0.100.0). En
  // ARM, un desplazamiento enorme son dos o tres instrucciones más en cada acceso; la base aparte se calcula una vez
  function desRanura(s) { return dirRanura(s) - M.ESTADO; }
  // Una SPR: deja la base en la pila y devuelve el desplazamiento
  function baseSpr(c, n) { if (M.SPRD) { c.i32(M.SPRD | 0); return 4 * n; } c.i32(M.ESTADO | 0); return M.SPR + 4 * n; }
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
  // Plan de un acceso a memoria (v0.95.3): GRUPO, con la base ya comprobada en un local; CONSTANTE, una dirección
  // que se sabe al traducir; LENTO, por las ayudas, que miran la dirección en cada acceso
  const GRUPO = 1, CONSTANTE = 2, LENTO = 3;
  // Las operaciones que se hacen por pares y de quién leen: 1, frA; 2, frB; 4, frC. Con 8, de una multiplicación y una suma
  // redondeadas una sola vez: necesita que el motor las haga así (M.FMA)
  const PARES = { ps_add: 3, ps_sub: 3, ps_div: 3, ps_mul: 5, ps_muls0: 5, ps_muls1: 5, ps_madd: 15, ps_msub: 15, ps_nmadd: 15, ps_nmsub: 15, ps_madds0: 15, ps_madds1: 15,
    ps_sum0: 7, ps_sum1: 7, ps_neg: 2, ps_abs: 2, ps_nabs: 2, ps_mr: 2, ps_sel: 7, ps_merge00: 3, ps_merge01: 3, ps_merge10: 3, ps_merge11: 3 };
  // ¿Redondea el motor una sola vez en f32x4.relaxed_madd? En los procesadores del iPhone, siempre; en otros, según su FMA
  function probarFma() {
    // (a, b, c) -> el carril 0 de madd con los tres repetidos
    const b = [0, 97, 115, 109, 1, 0, 0, 0, 1, 8, 1, 96, 3, 125, 125, 125, 1, 125, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 22, 1, 20, 0, 32, 0, 253, 19, 32, 1, 253, 19, 32, 2, 253, 19, 253, 133, 2, 253, 31, 0, 11];
    try { const f = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(b))).exports.f, e = 2 ** -23; return f(1 + e, 1 + e, -1 - 2 * e) === e * e && f(1 + e, 1 + e, 0) === 1 + 2 * e ? 1 : 0; } catch { return 0; }
  }
  const GIRA32 = [3, 2, 1, 0, 7, 6, 5, 4, 11, 10, 9, 8, 15, 14, 13, 12];
  const GIRA64 = [7, 6, 5, 4, 3, 2, 1, 0, 15, 14, 13, 12, 11, 10, 9, 8];
  // Dónde está en la memoria del anfitrión una dirección de la consola (RAM o caché bloqueada), o -1
  function anfitrion(ea, tam) {
    ea >>>= 0;
    if (ea < 0x80000000) return -1;
    const f = ea & 0x3FFFFFFF; if (f + tam <= 0x01800000) return M.RAM + f;
    const d = ea - 0xE0000000; return d >= 0 && d + tam <= M.L1TAM ? M.L1 + d : -1;
  }
  function esTubo(ea) { return M.FIFO_PTR !== 0 && ((ea & 0xFFFFF000) >>> 0) === 0xCC008000; }

  class Emisor {
    constructor(ctx, codigo) {
      this.ctx = ctx; this.c = codigo;
      this.locales = [];               // tipos de los locales (sin parámetros)
      this.nParams = 0;
      this.loc = new Int32Array(NS).fill(-1);
      this.pool = { i32: [], i64: [], f64: [], f32: [], v128: [] }; this.usoPool = { i32: 0, i64: 0, f64: 0, f32: 0, v128: 0 };
      this.lee = null; this.escribe = null;    // registro de usos (modo grabación)
      this.segura = -1;   // local con una base que siempre es RAM (r1, r2 o r13): sin comprobación MMIO
      this.limpio = new Set();         // ranuras cuyo local coincide con la memoria (en un tramo recto)
      this.pendiente = new Set();      // ranuras que una llamada ha cambiado en memoria: el local está viejo
      // Accesos por grupos (v0.95.3): el plan de la instrucción (lo pone el traductor, planTramo), los locales que duran
      // todo el bloque y la tubería de órdenes abierta (bytes ya escritos, -1 cerrada)
      this.plan = null; this.poolP = { i32: [], f64: [], v128: [] }; this.usoP = { i32: 0, f64: 0, v128: 0 };
      this.dcFuera = false; this.crudos = new Int32Array(32).fill(-1); this.juntos = null;   // GPR con su palabra sin girar en un local (de un tramo) y los de la última carga junta
      this.aplaza = null; this.dAct = null;   // la comparación que espera a su salto (v0.95.3) y la instrucción en curso
      this.tuboP = -1; this.tuboN = -1;
      // Las operaciones por pares, las dos mitades de una vez (v0.144.0), en la parte rápida de un tramo: el FPR y la variable
      // con sus dos valores en simple (cada escritura estrena una), las ranuras cuyo doble está sin poner al día y los FPR con
      // las dos mitades iguales. Null: mitad a mitad
      this.par = null; this.viejos = new Set(); this.gemelos = new Set();
      this.simples = null;             // ranuras FPR que se sabe que tienen un valor de precisión simple (Bits), o null
    }
    // ¿La ranura tiene seguro un valor de precisión simple (o NaN o infinito con los 29 bits bajos a 0)?
    simple(s) { return this.simples !== null && this.simples.has(s); }
    // Carga las ranuras pendientes de un conjunto (Bits); el resto se queda en la memoria
    cargarPendientesDe(b) { if (this.pendiente.size) for (const s of [...this.pendiente]) if (b.has(s)) { this.pendiente.delete(s); this.cargarRanura(s); } }
    nuevoLocal(t) { this.locales.push(t); return this.nParams + this.locales.length - 1; }
    t(tipo) {
      const p = this.pool[tipo];
      if (this.usoPool[tipo] >= p.length) p.push(this.nuevoLocal(tipo));
      return p[this.usoPool[tipo]++];
    }
    liberarTemporales() { this.usoPool.i32 = 0; this.usoPool.i64 = 0; this.usoPool.f64 = 0; this.usoPool.f32 = 0; this.usoPool.v128 = 0; }
    // Local que dura hasta el final del bloque
    tp(tipo) { const p = this.poolP[tipo]; if (this.usoP[tipo] >= p.length) p.push(this.nuevoLocal(tipo)); return p[this.usoP[tipo]++]; }
    empezarBloque() { this.usoP.i32 = 0; this.usoP.f64 = 0; this.usoP.v128 = 0; this.tuboN = -1; this.aplaza = null; }

    // --- accesos con plan (v0.95.3)
    // Si el acceso va derecho a la memoria, deja su dirección en la pila y devuelve el desplazamiento; si no, -1
    directo() {
      const p = this.plan;
      if (!p) return -1;
      if (p.modo === GRUPO) { this.c.get(p.g.local); return p.disp - p.g.lo; }
      if (p.modo === CONSTANTE) { const h = anfitrion(p.ea, p.tam); if (h < 0) return -1; this.c.i32((h & ~0xFFF) | 0); return h & 0xFFF; }
      return -1;
    }
    sinBase() { return this.plan !== null && this.plan.modo !== LENTO; }   // la dirección no hace falta
    enTubo() { const p = this.plan; return p !== null && p.modo === CONSTANTE && esTubo(p.ea); }
    // La tubería de órdenes de dibujo: escrituras seguidas en el búfer de Dolphin con un solo puntero y una sola
    // comprobación de los 32 bytes al cerrar. Deja el puntero en la pila y devuelve el desplazamiento
    tubo(bytes) {
      const c = this.c;
      if (this.tuboN < 0) { if (this.tuboP < 0) this.tuboP = this.nuevoLocal('i32'); this.tuboN = 0; c.i32(M.FIFO_PTR | 0); c.mem(O.i32_load, 2, 0); c.set(this.tuboP); }
      c.get(this.tuboP); const o = this.tuboN; this.tuboN += bytes; return o;
    }
    cerrarTubo() {
      const c = this.c, n = this.tuboN;
      this.tuboN = -1;
      if (n <= 0) return;
      c.i32(M.FIFO_PTR | 0); c.get(this.tuboP); c.i32(n); c.op(O.i32_add); c.tee(this.tuboP); c.mem(O.i32_store, 2, 0);
      c.get(this.tuboP); c.i32((M.FIFO_BASE + 32) | 0); c.op(O.i32_ge_u); c.raro().si(); this.hw(this.ctx.ayu.vacia); c.fin();
    }
    // ¿Hay en 0xC00 un vector conocido? (sc; deja 1 o 0)
    vectorSc() {
      const c = this.c;
      const par = (k) => { c.i32(M.RAM | 0); c.mem(O.i64_load, 2, 0xC00 + 8 * k); c.i64((BigInt(alReves(VECTOR_SC[2 * k + 1]) >>> 0) << 32n) | BigInt(alReves(VECTOR_SC[2 * k]) >>> 0)); c.op(O.i64_eq); };
      par(0); par(1); c.op(O.i32_and); par(2); c.op(O.i32_and);
      c.i32(M.RAM | 0); c.mem(O.i32_load, 2, 0xC18); c.i32(alReves(RFI)); c.op(O.i32_eq); c.op(O.i32_and);
      c.i32(M.RAM | 0); c.mem(O.i32_load, 2, 0xC00); c.i32(alReves(RFI)); c.op(O.i32_eq); c.op(O.i32_or);
    }
    // Una llamada que puede llegar a Dolphin (v0.106.0): los ciclos que quedan pasan por el bloque de estado, porque un
    // evento programado dentro los cambia (`Puchi::EnDolphin`)
    hw(f) { const suelta = !this.dcFuera; if (suelta) this.ponDc(); this.c.llamar(f); if (suelta) this.sacaDc(); }
    ponDc() { const c = this.c; c.i32(M.ESTADO | 0); c.get(this.dc !== undefined ? this.dc : 0); c.mem(O.i32_store, 2, M.DC); }
    sacaDc() { const c = this.c; c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.DC); c.set(this.dc !== undefined ? this.dc : 0); }
    // En la parte lenta de un tramo (`dcFuera`), los ciclos están en el bloque de estado de principio a fin: quien vaya
    // a leer su local lo pone antes al día
    dcAlDia() { if (this.dcFuera) this.sacaDc(); }
    fL() { return this.ctx.imp.mmioL; }   // también hace la RAM y la caché bloqueada (ayudas, hwL y hwE)
    fE() { return this.ctx.imp.mmioE; }
    girar(orden) { if (this.c.fijas !== null) { this.c.gira(orden); return; } const v = this.t('v128'); this.c.tee(v); this.c.get(v); this.c.barajar(orden); }   // baraja los bytes del v128 de la cima
    // Medio v128 de la memoria y a la memoria (v0.107.0). Con las cargas «zero» y los guardados por carril, Safari gasta
    // dos instrucciones y un registro a cero en la mitad que nadie lee, y pasa el valor por un registro entero
    carga4(o) { const c = this.c; c.mem(O.f32_load, 2, o); c.simd(V.f32x4_splat); }
    carga8(a, o) { const c = this.c; c.mem(O.f64_load, a, o); c.simd(V.f64x2_splat); }
    deja8(a, o) { const c = this.c; c.simdCarril(V.f64x2_extract, 0); c.mem(O.f64_store, a, o); }
    // Con la dirección en la pila: un simple de la memoria de la consola, como doble
    cargaSimple(o) { const c = this.c; this.carga4(o); this.girar(GIRA32); c.simdCarril(V.f32x4_extract, 0); c.op(O.f64_promote_f32); }
    // Con la dirección y un f32 en la pila: lo guarda con los bytes de la consola
    guardaF32(o) { const c = this.c; c.simd(V.f32x4_splat); this.girar(GIRA32); c.simdCarril(V.f32x4_extract, 0); c.mem(O.f32_store, 2, o); }
    // Deja en la pila el f32 con los bits de stfs (o, con ftz, de psq_st) de la ranura s
    valorF32(s, ftz) {
      const c = this.c;
      if (ftz) { this.bitsSimple(s, true); c.op(O.f32_reinterpret_i32); return; }
      if (this.simple(s)) { this.R(s); c.op(O.f32_demote_f64); return; }
      const tf = this.t('f32');
      this.R(s); c.op(O.f32_demote_f64); c.tee(tf); c.op(O.f64_promote_f32); this.R(s); c.op(O.f64_ne);
      c.raro().si(); this.cortado(s, false); c.op(O.f32_reinterpret_i32); c.set(tf); c.fin();
      c.get(tf);
    }
    // --- pares (v0.144.0)
    // La variable con las dos mitades del FPR r en simple, o -1 si alguna no lo es
    tienePar(r) { return this.par.has(r) || (this.simple(S.F0 + r) && this.simple(S.F1 + r)); }
    parDe(r) {
      let l = this.par.get(r);
      if (l !== undefined) return l;
      const c = this.c; l = this.tp('v128');
      this.R(S.F0 + r);
      if (this.gemelos.has(r)) { c.op(O.f32_demote_f64); c.simd(V.f32x4_splat); }
      else { c.simd(V.f64x2_splat); this.R(S.F1 + r); c.simdCarril(V.f64x2_replace, 1); c.simd(V.f32x4_demote); }
      c.set(l); this.par.set(r, l); return l;
    }
    // El resultado de una operación por pares: los dobles se calculan cuando alguien los lea
    ponPar(r, l) {
      this.par.set(r, l); this.gemelos.delete(r);
      for (const s of [S.F0 + r, S.F1 + r]) { this.viejos.add(s); this.limpio.delete(s); this.pendiente.delete(s); }
    }
    // Pone al día los dobles de un FPR: las dos mitades, o la 0 o la 1
    dobles(r, m0, m1) {
      const c = this.c, l = this.par.get(r), pon = (s) => { c.set(this.loc[s]); this.viejos.delete(s); };
      if (m0 && m1) {
        const t = this.t('v128');
        c.get(l); c.simd(V.f64x2_promote); c.tee(t); c.simdCarril(V.f64x2_extract, 0); pon(S.F0 + r);
        c.get(t); c.simdCarril(V.f64x2_extract, 1); pon(S.F1 + r);
      } else if (m0 || m1) { c.get(l); c.simdCarril(V.f32x4_extract, m0 ? 0 : 1); c.op(O.f64_promote_f32); pon((m0 ? S.F0 : S.F1) + r); }
    }
    // Antes de una instrucción que no va por pares: al día lo que lee (l) y la mitad que no escribe; lo que escribe (e), fuera
    alDia(l, e) {
      if (this.viejos.size) {
        const F = new Set(); for (const s of this.viejos) F.add((s - S.F0) & 31);
        for (const r of F) {
          const v = (s) => this.viejos.has(s), a = S.F0 + r, b = S.F1 + r, hace = (s, o) => v(s) && (l === null || l.has(s) || (e !== null && e.has(o) && !e.has(s)));
          this.dobles(r, hace(a, b), hace(b, a));
        }
      }
      if (e !== null && (e.w1 | e.w2)) for (let r = 0; r < 32; r++) if (e.has(S.F0 + r) || e.has(S.F1 + r)) { this.par.delete(r); this.gemelos.delete(r); this.viejos.delete(S.F0 + r); this.viejos.delete(S.F1 + r); }
    }
    // Las variables de los pares sin poner al día de otro punto (f), desde los dobles
    rehacerPares(f) {
      const c = this.c, F = new Set(); for (const s of f.viejos) F.add((s - S.F0) & 31);
      for (const r of F) { this.R(S.F0 + r); c.simd(V.f64x2_splat); this.R(S.F1 + r); c.simdCarril(V.f64x2_replace, 1); c.simd(V.f32x4_demote); c.set(f.par.get(r)); }
    }
    // ¿psq_st puede llevarse el par sin pasar por los dobles?
    guardaPar(d) {
      const p = this.plan;
      return !d.w && d.n.startsWith('psq_st') && p !== null && this.par.has(d.rd) && (p.modo === GRUPO || (p.modo === CONSTANTE && (esTubo(p.ea) || anfitrion(p.ea, p.tam) >= 0)));
    }
    // El NaN del Gekko en los dos valores de la variable t (como nanPpc): si alguno lo es, el primer operando que ya lo era
    // o el de siempre. Se miran los dos carriles de abajo de una vez
    nanPar(t, ops) {
      const c = this.c;
      c.get(t); c.get(t); c.simd(V.f32x4_eq); c.simdCarril(V.i64x2_extract, 0); c.i64(-1); c.op(O.i64_ne);
      c.raro().si();
      const sigue = (i) => {   // deja en la pila el NaN que toca en cada carril
        if (i === ops.length) { c.v128i32(0x7FC00000); return; }
        c.get(ops[i]); c.v128i32(0x00400000); c.simd(V.or); sigue(i + 1); c.get(ops[i]); c.get(ops[i]); c.simd(V.f32x4_ne); c.simd(V.bitselect);
      };
      sigue(0); c.get(t); c.get(t); c.get(t); c.simd(V.f32x4_ne); c.simd(V.bitselect); c.set(t);
      c.fin();
    }
    // Un carril repetido en todos
    repite(l, k) { const c = this.c, t = this.t('v128'); c.get(l); c.simdCarril(V.f32x4_extract, k); c.simd(V.f32x4_splat); c.set(t); return t; }
    // Hace la instrucción por pares si se puede: falso, que vaya mitad a mitad
    enPares(d) {
      const c = this.c, ra = d.ra, rb = d.rb, rc = d.rc, rd = d.rd, n = d.n;
      if (!n.startsWith('ps_')) return false;
      const ops = PARES[n];
      if (ops === undefined || ((ops & 8) && !M.FMA)) return false;
      if (((ops & 1) && !this.tienePar(ra)) || ((ops & 2) && !this.tienePar(rb)) || ((ops & 4) && !this.tienePar(rc))) return false;
      if (n === 'ps_mr') { this.ponPar(rd, this.parDe(rb)); return true; }   // la misma variable: ninguna se escribe dos veces
      const A = ops & 1 ? this.parDe(ra) : -1, B = ops & 2 ? this.parDe(rb) : -1, C = ops & 4 ? this.parDe(rc) : -1, t = this.tp('v128');
      const dos = (x, y, op) => { c.get(x); c.get(y); c.simd(op); c.set(t); this.nanPar(t, [x, y]); };
      const junta = (x, kx, y, ky) => { c.get(x); if (kx) { c.simdCarril(V.f32x4_extract, 1); c.simd(V.f32x4_splat); } c.get(y); c.simdCarril(V.f32x4_extract, ky); c.simdCarril(V.f32x4_replace, 1); c.set(t); };
      const madd = (x, y, z, resta, niega) => {
        c.get(x); c.get(y); c.get(z); if (resta) c.simd(V.f32x4_neg); c.simd(V.f32x4_madd); if (niega) c.simd(V.f32x4_neg); c.set(t);
        this.nanPar(t, [x, z, y]);
      };
      switch (n) {
        case 'ps_add': dos(A, B, V.f32x4_add); break;
        case 'ps_sub': dos(A, B, V.f32x4_sub); break;
        case 'ps_div': dos(A, B, V.f32x4_div); break;
        case 'ps_mul': dos(A, C, V.f32x4_mul); break;
        case 'ps_muls0': dos(A, this.repite(C, 0), V.f32x4_mul); break;
        case 'ps_muls1': dos(A, this.repite(C, 1), V.f32x4_mul); break;
        case 'ps_madd': madd(A, C, B, false, false); break;
        case 'ps_msub': madd(A, C, B, true, false); break;
        case 'ps_nmadd': madd(A, C, B, false, true); break;
        case 'ps_nmsub': madd(A, C, B, true, true); break;
        case 'ps_madds0': madd(A, this.repite(C, 0), B, false, false); break;
        case 'ps_madds1': madd(A, this.repite(C, 1), B, false, false); break;
        case 'ps_sum0': dos(A, this.repite(B, 1), V.f32x4_add); c.get(t); c.get(C); c.simdCarril(V.f32x4_extract, 1); c.simdCarril(V.f32x4_replace, 1); c.set(t); break;
        case 'ps_sum1': dos(this.repite(A, 0), B, V.f32x4_add); c.get(t); c.get(C); c.simdCarril(V.f32x4_extract, 0); c.simdCarril(V.f32x4_replace, 0); c.set(t); break;
        case 'ps_neg': c.get(B); c.simd(V.f32x4_neg); c.set(t); break;
        case 'ps_abs': c.get(B); c.simd(V.f32x4_abs); c.set(t); break;
        case 'ps_nabs': c.get(B); c.simd(V.f32x4_abs); c.simd(V.f32x4_neg); c.set(t); break;
        case 'ps_sel': c.get(C); c.get(B); c.get(A); c.v128i32(0x80000000 | 0); c.simd(V.f32x4_ge); c.simd(V.bitselect); c.set(t); break;
        case 'ps_merge00': junta(A, 0, B, 0); break;
        case 'ps_merge01': junta(A, 0, B, 1); break;
        case 'ps_merge10': junta(A, 1, B, 0); break;
        case 'ps_merge11': junta(A, 1, B, 1); break;
      }
      this.ponPar(rd, t);
      return true;
    }
    // Los dos valores de un FPR como dos simples con los bytes de la consola (psq_st en float): un v128 en la pila
    parPsq(r) {
      const c = this.c, a = S.F0 + r, b = S.F1 + r;
      const vd = this.t('v128'), vf = this.t('v128'), l = this.par !== null ? this.par.get(r) : undefined;
      if (l !== undefined) { c.get(l); c.set(vf); } else {
      this.R(a); c.simd(V.f64x2_splat); this.R(b); c.simdCarril(V.f64x2_replace, 1); c.tee(vd); c.simd(V.f32x4_demote); c.set(vf);
      if (!(this.simple(a) && this.simple(b))) {
        c.get(vf); c.simd(V.f64x2_promote); c.get(vd); c.simd(V.f64x2_ne); c.simd(V.any_true);
        c.raro().si();
        this.cortado(a, true); c.simd(V.i32x4_splat); this.cortado(b, true); c.simdCarril(V.i32x4_replace, 1); c.set(vf);
        c.fin();
      }
      }
      // lo subnormal, a 0 con su signo
      c.get(vf); c.get(vf); c.v128i32(0x7F800000); c.simd(V.and); c.v128i32(0); c.simd(V.i32x4_eq); c.v128i32(0x7FFFFFFF); c.simd(V.and); c.simd(V.andnot);
      this.girar(GIRA32);
    }

    // --- acceso a ranuras
    R(s) {
      if (this.lee) this.lee.add(s);
      const c = this.c;
      if (this.loc[s] >= 0) { c.get(this.loc[s]); return; }
      c.i32(M.ESTADO | 0); c.mem(tipoRanura(s) === 'f64' ? O.f64_load : O.i32_load, tipoRanura(s) === 'f64' ? 3 : 2, desRanura(s));
    }
    W(s, f) {
      if (this.escribe) this.escribe.add(s);
      this.limpio.delete(s); this.pendiente.delete(s);
      if (s < 32) { this.crudos[s] = -1; if (this.juntos !== null && this.juntos.regs.includes(s)) this.juntos = null; }
      const c = this.c;
      if (this.loc[s] >= 0) { f(); c.set(this.loc[s]); return; }
      c.i32(M.ESTADO | 0); f(); c.mem(tipoRanura(s) === 'f64' ? O.f64_store : O.i32_store, tipoRanura(s) === 'f64' ? 3 : 2, desRanura(s));
    }
    // Copia entre local y memoria (prólogo, llamadas, salidas).
    // marcar: el guardado está en el tramo recto (no dentro de una rama que sale)
    guardarRanura(s, marcar) {
      if (this.loc[s] < 0 || this.limpio.has(s) || this.pendiente.has(s)) return;
      const c = this.c; c.i32(M.ESTADO | 0); c.get(this.loc[s]);
      c.mem(tipoRanura(s) === 'f64' ? O.f64_store : O.i32_store, tipoRanura(s) === 'f64' ? 3 : 2, desRanura(s));
      if (marcar) this.limpio.add(s);
    }
    cargarRanura(s) {
      if (this.loc[s] < 0) return;
      this.limpio.add(s);
      const c = this.c; c.i32(M.ESTADO | 0);
      c.mem(tipoRanura(s) === 'f64' ? O.f64_load : O.i32_load, tipoRanura(s) === 'f64' ? 3 : 2, desRanura(s));
      c.set(this.loc[s]);
    }
    memI32(off) { this.c.i32(M.ESTADO | 0); this.c.mem(O.i32_load, 2, off); }
    ponMemI32(off, f) { this.c.i32(M.ESTADO | 0); f(); this.c.mem(O.i32_store, 2, off); }

    // --- utilidades de pila
    // Siempre girando a la derecha (v0.106.0): el motor de Safari hace un giro a la izquierda con tres instrucciones
    giroIzq(n) { this.c.i32(32 - n); this.c.op(O.i32_rotr); }
    bs32() { // intercambia los bytes de la i32 de la cima
      const c = this.c, t = this.t('i32');
      // Girada 8 bits, dos de los cuatro ya están en su sitio; los otros dos se copian encima (v0.144.0: tres instrucciones de ARM
      // y no cinco)
      c.i32(8); c.op(O.i32_rotr); c.tee(t); c.i32(0xFF00FFFF | 0); c.op(O.i32_and);
      c.get(t); c.i32(0xFF); c.op(O.i32_and); c.i32(16); c.op(O.i32_shl); c.op(O.i32_or); c.i32(-256); c.op(O.i32_and);
      c.get(t); c.i32(16); c.op(O.i32_shr_u); c.i32(0xFF); c.op(O.i32_and); c.op(O.i32_or);
    }
    // Guarda la i32 de la cima con los bytes de la consola (v0.144.0): por un registro vectorial, donde girarla es una instrucción.
    // Pasar el valor a él tarda, pero nadie lo espera
    guarda32(o) { const c = this.c; c.simd(V.i32x4_splat); this.girar(GIRA32); c.simdCarril(V.f32x4_extract, 0); c.mem(O.f32_store, 2, o); }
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
      c.i64(32); c.op(O.i64_rotr);
    }
    fround() { this.c.op(O.f32_demote_f64); this.c.op(O.f64_promote_f32); }
    force25() { // doble en la cima -> doble con la mantisa redondeada a 25 bits (Force25Bit)
      const c = this.c, t = this.t('i64');
      c.op(O.i64_reinterpret_f64); c.tee(t); c.i64(-0x8000000n); c.op(O.i64_and);   // 0xFFFFFFFFF8000000
      c.get(t); c.i64(0x08000000n); c.op(O.i64_and); c.op(O.i64_add); c.op(O.f64_reinterpret_i64);
    }
    // Pone el resultado de select(8, select(4, 2, a>b), a<b) | so con a y b en locales i32.
    // Una comparación que pone el campo crf: tipo 's' o 'u' (enteros con y sin signo) o 'f' (dobles); ta, un local; tb,
    // un local o { k: constante }. Si es la que espera el salto del bloque (aplaza), solo se guardan sus operandos: el
    // salto compara derecho y el campo se calcula solo en los caminos donde alguien lo lee
    comparar(crf, tipo, ta, tb) {
      const c = this.c, q = this.aplaza, s = S.CR + crf;
      if (q && q.d === this.dAct && q.s === s) {
        c.get(ta); c.set(q.a); if (typeof tb === 'number') { c.get(tb); c.set(q.bl); q.b = q.bl; } else q.b = tb;
        q.tipo = tipo; q.hecha = true; this.limpio.delete(s); this.pendiente.delete(s); return;
      }
      this.W(s, () => this.valorCr(tipo, ta, tb));
    }
    valorCr(tipo, ta, tb) {
      const c = this.c, b = () => { if (typeof tb === 'number') c.get(tb); else c.i32(tb.k); };
      if (tipo === 'f') {
        c.i32(8); c.i32(4); c.i32(2); c.i32(1); c.get(ta); b(); c.op(O.f64_eq); c.op(O.select);
        c.get(ta); b(); c.op(O.f64_gt); c.op(O.select); c.get(ta); b(); c.op(O.f64_lt); c.op(O.select); return;
      }
      c.i32(8); c.i32(4); c.i32(2); c.get(ta); b(); c.op(tipo === 's' ? O.i32_gt_s : O.i32_gt_u); c.op(O.select);
      c.get(ta); b(); c.op(tipo === 's' ? O.i32_lt_s : O.i32_lt_u); c.op(O.select);
      this.R(S.SO); c.op(O.i32_or);
    }
    // El campo de la comparación aplazada, en su ranura
    materializarCr() { const q = this.aplaza; this.W(q.s, () => this.valorCr(q.tipo, q.a, q.b)); }
    cr0(tv) { this.comparar(0, 's', tv, { k: 0 }); }   // CR0 según el valor del local tv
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
    enmascarar(t) { const c = this.c; c.get(t); c.i32(M.RAM_MASK); c.op(O.i32_and); sumaRam(c); }
    // Pone en la pila (i32) si la dirección del local t no es RAM: el hardware (0xCC...), la caché
    // bloqueada (0xE0...) y, desde la v0.81.11, lo que no tiene el bit alto (0x0xxxxxxx a 0x7xxxxxxx).
    // Sin MMU, Dolphin no traduce esas direcciones: avisa, lee 0 y no escribe. Antes iban a la RAM
    // física: un puntero nulo leía «GFZE» (la cabecera del disco) en lugar de 0 y F-Zero GX se colgaba.
    noRam(t) { const c = this.c; c.get(t); c.i32(0x80000000 | 0); c.op(O.i32_xor); c.i32((M.MMIO | 0x80000000) | 0); c.op(O.i32_and); }
    // Acceso a la memoria del Gekko en base + off (off >= 0) con resultado de tipo tipo (VACIO, I32, I64).
    // rapido(o): con la dirección física en la pila, el acceso con desplazamiento o.
    // lento(): con la EA completa en la pila, el acceso por las importaciones (MMIO).
    acc(base, off, tipo, rapido, lento) {
      const c = this.c, p = this.plan;
      if (p !== null) {
        const h = this.directo();
        if (h >= 0) { rapido(h); return; }
        if (p.modo === CONSTANTE) c.i32(p.ea | 0); else if (base === null) c.i32(off); else { c.get(base); if (off) { c.i32(off); c.op(O.i32_add); } }
        lento(); return;
      }
      if (base === null) {   // dirección constante
        const ea = off | 0;
        if (this.ctx.mmio && ((ea & M.MMIO) || ea >= 0)) { c.i32(ea); lento(); } else { const h = (ea & M.RAM_MASK) + M.RAM; c.i32((h & ~0xFFF) | 0); rapido(h & 0xFFF); }
        return;
      }
      if (!this.ctx.mmio || base === this.segura) { this.enmascarar(base); rapido(off); return; }
      this.noRam(base); c.raro().si(tipo);
      c.get(base); if (off) { c.i32(off); c.op(O.i32_add); } lento();
      c.sino();
      this.enmascarar(base); rapido(off);
      c.fin();
    }

    // Cargas y guardados de enteros: tam = 'w'|'h'|'ha'|'b'|'wbr'|'hbr'
    cargarEn(tam, base, off) {
      const c = this.c;
      this.acc(base, off, I32, (o) => {
        switch (tam) {
          case 'w':
            c.mem(O.i32_load, 2, o);
            // lo guarda tal cual un stw posterior del tramo: sus bytes sin girar
            if (this.plan !== null && this.plan.crudo) { const l = this.tp('i32'); c.tee(l); this.crudos[this.dAct.rd] = l; }
            this.bs32(); break;
          case 'h': c.mem(O.i32_load16_u, 1, o); this.bs16(); break;
          case 'ha': c.mem(O.i32_load16_u, 1, o); this.bs16(); c.op(O.i32_extend16_s); break;
          case 'b': c.mem(O.i32_load8_u, 0, o); break;
          case 'wbr': c.mem(O.i32_load, 2, o); break;
          case 'hbr': c.mem(O.i32_load16_u, 1, o); break;
        }
      }, () => {
        c.i32(BYTES[tam]); this.hw(this.fL());
        if (tam === 'ha') c.op(O.i32_extend16_s); else if (tam === 'wbr') this.bs32(); else if (tam === 'hbr') this.bs16();
      });
    }
    cargarD(tam, ra, simm) { if (this.sinBase()) { this.cargarEn(tam, -1, 0); return; } const { base, off } = this.baseD(ra, simm); this.cargarEn(tam, base, off); }
    guardarEn(tam, base, off, valor) {
      const c = this.c;
      if (this.enTubo() && BYTES[tam] <= 4) {
        const o = this.tubo(BYTES[tam]);
        if (tam === 'w' && this.crudos[this.dAct.rd] >= 0) { c.get(this.crudos[this.dAct.rd]); c.mem(O.i32_store, 0, o); return; }   // leída en el tramo: tal cual
        valor();
        if (tam === 'w') { this.bs32(); c.mem(O.i32_store, 0, o); } else if (tam === 'h') { this.bs16pre(); c.mem(O.i32_store16, 0, o); } else if (tam === 'b') c.mem(O.i32_store8, 0, o);
        else c.mem(tam === 'wbr' ? O.i32_store : O.i32_store16, 0, o);
        return;
      }
      if (tam === 'w' && this.plan !== null && this.plan.modo !== LENTO && this.crudos[this.dAct.rd] >= 0) {   // una palabra leída en el tramo: tal cual
        const h = this.directo();
        if (h >= 0) { c.get(this.crudos[this.dAct.rd]); c.mem(O.i32_store, 2, h); return; }
      }
      this.acc(base, off, VACIO, (o) => {
        valor();
        switch (tam) {
          case 'w': this.guarda32(o); break;
          case 'h': this.bs16pre(); c.mem(O.i32_store16, 1, o); break;
          case 'b': c.mem(O.i32_store8, 0, o); break;
          case 'wbr': c.mem(O.i32_store, 2, o); break;
          case 'hbr': c.mem(O.i32_store16, 1, o); break;
        }
      }, () => {
        valor();
        if (tam === 'wbr') this.bs32(); else if (tam === 'hbr') this.bs16pre();
        c.i32(BYTES[tam]); this.hw(this.fE());
      });
    }
    // Cuatro o dos GPR seguidos en la memoria (con la base del plan) de una vez
    cuatro(guardar, r, o) {
      const c = this.c, h = this.directo() + o, n = r.length, j = this.juntos;
      if (guardar) {
        // los mismos de la última carga junta, en el mismo orden: una copia, sin girar los bytes
        if (j !== null && j.regs.length === n && j.regs.every((x, k) => x === r[k])) c.get(j.v);
        else { this.R(r[0]); c.simd(V.i32x4_splat); for (let k = 1; k < n; k++) { this.R(r[k]); c.simdCarril(V.i32x4_replace, k); } this.girar(GIRA32); }
        if (n === 4) c.simdMem(V.store, 2, h); else this.deja8(2, h);
        return;
      }
      const v = this.t('v128'), crudo = this.plan.crudo ? this.tp('v128') : -1;
      if (n === 4) c.simdMem(V.load, 2, h); else this.carga8(2, h); if (crudo >= 0) c.tee(crudo); this.girar(GIRA32); c.set(v);
      for (let k = 0; k < n; k++) this.W(r[k], () => { c.get(v); c.simdCarril(V.i32x4_extract, k); });
      if (crudo >= 0) this.juntos = { v: crudo, regs: r };
    }
    sinCrudos() { this.crudos.fill(-1); this.juntos = null; }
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
      const ta = this.operando(fa), tb = this.operando(fb);
      this.comparar(crf, 'f', ta, tb);
    }
    // NaN como el Gekko (algoritmo del Interpreter de Dolphin): con el resultado en la pila y los
    // operandos en los locales ops (en el orden de la instrucción: frA, frB, frC), si el resultado
    // es NaN, el primer operando NaN silenciado o, si ninguno lo es, 0x7FF8000000000000 (en
    // WebAssembly el NaN que sale de operandos normales puede llevar cualquier signo).
    nanPpc(ops) {
      if (this.ctx.nanPpc === false) return;   // opción: el NaN que dé el motor (más rápido)
      const c = this.c, t = this.t('f64');
      c.tee(t); c.get(t); c.op(O.f64_ne);
      c.raro().si(0x7C);
      // x + x: un NaN silenciado, con su signo y sus bits, en los dos procesadores (ARM y x86)
      const sigue = (i) => {
        if (i === ops.length) { if (c.fijas !== null) c.get(c.fija('nan', 0)); else { c.i64(0x7FF8000000000000n); c.op(O.f64_reinterpret_i64); } return; }
        const x = ops[i];
        c.get(x); c.get(x); c.op(O.f64_add); sigue(i + 1); c.get(x); c.get(x); c.op(O.f64_ne); c.op(O.select);
      };
      sigue(0);
      c.sino(); c.get(t); c.fin();
    }
    // a op b con el NaN del Gekko
    bin(fa, fb, op) {
      const c = this.c, ta = this.operando(fa), tb = this.operando(fb);
      c.get(ta); c.get(tb); c.op(op); this.nanPpc([ta, tb]);
    }
    // fma(a, c, b) (con -b si neg) llamando a la ayuda importada; s = simple.
    // exacta: a y c en precisión simple (24 bits): a*c es exacto en doble sin mirar nada.
    fma(fa, fc, fb, simple, negB, negar, exacta) {
      const c = this.c;
      const ta = this.operando(fa), tc = this.operando(fc), tb0 = this.operando(fb), tb = negB ? this.t('f64') : tb0;
      if (negB) { c.get(tb0); c.op(O.f64_neg); c.set(tb); }
      if (!this.ctx.fmaRapida) {
        c.get(ta); c.get(tc); c.get(tb);
        c.llamar(simple ? this.ctx.imp.fmaS : this.ctx.imp.fmaD);
      } else if (exacta) {
        c.get(ta); c.get(tc); c.op(O.f64_mul); c.get(tb); c.op(O.f64_add);
        if (simple) {   // en un empate (los 29 bits de abajo, justo a la mitad), la ayuda: el primer redondeo pudo crearlo
          const trr = this.t('f64');
          c.tee(trr); c.op(O.i64_reinterpret_f64); c.i64(0x1FFFFFFFn); c.op(O.i64_and); c.i64(0x10000000n); c.op(O.i64_ne);
          c.normal().si(0x7C); c.get(trr); c.op(O.f32_demote_f64); c.op(O.f64_promote_f32);
          c.sino();
          if (this.ctx.enSitio) this.empate(trr, () => { c.get(ta); c.get(tc); c.op(O.f64_mul); }, tb);
          else { c.get(ta); c.get(tc); c.get(tb); c.llamar(this.ctx.imp.fmaS); }
          c.fin();
        }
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
          c.get(tk); c.normal().si();
          c.get(tp); c.get(tb); c.op(O.f64_add); c.tee(trr);
          c.op(O.i64_reinterpret_f64); c.i64(0x1FFFFFFFn); c.op(O.i64_and); c.i64(0x10000000n); c.op(O.i64_ne); c.set(tk);
          c.fin();
        }
        c.get(tk);
        c.normal().si(0x7C);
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
    // El simple de p + b (p, exacto) cuando su suma en doble, ts, ha quedado justo a la mitad de dos simples (v0.138.0): lo que
    // se perdió al redondearla dice hacia cuál. Como `fma_s`, sin llamar: una llamada aquí, aunque casi nunca se haga, le
    // cuesta a Safari los registros de toda la función
    empate(ts, p, tb) {
      const c = this.c, tp = this.t('f64'), bb = this.t('f64'), e = this.t('f64');
      p(); c.set(tp);
      c.get(ts); c.get(tp); c.op(O.f64_sub); c.set(bb);
      c.get(tp); c.get(ts); c.get(bb); c.op(O.f64_sub); c.op(O.f64_sub); c.get(tb); c.get(bb); c.op(O.f64_sub); c.op(O.f64_add); c.set(e);
      c.get(ts); c.op(O.i64_reinterpret_f64);
      c.i64(0); c.get(e); c.op(O.i64_reinterpret_f64); c.get(ts); c.op(O.i64_reinterpret_f64); c.op(O.i64_xor); c.i64(63); c.op(O.i64_shr_s); c.i64(1); c.op(O.i64_or);
      c.get(e); c.f64c(0); c.op(O.f64_eq); c.op(O.select); c.op(O.i64_add); c.op(O.f64_reinterpret_i64);
      c.op(O.f32_demote_f64); c.op(O.f64_promote_f32);
    }
    // Los 32 bits de la ranura s, que no es un simple exacto, como la ayuda `cvt`: stfs trunca; psq_st (ftz) deja a 0 lo subnormal
    cortado(s, ftz) {
      const c = this.c;
      if (!this.ctx.enSitio) { this.R(s); c.op(O.i64_reinterpret_f64); c.i32(ftz ? 1 : 0); c.llamar(this.ctx.ayu.cvt); return; }
      const b = this.t('i64'), ex = this.t('i32'), hi = this.t('i32');
      this.R(s); c.op(O.i64_reinterpret_f64); c.tee(b); c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.tee(hi); c.i32(20); c.op(O.i32_shr_u); c.i32(0x7FF); c.op(O.i32_and); c.set(ex);
      const normal = () => { c.get(hi); c.i32(0xC0000000 | 0); c.op(O.i32_and); c.get(b); c.i64(29); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.i32(0x3FFFFFFF); c.op(O.i32_and); c.op(O.i32_or); };
      const signo = () => { c.get(hi); c.i32(0x80000000 | 0); c.op(O.i32_and); };
      if (ftz) { normal(); signo(); c.get(ex); c.i32(896); c.op(O.i32_gt_u); c.op(O.select); return; }
      c.get(b); c.i64(21); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.i32(0x80000000 | 0); c.op(O.i32_or); c.i32(905); c.get(ex); c.op(O.i32_sub); c.op(O.i32_shr_u); signo(); c.op(O.i32_or);
      normal();
      c.get(ex); c.i32(874); c.op(O.i32_sub); c.i32(22); c.op(O.i32_le_u); c.op(O.select);
    }
    f25(f) { return () => { f(); this.force25(); }; }
    // El operando frC con la mantisa a 25 bits: uno en simple ya la tiene
    C25(s) { return this.simple(s) ? this.F(s) : this.f25(() => this.R(s)); }
    // Deja en la pila los 32 bits de la ranura s como stfs (trunca) o, con ftz, como psq_st (lo subnormal, a 0)
    bitsSimple(s, ftz) {
      const c = this.c;
      if (this.ctx.simplesNo) { this.R(s); c.op(O.i64_reinterpret_f64); c.i32(ftz ? 1 : 0); c.llamar(this.ctx.ayu.cvt); return; }
      const ultimo = () => {   // un simple exacto en los 32 bits de la cima: lo subnormal, a 0 con su signo
        if (!ftz) return;
        const t = this.t('i32');
        c.set(t); c.get(t); c.get(t); c.i32(0x80000000 | 0); c.op(O.i32_and); c.get(t); c.i32(0x7F800000); c.op(O.i32_and); c.op(O.select);
      };
      if (this.simple(s)) { this.R(s); c.op(O.f32_demote_f64); c.op(O.i32_reinterpret_f32); ultimo(); return; }
      // sin saberlo: si pasarlo a simple no lo cambia, es lo mismo; si no (o NaN), la ayuda
      const tf = this.t('f32');
      this.R(s); c.op(O.f32_demote_f64); c.tee(tf); c.op(O.f64_promote_f32); this.R(s); c.op(O.f64_eq);
      c.normal().si(I32); c.get(tf); c.op(O.i32_reinterpret_f32); ultimo();
      c.sino(); this.cortado(s, ftz); c.fin();
    }
    F(s) { const f = () => this.R(s); f.s = s; return f; }
    F0(i) { return this.F(S.F0 + i); }
    F1(i) { return this.F(S.F1 + i); }
    // El local con un operando: el de su registro, si es uno tal cual, o uno nuevo con lo que da f
    operando(f) {
      if (f.s !== undefined && this.loc[f.s] >= 0) { if (this.lee) this.lee.add(f.s); return this.loc[f.s]; }
      const t = this.t('f64'); f(); this.c.set(t); return t;
    }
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
      this.dcAlDia();
      c.i32(M.RELOJ | 0); c.mem(O.i64_load, 3, 0);
      c.i32(M.RELOJ | 0); c.mem(O.i32_load, 2, 8); c.op(O.i64_extend_i32_s); c.op(O.i64_add);
      c.get(dc); c.op(O.i64_extend_i32_s); c.op(O.i64_sub);
      c.i32(M.RELOJ | 0); c.mem(O.i64_load, 3, 24); c.op(O.i64_sub);
      c.i64(12); c.op(O.i64_div_u);
      c.i32(M.RELOJ | 0); c.mem(O.i64_load, 3, 16); c.op(O.i64_add);
      c.set(tb);
      const o = baseSpr(c, 268); c.get(tb); c.mem(O.i64_store, 2, o);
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
      this.dAct = d;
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
          const ta = this.t('i32');
          this.R(ra); c.set(ta);
          this.comparar(d.crf, d.n === 'cmpi' ? 's' : 'u', ta, { k: d.n === 'cmpi' ? simm : uimm });
          return true;
        }
        case 'ori': this.W(ra, () => { this.R(rd); c.i32(uimm); c.op(O.i32_or); }); return true;
        case 'oris': this.W(ra, () => { this.R(rd); c.i32(uimm << 16); c.op(O.i32_or); }); return true;
        case 'xori': this.W(ra, () => { this.R(rd); c.i32(uimm); c.op(O.i32_xor); }); return true;
        case 'xoris': this.W(ra, () => { this.R(rd); c.i32(uimm << 16); c.op(O.i32_xor); }); return true;
        case 'andi.': this.gprRc(ra, 1, () => { this.R(rd); c.i32(uimm); c.op(O.i32_and); }); return true;
        case 'andis.': this.gprRc(ra, 1, () => { this.R(rd); c.i32(uimm << 16); c.op(O.i32_and); }); return true;
        case 'rlwinm': this.gprRc(ra, d.Rc, () => {
          this.R(rd); if (d.sh) this.giroIzq(d.sh);
          const m = MASCARAS[d.mb * 32 + d.me]; if (m !== -1) { c.i32(m); c.op(O.i32_and); }
        }); return true;
        case 'rlwnm': this.gprRc(ra, d.Rc, () => {
          this.R(rd); this.R(rb); c.op(O.i32_rotl);
          const m = MASCARAS[d.mb * 32 + d.me]; if (m !== -1) { c.i32(m); c.op(O.i32_and); }
        }); return true;
        case 'rlwimi': this.gprRc(ra, d.Rc, () => {
          const m = MASCARAS[d.mb * 32 + d.me];
          this.R(rd); if (d.sh) this.giroIzq(d.sh); c.i32(m); c.op(O.i32_and);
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
            c.get(tdes); c.raro().si(0x7F);
            if (d.n === 'divw') { c.get(ta); c.i32(31); c.op(O.i32_shr_s); } else c.i32(0);
            c.sino(); c.get(ta); c.get(tb); c.op(d.n === 'divw' ? O.i32_div_s : O.i32_div_u); c.fin();
          });
          if (d.oe) { this.ponOv(tdes); if (d.Rc) { const tr = this.t('i32'); this.R(rd); c.set(tr); this.cr0(tr); } }
          return true;
        }
        case 'cmp': case 'cmpl': {
          const ta = this.t('i32'), tb = this.t('i32');
          this.R(ra); c.set(ta); this.R(rb); c.set(tb);
          this.comparar(d.crf, d.n === 'cmp' ? 's' : 'u', ta, tb);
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
        case 'sc': {
          // El vector ya está comprobado (cuerpoBloque): SRR0 y SRR1 como los deja y, si es el del sistema, r9 y r10
          if (!ctx.dolphin || !M.PORCION) return false;
          const t = this.t('i32');
          c.i32(M.RAM | 0); c.mem(O.i32_load, 2, 0xC00); c.i32(alReves(RFI)); c.op(O.i32_ne); c.set(t);
          let o = baseSpr(c, 26); c.i32((d.pc + 4) | 0); c.mem(O.i32_store, 2, o);
          o = baseSpr(c, 27); this.memI32(M.MSR); c.i32(0x87C0FFFF | 0); c.op(O.i32_and); c.mem(O.i32_store, 2, o);
          const hid0 = () => { const p = baseSpr(c, 1008); c.mem(O.i32_load, 2, p); };
          this.W(9, () => { hid0(); this.R(9); c.get(t); c.op(O.select); });
          this.W(10, () => { hid0(); c.i32(8); c.op(O.i32_or); this.R(10); c.get(t); c.op(O.select); });
          return true;
        }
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
          // WPAR: Dolphin da siempre la tubería por vacía (bit 0)
          else if (n === 921 && ctx.dolphin && M.INTERRUP) this.W(rd, () => { const o = baseSpr(c, n); c.mem(O.i32_load, 2, o); c.i32(~1); c.op(O.i32_and); });
          else if (ctx.dolphin && SPR_LEER_NO.has(n)) return false;   // lo calcula Dolphin al leerla
          else this.W(rd, () => { const o = baseSpr(c, n); c.mem(O.i32_load, 2, o); });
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
          else if (ctx.dolphin && M.PORCION && ctx.mmio && SPR_EFECTOS.has(n)) { c.i32((SPR_HW | n) | 0); this.R(rd); c.i32(BYTES_SPR); this.hw(this.fE()); }
          else if (n === 921 && ctx.dolphin && M.INTERRUP) {   // y al escribirla la deja vacía (GPFifo::ResetGatherPipe)
            if (this.tuboN >= 0) this.cerrarTubo();
            const o = baseSpr(c, n); this.R(rd); c.mem(O.i32_store, 2, o);
            c.i32(M.FIFO_PTR | 0); c.i32(M.FIFO_BASE | 0); c.mem(O.i32_store, 2, 0);
          }
          else if (ctx.dolphin && !SPR_ESCRIBIR.has(n) && !(M.PORCION && n === 922)) return false;   // con efectos: Dolphin (HID, BAT, DMA, DEC...)
          else { const o = baseSpr(c, n); this.R(rd); c.mem(O.i32_store, 2, o); }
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
          const { base, off } = this.sinBase() ? { base: -1, off: 0 } : this.baseD(ra, simm);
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
          if (this.sinBase()) {
            for (let r = rd, o = 0; r < 32;) {
              if (r + 4 <= 32) { this.cuatro(d.n === 'stmw', [r, r + 1, r + 2, r + 3], o); r += 4; o += 16; continue; }
              const h = this.directo();
              if (d.n === 'lmw') { const v = this.t('i32'); c.mem(O.i32_load, 2, h + o); this.bs32(); c.set(v); this.W(r, () => c.get(v)); }
              else { this.R(r); this.guarda32(h + o); }
              r++; o += 4;
            }
            return true;
          }
          const te = this.eaD(ra, simm);
          const tm = this.t('i32');
          const conM = this.ctx.mmio && !BASE_RAM.has(ra);
          if (conM) {   // fuera de la RAM: palabra a palabra por las importaciones
            this.noRam(te); c.raro().si();
            for (let r = rd, o = 0; r < 32; r++, o += 4) {
              if (d.n === 'lmw') this.W(r, () => { c.get(te); c.i32(o); c.op(O.i32_add); c.i32(4); this.hw(this.fL()); });
              else { c.get(te); c.i32(o); c.op(O.i32_add); this.R(r); c.i32(4); this.hw(this.fE()); }
            }
            c.sino();
          }
          this.enmascarar(te); c.set(tm);
          for (let r = rd, o = 0; r < 32; r++, o += 4) {
            if (d.n === 'lmw') this.W(r, () => { c.get(tm); c.mem(O.i32_load, 2, o); this.bs32(); });
            else { c.get(tm); this.R(r); this.guarda32(o); }
          }
          if (conM) c.fin();
          return true;
        }
        // Tantos bytes seguidos, de cuatro en cuatro por registro (v0.130.0): el compilador de Mario Golf y Mario Power
        // Tennis copia así los vectores, unas 1.700 veces por campo
        case 'lswi': case 'stswi': {
          const guarda = d.n === 'stswi', palabras = d.nb >>> 2, resto = d.nb & 3;
          // base: pone la dirección en la pila y devuelve el desplazamiento
          const todo = (base) => {
            for (let k = 0; k < palabras; k++) {
              const r = (rd + k) & 31, h = base();
              if (guarda) { this.R(r); this.guarda32(h + 4 * k); }
              else { const v = this.t('i32'); c.mem(O.i32_load, 2, h + 4 * k); this.bs32(); c.set(v); this.W(r, () => c.get(v)); }
            }
            if (!resto) return;
            const r = (rd + palabras) & 31, v = guarda ? 0 : this.t('i32');
            for (let j = 0; j < resto; j++) {
              const h = base();
              if (guarda) { this.R(r); c.i32(24 - 8 * j); c.op(O.i32_shr_u); c.mem(O.i32_store8, 0, h + 4 * palabras + j); continue; }
              c.mem(O.i32_load8_u, 0, h + 4 * palabras + j); c.i32(24 - 8 * j); c.op(O.i32_shl); if (j) { c.get(v); c.op(O.i32_or); } c.set(v);
            }
            if (!guarda) this.W(r, () => c.get(v));
          };
          if (this.sinBase()) { todo(() => this.directo()); return true; }
          const te = this.eaD(ra, simm), tm = this.t('i32');
          const conM = this.ctx.mmio && !BASE_RAM.has(ra);
          if (conM) {   // fuera de la RAM: por las importaciones
            const en = (o) => { c.get(te); c.i32(o); c.op(O.i32_add); };
            this.noRam(te); c.raro().si();
            for (let k = 0; k < palabras; k++) {
              const r = (rd + k) & 31;
              if (guarda) { en(4 * k); this.R(r); c.i32(4); this.hw(this.fE()); } else this.W(r, () => { en(4 * k); c.i32(4); this.hw(this.fL()); });
            }
            const r = (rd + palabras) & 31, v = this.t('i32');
            for (let j = 0; j < resto; j++) {
              if (guarda) { en(4 * palabras + j); this.R(r); c.i32(24 - 8 * j); c.op(O.i32_shr_u); c.i32(255); c.op(O.i32_and); c.i32(1); this.hw(this.fE()); continue; }
              en(4 * palabras + j); c.i32(1); this.hw(this.fL()); c.i32(255); c.op(O.i32_and); c.i32(24 - 8 * j); c.op(O.i32_shl); if (j) { c.get(v); c.op(O.i32_or); } c.set(v);
            }
            if (resto && !guarda) this.W(r, () => c.get(v));
            c.sino();
          }
          this.enmascarar(te); c.set(tm);
          todo(() => { c.get(tm); return 0; });
          if (conM) c.fin();
          return true;
        }
        case 'lwzx': case 'lbzx': case 'lhzx': case 'lhax': case 'lwbrx': case 'lhbrx': {
          const tam = { lwzx: 'w', lbzx: 'b', lhzx: 'h', lhax: 'ha', lwbrx: 'wbr', lhbrx: 'hbr' }[d.n];
          const te = this.sinBase() ? -1 : this.eaX(ra, rb);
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
          const te = this.sinBase() ? -1 : this.eaX(ra, rb);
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
          if (this.ctx.mmio) { this.noRam(te); c.raro().si(); c.get(te); c.i32(~31); c.op(O.i32_and); c.i32(0); c.i32(32); this.hw(this.ctx.imp.mmioE); c.sino(); }
          c.get(te); c.i32(~31 & M.RAM_MASK); c.op(O.i32_and); sumaRam(c); c.set(tm);
          for (let o = 0; o < 32; o += 8) { c.get(tm); c.i64(0); c.mem(O.i64_store, 3, o); }
          if (this.ctx.mmio) c.fin();
          return true;
        }
        case 'nop': if (ctx.dolphin && d.xo === 982) return false; return true;   // icbi: Dolphin invalida su caché
        case 'isync': return true;

        // ---- coma flotante: cargas y guardados
        case 'lfs': case 'lfsu': case 'lfsx': case 'lfsux': {
          const upd = d.n === 'lfsu' || d.n === 'lfsux', x = d.n === 'lfsx' || d.n === 'lfsux';
          const te = this.sinBase() && !upd ? -1 : x ? this.eaX(ra, rb, upd) : this.eaD(ra, simm, upd);
          const tv = this.t('f64');
          const h = this.directo();
          if (h >= 0) this.cargaSimple(h);
          else {
            this.acc(te, 0, I32, (o) => { c.mem(O.i32_load, 2, o); this.bs32(); }, () => { c.i32(4); this.hw(this.fL()); });
            c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32);
          }
          c.set(tv);
          this.W(S.F0 + rd, () => c.get(tv)); this.W(S.F1 + rd, () => c.get(tv));
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }
        case 'lfd': case 'lfdu': case 'lfdx': case 'lfdux': {
          const upd = d.n === 'lfdu' || d.n === 'lfdux', x = d.n === 'lfdx' || d.n === 'lfdux';
          const te = this.sinBase() && !upd ? -1 : x ? this.eaX(ra, rb, upd) : this.eaD(ra, simm, upd);
          this.W(S.F0 + rd, () => {
            const h = this.directo();
            if (h >= 0) { this.carga8(3, h); this.girar(GIRA64); c.simdCarril(V.f64x2_extract, 0); return; }
            this.acc(te, 0, I64, (o) => { c.mem(O.i64_load, 3, o); this.bs64(); }, () => {
              const tq = this.t('i32');
              c.tee(tq); c.i32(4); this.hw(this.fL()); c.op(O.i64_extend_i32_u); c.i64(32); c.op(O.i64_shl);
              c.get(tq); c.i32(4); c.op(O.i32_add); c.i32(4); this.hw(this.fL()); c.op(O.i64_extend_i32_u); c.op(O.i64_or);
            });
            c.op(O.f64_reinterpret_i64);
          });
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }
        case 'stfs': case 'stfsu': case 'stfsx': case 'stfsux': {
          const upd = d.n === 'stfsu' || d.n === 'stfsux', x = d.n === 'stfsx' || d.n === 'stfsux';
          const te = this.sinBase() && !upd ? -1 : x ? this.eaX(ra, rb, upd) : this.eaD(ra, simm, upd);
          const simple = () => this.bitsSimple(S.F0 + rd, false);
          const h = this.enTubo() ? this.tubo(4) : this.directo();
          if (h >= 0) { this.valorF32(S.F0 + rd, false); this.guardaF32(h); }
          else this.acc(te, 0, VACIO, (o) => { simple(); this.guarda32(o); }, () => { simple(); c.i32(4); this.hw(this.fE()); });
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }
        case 'stfd': case 'stfdu': case 'stfdx': case 'stfdux': {
          const upd = d.n === 'stfdu' || d.n === 'stfdux', x = d.n === 'stfdx' || d.n === 'stfdux';
          const te = this.sinBase() && !upd ? -1 : x ? this.eaX(ra, rb, upd) : this.eaD(ra, simm, upd);
          const h = this.enTubo() ? this.tubo(8) : this.directo();
          if (h >= 0) { this.R(S.F0 + rd); c.simd(V.f64x2_splat); this.girar(GIRA64); this.deja8(3, h); }
          else this.acc(te, 0, VACIO, (o) => { this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); this.bs64(); c.mem(O.i64_store, 3, o); }, () => {
            const tq = this.t('i32');
            c.tee(tq); this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.i32(4); this.hw(this.fE());
            c.get(tq); c.i32(4); c.op(O.i32_add); this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); c.op(O.i32_wrap_i64); c.i32(4); this.hw(this.fE());
          });
          if (upd) this.W(ra, () => c.get(te));
          return true;
        }
        case 'stfiwx': {
          const te = this.sinBase() ? -1 : this.eaX(ra, rb);
          const bajo = () => { this.R(S.F0 + rd); c.op(O.i64_reinterpret_f64); c.op(O.i32_wrap_i64); };
          this.acc(te, 0, VACIO, (o) => { bajo(); this.guarda32(o); }, () => { bajo(); c.i32(4); this.hw(this.fE()); });
          return true;
        }
        case 'psq_l': case 'psq_lu': case 'psq_lx': case 'psq_lux': case 'psq_st': case 'psq_stu': case 'psq_stx': case 'psq_stux': {
          const upd = d.n.endsWith('u') || d.n.endsWith('ux'), x = d.n.endsWith('x');
          const te = this.sinBase() && !upd ? -1 : x ? this.eaX(ra, rb, upd) : this.eaD(ra, d.d12, upd);
          // con plan, el GQR ya se ha mirado: es float (el traductor lo comprueba una vez por tramo)
          const h = this.enTubo() ? this.tubo(d.w ? 4 : 8) : this.directo();
          if (h >= 0) {
            if (d.n.startsWith('psq_l')) {
              if (d.w) { const t = this.t('f64'); this.cargaSimple(h); c.set(t); this.W(S.F0 + rd, () => c.get(t)); this.W(S.F1 + rd, () => c.f64c(1)); }
              else {
                if (this.par !== null) { const l = this.tp('v128'); this.carga8(3, h); this.girar(GIRA32); c.set(l); this.ponPar(rd, l); if (upd) this.W(ra, () => c.get(te)); return true; }
                const v = this.t('v128');
                this.carga8(3, h); this.girar(GIRA32); c.simd(V.f64x2_promote); c.set(v);
                this.W(S.F0 + rd, () => { c.get(v); c.simdCarril(V.f64x2_extract, 0); }); this.W(S.F1 + rd, () => { c.get(v); c.simdCarril(V.f64x2_extract, 1); });
              }
            } else if (d.w) { this.valorF32(S.F0 + rd, true); this.guardaF32(h); }
            else { this.parPsq(rd); this.deja8(3, h); }
            if (upd) this.W(ra, () => c.get(te));
            return true;
          }
          const lento = this.plan !== null;   // sin plan, como siempre; con él (LENTO), la ayuda
          const tg = this.t('i32');
          { const o = baseSpr(c, 912 + d.i); c.mem(O.i32_load, 2, o); } c.set(tg);
          if (d.n.startsWith('psq_l')) {
            const t1 = this.t('f64'), t0 = this.t('f64');
            const rapido = ctx.gqrRapido && !lento;
            if (rapido) {   // tipo 0 (float): en línea; el resto, la ayuda
              const ta = this.t('i32'), tt = this.t('i32');
              c.get(tg); c.i32(0x70000); c.op(O.i32_and);
              if (ctx.mmio) { this.noRam(te); c.op(O.i32_or); }   // fuera de la RAM: la ayuda
              c.op(O.i32_eqz); c.si();
              c.get(te); c.i32(M.RAM_MASK); c.op(O.i32_and); sumaRam(c); c.tee(ta); c.mem(O.i32_load, 2, 0);
              this.bs32(); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32); c.set(t0);
              if (d.w) { c.f64c(1); c.set(t1); }
              else { c.get(ta); c.mem(O.i32_load, 2, 4); this.bs32(); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32); c.set(t1); }
              void tt;
              c.sino();
            }
            c.get(te); c.get(tg); c.i32(d.w); this.hw(ctx.ayu.psqL);
            c.set(t1); c.set(t0);
            if (rapido) c.fin();
            this.W(S.F0 + rd, () => c.get(t0)); this.W(S.F1 + rd, () => c.get(t1));
          } else {
            const rapido = ctx.gqrRapido && !lento;
            if (rapido) {
              const ta = this.t('i32');
              c.get(tg); c.i32(7); c.op(O.i32_and);
              if (ctx.mmio) { this.noRam(te); c.op(O.i32_or); }
              c.op(O.i32_eqz); c.si();
              c.get(te); c.i32(M.RAM_MASK); c.op(O.i32_and); sumaRam(c); c.tee(ta);
              this.bitsSimple(S.F0 + rd, true); this.guarda32(0);
              if (!d.w) { c.get(ta); this.bitsSimple(S.F1 + rd, true); this.guarda32(4); }
              c.sino();
            }
            c.get(te); c.get(tg); c.i32(d.w); this.R(S.F0 + rd); this.R(S.F1 + rd); this.hw(ctx.ayu.psqSt);
            if (rapido) c.fin();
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
        case 'fmuls': this.ponSimple(rd, () => this.bin(this.F0(ra), this.C25(S.F0 + d.rc), O.f64_mul)); return true;
        case 'fmsubs': case 'fmadds': case 'fnmsubs': case 'fnmadds': {
          const sub = d.n === 'fmsubs' || d.n === 'fnmsubs', neg = d.n[1] === 'n';
          this.ponSimple(rd, () => this.fma(this.F0(ra), this.C25(S.F0 + d.rc), this.F0(rb), true, sub, neg, this.simple(S.F0 + ra) && this.simple(S.F0 + d.rc)));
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
          this.W(S.F0 + rd, () => this.fma(this.F0(ra), this.F0(d.rc), this.F0(rb), false, sub, neg, this.simple(S.F0 + ra) && this.simple(S.F0 + d.rc)));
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
          const tc = this.t('f64'); this.C25((d.n === 'ps_muls0' ? S.F0 : S.F1) + d.rc)(); c.set(tc);
          const gc = () => c.get(tc);
          this.pon2(rd, () => this.bin(this.F0(ra), gc, O.f64_mul), () => this.bin(this.F1(ra), gc, O.f64_mul));
          return true;
        }
        case 'ps_madds0': case 'ps_madds1': {
          const sc = (d.n === 'ps_madds0' ? S.F0 : S.F1) + d.rc, simC = this.simple(sc);
          const tc = this.t('f64'); this.C25(sc)(); c.set(tc);
          const gc = () => c.get(tc);
          this.pon2(rd, () => this.fma(this.F0(ra), gc, this.F0(rb), true, false, false, simC && this.simple(S.F0 + ra)),
            () => this.fma(this.F1(ra), gc, this.F1(rb), true, false, false, simC && this.simple(S.F1 + ra)));
          return true;
        }
        case 'ps_div': this.pon2(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_div), () => this.bin(this.F1(ra), this.F1(rb), O.f64_div)); return true;
        case 'ps_sub': this.pon2(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_sub), () => this.bin(this.F1(ra), this.F1(rb), O.f64_sub)); return true;
        case 'ps_add': this.pon2(rd, () => this.bin(this.F0(ra), this.F0(rb), O.f64_add), () => this.bin(this.F1(ra), this.F1(rb), O.f64_add)); return true;
        case 'ps_sel': this.pon2(rd,
          () => { this.R(S.F0 + d.rc); this.R(S.F0 + rb); this.R(S.F0 + ra); c.f64c(-0); c.op(O.f64_ge); c.op(O.select); },
          () => { this.R(S.F1 + d.rc); this.R(S.F1 + rb); this.R(S.F1 + ra); c.f64c(-0); c.op(O.f64_ge); c.op(O.select); }, true); return true;
        case 'ps_mul': this.pon2(rd, () => this.bin(this.F0(ra), this.C25(S.F0 + d.rc), O.f64_mul),
          () => this.bin(this.F1(ra), this.C25(S.F1 + d.rc), O.f64_mul)); return true;
        case 'ps_msub': case 'ps_madd': case 'ps_nmsub': case 'ps_nmadd': {
          const sub = d.n === 'ps_msub' || d.n === 'ps_nmsub', neg = d.n[3] === 'n';
          this.pon2(rd, () => this.fma(this.F0(ra), this.C25(S.F0 + d.rc), this.F0(rb), true, sub, neg, this.simple(S.F0 + ra) && this.simple(S.F0 + d.rc)),
            () => this.fma(this.F1(ra), this.C25(S.F1 + d.rc), this.F1(rb), true, sub, neg, this.simple(S.F1 + ra) && this.simple(S.F1 + d.rc)));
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
      const q = this.aplaza;
      if (!(bo & 16) && q && q.hecha && q.s === S.CR + (bi >> 2)) {   // la comparación, derecha en el salto
        const f = q.tipo === 'f', u = q.tipo === 'u', si = (bo & 8) !== 0, bit = bi & 3;
        c.get(q.a);
        if (!f && typeof q.b !== 'number' && q.b.k === 0 && bit === 2) { if (si) c.op(O.i32_eqz); else if (partes) { c.i32(0); c.op(O.i32_ne); } }
        else {
          if (typeof q.b === 'number') c.get(q.b); else c.i32(q.b.k);
          if (f) { c.op(bit === 0 ? O.f64_lt : bit === 1 ? O.f64_gt : O.f64_eq); if (!si) c.op(O.i32_eqz); }
          else if (bit === 2) c.op(si ? O.i32_eq : O.i32_ne);
          else if (bit === 0) c.op(si ? (u ? O.i32_lt_u : O.i32_lt_s) : (u ? O.i32_ge_u : O.i32_ge_s));
          else c.op(si ? (u ? O.i32_gt_u : O.i32_gt_s) : (u ? O.i32_le_u : O.i32_le_s));
        }
        partes++;
      } else if (!(bo & 16)) {
        this.R(S.CR + (bi >> 2)); c.i32(8 >>> (bi & 3)); c.op(O.i32_and);
        if (!(bo & 8)) c.op(O.i32_eqz); else if (partes) { c.i32(0); c.op(O.i32_ne); }
        partes++;
      }
      if (partes === 2) c.op(O.i32_and);
      if (partes === 0) c.i32(1);
    }
  }

  M.FMA = probarFma();
  G.gen = { sumaRam, GRUPO, CONSTANTE, LENTO, BASE_RAM, anfitrion, esTubo, M, S, NS, Emisor, tipoRanura, dirRanura, nombreRanura, MASCARAS, ponerBases, sprDir, baseSpr };
})(globalThis.GC || (globalThis.GC = {}));
