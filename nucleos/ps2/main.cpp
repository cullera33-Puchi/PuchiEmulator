// PlayStation 2 (en pruebas): Play! para un Worker del navegador. La GS dibuja con WebGL 2 en el
// OffscreenCanvas que la página deja en specialHTMLTargets['!lienzo']; el disco se lee por su ruta (el
// Worker lo monta con WORKERFS, sin copiarlo); el sonido se guarda aquí y el Worker lo recoge; el mando
// llega como máscara de botones y cuatro ejes.
//
// Dos formas de compilarlo (nucleos/compilar_ps2_prueba.sh):
// - play2 (un hilo): el Worker llama a ps2_fotograma y todo, la GS incluida, va en su hilo.
// - play2h (dos hilos, PUCHI_GS_EXTERNAL, v0.58.0): el procesador de la consola (EE, IOP, unidades
//   vectoriales y sonido) va en un hilo de Emscripten con su propio reloj, y la GS se queda en el hilo
//   del Worker, que es el dueño del contexto de WebGL: ps2_bombear ejecuta lo que la GS tiene pendiente
//   y vuelve en cuanto hay una imagen nueva, para que el Worker ceda y el navegador la enseñe. Así el
//   procesador y el dibujo trabajan a la vez. Hace falta SharedArrayBuffer (página aislada).
#include <cstdio>
#include <cstring>
#include <exception>
#include <stdexcept>
#include <string>
#include <vector>
#include <atomic>
#include <mutex>
#include <functional>
#include <memory>
#include <emscripten.h>
#include <emscripten/html5.h>
#include "PS2VM.h"
#include "PS2VM_Preferences.h"
#include "AppConfig.h"
#include "ee/PS2OS.h"
#include "GSH_OpenGLJs.h"
#include "PadHandler.h"
#include "ControllerInfo.h"
#include "sound/SoundHandler.h"
#include "Jitter_CodeGen_Wasm.h"
#include "MemoryUtils.h"
#include "BasicBlock.h"
#include "COP_SCU.h"
#include "ee/FpAddTruncate.h"
// Ruta base de la configuración de Play! (en la memoria del módulo)
#include "DefaultAppConfig.h"
#include "Stream.h"
#include "zip/ZipArchiveReader.h"
#include "zip/ZipArchiveWriter.h"
#include "states/MemoryStateFile.h"
#include "PtrStream.h"
#include "filesystem_def.h"
#include "FrameDump.h"
#include "gs/GsPixelFormats.h"
#include "StdStreamUtils.h"
#include "EePuente.h"
#include "VuTraductor.h"
#include "IopInterprete.h"
#include "IopTraductor.h"
#include "PuchiHd.h"
#ifdef PUCHI_GS_EXTERNAL
#include <pthread.h>
#include <unistd.h>
#include <emscripten/threading.h>
#endif

// Disco (v0.58.1): Play! lo abre por la ruta /puchi/<nombre> y lo lee este lector, que pide los trozos al
// fichero del usuario (un File de JavaScript, en self.puchiDiscos del hilo que lee) con FileReaderSync,
// de 1 MB en 1 MB. Con dos hilos, el del procesador lee él mismo, sin pasar por el del Worker. Desde la v0.133.0,
// otro hilo los trae antes de que hagan falta (pre.js): en el iPhone, una lectura tarda a veces un segundo justo
EM_JS(double, puchi_disco_tam, (const char* nombre), {
	const f = self.puchiDiscos && self.puchiDiscos[UTF8ToString(nombre)];
	return f ? f.size : -1;
});

EM_JS(int, puchi_disco_leer, (const char* nombre, double pos, uint8_t* destino, int n), {
	const nom = UTF8ToString(nombre);
	const f = self.puchiDiscos[nom];
	const BLOQUE = 1 << 20;
	let c = self.puchiCache;
	let hecho = 0;
	while (hecho < n) {
		const p = pos + hecho;
		// Del hilo que lee por adelantado (v0.133.0); si no puede, como siempre
		if (self.puchiLector) {
			const k = self.puchiLeerTrozo(self.puchiLector, nom, p, HEAPU8.subarray(destino + hecho, destino + n));
			if (k > 0) {
				hecho += k;
				continue;
			}
		}
		if (!c || c.nombre !== nom || p < c.desde || p >= c.desde + c.datos.length) {
			const desde = Math.floor(p / BLOQUE) * BLOQUE;
			const datos = new Uint8Array(new FileReaderSync().readAsArrayBuffer(f.slice(desde, desde + BLOQUE)));
			if (!datos.length) break;
			c = self.puchiCache = { nombre: nom, desde, datos };
		}
		const ini = p - c.desde;
		const k = Math.min(n - hecho, c.datos.length - ini);
		if (k <= 0) break;
		HEAPU8.set(c.datos.subarray(ini, ini + k), destino + hecho);
		hecho += k;
	}
	return hecho;
});

// Bytes leídos del disco desde la última vez (v0.59.1): para ver si un juego en negro espera datos del disco
static std::atomic<uint64> bytesDisco{0};

class CDiscoPuchi : public Framework::CStream
{
public:
	CDiscoPuchi(std::string nombre, uint64 tam)
	    : m_nombre(std::move(nombre))
	    , m_tam(tam)
	{
	}
	void Seek(int64 desplazamiento, Framework::STREAM_SEEK_DIRECTION desde) override
	{
		if(desde == Framework::STREAM_SEEK_SET)
			m_pos = desplazamiento;
		else if(desde == Framework::STREAM_SEEK_CUR)
			m_pos += desplazamiento;
		else
			m_pos = m_tam + desplazamiento;
		m_fin = false;
	}
	uint64 Tell() override
	{
		return m_pos;
	}
	uint64 Read(void* destino, uint64 cuantos) override
	{
		if(m_pos >= m_tam)
		{
			m_fin = true;
			return 0;
		}
		uint64 n = std::min<uint64>(cuantos, m_tam - m_pos);
		uint64 leidos = 0;
		// En trozos de como mucho 64 MB (el lector usa enteros de 32 bits)
		while(leidos < n)
		{
			int pedir = static_cast<int>(std::min<uint64>(n - leidos, 64 * 1024 * 1024));
			int r = puchi_disco_leer(m_nombre.c_str(), static_cast<double>(m_pos), reinterpret_cast<uint8_t*>(destino) + leidos, pedir);
			if(r <= 0) break;
			leidos += r;
			m_pos += r;
		}
		if(leidos < cuantos) m_fin = true;
		bytesDisco += leidos;
		return leidos;
	}
	uint64 Write(const void*, uint64) override
	{
		throw std::runtime_error("el disco es de solo lectura");
	}
	bool IsEOF() override
	{
		return m_fin;
	}
	uint64 GetLength() override
	{
		return m_tam;
	}

private:
	std::string m_nombre;
	uint64 m_tam = 0;
	uint64 m_pos = 0;
	bool m_fin = false;
};

extern std::function<std::unique_ptr<Framework::CStream>(const fs::path&)> g_puchiCreateImageStream;

static void prepararLectorDisco()
{
	g_puchiCreateImageStream = [](const fs::path& ruta) -> std::unique_ptr<Framework::CStream> {
		auto texto = ruta.string();
		if(texto.rfind("/puchi/", 0) != 0) return nullptr;
		auto nombre = texto.substr(7);
		double tam = puchi_disco_tam(nombre.c_str());
		if(tam < 0) return nullptr;
		return std::make_unique<CDiscoPuchi>(nombre, static_cast<uint64>(tam));
	};
}

// Ajustes del dibujo (v0.58.1): 1, vértices de varios dibujos seguidos en un búfer grande
extern bool g_puchiStreamVertices;
// Redondeo hacia cero en el código del EE (v0.59.2), en Source/BasicBlock.cpp del parche
extern bool g_puchiRedondeoCero;
extern bool g_puchiRedondeoVu;
extern std::atomic<bool> g_puchiLeerDibujado;
// Límites de recorte de textura sin truncar (v0.63.0, parche en GSH_OpenGL): siempre activado; el reproductor
// de fotogramas lo quita con --sin-recorte para comparar
extern bool g_puchiRecorteExacto;

extern bool g_puchiLotesIopActivos;
extern bool g_puchiTablaComun;
extern bool g_puchiCargarProfundidad;
extern bool g_puchiAlfaDestino;
extern bool g_puchiSubidasJuntas;
extern bool g_puchiSaltarEsperasIop;
extern bool g_puchiEnLinea;
extern bool g_puchiEsperasDos;
extern bool g_puchiEsperasPuras;
extern std::atomic<uint32> g_puchiEsperasPurasCuenta[3];
extern bool g_puchiPantallaDesplazada;
extern bool g_puchiCopiaPropia;
extern bool g_puchiBorrarProfundidad;
extern bool g_puchiVentanas;
extern bool g_puchiPorBloques;
extern int g_puchiTrozos;
extern bool g_puchiTandasSeguidas, g_puchiSitiosPaleta, g_puchiQuizaSucias, g_puchiMarcasPorPagina;
extern uint32_t g_puchiQuizaSaltos, g_puchiSinBuscar, g_puchiVerticesSaltados, g_puchiNivelesDibujados;
extern uint32 g_puchiTandasJuntas, g_puchiPaletasSitio;
extern bool g_puchiCuenta;
extern std::atomic<uint32> g_puchiCuentas;
extern bool g_puchiPareja;
extern std::atomic<uint32> g_puchiParejas;
extern bool g_puchiSubidaDirecta;
extern std::atomic<uint32> g_puchiSubidasDirectas;
extern std::atomic<uint32> g_puchiLecturasSobran;
extern bool g_puchiFilasJustas;
extern bool g_puchiRepaso;
extern bool g_puchiPintar;
extern bool g_puchiSoloLeidos;
extern bool g_puchiBarajar;
extern bool g_puchiAlfaEntera;
extern bool g_puchiAlfaSiempre;
extern bool g_puchiRectangulos;
extern bool g_puchiPuntos;
extern bool g_puchiEntrelazar;
extern bool g_puchiMitades;
extern bool g_puchiMitadColor;
extern bool g_puchiPasarColumnas;
extern bool g_puchiCurvas;
extern bool g_puchiCurvaSuma;
extern bool g_puchiVentanaFila;
extern bool g_puchiZonas;
extern bool g_puchiSoloAltos;
extern bool g_puchiAlfaPorTrozos;
extern std::atomic<uint32> g_puchiZonasPuestas;
extern bool g_puchiPasos;
extern int g_puchiSinPruebaVana;
extern bool g_puchiConIndices;
extern bool g_puchiSeguidos;
extern bool g_puchiSinDibujo;
extern bool g_puchiSaltos;
extern bool g_puchiRepetidos;
extern bool g_puchiGrupos;
extern bool g_puchiCortos;
extern bool g_puchiTexIgual;
extern bool g_puchiPaletaLejos;
extern bool g_puchiBordes;
// «Mejorar imagen» (v0.126.0, GSH_OpenGL::FlipImpl)
extern int g_puchiMejora, g_puchiSalida[2], g_puchiNitidez, g_puchiMejoraDirecta, g_puchiDetalle, g_puchiFalloNulo;
extern uint32 g_puchiEscala;
extern uint32 g_puchiMedidaImagen[2];
extern uint32 g_puchiEscalaImagen;
// Imágenes que no se ven (v0.110.0, parche en Ee_SubSystem.cpp)
extern std::atomic<uint32> g_puchiPaso;
extern std::atomic<uint32> g_puchiImagenes;
extern std::atomic<uint32> g_puchiRepetidas;

