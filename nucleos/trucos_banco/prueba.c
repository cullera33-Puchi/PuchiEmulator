/*
 * Banco del motor de trucos con programa (nucleos/trucos_prog.h), sin ninguna consola: una memoria de mentira y un «juego» que
 * la usa. Uso:
 *   clang -O1 -g -fsanitize=address,undefined -o prueba nucleos/trucos_banco/prueba.c && ./prueba [partidas al azar]
 *
 * La prueba al azar lleva dos partidas iguales a la vez, una sin trucos y otra con trucos que se ponen, se quitan, se guardan en
 * estados y se cargan. Al quitarlos todos, el código del juego tiene que quedar idéntico, y sus datos, con el valor de antes o
 * con uno que el propio juego haya puesto después; nunca con otra cosa.
 */
#include <stdio.h>
static unsigned char ram[1 << 16];
static unsigned cambios, botones;
#define TRP_CODIGO_LO 0x1800u
#define TRP_CODIGO_HI 0x2000u
#ifdef GRANDE
#define TRP_GRANDE 1
#endif
#include "../trucos_prog.h"
static uint8_t *puchi_ram(uint32_t *tam) { *tam = sizeof ram; return ram; }
static bool puchi_sitio(uint32_t dir, uint32_t tam, uint32_t *off) {
	dir &= 0x0fffffff;
	*off = dir;
	return dir < sizeof ram && tam <= sizeof ram - dir;
}
static void puchi_cambia(uint32_t off, uint32_t tam) { (void) off; cambios += tam; }
static uint32_t puchi_botones(void) { return botones; }
static uint32_t puchi_salto(uint32_t off, uint32_t instr) {
#ifdef GRANDE
	return instr >> 26 == 18 ? 0x80000000u + off + (uint32_t) ((int32_t) (instr << 6) >> 6 & ~3) : 0;
#else
	return (void) off, instr >> 27 == 1 ? (instr & 0x3ffffff) << 2 : 0;
#endif
}

static int fallos, hechas, quedan[2];
static uint32_t lee(uint32_t o) { trpRam = ram; return trpLee(o, 4); }
static void pon(uint32_t o, uint32_t v) { for (int i = 0; i < 4; i++) ram[o + i] = (uint8_t) (v >> (8 * (TRP_GRANDE ? 3 - i : i))); }
static void es(const char *que, uint32_t v, uint32_t debe) {
	hechas++;
	if (v != debe) { fallos++; printf("MAL %s: %x y tenía que ser %x\n", que, v, debe); }
}
static void fotogramas(int n) { while (n--) trpAplicar(); }
static void lista(const char *a, const char *b) {
	trpVaciar();
	if (a && !trpPoner(a)) { fallos++; printf("MAL no se entiende %s\n", a); }
	if (b && !trpPoner(b)) { fallos++; printf("MAL no se entiende %s\n", b); }
}
static void nuevo(void) {
	memset(ram, 0, sizeof ram);
	for (int i = 0; i < 0x1000; i += 4) pon(0x4000 + i, 0x27bd0000u + i);
	lista(0, 0);
	trpCambia();
	trpOlvida(false);
}

