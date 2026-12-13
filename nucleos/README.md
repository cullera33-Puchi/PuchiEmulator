# Núcleos de emulación

La app usa núcleos libretro existentes compilados a WebAssembly. El resultado está en `public/nucleos/` y se sube al repositorio.

| Núcleo | Consolas | Licencia | Código fuente | Versión |
| --- | --- | --- | --- | --- |
| mGBA | Game Boy, Game Boy Color, Game Boy Advance | MPL 2.0 | https://github.com/libretro/mgba | `7a12d6d4b9acb14c0ae62c9166b6a2f3d08007f6` |
| melonDS | Nintendo DS | GPLv3 | https://github.com/libretro/melonDS | `4081e8358e66f1ea11879560be6b813dfeaab75a` |
| FCEUmm | NES (Famicom) | GPLv2 | https://github.com/libretro/libretro-fceumm | `8997c2bf9503f6d50585b11a1fd7207af53a2426` |
| Genesis Plus GX | Mega Drive, Master System y Game Gear | Propia, solo uso no comercial | https://github.com/libretro/Genesis-Plus-GX | `b9c2316441978d4015ba30e9a95d9b0e6f8ee981` |
| Snes9x | Super Nintendo | Propia, solo uso no comercial | https://github.com/libretro/snes9x | `fae2fea08f74180759ef540ee94259213f503480` |
| Mupen64Plus-Next (con GLideN64) | Nintendo 64 | GPLv2 | https://github.com/libretro/mupen64plus-libretro-nx | `15bada85906593376e8fd697f1b0b3af3a20f512` |
| Yabause | Saturn | GPLv2 | https://github.com/libretro/yabause | `8926b0c6c347f8c5c755911ddb0ac695420ffbf8` |
| PCSX ReARMed | PlayStation | GPLv2 | https://github.com/libretro/pcsx_rearmed | `7b0e8f8fadfbce3d170d195b9d9eecaabfa08c8e` |
| FinalBurn Neo (solo Neo Geo) | Neo Geo | Propia, solo uso no comercial | https://github.com/libretro/FBNeo | `9ca62cec02f6b9a59213bfb510ab42951c1d27a3` |

Snes9x es C++ y se enlaza con `em++`. En su modo estático espera que la aplicación aporte zlib y las funciones de ficheros de libretro-common; el script las compila aparte (zlib 1.3.1, `51b7f2ab`, licencia zlib; libretro-common, licencia MIT) y las añade al enlace. El puente se compila siempre como C.

melonDS se compila sin hilos ni OpenGL (`HAVE_THREADS=0 HAVE_OPENGL=0`): renderizador por software en el hilo del juego. Usa su BIOS libre. Guarda la partida en un fichero (`/sistema/juego.sav` en el sistema de ficheros del módulo), que la app gestiona.

FCEUmm, como Snes9x, espera en modo estático las funciones de ficheros de libretro-common; el script compila las de su propia copia. Además lee el juego desde su ruta (`need_fullpath`): el puente deja la ROM como fichero en el sistema de ficheros del módulo antes de cargarla (v0.23.0).

Genesis Plus GX (v0.24.0) lleva las tres consolas de Sega en un solo núcleo, que reconoce cada una por la ROM. Como FCEUmm, el script compila sus piezas de libretro-common (también `file_stream_transforms.c`). Usa el mapeador de Sega solo con ROMs de más de 48 KB: por eso las ROMs de prueba de Master System y Game Gear ocupan 128 KB.

Opciones del núcleo (v0.40.0): el puente guarda 64 (`MAX_OPCIONES`) y, al iniciarse, el núcleo apunta las suyas por defecto. La N64 declara 85 y la PlayStation 76: por eso la app fija las suyas antes de `pf_iniciar` (si no, la que no estuviera ya en la lista se perdía sin aviso). Subir el límite cambiaba cómo se ve en la N64 una imagen dibujada por el procesador después de cargar un estado; se deja en 64.