extern bool g_puchiVif, g_puchiGif, g_puchiVertices;
extern bool g_puchiReposo;
// Packs de texturas en HD (v0.133.0, nucleos/hd y gs/PuchiHdPs2.inc)
PUCHI_HD_FUNCIONES
static CGSHandler* gsAbierta();
extern uint32 g_puchiLoteGs, g_puchiRegistrosEnvio, g_puchiReloj;
extern bool g_puchiVifSeguida, g_puchiGifEntero, g_puchiImagenRapida;
extern uint32 g_puchiAvisosGs[2];
extern "C" EMSCRIPTEN_KEEPALIVE void ps2_ajuste(int clave, int valor)
{
	// Copiar a la memoria de la GS lo dibujado que se usa como textura (v0.60.0); se puede cambiar en marcha
	if(clave == 4) g_puchiLeerDibujado = valor != 0;
	if(clave == 1) g_puchiStreamVertices = valor != 0;
	// Texturas ya con sus colores y, de los parámetros, solo los que lee el sombreador (v0.135.0)
	if(clave == 56) g_puchiPintar = valor != 0;
	if(clave == 57) g_puchiSoloLeidos = valor != 0;
	if(clave == 58) PuchiGl::g_capas = valor != 0;
	// Envíos a la GS que se juntan antes de despertar al hilo del dibujo (v0.137.0); antes de arrancar
	if(clave == 62) g_puchiLoteGs = static_cast<uint32>(valor);
	// El camino de los datos al dibujo (v0.138.0): las órdenes de la VIF1 en un solo bucle, los paquetes enteros del GIF, las
	// imágenes sin reservar memoria para la función, los registros de cada envío y cada cuántas veces se mira el reloj (2^n - 1)
	if(clave == 80) g_puchiVifSeguida = valor != 0;
	if(clave == 81) g_puchiGifEntero = valor != 0;
	if(clave == 82) g_puchiImagenRapida = valor != 0;
	if(clave == 83) g_puchiRegistrosEnvio = static_cast<uint32>(valor);
	if(clave == 84) g_puchiReloj = static_cast<uint32>(valor);
	// (v0.138.0) Una prueba de alfa que pasan todos los puntos no es una prueba
	if(clave == 85) g_puchiSinPruebaVana = valor;
	// (v0.138.0) Los triángulos con índices: cada vértice, una vez
	if(clave == 86) g_puchiConIndices = valor != 0;
	// (v0.138.0) Las texturas que se recortan a su tamaño, sin sombreador propio
	if(clave == 87) g_puchiBordes = valor != 0;
	// (v0.138.0) Menos pasadas de dibujo: las copias de la imagen de varios dibujos, de una vez (1), y lo que va a otras
	// imágenes pequeñas, junto (2)
	if(clave == 88)
	{
		PuchiGl::g_esperas = valor & 1;
		PuchiGl::g_apartes = valor & 2;
	}
	// (v0.141.0) Más de lo mismo: los trozos que se suben a una imagen, juntos (1), y qué dibujos se tocan, por cuadros de
	// 16 puntos y no por el rectángulo que los rodea (2); y la profundidad, solo en las imágenes que la usan (4)
	if(clave == 97)
	{
		g_puchiSubidasJuntas = valor & 1;
		PuchiGl::g_porCuadros = valor & 2;
		PuchiGl::g_profundidadJusta = valor & 4;
	}
	// (v0.138.0) Los vértices que siguen al primer triángulo de una tanda, de una vez
	if(clave == 89) g_puchiSeguidos = valor != 0;
	// El dibujo en lotes (v0.98.0): antes de la primera imagen
	if(clave == 29) PuchiGl::g_activo = valor != 0;
	if(clave == 30) PuchiGl::g_dibujosPorLote = valor;
	// Antes de arrancar: lo ya traducido no cambia
	if(clave == 2) g_puchiRedondeoCero = valor != 0;
	// También en los microprogramas de la VU0 y la VU1 (v0.59.4, prueba)
	if(clave == 3) g_puchiRedondeoVu = valor != 0;
	// Juntar el código del EE más usado en lotes (v0.62.0); antes de arrancar
	if(clave == 5) g_puchiLotes = valor != 0;
	if(clave == 6) g_puchiRecorteExacto = valor != 0;
	// Lotes del IOP y tabla común de los lotes (v0.67.0), apagados desde la v0.67.1: la v0.67.0 cerraba Safari en
	// el iPhone. Antes de arrancar
	if(clave == 7) g_puchiLotesIopActivos = valor != 0;
	if(clave == 8) g_puchiTablaComun = valor != 0;
	// Profundidad subida por el procesador, cargada en el búfer de profundidad (v0.68.0), activada
	if(clave == 9) g_puchiCargarProfundidad = valor != 0;
	// Prueba de alfa de destino con una copia de la imagen (v0.68.0), activada
	if(clave == 10) g_puchiAlfaDestino = valor != 0;
	// Saltar las esperas del IOP que preguntan la hora sin parar (v0.69.0, parche en PS2VM.cpp), activado; se
	// puede cambiar en marcha
	if(clave == 11) g_puchiSaltarEsperasIop = valor != 0;
	// Funciones minúsculas del EE en línea (v0.72.0, parche en EeBasicBlock.cpp), activado; antes de arrancar
	if(clave == 12) g_puchiEnLinea = valor != 0;
	// Esperas del EE repartidas en dos bloques (v0.73.0, parche en EeBasicBlock.cpp), activado; antes de arrancar
	if(clave == 13) g_puchiEsperasDos = valor != 0;
	// Pantalla desplazada dentro de lo dibujado (v0.76.0, parche en GSH_OpenGL), activado; en marcha
	if(clave == 14) g_puchiPantallaDesplazada = valor != 0;
	// Dibujos que leen su propio framebuffer, con una copia (v0.76.0, parche en GSH_OpenGL), activado; en marcha
	if(clave == 15) g_puchiCopiaPropia = valor != 0;
	// Borrar la profundidad cuando el juego dibuja un color en ella con mezcla o sombreado (v0.76.0), activado
	if(clave == 16) g_puchiBorrarProfundidad = valor != 0;
	// Traductor propio del EE (v0.96.0, nucleos/ps2/ee): 20, activado; del 21 al 27, sus ajustes (EePuente.h).
	// Antes de arrancar
	if((clave >= 20 && clave < 28) || (clave >= 35 && clave <= 37) || (clave >= 39 && clave <= 44) || clave == 54 || clave == 55 || (clave >= 59 && clave <= 61) || (clave >= 75 && clave <= 79) || clave == 99 || clave == 111 || clave == 113 || clave == 122 || clave == 123) PuchiEe::Ajusta(clave, valor);
	if(clave == 76) g_puchiReposo = valor != 0;
	// Traductor propio de la VU1 (v0.97.0, VuTraductor.h): los microprogramas de la geometría. Antes de arrancar.
	// Con el redondeo también en la VU (3), los hace Play!
	if(clave == 28) PuchiVu::g_activo = valor != 0;
	if(clave == 103) PuchiVu::g_deVu0 = valor != 0;	//los de la VU0 (v0.148.0)
	if((clave >= 90 && clave <= 95) || clave == 112 || clave == 114) PuchiVu::Ajusta(clave, valor);
	// Veces que se interpreta un bloque del IOP antes de compilarlo (v0.102.0); 0, a la primera
	if(clave == 31) PuchiIop::g_umbral = static_cast<uint32>(valor);
	// El traductor del IOP por regiones (v0.138.0, IopTraductor.h), activado: 70, con regiones; 71, veces que se usa un
	// bloque antes de traducirlo; 72, el reposo sin pasar por el procesador; 73, los módulos de las llamadas apuntados;
	// 74, los contadores solo cuando hacen falta (1) y los atajos del sonido (2). Antes de arrancar
	if(clave == 70) PuchiIop::g_regiones = valor != 0;
	if(clave == 71) PuchiIop::g_calor = static_cast<uint32>(valor);
	if(clave == 72) PuchiIop::g_reposo = valor != 0;
	if(clave == 73) PuchiIop::g_llamadas = valor != 0;
	if(clave == 74) { PuchiIop::g_contadores = (static_cast<int>(valor) & 1) != 0; PuchiIop::g_sonido = (static_cast<int>(valor) & 2) != 0; }
	// Campos que dura cada imagen, por lo menos (v0.110.0): 0, sin tocar; con 256 más, también las de los juegos que
	// esperan a la pantalla. En marcha
	if(clave == 33) g_puchiPaso = static_cast<uint32>(valor);
	// Las texturas por su contenido (v0.114.0, PuchiTexturas.h): antes de la primera imagen
	if(clave == 38) PuchiTexturas::g_activo = valor != 0;
	// Trozos de lo dibujado usados como textura, copiados en la tarjeta gráfica (v0.119.0, parche en GSH_OpenGL), activado; en
	// marcha
	if(clave == 45) g_puchiVentanas = valor != 0;
	// 1, copiar en la tarjeta gráfica las texturas dibujadas que empiezan a mitad de página; 2, los montones (v0.147.0)
	// La cuenta de las sombras en el alfa de la propia imagen, con la mezcla de la tarjeta gráfica (v0.150.0)
	if(clave == 104) g_puchiCuenta = valor != 0;
	if(clave == 106)
	{
		//(v0.152.0) las paletas: bit 0, no releerlas entre dos tandas seguidas; bit 1, reconocerlas por su sitio y sus colores
		g_puchiTandasSeguidas = (valor & 1) != 0;
		g_puchiSitiosPaleta = (valor & 2) != 0;
		g_puchiQuizaSucias = (valor & 4) != 0;
		g_puchiMarcasPorPagina = (valor & 8) != 0;
	}
	if(clave == 105) PuchiGl::g_tiras = valor != 0;	//las tiras que leen la imagen pequeña que acaban de pintar, juntas (v0.150.0)
	if(clave == 102)
	{
		g_puchiTrozos = valor & 1;
		PuchiGl::g_montones = valor & 2;
	}
	if(clave == 101) g_puchiPorBloques = valor != 0; // lo dibujado, por bloques y no por páginas (v0.146.0)
	//Las imágenes, con las filas que usa el juego y no siempre 1024 (v0.121.0; antes de arrancar)
	if(clave == 46) g_puchiFilasJustas = valor != 0;
	//La prueba de alfa de destino de un dibujo que repite el anterior, sin copiar la imagen (v0.121.0)
	if(clave == 47) g_puchiRepaso = valor != 0;
	// Para comparar (v0.131.0): 1, los bytes que un juego pasa de una imagen a otra dibujando con otro formato, en la tarjeta
	// gráfica; 2, el alfa de más de 0x80 en las imágenes que lee el juego; 4, en todas, sin esperar a que lo lea;
	// 8, los rectángulos con los puntos de la consola
	if(clave == 53)
	{
		g_puchiBarajar = (valor & 1) != 0;
		g_puchiAlfaEntera = (valor & 2) != 0;
		g_puchiAlfaSiempre = (valor & 4) != 0;
		g_puchiRectangulos = (valor & 8) != 0;
		g_puchiPuntos = (valor & 16) != 0;
		g_puchiEntrelazar = (valor & 32) != 0;
		g_puchiCurvas = (valor & 64) != 0;
		g_puchiPasos = (valor & 128) != 0;
	}
	// 1, la curva de color de Manhunt 2, de una vez; 2, las texturas de una fila de páginas sacadas de una imagen de otro ancho,
	// en la tarjeta gráfica (v0.172.0)
	if(clave == 117)
	{
		g_puchiCurvaSuma = (static_cast<int>(valor) & 1) != 0;
		g_puchiVentanaFila = (static_cast<int>(valor) & 2) != 0;
	}
	//Las hojas de letras que el juego cambia con cada dibujo, solo por la zona que usa (v0.173.0)
	if(clave == 118) g_puchiZonas = valor != 0;
	//Las imágenes de las que el juego solo escribe los bits altos, en la de 32 bits (v0.173.0)
	if(clave == 119) g_puchiSoloAltos = valor != 0;
	//El alfa de lo dibujado, a la memoria solo en el trozo en el que se ha escrito (v0.176.0)
	if(clave == 120) g_puchiAlfaPorTrozos = valor != 0;
	//1, las páginas que un sprite borra a medias como color y a medias como profundidad; 2, lo dibujado en la columna de una
	//imagen, al pasar de la suelta a la grande y al revés (v0.138.0)
	if(clave == 96)
	{
		g_puchiMitades = (valor & 1) != 0;
		g_puchiMitadColor = (valor & 4) != 0;
		g_puchiPasarColumnas = (valor & 2) != 0;
	}
	// «Mejorar imagen» (v0.126.0): 0 nada, 1 bordes suaves, 2 además escalada a la medida que tiene en la pantalla
	// (49 y 50, en puntos), y la nitidez en porcentaje. Se cambian en marcha
	if(clave == 52) g_puchiEscala = (valor < 4) || (valor > 12) ? 4 : static_cast<uint32>(valor); //v0.127.0: en cuartos (4 a 8)
	// Con el juego abierto, en el dibujo siguiente (v0.129.0)
	if(clave == 52)
	{
		if(CGSHandler* g = gsAbierta()) g->PuchiCambiarEscala();
	}
	if(clave == 48) g_puchiMejora = (valor < 0) || (valor > 2) ? 0 : valor;
	if(clave == 49) g_puchiSalida[0] = valor;
	if(clave == 50) g_puchiSalida[1] = valor;
	if(clave == 51) g_puchiNitidez = valor;
	if(clave == 116) g_puchiSubidaDirecta = valor != 0;	//lo recién subido, de la memoria y no de una imagen vieja (v0.170.0)
	if(clave == 115) g_puchiPareja = valor != 0;	//el alfa de destino, de la textura del dibujo anterior (v0.170.0)
	if(clave == 110) PuchiGl::g_esperaRapida = valor != 0;	//descarte por la caja antes de mirar triángulo a triángulo (v0.156.0)
	if(clave == 121) { g_puchiRepetidos = valor & 1; g_puchiGrupos = valor & 2; g_puchiCortos = valor & 4; g_puchiTexIgual = valor & 8; g_puchiPaletaLejos = valor & 16; }	//registros que repiten su valor, vértices por grupos (v0.215.0) grupos iguales (v0.216.0) escrituras que no cambian nada y paletas lejos de lo que se pinta (v0.217.0)
	if(clave == 109) { g_puchiSinDibujo = valor & 1; g_puchiSaltos = valor & 2; }	//los vértices que no dibujan, por el bucle rápido (v0.156.0)
	if(clave == 108) g_puchiEsperasPuras = valor != 0;	//esperas que no cambian nada (v0.155.0, EeEspera.h)
	if(clave == 107) g_puchiFalloNulo = valor;  // los puntos transparentes no escriben la profundidad con la prueba de alfa de solo color (v0.155.0)
	if(clave == 100) g_puchiDetalle = valor;  // detalle de las texturas y de las imágenes entrelazadas (v0.145.0): un bit por cosa
	if(clave == 98) g_puchiMejoraDirecta = valor;  // la mejora lee la imagen sin copiarla antes (v0.142.0; 0, como antes)
	// Los atajos de la v0.111.0, para comparar: 1, desempaquetado del VIF; 2, paquetes del GIF; 4, vértices de la GS
	if(clave == 34)
	{
		g_puchiVif = (valor & 1) != 0;
		g_puchiGif = (valor & 2) != 0;
		g_puchiVertices = (valor & 4) != 0;
	}
}

