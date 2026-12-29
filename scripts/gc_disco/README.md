# Disco de prueba propio de GameCube

`generar.py` crea los discos de prueba de GameCube de `tests/fixtures`. Hacen lo mismo para la GameCube que los discos propios de PS2, Saturn y Mega CD para sus consolas: arrancan sin BIOS en Dolphin, dibujan una pantalla fija con colores conocidos y dejan su estado en la RAM. Así las pruebas pueden comprobar la imagen, el mando, el sonido y la tarjeta de memoria.

Todo es propio y está escrito desde cero: el programa, el cargador del disco (apploader), el paso de ELF a DOL y el empaquetado del disco. No lleva libogc, ni el SDK, ni el IPL, ni el apploader de Nintendo, ni ningún otro dato de Nintendo. El programa habla directamente con el hardware: lo que hace cada registro sale de la documentación pública (YAGCD) y de cómo lo emula Dolphin. El identificador del disco, `ZPCE99`, no es el de ningún juego.

| Fichero | Contenido |
| --- | --- |
| `crt0.S` | Arranque: BAT, MSR, HID2 (cuantización emparejada y tubería de escritura agrupada), pila y BSS |
| `hw.h` | Direcciones de los registros (VI, PI, CP, PE, SI, AI, DI, EXI) y máscaras de los botones |
| `prueba.c` | El programa |
| `cargador.c` | El cargador del disco, enlazado en 0x81200000 |
| `generar.py` | Compila los dos programas, crea el DOL y el disco GCM, y los pasa a CISO |

## Cómo se regenera

```sh
apt-get install -y gcc-powerpc-linux-gnu binutils-powerpc-linux-gnu
python3 scripts/gc_disco/generar.py            # escribe en tests/fixtures
python3 scripts/gc_disco/generar.py --obj DIR  # deja los intermedios (ELF, DOL, tono.h) en DIR
```

El resultado es reproducible: con el mismo compilador sale byte a byte igual.

| Disco | Tamaño | Qué es |
| --- | --- | --- |
| `prueba-gc.iso` | 32 KB | Disco GCM normal |
| `prueba-gc-carga.iso` | 32 KB | El mismo, con `config.bin` en el modo de carga |
| `prueba-gc.ciso` | 64 KB | `prueba-gc.iso` en CISO, con bloques de 32 KB |
| `prueba-gc-cambia.iso` | 32 KB | El programa compilado con `CAMBIA_CODIGO`: cambia su propio código al arrancar (v0.81.16) |
| `prueba-gc-ahorro.iso` | 32 KB | El programa compilado con `COPIAS_SUELTAS`: copias de la imagen que no se hacen siempre (v0.122.0) |
| `prueba-gc-borrados.iso` | 32 KB | El programa compilado con `BORRADOS`: trozos borrados y copiados, y parámetros que el sombreador no lee (v0.138.0) |
| `prueba-gc-aparte.iso` | 64 KB | El programa compilado con `APARTE`: trozos que se dibujan solo para copiarlos (v0.141.0) |
| `prueba-gc-juntar.iso` | 32 KB | El programa compilado con `JUNTAR`: dibujos pequeños que se unen con otro anterior (v0.144.0) |
| `prueba-gc-panoramico.iso` | 32 KB | El programa compilado con `PANORAMICO`: dos cuadros en perspectiva, para el panorámico forzado (v0.180.0) |
| `prueba-gc-cola.iso` | 32 KB | El programa compilado con `PISA_COLA`: la primera copia de la imagen cae encima de la cola de órdenes de dibujo, con órdenes sin leer, como Resident Evil (v0.181.0). El fondo sale en rojo si se pierden |
| `prueba-gc-cache.iso` | 32 KB | El programa compilado con `VACIA_CACHE`: al arrancar vacía la caché de los 4 GB de direcciones, como Super Mario Sunshine (v0.171.0) |
| `prueba-gc-disco1.iso` y `prueba-gc-disco2.iso` | 64 KB cada uno | Un juego de dos discos, compilado con `DOS_DISCOS`: enseña cuál está puesto (azul, el 1; verde, el 2; rojo, la tapa abierta), que lee del propio disco, y con Y pide el otro como los juegos (v0.175.0) |

