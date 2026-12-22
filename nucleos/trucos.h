/*
 * Motor de trucos de la app (v0.84.0), para los núcleos que no tienen uno (FinalBurn Neo) o cuyo motor no
 * vale: el de Nintendo 64 y el de Saturn no deshacen lo escrito al quitar un truco, el de Saturn solo lee la
 * primera línea de cada código y para en la primera condición que no se cumple, y el del Mega CD tampoco
 * deshace. Se incluye en puente.c con -DPF_TRUCOS.
 *
 * El núcleo solo pone dos funciones, para leer y escribir la memoria de la consola (parches de cada uno):
 *   uint32_t puchi_leer(uint32_t dir, int tam);
 *   void puchi_escribir(uint32_t dir, uint32_t valor, int tam);
 * con tam 1, 2 o 4 y el valor como lo ve la consola (el byte alto en la primera dirección).
 *
 * La app traduce cada código (GameShark, Action Replay, ini de FinalBurn Neo) a órdenes sencillas
 * (src/lib/codigosTrucos.ts): «#» y órdenes separadas por «;», cada una letra, tamaño, dirección y valor en
 * hexadecimal, «w1:10E3B7:5». Letras:
 *   w  escribe el valor en cada fotograma
 *   u  lo escribe una sola vez (al ponerlo, al reiniciar la consola y al cargar un estado, v0.94.1)
 *   e, n, m, g  condición: igual, distinto, menor o mayor. Si no se cumple, se salta la orden siguiente que
 *               no sea condición
 *
 * Reglas, las mismas que en PlayStation (nucleos/psx_trucos.patch):
 * - lo que había antes se guarda la primera vez que el truco cambia la memoria de verdad;
 * - al quitarlos, del último al primero, se devuelve solo si la memoria sigue con el valor del truco y su
 *   condición se cumple;
 * - un estado guardado lleva al final lo que había antes de los trucos puestos, y al cargarlo se deshace lo
 *   que siga escrito: el estado vuelve como si no los hubiera tenido, y los puestos se vuelven a escribir.
 */
uint32_t puchi_leer(uint32_t dir, int tam);
void puchi_escribir(uint32_t dir, uint32_t valor, int tam);

#define TR_MAX 8192
/* Al encender la consola, los trucos esperan un segundo: el arranque usa esa memoria para otras cosas */
#define TR_ESPERA 60

struct orden_truco {
	uint32_t dir, valor, antes;
	uint8_t tipo, tam;
	bool capturado, hecho;
};

static struct orden_truco ordenes[TR_MAX];
static int nOrdenes = 0;
static int esperaTrucos = TR_ESPERA;

static bool trEsCondicion(uint8_t t) { return t == 'e' || t == 'n' || t == 'm' || t == 'g'; }

static bool trCumple(const struct orden_truco *o) {
	uint32_t v = puchi_leer(o->dir, o->tam);
	switch (o->tipo) {
		case 'e': return v == o->valor;
		case 'n': return v != o->valor;
		case 'm': return v < o->valor;
		default: return v > o->valor;
	}
}

/* Una orden de escritura: solo toca la memoria si cambia algo */
static void trEscribir(struct orden_truco *o) {
	uint32_t antes = puchi_leer(o->dir, o->tam);
	if (antes == o->valor) return;
	if (!o->capturado) {
		o->antes = antes;
		o->capturado = true;
	}
	puchi_escribir(o->dir, o->valor, o->tam);
}

/* Después de cada fotograma */
static void trAplicar(void) {
	if (!nOrdenes) return;
	if (esperaTrucos > 0) {
		esperaTrucos--;
		return;
	}
	bool falla = false;
	for (int i = 0; i < nOrdenes; i++) {
		struct orden_truco *o = &ordenes[i];
		if (trEsCondicion(o->tipo)) {
			if (!falla && !trCumple(o)) falla = true;
			continue;
		}
		if (falla) {
			falla = false;
			continue;
		}
		if (o->tipo == 'u') {
			if (o->hecho) continue;
			o->hecho = true;
		}
		trEscribir(o);
	}
}

/*
 * ¿Se cumplen las condiciones de la orden i para deshacerla? Si una lee lo que el truco escribe (D0 y 80 en
 * la misma dirección), se mira con el valor de antes puesto.
 */
static bool trCumpleParaDeshacer(int i) {
	struct orden_truco *o = &ordenes[i];
	bool ok = true;
	puchi_escribir(o->dir, o->antes, o->tam);
	for (int j = i - 1; j >= 0 && ok && trEsCondicion(ordenes[j].tipo); j--) ok = trCumple(&ordenes[j]);
	puchi_escribir(o->dir, o->valor, o->tam);
	return ok;
}

/*
 * Devuelve a la memoria lo de antes de los trucos, sin quitarlos. También antes de cargar un estado y de reiniciar
 * (v0.94.1): los que cambian la ROM (Neo Geo) no van en el estado, y al olvidar lo de antes ya no se podían quitar.
 */
