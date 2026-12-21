'use strict';
// Traductor estático de programas del Gekko a un único módulo de WebAssembly.
// Cada función de PowerPC pasa a una función de WebAssembly () -> i32 que devuelve la dirección
// a la que sigue el programa (la de vuelta, si todo va bien). Flujo de control:
//   'bucle'        un bucle con br_table para los saltos hacia atrás (vale para todo)
//   'estructurado' bloques y bucles de WebAssembly (algoritmo de Ramsey, «Beyond Relooper»);
//                  si la función no es reducible, se usa 'bucle' para esa función.
(function (G) {
  const { O, Codigo, Modulo } = G.wasm;
  const { M, S, NS, Emisor, tipoRanura } = G.gen;
  const { claseFlujo } = G.ppc;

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
    const hw = !enModulo && opciones.mmio !== false && opciones.hw !== false && !!(M.L1TAM || M.FIFO_PTR);
    const imp = {
      fmaD: mod.importarFunc('env', 'fmaD', ['f64', 'f64', 'f64'], ['f64']),
      fmaS: mod.importarFunc('env', 'fmaS', ['f64', 'f64', 'f64'], ['f64']),
      tiempo: mod.importarFunc('env', 'tiempo', [], ['i32']),   // 1: parar aquí (pausa)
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
    } : {
      cvt: mod.reservar(['i64', 'i32'], ['i32']),
      psqL: mod.reservar(['i32', 'i32', 'i32'], ['f64', 'f64']),
      psqSt: mod.reservar(['i32', 'i32', 'i32', 'f64', 'f64'], []),
      recip: mod.reservar(['f64'], ['f64']),
      rsqrte: mod.reservar(['f64'], ['f64']),
    };
    if (hw) { ayu.hwL = mod.reservar(['i32', 'i32'], ['i32']); ayu.hwE = mod.reservar(['i32', 'i32', 'i32'], []); }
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
    const anVista = funcExterna ? Object.assign({}, an, { funciones: { get: (a) => an.funciones.get(a) || funcExterna(a), has: (a) => an.funciones.has(a) || !!funcExterna(a) } }) : an;
    const ctx = { dolphin: !!opciones.dolphin, mmio: opciones.mmio !== false, modo, pausa: opciones.pausa || 'bucles', fmaRapida: opciones.fmaRapida !== false, gqrRapido: opciones.gqrRapido !== false, nanPpc: opciones.nanPpc !== false, imp: impCodigo, ayu, tipoFunc, colas, flujo, textoLo, textoLen, an: anVista, indice,
      // Llamadas de cola por la tabla: solo dentro de la misma instancia (a otra, cierran Safari, v0.81.7)
      colasTabla: colas && !enModulo,
      // Módulo (v0.81.19): las llamadas a funciones que no son suyas ni del DOL (las de otros módulos) buscan su
      // casilla en el mapa al llamar, como una llamada por puntero: su código no depende de qué otros módulos
      // estén puestos ni de en qué casilla (la caché de un módulo vale en cualquier orden de carga)
      dinamicas: !!enModulo,
      slot,
      estad: { funciones: unidades.length, estructuradas: 0, bucle: 0, bloques: 0, instrucciones: 0, noSoportadas: 0, piezas: nPiezas, sinTraducir: lista.length - unidades.length + nPiezas } };
    // Lo que devuelve la traducción además del código: las casillas de cada función en el mapa (las pone el
    // anfitrión, ponerEnMapa: [dirección, casilla]) y lo que usan las continuaciones y las reanudaciones
    const resultado = (bytes, t2) => ({ bytes, analisis: an, estad: ctx.estad, ms: { analisis: t1 - t0, generar: t2 - t1, total: t2 - t0 }, textoLo, textoLen, paginas,
      base: { dolphin: ctx.dolphin, mmio: ctx.mmio, nanPpc: ctx.nanPpc, modo, pausa: ctx.pausa, fmaRapida: ctx.fmaRapida, gqrRapido: ctx.gqrRapido, colas, flujo, textoLo, textoLen, an: anVista, slot, dinamicas: ctx.dinamicas },
      mapa: unidades.map((u) => [u.inicio, slotBase + u.k]), nTabla: slotBase + unidades.length, propias, reubicable });
    // Solo el análisis (v0.81.17): lo que sale de la caché ya tiene su código, y para sus continuaciones basta
    // con esto (generar el código no cambia el análisis: lo único que lo toca, partir, va antes). La mitad de tiempo
    if (opciones.soloAnalisis) return resultado(null, ahora());

    if (!enModulo) { ayudas(mod, ayu, impCodigo, ctx.mmio, imp); ayudasEstimacion(mod, ayu); }
    for (const u of unidades) {
      const f = u.pieza ? Object.assign({}, u.fn, { inicio: u.inicio, bloques: u.pieza.bloques, porDir: u.pieza.porDir, conservaLR: false, hojaCorta: false }) : an.materializar(u.fn);
      const { locales, codigo } = emitirFuncion(ctx, f);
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
      usados: F.usados, wPropio: F.wPropio, rPropio: F.rPropio, fprf: F.fprf, conservaLR: false, hojaCorta: false };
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
    const ctx = Object.assign({}, tr.base, { colas: false, colasTabla: false, imp, ayu, tipoFunc, indice: new Map(),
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
        usados: F.usados, wPropio: F.wPropio, rPropio: F.rPropio, fprf: F.fprf, conservaLR: false, hojaCorta: false };
      const idx = mod.reservar(['i32', 'i32'], ['i32']);
      const ctx = Object.assign({}, tr.base, { colas: false, colasTabla: false, imp, ayu, tipoFunc, indice: new Map(),
        estad: { funciones: 1, estructuradas: 0, bucle: 0, bloques: 0, instrucciones: 0, noSoportadas: 0 } });
      const { locales, codigo } = emitirFuncion(ctx, pf);
      mod.definir(idx, comprimirLocales(locales), codigo);
      // una entrada por bloque, menos el inicio de F (ese es de la traducción principal)
      bloques.forEach((b, k) => {
        if (b.inicio === F.inicio) return;
        const w = mod.reservar([], ['i32']);
        cw.n = 0; cw.i32(k); cw.i32(b.inicio | 0); cw.llamar(idx); cw.fin();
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
      tiempo: mod.importarFunc('env', 'tiempo', [], ['i32']),
      mmioL: mod.importarFunc('env', 'mmioL', ['i32', 'i32'], ['i32']),
      mmioE: mod.importarFunc('env', 'mmioE', ['i32', 'i32', 'i32'], []),
    };
    const ayu = {
      cvt: mod.importarFunc('env', 'cvt', ['i64', 'i32'], ['i32']),
      psqL: mod.importarFunc('env', 'psqL', ['i32', 'i32', 'i32'], ['f64', 'f64']),
      psqSt: mod.importarFunc('env', 'psqSt', ['i32', 'i32', 'i32', 'f64', 'f64'], []),
      recip: mod.importarFunc('env', 'recip', ['f64'], ['f64']),
      rsqrte: mod.importarFunc('env', 'rsqrte', ['f64'], ['f64']),
    };
    return { imp, ayu };
  }

  function trozo(b) { return { n: b.length, vista: () => b }; }

  function ahora() { return (typeof performance !== 'undefined') ? performance.now() : Date.now(); }

  function comprimirLocales(tipos) {
    const out = [];
    for (const t of tipos) { if (out.length && out[out.length - 1][1] === t) out[out.length - 1][0]++; else out.push([1, t]); }
    return out;
  }

  // ------------------------------------------------------------------ una función
  function emitirFuncion(ctx, fn) {
    // un búfer de trabajo para todas las funciones; cada una se queda con una copia justa
    const c = ctx.buf || (ctx.buf = new Codigo(1 << 16)); c.n = 0;
    const em = new Emisor(ctx, c);
    em.fprf = !!fn.fprf;
    // Reanudación: parámetros 0 (el bloque de entrada) y 1 (su dirección)
    if (fn.entradas) em.nParams = 2;
    const pcEntrada = () => { if (fn.entradas) c.get(1); else c.i32(fn.inicio | 0); };
    const usados = [...fn.usados].sort((a, b) => a - b);
    const wPropio = [...fn.wPropio].sort((a, b) => a - b);
    if (ctx.modo === 'locales') for (const s of usados) em.loc[s] = em.nuevoLocal(tipoRanura(s));
    const L = em.nuevoLocal('i32'), dc = em.nuevoLocal('i32'), tr = em.nuevoLocal('i32');
    em.dc = dc;   // mftb (generador, tiempoBase)
    // prólogo
    for (const s of usados) em.cargarRanura(s);
    c.i32(0); c.mem(O.i32_load, 2, M.ESTADO + M.DC); c.set(dc);
    if (fn.entradas) { c.get(0); c.set(L); }
    // Con Dolphin, una función con coma flotante y MSR[FP] a 0 la empieza Dolphin, que lanza la
    // excepción de FPU no disponible (el sistema guarda y cambia la FPU de cada hilo así).
    if (ctx.dolphin && usados.some((s) => s >= S.F0 && s < S.CR)) {
      c.i32(0); c.mem(O.i32_load, 2, M.ESTADO + M.MSR); c.i32(0x2000); c.op(O.i32_and); c.op(O.i32_eqz); c.si();
      c.i32(0); c.i32(2); c.mem(O.i32_store, 2, M.ESTADO + M.ERR); c.i32(0); pcEntrada(); c.mem(O.i32_store, 2, M.ESTADO + M.PC);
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
    let vivas = null;
    const comprobar = (pc) => {
      em.limpio.clear();
      comprobarTiempo(c, ctx, dc, pausaBucles && (() => {
        if (!vivas) vivas = vivasPorBloque(ctx, fn);
        const v = vivas.get(pc >>> 0);
        for (const s of wPropio) if (!v || ((v[s >>> 5] >>> (s & 31)) & 1)) em.guardarRanura(s);
        c.i32(0); c.i32(4); c.mem(O.i32_store, 2, M.ESTADO + M.ERR);
        c.i32(0); c.i32(pc | 0); c.mem(O.i32_store, 2, M.ESTADO + M.PC);
        c.i32(pc | 0); c.op(O.return);
      }));
    };
    // En la entrada, los locales acaban de salir de la memoria: no hay nada que guardar.
    // Con 'bucles', una hoja corta (sin bucles ni llamadas) no comprueba nada: termina en pocas
    // instrucciones y la pausa o el tiempo los atiende la siguiente comprobación de quien la llamó
    // (su cabecera de bucle, la entrada de otra función o la vuelta al despachador).
    if (!(pausaBucles && fn.hojaCorta)) comprobarTiempo(c, ctx, dc, pausa && (() => {
      c.i32(0); c.i32(4); c.mem(O.i32_store, 2, M.ESTADO + M.ERR); c.i32(0); pcEntrada(); c.mem(O.i32_store, 2, M.ESTADO + M.PC);
      pcEntrada(); c.op(O.return); }));

    const etiquetas = [];   // pila de etiquetas: objetos (o null para bloques internos)
    const prof = (et) => { const i = etiquetas.lastIndexOf(et); if (i < 0) throw new Error('etiqueta'); return etiquetas.length - 1 - i; };
    const abrir = (tipo, et) => { if (tipo === 'loop') c.bucle(); else if (tipo === 'if') c.si(); else c.bloque(); etiquetas.push(et || {}); };
    const cerrar = () => { c.fin(); etiquetas.pop(); };

    const guardarPropios = () => { for (const s of wPropio) em.guardarRanura(s); c.i32(0); c.get(dc); c.mem(O.i32_store, 2, M.ESTADO + M.DC); };
        const salir = (empujaPc) => { guardarPropios(); empujaPc(); c.op(O.return); };
    const salirError = (pc, codigo) => {
      guardarPropios();
      c.i32(0); c.i32(codigo); c.mem(O.i32_store, 2, M.ESTADO + M.ERR);
      c.i32(0); c.i32(pc | 0); c.mem(O.i32_store, 2, M.ESTADO + M.PC);
      c.i32(pc | 0); c.op(O.return);
    };
    // Ir a una dirección que no es de esta función: llamada de cola o vuelta al despachador.
    const irFuera = (dest) => {
      const idx = ctx.indice.get(dest >>> 0);
      const slot = idx === undefined ? ctx.slot.get(dest >>> 0) : undefined;
      guardarPropios();
      if (idx !== undefined) { if (ctx.colas) c.llamarCola(idx); else { c.llamar(idx); c.op(O.return); } }
      else if (slot !== undefined) { c.i32(slot); if (ctx.colasTabla) c.llamarIndCola(ctx.tipoFunc); else { c.llamarInd(ctx.tipoFunc); c.op(O.return); } }
      else { c.i32(dest | 0); c.op(O.return); }
    };

    // --- llamadas
    // Tras una llamada: las ranuras que puede cambiar quedan pendientes de cargar (se cargan antes
    // de la siguiente instrucción que no sea otra llamada; entre llamadas seguidas no hace falta).
    const recargar = (sets) => {
      for (const s of usados) if ((sets === null || sets.has(s)) && em.loc[s] >= 0) { em.pendiente.add(s); em.limpio.delete(s); }
      c.i32(0); c.mem(O.i32_load, 2, M.ESTADO + M.DC); c.set(dc);
    };
    // Al salir a mitad de bloque, las instrucciones que quedan (ya descontadas) se devuelven al
    // contador: las hará otro (el despachador, el intérprete).
    const devolver = (k) => { if (k > 0) { c.get(dc); c.i32(k); c.op(O.i32_add); c.set(dc); } };
    const comprobarVuelta = (ret, resto) => {
      c.tee(tr); c.i32(ret | 0); c.op(O.i32_ne); c.si(); devolver(resto); guardarPropios(); c.get(tr); c.op(O.return); c.fin();
    };
    const llamadaDirecta = (dest, ret, resto) => {
      const idx = ctx.indice.get(dest >>> 0);
      const g = ctx.an.funciones.get(dest >>> 0);
      const slot = idx === undefined ? ctx.slot.get(dest >>> 0) : undefined;   // otro módulo: por la tabla
      if (idx === undefined && slot === undefined && ctx.dinamicas) { llamadaPorMapa(() => c.i32(dest | 0), ret, resto); return; }
      if ((idx === undefined && slot === undefined) || !g) { devolver(resto); salir(() => c.i32(dest | 0)); return; }
      for (const s of wPropio) if (g.rT.has(s) || g.wT.has(s)) em.guardarRanura(s, true);
      c.i32(0); c.get(dc); c.mem(O.i32_store, 2, M.ESTADO + M.DC);
      if (idx !== undefined) c.llamar(idx); else { c.i32(slot); c.llamarInd(ctx.tipoFunc); }
      // Una hoja que conserva LR solo vuelve a otro sitio si se ha pausado; una hoja corta con
      // 'bucles' no se pausa nunca (no comprueba nada).
      const sinComprobar = g.conservaLR && (ctx.pausa === 'no' || (ctx.pausa === 'bucles' && g.hojaCorta));
      if (sinComprobar) c.op(O.drop);
      recargar(g.wT);
      if (!sinComprobar) comprobarVuelta(ret, resto);
    };
    // Llamada por el mapa: el destino lo pone ponerDest (un local o una constante); sin traducir, vuelve con él.
    // Sin saber qué toca la función llamada: se guarda todo y se vuelve a cargar todo
    function llamadaPorMapa(ponerDest, ret, resto) {
      for (const s of wPropio) em.guardarRanura(s, true);
      c.i32(0); c.get(dc); c.mem(O.i32_store, 2, M.ESTADO + M.DC);
      const tidx = em.t('i32'), tpag = em.t('i32');
      buscarMapa(c, ponerDest, tidx, tpag);
      c.tee(tidx); c.op(O.i32_eqz); c.si(); devolver(resto); guardarPropios(); ponerDest(); c.op(O.return); c.fin();   // destino sin traducir
      c.get(tidx); c.llamarInd(ctx.tipoFunc);
      recargar(null);
      comprobarVuelta(ret, resto);
    }
    // Llamada indirecta: el destino está en el local tdest.
    const llamadaIndirecta = (tdest, ret, resto) => llamadaPorMapa(() => c.get(tdest), ret, resto);

    // --- código de un bloque (sin el terminal)
    const cuerpoBloque = (b) => {
      em.limpio.clear();
      if (b.cuenta) { c.get(dc); c.i32(b.cuenta); c.op(O.i32_sub); c.set(dc); }
      const n = b.instrs.length;
      for (let i = 0; i < n; i++) {
        const d = b.instrs[i];
        const esTerm = i === n - 1 && b.term.d === d;
        if (esTerm) break;
        const cl = claseFlujo(d);
        em.liberarTemporales();
        if (cl !== 'llamada' && cl !== 'condll') em.cargarPendientes();
        if (cl === 'llamada' || cl === 'condll') {
          em.W(S.LR, () => c.i32((d.pc + 4) | 0));
          if (cl === 'llamada' || d.destino !== d.pc + 4) llamadaDirecta(d.destino, d.pc + 4, b.cuenta - (i + 1));
        } else if (cl === 'ctrll' || cl === 'retll') {
          const td = em.t('i32');
          em.R(cl === 'ctrll' ? S.CTR : S.LR); c.i32(~3); c.op(O.i32_and); c.set(td);
          em.W(S.LR, () => c.i32((d.pc + 4) | 0));
          llamadaIndirecta(td, d.pc + 4, b.cuenta - (i + 1));
        } else {
          // Con Dolphin, mtmsr que activa las interrupciones (MSR[EE]) con una externa pendiente (decrementador,
          // externa o monitor): la hace Dolphin, que la atiende en ese punto, como su intérprete.
          if (ctx.dolphin && M.EXC && d.n === 'mtmsr') {
            em.R(d.rd); c.i32(0x8000); c.op(O.i32_and); c.si();
            c.i32(0); c.mem(O.i32_load, 2, M.EXC); c.i32(0x105); c.op(O.i32_and); c.si();
            devolver(b.cuenta - i); salirError(d.pc, 2);
            c.fin(); c.fin();
          }
          if (!em.instr(d)) {
            ctx.estad.noSoportadas++;
            devolver(b.cuenta - i);
            salirError(d.pc, 2);
          }
        }
        ctx.estad.instrucciones++;
      }
    };

    // --- terminal de un bloque; irA(dest, final) salta a otra dirección
    const terminal = (b, irA) => {
      const t = b.term;
      em.liberarTemporales();
      em.cargarPendientes();
      // Bucle de espera (como el «idle skip» de Dolphin): al volver a su principio, el resto de
      // la rebanada pasa sin trabajo y sale a Dolphin con ERR 5 (CoreTiming::Idle).
      const espera = ctx.dolphin && (t.tipo === 'salto' || t.tipo === 'cond') && t.destino === b.inicio && esEspera(b);
      if (espera) ctx.estad.esperas = (ctx.estad.esperas || 0) + 1;
      const volver = (dest, final) => { if (espera && dest === b.inicio) salirError(b.inicio, 5); else irA(dest, final); };
      switch (t.tipo) {
        case 'salto': volver(t.destino, true); return;
        case 'cond':
          em.condicion(t.d.bo, t.d.bi, true);
          abrir('if'); volver(t.destino, false); cerrar();
          irA(t.sigue, true); return;
        case 'ret': case 'retcond': {
          if (t.tipo === 'retcond') { em.condicion(t.d.bo, t.d.bi, true); abrir('if'); }
          salir(() => { em.R(S.LR); c.i32(~3); c.op(O.i32_and); });
          if (t.tipo === 'retcond') { cerrar(); irA(t.sigue, true); }
          return;
        }
        case 'ctr': case 'ctrcond': {
          if (t.tipo === 'ctrcond') { em.condicion(t.d.bo, t.d.bi, true); abrir('if'); }
          const tdest = em.t('i32');
          em.R(S.CTR); c.i32(~3); c.op(O.i32_and); c.set(tdest);
          const destinos = t.destinos.filter((x) => fn.porDir.has(x));
          if (destinos.length) {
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
        case 'error': ctx.estad.noSoportadas++; devolver(1); salirError(t.d.pc, 2); return;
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
    // (sin cierres sobre este ámbito: retendrían la función materializada y el emisor)
    // El código es una vista del búfer de trabajo: definir() lo copia antes de la siguiente función.
    return { locales: em.locales.slice(), codigo: trozo(c.b.subarray(0, c.n)) };
  }

  // Ranuras vivas a la entrada de cada bloque (análisis hacia atrás). Las salidas de la función,
  // las llamadas y lo que no se sabe traducir cuentan como que lo leen todo.
  function vivasPorBloque(ctx, fn) {
    const B = fn.bloques, n = B.length, W4 = 4;
    const em = new Emisor(Object.assign({}, ctx, { modo: 'memoria' }), new Codigo(256));
    const todo = new Uint32Array(W4).fill(0xFFFFFFFF);
    const lee = new Set(), escribe = new Set();
    em.lee = lee; em.escribe = escribe;
    const grabar = (f) => { lee.clear(); escribe.clear(); em.c.n = 0; em.liberarTemporales(); return f(); };
    // por bloque: sucesores internos, si sale y una función que pasa las vivas de la salida a la entrada
    const sucs = [], sale = new Uint8Array(n), pasos = [];
    for (let i = 0; i < n; i++) {
      const b = B[i], t = b.term;
      sucs.push(b.sucs.map((x) => fn.porDir.get(x >>> 0)).filter((j) => j !== undefined));
      if (t.tipo !== 'salto' && t.tipo !== 'cond' || b.sucs.some((x) => !fn.porDir.has(x >>> 0))) sale[i] = 1;
      const p = [];   // de atrás adelante: null = todo vivo, si no [lee, escribe]
      const fija = () => [new Set(lee), new Set(escribe)];
      if (t.tipo === 'cond' || t.tipo === 'retcond' || t.tipo === 'ctrcond') p.push(grabar(() => { em.condicion(t.d.bo, t.d.bi, true); return fija(); }));
      for (let k = b.instrs.length - 1; k >= 0; k--) {
        const d = b.instrs[k];
        if (k === b.instrs.length - 1 && t.d === d) continue;
        const cl = G.ppc.claseFlujo(d);
        if (cl) { p.push(null); continue; }
        p.push(grabar(() => (em.instr(d) ? fija() : null)));
      }
      pasos.push(p);
    }
    em.lee = em.escribe = null;
    const vin = B.map(() => new Uint32Array(W4));
    let cambio = true;
    const v = new Uint32Array(W4);
    while (cambio) {
      cambio = false;
      for (let i = n - 1; i >= 0; i--) {
        if (sale[i]) v.set(todo); else v.fill(0);
        for (const j of sucs[i]) for (let w = 0; w < W4; w++) v[w] |= vin[j][w];
        for (const x of pasos[i]) {
          if (x === null) { v.set(todo); continue; }
          for (const s of x[1]) v[s >>> 5] &= ~(1 << (s & 31));
          for (const s of x[0]) v[s >>> 5] |= 1 << (s & 31);
        }
        for (let w = 0; w < W4; w++) if (v[w] !== vin[i][w]) { vin[i].set(v); cambio = true; break; }
      }
    }
    const m = new Map();
    B.forEach((b, i) => m.set(b.inicio >>> 0, vin[i]));
    return m;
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

  function comprobarTiempo(c, ctx, dc, salirPausa) {
    if (ctx.dolphin) {   // con Dolphin: se acabó la rebanada, a Dolphin (eventos e interrupciones)
      if (!salirPausa) return;
      c.get(dc); c.i32(0); c.op(O.i32_le_s); c.si();
      c.i32(0); c.get(dc); c.mem(O.i32_store, 2, M.ESTADO + M.DC);
      salirPausa(); c.fin();
      return;
    }
    c.get(dc); c.i32(0); c.op(O.i32_le_s); c.si();
    c.i32(0); c.get(dc); c.mem(O.i32_store, 2, M.ESTADO + M.DC);
    c.llamar(ctx.imp.tiempo);
    c.i32(0); c.mem(O.i32_load, 2, M.ESTADO + M.DC); c.set(dc);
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
    const bs32 = (c, t) => { c.tee(t); c.i32(8); c.op(O.i32_rotl); c.i32(0x00FF00FF); c.op(O.i32_and); c.get(t); c.i32(8); c.op(O.i32_rotr); c.i32(0xFF00FF00 | 0); c.op(O.i32_and); c.op(O.i32_or); };
    const bs16 = (c, t) => { c.tee(t); c.i32(0xFF); c.op(O.i32_and); c.i32(8); c.op(O.i32_shl); c.get(t); c.i32(8); c.op(O.i32_shr_u); c.op(O.i32_or); };
    // hwL(ea, bytes) -> valor y hwE(ea, valor, bytes) (v0.81.13): la caché bloqueada y la tubería de órdenes como
    // las hace Dolphin (MMU::ReadFromHardware y WriteToHardware, GPFifoManager::Write); lo demás, a Dolphin
    if (ayu.hwL !== undefined) {
      const L1 = M.L1 >>> 0, L1T = M.L1TAM >>> 0, FP = M.FIFO_PTR >>> 0, FB = M.FIFO_BASE >>> 0;
      const enL1 = (c, EA, D) => { c.get(EA); c.i32(0xE0000000 | 0); c.op(O.i32_sub); c.tee(D); c.i32(L1T | 0); c.op(O.i32_lt_u); };
      {
        const c = new Codigo();
        const EA = 0, B = 1, D = 2, T = 3;
        if (L1T) {
          enL1(c, EA, D);
          c.si();
          c.get(B); c.i32(4); c.op(O.i32_eq); c.si(); c.get(D); c.mem(O.i32_load, 0, L1); bs32(c, T); c.op(O.return); c.fin();
          c.get(B); c.i32(2); c.op(O.i32_eq); c.si(); c.get(D); c.mem(O.i32_load16_u, 0, L1); bs16(c, T); c.op(O.return); c.fin();
          c.get(D); c.mem(O.i32_load8_u, 0, L1); c.op(O.return);
          c.fin();
        }
        c.get(EA); c.get(B); c.llamar(real.mmioL);
        c.fin();
        mod.definir(ayu.hwL, [[2, 'i32']], c);
      }
      {
        const c = new Codigo();
        const EA = 0, V = 1, B = 2, P = 3, T = 4, D = 5;
        if (FP) {
          // la tubería: los bytes en orden de la consola donde dice gather_pipe_ptr, que avanza; con 32 o más, Dolphin
          c.get(EA); c.i32(0xFFFFF000 | 0); c.op(O.i32_and); c.i32(0xCC008000 | 0); c.op(O.i32_eq);
          c.get(B); c.i32(4); c.op(O.i32_le_u); c.op(O.i32_and);
          c.si();
          c.i32(0); c.mem(O.i32_load, 2, FP); c.set(P);
          c.get(B); c.i32(4); c.op(O.i32_eq);
          c.si(); c.get(P); c.get(V); bs32(c, T); c.mem(O.i32_store, 0, 0);
          c.sino();
          c.get(B); c.i32(2); c.op(O.i32_eq);
          c.si(); c.get(P); c.get(V); c.i32(0xFFFF); c.op(O.i32_and); bs16(c, T); c.mem(O.i32_store16, 0, 0);
          c.sino(); c.get(P); c.get(V); c.mem(O.i32_store8, 0, 0);
          c.fin();
          c.fin();
          c.i32(0); c.get(P); c.get(B); c.op(O.i32_add); c.tee(P); c.mem(O.i32_store, 2, FP);
          c.get(P); c.i32(FB | 0); c.op(O.i32_sub); c.i32(32); c.op(O.i32_ge_u); c.si(); c.llamar(real.fifo); c.fin();
          c.op(O.return);
          c.fin();
        }
        if (L1T) {
          enL1(c, EA, D);
          c.si();
          c.get(B); c.i32(4); c.op(O.i32_eq); c.si(); c.get(D); c.get(V); bs32(c, T); c.mem(O.i32_store, 0, L1); c.op(O.return); c.fin();
          c.get(B); c.i32(2); c.op(O.i32_eq); c.si(); c.get(D); c.get(V); c.i32(0xFFFF); c.op(O.i32_and); bs16(c, T); c.mem(O.i32_store16, 0, L1); c.op(O.return); c.fin();
          c.get(B); c.i32(1); c.op(O.i32_eq); c.si(); c.get(D); c.get(V); c.mem(O.i32_store8, 0, L1); c.op(O.return); c.fin();
          // dcbz (32 bytes, alineados)
          c.get(B); c.i32(32); c.op(O.i32_eq); c.si();
          for (let k = 0; k < 32; k += 8) { c.get(D); c.i64(0); c.mem(O.i64_store, 0, L1 + k); }
          c.op(O.return); c.fin();
          c.fin();
        }
        c.get(EA); c.get(V); c.get(B); c.llamar(real.mmioE);
        c.fin();
        mod.definir(ayu.hwE, [[3, 'i32']], c);
      }
    }
    // psqL(ea, gqr, w) -> (ps0, ps1)
    {
      const c = new Codigo();
      const EA = 0, GQ = 1, W = 2, A = 3, TI = 4, T = 5, I0 = 6, I1 = 7, MM = 8, ESC = 9, P0 = 10, P1 = 11;
      c.get(EA); c.i32(M.RAM_MASK); c.op(O.i32_and); c.set(A);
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
      c.get(A); c.mem(O.i32_load, 2, M.RAM); bs32(c, T); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32);
      c.f64c(1); c.get(A); c.mem(O.i32_load, 2, M.RAM + 4); bs32(c, T); c.op(O.f32_reinterpret_i32); c.op(O.f64_promote_f32);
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
        c.get(TI); c.i32(4); c.op(O.i32_eq); c.si(0x7F); c.get(A); c.mem(O.i32_load8_u, 0, M.RAM + off);
        c.sino(); c.get(TI); c.i32(6); c.op(O.i32_eq); c.si(0x7F); c.get(A); c.mem(O.i32_load8_s, 0, M.RAM + off);
        c.sino(); c.get(A); c.mem(O.i32_load16_u, 1, M.RAM + 2 * off); bs16(c, T);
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
      c.get(EA); c.i32(M.RAM_MASK); c.op(O.i32_and); c.set(A);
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
      c.get(A); c.get(V0); c.op(O.i64_reinterpret_f64); c.i32(1); c.llamar(ayu.cvt); bs32(c, T); c.mem(O.i32_store, 2, M.RAM);
      c.get(W); c.op(O.i32_eqz); c.si();
      c.get(A); c.get(V1); c.op(O.i64_reinterpret_f64); c.i32(1); c.llamar(ayu.cvt); bs32(c, T); c.mem(O.i32_store, 2, M.RAM + 4);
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
        c.mem(O.i32_store16, 1, M.RAM + 2 * k);
        if (mmio) c.fin();
        c.sino();
        if (mmio) { c.get(MM); c.si(); c.get(EA); if (k) { c.i32(k); c.op(O.i32_add); } q(v); c.i32(1); c.llamar(imp.mmioE); c.sino(); }
        c.get(A); q(v); c.mem(O.i32_store8, 0, M.RAM + k);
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
    const sinTraducir = () => { c.i32(0); c.i32(3); c.mem(O.i32_store, 2, M.ESTADO + M.ERR); c.i32(0); c.get(PC); c.mem(O.i32_store, 2, M.ESTADO + M.PC); c.get(PC); c.op(O.return); };
    buscarMapa(c, () => c.get(PC), OFF, PAG); c.tee(IX); c.op(O.i32_eqz); c.si(); sinTraducir(); c.fin();
    c.get(IX); c.llamarInd(ctx.tipoFunc); c.set(PC);
    c.i32(0); c.mem(O.i32_load, 2, M.ESTADO + M.ERR); c.si(); c.get(PC); c.op(O.return); c.fin();
    c.br(0);
    c.fin();
    c.op(O.unreachable);
    c.fin();
    mod.definir(idx, [[3, 'i32']], c);
  }

  G.traductor = { traducir, continuacion, reanudacion, reanudaciones, reubicar, ponerEnMapa, leerMapa, MAPA_BASE, MAPA_TAM };
})(globalThis.GC || (globalThis.GC = {}));