// Traductor propio del EE, desde el arranque (v0.96.0): 0, regiones traducidas; 1, las que valen ahora; 2, las
// quitadas porque el juego cambió su código; 3, instrucciones traducidas; 4, KB de los módulos; 5, ms en traducir;
// 6, de esos, los de crear los módulos; 7, instrucciones hechas en el intérprete; 8, las hechas en regiones (ciclos);
// 9, entradas a regiones desde el bucle; 10, bloques hechos por Play!; 11, bloques vistos
extern "C" EMSCRIPTEN_KEEPALIVE double ps2_traductor(int cual)
{
	const auto& m = PuchiEe::g_medidas;
	const auto& v = PuchiVu::g_medidas;
	switch(cual)
	{
	case 0: return m.regiones;
	case 1: return m.regionesVivas;
	case 2: return m.invalidadas;
	case 3: return m.instrTraducidas;
	case 4: return m.kbCodigo;
	case 5: return m.msTraducir;
	case 6: return m.msModulos;
	case 7: return static_cast<double>(m.interpretadas);
	case 8: return static_cast<double>(m.enRegiones);
	case 9: return static_cast<double>(m.deRegiones);
	case 10: return static_cast<double>(m.dePlay);
	case 11: return m.bloques;
	// La VU1 (v0.97.0): microprogramas traducidos, ejecutados y los que ha hecho Play!, KB, ms de traducir (y, de
	// ellos, de crear los módulos) y salidas a destinos que no conocía
	case 12: return v.unidades;
	case 13: return v.programas;
	case 14: return v.dePlay;
	case 15: return v.kb;
	case 16: return v.ms;
	case 17: return v.msModulos;
	case 18: return v.saltos;
	// El IOP (v0.102.0): bloques hechos en el intérprete y los compilados por usarse bastante
	case 19: return PuchiIop::g_interpretados;
	case 20: return PuchiIop::g_compilados;
	// Del EE (v0.112.0): módulos, con varias regiones cada uno
	case 21: return m.modulos;
	// Lo aprendido de otra vez (v0.115.0): bloques que ya se conocían y regiones traducidas al cargar un estado
	case 22: return m.sabidos;
	case 23: return m.adelantadas;
	// Sin salir de lo traducido (v0.116.0): porciones, y funciones que no volvían a la primera
	case 24: return m.porciones;
	case 25: return m.dentro;
	// Regiones quitadas que han vuelto tal cual y veces que a Safari no le quedaba sitio para más código (v0.133.0)
	case 26: return m.reactivadas;
	case 27: return m.sinSitio;
	// Accesos a memoria que no iban a donde siempre y regiones traducidas otra vez por eso (v0.135.0)
	case 28: return m.fallos;
	case 29: return m.rehechas;
	// Bucles que copian o rellenan memoria 16 bytes de golpe, traducidos (v0.136.0)
	case 30: return m.copias;
	// Programas de la VU0, la del procesador principal, hechos con el traductor propio (v0.148.0)
	case 31: return v.deVu0;
	// De la VU (v0.163.0): los que no caben en el nivel rápido de Safari y los bytes del más grande
	case 32: return v.grandes;
	case 33: return v.mayor;
	// Veces que se ha pasado de un trozo a otro de un programa partido por no caber (v0.165.0)
	case 34: return v.cortados;
	// Y de las veces que no quedaba sitio, las que ni soltando lo viejo lo ha habido (v0.230.0)
	case 35: return m.sigueSinSitio;
	// El IOP por regiones (v0.138.0): módulos creados, regiones puestas, KB, ms de traducir y bloques interpretados
	case 70: return PuchiIop::g_medidas.modulos;
	case 71: return PuchiIop::g_medidas.vivas;
	case 72: return PuchiIop::g_medidas.kb;
	case 73: return PuchiIop::g_medidas.ms;
	case 74: return PuchiIop::g_medidas.interpretados;
	default: return 0;
	}
}

// Lotes de código del EE (v0.62.0, los hace el parche en EeExecutor.cpp): 0, lotes hechos desde el arranque;
// 1, bloques que están ahora en lotes; 2, microsegundos que han costado. Del 3 al 5, lo mismo del IOP (v0.67.0).
// 6, llamadas a funciones minúsculas traducidas en línea desde el arranque (v0.72.0). Desde la v0.73.0: el 1 son
// los bloques vivos en lotes (antes, los que habían entrado alguna vez); 7, entradas al bucle de bloques que están
// en un lote; 8, candidatos dejados fuera por el tope; 9, esperas de dos bloques encontradas; 10, bloques que han
// entrado en algún lote; 11, KB de los módulos de los lotes hechos
// Microsegundos de cada parte del fotograma desde el arranque (v0.62.1, parche en PS2VM.cpp): 0, código del EE;
// 1, resto del EE (unidades vectoriales, DMA, temporizadores); 2, IOP; 3, sonido; y dentro del 1 (v0.63.0):
// 4, VU0; 5, VU1; 6, DMA, VIF, GIF, IPU, SIF y temporizadores
extern std::atomic<uint32> g_puchiUsPartes[7];
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_partes(int cual)
{
	return (cual >= 0 && cual < 7) ? g_puchiUsPartes[cual].load() : 0;
}

extern uint32 g_puchiLotesHechos;
extern uint32 g_puchiBloquesEnLotes;
extern uint32 g_puchiUsLotes;
extern uint32 g_puchiLotesHechosIop;
extern uint32 g_puchiBloquesEnLotesIop;
extern uint32 g_puchiUsLotesIop;
extern uint32 g_puchiEnLineaSitios;
extern std::atomic<uint32> g_puchiEntradasLote;
extern uint32 g_puchiLotesPerdidos;
extern uint32 g_puchiEsperasDosBloques;
extern uint32 g_puchiLotesConstruidos;
extern uint32 g_puchiKbLotes;
uint32 PuchiLotesVivosEe();
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_lotes(int cual)
{
	switch(cual)
	{
	case 0: return g_puchiLotesHechos;
	case 1: return PuchiLotesVivosEe();
	case 2: return g_puchiUsLotes;
	case 3: return g_puchiLotesHechosIop;
	case 4: return g_puchiBloquesEnLotesIop;
	case 5: return g_puchiUsLotesIop;
	case 6: return g_puchiEnLineaSitios;
	case 7: return g_puchiEntradasLote.load();
	case 8: return g_puchiLotesPerdidos;
	case 9: return g_puchiEsperasDosBloques;
	//Esperas que no cambian nada (v0.155.0): porciones dadas por pasadas, veces que se ha comprobado y dónde estaba el procesador
	case 12:
	case 13:
	case 14: return g_puchiEsperasPurasCuenta[cual - 12].load(std::memory_order_relaxed);
	case 10: return g_puchiLotesConstruidos;
	case 11: return g_puchiKbLotes;
	default: return 0;
	}
}

extern "C" uint32 LWL_Proxy(uint32, uint32, CMIPS*);
extern "C" uint32 LWR_Proxy(uint32, uint32, CMIPS*);
extern "C" uint64 LDL_Proxy(uint32, uint64, CMIPS*);
extern "C" uint64 LDR_Proxy(uint32, uint64, CMIPS*);
extern "C" void SWL_Proxy(uint32, uint32, CMIPS*);
extern "C" void SWR_Proxy(uint32, uint32, CMIPS*);
extern "C" void SDL_Proxy(uint32, uint64, CMIPS*);
extern "C" void SDR_Proxy(uint32, uint64, CMIPS*);

extern "C" uint32 puchi_suma_exacta(uint32 a, uint32 b) { return FpAddTruncate(a, b); }
extern "C" void puchi_tlb_lee(CMIPS* c) { CCOP_SCU::HandleTLBRead(c); }
extern "C" void puchi_tlb_escribe(CMIPS* c) { CCOP_SCU::HandleTLBWrite(c); }

// La máquina de Play! con las funciones que llama el código traducido registradas antes de crearla
class CPs2VmPuchi : public CPS2VM
{
protected:
	void CreateVM() override
	{
		using R = Jitter::CWasmFunctionRegistry;
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&EmptyBlockHandler), "_EmptyBlockHandler", "vi");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_GetByteProxy), "_MemoryUtils_GetByteProxy", "iii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_GetHalfProxy), "_MemoryUtils_GetHalfProxy", "iii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_GetWordProxy), "_MemoryUtils_GetWordProxy", "iii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_GetDoubleProxy), "_MemoryUtils_GetDoubleProxy", "jii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_SetByteProxy), "_MemoryUtils_SetByteProxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_SetHalfProxy), "_MemoryUtils_SetHalfProxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_SetWordProxy), "_MemoryUtils_SetWordProxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&MemoryUtils_SetDoubleProxy), "_MemoryUtils_SetDoubleProxy", "viji");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&LWL_Proxy), "_LWL_Proxy", "iiii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&LWR_Proxy), "_LWR_Proxy", "iiii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&LDL_Proxy), "_LDL_Proxy", "jiji");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&LDR_Proxy), "_LDR_Proxy", "jiji");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&SWL_Proxy), "_SWL_Proxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&SWR_Proxy), "_SWR_Proxy", "viii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&SDL_Proxy), "_SDL_Proxy", "viji");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&SDR_Proxy), "_SDR_Proxy", "viji");
		//v0.106.0: sin estas tres, el módulo del bloque que las usa no valía y el juego se paraba
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&FpAddTruncate), "_puchi_suma_exacta", "iii");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&CCOP_SCU::HandleTLBRead), "_puchi_tlb_lee", "vi");
		R::RegisterFunction(reinterpret_cast<uintptr_t>(&CCOP_SCU::HandleTLBWrite), "_puchi_tlb_escribe", "vi");
		CPS2VM::CreateVM();
	}
};

// Mando: botones en el orden de PS2::CControllerInfo (bit 4 = arriba ... bit 19 = R3) y los cuatro ejes
// de 0 a 255 (128 en el centro). Se pasa a la consola en cada vblank
static std::atomic<uint32> botones{0};
static std::atomic<uint32> ejes{0x80808080};
// Lo apretados que van equis y cuadrado con los gatillos del mando (v0.131.0), de 1 a 255; 0, el botón del todo
static std::atomic<uint32> presion{0};
extern uint8 g_puchiPresionEquis;
extern uint8 g_puchiPresionCuadrado;

class CPH_Puchi : public CPadHandler
{
public:
	void Update(uint8* ram) override
	{
		uint32 mascara = botones.load();
		uint32 e = ejes.load();
		const uint32 p = presion.load();
		g_puchiPresionEquis = static_cast<uint8>(p);
		g_puchiPresionCuadrado = static_cast<uint8>(p >> 8);
		for(auto* interfaz : m_interfaces)
		{
			for(unsigned int i = 0; i < PS2::CControllerInfo::MAX_BUTTONS; i++)
			{
				auto boton = static_cast<PS2::CControllerInfo::BUTTON>(i);
				if(PS2::CControllerInfo::IsAxis(boton))
					interfaz->SetAxisState(0, boton, static_cast<uint8>(e >> (8 * i)), ram);
				else
					interfaz->SetButtonState(0, boton, (mascara >> i) & 1, ram);
			}
		}
	}
};

// Sonido: lo que manda el SPU2 (estéreo, 16 bits), guardado hasta que el Worker lo recoge. Con dos hilos,
// lo escribe el del procesador y lo lee el del Worker
static std::vector<int16> sonido;
static std::mutex mutexSonido;
static std::atomic<unsigned int> frecuencia{44100};

class CSH_Puchi : public CSoundHandler
{
public:
	void Reset() override
	{
		std::lock_guard bloqueo(mutexSonido);
		sonido.clear();
	}
	void Write(int16* muestras, unsigned int cuantas, unsigned int hz) override
	{
		frecuencia = hz;
		std::lock_guard bloqueo(mutexSonido);
		// Como mucho un segundo guardado: si nadie lo recoge, se descarta lo más viejo
		if(sonido.size() > hz * 2) sonido.erase(sonido.begin(), sonido.begin() + cuantas);
		sonido.insert(sonido.end(), muestras, muestras + cuantas);
	}
	bool HasFreeBuffers() override
	{
		return true;
	}
	void RecycleBuffers() override
	{
	}
};

static CPs2VmPuchi* maquina = nullptr;
static constexpr int BLOQUES_SONIDO = 1;
static EMSCRIPTEN_WEBGL_CONTEXT_HANDLE contexto = 0;
static CGSHandler::NewFrameEvent::Connection conexionImagen;
static std::atomic<CGSHandler*> gs{nullptr};
static CGSHandler* gsAbierta() { return gs; }
static int anchoLienzo = 640;
static int altoLienzo = 480;
static uint32 imagenes = 0;
static uint32 dibujos = 0;
static std::string ultimoError;
// Tiempo de la GS en un hilo, que mide el parche en CGSHandler::SendGSCall
extern double g_puchiMsGs;

static int fallo(const char* donde, const std::exception& ex)
{
	ultimoError = std::string(donde) + ": " + ex.what();
	printf("%s\n", ultimoError.c_str());
	return 1;
}

int main()
{
	return 0;
}

