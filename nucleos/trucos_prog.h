/*
 * Motor de trucos con programa (v0.181.0), para PlayStation 2, GameCube, PSP y Dreamcast. Sus códigos llevan punteros,
 * condiciones que valen para varias líneas, copias y código nuevo del juego, y nucleos/trucos.h solo sabe escribir y saltar una
 * orden. Lo importante no es ponerlos, es quitarlos: al apagar un truco, la memoria queda como la tendría el juego sin él.
 *
 * Se incluye una sola vez en el envoltorio de cada núcleo, que pone:
 *   uint8_t *puchi_ram(uint32_t *tam);                           la RAM de la consola, en su propio orden de bytes
 *   bool puchi_sitio(uint32_t dir, uint32_t tam, uint32_t *off)  el sitio de una dirección en ella; false si no es RAM
 *   void puchi_cambia(uint32_t off, uint32_t tam)                esos bytes han cambiado: si eran código, lo traducido ya no vale
 *   uint32_t puchi_botones(void)                                 los botones pulsados (solo la PSP; las demás, 0)
 *   uint32_t puchi_salto(uint32_t off, uint32_t instr)           a qué dirección salta esa instrucción; 0 si no salta
 * y TRP_GRANDE a 1 si la consola guarda el byte alto primero. Todo se llama desde el hilo del procesador, entre fotogramas.
 *
 * Cada truco es un programa: órdenes separadas por «;», cada una letra, tamaño (0, 1, 2 o 4), «p» si la dirección se cuenta
 * desde el puntero y hasta cuatro números en hexadecimal: dirección, valor, máscara y salto. Lo escribe src/lib/codigosTrucos.ts.
 *   w  escribe el valor en cada fotograma           u  una sola vez (al ponerlo, al reiniciar y al cargar un estado)
 *   s  suma el valor                                o, d, x  «o», «y» y «o exclusivo» con el valor
 *   e, n, m, g  condición: igual, distinto, menor, mayor (M y G, con signo); a y z, algún bit del valor o ninguno. Los bits de
 *      la máscara no se miran. Si no se cumple, se saltan tantas órdenes como diga el salto
 *   b, B  condición: todos esos botones pulsados, o no
 *   l  el puntero, de una dirección de la memoria   L  de la memoria, contando desde el puntero
 *   P  el puntero, un número                        A  le suma un número
 *   R  condición: el puntero está entre los dos números
 *   c  copia: de la dirección al valor, tantos bytes como la máscara
 *   h  código nuevo del juego: la instrucción de esa dirección salta a las `valor` órdenes «i» que siguen, que son las suyas,
 *      y la última vuelve a la siguiente (solo donde el núcleo da un sitio, TRP_CODIGO_LO y TRP_CODIGO_HI)
 *
 * Cómo se deshace. De cada byte que un truco cambia se guarda lo que había (`antes`) y lo que se ha puesto (`valor`):
 * - Se guarda la primera vez que cambia de verdad.
 * - Si el juego vuelve a cargar esa zona (un nivel, otra parte del programa, otra partida), lo de antes ya no es lo de antes. Se
 *   nota en las palabras de alrededor: llevaban un rato quietas y han cambiado casi todas a la vez. Entonces se guarda lo nuevo, salvo
 *   que ahí siga justo lo que puso el truco: eso es que el juego ha cambiado los datos de al lado.
 * - Si el juego escribe otra cosa en el sitio del truco, y no es el valor del truco algo cambiado (la vida que baja un poco), eso
 *   es lo de antes: el dinero de una partida que se carga con el truco ya puesto.
 * - Si el truco deja de escribir (no se cumple su condición, o su puntero va a otro sitio) y el juego pone otra cosa, o cambia lo
 *   de alrededor, esos bytes son del juego y no se vuelven a tocar.
 * - Al quitarlo se devuelve lo de antes, solo donde sigue lo que puso el truco.
 * - Muchos códigos ponen una rutina nueva en un hueco y cambian una instrucción del juego para que salte a ella. Se quita el
 *   salto y la rutina se queda: el procesador puede estar justo dentro, y hay trucos (F-Zero GX) que, ya en marcha, reescriben
 *   ellos mismos el juego para que siga saltando ahí. Sin nadie que la llame no hace nada. Si está encima de algo del juego, o
 *   si es un hueco y no se ve quién salta a él, se quita dos segundos después.
 * - Un estado guardado lleva detrás esa misma lista. Al cargarlo se deshace antes de nada, así que vuelve como si no hubiera
 *   tenido trucos, y los que estén puestos se escriben otra vez.
 */
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#ifndef TRP_GRANDE
#define TRP_GRANDE 0
#endif

static uint8_t *puchi_ram(uint32_t *tam);
static bool puchi_sitio(uint32_t dir, uint32_t tam, uint32_t *off);
static void puchi_cambia(uint32_t off, uint32_t tam);
static uint32_t puchi_botones(void);
static uint32_t puchi_salto(uint32_t off, uint32_t instr);

#define TRP_ORDENES 32768
#define TRP_TRUCOS 512
#define TRP_BYTES 65536
#define TRP_TABLA (TRP_BYTES * 2)
/* Al encender la consola, los trucos esperan un segundo: el arranque usa esa memoria para otras cosas */
#define TRP_ESPERA 60
/* Fotogramas sin que cambie nada alrededor para tener por quieta una zona, y palabras (de cuatro) que tienen que cambiar a la vez */
#define TRP_QUIETA 30
#define TRP_CAMBIAN 3
/* Fotogramas que se quedan las rutinas nuevas al quitar su truco, y palabras seguidas para tenerlas por una rutina */
#define TRP_TARDE 120
#define TRP_RUTINA 3
#define TRP_SE_QUITA_TARDE 1
#define TRP_SE_QUEDA 2

typedef struct {
	uint8_t op, tam;
	bool puntero, hecho;
	uint32_t dir, valor, mascara, salto;
} trpOrden;

typedef struct {
	uint32_t huella;
	int primera, cuantas;
	uint16_t id;
} trpTruco;