## El disco

| Desplazamiento | Contenido |
| --- | --- |
| 0x0000 | boot.bin: `ZPCE99` y el nombre «PuchiEmulator prueba GC» en 0x20. La marca de GameCube, 0xC2339F3D, va en 0x1C. En 0x420, 0x424 y 0x428 van la posición del DOL (0x2900), la de la FST (0x6200) y el tamaño de la FST (0x3B) |
| 0x0440 | bi2.bin: 24 MB de memoria simulada en +0x04 y región NTSC-U (1) en +0x18 |
| 0x2440 | Cabecera del cargador: la fecha en +0x00, la entrada (0x81200000) en +0x10, el tamaño en +0x14 y la cola (0) en +0x18. El código empieza en 0x2460 |
| 0x2900 | El programa en DOL, con la entrada en 0x80003100 |
| 0x6200 | FST: la raíz y dos ficheros |
| 0x6800 | `config.bin`, 32 bytes: `PCFG`, la versión 1, el modo (0 normal, 1 carga), los triángulos (4000) y las vueltas de procesador (100000) |
| 0x7000 | `textura.bin`: 16 x 16 en RGB565, en bloques de 4 x 4, con cuatro cuadrantes (cian, magenta, naranja y blanco) |

### Arranque

El arranque sigue lo que hace Dolphin sin IPL (SKIP_IPL):

1. Copia el cargador a 0x81200000.
2. Llama a su entrada, que deja en 0x80003100, 0x80003104 y 0x80003108 las funciones de iniciar, leer y cerrar.
3. Llama a la de leer hasta que devuelve 0. Cada vez lee del disco lo que el cargador le pide, con la dirección, el tamaño y la posición que este deja en 0x81300004, 0x81300008 y 0x8130000C.

El cargador pide, por este orden:
- la cabecera de 0x420;
- la cabecera del DOL y sus secciones;
- la FST, que va al final de la memoria, con su dirección en 0x80000038 y su tamaño en 0x8000003C.

La función de cerrar devuelve la entrada del DOL.

Al empezar, el programa lee `config.bin` y `textura.bin` del disco con la interfaz de disco (orden 0xA8). Busca los dos ficheros en la FST y comprueba la textura con su suma FNV-1a.

## Qué se dibuja

La salida es NTSC 640 x 480 a 60 Hz, con dos XFB que se alternan en la RAM (0x00400000 y 0x00500000). En cada campo de vídeo, la GPU recibe los dibujos por la FIFO y copia el EFB al XFB: recorta, borra y convierte a YUV. Dolphin, con el modo progresivo forzado (el de por defecto), enseña los 640 x 480 enteros.

Coordenadas en píxeles de 640 x 480, con x y y en la esquina de arriba a la izquierda. Los colores son RGB. «Medido» es lo que sale de leer el XFB de Dolphin y pasarlo de YUV a RGB con BT.601. Basta con un margen de ±12 por canal.

