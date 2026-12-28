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