static void casos(void) {
	static uint8_t estado[sizeof ram + 400000];
	nuevo();
	pon(0x100, 57);
	lista("w4:100:64", 0);
	fotogramas(3);
	es("se escribe", lee(0x100), 0x64);
	lista(0, 0);
	fotogramas(1);
	es("se quita", lee(0x100), 57);

	/* El juego baja la vida: al quitarlo vuelve lo de antes */
	lista("w4:100:64", 0);
	fotogramas(3); pon(0x100, 80); fotogramas(1); es("se mantiene", lee(0x100), 0x64);
	lista(0, 0); trpCambia(); es("vuelve", lee(0x100), 57);

	/* Código que se carga después de poner el truco */
	nuevo();
	for (int i = 0; i < 0x40; i += 4) pon(0x4100 + i, 0);
	lista("w4:4110:3E00008;w4:4114:0", 0);
	fotogramas(50);
	for (int i = 0; i < 0x40; i += 4) pon(0x4100 + i, 0x0c040000u + i);
	fotogramas(50);
	es("código puesto", lee(0x4110), 0x3e00008);
	es("código puesto, 2", lee(0x4114), 0);
	lista(0, 0); trpCambia();
	es("código cargado después", lee(0x4110), 0x0c040010);
	es("código cargado después, 2", lee(0x4114), 0x0c040014);

	/* Otra parte del programa en el mismo sitio, con bytes que coinciden con los del truco */
	lista("w4:4110:0", 0);
	fotogramas(40);
	for (int i = 0; i < 0x40; i += 4) pon(0x4100 + i, 0x24420000u + (i << 8));
	fotogramas(3);
	lista(0, 0); trpCambia();
	es("otra parte del programa", lee(0x4110), 0x24421000);

	/* La zona se borra y el truco es un cero: no se puede devolver una instrucción vieja */
	lista("w4:4110:0", 0);
	fotogramas(40);
	for (int i = 0; i < 0x40; i += 4) pon(0x4100 + i, 0);
	fotogramas(3);
	lista(0, 0); trpCambia();
	es("zona borrada", lee(0x4110), 0);

	/* Condición que deja de cumplirse y la zona pasa a ser otra cosa */
	nuevo();
	pon(0x200, 1);
	lista("e4:200:1:0:2;w4:4110:0;w4:4114:1", 0);
	fotogramas(40);
	es("con la condición", lee(0x4114), 1);
	pon(0x200, 0);
	for (int i = 0; i < 0x40; i += 4) pon(0x4100 + i, i == 0x10 ? 0 : 0x8c000000u + i);
	fotogramas(3);
	lista(0, 0); trpCambia();
	es("sin la condición", lee(0x4110), 0);
	es("sin la condición, 2", lee(0x4114), 0x8c000014);
	/* Y si la zona sigue igual, se deshace aunque la condición ya no se cumpla (los de un botón) */
	nuevo();
	botones = 0x100;
	lista("b0:0:100:0:1;w4:4110:0", 0);
	fotogramas(40);
	botones = 0;
	fotogramas(40);
	es("botón suelto", lee(0x4110), 0);
	lista(0, 0); trpCambia();
	es("botón suelto y quitado", lee(0x4110), 0x27bd0110);

	/* Dos trucos: quitar uno no toca el otro, ni repite los de una sola vez */
	nuevo();
	pon(0x100, 5); pon(0x104, 6);
	lista("w4:100:1", "u4:104:63");
	fotogramas(3); pon(0x104, 0x40); fotogramas(3);
	es("una sola vez", lee(0x104), 0x40);
	lista("u4:104:63", 0);
	fotogramas(3);
	es("quitado el otro", lee(0x100), 5);
	es("no se repite", lee(0x104), 0x40);

	/* Los dos en el mismo sitio */
	nuevo();
	pon(0x100, 5);
	lista("w4:100:1", "w4:100:2");
	fotogramas(3);
	es("manda el segundo", lee(0x100), 2);
	lista("w4:100:1", 0);
	fotogramas(1);
	es("queda el primero", lee(0x100), 1);
	lista(0, 0); fotogramas(1);
	es("ninguno", lee(0x100), 5);

	/* Punteros: el objeto se mueve */
	nuevo();
	pon(0x300, 0x5000); pon(0x5010, 7); pon(0x6010, 8);
	lista("l0:300;w4p:10:99", 0);
	fotogramas(3);
	es("por puntero", lee(0x5010), 0x99);
	pon(0x300, 0x6000); fotogramas(2);
	pon(0x5010, 0x99); fotogramas(2); pon(0x5010, 0x55); fotogramas(1);
	lista(0, 0); fotogramas(1);
	es("puntero de ahora", lee(0x6010), 8);
	es("puntero de antes", lee(0x5010), 0x55);
	pon(0x300, 0); lista("l0:300;w4p:10:99", 0); fotogramas(2);
	es("puntero vacío", lee(0x10), 0);
	pon(0x300, 0x5000); pon(0x5004, 0x6000);
	lista("l0:300;L0:4;A0:8;w2p:8:1234;R0:1000:7000:0:1;w1:20:7", 0); fotogramas(2);
	es("dos punteros", lee(0x6010) & (TRP_GRANDE ? 0xffff0000u : 0xffffu), TRP_GRANDE ? 0x12340000u : 0x1234u);
	es("entre dos números", ram[0x20], 7);

	/* Estados: se guarda con el truco y se carga sin él, y al revés */
	nuevo();
	pon(0x100, 57);
	lista("w4:100:64;w4:4110:0", 0);
	fotogramas(3);
	const size_t t = trpTam();
	memcpy(estado, ram, sizeof ram); trpGuardar(estado + sizeof ram);
	es("lo de detrás", (uint32_t) trpBuscar(estado, sizeof ram + t), (uint32_t) t);
	lista(0, 0); trpCambia();
	es("sin truco", (uint32_t) trpTam(), 0);
	memcpy(ram, estado, sizeof ram); trpCargado(estado + sizeof ram, t);
	es("estado con truco cargado sin él", lee(0x100), 57);
	es("estado con truco cargado sin él, 2", lee(0x4110), 0x27bd0110);
	lista("w4:100:64;w4:4110:0", 0); fotogramas(2);
	memcpy(ram, estado, sizeof ram); trpCargado(estado + sizeof ram, t);
	es("cargado con él", lee(0x100), 0x64);
	lista(0, 0); trpCambia();
	es("cargado con él y quitado", lee(0x100), 57);
	es("cargado con él y quitado, 2", lee(0x4110), 0x27bd0110);
	/* Quitarlo en el menú y guardar sin que corra el juego */
	lista("w4:100:64", 0); fotogramas(2); lista(0, 0);
	es("nada que guardar", (uint32_t) trpTam(), 0);
	es("y ya está limpio", lee(0x100), 57);
	/* Un pie estropeado no se usa */
	estado[sizeof ram + 3] ^= 1;
	es("pie estropeado", (uint32_t) trpBuscar(estado, sizeof ram + t), 0);

	/* Suma y operaciones de bits */
	nuevo();
	pon(0x100, 10);
	lista("s4:100:5", 0); fotogramas(3); es("suma", lee(0x100), 25);
	lista(0, 0); trpCambia(); es("suma quitada", lee(0x100), 10);
	lista("s4:100:FFFFFFFF", 0); fotogramas(2); es("resta", lee(0x100), 8);
	lista("o1:103:80;d1:103:F0", 0); fotogramas(2); es("bits", ram[0x103], 0x80);
	lista(0, 0); trpCambia();
	es("bits quitados", lee(0x100), 10);
	lista("c0:4000:100:8", 0); fotogramas(2); es("copia", lee(0x104), 0x27bd0004); lista(0, 0); trpCambia(); es("copia quitada", lee(0x100), 10);

	/* Código nuevo: el salto y su sitio */
	nuevo();
	lista("h4:4110:3;i4:0:38600001;i4:0:60000000;i4:0:0", 0); fotogramas(2);
	es("salto al código", lee(0x4110), 0x48000000u | ((0x1800u - 0x4110u) & 0x3fffffcu));
	es("código nuevo", lee(0x1800), 0x38600001);
	es("vuelta", lee(0x1808), 0x48000000u | ((0x4114u - 0x1808u) & 0x3fffffcu));
	lista(0, 0); trpCambia();
	es("sin el salto", lee(0x4110), 0x27bd0110);
	es("su código no se borra", lee(0x1800), 0x38600001);

	/*
	 * Una rutina en un hueco y un salto a ella: se va el salto y la rutina se queda, porque el procesador puede estar dentro o el
	 * propio truco haber cambiado más cosas. También en un estado guardado con el truco puesto. Si no se ve el salto, la rutina
	 * se quita dos segundos después
	 */
	{
		uint32_t salta = TRP_GRANDE ? 0x48000000u | (0x3000u - 0x4110u) & 0x3fffffcu : 0x08000000u | 0x3000u >> 2;
		char t[200], otro[200];
		nuevo();
		for (int i = 0; i < 0x20; i += 4) pon(0x3400 + i, 0x11110000u + i);
		sprintf(t, "w4:4110:%X;w4:3000:386000038600001;w4:3004:386000038600002;w4:3008:38600003", salta);
		lista(t, 0); fotogramas(3); lista(0, 0); fotogramas(300);
		es("en un hueco, sin el salto", lee(0x4110), 0x27bd0110); es("en un hueco, se queda", lee(0x3004), 0x38600002); es("en un hueco, nada apuntado", trpTam(), 0);
		lista(t, 0); fotogramas(3); es("en un hueco, puesta otra vez", lee(0x4110), salta);
		{
			const size_t pie = trpTam();
			memcpy(estado, ram, sizeof ram); trpGuardar(estado + sizeof ram);
			lista(0, 0); fotogramas(3);
			memcpy(ram, estado, sizeof ram); trpCargado(estado + sizeof ram, pie); fotogramas(300);
			es("en un hueco, estado sin el salto", lee(0x4110), 0x27bd0110); es("en un hueco, estado con la rutina", lee(0x3004), 0x38600002);
		}
		nuevo();
		for (int i = 0; i < 0x20; i += 4) pon(0x3400 + i, 0x11110000u + i);
		/* El salto, con la dirección en dos instrucciones: no se ve */
		sprintf(t, "w4:4110:3C190000;w4:4114:%X;w4:3000:386000038600001;w4:3004:386000038600002;w4:3008:38600003", salta = 0x37393001u);
		lista(t, 0); fotogramas(3);
		const size_t pie = trpTam();
		memcpy(estado, ram, sizeof ram); trpGuardar(estado + sizeof ram);
		lista(0, 0); fotogramas(1);
		es("rutina, sin el salto", lee(0x4110), 0x27bd0110);
		es("rutina, sigue", lee(0x3004), 0x38600002);
		fotogramas(100); es("rutina, aún sigue", lee(0x3004), 0x38600002);
		fotogramas(30); es("rutina, fuera", lee(0x3004), 0);
		es("nada apuntado", trpTam(), 0);
		/* Se vuelve a poner mientras esperaba: lo de antes sigue siendo lo de antes */
		lista(t, 0); fotogramas(3); lista(0, 0); fotogramas(20); lista(t, 0); fotogramas(200);
		es("rutina, puesta otra vez", lee(0x3004), 0x38600002);
		lista(0, 0); fotogramas(130); es("rutina, fuera otra vez", lee(0x3004), 0);
		/* El estado, sin el truco */
		memcpy(ram, estado, sizeof ram); trpCargado(estado + sizeof ram, pie);
		es("estado, sin el salto", lee(0x4110), 0x27bd0110);
		es("estado, la rutina sigue", lee(0x3008), 0x38600003);
		/* Y guardado otra vez mientras espera */
		const size_t pie2 = trpTam();
		static uint8_t estado2[sizeof ram + 1000];
		memcpy(estado2, ram, sizeof ram); trpGuardar(estado2 + sizeof ram);
		fotogramas(130); es("estado, fuera", lee(0x3008), 0);
		memcpy(ram, estado2, sizeof ram); trpCargado(estado2 + sizeof ram, pie2);
		es("estado del estado", lee(0x3008), 0x38600003);
		fotogramas(130); es("estado del estado, fuera", lee(0x3008), 0);
		/* Con el truco puesto al cargarlo */
		lista(t, 0); fotogramas(2);
		memcpy(ram, estado, sizeof ram); trpCargado(estado + sizeof ram, pie);
		fotogramas(200); es("estado con el truco", lee(0x3008), 0x38600003); es("y su salto", lee(0x4114), salta);
		lista(0, 0); fotogramas(130); es("estado con el truco, fuera", lee(0x3008), 0); es("sin su salto", lee(0x4110), 0x27bd0110);
		/* Encima de una función que no se usa: se sabe por el salto. Y el puntero, que también vale */
		sprintf(otro, "w4:4110:%X;w4:3400:386000038600001;w4:3404:386000038600002;w4:3408:38600003", TRP_GRANDE ? 0x48000000u | (0x3404u - 0x4110u) & 0x3fffffcu : 0x0c000000u | 0x3404u >> 2);
		lista(otro, 0); fotogramas(3); lista(0, 0); fotogramas(1);
		es("función, sin el salto", lee(0x4110), 0x27bd0110); es("función, sigue", lee(0x3408), 0x38600003);
		fotogramas(130); es("función, vuelve", lee(0x3408), 0x11110008);
		lista("w4:8000:3400;w4:3400:386000038600001;w4:3404:386000038600002;w4:3408:38600003", 0); fotogramas(3); lista(0, 0); fotogramas(1);
		es("puntero, fuera", lee(0x8000), 0); es("puntero, la función sigue", lee(0x3400), 0x38600001);
		fotogramas(130); es("puntero, la función vuelve", lee(0x3400), 0x11110000);
		/* Reiniciar no espera */
		lista(t, 0); fotogramas(3); trpReinicia(); es("al reiniciar, ya", lee(0x3004), 0);
	}

	/* El dinero de una partida que se carga con el truco ya puesto, con cero, uno o dos vecinos que cambian a la vez */
	for (int v = 0; v < 3; v++) {
		nuevo(); lista("w4:8100:F423F", 0); fotogramas(60);
		pon(0x8100, 5000); if (v > 0) pon(0x8104, 7); if (v > 1) pon(0x80fc, 7);
		fotogramas(60); lista(0, 0); fotogramas(1); es("dinero de la partida", lee(0x8100), 5000);
	}
	/* Los datos de al lado cambian y el suyo no */
	nuevo(); pon(0x8100, 3); pon(0x80f8, 1); pon(0x80fc, 2); pon(0x8104, 3); pon(0x8108, 4);
	lista("w4:8100:63", 0); fotogramas(60); pon(0x80f8, 4); pon(0x80fc, 3); pon(0x8104, 2);
	es("lo de al lado, el estado lo apunta", trpTam() > 0, 1);
	fotogramas(60); es("y después también", trpTam() > 0, 1); lista(0, 0); fotogramas(1); es("lo de al lado", lee(0x8100), 3);
	/* Un golpe justo antes de quitarlo: la vida vuelve a la de antes, no a la del truco menos uno */
	nuevo(); pon(0x8100, 57); lista("w4:8100:3E7", 0); fotogramas(60); pon(0x8100, 0x3e5); lista(0, 0); fotogramas(1); es("golpe al quitarlo", lee(0x8100), 57);
	/* Dos cantidades de un byte en la misma palabra: el juego cambia una cuando se quita la otra */
	nuevo(); ram[0x8100] = 5; ram[0x8101] = 6; lista("w1:8100:63", "w1:8101:63"); fotogramas(60); ram[0x8101] = 0x62; lista("w1:8101:63", 0); fotogramas(200);
	es("bytes juntos, el quitado", ram[0x8100], 5); es("bytes juntos, el otro", ram[0x8101], 0x63);
	lista(0, 0); fotogramas(1); es("bytes juntos, los dos", ram[0x8101], 6);
	nuevo(); ram[0x8100] = 5; ram[0x8101] = 6; lista("w1:8100:63;w1:8101:63", 0); fotogramas(60); ram[0x8101] = 0x62; lista(0, 0); fotogramas(1);
	es("bytes juntos de un truco", ram[0x8100], 5);
	/* Un inventario vacío no es un hueco para una rutina: se quita al momento, aunque cambie lo de al lado */
	nuevo(); lista("w4:8200:63;w4:8204:63;w4:8208:63", 0); fotogramas(10); lista(0, 0); fotogramas(1); es("inventario", lee(0x8204), 0);
	/* Y con números grandes espera, y el juego cambia lo de al lado mientras tanto */
	nuevo(); lista("w4:8200:3B9AC9FF;w4:8204:3B9AC9FF;w4:8208:3B9AC9FF", 0); fotogramas(10); lista(0, 0); fotogramas(20);
	pon(0x81f8, 3); pon(0x81fc, 4); pon(0x820c, 5); pon(0x8210, 6); fotogramas(130); es("inventario grande", lee(0x8204), 0);

	/* Lo que no se entiende */
	trpVaciar();
	es("salto fuera", trpPoner("e4:100:1:0:2;w4:100:1"), 0);
	es("letra", trpPoner("q4:100:1"), 0);
	es("sin tamaño", trpPoner("w0:100:1"), 0);
	es("número", trpPoner("w4:zz:1"), 0);
	es("fuera de la memoria", trpPoner("w4:FFFFFFF0:1"), 1);
	fotogramas(3);
}