| Elemento | Rectángulo (x, y, ancho, alto) | Color | Medido en el centro |
| --- | --- | --- | --- |
| Fondo | toda la pantalla | (24, 24, 64); (64, 24, 24) en el modo de carga | (24, 24, 65) |
| Cuadrado rojo | 40, 40, 80, 80 | (220, 40, 40) | (220, 41, 40) en (80, 80) |
| Cuadrado verde | 140, 40, 80, 80 | (40, 200, 40) | (40, 200, 41) en (180, 80) |
| Cuadrado azul | 240, 40, 80, 80 | (40, 80, 220) | (41, 79, 219) en (280, 80) |
| Cuadrado amarillo | 340, 40, 80, 80 | (230, 220, 40) | (230, 220, 41) en (380, 80) |
| Textura, arriba a la izquierda | 440, 40, 80, 80 | cian (0, 255, 255) | (0, 254, 255) en (480, 80) |
| Textura, arriba a la derecha | 520, 40, 80, 80 | magenta (255, 0, 255) | (255, 0, 255) en (560, 80) |
| Textura, abajo a la izquierda | 440, 120, 80, 80 | naranja (255, 130, 0) | (255, 130, 1) en (480, 160) |
| Textura, abajo a la derecha | 520, 120, 80, 80 | blanco | (255, 255, 255) en (560, 160) |
| Textura, si falla el disco | 440, 40, 160, 160 | gris (128, 128, 128) | |
| Degradado (color por vértice) | 40, 140, 256, 60 | de negro a la izquierda a blanco a la derecha | (127, 127, 127) en (168, 170) |
| Profundidad (v0.81.10) | 608, 40, 24, 80 | verde (40, 200, 40): un cuadrado verde cercano y encima uno rojo lejano, con la prueba de Z «menor o igual»; rojo si la profundidad va al revés | |
| Copia con paleta (v0.81.19) | 608, 140, 24, 60 | verde (0, 255, 0): un cuadrado de rojo 1 copiado del EFB a una textura de 8 bits y dibujado como C8 con una paleta RGB565 (índice 1 verde, el resto rojo); rojo si la paleta no se aplica a la copia | |
| Alfa de destino a 0 (v0.113.0) | 612, 210, 24, 60 | verde (0, 255, 0): un cuadrado verde mezclado que deja 0 en el alfa de la imagen y encima uno rojo que solo se ve donde ese alfa no es 0; rojo si el alfa constante se pierde | |
| Caras que se descartan (v0.117.0) | 612, 280, 24, 160 | todo verde (0, 255, 0): cuatro filas (cuadriláteros, triángulos, tira y abanico) en dos columnas, la izquierda sin la cara de detrás y la derecha sin la de delante; rojo donde se vea la cara que no toca | |
| Triángulos del modo de carga | 320, 140, 100, 60 | morado (160, 60, 200) | en el modo de carga, un 38 % de los píxeles de la zona; en el normal, ninguno (es fondo) |
| Botones (12) | x = 40 + 48·i, y = 220, 40 x 40 | encendido (240, 240, 240); apagado (64, 64, 64) | |
| Caja de la palanca principal | 40, 280, 160, 160 | (48, 48, 48) | |
| Cursor de la palanca principal | 24 x 24, centrado en (120 + (x−128)/2, 360 − (y−128)/2) | amarillo (230, 220, 40) | centro en (120, 360) en reposo |
| Caja de la palanca C | 220, 280, 160, 160 | (48, 48, 48) | |
| Cursor de la palanca C | 24 x 24, centrado en (300 + (x−128)/2, 360 − (y−128)/2) | naranja (240, 140, 20) | (239, 140, 21) |
| Gatillo L (analógico) | 400, 280, 30, 160 | caja (48, 48, 48); se llena desde abajo con (200, 200, 255), valor·5/8 píxeles | |
| Gatillo R (analógico) | 440, 280, 30, 160 | igual que L | |
| Tarjeta | 490, 280, 50, 50 | gris sin tarjeta, rojo sin datos, verde con datos, amarillo sin formato | estado al arrancar |
| Guardado | 550, 280, 50, 50 | blanco 60 campos después de guardar bien, rojo si falló, (64, 64, 64) si no | |
| Tono | 490, 340, 50, 50 | cian (40, 200, 220) a 1000 Hz; (64, 64, 64) a 500 Hz | (41, 200, 221) |
| Disco | 550, 340, 50, 50 | verde si la textura se leyó bien; rojo si no | |
| Mando 1 | 490, 400, 50, 40 | verde conectado; rojo si no | |
| Modo de carga | 550, 400, 50, 40 | naranja (240, 140, 20) en el modo de carga; (64, 64, 64) si no | |
| Bits del fotograma | x = 40 + 20·i, y = 456, 16 x 16 (i = 0 es el bit 7) | encendido (240, 240, 240); apagado (80, 80, 80) | |
| Bits del contador de la tarjeta | x = 240 + 20·i, y = 456, 16 x 16 | igual | |

