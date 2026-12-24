# Disco de prueba propio de PSP

`generar.py` crea los discos de prueba de PSP de `tests/fixtures`. Todo es propio y está escrito desde cero: el programa, el ejecutable, la tabla de funciones del sistema y el empaquetado del disco. No lleva el SDK de la comunidad ni ningún dato de Sony: las funciones del sistema se piden por su número (el principio del SHA-1 de su nombre), el `PARAM.SFO` solo tiene el título y un código inventado, y el `EBOOT.BIN` no va cifrado, así que lo abre un emulador y no una consola sin modificar.

| Fichero | Contenido |
| --- | --- |
| `prueba.c` | El programa: listas de dibujo para la tarjeta gráfica, mando, sonido, partida guardada y las comprobaciones |
| `enlazar.ld` | Dónde va cada parte del programa en la memoria |
| `generar.py` | Compila el programa, lo convierte en un ejecutable de PSP y escribe la ISO, el CSO y el CHD |
| `texturas.py` | Escribe `prueba-psp-texturas.zip`, un pack de texturas en HD con imágenes propias para las dos del cuadro con textura (v0.90.0) |

## Cómo se regenera

```sh
apt-get install -y clang lld mame-tools
python3 scripts/psp_disco/generar.py            # escribe en tests/fixtures
python3 scripts/psp_disco/generar.py --obj DIR  # deja los intermedios en DIR
```

| Disco | Qué es |
| --- | --- |
| `prueba-psp.iso`, `.cso` y `.chd` | El mismo disco en los tres formatos |
| `prueba-psp-carga.iso` | El mismo programa con muchos triángulos y cuentas, para medir |
| `prueba-psp-escena.iso` | Una escena en 3D como las de los juegos (v0.120.0, `ESCENA` en `prueba.c`): 160 objetos con cuatro formas de vértice, tres texturas, luces, niebla, mezclas, recorte por alfa, índices y tiras, y un marcador con letras. Cada imagen depende solo de su número, para comparar dos versiones del dibujo Desde la v0.122.0, con seis figuras que llevan vértices de más. |
| `prueba-psp-una-vez.iso` | Una textura que el juego dibuja una sola vez con la pantalla quieta y usa después de 30 imágenes (v0.122.0, `UNA_VEZ`): toda la pantalla verde; la mitad derecha, negra si se pierde |

## La pantalla (480 x 272)

- Fondo rojo; azul si la partida ya tenía la marca al arrancar, y verde mientras se pulsa el triángulo.
- Arriba, doce cuadros, uno por botón: equis, círculo, cuadrado, triángulo, L, R, Start, Select y las cuatro direcciones. Blancos al pulsarlos.
- Una textura de cuatro colores, que cambia con el círculo; un cuadro magenta en 3D, con sus matrices, y uno translúcido.
- Abajo a la izquierda, un cuadro amarillo que sigue a la palanca.
- Abajo a la derecha, cuatro cuadros de comprobación, verdes si va bien: la profundidad, el código que se cambia a sí mismo, las cuentas y, después de pulsar Start, la partida escrita.
- Suena un tono, más agudo con el cuadrado.
- Con la cruceta abajo, la imagen la escribe el procesador, sin la tarjeta gráfica: cuatro cuadrantes de colores.
- Con la cruceta arriba, el programa va a menos imágenes y sin ritmo fijo, para comprobar que no llega ninguna vacía.

El programa deja su estado en la variable `estado` de `prueba.c`: las imágenes, los botones, la palanca, las comprobaciones y una suma.
