'use strict';
// Codificador mínimo de módulos de WebAssembly (formato binario), sin dependencias.
// Pensado para correr en el navegador (Safari del iPhone) igual que en node o jsc: solo
// usa Uint8Array y aritmética de JavaScript.
(function (G) {
  const T = { i32: 0x7F, i64: 0x7E, f32: 0x7D, f64: 0x7C, v128: 0x7B, funcref: 0x70, vacio: 0x40 };

  // Códigos de operación usados por el traductor.
  const O = {
    unreachable: 0x00, nop: 0x01, block: 0x02, loop: 0x03, if: 0x04, else: 0x05, end: 0x0B,
    br: 0x0C, br_if: 0x0D, br_table: 0x0E, return: 0x0F, call: 0x10, call_indirect: 0x11,
    return_call: 0x12, return_call_indirect: 0x13,
    drop: 0x1A, select: 0x1B,
    local_get: 0x20, local_set: 0x21, local_tee: 0x22, global_get: 0x23, global_set: 0x24,
    i32_load: 0x28, i64_load: 0x29, f32_load: 0x2A, f64_load: 0x2B,
    i32_load8_s: 0x2C, i32_load8_u: 0x2D, i32_load16_s: 0x2E, i32_load16_u: 0x2F,
    i32_store: 0x36, i64_store: 0x37, f32_store: 0x38, f64_store: 0x39, i32_store8: 0x3A, i32_store16: 0x3B,
    i32_const: 0x41, i64_const: 0x42, f32_const: 0x43, f64_const: 0x44,
    i32_eqz: 0x45, i32_eq: 0x46, i32_ne: 0x47, i32_lt_s: 0x48, i32_lt_u: 0x49, i32_gt_s: 0x4A, i32_gt_u: 0x4B,
    i32_le_s: 0x4C, i32_le_u: 0x4D, i32_ge_s: 0x4E, i32_ge_u: 0x4F,
    i64_eqz: 0x50, i64_clz: 0x79, i64_eq: 0x51, i64_ne: 0x52, i64_lt_s: 0x53, i64_lt_u: 0x54, i64_gt_s: 0x55, i64_gt_u: 0x56,
    f64_eq: 0x61, f64_ne: 0x62, f64_lt: 0x63, f64_gt: 0x64, f64_le: 0x65, f64_ge: 0x66,
    i32_clz: 0x67, i32_add: 0x6A, i32_sub: 0x6B, i32_mul: 0x6C, i32_div_s: 0x6D, i32_div_u: 0x6E,
    i32_and: 0x71, i32_or: 0x72, i32_xor: 0x73, i32_shl: 0x74, i32_shr_s: 0x75, i32_shr_u: 0x76,
    i32_rotl: 0x77, i32_rotr: 0x78,
    i64_add: 0x7C, i64_sub: 0x7D, i64_mul: 0x7E, i64_div_u: 0x80, i64_and: 0x83, i64_or: 0x84, i64_xor: 0x85,
    i64_shl: 0x86, i64_shr_s: 0x87, i64_shr_u: 0x88, i64_rotl: 0x89, i64_rotr: 0x8A,
    f64_abs: 0x99, f64_neg: 0x9A, f64_ceil: 0x9B, f64_floor: 0x9C, f64_trunc: 0x9D, f64_nearest: 0x9E,
    f64_add: 0xA0, f64_sub: 0xA1, f64_mul: 0xA2, f64_div: 0xA3, f64_copysign: 0xA6,
    i32_wrap_i64: 0xA7, i32_trunc_f64_s: 0xAA, i64_extend_i32_s: 0xAC, i64_extend_i32_u: 0xAD,
    f64_convert_i32_s: 0xB7, f64_convert_i32_u: 0xB8,
    f32_demote_f64: 0xB6, f64_promote_f32: 0xBB,
    i32_reinterpret_f32: 0xBC, i64_reinterpret_f64: 0xBD, f32_reinterpret_i32: 0xBE, f64_reinterpret_i64: 0xBF,
    i32_extend8_s: 0xC0, i32_extend16_s: 0xC1,
  };

  // SIMD (prefijo 0xFD), lo que usa el traductor
  const V = {
    load32_zero: 0x5C, load64_zero: 0x5D, store32_lane: 0x5A, store64_lane: 0x5B, load: 0x00, store: 0x0B, constante: 0x0C, shuffle: 0x0D, swizzle: 0x0E,
    i32x4_splat: 0x11, f32x4_splat: 0x13, f64x2_splat: 0x14, i32x4_extract: 0x1B, i32x4_replace: 0x1C, f32x4_extract: 0x1F, f64x2_extract: 0x21, f64x2_replace: 0x22,
    f32x4_demote: 0x5E, f64x2_promote: 0x5F, and: 0x4E, andnot: 0x4F, or: 0x50, any_true: 0x53, i32x4_eq: 0x37, f64x2_ne: 0x48,
    bitselect: 0x52, i64x2_extract: 0x1D, f32x4_replace: 0x20, f32x4_eq: 0x41, f32x4_ne: 0x42, f32x4_ge: 0x46, f32x4_abs: 0xE0, f32x4_neg: 0xE1,
    f32x4_add: 0xE4, f32x4_sub: 0xE5, f32x4_mul: 0xE6, f32x4_div: 0xE7, f32x4_madd: 0x105,
  };

  class Bytes {
    constructor(cap) { this.b = new Uint8Array(cap || 256); this.n = 0; }
    crecer(k) {
      if (this.n + k <= this.b.length) return;
      let c = this.b.length * 2; while (c < this.n + k) c *= 2;
      const nb = new Uint8Array(c); nb.set(this.b.subarray(0, this.n)); this.b = nb;
    }
    u8(x) { this.crecer(1); this.b[this.n++] = x; return this; }
    u32(x) { // LEB128 sin signo
      x >>>= 0; this.crecer(5);
      do { let y = x & 0x7F; x >>>= 7; if (x) y |= 0x80; this.b[this.n++] = y; } while (x);
      return this;
    }
    s32(x) { // LEB128 con signo
      x |= 0; this.crecer(5);
      for (;;) {
        const y = x & 0x7F; x >>= 7;
        if ((x === 0 && !(y & 0x40)) || (x === -1 && (y & 0x40))) { this.b[this.n++] = y; return this; }
        this.b[this.n++] = y | 0x80;
      }
    }
    s64(x) { // BigInt
      x = BigInt.asIntN(64, BigInt(x)); this.crecer(10);
      for (;;) {
        const y = Number(x & 0x7Fn); x >>= 7n;
        if ((x === 0n && !(y & 0x40)) || (x === -1n && (y & 0x40))) { this.b[this.n++] = y; return this; }
        this.b[this.n++] = y | 0x80;
      }
    }
    f64(v) { this.crecer(8); new DataView(this.b.buffer, this.b.byteOffset).setFloat64(this.n, v, true); this.n += 8; return this; }
    f32(v) { this.crecer(4); new DataView(this.b.buffer, this.b.byteOffset).setFloat32(this.n, v, true); this.n += 4; return this; }
    todos(arr) { this.crecer(arr.length); this.b.set(arr, this.n); this.n += arr.length; return this; }
    nombre(s) { const u = []; for (let i = 0; i < s.length; i++) u.push(s.charCodeAt(i)); this.u32(u.length); return this.todos(u); }
    vista() { return this.b.subarray(0, this.n); }
  }

  // Cuerpo de función: emisión de instrucciones.
  class Codigo extends Bytes {
    constructor(cap) { super(cap); this.fijas = null; this.base = null; this.pistas = []; }
    empezar() { this.n = 0; this.pistas.length = 0; return this; }
    // Pistas para el motor (v0.132.0): el `if` o el `br_if` que viene ahora no se toma casi nunca, o casi siempre. Safari
    // pone aparte el código de lo que casi nunca pasa y deja los registros para lo demás
    raro() { this.pistas.push(this.n, 0); return this; }
    normal() { this.pistas.push(this.n, 1); return this; }
    op(o) { return this.u8(o); }
    i32(v) { if (this.base !== null && this.base.v === (v | 0)) return this.get(this.deBase()); if (this.fijas !== null && this.fijas.i32.has(v | 0)) return this.get(this.fija('i32', v | 0)); this.u8(O.i32_const); return this.s32(v); }
    i64(v) { if (this.fijas !== null && this.fijas.i64.has(BigInt.asIntN(64, BigInt(v)))) return this.get(this.fija('i64', BigInt.asIntN(64, BigInt(v)))); this.u8(O.i64_const); return this.s64(v); }
    f64c(v) { if (this.fijas !== null) return this.get(this.fija('f64', Object.is(v, -0) ? '-0' : v)); this.u8(O.f64_const); return this.f64(v); }
    get(i) { this.u8(O.local_get); return this.u32(i); }
    set(i) { this.u8(O.local_set); return this.u32(i); }
    tee(i) { this.u8(O.local_tee); return this.u32(i); }
    mem(o, alin, off) { this.u8(o); this.u32(alin); return this.u32(off >>> 0); }
    simd(o) { this.u8(0xFD); return this.u32(o); }
    simdCarril(o, k) { this.u8(0xFD); this.u32(o); return this.u8(k); }
    simdMem(o, alin, off) { this.u8(0xFD); this.u32(o); this.u32(alin); return this.u32(off >>> 0); }
    simdMemCarril(o, alin, off, k) { this.simdMem(o, alin, off); return this.u8(k); }
    // Las constantes grandes que una función repite, en locales que se ponen al empezar (v0.107.0): cada uso ocupa 2 bytes
    // en lugar de 5 a 18. Al compilador definitivo le da igual, pero Safari no pasa a él las funciones de más de 100.000
    // bytes, y todo lo demás (validar, guardar, compilar) cuesta por byte. conFijas empieza; ponerFijas las pone delante
    conFijas(i32, i64, nuevoLocal) { this.fijas = { i32, i64, nuevoLocal, mapa: new Map() }; }
    // La dirección que más se usa (la del bloque de estado), en una variable que se pone al empezar con una global del módulo
    // (v0.144.0). Con una constante, el compilador definitivo de Safari vuelve a sumarla a la memoria en cada acceso: no ve que
    // dos direcciones constantes son la misma. Con un valor que no conoce, la suma una sola vez por función
    conBase(v, global, nuevoLocal) { this.base = { v: v | 0, global, nuevoLocal, l: -1 }; }
    deBase() { const b = this.base; if (b.l < 0) b.l = b.nuevoLocal('i32'); return b.l; }
    // Una constante que solo hace falta donde casi nunca se pasa, de una global: las constantes que se usan en dos de esos
    // sitios, Safari las calcula antes de los dos, en lo que siempre se hace
    global(i) { this.u8(O.global_get); return this.u32(i); }
    fija(tipo, v) {
      const k = tipo + ':' + v; let l = this.fijas.mapa.get(k);
      if (l === undefined) this.fijas.mapa.set(k, l = this.fijas.nuevoLocal(tipo === 'nan' ? 'f64' : tipo));
      return l;
    }
    ponerFijas() {
      const m = this.fijas !== null ? this.fijas.mapa : [], b = this.base; this.fijas = null; this.base = null;
      const fin = this.n;
      if (b !== null && b.l >= 0) { this.global(b.global); this.set(b.l); }
      for (const [k, l] of m) {
        const v = k.slice(k.indexOf(':') + 1);
        if (k.startsWith('i32')) this.i32(+v); else if (k.startsWith('i64')) this.i64(BigInt(v)); else if (k.startsWith('f64')) this.f64c(v === '-0' ? -0 : +v);
        else if (k.startsWith('nan')) { this.i64(0x7FF8000000000000n); this.op(O.f64_reinterpret_i64); }
        else { this.u8(0xFD); this.u32(V.constante); this.todos(v.split(',').map(Number)); }
        this.set(l);
      }
      if (this.n === fin) return;
      const z = this.b.slice(fin, this.n);
      this.b.copyWithin(z.length, 0, fin); this.b.set(z, 0);
      for (let i = 0; i < this.pistas.length; i += 2) this.pistas[i] += z.length;
    }
    // Baraja los bytes del v128 de la cima
    gira(orden) { this.get(this.fija('v128', orden.join(','))); return this.simd(V.swizzle); }
    barajar(orden) { this.u8(0xFD); this.u32(V.shuffle); return this.todos(orden); }
    v128i32(v) { if (this.fijas !== null) { const b = []; for (let k = 0; k < 16; k++) b.push((v >>> (8 * (k & 3))) & 0xFF); return this.get(this.fija('v128', b.join(','))); } this.u8(0xFD); this.u32(V.constante); for (let k = 0; k < 4; k++) for (let j = 0; j < 4; j++) this.u8((v >>> (8 * j)) & 0xFF); return this; }
    bloque(t) { this.u8(O.block); return this.u8(t === undefined ? T.vacio : t); }
    bucle(t) { this.u8(O.loop); return this.u8(t === undefined ? T.vacio : t); }
    si(t) { this.u8(O.if); return this.u8(t === undefined ? T.vacio : t); }
    sino() { return this.u8(O.else); }
    fin() { return this.u8(O.end); }
    br(n) { this.u8(O.br); return this.u32(n); }
    brIf(n) { this.u8(O.br_if); return this.u32(n); }
    brTable(lista, def) { this.u8(O.br_table); this.u32(lista.length); for (const x of lista) this.u32(x); return this.u32(def); }
    llamar(f) { this.u8(O.call); return this.u32(f); }
    llamarCola(f) { this.u8(O.return_call); return this.u32(f); }
    llamarInd(tipo, tabla) { this.u8(O.call_indirect); this.u32(tipo); return this.u32(tabla || 0); }
    llamarIndCola(tipo, tabla) { this.u8(O.return_call_indirect); this.u32(tipo); return this.u32(tabla || 0); }
  }

  // Módulo: tipos, importaciones, funciones, tabla, exportaciones, elementos, datos.
  class Modulo {
    constructor() {
      this.tipos = []; this.tiposClave = new Map();
      this.imports = [];      // {mod, nombre, tipo: 'func'|'mem', ...}
      this.nImportFunc = 0;
      this.funciones = [];    // {tipo, locales:[[n,t]], codigo: Codigo}
      this.exports = [];
      this.tabla = null;      // {min}
      this.elementos = [];    // {offset, funcs}
      this.datos = [];        // {offset, bytes}
      this.globales = [];     // las del módulo, que cambian (así no son constantes para el compilador): {tipo, valor}
      this.palabras = [];     // [offset, valor, ...]: segmentos de 4 bytes (van antes que datos)
    }
    tipo(params, results) {
      const k = params.join(',') + '>' + results.join(',');
      if (this.tiposClave.has(k)) return this.tiposClave.get(k);
      const i = this.tipos.length; this.tipos.push([params, results]); this.tiposClave.set(k, i); return i;
    }
    importarFunc(mod, nombre, params, results) {
      if (this.funciones.length) throw new Error('importar antes de definir funciones');
      const t = this.tipo(params, results);
      this.imports.push({ mod, nombre, clase: 0, tipo: t });
      return this.nImportFunc++;
    }
    // compartida (v0.81.14): la memoria de un núcleo con hilos (SharedArrayBuffer); necesita máximo
    importarMemoria(mod, nombre, min, max, compartida) { this.imports.push({ mod, nombre, clase: 2, min, max: compartida && max === undefined ? 65536 : max, compartida: !!compartida }); }
    importarTabla(mod, nombre, min) { this.imports.push({ mod, nombre, clase: 1, min }); }
    // Global importada (v0.81.14): la casilla de la tabla donde va un módulo reubicable (su segmento de
    // elementos empieza en global.get de ella). Índice de global (las importadas van primero).
    importarGlobal(mod, nombre, tipo) { this.imports.push({ mod, nombre, clase: 3, tipoValor: tipo }); return this.imports.filter((x) => x.clase === 3).length - 1; }
    // Global propia (i32), después de todas las importadas
    ponerGlobal(valor) { this.globales.push(valor | 0); return this.imports.filter((x) => x.clase === 3).length + this.globales.length - 1; }
    // Reserva una función (para poder llamarla antes de tener su código); devuelve su índice.
    reservar(params, results) {
      const f = { tipo: this.tipo(params, results), locales: [], codigo: null };
      this.funciones.push(f);
      return this.nImportFunc + this.funciones.length - 1;
    }
    // Guarda el cuerpo ya codificado (locales y código), sin quedarse con el código ni la lista
    // de locales: con decenas de miles de funciones, menos objetos vivos.
    definir(indice, locales, codigo) {
      const f = this.funciones[indice - this.nImportFunc];
      const cab = new Bytes(16 + 6 * locales.length);
      cab.u32(locales.length);
      for (const [n, t] of locales) { cab.u32(n); cab.u8(T[t]); }
      const cuerpo = new Uint8Array(cab.n + codigo.n);
      cuerpo.set(cab.vista()); cuerpo.set(codigo.vista(), cab.n);
      f.cuerpo = cuerpo;
      const p = codigo.pistas;
      if (p && p.length) { f.pistas = new Uint32Array(p); for (let i = 0; i < p.length; i += 2) f.pistas[i] += cab.n; }
    }
    exportar(nombre, clase, indice) { this.exports.push({ nombre, clase, indice }); }

    binario() {
      const out = new Bytes(1 << 16);
      out.todos([0x00, 0x61, 0x73, 0x6D, 0x01, 0x00, 0x00, 0x00]);
      const seccion = (id, f) => { const s = new Bytes(); f(s); out.u8(id); out.u32(s.n); out.todos(s.vista()); };
      seccion(1, (s) => {
        s.u32(this.tipos.length);
        for (const [p, r] of this.tipos) { s.u8(0x60); s.u32(p.length); for (const x of p) s.u8(T[x]); s.u32(r.length); for (const x of r) s.u8(T[x]); }
      });
      if (this.imports.length) seccion(2, (s) => {
        s.u32(this.imports.length);
        for (const im of this.imports) {
          s.nombre(im.mod); s.nombre(im.nombre); s.u8(im.clase);
          if (im.clase === 0) s.u32(im.tipo);
          else if (im.clase === 1) { s.u8(T.funcref); s.u8(0); s.u32(im.min); }
          else if (im.clase === 3) { s.u8(T[im.tipoValor]); s.u8(0); }
          else if (im.max === undefined) { s.u8(0); s.u32(im.min); } else { s.u8(im.compartida ? 3 : 1); s.u32(im.min); s.u32(im.max); }
        }
      });
      seccion(3, (s) => { s.u32(this.funciones.length); for (const f of this.funciones) s.u32(f.tipo); });
      if (this.tabla) seccion(4, (s) => { s.u32(1); s.u8(T.funcref); s.u8(0); s.u32(this.tabla.min); });
      if (this.globales.length) seccion(6, (s) => { s.u32(this.globales.length); for (const v of this.globales) { s.u8(T.i32); s.u8(1); s.u8(O.i32_const); s.s32(v); s.u8(O.end); } });
      if (this.exports.length) seccion(7, (s) => {
        s.u32(this.exports.length);
        for (const e of this.exports) { s.nombre(e.nombre); s.u8(e.clase); s.u32(e.indice); }
      });
      if (this.elementos.length) seccion(9, (s) => {
        s.u32(this.elementos.length);
        for (const e of this.elementos) {
          s.u8(0);
          if (e.global !== undefined) { s.u8(0x23); s.u32(e.global); } else { s.u8(O.i32_const); s.s32(e.offset); }
          s.u8(O.end);
          s.u32(e.funcs.length); for (const f of e.funcs) s.u32(f);
        }
      });
      // Las pistas de cada función, que van antes que el código. Safari las busca por el número de la función sin contar las
      // importadas, y la norma lo hace contándolas: si caben los dos números sin mezclarse, van con los dos
      if (!G.sinPistas) {
        const con = []; this.funciones.forEach((f, i) => { if (f.pistas) con.push([i, f.pistas]); });
        if (con.length) seccion(0, (s) => {
          s.nombre('metadata.code.branch_hint');
          const dos = this.funciones.length <= this.nImportFunc;
          s.u32(con.length * (dos ? 2 : 1));
          for (let v = 0; v < (dos ? 2 : 1); v++) for (const [i, p] of con) {
            s.u32(v * this.nImportFunc + i); s.u32(p.length / 2);
            for (let k = 0; k < p.length; k += 2) { s.u32(p[k]); s.u8(1); s.u8(p[k + 1]); }
          }
        });
      }
      const nDatos = this.datos.length + this.palabras.length / 2;
      if (nDatos) seccion(12, (s) => s.u32(nDatos));   // DataCount
      const datos = new Bytes();
      if (nDatos) {
        datos.u8(11); const s = new Bytes();
        s.u32(nDatos);
        const p = this.palabras;
        for (let i = 0; i < p.length; i += 2) {
          const v = p[i + 1];
          s.u8(0); s.u8(O.i32_const); s.s32(p[i]); s.u8(O.end); s.u32(4); s.u8(v & 255); s.u8((v >>> 8) & 255); s.u8((v >>> 16) & 255); s.u8(v >>> 24);
        }
        for (const d of this.datos) { s.u8(0); s.u8(O.i32_const); s.s32(d.offset); s.u8(O.end); s.u32(d.bytes.length); s.todos(d.bytes); }
        datos.u32(s.n); datos.todos(s.vista());
      }
      // Sección de código: se calcula su tamaño y se escribe una sola vez en el búfer final del
      // tamaño justo (antes se copiaba tres veces en búferes que crecían al doble: con un módulo
      // de 27 MB, unos 150 MB de más en el pico).
      const leb = (x) => { x >>>= 0; let k = 1; while (x >= 0x80) { x >>>= 7; k++; } return k; };
      let tam = leb(this.funciones.length);
      for (const f of this.funciones) tam += leb(f.cuerpo.length) + f.cuerpo.length;
      const fin = new Bytes(out.n + 1 + 5 + tam + datos.n + 16);
      fin.todos(out.vista());
      fin.u8(10); fin.u32(tam); fin.u32(this.funciones.length);
      for (const f of this.funciones) { fin.u32(f.cuerpo.length); fin.todos(f.cuerpo); }
      fin.todos(datos.vista());
      return fin.b.subarray(0, fin.n);
    }
  }

  G.wasm = { T, O, V, Bytes, Codigo, Modulo };
})(globalThis.GC || (globalThis.GC = {}));