static bool crearContexto()
{
	EmscriptenWebGLContextAttributes a;
	emscripten_webgl_init_context_attributes(&a);
	a.majorVersion = 2;
	a.minorVersion = 0;
	a.alpha = false;
	a.antialias = false;
	a.depth = false; // la GS dibuja en sus propios framebuffers: al lienzo solo va la imagen terminada
	a.stencil = false;
	a.preserveDrawingBuffer = false;
	contexto = emscripten_webgl_create_context("!lienzo", &a);
	if(contexto <= 0) return false;
	emscripten_webgl_make_context_current(contexto);
	return true;
}

// Crea la máquina con su GS, su mando y su sonido, y arranca el disco (en el hilo que la va a mover)
static void crearMaquina(const std::string& ruta)
{
	prepararLectorDisco();
	// Sonido según se hace, cada 45 muestras (v0.170.0). Play! lo da en bloques de 100 x 45, unos 100 ms de golpe, y hasta
	// la v0.169.0 iba en 20 x 45, 20,4 ms: algo más que un campo europeo, así que siempre quedaba dentro un bloque a medias
	// y cada segundo había un campo sin sonido, que la cola de la app tenía que tapar con 20 ms más de retraso
	CAppConfig::GetInstance().RegisterPreferenceInteger(PREF_AUDIO_SPUBLOCKCOUNT, BLOQUES_SONIDO);
	CAppConfig::GetInstance().SetPreferenceInteger(PREF_AUDIO_SPUBLOCKCOUNT, BLOQUES_SONIDO);
	maquina = new CPs2VmPuchi();
	maquina->Initialize();
	auto fabrica = CGSH_OpenGLJs::GetFactoryFunction(contexto);
	maquina->CreateGSHandler([fabrica]() {
		auto* g = fabrica();
		gs = g;
		return g;
	});
	CGSHandler::PRESENTATION_PARAMS p;
	p.mode = CGSHandler::PRESENTATION_MODE_FIT;
	p.windowWidth = anchoLienzo;
	p.windowHeight = altoLienzo;
	maquina->m_ee->m_gs->SetPresentationParams(p);
	maquina->CreatePadHandler([]() { return new CPH_Puchi(); });
	maquina->CreateSoundHandler([]() { return new CSH_Puchi(); });
	// Las imágenes terminadas se cuentan en el hilo que ejecuta la GS
	conexionImagen = maquina->m_ee->m_gs->OnNewFrame.Connect([](uint32 llamadas) {
		imagenes++;
		dibujos += llamadas;
	});
	CAppConfig::GetInstance().SetPreferencePath(PREF_PS2_CDROM0_PATH, ruta);
	// La consola, en español (v0.167.0), como en las demás de la app: Play! decía japonés y los juegos europeos, que no lo
	// traen, elegían otro (X-Men Origins: Wolverine salía en alemán)
	CAppConfig::GetInstance().SetPreferenceInteger(PREF_SYSTEM_LANGUAGE, 3);
	maquina->Reset();
	maquina->m_ee->m_os->BootFromCDROM();
	maquina->Resume();
}

// Crea el contexto de WebGL 2 sobre el lienzo (ancho y alto en puntos de la imagen)
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_iniciar(int ancho, int alto)
{
	anchoLienzo = ancho;
	altoLienzo = alto;
	if(!crearContexto())
	{
		ultimoError = "sin WebGL 2";
		return 2;
	}
	return 0;
}

// Estados (v0.58.4): guardar (1) o cargar (2) la consola entera en un fichero del sistema de ficheros del
// módulo. Play! los hace con su cola de mensajes, que en este núcleo es inmediata: van en el hilo que llama.
// Con dos hilos, el del procesador los hace entre fotogramas (ps2_estado_pedir solo deja la petición)
static std::atomic<int> peticionEstado{0};
static std::atomic<int> resultadoEstado{-1};
static std::string rutaEstado;

// Los estados, en memoria y sin fichero (v0.165.0): se piden con la ruta vacía. Lo que se guarda queda en trozos de 1 MB
// hasta que la app lo recoge (ps2_estado_memoria), y lo que se carga lo deja ella antes. Con dos hilos, cada trozo de un
// fichero lo escribía el del motor por encargo del procesador, y el fichero crecía copiándose entero
class SalidaEstado : public Framework::CStream
{
public:
	enum : uint64 { TROZO = 1 << 20 };
	void Seek(int64 a, Framework::STREAM_SEEK_DIRECTION desde) override
	{
		donde = (desde == Framework::STREAM_SEEK_SET ? 0 : desde == Framework::STREAM_SEEK_CUR ? static_cast<int64>(donde) : static_cast<int64>(tam)) + a;
	}
	uint64 Tell() override { return donde; }
	uint64 Read(void*, uint64) override { throw std::runtime_error("Unsupported operation."); }
	bool IsEOF() override { return donde >= tam; }
	uint64 Write(const void* datos, uint64 n) override
	{
		auto p = static_cast<const uint8*>(datos);
		for(uint64 k = n; k;)
		{
			const uint64 cual = donde / TROZO, en = donde % TROZO, cabe = std::min(k, TROZO - en);
			while(trozos.size() <= cual) trozos.emplace_back(new uint8[TROZO]);
			memcpy(trozos[cual].get() + en, p, cabe);
			p += cabe; donde += cabe; k -= cabe;
		}
		tam = std::max(tam, donde);
		return n;
	}
	void Vacia() { trozos.clear(); tam = donde = 0; }
	std::vector<std::unique_ptr<uint8[]>> trozos;
	uint64 tam = 0, donde = 0;
};
static SalidaEstado salidaEstado;
static std::vector<uint8> entradaEstado;
extern Framework::CStream* g_puchiEstadoSale;
extern Framework::CStream* g_puchiEstadoEntra;
extern bool g_puchiEstadoCopia;
bool PuchiSigueEstado(Framework::CStream&);
void PuchiOlvidaEstado();

/*
 * Trucos (v0.181.0), con el motor de la app (nucleos/trucos_prog.h). Todo se hace en el hilo del procesador, entre fotogramas: la app
 * deja la lista entera (un programa por línea) y se coge antes del siguiente, y antes de guardar o de cargar un estado.
 */
#define TRP_GRANDE 0
#include "../trucos_prog.h"
void PuchiEeRamWritten(uint32, uint32);
extern uint32 g_puchiSumaElf;
extern void (*g_puchiEstadoExtra)(Framework::CZipArchiveWriter*, Framework::CZipArchiveReader*);
static uint8_t* puchi_ram(uint32_t* tam)
{
	*tam = PS2::EE_RAM_SIZE;
	return maquina ? maquina->m_ee->m_ram : nullptr;
}
static bool puchi_sitio(uint32_t dir, uint32_t tam, uint32_t* off)
{
	*off = dir & 0x1FFFFFFF;
	return (*off < PS2::EE_RAM_SIZE) && (tam <= PS2::EE_RAM_SIZE - *off);
}
static void puchi_cambia(uint32_t off, uint32_t tam) { PuchiEeRamWritten(off, tam); }
static uint32_t puchi_botones(void) { return 0; }
// j y jal
static uint32_t puchi_salto(uint32_t, uint32_t instr) { return (instr >> 27) == 1 ? (instr & 0x3FFFFFF) << 2 : 0; }

static std::mutex cerrojoTrucos;
static std::string textoTrucos;
static std::atomic<bool> hayTrucos{false};

extern "C" EMSCRIPTEN_KEEPALIVE void ps2_trucos(const char* texto)
{
	std::lock_guard<std::mutex> guarda(cerrojoTrucos);
	textoTrucos = texto;
	hayTrucos = true;
}
static void cogerTrucos()
{
	if(!hayTrucos) return;
	std::string texto;
	{
		std::lock_guard<std::mutex> guarda(cerrojoTrucos);
		texto.swap(textoTrucos);
		hayTrucos = false;
	}
	trpLista(texto.c_str());
}
static void aplicarTrucos()
{
	cogerTrucos();
	trpAplicar();
}

#define ESTADO_TRUCOS "puchi_trucos"
static void estadoTrucos(Framework::CZipArchiveWriter* guarda, Framework::CZipArchiveReader* carga)
{
	if(guarda)
	{
		static std::vector<uint8> lista;
		lista.resize(trpTam());
		if(lista.empty()) return;
		trpGuardar(lista.data());
		guarda->InsertFile(std::make_unique<CMemoryStateFile>(ESTADO_TRUCOS, lista.data(), lista.size()));
		return;
	}
	std::vector<uint8> lista;
	if(carga->GetFileHeader(ESTADO_TRUCOS))
	{
		auto fichero = carga->BeginReadFile(ESTADO_TRUCOS);
		uint8 trozo[4096];
		while(uint64 n = fichero->Read(trozo, sizeof(trozo))) lista.insert(lista.end(), trozo, trozo + n);
	}
	const size_t tam = trpBuscar(lista.data(), lista.size());
	trpCargado(lista.data() + lista.size() - tam, tam);
}

// La suma del ejecutable del disco, la que usa PCSX2 para nombrar cada versión
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_suma() { return g_puchiSumaElf; }

static int hacerEstado(int tipo, const std::string& ruta)
{
	try
	{
		cogerTrucos();
		g_puchiEstadoExtra = estadoTrucos;
		// Con dos hilos, la GS acaba antes lo que tiene pendiente (cargar escribe su memoria y sus registros)
		maquina->m_ee->m_gs->SendGSCall([]() {}, true, true);
		if(tipo == 3)
		{
			// Reiniciar con el mismo disco (v0.60.0, con dos hilos en el del procesador)
			trpReinicia();
			maquina->Pause();
			maquina->Reset();
			maquina->m_ee->m_os->BootFromCDROM();
			maquina->Resume();
			return 0;
		}
		// Lo que el traductor ha aprendido del código del juego (v0.115.0), para guardarlo entre sesiones
		if(tipo == 4)
		{
			PuchiEe::SacaAprendido();
			return 0;
		}
		// Solo la copia del momento (v0.165.0), que se comprime después con ps2_estado_memoria(5)
		g_puchiEstadoCopia = tipo == 5;
		if(tipo == 5) tipo = 1;
		Framework::CPtrStream entra(entradaEstado.data(), entradaEstado.size());
		if(ruta.empty()) (tipo == 1 ? g_puchiEstadoSale : g_puchiEstadoEntra) = (tipo == 1) ? static_cast<Framework::CStream*>(&salidaEstado) : &entra;
		if(tipo == 1) salidaEstado.Vacia();
		bool bien = (tipo == 1) ? maquina->SaveState(ruta).get() : maquina->LoadState(ruta).get();
		g_puchiEstadoSale = g_puchiEstadoEntra = nullptr;
		g_puchiEstadoCopia = false;
		if(tipo == 2 && bien) PuchiEe::Adelanta(700);
		// Un estado que falla a medias deja la consola en pausa (PauseImpl en LoadVMState), y RunFrame no
		// hace nada en pausa: la app volvería al estado de antes y el juego se quedaría quieto sin avisar
		if(tipo == 2 && maquina->GetStatus() != CVirtualMachine::RUNNING) maquina->Resume();
		return bien ? 0 : 1;
	}
	catch(const std::exception& ex)
	{
		ultimoError = std::string("estado: ") + ex.what();
		return 2;
	}
}

// Pide guardar (1) o cargar (2) el estado en ruta. 0 si se acepta; el resultado, con ps2_estado_resultado
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_estado_pedir(int tipo, const char* ruta)
{
	if(!maquina || peticionEstado != 0) return 1;
	resultadoEstado = -1;
#ifdef PUCHI_GS_EXTERNAL
	rutaEstado = ruta;
	peticionEstado = tipo;
#else
	resultadoEstado = hacerEstado(tipo, ruta);
#endif
	return 0;
}

// El estado en memoria, con la petición ya acabada: 0, cuántos bytes se han guardado; 1, dónde está el trozo `n`; 2, soltarlo;
// 3, sitio para `n` bytes antes de cargarlo; 4, soltar ese sitio; 5, tras la petición 5, comprimir la copia durante `n` ms como
// mucho: 1 si ya está entera, 0 si falta y 2 si no se puede; 6, dejarla
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_estado_memoria(int que, uint32 n)
{
	switch(que)
	{
	case 0: return static_cast<uint32>(salidaEstado.tam);
	case 1: return n < salidaEstado.trozos.size() ? static_cast<uint32>(reinterpret_cast<uintptr_t>(salidaEstado.trozos[n].get())) : 0;
	case 2: salidaEstado.Vacia(); return 0;
	case 3:
		try { entradaEstado.resize(n); }
		catch(const std::exception&) { return 0; }
		return static_cast<uint32>(reinterpret_cast<uintptr_t>(entradaEstado.data()));
	case 4: std::vector<uint8>().swap(entradaEstado); return 0;
	case 5:
		try
		{
			const double hasta = emscripten_get_now() + n;
			do
			{
				if(PuchiSigueEstado(salidaEstado)) return 1;
			} while(emscripten_get_now() < hasta);
			return 0;
		}
		catch(const std::exception& ex)
		{
			ultimoError = std::string("estado: ") + ex.what();
			PuchiOlvidaEstado();
			return 2;
		}
	case 6: PuchiOlvidaEstado(); return 0;
	}
	return 0;
}

