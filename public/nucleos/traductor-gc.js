// Traductor de PowerPC a WebAssembly de PuchiEmulator (GPLv3), empaquetado como módulo.
// Lo genera scripts/gc_prueba/empaquetar_traductor.sh desde scripts/gc_prueba/traductor: no editar.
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

'use strict';
// Análisis del programa entero: descubre las funciones, sus bloques básicos, las tablas de
// saltos (switch) y lo que lee y escribe cada función (para no guardar y cargar registros de
// más en las llamadas).
(function (G) {
  const { decodificar, claseFlujo, siempre } = G.ppc;

  // Conjunto de ranuras (0..127) en cuatro palabras: con 40.000 funciones, los Set de antes
  // ocupaban cientos de MB.
  // Lo que hace falta siempre, aunque el código no lo vaya a leer (v0.112.0): r1, la pila, y r2 y r13, las zonas de datos.
  // Una interrupción usa los del punto en el que llega, y puede llegar en cualquier vuelta a Dolphin. En la espera de
  // un hilo de Burnout r1 ya no se leía, no se guardaba, y la interrupción escribía encima de la pila del hilo.
  const FIJAS = (1 << 1) | (1 << 2) | (1 << 13);
  class Bits {
    constructor() { this.w0 = 0; this.w1 = 0; this.w2 = 0; this.w3 = 0; }
    add(s) {
      const m = 1 << (s & 31);
      switch (s >>> 5) { case 0: this.w0 |= m; break; case 1: this.w1 |= m; break; case 2: this.w2 |= m; break; default: this.w3 |= m; }
      return this;
    }
    has(s) {
      const m = 1 << (s & 31);
      switch (s >>> 5) { case 0: return (this.w0 & m) !== 0; case 1: return (this.w1 & m) !== 0; case 2: return (this.w2 & m) !== 0; default: return (this.w3 & m) !== 0; }
    }
    // this |= o; devuelve si ha cambiado
    unir(o) {
      const a = this.w0 | o.w0, b = this.w1 | o.w1, c = this.w2 | o.w2, d = this.w3 | o.w3;
      const cambio = a !== this.w0 || b !== this.w1 || c !== this.w2 || d !== this.w3;
      this.w0 = a; this.w1 = b; this.w2 = c; this.w3 = d; return cambio;
    }
    quitar(s) {
      const m = ~(1 << (s & 31));
      switch (s >>> 5) { case 0: this.w0 &= m; break; case 1: this.w1 &= m; break; case 2: this.w2 &= m; break; default: this.w3 &= m; }
      return this;
    }
    // this &= o; devuelve si ha cambiado
    cortar(o) {
      const a = this.w0 & o.w0, b = this.w1 & o.w1, c = this.w2 & o.w2, d = this.w3 & o.w3;
      const cambio = a !== this.w0 || b !== this.w1 || c !== this.w2 || d !== this.w3;
      this.w0 = a; this.w1 = b; this.w2 = c; this.w3 = d; return cambio;
    }
    // this = (this y o) o r: lo que hace un tramo de código con las ranuras vivas (o: las que lo atraviesan; r: las que lee)
    pasar(o, r) { this.w0 = (this.w0 & o.w0) | r.w0 | FIJAS; this.w1 = (this.w1 & o.w1) | r.w1; this.w2 = (this.w2 & o.w2) | r.w2; this.w3 = (this.w3 & o.w3) | r.w3; return this; }
    // this = (this sin e) o r
    antes(r, e) { this.w0 = (this.w0 & ~e.w0) | r.w0 | FIJAS; this.w1 = (this.w1 & ~e.w1) | r.w1; this.w2 = (this.w2 & ~e.w2) | r.w2; this.w3 = (this.w3 & ~e.w3) | r.w3; return this; }
    alguno(o) { return ((this.w0 & o.w0) | (this.w1 & o.w1) | (this.w2 & o.w2) | (this.w3 & o.w3)) !== 0; }
    igual(o) { return this.w0 === o.w0 && this.w1 === o.w1 && this.w2 === o.w2 && this.w3 === o.w3; }
    poner(o) { this.w0 = o.w0; this.w1 = o.w1; this.w2 = o.w2; this.w3 = o.w3; return this; }
    todas() { this.w0 = this.w1 = this.w2 = this.w3 = -1; return this; }
    copia() { const r = new Bits(); r.w0 = this.w0; r.w1 = this.w1; r.w2 = this.w2; r.w3 = this.w3; return r; }
    *[Symbol.iterator]() { for (let s = 0; s < 128; s++) if (this.has(s)) yield s; }
  }

  // img: { leer32(dir) -> u32 o null, textos: [{dir, tam}], datos: [{dir, tam}], entrada, entradas? }
  // opciones.externas(dir): el resumen de una función de fuera de img (las del DOL, para un módulo
  // cargado después), con lo que lee y escribe, para no tratar sus llamadas como desconocidas.
  // Devuelve un resumen compacto de cada función (sin sus bloques); los bloques se vuelven a
  // calcular al traducirla (materializar), para no tener el programa entero decodificado en memoria.
  function analizar(img, opciones = {}) {
    // img.otrosTextos: el código de fuera (el del DOL, para un módulo): sus funciones conocidas (ext) se
    // llaman por la tabla; las que no lo son (las que solo llama el módulo) se traducen con el módulo.
    const todosTextos = img.otrosTextos ? [...img.textos, ...img.otrosTextos] : img.textos;
    const enTexto = (a) => { a >>>= 0; for (const s of todosTextos) if (a >= s.dir && a < s.dir + s.tam) return true; return false; };
    const ext = opciones.externas || null;
    // Funciones nuevas del mismo código que ya se tradujo (v0.113.0): las conocidas también son frontera dentro de sus textos
    const dentroExt = !!(opciones.modulo && opciones.modulo.mismoCodigo);
    // Sin caché: guardar cada instrucción decodificada costaba más de 100 MB con programas grandes.
    const dec = (a) => { const w = img.leer32(a); return decodificar(w === null ? 0 : w, a); };

    // --- tablas de direcciones en los datos (palabras que apuntan a código)
    const palabraTabla = new Map();   // dirección de la palabra -> tabla
    const tablas = [];
    for (const s of img.datos) {
      let actual = null;
      for (let a = s.dir; a + 4 <= s.dir + s.tam; a += 4) {
        const v = img.leer32(a);
        const ok = v !== null && (v & 3) === 0 && enTexto(v) && dec(v >>> 0).n !== '?';
        if (ok) {
          if (!actual) { actual = { dir: a, entradas: [] }; tablas.push(actual); }
          actual.entradas.push(v >>> 0); palabraTabla.set(a, actual);
        } else actual = null;
      }
    }
    const tablaQueContiene = new Map();  // destino -> [tablas]
    for (const t of tablas) for (const e of t.entradas) {
      if (!tablaQueContiene.has(e)) tablaQueContiene.set(e, []);
      tablaQueContiene.get(e).push(t);
    }

    // ¿Empieza en a una función corta y seguida, sin saltos hasta su blr? Las que caen en ella o le pasan el turno la
    // llevan dentro (v0.95.3): las que guardan y recuperan registros (_savegpr y _restgpr) son una cadena de entradas, una
    // por registro, y cada una era una llamada (en la carrera de F-Zero GX, más de la mitad de todas)
    const CADENA = 40, cadenas = new Map();
    const cadena = (a) => {
      let r = cadenas.get(a);
      if (r === undefined) {
        r = false;
        for (let k = 0; k < CADENA && enTexto(a + 4 * k); k++) { const d = dec((a + 4 * k) >>> 0); if (d.n === '?') break; const cl = claseFlujo(d); if (cl) { r = cl === 'ret' && siempre(d.bo); break; } }
        cadenas.set(a, r);
      }
      return r;
    };
    // --- recorrido de una función desde su entrada
    // Las direcciones (0x8...) no caben en un entero de 31 bits con signo: como claves de Map y Set
    // son números de coma flotante y van varias veces más lentas. Dentro de una función se usa la
    // distancia a su entrada.
    function recorrer(inicio, E, reclamos) {
      const visit = new Map(), lideres = new Set([0]), terminales = new Set(), pila = [inicio];
      const llamadas = new Set();
      const off = (x) => (x - inicio) | 0;
      while (pila.length) {
        let a = pila.pop();
        for (;;) {
          const o = off(a);
          if (visit.has(o)) break;
          if (a !== inicio && (E.has(a) || (ext && (dentroExt || a < tLo || a >= tHi) && ext(a))) && !cadena(a)) { lideres.add(o); break; }   // otra función: llamada de cola
          if (!enTexto(a)) break;                                    // fuera del código
          const d = dec(a); visit.set(o, d);
          const cl = claseFlujo(d);
          let fin = false;
          if (d.n === '?') fin = true;
          else if (cl === 'parar') fin = true;
          else if (cl === 'salto' || (cl === 'cond' && siempre(d.bo))) { lideres.add(off(d.destino)); pila.push(d.destino); fin = true; }
          else if (cl === 'cond') { lideres.add(off(d.destino)); lideres.add(o + 4); pila.push(d.destino, a + 4); fin = true; }
          else if (cl === 'condll') {
            if (d.destino === a + 4) { /* bcl a la siguiente: solo pone LR */ }
            else if (siempre(d.bo)) { llamadas.add(d.destino); if (opciones.cortarEnVueltas === true) lideres.add(o + 4); }
            else fin = true;   // llamada condicional: no soportada (sale con error)
          } else if (cl === 'llamada') { llamadas.add(d.destino); if (opciones.cortarEnVueltas === true) lideres.add(o + 4); }
          else if (cl === 'ret') { if (!siempre(d.bo)) { lideres.add(o + 4); pila.push(a + 4); } fin = true; }
          else if (cl === 'retll' || cl === 'ctrll') { if (!siempre(d.bo)) fin = true; else if (opciones.cortarEnVueltas === true) lideres.add(o + 4); }
          else if (cl === 'ctr') {
            for (const t of (reclamos.get(a) || [])) { lideres.add(off(t)); pila.push(t); }
            if (!siempre(d.bo)) { lideres.add(o + 4); pila.push(a + 4); }
            fin = true;
          }
          if (fin) { terminales.add(o); break; }
          a = (a + 4) >>> 0;
        }
      }
      // bloques
      const offs = [...visit.keys()].sort((x, y) => x - y);
      const bloques = [], porDir = new Map();
      let actual = null;
      for (const o of offs) {
        const a = (inicio + o) >>> 0;
        if (!actual || lideres.has(o) || a !== actual.fin) {
          if (actual && !actual.term) actual.term = { tipo: 'salto', destino: actual.fin };
          actual = { inicio: a, fin: a, instrs: [], term: null };
          bloques.push(actual); porDir.set(a, bloques.length - 1);
        }
        const d = visit.get(o);
        actual.instrs.push(d); actual.fin = a + 4;
        if (terminales.has(o)) {
          actual.term = terminal(d, reclamos);
          actual = null;
        }
      }
      if (actual && !actual.term) actual.term = { tipo: 'salto', destino: actual.fin };
      // la entrada, primero
      const ie = porDir.get(inicio);
      if (ie > 0) { const [b] = bloques.splice(ie, 1); bloques.unshift(b); }
      porDir.clear(); bloques.forEach((b, i) => porDir.set(b.inicio, i));
      for (const b of bloques) {
        b.cuenta = b.instrs.length - (b.term.tipo === 'parar' ? 1 : 0);
        b.sucs = sucesores(b.term);
      }
      return { inicio, bloques, porDir, llamadas };
    }
    function terminal(d, reclamos) {
      const cl = claseFlujo(d);
      if (d.n === '?') return { tipo: 'error', d };
      if (cl === 'parar') return { tipo: 'parar', d };
      if (cl === 'salto' || (cl === 'cond' && siempre(d.bo))) return { tipo: 'salto', destino: d.destino, d };
      if (cl === 'cond') return { tipo: 'cond', d, destino: d.destino, sigue: d.pc + 4 };
      if (cl === 'condll' || cl === 'retll' || cl === 'ctrll') return { tipo: 'error', d };
      if (cl === 'ret') return siempre(d.bo) ? { tipo: 'ret', d } : { tipo: 'retcond', d, sigue: d.pc + 4 };
      if (cl === 'ctr') return { tipo: siempre(d.bo) ? 'ctr' : 'ctrcond', d, destinos: [...new Set(reclamos.get(d.pc) || [])], sigue: d.pc + 4 };
      throw new Error('terminal desconocido');
    }
    function sucesores(t) {
      switch (t.tipo) {
        case 'salto': return [t.destino];
        case 'cond': return [t.destino, t.sigue];
        case 'retcond': return [t.sigue];
        case 'ctr': return t.destinos.slice();
        case 'ctrcond': return [...t.destinos, t.sigue];
        default: return [];
      }
    }

    // --- base de una tabla de saltos con el patrón del compilador en el mismo bloque:
    //     lis rB,hi ; addi rB,rB,lo ; ... lwzx rX,rB,rI ; mtctr rX ; bctr
    function baseTablaEnBloque(b) {
      const ins = b.instrs;
      const n = ins.length - 1;   // bctr
      let rx = -1, rbase = -1, i = n - 1;
      for (; i >= 0; i--) { const d = ins[i]; if (d.n === 'mtspr' && d.spr === 9) { rx = d.rd; break; } }
      if (rx < 0) return null;
      for (i--; i >= 0; i--) { const d = ins[i]; if (d.n === 'lwzx' && d.rd === rx) { rbase = d.ra; break; } }
      if (rbase <= 0) return null;
      let lo = null;
      for (i--; i >= 0; i--) {
        const d = ins[i];
        if ((d.n === 'addi' || d.n === 'ori') && d.rd !== undefined && ((d.n === 'addi' ? d.rd : d.ra) === rbase)) {
          if (lo === null) lo = d.n === 'addi' ? d.simm : d.uimm; else return null;
        } else if (d.n === 'addis' && d.rd === rbase && d.ra === 0) {
          return lo === null ? null : ((d.uimm << 16) + lo) >>> 0;
        }
      }
      return null;
    }

    // --- cuántos casos tiene ese switch: la comparación que lo guarda (cmplwi rI,N ; bgt fuera), en el mismo bloque o en el que
    //     salta a él. -1 si no se encuentra (v0.172.0)
    function casosDelSwitch(fn, b) {
      const comparado = (x) => { for (let i = x.instrs.length - 1; i >= 0; i--) if (x.instrs[i].n === 'cmpli') return x.instrs[i].uimm + 1; return -1; };
      for (const p of fn.bloques) if (p !== b && p.term.tipo === 'cond' && p.sucs.includes(b.inicio)) { const n = comparado(p); if (n > 0) return n; }
      return comparado(b);
    }
    const MAX_CASOS = 1024, MAX_LEJOS = 0x10000;

    // --- constantes de código que apuntan al texto (lis + addi/ori): punteros a funciones
    function constantesDeCodigo(fn, salida) {
      for (const b of fn.bloques) {
        const ins = b.instrs;
        for (let i = 0; i < ins.length; i++) {
          const d = ins[i];
          if (d.n !== 'addis' || d.ra !== 0) continue;
          const r = d.rd;
          // Las dos mitades pueden ir lejos: el compilador entrelaza varias (v0.95.3; con 8 instrucciones, dos funciones que
          // la carrera de F-Zero GX llama por puntero una vez por coche se quedaban sin traducir)
          for (let j = i + 1; j < Math.min(ins.length, i + 32); j++) {
            const e = ins[j];
            if ((e.n === 'addi' || e.n === 'addic') && e.ra === r) { salida.push(((d.uimm << 16) + e.simm) >>> 0); break; }
            if (e.n === 'ori' && e.rd === r) { salida.push(((d.uimm << 16) | e.uimm) >>> 0); break; }
            const cl = claseFlujo(e);
            if (cl) { if (r < 13) break; continue; }   // tras una llamada, los registros bajos ya no valen
            if (e.rd === r && !/^(st|cmp|psq_st|dcb|icb|f|ps_|lf|psq_l)/.test(e.n)) break;   // otro valor en ese registro
            if (e.ra === r && /^(and|or|xor|nor|nand|eqv|slw|srw|sraw|srawi|rlw|ext|cntlzw)/.test(e.n)) break;
          }
        }
      }
    }

    // --- bucle principal de descubrimiento
    // E: un Set y, para consultarlo rápido desde recorrer, un mapa de bits del texto
    let tLo = 0xFFFFFFFF, tHi = 0;
    for (const t of img.textos) { tLo = Math.min(tLo, t.dir); tHi = Math.max(tHi, t.dir + t.tam); }
    const bitsE = new Uint8Array(Math.max(0, (tHi - tLo) >>> 2));
    const E = new Set([img.entrada >>> 0]);
    E.add = function (a) { const i = (a - tLo) >>> 2; if (!(a & 3) && i < bitsE.length) bitsE[i] = 1; return Set.prototype.add.call(this, a); };
    E.has = function (a) { const i = (a - tLo) >>> 2; if (!(a & 3) && i < bitsE.length) return bitsE[i] === 1; return Set.prototype.has.call(this, a); };
    E.add(img.entrada >>> 0);
    for (const e of img.entradas || []) if (!(e & 3) && enTexto(e)) E.add(e >>> 0);
    // X: direcciones tomadas que también son casos de un switch. Se traducen como función aparte
    // (por si se llaman por puntero) sin cortar el switch que las contiene (no son frontera).
    const X = new Set();
    const reclamos = new Map();
    // De cada función, en cada ronda, solo lo que hace falta para la siguiente: sus llamadas,
    // sus bctr (dirección y base de la tabla) y las constantes que apuntan al código.
    let resumen = new Map(), rondas = 0;
    const SIN_NADA = { ctr: [], tomadas: [] };
    for (;;) {
      rondas++;
      resumen = new Map();
      // cierre por bl
      let pend = [...E, ...X];
      while (pend.length) {
        const nuevos = [];
        for (const e of pend) {
          if (resumen.has(e)) continue;
          const fn = recorrer(e, E, reclamos);
          const ctr = [], tomadas = [];
          for (const b of fn.bloques) if (b.term.tipo === 'ctr' || b.term.tipo === 'ctrcond') ctr.push(b.term.d.pc, baseTablaEnBloque(b), casosDelSwitch(fn, b));
          constantesDeCodigo(fn, tomadas);
          resumen.set(e, ctr.length || tomadas.length ? { ctr, tomadas } : SIN_NADA);
          for (const t of fn.llamadas) if (enTexto(t) && !E.has(t) && !(ext && ext(t))) { E.add(t); nuevos.push(t); }
        }
        pend = nuevos;
      }
      // tablas de saltos de los bctr
      let cambio = false;
      const reclamados = new Set();
      for (const r of resumen.values()) for (let i = 0; i < r.ctr.length; i += 3) {
        const a = r.ctr[i], base = r.ctr[i + 1], casos = r.ctr[i + 2];
        const cand = new Set();
        let sabidos = false;
        // Solo los suyos (v0.172.0): en los datos, detrás de la tabla de un switch puede venir la de otro o la de los métodos de
        // una clase, y se juntan al escanearlas. Con todas, una función de Super Mario Sunshine se llevaba trozos de medio juego
        if (base !== null && palabraTabla.has(base)) {
          const t = palabraTabla.get(base), k = (base - t.dir) >>> 2, seguro = casos > 0 && casos <= MAX_CASOS;
          for (let j = k; j < t.entradas.length && j - k < (seguro ? casos : MAX_CASOS); j++) {
            const e = t.entradas[j];
            if (Math.abs(e - a) > MAX_LEJOS || (!seguro && E.has(e))) break;
            cand.add(e);
          }
          sabidos = seguro && cand.size > 0;
        }
        // tabla con el caso que sigue al bctr: solo el tramo contiguo de casos posteriores al bctr
        // (las tablas vecinas en los datos se juntan al escanearlas)
        for (const t of (sabidos ? [] : tablaQueContiene.get(a + 4) || [])) {
          const k = t.entradas.indexOf(a + 4);
          const vale = (e) => e > a && !E.has(e);
          for (let j = k; j < t.entradas.length && vale(t.entradas[j]); j++) cand.add(t.entradas[j]);
          for (let j = k - 1; j >= 0 && vale(t.entradas[j]); j--) cand.add(t.entradas[j]);
        }
        const prev = reclamos.get(a) || [];
        if (cand.size !== prev.length) { reclamos.set(a, [...cand].sort((x, y) => x - y)); cambio = true; }
      }
      for (const l of reclamos.values()) for (const t of l) reclamados.add(t);
      // direcciones tomadas que no son casos de un switch: entradas de función
      const tomadas = new Set();
      for (const t of tablas) for (const e of t.entradas) tomadas.add(e);
      for (const r of resumen.values()) for (const t of r.tomadas) tomadas.add(t);
      for (const t of tomadas) {
        if ((t & 3) || !enTexto(t) || dec(t).n === '?') continue;
        if (E.has(t) || X.has(t) || (ext && ext(t))) continue;
        if (!reclamados.has(t)) E.add(t); else X.add(t);
        cambio = true;
      }
      if (!cambio || rondas > 20) break;
    }
    const orden = [...resumen.keys()];
    resumen = null;

    // --- usos de registros por función (propios) y resúmenes transitivos, con E y los
    //     reclamos ya fijos (los mismos con los que se materializa cada función al traducirla)
    // Con Dolphin, el emisor sabe lo que solo hace Dolphin (registros especiales que calcula al leerlos,
    // como WPAR, o que tienen efectos al escribirlos, e icbi): una función que los usa puede volver a
    // Dolphin a mitad y quien la llama mira la vuelta (v0.81.8; sin esto, el bucle de mfwpar de
    // GXRestoreWriteGatherPipe en Eternal Darkness no acababa nunca).
    const em = new G.gen.Emisor({ modo: 'memoria', dolphin: !!opciones.dolphin, imp: { fmaD: 0, fmaS: 0, tiempo: 0, mmioL: 0, mmioE: 0 }, ayu: { cvt: 0, psqL: 0, psqSt: 0, recip: 0, rsqrte: 0 } }, new G.wasm.Codigo(64));
    const S = G.gen.S;
    const funciones = new Map();
    // Lo que lee y escribe cada instrucción que no es de salto, por su palabra (no depende de la dirección):
    // { l, e, bien, sale }. Lo usa también el traductor (usosDe)
    const usos = new Map();
    const usosDe = (d) => {
      let u = usos.get(d.ins);
      if (u) return u;
      const l = new Bits(), x = new Bits();
      em.lee = l; em.escribe = x; em.c.n = 0; em.liberarTemporales();
      const bien = em.instr(d);
      if (!bien) l.add(d.rd).add(d.ra).add(d.rb);   // la hace Dolphin: sus registros, en la memoria
      u = { l, e: x, bien, sale: !bien || (!!opciones.dolphin && (d.n === 'mtmsr' || d.n === 'sc')) };
      usos.set(d.ins, u);
      return u;
    };
    const entre = new Entre(ext);
    for (const e of orden) {
      const fn = recorrer(e, E, reclamos);
      const lee = new Bits(), escribe = new Bits(), callees = new Set();
      let indirecta = false, noSoportadas = 0, puedeFallar = false, bucle = false, min = e, max = e + 4;
      // Con Dolphin, una función puede volver a Dolphin aunque no falle nada: mtmsr con una
      // interrupción pendiente y la coma flotante con la FPU apagada. Quien la llama tiene que mirar la vuelta.
      let saleDolphin = false;
      // ¿Lee el FPSCR (mcrfs o mffs)? Entonces sus instrucciones de coma flotante ponen FPRF (generador)
      // Un mffs que solo guarda el FPSCR para devolverlo después con mtfsf (floor de F-Zero GX) no lee FPRF.
      let fprf = false, conMffs = false, conMtfsf = false;
      // Si ni la primera palabra es una instrucción, no hay función: su tramo, vacío (v0.113.0)
      if (fn.bloques[0].instrs[0].n === '?') max = e;
      for (const b of fn.bloques) {
        if (b.inicio < min) min = b.inicio;
        // Una palabra que no es del procesador no es suya (v0.113.0: lo que se vigila por si el juego lo cambia)
        // (rfi sí: se traduce desde la v0.138.0)
        const fin = b.term.tipo === 'error' && b.term.d.n === '?' && b.term.d.ins !== 0x4C000064 ? b.fin - 4 : b.fin;
        if (fin > max) max = fin;
        for (const d of b.instrs) {
          const cl = claseFlujo(d);
          if (cl === 'llamada' || cl === 'condll') { escribe.add(S.LR); if (cl === 'llamada' || d.destino !== d.pc + 4) callees.add(d.destino); continue; }
          if (cl === 'ctrll') { lee.add(S.CTR); escribe.add(S.LR); indirecta = true; continue; }
          if (cl === 'retll') { lee.add(S.LR); escribe.add(S.LR); indirecta = true; continue; }
          if (cl) continue;   // terminales: abajo
          if (d.n === 'mcrfs') fprf = true;
          if (d.n === 'mffs') conMffs = true;
          if (d.n === 'mtfsf') conMtfsf = true;
          if (d.n === '?' ) continue;
          if (opciones.dolphin && (d.n === 'mtmsr' || d.n === 'sc')) saleDolphin = true;
          const u = usosDe(d);
          lee.unir(u.l); escribe.unir(u.e);
          if (!u.bien) noSoportadas++;
        }
        const t = b.term;
        if (t.tipo === 'cond' || t.tipo === 'retcond' || t.tipo === 'ctrcond') { usosCondicion(t.d, lee); if (!(t.d.bo & 4)) escribe.add(S.CTR); }
        if (t.tipo === 'ret' || t.tipo === 'retcond') lee.add(S.LR);
        if (t.tipo === 'ctr' || t.tipo === 'ctrcond') { lee.add(S.CTR); indirecta = true; }   // puede salir al despachador
        if (t.tipo === 'error' || t.tipo === 'parar') puedeFallar = true;
        for (const s of b.sucs) if (fn.porDir.has(s)) { if (s <= b.inicio) bucle = true; } else { puedeFallar = true; if (E.has(s) || X.has(s) || (ext && ext(s))) callees.add(s); else indirecta = true; }
      }
      if (conMffs && !conMtfsf) fprf = true;
      entre.apuntar(fn, usosDe, (a) => E.has(a) || X.has(a));
      const usados = lee.copia(); usados.unir(escribe);
      if (opciones.dolphin && (usados.w1 !== 0 || usados.w2 !== 0)) saleDolphin = true;   // F0 y F1: ranuras 32 a 95
      funciones.set(e, { inicio: e, min, max, rPropio: lee, wPropio: escribe, usados, callees: [...callees], indirecta,
        puedeFallar: puedeFallar || noSoportadas > 0, saleDolphin, fprf, rT: lee.copia(), wT: escribe.copia(), todo: indirecta, conservaLR: false, bucle });
    }
    em.lee = em.escribe = null;
    entre.resolver(funciones, !!opciones.vueltaExacta);
    // transitivos (punto fijo)
    const NS = G.gen.NS;
    // Las de fuera (ext) ya tienen sus resúmenes transitivos hechos
    for (const fn of funciones.values()) for (const c of fn.callees) {
      if (funciones.has(c)) continue;
      const g = ext && ext(c);
      if (!g || g.todo) fn.todo = true; else { fn.rT.unir(g.rT); fn.wT.unir(g.wT); }
    }
    let cambio = true;
    while (cambio) {
      cambio = false;
      for (const fn of funciones.values()) {
        for (const c of fn.callees) {
          const g = funciones.get(c); if (!g) continue;
          if (g.todo && !fn.todo) { fn.todo = true; cambio = true; }
          if (fn.rT.unir(g.rT)) cambio = true;
          if (fn.wT.unir(g.wT)) cambio = true;
        }
      }
    }
    for (const fn of funciones.values()) if (fn.todo) { for (let s = 0; s < NS; s++) { fn.rT.add(s); fn.wT.add(s); } }
    // ¿conserva LR? (no escribe LR ni llama a nadie): su blr vuelve siempre a quien la llamó
    // ¿hoja corta? (conserva LR y no tiene bucles): siempre termina y vuelve a quien la llamó en un
    // número acotado de instrucciones
    // (Una hoja que puede volver a Dolphin no conserva LR a efectos de quien la llama, que mira la
    // vuelta, pero sigue siendo corta: no comprueba el tiempo al entrar.)
    for (const fn of funciones.values()) {
      const hoja = !fn.wT.has(S.LR) && !fn.puedeFallar;
      fn.conservaLR = hoja && !fn.saleDolphin; fn.hojaCorta = hoja && !fn.bucle; fn.callees = null;
    }

    // Los bloques de una función (con sus instrucciones decodificadas), para traducirla.
    // Una copia del resumen (inicio, usados, wPropio...) con los bloques.
    const materializar = (fn) => { const r = recorrer(fn.inicio, E, reclamos); return Object.assign({}, fn, { bloques: r.bloques, porDir: r.porDir }); };
    // La función (materializada) que contiene la instrucción de la dirección a, o null.
    let porInicio = null;
    const funcionDe = (a) => {
      a >>>= 0;
      if (!porInicio) porInicio = [...funciones.values()].sort((x, y) => x.inicio - y.inicio);
      let lo = 0, hi = porInicio.length;
      while (lo < hi) { const m = (lo + hi) >>> 1; if (porInicio[m].inicio <= a) lo = m + 1; else hi = m; }
      for (let j = lo - 1, n = 0; j >= 0 && n < 64; j--, n++) {
        const fn = porInicio[j];
        if (a < fn.min || a >= fn.max) continue;
        const m = materializar(fn);
        for (const b of m.bloques) if (a >= b.inicio && a < b.fin) return { fn: m, bloque: b };
      }
      return null;
    };

    // El cuerpo de la función que empieza en a (para ponerlo en línea), o null
    const cuerpo = (a) => { const f = funciones.get(a >>> 0); return f ? materializar(f) : null; };
    return { funciones, rondas, materializar, cuerpo, funcionDe, enTexto, usos, fugas: entre.fugas, aMano: entre.cuantasAMano };
  }

  // Lo que lee un salto condicional
  function usosCondicion(d, l) {
    const S = G.gen.S;
    if (!(d.bo & 4)) l.add(S.CTR);
    if (!(d.bo & 16)) l.add(S.CR + (d.bi >> 2));
    return l;
  }

  // ------------------------------------------------------------------ ranuras vivas entre funciones (v0.95.3)
  // Al volver de una función y antes de llamar a otra se guardaban todos los registros que había tocado, aunque nadie
  // los fuera a leer (los temporales, los campos de CR de una comparación ya usada, LR y CTR). Ahora se sabe, de cada
  // función: LE, lo que lee de quien la llama; T, lo que puede atravesarla sin que lo escriba; y VV, lo que hace falta
  // a su vuelta: lo de la norma de llamadas de la consola (los que se conservan y los del resultado) más lo que de
  // verdad leen después sus llamadas. En las llamadas y saltos a sitios que no se conocen, la norma.
  const NORMA = {
    // a la vuelta: r1 a r4, r13 a r31, f1, f14 a f31, CR2 a CR4, SO y OV
    vuelta: () => { const b = new Bits(), S = G.gen.S; for (let r = 0; r < 32; r++) { if ((r >= 1 && r <= 4) || r >= 13) b.add(r); if (r === 1 || r >= 14) { b.add(S.F0 + r); b.add(S.F1 + r); } } for (let f = 2; f <= 4; f++) b.add(S.CR + f); return b.add(S.SO).add(S.OV); },
    // lo que puede leer una función que no se conoce: además, los argumentos (r5 a r10, f2 a f8, CR6), r11, r12 y LR
    entrada: () => { const b = NORMA.vuelta(), S = G.gen.S; for (let r = 5; r <= 12; r++) b.add(r); for (let r = 2; r <= 8; r++) { b.add(S.F0 + r); b.add(S.F1 + r); } return b.add(S.CR + 6).add(S.LR); },
  };
  // (Donde una función sale a un sitio que no se sabe, como un salto por CTR sin su tabla, ella guarda todo lo suyo; de quien
  // la llama solo puede hacer falta lo de la norma. En rfi y en las instrucciones que no se conocen hace falta todo)
  const DESCONOCIDA = -2, NINGUNA = -1;
  // Una función, apuntada por bloques: [marcas (1 vuelve, 2 sale a no se sabe dónde), n.º de siguientes, siguientes..., n.º de
  // saltos a otra función, funciones..., n.º de tramos, y del último tramo al primero: lo que lee (4), lo que deja
  // pasar (4) y la llamada que lo precede]
  // Las rutinas escritas a mano no siguen la norma (v0.113.0): la que transforma los vértices en Mario Golf deja la matriz en
  // f0 a f7 y su dirección en r17, y a la siguiente llamada con la misma no la vuelve a leer. Si quien la llama se tradujo en
  // otra tanda, a su vuelta se daban por muertos y salían vértices perdidos. Se reconocen porque, sin marco en la pila,
  // cambian registros que se conservan o usan las instrucciones emparejadas, o porque leen registros que nadie les
  // puede pasar: dejan en la memoria todo lo que cambian
  let SE_CONSERVAN = null, NADIE_PASA = null;
  const apano = () => {
    const S = G.gen.S; SE_CONSERVAN = new Bits(); NADIE_PASA = new Bits();
    for (let r = 14; r < 32; r++) SE_CONSERVAN.add(r).add(S.F0 + r).add(S.F1 + r);
    for (const r of [0, 9, 10, 11, 12, 13]) NADIE_PASA.add(S.F0 + r).add(S.F1 + r);
    NADIE_PASA.add(S.CTR);
  };
  const EMPAREJADA = /^psq?_/;
  class Entre {
    constructor(ext) { this.ext = ext; this.num = new Map(); this.fns = []; this.dir = []; this.fugas = 0; this.aMano = new Set(); this.cuantasAMano = 0; if (!SE_CONSERVAN) apano(); }
    numero(a) { let k = this.num.get(a); if (k === undefined) { k = this.dir.length; this.num.set(a, k); this.dir.push(a); } return k; }
    apuntar(fn, usosDe, esFuncion) {
      const S = G.gen.S, s = [], conocida = (a) => esFuncion(a) || !!(this.ext && this.ext(a));
      let marco = false, rara = false;
      for (const b of fn.bloques) {
        const t = b.term;
        let marcas = t.tipo === 'ret' || t.tipo === 'retcond' ? 1 : 0;
        if (t.tipo === 'ctr' || t.tipo === 'ctrcond' || t.tipo === 'error' || t.tipo === 'parar') marcas |= 2;
        const suc = [], cola = [];
        for (const x of b.sucs) { const j = fn.porDir.get(x); if (j !== undefined) suc.push(j); else if (conocida(x)) cola.push(this.numero(x >>> 0)); else marcas |= 2; }
        s.push(marcas, suc.length, ...suc, cola.length, ...cola, 0);
        const iseg = s.length - 1;
        let l = new Bits(), p = new Bits().todas(), n = 0;
        // rfi vuelve al código que se interrumpió, en cualquier punto: ahí puede estar vivo todo, también lo que
        // acaba de restaurar una función llamada (el cambio de contexto de la FPU)
        if (t.tipo === 'error') l.todas();
        const cierra = (llamada) => { s.push(l.w0, l.w1, l.w2, l.w3, p.w0, p.w1, p.w2, p.w3, llamada); n++; l = new Bits(); p = new Bits().todas(); };
        if (t.tipo === 'cond' || t.tipo === 'retcond' || t.tipo === 'ctrcond') { if (!(t.d.bo & 4)) p.quitar(S.CTR); usosCondicion(t.d, l); }
        if (t.tipo === 'ret' || t.tipo === 'retcond') l.add(S.LR);
        if (t.tipo === 'ctr' || t.tipo === 'ctrcond') l.add(S.CTR);
        for (let k = b.instrs.length - 1; k >= 0; k--) {
          const d = b.instrs[k];
          if (t.d === d) continue;
          const cl = claseFlujo(d);
          if (cl === 'llamada' || (cl === 'condll' && d.destino !== d.pc + 4)) cierra(conocida(d.destino) ? this.numero(d.destino >>> 0) : DESCONOCIDA);
          else if (cl === 'condll') { l.quitar(S.LR); p.quitar(S.LR); }
          else if (cl === 'ctrll' || cl === 'retll') { cierra(DESCONOCIDA); l.add(cl === 'ctrll' ? S.CTR : S.LR); }
          else if (!cl) {
            const u = usosDe(d); l.antes(u.l, u.e);
            if (u.e.w0 & 2) marco = true;
            if (!rara && (EMPAREJADA.test(d.n) || u.e.alguno(SE_CONSERVAN))) rara = true;
            p.w0 &= ~u.e.w0; p.w1 &= ~u.e.w1; p.w2 &= ~u.e.w2; p.w3 &= ~u.e.w3; }
        }
        cierra(NINGUNA);
        s[iseg] = n;
      }
      if (rara && !marco) this.aMano.add(this.numero(fn.inicio >>> 0));
      this.fns.push([this.numero(fn.inicio >>> 0), fn.bloques.length, Int32Array.from(s)]);
    }
    resolver(funciones, exacta) {
      const S = G.gen.S, N = this.dir.length, LR3 = 1 << (S.LR & 31);   // LR, CTR y los CR están en la cuarta palabra
      // LV: como LE, pero sin lo que solo podría leer una función desconocida. Un temporal que nadie ha
      // escrito desde la última vuelta no es un argumento, así que para VV cuenta esta
      const LE = new Int32Array(4 * N), LV = new Int32Array(4 * N), T = new Int32Array(4 * N), VV = new Int32Array(4 * N);
      const pon = (V, k, b) => { V[4 * k] = b.w0; V[4 * k + 1] = b.w1; V[4 * k + 2] = b.w2; V[4 * k + 3] = b.w3; };
      const norma = NORMA.vuelta(), entrada = NORMA.entrada();
      const datos = new Array(N).fill(null), llamadores = Array.from({ length: N }, () => []);
      for (const [k, nb, s] of this.fns) datos[k] = { nb, s, llama: null };
      for (let k = 0; k < N; k++) {
        if (datos[k]) { pon(VV, k, norma); continue; }
        const g = this.ext && this.ext(this.dir[k]);
        if (g && g.LE) { pon(LE, k, g.LE); pon(LV, k, g.LV); pon(T, k, g.T); pon(VV, k, g.VV); } else { pon(LE, k, entrada); pon(LV, k, norma); pon(T, k, new Bits().todas()); pon(VV, k, norma); }
      }
      let mayor = 0; for (const f of this.fns) mayor = Math.max(mayor, f[1]);
      const vin = new Int32Array(4 * mayor), ini = new Int32Array(mayor);
      let fugas = 0;
      // Las vivas a la entrada de la función k con v a su vuelta (en ent). Con alLlamar, lo vivo tras cada llamada
      const ent = new Int32Array(4);
      const evaluar = (k, LE, entrada, v0, v1, v2, v3, alLlamar) => {
        const { nb, s } = datos[k];
        let p = 0;
        for (let i = 0; i < nb; i++) { ini[i] = p; p += 2 + s[p + 1]; p += 1 + s[p]; p += 1 + 9 * s[p]; }
        vin.fill(0, 0, 4 * nb);
        const vuelta = (avisa) => {
          let cambio = false;
          for (let i = nb - 1; i >= 0; i--) {
            let q = ini[i], a = 0, b = 0, c = 0, d = 0;
            const marcas = s[q++];
            for (let n = s[q++]; n; n--) { const j = 4 * s[q++]; a |= vin[j]; b |= vin[j + 1]; c |= vin[j + 2]; d |= vin[j + 3]; }
            for (let n = s[q++]; n; n--) {
              const g = s[q++], j = 4 * g;
              if (avisa) avisa(g, v0, v1, v2, v3);
              a |= LE[j] | (v0 & T[j]); b |= LE[j + 1] | (v1 & T[j + 1]); c |= LE[j + 2] | (v2 & T[j + 2]); d |= LE[j + 3] | (v3 & T[j + 3]);
            }
            if (marcas) { a |= v0; b |= v1; c |= v2; d |= v3; }
            if (marcas & 2) { a |= entrada.w0; b |= entrada.w1; c |= entrada.w2; d |= entrada.w3; }
            for (let n = s[q++]; n; n--, q += 9) {
              a = (a & s[q + 4]) | s[q] | FIJAS; b = (b & s[q + 5]) | s[q + 1]; c = (c & s[q + 6]) | s[q + 2]; d = (d & s[q + 7]) | s[q + 3];
              const g = s[q + 8];
              if (g === NINGUNA) continue;
              if (avisa) avisa(g, a, b, c, d);
              if (g === DESCONOCIDA) { a |= entrada.w0; b |= entrada.w1; c |= entrada.w2; d |= entrada.w3; }
              else { const j = 4 * g; a = (a & T[j]) | LE[j]; b = (b & T[j + 1]) | LE[j + 1]; c = (c & T[j + 2]) | LE[j + 2]; d = (d & T[j + 3]) | LE[j + 3]; }
              d &= ~LR3;   // LR lo pone la llamada
            }
            const j = 4 * i;
            if (a !== vin[j] || b !== vin[j + 1] || c !== vin[j + 2] || d !== vin[j + 3]) { vin[j] = a; vin[j + 1] = b; vin[j + 2] = c; vin[j + 3] = d; cambio = true; }
          }
          return cambio;
        };
        while (vuelta(null));
        if (alLlamar) vuelta(alLlamar);
        ent[0] = vin[0]; ent[1] = vin[1]; ent[2] = vin[2]; ent[3] = vin[3];
      };
      // a quién llama cada una
      for (const [k] of this.fns) {
        const l = new Set(), { nb, s } = datos[k];
        for (let i = 0, q = 0; i < nb; i++) { q += 1; q += 1 + s[q]; for (let n = s[q++]; n; n--) l.add(s[q++]); for (let n = s[q++]; n; n--, q += 9) if (s[q + 8] >= 0) l.add(s[q + 8]); }
        datos[k].llama = [...l];
        for (const g of l) llamadores[g].push(k);
      }
      // LE y T, de abajo arriba: primero las llamadas (postorden) y otra vez quien llama si algo cambia
      const orden = [], visto = new Uint8Array(N);
      for (const [r] of this.fns) {
        if (visto[r]) continue;
        const pila = [[r, 0]]; visto[r] = 1;
        while (pila.length) {
          const t = pila[pila.length - 1], l = datos[t[0]].llama;
          if (t[1] < l.length) { const g = l[t[1]++]; if (!visto[g] && datos[g]) { visto[g] = 1; pila.push([g, 0]); } } else { orden.push(t[0]); pila.pop(); }
        }
      }
      const cola = (lista, f) => {
        const en = new Uint8Array(N); let act = lista.slice(); for (const k of act) en[k] = 1;
        while (act.length) { const sig = []; for (const k of act) { en[k] = 0; f(k, (g) => { if (!en[g] && datos[g]) { en[g] = 1; sig.push(g); } }); } act = sig; }
      };
      const guarda = (V, k) => { let c = false; for (let w = 0; w < 4; w++) { const x = V[4 * k + w] | ent[w]; if (x !== V[4 * k + w]) { V[4 * k + w] = x; c = true; } } return c; };
      cola(orden, (k, otra) => {
        evaluar(k, LE, entrada, 0, 0, 0, 0, null); let c = guarda(LE, k);
        evaluar(k, LV, norma, 0, 0, 0, 0, null); c = guarda(LV, k) || c;
        evaluar(k, LE, entrada, -1, -1, -1, -1, null); c = guarda(T, k) || c;
        if (c) for (const g of llamadores[k]) otra(g);
      });
      // Las escritas a mano: a su vuelta, todo. Lo que leen ellas, sin contar lo que leen las que llaman (las que
      // guardan el contexto leen todos los registros)
      const NP = NADIE_PASA, CERO = new Int32Array(4 * N), NADA = new Bits();
      for (const [k] of this.fns) {
        if (!this.aMano.has(k)) { evaluar(k, CERO, NADA, 0, 0, 0, 0, null); if (!((ent[0] & NP.w0) | (ent[1] & NP.w1) | (ent[2] & NP.w2) | (ent[3] & NP.w3))) continue; }
        VV.fill(-1, 4 * k, 4 * k + 4); this.cuantasAMano++;
      }
      // VV, de arriba abajo: lo vivo tras cada llamada es lo que necesita la función llamada a su vuelta. A las llamadas a sitios
      // desconocidos les vale la norma: lo que leen de más después es basura que guardan en la pila las funciones con un
      // número variable de argumentos (OSReport). Con `exacta` (pruebas), también eso, en todas
      const des = new Int32Array(4), nor = [norma.w0, norma.w1, norma.w2, norma.w3];
      cola(orden.slice().reverse(), (k, otra) => {
        const j = 4 * k;
        evaluar(k, LV, norma, VV[j], VV[j + 1], VV[j + 2], VV[j + 3], (g, a, b, c, d) => {
          const v = [a, b, c, d];
          if (g === DESCONOCIDA && !exacta) return;
          if (g === DESCONOCIDA) { let mas = false; for (let w = 0; w < 4; w++) { const x = v[w] & ~nor[w] & ~des[w]; if (x) { des[w] |= x; mas = true; } } if (mas) for (const [h] of this.fns) { let y = false; for (let w = 0; w < 4; w++) { const x = VV[4 * h + w] | des[w]; if (x !== VV[4 * h + w]) { VV[4 * h + w] = x; y = true; } } if (y) otra(h); } return; }
          let y = false;
          for (let w = 0; w < 4; w++) { const x = VV[4 * g + w] | v[w]; if (x === VV[4 * g + w]) continue; if (datos[g]) { VV[4 * g + w] = x; y = true; } else fugas++; }
          if (y) otra(g);
        });
      });
      this.fugas = fugas; this.des = des;
      const saca = (V, k) => { const b = new Bits(); b.w0 = V[4 * k]; b.w1 = V[4 * k + 1]; b.w2 = V[4 * k + 2]; b.w3 = V[4 * k + 3]; return b; };
      for (const fn of funciones.values()) { const k = this.num.get(fn.inicio >>> 0); fn.LE = saca(LE, k); fn.LV = saca(LV, k); fn.T = saca(T, k); fn.VV = saca(VV, k); }
      this.fns = null; this.num = null;
    }
  }

  G.analisis = { analizar, Bits, NORMA, usosCondicion };
})(globalThis.GC || (globalThis.GC = {}));

