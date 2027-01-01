# PuchiEmulator para Windows

El programa de la ROG Ally (v0.222.0; hasta entonces, PuchiSincro, solo la sincronización). Es la misma app del iPhone, compilada con
`npm run build:ordenador` y metida dentro de un ejecutable en Go que la sirve en 127.0.0.1:47821, en una ventana de Edge a pantalla completa, y
abre los juegos en los emuladores de Windows.

- Se copia a `%LOCALAPPDATA%\Programs\PuchiEmulator`, sin permisos de administrador. Sus datos siguen en `%LOCALAPPDATA%\PuchiSincro`. No está
  firmado: SmartScreen avisa la primera vez.
- `compilar.sh [carpeta]` hace la app, pasa las pruebas y deja `PuchiEmulator.exe` y `version.json`. Lo hace GitHub al publicar: no va en el
  repositorio.
- A internet salen la descarga de los emuladores, de su web, la de las versiones nuevas del programa y, desde la página, las carátulas y
  Google Drive.

## Qué hay en cada fichero

- `app.go`, `servidor_app.go`: la página y lo que pide (`/app-api/`).
- `juegos.go`, `nuevos.go`: encontrar los juegos, traerlos de iCloud y reconocer los que no están en la biblioteca.
- `jugar.go`: abrir un juego, las horas y la partida antes y después.
- `emuladores_app.go`, `imagen.go`, `mandos.go`: bajar y preparar cada emulador, y sus ajustes de imagen y botones, que se devuelven al cerrar.
- `actualizar.go`: la versión nueva.
- El resto es la sincronización de partidas.

## Carpetas de iCloud Drive

- `PuchiEmulator/Partidas`: «Partidas del iPhone <fecha>.zip» y «Partidas de Windows <fecha>.zip». Se conservan 10 de cada.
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
- Cambiar los ajustes de un emulador (`Preparar`) solo cuando lo pide el usuario; la tarjeta de antes no se toca.
- Si cambia el formato del paquete o la huella: subir su versión en los dos lados y rehacer `testdata/del-iphone.zip` con
  `PUCHI_MUESTRAS=1 npx vitest run src/lib/sincro`.

## Qué emuladores

Con el iPhone: PCSX2, Dolphin, PPSSPP, DuckStation, Azahar, Vita3K, melonDS y RetroArch (las demás consolas). Solo copia de
seguridad: RPCS3, Xenia, Ryubing o Ryujinx, Eden, Cemu y Flycast. Cada uno se define en `emuladores.go` y, si se pasa con
el iPhone, en `destinos.go`.