// Los sombreadores de la vez anterior (v0.147.0), después del primer fotograma: `datos` son `cuantos` números de 64 bits.
// Devuelve cuántos faltan; sin datos, solo lo pregunta (y pide los siguientes)
extern uint32 g_puchiVersionCaps;
extern std::vector<uint64> g_puchiCapsUsadas;
extern uint32 g_puchiPrevios[3];
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_sombreadores(const uint64* datos, int cuantos)
{
	CGSHandler* g = gsAbierta();
	if(!g) return 0;
	if(datos) g->PuchiPedirSombreadores(datos, static_cast<uint32>(cuantos));
	return static_cast<int>(g->PuchiFaltanSombreadores());
}
// Los usados en esta sesión: 0, dónde están; 1, cuántos; 2, la versión de sus bits; 3 a 5, de los de antes, los pedidos, los
// usados y los usados antes de acabar
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_sombreadores_usados(int cual)
{
	if(cual == 0) return static_cast<int>(reinterpret_cast<uintptr_t>(g_puchiCapsUsadas.data()));
	if(cual == 1) return static_cast<int>(g_puchiCapsUsadas.size());
	if(cual == 2) return static_cast<int>(g_puchiVersionCaps);
	return (cual >= 3) && (cual <= 5) ? static_cast<int>(g_puchiPrevios[cual - 3]) : 0;
}

// Lo aprendido del código del juego: ponerlo antes de arrancar y, tras la petición 4, dónde está y cuántos bytes son
extern "C" EMSCRIPTEN_KEEPALIVE void ps2_aprende(const uint8_t* datos, int bytes)
{
	PuchiEe::PonAprendido(datos, static_cast<uint32_t>(bytes));
}
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_aprendido(int cual)
{
	const auto& v = PuchiEe::g_sacado;
	return cual == 0 ? static_cast<int>(reinterpret_cast<uintptr_t>(v.data())) : static_cast<int>(v.size());
}

// -1 mientras se hace; 0 bien; 1 o 2 si ha fallado
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_estado_resultado()
{
	return resultadoEstado;
}

#ifndef PUCHI_GS_EXTERNAL

// Un hilo: arranca el disco (ISO, CHD, CSO o CUE) desde su ruta en el sistema de ficheros del módulo
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_arrancar(const char* ruta)
{
	try
	{
		crearMaquina(ruta);
		return 0;
	}
	catch(const std::exception& ex)
	{
		return fallo("ps2_arrancar", ex);
	}
}

// Reinicia la consola con el mismo disco (v0.59.0). 0 si va bien
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_reiniciar()
{
	try
	{
		cogerTrucos();
		trpReinicia();
		maquina->Pause();
		maquina->Reset();
		maquina->m_ee->m_os->BootFromCDROM();
		maquina->Resume();
		return 0;
	}
	catch(const std::exception& ex)
	{
		return fallo("ps2_reiniciar", ex);
	}
}

// Un fotograma de la consola (hasta el siguiente vblank). 0 si va bien. maxMs solo cuenta con dos hilos
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_fotograma(double, int)
{
	try
	{
		// En pausa, RunFrame no hace nada: mejor avisar que dejar el juego quieto
		if(maquina->GetStatus() != CVirtualMachine::RUNNING)
		{
			ultimoError = "la consola se ha parado";
			return 4;
		}
		maquina->RunFrame();
		aplicarTrucos();
		return 0;
	}
	catch(const std::exception& ex)
	{
		return fallo("ps2_fotograma", ex);
	}
}

#else

// Dos hilos (v0.58.0 en la página de prueba; en la app desde la v0.60.0): el procesador de la consola
// va en un hilo de Emscripten y la GS en el del motor (PUCHI_GS_EXTERNAL), que la atiende mientras espera.
// Desde la v0.60.0 el procesador no lleva reloj propio: hace un fotograma cada vez que el motor se lo pide
// (ps2_fotograma), con como mucho dos pedidos por delante, para que la app marque el ritmo (pausa, avance
// rápido, ahorro de batería) y el dibujo de un fotograma vaya a la vez que el cálculo del siguiente
static std::string rutaDisco;
// Para acabar (v0.204.0): el motor lo pide con ps2_salir y el procesador termina entre dos fotogramas
static std::atomic<bool> salir{false}, terminado{false};
static std::atomic<int> estado{0}; // 0 arrancando, 1 en marcha, 2 parado por un fallo
static std::atomic<uint32> pedidos{0};  // fotogramas pedidos (sube el hilo del motor)
static std::atomic<uint32> hechos{0};   // fotogramas hechos (sube el hilo del procesador)
static std::atomic<uint32> usProcesador{0};
static std::atomic<uint64> usProcesadorTotal{0};
static double msGsTotal = 0;
static std::atomic<uint32> usPeor{0};
static double msGsBomba = 0;
// Fotogramas que el procesador puede llevar por delante de lo que ha recogido el motor
static constexpr uint32 MAX_POR_DELANTE = 2;

static void despertarProcesador()
{
	emscripten_futex_wake(reinterpret_cast<volatile void*>(&pedidos), 1);
}

static void* hiloProcesador(void*)
{
	try
	{
		crearMaquina(rutaDisco);
		estado = 1;
		while(!salir)
		{
			if(int tipo = peticionEstado.load())
			{
				// La petición se libera antes de dar el resultado: quien lo espera puede pedir la siguiente en
				// seguida (guardar y cargar seguidos, al cargar un estado)
				int r = hacerEstado(tipo, rutaEstado);
				peticionEstado = 0;
				resultadoEstado = r;
				continue;
			}
			uint32 p = pedidos.load();
			if(hechos.load() >= p)
			{
				// Sin fotograma pedido: espera a que lo pidan (ps2_fotograma y ps2_esperar_estado lo despiertan);
				// como mucho 100 ms, por si acaso, para no despertarse sin trabajo con el menú abierto
				emscripten_futex_wait(reinterpret_cast<volatile void*>(&pedidos), p, 100.0);
				continue;
			}
			if(maquina->GetStatus() != CVirtualMachine::RUNNING) throw std::runtime_error("la consola se ha parado");
			double t0 = emscripten_get_now();
			maquina->RunFrame();
			aplicarTrucos();
			uint32 us = static_cast<uint32>((emscripten_get_now() - t0) * 1000.0);
			usProcesador += us;
			usProcesadorTotal += us;
			if(us > usPeor) usPeor = us;
			hechos++;
			// Despierta al hilo del motor si espera a la GS: así ve en seguida que el fotograma está hecho
			if(CGSHandler* g = gs) g->PuchiAvisa();
		}
	}
	catch(const std::exception& ex)
	{
		ultimoError = std::string("procesador: ") + ex.what();
		printf("%s\n", ultimoError.c_str());
		estado = 2;
	}
	terminado = true;
	return nullptr;
}

// Arranca el hilo del procesador con el disco; la GS se atiende con ps2_bombear o ps2_fotograma
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_arrancar(const char* ruta)
{
	rutaDisco = ruta;
	pthread_attr_t atributos;
	pthread_attr_init(&atributos);
	pthread_attr_setstacksize(&atributos, 8 * 1024 * 1024);
	pthread_t hilo;
	int r = pthread_create(&hilo, &atributos, hiloProcesador, nullptr);
	pthread_attr_destroy(&atributos);
	if(r != 0)
	{
		ultimoError = "no se pudo crear el hilo del procesador";
		return 3;
	}
	pthread_detach(hilo);
	return 0;
}

// Atiende una vez lo que la GS tiene pendiente y las llamadas que el procesador manda a este hilo
// (sistema de ficheros). true si la GS ha terminado una imagen
static bool atenderGs()
{
	emscripten_main_thread_process_queued_calls();
	CGSHandler* g = gs;
	if(!g) return false;
	double t0 = emscripten_get_now();
	bool imagen = g->PumpCalls();
	const double ms = emscripten_get_now() - t0;
	msGsBomba += ms;
	msGsTotal += ms;
	return imagen;
}

static void esperarGs()
{
	CGSHandler* g = gs;
	if(g)
		g->WaitForCalls(1);
	else
		usleep(500);
}

// Ejecuta lo que la GS tiene pendiente durante como mucho maxMs. 1 si hay una imagen nueva, 0 si no, -1 si
// el procesador se ha parado por un fallo
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_bombear(double maxMs)
{
	double inicio = emscripten_get_now();
	try
	{
		while(true)
		{
			if(atenderGs()) return 1;
			if(estado == 2) return -1;
			if(emscripten_get_now() - inicio >= maxMs) return 0;
			esperarGs();
		}
	}
	catch(const std::exception& ex)
	{
		fallo("GS", ex);
		estado = 2;
		return -1;
	}
}

// Espera a que se cumpla listo(), atendiendo la GS y, casi al momento, lo que el procesador pide a este
// hilo: cada escritura o lectura de un fichero del módulo pasa por aquí (un estado de 10 MB son miles), y
// esperar a la GS de milisegundo en milisegundo lo hacía muy lento. true si se cumple; false si pasan maxMs
template <typename Condicion>
static bool esperarAtendiendo(double maxMs, Condicion listo)
{
	double inicio = emscripten_get_now();
	try
	{
		while(!listo())
		{
			if(estado == 2 || emscripten_get_now() - inicio >= maxMs) return false;
			atenderGs();
			usleep(50);
		}
		return true;
	}
	catch(const std::exception& ex)
	{
		fallo("GS", ex);
		estado = 2;
		return false;
	}
}

// Espera a que el procesador cree la máquina. 1 en marcha, 2 fallo, 0 si no llega a tiempo
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_esperar_arranque(double maxMs)
{
	esperarAtendiendo(maxMs, []() { return estado != 0; });
	return estado;
}

// Al cerrar el juego (v0.204.0): que el procesador termine él solo, atendiendo la GS mientras acaba lo que tenga a medias.
// Safari no siempre mata un hilo que espera dentro de otro ya terminado, y con él se quedaba toda la memoria del juego.
// 1 si ha terminado; 0 si no llega en maxMs
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_salir(double maxMs)
{
	const double inicio = emscripten_get_now();
	salir = true;
	pedidos++;
	despertarProcesador();
	while(!terminado && emscripten_get_now() - inicio < maxMs)
	{
		try
		{
			atenderGs();
		}
		catch(...)
		{
			// Sin tarjeta gráfica, por ejemplo: ya no importa lo que se dibuje
		}
		usleep(50);
	}
	return terminado ? 1 : 0;
}

// Fotogramas hechos que ya ha recogido ps2_fotograma con `adelantar` (hilo del motor; v0.71.0)
static uint32 recogidos = 0;
// Con `adelantar`, fotogramas pedidos por delante de los recogidos: el que se recoge y el siguiente
static constexpr uint32 POR_DELANTE_ADELANTAR = 2;

// Un fotograma: lo pide al procesador (si no lleva ya dos por delante) y atiende la GS hasta que el
// procesador termina uno o pasan maxMs. 0 si va bien, 1 si el procesador se ha parado por un fallo.
// Con `adelantar` (el juego no llega a su velocidad), el procesador lleva siempre pedido el fotograma
// siguiente al que se recoge: no se para mientras el motor acaba el dibujo, entrega la imagen y el sonido
// y espera a la siguiente tanda, y el motor puede hacer tandas de un fotograma (una imagen por fotograma)
// sin frenar el juego. Cada llamada recoge un fotograma hecho (sin esperar si ya lo está), y el
// procesador va como mucho dos por delante de los recogidos. En la v0.70.0 iba uno por delante y lo
// pedía al acabar de atender la GS: el procesador esperaba a que terminase el dibujo de cada fotograma
// (Manhunt 2: 21 ms de procesador por fotograma y solo 41 fotogramas por segundo)
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_fotograma(double maxMs, int adelantar)
{
	try
	{
		double inicio = emscripten_get_now();
		if(adelantar)
		{
			// Lo hecho antes sin recoger (de llamadas sin `adelantar`) cuenta como recogido
			uint32 h = hechos.load();
			if(h - recogidos > POR_DELANTE_ADELANTAR) recogidos = h;
			while(pedidos.load() - recogidos < POR_DELANTE_ADELANTAR)
			{
				pedidos++;
				despertarProcesador();
			}
			while(hechos.load() == recogidos)
			{
				atenderGs();
				if(estado == 2) return 1;
				if(hechos.load() != recogidos) break;
				if(emscripten_get_now() - inicio >= maxMs) break;
				esperarGs();
			}
			if(hechos.load() != recogidos) recogidos++;
		}
		else
		{
			uint32 antes = hechos.load();
			if(pedidos.load() - antes < MAX_POR_DELANTE)
			{
				pedidos++;
				despertarProcesador();
			}
			while(true)
			{
				atenderGs();
				if(estado == 2) return 1;
				if(hechos.load() != antes) break;
				if(emscripten_get_now() - inicio >= maxMs) break;
				esperarGs();
			}
			// Lo hecho cuenta como recogido
			recogidos = hechos.load();
		}
		// Lo que la GS tenga ya en cola de ese fotograma, sin esperar más
		atenderGs();
		if(estado == 2) return 1;
		// Con `adelantar`, el procesador sigue con trabajo mientras el motor entrega la imagen
		if(adelantar)
		{
			while(pedidos.load() - recogidos < POR_DELANTE_ADELANTAR)
			{
				pedidos++;
				despertarProcesador();
			}
		}
		return 0;
	}
	catch(const std::exception& ex)
	{
		fallo("GS", ex);
		estado = 2;
		return 1;
	}
}

// Espera a que el procesador acabe la petición de estado (o de reinicio). Su resultado; 2 si el procesador
// se ha parado y 3 si no llega a tiempo
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_esperar_estado(double maxMs)
{
	// Tras cargar un estado o reiniciar, lo hecho antes no se recoge: es de antes de la carga
	recogidos = hechos.load();
	despertarProcesador();
	if(esperarAtendiendo(maxMs, []() { return resultadoEstado.load() >= 0; })) return resultadoEstado;
	return estado == 2 ? 2 : 3;
}