'use strict';
// Traductor estático de programas del Gekko a un único módulo de WebAssembly.
// Cada función de PowerPC pasa a una función de WebAssembly () -> i32 que devuelve la dirección
// a la que sigue el programa (la de vuelta, si todo va bien). Flujo de control:
//   'bucle'        un bucle con br_table para los saltos hacia atrás (vale para todo)
//   'estructurado' bloques y bucles de WebAssembly (algoritmo de Ramsey, «Beyond Relooper»);
//                  si la función no es reducible, se usa 'bucle' para esa función.
(function (G) {
  const { O, Codigo, Modulo } = G.wasm;
  const { M, S, NS, Emisor, tipoRanura, GRUPO, CONSTANTE, LENTO, anfitrion, esTubo, BASE_RAM, baseSpr, sumaRam } = G.gen;
  const { claseFlujo } = G.ppc;
  const { Bits, NORMA } = G.analisis;

  // Mapa de dos niveles (v0.81.11): la RAM [0x80000000, +24 MB) en páginas de 4 KB. En M.MAPA, una
  // palabra por página con la dirección de su página del mapa (0: nada traducido en ella); cada página
  // del mapa, una casilla de la tabla de funciones por instrucción (0: nada). Así caben el DOL y los
  // módulos que el juego carga después en cualquier sitio de la RAM, sin un mapa de 24 MB.
  const MAPA_BASE = 0x80000000, MAPA_TAM = 0x01800000, MAPA_L1 = (MAPA_TAM >>> 12) * 4;
  // Deja en la pila la casilla de la tabla de la dirección (0: nada). T y P: locales i32 de trabajo.
  function buscarMapa(c, ponerDir, T, P) {
    ponerDir(); c.i32(MAPA_BASE | 0); c.op(O.i32_sub); c.tee(T); c.i32(MAPA_TAM); c.op(O.i32_lt_u);
    c.si(0x7F);
    c.get(T); c.i32(12); c.op(O.i32_shr_u); c.i32(2); c.op(O.i32_shl); c.mem(O.i32_load, 2, M.MAPA); c.tee(P);
    c.si(0x7F); c.get(P); c.get(T); c.i32(0xFFC); c.op(O.i32_and); c.op(O.i32_add); c.mem(O.i32_load, 2, 0); c.sino(); c.i32(0); c.fin();
    c.sino(); c.i32(0); c.fin();
  }

  // opciones.modulo = { slotBase, externas: [traducciones] }: traduce un módulo cargado después (un
  // .rel del juego, leído de la RAM ya reubicado) en un módulo de WebAssembly aparte que importa la
  // memoria, la tabla y las ayudas del principal. Sus funciones van en la tabla desde slotBase; las
  // llamadas al DOL y a otros módulos ya traducidos van por la tabla, sin llamada de cola.
  function traducir(img, opciones = {}) {
    const modo = opciones.modo || 'locales';
    const flujo = opciones.flujo || 'estructurado';
    const colas = opciones.colas !== false;          // return_call (llamadas de cola)
    const enModulo = opciones.modulo || null;
    const externas = enModulo ? enModulo.externas || [] : [];
    const funcExterna = externas.length ? (a) => { for (const t of externas) { const g = t.base.an.funciones.get(a); if (g) return g; } return undefined; } : null;
    const t0 = ahora();
    const an = G.analisis.analizar(img, Object.assign({}, opciones, { externas: funcExterna }));
    const t1 = ahora();

    let textoLo = 0xFFFFFFFF, textoHi = 0;
    for (const s of img.textos) { textoLo = Math.min(textoLo, s.dir); textoHi = Math.max(textoHi, s.dir + s.tam); }
    const textoLen = textoHi - textoLo;
    // memoria mínima: hasta el mapa y sus páginas (en las pruebas, las páginas van detrás de M.MAPA)
    const paginas = Math.ceil((M.MAPA + MAPA_L1 + ((textoLen >>> 12) + 4) * 0x1080 + 16) / 65536);

    const mod = new Modulo();
    mod.importarMemoria('env', 'mem', paginas, undefined, !!M.COMPARTIDA);
    // Reubicable (v0.81.14): el módulo no sabe en qué casilla de la tabla irá (se traduce en otro hilo o sale
    // de la caché): sus casillas empiezan en 0 y su segmento de elementos, en la global env.base. Su propio
    // código no usa sus casillas (llama a sus funciones directamente): al ponerlo, se suman a `propias`.
    const reubicable = !!(enModulo && enModulo.reubicable);
    const slotBase = enModulo ? (reubicable ? 0 : enModulo.slotBase) : 1;
    if (enModulo) mod.importarTabla('env', 'tabla', slotBase);
    const globalBase = reubicable ? mod.importarGlobal('env', 'base', 'i32') : undefined;
    // Caché bloqueada y tubería de órdenes sin pasar por Dolphin (v0.81.13): en el módulo principal, con las bases
    // puestas, hwL y hwE hacen esos accesos y llaman a mmioL y mmioE para el resto; todo el código (y los módulos y
    // las continuaciones, que los importan como mmioL y mmioE) los usa a ellos
    // Desde la v0.95.3, siempre que haya mmio: también hacen la RAM, que es lo que piden los tramos lentos (planTramo)
    const hw = !enModulo && opciones.mmio !== false && opciones.hw !== false;
    const imp = {
      fmaD: mod.importarFunc('env', 'fmaD', ['f64', 'f64', 'f64'], ['f64']),
      fmaS: mod.importarFunc('env', 'fmaS', ['f64', 'f64', 'f64'], ['f64']),
      tiempo: mod.importarFunc('env', 'tiempo', ['i32'], ['i32']),   // 1: parar aquí (pausa)
      mmioL: mod.importarFunc('env', 'mmioL', ['i32', 'i32'], ['i32']),          // (ea, bytes) -> valor
      mmioE: mod.importarFunc('env', 'mmioE', ['i32', 'i32', 'i32'], []),        // (ea, valor, bytes)
    };
    if (hw && M.FIFO_PTR) imp.fifo = mod.importarFunc('env', 'fifo', [], []);     // la tubería tiene 32 bytes o más
    const ayu = enModulo ? {
      cvt: mod.importarFunc('env', 'cvt', ['i64', 'i32'], ['i32']),
      psqL: mod.importarFunc('env', 'psqL', ['i32', 'i32', 'i32'], ['f64', 'f64']),
      psqSt: mod.importarFunc('env', 'psqSt', ['i32', 'i32', 'i32', 'f64', 'f64'], []),
      recip: mod.importarFunc('env', 'recip', ['f64'], ['f64']),
      rsqrte: mod.importarFunc('env', 'rsqrte', ['f64'], ['f64']),
      arregla: mod.importarFunc('env', 'arregla', ['i32', 'i32'], ['i32']),
      vacia: mod.importarFunc('env', 'vacia', [], []),
    } : {
      cvt: mod.reservar(['i64', 'i32'], ['i32']),
      psqL: mod.reservar(['i32', 'i32', 'i32'], ['f64', 'f64']),
      psqSt: mod.reservar(['i32', 'i32', 'i32', 'f64', 'f64'], []),
      recip: mod.reservar(['f64'], ['f64']),
      rsqrte: mod.reservar(['f64'], ['f64']),
    };
    if (hw) { ayu.hwL = mod.reservar(['i32', 'i32'], ['i32']); ayu.hwE = mod.reservar(['i32', 'i32', 'i32'], []); }
    if (!enModulo) { ayu.arregla = mod.reservar(['i32', 'i32'], ['i32']); ayu.vacia = mod.reservar([], []); }
    const impCodigo = hw ? Object.assign({}, imp, { mmioL: ayu.hwL, mmioE: ayu.hwE }) : imp;
    const tipoFunc = mod.tipo([], ['i32']);
    // excluir: funciones que no se traducen (para probar el respaldo con el intérprete)
    const excluir = new Set((opciones.excluir || []).map((x) => x >>> 0));
    // excluirRangos: [[lo, hi], ...] (para buscar por mitades una función mal traducida)
    const fuera = (a) => excluir.has(a) || (opciones.excluirRangos || []).some(([lo, hi]) => a >= (lo >>> 0) && a < (hi >>> 0));
    const lista = [...an.funciones.values()].filter((fn) => !fuera(fn.inicio)).sort((a, b) => a.inicio - b.inicio);
    // Funciones enormes: en varias funciones de WebAssembly (piezas) de como mucho maxPieza
    // instrucciones (los motores no admiten funciones de más de unos 7 MB, y compilarlas cuesta).
    const maxPieza = opciones.maxPieza || 16000;
    const piezasDe = new Map(), entradas = new Set(lista.map((fn) => fn.inicio));
    let nPiezas = 0;
    for (const fn of lista) {
      if (((fn.max - fn.min) >>> 2) <= maxPieza) continue;
      const m = an.materializar(fn);
      let n = 0; for (const b of m.bloques) n += b.instrs.length;
      if (n <= maxPieza) continue;
      const ps = partir(m, maxPieza, entradas);
      fn.hojaCorta = false;   // la pieza de entrada comprueba la pausa: quien la llama tiene que mirar la vuelta
      if (ps) { piezasDe.set(fn.inicio, ps); nPiezas += ps.length - 1; } else excluir.add(fn.inicio);   // demasiado: el intérprete
    }
    // unidades: una función de WebAssembly cada una (las funciones y las piezas que no son su entrada)
    const unidades = [];
    for (const fn of lista) {
      if (excluir.has(fn.inicio)) continue;
      const ps = piezasDe.get(fn.inicio);
      if (!ps) unidades.push({ inicio: fn.inicio, fn, pieza: null });
      else for (const p of ps) unidades.push({ inicio: p.inicio, fn, pieza: p });
    }
    unidades.sort((a, b) => a.inicio - b.inicio);
    const indice = new Map();
    unidades.forEach((u, k) => { u.k = k; indice.set(u.inicio, mod.reservar([], ['i32'])); });
    const correr = enModulo ? -1 : mod.reservar(['i32'], ['i32']);
    // dirección -> casilla de la tabla: las propias y, en un módulo, las del DOL y los módulos de antes
    const propias = new Map(unidades.map((u) => [u.inicio, slotBase + u.k]));
    const slot = externas.length ? { get: (a) => { const v = propias.get(a); if (v !== undefined) return v; for (const t of externas) { const w = t.base.slot.get(a); if (w !== undefined) return w; } return undefined; } } : propias;
    // en un módulo, las funciones del DOL y de los otros módulos también se conocen (llamadas directas)
    const anVista = funcExterna ? Object.assign({}, an, { funciones: { get: (a) => an.funciones.get(a) || funcExterna(a), has: (a) => an.funciones.has(a) || !!funcExterna(a) },
      cuerpo: (a) => { if (an.funciones.has(a)) return an.cuerpo(a); for (const t of externas) if (t.base.an.funciones.has(a)) return t.base.an.cuerpo(a); return null; } }) : an;
    // enLinea: false para no poner hojas en línea; simples: false para no seguir los valores en precisión simple (pruebas)
    // tramos: false para mirar la dirección en cada acceso a memoria, como antes de la v0.95.3 (pruebas)
    // enSitio: false para llamar a las ayudas en lo que pasa pocas veces, como antes de la v0.138.0 (pruebas)
    // entre: false para guardar y dar por leídas todas las ranuras en cada llamada y vuelta, como antes de la v0.95.3 (pruebas)
    // pares: false para hacer las operaciones por pares mitad a mitad, como antes de la v0.144.0 (pruebas)
    const extra = { pares: opciones.pares !== false, entre: opciones.entre !== false, enLinea: opciones.enLinea !== false, simplesNo: opciones.simples === false, tramos: opciones.tramos !== false && opciones.mmio !== false && opciones.hw !== false, enSitio: opciones.enSitio !== false };
    const ctx = { ...extra, glob: globales(mod), maxBytes: opciones.maxBytes || MAX_BYTES, usos: new Map(), cuerpos: new Map(), dolphin: !!opciones.dolphin, porcion: !!opciones.dolphin && M.PORCION === 1, mmio: opciones.mmio !== false, modo, pausa: opciones.pausa || 'bucles', fmaRapida: opciones.fmaRapida !== false, gqrRapido: opciones.gqrRapido !== false, nanPpc: opciones.nanPpc !== false, imp: impCodigo, ayu, tipoFunc, colas, flujo, textoLo, textoLen, an: anVista, indice,
      // Llamadas de cola por la tabla: solo dentro de la misma instancia (a otra, cierran Safari, v0.81.7)
      colasTabla: colas && !enModulo,
      // Módulo (v0.81.19): las llamadas a funciones que no son suyas ni del DOL (las de otros módulos) buscan su
      // casilla en el mapa al llamar, como una llamada por puntero: su código no depende de qué otros módulos
      // estén puestos ni de en qué casilla (la caché de un módulo vale en cualquier orden de carga)
      // Con Dolphin, también desde el ejecutable (v0.113.0): lo que llama fuera de sus textos es código que carga el juego
      dinamicas: !!enModulo || !!opciones.dolphin,
      slot,
      estad: { funciones: unidades.length, estructuradas: 0, bucle: 0, bloques: 0, instrucciones: 0, noSoportadas: 0, piezas: nPiezas, sinTraducir: lista.length - unidades.length + nPiezas } };
    // Lo que devuelve la traducción además del código: las casillas de cada función en el mapa (las pone el
    // anfitrión, ponerEnMapa: [dirección, casilla]) y lo que usan las continuaciones y las reanudaciones
    const resultado = (bytes, t2) => ({ bytes, analisis: an, estad: ctx.estad, ms: { analisis: t1 - t0, generar: t2 - t1, total: t2 - t0 }, textoLo, textoLen, paginas,
      base: { ...extra, usos: new Map(), cuerpos: new Map(), dolphin: ctx.dolphin, porcion: ctx.porcion, mmio: ctx.mmio, nanPpc: ctx.nanPpc, modo, pausa: ctx.pausa, fmaRapida: ctx.fmaRapida, gqrRapido: ctx.gqrRapido, colas, flujo, textoLo, textoLen, an: anVista, slot, dinamicas: ctx.dinamicas },
      mapa: unidades.map((u) => [u.inicio, slotBase + u.k]), nTabla: slotBase + unidades.length, propias, reubicable });
    // Solo el análisis (v0.81.17): lo que sale de la caché ya tiene su código, y para sus continuaciones basta
    // con esto (generar el código no cambia el análisis: lo único que lo toca, partir, va antes). La mitad de tiempo
    if (opciones.soloAnalisis) return resultado(null, ahora());

    if (!enModulo) { ayudas(mod, ayu, impCodigo, ctx.mmio, imp); ayudasEstimacion(mod, ayu); }
    for (const u of unidades) {
      const f = u.pieza ? Object.assign({}, u.fn, { inicio: u.inicio, bloques: u.pieza.bloques, porDir: u.pieza.porDir, conservaLR: false, hojaCorta: false }) : an.materializar(u.fn);
      let { locales, codigo } = emitirFuncion(ctx, f);
      if (ctx.buf.n > ctx.maxBytes && ctx.enSitio) {   // si cabe entera con las llamadas, mejor que en trozos
        ctx.enSitio = false; ({ locales, codigo } = emitirFuncion(ctx, f)); ctx.enSitio = true;
      }
      if (ctx.buf.n > ctx.maxBytes && enTrozos(ctx, mod, f, indice.get(u.inicio))) { u.pieza = null; continue; }
      mod.definir(indice.get(u.inicio), comprimirLocales(locales), codigo);
      u.pieza = null;
    }
    if (!enModulo) {
      despachador(mod, correr, ctx);
      mod.tabla = { min: unidades.length + 1 };
      mod.exportar('correr', 0, correr);
      // para los módulos de después (continuaciones, código cargado más tarde): la tabla y las ayudas
      mod.exportar('tabla', 1, 0);
      mod.exportar('cvt', 0, ayu.cvt); mod.exportar('psqL', 0, ayu.psqL); mod.exportar('psqSt', 0, ayu.psqSt);
      mod.exportar('recip', 0, ayu.recip); mod.exportar('rsqrte', 0, ayu.rsqrte);
      if (hw) { mod.exportar('hwL', 0, ayu.hwL); mod.exportar('hwE', 0, ayu.hwE); }
      mod.exportar('arregla', 0, ayu.arregla); mod.exportar('vacia', 0, ayu.vacia);
      mod.datos.push({ offset: M.ESTADO + M.TABLAS, bytes: tablasEstimacion() });
    }
    mod.elementos.push({ offset: slotBase, global: globalBase, funcs: unidades.map((u) => indice.get(u.inicio)) });
    const bytes = mod.binario();
    return resultado(bytes, ahora());
  }

  // Pone las casillas en el mapa de dos niveles de una memoria de pruebas (sin Dolphin): las páginas
  // del mapa van detrás de M.MAPA, una tras otra. Con Dolphin, las páginas las reserva el núcleo
  // (gc_tr_pagina) y el anfitrión escribe las casillas.
  const paginasPrueba = new WeakMap();
  function ponerEnMapa(memoria, pares) {
    const dv = new DataView(memoria.buffer);
    let st = paginasPrueba.get(memoria);
    if (!st) { st = { sig: M.MAPA + MAPA_L1 }; paginasPrueba.set(memoria, st); }
    for (const [pc, casilla] of pares) {
      const off = ((pc >>> 0) - MAPA_BASE) >>> 0;
      if (off >= MAPA_TAM) continue;
      const e = M.MAPA + (off >>> 12) * 4;
      let p = dv.getUint32(e, true);
      if (!p) { p = st.sig; st.sig += 0x1080; new Uint8Array(memoria.buffer, p, 0x1080).fill(0); dv.setUint32(e, p, true); }
      dv.setUint32(p + (off & 0xFFC), casilla >>> 0, true);
    }
  }
  function leerMapa(memoria, pc) {
    const dv = new DataView(memoria.buffer);
    const off = ((pc >>> 0) - MAPA_BASE) >>> 0;
    if (off >= MAPA_TAM) return 0;
    const p = dv.getUint32(M.MAPA + (off >>> 12) * 4, true);
    return p ? dv.getUint32(p + (off & 0xFFC), true) : 0;
  }

  // ------------------------------------------------------------------ funciones en trozos (v0.107.0)
  // Safari no pasa a su compilador definitivo las funciones de más de 100.000 bytes, y las de la física de los coches
  // de F-Zero GX lo son: se quedaban para siempre en el provisional. Una función así va en varios trozos, cada uno una
  // función de WebAssembly; de uno a otro, una llamada de cola con los registros en la memoria. Lo que se sabe de cada
  // registro (flujo) es de la función entera: el resultado y las pausas son los mismos que sin cortar
  const MAX_BYTES = 95000;
  function enTrozos(ctx, mod, fn, idx) {
    const TROZO_BYTES = Math.round(ctx.maxBytes * 0.75), COLA_BYTES = Math.round(ctx.maxBytes / 16);
    if (!ctx.colas || !ctx.marcas) return false;
    const tam = new Map(); { const m = ctx.marcas; for (let i = 0; i < m.length; i += 2) tam.set(m[i], (tam.get(m[i]) || 0) + (i + 3 < m.length ? m[i + 3] : ctx.buf.n) - m[i + 1]); }
    const B = fn.bloques.slice().sort((x, y) => x.inicio - y.inicio), n = B.length;
    const pos = new Map(B.map((b, i) => [b.inicio, i]));
    const suc = B.map((b) => b.sucs.map((x) => pos.get(x >>> 0)).filter((j) => j !== undefined));
    const peso = B.map((b) => tam.get(b.inicio) || 0);
    // Las salidas (lo que restaura los registros y vuelve): lo que se alcanza desde ellas es poco. Van repetidas en cada trozo
    const cola = B.map((b, i) => { const v = new Set([i]), p = [i]; let s = 0; while (p.length) { const j = p.pop(); s += peso[j]; if (s > COLA_BYTES) return null; for (const k of suc[j]) { if (k === i) return null; if (!v.has(k)) { v.add(k); p.push(k); } } } return v; });
    for (let c = true; c;) { c = false; for (let i = 0; i < n; i++) if (cola[i]) for (const j of cola[i]) if (!cola[j]) { cola[i] = null; c = true; break; } }   // sin bucles dentro
    // Cada trozo, un bloque de entrada y lo que solo se alcanza pasando por él (sus dominados, menos los de otra entrada
    // más cercana): así nadie llega a la mitad de un trozo. Lo que cruza de uno a otro tiene que ir a una entrada
    const ent = pos.get(fn.inicio >>> 0), rpo = [], ord = new Int32Array(n).fill(-1);
    {
      const vis = new Uint8Array(n), p = [[ent, 0]]; vis[ent] = 1;
      while (p.length) { const x = p[p.length - 1]; if (x[1] < suc[x[0]].length) { const v = suc[x[0]][x[1]++]; if (!vis[v] && !cola[v]) { vis[v] = 1; p.push([v, 0]); } } else { rpo.push(x[0]); p.pop(); } }
      rpo.reverse(); rpo.forEach((b, i) => { ord[b] = i; });
    }
    if (cola[ent]) return false;
    const pred = B.map(() => []); for (const u of rpo) for (const v of suc[u]) if (!cola[v]) pred[v].push(u);
    const idom = new Int32Array(n).fill(-1); idom[ent] = ent;
    for (let c = true; c;) {
      c = false;
      for (const v of rpo) if (v !== ent) {
        let d = -1;
        for (let u of pred[v]) if (idom[u] >= 0) { if (d < 0) { d = u; continue; } while (u !== d) { while (ord[u] > ord[d]) u = idom[u]; while (ord[d] > ord[u]) d = idom[d]; } }
        if (d !== idom[v]) { idom[v] = d; c = true; }
      }
    }
    // Con un bucle de varias entradas no se corta: iría con otras cabeceras y haría las pausas en otros sitios
    const domina = (d, v) => { while (ord[v] > ord[d]) v = idom[v]; return v === d; };
    for (const u of rpo) for (const v of suc[u]) if (!cola[v] && ord[v] <= ord[u] && !domina(v, u)) return false;
    // Con las entradas E: el trozo de cada bloque y lo que pesa cada uno, después de añadir las entradas que falten
    const repartir = (E) => {
      const de = new Int32Array(n).fill(-1);
      for (let c = true; c;) {
        c = false;
        for (const v of rpo) de[v] = E.has(v) ? v : de[idom[v]];
        for (const u of rpo) for (const v of suc[u]) if (!cola[v] && de[u] !== de[v] && !E.has(v)) { E.add(v); c = true; }
      }
      const w = new Map(), con = new Map(); for (const v of rpo) w.set(de[v], (w.get(de[v]) || 0) + peso[v]);
      for (const u of rpo) for (const v of suc[u]) if (cola[v]) { const e = de[u]; let s = con.get(e); if (!s) con.set(e, s = new Set()); for (const x of cola[v]) if (!s.has(x)) { s.add(x); w.set(e, w.get(e) + peso[x]); } }
      return { E, de, w, max: Math.max(...w.values()) };
    };
    let R = repartir(new Set([ent]));
    while (R.max > TROZO_BYTES && R.E.size < 24) {
      let g = -1; for (const [e, w] of R.w) if (w === R.max) g = e;
      let mejor = null, nota = R.max + ctx.maxBytes / 24 * R.E.size;
      for (const v of rpo) if (R.de[v] === g && v !== g) { const q = repartir(new Set([...R.E, v])), x = Math.max(q.max, TROZO_BYTES * 0.7) + ctx.maxBytes / 24 * q.E.size; if (x < nota) { nota = x; mejor = q; } }
      if (!mejor) break;
      R = mejor;
    }
    ctx.estad.enormes = (ctx.estad.enormes || 0) + 1;
    if (R.E.size < 2) return false;
    const enLinea = llamadasEnLinea(ctx, fn), conFP = fn.usados.w1 !== 0 || fn.usados.w2 !== 0;
    let fp = conFP; for (const q of enLinea.values()) if (q.fp) fp = true;
    const F = flujoDatos(ctx, fn, enLinea, fp ? conFP : null);
    const todos = new Map(), trozos = [];
    for (const e of [ent, ...[...R.E].filter((x) => x !== ent).sort((x, y) => x - y)]) {
      const dentro = new Set([e]), p = [e];
      while (p.length) { const i = p.pop(); for (const j of suc[i]) if (!dentro.has(j) && (cola[j] || (R.de[j] === e && j !== e))) { dentro.add(j); p.push(j); } }
      const bs = [B[e], ...[...dentro].filter((i) => i !== e).sort((x, y) => x - y).map((i) => B[i])];
      // al que se vuelve desde otro trozo es la cabecera de un bucle: mira el tiempo, como todas
      trozos.push({ e: B[e].inicio, bs, vuelta: pred[e].some((u) => R.de[u] !== e && ord[u] >= ord[e]) });
      todos.set(B[e].inicio >>> 0, e !== ent ? mod.reservar([], ['i32']) : idx);
    }
    for (let t = 0; t < trozos.length; t++) {
      const { e, bs, vuelta } = trozos[t], usados = new Bits(), wPropio = new Bits();
      for (const b of bs) {
        for (const d of b.instrs) {
          const cl = claseFlujo(d);
          if (cl === 'llamada' || cl === 'condll' || cl === 'ctrll' || cl === 'retll') { usados.add(S.LR); wPropio.add(S.LR); if (cl === 'ctrll') usados.add(S.CTR); const q = enLinea.get(d.pc); if (q) { usados.unir(q.usados); wPropio.unir(q.wPropio); } continue; }
          if (cl || d.n === '?') continue;
          const u = usosDe(ctx, d); usados.unir(u.l); usados.unir(u.e); wPropio.unir(u.e);
        }
        const x = b.term;
        if (x.tipo === 'cond' || x.tipo === 'retcond' || x.tipo === 'ctrcond') { usados.unir(usosCondicion(ctx, x.d)); if (!(x.d.bo & 4)) wPropio.add(S.CTR); }
        if (x.tipo === 'ret' || x.tipo === 'retcond') usados.add(S.LR);
        if (x.tipo === 'ctr' || x.tipo === 'ctrcond') usados.add(S.CTR);
      }
      usados.unir(wPropio);
      const suyo = (v) => v && bs.map((b) => v[fn.porDir.get(b.inicio)]);
      const porDir = new Map(bs.map((b, i) => [b.inicio, i]));
      const flujo = { vivas: suyo(F.vivas), simples: suyo(F.simples), K: suyo(F.K), salidas: F.salidas, sucs: bs.map((b) => b.sucs.map((x) => porDir.get(x >>> 0)).filter((j) => j !== undefined)) };
      const f = Object.assign({}, fn, { inicio: e, bloques: bs, porDir, usados, wPropio, parte: { n: t, vuelta, flujo, enLinea, conFP, todos, vivas: (x) => F.vivas[fn.porDir.get(x >>> 0)] } });
      const { locales, codigo } = emitirFuncion(ctx, f);
      ctx.estad.trozos = (ctx.estad.trozos || 0) + 1;
      mod.definir(todos.get(e >>> 0), comprimirLocales(locales), codigo);
    }
    return true;
  }

  // Parte una función materializada en piezas de como mucho K instrucciones: los bloques largos se
  // cortan (con un salto a la parte siguiente), los bloques se reparten en orden de dirección y
  // cada bloque al que se llega desde otro trozo es la entrada de una pieza (con lo que alcanza
  // dentro de su trozo). Los saltos entre piezas son llamadas de cola. Devuelve las piezas (la de
  // la entrada de la función, primero) o null si duplicaría demasiado código.
  function partir(m, K, entradas) {
    const bloques = [];
    for (const b of m.bloques) {
      if (b.instrs.length <= K) { bloques.push(b); continue; }
      for (let i = 0; i < b.instrs.length; i += K) {
        const instrs = b.instrs.slice(i, i + K), ultimo = i + K >= b.instrs.length;
        const ini = (b.inicio + 4 * i) >>> 0, fin = (ini + 4 * instrs.length) >>> 0;
        if (ultimo) bloques.push({ inicio: ini, fin: b.fin, instrs, term: b.term, sucs: b.sucs, cuenta: instrs.length - (b.term.tipo === 'parar' ? 1 : 0) });
        else bloques.push({ inicio: ini, fin, instrs, term: { tipo: 'salto', destino: fin }, sucs: [fin], cuenta: instrs.length });
      }
    }
    const porAddr = new Map(bloques.map((b) => [b.inicio, b]));
    const orden = bloques.slice().sort((x, y) => x.inicio - y.inicio);
    const trozo = new Map();   // inicio -> número de trozo
    let t = 0, n = 0;
    for (const b of orden) { if (n + b.instrs.length > K && n > 0) { t++; n = 0; } trozo.set(b.inicio, t); n += b.instrs.length; }
    // entradas de pieza: la de la función y los bloques con un predecesor de otro trozo
    const ent = new Set([m.inicio]);
    for (const b of bloques) for (const x of b.sucs) if (trozo.has(x) && trozo.get(x) !== trozo.get(b.inicio)) ent.add(x);
    const piezas = [];
    let total = 0, original = 0;
    for (const b of bloques) original += b.instrs.length;
    for (const e of [...ent].sort((x, y) => (x === m.inicio ? -1 : y === m.inicio ? 1 : x - y))) {
      if (e !== m.inicio && entradas.has(e)) continue;   // ya es la entrada de otra función o pieza: se salta a ella
      const tr = trozo.get(e), vis = new Set([e]), pila = [e], bs = [];
      while (pila.length) {
        const a = pila.pop(), b = porAddr.get(a); bs.push(b); total += b.instrs.length;
        for (const x of b.sucs) if (!vis.has(x) && trozo.get(x) === tr && !(ent.has(x) && x !== e)) { vis.add(x); pila.push(x); }
      }
      bs.sort((x, y) => (x.inicio === e ? -1 : y.inicio === e ? 1 : x.inicio - y.inicio));
      piezas.push({ inicio: e, bloques: bs, porDir: new Map(bs.map((b, i) => [b.inicio, i])) });
      if (total > 2 * original) return null;
    }
    for (const p of piezas) entradas.add(p.inicio);
    return piezas;
  }

  // Un módulo reubicable ya puesto en la tabla desde la casilla `base` (v0.81.14): sus casillas pasan a ser las
  // de verdad (las usan las continuaciones y los módulos que lo llaman). Una sola vez.
  function reubicar(tr, base) {
    if (!tr.reubicable || tr.reubicado !== undefined) return;
    for (const [a, k] of tr.propias) tr.propias.set(a, k + base);
    tr.nTabla += base;
    tr.reubicado = base;
  }

  // Continuación: la parte de una función traducida que empieza en el bloque A (una dirección de
  // vuelta de una llamada o una cabecera de bucle), en un módulo aparte que comparte la memoria y
  // la tabla. Sirve para seguir después de una pausa (los marcos de quien llamaba se deshicieron).
  // Devuelve { bytes, inicio } o null si A no es el inicio de un bloque de ninguna función.
  function continuacion(tr, A) {
    A >>>= 0;
    const an = tr.base.an;
    const hit = an.funcionDe(A);
    if (!hit) return null;
    const { fn: F, bloque: bA } = hit;
    if (F.inicio === A) return null;
    const t0 = ahora();
    // el bloque que contiene A, recortado para empezar en A
    let primero = bA;
    if (bA.inicio !== A) {
      const k = (A - bA.inicio) >>> 2;
      const instrs = bA.instrs.slice(k);
      primero = { inicio: A, fin: bA.fin, instrs, term: bA.term, sucs: bA.sucs,
        cuenta: instrs.length - (bA.term.tipo === 'parar' ? 1 : 0) };
    }
    const vis = new Set([A]), bloques = [primero], pila = [...primero.sucs];
    let tam = primero.instrs.length;
    while (pila.length) {
      const a = pila.pop() >>> 0;
      if (vis.has(a)) continue;
      const i = F.porDir.get(a);
      if (i === undefined) continue;
      vis.add(a); bloques.push(F.bloques[i]); tam += F.bloques[i].instrs.length;
      if (tam > (tr.base.maxContinuacion || 30000)) return null;   // demasiado grande: mejor el intérprete (con 4000, las funciones de más de 2000 instrucciones con un bucle no tenían continuación)
      for (const x of F.bloques[i].sucs) pila.push(x);
    }
    bloques.sort((x, y) => (x === primero ? -1 : y === primero ? 1 : x.inicio - y.inicio));
    const pf = { inicio: A, bloques, porDir: new Map(bloques.map((b, i) => [b.inicio, i])),
      usados: F.usados, wPropio: F.wPropio, rPropio: F.rPropio, VV: F.VV, fprf: F.fprf, conservaLR: false, hojaCorta: false };
    const mod = new Modulo();
    mod.importarMemoria('env', 'mem', tr.paginas, undefined, !!M.COMPARTIDA);
    mod.importarTabla('env', 'tabla', tr.nTabla);
    const { imp, ayu } = importsAparte(mod);
    const tipoFunc = mod.tipo([], ['i32']);
    const idx = mod.reservar([], ['i32']);
    // Sin llamadas de cola (v0.81.7): desde una continuación, todo destino está en otro módulo y se
    // llega por la tabla compartida. Un return_call_indirect a la función de otra instancia cierra
    // Safari en el iPhone (también le pasó a la PS2 con la tabla común de los lotes, v0.67.0); con
    // call_indirect y return, la continuación deja un marco más mientras dura la llamada.
    const ctx = Object.assign({}, tr.base, { glob: globales(mod), colas: false, colasTabla: false, imp, ayu, tipoFunc, indice: new Map(),
      estad: { funciones: 1, estructuradas: 0, bucle: 0, bloques: 0, instrucciones: 0, noSoportadas: 0 } });
    const { locales, codigo } = emitirFuncion(ctx, pf);
    mod.definir(idx, comprimirLocales(locales), codigo);
    mod.exportar('f', 0, idx);
    return { bytes: mod.binario(), inicio: A, de: F.inicio, bloques: bloques.length, ms: ahora() - t0 };
  }

  // Reanudación (v0.81.13): la función entera, con una entrada en cada bloque, en un módulo aparte.
  // Los bloques se cortan detrás de cada llamada (la vuelta) y en A. Cada entrada es una función
  // pequeña sin parámetros que llama a la de la función con el número de bloque y su dirección; así
  // la primera pausa a mitad de F la traduce una vez y las siguientes, en otros puntos, ya la
  // encuentran en el mapa (antes, una continuación por punto: unas 4 por función en la carrera de
  // F-Zero GX, con el juego parado mientras se generaban). Devuelve null si F ya tiene la suya (A no
  // es una de sus entradas: continuación de siempre), si A es su inicio o si es demasiado grande.
  function reanudacion(tr, A) {
    A >>>= 0;
    const hit = tr.base.an.funcionDe(A);
    if (!hit) return null;
    const F = hit.fn;
    if (F.inicio === A) return null;
    const hechas = tr.reanudadas || (tr.reanudadas = new Set());
    if (hechas.has(F.inicio)) return null;
    const r = lote(tr, [[F, [A]]]);
    if (!r) return null;
    return { bytes: r.bytes, inicio: A, de: F.inicio, entradas: r.entradas, bloques: r.bloques, ms: r.ms };
  }

  // Reanudaciones por lotes (v0.81.17): las de varias funciones en un solo módulo. `puntos` son direcciones de
  // cualquier sitio de sus funciones (las pausas de la vez anterior): cada función va una vez, con una entrada
  // también en esos puntos. Se saltan las que ya tienen la suya. null si no queda ninguna.
  function reanudaciones(tr, puntos) {
    const an = tr.base.an;
    const hechas = tr.reanudadas || (tr.reanudadas = new Set());
    const porFuncion = new Map();
    for (const p of puntos) {
      const A = p >>> 0;
      const hit = an.funcionDe(A);
      if (!hit || hechas.has(hit.fn.inicio)) continue;
      let e = porFuncion.get(hit.fn.inicio);
      if (!e) porFuncion.set(hit.fn.inicio, (e = [hit.fn, []]));
      if (A !== hit.fn.inicio) e[1].push(A);
    }
    return lote(tr, [...porFuncion.values()]);
  }

  // Los bloques de la reanudación de F: cortados detrás de cada llamada (la vuelta) y en los puntos pedidos.
  // null si F es demasiado grande o ninguno de los puntos queda al principio de un bloque
  function bloquesReanudacion(tr, F, puntos) {
    const cortes = new Set(puntos);
    let tam = 0;
    for (const b of F.bloques) {
      tam += b.instrs.length;
      for (let i = 0; i < b.instrs.length - 1; i++) {
        const cl = claseFlujo(b.instrs[i]);
        if (cl === 'llamada' || cl === 'condll' || cl === 'ctrll' || cl === 'retll') cortes.add((b.instrs[i].pc + 4) >>> 0);
      }
    }
    if (tam > (tr.base.maxContinuacion || 30000)) return null;
    const bloques = [];
    for (const b of F.bloques) {
      let ini = 0;
      for (let i = 1; i < b.instrs.length; i++) {
        const pc = (b.inicio + 4 * i) >>> 0;
        if (!cortes.has(pc)) continue;
        const instrs = b.instrs.slice(ini, i);
        bloques.push({ inicio: (b.inicio + 4 * ini) >>> 0, fin: pc, instrs, term: { tipo: 'salto', destino: pc }, sucs: [pc], cuenta: instrs.length });
        ini = i;
      }
      if (ini === 0) { bloques.push(b); continue; }
      const instrs = b.instrs.slice(ini);
      bloques.push({ inicio: (b.inicio + 4 * ini) >>> 0, fin: b.fin, instrs, term: b.term, sucs: b.sucs,
        cuenta: instrs.length - (b.term.tipo === 'parar' ? 1 : 0) });
    }
    bloques.sort((x, y) => x.inicio - y.inicio);
    if (puntos.length && !puntos.some((A) => bloques.some((b) => b.inicio === A))) return null;
    return bloques;
  }

  // Un módulo con las reanudaciones de [[F, puntos], ...]: cada función con todas sus entradas (una función
  // pequeña sin parámetros por bloque que llama a la de F con el número de bloque y su dirección), exportadas
  // como e0, e1... en el orden de `entradas`
  function lote(tr, lista) {
    const t0 = ahora();
    const hechas = tr.reanudadas || (tr.reanudadas = new Set());
    const mod = new Modulo();
    mod.importarMemoria('env', 'mem', tr.paginas, undefined, !!M.COMPARTIDA);
    mod.importarTabla('env', 'tabla', tr.nTabla);
    const { imp, ayu } = importsAparte(mod);
    const tipoFunc = mod.tipo([], ['i32']);
    const entradas = [];
    const cw = new Codigo(16);
    let nBloques = 0, funciones = 0;
    for (const [F, puntos] of lista) {
      if (hechas.has(F.inicio)) continue;
      const bloques = bloquesReanudacion(tr, F, puntos);
      if (!bloques) continue;
      hechas.add(F.inicio);
      funciones++;
      nBloques += bloques.length;
      const pf = { inicio: F.inicio, bloques, porDir: new Map(bloques.map((b, i) => [b.inicio, i])), entradas: true,
        usados: F.usados, wPropio: F.wPropio, rPropio: F.rPropio, VV: F.VV, fprf: F.fprf, conservaLR: false, hojaCorta: false };
      const idx = mod.reservar(['i32', 'i32'], ['i32']);
      const ctx = Object.assign({}, tr.base, { glob: globales(mod), colas: false, colasTabla: false, imp, ayu, tipoFunc, indice: new Map(),
        estad: { funciones: 1, estructuradas: 0, bucle: 0, bloques: 0, instrucciones: 0, noSoportadas: 0 } });
      const { locales, codigo } = emitirFuncion(ctx, pf);
      mod.definir(idx, comprimirLocales(locales), codigo);
      // una entrada por bloque, menos el inicio de F (ese es de la traducción principal)
      bloques.forEach((b, k) => {
        if (b.inicio === F.inicio) return;
        const w = mod.reservar([], ['i32']);
        cw.empezar(); cw.i32(k); cw.i32(b.inicio | 0); cw.llamar(idx); cw.fin();
        mod.definir(w, [], trozo(cw.b.slice(0, cw.n)));
        mod.exportar('e' + entradas.length, 0, w);
        entradas.push(b.inicio);
      });
    }
    if (!funciones) return null;
    return { bytes: mod.binario(), entradas, bloques: nBloques, funciones, ms: ahora() - t0 };
  }

  // Las importaciones de un módulo aparte (continuaciones y reanudaciones)
  function importsAparte(mod) {
    const imp = {
      fmaD: mod.importarFunc('env', 'fmaD', ['f64', 'f64', 'f64'], ['f64']),
      fmaS: mod.importarFunc('env', 'fmaS', ['f64', 'f64', 'f64'], ['f64']),
      tiempo: mod.importarFunc('env', 'tiempo', ['i32'], ['i32']),
      mmioL: mod.importarFunc('env', 'mmioL', ['i32', 'i32'], ['i32']),
      mmioE: mod.importarFunc('env', 'mmioE', ['i32', 'i32', 'i32'], []),
    };
    const ayu = {
      cvt: mod.importarFunc('env', 'cvt', ['i64', 'i32'], ['i32']),
      psqL: mod.importarFunc('env', 'psqL', ['i32', 'i32', 'i32'], ['f64', 'f64']),
      psqSt: mod.importarFunc('env', 'psqSt', ['i32', 'i32', 'i32', 'f64', 'f64'], []),
      recip: mod.importarFunc('env', 'recip', ['f64'], ['f64']),
      rsqrte: mod.importarFunc('env', 'rsqrte', ['f64'], ['f64']),
      arregla: mod.importarFunc('env', 'arregla', ['i32', 'i32'], ['i32']),
      vacia: mod.importarFunc('env', 'vacia', [], []),
    };
    return { imp, ayu };
  }

  function trozo(b, pistas) { return { n: b.length, vista: () => b, pistas }; }

  function ahora() { return (typeof performance !== 'undefined') ? performance.now() : Date.now(); }

  function comprimirLocales(tipos) {
    const out = [];
    for (const t of tipos) { if (out.length && out[out.length - 1][1] === t) out[out.length - 1][0]++; else out.push([1, t]); }
    return out;
  }

  // ------------------------------------------------------------------ una función
  function emitirFuncion(ctx, fn) {
    // un búfer de trabajo para todas las funciones; cada una se queda con una copia justa
    const c = (ctx.buf || (ctx.buf = new Codigo(1 << 16))).empezar();
    const em = new Emisor(ctx, c);
    em.fprf = !!fn.fprf;
    let nInstr = 0; for (const b of fn.bloques) nInstr += b.instrs.length;
    c.conBase(M.ESTADO, ctx.glob.estado, (t) => em.nuevoLocal(t));
    if (nInstr >= MIN_FIJAS) c.conFijas(ctx.fijas32 || (ctx.fijas32 = new Set([M.RAM | 0, M.RAM_MASK | 0, 0x80000000 | 0, LIMITE_CORTO, LIMITE_LARGO, MASCARA_RAM, 0x00FF00FF, 0xFF00FFFF | 0, 0x7F800000])), FIJAS64, (t) => em.nuevoLocal(t));
    // Reanudación: parámetros 0 (el bloque de entrada) y 1 (su dirección)
    if (fn.entradas) em.nParams = 2;
    const pcEntrada = () => { if (fn.entradas) c.get(1); else c.i32(fn.inicio | 0); };
    // Las hojas pequeñas a las que llama van en línea: sus registros son también de esta función
    const parte = fn.parte || null, enLinea = parte ? parte.enLinea : llamadasEnLinea(ctx, fn);
    const conFP = parte ? parte.conFP : fn.usados.w1 !== 0 || fn.usados.w2 !== 0;
    const bUsados = fn.usados.copia(), bEscritos = fn.wPropio.copia();
    if (!parte) for (const q of enLinea.values()) { bUsados.unir(q.usados); bEscritos.unir(q.wPropio); }
    ctx.estad.enLinea = (ctx.estad.enLinea || 0) + enLinea.size;
    const usados = [...bUsados], wPropio = [...bEscritos];
    const flujo = parte ? parte.flujo : flujoDatos(ctx, fn, enLinea, bUsados.w1 !== 0 || bUsados.w2 !== 0 ? conFP : null);
    // las vivas a la entrada: lo que se escribe antes de leerlo no se carga
    const vivasEntrada = new Bits();
    if (fn.entradas) for (const v of flujo.vivas) vivasEntrada.unir(v); else vivasEntrada.poner(flujo.vivas[0]);
    if (ctx.modo === 'locales') for (const s of usados) em.loc[s] = em.nuevoLocal(tipoRanura(s));
    const L = em.nuevoLocal('i32'), dc = em.nuevoLocal('i32'), tr = em.nuevoLocal('i32');
    em.dc = dc;   // mftb (generador, tiempoBase)
    // Fin de la porción de tiempo en la entrada (ver más abajo), antes de cargar los registros: así ninguno está vivo
    // mientras Dolphin atiende lo suyo y Safari no los saca de los registros del procesador (v0.130.0)
    const miraEntrada = parte !== null && parte.n > 0 ? parte.vuelta : !(ctx.pausa === 'bucles' && fn.hojaCorta);
    c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.DC); c.set(dc);
    if (ctx.porcion && ctx.pausa !== 'no' && miraEntrada) porcion(c, ctx, dc, 0, null, pcEntrada, null);
    // prólogo
    for (const s of usados) if (vivasEntrada.has(s)) em.cargarRanura(s);
    if (fn.entradas) { c.get(0); c.set(L); }
    // Con Dolphin, una función con coma flotante y MSR[FP] a 0 la empieza Dolphin, que lanza la
    // excepción de FPU no disponible (el sistema guarda y cambia la FPU de cada hilo así). Se mira en la entrada si su
    // primer bloque ya la usa; si no, en cada bloque que la usa y al que se puede llegar sin haberla mirado (v0.124.0).
    // Burnout espera al disco llamando a una función que solo la usa en otra rama: hasta entonces la hacía entera el
    // intérprete, unas 40.000 veces por campo.
    const sigue = parte !== null && parte.n > 0;   // un trozo que no es el primero: lo de la entrada ya está mirado
    const miraFP = ctx.dolphin && conFP && !parte ? bloquesQueMiranFP(ctx, fn, enLinea, flujo.sucs) : null;
    let fpu = -1;   // en una reanudación, que entra por cualquier bloque, MSR[FP] se lee una vez
    if (miraFP && fn.entradas) { fpu = em.nuevoLocal('i32'); c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.MSR); c.i32(0x2000); c.op(O.i32_and); c.set(fpu); }
    if (ctx.dolphin && conFP && !sigue && !miraFP) {
      c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.MSR); c.i32(0x2000); c.op(O.i32_and); c.op(O.i32_eqz); c.raro().si();
      c.i32(M.ESTADO | 0); c.i32(2); c.mem(O.i32_store, 2, M.ERR); c.i32(M.ESTADO | 0); pcEntrada(); c.mem(O.i32_store, 2, M.PC);
      pcEntrada(); c.op(O.return);
      c.fin();
    }
    // Pausa en la entrada (y en las cabeceras de bucle con 'bucles'), también en las hojas: quien
    // llama a una hoja comprueba la vuelta en cuanto la pausa está activada.
    const pausa = ctx.pausa !== 'no';
    // ctx.pausa: 'bucles' (entradas y cabeceras de bucle), 'entradas' o 'no'
    // En las cabeceras de bucle, la pausa salta a una única salida al final de la función (una
    // copia del guardado por función, no una por bucle: con una por bucle JSC iba un 30 % más lento).
    // En las cabeceras de bucle ('bucles'), la pausa guarda solo las ranuras vivas a la entrada del
    // bucle y sale allí mismo. Guardar todas (una salida común) alargaba la vida de las ranuras que
    // el bucle no usa: más registros ocupados en el bucle y, en JSC, un 35 % más lento.
    const pausaBucles = ctx.pausa === 'bucles';
    // Las ranuras vivas a la entrada de un bloque, otra vez de la memoria
    const recargarVivas = (pc) => { const l = new Set(em.limpio), v = flujo.vivas[fn.porDir.get(pc >>> 0)]; for (const s of usados) if (v.has(s)) em.cargarRanura(s); em.limpio = l; };
    const comprobar = (pc) => {
      em.limpio.clear(); em.pendiente.clear();
      if (ctx.porcion) {
        if (pausaBucles) porcion(c, ctx, dc, 0, () => { const v = flujo.vivas[fn.porDir.get(pc >>> 0)]; for (const s of wPropio) if (v.has(s)) em.guardarRanura(s); }, () => c.i32(pc | 0), () => recargarVivas(pc));
        return;
      }
      comprobarTiempo(c, ctx, dc, pausaBucles && (() => {
        const v = flujo.vivas[fn.porDir.get(pc >>> 0)];
        for (const s of wPropio) if (v.has(s)) em.guardarRanura(s);
        c.i32(M.ESTADO | 0); c.i32(4); c.mem(O.i32_store, 2, M.ERR);
        c.i32(M.ESTADO | 0); c.i32(pc | 0); c.mem(O.i32_store, 2, M.PC);
        c.i32(pc | 0); c.op(O.return);
      }));
    };
    // En la entrada, los locales acaban de salir de la memoria: no hay nada que guardar.
    // Con 'bucles', una hoja corta (sin bucles ni llamadas) no comprueba nada: termina en pocas
    // instrucciones y la pausa o el tiempo los atiende la siguiente comprobación de quien la llamó
    // (su cabecera de bucle, la entrada de otra función o la vuelta al despachador).
    if (miraEntrada && !ctx.porcion) comprobarTiempo(c, ctx, dc, pausa && (() => {
      c.i32(M.ESTADO | 0); c.i32(4); c.mem(O.i32_store, 2, M.ERR); c.i32(M.ESTADO | 0); pcEntrada(); c.mem(O.i32_store, 2, M.PC);
      pcEntrada(); c.op(O.return); }));

    const etiquetas = [];   // pila de etiquetas: objetos (o null para bloques internos)
    const prof = (et) => { const i = etiquetas.lastIndexOf(et); if (i < 0) throw new Error('etiqueta'); return etiquetas.length - 1 - i; };
    const abrir = (tipo, et) => { if (tipo === 'loop') c.bucle(); else if (tipo === 'if') c.si(); else c.bloque(); etiquetas.push(et || {}); };
    const cerrar = () => { c.fin(); etiquetas.pop(); };

    // Guarda en la memoria las ranuras escritas que hacen falta al salir (v: las vivas allí; sin v, todas) y el contador
    const guardarPropios = (v) => { em.dcAlDia(); const q = em.aplaza; if (q && q.hecha && (!v || v.has(q.s))) em.materializarCr(); for (const s of wPropio) if (!v || v.has(s)) em.guardarRanura(s); c.i32(M.ESTADO | 0); c.get(dc); c.mem(O.i32_store, 2, M.DC); };
    const salir = (empujaPc, v) => { guardarPropios(v); empujaPc(); c.op(O.return); };
    const salirError = (pc, codigo) => {
      guardarPropios();
      c.i32(M.ESTADO | 0); c.i32(codigo); c.mem(O.i32_store, 2, M.ERR);
      c.i32(M.ESTADO | 0); c.i32(pc | 0); c.mem(O.i32_store, 2, M.PC);
      c.i32(pc | 0); c.op(O.return);
    };
    // Ir a una dirección que no es de esta función: llamada de cola o vuelta al despachador.
    const irFuera = (dest) => {
      if (parte && parte.todos.has(dest >>> 0)) { guardarPropios(parte.vivas(dest)); c.llamarCola(parte.todos.get(dest >>> 0)); return; }
      const idx = ctx.indice.get(dest >>> 0);
      const slot = idx === undefined ? ctx.slot.get(dest >>> 0) : undefined;
      guardarPropios(vivasFuera(ctx, fn, dest, new Bits()));
      if (idx !== undefined) { if (ctx.colas) c.llamarCola(idx); else { c.llamar(idx); c.op(O.return); } }
      else if (slot !== undefined) { c.i32(slot); if (ctx.colasTabla) c.llamarIndCola(ctx.tipoFunc); else { c.llamarInd(ctx.tipoFunc); c.op(O.return); } }
      else { c.i32(dest | 0); c.op(O.return); }
    };

    // --- llamadas
    // Tras una llamada: las ranuras que puede cambiar quedan pendientes de cargar (se cargan antes
    // de la siguiente instrucción que no sea otra llamada; entre llamadas seguidas no hace falta).
    const recargar = (sets) => {
      for (const s of usados) if ((sets === null || sets.has(s)) && em.loc[s] >= 0) { em.pendiente.add(s); em.limpio.delete(s); }
      c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.DC); c.set(dc);
    };
    // Al salir a mitad de bloque, las instrucciones que quedan (ya descontadas) se devuelven al
    // contador: las hará otro (el despachador, el intérprete).
    const devolver = (k) => { if (k > 0) { c.get(dc); c.i32(k); c.op(O.i32_add); c.set(dc); } };
    // desp: las ranuras vivas después de la llamada
    const comprobarVuelta = (ret, resto, desp) => {
      c.tee(tr); c.i32(ret | 0); c.op(O.i32_ne); c.raro().si(); devolver(resto); guardarPropios(desp); c.get(tr); c.op(O.return); c.fin();
    };
    const llamadaDirecta = (dest, ret, resto, desp) => {
      const idx = ctx.indice.get(dest >>> 0);
      const g = ctx.an.funciones.get(dest >>> 0);
      const slot = idx === undefined ? ctx.slot.get(dest >>> 0) : undefined;   // otro módulo: por la tabla
      if (idx === undefined && slot === undefined && ctx.dinamicas) { llamadaPorMapa(() => c.i32(dest | 0), ret, resto, desp); return; }
      if ((idx === undefined && slot === undefined) || !g) { devolver(resto); salir(() => c.i32(dest | 0)); return; }
      // en la memoria, lo que la función puede leer o cambiar, si a partir de aquí alguien lo va a leer
      const antes = desp.copia(); antesLlamada(ctx, g, antes);
      for (const s of wPropio) if (ctx.entre ? g.LE.has(s) || (g.wT.has(s) && antes.has(s)) : g.rT.has(s) || g.wT.has(s)) em.guardarRanura(s, true);
      c.i32(M.ESTADO | 0); c.get(dc); c.mem(O.i32_store, 2, M.DC);
      if (idx !== undefined) c.llamar(idx); else { c.i32(slot); c.llamarInd(ctx.tipoFunc); }
      // Una hoja que conserva LR solo vuelve a otro sitio si se ha pausado; una hoja corta con
      // 'bucles' no se pausa nunca (no comprueba nada).
      const sinComprobar = g.conservaLR && (ctx.pausa === 'no' || (ctx.pausa === 'bucles' && g.hojaCorta));
      if (sinComprobar) c.op(O.drop);
      recargar(g.wT);
      if (!sinComprobar) comprobarVuelta(ret, resto, desp);
    };
    // Llamada por el mapa: el destino lo pone ponerDest (un local o una constante); sin traducir, vuelve con él.
    // Sin saber qué toca la función llamada: se guarda todo y se vuelve a cargar todo
    function llamadaPorMapa(ponerDest, ret, resto, desp) {
      const antes = desp.copia(); antesLlamada(ctx, null, antes);
      for (const s of wPropio) if (antes.has(s)) em.guardarRanura(s, true);
      c.i32(M.ESTADO | 0); c.get(dc); c.mem(O.i32_store, 2, M.DC);
      const tidx = em.t('i32'), tpag = em.t('i32');
      buscarMapa(c, ponerDest, tidx, tpag);
      c.tee(tidx); c.op(O.i32_eqz); c.raro().si(); devolver(resto); guardarPropios(antes); ponerDest(); c.op(O.return); c.fin();   // destino sin traducir
      c.get(tidx); c.llamarInd(ctx.tipoFunc);
      recargar(null);
      comprobarVuelta(ret, resto, desp);
    }
    // Llamada indirecta: el destino está en el local tdest.
    const llamadaIndirecta = (tdest, ret, resto, desp) => llamadaPorMapa(() => c.get(tdest), ret, resto, desp);

    // --- código de un bloque (sin el terminal)
    // Una instrucción que no es de salto: carga antes lo pendiente que lee y apunta los FPR en simple
    const instruccion = (d) => {
      const u = usosDe(ctx, d);
      em.cargarPendientesDe(u.l);
      if (em.par !== null) {
        if (em.enPares(d)) { simplesTras(d, em.simples, u.e); return true; }
        em.alDia(em.guardaPar(d) ? NADA : u.l, u.e);
      }
      const bien = em.instr(d);
      if (em.par !== null && IGUALES.has(d.n)) em.gemelos.add(d.rd);
      if (em.simples && (u.e.w1 | u.e.w2)) simplesTras(d, em.simples, u.e);
      // Escribir WPAR cuesta dos ciclos, como en Dolphin
      if (d.n === 'mtspr' && d.spr === 921 && ctx.dolphin && M.INTERRUP) { em.dcAlDia(); descontar(1); if (em.dcFuera) em.ponDc(); }
      return bien;
    };
    // Un tramo: instrucciones seguidas sin saltos ni salidas (y lo que ponen las hojas en línea: LR y su cuenta de
    // ciclos). Cada base de sus accesos a memoria se comprueba una vez, entera; si alguna no está en la RAM ni en la
    // caché bloqueada, sigue por una copia lenta de lo que queda, que mira cada dirección (v0.95.3)
    const pieza = (x, plan) => {
      em.liberarTemporales();
      if (x.d === undefined) { em.W(S.LR, () => c.i32(x.lr)); if (x.cuenta) { em.dcAlDia(); descontar(x.cuenta); if (em.dcFuera) em.ponDc(); } return; }
      em.plan = plan; instruccion(x.d); em.plan = null;
    };
    const foto = () => ({ l: new Set(em.limpio), p: new Set(em.pendiente), s: em.simples ? em.simples.copia() : null, par: em.par !== null ? new Map(em.par) : null, viejos: new Set(em.viejos), gemelos: new Set(em.gemelos) });
    const volverA = (f) => { em.limpio = new Set(f.l); em.pendiente = new Set(f.p); em.simples = f.s ? f.s.copia() : null; em.par = f.par !== null ? new Map(f.par) : null; em.viejos = new Set(f.viejos); em.gemelos = new Set(f.gemelos); };
    // Las operaciones por pares de un tramo, las dos mitades de una vez; al acabar, los dobles al día
    const conPares = ctx.pares && ctx.modo === 'locales' && !em.fprf && ctx.nanPpc !== false;
    const cerrarPares = () => { if (em.par !== null) { em.alDia(null, null); em.par = null; em.viejos.clear(); em.gemelos.clear(); } };
    const tramo = (xs, K) => {
      const n = xs.length;
      const P = ctx.tramos ? planTramo(ctx, xs, K) : null;
      if (conPares && em.simples && xs.some((x) => x.d !== undefined && x.d.n.startsWith('ps'))) em.par = new Map();
      if (!P) { for (const x of xs) pieza(x, null); em.liberarTemporales(); cerrarPares(); return; }
      const { planes } = P;
      // los puntos con algo que comprobar tienen su entrada a la copia lenta; los de bases que se suponen en la RAM, no
      const puntos = P.puntos.filter((p) => p.mira), libres = P.puntos.filter((p) => !p.mira);
      let kl = 0;
      const prepararLibres = (i) => { if (kl < libres.length && libres[kl].i === i) { em.cargarPendientesDe(libres[kl].bases); comprobarBases(libres[kl], null); kl++; } };
      const rapida = (i) => {
        const p = planes[i];
        if (p && p.saltar) return;
        // la tubería abierta se cierra antes de cualquier otro acceso que haga Dolphin
        if (em.tuboN >= 0 && (p ? em.tuboN + p.tam > 480 || (p.modo === CONSTANTE && !esTubo(p.ea) && anfitrion(p.ea, p.tam) < 0) : xs[i].d !== undefined && ACCESOS[xs[i].d.n] !== undefined)) em.cerrarTubo();
        if (p && p.cuatro) {
          em.liberarTemporales(); if (p.guardar) { const l = new Bits(); for (const r of p.cuatro) l.add(r); em.cargarPendientesDe(l); }
          em.plan = p; em.cuatro(p.guardar, p.cuatro, 0); em.plan = null; return;
        }
        pieza(xs[i], p);
      };
      em.sinCrudos();
      if (!puntos.length) { for (let i = 0; i < n; i++) { prepararLibres(i); rapida(i); } em.cerrarTubo(); em.sinCrudos(); em.liberarTemporales(); cerrarPares(); return; }
      ctx.estad.tramos = (ctx.estad.tramos || 0) + 1; ctx.estad.puntos = (ctx.estad.puntos || 0) + puntos.length;
      const FIN = {}, Le = puntos.map(() => ({})), fotos = [];
      abrir('block', FIN);
      for (let k = puntos.length - 1; k >= 0; k--) abrir('block', Le[k]);
      for (let i = 0, k = 0; i < n; i++) {
        if (k < puntos.length && puntos[k].i === i) {
          em.cerrarTubo();
          em.cargarPendientesDe(puntos[k].bases);
          fotos.push(foto());
          const et = Le[k];
          comprobarBases(puntos[k], () => c.raro().brIf(prof(et)));
          k++;
        }
        prepararLibres(i);
        rapida(i);
      }
      em.cerrarTubo(); em.sinCrudos(); em.liberarTemporales(); cerrarPares();
      const fin = foto();
      c.br(prof(FIN));
      for (let k = 0; k < puntos.length; k++) {
        cerrar();
        volverA(fotos[k]);
        em.sinCrudos();   // aquí se puede llegar sin pasar por la parte lenta anterior: sus palabras sin girar no valen (v0.106.0)
        em.liberarTemporales(); cerrarPares();   // la copia lenta, mitad a mitad
        em.ponDc(); em.dcFuera = true;
        const hasta = k + 1 < puntos.length ? puntos[k + 1].i : n;
        for (let i = puntos[k].i; i < hasta; i++) {
          const p = planes[i];
          if (em.tuboN >= 0 && p) em.cerrarTubo();
          pieza(xs[i], !p ? null : p.modo === CONSTANTE && !p.psq ? p : PLAN_LENTO);
        }
        em.cerrarTubo();
        em.dcFuera = false; em.sacaDc();
        if (k + 1 < puntos.length) { em.cargarPendientesDe(puntos[k + 1].bases); if (fotos[k + 1].par !== null) em.rehacerPares(fotos[k + 1]); }
      }
      cerrar();
      volverA(fin);
    };
    // Las direcciones de los grupos que empiezan en un punto y su comprobación, juntas en un solo salto
    const comprobarBases = (p, aLento) => {
      const base = (g) => {
        em.R(g.reg); if (g.reg2 >= 0) { em.R(g.reg2); c.op(O.i32_add); }
      };
      let n = 0, mascaras = 0; const largas = [];
      const o = () => { if (n++) c.op(O.i32_or); };
      const conMascara = (g) => M.ANCHA === 1 && g.hi - g.lo <= 0x10000;
      for (const g of p.grupos) {
        g.local = em.tp('i32');
        const dif = g.lo - g.off;
        if (g.sinMirar) { base(g); if (dif) { c.i32(dif); c.op(O.i32_add); } c.i32(M.RAM_MASK); c.op(O.i32_and); c.set(g.local); continue; }
        base(g); if (dif) { c.i32(dif); c.op(O.i32_add); }
        c.i32(0x80000000 | 0); c.op(O.i32_xor); c.tee(g.local);
        // Con la RAM en 32 MB justos, todas las direcciones se miran juntas con una máscara (v0.144.0)
        if (conMascara(g)) { if (mascaras++) c.op(O.i32_or); continue; }
        largas.push(g); c.op(O.drop);
      }
      if (mascaras) { c.i32(MASCARA_RAM); c.op(O.i32_and); n++; }
      for (const g of largas) {
        c.get(g.local); c.i32(g.hi - g.lo <= 0x10000 ? LIMITE_CORTO : LIMITE_LARGO); c.op(O.i32_gt_u); o();
      }
      // Con dos accesos o más, la RAM de la consola se suma una vez a la base y no en cada uno (v0.100.0)
      const conRam = (grupos = p.grupos) => { for (const g of grupos) if (M.RAM) { c.get(g.local); sumaRam(c); c.set(g.local); } };
      const gqr = () => { const o = baseSpr(c, 912); c.mem(O.i32_load, 2, o); c.i32(p.gqr); c.op(O.i32_and); };
      if (p.gqr) { gqr(); o(); }
      if (!n) { conRam(); return; }
      const mirar = p.grupos.filter((g) => !g.sinMirar);
      if (!mirar.length) { aLento(); conRam(); return; }
      c.raro().si();
      n = 0;
      if (ctx.enSitio) {
        // Lo que hace `arregla`, sin llamar (v0.138.0): la RAM sin caché (0xC0000000) y la caché bloqueada, donde F-Zero GX hace
        // sus cuentas (unas 90.000 veces por campo). Una llamada aquí, aunque casi nunca se haga, le cuesta a Safari los
        // registros de toda la función. Si alguna dirección no es de las dos, a la copia lenta, que la calcula otra vez
        const L1 = (g) => M.L1TAM > 0 && (M.L1 >>> 0) > (M.RAM >>> 0) && g.hi - g.lo <= M.L1TAM;
        for (const g of mirar) {
          if (L1(g)) { c.get(g.local); c.global(ctx.glob.cache); c.op(O.i32_sub); c.global(ctx.glob.tamCache); c.i32(g.hi - g.lo); c.op(O.i32_sub); c.op(O.i32_gt_u); }
          c.get(g.local); c.i32(~0x40000000); c.op(O.i32_and); c.tee(g.local);
          if (conMascara(g)) { c.i32(MASCARA_RAM); c.op(O.i32_and); c.i32(0); c.op(O.i32_ne); } else { c.global(ctx.glob.limite); c.i32(g.hi - g.lo); c.op(O.i32_sub); c.op(O.i32_gt_u); }
          if (L1(g)) c.op(O.i32_and);
          o();
        }
        if (p.gqr) { gqr(); o(); }
        etiquetas.push(null); aLento(); etiquetas.pop();
        // Cada una, a donde está: la de la caché bloqueada ha quedado en 0x20000000
        for (const g of mirar) {
          c.get(g.local); if (L1(g)) { c.global(ctx.glob.aCache); c.i32(0); c.get(g.local); c.i32(0x20000000); c.op(O.i32_and); c.op(O.select); c.op(O.i32_add); }
          c.i32(M.RAM | 0); c.op(O.i32_add); c.set(g.local);
        }
        c.sino(); conRam(mirar); c.fin();
        conRam(p.grupos.filter((g) => g.sinMirar));
        return;
      }
      for (const g of mirar) { c.get(g.local); c.i32(g.hi - g.lo); c.llamar(ctx.ayu.arregla); c.tee(g.local); c.i32(-1); c.op(O.i32_eq); o(); }
      if (p.gqr) { gqr(); o(); }
      etiquetas.push(null); aLento(); etiquetas.pop();
      for (const g of mirar) if (M.RAM) { c.get(g.local); c.i32(M.RAM | 0); c.op(O.i32_add); c.set(g.local); }
      c.sino(); conRam(mirar); c.fin();
      conRam(p.grupos.filter((g) => g.sinMirar));
    };
    const descontar = (k) => { if (k) { c.get(dc); c.i32(k); c.op(O.i32_sub); c.set(dc); } };
    // El cuerpo de una hoja en el sitio de la llamada (LR ya está puesto)
    const cuerpoLlamado = (q) => {
      const uno = q.bloques.length === 1, B = q.bloques, FIN = {}, Bk = B.map(() => ({}));
      const ent = em.simples && q.fp && !uno ? new Array(B.length).fill(null) : null;
      const despues = em.simples ? em.simples.copia() : null;
      if (despues && q.fp) simplesCuerpo(ctx, q, despues, ent);
      if (!uno) {
        em.cargarPendientesDe(q.usados);   // dentro hay ramas: lo que toca, cargado antes
        abrir('block', FIN);
        for (let k = B.length - 1; k > 0; k--) abrir('block', Bk[k]);
      }
      for (let i = 0; i < B.length; i++) {
        const b = B[i], t = b.term;
        if (i) { cerrar(); if (ent) em.simples = ent[i] || new Bits(); }
        if (!uno) em.limpio.clear();
        descontar(b.cuenta);
        tramo(b.instrs.filter((d) => t.d !== d).map((d) => ({ d })), null);
        em.liberarTemporales();
        const irA = (dest, final) => { const j = q.porDir.get(dest); if (!(final && j === i + 1)) c.br(prof(Bk[j])); };
        if (t.tipo === 'cond' || t.tipo === 'retcond') {
          em.cargarPendientesDe(usosCondicion(ctx, t.d));
          em.condicion(t.d.bo, t.d.bi, true);
          abrir('if'); if (t.tipo === 'cond') irA(t.destino, false); else c.br(prof(FIN)); cerrar();
          irA(t.sigue, true);
        } else if (t.tipo === 'salto') irA(t.destino, true);
        else if (i < B.length - 1) c.br(prof(FIN));   // ret; el último cae al final
      }
      if (!uno) { cerrar(); em.limpio.clear(); }
      em.simples = despues;
    };

    // La comparación del bloque que solo espera a su salto (la última que escribe el campo que mira, si nada más lo lee y
    // no hay llamadas ni salidas entre medias): su campo de CR se calcula solo donde alguien lo lea después
    const aplazable = (b) => {
      const t = b.term;
      if (!ctx.entre || (t.tipo !== 'cond' && t.tipo !== 'retcond') || (t.d.bo & 16) || (t.d.bi & 3) === 3) return null;
      const s = S.CR + (t.d.bi >> 2);
      for (let i = b.instrs.length - 1; i >= 0; i--) {
        const d = b.instrs[i];
        if (d === t.d) continue;
        if (claseFlujo(d)) return null;
        const u = usosDe(ctx, d);
        if (u.sale || u.e.has(S.SO)) return null;
        if (u.e.has(s)) {
          const f = d.n === 'fcmpu' || d.n === 'fcmpo' || d.n.startsWith('ps_cmp');
          if (f ? em.fprf : !(d.n.startsWith('cmp') || (!d.n.startsWith('cr') && !d.n.startsWith('mc') && d.n !== 'mtcrf' && !d.n.startsWith('st')))) return null;
          const tipo = f ? 'f64' : 'i32';
          return { d, s, a: em.tp(tipo), bl: em.tp(tipo), b: null, tipo: '', hecha: false };
        }
        if (u.l.has(s)) return null;
      }
      return null;
    };

    const marcas = ctx.marcas = parte || fn.entradas ? null : [];   // lo que ocupa cada bloque (enTrozos)
    const cuerpoBloque = (b) => {
      if (marcas) marcas.push(b.inicio, c.n);
      em.limpio.clear(); em.pendiente.clear(); em.empezarBloque();
      if (miraFP && miraFP[fn.porDir.get(b.inicio)]) {   // la FPU apagada: este bloque lo empieza Dolphin
        if (fpu >= 0) c.get(fpu); else { c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.MSR); c.i32(0x2000); c.op(O.i32_and); }
        c.op(O.i32_eqz); c.raro().si();
        const v = flujo.vivas[fn.porDir.get(b.inicio)];
        for (const s of wPropio) if (v.has(s)) em.guardarRanura(s);
        c.i32(M.ESTADO | 0); c.get(dc); c.mem(O.i32_store, 2, M.DC);
        c.i32(M.ESTADO | 0); c.i32(2); c.mem(O.i32_store, 2, M.ERR);
        c.i32(M.ESTADO | 0); c.i32(b.inicio | 0); c.mem(O.i32_store, 2, M.PC);
        c.i32(b.inicio | 0); c.op(O.return);
        c.fin();
      }
      em.simples = flujo.simples ? flujo.simples[fn.porDir.get(b.inicio)].copia() : null;
      descontar(b.cuenta);
      const n = b.instrs.length;
      em.aplaza = aplazable(b);
      // las vivas tras cada llamada del bloque
      let desp = null;
      for (let i = 0; i < n; i++) if (b.term.d !== b.instrs[i] && claseFlujo(b.instrs[i])) { desp = new Array(n); break; }
      if (desp) {
        const w = flujo.salidas(b);
        for (let i = n - 1; i >= 0; i--) { const d = b.instrs[i]; if (b.term.d === d) continue; if (claseFlujo(d)) desp[i] = w.copia(); antesDe(ctx, d, w, enLinea, conFP); }
      }
      // Las instrucciones seguidas que no salen del bloque van juntas (tramo): sus accesos a memoria comprueban la
      // dirección una vez por base. Las hojas en línea de un solo bloque son parte del tramo
      const K = flujo.K ? flujo.K[fn.porDir.get(b.inicio)].copia() : new Constantes();
      let lote = [];
      const soltar = () => { if (lote.length) { tramo(lote, K); lote = []; } };
      for (let i = 0; i < n; i++) {
        const d = b.instrs[i];
        const esTerm = i === n - 1 && b.term.d === d;
        if (esTerm) break;
        const cl = claseFlujo(d);
        if (ctx.tramos) {
          if (!cl && !usosDe(ctx, d).sale) { lote.push({ d }); ctx.estad.instrucciones++; continue; }
          const q = cl === 'llamada' ? enLinea.get(d.pc) : undefined;
          if (q && q.bloques.length === 1 && !(ctx.dolphin && q.fp && !conFP)) {
            const qb = q.bloques[0];
            lote.push({ lr: (d.pc + 4) | 0, cuenta: qb.cuenta });
            for (const x of qb.instrs) if (x !== qb.term.d) lote.push({ d: x });
            ctx.estad.instrucciones++; continue;
          }
          soltar(); trasK(ctx, d, K, enLinea);
        }
        em.liberarTemporales();
        if (cl === 'llamada' || cl === 'condll') {
          const q = cl === 'llamada' ? enLinea.get(d.pc) : undefined;
          em.W(S.LR, () => c.i32((d.pc + 4) | 0));
          if (q) {
            if (ctx.dolphin && q.fp && !conFP) {   // la FPU apagada: la hoja la empieza Dolphin, como en su entrada
              c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.MSR); c.i32(0x2000); c.op(O.i32_and); c.op(O.i32_eqz);
              abrir('if'); devolver(b.cuenta - (i + 1)); salirError(q.inicio, 2); cerrar();
            }
            cuerpoLlamado(q);
          } else if (cl === 'llamada' || d.destino !== d.pc + 4) {
            llamadaDirecta(d.destino, d.pc + 4, b.cuenta - (i + 1), desp[i]);
            if (em.simples) simplesInstr(ctx, d, em.simples, enLinea);
          }
        } else if (cl === 'ctrll' || cl === 'retll') {
          const td = em.t('i32');
          em.cargarPendientesDe(new Bits().add(cl === 'ctrll' ? S.CTR : S.LR));
          em.R(cl === 'ctrll' ? S.CTR : S.LR); c.i32(~3); c.op(O.i32_and); c.set(td);
          em.W(S.LR, () => c.i32((d.pc + 4) | 0));
          llamadaIndirecta(td, d.pc + 4, b.cuenta - (i + 1), desp[i]);
          if (em.simples) simplesInstr(ctx, d, em.simples, enLinea);
        } else {
          // Con Dolphin, mtmsr que activa las interrupciones (MSR[EE]) con una externa pendiente (decrementador,
          // externa o monitor): la hace Dolphin, que la atiende en ese punto, como su intérprete.
          if (ctx.dolphin && M.EXC && d.n === 'mtmsr') {
            em.cargarPendientesDe(usosDe(ctx, d).l);
            em.R(d.rd); c.i32(0x8000); c.op(O.i32_and); c.si();
            c.i32(M.EXC | 0); c.mem(O.i32_load, 2, 0); c.i32(0x105); c.op(O.i32_and); c.raro().si();
            devolver(b.cuenta - i); salirError(d.pc, 2);
            c.fin(); c.fin();
          }
          // La llamada del sistema (v0.130.0): si su vector no es el de siempre, la hace Dolphin
          if (ctx.dolphin && M.PORCION && d.n === 'sc') {
            em.cargarPendientesDe(usosDe(ctx, d).l);
            em.vectorSc(); c.op(O.i32_eqz); c.raro().si();
            devolver(b.cuenta - i); salirError(d.pc, 2);
            c.fin();
          }
          if (!instruccion(d)) {
            ctx.estad.noSoportadas++;
            devolver(b.cuenta - i);
            salirError(d.pc, 2);
          }
        }
        ctx.estad.instrucciones++;
      }
      soltar();
    };

    // --- terminal de un bloque; irA(dest, final) salta a otra dirección
    const terminal = (b, irA) => {
      const t = b.term;
      em.liberarTemporales();
      // Lo pendiente que hace falta en los locales: lo que lee el salto y lo vivo en los bloques a los que va. El
      // resto ya está en la memoria, que es lo que vale en una salida
      const falta = new Bits();
      if (em.pendiente.size) {
        if (t.tipo === 'cond' || t.tipo === 'retcond' || t.tipo === 'ctrcond') falta.unir(usosCondicion(ctx, t.d));
        if (t.tipo === 'ret' || t.tipo === 'retcond') falta.add(S.LR);
        if (t.tipo === 'ctr' || t.tipo === 'ctrcond') falta.add(S.CTR);
        for (const j of flujo.sucs[fn.porDir.get(b.inicio)]) falta.unir(flujo.vivas[j]);
        em.cargarPendientesDe(falta);
      }
      // Al escribir otro bloque dentro de esta rama, lo que se sabe de las ranuras es de ese camino: al volver, lo de aquí
      const irAsin = irA;
      irA = (dest, final) => {
        const l = em.limpio, p = em.pendiente, s = em.simples, q = em.aplaza, j = fn.porDir.get(dest >>> 0);
        em.limpio = new Set(l); em.pendiente = new Set(p);
        if (q && j !== undefined) { if (flujo.vivas[j].has(q.s)) em.materializarCr(); em.aplaza = null; }
        irAsin(dest, final);
        em.limpio = l; em.pendiente = p; em.simples = s; em.aplaza = q;
      };
      // Bucle de espera (como el «idle skip» de Dolphin): al volver a su principio, el resto de
      // la rebanada pasa sin trabajo y sale a Dolphin con ERR 5 (CoreTiming::Idle).
      const espera = ctx.dolphin && (t.tipo === 'salto' || t.tipo === 'cond') && t.destino === b.inicio && esEspera(b);
      if (espera) ctx.estad.esperas = (ctx.estad.esperas || 0) + 1;
      const volver = (dest, final) => {
        if (!espera || dest !== b.inicio) { irA(dest, final); return; }
        if (!ctx.porcion) { salirError(b.inicio, 5); return; }
        // Sin salir (v0.130.0): Dolphin salta hasta lo siguiente que tenga que pasar y el bucle vuelve a mirar
        const l = em.limpio, p = em.pendiente, s = em.simples;
        em.limpio = new Set(l); em.pendiente = new Set(p);
        const v = flujo.vivas[fn.porDir.get(b.inicio)];
        guardarPropios(v);
        porcion(c, ctx, dc, 1, null, () => c.i32(b.inicio | 0), () => recargarVivas(b.inicio));
        irA(dest, final);
        em.limpio = l; em.pendiente = p; em.simples = s;
      };
      switch (t.tipo) {
        case 'salto': volver(t.destino, true); return;
        case 'cond':
          em.condicion(t.d.bo, t.d.bi, true);
          abrir('if'); volver(t.destino, false); cerrar();
          irA(t.sigue, true); return;
        case 'ret': case 'retcond': {
          if (t.tipo === 'retcond') { em.condicion(t.d.bo, t.d.bi, true); abrir('if'); }
          salir(() => { em.R(S.LR); c.i32(~3); c.op(O.i32_and); }, ctx.entre ? fn.VV : undefined);
          if (t.tipo === 'retcond') { cerrar(); irA(t.sigue, true); }
          return;
        }
        case 'ctr': case 'ctrcond': {
          if (t.tipo === 'ctrcond') { em.condicion(t.d.bo, t.d.bi, true); abrir('if'); }
          const tdest = em.t('i32');
          em.R(S.CTR); c.i32(~3); c.op(O.i32_and); c.set(tdest);
          const destinos = t.destinos.filter((x) => fn.porDir.has(x));
          // Muy separados, la tabla no cabría (como mucho 65.520 casos en un br_table): al despachador (v0.172.0)
          if (destinos.length && destinos[destinos.length - 1] - destinos[0] < 0x30000) {
            // switch: br_table por (ctr - menor) / 4 a un bloque por destino distinto
            const lo = destinos[0], hi = destinos[destinos.length - 1];
            const nEnt = ((hi - lo) >>> 2) + 1;
            abrir('block');                       // salida (destino desconocido)
            const casos = destinos.map(() => ({}));
            for (let k = destinos.length - 1; k >= 0; k--) abrir('block', casos[k]);
            const tabla = new Array(nEnt).fill(destinos.length);
            destinos.forEach((x, k) => { tabla[(x - lo) >>> 2] = k; });
            const tk = em.t('i32');
            c.get(tdest); c.i32(lo | 0); c.op(O.i32_sub); c.tee(tk); c.i32(nEnt * 4); c.op(O.i32_lt_u);
            c.si(0x7F); c.get(tk); c.i32(2); c.op(O.i32_shr_u); c.sino(); c.i32(nEnt); c.fin();
            c.brTable([...tabla.map((k) => k), destinos.length], destinos.length);
            for (let k = 0; k < destinos.length; k++) { cerrar(); irA(destinos[k], false); }
            cerrar();
          }
          salir(() => c.get(tdest));            // al despachador (llamada de cola indirecta)
          if (t.tipo === 'ctrcond') { cerrar(); irA(t.sigue, true); }
          return;
        }
        case 'parar': salirError(t.d.pc, 1); return;
        case 'error':
          // La vuelta de una interrupción, sin Dolphin (v0.138.0): MSR sale de SRR1 y la dirección, de SRR0. Sale con ERR 6 y
          // vuelve con la suya, no con la de destino: con dos hilos del juego en la misma función, quien la llamó podría
          // tomarla por la vuelta de su llamada y seguir con los registros del otro
          if (t.d.ins === 0x4C000064 && ctx.dolphin && M.INTERRUP) {
            descontar(1);   // cuesta dos
            guardarPropios();
            const spr = (n) => { c.i32(G.gen.sprDir(n) | 0); c.mem(O.i32_load, 2, 0); };
            c.i32(M.ESTADO | 0);
            c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.MSR); c.i32(0x783B0000); c.op(O.i32_and);
            spr(27); c.i32(0x87C0FFFF | 0); c.op(O.i32_and); c.op(O.i32_or); c.mem(O.i32_store, 2, M.MSR);
            c.i32(M.ESTADO | 0); spr(26); c.mem(O.i32_store, 2, M.PC);
            c.i32(M.ESTADO | 0); c.i32(6); c.mem(O.i32_store, 2, M.ERR);
            c.i32(t.d.pc | 0); c.op(O.return); return;
          }
          ctx.estad.noSoportadas++; devolver(1); salirError(t.d.pc, 2); return;
      }
      throw new Error('terminal ' + t.tipo);
    };

    ctx.estad.bloques += fn.bloques.length;
    let hecho = false;
    if (ctx.flujo === 'estructurado' && !fn.entradas) hecho = estructurado(fn, { c, abrir, cerrar, prof, etiquetas, cuerpoBloque, terminal, irFuera, comprobarTiempo: comprobar });
    if (hecho) ctx.estad.estructuradas++;
    else { ctx.estad.bucle++; conBucle(fn, { c, abrir, cerrar, prof, etiquetas, cuerpoBloque, terminal, irFuera, L, comprobarTiempo: comprobar }); }
    c.op(O.unreachable);
    c.fin();
    c.ponerFijas();
    // (sin cierres sobre este ámbito: retendrían la función materializada y el emisor)
    // El código es una vista del búfer de trabajo: definir() lo copia antes de la siguiente función.
    return { locales: em.locales.slice(), codigo: trozo(c.b.subarray(0, c.n), c.pistas) };
  }

  // Las ranuras que alguien puede leer a partir de la dirección pc, en la función que la contiene, o null (pruebas:
  // las demás no tienen por qué estar bien en la memoria al salir allí). vuelta: las que hacen falta al volver ella
  function vivasEn(tr, pc, vuelta) {
    const hit = tr.base.an.funcionDe(pc);
    if (!hit) return null;
    const { fn, bloque: b } = hit;
    if (vuelta) fn.VV = vuelta;
    const nada = { fmaD: 0, fmaS: 0, tiempo: 0, mmioL: 0, mmioE: 0, cvt: 0, psqL: 0, psqSt: 0, recip: 0, rsqrte: 0, arregla: 0, vacia: 0 };
    const ctx = Object.assign({}, tr.base, { glob: { estado: 0, cache: 0, tamCache: 0, aCache: 0, limite: 0 }, imp: nada, ayu: nada, deVerdad: true, enLinea: false });
    const f = flujoDatos(ctx, fn, new Map(), null), w = f.salidas(b);
    for (let i = b.instrs.length - 1; i >= 0; i--) { const d = b.instrs[i]; if (b.term.d !== d) antesDe(ctx, d, w, new Map(), null); if (d.pc === (pc >>> 0)) break; }
    return w;
  }

  // ------------------------------------------------------------------ accesos a memoria por grupos (v0.95.3)
  // En la carrera de F-Zero GX, casi la mitad de las operaciones de WebAssembly eran de los accesos a memoria: en
  // cada uno, sumar la base, mirar si la dirección es de la RAM, quitarle el espejo y girar los bytes; y los de la
  // caché bloqueada, donde el juego hace sus cuentas, con una llamada. Ahora, por tramos sin saltos: los accesos con
  // la misma base (también tras addi, mr y las formas con actualización) son un grupo, y se mira una vez.
  const NADA = new Bits();
  // Dejan el mismo valor en las dos mitades
  const IGUALES = new Set(['lfs', 'lfsu', 'lfsx', 'lfsux', 'fadds', 'fsubs', 'fmuls', 'fdivs', 'fmadds', 'fmsubs', 'fnmadds', 'fnmsubs', 'frsp', 'fres']);
  const LIMITE_RAM = 0x01800000, SALTO_MAXIMO = 0x20000;
  // Los de la comprobación rápida (v0.106.0): dos fijos, que el procesador del iPhone pone con una instrucción y Safari
  // deja en un registro para todas. Lo que cae al final de la memoria lo mira `arregla`, que es exacta
  // Lo que no puede tener una dirección de la RAM, ya sin su bit alto, cuando la RAM ocupa 32 MB justos (v0.144.0)
  const MASCARA_RAM = ~0x1FFFFFF;
  // Las globales de un módulo, después de todo lo que importa: la dirección del bloque de estado y lo que usan los sitios por donde
  // casi nunca se pasa (la caché bloqueada, contada sin el bit alto de la dirección)
  function globales(mod) {
    return { estado: mod.ponerGlobal(M.ESTADO), cache: mod.ponerGlobal(0x60000000), tamCache: mod.ponerGlobal(M.L1TAM), aCache: mod.ponerGlobal(M.L1 - M.RAM - 0x20000000), limite: mod.ponerGlobal(LIMITE_RAM) };
  }
  const LIMITE_CORTO = LIMITE_RAM - 0x10000, LIMITE_LARGO = LIMITE_RAM - 0x40000;
  const PLAN_LENTO = { modo: LENTO };
  // Las constantes de 64 bits que se repiten (los pasos a simple y las cuentas exactas)
  const MIN_FIJAS = 48;   // instrucciones de PowerPC a partir de las que compensa ponerlas en locales
  const FIJAS64 = new Set([0x00FF00FF00FF00FFn, 0x0000FFFF0000FFFFn, 0x1FFFFFFFn, 0x10000000n, 0x7FFFFFFn, -0x8000000n, 0x08000000n]);
  // forma: d (base y desplazamiento) o x (base e índice); tam en bytes; g: guarda; p: psq
  const ACCESOS = {};
  const acc = (n, forma, tam, mas) => { ACCESOS[n] = Object.assign({ forma, tam, guarda: false, psq: false, varios: false }, mas); };
  for (const [n, tam] of [['lwz', 4], ['lbz', 1], ['lhz', 2], ['lha', 2], ['lfs', 4], ['lfd', 8]]) { acc(n, 'd', tam); acc(n + 'u', 'd', tam); acc(n + 'x', 'x', tam); acc(n + 'ux', 'x', tam); }
  for (const [n, tam] of [['stw', 4], ['stb', 1], ['sth', 2], ['stfs', 4], ['stfd', 8]]) { const m = { guarda: true }; acc(n, 'd', tam, m); acc(n + 'u', 'd', tam, m); acc(n + 'x', 'x', tam, m); acc(n + 'ux', 'x', tam, m); }
  acc('lwbrx', 'x', 4); acc('lhbrx', 'x', 2); acc('stwbrx', 'x', 4, { guarda: true }); acc('sthbrx', 'x', 2, { guarda: true }); acc('stfiwx', 'x', 4, { guarda: true });
  acc('lmw', 'd', 4, { varios: true }); acc('stmw', 'd', 4, { varios: true, guarda: true });
  acc('lswi', 'd', 4, { varios: true }); acc('stswi', 'd', 4, { varios: true, guarda: true });
  for (const [n, guarda] of [['psq_l', false], ['psq_st', true]]) { const m = { guarda, psq: true }; acc(n, 'd', 8, m); acc(n + 'u', 'd', 8, m); acc(n + 'x', 'x', 8, m); acc(n + 'ux', 'x', 8, m); }

  // Los GPR con un valor que se sabe al traducir (lis, addi, ori, mr)
  class Constantes {
    constructor() { this.m = 0; this.v = new Int32Array(32); }
    copia() { const k = new Constantes(); k.m = this.m; k.v.set(this.v); return k; }
    sabe(r) { return ((this.m >>> r) & 1) !== 0; }
    pon(r, x) { this.v[r] = x; this.m |= 1 << r; }
    // la intersección con otra; true si cambia
    cortar(o) { let m = this.m & o.m; for (let r = 0; r < 32; r++) if ((m >>> r) & 1 && this.v[r] !== o.v[r]) m &= ~(1 << r); const c = m !== this.m; this.m = m; return c; }
  }
  // El valor que deja d en su registro si se sabe: [registro, valor], o null
  function constanteDe(d, K) {
    const { rd, ra, rb } = d;
    switch (d.n) {
      case 'addi': return !ra ? [rd, d.simm] : K.sabe(ra) ? [rd, (K.v[ra] + d.simm) | 0] : null;
      case 'addis': return !ra ? [rd, (d.uimm << 16) | 0] : K.sabe(ra) ? [rd, (K.v[ra] + (d.uimm << 16)) | 0] : null;
      case 'ori': return K.sabe(rd) ? [ra, K.v[rd] | d.uimm] : null;
      case 'oris': return K.sabe(rd) ? [ra, K.v[rd] | (d.uimm << 16)] : null;
      case 'or': return !d.Rc && rd === rb && K.sabe(rd) ? [ra, K.v[rd]] : null;
    }
    return null;
  }
  // Las constantes tras una instrucción cualquiera
  function trasK(ctx, d, K, enLinea) {
    const cl = claseFlujo(d);
    if (!cl) {
      if (!K.m && d.n !== 'addis' && d.n !== 'addi') return;
      const k = constanteDe(d, K); K.m &= ~usosDe(ctx, d).e.w0; if (k) K.pon(k[0], k[1]); return;
    }
    if (cl === 'llamada') { const q = enLinea.get(d.pc), g = q ? null : ctx.an.funciones.get(d.destino >>> 0); K.m &= q ? ~q.wPropio.w0 : g ? ~g.wT.w0 : 0; return; }
    if (cl === 'condll' && d.destino === d.pc + 4) return;
    K.m = 0;
  }

  // El plan de un tramo: para cada instrucción, cómo hace su acceso, y los puntos donde se comprueban las bases
  // ({ i, grupos, gqr, bases }). null si no tiene accesos. K: las constantes a la entrada (se queda con las de la salida)
  function planTramo(ctx, xs, K) {
    const n = xs.length;
    let hay = false;
    for (let i = 0; i < n && !hay; i++) hay = xs[i].d !== undefined && ACCESOS[xs[i].d.n] !== undefined;
    if (!hay) { if (K) for (const x of xs) if (x.d) { const k = constanteDe(x.d, K); K.m &= ~usosDe(ctx, x.d).e.w0; if (k) K.pon(k[0], k[1]); } return null; }
    if (!K) K = new Constantes();
    // valor de cada GPR: raíz (menos de 32, lo que había en ese registro a la entrada) y lo que se le ha sumado
    const raiz = new Int32Array(32), mas = new Int32Array(32);
    for (let r = 0; r < 32; r++) raiz[r] = r;
    let sig = 32;
    const grupos = new Map(), planes = new Array(n).fill(null);
    const porPunto = new Map();
    const punto = (i) => { let p = porPunto.get(i); if (!p) porPunto.set(i, p = { i, grupos: [], gqr: 0, bases: new Bits() }); return p; };
    let gqrVale = true, gqrPunto = null;   // GQR0: float, comprobado en este punto
    for (let i = 0; i < n; i++) {
      const d = xs[i].d;
      if (d === undefined) continue;   // LR y la cuenta de una hoja en línea
      const a = ACCESOS[d.n];
      if (a) {
        const { ra, rb } = d;
        let tam = a.varios ? d.nb || 4 * (32 - d.rd) : a.psq && d.w ? 4 : a.tam;
        let r0 = -1, r1 = -1, des = 0;   // base: r0 (+ r1) + des; r0 < 0, constante
        if (a.forma === 'd') { des = a.psq ? d.d12 : d.simm; if (ra) { if (K.sabe(ra)) des = (des + K.v[ra]) | 0; else r0 = ra; } }
        else {
          if (ra) { if (K.sabe(ra)) des = K.v[ra]; else r0 = ra; }
          if (K.sabe(rb)) des = (des + K.v[rb]) | 0; else if (r0 < 0) r0 = rb; else r1 = rb;
        }
        const q = a.psq ? d.i : 0;
        if (a.psq && (q || !ctx.gqrRapido)) {
          // otro GQR: su tipo se mira en cada acceso, como sin plan
        } else if (r0 < 0) {
          planes[i] = { modo: CONSTANTE, ea: des >>> 0, tam };
          if ((a.varios || a.psq) && anfitrion(des, tam) < 0 && !(a.psq && a.guarda && esTubo(des >>> 0))) planes[i] = null;
        } else {
          let g = null, off = des;
          if (r1 < 0) {
            off = (mas[r0] + des) | 0;
            const clave = raiz[r0];
            g = grupos.get(clave);
            if (g && (Math.max(g.hi, off + tam) - Math.min(g.lo, off) > SALTO_MAXIMO)) g = null;
            if (!g) {
              // la raíz es lo que había en un registro a la entrada del tramo: se comprueba allí; si no, aquí
              const ini = clave < 32, reg = ini ? clave : r0;
              // sin mirar, la pila y los datos pequeños; con un índice constante que se sale de la RAM, se mira (v0.138.0)
              g = { reg, reg2: -1, off: ini ? 0 : mas[r0], lo: off, hi: off + tam, local: -1, sinMirar: BASE_RAM.has(reg) && off > -0x1800000 && off < 0x1800000 };
              grupos.set(clave, g);
              const p = punto(ini ? 0 : i); p.grupos.push(g); p.bases.add(reg);
            } else { if (off < g.lo) g.lo = off; if (off + tam > g.hi) g.hi = off + tam; }
          } else {
            g = { reg: r0, reg2: r1, off: 0, lo: off, hi: off + tam, local: -1, sinMirar: false };
            const p = punto(i); p.grupos.push(g); p.bases.add(r0); p.bases.add(r1);
          }
          planes[i] = { modo: GRUPO, g, disp: off, tam };
        }
        const p = planes[i];
        if (p && a.psq) {
          if (!gqrVale) { gqrVale = true; gqrPunto = punto(i); } else if (!gqrPunto) gqrPunto = punto(0);
          gqrPunto.gqr |= a.guarda ? 7 : 0x70000;
          p.psq = true;
        }
      } else if (d.n === 'mtspr' && d.spr === 912) gqrVale = false;
      // lo que deja en los registros
      const e = usosDe(ctx, d).e.w0;
      if (e) {
        let nr = -1, nraiz = 0, nmas = 0;
        const k = constanteDe(d, K);
        if (!k) {
          if (d.n === 'addi' && d.ra) { nr = d.rd; nraiz = raiz[d.ra]; nmas = (mas[d.ra] + d.simm) | 0; }
          else if (d.n === 'or' && !d.Rc && d.rd === d.rb) { nr = d.ra; nraiz = raiz[d.rd]; nmas = mas[d.rd]; }
          else if (a && a.forma === 'd' && d.n.endsWith('u') && !K.sabe(d.ra)) { nr = d.ra; nraiz = raiz[d.ra]; nmas = (mas[d.ra] + (a.psq ? d.d12 : d.simm)) | 0; }
        }
        const kra = a && a.forma === 'd' && d.n.endsWith('u') && K.sabe(d.ra) ? (K.v[d.ra] + (a.psq ? d.d12 : d.simm)) | 0 : null;
        for (let m = e; m; m &= m - 1) { const r = 31 - Math.clz32(m & -m); raiz[r] = sig++; mas[r] = 0; }
        K.m &= ~e;
        if (k) K.pon(k[0], k[1]);
        if (kra !== null) K.pon(d.ra, kra);
        if (nr >= 0) { raiz[nr] = nraiz; mas[nr] = nmas; }
      }
    }
    const puntos = [...porPunto.values()].sort((x, y) => x.i - y.i);
    for (const p of puntos) p.mira = p.gqr !== 0 || p.grupos.some((g) => !g.sinMirar);
    juntar(ctx, xs, planes);
    return { planes, puntos };
  }

  // Las palabras seguidas en la memoria que un tramo lee o guarda por separado (los registros que una función guarda en la
  // pila, las copias de vectores y matrices) van juntas, de cuatro en cuatro o de dos en dos, en el sitio de la primera.
  // Solo se adelantan si nada de en medio toca esos registros ni puede tocar esa memoria
  const JUNTAR_LEJOS = 28;
  function juntar(ctx, xs, planes) {
    const n = xs.length;
    for (let i = 0; i < n; i++) {
      const d = xs[i].d, p = planes[i];
      if (d === undefined || p === null || p.modo !== GRUPO || p.saltar || (d.n !== 'lwz' && d.n !== 'stw')) continue;
      const guardar = d.n === 'stw', g = p.g;
      // candidatas: desplazamiento -> índice
      const cand = new Map([[p.disp, i]]);
      let leidos = 0, escritos = 0, tomados = 1 << d.rd;
      for (let j = i + 1; j < n && j < i + JUNTAR_LEJOS; j++) {
        const e = xs[j].d;
        if (e === undefined) continue;
        const q = planes[j], a = ACCESOS[e.n];
        if (a) {
          if (q !== null && q.modo === GRUPO && q.g === g && e.n === d.n && !q.saltar && !cand.has(q.disp) && ((q.disp - p.disp) & 3) === 0) {
            const bit = 1 << e.rd;
            const vale = guardar ? !(escritos & bit) : !((leidos | escritos | tomados) & bit);
            if (vale && Math.abs(q.disp - p.disp) <= 12) { cand.set(q.disp, j); tomados |= bit; if (guardar) continue; continue; }
          }
          // otro acceso: una lectura no estorba a las lecturas; lo demás, solo si es del mismo grupo y no se pisa
          const lejos = q !== null && q.modo === GRUPO && q.g === g && (q.disp + q.tam <= p.disp - 12 || q.disp >= p.disp + 16);
          const lee = !a.guarda && !guardar;
          if (!lee && !lejos) break;
        }
        const u = usosDe(ctx, e);
        if (u.sale || e.n === 'dcbz') break;
        leidos |= u.l.w0; escritos |= u.e.w0;
      }
      if (cand.size < 2) continue;
      let mejor = null;
      for (let o = p.disp - 12; o <= p.disp && !mejor; o += 4) if (cand.has(o) && cand.has(o + 4) && cand.has(o + 8) && cand.has(o + 12)) mejor = [o, 4];
      if (!mejor) for (const o of [p.disp, p.disp - 4]) if (cand.has(o) && cand.has(o + 4)) { mejor = [o, 2]; break; }
      if (!mejor) continue;
      const is = []; for (let k = 0; k < mejor[1]; k++) is.push(cand.get(mejor[0] + 4 * k));
      const regs = is.map((k) => xs[k].d.rd);
      for (const k of is) if (k !== i) planes[k] = { modo: GRUPO, g, disp: planes[k].disp, tam: 4, saltar: true };
      planes[i] = { modo: GRUPO, g, disp: mejor[0], tam: 4 * mejor[1], cuatro: regs, guardar, crudo: false };
      ctx.estad.juntas = (ctx.estad.juntas || 0) + 1;
    }
    // copias: lo que se lee y se guarda tal cual en el tramo no se gira para guardarlo
    for (let i = 0; i < n; i++) {
      const d = xs[i].d, p = planes[i];
      if (d === undefined || p === null || p.saltar || p.modo === LENTO) continue;
      const regs = p.cuatro && !p.guardar ? p.cuatro : d.n === 'lwz' && !p.cuatro ? [d.rd] : null;
      if (!regs) continue;
      let m = 0; for (const r of regs) m |= 1 << r;
      for (let j = i + 1; j < n; j++) {
        const e = xs[j].d, q = planes[j];
        if (e === undefined) continue;
        if (q !== null && q.saltar) { if (e.n === 'lwz' && (m >>> e.rd) & 1 && !regs.includes(e.rd)) break; continue; }
        if (q !== null && q.guardar && q.cuatro && q.cuatro.length === regs.length && q.cuatro.every((r, k) => r === regs[k])) { p.crudo = true; break; }
        if (q !== null && regs.length === 1 && e.n === 'stw' && !q.cuatro && e.rd === regs[0]) { p.crudo = true; break; }
        const w = q !== null && q.cuatro && !q.guardar ? q.cuatro.reduce((a, r) => a | (1 << r), 0) : usosDe(ctx, e).e.w0;
        if (w & m) break;
      }
    }
  }

  // ------------------------------------------------------------------ análisis de una función (v0.95.3)
  // Lo que lee y escribe una instrucción que no es de salto ({ l, e, sale }; sale: puede volver a Dolphin sin
  // acabarla), por su palabra: no depende de la dirección
  function usosDe(ctx, d) {
    let u = ctx.usos.get(d.ins);
    if (u) return u;
    let em = ctx.emUsos;
    if (!em) {
      em = ctx.emUsos = new Emisor(Object.assign({}, ctx, { modo: 'memoria' }), new Codigo(256));
      em.vacio = new Bits();
    }
    const l = new Bits(), e = new Bits();
    em.lee = l; em.escribe = e; em.c.n = 0; em.liberarTemporales();
    const bien = em.instr(d);
    if (!bien) l.add(d.rd).add(d.ra).add(d.rb);
    u = { l, e, bien, sale: !bien || (ctx.dolphin && (d.n === 'mtmsr' || d.n === 'sc')) };
    ctx.usos.set(d.ins, u);
    return u;
  }
  function usosCondicion(ctx, d) {
    const l = new Bits();
    if (!(d.bo & 4)) l.add(S.CTR);
    if (!(d.bo & 16)) l.add(S.CR + (d.bi >> 2));
    return l;
  }

  // Qué FPR tienen un valor de precisión simple después de la instrucción d (X: Bits, se cambia)
  function simplesTras(d, X, e) {
    const F0 = S.F0, F1 = S.F1, rd = d.rd, ra = d.ra, rb = d.rb, rc = d.rc;
    const pon = (s, v) => { if (v) X.add(s); else X.quitar(s); };
    switch (d.n) {
      case 'lfs': case 'lfsu': case 'lfsx': case 'lfsux':
      case 'psq_l': case 'psq_lu': case 'psq_lx': case 'psq_lux':
      case 'fadds': case 'fsubs': case 'fmuls': case 'fdivs': case 'fmadds': case 'fmsubs': case 'fnmadds': case 'fnmsubs': case 'frsp':
      case 'ps_sum0': case 'ps_sum1': case 'ps_muls0': case 'ps_muls1': case 'ps_madds0': case 'ps_madds1': case 'ps_div': case 'ps_sub':
      case 'ps_add': case 'ps_mul': case 'ps_msub': case 'ps_madd': case 'ps_nmsub': case 'ps_nmadd': case 'ps_rsqrte':
        X.add(F0 + rd); X.add(F1 + rd); return;
      case 'fres': { const v = X.has(F0 + rb); pon(F0 + rd, v); pon(F1 + rd, v); return; }
      case 'ps_res': case 'ps_neg': case 'ps_mr': case 'ps_abs': case 'ps_nabs': { const a = X.has(F0 + rb), b = X.has(F1 + rb); pon(F0 + rd, a); pon(F1 + rd, b); return; }
      case 'ps_sel': { const a = X.has(F0 + rc) && X.has(F0 + rb), b = X.has(F1 + rc) && X.has(F1 + rb); pon(F0 + rd, a); pon(F1 + rd, b); return; }
      case 'ps_merge00': { const a = X.has(F0 + ra), b = X.has(F0 + rb); pon(F0 + rd, a); pon(F1 + rd, b); return; }
      case 'ps_merge01': { const a = X.has(F0 + ra), b = X.has(F1 + rb); pon(F0 + rd, a); pon(F1 + rd, b); return; }
      case 'ps_merge10': { const a = X.has(F1 + ra), b = X.has(F0 + rb); pon(F0 + rd, a); pon(F1 + rd, b); return; }
      case 'ps_merge11': { const a = X.has(F1 + ra), b = X.has(F1 + rb); pon(F0 + rd, a); pon(F1 + rd, b); return; }
      case 'fmr': case 'fneg': case 'fabs': case 'fnabs': pon(F0 + rd, X.has(F0 + rb)); return;
      case 'fsel': pon(F0 + rd, X.has(F0 + rc) && X.has(F0 + rb)); return;
    }
    X.w1 &= ~e.w1; X.w2 &= ~e.w2;
  }

  // Llamadas en línea: el cuerpo de una hoja corta (sin llamadas ni bucles) de pocas instrucciones se repite en
  // quien la llama, con sus registros en los locales de quien la llama. Sin eso, cada llamada guarda en la memoria
  // lo que la hoja toca, lo carga en la hoja, lo guarda al salir y lo vuelve a cargar: en la carrera de F-Zero GX,
  // hojas como la que copia una matriz (17 instrucciones) o las que guardan y devuelven los registros costaban más
  // en eso que en su trabajo. Hace lo mismo y en el mismo orden: LR, la cuenta de ciclos de cada bloque y la
  // comprobación de la FPU (si quien llama no la hace), y la hoja sigue teniendo su propia función.
  const EN_LINEA_UN_BLOQUE = 48, EN_LINEA_VARIOS = 40, EN_LINEA_BLOQUES = 10, EN_LINEA_TOTAL = 1500;
  function cuerpoEnLinea(ctx, dest) {
    dest >>>= 0;
    let r = ctx.cuerpos.get(dest);
    if (r !== undefined) return r;
    r = null;
    const g = ctx.an.funciones.get(dest);
    if (g && g.hojaCorta && !g.fprf && ((g.max - g.min) >>> 2) <= EN_LINEA_UN_BLOQUE) {
      const m = ctx.an.cuerpo(dest);
      let n = 0, vale = !!m && m.bloques.length <= EN_LINEA_BLOQUES;
      if (vale) for (const b of m.bloques) {
        n += b.instrs.length;
        const t = b.term.tipo;
        if (t !== 'ret' && t !== 'retcond' && t !== 'salto' && t !== 'cond') vale = false;
        for (const x of b.sucs) if (!m.porDir.has(x) || x <= b.inicio) vale = false;
        for (const d of b.instrs) if (b.term.d !== d && (claseFlujo(d) || usosDe(ctx, d).sale)) vale = false;
      }
      if (vale && n <= (m.bloques.length === 1 ? EN_LINEA_UN_BLOQUE : EN_LINEA_VARIOS)) {
        r = { inicio: dest, bloques: m.bloques, porDir: m.porDir, n, usados: g.usados, wPropio: g.wPropio, fp: g.usados.w1 !== 0 || g.usados.w2 !== 0, lee: null, pasa: null };
        // lo que lee de fuera y lo que la atraviesa sin escribirlo, para las ranuras vivas de quien la llama
        const nb = m.bloques.length;
        for (const fuera of [false, true]) {
          const vin = new Array(nb);
          for (let i = nb - 1; i >= 0; i--) {
            const b = m.bloques[i], v = new Bits();
            if (fuera && (b.term.tipo === 'ret' || b.term.tipo === 'retcond')) v.todas();
            for (const x of b.sucs) v.unir(vin[m.porDir.get(x)]);
            if (b.term.tipo === 'cond' || b.term.tipo === 'retcond') { const u = usosCondicion(ctx, b.term.d); if (!(b.term.d.bo & 4)) v.quitar(S.CTR); v.unir(u); }
            for (let k = b.instrs.length - 1; k >= 0; k--) { const d = b.instrs[k]; if (b.term.d === d) continue; const u = usosDe(ctx, d); v.antes(u.l, u.e); }
            vin[i] = v;
          }
          if (fuera) r.pasa = vin[0]; else r.lee = vin[0];
        }
      }
    }
    ctx.cuerpos.set(dest, r);
    return r;
  }
  // Los FPR en simple tras pasar por el cuerpo de una hoja (X: los de la entrada; se cambia). Con `entradas`, deja
  // ahí los de la entrada de cada uno de sus bloques
  function simplesCuerpo(ctx, r, X, entradas) {
    const nb = r.bloques.length, vin = new Array(nb).fill(null);
    vin[0] = X.copia();
    let fin = null;
    const llega = (v, Y) => { if (v) v.cortar(Y); return v || Y.copia(); };
    for (let i = 0; i < nb; i++) {
      if (!vin[i]) continue;   // no se llega
      if (entradas) entradas[i] = vin[i].copia();
      const b = r.bloques[i], Y = vin[i].copia();
      for (const d of b.instrs) if (b.term.d !== d) simplesTras(d, Y, usosDe(ctx, d).e);
      for (const x of b.sucs) { const j = r.porDir.get(x); vin[j] = llega(vin[j], Y); }
      if (b.term.tipo === 'ret' || b.term.tipo === 'retcond') fin = llega(fin, Y);
    }
    X.poner(fin);
  }

  // Las llamadas de fn que van en línea: Map(dirección de la llamada -> cuerpo). Con un tope de instrucciones
  function llamadasEnLinea(ctx, fn) {
    const r = new Map();
    if (ctx.enLinea === false) return r;
    let total = 0;
    for (const b of fn.bloques) for (const d of b.instrs) {
      if (claseFlujo(d) !== 'llamada' || (d.destino >>> 0) === (fn.inicio >>> 0)) continue;
      const q = cuerpoEnLinea(ctx, d.destino);
      if (!q || total + q.n > EN_LINEA_TOTAL || (q.bloques[0] && fn.fprf && q.fp)) continue;
      // si solo usa la FPU en otra rama, se llama: ella mira MSR[FP] donde le hace falta (v0.124.0)
      if (ctx.dolphin && q.fp && !q.bloques[0].instrs.some(esFP)) continue;
      total += q.n; r.set(d.pc, q);
    }
    return r;
  }

  // ¿Usa la FPU? Con MSR[FP] a 0, estas instrucciones lanzan la excepción de FPU no disponible
  const FP_31 = new Set([535, 567, 599, 631, 663, 695, 727, 759, 983]);
  function esFP(d) {
    const op = d.ins >>> 26;
    return (op >= 48 && op <= 57) || op >= 59 && op !== 62 || op === 4 || (op === 31 && FP_31.has((d.ins >>> 1) & 1023));
  }
  // Los bloques en los que hay que mirar MSR[FP] antes de empezarlos (v0.124.0): los que usan la FPU y a los que se
  // puede llegar sin haber pasado por otro que ya la ha mirado. null si la usa el primero: se mira en la entrada
  function bloquesQueMiranFP(ctx, fn, enLinea, sucs) {
    const B = fn.bloques, n = B.length;
    const usa = B.map((b) => b.instrs.some((d) => esFP(d) || (claseFlujo(d) === 'llamada' && enLinea.has(d.pc) && enLinea.get(d.pc).fp)));
    if (fn.entradas) return usa;
    if (usa[0]) return null;
    // hacia delante: ¿se ha mirado en todos los caminos que llegan?
    const mirado = new Array(n).fill(true); mirado[0] = false;
    const pend = [0], visto = new Uint8Array(n); visto[0] = 1;
    while (pend.length) {
      const i = pend.pop(), sale = mirado[i] || usa[i];
      for (const j of sucs[i]) if (!visto[j] || (mirado[j] && !sale)) { visto[j] = 1; if (!sale) mirado[j] = false; pend.push(j); }
    }
    return usa.map((u, i) => u && !mirado[i]);
  }

  // Flujo de datos de una función: las ranuras vivas a la entrada de cada bloque (las salidas de la función, las
  // llamadas y lo que puede volver a Dolphin las leen todas) y los FPR en simple a la entrada de cada bloque
  function flujoDatos(ctx, fn, enLinea, conFP) {
    const B = fn.bloques, n = B.length;
    const sucs = B.map((b) => b.sucs.map((x) => fn.porDir.get(x >>> 0)).filter((j) => j !== undefined));
    const vin = B.map(() => new Bits()), v = new Bits();
    // por bloque, de una vez: f(vivas a la salida) = (vivas y pasa) o lee
    const lee = new Array(n), pasa = new Array(n);
    // lo que hace falta al salir de la función desde un bloque (además de lo de sus siguientes): a la vuelta, lo que
    // necesitan sus llamadas (VV); en un salto a otra función, lo que lee y lo que la atraviesa; a un sitio que no se
    // sabe, todo
    const fuera = B.map((b) => {
      const w = new Bits(), t = b.term;
      if (!ctx.entre) {
        if ((t.tipo !== 'salto' && t.tipo !== 'cond') || b.sucs.some((x) => !fn.porDir.has(x >>> 0)) || (ctx.dolphin && t.destino === b.inicio && esEspera(b))) w.todas();   // un bucle de espera sale a Dolphin en cada vuelta
        return w;
      }
      if (t.tipo === 'ret' || t.tipo === 'retcond') w.poner(fn.VV); else if (t.tipo !== 'salto' && t.tipo !== 'cond') { if (ctx.deVerdad && t.tipo !== 'error') { w.unir(NORMA.entrada()); w.unir(fn.VV); } else w.todas(); }
      for (const x of b.sucs) if (!fn.porDir.has(x >>> 0)) vivasFuera(ctx, fn, x, w);
      return w;
    });
    // de las vivas al salir del bloque a las de antes de su salto
    const terminal = (b, w) => {
      const t = b.term;
      if (t.tipo === 'cond' || t.tipo === 'retcond' || t.tipo === 'ctrcond') { const u = usosCondicion(ctx, t.d); if (!(t.d.bo & 4)) w.quitar(S.CTR); w.unir(u); }
      if (t.tipo === 'ret' || t.tipo === 'retcond') w.add(S.LR);
      if (t.tipo === 'ctr' || t.tipo === 'ctrcond') w.add(S.CTR);
      return w;
    };
    const retro = (b, w) => {
      const t = b.term;
      terminal(b, w);
      for (let k = b.instrs.length - 1; k >= 0; k--) {
        const d = b.instrs[k];
        if (t.d === d) continue;
        antesDe(ctx, d, w, enLinea, conFP);
      }
      return w;
    };
    for (let i = 0; i < n; i++) { lee[i] = retro(B[i], new Bits()); pasa[i] = retro(B[i], new Bits().todas()); }
    let cambio = true;
    while (cambio) {
      cambio = false;
      for (let i = n - 1; i >= 0; i--) {
        v.poner(fuera[i]); for (const j of sucs[i]) v.unir(vin[j]);
        v.pasar(pasa[i], lee[i]);
        if (!v.igual(vin[i])) { vin[i].poner(v); cambio = true; }
      }
    }
    // simples: hacia delante, la intersección de lo que llega. En una reanudación se puede entrar por cualquier bloque
    let sin = null;
    if (conFP !== null && ctx.simplesNo !== true) {
      sin = new Array(n).fill(null);
      if (fn.entradas) for (let i = 0; i < n; i++) sin[i] = new Bits();
      else {
        sin[0] = new Bits();
        const pend = [0], en = new Uint8Array(n); en[0] = 1;
        while (pend.length) {
          const i = pend.shift(); en[i] = 0;
          const X = sin[i].copia();
          for (const d of B[i].instrs) if (B[i].term.d !== d) simplesInstr(ctx, d, X, enLinea);
          for (const j of sucs[i]) {
            let c = false;
            if (!sin[j]) { sin[j] = X.copia(); c = true; } else c = sin[j].cortar(X);
            if (c && !en[j]) { en[j] = 1; pend.push(j); }
          }
        }
        for (let i = 0; i < n; i++) if (!sin[i]) sin[i] = new Bits();
      }
    }
    // constantes: hacia delante, como los simples. En una reanudación, ninguna
    let kin = null;
    if (ctx.tramos && !fn.entradas && n > 1) {
      let lis = false;
      for (let i = 0; i < n && !lis; i++) for (const d of B[i].instrs) if (d.n === 'addis' && !d.ra) { lis = true; break; }
      if (lis) {
        kin = new Array(n).fill(null); kin[0] = new Constantes();
        const pend = [0], en = new Uint8Array(n); en[0] = 1;
        while (pend.length) {
          const i = pend.shift(); en[i] = 0;
          const X = kin[i].copia();
          for (const d of B[i].instrs) if (B[i].term.d !== d) trasK(ctx, d, X, enLinea);
          for (const j of sucs[i]) {
            let c = false;
            if (!kin[j]) { kin[j] = X.copia(); c = true; } else c = kin[j].cortar(X);
            if (c && !en[j]) { en[j] = 1; pend.push(j); }
          }
        }
        for (let i = 0; i < n; i++) if (!kin[i]) kin[i] = new Constantes();
      }
    }
    // las vivas de un bloque antes de su salto (después de su última instrucción)
    const salidas = (b) => { const i = fn.porDir.get(b.inicio), w = fuera[i].copia(); for (const j of sucs[i]) w.unir(vin[j]); return terminal(b, w); };
    return { vivas: vin, simples: sin, sucs, K: kin, salidas };
  }
  // Las vivas antes de una llamada a g (null, a no se sabe quién) a partir de las de después (w, se cambia)
  let NORMA_ENTRADA = null;
  function antesLlamada(ctx, g, w) {
    if (!ctx.entre) { w.todas(); return; }
    if (g) w.pasar(g.T, g.LE); else w.unir(NORMA_ENTRADA || (NORMA_ENTRADA = NORMA.entrada()));
  }
  // Lo que hace falta al saltar desde fn a la dirección x, que no es suya (w, se le suma)
  function vivasFuera(ctx, fn, x, w) {
    const g = ctx.entre ? ctx.an.funciones.get(x >>> 0) : undefined;
    if (!g || !fn.VV) return w.todas();
    const v = fn.VV.copia(); v.pasar(g.T, g.LE); w.unir(v); return w;
  }
  // Las ranuras vivas antes de la instrucción d, a partir de las de después (w, se cambia)
  function antesDe(ctx, d, w, enLinea, conFP) {
    const cl = claseFlujo(d);
    if (cl === 'llamada') {
      const q = enLinea.get(d.pc);
      if (q && (!q.fp || conFP || ctx.entre)) { w.pasar(q.pasa, q.lee); w.quitar(S.LR); return; }
      const g = ctx.entre ? ctx.an.funciones.get(d.destino >>> 0) : undefined;
      if (g) antesLlamada(ctx, g, w); else if (ctx.entre && ctx.dinamicas) antesLlamada(ctx, null, w); else w.todas();
      w.quitar(S.LR); return;
    }
    if (cl === 'condll' && d.destino === d.pc + 4) { w.quitar(S.LR); return; }
    if (cl) {
      if (!ctx.entre || (cl !== 'ctrll' && cl !== 'retll')) { w.todas(); return; }
      antesLlamada(ctx, null, w); w.quitar(S.LR); w.add(cl === 'ctrll' ? S.CTR : S.LR); return;
    }
    const u = usosDe(ctx, d);
    if (u.sale && !ctx.deVerdad) w.todas(); else w.antes(u.l, u.e);
  }
  // Los FPR en simple tras una instrucción cualquiera, llamadas incluidas
  function simplesInstr(ctx, d, X, enLinea) {
    const cl = claseFlujo(d);
    if (!cl) { const u = usosDe(ctx, d); if (u.e.w1 | u.e.w2) simplesTras(d, X, u.e); return; }
    if (cl === 'llamada') {
      const q = enLinea.get(d.pc);
      if (q) { if (q.fp) simplesCuerpo(ctx, q, X, null); return; }
      const g = ctx.an.funciones.get(d.destino >>> 0);
      if (g) { X.w1 &= ~g.wT.w1; X.w2 &= ~g.wT.w2; } else X.w1 = X.w2 = 0;
      return;
    }
    if (cl === 'condll' && d.destino === d.pc + 4) return;
    X.w1 = X.w2 = 0;
  }

  // ¿Es un bucle de espera? Las reglas de PPCAnalyzer::IsBusyWaitLoop de Dolphin: el bloque vuelve
  // a su principio sin usar CTR, solo tiene lecturas de memoria y operaciones de enteros, y no
  // escribe un registro que lea antes de escribirlo en la misma vuelta.
  const CARGAS = new Set(['lbz', 'lbzu', 'lbzx', 'lbzux', 'lhz', 'lhzu', 'lhzx', 'lhzux', 'lha', 'lhau', 'lhax', 'lhaux',
    'lwz', 'lwzu', 'lwzx', 'lwzux', 'lwbrx', 'lhbrx']);
  const D_RA_RD = new Set(['mulli', 'subfic', 'addic', 'addic.', 'addi', 'addis']);
  const D_RS_RA = new Set(['ori', 'oris', 'xori', 'xoris', 'andi.', 'andis.', 'rlwinm']);
  const X_RA_RB_RD = new Set(['add', 'addc', 'adde', 'subf', 'subfc', 'subfe', 'mullw', 'mulhw', 'mulhwu', 'divw', 'divwu']);
  const X_RA_RD = new Set(['addme', 'addze', 'subfme', 'subfze', 'neg']);
  const X_RS_RB_RA = new Set(['and', 'andc', 'or', 'orc', 'xor', 'nand', 'nor', 'eqv', 'slw', 'srw', 'sraw', 'rlwnm']);
  const X_RS_RA = new Set(['extsb', 'extsh', 'cntlzw', 'srawi']);
  function usosEspera(d) {   // [leídos, escritos] o null si no vale en un bucle de espera
    const n = d.n, a0 = d.ra ? [d.ra] : [];
    if (CARGAS.has(n)) {
      const x = n.endsWith('x');
      const lee = x ? [...a0, d.rb] : a0;
      return [lee, n.endsWith('u') || n.endsWith('ux') ? [d.rd, d.ra] : [d.rd]];
    }
    if (n === 'addi' || n === 'addis') return [a0, [d.rd]];
    if (D_RA_RD.has(n)) return [[d.ra], [d.rd]];
    if (n === 'cmpi' || n === 'cmpli') return [[d.ra], []];
    if (n === 'cmp' || n === 'cmpl') return [[d.ra, d.rb], []];
    if (D_RS_RA.has(n)) return [[d.rd], [d.ra]];
    if (n === 'rlwimi') return [[d.rd, d.ra], [d.ra]];
    if (X_RA_RB_RD.has(n)) return [[d.ra, d.rb], [d.rd]];
    if (X_RA_RD.has(n)) return [[d.ra], [d.rd]];
    if (X_RS_RB_RA.has(n)) return [[d.rd, d.rb], [d.ra]];
    if (X_RS_RA.has(n)) return [[d.rd], [d.ra]];
    return null;
  }
  function esEspera(b) {
    const t = b.term;
    if (!t.d) return false;
    if (t.d.n === 'bc' && !(t.d.bo & 4)) return false;   // decrementa CTR
    if (t.d.n !== 'bc' && t.d.n !== 'b') return false;
    let prohibidos = 0, escritos = 0;
    for (const d of b.instrs) {
      if (d === t.d) break;
      if (d.ins === 0x60000000) continue;   // nop
      const u = usosEspera(d);
      if (!u) return false;
      for (const r of u[0]) if (!((escritos >>> r) & 1)) prohibidos |= 1 << r;
      for (const r of u[1]) { if ((prohibidos >>> r) & 1) return false; escritos |= 1 << r; }
    }
    return true;
  }

  // Fin de la porción de tiempo sin salir (v0.130.0, como en PlayStation 2 desde la v0.116.0): Dolphin hace en el sitio lo que
  // toque (`Puchi::Porcion`) y, si no hay una interrupción que atender ni ha acabado el campo, se sigue en la misma
  // instrucción. Hasta entonces, cada porción (unas 500 por campo) deshacía todas las llamadas en marcha y cada función
  // volvía a empezar a medias. `antes` guarda los registros y `despues` los vuelve a cargar; `espera`, 1 en un bucle de espera
  function porcion(c, ctx, dc, espera, antes, pc, despues) {
    if (!espera) { c.get(dc); c.i32(0); c.op(O.i32_le_s); c.raro().si(); }
    c.i32(M.ESTADO | 0); c.get(dc); c.mem(O.i32_store, 2, M.DC);
    if (antes) antes();
    c.i32(espera); c.llamar(ctx.imp.tiempo); c.raro().si();
    c.i32(M.ESTADO | 0); c.i32(4); c.mem(O.i32_store, 2, M.ERR);
    c.i32(M.ESTADO | 0); pc(); c.mem(O.i32_store, 2, M.PC);
    pc(); c.op(O.return);
    c.fin();
    c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.DC); c.set(dc);
    if (despues) despues();
    if (!espera) c.fin();
  }

  function comprobarTiempo(c, ctx, dc, salirPausa) {
    if (ctx.dolphin) {   // con Dolphin: se acabó la rebanada, a Dolphin (eventos e interrupciones)
      if (!salirPausa) return;
      c.get(dc); c.i32(0); c.op(O.i32_le_s); c.raro().si();
      c.i32(M.ESTADO | 0); c.get(dc); c.mem(O.i32_store, 2, M.DC);
      salirPausa(); c.fin();
      return;
    }
    c.get(dc); c.i32(0); c.op(O.i32_le_s); c.raro().si();
    c.i32(M.ESTADO | 0); c.get(dc); c.mem(O.i32_store, 2, M.DC);
    c.i32(0); c.llamar(ctx.imp.tiempo);
    c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.DC); c.set(dc);
    if (salirPausa) { c.si(); salirPausa(); c.fin(); } else c.op(O.drop);
    c.fin();
  }

  // ------------------------------------------------------------------ flujo con bucle y br_table
  function conBucle(fn, h) {
    const { c, abrir, cerrar, prof, cuerpoBloque, terminal, irFuera, L } = h;
    const B = fn.bloques, n = B.length;
    // cabeceras: destinos de saltos hacia atrás (en el orden de los bloques)
    const cabecera = new Uint8Array(n);
    B.forEach((b, i) => { for (const s of b.sucs) { const j = fn.porDir.get(s); if (j !== undefined && j <= i) cabecera[j] = 1; } });
    const TOP = {}, Bk = B.map(() => ({}));
    abrir('loop', TOP);
    for (let k = n - 1; k >= 0; k--) abrir('block', Bk[k]);
    c.get(L); c.brTable(B.map((_, k) => k), 0);
    for (let i = 0; i < n; i++) {
      cerrar();   // fin de Bk[i]: código del bloque i
      if (cabecera[i]) h.comprobarTiempo(B[i].inicio);
      cuerpoBloque(B[i]);
      const irA = (dest, final) => {
        const j = fn.porDir.get(dest >>> 0);
        if (j === undefined) { irFuera(dest); return; }
        if (j === i + 1 && final) return;               // cae al siguiente
        if (j > i) { c.br(prof(Bk[j])); return; }
        c.i32(j); c.set(L); c.br(prof(TOP));
      };
      terminal(B[i], irA);
    }
    cerrar();   // TOP
  }

  // ------------------------------------------------------------------ flujo estructurado (Ramsey)
  const MAX_ANIDADO = 500;
  function estructurado(fn, h) {
    const B = fn.bloques, n = B.length;
    const sucs = B.map((b) => b.sucs.map((s) => fn.porDir.get(s >>> 0)).filter((j) => j !== undefined));
    // orden en postorden inverso desde la entrada (0)
    const visto = new Uint8Array(n), post = [];
    const pila = [[0, 0]]; visto[0] = 1;
    while (pila.length) {
      const top = pila[pila.length - 1];
      const [x, k] = top;
      if (k < sucs[x].length) { top[1]++; const y = sucs[x][k]; if (!visto[y]) { visto[y] = 1; pila.push([y, 0]); } }
      else { post.push(x); pila.pop(); }
    }
    const rpo = post.reverse();
    const num = new Int32Array(n).fill(-1); rpo.forEach((x, i) => { num[x] = i; });
    const preds = B.map(() => []);
    for (let x = 0; x < n; x++) for (const y of sucs[x]) if (num[x] >= 0) preds[y].push(x);
    // dominadores (Cooper, Harvey y Kennedy)
    const idom = new Int32Array(n).fill(-1); idom[0] = 0;
    const interseca = (a, b) => { while (a !== b) { while (num[a] > num[b]) a = idom[a]; while (num[b] > num[a]) b = idom[b]; } return a; };
    let cambio = true;
    while (cambio) {
      cambio = false;
      for (const x of rpo) {
        if (x === 0) continue;
        let nuevo = -1;
        for (const p of preds[x]) if (idom[p] >= 0) nuevo = nuevo < 0 ? p : interseca(p, nuevo);
        if (idom[x] !== nuevo) { idom[x] = nuevo; cambio = true; }
      }
    }
    const domina = (a, b) => { while (true) { if (a === b) return true; if (b === 0) return false; b = idom[b]; } };
    // aristas hacia atrás y reducibilidad
    const cabecera = new Uint8Array(n), fwdIn = new Int32Array(n), fuerzaMerge = new Uint8Array(n);
    for (let x = 0; x < n; x++) {
      if (num[x] < 0) continue;
      for (const y of sucs[x]) {
        if (num[y] <= num[x]) { if (!domina(y, x)) return false; cabecera[y] = 1; }
        else fwdIn[y]++;
      }
      const t = B[x].term;
      if (t.tipo === 'ctr' || t.tipo === 'ctrcond') for (const s of t.destinos) { const j = fn.porDir.get(s); if (j !== undefined) fuerzaMerge[j] = 1; }
    }
    const esMerge = (y) => fwdIn[y] >= 2 || fuerzaMerge[y];
    const hijos = B.map(() => []);
    for (const x of rpo) if (x !== 0) hijos[idom[x]].push(x);
    // Lo que se anidan las llamadas de aquí abajo (v0.172.0): con cientos de comparaciones en cadena (los nombres de los objetos
    // de Super Mario Sunshine), un hilo de Safari, con 512 KB de pila, se quedaba sin ella. Esas, con el bucle y su br_table
    {
      const hondo = new Int32Array(n);
      for (let i = rpo.length - 1; i > 0; i--) { const x = rpo[i], p = idom[x]; hondo[p] = Math.max(hondo[p], hondo[x] + 6 + hijos[p].length); }
      if (hondo[0] > MAX_ANIDADO) return false;
    }
    const { c, abrir, cerrar, prof, cuerpoBloque, terminal, irFuera } = h;
    const etLoop = B.map(() => ({})), etBloque = B.map(() => ({}));

    const doTree = (x) => {
      const ys = hijos[x].filter(esMerge).sort((a, b) => num[b] - num[a]);   // mayor número primero
      if (cabecera[x]) { abrir('loop', etLoop[x]); h.comprobarTiempo(B[x].inicio); nodeWithin(x, ys, 0); cerrar(); }
      else nodeWithin(x, ys, 0);
    };
    const nodeWithin = (x, ys, k) => {
      if (k < ys.length) {
        abrir('block', etBloque[ys[k]]);
        nodeWithin(x, ys, k + 1);
        cerrar();
        doTree(ys[k]);
        return;
      }
      cuerpoBloque(B[x]);
      const irA = (dest) => {
        const y = fn.porDir.get(dest >>> 0);
        if (y === undefined) { irFuera(dest); return; }
        if (num[y] <= num[x]) { c.br(prof(etLoop[y])); return; }
        if (esMerge(y)) { c.br(prof(etBloque[y])); return; }
        doTree(y);
      };
      terminal(B[x], irA);
    };
    doTree(0);
    return true;
  }

  // ------------------------------------------------------------------ ayudas del módulo
  function ayudas(mod, ayu, imp, mmio, real) {
    const { M } = G.gen;
    // cvt(bits i64, ftz i32) -> i32: doble a simple como stfs (trunca) o psq_st float (ftz)
    {
      const c = new Codigo();
      const B = 0, FTZ = 1, HI = 2, LO = 3, EX = 4, T = 5;
      c.get(B); c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.set(HI);
      c.get(B); c.op(O.i32_wrap_i64); c.set(LO);
      c.get(HI); c.i32(20); c.op(O.i32_shr_u); c.i32(0x7FF); c.op(O.i32_and); c.set(EX);
      const normal = () => { c.get(HI); c.i32(0xC0000000 | 0); c.op(O.i32_and); c.get(HI); c.i32(3); c.op(O.i32_shl); c.get(LO); c.i32(29); c.op(O.i32_shr_u); c.op(O.i32_or); c.i32(0x3FFFFFFF); c.op(O.i32_and); c.op(O.i32_or); };
      c.get(EX); c.i32(896); c.op(O.i32_gt_u); c.get(HI); c.i32(0x7FFFFFFF); c.op(O.i32_and); c.get(LO); c.op(O.i32_or); c.op(O.i32_eqz); c.op(O.i32_or);
      c.si(); normal(); c.op(O.return); c.fin();
      c.get(FTZ); c.si(); c.get(HI); c.i32(0x80000000 | 0); c.op(O.i32_and); c.op(O.return); c.fin();
      c.get(EX); c.i32(874); c.op(O.i32_ge_u);
      c.si();
      c.i32(0x80000000 | 0); c.get(HI); c.i32(0xFFFFF); c.op(O.i32_and); c.i32(11); c.op(O.i32_shl); c.op(O.i32_or); c.get(LO); c.i32(21); c.op(O.i32_shr_u); c.op(O.i32_or);
      c.i32(905); c.get(EX); c.op(O.i32_sub); c.op(O.i32_shr_u);
      c.get(HI); c.i32(0x80000000 | 0); c.op(O.i32_and); c.op(O.i32_or); c.op(O.return);
      c.fin();
      normal(); c.fin();
      mod.definir(ayu.cvt, [[4, 'i32']], c);
    }
    const bs32 = (c, t) => { c.tee(t); c.i32(24); c.op(O.i32_rotr); c.i32(0x00FF00FF); c.op(O.i32_and); c.get(t); c.i32(8); c.op(O.i32_rotr); c.i32(0xFF00FF00 | 0); c.op(O.i32_and); c.op(O.i32_or); };
    const bs16 = (c, t) => { c.tee(t); c.i32(0xFF); c.op(O.i32_and); c.i32(8); c.op(O.i32_shl); c.get(t); c.i32(8); c.op(O.i32_shr_u); c.op(O.i32_or); };
    // hwL(ea, bytes) -> valor y hwE(ea, valor, bytes) (v0.81.13): la caché bloqueada y la tubería de órdenes como
    // las hace Dolphin (MMU::ReadFromHardware y WriteToHardware, GPFifoManager::Write); lo demás, a Dolphin
    if (ayu.hwL !== undefined) {
      const L1 = M.L1 >>> 0, L1T = M.L1TAM >>> 0, FP = M.FIFO_PTR >>> 0, FB = M.FIFO_BASE >>> 0;
      // la RAM (con y sin caché), como los accesos sin plan del generador: D, la dirección dentro de ella
      const enRam = (c, EA, D) => { c.get(EA); c.i32(M.RAM_MASK); c.op(O.i32_and); c.set(D); c.get(EA); c.i32(0x80000000 | 0); c.op(O.i32_xor); c.i32((M.MMIO | 0x80000000) | 0); c.op(O.i32_and); c.op(O.i32_eqz); };
      const enL1 = (c, EA, D) => { c.get(EA); c.i32(0xE0000000 | 0); c.op(O.i32_sub); c.tee(D); c.i32(L1T | 0); c.op(O.i32_lt_u); };
      {
        const c = new Codigo();
        const EA = 0, B = 1, D = 2, T = 3;
        const leer = (base) => {
          c.get(D); c.i32(base | 0); c.op(O.i32_add); c.set(D); base = 0;
          c.get(B); c.i32(4); c.op(O.i32_eq); c.si(); c.get(D); c.mem(O.i32_load, 0, base); bs32(c, T); c.op(O.return); c.fin();
          c.get(B); c.i32(2); c.op(O.i32_eq); c.si(); c.get(D); c.mem(O.i32_load16_u, 0, base); bs16(c, T); c.op(O.return); c.fin();
          c.get(D); c.mem(O.i32_load8_u, 0, base); c.op(O.return);
        };
        enRam(c, EA, D); c.si(); leer(M.RAM); c.fin();
        if (L1T) {
          enL1(c, EA, D);
          c.si();
          leer(L1);
          c.fin();
        }
        c.get(EA); c.get(B); c.llamar(real.mmioL);
        c.fin();
        mod.definir(ayu.hwL, [[2, 'i32']], c);
      }
      {
        const c = new Codigo();
        const EA = 0, V = 1, B = 2, P = 3, T = 4, D = 5;
        const guardar = (base) => {
          c.get(D); c.i32(base | 0); c.op(O.i32_add); c.set(D); base = 0;
          c.get(B); c.i32(4); c.op(O.i32_eq); c.si(); c.get(D); c.get(V); bs32(c, T); c.mem(O.i32_store, 0, base); c.op(O.return); c.fin();
          c.get(B); c.i32(2); c.op(O.i32_eq); c.si(); c.get(D); c.get(V); c.i32(0xFFFF); c.op(O.i32_and); bs16(c, T); c.mem(O.i32_store16, 0, base); c.op(O.return); c.fin();
          c.get(B); c.i32(1); c.op(O.i32_eq); c.si(); c.get(D); c.get(V); c.mem(O.i32_store8, 0, base); c.op(O.return); c.fin();
        };
        enRam(c, EA, D); c.si(); guardar(M.RAM); c.fin();
        if (FP) {
          // la tubería: los bytes en orden de la consola donde dice gather_pipe_ptr, que avanza; con 32 o más, Dolphin
          c.get(EA); c.i32(0xFFFFF000 | 0); c.op(O.i32_and); c.i32(0xCC008000 | 0); c.op(O.i32_eq);
          c.get(B); c.i32(4); c.op(O.i32_le_u); c.op(O.i32_and);
          c.si();
          c.i32(FP | 0); c.mem(O.i32_load, 2, 0); c.set(P);
          c.get(B); c.i32(4); c.op(O.i32_eq);
          c.si(); c.get(P); c.get(V); bs32(c, T); c.mem(O.i32_store, 0, 0);
          c.sino();
          c.get(B); c.i32(2); c.op(O.i32_eq);
          c.si(); c.get(P); c.get(V); c.i32(0xFFFF); c.op(O.i32_and); bs16(c, T); c.mem(O.i32_store16, 0, 0);
          c.sino(); c.get(P); c.get(V); c.mem(O.i32_store8, 0, 0);
          c.fin();
          c.fin();
          c.i32(FP | 0); c.get(P); c.get(B); c.op(O.i32_add); c.tee(P); c.mem(O.i32_store, 2, 0);
          c.get(P); c.i32(FB | 0); c.op(O.i32_sub); c.i32(32); c.op(O.i32_ge_u); c.si(); c.llamar(real.fifo); c.fin();
          c.op(O.return);
          c.fin();
        }
        if (L1T) {
          enL1(c, EA, D);
          c.si();
          guardar(L1);
          // dcbz (32 bytes, alineados)
          c.get(B); c.i32(32); c.op(O.i32_eq); c.si();
          for (let k = 0; k < 32; k += 8) { c.get(D); c.i64(0); c.mem(O.i64_store, 0, k); }
          c.op(O.return); c.fin();
          c.fin();
        }
        c.get(EA); c.get(V); c.get(B); c.llamar(real.mmioE);
        c.fin();
        mod.definir(ayu.hwE, [[3, 'i32']], c);
      }
    }
    // arregla(t, ancho) -> t (v0.95.3): t es una dirección menos 0x80000000 que, con los `ancho` bytes que siguen, tiene
    // que caer en la RAM. Sirve también la RAM sin caché (0xC0000000) y la caché bloqueada (0xE0000000, que en la
    // memoria de Dolphin va detrás de la RAM); lo demás, -1: el tramo sigue por su copia lenta
    // La caché primero: es lo que más llega aquí
    {
      const c = new Codigo();
      const T = 0, A = 1, X = 2;
      const cabe = (tam) => { c.get(X); c.i32(tam); c.get(A); c.op(O.i32_sub); c.op(O.i32_le_u); };
      if (M.L1TAM && (M.L1 >>> 0) > (M.RAM >>> 0)) {
        c.get(A); c.i32(M.L1TAM | 0); c.op(O.i32_le_u); c.si();
        c.get(T); c.i32(0x60000000); c.op(O.i32_sub); c.set(X); cabe(M.L1TAM); c.si(); c.get(X); c.i32(((M.L1 >>> 0) - (M.RAM >>> 0)) | 0); c.op(O.i32_add); c.op(O.return); c.fin();
        c.fin();
      }
      c.get(T); c.set(X); cabe(LIMITE_RAM); c.si(); c.get(X); c.op(O.return); c.fin();
      c.get(T); c.i32(0x40000000); c.op(O.i32_sub); c.set(X); cabe(LIMITE_RAM); c.si(); c.get(X); c.op(O.return); c.fin();
      c.i32(-1); c.fin();
      mod.definir(ayu.arregla, [[1, 'i32']], c);
    }
    // vacia(): la tubería de órdenes tiene 32 bytes o más
    { const c = new Codigo(); if (real.fifo !== undefined) c.llamar(real.fifo); c.fin(); mod.definir(ayu.vacia, [], c); }
    // psqL(ea, gqr, w) -> (ps0, ps1)
    {
      const c = new Codigo();
      const EA = 0, GQ = 1, W = 2, A = 3, TI = 4, T = 5, I0 = 6, I1 = 7, MM = 8, ESC = 9, P0 = 10, P1 = 11;
      c.get(EA); c.i32(M.RAM_MASK); c.op(O.i32_and); sumaRam(c); c.set(A);
      if (mmio) { c.get(EA); c.i32(0x80000000 | 0); c.op(O.i32_xor); c.i32((M.MMIO | 0x80000000) | 0); c.op(O.i32_and); c.set(MM); }   // fuera de la RAM (también sin el bit alto): por mmioL
      c.get(GQ); c.i32(16); c.op(O.i32_shr_u); c.i32(7); c.op(O.i32_and); c.set(TI);
      c.get(TI); c.op(O.i32_eqz);
      c.si();
      if (mmio) {
        c.get(MM); c.si();
        c.get(EA); c.i32(4); c.llamar(imp.mmioL); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32);
        c.get(W); c.si(0x7C); c.f64c(1); c.sino(); c.get(EA); c.i32(4); c.op(O.i32_add); c.i32(4); c.llamar(imp.mmioL); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32); c.fin();
        c.op(O.return);
        c.fin();
      }
      c.get(A); c.mem(O.i32_load, 2, 0); bs32(c, T); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32);
      c.f64c(1); c.get(A); c.mem(O.i32_load, 2, 4); bs32(c, T); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32);
      c.get(W); c.op(O.select); c.op(O.return);
      c.fin();
      // enteros
      const ld = (off) => {
        if (mmio) {   // (TI & 1) + 1 bytes por elemento; el segundo, solo sin w
          c.get(MM); c.si(0x7F);
          if (off) { c.get(W); c.si(0x7F); c.i32(0); c.sino(); }
          c.get(EA); if (off) { c.get(TI); c.i32(1); c.op(O.i32_and); c.i32(1); c.op(O.i32_add); c.op(O.i32_add); }
          c.get(TI); c.i32(1); c.op(O.i32_and); c.i32(1); c.op(O.i32_add); c.llamar(imp.mmioL);
          c.tee(T); c.op(O.i32_extend8_s); c.get(T); c.op(O.i32_extend16_s); c.get(TI); c.i32(6); c.op(O.i32_eq); c.op(O.select);
          c.get(T); c.get(TI); c.i32(6); c.op(O.i32_ge_u); c.op(O.select);
          if (off) c.fin();
          c.sino();
        }
        c.get(TI); c.i32(4); c.op(O.i32_eq); c.si(0x7F); c.get(A); c.mem(O.i32_load8_u, 0, off);
        c.sino(); c.get(TI); c.i32(6); c.op(O.i32_eq); c.si(0x7F); c.get(A); c.mem(O.i32_load8_s, 0, off);
        c.sino(); c.get(A); c.mem(O.i32_load16_u, 1, 2 * off); bs16(c, T);
        c.tee(T); c.op(O.i32_extend16_s); c.get(T); c.get(TI); c.i32(7); c.op(O.i32_eq); c.op(O.select);
        c.fin(); c.fin();
        if (mmio) c.fin();
      };
      c.get(TI); c.i32(4); c.op(O.i32_lt_u); c.si(); c.f64c(0); c.f64c(0); c.op(O.return); c.fin();   // tipos no válidos
      ld(0); c.set(I0); ld(1); c.set(I1);
      c.i32(0); c.get(GQ); c.i32(24); c.op(O.i32_shr_u); c.i32(63); c.op(O.i32_and); c.i32(2); c.op(O.i32_shl); c.op(O.i32_add);
      c.mem(O.f32_load, 2, M.ESTADO + M.DECUANT); c.op(O.f64_promote_f32); c.set(ESC);
      c.get(I0); c.op(O.f64_convert_i32_s); c.get(ESC); c.op(O.f64_mul); c.op(O.f32_demote_f64); c.op(O.f64_promote_f32);
      c.f64c(1); c.get(I1); c.op(O.f64_convert_i32_s); c.get(ESC); c.op(O.f64_mul); c.op(O.f32_demote_f64); c.op(O.f64_promote_f32);
      c.get(W); c.op(O.select);
      c.fin();
      mod.definir(ayu.psqL, [[6, 'i32'], [3, 'f64']], c);
    }
    // psqSt(ea, gqr, w, v0, v1)
    {
      const c = new Codigo();
      const EA = 0, GQ = 1, W = 2, V0 = 3, V1 = 4, A = 5, TI = 6, T = 7, MM = 8, ESC = 9, MN = 10, MX = 11, Q = 12;
      c.get(EA); c.i32(M.RAM_MASK); c.op(O.i32_and); sumaRam(c); c.set(A);
      if (mmio) { c.get(EA); c.i32(0x80000000 | 0); c.op(O.i32_xor); c.i32((M.MMIO | 0x80000000) | 0); c.op(O.i32_and); c.set(MM); }   // fuera de la RAM (también sin el bit alto): por mmioE
      c.get(GQ); c.i32(7); c.op(O.i32_and); c.set(TI);
      c.get(TI); c.op(O.i32_eqz);
      c.si();
      if (mmio) {
        c.get(MM); c.si();
        c.get(EA); c.get(V0); c.op(O.i64_reinterpret_f64); c.i32(1); c.llamar(ayu.cvt); c.i32(4); c.llamar(imp.mmioE);
        c.get(W); c.op(O.i32_eqz); c.si();
        c.get(EA); c.i32(4); c.op(O.i32_add); c.get(V1); c.op(O.i64_reinterpret_f64); c.i32(1); c.llamar(ayu.cvt); c.i32(4); c.llamar(imp.mmioE);
        c.fin(); c.op(O.return);
        c.fin();
      }
      c.get(A); c.get(V0); c.op(O.i64_reinterpret_f64); c.i32(1); c.llamar(ayu.cvt); bs32(c, T); c.mem(O.i32_store, 2, 0);
      c.get(W); c.op(O.i32_eqz); c.si();
      c.get(A); c.get(V1); c.op(O.i64_reinterpret_f64); c.i32(1); c.llamar(ayu.cvt); bs32(c, T); c.mem(O.i32_store, 2, 4);
      c.fin(); c.op(O.return);
      c.fin();
      c.get(TI); c.i32(4); c.op(O.i32_lt_u); c.si(); c.op(O.return); c.fin();
      c.i32(0); c.get(GQ); c.i32(8); c.op(O.i32_shr_u); c.i32(63); c.op(O.i32_and); c.i32(2); c.op(O.i32_shl); c.op(O.i32_add);
      c.mem(O.f32_load, 2, M.ESTADO + M.CUANT); c.op(O.f64_promote_f32); c.set(ESC);
      const lim = [[0, 255], [0, 65535], [-128, 127], [-32768, 32767]];
      // mn y mx según el tipo (4..7)
      c.f64c(lim[0][0]); c.f64c(lim[1][0]); c.get(TI); c.i32(4); c.op(O.i32_eq); c.op(O.select); c.set(MN);
      c.f64c(lim[0][1]); c.f64c(lim[1][1]); c.get(TI); c.i32(4); c.op(O.i32_eq); c.op(O.select); c.set(MX);
      c.get(TI); c.i32(6); c.op(O.i32_ge_u); c.si();
      c.f64c(lim[2][0]); c.f64c(lim[3][0]); c.get(TI); c.i32(6); c.op(O.i32_eq); c.op(O.select); c.set(MN);
      c.f64c(lim[2][1]); c.f64c(lim[3][1]); c.get(TI); c.i32(6); c.op(O.i32_eq); c.op(O.select); c.set(MX);
      c.fin();
      const q = (v) => {   // deja el entero cuantizado
        c.get(v); c.op(O.f32_demote_f64); c.op(O.f64_promote_f32); c.get(ESC); c.op(O.f64_mul); c.op(O.f32_demote_f64); c.op(O.f64_promote_f32); c.set(Q);
        c.get(MN); c.get(MX); c.get(Q); c.get(Q); c.get(MX); c.op(O.f64_gt); c.op(O.select); c.get(Q); c.get(MN); c.op(O.f64_lt); c.op(O.select);
        c.u8(0xFC); c.u32(2);
      };
      const guarda = (v, k) => {
        c.get(TI); c.i32(1); c.op(O.i32_and);   // 5 y 7: 16 bits
        c.si();
        if (mmio) { c.get(MM); c.si(); c.get(EA); if (k) { c.i32(2 * k); c.op(O.i32_add); } q(v); c.i32(2); c.llamar(imp.mmioE); c.sino(); }
        c.get(A); q(v); c.tee(T); c.i32(8); c.op(O.i32_shl); c.get(T); c.i32(8); c.op(O.i32_shr_u); c.i32(0xFF); c.op(O.i32_and); c.op(O.i32_or);
        c.mem(O.i32_store16, 1, 2 * k);
        if (mmio) c.fin();
        c.sino();
        if (mmio) { c.get(MM); c.si(); c.get(EA); if (k) { c.i32(k); c.op(O.i32_add); } q(v); c.i32(1); c.llamar(imp.mmioE); c.sino(); }
        c.get(A); q(v); c.mem(O.i32_store8, 0, k);
        if (mmio) c.fin();
        c.fin();
      };
      guarda(V0, 0);
      c.get(W); c.op(O.i32_eqz); c.si(); guarda(V1, 1); c.fin();
      c.fin();
      mod.definir(ayu.psqSt, [[4, 'i32'], [4, 'f64'], [1, 'f64']], c);
    }
  }

  // ------------------------------------------------------------------ fres, frsqrte, ps_res, ps_rsqrte
  // Tablas y algoritmo de Dolphin: Source/Core/Common/FloatUtils.cpp (ApproximateReciprocal y
  // ApproximateReciprocalSquareRoot), Copyright 2018 Dolphin Emulator Project, GPL-2.0-or-later;
  // este proyecto es GPLv3. Las tablas van en la memoria (M.TABLAS): fres y después frsqrte,
  // 32 pares (base, decremento) de i32 cada una.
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
  function tablasEstimacion() {
    const b = new Uint8Array(512), dv = new DataView(b.buffer);
    FRES_TABLA.forEach((v, i) => dv.setInt32(4 * i, v, true));
    FRSQRTE_TABLA.forEach((v, i) => dv.setInt32(256 + 4 * i, v, true));
    return b;
  }
  const MANT = 0xFFFFFFFFFFFFFn, QBIT = 0x8000000000000n, SIGNO = -0x8000000000000000n, PNAN = 0x7FF8000000000000n;
  function ayudasEstimacion(mod, ayu) {
    const { M } = G.gen, TB = M.ESTADO + M.TABLAS;
    const copiaSigno = (c, v, X) => { c.f64c(v); c.get(X); c.op(O.f64_copysign); c.op(O.return); };
    // recip(x) = ApproximateReciprocal(x)
    {
      const c = new Codigo();
      const X = 0, B = 1, H = 2, E = 3, I = 4, K = 5, V = 6;
      c.get(X); c.op(O.i64_reinterpret_f64); c.tee(B); c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.set(H);
      c.get(H); c.i32(20); c.op(O.i32_shr_u); c.i32(0x7FF); c.op(O.i32_and); c.set(E);
      c.get(B); c.i64(0x7FFFFFFFFFFFFFFFn); c.op(O.i64_and); c.op(O.i64_eqz); c.si(); copiaSigno(c, Infinity, X); c.fin();
      c.get(E); c.i32(0x7FF); c.op(O.i32_eq); c.si();
      c.get(B); c.i64(MANT); c.op(O.i64_and); c.op(O.i64_eqz); c.si(); copiaSigno(c, 0, X); c.fin();
      c.get(B); c.i64(QBIT); c.op(O.i64_or); c.op(O.f64_reinterpret_i64); c.op(O.return);
      c.fin();
      c.get(E); c.i32(895); c.op(O.i32_lt_u); c.si(); copiaSigno(c, 3.4028234663852886e38, X); c.fin();
      c.get(E); c.i32(1149); c.op(O.i32_ge_u); c.si(); copiaSigno(c, 0, X); c.fin();
      c.get(H); c.i32(0xFFFFF); c.op(O.i32_and); c.i32(5); c.op(O.i32_shr_u); c.set(I);
      c.get(I); c.i32(10); c.op(O.i32_shr_u); c.i32(3); c.op(O.i32_shl); c.set(K);
      c.get(K); c.mem(O.i32_load, 2, TB);
      c.get(K); c.mem(O.i32_load, 2, TB + 4); c.get(I); c.i32(1023); c.op(O.i32_and); c.op(O.i32_mul); c.i32(1); c.op(O.i32_add); c.i32(1); c.op(O.i32_shr_u);
      c.op(O.i32_sub); c.set(V);
      c.get(B); c.i64(SIGNO); c.op(O.i64_and);
      c.i32(0x7FD); c.get(E); c.op(O.i32_sub); c.op(O.i64_extend_i32_u); c.i64(52); c.op(O.i64_shl); c.op(O.i64_or);
      c.get(V); c.op(O.i64_extend_i32_u); c.i64(29); c.op(O.i64_shl); c.op(O.i64_or);
      c.op(O.f64_reinterpret_i64);
      c.fin();
      mod.definir(ayu.recip, [[1, 'i64'], [5, 'i32']], c);
    }
    // rsqrte(x) = ApproximateReciprocalSquareRoot(x)
    {
      const c = new Codigo();
      const X = 0, B = 1, MM = 2, H = 3, E = 4, I = 5, K = 6, V = 7, Z = 8;
      c.get(X); c.op(O.i64_reinterpret_f64); c.tee(B); c.i64(32); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.set(H);
      c.get(H); c.i32(20); c.op(O.i32_shr_u); c.i32(0x7FF); c.op(O.i32_and); c.set(E);
      c.get(B); c.i64(0x7FFFFFFFFFFFFFFFn); c.op(O.i64_and); c.op(O.i64_eqz); c.si(); copiaSigno(c, Infinity, X); c.fin();
      c.get(E); c.i32(0x7FF); c.op(O.i32_eq); c.si();
      c.get(B); c.i64(MANT); c.op(O.i64_and); c.op(O.i64_eqz); c.si();
      c.i64(PNAN); c.i64(0); c.get(H); c.i32(0); c.op(O.i32_lt_s); c.op(O.select); c.op(O.f64_reinterpret_i64); c.op(O.return);
      c.fin();
      c.get(B); c.i64(QBIT); c.op(O.i64_or); c.op(O.f64_reinterpret_i64); c.op(O.return);
      c.fin();
      c.get(H); c.i32(0); c.op(O.i32_lt_s); c.si(); c.i64(PNAN); c.op(O.f64_reinterpret_i64); c.op(O.return); c.fin();
      c.get(B); c.i64(MANT); c.op(O.i64_and); c.set(MM);
      c.get(E); c.op(O.i32_eqz); c.si();   // subnormal: se normaliza
      c.get(MM); c.op(O.i64_clz); c.op(O.i32_wrap_i64); c.i32(11); c.op(O.i32_sub); c.set(Z);
      c.get(MM); c.get(Z); c.op(O.i64_extend_i32_u); c.op(O.i64_shl); c.i64(MANT); c.op(O.i64_and); c.set(MM);
      c.i32(1); c.get(Z); c.op(O.i32_sub); c.set(E);
      c.fin();
      c.get(E); c.i32(1); c.op(O.i32_and); c.i32(15); c.op(O.i32_shl); c.get(MM); c.i64(37); c.op(O.i64_shr_u); c.op(O.i32_wrap_i64); c.op(O.i32_or); c.set(I);
      c.get(I); c.i32(11); c.op(O.i32_shr_u); c.i32(3); c.op(O.i32_shl); c.set(K);
      c.get(K); c.mem(O.i32_load, 2, TB + 256);
      c.get(K); c.mem(O.i32_load, 2, TB + 260); c.get(I); c.i32(2047); c.op(O.i32_and); c.op(O.i32_mul); c.op(O.i32_add); c.set(V);
      c.i32(0xBFC); c.get(E); c.op(O.i32_sub); c.i32(1); c.op(O.i32_shr_s); c.i32(0x7FF); c.op(O.i32_and); c.op(O.i64_extend_i32_u); c.i64(52); c.op(O.i64_shl);
      c.get(V); c.op(O.i64_extend_i32_u); c.i64(26); c.op(O.i64_shl); c.op(O.i64_or);
      c.op(O.f64_reinterpret_i64);
      c.fin();
      mod.definir(ayu.rsqrte, [[2, 'i64'], [7, 'i32']], c);
    }
  }

  // correr(pc) -> pc: llama a la función de cada dirección hasta llegar a una sin traducir o a
  // un error o fin (ERR != 0).
  function despachador(mod, idx, ctx) {
    const c = new Codigo();
    const PC = 0, OFF = 1, IX = 2, PAG = 3;
    c.bucle();
    // dirección sin traducir: ERR = 3 y vuelve con ella (el anfitrión decide: intérprete o error)
    const sinTraducir = () => { c.i32(M.ESTADO | 0); c.i32(3); c.mem(O.i32_store, 2, M.ERR); c.i32(M.ESTADO | 0); c.get(PC); c.mem(O.i32_store, 2, M.PC); c.get(PC); c.op(O.return); };
    buscarMapa(c, () => c.get(PC), OFF, PAG); c.tee(IX); c.op(O.i32_eqz); c.si(); sinTraducir(); c.fin();
    c.get(IX); c.llamarInd(ctx.tipoFunc); c.set(PC);
    c.i32(M.ESTADO | 0); c.mem(O.i32_load, 2, M.ERR); c.si(); c.get(PC); c.op(O.return); c.fin();
    c.br(0);
    c.fin();
    c.op(O.unreachable);
    c.fin();
    mod.definir(idx, [[3, 'i32']], c);
  }

  G.traductor = { vivasEn, traducir, continuacion, reanudacion, reanudaciones, reubicar, ponerEnMapa, leerMapa, MAPA_BASE, MAPA_TAM };
})(globalThis.GC || (globalThis.GC = {}));