static void trDeshacer(void) {
	for (int i = nOrdenes - 1; i >= 0; i--) {
		struct orden_truco *o = &ordenes[i];
		if (!o->capturado || puchi_leer(o->dir, o->tam) != o->valor) continue;
		if (i > 0 && trEsCondicion(ordenes[i - 1].tipo) && !trCumpleParaDeshacer(i)) continue;
		puchi_escribir(o->dir, o->antes, o->tam);
	}
}

static void trVaciar(void) {
	trDeshacer();
	nOrdenes = 0;
}

/*
 * La memoria ha cambiado entera (estado cargado o consola reiniciada): lo de antes ya no vale, y los de una sola
 * vez se vuelven a escribir (v0.94.1; al cargar un estado se quedaban sin efecto con el interruptor puesto)
 */
static void trOlvidar(bool encendida) {
	for (int i = 0; i < nOrdenes; i++) ordenes[i].capturado = ordenes[i].hecho = false;
	esperaTrucos = encendida ? TR_ESPERA : 0;
}

/* Añade las órdenes de un truco; todas o ninguna */
static bool trPoner(const char *s) {
	int n = nOrdenes;
	while (*s) {
		if (n >= TR_MAX) return false;
		struct orden_truco *o = &ordenes[n];
		char tipo = s[0], tam = s[1];
		if ((tipo != 'w' && tipo != 'u' && !trEsCondicion(tipo)) || (tam != '1' && tam != '2' && tam != '4') || s[2] != ':') return false;
		char *fin;
		uint32_t dir = strtoul(s + 3, &fin, 16);
		if (*fin != ':') return false;
		uint32_t valor = strtoul(fin + 1, &fin, 16);
		if (*fin && *fin != ';') return false;
		o->tipo = tipo;
		o->tam = tam - '0';
		o->dir = dir;
		o->valor = o->tam == 4 ? valor : valor & ((1u << (8 * o->tam)) - 1);
		o->capturado = o->hecho = false;
		n++;
		s = *fin ? fin + 1 : fin;
	}
	/* Una condición suelta al final no se queda para el truco siguiente */
	while (n > nOrdenes && trEsCondicion(ordenes[n - 1].tipo)) n--;
	nOrdenes = n;
	return true;
}

/* ---- Lo de antes de los trucos, detrás del estado guardado ---- */

#define TR_MAGIA "PUCHITR2"
#define TR_PIE 16
#define TR_ENTRADA 16

static uint32_t trSuma(const uint8_t *p, size_t n) {
	uint32_t h = 2166136261u;
	for (size_t i = 0; i < n; i++) h = (h ^ p[i]) * 16777619u;
	return h;
}

static size_t trCapturadas(void) {
	size_t n = 0;
	for (int i = 0; i < nOrdenes; i++) n += ordenes[i].capturado;
	return n;
}

/* Lo que ocupa detrás del estado; sin nada que deshacer, cero (el estado es el de siempre) */
static size_t trTam(void) {
	size_t n = trCapturadas();
	return n ? n * TR_ENTRADA + TR_PIE : 0;
}

static void trGuardar(uint8_t *destino) {
	uint32_t n = 0;
	for (int i = 0; i < nOrdenes; i++) {
		struct orden_truco *o = &ordenes[i];
		if (!o->capturado) continue;
		memcpy(destino + n * TR_ENTRADA, (uint32_t[4]){o->dir, o->valor, o->antes, o->tam}, TR_ENTRADA);
		n++;
	}
	uint8_t *pie = destino + n * TR_ENTRADA;
	uint32_t suma = trSuma(destino, n * TR_ENTRADA);
	memcpy(pie, &n, 4);
	memcpy(pie + 4, &suma, 4);
	memcpy(pie + 8, TR_MAGIA, 8);
}

/* Lo que ocupa lo de los trucos al final de un estado (cero si no lleva) */
static size_t trBuscar(const uint8_t *origen, size_t tam) {
	uint32_t n, suma;
	if (tam < TR_PIE || memcmp(origen + tam - 8, TR_MAGIA, 8) != 0) return 0;
	memcpy(&n, origen + tam - TR_PIE, 4);
	memcpy(&suma, origen + tam - TR_PIE + 4, 4);
	if (!n || n > TR_MAX || (size_t) n * TR_ENTRADA + TR_PIE > tam) return 0;
	return trSuma(origen + tam - TR_PIE - n * TR_ENTRADA, n * TR_ENTRADA) == suma ? n * TR_ENTRADA + TR_PIE : 0;
}

/* Con el estado ya cargado: deshace, del último al primero, lo que los trucos tenían escrito */
static void trCargado(const uint8_t *lista, size_t tam) {
	trOlvidar(false);
	for (size_t i = tam ? (tam - TR_PIE) / TR_ENTRADA : 0; i-- > 0;) {
		uint32_t e[4];
		memcpy(e, lista + i * TR_ENTRADA, TR_ENTRADA);
		if ((e[3] == 1 || e[3] == 2 || e[3] == 4) && puchi_leer(e[0], e[3]) == e[1]) puchi_escribir(e[0], e[2], e[3]);
	}
	/* Los puestos ahora, ya escritos sobre el valor de verdad, como estaban al guardar */
	trAplicar();
}