// Espera a que el procesador acabe el fotograma que lleve a medias (después de un ps2_fotograma que ha
// vuelto por tiempo), atendiendo mientras la GS y sus llamadas al sistema de ficheros: así, lo que esté
// escribiendo en las tarjetas de memoria termina antes de leerlas. 1 si está quieto
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_esperar_quieto(double maxMs)
{
	return esperarAtendiendo(maxMs, []() { return hechos.load() >= pedidos.load() && peticionEstado.load() == 0; }) ? 1 : 0;
}

// Reinicia la consola con el mismo disco (en el hilo del procesador, entre fotogramas). 0 si va bien
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_reiniciar()
{
	if(ps2_estado_pedir(3, "") != 0) return 1;
	return ps2_esperar_estado(30000);
}

extern "C" EMSCRIPTEN_KEEPALIVE int ps2_estado()
{
	return estado;
}

// Medidas desde la última vez: fotogramas de la consola, ms del procesador y el peor
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_fotogramas()
{
	static uint32 antes = 0;
	uint32 h = hechos.load();
	uint32 n = h - antes;
	antes = h;
	return n;
}

extern "C" EMSCRIPTEN_KEEPALIVE double ps2_ms_procesador()
{
	return usProcesador.exchange(0) / 1000.0;
}

extern "C" EMSCRIPTEN_KEEPALIVE double ps2_peor_procesador()
{
	return usPeor.exchange(0) / 1000.0;
}

#endif

extern "C" EMSCRIPTEN_KEEPALIVE void ps2_mando(uint32 mascara, int lx, int ly, int rx, int ry)
{
	botones = mascara;
	ejes = (static_cast<uint32>(ry & 0xFF) << 24) | (static_cast<uint32>(rx & 0xFF) << 16) | (static_cast<uint32>(ly & 0xFF) << 8) | static_cast<uint32>(lx & 0xFF);
}

extern "C" EMSCRIPTEN_KEEPALIVE void ps2_presion(int equis, int cuadrado)
{
	presion = static_cast<uint32>(equis & 0xFF) | (static_cast<uint32>(cuadrado & 0xFF) << 8);
}