Opciones de compilación (v0.27.0): todos con SIMD de WebAssembly (`-msimd128`) y optimización entre ficheros (`-flto`), salvo FCEUmm, solo con SIMD (con `-flto` duplica su tamaño sin ganar velocidad). Van en `OPTIMIZACION` de `compilar.sh`, que las pasa a todas las llamadas a `emcc` con `EMCC_CFLAGS`, y cada núcleo se compila desde limpio. Medido con `npm run rendimiento` frente a la v0.26.2, en milisegundos por fotograma: NES un 43 % menos, Mega Drive un 14 %, GBA y Super Nintendo entre un 4 y un 10 %, y Nintendo DS igual (su Makefile desactiva la vectorización automática; activarla no ganaba nada medible). El SIMD de WebAssembly exige Safari 16.4 o posterior.

Mupen64Plus-Next (v0.32.0, Nintendo 64) dibuja con la tarjeta gráfica: GLideN64 sobre OpenGL ES 3, que en el navegador es WebGL 2. El script lo compila con `GLES3=1` en la línea de `make` (el bloque de Emscripten del Makefile fuerza OpenGL ES 2, y sus sombreadores no compilan con él), el RSP de alto nivel y el intérprete con caché (en WebAssembly no hay recompilador). Otros detalles:

- El núcleo va en dos corrutinas (libco). `nucleos/libco_emscripten.c` las implementa con las fibras de Emscripten, que necesitan `-sASYNCIFY`; sustituye a la libco del núcleo. Una función que cambia de corrutina por el camino (`retro_run`, `retro_serialize`) devuelve a JavaScript un valor que no es el suyo: el puente guarda el resultado y la app lo lee con `pf_resultado`.
- `-fno-common`: con las definiciones provisionales de C, el enlazador de WebAssembly dejaba variables sin definir.
- xxHash con SIMD incluía `arm_neon.h` dentro de un bloque `extern "C"`: se compila con `XXH_HAS_INCLUDE(x)=0`.
- zlib, la misma copia que Snes9x (`-I` en `CPUFLAGS`; el puerto de zlib de Emscripten necesita descargarse).
- Se enlazan los objetos sueltos (el archivo que genera el Makefile tiene nombres repetidos) con `-sINITIAL_MEMORY=128 MB`.
- Asyncify solo en las funciones que pueden estar en la pila al cambiar de corrutina (v0.32.1, `nucleos/n64_asyncify.txt`, con `-sASYNCIFY_ONLY`): el camino de la consola hasta la interrupción de vídeo (`gen_interrupt`, `vi_vertical_interrupt_event`), las instrucciones del intérprete que pueden llegar a ella (saltos, escrituras en memoria, ERET, MTC0 y fin y compilación de bloque), las funciones del puente que la reanudan y `dynCall_*` (las fibras la usan al volver). Con todo instrumentado (lo que hace Emscripten por defecto, por las llamadas indirectas), también lo estaba GLideN64 entero: el núcleo pasa de 3,3 a 2,7 MB. Si falta una función de esa ruta, el núcleo falla al cambiar de corrutina. Para rehacer la lista: enlazar con `-sASYNCIFY_ADVISE -sASYNCIFY_IGNORE_INDIRECT`.
- Dibujo con WebGL 2 (v0.34.0, en el mismo parche): WebGL no tiene vértices en la memoria del programa y Emscripten los imitaba subiendo cada atributo por separado en cada dibujo (los mismos vértices unas cinco veces y unas 15 llamadas). `UnbufferedDrawer` sube los vértices y los índices una vez por dibujo a un búfer propio y apunta los atributos dentro; los punteros se ponen en cada dibujo porque el gestor de estado de libretro (glsm) los vuelve a poner entre fotogramas sin búfer. La ROM de prueba lo comprueba con un rectángulo y un triángulo del RDP (con B).
- Parche para WebGL 2 (v0.32.1, `nucleos/n64_webgl.patch`): GLideN64 lee la imagen de la tarjeta gráfica con `glMapBufferRange` de lectura, que WebGL no tiene (Emscripten devuelve un puntero nulo y se copiaba memoria cualquiera a la de la consola). Con el parche lee con `glReadPixels` y `glGetBufferSubData`. Además, la app desactiva la copia de la imagen y de la profundidad a la memoria de la consola (`OPCIONES` en `src/emulador/nucleo.ts`).
- Lista de sombreadores por juego (v0.40.0, en el mismo parche): GLideN64 compila un sombreador cada vez que el juego pide una combinación de colores nueva (un «combinador»), y en el iPhone eso se nota como un parón. Con `EnableShadersStorage`, al arrancar compila todos los de una lista (`<sistema>/Mupen64plus/shaders/GLideN64.<juego>.GLES.keys`; en WebGL no hay programas compilados que guardar, solo la lista). El núcleo solo la escribía al descargar el juego; el parche la escribe en cuanto sale uno nuevo (`CombinerInfo::setCombine`), porque en el iPhone la app se cierra sin avisar. La app la recoge cada 10 segundos de juego y al salir, la guarda por juego y la deja en `/sistema` antes de cargar.
- Se compila con `--profiling-funcs` (nombres de las funciones, unos 250 KB) y el script marca el error original de un fallo (`Module.errorOriginal`), para que el registro diga en qué funciones del núcleo ha fallado.
- El puente crea un contexto WebGL 2 en un `OffscreenCanvas` que la app deja en `specialHTMLTargets['!lienzo']` (`PF_GL` en `puente.c`): la imagen se queda en ese lienzo y la app la recoge con `transferToImageBitmap`. Los botones C son la palanca derecha (`pf_analogico`).
- Cada estado ocupa 16 MB y la memoria de partida (EEPROM, Controller Pak, SRAM y Flash), 290 KB.