/* ---- Al azar ---- */

static uint32_t semilla = 1;
static uint32_t azar(uint32_t n) { semilla = semilla * 1664525u + 1013904223u; return (semilla >> 8) % n; }

/* El juego: código que se carga por partes y datos que cambian. No mira lo que los trucos escriben */
#define PARTES 4
static uint32_t parte[2 * PARTES], reloj;
#define cargada (parte + PARTES)
static uint32_t instr(int p, uint32_t version, uint32_t i) {
	uint32_t v = (version * 2654435761u) ^ (i * 40503u) ^ ((uint32_t) p << 20);
	v ^= v >> 13; v *= 1540483477u; v ^= v >> 15;
	return version == 0 ? 0 : (v & 15) == 0 ? 0 : v;   /* algunas a cero, como las de verdad */
}
static void juego(uint32_t s) {
	uint32_t guardada = semilla;
	semilla = s;
	reloj++;
	for (int p = 0; p < PARTES; p++)
		/* Una parte no se vuelve a cargar en el medio segundo siguiente, salvo si solo se había borrado */
		if (azar(300) == 0 && (!parte[p] || reloj - cargada[p] > 32)) {
			cargada[p] = reloj;
			parte[p] = azar(4) ? parte[p] + 1 + azar(5) : 0;
			for (uint32_t i = 0; i < 0x100; i += 4) pon(0x4000 + (uint32_t) p * 0x100 + i, instr(p, parte[p], i));
		}
	/* Datos: el valor de cada sitio solo sale del reloj, para saber qué ha podido poner el juego */
	for (uint32_t i = 0; i < 64; i++)
		if (azar(6) == 0) pon(0x8000 + i * 4, (reloj << 8) | i);
	semilla = guardada;
}