/* Un byte cambiado por un truco */
typedef struct {
	uint32_t off, pase;
	int palabra;
	/* `otro`: lo que había en el último cambio de alrededor, mientras no se sabe si la zona se ha cargado de nuevo */
	uint8_t antes, valor, otro;
	uint16_t dueno;
	/* Fotogramas que le quedan a una rutina de un truco ya quitado */
	uint8_t tarde;
	/* De qué número es: de cuántos bytes y cuál de ellos */
	uint8_t tam, pos;
	bool vivo;
} trpByte;

/* La palabra de esos bytes, con lo que hay alrededor: las dos palabras más cercanas de cada lado que no toca ningún truco */
typedef struct {
	uint32_t off, vecinas[4], firma[4];
	/* Fotogramas sin cambios alrededor, y los que quedan para saber si un cambio fue una carga o son datos que se mueven */
	uint8_t quieta, duda;
	/* Cuántas de las de alrededor han cambiado en este fotograma */
	uint8_t cambian;
	bool mueve;
	/* Es de una rutina nueva (lo pone trpBuscaRutinas) */
	uint8_t rutina;
	/* Lo que ha pasado desde el fotograma anterior: ha cambiado casi todo lo de alrededor; empieza la duda; se resuelve; en ese
	   sitio hay ahora otra cosa; el juego ha cambiado lo que escribió un truco, ahí mismo o en las palabras que van con ella */
	bool cambiada, empieza, resuelta, recargada, suya, tocada;
} trpPalabra;

static trpOrden trpListas[2][TRP_ORDENES];
static trpTruco trpTrucos[2][TRP_TRUCOS];
/* La lista en marcha y cuántos trucos y órdenes lleva cada una; la otra es la que manda la app */
static int trpViva = 0, trpN[2], trpO[2];
static bool trpPendiente = false;
static uint16_t trpId = 0;
static trpByte trpBytes[TRP_BYTES];
static trpPalabra trpPalabras[TRP_BYTES];
static int trpNumBytes = 0, trpNumPalabras = 0;
/* Hay bytes nuevos o de menos: las palabras de alrededor pueden ser otras */
static bool trpVecinas = false;
/* Hay rutinas de trucos quitados esperando */
static bool trpTardan = false;
/* Índice más uno de cada byte y de cada palabra; 0, libre */
static uint32_t trpSitioByte[TRP_TABLA], trpSitioPalabra[TRP_TABLA];
static uint32_t trpPase = 1;
static int trpEspera = TRP_ESPERA;
static uint8_t *trpRam;
static uint32_t trpRamTam;

static uint32_t trpMezcla(uint32_t v) {
	v *= 2654435761u;
	return (v ^ (v >> 15)) & (TRP_TABLA - 1);
}

static uint32_t trpSuma(const uint8_t *p, size_t n) {
	uint32_t h = 2166136261u;
	for (size_t i = 0; i < n; i++) h = (h ^ p[i]) * 16777619u;
	return h;
}

/* ---- Lo cambiado, byte a byte ---- */

static trpByte *trpBusca(uint32_t off) {
	if (!trpNumBytes) return NULL;
	for (uint32_t h = trpMezcla(off); trpSitioByte[h]; h = (h + 1) & (TRP_TABLA - 1))
		if (trpBytes[trpSitioByte[h] - 1].off == off) return &trpBytes[trpSitioByte[h] - 1];
	return NULL;
}

/* Lo que había antes: en la duda, lo último que se vio, que es lo que no puede romper un código recién cargado */
static uint8_t trpAntes(const trpByte *b) { return trpPalabras[b->palabra].duda ? b->otro : b->antes; }

static uint32_t trpBruta(uint32_t off) {
	uint32_t v = 0;
	if (off < trpRamTam) memcpy(&v, trpRam + off, 4);
	return v;
}

static bool trpEsDeTruco(uint32_t off) {
	for (uint32_t i = 0; i < 4; i++) {
		const trpByte *b = trpBusca(off + i);
		if (b && b->vivo) return true;
	}
	return false;
}

/* Busca de nuevo las de alrededor. Las que cambian se apuntan como están ahora */
static void trpBuscaVecinas(void) {
	trpVecinas = false;
	for (int i = 0; i < trpNumPalabras; i++) {
		trpPalabra *p = &trpPalabras[i];
		for (int lado = 0; lado < 2; lado++) {
			uint32_t o = p->off;
			for (int k = 0; k < 2; k++) {
				for (int n = 0; n < 256; n++) {
					o += lado ? 4u : (uint32_t) -4;
					if (o >= trpRamTam || !trpEsDeTruco(o)) break;
				}
				uint32_t *v = &p->vecinas[lado * 2 + k];
				if (*v == o) continue;
				*v = o;
				p->firma[lado * 2 + k] = trpBruta(o);
			}
		}
	}
}

static int trpPalabraDe(uint32_t off) {
	uint32_t h = trpMezcla(off);
	for (; trpSitioPalabra[h]; h = (h + 1) & (TRP_TABLA - 1))
		if (trpPalabras[trpSitioPalabra[h] - 1].off == off) return (int) trpSitioPalabra[h] - 1;
	trpPalabra *p = &trpPalabras[trpNumPalabras];
	p->off = off;
	for (int i = 0; i < 4; i++) p->vecinas[i] = 1;
	p->quieta = p->duda = p->cambian = 0;
	p->rutina = 0;
	p->mueve = p->cambiada = p->empieza = p->resuelta = p->recargada = p->suya = p->tocada = false;
	trpSitioPalabra[h] = (uint32_t) ++trpNumPalabras;
	return trpNumPalabras - 1;
}

static void trpBorrarBytes(void) {
	if (!trpNumBytes && !trpNumPalabras) return;
	trpNumBytes = trpNumPalabras = 0;
	trpTardan = false;
	memset(trpSitioByte, 0, sizeof trpSitioByte);
	memset(trpSitioPalabra, 0, sizeof trpSitioPalabra);
}

