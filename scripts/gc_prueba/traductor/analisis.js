'use strict';
// Análisis del programa entero: descubre las funciones, sus bloques básicos, las tablas de
// saltos (switch) y lo que lee y escribe cada función (para no guardar y cargar registros de
// más en las llamadas).
(function (G) {
  const { decodificar, claseFlujo, siempre } = G.ppc;

  // Conjunto de ranuras (0..127) en cuatro palabras: con 40.000 funciones, los Set de antes
  // ocupaban cientos de MB.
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
          if (a !== inicio && (E.has(a) || (ext && (a < tLo || a >= tHi) && ext(a)))) { lideres.add(o); break; }   // otra función: llamada de cola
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

    // --- constantes de código que apuntan al texto (lis + addi/ori): punteros a funciones
    function constantesDeCodigo(fn, salida) {
      for (const b of fn.bloques) {
        const ins = b.instrs;
        for (let i = 0; i < ins.length; i++) {
          const d = ins[i];
          if (d.n !== 'addis' || d.ra !== 0) continue;
          const r = d.rd;
          for (let j = i + 1; j < Math.min(ins.length, i + 8); j++) {
            const e = ins[j];
            if ((e.n === 'addi' || e.n === 'addic') && e.ra === r) { salida.push(((d.uimm << 16) + e.simm) >>> 0); break; }
            if (e.n === 'ori' && e.rd === r) { salida.push(((d.uimm << 16) | e.uimm) >>> 0); break; }
            if ((e.n === 'addis' || e.n === 'addi') && e.rd === r) break;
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
          for (const b of fn.bloques) if (b.term.tipo === 'ctr' || b.term.tipo === 'ctrcond') ctr.push(b.term.d.pc, baseTablaEnBloque(b));
          constantesDeCodigo(fn, tomadas);
          resumen.set(e, ctr.length || tomadas.length ? { ctr, tomadas } : SIN_NADA);
          for (const t of fn.llamadas) if (enTexto(t) && !E.has(t) && !(ext && ext(t))) { E.add(t); nuevos.push(t); }
        }
        pend = nuevos;
      }
      // tablas de saltos de los bctr
      let cambio = false;
      const reclamados = new Set();
      for (const r of resumen.values()) for (let i = 0; i < r.ctr.length; i += 2) {
        const a = r.ctr[i], base = r.ctr[i + 1];
        const cand = new Set();
        if (base !== null && palabraTabla.has(base)) for (const e of palabraTabla.get(base).entradas) cand.add(e);
        // tabla con el caso que sigue al bctr: solo el tramo contiguo de casos posteriores al bctr
        // (las tablas vecinas en los datos se juntan al escanearlas)
        for (const t of (tablaQueContiene.get(a + 4) || [])) {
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
      em.lee = lee; em.escribe = escribe;
      for (const b of fn.bloques) {
        if (b.inicio < min) min = b.inicio;
        if (b.fin > max) max = b.fin;
        for (const d of b.instrs) {
          em.c.n = 0;
          const cl = claseFlujo(d);
          if (cl === 'llamada' || cl === 'condll') { escribe.add(S.LR); if (cl === 'llamada' || d.destino !== d.pc + 4) callees.add(d.destino); continue; }
          if (cl === 'ctrll') { lee.add(S.CTR); escribe.add(S.LR); indirecta = true; continue; }
          if (cl === 'retll') { lee.add(S.LR); escribe.add(S.LR); indirecta = true; continue; }
          if (cl) continue;   // terminales: abajo
          if (d.n === 'mcrfs') fprf = true;
          if (d.n === 'mffs') conMffs = true;
          if (d.n === 'mtfsf') conMtfsf = true;
          if (d.n === '?' ) continue;
          if (opciones.dolphin && d.n === 'mtmsr') saleDolphin = true;
          if (!em.instr(d)) noSoportadas++;
        }
        const t = b.term;
        em.c.n = 0;
        if (t.tipo === 'cond' || t.tipo === 'retcond' || t.tipo === 'ctrcond') em.condicion(t.d.bo, t.d.bi, true);
        if (t.tipo === 'ret' || t.tipo === 'retcond') lee.add(S.LR);
        if (t.tipo === 'ctr' || t.tipo === 'ctrcond') { lee.add(S.CTR); indirecta = true; }   // puede salir al despachador
        if (t.tipo === 'error' || t.tipo === 'parar') puedeFallar = true;
        for (const s of b.sucs) if (fn.porDir.has(s)) { if (s <= b.inicio) bucle = true; } else { puedeFallar = true; if (E.has(s) || X.has(s) || (ext && ext(s))) callees.add(s); else indirecta = true; }
      }
      if (conMffs && !conMtfsf) fprf = true;
      const usados = lee.copia(); usados.unir(escribe);
      if (opciones.dolphin && (usados.w1 !== 0 || usados.w2 !== 0)) saleDolphin = true;   // F0 y F1: ranuras 32 a 95
      funciones.set(e, { inicio: e, min, max, rPropio: lee, wPropio: escribe, usados, callees: [...callees], indirecta,
        puedeFallar: puedeFallar || noSoportadas > 0, saleDolphin, fprf, rT: lee.copia(), wT: escribe.copia(), todo: indirecta, conservaLR: false, bucle });
    }
    em.lee = em.escribe = null;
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

    return { funciones, rondas, materializar, funcionDe, enTexto };
  }

  G.analisis = { analizar, Bits };
})(globalThis.GC || (globalThis.GC = {}));
