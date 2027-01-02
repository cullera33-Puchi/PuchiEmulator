# Cambios

## 0.236.0 (02/01/2027)

- **«¿A qué juego ahora?»: tocar la carátula abre la ficha del juego.** Pedido por el usuario. Es la misma ficha de la biblioteca y del inicio (capturas, notas, horas, estados, favorito, plan y listas), encima de la propuesta: al cerrarla se vuelve a ella con el mismo juego a la vista, y lo que se cambie en la ficha ya cuenta en lo que se propone. En la propuesta grande se abre tocando en cualquier parte de ella; en las de debajo, en su carátula, y el resto de la fila sigue abriendo el juego. Si se abre el juego desde la ficha, se cierran las dos.
- **Con el mando**: subiendo desde «Jugar» se llega a la propuesta, y X o Y abren la ficha de lo marcado. La barra de ayuda lo dice, también en la ROG Ally.
- **Pruebas**: en el navegador, abrir y cerrar la ficha desde las dos clases de propuesta, un favorito puesto y quitado desde ella, y el camino entero con el mando.

## 0.235.0 (02/01/2027)

- **PlayStation 2, GameCube y Nintendo 3DS sin el tirón de los guardados.** Cada cinco minutos de juego, la app guarda sola el punto donde se está. En los registros del iPhone, en PlayStation 2 el juego se paraba entonces unos 200 ms (`huecoMax`). Ahora solo se para para copiar el momento y se comprime a ratos de 3 ms entre fotogramas (`EstadoARatos`), como ya hacía el guardado rápido de PlayStation 2 desde la v0.165.0. En GameCube y 3DS, también el guardado rápido. Y cargar un estado ya no espera, en PlayStation 2 y 3DS, a comprimir la copia de «Deshacer».
- **Nintendo 3DS: cargar un estado ya no compila otra vez los sombreadores.** Azahar rehace todo el dibujo al cargar, y la app volvía a compilar la lista entera del juego y a esperarla; los de antes se quedaban además en la tarjeta gráfica. Ahora se conservan mientras el contexto sea el mismo. En un combate de Super Smash Bros., la primera imagen tras cargar pasa de unos 2.400 a unos 80 ms, medido aquí y sin tarjeta gráfica de verdad. La imagen es idéntica a la de antes en cinco cargas seguidas de tres guardados. Comprobado de paso que ninguna otra consola deja restos en la tarjeta gráfica al cargar.
- **GameCube: los estados, sin pasar por ficheros.** Ocupan 92 MB y se copiaban tres veces más, con esperas sueltas de 400 a 700 ms. Guardar y cargar pasan aquí de 285 a unos 90 ms. El formato es el mismo y los estados de antes se cargan igual.
- **3DS: la memoria de los estados, por tiras.** Boost guardaba una a una las entradas de dos tablas de un millón por programa. Guardar para el juego 54 ms en lugar de 596, con los bytes idénticos (176 MB, ninguno distinto), y la primera vez la memoria crece unos 135 MB. La lista de sombreadores, que se escribe cada diez segundos si hay alguno nuevo, se comprime en la cuarta parte del tiempo.
- **Revisión independiente de los guardados, con cinco casos corregidos antes de publicar**: un guardado rápido pedido justo durante el punto de control cogía un momento algo posterior; si un estado no se puede cargar ni se puede volver al de antes, la partida se para y no guarda nada más; en GameCube con trucos ya no se piden dos copias a la vez; con dos discos, el estado lleva el que había al pedirlo; y dos puntos donde se dejó nunca se escriben a la vez.
- **Registro**: «Estado cargado» dice lo que ha parado el juego (`msCopia`, `msCargar`), y el arranque de GameCube, lo que tarda en preparar los sombreadores comunes y en leer la lista.
- **Pruebas**: `motorEstados.test.ts` mezcla guardados, cargas y «Deshacer» en cualquier orden y exige que cada uno tenga su momento exacto; `estadoARatos.test.ts`; y en el navegador, el punto de control y «Deshacer» con el juego en marcha en las tres consolas.
- Mirado y sin ganancia: el código de los juegos de PlayStation 2 y GameCube. En diez guardados, el 99 % o más va ya traducido y no queda ningún trozo lento.

## 0.234.0 (02/01/2027)

- **Nintendo 3DS, menos trabajo del procesador.** Los juegos llevan delante de muchas funciones una instrucción que no hace nada (`NOP`), y el intérprete de Azahar la leía como otra que el traductor no sabe hacer (`MSR`, sin ningún campo que escribir). Todos los trozos que empezaban por ella se quedaban en el intérprete para siempre. En un combate de Super Smash Bros., de unos 1.620 trozos interpretados por pantalla a unos 140, que son casi todos llamadas al sistema, y un 12 % menos de saltos entre trozos traducidos. Entre un 3 y un 9 % menos de tiempo por pantalla en dos guardados, medido con el motor de Chrome y sin la tarjeta gráfica, no en el iPhone. La imagen es idéntica a la de la v0.233.0, también con el intérprete, y 4.000 programas al azar, también con esas instrucciones, dan lo mismo por los dos caminos. Probado y descartado: trozos traducidos más grandes o más pequeños, que no ganan nada.
- **Pruebas**: emparejar el mando de la Wii en el Windows de GitHub, que no tiene Bluetooth.

## 0.233.0 (02/01/2027)

«¿A qué juego ahora?» rehecho a petición del usuario, papelera de estados, el mando de la Wii de verdad en la ROG Ally y una revisión independiente a fondo, sobre todo del programa del ordenador.

- **«¿A qué juego ahora?»** (petición del usuario: con un rato proponía juegos de rol de 60 horas, y tenía en cuenta los que solo está probando).
  - Con «Un rato» no sale ningún juego de más de 12 horas, salvo que hoy se pueda terminar, y los más cortos van delante. Con «Una hora», los de más de 30 quedan detrás. «Sin prisa», todos.
  - Sale de toda la biblioteca: haber abierto un juego para probarlo no lo pone ni delante ni detrás. Solo cuentan como empezados los que están en «Jugando» y los del plan.
  - Sin mando, solo los que se sabe que van bien con la pantalla o los de consolas que van cómodas. Con mando, los que lo necesitan suben un poco.
  - Entre los que empatan, cada día salen otros. Cada propuesta dice lo que dura, y la hoja avisa de cuántos juegos no se sabe, porque salen detrás.
- **Estados borrados hace poco**: borrar un estado, o guardar encima de uno, lo deja siete días en una papelera, de donde se recupera desde las opciones del juego. No pasa de 400 MB y se vacía sola si falta sitio.
- **Ratos sueltos de un año a otro**: al empezar el año, la app ofrece seguir con los del anterior, sin mezclar las horas.
- **El mando de la Wii de verdad en la ROG Ally** (Wii y Wii U): se empareja desde la app con el botón rojo y se queda emparejado, también con el Nunchuk. Con un mando normal, cada juego de Wii empieza con lo que mejor le va (Nunchuk, de lado o clásico) y se cambia desde el menú. Las medidas del Bluetooth de Windows se comprueban en GitHub; sin probar con un mando de verdad.
- **Revisión independiente** (cinco revisiones, unos 60 fallos, corregidos con pruebas). Los que podían costar una partida:
  - Si se iba la luz mientras se ponía una partida en el emulador, la media partida se tomaba después por una nueva. Ahora se acaba o se devuelve al arrancar.
  - Con el reloj del ordenador atrasado, una copia podía escribirse encima de otra. Con el adelantado, lo jugado después en el iPhone no se apartaba.
  - Dos juegos que guardan en el mismo fichero podían pisarse. Ahora van juntos o se pregunta.
  - Elegir «la del iPhone» no se subía en un juego con muchas partidas pasadas, y se volvía a preguntar cada vez. Una tarjeta vaciada desde el propio juego, también.
  - Actualizar un emulador borraba lo que hubiera en la carpeta de la versión nueva. Ahora se aparta.
- **La app del ordenador, con el mando**: pasar por los estados de un juego con la cruceta ya no los cambia (quitaba «Terminado», con su fecha y su nota). Cambiar el nombre va con la app y no con una ventana de Windows. Select pulsa «Deshacer» en los avisos. «Todos los juegos» está en el inicio. Los enlaces se enseñan para abrirlos en el móvil, y no sale nada que pida ratón.

## 0.232.0 (02/01/2027)

Tercera parte de la noche del 1 al 2 de enero, con el plan que aprobó el usuario («dale a fondo con todos»).

- **Persona 4 Golden (PS Vita), más de un tercio menos de trabajo en la calle comercial** y con tiempo de sobra para sus 30 imágenes por segundo:
  - Dos de cada tres llamadas a la consola solo leían un número de la memoria. Ahora son dos instrucciones del propio juego, como en la consola, y el traductor las mete en línea (`guest_getter`). Cada una contaba además en el reloj del juego como una llamada al sistema: en la calle se gastaban así 11 de los 16,7 ms de cada campo, y el juego no tenía ni un momento libre. Andando por ella, el juego enseñaba de 26 a 30 imágenes por segundo por muy rápido que fuera el iPhone; ahora, 30 siempre.
  - El hilo principal del juego espera a los otros dando vueltas, y cada vuelta gastaba un turno entero para nada. Ahora se reconoce y el turno se da por pasado (`look_for_spin`; `esperas` en «Rendimiento»).
  - El resto de llamadas cortas, por un camino más directo.
  - Medido aquí con el motor de Chrome y sin la tarjeta gráfica, no en el iPhone. La misma imagen en la calle y la escena de clase del 13 de abril, entera.
- **Partidas entre el iPhone y la ROG Ally**: dos revisiones independientes encontraron una docena de casos que podían confundir, y están corregidos con sus pruebas. Los principales:
  - Las horas jugadas en el ordenador contaban como jugadas en el iPhone sin guardar: salía un aviso que no tocaba y se gastaba una ranura de estado cada vez.
  - Una partida borrada a propósito en el iPhone volvía sola al sincronizar. Con el fichero de Windows, pedida a mano, sí vuelve.
  - Si Google no responde al abrir un juego en el ordenador, lo dice y deja elegir entre volver a probar o jugar sin mirarlo. Para abrir el juego basta con que haya llegado lo del iPhone: la subida sigue sola.
  - Con dos cuentas de Google distintas, avisa de que en esa no hay nada del otro aparato.
  - Mientras hay un juego abierto en el ordenador no se cambia ninguna partida, tampoco por iCloud.
  - El paquete que se guarda en iCloud lleva siempre un nombre posterior al anterior, aunque el reloj del ordenador se atrase, y los juegos de PlayStation se reparten por el nombre de su fichero.
- **Jak and Daxter (PlayStation 2)**: mirado a fondo y sin cambios. El trabajo está muy repartido, y lo que queda por quitar son mejoras de un 1 o un 2 % cada una.

## 0.231.0 (02/01/2027)

Segunda parte de la noche del 1 al 2 de enero: los puntos 7 y 8 del plan del usuario (Jak and Daxter y Persona 4 Golden).

- **Jak and Daxter (PlayStation 2), la mitad de código** (`ps2_ajuste` 122 y 123): el traductor del procesador era el único sin tope de tamaño. Había trozos de hasta 372 KB, que Safari no optimiza del todo, y cada uno se rehacía entero por ocho accesos mal previstos, hasta 25 veces. Ahora no pasan de 95 KB y se rehacen cuando compensa. En el banco, de 32 a 38 MB de código creado en los primeros campos a entre 15 y 17; con siete cargas seguidas, de 22,8 a 9,8 MB. En los demás juegos probados no cambia.
- **Persona 4 Golden (PS Vita), un 25 a un 30 % menos de procesador en la calle comercial** (`is_short_import`, `Importa`): el juego hace unas 36.000 llamadas a la consola por pantalla, casi todas cortas, y cada una deshacía todo el código traducido en marcha y volvía a entrar. Ahora se atienden sin salir. Medido aquí con el motor de Chrome y sin contar la tarjeta gráfica, no en el iPhone.
- **Revisión independiente** de los dos cambios antes de publicar: un fallo raro en PlayStation 2 (una región sin las banderas de la VU0 si al recortar otra se veía por primera vez que el juego las lee) y cuatro detalles, corregidos.
- **Wii U en la ROG Ally, corregido** (otra revisión independiente, de la pantalla del mando de la v0.230.0): a los 50 segundos de cualquier juego, el programa de la Ally se habría caído. Go solo admite 2.000 llamadas distintas para Windows, y cada búsqueda de la ventana del juego gastaba una. Ahora hay una para todo el programa. Además: al poner la pantalla ya no se toca sola en el centro; el puntero y los toques no van a otra ventana que se ponga delante; el botón del ratón no se queda apretado si el juego se cierra o se abre el menú; el cambio de pantalla no se pierde en una carga, y dos toques rápidos en el mismo sitio cuentan los dos.
- **Programa de la ROG Ally, más seguro** (tercera revisión, de lo que solo funciona en Windows; siete correcciones, sin probar en la Ally): si la ventana de la app se cierra con el menú abierto, Select con Start la abre otra vez; un juego parado por el menú sigue aunque el programa se cierre a la fuerza (`parado.json`); el cierre se vuelve a pedir si el emulador no tenía ventana en ese momento; el juego que se asoma al abrirse y el menú ya no se quitan el sitio; «Suspender» suspende y no hiberna; un mando a medio desconectar no deja el juego abriéndose, y dos recursos de Windows se devuelven en su sitio.
- **Pruebas con el motor de Safari**: ajustadas las dos que seguían en rojo.

## 0.230.0 (02/01/2027)

Plan de la noche del 1 al 2 de enero, en una sola versión.

- **Jak and Daxter y el resto de PlayStation 2, sesiones largas con muchas cargas**: en el registro del usuario del 1/1, tras unos 40 minutos y muchas cargas, el espacio de Safari para el código compilado se llenaba y el juego se paraba unos 80 ms cada 1,2 segundos. Cada carga de estado rehacía unos 140 KB de código, porque lo aprendido de un trozo se perdía al quitarlo: ahora, entre 0 y 50. Si aun así falta sitio, los intentos se espacian de 3 a 30 segundos, se hace limpieza al cargar un estado, y un trozo que se rehace y no cabe se queda como estaba en lugar de perderse. Con tres guardados del usuario, diez cargas seguidas con un espacio de 64 MB sin agotarlo. Que la limpieza devuelva el sitio solo se puede ver en el iPhone.
- **Lo mismo en las demás consolas con traductor** (`src/emulador/sitioCodigo.ts`): si al crear un módulo Safari dice que no le queda sitio, se hace limpieza y se vuelve a intentar.
- **Mando sin esperas en los menús** (`src/lib/cadaRefresco.ts`): con la pantalla quieta, Safari puede dejar de avisar de los refrescos, y la configuración del mando no leía los botones.
- **Listas, «¿A qué juego ahora?» y juegos olvidados**: una revisión independiente encontró catorce fallos, corregidos. Los que más se notarían: lo jugado en el otro aparato cuenta como la última vez, dos listas con el mismo nombre hechas en cada aparato quedan en una, una copia que se elige devuelve la lista que se borró, y las notas largas de un juego se leen enteras con el mando.
- **ROG Ally, RetroArch sin la pregunta del cortafuegos**: la app ya no le manda nada por la red. Guarda y carga con las teclas de RetroArch, y los guardados rápidos del usuario se apartan y se devuelven.
- **ROG Ally, la pantalla del mando de la Wii U** (`windows/pantallita.go`): Select con R3, o desde el menú, la pone en lugar de la de la tele. La palanca derecha mueve el puntero y, al apretarla, se toca; en un mando de PlayStation, también apretando el panel. En la pantalla de la Ally, con el dedo.
- **ROG Ally, Wii U: Select con Start cerraba el juego**: era la orden de salir que la app le ponía a Cemu antes de tener su menú, y el juego se cerraba detrás de él. Quitada, también en los Cemu ya preparados. Visto leyendo el código de Cemu, no en la Ally.
- **ROG Ally, revisión de la v0.228.0 y de esta**: el menú cerrado mientras un juego se volvía a abrir, las copias «Antes de» con el mismo nombre, y el firmware de Switch que tarda en bajar de iCloud.
- **Pruebas con el motor de Safari**: llevaban desde noviembre en rojo. No era la app: el WebKit de Linux se cae en su propio compositor, que en el iPhone no existe. Van en dos mitades, con más intentos.

## 0.229.0 (02/01/2027)

Cuatro ideas aprobadas por el usuario el 1/1 y lo que enseñó su registro de Super Smash Bros. (3DS).

- **«¿A qué juego ahora?»** (`src/lib/queJuego.ts`, `QueJuego.tsx`), junto a «Seguir jugando» y, en la vista de consola, arriba: según el rato que hay y si se tiene el mando, propone un juego con sus porqués (a medias, el plan del mes, ratos sueltos, lo que le falta, cómo va sin mando). «Otro» pasa al siguiente.
- **Volver a un juego olvidado** (`Olvidado.tsx`): si hace dos semanas o más que no se abre y tiene notas, antes de jugar salen las notas y lo jugado.
- **El resumen de un mes o de un año como imagen** (`imagenResumen.ts`): horas, terminados con su carátula y su nota, y lo más jugado. Se dibuja en el iPhone y sale por la hoja de compartir.
- **Listas propias** (`listas.ts`, `Listas.tsx`, almacén `listas`, IndexedDB versión 10): desde las opciones de un juego; filtran cada biblioteca y «Todos los juegos». Viajan en la copia y al sincronizar, sin subir el formato. De cada juego se guarda cuándo se puso o se quitó, así que al juntar dos aparatos manda lo último de cada uno.
- **Nintendo 3DS, menos esperas a la tarjeta gráfica**: lo dibujado en 32 bits que el juego vuelve a usar como imagen de 16 (RGB565, RGB5A1 y RGBA4) se pasa también dentro de la tarjeta gráfica (`PuchiRecolocar`), y una prueba de profundidad que pasan todos los puntos ya no pone la imagen de profundidad. Con un programa propio (`prueba-3ds-mitad.3ds`), de 38 lecturas en 40 imágenes a ninguna; la imagen es idéntica a x1 y, a x1,5, cambian unos 120 puntos de los bordes. Sin medir en el iPhone.

## 0.228.0 (02/01/2027)

Revisión independiente del primer día con la ROG Ally: instalar, abrir un juego de cada consola, suspender, cambiar de pantalla y de mando y seguir la partida en el iPhone. Doce fallos, once corregidos, cada uno con su prueba donde se puede.

- **La partida de PlayStation y de Nintendo 64, donde la lee RetroArch** (`apuntarAbierto`, `carpetaNucleo`): con las partidas ordenadas por núcleo iba a la carpeta de otro, y un juego de varios discos o con otro nombre en iCloud guardaba con un nombre distinto. El juego empezaba de cero y lo jugado no volvía al iPhone, o volvía encima de lo bueno.
- **Lo guardado dentro del juego, al disco a los diez segundos** (`autosave_interval`): RetroArch solo lo escribía al cerrarse, y sin batería se perdía.
- **Si la partida del iPhone no se puede poner, se pregunta antes de jugar** (`partidaAntes`): volver a probar o jugar con la de aquí. Antes el motivo se perdía y quedaban dos partidas. Una partida empezada aquí de cero nunca sustituye a la del iPhone sin preguntar.
- **Cancelar en el último momento** (`entraEnJuego`) ya no deja un juego abierto sin menú, y una ventana que no conoce el juego lo recoge al llegar a ella.
- **Una sola ventana de la app**: tocar dos veces el acceso directo abría otra, y el menú podía salir en la que no era.
- **Cambiar de mando a media partida**: al seguir con otro, el juego se abre otra vez en el mismo punto con ese. En las consolas sin guardados rápidos, se dice.
- **Quitar la tele con un juego abierto** dejaba la app enorme en la pantalla de la consola.
- **Cancelar un juego que iCloud no trae** responde al momento, y buscar la BIOS ya no se baja juegos del mismo tamaño ni espera sin fin.
- **Emuladores y juegos sacados, nunca dentro de iCloud ni de OneDrive** (`carpetaSitio`).
- **Juegos de PlayStation 3 en `.pkg`**: una instalación que acaba mal no se da por buena, y antes se mira si cabe.
- Edge ya no ofrece traducir la app.

## 0.227.0 (02/01/2027)

Lo que faltaba para el primer día con la ROG Ally y para tenerla al día, sin salir de la app.

- **Visual C++ de Microsoft** (`visual_windows.go`): lo usan casi todos los emuladores, Windows no lo trae y sin él no se abren. «Puesta en marcha» dice si falta o si es antiguo y lo instala desde la web de Microsoft, solo si lleva su firma. Windows pide permiso.
- **Actualizar los emuladores** (`al_dia.go`): en Ajustes, Este ordenador, «Versiones». Mira la web oficial de los que ha instalado la app, dice cuáles tienen versión nueva y los cambia cuando se pide. La carpeta del programa se cambia entera y lo del usuario pasa a la nueva. Si se corta a mitad, se acaba al arrancar (probado con un corte en cada paso). La versión de antes se guarda, con sus ajustes, y se puede poner otra vez. Una revisión independiente encontró siete casos en la primera forma de hacerlo, y por eso se rehízo.
- **Xbox 360 en español** (`enEspanol`): Xenia trae la consola en inglés. Desde la segunda vez que se abre un juego, en español, si el usuario no la ha cambiado.
- Ally: la app recuerda dónde está cada emulador y ya no mira el disco entero con cada cosa que se pide (`windows/exes.go`).
- PlayStation 3: un juego en `.pkg` cuya instalación se corta se vuelve a instalar.

## 0.226.0 (02/01/2027)

Los cinco puntos del plan de la noche acordado con el usuario el 1/1, para la ROG Ally, y lo que se quita de la biblioteca.

- **Ajustes recomendados** (`windows/recomendar.go`): lo que se deja en «Auto» lo pone la app según dónde se juega (en la mano con batería, en la mano enchufada o en la tele) y según cómo ha ido ese mismo juego en esa consola. Mide la tarjeta gráfica con los contadores de Windows: si va al límite, baja un paso y no vuelve a subir solo; si sobra mucho, sube. En Switch, en la tele, si no llega pasa a dibujar como en la mano. La hoja de imagen de cada juego dice qué hay puesto, por qué y cuánta batería gasta por hora, y lo elegido a mano no se toca. Mientras se juega, la pantalla va a 60 imágenes por segundo (salvo los juegos europeos de PlayStation y PlayStation 2, a 50) y, enchufada, con el máximo rendimiento de Windows; al cerrar, todo vuelve. Dos interruptores en Ajustes, Este ordenador.
- **Nintendo 64**: con RetroArch y Mupen64Plus-Next, con imagen, botones (también los C en cualquier botón), guardados rápidos y partida compartida con el iPhone.
- **Puesta en marcha** (`PuestaEnMarcha.tsx`): la primera vez y desde Ajustes, qué está listo y qué falta (iCloud, juegos, mando, Google Drive y cada consola de la que hay juegos), con un botón que prepara todo lo que se puede sin el usuario. Las BIOS, el firmware y las claves los pone él. Si un juego no se abre porque falta algo, «Ver qué falta» lleva ahí.
- **Lo que se quita en un aparato** se pregunta en el otro al sincronizar: quitarlo también o dejarlo. Nunca sale con un juego cuyo fichero solo está en ese aparato, y se puede deshacer.
- **Cambiar la imagen desde el menú en PlayStation** podía no volver al mismo punto si el equipo iba lento: RetroArch no sabe guardar en una ranura concreta, la app las pasaba de una en una a tiempo fijo y se saltaba alguna. Ahora espera a que conteste a cada paso, y si no contesta no guarda en ninguna (`momentoRetro`). Visto en el Windows de GitHub.
- En RetroArch, los atajos del mando iban con Start y no con Select.
- **Aguante** (`tests/ordenador/aguante.e2e.ts`): quince aperturas y cierres seguidos, un corte de golpe con un juego abierto, y jugar sin iCloud y sin Internet. Las horas con la consola suspendida o en el menú ya no cuentan como jugadas.
- **Revisión independiente** antes de publicar: una sincronización que fallaba a medias apuntaba como quitados los juegos que acababan de llegar, y no volvían (ya pasaba en la v0.225.0); «Quitar también aquí» se habría llevado el pack de texturas o la traducción del juego; y un botón puesto en «Nada» seguía haciendo lo de siempre en PlayStation.

## 0.225.0 (01/01/2027)

La noche de la ROG Ally, con los seis puntos del plan acordado con el usuario el 1/1.

- **Menú encima del juego**: en Windows salía en negro porque el emulador a pantalla completa se quedaba delante. Mientras está el menú, la ventana de la app va por encima de todas. Comprobado en el Windows de GitHub con discos propios de GameCube, PlayStation 2 y PlayStation: se abre, se ve, y al cambiar la resolución el juego vuelve al mismo punto.
- **Cualquier mando Bluetooth**, también el de PlayStation 5: la app lo lee con SDL 3 (biblioteca oficial, licencia zlib) y lo pone en cada emulador. Se juega con el último que se ha tocado.
- **Nintendo Switch**: la app instala Ryubing (el de siempre) y Eden (la alternativa, por juego) desde sus sitios oficiales, y pone la imagen, los botones, las actualizaciones y los contenidos. Las claves y el firmware, siempre de la consola del usuario.
- **Wii U, Xbox 360 y PlayStation 3**: qué hace cada botón e imagen desde la app; juegos de Wii U y PlayStation 3 en carpeta y paquetes .pkg. El firmware de PlayStation 3 no se instalaba (la orden era para otra forma de abrir RPCS3): corregido y comprobado con el que da Sony.
- **Partidas anteriores**: al cerrar cada juego se guarda en iCloud una copia de su partida, las 15 últimas, y se puede volver a cualquiera desde sus opciones. La de ahora se guarda antes.
- **Modo consola**: entre la app y el juego, toda la pantalla en negro con el nombre y una captura; botón para suspender, apagar o reiniciar; y tamaño mayor en una tele, automático o a mano.
- Con el mando, las listas de opciones empiezan por la primera y no por «Cancelar», y una lista larga se desplaza. Solo donde elegir de más no cambia nada.
- **Dos revisiones independientes** de lo hecho desde la v0.222.0, con unos 20 fallos corregidos. En el iPhone: abrir un juego mientras se sincronizaba podía dejar la partida de antes encima de la que llegaba; lo que se quitaba de la biblioteca volvía solo al sincronizar; una partida que no cabía no se volvía a intentar; «Deshacer» duraba hasta la siguiente sincronización; y con Google conectado se dejaba de ofrecer la copia del día. En el ordenador: abrir dos veces seguidas el mismo juego lo daba por cerrado y lo dejaba sin menú, cancelar mientras se sincronizaba no cancelaba, los ajustes de un emulador que no se podían devolver se perdían al abrir el siguiente juego, y sin la ventana de la app el juego se quedaba congelado.

## 0.224.0 (01/01/2027)

Xbox 360, PlayStation 3 y Nintendo Switch en la app del ordenador: con esto quedan todas las consolas del orden que fijó el usuario el 1/1.

- **Xbox 360** con Xenia Canary (`windows/xbox.go`): imágenes .iso y .zar. Resolución de x1 a x3, bordes suaves y FSR, puestos en la orden de abrirlo sin tocar sus ajustes.
- **PlayStation 3** con RPCS3 (`windows/ps3.go`): juegos en carpeta, con su nombre y su código sacados del PARAM.SFO, o en .iso ya descifrado. El firmware (PS3UPDAT.PUP) lo descarga el usuario de la web de PlayStation y la app lo instala. Los ajustes de cada juego van en un fichero propio y los del usuario no se tocan.
- **Nintendo Switch** con Ryubing o Eden, el que tenga instalado el usuario con las claves y el firmware de su consola: la app abre el juego, pone su menú encima y apunta las horas. No baja ninguno de los dos ni cambia su imagen o sus botones.
- Estas consolas, como la Wii U, no tienen guardados rápidos desde la app: en el menú del juego, seguir y cerrar. Mientras está el menú, el emulador se para entero.
- Corregido con las pruebas en el Windows de GitHub: la web de Dolphin no contestaba a la app, y ahora la última versión se saca también de su repositorio; y Cemu no se descomprimía.
- Sin probar en la ROG Ally ni con juegos comerciales.

## 0.223.0 (01/01/2027)

La app del ordenador, con cinco peticiones del usuario del 1/1: todo con el mismo aspecto también durante el juego, un modo consola como el de Steam para la pantalla de la Ally y una tele OLED, Wii, Wii U, y los trucos y las texturas en HD por juego.

- **El menú de la app encima del juego** (`windows/menu.go`, `delante_windows.go`, `MenuDelJuego`): Select con Start, o el botón que se haya puesto para el menú, la trae delante y el emulador se para solo al perder el foco. Seguir, guardar, cargar, avance rápido, imagen, trucos, texturas, botones y cerrar. Lo que el emulador no cambia en marcha se hace guardando el momento en su ranura 10, cerrándolo y abriéndolo ahí: el guardado rápido del usuario no se toca y, si el momento no se guarda, el juego sigue como estaba. A los emuladores les llega por atajos de teclado que pone la app; a RetroArch, por su puerto de órdenes. Cemu no tiene guardados rápidos: seguir y cerrar. El juego se cierra por las buenas, para que escriba su partida, y solo se corta a los 10 segundos.
- **Modo consola** (`InicioConsola.tsx`, estilos con `data-ordenador`): siempre en negro, el juego marcado con su captura al fondo y su nombre en grande, los juegos y las consolas en dos filas, y las hojas como un panel a la derecha.
- **Wii** con Dolphin (`windows/wii.go`): .rvz, .wbfs, .iso y otros; la consola se reconoce por la cabecera del disco, también si está en la carpeta de GameCube. Con mando normal: el juego lo ve como el mando clásico y como el de GameCube. El mando de la Wii, aparcado por decisión del usuario.
- **Wii U** con Cemu (`windows/wiiu.go`): .wua, y .wud y .wux con el keys.txt de la consola del usuario, que pone él.
- **Trucos** en PlayStation 2, GameCube y PlayStation (`windows/trucos.go`): la pantalla de trucos del iPhone; la versión exacta se lee del disco y se escriben como los quiere cada emulador, solo mientras dura el juego. Un disco comprimido de PlayStation 2 se identifica tras jugarlo una vez, por el registro de PCSX2.
- **Texturas en HD** en PlayStation 2, GameCube y Wii: se elige el pack de la carpeta Texturas, en el ordenador o en iCloud, y se pone o se quita por juego.
- **Sincronizar por Google Drive**: un toque mientras ya se sincronizaba sola se perdía, y lo último jugado en el ordenador podía subirse tarde, porque se enviaba el paquete anterior.
- Una prueba de la app del iPhone esperaba un texto de antes de la v0.222.0. Sin probar en la ROG Ally ni con juegos comerciales.

## 0.222.0 (01/01/2027)

PuchiEmulator para la ROG Ally (Windows), pedido por el usuario el 1/1: la misma app, con los juegos en los emuladores de Windows, todo con el mando y todo sincronizado con el iPhone. Base con PlayStation 2, GameCube y PlayStation.

- **El programa de Windows es ahora la app entera** (`windows/`, en Go, con la app dentro, hecha con `npm run build:ordenador`). Sustituye a PuchiSincro, que era solo la sincronización, y conserva sus datos. Busca los juegos en la carpeta de juegos y en iCloud Drive, los trae al tocarlos, baja los emuladores de su web (PCSX2, Dolphin y RetroArch con SwanStation), los deja configurados, abre el juego y, al cerrarlo, apunta las horas y se lleva la partida.
- **Todo con el mando.** Acepta el botón de abajo, hay un teclado en la pantalla para escribir (`TecladoMando`) y las carpetas y la BIOS se eligen en listas de la app. Los atajos de dentro del juego son los del iPhone. «Qué hace cada botón», por consola y por juego, pasa a PCSX2 y a Dolphin mientras dura el juego (`windows/mandos.go`); después vuelven sus ajustes. La ventana se abre con la escala justa para que la vista con mando ocupe la pantalla.
- **Opciones de la app y no de cada emulador**: resolución, mejorar imagen y panorámico, por juego (`windows/imagen.go`).
- **Se actualiza desde la propia app** (`windows/actualizar.go`): baja la versión publicada, comprueba su SHA-256 y se instala.
- **Sincronizar por Google Drive** (`src/lib/google.ts`, `src/lib/drive.ts`, `src/lib/sincro/drive.ts`, `Sincronizar.tsx`), petición del usuario, como en su app de libros: un botón en el inicio y en Ajustes de los dos aparatos. Van las partidas, las horas, las notas, el diario, el plan y la lista de juegos; los juegos y las copias siguen en iCloud. Cada aparato escribe solo en su fichero. Si se ha jugado en los dos sitios, se elige. Con la app aislada no sirve la ventana de Google Identity Services: Google vuelve a `conectar.html`. Falta una dirección en Google Cloud, que pone el usuario, y probarlo con Google de verdad.
- **Wii, Wii U, Xbox 360, PlayStation 3 y Nintendo Switch** existen como consolas en las dos apps (`soloOrdenador`): sus juegos salen en el iPhone con su ficha, sus horas y sus notas, aunque allí no se abran. Jugarlos en la Ally viene después.
- Pruebas: tres de punta a punta con el programa de verdad, un emulador de mentira, un mando simulado y un Google Drive simulado (`npm run e2e:ordenador`), y un flujo en GitHub con Windows y Edge que además baja los emuladores reales y abre un disco de prueba propio en Dolphin (`windows.yml`). Sin probar en la ROG Ally ni con juegos comerciales.

## 0.221.0 (01/01/2027)

Nintendo 3DS, con el registro de Super Smash Bros. del usuario del 1/1 (v0.220.0). En combate va a 60 imágenes por segundo, con 0 a 5 perdidas cada 30 segundos, pero el juego hacía esperar a la tarjeta gráfica unas 20 veces por segundo, con paradas de hasta 0,4 segundos en los menús. Pidió arreglarlo sin esperar a sus guardados.

- **La memoria que comparten dos imágenes se pasa de una a otra en la tarjeta gráfica** (`PuchiRecolocar` en `rasterizer_cache.h` y `puchi_copias.inc`). Smash usa la memoria de la pantalla de abajo (256 de ancho, en color) para la profundidad de la de arriba (512 de ancho). Azahar solo sabe cambiar el formato si el ancho es el mismo; si no, leía la imagen con el procesador y la volvía a subir, y esa lectura espera a todo lo pendiente. Ahora un sombreador saca, de cada punto del destino, su sitio en la memoria y el punto del origen que le toca. Vale para color y profundidad de 32 bits (RGBA8 y D24S8, con su estarcido). `puchi_ajuste(15, 0)` vuelve a lo de antes.
- Comprobado con un programa propio que comparte la memoria igual (`prueba-3ds-comparte.3ds`): de 120 lecturas en 40 imágenes a ninguna, y la imagen idéntica a la de antes a x1. A más resolución cambian puntos sueltos en los bordes, por el redondeo. Las dos partidas de Smash que hay aquí dan la misma imagen, pero en ellas no se daba el caso: falta verlo con el juego.
- El registro dice si el juego se ha abierto como New 3DS (`new3ds` en «Juego abierto») y cuántas veces se ha hecho el cambio sin esperar (`recolocadas` en «Rendimiento»).

## 0.220.0 (01/01/2027)

Revisión de toda la app (sin los emuladores), pedida por el usuario el 1/1 porque él no sabe ver los fallos: tres revisiones independientes, de las copias y los datos, de la partida en marcha y de las pantallas. Un fallo serio y unos 25 menores; corregidos todos menos uno, que no compensa (el código de la app va en un solo fichero). Además, las esperas inútiles de PlayStation 2, lo último de rendimiento antes de esperar a sus registros.

- **Restaurar una copia de este iPhone no servía si el juego tenía el punto donde se dejó**: ese punto lleva dentro la partida de antes y, al abrir el juego, la volvía a poner y la guardaba encima. Ahora pasa a una ranura libre, con su nombre (`src/lib/apartar.ts`), y vuelve con «Deshacer». Lo mismo al recuperar desde Archivos una copia antigua que no trae ese punto.
- Importar un .sav borraba el punto donde se dejó: ahora pasa a una ranura libre, y la pregunta lo dice.
- Tras «Liberar espacio», si Safari no decía qué bases de datos hay, la app podía salir vacía y lo guardado en esa sesión se perdía: se recuerda cuál es la buena (`puchiemulator-base-buena`).
- «Deshacer» al recuperar una copia quita también el tiempo jugado que puso.
- La copia del día se ofrece también si solo han cambiado comentarios, notas del diario o lo pegado del chat.
- «Borrar los estados guardados» de un juego ya no los lee enteros (podían pasar de 400 MB y cerrar la app); a cambio, no se puede deshacer, y lo avisa antes. Quitar un juego de cartucho tampoco lee su ROM: se queda medio minuto en su sitio.
- Un estado que llegaba tarde al cambiar una opción que reabre el juego se quedaba como el punto donde se dejó, y los siguientes guardados automáticos repetían ese.
- Con el núcleo colgado, al salir del juego su hilo se quedaba vivo con toda la memoria, y el siguiente juego lo reutilizaba o se abría con dos consolas a la vez. Se da por lento a los 6 segundos y se termina a los 20.
- Sonido: pausar y seguir en el mismo momento dejaba el juego mudo; tras una llamada, Siri o una alarma, jugando con el mando, la app lo pide otra vez y, si el iPhone no quiere, lo dice; y si no se puede preparar, se vuelve a intentar y queda en el registro.
- Una hoja que está trabajando (copiar un juego desde iCloud) y se arrastra hacia abajo vuelve a su sitio: quedaba el fondo oscuro y nada más, como si la app se hubiera colgado.
- Carátulas: una sola dirección por imagen para toda la app, que solo se vuelve a leer si cambia alguna (`direccionesDeCaratulas`). Cada biblioteca y Estadísticas creaban las suyas y no las soltaban al salir, así que la memoria crecía con cada paseo; y parpadeaban al cambiar un favorito o una nota.
- Al abrir la app ya no se ven un momento las consolas como vacías, y buscar en la biblioteca no rehace la lista con cada letra.
- Al elegir una carátula a mano, las que son enlace a otra edición se ven (salían en blanco), y una búsqueda lenta no pisa a la siguiente.
- «Buscar actualización» dice si la versión nueva se está descargando: con datos móviles decía que ya se tenía la última.
- Con el mando, el primer toque tras mantener pulsada una carátula ya no se pierde; y una tecla pulsada al dejar la app no se queda pegada.
- PlayStation 2: las esperas que leen la pila en la memoria rápida de la consola también se dan por pasadas (`EeEspera.h`). Need for Speed: Most Wanted espera así: en sus guardados, el procesador de la consola pasa de ir ocupado el 100 % del tiempo al 55 %, con la misma imagen. Contado aquí, sin medir en el iPhone. Prueba nueva: `prueba-ps2-espera-rapida.iso`.
- Nintendo 3DS: lo que se pulsa llega al juego en la misma imagen (`PuchiMando` y `RestartPadUpdates` al empezar `retro_run`). Azahar leía el mando al final de cada imagen y la app le da los botones nuevos al empezar la siguiente, así que los juegos que miran el mando nada más empezar iban siempre una imagen por detrás. Medido con un combate de Super Smash Bros. del usuario: el primer cambio en la pantalla pasa de la tercera imagen a la segunda (unos 17 ms menos) con todos los botones y la palanca. `puchi_ajuste(14, 0)` vuelve a lo de antes.
- Nintendo 3DS: con «Palanca derecha como lápiz» quitado, el juego se abre como una New 3DS, que es la que tiene segunda palanca, ZL y ZR (`src/lib/consola3ds.ts`). Hasta ahora la app mandaba esa palanca, pero la consola decía que no la tenía y los juegos no la miraban. Los estados de una consola no valen en la otra (la memoria es el doble): llevan un pie que lo dice, la app no los carga y lo explica, y al cambiar, el punto donde se dejó pasa a una ranura y se empieza con la partida del juego. El programa de prueba pinta la palanca y los dos botones.

## 0.219.0 (01/01/2027)

Con los registros del usuario del 1/1: The Warriors y Jak and Daxter (PlayStation 2), Ratchet & Clank (PSP) y Persona 4 Golden (PS Vita).

- PlayStation 2: las esperas que cuentan sus vueltas también se dan por pasadas (`nucleos/ps2/ee/EeEspera.h`). The Warriors espera a la tarjeta gráfica sumando uno en cada vuelta, para rendirse si tarda demasiado, y el detector solo admitía vueltas que lo dejaran todo igual. Ahora vale si cada registro crece siempre lo mismo y lo que escribe es lo que ya había; se dan de golpe las que caben, sin pasar de las que le faltan para salir. En sus dos guardados, de 5,9 a 1,1 millones de ciclos del procesador por campo, con la misma imagen. Contado aquí, sin medir en el iPhone. Prueba nueva: `prueba-ps2-espera-contador.iso`, que acaba en la vuelta 2001 exacta.
- PlayStation 2: un registro de la GS por encima de 0x7F ya no pasa por el camino rápido de los vértices, que miraba fuera de su tabla (visto en la revisión de la v0.218.0). Los dos núcleos, guiados otra vez por el uso.
- PlayStation 2, GameCube y PSP jugados desde un fichero de iCloud, sin copiarlo: el hilo que lee el disco ya no se duerme del todo entre dos lecturas. En Safari, un hilo dormido tarda un segundo justo en volver a leer, y eso eran los parones de Ratchet & Clank. Lee sin parar el hilo (`leerUnoSinParar`, `esperarPeticion`). Los juegos copiados en el iPhone no lo tenían. Sin confirmar en el iPhone: sale de leer el código de WebKit.
- PSP: con un sombreador nuevo a medio compilar, sus dibujos se dejan para después en las imágenes que el juego dibuja de continuo, en lugar de parar el juego (`PuchiSaltar` en `GLQueueRunner.cpp`, `sombSaltados` en «Rendimiento»). Lo nuevo puede tardar unas imágenes en verse. Solo donde Safari compila en paralelo.
- PS Vita: la lista de sombreadores de cada juego no se guardaba («The object can not be cloned»), así que se volvían a preparar en cada apertura.
- PS Vita: el botón del menú se llama «Enviar la partida de este juego» y el aviso dice «Partida lista»: no tiene estados, y «Estados listos (0 estados)» hacía pensar que no había nada que mandar.
- «Juego abierto» en el registro dice si se juega sin copiar (`sinCopiar`).
- Cuelgue de Persona 4 Golden tras una escena de clase: no era de la app, sino de la traducción que se hizo para el usuario. Al cambiar el texto de una escena se mueven los modelos que van detrás, y dos tablas de dentro seguían apuntando al sitio de antes. Corregidas 421 escenas en un fichero nuevo, que va por el chat.

## 0.218.0 (01/01/2027)

Menos trabajo en PSP, PS Vita y Nintendo 3DS, pedido por el usuario el 1/1 («intentemos rascar en la 3ds y psp tmb, incluso la vita si hay tiempo»). La imagen no cambia. Cuentas hechas aquí, con el motor de Chrome.

- PSP: la suma de productos exacta de la consola (`vfpu_dot` y `vfpu_multi_dot`) va con las instrucciones de WebAssembly (`nucleos/psp/PuchiPunto.h`), y una matriz por un vector se hace de una vez y no en cuatro. Se compilaba la versión de los procesadores de ordenador, traducida instrucción a instrucción. De 0,31 y 0,34 ms por imagen a 0,05 y 0,08 en dos momentos de un juego. `nucleos/psp/prueba_punto.cpp`: 48 millones de casos, iguales bit a bit a los de la función de referencia de PPSSPP.
- PSP: los vértices, por columnas (`nucleos/psp/PuchiVertices.inc`). PPSSPP no tiene traductor de vértices para WebAssembly, así que cada uno pasaba por hasta cinco funciones llamadas por puntero; ahora cada paso recorre todos los vértices, y el esqueleto de un vértice se aprovecha si el siguiente lleva los mismos pesos. De tres a cinco veces más rápido por vértice. `nucleos/psp/prueba_vertices.cpp`: 614.400 casos con todos los formatos, sin diferencias.
- Entre las dos cosas, el trabajo del procesador en la PSP, sin contar las órdenes de dibujo, baja un 13 y un 19 %.
- PS Vita: los punteros de cada forma de vértice van en su propio conjunto (`Forma` y `por_forma`, `nucleos/vita/gl/cola.inc`) y entre dos dibujos solo se cambia de conjunto y se suma a los índices. No se podía porque Vita3K dejaba encendido un atributo de un dibujo anterior que el de ahora no lee. En la calle comercial, de unas 2.900 órdenes de punteros por imagen a unos 190 cambios de conjunto: alrededor de un 40 % menos de órdenes a la tarjeta gráfica.
- Nintendo 3DS: la tabla de los saltos entre trozos de código traducido tiene cuatro sitios por clave, que se miran a la vez (`PuchiEspacio::rapido`). En un combate de Super Smash Bros., las búsquedas lentas pasan de un 2,5 % del trabajo a un 0,5 %.
- Revisión independiente de lo publicado desde la v0.212.0, pedida por el usuario: dos revisiones de solo lectura, ningún fallo grave ni pérdida de datos, y nueve corregidos:
  - Ratos sueltos: uno de fuera puesto en el plan antes de la v0.214.0 contaba todas sus horas como de este año al pasarlo; las horas que se ponen el día que se crea también contaban (`guardarDeFuera`), y al añadir el juego a la app se perdían de la cuenta del año.
  - Plan: uno que pasaba de ratos sueltos al plan iba con retraso desde el primer momento (`entra` en la entrada del plan), un juego suelto adelantaba el día desde el que se cuenta el mes, y el ritmo de los últimos 30 días solo quitaba los sueltos del año que se mira.
  - Capturas: al quitar la carátula se vuelven a buscar; al cambiar el nombre, si no había (`olvidarSiNoHay`), y si se cambia la carátula mientras se bajan, valen las de la nueva.
  - Nintendo 3DS con «Ahorrar batería»: una imagen que se dibuja tarde porque el juego la lee podía tardar dos refrescos en verse.
- Probado y descartado: en GameCube, el dibujo de F-Zero GX no tiene nada que sobre; en la 3DS, no volver a sumar las tablas de luz ni la configuración de cada dibujo no gana nada.

## 0.217.0 (01/01/2027)

Menos trabajo del procesador en PlayStation 2, dentro de lo prioritario para el usuario (bajar el consumo). La imagen no cambia. Cuentas en instrucciones, hechas aquí con el motor de Chrome.

- Escrituras que no cambian nada (`PuchiNoHaceNada`, `ps2_ajuste` 121, bit 8): volver a elegir la textura que ya está puesta, o vaciar la caché de texturas de la consola, que aquí no existe, ya no obliga a revisar el estado del dibujo. Jak and Daxter repite su textura en cada tira: en la misma ventana, las revisiones que no encontraban nada pasan de unas 332.000 a 26.000.
- Paletas lejos de lo que se pinta (`PuchiPaletaLejos`, bit 16): cada pintado daba la paleta por vieja y la siguiente textura la leía entera otra vez, aunque se pintara en otra zona de la memoria. Ahora solo si puede caer encima, o si se copia algo de la tarjeta gráfica a la memoria. Dos texturas seguidas con la misma paleta la cargan una vez.
- Vértices seguidos que dibujan (`cortos` en `PuchiTriangulos`): van en su propio bucle, sin llevar la cuenta de los principios de tira ni de los que no dibujan.
- En Jak and Daxter, preparar los vértices pasa de 33,2 a 23,0 millones de instrucciones por campo. En Los Simpson y Gran Turismo 4 no se aprecia, y en cuatro capturas de otros juegos va de un 1 % menos a un 3 % más.
- `nucleos/ps2/banco/vertices.mjs`: prueba también las texturas con paleta, y su WebGL imitado compara ahora el contenido de las texturas y los vértices de cada triángulo que se dibuja. Hasta aquí creía que las texturas iban por un búfer y solo comparaba su sitio. Con un fallo metido a propósito, lo caza.
- Apuntes de uso rehechos con el código nuevo.

## 0.216.0 (31/12/2026)

Menos trabajo del procesador en PlayStation 2, dentro de lo prioritario para el usuario (bajar el consumo). La imagen no cambia. Cuentas en instrucciones, hechas aquí con el motor de Chrome.

- Triángulos (`cortos` en `PuchiTriangulos`, `ps2_ajuste` 121, bit 4): los juegos mandan casi todos los vértices con el mismo formato, y ahora se recorren en un bucle con todo decidido antes de entrar, que pasa de una tira a la siguiente sin salir. En Jak and Daxter, unos 136.000 vértices por campo: de 31,4 a 19,8 millones de instrucciones en esa parte.
- Dibujos por montones (`PuchiGl.cpp`): la suma de los parámetros se guarda mientras no cambien y los triángulos de muestra se eligen en una sola vuelta. En Jak and Daxter, de 11,3 a 8,1 millones por campo.
- Traductor del procesador principal (`EeTraductor.cpp`): las listas de registros de cada salida se ordenan por un número y no comparando textos. El código traducido es idéntico. Se nota al abrir un juego y al entrar en zonas nuevas.
- En total, una partida de Jak and Daxter pasa aquí de 186,9 a 113,5 millones por campo, pero buena parte es de traducir código, que en el iPhone casi desaparece tras el arranque: sin eso, se calcula alrededor de un 10 % menos. Al dibujar, entre un 1 y un 7 % menos en cuatro capturas de otros juegos.
- `nucleos/ps2/banco/vertices.mjs` prueba también lo nuevo y el color suelto que llega con cada paquete.
- Apuntes de uso rehechos con el código nuevo.

## 0.215.0 (31/12/2026)

Menos trabajo del procesador al dibujar en PlayStation 2 y al mandar órdenes a la tarjeta gráfica en GameCube, dentro de lo prioritario para el usuario (bajar el consumo). La imagen no cambia.

- PlayStation 2, vértices por grupos (`PuchiTriangulos` en `GSH_OpenGL.cpp`, `ps2_ajuste` 121): los juegos mandan cada punto en tres o cuatro escrituras, que ahora se leen juntas y van directas al búfer de vértices, y volver a escribir un registro con el valor que ya tiene no obliga a preparar otra vez el dibujo. En instrucciones por imagen, contadas aquí con cuatro capturas y el motor de Chrome: un 10, un 5, un 14 y un 4 % menos.
- PlayStation 2: comparaciones de memoria con SIMD (`nucleos/memoria/memcmp.c`) y apuntes de uso rehechos con el código nuevo.
- GameCube, órdenes por ráfagas (`PuchiRafagas` en `CommandProcessor.cpp`, `gc_ajuste` 48): cada 32 bytes que el juego manda a la tarjeta gráfica pasaban por cuatro funciones de Dolphin.
- GameCube, con el dibujo en el mismo hilo (`PuchiFaltan` en `Fifo.cpp`, `gc_ajuste` 49): los vértices que llegan a trozos ya no se vuelven a intentar cada 32 bytes. Con las dos cosas, un 21 % menos de instrucciones en una grabación y un 5 % en otra, medidas en un solo hilo; con el dibujo en otro hilo, como va F-Zero GX, solo vale la primera.
- Banco nuevo, `nucleos/ps2/banco/vertices.mjs`: secuencias de vértices al azar, con y sin lo nuevo. Encontró un fallo antes de publicar. Otro, de la primera versión de las ráfagas (pantalla en negro con «Dos hilos» en GameCube), lo encontraron las pruebas de navegador.
- Medido y descartado: compilar también para velocidad lo que casi no se usa.

## 0.214.0 (31/12/2026)

Capturas de los juegos en su ficha y «Ratos sueltos» en el plan del año, pedidos por el usuario el 31/12, y las correcciones de una revisión independiente de la v0.196.0 a la v0.213.0.

- Capturas (`src/lib/capturas.ts`, `src/componentes/CapturasJuego.tsx`): en la ficha de cada juego, una de la partida y otra de la pantalla de título, del mismo archivo público que las carátulas. Un toque la enseña a todo lo ancho. Se bajan la primera vez que se abre la ficha, o las de toda la biblioteca con un botón en Ajustes, «Carátulas». Se quedan en el iPhone y no van en la copia de la app, porque se pueden volver a bajar. Con carátula, tienen captura entre el 89 y el 99 % de los juegos; en Game Gear, el 78, y en PS Vita, el 11.
- Carátulas: las que en el archivo son un enlace a la de otra edición (en Mega Drive, una de cada tres) fallaban siempre. Ahora se siguen (`bajarImagen`).
- «Ratos sueltos» (`ratosSueltos` en `src/lib/plan.ts`, `src/componentes/RatosSueltos.tsx`): al final del plan, los juegos a los que se echa un rato de vez en cuando. Suman lo que se juega en el año y en el mes, sin mes ni duración, y no gastan horas del plan. Los de la app se cuentan solos; en los de fuera, las horas que se pongan desde que se añaden. Se pasan del plan a ratos sueltos y al revés. «Usar lo que juego de verdad» no los cuenta.
- Plan del año: un juego de fuera ya terminado que se vuelve a poner no se da por acabado al cambiar otra cosa de su ficha; las horas que ya llevaba de antes no cuentan como jugadas este año; las horas por plataforma de «Resumen» y del plan cuentan también lo ya jugado, y al abrir la app otro día, las cuentas son las de ese día.
- Al pasar a la app un juego apuntado fuera, sus horas quedan en el comentario y en el plan; si tenía nota puesta, se pregunta. Al juntar los discos sueltos de un juego, lo apuntado en el que se quita pasa al que queda.
- Los ajustes de una copia antigua pasan por los mismos cambios de versión que los del iPhone.
- Nintendo 3DS, «Ahorrar batería»: si el juego paraba un momento, podía verse una imagen con trozos vacíos, y al abrir una pausa, el fondo en blanco. Se veía con programas propios; con el arreglo, ninguna imagen mal.
- Dibujo en otro hilo (Nintendo 3DS): la espera se cuenta en turnos y no por el reloj, para que la app en segundo plano no lo dé por perdido, y si el hilo no puede dibujar se dice al abrir.
- Efecto retro: en los juegos de PlayStation a 480 líneas, 240 líneas, como en el resto.
- Teclado: una hoja ya no se queda encogida si el teclado se va sin avisar.
- GameCube: el núcleo leía el reloj entre 900 y 1.900 veces por imagen para sus medidas, y cada lectura desde WebAssembly es cara. Ahora, una de cada 16.
- Corregidas las cifras de la v0.213.0, medidas otra vez sin contar el trabajo del propio navegador.
- Medido y descartado: compilar guiados por el uso los núcleos de Nintendo 64, Nintendo 3DS y Nintendo DS (no ganan, o salen peor).

## 0.213.0 (31/12/2026)

PlayStation 2 y GameCube con menos trabajo para el procesador, sin cambiar lo que hacen: los núcleos se compilan sabiendo qué partes usan de verdad los juegos.

- Los dos núcleos se han compilado con contadores, se han pasado por guardados de juegos de verdad y se han vuelto a compilar con esos apuntes (`PERFIL` en `nucleos/compilar_ps2.sh` y `nucleos/compilar_gc.sh`; cómo se hace, en `nucleos/README.md`). Los apuntes salen de los guardados del usuario y no van al repositorio.
- Instrucciones del dibujo por imagen, contadas con capturas y sin lo del propio navegador (cifras corregidas en la v0.214.0): un 6 y un 9 % menos en PlayStation 2, y un 4 y un 6 % menos en GameCube.
- El intérprete del procesador de la PlayStation 2 va siempre aparte (`noinline`): si no, el bucle principal pasaba de 150.000 bytes y Safari no lo optimizaba.
- La misma imagen que antes en 41 capturas (26 de PlayStation 2 y 15 de GameCube) y en 17 partidas en marcha de diez juegos.

## 0.212.0 (31/12/2026)

Juegos fáciles de jugar sin mando, pedido por el usuario el 31/12: una lista de la biblioteca para pasarla a otro proyecto, que devuelve lo cómodo que es cada juego con los controles de la pantalla, y un filtro con ese dato.

- Ajustes, «Tu biblioteca y Claude», «Fáciles sin mando»: su propia lista (`textoTactil`), solo con los juegos de la app que faltan por valorar. El texto explica cómo son los controles, para un chat que no sabe nada de la app.
- Vuelve un valor de 1 a 5 y el porqué (`tactil`, `tactilPorque`), en el mismo cuadro donde se pega lo demás. No borra lo que había, y pedir solo esto no da por buscadas la nota ni las horas (`soloTactil`).
- La lista de siempre pide también este dato para los juegos nuevos. Las respuestas de antes, sin él, siguen valiendo.
- Bibliotecas y «Todos los juegos»: filtro «Para jugar sin mando» («Se puede», «Fáciles» e «Ideales») y orden «Fácil sin mando». En la ficha del juego, el valor con su porqué; en «Explorar», una vista más.
- Va en la copia de toda la app y en el texto para recomendar.

## 0.211.0 (31/12/2026)

El plan del año, con tres peticiones del usuario del 31/12: las horas por consola solo del año, los juegos que está jugando marcados y, en el mes en curso, lo que ha jugado de lo que tocaba, para ver si va con retraso.

- Fuera las horas por consola de cada mes, que rompían la lista. Siguen las del año, debajo de los meses.
- Los juegos marcados como «Jugando», de la app o de fuera, llevan su marca y el fondo de color en el plan, también al editar.
- Mes en curso (`marchaDelMes` en `src/lib/plan.ts`): horas jugadas de las que tocaban en el mes y en cada juego, una raya en la barra por dónde habría que ir hoy, y una frase: cuánto se va por detrás o por delante, o al día, y lo que queda.
- Lo que tocaba sale del plan de ahora visto desde el día 1: no se guarda, y cambia si cambian los juegos o las horas al día. El que se pone a mitad de mes cuenta desde ese día. Un día de más o de menos es ir al día.
- El que se acaba antes de lo que dura ahorra las horas que le quedaban; las que pasan de lo que dura no adelantan nada.
- De los juegos de fuera solo se sabía el total: al cambiar sus horas se apunta lo que llevaban al empezar el mes (`antesDelMes`, `conHorasPuestas`), también en la copia. Las que se ponen el mismo día que se añade son las de antes.

## 0.210.0 (31/12/2026)

El plan del año, con los juegos del tirón, y las horas por plataforma, pedidos por el usuario el 31/12 con una captura (Wind Waker en mayo, nada en junio y el final en julio).

- Un juego que empieza se juega todos los días hasta que se acaba. Antes, el que no tenía mes le dejaba el sitio a los de un mes elegido y seguía después (`repartir`, `jugarDia` en `src/lib/plan.ts`).
- Antes de empezar uno sin mes se mira hasta su final: si se juntaría con los de un mes y pasarían de los que se llevan a la vez, espera, y mientras entra el primero de la lista que sí cabe. Si no cabe ninguno, esas horas son para los que ya van.
- Si no va ninguno, empieza aunque después vaya uno más a la vez, pero solo si hasta entonces hace la mitad del juego o si en el año no sobran horas.
- Un juego con mes espera unos días, hasta el 7, si uno de los que van está a punto de acabar.
- Horas por plataforma, también las de fuera: en cada mes del plan, en el año entero y en «Resumen», por mes y por año (`porPlataforma`, `plataformasDe`). En «Resumen», de los juegos de fuera solo se sabe el total: cuentan los acabados en ese mes o en ese año, y se dice.
- Comprobado con planes al azar: ningún juego queda con un mes en medio sin jugar, caben tantos juegos en el año como antes y nunca van más de uno por encima de los elegidos.

## 0.209.0 (31/12/2026)

El plan del año, sin ratos sueltos, pedido por el usuario el 31/12 con una captura (Ratchet & Clank con 39 minutos en enero y nada hasta marzo).

- Un juego sin mes elegido no empieza a final de mes si le tocan menos de 3 horas y no lo acaba en ellas. Esas horas son para los que ya se están jugando y, si no hay ninguno, se quedan libres (`leTocan` y `HORAS_PARA_EMPEZAR` en `src/lib/plan.ts`).
- Siguen igual los que el usuario pone en un mes, que empiezan ese mes, y los primeros de la lista el día en que empieza el plan, que son los que está jugando. Con muy pocas horas al mes, el mínimo baja, para que alguno empiece.
- Comprobado con 150 planes al azar: ningún juego sin mes empieza para menos de 3 horas, y las horas de cada uno siguen sumando lo que le falta.

## 0.208.0 (31/12/2026)

Plan del año con varios juegos a la vez, pedido por el usuario el 31/12 («siempre voy a jugar 2 o 3 juegos a la vez»).

- «Juegos a la vez» en el plan: uno, dos o tres, con dos de partida. Las horas de cada día se reparten a partes iguales entre los que están en marcha, lo que sobra al acabar uno es para los demás y su sitio lo ocupa el siguiente de la lista (`planificar`, `aLaVez` en `ritmoPlan`).
- «Editar» en el plan, pedido por el usuario: la lista con un botón rojo para quitar cada juego de un toque y otro con su mes, que se cambia sin abrir el juego. «Quitar todos», con confirmación, y pasar uno al año siguiente. Todo con «Deshacer».
- Un juego con mes empieza ese mes: el último de los que van sin mes se queda a medias, le deja el sitio y sigue después. Antes esperaba a que acabara el que estuviera en marcha y podía salir meses más tarde. Cada fila dice de qué mes viene y en cuál sigue.
- El total de horas no cambia con el número de juegos a la vez; sí cuándo se empieza y se acaba cada uno.
- Prueba de la imagen quieta en PlayStation: fallaba una de cada cinco veces por un color mal elegido en la propia prueba.

## 0.207.0 (31/12/2026)

Plan de juegos de cada año y juegos de la app apuntados también fuera, pedidos por el usuario el 31/12.

- «Plan» en Estadísticas: los juegos que se van a jugar en un año, de la app o de fuera, repartidos por meses según lo que duran (la historia, al completo o las horas que se pongan) y lo que se juega al día, entre semana y los fines de semana. Dice si da tiempo, cuándo se acabaría cada uno y, si no caben todos, cuánto habría que jugar al día (`src/lib/plan.ts`, funciones puras).
- Lo jugado se resta: en los de la app, el tiempo de sus partidas; en los de fuera, las horas que se pongan en el plan o en su ficha.
- Un juego sin mes se coloca detrás del anterior; con un mes elegido, no empieza antes. Se pueden mover, marcar como terminados y pasar al año siguiente los que no caben.
- «Añadir al plan» en las opciones de cada juego y en la ficha de los de fuera. Un pendiente de fuera que pasa a la app sigue en el plan.
- «Añadir de los que tengo en la app», en «Fuera de la app»: varios a la vez, con la plataforma y el estado para todos. Se llevan su carátula y sus datos, y no se quitan por estar en los dos sitios (`tambienEnApp`).
- Base de datos en la versión 9 (almacén `plan`) y copia en el formato 9: el plan va en la copia de toda la app y manda lo más nuevo.
- `docs/pendientes.md`: lo que falta por revisar con el usuario.

## 0.206.0 (31/12/2026)

Imágenes repetidas, a partir del registro de Xenogears del usuario del 30/12: 60 imágenes por segundo en ratos en los que solo cambiaban 16.

- La app compara cada imagen con la anterior, punto por punto (`imagenRepetida.ts`), y la idéntica no se pinta ni se manda a la página. En las consolas que dibuja el procesador: Game Boy, Color, GBA, NES, Super Nintendo, las de Sega de cartucho, Mega CD, Nintendo DS, Saturn, Neo Geo y PlayStation. Cada medio segundo sale una de todas formas, por si el iPhone hubiera perdido la de la pantalla.
- En PlayStation en alta resolución, la imagen por software tiene que ser idéntica y las órdenes de dibujo también, durante cuatro pantallas seguidas: con solo lo primero, en una escena de Xenogears cambiaban puntos a x2 que a la resolución de la consola no se ven. En el modo tele no se aplica.
- Comprobado con diecisiete estados de Xenogears a x2, punto por punto: ninguna imagen distinta de la que saldría sin el cambio. En los juegos en 3D casi siempre se mueve algo y se repite poco; donde se tiene que notar es en los menús y los textos de los juegos en 2D.
- «La imagen ha cambiado», que decide si un juego parece parado, mira ahora todos los puntos y no uno de cada cinco.
- «Rendimiento» lleva `repetidasSeg`.

## 0.205.0 (30/12/2026)

«Efecto retro», pedido por el usuario el 30/12: solo el filtro «Retro» hacía algo en los juegos que más usa, y quiere «que se vea como se veía originalmente», sin tantas opciones.

- Un interruptor en Pantalla, por juego y en general, en lugar de cuatro filtros con tres intensidades. En las consolas de sobremesa, una tele de tubo: una línea por fila del juego, los puntos de color, los bordes algo más oscuros y las esquinas redondeadas. En las portátiles, la rejilla de su pantalla.
- Se ve también en PlayStation 2, GameCube, Nintendo 64, Dreamcast y en los juegos de PlayStation y Saturn a 480 líneas: 240 líneas, como en una tele. Antes, «Consola», «LCD» y «Tele» no pintaban nada ahí. En la 3DS y la PS Vita no se ofrece.
- Las líneas se calculan punto a punto de la pantalla del iPhone (`retro.ts`), sin rayas desiguales. Es una imagen fija que se hace una vez, al abrir o al girar, y ya no lleva mezclas ni recortes sobre la imagen del juego.
- Quien tuviera cualquiera de los filtros tiene ahora el efecto, en general o en ese juego.
- Con el efecto de tele, la imagen va suavizada aunque estén activados los píxeles nítidos.

## 0.204.0 (30/12/2026)

PlayStation 2 y GameCube, con el registro de 22 minutos de Jak and Daxter del usuario del 30/12 (v0.202.0): 49,7 imágenes por segundo de 50, y al cerrar el juego un hilo que no moría, con los 307 MB de la consola. La app se reinició medio minuto después; que fuera por eso es probable, no seguro.

- Al cerrar un juego de PlayStation 2 con dos hilos, el procesador de la consola termina él solo antes de que se cierre el hilo del juego (`ps2_salir`). Con el motor de Safari en Linux, en el caso en el que el hilo no moría nunca, ahora muere en 3 ms.
- Si el dibujo falla, el procesador ya no se queda esperando para siempre (`CMailBox::ReceiveCall`).
- Ninguna espera de los núcleos con hilos (PlayStation 2 y GameCube) va sin plazo (`nucleos/esperas.c`).
- PlayStation 2, menos trabajo suelto del procesador: sin avisos de la VU1 que nadie escucha, la suma de registros del detector de esperas, más rápida, y menos muestras para el registro.
- GameCube: fuera del núcleo las cuatro claves de la Wii que lleva escritas Dolphin y que en GameCube no se usan (`nucleos/gc/sin_claves.py`).
- Registro: `vuPasos` salía vacío.

## 0.203.0 (30/12/2026)

Nintendo 3DS, con el registro de Super Smash Bros. del usuario del 30/12 (v0.202.0, con y sin «Dibujar en otro hilo»). En combate, a x1,5 con «FSR 720»: sin el hilo, unos 15 ms por imagen de los 16,7 que hay, entre el juego y mandar la imagen; con él, unos 6 y ninguna imagen perdida.

- «Dibujar en otro hilo» viene activado y deja de estar en pruebas. Lo guardado en general se pasa una vez a activado; lo elegido en un juego se respeta.
- Sombreadores nuevos con el dibujo en otro hilo: en Safari, preguntar por uno recién acabado espera también a los que se están compilando, y el hilo lo hacía en cuanto acababa el primero (paradas de 447, 131 y 104 ms en el registro). Ahora espera a que no quede ninguno en marcha, 1,2 s como mucho, y saca 6 ms de fichas por imagen. Es la causa que cuadra con el registro; aquí no se puede reproducir.
- Cuando uno tarda más de la cuenta, los demás ya no esperan otra vuelta entera a que acabe (con y sin el hilo).
- La ficha de un programa que el núcleo ya ha pedido, como los de la lista del juego al abrir, no se le vuelve a mandar.

Registro:

- Las imágenes que el juego hace volver a la memoria (`leidas`) dicen quién las pide: un dibujo de color o de profundidad, una textura o el propio juego. En los menús de Super Smash Bros. son cuatro por imagen, a unos 11 ms cada una, y son los tirones que quedan: 42 imágenes perdidas en 30 segundos. Sin corregir en esta versión: los cuatro estados que hay aquí no hacen ninguna.

## 0.202.0 (30/12/2026)

Nintendo 3DS: cuatro mejoras aprobadas por el usuario el 30/12 («aplica los 4 puntos!»). Medidas aquí con sus estados de Super Smash Bros.; sin medir en el iPhone.

- Lo traducido se guarda en el iPhone (`codigo-3ds.bin`, en la carpeta del juego, 16 MB como mucho) y se prepara al volver a abrir el juego, sin pararlo. Solo se usa si la memoria de la consola tiene el mismo código. En la segunda apertura se traduce entre 3,5 y 7 veces menos, y el primer segundo pasa de 4,0 a 1,5 s de trabajo en un combate y de 1,5 a 0,8 s en un menú.
- La pantalla principal ya no se gira en una pasada aparte antes de los filtros: el primero la lee girada. Una pasada menos por imagen con «Bordes» y con FSR.
- «Dibujar en otro hilo (en pruebas)», por juego y apagado: el núcleo solo apunta las órdenes de WebGL y otro hilo las hace y manda la imagen, para que el juego no espere a la tarjeta gráfica. Las imágenes salen idénticas en tres estados. Necesita la app aislada; si no lo está o el hilo no arranca, se dibuja como siempre.
- La tabla con la que el código traducido encuentra el siguiente trozo ocupa seis veces menos. Es lo único que queda del cuarto punto, el trabajo del procesador: las otras dos ideas se midieron y no ganaban (nucleos/README.md).

Hojas y teclado, informado por el usuario con una captura (al escribir el comentario de un juego, la pantalla se iba hacia arriba y no se podía escribir).

- Al tocar un campo de una hoja, la hoja se encoge por encima del teclado antes de que salga y el campo queda a la vista; antes, el iPhone empujaba toda la pantalla y con las hojas se pasaba. Vale para todas las hojas de la app (`src/lib/teclado.ts`). Sin poder reproducirlo aquí: Chromium no saca teclado y la prueba usa uno de mentira.

Registro:

- El registro lleva `hiloDibujo`, `deAntes`, `deAntesUsadas` y, con el hilo de dibujo, `msHilo`, `msEnvioHilo`, `msEsperaHilo` y `preguntas`.

## 0.201.0 (30/12/2026)

Los pendientes de fuera de la app salen solos de su lista al añadir ese juego a la app, pedido por el usuario el 30/12.

- Al añadir un juego que estaba pendiente fuera de la app, sale de esa lista sin preguntar si se llama igual y estaba apuntado en la misma consola o sin plataforma. Los nombres se comparan sin región, artículos, acentos ni signos, y «VII» es «7». El aviso lo dice y lleva «Devolver».
- Si estaba apuntado en otra plataforma (un «Resident Evil 4» de PlayStation 5 y el de GameCube) o con el nombre a medias (sin el subtítulo o sin el principio), se pregunta antes. Con varios, se quitan todos o se decide uno a uno.
- Su comentario y su nota de la crítica pasan al juego de la app si allí no los hay. Nunca pisan lo que ya estaba.
- Lo que se está jugando, se ha terminado o se ha dejado fuera de la app no se toca.
- «Mis juegos», Fuera de la app, ofrece quitar los que ya estaban en los dos sitios.

## 0.200.0 (30/12/2026)

Nintendo 3DS con menos trabajo para el procesador y menos parones en los menús, con el registro y los estados de Super Smash Bros. del usuario del 30/12 (v0.199.0: a 60 imágenes por segundo en combate a x1,25 y x1,5, y a 53 en los menús, con 106 fotogramas perdidos). Es el primer juego comercial de esa consola que se ha podido ejecutar aquí. Núcleo de Nintendo 3DS recompilado.

- Cada función se traduce una sola vez. En el combate había 489.000 instrucciones traducidas para 114.000 distintas, porque cada trozo llevaba dentro las funciones a las que llama. Con el motor de Safari en Linux, el fotograma del combate pasa de unos 13 a unos 7 ms sin contar el dibujo, y el código traducido, de 30 a 8 MB. Con todo ya preparado la diferencia es menor (de un 5 a un 15 %).
- La tabla que dice dónde está cada trozo traducido no se vacía con cada traducción: rellenarla costaba más de un 10 % del procesador.
- La traducción se reparte entre fotogramas, 6 ms como mucho en cada uno. En los menús del registro había paradas de 83 a 149 ms, de las que de 44 a 114 eran de traducir.
- Al cargar un estado, el código traducido se conserva y se comprueba: de 1.072 trozos nuevos a 83.
- Una lectura o una escritura en una dirección que no existe ya no cierra el juego.
- «Rendimiento» lleva `lecturas` y `leidas`: las imágenes ya dibujadas que el juego pide de vuelta, que hacen esperar a la tarjeta gráfica.
- Comprobado con los dos estados del usuario: los 128 MB de memoria del juego, idénticos con el intérprete, con el traductor de antes y con el nuevo tras 200 y 800 fotogramas; después de volver a cargar estados, también, salvo 24 KB que el juego lee del disco, que aquí no está. Las imágenes, iguales a las de la v0.199.0, y 900 programas al azar en ARM y Thumb, sin diferencias.

## 0.199.0 (30/12/2026)

Nintendo 3DS a saltos, con los registros de Super Smash Bros. («rasca mucho») y Super Mario 3D Land del usuario del 30/12, y sus estados, que el chat no aceptaba. Núcleo de Nintendo 3DS recompilado.

- La imagen se manda detrás del fotograma siguiente cuando el juego va justo de tiempo. En los dos registros, mandarla a la página costaba unos 5 ms (`enviarMs`), porque Safari espera a que la tarjeta gráfica la haya terminado, y el juego estaba parado mientras. Ahora la tarjeta dibuja a la vez que el procesador hace el fotograma siguiente. Con tiempo de sobra se manda al momento, como antes. Vale para todas las consolas que dibujan con WebGL en el hilo del juego.
- Nintendo 3DS, como la GameCube desde la v0.81.12: siempre un fotograma por tanda, con su imagen, y hasta seis de retraso que se recuperan. Un fotograma lento hacía dos en la tanda siguiente con una sola imagen: Super Smash Bros. iba a 59 fotogramas por segundo y enseñaba 46.
- Reserva de código traducido: lo que se quita porque el juego descarga o cambia ese código se guarda y, si la memoria vuelve a tener lo mismo, vale otra vez sin traducirlo. En Super Smash Bros. se traducían 7.600 trozos en medio minuto y se tiraban 4.000. El tope sube de 48 a 72 MB y, al llegar a él, se quita primero lo que está en la reserva.
- Más detalle en «Rendimiento», sin ninguna opción que activar: `reparto` (cuántas tandas tardan cuánto) y `peores` (las seis más lentas, con lo que ha pasado en cada una), en todas las consolas con el reloj en el hilo; `retenidas`, `enviarRetenidasMs`, `recuperadas` y `vecesReloj`. El reparto del tiempo de la 3DS se mide en uno de cada 17 fotogramas y no de cada 16: en Super Mario 3D Land caía siempre en los ligeros y no sumaba.
- «Enviar los estados de este juego»: un estado que no cabe en una parte de 24 MB va en trozos. Los de Nintendo 3DS pasan de 30 MB y salían enteros.

## 0.198.0 (30/12/2026)

Nintendo 3DS con menos trabajo, pedido por el usuario el 30/12 («intenta revisar por dónde podemos optimizar la Nintendo 3DS, focalizados en el consumo»). Núcleo de Nintendo 3DS recompilado.

- El ojo derecho no se dibuja. Para el efecto 3D, muchos juegos hacen la escena de arriba dos veces, aunque el efecto esté apagado, y la app solo enseña la del izquierdo. Azahar sabía saltarse la otra, pero venía apagado y no se había activado nunca. Ahora, también cuando los dos ojos van en la misma imagen o en una del doble de alto, sin la copia de esa imagen a la pantalla. Con programas propios, un tercio menos de dibujos y la imagen idéntica en los tres repartos. Interruptor por juego, «Dibujar los dos ojos», apagado.
- «Ahorrar batería», en los juegos a 60 imágenes por segundo, deja sin dibujar una de cada dos (`PuchiAhorro`). Hasta ahora se dibujaban todas y solo se dejaba de enseñar la mitad. El juego no se entera: mismos tiempos y mismos avisos. Solo se salta lo que va a una pantalla y el juego borra y dibuja entero cada vez, tras un segundo y medio mirando cómo trabaja; las sombras y los reflejos se dibujan siempre. Si después de una imagen saltada el juego se queda parado (una pausa, una pantalla fija), se dibuja entonces con las órdenes guardadas.
- Traductor: los accesos seguidos de un bloque con la misma base (los campos de una estructura, la pila) se comprueban una sola vez, y las constantes que van con el código no calculan su página. Entre un 3 y un 8 % menos de tiempo en cuatro programas propios, con el mismo resultado que el intérprete en 2.400 programas al azar, y hasta un 25 % menos de código traducido.
- «Rendimiento» lleva `ojoDerecho`, `imagenesSinDibujar` e `imagenesRehechas`. Programa de prueba nuevo, `prueba-3ds-ojos.3ds`.
- Hoja de ruta: descartados por el usuario los logros, el cartucho de 4 MB de la Saturn, los juegos de Windows CE de la Dreamcast y los juegos cifrados de la 3DS.

## 0.197.0 (30/12/2026)

Los pendientes de «Fuera de la app», con la nota de Metacritic y lo que duran, pedido por el usuario el 30/12.

- `FueraDeLaApp` recibe los datos de la crítica y cada pendiente lleva debajo de la plataforma la nota, las horas y el impacto (`DatosCortos`, las mismas piezas que «Explorar»). Un juego sin buscar sale como antes.
- Los juegos de fuera solo llevan nota si están terminados o abandonados, como los de la app (decisión del usuario): en los demás no se enseña ni se puede poner. Las que ya hubiera se conservan y vuelven a salir al terminarlos.

## 0.196.0 (30/12/2026)

Mi nota de 0 a 100 y al lado de la de Metacritic, pedido por el usuario el 30/12 («quiero también poder filtrar por mi nota», «pongamos la nota de 0 a 100 en lugar de 0 a 10», «la de Metacritic de un color y la mía de otra, uno al lado del otro»).

- La nota se pone y se enseña de 0 a 100, de punto en punto. Por dentro se sigue guardando de 0 a 10 (`puntos` y `dePuntos` en `src/lib/notaJuego.ts`): lo guardado no se toca y las copias de antes y de ahora dicen lo mismo. Un 8,25 de antes se enseña como 83.
- `InsigniaMia` y `LasNotas` en `Critica.tsx`: la mía, morada y con una estrella, junto a la de la crítica en carátulas, listas, diario, resumen y fichas. En la ficha, además, cuánto se separa de la de la crítica.
- «Explorar»: un eje más, «Mi nota», que se combina con los otros tres. Salen también los juegos terminados que ya no están en la biblioteca, con su nota.
- Bibliotecas y «Todos los juegos»: filtro por mi nota (70, 80 o 90 o más), aunque no haya datos de la crítica.
- Lista de juegos de fuera: la nota puede venir de 0 a 100 o de 0 a 10 (`leerNota`); sin decirlo, hasta 10 es sobre 10.
- El texto para recomendar dice las notas de 0 a 100.

## 0.195.0 (30/12/2026)

Revisión independiente de la v0.182.0 a la v0.194.0, pedida por el usuario el 30/12: cuatro revisores de solo lectura. Ningún fallo grave; corregidos los siguientes.

Datos:
- Recuperar varios ficheros a la vez: las fichas de los juegos, las carátulas y el estado sin fecha salían del fichero más antiguo. Lo que pone un fichero lo cambia el siguiente, más nuevo (`Vuelta` en `src/lib/copias.ts`); lo que ya estaba en el iPhone sigue sin tocarse.
- «Donde lo dejaste» más antiguo que la partida recuperada: el juego volvía a ese punto y al guardar pisaba la partida. Pasa a una ranura libre, «Antes de recuperar la copia», y «Deshacer» lo devuelve (`apartarAutoViejo`).
- «Deshacer» guardaba en la memoria todas las partidas una vez por fichero: ahora, una sola vez y comprimidas.
- Lista de juegos de fuera: un juego que viene dos veces con otros datos y las líneas a medias se dicen. En la ficha, lo cambiado con el nombre vacío se guarda con el de antes.
- El nombre nuevo de una ranura entra en la siguiente copia, la copia antes de actualizar va por partes y dice lo que no cabe, y una descarga grande no pierde su dirección a los diez segundos.
- «Explorar»: la plataforma y el estado se eligen en una hoja, a la que se llega con el mando.

Juego:
- Cambiar la copia de un juego de PS Vita dejaba la ficha diciendo que seguía en español sin el fichero de la traducción: se quita y se pide volver a añadirla. Un `.puchitrad` mal hecho se dice con sus palabras, y elegido con «+», dónde se añade.
- Nintendo DS en «Libro» con el botón de cambiar de disposición: «Soplar» tapaba el menú.
- Select con la palanca derecha: soltar antes Select tocaba la pantalla táctil, y el botón que tuviera asignada la palanca llegaba al juego.
- La disposición que sale sola con el mando enganchado no se queda guardada al pasar por ella con el botón (`alPasar`).

Nintendo 3DS:
- Una imagen en la que se dibuja no cambia de resolución al leer de otra con otro formato (`dst_extent` en `TextureCopy`): con las dos pantallas en la misma memoria y a resoluciones distintas, los dibujos iban a una textura que ya no se enseñaba.
- Caras de un reflejo a otra escala, un sombreador atascado que retrasaba a los demás, 64 copias recordadas en lugar de 24, la prueba de profundidad tras enseñar la imagen, y el código traducido: todas las entradas de una región rehecha se vuelven a pedir, y al llenarse se suelta antes lo del proceso que no se usa.

PS Vita:
- Los programas de sombreadores que no caben en los tres segundos del arranque se preparan mientras se juega, uno cada cuatro imágenes y los más recientes primero; los que pide un dibujo van delante. Se guarda si el juego necesita la variante que descarta una cara, que antes tiraba todo lo preparado en cada sesión.
- Dos dibujos no se unen si el primero no acaba en un triángulo entero, la memoria de los datos se suelta con su búfer, un filtro de sonido inestable no llega a las demás voces, y un sombreador con la mezcla pasada a WebGL que además lea su salida se dice en el registro.

## 0.194.0 (30/12/2026)

Nueva cara para los datos de los juegos y «Explorar» en Estadísticas, pedido por el usuario el 30/12.

- Ficha de un juego (mantener pulsada la carátula, «…» o X e Y en el mando): arriba, la carátula con la consola, el estado, lo jugado y la nota del usuario; debajo, un panel con la nota de la crítica, la duración y el impacto histórico, y la frase aparte. El estado se elige con botones. Fuera de «Información» lo que ya está arriba (`CabeceraFicha`, `PanelCritica`). El mismo panel, en la ficha de un juego de fuera.
- Carátulas de la biblioteca: cada una con su forma y apoyada abajo, sin el cuadro blanco, y la fila mide lo que su carátula más alta. Debajo, la nota en su cuadro (verde, ámbar o rojo; solo el borde si es aproximada), las horas y el impacto en cinco barras (`DatosCortos`), también en la vista en lista.
- Estadísticas, «Explorar» (`src/lib/explorar.ts`, `src/componentes/Explorar.tsx`): todos los juegos, los de la app y los de fuera, por impacto, nota o duración, con cuántos hay en cada tramo. Tocar un tramo deja solo esos y se combina con los de los otros dos ejes, con la plataforma, con el estado y con la búsqueda. Tocar un juego abre su ficha.
- «Tu biblioteca y Claude»: con «Solo los que faltan», el botón dice cuántos juegos nuevos lleva la lista, y el texto explica que los que ya tienen datos no se vuelven a pasar.

## 0.193.0 (30/12/2026)

Diario por año, pedido por el usuario el 30/12.

- Estadísticas, «Mis juegos», «Diario»: una fila con «Todos» y cada año que tenga juegos, del más reciente al más antiguo, con cuántos hay. Los de fuera de la app sin fecha van en «Sin fecha». Al elegir un año, la lista y el resumen (terminados, abandonados y nota media) son los de ese año, y se puede combinar con «Terminados» y «Abandonados» (`añosDelDiario` y `añoDe` en `src/lib/diario.ts`). Con un solo año, la fila no sale.

## 0.192.1 (30/12/2026)

La copia de toda la app cerraba la app al guardarla (registro del usuario del 30/12: 166 estados, un fichero de 1,4 GB). Safari carga el fichero entero en la memoria antes de abrir la hoja de compartir.

- «Copia de toda la app», en Ajustes, por partes de 180 MB como mucho: la primera lleva todos los datos y los estados que quepan, y las demás, el resto de los estados. Cada una se guarda con un toque, y si se deja a medias los que faltan van en la copia siguiente (`src/componentes/copiaPorPartes.ts`, común con «Juegos en iCloud»). «Guardar otra vez todos los estados», por si se han borrado los ficheros de antes.
- «Recuperar una copia» deja elegir varios ficheros a la vez. Se recuperan del más antiguo al más nuevo, sea cual sea el orden en que se elijan. Si uno falla, todo queda como estaba, y «Deshacer» los deshace todos.
- Ningún fichero de más de 200 MB va por la hoja de compartir, en toda la app: se guarda como descarga (`src/lib/hoja.ts`). Si la app se cierra con la hoja abierta, al volver lo dice el registro y las copias siguientes van en ficheros de la mitad, hasta 30 MB.

## 0.192.0 (30/12/2026)

Juegos de fuera de la app y copia de toda la app, pedidos por el usuario el 30/12: tener en el registro lo que juega en Nintendo Switch 2, PlayStation 5 o PC, también lo de otros años y aunque no se sepa la plataforma, y una copia de todos sus datos en iCloud para no perder nada.

- «Mis juegos», «Fuera de la app» (`src/componentes/Fuera.tsx`, `src/lib/fuera.ts`): cada juego con su plataforma, su estado, su nota, su fecha, sus horas puestas a mano, un comentario y su carátula. Los que está jugando salen en «Jugando ahora», y los terminados y abandonados, en el diario y en los resúmenes, con los de la app.
- «Pegar una lista de juegos»: una línea por juego (nombre, plataforma, estado, nota, fecha, horas y comentario), pegada o de un fichero. Antes de guardar dice cuántos son nuevos. Lo que ya está puesto nunca cambia: solo se completa lo que falta. La fecha puede ser solo el año o el mes, y entonces sale en el resumen del año y no en un mes cualquiera. «Poner las plataformas» junta los que vienen sin ella.
- Carátulas de esos juegos, de la Wikipedia en inglés (`src/lib/portadas.ts`): solo sale del iPhone el nombre que se busca, y solo cuando lo pide el usuario o al añadir un juego. «Buscar las carátulas» pone solo las seguras.
- Los textos para el chat llevan también los de fuera, y su nota de Metacritic, sus horas y su impacto se pegan igual.
- «Copia de toda la app», en Ajustes (antes, «Guardar y recuperar partidas»): además de partidas, estados, tiempo jugado, diario y notas, lleva los juegos de fuera, las carátulas, los trucos, los ajustes y la lista de la biblioteca. En un iPhone nuevo, al recuperarla vuelve todo, y cada juego queda pendiente de elegir su fichero. Con la app en uso, pregunta si se recuperan los ajustes y la lista de juegos. Del diario, el estado y el favorito de cada juego, los apuntes, los juegos de fuera y los trucos se queda lo más nuevo, y una carátula no se cambia. Todo se puede deshacer, y si falla a medias queda como estaba.
- Al recuperar cualquier copia, un juego terminado o puntuado después de hacerla ya no vuelve atrás ni pierde su nota: cada cambio lleva su fecha (`fichaCambiada` en el juego y `cambiado` en el diario). Antes solo se miraba el día en que se terminó.
- Antes de actualizar, la hoja de novedades ofrece guardar una copia. La copia del día y la de «Juegos en iCloud» son también la completa.
- Base de datos en la versión 8 (almacén `fuera`; lo demás no se toca) y copia en el formato 8. Estadísticas está siempre en el inicio, también sin partidas.

## 0.191.0 (30/12/2026)

La biblioteca y Claude, pedido por el usuario el 30/12: sacar sus juegos en un texto, rellenar en el chat la nota de Metacritic, las horas de HowLongToBeat y el impacto histórico, y pegarlo de vuelta; y sus estadísticas y notas en otro texto para que le recomiende a qué jugar.

- Ajustes, «Tu biblioteca y Claude»: «Nota, duración e impacto histórico» copia la lista (todos o solo los que faltan), con un código por juego y lo que tiene que volver. La respuesta se pega tal cual, también por partes o con textos alrededor (`src/lib/critica.ts`, `leerRespuesta`), con «Deshacer». La app no consulta ninguna web: los datos los trae el usuario y se quedan en el iPhone.
- Impacto histórico: de 1 a 5 y por qué, en una frase. Es la valoración de Claude, no un dato de una web. La nota de un juego que no está en Metacritic puede ser aproximada, y se dice («~85»).
- Biblioteca: tres órdenes nuevos (Metacritic, duración e impacto histórico) y sus filtros, en la lista, en la cuadrícula y en las opciones de cada juego. «Nota» pasa a llamarse «Mi nota».
- «Todos los juegos», en el inicio: los de todas las consolas juntos, con la misma búsqueda, los mismos órdenes y filtros. Al salir de un juego abierto desde ahí se vuelve a ella, con el filtro puesto.
- «A qué jugar ahora»: la biblioteca entera, también lo que está en iCloud y lo que ya no está, con el tiempo jugado, lo de los últimos 30 y 90 días, los terminados y abandonados con su nota y los apuntes de cada juego, que se pueden quitar (`src/lib/paraRecomendar.ts`).
- Base de datos en la versión 7 (almacén `critica`, aparte del juego: se conserva si se quita) y copia de partidas en el formato 7.

## 0.190.0 (30/12/2026)

Nintendo 3DS: menos trabajo para el procesador y para la tarjeta gráfica, pedido por el usuario («sigue con la optimización»).

- Traductor de ARM: los accesos a memoria ya no llevan una llamada a función en medio. Con ella, aunque casi nunca se haga, el compilador final de Safari guarda en la memoria casi todos los registros. Lo que no va a la memoria corriente (páginas que vigila la tarjeta gráfica, registros de la consola) deja el código traducido en esa instrucción, la hace el intérprete y se sigue; si una instrucción sale 16 veces, su región se rehace con la llamada de antes. Con el compilador final de Safari para ARM y un programa propio de objetos y colisiones, un 27 % menos de instrucciones y un 62 % menos de accesos a memoria. Mismo resultado que el intérprete en 4.800 programas al azar, con más de 1.800 salidas de por medio. `salidas` y `rehechas` en el registro.
- Los borrados de la imagen y de la profundidad van en la misma pasada que el primer dibujo: de tres pasadas por pantalla a una. En la tarjeta gráfica del iPhone, cada pasada guarda y vuelve a leer la imagen entera. `borrados` y `borradosJuntos` en el registro.
- Fuera los relojes y los textos de depuración que el emulador preparaba en cada llamada del sistema y en cada dibujo.
- El registro dice en qué se va cada fotograma: procesador, traducir, sistema, dibujo, pantallas y sonido (se mide uno de cada 16), los ciclos del procesador y cuántos van en código traducido (`mCiclos`, `trPct`).
- `msSombMax`, añadido en la v0.189.0, salía siempre a 0. Corregido.

## 0.189.0 (30/12/2026)

Nintendo 3DS: cada pantalla con su resolución, pedido por el usuario con su registro de Super Mario 3D Land («tener la pantalla principal a por 1 con FSR y la pantalla secundaria a por 1,5 sin FSR»), y sin las paradas de varios segundos al preparar gráficos nuevos.

- «Resolución de la segunda pantalla», por juego y con el juego en marcha: la misma que la principal, x1, x1,25, x1,5, x1,75 o x2. La app aprende a qué pantalla va cada imagen que dibuja el juego; si las dos van en la misma memoria, las distingue por su alto. Lo que no se puede distinguir va a la resolución de la principal (`compartidas` en el registro).
- La segunda pantalla ya no pierde puntos. En «Intermedia» y en «Grande» se reducía a la resolución de la imagen entera y después se estiraba, y sus textos no se leían. Ahora la imagen crece lo que haga falta, con un tope.
- «Mejorar imagen» se hace solo a la pantalla principal; la otra va tal cual.
- Los sombreadores nuevos no se estrenan hasta que no queda ninguno compilándose, como en GameCube desde la v0.171.0: en Safari, el primero esperaba a todos los demás (paradas de 4,3, 1,6, 1,2 y 1 s en Super Mario 3D Land). `msSombMax` en el registro.

## 0.188.0 (30/12/2026)

Nintendo 3DS con las resoluciones intermedias y «Mejorar imagen», pedidas por el usuario con sus registros de Super Smash Bros., y menos trabajo en los juegos de esa consola.

- Resolución a x1,25, x1,5 y x1,75, además de x1, x2 y x3, con el juego en marcha.
- «Mejorar imagen»: bordes suaves, FSR 720 y FSR 900, como en PlayStation 2, GameCube, Nintendo 64 y PSP. En la 3DS, el tope de puntos se reparte entre las dos pantallas: una al lado de otra serían el doble que en una consola de una sola.
- El código traducido no se tira entero al llenarse: se quita lo que lleva más tiempo sin usarse. En Super Smash Bros. pasaba al minuto y medio y había que volver a traducirlo casi todo.
- Los juegos a 30 o 20 imágenes por segundo no vuelven a pintar las repetidas.
- Al cambiar la resolución o la mejora, la app dice cómo se está dibujando, como en las demás consolas.

## 0.187.0 (30/12/2026)

Un botón para pasar de una disposición de pantallas a otra en Nintendo DS y 3DS, con las que se elijan en cada juego (petición del usuario).

- Con el mando, Select y pulsar la palanca derecha: la disposición siguiente. También se puede poner en cualquier otro botón, en Menú, Mando, «Qué hace cada botón» («Cambiar de disposición de pantallas»). La palanca derecha sola sigue cambiando la pantalla principal.
- Las disposiciones se marcan en Menú, Pantalla, «Cambiar de disposición con un botón», y son de cada juego. «Solo una» son dos: solo la de arriba y solo la táctil. Sin elegir, son la que sale con el iPhone así puesto y cada pantalla por separado.
- Con disposiciones elegidas, el botón de las flechas de la pantalla está siempre a la vista y pasa por ellas.
- El juego se vuelve a abrir en la última que se haya puesto.
- En 3DS en vertical, L ya no roza la palanca.

## 0.186.0 (30/12/2026)

Nintendo 3DS con un mando enganchado, y saber si un juego está cifrado y sacar sus textos (peticiones del usuario).

**Pantallas de Nintendo 3DS**

- Disposición nueva, «Intermedia»: la pantalla de arriba grande y la táctil a su derecha, en el centro y solo una vez y media menor. Con el iPhone 17 en horizontal, 3,9 y 2,2 pulgadas (4,4 y 1,7 en «Grande y pequeña»).
- Es la que sale sola con un mando enganchado si no se ha elegido otra; antes, «Grande y pequeña». Lo elegido en cada juego se respeta.
- Se puede cambiar la principal con el botón de las flechas o con el mando, y el lápiz de la palanca derecha apunta bien en ella.

**Juego de Nintendo 3DS, en Ajustes**

- Dice si un juego está descifrado, cifrado o a medias, parte por parte. El código se comprueba con el resumen que lleva el propio fichero, así que detecta también los que tienen el nombre a la vista y el código cifrado.
- Lee por dentro cartuchos, programas y paquetes, también las actualizaciones y los contenidos adicionales, y dice los idiomas que se ven en los nombres de sus ficheros.
- «Sacar los textos»: los ficheros de mensajes y de letras, en .zip que admite el chat. También los datos del programa y los trozos que se pidan, como en PS Vita.
- La app sigue sin descifrar nada ni llevar claves de la consola.

## 0.185.0 (30/12/2026)

Traducciones en PS Vita, para jugar a Persona 4 Golden en español (petición del usuario). La traducción no va en la app ni en el repositorio: es un fichero aparte que elige el usuario.

**PS Vita**

- «Traducción» en las opciones del juego: «Añadir una traducción (.puchitrad)», un interruptor para jugar con ella o en el idioma del juego, actualizarla por otra más nueva y quitarla.
- El fichero solo lleva las diferencias. La app las aplica en el iPhone sobre los ficheros del propio juego y deja el resultado aparte: el juego no cambia y la partida vale con y sin traducción.
- Cada trozo rehecho se comprueba con su suma. Si la traducción es para otro juego o para otra versión, la app lo dice y no toca nada.
- El espacio que ocupa sale en Almacenamiento, y al quitar la descarga de un juego la app recuerda que la tenía.

## 0.184.0 (29/12/2026)

Persona 4 Golden (PS Vita), con el registro de 14 minutos del usuario (v0.183.0): el juego va a 30 imágenes por segundo, salvo en la calle comercial, a 25, y con paradas de 0,4 a 1,7 segundos al entrar en zonas nuevas.

**PS Vita**

- Dibujo en lotes: cada objeto subía sus datos a la tarjeta gráfica por su cuenta. Ahora se apuntan y se mandan juntos. En la calle comercial, de unas 4.500 subidas por imagen a menos de 100 y la mitad de cambios de parámetros, con la misma imagen.
- Sombreadores guardados por juego: la primera vez que se entra en una zona, la consola se quedaba esperando a la tarjeta gráfica con cada uno. Ahora se apuntan los que usa el juego y se preparan al abrirlo, 3 segundos como mucho y el resto de fondo. En la entrada a la calle, de 1,7 a 0,13 segundos la segunda vez, con la imagen idéntica. En una zona nunca vista, los que aparecen en mitad de la partida tampoco paran el juego: el objeto tarda unas imágenes en salir. Lo que se dibuja una sola vez sí espera, para que no quede un hueco.
- Ecualizador de la biblioteca de sonido de la consola (NGS): el juego quita los graves en algunas escenas y sonaban sin ese filtro.
- La consola dice que no hay red, y el juego deja de intentar conectarse.
- El registro dice los dibujos, los lotes y las órdenes por imagen, los sombreadores preparados y lo que se va en los nuevos.

## 0.183.0 (29/12/2026)

Persona 4 Golden (PS Vita): los personajes, el suelo y las escenas enteras, con la primera prueba del usuario en su iPhone (capturas y registro del 29/12).

**PS Vita**

- Personajes que faltaban, también en la habitación de terciopelo, y zonas a medio montar: el juego mira si el nombre de un fichero lleva cifras con la tabla de caracteres de la biblioteca de C de la consola (`_Ctype`), que Vita3K no tenía. Sin ella daba la zona por desconocida y no cargaba ni sus personajes ni sus ajustes.
- Suelo y objetos sin textura: los sombreadores que reciben sombras leen cuatro puntos a la vez (`textureGather`), que WebGL 2 no tiene, y ese dibujo se perdía. Ahora los leen uno a uno.
- Transparencias: tampoco se copia la imagen en los objetos que descartan puntos ni en los que restan color. En la escena de Igor, de 77 copias por imagen a ninguna.

**Trucos de GameCube**

- Un truco que cambia una instrucción del juego podía tardar en notarse, y sin el código traducido no se notaba nunca: `puchi_cambia` no vaciaba la caché de instrucciones de la consola, de donde lee el intérprete de Dolphin. Lo encontró la prueba de los trucos, que fallaba a veces con el equipo cargado. Prueba nueva sin el código traducido, que fallaba siempre con el núcleo anterior.

## 0.182.0 (29/12/2026)

Persona 4 Golden (PS Vita), con los trozos de la copia del usuario: arranca, enseña el vídeo de introducción con su sonido y llega al título, a los menús y a una partida nueva. Las escenas en 3D están sin ver.

**PS Vita**

- Vídeos: el lector de MP4 de la consola (`SceMp4`), que Vita3K no tenía, hecho con FFmpeg (`codec/mp4.h` y `modules/SceMp4`). El sonido del vídeo sale idéntico al del fichero.
- Transparencias: los sombreadores del juego mezclan los colores en su última instrucción leyendo la imagen, y eso obligaba a copiarla entera en cada dibujo. Esa instrucción se reconoce y pasa a la mezcla de la tarjeta gráfica.
- Sombreadores: solo los registros que usan, sueltos, y no las tablas enteras. Con el navegador de pruebas, que dibuja sin tarjeta gráfica, 20 imágenes del título pasan de unos 5.100 a 460 ms.
- Escenas sin búfer de profundidad, o con uno de otra medida que la imagen.
- Funciones de la biblioteca de C y de matemáticas que faltaban, y las del juego que el propio cargador desvía.

**Juego de PS Vita en Ajustes**

- El aviso legal de la consola (`sce_sys/about/right.suprx`) va siempre cifrado y no se usa: ya no impide añadir una copia buena.
- Los índices de los ficheros .cpk se sacan enteros, y una petición que pasa del final de un fichero se recorta.

## 0.181.0 (29/12/2026)

Trucos en PlayStation 2, GameCube, PSP y Dreamcast, pedidos por el usuario con una condición: que al quitarlos todo quede como estaba. Resident Evil arranca en GameCube. Y revisión de lo publicado desde la v0.153.0.

**Trucos**

- Motor propio con programas (`nucleos/trucos_prog.h`): punteros, condiciones de varias líneas, copias, sumas y código nuevo del juego. `src/lib/codigosProgramas.ts` traduce los códigos (PCSX2 y Action Replay en claro, Gecko y Action Replay, CWCheat, Action Replay de Dreamcast); lo que no se entiende entero, o está cifrado, no se pone.
- Al quitar un truco vuelve lo que había, salvo donde el juego ya ha escrito otra cosa. Se tiene en cuenta que el juego cargue otra zona encima, que cambie él mismo el valor y que el truco ponga código nuevo: se quita el salto y la rutina se queda en su hueco, porque el procesador puede estar dentro.
- Un estado guardado con trucos lleva detrás lo que había: al cargarlo se deshace antes de nada.
- Búsqueda sola por el disco: PlayStation 2, por la suma de su ejecutable, como PCSX2, y por su código; GameCube, los ficheros de Dolphin de la versión, del juego y de todas las regiones; PSP y Dreamcast, por su código. Si no hay de esa versión, los de otras, con aviso.
- Banco de pruebas propio (`nucleos/trucos_banco`), con partidas al azar en los dos órdenes de bytes. En las cuatro consolas se comprueba en la app: poner, quitar, estado con el truco puesto, reiniciar y volver a abrir.

**GameCube**

- Resident Evil (versión europea) se quedaba en negro al arrancar: copia la imagen encima de la cola de órdenes de dibujo antes de que se hayan leído todas. En la consola ya estaban dentro de la tarjeta gráfica; aquí se borraban. Disco propio: `prueba-gc-cola.iso`.
- La espera a que no quede ningún sombreador compilándose (v0.171.0) miraba una cuenta que podía no llegar nunca a cero: pregunta por los que quedan, una vez por imagen.
- La tapa del disco se cierra si un estado no se puede cargar.

**PlayStation 2**

- Un estado guardado en mitad de una orden de vídeo sigue por donde iba; antes empezaba otra vez y pedía datos de más. Disco propio: `prueba-ps2-ipu-mitad.iso`.
- Un programa de la VU0 que despierta con una señal y no acaba enseguida: el procesador le espera, como en la consola.
- Copias de una imagen a otra dentro de la memoria de la GS: solo el rectángulo pedido y no la imagen entera, y queda apuntado como dibujado.
- Las curvas de color reconocidas a medias se olvidan al reiniciar y al cargar un estado. El alfa que se devuelve a la memoria, en dos casos más, solo donde se ha escrito.

**Nintendo DS**

- El código que no se podía traducir se vuelve a mirar cada medio minuto y al cargar un estado: si el juego había cargado ahí otra cosa, se quedaba en el intérprete para siempre.

**Partidas, copias y Windows**

- Al traer de Windows una partida más nueva, el punto donde se dejó el juego pasa a una ranura libre, si se había jugado después de guardar dentro del juego.
- Al recuperar una copia, un juego terminado después de hacerla conserva su estado y su nota.
- PuchiSincro: avisa de las partidas que no puede leer, coge la más nueva si Dolphin tiene dos iguales, y dos envíos en el mismo minuto no se pisan.

## 0.180.0 (29/12/2026)

Imagen panorámica, a 16:9, en las consolas de sobremesa con juegos en 3D. Pedida por el usuario, con sus tres valores.

- «Panorámico», en Ajustes, Pantalla, y en cada juego: «No» (4:3, por defecto), «El del juego» y «Forzado» (`panoramico`, `src/lib/panoramico.ts`).
- «El del juego», en GameCube, PlayStation 2, Nintendo 64, Dreamcast, PlayStation y Saturn: el juego ya manda la imagen estrechada, porque se le ha dicho en su menú, y la app solo la ensancha.
- «Forzado», en GameCube, Nintendo 64 y Dreamcast: el emulador enseña un tercio más de escena. En las demás consolas, elegido en general, no hace nada: solo deformaría la imagen.
- GameCube: la proyección en perspectiva, a tres cuartos de su ancho (`gc_ajuste` 47), con el juego en marcha. Si el juego ya dibuja en panorámico no se suma: se reconoce por sus proyecciones, como en Dolphin, y esas cuentas solo se hacen con el forzado puesto. `gc_medida` 91 y `panoramico` en «Rendimiento» lo dicen.
- Nintendo 64 y Dreamcast: opciones que ya llevaban GLideN64 («16:9 adjusted») y Flycast. Los marcadores no se deforman. Se leen al abrir, así que el juego se reabre en el mismo punto.
- Con FSR, la imagen panorámica tiene las mismas líneas y un tercio más de puntos.
- Comprobado con guardados del usuario de F-Zero GX (con uno y con dos hilos), Kirby Air Ride, Mario Golf, Mario Power Tennis y Beyond Good & Evil. Disco propio nuevo, `prueba-gc-panoramico.iso`, que enseñó que el forzado se sumaba al panorámico del propio juego.

## 0.179.0 (29/12/2026)

GameCube sin las paradas de las copias de la imagen, que en el iPhone llegaban a casi un segundo cada una.

- Dolphin prepara el sombreador de cada clase de copia de la imagen la primera vez que el juego la usa, y espera a que esté. En los registros del usuario: F-Zero GX, dos, con 161 ms la más lenta, en plena carrera; Super Mario Sunshine, diez, con 1,7 segundos entre todas.
- Las clases que usa cada juego se apuntan (`<código>.copias`, cuatro bytes cada una), se guardan con la lista de sombreadores y se piden todas al abrir, sin esperar (`PuchiPedirCopias`). La primera vez que se abre un juego, las paradas siguen.
- «Arranque de GameCube» lleva `copiasPedidas`; `sombDirectos`, que cuenta las que se hacen en mitad de la partida, tiene que quedarse a cero desde la segunda vez.
- PSP, probado y descartado: el producto escalar de la consola con SIMD da lo mismo bit a bit, pero no va más rápido (19 nanosegundos frente a 15,7).

## 0.178.0 (29/12/2026)

Resumen de cada mes y de cada año, biblioteca en lista y con más órdenes, y Ajustes sin las pruebas que ya no hacen falta. Todo, pedido por el usuario.

- Estadísticas, «Resumen»: un mes o un año natural con las horas jugadas (y la diferencia con el anterior, a la misma altura si está a medias), los juegos jugados, los terminados y los abandonados con sus horas y su nota, la nota media, el mejor, el tiempo por día o por mes y a qué se ha jugado. En un año, además, mes a mes; al tocar un mes se abre el suyo. Un juego cuenta como jugado a partir de 5 minutos (`src/lib/resumen.ts`).
- La fecha en que se terminó o se dejó un juego se puede cambiar en su hoja (`cambiarFecha`): decide en qué mes sale.
- «Diario», en «Mis juegos», dice también las horas de cada juego.
- Biblioteca en cuadrícula o en lista, con el nombre, el estado, las horas, la última vez y la nota. Con el mando en horizontal, en dos columnas.
- Seis órdenes: últimos jugados, horas jugadas, nombre, nota, fecha en que se añadieron y tamaño, y los dos sentidos (`ORDENES`). Lo que no tiene el dato va siempre al final. El orden y la vista se recuerdan y valen para todas las consolas.
- Ajustes, Acerca de: fuera «Prueba de GameCube» (con su página, `public/pruebas`), «Medir el dibujo» e «Imagen sin copiar», que nadie usaba ya. El traductor de GameCube no cambia.

## 0.177.0 (29/12/2026)

PSP con las mismas opciones de imagen que PlayStation 2 y GameCube, y sin las paradas de los gráficos que ya se han visto una vez.

- Resolución a x1,25, x1,5 y x1,75, además de x1, x2 y x3 (petición del usuario). PPSSPP solo sabía multiplicar por un número entero; ahora la escala lleva decimales en todo su dibujo.
- La resolución se cambia con el juego en marcha, sin volver a abrirlo y sin compilar otra vez los sombreadores.
- «Mejorar imagen» (Bordes, FSR 720 y FSR 900), con los mismos filtros de las otras consolas. PPSSPP dibuja su imagen terminada directamente donde la leen los filtros, sin copiarla. Como la pantalla de la PSP es más ancha, las 720 y las 900 líneas se cuentan en alto y no en puntos.
- Los sombreadores de un juego se apuntan y, al volver a abrirlo, se piden todos a la vez, con tres segundos de espera como mucho. En el registro del usuario con The Simpsons Game, las dos únicas paradas (1,3 y 2,0 s) eran de compilar 15 y 23 combinaciones de una en una. Los nuevos que llegan juntos en mitad de la partida también se piden a la vez.
- La miniatura de los estados, a 640 x 363, sea cual sea la resolución.
- «Rendimiento» lleva la primera vez `listaSombreadores`, `msLista` y `listaPendientes`.
- Imágenes acompasadas con la pantalla (todas las consolas con el reloj en el hilo): más margen cuando llegan desiguales. En el registro de F-Zero GX con la v0.175.0 a 120 refrescos, a 60 imágenes por segundo y sin perder ninguna en carrera, entre un 4 y un 15 % salía un refresco tarde (8 ms). En una simulación con retrasos como los del iPhone caliente, de un 3,7 a un 0,4 %, con cerca de 1 ms más de espera.

## 0.176.0 (29/12/2026)

Los iconos de las armas y de la vida de Berserk (PlayStation 2) dejan de quedarse en morado.

- Captura del usuario: «se ha quedado con un error gráfico a la parte de arriba». El juego guarda esos iconos en la transparencia de la propia memoria de la pantalla, donde el color no los toca. En la captura, las 32 primeras filas de esa hoja habían perdido todo lo que pasaba de la mitad; en sus guardados de la víspera estaba entera.
- En la tarjeta gráfica, la transparencia va al doble y no pasa de la mitad del valor que admite la consola. Cuando un dibujo la escribía, aunque fuera en una sola fila, la app devolvía a la memoria la de la página entera, ya recortada. Ahora apunta en qué trozo de cada página se ha escrito de verdad (`PuchiMarcarAlfa`, `ps2_ajuste` 120) y solo devuelve ese.
- El mismo fallo por otro camino, encontrado con el disco de prueba: una hoja así se leía a veces de la tarjeta gráfica sin pasar por la memoria, también recortada (`PuchiAlfaSuya`).
- No se ha visto qué dibujo del juego estropeó la hoja: la captura es de después. Con la escena de la captura rehecha y la hoja sana, el marcador sale bien.
- Las otras 21 capturas de juegos de PlayStation 2 dan una imagen idéntica, con las mismas lecturas de la tarjeta gráfica. Disco de prueba propio (`prueba-ps2-alfa-fila.iso`), que con el núcleo anterior sale con una franja roja.
- Un guardado rápido hecho con los iconos ya estropeados los lleva así: vuelven a su sitio cuando el juego carga la hoja del disco.

## 0.175.0 (29/12/2026)

Imágenes acompasadas con la pantalla a 120 refrescos y juegos de GameCube con más de un disco.

La pantalla a 120. Registro del usuario con la v0.174.0 y F-Zero GX: «a pesar de que tenía la pantalla a 120, creo que yendo a 60 incluso lo veía menos fino». Iba a 60 imágenes sin perder ninguna, pero `msEsperaPantalla` saltaba de -0,7 a 12,9 con 5 buscados. Era un fallo de la v0.174.0: para saber cuándo refresca la pantalla se miraba un refresco suelto cada medio segundo, y a 120 unas veces era el par y otras el impar.

- Se miran dos refrescos seguidos, que dicen si la pantalla va a 60 o a 120, y se sigue siempre con los mismos. Si el usuario cambia el ajuste de Safari, la app se adapta sola.
- A 120, una imagen que llega antes de su refresco espera unos milisegundos (`mostrarASuHora`), para que todas duren dos; una que llega tarde sale cuanto antes. En una simulación con el reloj de la consola, de un 67 a un 83 % de imágenes con su duración justa a un 100 %. A 60 no cambia nada.
- Vale para todas las consolas con el reloj en el hilo (PlayStation 2, Nintendo 64, PlayStation, Dreamcast, PSP, 3DS…) cuando el juego va a 60, y no solo para GameCube. Los europeos, a 50, no encajan en 60 ni en 120.
- «Rendimiento» lleva `acompasadaA`, `imagenesGuardadas` e `imagenesTarde`. Sin medir en el iPhone.

Juegos de GameCube con más de un disco, pedidos por el usuario («quiero poder añadir los dos discos en la misma carpeta [...] añadiría las dos ISOs directamente y que me lo ponga junto, como hacemos con las otras consolas»). Hasta ahora, cada disco era un juego aparte, con su propia tarjeta de memoria y sin forma de cambiarlo.

- Los discos de un juego se juntan por el código y el número de disco que lleva su cabecera (`agruparGc`), se llamen como se llamen los ficheros y en cualquier formato (ISO, GCM, CISO, GCZ, RVZ y WIA). Si la cabecera no los distingue, por el número del nombre. Dos versiones del mismo disco siguen siendo dos juegos.
- Un disco añadido otro día se junta con su juego (`discosDelMismoGc`), y los que ya estaban por separado se juntan con «Juntar los discos» en la biblioteca. Como en PlayStation, uno que ya se ha jugado se queda aparte.
- Una sola tarjeta de memoria. La consola arranca siempre con el primer disco, y Dolphin pone el otro solo cuando el juego lo pide (`AutoDiscChange`: el juego para el motor y espera la tapa). También se cambia a mano en el menú, Disco (`gc_disco_poner`, que abre y cierra la tapa).
- Cada estado recuerda su disco, y se pone al momento antes de cargarlo (`PuchiPonerDisco`), también con «Deshacer», al seguir donde se dejó y a mitad de un cambio.
- Si un juego carga el ejecutable de su segundo disco, el traductor lo busca ahí (`otroDol`, `gc_disco_dol`).
- En iCloud van los dos juntos en un .zip, como los demás juegos de varios discos.
- En todas las consolas con varios discos, al seguir donde se dejó manda el disco del estado y no el último puesto.
- Juego de prueba propio de dos discos (`prueba-gc-disco1.iso` y `prueba-gc-disco2.iso`, `DOS_DISCOS`), que lee el disco puesto y pide el otro. Sin probar con un juego comercial ni en el iPhone.

## 0.174.0 (29/12/2026)

Menos retraso del mando en F-Zero GX (GameCube) y palanca más fina con el Kishi. Registro del usuario con la v0.172.0 («es mejorar al máximo el input lag y que el control del kishi sea lo más preciso posible»): 60 imágenes por segundo sin perder ninguna y 16 ms del mando a la imagen (24 en una de cada diez).

- La imagen sale un campo antes. La app hace el trabajo de cada campo de golpe, en unos 5 ms, y espera al siguiente; F-Zero GX da por acabada la imagen al principio de cada campo, así que la imagen ya hecha esperaba unos 11 ms. Ahora el campo acaba en esa copia y el siguiente empieza con el mando recién leído (`gc_ajuste` 46, `corteGc`). Con cuatro guardados de carrera, un giro que se veía dos campos después se ve en el siguiente. Las reglas y los tiempos del juego no cambian.
- Solo en F-Zero GX: el orden en que cada juego copia la imagen y mira el mando es suyo. En Kirby Air Ride no cambia nada.
- El mando se lee justo antes de que empiece cada fotograma (`esperaLectura`) y no cada 8 ms por su cuenta, en las consolas con el reloj en el hilo. El mismo número de lecturas.
- Las imágenes de GameCube a 60 llegan justo antes de cada refresco de la pantalla (`fasePantalla.ts`). La consola va a 59,94 y la pantalla a 60: la espera iba de 0 a 16,7 ms y cada 17 segundos se repetía una imagen. El juego va un 0,1 % más rápido.
- Kishi: la zona muerta automática baja de 0,04 a 0,02, porque suelto da siempre 0 exacto, y los gatillos de GameCube pasan de 32 a 255 pasos.
- «Rendimiento» lleva `cortes`, `msEsperaPantalla` y `msEsperaBuscada`.
- Los milisegundos ganados son cálculos: falta medirlo en el iPhone. `msMandoImagen` empieza al leer el mando, así que no recoge toda la mejora.

## 0.173.0 (28/12/2026)

Los menús de Berserk (PlayStation 2) dejan de subir una textura entera por cada letra. Captura y registro del usuario: «jugando va bastante bien, pero cuando entro en los menús cae bastante el rendimiento, se pone como el 60 %».

- El juego escribe cada letra en un hueco de una hoja grande (256 x 512 o 512 x 1024 puntos), siempre la misma, y la dibuja a continuación recortando la textura a ese hueco. La app reconoce las texturas por su contenido y miraba la hoja entera, así que cada letra le parecía una textura nueva y la volvía a subir.
- Cuando una textura cambia tres veces en la misma imagen, ahora se mira solo la zona que usa cada dibujo, que va suelta en una textura de su tamaño (`PuchiPreparaHueco`, `ps2_ajuste` 118). Una letra que ya ha salido no se vuelve a subir.
- Con la escena del menú reconstruida a partir de la memoria que lleva la captura: de entre 76 y 137 texturas subidas por imagen a 24 en la primera y ninguna en las siguientes, y de 1.216 órdenes de dibujo por imagen a 968. La imagen es la misma a la vista (3 de 255 de diferencia como mucho, en el borde de algunas letras). Es cuenta hecha aquí, no tiempo medido en el iPhone.
- Los subtítulos de los vídeos de ese juego usan la misma hoja, así que las bajadas que había en ellos deberían quedarse también en menos.
- Vale para cualquier juego que haga lo mismo. Las otras 19 capturas de juegos de PlayStation 2 dan una imagen idéntica a la de la v0.172.0. Disco de prueba propio (`prueba-ps2-letras.iso`).
- «Rendimiento» lleva `zonasLetra`, los dibujos hechos así.

Trozos de color rosa en el mismo juego, con otra captura del usuario («aparecen imágenes en color rosa, como si no hubiera cargado bien»).

- Para sus marcadores y su mapa, Berserk escribe solo la transparencia de la imagen: pone como destino la misma memoria de la pantalla con el formato de los 8 bits altos (PSMT8H). La app la tomaba por otra imagen y, al volver a la de verdad, perdía trozos de la escena, que salían con lo que hubiera en la memoria. Ahora ese destino es la misma imagen con el color protegido (`PuchiFrameAltos`, `ps2_ajuste` 119).
- La captura sale entera, y con menos trabajo: de 18 a 6 cambios de imagen hasta los marcadores. Un dibujo de tamaño cero ya no da por borrada una imagen, y una imagen puesta de profundidad de sí misma sin escribirla no cuenta como profundidad.
- Las otras 19 capturas, idénticas. Disco de prueba propio (`prueba-ps2-solo-altos.iso`), que con el núcleo anterior sale con una franja roja.

## 0.172.0 (28/12/2026)

Manhunt 2 (PlayStation 2) con mucho menos trabajo para la tarjeta gráfica y con la luz que le toca, y Super Mario Sunshine (GameCube) deja de cerrar la app al traducir su código.

Manhunt 2 (estados y registro del usuario: «este es el que va peor de todos, algo tendrá»)
- El juego pasa su imagen final por una curva de color, trozo a trozo: 160 trozos de 64 x 32 puntos, cada uno con una tabla por color. La app dibujaba cada trozo aparte y lo leía de la tarjeta gráfica: 163 esperas por imagen, 34 de los 55 ms que tardaba el dibujo en el iPhone. Ahora se hace de una vez (`PuchiCurvaSuma`, `ps2_ajuste` 117): en sus capturas, de 333 pasadas de dibujo a 13 y de unas 6.400 órdenes por imagen a unas 1.000. Es cuenta hecha aquí, no tiempo medido en el iPhone.
- De paso, un fallo de la imagen: la curva solo llegaba a las 30 primeras filas y el resto salía más oscuro de lo que debía. Con el cambio, el juego se ve algo más claro.
- Una textura de una sola fila de páginas sacada de una imagen de otro ancho se copia también dentro de la tarjeta gráfica.
- Seguir una partida guardada con una orden del vídeo a medias (Manhunt 2 deja una esperando datos) hacía fallar al emulador al abrirla. Ahora sigue.
- Las otras 19 capturas de juegos de PlayStation 2 dan la misma imagen que con la v0.171.0. Dos discos de prueba propios (`prueba-ps2-curva-suma.iso` y `prueba-ps2-ipu.iso`).

Super Mario Sunshine (registros y código del juego enviados por el usuario: «sin traducir arranca»)
- El hilo que traduce el código del juego se quedaba sin pila en Safari. Dos causas: las tablas de saltos que están seguidas en los datos se tomaban por una sola, y una función se llevaba trozos de medio juego; y las funciones con cientos de comparaciones seguidas se traducían unas dentro de otras.
- Con el motor de Safari en Linux, el código entero del juego se traduce ya con 300 KB de pila (Safari da 512). Los guardados de otros seis juegos dan la misma imagen que antes.

## 0.171.0 (28/12/2026)

GameCube: Kirby Air Ride con más margen y sin los parones de los gráficos nuevos, y Super Mario Sunshine deja de quedarse en negro al arrancar.

Kirby Air Ride (estados y registro del usuario: «va bastante bien, pero tiene unos cuantos drops»)
- Dibuja en otro hilo, como Mario Golf y Beyond Good & Evil. En el iPhone, la consola tardaba 8,4 ms por imagen y entregarla otros 6,2, uno detrás de otro, de los 16,7 que hay. Ahora van a la vez. La imagen es idéntica a la de un hilo en sus tres guardados, los tres en carrera.
- Se puede quitar en Menú, Pantalla, «Dibujar en otro hilo».

Parones con gráficos nuevos (todos los juegos de GameCube)
- El primer dibujo con cada combinación nueva de sombreadores esperaba a que acabaran de compilarse todas las demás: en el registro de Kirby, uno solo tardó 975 ms y otro 273, cuando lo normal son unos 15. Ahora se deja para cuando no quede ninguna compilándose, como mucho 90 imágenes; mientras, lo que la necesita no se ve, como ya pasaba mientras se compilaba.
- Las combinaciones que usan sombreadores ya compilados con otra mezcla u otra profundidad también cuentan para el tope por imagen: antes se dibujaban todas a la vez.
- Imitando aquí al iPhone, el parón de 595 ms al cargar un guardado de Kirby desaparece.
- El registro dice de dónde sale cada parón (`estrenos` y `propios` en `paronMax`, `sombEsperados`, `sombDirectos`).

Super Mario Sunshine (registro del usuario: «se cuelga la aplicación al arrancar»)
- Al arrancar vacía la caché de los 4 GB de direcciones de la consola, 130 millones de vueltas de tres instrucciones, y la app las daba de una en una con la pantalla en negro. Las direcciones sin memoria se saltan ahora de una vez, con los mismos ciclos.
- Disco de prueba propio que hace lo mismo (`prueba-gc-cache.iso`): con el núcleo anterior, más de un minuto en negro en el ordenador de pruebas; con este, menos de un milisegundo por imagen.

## 0.170.0 (28/12/2026)

NBA Street Vol. 2, el sonido de Jak and Daxter y los menús de Burnout 3 (PlayStation 2), con los registros, los guardados y la captura del usuario, y el aviso de las partidas con Windows que quedó pendiente.

- Cada trozo de un jugador se pinta dos veces: con su textura y, encima, con un brillo que solo va donde el alfa de la primera lo dice. WebGL no deja leer la imagen en la que se dibuja, así que la app la copiaba antes de cada brillo: unas 280 copias por fotograma en los guardados y de 650 a 700 en el registro del iPhone, y cada tanda de copias obliga a la tarjeta gráfica a guardar la imagen y la profundidad enteras y volver a leerlas. Ahora el brillo mira la textura de la primera capa, que es de donde sale ese alfa: en el fotograma capturado, de 173 pasadas de dibujo a 5.
- La imagen es la misma: idéntica en 24 fotogramas de dos guardados, en la captura a x1, x1,25 y x2 y en las otras capturas de PlayStation 2. Es cuenta de pasadas hecha aquí, no tiempo medido en el iPhone. A cambio, un 6 % más de órdenes de dibujo.
- De paso, un trozo transparente del todo ya no deja que el brillo se pinte encima. Disco de prueba propio `prueba-ps2-pareja`, que con el núcleo anterior sale con una franja roja.
- Sonido de PlayStation 2 con menos retraso (el usuario lo notó en Jak and Daxter, con el juego a 50 de 50). El núcleo entregaba el sonido en bloques de 20,4 ms y un campo europeo dura 20: siempre quedaba dentro un bloque a medias, unos 10 ms, y cada segundo había un campo sin sonido, que la cola de la app tapaba guardando de más. Ahora sale según se hace, cada milisegundo. En una simulación con la cola de la app, 23 ms menos de retraso en los juegos europeos y 17 en los americanos, sin cortes. Vale para todos los juegos de esa consola.
- Burnout 3: los menús con vídeo de después de una carrera. El vídeo se pinta a trozos, subidos siempre al mismo sitio de la memoria de vídeo; si la carrera había dejado ahí una imagen, la app pasaba cada trozo a esa imagen y lo leía de ella, y la tarjeta gráfica paraba en cada uno (en el iPhone del usuario, de 52 a 61 pasadas por campo y 20 ms por imagen, con el iPhone más caliente que en carrera). Lo que acaba de llegar del procesador se lee ahora de la memoria. Con su captura detrás de una carrera, de unos 120 cortes por imagen a 3, con la imagen idéntica; sin medir en el iPhone. Disco de prueba propio `prueba-ps2-video`.
- Partidas con Windows: antes de llevarlas, la app dice en qué juegos se ha jugado después de guardar dentro del juego (en el ordenador se seguirá desde ese guardado anterior, porque los guardados rápidos no viajan) y cuáles no van porque no tienen partida propia. Cuenta desde 2 minutos de juego y los usados en los últimos 14 días.
- Una tarjeta de GameCube sin ninguna partida del juego ya no sale como si la app no la entendiera.

## 0.169.0 (28/12/2026)

Ratchet & Clank (PlayStation 2), con el registro y los guardados del usuario («se queda colgado»).

- El juego se paraba para siempre al pasar del vídeo de entrada a la primera escena en 3D. Transforma sus vértices con la primera unidad vectorial (VU0) a la vez que el procesador: el programa hace un vértice y espera una señal, y el procesador, mientras, le prepara el siguiente. El núcleo hacía esos programas enteros con el procesador parado, así que cada uno esperaba al otro. Ahora el programa se para donde espera, el juego sigue y, con cada señal (CTC2 a un registro entero), continúa hasta que vuelve a esperar o acaba.
- Play! tiene anotado que la serie Ratchet no pasa de la introducción por los programas de la VU0. El arreglo no va por juego: actúa en cualquiera que espere así, y los demás siguen igual, sin trabajo de más.
- Los estados guardados en medio de una de esas esperas la conservan.
- Con el programa del propio juego y vértices al azar, el traductor de la app da lo mismo que el de Play!. Disco de prueba propio `prueba-ps2-vu0`, que sin el arreglo se cuelga, y caso «la VU0 espera al procesador» en el banco. Los guardados del usuario son del vídeo de entrada y aquí no está el disco: la primera escena en 3D no se ha podido ver, ni aquí ni en el iPhone.

## 0.168.0 (28/12/2026)

X-Men Origins: Wolverine (PlayStation 2), con la captura y los guardados del usuario («hay como una valla de madera y está parpadeando muy fuerte»).

- La valla solo se veía en una imagen de cada ocho. El juego compara con un número que en la PlayStation 2 es normal, más grande que el mayor de los procesadores actuales. El núcleo lo acotaba a ese mayor, y la comparación daba otra cosa. Las cuentas con decimales del procesador principal se hacen ahora con todo el alcance de la consola en los juegos que lo necesitan (`ps2_ajuste` 113, `g_fpuEntera`).
- Solo en esos juegos, por su código de disco (`src/emulador/decimalesPs2.ts`): 33 títulos y 158 ediciones que PCSX2 tiene anotados con el mismo problema, entre ellos Final Fantasy X y X-2, Klonoa 2, Dark Chronicle, Max Payne y Need for Speed: Carbon. Aquí solo se ha comprobado X-Men. Los demás juegos siguen igual, sin trabajo de más.
- «Ahorrar batería» funciona de verdad en X-Men Origins, como en Jak and Daxter: con la mitad de imágenes el juego mantiene su velocidad y el trabajo del procesador y de la geometría baja a la mitad (de 1,24 a 0,64 millones de ciclos por pantalla). Comprobado corriendo con un guardado del usuario: a las 80 pantallas el personaje está en el mismo sitio con y sin el ahorro.
- Disco de prueba propio `prueba-ps2-decimales`, rojo sin el arreglo y verde con él. En unos 1.500 programas al azar, el código traducido da lo mismo que el intérprete. Sin probar en el iPhone.

## 0.167.0 (28/12/2026)

X-Men Origins: Wolverine (PlayStation 2), con la captura de fotograma del usuario («se ve como media pantalla», «me sale en alemán y no sé por qué»).

- La mitad de abajo de la pantalla salía sin escenario ni personajes. El juego borra la profundidad con medio rectángulo: la profundidad escribe la mitad de arriba y, a la vez, el color pinta la memoria que va detrás, que es la mitad de abajo. La app solo hacía la primera, y ahí nada pasaba la prueba de profundidad. Ahora se reconoce (`PuchiApuntarMitadColor`) y la mitad que faltaba se borra antes del primer dibujo que la usa. Afecta a cualquier juego que borre así.
- Las páginas que un juego deja borradas de esa manera se borran en un rectángulo y no columna a columna: una orden en lugar de 28 por imagen en esta captura, y hasta siete menos en las de Burnout 3.
- La PlayStation 2 de la app dice que está en español, como las demás consolas. Decía japonés, y los juegos europeos, que no lo traen, elegían otro idioma. El disco del usuario trae español.
- Disco de prueba propio `prueba-ps2-media-z`, que con el núcleo anterior sale rojo, y `prueba-ps2-llamadas` comprueba el idioma. Las demás capturas del usuario dan la misma imagen. Sin probar en el iPhone.

## 0.166.0 (27/12/2026)

«Ahorrar batería» sirve de verdad en Jak and Daxter (PlayStation 2), pedido por el usuario: en su registro del 27/12, con el ahorro puesto el juego enseñaba 25 imágenes y el iPhone trabajaba lo mismo.

- Con el ahorro (el del menú o el automático por el calor), el juego hace una imagen cada dos pantallas y todo su trabajo baja a la mitad, no solo el dibujo. Con el guardado del usuario y los núcleos de la app, los ciclos del procesador principal por campo pasan de 3,25 a 1,64 millones y los de la geometría, de 6,0 a 3,0.
- Va a su velocidad porque cuenta las pantallas que pasan. Comprobado en imagen: en el vuelo de la cámara de la pantalla del título, a los 100, 140, 185 y 230 campos, la cámara está en el mismo sitio con y sin el ahorro. En partida, con Jak corriendo, todavía no: los guardados que hay son del título y del menú.
- Solo en los juegos comprobados, por su código de disco (`seAdapta`). Los que avanzan un paso fijo en cada imagen irían a cámara lenta: en Gran Turismo 4, la cuenta atrás de la salida va a la mitad. En Burnout 3 y Need for Speed, el freno no actúa, porque cambian de imagen desde la interrupción de la pantalla.
- En los juegos donde el ahorro no baja el trabajo, la app lo dice a los veinte segundos de ponerlo, una vez por partida, y en PlayStation 2 propone probar «La mitad» en Pantalla. También en GameCube (Beyond Good & Evil).
- Sin el ahorro no cambia nada. Los núcleos son los de la v0.165.0. Sin medir en el iPhone.

## 0.165.0 (27/12/2026)

PlayStation 2, a partir del registro de 24 minutos de Jak and Daxter que mandó el usuario (50 imágenes de 50, sin perder ninguna salvo al guardar).

- El guardado rápido y los de las ranuras ya no paran el juego. Cada uno costaba unos 215 ms en el iPhone, siete imágenes y un corte de sonido, porque el procesador de la consola comprimía allí mismo unos 78 MB. Ahora solo copia el momento y se comprime después a ratos de 3 ms, entre fotograma y fotograma. En el ordenador de pruebas, la parada pasa de unos 275 ms a 11.
- Los guardados que tienen que ser de una vez (el punto donde se dejó, al pasar a segundo plano o al salir, y el de antes de cargar) tardan menos de la mitad: de unos 275 a unos 118 ms aquí. Ocupan un 6 % más. El formato es el mismo y los de antes se siguen cargando.
- Cargar o salir justo después de guardar esperan a que el guardado esté escrito.
- Los programas de geometría que no cabían en el nivel rápido de Safari ni recortados se parten en trozos. En Jak and Daxter eran quince, de hasta 135 KB, y ahora ninguno pasa de 95. Con sus guardados y el motor de Chrome pesaban entre un 1 y un 1,7 % del trabajo del procesador; en Safari tenían que pesar más, porque se quedaban en su nivel lento.
- El ahorro automático por el calor se quita solo en los juegos que esperan a la pantalla, como este: dibujaban todas las imágenes y enseñaban la mitad.
- Comprobado con las imágenes de seis guardados de Jak and Daxter, Gran Turismo 4, Los Simpson y Burnout 3, idénticas a las de la v0.164.0; con 1.877 programas grabados de Jak and Daxter, iguales que en Play! enteros y partidos, y con unos 1.700 programas al azar, en los que partir no añade ninguna diferencia. Sin medir en el iPhone.

## 0.164.0 (27/12/2026)

Las partidas, entre el iPhone y los emuladores de Windows del usuario (una ROG Ally), por iCloud Drive y para todas las consolas.

- En la app, apartado nuevo en Ajustes: «Partidas con Windows». «Llevar mis partidas a Windows» hace un .zip con la partida de cada juego en el formato que entienden los emuladores oficiales, y «Traer mis partidas de Windows» lee el que hace el ordenador, enseña qué pasa con cada juego y pregunta en los que se ha jugado en los dos sitios. Antes de cambiar nada guarda una copia de todas las partidas, y se puede deshacer.
- Programa nuevo para Windows, PuchiSincro (`windows/`, en Go; se baja de `windows/` en la página de la app). Con un botón, «Sincronizar todo»: copia de seguridad de las partidas de todos los emuladores, traer las del iPhone y llevar las de allí. En segundo plano lo hace solo: al cerrar un emulador y cuando llega un fichero del iPhone. No pide permisos de administrador ni manda nada a internet.
- Con el iPhone: PCSX2, Dolphin, PPSSPP, DuckStation, Azahar, Vita3K, melonDS y RetroArch. Solo copia de seguridad: RPCS3, Xenia, Ryubing, Eden, Cemu y Flycast.
- Quién va por delante no se decide por la fecha: cada partida lleva la huella de las anteriores. Nunca se escribe con el emulador abierto, y lo que había se guarda antes.
- Una revisión independiente, antes de publicar, encontró unos 25 fallos en el programa de Windows y en la app, corregidos; los que podían perder una partida, cada uno con su prueba. Los más serios: «Deshacer» pisaba lo jugado después, dos juegos con la misma partida en Windows se mezclaban, y un fichero que no se podía leer contaba como que no había partida. Desde entonces, ningún fichero de un emulador se cambia ni se borra sin guardar antes el que había, y uno que no se puede leer no se toca.
- En RetroArch, Mega CD, Dreamcast y Neo Geo solo se pasan con la memoria por juego, y DuckStation necesita que el juego se haya guardado allí una vez si nombra las tarjetas por el título: el programa lo dice en cada caso.
- No pasan los guardados rápidos: los estados de un emulador no valen en otro.
- Comprobado con ficheros propios de las trece consolas, con ocho partidas reales del usuario (conversión de ida y vuelta) y con Dolphin leyendo en la app una tarjeta rehecha con una partida de Windows. El programa se ha probado en Linux con carpetas que imitan un Windows; en un Windows de verdad, todavía no.

## 0.163.0 (27/12/2026)

La geometría de Gran Turismo 4 (PlayStation 2), a partir del registro de una carrera del usuario del 27/12.

- En esa carrera, cada programa de la VU1 tardaba 2,3 microsegundos; en otra del 26/12 con el mismo trabajo, 0,95. Son unos 2 ms por campo. El traductor de la VU1 no había cambiado: lo que cambia es el tamaño del programa, que crece durante la partida al añadirle los destinos de sus saltos. En esta carrera, los últimos ocupaban 107.000 bytes de media, y Safari deja en su nivel lento las funciones de WebAssembly de más de 100.000.
- El traductor ya rehacía los de más de 95.000 bytes sin copias de las subrutinas, pero si aun así no cabían los usaba igual. Ahora sigue recortando: lo que se guarda en cada salida pasa al final y, si no basta, quedan fuera los destinos que menos salen, que siguen por su propio programa.
- Las constantes van detrás de las demás variables y sin reservar cien huecos: el mismo programa ocupa un 6 % menos.
- Con una captura del juego y el motor de Safari en Linux, la geometría entera tarda un 32 % más si los programas grandes se quedan en el nivel lento; recortados, lo mismo que antes de pasarse. El resultado es idéntico al de Play! en capturas de Gran Turismo 4, Need for Speed, Jak and Daxter y Burnout 3, también con el recorte forzado a 30.000 y a 12.000 bytes, y en 4.500 programas al azar salen las mismas diferencias conocidas que con el núcleo anterior.
- «Rendimiento» lleva `vuMayor` (KB del más grande) y `vuGrandes` (los que ni recortados caben). La ganancia en el iPhone está calculada con los registros, no medida.

## 0.162.0 (26/12/2026)

El mar de Jak and Daxter (PlayStation 2), a partir de una captura del usuario del 26/12 («creo que el agua se ve un poco rara»).

- El mar lejano salía con motas blancas que centelleaban y más claro de la cuenta. El juego dibuja en cada imagen la textura del mar, de 128 x 128, y la reduce seis veces para lo que está lejos, bajando el brillo a la mitad en la primera reducción y a cero en las demás. La app leía siempre la entera cuando una textura es algo dibujado por el propio juego; los niveles de detalle de la v0.145.0 y la v0.155.0 solo valían para las que se suben.
- Ahora la app junta la textura y las reducciones que ha dibujado el juego en una sola, dentro de la tarjeta gráfica, y usa el nivel que dice la consola (`PuchiNivelesDibujados`, `ps2_ajuste` 100, bit 16). Si falta alguna reducción, todo sigue como estaba.
- Comparado con un dibujante exacto de la consola: en una captura con el mar abierto, la diferencia media en el mar lejano baja de 31 a 7 (de 0 a 255), y en otra, de 12 a 3. Lo que queda es el redondeo que ya tiene el resto de la imagen.
- En la captura que mandó el usuario, dentro de una cueva y con agua cercana, la app ya dibujaba lo mismo que la consola, a cualquier resolución: ahí no cambia nada.
- Las otras 18 capturas, de otros juegos o de partes de Jak and Daxter sin mar a la vista, salen iguales. Son unas ocho pasadas pequeñas más por imagen en este juego y ninguna en los demás.
- Disco de prueba propio (`prueba-ps2-niveles-dibujados.iso`), en rojo con el núcleo anterior. «Rendimiento» lleva `nivelesDibujados`. Sin probar en el iPhone.

## 0.161.0 (26/12/2026)

El iPhone como volante con un mando puesto, pedido por el usuario el 26/12 («me gustaría jugar con giroscopio, pero también con el mando puesto»).

- La palanca del mando solo manda sobre el volante si se mueve de verdad, desde un cuarto de su recorrido. Antes bastaba con que no volviera justo al centro para que el volante se soltara a ratos.
- En PlayStation 2, con el volante activado, los gatillos hacen de acelerador y freno por lo apretados que van («Gatillos como acelerador y freno»), salvo que se haya elegido otra cosa en ese juego. Como siempre con esa opción, L2 y R2 de la consola pasan a L3 y R3.
- Select con el gatillo izquierdo centra el volante mientras está activado; sin él, sigue siendo la cámara lenta. La app lo dice la primera vez que se usa con un mando.
- Si el juego se abre desde el mando, el permiso del iPhone se pide con el primer toque de la pantalla; ahora vale cualquier toque, también encima de los botones.
- Prueba de navegador con un Kishi simulado: gatillos a medias, palanca mal centrada, palanca movida y centrado. Sin probar en el iPhone.

## 0.160.0 (26/12/2026)

El iPhone como volante y botones para conducir, pedidos por el usuario el 26/12 para Gran Turismo 4. Opcional, apagado por defecto y por juego, en todas las consolas con palanca analógica.

- `src/emulador/volante.ts`: el giro del iPhone en el plano de la pantalla mueve la palanca izquierda a los lados. Sale de la gravedad que da `devicemotion` sin la aceleración de la mano (en Safari, ya filtrada con el giroscopio, comprobado en el código de WebKit), así que el centro no se desvía con el tiempo. Va por diferencias de ángulo: vale con la isla a cualquier lado, con «Girar la pantalla» y con el signo de cualquier navegador. Giro completo a 20, 30 (por defecto) o 45 grados, y 1,5 grados sin efecto en el centro. Casi mirando al techo, el volante se suelta.
- La palanca de la pantalla o la del mando mandan sobre el volante. En Gran Turismo 4 pasa por la calibración de la v0.133.0.
- «Centrar»: en Menú, Mando, con un botón en la pantalla y, en un mando Bluetooth, como función de cualquier botón («Centrar el volante»). Al sujetar el iPhone de otra forma durante dos segundos se centra solo.
- El permiso del iPhone se pide al activarlo y, al abrir la app otra vez, con el primer toque de la pantalla.
- Botones para conducir (`conducir`): con el volante y en horizontal, freno grande a la izquierda y acelerador a la derecha, con la cruceta y los demás botones pequeños encima y sin palancas en la pantalla. Se elige qué botón de la consola es cada pedal (✕ y □ en las PlayStation, A y B en GameCube, Nintendo 64 y 3DS, R y L en Dreamcast). Se pueden mover y cambiar de tamaño, y se guarda aparte de la colocación de siempre.
- En el registro, «Volante con el iPhone» con los grados, las lecturas por segundo y si la gravedad llega filtrada.
- Pruebas: 8 unitarias y 9 de navegador, con el movimiento imitado: la palanca y los pedales llegan al juego, el permiso se pide como en Safari y, en ocho consolas y con la isla a los dos lados, ningún botón pisa a otro. Sin probar en el iPhone.

## 0.159.0 (26/12/2026)

Jak and Daxter en PlayStation 2: menos trabajo para el procesador, primer punto del orden que aprobó el usuario el 26/12 para esta consola.

- `nucleos/ps2/ee` (`ps2_ajuste` 111): el juego usa mucho unas instrucciones que el traductor propio dejaba al intérprete, una a una y guardando y volviendo a leer los registros en cada una. En sus dos guardados eran entre 54.000 y 59.500 por campo de vídeo; en el del guardado rápido quedan 1.210. Ahora van en el código traducido los productos de 16 bits (PMULTH, PMADDH y PMFHL, con LO y HI en vectores), LWL y LWR cuando no van en pareja, los números al azar de la VU0 y los programas de la VU0 que se lanzan en el hueco de un salto condicional, que además sacaban de la región en cada vuelta.
- Medido con el guardado rápido del usuario y el compilador de Safari para el iPhone, contando instrucciones en dos campos: un 8 % menos en el código del juego y del emulador, con las mismas vueltas del juego. No es tiempo medido en el iPhone. Los tiempos en la máquina de trabajo varían más que eso y no sirven para verlo.
- En Gran Turismo 4, Los Simpson: Hit & Run y Need for Speed apenas cambia: usan poco esas instrucciones (de 1.500 a 4.100 por campo en los dos primeros). Lo que más les queda en el intérprete es otra cosa (las banderas de recorte de la VU0).
- El arranque a 30 de 50 imágenes que se veía en este juego ya no sale en el registro del usuario con la v0.151.0: los diez primeros segundos van a 48,8.
- Comprobado: la memoria de los dos procesadores es idéntica con y sin el cambio en los dos guardados de Jak and Daxter y en los de Gran Turismo 4, Los Simpson y Need for Speed; 1.950 programas al azar con cero diferencias; y tres casos nuevos en `casos.cjs`, que fallan si se estropea a propósito cada una de las piezas.

## 0.158.0 (26/12/2026)

Traductor propio del procesador principal de la Nintendo DS (el ARM9) a WebAssembly, segunda de las dos versiones de la DS y último punto del orden que fijó el usuario el 26/12.

- `nucleos/nds/PuchiArm9.cpp`: el código que más se repite se traduce por regiones de hasta 64 bloques, cada una en una función de WebAssembly con los registros en variables; lo demás lo sigue haciendo el intérprete de melonDS. La consola avanza en porciones de 128 ciclos, así que cada región lleva una segunda versión que puede empezar en cualquier instrucción y hace el final y el principio de cada porción. Los ciclos, las banderas y los momentos en los que se atiende una interrupción son los del intérprete.
- Código que el juego reescribe o carga encima: se sabe cada 16 bytes qué hay traducido y solo se tira lo que cambia. Al cargar un estado se queda lo que sigue igual.
- Traducir no para el juego: como mucho unos 3 ms por fotograma, y 12 MB de código.
- Una errata de melonDS, encontrada por las pruebas: la instrucción `EORS` con desplazamiento lógico a la derecha hacía una rotación. Afecta a los dos procesadores y también sin el traductor.
- Medido con el motor de Safari en Linux y ocho programas propios, por fotograma entero (procesadores, dibujo y sonido), de la v0.157.0 a esta: de 8,30 a 3,42 ms, de 8,89 a 3,63, de 6,04 a 2,94, de 4,15 a 2,52, de 3,17 a 2,34, de 6,21 a 4,66 y de 7,71 a 6,20 (estos dos, con mucho 3D), y de 2,24 a 2,15 en el que casi no usa el procesador. Entre un 20 y un 60 % menos en siete de los ocho, y el peor fotograma no empeora. Sin medir en el iPhone ni con juegos reales.
- Comprobado fotograma a fotograma, con el estado entero de la consola, la imagen y el sonido: idéntico al intérprete en diez programas propios y en 240 al azar con el núcleo publicado, con cuentas, saltos, cambios entre ARM y Thumb y código que se reescribe (`nucleos/nds/banco/azar.py`, `arm9.mjs`, `azares.sh`). También al cargar estados y al quitarlo y ponerlo en marcha. En las tandas de antes, otros 361, salieron cinco programas distintos: uno de los fallos era del traductor (leer la bandera de Thumb justo después de cambiar a ARM) y el otro, la errata; corregidos los dos. `tramo.mjs` busca la primera instrucción distinta.
- «En la Nintendo DS, la parte de arriba de la pantalla se ve como difuminada» (captura del usuario del 26/12). Es la franja que iOS 26 difumina bajo la hora en las apps de la pantalla de inicio: en la captura llega unos 30 puntos por debajo de la isla, casi toda en los 20 primeros. Con las pantallas apiladas en vertical, la imagen empezaba justo ahí; ahora, 20 puntos más abajo, como en las demás consolas desde la v0.49.1 (`--aire-pantalla`), también con una mano y con la vista de solo la imagen.
- Por juego, en Pantalla: «Traducir el código del juego», activado. Se cambia con el juego en marcha.
- «Rendimiento» lleva en `detalle` de la DS `trPct` (cuánto del procesador va traducido), `trMediasPct`, `trEntradas`, `trLentas`, `trNuevas`, `trMs`, `trInvalidadas`, `trVaciados`, `trRechazados`, `trRegiones` y `trKb`; `instr9` son ahora las instrucciones que sigue haciendo el intérprete.
- Pruebas: cuatro unitarias (`traductorNds.test.ts`, con los programas propios `prueba-azar.nds` y `prueba-azar-2.nds`) y una de navegador.

## 0.157.0 (26/12/2026)

Nintendo DS con menos trabajo de dibujo, primera de las dos versiones de la DS (la segunda, el traductor del procesador principal). Último punto del orden que fijó el usuario el 26/12.

- Medido antes de tocar nada, con programas propios que cargan la consola como un juego y el motor de Safari en Linux: con el procesador principal a un tercio, este es del 27 al 40 % de cada fotograma, y el dibujo en 2D, del 50 al 63 % en una escena con ocho fondos y 256 objetos. No hay medidas de juegos reales.
- Dibujo en 2D con SIMD (`nucleos/melonds_dibujo.patch`): fondos por baldosas saltando las vacías, objetos por baldosas y buscados en una sola pasada, mezclas de cuatro en cuatro puntos y ventanas por tramos. De 0,8 a 1,1 ms menos por fotograma en los cuatro programas (de 4,16 a 3,08, de 5,08 a 4,05, de 6,86 a 6,05 y de 8,53 a 7,76 ms).
- Los fotogramas que no se enseñan (ahorro de batería, avance rápido y los que se recuperan) no se dibujan: `saltarDibujo` en el motor y `pf_saltar` en el puente. Con uno de cada dos, entre un 20 y un 27 % menos. Si el juego captura la pantalla, se dibuja.
- Comprobado: el dibujo nuevo contra el de melonDS, línea a línea, con registros y memoria al azar (92.160 líneas iguales); imagen y sonido de 200 fotogramas, idénticos a los del núcleo publicado en cinco programas; y con fotogramas saltados, la memoria, el estado, el sonido y las imágenes enseñadas, idénticos en ocho, también con capturas de pantalla, 3D y bancos de vídeo que cambian de uso.
- Sin los avisos de melonDS por cada acceso raro, que con un programa roto llegaban a 450 ms por fotograma.
- «Rendimiento» lleva en `detalle` de la DS `instr9`, `instr7`, `arm9Pct`, `ms2D`, `ms3D`, `sinVer` y `memMb`.
- Banco de pruebas propio en `nucleos/nds/banco` y una prueba de navegador.
- F-Zero GX: registro de «Medir el dibujo» del usuario (v0.156.0). Mandar una imagen de 960 x 720 desde un hilo dentro de otro cuesta 0,17 ms, lo mismo que directa a la página (0,17), y sacarla como VideoFrame, 1,70 en lugar de 0,25. El envío se queda como está; los 2 ms que da el juego no salen de la forma de mandarla y quedan sin explicar.

## 0.156.0 (26/12/2026)

PlayStation 2 con menos trabajo propio en el hilo de dibujo, pensado para Gran Turismo 4 y Los Simpson: Hit & Run, y «Medir el dibujo» mide lo que cuesta pasar la imagen de un hilo a otro, que es lo que falta por saber de F-Zero GX. Punto 6 del orden que fijó el usuario el 26/12.

- Vértices que no dibujan. Los juegos mandan con XYZF3 o XYZ3 los vértices de lo que descartan por quedar fuera de la pantalla: entran en la cola de la GS y no pintan nada. En un campo de Gran Turismo 4 son unos 30.000 de 66.000 y en uno de Los Simpson, unos 54.000 de 100.000, casi todos en tandas largas (objetos enteros). La app los recorría uno a uno y, cuando llegaban justo después de un cambio de estado, por el camino lento. Ahora, con tres seguidos, siguen por el bucle rápido aunque el estado esté por poner (el primero que dibuja sale y lo pone), y de una tanda de seis o más solo se miran los tres últimos y lo último escrito en cada registro: el resto se salta (`PuchiTriangulos`, `PuchiSinDibujo`, `ps2_ajuste` 109: 1, el bucle; 2, los saltos). En esos guardados se saltan unos 36.000 vértices por campo en Gran Turismo 4 y unos 56.000 en Los Simpson (`verticesSaltados` en «Rendimiento», `ps2_dibujado` 73).
- Dibujos que esperan a una copia de la imagen (`EsperarCopia` en `PuchiGl.cpp`): la caja de cada dibujo y los cuadros de sus triángulos, con SIMD, y si la caja no toca la de ninguno de los que esperan, no se mira triángulo a triángulo (`ps2_ajuste` 110).
- Texturas tocadas por una subida (`CGsTextureCache::InvalidateRange`): las 512 se miran de cuatro en cuatro. Gran Turismo 4 sube unas 350 veces por campo.
- Los datos de las últimas texturas, sin pasar por la tabla en cada cambio de textura (`DatosDe` en `PuchiGl.cpp`).
- Medido en instrucciones del hilo de dibujo por fotograma, repitiendo una captura hecha aquí de cada guardado (valgrind, sin procesador de la consola, con el motor de Chrome en x86): Gran Turismo 4, de 51,6 millones a entre 48,6 y 49,7 según la variante (del 4 al 6 % menos); Los Simpson, de 54,3 a entre 46,9 y 48,3 (del 11 al 14 % menos). Una captura repetida rehace el trabajo de las texturas en cada vuelta, así que en el juego el porcentaje será algo mayor. No está medido en el iPhone.
- Comprobado: una versión temporal del núcleo hacía cada salto de las dos maneras (saltando y recorriendo los vértices uno a uno) y comparaba la cola, la cuenta y los registros: 826.000 saltos iguales y ninguno distinto en 19 guardados de cinco juegos. La imagen es idéntica, punto por punto, a la del núcleo publicado en las 19 capturas del usuario y en las dos capturas propias, y con la mejora y sin ella en los guardados de Gran Turismo 4, Los Simpson, Jak and Daxter, Need for Speed y Burnout 3.
- Disco de prueba propio `prueba-ps2-descartados.iso`: seis franjas verdes sobre el cuadrado rojo, cada una detrás de una tanda larga de vértices rojos que no dibujan y con parte de sus propios vértices dentro de ella, tres en tira (tandas de 10, 11 y 12) y tres con triángulos sueltos (9, 13 y 17). Sale verde con el núcleo publicado y con el nuevo, que además se salta vértices.
- Lo aprendido al medir. Los tiempos de esta máquina varían hasta un 30 % de una vez a otra con el mismo trabajo: no sirven para una mejora de pocos puntos. Alternar la mejora dentro del mismo proceso tampoco, porque la escena cambia más de un campo a otro. Contar instrucciones con el juego entero engaña: el traductor del EE reparte su trabajo según el reloj y la cuenta cambia de una vez a otra. Lo que sí vale es contar instrucciones repitiendo una captura de fotograma (`ps2_capturar` desde un guardado y `ps2_reproducir`), que no lleva procesador. Con eso salieron dos encarecimientos de la primera versión, ya quitados: mirar hacia delante en cada vértice suelto y comprobar el salto en cada escritura.
- «Medir el dibujo» (Ajustes, Acerca de) mide ahora el paso de la imagen de un hilo a otro (`src/lib/pruebaEnvio.ts`, `pruebaEnvio.worker.ts`). En F-Zero GX con el dibujo en otro hilo, sacar la imagen del lienzo tarda unos 0,3 ms y mandarla al hilo del motor, unos 2; en PlayStation 2, donde la manda el propio hilo del motor a la página, unos 0,5. Aquí no se puede saber por qué. Un hilo que dibuja y espera a la tarjeta gráfica como los núcleos manda la imagen de cuatro formas (sin imagen, la imagen a quien lo creó, como VideoFrame y directa a la página por un puerto), a 640 x 480 y a 960 x 720, creado dentro de otro hilo, como el de dibujo de la GameCube, y creado por la página, que además pinta cada imagen. Al registro, en `envios` de «Prueba de dibujo»: por forma y ancho, ms en sacar la imagen, en mandarla, en llegar y en pintarla.
- Pruebas: ocho unitarias de la medida del envío, con un hilo de mentira (`pruebaEnvio.test.ts`), la de navegador de «Medir el dibujo» ampliada y la del disco nuevo.
- Núcleos de PlayStation 2 recompilados (`play.*` y `play2h.*`).

## 0.155.0 (26/12/2026)

Jak and Daxter en PlayStation 2 (el menú de pausa cortado y la hierba en blanco), con las dos capturas del usuario del 26/12, y lo que sale de sus cinco registros de la v0.154.0: Beyond Good & Evil con el ahorro por calor, la espera de Burnout 3 y el arranque de Mario Golf.

- Menú de pausa de Jak and Daxter («la imagen del menú se ve cortada»). El marco del menú se dibuja en dos mitades con prueba de alfa, AFAIL de solo color (FB_ONLY), la profundidad puesta y mezcla con el alfa de la textura; las letras van después y más lejos. En la consola, los puntos que fallan la prueba pintan el color y no tocan la profundidad. WebGL no puede escribir el color sin la profundidad en un mismo dibujo, y la parte transparente del marco tapaba las letras por los dos lados. Ahora, los puntos que fallan la prueba con alfa 0, si la mezcla los deja como estaban, se descartan en el sombreador, sin pasadas de más (`puchiFalloNulo`, `ps2_ajuste` 107). Lo que falla con otro alfa sigue como antes: hacerlo exacto son dos pasadas, que se dejaron fuera en la v0.149.0 por lo que cuestan.
- Hierba de Jak and Daxter («la hierba se ve rara, parpadea un momento»). El juego solo sube a la memoria de la GS los niveles de detalle de cada textura que va a usar: para la hierba lejana, los pequeños, y en el sitio de la textura entera queda lo de otra. Desde la v0.145.0 la app hacía los niveles reduciendo la textura entera, y la hierba salía blanca hasta que el juego la subía. Ahora lee también los niveles del juego y, si no se parecen a los hechos aquí, usa los suyos (`ps2_ajuste` 100, bit 8; `fiel` en `PuchiTexturas::Textura`). Para no leerlos en cada dibujo, cada página de la memoria de la GS lleva un sello que sube cuando se escribe en ella (`CGsTextureCache::PuchiSellos`). No venía de las últimas noches: los núcleos de la v0.137.0 y la v0.142.0 dan el mismo defecto con su captura.
- Con las 19 capturas de PlayStation 2 del usuario, del núcleo publicado al nuevo: idénticas seis; en Gran Turismo 4, de 7 a 16 puntos; en Burnout 3, Need for Speed y la captura antigua de Jak cambian la vegetación y los detalles lejanos, que ahora salen con los niveles del juego; en Los Simpson, puntos sueltos. Las dos capturas del 26/12 salen bien: el menú con sus tres líneas enteras y la hierba verde desde la primera imagen.
- Beyond Good & Evil (GameCube) iba peor con el ahorro por calor: de 56,5 a 54 o 56 imágenes por segundo, con el sonido estirado. Ese juego no borra la pantalla entre una imagen y la siguiente, Dolphin no puede dejar de dibujar ninguna (`ahorroNo` en su registro) y el ahorro solo juntaba el trabajo de dos campos cada 33 ms. Ahora el núcleo dice si el ahorro le quita trabajo (`ahorroSirve`): si a las dos tomas sigue dibujando casi todas las imágenes, el ahorro por calor se quita y no se vuelve a probar en diez minutos, y cada vez el doble (`ModoFresco.sinEfecto`). «Ahorro por el calor del iPhone» en el registro lleva `sinEfecto`. Si lo pide el usuario con «Siempre», se respeta.
- Burnout 3 (PlayStation 2): el procesador iba ocupado el 99 % del tiempo, con el 90 % de los bloques en un bucle de seis bloques que espera al final del envío de la lista de dibujo (de 1F24D0 a 1F2508, con una llamada por puntero). Detector nuevo de esperas que no cambian nada (`nucleos/ps2/ee/EeEspera.h`, `ps2_ajuste` 108): al empezar cada porción, si el procesador está donde estaba en otra con los mismos registros, se ejecuta una vuelta en una copia; si vuelve igual sin escribir nada y sin leer más que la memoria del juego, la porción se da por pasada. Con sus cuatro guardados: de 5,8 a 1,0 millones de instrucciones por campo, el procesador ocupado del 99 al 19 % y la misma imagen. En tiempo es poco: con el motor de Safari en Linux, de 9,4 a 8,9 ms por campo (un 5 %), porque ese bucle era muy barato; lo que pesa en Burnout 3 son los programas de la VU1 (unos 940 por campo). En Los Simpson reconoce otra espera pequeña; en Gran Turismo 4, Jak and Daxter y Need for Speed, ninguna, con la misma imagen en todos. `esperasPuras` y `esperaPuraDir` en «Rendimiento». Va con el ajuste «Saltar las esperas del EE».
- Mario Golf: sin cambios. Su registro es de la primera vez que se abre tras varias versiones: el código traducido guardado ya no vale y se traduce todo otra vez (el ejecutable dos veces, porque las funciones que el juego cambia se aprenden de nuevo con cada versión del traductor), con unos 4 segundos a media velocidad. Falta el registro de una segunda apertura para ver si acierta en lo guardado.
- Discos de prueba propios: `prueba-ps2-alfa-nula.iso` y `prueba-ps2-niveles-juego.iso` (sin cada arreglo, el centro sale rojo) y `prueba-ps2-espera-pura.iso` (una rutina del retrazado sube una cuenta y el programa espera mirándola con un bucle como el de Burnout 3). `prueba-ps2-niveles.iso` sube ahora sus niveles, como haría un juego. En `scripts/reproducir_fotograma.mjs`, `--sin-niveles-juego` y `--sin-fallo-nulo`.
- Las 79 pruebas de navegador de PlayStation 2 pasan con los dos núcleos nuevos. Nada de esto está probado en el iPhone.

## 0.154.0 (26/12/2026)

«Mejorar imagen» en Nintendo 64, elegido por el usuario el 26/12: los bordes suaves y el FSR de PlayStation 2 y GameCube, por juego y apagado por defecto.

- Puente (`nucleos/puente.c`, `-DPF_MEJORA`, solo en el núcleo de Nintendo 64): GLideN64 dibuja su imagen terminada en el lienzo y no sabe dibujarla en otro sitio, así que al acabar se copia a una textura (`puchi_mejora_del_lienzo`, nuevo en `nucleos/mejora/mejora.js`) y los filtros la devuelven al lienzo, que con FSR mide lo que la imagen en la pantalla. `pf_mejora(modo, ancho, alto)` lo pide con el juego en marcha y `pf_mejora_dato` dice cómo se ha hecho la última imagen.
- Capa de lotes (`nucleos/n64/PuchiGlN64`): `puchi_gl_tras_mejora` apunta cómo dejan el contexto las pasadas, que no pasan por ella. Sin los lotes no hay mejora. Al cambiar de modo, la imagen siguiente se dibuja aunque sea la misma (`puchi_gl_olvidar`).
- Red de seguridad: la primera copia del lienzo se comprueba. Si el navegador no la admite, esa imagen no se enseña, el juego sigue sin mejora y la app dice cómo se está dibujando de verdad.
- App: Nintendo 64 entra en `CON_MEJORA` (`src/lib/mejora.ts`). `Nucleo.opcion`, `medidaBase` e `imagenReal` (`src/emulador/nucleo.ts`). El aviso al seguir jugando dice la resolución y la mejora que hay de verdad. La miniatura de un estado de Nintendo 64, a 640 x 480 si el lienzo mide más.
- Núcleo `n64` recompilado. Sin la mejora, la imagen es idéntica a la de la v0.153.0, punto por punto, con `prueba-escena.z64` y `prueba-escena-30.z64`: a x1, x2 y x3, con el dibujo rápido, con lotes y sin ellos, y al quitar la mejora en marcha. Con ella, la imagen sale bien también tras cargar estados y tras reiniciar.

Pruebas: prueba de navegador nueva («Nintendo 64: «Mejorar imagen»…»: FSR 900, FSR 720, bordes, quitarla, girar el iPhone y guardar y cargar un estado con ella puesta). Sin medir en el iPhone: no se sabe aún lo que cuesta allí ni si Safari admite la copia del lienzo, que es un camino que PlayStation 2 y GameCube no usan.

## 0.153.0 (26/12/2026)

Estadísticas, pedido por el usuario el 26/12: que la carátula de un juego quitado se quede, un diario de juegos terminados y abandonados con nota de 0 a 10, y una lista de los juegos a los que juega de verdad, que marca él. Sus decisiones: nota de cuarto en cuarto de punto; lo que se abre queda en «Probando» y «Jugando» lo marca él; «Seguir jugando» enseña solo los marcados.

- Estado nuevo «probando» (`EstadoJuego`): es lo que queda al abrir un juego (`alAbrir`, `estadoDe`). «jugando» es solo lo que marca el usuario (`marcarJugando`). Al actualizar, los juegos que estaban en «jugando» pasan a «probando».
- Diario (`EntradaDiario`, almacén `diario`, IndexedDB versión 6): una entrada por juego terminado o abandonado, con su nombre, su consola, la fecha y la nota. Se conserva al quitar el juego. El estado y la entrada se cambian en una sola transacción (`modificarConDiario`, `src/lib/diario.ts`). Al pasar a la versión 6, los terminados y abandonados entran en el diario con su fecha (`pasarAlDiario`). Un juego que vuelve a la biblioteca y está en el diario vuelve como terminado o abandonado (`guardarJuego`).
- Nota de 0 a 10, de 0,25 en 0,25 (`src/lib/notaJuego.ts`), con deslizador y botones de un cuarto de punto (`HojaNota`), desde el diario y desde las opciones del juego.
- Estadísticas en dos vistas: «Tiempo jugado», la de siempre, y «Mis juegos» (`src/componentes/Diario.tsx`): «Jugando ahora» con un interruptor por juego, el diario y la colección por estado.
- «Seguir jugando» del inicio (`seguirJugando`): solo los marcados; sin ninguno marcado, los últimos abiertos, como antes.
- Quitar un juego de la biblioteca ya no borra su carátula (`quitarDeLaBiblioteca`): es la que enseñan las estadísticas y el diario.
- Copia de partidas, formato 6: lleva el diario. En las copias anteriores, «jugando» se lee como «probando» y lo terminado o abandonado entra en el diario. «Deshacer» al recuperar una copia devuelve también el estado y el diario de antes.

Pruebas: `src/lib/diario.test.ts` (17 casos: la nota, el estado con el diario, el juego quitado, el paso desde la base de datos 5 y las copias) y una prueba de navegador nueva con todo el recorrido. Sin cambios en los núcleos.

## 0.152.1 (26/12/2026)

Revisión independiente, de solo lectura, de los cuatro cambios de PlayStation 2 de la v0.152.0 (tandas seguidas, paleta por su sitio, pista de páginas dibujadas y marcas por página). Ningún fallo seguro. Cinco correcciones de prudencia, ninguna vista en los guardados ni en las capturas del usuario:

- Lo que cambia la memoria de la GS o lo dibujado sin pasar por `DoRenderPass` sube ahora `m_puchiCambios`: los puntos escritos en la memoria (`PuchiPunto`) y las tres operaciones hechas de una vez en la tarjeta gráfica (`PuchiHacerBaraja`, `PuchiHacerCurva` y `PuchiHacerPaso`). Con el búfer de vértices vacío y la misma paleta pedida antes y después en tandas seguidas, la paleta se quedaba sin lo nuevo. El hueco ya existía dentro de una tanda; la v0.152.0 lo ensanchaba a tandas seguidas.
- `g_puchiLlamadasBuzon` es ahora una cuenta por hilo (`thread_local`): lo que importa es lo que ha pasado en el hilo de la GS, y otro buzón en otro hilo podía, en teoría, pisar la cuenta.
- Una imagen cuyo espacio pasa del final de la memoria: a quien la coge por los dos lados, `PuchiPaginasDibujadas` le da el tramo entero, con páginas de fuera de la zona pedida. `PuchiQuizaPon` apunta también la última página de esa imagen, que esa zona contiene siempre, para que la pista de páginas no se salte lo que antes se miraba.
- Puntos escritos en la memoria de una página que ya estaba dibujada: sus texturas se vuelven a leer (`InvalidateRange`). Venía de la v0.146.0.

Sin hacer, anotado en `nucleos/README.md`: `m_puchiMarcas` se compara ahora por orden y daría la vuelta tras unas 70 horas seguidas con el mismo juego abierto.

Las cuentas del ahorro (`tandasJuntas`, `paletasSitio`, `sinMirar`, `sinBuscar`) y las órdenes a WebGL son las mismas que en la v0.152.0 en los guardados de Jak and Daxter y Gran Turismo 4. Imagen idéntica a la v0.152.0 y a la v0.151.0 en las 13 capturas (96 zonas) y en 7 guardados.

Núcleos cambiados: `play` y `play2h`.

## 0.152.0 (26/12/2026)

Noche del 25 al 26 de diciembre, con los registros del usuario de la v0.151.0 (F-Zero GX y Jak and Daxter): menos trabajo en el hilo de dibujo de PlayStation 2 (paletas y búsquedas entre lo dibujado), y la entrega de la imagen medida en cuatro pasos.

- PlayStation 2, paletas (`ps2_ajuste` 106). En Jak and Daxter llegan unas 7.000 cargas de paleta por campo: 4.060 las saltaba ya la memoria de la v0.147.0, unas 1.590 se repetían porque la cuenta de cambios subía al empezar cada tanda de registros, y 1.330 eran cambios de verdad, que iban todos por el camino lento (pasar la paleta a lineal, sumarla, buscarla en el mapa y compararla). Ahora la cuenta no sube entre dos tandas que llegan seguidas por el buzón (`g_puchiLlamadasBuzon`), y una paleta que cambia se busca primero por su sitio en una tabla de 256 entradas (`m_puchiSitiosPaleta`: la clave es una pista y deciden las entradas de `m_pCLUT`, comparadas con SIMD). En el guardado de Jak, el 98 % de los cambios se reconoce por su sitio; en Los Simpson, casi todos, y en Gran Turismo 4, cerca de la mitad de los que iban por el camino lento. En el banco de pruebas, el hilo de dibujo de Jak hace alrededor de un 10 % menos de trabajo propio, con las mismas órdenes a WebGL. Es una cuenta hecha aquí con un perfil, no tiempo medido en el iPhone. Imagen idéntica a la v0.151.0 en las 13 capturas y en 7 guardados (Jak, Gran Turismo 4, Los Simpson, Need for Speed y Burnout 3).
- PlayStation 2, lo dibujado (`ps2_ajuste` 106, bits 2 y 3). En Gran Turismo 4, cada carga de paleta (unas 1.270 por campo) y cada subida de textura recorrían todas las imágenes para ver si la zona estaba dibujada, y ocho de cada diez texturas se volvían a buscar entre lo dibujado en cada uso, porque el juego dibuja en páginas nuevas en cada imagen. Ahora una pista por página de la memoria (`m_puchiQuiza`: las que alguna imagen puede tener dibujadas) evita el recorrido cuando no hay nada (unas 1.200 veces por campo en Gran Turismo 4, 1.900 en Jak and Daxter y 800 en Los Simpson), los tramos de una subida se calculan una vez y no por cada imagen, y cada marca de algo recién dibujado lleva su página (`m_puchiMarcaPagina`), de modo que una textura solo se vuelve a buscar si la marca es de sus páginas. En el banco de pruebas, el hilo de dibujo de Gran Turismo 4 hace alrededor de un 18 % menos de trabajo propio (de 5,95 a 4,88 en las unidades del perfil). Imagen idéntica a la v0.151.0 en las 13 capturas y en los 7 guardados. `sinMirar` y `sinBuscar` en «Rendimiento».
- Un hueco cerrado de la v0.146.0: una textura que compartía página con algo dibujado, pero no en sus bloques, quedaba apuntada como libre, y si después se dibujaba en sus bloques sin estrenar página no se volvía a mirar. Ahora los bloques nuevos también marcan. No se ha visto en ningún juego.
- De paso, otro hueco cerrado: una carga de paleta que se saltaba la memoria de la v0.147.0 no la anulaba, y `PalCache_Flush` tampoco. No se ha visto en ningún juego.
- `msGl` en «Rendimiento» de PlayStation 2: lo que tarda cada lote en dar sus órdenes a WebGL. En el banco, con WebGL de mentira, el hilo de dibujo de Jak tarda 1,6 ms por campo; en el iPhone, `msGs` da de 4,9 a 6,1. Con esa cifra se sabe si la diferencia está en WebGL o en preparar los dibujos. `tandasJuntas` y `paletasSitio`, las cuentas de lo nuevo.
- La entrega, en cuatro pasos. En el registro del usuario, llevarse la imagen cuesta 6,45 ms en F-Zero GX y 2,74 en Jak and Daxter, pero las dos cifras no medían lo mismo: la de GameCube llevaba dentro el envío de la imagen al motor. Además, `finish` no espera en Safari (volvía en 0,01 ms). Ahora la tarjeta se espera con una lectura de un punto, y `entregaPartes` da «órdenes/tarjeta/imagen/envío» con el dibujo de GameCube en otro hilo; en el resto, las tres primeras y `enviarMs`, lo que tarda en mandarse cada imagen a la página. Con el registro de una carrera se sabrá si lo que pesa es lo que tarda la tarjeta en dibujar o cómo se saca la imagen.
- Leído en el código de Safari y descartado: que el alfa del lienzo de GameCube encarezca la copia (se envuelve igual con y sin `premultipliedAlpha`) y que a las texturas de los packs les falten niveles (los llevan todos).
- PlayStation 2, procesador: el coste fijo por programa de geometría es pequeño en Jak (un 2,3 % del hilo del procesador en el banco) y el hilo de dibujo solo se duerme de 9 a 15 veces por campo. Nada que recortar ahí.
- Burnout 3, sin hacer: en carrera dibuja una paleta con la tarjeta gráfica y la usa en el mismo campo (los brillos), y la app tiene que leerla de vuelta, una lectura que para el hilo de dibujo hasta 2,9 ms por campo en los momentos más cargados del registro del usuario. Quitarla pide hacer la paleta en la propia tarjeta, una pieza nueva. Es tiempo de espera, no de trabajo: daría margen de velocidad, no menos calor.
- Núcleos cambiados: `play`, `play2h`, `dolphin` y `dolphin2h`.

## 0.151.0 (26/12/2026)

Revisión independiente de lo publicado de la v0.140.0 a la v0.150.0 en PlayStation 2 y GameCube, y la entrega de la imagen medida por partes. Dos revisiones de solo lectura (el dibujo de PlayStation 2 y el parche de GameCube con «Mejorar imagen»): ocho fallos corregidos, todos encontrados leyendo el código y ninguno visto en los guardados ni en las capturas del usuario.

- Entrega por partes (`entregaPartes` en «Rendimiento»). En F-Zero GX, llevarse la imagen tarda de 7 a 8 ms por campo (`msEntrega`) y es lo que más pesa sin explicación. Una imagen de cada 32, la app espera primero a que el proceso de la tarjeta gráfica haya dado las órdenes pendientes (`getError`), después a que la tarjeta haya dibujado (`finish`) y por último se lleva la imagen: tres cifras, «órdenes/tarjeta/imagen», en ms por imagen medida. Con el dibujo de GameCube en otro hilo se mide dentro de Dolphin (`gc_medida` 79 a 83); en el resto (PlayStation 2 con uno y dos hilos, GameCube con uno, Nintendo 64, PlayStation en alta resolución, Dreamcast, PSP y 3DS), en el motor (`Motor.llevarse`). `erroresGl` cuenta los errores de WebGL que hubiera pendientes. El motor solo pide el contexto en un lienzo del que ya ha salido una imagen, para no crearlo antes que el núcleo.
- GameCube, tras «Mejorar imagen» por el camino directo (v0.142.0): mejora.js pone la imagen del juego como textura de capas en la unidad 0 y la quita, y la cuenta de `PuchiCola.cpp` solo apuntaba la textura normal. Un dibujo justo después de enseñar la imagen, con la misma textura que el último, no la volvía a poner y leía una vacía. `MejoraPasar` lo apunta.
- GameCube, dibujos que van a una imagen aparte (v0.141.0): `Cabe` miraba el descarte de caras donde quería mirar la mezcla (un dibujo que mezcla con el alfa de la imagen podía ir a la pequeña, que no lo tiene), y no excluía los sombreadores que usan la posición en la pantalla, la niebla por columnas y zfreeze (`g_posicion_en_pantalla`, que pone el gestor de vértices antes de cada dibujo).
- GameCube, registros XF repetidos (v0.144.0): los índices de las matrices (0x1018 y 0x1019) tienen otra copia, que también cambia el registro CP 0x30 o 0x40; si esa no coincide, escribirlos sí cambia algo y ya no se saltan (`XFIgual`).
- PlayStation 2, tiras (v0.150.0): al repetir menos de tres tiras, la copia de la imagen apuntada para el dibujo que llega se aparta y se devuelve después (`SoltarTiras`); y la vuelta de una tira que lee fuera de la imagen pequeña no va por el atlas, donde leería la celda de al lado (`LeeTira`, `fueraX`).
- PlayStation 2, sombras contadas en el alfa (v0.150.0): las caras que suman cero también escriben la profundidad si el dibujo la escribe.
- PlayStation 2, subidas juntas (v0.141.0): una imagen con un formato que no se sabe pasar se crea a ceros, como antes de esa versión, y no con lo que hubiera en la memoria de paso.
- Disco de prueba propio `prueba-ps2-tira-suelta.iso`: una sola tira y detrás un dibujo con prueba de alfa de destino, que tiene que ver lo que ha pintado la tira. Sale bien también con el núcleo anterior: las tiras se sueltan antes de apuntar la copia, así que el primer fallo de PlayStation 2 no se ha podido reproducir y su arreglo queda como prevención.
- Sin hacer, de la revisión de GameCube: una copia «aparte» puede leer la imagen grande con coordenadas de la pequeña si la cola se vacía entre preparar la copia y dibujarla, que solo pasaría al crear un muestreador nuevo después de vaciarse su caché. Y de la de PlayStation 2, la cuenta de sombras no comprueba que el alfa de partida esté entre 0x40 y 0x7F.
- Comprobado: en PlayStation 2, las trece capturas y siete guardados (Jak and Daxter, Gran Turismo 4, Los Simpson, Need for Speed y Burnout 3) dan la misma imagen que la v0.150.0. En GameCube, seis guardados de F-Zero GX, Mario Golf, Mario Power Tennis, Eternal Darkness y Burnout dan la misma imagen que la v0.150.0, con los mismos dibujos aparte; en Beyond Good & Evil, alguna imagen de seis cambia 0,01 de media de una pasada a otra, igual que el núcleo publicado contra sí mismo.

## 0.150.0 (26/12/2026)

Jak and Daxter en PlayStation 2: las sombras del barco y la mitad de cambios de imagen por pantalla. Con la captura y el registro del usuario del 25/12 («cuando sale Jak en el barco, se ven mal las sombras»; de 52 a 61 cambios de imagen por pantalla en toda la partida).

- Sombras. El juego deja el alfa de la imagen a 0x60, dibuja el volumen de cada sombra solo en el alfa, con la propia imagen por textura (las caras de delante multiplican por 0x82, que suma uno; las de detrás por 0x7F, que lo resta), y al final oscurece lo que no ha quedado en 0x60. Todas las caras van en un solo dibujo, y la app leía una copia de la imagen hecha antes: las de detrás no veían lo sumado por las de delante y dejaban 0x5F, una cuña oscura donde no había sombra. Ahora ese dibujo se hace sumando y restando uno con la mezcla de la tarjeta gráfica, sin leer nada (`PuchiEsCuenta`, `PuchiHacerCuenta`, `ps2_ajuste` 104). Además, una copia de la imagen menos por pantalla.
- Tiras. El juego suaviza la imagen entera en 16 tiras de 32 puntos: copia cada una con filtro a una imagen pequeña y la pinta mezclada encima de la principal. Eran 32 cambios de imagen por pantalla, y en cada vuelta a la principal la tarjeta gráfica del iPhone la guarda entera y la vuelve a leer. Ahora las copias y las vueltas esperan y salen en cuatro pasadas: todas las copias, cada una a su celda de una imagen ancha; de cada vuelta, la columna que lee la copia siguiente; de cada copia, la columna que la leía; y el resto de las vueltas (`PuchiGl::Tira`, `PuchiPistaTira`, `ps2_ajuste` 105). En la captura del barco, de 57,3 a 29,7 cambios por pantalla; en otra de la misma zona, de 48,2 a 20,5.
- Cada punto lo pinta el mismo dibujo, con los mismos vértices y leyendo lo mismo que antes. Imagen idéntica con las tiras y sin ellas en los tres guardados de Jak and Daxter, en sus cuatro capturas y a x1, x1,5 y x2; a x1,25, un punto de 229.000 cambia un nivel de 255 (la vuelta lee su celda con la coordenada corrida, y esa suma redondea distinto en el último bit).
- Con menos de tres tiras seguidas, cada dibujo va por donde iba. Las nueve capturas de los demás juegos (Need for Speed: Most Wanted, Burnout 3, Tales of the Abyss y otros) dan la misma imagen y las mismas órdenes.
- Discos de prueba propios: `prueba-ps2-sombras.iso` (con el núcleo anterior, el centro sale rojo) y `prueba-ps2-tiras.iso` (una zona con las tiras seguidas y otra de una en una, que tienen que salir iguales).
- En «Rendimiento», `cuentasAlfa` y `tiras`. En `scripts/reproducir_fotograma.mjs`, `--sin-cuenta` y `--sin-tiras`, y las pasadas, las copias, las cuentas y las tiras de cada vuelta.
- Es cuenta de cambios de imagen hecha aquí, no tiempo ni consumo medidos en el iPhone.

## 0.149.0 (25/12/2026)

«Medir el dibujo» dice qué parte de cada dibujo cuesta en el iPhone. Sin cambios en los núcleos ni en los juegos.

- En Ajustes, Acerca de, la prueba mide además 800 dibujos que cambian una sola cosa entre uno y el siguiente: nada, los parámetros en bloque (uno o dos bloques), los parámetros sueltos (pocos o muchos), la textura, el programa, la mezcla o los datos que se suben. Es para decidir cómo mandar los dibujos de GameCube y PlayStation 2, que en el ordenador de pruebas no se puede medir. Tarda unos veinticinco segundos.
- «Prueba de dibujo» en el registro lleva `ordenes`, con lo que se tarda en mandar, en entregar y en total de cada una.
- Probado y dejado fuera: en PlayStation 2, los puntos que no pasan la prueba de alfa y pintan sin escribir la profundidad (los bordes del pelo y de las hojas), en dos pasadas. Es lo que hace la consola y un disco propio lo confirma, pero en cinco capturas de Jak and Daxter, Tales of the Abyss y Burnout 3 la diferencia casi no se ve, y sube las órdenes de dibujo entre un 2 y un 26 %.

## 0.148.0 (25/12/2026)

Jak and Daxter (PlayStation 2): las letras de los menús, que no se veían, y menos trabajo del procesador. Con la captura del menú que mandó el usuario. Sin probar en el iPhone.

- Las opciones del menú no se veían, y no era por las transparencias. Al arrancar, el juego copia sus letras de un sitio a otro dentro de la memoria gráfica, cambiándolas de formato, y Play! no hacía esas copias. Ahora se hacen todas, para cualquier juego y cualquier formato. Un disco de prueba propio con seis copias distintas, que con la v0.147.0 falla en todas y ahora sale bien. Con unas letras de prueba puestas en la captura del usuario, aparecen las cuatro opciones.
- Los guardados rápidos de antes llevan la memoria sin letras. Si el juego ha arrancado desde el principio en esa sesión, al cargar uno se reponen, y al volver a guardar ya quedan dentro.
- Los programas cortos de la VU0, que hacía Play!, van en el traductor propio, sobre los registros del procesador principal y sin copiarlos. En un guardado de Jak and Daxter son 15.467 por campo, y el procesador tarda un 17 % menos (de 18,4 a 15,2 ms por campo en el ordenador de pruebas); en el otro, con mucha más geometría, casi igual. Los demás juegos medidos apenas los usan.
- Todos los programas de la VU1 de Jak and Daxter van ya en el traductor propio (faltaba la instrucción FSAND; antes, 173 por campo los hacía Play!).
- Buscar cada textura cuesta la mitad en Need for Speed: Most Wanted (de 1,3 a 0,6 ms por campo, medido en el ordenador de pruebas) y un 30 % menos en Gran Turismo 4.
- Imagen idéntica a la de la v0.147.0 en las nueve capturas de juegos del usuario (72 zonas) y en los guardados de Jak and Daxter, Los Simpson, Gran Turismo 4, Need for Speed y Burnout 3. Los programas de la VU0, comparados con Play! con 6.600 al azar.
- «Rendimiento» lleva `vu0Propios`.

## 0.147.0 (25/12/2026)

Jak and Daxter (PlayStation 2), con los guardados y el registro del usuario: menos de la mitad de órdenes de dibujo, sin esperas a la tarjeta gráfica y con los sombreadores preparados al abrir. Lo que se ha hecho vale para todos los juegos. Sin probar en el iPhone.

- El mar dejaba de esperar a la tarjeta gráfica tres veces por imagen (en el registro del usuario, 6,9 ms de los 13,2 que tardaba el dibujo por campo). El juego dibuja en una sola página de memoria todos los niveles de una textura, y la app solo sabía copiar dentro de la tarjeta gráfica las texturas que empiezan al principio de una página. Ahora, también las que empiezan a la mitad, si caben en ella.
- Montones: los dibujos opacos con la misma textura y el mismo estado se juntan aunque no vayan seguidos. Entre objetos opacos manda el más cercano, así que el orden da igual, salvo entre los que están a la misma distancia: los planos de frente no esperan, y un dibujo que repite triángulos de otro empieza montón nuevo, detrás. De 9.666 órdenes por campo a 2.527 en un guardado y de 5.935 a 2.199 en el otro. En Gran Turismo 4, Need for Speed, Burnout 3 y Los Simpson casi no cambia: ya se juntaban por otros caminos.
- Los sombreadores que ha usado cada juego se guardan y se piden todos al abrirlo la vez siguiente, como en Nintendo 64, GameCube y 3DS (tres segundos como mucho; el resto, mientras se juega). En el registro del usuario hubo dos parones, de 1,6 y 3,6 segundos, al estrenar 27 y 54.
- Las paletas que el juego vuelve a pedir sin que nada haya cambiado no se cargan otra vez: en Jak son dos de cada tres, unas 1.700 por imagen.
- Imagen idéntica a la de la v0.146.0 en las nueve capturas de juegos del usuario (72 zonas) y en los guardados de Gran Turismo 4, Los Simpson, Burnout 3 y Need for Speed. En Jak and Daxter, hasta 38 puntos distintos por imagen, donde dos piezas están a la misma distancia.
- Dos discos de prueba propios. El de los montones da la misma imagen que hacer los dibujos de uno en uno, y con un núcleo estropeado a propósito falla; el de las texturas a mitad de página leía cuatro veces de la tarjeta gráfica con la v0.146.0 y ahora ninguna. «Rendimiento» lleva `glMontones`, `sombUsados`, `sombPedidos`, `sombPrevios`, `sombSinAcabar`, `msSombAbrir` y `sombPendientes`.
- Probado y descartado: ordenar los montones por sombreador (un 4 % menos de órdenes, pero cambiaba puntos en Need for Speed) y juntar cada capa con cualquiera de su nivel (ninguna ganancia).

## 0.146.0 (25/12/2026)

Menos trabajo al dibujar en PlayStation 2, sobre todo en Need for Speed: Most Wanted y Burnout 3. Sin probar en el iPhone.

- Need for Speed: Most Wanted, más de 60 de cada 100 órdenes de dibujo menos: de 10.549 a 3.693 por campo en una carrera guardada y de 7.427 a 2.828 en otra. El juego deja puesta la memoria de una de sus dos pantallas como profundidad, sin probarla ni escribirla, y la app dejaba de usar ahí sus atajos (juntar las capas de los objetos y preparar los triángulos de una vez). Ya solo cuenta como profundidad la que se usa de verdad.
- El nivel de detalle que pide el juego (la K de TEX1) va en los vértices, en el sitio de la niebla, y no en un parámetro del dibujo. Desde la v0.145.0, los juegos que dan uno distinto a cada objeto (Need for Speed) no podían juntar sus dibujos. El disco de prueba de los niveles lleva ahora también triángulos con sombreado, que van por otro camino: sin ellos, la prueba no veía un fallo que sí se veía en Burnout 3.
- Las pruebas de transparencia que no pueden quitar ningún punto, porque el alfa más bajo de la textura y de los vértices la pasa, ya no van en el sombreador ni cuentan como agujeros. Vale para todos los juegos. Sin esa prueba, la tarjeta gráfica del iPhone puede descartar lo que queda tapado antes de pintarlo.
- Burnout 3: Takedown deja de esperar a la tarjeta gráfica cuatro veces por imagen (en un registro del usuario con la v0.132.0, 6,1 ms de los 13,3 que tardaba el dibujo por campo). El juego guarda texturas y paletas en el hueco que queda a la derecha del brillo, y la app creía que estaban dibujadas, porque llevaba la cuenta por páginas de 64 x 32 puntos. Ahora la lleva también por bloques de 8 x 8, y solo lee lo que la memoria no tiene.
- Si el juego sube algo a ese hueco después de usarlo, lo dibujado al lado se salva antes. Quitando esa parte a propósito, la prueba nueva sale roja.
- Imagen idéntica a la de la v0.145.0 en las nueve capturas de juegos del usuario (72 zonas) y en ocho guardados de Gran Turismo 4, Los Simpson: Hit & Run y Burnout 3. En cuatro de Need for Speed cambia una de cada seis imágenes, 76 puntos como mucho, en una junta del techo del coche (piezas a la misma distancia, que al juntar las capas se pintan en otro orden; ya pasaba en la otra pantalla del juego).
- Dos discos de prueba propios, con sus pruebas de navegador. «Rendimiento» lleva `lecturasDeMas`, las lecturas que se ahorra.
- Medido y descartado: filtro anisótropo en PlayStation 2 y GameCube (apenas se nota y cuesta tarjeta gráfica) y no volver a sumar los trozos de textura que no cambian (Gran Turismo 4 los cambia de verdad en cada imagen).

## 0.145.0 (25/12/2026)

Mejor imagen en PlayStation 2 y GameCube sin más trabajo para el iPhone, sobre todo con FSR (petición del usuario). Sin probar en el iPhone.

- PlayStation 2, niveles de detalle: los juegos guardan cada textura en varios tamaños y dicen cuál usar según la distancia. Play! leía siempre la grande, y lo lejano salía hecho de motas que parpadean al moverse. Ahora se usa el nivel que pide el juego. Se nota en Burnout 3 (el ruido de la carretera iluminada desaparece) y en Need for Speed: Most Wanted (los árboles con sus ramas). Gran Turismo 4 y Los Simpson: Hit & Run casi no los usan. Los niveles se calculan al preparar la textura, y en esos juegos hay hasta un 1 % más de órdenes de dibujo.
- PlayStation 2, juegos que dibujan la mitad de las líneas en cada imagen (Gran Turismo 4): las impares van media línea más abajo, como en la tele. Antes la imagen entera vibraba media línea, 25 veces por segundo. Con cualquier modo de «Mejorar imagen» y sin él.
- FSR en PlayStation 2 y GameCube: las texturas con niveles se leen un poco más definidas, como recomienda AMD (el nivel de la imagen ya ampliada). También las de los packs en HD. En F-Zero GX y Mario Golf se nota en las rejillas y en la roca.
- FSR lee menos: las zonas sin detalle, entre un 32 y un 69 % de la imagen según el juego, se resuelven con cuatro lecturas menos por punto. El resultado es idéntico.
- PlayStation 2, código traducido: la dirección del estado de la consola va en una variable. En Gran Turismo 4, alrededor de un 2 % menos de instrucciones de ARM; el código traducido ocupa un 8 % menos.
- Sin FSR, la imagen de GameCube es idéntica en F-Zero GX, Mario Golf y Mario Power Tennis, y la de PlayStation 2 en las seis capturas de juegos sin niveles de detalle. La memoria de la consola es idéntica con el traductor y con Play!.
- Dos discos de prueba propios de PlayStation 2, uno para los niveles y otro para la media línea, con sus pruebas de navegador. «Rendimiento» lleva `conNiveles` y `mediasLineas`.

## 0.144.0 (25/12/2026)

GameCube con menos trabajo para el procesador y para preparar los dibujos, FSR a 720 líneas y los juegos de cada barra en Estadísticas (peticiones del usuario). Sin probar en el iPhone.

- GameCube, código traducido: en una carrera de F-Zero GX, un 20 % menos de instrucciones de ARM con el compilador final de Safari (de 25,6 a 20,6 millones por campo) y un 17 % contando todo, con la memoria de la consola idéntica. Vale para todos los juegos. Sale de:
  - La dirección de la RAM ya no va en el desplazamiento de cada acceso. En la app la RAM quedaba a 51 MB del principio, y a partir de 8 MB Safari comprueba el límite aparte en cada lectura y escritura.
  - La RAM empieza en un múltiplo de 32 MB: una dirección se mira y se coloca con dos máscaras, sin constantes de por medio.
  - La dirección del estado de la consola y las constantes de lo que casi nunca pasa salen de variables del módulo: con constantes, Safari repetía la suma en cada acceso.
  - Dar la vuelta a los bytes de un número cuesta tres instrucciones y no cinco.
  - Las operaciones por pares (`ps_*`, `psq_*`) hacen las dos mitades de una vez, con SIMD: una multiplicación y suma pasa de unas 24 instrucciones a 7.
- GameCube, hilo de dibujo: en la misma carrera, un 18 % menos de tiempo en el ordenador de pruebas, con un 20 % menos de dibujos (de 428 a 342 por imagen) y un 11 % menos de órdenes a la tarjeta gráfica. Los dibujos pequeños se unen con uno anterior del mismo estado si nada de lo de en medio los toca (`glJuntados` en «Rendimiento»), y lo que se repite de un dibujo a otro no se vuelve a calcular.
- La imagen es idéntica a la de la v0.143.0 en nueve guardados de seis juegos, con uno o con dos hilos. 2.700 programas al azar sin diferencias, cargados de operaciones por pares, y un disco de prueba propio para los dibujos unidos.
- «Mejorar imagen» tiene «FSR 720» (petición del usuario): escala a 960 x 720 en lugar de a 1,1 millones de puntos, un 37 % menos en el filtro y en las copias hasta la pantalla. La de siempre se llama ahora «FSR 900».
- Estadísticas (petición del usuario): al tocar una barra salen los juegos de ese día, mes u hora, con su carátula, su tiempo y sus partidas. La etiqueta del máximo ya no queda debajo de la primera barra.
- «Rendimiento» lleva la velocidad del procesador del iPhone (`ghz`), lo que hace por ciclo (`ancho`) y los millones de ciclos por segundo (`mCiclosSeg`): iOS baja la velocidad cuando le sobra, y entonces los milisegundos suben aunque el trabajo sea el mismo.

## 0.143.0 (25/12/2026)

Nintendo 64: traductor propio del procesador, apertura más rápida y mucha menos memoria (petición del usuario: «q podemos avanzar mas rendimiento? sino tiramos con n64»), con sus estados de Conker's Bad Fur Day y Star Wars Episode I: Racer. Sin probar en el iPhone.

- El código del juego se traduce a WebAssembly (`nucleos/n64/Traductor.cpp`), como en PlayStation y PlayStation 2, en lugar de ir instrucción a instrucción. Con el motor de Safari en Linux y sin contar la tarjeta gráfica, el trabajo por campo baja a la mitad en Conker (de 2,7 a 1,3 ms) y a algo más de un tercio en Racer (de 2,5 a 0,95). También los juegos que usan memoria virtual, como Conker, que casi todo lo ejecuta ahí.
- La consola queda igual que con el intérprete, campo a campo (registros y RAM): los siete estados del usuario, cargando estados a mitad, quitando y poniendo el traductor en marcha, y más de 100 programas propios al azar (cuentas, decimales, saltos, excepciones y memoria virtual con páginas que entran y salen).
- «Traducir el código del juego», por juego, en Pantalla (activado). Se quita y se pone sin volver a abrir el juego.
- Apertura: los sombreadores de la vez anterior se compilaban de uno en uno, esperando a cada uno, antes de la primera imagen (9,6 segundos en Conker en el iPhone del usuario). Ahora se piden por tandas sin esperar, 3 segundos como mucho, primero los que se usaron hace poco, y el resto mientras se juega sin parar el juego.
- Memoria: el núcleo reservaba 512 MB al arrancar para un modo que solo aprovechan los recompiladores nativos. Con el modo compacto, Conker pasa de 781 a 257 MB.
- Dos fallos del núcleo corregidos: al acabar una página de memoria virtual a mitad de un bloque se perdían los ciclos de ese trozo, y tras cargar un estado podía seguir con el código de antes.
- «Rendimiento» lleva lo del traductor (`trEntradas`, `trAMedias`, `trMs`, `trRegiones`, `trKb`…) y lo de los sombreadores (`sombLista`, `sombFaltaban`, `msSombAbrir`, `sombNuevos`…).

## 0.142.0 (25/12/2026)

FSR y bordes suaves con menos trabajo en PlayStation 2 y GameCube, tercera publicación del día, por el encargo del usuario para las 12:30 (FSR, resolución y consumo). Sin probar en el iPhone.

- «Con FSR», en horizontal, la imagen se escala a 1,1 millones de puntos y no a los 1,94 de toda la pantalla; lo que falta lo estira el iPhone. Entre el filtro y la pantalla cada imagen se escribe y se lee tres veces, así que lo que cuesta va con sus puntos: de 47 a 26 MB por imagen. Con imágenes de los juegos, ampliadas y al lado, no se distinguen. En vertical la imagen ya ocupa menos y se queda igual, y con el modo de la tele se escala entera.
- «Con FSR» y «Bordes suaves»: los filtros leen la imagen directamente de donde la ha dibujado la consola, sin copiarla antes. Una lectura y una escritura menos de la imagen entera en cada una (2,3 MB a x1, 5,2 a x1,5 y 9,2 a x2). Con los guardados de ocho juegos, la imagen es la misma salvo puntos sueltos de los bordes.
- «Medir el dibujo» mide los filtros de esta forma.
- Mirado y descartado: enseñar el lienzo de la consola sin pasar por la página (Safari 27 lo copiaría una vez más que ahora; la versión que lo hace sin copias aún no ha salido), los reflejos de los coches de Gran Turismo 4 sin copiar la imagen (dependen del alfa de una forma que las mezclas de la tarjeta gráfica no pueden hacer igual) y menos órdenes por dibujo en F-Zero GX (ya son unas cinco).

## 0.141.0 (25/12/2026)

Menos trabajo para la tarjeta gráfica en GameCube y PlayStation 2. Sin probar en el iPhone.

La del iPhone lee la imagen y la profundidad enteras cada vez que empieza a dibujar en una imagen, y las guarda al acabar. Eso crece con la resolución al cuadrado, y es de lo que más cuesta jugar a x1,5 o x2.

- GameCube, F-Zero GX: los retratos de los seis primeros pilotos se dibujaban en una esquina de la imagen, uno a uno, y cada uno cortaba la imagen principal. Ahora van en una imagen pequeña aparte. Con los seis en pantalla, la tarjeta gráfica mueve 11 MB por imagen en lugar de 46; sin ellos, 7 en lugar de 13. Lo mismo con las sombras de Mario Golf.
- GameCube, todos los juegos: las copias de la pantalla ya no leen antes lo que van a tapar, y la profundidad se quita en los tramos en los que ningún dibujo la usa. Mario Power Tennis y Beyond Good & Evil, un 17 % menos.
- PlayStation 2: la profundidad solo se carga en las imágenes que la usan, y lo que el procesador escribe en una imagen se sube de una vez. En una carrera de Gran Turismo 4, de 92 a 55 MB por campo (un 40 % menos); en Los Simpson: Hit & Run, un 17 % menos, y en Need for Speed: Most Wanted, un 12 %.
- La imagen es la misma en los guardados y capturas del usuario y en los discos de prueba, a x1 y, en parte de ellos, a x1,5. En F-Zero GX, algún punto de los retratos cambia en 1 de 255.
- Disco de prueba propio (`prueba-gc-aparte.iso`) con lo que puede salir mal al dibujar aparte. «Rendimiento» lleva `glApartes` y `glPegados` en GameCube.
- Descartado: dibujar antes las carrocerías que los reflejos en Gran Turismo 4. Quitaría como mucho una de las cinco copias de la pantalla que hacen falta.

## 0.140.0 (25/12/2026)

FSR más ligero en PlayStation 2 y GameCube, dos resoluciones más en GameCube y las manchas de F-Zero GX. Sin probar en el iPhone.

- «Mejorar imagen» con FSR, en PlayStation 2 y GameCube: el escalado y la nitidez van en una sola pasada a toda la pantalla, y no en dos con una textura de su medida en medio. Las cuentas se hacen con el brillo, que se lee de cuatro en cuatro puntos. En el ordenador de pruebas, sin tarjeta gráfica, tarda alrededor de un tercio menos y la imagen es la misma a la vista (de 39 a 40 dB frente a la de antes). La opción de solo bordes da una imagen idéntica.
- GameCube: resolución a x1,25 (800 x 600) y x1,75 (1120 x 840), además de x1, x1,5, x2 y x3, como en PlayStation 2. Se cambia con el juego en marcha.
- GameCube, manchas oscuras alrededor del coche en F-Zero GX: hasta la v0.137.0, los guardados rápidos llevaban memoria al azar en lugar de lo que el juego había copiado de la pantalla, y la sombra del coche solo se pinta una vez, al empezar la carrera. La app reconoce esas texturas al cargar el estado y las quita. Con los guardados del usuario, de una a 61 por estado, y ninguna en los que se guardan ahora. Al quitarla, el coche se queda sin sombra hasta la siguiente carrera.
- «Medir el dibujo», en Ajustes, Acerca de: WebGL y WebGPU esperan igual a la tarjeta gráfica (WebGL llevaba un temporizador que falseaba el total), con tres escenas, y mide lo que cuestan los bordes suaves y el FSR a x1 y a x1,5.
- Descartado con medidas: las pistas de los saltos para el compilador de Safari, que en PlayStation 2 y GameCube bajaron el trabajo del procesador, no ganan nada en PlayStation, Dreamcast ni 3DS.

## 0.139.0 (25/12/2026)

PlayStation y Nintendo 64, menos trabajo para el iPhone, y siete combinaciones raras de dibujo de PlayStation 2 que la v0.138.0 había empeorado. Sin probar en el iPhone.

- PlayStation 2: la v0.138.0 podía dejar trozos viejos cuando dos imágenes del juego se reparten la misma memoria (una es una columna de la otra) y una de las dos solo pinta una parte. No se veía en ninguna de las capturas ni de los guardados del usuario; lo encontró una segunda revisión con unos 1.800 dibujos al azar contra un dibujante exacto. Ahora, antes de pintar o de leer una parte de una página que ha dibujado otra imagen, se trae entera.
- PlayStation 2, fallos de antes que salieron en la misma revisión: una subida con los mismos datos que la imagen anterior no tapaba lo dibujado encima, una subida estrecha borraba las columnas de al lado, y la memoria se quedaba con una profundidad vieja encima de la imagen (en Need for Speed: Most Wanted, media pantalla en un estado guardado).
- PlayStation en alta resolución: las piezas que restan color, casi todo en los combates de Xenogears, van juntas y no de dos en dos. En el combate más cargado, de 1.531 a 98 órdenes a la tarjeta gráfica por imagen; en las demás escenas, entre tres y catorce veces menos, también con las texturas en HD. La imagen es idéntica en todo lo comparado: escenas de Xenogears y miles de fotogramas de órdenes al azar, de x1 a x4. Con el dibujo normal no cambia nada.
- Nintendo 64: los juegos a 30 o a 20 imágenes por segundo ya no copian y mandan la misma imagen dos o tres veces. Los que van a 60 no cambian.
- Nintendo 64, procesador de la consola: las instrucciones corrientes van seguidas en un bucle, sin una llamada por cada una y con la memoria leída directamente. Con programas propios, entre un 24 y un 55 % menos de instrucciones de ARM. El resultado es el mismo que con el intérprete de siempre en más de cien cartuchos al azar.
- Nintendo 64: arreglado un cuelgue raro al cargar un estado guardado justo durante una excepción.
- Pruebas propias nuevas: `prueba-ps2-columnas.iso` (con la v0.138.0, tres de sus cuatro franjas salían mal) y `prueba-escena-30.z64`.

## 0.138.0 (25/12/2026)

La noche del 24 al 25: menos trabajo para el procesador y la tarjeta gráfica en PlayStation 2 y GameCube, los brillos de Burnout 3, Beyond Good & Evil con el dibujo en otro hilo, Mario Golf sin volver a traducir lo mismo en cada partida y un fallo antiguo de los estados de GameCube. Todo repasado por una segunda revisión independiente. Medido en el ordenador; sin probar en el iPhone.

- PlayStation 2, trabajo del procesador frente a la v0.137.0, con el motor de Safari para Linux: un 13 % menos en Gran Turismo 4, un 9 % en Los Simpson: Hit & Run y un 21 % en Need for Speed: Most Wanted. Vale para todos los juegos, no solo para esos.
- PlayStation 2, el segundo procesador de la consola (IOP) tiene ya su traductor por regiones: de 500 a 700 módulos de código por partida a entre 2 y 4. Cuando no tiene nada que hacer, no gasta.
- PlayStation 2, procesador principal: los bucles con dos entradas, las tablas de casos y los microprogramas de la VU0 en el hueco de un salto se hacen sin salir del código traducido, que ocupa entre un 24 y un 33 % menos.
- PlayStation 2, camino de los datos al dibujo: los paquetes de la VIF y del GIF se leen enteros y no palabra a palabra. Las instrucciones para mandar la geometría bajan a la mitad.
- PlayStation 2, tarjeta gráfica: cada vértice va una vez y no tres, y recibe entre un 24 y un 48 % menos de datos. Las copias de la imagen y lo que se dibuja en imágenes pequeñas esperan y se hacen juntos: la pasada de dibujo se corta la mitad de veces en Burnout 3 y un 60 % menos en Need for Speed.
- PlayStation 2, geometría (VU1): menos banderas, copias y comprobaciones que nadie necesita.
- Burnout 3 (capturas del usuario): tres fallos de imagen. En los choques, un destello blanco tapaba la pantalla: el juego quita los decimales de un número con una suma y una resta, la consola corta el resultado y la app lo redondeaba, y el humo salía gigante. En las esquinas de los coches, franjas blancas: el juego borra la profundidad de sus reflejos pintando media página como color y media como profundidad, y la app solo borraba una. Y una banda blanca vertical a la izquierda, porque una tira del brillo se quedaba en otra imagen. Las capturas salen ya como con un dibujo de referencia hecho aparte.
- GameCube, estados guardados: desde la v0.81.0 no llevaban la imagen ni las texturas que el juego pinta copiando de la pantalla. Al cargar un estado, o al seguir donde se dejó, salían una o dos imágenes de ruido o en negro y, en F-Zero GX, algunas texturas quedaban mal hasta que el juego las volviera a pintar. Los estados guardados con esta versión los llevan, y la partida sigue idéntica a la que no se ha guardado nunca; los de antes se cargan como hasta ahora. Podría ser la causa del defecto de la zona de curación de F-Zero GX, sin confirmar.
- GameCube, dibujo: entre un 6 y un 14 % menos de órdenes a la tarjeta gráfica, un 85 % menos de texturas puestas otra vez para nada y, en F-Zero GX, entre un 22 y un 31 % menos de cambios de destino. El hilo del procesador despierta al del dibujo por grupos: entre tres y cuatro veces menos en Mario Golf y Mario Power Tennis. La imagen es idéntica en seis juegos.
- GameCube, código traducido: un 6 % menos de instrucciones de ARM en una carrera de F-Zero GX.
- Beyond Good & Evil (GameCube) dibuja en otro hilo, como Mario Golf: en el registro del usuario perdía 6,5 ms por imagen esperando a la tarjeta gráfica y se quedaba en 57 imágenes de 60. Y las interrupciones, en todos los juegos, no pasan por el intérprete de Dolphin: este juego recibe unas 370 por imagen.
- Mario Golf y Mario Power Tennis (GameCube) recuerdan de una partida a otra el código que cargan por su cuenta y lo ponen ya traducido en cuanto aparece, después de comprobar que es el mismo. En la segunda partida, el intérprete hace casi cuatro veces menos trabajo en el arranque de Mario Golf. Guardar un estado pide unos 97 MB menos de memoria.
- «Ahorrar batería»: en PlayStation 2 y las demás consolas que van con su propio reloj podía enseñar una imagen de cada tres y no la mitad (16 por segundo). Ahora van 30.
- Todas las consolas: el sonido pasa del hilo del juego al del sonido por una memoria compartida, sin mensajes, y el mando se lee una vez por vuelta. Los mensajes entre los hilos bajan a la tercera parte.
- Discos de prueba propios `prueba-ps2-mitades.iso`, `prueba-ps2-esperas.iso`, `prueba-ps2-apartes.iso` y `prueba-gc-borrados.iso`.

## 0.137.0 (24/12/2026)

La biblioteca entera en iCloud, por partes y eligiendo, una copia al día de todas las partidas y menos trabajo entre los dos hilos de la PlayStation 2. Sin probar en el iPhone.

- iCloud: «Guardar juegos», en Ajustes, Almacenamiento, «Juegos en iCloud». Se elige por consolas enteras o juego a juego (todos los de una consola menos uno, por ejemplo), con lo que pesa lo marcado a la vista. Los cartuchos de cada consola van en un .zip (en varios si pasan de 190 MB, para que quepan en la hoja de compartir y no haya que bajar gigas por un juego), con la fecha y la hora en el nombre para que uno nunca se guarde encima de otro, y los juegos de disco, de uno en uno: un toque por cada fichero. Se puede saltar uno o parar, y seguir otro día.
- iCloud: al acabar, se comprueban todas las copias a la vez, eligiendo sus ficheros, y la app ofrece dejar esos juegos solo en iCloud para hacer sitio y seguir con los demás. Así se puede pasar una biblioteca que no cabe dos veces en el iPhone.
- iCloud: «Elegir los que se quedan», con todos los juegos por consolas y una marca en cada uno: los marcados están en el iPhone, para jugar sin conexión, y el resto, solo en iCloud. Lo que aún no tiene una copia comprobada no se puede quitar. Al marcar uno que solo está en iCloud, la app dice en qué fichero está y lo trae; del .zip de una consola vuelven solo los marcados.
- iCloud: arriba, cuántos juegos hay ya en iCloud y lo que ocupan los del iPhone. En la carátula, la nube con una marca es que el juego está en los dos sitios.
- Copia de partidas: una vez al día, al salir de un juego, la app ofrece guardar en iCloud un fichero con todas las partidas y los estados. Sustituye al aviso de cada juego al cerrarlo de la v0.136.0. Si los estados pasan de 180 MB, van primero los que no están en ninguna copia, y la app dice cuántos faltan: van en la del día siguiente o, guardándola a mano, en otro fichero al momento. El nombre lleva la hora, para que una copia no se guarde encima de otra que lleva más. El aviso se puede quitar, y espera si hay un «Deshacer» en la pantalla.
- Un juego de cartucho que está en iCloud se abre eligiendo el .zip de su consola: la app encuentra el suyo dentro. Dos juegos con el mismo nombre se guardan con nombres distintos, también si son de consolas distintas.
- iCloud, tras una revisión independiente que encontró 19 fallos antes de publicar: un fichero que iCloud no ha bajado ya no para la comprobación de los demás, y la app dice cuál es; quitar varios juegos sigue aunque uno falle; al traer muchos, el aviso los cuenta en lugar de tapar la pantalla; y el pack de texturas, que no va en la copia, se dice y no cuenta en su peso.
- Mando, en las hojas de iCloud: lo marcado nunca queda detrás del botón de abajo, a él se llega bajando o desde cualquier juego hacia la derecha, y al subir se vuelve donde se estaba.
- PlayStation 2, con los dos hilos: el procesador despierta al hilo del dibujo por grupos de paquetes y no con cada uno. En el banco de pruebas, el trabajo total de los dos hilos baja un 21 % en Los Simpson: Hit & Run y un 9 % en Gran Turismo 4, y nada en Need for Speed. En el iPhone puede ser menos: depende de cuánto espere el dibujo.
- «Rendimiento» lleva `gsEnvios` y `gsDormidas`, los paquetes que manda el procesador de la PlayStation 2 y las veces que se duerme el dibujo, por campo.

## 0.136.0 (24/12/2026)

Los juegos en iCloud, a fondo, y dos ahorros pequeños para el procesador en PlayStation 2. Sin probar en el iPhone ni con iCloud de verdad.

- iCloud: un juego que está en iCloud se juega eligiendo su fichero en Archivos, sin copiarlo a la app. Mientras no se cierre la app no hay que volver a elegirlo. Con «Tenerlo en la app» se copia, para jugar sin conexión. Vale en todas las consolas, también en PlayStation 2 y GameCube.
- iCloud: «Pasar a iCloud» en las opciones de cada juego, en tres pasos: guardar una copia en Archivos, comprobarla y quitarlo de la app. El tercero no se puede tocar hasta que la app ha leído la copia entera y es igual que el juego. Un juego de varios ficheros se guarda en un solo .zip, que la app abre después tal cual.
- iCloud: en Ajustes, Almacenamiento, «Juegos en iCloud» guarda todos los cartuchos de una vez en un .zip ordenado por consolas, comprueba varias copias a la vez, quita de la app todos los comprobados y trae varios juegos para un viaje.
- iCloud: al cerrar un juego que está en iCloud, un aviso ofrece guardar también allí su partida y sus estados. Se puede dejar pasar: la partida está siempre en el iPhone.
- iCloud: un juego de disco vuelve a la app exactamente como estaba: los nombres que llevan sus estados, el disco que estaba puesto, las pistas de música y los ficheros .sbi de los discos protegidos, aunque se elija solo el .bin. Antes de quitarlo, la app avisa si a la copia le faltan discos o la hoja .cue.
- iCloud: si el iPhone retira el fichero con el que se está jugando, la app lo dice y la próxima vez se sigue desde donde se dejó.
- PlayStation 2: los bucles con los que los juegos copian y rellenan memoria se hacen de 16 en 16 bytes, o de 64 en 64, y no elemento a elemento. El de Los Simpson: Hit & Run, que copia byte a byte, va seis veces más rápido. Es el punto 3 del plan de consumo.
- PlayStation 2: menos llamadas entre funciones del juego por la tabla de la app. Al abrir un juego, las funciones van ahora en el mismo módulo que las que llaman, y se llaman directamente; y las funciones cortas de los juegos en C++, a las que se llega por un registro, van dentro de quien las llama. Con los guardados del usuario, de 77.000 llamadas por la tabla en cada pantalla a 36.000 en Los Simpson, y de 20.000 a 11.000 en Gran Turismo 4.
- Lo que ahorran esas dos cosas, medido con un simulador del procesador del iPhone y con el motor de Safari en Linux: un 0,6 % de las instrucciones y un 8 % de los fallos de caché en Los Simpson. En el tiempo total no se nota.
- PlayStation 2: menos trabajo al preparar la geometría (los paquetes del VIF y del GIF más usados, varios datos de golpe).
- «Rendimiento» lleva `trCopias`, los bucles de copia que se hacen de una vez.
- Casos de prueba propios del procesador: copias que se pisan, hacia atrás y junto a código, y llamadas a funciones que el juego cambia mientras se ejecuta. La memoria queda igual que con Play! en 3.600 programas al azar y en los guardados de Los Simpson y Gran Turismo 4, y la imagen es idéntica en cuatro guardados.
- Probado y descartado en GameCube: poner los muestreadores de las texturas solo cuando hacen falta (ahorraba un 1 %) y guardar la geometría que se repite entre imágenes, el punto 2 del plan (es un 6 % del trabajo del hilo de dibujo, y reconocerla costaría casi lo mismo).

## 0.135.0 (24/12/2026)

Menos trabajo para el procesador y para la tarjeta gráfica en PlayStation 2, que es lo que calienta el iPhone, y sin el parón de los gráficos nuevos en GameCube. Son los puntos 4 y 5 del plan de consumo. Sin medir en el iPhone.

- PlayStation 2: el dibujo manda muchas menos órdenes a la tarjeta gráfica, con la misma imagen. Medido con los guardados y capturas del usuario, por imagen: Los Simpson: Hit & Run, de 1.111 a 609; Gran Turismo 4, de unas 2.900 a 1.700; Need for Speed: Most Wanted, de unas 18.000 a 9.900; Burnout 3 en carrera, de 7.100 a 2.900 y de 5.300 a 1.800; Viewtiful Joe, de 9.900 a 3.100. Sale de cuatro cosas:
  - las texturas que se repiten se guardan ya con sus colores, y cada dibujo pone una en lugar de dos;
  - los juegos que pintan cada objeto en varias capas (el color, la luz y el brillo) cambian de sombreador, mezcla y textura en cada una: ahora van juntas las de muchos objetos;
  - un fallo de la v0.131.0: el paso final de los colores de Gran Turismo 4, el de la profundidad y el de Need for Speed se hacían en trozos sueltos (80, 20 y 96 por imagen) en lugar de uno o dos;
  - los datos que el sombreador no lee ya no se mandan.
- PlayStation 2: el código traducido del procesador lee y escribe la memoria sin llamadas en medio, que obligaban a Safari a guardar y volver a leer los registros en cada vuelta. En las partes que más se usan de Los Simpson y Gran Turismo 4, entre un 30 y un 75 % menos de instrucciones.
- GameCube: al entrar en una carrera o en una zona nueva, los sombreadores recién preparados se estrenan repartidos entre varias imágenes. En el registro de F-Zero GX, estrenarlos todos a la vez paraba el juego un segundo y medio.
- Texturas en HD: la app suelta las imágenes preparadas que el juego deja de pedir, que se quedaban esperando sin usarse (unas 180 en F-Zero GX).
- Si el hilo del juego anterior tarda en cerrarse, el registro dice cuánto y qué quedaba («Hilo del motor cerrado tarde»), para encontrar por qué Gran Turismo 4 tardó 5 segundos en reabrirse.
- «Rendimiento» lleva `glCapas`, `texPintadas`, `trSalidas` y `trRehechas` en PlayStation 2 y `sombEstrenos`, `sombAplazados`, `msSombEstreno` y `hdGuardadas` en GameCube.
- Disco de prueba propio con 280 casos de objetos en capas. La imagen es la de la v0.134.0 en nueve capturas y siete guardados de PlayStation 2 (como mucho, dos niveles de 255 de diferencia, salvo unos pocos puntos sueltos) y en seis juegos de GameCube.

## 0.134.0 (24/12/2026)

Packs de texturas en HD en GameCube, pedidos por el usuario para F-Zero GX, y las tres primeras piezas del plan para que el iPhone se caliente menos con PlayStation 2 y GameCube: el ahorro automático por calor, una cifra de trabajo para comparar versiones y una prueba de dibujo con WebGPU. Sin medir en el iPhone.

- GameCube: packs de texturas en HD, los de Dolphin, en .zip, .rar o .7z, también en partes. Igual que en PlayStation 2: desde la biblioteca, en las opciones del juego o en Menú, Pantalla, con el detalle ajustado a la resolución o completo, y se pueden quitar sin tocar la partida. Valen los nombres con comodines y las texturas con niveles de detalle propios.
- «Ahorrar batería» en PlayStation 2 y GameCube pasa a tener tres posiciones por juego: «Automático», «Nunca» y «Siempre». En «Automático», la app mide cada dos segundos cuánto tarda una cuenta fija; si el iPhone se ha frenado por el calor y el juego le da mucho trabajo durante 20 segundos, hace la mitad de imágenes, con el juego a su velocidad, y a los 3 minutos vuelve a probar con todas. Avisa una vez por partida.
- Los juegos de carreras (F-Zero GX, Gran Turismo 4, Burnout, Need for Speed y otros, por el nombre) vienen en «Nunca». Lo que se elige en cada juego manda, y en Ajustes, Pantalla, se quita para todos.
- «Rendimiento» lleva `trabajoSeg` (milisegundos de trabajo por segundo entre todos los hilos), `trabajoFrio` (los mismos con el procesador del iPhone en su mejor momento) y `calor` (cuánto más tarda ahora).
- Ajustes, Acerca de: «Medir el dibujo (WebGL y WebGPU)». Dibuja la misma escena de las dos formas, enseña lo que tarda cada una y lo deja en el registro.
- Sin pack, la imagen es idéntica a la de la v0.133.0 en los guardados de seis juegos de GameCube.

## 0.133.0 (24/12/2026)

Packs de texturas en HD en PlayStation 2, pedidos por el usuario para Gran Turismo 4, y lo que enseñaron sus registros y capturas del 24 de diciembre: las paradas de un segundo de Gran Turismo 4, los reflejos de Burnout 3 y las caídas de Los Simpson: Hit & Run tras cargar varios guardados rápidos. Sin medir en el iPhone.

- PlayStation 2: packs de texturas en HD, los de PCSX2, en .zip, .rar o .7z, también en partes. Se añaden desde la biblioteca, en las opciones del juego o en Menú, Pantalla. Un pack puede ir con sus actualizaciones: elegidas a la vez, la más grande va primero y las demás encima por su número; o se añaden después con «Añadir encima». El fichero descargado se puede borrar al acabar, y quitar el pack no toca la partida.
- Las imágenes del pack se preparan en otros dos hilos, con el detalle que se llega a ver a la resolución elegida, y se guardan comprimidas en la tarjeta gráfica (ETC2, o como vengan si el iPhone las lee). Mientras llegan, el juego usa las suyas. Una textura se reconoce por su contenido, así que el pack vale para todas las versiones del juego.
- PlayStation 2 y GameCube: el disco se lee por adelantado en su propio hilo. En el iPhone, algunas lecturas tardaban un segundo justo y paraban la consola (Gran Turismo 4, cada 20 o 30 segundos).
- Gran Turismo 4: la palanca gira desde el principio. El juego no hace nada en casi el primer tercio de su recorrido; la app se lo salta, con una curva para los giros finos y el mismo giro máximo.
- Burnout 3: los reflejos de los coches salían rotos. Play! daba un ciclo antes de tiempo el resultado de las cuentas de la VU1 que usa el juego para calcularlos. Disco de prueba propio, que sale en rojo con el núcleo anterior.
- PlayStation 2: el código ya traducido se conserva al cargar un guardado y vuelve al momento, en lugar de traducirse otra vez (unos 5.000 trozos en Los Simpson: Hit & Run). Antes, además, a la cuarta o quinta carga seguida Safari se quedaba sin sitio para más y el juego seguía sin traducir hasta cerrarlo.
- PlayStation 2 con dos hilos: mirar si hay partida nueva, cada segundo, podía parar el dibujo hasta medio segundo; ahora, 60 ms como mucho. Y un juego que va justo ya no entra y sale sin parar del modo en que hace una imagen por tanda, que le costaba fotogramas cada vez.
- «Rendimiento» lleva `disco…` (el lector), `hd…` (las texturas), `trVueltas` y `trSinSitio`, y el código del disco se guarda también en los juegos de PlayStation 2.
- La imagen es idéntica a la de la v0.132.0 en seis capturas y cinco guardados de los juegos del usuario, y la memoria de la consola, la misma con el código que vuelve que con el recién traducido.

## 0.132.0 (24/12/2026)

Menos trabajo para el procesador en PlayStation 2 y GameCube, para que Gran Turismo 4 y Burnout 3 se acerquen a su velocidad en carrera y Los Simpson: Hit & Run y F-Zero GX calienten menos. Las medidas son con el motor de Safari en Linux; en el iPhone, sin medir.

- PlayStation 2 y GameCube: el código traducido lleva pistas de lo que casi nunca pasa (`metadata.code.branch_hint`), que el compilador de Safari usa para apartar ese código y repartir mejor los registros. En el procesador principal de la PlayStation 2, alrededor de un 22 % menos de tiempo en Los Simpson y de un 10 % en Gran Turismo 4; en F-Zero GX, entre un 5 y un 10 %. También en la VU1.
- PlayStation 2: las escrituras en los últimos 64 KB de la memoria, donde Los Simpson: Hit & Run tiene la pila, ya no dan un rodeo, y las que van a la memoria rápida de la consola son directas.
- PlayStation 2: la mezcla de las 48 voces del sonido cuesta la tercera parte, y las subidas de texturas y paletas van por bloques.
- Con el código traducido de estas mejoras, la memoria de la consola queda igual, byte a byte, que con el procesador de Play! en los guardados de Gran Turismo 4 y de Los Simpson. En el de Need for Speed: Most Wanted difieren 14 palabras que salen del contador de ciclos, como en las versiones anteriores.
- Prueba nueva: cada pista del código traducido de la GameCube tiene que caer en un salto.

## 0.131.0 (24/12/2026)

Los tres juegos de coches de PlayStation 2 del usuario (Need for Speed: Most Wanted, Burnout 3 y Gran Turismo 4, con sus capturas y estados) y los gatillos como acelerador y freno.

- Need for Speed: Most Wanted: la carrera se ve nítida y ya no hay que leer la profundidad de la tarjeta gráfica. El juego lleva la distancia de cada punto al alfa de la imagen cambiando bytes de sitio con dibujos de 16 bits en tiras de 8 puntos, y con ese alfa decide qué desenfoca. Play! dibujaba esas tiras en una imagen aparte y todo salía desenfocado por igual. Ahora se hace de una vez en la tarjeta gráfica (`PuchiBarajar`), y el alfa de una imagen puede ir tal cual, sin guardarse al doble, cuando un juego lo lee (`m_puchiAlfaCruda`).
- Burnout 3: Takedown: fuera las franjas verticales y el exceso de brillo de la carrera, y sin las tres lecturas de la tarjeta gráfica por imagen que la frenaban. La paleta de la niebla, que el juego dibuja punto a punto, se escribe también en la memoria (`PuchiPunto`); una imagen que es una columna de otra va dentro de ella (`m_puchiDentroDe`); un borrado hecho escribiendo profundidad se ve en la imagen de esa memoria (`PuchiRellenar`), y las mezclas de color que le faltaban a Play!, como (Cs - Cd) * FIX, están todas, también al multiplicar por más de 1.
- Gran Turismo 4: la carrera se ve entera (antes, basura o en negro). El juego pasa los colores por una curva página a página, con lecturas de la tarjeta gráfica en cada una: ahora es un solo dibujo (`PuchiCurva`). La profundidad que copia de una memoria a otra va también en la tarjeta gráfica (`PuchiPasarZ`). En un punto de la carrera guardado por el usuario, de 5.650 a 2.840 órdenes a WebGL por campo, de 1.230 dibujos a 350 y de 160 lecturas por imagen a ninguna. Durante la cuenta atrás de la salida quedan dos.
- Todos los juegos: las texturas con paleta y filtro salían corridas medio punto, y las copias de la imagen con un rectángulo, también, mezcladas con el punto de al lado o sin su última fila. Play! contaba desde la esquina de cada punto y no desde su centro (`PuchiEje` y el filtro de `GSH_OpenGL_Shader.cpp`). La imagen de cualquier juego cambia un poco en los bordes de las texturas; con esto quitado, la de Los Simpson: Hit & Run es la de la v0.130.0, salvo unos 80 puntos sueltos.
- Beyond Good & Evil: la copia reducida de la escena que se lleva el juego ya no es la profundidad.
- «Gatillos como acelerador y freno», por juego, en Menú, Mando, en todos los de PlayStation 2 (`gatillos` en el mando del juego): el derecho es ✕ y el izquierdo □, según lo que se aprietan, como los botones con presión del DualShock 2 (`ps2_presion`). L2 y R2 pasan a pulsar las palancas, que con el Kishi pueden ser los botones traseros. Gran Turismo 4 ya va a fondo con 48 de 255, así que todo el recorrido se reparte hasta ahí (`topePresion`). Need for Speed: Most Wanted no mira la presión: acelera del todo o nada.
- Discos de prueba propios, `prueba-ps2-bytes.iso`, `prueba-ps2-memoria.iso` y `prueba-ps2-mezclas.iso` (las 81 mezclas de la consola), con sus pruebas de navegador a x1, x1,25 y x1,75. Con la v0.130.0, casi todas sus franjas salen mal y fallan 90 de las 243 mezclas medidas; ahora quedan 33, que en WebGL pedirían dos dibujos y que ningún juego visto usa.
- «Rendimiento» lleva `barajas`, `alfaCambios`, `puntosMemoria`, `paletasDibujadas`, `columnas`, `rellenos`, `curvas` y `pasosZ`.

## 0.130.0 (24/12/2026)

Dos juegos de PlayStation 2 que no iban (estados del usuario) y menos trabajo para el procesador en GameCube.

- Need for Speed: Most Wanted (PlayStation 2): el menú iba a una imagen por segundo porque leía la profundidad de la tarjeta gráfica unas 800 veces por imagen. El juego usa la misma memoria de profundidad con dos formatos y Play! se quedaba con el primero, que ocupa el doble y tapaba las texturas de al lado. Disco de prueba propio, `prueba-ps2-formatos-z.iso`.
- Burnout 3: Takedown (PlayStation 2): la pantalla en negro era la de elegir idioma. El juego pasa cada imagen a la pantalla con una textura de 24 bits, sin alfa, y Play! usaba el alfa de la imagen en lugar del que dice la consola: salía transparente. Disco de prueba propio, `prueba-ps2-alfa-24.iso`.
- PlayStation 2: lo que se pinta en una memoria que fue de profundidad y ya no lo es se apunta como dibujado.
- GameCube: el código traducido atiende el final de cada porción de tiempo, las esperas y las llamadas del sistema sin salir a Dolphin (`Puchi::Porcion`). Las vueltas a Dolphin por imagen bajan de unas 1.200 a 60 en F-Zero GX y de unas 2.250 a 57 en Mario Golf. Con el motor de Safari en Linux, el procesador tarda entre un 10 y un 20 % menos por imagen en F-Zero GX, Mario Golf y Mario Power Tennis, con la imagen idéntica.
- GameCube: las copias de varios registros a la vez (`lswi` y `stswi`), que usan los dos juegos de Mario, van en el código traducido.
- GameCube: los módulos que carga un juego se traducen seguidos y no uno por revisión, y se miran hasta 512 (antes, 64). Twilight Princess carga decenas en cada zona y tardaba casi un minuto en tenerlos todos.
- Prueba de navegador nueva, también con WebKit: los hilos de los núcleos cargan con la app aislada (el fallo de la v0.129.0).

## 0.129.1 (24/12/2026)

Los juegos de PlayStation 2 no se abrían (captura del usuario: «No se ha podido abrir el juego», «[object Event]»). Fallo de la v0.129.0, reproducido con el motor de Safari.

- Los dos hilos de la consola los creaba un fichero nuevo que importaba el núcleo. Con los dos hilos creados a la vez, Safari deja al segundo fuera del service worker y ese fichero llegaba sin las cabeceras que aíslan la app: bloqueado. Los primeros diez minutos después de actualizar funcionaba, con lo que Safari tenía en memoria, y después ya no se abría ninguno. El permiso del juego abierto va ahora en el propio fichero del núcleo (`nucleos/hilos.py`), sin cargar nada más.
- Si alguna vez los dos hilos del núcleo no cargan, el juego se abre con uno y queda anotado en el registro, en lugar de no abrirse.
- El mensaje de ese fallo dice qué hacer y no «[object Event]».

## 0.129.0 (24/12/2026)

La app se cerraba al cambiar de resolución dentro del juego en Los Simpson: Hit & Run y en Twilight Princess (registros del usuario), y no quedaba claro si el cambio se aplicaba.

- Resolución de PlayStation 2 y de GameCube con el juego en marcha: antes se cerraba el juego y se volvía a abrir, con dos consolas a la vez en la memoria del iPhone. Ahora la cambia el propio núcleo, también con el dibujo en otro hilo.
- Al seguir jugando después de cambiar la resolución o «Mejorar imagen», un aviso con lo que dibuja el núcleo de verdad («Imagen a x1,5, con FSR»), no con lo elegido, y lo mismo en el registro («Imagen cambiada en marcha»).
- En los ajustes que aún reabren el juego, y al pasar de un juego a otro, la app espera a que el anterior haya soltado la memoria (`candado.ts`). En las pruebas, el hilo de PlayStation 2 seguía vivo 2 segundos y el máximo de memoria al reabrir baja de 583 a 408 MB. El registro dice cuánto ha tardado en cerrarse.
- PlayStation 2: un dibujo que solo cambiaba qué hacer cuando falla la prueba de transparencia salía con lo del anterior (fallo de Play!). Disco de prueba propio, `prueba-ps2-alfa-fallo.iso`.
- «Enviar registro de esta partida» empieza en la primera apertura y no en la última vez que el juego se reabrió por un ajuste.

## 0.128.0 (24/12/2026)

La nube de iCloud, a la vista en cada carátula, a petición del usuario.

- La nube en la carátula de todos los juegos, para ver de un vistazo dónde está cada uno: llena y en azul, el juego está en iCloud y no en el iPhone; vacía, está en el iPhone, listo para jugar (`NubeJuego`). En la biblioteca, en «Seguir jugando» y en la vista de consola.
- Al pie de la biblioteca, qué quiere decir cada nube. Los textos de «Quitar la descarga» y de «Juegos en iCloud» dicen también que la app no sube los juegos a iCloud: sus ficheros tienen que estar ya allí.
- Al quitar una descarga, el inicio, montado debajo de la biblioteca, se pone al día al momento.
- Con lector de pantalla y con el mando, «Seguir jugando» dice también si el juego está en iCloud, y la ayuda de la A pone «Descargar».

## 0.127.0 (24/12/2026)

Resolución de PlayStation 2, a petición del usuario: x1, x1,25, x1,5, x1,75 y x2, por juego.

- En Pantalla, «Resolución de PlayStation 2». Dentro de un juego se aplica al cerrar el menú: se vuelve a abrir en el mismo punto. Por defecto, x1, que sale igual que antes.
- «Píxeles nítidos», a petición del usuario, solo donde sirve: las consolas de 2D, activada como siempre y con su explicación debajo. En Nintendo 64, GameCube, PlayStation 2, PSP, Dreamcast, 3DS y PS Vita se quita y la imagen va siempre suavizada: repetir los puntos marcaba los dientes de sierra. Nintendo DS, PlayStation y Saturn, que tienen juegos de los dos tipos, la conservan; PlayStation, solo a la resolución de la consola.
- Play! solo sabía multiplicar por un número entero. La escala va ahora en cuartos y todo lo que pasa entre la tarjeta gráfica y la memoria de la consola la tiene en cuenta: recortes, profundidad, lo dibujado que se lee como textura y las descargas. Dos zonas seguidas de la consola siguen seguidas a cualquier escala, y al volver a la memoria vale el punto del centro.
- Los trozos de lo dibujado que se usan como textura (Beyond Good & Evil, Prince of Persia) se copian dentro de la tarjeta gráfica también a más resolución.
- Los puntos sueltos ocupan su cuadrado de la consola.
- «Juego abierto» lleva `resolucion`.
- Publicación: las pruebas de navegador, en ocho máquinas en lugar de cuatro.

## 0.126.0 (24/12/2026)

«Mejorar imagen» en PlayStation 2 y GameCube, a petición del usuario: suavizado de bordes y escalado FSR 1 de AMD, por juego.

- En Pantalla, tres opciones que se cambian con el juego en marcha: «No»; «Bordes suaves», que quita los dientes de sierra a la resolución del juego; y «Con FSR», que además escala la imagen a los puntos que ocupa en la pantalla y le devuelve la nitidez. Por defecto, «No».
- Los filtros van dentro del núcleo, en la tarjeta gráfica que ha dibujado la imagen (`nucleos/mejora/mejora.js`, el mismo para las dos consolas): el suavizado es propio y el escalado (EASU) y la nitidez (RCAS) son los de FidelityFX Super Resolution 1.0, con licencia MIT, adaptados a WebGL 2.
- PlayStation 2, siempre: la imagen llena su sitio. Los juegos americanos y japoneses tenían una franja negra arriba y otra abajo, y los europeos una a cada lado, y la imagen salía algo aplastada: el núcleo la encajaba en un lienzo de 640 x 480 en lugar de llenarlo, como hace la tele.
- La miniatura de los estados guardados de estas dos consolas, siempre a 640 x 480.
- «Juego abierto» lleva `mejora` y «Rendimiento», la medida de la imagen en `tamano`.

## 0.125.0 (24/12/2026)

Juegos en iCloud, primera versión, a petición del usuario: la biblioteca enseña un juego sin tenerlo guardado en el iPhone.

- «Quitar la descarga», en las opciones de un juego y en Ajustes, Almacenamiento: borra del iPhone la copia del juego y deja en la biblioteca su ficha, la carátula, la partida, los estados, las notas y los trucos. Antes dice cuánto se libera, el nombre del fichero que habrá que elegir y, si el juego es un solo fichero, ofrece guardarlo en Archivos. El pack de texturas se quita con el juego, y se avisa.
- Un juego así lleva una nube en la carátula. Al tocarlo, la app dice qué fichero elegir en Archivos, lo copia, comprueba que es el mismo por su contenido (SHA-1) y deja seguir donde se dejó. Si el fichero es de otro juego o de otra versión, lo dice y no guarda nada. También vuelve al añadirlo con «+».
- «Juegos en iCloud», en Ajustes, Almacenamiento: quitar la descarga de varios juegos de una vez, de más a menos tamaño, y «Añadir juegos sin descargarlos», que los lee una vez para reconocerlos y no los guarda.
- Una app web no puede abrir por su cuenta un fichero de iCloud en el iPhone: por eso hay que elegirlo cada vez que se quiera volver a tener el juego.

Burnout (GameCube), que se sigue parando en el iPhone del usuario. Con su guardado y los ficheros del disco que faltaban, rehechos, aquí carga y llega a «Pulsa START» y al menú, también en la app entera y con el motor de Safari para Linux. Falta saber en qué momento se para en su iPhone:

- «Enviar los estados de este juego» lleva también el momento exacto en que está el juego al pulsarlo, aunque esté parado, y el registro. No se guarda nada en la app ni cambia el punto donde se dejó.

## 0.124.1 (24/12/2026)

Menú del juego, a petición del usuario: lo que más usa, arriba, y lo que casi no usa, abajo.

- «Mando» y «Jugar en la tele» suben, detrás de «Pantalla». El orden queda así: Seguir jugando, Ahorrar batería, Pantalla, Mando, Jugar en la tele, Estados guardados, Notas, Trucos, Tema, Reiniciar y los envíos.
- «Sonido», el volumen y «Temporizador de sueño» pasan al final.
- «Modo noche» pasa dentro de «Pantalla».

## 0.124.0 (24/12/2026)

Burnout (GameCube) ya no tarda minutos en cargar, y el menú del juego se reordena. Las dos cosas, a petición del usuario.

- GameCube, coma flotante con la FPU apagada (`bloquesQueMiranFP` en `traductor.js`). Los juegos de GameCube apagan la FPU al cambiar de hilo y la encienden cuando el hilo la usa. Una función traducida que tuviera coma flotante, aunque fuera en una rama que no se iba a ejecutar, no se empezaba con la FPU apagada: la hacía Dolphin bloque a bloque. Burnout, mientras espera cada trozo de 2 KB del disco, llama sin parar a una función así, y eran 473.000 vueltas a Dolphin por campo. Ahora se mira la FPU solo en los bloques que la usan y a los que no se llega por otro que ya la ha mirado: unas 1.070 vueltas por campo, y los campos de carga pasan de entre 75 y 115 ms a unos 10 en el navegador de pruebas. Vale para todos los juegos.
- Lo mismo al reanudar una función parada a mitad. Una hoja que solo usa la FPU en otra rama ya no se mete dentro de quien la llama. Las funciones enormes, que van en trozos, siguen mirándola al empezar.
- Comprobado con unos 3.500 programas al azar que apagan la FPU a mitad de una función y cambian sus registros (sin el arreglo de los bloques, el mismo banco encuentra los fallos), una prueba unitaria que falla con el traductor anterior, y las imágenes de estados de F-Zero GX, Mario Golf, Mario Power Tennis, Eternal Darkness y Burnout, idénticas.
- La primera vez que se abra cada juego de GameCube con esta versión, su código se traduce de nuevo.
- Menú del juego: «Ahorrar batería» arriba, debajo de «Seguir jugando», en todas las consolas, y «Pantalla» justo después, con la velocidad puesta si no es la normal. «Contador de FPS», «Velocidad» y «Girar la pantalla» pasan dentro de «Pantalla».
- «Usar los ajustes generales», en Pantalla, ya no cambia el ahorro de batería de ese juego, que está en otro sitio.

## 0.123.1 (24/12/2026)

«Comprobación en el iPhone» al día (Ajustes). La lista era de la v0.95.0 y no incluía nada de lo publicado después.

- Primero, lo que más interesa saber de las últimas versiones: Mario Golf, Mario Power Tennis, F-Zero GX y Burnout en GameCube, Los Simpson: Hit & Run y otros cuatro juegos en PlayStation 2, y después Nintendo 64, PSP y Xenogears con las texturas en HD.
- Siguen los puntos de antes sin respuesta (PS Vita, Nintendo 3DS, Saturn, Mega CD, Dreamcast, Neo Geo, trucos, partidas y almacenamiento) y se quitan los que ya no hacen falta.
- 28 puntos, unos 15 minutos. Como la lista es otra, lo marcado antes se empieza de nuevo; las notas se conservan.

Sin cambios en los núcleos ni en los juegos.

## 0.123.0 (24/12/2026)

GameCube: Mario Golf y Mario Power Tennis dibujan en otro hilo y, si un juego no llega a su velocidad, la mitad de imágenes en lugar de cámara lenta. Undécima versión del plan de la noche del usuario.

Dibujo en otro hilo, como F-Zero GX, en Mario Golf y Mario Power Tennis:

- El procesador de la consola sigue mientras se dibuja, y los dos trabajos dejan de sumarse. Interruptor por juego en Pantalla, «Dibujar en otro hilo», activado.
- Mario Golf se quedaba parado en ese modo, en la segunda imagen. El juego pone un punto de parada en la tubería de órdenes y espera el aviso de que se ha llegado; Dolphin deja ese aviso al hilo de dibujo, que en su modo determinista no lo manda, y desde el primero ya no salía ninguno. Ahora lo manda el procesador, que es quien repasa las órdenes en este modo. También vale para el aviso de tubería llena, que F-Zero GX tampoco recibía.
- La imagen es idéntica a la de siempre en 130 imágenes de cada uno, con los guardados del usuario, y también en los de Burnout y Eternal Darkness, que siguen en un hilo.

Menos imágenes si no llega. Un juego a 60 imágenes por segundo que pide más de lo que da el iPhone iba a cámara lenta y con el sonido estirado. Ahora, si pasan unos cuatro segundos sin llegar, Dolphin deja de dibujar una de cada dos, como con «Ahorrar batería» (v0.122.0): el juego sigue a su velocidad, con 30 imágenes. Cuando vuelve a sobrar tiempo, otra vez todas.

- Un parón suelto, una carga del disco o el arranque no lo activan. Para volver a dibujarlas todas tiene que sobrar tiempo contando el dibujo de las que faltan y lo que el procesador lo espera; si aun así no llega, la siguiente vez espera el doble, para no ir cambiando.
- También cuenta un juego que va justo y pierde campos por lo que se hace fuera de la consola, como sacar la imagen o el sonido.
- Una pantalla de carga o un menú quieto no lo quitan. A un juego que ya va a su velocidad (F-Zero GX) no le cambia nada, y en los de 30 imágenes no hay ninguna que saltar.
- Interruptor por juego en Pantalla, «Menos imágenes si no llega», activado. «Rendimiento» lleva `menosImagenes` cuando está actuando.

Revisión independiente antes de publicar, con diez hallazgos en lo de estas dos versiones (el salto de imágenes y el dibujo en orden), nueve corregidos. Además de cuándo se activa y se quita:

- Al rehacer una imagen saltada, los registros y las paletas vuelven a ser los del momento: antes se quedaban con lo que hubiera en la memoria al releerla.
- Una imagen con más órdenes de las que se guardan (8 MB) se dibuja, en lugar de seguir a medias sobre la anterior.
- Un estado guardado en mitad de una imagen saltada la lleva entera.
- Los estados guardados desde la v0.95.1 podían llevar puesto un aviso pendiente de la tubería que ya no se atendía nunca. Al cargarlos, se quita.
- Con el dibujo en otro hilo, el aviso del punto de parada espera a que esté dibujado lo anterior, porque el juego puede volver a usar esa memoria.

El código traducido de GameCube se ha comparado con el intérprete de Dolphin en 300 campos de Mario Golf, Mario Power Tennis, Burnout y Eternal Darkness: las mismas imágenes.

Pruebas unitarias y de navegador. Sin probar en el iPhone.

## 0.122.0 (24/12/2026)

«Ahorrar batería» de verdad en GameCube y PlayStation 2, y dos fallos de PSP corregidos, décima versión del plan de la noche del usuario.

GameCube. Con «Ahorrar batería» la app enseñaba la mitad de las imágenes, pero Dolphin las seguía dibujando todas. Ahora, en los juegos que van a 60 imágenes por segundo, una de cada dos no se dibuja: ni sus vértices, ni sus texturas, ni su copia a la pantalla. El juego va a su velocidad y con su sonido; el movimiento es menos suave.

- Las imágenes que se enseñan son las mismas que sin el ahorro, comprobado imagen a imagen con guardados del usuario de F-Zero GX, Mario Golf, Burnout y Mario Power Tennis. En este último, la única diferencia es la pantalla gigante del estadio, que repite lo que se ve con una imagen más de retraso.
- Lo que un juego pinta una sola vez en una textura no se pierde (el marcador de Mario Power Tennis, el fondo de un menú de pausa): si aparece en una imagen que no se iba a dibujar, la imagen se rehace desde el principio con sus órdenes apuntadas (`RehacerAhorro`). Después se deja de saltar unas imágenes.
- No se salta en los juegos que se turnan dos texturas, que hacen la imagen en dos mitades o que le preguntan a la tarjeta gráfica qué se ve.
- Si el juego se para en una imagen que no se ha dibujado (un «Cargando…», el final de un fundido), se dibuja a los tres campos.
- También con el avance rápido y con el modo de bajo consumo del iPhone, donde ya se enseñaban 30.
- «Rendimiento» lleva `imagenesSinDibujar` por campo (0,5 en un juego a 60), `copiasSueltas`, `rematadas` y `ahorroNo`, por qué se han dibujado las demás.
- Al ahorrar batería, una imagen que llega unos milisegundos antes de tiempo ya no se pierde, la última antes de una pantalla quieta sale siempre y una vieja no puede salir detrás de otra más nueva (con dos hilos).

PlayStation 2. Los juegos que dibujan tan rápido como pueden (Los Simpson: Hit & Run) hacen con «Ahorrar batería» una imagen cada dos pantallas como mucho: 25 o 30 por segundo, sin ir más lentos. En el iPhone, según el registro del usuario de la v0.112.0, el hilo que más trabaja pasa así del 56 al 41 % de su tiempo. A los que esperan a la pantalla no se les toca.

Al cargar un estado en GameCube, la imagen anterior se queda hasta que se acaba la segunda: en algunos juegos salía una con basura.

PSP, de una revisión independiente de la v0.120.0:

- Una textura que el juego dibuja una sola vez con la pantalla quieta se perdía, y salía en negro (textos y fondos de menús de algunos juegos). Al no repintar la pantalla se dejaba de guardar en la memoria de la consola.
- Dos dibujos seguidos se unían aunque el primero no acabase en un triángulo entero, y las figuras del segundo salían rotas.
- La pantalla que se apaga y se vuelve a encender con la misma imagen ya no tarda unos refrescos de más.

Tres discos de prueba propios (`prueba-gc-ahorro.iso`, `prueba-psp-una-vez.iso` y la escena de PSP ampliada), que fallan con los núcleos anteriores, y prueba de navegador. Sin probar en el iPhone.

## 0.121.0 (24/12/2026)

Muchos menos datos para la tarjeta gráfica en PlayStation 2, novena versión del plan de la noche del usuario.

La tarjeta gráfica del iPhone guarda y vuelve a leer la imagen y la profundidad enteras cada vez que se corta una pasada de dibujo. Se ha atacado por los dos lados: que ocupen menos y que se corten menos pasadas. En Los Simpson: Hit & Run, con los guardados del usuario, de 194 a 15 MB por pantalla y de 19 a 3 pasadas, con la imagen idéntica punto por punto.

- Imágenes con las filas justas. Play! hacía todas las imágenes y las profundidades de 1.024 filas, aunque el juego use 448. Ahora tienen 128, 256, 512 o 1.024, según el recorte del juego, lo que enseña y lo que lee como textura, y crecen si hace falta más, con lo dibujado y lo que haya en la memoria de la consola (`PuchiFilas` y `PuchiCrecer`). Por imagen: Beyond Good & Evil, de 326 a 163 MB; Prince of Persia, de 100 a 50; Viewtiful Joe, de 88 a 39; Tales of the Abyss, de 65 a 27 y de 40 a 18. Un recorte de 0 a 2.047 (sin recorte, en la práctica) no la hace crecer: solo si algún dibujo llega más abajo de la fila 512 (`PuchiRevisarRecorte`).
- Texturas de 1.024 filas sobre una imagen de 512, muy habituales: la imagen solo crece si un dibujo lee de verdad las filas que faltan (`PuchiRevisarLarga`).
- Los reflejos de los coches de Los Simpson ya no copian la imagen. El juego dibuja cada pieza opaca, con su alfa como máscara, y la repite con el reflejo y la prueba de alfa de destino; para esa prueba se copiaba la imagen 16 veces por pantalla. Ahora el reflejo se dibuja entero y después se repasa la pieza solo donde la prueba falla (`PuchiRepasar`): el resultado es el mismo y no hay copias. Solo si las dos geometrías son idénticas y nada las separa; en otro caso, la copia de siempre.
- Colores equivocados en juegos que usan varias paletas a la vez: Play! recordaba cada paleta con el sitio en que la vio primero y podía dar a una textura la de otra. Ahora hay una tabla con la de cada sitio, que además evita recorrer 256 paletas en cada cambio (era el 12 % del tiempo de dibujo en la captura de Viewtiful Joe).
- Revisión independiente antes de publicar, con seis fallos corregidos. El más serio: el borrado de la profundidad pintando en su memoria se perdía si la imagen y la profundidad tenían distintas filas, porque WebGL no lo admite. También, el repaso con una textura que ya había cambiado o con triángulos repetidos, las copias entre imágenes con más filas que el origen y el borde de las texturas con recorte propio.
- Comprobado con las cinco capturas del usuario y 24 imágenes de sus tres guardados de Los Simpson: ni un punto distinto. Discos de prueba propios (`prueba-ps2-repaso.iso`, `prueba-ps2-filas.iso`, `prueba-ps2-borrado.iso` y `prueba-ps2-paletas.iso`; los dos últimos salen mal sin sus arreglos) y prueba de navegador. `scripts/reproducir_fotograma.mjs` admite `--alto-entero` y `--sin-repaso`, para comparar.
- Las dos cosas van con «Saltar dibujos repetidos», en Pantalla. «Rendimiento» lleva `repasos` y `crecidas`.
- Sin probar en el iPhone.

## 0.120.0 (24/12/2026)

Menos trabajo para la tarjeta gráfica en PSP, octava versión del plan de la noche del usuario.

- Los atributos de los vértices van guardados. PPSSPP decía en cada dibujo dónde empieza cada dato de sus vértices (hasta cinco órdenes) y activaba y desactivaba los que cambian. Ahora los vértices se cuentan desde el principio del búfer (la suma va en los índices, al copiarlos) y la app guarda un conjunto por cada forma de vértice (`PuchiVao` en `GLQueueRunner.cpp`). Los objetos con luz calculada por el procesador, que usan dos búferes, siguen como antes.
- Los parámetros de los sombreadores que no cambian no se mandan otra vez, y los dibujos seguidos con todo igual se unen en uno.
- Las imágenes repetidas no se vuelven a pintar. PPSSPP pintaba la pantalla en cada refresco, también en los juegos que hacen 30 imágenes por segundo: la mitad del trabajo de llevar la imagen a la pantalla, para enseñar lo mismo. Ahora solo cuando el juego enseña algo nuevo y, por si acaso, una de cada diez.
- Con una escena propia en 3D de 160 objetos (`prueba-psp-escena.iso`: cuatro formas de vértice, tres texturas, luces, niebla, mezclas y un marcador), de 1.862 órdenes a WebGL por imagen a 1.024, con la imagen idéntica punto por punto a la de antes. Prueba de navegador nueva que lo compara con el núcleo publicado.
- «Rendimiento» lleva `glDibujos`, `glFundidos` y `sinPintar`. `puchi_dibujo` quita las dos cosas, para comparar.
- Sin probar en el iPhone ni con juegos reales.

## 0.119.0 (24/12/2026)

Revisión de las versiones v0.114.0 a v0.118.0 (dos revisiones independientes) y menos esperas a la tarjeta gráfica en PlayStation 2, séptima versión del plan de la noche del usuario.

Nintendo 64:

- Fallos en partidas largas, desde la v0.32.0. Cada textura, sombreador o búfer que crea el juego lleva un número nuevo, y a partir del 1.024 el núcleo escribía fuera de una tabla, encima de otros datos suyos: errores distintos cada vez o la app cerrada. Reproducido empezando la cuenta más arriba (fallaban 5 de 7 arranques) y corregido: ya no usa la tabla, que además ocupaba 84 MB. Prueba de navegador nueva.
- Un borrado de color o de profundidad que GLideN64 pide de otra forma (`glClearBufferfv`) no hacía nada.
- Los filtros de una textura puesta en dos unidades a la vez se apuntan en las dos.

PlayStation 2:

- Trozos de lo dibujado usados como textura, sin pasar por el procesador. Beyond Good & Evil y Prince of Persia dibujan una imagen pequeña dentro de otra más grande y la usan como textura. No empieza donde la grande, así que Play! no la reconocía y la app la traía de vuelta de la tarjeta gráfica y la volvía a subir en cada imagen: en Safari, esperar a que acabe todo lo pedido (9,9 ms por campo en el registro del usuario de Beyond Good & Evil, contando otra lectura que sigue). Ahora se copia dentro de la tarjeta gráfica (`PuchiVentana` en `GSH_OpenGL`), con el mismo resultado.
- Lecturas que no hacían falta. Tales of the Abyss leía ocho trozos por imagen porque el dibujo se apuntaba una fila de más, justo donde empieza la memoria de la profundidad; además se escribían encima de ella y el desenfoque de las 32 primeras filas de la pantalla salía mal. Prince of Persia leía otro por el final de una textura pequeña. Y cada lectura esperaba tres veces a la tarjeta gráfica en lugar de una.
- La profundidad que el juego descarga (Beyond Good & Evil, un cuarto de pantalla por imagen) se lee solo en esas filas.
- Traductor del procesador principal (desde la v0.116.0): con dos bucles, uno dentro de otro, que se intercambian dos punteros, podía dar por buena la comprobación hecha para el otro puntero y escribir en otra parte. Con un programa propio que falla con la versión anterior; en Los Simpson: Hit & Run no llega a pasar.
- Porciones sin salir (v0.116.0): si al avanzar la consola entraba otro hilo del juego parado en la misma instrucción, se podía seguir con los registros del primero. Ahora se compara también el hilo.
- Comprobado con cinco capturas de tres juegos, con la copia nueva y sin ella (idénticas), y con un disco propio nuevo (`prueba-ps2-ventana.iso`). La memoria de los dos procesadores queda como con la v0.116.0 en los tres guardados de Los Simpson y es la misma que con Play! en las seis capturas de otros juegos.
- «Rendimiento» lleva `ventanas` y `ventanasUsadas`, y `ps2_ajuste(45, 0)` quita la copia nueva para comparar.

GameCube:

- La cola de órdenes de dibujo deja un margen antes de llenarse: con ciertas combinaciones, la última orden podía pasarse del final.

## 0.118.0 (24/12/2026)

Nintendo 64 con el dibujo en lotes, sexta versión del plan de la noche del usuario («nintendo 64 antes q psp»). Con una escena propia en 3D, de 1.117 llamadas a WebGL por campo a 218 y de 88 subidas a la tarjeta gráfica a 3, con la imagen idéntica punto por punto. En los registros del usuario, lo que frena a la Nintendo 64 en el iPhone es la tarjeta gráfica y no el núcleo: en Safari cada llamada cruza a otro proceso.

- `nucleos/n64/PuchiGlN64` (nuevo): las funciones de OpenGL que usa GLideN64 se cambian con macros en la capa de libretro por la que pasa. Las de estado solo apuntan lo que se quiere, y antes de cada dibujo va a la cola lo que cambia. Los vértices, los índices y las texturas se copian a memoria propia y una sola llamada a JavaScript lo manda todo cada 256 dibujos o al enseñar la imagen.
- Los dibujos seguidos sin ningún cambio de por medio se unen en uno: algo más de la mitad en la escena.
- Un conjunto de atributos por cada forma de vértice, preparado una vez. Antes, cada dibujo decía de nuevo dónde estaba cada dato de sus vértices.
- Comprobado con la escena y con la ROM de prueba, con y sin lotes: resolución x1, x1,5, x2 y x3, dibujo rápido, estados y reinicio. Diferencia 0 en todas las imágenes.
- ROM nueva `prueba-escena.z64` (`scripts/n64_escena.py` y `.s`), propia: cubos con texturas de varios formatos, niebla, luces, mezclas, recortes por alfa, dos texturas a la vez, rectángulos y un dibujo usado como textura. Es también la de la medida de los núcleos en GitHub.
- «Rendimiento» lleva en Nintendo 64 `glDibujos`, `glFundidos`, `glLotes`, `glOrdenes`, `glSubidas`, `glKb`, `msLotes` y `memMb`, por fotograma.

## 0.117.0 (24/12/2026)

Menos trabajo para la tarjeta gráfica en GameCube, quinta versión del plan de la noche del usuario. En dos carreras de F-Zero GX, entre un 23 y un 24 % menos de dibujos y entre un 22 y un 26 % menos de órdenes a WebGL por imagen (de 1.724 a 1.340 y de 1.607 a 1.192). En Safari cada orden cruza a otro proceso, así que ahí se va buena parte del tiempo de dibujo y del calor. La imagen es la misma que con la v0.116.0 en nueve estados y ocho capturas de seis juegos (F-Zero GX, Eternal Darkness, Mario Golf, Mario Power Tennis, Burnout y Twilight Princess); en F-Zero GX, algún punto cambia como mucho 12 niveles de 255, por el redondeo al dar la vuelta a los triángulos.

- Los dibujos que solo cambian la cara que se descarta se unen al anterior. F-Zero GX alterna entre descartar la de delante y la de detrás en uno de cada cuatro dibujos, y cada cambio partía el dibujo. Ahora siempre se descarta la de detrás y, cuando el juego pide la otra, a sus triángulos se les da la vuelta al preparar los índices (`BPStructs.cpp`, `IndexGenerator.cpp` y `RenderState.cpp` del parche).
- Las órdenes de estado se apuntan y solo van a WebGL las diferencias que ve cada dibujo (`PuchiCola.cpp`): los cambios que se deshacen antes de dibujar, la mezcla cuando no se mezcla o la cara cuando no se descarta ninguna ya no llegan. Antes solo se quitaban las repetidas.
- Los filtros y la repetición de cada textura van en la propia textura y no en un objeto aparte que había que enlazar en cada dibujo: de 155 a 28 enlaces por imagen en una carrera y de 189 a 89 en la otra. Si una textura se usa con varios, se queda con el que más se usa.
- Borrar una textura ya no obliga a mandar lo apuntado.
- El disco de prueba lleva un cuadro nuevo, con los cuatro tipos de triángulos y las dos caras.
- «Rendimiento» lleva `glOrdenes` (las órdenes por campo; sustituye a `glSaltadas`) y `glCaras` (los dibujos que ya no se parten por la cara). `gc_ajuste` 16 y 17 quitan las dos mejoras, para comparar.

## 0.116.0 (24/12/2026)

Menos trabajo para el procesador en PlayStation 2, cuarta versión del plan de la noche del usuario. Medido con el guardado de Los Simpson: Hit & Run y el motor de Safari en Linux, el código del procesador principal tarda alrededor de un 13 % menos (dos rondas). La memoria de los dos procesadores queda igual que la de Play! tras 40 campos en los tres guardados del juego (salvo un decimal por debajo de lo que representa la consola, que ya se redondeaba distinto) y en las seis capturas de otros juegos.

- Porciones e interrupciones sin salir del código traducido. El procesador trabaja a trozos de 4.800 ciclos (unas 1.200 veces por campo) y entre medias avanza el resto de la consola; además, Los Simpson tiene unas 550 interrupciones por campo. En los dos casos se deshacían todas las llamadas en marcha, unas 25, y se volvía a entrar en cada función por su dirección de vuelta, que acababa siendo otra copia del código. Ahora el resto de la consola y la interrupción se ejecutan ahí mismo y se sigue (`CPS2VM::PuchiPorcion`, `PuchiEe::Porcion`). También se sigue por las funciones que no vuelven a la primera (`LlamaDentro`). Las entradas al código traducido bajan de unas 16.000 a unas 4.200 por campo, las instrucciones que quedan en el intérprete, a menos de la mitad, y se traduce un 18 % menos de funciones.
- Funciones pequeñas en línea. De las 113.000 llamadas por campo, el 68 % son a funciones de 32 instrucciones o menos: se traducen dentro de quien las llama, sin dejar los registros en la memoria.
- Una sola comprobación para todos los accesos a la memoria con la misma base, en lugar de una por acceso.
- Pila: dentro de una región no se traduce código, que es lo que más gasta. Con el motor de Safari, el juego funciona con 320 KB de pila; un hilo del iPhone tiene 512.
- «Rendimiento» lleva `trPorciones`, las porciones por campo hechas sin salir.

## 0.115.0 (24/12/2026)

Arranque de PlayStation 2 más rápido y revisión de lo publicado de la v0.104.0 a la v0.114.0, dentro del plan de la noche del usuario. Tres revisiones independientes, una por zona, con 16 fallos encontrados y corregidos, los graves con una prueba que falla con el código anterior.

PlayStation 2:

- El traductor recuerda de una vez para otra qué código usa más cada juego, a qué memoria accede y a dónde van sus saltos (`PuchiEe::PonAprendido`, `SacaAprendido` y `Adelanta`). Antes, cada bloque pasaba 200 veces por el intérprete para aprenderlo, y todas las veces se aprendía lo mismo. Al abrir el juego donde se dejó o al cargar un estado, el código más usado se traduce de una vez y en pocos módulos. Con el guardado de Los Simpson: Hit & Run, los diez primeros campos interpretan 80 mil instrucciones en lugar de 1,2 millones, se crean 43 módulos de WebAssembly en lugar de 582 y los campos 10 a 60 van entre un 21 y un 31 % más rápidos con el motor de Safari en Linux.
- Lo aprendido va en la carpeta del disco (`aprendido-ps2.bin`, unos 200 KB en Los Simpson): direcciones y sumas, sin código del juego. Se guarda con cada estado, también el de salir, y se borra con el juego. Si la app se cerró al abrirlo, se empieza sin ello.
- El freno de imágenes (v0.110.0) para solo al hilo que ha enseñado la imagen. Con un cambio de hilo justo antes, podía parar a otro, como el del sonido.
- Las texturas en un formato de profundidad vuelven a ir por el camino de Play! (v0.114.0: se quedaban sin textura y podían salir en negro), una textura que no empieza en una página marca también la última que toca, y cargar un estado a mitad de una subida de 24 bits no la desplaza.
- «Rendimiento» lleva `trSabidos` y `trAdelantadas`.

GameCube:

- Código que carga el propio juego (v0.113.0, Mario Golf y Mario Power Tennis): una traducción que llegaba tarde, cuando el juego ya había cambiado ese trozo, se ponía en el nuevo con casillas que ya eran de otras funciones. Una función podía acabar llamándose a sí misma y cerrar el juego. Cada trozo lleva ahora su número.
- Al poner el ejecutable se recorría la memoria entera y se creaban las páginas del mapa de toda la RAM: 25 MB de más, y se pedía traducir código que solo se ejecuta una vez.
- Al traducir otra vez el ejecutable (hasta doce veces en esos juegos), la traducción anterior se quedaba entera en la memoria. Ahora ocupa su sitio.
- Las funciones del ejecutable que solo llama código cargado por el juego se comparan con la memoria antes de ponerlas y se vigilan después. Un trozo que cambia antes de traducirse se vuelve a copiar, y una respuesta a una petición antigua ya no deja sin traducir el código nuevo.
- Relieve sin tangentes: se manda la luz que lee de verdad el sombreador (v0.114.0).

PlayStation y la app:

- «Empezar desde el principio» volvía a cargar el estado con el que se había abierto el juego, si se abrió con uno guardado.
- Modo tele en alta resolución: el arreglo de los colores malos se deshacía al pulsar un botón, porque las fotos para volver atrás llevaban los mismos.
- Si falla la apertura en alta resolución, las texturas se sueltan de la tarjeta gráfica antes de probar otra vez.
- Nintendo 3DS con «Solo una» y la pantalla de arriba: la palanca derecha vuelve a ser la palanca C.

## 0.114.0 (24/12/2026)

Menos trabajo para la tarjeta gráfica en PlayStation 2 y GameCube, dentro de lo prioritario para el usuario (bajar el consumo). Medido con sus estados y capturas en el banco de pruebas, con la imagen idéntica; en el iPhone, sin medir.

PlayStation 2:

- La tarjeta gráfica del iPhone dibuja por pasadas: cada vez que se corta una, guarda en la memoria la imagen y la profundidad enteras y las vuelve a leer, unos 10 MB. En Los Simpson: Hit & Run había de 104 a 153 pasadas por imagen, casi todas porque el juego vuelve a subir sus texturas al mismo sitio justo antes de cada dibujo y Play! escribía encima de la que se acababa de usar. Ahora cada textura se busca por su contenido (`PuchiTexturas.h`): si ya se ha visto, se usa la que hay, y si es nueva va a una textura libre. Quedan de 9 a 19 pasadas por imagen, y las texturas que se suben pasan de más de cien por imagen a casi ninguna. En Viewtiful Joe, de 47 a 17.
- La copia de lo dibujado para la prueba de alfa de destino (los reflejos de los coches de Los Simpson, 16 por imagen) lleva solo el trozo que toca cada dibujo, y va en la cola de órdenes con las demás.
- Se guardan como mucho 64 MB de texturas. El interruptor «Saltar dibujos repetidos» apaga también esto.
- «Rendimiento» lleva `texIguales`, `texVistas`, `texSubidas`, `texGuardadas` y `texKb`. Disco de prueba propio, `prueba-ps2-mismo-sitio.iso`.

GameCube:

- De los parámetros de los sombreadores se manda solo lo que lee cada dibujo. Dolphin declara unos bloques comunes de 4 y 1 KB con las matrices, las luces y los registros de la consola, y se mandaban enteros en cuanto cambiaba algo, aunque el sombreador no lo leyera. En una carrera de F-Zero GX, de 1.736 a 495 KB por campo; en Twilight Princess, de 1.802 a 666.
- «Rendimiento» lleva `kbSubidos`, `msLotes` (lo que se tarda en pasar las órdenes a WebGL) y `msEntrega` (en entregar la imagen).

## 0.113.0 (23/12/2026)

GameCube: Mario Power Tennis y Mario Golf iban muy lentos porque casi todo su código lo hacía el intérprete de Dolphin (estados y ejecutables del usuario, medidos en el banco de pruebas).

- Los dos llevan el programa entero en una sola sección que también tiene datos, y al arrancar mueven o tapan una parte. La app comparaba esa sección con la memoria, veía que no era igual y no traducía nada. Ahora distingue las páginas de código de las de datos, reconoce el ejecutable aunque falte una parte y traduce el código que el juego carga por su cuenta, también cuando salta a una función que la app no conocía.
- Solo se vigila por si cambia el código que está traducido. Si el juego lo cambia, o se carga un guardado con otro código en ese sitio, se vuelve a traducir desde la memoria en lugar de dejarlo todo en el intérprete para el resto de la partida.
- En el banco de pruebas, con sus ejecutables, más del 95 % del procesador de Mario Golf va ya en código traducido. Al abrir tarda unos segundos en llegar ahí, porque parte de las funciones se descubren jugando.
- Mario en negro en Mario Golf: el juego pone a 0 el alfa de donde lo va a dibujar, y en WebGL quedaba el del dibujo anterior. Con la captura del usuario, sale como en el dibujo de referencia de Dolphin. El disco de prueba lo comprueba.
- Triángulo negro de Mario Golf: su rutina de vértices, escrita a mano, deja la matriz en registros de una llamada a la siguiente, y el código traducido los daba por perdidos. Esas rutinas se reconocen y lo dejan todo en la memoria. La prueba nueva falla con el traductor anterior.
- «Rendimiento» lleva `trNuevas`, `trLotesNuevas`, `trSueltos` y `alfaSinPoner`, y la primera medida, `extGl`: las extensiones de WebGL que tiene el iPhone.

Seguir donde se dejó: si la imagen no se mueve en 8 segundos de juego y se han pulsado tres botones, la app avisa y ofrece empezar desde el principio. Burnout tenía guardado un punto ya parado y volvía a él cada vez que se abría.

PlayStation 2: un juego que no espera a la pantalla, como Los Simpson: Hit & Run, se quedaba en una imagen de cada dos con más de medio procesador libre (registro del usuario). La app calculaba que hacerlas todas costaría el doble, y en ese juego cuesta un 37 % más. Además, un parón suelto, como el de girar el iPhone, ya no quita imágenes; y si al volver a hacerlas todas no se llega, tarda más en probar otra vez.

«Juego abierto» dice en `reanudar` si de verdad se ha abierto en el punto donde se dejó.

## 0.112.0 (23/12/2026)

PlayStation 2: menos trabajo del procesador al jugar y al entrar en una zona nueva, dentro de lo que el usuario ha puesto como prioritario (bajar el consumo). Medido con el guardado de Los Simpson: Hit & Run, en 500 pantallas de juego y con el motor de Safari en el banco de pruebas:

- El código traducido ocupa 12 MB en lugar de 33 y se reparte en unos 650 módulos en lugar de 5.275. Traducirlo cuesta 2 segundos en lugar de 5,2, y las primeras 50 pantallas van de 165 a 115 ms cada una. La velocidad cuando ya está todo traducido sube menos.
- Lo que un juego calcula en la otra unidad vectorial (la VU0) y las llamadas al sistema de cada momento se hacen sin salir del código traducido. Antes, cada una deshacía toda la cadena de llamadas del juego: en Los Simpson, unas 1.700 veces por pantalla, sobre todo en sus matrices.
- Mismo resultado que antes en 2.700 programas al azar, en seis capturas de juegos (idénticas a Play!) y en tres programas nuevos del banco: un microprograma dentro de una función, uno que no cabe en una porción y dos hilos que se despiertan uno a otro.
- «Rendimiento» lleva `trModulos`, los módulos nuevos de cada tanda.

GameCube: Burnout no arrancaba (estado del usuario).

- El hilo principal del juego estaba parado para siempre en la espera del sistema, con su pila estropeada. El traductor no guarda los registros que el código ya no va a leer y, en esa espera, uno de ellos es el puntero de la pila (r1). Si el tiempo de la consola se acababa justo ahí, la interrupción siguiente usaba el valor de antes y escribía encima de lo que el hilo iba a leer al volver.
- Pasa desde la v0.95.3, no solo en este juego, y según el momento: puede explicar otros juegos de GameCube que se quedaban parados. Ahora r1, r2 y r13 se guardan siempre.
- Con el estado reparado a mano, el juego sigue y llega a su aviso de la tarjeta de memoria. La prueba nueva falla con el traductor anterior. El punto guardado en el iPhone ya está estropeado: hay que arrancar el juego desde el principio.

PlayStation en alta resolución: Xenogears con el personaje y las letras de la brújula con otros colores (estados y captura del usuario).

- Con esos estados, aquí sale bien. En la captura, esas paletas tienen justo un trozo de la textura que el juego manda detrás de una copia. Es lo que sale si la tarjeta gráfica hace lo que se le manda antes que una copia ya pedida, y con una tarjeta que lo hace a propósito se repite igual. Las copias ya se hacían dibujando (v0.110.0); ahora, también los datos que manda el juego, así que van en su orden. Falta verlo en el iPhone.
- La app comprueba además las paletas que se están usando. Si una no es la que ha mandado el juego, repite la memoria de vídeo entera y lo apunta: «colores que no cuadran en la tarjeta gráfica» y `glPaletas` en «Rendimiento».
- Si el iPhone retira la tarjeta gráfica justo al preparar una textura, el juego sigue con otra. Antes se paraba con un aviso.

## 0.111.0 (23/12/2026)

Los tres puntos pedidos por el usuario: el mando para juegos de rol en Saturn y Dreamcast, la palanca derecha del mando como lápiz en la DS y la 3DS, y seguir bajando el trabajo de la PlayStation 2.

Mando para juegos de rol en Saturn y Dreamcast (Menú, Mando, por juego):

- Dreamcast, como la PlayStation: los cuatro botones en su sitio, el de aceptar grande (A por defecto, o B), «Correr» con B, A o X y el menú con Y, X o Start.
- Saturn, con sus seis botones: A o C grande para aceptar, B debajo, el de menú arriba (X, Y, Z o Start) y los demás alrededor. «Correr» con B, X, Y o Z.
- Con una o dos manos y en las dos orientaciones, sin que nada se pise ni tape la imagen.

La palanca derecha como lápiz (DS y 3DS, con un mando Bluetooth o enganchado al iPhone):

- Al moverla sale un cursor en la pantalla táctil. Se toca con el gatillo derecho o pulsando la palanca, y manteniendo se arrastra. A los 4 segundos sin usarlo se va, y esos dos botones vuelven a hacer lo de siempre.
- Vale en todas las disposiciones de las dos consolas, también en la miniatura de la DS.
- «Palanca derecha como lápiz» en Menú, Mando, por juego, activado. En la 3DS sustituye a la palanca C: se quita en los juegos que la usan.

PlayStation 2:

- Lo que un juego manda a dibujar iba dato a dato en tres sitios: al desempaquetarlo (VIF), al repartirlo (GIF) y al convertir los vértices (GS). Lo habitual va ahora por bloques. Con el guardado de Los Simpson: Hit & Run, el procesador de la consola pasa de 50 a 45 ms por pantalla en el banco de pruebas, y mandar los dibujos a la tarjeta gráfica cuesta entre un 3 y un 10 % menos. Mismo resultado con 80.000 paquetes al azar por cada camino y con las capturas de siete escenas.

Publicación: las pruebas de navegador en GitHub instalan solo el navegador, sin los tipos de letra de Ubuntu. La v0.110.0 no llegó a publicarse porque esa descarga tardó 16 minutos: lo suyo llega con esta versión.

## 0.110.0 (23/12/2026)

PlayStation 2 con menos trabajo, a partir de los guardados del usuario de Los Simpson: Hit & Run (SLES-51897), que tardaba unas cuatro veces lo que dura cada pantalla. En el ordenador de pruebas, con su guardado rápido, de unos 150 a unos 80 ms por pantalla, y a unos 45 con una imagen cada dos pantallas. Aún le falta: el objetivo son 20.

- El juego no espera a la pantalla y hacía dos imágenes en cada una: la mitad de su trabajo no se veía nunca. La app cuenta ahora las imágenes que hace de más cada juego y, si son muchas durante unos segundos, no le deja empezar la siguiente hasta la pantalla que toca. Si aun así el iPhone no llega, una imagen cada dos pantallas (25 o 30 por segundo) o, como mucho, cada tres. Estos juegos miden el tiempo que pasa, así que no van a cámara lenta.
- A los juegos que esperan a la pantalla no se les toca: con cuatro de los capturados, la memoria queda idéntica.
- Ajuste por juego en Pantalla, «Imágenes por segundo»: Automático (por defecto), Todas o La mitad.
- Traductor del procesador principal: las interrupciones y la BIOS imitada van también traducidas. En Los Simpson, el código que abre y cierra las interrupciones iba siempre en el intérprete.
- Subidas de texturas a la memoria de la consola por filas: en 32, 8 y 4 bits, entre 2 y 8 veces más rápidas.
- «Rendimiento» lleva `imagenesJuego` (por segundo), `imagenesDeMas` y `pasoImagen`.
- Disco de prueba propio que no espera a la pantalla (`prueba-ps2-sin-esperar.iso`).

PlayStation en alta resolución: el menú de Xenogears, con el registro del usuario de la v0.109.0 (que ya enseñaba la imagen normal en su lugar).

- El juego copia la escena de un sitio a otro de la memoria de vídeo y la oscurece encima. La app hacía esa copia con `blitFramebuffer`, y en el iPhone lo que se dibuja justo después en el mismo sitio no llega a verse: la escena salía sin oscurecer hasta que la app rehacía la imagen. Las copias se hacen ahora dibujando. La imagen es idéntica en 400 fotogramas de tres escenas, y con ese defecto imitado aquí, el código anterior da el fallo del registro y el nuevo no. Sin confirmar en el iPhone.
- Las fotos para volver atrás en el modo tele se copian igual.

## 0.109.0 (23/12/2026)

PlayStation en alta resolución: Xenogears seguía fallando en el menú del juego con las texturas en HD (registro del usuario con la v0.108.0). Lo que dice el registro:

- El iPhone no se lleva la tarjeta gráfica, que era la sospecha de la v0.108.0. El juego va a su velocidad.
- En el menú, la imagen en alta resolución no se parece a la normal: tiene luz en 64 a 74 de 192 puntos, y la normal, en 174 a 183. La app lo notaba cada pocos segundos y rehacía la imagen a la vista del usuario, y esos arreglos también se veían como saltos.
- Sus guardados son de la habitación y no del menú, y no se ha podido reproducir aquí. Con un pack de prueba igual que las texturas originales y órdenes al azar, la imagen sale siempre bien.

Cambios:

- Mientras la imagen en alta resolución no cuadre, se enseña la normal, que el juego dibuja siempre por debajo. Los arreglos se hacen sin que se vean, y la de alta resolución vuelve tras varias comprobaciones buenas seguidas. Si falla a menudo, tarda cada vez más en volver.
- La comprobación usa la media de 300 partes de la imagen y no puntos sueltos, y mira las dos imágenes que alterna el juego (antes, casi siempre la misma). En una escena que sale bien, la diferencia baja de 0,19 a 0,03, así que ya no hay avisos por error. Se hace cuatro veces por segundo.
- Transparencias del pack como en DuckStation, con el que se preparan estos packs. En las texturas normales, lo que no llega a la mitad de opaco es transparente; antes se dibujaba opaco y podía tapar lo de debajo. En las que llevan «STP» en el nombre, lo que no es del todo opaco es semitransparente. Es un fallo real y puede ser la causa del menú, sin confirmar.
- La primera vez que la imagen no cuadra, la app guarda en la memoria del iPhone lo que se estaba dibujando y lo añade a «Enviar los estados de este juego». Con eso se puede repetir el fallo fuera.
- «Capturar fotograma» en el menú del juego, también en PlayStation con el dibujo en alta resolución.

## 0.108.0 (23/12/2026)

PlayStation en alta resolución, a partir de los estados de Xenogears del usuario, que se le queda en negro al abrir el menú del juego con las texturas en HD:

- En su guardado, el juego seguía en la habitación, con la imagen normal, y lo que había en la pantalla era un fotograma viejo: el final del fundido de entrada al menú. Es decir, el juego iba bien y la imagen en alta resolución había dejado de llegar. Encaja con que el iPhone se lleve la tarjeta gráfica del juego. No se ha podido reproducir aquí con su caso.
- Memoria de la tarjeta gráfica: al cerrar o reabrir un juego en alta resolución, Safari no soltaba lo que ocupaba (unos 145 MB con un pack) hasta que pasaba su recolector, y se iba sumando con cada reapertura. Ahora se borra todo al cerrar y el hilo del juego se termina, como ya se hacía en las consolas grandes. También en Nintendo 64.
- Las texturas del pack empiezan ocupando 32 MB en lugar de 128, y crecen solo si hacen falta.
- Si el iPhone se lleva la tarjeta gráfica con el juego en marcha, la app sigue al momento con otra, con las mismas texturas y sin reabrir el juego. Si se la vuelve a llevar seguido, quita el pack y, por último, vuelve al dibujo de siempre.
- La comprobación de cada segundo ya no busca solo el negro: compara la imagen que se ve con la del dibujo de siempre, así que también nota una imagen que se ha quedado parada y una tarjeta gráfica que no contesta. Los remedios, en este orden: rehacer la imagen, otra tarjeta gráfica, sin pack y el dibujo de siempre.
- El registro dice qué texturas del pack se estaban viendo cuando la imagen no cuadra, y cuántas son negras o transparentes enteras.
- Con la imagen en alta resolución, «Enviar registro» ya dice si la imagen cambia (`distintasSeg`), y el punto donde se dejó no se guarda si el juego está parado, como en el dibujo de siempre.

Traductor de PlayStation: si el programa del juego se estrella (una excepción detrás de otra), el fotograma se acaba igual. Antes, la app se quedaba parada.

## 0.107.0 (23/12/2026)

PlayStation en alta resolución, a partir de una partida de Xenogears que se quedó en negro al volver al menú con el juego en marcha:

- Una vez por segundo, la app compara una muestra pequeña de la imagen que se ve con la del dibujo de siempre, que va por debajo y es la que manda. No frena el juego: la muestra se recoge unos fotogramas después.
- Si la que se ve está en negro y la otra no, la rehace desde la memoria de vídeo de la consola. Si sigue, quita las texturas del pack hasta que se vuelva a abrir el juego. Y si aún sigue, reabre el juego en el mismo punto con el dibujo de siempre. Todo solo y con un aviso.
- El registro guarda qué estaba dibujando el juego en ese momento, para encontrar la causa, que sigue sin conocerse. «Rendimiento» lleva los puntos con imagen de los dos dibujos (`glClaros`).

GameCube:

- El código traducido de cada juego ya no se tira con cada versión de la app, solo cuando cambia algo de la GameCube. Esta versión sí cambia, así que la primera vez se traduce de nuevo.
- Al abrir un juego, los sombreadores propios de Dolphin se piden todos juntos y no de uno en uno. Con la compilación en paralelo del iPhone imitada en el navegador de pruebas, de 1,2 a 0,2 segundos.
- El cargador del disco del juego tarda menos: los eventos de la consola se miran cada 256 instrucciones y no en cada una.
- Las funciones muy grandes del juego se traducen en trozos. Safari no optimiza del todo las que pasan de 100.000 bytes, y las de la física de F-Zero GX pasaban. El código traducido de una carrera ocupa un 23 % menos.
- El registro dice cuántas instrucciones ha hecho el cargador del disco y cuándo está listo el sonido.

## 0.106.0 (23/12/2026)

Revisión de las versiones v0.95.0 a v0.104.0, segunda parte: PlayStation 2 y GameCube. Dos revisiones independientes, con cada fallo comprobado con un programa propio antes de arreglarlo.

PlayStation 2:

- Kingdom Hearts II, en sus versiones americana y japonesa Final Mix, se paraba con un error en el jefe del nivel de Tron: faltaba una función que ese juego necesita. Lo mismo les pasaba a los juegos que leen o escriben la tabla de memoria virtual de la consola.
- Un juego que espera a la pantalla mirando un registro gastaba en ello todo el tiempo de procesador: hasta 19 ms por fotograma, y ahora 0,15. Menos calor y más margen. Venía de la v0.96.0.
- Un juego que abre las interrupciones solo un momento podía quedarse colgado.
- Una variable pegada al código de una función hacía que esa función se volviera a preparar en cada escritura, y fuera siempre por el camino lento.
- La raíz inversa de un número negativo o de cero daba un valor equivocado (objetos o luces mal un momento).
- Tarjeta de memoria: si el juego borra su partida para escribir la nueva, ese instante ya no se guarda como partida vacía.
- Banco nuevo con un programa por fallo (`nucleos/ps2/banco/casos.cjs`).

GameCube:

- La consola perdía algo de tiempo cada vez que el código traducido tocaba el hardware con un evento cerca: los relojes del juego y el sonido podían desajustarse un poco.
- Una variable copiada justo después de leer un puntero nulo se guardaba a cero.
- El código de los módulos que el juego quita (al salir de una carrera, por ejemplo) se quedaba en la memoria del iPhone, unos 30 MB cada vez.
- Si iOS retira la tarjeta gráfica con el dibujo en otro hilo, la app lo detecta y lo dice.
- Código traducido con menos instrucciones: dar la vuelta a los bytes cuesta 5 en lugar de 7, y comprobar una dirección también cuesta menos. En una carrera de F-Zero GX grabada, de 58,6 a 50,4 millones de instrucciones de ARM por campo (un 14 % menos), con el mismo resultado.
- El registro dice en qué se va el tiempo al abrir un juego: consola preparada, dibujo preparado y juego cargado.

## 0.105.0 (23/12/2026)

Revisión de las versiones v0.95.0 a v0.104.0, primera parte: la app y la PlayStation. Dos revisiones independientes, con cada fallo comprobado antes de arreglarlo.

PlayStation:

- Texturas en HD: mientras se preparaba una imagen nueva se veía en su sitio un trozo de otra. Ahora se ve la textura del juego hasta que está lista.
- Texturas en HD: tras corregir la imagen en el modo tele, algunas dejaban de reconocerse; si uno de los dos hilos que las preparan se caía, las que tenía pedidas no llegaban nunca; y un nombre del pack con el tramo de la paleta al revés hacía leer fuera de sitio.
- En alta resolución: una pieza que lee como textura la misma zona en la que dibuja salía mal, y las copias y rellenos que dan la vuelta por el borde de la memoria de vídeo se cortaban. Lo que un juego protege contra escritura se guarda y se recupera en el modo tele y al cargar un estado.
- Si la tarjeta gráfica falla al sacar una foto del modo tele, el juego sigue sin adelantar la imagen en lugar de pararse.
- Traductor: una dirección que no se ha podido traducir se vuelve a intentar más adelante, por si el juego ha cargado ahí otro código.
- Banco de pruebas nuevo del dibujo (`nucleos/psx/banco/dibujo.mjs`): órdenes al azar a la tarjeta gráfica, comparadas con el dibujo por software.

La app:

- «Borrar partida y estados» pide confirmación y guarda antes una copia de la partida. Bastaba un toque, con unos segundos para deshacerlo.
- «Juntar los discos» deja aparte los que tienen un pack de texturas, que se perdía al juntarlos.
- Al quitar un pack de PlayStation, el juego vuelve al dibujo de antes si lo cambió la app al ponerlo. Sustituir un pack, o poner uno de otra versión, se pregunta también al elegir el juego de la lista.
- «Volver a la biblioteca» tras un fallo del emulador limpia lo que la app usa para saber si se cerró sola.
- Textos corregidos en el mando Bluetooth, la resolución de PlayStation, la búsqueda en la vista de consola y los avisos de los packs.

Registro:

- GameCube: «Rendimiento» lleva `paronMax`, con el campo y la causa del parón más largo, y «Enviar registro de esta partida» incluye los pasos del arranque con su tiempo.

## 0.104.0 (23/12/2026)

Packs de texturas en HD en PlayStation, los de DuckStation, pedidos por el usuario para Xenogears.

- El pack se añade desde la biblioteca de PlayStation («Texturas en HD»), con «+», desde las opciones del juego o en Menú, Pantalla: un .zip, un .rar o un .7z, tal como se descarga. Va en la carpeta del disco, no toca la partida ni los estados, y se quita desde las opciones del juego para recuperar el espacio.
- Al ponerlo, el juego pasa al dibujo «En alta resolución», que hace falta para verlo. En Menú, Pantalla, un interruptor quita y pone las texturas en el mismo punto.
- Las imágenes se buscan como en DuckStation: por la suma de lo que el juego manda a la memoria de vídeo o de un trozo de la página de texturas, y la de su paleta. Con los estados de Xenogears del usuario y los 26 nombres que enseña el resumen de su pack, coinciden 4 texturas y 9 paletas, de los dos tipos.
- Se preparan en dos hilos aparte y se guardan por bloques de 64 x 64 puntos en la tarjeta gráfica (128 MB como mucho). Mientras una no está lista, se ve la del juego.
- Cada estado de PlayStation lleva desde ahora qué ha mandado el juego a la memoria de vídeo, también sin pack: al cargarlo, las texturas vuelven al momento. Con un estado de antes, vuelven según el juego las manda otra vez.
- Lo que el juego dibuja en la memoria de vídeo no toma nunca una imagen del pack.
- Copias largas (packs y discos): la pantalla no se apaga mientras duran. Antes de copiar un pack se mira si cabe, y los restos de un intento cortado se borran al volver a intentarlo.
- Los discos de un mismo juego de PlayStation llevan códigos distintos: el pack no avisa de que es de otra versión por eso.
- «Mirar un pack» deja su sitio al botón de añadirlo.
- «Rendimiento» lleva `hdPuestas`, `hdPendientes`, `hdImagenes`, `hdMs`, `hdFallidas` y `hdFallo`.
- Pack de prueba propio (`scripts/psx_texturas.py`), pruebas unitarias y prueba de navegador con estados, con el modo tele, quitando las texturas y quitando el pack. Con cuatro escenas de Xenogears y un pack hecho con sus mismas texturas ampliadas, la imagen sale igual que sin él, salvo el suavizado de los bordes.

## 0.103.0 (23/12/2026)

PlayStation en alta resolución, dibujada con la tarjeta gráfica del iPhone. Es la base de los packs de texturas.

- En Menú, Pantalla, «Dibujo de PlayStation»: «El de siempre», que sigue siendo el de por defecto, o «En alta resolución» (en pruebas), con la resolución de x1 a x4 (de 320 x 240 a 1280 x 960). Es por juego y se nota al cerrar el menú, en el mismo punto.
- El núcleo sigue dibujando como siempre, y eso es lo que ve el juego y lo que se guarda en los estados. Además apunta cada orden de dibujo y la app la repite con WebGL 2 a más resolución. Los bordes de las figuras en 3D salen lisos; las texturas son las del juego.
- También con el modo tele: al corregir la imagen adelantada, el dibujo vuelve atrás con la consola.
- Comparado con el dibujo de siempre en cuatro escenas de Xenogears, en una escena propia y con miles de órdenes al azar: rectángulos, texturas planas, rellenos y copias salen iguales; los polígonos cambian en los bordes y en algún punto de la textura.
- Si WebGL 2 falla al abrir, se usa el dibujo de siempre.
- «Juego abierto» lleva `resolucion` con `grafica-x2` y «Rendimiento», `glMs`, `glDibujos`, `glPiezas` y `glEscala`.
- Disco de prueba propio (`scripts/psx_dibujo.s`) y pruebas de navegador a x1 y a x3, con estados y con el modo tele.

## 0.102.0 (23/12/2026)

PlayStation 2: tirones más cortos la primera vez que se entra en una zona o empieza algo nuevo.

- Al medir esos tirones con capturas de juegos, la mayor parte no estaba en traducir el procesador principal, sino en crear módulos de WebAssembly: cada uno espera su turno mientras Safari optimiza el resto, y Play! creaba uno por cada trozo de código del segundo procesador (el IOP: sonido, disco y mandos) la primera vez que se ejecutaba. De 455 a 565 módulos por escena, 290 a 383 eran suyos, y casi todos de código que se usa unas pocas veces.
- Ahora ese código se interpreta y solo se compila lo que se repite más de 100 veces. En las capturas, de 251 módulos a 39 y de 455 a 74.
- El primer fotograma de una escena, con el motor de Safari en Linux: de 477 a 227 ms, de 701 a 465, de 551 a 291 y de 339 a 163. En la quinta captura, donde lo que pesa es la geometría, casi igual: de 582 a 546.
- Mismo resultado: unos 25.000 bloques al azar comparados con Play!, sin ninguno distinto, y las cinco capturas con la memoria idéntica.
- Descartado, tras medirlo: guardar el código traducido entre sesiones y juntar varias regiones del procesador principal en un módulo. Lo que cuesta es crear los módulos, y eso habría que repetirlo igual.
- «Rendimiento» lleva `iopCompilados`.

## 0.101.0 (23/12/2026)

Disposición en horizontal aprovechando los bordes en todas las consolas (petición del usuario, a partir de una captura de la PSP), menos trabajo del procesador en cuatro consolas y primer paso para los packs de texturas de PlayStation.

En horizontal, sin mando
- La app sabe a qué lado queda la isla del iPhone. En el otro lado, los controles llegan casi al borde de la pantalla; en el suyo, la cruceta y los botones la rodean por debajo.
- Con eso, L, R, las herramientas, el menú, Select y Start quedan fuera de la imagen en todas las consolas, y la cruceta y los botones también en casi todas. En Game Boy Advance, la cruceta tapaba 57 puntos de la imagen y ahora 11 como mucho. En PSP, la mitad que antes.
- Select y Start, rectos, debajo de la cruceta y de los botones.
- Nintendo 3DS con «Grande y pequeña»: L, R, el menú y las herramientas van en la franja libre de arriba; antes tapaban la imagen. Con «Solo una», a los lados.
- Comprobado con las tres medidas de botones, los mandos para juegos de rol, de seis botones y de recreativa, las disposiciones de DS y 3DS, y «Girar la pantalla»: nada se pisa y nada queda debajo de la isla. En vertical no cambia nada. Los botones que hayas movido a mano se quedan donde los dejaste.

Menos trabajo del procesador
- El ahorro de la v0.100.0 en GameCube (direcciones cortas en el código traducido) llega a PlayStation, PlayStation 2, PSP y Dreamcast. En GameCube se probó a llevarlo a todos los accesos a la memoria y no ahorra nada (58,6 millones de instrucciones por campo de carrera frente a 58,7, contadas sin las comprobaciones de límites), así que se queda como estaba.
- El resultado es el mismo: programas al azar comparados con el intérprete de cada consola, y capturas y estados de juegos con la misma memoria.
- Contado con el motor de Safari para ARM y una captura de Tales of the Abyss, el procesador de PlayStation 2 ejecuta un 6 % menos de instrucciones. En las demás consolas no está medido: en un ordenador no se nota, porque el coste es propio del procesador del iPhone.

PlayStation, texturas en HD
- La app aún no dibuja los packs de DuckStation. En la biblioteca de PlayStation, «Texturas en HD» mira un pack (.rar, .7z o .zip) sin copiarlo y dice qué lleva, para copiarlo en el chat y ajustar la app a él. No toca el juego ni su partida.

## 0.100.0 (23/12/2026)

Packs de texturas de PSP en .rar y .7z, y el botón a la vista (petición del usuario). Menos trabajo del procesador en GameCube, en el juego y en el dibujo.

PSP, texturas en HD
- El pack se añade tal como se descarga: .zip, .rar o .7z. Los .rar y .7z se descomprimen una vez al añadirlos, por trozos, y sus imágenes se guardan junto al juego. Aquí, un .7z de 360 MB tarda 13 segundos.
- En varias partes («.part1.rar», «.r00», «.7z.001»), eligiéndolas todas a la vez. Si falta una, lo dice.
- «Texturas en HD» en la biblioteca de PSP: se elige el juego y después su pack. También dentro del juego, en Menú, Pantalla, sin salir: al cerrar el menú, el juego sigue en el mismo punto con las texturas puestas. Sigue en las opciones de cada juego y con «+».
- Con «+» y varios juegos de PSP, la app pregunta a cuál va el pack; antes mandaba a buscarlo.
- Un fichero con contraseña, dañado o que no lleva texturas de PSP se rechaza con su motivo.
- Los abre libarchive (licencia BSD), con un parche propio para los .rar de antes en modo sólido. Todo se comprueba con la suma de cada fichero.

GameCube
- El código traducido del juego usa direcciones cortas para los registros y la memoria de la consola. En un campo de la carrera de F-Zero GX, el iPhone ejecuta unos 74 millones de instrucciones en lugar de 85 (un 13 % menos), contadas aquí con el motor de Safari para ARM. El resultado es el mismo, byte a byte, en dos campos grabados.
- El procesador prepara los vértices y reconoce las texturas con instrucciones de 128 bits. En la carrera de F-Zero GX, el hilo que dibuja pasa de unos 6,1 a 4,5 ms por fotograma en el navegador de pruebas, sin contar lo que tarda la tarjeta gráfica.
- La imagen es idéntica, punto por punto, en cinco carreras de 90 fotogramas y en siete grabaciones, también al cargar estados guardados con versiones anteriores.

## 0.99.1 (23/12/2026)

Modo tele de la PlayStation con una sola consola, pedido por el usuario para que el iPhone se caliente menos.

- Hasta ahora, «Adelantar la imagen» movía dos PlayStation a la vez: la del juego y otra unos fotogramas por delante. Ahora hay una sola, que va por delante y sabe volver atrás: cuando se toca un botón, vuelve al momento de verdad y rehace los fotogramas adelantados.
- Medido con diez partidas de Xenogears y seis fotogramas de adelanto, junto con el traductor de la v0.99.0: de unos 12 ms de trabajo por imagen a entre 0,7 y 2,2, según la escena. Al pulsar un botón, de unos 40 ms a entre 6 y 17.
- Volver atrás no carga un estado, que le diría al juego que la tarjeta de memoria es nueva y cortaría la voz del disco: es una copia exacta de la consola (`nucleos/psx/Foto.*`). Hacer unos fotogramas, volver y repetirlos da la misma memoria, imagen y sonido, byte a byte.
- La imagen adelantada es punto por punto la que sale después, también al doble de resolución y con adelantos de 1 a 15 fotogramas.
- Lo que se guarda es siempre lo que ha pasado de verdad: antes de guardar la partida o un estado, de cargar otro, de cambiar de disco o de tocar los trucos, la consola vuelve a su sitio. La tarjeta de memoria y los trucos vuelven atrás con ella.
- Ya no se abre una segunda consola: activar el modo en mitad de un juego es inmediato y ocupa menos memoria.
- Neo Geo y las consolas de cartucho siguen con dos: mover la segunda les cuesta muy poco.
- Registro: «Imagen adelantada para la tele» y «Rendimiento» llevan `unaConsola`.

## 0.99.0 (23/12/2026)

Traductor propio del procesador de la PlayStation, pedido por el usuario para que el iPhone se caliente menos, sobre todo en el modo tele.

- El código del juego se traduce a WebAssembly por trozos, según se repite, en lugar de leerse instrucción a instrucción (`nucleos/psx`). Es el mismo camino que ya siguen GameCube, Dreamcast, PSP, 3DS y PlayStation 2.
- Medido con 12 estados reales de Xenogears: la consola pasa de unos 9 ms de trabajo por imagen a unos 3, y en las escenas tranquilas a menos de 0,5. En el modo tele, que mueve dos consolas, el ahorro se nota dos veces.
- El resultado es idéntico al del intérprete: la misma memoria, la misma imagen y los mismos ciclos en esos 12 estados y en más de 25.000 programas al azar (`nucleos/psx/banco/azar.mjs`). No cambia lo que ya funcionaba.
- Las cuentas de la geometría en 3D (GTE) van más rápido cuando el juego no mira sus avisos de error.
- Arreglo de un detalle de PCSX: al esperar a la imagen siguiente, a veces se saltaba cerca de una imagen y media de más.
- Los Formula One de la lista de PCSX necesitan la caché de instrucciones de la consola y siguen con el intérprete.
- En Ajustes, Pantalla, «Traducir el código del juego», por juego y activado sin tocar nada. Registro: «Juego abierto» lleva `traductor`, y «Rendimiento», las cuentas del traductor en `detalle` (`trRegiones`, `trEntradas`, `trInterpretados`, `trMs`, `trKb`).

## 0.98.1 (23/12/2026)

Los juegos de GameCube se quedaban en «Cargando…» (registro del usuario con la v0.98.0: el arranque no pasaba de la primera imagen).

- Causa: al abrir un juego, la app prepara todos los gráficos que se vieron en las partidas anteriores, antes de la primera imagen. El iPhone los tenía guardados y tardaba cerca de 1 segundo con más de 1.200. La v0.95.3 cambió cómo se escriben y hubo que prepararlos todos de nuevo, a unos 60 ms cada uno: más de un minuto con la pantalla parada, y cada vez que se cerraba la app antes de acabar seguía faltando casi todo. Fallo de la v0.95.3, no de PlayStation 2.
- Ahora esa preparación dura 3 segundos como mucho al abrir. Lo que falte se prepara mientras se juega, sin parar el juego, y lo que la pantalla necesita en cada momento pasa siempre delante.
- Reproducido y comprobado imitando la tarjeta gráfica del iPhone con una lista de 1.200: la primera imagen tarda 5 segundos en lugar de 43. Y en una carrera de F-Zero GX, primero sale lo que pide la carrera y el resto avanza de fondo.
- Registro: el arranque dice sus pasos aunque no llegue a la primera imagen (`dibujo` y `lista`, con los gráficos listos y el total), y `listaPendientes`, los que quedan de fondo.

## 0.98.0 (23/12/2026)

PlayStation 2 con el dibujo en lotes, como el de la GameCube de la v0.95.3. Es la tercera parte del trabajo de PS2, después de los dos traductores: ayuda a los juegos con miles de dibujos por imagen, como Viewtiful Joe.

- El emulador mandaba cada dibujo a la tarjeta gráfica por separado, con sus vértices, sus parámetros y unas veinte órdenes de estado casi siempre repetidas. Ahora los apunta y los manda de 256 en 256, con los datos subidos de una vez y solo lo que cambia. Detalle en `nucleos/README.md`.
- Con una captura de Viewtiful Joe, de 46.100 llamadas por imagen a 11.200 y de 2.800 subidas a la tarjeta gráfica a 36. El procesador tarda 7,2 ms en mandar la imagen en lugar de 16,7 en el navegador de pruebas.
- Comprobado con cinco capturas de juegos: la imagen queda igual punto por punto con y sin los lotes.
- Arreglado un fallo de dibujo: cuando un juego usa la transparencia de lo ya dibujado como índice de una paleta (sombras y brillos), se leía el rojo en su lugar. Disco de prueba nuevo, `prueba-ps2-alfa-indice.iso`, que sale rojo con el núcleo anterior.
- El interruptor es el de siempre, «Saltar dibujos repetidos», por juego y activado. El filtro en JavaScript que había detrás se quita.
- Registro: `glLotes`, `glDibujos`, `glFundidos`, `glSubidas` y `glOrdenes`, por fotograma, en lugar de `glEvitadas`.

## 0.97.0 (23/12/2026)

PlayStation 2 con un traductor propio de la VU1, la unidad que calcula las figuras en 3D. Es la segunda parte de lo que pidió el usuario con el traductor de la v0.96.0: en los juegos cargados, la VU1 era ya lo que más pesaba del procesador.

- Cada programa de geometría del juego se traduce entero a un módulo de WebAssembly, con los registros en variables locales y los tiempos de la consola resueltos al traducir. Play! lo hacía bloque a bloque y llevaba los tiempos mientras jugabas. Detalle en `nucleos/README.md`.
- Con capturas de cuatro juegos y el motor de Safari en Linux, la geometría va entre 2,9 y 4,7 veces más rápido que con Play!. Traducir toda la de una escena cuesta menos de 40 ms, una sola vez.
- Los resultados son los mismos: 6.469 programas grabados de juegos dan igual los registros, la memoria y lo que se envía a la parte gráfica. Con unos 35.000 programas al azar, las diferencias que quedan y se han revisado son cosas que Play! no hace o el contenido de números no válidos.
- Interruptor por juego en Pantalla, «Traducir la geometría», activado. Con «Redondear también la geometría» no se usa, porque ese redondeo solo lo hace Play!.
- Arreglado un fallo de Play!: cinco operaciones de la VU1 (raíz, seno, exponencial e inversos) no esperaban a la anterior y perdían su resultado.
- Registro: `vuNuevos`, `vuMs` y `vuKb`, lo que se traduce en cada medida y lo que cuesta; `vuPropios` y `vuDePlay`, los programas que hace cada uno; `vuSaltos`.
- Banco de pruebas de la VU1 en `nucleos/ps2/banco/vu.cjs`, sin datos de ningún juego.

## 0.96.0 (23/12/2026)

PlayStation 2 con un traductor propio del procesador principal, pedido por el usuario («aquí sí que nos tenemos que lucir»). Hasta ahora, el código de los juegos lo traducía Play!, bloque a bloque; ahora lo traduce la app, por funciones y bucles enteros.

- El código del juego se traduce por regiones: cada una es un módulo de WebAssembly con sus bucles y sus saltos dentro, los registros de la consola en variables locales y las llamadas de una región a otra sin volver al bucle principal. Detalle en `nucleos/README.md`.
- Con capturas de cuatro juegos y el motor de Safari en Linux, el procesador principal va entre 1,8 y 5 veces más rápido que con Play! y sus lotes (por fotograma, de 9,1 a 1,8 ms en el caso que más mejora y de 2,7 a 1,5 en el que menos).
- Los resultados son los mismos: en las cinco capturas, la memoria de la consola queda igual bit a bit que con Play!, y unos 40.000 programas al azar dan lo mismo traducidos que en el intérprete, salvo casos límite de decimales que no se ven en un juego.
- Lo que aún no se ha traducido va en un intérprete nuevo. Se traduce poco a poco, para no parar el juego.
- Interruptor por juego en Pantalla, «Traducir el código del juego», activado. Sin él, todo va como hasta ahora, y vuelven a salir «Juntar el código más usado» y «Funciones pequeñas en línea», que son de Play!.
- Registro: `trPct`, la parte del código que va traducida; `trNuevas`, `trMs` y `trMsModulos`, lo que se traduce en cada medida y lo que cuesta; `trRegiones`, `trQuitadas`, `trKb`, `trInterpretadas`, `trEntradas` y `trDePlay`; y `memMb`, la memoria del núcleo.
- Si la app se cierra sola con un juego abierto y a la vista, el registro lo dice al volver a abrirla, con cualquier consola («La app se cerró sola con un juego abierto»). Hasta ahora, solo la GameCube.
- Banco de pruebas del traductor en `nucleos/ps2/banco`, sin datos de ningún juego.

## 0.95.3 (23/12/2026)

F-Zero GX y GameCube con mucho menos trabajo para el iPhone, la palanca más fina y borrar los estados guardados: lo que pidió el usuario tras probar la v0.95.2 («mucho más estable, pero se puede mejorar», «el móvil se calienta un poquito», «me falta un pelín de sensibilidad en el joystick»).

GameCube, rendimiento y calor:

- El procesador de la consola trabaja menos: en el banco de pruebas, un campo de carrera pasa de 14,3 a 7,8 ms. El código traducido es más corto (comprobaciones de memoria agrupadas, comparaciones dentro de su salto, registros que nadie va a leer sin guardar), pasa menos veces por Dolphin y copia menos registros al entrar y salir.
- El dibujo hace muchas menos llamadas a la tarjeta gráfica. Dolphin subía los vértices, los índices y los parámetros en cada dibujo: en una carrera, unas 3.000 subidas por imagen. Ahora van por lotes: 29. El resto de llamadas baja a menos de la mitad (`PuchiCola` en el parche, detalle en `nucleos/README.md`). Vale para todos los juegos de GameCube.
- Arreglado: lo que el juego ejecutaba mientras se traducía uno de sus módulos se podía quedar en el intérprete de Dolphin toda la partida. En F-Zero GX le pasaba a la ordenación de los coches, unas 19.000 vueltas por campo.
- Imagen idéntica píxel a píxel a la de la v0.95.2 en dos carreras y en siete grabaciones de fotogramas de tres juegos (F-Zero GX, Twilight Princess y Eternal Darkness).

Palanca:

- En GameCube, el recorrido entero de la palanca es el del mando de la consola. Antes la app mandaba hasta 127, y los juegos dan el máximo mucho antes (F-Zero GX, con 69): la palanca llegaba al tope a la mitad de su recorrido y los giros pequeños salían bruscos.
- F-Zero GX tiene su propia calibración, sacada de su código: su zona muerta no se nota y las diagonales llegan al máximo (`src/lib/palancaGc.ts`).
- Zona muerta del Kishi, de 0,07 a 0,04 en automático. Y el mando se lee también a mitad de cada refresco en las consolas que van con el reloj del hilo, para que lo que lee el juego sea más reciente.

Estados guardados:

- Borrar estados: en «Estados guardados», dentro del juego y en las opciones de su carátula. Uno a uno, con «Deshacer», o todos, con confirmación. Cada uno dice lo que ocupa. La partida del juego y el punto donde se dejó no se tocan.

Registro: `glLotes`, `glDibujos`, `glFundidos` y `glSubidas` en el detalle de GameCube, y `palancaReposo` y `palancaReposoP95`, dónde se queda la palanca al soltarla.

## 0.95.2 (22/12/2026)

F-Zero GX en carrera seguía perdiendo muchas imágenes con la v0.95.1 (registro del usuario: de 40 a 210 cada 30 segundos, y el juego entre 53 y 59 campos por segundo de 60).

- El juego ya no espera al dibujo. En el registro, el procesador de la consola tardaba unos 12 ms por campo y se quedaba de 2 a 5 más esperando a que el otro hilo acabara de dibujar, porque la app se lo decía al juego solo cuando era verdad. Ahora sigue, con el dibujo como mucho una imagen por detrás (`gc_ajuste(12, 1)`, detalle en `nucleos/README.md`). En el banco de pruebas, la espera pasa de 2,8 a 0,15 ms por campo.
- Solo en F-Zero GX. Para que salga bien, el juego no puede cambiar lo que el dibujo está leyendo (listas, texturas y vértices) hasta la imagen siguiente. Se ha comprobado con sus guardados: en siete momentos de carrera, nada cambia antes, y en un cambio de escena, unas listas que ahora se copian. Los demás juegos con «Dibujar en otro hilo» siguen esperando.
- Imagen idéntica píxel a píxel a la de la v0.95.1 en cinco guardados, y guardar y cargar en plena carrera, bien.
- Registro: `orden` dice `libre` (sin esperar) o `espera`.

## 0.95.1 (22/12/2026)

F-Zero GX en carrera, a partir del registro del usuario («F-Zero en carrera continúa rascando»): el juego iba a 48 campos por segundo de 60. El sonido se arregló en la v0.94.2; esto es la velocidad.

- Dibujo en otro hilo en F-Zero GX. En el iPhone, cada campo tardaba 20,8 ms (el límite es 16,7): unos 11 del procesador de la consola, 5 del dibujo y el resto en llevar la imagen a la pantalla, uno detrás de otro. Ahora el procesador sigue mientras el otro hilo dibuja y manda la imagen. Dolphin juega F-Zero GX con un solo hilo porque con dos se desincroniza; aquí el procesador repasa antes las órdenes de dibujo en su orden, y al juego no se le dice que se ha acabado de dibujar hasta que es verdad (`gc_ajuste(11)`, detalle en `nucleos/README.md`).
- Comprobado con los guardados de carrera del usuario: la imagen es la misma píxel a píxel que con un hilo en nueve momentos distintos, 260 campos seguidos en dos carreras sin fallos, y los estados guardados valen de un modo al otro. La ganancia no se puede medir aquí (sin tarjeta gráfica): la dirá el registro.
- Activado solo en F-Zero GX, con su interruptor en Menú, Pantalla, «Dibujar en otro hilo». En los otros juegos que Dolphin juega con un hilo se puede activar, en pruebas.
- Texturas a cuadros en GameCube: según cayera la memoria al abrir un juego, las texturas comprimidas salían mal (el suelo y la pista de F-Zero GX, por ejemplo). La pila de la consola no estaba alineada a 16 bytes y el código compilado leía un color por otro. Podía pasar en cualquier juego de GameCube con un hilo desde la v0.81.0. La misma corrección en Nintendo 64, por precaución.
- «Capturar fotograma» en F-Zero GX sale bien con el dibujo en otro hilo: ya no avisa de que puede fallar.
- Registro: `orden`, `avisosDibujo`, `avisosEsperados` y `lecturasDibujo` en el detalle de GameCube, y `fueraMs`, lo de cada tanda que no es el núcleo.

## 0.95.0 (22/12/2026)

La app a la medida del Razer Kishi V3 del usuario, pedido por él («ajústame la app para que esté optimizada para este mando, en controles, navegación por la app y personalización, déjalo fetén»). Vale también para los demás mandos que se enganchan al iPhone y, la navegación, para cualquiera.

Por la app:

- Vista de consola (`useVistaMando`, `InicioMando`): con el iPhone en horizontal y un mando de los que se enganchan, o jugando en la tele, el inicio son dos filas que se deslizan, los últimos juegos (hasta 14, con su carátula entera) y las consolas, todo a la vista y sin bajar. Debajo de los juegos, el nombre, la consola y las horas del que está marcado. Arriba, la hora, que el iPhone no enseña en horizontal. Se quita en Ajustes, Mando.
- En las bibliotecas, L1 y R1 pasan a la consola de antes y a la siguiente, los filtros van en una sola línea y los favoritos, los primeros de la misma rejilla.
- Barra de ayuda (`AyudaMando`, `usoMando.ts`): abajo, lo que hace cada botón en cada momento, con las letras del mando que se usa. Solo con el mando en uso; un toque en la pantalla la quita.
- En los menús acepta el botón que lleva la A y vuelve el que lleva la B (`aceptaAbajo`), también en los mandos de Xbox y con ✕ y ○ en los de PlayStation. Hasta ahora iban por su sitio, como en Nintendo, y en el Kishi quedaban al revés de lo que ponen. En los juegos no cambia nada.
- Y pone y quita de favoritos el juego marcado; X, sus opciones. Los gatillos saltan varias filas y la palanca derecha desplaza la pantalla.
- La pantalla no se apaga mientras se busca un juego con el mando (hasta 3 minutos sin pulsar nada): el iPhone no lo cuenta como tocarla.
- Lo marcado no se pierde al cambiar una opción (React volvía a dibujarla sin la marca), al volver de una hoja se sigue donde se estaba y al abrir el menú del juego lo primero ya está marcado.
- Desde una fila ancha se bajaba a la segunda si la siguiente no llegaba al centro.

En el juego:

- El menú del juego en horizontal, ancho y en dos columnas (con cualquier mando o sin él): casi todo a la vista. «Girar la pantalla» no sale en horizontal, donde no hace nada.
- Los atajos se explican las tres primeras veces con cada mando, y no en cada juego.
- Palancas: al salir de la zona muerta empiezan en 0 (`palancaDeMando`). Antes el juego recibía de golpe un 15 % y no se podía girar poco. Con el Kishi, la zona es más pequeña porque sus palancas no tienen holgura. «Zona muerta» y «Respuesta» (directa o precisa) en Ajustes, Mando.
- Nintendo 64: A es el botón de abajo y B el de su izquierda, como en el mando de la consola, y los otros dos hacen de C abajo y C izquierda. Antes, A a la derecha y B abajo.

Personalización:

- «Qué hace cada botón», con el mando dibujado (diseño propio) y lo que hace cada botón a su lado. Se ilumina lo que se pulsa, y pulsar un botón en el mando lo elige para cambiarlo: así se encuentran también los traseros. Las opciones, por grupos y a la vista.
- También en Ajustes, Mando, por consola y sin abrir ningún juego.
- Ajustes, Mando: con un mando conocido, lo suyo va lo primero, con el dibujo en vivo, y los atajos en una tabla en lugar de un párrafo.

## 0.94.2 (22/12/2026)

Sonido: menos retraso y sin cortes cuando el juego no llega a su velocidad, en todas las consolas, a partir de los registros del usuario con Twilight Princess («el audio va con retraso») y F-Zero GX («en carrera continúa rascando»).

- El sonido «rascaba» por un fallo de la app: con el juego entre el 95 y el 99 % de su velocidad, o cambiando de una zona ligera a otra cargada, el estirado se decidía por la velocidad media del último segundo, no entraba a tiempo y la cola se vaciaba una y otra vez (F-Zero GX: de 40 a 50 cortes cada 30 s; en una simulación al 97 %, más de 700 en 45 s). Ahora el procesador de audio alarga el sonido justo cuando la cola está a punto de vaciarse: vuelve atrás de 8 a 28 ms, al punto de lo ya oído que mejor encaja, y se funde con él en 5 ms. En las simulaciones (del 50 al 100 % de la velocidad, con parones y con zonas), ningún corte. Con un acorde de prueba, el empalme mete entre 10 y 32 dB menos de ruido que el método anterior.
- Un parón suelto se tapa igual, sin silencio; si dura más de una décima, se va apagando.
- Si después sobra cola, porque el juego ha recuperado de golpe, se salta un trozo del mismo modo: antes el sonido se quedaba atrasado un buen rato.
- Cola adaptable con «Menos retraso» (activado por defecto): en lugar de 40 ms fijos, que en la práctica eran de 50 a 75, la que hace falta según lo irregular que llegue el sonido. En las simulaciones, unos 20 ms en los cartuchos y de 25 a 30 en GameCube, frente a unos 50.
- El aviso del procesador lleva el valle de la cola (lo que habría quedado sin alargar), de donde sale la cola que hace falta (`ControlRitmo`).

## 0.94.1 (22/12/2026)

Revisión de las quince últimas versiones (de la v0.82.1 a la v0.94.0), pedida por el usuario: cuatro revisiones independientes (motor, datos, pantallas y núcleos nuevos) y unos 40 fallos corregidos.

Partidas y datos

- Una partida que el iPhone no dejaba escribir (sin espacio, o al pasar a segundo plano) se perdía hasta el siguiente guardado del juego: ahora se reintenta cada segundo y al cerrar y, si sigue sin poder, se avisa.
- PSP, Nintendo 3DS y PS Vita: borrar la única partida desde el juego no se guardaba y al volver a abrirlo reaparecía. Se da por borrada tras 5 segundos vacía.
- Sin espacio, «Añadiendo…» se quedaba en la pantalla para siempre (el error de IndexedDB llegaba vacío) y las copias de seguridad podían quedarse esperando.
- Al añadir juegos: un CHD de DVD añadido desde el inicio pregunta si es de PlayStation 2 o de PSP y, si acabó en la consola equivocada, se puede pasar a la otra sin perder la partida; un GDI cortado o con nombres con espacios sin comillas; un .cia o un .3ds incompletos se rechazan con su motivo; un disco dentro de un .zip se dice; y una copia de PS Vita incompleta se puede cambiar por otra.
- Restos de copias cortadas (discos y packs de texturas), que ocupaban sitio sin verse: se borran al abrir la app.
- La partida de PlayStation 2, PSP, 3DS y PS Vita se exporta como `.partida`, un formato propio, y solo se importan las de la app (antes valía cualquier fichero y el juego empezaba sin partida). Tope de 128 MB.
- Cambiar el favorito, el estado o el nombre ya no pisa lo que se haya guardado entretanto en la ficha (carátula o versión del juego).

Motor y núcleos

- Trucos (Nintendo 64, Saturn, Mega CD, Mega Drive y Neo Geo): al cargar un estado o reiniciar con un truco puesto, en Neo Geo ya no se podía quitar, y los de una sola vez se quedaban sin efecto.
- Nintendo 3DS: el código que un juego carga encima de otro acababa en el intérprete para siempre (el juego iba cada vez más lento), la memoria del código traducido no tenía tope y cada escritura junto a código miraba todas las regiones. Las tablas de luz, a salvo si se llena su textura a mitad de una imagen.
- Dreamcast: lo mismo con el código que cambia, y las texturas se vigilaban en trozos de 64 KB en lugar de 4 (se rehacían las que estaban al lado de la que cambiaba).
- PS Vita: la copia entre texturas normales y sRGB no copiaba nada en WebGL, un muestreador sin textura podía parar el dibujo, las imágenes de 16 bits con decimales se leían mal y la consulta de visibilidad paraba el juego esperando a la tarjeta gráfica.
- PS Vita: traductor nuevo, de dos a tres veces más rápido con un programa propio que mueve muchas funciones (de unos 26 a unos 10 ms por imagen), y arreglado un fallo que podía cambiar el resultado de una instrucción que usa a la vez el acarreo y las marcas.
- Al cerrar un juego de 3DS, PSP, Dreamcast o PS Vita se termina el hilo del motor, como en GameCube: la memoria se devuelve en el momento y no cuando Safari quiera. Los demás sueltan también lo que tienen en la tarjeta gráfica.
- Modo tele: con el segundo disco puesto en PlayStation, la imagen adelantada se hacía con el primero.

Pantallas y mando

- El velo de «Añadiendo…» (y el de juntar discos y copiar texturas) no paraba el mando: A abría un juego por debajo.
- «Hora de dormir» encima de la pausa por no tocar: el mando respondía a la de debajo.
- El lápiz de DS y 3DS se queda levantado si la app pasa a segundo plano con el dedo puesto.
- Con el mando usado o enganchado, «Mover y cambiar de tamaño» enseñaba la pantalla sin botones.
- Un gatillo mantenido con Select (un atajo) ya no llega al juego en GameCube y Dreamcast.
- Con una mano y los botones grandes, en vertical, las palancas y los botones se pisaban o se salían en PlayStation con palancas, PlayStation 2, PSP, GameCube, Dreamcast, 3DS y PS Vita. También la palanca de recreativa de Neo Geo.
- Filtro «Consola» en PSP: la rejilla de las portátiles y no las líneas de tele.
- El botón «Cambiar de pantalla» del mando dice por qué no hace nada en las disposiciones donde no hay una principal, y Pantalla enseña la disposición que se ve de verdad con el mando enganchado.
- La bienvenida ya no ofrece rebobinar, y las hojas de «Qué hace cada botón» dentro de un juego salen en oscuro.

## 0.94.0 (22/12/2026)

PS Vita en pruebas en la app, para Persona 4 Golden: la consola entera, con un programa de prueba propio para saber si arranca en el iPhone antes de tener el juego.

- Vita3K compilada a WebAssembly con un CMake propio (`nucleos/compilar_vita.sh`, `nucleos/vita`), en un hilo: los hilos de la consola se turnan con las pilas de JSPI, la memoria es una ventana de 1 GB reservada al abrir y el dibujo va con WebGL 2 en su propio lienzo. Sin lo de Vita3K que lleva o usa claves de Sony: el juego tiene que estar descifrado.
- Procesador: dynarmic con un motor propio para WebAssembly: un intérprete y, para lo que se repite, un traductor de ARM, Thumb-2, VFP y NEON que hace módulos de WebAssembly por regiones. Los dos dan lo mismo que el dynarmic de siempre en más de 90.000 programas al azar. Con programas propios, el traductor es de 3 a 140 veces más rápido que el intérprete. Interruptor por juego en Pantalla, «Traducir el código del juego», activado.
- Consola `vita`: juego en .zip o .vpk (o en carpeta, desde «Juego de PS Vita»), copiado como un solo fichero con índice (`src/lib/paqueteVita.ts`), que el motor monta con WORKERFS; partida por juego (la carpeta `savedata`), mando con dos palancas, pantalla táctil, sonido, contador de FPS, temas «Nocturna» y «Nieve», icono del mismo tema que las demás y 2.443 carátulas.
- Sin guardado rápido, ranuras ni punto donde se dejó: las pilas de los hilos no se pueden guardar. «Reiniciar» vuelve a abrir el juego desde el principio.
- Vídeos (H.264 y AAC, con FFmpeg) con el reproductor de la consola. Si falta un módulo del sistema de la consola, que no se puede sacar descifrado, se usa el propio de Vita3K en lugar de dar un error al juego. La hora de cada imagen de un vídeo, en milisegundos (Vita3K la daba en las unidades del fichero).
- Diálogos de la consola (mensajes y lista para guardar), en español, con el mando y la pantalla táctil.
- «Juego de PS Vita»: «Añadir el juego a la app», también con los programas descifrados en otra carpeta, y «Añadir el programa de prueba».
- Con una mano en vertical, la palanca derecha ya no roza el botón de abajo (PlayStation, PlayStation 2, GameCube y PS Vita).
- Programa de prueba propio en `scripts/vita_disco`, sin código de Sony.

## 0.93.0 (22/12/2026)

«Juego de PS Vita» en Ajustes, pedido por el usuario para poder pasar los datos de Persona 4 Golden: la PS Vita aún no está en la app.

- Se elige la copia del juego (.zip, .vpk o, en un ordenador, la carpeta) y dice si se puede usar: programas y datos descifrados o no. Los programas ya descifrados pueden venir en otra carpeta y sustituyen a los del juego.
- «Preparar los datos»: los programas, `param.sfo`, los ficheros pequeños, la lista de todos con su tamaño y sus primeros bytes, y los índices de los .cpk, en .zip de menos de 24 MB para el chat.
- «Petición del chat»: un texto con los trozos que hacen falta («trozo desde largo ruta» o «fichero ruta») y prepara un .zip solo con eso.
- El juego se lee por trozos, sin copiarlo ni cargarlo entero en la memoria; dentro de un .zip comprimido, se descomprime saltando hasta cada trozo (`src/lib/juegoVita.ts`, `src/componentes/DatosVita.tsx`).
- La app no descifra nada ni lleva claves de Sony.

## 0.92.0 (22/12/2026)

«Adelantar la imagen» para jugar en la tele, también en PlayStation y Neo Geo, pedido por el usuario.

- Neo Geo: al tocar un botón se rehacen hasta 15 fotogramas dibujando solo el último (`pf_saltar` en el puente). Con el juego de prueba, 12 fotogramas en 10 ms y el juego a 60 por segundo en el navegador de pruebas.
- PlayStation: el segundo núcleo abre el disco desde los ficheros de la app y la BIOS del usuario, si la tiene. Comprobado con estados de un juego real: la imagen adelantada es la que sale después, punto por punto, a x1 y a x2.
- PlayStation de x1,25 a x2: la imagen doble no va en los estados y salía mal al copiarlo; ahora se copia de un núcleo a otro (`nucleos/psx_tele.patch`). También la tarjeta de memoria, que tampoco va en el estado (y la de Neo Geo).
- Palancas analógicas: no se corrige en cada fotograma mientras se mueven, sino al empezar, al parar y cada 12 fotogramas, y sin contar el temblor del mando.
- Si corregir tarda más de dos fotogramas y medio (unos 42 ms), se adelanta algo menos de lo pedido, y vuelve a subir si después sobra. «Rendimiento» lleva `adelantoPedido` y `msCorregir`.
- Si un juego no llega a su velocidad con los dos núcleos durante unos 4 segundos, deja de adelantar y lo dice en pantalla (`adelanto: lento` en el registro).
- La cola del sonido crece lo que tarda una corrección, para que no se vacíe al pulsar.
- El cambio de disco llega también al segundo núcleo, y «Imagen adelantada para la tele» en el registro lleva la consola, la memoria y lo que tarda en abrirse.

## 0.91.0 (22/12/2026)

Mando enganchado al iPhone (el Razer Kishi V3 del usuario) ajustado por defecto, qué hace cada botón del mando y pantalla en horizontal sin el menú encima de la imagen, pedido por el usuario.

- En horizontal, sin mando: el menú pasa a la esquina de la derecha, y las herramientas, L y R, Select y Start quedan fuera de la imagen en todas las consolas de 4:3 y en la GBA (en la GBA, Select y Start la rozan 11 puntos). Antes, en PlayStation y GameCube el menú la tapaba 37 de sus 40 puntos y la cruceta y los botones, 65; ahora los botones, la cruceta y las palancas quedan fuera o la pisan 30 como mucho (en la GBA, 57 en el lado de la isla). En PSP, cuya imagen es casi tan ancha como la pantalla, la pisan los botones, la cruceta y la palanca y, con la isla a la derecha, Select y Start; en la 3DS con una pantalla grande, el menú sigue encima.
- DS en horizontal: la miniatura de «Grande y pequeña» sale en la esquina de la imagen y ya no encima de R y del menú (la que se ha movido a mano se queda donde está), y con «Solo una» las herramientas no se meten en la imagen.
- La app sabe a qué lado queda la isla (`data-isla`) y usa el otro lado casi hasta el borde. Con una mano en horizontal, PlayStation 2 y GameCube tienen su disposición: la palanca izquierda caía encima de la imagen y la derecha encima de los botones.
- Mando enganchado: la app reconoce por su nombre los que se ponen a los lados del iPhone (Razer Kishi y Backbone) y enseña solo la imagen, en negro, sin botones, menú ni fondo de color. En Ajustes, Mando, «Solo la imagen al jugar con el mando»: automático, siempre o nunca. Al tocar la pantalla vuelve todo.
- Con él, si no se ha elegido otra disposición, la DS va lado a lado y la 3DS con la pantalla de arriba grande, sin meterse debajo de la isla.
- «Qué hace cada botón» (en el juego, Menú, Mando): cada botón del mando puede hacer de otro de la consola, con turbo o sin él, o algo de la app (menú, guardar, cargar, avance rápido, avance mientras se mantiene, cámara lenta, correr, cambiar de pantalla o soplar), para todos los juegos de la consola o solo para uno.
- Botones traseros del Kishi: Safari no los enseña a la app, así que se asignan en el propio mando a L3 y R3 (pasos en Ajustes, Mando). Con él, donde el juego no los usa, L3 es avance rápido mientras se mantiene y R3 abre el menú.
- Con cualquier mando: en la 3DS, los gatillos son ZL y ZR (antes hacían de L y R y no había forma de pulsarlos) y R3 cambia de pantalla (no hacía nada); en la DS y la 3DS, tocar su pantalla con el mando puesto ya no saca los botones.
- Inicio y bibliotecas en horizontal: a todo el ancho, con cuatro consolas y cinco juegos por fila.
- «Mando Bluetooth» pasa a llamarse «Mando Bluetooth o USB». «Zona segura» en el registro lleva `isla`, y «Botón del mando cambiado» dice qué se ha cambiado.

## 0.90.0 (22/12/2026)

Packs de texturas en HD en PSP, pedidos por el usuario para Persona 3 Portable.

- Cada juego de PSP admite un pack: un .zip como los de PPSSPP, con las imágenes y su `textures.ini`. Se añade desde las opciones del juego («Añadir un pack (.zip)») o con «+» en la biblioteca, que lo reconoce y pregunta en qué juego ponerlo.
- El .zip se lee por trozos (también ZIP64, de más de 4 GB) y no se descomprime: va en la carpeta del disco del juego, cuenta en Almacenamiento y se borra al quitar el pack o el juego. Encuentra sola la carpeta con las texturas y no hace caso de los ficheros que añade el Mac. Un .7z o un .rar se rechazan con su explicación.
- Las imágenes (PNG, DDS, KTX2 y ZIM) se preparan en otro hilo, con un módulo propio (`texturas.wasm`), y se copian al núcleo entre fotogramas, 8 MB como mucho en cada uno. Mientras llega cada una, se ve la original.
- Por juego, en Pantalla: «Sin ellas», «Ajustadas» (por defecto: como mucho, una vez más de detalle que la resolución elegida) y «Completas». El cambio reabre el juego en el mismo punto.
- Si el pack es de otra versión del juego (otra región), las texturas se buscan también por su contenido, sin la dirección de memoria, y la app avisa.
- 128 MB como mucho de texturas en la memoria del núcleo.
- Comprobado con un pack propio (PNG y DDS), con el tope de memoria forzado y con un pack de 9.000 imágenes y 542 MB: se copia en 5 s y el juego tarda 1,2 s más en abrirse.
- Nintendo 3DS: un .cia ya descifrado que conserva la marca de cifrado del paquete se añade (antes se rechazaba): manda lo que hay dentro. El aviso de los cifrados dice cómo descifrarlos en la consola.
- Mando Bluetooth: moverse por la app ya no depende de que la pantalla se refresque. Con la página quieta, el motor de Safari para Linux casi no pide refrescos y las pulsaciones cortas se perdían; ahora el mando se lee como mucho cada 50 ms. Lo encontró la prueba con WebKit de GitHub y se ha reproducido aquí; falta saber si pasaba en el iPhone.
- «Rendimiento» lleva `hdPuestas`, `hdPendientes`, `hdMb`, `hdFallidas`, `hdSoltadas`, `hdSustituciones`, `hdOtraVersion`, `hdMs` y `hdFallo`.

## 0.89.0 (22/12/2026)

Nintendo 3DS en pruebas (fila 45 de la hoja de ruta), pedida por el usuario.

- Núcleo Azahar (GPLv2 o posterior, commit `47578f8e`) como núcleo de libretro con nuestro puente: un hilo, dibujo con WebGL 2 en su lienzo y el juego leído por su ruta. Sin ficheros de la consola, sin claves y sin certificados. Lo compila `nucleos/compilar_3ds.sh`; su parche es `nucleos/azahar.patch` y lo propio va en `nucleos/n3ds`.
- Traductor propio de ARM y Thumb a WebAssembly (`puchi_wasm.cpp`), por regiones de hasta 96 bloques y sin llamadas entre módulos. Comparado con el intérprete de Azahar en unos 20.000 programas al azar, sin diferencias.
- Dibujo adaptado a WebGL 2, comparado con el motor por software de Azahar en escenas propias. Los sombreadores se preparan sin parar el juego y la lista de cada juego se guarda para la siguiente vez.
- Memoria: 230 MB con el juego de prueba (538 sin los cambios propios).
- Consola `n3ds` en la app: tarjeta propia después de la DS, icono del tema Systematic, temas «Laguna» y «Granate», carátulas (2.147) y mando con palanca, cruceta, A, B, X, Y, L, R, Select y Start. Con un mando Bluetooth, los gatillos son ZL y ZR y la palanca derecha, la palanca C.
- Juegos descifrados en .3ds, .cci, .cxi, .cia, .app, .3dsx, .zcci y .zcxi, reconocidos por su contenido. De un .cia se guarda solo el juego. Los cifrados, las actualizaciones y los contenidos adicionales no se añaden y la app dice por qué.
- Los juegos hechos solo para la New 3DS se abren en ese modo.
- Pantallas por juego: apiladas, lado a lado, grande y pequeña, y solo una, con el botón para cambiar. La táctil responde en todas. Las pantallas y la resolución (x1, x2 por defecto o x3) cambian sin reabrir el juego.
- Partida por juego y estados. Medidas y avisos del emulador en el registro (`detalle` de «Rendimiento»).
- Lo guardado en una carpeta (PSP y 3DS) solo se vuelve a leer si algún fichero ha cambiado.
- Juego de prueba propio (`scripts/n3ds_disco`), sin código de Nintendo.
- Comprobación en el iPhone con dos puntos de 3DS.
- Limitaciones: sin 3D, cámara, micrófono, multijugador ni trucos por ahora.

## 0.88.1 (22/12/2026)

Los juegos comerciales de PSP no se abrían (captura del usuario: «call_indirect to a signature that does not match… _pf_descargar»).

- PPSSPP instala al arrancar el firmware que llevan casi todos los discos comerciales (`PSP_GAME/SYSDIR/UPDATE`), escribiendo con 8 hilos. En el núcleo de la app no hay hilos: crear uno lanza una excepción, que dejaba el arranque a medias. El disco de prueba propio no lleva ese actualizador y por eso no salió antes. Ahora no se instala (`nucleos/ppsspp.patch`): se siguen usando las funciones y las letras propias de PPSSPP, y no hay que repetir la instalación cada vez que se abre el juego. Tampoco se recorre ese firmware en mitad de la partida para sacar sus letras.
- Repasado el resto de hilos de PPSSPP que podía usar un juego: la conexión entre consolas responde que no hay red en lugar de fallar.
- Un fallo durante la carga cuenta como carga fallida, y la app dice por qué no ha arrancado el juego (`puchi_error`). Antes, el segundo fallo, al cerrar el núcleo, tapaba el primero. En todas las consolas, un núcleo que falla al cerrarse ya no impide abrir otro juego.

## 0.88.0 (22/12/2026)

PSP en pruebas (fila 43 de la hoja de ruta), pedida por el usuario.

- Núcleo PPSSPP (GPLv2 o posterior, commit `161d8cfd`) como núcleo de libretro con nuestro puente: un hilo, dibujo con WebGL 2 en su lienzo y el disco leído por su ruta. Sin BIOS. Lo compila `nucleos/compilar_psp.sh`; su parche es `nucleos/ppsspp.patch` y lo propio va en `nucleos/psp`.
- Traductor propio de su código intermedio a WebAssembly (`IRWasm.cpp`), por regiones de hasta 48 bloques y sin llamadas entre módulos, como el de Dreamcast. Comparado con el intérprete en 200.000 programas al azar, sin diferencias. Con un programa propio que carga el procesador, 3,8 ms por fotograma en lugar de 8,8 en el navegador de pruebas.
- Vídeos y música con FFmpeg, dentro del núcleo y sin hilos.
- Consola `psp` en la app: tarjeta propia después de la PlayStation 2, icono, temas «Azabache» y «Perla», carátulas (1.797) y mando con cruceta, palanca, equis, círculo, cuadrado, triángulo, L, R, Select y Start. Mando para juegos de rol como en PlayStation (aceptar con equis o círculo).
- Discos en ISO, CSO, CHD y PBP, reconocidos por su contenido. El nombre sale del fichero.
- La partida son los datos guardados de la consola (carpeta SAVEDATA), por juego. Estados sin las páginas vacías.
- Resolución x1, x2 (por defecto) o x3 por juego (Pantalla) y medidas en el registro (`detalle` de «Rendimiento»).
- Disco de prueba propio (`scripts/psp_disco`), sin código de Sony.
- La app guarda para usar sin conexión ficheros de hasta 24 MB (el núcleo de PSP ocupa 20,6).
- Limitaciones: sin multijugador ni trucos por ahora.
- Comprobación en el iPhone (Ajustes): lista renovada con lo que falta por confirmar desde la v0.82.0 y sin lo ya confirmado. Lo marcado antes empieza de nuevo; las notas se conservan.

## 0.87.1 (22/12/2026)

Parpadeo en Dreamcast, informado por el usuario con Ecco the Dolphin.

- Flycast pasaba cada imagen al lienzo de la app en cuanto la dibujaba, y no cuando el juego la enseña. Los juegos que empiezan una imagen en el mismo refresco en que enseñan la anterior, sin ritmo fijo, sacaban unas imágenes adelantadas y otras vacías, porque la app se lleva el lienzo con cada imagen y lo deja en blanco. Ahora la imagen se queda en su sitio y pasa al lienzo al enseñarla (`puchiEnsenar` en `nucleos/flycast.patch`). No cuesta más: es la misma copia, hecha después.
- El disco de prueba lo reproduce con la cruceta arriba: con el núcleo de la v0.87.0, 39 de cada 79 imágenes salían vacías; ahora, ninguna. Prueba de navegador nueva, que falla con el núcleo anterior.

## 0.87.0 (22/12/2026)

Dreamcast en pruebas (fila 44 de la hoja de ruta), pedida por el usuario.

- Núcleo Flycast (GPLv2, commit `ec8e7148`) como núcleo de libretro con nuestro puente: un hilo, dibujo con WebGL 2 en su lienzo, como la Nintendo 64, y el disco leído por su ruta. Lo compila `nucleos/compilar_dc.sh` y su parche es `nucleos/flycast.patch`.
- Traductor propio del procesador (SH-4) a WebAssembly (`core/rec-wasm` del parche): por regiones de hasta 48 bloques, con los registros en variables locales y sin llamadas entre módulos. No se ha usado el del port conocido al navegador. Unas 15 veces más rápido que el intérprete con programas propios: con el procesador de la consola ocupado todo el tiempo, unos 5 ms por fotograma en el navegador de pruebas. Comparado con el intérprete en unos 400.000 programas al azar; de paso, corregidos tres fallos del optimizador de Flycast.
- Consola `dc` en la app: tarjeta propia después de la Saturn, icono, tema «Niebla», carátulas (1.332) y mando con palanca grande, cruceta debajo, A, B, X e Y en rombo con sus colores, L, R y Start. Con una mano, la palanca ocupa el sitio de la cruceta, en vertical y en horizontal. L y R son analógicos con un mando Bluetooth (`pf_gatillos` en el puente).
- Discos en GDI con sus pistas, CHD, CUE con BIN y CDI, reconocidos por su contenido (el CHD de GD-ROM, por sus metadatos), y varios discos por juego. Un GDI sin todas sus pistas no se añade y lo dice.
- La partida es la tarjeta de memoria (VMU) del juego, que se exporta como `.bin`; una recién formateada no cuenta como partida y cargar un estado no la cambia. Estados sin las páginas vacías, como en GameCube (`estadoComprimido.ts`).
- BIOS del usuario opcional (`dc_boot.bin`, 2 MB) en Ajustes, BIOS; sin ella, la imitada de Flycast.
- Resolución x1, x1,5 o x2 por juego (Pantalla), contador de FPS y medidas en el registro (`detalle` de «Rendimiento»: procesador, dibujo, sonido, código traducido).
- El lienzo toma la medida de la imagen del juego, para que los vídeos y menús a 320 x 240 no se queden en una esquina.
- Disco de prueba propio (`scripts/dc_disco`), sin código de Sega.
- Limitaciones: los juegos de Windows CE van con el intérprete y no son jugables; sin trucos ni mando para juegos de rol por ahora.
- Ajustes, Acerca de: la lista de núcleos lleva los de todas las consolas, y `LICENCIAS.txt`, los que faltaban.

## 0.86.0 (22/12/2026)

Opciones de un juego desde el inicio y tamaño de letra del iPhone, pedidos por el usuario.

- Mantener pulsada una carátula en el inicio (`BotonLargo`, en «Seguir jugando» y en los resultados del buscador) abre las opciones del juego, las mismas que en la biblioteca: seguir, empezar de cero, favorito, notas, estado, carátula, nombre, partida en un fichero y quitarlo. La pieza es común (`useOpcionesJuego` en `src/componentes/OpcionesJuego.tsx`). Con el mando, X o Y. Mantener pulsada una consola abre las suyas.
- Nuevo en esas opciones, aquí y en la biblioteca: «Estados guardados», con el guardado rápido y las ranuras. Tocar uno abre el juego en ese momento, y «Deshacer» vuelve a donde se dejó. Con varios discos, se pone el del estado, como dentro del juego.
- La letra de la app sigue el tamaño elegido en el iPhone (`src/lib/letra.ts`, por `-apple-system-body`): del 90 al 150 %, con las cabeceras casi fijas y, a partir del 130 %, dos columnas de carátulas en lugar de tres. Los botones y las marcas del juego no cambian. Se mide al abrir y al volver a la app, y se puede quitar en Ajustes, Aspecto. En el código, `texto-N` en lugar de `text-[Npx]`.
- Una pulsación larga que no abre nada ya no deja sin efecto el toque siguiente.
- Jugar en la tele: un botón que cambiaba justo en el fotograma de la comprobación contaba como desajuste en el registro, sin serlo (`adelanto.ts`). La imagen no cambiaba.

## 0.85.0 (22/12/2026)

Moverse por toda la app con el mando Bluetooth, pedido por el usuario.

- Inicio, bibliotecas, estadísticas, ajustes y todas sus hojas (`useMandoEnLaApp` en `src/lib/navegarMando.ts`): la cruceta o la palanca van al elemento más cercano en esa dirección (`masCercano`), A abre, B vuelve atrás, X o Y enseñan las opciones del juego o la consola marcada, y L y R saltan cuatro filas. A y B siguen la distribución elegida en Ajustes, Mando. A los lados, los controles segmentados cambian de opción y los deslizadores se mueven.
- Al llegar a una pantalla ya hay algo marcado: el juego o la consola de la última vez y, si no, el primer juego. Un toque en la pantalla quita la marca. La primera pulsación solo marca.
- En el juego, el mando maneja también lo que tapa la partida: «En pausa», un error, la tapa de la DS y «Hora de dormir» (antes había que tocar la pantalla).
- Lo que Safari solo permite con un toque: elegir ficheros en Archivos o Fotos (la app lo dice) y el sonido si no se ha tocado la pantalla desde que se abrió la app (aviso «Toca la pantalla una vez para oír el juego»).
- Vibración del mando: no se hace. Safari en el iPhone no la permite a las páginas web (en Mac, sí). «Mando conectado» en el registro lleva `vibra`, para saber si algún día cambia.
- Configurando los botones pulsándolos, el mando ya no mueve también la hoja.

## 0.84.0 (22/12/2026)

Trucos en Nintendo 64, Saturn, Mega CD y Neo Geo, pedidos por el usuario.

- Motor de trucos propio en el puente (`nucleos/trucos.h`), porque el de esos núcleos no servía: Mupen64Plus no deshace los que quita, Yabause solo lee la primera línea de cada código, Genesis Plus GX no deshace los de memoria y FinalBurn Neo no los admite en su versión de libretro. Escribe después de cada fotograma, guarda lo que había antes la primera vez que cambia la memoria, lo devuelve al quitar el truco si sigue escrito, y cada estado guardado con un truco lleva al final lo de antes: al cargarlo sin el truco, vuelve limpio. Espera un segundo al encender la consola. Con condiciones y escrituras de una sola vez.
- La app traduce los códigos (`src/lib/codigosTrucos.ts`): GameShark de Nintendo 64 (80, 81, A0, A1, D0 a D3, F0, F1, EE y el 50, que repite), Action Replay de Saturn (0, 1, 3 y D), dirección y valor en Mega CD y Neo Geo. No se enseñan los que no se pueden poner: con el valor por elegir, los del botón del cartucho y los códigos maestros. Comprobado con los ficheros de verdad: 201.883 códigos de Nintendo 64, 1.398 de Saturn, 177 de Mega CD y 42.307 de Neo Geo entendidos.
- Elegidos solos por la versión del juego, porque cada una guarda los datos en otro sitio. Nintendo 64: por el país y la revisión de la cabecera del cartucho (`serieN64`, `porVersion`). Saturn: por el código del disco, que ahora dice el núcleo, y la tabla de Redump. Mega CD: por la región del disco. Neo Geo: por el nombre del romset, del archivo público de FinalBurn Neo (252 juegos). Si no hay de esa versión, se enseñan los de otras con su aviso.
- Mega Drive: los códigos de memoria van también por el motor de la app. El del núcleo escribía los de un byte en el byte de al lado en las direcciones impares, y no devolvía lo de antes.
- Los cuatro núcleos, vueltos a compilar con sus parches. El código del disco de Saturn queda en el registro.
- ROMs de prueba de Nintendo 64, Mega CD y Neo Geo con el color del fondo en la memoria, y una prueba de navegador por consola: poner un truco, quitarlo, guardar un estado con él y cargarlo con y sin él.

## 0.83.0 (22/12/2026)

Jugar en la tele, pedido por el usuario para cuando juega con AirPlay: poder ajustar en milisegundos el retraso entre el mando y la imagen.

- «Jugar en la tele» en Ajustes y en el menú del juego. El retraso de AirPlay y de la tele no se puede quitar desde la app; se compensa enseñando ahora la imagen de dentro de unos fotogramas («Adelantar la imagen», de 0 a 250 ms, de uno en uno; la imagen va de fotograma en fotograma, unos 17 ms).
- Adelanto de la imagen (`src/emulador/adelanto.ts`): un segundo núcleo, el espejo, va por delante del de verdad suponiendo que los botones no cambian (con turbo y correr fijo, los que tocan). Mientras acierta, cuesta un fotograma más por fotograma; al cambiar un botón, copia el estado del núcleo de verdad y repite los fotogramas adelantados. El núcleo de verdad nunca carga un estado por esto: la partida, los estados y el guardado son los de siempre. Cada segundo se comprueba que el espejo acertó y, si no, se copia otra vez. El sonido sale también del espejo, con el salto de cada corrección repartido en unos 2 ms.
- Comprobado con los núcleos de verdad y ROMs propias (GBA, Game Boy, NES, Super Nintendo, Mega Drive, Master System y Game Gear) con 1, 6 y 15 fotogramas de adelanto: la imagen adelantada es idéntica a la que sale después sin adelantar, y el sonido, el mismo número de muestras. En las consolas de Nintendo 64, DS, disco y Neo Geo no se ofrece: repetir fotogramas cuesta demasiado.
- «Medir el retraso de la tele»: un anillo que se cierra cada segundo; se pulsa a la vez que se ve el destello en la tele y sale la mediana de ocho pulsaciones.
- «Retrasar el sonido», de 0 a 500 ms, para cuando se oye antes que la imagen: un nodo de retraso a la salida, sin tocar la cola.
- Con el modo activado y un mando Bluetooth, solo la imagen: en negro, a todo el tamaño que deja la pantalla y sin fila de herramientas. Select y Start abren el menú, y al tocar la pantalla vuelven los botones.
- Al jugar con un mando Bluetooth, la pantalla del iPhone ya no se apaga sola (`mantenerEncendida`): sin tocarla, se bloqueaba a su hora. Se suelta con el menú abierto, en pausa y al salir.
- «Rendimiento» lleva `adelanto`, `correcciones` y `desajustes`.
- Prueba unitaria de la espera del hilo con un milisegundo de margen: paró la publicación de la v0.82.0.

## 0.82.1 (22/12/2026)

Pedido por el usuario: cámara lenta (11), una sola pantalla en Nintendo DS (10) y palanca de recreativa en Neo Geo (38).

- Velocidad del juego en el menú, debajo de «Seguir jugando»: x0,25, x0,5, normal, x2 y x4 (`src/emulador/velocidad.ts`). En cámara lenta, la consola hace menos fotogramas por segundo, cada uno con su imagen; a x0,5 el sonido sale una octava más grave y sin cortes, y a x0,25 se calla. El hilo del motor lleva el ritmo con su reloj, sin el pulso de la pantalla. Marca ámbar en la imagen, como el avance rápido, y el botón de la fila vuelve a la velocidad normal. Con un mando Bluetooth, Select y el gatillo izquierdo. «Rendimiento» lleva `lento`.
- Los topes de fotogramas seguidos, que se multiplican por la velocidad, no bajan de los normales (con x0,25, GameCube dejaba medios fotogramas en la cuenta tras un parón), y lo hecho a otra velocidad ya no se descuenta de los pulsos al volver a la normal.
- Nintendo DS, «Solo una» en Menú, Pantalla, Pantallas: una pantalla lo más grande posible y un botón con flechas para pasar a la otra (R3 con un mando Bluetooth). Se recuerda por juego cuál se ve. Con tres herramientas a la derecha, la fila sigue centrada en vertical.
- Neo Geo, «Palanca de recreativa» en Menú, Mando, por juego y apagada por defecto: sustituye a la cruceta, el centro es donde se apoya el pulgar y da las mismas ocho direcciones, con los mismos márgenes (`arcade` en `Mando`).

## 0.82.0 (22/12/2026)

Pedido por el usuario: las tres mejoras de almacenamiento de la hoja de ruta (39, 40 y 41).

- ROMs de cartucho como ficheros aparte (`src/lib/romsFichero.ts`, carpeta `roms` de OPFS, con el SHA-1 del juego como nombre). Las escribe el hilo de los discos con el acceso síncrono y relee lo escrito byte a byte. Quitar un juego devuelve su espacio al momento. Las que ya había pasan a ficheros solas, unos segundos después de abrir la app y nunca con un juego abierto (`revisarRoms`): cada una se borra de IndexedDB solo cuando su fichero está comprobado. Donde no se puede (el WebKit de Linux de las pruebas), se quedan en IndexedDB como antes. Una ROM sin juego de hace más de una hora se borra.
- «Liberar espacio» en Ajustes, Almacenamiento, con lo que se puede recuperar (lo que el iPhone dice que ocupa la app menos lo que pesa de verdad lo guardado, `calcularSobrante`). Safari guarda IndexedDB en un único fichero que nunca encoge. `liberarEspacio` copia todo a una base de datos nueva (`puchiemulator-b`, o de vuelta), dato a dato y releyendo cada uno, la marca como completa con escritura estricta y solo entonces borra la vieja. Si la app se cierra a medias, manda la completa. Con la app abierta en otra ventana no empieza (Web Locks). Mientras dura, el resto de la app espera.
- «Juegos quitados» en el mismo apartado: lo que se conserva de cada juego que ya no está en la biblioteca, con su nombre si se jugó (sale de las estadísticas), y borrarlo de uno en uno o todo, con confirmación. Antes hace una copia de las partidas en Copias de seguridad; los estados no se pueden recuperar, y lo dice.
- `limpiarDiscosQuitados` no borra ningún disco si la lista de juegos sale vacía. `borrarProgreso` ya no lee los estados enteros para borrarlos.
- La conexión con la base de datos se abre de nuevo si Safari la cierra al volver de segundo plano (`onclose`).
- Pruebas: `src/lib/liberar.test.ts` (copia completa, corte a medias, dato distinto, otra ventana) y una de navegador con todo el recorrido.

## 0.81.22 (21/12/2026)

Informado por el usuario con F-Zero GX (registro de la v0.81.21): en una carrera baja a menudo a 40 o 46 imágenes por segundo y, al acelerar, el sonido rasca. En su registro, la consola tarda 16,5 ms por campo, pero cada campo ocupa 21,7 ms: unos 5 ms en los que el hilo no hace nada. El mismo hueco, de 4 a 7 ms, sale en todos los registros anteriores de GameCube.

- El hilo del motor sigue con el fotograma siguiente sin pasar por la página (`src/emulador/seguir.ts`). Con el juego atrasado, la tanda siguiente se pedía con un mensaje del hilo a sí mismo (`MessageChannel`, v0.70.0); en Safari, los mensajes de un hilo pasan por el hilo de la página, y si está enseñando una imagen no llegan hasta que acaba. Medido con el motor de Safari (WebKitGTK 2.52) y la página ocupada 5 ms por imagen: 5,5 a 5,8 ms de hueco antes y 0,1 ms ahora, con los botones igual de rápidos (7 a 8 ms). Ahora se pide con `Atomics.waitAsync`, que no sale del hilo, seguido de un `setTimeout`, para que los botones y los avisos de la página pasen entre fotogramas. Funciona también con la app sin aislar; donde no se pueda, el mensaje de antes. Con tandas de un fotograma, las esperas de menos de 5 ms van por el mismo camino, porque `setTimeout` las alarga. Afecta a la GameCube y a la PlayStation 2 cuando van atrasadas.
- Lecturas y escrituras del juego en direcciones que no existen (parche de Dolphin y núcleos recompilados, `Puchi::AccesoInvalido`): Dolphin da 0, pero antes escribía un aviso con texto por cada una, de 1,5 a 3,5 microsegundos. Ahora avisa de las 40 primeras y el resto solo las cuenta. Con 1.305 por campo, de 3,4 a 4,1 ms antes y de 0,4 a 0,5 ahora en el navegador de pruebas; la imagen de F-Zero GX sale idéntica con los dos núcleos. La carrera del usuario hace unas 1.300 lecturas de hardware por campo más que las anteriores; que sean de este tipo está por confirmar con su registro.
- «Rendimiento» lleva `seguidas`, `huecoMs` y `seguir` (los campos pedidos sin esperar, lo que pierde el hilo entre ellos y por qué camino), `invalidos` e `invalidosDonde` (accesos a direcciones que no existen, por campo y de qué código salen) y `trMCiclos` (millones de ciclos de la consola por campo en código traducido).

## 0.81.21 (21/12/2026)

Informado por el usuario con Xenogears (SLUS-00664): los trucos parecen quedarse puestos, no quitarse al apagarlos o no hacer efecto al ponerlos, y los objetos de curación no funcionan en los combates de Gears. Revisado el motor de trucos de PlayStation con sus estados del 19/12: tres fallos del núcleo, ninguno de la app.

- Al quitar un truco (y al tocar cualquiera: la app vacía la lista y vuelve a mandar los activos), PCSX escribía en cada dirección el valor que había cuando se puso, sin mirar la condición del truco (D0, E0 y las demás) ni si la memoria seguía con el valor del truco. Los trucos «en combate» de Xenogears cambian instrucciones del combate solo mientras está cargado, con una condición; al quitarlos en otro momento, el núcleo escribía un trozo de código viejo encima de lo que hubiera en esa dirección, y ese código estropeado se quedaba en los estados guardados. Ahora (`nucleos/psx_trucos.patch`, núcleo recompilado): el valor de antes se guarda la primera vez que el código cambia la memoria de verdad; al quitarlo, solo se devuelve si su condición se cumple (si la condición lee lo que escribe el truco, se mira con el valor de antes) y la memoria sigue con el valor del truco; y se quitan del último al primero, por si dos trucos escriben en la misma dirección (`PuchiDeshacer`, `PuchiQuitarTrucos`).
- Un estado guardado con un truco puesto llevaba ese cambio dentro: al cargarlo con el truco apagado, el truco seguía haciendo efecto y ya no había forma de quitarlo. Ahora el estado guarda al final lo que había antes de cada truco puesto (`PuchiGuardarTrucos`, en los últimos 8 KB del estado, que PCSX deja libres, con su firma y su suma de control; el tamaño no cambia), y al cargarlo se deshace lo que siga escrito (`PuchiCargarTrucos`); los trucos puestos se vuelven a escribir en ese momento sobre el valor de verdad. Los estados de antes de esta versión no lo llevan: lo que tengan de un truco se queda hasta que el juego vuelva a cargar esa parte (en Xenogears, el siguiente combate) o se cargue la partida de la tarjeta de memoria.
- La caché de instrucciones del intérprete solo se vaciaba al poner o quitar un truco. Un truco que cambia el código del juego, escrito al acabar la imagen en la que el juego carga ese código, no se notaba mientras la instrucción vieja siguiera en la caché. Ahora se vacía cada vez que un truco cambia la memoria.
- Al reiniciar la consola, los valores de antes se olvidan: la memoria empieza de cero (`PuchiOlvidarTrucos` en `EmuReset`).
- Pruebas (navegador): dos trucos sobre la instrucción del color del disco de prueba, el segundo con condición, y un guardado rápido con el truco puesto cargado sin él y con él. Con el núcleo anterior falla en los dos puntos (verde y rojo en lugar de azul).

## 0.81.20 (21/12/2026)

Registro del usuario con F-Zero GX (v0.81.19, x1,5, un hilo, DualShock 4): «cuando le doy al turbo tiene caídas importantes de FPS hasta los 45 o así». En la carrera, la consola de 8,7 a 10,9 ms por campo (procesador de 5,1 a 6,2 y tarjeta gráfica de 3,6 a 4,7), de 58,3 a 58,9 campos por segundo y de 31 a 50 perdidos cada 30 s; en el último tramo, 53,3 imágenes por segundo y 122 campos perdidos en 18 s.

- Causa (con los estados del usuario, solo en la carpeta temporal de trabajo, y el núcleo con una traza): el efecto del turbo lee una copia del EFB de 320 x 224 con otro formato de textura del mismo tamaño por punto, 12 veces por campo. Dolphin reinterpreta la copia en la tarjeta gráfica en una textura nueva (`CreateReinterpretEntry`) cada vez que el juego la usa, aunque sea la misma copia, y no vuelve a encontrar esa textura (su paso de memoria no cuadra con el de una copia): la guarda 64 campos antes de soltarla. Con el turbo, 12 texturas y 12 framebuffers nuevos por campo (`createTexture`, `createFramebuffer` y `texStorage3D` en WebGL) y cientos de texturas vivas (a x1,5, unos 480 x 336 cada una: cerca de 500 MB). Pasa igual con el núcleo de la v0.81.18, así que viene de la v0.81.0. Las copias con paleta (v0.81.19) hacían lo mismo, aunque F-Zero GX no las usa.
- Arreglo (parche de Dolphin): cada entrada sacada de una copia del EFB (reinterpretada o con paleta) guarda de qué copia sale (su `id`) y una clave con el formato de la textura y, con paleta, todos sus bytes y su formato (`puchi_fuente` y `puchi_clave` en `TCacheEntry`); antes de crear otra, `PuchiDerivada` busca una igual en esa dirección y la reutiliza. De paso suelta las de paleta de esa dirección que no se han usado en este campo ni en el anterior, para que su textura vuelva al grupo (las reinterpretadas no, porque Dolphin las trata como copias). Una copia nueva del EFB tiene otro `id`, así que lo sacado de la anterior no se reutiliza.
- Con la carrera y el turbo pulsado en el mismo campo, en el banco de pruebas: de 120 a 0 texturas creadas cada 10 campos, de 160 a 40 dibujos de utilidad (los mismos que sin turbo) y la tarjeta gráfica de 10,2 a 6,6 ms por campo; las imágenes salen iguales píxel a píxel cada 10 campos. La captura del mapa de Twilight Princess sale igual que con la v0.81.19.
- «Rendimiento» de GameCube lleva `texNuevas` (texturas que Dolphin ha tenido que crear por campo, `gc_medida` 34) y, si las hay, `copiasReusadas` (copias reinterpretadas o con paleta reutilizadas por campo, `gc_medida` 35; con el turbo, 12).

## 0.81.19 (21/12/2026)

Registros del usuario con Wind Waker (GZLP01, europeo) y Twilight Princess (GZ2E01), con uno y dos hilos y a x1 y x2, y una captura de fotograma de Twilight Princess, solo en la carpeta temporal de trabajo. Los dos van bien: Wind Waker con dos hilos a x2, a 49,1 campos por segundo de 50 (procesador a 14,9 ms y tarjeta gráfica a 8,6 ms por campo, el 96 % del procesador en código traducido); Twilight Princess a 59 y 60 de 60 (procesador de 6 a 9 ms). En Twilight Princess el mapa sale negro, y el usuario pide x1,5 porque x2 a veces consume demasiado.

- Mapa de Twilight Princess: el juego dibuja el mapa en el EFB, lo copia a una textura de 8 bits y lo lee como textura con paleta (C8). Dolphin aplica la paleta a la copia en la tarjeta gráfica con un búfer de texturas, que WebGL 2 no tiene; sin él, no hacía la copia en la tarjeta y leía la textura de la memoria de la consola, vacía con «copias del EFB solo a textura»: el índice 0 de la paleta, un cuadro negro. Ahora la paleta va en una textura 2D de enteros de 256 x 64 (`R16UI`, en anillo por filas) y el sombreador la lee con `texelFetch` (`Puchi::g_paleta_2d` en `OGLConfig.cpp`, `UploadTexelBuffer` en `OGLVertexManager.cpp`, `GeneratePaletteConversionShader` en `TextureConversionShader.cpp`), con muestreo por puntos en la unidad 0. Con la captura, el mapa sale como con el dibujo por software de Dolphin (diferencia media en su zona de 5,6, 4,4 y 4,2 por canal; antes, 98, 81 y 43). «Rendimiento» lleva `paletas` (`gc_medida` 33) cuando las hay.
- Resolución x1,5 (960 x 720): la escala del EFB de Dolphin ya era un número con decimales, pero `GetEFBScale` la devolvía entera y `EFBToScaledX` la truncaba. Ahora es `float` con redondeo hacia abajo al escalar y la medida del EFB redondeada (960 x 792). Ajuste nuevo `gc_ajuste(9, décimas)` (`Puchi::g_escala_efb`); el entero de Dolphin (`GFX_EFB_SCALE`) va al de arriba. Con la captura de Twilight Princess, x1,5 reducida a 640 x 480 se diferencia de x2 en 1,9 por canal (x1 frente a x2, 3,5): la geometría cuadra. En Pantalla: x1, x1,5, x2 y x3 (`FACTORES_GC`).
- Caché de los módulos: la traducción de un módulo (y su clave en la caché) dependía de los otros módulos ya puestos y de sus casillas en la tabla, porque las llamadas a ellos iban por su casilla. Con la caché, los módulos se ponen antes que la primera vez y la clave cambiaba: Wind Waker volvía a traducir 18 de sus 19 módulos al abrir (unos 7 s, uno de 2 KB esperó 3,3 s en la cola). Ahora un módulo se traduce solo con el ejecutable, y sus llamadas a funciones de otros módulos buscan la casilla en el mapa al llamar, como una llamada por puntero (`dinamicas` en el traductor, `llamadaPorMapa`): el mismo código vale con cualquier orden de carga, y quitar un módulo ya no obliga a quitar los que lo llamaban. Antes, una llamada a un módulo que aún no estaba puesto volvía a Dolphin. Con F-Zero GX en el banco de pruebas, la segunda vez el ejecutable y el módulo de la carrera salen de la caché.
- Twilight Princess no tiene ningún módulo traducido (`trModulos` no sale en su registro) y su código de módulos (unos 0x80EA0000) lo hace Dolphin, un 3 % del procesador. Sin el disco ni un estado del juego no se puede ver por qué la app no encuentra su lista de módulos.
- Disco de prueba: cuadro nuevo en (608, 140, 24, 60), un cuadrado copiado del EFB a una textura de 8 bits y dibujado como C8 con una paleta (verde con la paleta aplicada, rojo sin ella; con el núcleo anterior sale rojo). `scripts/reproducir_fotograma_gc.mjs` admite `--resolucion 1,5` y `NUCLEOS=<carpeta>` para probar otro núcleo.
- Pruebas: la copia con paleta en la prueba de navegador del disco, prueba de navegador nueva con x1,5 (lienzo de 960 x 720 con la misma imagen) y prueba unitaria de un módulo que llama a otro por el mapa (sin el otro, vuelve a Dolphin con su dirección; con él, lo llama; la traducción sale igual antes y después de ponerlo).

## 0.81.18 (21/12/2026)

Contador de FPS en PlayStation 2 y GameCube, pedido por el usuario.

- Interruptor «Contador de FPS» arriba del menú del juego, justo debajo de «Seguir jugando», solo en PlayStation 2 y GameCube (`conContadorFps` en `Juego.tsx`). Es un ajuste general (`ajustes.contadorFps`, apagado por defecto) y se anota en el registro («Contador de FPS»).
- Contador en la esquina de arriba a la izquierda de la imagen (`ContadorFps`, `.contador-fps`): las imágenes que se ven por segundo y, debajo, la velocidad del juego frente a la consola en %. Con el avance rápido, debajo de su marca. Se pinta en la página: no recoge toques ni sale en las capturas de los estados.
- Medida (`MedidorFps` en `src/lib/contadorFps.ts`): cada medio segundo, con lo del último segundo, a partir de dos cuentas de la sesión que no se ponen a cero (`Sesion.cuentas`). Con ritmo propio, el hilo manda con cada imagen los fotogramas del juego hechos desde que se abrió (`juego` en el evento `imagen`, `totalHechos` en `RitmoPropio`). En pausa, la medida empieza de nuevo.
- Pruebas: `contadorFps.test.ts` y prueba de navegador con el disco de GameCube (el interruptor en su sitio, el contador con cifras y nada en Game Boy Advance). Con el disco de PS2, 60 FPS y el juego al 100 % en el navegador de pruebas.

## 0.81.17 (21/12/2026)

Registro y estados del usuario con la v0.81.16 (F-Zero GX: «continúa rascando un poquito», sobre todo al cambiar de circuito, el sonido y las imágenes), solo en la carpeta temporal de trabajo. En la carrera, el juego va a 59,9 campos por segundo con 1 perdido cada 30 s. Al cambiar de circuito, dos parones de 2,3 y 1,5 s (294 y 149 campos perdidos) con 37 y 12 sombreadores nuevos: Dolphin los compila y espera el resultado de cada uno (de 60 a 120 ms). Al abrir el juego, unos 5 s con buena parte del código en el intérprete de Dolphin: las funciones donde el juego se para a mitad llegan una a una desde el hilo del traductor, detrás del análisis de lo que sale de la caché (esperas de hasta 3,1 s), y las que se piden antes de acabar ese análisis se quedan para siempre sin traducir.

- Sombreadores sin parar el juego (parche de Dolphin): en mitad de la partida, Dolphin pide a WebGL compilar y enlazar y no pregunta por el resultado. Al acabar cada imagen mira si ya está con `KHR_parallel_shader_compile` (sin esperar, en orden, y como mucho unos 4 ms de consultas por imagen); cuando está, lo comprueba, lo prepara y lo usa. Mientras, los dibujos que lo necesitan se saltan (modo `AsynchronousSkipRendering` de Dolphin, sin hilos de compilación). Las etapas quedan puestas al momento y el programa se enlaza en el mismo dibujo que lo pide, sin esperar a la imagen siguiente. Un programa aún sin comprobar que llegue a usarse por otro camino se termina antes (`PuchiTerminar` en `SetPipeline`). Al abrir el juego, la lista de la vez anterior se sigue preparando entera antes de empezar. Con el disco de prueba, 3 combinaciones y 6 dibujos saltados en la primera imagen; con la carrera de F-Zero GX desde cero, 42 combinaciones y 2.728 dibujos saltados en los primeros 30 campos, sin fallos. El navegador de pruebas no tiene la extensión: aquí la espera pasa al final de cada imagen y el tiempo total queda igual (9,8 s frente a 9,5 s). Safari la tiene desde iOS 14.5; si de verdad compila en paralelo en el iPhone solo se verá en su registro. Interruptor por juego en Pantalla, «Sombreadores sin parar el juego» (`sombreadoresGc`, activado, `gc-sombreadores`, `gc_ajuste(8, …)`), que reabre el juego en el mismo punto.
- «Rendimiento» de GameCube lleva `sombSinEsperar` (1 sin la extensión, 2 con ella), `sombPedidos`, `sombListos`, `sombSaltados` (dibujos), `sombPendientes`, `msSombPedir`, `msSombConsulta`, `msSombPreparar`, `msSombMax` (lo más en una imagen) y, si alguno no enlaza, `sombFallidos` (`gc_medida` 23 a 32).
- Arranque con lo de la vez anterior: el hilo del traductor apunta por juego las direcciones donde el juego se ha parado a mitad de una función (`puntos-<clave>.bin` en la caché, por el código del ejecutable o del módulo, como mucho 50.000) y, al volver a abrirlo, traduce todas esas funciones juntas en un solo módulo (`reanudaciones` y `lote` del traductor, mensaje `lote`), en lugar de cientos de peticiones una detrás de otra. En la carrera de F-Zero GX, 116 funciones (2.102 entradas) del ejecutable y 394 (15.038) del módulo de la carrera.
- Lo que sale de la caché se vuelve a analizar sin generar el código (`soloAnalisis`; con el ejecutable de F-Zero GX, 503 ms en lugar de 972), y las peticiones de continuación que llegan mientras esperan a ese análisis en lugar de quedarse sin traducir. Con los estados de la carrera, en el banco de pruebas: con la v0.81.16 el procesador no pasa del 97 % en código traducido en 240 campos y hay esperas de hasta 5,5 s; ahora llega al 99,9 % en el campo 120 (37,5, 82,8 y 95,6 % en los campos 30, 60 y 90). «Arranque de GameCube» dice `reanudaciones de la vez anterior` (o `reanudaciones sin poner` con el error) y «Rendimiento», `trLotes`, `trLoteFunciones`, `trLoteEntradas` y `trMsLotes`.
- Sin hilos de compilación de sombreadores (`GFX_SHADER_COMPILER_THREADS` a 0): en WebAssembly no hay contextos compartidos.
- Pruebas: el análisis sin código da las mismas casillas y el lote de reanudaciones vuelve igual que la reanudación de una función (unitaria); la opción en la clave de reapertura (unitaria). La prueba de navegador del disco de prueba espera a las cuatro partes de la imagen: cada una sale en la imagen en que su combinación está lista (la de profundidad sigue fallando con la profundidad al revés).

## 0.81.16 (21/12/2026)

Registros del usuario con la v0.81.15 (una carrera de F-Zero GX, Eternal Darkness y Mario Power Tennis), una captura de fotograma de F-Zero GX y los estados de Mario Power Tennis, solo en la carpeta temporal de trabajo. F-Zero GX: la caché del código traducido ya acierta (el ejecutable en el campo 2 y el módulo de la carrera en el 30), 128 combinaciones de sombreadores preparadas en 206 ms y, en la carrera, de 20 a 43 campos perdidos cada 30 s (antes, de 94 a 131), con la tarjeta gráfica a 4,1 a 4,7 ms por campo y unas 770 llamadas de estado ahorradas. Eternal Darkness va bien, con algo de retraso en el sonido. Mario Power Tennis va a 20 campos por segundo de 60: todo el procesador en el intérprete de Dolphin (48 ms por campo), sin rastro del código traducido, y la tarjeta gráfica a 28 ms.

- Sonido directo: el mezclador de Dolphin guarda el sonido en una cola de granos para aguantar los saltos de la salida de audio de un ordenador. Medido con la carrera de F-Zero GX: la cola se queda en unos 12,5 granos, unos 50 ms de sonido que se suman a la cola de la app. Aquí el sonido se saca en el mismo hilo y en el mismo campo en que lo produce la consola, así que esa cola sobra. Ahora lo que mandan el DMA de sonido y el disco (DTK) se pasa a 48 kHz en cuanto llega (Hermite de 6 puntos, como el mezclador) y sale en ese campo (`PuchiSacar` en `Mixer.cpp`, `gc_ajuste(7, …)` para volver al mezclador). Con la carrera, el sonido sale 47,7 ms antes, con una correlación de 0,995 con el de antes, las mismas muestras por campo y el mismo espectro, sin clics.
- Juegos que cambian su propio código al arrancar: la app esperaba a ver el ejecutable del disco tal cual en la memoria para traducirlo. Mario Power Tennis no aparecía nunca así y se quedaba sin traducir. Ahora, si el texto de la memoria difiere del del disco en un 10 % o menos y no cambia en dos intentos seguidos (medio segundo), se traduce lo que hay en la memoria, que es lo que hace Dolphin (`compararDol` y `adoptarTextoDeRam`). Si después el juego lo vuelve a cambiar, la comprobación de cada 60 campos lo ve y todo vuelve a Dolphin, como siempre. «Arranque de GameCube» dice `ejecutable cambiado por el juego` con las palabras cambiadas y la primera dirección, o `ejecutable sin encontrar` a los 4 s si difiere demasiado; el error final también lleva esos datos. Sin el disco del juego no se ha podido confirmar que sea esto lo que le pasa a Mario Power Tennis.
- Disco de prueba `prueba-gc-cambia.iso`: el programa cambia una instrucción de su código antes de nada y pinta un cuadro verde si la función cambiada devuelve lo nuevo (rojo con el código del disco). Los otros discos de prueba no cambian.
- Captura de F-Zero GX: sale igual con el dibujo de la app que con el de referencia de Dolphin, por software (en la zona de recarga): el fallo que se ve en el iPhone no está en esa imagen.
- El mezclador de Dolphin cuenta sus repeticiones, saltos y nivel de cola (`gc_medida` 19 a 22), para el banco de pruebas.
- Pruebas: la comparación del ejecutable con la memoria (unitaria) y el disco que cambia su código (navegador; falla sin el arreglo).

## 0.81.15 (21/12/2026)

Registros del usuario con la v0.81.14 y una captura de fotograma de Eternal Darkness: F-Zero GX «va bastante bien», con una pequeña rascada tras un par de minutos; Eternal Darkness se ve y se oye bien, pero el avance rápido no funciona, y hay algún fallo gráfico pequeño. En el registro de F-Zero GX, ya en la carrera, la consola va a unos 11 ms por campo (procesador 6,6 y tarjeta gráfica 4,7) y el juego a 55,6 a 56,9 campos por segundo de 59,94, con unos 100 campos perdidos cada 30 s sin ningún campo de más de 33 ms: el 40 % de las tandas pasan de 13 ms y en las zonas pesadas se acumula retraso. Al abrir, un parón de 1,95 s por 54 sombreadores nuevos. Medido con los estados de la carrera del usuario, solo en la carpeta temporal de trabajo.

- Avance rápido de la GameCube: hacía tandas de hasta 8 campos con una sola imagen, y el juego apenas corría más y se veía a saltos (con el disco de prueba de carga a x2, 3,4 imágenes por segundo). Ahora va campo a campo, como en marcha normal, tan rápido como pueda el núcleo y sin contar como perdido lo que no llega; las 30 imágenes por segundo del avance rápido se cuentan desde el principio de la tanda que dio la anterior (si no, con tandas seguidas salía una de cada dos). Con el disco de prueba, tantas imágenes como campos. Prueba unitaria que falla con el ritmo anterior.
- Lista de sombreadores por juego, como en la N64: Dolphin apunta cada combinación nueva en `/usuario/Cache/<código>.uidcache`, la app la guarda por juego cada 10 s y al salir, y la deja antes de arrancar; Dolphin las compila todas al arrancar (parche en `ShaderCache.cpp`). Con la carrera de F-Zero GX: 116 combinaciones preparadas en 264 ms en el navegador de pruebas, y el primer campo pasa de 1.347 a 450 ms (70 sombreadores menos en él). «Juego abierto» dice `sombreadores: true` y «Arranque de GameCube» y «Rendimiento», `listaSombreadores` y `msListaSombreadores`.
- Parámetros de los sombreadores por bloques: Dolphin subía juntos los de píxeles, vértices y geometría (unos 6 KB) en cuanto cambiaba cualquiera, 880 veces por campo en la carrera (5,3 MB por campo; en el iPhone, más de 300 MB por segundo hacia el proceso de la tarjeta gráfica). Ahora cada bloque va en su propio búfer, se sube solo si sus bytes cambian y no se vuelve a enlazar: 2,6 MB por campo y de unas 2.600 llamadas de enlace a 29.
- Estado de WebGL repetido: Dolphin vuelve a poner en cada dibujo estado que ya está puesto. Los punteros de OpenGL de Dolphin pasan por un envoltorio que sabe el estado y no llama si no cambia: unas 1.040 llamadas menos por campo (`glEnable` de la cara oculta, `glActiveTexture`, máscaras y mezcla). La cara frontal y los muestreadores sí cambian de verdad. En la carrera, de unas 9.000 llamadas a WebGL por campo a unas 6.600 y de 8,5 a 5,8 MB subidos. Las imágenes de la carrera salen idénticas a las de la v0.81.14 en los siete puntos comparados, y el disco de prueba igual con uno y con dos hilos. «Rendimiento» lleva `kbParametros`, `kbVertices` y `glSaltadas` por campo.
- Caché del código traducido: el registro del usuario no muestra ningún acierto. Sin saber aún la causa: el guardado ya no escribe un temporal para renombrarlo después (un paso más que podía fallar); escribe el fichero final y comprueba lo escrito. «Arranque de GameCube» dice al empezar qué hay guardado (`caché`, con ficheros y KB) y tras cada guardado `caché guardada` o `caché sin guardar` con el error, y la huella del ejecutable (`trHuella`).
- La captura de fotograma de Eternal Darkness sale con ruido arriba también con el dibujo por software de Dolphin, y la anterior, hecha con un hilo, salía bien: la grabación con dos hilos no es fiable. «Capturar fotograma» lo avisa si el juego va con dos hilos.
- Pruebas: el avance rápido (unitaria), la lista de sombreadores al volver a abrir el juego y los guardados de la caché (navegador).

## 0.81.14 (21/12/2026)

Petición del usuario con la v0.81.13 («aplica mejoras 1 a 4, todas», «hagamos una tirada larga» y «ajusta también la lectura de la hora, rasquemos cada ms»): dos hilos en GameCube, traducción en segundo plano, código traducido guardado entre sesiones y medir el retraso del mando a la pantalla, más la lectura de la hora en código traducido. Medido con el código y los estados de la carrera de F-Zero GX del usuario, solo en la carpeta temporal de trabajo.

- Traducción en su propio hilo (`traductorGc.worker.ts`, creado desde el hilo del motor, y `TraductorAparte` en `traductorGcAparte.ts`): el ejecutable, los módulos `.rel` y las continuaciones se traducen y se compilan sin parar el juego, que sigue con el intérprete de Dolphin hasta que llega lo traducido; el hilo manda el módulo de WebAssembly ya compilado (si el navegador no deja, los bytes). Antes, la traducción paraba el juego: en F-Zero GX, 1,1 s el ejecutable y 2,9 s el módulo de la carrera. Ahora el ejecutable llega en unos 3 s sin parar nada y el módulo de la carrera (29 MB de WebAssembly) en 2,7 s; ponerlo cuesta 4 ms al juego. Los módulos se traducen reubicables (la base de la tabla es un global que se fija al ponerlos, `reubicable` y `reubicar` en el traductor) para poder guardarlos. En marcha da lo mismo que traducir en el hilo del juego (mismas cuentas por campo). Si el hilo no arranca, falla o no entrega el ejecutable en 30 s, se traduce en el hilo del juego como antes (`traductor sin hilo` en el rastro); su error ya no sube al hilo del juego, que antes lo daba por caído y se paraba (lo encontró la prueba nueva).
- Código traducido guardado en el iPhone (`cacheGc.ts`, OPFS, carpeta `traducido`, comprimido con gzip): el ejecutable y cada módulo, con su clave por el código y las direcciones de Dolphin, y se borra lo de versiones anteriores de la app. La segunda vez que se abre F-Zero GX, el ejecutable sale de la caché en el campo 3 o 4 (unos 40 ms) y el módulo de la carrera en el campo 5 (12 ms del juego); ocupan unos 0,9 y 3,2 MB. Lo sacado de la caché se vuelve a comparar en el hilo del traductor, sin prisa: si no coincide, se borra. «Arranque de GameCube» dice `ejecutable de la caché` y `módulo de la caché`.
- Continuaciones pedidas al hilo: mientras se traduce una, Dolphin marca esa dirección como «sin traducción» y sigue con su intérprete; la casilla que llega después manda sobre la marca. Sin la marca, un bucle del intérprete volvía a preguntar en cada vuelta (1,1 millones de llamadas en un campo de la carrera; con ella, 1.543 peticiones en total). Las continuaciones que ya cubre una reanudación de la misma función se contestan sin traducir.
- Lectura de la hora (`mftb`) en código traducido, con la misma cuenta que `GetFakeTimeBase` de Dolphin (`gc_tr_reloj` da la dirección de los contadores de CoreTiming; con la consola acelerada, 0 y sigue yendo a Dolphin). En la carrera, del campo 100 al 240, las vueltas a Dolphin por instrucciones no traducidas bajan de 283 a 93 por campo y los bloques que hace el intérprete de Dolphin de 538 a 278. Lo que queda son `rfi`, `sc`, `mtmsr` con una interrupción pendiente y el DMA de la caché bloqueada, que tiene que hacer Dolphin.
- Dos hilos (`dolphin2h`, `MAIN_CPU_THREAD` con un hilo de Emscripten para el dibujo, que crea su propio lienzo y manda cada imagen al hilo del motor en cuanto la presenta, `puchiImagen`): solo con la app aislada, como la PS2. Los estados paran el dibujo mientras se guardan o se cargan (`PausaDibujo`). F-Zero GX y otros 43 juegos van siempre con un hilo: Dolphin les pone `CPUThread = False` y, forzados, se desincronizan («FIFO: Unknown Opcode»; `soloUnHiloGc`). Con el disco de prueba de carga, 593 imágenes en 600 campos con los dos hilos. Ajuste por juego «Dos hilos (en pruebas)», apagado: sin probar en el iPhone.
- Retraso del mando a la imagen: cada cambio de botones lleva su hora (`horaComun`) y la primera imagen hecha con él la devuelve; «Rendimiento» lleva `msMandoImagen` (mediana), `msMandoImagenP90` y `cambiosMando`. Es lo que añade la app; el juego suma el suyo, que no se ve desde fuera. Con dos hilos, la imagen sale en cuanto el hilo de dibujo la presenta, sin esperar al final de la tanda.
- Pruebas: los módulos reubicables (unitaria), la caché (unitaria), la traducción en su hilo y la caché al volver a abrir el juego (navegador) y un hilo del traductor que no arranca (navegador, con `puchiemulator-gc-tr-aparte` a `roto` en localStorage).

## 0.81.13 (20/12/2026)

Registro del usuario con la v0.81.12, sus estados de la carrera de F-Zero GX y una captura de fotograma («casi ya lo tenemos, optimicemos al máximo»; después, «es importante que el lag sea nulo»). En el registro, el código traducido hace el 99,5 % del procesador, pero la consola va a unos 16 ms por campo con 16,7 de margen (procesador 11, GPU de 4,3 a 4,9): el juego avanza de 47 a 49 campos por segundo, pierde unos 330 cada 30 s y el sonido se estira. Las continuaciones costaron 1,65 s en los primeros 30 s (2.000) y, ya en la carrera, una llegó a 248 ms (el juego «como colgado»). Con los estados de la carrera (solo en la carpeta temporal de trabajo) se ve todo aquí.

- Caché bloqueada y tubería de órdenes en el código traducido: casi todos los accesos al hardware de la carrera (unas 45.000 lecturas y 25.000 escrituras por campo en la caché bloqueada de 0xE0000000 y unas 40.000 escrituras en la tubería de órdenes de la GPU, 0xCC008000) iban a Dolphin por la tabla de funciones. Ahora el código traducido los hace directamente en la memoria de Dolphin, que le da sus direcciones (`gc_tr_hardware`: el puntero y el principio de la tubería, la función que la vacía al llegar a 32 bytes, `gc_tr_fifo`, y la caché con su tamaño). Funciones de ayuda `hwL` y `hwE` en el módulo principal, que usan también los módulos y las continuaciones; el resto del hardware sigue yendo a Dolphin. Con el estado de la carrera, la RAM queda igual a los 250 campos y las llamadas al hardware de Dolphin bajan de 22,4 y 20,7 millones a 57.000 y 26.000; el procesador, de 4 a 8 ms menos por campo en el navegador de pruebas. Prueba unitaria que falla con el traductor anterior.
- `mffs` y `mtfsf` traducidos, y `fctiw` con el modo de redondeo del FPSCR (al más cercano, hacia cero, hacia +inf o hacia -inf, como `ConvertToInteger` de Dolphin; antes, siempre al más cercano). La carrera redondea hacia abajo guardando el FPSCR con `mffs`, poniendo el modo con `mtfsb1` y devolviéndolo con `mtfsf` (en una función del módulo de la carrera y en dos funciones grandes de la física), y esas funciones se iban enteras al intérprete de Dolphin. Un `mffs` que solo guarda el FPSCR para devolverlo con `mtfsf` no pide FPRF en su función. Programa de prueba propio `redondeo.s` (fctiw con los cuatro modos, el floor de F-Zero GX y `mtfsf` con máscaras parciales): con el traductor anterior una suma sale distinta de Dolphin; con el nuevo, todas iguales y sin vueltas a Dolphin. Con el estado de la carrera, el procesador baja otros 4 ms por campo aquí. Prueba unitaria nueva.
- Reanudación por función: tras una pausa a mitad de una función (fin de la rebanada de tiempo o una interrupción), antes se traducía una continuación para cada punto, unas 4 por función en la carrera, con el juego parado mientras se generaba cada una. Ahora la primera pausa en una función la traduce entera, en un módulo aparte, con una entrada en cada bloque y detrás de cada llamada (`reanudacion` en el traductor; cada entrada es una función pequeña que llama a la de la función con el bloque y su dirección); las pausas siguientes en esa función ya están en el mapa, que no pisa las entradas de otras funciones. Si la dirección no es una de sus entradas, la continuación de siempre. Con el estado de la carrera, en 250 campos: de 2.160 peticiones a 543, de 2.616 a 779 ms de traducción, desde el campo 100 de 731 a 114 ms, y el peor campo de 51,6 a 14,2 ms; el procesador, de unos 26 a unos 13 ms por campo en el navegador de pruebas. Los nueve programas de prueba propios dan lo mismo que Dolphin con y sin reanudación. La RAM de la carrera difiere en 13 palabras (marcas de tiempo): los ciclos de un bloque con una llamada se descuentan ahora en dos tramos, antes y después de ella. Pruebas unitarias nuevas.
- XFB al momento (la imagen al copiarla y no en el campo siguiente): probado y descartado. En la app cada campo termina en el cambio de campo y la imagen se recoge entonces, así que ya sale en el mismo campo; con y sin él, las imágenes de la carrera son idénticas.
- Captura de fotograma del usuario: reproducida aquí, sale igual que con el dibujo por software de Dolphin (diferencia media de 6 por canal). La raya fina a la altura de los tiempos también sale en la referencia.
- «Rendimiento» lleva `trReanudaciones` y `trEntradasReanudacion` y, para seguir, los accesos al hardware que aún llegan a Dolphin (`trHwLecturaCaliente` y `trHwEscrituraCaliente`, tablas 3 y 4 de `gc_tr_calientes`, uno de cada 16 contado).

## 0.81.12 (20/12/2026)

Registro del usuario con la v0.81.11 y una captura de fotograma de la zona de turbos de F-Zero GX: la carrera ya va «muy fluida», pero con lag, ratos en que parece colgada y el sonido rascando un poco. En el registro, el código traducido hace el 96 % del procesador y la consola va a unos 14 ms por campo de 16,7 de margen, pero el juego avanza de 52 a 54 campos por segundo de 60, con 35 a 44 imágenes, de 170 a 227 campos perdidos cada 30 s, parones de hasta 147 ms y el sonido estirado entre un 42 y un 55 %.

- Ritmo de la GameCube: desde la v0.81.10, con el juego atrasado (un parón de más de 67 ms), el hilo hacía un campo por tanda y tiraba el resto del retraso; los campos rápidos que venían después no lo recuperaban y el juego se quedaba a un 88 % de su velocidad, que también estiraba el sonido. Ahora la GameCube guarda hasta 6 campos de retraso (unos 100 ms) y los recupera haciéndolos seguidos, cada uno con su imagen, mientras el coste medio quepa en el paso; un parón más largo se salta (`unoConDeuda` en el núcleo, `MAX_DEUDA` en `ritmoPropio.ts`; `deUno` cuenta los campos hechos con retraso). Con una simulación del registro del usuario (campos de 12 ms con picos de 20 y dos parones de 90 ms por segundo), el ritmo anterior da 52,8 campos por segundo, como en el iPhone, y el nuevo 59,9, sin campos perdidos. Tres pruebas unitarias nuevas.
- La ordenación de F-Zero GX en Dolphin: la carrera ordena cada campo con el qsort de la biblioteca de C del juego, que está en `main.dol` pero solo la llama el módulo de la carrera, así que se traduce con el módulo (v0.81.11). Antes de traducir el módulo, Dolphin intentaba seguir a mitad de esa función tras una pausa, no la encontraba en `main.dol` y marcaba esas direcciones como «sin traducción» (`g_tr_no`) para siempre. Desde entonces, cada pausa dentro de la ordenación dejaba el resto en el intérprete, con una entrada y una salida del código traducido en cada comparación: unos 12.000 bloques de Dolphin y 2.800 vueltas por campo (el registro del usuario decía 10.600 bloques). Ahora, al poner un módulo, se quitan esas marcas de las funciones de fuera que traduce (`gc_tr_region(lo, len, 3)`, `Puchi::LimpiarNo`, `funcionesDeFuera`). Con el código y el estado de F-Zero GX (solo en la carpeta temporal de trabajo), Dolphin pasa a unos 400 bloques por campo y el procesador de 26,4 a 24,8 ms por campo en el navegador de pruebas (el resto es el dibujo por software). Prueba unitaria nueva.
- Medidas para seguir: tablas de las direcciones que más hace el intérprete de Dolphin (con sus ciclos), de las vueltas por una instrucción que no se traduce y de los saltos a direcciones sin traducir (`gc_tr_calientes`, `Puchi::ContarCaliente`, `leerCalientes` y `textoCalientes`), y el tiempo de las continuaciones. «Rendimiento» lleva `trDolphinCaliente`, `trNoSoportadasCaliente`, `trSinTraducirCaliente`, `trMsContinuaciones` y `trContinuacionMaxMs`. Con el estado del menú, las continuaciones cuestan unos 650 ms en los primeros 50 campos (hasta 11 ms cada una) y bajan a menos de 10 ms cada 50 campos al cabo de unos 10 s.
- Captura de la zona de turbos: reproducida aquí, sale igual que con el dibujo por software de Dolphin (diferencia media de 5 por canal, solo el tramado y los bordes) y WebGL no rechaza ningún dibujo. El defecto no está en esas dos imágenes: puede ser del iPhone o de otro momento.

## 0.81.11 (20/12/2026)

Petición del usuario con la v0.81.10: F-Zero GX ya es jugable y fluido en la carrera, con bajones. En su registro, en la carrera solo el 45 % del procesador va en código traducido: la carrera no está en `main.dol` sino en un módulo que el juego carga del disco al empezar (el módulo 1, con 1,4 MB de código, y el 8, el del título). Esos módulos (`.rel`) los hacía siempre el intérprete de Dolphin.

- Módulos traducidos: cada 30 campos la app recorre la lista de módulos cargados del sistema operativo de la consola (`modulosEnRam`, desde 0x800030C8) y traduce cada módulo nuevo en un módulo de WebAssembly aparte, que importa la memoria, la tabla y las funciones de ayuda del de `main.dol` y pone sus funciones en la tabla compartida (`traducirModulo`, `opciones.modulo` del traductor con `slotBase` y `externas`). Las llamadas entre el módulo y `main.dol` van por la tabla con `call_indirect`, nunca con llamada de cola a la otra instancia (la causa de los cierres de la v0.81.6). Las funciones de `main.dol` que solo llama el módulo se traducen dentro del módulo (`otrosTextos` en el análisis). Si el juego quita o cambia un módulo, sus funciones salen del mapa (`revisarModulos`, `textoCambiado`, `gc_tr_region`) y una invalidación de la caché de instrucciones en su texto también lo quita (`TraducidoInvalidar`, medidas 18 y 19 de `gc_tr_medida`). Las continuaciones solo buscan en los módulos que siguen puestos.
- Mapa de funciones en dos niveles: el de antes cubría solo el texto del DOL; ahora cubre los 24 MB de la RAM, con un primer nivel de 6.144 entradas y páginas de 4 KB que se crean al traducir (`PaginaMapa`, `gc_tr_pagina`, `buscarMapa` en el generador). `g_tr_no` (la caché de «aquí no hay función») va en cada página.
- Fallo del traductor que afectaba a todos los juegos: las direcciones sin el bit alto (un puntero nulo, por ejemplo) se leían de la RAM física, y Dolphin, sin traducción para ellas, avisa «Invalid read» y devuelve 0. Con el módulo de la carrera de F-Zero GX traducido, una función leía con un puntero nulo «GFZE» (el código del disco, al principio de la RAM) en lugar de 0, seguía con basura y acababa borrando código. Ahora esas direcciones van a Dolphin como el hardware (`noRam` en `generador.js` y las cargas y guardados cuantizados en `traductor.js`). Prueba unitaria que falla con el traductor anterior.
- Con el código de F-Zero GX y su estado en el menú (solo en la carpeta temporal de trabajo): el módulo 1 son 4.388 funciones y 29,6 MB de WebAssembly, traducidas en 2,4 a 3,4 s; el 8, 256 funciones y 1,4 MB. En el menú, el código traducido pasa del 21 al 96 % de los ciclos y la mediana por campo de 19,9 a 9,0 ms, con la imagen igual. Un recorrido de 640 campos llega a registrar el nombre y a guardar. La carrera no se puede ver aquí: mi disco de F-Zero GX solo lleva el código y el juego se para al cargar sus datos.
- Memoria: compilar el módulo 1 llega a unos 180 MB en el motor de Safari para Linux. Por si en el iPhone cerrara la app, el rastro del arranque anota «traduciendo módulo» antes de cada uno; si la app se cierra ahí, al volver a abrirla ese juego sigue sin traducir módulos hasta la siguiente versión (`sinModulosGc` y `marcarSinModulos` en `src/lib/cierreGc.ts`, opción `gc-modulos` del núcleo) y el registro lo dice. Pruebas unitarias nuevas.
- «Rendimiento» lleva `trModulos`, `trModulosTraducidos`, `trModulosFunciones`, `trModulosKbWasm`, `trModulosMs` y, si los hay, `trModulosQuitados` y `trModulosFallidos`; el rastro del arranque, cada módulo traducido, quitado o sin traducir.

## 0.81.10 (20/12/2026)

Captura de fotograma del usuario con la carrera de F-Zero GX y registros de la v0.81.9 de los dos juegos. Reproducida aquí con el FifoPlayer de Dolphin: con el dibujo por software de Dolphin la imagen sale bien (el Blue Falcon, la pista y la ciudad de noche), y con el de la app (OpenGL sobre WebGL 2) faltaban la pista y el coche y el suelo y el cielo tapaban todo. Los datos que manda el juego (el procesador y el código traducido) están bien: los fallos eran del dibujo, y se ven igual aquí que en el iPhone.

- Texturas del framebuffer: WebGL rechazaba unos 250 dibujos por imagen porque Dolphin dejaba la imagen del EFB enlazada a la unidad de textura 0 tras copiarla a una textura, y WebGL no deja dibujar en una imagen enlazada a una unidad que el programa puede leer. Ahora se sueltan al empezar a dibujar en ella, como hace Vulkan.
- Profundidad: desde la v0.81.0 la profundidad iba al revés en el borrado y en la comparación (efecto del parche que quitó el rango de profundidad invertido, que WebGL no admite), y lo lejano tapaba lo cercano. Arreglado en el motor de OpenGL de Dolphin, como en Vulkan. Afectaba a todos los juegos en 3D; también puede ser la causa de la pantalla en negro de Eternal Darkness.
- Alfa de destino: sin mezcla de dos fuentes en WebGL, los dibujos con alfa de destino mezclaban con el alfa constante y no con el suyo; F-Zero GX lo usa en casi todo (brillos, cielo y transparencias lavados). Ahora esos dibujos mezclan y escriben su propio alfa (`Puchi::g_alfa_destino`). Con la captura, la imagen queda casi igual que la del dibujo por software (diferencia media de 6 por canal; antes, 41).
- Ritmo: con la consola algo por encima de su tiempo (F-Zero GX a unos 17 ms por campo con 16,7 de margen), el hilo juntaba hasta 4 campos por tanda con una sola imagen: 15 a 20 imágenes por segundo con el juego a 50. Ahora la GameCube, cuando va atrasada, hace tandas de un campo con su imagen (`unoSiAtrasado` en el núcleo, como las de la PS2 con dos hilos pero sin adelantar). «Rendimiento» lleva `deUno`. Prueba unitaria nueva.
- Disco de prueba: un cuadrado verde cercano y encima uno rojo lejano con la prueba de profundidad (608, 40). La prueba de navegador de GameCube lo comprueba: con el núcleo de la v0.81.9 sale rojo y falla.
- `scripts/reproducir_fotograma_gc.mjs`: `--software` (dibujo por software de Dolphin como referencia), `--desde`, `--alfa` y, con `DIAG_GL=1`, el estado de WebGL de cada dibujo, los dibujos que WebGL rechazaría y el código de cada programa; `SALTAR_PROG` no hace los dibujos de los programas que se le dan.

## 0.81.9 (20/12/2026)

Petición del usuario con la v0.81.8: F-Zero GX ya llega a la carrera, pero con muchos fallos de imagen, y quiere «Capturar fotograma» como en la PS2 para enseñarlos. El .zip de «Enviar los estados de este juego» pasaba de 30 MB y el chat no lo aceptaba. En su registro, el sonido suena en los dos juegos (`aiMax` de 13.000 a 30.000) y rasca en la carrera porque el juego va lento (`estiradoPct` del 44 al 57 %, 23 a 36 campos por segundo de 60); Eternal Darkness va casi a su velocidad con sonido, pero con 2 a 7 dibujos por campo.

- «Capturar fotograma» en GameCube (menú del juego): el FifoRecorder de Dolphin graba dos imágenes (las órdenes de dibujo, la memoria que leen y el estado de la tarjeta gráfica al empezar) en un `.dff`, que la app comprime en un .zip. `gc_capturar` empieza la grabación y `gc_captura_lista` la escribe en `/captura.dff` cuando Dolphin deja de grabar y suelta su copia de la memoria (`FifoRecorder::PuchiLiberar`, que corta también una grabación a medias si se pide otra). En GameCube no se reserva la memoria extendida de la Wii (64 MB): con el estado de F-Zero GX, la memoria de Dolphin no crece al capturar (antes, de 337 a 404 MB). La grabación de la pantalla de la tarjeta de memoria ocupa 1,2 MB.
- Reproductor: `gc_arrancar` acepta un `.dff` y Dolphin lo reproduce con su FifoPlayer, que cede el control al acabar cada vuelta (`Puchi::g_fin_campo` en `FifoPlayer::CPUCore::Run`; `Core::FifoPlayerThread` en la lista de Asyncify: sin él, la fibra no podía ceder y el núcleo fallaba con «unreachable»). `gc_fifo` deja reproducir solo una parte de los dibujos de cada imagen. `scripts/reproducir_fotograma_gc.mjs` lo usa en Chromium sin pantalla y deja la imagen final y, con `--por-dibujo`, una imagen por tramo de dibujos. Con la grabación de F-Zero GX, la imagen reproducida sale igual que la del juego (solo cambia el botón que parpadea).
- Un .zip grande va en trozos de 24 MB como mucho, cada uno en su propio .zip («parte N de M», `partirZip`), que aquí se juntan uno detrás de otro; vale también para las capturas de PS2.
- «Enviar los estados de este juego»: una copia de partidas por estado y otra con la partida del juego, repartidas en .zip de 24 MB como mucho (`prepararEstadosPorPartes`, `repartirEnPartes`); con una sola parte, el nombre de siempre. Cada copia se recupera sola en Ajustes, Copia de partidas, sin borrar nada. Se comparten todas a la vez con la hoja del iPhone (`compartirFicheros`). Pruebas unitarias del reparto, de los trozos y de la recuperación de todas las partes.
- La prueba de navegador de GameCube captura un fotograma, comprueba la cabecera del `.dff` y que el juego sigue después.

## 0.81.8 (20/12/2026)

Registros de la v0.81.7 y estados de los dos juegos que mandó el usuario (con «Enviar los estados de este juego»; se quedan en la carpeta temporal de trabajo). Con el código traducido ya no se cierra ninguno: F-Zero GX llega a la pantalla de la tarjeta de memoria con el código traducido entre el 80 y el 100 % del tiempo, pero allí la tarjeta gráfica tarda 243 ms por campo; Eternal Darkness pasa del campo 600, pero se queda parado desde el 240. Ninguno de los dos suena.

- Sonido: no sonaba nada en GameCube, tampoco el tono del disco de prueba. La salida de sonido de Dolphin es «No Audio Output» (el sonido lo recoge la app), y esa salida pone a 0 la frecuencia del mezclador, que con 0 tira todo lo que le llega. Ahora la envoltura le pone la de la app (48.000) antes de cada campo (`FrecuenciaMezclador` en `nucleos/gc/main.cpp`). Con el disco de prueba, el DMA de sonido llevaba 8.192 y el mezclador sacaba 0; ahora saca 8.192. Con el estado de F-Zero GX, el microcódigo AX procesa unas 3 listas por campo y el DMA manda sus 67 bloques por campo: el camino del sonido funciona, pero mi disco de prueba de F-Zero no tiene sus datos de sonido, así que aquí no se oye la música. La prueba de navegador de GameCube comprueba ahora que hay sonido (con el núcleo anterior falla).
- Medidas de sonido en «Rendimiento» (`gc_medida` 7 a 10): `dspUcode` (CRC del microcódigo del DSP), `axListas` (listas de órdenes de AX por campo), `aiBloques` (bloques del DMA de sonido por campo) y `aiMax` (el mayor valor que llevaban; 0 es silencio).
- Eternal Darkness parado con el código traducido: reproducido aquí con su estado. El juego está en `GXRestoreWriteGatherPipe`, que llama a una función de dos instrucciones (`mfwpar`) hasta que el bit BNE del registro WPAR baja. Ese registro lo calcula Dolphin al leerlo, y el código traducido le devuelve el control en esa instrucción; pero el análisis de funciones no lo sabía (su emisor no estaba en modo Dolphin), contaba esa función como «vuelve siempre a quien la llama», y quien la llamaba seguía con el valor viejo del registro, sin fin. Ahora el análisis usa el emisor en modo Dolphin: las funciones con registros especiales que lee o escribe Dolphin, o con `icbi`, pueden volver a Dolphin y quien las llama mira la vuelta. Con el estado del usuario, el juego sale del bucle y sigue igual que sin traducir. Prueba unitaria nueva. F-Zero GX desde el arranque hace el mismo recorrido que con la v0.81.7.
- F-Zero GX lento en la tarjeta de memoria: 696 `bufferSubData` por campo con 231 dibujos. En WebGL 2 (sin BaseVertex), Dolphin escribe cada envío de vértices detrás del anterior en el mismo búfer con `bufferSubData`; en Safari, WebGL va sobre Metal y escribir en un búfer que la tarjeta gráfica aún usa la obliga a cortar el pase de dibujo y copiar. Es lo que vimos en la PS2 en la v0.58.1 («Vértices en un búfer grande» dejó Half-Life al 3 a 8 % en el iPhone; con un `bufferData` por dibujo va rápido). Ahora, bajo Emscripten, `StreamBuffer::Create` usa siempre `BufferData` (un búfer nuevo en cada envío). Con el estado del usuario la imagen sale igual píxel a píxel. La mejora no se puede medir aquí: los dos navegadores de pruebas dibujan por software, y en el motor de Safari para Linux sale un 5 % más lento (unos 39 ms de tarjeta gráfica por campo frente a 37).
- `nucleos/compilar_gc.sh`: el submódulo de miniupnp se llama `miniupnpc` en este commit de Dolphin; con el nombre de antes, la compilación desde cero fallaba al principio.

## 0.81.7 (20/12/2026)

Registro completo del usuario con la v0.81.6. Con «Traducir el código del juego», los dos juegos se siguen cerrando, ahora con el punto exacto: F-Zero GX, abierto en el punto donde se dejó, menos de un segundo después de traducir; Eternal Darkness, dos veces igual, entre los campos 120 y 200. En Eternal Darkness el código traducido no se usa hasta el campo 76 (antes, el juego está en código de fuera del ejecutable, en 0x8130xxxx, que hace Dolphin a unos 76 ms por campo); ahí empiezan también las continuaciones (210 en el campo 76 y 340 en el 120), y el cierre llega poco después. La memoria ya estaba ampliada desde el principio (443 MB), así que no era eso. Sin traducir, F-Zero GX llega a registrar el nombre y Eternal Darkness avanza más, los dos muy lentos y sin sonido.

- Causa probable del cierre: las continuaciones (el resto de una función tras una pausa) van en módulos aparte y salían a las funciones del módulo principal con `return_call_indirect` por la tabla compartida, una llamada de cola a la función de otra instancia. Es lo mismo que cerraba Safari en el iPhone con la tabla común de los lotes de la PS2 (v0.67.0, quitada en la v0.73.0); los saltos de cola dentro de un mismo módulo (los lotes del EE y el módulo principal de la GameCube) no dan problemas. En Linux, con el motor de Safari y con Chromium, no se cierra, por eso no se veía aquí. Ahora, desde una continuación, `call_indirect` y `return` (un marco más mientras dura la llamada); el módulo principal sigue con sus llamadas de cola directas.
- Comprobado con el código de F-Zero GX (solo en la carpeta temporal de trabajo): el mismo recorrido y las mismas medidas que antes, con 286 continuaciones. Prueba unitaria nueva: la continuación de un programa propio con un bucle sale por la tabla sin llamada de cola (con el traductor anterior, con ella).
- Sonido de GameCube: en los dos juegos el sonido llega en silencio (`sonidoSeg` 0 con la cola llena). El disco de prueba suena porque manda el sonido por DMA sin el microcódigo del procesador de sonido; los juegos usan el microcódigo AX, que Dolphin imita (lo reconoce en F-Zero GX). Sin resolver: hace falta probarlo aquí con datos de sonido de verdad.

## 0.81.6 (20/12/2026)

Registros del usuario con la v0.81.5. Eternal Darkness ya pasa del logo (el parche de Dolphin funciona), pero con el código traducido la app se cierra y vuelve a arrancar justo cuando el juego empieza a cargar del disco (unos 550 KB leídos, campo 90). F-Zero GX, igual (515 KB, entre los campos 30 y 40). Sin «Traducir el código del juego» no se cierra ninguno: F-Zero GX llega a las opciones de la tarjeta de memoria y allí el dibujo se hunde (225 ms de tarjeta gráfica por campo con 231 dibujos), y Eternal Darkness pasa la primera pantalla y se queda en negro con uno o dos dibujos por campo.

- Reproducido aquí con el código de F-Zero GX (solo en la carpeta temporal de trabajo), en Chromium y en el motor de Safari para Linux (WebKitGTK 2.52, instalado para esto): el mismo recorrido que en el iPhone (en el campo 30 el juego está en 80003458, como en el registro del usuario), sin cierre. Con el motor de Safari, todas las funciones traducidas de F-Zero optimizadas al máximo (también a mitad de bucle) gastan como mucho 183 MB y ninguna pasa de 0,8 s; con el espacio para código generado limitado a 32 MB, Safari deja de optimizar sin cerrarse; y ampliar la memoria de Dolphin en mitad del juego tampoco lo cierra. La diferencia con el iPhone son los datos reales del disco.
- En las dos pruebas sin traducir del usuario el juego se había reabierto en el mismo punto, y cargar el punto ya había ampliado la memoria de Dolphin (405 y 340 MB); en las que se cierran empezaba de cero con 256 MB y el cierre llega cuando empieza la carga, que es cuando Dolphin la ampliaría. Ahora se amplía al abrir, a trozos de 32 MB, hasta unos 416 MB (`MB_AMPLIAR_MEMORIA`): lo que no se toca no ocupa memoria en el iPhone. Si el código traducido deja de cerrarse, la causa era la ampliación.
- Si la app se cierra con un juego de GameCube abierto, al volver a abrirla el registro lo dice («La app se cerró con la GameCube abierta») con la última línea del rastro: cada línea se guarda en localStorage y se quita al cerrar el juego (`src/lib/cierreGc.ts`).
- Con el código traducido, desde la primera lectura del disco, una línea del rastro cada 3 campos durante 90 (`paso: carga`), con las entradas al código traducido y los accesos al hardware.
- Publicación más rápida (petición del usuario): las pruebas de navegador se reparten en cuatro máquinas a la vez (`--shard`, con `fullyParallel` y una prueba a la vez en cada máquina), los tests y el build de la página van en paralelo, y la medida de los núcleos va en su propio flujo (`rendimiento.yml`), solo cuando cambia un núcleo. De unos 16 minutos a unos 5.

## 0.81.5 (20/12/2026)

Registro del usuario con la v0.81.4: Eternal Darkness (GEDP01) se sigue quedando al arrancar, ya desde el principio (sin seguir donde se dejó): 12 dibujos y 15 imágenes, y desde ahí el procesador da vueltas sin dibujar, sin leer del disco y sin descansar. F-Zero GX se sigue cerrando entre los campos 30 y 60.

- Reproducido aquí con un disco de prueba hecho con el código de Eternal Darkness que pasó el usuario y el resto a cero (solo en la carpeta temporal de trabajo): con la región europea en la cabecera se queda igual que en el iPhone (12 dibujos, 15 imágenes). Con el intérprete de Dolphin, sin traducir, también se queda, y antes (en el campo 9). No es un fallo del código traducido.
- Causa: el juego registra una función que salta cuando la tarjeta gráfica acaba de dibujar y que espera, bloqueada, un mensaje que el bucle principal manda justo después de pedir ese aviso. En la consola la tarjeta gráfica tarda lo suficiente; en Dolphin el aviso llega antes que el mensaje, la consola se bloquea dentro de la interrupción con el reparto de hilos apagado y la lista de hilos que esperan acaba en un bucle sin fin. Dolphin lo sabe y lo arregla con un parche para cada versión del juego («Fix startup hang» en `Data/Sys/GameSettings/GEDP01.ini` y los de las demás regiones: el arranque espera a que la tarjeta gráfica acabe). La app no cargaba los ajustes por juego de Dolphin (solo `GFZ.ini`, escrito a mano en la v0.81.2).
- El núcleo lleva ahora los ajustes y parches de Dolphin para los juegos de GameCube (los ficheros que empiezan por G y D, sin comentarios ni trucos y solo los que dicen algo: 451 ficheros, unos 40 KB) y `gc_iniciar` los deja donde Dolphin los busca, junto a las fuentes de la v0.81.4 (`--embed-file` de una carpeta preparada en `nucleos/compilar_gc.sh`, `/puchisys`). `GFZ.ini` es ahora el de Dolphin (lo mismo de antes). Lo que fija la app manda sobre ellos; además, sin suavizado de bordes aunque un juego lo pida.
- Los parches que cambian el código del juego (`[OnFrame]`) se aplican también a la copia del ejecutable que se traduce (`ParcheEnDol` en `Puchi.cpp`, desde `PatchEngine::LoadPatches`): si no, el código traducido sería el de antes del parche y, al ver la memoria distinta, la app no lo traduciría o lo apagaría todo.
- Los juegos que en sus ajustes piden la MMU de la consola (unos 26) siguen sin traducir: el código traducido va directo a la memoria.
- Comprobado con el disco de prueba de Eternal Darkness: con el intérprete y con el código traducido pasa del logo, dibuja una imagen por campo, la consola descansa entre imágenes y a los 65 campos empieza a cargar del disco («BOOOT PAK LOAD»; después se para porque el disco de prueba no tiene los datos). Los dos caminos van igual.
- Rastro del arranque: cada 10 campos hasta el 60 (después, en el 90, 120, 240 y 600) y con dónde está el procesador de la consola (`pc` y `lr`) y los parches aplicados (`parches`), con `gc_cpu` (nueva en el núcleo). Si F-Zero GX se vuelve a cerrar, el registro dirá en qué campo y en qué parte de su código.
- Pruebas: la de navegador de la GameCube comprueba el rastro del campo 10 y `pc` y `lr` en el del 30.

## 0.81.4 (20/12/2026)

Registro del usuario con la v0.81.2: F-Zero GX se cierra nada más arrancar (la app vuelve a empezar un segundo después de «Juego abierto», sin ninguna medida) y Eternal Darkness no se cierra pero se queda parado al arrancar: el código traducido trabaja al 100 % sin dibujar nada ni leer del disco. Los dos dan en el registro el aviso de Dolphin «Trying to access Windows-1252 fonts but they are not loaded».

- Fuentes de letra de la consola: sin la BIOS (IPL) de la GameCube, Dolphin carga unas suyas libres (Droid Sans, Apache 2.0, `Data/Sys/GC`), pero el núcleo no las llevaba. Los juegos que preparan el texto del sistema al arrancar leían basura en su lugar. Ahora van dentro del núcleo (`--embed-file` de la carpeta `Data/Sys/GC` en `nucleos/compilar_gc.sh`, unos 280 KB con su licencia) y `gc_iniciar` las deja donde Dolphin las busca.
- Comprobado con un disco de prueba hecho con el código de F-Zero GX que pasó el usuario y el resto de ficheros a cero (se queda en la carpeta temporal de trabajo, nunca en el repositorio): el aviso desaparece, y también la lectura fuera de la memoria que venía justo después (de la dirección 0x14, donde el código traducido y Dolphin daban cosas distintas). Con y sin traducción, el juego llega igual hasta cargar sus datos, que en ese disco están a cero. Los programas de prueba propios dan lo mismo con y sin traducción.
- Rastro del arranque de la GameCube en el registro («Arranque de GameCube»): al arrancar la consola, al empezar y al acabar de traducir el código y en los campos 1, 30, 60, 120, 240 y 600, con la memoria, las imágenes, los dibujos, el disco, lo hecho por el código traducido y los tres últimos avisos de Dolphin (sin la hora ni las líneas que nombran el fichero del disco, `avisosDolphin`). El hilo del motor los manda a la página como mensaje aparte (`MensajeRegistro`) y la página los anota en cuanto llegan, para que quede rastro aunque iOS cierre la página justo después.
- Ajustes, Acerca de: la autoría de la letra («Letra del sistema de GameCube»).
- Pruebas: unitaria de `avisosDolphin`; la de navegador de la GameCube comprueba el rastro (consola, traducción y campo 30) y la de Acerca de, la autoría.

## 0.81.3 (20/12/2026)

Petición del usuario: poner en la app los iconos de consolas que ha pasado (tema Systematic de RetroArch, de baxysquare y colaboradores, CC BY 4.0).

- Inicio: las tarjetas de las consolas llevan esos iconos en lugar de los dibujos propios (`ICONOS_CONSOLA` en `src/componentes/Consolas.tsx`, imágenes en `public/consolas`, guardadas en el iPhone para usar sin conexión). Las que juntan dos consolas llevan las dos: Game Boy con la Color delante y Master System con la Game Gear. Las consolas sin juegos llevan el icono pequeño delante del nombre. Una foto propia de la consola sigue mandando.
- Los iconos traen el borde en blanco al 50 %, pensado para fondo oscuro: en el tema claro casi no se veía y se ha pasado al gris que da sobre negro, opaco. Recortados sin margen y a 256 colores: 38 KB los catorce.
- Mega CD y Neo Geo no tienen icono en el tema y siguen con su dibujo propio, con el mismo borde gris y sin sombra.
- Atribución, como pide la licencia: en Ajustes, Acerca de («Iconos de las consolas») y en `public/consolas/ATRIBUCION.txt`. La regla 6 de `CLAUDE.md` recoge la excepción.
- Pruebas de navegador: los iconos se cargan, dos en Game Boy y Color, el dibujo propio en Mega CD, la foto propia en lugar del icono y la atribución en Acerca de.

## 0.81.2 (20/12/2026)

Registro del usuario con la v0.81.1: al abrir F-Zero GX «sale el logo y se cuelga», y la app vuelve a arrancar un segundo después de «Juego abierto». Es iOS cerrando la página: Dolphin ocupaba 934 MB de memoria nada más arrancar.

- Memoria de Dolphin, de 934 a 256 MB (lo que la app reserva al empezar) con el arranque de F-Zero GX en el navegador de pruebas. En WebAssembly la memoria «perezosa» de Dolphin se reserva entera de verdad, y Dolphin reservaba mucho que aquí no usa: tres mapas de bits del recompilador de 128 MB cada uno, que el intérprete con caché no lee (se quedan en 8 bytes y `CompileExceptionCheck` no hace nada), búferes de vértices, índices y constantes de dibujo de 48, 8 y 64 MB, con su copia en la memoria del núcleo, cuando en WebGL 2 (sin BaseVertex) cada envío se sube desde el principio (16 MB, 1 MB y 1 MB, lo de un envío), y 128 MB de caché para el intérprete con caché, que con el código del juego traducido aparte compila mucho menos (32 MB; si se llena, se vacía). La tarjeta gráfica también reserva unos 100 MB menos. Mismo resultado y misma velocidad con los siete programas propios, `clases.s` y el arranque de F-Zero GX.
- Registro: «Rendimiento» de la GameCube lleva la memoria de Dolphin (`memMb`) y la primera medida sale a los 3 s de abrir, no a los 10, para que un cierre al poco de abrir deje rastro. La prueba de navegador de la GameCube falla si pasa de 400 MB.

Optimizar para F-Zero GX (petición del usuario), mirando su código: sus funciones de matemáticas clasifican el resultado de `frsp`, `fmuls` o `fmadds` (cero, subnormal, infinito o NaN) leyendo FPRF con `mcrfs`, y por eso Dolphin activa FPRF en este juego (`GFZ.ini`).

- Código traducido: FPRF y FPCC del FPSCR como en el Interpreter de Dolphin, solo en las funciones que leen el FPSCR (`mcrfs` o `mffs`; `fprf` en `analisis.js`): en el resto nadie lo lee antes de que otra instrucción lo cambie y no cuesta nada. Las instrucciones que lo ponen: aritmética en doble y en simple, `frsp`, `fres`, `frsqrte` y paired singles (`ps_sum1`, con la clase de ps1); las comparaciones, FPCC. FI, FR y los bits de excepción de las operaciones no se calculan (el juego no los mira).
- `mcrfs` en el código traducido (antes volvía a Dolphin en cada uso, dos veces por llamada en esas funciones), con el borrado de los bits de excepción leídos; `mtfsfi`, `mtfsb0` y `mtfsb1` recalculan VX y FEX, y `mtfsb1` de un bit de excepción pone FX, como Dolphin.
- Dolphin: sus comparaciones de coma flotante en el intérprete sumaban el resultado a FPCC en lugar de ponerlo (la máscara iba desplazada y el campo no), y lo que el juego lee después de comparar salía mal; arreglado en el parche, como hacen su recompilador y la consola.
- Ajustes por juego de Dolphin: el núcleo no lleva su carpeta Sys, así que `GFZ.ini` (F-Zero GX y AX) se deja donde Dolphin lo busca al arrancar el disco: en Sand Ocean el juego lee la imagen por toda la pantalla y se lee de una vez, sin la caché por bloques de 64 píxeles (`EFBAccessTileSize = 0`).
- Programa de prueba propio `clases.s` (`generar.py --solo clases`, no va en la página de prueba): resultados normales, ceros, subnormales, infinitos y NaN en doble, simple y paired singles, comparaciones, `mcrfs`, `mffs` y las excepciones puestas a mano. Dentro de Dolphin da lo mismo con y sin traductor; sin calcular FPRF, distinto. Los siete programas de siempre, iguales, y el arranque de F-Zero GX, en 1 ms por campo.

## 0.81.1 (20/12/2026)

La v0.81.0 no llegó a publicarse: falló en GitHub una prueba de navegador de PlayStation 2 que no depende de la GameCube (ver el último punto). Esta versión la publica con dos arreglos del código traducido.

- Traductor de GameCube: un `mtmsr` que activa las interrupciones (MSR[EE]) con una pendiente (decrementador, externa o del monitor de rendimiento) vuelve a Dolphin para que la atienda al momento, como hace el procesador real; antes esperaba a la siguiente comprobación del tiempo. Dolphin da la dirección de sus excepciones pendientes (`gc_tr_excepciones`, `M.EXC` en el generador).
- Fallo encontrado al hacerlo: una función hoja que puede volver a Dolphin a mitad (`mtmsr` con una interrupción pendiente, o la coma flotante con la FPU apagada al entrar) se trataba como una que siempre vuelve a quien la llama, y quien la llamaba descartaba la vuelta y seguía: la instrucción se saltaba. El análisis las marca (`saleDolphin`) y quien las llama mira la vuelta; siguen sin comprobar el tiempo al entrar. Con el arranque de F-Zero GX, la comprobación de `mtmsr` dejaba el juego en un bucle; ahora llega al mismo punto que el intérprete de Dolphin, con 0,92 ms por campo de mediana. Los siete programas propios dan el mismo resultado con y sin traductor.
- Prueba de navegador «la app se aísla… la PS2 va con dos hilos»: el umbral de imágenes frente a fotogramas con `prueba-ps2-carga` baja del 70 al 45 %. Separa el fallo de la v0.70.0 (una imagen de cada 4, un 25 %) de una máquina de pruebas que lleva el juego a su velocidad y queda limitada por el dibujo por software (del 57 al 69 % en GitHub). Fallaba igual con la v0.80.1 en el servidor de trabajo.

## 0.81.0 (20/12/2026)

Petición del usuario: la GameCube en la app como consola normal, no en pruebas («y la vamos ajustando»), para jugar a F-Zero GX, y optimizar el emulador para ese juego. Con sus decisiones: tarjeta propia, discos ISO, GCM, CISO, RVZ, GCZ y WIA, una tarjeta de memoria por juego, estados, mando táctil completo y gatillos analógicos con mando Bluetooth.

- Núcleo `dolphin`: Dolphin (dolphin-emu/dolphin, GPLv2+, commit `2a1bcd93`) en WebAssembly con `nucleos/compilar_gc.sh` (Emscripten 4.0.10), en un hilo: la consola en una fibra de Emscripten (Asyncify solo en la cadena de arranque, `nucleos/gc/gc_asyncify.txt`), el procesador con su intérprete con caché y el dibujo con su motor de OpenGL sobre WebGL 2 en un OffscreenCanvas. Envoltura propia en `nucleos/gc/main.cpp` (funciones `gc_*`) y parche en `nucleos/dolphin.patch` (memoria sin MMU, contexto de WebGL, sonido, mando, tarjeta y fin de cada campo de vídeo). Adaptador `NucleoDolphin` (`src/emulador/nucleoDolphin.ts`), como el de Play!: solo en el hilo del motor, con 60 s para abrir, y el hilo se termina al cerrar el juego.
- Código del juego traducido (`src/emulador/traductorGc.ts`): en cuanto el `main.dol` del disco está en la memoria de la consola (`dolEnRam`), el traductor propio de PowerPC a WebAssembly (`scripts/gc_prueba/traductor`, empaquetado en `public/nucleos/traductor-gc.js` con `scripts/gc_prueba/empaquetar_traductor.sh`) lo traduce a un módulo que se instancia sobre la memoria de Dolphin. El intérprete de Dolphin llama al código traducido cuando el PC cae en él (`Puchi::Traducido`, desde `CachedInterpreter::Run`) y copia los registros en cada entrada; los registros especiales se leen y escriben en los de Dolphin (los que tienen efectos, en Dolphin), y los accesos al hardware van a funciones de Dolphin por su tabla, sin pasar por JavaScript. Tras una pausa a mitad de función se traduce el resto al momento (continuaciones). Bucles de espera reconocidos con las reglas de Dolphin: el resto de la rebanada pasa sin trabajo (`CoreTiming::Idle`). Cada 60 campos se comprueba que el código del juego sigue igual en la memoria; si cambia, todo vuelve a Dolphin y el registro lo dice (`trCambio`). Interruptor por juego en Pantalla, «Traducir el código del juego» (activado).
- Medidas con programas propios dentro de Dolphin (navegador de pruebas, campo ocupado, p90): enteros de 31,6 a 5,5 ms, coma flotante de 82 a 32, operaciones por pares de 134 a 48, llamadas de 76 a 12,6, memoria de 78 a 7,4, mezcla de 108 a 19 y 2.500 funciones de 129 a 112. El `main.dol` de F-Zero GX: 1.446 funciones y 141.000 instrucciones (el 98 % de su código) en 1,2 s y un módulo de 8,6 MB; arrancado solo, el 100 % del procesador en código traducido. La carrera está en `main.dol`; los módulos `.rel` (menús) siguen con Dolphin.
- Consola `gc` (`relojHilo`, sin rebobinado ni Select), después de Nintendo 64, tema «Índigo», dibujo propio y 1.951 carátulas. Discos (`src/lib/discoGc.ts`): ISO, GCM, CISO, RVZ, WIA y GCZ por su cabecera, copiados a OPFS como los de PlayStation 2 y montados con WORKERFS; los de Wii se rechazan con un aviso. El nombre del juego sale del fichero; el título de la cabecera, en `titulo`, y el código del disco, en `serie`.
- Partida: la tarjeta de memoria de la ranura A (`/tarjeta/A.raw`); una tarjeta recién formateada no cuenta hasta que el juego guarda. Se exporta como `.raw`. Estados de Dolphin sin las páginas vacías (`comprimirEstado`, formato «PGCE»): con el disco de prueba, de 90 MB a 110 KB.
- Mando: palanca, palanca C, A grande, B, X e Y alrededor, Z junto a R en el hombro derecho, L, Start y una cruceta pequeña. Con mando Bluetooth, los botones por su sitio (o por su nombre), L1 y R1 son Z y los gatillos llegan analógicos (`gatillos` en la petición de fotogramas). Resolución interna x1, x2 o x3 por juego (`resolucionGc`), aplicada al cerrar el menú en el mismo punto.
- «Enviar el código del juego» en el menú: un .zip con `main.dol`, los `.rel`, `.map` y `.sel` y `ficheros.txt`, leído por trozos del disco (ISO, GCM, CISO y GCZ; en RVZ y WIA explica cómo pasarlo a ISO).
- Registro: «Juego abierto» con la resolución y el código del disco; «Rendimiento» con los campos, el tiempo de la consola, de la tarjeta gráfica y del resto, dibujos, sombreadores nuevos, disco leído, parones por causa y el código traducido (`trFunciones`, `trMsTraducir`, `trPct`, `trEntradas`, `trEsperas`, `trBloquesDolphin`, `trLecturasHw`, y `trError` si no se activa).
- Disco de prueba propio (`scripts/gc_disco`: `crt0.S`, `prueba.c`, un cargador propio y `generar.py`, sin código de Nintendo ni su SDK): `prueba-gc.iso`, `prueba-gc-carga.iso` y `prueba-gc.ciso`, con cuadros de color, textura, indicadores de cada botón y de las palancas, tono de sonido y guardado en la tarjeta.
- Comprobación en el iPhone: punto `gc` (F-Zero GX). Precarga de la app hasta 12 MB por fichero (el núcleo ocupa 7,7 MB).
- Pruebas: 374 unitarias (adaptador, discos, botones, código traducido) y de navegador con el disco de prueba: imagen, botón A, código traducido activo, estados y el .zip del código.

## 0.80.1 (20/12/2026)

- Service worker: al añadir las cabeceras de aislamiento, una respuesta sin cuerpo por su código (304 de una revalidación, 204, 205) se rehace sin cuerpo (`aislar` en `src/sw.ts`). Con WebKit, la revalidación llegaba como 304 y crear la respuesta con cuerpo fallaba («Response cannot have a body with the given status»): en la prueba de GameCube fallaba uno de cada dos hilos («el hilo ha fallado»), y podía pasar con cualquier fichero que la app pide a la red (novedades e índices). Lo encontró la prueba de navegador con WebKit de la v0.80.0.

## 0.80.0 (20/12/2026)

Petición del usuario: jugar a F-Zero GX de GameCube a 60 imágenes por segundo. Fases 1 y 2 hechas fuera de la app (Dolphin sola, descartada; un traductor propio de PowerPC a WebAssembly, prometedor), y la fase intermedia que aprobó: corregir lo que encontró la revisión del traductor y medirlo en su iPhone. También pidió poder sacar el código de su disco desde la app para adjuntarlo en el chat.

- Página de prueba de GameCube (`public/pruebas/gc`, desde Ajustes, Acerca de), aparte de la app y fuera de su service worker (`globIgnores` y lista de exclusión de la navegación en `src/sw.ts`): traduce siete programas de prueba propios (enteros, memoria, coma flotante, operaciones por pares, llamadas, 2.500 funciones y mezcla) y los ejecuta cinco veces en un hilo aparte, con el porcentaje de una GameCube real en frío y en caliente y la comprobación del resultado; los pasa también por el intérprete de referencia para medir cuánto más rápido es el iPhone que el servidor; y, aparte, traduce de una vez un programa de 40.000 funciones (el tamaño de un juego). Si la página se cierra por memoria, lo apunta. «Copiar resultados» para el chat. `?corto=1` usa programas cortos (pruebas).
- «Código de tu juego»: el usuario elige su disco de GameCube en Archivos (ISO, GCM o CISO; RVZ, WIA y GCZ se rechazan con el consejo de pasarlos a ISO en Dolphin) y la página saca en el iPhone el `main.dol`, los módulos `.rel` y los `.map` y `.sel` en un .zip sin comprimir con la lista de ficheros del disco (`extraer.js`), para adjuntarlo en el chat. El disco se lee por trozos y no sale del iPhone.
- Traductor (`scripts/gc_prueba/traductor`, copia en `public/pruebas/gc/motor` con `scripts/gc_prueba/pagina.sh`): fres, frsqrte, ps_res y ps_rsqrte con las tablas de la consola; las peticiones de pausa ya no se pierden en las funciones hoja; pausa en entradas y bucles por defecto, sin comprobar en las hojas cortas y guardando solo los registros vivos; comprobación de MMIO por defecto (salvo bases r1, r2 y r13); NaN como el PowerPC; funciones enormes partidas en piezas; memoria al traducir 40.000 funciones de 1.420 a 398 MB en el motor de Safari de Linux.
- Medidas del traductor en el motor de Safari de Linux (porcentaje de una GameCube real, en caliente): enteros 537 %, memoria 395 %, coma flotante 65 %, operaciones por pares 38 %, llamadas 154 %, 2.500 funciones 30 % y mezcla 110 %. La comprobación de MMIO y los NaN cuestan entre un 10 y un 35 % en memoria y en operaciones por pares.
- Programas de prueba propios en ensamblador de PowerPC (`scripts/gc_prueba/*.s`, `generar.py` y `escala.py`), sin código de Nintendo; resultados esperados del intérprete de referencia (`esperado.json`).
- Pruebas: la página se abre desde Acerca de, traduce y ejecuta los programas con el resultado esperado y conserva las medidas; de un disco propio sintético se extraen `main.dol` y los `.rel` en ISO y en CISO, y un RVZ se rechaza.

## 0.79.0 (19/12/2026)

Petición del usuario, atascado en un combate de Xenogears: el éter infinito de la biblioteca de trucos no hace efecto, y la copia de partidas con estados pesa más de 300 MB para mandarla por el chat.

- «Enviar los estados de este juego» en el menú del juego: la copia de partidas de ese juego solo (sus estados, su partida, su tiempo jugado, su nota y su ficha; `prepararCopia(…, soloJuego)`), metida sin comprimir en un .zip (`PuchiEmulator-estados-<fecha>-<hora>.zip`) para que el chat la acepte. Se recupera como cualquier copia: se descomprime en Archivos y se elige en Ajustes, Copia de partidas. Si el iPhone no deja abrir la hoja al terminar de prepararla, se guarda con otro toque («Guardar»). Registro: «Estados del juego preparados» y «Estados del juego enviados».
- Trucos de PlayStation: revisado el motor con Xenogears. PCSX aplica los trucos en cada imagen (`EmuUpdate`) y acepta los códigos condicionales (D0) de los trucos «en combate»; no hay fallo de la app a la vista. El estado del combate servirá para comprobar el código del éter en la memoria del juego.
- Pruebas: «enviar los estados de este juego»: el fichero es un .zip con una sola copia, sin los estados de otro juego, y se recupera.

## 0.78.0 (19/12/2026)

Capturas y registro del usuario con la v0.77.0: Tales of the Abyss «va bastante bien», con la imagen «un poco borrosa».

- Tales of the Abyss, imagen borrosa: el juego hace profundidad de campo. Lee la profundidad de 16 bits (PSMZ16S) como texturas de 8 bits con una paleta que la convierte en el alfa de la imagen, y después mezcla una copia desenfocada a un cuarto de tamaño según ese alfa. Play! nunca pasa a la memoria de la GS la profundidad que dibuja la tarjeta gráfica: el juego leía lo que hubiera y todo salía desenfocado por igual. Ahora, cuando un juego lee como textura (o con una descarga a la memoria principal) páginas de profundidad dibujadas, se copian antes a la memoria: el búfer de profundidad se copia a una textura de profundidad, un sombreador escribe sus valores en color, se leen y se guardan con la distribución de cada formato (`PuchiLeerProfundidad`, `PuchiMarcarProfundidad`, `PuchiMarcarZ` y `PuchiSolapaSucia`). Va con «Copiar lo dibujado» y al guardar un estado. Comprobado con la captura del usuario: el personaje y el primer plano salen nítidos y solo se desenfoca lo lejano.
- La cuenta se lleva por páginas de 8 KB y sin margen en el borde de abajo: el juego borra la profundidad hasta la fila 448 justa y guarda texturas en la memoria de las filas siguientes, que no se pisan. Lo que sube el procesador a esas páginas manda sobre la profundidad dibujada (`PuchiOlvidarZ`). Una copia por fotograma en este juego: unos 5 ms en el navegador de pruebas (casi todo, esperar a la tarjeta gráfica; la conversión, medio milisegundo). «Rendimiento» lleva `profundidadLeida`.
- Rendimiento de Tales of the Abyss (registro): en la partida, el juego a su velocidad (60 fotogramas por segundo, 30 imágenes, que es lo que dibuja), sin cortes de sonido y con el procesador a 5,6 ms por fotograma de 16,7 (el EE, ocupado un 6 %). Los tirones son de los primeros minutos y de las zonas nuevas: el código del juego se traduce la primera vez que se ejecuta (17.000 bloques en los primeros 10 s, con paradas de hasta 1 s). Sin ganancia posible en la partida; la mejora sería guardar el código traducido entre sesiones (esfuerzo alto, sin empezar).
- Pruebas: disco propio `prueba-ps2-profundidad-leida.iso`: sube un cuadro rojo a la memoria de la profundidad, dibuja encima una profundidad que leída como color es verde y pinta el centro con esa memoria como textura. Con el núcleo anterior, rojo.

## 0.77.0 (19/12/2026)

Capturas y registros del usuario con la v0.76.0: Beyond Good & Evil «ya se ve, pero un poco desenfocado y con un efecto raro arriba»; Prince of Persia, «un efecto raro alrededor de las letras» y se cuelga al pulsar Start en la pantalla de título; Viewtiful Joe 2, con algo de lag.

- Beyond Good & Evil, franja de arriba: la pantalla empieza en la fila 32 del búfer (DBY de DISPFB1 y DISPFB2) y Play! no miraba DBX ni DBY: enseñaba 32 filas sin dibujar arriba y cortaba las 32 de abajo. Ahora se enseña desde DBX y DBY (`puchiDbx` y `puchiDby` en `DISPLAY_INFO::LAYER`, `g_texCoordOffset` en `FlipImpl`, con `ps2_ajuste` 14), siempre que quepa en el búfer. «Rendimiento» lleva el DBY al final de `pantalla`.
- Lo «desenfocado» de Beyond Good & Evil es el brillo del propio juego: la captura reproducida sale como en la consola. La consola además mezcla al 50 % dos lecturas de la imagen con una fila de diferencia (PMODE 0x8067), que Play! no hace: en la consola se ve algo más suave, no más nítido.
- Prince of Persia: la captura del cuelgue no tiene dibujos. El hilo principal del juego (prioridad 10) está descomprimiendo datos y esperando la vertical en un bucle; el resto de hilos espera en sus semáforos con normalidad y el IOP está parado en su hilo de espera. No hay un hilo bloqueado: parece una carga que no termina. Sin resolver; falta saber si se cuelga igual con los ajustes de emulación quitados uno a uno.
- Viewtiful Joe 2 (registro): en las escenas cargadas, procesador de 18 a 21 ms por fotograma y dibujo de 16 a 21 ms (unos 2.000 dibujos por imagen), con 16,7 ms de margen: de 41 a 49 fotogramas por segundo. Sin un punto concreto que lo frene; falta su captura.
- Pruebas: disco propio `prueba-ps2-pantalla-dby.iso`, la imagen de `prueba-ps2-pantalla.iso` enseñada desde la fila 32 del búfer en el que se dibuja; con el núcleo anterior, arriba sale negro.

## 0.76.0 (19/12/2026)

Capturas y registros del usuario con la v0.75.1: Viewtiful Joe «va bastante bien, pero se puede afinar»; Beyond Good & Evil «se oye bien pero no se ve».

- Beyond Good & Evil en negro: el juego borra la profundidad en cada imagen pintando un rectángulo negro en su memoria como si fuera una imagen, con mezcla y sombreado activados. Play! solo reconocía ese borrado sin mezcla ni sombreado; sin borrar, la profundidad de WebGL empieza al fondo y ningún dibujo de la escena pasaba la prueba «mayor o igual». Ahora también se reconoce cuando la mezcla deja el color tal cual, con el valor del color y solo en el rectángulo (`PuchiBorradoComoColor` en `DrawToDepth`, `ps2_ajuste` 16, `profundidadBorrada` en «Rendimiento»). Comprobado con la captura del usuario: la escena sale entera.
- Pantalla que empieza dentro de otra imagen: el juego dibuja en un búfer que empieza 32 filas antes del final de la memoria de vídeo y da la vuelta al principio. Si lo que se enseña es una fila de páginas de otro búfer del mismo ancho y formato dibujado después (también dando la vuelta), se enseña ese desde esa fila, en lugar de un búfer nuevo leído de la memoria (`PuchiBuscarDesplazado` en `FlipImpl`, `g_texCoordOffset` en el sombreador de presentar, `ps2_ajuste` 14, `pantallaDesplazada` y `pantalla` en «Rendimiento»). La copia de lo dibujado a la memoria también cuenta con la vuelta (`PuchiPaginasDibujadas`).
- Dibujos que leen como textura la imagen en la que dibujan (el desenfoque de las luces de Beyond Good & Evil): WebGL no los hace («Feedback loop»), aunque se lea y se escriba en zonas distintas. Ahora leen una copia (`PuchiCopiarPropia`, `ps2_ajuste` 15, `copiasPropias` en «Rendimiento»).
- Viewtiful Joe guarda texturas en el byte de arriba de una imagen de 24 bits (formatos 8H, 4HL y 4HH) y la app copiaba esa imagen a la memoria antes de cada uso, aunque el dibujo nunca toca ese byte. Ya no se copia; además, con la copia apagada no se mira nada (antes se contaba igual). El freno que apagaba la copia en este juego deja de tener motivo.
- «Capturar fotograma» guarda también los registros de la pantalla (PMODE, DISPFB1 y 2, DISPLAY1 y 2), para saber qué zona enseña el juego.
- `compilar_ps2.sh`: inicia los submódulos de `deps/Dependencies` que necesita y quita los ficheros que crea el parche antes de aplicarlo.
- Pruebas: disco propio `prueba-ps2-pantalla.iso` con los tres casos (pantalla en la dirección 0 con la imagen dando la vuelta, borrado de la profundidad con mezcla y un dibujo que lee su propia imagen); sin los arreglos, el centro sale negro o del color del fondo.

## 0.75.1 (18/12/2026)

- Mando en vertical encogido hacia el centro en todas las consolas, con A, B y C encima de la cruceta (captura del usuario con el Mega CD). Causa: `zonaSegura.ts` recuerda la mayor zona segura de cada orientación, y una medida tomada a medio giro (la ventana ya en vertical e iOS aún con la zona de horizontal) dejó 62 puntos a cada lado en vertical para siempre. Ahora una medida que no encaja con la orientación (lados en vertical, arriba en horizontal) no se recuerda (`encaja`) y lo ya guardado se limpia al leerlo (`sanear`, `leerRecordadas`); el usuario no tiene que hacer nada.
- Pruebas: unitarias de `zonaSegura` y una de navegador con el valor que quedó guardado en el iPhone del usuario.

## 0.75.0 (18/12/2026)

Petición del usuario: el Mega CD (Sega CD), para jugar a Flashback, que tiene en la versión de Estados Unidos. Sus decisiones: el Mega CD en su propia tarjeta junto a la Mega Drive, la BIOS del usuario por región en Ajustes, y discos en CUE con sus BIN y en CHD. Aún no tiene BIOS: las pruebas usan una propia.

- Mega CD en pruebas, con Genesis Plus GX (el núcleo de la Mega Drive): sistema y consola `mcd` (`mcd: true`, `rebobinado: false`, mando de tres botones con el de seis opcional, sin Select), entre Mega Drive y Saturn, tema «Antracita», dibujo propio de la consola y 609 carátulas del archivo de libretro (Flashback incluido).
- Discos como los de PlayStation y Saturn (copiados por trozos a los ficheros privados de la app y leídos por su ruta con WORKERFS, sin cargarlos enteros): el CUE con todas sus pistas, el CHD, un BIN suelto y la ISO de la pista de datos (con una hoja MODE1/2048, `cueParaIso`). Se reconocen por «SEGADISCSYSTEM» en el primer sector (`sistemaDelDisco`); el CHD, comprimido, va a la consola de la biblioteca desde la que se añade. Varios discos de un juego, juntos por el nombre, como en PlayStation, con cambio de disco en el menú.
- Región del disco (`Juego.region`): de la cabecera, como la lee el núcleo (`regionDelDiscoMcd`: 0x64, Europa; 0xA1, Japón; el resto, Estados Unidos); en un CHD, del nombre del fichero («(USA)», «(Europe)», «(Japan)», `regionPorNombre`).
- BIOS del Mega CD en Ajustes, BIOS, una por región (Estados Unidos, Europa y Japón; el .bin de 128 KB o un ZIP que lo lleve, `validarBiosMcd`; claves `bios:mcd-u`, `bios:mcd-e` y `bios:mcd-j` en `roms`, `biosMcd` en los ajustes). Se dejan en `/sistema` con los nombres que busca el núcleo (`ficherosMcd` en `src/lib/megacd.ts`). Si falta la de la región del disco, el juego no se abre y lo dice («Este disco es de Estados Unidos y necesita la BIOS del Mega CD de esa región…»); sin región conocida, se intenta con las que haya y, si no carga, se explica. Una BIOS elegida con «+» en la biblioteca se rechaza con un aviso que dice dónde va. Se guardan solo en el iPhone.
- Partida: la memoria interna (8 KB) y un cartucho de memoria de 64 KB, en un bloque de 72 KB. Parche propio del núcleo (`nucleos/genesis_mcd.patch`): Genesis Plus GX la guardaba en ficheros suyos y no la daba a la app; ahora va por la memoria de partida, como en el resto de consolas, y cargar un estado no la toca. Núcleo de Mega Drive recompilado con el parche y WORKERFS; para los cartuchos no cambia nada.
- El mando de seis botones opcional sirve también en el Mega CD (`admiteSeis`). «Juego abierto» lleva la región del disco y cuántas BIOS había.
- Pruebas: BIOS y disco de prueba propios (`scripts/mcd_prueba.s`, `prueba-mcd-bios.bin`, `prueba-mcd.cue` con la pista de datos y una de música, `prueba-mcd-eur` y `prueba-mcd.chd`), sin código de Sega. Unitarias de reconocimiento, región, agrupación e ISO, y de la BIOS. En el navegador: BIOS en Ajustes, disco desde el inicio, tabla del disco leída (azul), A (verde), estados, partida al volver a abrir (rojo), aviso con el disco europeo sin su BIOS y CHD desde la biblioteca.
- Comprobación en el iPhone con un punto nuevo (`mcd`).

## 0.74.0 (16/12/2026)

Petición del usuario, jugando a Xenogears con el mando para juegos de rol a una mano: en PlayStation se acepta con ✕ y se corre con ○, y el mando estaba pensado para los de Nintendo (A grande y correr con B, que en PlayStation es ✕).

- Mando para juegos de rol en PlayStation como el de la consola: los cuatro botones en su sitio (△ arriba, □ a la izquierda, ○ a la derecha y ✕ abajo), con el de aceptar más grande. Por defecto, ✕ grande y «Correr» con ○ (clase `grande-b`); «Correr» pasa abajo a la izquierda, sin icono.
- «Aceptar con» por juego en PlayStation (`aceptar` en el mando del juego, `aceptarDe`): ✕, lo normal en los juegos europeos y americanos, u ○, el de los japoneses y algunos otros, que deja la disposición de antes con ○ grande. Al cambiarlo, «Correr» pasa al otro si coincidían (`otroAceptar`).
- «Correr con» en PlayStation admite ○, ✕ o □ (`correrDe`). Los nombres salen con los símbolos de la consola en el menú, en el botón y en su etiqueta («Correr con ○ fijo»; `nombreBoton`).
- Los juegos de PlayStation que ya tenían el mando para juegos de rol pasan a ✕ grande y correr con ○: lo guardado antes era correr con ✕ (la B de la app) sin elegir el de aceptar, y se lee como lo nuevo; correr con □ se respeta (`correrGuardado`). En el resto de consolas no cambia nada.
- Texto de «Correr» centrado en su botón.
- Pruebas: valores por defecto, lo guardado de antes y los nombres en `mandoJuego.test.ts`; en el navegador, los dos modos de aceptar, el cambio automático de «Correr», los botones en su sitio sin pisarse en vertical y en horizontal con una mano, y ✕ y «Correr» llegando al juego.

## 0.73.0 (13/12/2026)

Registro del usuario con la v0.72.0: con cualquiera de los dos interruptores en pruebas encendido, Manhunt 2 cierra la app («con el del IOP ha durado un poco más»). Pide el sonido con el tono normal cuando el juego va lento y «rascar hasta el último fotograma».

- Fuera los dos interruptores en pruebas de Pantalla («Juntar el código del IOP» y «Saltos entre lotes»): los dos cerraban la app. El núcleo los recibe siempre apagados (`ps2_ajuste` 7 y 8 a 0); las opciones guardadas de antes se ignoran.
- Sonido estirado con el tono normal (todas las consolas): si el juego va más lento que la consola, llegan menos muestras de las que suenan y la cola se vaciaba una y otra vez (cortes seguidos: sonido metálico y a trozos). Ahora el procesador de audio estira el sonido sin cambiar el tono (WSOLA, como SoundTouch): trozos de 30 ms, cada uno buscado en los 12 ms siguientes donde la onda se parece más a la continuación natural, y fundidos en 8 ms. Se activa cuando llega menos del 95 % de lo que suena (media de un segundo, en dos medidas seguidas de un cuarto de segundo, para que un parón suelto del juego no lo active) y se quita por encima del 98,5 %; el estirado es el que falta por llegar, corregido para que la cola se quede en unos 66 ms, y como mucho 2,5 veces. Entrar cuesta un solo corte (se espera a tener 42 ms) y salir no deja salto: suena el trozo pendiente y la cola sigue justo después. Si no llega nada en 200 ms (menú, avance rápido sin sonido o una carga), se vuelve a medir y no se estira lo que llega después. Interruptor en Ajustes, Sonido, «Estirar si el juego va lento» (activado, `estirarSonido`). «Rendimiento» lleva `estiradoPct` (parte del tiempo estirada) y `anadidoMsSeg` (ms añadidos por segundo) cuando lo ha habido.
- Esperas de dos bloques (EE): Manhunt 2 espera con un bucle de dos bloques (leer un registro, comparar y volver), que Play! no reconocía como espera y ejecutaba entero en cada vuelta. Ahora se reconoce si los dos bloques están en la misma página de 4 KB, tienen como mucho 16 instrucciones sencillas, el primero acaba en una comparación que sale del bucle y el segundo vuelve al primero, y una vuelta completa no cambia nada salvo lo que lee (`PuchiEsEsperaDosBloques`); el bloque se marca como espera y el procesador pasa el resto de su porción, como con las de un bloque. El segundo bloque se protege: si el juego lo reescribe, se vuelve a traducir. Con un programa propio que espera como Manhunt 2 en el motor de Safari en Linux, la espera pasa de 9,8 a 0,28 ms por fotograma, y el programa sigue saliendo de cada espera en cuanto cambia lo que lee. En los demás programas de prueba no se reconoce ninguna. Ajuste por juego en Pantalla, «Saltar las esperas del EE» (activado, `esperasEePs2`, `ps2_ajuste` 13). «Rendimiento» lleva `esperasDos`.
- Lotes que no se perdían en silencio: cuando un lote se llenaba, los candidatos que no cabían se tiraban y no volvían a serlo nunca (en un programa de 3.000 bloques, 293 se quedaban fuera para siempre). Ahora esperan al siguiente lote. Y al llegar al tope, los candidatos se reinician para volver a probar más tarde. Con el arreglo, ese programa pasa de 60 a 3.131 instrucciones por vuelta al bucle de Play!.
- Tope de los lotes de 8.192 a 16.384 bloques: en el registro de Manhunt 2, `bloquesLotes` estaba en 8.192 y no se hacían más lotes. Para que no suba la memoria, al cerrar un lote se suelta el módulo suelto de cada bloque, que ya no se usa (`PuchiSoltarSuelta`); un bloque así no se copia a otra dirección, se traduce de nuevo. Medido con 30.000 bloques, tras liberar la memoria: 748 MB con el tope de antes, 662 MB soltando los módulos y 604 MB con el tope nuevo (más bloques en lotes ocupan menos que sueltos). Tope total de lotes construidos, 4 veces el tope.
- «Rendimiento» lleva también `entradasLote` (vueltas al bucle de Play! que entran en un bloque de un lote, por fotograma: si son muchas frente a `bloquesFotograma`, el código salta mucho entre lotes), `perdidosLotes` (candidatos que no cupieron) y `construidosLotes`.
- Prueba: `prueba-ps2-espera.iso` espera la imagen con un bucle de dos bloques; el registro dice que se ha reconocido y siguen llegando imágenes distintas. Prueba del procesador de audio con un juego al 80, 70 y 50 % (sin cortes, con el tono de 440 Hz y sin saltos entre muestras) y en el navegador con `OfflineAudioContext`.
- Núcleos de PS2 recompilados (uno y dos hilos).

## 0.72.0 (13/12/2026)

Siguiente paso con el procesador de la PS2, a partir de la captura de Manhunt 2 que mandó el usuario con la v0.70.0: la función más usada del juego borra 16 bytes (`sq zero, 0(a0)`, `jr ra` y su hueco) y se llama desde 1.657 sitios; en Los Simpson, la más repetida copia 8 bytes (6 instrucciones). Cada llamada costaba dos saltos entre bloques traducidos y la vuelta por el despachador, más que la propia función.

- Funciones minúsculas en línea (EE): si un bloque acaba en un JAL a una función hoja de hasta 8 instrucciones sencillas (cuentas, desplazamientos, lecturas y escrituras en memoria, sin saltos, coprocesadores ni nada que escriba en `ra`), con su `jr ra` y su hueco, en la misma página de 4 KB y fuera del propio bloque, la función se traduce dentro del bloque, después del hueco del JAL, y el bloque sigue en la instrucción de vuelta. Antes de usarla se comprueba que la página está en la memoria, que no hay una excepción pendiente y que la función sigue igual, palabra a palabra, que cuando se tradujo; si algo no cuadra, el bloque salta como siempre. Así, un juego que reescribe la función (o la carga otra vez por DMA o del disco) usa la nueva. No se usa con la TLB activada (`PuchiTrasCuerpo` en `BasicBlock` y `CEeBasicBlock`, parche de Play!).
- Medido con el motor de Safari en Linux y programas propios: con las dos funciones de los juegos del usuario llamadas seguidas, el procesador pasa del 215 al 253 % de la velocidad de la consola (un 15 % menos de tiempo); con el programa de llamadas de Los Simpson (dos directas y una por puntero), del 186 al 212 %; con el mixto, del 267 al 303 %. Los programas sin llamadas quedan igual. En Chromium la ganancia es menor (de un 5 a un 10 %): sus saltos entre bloques ya eran baratos.
- Ajuste por juego en Pantalla, «Funciones pequeñas en línea» (activado, `enLineaPs2`, `ps2_ajuste` 12), por si un juego falla con él; al cerrar el menú reabre el juego en el mismo punto. «Rendimiento» lleva `enLinea`, las llamadas traducidas en línea desde que se abrió el juego.
- Prueba: `prueba-ps2-enlinea.iso` llama 500 veces por imagen a una función que borra 16 bytes y a otra que copia 8, con el resultado comprobado, y a las 300 imágenes reescribe la de copiar; con la comprobación de la función quitada (núcleo compilado solo para probarlo), el cuadrado sale rojo. Las pruebas de código reescrito y de lotes (v0.58.3 y v0.62.0) siguen en verde: sus funciones también se traducen en línea.
- Núcleos de PS2 recompilados (uno y dos hilos).

## 0.71.0 (13/12/2026)

Registro del usuario con la v0.70.0: Manhunt 2 «va muuuucho mejor», con el sonido metálico pero «nada que ver con antes», y Los Simpson aún no va fino. En Manhunt 2, 20 imágenes por segundo (el juego dibuja una imagen cada dos fotogramas, así que es lo máximo a ese ritmo) y el juego a 39 o 41 fotogramas por segundo de 50, con el procesador a 20 o 21 ms por fotograma: le daría para 47 o 48. Estaba parado un 15 % del tiempo.

- El procesador ya no espera al dibujo (PS2 con dos hilos y el juego atrasado): el fotograma siguiente se pedía cuando el hilo del motor terminaba de atender la GS, y el final del dibujo de cada fotograma entra en la cola justo antes de que el procesador lo dé por hecho, así que el procesador esperaba a que la GS acabase. Ahora lleva siempre pedido el siguiente al que se recoge, como mucho dos por delante de lo recogido, y sigue mientras la GS dibuja y el motor entrega la imagen (`recogidos` y `POR_DELANTE_ADELANTAR` en `nucleos/ps2/main.cpp`; antes, `adelantado`, uno por delante). Al acabar cada fotograma, el procesador despierta al hilo del motor si espera a la GS (antes, hasta 1 ms tarde).
- Medido en el navegador de pruebas, con un núcleo compilado solo para medir que imita Manhunt 2 (21 ms de procesador y 13 ms de dibujo por fotograma): de 28,8 a 45,6 fotogramas por segundo, con 46 de máximo; imágenes de 28,8 a 44,6. Disco de 1.500 dibujos por imagen (lo frena el dibujo): de 32 a 37 fotogramas e imágenes. El disco de prueba normal sigue a toda velocidad.
- Solo cambia el núcleo de dos hilos; el de un hilo es el mismo.

## 0.70.0 (13/12/2026)

El usuario confirma que el halo de Shin Megami Tensei ya no sale y que Manhunt 2 «va mucho mejor», pero con las dos opciones en pruebas encendidas la app se cierra todo el rato. En su registro con la v0.69.0, el IOP baja de unos 11 a unos 3 ms por fotograma y el juego va a 40 fotogramas por segundo de 50, pero solo enseña 10 imágenes por segundo, con 235 cortes de sonido en 29 s.

- Una imagen por fotograma con el juego atrasado (PS2 con dos hilos): si un fotograma tarda más que el de la consola, aunque sea poco, lo que falta se acumula y el reloj del hilo hacía tandas cada vez más largas, hasta 4 fotogramas seguidos con una sola imagen al final. Manhunt 2 iba a 40 fotogramas por segundo y enseñaba 10 imágenes; un juego al 93 % (Half-Life en la v0.59.2) acababa igual. Ahora, cuando el juego pierde fotogramas (en 3 tandas en 2 s), cada tanda es de uno, con su imagen, y vuelve a lo de antes cuando pasa 2 s sin perder ninguno; una pausa suelta no cuenta (`unoPorTanda`, `perdidasRecientes` en `RitmoPropio`).
- Fotograma adelantado: mientras va atrasado, al volver de cada fotograma el núcleo deja pedido el siguiente (`ps2_fotograma(maxMs, adelantar)`), así el procesador de la consola no se para mientras el motor entrega la imagen y el sonido. La llamada siguiente recoge ese fotograma sin pedir otro y sin esperar si ya está hecho: el procesador va como mucho uno por delante y no hace más fotogramas de los que pide el motor. Tras cargar un estado o reiniciar, el adelantado no se recoge (`adelantado` en `nucleos/ps2/main.cpp`, `puedeAdelantar` y `adelantar` en `NucleoPlay`, `adelantar` en la petición de fotogramas).
- Sin la espera mínima de los temporizadores: con tandas de un fotograma, la siguiente se pide con un mensaje del hilo a sí mismo (`MessageChannel`) y no con setTimeout(0), que tras unos cuantos seguidos espera al menos 4 ms.
- Medido en el navegador de pruebas con dos hilos. Disco de 1.500 dibujos por imagen (lo frena el dibujo): de 7,8 a 31,1 imágenes por segundo, con el juego de 30,9 a 32 fotogramas. Núcleo con el procesador a 25 ms por fotograma, como Manhunt 2 (compilado solo para medir): de 8,4 a 37,7 imágenes por segundo, y el juego de 33,3 a 38,6 fotogramas (el máximo es 40), porque el procesador ya no se para entre tandas.
- «Rendimiento»: `adelantados`, fotogramas hechos en tandas de uno con el siguiente adelantado.
- Con un hilo y en el resto de consolas no cambia nada.
- Pruebas: tres nuevas del reloj del hilo, con un bucle de eventos simulado (un núcleo atrasado que adelanta, uno que no y el paso de un modo a otro), y en la prueba de navegador de dos hilos, el disco de 1.500 dibujos tiene que enseñar más del 70 % de los fotogramas que hace (con la v0.69.0, el 25 %).
- Núcleos de PS2 recompilados (uno y dos hilos).

## 0.69.0 (13/12/2026)

El usuario confirma que Shin Megami Tensei: Nocturne ya se ve bien con la v0.68.0 y que Start responde, pero queda un halo gris detrás del protagonista. Y pide seguir con Manhunt 2: en su registro con la v0.67.1, el procesador tarda de 40 a 50 ms por fotograma (EE de 20 a 42, VU1 de 11 a 18 e IOP unos 11) con un margen de 20.

- Halo gris de Shin Megami Tensei: Play! en WebGL guarda el alfa de la imagen al doble (0x80 de la consola es 255 en la tarjeta gráfica). La prueba de alfa de destino de la v0.68.0 daba por marcado todo alfa de la mitad para arriba, y el juego marca la sombra en dos pasadas, con 0x80 y con 0x40: el 0x40 contaba como marcado y se oscurecía toda la cuña. Ahora solo cuenta 0x80 o más. Además, el alfa pasa igual entre la memoria de la consola y la imagen en los dos sentidos: al copiar la memoria a la imagen se dobla y al leer la imagen a la memoria (lo dibujado usado como textura y las transferencias de la imagen a la memoria) se divide. Con la captura del usuario queda solo la sombra pequeña a los pies; las capturas de Kingdom Hearts y Rayman 2 salen igual que antes.
- Esperas del IOP (Manhunt 2): un hilo del IOP llama a GetSystemTime y SysClock2USec sin parar hasta que cambia un aviso en la memoria, en un bucle de unas 60 instrucciones. En la consola no cuesta nada, porque el IOP es un chip aparte; aquí se comía de 10 a 12 ms por imagen. Si la hora se lee 8 veces seguidas desde el mismo sitio y el mismo hilo, sin otras llamadas al sistema en medio y con menos de 200 ciclos entre una y otra, tras cada lectura se da por pasado el resto de la porción del IOP, como con el hilo de reposo: la hora, los temporizadores y las interrupciones avanzan igual y el bucle da menos vueltas. Con un módulo IRX propio que imita el bucle: de 5,1 a 0,46 ms por fotograma con la hora avanzando igual; con 120 instrucciones de trabajo entre lecturas también se salta y con 180 ya no se toca (parche en `PS2VM.cpp` e `IopBios.cpp`, `ps2_ajuste` 11).
- Ajustes de PS2 por juego, en Pantalla: «Saltar las esperas del IOP» (activado) y, en pruebas y apagados, «Juntar el código del IOP» y «Saltos entre lotes», lo que la v0.67.0 traía encendido y la v0.67.1 apagó por los cierres de Safari, para probarlos de uno en uno (`esperasIopPs2`, `lotesIopPs2` y `tablaComunPs2`; `ps2_ajuste` 7, 8 y 11). Como los demás, al cerrar el menú reabren el juego en el mismo punto.
- «Rendimiento» de PS2: `esperasIop`, porciones del IOP dadas por pasadas por fotograma.
- Disco de prueba `prueba-ps2-alfa-destino.iso` ampliado: el centro se marca con alfa 0x40 y el cuadrado rojo con la prueba no debe dibujarse ahí; con el núcleo de la v0.68.0 sale rojo, con este, verde.
- Núcleos de PS2 recompilados (uno y dos hilos).

## 0.68.0 (13/12/2026)

Captura y registro del usuario con la v0.67.1: en Shin Megami Tensei: Nocturne, un rectángulo gris semitransparente donde debería estar el protagonista; el juego va bien (de 56 a 60 imágenes por segundo). La captura, reproducida aquí, da el mismo rectángulo. Tenía dos causas, las dos de Play! en WebGL.

- Profundidad subida por el procesador: el juego dibuja el escenario, sube a mitad de imagen la profundidad del escenario (512 x 224 en formato PSMZ32) y dibuja al protagonista comparando con ella. Play! descartaba las subidas en formatos de profundidad (no tenía dónde escribirlas: PSMZ32, PSMZ24, PSMZ16 y PSMZ16S) y su búfer de profundidad de la tarjeta gráfica nunca se carga desde la memoria. Ahora la subida se escribe en la memoria de la GS y se carga en el búfer de profundidad con un paso de dibujo que escribe cada valor con la misma conversión que usan los dibujos (`PuchiCargarProfundidad`); si el búfer aún no existe, al crearlo. Con la captura, el protagonista ya se ve.
- Prueba de alfa de destino (DATE): el juego marca la forma de la sombra en el alfa de la imagen y la oscurece con un rectángulo que solo debe afectar a lo marcado. Play! solo la hace con una extensión que WebGL no tiene, y la saltaba: se oscurecía el rectángulo entero. Ahora, antes de cada dibujo con esa prueba, se copia la zona del recorte de la imagen a una textura y el sombreador descarta los píxeles que no pasan (`PuchiCopiarDestino`, `g_puchiDestino` en la unidad 2). Con la captura, queda solo la sombra.
- «Rendimiento» de PS2: `profundidades` (cargas de profundidad subida) y `alfaDestino` (dibujos con prueba de alfa de destino), por medida.
- Discos de prueba propios `prueba-ps2-profundidad.iso` y `prueba-ps2-alfa-destino.iso`: con el núcleo anterior el cuadrado del centro sale rojo; con este, verde.
- Núcleos de PS2 recompilados (uno y dos hilos).

## 0.67.1 (13/12/2026)

Versión de seguridad. Con la v0.67.0, Safari cerró la app en el iPhone del usuario varias veces seguidas («ha generado problemas repetidamente»). Lo único que cambió en la ejecución respecto a la v0.66.0 son los lotes del IOP y la tabla común de los lotes (el salto entre lotes por la tabla de funciones de la app), así que se apagan los dos por defecto mientras se averigua la causa.

- Lotes del IOP y tabla común de los lotes, apagados (`g_puchiLotesIopActivos` y `g_puchiTablaComun` a false; se encienden con `ps2_ajuste` 7 y 8, sin opción en pantalla). Con los dos apagados, los lotes del EE son los de la v0.66.0: mismo módulo de WebAssembly, sin importar la tabla de funciones de la app.
- Se queda lo demás de la v0.67.0: «Capturar fotograma» con el juego colgado y el estado de los procesadores, y las medidas del IOP en «Rendimiento» (a 0 mientras sus lotes estén apagados).
- Núcleos de PS2 recompilados (uno y dos hilos).

## 0.67.0 (13/12/2026)

Registros del usuario con la v0.66.0: Manhunt 2 mejora (del 56 al 74 % de la velocidad del juego, procesador de 25 a 27 ms por fotograma), con el IOP de 9 a 13 ms por fotograma en un bucle de llamadas a funciones (unos 150.000 bloques por fotograma). Los Simpson no mejora. Rogue Galaxy (SCES-54552) se queda colgado tras elegir PAL o NTSC: el procesador ocupado, sin dibujar ni sonar; en el registro de compatibilidad de Play! está como «en juego con fallos».

- Tabla común de los lotes (EE e IOP): el despachador de cada lote solo conocía los bloques de su lote, y un salto a un bloque de otro lote volvía al bucle de Play!. Con el código caliente repartido entre varios lotes (el abierto, los cerrados y los pequeños que se hacen a los 3 s), eso pasaba en cada llamada a función. Ahora cada procesador tiene una tabla común (dirección y función del lote) donde el despachador busca lo que no está en su lote, y salta por la tabla de funciones de la app sin volver al bucle. Una función que se suelta sale antes de la tabla.
- Lotes del IOP: el procesador del sonido y del disco junta también su código más usado, como el EE desde la v0.62.0 (con su propio tope, 4.096 bloques). Con un módulo IRX propio que imita el bucle de Manhunt 2 (20 y 200 funciones pequeñas llamadas con `jal` y `jalr`): el IOP tarda un 40 a 45 % menos y entra en el bucle de Play! una vez por porción (1.024 veces por fotograma, antes unas 118.000), con el mismo resultado (suma de comprobación igual con y sin lotes).
- «Capturar fotograma» termina aunque el juego no dibuje: si en 4 imágenes no llega nada a la GS (un cuelgue), el volcado se cierra igual. Lleva además el estado del EE y del IOP (`puchi_ee_estado`, `puchi_iop_estado`) y la memoria del IOP (`puchi_iop_ram`), para ver aquí en qué está esperando un juego colgado.
- «Rendimiento» de PS2: lotes del IOP (`lotesIop`, `bloquesLotesIop`); `msLotes` suma los dos procesadores.
- Disco de prueba `prueba-ps2-cuelgue.iso`: a las 300 imágenes el procesador se queda en un bucle sin esperar a la pantalla ni dibujar; la prueba de navegador captura en ese momento y comprueba que el EE está en ese bucle.
- Núcleos de PS2 recompilados (uno y dos hilos).

## 0.66.0 (13/12/2026)

Registro y captura del usuario con la v0.65.0: Manhunt 2 «se cuelga y no mejora». En el registro, el procesador tarda de 42 a 52 ms por fotograma (EE de 20 a 30 y VU1 de 11 a 18) y la GS de 15 a 23 en su hilo; unas 4 a 6 imágenes por segundo. Su código de VU1 lee las banderas MAC (FMAND y FMEQ), así que la VU1 sin banderas de la v0.65.0 no se le aplicaba (`vu1SinBanderas` 0), y los lotes del EE están llenos (8.192 bloques). La captura trae 2.644 microprogramas de VU1 (35,9 ms en el iPhone), que aquí se ejecutan con el mismo resultado (suma de comprobación de la memoria de datos tras cada uno).

- Banderas de estado acumuladas (VU1): Play! las actualiza tras cada operación de coma flotante aunque solo las lean FSEQ, FSAND y FSOR. Ahora se separan de las MAC: si ninguna instrucción de la memoria de microprogramas lee el estado, las acumuladas no se calculan, aunque haya lectores de las MAC (`m_puchiSinEstado`, `COMPILEHINT_PUCHI_SIN_ESTADO`). Manhunt 2 lee las MAC en otro tipo de dibujo, pero nunca el estado.
- Cola de las banderas (VU0 y VU1): cada FCAND, FCOR, FMAND o FSAND recorría las 8 entradas de la cola que imita la tubería de la consola (unas 50 operaciones). Ahora se mira desde la más nueva hacia atrás y se para en la primera lista: el mismo resultado, casi siempre en una comparación. El código de VU1 de Manhunt 2 hace por cada vértice una prueba de recorte con varias de esas lecturas.
- Medido con la grabación de Manhunt 2: la VU1 tarda de un 13 a un 30 % menos según el motor (de 35,6 a 30,8 ms por vuelta con el de Safari en Linux, en el mejor caso de varias; de 46 a 52 a unos 35 con el de Chromium), con el mismo resultado.
- Se probó saltarse también las banderas de la matemática de la VU0 dentro del código del EE (Play! no las analiza): con un programa propio, como mucho un 15 % y no se puede hacer seguro del todo; descartado por ahora.
- «Capturar fotograma» lleva también la memoria del EE (`puchi_ee_ram`, 32 MB, para ver el código que más se repite) y las muestras de bloques del EE y del IOP (`puchi_muestras`); la grabación de VU1, hasta 32 MB.
- Disco de prueba `prueba-ps2-banderas.iso`: un tercer microprograma lee el estado con FSAND (signo y signo acumulado) después de los que no lo leen; sin las acumuladas, el cuadrado sale rojo (comprobado forzando el ahorro).
- Núcleos de PS2 recompilados (uno y dos hilos).

## 0.65.0 (13/12/2026)

Registros del usuario con la v0.64.0: Los Simpson va mejor en las cargas y los menús (de 41 a 44 imágenes de 50) pero sigue injugable en la partida: el procesador necesita de 38 a 42 ms por fotograma, de ellos de 19 a 21 en el código del EE y de 15 a 18 en la VU1 (la unidad que transforma los vértices). Manhunt 2, parecido: EE de 20 a 23 ms e IOP de 10 a 12. Petición del usuario: optimizar al máximo, para todos los juegos.

- Despachador dentro de los lotes (PS2): en los lotes de la v0.62.0, un bloque saltaba directamente al siguiente solo si el destino era fijo. Las vueltas de función (`jr ra`), las llamadas por puntero (`jalr`) y los saltos a otro lote volvían al bucle de Play!. Ahora cada lote lleva un despachador que busca el destino en una tabla del propio lote y salta sin salir del módulo. Con programas de prueba propios y el motor de Safari en Linux: funciones pequeñas llamadas con `jal` y `jalr`, del 106 al 188 % de la velocidad de la consola; 600 funciones distintas, del 35 al 42 %.
- VU1 sin banderas (PS2): tras cada operación de coma flotante, Play! calcula las banderas del resultado (cero y signo, y las acumuladas) y las mete en una cola que imita la tubería de la consola, aunque el microprograma nunca las lea. Ahora, si ninguna instrucción cargada en la VU1 las lee, se traduce sin calcularlas; si llega un microprograma que sí las lee, se vuelve a traducir todo con ellas. Con programas propios que transforman vértices: del 27 al 50 % más rápido (según tengan saltos o no).
- Se probó también guardar los registros de la consola en variables locales de WebAssembly mientras dura un trozo de código (lo que Play! hace en los procesadores nativos): mismos resultados, pero ninguna ganancia con el motor de Safari, que ya se ahorra esas lecturas de memoria. Descartado.
- «Rendimiento» de PS2: de la VU1, bloques, ciclos y microprogramas por fotograma, lo que tarda XGKICK (lo que manda a la GS), bloques traducidos y si va sin banderas (`vu1Bloques`, `vu1Ciclos`, `vu1Programas`, `msXgKick`, `vu1Traducidos`, `vu1SinBanderas`); del IOP, bloques por fotograma y el que más se repite (`iopBloques`, `iopCalienteDir`, `iopCalientePct`, `iopCalienteCodigo`).
- «Capturar fotograma» graba también los microprogramas de la VU1 mientras dura (entrada `puchi_vu1` del volcado): cada uno con su estado, su memoria de datos, la de microprogramas si ha cambiado, lo que ha tardado en el iPhone y sus ciclos, hasta 48 MB. Con una captura de un juego se puede ejecutar aquí su código real de VU1, medirlo y comprobar que una optimización da los mismos resultados.
- Disco de prueba propio `prueba-ps2-banderas.iso`: ejecuta en la VU1 un microprograma que no lee las banderas y después otro que resta y lee la de signo; si no se volviera a traducir con banderas, el cuadrado sale rojo (comprobado con la revisión rota a propósito). El primero se repite en cada imagen, para la prueba de la grabación.
- Núcleos de PS2 recompilados (uno y dos hilos). Pruebas: de navegador, el disco de banderas y las medidas nuevas.

## 0.64.0 (13/12/2026)

Registros del usuario con la v0.63.0: Kingdom Hearts y Rayman 2 se ven bien, Kingdom Hearts va a su velocidad (50 fotogramas por segundo, el procesador en unos 7 ms de 20; «ya es jugable») y Half-Life «se oye mucho mejor». En Kingdom Hearts, el fondo del menú de guardar sale con bloques de colores (captura). Los Simpson sigue sin correr: el procesador necesita de 40 a 48 ms por fotograma, de 17 a 25 en el código del EE y de 17 a 36 en el resto del bucle, con más de 200.000 bloques de 7 a 9 ciclos por fotograma. El bloque que más se repite es la vuelta de una llamada al sistema de la consola (`03e00008 …`, después de un `syscall`).

- Llamadas al sistema (PS2): tras cada una, Play! salía de `ExecuteCpu` y daba una vuelta entera a su bucle principal (unidades vectoriales, DMA, GIF, IPU, SIF, temporizadores e interrupciones) antes de seguir. Ahora, tras una llamada normal, sigue con lo que queda de la porción de 4.800 ciclos sin volver al bucle; las interrupciones se miran al acabar la porción, como con cualquier otro código. No lo hace tras las llamadas propias de Play! (vuelta de una interrupción y cambio de hilo), si el procesador queda inactivo o con la VU0 en marcha.
- Las medidas de la v0.62.1 y la v0.63.0 leían el reloj en cada vuelta del bucle, en cada microprograma de la VU1 y en cada envío a la GS. Con decenas de miles de vueltas por fotograma, leer el reloj costaba más de 10 ms por fotograma en Los Simpson (por eso la VU0, la VU1 y las transferencias salían casi iguales). Ahora se mide una vez de cada 16 y se multiplica.
- Medido con un programa de prueba propio que hace 16 llamadas al sistema por vuelta, con el motor de Safari en Linux: del 6 % de la velocidad de la consola al 25 % con el reloj de una vez de cada 16, y al 50 % con las llamadas sin salir del bucle. Los programas sin llamadas no cambian.
- Lecturas de la memoria de la GS por el procesador (PS2): Kingdom Hearts guarda así la imagen del juego que pone de fondo en el menú de guardar, y salía con bloques de colores (captura del usuario: la imagen que el juego vuelve a subir ya venía estropeada). Play! solo atendía un caso de prueba (32 x 32 puntos en la dirección 0) y en el resto entregaba la memoria sin lo dibujado por la tarjeta gráfica. Ahora, antes de cada lectura, las páginas dibujadas de la zona pasan a la memoria, también con «Copiar lo dibujado» apagado. «Rendimiento» lleva `descargas`.
- «Rendimiento» de PS2: llamadas al sistema por fotograma (`llamadas`), la más usada y sus veces (`llamadaMasUsada`, `vecesMasUsada`) y las seguidas sin volver al bucle (`llamadasSeguidas`; `ps2_llamadas`).
- Disco de prueba propio `prueba-ps2-llamadas.iso`: 200 llamadas a GetThreadId por imagen; el cuadrado sigue verde y el registro las cuenta.
- Mando de PS2 nuevo, pedido por el usuario («los sticks se quedan muy pequeños y la cruceta es muy grande»), como el DualShock 2 y los emuladores de PS2: las palancas grandes y abajo, en las esquinas (en horizontal, de 58 a unos 120 puntos), con la cruceta encima de la izquierda y los botones encima de la derecha; la cruceta, más pequeña que los botones (en horizontal, de 160 a unos 100 puntos). Select y Start, abajo en el centro (en horizontal, sobre el borde de abajo de la imagen). El centro de cada palanca sigue yendo donde se apoya el pulgar. Con una mano o con un mando que tapa, como antes; lo movido con el editor de botones manda (con «Restablecer» se ve la nueva).
- Núcleos de PS2 recompilados (uno y dos hilos). Pruebas: de navegador, el disco de llamadas y la disposición del mando de PS2 en vertical y en horizontal (palancas grandes, cruceta más pequeña y nada que se pise).

## 0.63.0 (13/12/2026)

Registros y capturas del usuario con la v0.62.1: Half-Life «continúa un poco metálico»; Rayman 2, con la sombra aún como una raya negra (captura de fotograma); Kingdom Hearts, con rayas en un haz de luz (otra captura); Los Simpson, muy lento (procesador de 37 a 46 ms por fotograma: de 22 a 24 de código del EE y 16 del resto; hasta 225.000 bloques de 11 ciclos por fotograma).

- Recorte de las texturas que son lo dibujado (PS2): Play! guarda lo dibujado en texturas de 1.024 filas y, para recortar las coordenadas (CLAMP y REGION_CLAMP), multiplicaba los límites por la escala y los truncaba a entero. Con una textura de 128 filas, el límite 127 se quedaba en la fila 120; con un recorte de 31 a 225 sobre 256, en las filas 28 y 224. Se leían filas de fuera: la silueta de Rayman que hace de sombra se estiraba en una raya desde los pies (con CLAMP leía la fila 120, que corta los pies) y el haz de luz de Kingdom Hearts leía filas con basura (las rayas). Ahora los límites no se truncan y van al centro del primer y del último punto, que con filtro lineal tampoco mezcla puntos de fuera (`g_puchiRecorteExacto`). Las dos capturas se reproducen aquí sin la raya ni las rayas; también la primera de Kingdom Hearts (las rayas junto a la barra de vida eran del mismo haz).
- Máscara de escritura de un canal a medias (PS2): WebGL solo enmascara canales enteros y Play! dejaba sin escribir todo el canal con un solo bit enmascarado. Kingdom Hearts dibuja y copia su brillo con FBMSK=1, que dejaba el rojo con lo que había en la memoria. Ahora un canal de color con menos de 4 bits enmascarados se escribe; el alfa sigue como antes (los juegos guardan en él marcas que no deben pisarse).
- Reverberación de PS2 con el algoritmo documentado del chip (psx-spx): reflexiones del mismo lado y del contrario, primeros ecos y dos filtros de paso total, a media frecuencia con el filtro de media banda de 39 coeficientes del chip a la entrada y a la salida, y con el volumen de efecto que pone el juego (EVOL; 0,5 hasta que lo escribe). La de Play! era una versión antigua: sin esos filtros (los agudos se doblaban, sonido metálico) y con el paso total mal. Comprobado el filtro: ganancia 1, -6 dB a 11 kHz y -38 dB a 14 kHz.
- Esperas del procesador (PS2): Play! da por inactivo un bucle que solo lee la memoria y espera un cambio, y no gasta tiempo en él. La espera habitual «leer, ANDI, comparar» no entraba (ANDI estaba declarado pero no en la lista), ni las lecturas de 8, 16 y 64 bits ni AND, OR, XOR, NOR, SUBU, SLTI, ORI, SRL y SRA. Añadidas; puede aliviar Los Simpson si su bucle es de esos.
- «Rendimiento» de PS2: dentro del resto del EE, la VU0 (`msVu0`), la VU1 (`msVu1Ee`) y las transferencias (DMA, VIF, GIF, IPU, SIF y temporizadores, `msDma`); y el bloque de código que más se repite, con su parte de las muestras y sus 8 primeras instrucciones (`calienteDir`, `calientePct`, `calienteCodigo`; uno de cada 256 bloques, `ps2_caliente`), para reconocer un bucle de espera que Play! no vea.
- Reproductor de fotogramas: `--sin-recorte` para comparar con el recorte de antes.
- Disco de prueba propio `prueba-ps2-recorte.iso`: una zona dibujada de 128 x 128, verde con las filas 120 a 126 en rojo, leída como textura por debajo de su última fila; con el núcleo anterior el cuadrado sale rojo y con el nuevo, verde.
- Núcleos de PS2 recompilados (uno y dos hilos). Pruebas: de navegador, el disco de recorte y las medidas nuevas.

## 0.62.1 (13/12/2026)

Registros del usuario con la v0.62.0: Half-Life va fino pero suena metálico; Los Simpson no mejora (el procesador sigue en 36 a 48 ms por fotograma); Rayman 2 va mejor, pero la app se cerró sola (sin «El emulador ha fallado»: el sistema cerró la página). En su registro, 163 lotes de código en 10 s y casi 1 s compilándolos. Captura de fotograma de Kingdom Hearts.

- Lotes de código: con unas 2.000 vueltas del bucle bastaba un candidato para rehacer todo el lote abierto (hasta 3.072 bloques), así que en un juego grande se rehacía varias veces por segundo y el código nuevo para el navegador llenaba la memoria. Ahora el lote abierto solo se rehace con al menos la mitad de sus bloques en candidatos nuevos (y como mucho 2.048 bloques); los que esperan más de 3 s van a un lote pequeño aparte, cerrado; y hay un tope de 8.192 bloques en lotes (los siguientes siguen sueltos). Los contadores se ponen a cero al reiniciar el procesador.
- Sonido de PS2: Play! interpolaba cada voz de forma lineal entre dos muestras, que deja agudos falsos (sonido metálico). Ahora con la interpolación de 4 muestras del chip de sonido (la misma tabla en PlayStation y PS2, valores del hardware documentados en no$psx, `Iop_SpuGauss.h`).
- «Rendimiento» de PS2 dice dónde se va el tiempo del procesador, en ms por fotograma: el código del EE (`msEe`), el resto del EE (unidades vectoriales, DMA y temporizadores, `msEeResto`), el IOP (`msIop`) y el sonido (`msSpu`).
- Captura de Kingdom Hearts: el reproductor la pinta igual que el iPhone. El suelo lila de esa escena es el vestido de la vidriera (las texturas de la memoria lo confirman) y se dibuja bien. Las rayas junto a la barra de vida salen del indicador, que el juego dibuja en una zona aparte, copia a otra y usa como textura con un recorte por región; sin resolver. Herramientas nuevas para estudiarlo: el reproductor lee texturas de 8 bits con su paleta (`ps2_leer_textura8`, `--textura`) y deja una traza de lo que decide la GS (zonas de dibujo nuevas, subidas, texturas desde lo dibujado o desde la memoria, `g_puchiTraza`, solo en el reproductor).
- Núcleos de PS2 recompilados (uno y dos hilos). Pruebas: de navegador, las medidas nuevas y los lotes con la espera de 3 s en el disco de lotes.

## 0.62.0 (13/12/2026)

Petición del usuario: acelerar el procesador de la consola para Los Simpson (en su registro de la v0.60.0, el procesador necesita de 36 a 43 ms por fotograma con 20 de margen). Medido aquí con programas de prueba propios: cada bloque traducido por Play! es un módulo de WebAssembly aparte, y con muchos bloques distintos el salto de uno a otro pesa más que el código (con el motor de Safari en Linux, de 16 ns por bloque con pocos bloques a 52 con 1.000 y 346 con 3.000).

- Lotes de código del EE: los bloques que más se usan se juntan en un solo módulo, donde cada bloque salta al siguiente con `return_call` sin volver al bucle de Play!. Cada función del lote mira al empezar si su bloque sigue puesto (código reescrito, reinicio) y, si no, vuelve al bucle. El lote abierto se rehace con los bloques nuevos hasta 3.072. Todos los módulos usan la misma tabla de tipos de función para poder copiar el cuerpo de un bloque al lote. Detalle en `nucleos/README.md`.
- Medido con los programas de prueba: con el motor de Safari, un bucle corto pasa del 122 al 264 % de la velocidad de la consola, 1.000 bloques del 36 al 52 % y 3.000 del 11 al 18 %; con el de Chromium, 500 bloques del 15 al 162 % y 1.000 del 4 al 138 %. Encadenar los bloques sueltos con llamadas de cola entre módulos se probó y se descartó: con 100 bloques o más iba peor que el bucle.
- Ajuste por juego «Juntar el código más usado» (menú del juego, Pantalla), activado (`lotesPs2`, `play-lotes`, `ps2_ajuste(5, …)`). Sin llamadas de cola en el navegador, se deja de juntar solo. «Rendimiento» lleva `lotes`, `bloquesLotes` y `msLotes`.
- Disco de prueba propio `prueba-ps2-lote.iso`: una función que se llama 100 veces por imagen entra en un lote y después se reescribe con el procesador y por DMA; con la traducción vieja, el cuadrado sale rojo.
- Núcleos de PS2 recompilados (uno y dos hilos). Pruebas: de navegador, el disco de lotes (en un lote a los 10 s y verde tras reescribirse), los lotes en el disco de dibujo y las opciones con `play-lotes`; unitarias, las opciones por juego.

## 0.61.0 (13/12/2026)

Petición del usuario: «Capturar fotograma», para estudiar aquí el suelo de color liso y las franjas de Kingdom Hearts y la sombra de Rayman 2, y acelerar el procesador de la consola para Los Simpson. Además, Half-Life «suena un poco metálico y rasca»: en su registro de la v0.60.1, 12 cortes de sonido en 20 s, la cola de sonido a 86 a 91 ms y sonido en solo unas 10 tandas por segundo.

- Capturar fotograma (PS2, menú del juego): Play! guarda en un fichero todo lo que recibe la GS durante un fotograma, con la memoria de vídeo y los registros del principio (`CFrameDump`, activado sin el depurador con `PUCHI_VOLCADO`; las escrituras solo se apuntan mientras se captura). El núcleo lo deja en `/volcado.zip` (`ps2_capturar`, `ps2_captura_lista`), el motor lo pasa a la página (`capturarFotograma` y `recogerCaptura` en `Motor`, el hilo y `Sesion`, con 15 s de espera) y el aviso ofrece «Guardar» con la hoja de compartir (`PuchiEmulator-fotograma-<fecha>.zip`). Lleva las texturas de ese momento del juego: no se sube a ningún sitio y solo lo manda el usuario si quiere.
- Reproductor, para desarrollo: el núcleo de un hilo trae `ps2_reproducir` (una GS aparte que carga el volcado, lo reproduce y apunta cada registro, subida de imagen y dibujo) y `ps2_leer_zona` (una zona de la memoria de vídeo en RGBA, 32 y 16 bits). `scripts/reproducir_fotograma.mjs` lo usa en Chromium sin pantalla y saca la lista de órdenes y una imagen de cada zona en la que se dibuja, con o sin «Copiar lo dibujado». Con el volcado del disco de dibujo, el cuadrado del centro sale verde, como en la consola.
- Sonido de PS2 en entregas de unos 20 ms: Play! juntaba 100 bloques de 45 muestras (unos 102 ms) antes de entregarlos; su versión de libretro usa 22. La cola de la app subía a 90 ms, se vaciaba entre entregas en cuanto un fotograma se retrasaba (cortes) y el ajuste de ritmo oscilaba (sonido metálico). Ahora 20 bloques (`PREF_AUDIO_SPUBLOCKCOUNT`, fijado antes de crear la máquina). «Rendimiento» lleva `msSonido`, el sonido que trae cada entrega.
- «Rendimiento» lleva también los bloques de código que ejecuta el procesador por fotograma y los ciclos de la consola por bloque (`bloquesFotograma` y `ciclosBloque`; los cuenta el bucle del EE, `ps2_ejecutados`): base para acelerar el salto entre bloques, que en WebAssembly pasa siempre por ese bucle.
- Núcleos de PS2 recompilados (uno y dos hilos). Pruebas: de navegador, la captura (el fichero lleva la memoria, los registros y las escrituras), el sonido en entregas de 10 a 45 ms y los bloques ejecutados; unitarias, las medidas con la función nueva.

## 0.60.1 (13/12/2026)

Registros del usuario con la v0.60.0: Half-Life «mucho mejor» (50 fotogramas por segundo en las zonas ya cargadas, con parones al traducir el código de una zona nueva); Rayman 2 fino, con la sombra aún como una raya negra (en su registro no hay ninguna textura que caiga en lo dibujado: es otra causa); Kingdom Hearts, con el suelo de color liso. En Kingdom Hearts, «Copiar lo dibujado» se apagó solo a los 6 s, durante la carga (5,5 ms por imagen de media), y el fallo de la captura es con la copia apagada; el juego usa de 7 a 21 texturas por imagen que caen en lo dibujado. Los Simpson, muy lento: el procesador de la consola necesita de 36 a 43 ms por fotograma, con 20 de margen.

- El freno de «Copiar lo dibujado» ya no mira solo lo que cuesta: se apaga si por su culpa el juego no llega a su velocidad (fotogramas por encima del 95 % de lo que da la consola, que sin la copia no lo estarían, y la copia de al menos 1 ms), en tres tandas seguidas de unos 2 s, y no mira los primeros 10 s (la carga).
- «Rendimiento» dice qué texturas caen en lo dibujado: cuántas tienen el mismo formato que lo dibujado y cuántas otro (`dibMismoFormato` y `dibOtroFormato`), y la última vista (`dibTextura` y `dibFramebuffer`: formato por 100 más el ancho en bloques de 64). Sirve para decidir si conviene hacer la copia en la tarjeta gráfica, sin esperarla.
- Núcleos de PS2 recompilados (`ps2_dibujado` 3, 4 y 5). Pruebas: la unitaria del freno con carga, picos, juego cargado por el procesador y lento por la copia; la de navegador del disco de dibujo con los formatos.

## 0.60.0 (13/12/2026)

Petición del usuario: aplicar los dos hilos y el arreglo del dibujo en la app, con pruebas y una revisión de los últimos cambios. Registros de la v0.59.4: Half-Life sigue a tirones; Kingdom Hearts con rayos de luz y franjas mal dibujados; la sombra de Rayman, una raya negra.

- PlayStation 2 con dos hilos: el procesador de la consola en un hilo de Emscripten y el dibujo (GS) en el del motor, a la vez (núcleo `play2h`, `-pthread`). Hace falta la app aislada (SharedArrayBuffer), y GitHub Pages no manda las cabeceras: el service worker de la app pasa a ser propio (`src/sw.ts`, `injectManifest`) y pone COOP, COEP y CORP en todo lo que sirve (precarga, navegación y el resto del mismo origen). La primera carga tras actualizar aún no está aislada; desde la siguiente, sí (`aislada` en «Inicio»). El procesador ya no lleva reloj propio: hace un fotograma cuando el motor lo pide (`ps2_fotograma(maxMs)`, como mucho dos por delante, espera con un futex), y el motor dibuja mientras. Estados y reinicio, entre fotogramas en el hilo del procesador (`ps2_esperar_estado` atiende mientras las llamadas al sistema de ficheros que manda ese hilo). Al cerrar un juego con dos hilos se termina el hilo del motor (los hilos de Emscripten no se liberan). Interruptor «Dos hilos» por juego, activado; sin aislar, un hilo. «Rendimiento» lleva `hilos` y `msProcesador`.
- «Copiar lo dibujado» (fallos de dibujo): Play! solo reconoce una textura como algo dibujado si empieza donde un framebuffer, con el mismo ancho y un formato compatible; si no, la lee de la memoria de la consola, a la que la tarjeta gráfica no devuelve lo que dibuja, y sale negra o con basura (sombras, reflejos, efectos). El parche apunta las páginas que dibuja cada framebuffer y, cuando una textura no reconocida cae en ellas, las copia a la memoria con `glReadPixels` (32, 24 y 16 bits) e invalida esas texturas; lo que sube el procesador manda sobre lo dibujado. Interruptor por juego, activado; si cuesta de media más de 4 ms por imagen 6 s seguidos, se apaga solo hasta reabrir el juego. «Rendimiento» lleva `texDibujadas`, `lecturas`, `msLecturas` y, si se apaga, `dibujadoApagado`. Disco de prueba propio `prueba-ps2-dibujado.iso`: pinta una zona y la usa como textura con otro ancho; sale verde con el arreglo y negro sin él.
- Revisión de las v0.59.x (revisor independiente): un estado que falla a medias dejaba la consola en pausa y el juego quieto sin avisar (ahora se reanuda y, si se para, da error); el tamaño de las declaraciones de variables de cada módulo de código traducido suponía un byte (con 128 o más, módulo mal formado); los ciclos del procesador se daban la vuelta en 15 s y el porcentaje de ocupación salía mal (se suman en cada fotograma); el filtro de WebGL no olvidaba el búfer de índices al borrar el VAO enlazado; el contexto de WebGL de prueba no se soltaba; los CHD de CD numerados añadidos en PS2 se juntaban en una lista que Play! no arranca; y lo que dejó la página de prueba de PS2 (su service worker y sus ficheros) se quita una vez.
- Segunda revisión independiente, de estos cambios, con sus arreglos: una subida del procesador que no cambia ningún byte también manda sobre lo dibujado (antes la copia podía pisar la textura del juego); al dibujar en un framebuffer, esas páginas dejan de contar como dibujadas en otro sobre la misma memoria (ganaba el más viejo); la copia se limita a las páginas que toca la textura, con una sola lectura, y no escribe nada si la lectura falla; al guardar un estado lo dibujado pasa a la memoria (el estado lo lleva) y al cargarlo las marcas se olvidan y los framebuffers se rellenan con la memoria cargada (`SyncMemoryCache` y `WriteBackMemoryCache`); si la apertura de un juego de PS2 falla, el hilo del motor se termina (antes podían quedar dos Play! con su memoria), y un hilo que ha tenido Play! con dos hilos no se reutiliza (`Hilo.desechable`) y al terminarlo se responde a lo que esperaba (`terminar`); con dos hilos, antes de leer la tarjeta de memoria se espera a que el procesador acabe su fotograma (`ps2_esperar_quieto`), la petición de estado se libera antes de dar el resultado y un estado que no termina a tiempo para el juego en lugar de seguir a medias; el procesador sin trabajo espera hasta 100 ms (antes se despertaba cada 5); y la PS2 sin el hilo aparte avisa antes de cargar el núcleo, con 50 s para arrancar frente a los 60 de la página.
- Núcleos de PS2 recompilados (uno y dos hilos). Pruebas: unitarias del freno de «Copiar lo dibujado», las medidas, la espera antes de leer la tarjeta con dos hilos, el filtro, los CHD y los restos de la prueba; de navegador, el disco de dibujo con uno y con dos hilos (con guardar y cargar estado), y la app aislada con todos los discos de prueba de PS2.

## 0.59.5 (13/12/2026)

El usuario informa de que la app se cierra al guardar y al recuperar la copia de partidas (Ajustes, Guardar y recuperar partidas). Tiene 98 juegos y 29 partidas, y la copia incluye los estados por defecto. Además, la revisión de las v0.59.x encuentra que las partidas guardadas dentro de los juegos de PS2 no llegaban a la app.

- Copia de partidas, formato 5 (`src/lib/copias.ts`): la copia de antes leía todos los estados a la vez, los pasaba a base64 y los juntaba en un solo texto JSON. Con estados de 4 a 16 MB (PlayStation, N64, PS2), eran cientos de megas repetidos tres veces en memoria, y el iPhone cerraba la app. Ahora es un fichero binario (`.puchicopia`): cada partida y cada estado, comprimido con gzip, uno detrás de otro, leídos de uno en uno (`listarClavesEstados`, `prepararCopia`), y al final un índice en JSON. Recuperar lee el índice, lo comprueba entero y guarda los estados de uno en uno (`importarCopia`, `ponerEstado`); los que ya están igual no se tocan, y lo que se sustituye se guarda comprimido para «Deshacer», fuera de la memoria del juego. Si algo falla a medias, todo queda como estaba. Las copias en JSON de antes se siguen recuperando; un fichero que no es una copia se rechaza sin leerlo entero.
- Mientras se prepara o se recupera, Ajustes enseña cómo va («Preparando la copia: 12 de 80 estados») y los botones esperan. Si la copia tarda y el iPhone ya no deja abrir la hoja de compartir, el aviso ofrece «Guardar» para abrirla con otro toque (`guardarCopia`, `sin-permiso` en `compartirFichero`). El registro lleva el tamaño y lo que ha tardado.
- PlayStation 2, tarjetas de memoria: `NucleoPlay` pedía la carpeta de las tarjetas a Play! antes de arrancar el disco, cuando Play! aún no la tenía (la registra al crear la consola) y la daba vacía. La app dejaba las tarjetas en `/mc0` y las leía de ahí, y lo que el juego guardaba en su carpeta de verdad se perdía al cerrarlo, desde la v0.59.1. Ahora la carpeta se pide al arrancar el disco, y sin ella el juego no se abre. Los guardados rápidos y los estados no estaban afectados.
- Una tarjeta en la que se han borrado todas las partidas desde el juego también se guarda (antes volvían al abrirlo).
- Pruebas: unitarias de la copia (ida y vuelta, 48 MB de estados, «Deshacer», la misma copia dos veces, copias en JSON, ficheros dañados y fallo a medias) y de las tarjetas de PS2 con un sistema de ficheros de prueba; de navegador, una copia con 480 MB de estados que se guarda, se recupera y carga, y el «Guardar» con otro toque.

## 0.59.4 (12/12/2026)

Decisión del usuario: no quiere tener que empezar de cero en la página de prueba de PS2, con otros botones y sin sus partidas. Sus ajustes pasan a la app, con interruptores para activarlos y desactivarlos, y la página de prueba se quita. Además, Rayman 2 con la v0.59.2 va mejor, pero la sombra de Rayman sigue saliendo como una raya negra larga desde los pies; puede venir de la geometría, que calculan los microprogramas de la VU1, donde la v0.59.2 dejó el redondeo al más cercano.

- PlayStation 2, ajustes de emulación por juego (menú del juego, Pantalla; también los de por defecto en Ajustes): «Redondear como la consola» (activado), «Redondear también la geometría» (apagado; solo con el anterior activado) y «Saltar dibujos repetidos» (activado). Al cambiarlos dentro del juego, se reabre en el mismo punto al cerrar el menú (`claveImagen`). Van al núcleo como opciones (`opcionesPs2`, `play-redondeo`, `play-redondeo-vu` y `play-filtro-gl`), que `NucleoPlay.cargar` aplica antes de arrancar el disco; «Juego abierto» las lleva en `ps2`.
- Redondeo en la geometría: el parche aplica el redondeo hacia cero también a los microprogramas del VU0 y la VU1 si se pide (`CVuBasicBlock::UsesFpTruncate`, `ps2_ajuste(3, …)`). Disco de prueba propio `prueba-ps2-redondeo-vu.iso`: las mismas sumas y productos de vectores en un microprograma del VU0, llamado con VCALLMS.
- Filtro de llamadas a WebGL en la app (antes, solo en la página de prueba, donde en Rayman 2 se ahorraba unas 12.000 llamadas por imagen): `src/emulador/filtroWebgl.ts`, puesto solo en el contexto de la GS de Play! (el resto de consolas y el pintor no cambian). «Rendimiento» lleva las llamadas ahorradas por fotograma (`glEvitadas`).
- Fuera la página de prueba de PS2 (`public/pruebas/ps2`, su acceso en Ajustes, Acerca de, el arnés `nucleos/ps2_prueba` y los programas `scripts/ps2_prueba`). `nucleos/compilar_ps2.sh` sustituye a `compilar_ps2_prueba.sh` y compila solo el núcleo de la app; el de dos hilos (`-DPUCHI_HILOS=ON`) sigue en el CMakeLists, sin compilar.
- Pruebas: las de la página de prueba pasan a la app (código reescrito, discos de carga y de texturas con el filtro, redondeo por defecto, la geometría al activarla y reiniciar, y sin redondear al quitarlo); unitarias del filtro (solo en su contexto) y de los ajustes.

## 0.59.3 (12/12/2026)

Registros del usuario en la app con la v0.59.0: Half-Life va al 93 % (46 o 47 fotogramas de 50) y rasca la imagen y el sonido, con 15 a 17 ms por fotograma de media pero parones sueltos de hasta 670 ms. Antes de decidir si hacen falta dos hilos en la app, el registro dice qué causa esos parones (decisión del usuario).

- «Rendimiento» de PS2 lleva `detalle`: bloques de código del juego traducidos por Play! y lo que han tardado (cada uno es un `new WebAssembly.Module`, contado mientras el juego está abierto), programas de WebGL preparados y su tiempo (`linkProgram` y `compileShader` del contexto de la GS), ms de la GS y de la VU1 por fotograma, dibujos por fotograma, procesador de la consola ocupado, KB leídos del disco y los fotogramas de más de 33 ms según lo que ha pasado en ellos: código nuevo, gráficos nuevos, lectura del disco u otra cosa (`NucleoPlay.medida`, `NucleoMotor.medida`, `Motor.medidaNucleo` y `MedidaRitmo.nucleo`).
- Sin recompilar el núcleo: las funciones ya estaban en el de la v0.59.2.
- Pruebas: unitaria del reparto de los parones y de WebAssembly devuelto al descargar; de navegador, el detalle en el registro de la PS2 en la app.

## 0.59.2 (12/12/2026)

El usuario prueba Rayman 2 en la página de prueba: va fluido (97 % de media), pero a veces atraviesa paredes o el suelo y cae sin fin. Causa: la PS2 redondea hacia cero las cuentas con decimales (FPU y unidades vectoriales), y Play! en ordenador se lo pide al procesador con `fesetround(FE_TOWARDZERO)`; en WebAssembly esa llamada no hace nada y su generador de código ignora el cambio de modo («Not supported»), así que todo se redondeaba al más cercano. Las colisiones son muy sensibles a esa diferencia (en PCSX2, el modo de redondeo del EE es un ajuste por juego por lo mismo).

- Redondeo hacia cero en el generador de código de WebAssembly de Play! (parche, `deps/CodeGen`): suma, resta, producto, división, raíz e inversa de la FPU, y suma, resta, producto y división de vectores (VU0 en modo macro). Se calcula el resultado al más cercano y el mismo en doble precisión (exacto en sumas, restas y productos de dos floats); si el primero es mayor en valor absoluto, se baja un paso hacia cero restando 1 a sus bits. Solo en el código del EE (`CBasicBlock::UsesFpTruncate`, verdadero en `CEeBasicBlock`); los microprogramas de la VU1, que solo calculan la geometría, siguen al más cercano para no frenarla. Los bloques que `GameConfig.xml` pone al más cercano (`BlockFpRoundingMode`) cambian de modo dentro del bloque (`Emit_Fp_SetRoundingMode_Cst`, que antes no hacía nada).
- Página de prueba: interruptor «Redondear como la consola», activado por defecto, para comparar (`ps2_ajuste(2, …)`); el texto copiado dice si estaba activado. En la app va siempre activado.
- Disco de prueba propio `prueba-ps2-redondeo.iso` (`scripts/roms_prueba.py`): divide, suma, multiplica y saca raíces con la FPU y suma y multiplica vectores con el VU0 en las cuatro componentes; si algún resultado sale como al más cercano, pinta rojo el cuadrado del centro. Con el núcleo anterior sale rojo con uno y con dos hilos.
- Pruebas de navegador: el disco sale verde con uno y con dos hilos, y rojo con el ajuste quitado.

## 0.59.1 (12/12/2026)

Kingdom Hearts se volvió a quedar en negro al empezar la partida con la v0.59.0 (en la página de prueba, con dos hilos), aunque de otra forma que antes de la v0.58.3: el procesador de la consola está parado (EE al 0 %, IOP al 4 %), esperando en semáforos (WaitSema, unas 100 por segundo), con 1 o 2 dibujos por imagen, y solo 4 páginas de código invalidadas (en la partida buena de la v0.58.3, 14).

- Tarjetas de memoria: vuelven a la carpeta de siempre de Play! (en la v0.59.0 se fijaron en `/tarjeta`, el único cambio de esas versiones que no era de medida). `ps2_carpeta_tarjetas` dice dónde están y la app guarda sus carpetas mc0 y mc1 como la partida del juego.
- Medida nueva en la página de prueba: los KB leídos del disco por segundo (`ps2_disco_kb`, en el lector propio), para ver si un juego en negro está esperando datos del disco.

## 0.59.0 (12/12/2026)

PlayStation 2 en pruebas en la app (fase 2), pedida por el usuario para tener carga rápida y probar sus juegos sin ver la intro cada vez.

- Núcleo `play`: el Play! de un hilo de la página de prueba, copiado a `public/nucleos/play.*` por `nucleos/compilar_ps2_prueba.sh`. No es de libretro: `Motor.crear` usa el adaptador `NucleoPlay` (`src/emulador/nucleoPlay.ts`) en lugar de `Nucleo`; los dos cumplen `NucleoMotor`, lo que usa el motor. La GS dibuja en su lienzo de 640 x 480 y el motor se lleva la imagen con transferToImageBitmap solo cuando Play! ha dibujado una nueva (`ps2_presentadas`, nuevo, contado en `PresentBackbuffer`; si no, se llevaría un lienzo vacío). Reiniciar con `ps2_reiniciar` (nuevo). El disco, por su ruta desde los ficheros de la app con FileReaderSync; `pre.js` olvida el trozo leído al cambiar de disco, porque en la app todos se llaman igual. El hilo del motor tiene 60 s para abrir un juego de PS2.
- Discos (`src/lib/discos.ts`): la ISO se reconoce por el SYSTEM.CNF de su raíz con «BOOT2» (`arrancaComoPs2`, que lee el sistema de ficheros ISO 9660; también los pocos juegos de PS2 en CD en bruto, que antes se tomaban por de PlayStation); el CHD de DVD, por su primer metadato «DVD » (`esChdDeDvd`); el CHD de CD va a la consola de la biblioteca. Una ISO que no arranca como de PS2 se pregunta antes de copiarla. Cada disco de PS2 va solo: Play! no cambia de disco.
- Partida: las tarjetas de memoria, carpetas de Play! en `/tarjeta/mc0` y `/tarjeta/mc1` (fijadas en `crearMaquina`), empaquetadas en un bloque «P2MC» con sus carpetas y ficheros (`empaquetarTarjeta` y `desempaquetarTarjeta`, que no deja escribir fuera de la carpeta). Estados con `ps2_estado_pedir` y `ps2_estado_resultado`.
- Mando: los botones de PlayStation más la cruceta y las dos palancas a la vez (decisión del usuario, DualShock 2): la palanca izquierda va en su propia pieza (`palancaIzq`, se mueve con el editor), como la derecha. Con mando físico, los cuatro hombros por separado y L3 y R3 al juego. Sin mando para juegos de rol. Imagen a 4:3.
- Consola `ps2` en el inicio, entre PlayStation y Nintendo DS, con dibujo propio (caja negra de dos pisos y el mando con dos palancas), tema «Obsidiana» (los de PlayStation también salen primero) y el índice de carátulas de libretro (8.508 juegos).
- Comprobación en el iPhone: punto nuevo de PS2 (la lista empieza de nuevo).
- Pruebas: unitarias de los botones, las palancas, las tarjetas de memoria y el reconocimiento de discos de PS2 (293); de navegador, la PS2 en la app (ISO desde el inicio, CHD desde su biblioteca, cruceta y dos palancas, guardar y cargar, y seguir donde se dejó).

## 0.58.4 (12/12/2026)

Medidas del usuario con la v0.58.3: Kingdom Hearts ya arranca y va al 99 % en 10 minutos (14 páginas de código invalidadas: el arreglo de la v0.58.3 era la causa), con fallos de sombras y texturas a ratos, que Play! tiene anotados en este juego y que la falta de «framebuffer fetch» en WebGL puede empeorar. Los Simpson: Hit & Run, al 20 o 25 % en la partida: el procesador de la consola va al 100 % (en los menús, al 79 % con un solo dibujo), la VU1 se lleva de 20 a 40 ms por fotograma y la GS de 40 a 60 ms. El usuario pide poder saltarse la intro.

- Guardar y cargar estado en la página de juego de PS2: un estado por disco (nombre y tamaño), en el almacenamiento privado del navegador (OPFS, carpeta `ps2-estados`). Play! lo escribe en su sistema de ficheros (`ps2_estado_pedir` y `ps2_estado_resultado` en `nucleos/ps2/main.cpp`, con `CPS2VM::SaveState` y `LoadState`, que en este núcleo van en el hilo que llama); con dos hilos, el del procesador lo hace entre fotogramas, después de que la GS acabe lo pendiente. El tiempo que tarda no se recupera después. Primera pieza de la consola en la app.
- La barra de arriba (Salir, Copiar, Guardar y Cargar) queda encima del mando táctil: en horizontal, el mando ocupaba toda la pantalla y no dejaba tocarla.
- Medidas nuevas al copiar: las llamadas al sistema y las interrupciones más frecuentes por segundo (contadores en `CPS2OS::HandleSyscall` y `CINTC::AssertLine`, en el parche), para ver si un juego gasta el procesador en esperas.
- Pruebas de navegador: guardar con dos hilos, cargar otro día con uno y seguir jugando; «Cargar» sin estado guardado lo dice.

## 0.58.3 (12/12/2026)

Medidas del usuario con la v0.58.2 en su iPhone: Half-Life va mucho más fino y suena bien (GS de 8 a 19 ms por imagen con 900 a 2.100 dibujos, unos 8 microsegundos por dibujo frente a los 30 de antes; velocidad media del 94 %, con bajadas al 70 a 90 % en las escenas más cargadas). Kingdom Hearts sigue en negro tras elegir la dificultad: la consola va al 100 % sin pedir ningún dibujo.

- Código reescrito: en WebAssembly no hay protección de memoria, y la versión web de Play! no se enteraba cuando un juego escribía código nuevo encima del que ya había traducido (al cargar otra parte del juego, como al empezar la partida): seguía ejecutando la traducción vieja. En el historial de compatibilidad de Play!, Kingdom Hearts es jugable en escritorio y en el iPhone, donde sí hay protección. Ahora el parche la imita: las páginas con código traducido salen de una tabla de páginas solo para escrituras (`m_pageLookupWrite` en `CMIPS`), así que las escrituras del procesador en ellas van por el camino lento, que invalida el código de esa página (`PuchiCheckCodeWrite` en `MemoryUtils.cpp`, `CEeExecutor::SetMemoryProtected` y `PuchiRamWritten`); lo que escribe la memoria sin pasar por el procesador (lecturas del disco del IOP, SIF, DMA desde la memoria rápida y del IPU, tarjeta de memoria y lo que la GS devuelve) avisa con `PuchiEeRamWritten`. La escritura de 128 bits de la VU0 (SQC2) tenía un camino lento sin hacer en WebAssembly (paraba el núcleo): ahora son cuatro de 32 bits. Sin coste en las escrituras normales.
- Disco de prueba propio (`prueba-ps2-codigo.iso`): llama a una función, la reescribe con el procesador y por DMA desde la memoria rápida, y la vuelve a llamar; si Play! ejecuta la traducción vieja, el cuadrado del centro sale rojo. Con el núcleo anterior sale rojo; con este, verde, con uno y con dos hilos.
- Medidas nuevas al copiar: ocupación del procesador de la consola (EE) y del IOP, ms de microprogramas de la VU1 (la geometría) por fotograma, con dos hilos los ms que el procesador pasa dando trabajo a la GS o esperándola, páginas de código invalidadas y dónde está cada procesador en cada segundo (para ver si un juego se queda en un bucle).
- Pruebas de navegador: el disco de código reescrito con uno y con dos hilos.

## 0.58.2 (12/12/2026)

Medidas del usuario con la v0.58.1: con «Vértices en un búfer grande» no se veía nada y Half-Life bajaba al 3 a 8 %; con «Medir el tiempo de cada llamada a WebGL», de los 35 a 95 ms de GS por imagen, solo 1,7 eran de WebGL. El coste estaba en el código de dibujo de Play!, antes de llamar a WebGL.

- Perfil del hilo de Play! en el navegador de pruebas (protocolo de depuración de Chromium sobre el Worker, núcleo con nombres de funciones) con un disco de texturas propio: la mitad del tiempo se iba en `CGSHandler::LogWrite`, que con `LOGGING_ENABLED` (activado en la v0.57.1 para tener los avisos) convertía en texto cada escritura en un registro de la GS aunque luego no se guardara. Sin él, la GS pasa de 59 a 8 ms por imagen con el disco de carga. El registro completo vuelve a estar apagado; los avisos (`CLog::Warn`) se siguen escribiendo, una vez cada uno, con una versión propia en el parche (`PuchiLogWarn`).
- Excepciones nativas de WebAssembly (`-fwasm-exceptions` en lugar de `-fexceptions`, en el parche de `Header.cmake` y del CMake de CodeGen): sin las funciones `invoke_*`, que pasaban por JavaScript en cada llamada que podía lanzar una excepción. Safari las admite desde la versión 15.2.
- SIMD y optimización entre ficheros (`-msimd128 -flto`), como los otros núcleos. 2,0 MB y 2,1 MB.
- Fuera el interruptor «Vértices en un búfer grande» (en el iPhone no se veía nada y era mucho más lento); el código sigue en el parche, apagado.
- Disco de texturas propio (`prueba-ps2-texturas.iso`): 1.000 lotes de tiras de triángulos con textura de 8 bits y paleta por imagen, cada uno con otra textura. Las listas largas de la GIF van en varias cabeceras (como mucho 32.767 escrituras cada una). Con él, el perfil señala `SyncCLUT` (cargar la paleta en cada cambio de textura) como lo siguiente que más pesa en el código de dibujo de Play!.
- Pruebas de navegador: el disco de texturas con la medida del tiempo de WebGL.

## 0.58.1 (12/12/2026)

Medidas del usuario con la v0.58.0 en su iPhone. Half-Life con dos hilos y filtro: 7 s al 0 % al arrancar y cargas a un 10 o 20 % (con un hilo, 3 s y del 60 al 80 %); en la partida, la GS tarda lo mismo con y sin filtro, unos 30 microsegundos por dibujo (de 20 a 84 ms por imagen con 900 a 2.400 dibujos), aunque el filtro baja las llamadas a WebGL de unas 30 a unas 8 por dibujo; los dos hilos ganan poco porque la GS sola ya pasa de los 20 ms. Kingdom Hearts sigue en negro tras elegir la dificultad, con la consola en marcha.

- Lector de discos propio (`CDiscoPuchi` en `nucleos/ps2/main.cpp`, enganche `g_puchiCreateImageStream` en el parche): Play! abre `/puchi/<nombre>` y el lector pide los trozos al fichero del usuario con FileReaderSync, de 1 MB en 1 MB, en el hilo que lee. Con dos hilos, el del procesador lee él mismo; antes, cada lectura pasaba por el sistema de ficheros de Emscripten, que vive en el hilo del Worker, y esperaba su turno (la causa de las cargas lentas). Los ficheros llegan a los hilos de Emscripten por `nucleos/ps2/pre.js` antes de arrancar. Sin WORKERFS. La página deja elegir varios ficheros (CUE con sus BIN) y arranca el CUE o la imagen del disco.
- Avisos de Play! una sola vez por mensaje (algunos se repetían en cada imagen y cada escritura pasaba también por el otro hilo).
- `GameConfig.xml` de Play! (bucles de espera y parches por juego) dentro del núcleo, donde lo busca; antes, «Failed to open game config file».
- Vértices en un búfer grande (interruptor, apagado por defecto, `ps2_ajuste`): cada dibujo escribe sus vértices a continuación del anterior con bufferSubData y el búfer solo se vuelve a crear cuando se llena; antes, un bufferData por dibujo. En el navegador de pruebas no gana; hay que medirlo en el iPhone.
- Medir el tiempo de cada llamada a WebGL (interruptor, apagado por defecto): «Copiar medidas» dice cuántos ms por imagen se pasan dentro de WebGL y qué funciones cuestan más, para separar el coste de WebGL del de Play!. En el navegador de pruebas, con el disco de carga, de 16 ms de GS por imagen solo 2,6 son de WebGL.
- Pruebas de navegador: el disco de carga con los vértices en un búfer grande y la medida del tiempo de WebGL.

## 0.58.0 (12/12/2026)

PlayStation 2, optimizar el dibujo (decisión del usuario, antes de meter la PS2 en la app). Dos mejoras, cada una con su interruptor en la página de juego para compararlas en el iPhone.

- Dos hilos (`play2h`, `PUCHI_GS_EXTERNAL`): el procesador de la consola (EE, IOP, unidades vectoriales y sonido) va en un hilo de Emscripten con su propio reloj, y la GS se queda en el hilo del Worker, que es el dueño del contexto de WebGL. `ps2_bombear` ejecuta lo que la GS tiene pendiente (y las llamadas al sistema de ficheros que manda el otro hilo) y vuelve en cuanto hay una imagen nueva; el Worker cede con un mensaje para que el navegador la enseñe. Así no hace falta llevar el lienzo a otro hilo, que en un hilo que no cede nunca presentaría la imagen. Play! limita la GS a dos imágenes de retraso. En el parche: la cola de mensajes de Play! puede ser inmediata o no por instancia (antes, inmediata en todo el núcleo de un hilo), y la GS, con hilos, se atiende desde fuera (`CGSHandler::PumpCalls` y `WaitForCalls`). El sonido y el mando pasan entre hilos con un mutex y valores atómicos (`ps2_audio_copiar`). Necesita la página aislada: la página de juego registra el service worker de la prueba y se recarga una vez; sin aislamiento, un hilo.
- Filtro de llamadas a WebGL (`filtro-webgl.js`): el dibujo de Play! vuelve a poner en cada dibujo estados que ya estaban puestos. Medido con un disco de carga propio (1.500 dibujos por imagen con cambios de estado entre ellos): 21 llamadas por dibujo, unas 31.000 por imagen. El filtro se salta las de estado con los mismos valores (programa, VAO, framebuffer y sus adjuntos, búferes enlazados, recorte, ventana, máscaras, mezcla, unidad y parámetros de textura), no vuelve a subir los parámetros si los bytes no han cambiado y enlaza el búfer de parámetros solo cuando algo lo usa. Quedan unas 3 por dibujo (4.700 por imagen). Lo que borra un objeto deja de darse por sabido; el búfer de índices, al cambiar de VAO. En el navegador de pruebas no se gana velocidad (la tarjeta gráfica es software y lo que pesa es pintar); en el iPhone, cada llamada viaja al proceso de la tarjeta gráfica.
- Medidas: con dos hilos, arriba se ven los ms del procesador y los de la GS por separado; «Copiar medidas» dice el modo, si el filtro estaba puesto, las llamadas evitadas por imagen y las funciones de WebGL más llamadas.
- Disco de carga propio (`prueba-ps2-carga.iso`). En el disco de prueba, la profundidad pasa detrás de la imagen: con las dos en la misma dirección, Play! tomaba cada sprite por un borrado de la profundidad.
- Pruebas de navegador: la página de juego con dos hilos y filtro (ISO) y con un hilo sin filtro (CHD), y el disco de carga con el filtro: imagen correcta y menos de 8.000 llamadas por imagen.

## 0.57.1 (12/12/2026)

Primeras medidas del usuario con la fase 1 en su iPhone. Half-Life (europeo, 50 Hz): 100 % en menús (5 a 8 ms por fotograma) y del 75 al 103 % en la partida (13 a 25 ms de 20), con el tiempo creciendo con las llamadas de dibujo (de 550 a 1.900 por imagen); 172 cortes de sonido por los bajones. Kingdom Hearts: al 100 % con 4 a 7 ms, tirones al traducir hasta 3.000 bloques por segundo, y se queda en negro al empezar la partida tras elegir la dificultad (la consola sigue en marcha, pero el juego deja de dibujar). El usuario eligió optimizar el dibujo antes de meter la PS2 en la app.

- Medida del dibujo: el parche cuenta el tiempo de la GS (`g_puchiMsGs` en `CGSHandler::SendGSCall`, que en un solo hilo ejecuta el trabajo al momento) y el núcleo lo da con `ps2_ms_gs`; el hilo cuenta las llamadas a WebGL (envuelve las funciones de `WebGL2RenderingContext`). Arriba se ven los ms por fotograma con los de la GS, los dibujos y las llamadas a WebGL por imagen; la columna «img juego», que contaba los refrescos de la consola y no las imágenes del juego, se quita.
- Avisos de Play! (`LOGGING_ENABLED`, solo en el núcleo de juego): Play! escribe en ficheros del módulo lo que no sabe tratar (llamadas al sistema, módulos del IOP, registros de la GS) y «Copiar medidas» lleva las últimas líneas de cada fichero, para buscar por qué Kingdom Hearts se queda en negro.
- Sonido: cola de unos 120 ms (antes 80) y como mucho 300 (antes 250).
- Pruebas: la de la página de juego comprueba las medidas nuevas y los avisos de Play!.

## 0.57.0 (12/12/2026)

PlayStation 2 con Play! (camino A), pedida por el usuario («vamos a por la opción A, a tope») tras los resultados de la prueba en su iPhone (EE al 300 % en código sencillo y al 50 % con 3.000 bloques). Decisiones del usuario: primero un juego real en una página de prueba, discos en ISO y CHD, dos palancas siempre y Half-Life como juego de referencia. Fase 1 de tres (juego real, consola en la app y optimización).

- Núcleo `nucleos/ps2` (`play2.js` y `play2.wasm`, 2 MB): Play! completo en un solo hilo, con la GS en WebGL 2 (`GSH_OpenGLJs`) sobre el OffscreenCanvas que la página pasa al hilo (`specialHTMLTargets['!lienzo']`), un manejador de mando propio (máscara de botones y cuatro ejes, `CPH_Puchi`) y uno de sonido que guarda lo que manda el SPU2 para recogerlo después de cada fotograma (`CSH_Puchi`). Funciones `ps2_iniciar`, `ps2_arrancar`, `ps2_fotograma`, `ps2_mando`, `ps2_audio*`, `ps2_hz`, `ps2_imagenes`, `ps2_dibujos`, `ps2_tamano` y `ps2_error`.
- Parche de un solo hilo (`nucleos/play_un_hilo.patch`): con `PLAY_SINGLE_THREAD`, el disco se lee como un fichero normal por su ruta (en la versión web de Play! se leía desde JavaScript esperando en otro hilo). Así se monta con WORKERFS y se lee a trozos desde Archivos, sin copiarlo, también si pasa de 4 GB. `nucleos/compilar_ps2_prueba.sh` compila los dos núcleos de prueba.
- Página `public/pruebas/ps2/juego.html` (enlazada desde la prueba de PlayStation 2): elegir el disco (ISO, CHD, CSO o CUE con BIN), imagen a 4:3, mando táctil con L1, L2, R1, R2, cruceta, los cuatro botones, Select, Start y dos palancas (toque corto para L3 y R3), mando Bluetooth y teclado, sonido por un AudioWorklet con cola de unos 80 ms, pausa al pasar a segundo plano y, arriba, la velocidad, los ms por fotograma, las imágenes que dibuja el juego y la resolución. El hilo de Play! (`juego.worker.js`) lleva su reloj y cuenta los bloques de código que traduce. «Copiar medidas» deja cada segundo y las últimas líneas de Play! para el chat (sin el nombre del juego).
- Disco de prueba propio (`scripts/roms_prueba.py`, `prueba-ps2.iso` y `.chd`): un programa del EE ensamblado en el propio script (un ensamblador mínimo de MIPS) que pone el modo de vídeo y los registros de la GS y, en cada vblank, manda por DMA a la GIF un paquete que pinta el fondo, de un color que cambia, y un cuadrado verde. En el navegador de pruebas va al 100 % con 0,6 ms por fotograma, 640 x 448 y 44.100 muestras de sonido por segundo.
- Prueba de navegador: arranca el disco en ISO y en CHD, el centro de la imagen es verde, 60 imágenes por segundo, el mando táctil y las medidas copiadas con sonido.

## 0.56.1 (12/12/2026)

El usuario cree que con el filtro «Retro» el juego pierde imágenes por segundo. En su registro (Neo Geo, juego abierto con «Consola», que en Neo Geo son líneas de tele), las dos medidas dan 59,4 a 59,8 imágenes por segundo, con la pantalla a 60 refrescos y el sonido sin cortes; en la primera, el juego solo cambió la imagen 37 veces por segundo (`distintasSeg`), que es la animación del propio juego en esa escena. El registro no decía si el «Retro» se puso después, porque el filtro solo se anotaba al abrir el juego.

- «Filtro cambiado» en el registro (`Juego.tsx`) al cambiar el filtro o su intensidad con el juego abierto, con el elegido, el que se pinta y la intensidad. Las medidas de «Rendimiento» que vienen después son ya con el filtro nuevo.
- Prueba de navegador: el cambio a «Retro» fuerte queda en el registro.
- Pruebas: 284 unitarias y 108 de navegador.

## 0.56.0 (12/12/2026)

Prueba de PlayStation 2 en el iPhone, pedida por el usuario para entender los dos caminos: A, un emulador dentro de la app (Play!), y B, un juego portado con ps2-web-recomp (el usuario aún no tiene ninguno portado). Una página aparte, sin juegos ni BIOS, que no forma parte de la app.

- Página `public/pruebas/ps2/` (HTML, CSS y JavaScript sin compilar, fuera de React), con acceso desde Ajustes, Acerca de («Prueba de PlayStation 2») y «‹ Volver a la app». El service worker de la app no la guarda ni la sirve (`globIgnores` y `navigateFallbackDenylist` con `/pruebas/`).
- Camino A: Play! en un solo hilo y sin GS (`nucleos/ps2_prueba`, `nucleos/compilar_ps2_prueba.sh`, 2 MB, unos 590 KB comprimido), en un hilo aparte como el motor de la app, uno nuevo por programa. Cinco programas de prueba propios (bucle corto, mezcla, sin llamadas, 500 y 3.000 bloques) embebidos en el .wasm. Por cada uno: porcentaje de la velocidad del EE de la consola, millones de instrucciones por segundo, ms por fotograma y el peor, bloques traducidos, primer fotograma (el tirón de traducir) y lo que tarda el navegador en compilar e instanciar cada bloque. En el navegador de pruebas: 320 % en el bucle corto, 93 a 110 % en código sencillo, 6 % con 3.000 bloques y unos 0,5 ms por cada bloque nuevo (como en la prueba de viabilidad).
- Camino B: lo que comprueba ps2-web-recomp antes de arrancar (las mismas validaciones de `missingFeatures`): aislamiento con COOP y COEP, JSPI (con una prueba real que suspende y sigue), excepciones con `try_table`, llamadas de cola y SIMD; además, hilos con memoria compartida (un hilo que suma en un SharedArrayBuffer y memoria de WebAssembly compartida) y WebGPU con un sombreador de cálculo con atómicos y sus límites. Como GitHub Pages no manda las cabeceras COOP y COEP, la página registra su propio service worker (`sw.js`, solo para su carpeta y sin caché) que las añade, y se recarga una vez: así se ve si Safari aísla la página con ellas, que es lo que necesitaría un juego portado sin servidor.
- Pruebas largas opcionales: compilar un módulo de WebAssembly de unos 20 MB (como cada módulo de código de un juego portado), escribir 1 GB o 4,5 GB en el almacenamiento de la web (OPFS, como la imagen del disco, y se borra), el espacio disponible y pedir almacenamiento persistente.
- «Copiar resultados» deja un texto con todo para pegarlo en el chat.
- Licencias de Play! y de las bibliotecas que lleva dentro en `LICENCIAS.txt`, enlazadas desde la página.
- Prueba de navegador: se abre desde Acerca de, se aísla con su service worker, mide los cinco programas, compila el módulo grande, escribe y borra el fichero y copia los resultados.
- Pruebas: 284 unitarias y 108 de navegador.

## 0.55.0 (12/12/2026)

Filtros de pantalla, pedido por el usuario («que haya más opciones y se note más el de tele retro»), a partir de su captura de la Saturn con un juego de baloncesto: la imagen salía rayada y con ruido arriba. Decisiones del usuario: añadir la «Tele retro» y tres intensidades.

- Causa de las rayas de la captura: con «Consola», todas las consolas menos la Super Nintendo recibían la rejilla de las portátiles, también Saturn, PlayStation, Mega Drive, N64 y Neo Geo. Ese juego usa 640 de ancho, y cada píxel ocupaba menos de un punto de pantalla: la rejilla salía como rayas y muaré. Ahora `filtroPintado` (`src/lib/filtro.ts`) da la rejilla a las portátiles (Game Boy, Color, Advance, Game Gear y DS) y las líneas a las de sobremesa. Si el píxel del juego mide menos de 1,2 puntos (`MIN_PIXEL`), la rejilla pasa a líneas, y si las filas tampoco llegan, se quita.
- Filtro nuevo «Retro» (`filtro: 'retro'`): una línea oscura de bordes suaves por fila del juego, los puntos de color de la pantalla (franjas roja, verde y azul de 1 punto multiplicadas sobre la imagen, con tamaño de pantalla y no de juego) y bordes y esquinas oscurecidos y redondeados (`.imagen.retro`). Diseño propio. Son capas fijas de CSS encima del lienzo, sin coste por imagen. Sin líneas cuando las filas son demasiado finas (`sin-lineas`).
- Intensidad por juego (`intensidadFiltro`, en `CLAVES_PANTALLA`): Suave (como eran la rejilla y las líneas antes), Media (por defecto) y Fuerte, con `data-intensidad` en la capa del filtro. En Pantalla solo aparece con un filtro puesto.
- «Juego abierto» lleva `filtro` e `intensidadFiltro`. Punto nuevo de la comprobación en el iPhone (`filtro-retro`).
- Pruebas: 284 unitarias (`filtro.test.ts`) y 107 de navegador (tele retro con intensidad fuerte, esquinas redondeadas, puntos de color multiplicados y sin tapar los toques).

## 0.54.1 (12/12/2026)

Primer registro del usuario con la Saturn (v0.54.0, su BIOS europea y tres juegos europeos): «el juego 2D iba bien, no a 60 pero bien»; un juego de baloncesto con muchos fallos gráficos y Resident Evil con alguno, pero bastante bien.

- En el registro, el núcleo va holgado en el iPhone (de 4 a 12 ms por fotograma; a 50 Hz hay 20) y el juego avanza a 50 fotogramas por segundo, pero el sonido se quedaba sin muestras cientos de veces cada 30 s (`cortesSonido` de 150 a 944, con la cola a 7 a 14 ms; en PlayStation, 0).
- Causa: Yabause decía 50 imágenes por segundo a los juegos europeos (`retro_get_system_av_info`, por la región del disco), pero emulaba siempre una consola de 60 Hz (`yinit.videoformattype` fijo en NTSC en su libretro.c): cada imagen era 1/60 de segundo de la consola, así que el juego iba un 17 % más lento, y daba 735 muestras de sonido por imagen en lugar de 882 (36.750 por segundo de las 44.100 que suenan).
- Arreglo en el parche (`nucleos/yabause.patch`): después de leer el disco, si su región es europea, la consola pasa a 50 Hz (`YabauseSetVideoFormat`: 313 líneas, reloj de los procesadores y 882 muestras por imagen) y se guarda en `yinit` para que reiniciar la mantenga. Al cargar un estado de una frecuencia que no es la de su región (los de juegos europeos guardados con la v0.54.0), se vuelve a la de la región. Comprobado con un estado guardado con el núcleo anterior.
- Disco de prueba europeo (`prueba-saturn-pal`, `saturn_bin(regiones='E')`) y prueba de navegador que carga el núcleo directamente: 50 Hz con 882 muestras por imagen al empezar y tras cargar un estado, y el japonés y americano a 60 con 735. Con el núcleo anterior falla.
- Los fallos gráficos son de la emulación de Yabause, no de la app.
- Pruebas: 280 unitarias y 106 de navegador.

## 0.54.0 (12/12/2026)

Saturn en pruebas, pedida por el usuario tras la prueba de viabilidad, con lo recomendado: BIOS del usuario opcional (con la emulada del núcleo si no la hay), discos en CHD o CUE con BIN como los de PlayStation, mando de seis botones como el de la Mega Drive y el cartucho de 4 MB para más adelante.

- Núcleo: Yabause de libretro (GPLv2, commit `8926b0c6`), compilado sin hilos (su receta de Emscripten los pide), con su intérprete de SH-2 y dibujo por software (`compilar_yabause` en `nucleos/compilar.sh`, sus funciones de ficheros de libretro-common aparte, como Genesis y FinalBurn Neo). 888 KB. Lee el disco por su ruta desde los ficheros que la app monta con WORKERFS, como la PlayStation.
- Parche propio (`nucleos/yabause.patch`): la RAM de respaldo interna (64 KB) como memoria de partida de libretro, sin fichero (el núcleo la leía y escribía en un .srm con el nombre del disco, igual para todos los juegos, «disco.srm»); cargar un estado no la toca (el estado la lleva dentro y la partida volvía a la de cuando se guardó); `FetchVram` y `FetchInvalid` con la firma de la tabla que las llama (en WebAssembly, ejecutar desde la VRAM de VDP1 o desde una dirección no válida paraba el núcleo), y sin `-pthread`.
- Opciones (`OPCIONES.yabause`): sin saltos de imágenes y sin cartucho de ampliación. Con la BIOS del usuario en `/sistema` (`saturn_bios.bin`) la usa; si no, la emulada, con la que Yabause avisa de muchos fallos y no se puede cambiar de disco. Comprobado aquí con una BIOS real del usuario, que no va al repositorio: arranca y, con el disco de prueba (sin el código de seguridad de los discos con licencia), va al reproductor de CD, como la consola.
- Discos (`src/lib/discos.ts`): la app reconoce los de Saturn por su primer sector, «SEGA SEGASATURN» en el IP, en bruto (2352 bytes) o en sectores de 2048 (`sistemaDelDisco`); los de PlayStation, como antes, por el descriptor de volumen. Un CHD, comprimido, no se puede leer sin descomprimirlo: va a la consola de la biblioteca desde la que se añade (Saturn) o a PlayStation (`agruparDiscos(ficheros, desde)`). `GrupoDisco.noPsx` pasa a `sistema` y `dudosos`: un disco que no parece de su consola se pregunta antes de copiarlo, con el nombre de la consola. Varios discos de un juego, juntos por el nombre, como en PlayStation; los discos añadidos otro día se juntan solo con un juego de su misma consola.
- BIOS (opcional): en Ajustes, BIOS (la fila se llama ahora «BIOS» y dice las consolas que la tienen), el .bin de 512 KB o un ZIP que lo lleve (`validarBiosSaturn`: 512 KB y el aviso de copyright de Sega en sus primeros 64 KB; la de PlayStation, que ocupa lo mismo, no vale). `guardarBiosSaturn`, `biosSaturn` en los ajustes. «Juego abierto» lleva `bios` (`propia` o `emulada`).
- Mando (`saturn` en `Mando`): los sitios del de seis botones de la Mega Drive, A, B y C abajo y X, Y y Z encima, que Yabause lee en B, A y R y en Y, X y L de libretro; L y R en los hombros (L2 y R2 de libretro) y Start, sin Select. Con un mando Bluetooth, L1 y R1 son Z y C, y los gatillos, L y R. Turbo en A, B, C, X, Y y Z (`ETIQUETAS_SATURN`); sin mando para juegos de rol por ahora. Imagen a 4:3, como la PlayStation. Sin rebobinado (estados de 4,5 MB) y con el reloj del hilo, sin ahorro automático, como la PlayStation.
- Tema propio «Pizarra» (gris pizarra, botones grafito), dibujo propio de la consola en el inicio, índice de carátulas (2.540, `Sega_-_Saturn` de libretro-thumbnails) y punto `saturn` en la comprobación en el iPhone. Sin trucos por ahora.
- Disco de prueba propio (`scripts/saturn_prueba.s`, SH-2, en `scripts/roms_prueba.py`): fondo azul (rojo si la partida tiene la marca), verde con A (y escribe la marca en el último byte de la RAM de respaldo), amarillo con Z y magenta con R, leyendo el mando con INTBACK; los dos SH-2, el 68000 y VDP1 dibujando polígonos y sprites con textura, sin tapar el centro. `prueba-saturn.bin`, `.cue` y `.chd`, y `prueba-saturn-carga` para la prueba de rendimiento, con el reparto de un juego típico: 9,6 ms por fotograma en el navegador de pruebas (el límite es 16,7). Sustituye a `scripts/saturn_prueba.py` de la prueba de viabilidad.
- Pruebas: 280 unitarias (Saturn por su primer sector, también en sectores de 2048, y el CHD por la biblioteca; BIOS de Saturn) y 105 de navegador (disco en BIN y CUE, los seis botones, L y R, partida, estados y CHD desde su biblioteca; BIOS en Ajustes con un ZIP).

## 0.53.1 (12/12/2026)

Primer juego real de Neo Geo del usuario: «ya funciona la Neo Geo, los botones son muy pequeños».

- A, B, C y D más grandes. Medían un 26 % del grupo, unos 44 puntos. En vertical con las dos manos, el grupo es un 25 % más ancho que alto y cada botón mide un 35 % del alto (unos 59 puntos), en un arco más abierto; A va en la parte de abajo del grupo, donde la cruceta no tiene brazo. En horizontal, con una mano y con el mando que tapa la pantalla, el grupo sigue siendo cuadrado y van en diagonal al 30 % (unos 48 puntos en horizontal).
- En su registro, la pantalla daba 30 refrescos por segundo (probable modo de bajo consumo) y el ahorro automático se puso solo: el juego fue a su velocidad (60 fotogramas por segundo) con unas 30 imágenes por segundo. El núcleo, a 0,8 ms por fotograma.
- Prueba de navegador: en vertical, cada botón de más de 55 puntos y sin pisarse entre ellos, medido con la disposición ya quieta. La prueba de «Ahorrar batería» pide ahora que el 75 % de las tandas vayan al pulso de la pantalla (antes, el 80 %): con el equipo de pruebas cargado, en paralelo, bajaba a veces del 80 %, también con la cuenta de refrescos de antes de la v0.52.2 (comprobado: 0,87 de media con las dos).

## 0.53.0 (12/12/2026)

Neo Geo, pedida por el usuario, con sus decisiones (12/12/2026): FinalBurn Neo solo con Neo Geo, juegos en ZIP de FinalBurn Neo o MAME con su nombre, BIOS del usuario, la consola de casa (AES) por defecto y A, B, C y D en arco.

- Núcleo: FinalBurn Neo (licencia no comercial, como Snes9x) compilado solo con sus piezas de Neo Geo (`SUBSET=neogeo`, `REGEN_HEADERS=1` para que la lista de juegos lleve solo los 709 de Neo Geo), con sus funciones de ficheros de libretro-common aparte, como Genesis Plus GX (`compilar_fbneo` en `nucleos/compilar.sh`). 6,6 MB. Con el juego de prueba, 0,6 ms por fotograma en el navegador de pruebas.
- Parche propio (`nucleos/fbneo_partida.patch`): la NVRAM de la recreativa (64 KB) y la tarjeta de memoria de la consola de casa (128 KB), seguidas en la memoria del núcleo, como memoria de partida de libretro (`NeoPartida`). El núcleo solo las escribía en ficheros al cerrar el juego; así la app las guarda en cuanto cambian, como en el resto de consolas.
- Opciones (`OPCIONES.fbneo`): BIOS de la consola de casa (`AES_EUR`), tarjeta de memoria por juego, sin la carpeta de romsets modificados y a 60 Hz (`fbneo-force-60hz`): a los 59,19 Hz de la Neo Geo, la diferencia con la pantalla pasa del 1,2 % y el juego iría por tiempo, con algún tirón; va un 1,4 % más rápido, que no se nota.
- Juegos: FinalBurn Neo reconoce el juego por el nombre del ZIP. La app reconoce un romset de Neo Geo por los nombres de dentro (programa, gráficos y sonido; `esRomsetNeoGeo`, sin descomprimir nada) y lo guarda entero. Con la lista de juegos de Neo Geo del núcleo (`src/lib/neogeoJuegos.json`, `scripts/indice_neogeo.py`, 703 juegos), el juego sale con su nombre completo («Metal Slug - Super Vehicle-001»); un ZIP con un nombre que no conoce no se añade y lo dice. Las versiones de otro juego (clones y hacks) necesitan también el ZIP del original: la app avisa al añadirlas y lo pasa al núcleo al abrirlas (`ficherosNeoGeo` en `src/lib/neogeo.ts`). El núcleo lee el ZIP por su ruta (`/juegos/<romset>.zip`, `romsetNeoGeo`) y se borra al cargar.
- BIOS (obligatoria): el neogeo.zip entero, en Ajustes, BIOS (ahora «BIOS de PlayStation y Neo Geo»), o con «+» en la biblioteca, que lo reconoce y lo guarda como BIOS (`esBiosNeoGeo`, `guardarBiosNeoGeo`, `biosNeoGeo` en los ajustes). Sin ella, el juego no se abre y lo dice.
- Mando: A, B, C y D en arco, subiendo hacia la derecha (`neogeo` en `Mando`), que el núcleo lee por su sitio (B, A, Y y X de libretro). Select pulsa también L3, el Select del mando de la consola de casa en FinalBurn Neo (`aNeoGeo`). Turbo en los cuatro; sin mando para juegos de rol. Tema propio «Recreativa» (negro con A, B, C y D rojo, amarillo, verde y azul) y dibujo propio de la consola en el inicio.
- Carátulas: las de FinalBurn Neo del archivo de libretro, solo las de Neo Geo (243, `public/caratulas/neogeo.json`).
- Sin trucos por ahora (el archivo de libretro no tiene los de FinalBurn Neo como los demás).
- Pruebas: BIOS y juego de prueba propios (código de 68000 ensamblado a mano en `scripts/roms_prueba.py`: fondo azul, verde con A y la marca en la tarjeta de memoria; rojo si ya está), con los nombres y tamaños de un romset de demostración que trae el núcleo, que se cargan desde su carpeta de romsets modificados (no mira el contenido). Unitarias: romsets, BIOS, nombre del romset y Select. Navegador: añadir con nombre bueno y malo, sin BIOS, BIOS desde la biblioteca y desde Ajustes, botones en arco, tarjeta de memoria guardada y estados. La prueba de rendimiento de los núcleos incluye la Neo Geo. Comprobación en el iPhone: punto `neogeo`.

## 0.52.3 (12/12/2026)

Segundo registro del usuario con Mega Drive, todavía con la v0.52.1 («creo que va con un poco de lag»): el mismo fallo de la medida del refresco, y además el juego a ratos a 64 a 71 fotogramas por segundo (`juegoSeg`) con la cola de sonido a 235 a 253 ms (`colaMs`): el sonido iba un cuarto de segundo detrás de la imagen. Lo acelera la cuenta de refrescos que corrige la v0.52.2 (cada par de 8 y 25 ms contaba tres). Durante varios minutos la página recibió solo 40 refrescos por segundo, con unas 30 imágenes por segundo; queda por ver con la v0.52.2 si iOS bajaba la pantalla porque la imagen cambiaba poco.

- Cola de sonido máxima de 160 ms en lugar de 280 (`MAXIMO_COLA_S`): si el juego va adelantado, lo que pase se descarta y el retraso del sonido nunca llega a notarse tanto. Deja margen para la cola más grande que se pide (unos 70 ms, algo más si las muestras llegan espaciadas).

## 0.52.2 (12/12/2026)

Petición del usuario, con su registro de Mega Drive con la v0.52.1: «mira la Mega Drive y ponme el mando de 6 botones opcional».

- Ritmo de la pantalla: en el registro, la página recibía 59 refrescos por segundo, pero la medida daba 84 Hz en horizontal y 63 en vertical. Con eso, el juego no iba al pulso de la pantalla (`pulsos` a 0 y todo en `sinPulso`), el hilo seguía con su reloj y se veían unas 45 imágenes por segundo de las 60 del juego (`imagenesSeg`, `mostradasSeg`), con algún corte de sonido. Causa: iOS entrega a veces los refrescos sobre la rejilla de 120 Hz aunque la pantalla vaya a 60, con pares de 8 y 25 ms; contados uno a uno, cada par salía como tres refrescos. Reproducido con intervalos simulados (de 62 a 77 Hz según cuántos pares haya). `estimarRefresco` usa la media de los intervalos cuando la medida no da una frecuencia habitual, y `contarRefrescos` cuenta los refrescos con lo que sobra del anterior (un par de 8 y 25 ms son dos), olvidándolo poco a poco para que una pantalla a 59,9 Hz medida como 60 no cuente uno de más. Lo usan el pulso de la pantalla y el ritmo sin hilo.
- Mega Drive, mando de seis botones por juego (Menú, Mando, «Mando de seis botones»; `seis` en el mando del juego): el núcleo pasa al mando de seis botones de Genesis Plus GX (`MANDO_SEIS`, `pf_mando`, al abrir y en marcha con `ponerSeisBotones`), y en la pantalla salen X, Y y Z en una fila encima de A, B y C (las dos subiendo hacia la derecha, como en el mando original) y Mode en el sitio de Select. El núcleo lee X, Y y Z en L, X y R de libretro, y Mode en Select (`ETIQUETAS_SEIS`). Sin la opción, el núcleo sigue eligiendo según el cartucho. Turbo también en X, Y y Z. Con un mando Bluetooth, X y Z van en L y R, e Y en el botón de arriba. Registro: «Mando de seis botones».
- Neo Geo: anotadas en `CLAUDE.md` las decisiones del usuario (FinalBurn Neo solo con Neo Geo, ZIP con el nombre del romset, BIOS del usuario, AES por defecto y botones en arco). Sin empezar.
- Pruebas: medida y cuenta de los refrescos con la rejilla de 120 Hz y el mando de seis botones (unitarias); el mando de seis botones en la pantalla, en el turbo, en el núcleo y al volver a abrir el juego (navegador).

## 0.52.1 (11/12/2026)

Informado por el usuario: en PlayStation, al apagar un truco no se desactivaba. La app hacía lo correcto (vacía la lista del núcleo y vuelve a mandar solo los activos); el fallo estaba en los núcleos.

- PlayStation (`nucleos/psx_trucos.patch`, núcleo recompilado): `retro_cheat_reset` borraba los trucos sin devolver lo que habían escrito los códigos de valor fijo (80 y 30), y el truco seguía haciendo efecto. Ahora los apaga y hace una pasada de `ApplyCheats`, que devuelve los valores que había antes de ponerlos (como al apagar uno en PCSX). Además, `ApplyCheats` vacía la caché de instrucciones del intérprete cuando un truco se pone o se quita: con la caché activada (por defecto en el núcleo), un truco que cambia el código del juego no se notaba o se seguía notando, según lo que hubiera en ella.
- Game Boy, Color y GBA (`nucleos/mgba_trucos.patch`, núcleo recompilado): `mCheatDeviceClear` liberaba los trucos sin deshacer los parches de la ROM (Game Genie y códigos de ROM de GBA) ni quitar el enganche de GBA de la CPU, que quedaba apuntando a memoria liberada. Ahora se apaga cada lista, se quita y se libera.
- Revisados Snes9x, FCEUmm y Genesis Plus GX: ya deshacen sus trucos al vaciar la lista. La DS sigue sin trucos (melonDS no los quita).
- Al apagar un truco de valor fijo, vuelve el valor de antes de ponerlo (por ejemplo, el dinero que había), como ya hacía Super Nintendo.
- Pruebas (navegador): el truco de PlayStation se pone, se quita y se vuelve a poner, también con otro a la vez; un Game Genie de Game Boy se deshace al apagarlo. Las dos fallan con los núcleos anteriores.

## 0.52.0 (11/12/2026)

Petición del usuario, que se ha comprado un GameSir Pocket Taco (le llega el domingo): un mando que se engancha abajo del iPhone en vertical y tapa más o menos la mitad de la pantalla. Decisiones del usuario: se activa con un interruptor (tiene también un mando normal), la imagen nunca bajo la Dynamic Island y un botón pequeño de menú en la esquina de la imagen.

- «Mando que tapa la pantalla» en Ajustes, Mando, y en el menú del juego, Mando (`MandoQueTapa`, `mandoFisico.tapa`). Con el iPhone en vertical y sin «Girar la pantalla», la pantalla del juego (`.juego.tapado`) va a todo lo ancho, sin marco, entre la zona segura de arriba y el borde del mando (`--limite-tapa`), y se ocultan los botones de la pantalla, L y R y la fila de guardar, cargar y menú, que tapa el mando. Manda sobre las disposiciones de cada consola y del modo una mano.
- Menú en la esquina de la imagen (`menu-esquina`), por encima de la capa de los botones; los atajos del mando siguen igual (Select y Start, Select y L, Select y R).
- «Ajustar la zona tapada»: con el mando puesto, se arrastra una línea hasta su borde de arriba; se guarda como fracción del alto de la pantalla en vertical (`limiteTapa`, `src/lib/tapa.ts`), por defecto la mitad, calculada sobre las fotos del mando. Los botones del ajuste van arriba, porque abajo los tapa el mando. Registro: «Mando que tapa la pantalla» y «Zona tapada por el mando ajustada».
- En un iPhone de 402 x 874 con la zona por defecto: GBA a 402 x 268, Super Nintendo y PlayStation a 402 x 301 y DS (dos pantallas) a unos 278 x 417 en la prueba (en el iPhone, algo menos por la isla).
- Pruebas: la zona tapada (unitarias) y el modo con la imagen, los botones ocultos, el menú de la esquina y el ajuste (navegador). Comprobación en el iPhone: `mando-tapa`.

## 0.51.9 (10/12/2026)

Los tres pendientes que dejó la revisión de la v0.51.8, pedidos por el usuario:

- Un juego de PlayStation con discos juntados (añadidos otro día o con «Juntar los discos») se queda con el identificador de su primer disco. Si se quitaba y se volvían a añadir todos sus discos a la vez, o se recuperaba la copia de partidas en otro iPhone, salía otro identificador (el de todos los discos) y su tarjeta y sus estados se quedaban sin juego. El hilo de los discos calcula ahora también el SHA-1 de cada disco (`porDisco` en `GrupoDisco` y en la orden de copia) y, si el de alguno tiene partida o estados sin juego, el juego nuevo se queda con ese identificador (`idDeAntes` en `biblioteca.ts`; «Disco con su partida de antes» en el registro).
- PBP con LibCrypt: el núcleo busca el .sbi como «disco.sbi» con un disco y «disco_N.sbi» con varios dentro del PBP (`opensbifile`). La app lo pone con ese nombre (`nombreSbiPbp`; en `destinoSbi`, el .sbi con el nombre del PBP o con su número de disco) y el aviso de LibCrypt mira el disco puesto del PBP (`Sesion.discos`).
- Al reabrir con otra imagen, el cierre guarda como punto donde se dejó el estado ya tomado (`estadoTomado` en `Sesion`) en lugar de pedirlo otra vez al núcleo: la reapertura serializaba dos veces (en N64, dos veces 16 MB) y ahora el punto guardado es exactamente el mismo con que se reabre.
- La ficha del juego al abrirlo se lee y se escribe en una transacción (`modificarJuego`).
- Pruebas: SHA-1 por disco y .sbi de PBP (unitarias); juego juntado que vuelve con su tarjeta (navegador).

## 0.51.8 (09/12/2026)

Petición del usuario: escalones intermedios de resolución en PlayStation, como en Nintendo 64, y una revisión a fondo de lo hecho en los últimos días (de la v0.50.0 a la v0.51.7), con su registro de la v0.51.6 y la v0.51.7.

Registro: con todos los efectos, la N64 va a 60 imágenes por segundo a x1,5 y a x1, de 21 a 30 a x2 (la página a 22 a 40 refrescos) y de 50 a 55 a x1,25 tras una hora de juego (el iPhone, probablemente caliente). En PlayStation (SLUS00662), a x1 llegan las 30 imágenes por segundo del juego con la pantalla a 60; a x2, unas 21, con el núcleo a unos 4 ms por fotograma. Las 50 cargas rápidas de estado, bien. El ahorro automático se encendía y apagaba en N64 y PlayStation (38 veces): ya estaba quitado en la v0.51.7.

- PlayStation x1,25, x1,5 y x1,75 (`FACTORES_PSX`, `reduccionPsx`). PCSX ReARMed solo dibuja a x1 o al doble, así que con estos el núcleo dibuja a x2 y el pintor del hilo reduce la imagen doble antes de mandarla (`ConfigMotor.reduccion`, `tamanoReducido`; filtro lineal en WebGL y suavizado en 2D; el pintor se elige midiendo con una imagen doble). En el iPhone, lo que frenaba x2 no era dibujar sino llevar a la pantalla una imagen de 640 x 480: la N64 a esa medida también se queda en 21 a 30 imágenes por segundo y a 480 x 360 llega a 60. Solo se reducen las imágenes de más de 256 líneas y 512 puntos de ancho; las de 480 líneas de verdad a 512 o 640 de ancho (pocos juegos) no se distinguen de las dobles sin tocar el núcleo y también se reducen. La medida, debajo de la opción y en el registro («Juego abierto», `resolucion`).
- Nintendo 64 x1,75 (560 x 420), entre x1,5 y x2.

Revisión en tres partes independientes (motor, sesión y sonido; discos, trucos y LibCrypt; pantalla de juego y ajustes). Corregido:

- Punto donde se dejó perdido tras un fallo (lo encontraron dos revisiones por separado). Si el núcleo fallaba al reabrir con el dibujo rápido, o en los primeros 5 minutos de una partida seguida, la marca de «cargando el punto donde se dejó» se quedaba puesta: la apertura siguiente se lo saltaba y el cierre lo pisaba con lo jugado desde la partida guardada. Ahora la marca solo queda si el fallo llega en los primeros 3 s después de seguir donde se dejó, nunca al reabrir con otra imagen, y con el dibujo rápido se quita (`olvidarCargaAuto`), porque el fallo es del dibujo.
- Mando Bluetooth (`AtajosMando`, con pruebas):
  - Select y L (guardar) y Select y R (cargar) se lanzan al soltar; si mientras se suma otro botón, la combinación es del juego y le llega entera. L1, R1 y Select es el botón ANALOG de PlayStation, que guardaba encima del guardado rápido sin «Deshacer».
  - Select solo no llega al juego los primeros 200 ms, por si empieza un atajo; suelto antes, el juego recibe un toque corto. Antes el juego recibía Select antes del atajo (en Pokémon, el objeto registrado).
  - Al seguir, solo se bloquean los botones que siguen pulsados, no todo el mando hasta soltarlo todo (con la cruceta mantenida, A y B no respondían).
  - La suelta de L3 con el menú abierto se perdía y la DS seguía oyendo soplar.
  - Un error al atender un botón ya no se toma por un fallo del núcleo.
- Menús con el mando: en una confirmación recién abierta, la primera pulsación solo marca, y marca «Cancelar» (la A siguiente a la de «Reiniciar» aceptaba sin haberlo visto); Start con una confirmación delante la cancela; la confirmación va siempre delante de las hojas.
- Reabrir con otra imagen:
  - Sin el estado del momento (sin memoria, o el motor no contesta en 8 s) o con el juego que parece parado, no se reabre y el cambio vale la próxima vez. Antes se volvía sin avisar al punto donde se dejó, que podía ser de otra partida.
  - Un segundo «Seguir» (doble toque en una ranura) ya no reanuda la sesión vieja bajo «Cargando…».
  - El avance rápido y «Correr» vuelven a x1 y sin correr: se veían puestos sin estarlo.
  - Con «Hora de dormir» o un error delante, la sesión nueva no arranca por detrás.
  - El tiempo sigue en la misma partida de Estadísticas (`continuar`, `tiempoSesion`).
  - La clave se calcula con la misma lectura de los ajustes que las opciones del núcleo, y por el factor: con «normal» o «alta» de antes, tocar la opción marcada reabría a la misma resolución.
- PlayStation, discos y .sbi:
  - Los .sbi elegidos junto con discos que ya estaban en la biblioteca se descartaban sin avisar (justo lo natural con los de Final Fantasy IX): ahora van a su disco.
  - «Juntar los discos» se dejaba fuera el .sbi de cada disco suelto.
  - Los estados guardados cuando el juego tenía un solo disco, y después juntado con otros, se cargan con ese disco (`discoDelEstado`); antes, con el que estuviera puesto.
  - Los discos sueltos se juntan también con el juego que ya tiene varios, y un disco nuevo va al juego con más discos: «Juego (Disc 1)» y «(Disc 2)» juntos y «Juego CD3» suelto quedaban en dos juegos con tarjetas distintas.
  - Número de disco: sin nombre de juego («CD1.cue») va solo; sin paréntesis, solo una cifra del 1 al 9 («Demo Disc 01» es un recopilatorio); el « 2» de Archivos se quita también detrás de «of N» y de otras etiquetas; el nombre del juego se toma del fichero y no del que guardó una versión anterior.
  - Aviso de LibCrypt: mira todos los discos del juego, no se repite al reabrir, no sale con un PBP (la app aún no sabe ponerle su .sbi) y dice «si se queda en negro o se cuelga», porque un CHD con el subcanal no lo necesita.
  - La ficha del juego se lee y se escribe en una sola transacción al añadir un .sbi, al buscar carátulas y al elegir una (`modificarJuego`): dos escrituras a la vez se pisaban.
  - Los motivos de un .sbi sin disco se dicen aparte: antes salía «no es un juego que se pueda abrir».
- Rendimiento: el inicio y la biblioteca leían enteros los estados guardados solo para saber si existen (16 MB cada uno en N64 y unos 4 MB en PlayStation), y «Juntar los discos» leía todos los de PlayStation en cada recarga. Ahora se cuentan sin leerlos (`hayEstado`, `contarEstados`, `hayPartida`).
- Temas: la B de Jungla con letra oscura (contraste de 2 a 7,4) y los botones de Blanca en gris medio (la cruceta y los hombros casi no se distinguían del fondo). El foco del mando ya no cambia la forma de los interruptores ni de los botones redondos.
- Comprobación en el iPhone: con otra lista, lo marcado antes no vale y se empieza de nuevo (`FIRMA_LISTA`; las notas se quedan). Punto nuevo `psx-intermedia` en lugar de `resolucion-al-momento`, que el registro ya confirma.
- Ahorro automático: la pantalla lenta se vuelve a medir al seguir; con lo de antes del menú saltaba en el primer refresco.
- En la DS con mando, tocar la pantalla táctil ya no vuelve a sacar los botones.
- Limpieza: comentarios desplazados, campos sin uso, el búfer de los estados en una función y el tipo de los ficheros del hilo de los discos importado.
- Quedan en la hoja de ruta: un juego juntado no recupera su identificador si se quita y se vuelven a añadir todos sus discos a la vez; el .sbi de un PBP con varios discos; la reapertura serializa el estado dos veces (en N64, dos veces 16 MB). Sin cambiar: `DE_NINTENDO` deja fuera la N64 a propósito (tiene su propia distribución) y la marca del punto donde se dejó se sigue quitando a los 3 s de juego.

## 0.51.7 (09/12/2026)

Registro del usuario con la v0.51.6, unos 45 minutos de un juego de N64 con todos los efectos: a x2, de 20 a 30 imágenes por segundo, la página a unos 25 refrescos y cortes de sonido; a x1,5 y a x1, 60 constantes y sin cortes. A x2, el ahorro automático se encendió a los 32 refrescos y se quedó 20 minutos (la página no volvía a 45), con el juego a 22 imágenes por segundo; sin él, a 28 o 30.

- Resolución de N64 por defecto x1,5 (antes, x2), elegida por el usuario. Lo guardado como general (x2 o «alta») pasa una vez a x1,5 (`migradoResolucion` en `cargar`); lo elegido en cada juego se respeta. `factorN64` sin dato da x1,5.
- Sin ahorro automático en N64 y PlayStation (`relojHilo`): con ellas, la pantalla baja por el trabajo de la tarjeta gráfica y no por el modo de bajo consumo.
- Pruebas unitarias de los ajustes guardados de antes (dibujo y resolución, una sola vez, lo de cada juego respetado).

## 0.51.6 (09/12/2026)

Registro del usuario con la v0.51.3: un juego de N64 hace fallar al núcleo al arrancar con el dibujo rápido («call_indirect to a signature that does not match» en `GraphicsDrawer::_prepareDrawTriangle`, dentro de `gln64ProcessDList`): sin la emulación del framebuffer, GLideN64 llama a una función de un objeto que no existe en ese modo. Con otro juego, pantalla negra; con otros, bien. El dibujo rápido no es seguro para todos los juegos.

- «Con todos los efectos» vuelve a ser el dibujo por defecto. Los ajustes se guardan enteros, así que lo guardado con la v0.51.1 a v0.51.5 se pasa una vez a «completo» (`migradoDibujo` en `cargar`); lo elegido para un juego se respeta. «Rápido (en pruebas)» sigue en Menú, Pantalla.
- Si el núcleo falla con el dibujo rápido, ese juego pasa a todos los efectos y el aviso lo dice (`alFallar` en `Juego`). Siguen el cambio sin imagen a los 3 s y al salir en negro.
- Corregida la prueba de la comprobación en el iPhone, que contaba 20 puntos (la v0.51.5 añadió el de LibCrypt; por eso su publicación falló).
- Pruebas: los ajustes con el rápido de antes abren con todos los efectos; las del dibujo rápido lo eligen a mano. Comprobación en el iPhone: `n64-efectos`.

## 0.51.5 (09/12/2026)

Registro del usuario: un juego de PlayStation no arranca (`imagenesSeg` 0, 10 ms por fotograma). El código del disco es SLES02969, Final Fantasy IX en español, que lleva la protección LibCrypt de algunos discos europeos: sin los datos de la protección (un fichero .sbi, de unos KB, junto al disco) no arranca o se cuelga. PCSX ReARMed lo detecta (`check_unsatisfied_libcrypt`) y sabe leer el .sbi que esté junto al fichero que abre, con su mismo nombre, en CUE, CHD o BIN; la app no lo aceptaba.

- Los .sbi se eligen con «+» como los discos. Con su disco a la vez, van con él (`DiscoSuelto.sbi`, por el nombre sin extensión) y se guardan como el fichero que abre el núcleo con .sbi («disco.sbi», «disco2.sbi», «disco-n2.sbi»). Solos, van al disco con su número del juego de ese nombre, o al juego de un disco con ese nombre (`destinoSbi`, `anadirSbi`); si no hay ninguno, se dice. No forman parte del SHA-1: el juego conserva su identificador, su tarjeta y sus estados. El hilo de los discos escribe datos además de textos (`FicheroEscrito`).
- Aviso al abrir un disco con LibCrypt sin su .sbi (`src/lib/libcrypt.ts`, la lista de PCSX ReARMed; «Disco con LibCrypt sin su .sbi» en el registro).
- Pruebas: .sbi con su disco y sin cambiar el SHA-1, con varios discos, elegido solo, sin disco de ese nombre, y el juego abre con él; la lista de LibCrypt. Comprobación en el iPhone: `psx-libcrypt`.

## 0.51.4 (09/12/2026)

Registro del usuario con la v0.51.3: probó varios juegos de N64 abriéndolos y cerrándolos a los 6 u 8 s. Con el dibujo rápido, uno va a 37 imágenes por segundo y otro sigue en negro (`imagenesSeg` 0), pero el cambio automático no saltaba porque el juego se cerraba antes de los 6 s. Además, la vez siguiente la app se saltó el punto donde se dejó («La última vez no se pudo seguir donde se dejó»): la marca de «cargando el punto donde se dejó» se quitaba al llegar 120 imágenes y, sin imágenes, se quedaba puesta si el cierre no llegaba a quitarla.

- El cambio automático a «Con todos los efectos» salta a los 3 s de juego sin imágenes (antes, 6), y si se sale del juego en negro con más de 1,5 s de juego, ese juego también pasa a todos los efectos para la próxima vez (`sinImagenRapido`, `pasarATodosLosEfectos` en `Juego`).
- La marca del punto donde se dejó se quita también a los 3 s de juego, aunque no lleguen imágenes (`contarTiempo` en `Sesion`).
- En el mismo registro, con todos los efectos a x2 la página baja a unos 24 refrescos y el juego enseña de 20 a 32 imágenes por segundo, con cortes de sonido; a x1, 46. Recomendado x1 en los juegos que necesitan todos los efectos.
- Prueba: salir en negro antes del cambio y volver a entrar, que abre con todos los efectos.

## 0.51.3 (09/12/2026)

Registro del usuario con la v0.51.2: con dos juegos de N64, el dibujo rápido va bien en uno (30 imágenes por segundo tras cargar un estado, frente a unas 15 antes) y en el otro no entrega ninguna imagen, ni siquiera arrancando desde el principio (`imagenesSeg` 0 y 0,6 ms por fotograma): la pantalla parpadea y parece que no carga. Los estados no los borró la app: «Partida borrada» es «Borrar partida y estados» de la biblioteca (1 estado), con su «Deshacer» y la copia diaria de las partidas.

- Dibujo rápido sin imagen: si con «Rápido» no llegan más de 2 imágenes en 6 s de juego, ese juego pasa a «Con todos los efectos» (`dibujoN64` del juego), se avisa y se reabre en el mismo punto (`imagenesVistas` en `Sesion`, `reabrirEnElMismoPunto` en `Juego`). «Dibujo rápido sin imagen» en el registro.
- Temas de Nintendo 64 (Mando gris, Humo, Jungla, Fuego y Hielo, `tema64`) y de PlayStation (Gris original, Medianoche, Blanca, Azul de pruebas y Esmeralda, `temaPsx`, con los símbolos en trazo y sin los colores de la consola), pedidos por el usuario. Diseños propios. `Tema.consolas` y `temasPara`: en el selector, los de la consola van primero.
- Ahorro automático solo si la pantalla lenta dura 3 s seguidos (y 1 s para quitarlo): al reabrir PlayStation a x2 se encendía y apagaba seis veces en ocho segundos (`cambioLentaDesde`).
- Pruebas: el paso solo a todos los efectos con la ROM de prueba (pinta con el procesador), los temas por consola y la prueba de la paleta con nombre exacto. Comprobación en el iPhone: `n64-sin-imagen`.

## 0.51.2 (09/12/2026)

El usuario no notaba el cambio al subir la resolución. Comprobado con la ROM de prueba: la resolución sube de verdad (a x1 los bordes del triángulo del RDP salen en escalera y a x3, lisos, con los dos modos de dibujo), pero el núcleo solo la lee al abrir el juego, y cambiarla dentro del juego no hacía nada hasta salir y volver a entrar.

- Al cerrar el menú, si ha cambiado la resolución de N64 o de PlayStation o el dibujo de N64 (`claveImagen` en `src/lib/mandoJuego.ts`), el juego se vuelve a abrir solo con la opción nueva y sigue en el mismo punto: se toma el estado del momento sin guardarlo (`Sesion.estadoActual`, vale aunque el juego parezca parado) y se abre con él (`estadoInicial` en `OpcionesSesion`). Si no se pudo tomar o no carga, sigue desde el punto donde se dejó, que guarda el cierre. «Juego reabierto con otra imagen» en el registro y `reabierto` en «Juego abierto».
- Los textos de las opciones lo explican y el punto de la comprobación pasa a `resolucion-al-momento`.
- Pruebas: N64 de x1 a x3 sin perder el punto (la ROM sigue en verde tras pulsar A) y después a dibujo rápido, sin reabrir si no cambia nada; PlayStation de x1 a x2.

## 0.51.1 (09/12/2026)

Registro del usuario con un juego real de Nintendo 64 (v0.50.2, resolución x2): el núcleo va sobrado (unos 3 ms por fotograma), pero cada tanda tardaba de 11 a 13 ms, el juego enseñaba unas 15 imágenes por segundo, la página se quedaba a unos 20 refrescos (con medidas de 15 a 181 Hz), el ahorro automático se encendía y apagaba y el sonido se cortaba de 18 a 52 veces cada 30 s. El cuello de botella es la tarjeta gráfica: en el Safari del iPhone cada orden de WebGL pasa al proceso de la GPU, y la emulación del framebuffer de GLideN64 dibuja cada fotograma en una imagen intermedia y la copia.

- Dibujo de Nintendo 64 por juego (`dibujoN64` en `CLAVES_PANTALLA`, `opcionesDibujoN64` en `src/lib/resolucion.ts`): «Rápido», por defecto, sin la emulación del framebuffer (`mupen64plus-EnableFBEmulation` a False), o «Con todos los efectos», como hasta ahora (no se manda la opción). Medido con la ROM de prueba dibujando con el RDP: 9,7 ms por fotograma frente a 14,6, la mitad de tiempo de pintar (6,2 frente a 13,6 ms) y 2 fotogramas perdidos frente a 46 cada 10 s. Lo que el juego pinta con el procesador no se ve en «Rápido» (algunas pantallas de inicio y vídeos) y se pierden efectos que leen la imagen (el fondo de un menú de pausa, fotos dentro del juego, alguna transición). Se aplica al volver a abrir el juego. «Juego abierto» lleva `dibujo`.
- Ahorro automático solo con la pantalla entre 27 y 32 refrescos (el modo de bajo consumo del iPhone): con la N64, la página bajaba a 15 o 22 por la tarjeta gráfica y lo encendía sin serlo.
- «Rendimiento» lleva `huecoMax`: el mayor hueco del hilo entre tandas, para ver si se queda esperando fuera de los fotogramas.
- Fila 34 de la hoja de ruta (estados de N64 que no cargan según la memoria del núcleo): tras cargar el estado, el juego sigue y el RDP dibuja; lo que se queda parado es la imagen que la ROM de prueba pinta con el procesador, con la emulación del framebuffer. Los juegos reales dibujan con el RDP. Por eso «Con todos los efectos» no manda la opción: con ella, la prueba de siempre falla.
- Pruebas: dibujo rápido por defecto, con un estado guardado y cargado antes de dibujar con el RDP, y «Con todos los efectos» en el menú; las pruebas de N64 que miran lo que pinta el procesador van con todos los efectos. Comprobación en el iPhone: punto `n64-rapido`.

## 0.51.0 (09/12/2026)

Trucos en PlayStation, pedidos por el usuario antes de la Neo Geo, con prioridad para los juegos de rol.

- PlayStation en `CARPETAS_TRUCOS` (carpeta «Sony - PlayStation» del archivo de libretro, 2736 ficheros). PCSX ReARMed entiende los códigos de GameShark, Game Buster y Action Replay (`80XXXXXX YYYY`, condicionales `D0`, etc.); el código de varias líneas va con «+» y el núcleo lo parte. Sin tope de largo.
- Versión exacta del disco: cada región guarda los datos en otro sitio, así que un truco de la versión americana no vale en la española. El puente guarda el código del disco que escribe el núcleo al cargar («CD-ROM ID: SCES00900», `pf_id_disco`; solo se ha vuelto a enlazar el núcleo de PlayStation), la partida lo pasa a la ficha del juego (`Juego.serie`, «Código del disco» en el registro) y el índice lleva, para los juegos con trucos, el código de cada disco con su juego y región (`series` en `public/trucos/psx.json`, 3304 discos, sacados de la base de datos de Redump de libretro-database; `npm run indice:trucos psx`).
- Búsqueda (`buscarPorSerie`, `trucosPorSerie`): con el código, el fichero de esa versión, del aparato preferido (GameShark y Game Buster antes que Xploder). Si no hay de la versión exacta (por ejemplo, Final Fantasy IX en español), se ofrecen los de otras regiones, la europea primero, con un aviso de que pueden no funcionar. Por el nombre, en PlayStation no se elige solo.
- Juegos de rol: en la lista, «Los más usados en juegos de rol» va primero (dinero, experiencia y nivel, vida y magia, objetos, sin combates; `esDeRol`, en inglés y en español). Vale también para las demás consolas.
- Prueba de navegador con el disco de prueba: el truco cambia la instrucción que elige el color de fondo y la pantalla pasa de azul a rojo.
- Comprobación en el iPhone: el punto de los trucos pasa a PlayStation (`trucos-psx`).

## 0.50.2 (09/12/2026)

El usuario nota el sonido de PlayStation con algo de retraso, por el altavoz del iPhone (no son unos auriculares Bluetooth).

- «Menos retraso» en Ajustes, Sonido, activado por defecto (`sonidoRapido`, `Altavoz.ponerMenosRetraso`): la cola de sonido que se busca baja de unos 70 a unos 40 ms. Se aplica al abrir el siguiente juego.
- `objetivoCola`: el margen sobre dos intervalos de llegada es lo que la base pasa de 40 ms (30 con la de 70, nada con la de 40). Antes, con la PlayStation a 50 Hz, la cola se quedaba en 70 ms aunque la base fuera menor.
- El tope de la cola del procesador queda fijo en 280 ms.
- Si salen más cortes (`cortesSonido` en «Rendimiento»), se desactiva en Ajustes.

## 0.50.1 (09/12/2026)

Captura del usuario: Koudelka y Parasite Eve salían en la biblioteca con cada disco como un juego aparte («KOUDELKA CD1», «PARASITE EVE CD2 2»).

- Número de disco en el nombre (`numeroDeDisco`): además de entre paréntesis o corchetes («(Disc 2)», «[CD2]»), ahora también suelto («Juego CD1», «Juego - Disc 2», «Juego_CD3», «Juego Disco 2 de 3») y con letra («Disc One»). El « 2» que añade Archivos a un fichero repetido, justo detrás del número de disco, no cuenta. Un número que no va detrás de «CD», «Disc», «Disco» o «Disk» sigue siendo parte del nombre («Parasite Eve 2» es otro juego).
- Discos que ya estaban como juegos aparte (`buscarDiscosSueltos`, `juntarDiscosSueltos` en `biblioteca.ts`): la biblioteca de PlayStation avisa y ofrece «Juntar los discos». Cada disco suelto se copia a la carpeta de su juego como si se añadiera otro día (el juego conserva su tarjeta de memoria y sus estados) y después se quita el suelto con su copia. Se queda el juego jugado o, si no hay, el del disco más bajo; un disco suelto que ya tiene partida o estados se deja aparte para no perder nada. «Discos sueltos juntados» en el registro.
- «Juego abierto» lleva `sonidoMs`: la cola de sonido de la app y lo que tarda la salida del iPhone (`baseLatency` y `outputLatency`), para ver de dónde sale el retraso del sonido que nota el usuario en PlayStation.
- Comprobación en el iPhone: el punto de varios discos pasa a «Juntar los discos» (`psx-juntar`).

## 0.50.0 (09/12/2026)

Peticiones del usuario: revisar todo lo pendiente para jugar con un mando Bluetooth y aplicarlo, y poder subir la resolución en Nintendo 64 y PlayStation.

**Resolución** (`src/lib/resolucion.ts`, Menú, Pantalla de cada juego o Ajustes, Pantalla):
- Nintendo 64: x1, x1,25, x1,5, x2 y x3 sobre los 320 x 240 de la consola (de 320 x 240 a 960 x 720). GLideN64 acepta cualquier medida (`mupen64plus-43screensize`, leída con `sscanf`) y el lienzo se crea a esa medida. Lo guardado como «alta» se lee como x2 y «normal», como x1 (`factorN64`). x2 sigue siendo la de por defecto.
- PlayStation: x1 o x2. El dibujo de PCSX ReARMed (psx_gpu) solo sabe dibujar al doble (`pcsx_rearmed_neon_enhancement_enable`) y solo en las escenas en 3D a la resolución normal. Va por software: cuesta en el procesador.
- Medido en el navegador de pruebas: PlayStation de 5,6 a 6,4 ms por fotograma con el disco de prueba. La N64 aquí dibuja por software y no sirve para saber cómo irá en el iPhone: x3 hay que probarlo allí.
- «Juego abierto» lleva `resolucion`.

**Mando Bluetooth** (puntos 1, 2, 3, 4, 6, 7 y 9 de la revisión):
- Atajos (`atajoDe` en `botones.ts`): Select con Start abre el menú del juego; con L, guardado rápido; con R, cargar rápido; con el gatillo derecho, avance rápido. El botón central también abre el menú si iOS lo deja pasar (iOS 26 suele quedárselo para su app Juegos). Mientras se mantiene el atajo, esos botones no llegan al juego. «Atajo del mando» en el registro.
- Menú con el mando (`useNavegarConMando` en `src/lib/navegarMando.ts`): con el menú abierto, la cruceta o la palanca recorre lo que se puede tocar de la hoja de arriba (marcado con `.foco-mando`), A lo pulsa, B la cierra como tocar el fondo y Start cierra el menú; a los lados, los controles segmentados cambian de opción y el volumen se mueve. «Menú con el mando» en el registro.
- Al seguir jugando, lo que siga pulsado (la A que cerró el menú) no llega al juego hasta soltarlo (`mandoBloqueado`).
- Botones de la pantalla ocultos al usar el mando (`.juego.con-mando`), con un aviso de los atajos la primera vez; vuelven al tocar la pantalla. La táctil de la DS y la fila de guardar, cargar y menú se quedan. Se puede desactivar.
- Ajustes, Mando, Mando Bluetooth (`MandoBluetooth.tsx`): A y B en las consolas de Nintendo por su sitio (como hasta ahora) o por su nombre (A el de abajo, como en Xbox; `porEtiqueta`); configurar los botones pulsándolos uno a uno, para los mandos que iOS no reconoce del todo (`tabla` en `ajustes.mandoFisico`, `LecturaMando`), con «Restablecer»; y «Pulsado ahora», para probar el mando.
- Palancas pulsadas, donde el juego no las usa: L3 sopla en la DS mientras se mantiene; R3 cambia la pantalla grande de la DS en «grande y pequeña» o pone y quita «Correr» en el mando para juegos de rol.
- «Mando conectado» (modelo, si iOS lo reconoce como estándar, botones y ejes) y «Mando desconectado» en el registro.
- Comprobación en el iPhone con tres puntos nuevos: resolución, mando Bluetooth y la parte de arriba de la imagen nítida (v0.49.1).
- Quedan en la hoja de ruta: moverse por toda la app con el mando (inicio y biblioteca) y la vibración.

## 0.49.1 (22/11/2026)

- En vertical, la imagen del juego empieza 20 puntos bajo la zona segura y no 8 (`--aire-pantalla` en `.juego`): iOS 26 difumina la franja de debajo de la hora en las apps de la pantalla de inicio y la parte de arriba de la imagen se veía borrosa (captura del usuario con GBA). La fila de herramientas y el tope de L y R bajan lo mismo. La DS en vertical no cambia: sus pantallas siguen pegadas a la zona segura para no perder alto.

## 0.49.0 (21/11/2026)

A partir del registro del usuario con Game Boy Advance: el núcleo va sobrado (menos de 1 ms por fotograma), pero el juego perdía de 16 a 61 fotogramas cada 30 s (57,6 a 59,3 por segundo en lugar de 59,7) y el sonido se cortaba, más con el modo de bajo consumo (pantalla a 30 Hz).

- Relevo entre el pulso de la pantalla y el reloj del hilo (`ritmoPropio.ts`): si el pulso no llegaba, el hilo esperaba 100 ms y miraba cada 50, así que pasaban entre 100 y 150 ms sin imagen ni sonido (la cola del sonido es de 70 ms) y al volver recuperaba como mucho 4 fotogramas; el resto se perdía. Ahora espera 2,5 intervalos de pulso (unos 42 ms a 60 Hz, `espera`), sigue con su reloj desde el último pulso y, cuando el pulso vuelve, descuenta lo que ya ha hecho el reloj (`hechosReloj`), para no hacerlo dos veces.
- Un salto de la página de 75 a 100 ms (cinco refrescos) se perdía entero sin contarse: la página no manda pulso tras un salto tan largo y el reloj aún no había tomado el relevo. Ahora lo cubre el reloj.
- Con un núcleo que va sobrado, se recuperan hasta 10 fotogramas seguidos, lo que quepa en 12 ms según lo que tarda cada uno (`maxSeguidos`); con N64, DS y PlayStation siguen siendo 4.
- Medida del refresco (`estimarRefresco`): con la pantalla a 60 Hz y los refrescos entregados con un retraso que crece y se recupera, la mediana daba 53 o 56 Hz y el juego dejaba de ir sincronizado con la pantalla (en el registro, 59 refrescos por segundo con «pantallaHz» 53 y 56). Ahora, tras la mediana, se divide el tiempo total entre los refrescos que caben en él.
- Sonido: la cola que se busca crece si las muestras llegan más espaciadas (`objetivoCola`: 70 ms a 60 Hz, unos 97 a 30 Hz). Si la cola se vacía, el procesador apaga el sonido en 64 muestras desde la última en lugar de caer a cero de golpe, que es el chasquido, y vuelve igual de suave.
- Registro: «Rendimiento» lleva `sinPulso` (refrescos de la página sin pulso), `viejos` (pulsos descartados por llegar tarde), `relevos` (veces que siguió el reloj), `cortesSonido` (veces que se vació la cola del sonido) y `colaMs` (cola media).
- Comprobación en el iPhone: el punto del sonido de GBA pasa a «Game Boy Advance: juega cinco minutos, uno de ellos con el modo de bajo consumo» (`gba-fluido`).

## 0.48.4 (19/11/2026)

- Vuelta atrás de la v0.48.3: con el alto de la ventana (`outerHeight`), la fila de abajo de la DS en vertical salía cortada (captura del usuario con Dragon Quest V), igual que en la v0.42.1. Cuando iOS 26 encoge la página a 812, los 62 puntos de abajo quedan fuera de ella: iOS los pinta con el color de fondo, pero la app no puede dibujar ni recibir toques ahí. El juego vuelve a medir la página (`innerHeight`). El hueco que se ve a veces abajo es de iOS y no se puede usar desde la web.

## 0.48.3 (18/11/2026)

A partir del registro del usuario con las medidas nuevas de la v0.48.1 (DS en vertical, girando): justo al girar a vertical todo mide 874; un segundo después iOS 26 encoge la página a 812 (`innerHeight`, `dvh`, lo fijado, `visualViewport`), pero la ventana sigue midiendo 874 (`outerHeight`) y el alto grande también. El hueco de 62 puntos de abajo es esa diferencia.

- En la app instalada, el juego usa el alto de la ventana (`outerHeight`) cuando es mayor que el de la página, sin pasar del de la pantalla (`altoUsado` en `zonaSegura.ts`). «Zona segura» lleva `usado`.
- Riesgo: en la v0.42.1, con el alto grande, la fila de abajo de la DS salía cortada. Si en ese caso la ventana también dice 874, se repetiría; el registro lo dirá.

## 0.48.2 (18/11/2026)

- DS en vertical con el tema «Ocho bits»: la franja oscura del tema iba fija al 62 % del alto y caía debajo de la pantalla táctil. Ahora va justo entre las pantallas y los botones, como una bisagra, y el tono de abajo empieza ahí (`--fondo-liso` y `--fondo-bisagra` del tema, `--alto-pantallas` en el CSS de la DS). Elegido por el usuario entre quitarla o moverla. Con el resto de temas no cambia nada.

## 0.48.1 (18/11/2026)

A partir de una captura y un registro del usuario con la DS en vertical: sobran 62 puntos abajo. Es la ventana corta de iOS 26 (`ventana` 812 con la pantalla de 874), que cambia al girar (874, 874 y otra vez 812 en tres giros seguidos). Con esa medida no se distingue si la franja de abajo es de la app (como en esta captura, del color del tema) o queda fuera de ella (como en la v0.42.1, con la fila de abajo cortada).

- «Zona segura» lleva más medidas del alto (`pequeno` con svh, `dinamico` con dvh, `fijo` con un elemento fijado arriba y abajo, `visual`, `exterior` y `cliente`) y se apunta también cuando solo cambia el alto. Con el registro de los dos casos se podrá elegir el alto bueno.

## 0.48.0 (18/11/2026)

Trucos, pedidos por el usuario (mejora 12), con búsqueda automática: primero en Game Boy, Game Boy Color, Game Boy Advance, NES, Super Nintendo, Mega Drive, Master System y Game Gear.

- «Trucos» en el menú del juego. La primera vez, la app busca el juego en el índice de ficheros de trucos del archivo público de libretro (libretro-database, licencia CC BY-SA 4.0; `public/trucos/<consola>.json`, `npm run indice:trucos`), como con las carátulas: si la coincidencia es segura descarga ese fichero al iPhone; si no, deja elegir entre los parecidos, buscar con otro nombre o quedarse solo con códigos propios. «Cambiar» vuelve a buscar.
- Cada truco se pone o se quita con su interruptor, al momento y con el juego en marcha; los puestos van arriba y el resto se filtra escribiendo (un fichero puede traer más de mil). Se recuerdan por juego y se vuelven a poner al abrirlo y al reiniciar. El menú dice cuántos hay puestos.
- «Escribir un código»: nombre opcional y código (Game Genie, Action Replay, GameShark, Pro Action Replay o en bruto); se añade puesto y se puede quitar con «Deshacer».
- La primera vez que se pone un truco, la app avisa de que algunos cuelgan el juego o estropean la partida y propone guardar un estado antes.
- Puente: `pf_trucos_vaciar` y `pf_truco`. La app vacía la lista y manda solo los activos (mGBA no mira si están puestos) y parte los códigos largos en Super Nintendo, NES y Sega, cuyos núcleos copian el código en un búfer fijo; en Game Boy no se parten (hay códigos que dependen del anterior). Todos los núcleos recompilados.
- Almacén de la app en la versión 5, con los trucos de cada juego aparte de su ficha (`trucos`). La copia de partidas no los lleva.
- Sin trucos por ahora en DS (melonDS aplica cada truco una sola vez y no deja quitarlo), N64 ni PlayStation.
- Ajustes, Acerca de: el archivo de trucos, con su licencia.

210 pruebas unitarias y 84 de navegador (nuevas: lectura de los ficheros de trucos, códigos largos partidos o rechazados, elección del fichero y cambio de fichero; en el navegador, el truco que pone la pantalla roja en Super Nintendo al momento y al volver a abrir, un código propio en NES).

## 0.47.0 (18/11/2026)

Las tres mejoras de PlayStation que propuso la revisión de la v0.43.2, pedidas por el usuario. El resto de propuestas queda en la hoja de ruta.

- Aviso al añadir un disco que no parece de PlayStation: se mira el descriptor de volumen del disco (sector 16), que en PlayStation dice «PLAYSTATION»; si dice otra cosa o el disco empieza con una pista de música (como los de PC Engine), se pregunta antes de copiarlo («Añadir igualmente» o «Cancelar»). El CHD va comprimido y no se comprueba.
- Aviso de los discos que faltan, por los números («Disc 1» y «Disc 3») y por el total del nombre («Disc 1 of 3»): «a «Juego» le faltan los discos 2 y 3: añádelos cuando quieras y se juntan», con «Vale» y 12 segundos.
- Discos de un juego añadidos en días distintos: un disco con número cuyo juego ya está (mismo nombre sin el número) se le añade en su carpeta en lugar de ser otro juego. Conserva el identificador, así que la tarjeta de memoria y los estados siguen siendo suyos; los ficheros nuevos se llaman «disco-n2.cue» y similares para no chocar, la lista .m3u se escribe en orden y el disco que estaba puesto sigue puesto. Si la copia falla, se quita solo lo nuevo y se devuelve la lista anterior. Los juegos guardados antes también se juntan (orden y números deducidos de los nombres). El PBP no se junta.
- Cada estado guarda el disco que estaba puesto: al cargarlo se pone ese disco (y «Deshacer» devuelve el de antes), y la lista de ranuras dice «disco N». Va también en la copia de partidas (campo opcional; las copias anteriores se siguen leyendo).
- El disco con el que se arranca sale de la lista guardada (`Disco.lista`), no del nombre «discoN».
- Comprobación en el iPhone: punto nuevo para un juego de varios discos.

203 pruebas unitarias y 82 de navegador (nuevas: disco de otra consola, discos que faltan, juntar con nombres sin chocar y el disco puesto; en el navegador, juntar dos días con el aviso, el estado con su disco y el disco de otra consola).

## 0.46.1 (18/11/2026)

- Al entrar en un juego se quita el aviso que hubiera de la biblioteca. Su «Deshacer» (de importar una partida o de quitar un juego) no vale con el juego en marcha: devolvería la partida anterior al almacén y el juego la pisaría al guardar.
- Pruebas con WebKit: si una prueba falla, GitHub enseña la consola, los errores y las caídas de la página y de los hilos, el registro de la app y cómo estaba la página (`eventos.txt`, `registro.txt`); el flujo se puede lanzar a mano con una sola prueba y repetirla (`prueba`, `repetir`).
- Fallo pendiente, solo visto en el WebKit de Linux de GitHub: desde la v0.43.2, al abrir un juego enseguida después de importar su partida (.sav), la página deja de responder y se cae a los 15 o 20 segundos, en la mayoría de los intentos. Con otros pasos (sin importar, importar y recargar, esperar unos segundos) no pasa. No se ha encontrado la causa: no es el aviso con «Deshacer» ni su desenfoque. Pendiente de saber si pasa en el iPhone.

198 pruebas unitarias y 80 de navegador.

## 0.46.0 (18/11/2026)

El usuario nota el iPhone caliente con el avance rápido, que usa en ratos largos para subir de nivel en los juegos de rol (en su registro de la v0.45.0, unos 20 de 26 minutos). Eligió las tres propuestas de menos esfuerzo; quitar o limitar el x4 queda para después si sigue calentándose.

- Menos imágenes con avance rápido: mientras dura, se pintan 30 imágenes por segundo, como con «Ahorrar batería» (`aplicarLimite` en `Sesion` cuenta la velocidad). El juego sigue haciendo todos sus fotogramas; se ahorra el dibujo y el envío de las imágenes.
- Sin sonido con avance rápido: el motor lee el sonido del núcleo pero no lo copia (`sinSonido` en la petición de fotogramas) y no se manda al altavoz, en el hilo y en el principal. Al volver a la velocidad normal, el sonido vuelve.
- Avance rápido a la vista: una marca ámbar fija en la esquina de la imagen («x2» o «x4», sin animación y sin recoger toques) y el botón en ámbar mientras está activo.
- Comprobación en el iPhone: el punto del avance rápido dice cómo debe verse ahora y vuelve a «Sin probar».

198 pruebas unitarias y 80 de navegador (nuevas: sin sonido con avance rápido en el ritmo propio; la marca y el juego respondiendo a x2 en el navegador).

## 0.45.0 (18/11/2026)

A partir de la comprobación en el iPhone del usuario (la DS en vertical, «queda mucho espacio abajo de los botones y la pantalla ocupa mucho») y de la propuesta de la actualización que no se veía. El usuario eligió la opción A para la DS y dejó el resto a criterio.

- Nintendo DS en vertical (opción A): las dos pantallas, tan grandes como quepan por encima de los botones y centradas; L y R, la cruceta y los botones, debajo, sin tapar la pantalla táctil, y la fila de herramientas al final. En el iPhone 17, el 86 % del ancho con la ventana entera (874) y el 76 % con la corta (812). Los botones dejan de ser translúcidos (ya no van encima de la imagen); con una mano, igual que antes.
- Actualizar desde Ajustes, Acerca de: «Actualizar a la versión nueva» mientras haya una descargada sin aplicar (el aviso dura unos segundos y, si se pasaba, no había forma de aplicarla sin cerrar la app) y, si no, «Buscar actualización», que la busca en ese momento y dice si ya se tiene la última (`src/lib/actualizacion.ts`).
- Comprobación en el iPhone: el punto de la DS en vertical pasa a decir cómo debe verse ahora y vuelve a «Sin probar».

197 pruebas unitarias y 80 de navegador (la de DS comprueba las pantallas centradas y los botones debajo; nueva: buscar actualización).

## 0.44.1 (18/11/2026)

A partir de la primera comprobación en el iPhone del usuario (14 bien, 1 falla y 1 sin probar) y su registro.

- Falsa alarma de juego parado (v0.43.3): en la DS, con el juego en un menú, se dio por parado y no se guardó el punto donde se dejó («segundosSinCambio» 23, «toques» 6). La firma de la imagen tomaba 64 puntos repartidos y no veía un cursor o un texto que cambia en un rincón. Ahora toma uno de cada 5 puntos, seguidos en cada fila (cualquier cosa de 5 puntos de ancho cae en alguno), y hacen falta 15 segundos sin cambios y 10 botones pulsados (antes 8 y 6). No se perdió nada: el juego se abrió desde el punto anterior y al cerrarlo después se guardó bien.
- Pendiente de decidir con el usuario: la DS en vertical, que en su comprobación sale como fallo («queda mucho espacio abajo de los botones y la pantalla ocupa mucho»). Ya no se pisan los botones y la fila de abajo.
- Visto en el registro y sin cambios: la PlayStation con avance rápido va a unas 114 imágenes por segundo con parones (el iPhone no da para el doble con ese núcleo); a velocidad normal, bien.

197 pruebas unitarias y 79 de navegador.

## 0.44.0 (18/11/2026)

Mejora 20 del análisis (propuesta 7 de la revisión de la v0.43.2), marcada por el usuario: la pasada de validación en el iPhone.

- Ajustes, «Comprobación en el iPhone»: una lista de 16 puntos en cuatro grupos, unos 15 minutos, con lo que quedaba pendiente de confirmar de las últimas versiones (Super Nintendo al cargar, guardar, girar y con el avance rápido; fila de herramientas, DS en vertical, botones movidos y menú; PlayStation, Nintendo 64, DS al seguir y sonido de GBA; salir con «Guardando…», seguir donde se dejó, volver deslizando y cabeceras). Cada punto se marca como «Sin probar», «Bien» o «Falla», con notas opcionales; se recuerda aunque se cierre la app (`src/lib/comprobacion.ts`, en localStorage) y la lista de Ajustes enseña cuántos van.
- «Enviar resultados» manda la lista con el registro desde el primer punto marcado (`textoRegistro` con `desde`), por la hoja de compartir del iPhone o copiados. «Empezar de nuevo», con confirmación y «Deshacer».

197 pruebas unitarias y 79 de navegador (nuevas: la lista y su texto; marcar, recordar y enviar en el navegador).

## 0.43.3 (18/11/2026)

Las propuestas 1, 2 y 3 de la revisión de la v0.43.2, marcadas por el usuario.

- La imagen se pinta en el lienzo en 2D (`drawImage`), no con `bitmaprenderer` (propuesta 1). `bitmaprenderer` la enseñaba sin copiarla, pero es una vía poco usada en Safari y la principal sospecha de la imagen parada de la Super Nintendo, con el juego en marcha. Copiar una imagen de 256 x 224 cuesta muy poco. `puchiemulator-pantalla` = `bitmap` en localStorage vuelve a la de antes, para comparar.
- Si el juego parece parado, no se guarda el punto donde se dejó (propuesta 2): la imagen del núcleo no cambia desde hace 8 segundos (`MS_PARADO`) aunque se han pulsado botones al menos 6 veces (`TOQUES_PARADO`). Así una congelación no se guarda y se repite al volver a abrir; se queda el punto anterior y la partida del juego se guarda igual. El hilo marca en cada imagen si ha cambiado (`cambio` en el evento). Al salir, el aviso lo dice, y queda en el registro («Punto donde se dejó sin guardar»).
- Enviar el registro de la última partida (propuesta 3): en Ajustes, Registro, «Enviar la última partida», y en el menú del juego, «Enviar registro de esta partida», con la medida de ese momento. Desde el último «Juego abierto» hasta ahora, por la hoja de compartir del iPhone o, si no la hay, copiado (`entradasUltimaPartida`, `enviarTexto`).

195 pruebas unitarias y 78 de navegador (nueva: juego que parece parado, con el registro desde el menú).

## 0.43.2 (18/11/2026)

Revisión de la aplicación pedida por el usuario, con prioridad para las últimas versiones: el motor y las v0.43.0 y v0.43.1 (que nadie había revisado) y dos revisiones independientes de lo que nunca se había repasado, los discos de PlayStation y el almacenamiento (v0.37.0 a v0.39.0) y la pantalla de juego con el mando. Cada hallazgo, comprobado en el código antes de corregirlo.

Pantalla de juego:
- Al salir, la pantalla seguía tocable mientras se guardaba: un toque en «Seguir» en ese rato dejaba el bucle del juego cerrado en marcha, mandando pulsos al juego siguiente (doble velocidad) y sumando tiempo jugado. Ahora no se reanuda una partida que se está cerrando, sale «Guardando…» y, si el hilo no contesta en 8 segundos, se sale igual.
- La lista de ranuras guardaba los estados enteros mientras durase el juego (hasta 11 de 16 MB en Nintendo 64) cuando solo usa nombre, fecha y captura; y para saber si había guardado rápido se leía el estado entero. Ahora, `resumenEstados` y `hayEstado`.
- Un fallo al guardar o cargar un estado (sin sitio, hilo caído) no avisaba de nada: ahora sale el aviso y queda en el registro.
- Si la app pasaba a segundo plano mientras cargaba el juego, arrancaba sola sin que se viera: se queda en pausa.
- Nintendo DS: el lápiz y «Soplar» se sueltan al pasar a segundo plano.
- El temporizador de sueño, al cerrar el menú con una hoja de dentro abierta (temas, mando, discos), la dejaba marcada y el siguiente toque en Menú la abría a ella.
- Si el juego falla en marcha, el aviso dice «El juego se ha parado» (decía «No se ha podido abrir el juego»).
- Los avisos dentro del juego, sin desenfoque: quedan encima de la imagen, que cambia 60 veces por segundo. Y un aviso que sale o se va ya no redibuja todo el juego (el contexto de la interfaz es siempre el mismo objeto).
- «Deshacer» una carga después de salir del juego ya no llama a un motor cerrado.

Ritmo:
- Al subir la pantalla de frecuencia (de 60 a 120 Hz), la medida del refresco tardaba medio segundo en enterarse y, mientras, se hacía un fotograma por refresco: el juego iba al doble de velocidad ese rato. `Refresco.atrasado` lo detecta a los seis refrescos cortos seguidos y se va por tiempo hasta que la medida se pone al día.

Botones movidos:
- Los de la mitad de arriba guardados antes de la v0.42.4 (sin el alto del recuadro) siguen a su fracción del alto, como se veían; la v0.43.0 les suponía el alto de la pantalla y los bajaba hasta 30 puntos en la ventana corta.

Discos de PlayStation y almacenamiento:
- Con una hoja CUE a la que le faltaba una pista, las pistas que sí estaban entraban como otro juego (la pista 1 sola, sin música y con otra tarjeta de memoria). Una pista suelta sin su hoja («Juego (Track 1).bin») tampoco es ya un juego: se dice que falta el .cue.
- El BIN se encuentra aunque las tildes vengan en otra forma (Archivos da «é» en dos caracteres; la hoja, en uno).
- Las imágenes que la app no abre (.iso, .img) y los .bin de más de 64 MB no se leen enteros a la memoria solo para decir «no reconocido» (`seLeeEntero`).
- Si un fichero elegido no se dejaba leer, el velo de «Añadiendo…» se quedaba para siempre.
- Quitar un juego de disco libera su espacio a los 30 segundos (cuando ya no hay «Deshacer»), no al volver a abrir la app.
- Cambiar de disco guardaba la ficha del juego tal como estaba al abrirlo y deshacía «jugado hoy» y el paso de pendiente a jugando.
- Importar una partida: si hay una partida que se va a sustituir y la copia de seguridad previa falla, no se importa.

Revisado y sin cambios:
- La memoria del núcleo se libera al cerrar cada juego (comprobado con Super Nintendo, Nintendo 64 y DS: cinco aperturas y cierres, ninguna memoria de WebAssembly viva después).
- PlayStation «acelerada»: sin causa en el código. La región se detecta por el disco y el reloj del hilo no depende del ahorro de batería; en el registro de aquel día hubo 9 segundos de avance rápido.
- Congelación de la Super Nintendo: sin reproducir y sin causa encontrada. El registro de la v0.43.1 dirá si se para el juego, la imagen o los botones.

Pendiente, anotado: cualquier CHD se acepta como PlayStation (no se puede saber sin descomprimirlo); los discos de un juego añadidos en días distintos son juegos distintos; el disco puesto se guarda por juego y no por estado; fallo latente del núcleo de N64 al cargar estados según la disposición de la memoria.

194 pruebas unitarias (nuevas: refresco atrasado, pistas sueltas, tildes, ficheros que no se leen enteros, botones de arriba sin alto) y 77 de navegador.

## 0.43.1 (18/11/2026)

A partir del registro del usuario con la v0.43.0: «cuando cargo partidas se queda congelado a los 2 o 3 segundos» (Super Nintendo, abierta donde se dejó). En el registro, el hilo hace los 60 fotogramas por segundo, manda las 60 imágenes y la página las recibe todas (si no, el freno de la v0.43.0 las habría bajado a una por segundo). El juego seguía en marcha: lo que no se sabe es si lo que se para es la imagen del juego, lo que se ve o los botones. Con las ROMs de prueba no se reproduce (cargar rápido y seguir donde se dejó, con los botones respondiendo a los 1, 3 y 6 segundos, en GBA y Super Nintendo).

Para saberlo, el registro lleva ahora en «Rendimiento»:
- `distintasSeg`: tandas por segundo en las que la imagen del núcleo ha cambiado (64 puntos repartidos, en el hilo). Si el juego se para de verdad, baja a 0 aunque se hagan fotogramas.
- `sonidoSeg`: tandas por segundo con sonido.
- `mostradasSeg`: imágenes que la página enseña por segundo.
- `entradas`: cambios de botones que la página ha mandado al hilo.
- `cambiosTamano` y `tamano`: cuántas veces ha cambiado de resolución la imagen y la de ahora.

Además, «Estado cargado» (ranura y tamaño) al cargar un estado y la primera medida a los 10 segundos de abrir el juego o de cargar un estado, no a los 30: si se congela, suele cerrarse antes, a veces a la fuerza y sin la medida del cierre.

190 pruebas unitarias y 77 de navegador.

## 0.43.0 (18/11/2026)

Revisión independiente y a fondo de la v0.40.0 a la v0.42.5, pedida por el usuario («has perdido la finura») tras una Super Nintendo congelada: tres revisiones en paralelo (motor y ritmo de los fotogramas; pantalla e interfaz; núcleos, almacenamiento y pruebas), cada hallazgo comprobado antes de corregirlo.

Lo que dice el registro del usuario: la Super Nintendo, abierta a las 22:37:35, se giró a horizontal y otra vez a vertical, y 4 segundos después la app arrancó de cero (sin «Juego cerrado»). La vez anterior, lo mismo poco después de volver a vertical. No se reproduce en el navegador de pruebas (doce giros con el juego en marcha, memoria estable).

Congelación y cierres de la app:
- Imágenes sin freno (desde la v0.41.0): con el ritmo propio, el hilo mandaba cada imagen aunque la página no hubiera recibido las anteriores. Si la página se atasca (al girar el iPhone, por ejemplo), se amontonaban en la cola de mensajes, a 60 por segundo, hasta que iOS cerraba la app por memoria. Es la causa más probable. Ahora como mucho dos sin recibir (`MAX_IMAGENES_EN_VUELO`; la página confirma cada una, `ritmoImagenVista`); mientras, el juego sigue y no se pinta. La imagen que no se pinta queda pendiente para la siguiente vez (`imagenPendiente` en `Motor`): antes, con el ahorro de batería, si el juego no cambiaba después se seguía viendo la anterior.
- Pulsos amontonados: si el hilo iba atrasado, los pulsos de la pantalla se hacían todos seguidos al ponerse al día, y los botones y la pausa llegaban cada vez más tarde. Cada pulso lleva ahora su hora (`horaComun`); los que llegan con más de 100 ms de retraso sobre el menor visto se descartan y sigue el reloj del hilo.
- Hilo del motor caído: se quedaba vivo haciendo fotogramas sin recibir los botones (el juego parecía colgado) y el siguiente juego abría otro hilo con otro núcleo en memoria. Ahora se cierra, queda en el registro («El hilo del motor se ha caído») y la partida lo trata como un fallo.
- El cierre tardío de un juego (más de 8 s guardando) podía descargar el siguiente, que se quedaba con la imagen parada: cada apertura lleva su número y «descargar» solo vale para la suya.
- La ROM va al hilo sin copiarse y la página la suelta al abrir: con una DS de 256 MB eran dos copias más de la ROM en memoria todo el rato. Si hay que volver a abrir (sin el punto donde se dejó, o sin hilo), se lee otra vez.

Nintendo DS («Out of bounds memory access» al seguir donde se dejó, dos veces en el registro del usuario):
- Sin memoria, `malloc` devuelve 0, y al guardar o cargar un estado o al abrir el juego no se comprobaba: el estado se escribía encima del propio núcleo y el siguiente fotograma fallaba. Ahora se comprueba (`nucleo.ts`) y también en el búfer de la imagen del puente (`asegurarVideo` en `puente.c`; núcleos recompilados).
- Un punto donde se dejó que el núcleo no acepta ya no se usa a medias (melonDS carga por partes): se abre otra vez con la partida guardada. Un estado de una ranura que no carga devuelve el juego a como estaba, con su aviso. Si el juego falla después de seguir desde un punto y no se ha guardado otro, la siguiente vez se abre sin él (antes se repetía el fallo cada vez).
- Un núcleo que falla al abrir el juego se descarga: la página lo intentaba con otro enseguida y se juntaban dos en memoria.

Pantalla y mando:
- Botones movidos con «Girar la pantalla»: los guardados antes de la v0.42.4 se colocaban con el alto del iPhone en vertical en un recuadro horizontal (la cruceta, 118 puntos más arriba). Ahora con el de la orientación del recuadro (`altoSinDato`).
- Las piezas de la mitad de arriba guardan también su distancia al borde de arriba (la imagen va pegada arriba): L y R sobre la pantalla táctil de la DS se movían respecto a ella según el alto con que abre iOS.
- En el editor, la pieza ya no salta al empezar a moverla (`aAltoActual`).
- El alto de la ventana se vuelve a mirar a los 150, 400 y 1000 ms de un giro y cuando cambia el visualViewport, por si iOS lo da tarde.
- Las hojas (el menú del juego) llegan hasta abajo de la ventana en la app instalada; antes podía asomar el juego por debajo.

Otros:
- Nintendo 64 con lista de sombreadores: 60 s para abrir antes de dar el hilo por perdido (los prepara todos al abrir; con una lista larga podía pasar de 20 s y se volvía a empezar en el hilo principal, con la app parada).
- La partida ya no se reescribía siempre en la primera comprobación tras abrir (el original se quedaba vacío al viajar a la página).
- Si la consola cambia de ritmo en marcha, la página lo sabe (evento `tiempos`) y cuenta los pulsos con él.
- Ahorro de batería al pulso de la pantalla sin saltos de imagen de 66 ms por unos milisegundos de retraso de un mensaje.
- Cargar rápido, si el núcleo no acepta el estado: «No se ha podido cargar el guardado rápido» (decía «Aún no hay guardado rápido»).
- La prueba de la fila de herramientas admite un punto de diferencia por redondeo.

Probado y sin cambiar:
- Pasar las opciones de mGBA solo a mGBA (ocupan dos de las 64 opciones del puente en los demás) hace fallar la carga de estados de la Nintendo 64 en la prueba. No depende del número de opciones ni de cuáles: con dos opciones de relleno con otro nombre también falla. Es un fallo latente del núcleo de N64 que depende de cómo queda la memoria (el mismo que en la v0.40.0 con 256 opciones). Se dejan como estaban; pendiente de estudiar en el núcleo.
- Sin causa encontrada: la PlayStation acelerada tras el ahorro de batería (el registro muestra el juego a 60 fotogramas por segundo; en ese rato se usó el avance rápido 9 segundos).
- Pendiente, poco probable: al pasar de 60 a 120 Hz, medio segundo a doble velocidad hasta que se mide el refresco nuevo; melonDS reserva 16 MB sin comprobar al calcular el tamaño de un estado (dentro del núcleo).

190 pruebas unitarias (nuevas: pulsos viejos, imágenes sin confirmar, piezas al alto de ahora) y 77 de navegador.

## 0.42.5 (17/11/2026)

A partir del registro del usuario («la Super Nintendo se ha colgado»): guardado rápido a las 22:36:30 y, 20 segundos después, el juego cerrado. El registro muestra el juego a 60 fotogramas y 60 imágenes por segundo hasta el final, sin fallos: el núcleo seguía en marcha y lo que se paraba era la imagen.

- Causa probable: la captura de cada estado (la miniatura de la ranura) se dibujaba en el mismo lienzo que la imagen del juego y se codificaba en PNG mientras, con el ritmo propio (v0.41.0, en todas las consolas), el hilo seguía pintando y transfiriendo fotogramas desde ese lienzo. Ahora la captura va en su propio lienzo 2D (`captura` en `Pintor`), con la misma colocación de las pantallas de DS. Afectaba también al punto de control (cada 5 minutos) y a los estados de las ranuras.
- No se reproduce en el navegador de pruebas (Chromium), así que el arreglo no se puede comprobar aquí: pendiente de que el usuario confirme que no se repite. La prueba de guardar y cargar rápido comprueba ahora que la imagen sigue al juego después de varios guardados seguidos.
- 187 pruebas unitarias y 77 de navegador.

## 0.42.4 (17/11/2026)

A partir de una captura del usuario con un juego de DS en vertical (modo para juegos de rol y botones movidos con el editor): la cruceta y los botones pisaban la fila de herramientas.

- Los botones movidos se guardaban como fracción del alto del recuadro. Como iOS 26 abre la app unas veces con 874 de alto y otras con 812, una cruceta colocada abajo cambiaba de distancia al borde, mientras la fila de herramientas va siempre pegada abajo. Ahora las piezas de la mitad de abajo se colocan a la misma distancia del borde de abajo que cuando se movieron (`alto` en `Colocacion`, `estiloPieza`); las de la mitad de arriba, como antes. Las movidas antes de esta versión, sin alto guardado, toman el de la pantalla.
- En el juego de la captura, la cruceta y los botones se movieron a la franja de abajo cuando la fila de herramientas no se veía (se cortaba, v0.35.0 a v0.42.0): ahí siguen pisándose. Se arregla con «Restablecer» en el editor de botones de ese juego.
- 187 pruebas unitarias (nueva: distancia al borde de abajo) y 77 de navegador.

## 0.42.3 (17/11/2026)

A partir del registro del usuario con un juego real de PlayStation («arranca bien, pero la pantalla se ha quedado más pequeña») y con la DS.

- PlayStation, siempre a 4:3: la imagen tomaba la proporción de la resolución del momento, y los juegos de PlayStation la cambian en marcha (320 x 240, 512 x 240, 368 x 480…); con 368 x 480 se quedaba estrecha y pequeña. En la tele, la PlayStation se veía siempre a 4:3, sea cual sea su resolución.
- Ahorro automático con margen: se activa con la pantalla a 32 refrescos o menos (el modo de bajo consumo la deja a 30) y se quita al volver a 45 o más. Con el límite de 40 de la v0.42.0, en la DS se encendía y apagaba cada segundo, con la pantalla del iPhone entre 40 y 80.
- Visto en el registro y sin cambios: en la PlayStation, el juego va a 60 fotogramas por segundo y enseña de 12 a 22 imágenes nuevas, las que dibuja el propio juego (muchos dibujan a 30 o a 20). En la DS, un fallo del núcleo («Out of bounds memory access») al seguir donde se dejó, 5 segundos después de haber abierto el juego; la protección de la v0.13.1 lo abrió con la partida guardada y no se perdió nada. No se reproduce aquí: pendiente de ver si se repite.
- 186 pruebas unitarias y 77 de navegador.

## 0.42.2 (17/11/2026)

A partir de otra captura del usuario (GBA con el menú abierto, en la ventana corta de iOS 26): debajo de la hoja del menú asomaba el color del tema.

- Por debajo de la ventana corta solo llega el fondo de la página, que en el juego es el color de abajo del tema. Con una hoja abierta en el juego (el menú y sus apartados), ese fondo toma el color de la hoja (`body.en-juego:has(.hoja)`), en claro o en oscuro según la hoja: la hoja parece llegar hasta abajo.
- 186 pruebas unitarias y 77 de navegador.

## 0.42.1 (17/11/2026)

A partir de otra captura del usuario con la DS en vertical (v0.42.0): la fila de abajo seguía cortada a unos 62 puntos del borde. El arreglo de la v0.41.2 no era el bueno.

- Causa, en el registro del usuario («Zona segura», `alto`): en la app instalada, iOS 26 abre la ventana unas veces con todo el alto de la pantalla (`ventana` 874 en el iPhone 17) y otras con 62 puntos menos (812). Lo que queda por debajo de la ventana no es de la app. Desde la v0.35.0, el juego usaba el alto grande de la pantalla (`100lvh`, 874): con la ventana corta sobresalía y se cortaba la fila de abajo.
- Arreglo: el juego mide la ventana de verdad (`--alto-ventana`, que pone `zonaSegura.ts` con `innerHeight` al abrir, al girar, al cambiar de tamaño y al volver de segundo plano). Con la ventana entera, llega hasta abajo; con la corta, todo cabe y queda la franja que iOS deja fuera de la app. Sustituye al `100lvh` de la v0.35.0 y al alto de la capa de la v0.41.2.
- Sin poder reproducirlo aquí (el navegador de pruebas no imita la app instalada): pendiente de que el usuario lo confirme. 186 pruebas unitarias y 77 de navegador.

## 0.42.0 (17/11/2026)

Mejora 28 de la hoja de ruta, pedida por el usuario por el calor del iPhone jugando a Super Nintendo. Su registro de la v0.41.1 enseña la Super Nintendo a 60 imágenes por segundo justas, con 1 ms de trabajo por fotograma y ninguno perdido: el emulador apenas trabaja; lo que más calienta es la pantalla a 60 imágenes y el avance rápido (ratos a x2 y x4).

- «Ahorrar batería en todos los juegos» (Ajustes, Pantalla; `ahorroTodos`): 30 imágenes por segundo en todos los juegos, aunque tengan su propio ajuste. Dentro de un juego, su interruptor se ve activado y no se puede quitar, con una nota. El ajuste por juego sigue como estaba.
- Ahorro automático (`pantallaLenta` en `Sesion`): si el iPhone deja la pantalla a 40 refrescos por segundo o menos (modo de bajo consumo, o caliente; en el registro del usuario la DS iba a 37), el juego deja de dibujar las imágenes que no se pueden ver. Se anota «Ahorro automático» al entrar y al salir.
- Registro: «Rendimiento» lleva `ahorro` (juego, todos, auto o no) y `avanceSeg` (segundos con avance rápido en esos 30 s); «Juego cerrado», `avanceSeg` de toda la partida.
- `Interruptor` admite `desactivado`.
- Pruebas: 186 unitarias y 77 de navegador (nueva: el ahorro para todos manda sobre el del juego, el juego va a menos de 36 imágenes por segundo y el avance rápido queda en el registro).

## 0.41.3 (17/11/2026)

A partir de una captura del usuario con Super Nintendo en vertical: la fila de guardar, cargar, el menú y el avance rápido había quedado descentrada desde que se quitó el botón de rebobinar (v0.37.3).

- La fila se colocaba alrededor del centro contando con dos botones a cada lado del menú. Sin rebobinar, a la derecha queda solo el avance rápido: cuando el grupo de la derecha tiene un botón, toda la fila se corre media pieza (`--corre-fila`, con `:has`) y vuelve a quedar centrada. Si algún día se vuelve a activar rebobinar, o en la DS (que lleva «Soplar»), queda como estaba.
- Una mano en vertical con la mano derecha: el menú y guardar y cargar se acercan, sin el hueco donde iba rebobinar. Revisadas el resto de disposiciones (horizontal, una mano en horizontal y las de la DS): no dependían del número de botones.
- Prueba de navegador nueva: la fila centrada y con los mismos huecos en Game Boy, GBA, NES, Super Nintendo, Mega Drive, Master System y N64, y sin hueco con una mano (con el CSS anterior falla: 27 puntos descentrada). 186 pruebas unitarias y 76 de navegador.

## 0.41.2 (17/11/2026)

A partir de una captura del usuario con la DS en vertical en la app instalada: la fila de abajo (guardar y cargar, Select, Start, avance rápido y menú) salía cortada por la mitad, con una franja negra debajo.

- Causa: desde la v0.35.0, en la app instalada el recuadro del juego usa el alto grande de la pantalla (`100lvh`), porque en iOS 26 lo fijado a la pantalla se quedaba unos 62 puntos corto. Pero la capa que lo contiene seguía con el alto corto y, con la animación de entrada del juego (relleno «both»), iOS la usaba como contenedor del recuadro y recortaba lo que sobresalía. En la DS en vertical, la fila de abajo va pegada al borde y es lo que se cortaba; en el resto de consolas, el corte caía en el margen de abajo y no se notaba.
- Arreglo: la capa del juego, con el mismo alto que el recuadro en la app instalada (`.capa.capa-juego`), y la animación de abrir un juego sin relleno al acabar (`backwards`), para que la capa deje de contener al recuadro.
- Sin poder reproducirlo aquí (el navegador de pruebas no imita la app instalada ni el alto corto de iOS 26): pendiente de que el usuario lo confirme. Pruebas: 186 unitarias y 75 de navegador.

## 0.41.1 (17/11/2026)

Lo que ha enseñado la primera pasada con WebKit (21): 60 de 74 pruebas bien a la primera.

- Estadísticas: con ratón, tocar una columna del gráfico la dejaba sin elegir (al pasar por encima ya se elegía y el clic la quitaba). Con el dedo no pasaba; ahora tampoco con ratón.
- Pruebas con WebKit: se saltan, con su motivo, las que el WebKit de Linux de las pruebas no puede hacer y el Safari del iPhone sí: los toques de varios dedos (se simulan con CDP, solo en Chromium), la N64 (WebGL 2 en el hilo) y la PlayStation (copiar el disco a los ficheros privados con acceso síncrono). El pulso de la pantalla y la medida de los dos pintores solo se comprueban donde hay pantalla regular y WebGL 2 en el hilo.
- Prueba nueva, «capacidades del navegador»: deja en el informe qué tiene cada navegador (OffscreenCanvas, WebGL 2 y WebGL en el hilo, OPFS con acceso síncrono, SIMD), para saber por qué se salta cada prueba.

## 0.41.0 (17/11/2026)

Mejoras 25 y 21 de la hoja de ruta, marcadas por el usuario.

- 25, ritmo propio en todas las consolas: el hilo del motor hace los fotogramas, recibe los botones en cuanto cambian y manda el sonido directo al procesador de audio, como ya hacían la N64 y la PlayStation. Antes, en el resto, la página pedía cada tanda en cada refresco de la pantalla y esperaba la respuesta; si la página iba cargada, el juego lo notaba.
- Pulso de la pantalla (`pulso` en `RitmoPropio`): en las consolas que van casi al ritmo de la pantalla (GBA a 59,73 en una de 60 o 120 Hz, NES, Super Nintendo, Mega Drive, DS…), la página manda en cada refresco cuántos fotogramas tocan, contados como antes (`planRitmo`). Así cada imagen cae en su refresco y no se repite una cada pocos segundos, que es lo que pasaría con solo el reloj del hilo. El trabajo sigue en el hilo y el pulso es un aviso sin respuesta. Si los pulsos dejan de llegar 100 ms, el hilo sigue con su reloj desde el último. «Ahorrar batería» junta los pulsos cada unos 33 ms. El sonido se ajusta a lo que va de más el juego en sincronía (por ejemplo, 60 frente a 59,73).
- La N64 y la PlayStation siguen con el reloj del hilo (`relojHilo` en `SISTEMAS`; sustituye a `ritmoPropio`): pueden cargar tanto el iPhone que la pantalla no refresca a tiempo.
- Con rebobinar activado (ajuste interno, desactivado desde la v0.37.3) y sin el hilo, todo sigue como antes: rebobinar necesita que la página pida cada tanda.
- Registro: «Juego abierto» dice `propio-pulso`, `propio` o `pantalla`; «Rendimiento» lleva `pulsos` y `tandas`.
- 21, pruebas de navegador también con WebKit, el motor de Safari: proyecto `webkit` en `playwright.config.ts` (`npm run e2e:webkit`) y flujo propio en GitHub (`webkit.yml`), en cada envío y aparte de la publicación (un fallo avisa pero no la para). Es el WebKit de Linux, no el Safari del iPhone. `npm run e2e` sigue siendo solo Chromium.
- Pruebas: 186 unitarias (nuevas: reloj, pulso, vuelta al reloj y recorte del ritmo del hilo) y 74 de navegador (la de «Ahorrar batería» comprueba que GBA va al pulso de la pantalla).

## 0.40.0 (17/11/2026)

Última de las mejoras marcadas por el usuario: 29, los parones de la Nintendo 64 al preparar gráficos nuevos (en los registros, fotogramas sueltos de 83 a 90 ms).

- Lista de sombreadores por juego: GLideN64 prepara un sombreador cada vez que el juego pide una combinación de colores nueva, y eso se nota como un parón. Ahora el núcleo apunta cada combinación en una lista (`EnableShadersStorage` y parche en `CombinerInfo::setCombine`, porque el núcleo solo la escribía al descargar el juego y en el iPhone la app se cierra sin avisar). La app la recoge cada 10 segundos de juego y al salir (`sombreadoresSiCambian` en el motor, `guardarSombreadores` en el almacén, con la clave `sombreadores:<juego>` junto a las ROM) y, al volver a abrir el juego, la deja en `/sistema/Mupen64plus/shaders` antes de cargar: el núcleo prepara todos esos sombreadores al arrancar y no en mitad de la partida. La primera vez que se ve cada zona sigue habiendo parones; las siguientes, no. Se borra al quitar el juego y no va en las copias (se rehace sola).
- Opciones de los núcleos: la app las fija ahora antes de iniciar el núcleo. El puente guarda 64 y, al iniciarse, el núcleo apunta las suyas por defecto; la N64 declara 85 y la PlayStation 76, así que una opción de la app que no estuviera ya en la lista se perdía sin aviso. En la N64 era justo la de los sombreadores (el resto de las nuestras ya estaban). Se probó a subir el límite a 256, pero cambiaba cómo se ve en la N64 una imagen dibujada por el procesador después de cargar un estado (la ROM de prueba lo detecta): se deja en 64 y el puente no cambia.
- Las opciones de mGBA (paleta de Game Boy y colores como en la consola) solo se mandan a mGBA. Antes iban a todos los núcleos y, en los que tienen pocas opciones, hacían que el núcleo releyera todas en mitad de la partida.
- Registro: «Rendimiento» lleva `parones` (tandas de más de 50 ms) y «Juego abierto», en la N64, `sombreadores` (si había lista de la vez anterior).
- Solo se ha recompilado el núcleo de N64 (parche de GLideN64). La prueba de rendimiento fija las opciones antes de iniciar, como la app.
- Pruebas: 181 unitarias y 74 de navegador (nueva: la lista se guarda tras dibujar con el RDP y está al volver a abrir el juego).

## 0.39.0 (17/11/2026)

Segunda entrega de las mejoras marcadas por el usuario: PlayStation (23 y 24). Decisiones del usuario: discos juntos por el nombre y palancas por juego, opcionales.

- 23, varios discos por juego: al elegir los discos de un juego a la vez («Juego (Disc 1)», «(Disc 2)», «(Disco 2 de 3)», «[CD2]»…), la app los junta en un solo juego, con una sola tarjeta de memoria (`numeroDeDisco` y `montarGrupo` en `src/lib/discos.ts`). Se guardan como «disco1.chd», «disco2-pista1.bin» y «disco2.cue»… con una lista «discos.m3u», que es lo que abre el núcleo; el SHA-1 es el de todos los discos en orden. Con uno solo, todo como antes. En el menú del juego, «Disco: 1 de 3» para cambiarlo cuando el juego lo pide; se recuerda en el juego (`Disco.actual`) y, al volver a abrirlo, el núcleo arranca con ese disco (lo elige antes de cargar).
- PBP (el formato de PlayStation de la PSP, también de varios discos): se reconoce por su cabecera y lo abre el núcleo. Sin PBP de prueba propio: comprobado solo el reconocimiento.
- Puente (`nucleos/puente.c`): control de discos de libretro, en sus dos versiones (`pf_discos`, `pf_disco_actual`, `pf_disco_inicial` y `pf_cambiar_disco`) y el tipo de mando del puerto 1 (`pf_mando`). Solo se ha recompilado el núcleo de PlayStation: el resto no usa nada de esto.
- 24, palancas analógicas (apartado Mando de cada juego de PlayStation, desactivadas por defecto): el mando pasa a DualShock (también en marcha, sin cerrar el juego). La palanca izquierda va en el sitio de la cruceta, flotante como la de la N64; la derecha, en la esquina de abajo a la derecha en vertical y encima de los botones en horizontal, y se mueve con el editor (pieza «palanca»). Un toque corto en una palanca la pulsa (L3 y R3). El núcleo activa el modo analógico cuando el juego lo pide; L1, R1 y Select a la vez hacen de botón ANALOG. Con un mando físico, las dos palancas y L3 y R3. `Mando` generaliza la palanca de la N64 a dos (un dedo por palanca).
- Mando para juegos de rol en PlayStation: los botones salían con A, B, X e Y; ahora con ○, ✕, △ y □ (`etiquetas`).
- Programa de prueba de PlayStation: pone el mando en modo analógico (a las 40 imágenes: al cambiar de mando, la consola lo ve medio segundo después) y lee las dos palancas (blanco, negro y rojo con L3); segundo disco de prueba que arranca en amarillo (`prueba-psx-2.bin`).
- Pruebas: 181 unitarias y 73 de navegador (nuevas: número de disco, PBP, juntar discos con su lista; juego de dos discos con cambio de disco que se recuerda al volver a abrirlo, y palancas con L3).

## 0.38.0 (17/11/2026)

Primera entrega de las mejoras que ha marcado el usuario (22, 23, 24, 26, 27 y 29 de la hoja de ruta): las de la interfaz.

- 27, en vertical, L y R ya no pisan guardar, cargar, el menú ni el avance rápido: los hombros nunca suben por encima de la fila de herramientas y, en pantallas bajas, la cruceta y los botones bajan lo justo (hasta 26 puntos) para dejarles sitio. En un iPhone 17 no cambia nada (ya cabían); pasaba en pantallas más bajas, como la del navegador de pruebas. Prueba de navegador que mide que ningún hombro pisa otra pieza, en Super Nintendo y PlayStation (con el CSS anterior, falla).
- 22, almacenamiento por juego (Ajustes, Almacenamiento): cada juego con lo que ocupa (el juego o el disco, sus estados y su partida), de más a menos, y lo guardado de juegos quitados. Desde cada uno, borrar sus estados (la partida no) o quitarlo de la biblioteca, las dos con «Deshacer». Los estados se recorren de uno en uno (`ocupacionGuardada`), sin cargarlos todos. `quitarDeLaBiblioteca` es ahora una sola función para la biblioteca y Ajustes.
- 26, la partida como fichero (opciones de cada juego, «Partida en un fichero»): exportarla (.sav en Game Boy, GBA y DS; .srm en el resto, el formato de RetroArch y de la mayoría de emuladores) e importar una desde Archivos. Antes de importar se hace una copia de seguridad; si el tamaño no coincide con la partida actual, se avisa. El estado de seguir donde se dejó se aparta, porque lleva dentro la partida anterior y, al cargarlo, el juego la guardaría encima de la importada. Todo con «Deshacer».
- Pruebas: 178 unitarias y 71 de navegador (nuevas: ocupación por juego, nombre y validación de la partida; solape en vertical, importar y exportar una partida de GBA que la ROM de prueba reconoce, y borrar estados con «Deshacer»).

## 0.37.3 (17/11/2026)

Dos peticiones del usuario: el parpadeo al volver deslizando sigue («se ven las carátulas de fondo y desaparecen») y desactivar el rebobinado, que no usa, sin quitarlo del código.

- Parpadeo: durante el gesto, el inicio de debajo va en su propia capa de pantalla (lleva transform); al soltar la perdía, iOS lo repintaba y decodificaba las carátulas en segundo plano, así que salían un momento en blanco. Ahora el inicio y la lista de Ajustes van siempre en su propia capa (`will-change: transform`, `.capa-inicio` y `.lista-ajustes`), y las imágenes del inicio, la biblioteca y las estadísticas se decodifican al pintarlas (`decoding="sync"`). El velo de «Añadiendo…» se pinta en el body (con la capa propia, lo fijo de dentro quedaría atado a la pantalla). Pendiente de que el usuario lo confirme: no se puede reproducir en Chromium.
- Rebobinar desactivado (ajuste interno `rebobinado`, false por defecto y sin opción en pantalla): sin botón, sin guardar un estado cada 10 fotogramas y sin arrancar su hilo (`Historial` lo crea al guardar el primer estado). El código sigue; la prueba de navegador lo activa en los ajustes para seguir probándolo.
- Pruebas: 173 unitarias y 68 de navegador.

## 0.37.2 (17/11/2026)

El usuario sigue viendo parpadear la pantalla al volver atrás con la v0.37.1. Revisado fotograma a fotograma lo que pasa al volver:

- Al volver deslizando, al soltar se pedía a React el cambio de pantalla y, en el mismo fotograma, se quitaban los estilos del gesto. React aplica el cambio un momento después (en Safari, después del fotograma): durante ese fotograma, la pantalla de la que se sale volvía a verse entera y el inicio, desplazado. Ahora el cambio se aplica antes (`flushSync` en `useVolverDeslizando`) y los estilos se quitan en el mismo fotograma.
- Al volver con el botón, el inicio esperaba debajo desplazado un 30 % y la animación empezaba en el 33 %: un salto pequeño al arrancar. Las dos coinciden ahora (30 %).
- Sin oscurecer con `filter: brightness` al entrar y volver (animaciones y gesto): en iOS, un filtro sobre una pantalla entera obliga a repintarla al empezar y al acabar.
- Prueba de navegador fotograma a fotograma: una vez que el inicio llega a su sitio al volver deslizando, no se mueve ni asoma la pantalla de antes. En Chromium el fallo no llegaba a verse (aplica el cambio antes del fotograma), así que la prueba no lo reproduce: pendiente de que el usuario lo confirme en el iPhone.
- Medido, por el calor del iPhone que comenta el usuario con EarthBound: con la Super Nintendo, el hilo principal trabaja un 3 % del tiempo y el del juego, un 6 % (1 ms por fotograma, según su registro); con la PlayStation, parecido. Sin cambios por ahora: opciones propuestas al usuario.
- Pruebas: 173 unitarias y 68 de navegador.

## 0.37.1 (16/11/2026)

Parpadeo al volver atrás, informado otra vez por el usuario con la v0.36.0 (el arreglo de la v0.35.1, que conservaba las direcciones de las imágenes, no bastó).

- La pantalla de debajo de una apilada (el inicio bajo una biblioteca, Estadísticas o Ajustes, y la lista de Ajustes bajo un apartado) estaba oculta con `visibility: hidden`. Oculta, iOS deja de tenerla pintada y suelta las imágenes ya decodificadas; al volver, la repintaba entera en el primer fotograma de la animación, y eso era el parpadeo. Ahora se queda pintada debajo, tapada por la de arriba y sin recoger toques (`.capa.fondo` y `.oculto-detras` en `src/index.css`). No se puede reproducir aquí (Chromium no suelta lo oculto): pendiente de que el usuario lo confirme.
- Pruebas: 173 unitarias y 68 de navegador (las de volver deslizando comprueban ahora que el inicio de debajo se mueve con el dedo y queda sin estilos sueltos).

## 0.37.0 (16/11/2026)

PlayStation en pruebas, pedida por el usuario (fila 6 de la hoja de ruta y 16 del análisis), revisando lo aprendido con la N64 para no repetirlo. Decisiones del usuario: CHD y BIN con CUE, BIOS propia opcional, una tarjeta de memoria por juego y primera entrega jugable (sin varios discos por juego ni palancas analógicas, que van después).

- Núcleo PCSX ReARMed (GPLv2, `7b0e8f8f`) con su receta para Emscripten: sin hilos, intérprete (en WebAssembly no hay recompilador), GPU psx_gpu con SIMD y CHD con libchdr. `-O3 -flto` con SIMD, un 17 % más rápido que solo con SIMD; 64 MB de memoria (la mitad que la N64). 3,7 ms por fotograma con el CD de prueba en el navegador de pruebas (la N64, 5,6; la DS, 6,1). Script: `compilar_psx` y `compilar_zlib` (sin el puerto de zlib de Emscripten, que se descarga aparte).
- Lo que se aprendió con la N64, aplicado desde el principio: ritmo propio (el hilo del motor lleva los fotogramas, los botones y el sonido: `ritmoPropio` en `SISTEMAS`), sin corrutinas ni Asyncify, sin WebGL en el núcleo (la imagen la pinta el pintor de la app), sin rebobinado (estados de 4,3 MB), estado «auto» sin captura y medida en la prueba de rendimiento de GitHub.
- Discos sin cargarlos en memoria: se copian por trozos de 8 MB a los ficheros privados de la app (OPFS) en un hilo aparte (`discos.worker.ts`), con su SHA-1 calculado a la vez (`Sha1`, por trozos, porque `crypto.subtle` no los admite); el núcleo los lee sector a sector desde el hilo del motor (WORKERFS y `pf_cargar_ruta` en el puente). Al elegir ficheros, cada CUE se junta con sus BIN por el nombre; un BIN sin CUE vale si es de una sola pista de datos (y un .bin que no empieza como un sector de CD sigue siendo de Mega Drive). La hoja CUE se guarda con los nombres de la copia (`pista1.bin`…). Progreso de la copia en pantalla y aviso si no cabe.
- Al quitar un juego de PlayStation, su disco se queda hasta la siguiente apertura de la app, para que «Deshacer» lo recupere (`limpiarDiscosQuitados`; no toca las carpetas de menos de una hora).
- BIOS propia opcional (Ajustes, «BIOS de PlayStation»): solo ficheros de 512 KB, guardada en el iPhone (nunca en las copias de partidas) y dejada en `/sistema` con un nombre que busca el núcleo. Sin ella, la BIOS libre del núcleo.
- Tarjeta de memoria por juego: la partida del juego, como la memoria de los cartuchos (128 KB).
- Mando: rombo con triángulo, círculo, X y cuadrado (formas de trazo en un solo color, sin los colores de la consola), L2 y L1 a la izquierda y R1 y R2 a la derecha, Select y Start. Con un mando físico, L1, L2, R1 y R2 por separado. Tema «Plata», dibujo propio de la consola en el inicio e índice de carátulas de PlayStation (9.301 nombres).
- Disco de prueba propio, sin código de Sony (`scripts/psx_prueba.s`, ensamblado con llvm-mc; `prueba-psx.bin` y `.cue`, y `prueba-psx.chd` con chdman): un ejecutable en un CD ISO 9660 que lee el mando y la tarjeta de memoria por el puerto serie y pinta la pantalla de un color.
- Pruebas: 173 unitarias y 68 de navegador (nuevas: SHA-1 por trozos, CUE y agrupación de discos, BIOS, mando físico; disco en BIN y CUE con botones, estados y tarjeta de memoria, CHD, BIN suelto, CUE sin su BIN y BIOS en Ajustes).

## 0.36.0 (16/11/2026)

Revisión de código de lo hecho desde que entró la Nintendo 64 (v0.32.0 a v0.35.1), pedida por el usuario: tres revisiones independientes (motor, ritmo propio y sonido; interfaz; núcleo y puente de N64). Se comprobó cada hallazgo antes de corregirlo.

Motor y sonido
- Abrir un juego mientras se cierra el anterior: guardar el estado de una N64 lleva un rato y, si se abría otro juego mientras, el cierre del anterior quitaba al nuevo su receptor de imágenes y su canal de sonido. La apertura espera al cierre anterior (como mucho 8 s), el receptor solo lo quita quien lo puso (`miEvento` en `ConexionHilo`) y cada canal de sonido lleva su número (`soltarCanalHilo(id)`, `idExterno` en `procesador-audio.js`). `cerrar()` es una sola vez aunque se pida varias.
- Ritmo propio: las medidas del registro ya no cuentan el tiempo en pausa; si cambia el ritmo de la consola, el reloj empieza de nuevo; «Ahorrar batería» deja de pintar las imágenes que luego se tiraban (`sinImagen`); un fallo en un aviso al hilo llega a la página como fallo del juego en lugar de perderse.
- Cargar un estado con el juego en pausa enseña la imagen cargada en N64 (`imagenTrasCargar`, un fotograma tras cargar).
- Estado «auto» sin captura (no se enseña) y sin copiar los 16 MB del estado de N64: al pasar a segundo plano, iOS da poco tiempo.
- La palanca de un mando físico cuenta como actividad (antes, la pausa por no tocar podía saltar jugando solo con ella); soltar la palanca táctil no cuenta.
- Sonido: tras vaciar la cola (pausa, carga de estado), el ajuste de ritmo va neutro hasta el primer aviso del procesador; antes calculaba con el aviso anterior.

Interfaz
- Palanca de N64: un segundo dedo en su zona ya no se la quita al primero ni la suelta al levantarse; la zona tiene límite a la izquierda y abajo y no toma toques de otras piezas; el pomo llega al borde del aro a tope.
- Editor de botones: en N64 la pieza «l» se llama Z y «select», L (nombre del botón que se ve); las herramientas también salen recuadradas al editar.
- Inicio: suelta las direcciones de las imágenes al desmontarse.

Núcleo de N64
- Puente (`nucleos/puente.c`, solo con la tarjeta gráfica): libera la copia de la ROM al cargar (el núcleo tiene la suya; hasta 64 MB de memoria menos), destruye el contexto de WebGL al descargar (Safari limita cuántos puede haber) y, si no hubo contexto al cargar, no llama a `retro_deinit`, que arrancaba el emulador sin la parte gráfica y fallaba. Núcleo de N64 recompilado; el resto no cambia.
- Sin WebGL 2 en el hilo del juego, la N64 avisa al abrir en lugar de fallar sin explicación.
- Si el iPhone retira la tarjeta gráfica al juego, se para con su explicación en lugar de quedarse en negro.
- Las funciones de un fallo del núcleo salen ahora también de la pila del propio error: con las fibras, el error original casi nunca se guardaba.
- Revisado sin fallos: la lista de Asyncify (ninguna función sin instrumentar llama a una instrumentada), el parche de WebGL, las fibras, la palanca, los botones C y el reconocimiento de las ROM.
- Pendiente, sin urgencia: cada estado guardado de N64 avanza un fotograma y pierde su sonido (comportamiento del núcleo); comprobar la lista de Asyncify en GitHub si se actualiza el núcleo.
- Pruebas: 163 unitarias y 65 de navegador (nuevas: ritmo del sonido tras vaciar y segundo dedo en la palanca).

## 0.35.1 (16/11/2026)

Parpadeo al volver al inicio, informado por el usuario (por ejemplo, desde Estadísticas).

- El inicio vuelve a leer los juegos y las imágenes al volver de otra pantalla (v0.26.1). Creaba una dirección nueva para cada carátula y cada foto de consola y tiraba las anteriores, y las imágenes se quedaban un instante en blanco. Ahora se reutiliza la dirección de las que no han cambiado (`actualizarUrls` en `src/lib/urlsCaratulas.ts`, por fecha y tamaño), y solo se crean y se sueltan las nuevas, cambiadas o quitadas.
- Pruebas: 162 unitarias y 65 de navegador (la del inicio comprueba que la foto de una consola conserva su dirección al ir a Ajustes y volver; con el código anterior fallaba).

## 0.35.0 (16/11/2026)

A partir de dos capturas del usuario con Nintendo DS en vertical: los mandos tapaban la parte de abajo de la pantalla táctil mientras quedaba una franja negra sin usar debajo, y al mover los botones, las herramientas no se podían mover.

- Alto completo en la app instalada (`@media (display-mode: standalone)` en `src/index.css`): en iOS 26, lo que va fijado a la pantalla se quedaba unos 62 puntos por encima del borde de abajo (lo que mide la franja de la hora). El recuadro del juego usa ahora el alto grande de la pantalla (`100lvh`), también girado. Todo baja hasta el borde, y en DS los mandos tapan menos la táctil. No se puede comprobar aquí (el navegador de pruebas no es una app instalada): el registro («Zona segura») lleva ahora `alto` con el alto de la ventana, el grande, el de la pantalla y si va instalada.
- Las herramientas se mueven con el editor de botones: guardar y cargar (`guardar`), las de la derecha, rebobinar, soplar y avance rápido (`herramientas`), y el menú (`menu`), por juego y por orientación como el resto de piezas. El editor busca las piezas en todo el recuadro del juego, no solo en el mando.
- Pruebas: 161 unitarias y 65 de navegador (la del editor mueve también guardar y cargar, y comprueba que sigue funcionando).

## 0.34.0 (16/11/2026)

Nintendo 64, a partir del tercer registro del usuario («ha mejorado mucho, pero aún va con un poco de lag y la palanca se siente brusca»). Con el ritmo propio el juego ya va a su velocidad (49,6 fotogramas por segundo de 50, unos 5,5 ms cada uno), pero solo se veían unas 14 imágenes por segundo, en tandas de 3 o 4 fotogramas, y la pantalla de la app seguía a unos 20 refrescos por segundo: la tarjeta gráfica no daba abasto.

- Dibujo de GLideN64 en WebGL (`nucleos/n64_webgl.patch`, `opengl_UnbufferedDrawer`): WebGL no tiene vértices en la memoria del programa y Emscripten los imita subiendo cada atributo por separado (posición, color, textura…) en cada dibujo, unas cinco veces los mismos vértices y unas 15 llamadas. Ahora los vértices y los índices se suben una vez por dibujo a un búfer propio y los atributos apuntan dentro. Los punteros se ponen en cada dibujo: el gestor de estado de libretro (glsm) los vuelve a poner entre fotogramas sin búfer, y con la caché de GLideN64 la imagen salía negra.
- ROM de prueba: con B, una lista de órdenes del RDP (rectángulo rojo y triángulo cian) que dibuja GLideN64 con la tarjeta gráfica. Con ella se comprueba el parche: misma imagen y la mitad de bytes subidos en los fotogramas con dibujo (con dos atributos; los triángulos de los juegos llevan cuatro o cinco).
- Resolución de Nintendo 64 por juego (Pantalla): alta (640 x 480, como hasta ahora) o normal (320 x 240, la de la consola; la tarjeta gráfica trabaja la cuarta parte). Se aplica al volver a abrir el juego; el lienzo del núcleo se crea a esa medida.
- Palanca sin saltos (`vectorPalanca`): la inclinación empieza en 0 al salir de la zona muerta (antes saltaba al 8 %) y el imán de rectas y diagonales (8 grados) reparte el ángulo de alrededor en lugar de saltar al salir de él.
- Pruebas: 161 unitarias y 65 de navegador (nuevas: el dibujo con el RDP y la resolución normal).

## 0.33.0 (16/11/2026)

Nintendo 64, a partir del segundo registro del usuario («va un poco mejor, pero rasca, el audio se corta y hay retraso en el mando»). El núcleo ya va rápido (unos 3,5 ms por fotograma en escenas sencillas), pero la pantalla de la app se refrescaba unas 25 veces por segundo, con parones de hasta medio segundo, y era ese refresco el que pedía los fotogramas, mandaba los botones y llenaba el sonido. Decisiones del usuario: ritmo propio primero solo en N64, y palanca que siga al pulgar y más precisa en rectas y diagonales.

- Ritmo propio (`src/emulador/ritmoPropio.ts`), solo Nintendo 64 con el motor en el hilo aparte:
  - El hilo hace los fotogramas con su reloj (`RitmoPropio`): lo que toca sale del tiempo desde el arranque, hasta 4 seguidos para recuperar y, si va atrasado, se salta ese tiempo (`perdidos`) en lugar de ir a trompicones.
  - Los botones y la palanca llegan al hilo en cuanto cambian, sin respuesta (`avisar`, id 0), y valen desde el fotograma siguiente.
  - El sonido va directo del hilo al procesador de audio por su propio canal (`SonidoHilo`, `canalParaHilo` en el altavoz; el procesador acepta un `puerto` y le manda allí sus avisos).
  - Cada imagen nueva llega a la página como evento y se enseña al momento. «Ahorrar batería» deja como mucho unas 30 por segundo.
  - La página solo lleva lo de alrededor en su refresco: mandos físicos, punto de control, tiempo jugado, pausa por no tocar y medidas.
  - Registro: «Juego abierto» dice `ritmo` (`propio` o `pantalla`); «Rendimiento» con ritmo propio lleva `msFotograma`, `perdidos` y `refrescosSeg`.
- Palanca de N64:
  - Flotante: el pulgar se apoya en cualquier punto de una zona amplia alrededor de la palanca (hasta 1,5 radios a la derecha y 1,8 por encima, sin límite a la izquierda ni abajo); ese punto hace de centro y el aro va allí mientras dura el toque. Los botones que caen en la zona mandan sobre ella.
  - Imán: a menos de 9 grados de una recta o de una diagonal, se queda exactamente en ella (`vectorPalanca`, con pruebas).
  - Sin la zona muerta del núcleo (15 %), que se sumaba a la de la app (8 %).
- Pruebas: 160 unitarias y 64 de navegador (la de N64 comprueba el ritmo propio y la palanca flotante).

## 0.32.1 (16/11/2026)

Nintendo 64, a partir del registro del usuario con un juego real: iba a unas 15 imágenes por segundo (la consola pide 50) con parones de hasta 0,7 s, y el núcleo falló a los dos minutos («Unreachable code»).

- GLideN64 leía la imagen de la tarjeta gráfica con `glMapBufferRange` de lectura, que WebGL no tiene: Emscripten devolvía un puntero nulo y se copiaba a la memoria de la consola lo que hubiera al principio de la memoria del núcleo, en cada fotograma. Ahora:
  - Parche para WebGL 2 (`nucleos/n64_webgl.patch`, aplicado por `compilar.sh`): lee con `glReadPixels` y `glGetBufferSubData`.
  - La copia de la imagen y de la profundidad a la memoria de la consola van desactivadas (`EnableCopyColorToRDRAM` y `EnableCopyDepthToRDRAM`). La de profundidad dibujaba cada triángulo otra vez en el procesador. Se pierden algunos efectos (fotos hechas dentro del juego, destellos que deberían quedar detrás de las paredes).
- Asyncify solo en la ruta que cambia de corrutina (`-sASYNCIFY_ONLY`, `nucleos/n64_asyncify.txt`): antes Emscripten instrumentaba todo, GLideN64 incluido, por las llamadas indirectas. El núcleo pasa de 3,3 a 2,7 MB (con los nombres de las funciones). Con la ROM de prueba no se nota (casi no usa GLideN64); en los juegos, se verá en el registro.
- Si el núcleo falla, el registro dice en qué funciones (`funcionesDelFallo`; núcleo con `--profiling-funcs` y el error original guardado en el módulo).
- Pruebas: 158 unitarias y 64 de navegador.
- Publicación: la prueba de rendimiento de los núcleos se pasaba de los 5 minutos en GitHub (seis núcleos y su versión anterior, Nintendo 64 con WebGL por software) y paraba la publicación. Ahora tiene 14 minutos, suelta el contexto de WebGL tras cada ronda y, como solo informa, no para la publicación si falla.

## 0.32.0 (16/11/2026)

Nintendo 64 en pruebas, pedida por el usuario (fila 7 de la hoja de ruta y 17 del análisis).

- Núcleo: Mupen64Plus-Next (GPLv2) con GLideN64, compilado a WebAssembly con OpenGL ES 3, que en el navegador es WebGL 2; RSP de alto nivel e intérprete con caché.
  - Corrutinas del núcleo con las fibras de Emscripten (`nucleos/libco_emscripten.c`, `-sASYNCIFY`). Al cerrar el juego, la corrutina del núcleo vuelve al hilo principal en lugar de abortar.
  - Con las fibras, el valor que devuelve una función que cambia de corrutina no es fiable: el puente guarda el resultado de `pf_cargar`, `pf_fotograma` y los estados, y la app lo lee con `pf_resultado`.
  - Ajustes de compilación necesarios: `GLES3=1` en la línea de `make`, `-fno-common`, xxHash sin `arm_neon.h`, zlib propia y memoria inicial de 128 MB. Detalle en `nucleos/README.md`.
- Puente (`PF_GL`): contexto WebGL 2 en el `OffscreenCanvas` que deja la app (`specialHTMLTargets['!lienzo']`), imágenes que el núcleo deja en ese lienzo (`pf_imagen_gl`) y palancas analógicas (`pf_analogico`). Todos los núcleos recompilados con el puente nuevo.
- Motor: en Nintendo 64 no hay pintor; la imagen del lienzo del núcleo se entrega con `transferToImageBitmap`, una vez por fotograma. La captura de los estados sale de la pantalla. Sin rebobinado (cada estado pesa 16 MB).
- Reconocimiento por la cabecera en los tres órdenes de bytes (.z64, .v64 y .n64), también dentro de un zip, y título interno.
- Mando táctil: palanca analógica que sigue al dedo en el sitio de la cruceta, A azul, B verde, cuatro botones C amarillos, Z en el hombro izquierdo, R en el derecho y L pequeño en el sitio de Select. Los botones C van al núcleo como la palanca derecha. Mando físico: palanca izquierda, botones C con la derecha y Z con el gatillo izquierdo. Turbo en A, B, Z, L y R; sin mando para juegos de rol.
- Tema «Carbón», dibujo propio de la consola en el inicio e índice de carátulas de libretro (1.115 nombres).
- ROM de prueba propia en MIPS (`scripts/n64_prueba.s`, `tests/fixtures/prueba.z64`): azul, verde con A y marca en la EEPROM, rojo si ya había marca, amarillo con la palanca y magenta con un botón C.
- Pruebas: 157 unitarias y 64 de navegador (nueva la de Nintendo 64: palanca, A, botones C, estados y partida). Las de navegador y la de rendimiento usan WebGL por software (`--enable-unsafe-swiftshader`). Rendimiento con la ROM de prueba en el navegador de pruebas, sin tarjeta gráfica: 5,9 ms por fotograma.

## 0.31.0 (16/11/2026)

Mejoras 5 y 6 del análisis de rendimiento, pedidas por el usuario: la emulación en un hilo aparte y el dibujo con la tarjeta gráfica.

- Hilo aparte (5):
  - El núcleo, los fotogramas (con turbo y correr fijo), los estados para rebobinar y el dibujo van en el motor (`src/emulador/motor.ts`), dentro de un hilo propio (`motor.worker.ts`), uno solo para toda la app.
  - `Sesion` se queda en el hilo principal con el ritmo de la pantalla, los botones, el tiempo jugado, el sonido, el rebobinado y el guardado, y habla con el motor por `conexion.ts`. Si el motor aún no ha terminado lo anterior, los fotogramas que tocan se suman al siguiente envío.
  - Cada imagen vuelve pintada y se enseña sin copiarla (`ImageBitmap` y `bitmaprenderer`, con respaldo en 2D).
  - El núcleo que se prepara al abrir la app (v0.28.0) se compila ya en el hilo.
  - Si el hilo no arranca o no contesta en 20 s, el mismo motor va en el hilo principal (respaldo, anotado en el registro). Ajustes, Acerca de, «Emulación en un hilo aparte» lo desactiva para descartar problemas.
  - Medido en el navegador de pruebas con la ROM de DS: el hilo principal pasa de estar ocupado un 50 % del tiempo a un 4 %, con el juego a 60 fotogramas por segundo; con Super Nintendo, del 6 % al 4 %.
- Tarjeta gráfica (6):
  - Pintor con WebGL 2 (`src/emulador/pintor.ts`): el fotograma como textura y cada pantalla como un rectángulo en su sitio (`cuadrosDS`, con prueba frente a `aNucleo`), también las disposiciones de DS. Respaldo en 2D, como antes.
  - Al abrir cada juego se miden los dos y se usa el más rápido en ese aparato. En el navegador de pruebas, que imita la tarjeta por software, gana el 2D (0,3 ms frente a 1,4 ms por imagen). En el iPhone lo dirá el registro («Juego abierto», `pintor` y `pintorMs`).
  - Prueba de navegador que compara las cinco disposiciones de DS píxel a píxel con los dos pintores.
- Registro: «Juego abierto» lleva `hilo`, `pintor` y `pintorMs`; «Rendimiento», `hilo`, `pintor` y `pintarMs`.
- Correr fijo y turbo pasan a `src/emulador/mascaras.ts` (el hilo no puede cargar los ajustes); `mandoJuego.ts` los reexporta.
- Pruebas: 151 unitarias y 63 de navegador. Las que leen píxeles copian el lienzo a uno 2D.

## 0.30.0 (16/11/2026)

Revisión de código de las versiones 0.19 a 0.29 (número 14 del análisis), pedida por el usuario: tres revisiones independientes (bucle del juego, pantallas y gestos, y datos y ajustes), cada hallazgo comprobado antes de corregirlo.

Corregido:

- Ahorrar batería (v0.28.0) contaba llamadas de la pantalla, no tiempo: a 120 Hz, o cuando un fotograma tardaba más de un refresco, el juego podía ir a un 80 % de su velocidad y el sonido cortarse. Ahora se trabaja cuando han pasado unos 33 ms y los refrescos se cuentan en todas las llamadas (`debidos` en `Sesion`).
- Gesto de volver:
  - Un segundo dedo a mitad del gesto dejaba la pantalla movida y el inicio torcido. Ahora cancela el gesto y lo deja todo en su sitio.
  - Un redibujado a mitad del gesto (por ejemplo, al acabar la animación de entrada) quitaba los oyentes. Ahora la función de volver y las opciones van en referencias.
  - La navegación se hace al acabar la animación, sin el salto final.
  - El «volver» deslizando ya no se descarta mientras dura otra animación.
- Apartados de Ajustes: con las animaciones activadas, el gesto de volver no movía el apartado, porque la animación de entrada se quedaba puesta. Ahora usa `backwards`. Prueba de navegador nueva con las animaciones activadas, que fallaba con el código de antes.
- Recuperar una copia de partidas: «Deshacer» devuelve también los estados (con su nombre) y las notas de antes, y borra los estados que trajo la copia y no estaban (`restaurarEstados`, `deshacerEstadosYNotas`). Antes solo devolvía las partidas.
- Zips: un README.md (u otro fichero pequeño con extensión de ROM) dentro de un zip se añadía como juego de Mega Drive. Ahora gana la ROM reconocida por la cabecera y, por extensión, solo valen ficheros de 8 KB o más.
- Mega Drive: se reconoce también con la cabecera de 512 bytes de las copiadoras (`.bin` incluidos).
- Copias: se rechazan las sesiones de una consola desconocida (rompían Estadísticas) y las colecciones que no son listas, con un mensaje claro.
- La pausa por no tocar ya no ejecuta los fotogramas de ese refresco después de pausar.
- Si la apertura de un juego falla, se cierran el hilo del rebobinado, el núcleo y el temporizador.
- Como mucho, dos núcleos compilados en memoria; antes, todos los usados en la sesión.
- Registro: `imagenesSeg` cuenta imágenes dibujadas, no refrescos (a 120 Hz anotaba el doble).
- Inicio: dos recargas cruzadas ya no dejan carátulas rotas en «Seguir jugando».
- Juego:
  - Con el temporizador de sueño puesto, el juego ya no se redibuja cada 5 s mientras se juega.
  - Mientras se colocan los botones, el juego no se reanuda.
  - Si se gira el iPhone durante la edición, se guarda lo hecho en la orientación de antes.
  - En el editor de botones, un segundo dedo no le quita la pieza al primero.
  - El temporizador de sueño marca la opción elegida para VoiceOver.

Revisado y sin cambiar, por diseño o por poco riesgo:

- Guardar en una ranura con nombre conserva el nombre (decisión de la v0.19.0, con prueba).
- La extensión `.gg` o `.sms` manda sobre la región de la cabecera.
- Fuera de un zip, un fichero diminuto con extensión de ROM se sigue aceptando.
- La pausa por no tocar cuenta los cambios de botones, no un botón mantenido, para que un pulgar apoyado no la impida.
- El inicio que asoma debajo al deslizar puede enseñar un recuento de antes durante el gesto; se pone al día al llegar.

Pruebas: 147 unitarias y 61 de navegador.

## 0.29.0 (16/11/2026)

Bloque 3 de las mejoras marcadas por el usuario tras el análisis (7). Terminadas las cinco marcadas (1, 2, 3, 4 y 7).

- Buscador de juegos en el inicio (7): lupa en la cabecera (solo con juegos), campo «Buscar en todas las consolas» con «Cancelar» y resultados de todas las consolas (sin acentos ni mayúsculas, favoritos primero y después el último jugado), con carátula, consola y cuándo se jugó. Un toque abre el juego, donde se dejó si hay estado `auto`. El campo está siempre en la página, plegado, para enfocarlo en el mismo toque y que el iPhone saque el teclado. Mientras se busca, el resto del inicio se oculta.
- Hoja de ruta: el análisis de rendimiento y usabilidad, numerado, en `CLAUDE.md` (hechas 1, 2, 3, 4 y 7; descartada la 8).
- Pruebas: 142 unitarias y 59 de navegador.

## 0.28.0 (16/11/2026)

Bloque 2 de las mejoras marcadas por el usuario tras el análisis (3 y 4).

- Apertura de los juegos (3): el registro anota en «Juego abierto» lo que tarda cada paso, en ms (`leer` la ROM, `nucleo`, `juego` con su partida y primer fotograma, `estado` donde se dejó y `total`), y si el núcleo ya estaba preparado (`nucleoPreparado`). Los núcleos compilados se guardan durante la sesión y se reutilizan (`prepararNucleo` en `src/emulador/nucleo.ts`, con `WebAssembly.compileStreaming` y el `instantiateWasm` de Emscripten); al abrir la app se dejan preparados, con un respiro de 1,2 s, el del último juego y el de la consola más jugada («Núcleo preparado» en el registro, con lo que ha tardado).
- Ahorrar batería (4): ajuste de pantalla por juego (y general), «Ahorrar batería (30 imágenes por segundo)» (`limite30`): el bucle trabaja en uno de cada dos refrescos (uno de cada cuatro a 120 Hz) y hace los fotogramas de los dos, así que el juego va a su velocidad y se dibuja la mitad de veces. La emulación cuesta lo mismo. «Rendimiento» en el registro anota `limite30`.
- Pruebas: 142 unitarias y 58 de navegador (nuevas: apertura con el núcleo preparado y 30 imágenes por segundo con el juego a 60 fotogramas por segundo).

## 0.27.0 (16/11/2026)

Bloque 1 de las mejoras marcadas por el usuario tras el análisis de rendimiento y usabilidad (1 y 2).

- Prueba de rendimiento de los núcleos (1): `npm run rendimiento` (`tests/rendimiento/rendimiento.e2e.ts`, `playwright.rendimiento.config.ts`) carga cada núcleo con su ROM de prueba, sin la app alrededor, y mide los milisegundos por fotograma (mediana de 7 rondas de 1,5 s). Si están los núcleos de la versión anterior en `dist/referencia/nucleos`, los mide en la misma máquina, alternando, y da la diferencia. El flujo de publicación los saca del commit anterior y deja la tabla en el resumen de GitHub, con un aviso (sin fallar) si alguno va más de un 15 % más lento. Ruido medido con los mismos núcleos a los dos lados: un 6 % como mucho.
- Núcleos recompilados con SIMD y optimización entre ficheros (2): `OPTIMIZACION` en `nucleos/compilar.sh` (por defecto `-msimd128 -flto`, que se pasa con `EMCC_CFLAGS`; FCEUmm sin `-flto`) y compilación siempre desde limpio. Frente a la v0.26.2: NES un 43 % menos de tiempo por fotograma, Mega Drive un 14 %, GBA y Super Nintendo entre un 4 y un 10 %, Nintendo DS igual. Mismas versiones de cada núcleo.
- `OPCIONES` de `src/emulador/nucleo.ts` se exporta para la prueba de rendimiento.
- Pruebas: 142 unitarias, 56 de navegador y la de rendimiento.

## 0.26.2 (16/11/2026)

- Cabeceras: el texto baja 20 puntos bajo la franja de la hora (antes 8), porque el usuario aún lo veía algo difuminado. Es el efecto de borde de iOS 26 en las apps de la pantalla de inicio, que difumina una franja bajo la barra de estado y no se puede quitar desde la web; la medida va en `--aire-arriba` (`.cabecera-fija`).
- Pruebas: 142 unitarias y 56 de navegador.

## 0.26.1 (16/11/2026)

Dos cosas informadas por el usuario con captura y registro.

- Volver deslizando: antes, detrás de la pantalla solo había fondo negro y, al soltar, quedaba un instante en negro antes de que entrara Consolas. Ahora el inicio se queda montado debajo de las pantallas apiladas (capa `fondo` en `App.tsx`, oculta en reposo) y el gesto mueve toda la capa: debajo se ve Consolas, desplazada y algo más oscura como en iOS, y al soltar pasa a ser la de arriba sin animación ni recarga (`Inicio` se pone al día con `activa`). Lo mismo en los apartados de Ajustes: la lista se queda debajo y el apartado va encima, con su propio desplazamiento (`useVolverDeslizando` con `mover` y `fondo`).
- Cabecera: su fondo cubre ahora también la franja de la hora y el texto baja 8 puntos (`.cabecera-fija`), fuera de la zona que el iPhone difumina bajo la barra de estado. En el inicio, la biblioteca, las estadísticas y Ajustes.
- Pruebas: 142 unitarias y 56 de navegador (nueva: volver deslizando con toques reales, a medias y del todo, en una biblioteca y en un apartado de Ajustes).

## 0.26.0 (16/11/2026)

Inicio sin tanto desplazamiento: propuesta A, elegida por el usuario entre dos maquetas.

- «Seguir jugando» pasa a una fila deslizable de carátulas: el último juego en grande (150 px) con el botón de jugar, su consola, cuándo y el tiempo jugado; los demás recientes a su lado.
- Consolas en dos columnas, con su dibujo o foto, nombre corto y número de juegos. Las que tienen juegos van de la más jugada a la menos (decisión del usuario; `ordenarConsolas` en `src/lib/biblioteca.ts`: tiempo de todas las sesiones, después número de juegos y después el orden de siempre). Las que no tienen juegos, juntas en una tarjeta «Sin juegos» al final (decisión del usuario). Sin ningún juego, todas como tarjeta.
- Estadísticas pasa a un icono en la cabecera, junto a «+» y Ajustes.
- Con cinco consolas con juegos, todo entra en una pantalla del iPhone; antes ocupaba casi dos.
- Pruebas: 142 unitarias y 55 de navegador.

## 0.25.0 (16/11/2026)

Ajustes por apartados, pedido por el usuario porque la pantalla quedaba muy larga.

- Ajustes pasa a una lista corta al estilo del iPhone: cada apartado con su icono en una baldosa de color, el valor actual a la derecha y chevrón. Cuatro grupos: juego (Sonido, Pantalla, Mando, Para jugar en la cama, Temas del juego y Carátulas), partidas (Guardar y recuperar partidas, Copias de seguridad y Almacenamiento), Aspecto, y Registro con Acerca de.
- Cada apartado abre su propia pantalla con «‹ Ajustes» (`PaginaApartado`), que entra desde la derecha y se cierra también deslizando desde el borde izquierdo; al volver, la lista queda donde estaba. Con «Reducir movimiento», sin animación.
- Acerca de: versión, novedades y los cinco núcleos con sus consolas y licencias (antes solo salían mGBA y Snes9x).
- Pruebas: 139 unitarias y 55 de navegador.

## 0.24.1 (16/11/2026)

A partir de una captura y del registro del usuario (Dragon Quest V en DS).

- Menú del juego: el porcentaje del volumen ya no salta de línea al 100 %.
- Ritmo: tras un refresco perdido, la recuperación de fotogramas se limita a lo que cabe en un refresco si los fotogramas normales caben (`limitarRecuperacion` en `src/emulador/ritmo.ts`, con el coste medio de un fotograma). El registro mostró la DS con la pantalla a 30 Hz: 2 fotogramas de unos 9,5 ms por refresco cabían, pero tras un tropiezo el bucle recuperaba 4 de golpe (38 ms), perdía el siguiente refresco y se quedaba en 15 imágenes por segundo. Ahora vuelve a 30. Si ni los fotogramas normales caben, se mantiene la recuperación completa, para no frenar el juego.
- Registro: la línea «Rendimiento» añade las imágenes por segundo que se ven (`imagenesSeg`) y los fotogramas por segundo que avanza el juego (`juegoSeg`).
- Pruebas: 139 unitarias y 55 de navegador.

## 0.24.0 (16/11/2026)

Bloque C de las mejoras marcadas por el usuario: Mega Drive, Master System y Game Gear (2).

- Genesis Plus GX (libretro, commit `b9c23164`, licencia no comercial), compilado a WebAssembly (2,9 MB). Un solo núcleo para las tres consolas.
- Dos tarjetas nuevas en el inicio (decisión del usuario): Mega Drive aparte (también Genesis) y Master System y Game Gear juntas. Dibujos propios y tema «Negra» (negro, botones gris oscuro y Start rojo; diseño propio, sin marcas).
- Reconocimiento: Mega Drive por «SEGA» en la cabecera (`.md`, `.gen`, `.bin`, `.smd`); Master System y Game Gear por «TMR SEGA» y su región, salvo que la extensión (`.sms` o `.gg`) diga otra cosa. Título interno en Mega Drive.
- Mando: en Mega Drive, A, B y C en fila diagonal (`tresBotones`, `.botones-accion.tres`); en Master System y Game Gear, 1 y 2. Sin Select en las tres; Start, centrado (Pausa en Master System). El mando para juegos de rol y el turbo usan los nombres de cada consola.
- Carátulas: índices de libretro de Mega Drive (2.352), Master System (559) y Game Gear (1.056).
- ROMs de prueba propias de las tres (68000 y Z80, con memoria de partida): azul al arrancar, verde con A o 1 y rojo al volver a abrir si se guardó la partida.
- Pruebas: 135 unitarias y 55 de navegador.

## 0.23.0 (16/11/2026)

Bloque B de las mejoras marcadas por el usuario: la NES (1).

- NES (Famicom) con FCEUmm (libretro, commit `8997c2bf`, GPLv2), compilado a WebAssembly (1,1 MB). Consola propia en el inicio, entre Game Boy Advance y Super Nintendo, con su dibujo y el tema «Ocho bits» (gris claro, franja oscura y A y B rojos; diseño propio, sin marcas). Se reconoce por la cabecera iNES (`.nes`, también en `.zip`). Mando con A, B, Start y Select; rebobinado, estados, turbo y el mando para juegos de rol (menú en Start o Select) funcionan como en el resto. Carátulas: índice de libretro con 13.896 nombres.
- Puente: si el núcleo lee el juego desde su ruta (`need_fullpath`, como FCEUmm), la ROM se deja también como fichero en el sistema de ficheros del módulo. Los cuatro núcleos, recompilados.
- ROM de prueba propia de NES (6502 a mano, mapper 0 con memoria de partida): azul al arrancar, verde con A y rojo al volver a abrir si se guardó la partida.
- Pruebas: 133 unitarias y 52 de navegador.

## 0.22.0 (16/11/2026)

Bloque A de las mejoras marcadas por el usuario (10 y 13).

- Volumen del juego (10): deslizador en el menú del juego, uno para todos los juegos (decisión del usuario), sin tocar el volumen del iPhone (`ajustes.volumen`, `Altavoz.ponerVolumen`).
- Girar la pantalla (13), para jugar tumbado de lado con el bloqueo de orientación del iPhone puesto: en el menú del juego, «No», «A la izquierda» o «A la derecha» (`ajustes.girarPantalla`). Con el iPhone en vertical, el juego se gira un cuarto de vuelta y se coloca como en horizontal.
  - La colocación ya no depende de la orientación del iPhone sino de la del recuadro del juego: el CSS del juego pasa de `@media (orientation)` a consultas de contenedor (`.giro`, `container: juego / size`) y de `vw` y `dvh` a `cqw` y `cqh`.
  - Las zonas seguras se giran con el juego (la Dynamic Island queda a un lado) y los toques se pasan a las coordenadas del juego girado (`src/lib/giro.ts`: cruceta, lápiz de DS, miniatura y editor de botones).
  - Limitación: el menú y los avisos no se giran.
- Pruebas: 132 unitarias y 51 de navegador; las 49 anteriores siguen en verde con el cambio a contenedor.

## 0.21.0 (15/11/2026)

Bloque 3 de las mejoras marcadas por el usuario (11).

- Mover y cambiar de tamaño los botones, por juego: en Menú, Mando, «Mover y cambiar de tamaño los botones». Con el juego en pausa, se arrastra cada pieza (cruceta, botones de acción, L, R, Select y Start) y se cambia su tamaño con − y + (del 60 % al 180 %, en pasos del 10 %); «Restablecer» las devuelve a su sitio y «Listo» guarda. Se guarda por juego y por separado en vertical y en horizontal (`disposicion` en `ajustes.mandos`), con el centro de cada pieza como fracción de la pantalla (`src/lib/disposicionMando.ts`, `EditorMando`). Las piezas movidas mandan sobre cualquier disposición (una mano, juegos de rol, DS).
- Pruebas: 129 unitarias y 49 de navegador.

## 0.20.0 (15/11/2026)

Bloque 2 de las mejoras marcadas por el usuario: Nintendo DS (6, 8, 9 y 10).

- Lado a lado (6): las dos pantallas una junto a otra, sin girar (512 x 192), con la táctil a la derecha (`lado` en `pantallasDS.ts`, con pruebas de los toques). En horizontal, la imagen arriba a todo lo ancho y, debajo, la cruceta, los botones, L y R, las herramientas y Select y Start.
- Tamaño de la miniatura (8): pequeña, mediana o grande en «Grande y pequeña» (`tamanoMiniDS`, por juego). El selector de pantallas de DS pasa a una lista con una línea que explica cada disposición.
- Una mano en DS (9): en vertical, las pantallas igual de grandes que apiladas y el grupo de botones del modo una mano, translúcido y oscuro con borde claro, encima de la parte de abajo de la táctil; en horizontal, la columna del modo una mano de siempre.
- Micrófono y tapa (10): botón «Soplar» en la fila de herramientas (en DS no hay rebobinado), que mientras se mantiene hace que el juego oiga un soplido (L2 en melonDS; el núcleo no admite voz, decisión del usuario). «Cerrar la tapa» en el menú del juego (L3), para los puzles que lo piden; con la tapa cerrada, la imagen se tapa y un toque la abre. En DS en vertical, las herramientas pasan a 40 puntos y Select y Start se centran en el hueco libre.
- Pruebas: 126 unitarias y 48 de navegador.

## 0.19.0 (15/11/2026)

Bloque 1 de las mejoras marcadas por el usuario (20, 22, 15 y 14).

- Temporizador de sueño (20): en el menú del juego, 15, 30, 45 o 60 minutos. Cinco minutos antes avisa («busca dónde guardar»); al acabar, pausa, guarda la partida y el punto donde se dejó y enseña «Hora de dormir», con «Seguir 10 minutos más» o «Salir del juego» (`src/lib/sueno.ts`).
- Pausa si se deja de tocar (22): tras 3, 5 o 10 minutos sin tocar nada (10 por defecto; también «Nunca»), el juego se pausa y se guarda (`pausaSinTocar`, `tocaPausar`). El lápiz de DS cuenta como actividad. En Ajustes, nuevo grupo «Para jugar en la cama» con esto y la intensidad del modo noche.
- Ranuras de estado (15): nueve por juego (antes, tres) y con nombre («Antes del jefe»), que se pone con el lápiz de la ranura y se conserva al volver a guardar en ella (`RANURAS_USUARIO`, `renombrarEstado`, `Estado.nombre`). Van en la copia de partidas (formato 4).
- Turbo (14): por juego, en Menú, Mando, «Turbo», con los botones de cada consola (A y B; X e Y en Super Nintendo y DS; L y R donde los hay). Mientras se mantiene un botón con turbo, el juego lo ve pulsarse y soltarse cada 3 fotogramas, unas diez veces por segundo (`mascaraConTurbo`). En pantalla, el botón lleva una «T».
- Pruebas: 125 unitarias y 44 de navegador; el final del temporizador y la pausa por no tocar se prueban adelantando el reloj del navegador.

## 0.18.0 (15/11/2026)

- Apartado «Pantalla» separado de «Mando» (petición del usuario), en el menú del juego y en Ajustes (`AjustesPantalla`). Pantalla: lo más grande posible, píxeles nítidos, colores como en la consola, imagen de Super Nintendo, pantallas de DS y filtro de imagen. Mando: tamaño de los botones, una o dos manos, mano, opacidad en horizontal y el modo para juegos de rol. En Ajustes, el modo noche va con Pantalla y «Vibrar al pulsar», con Mando.
- Píxeles nítidos y colores como en la consola pasan a guardarse por juego, como el resto de la pantalla (`CLAVES_PANTALLA`); los de Ajustes son los de por defecto. Dentro de un juego solo salen las opciones de su consola (colores en Game Boy, Color y GBA; imagen de Super Nintendo en Super Nintendo; pantallas en DS).
- «Usar los ajustes generales» en cada apartado devuelve a los de por defecto solo lo de ese apartado (`usarControlesGenerales` con `CLAVES_PANTALLA` o `CLAVES_MANDO`).
- Pruebas: 118 unitarias y 39 de navegador.

## 0.17.0 (15/11/2026)

Pantallas de Nintendo DS (paso 3 del plan), pedidas por el usuario para jugar a Hotel Dusk. Por juego, en Menú, Mando, «Pantallas» (`pantallasDS` en `CLAVES_CONTROL`; por defecto en Ajustes, Mando).

- Libro (Hotel Dusk, Last Window, Brain Training): cada pantalla girada un cuarto de vuelta y las dos lado a lado (384 x 256), con la táctil a la derecha o a la izquierda, como se elija en el juego. En horizontal, la imagen pegada al lado de la táctil a casi toda la altura y una columna en el lado libre con guardar y cargar, menú, avance rápido, cruceta, A, B y Start (decisión del usuario: pocos botones); L, R, X, Y y Select no se ven. Reutiliza la columna del modo una mano (`data-mano` contrario a la táctil).
- Grande y pequeña: una pantalla a todo tamaño, con la colocación normal de la consola, y la otra en una miniatura flotante (`MiniaturaDS`) que se arrastra para moverla y se toca para intercambiarlas. Cuál va grande y dónde está la miniatura se guardan por juego (`principalDS`, `miniDS`). Solo es táctil la grande cuando es la de abajo.
- `src/emulador/pantallasDS.ts`: `componer` recoloca y gira las pantallas que da el núcleo (siempre apiladas) y `aNucleo` lleva cada toque de la imagen que se ve a la pantalla táctil real, con pruebas de las cuatro esquinas en cada giro. Comprobado en el navegador que el giro dibujado y la traducción de toques coinciden.
- La colocación de DS en vertical a todo lo ancho (v0.12.0) queda solo para «Apiladas».
- Pruebas: 117 unitarias y 38 de navegador.

## 0.16.0 (15/11/2026)

- Modo noche, para jugar en la cama (petición del usuario): interruptor en el menú del juego que se recuerda entre partidas. Una capa encima de la pantalla del juego la multiplica por un color oscuro y cálido (`COLOR_NOCHE`): oscurece más que el brillo mínimo del iPhone y quita luz azul, con imagen, botones y herramientas a la vez. No recoge toques y el menú no se oscurece. Intensidad suave, media o muy oscura en Ajustes, Imagen. Sin vibración mientras está encendido (`vibracionActiva`).
- Hoja de ruta: el resto de propuestas de usabilidad y para jugar en la cama, anotadas en las filas «Mejoras» de `CLAUDE.md`.
- Pruebas: 112 unitarias y 36 de navegador.

## 0.15.0 (15/11/2026)

Tres mejoras de usabilidad aprobadas por el usuario (8, 9 y 11 de la lista).

- Estado de cada juego: pendiente, jugando, terminado o abandonado (`Juego.estado`, `Juego.terminado`). Sin elegir, «jugando» si ya se ha jugado y «pendiente» si no (`estadoDe`); abrir un pendiente lo pasa a «jugando» (`alAbrir`). Se cambia en las opciones del juego, con la fecha al terminarlo. En la biblioteca, filtro por estado con su recuento y distintivo «Terminado» en la carátula. En Estadísticas, «Tu colección»: cuántos hay de cada estado y los terminados con su fecha. Favorito y estado viajan en la copia de partidas (formato 3, `fichas`) y se recuperan en los juegos que están en la biblioteca.
- «Seguir jugando» en el inicio: el último juego en grande y hasta cuatro más debajo, sin los terminados ni los abandonados (`seguirJugando`).
- Filtros de imagen, por juego (Menú, Mando) o por defecto (Ajustes, Mando): ninguno, según la consola (rejilla de LCD en las portátiles y líneas de tele en Super Nintendo), rejilla LCD o líneas de tele. Es una capa encima de la imagen con el tamaño exacto de cada píxel del juego (`--px` y `--py`), que no recoge toques. Por defecto, ninguno.
- Pruebas: 110 unitarias y 35 de navegador.

## 0.14.0 (15/11/2026)

Las cinco primeras mejoras de la revisión de la app, aprobadas por el usuario.

- Punto de control: el estado «auto» se guarda también cada 5 minutos de juego (`MS_PUNTO_CONTROL` en `Sesion`), no solo al salir o pasar a segundo plano. Si algo falla, se pierden 5 minutos como mucho.
- Aviso para guardar la copia de partidas en el inicio, si hay partidas y nunca se ha guardado una copia o la última tiene 14 días o más (`necesitaCopia`). «Guardar copia» la comparte (solo partidas y notas, sin estados, para que pese poco) y «Más tarde» lo calla tres días. La fecha se anota en cualquier exportación que llegue a guardarse (`exportarCopia`, `ajustes.ultimaCopia`).
- Colores como en la consola (Ajustes, Imagen, activado por defecto): corrección de color de mGBA en modo «Auto» (`mgba_color_correction`): la de GBA en los juegos de GBA y la de Game Boy Color en los de Color; la Game Boy clásica conserva su paleta. Se aplica en marcha.
- Biblioteca: búsqueda sin acentos ni mayúsculas (en el nombre y en el título de la ROM), orden por recientes, nombre o más jugados (`ajustes.ordenBiblioteca`) y favoritos en su propio grupo, arriba, con una estrella en la carátula (`Juego.favorito`, `prepararBiblioteca`).
- Notas por juego, desde la biblioteca y desde el menú del juego, que se guardan solas (`EditorNotas`). Van en un almacén aparte (IndexedDB versión 4, `notas`): se conservan si se quita el juego y viajan en la copia de partidas (formato 2; las copias del formato 1 se siguen leyendo). Escribiendo una nota, el teclado ya no pulsa botones del juego.
- Pruebas: 104 unitarias y 32 de navegador. Las pruebas de navegador que comparan colores exactos van sin la corrección de color.

## 0.13.3 (15/11/2026)

- Ajustes de pantalla y botones por juego (petición del usuario): pantalla grande, imagen de Super Nintendo, tamaño de los botones, una o dos manos, la mano y la opacidad en horizontal. Dentro de un juego, Menú, Mando, se cambian solo para ese juego («Pantalla y botones de este juego»); los de Ajustes, Mando, son los de por defecto para los juegos que no tienen los suyos. «Usar los ajustes generales» quita los propios y conserva el modo JRPG (`controlesDe`, `cambiarMandoJuego`, `usarControlesGenerales` en `src/lib/mandoJuego.ts`; se guardan en `ajustes.mandos`).
- La imagen de Super Nintendo solo aparece en los juegos de Super Nintendo.
- Pruebas: 96 unitarias y 29 de navegador.

## 0.13.2 (15/11/2026)

- Cruceta pensada para el pulgar (el usuario no terminaba de controlarla): las rectas ocupan 60 grados y las diagonales 30 (antes, 45 cada una), lo pulsado se mantiene hasta 10 grados más allá de su sector y la zona muerta del centro tiene margen (pulsar al 22 % del radio, soltar al 12 %), para que no salte entre direcciones en las fronteras ni parpadee al pasar por el medio (`direccionCruceta` con `anterior`). La cruceta recoge los toques hasta un 25 % más allá de su dibujo.
- Modo JRPG: opción por juego «Sin diagonales» (cuatro direcciones, 90 grados cada una), para los juegos que se mueven por casillas.
- Modo JRPG: «Correr» pasa de la fila de herramientas a un botón debajo de la A, dentro del mando (`data-accion`), a petición del usuario. Con correr activo enseña «B fijo» o «Y fijo».
- Pruebas: 93 unitarias y 28 de navegador.

## 0.13.1 (15/11/2026)

- Reiniciar un juego de DS lo rompía y después no se podía abrir (informado por el usuario). Causa: el puente liberaba la ROM nada más cargarla, suponiendo que el núcleo tenía su copia; melonDS guarda el puntero y la vuelve a leer al reiniciar, así que leía memoria liberada («Out of bounds memory access»). Al cerrar se guardaba el estado «auto» de ese núcleo roto y, al abrir, ese estado tumbaba el módulo («Aborted()») o la página entera. Ahora la ROM se conserva hasta descargar el juego. Los tres núcleos, recompilados.
- Si el núcleo falla durante el juego o al reiniciar, la sesión se para, lo anota en el registro y ya no guarda ni la partida ni el estado «auto» (`Sesion.fallar`, `alFallar`). Lo guardado antes del fallo queda a salvo.
- Si no se puede cargar el punto donde se dejó, el juego se abre con su partida guardada y avisa. Si la vez anterior ese punto tumbó la página (no hay error que recoger), una marca en el dispositivo (`puchiemulator-cargando-auto`) hace que la siguiente apertura se lo salte.
- Pruebas: 90 unitarias y 28 de navegador (reiniciar DS tres veces y volver a abrir; apertura tras una caída).

## 0.13.0 (15/11/2026)

- Mando para juegos de rol, por juego (petición del usuario; elegida la disposición «A grande» y «correr fijo con B o con Y»). Interruptor en Menú, Mando, «Este juego» (`ajustes.mandos`, por identificador del juego; `src/lib/mandoJuego.ts`).
  - A al 50 % del área de botones, donde descansa el pulgar; B abajo a su izquierda; el botón de menú del juego encima, con la leyenda «Menú» y su letra; X e Y que no hacen de menú, más pequeños a la izquierda (`.botones-accion.jrpg`). Las posiciones son proporcionales: valen en vertical, en horizontal, con una mano y en DS.
  - Botón de menú: X, Y, Start o Select en Super Nintendo y DS (X por defecto, como en Final Fantasy y Chrono Trigger); Start o Select en GBA y Game Boy (Start por defecto).
  - Correr fijo: herramienta con huellas que deja pulsado B o Y (Y solo en Super Nintendo y DS) y otro toque lo suelta. Si se toca el botón fijo, se suelta tres fotogramas para que el juego vea una pulsación nueva (`mascaraConCorrer`). En DS va con guardar y cargar; en horizontal, en una segunda fila.
- Pruebas: 90 unitarias y 26 de navegador.

## 0.12.1 (15/11/2026)

- Nintendo DS en español, pedido por el usuario: sin firmware, melonDS crea uno con el idioma de `melonds_language`, que ahora es `Spanish`. Los juegos multilingües (casi todos los europeos) arrancan en español; los que solo traen inglés siguen igual.
- GBA, Super Nintendo y Game Boy no tienen idioma de consola: el idioma va en la propia ROM (versión española o europea multilingüe).
- La ROM de prueba de DS lee el idioma de la consola y pinta la pantalla de rojo si no es el español; la prueba de navegador lo comprueba.

## 0.12.0 (15/11/2026)

- Sonido metálico (informado con Nintendo DS, también en GBA y Super Nintendo): la interpolación lineal de `Remuestreador` dejaba pasar imágenes del sonido por encima de la mitad de la frecuencia del núcleo (16 kHz en DS y Super Nintendo), que a 48 kHz se oyen como un brillo metálico. Ahora es un filtro sinc con ventana de Kaiser (16 coeficientes, 256 fases interpoladas, corte al 92 % y más bajo en avance rápido). Error frente al tono ideal: menos de -60 dB a 1 kHz y de -50 dB a 8 kHz. Retraso añadido: 8 muestras de entrada (0,25 ms).
- melonDS: interpolación cúbica y salida a 16 bits (`melonds_audio_interpolation`, `melonds_audio_bitrate`); por defecto iba sin interpolar y a 10 bits. Son opciones del núcleo: no hace falta recompilarlo.
- Pantallas de 120 Hz: en el iPhone 17 el refresco se medía entre 121 y 138 Hz (la media móvil se quedaba con los intervalos cortos) y el juego salía de la sincronía con la pantalla. `Refresco` usa ahora la mediana de los últimos 90 intervalos, con los de varios refrescos divididos antes, y la ajusta a la frecuencia habitual más cercana (`estimarRefresco`). En sincronía se cuentan los refrescos perdidos (`refrescosPasados`) para que el juego no se frene.
- Registro: la medida de rendimiento ya no se reinicia al abrir el menú (por eso no salían líneas de DS); se acumula el tiempo de juego, se anota cada 30 s y al salir si hay al menos 5 s. Incluye los segundos medidos.
- Nintendo DS en vertical: las dos pantallas a todo lo ancho y lo alto posible (en el iPhone 17, de 291 a 402 puntos de ancho), con la cruceta, los botones y L y R translúcidos encima de la pantalla táctil (relleno oscuro con borde claro) y una fila abajo con guardar y cargar, Select y Start, avance rápido y el menú (`data-sistema` en `.juego`). El modo una mano no cambia.
- Pruebas: 85 unitarias y 25 de navegador.

## 0.11.2 (15/11/2026)

- Dynamic Island en vertical (informado con Nintendo DS): tras girar el iPhone, iOS puede dejar `env(safe-area-inset-top)` a 0 en vertical y la imagen sube bajo la isla. `src/lib/zonaSegura.ts` mide la zona segura en cada cambio de orientación, recuerda la mayor de cada orientación y la pone en `--zona-*`; el juego usa el máximo entre lo que dice iOS y lo recordado. Las medidas van al registro («Zona segura»).
- Pruebas: 80 unitarias y 25 de navegador.

## 0.11.1 (15/11/2026)

- Sonido metálico en GBA y Super Nintendo (desde la 0.10.0): la cola del altavoz solo se conocía cada 50 ms y entre medias solo se sumaba lo enviado, así que el ajuste de ritmo bajaba y subía el tono unas 20 veces por segundo (0,47 %, unos 8 cents, en la simulación). Ahora `ControlRitmo` estima la cola de forma continua (restando lo que ya ha sonado) y suaviza el ajuste (en torno a un segundo); en sincronía con la pantalla, el altavoz recibe la velocidad real del juego desde el principio. Variación del tono en la simulación: menos del 0,02 %.
- GBA: filtro de agudos de mGBA activado (60 %), como el altavoz de la consola.

## 0.11.0 (15/11/2026)

- Nintendo DS en pruebas (paso 1 del plan: viabilidad). melonDS (libretro, commit `4081e835`, GPLv3) compilado a WebAssembly en un solo hilo, sin OpenGL y con su BIOS libre (1,4 MB). Medido en este servidor: 10,3 ms por fotograma en Node y 7,6 ms de media en el navegador, a 60 Hz sincronizados, con una ROM de prueba propia que mantiene el procesador al 100 %.
- Puente: puntero de libretro (`pf_puntero`) para la pantalla táctil; el módulo exporta `FS`. Los tres núcleos recompilados.
- melonDS guarda la partida en un fichero (`/sistema/juego.sav`): `Nucleo` lo deja antes de cargar y lo lee para guardarlo en el iPhone como las demás (`PARTIDA_EN_FICHERO`).
- Sistema y consola `nds` («En pruebas»): `.nds` (también en `.zip`, hasta 512 MB), dos pantallas apiladas (256 x 384), mando con A, B, X, Y, L, R, Start y Select, táctil en la imagen (`Tactil` en `Mando`), sin rebobinado (`rebobinado: false`, decisión del usuario), dibujo propio en el inicio y carátulas (7.335 nombres).
- Licencia GPLv3 para el repositorio (decisión del usuario; necesaria para incluir melonDS). Cada núcleo mantiene la suya.
- ROM de prueba propia de DS (ARM9 ensamblado con llvm-mc).
- Pruebas: 76 unitarias y 25 de navegador.

## 0.10.0 (15/11/2026)

- Rendimiento (lag en Super Mario World): el rebobinado compara y comprime los estados en un hilo aparte (`rebobinado.worker.ts`, `Historial`); en el principal solo queda copiar el estado (unos 8 ms menos cada 10 fotogramas en Super Nintendo). Ritmo sincronizado con la pantalla (`ritmo.ts`: un número fijo de fotogramas por refresco si la consola va a menos de un 1,2 % de la pantalla, o de la mitad o el doble); el sonido absorbe la diferencia con un ajuste de hasta el 1 % (antes, 0,5 %). Medidas de rendimiento cada 30 s en el registro (pantalla, consola, ritmo, media, máximo y refrescos largos).
- Transiciones al estilo iOS (guía 4.2 y 5): cada pantalla en su capa (`.capa`), entrar desde la derecha con la anterior desplazada un tercio, volver al revés, sin repetir la animación al volver deslizando, juego con fundido; 0,5 s con `cubic-bezier(.32,.72,0,1)`; toques ignorados durante la animación; sin animación con «Reducir movimiento».
- Game Boy Advance vuelve a ser una consola aparte; Game Boy y Game Boy Color siguen juntas (decisión del usuario).
- Pruebas: las de navegador van con «Reducir movimiento» salvo la de transiciones. 75 unitarias y 24 de navegador.

## 0.9.0 (15/11/2026)

- Tamaño de la imagen calculado en `Juego.tsx` (ResizeObserver sobre la zona de la pantalla) con la proporción de la consola, en lugar de `object-fit`: permite estirar a otra proporción. Super Nintendo a 4:3 por defecto (`snesAspecto`), con la opción de píxel exacto (8:7) en Mando. En horizontal, 520 px de ancho a toda la altura frente a 445; en vertical, 4:3 es algo más baja. El modo una mano alinea la imagen con `justify-content` en lugar de `object-position`.
- En horizontal, el menú va junto a guardar y cargar (fila bajo L) y las herramientas pasan a 40 px; nada en el centro de la imagen.
- Game Boy Advance se une a Game Boy y Game Boy Color: la consola de la app «Game Boy» (`CONSOLAS_APP.gb`) incluye los tres sistemas, con un dibujo de las tres portátiles. Cada juego conserva su tema y sus opciones. La foto de consola de Game Boy Advance, si la había, deja de usarse.
- Pruebas: 70 unitarias y 23 de navegador.

## 0.8.0 (15/11/2026)

- Game Boy y Game Boy Color juntas en la app (`Consola` y `CONSOLAS_APP` en `src/lib/sistemas.ts`, `consolaDe`): una tarjeta en el inicio con las dos consolas dibujadas, una biblioteca conjunta («Game Boy y Color»), avisos al añadir y estadísticas por consola agrupadas. Por dentro siguen siendo dos sistemas: cada juego conserva su tema, su paleta y sus opciones del núcleo. La foto de consola de Game Boy se mantiene; la que hubiera de Game Boy Color deja de usarse.
- Pruebas: 70 unitarias y 22 de navegador.

## 0.7.0 (15/11/2026)

- Super Nintendo con Snes9x (libretro, commit `fae2fea0`), compilado a WebAssembly en un solo hilo (2,9 MB) con el mismo puente. Es C++: se enlaza con `em++` y el puente se compila aparte como C. En modo estático, el script añade zlib 1.3.1 y las piezas de ficheros de libretro-common. Opciones: región automática y recorte del sobrebarrido.
- Sistema `snes` (`.sfc`, `.smc`, `.swc` y `.fig`, también dentro de un `.zip`), título interno leído de la cabecera LoROM o HiROM, con o sin la cabecera de 512 bytes de las copiadoras. Lista común `CONSOLAS`.
- Mando con X e Y (`cuatroBotones`): rombo con X arriba, A a la derecha, B abajo e Y a la izquierda, en dos manos y en una mano, en vertical y en horizontal.
- Tema Super (por defecto en Super Nintendo) con los cuatro botones de colores (`--boton-a`, `--boton-b`, `--boton-x`, `--boton-y`); en el resto de temas, X e Y van como A y B. Dibujo propio de la consola y su mando en el inicio.
- Carátulas de Super Nintendo (índice de libretro, 3.778 nombres); la elección automática evita también muestras y reediciones de Switch Online.
- ROM de prueba propia de Super Nintendo (65816 ensamblado a mano en `scripts/roms_prueba.py`): azul, verde con A, y rojo si la SRAM tiene la marca.
- Pruebas: 70 unitarias y 21 de navegador.

## 0.6.0 (15/11/2026)

- Tiempo jugado: cada partida es una sesión (almacén `sesiones`, IndexedDB versión 3) con juego, nombre, consola, inicio, fin y tiempo jugado. `Sesion` cuenta el tiempo con el juego en marcha, se para tras 10 minutos sin cambios en los botones (`INACTIVIDAD_MS`) y lo guarda cada 30 s, al pausar, al pasar a segundo plano y al salir.
- Estadísticas (`src/lib/estadisticas.ts`, funciones puras, y `src/pantallas/Estadisticas.tsx`): periodo (semana, mes, año, siempre), total y media al día, partidas, media por partida, racha y mejor racha, juegos distintos, tiempo por día o por mes, tus juegos, por consola, cuándo juegas (por hora) y récords. El tiempo de una sesión se reparte en proporción entre los días y horas que abarca. Gráficos de un solo tono, con el detalle al tocar cada barra.
- Tiempo en la ficha de cada juego, en su detalle, en «Seguir jugando», en el menú del juego y entrada a Estadísticas en el inicio.
- La copia de partidas lleva las sesiones (campo opcional `sesiones`); al recuperarla no se duplican.
- Pruebas: 67 unitarias y 20 de navegador.

## 0.5.0 (15/11/2026)

- Pantalla lo más grande posible (`pantallaGrande`, activada por defecto, `.juego.grande`): sin margen ni marco; en vertical de borde a borde (en GBA, en torno a un 15 % más) y en horizontal a toda la altura, con los controles translúcidos encima de los bordes.
- Modo una mano también en horizontal (`.juego.una-mano` en la media horizontal): pantalla a toda la altura pegada al lado contrario a la mano (`object-position`) y columna de controles con L y R, A y B, la cruceta y Select y Start; herramientas en columna junto a ella. Tamaño de la columna limitado por el alto (`--col`).
- Franja negra abajo en la app instalada: durante el juego, `html` y `body` toman el color de abajo del tema (`Tema.abajo`).
- Pruebas: 55 unitarias y 19 de navegador.

## 0.4.0 (15/11/2026)

- Carátulas automáticas (`src/lib/caratulasAuto.ts`), activadas por defecto en Ajustes (`caratulasAuto`): al añadir un juego, y al abrir la app para los que quedaron pendientes sin conexión, se busca su carátula y se pone solo si la coincidencia es segura (`elegirAutomatica`: mismo nombre de fichero que la carátula o mismo título, con la región del fichero o, si no la dice, la europea o española; nunca demos, prototipos ni reediciones si hay otra). Una búsqueda por juego (`Juego.caratulaBuscada`); lo que elige o quita el usuario manda. «Buscar ahora las que faltan» en Ajustes. Las búsquedas van en fila y no pisan una carátula puesta a mano ni recrean un juego quitado.
- «Edición» cuenta como palabra vacía al comparar títulos.
- Pruebas: 55 unitarias y 16 de navegador.

## 0.3.0 (15/11/2026)

- Inicio con las consolas (`src/pantallas/Inicio.tsx`): tarjeta por consola con su dibujo propio (`src/componentes/Consolas.tsx`, sin logotipos) o una foto del usuario (almacén `caratulas`, clave `consola-<sistema>`), recuento de juegos y «Seguir jugando» con el último juego.
- Biblioteca por consola como pantalla apilada («‹ Consolas» y volver deslizando desde el borde). Añadir juegos (`useAnadirJuegos`) desde el inicio o desde cualquier biblioteca: cada juego va a su consola y el aviso dice a cuál. Al salir de un juego se vuelve a la biblioteca de su consola.
- Mando: tamaño de los botones (0,8, 1, 1,15 y 1,3, variable `--escala`) y modo una mano en vertical para la mano derecha o la izquierda (`.juego.una-mano[data-mano]`): cruceta, A, B, L, R, Select, Start y la fila de herramientas agrupados abajo, al alcance del pulgar, con límites para que nada se salga en un iPhone pequeño. Hoja «Mando» en el menú del juego y sección en Ajustes (`AjustesMando`).
- Pruebas: 50 unitarias y 15 de navegador.

## 0.2.0 (15/11/2026)

- Guardar y cargar rápido: botones fijos en la pantalla de juego (ranura `rapida`), con «Deshacer» al cargar (`Sesion.deshacerCarga`).
- Rebobinar manteniendo pulsado: un estado cada 10 fotogramas, guardado como diferencia XOR comprimida con el siguiente (`src/emulador/rebobinado.ts`), hasta 180 estados (unos 30 s) o 48 MB; cada estado guarda los botones de ese momento para rehacer su imagen. Avance rápido x2 y x4 con el sonido acelerado.
- Carátulas: índice de nombres de libretro-thumbnails para GB, GBC y GBA (`public/caratulas`, `scripts/indice_caratulas.py`), búsqueda local por parecido con preferencia por la edición europea (`src/lib/caratulas.ts`), descarga de la elegida reducida a JPEG de 400 px, foto propia y quitar con «Deshacer». IndexedDB versión 2 con el almacén `caratulas`. Biblioteca en cuadrícula de tres columnas con pulsación larga para las opciones.
- Temas de la pantalla de juego (`src/lib/temas.ts`, `SelectorTema`): Oscuro, Clásica, Advance, Baya, Kiwi, Turquesa, Amarilla y Uva, diseños propios sin logotipos; por consola y desde el menú del juego. Paleta de Game Boy (`mgba_gb_colors`): verde original con la Clásica, o elegida a mano, también en mitad de la partida.
- Guía de usabilidad (`docs/guia-usabilidad-iphone.md`): registro de 400 entradas con captura de errores (`src/lib/registro.ts`), copias de seguridad diarias de las partidas (7) y previa antes de recuperar o restaurar (`src/lib/seguridad.ts`), «Deshacer» al quitar un juego, borrar una partida, cambiar el nombre y recuperar una copia, confirmaciones como hoja de acciones, hojas que se cierran arrastrando, volver deslizando desde el borde en Ajustes, vibración con el interruptor oculto, título de 22 px, «Reducir movimiento», `theme-color` según el tema, bienvenida, vuelta a la biblioteca tras dos horas fuera y novedades en Ajustes.
- Pruebas: 50 unitarias y 13 de navegador.

## 0.1.0 (15/11/2026)

Fase 1.

- Núcleo mGBA (libretro, commit 7a12d6d4) compilado a WebAssembly en un solo hilo con Emscripten 4.0.10, enlazado con un puente propio (`nucleos/puente.c`): imagen en RGBA, sonido, botones, partida guardada, reloj del cartucho y estados.
- Biblioteca: añadir desde Archivos (varios a la vez, también `.zip`), reconocimiento por cabecera o extensión, identificador por SHA-1, cambiar el nombre, quitar (conserva la partida) y borrar la partida.
- Juego a pantalla completa en vertical y horizontal, mando táctil multitáctil con cruceta de ocho direcciones, teclado y mandos físicos.
- Guardado automático de la partida en IndexedDB, estado `auto` para seguir donde se dejó, tres ranuras de estado con captura.
- Sonido con AudioWorklet, remuestreo y ajuste de ritmo; opción de sonar con el iPhone en silencio.
- Copia de partidas en un archivo JSON (Guardar en Archivos) y recuperación.
- PWA sin conexión con aviso de versión nueva y novedades.
- Pruebas: 30 unitarias y 7 de navegador con ROMs de prueba propias.
