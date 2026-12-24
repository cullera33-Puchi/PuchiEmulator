#!/usr/bin/env python3
"""
nucleos/hilos.py <nucleo.js>...: deja listos los hilos de un núcleo compilado con -pthread (v0.129.1).

Los hilos de Emscripten se llaman «em-pthread». La app les pone detrás el nombre del permiso del juego abierto
(Module.puchiHilo, src/emulador/candado.ts), y al arrancar lo toman: el navegador lo suelta cuando el hilo ha muerto de
verdad. Todo en el mismo fichero del núcleo: con otro que lo importara (v0.129.0), Safari no abría ningún juego de
PlayStation 2 pasados diez minutos desde la actualización (detalle en nucleos/README.md).
"""
import sys

MARCA = '// Permiso del juego abierto (nucleos/hilos.py)'
for f in sys.argv[1:]:
    t = open(f, encoding='utf-8', newline='').read()
    if MARCA in t:
        print(f, 'ya estaba')
        continue
    a = 'name:"em-pthread"'
    if t.count(a) != 2 or t.count('startsWith("em-pthread")') < 1 or "startsWith('em-pthread')" not in t:
        sys.exit(f'{f}: Emscripten crea los hilos de otra forma; hay que mirarlo')
    t = t.replace(a, 'name:Module["puchiHilo"]||"em-pthread"')
    t = t.rstrip('\n') + f"""
{MARCA}
if (isPthread && self.name.startsWith('em-pthread-')) navigator.locks?.request(self.name.slice(11), {{ mode: 'shared' }}, () => new Promise(() => {{}})).catch(() => {{}});
"""
    open(f, 'w', encoding='utf-8', newline='').write(t)
    print(f, 'listo')
