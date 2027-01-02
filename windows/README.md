# PuchiEmulator para Windows

El programa de la ROG Ally (v0.222.0; hasta entonces, PuchiSincro, solo la sincronización). Es la misma app del iPhone, compilada con
`npm run build:ordenador` y metida dentro de un ejecutable en Go que la sirve en 127.0.0.1:47821, en una ventana de Edge a pantalla completa, y
abre los juegos en los emuladores de Windows.

- Se copia a `%LOCALAPPDATA%\Programs\PuchiEmulator`, sin permisos de administrador. Sus datos siguen en `%LOCALAPPDATA%\PuchiSincro`. No está
  firmado: SmartScreen avisa la primera vez.
- `compilar.sh [carpeta]` hace la app, pasa las pruebas y deja `PuchiEmulator.exe` y `version.json`. Lo hace GitHub al publicar: no va en el
  repositorio.
- `sdl.sh` baja SDL 3 (licencia zlib, con su suma comprobada), que lee los mandos por Bluetooth. Va dentro del ejecutable.
- A internet salen la descarga de los emuladores, de su web, la de las versiones nuevas del programa y, desde la página, las carátulas y
  Google Drive.

## Qué hay en cada fichero

- `app.go`, `servidor_app.go`: la página y lo que pide (`/app-api/`).
- `juegos.go`, `nuevos.go`: encontrar los juegos, traerlos de iCloud y reconocer los que no están en la biblioteca.
- `jugar.go`: abrir un juego, las horas y la partida antes y después.
- `emuladores_app.go`, `imagen.go`, `mandos.go`: bajar y preparar cada emulador, y sus ajustes de imagen y botones, que se devuelven al cerrar.
- `mando.go`, `mando_windows.go`: con qué mando se juega y qué botón es cada uno en cada emulador. El de la consola, por XInput; los demás,
  por SDL.
- `recomendar.go`, `recomendar_windows.go`: los ajustes que pone la app en «Auto» según dónde se juega y cómo ha ido cada juego, la pantalla a 60
  y el máximo rendimiento mientras se juega. Lo aprendido, en `ajustes-aprendidos.json`.
- `mando_wii.go`, `mando_wii_windows.go`: el mando de la Wii de verdad. Emparejarlo va en otro proceso (`PuchiEmulator.exe mando-wii`), para que el
  Bluetooth de Windows no pueda parar el programa, y los ajustes se ponen en Dolphin (`WiimoteNew.ini`) y Cemu (`controller1.xml`). Cómo se empareja
  (la clave es la dirección del adaptador al revés) se ha aprendido de Dolphin (GPLv2 o posterior).
- `menu.go`: el menú encima del juego. La ventana de la app va por delante de todas solo mientras está abierto.
- `switch.go`, `ps3.go`, `wiiu.go`, `wiiu_imagen.go`, `xbox.go`, `carpetas.go`: lo propio de cada consola.
- `partidas_juego.go`: una copia de la partida al cerrar cada juego, y volver a una de antes.
- `exes.go`: dónde está cada emulador, recordado. Lo que ponga, quite o mueva uno llama a `olvidarExes`.
- `actualizar.go`: la versión nueva del programa. `al_dia.go`: la de cada emulador, con la de antes guardada al lado. `visual_windows.go`: el Visual C++
  de Microsoft.
- El resto es la sincronización de partidas.

## Carpetas de iCloud Drive

- `PuchiEmulator/Partidas`: «Partidas del iPhone <fecha>.zip» y «Partidas de Windows <fecha>.zip». Se conservan 10 de cada.
- `PuchiEmulator/Copias de Windows/Por juego`: la partida de cada juego al cerrarlo, las 15 últimas.
- `PuchiEmulator/Copias de Windows`: la copia de todos los emuladores. Se conservan 7. Lleva solo partidas: ni juegos, ni
  BIOS, ni claves.

## Reglas

- Una partida se reconoce por su huella (`huella`), que tiene que salir igual aquí y en la app, y lleva las de antes
  (`previas`): si la de un lado está entre las de antes del otro, el otro va por delante; si no, se ha jugado en los dos y se
  pregunta. Las fechas solo se enseñan.
- Nunca se escribe con el emulador abierto, y antes de escribir se guarda lo que había (`guardarPrevias`, `deshacer`).
  Después se relee: si no ha quedado igual, se devuelve lo de antes.
- Todo lo que escriba o borre en la carpeta de un emulador pasa por `escribirFechado` o `quitar`, que guardan antes el
  fichero que había (`antes/ficheros`). Un error al leer nunca es «no hay partida»: con `leerSiHay` y `listar`.
- Si el emulador está abierto se pregunta justo antes de cada escritura (`seguroCerrado`); si Windows no lo dice, no se escribe.
- Dos juegos del iPhone que en Windows son la misma partida (`sitioDe`): solo va el que se jugó el último.
- Lo que se está cambiando se apunta antes (`AMedias`) y se acaba o se devuelve al arrancar y antes de leer ninguna partida (`acabarCambio`,
  v0.233.0): si se va la luz a mitad, media partida no se toma por una nueva.
- Los juegos que guardan en el mismo fichero (`sitiosDe`) van juntos, y dos consolas con el mismo fichero de RetroArch se preguntan (`Mezclada`).
- Las fechas que salen de aquí nunca van por delante de la hora de ahora, y un fichero nuevo nunca se llama como uno que ya está (`siguienteNombre`).
- Si la lista de lo que se sabe (`estado.json`) no se puede leer, no se escribe encima (`ilegible`).
- Lo que se baja de Internet, solo por https, también tras una redirección, y comprobado con la suma que da GitHub. Falta firmar la lista de
  versiones del propio programa con una clave que no esté en GitHub.
- Cambiar los ajustes de un emulador (`Preparar`) solo cuando lo pide el usuario; la tarjeta de antes no se toca.
- Nintendo Switch: las claves y el firmware los pone el usuario, de su consola. La app nunca los busca en internet ni los nombra con una
  dirección. El firmware de PlayStation 3, solo de la web de PlayStation. El `keys.txt` de Wii U, también del usuario.
- RPCS3 instala el firmware y los .pkg con `--headless`: con `--no-gui` no puede. RetroArch no sabe ir a una ranura por su número: se sube y se
  baja de una en una.
- Si cambia el formato del paquete o la huella: subir su versión en los dos lados y rehacer `testdata/del-iphone.zip` con
  `PUCHI_MUESTRAS=1 npx vitest run src/lib/sincro`.

## Qué emuladores

Con el iPhone: PCSX2, Dolphin, PPSSPP, DuckStation, Azahar, Vita3K, melonDS y RetroArch (las demás consolas). Solo copia de
seguridad: RPCS3, Xenia, Ryubing o Ryujinx, Eden, Cemu y Flycast. Cada uno se define en `emuladores.go` y, si se pasa con
el iPhone, en `destinos.go`.
