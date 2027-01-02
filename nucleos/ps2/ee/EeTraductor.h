/* PuchiEmulator: bloques y regiones del traductor propio del EE. */
#pragma once

#include <memory>
#include <vector>
#include "EeComun.h"
#include "EePuente.h"

namespace PuchiEe
{
	struct Ins
	{
		u16 id;
		u8 hueco;	//1 en el hueco de un salto
		u8 visto;	//a qué memoria ha accedido (VISTO_*), para que la región mire primero esa
		u32 op;
	};

	enum : u8 { VISTO_RAM = 1, VISTO_SPR = 2, VISTO_OTRA = 4, VISTO_PEGADA = 8 };	//la última, RAM con código a menos de 64 KB

	enum Tipo : u8
	{
		T_NORMAL,
		T_PLAY,		//lo hace Play! con su traducción
		T_ESPERA,	//bucle de espera: el procesador queda inactivo al acabarlo
		T_EXACTO,	//con ADD.S y SUB.S exactas (GameConfig.xml): uno normal con otras instrucciones (PreparaBloque)
	};

	struct Region;

	//Un bloque como los de Play!: hasta un salto con su hueco, SYSCALL, ERET o VCALLMS
	struct Bloque
	{
		u32 ini = 0;		//dirección de código (DirCodigo): la física en la RAM
		u32 virt = 0;		//la del programa
		u32 n = 0;		//instrucciones
		u32 finEspera = 0;	//una espera de dos bloques: hasta dónde llega el segundo
		Tipo tipo = T_NORMAL;
		bool enCola = false;
		bool guardada = false;	//en la reserva puede haber una región que empieza aquí
		bool rehacer = false;	//su región sale mucho en un acceso: se traduce otra vez, sabiéndolo
		bool sabido = false;	//ya se conocía de otra vez (Aprendido)
		s16 salto = -1;		//posición del salto, si acaba en uno con hueco
		u32 usos = 0;
		u8 calor = 0;		//lo que se usó otras veces, en potencias de dos
		u32 casilla = 0;	//función de su región en la tabla de funciones, si es entrada de una
		Region* region = nullptr;
		u32 dentro = 0;		//en cuántas regiones vivas está, sin ser la entrada
		std::unique_ptr<Ins[]> ins;
		//Destinos vistos en un salto por registro (tablas de casos), para la región
		std::vector<u32> destinos;
		u32 saltos = 0;		//veces que su región ha salido por un salto a un caso que no conocía (v0.138.0)
		u8 rehechas = 0;	//y las que se ha traducido otra vez por eso
		u8 repasos = 0;		//y por los accesos
		u32 fallos = 0;		//accesos que no iban a donde se esperaba, desde que se tradujo
		u16 tope = 0;		//instrucciones que caben en su región, si con las de siempre pasaba de maxBytes

		u32 Fin() const { return ini + n * 4; }
		//Hasta dónde depende de lo que hay en la memoria
		u32 Alcance() const { return finEspera ? finEspera : Fin(); }
	};

	struct Region
	{
		u32 entrada = 0;	//dirección física
		u32 virt = 0;
		u32 casilla = 0;
		bool viva = true;
		u32 instrucciones = 0;
		std::vector<std::pair<u32, u32>> tramos;	//código que cubre, [ini, fin) físicas
		std::vector<u32> propios;	//bloques suyos: los de tramos, sin los de las funciones en línea
		std::vector<u32> bloques;	//todos, por la dirección del programa
		u64 suma = 0;		//de lo que hay en la memoria en sus tramos, para volver a darla por buena (v0.133.0)
		u32 id = 0;		//dónde guarda JavaScript su función mientras exista, esté puesta o no
		u32 bytes = 0;		//lo que ocupa su código, más o menos
		u32 sitio = 0;		//en la lista de las vivas
		u32 cuando = 0;		//al quitarla
		bool banderas = false;	//calcula las banderas de la unidad vectorial
		bool casosNuevos = false;	//desde que se tradujo se ha visto algún caso más de una de sus tablas
		u32* puesta = nullptr;	//1 mientras su función valga: lo miran las que la llaman directamente (v0.136.0)
	};

