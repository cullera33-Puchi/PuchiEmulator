# Programa de prueba propio de PS Vita

`generar.sh` crea `tests/fixtures/prueba-vita.zip`, el juego de prueba de PS Vita. También va en la app (Ajustes, «Juego de PS Vita», «Añadir el programa de prueba»). El programa está escrito desde cero y no lleva nada de Sony: pide las funciones de la consola por su número, con las cabeceras y las herramientas libres de vitasdk, y va sin cifrar ni firmar.

| Fichero | Contenido |
| --- | --- |
| `prueba.c` | El programa: imagen hecha por el procesador, botones, palancas, pantalla táctil, sonido, tres hilos y partida guardada |
| `enlace.ld` | Dónde va cada parte en la memoria |
| `generar.sh` | Lo compila y hace el .zip |

## Cómo se regenera

```sh
apt-get install -y gcc-arm-none-eabi
git clone https://github.com/vitasdk/vita-headers            # c00157c2 en la última compilación
git clone https://github.com/vitasdk/vita-toolchain          # b91658c1; se compila con CMake y necesita libelf 0.8.13
HERRAMIENTAS=<vita-toolchain compilado>/src CABECERAS=<vita-headers> scripts/vita_disco/generar.sh
```

## La pantalla (960 x 544)

- Arriba, tres cuadros: rojo, verde y azul.
- Una fila de doce cuadros grises, uno por botón, que se ponen amarillos al pulsarlo: arriba, abajo, izquierda, derecha, triángulo, círculo, equis, cuadrado, L, R, Select y Start.
- Dos puntos blancos que siguen a las palancas y un cuadro magenta debajo de cada dedo en la pantalla táctil.
- Un cuadro amarillo que se mueve solo (cuentas con decimales).
- Abajo: las imágenes hechas, en blanco; las veces que se ha guardado la partida, en amarillo (Start guarda), y las vueltas del segundo hilo, en azul.
- Suena un tono de 500 Hz, o de 1.000 con la equis.