'use strict';
// ayudas.wasm (ayudas.c compilado con emcc -O3 -sSTANDALONE_WASM), en base64. Lo genera construir_ayudas.sh.
(function (G) {
  const b64 = 'AGFzbQEAAAABLghgA3x8fAF8YAR/fn5/AGAAAGAFfHx8f38BfGACf3wAYAJ8fwF8YAF/AGAAAX8DDQwCAAADAAAEBQEBBgcEBQFwAQICBQYBAYICggIGCAF/AUGAiAQLB44BCAZtZW1vcnkCAAVmbWFfZAABBWZtYV9zAAIMZm1hX2RfZXhhY3RvAAQLX2luaXRpYWxpemUAABlfX2luZGlyZWN0X2Z1bmN0aW9uX3RhYmxlAQAZX2Vtc2NyaXB0ZW5fc3RhY2tfcmVzdG9yZQAKHGVtc2NyaXB0ZW5fc3RhY2tfZ2V0X2N1cnJlbnQACwkHAQBBAQsBAAr+FgwDAAELcAACQAJAIAG9Qv///////////wCDQv/////////3/wBWDQAgAL1C////////////AINC//////////f/AFYNACACvUL///////////8Ag0L/////////9/8AWA0BCyAAIAGiIAKgDwsgACABIAIQBQu9AQIBfAF+AkACQAJAIAG9Qv///////////wCDQv/////////3/wBWDQAgAL1C////////////AINC//////////f/AFYNACACvUL///////////8Ag0L/////////9/8AWA0BCyAAIAGiIAKgIQMMAQsgACABIAIQBSIDvSIEQoCAgICAgID4/wCDQoCAgICAgID4/wBSIARC/////wGDQoCAgIABUnENACAAIAEgAkEYQYJ/EAMhAwsgA7a7C+MIAgd/CX4jAEGgAWsiBSQAIAUgAL0iDUL/////////B4MiDEKAgICAgICACIQgDCANQjSIp0H/D3EiBxsiDEIgiCIPIAG9Ig5C/////////weDIhBCgICAgICAgAiEIBAgDkI0iKdB/w9xIgYbIhBCIIgiFH4gDEL/////D4MiDCAQQv////8PgyIQfiIRQiCIIAwgFH58IgxCIIh8IA8gEH4gDEL/////D4N8IgxCIIh8NwOYASAFIBFC/////w+DIAxCIIaENwOQASACvSIPQv////////8HgyIMQoCAgICAgIAIhCAMIA9CNIinQf8PcSIIGyEMIA5CP4ghECANQj+IIRQCfAJAIAUpA5ABIg0gBSkDmAEiDoQiEUIAUg0AIAxCAFINAEQAAAAAAAAAgEQAAAAAAAAAACAPQgBTG0QAAAAAAAAAACAQIBRSGwwBCyAGQbMIa0HOdyAGGyAHQbMIa0HOdyAHG2ohBkHg8nkhByARUCIJRQRAAn9BgAEgDnmnayAOQgBSDQAaQQAgDVANABpBwAAgDXmnawsgBmohBwsgB0Hg8nkgCEGzCGtBzncgCBsiCCAMeadrQUBrIAxQIgobIgsgByALShtB/QBrIQcCfkIAIAkNABogBiAHayIGQQBOBEAgBUHgAGogDSAOIAYQCCAFKQNoIRIgBSkDYAwBC0IBIAZBgn9JDQAaIAVBgAFqIA0gDkEAIAZrIgYQCSAFQfAAaiAFKQOAASIRIAUpA4gBIhIgBhAIIBEgBSkDcCANhSAFKQN4IA6FhEIAUq2ECyEORAAAAAAAAAAAQgACfkIAIAoNABogCCAHayIGQQBOBEAgBUEwaiAMQgAgBhAIIAUpAzghEyAFKQMwDAELQgEgBkGCf0kNABogBUHQAGogDEIAQQAgBmsiBhAJIAVBQGsgBSkDUCINIAUpA1giEyAGEAggDSAFKQNIIAUpA0AgDIWEQgBSrYQLIgx9IAwgD0IAUyIGGyIPIA5CACAOfSAQIBRRIggbfCINIA0gD1StQgAgEyAMQgBSrXx9IBMgBhsgEkIAIBIgDkIAUq18fSAIG3x8Ig6EUA0AGkIAIA19IA0gDkIAUyIGGyEMAnwCf0IAIA4gDUIAUq18fSAOIAYbIg9CAFIEQEGAASAPeadrDAELQQAgDFANABpBwAAgDHmnawsgByADa2oiBiAEIANrQQFqIgMgAyAGSBsiBCAHayIDQQBKBEAgA0H/AE0EfCAFQRBqIAwgDyADEAkgBSAFKQMQIg0gBSkDGCADEAggBUEgakIBQgAgA0EBaxAIAkAgDCAFKQMAIhJ9IhMgBSkDICIQWCAPIAUpAwh9IAwgElStfSIMIAUpAygiD1ggDCAPURsEQCANQgGDUA0BIBAgE4UgDCAPhYRCAFINAQsgDUIBfCENCyANugVEAAAAAAAAAAALIAQQBwwBCyAMuiAHEAcLIgCaIAAgDkIAUxsLIQAgBUGgAWokACAAC3UAAkACQCABvUL///////////8Ag0L/////////9/8AVg0AIAC9Qv///////////wCDQv/////////3/wBWDQAgAr1C////////////AINC//////////f/AFgNAQsgACABoiACoA8LIAAgASACQTVBgngQAwugBwMHfgd/AXwjAEEgayIKJAAgCkEQaiIOIAAQBiAKKAIcIQ8gCikDECEFIAooAhghDCAOIAEQBiAKKAIcIRAgCigCGCENIAopAxAhBCAOIAIQBgJ8IAAgAaIgAqAiESANQcsHSCAMQcoHTHFFDQAaIAooAhgiC0HLB04EQCACIBEgC0HLB0YbDAELIAooAhwhDiAKKQMQIQMgCiAEQiCIIgYgBUL/////D4MiB34gBEL/////D4MiBCAFQiCIIgV+fCIIQiCGIgkgBCAHfnwiBDcDCCAKIAQgCVStIAUgBn4gCEIgiHx8NwMQAkAgCyAMIA1qIgxrIg1BAEoEQCANQT9NBEAgAyANrYYhBSADQcAAIA1rrYghAwwCCyALQUBqIQwgDUFAaiILRQRAQgAhBQwCCyANQf8ATQRAIAogCikDECIEIAutIgaINwMQQgAhBSAKIARBgAEgDWutIgSGIAopAwgiByAGiIQgByAEhkIAUq2ENwMIDAILQgAhBSAKQgA3AxAgCkIBNwMIDAELIAsgDEYEQCALIQwgAyEFQgAhAwwBCyANQUFJBEBCASEFQgAhAwwBCyADQQAgDWutiCEFIAMgDUFAa62GIQRCACEDIAUgBEIAUq2EIQULIAopAwghBkIAAn4CQAJAIA4gDyAQcyILRgRAIAUgBnwiBCAGVK0gCikDECADfHwhAwwBCyAGIAV9IQQgCikDECADfSAFIAZWrX0iA0IAWQR/IAsFQgAgBH0hBEJ/QgAgBSAGUhsgA30hAyAPIBBGCyEOIANQDQELIAxBQGshDCADIAN5IgOnQQFrIgutIgWGIARCwQAgA32IhCAEIAWGQgBSrYQMAQsCQCAEQgBSBEAgBHkiA0IAUg0BQX8hCyAEQgGDIARCAYiEDAILIAAgAaIgAqAMAgsgBCADp0EBayILrYYLIgN9IAMgDhu5IQICQCAMIAtrIgxBw3dKDQAgDEHDd0YEQCACRAAAAAAAAODDRAAAAAAAAOBDIA4bIgBiBEAgA0L/D4NQDQJCACADQgGDIANCAYiEQoCAgICAgICAwACEIgN9IAMgDhu5IgEgAaAgAKEiAEQAAAAAAADwB6IiASABoiAAIAChoiAAoCECDAILIAJEAAAA8P//HzSitrtEAAAAAAAA8AeiDAILQgAgA0KAeINCAEKACCADQv8Hg1AbhCIDfSADIA4buSECCyACIAwQBwshACAKQSBqJAAgAAtzAgJ/AX4gAb0iBEI0iKciA0H/D3EiAkUEQCABRAAAAAAAAOBDor0iBEI0iKdB/w9xIgJBP2tBgBAgAhshAgsgACADQYAQcTYCDCAAIAJBtAhrNgIIIAAgBEIBhkL+////////D4NCgICAgICAgBCENwMAC6gBAAJAIAFBgAhOBEAgAEQAAAAAAADgf6IhACABQf8PSQRAIAFB/wdrIQEMAgsgAEQAAAAAAADgf6IhAEH9FyABIAFB/RdPG0H+D2shAQwBCyABQYF4Sg0AIABEAAAAAAAAYAOiIQAgAUG4cEsEQCABQckHaiEBDAELIABEAAAAAAAAYAOiIQBB8GggASABQfBoTRtBkg9qIQELIAAgAUH/B2qtQjSGv6ILUAEBfgJAIANBwABxBEAgASADQUBqrYYhAkIAIQEMAQsgA0UNACACIAOtIgSGIAFBwAAgA2utiIQhAiABIASGIQELIAAgATcDACAAIAI3AwgLUAEBfgJAIANBwABxBEAgAiADQUBqrYghAUIAIQIMAQsgA0UNACACQcAAIANrrYYgASADrSIEiIQhASACIASIIQILIAAgATcDACAAIAI3AwgLBgAgACQACwQAIwAL';
  const bin = (typeof atob === 'function') ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  G.ayudasWasm = u;
})(globalThis.GC || (globalThis.GC = {}));