PCSX ReARMed (v0.37.0, PlayStation) se compila con la receta para Emscripten de su propio `Makefile.libretro`: sin hilos, sin recompilador (intérprete), la GPU de psx_gpu con SIMD de WebAssembly y CHD con libchdr. Otros detalles:

- Lo que se aprendió con la N64: sin corrutinas ni Asyncify, sin WebGL (la imagen la pinta el pintor de la app), con `-O3 -flto` y SIMD (un 17 % más rápido que solo con SIMD, medido con `npm run rendimiento`) y en 64 MB de memoria (la que trae Emscripten; no crece con el CD de prueba).
- zlib: el script cambia en su `Makefile.libretro` el puerto de Emscripten (que se descarga aparte) por nuestra copia, y la compila con las mismas opciones (`compilar_zlib`).
- El disco no se copia a la memoria: el puente carga el juego por su ruta (`pf_cargar_ruta`, v0.37.0) y la app monta los ficheros del disco en `/disco` con WORKERFS (`-lworkerfs.js`), que los lee por trozos con `FileReaderSync` cuando el núcleo los pide. Solo funciona en el hilo del motor.
- BIOS: la libre del núcleo (HLE) o, si el usuario ha añadido la suya, la que la app deja en `/sistema` con uno de los nombres que busca el núcleo (`scph5501.bin` y otros).
- La tarjeta de memoria 1 la gestiona la app como partida del juego (`pcsx_rearmed_memcard1` en `libretro`, 128 KB). Cada estado ocupa unos 4,3 MB.
- Parche de los trucos (v0.52.1, `nucleos/psx_trucos.patch`): `retro_cheat_reset` borraba los trucos sin devolver lo que habían escrito los códigos de valor fijo (80 y 30), así que un truco apagado seguía haciendo efecto. Ahora los apaga y hace una pasada de `ApplyCheats`, que devuelve los valores de antes, como al apagar uno en PCSX. Además, `ApplyCheats` vacía la caché de instrucciones del intérprete cuando un truco se pone o se quita: un truco que cambia el código del juego no se notaba, o se seguía notando, mientras esas instrucciones estuvieran en la caché.

