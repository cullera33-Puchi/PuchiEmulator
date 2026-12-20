'use strict';
// Prueba de GameCube: traduce un programa de prueba propio (DOL) a WebAssembly y lo ejecuta, o lo
// ejecuta con el intérprete de referencia. Un hilo nuevo por medida, que la página termina al acabar.
// El traductor y el intérprete (motor/) son los de scripts/gc_prueba, copiados por pagina.sh.

// El intérprete está escrito como módulo de CommonJS
self.module = { exports: {} };
self.require = function () { throw new Error('require'); };
self.require.main = null;
importScripts(
  'motor/wasm.js', 'motor/ppc.js', 'motor/generador.js', 'motor/analisis.js', 'motor/traductor.js',
  'motor/ayudas_wasm.js', 'motor/entorno.js', 'motor/interprete.js',
);
GC.Gekko = self.module.exports.Gekko;

async function leer(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(url + ': ' + r.status);
  return new Uint8Array(await r.arrayBuffer());
}

self.onmessage = async (e) => {
  const { tipo, url, repeticiones, opciones } = e.data;
  try {
    const dol = await leer(url);
    if (tipo === 'interprete') {
      const cpu = new GC.Gekko();
      const info = self.module.exports.cargarDol(dol, cpu.ram);
      cpu.pc = info.entrada | 0;
      const t = performance.now();
      const estado = cpu.ejecutar(2e10);
      const ms = performance.now() - t;
      self.postMessage({ ok: true, ms, instrucciones: cpu.instrucciones, estado, res: cpu.resultados() });
      return;
    }
    // Traductor. Con el modo de un juego: pausa en las entradas de función y en los bucles, y una
    // petición de pausa cada 400 porciones de 20.000 instrucciones (unas 60 por segundo a 486 MHz).
    const r = GC.entorno.ejecutar(dol, {
      repeticiones: repeticiones || 5, respaldo: GC.Gekko, pausarCada: 400, ...(opciones || {}),
    });
    self.postMessage({
      ok: true, traduccion: r.traduccion, bytesModulo: r.bytesModulo, compilarMs: r.compilarMs,
      instanciarMs: r.instanciarMs, funciones: r.funciones,
      ejecuciones: r.ejecuciones.map((x) => ({
        ms: x.ms, instrucciones: x.instrucciones, interpretadas: x.interpretadas, pausas: x.pausas,
        fin: x.fin, err: x.err, res: x.res,
      })),
    });
  } catch (err) {
    self.postMessage({ ok: false, error: String((err && err.stack) || err) });
  }
};