'use strict';
// Entorno de ejecución del código traducido: carga del DOL en la memoria de WebAssembly,
// estado inicial de la CPU, importaciones (FMA, contador de tiempo) y lectura de resultados.
// Sin APIs de node: vale igual en jsc y en el navegador.
(function (G) {
  const { M } = G.gen;
  const ahora = () => performance.now();
  const print_ = (s) => (typeof print === 'function' ? print(s) : console.log(s));

  // Carga un DOL en la memoria (Uint8Array de la memoria de WebAssembly: la física empieza en 0).
  function cargarDol(dol, ram) {
    const dv = new DataView(dol.buffer, dol.byteOffset, dol.byteLength);
    const textos = [], datos = [];
    for (let i = 0; i < 18; i++) {
      const off = dv.getUint32(i * 4), dir = dv.getUint32(0x48 + i * 4), tam = dv.getUint32(0x90 + i * 4);
      if (!tam) continue;
      (i < 7 ? textos : datos).push({ dir, tam });
      ram.set(dol.subarray(off, off + tam), dir & M.RAM_MASK);
    }
    const bss = dv.getUint32(0xD8), bssTam = dv.getUint32(0xDC);
    if (bssTam) ram.fill(0, bss & M.RAM_MASK, (bss & M.RAM_MASK) + bssTam);
    return { entrada: dv.getUint32(0xE0), textos, datos };
  }

  // Para el análisis: lee del propio DOL (antes, una copia de 32 MB de la RAM que se quedaba
  // viva mientras hubiera continuaciones posibles). Fuera de las secciones, 0, como la RAM.
  // esCodigo(leer, dir, fin, enTexto): si una página de una sección de texto es código (v0.113.0). Las que no, se miran
  // también como datos: ahí van las tablas de los switch y los punteros a funciones de los ejecutables que lo juntan todo
  function imagen(dol, esCodigo) {
    const dv = new DataView(dol.buffer, dol.byteOffset, dol.byteLength);
    const textos = [], datos = [], trozos = [];   // trozos: [física, tam, desplazamiento en el DOL]
    for (let i = 0; i < 18; i++) {
      const off = dv.getUint32(i * 4), dir = dv.getUint32(0x48 + i * 4), tam = dv.getUint32(0x90 + i * 4);
      if (!tam) continue;
      (i < 7 ? textos : datos).push({ dir, tam });
      trozos.push([dir & M.RAM_MASK, tam, off]);
    }
    const bss = dv.getUint32(0xD8), bssTam = dv.getUint32(0xDC);
    if (bssTam) trozos.push([bss & M.RAM_MASK, bssTam, -1]);
    trozos.reverse();   // lo cargado después manda (el bss, el último)
    const leer32 = (a) => {
      a >>>= 0; if ((a >>> 30) === 1) return null;
      const p = a & M.RAM_MASK; if (p + 4 > 24 * 1024 * 1024) return null;
      let v = 0;
      for (let k = 0; k < 4; k++) {
        const q = p + k; let b = 0;
        for (const [f, t, o] of trozos) if (q >= f && q < f + t) { b = o < 0 ? 0 : dol[o + q - f]; break; }
        v = (v << 8) | b;
      }
      return v >>> 0;
    };
    // atajo: la palabra entera dentro de un trozo (lo normal)
    const leer = (a) => {
      a >>>= 0; if ((a >>> 30) === 1) return null;
      const p = a & M.RAM_MASK; if (p + 4 > 24 * 1024 * 1024) return null;
      for (const [f, t, o] of trozos) if (p >= f && p + 4 <= f + t) return o < 0 ? 0 : dv.getUint32(o + p - f);
      return leer32(a);
    };
    if (esCodigo) {
      const PAG = 4096, enTexto = (a) => { for (const t of textos) if (a >= t.dir && a < t.dir + t.tam) return true; return false; };
      for (const t of textos) {
        if (t.tam < PAG) continue;
        let ini = -1;
        for (let a = t.dir; a < t.dir + t.tam;) {
          const fin = Math.min(a - (a % PAG) + PAG, t.dir + t.tam);
          if (esCodigo((x) => leer(x) || 0, a, fin, enTexto)) { if (ini >= 0) { datos.push({ dir: ini, tam: a - ini }); ini = -1; } } else if (ini < 0) ini = a;
          a = fin;
        }
        if (ini >= 0) datos.push({ dir: ini, tam: t.dir + t.tam - ini });
      }
    }
    return { entrada: dv.getUint32(0xE0), textos, datos, leer32: leer };
  }

  let ayudas = null;
  function instanciaAyudas() {
    if (!ayudas) ayudas = new WebAssembly.Instance(new WebAssembly.Module(G.ayudasWasm), {}).exports;
    return ayudas;
  }

  // Prepara una memoria con el DOL cargado y el estado inicial.
  function prepararMemoria(memoria, dol) {
    const u8 = new Uint8Array(memoria.buffer);
    u8.fill(0, 0, M.ESTADO + 8192);
    const info = cargarDol(dol, u8);
    const dv = new DataView(memoria.buffer);
    const E = M.ESTADO;
    dv.setUint32(E + M.MSR, 0x00002030, true);
    dv.setUint32(E + M.SPR + 4 * 920, 0xE0000000, true);   // HID2 como lo deja Dolphin
    for (let i = 0; i < 64; i++) {
      const dq = i < 32 ? 2 ** -i : 2 ** (64 - i), cq = i < 32 ? 2 ** i : 2 ** -(64 - i);
      dv.setFloat32(E + M.DECUANT + 4 * i, dq, true); dv.setFloat32(E + M.CUANT + 4 * i, cq, true);
    }
    return info;
  }

  // Traduce y ejecuta un DOL. opciones: { modo, flujo, colas, rebanada, repeticiones }
  function ejecutar(dol, opciones = {}) {
    const rebanada = opciones.rebanada || 20000;
    const marca = opciones.marca || (() => {});   // para medir la memoria por etapas
    const tr = G.traductor.traducir(imagen(dol), opciones);
    marca('traducido');
    const t0 = ahora();
    const modulo = new WebAssembly.Module(tr.bytes);
    const t1 = ahora();
    // compilado, los bytes ya no hacen falta (salvo que se pidan para guardarlos)
    const bytesModulo = tr.bytes.length, bytes = opciones.guardarBytes ? tr.bytes : undefined;
    tr.bytes = null;
    marca('compilado');
    const memoria = new WebAssembly.Memory({ initial: tr.paginas });
    const dv = new DataView(memoria.buffer);
    // acumulado: instrucciones de las rebanadas ya cerradas; base: valor con el que empezó el
    // contador DC actual. Instrucciones hechas = acumulado + base - DC.
    let acumulado = 0, llamadasTiempo = 0, base = rebanada, pendiente = false;
    const mmio = { lecturas: 0, escrituras: 0 };
    const ay = instanciaAyudas();
    const env = {
      mem: memoria, fmaD: ay.fma_d, fmaS: ay.fma_s,
      // Cada rebanada de instrucciones: cuenta y, con pausarCada, pide parar (como al final de
      // un fotograma). La petición queda pendiente hasta que la atiende un sitio que puede parar
      // (entrada de función o, con 'bucles', cabecera de bucle): mientras, DC se queda a 0 para
      // que el siguiente sitio de comprobación vuelva a llamar.
      // Accesos fuera de la RAM (MMIO). Prototipo: se cuentan; leer da 0 y escribir no hace nada.
      mmioL: (ea, bytes) => { mmio.lecturas++; return 0; },
      mmioE: (ea, valor, bytes) => { mmio.escrituras++; },
      tiempo: () => {
        const d = dv.getInt32(M.ESTADO + M.DC, true); acumulado += base - d; llamadasTiempo++;
        if (opciones.pausarCada && llamadasTiempo % opciones.pausarCada === 0) pendiente = true;
        if (pendiente) { base = 0; dv.setInt32(M.ESTADO + M.DC, 0, true); return 1; }
        base = rebanada; dv.setInt32(M.ESTADO + M.DC, rebanada, true); return 0;
      },
    };
    const t2 = ahora();
    const inst = new WebAssembly.Instance(modulo, { env });
    G.traductor.ponerEnMapa(memoria, tr.mapa);
    const t3 = ahora();
    marca('instanciado');
    const ejecuciones = [];
    const reps = opciones.repeticiones || 1;
    for (let r = 0; r < reps; r++) {
      const info = prepararMemoria(memoria, dol);
      acumulado = 0; llamadasTiempo = 0; base = rebanada; pendiente = false; mmio.lecturas = 0; mmio.escrituras = 0;
      dv.setInt32(M.ESTADO + M.DC, rebanada, true);
      const a = ahora();
      let pc = inst.exports.correr(info.entrada | 0) >>> 0;
      let interpretadas = 0, vueltasRespaldo = 0;
      // Respaldo: lo que no está traducido (ERR 3) o no se sabe traducir (ERR 2) lo hace el
      // intérprete hasta llegar a una entrada traducida; después sigue el código traducido.
      let pausas = 0, continuaciones = 0, msCont = 0;
      for (;;) {
        const e = dv.getInt32(M.ESTADO + M.ERR, true);
        if (e === 4) {   // pausa: aquí iría el resto del fotograma (vídeo, sonido, interrupciones)
          pausas++; dv.setInt32(M.ESTADO + M.ERR, 0, true);
          pendiente = false; acumulado += base - dv.getInt32(M.ESTADO + M.DC, true); base = rebanada; dv.setInt32(M.ESTADO + M.DC, rebanada, true);
          pc = inst.exports.correr(pc | 0) >>> 0; continue;
        }
        if (e === 3 && opciones.continuaciones !== false) {   // ¿es una vuelta o un bucle de una función traducida?
          const k = ponerContinuacion(tr, inst, env, memoria, pc);
          if (k) { continuaciones++; msCont += k.ms; dv.setInt32(M.ESTADO + M.ERR, 0, true); pc = inst.exports.correr(pc | 0) >>> 0; continue; }
        }
        if (!(opciones.respaldo && (e === 3 || e === 2))) break;
        const r = interpretarHastaEntrada(opciones.respaldo, memoria, pc, tr);
        interpretadas += r.n; vueltasRespaldo++;
        if (opciones.depurar) print_(`respaldo desde ${pc.toString(16)} err ${dv.getInt32(M.ESTADO + M.ERR, true)}: ${r.n} instr hasta ${r.pc.toString(16)} fin ${r.fin} dc ${dv.getInt32(M.ESTADO + M.DC, true)} acum ${acumulado}`);
        if (r.fin) { pc = r.pc; dv.setInt32(M.ESTADO + M.ERR, 1, true); break; }
        dv.setInt32(M.ESTADO + M.ERR, 0, true);
        pc = inst.exports.correr(r.pc | 0) >>> 0;
      }
      const ms = ahora() - a;
      const instrucciones = acumulado + base - dv.getInt32(M.ESTADO + M.DC, true) + interpretadas;
      const err = dv.getInt32(M.ESTADO + M.ERR, true);
      const ram = new Uint8Array(memoria.buffer);
      const insFin = dv.getUint32(pc & M.RAM_MASK);
      ejecuciones.push({ ms, instrucciones, mips: instrucciones / ms / 1000, pc, err, llamadasTiempo, interpretadas, vueltasRespaldo, pausas, continuaciones, msCont, mmioLecturas: mmio.lecturas, mmioEscrituras: mmio.escrituras,
        fin: err === 1 && insFin === 0x48000000, res: resultados(dv) });
      void ram;
      marca('ejecutado');
    }
    return {
      traduccion: tr.ms, bytesModulo, compilarMs: t1 - t0, instanciarMs: t3 - t2,
      estad: tr.estad, funciones: tr.analisis.funciones.size, rondas: tr.analisis.rondas, ejecuciones, bytes,
    };
  }

  // Estado de la CPU entre la memoria del código traducido y el intérprete de referencia (Gekko).
  const RAM_TAM = 24 * 1024 * 1024;
  function aInterprete(cpu, dv) {
    const E = M.ESTADO;
    for (let i = 0; i < 32; i++) {
      cpu.r[i] = dv.getInt32(E + M.GPR + 4 * i, true);
      cpu.f0[i] = dv.getFloat64(E + M.PS0 + 8 * i, true); cpu.f1[i] = dv.getFloat64(E + M.PS1 + 8 * i, true);
    }
    let cr = 0; for (let i = 0; i < 8; i++) cr |= (dv.getInt32(E + M.CR + 4 * i, true) & 0xF) << (28 - 4 * i);
    cpu.cr = cr;
    cpu.lr = dv.getInt32(E + M.LR, true); cpu.ctr = dv.getInt32(E + M.CTR, true);
    cpu.so = dv.getInt32(E + M.SO, true); cpu.ov = dv.getInt32(E + M.OV, true); cpu.ca = dv.getInt32(E + M.CA, true);
    cpu.xerBajo = dv.getInt32(E + M.XERB, true); cpu.msr = dv.getUint32(E + M.MSR, true); cpu.fpscr = dv.getUint32(E + M.FPSCR, true);
    for (let i = 0; i < 1024; i++) cpu.spr[i] = dv.getUint32(E + M.SPR + 4 * i, true);
  }
  function deInterprete(cpu, dv) {
    const E = M.ESTADO;
    for (let i = 0; i < 32; i++) {
      dv.setInt32(E + M.GPR + 4 * i, cpu.r[i], true);
      dv.setFloat64(E + M.PS0 + 8 * i, cpu.f0[i], true); dv.setFloat64(E + M.PS1 + 8 * i, cpu.f1[i], true);
    }
    for (let i = 0; i < 8; i++) dv.setInt32(E + M.CR + 4 * i, (cpu.cr >>> (28 - 4 * i)) & 0xF, true);
    dv.setInt32(E + M.LR, cpu.lr | 0, true); dv.setInt32(E + M.CTR, cpu.ctr | 0, true);
    dv.setInt32(E + M.SO, cpu.so, true); dv.setInt32(E + M.OV, cpu.ov, true); dv.setInt32(E + M.CA, cpu.ca, true);
    dv.setInt32(E + M.XERB, cpu.xerBajo, true); dv.setUint32(E + M.MSR, cpu.msr >>> 0, true); dv.setUint32(E + M.FPSCR, cpu.fpscr >>> 0, true);
    for (let i = 0; i < 1024; i++) dv.setUint32(E + M.SPR + 4 * i, cpu.spr[i] >>> 0, true);
  }
  // Traduce la continuación que empieza en pc, la pone en la tabla y en el mapa.
  function ponerContinuacion(tr, inst, env, memoria, pc) {
    const t0 = ahora();
    const k = G.traductor.continuacion(tr, pc);
    if (!k) return null;
    const x = inst.exports;
    const i2 = new WebAssembly.Instance(new WebAssembly.Module(k.bytes), { env: {
      mem: memoria, tabla: x.tabla, fmaD: env.fmaD, fmaS: env.fmaS, tiempo: env.tiempo, mmioL: x.hwL || env.mmioL, mmioE: x.hwE || env.mmioE, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia } });
    const slot = x.tabla.grow(1);
    x.tabla.set(slot, i2.exports.f);
    G.traductor.ponerEnMapa(memoria, [[pc >>> 0, slot]]);
    return { ms: ahora() - t0, bytes: k.bytes.length };
  }
  const cpus = new WeakMap();
  function interpretarHastaEntrada(Gekko, memoria, pc, tr) {
    const dv = new DataView(memoria.buffer);
    let cpu = cpus.get(memoria);   // uno por memoria (crear un Gekko reserva 24 MB)
    if (!cpu) { cpu = new Gekko(); cpu.ram = new Uint8Array(memoria.buffer, 0, RAM_TAM); cpu.dv = new DataView(memoria.buffer, 0, RAM_TAM); cpus.set(memoria, cpu); }
    cpu.instrucciones = 0;
    aInterprete(cpu, dv);
    cpu.pc = pc | 0;
    const entrada = (a) => G.traductor.leerMapa(memoria, a) !== 0;
    let fin = false;
    do {
      if (cpu.ejecutar(1) === 'fin') { fin = true; break; }   // de una en una
    } while (!entrada(cpu.pc));
    deInterprete(cpu, dv);
    return { n: cpu.instrucciones, fin, pc: cpu.pc >>> 0 };
  }

  function resultados(dv) {
    const l = (o) => dv.getUint32(0x2000 + o);   // big-endian
    const n = Math.min(8, l(0x0C));
    const sumas = [];
    for (let i = 0; i < n; i++) sumas.push('0x' + l(0x10 + 4 * i).toString(16).padStart(8, '0'));
    return { firma: l(0) === 0x47435052, id: l(4), vueltas: l(8), sumas, fin: l(0x40) === 0x46494E21 };
  }

  G.entorno = { cargarDol, imagen, ejecutar, resultados, prepararMemoria };
})(globalThis.GC || (globalThis.GC = {}));

export default globalThis.GC;