/* Quita de la lista los que ya no son de ningún truco */
static void trpCompacta(void) {
	int n = 0, vivos = 0;
	for (int i = 0; i < trpNumBytes; i++) vivos += trpBytes[i].vivo;
	if (vivos == trpNumBytes) return;
	if (!vivos) {
		trpBorrarBytes();
		return;
	}
	memset(trpSitioByte, 0, sizeof trpSitioByte);
	for (int i = 0; i < trpNumBytes; i++) {
		if (!trpBytes[i].vivo) continue;
		trpBytes[n] = trpBytes[i];
		uint32_t h = trpMezcla(trpBytes[n].off);
		while (trpSitioByte[h]) h = (h + 1) & (TRP_TABLA - 1);
		trpSitioByte[h] = (uint32_t) ++n;
	}
	trpNumBytes = n;
	/* Las palabras, solo las que siguen con algún byte */
	static int nuevo[TRP_BYTES];
	memset(nuevo, 0, sizeof(int) * (size_t) trpNumPalabras);
	for (int i = 0; i < n; i++) nuevo[trpBytes[i].palabra] = 1;
	int m = 0;
	memset(trpSitioPalabra, 0, sizeof trpSitioPalabra);
	for (int i = 0; i < trpNumPalabras; i++) {
		if (!nuevo[i]) continue;
		trpPalabras[m] = trpPalabras[i];
		uint32_t h = trpMezcla(trpPalabras[m].off);
		while (trpSitioPalabra[h]) h = (h + 1) & (TRP_TABLA - 1);
		trpSitioPalabra[h] = (uint32_t) ++m;
		nuevo[i] = m - 1;
	}
	trpNumPalabras = m;
	for (int i = 0; i < n; i++) trpBytes[i].palabra = nuevo[trpBytes[i].palabra];
}

/*
 * Un truco pone estos bytes (en el orden de la consola). Solo toca la memoria si cambia algo. Si ya no caben más bytes, no se
 * escribe nada: lo que no se puede apuntar no se podría deshacer.
 */
static void trpPon(uint32_t off, const uint8_t *v, uint32_t tam, uint16_t dueno) {
	bool cambia = false;
	if (trpNumBytes + (int) tam > TRP_BYTES) return;
	for (uint32_t i = 0; i < tam;) {
		/* Por números enteros: lo de antes de un número son todos sus bytes a la vez, aunque alguno ya coincida */
		const uint32_t n = tam - i < 4 ? tam - i : 4;
		bool distinto = false;
		for (uint32_t k = i; k < i + n; k++) distinto = distinto || trpRam[off + k] != v[k];
		for (uint32_t k = i; k < i + n; k++) {
			const uint32_t o = off + k;
			trpByte *b = trpBusca(o);
			if (!b || !b->vivo) {
				if (!distinto) continue;
				const int palabra = trpPalabraDe(o & ~3u);
				if (!b) {
					uint32_t h = trpMezcla(o);
					while (trpSitioByte[h]) h = (h + 1) & (TRP_TABLA - 1);
					b = &trpBytes[trpNumBytes];
					trpSitioByte[h] = (uint32_t) ++trpNumBytes;
					b->off = o;
				}
				b->palabra = palabra;
				b->antes = b->otro = trpRam[o];
				b->vivo = true;
				trpVecinas = true;
			}
			b->valor = v[k];
			b->dueno = dueno;
			b->pase = trpPase;
			b->tarde = 0;
			b->tam = (uint8_t) n;
			b->pos = (uint8_t) (k - i);
		}
		if (distinto) {
			memcpy(trpRam + off + i, v + i, n);
			cambia = true;
		}
		i += n;
	}
	if (cambia) puchi_cambia(off, tam);
}

/* Marca las palabras en las que ya no está lo que puso el truco: el juego ha escrito encima */
static void trpMiraSuyas(void) {
	for (int i = 0; i < trpNumPalabras; i++) trpPalabras[i].suya = trpPalabras[i].tocada = false;
	for (int i = 0; i < trpNumBytes; i++) {
		const trpByte *b = &trpBytes[i];
		if (b->vivo && trpRam[b->off] != b->valor) trpPalabras[b->palabra].suya = trpPalabras[b->palabra].tocada = true;
	}
}

/* Un número entero de los que ha escrito un truco: sus bytes, lo que hay ahora, lo que puso el truco y lo de antes */
typedef struct {
	trpByte *b[4];
	int cuantos;
	uint32_t ahora, valor, antes;
	bool distinto;
} trpNumero;

/* El del byte i, o false si ya sale con otro byte suyo */
static bool trpNumeroDe(int i, trpNumero *n) {
	trpByte *b = &trpBytes[i];
	if (!b->vivo) return false;
	if (b->pos) {
		const trpByte *primero = trpBusca(b->off - b->pos);
		if (primero && primero->vivo && !primero->pos && primero->tam == b->tam) return false;
	}
	n->cuantos = 0;
	n->ahora = n->valor = n->antes = 0;
	n->distinto = false;
	for (int k = b->pos; k < b->tam; k++) {
		trpByte *x = k == b->pos ? b : b->pos ? NULL : trpBusca(b->off + (uint32_t) k);
		if (!x || !x->vivo || x->pos != k || x->tam != b->tam) continue;
		const int alto = 8 * (TRP_GRANDE ? b->tam - 1 - k : k);
		n->b[n->cuantos++] = x;
		n->ahora |= (uint32_t) trpRam[x->off] << alto;
		n->valor |= (uint32_t) x->valor << alto;
		n->antes |= (uint32_t) trpAntes(x) << alto;
	}
	n->distinto = n->ahora != n->valor;
	return true;
}

static uint32_t trpDistancia(uint32_t a, uint32_t b) { return a > b ? a - b : b - a; }

/* Lo que ha escrito el juego sale del valor del truco (99 de vida menos un golpe). Si no está claro, no: lo del juego es suyo */
static bool trpSaleDelTruco(const trpNumero *n) {
	return n->antes && !trpPalabras[n->b[0]->palabra].cambian && trpDistancia(n->ahora, n->valor) < trpDistancia(n->ahora, n->antes);
}

