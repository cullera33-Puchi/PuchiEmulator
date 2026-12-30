/**
 * Apartado «Pantalla» (v0.18.0): todo lo de la imagen, separado de los botones. Dentro de un juego,
 * los cambios son solo para ese juego y solo salen las opciones de su consola; en Ajustes, son los
 * de por defecto para los juegos que no tienen los suyos.
 */
import { ESCALAS_PSX, escalaPsx, etiquetaFactor, factor3ds, FACTORES_3DS, FACTORES_DC, FACTORES_GC, FACTORES_N64, FACTORES_PS2, FACTORES_PSP, FACTORES_PSX, factorDc, factorGc, factorN64, factorPs2, factorPsp, factorPsx, medida3ds, segunda3ds, FACTORES_SEGUNDA_3DS, type Segunda3ds, medidaDc, medidaGc, medidaN64, medidaEscalaPsx, medidaPs2, medidaPsp, medidaPsx, type EscalaPsx, type FactorN64, type Resolucion3ds, type ResolucionDc, type ResolucionGc, type ResolucionPs2, type ResolucionPsp, type ResolucionPsx } from '../lib/resolucion'
import { cambiarAjustes, useAjustes } from '../lib/ajustes'
import { CLAVES_PANTALLA, cambiarMandoJuego, controlesDe, tieneControlesPropios, usarControlesGenerales, type ControlesMando } from '../lib/mandoJuego'
import type { PackGuardado } from '../lib/almacen'
import type { Sistema } from '../lib/sistemas'
import { dosPantallas, esLibro, pasosDe, pasosPosibles, type Pantallas3ds, type PantallasDS } from '../emulador/pantallasDS'
import { Check } from 'lucide-react'
import { Interruptor, Segmentado } from './Interfaz'
import { conDibujoAparteGc, dibujoAparteGc } from '../lib/discoGc'
import { conMejora, siempreSuave } from '../lib/mejora'
import { conForzado, conPanoramico, panoramicoDe, type Panoramico } from '../lib/panoramico'
import { admiteParches } from '../lib/packsTexturas'

/** Disposiciones de DS, con una línea que explica cada una. */
const OPCIONES_DS: ['apiladas' | 'lado' | 'libro' | 'grande' | 'una', string, string][] = [
  ['apiladas', 'Apiladas', 'Una encima de otra, como en la consola'],
  ['lado', 'Lado a lado', 'Una junto a otra, con el iPhone en horizontal'],
  ['libro', 'Libro', 'Giradas, para Hotel Dusk y juegos parecidos'],
  ['grande', 'Grande y pequeña', 'Una grande y la otra en miniatura, que se mueve'],
  ['una', 'Solo una', 'Lo más grande posible, y un botón con flechas para pasar a la otra'],
]

/** Las de 3DS (v0.89.0): las coloca el núcleo, sin «libro» */
const OPCIONES_3DS: [Pantallas3ds, string, string][] = [
  ['apiladas', 'Apiladas', 'Una encima de otra, como en la consola'],
  ['lado', 'Lado a lado', 'Una junto a otra, con el iPhone en horizontal'],
  ['intermedia', 'Intermedia', 'Una grande y la otra algo menor a su lado. La que sale sola con un mando enganchado'],
  ['grande', 'Grande y pequeña', 'Una grande y la otra pequeña a su derecha, y un botón con flechas para cambiarlas'],
  ['una', 'Solo una', 'Lo más grande posible, y un botón con flechas para pasar a la otra'],
]

/** Lo que se cambia aquí dentro de un juego: el ahorro de batería está en su menú (v0.124.0) */
const CLAVES_AQUI = CLAVES_PANTALLA.filter((k) => k !== 'limite30' && k !== 'ahorroCalor')