	static constexpr u32 CASOS_MAX = 128;	//destinos que se guardan de una tabla de casos, como mucho
	//Ajustes, para medir y comprobar
	struct Opciones
	{
		bool regiones = true;
		u32 exacto = 0;	//para comparar con Play!: 1, los decimales con el mismo redondeo en cada paso; 2, mira los ciclos al acabar cada bloque
		u32 umbral = 200;	//ejecuciones en el intérprete antes de traducir
		u32 dentro = 16;	//cuántas veces más para un bloque que ya está dentro de otra región
		u32 lote = 12;		//regiones por módulo: crear uno es lo que más cuesta en Safari. 1, cada una al momento
		u32 enSitio = 3;	//sin salir de la región: 1, los microprogramas de la VU0; 2, las llamadas al sistema
		u32 esperaLote = 1000;	//porciones del procesador que espera una tanda sin llenar (1.200 son un campo)
		u32 maxInstrucciones = 2000;
		u32 maxBytes = 95000;	//Safari no optimiza las funciones de más de 100.000 (v0.231.0). 0, sin tope
		u32 paciencia = 512;	//se rehace por sus accesos tras tantos fallos como bytes entre esto. 0, tras ocho de uno, como antes de la v0.231.0
		u32 enLinea = 32;	//funciones de hasta tantas instrucciones, traducidas dentro de quien las llama
		u32 enLineaTotal = 1000;	//como mucho, en cada región
		u32 enLineaHondo = 3;	//unas dentro de otras
		bool bases = true;	//una comprobación para todos los accesos con la misma base
		bool salidas = true;	//un acceso a memoria fuera de lo normal sale de la región, en lugar de llamar desde ella
		bool directas = true;	//llamadas directas entre las funciones de un mismo módulo
		u32 tanda = 128;	//regiones por módulo al adelantar las que ya se conocen
		bool copias = true;	//los bucles que copian o rellenan memoria, 16 bytes de golpe
		u32 casos = 64;		//destinos que se aprenden de cada tabla de casos. 6, como antes de la v0.138.0
		u32 olvida = 1000000;	//porciones jugadas para dejar de preparar las regiones que no se usan (Olvida). 0, nunca
		bool base = true;	//la dirección del estado, en una variable (v0.144.0)
		u32 parte = 300;	//instrucciones que se pueden repetir en una región para que no haya bucles con dos entradas. 0, como antes de la v0.138.0
		bool huecos = true;	//un microprograma de la VU0 en el hueco de un salto, sin salir de la región
		u32 sueltas = 15;	//lo que antes iba instrucción a instrucción por el intérprete (v0.159.0): 1, PMULTH, PMADDH y PMFHL; 2, LWL y LWR sin su pareja; 4, un microprograma en el hueco de un salto condicional; 8, los números al azar de la VU0
		bool porciones = true;	//al acabarse los ciclos, la consola avanza sin salir de la región
		u32 hondo = 40;	//llamadas una dentro de otra, como mucho
		bool redondeo = true;
		bool comparar = false;	//banco de pruebas
		bool banderas = false;	//calcular las banderas de la unidad vectorial desde el principio, las lea el juego o no
		bool presupuesto = true;	//traducir poco a poco, para no parar el juego
	};
	extern Opciones g_opciones;

#ifdef PUCHI_EE_COMPARA
	struct Diario { u8* p; u8 b[16]; };
	extern std::vector<Diario> g_diario;
	extern bool g_diarioActivo, g_diarioLento;
	extern u32 g_comparar;
#endif