/*
 * Antes de escribir en cada fotograma: qué ha hecho el juego con esos bytes. Aquí se decide si lo de antes sigue valiendo. Un
 * código que se carga cambia de golpe y después se queda quieto; los datos de un personaje, junto a su posición, no paran
 */
static void trpVigila(void) {
	trpMiraSuyas();
	/*
	 * Las palabras seguidas de un mismo truco van juntas: en lo que se carga, alguna puede coincidir con la suya. Hacia el lado en
	 * el que también cambia lo de alrededor
	 */
	for (int i = 1; i < trpNumPalabras; i++) {
		const trpPalabra *a = &trpPalabras[i - 1];
		trpPalabra *p = &trpPalabras[i];
		if (a->tocada && p->off == a->off + 4 && (trpBruta(p->vecinas[2]) != p->firma[2] || trpBruta(p->vecinas[3]) != p->firma[3])) p->tocada = true;
	}
	for (int i = trpNumPalabras - 1; i > 0; i--) {
		const trpPalabra *d = &trpPalabras[i];
		trpPalabra *p = &trpPalabras[i - 1];
		if (d->tocada && d->off == p->off + 4 && (trpBruta(p->vecinas[0]) != p->firma[0] || trpBruta(p->vecinas[1]) != p->firma[1])) p->tocada = true;
	}
	for (int i = 0; i < trpNumPalabras; i++) {
		trpPalabra *p = &trpPalabras[i];
		uint32_t f[4];
		int cambian = 0;
		bool vacia = true, iguales = true;
		for (int k = 0; k < 4; k++) {
			f[k] = trpBruta(p->vecinas[k]);
			cambian += f[k] != p->firma[k];
			vacia = vacia && !p->firma[k];
			iguales = iguales && f[k] == f[0];
		}
		/* Con dos basta si cambia también lo suyo: el principio o el final de lo que se ha cargado, o instrucciones que se repiten */
		const bool ceros = cambian && iguales && !f[0] && !trpBruta(p->off);
		/* Si ahí sigue justo lo que puso el truco, no se ha cargado nada encima. Un cero sí puede ser de lo cargado */
		const bool puede = p->suya || !trpBruta(p->off) || (iguales && f[0] == trpBruta(p->off));
		p->cambian = (uint8_t) cambian;
		p->cambiada = puede && (cambian >= TRP_CAMBIAN || (p->tocada && cambian >= TRP_CAMBIAN - 1) || ceros);
		/*
		 * Es otra cosa si cambia también lo suyo (y entonces lo que hay lo ha puesto el juego: quedarse con ello nunca hace daño),
		 * si la zona está recién borrada o recién llenada, o si llevaba un rato quieta y no son datos que se mueven
		 */
		p->recargada = p->cambiada && (p->suya || iguales || vacia || (p->quieta >= TRP_QUIETA && !p->mueve));
		p->empieza = p->resuelta = false;
		if (p->recargada) p->duda = 0;
		else if (p->duda && cambian) {
			/* Sigue cambiando: son datos */
			p->mueve = true;
			p->duda = 0;
		} else if (p->cambiada && !p->mueve) {
			p->empieza = true;
			p->duda = TRP_QUIETA;
		} else if (p->duda && !--p->duda) p->resuelta = true;
		if (cambian) {
			memcpy(p->firma, f, sizeof p->firma);
			p->quieta = 0;
		} else if (p->quieta < 255) p->quieta++;
	}
	for (int i = 0; i < trpNumBytes; i++) {
		trpNumero n;
		if (!trpNumeroDe(i, &n)) continue;
		const trpPalabra *p = &trpPalabras[n.b[0]->palabra];
		const bool deAntes = n.b[0]->pase == trpPase && n.distinto && !p->recargada && !trpSaleDelTruco(&n);
		for (int k = 0; k < n.cuantos; k++) {
			trpByte *x = n.b[k];
			if (x->pase != trpPase) {
				/* El truco no lo escribió la última vez: si el juego lo ha cambiado o lo ha cargado de nuevo, es suyo */
				if (n.distinto || p->cambiada) {
					x->vivo = false;
					trpVecinas = true;
				}
			} else if (p->recargada || deAntes) x->antes = x->otro = trpRam[x->off];
			else if (p->empieza) x->otro = trpRam[x->off];
			else if (p->resuelta) x->antes = x->otro;
		}
	}
}

static uint32_t trpLee(uint32_t off, uint32_t tam) {
	uint32_t v = 0;
	for (uint32_t i = 0; i < tam; i++) v = v << 8 | trpRam[off + (TRP_GRANDE ? i : tam - 1 - i)];
	return v;
}

static int trpPorSitio(const void *a, const void *b) {
	const uint32_t x = trpPalabras[*(const int *) a].off, y = trpPalabras[*(const int *) b].off;
	return x < y ? -1 : x > y;
}

/*
 * Qué palabras son de una rutina nueva: varias seguidas de un mismo truco, donde antes había un hueco (todo igual) o a las que
 * llega un salto o un puntero de otra parte del truco
 */
