/**
 * Juegos de PlayStation 2 que necesitan las cuentas con decimales con todo el alcance de la consola (v0.168.0, `ps2_ajuste` 113).
 *
 * La PlayStation 2 no tiene infinitos ni «no es un número»: con el exponente más alto, los números siguen creciendo. El núcleo
 * los deja en el mayor que admiten los procesadores de ahora, que es más barato y a casi ningún juego le importa. Estos guardan
 * ahí un valor especial y después lo comparan: sin esto, en X-Men Origins: Wolverine una valla solo se veía en una imagen de
 * cada ocho. Los códigos de disco son los que PCSX2 tiene anotados con ese mismo problema
 */
const CODIGOS = [
  // Bully
  'SLES53561 SLPS25879 SLPS25950 SLUS21269',
  // Call of Duty 3
  'SLES54166 SLES54167 SLES54168 SLUS21426',
  // Castlevania: Lament of Innocence
  'SLES52118 SLKA25082 SLPM61062 SLPM65406 SLPM65444 SLPM66325 SLUS20733',
  // Chou Saisoku! Zokusha King B.U.
  'SLPM62486',
  // D1 Grand Prix
  'SLPM60260 SLPM60270 SLPM60271 SLPM65863 SLPM66144 SLUS21416',
  // Dark Chronicle
  'PAPX90506 SCES51190 SCKA20014 SCKA20075 SCPS15033 SCPS19215 SCPS19306 SCPS55048 SCUS97213 SCUS97229',
  // Destroy All Humans! 2
  'SLUS21439',
  // Digimon Rumble Arena 2
  'SLES52631 SLKA25254 SLPS25383 SLUS21067',
  // Drakengard
  'SCAJ20020 SLES52322 SLPM55080 SLPM65266 SLUS20732 SLUS29087',
  // Elvandia Story
  'SLPM66585',
  // Enthusia Professional Racing
  'SLES53125 SLPM61110 SLPM65948 SLPM66257 SLPM68519 SLUS20967',
  // Evergrace
  'SLPS25003',
  // Final Fantasy X
  'SCED50642 SCES50490 SCES50491 SCES50492 SCES50493 SCES50494 SLKA25214 SLPM65115 SLPM66124 SLPM66677',
  'SLPM67513 SLPS25050 SLPS25088 SLPS72501 SLUS20312',
  // Final Fantasy X-2
  'SCAJ20068 SCAJ25012 SLAJ25012 SLED51921 SLES51815 SLES51816 SLES51817 SLES51818 SLES51819 SLKA25144',
  'SLPM65478 SLPM66125 SLPM66678 SLPS25250 SLUS20672',
  // Hot Wheels: Beat That!
  'SLES54971 SLUS21628',
  // Klonoa 2: Lunatea's Veil
  'SCES50354 SLPM60138 SLPS25033 SLPS73404 SLUS20151 SLUS28004',
  // Lemony Snicket's A Series of Unfortunate Events
  'SLES52807 SLES52808 SLES52809 SLES52810 SLES52825 SLUS21078',
  // Let's Make a Soccer Team!
  'SLES54151 SLPM66316 SLPM66644',
  // Max Payne
  'SLES50325 SLES50326 SLPS25244 SLUS20230',
  // Max Payne 2: The Fall of Max Payne
  'SLES51954 SLES52256 SLES52336 SLES52337 SLES52338 SLUS20814',
  // Mega Man X7
  'SLES51885 SLKA25115 SLPM60207 SLPM65331 SLUS20487',
  // Moorhuhn Fun Kart 2008
  'SLES55122',
  // Motorbike King
  'SLES52518',
  // Need for Speed: Carbon
  'SLAJ25091 SLED54312 SLES54321 SLES54322 SLES54323 SLES54324 SLES54402 SLES54492 SLES54493 SLKA25185',
  'SLPM55061 SLPM66617 SLPM66869 SLUS21493 SLUS21494 SLUS29193',
  // Shadow Hearts
  'SLES50677 SLES50822 SLPM60145 SLPS25041 SLPS73418 SLUS20347',
  // Shinobido
  'SCES53931 SLKA25389 SLPM66091 SLPM66358 SLPM66556',
  // Shrek the Third
  'SLES54770 SLES54771 SLES54774 SLUS21454',
  // Spider-Man: Web of Shadows
  'SLES55372 SLUS21822',
  // SWAT: Global Strike Team
  'SLES51997 SLES52097 SLUS20433',
  // The Powerpuff Girls: Relish Rampage
  'SLES51134 SLUS20585',
  // Toy Golf Extreme
  'SLES55049',
  // X-Men Origins: Wolverine
  'SLES55494 SLES55495 SLUS21880',
  // Ys IV: Mask of the Sun: A New Theory
  'SLPM65926',
  // El disco de prueba propio (`prueba-ps2-decimales.iso`)
  'PUCH00001',
]
const DECIMALES_ENTEROS = new Set(CODIGOS.flatMap((c) => c.split(' ')))
export const decimalesEnteros = (serie: string): boolean => DECIMALES_ENTEROS.has(serie)