Los botones van por este orden, de i = 0 a 11: A, B, X, Y, Z, L, R, Start, arriba, abajo, izquierda y derecha. El cursor se mueve la mitad de lo que se aparta la palanca de 128, con un tope de 64 píxeles. Con el tope del mando (255, 1 en Dolphin), queda 63 píxeles a la derecha o hacia arriba; con 1 (−1 en Dolphin), 63 a la izquierda o hacia abajo.

## Estado en la RAM

Bloque de palabras de 32 bits, big endian, en 0x80002000 (física 0x2000). Se actualiza en cada fotograma, después de copiar al XFB.

| Desplazamiento | Campo |
| --- | --- |
| 0x00 | `PGC1` (0x50474331): el bloque está puesto |
| 0x04 | Versión: 1 |
| 0x08 | **Contador de fotogramas dibujados**: uno por campo de vídeo, unos 60 por segundo |
| 0x0C | Modo: 0 normal, 1 carga |
| 0x10 | SI, palabra alta del mando 1 tal cual. Los botones van en los bits 16 a 31, más el 0x0080 que pone siempre el mando. Luego, la palanca X y la Y (0 a 255, con 128 en el centro). El bit 31 indica error, es decir, mando no conectado |
| 0x14 | SI, palabra baja (modo 3): C X, C Y, gatillo L y gatillo R, un byte cada uno |
| 0x18 | Tarjeta: 0 sin tarjeta, 1 sin datos, 2 con datos, 3 sin formato |
| 0x1C | Contador leído de la tarjeta al arrancar |
| 0x20 | Contador actual de la tarjeta |
| 0x24 | Guardados bien en esta sesión |
| 0x28 | Disco, en bits: 1 FST leída, 2 textura bien, 4 `config.bin` leído. Lo normal es 7 |
| 0x2C | Tono que suena, en Hz: 500 o 1000 |
| 0x30 | Triángulos del modo de carga por fotograma: 4000 en el modo de carga, 0 si no |
| 0x34 | Resultado del trabajo de procesador del modo de carga |
| 0x38 | Identificador de la tarjeta: su tamaño en megabits. La de Dolphin por defecto da 0x80 |
| 0x3C | Campos de vídeo vistos |
| 0x40 | Firma: FNV-1a de las palabras de 0x0C, 0x10, 0x14, 0x18, 0x28, 0x2C y 0x20, en ese orden. En reposo, con una tarjeta sin datos, vale 0x985A7B7E |
| 0x44 | Dirección física del XFB que se enseña |
| 0x48 | Veces que la VI no avisó en 50 ms. Debe ser 0 |
| 0x4C | Base de tiempos (40,5 MHz) del trabajo de procesador del último fotograma |
| 0x50 | Base de tiempos desde el final de la FIFO hasta el testigo de la GPU |
| 0x54 | Errores, en bits: 1 la GPU no devolvió el testigo en 1 s, 2 fallo del disco, 4 fallo al guardar en la tarjeta. Debe ser 0 |

Los botones de la palabra alta tienen estas máscaras:

| Botón | Máscara |
| --- | --- |
| Izquierda | 0x0001 |
| Derecha | 0x0002 |
| Abajo | 0x0004 |
| Arriba | 0x0008 |
| Z | 0x0010 |
| R | 0x0020 |
| L | 0x0040 |
| A | 0x0100 |
| B | 0x0200 |
| X | 0x0400 |
| Y | 0x0800 |
| Start | 0x1000 |

Algunos ejemplos medidos en Dolphin:

| Entrada | 0x10 | 0x14 |
| --- | --- | --- |
| En reposo | 0x00808080 | 0x80800000 |
| A, arriba e izquierda; palanca (1, 1); palanca C con X en −1; L analógico a 0,5 | 0x0189FFFF | 0x01808000 |
| B, X, Y, Z, R, abajo y derecha; palanca con X en −1; palanca C con Y en −1 | 0x0EB60180 | 0x80010000 |

## Sonido

Es un tono senoidal por DMA de sonido, a 32 kHz (AIDFR = 1), en estéreo con los dos canales iguales y amplitud 8192 (−12 dBFS). El búfer tiene 64 muestras estéreo (256 bytes) y vuelve a empezar sin parar.