static void trpBuscaRutinas(void) {
	static int orden[TRP_BYTES], tramo[TRP_BYTES], cuantas[TRP_BYTES], dueno[TRP_BYTES];
	static uint32_t antes[TRP_BYTES];
	static bool hueco[TRP_BYTES];
	/* Palabras que pueden ser instrucciones: un inventario a 99 no es una rutina */
	static int grandes[TRP_BYTES];
	int n = 0, t = -1;
	for (int i = 0; i < trpNumPalabras; i++) {
		trpPalabras[i].rutina = 0;
		dueno[i] = -1;
		tramo[i] = -1;
		antes[i] = trpLee(trpPalabras[i].off, 4);
	}
	for (int i = 0; i < trpNumBytes; i++) {
		const trpByte *b = &trpBytes[i];
		if (!b->vivo) continue;
		if (dueno[b->palabra] < 0) orden[n++] = b->palabra;
		dueno[b->palabra] = b->dueno;
		const uint32_t k = 8 * (TRP_GRANDE ? 3 - (b->off & 3) : b->off & 3);
		antes[b->palabra] = (antes[b->palabra] & ~(0xffu << k)) | (uint32_t) trpAntes(b) << k;
	}
	if (n < TRP_RUTINA) return;
	qsort(orden, (size_t) n, sizeof(int), trpPorSitio);
	for (int k = 0; k < n; k++) {
		const int i = orden[k], a = k ? orden[k - 1] : 0;
		if (!k || trpPalabras[i].off != trpPalabras[a].off + 4 || dueno[i] != dueno[a]) {
			t++;
			cuantas[t] = grandes[t] = 0;
			hueco[t] = true;
		} else hueco[t] = hueco[t] && antes[i] == antes[a];
		tramo[i] = t;
		cuantas[t]++;
		grandes[t] += trpLee(trpPalabras[i].off, 4) >> 20 != 0;
	}
	for (int k = 0; k < n; k++) {
		const int i = orden[k];
		if (hueco[tramo[i]] && cuantas[tramo[i]] >= TRP_RUTINA && grandes[tramo[i]] * 2 > cuantas[tramo[i]]) trpPalabras[i].rutina = TRP_SE_QUITA_TARDE;
	}
	/* Los saltos del final de una rutina vuelven al juego: esos no cuentan */
	static bool llega[TRP_BYTES];
	memset(llega, 0, sizeof(bool) * (size_t) (t + 1));
	for (int k = 0; k < n; k++) {
		const int i = orden[k];
		if (trpPalabras[i].rutina) continue;
		const uint32_t v = trpLee(trpPalabras[i].off, 4), salto = puchi_salto(trpPalabras[i].off, v);
		uint32_t off;
		if (!puchi_sitio(salto ? salto : v, 1, &off)) continue;
		off &= ~3u;
		for (uint32_t h = trpMezcla(off); trpSitioPalabra[h]; h = (h + 1) & (TRP_TABLA - 1)) {
			const int d = (int) trpSitioPalabra[h] - 1;
			if (trpPalabras[d].off != off) continue;
			if (tramo[d] >= 0 && tramo[d] != tramo[i] && dueno[d] == dueno[i] && cuantas[tramo[d]] >= TRP_RUTINA) llega[tramo[d]] = true;
			break;
		}
	}
	for (int k = 0; k < n; k++)
		if (llega[tramo[orden[k]]]) trpPalabras[orden[k]].rutina++;
}

/* Devuelve lo de antes a los bytes marcados en `trpFuera` */
static bool trpFuera[TRP_BYTES];

static void trpDevuelve(void) {
	uint32_t desde = 0, hasta = 0;
	trpMiraSuyas();
	/* Lo que ha escrito el juego se queda, número a número, salvo que salga del valor del truco */
	static bool deja[TRP_BYTES];
	memset(deja, 0, sizeof(bool) * (size_t) trpNumBytes);
	for (int i = 0; i < trpNumBytes; i++) {
		trpNumero n;
		if (!trpNumeroDe(i, &n) || !n.distinto || (n.b[0]->pase == trpPase && trpSaleDelTruco(&n))) continue;
		for (int k = 0; k < n.cuantos; k++) deja[n.b[k] - trpBytes] = true;
	}
	for (int i = 0; i < trpNumBytes; i++) {
		trpByte *b = &trpBytes[i];
		if (!trpFuera[i]) continue;
		b->vivo = false;
		if (deja[i] || trpAntes(b) == trpRam[b->off]) continue;
		trpRam[b->off] = trpAntes(b);
		if (hasta != b->off) {
			if (hasta > desde) puchi_cambia(desde, hasta - desde);
			desde = b->off;
		}
		hasta = b->off + 1;
	}
	if (hasta > desde) puchi_cambia(desde, hasta - desde);
	trpVecinas = true;
	trpCompacta();
}

/* Deshace los trucos que ya no están puestos (sin identificador en `siguen`), o todos y del todo sin esa lista */
static void trpDeshaz(const bool *siguen) {
	if (!trpNumBytes) return;
	if (siguen) trpBuscaRutinas();
	for (int i = 0; i < trpNumBytes; i++) {
		trpByte *b = &trpBytes[i];
		trpFuera[i] = b->vivo && !b->tarde && !(siguen && siguen[b->dueno]);
		if (!siguen) trpFuera[i] = b->vivo;
		else if (trpFuera[i] && trpPalabras[b->palabra].rutina == TRP_SE_QUEDA) {
			trpFuera[i] = b->vivo = false;
		} else if (trpFuera[i] && trpPalabras[b->palabra].rutina) {
			trpFuera[i] = false;
			b->tarde = TRP_TARDE;
			trpTardan = true;
		}
	}
	trpDevuelve();
}

/* Las rutinas de los trucos quitados, cuando ya no puede haber nadie dentro */
static void trpEsperan(void) {
	bool alguna = false, toca = false;
	if (!trpTardan) return;
	for (int i = 0; i < trpNumBytes; i++) {
		trpByte *b = &trpBytes[i];
		trpFuera[i] = b->vivo && b->tarde && !--b->tarde;
		toca = toca || trpFuera[i];
		alguna = alguna || (b->vivo && b->tarde);
	}
	trpTardan = alguna;
	if (toca) trpDevuelve();
	if (trpVecinas) trpBuscaVecinas();
}

/* ---- El programa ---- */

static void trpEscribe(uint32_t off, uint32_t valor, uint32_t tam, uint16_t dueno) {
	uint8_t b[4];
	for (uint32_t i = 0; i < tam; i++) b[TRP_GRANDE ? tam - 1 - i : i] = (uint8_t) (valor >> (8 * i));
	trpPon(off, b, tam, dueno);
}

static int32_t trpSigno(uint32_t v, uint32_t tam) {
	return tam == 1 ? (int8_t) v : tam == 2 ? (int16_t) v : (int32_t) v;
}

