'use strict';
// Extraer el código de un disco de GameCube del usuario (v0.80.0, petición del usuario): main.dol y los
// módulos .rel, en un .zip para mandarlo por el chat. Se lee en el iPhone por trozos, sin cargar el disco
// entero; nada sale del iPhone salvo lo que el usuario comparta. Admite la imagen sin comprimir (ISO o GCM)
// y CISO; RVZ, WIA y GCZ hay que pasarlos antes a ISO (Dolphin: Convertir archivo).
(function () {
  const $ = (id) => document.getElementById(id);
  const MAGIA_GC = 0xC2339F3D;

  // Lector de la imagen: leer(pos, n) devuelve un Uint8Array con los bytes del disco
  async function abrirImagen(fichero) {
    const cab = new Uint8Array(await fichero.slice(0, 0x8000).arrayBuffer());
    const txt = String.fromCharCode(...cab.subarray(0, 4));
    if (txt === 'RVZ\x01' || txt === 'WIA\x01') throw new Error('El disco está en RVZ o WIA. Pásalo a ISO en Dolphin (botón derecho, Convertir archivo, formato ISO) y vuelve a probar.');
    if (new DataView(cab.buffer).getUint32(0, true) === 0xB10BC001) throw new Error('El disco está en GCZ. Pásalo a ISO en Dolphin (botón derecho, Convertir archivo, formato ISO) y vuelve a probar.');
    if (txt === 'CISO') {
      // CISO: bloques del tamaño de la cabecera; un mapa de 1 byte por bloque dice si está en el fichero
      const dv = new DataView(cab.buffer);
      const tamBloque = dv.getUint32(4, true);
      const mapa = cab.subarray(8, 0x8000);
      const posBloque = new Int32Array(mapa.length);
      let n = 0;
      for (let i = 0; i < mapa.length; i++) posBloque[i] = mapa[i] ? n++ : -1;
      return async (pos, tam) => {
        const sal = new Uint8Array(tam);
        let hecho = 0;
        while (hecho < tam) {
          const p = pos + hecho, b = Math.floor(p / tamBloque), dentro = p % tamBloque;
          const cuanto = Math.min(tam - hecho, tamBloque - dentro);
          if (b < posBloque.length && posBloque[b] >= 0) {
            const ini = 0x8000 + posBloque[b] * tamBloque + dentro;
            sal.set(new Uint8Array(await fichero.slice(ini, ini + cuanto).arrayBuffer()), hecho);
          }
          hecho += cuanto;
        }
        return sal;
      };
    }
    return async (pos, tam) => new Uint8Array(await fichero.slice(pos, pos + tam).arrayBuffer());
  }

  function tamDol(cab) {
    const dv = new DataView(cab.buffer, cab.byteOffset);
    let fin = 0x100;
    for (let i = 0; i < 18; i++) {
      const off = dv.getUint32(i * 4), tam = dv.getUint32(0x90 + i * 4);
      if (tam) fin = Math.max(fin, off + tam);
    }
    return fin;
  }

  // Lista de ficheros del disco (FST): [{ ruta, pos, tam }]
  async function listaFicheros(leer) {
    const disco = await leer(0, 0x440);
    const dv = new DataView(disco.buffer);
    if (dv.getUint32(0x1C) !== MAGIA_GC) throw new Error('No parece un disco de GameCube.');
    const id = String.fromCharCode(...disco.subarray(0, 6));
    const nombre = new TextDecoder('shift_jis').decode(disco.subarray(0x20, 0x60)).replace(/\0.*$/s, '').trim();
    const posDol = dv.getUint32(0x420), posFst = dv.getUint32(0x424), tamFst = dv.getUint32(0x428);
    const fst = await leer(posFst, tamFst);
    const fv = new DataView(fst.buffer);
    const total = fv.getUint32(8);
    const cadenas = total * 12;
    const leerNombre = (o) => { let f = cadenas + o; const ini = f; while (f < fst.length && fst[f]) f++; return new TextDecoder('shift_jis').decode(fst.subarray(ini, f)); };
    const ficheros = [];
    const pila = [{ fin: total, ruta: '' }];
    for (let i = 1; i < total; i++) {
      while (pila.length > 1 && i >= pila[pila.length - 1].fin) pila.pop();
      const w0 = fv.getUint32(i * 12), w1 = fv.getUint32(i * 12 + 4), w2 = fv.getUint32(i * 12 + 8);
      const n = leerNombre(w0 & 0xFFFFFF);
      const ruta = pila[pila.length - 1].ruta + n;
      if (w0 >>> 24) pila.push({ fin: w2, ruta: ruta + '/' });
      else ficheros.push({ ruta, pos: w1, tam: w2 });
    }
    const cabDol = await leer(posDol, 0x100);
    return { id, nombre, dol: { ruta: 'main.dol', pos: posDol, tam: tamDol(cabDol) }, ficheros };
  }

  // ---- .zip sin comprimir (los .rel y el .dol apenas se comprimen y así no hace falta ninguna biblioteca)
  const TABLA_CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  function crc32(d) { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = TABLA_CRC[(c ^ d[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(entradas) {
    const enc = new TextEncoder(), partes = [], central = [];
    let pos = 0;
    for (const { nombre, datos } of entradas) {
      const n = enc.encode(nombre), crc = crc32(datos);
      const l = new DataView(new ArrayBuffer(30));
      l.setUint32(0, 0x04034B50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x800, true);
      l.setUint32(14, crc, true); l.setUint32(18, datos.length, true); l.setUint32(22, datos.length, true); l.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014B50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true);
      c.setUint32(16, crc, true); c.setUint32(20, datos.length, true); c.setUint32(24, datos.length, true); c.setUint16(28, n.length, true);
      c.setUint32(42, pos, true);
      partes.push(new Uint8Array(l.buffer), n, datos); central.push(new Uint8Array(c.buffer), n);
      pos += 30 + n.length + datos.length;
    }
    const tamCentral = central.reduce((s, x) => s + x.length, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054B50, true); fin.setUint16(8, entradas.length, true); fin.setUint16(10, entradas.length, true);
    fin.setUint32(12, tamCentral, true); fin.setUint32(16, pos, true);
    return new Blob([...partes, ...central, new Uint8Array(fin.buffer)], { type: 'application/zip' });
  }

  let ultimo = null;
  async function compartir() {
    if (!ultimo) return;
    const f = new File([ultimo.blob], ultimo.nombre, { type: 'application/zip' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(ultimo.blob); a.download = ultimo.nombre; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  async function extraer(fichero) {
    const estado = $('extraer-estado'), boton = $('extraer-guardar');
    boton.hidden = true; ultimo = null;
    estado.textContent = 'Leyendo el disco…';
    try {
      const leer = await abrirImagen(fichero);
      const d = await listaFicheros(leer);
      const elegidos = [d.dol, ...d.ficheros.filter((f) => /\.(rel|map|sel)$/i.test(f.ruta))];
      const entradas = [];
      let bytes = 0;
      for (const f of elegidos) {
        estado.textContent = `Extrayendo ${f.ruta}…`;
        const datos = await leer(f.pos, f.tam);
        entradas.push({ nombre: f.ruta, datos }); bytes += datos.length;
      }
      const lista = d.ficheros.map((f) => `${f.ruta}\t${f.tam}`).join('\n');
      entradas.push({ nombre: 'ficheros.txt', datos: new TextEncoder().encode(`${d.id}\t${d.nombre}\n${lista}\n`) });
      const blob = zip(entradas);
      ultimo = { blob, nombre: `codigo-gc-${d.id}.zip` };
      const rel = elegidos.filter((f) => /\.rel$/i.test(f.ruta)).length;
      estado.textContent = `${d.nombre || d.id}: main.dol y ${rel} módulos .rel, ${(bytes / 1048576).toFixed(1).replace('.', ',')} MB. Toca «Guardar el .zip» y adjúntalo en el chat.`;
      boton.hidden = false;
    } catch (e) {
      estado.textContent = String((e && e.message) || e);
    }
  }

  $('extraer-fichero').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; if (f) extraer(f); e.target.value = ''; });
  $('extraer-elegir').addEventListener('click', () => $('extraer-fichero').click());
  $('extraer-guardar').addEventListener('click', () => { compartir().catch(() => {}); });
})();
