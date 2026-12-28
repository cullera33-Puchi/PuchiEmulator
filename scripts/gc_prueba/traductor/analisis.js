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