#ifdef TRP_CODIGO_LO
/*
 * El código nuevo de un truco (GameCube, PowerPC). Va en un trozo de la memoria que los juegos no usan y se queda ahí al quitar
 * el truco: el procesador puede estar justo dentro, y un estado guardado también. Lo que se deshace es el salto que lleva a él.
 */
static struct {
	uint16_t id;
	int orden;
	uint32_t off, palabras;
} trpCodigos[256];
static int trpNumCodigos = 0;
static uint32_t trpCodigoSigue = TRP_CODIGO_LO;

static uint32_t trpSalto(uint32_t desde, uint32_t hasta) { return 0x48000000u | ((hasta - desde) & 0x03fffffcu); }

static void trpCodigo(const trpTruco *t, const trpOrden *lista, int i, uint32_t off, bool hay) {
	const trpOrden *o = &lista[t->primera + i];
	int c = 0;
	if (!hay) return;
	while (c < trpNumCodigos && (trpCodigos[c].id != t->id || trpCodigos[c].orden != i)) c++;
	if (c == trpNumCodigos) {
		/* Donde no haya nada: un estado puede traer ahí el código de otro truco, con el procesador dentro */
		uint32_t libre = trpCodigoSigue;
		for (uint32_t d = libre; d < libre + o->valor * 4 && d < TRP_CODIGO_HI; d += 4)
			if (trpLee(d, 4) && trpLee(d, 4) != (d + 4 < libre + o->valor * 4 ? o[1 + (d - libre) / 4].valor : trpSalto(d, off + 4))) libre = d + 4;
		if (libre + o->valor * 4 > TRP_CODIGO_HI) libre = trpCodigoSigue;
		if (trpNumCodigos < 256 && libre + o->valor * 4 <= TRP_CODIGO_HI) {
			trpCodigoSigue = libre;
			trpCodigos[c].off = trpCodigoSigue;
			trpCodigos[c].palabras = o->valor;
			trpCodigoSigue += o->valor * 4;
			trpNumCodigos++;
		} else {
			/* Sin sitio: el de un truco que ya no está */
			for (c = 0; c < trpNumCodigos; c++) {
				bool vive = trpCodigos[c].palabras < o->valor;
				for (int k = 0; k < trpN[trpViva] && !vive; k++) vive = trpTrucos[trpViva][k].id == trpCodigos[c].id;
				if (!vive) break;
			}
			if (c == trpNumCodigos) return;
		}
		trpCodigos[c].id = t->id;
		trpCodigos[c].orden = i;
	}
	const uint32_t sitio = trpCodigos[c].off;
	bool cambia = false;
	for (uint32_t k = 0; k < o->valor; k++) {
		const uint32_t d = sitio + k * 4, v = k + 1 < o->valor ? o[1 + k].valor : trpSalto(d, off + 4);
		if (trpLee(d, 4) == v) continue;
		for (uint32_t j = 0; j < 4; j++) trpRam[d + j] = (uint8_t) (v >> (8 * (TRP_GRANDE ? 3 - j : j)));
		cambia = true;
	}
	if (cambia) puchi_cambia(sitio, o->valor * 4);
	trpEscribe(off, trpSalto(off, sitio), 4, t->id);
}
#endif

static bool trpEsCondicion(uint8_t op) { return op && strchr("enmgMGazbBR", op); }

static void trpCorre(const trpTruco *t, trpOrden *lista) {
	uint32_t puntero = 0;
	for (int i = 0; i < t->cuantas; i++) {
		trpOrden *o = &lista[t->primera + i];
		const uint32_t dir = o->puntero ? puntero + o->dir : o->dir;
		uint32_t off = 0;
		/* Un puntero sin poner no lleva a ningún sitio */
		const bool hay = !(o->puntero && !puntero) && puchi_sitio(dir, o->op == 'c' ? o->mascara : o->tam ? o->tam : 4, &off);
		switch (o->op) {
			case 'l':
			case 'L':
				puntero = hay ? trpLee(off, 4) : 0;
				break;
			case 'P':
				puntero = o->dir;
				break;
			case 'A':
				if (puntero) puntero += o->dir;
				break;
			case 'c': {
				uint32_t destino;
				if (hay && o->mascara && puchi_sitio(o->valor, o->mascara, &destino)) {
					/* Por trozos y desde una copia, por si se pisan */
					static uint8_t copia[4096];
					if (o->mascara > sizeof copia) break;
					memcpy(copia, trpRam + off, o->mascara);
					trpPon(destino, copia, o->mascara, t->id);
				}
				break;
			}
			case 'u':
				if (o->hecho || !hay) break;
				o->hecho = true;
				trpEscribe(off, o->valor, o->tam, t->id);
				break;
			case 'w':
				if (hay) trpEscribe(off, o->valor, o->tam, t->id);
				break;
			case 's':
				if (hay) trpEscribe(off, trpLee(off, o->tam) + o->valor, o->tam, t->id);
				break;
			case 'o':
				if (hay) trpEscribe(off, trpLee(off, o->tam) | o->valor, o->tam, t->id);
				break;
			case 'd':
				if (hay) trpEscribe(off, trpLee(off, o->tam) & o->valor, o->tam, t->id);
				break;
			case 'x':
				if (hay) trpEscribe(off, trpLee(off, o->tam) ^ o->valor, o->tam, t->id);
				break;
#ifdef TRP_CODIGO_LO
			case 'h':
				trpCodigo(t, lista, i, off, hay);
				i += (int) o->valor;
				break;
#endif
			default: {
				bool ok = false;
				if (o->op == 'b') ok = (puchi_botones() & o->valor) == o->valor;
				else if (o->op == 'B') ok = (puchi_botones() & o->valor) != o->valor;
				else if (o->op == 'R') ok = puntero >= o->dir && puntero < o->valor;
				else if (hay) {
					const uint32_t v = trpLee(off, o->tam) & ~o->mascara;
					const int32_t a = trpSigno(v, o->tam), b = trpSigno(o->valor, o->tam);
					switch (o->op) {
						case 'e': ok = v == o->valor; break;
						case 'n': ok = v != o->valor; break;
						case 'm': ok = v < o->valor; break;
						case 'g': ok = v > o->valor; break;
						case 'M': ok = a < b; break;
						case 'G': ok = a > b; break;
						case 'a': ok = (v & o->valor) != 0; break;
						case 'z': ok = (v & o->valor) == 0; break;
					}
				}
				if (!ok) i += (int) o->salto;
			}
		}
	}
}