	extern CMIPS* g_ctx;
	extern u8* g_ram;
	//Los caminos que nadie había pisado al traducir y luego sí (v0.132.0): una marca por bloque, por su dirección. Si dos
	//comparten sitio no pasa nada, solo sirve para colocar el código
	extern u8 g_pisado[0x10000];
	inline u32 SitioPisado(u32 ini) { return (ini >> 2 ^ ini >> 18) & 0xFFFF; }
	inline bool Pisado(const Bloque& b) { return b.usos || b.calor || g_pisado[SitioPisado(b.ini)]; }
	extern u32 g_saltoDe, g_saltoA, g_saltoRegion;	//el bloque que ha saltado por un registro a un caso desconocido, a dónde y su región (v0.138.0)
	extern u32 g_fallo;	//la región que ha salido en mitad de un bloque por un acceso (v0.135.0), o 0
	extern s8 g_ramLibre[0x10000];	//por trozos de 64 KB: -1, RAM sin código, tampoco en los de los lados
	extern const u8* g_bios;
	constexpr u32 TAM_RAM = 32 << 20;
	constexpr u32 TAM_MEMORIA = 64 << 20;	//lo que reserva Play! y tiene en sus tablas: los últimos 64 KB de la consola también tienen algo detrás (v0.132.0)
	//La BIOS imitada de Play! (0x1FC00000): atiende las interrupciones. Aquí va detrás de la RAM (v0.110.0)
	constexpr u32 DIR_BIOS = 0x1FC00000, TAM_BIOS = 0x4000, TAM_CODIGO = TAM_RAM + TAM_BIOS;
	//Dónde está el código de una dirección del programa, contando la BIOS; TAM_CODIGO si no es de ninguna de las dos
	inline u32 DirCodigo(u32 virt)
	{
		const u32 f = virt & 0x1FFFFFFF;
		if(f < TAM_RAM) return f;
		return f - DIR_BIOS < TAM_BIOS ? f - DIR_BIOS + TAM_RAM : TAM_CODIGO;
	}
	inline u32 Fisica(u32 dirCodigo) { return dirCodigo < TAM_RAM ? dirCodigo : dirCodigo - TAM_RAM + DIR_BIOS; }
	inline u32 Palabra(u32 dirCodigo)
	{
		u32 op;
		memcpy(&op, dirCodigo < TAM_RAM ? g_ram + dirCodigo : g_bios + (dirCodigo - TAM_RAM), 4);
		return op;
	}
	//Si hay una interrupción que el procesador atendería ahora mismo
	bool HayInterrupcion();

	//El bloque que empieza en una dirección de código, la de DirCodigo (se prepara si no estaba)
	Bloque* BuscaBloque(u32 fisica);
	Bloque* PreparaBloque(u32 virt);
	//Traduce las regiones que empiezan en esos bloques, todas en un módulo. Nulo donde no se puede; las que ya cubre otra
	//de la tanda y no tienen usos para dos, también, y el bloque sale de la cola
	std::vector<Region*> TraduceRegiones(const std::vector<Bloque*>&, u32 largo = 4000);
	//Pide a la consola que haga ahora la llamada al sistema o el microprograma que se acaba de poner (EePuente.h)
	bool EnSuSitio(bool sistema);
	s32 Porcion(s32 ciclos, u32 pc);
	s32 LlamaDentro(s32 ciclos, u32 destino, u32 vuelta, u32 hondo);
	extern u32 g_cambios;	//veces que se ha quitado una región
	//Los ciclos con los que sale una región que no puede seguir: una excepción o un cambio en el código
	constexpr s32 CORTE = 0x40000000;
	inline s32 Corta(s32 ciclos) { return ciclos > -0x20000000 ? ciclos - CORTE : ciclos; }
	//La función de una dirección en la tabla de WebAssembly (se crea si no la tenía)
	u32 CasillaDe(u32 virt);
	//Quita su función de la tabla, la vuelve a poner o la suelta del todo
	void SueltaRegion(Region&);
	void PonRegion(Region&);
	void OlvidaRegion(Region&);
	u64 SumaRegion(const Region&);
	//Safari no ha querido el último módulo: no le queda sitio para más código
	extern bool g_sinSitio;
	void PideMemoria(int ms = 150);
	//Lo mismo para los tres traductores (v0.230.0). Limpia, si toca: cada limpieza para el juego, así que no más de una cada
	//pocos segundos, y si no ha servido, cada vez más separadas. Con true, vale la pena intentarlo otra vez
	bool HazSitio();
	void SigueSinSitio();
	bool SinSitioAhora();	//esperando a la siguiente
	void ReponSitio();
	void ReiniciaTraductor();
	void SinCambios();
}
