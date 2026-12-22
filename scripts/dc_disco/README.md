# Disco de prueba propio de Dreamcast

`generar.py` crea los discos de prueba de Dreamcast de `tests/fixtures`. Todo es propio y está escrito desde cero: el programa, el arranque y el empaquetado del disco. No lleva KallistiOS, ni el SDK, ni el arranque (IP.BIN) ni ningún otro dato de Sega: el IP.BIN solo tiene los campos de la cabecera y un salto al programa. Por eso arranca con la BIOS imitada de Flycast y no con la real, que comprueba el código de Sega del IP.BIN.

| Fichero | Contenido |
| --- | --- |
| `crt0.S` | Arranque: pila, BSS, modo de la coma flotante y vectores de las interrupciones |
| `prueba.c` | El programa: PowerVR, Maple (mando y tarjeta), AICA y las comprobaciones |
| `enlazar.ld` | El programa en 0x8C010000 |
| `generar.py` | Compila el programa y escribe el GDI con sus tres pistas y el CHD |

## Cómo se regenera

```sh
apt-get install -y gcc-sh4-linux-gnu mame-tools
python3 scripts/dc_disco/generar.py            # escribe en tests/fixtures
python3 scripts/dc_disco/generar.py --obj DIR  # deja los intermedios en DIR
```

| Disco | Qué es |
| --- | --- |
| `prueba-dc.gdi`, con `prueba-dc-01.bin`, `-02.raw` y `-03.bin` | GD-ROM con dos pistas de la zona de baja densidad (datos y música) y la de datos de la de alta |
| `prueba-dc-carga.gdi`, con sus tres pistas | El mismo programa con muchos triángulos y cuentas, para medir |
| `prueba-dc.chd` | `prueba-dc.gdi` en CHD, con chdman |

## La pantalla (640 x 480)

- Fondo azul; rojo si la tarjeta de memoria ya tenía la marca al arrancar, y verde mientras se pulsa A.
- Arriba, nueve cuadros, uno por botón: A, B, X, Y, Start y las cuatro direcciones. Blancos al pulsarlos.
- Una textura de cuatro colores, que cambia con B, y un cuadro translúcido.
- Abajo a la izquierda, un cuadro amarillo que sigue a la palanca y dos barras con los gatillos.
- Abajo a la derecha, cuatro cuadros de comprobación, verdes si va bien: la profundidad, el código que se cambia a sí mismo, las cuentas y, después de pulsar Start, la marca escrita en la tarjeta.
- Suena un tono de 441 Hz, de 882 con X.
- Con la cruceta arriba, el programa va con una imagen de adelanto y sin ritmo fijo: en el mismo refresco enseña una imagen y empieza la siguiente, y una de cada dos veces la siguiente espera a otro refresco (como Ecco the Dolphin, que parpadeaba hasta la v0.87.1).
- Con la cruceta abajo, la imagen la escribe el procesador, a 320 x 240 y sin el PowerVR: cuatro cuadrantes, amarillo, magenta, cian y blanco.

El programa deja su estado en la RAM, en 0x8C00E000 (`ESTADO` en `prueba.c`): la marca, las imágenes, los botones, la tarjeta, los tics del reloj, las comprobaciones, una suma y las vueltas de la carga.
