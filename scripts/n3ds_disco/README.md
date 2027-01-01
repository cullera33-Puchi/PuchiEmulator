# Juego de prueba propio de Nintendo 3DS

`generar.py` crea los ficheros de prueba de 3DS de `tests/fixtures`. El programa, el arranque, los sombreadores, el icono y el empaquetado son propios. Se compila con las bibliotecas de la comunidad libctru, citro3d y picasso (devkitPro, licencia zlib y MIT), sin el SDK ni datos de Nintendo: las firmas van a cero y nada va cifrado, así que lo abre un emulador y no una consola sin modificar.

| Fichero | Contenido |
| --- | --- |
| `prueba.c` | El programa: cubos con textura y luz, transparencias, mando, táctil, sonido, partida y las comprobaciones |
| `ojos.c` | Otro programa: la escena de arriba, dibujada una vez por ojo, y paradas cortas con una imagen quieta (v0.198.0). Con `VARIANTE` 1 o 2 y `CUANDO`, los dos casos de la v0.214.0: una parada justo después de una imagen saltada y una pausa que usa la última imagen de fondo |
| `luz.v.pica` y `plano.v.pica` | Sombreadores de vértices de la tarjeta gráfica de la consola |
| `crt0.S`, `sistema.c`, `enlazar.ld` e `inc` | El arranque, lo que newlib y libctru necesitan del sistema y dónde va cada parte |
| `generar.py` | Compila y empaqueta: `.cxi` (programa), `.3ds` (cartucho) y `.cia` (paquete) |

## Cómo se regenera

```sh
apt-get install -y gcc-arm-none-eabi libnewlib-arm-none-eabi g++
mkdir comunidad && cd comunidad
git clone https://github.com/devkitPro/libctru    # b6a14879
git clone https://github.com/devkitPro/citro3d    # 9f21cf7b
git clone https://github.com/devkitPro/picasso    # d522455e
cd .. && python3 scripts/n3ds_disco/generar.py comunidad
```

| Fichero | Qué es |
| --- | --- |
| `prueba-3ds.3ds`, `.cxi` y `.cia` | El mismo juego en los tres formatos |
| `prueba-3ds-carga.3ds` | El mismo programa con muchos más cubos y cuentas, para medir |
| `prueba-3ds-ojos.3ds` | `ojos.c`: los dos ojos en la misma imagen, para «Ahorrar batería» y para lo que se deja de dibujar del ojo derecho |
| `prueba-3ds-comparte.3ds` | `ojos.c` con `VARIANTE` 3: la profundidad de una pantalla y el color de otra en la misma memoria, con distinto ancho (v0.221.0) |
| `prueba-3ds-mitad.3ds` | Lo mismo con la otra imagen de 16 bits (`MITAD`, v0.229.0) |

## Las pantallas

Arriba (400 x 240):

- Tres cubos que giran, con textura a cuadros y luz; uno, translúcido.
- Arriba a la izquierda, cuatro cuadros de comprobación, verdes si van bien: la profundidad, las cuentas, la partida (gris hasta que se escribe) y el sonido.

Abajo (320 x 240, la táctil):

- Doce cuadros, uno por botón, en este orden: A, B, X, Y, L, R, Start, Select, arriba, abajo, izquierda y derecha, blancos al pulsarlos.
- Un recuadro oscuro con un cuadro amarillo que sigue al botón deslizante.
- Un cuadro magenta donde se toca.
- Un cuadro cian por cada vez que se ha guardado la partida (con Start). La franja de abajo es azul si ya había partida al arrancar y marrón si no.
- Suena un tono de 500 Hz, o de 1.000 con X.