static void partida(uint32_t s) {
	static unsigned char sin[sizeof ram], con[sizeof ram];
	static struct { uint8_t con[sizeof ram + 70000], sin[sizeof ram]; size_t pie; uint32_t parte[2 * PARTES], reloj; bool hay; } est[3];
	static char texto[6][400];
	bool puesto[6] = {0};
	uint32_t partes[2][2 * PARTES], relojes[2];
	semilla = s;
	nuevo();
	memset(parte, 0, sizeof parte); reloj = 0; memset(est, 0, sizeof est);
	for (int p = 0; p < PARTES; p++) { parte[p] = 1; for (uint32_t i = 0; i < 0x100; i += 4) pon(0x4000 + (uint32_t) p * 0x100 + i, instr(p, 1, i)); }
	for (uint32_t i = 0; i < 64; i++) pon(0x8000 + i * 4, i);
	for (int i = 0; i < 6; i++) {
		char *t = texto[i];
		*t = 0;
		const int n = 1 + (int) azar(5);
		const bool codigo = azar(3) != 0;
		/* Dentro de una parte, sin llegar al borde: ahí, si coinciden varias instrucciones, no se puede saber si se ha cargado */
		const uint32_t base = codigo ? 0x4000 + azar(PARTES) * 0x100 + 12 + azar((0x100 - 44) / 4) * 4 : 0x8000 + azar(56) * 4;
		/* La mitad, con una condición sobre algo que cambia */
		if (azar(2)) t += sprintf(t, "%c1:%X:%X:0:%X;", "nmga"[azar(4)], 0x8000 + azar(64) * 4 + (TRP_GRANDE ? 2 : 1), 1 + azar(255), n);
		for (int k = 0; k < n; k++) t += sprintf(t, "w4:%X:%X%s", base + (uint32_t) k * 4, azar(3) ? 0xA0000000u + azar(1 << 20) : 0u, k + 1 < n ? ";" : "");
	}
	memcpy(sin, ram, sizeof ram);
	memcpy(partes[0], parte, sizeof parte); memcpy(partes[1], parte, sizeof parte);
	relojes[0] = relojes[1] = reloj;
	memcpy(con, ram, sizeof ram);
	for (int f = 0; f < 1500; f++) {
		const uint32_t s2 = azar(1u << 30);
		memcpy(ram, sin, sizeof ram); memcpy(parte, partes[0], sizeof parte); reloj = relojes[0];
		juego(s2);
		memcpy(sin, ram, sizeof ram); memcpy(partes[0], parte, sizeof parte); relojes[0] = reloj;
		memcpy(ram, con, sizeof ram); memcpy(parte, partes[1], sizeof parte); reloj = relojes[1];
		juego(s2);
		trpAplicar();
		if (azar(25) == 0) {
			const int i = (int) azar(6);
			puesto[i] = !puesto[i];
			trpVaciar();
			for (int k = 0; k < 6; k++) if (puesto[k]) trpPoner(texto[k]);
		}
		if (azar(60) == 0) {
			const int e = (int) azar(3);
			const size_t pie = trpTam();
			memcpy(est[e].con, ram, sizeof ram);
			if (pie) trpGuardar(est[e].con + sizeof ram);
			est[e].pie = pie; est[e].hay = true;
			memcpy(est[e].sin, sin, sizeof ram); memcpy(est[e].parte, parte, sizeof parte); est[e].reloj = reloj;
		}
		if (azar(120) == 0) {
			const int e = (int) azar(3);
			if (est[e].hay) {
				memcpy(ram, est[e].con, sizeof ram); trpCargado(est[e].con + sizeof ram, est[e].pie);
				memcpy(sin, est[e].sin, sizeof ram);
				memcpy(parte, est[e].parte, sizeof parte); reloj = est[e].reloj;
				memcpy(partes[0], parte, sizeof parte); relojes[0] = reloj;
			}
		}
		if (azar(200) == 0) {
			/* Sin trucos: tiene que ser el juego de verdad */
			memset(puesto, 0, sizeof puesto);
			/* Las rutinas esperan dos segundos: aquí, ya */
			trpVaciar(); trpCambia(); trpDeshaz(NULL);
			hechas++;
			for (uint32_t o = 0x4000; o < 0x4400; o += 4) {
				uint32_t a = trpLee(o, 4), b;
				memcpy(con, ram, sizeof ram); memcpy(ram, sin, sizeof ram); b = trpLee(o, 4); memcpy(ram, con, sizeof ram);
				if (a != b) { fallos++; if (fallos < 12) printf("MAL código %x: %x y era %x (partida %u, fotograma %d)\n", o, a, b, s, f); break; }
			}
			for (uint32_t i = 0; i < 64; i++) {
				const uint32_t a = trpLee(0x8000 + i * 4, 4);
				/* Los que dependen de una condición pueden quedarse con lo que puso el truco si el juego ha seguido sin él */
				bool queda = false, seguro = false;
				for (int k = 0; k < 6; k++) {
					const char *t = strchr("nmga", texto[k][0]) ? strchr(texto[k], ';') + 1 : texto[k];
					for (const char *w = t; w && *w; w = strchr(w, ';') ? strchr(w, ';') + 1 : NULL) {
						uint32_t d = 0, v = 0;
						sscanf(w, "w4:%X:%X", &d, &v);
						if (d == 0x8000 + i * 4 && v == a) { queda = true; seguro = seguro || t == texto[k]; }
					}
				}
				quedan[seguro] += queda;
				if (!queda && ((a & 0xff) != i || (a >> 8) > reloj)) { fallos++; if (fallos < 12) printf("MAL dato %u: %x (partida %u, fotograma %d)\n", i, a, s, f); break; }
			}
		}
		memcpy(con, ram, sizeof ram); memcpy(partes[1], parte, sizeof parte); relojes[1] = reloj;
	}
}

int main(int n, char **a) {
	casos();
	const int veces = n > 1 ? atoi(a[1]) : 200;
	for (int i = 1; i <= veces; i++) partida((uint32_t) i * 7919u);
	printf("%s: %d comprobaciones, %d fallos, %d partidas al azar; datos que se quedan con el valor del truco: %d con condición, %d sin ella\n", fallos ? "MAL" : "BIEN", hechas, fallos, veces, quedan[0], quedan[1]);
	return fallos ? 1 : 0;
}