`puente.c` añade `pf_cargar_ruta` (v0.37.0): carga un juego que ya está en el sistema de ficheros del módulo. No cambia nada para el resto, que no se han recompilado.

`puente.c` añade en la v0.39.0 el control de discos de libretro, en sus dos versiones (`pf_discos`, `pf_disco_actual`, `pf_disco_inicial`, que elige el disco con el que se arranca antes de cargar una lista .m3u, y `pf_cambiar_disco`), y el tipo de mando del puerto 1 (`pf_mando`, para el DualShock de PlayStation). Solo se ha recompilado PCSX ReARMed; el resto no lo usa. Al cambiar el tipo de mando, PCSX ReARMed lo «reenchufa»: durante 32 imágenes no contesta.

FinalBurn Neo (v0.53.0, Neo Geo) se compila solo con sus piezas de Neo Geo (`SUBSET=neogeo`, su `Makefile.neogeo`). La lista de juegos que trae ya generada es la de todas las máquinas: con `REGEN_HEADERS=1` se rehace con perl y gcc del sistema y lleva solo los 709 de Neo Geo (sin eso, el enlace pedía los controladores de las demás). Con su propio zlib (`EXTERNAL_ZLIB=0`; el de los «ports» de Emscripten se descarga aparte) y, como Genesis Plus GX, sus funciones de ficheros de libretro-common compiladas aparte. Otros detalles:

- Reconoce el juego por el nombre del ZIP y lo lee por su ruta (`pf_cargar_ruta`): la app lo deja en `/juegos/<romset>.zip` y lo borra al cargar. La BIOS (`neogeo.zip`) va en `/sistema`, y el ZIP del original de las versiones de otro juego, también.
- Comprueba el CRC de cada fichero de los ZIP. Solo no lo hace con los de la carpeta de romsets modificados (`/sistema/fbneo/patched`, opción `fbneo-allow-patched-romsets`), que usan las pruebas con la BIOS y el juego de prueba propios.
- Parche de la partida (`nucleos/fbneo_partida.patch`): la NVRAM de la recreativa (64 KB) y la tarjeta de memoria de la consola de casa (128 KB), que van seguidas en su memoria, como memoria de partida de libretro (192 KB). El núcleo solo las escribía en ficheros al cerrar el juego.
- 6,6 MB, la mayor parte de las tablas de los 709 juegos y de lo que trae para todas las máquinas (CHD, 7z, fuentes de sus mensajes).

mGBA lleva un parche de los trucos (v0.52.1, `nucleos/mgba_trucos.patch`): `retro_cheat_reset` liberaba los trucos con `mCheatDeviceClear`, que no deshace los parches de la ROM (Game Genie de Game Boy y códigos de ROM de GBA) ni quita el enganche de GBA de la CPU, que se quedaba apuntando a memoria liberada. Ahora apaga cada lista (deshace los parches), la quita del dispositivo y después la libera.

Los trucos de Snes9x, FCEUmm y Genesis Plus GX ya se deshacen al vaciar la lista (devuelven el byte o la ROM de antes); en ellos no hay cambios.

El código fuente de cada núcleo está en el repositorio y el commit indicados; el binario se ha compilado de él con `nucleos/compilar.sh`, sin cambios salvo los parches de la N64, mGBA, PCSX ReARMed, FinalBurn Neo y Yabause descritos arriba.

## Saturn (v0.54.0, en pruebas)