// Copia el sonido pendiente (como mucho max valores de 16 bits) y lo quita; devuelve cuántos
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_audio_copiar(int16* destino, uint32 max)
{
	std::lock_guard bloqueo(mutexSonido);
	uint32 n = std::min<uint32>(static_cast<uint32>(sonido.size()), max);
	if(n) memcpy(destino, sonido.data(), n * sizeof(int16));
	sonido.erase(sonido.begin(), sonido.begin() + n);
	return n;
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_frecuencia()
{
	return frecuencia;
}

// Imágenes por segundo de la consola: 50 en PAL, 60 en NTSC
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_hz()
{
	CGSHandler* g = gs;
	return g ? g->GetCrtFrameRate() : 60;
}

// Desde el arranque (v0.110.0): 0, imágenes que ha enseñado el juego; 1, las que hacía de más en el mismo campo; con dos
// hilos, 2, ms de trabajo del procesador, y 3, de la GS
extern "C" EMSCRIPTEN_KEEPALIVE double ps2_pasos(int cual)
{
	if(cual == 0) return g_puchiImagenes;
	if(cual == 1) return g_puchiRepetidas;
#ifdef PUCHI_GS_EXTERNAL
	return cual == 2 ? usProcesadorTotal / 1000.0 : msGsTotal;
#else
	return 0;
#endif
}

// Imágenes que ha terminado la GS y llamadas de dibujo, desde la última vez
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_imagenes()
{
	uint32 n = imagenes;
	imagenes = 0;
	return n;
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_dibujos()
{
	uint32 n = dibujos;
	dibujos = 0;
	return n;
}

// Tamaño de la imagen de la consola: ancho en los 16 bits de arriba, alto en los de abajo
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_tamano()
{
	CGSHandler* g = gs;
	if(!g) return 0;
	return (g->GetCrtWidth() << 16) | (g->GetCrtHeight() & 0xFFFF);
}

// ms de trabajo de la GS desde la última vez
extern "C" EMSCRIPTEN_KEEPALIVE double ps2_ms_gs()
{
#ifdef PUCHI_GS_EXTERNAL
	double ms = msGsBomba;
	msGsBomba = 0;
#else
	double ms = g_puchiMsGs;
	g_puchiMsGs = 0;
#endif
	return ms;
}

// Diagnóstico (v0.58.3)
extern uint32 g_puchiCodePagesCleared;
extern std::atomic<uint32> g_puchiEeTicks, g_puchiEeIdleTicks, g_puchiIopTicks, g_puchiIopIdleTicks;

// Páginas de código traducido invalidadas porque algo escribió encima, desde el arranque
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_codigo()
{
	return g_puchiCodePagesCleared;
}

// Ciclos del EE y del IOP desde la última vez: 0 y 1, total y en espera del EE; 2 y 3, los del IOP
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_ciclos(int cual)
{
	switch(cual)
	{
	case 0: return g_puchiEeTicks.exchange(0);
	case 1: return g_puchiEeIdleTicks.exchange(0);
	case 2: return g_puchiIopTicks.exchange(0);
	default: return g_puchiIopIdleTicks.exchange(0);
	}
}

// Dónde está cada procesador ahora: 0, el EE; 1, el IOP
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_pc(int cual)
{
	if(!maquina) return 0;
	return cual == 0 ? maquina->m_ee->m_EE.m_State.nPC : maquina->m_iop->m_cpu.m_State.nPC;
}

// ms que el procesador ha pasado mandando trabajo a la GS (con dos hilos, sobre todo esperándola), desde el arranque
extern "C" EMSCRIPTEN_KEEPALIVE double ps2_ms_espera()
{
	return g_puchiMsGs;
}

// Llamadas al sistema (0x80 primeras por número, la 0x80 las propias de Play!) e interrupciones (16 líneas)
// desde la última vez, en destino (145 valores)
extern std::atomic<uint32> g_puchiSyscalls[0x81];
extern std::atomic<uint32> g_puchiInterrupts[16];
extern "C" EMSCRIPTEN_KEEPALIVE void ps2_contadores(uint32* destino)
{
	for(int i = 0; i < 0x81; i++) destino[i] = g_puchiSyscalls[i].exchange(0);
	for(int i = 0; i < 16; i++) destino[0x81 + i] = g_puchiInterrupts[i].exchange(0);
}

// Llamadas al sistema para el registro (v0.64.0): ps2_llamadas(0) las cuenta desde la vez anterior (y vacía los
// contadores), 1 da el número de la más usada (0x80, las que no están en la tabla) y 2 cuántas veces; 3, las
// que se han seguido sin volver al bucle de UpdateEe (parche en Ee_SubSystem.cpp); 4 (v0.69.0), las porciones del
// IOP dadas por pasadas en una espera que pregunta la hora (parche en PS2VM.cpp)
extern std::atomic<uint32> g_puchiSyscallsSeguidas;
extern std::atomic<uint32> g_puchiEsperasIop;
static uint32 llamadaMasUsada = 0;
static uint32 vecesMasUsada = 0;
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_llamadas(int cual)
{
	if(cual == 0)
	{
		uint32 total = 0;
		vecesMasUsada = 0;
		llamadaMasUsada = 0;
		for(uint32 i = 0; i < 0x81; i++)
		{
			uint32 v = g_puchiSyscalls[i].exchange(0);
			total += v;
			if(v > vecesMasUsada)
			{
				vecesMasUsada = v;
				llamadaMasUsada = i;
			}
		}
		return total;
	}
	if(cual == 1) return llamadaMasUsada;
	if(cual == 2) return vecesMasUsada;
	if(cual == 3) return g_puchiSyscallsSeguidas.exchange(0);
	if(cual == 4) return g_puchiEsperasIop.exchange(0);
	return 0;
}

// Carpeta de las tarjetas de memoria de Play! (v0.59.1): la de siempre (en la v0.59.0 se cambió a /tarjeta y
// Kingdom Hearts se quedó en negro al empezar la partida, como antes de la v0.58.3; por si acaso, la de Play!).
// La app guarda sus carpetas mc0 y mc1 como la partida del juego
static std::string carpetaTarjetas;
extern "C" EMSCRIPTEN_KEEPALIVE const char* ps2_carpeta_tarjetas()
{
	carpetaTarjetas = CAppConfig::GetInstance().GetPreferencePath(PREF_PS2_MC0_DIRECTORY).parent_path().string();
	return carpetaTarjetas.c_str();
}

// KB leídos del disco desde la última vez (v0.59.1)
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_disco_kb()
{
	return static_cast<uint32>(bytesDisco.exchange(0) / 1024);
}

// Imágenes que la GS ha dibujado en el lienzo desde la última vez (v0.59.0): la app solo se lleva la
// imagen del lienzo cuando hay una nueva
extern std::atomic<uint32> g_puchiPresented;
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_presentadas()
{
	return g_puchiPresented.exchange(0);
}

// Bloques de código del juego traducidos y microsegundos que han costado, desde el arranque (v0.60.0, los
// cuenta el parche en MemoryFunction.cpp en el hilo que traduce)
extern std::atomic<uint32> g_puchiBloques;
extern std::atomic<uint32> g_puchiUsBloques;
// Bloques de código que ha ejecutado el EE desde el arranque (v0.61.0, los cuenta el parche en
// GenericMipsExecutor.h): con los ciclos, cuánto hace cada salto de bloque a bloque
std::atomic<uint32> g_puchiEjecutados{0};
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_ejecutados()
{
	return g_puchiEjecutados.load();
}

// El bloque que más se repite (v0.63.0): uno de cada 256 bloques que ejecuta el EE deja su dirección en una tabla
// pequeña (PuchiMuestrearBloque, desde GenericMipsExecutor.h en el hilo del EE). ps2_caliente(0) busca el más
// visto y da su dirección; 1, su parte de las muestras en milésimas; de 2 a 9, las 8 primeras instrucciones del
// bloque (para ver si es una espera); 10 vacía la tabla. Para el registro: con muchos bloques cortos, suele ser
// un bucle de espera que Play! no reconoce
// Desde la v0.65.0, lo mismo para el IOP (PuchiMuestrearBloqueIop, ps2_caliente_iop), con su memoria
struct Muestras
{
	std::atomic<uint32> dir[128];
	std::atomic<uint32> veces[128];
	uint32 caliente = 0;
	uint32 milesimas = 0;

	void Anotar(uint32 d)
	{
		uint32 h = (d >> 2) * 2654435761u >> 25;
		for(uint32 i = 0; i < 4; i++)
		{
			uint32 k = (h + i) & 127;
			uint32 actual = dir[k].load(std::memory_order_relaxed);
			if(actual == d || veces[k].load(std::memory_order_relaxed) == 0)
			{
				dir[k].store(d, std::memory_order_relaxed);
				veces[k].store(veces[k].load(std::memory_order_relaxed) + 1, std::memory_order_relaxed);
				return;
			}
		}
	}

	uint32 Leer(int cual, const uint8* ram, uint32 tamano, uint32 mascara)
	{
		if(cual == 0)
		{
			uint32 total = 0, mejor = 0;
			caliente = 0;
			for(uint32 k = 0; k < 128; k++)
			{
				uint32 v = veces[k].load(std::memory_order_relaxed);
				total += v;
				if(v > mejor)
				{
					mejor = v;
					caliente = dir[k].load(std::memory_order_relaxed);
				}
			}
			milesimas = total ? (mejor * 1000 / total) : 0;
			return caliente;
		}
		if(cual == 1) return milesimas;
		if(cual >= 2 && cual <= 9)
		{
			uint32 d = (caliente & mascara) + (cual - 2) * 4;
			if(!ram || !caliente || d + 4 > tamano) return 0;
			uint32 palabra = 0;
			memcpy(&palabra, ram + d, 4);
			return palabra;
		}
		if(cual == 10)
		{
			for(uint32 k = 0; k < 128; k++)
			{
				veces[k].store(0, std::memory_order_relaxed);
				dir[k].store(0, std::memory_order_relaxed);
			}
		}
		return 0;
	}
};
static Muestras muestrasEe;
static Muestras muestrasIop;

void PuchiMuestrearBloque(uint32 dir)
{
	//Uno de cada 8 (v0.204.0): es solo para el registro
	static uint32 vez = 0;
	if(++vez & 7) return;
	muestrasEe.Anotar(dir);
}

void PuchiMuestrearBloqueIop(uint32 dir)
{
	static uint32 vez = 0;
	if(++vez & 7) return;
	muestrasIop.Anotar(dir);
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_caliente(int cual)
{
	return muestrasEe.Leer(cual, maquina ? maquina->m_ee->m_ram : nullptr, PS2::EE_RAM_SIZE, 0x01FFFFFC);
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_caliente_iop(int cual)
{
	return muestrasIop.Leer(cual, maquina ? maquina->m_iop->m_ram : nullptr, PS2::IOP_RAM_SIZE, 0x00FFFFFC);
}

// VU1 e IOP para el registro (v0.65.0), en total desde que arranca (la página resta): 0, bloques de la VU1; 1,
// bloques del IOP; 2, ciclos de la VU1; 3, microprogramas de la VU1; 4, microsegundos en XGKICK (el envío de la
// VU1 a la GS); 5, bloques de la VU1 traducidos de cero; 6, 1 si la VU1 va sin banderas (ningún microprograma
// las lee)
extern std::atomic<uint32> g_puchiBloquesVu1;
extern std::atomic<uint32> g_puchiBloquesIop;
extern std::atomic<uint32> g_puchiProgramasVu1;
extern std::atomic<uint32> g_puchiCiclosVu1;
extern std::atomic<uint32> g_puchiTraducidosVu1;
extern double g_puchiMsXgKick;
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_vu1_iop(int cual)
{
	switch(cual)
	{
	case 0: return g_puchiBloquesVu1.load(std::memory_order_relaxed);
	case 1: return g_puchiBloquesIop.load(std::memory_order_relaxed);
	case 2: return g_puchiCiclosVu1.load(std::memory_order_relaxed);
	case 3: return g_puchiProgramasVu1.load(std::memory_order_relaxed);
	case 4:
	{
		// (v0.138.0) Una medida sola puede salir negativa (PuchiReloj.h), y la app resta la cuenta de la vez anterior: si
		// bajara, saldría un número enorme
		static double mayor = 0;
		mayor = std::max(mayor, g_puchiMsXgKick);
		return static_cast<uint32>(static_cast<uint64>(mayor * 1000.0));
	}
	case 5: return g_puchiTraducidosVu1.load(std::memory_order_relaxed);
	case 6: return (maquina && maquina->m_ee->m_VU1.m_puchiSinBanderas) ? 1 : 0;
	default: return 0;
	}
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_bloques()
{
	return g_puchiBloques.load();
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_us_bloques()
{
	return g_puchiUsBloques.load();
}

// Capturar fotograma (v0.61.0): Play! guarda en un volcado la memoria y los registros de la GS al empezar un
// fotograma y todo lo que recibe hasta el siguiente, y lo escribe en /volcado.zip. ps2_capturar lo pide;
// ps2_captura_lista dice 0 mientras se hace, 1 si está escrito y 2 si ha fallado
static std::atomic<int> volcadoListo{0};
// Desde la v0.66.0 graba también los microprogramas de la VU1 mientras dura (CVpu::ExecuteMicroProgram), en la
// entrada «puchi_vu1» del volcado, para medirlos aquí con el arnés
extern std::atomic<bool> g_puchiGrabarVu1;
extern std::mutex g_puchiGrabacionMutex;
extern std::vector<uint8> g_puchiGrabacionVu1;
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_capturar()
{
	CGSHandler* g = maquina ? maquina->m_ee->m_gs : nullptr;
	if(!g) return 1;
	volcadoListo = 0;
	{
		std::lock_guard<std::mutex> cerrojo(g_puchiGrabacionMutex);
		g_puchiGrabacionVu1.clear();
		g_puchiGrabacionVu1.shrink_to_fit();
	}
	g_puchiGrabarVu1 = true;
	g->TriggerFrameDump([](const CFrameDump& volcado) {
		g_puchiGrabarVu1 = false;
		try
		{
			auto& extra = const_cast<CFrameDump&>(volcado);
			{
				std::lock_guard<std::mutex> cerrojo(g_puchiGrabacionMutex);
				extra.m_puchiExtra.emplace_back("puchi_vu1", std::move(g_puchiGrabacionVu1));
				g_puchiGrabacionVu1 = std::vector<uint8>();
			}
			// Desde la v0.66.0, también la memoria del EE (el código del juego, para ver qué hace el que más se
			// repite) y las muestras de bloques del EE y del IOP (dirección y veces, 128 de cada)
			if(maquina)
			{
				extra.m_puchiRamEe = maquina->m_ee->m_ram;
				extra.m_puchiRamEeTamano = PS2::EE_RAM_SIZE;
			}
			std::vector<uint8> muestras;
			for(auto* m : {&muestrasEe, &muestrasIop})
			{
				for(uint32 k = 0; k < 128; k++)
				{
					uint32 par[2] = {m->dir[k].load(std::memory_order_relaxed), m->veces[k].load(std::memory_order_relaxed)};
					muestras.insert(muestras.end(), reinterpret_cast<uint8*>(par), reinterpret_cast<uint8*>(par) + 8);
				}
			}
			extra.m_puchiExtra.emplace_back("puchi_muestras", std::move(muestras));
			// Desde la v0.67.0, el estado del EE y del IOP (registros, PC) y la memoria del IOP, para ver en qué está
			// un juego colgado (el volcado se cierra aunque no dibuje)
			if(maquina)
			{
				auto copia = [](const void* p, size_t n) {
					auto b = reinterpret_cast<const uint8*>(p);
					return std::vector<uint8>(b, b + n);
				};
				extra.m_puchiExtra.emplace_back("puchi_ee_estado", copia(&maquina->m_ee->m_EE.m_State, sizeof(MIPSSTATE)));
				extra.m_puchiExtra.emplace_back("puchi_iop_estado", copia(&maquina->m_iop->m_cpu.m_State, sizeof(MIPSSTATE)));
				extra.m_puchiExtra.emplace_back("puchi_iop_ram", copia(maquina->m_iop->m_ram, PS2::IOP_RAM_SIZE));
			}
			auto salida = Framework::CreateOutputStdStream(fs::path("/volcado.zip").native());
			volcado.Write(salida);
			volcadoListo = 1;
		}
		catch(const std::exception& ex)
		{
			ultimoError = std::string("volcado: ") + ex.what();
			volcadoListo = 2;
		}
	});
	return 0;
}

extern "C" EMSCRIPTEN_KEEPALIVE int ps2_captura_lista()
{
	int r = volcadoListo.load();
	if(r != 0) volcadoListo = 0;
	return r;
}

#ifndef PUCHI_GS_EXTERNAL
// Reproductor de volcados (v0.61.0): herramienta de desarrollo, la app no lo usa. Reproduce el volcado de
// `ruta` en una GS propia (sobre el mismo contexto de WebGL, sin consola) hasta la orden `hasta` (todas si
// es negativo) y escribe en `salida` cada escritura de registro (R orden registro valor), cada subida de
// imagen (I orden bytes) y cada dibujo (K orden contexto primitiva vértices). Después copia lo dibujado a
// la memoria de la GS, que se lee con ps2_leer_zona
static CGSHandler* gsReproductor = nullptr;
// Traza de lo que decide la GS al reproducir (v0.62.1, parche en GSH_OpenGL): en /traza.txt
extern FILE* g_puchiTraza;

static int gsVueltas = 1;
extern "C" EMSCRIPTEN_KEEPALIVE void ps2_reproducir_vueltas(int vueltas)
{
	gsVueltas = vueltas;
}

// Un volcado que se dibuja antes, sin quitar después sus imágenes (v0.170.0): lo que queda de una carrera cuando el juego
// pasa al menú. La memoria del segundo entra como una subida del procesador, igual que en el juego
static std::string gsAntes;
extern "C" EMSCRIPTEN_KEEPALIVE void ps2_reproducir_antes(const char* ruta)
{
	gsAntes = ruta;
}

static void ReproducirAntes(CGSHandler* g, CFrameDump& volcado)
{
	auto vaciar = [g]() {
		g->ProcessWriteBuffer(nullptr);
		g->SubmitWriteBuffer();
		g->FlushWriteBuffer();
	};
	CFrameDump antes;
	{
		auto entrada = Framework::CreateInputStdStream(fs::path(gsAntes).native());
		antes.Read(entrada);
	}
	g->InitFromFrameDump(&antes);
	for(int vuelta = 0; vuelta < 3; vuelta++)
	{
		for(const auto& paquete : antes.GetPackets())
		{
			if(paquete.registerWrites.empty())
			{
				vaciar();
				g->FeedImageData(paquete.imageData.data(), paquete.imageData.size());
				continue;
			}
			for(const auto& escritura : paquete.registerWrites) g->WriteRegister(escritura);
			vaciar();
		}
		PuchiTexturas::g_imagen++;
		g->Finish(true);
	}
	// 1024 x 1024 puntos de 32 bits: los 4 MB
	std::vector<uint32> puntos(1024 * 1024);
	CGsPixelFormats::CPixelIndexorPSMCT32 indice(volcado.GetInitialGsRam(), 0, 16);
	for(uint32 y = 0; y < 1024; y++)
		for(uint32 x = 0; x < 1024; x++) puntos[(y * 1024) + x] = indice.GetPixel(x, y);
	g->WriteRegister({GS_REG_BITBLTBUF, static_cast<uint64>(16) << 48});
	g->WriteRegister({GS_REG_TRXPOS, 0});
	g->WriteRegister({GS_REG_TRXREG, 1024 | (static_cast<uint64>(1024) << 32)});
	g->WriteRegister({GS_REG_TRXDIR, 0});
	vaciar();
	g->FeedImageData(puntos.data(), puntos.size() * 4);
	vaciar();
	g->Finish(true);
	memcpy(g->GetRegisters(), volcado.GetInitialGsRegisters(), CGSHandler::REGISTER_MAX * sizeof(uint64));
	g->SetSMODE2(volcado.GetInitialSMODE2());
}

extern "C" EMSCRIPTEN_KEEPALIVE int ps2_reproducir(const char* ruta, int hasta, const char* salida)
{
	try
	{
		if(!gsReproductor)
		{
			gsReproductor = CGSH_OpenGLJs::GetFactoryFunction(contexto)();
			gsReproductor->Initialize();
		}
		auto* g = gsReproductor;
		CFrameDump volcado;
		{
			auto entrada = Framework::CreateInputStdStream(fs::path(ruta).native());
			volcado.Read(entrada);
		}
		volcado.IdentifyDrawingKicks();
		const auto& dibujos = volcado.GetDrawingKicks();
		g->Reset();
		if(gsAntes.empty())
		{
			g->InitFromFrameDump(&volcado);
		}
		else
			ReproducirAntes(g, volcado);
		FILE* f = fopen(salida, "w");
		g_puchiTraza = fopen("/traza.txt", "w");
		int orden = 0;
		bool parar = false;
		auto vaciar = [g]() {
			g->ProcessWriteBuffer(nullptr);
			g->SubmitWriteBuffer();
			g->FlushWriteBuffer();
		};
		// Las primeras vueltas, sin apuntar nada: lo que el juego arrastra de una imagen a otra se asienta (v0.131.0)
		for(int vuelta = 1; vuelta < gsVueltas; vuelta++)
		{
			for(const auto& paquete : volcado.GetPackets())
			{
				if(paquete.registerWrites.empty())
				{
					vaciar();
					g->FeedImageData(paquete.imageData.data(), paquete.imageData.size());
					continue;
				}
				for(const auto& escritura : paquete.registerWrites) g->WriteRegister(escritura);
				g->ProcessWriteBuffer(nullptr); //como en el juego: los paquetes cortos se mandan juntos (v0.215.0)
			}
			vaciar();
			PuchiTexturas::g_imagen++; //como si se hubiera enseñado: lo que se repite se pinta (v0.135.0)
			g->Finish(true);
			fprintf(g_puchiTraza, "vuelta %d\n", vuelta + 1);
		}
		for(const auto& paquete : volcado.GetPackets())
		{
			if(parar) break;
			if(g_puchiTraza) fprintf(g_puchiTraza, "paquete desde %d\n", orden);
			if(paquete.registerWrites.empty())
			{
				vaciar();
				g->FeedImageData(paquete.imageData.data(), paquete.imageData.size());
				if(f) fprintf(f, "I %d %u\n", orden, static_cast<unsigned>(paquete.imageData.size()));
				continue;
			}
			for(const auto& escritura : paquete.registerWrites)
			{
				if(hasta >= 0 && orden > hasta)
				{
					parar = true;
					break;
				}
				g->WriteRegister(escritura);
				if(f) fprintf(f, "R %d %02X %016llX\n", orden, escritura.first, static_cast<unsigned long long>(escritura.second));
				auto d = dibujos.find(orden);
				if(f && d != dibujos.end())
				{
					const auto& k = d->second;
					fprintf(f, "K %d %u %u %d,%d %d,%d %d,%d\n", orden, k.context, k.primType, k.vertex[0].x, k.vertex[0].y,
					        k.vertex[1].x, k.vertex[1].y, k.vertex[2].x, k.vertex[2].y);
				}
				orden++;
			}
			vaciar();
		}
		vaciar();
		g->Finish(true);
		g->PuchiSincronizarMemoria();
		if(f) fclose(f);
		if(g_puchiTraza) fclose(g_puchiTraza);
		g_puchiTraza = nullptr;
		return 0;
	}
	catch(const std::exception& ex)
	{
		ultimoError = std::string("reproductor: ") + ex.what();
		return 1;
	}
}

// Repite un volcado «veces» veces sin rastro y da los ms de cada vez que le cuesta al procesador (scripts y banco)
extern "C" EMSCRIPTEN_KEEPALIVE double ps2_medir_volcado(const char* ruta, int veces)
{
	auto* g = gsReproductor;
	if(!g) return -1;
	CFrameDump volcado;
	{
		auto entrada = Framework::CreateInputStdStream(fs::path(ruta).native());
		volcado.Read(entrada);
	}
	auto vaciar = [g]() {
		g->ProcessWriteBuffer(nullptr);
		g->SubmitWriteBuffer();
		g->FlushWriteBuffer();
	};
	double inicio = emscripten_get_now();
	for(int i = 0; i < veces; i++)
	{
		for(const auto& paquete : volcado.GetPackets())
		{
			if(paquete.registerWrites.empty())
			{
				vaciar();
				g->FeedImageData(paquete.imageData.data(), paquete.imageData.size());
				continue;
			}
			for(const auto& escritura : paquete.registerWrites) g->WriteRegister(escritura);
			vaciar();
		}
		g->Finish(true);
	}
	return (emscripten_get_now() - inicio) / veces;
}

// Una zona de la memoria de la GS del reproductor como imagen de 32 bits por punto (RGBA), en orden: base
// en bytes, ancho del búfer en bloques de 64 y formato (32 o 24 bits, 16 o profundidad de 24 o 32); con 0x100 más, con su
// alfa y no opaca
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_leer_zona(uint32 base, uint32 fbw, uint32 psm, uint32 ancho, uint32 alto, uint32* destino)
{
	if(!gsReproductor) return 1;
	auto* ram = gsReproductor->GetRam();
	const bool conAlfa = (psm & 0x100) != 0;
	psm &= 0xFF;
	auto leer = [&](auto idx, bool en16) {
		for(uint32 y = 0; y < alto; y++)
			for(uint32 x = 0; x < ancho; x++)
			{
				uint32 p = idx.GetPixel(x, y);
				if(en16) p = ((p & 0x1F) << 3) | (((p >> 5) & 0x1F) << 11) | (((p >> 10) & 0x1F) << 19) | ((p & 0x8000) ? 0x80000000 : 0);
				destino[x + y * ancho] = conAlfa ? p : (p | 0xFF000000);
			}
		return 0;
	};
	switch(psm)
	{
	case CGSHandler::PSMCT16:
		return leer(CGsPixelFormats::CPixelIndexorPSMCT16(ram, base, fbw), true);
	case CGSHandler::PSMCT16S:
		return leer(CGsPixelFormats::CPixelIndexorPSMCT16S(ram, base, fbw), true);
	case CGSHandler::PSMZ32:
	case CGSHandler::PSMZ24:
		return leer(CGsPixelFormats::CPixelIndexorPSMZ32(ram, base, fbw), false);
	default:
		return leer(CGsPixelFormats::CPixelIndexorPSMCT32(ram, base, fbw), false);
	}
}

// Una textura de 8 bits por punto (PSMT8) con su paleta de 32 bits (CSM1), como la lee la consola: base y cbp
// en bytes, tbw en bloques de 64 puntos. Con sinPaleta, el índice en gris
extern "C" EMSCRIPTEN_KEEPALIVE int ps2_leer_textura8(uint32 base, uint32 tbw, uint32 cbp, uint32 ancho, uint32 alto, int sinPaleta, uint32* destino)
{
	if(!gsReproductor) return 1;
	auto* ram = gsReproductor->GetRam();
	uint32 paleta[256];
	CGsPixelFormats::CPixelIndexorPSMCT32 clut(ram, cbp, 1);
	for(uint32 j = 0; j < 16; j++)
		for(uint32 i = 0; i < 16; i++)
		{
			uint8 indice = i + (j * 16);
			indice = (indice & ~0x18) | ((indice & 0x08) << 1) | ((indice & 0x10) >> 1);
			paleta[indice] = clut.GetPixel(i, j);
		}
	CGsPixelFormats::CPixelIndexorPSMT8 idx(ram, base, tbw);
	for(uint32 y = 0; y < alto; y++)
		for(uint32 x = 0; x < ancho; x++)
		{
			uint8 i = idx.GetPixel(x, y);
			destino[x + y * ancho] = sinPaleta ? (i | (i << 8) | (i << 16) | 0xFF000000) : (paleta[i] | 0xFF000000);
		}
	return 0;
}
#endif

// Lo dibujado usado como textura (v0.60.0), desde el arranque: 0, texturas que caían en páginas dibujadas
// por la tarjeta gráfica; 1, copias de esas páginas a la memoria de la GS; 2, microsegundos de esas copias
extern std::atomic<uint32> g_puchiTexDibujadas;
extern std::atomic<uint32> g_puchiLecturas;
extern std::atomic<uint32> g_puchiUsLecturas;
// v0.60.1, para saber qué hace el juego: 3, de esas texturas, las del mismo formato que lo dibujado; 4, las de
// otro; 5, la última vista (formato de la textura y del framebuffer y sus anchos, un byte cada uno)
extern std::atomic<uint32> g_puchiDibMismo;
extern std::atomic<uint32> g_puchiDibOtro;
extern std::atomic<uint32> g_puchiDibEjemplo;
// v0.64.0: 6, lecturas de la memoria de la GS por el procesador (antes de cada una, lo dibujado pasa a ella)
extern std::atomic<uint32> g_puchiDescargas;
// v0.68.0: 7, profundidad subida por el procesador cargada en el búfer de profundidad de la tarjeta gráfica
extern std::atomic<uint32> g_puchiProfundidadesCargadas;
extern std::atomic<uint32> g_puchiProfundidadesLeidas;
// v0.68.0: 8, dibujos con prueba de alfa de destino hechos con una copia de la imagen
extern std::atomic<uint32> g_puchiAlfaDestinoCopias;
// v0.76.0: 9, presentaciones desde otro framebuffer más arriba en la memoria; 10, dibujos que leen su propio
// framebuffer con una copia; 11 a 15, lo último enseñado (FBP, ancho, formato, alto y filas desplazadas)
extern std::atomic<uint32> g_puchiPresentDesplazadas;
extern std::atomic<uint32> g_puchiCopiasPropias;
extern std::atomic<uint32> g_puchiPantalla[6];
// v0.76.0: 16, borrados de la profundidad dibujando un color en ella que Play! no hacía. v0.77.0: 17, DBY de la pantalla. v0.78.0: 18, profundidad dibujada copiada a la memoria
extern std::atomic<uint32> g_puchiProfundidadBorrada;
extern std::atomic<uint32> g_puchiVentanasCopiadas;
extern std::atomic<uint32> g_puchiVentanasUsadas;
extern std::atomic<uint32> g_puchiBarajas;
extern std::atomic<uint32> g_puchiAlfaCambios;
extern std::atomic<uint32> g_puchiPuntosEscritos;
extern std::atomic<uint32> g_puchiPaletasLeidas;
extern std::atomic<uint32> g_puchiEntrelazados;
extern std::atomic<uint32> g_puchiRellenados;
extern std::atomic<uint32> g_puchiRellenadosZ;
extern std::atomic<uint32> g_puchiColumnasPasadas;
extern std::atomic<uint32> g_puchiCurvasHechas;
extern std::atomic<uint32> g_puchiPasosHechos;
extern std::atomic<uint32> g_puchiMedias, g_puchiConNiveles;
extern std::atomic<uint32> g_puchiPintadas, g_puchiFieles;
extern std::atomic<uint32> g_puchiPintadasPuestas;
extern std::atomic<uint32> g_puchiCrecidas;
extern std::atomic<uint32> g_puchiRepasos;
// Envíos del procesador a la GS (0), los que esperan respuesta (1) y veces que se ha dormido el hilo del dibujo (2; v0.137.0)
extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_avisos(int cual)
{
#ifdef PUCHI_GS_EXTERNAL
	if(cual == 2) return gs ? static_cast<CGSHandler*>(gs)->PuchiDormidas() : 0;
#endif
	return cual < 2 ? g_puchiAvisosGs[cual] : 0;
}

extern "C" EMSCRIPTEN_KEEPALIVE uint32 ps2_dibujado(int cual)
{
	switch(cual)
	{
	case 9: return g_puchiPresentDesplazadas.load();
	case 10: return g_puchiCopiasPropias.load();
	case 16: return g_puchiProfundidadBorrada.load();
	case 11: case 12: case 13: case 14: case 15: return g_puchiPantalla[cual - 11].load();
	case 17: return g_puchiPantalla[5].load();
	case 18: return g_puchiProfundidadesLeidas.load();
	// Dibujo en lotes (v0.98.0): vaciados, dibujos pedidos, los unidos al anterior, subidas y órdenes a WebGL
	case 19: return PuchiGl::g_cuenta.lotes;
	case 20: return PuchiGl::g_cuenta.dibujos;
	case 21: return PuchiGl::g_cuenta.fundidos;
	case 22: return PuchiGl::g_cuenta.subidas;
	case 23: return PuchiGl::g_cuenta.ordenes;
	// Texturas por su contenido (v0.114.0): las que seguían igual, las ya vistas, las subidas, cuántas hay y sus KB
	case 24: return PuchiTexturas::g_cuenta.iguales;
	case 25: return PuchiTexturas::g_cuenta.vistas;
	case 26: return PuchiTexturas::g_cuenta.subidas;
	case 27: return PuchiTexturas::g_cuenta.cuantas;
	case 28: return PuchiTexturas::g_cuenta.bytes / 1024;
	// Trozos de lo dibujado usados como textura (v0.119.0): copias hechas y veces usados
	case 29: return g_puchiVentanasCopiadas.load();
	case 30: return g_puchiVentanasUsadas.load();
	// Imágenes y profundidades que han tenido que crecer (v0.121.0)
	case 31: return g_puchiCrecidas.load();
	// Dibujos con prueba de alfa de destino hechos sin copiar la imagen (v0.121.0)
	case 32: return g_puchiRepasos.load();
	// Lo que mide la imagen terminada, antes de los filtros (v0.126.0)
	//En puntos de la consola, aunque se dibuje a más resolución
	case 33: return (g_puchiMedidaImagen[0] * 4 + (g_puchiEscalaImagen / 2)) / std::max(g_puchiEscalaImagen, 1u);
	case 34: return (g_puchiMedidaImagen[1] * 4 + (g_puchiEscalaImagen / 2)) / std::max(g_puchiEscalaImagen, 1u);
	case 35: return g_puchiEscalaImagen;
	// Bytes pasados de una imagen a otra, y cambios en cómo guardan el alfa (v0.131.0)
	case 36: return g_puchiBarajas.load();
	case 37: return g_puchiAlfaCambios.load();
	case 38: return g_puchiPuntosEscritos.load();
	case 39: return g_puchiPaletasLeidas.load();
	case 40: return g_puchiEntrelazados.load();
	case 41: return g_puchiRellenados.load();
	case 42: return g_puchiCurvasHechas.load();
	case 43: return g_puchiPasosHechos.load();
	// Texturas pintadas con su paleta, y las veces que se ha puesto una (v0.135.0)
	case 44: return g_puchiPintadas.load();
	case 45: return g_puchiPintadasPuestas.load();
	case 46: return PuchiGl::g_cuenta.capas;
	// Pasadas de dibujo (v0.138.0): cada una guarda la imagen y la profundidad y las vuelve a leer
	case 47: return PuchiGl::g_cuenta.pasadas;
	// Páginas de profundidad borradas a medias y columnas pasadas de una imagen a otra (v0.138.0)
	case 60: return g_puchiRellenadosZ.load();
	case 61: return g_puchiColumnasPasadas.load();
	// Texturas puestas con sus niveles de detalle e imágenes entrelazadas en su sitio (v0.145.0)
	case 62: return g_puchiConNiveles.load();
	case 63: return g_puchiMedias.load();
	// Páginas dibujadas en las que lo que se pide ya está en la memoria: no se leen de la tarjeta gráfica (v0.146.0)
	case 64: return g_puchiLecturasSobran.load();
	//Dibujos unidos a uno que no era el anterior (v0.147.0)
	case 65: return PuchiGl::g_cuenta.montones;
	//Tramos de triángulos que suman o restan uno al alfa de su imagen: las sombras de Jak and Daxter (v0.150.0)
	case 66: return g_puchiCuentas.load();
	case 67: return PuchiGl::g_cuenta.tiras;
	//Tandas de registros seguidas que no vuelven a leer la paleta, y paletas reconocidas por su sitio (v0.152.0)
	case 68: return g_puchiTandasJuntas;
	case 69: return g_puchiPaletasSitio;
	case 70: return g_puchiQuizaSaltos;
	case 71: return g_puchiSinBuscar;
	case 72: return g_puchiFieles.load();
	case 73: return g_puchiVerticesSaltados;
	case 74: return g_puchiNivelesDibujados;
	//Dibujos con la prueba de alfa de destino sacada de la textura del anterior (v0.170.0)
	case 75: return g_puchiParejas.load();
	case 76: return g_puchiSubidasDirectas.load();
	//Dibujos con la zona de una hoja de letras (v0.173.0)
	case 77: return g_puchiZonasPuestas.load();
	case 8: return g_puchiAlfaDestinoCopias.load();
	case 7: return g_puchiProfundidadesCargadas.load();
	case 6: return g_puchiDescargas.load();
	case 0: return g_puchiTexDibujadas.load();
	case 1: return g_puchiLecturas.load();
	case 2: return g_puchiUsLecturas.load();
	case 3: return g_puchiDibMismo.load();
	case 4: return g_puchiDibOtro.load();
	default: return g_puchiDibEjemplo.load();
	}
}

// ms de microprogramas de la VU1 (la unidad vectorial que prepara la geometría), desde el arranque
extern double g_puchiMsVu1;
extern "C" EMSCRIPTEN_KEEPALIVE double ps2_ms_vu1()
{
	return g_puchiMsVu1;
}

// El programa del disco, como «SCES_517.19;1» (v0.131.0)
extern "C" EMSCRIPTEN_KEEPALIVE const char* ps2_ejecutable()
{
	return maquina ? maquina->m_ee->m_os->GetExecutableName() : "";
}

extern "C" EMSCRIPTEN_KEEPALIVE const char* ps2_error()
{
	return ultimoError.c_str();
}