export function AjustesPantalla({ juego }: { juego?: { id: string; sistema: Sistema; serie?: string; texturas?: PackGuardado; alElegirTexturas?: () => void; pantallas?: string } } = {}) {
  const ajustes = useAjustes()
  const a = juego ? controlesDe(ajustes, juego.id) : ajustes
  const cambiar = (cambio: Partial<ControlesMando>) => (juego ? cambiarMandoJuego(juego.id, cambio) : cambiarAjustes(cambio))
  const s = juego?.sistema
  // La disposición que se ve (v0.94.1): con el mando enganchado, la app pone otra si no se ha elegido ninguna
  const pantallasDS = s === 'nds' && juego?.pantallas ? (juego.pantallas as PantallasDS) : a.pantallasDS
  const pantallas3ds = s === 'n3ds' && juego?.pantallas ? (juego.pantallas as Pantallas3ds) : a.pantallas3ds
  // Entre qué disposiciones pasa el botón en este juego (v0.187.0)
  const pasos = juego && s && dosPantallas(s) ? pasosDe(s, ajustes.mandos[juego.id]?.pasosPantallas, window.innerWidth > window.innerHeight) : []
  const verSnes = !s || s === 'snes'
  const verDS = !s || s === 'nds'
  const verN64 = !s || s === 'n64'
  const verPsx = !s || s === 'psx'
  const verPs2 = !s || s === 'ps2'
  const verGc = !s || s === 'gc'
  const verDc = !s || s === 'dc'
  const verPsp = !s || s === 'psp'
  const ver3ds = !s || s === 'n3ds'
  const verVita = !s || s === 'vita'
  const verMejora = !s || conMejora(s)
  const verPanoramico = !s || conPanoramico(s)
  // En una consola sin el forzado, el elegido en general se queda en nada
  const panoramico = s ? panoramicoDe(a.panoramico, s) : a.panoramico
  // La corrección de color es de mGBA: Game Boy Color y GBA
  const verColores = !s || s === 'gb' || s === 'gbc' || s === 'gba'
  // Desde el mismo juego (v0.100.0); antes había que salir a la biblioteca
  const elegirPack = juego?.alElegirTexturas && (
    <>
      <div className="separador" />
      <button className="fila" onClick={juego.alElegirTexturas}>
        <span className="min-w-0 flex-1">
          <span className="block text-acento dark:text-acento-oscuro">{juego.texturas ? (admiteParches(s!) ? 'Cambiar o actualizar el pack de texturas' : 'Cambiar el pack de texturas en HD') : 'Añadir un pack de texturas en HD'}</span>
          <span className="block truncate texto-13 text-zinc-500">{juego.texturas ? juego.texturas.nombre : 'Un .zip, un .rar o un .7z de Archivos'}</span>
        </span>
      </button>
    </>
  )
  /** Dentro de un juego, solo si tiene su pack; en Ajustes, cómo se usan los que se añadan */
  const texturasEnHd = (titulo: string, clave: 'texturasPsp' | 'texturasHd') =>
    (!juego || juego.texturas) && (
      <>
        <div className="separador" />
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>{juego ? 'Texturas en HD' : titulo}</span>
          <Segmentado
            etiqueta={juego ? 'Texturas en HD' : titulo}
            valor={a[clave]}
            opciones={[
              ['no', 'Sin ellas'],
              ['ajustadas', 'Ajustadas'],
              ['completas', 'Completas'],
            ]}
            alCambiar={(v) => cambiar({ [clave]: v })}
          />
          <span className="texto-13 text-zinc-500">
            {a[clave] === 'no'
              ? 'Las del juego, sin el pack'
              : a[clave] === 'completas'
                ? 'Como vienen en el pack: ocupan más memoria, y en juegos grandes la app podría cerrarse'
                : 'Con el detalle que se llega a ver con la resolución elegida'}
          </span>
        </div>
      </>
    )
  return (
    <>
      {juego && <p className="cabecera-grupo mt-5">Pantalla de este juego</p>}
      <div className="lista">
        <div className="fila justify-between">
          <span>Lo más grande posible</span>
          <Interruptor etiqueta="Pantalla lo más grande posible" activo={a.pantallaGrande} alCambiar={(v) => cambiar({ pantallaGrande: v })} />
        </div>
        {verPanoramico && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Panorámico</span>
              <Segmentado
                etiqueta="Panorámico"
                valor={panoramico}
                opciones={[
                  ['no', 'No'],
                  ['juego', 'El del juego'],
                  ...(!s || conForzado(s) ? ([['forzado', 'Forzado']] as [Panoramico, string][]) : []),
                ]}
                alCambiar={(v) => cambiar({ panoramico: v })}
              />
              <span className="texto-13 text-zinc-500">
                {panoramico === 'juego'
                  ? 'Para juegos que lo traen: actívalo también en las opciones del juego (16:9 o panorámico). Si no, la imagen sale estirada.'
                  : panoramico === 'forzado'
                    ? `Para juegos que no lo traen: se ve más escena a los lados. En los bordes pueden aparecer objetos de golpe${!s || s === 'gc' ? ' y, en GameCube, los marcadores salen más anchos' : ''}.`
                    : 'A 4:3, como en la tele de entonces.'}
                {!s && ' En GameCube, PlayStation 2, Nintendo 64, Dreamcast, PlayStation y Saturn; forzado, solo en GameCube, Nintendo 64 y Dreamcast. Mejor elegirlo en cada juego, desde su menú.'}
              </span>
            </div>
          </>
        )}
        {verMejora && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>{juego ? 'Mejorar imagen' : 'PS2, GameCube, N64, PSP y 3DS: mejorar imagen'}</span>
              <Segmentado
                etiqueta="Mejorar imagen"
                valor={a.mejoraImagen}
                opciones={[
                  ['no', 'No'],
                  ['bordes', 'Bordes'],
                  ['ligera', 'FSR 720'],
                  ['nitida', 'FSR 900'],
                ]}
                alCambiar={(v) => cambiar({ mejoraImagen: v })}
              />
              <span className="texto-13 text-zinc-500">
                {a.mejoraImagen === 'nitida'
                  ? 'Sin dientes de sierra y escalada casi a los puntos de tu pantalla. Es la que mejor se ve y la que más trabajo da a la tarjeta gráfica.'
                  : a.mejoraImagen === 'ligera'
                    ? s === 'n3ds'
                      ? 'La pantalla principal, sin dientes de sierra y escalada; la otra, tal cual, para que se lean los textos. Las dos juntas, con los puntos de una imagen de 960 x 720. Va bien con la resolución en x1 o x1,25.'
                      : 'Sin dientes de sierra y escalada a 720 líneas. Va bien con la resolución en x1 o x1,25 (en PSP, hasta x2), y cuesta menos que FSR 900.'
                    : a.mejoraImagen === 'bordes'
                      ? 'Sin dientes de sierra, a la resolución del juego. Cuesta muy poco.'
                      : 'La imagen tal como la dibuja la consola.'}
              </span>
            </div>
          </>
        )}
        {/* Solo donde sirve de algo: las consolas de 2D (v0.127.0) */}
        {!siempreSuave(s, a) && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-1 py-3">
              <div className="flex items-center justify-between">
                <span>Píxeles nítidos</span>
                <Interruptor etiqueta="Píxeles nítidos" activo={a.nitido} alCambiar={(v) => cambiar({ nitido: v })} />
              </div>
              <span className="texto-13 text-zinc-500">
                {a.nitido ? 'Los puntos del juego, uno a uno y con los bordes duros.' : 'Los puntos se mezclan: más suave y algo borroso.'}
                {!s && ' Solo en las consolas de 2D; en las de 3D la imagen va siempre suavizada.'}
              </span>
            </div>
          </>
        )}
        {verColores && (
          <>
            <div className="separador" />
            <div className="fila justify-between">
              <span>Colores como en la consola</span>
              <Interruptor etiqueta="Colores como en la consola" activo={a.coloresConsola} alCambiar={(v) => cambiar({ coloresConsola: v })} />
            </div>
          </>
        )}
        {verSnes && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Imagen de Super Nintendo</span>
              <Segmentado
                etiqueta="Imagen de Super Nintendo"
                valor={a.snesAspecto}
                opciones={[
                  ['tv', 'Como en la tele (4:3)'],
                  ['pixel', 'Píxel exacto (8:7)'],
                ]}
                alCambiar={(v) => cambiar({ snesAspecto: v })}
              />
            </div>
          </>
        )}
        {verN64 && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Resolución de Nintendo 64</span>
              <Segmentado
                etiqueta="Resolución de Nintendo 64"
                valor={factorN64(a.resolucionN64)}
                opciones={FACTORES_N64.map((f) => [f, etiquetaFactor(f)] as [FactorN64, string])}
                alCambiar={(v) => cambiar({ resolucionN64: v })}
              />
              <span className="texto-13 text-zinc-500">{medidaN64(a.resolucionN64).replace('x', ' x ')}</span>
            </div>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Dibujo de Nintendo 64</span>
              <Segmentado
                etiqueta="Dibujo de Nintendo 64"
                valor={a.dibujoN64 === 'rapido' ? 'rapido' : 'completo'}
                opciones={[
                  ['completo', 'Con todos los efectos'],
                  ['rapido', 'Rápido (en pruebas)'],
                ]}
                alCambiar={(v) => cambiar({ dibujoN64: v })}
              />
            </div>
            <div className="separador" />
            <div className="fila justify-between">
              <span>{juego ? 'Traducir el código del juego' : 'Nintendo 64: traducir el código'}</span>
              <Interruptor etiqueta={juego ? 'Traducir el código del juego' : 'Nintendo 64: traducir el código'} activo={a.traductorN64 !== false} alCambiar={(v) => cambiar({ traductorN64: v })} />
            </div>
          </>
        )}
        {verDS && (
          <>
            <div className="separador" />
            <div className="fila justify-between">
              <span>{juego ? 'Traducir el código del juego' : 'Nintendo DS: traducir el código'}</span>
              <Interruptor etiqueta={juego ? 'Traducir el código del juego' : 'Nintendo DS: traducir el código'} activo={a.traductorNds !== false} alCambiar={(v) => cambiar({ traductorNds: v })} />
            </div>
          </>
        )}
        {verPsx && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Dibujo de PlayStation</span>
              <Segmentado
                etiqueta="Dibujo de PlayStation"
                valor={a.dibujoPsx === 'grafica' ? 'grafica' : 'procesador'}
                opciones={[
                  ['procesador', 'El de siempre'],
                  ['grafica', 'En alta resolución'],
                ]}
                alCambiar={(v) => cambiar({ dibujoPsx: v })}
              />
              {a.dibujoPsx === 'grafica' && (
                <span className="texto-13 text-zinc-500">En pruebas: la tarjeta gráfica del iPhone repite el dibujo con más detalle. Si algo se ve mal en un juego, vuelve al de siempre</span>
              )}
              {a.dibujoPsx !== 'grafica' && juego?.texturas && <span className="texto-13 text-zinc-500">Con «El de siempre» no se ven las texturas en HD del pack</span>}
            </div>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Resolución de PlayStation</span>
              {a.dibujoPsx === 'grafica' ? (
                <Segmentado
                  etiqueta="Resolución de PlayStation"
                  valor={escalaPsx(a.escalaPsx)}
                  opciones={ESCALAS_PSX.map((f) => [f, etiquetaFactor(f)] as [EscalaPsx, string])}
                  alCambiar={(v) => cambiar({ escalaPsx: v })}
                />
              ) : (
                <Segmentado
                  etiqueta="Resolución de PlayStation"
                  valor={factorPsx(a.resolucionPsx)}
                  opciones={FACTORES_PSX.map((f) => [f, etiquetaFactor(f)] as [ResolucionPsx, string])}
                  alCambiar={(v) => cambiar({ resolucionPsx: v })}
                />
              )}
              <span className="texto-13 text-zinc-500">{a.dibujoPsx === 'grafica' ? medidaEscalaPsx(a.escalaPsx) : medidaPsx(a.resolucionPsx)}</span>
            </div>
            {juego?.texturas && a.dibujoPsx === 'grafica' && (
              <>
                <div className="separador" />
                <div className="fila justify-between">
                  <span>Texturas en HD</span>
                  <Interruptor etiqueta="Texturas en HD" activo={a.texturasPsx} alCambiar={(v) => cambiar({ texturasPsx: v })} />
                </div>
              </>
            )}
            {elegirPack}
            <div className="separador" />
            <div className="fila justify-between">
              <span>{juego ? 'Traducir el código del juego' : 'PlayStation: traducir el código'}</span>
              <Interruptor etiqueta={juego ? 'Traducir el código del juego' : 'PlayStation: traducir el código'} activo={a.traductorPsx !== false} alCambiar={(v) => cambiar({ traductorPsx: v })} />
            </div>
          </>
        )}
        {verPsp && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Resolución de PSP</span>
              <Segmentado
                etiqueta="Resolución de PSP"
                valor={factorPsp(a.resolucionPsp)}
                opciones={FACTORES_PSP.map((f) => [f, etiquetaFactor(f)] as [ResolucionPsp, string])}
                alCambiar={(v) => cambiar({ resolucionPsp: v })}
              />
              <span className="texto-13 text-zinc-500">{`${medidaPsp(a.resolucionPsp).replace('x', ' x ')}${factorPsp(a.resolucionPsp) === '1' ? ', la de la consola' : ''}`}</span>
            </div>
            {texturasEnHd('Texturas en HD de PSP', 'texturasPsp')}
            {elegirPack}
          </>
        )}
        {ver3ds && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Resolución de Nintendo 3DS</span>
              <Segmentado
                etiqueta="Resolución de Nintendo 3DS"
                valor={factor3ds(a.resolucion3ds)}
                opciones={FACTORES_3DS.map((f) => [f, etiquetaFactor(f)] as [Resolucion3ds, string])}
                alCambiar={(v) => cambiar({ resolucion3ds: v })}
              />
              <span className="texto-13 text-zinc-500">{`${medida3ds(a.resolucion3ds).replace('x', ' x ')} la pantalla de arriba${factor3ds(a.resolucion3ds) === '1' ? ', como en la consola' : ''}`}</span>
            </div>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Resolución de la segunda pantalla</span>
              <Segmentado
                etiqueta="Resolución de la segunda pantalla"
                valor={segunda3ds(a.segunda3ds)}
                opciones={FACTORES_SEGUNDA_3DS.map((f) => [f, f === 'igual' ? 'Igual' : etiquetaFactor(f)] as [Segunda3ds, string])}
                alCambiar={(v) => cambiar({ segunda3ds: v })}
              />
              <span className="texto-13 text-zinc-500">La que no es la principal, donde suelen ir el mapa y los textos. En los juegos que dibujan las dos en la misma memoria, van a la misma resolución.</span>
            </div>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>{juego ? 'Pantallas' : 'Pantallas de Nintendo 3DS'}</span>
              <div className="overflow-hidden rounded-[10px] bg-zinc-100 dark:bg-zinc-800" role="radiogroup" aria-label="Pantallas de Nintendo 3DS">
                {OPCIONES_3DS.map(([valor, titulo, detalle], i) => (
                  <button
                    key={valor}
                    role="radio"
                    aria-checked={pantallas3ds === valor}
                    aria-label={titulo}
                    onClick={() => cambiar({ pantallas3ds: valor })}
                    className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${i > 0 ? 'border-t border-zinc-200 dark:border-zinc-700' : ''}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block texto-16">{titulo}</span>
                      <span className="block texto-13 text-zinc-500">{detalle}</span>
                    </span>
                    {pantallas3ds === valor && <Check size={20} className="shrink-0 text-acento dark:text-acento-oscuro" />}
                  </button>
                ))}
              </div>
            </div>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-1 py-3">
              <div className="flex items-center justify-between">
                <span>{juego ? 'Dibujar los dos ojos' : 'Nintendo 3DS: dibujar los dos ojos'}</span>
                <Interruptor etiqueta="Dibujar los dos ojos" activo={a.dosOjos3ds === true} alCambiar={(v) => cambiar({ dosOjos3ds: v })} />
              </div>
              <span className="texto-13 text-zinc-500">Para el efecto 3D, muchos juegos dibujan la escena dos veces, y aquí solo se ve una. Actívalo solo si en un juego la imagen parpadea o falta algo.</span>
            </div>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-1 py-3">
              <div className="flex items-center justify-between">
                <span>{juego ? 'Dibujar en otro hilo (en pruebas)' : 'Nintendo 3DS: dibujar en otro hilo (en pruebas)'}</span>
                <Interruptor etiqueta="Dibujar en otro hilo" activo={a.hiloDibujo3ds === true} alCambiar={(v) => cambiar({ hiloDibujo3ds: v })} />
              </div>
              <span className="texto-13 text-zinc-500">El juego no espera a que la tarjeta gráfica acabe cada imagen. Para los juegos que no llegan a su velocidad: no gasta menos batería. Si algo se ve mal, desactívalo. Se aplica al cerrar el menú.</span>
            </div>
          </>
        )}
        {verDc && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Resolución de Dreamcast</span>
              <Segmentado
                etiqueta="Resolución de Dreamcast"
                valor={factorDc(a.resolucionDc)}
                opciones={FACTORES_DC.map((f) => [f, etiquetaFactor(f)] as [ResolucionDc, string])}
                alCambiar={(v) => cambiar({ resolucionDc: v })}
              />
              <span className="texto-13 text-zinc-500">{`${medidaDc(a.resolucionDc).replace('x', ' x ')}${factorDc(a.resolucionDc) === '1' ? ', la de la consola' : ''}`}</span>
            </div>
          </>
        )}
        {verGc && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Resolución de GameCube</span>
              <Segmentado
                etiqueta="Resolución de GameCube"
                valor={factorGc(a.resolucionGc)}
                opciones={FACTORES_GC.map((f) => [f, etiquetaFactor(f)] as [ResolucionGc, string])}
                alCambiar={(v) => cambiar({ resolucionGc: v })}
              />
              <span className="texto-13 text-zinc-500">{medidaGc(a.resolucionGc)}</span>
            </div>
            {juego && texturasEnHd('', 'texturasHd')}
            {elegirPack}
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-1 py-3">
              <div className="flex items-center justify-between">
                <span>{juego ? 'Traducir el código del juego' : 'GameCube: traducir el código del juego'}</span>
                <Interruptor etiqueta="Traducir el código del juego" activo={a.traductorGc !== false} alCambiar={(v) => cambiar({ traductorGc: v })} />
              </div>
              <span className="texto-13 text-zinc-500">Mucho más rápido. Quítalo solo si un juego falla con él.</span>
            </div>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-1 py-3">
              <div className="flex items-center justify-between">
                <span>{juego ? 'Sombreadores sin parar el juego' : 'GameCube: sombreadores sin parar el juego'}</span>
                <Interruptor etiqueta="Sombreadores sin parar el juego" activo={a.sombreadoresGc !== false} alCambiar={(v) => cambiar({ sombreadoresGc: v })} />
              </div>
              <span className="texto-13 text-zinc-500">
                Lo que el juego dibuja por primera vez (un circuito nuevo) se prepara sin parar la imagen ni el sonido; mientras, eso no se ve durante unas imágenes. Quítalo si prefieres que el juego espere.
              </span>
            </div>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-1 py-3">
              <div className="flex items-center justify-between">
                <span>{juego ? 'Menos imágenes si no llega' : 'GameCube: menos imágenes si no llega'}</span>
                <Interruptor etiqueta="Menos imágenes si no llega" activo={a.imagenesGc !== false} alCambiar={(v) => cambiar({ imagenesGc: v })} />
              </div>
              <span className="texto-13 text-zinc-500">
                Si el iPhone no puede con un juego a 60 imágenes por segundo, dibuja 30 y el juego sigue a su velocidad. Sin esto, va a cámara lenta.
              </span>
            </div>
            <div className="separador" />
            {conDibujoAparteGc(juego?.serie) ? (
              <div className="fila flex-col items-stretch gap-1 py-3">
                <div className="flex items-center justify-between">
                  <span>Dibujar en otro hilo</span>
                  <Interruptor etiqueta="Dibujar en otro hilo" activo={dibujoAparteGc(juego?.serie, a.dibujoAparteGc)} alCambiar={(v) => cambiar({ dibujoAparteGc: v })} />
                </div>
                <span className="texto-13 text-zinc-500">
                  {dibujoAparteGc(juego?.serie, undefined)
                    ? 'El procesador sigue mientras se dibuja y el juego va más fluido. Si falla o la app se cierra, quítalo.'
                    : 'El procesador sigue mientras se dibuja. En este juego está en pruebas: si falla o la app se cierra, quítalo.'}
                </span>
              </div>
            ) : (
              <div className="fila flex-col items-stretch gap-1 py-3">
                <div className="flex items-center justify-between">
                  <span>{juego ? 'Dos hilos (en pruebas)' : 'GameCube: dos hilos (en pruebas)'}</span>
                  <Interruptor etiqueta="Dos hilos de GameCube" activo={a.dosHilosGc === true} alCambiar={(v) => cambiar({ dosHilosGc: v })} />
                </div>
                <span className="texto-13 text-zinc-500">
                  El dibujo a la vez que el procesador, en otro hilo. Si el juego falla o la app se cierra, quítalo. Algunos juegos, como F-Zero GX, llevan el suyo en su apartado Pantalla.
                </span>
              </div>
            )}
          </>
        )}
        {verVita && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-1 py-3">
              <div className="flex items-center justify-between">
                <span>{juego ? 'Traducir el código del juego' : 'PS Vita: traducir el código del juego'}</span>
                <Interruptor etiqueta="Traducir el código de PS Vita" activo={a.traductorVita !== false} alCambiar={(v) => cambiar({ traductorVita: v })} />
              </div>
              <span className="texto-13 text-zinc-500">Mucho más rápido. Quítalo solo si la app se cierra o el juego falla con él. Se nota al volver a abrir el juego.</span>
            </div>
          </>
        )}
        {verPs2 && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Resolución de PlayStation 2</span>
              <Segmentado
                etiqueta="Resolución de PlayStation 2"
                valor={factorPs2(a.resolucionPs2)}
                opciones={FACTORES_PS2.map((f) => [f, etiquetaFactor(f)] as [ResolucionPs2, string])}
                alCambiar={(v) => cambiar({ resolucionPs2: v })}
              />
              <span className="texto-13 text-zinc-500">{medidaPs2(a.resolucionPs2)}</span>
            </div>
            {texturasEnHd('Texturas en HD de PlayStation 2 y GameCube', 'texturasHd')}
            {elegirPack}
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>{juego ? 'Imágenes por segundo' : 'PS2: imágenes por segundo'}</span>
              <Segmentado
                etiqueta="Imágenes por segundo de PlayStation 2"
                valor={a.imagenesPs2 ?? 'auto'}
                opciones={[
                  ['auto', 'Automático'],
                  ['todas', 'Todas'],
                  ['mitad', 'La mitad'],
                ]}
                alCambiar={(v) => cambiar({ imagenesPs2: v })}
              />
              <span className="texto-13 text-zinc-500">
                {(a.imagenesPs2 ?? 'auto') === 'auto'
                  ? 'Si el juego no llega a su velocidad y sabe ir con menos imágenes, hace menos.'
                  : a.imagenesPs2 === 'mitad'
                    ? '25 o 30 por segundo, con menos trabajo y menos calor. Algunos juegos van entonces a cámara lenta: en esos, mejor Automático.'
                    : 'Todas las que se ven, aunque el juego no llegue a su velocidad.'}
              </span>
            </div>
            <div className="separador" />
            <div className="fila justify-between">
              <span>{juego ? 'Redondear como la consola' : 'PS2: redondear como la consola'}</span>
              <Interruptor etiqueta="Redondear como la consola" activo={a.redondeoPs2 !== false} alCambiar={(v) => cambiar({ redondeoPs2: v })} />
            </div>
            {a.redondeoPs2 !== false && (
              <>
                <div className="separador" />
                <div className="fila justify-between">
                  <span>{juego ? 'Redondear también la geometría' : 'PS2: redondear también la geometría'}</span>
                  <Interruptor etiqueta="Redondear también la geometría" activo={a.redondeoVuPs2 === true} alCambiar={(v) => cambiar({ redondeoVuPs2: v })} />
                </div>
              </>
            )}
            <div className="separador" />
            <div className="fila justify-between">
              <span>{juego ? 'Dos hilos' : 'PS2: dos hilos'}</span>
              <Interruptor etiqueta="Dos hilos" activo={a.dosHilosPs2 !== false} alCambiar={(v) => cambiar({ dosHilosPs2: v })} />
            </div>
            <div className="separador" />
            <div className="fila justify-between">
              <span>{juego ? 'Traducir el código del juego' : 'PS2: traducir el código del juego'}</span>
              <Interruptor etiqueta={juego ? 'Traducir el código del juego' : 'PS2: traducir el código del juego'} activo={a.traductorPs2 !== false} alCambiar={(v) => cambiar({ traductorPs2: v })} />
            </div>
            <div className="separador" />
            {!(a.redondeoPs2 !== false && a.redondeoVuPs2 === true) && (
              <>
                <div className="fila justify-between">
                  <span>{juego ? 'Traducir la geometría' : 'PS2: traducir la geometría'}</span>
                  <Interruptor etiqueta={juego ? 'Traducir la geometría' : 'PS2: traducir la geometría'} activo={a.traductorVuPs2 !== false} alCambiar={(v) => cambiar({ traductorVuPs2: v })} />
                </div>
                <div className="separador" />
              </>
            )}
            {a.traductorPs2 === false && (
              <>
                <div className="fila justify-between">
                  <span>{juego ? 'Juntar el código más usado' : 'PS2: juntar el código más usado'}</span>
                  <Interruptor etiqueta="Juntar el código más usado" activo={a.lotesPs2 !== false} alCambiar={(v) => cambiar({ lotesPs2: v })} />
                </div>
                <div className="separador" />
              </>
            )}
            <div className="fila justify-between">
              <span>{juego ? 'Saltar dibujos repetidos' : 'PS2: saltar dibujos repetidos'}</span>
              <Interruptor etiqueta="Saltar dibujos repetidos" activo={a.filtroGlPs2 !== false} alCambiar={(v) => cambiar({ filtroGlPs2: v })} />
            </div>
            <div className="separador" />
            <div className="fila justify-between">
              <span>{juego ? 'Copiar lo dibujado' : 'PS2: copiar lo dibujado'}</span>
              <Interruptor etiqueta="Copiar lo dibujado" activo={a.dibujadoPs2 !== false} alCambiar={(v) => cambiar({ dibujadoPs2: v })} />
            </div>
            <div className="separador" />
            <div className="fila justify-between">
              <span>{juego ? 'Saltar las esperas del IOP' : 'PS2: saltar las esperas del IOP'}</span>
              <Interruptor etiqueta="Saltar las esperas del IOP" activo={a.esperasIopPs2 !== false} alCambiar={(v) => cambiar({ esperasIopPs2: v })} />
            </div>
            <div className="separador" />
            {a.traductorPs2 === false && (
              <>
                <div className="fila justify-between">
                  <span>{juego ? 'Funciones pequeñas en línea' : 'PS2: funciones pequeñas en línea'}</span>
                  <Interruptor etiqueta="Funciones pequeñas en línea" activo={a.enLineaPs2 !== false} alCambiar={(v) => cambiar({ enLineaPs2: v })} />
                </div>
                <div className="separador" />
              </>
            )}
            <div className="fila justify-between">
              <span>{juego ? 'Saltar las esperas del EE' : 'PS2: saltar las esperas del EE'}</span>
              <Interruptor etiqueta="Saltar las esperas del EE" activo={a.esperasEePs2 !== false} alCambiar={(v) => cambiar({ esperasEePs2: v })} />
            </div>
          </>
        )}
        {verDS && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>{juego ? 'Pantallas' : 'Pantallas de Nintendo DS'}</span>
              <div className="overflow-hidden rounded-[10px] bg-zinc-100 dark:bg-zinc-800" role="radiogroup" aria-label="Pantallas de Nintendo DS">
                {OPCIONES_DS.map(([valor, titulo, detalle], i) => {
                  const elegida = valor === 'libro' ? esLibro(pantallasDS) : pantallasDS === valor
                  return (
                    <button
                      key={valor}
                      role="radio"
                      aria-checked={elegida}
                      aria-label={titulo}
                      onClick={() => cambiar({ pantallasDS: valor === 'libro' ? (esLibro(pantallasDS) ? pantallasDS : 'libro-derecha') : valor })}
                      className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${i > 0 ? 'border-t border-zinc-200 dark:border-zinc-700' : ''}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block texto-16">{titulo}</span>
                        <span className="block texto-13 text-zinc-500">{detalle}</span>
                      </span>
                      {elegida && <Check size={20} className="shrink-0 text-acento dark:text-acento-oscuro" />}
                    </button>
                  )
                })}
              </div>
              {esLibro(pantallasDS) && (
                <Segmentado
                  etiqueta="Pantalla táctil"
                  valor={pantallasDS}
                  opciones={[
                    ['libro-izquierda', 'Táctil a la izquierda'],
                    ['libro-derecha', 'Táctil a la derecha'],
                  ]}
                  alCambiar={(v) => cambiar({ pantallasDS: v })}
                />
              )}
              {pantallasDS === 'grande' && (
                <Segmentado
                  etiqueta="Tamaño de la miniatura"
                  valor={a.tamanoMiniDS}
                  opciones={[
                    ['pequena', 'Miniatura pequeña'],
                    ['mediana', 'Mediana'],
                    ['grande', 'Grande'],
                  ]}
                  alCambiar={(v) => cambiar({ tamanoMiniDS: v })}
                />
              )}
            </div>
          </>
        )}
        {juego && s && dosPantallas(s) && (
          <>
            <div className="separador" />
            <div className="fila flex-col items-stretch gap-2 py-3">
              <span>Cambiar de disposición con un botón</span>
              <div className="overflow-hidden rounded-[10px] bg-zinc-100 dark:bg-zinc-800" role="group" aria-label="Disposiciones del botón">
                {pasosPosibles(s).map(([paso, titulo], i) => (
                  <button
                    key={paso}
                    role="checkbox"
                    aria-checked={pasos.includes(paso)}
                    aria-label={titulo}
                    onClick={() => cambiarMandoJuego(juego.id, { pasosPantallas: pasos.includes(paso) ? pasos.filter((p) => p !== paso) : [...pasos, paso] })}
                    className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${i > 0 ? 'border-t border-zinc-200 dark:border-zinc-700' : ''}`}
                  >
                    <span className="min-w-0 flex-1 texto-16">{titulo}</span>
                    {pasos.includes(paso) && <Check size={20} className="shrink-0 text-acento dark:text-acento-oscuro" />}
                  </button>
                ))}
              </div>
              <span className="texto-13 text-zinc-500">Marca entre cuáles pasar en este juego. Con el mando, Select y pulsar la palanca derecha, o el botón que elijas en Menú, Mando, «Qué hace cada botón». En la pantalla, el botón de las flechas.</span>
            </div>
          </>
        )}
        <div className="separador" />
        <div className="fila flex-col items-stretch gap-2 py-3">
          <span>Filtro de imagen</span>
          <Segmentado
            etiqueta="Filtro de imagen"
            valor={a.filtro}
            opciones={[
              ['ninguno', 'Ninguno'],
              ['consola', 'Consola'],
              ['lcd', 'LCD'],
              ['tv', 'Tele'],
              ['retro', 'Retro'],
            ]}
            alCambiar={(v) => cambiar({ filtro: v })}
          />
          {/* Intensidad (v0.55.0): «Suave» es como eran los filtros antes */}
          {a.filtro !== 'ninguno' && (
            <Segmentado
              etiqueta="Intensidad del filtro"
              valor={a.intensidadFiltro}
              opciones={[
                ['suave', 'Suave'],
                ['media', 'Media'],
                ['fuerte', 'Fuerte'],
              ]}
              alCambiar={(v) => cambiar({ intensidadFiltro: v })}
            />
          )}
        </div>
        {/* Dentro de un juego está arriba, en su menú (v0.124.0) */}
        {!juego && (
          <>
            <div className="separador" />
            <div className="fila justify-between">
              <span>Ahorrar batería (30 imágenes por segundo)</span>
              <Interruptor etiqueta="Ahorrar batería (30 imágenes por segundo)" activo={a.limite30} alCambiar={(v) => cambiar({ limite30: v })} />
            </div>
            <div className="separador" />
            <div className="fila justify-between">
              <span>Ahorrar batería sola si el iPhone se calienta</span>
              <Interruptor etiqueta="Ahorrar batería sola si el iPhone se calienta" activo={a.ahorroCalor} alCambiar={(v) => cambiar({ ahorroCalor: v })} />
            </div>
            <div className="separador" />
            <div className="fila justify-between">
              <span>Ahorrar batería en todos los juegos</span>
              <Interruptor etiqueta="Ahorrar batería en todos los juegos" activo={ajustes.ahorroTodos} alCambiar={(v) => cambiarAjustes({ ahorroTodos: v })} />
            </div>
          </>
        )}
      </div>
      {!juego && (
        <p className="mt-2 px-4 texto-13 text-zinc-500">
          Arriba, lo que usan los juegos que no tienen su propio ajuste. «En todos los juegos» manda sobre el ajuste de cada uno. «Sola si el iPhone se calienta» vale para PlayStation 2 y GameCube, menos en los juegos de carreras; en cada juego se puede cambiar en su menú. Si el iPhone limita la pantalla a 30 refrescos (modo de bajo consumo o calor), el ahorro se activa solo.
        </p>
      )}
      {juego && tieneControlesPropios(ajustes, juego.id, CLAVES_AQUI) && (
        <div className="lista mt-3">
          <button className="fila text-acento dark:text-acento-oscuro" onClick={() => usarControlesGenerales(juego.id, CLAVES_AQUI)}>
            Usar los ajustes generales
          </button>
        </div>
      )}
      <p className="pie-grupo">
        {juego
          ? 'Solo para este juego; el resto sigue con los suyos. Los de por defecto se cambian en Ajustes, Pantalla. '
          : 'Para los juegos que no tengan los suyos: dentro de cada juego, en Menú, Pantalla, se cambian solo para ese juego. '}
        Lo más grande posible: sin margen ni marco, de borde a borde en vertical y a toda la altura en horizontal.
        {verColores && ' Colores como en la consola: la GBA y la Game Boy Color tenían pantallas apagadas y los juegos se pintaron con colores muy vivos para compensarlo; así se ven como en la consola.'}
        {verN64 && ' Resolución de Nintendo 64: x1 es la de la consola (320 x 240) y x1,5, la de por defecto, que en el iPhone va a 60 imágenes por segundo. Más alta se ve más fina, pero la tarjeta gráfica trabaja más: con x2, casi el doble que con x1,5. Si el juego da tirones, bájala. Dibujo: «Rápido» (en pruebas) va mucho más fluido en algunos juegos, pero otros pierden efectos, se quedan en negro o fallan; si pasa, la app vuelve sola a «Con todos los efectos» en ese juego. Dentro de un juego, las dos se aplican al cerrar el menú: el juego se vuelve a abrir solo y sigue en el mismo punto. «Traducir el código del juego»: la app lo pasa al lenguaje del iPhone en lugar de leerlo instrucción a instrucción, y el procesador trabaja mucho menos; si un juego falla con él, quítalo.'}
        {verPsx && a.dibujoPsx === 'grafica' && ' Dibujo «En alta resolución» de PlayStation: la tarjeta gráfica del iPhone dibuja el juego de x1 a x4. Mejoran los bordes y las figuras en 3D; los fondos ya dibujados y los vídeos se ven igual, salvo con un pack de texturas en HD. Si el juego da tirones, baja un escalón. Dentro de un juego, se aplica al cerrar el menú: el juego se vuelve a abrir solo y sigue en el mismo punto.'}
        {verPsx && a.dibujoPsx !== 'grafica' && ' Resolución de PlayStation: la consola solo sabe dibujar al doble las escenas en 3D (el 2D, los menús y los vídeos no cambian). x2 se ve más fina, pero en el iPhone pierde imágenes: llevar a la pantalla una imagen tan grande cuesta. De x1,25 a x1,75, la consola dibuja a x2 y la imagen se reduce antes, más ligera que x2 y más fina que x1. Si el juego da tirones, baja un escalón. Dentro de un juego, se aplica al cerrar el menú: el juego se vuelve a abrir solo y sigue en el mismo punto.'}
        {verGc && ' Resolución de GameCube: x1 es la de la consola (640 x 480). x2 y x3 se ven más finas, pero la tarjeta gráfica trabaja de cuatro a nueve veces más; si el juego da tirones, vuelve a x1. Dentro de un juego se cambia sin volver a abrirlo, y al seguir jugando la app dice con qué resolución se está dibujando. Con «Ahorrar batería», en los juegos que van a 60 imágenes por segundo (F-Zero GX) la app no dibuja una de cada dos: el juego va a su velocidad y el iPhone se calienta menos, con un movimiento menos suave.'}
        {verPs2 &&
          ' Resolución de PlayStation 2: x1 es la de la consola. Más alta, los bordes y las figuras en 3D se ven más finos, pero la tarjeta gráfica trabaja más: a x2 pinta cuatro veces más puntos. Si un juego va lento, calienta o le salen rayas finas, bájala; con «Mejorar imagen» en «Con FSR», x1 o x1,25 ya se ven bien. Dentro de un juego se cambia sin volver a abrirlo, y al seguir jugando la app dice con qué resolución se está dibujando.' +
          ' PlayStation 2 (en pruebas): «Redondear como la consola» hace las cuentas con decimales como la PS2; sin él, algunos juegos atraviesan paredes o suelos. «Redondear también la geometría» lo aplica a las figuras en 3D: prueba para sombras y polígonos que salen estirados, y puede frenar algo. «Dos hilos» hace el dibujo a la vez que el resto de la consola, en otro hilo del iPhone: los juegos más cargados van más fluidos; quítalo si un juego va peor o falla. «Traducir el código del juego» y «Traducir la geometría»: los dos programas de cada juego, el general y el de las figuras en 3D, los traduce la app en lugar del emulador, y van varias veces más rápido; si un juego falla o se ve mal, quita primero uno y después el otro. «Saltar dibujos repetidos» junta muchos dibujos en cada envío a la tarjeta gráfica y no repite lo que ya tiene puesto: va más fluido y calienta menos; quítalo si algo se ve mal. «Copiar lo dibujado» pasa a la memoria de la consola lo que el juego dibuja para usarlo después como imagen (sombras, reflejos, efectos): sin él, salen negros o con rayas; si un juego va lento con él, se apaga solo. Con «Ahorrar batería», los juegos que dibujan tan rápido como pueden (Los Simpson: Hit & Run) hacen la mitad de imágenes, a su velocidad y con menos calor. Dentro de un juego, se aplica al cerrar el menú: el juego se vuelve a abrir solo y sigue en el mismo punto.'}
        {verDS && ' Pantallas de DS: «Libro» es para los juegos que se juegan con la consola de lado (Hotel Dusk, Last Window, Brain Training): gira el iPhone y elige el lado de la táctil como en el juego. En «Grande y pequeña», arrastra la miniatura para moverla y tócala para cambiar cuál va grande. «Lado a lado» se ve mejor con el iPhone en horizontal. «Traducir el código del juego»: la app lo pasa al lenguaje del iPhone en lugar de leerlo instrucción a instrucción, y el procesador trabaja mucho menos; si un juego falla con él, quítalo.'}
        {' Filtro «Consola»: la rejilla de la pantalla LCD en las portátiles y las líneas de la tele en las de sobremesa.'}
        {' Ahorrar batería: el juego va a su velocidad, pero la imagen se actualiza 30 veces por segundo en lugar de 60. Se ve algo menos fluido y el iPhone dibuja la mitad de veces; la emulación cuesta lo mismo.'}
      </p>
    </>
  )
}