Yabause de libretro (https://github.com/libretro/yabause, commit `8926b0c6c347f8c5c755911ddb0ac695420ffbf8`, GPLv2), en `yabause/src/libretro`:

- Su receta de Emscripten pide hilos (`-pthread`): el parche lo quita de `CFLAGS` y `CXXFLAGS` y se compila con `emmake make platform=emscripten HAVE_THREADS=0` (usa `thr-dummy.c`), con `-msimd128 -flto` en `EMCC_CFLAGS` (`compilar_yabause`).
- Con `STATIC_LINKING=1` no lleva las funciones de ficheros de libretro-common: se compilan aparte, como en Genesis y FinalBurn Neo, y se enlaza con `puente.c`. Unos 900 KB.
- Sin BIOS en `/sistema` (`saturn_bios.bin`, `sega_101.bin` o `mpr-17933.bin`) usa la suya emulada: copia el IP del disco a 0x06002000, carga el primer fichero y salta a 0x06002E00. Con la emulada no hay cambio de disco.
- Juegos europeos a 50 Hz (v0.54.1, en el mismo parche): el núcleo decía 50 imágenes por segundo por la región del disco, pero `yinit.videoformattype` iba fijo a NTSC y emulaba a 60 (el juego un 17 % más lento y 735 muestras de sonido por imagen en lugar de 882). Después de `YabauseInit`, si la región es europea, `YabauseSetVideoFormat(VIDEOFORMATTYPE_PAL)`, guardado en `yinit` para reiniciar; al cargar un estado de otra frecuencia, la de la región.
- Parche propio (`nucleos/yabause.patch`): la RAM de respaldo interna (64 KB) como memoria de partida de libretro y sin fichero (el núcleo la leía y escribía en un .srm con el nombre del disco, «disco.srm» en todos los juegos); cargar un estado no la toca (el estado la lleva dentro: la partida volvía a la de cuando se guardó el estado); `FetchVram` y `FetchInvalid` de `sh2int.c` con la firma de la tabla que las llama (en WebAssembly, ejecutar desde la VRAM de VDP1 o desde una dirección no válida paraba el núcleo).

Disco de prueba: `scripts/saturn_prueba.s` (SH-2), en `scripts/roms_prueba.py` (`saturn_bin`, con el reparto de cada disco en su configuración). Medidas de la prueba de viabilidad en `CLAUDE.md` (Hoja de ruta, Sega Saturn).

## Compilar

```bash
git clone https://github.com/emscripten-core/emsdk.git
./emsdk/emsdk install 4.0.10 && ./emsdk/emsdk activate 4.0.10
source ./emsdk/emsdk_env.sh
npm run nucleos            # o: bash nucleos/compilar.sh mgba snes9x melonds fceumm genesis n64 psx yabause fbneo
```

El script descarga el núcleo en `.nucleos/` (ignorado por git), lo compila como biblioteca estática y lo enlaza con `puente.c`.

## Puente

`puente.c` hace de «frontend» libretro mínimo: entorno (opciones, formato de píxel, registro), imagen convertida a RGBA, sonido por fotograma, botones como máscara de bits, partida guardada, reloj del cartucho y estados. Exporta funciones `pf_*` que usa `src/emulador/nucleo.ts`. Es el mismo para todos los núcleos. La ROM se conserva en memoria hasta `pf_descargar`: melonDS no hace copia y la vuelve a leer al reiniciar (v0.13.1). Con la tarjeta gráfica (`PF_GL`, Nintendo 64, v0.36.0) se libera al cargar, porque el núcleo copia la suya; `pf_descargar` destruye el contexto de WebGL y, si no lo hubo al cargar, no llama a `retro_deinit` (arrancaría el emulador sin la parte gráfica). Solo se recompiló el núcleo de N64: en el resto no cambia nada.

Sin memoria (v0.43.0): si `malloc` no puede agrandar el búfer de la imagen (al subir la resolución, Super Nintendo en alta o PlayStation a 640 x 480), se conserva el de antes y ese fotograma no se convierte; antes se escribía desde la dirección 0, encima de los datos del núcleo. La app comprueba también lo que reserva para la ROM y los estados (`nucleo.ts`). Todos los núcleos recompilados.

Trucos (v0.48.0): `pf_trucos_vaciar` y `pf_truco` llaman a `retro_cheat_reset` y `retro_cheat_set` del núcleo. La app vacía la lista y manda solo los trucos activos, uno por llamada, porque mGBA no mira `enabled`; Snes9x y Genesis Plus GX copian el código en 256 bytes sin comprobar el largo, así que la app parte los largos por sus partes (`envios` en `src/lib/trucos.ts`) y el puente rechaza los de más de 4000 caracteres. melonDS aplica cada truco una sola vez y no los quita al vaciar: la DS no tiene trucos en la app. Todos los núcleos recompilados.

Código del disco (v0.51.0): el registro del puente deja pasar los mensajes de información solo para guardar «CD-ROM ID: SLES02965», que escribe PCSX ReARMed al cargar (el código sale del nombre del ejecutable de SYSTEM.CNF, solo letras y números), y `pf_id_disco` lo devuelve. Con él, la app elige los trucos de esa versión exacta. Solo se ha vuelto a enlazar el núcleo de PlayStation (el resto no tiene `pf_id_disco` y la app lo trata como «sin código»).

`libretro.h` es la cabecera pública de la API de libretro (licencia MIT).

## PlayStation 2 (en la app desde la v0.59.0)

`nucleos/compilar_ps2.sh` compila Play! (jpd002/Play-, BSD de 2 cláusulas, commit `c15873b5`) en un solo hilo, con el parche propio `nucleos/play_un_hilo.patch` (con `patch -p1` porque toca submódulos) y el envoltorio de `nucleos/ps2` (`main.cpp`, `pre.js` y su CMakeLists): la GS con `GSH_OpenGLJs` en WebGL 2 sobre el OffscreenCanvas que el adaptador deja en `specialHTMLTargets['!lienzo']`, el mando y el sonido con manejadores propios (`CPH_Puchi` y `CSH_Puchi`) y el disco leído como fichero por su ruta (el parche cambia `CreateImageStream` con `PLAY_SINGLE_THREAD`; la versión web de Play! lo leía desde JavaScript esperando en otro hilo). No usa `puente.c` ni libretro.

De la v0.56.0 a la v0.59.3 hubo además una página de prueba (`public/pruebas/ps2`, compilada por `compilar_ps2_prueba.sh`): un Play! sin GS con programas propios para medir el EE (`nucleos/ps2_prueba` y `scripts/ps2_prueba`), el Play! completo para jugar un disco desde Archivos y uno con dos hilos. Se quitó en la v0.59.4 por decisión del usuario: sus ajustes pasaron a la app.

Desde la v0.59.0 es el núcleo de la consola en la app: el script copia `play2.js` y `play2.wasm` a `public/nucleos/play.js` y `play.wasm` (unos 2,4 MB). No pasa por `puente.c`: el motor lo usa con su adaptador (`src/emulador/nucleoPlay.ts`). Funciones que usa la app: `ps2_iniciar`, `ps2_arrancar`, `ps2_fotograma`, `ps2_presentadas` (imágenes dibujadas en el lienzo, contadas en `CGSH_OpenGLJs::PresentBackbuffer`), `ps2_mando`, `ps2_audio_copiar`, `ps2_hz`, `ps2_frecuencia`, `ps2_estado_pedir`, `ps2_estado_resultado`, `ps2_reiniciar` y `ps2_error`. Las tarjetas de memoria son las carpetas mc0 y mc1 de Play! en su sitio de siempre (`ps2_carpeta_tarjetas`; en la v0.59.0 se fijaron en `/tarjeta`, y se volvió atrás en la v0.59.1). `pre.js` olvida el trozo de disco leído al cambiar de disco (en la app, todos se llaman igual).

Redondeo hacia cero (v0.59.2): la PS2 redondea hacia cero y Play! se lo pide al procesador con `fesetround`, que en WebAssembly no hace nada. El parche lo imita en el generador de código de WebAssembly (`Jitter_CodeGen_Wasm_Fpu.cpp` y `Jitter_CodeGen_Wasm_Md.cpp`): cada suma, resta, producto, división, raíz e inversa de floats (y suma, resta, producto y división de vectores) se calcula también en doble precisión y, si el resultado al más cercano se ha alejado de cero, se baja un paso. Solo en el código del EE (`CBasicBlock::UsesFpTruncate`); la VU1 sigue al más cercano. `ps2_ajuste(2, 0)` lo quita antes de arrancar y `ps2_ajuste(3, 1)` lo aplica también a los microprogramas del VU0 y la VU1 (`CVuBasicBlock::UsesFpTruncate`, v0.59.4): interruptores por juego en la app. Lo comprueban `tests/fixtures/prueba-ps2-redondeo.iso` y `prueba-ps2-redondeo-vu.iso`.

Con dos hilos (v0.58.0 a v0.59.3 en la página de prueba; en la app desde la v0.60.0, `-DPUCHI_HILOS=ON`, `public/nucleos/play2h.js` y `play2h.wasm`; el nombre no se cambia, porque el núcleo crea sus hilos con «play2h.js»): todo Play! con `-pthread`, el procesador de la consola en un hilo de Emscripten creado por `ps2_arrancar` y la GS atendida por el hilo del motor (`PUCHI_GS_EXTERNAL`: la GS con hilos pero sin crear el suyo; `CGSHandler::PumpCalls`). El contexto de WebGL lo crea el hilo del motor y no sale de él. `-sPTHREAD_POOL_SIZE=2` deja el hilo creado al cargar, para no esperar al navegador mientras el motor espera a la máquina. Desde la v0.60.0 el procesador no lleva reloj propio: hace un fotograma cada vez que el motor lo pide (`ps2_fotograma(maxMs)`, como mucho dos por delante, esperando con un futex), y el motor atiende la GS mientras tanto hasta que el procesador acaba uno o pasa `maxMs`. Los estados y el reinicio se piden (`ps2_estado_pedir`, tipo 3 para reiniciar) y los hace el procesador entre fotogramas; el motor espera atendiendo las llamadas al sistema de ficheros que le manda el otro hilo (`ps2_esperar_estado`). Necesita la app aislada (SharedArrayBuffer): el service worker de la app (`src/sw.ts`) pone las cabeceras COOP, COEP y CORP a todo lo que sirve. Al cerrar un juego con dos hilos se termina el hilo del motor: los hilos de Emscripten no se pueden liberar.

Lo dibujado usado como textura (v0.60.0): Play! solo reconoce una textura como algo que ha dibujado la tarjeta gráfica si empieza donde un framebuffer, con su mismo ancho y un formato compatible (o en una página de su primera fila); si no, la lee de la memoria de la GS, a la que la tarjeta gráfica nunca devuelve lo que dibuja, y sale negra o con basura (sombras, reflejos y efectos de muchos juegos). El parche apunta en cada framebuffer las páginas que dibuja (`m_puchiDibujado`, con el rectángulo de los vértices dentro del recorte) y, cuando una textura no reconocida cae en alguna, las copia a la memoria con `glReadPixels` en su formato (`PuchiLeerDibujado`, `PuchiLeerFramebuffer`; 32, 24 y 16 bits) e invalida esas texturas. Lo que el procesador sube a la memoria manda sobre lo dibujado (`PuchiOlvidarDibujado`). `ps2_ajuste(4, …)` lo activa (también en marcha) y `ps2_dibujado(0, 1 o 2)` cuenta las texturas que caían en lo dibujado, las copias y lo que han costado. Lo comprueba `tests/fixtures/prueba-ps2-dibujado.iso`: pinta una zona y la usa como textura con otro ancho; sin copiarla sale negro.

Otros arreglos del núcleo de la v0.60.0: un estado que falla a medias dejaba la consola en pausa (`LoadVMState` llama a `PauseImpl`) y `RunFrame` no hacía nada; ahora se reanuda, y un fotograma con la consola parada da error en lugar de dejar el juego quieto. El tamaño de las declaraciones de variables locales de cada módulo de código (`CWasmModuleBuilder`) suponía un byte por número: con 128 variables o más de un tipo, el módulo salía mal. Los ciclos del EE (`ps2_ciclos`) son de 32 bits y se dan la vuelta en unos 15 s: la app los suma en cada fotograma.