/* ---- Lo que usa el envoltorio ---- */

/* La lista de la app empieza de nuevo. No cambia nada hasta trpCambia */
static void trpVaciar(void) {
	trpN[1 - trpViva] = trpO[1 - trpViva] = 0;
	trpPendiente = true;
}

/* Añade un truco a esa lista; entero o nada */
static bool trpPoner(const char *s) {
	const int k = 1 - trpViva;
	if (!trpPendiente || !s || !*s || trpN[k] >= TRP_TRUCOS) return false;
	trpTruco *t = &trpTrucos[k][trpN[k]];
	t->huella = trpSuma((const uint8_t *) s, strlen(s));
	t->primera = trpO[k];
	int n = trpO[k];
	while (*s) {
		if (n >= TRP_ORDENES) return false;
		trpOrden *o = &trpListas[k][n];
		memset(o, 0, sizeof *o);
		o->op = (uint8_t) s[0];
		if (!strchr("wusodxlLPAchi", s[0]) && !trpEsCondicion(o->op)) return false;
		if (s[1] != '0' && s[1] != '1' && s[1] != '2' && s[1] != '4') return false;
		o->tam = (uint8_t) (s[1] - '0');
		if (!o->tam && strchr("wusodxenmgMGaz", s[0])) return false;
		s += 2;
		if (*s == 'p') {
			o->puntero = true;
			s++;
		}
		uint32_t *campos[4] = {&o->dir, &o->valor, &o->mascara, &o->salto};
		for (int c = 0; c < 4 && *s == ':'; c++) {
			char *fin;
			*campos[c] = (uint32_t) strtoul(s + 1, &fin, 16);
			if (fin == s + 1) return false;
			s = fin;
		}
		if (*s && *s != ';') return false;
		if (*s) s++;
		if (o->op == 'L') o->puntero = true;
		if (o->tam && o->tam < 4) {
			const uint32_t bits = (1u << (8 * o->tam)) - 1;
			o->valor &= bits;
			o->mascara &= bits;
		}
		n++;
	}
	/* Ningún salto puede salirse del truco, ni lo de «h» pasar del final */
	for (int i = t->primera; i < n; i++) {
		const trpOrden *o = &trpListas[k][i];
		if ((trpEsCondicion(o->op) && o->salto > (uint32_t) (n - i - 1)) || (o->op == 'h' && (!o->valor || o->valor > (uint32_t) (n - i - 1)))) return false;
	}
	t->cuantas = n - trpO[k];
	if (!t->cuantas) return false;
	trpO[k] = n;
	trpN[k]++;
	return true;
}

/* La lista entera, un truco por línea */
static void trpLista(const char *texto) {
	trpVaciar();
	while (*texto) {
		const size_t n = strcspn(texto, "\n");
		char *uno = (char *) malloc(n + 1);
		if (!uno) return;
		memcpy(uno, texto, n);
		uno[n] = 0;
		trpPoner(uno);
		free(uno);
		texto += n + (texto[n] == '\n');
	}
}

/* Pone la lista de la app: deshace los trucos que ya no están y conserva lo apuntado de los que siguen */
static void trpCambia(void) {
	trpRam = puchi_ram(&trpRamTam);
	if (!trpPendiente || !trpRam) return;
	trpPendiente = false;
	const int k = 1 - trpViva;
	static bool siguen[65536];
	memset(siguen, 0, sizeof siguen);
	static bool usado[TRP_TRUCOS];
	memset(usado, 0, sizeof usado);
	for (int i = 0; i < trpN[k]; i++) {
		trpTruco *t = &trpTrucos[k][i];
		t->id = 0;
		for (int j = 0; j < trpN[trpViva] && !t->id; j++) {
			const trpTruco *v = &trpTrucos[trpViva][j];
			if (usado[j] || v->huella != t->huella || v->cuantas != t->cuantas) continue;
			usado[j] = true;
			t->id = v->id;
			for (int o = 0; o < t->cuantas; o++) trpListas[k][t->primera + o].hecho = trpListas[trpViva][v->primera + o].hecho;
		}
		if (t->id) siguen[t->id] = true;
	}
	trpDeshaz(siguen);
	/* Los nuevos, con un número que no use ninguno de los que siguen */
	for (int i = 0; i < trpN[k]; i++) {
		trpTruco *t = &trpTrucos[k][i];
		if (t->id) continue;
		do trpId++;
		while (!trpId || siguen[trpId]);
		t->id = trpId;
		siguen[trpId] = true;
	}
	trpViva = k;
}

static void trpPasada(void) {
	/* Lo primero, ver qué ha hecho el juego: quitar un truco justo cuando se carga otra parte también cuenta */
	trpVigila();
	trpEsperan();
	trpCambia();
	if (!trpN[trpViva]) return;
	if (trpEspera > 0) {
		trpEspera--;
		return;
	}
	trpPase++;
	for (int i = 0; i < trpN[trpViva]; i++) trpCorre(&trpTrucos[trpViva][i], trpListas[trpViva]);
	if (trpNumBytes > TRP_BYTES / 2) trpCompacta();
	if (trpVecinas) trpBuscaVecinas();
}

/* La memoria va a cambiar entera o ya lo ha hecho: lo apuntado no vale, y los de una sola vez se vuelven a escribir */
static void trpOlvida(bool encendida) {
	trpBorrarBytes();
	for (int i = 0; i < trpO[trpViva]; i++) trpListas[trpViva][i].hecho = false;
	trpEspera = encendida ? TRP_ESPERA : 0;
}

