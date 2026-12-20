'use strict';
// Prueba de GameCube en el iPhone (v0.80.0): velocidad del procesador traducido a WebAssembly con
// programas de prueba propios (scripts/gc_prueba), el intérprete para comparar con el servidor y la
// traducción de un programa grande. Con ?corto=1, los programas cortos (pruebas de navegador).
(function () {
  const CORTO = new URLSearchParams(location.search).has('corto');
  const GEKKO_MIPS = 486;
  const CLAVE = 'puchiemulator-prueba-gc';
  const PROGRAMAS = [
    ['enteros', 'Enteros'],
    ['memoria', 'Memoria'],
    ['flotante', 'Coma flotante'],
    ['emparejados', 'Operaciones por pares (3D)'],
    ['llamadas', 'Llamadas a funciones'],
    ['bloques', '2.500 funciones distintas'],
    ['mixto', 'Mezcla'],
  ];
  // Intérprete de referencia en el servidor, con el motor de Safari (millones de instrucciones por segundo)
  const SERVIDOR_INTERPRETE = { enteros: 86.6, memoria: 70.9, flotante: 12.4, emparejados: 34.9, llamadas: 74.9, bloques: 75.2, mixto: 76.6 };
  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 0) => (typeof n === 'number' && isFinite(n) ? n.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d }) : '?');
  // Millones de instrucciones por segundo (un programa corto puede tardar menos de lo que mide el reloj)
  const mipsDe = (instrucciones, ms) => instrucciones / Math.max(ms, 0.01) / 1000;
  const mediana = (l) => { const s = [...l].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  let resultados = {};
  try { resultados = JSON.parse(localStorage.getItem(CLAVE) || '{}') || {}; } catch { resultados = {}; }
  if (resultados.corto !== CORTO) resultados = { corto: CORTO };
  function guardar() { try { localStorage.setItem(CLAVE, JSON.stringify(resultados)); } catch { /* sin almacenamiento */ } }

  function fila(lista, nombre, detalle, valor, clase) {
    const f = document.createElement('div'); f.className = 'fila';
    const n = document.createElement('span'); n.className = 'nombre'; n.textContent = nombre;
    if (detalle) { const d = document.createElement('span'); d.className = 'detalle'; d.textContent = detalle; n.appendChild(d); }
    const v = document.createElement('span'); v.className = 'valor' + (clase ? ' ' + clase : ''); v.textContent = valor;
    f.append(n, v); $(lista).appendChild(f); return f;
  }

  let esperado = null;
  async function cargarEsperado() {
    if (!esperado) esperado = await (await fetch('programas/esperado.json', { cache: 'no-store' })).json();
    return esperado;
  }
  const url = (p) => 'programas/' + p + (CORTO ? '_corto' : '') + '.dol';
  function sumasBien(p, res) {
    const e = CORTO ? esperado[p].corto : esperado[p];
    return !!res && res.fin && JSON.stringify(res.sumas) === JSON.stringify(e.sumas);
  }

  // Un hilo nuevo por medida
  function medir(datos) {
    return new Promise((resolver) => {
      const w = new Worker('medir.worker.js');
      w.onmessage = (e) => { w.terminate(); resolver(e.data); };
      w.onerror = (e) => { w.terminate(); resolver({ ok: false, error: e.message || 'el hilo ha fallado' }); };
      w.postMessage(datos);
    });
  }

  function pintarAparato() {
    $('aparato').textContent = '';
    fila('aparato', 'Navegador', navigator.userAgent, '');
    fila('aparato', 'Núcleos', '', String(navigator.hardwareConcurrency || '?'));
    fila('aparato', 'Aplicación instalada', '', matchMedia('(display-mode: standalone)').matches ? 'Sí' : 'No');
  }

  function pintar() {
    for (const id of ['traductor', 'interprete', 'grande']) $(id).textContent = '';
    for (const [p, nombre] of PROGRAMAS) {
      const t = resultados.traductor && resultados.traductor[p];
      if (t) {
        if (!t.ok) fila('traductor', nombre, t.error, 'Falla', 'mal');
        else {
          const bien = t.bien;
          fila('traductor', nombre,
            `${fmt(t.mipsCaliente)} millones de instrucciones por segundo; en frío, ${fmt(t.pctFrio)} %. Traducción ${fmt(t.traduccionMs)} ms.` +
            (bien ? '' : ' Resultado distinto del esperado.'),
            `${fmt(t.pctCaliente)} %`, bien ? (t.pctCaliente >= 100 ? 'bien' : 'aviso') : 'mal');
        }
      }
      const i = resultados.interprete && resultados.interprete[p];
      if (i) {
        if (!i.ok) fila('interprete', nombre, i.error, 'Falla', 'mal');
        else fila('interprete', nombre, `${fmt(i.mips, 1)} millones de instrucciones por segundo` + (i.bien ? '' : '. Resultado distinto del esperado.'),
          i.vecesServidor ? `${fmt(i.vecesServidor, 1)} veces el servidor` : '', i.bien ? '' : 'mal');
      }
    }
    const g = resultados.grande;
    if (g) {
      if (g.estado === 'empezada') fila('grande', 'Programa grande', 'La página se cerró mientras se traducía: falta memoria.', 'Se cerró', 'mal');
      else if (!g.ok) fila('grande', 'Programa grande', g.error, 'Falla', 'mal');
      else fila('grande', 'Programa grande',
        `Traducción ${fmt(g.traduccionMs)} ms, compilación ${fmt(g.compilarMs)} ms, módulo de ${fmt(g.bytesModulo / 1048576, 1)} MB. ${g.bien ? 'Resultado correcto.' : 'Resultado distinto del esperado.'}`,
        g.bien ? 'Bien' : 'Mal', g.bien ? 'bien' : 'mal');
    }
  }

  async function medirTodo() {
    const b = $('medir'); b.disabled = true;
    await cargarEsperado();
    resultados.traductor = {}; resultados.interprete = {}; pintar();
    resultados.fecha = new Date().toISOString();
    for (const [p, nombre] of PROGRAMAS) {
      b.textContent = `Midiendo: ${nombre}…`;
      const r = await medir({ tipo: 'traductor', url: url(p), repeticiones: 5 });
      if (r.ok) {
        const ej = r.ejecuciones;
        const mips = ej.map((x) => mipsDe(x.instrucciones, x.ms));
        const caliente = mediana(mips.slice(1)), frio = mips[0];
        resultados.traductor[p] = {
          ok: true, bien: ej.every((x) => sumasBien(p, x.res)), traduccionMs: r.traduccion.total, compilarMs: r.compilarMs,
          bytesModulo: r.bytesModulo, mipsCaliente: caliente, mipsFrio: frio,
          pctCaliente: (100 * caliente) / GEKKO_MIPS, pctFrio: (100 * frio) / GEKKO_MIPS,
          ms: ej.map((x) => +x.ms.toFixed(1)), instrucciones: ej[0].instrucciones,
          interpretadas: ej[0].interpretadas, pausas: ej[0].pausas,
        };
      } else resultados.traductor[p] = { ok: false, error: r.error };
      guardar(); pintar();
    }
    for (const [p, nombre] of PROGRAMAS) {
      b.textContent = `Intérprete: ${nombre}…`;
      const r = await medir({ tipo: 'interprete', url: url(p) });
      if (r.ok) {
        const mips = mipsDe(r.instrucciones, r.ms);
        resultados.interprete[p] = {
          ok: true, bien: sumasBien(p, r.res), ms: +r.ms.toFixed(1), mips,
          vecesServidor: CORTO ? null : mips / SERVIDOR_INTERPRETE[p],
        };
      } else resultados.interprete[p] = { ok: false, error: r.error };
      guardar(); pintar();
    }
    b.textContent = 'Medir otra vez'; b.disabled = false;
  }

  async function medirGrande() {
    const b = $('medir-grande'); b.disabled = true; b.textContent = 'Traduciendo el programa grande…';
    resultados.grande = { estado: 'empezada' }; guardar();
    $('grande').textContent = '';
    fila('grande', 'Programa grande', 'Traduciendo…', '');
    const nombre = CORTO ? 'escala_10000' : 'escala_40000';
    const r = await medir({ tipo: 'traductor', url: 'programas/' + nombre + '.dol', repeticiones: 1 });
    if (r.ok) {
      const esp = (await cargarEsperado())[nombre];
      const x = r.ejecuciones[0];
      resultados.grande = {
        ok: true, programa: nombre, traduccionMs: r.traduccion.total, compilarMs: r.compilarMs, bytesModulo: r.bytesModulo,
        funciones: r.funciones, ejecucionMs: x.ms, instrucciones: x.instrucciones,
        bien: !!esp && x.res.fin && JSON.stringify(x.res.sumas) === JSON.stringify(esp.sumas),
      };
    } else resultados.grande = { ok: false, error: r.error };
    guardar(); pintar();
    b.textContent = 'Probar otra vez'; b.disabled = false;
  }

  $('medir').addEventListener('click', () => { medirTodo().catch((e) => alert(String(e))); });
  $('medir-grande').addEventListener('click', () => { medirGrande().catch((e) => alert(String(e))); });
  $('copiar').addEventListener('click', async () => {
    const texto = 'Prueba de GameCube\n' + JSON.stringify({
      navegador: navigator.userAgent, nucleos: navigator.hardwareConcurrency,
      instalada: matchMedia('(display-mode: standalone)').matches, ...resultados,
    }, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(2) : v));
    try { await navigator.clipboard.writeText(texto); $('copiado').textContent = 'Copiado. Pégalo en el chat.'; }
    catch { $('copiado').textContent = texto; }
  });
  pintarAparato();
  cargarEsperado().then(pintar, () => {});
})();