| Situación | Frecuencia |
| --- | --- |
| Sin pulsar nada | 500 Hz |
| Mientras se mantiene A | 1000 Hz |

Dolphin reproduce los 32 kHz a 32.028 Hz, así que se oyen 500,4 Hz y 1000,9 Hz. Medido en el volcado WAV de Dolphin: 500 Hz, 1000 Hz con A y un pico de 8192.

## Tarjeta de memoria (ranura A)

El programa habla con la tarjeta por EXI (canal 0, dispositivo 0, 16 MHz). Usa estas órdenes:
- identificador: 0x00 0x00;
- leer: 0x52;
- borrar un sector: 0xF1;
- escribir una página de 128 bytes: 0xF2;
- leer el estado: 0x83;
- borrar el estado: 0x89.

Lleva su propio sistema de ficheros, completo:
- directorio en los bloques 1 y 2;
- tabla de bloques en los 3 y 4;
- sumas de comprobación;
- la copia nueva escrita sobre la inactiva, con el contador + 1, primero la tabla y después el directorio.

Así funciona tanto con la tarjeta en bruto como con la tarjeta en carpeta de Dolphin. En carpeta, Dolphin no deja escribir en un bloque que no es de un fichero.

- **Al arrancar**, busca en el directorio un fichero con el juego `ZPCE`, la empresa `99` y el nombre «PuchiEmulator prueba GC». Si lo encuentra y su primer bloque empieza por `PUCHIGC1`, el contador (big endian) y el contador negado, la tarjeta queda «con datos» (indicador verde). El contador se ve en 0x1C y 0x20 y en los bits de abajo a la derecha.
- **Con Start** (al pulsarlo, no mientras se mantiene), guarda el contador + 1. Si el fichero no existe, primero lo crea (un bloque), y luego escribe el registro en la primera página de su bloque. Si sale bien, el indicador de guardado se pone blanco un segundo, y suben el contador de 0x20 y los guardados de 0x24. El indicador de la tarjeta no cambia: es el estado leído al arrancar. Así, después de guardar, hay que reabrir el juego para comprobar que la partida se ha conservado.
- **En carpeta**, Dolphin lo guarda como `99-ZPCE-PuchiEmulator prueba GC.gci`.
- **En una consola real** haría falta además el desbloqueo de la tarjeta, que el programa no hace: Dolphin no lo pide.

## Modo de carga

Se activa con `prueba-gc-carga.iso` (modo 1 en `config.bin`) o con Z pulsado al arrancar (se mira al tercer campo). En cada campo hace dos cosas:
- **Gráficos:** 4000 triángulos morados en la zona de 320, 140, de 100 x 60.
- **Procesador:** 100.000 vueltas de enteros y coma flotante. El resultado queda en 0x34 y lo que tardan, en 0x4C.

El fondo pasa a rojo oscuro y el indicador de modo de carga, a naranja. En Dolphin, con el intérprete con caché, sigue a 60 fotogramas por segundo (sin campos perdidos). El trabajo de procesador tarda unos 150.000 tics de la base de tiempos, unos 3,7 ms de la consola. Los números de `config.bin` se pueden cambiar en `generar.py`.

## Cómo se comprobó

Se comprobó con Dolphin nativo (commit 2a1bcd9, la compilación de `.nucleos/gc/nativo`) y un arnés propio fuera del repositorio. El arnés usaba:
- renderizador por software;
- intérprete con caché;
- SKIP_IPL;
- volcado del sonido;
- tarjeta en bruto, en carpeta o sin tarjeta;
- un guion de botones por fotograma.

Las capturas son el XFB leído de la RAM. Se comprobó lo siguiente:
- los tres discos (ISO, CISO y modo de carga) arrancan;
- todos los botones, las dos palancas y los dos gatillos se ven en pantalla y en el estado;
- el tono cambia con A;
- la tarjeta conserva el contador al cerrar y volver a abrir, en bruto y en carpeta;
- Z al arrancar pasa al modo de carga;
- sin tarjeta, el indicador sale gris.