/* Antes de reiniciar la consola: la memoria, limpia, y a esperar */
static void trpReinicia(void) {
	trpCambia();
	if (!trpRam) return;
	trpDeshaz(NULL);
	trpOlvida(true);
}

/* ---- Lo de antes de los trucos, con el estado guardado ---- */

#define TRP_MAGIA "PUCHITR3"
#define TRP_PIE 16
#define TRP_ENTRADA 6
/* En el sitio de cada byte: es de una rutina, que se quita más tarde */
#define TRP_ES_RUTINA 0x80000000u

/* Con trpBuscaRutinas hecho: las que se quedan no van */
static bool trpPuesto(const trpByte *b) { return b->vivo && trpPalabras[b->palabra].rutina != TRP_SE_QUEDA && trpAntes(b) != b->valor && trpRam[b->off] == b->valor; }

/* Lo que ocupa; sin nada que deshacer, cero (el estado es el de siempre) */
static size_t trpTam(void) {
	trpCambia();
	size_t n = 0;
	if (trpRam && trpNumBytes) trpBuscaRutinas();
	trpMiraSuyas();
	for (int i = 0; trpRam && i < trpNumBytes; i++) n += trpPuesto(&trpBytes[i]);
	return n ? n * TRP_ENTRADA + TRP_PIE : 0;
}

static void trpGuardar(uint8_t *destino) {
	uint32_t n = 0;
	for (int i = 0; i < trpNumBytes; i++) {
		const trpByte *b = &trpBytes[i];
		if (!trpPuesto(b)) continue;
		uint8_t *e = destino + (size_t) n++ * TRP_ENTRADA;
		const uint32_t sitio = b->off | (b->tarde || trpPalabras[b->palabra].rutina ? TRP_ES_RUTINA : 0);
		memcpy(e, &sitio, 4);
		e[4] = b->valor;
		e[5] = trpAntes(b);
	}
	uint8_t *pie = destino + (size_t) n * TRP_ENTRADA;
	const uint32_t suma = trpSuma(destino, (size_t) n * TRP_ENTRADA);
	memcpy(pie, &n, 4);
	memcpy(pie + 4, &suma, 4);
	memcpy(pie + 8, TRP_MAGIA, 8);
}

/* Lo que ocupa lo de los trucos al final de un estado (cero si no lleva) */
static size_t trpBuscar(const uint8_t *origen, size_t tam) {
	uint32_t n, suma;
	if (tam < TRP_PIE || memcmp(origen + tam - 8, TRP_MAGIA, 8) != 0) return 0;
	memcpy(&n, origen + tam - TRP_PIE, 4);
	memcpy(&suma, origen + tam - TRP_PIE + 4, 4);
	if (!n || n > TRP_BYTES || (size_t) n * TRP_ENTRADA + TRP_PIE > tam) return 0;
	const size_t todo = (size_t) n * TRP_ENTRADA + TRP_PIE;
	return trpSuma(origen + tam - todo, (size_t) n * TRP_ENTRADA) == suma ? todo : 0;
}

/* Lo de un estado que el núcleo carga más tarde (PSP, antes de la primera imagen): se deshace cuando ya está en la memoria */
static uint8_t *trpAplazado = NULL;
static size_t trpAplazadoTam = 0;

/* Un byte de una rutina que venía en el estado: se queda ahí un rato, como al quitar su truco */
static void trpApunta(uint32_t off, uint8_t valor, uint8_t antes) {
	if (trpNumBytes >= TRP_BYTES || trpBusca(off)) return;
	const int palabra = trpPalabraDe(off & ~3u);
	uint32_t h = trpMezcla(off);
	while (trpSitioByte[h]) h = (h + 1) & (TRP_TABLA - 1);
	trpByte *b = &trpBytes[trpNumBytes];
	trpSitioByte[h] = (uint32_t) ++trpNumBytes;
	b->off = off;
	b->palabra = palabra;
	b->antes = b->otro = antes;
	b->valor = valor;
	b->dueno = 0;
	b->pase = 0;
	b->tarde = TRP_TARDE;
	b->vivo = trpTardan = trpVecinas = true;
}

/* Con el estado ya cargado: deshace lo que los trucos tenían escrito al guardarlo y pone los de ahora */
static void trpCargado(const uint8_t *lista, size_t tam) {
	uint8_t *anterior = trpAplazado;
	trpAplazado = NULL;
	trpRam = puchi_ram(&trpRamTam);
	if (!trpRam) {
		trpAplazado = (uint8_t *) malloc(tam ? tam : 1);
		if (trpAplazado && tam) memcpy(trpAplazado, lista, tam);
		trpAplazadoTam = tam;
		free(anterior);
		return;
	}
	trpOlvida(false);
	uint32_t desde = 0, hasta = 0;
	for (size_t i = 0; tam && i < (tam - TRP_PIE) / TRP_ENTRADA; i++) {
		const uint8_t *e = lista + i * TRP_ENTRADA;
		uint32_t off;
		memcpy(&off, e, 4);
		const bool rutina = (off & TRP_ES_RUTINA) != 0;
		off &= ~TRP_ES_RUTINA;
		if (off >= trpRamTam || trpRam[off] != e[4]) continue;
		if (rutina) {
			trpApunta(off, e[4], e[5]);
			continue;
		}
		trpRam[off] = e[5];
		if (hasta != off) {
			if (hasta > desde) puchi_cambia(desde, hasta - desde);
			desde = off;
		}
		hasta = off + 1;
	}
	if (hasta > desde) puchi_cambia(desde, hasta - desde);
	free(anterior);
	if (trpVecinas) trpBuscaVecinas();
	trpPasada();
}

/* Después de cada fotograma */
static void trpAplicar(void) {
	trpRam = puchi_ram(&trpRamTam);
	if (!trpRam) return;
	if (trpAplazado) trpCargado(trpAplazado, trpAplazadoTam);
	else trpPasada();
}
