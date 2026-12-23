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
