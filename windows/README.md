# PuchiSincro

Programa de Windows (v0.164.0) que tiene al día las partidas de los emuladores y las de PuchiEmulator en el iPhone, por
iCloud Drive, y guarda una copia de seguridad de las partidas de todos los emuladores. La otra mitad está en la app:
`src/lib/sincro` y `src/componentes/PartidasWindows.tsx`.

- Un solo ejecutable en Go, sin instalador aparte ni permisos de administrador: se copia a
  `%LOCALAPPDATA%\Programs\PuchiSincro`. Sus datos (ajustes, estado, registro y lo que había antes de cada cambio), en
  `%LOCALAPPDATA%\PuchiSincro`. No está firmado: SmartScreen avisa la primera vez.
- La pantalla es una página propia servida en 127.0.0.1, con clave, en una ventana de Edge. No sale nada a internet: lo
  único que sube es lo que deja en la carpeta de iCloud Drive.
- `compilar.sh` pasa las pruebas y deja `public/windows/PuchiSincro.exe`, que va compilado en el repositorio, como los
  núcleos. La versión es la de `package.json`: al cambiar el programa, volver a compilar.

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