No se ha probado en una consola real.

## El disco que cambia su código (v0.81.16)

Algunos juegos retocan su propio código al arrancar, y el ejecutable que queda en la memoria ya no es el del disco. `prueba-gc-cambia.iso` lleva el programa compilado con `CAMBIA_CODIGO`: antes de nada cambia la instrucción `li r3,0x1111` de `valor_cambiable()` por `li r3,0x2222` (con `dcbst`, `sync`, `icbi` e `isync`), y en cada fotograma guarda lo que devuelve la función en 0x80002058 y pinta un cuadro en (500, 450) de 100 por 24: verde si devuelve 0x2222 y rojo si no. La app tiene que traducir el código tal como queda en la memoria; con el del disco, el cuadro se volvería rojo. Los otros discos no llevan nada de esto y salen byte a byte igual que antes.

## El disco con copias sueltas (v0.122.0)

Con «Ahorrar batería», la app no dibuja una de cada dos imágenes en los juegos a 60 por segundo. `prueba-gc-ahorro.iso` comprueba que no se pierda lo que un juego copia de la imagen a una textura (el fondo de un menú de pausa, una transición). Lleva ocho cuadros de 14 por 24 en y = 450, desde x = 500 y cada 17. Los seis primeros pintan un cuadrado verde que solo se dibuja y se copia una vez, de la imagen 60 en adelante cada once: unas caen en las imágenes que no se dibujan y otras no. El séptimo, de la imagen 130 a la 149, enseña dos texturas que se turnan, cada una con lo copiado en la imagen anterior. El octavo solo es verde en cuatro imágenes (160, 178, 197 y 215), y en cada una el programa se para: seis campos y, en la última, para siempre. Bien hecho, todos verdes; antes de sus imágenes, grises.

## El disco con trozos borrados (v0.138.0)

`prueba-gc-borrados.iso` lleva otros ocho cuadros en el mismo sitio que el anterior, para lo que el núcleo deja para después o no manda (v0.138.0). De izquierda a derecha: un trozo copiado y borrado a la vez, el mismo copiado otra vez sin dibujar nada, uno borrado y sin dibujar, uno borrado y dibujado, una copia con un trozo borrado y otro no, uno borrado en profundidad, una textura con las coordenadas a otra escala y una constante que cambia mientras dibuja un sombreador que no la lee. Bien hecho, todos verdes.

## El disco con trozos aparte (v0.141.0)

`prueba-gc-aparte.iso` lleva ocho cuadros en el mismo sitio, para lo que el núcleo dibuja en una imagen pequeña porque el juego solo lo quiere para copiarlo. De izquierda a derecha: un trozo que baja más que la pantalla, con la profundidad borrada en la imagen anterior (como en F-Zero GX); una copia a la mitad; un trozo a medio dibujar; tres que una vez de cada 80 hacen algo que no cabe en la imagen pequeña (dibujar fuera, dejar la profundidad y copiar un rectángulo más grande) y guardan lo que salió esa vez; dos copias del mismo trozo con un dibujo en medio; y uno que se queda borrado a la vista. Bien hecho, todos verdes.

`prueba-gc-juntar.iso` lleva otros ocho, para los dibujos pequeños que el núcleo une con uno anterior del mismo estado: verdes si el orden sigue siendo el del juego y rojos si alguno se adelanta. Un verde con mezcla sobre un rojo sin ella; al revés, con otro dibujo del primer estado antes; igual, tapando solo una parte; recortes distintos; dos sumas de color; tiras; la vista movida entre medias, y dos texturas. En la fila de arriba van los dibujos que sí se unen (`glJuntados` en «Rendimiento»). Con la comprobación de lo que se pisa quitada, tres salen rojos.

`prueba-gc-panoramico.iso` dibuja dos cuadros en perspectiva en la fila de abajo. A 4:3, el verde va de la columna 560 a la 640 y el cian queda fuera; con la escena más ancha, el verde va de la 500 a la 560 y el cian entra por la derecha. Con la Y, el programa lo dibuja así él mismo, como un juego que trae el panorámico, y entonces el forzado no se suma.
