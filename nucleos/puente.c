/*
 * Puente entre un núcleo libretro y la app.
 *
 * Es el mismo para todos los núcleos (mGBA hoy, Snes9x en la fase 2): implementa
 * la parte del «frontend» de libretro que necesita la app y expone funciones
 * sencillas que JavaScript llama con ccall o directamente (_pf_*).
 *
 * Todo corre en un solo hilo, sin SharedArrayBuffer, para que funcione en
 * GitHub Pages (que no permite las cabeceras COOP y COEP).
 */
#include <emscripten.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "libretro.h"

#define MAX_OPCIONES 64
#define MAX_MUESTRAS 16384 /* pares estéreo por fotograma, con margen */

static uint32_t *video = NULL;   /* RGBA, ancho x alto */
static unsigned videoAncho = 0, videoAlto = 0, videoCapacidad = 0;
static bool videoNuevo = false;
static enum retro_pixel_format formato = RETRO_PIXEL_FORMAT_0RGB1555;

static int16_t audio[MAX_MUESTRAS * 2];
static size_t muestras = 0;

static uint32_t botones = 0;
/* Pantalla táctil (Nintendo DS): coordenadas de libretro, de -0x8000 a 0x7FFF sobre toda la imagen */
static int16_t punteroX = 0, punteroY = 0;
static bool punteroPulsado = false;

static struct retro_system_av_info av;
static bool avCambiado = false;

static char *claves[MAX_OPCIONES];
static char *valores[MAX_OPCIONES];
static int numOpciones = 0;
static bool opcionesCambiadas = false;

static void *juego = NULL;
static char rutaJuego[256];

/* Palancas analógicas (Nintendo 64, v0.32.0): izquierda (la palanca) y derecha (los botones C) */
static int16_t analogico[2][2];
#ifdef PF_GATILLOS
/* Gatillos analógicos (Dreamcast, v0.87.0): L2 y R2, de 0 a 0x7FFF */
static int16_t gatillos[2];
#endif

#ifdef PF_GL
/*
 * Dibujo con la tarjeta gráfica (v0.32.0, Nintendo 64). El núcleo pide un contexto OpenGL ES 3 y
 * pinta en él; aquí es un WebGL 2 sobre el lienzo que la app deja en specialHTMLTargets['!lienzo']
 * (un OffscreenCanvas del hilo del motor). La imagen se queda en el lienzo: la app la recoge.
 */
#include <emscripten/html5.h>
static struct retro_hw_render_callback hw;
static bool hwPedido = false;
static EMSCRIPTEN_WEBGL_CONTEXT_HANDLE contextoGL = 0;
/* Sin contexto al cargar (v0.36.0): el emulador no llegó a arrancar y retro_deinit lo arrancaría */
static bool sinContexto = false;

#ifdef PF_MEJORA_MARCO
static uintptr_t framebufferActual(void);
#else
static uintptr_t framebufferActual(void) { return 0; }
#endif
static retro_proc_address_t procesoGL(const char *nombre) { return (retro_proc_address_t) emscripten_webgl_get_proc_address(nombre); }

static bool crearContextoGL(void) {
	EmscriptenWebGLContextAttributes a;
	emscripten_webgl_init_context_attributes(&a);
	a.majorVersion = 2;
	a.minorVersion = 0;
	a.alpha = false;
	a.depth = hw.depth;
	a.stencil = hw.stencil;
	a.antialias = false;
	a.premultipliedAlpha = false;
	a.preserveDrawingBuffer = false;
	contextoGL = emscripten_webgl_create_context("!lienzo", &a);
	if (contextoGL <= 0) {
		fprintf(stderr, "[puente] sin WebGL 2 (%d)\n", (int) contextoGL);
		return false;
	}
	emscripten_webgl_make_context_current(contextoGL);
	if (hw.context_reset) {
		hw.context_reset();
	}
	return true;
}

#ifdef PF_MEJORA
/*
 * «Mejorar imagen» (v0.154.0, Nintendo 64): los filtros de nucleos/mejora/mejora.js, los mismos de PlayStation 2 y
 * GameCube. El núcleo dibuja su imagen terminada en el lienzo, como siempre; al acabar se copia a una textura y los
 * filtros la pasan al lienzo, que con el escalado mide lo que la pantalla (la imagen del núcleo queda en su esquina
 * de abajo a la izquierda). Quien lleva la cuenta de cómo está el contexto es la capa de lotes del núcleo
 * (nucleos/n64/PuchiGlN64.h): se vacía antes y se le dice cómo queda después. Sin los lotes nadie lleva esa cuenta
 * y no hay mejora.
 *
 * Con PF_MEJORA_MARCO (PSP, v0.177.0, y Nintendo 3DS, v0.188.0), el núcleo sabe dibujar su imagen terminada en otro framebuffer: se le da el de los
 * filtros cuando lo pide y no hay copia. El contexto lo pone al día él mismo al empezar cada imagen.
 */
extern int puchi_mejora_antes(int modo, int w, int h, int sw, int sh);
extern void puchi_mejora_pasar(float fuerza, float baja);
#ifndef PF_MEJORA_MARCO
extern int puchi_mejora_del_lienzo(void);
extern int puchi_gl_activo;
extern void puchi_gl_vaciar(void);
extern void puchi_gl_tras_mejora(void);
extern void puchi_gl_olvidar(void);
#endif
/* La nitidez con FSR, la misma que en PlayStation 2 */
#define MEJORA_NITIDEZ 0.7f
/* Lo que pide la app: 0, nada; 1, bordes; 2, además escalada a esa medida */
static int mejoraModo = 0, mejoraAncho = 0, mejoraAlto = 0;
/* Lo que mide el lienzo sin la mejora, que es lo que mide la imagen del núcleo */
static int lienzoAncho = 0, lienzoAlto = 0;
/* El fotograma en marcha se ha preparado con la mejora */
static bool mejoraPuesta = false;

EMSCRIPTEN_KEEPALIVE
void pf_mejora(int modo, int ancho, int alto) {
#ifndef PF_MEJORA_MARCO
	if (modo != mejoraModo || ancho != mejoraAncho || alto != mejoraAlto) {
		/* La imagen siguiente se dibuja aunque sea la misma: el núcleo se salta las repetidas, y esta va a otra medida */
		puchi_gl_olvidar();
	}
#endif
	mejoraModo = modo;
	mejoraAncho = ancho;
	mejoraAlto = alto;
}

/* Cómo se ha hecho la última imagen: 0, el modo; 1 y 2, lo que mide la imagen del núcleo */
EMSCRIPTEN_KEEPALIVE
int pf_mejora_dato(int cual) {
	return cual == 0 ? (mejoraPuesta ? mejoraModo : 0) : cual == 1 ? lienzoAncho : lienzoAlto;
}

#ifdef PF_ZONAS
/*
 * Nintendo 3DS (v0.189.0): el núcleo coloca él mismo sus dos pantallas en el lienzo. Los filtros se le hacen a la principal, en su
 * zona, y la otra la pinta el núcleo después, tal cual: así no pierde puntos y sus textos se leen
 */
extern void puchi_mejora_zona(int x, int y, int w, int h, int cw, int ch);
/* Lo que pide la app: 0, el modo; 1 y 2, la medida de las dos pantallas juntas */
int puchi_pedida(int i) { return i == 0 ? mejoraModo : i == 1 ? mejoraAncho : mejoraAlto; }
/* La principal mide pw x ph y va a esa zona del lienzo, que mide cw x ch; bw y bh, la imagen a la resolución elegida.
   Devuelve el framebuffer donde pintarla, o 0 si va al lienzo directamente */
int puchi_zonas(int pw, int ph, int x, int y, int w, int h, int cw, int ch, int bw, int bh) {
	lienzoAncho = bw;
	lienzoAlto = bh;
	puchi_mejora_zona(x, y, w, h, cw, ch);
	int marco = puchi_mejora_antes(mejoraModo, pw, ph, w, h);
	mejoraPuesta = marco != 0;
	return marco;
}
void puchi_zonas_pasar(void) { puchi_mejora_pasar(MEJORA_NITIDEZ, 0); }
/* La principal no hace falta pintarla antes: los filtros la leen girada de su textura (v0.202.0). 0, no se puede */
extern int puchi_mejora_girada(unsigned textura, float gx, float gy, float gw, float gh);
int puchi_zonas_girada(unsigned textura, float gx, float gy, float gw, float gh) { return puchi_mejora_girada(textura, gx, gy, gw, gh); }
static uintptr_t framebufferActual(void) { return 0; }
static void mejoraAntes(void) {}
static bool mejoraDespues(void) { return true; }
#elif defined(PF_MEJORA_MARCO)
/* Lo pide el núcleo antes de cada imagen: el lienzo, a la medida que toca (la resolución también cambia en marcha) */
static uintptr_t framebufferActual(void) {
	if (contextoGL <= 0 || av.geometry.base_width <= 0) {
		return 0;
	}
	lienzoAncho = av.geometry.base_width;
	lienzoAlto = av.geometry.base_height;
	int marco = puchi_mejora_antes(mejoraModo, lienzoAncho, lienzoAlto, mejoraAncho, mejoraAlto);
	mejoraPuesta = marco != 0;
	return marco;
}

static void mejoraAntes(void) {}

static bool mejoraDespues(void) {
	if (mejoraPuesta) {
		puchi_mejora_pasar(MEJORA_NITIDEZ, 0);
	}
	return true;
}
#else
/* Antes de cada fotograma: el lienzo y las texturas de los filtros, a la medida del modo */
static void mejoraAntes(void) {
	int modo = (contextoGL > 0 && puchi_gl_activo) ? mejoraModo : 0;
	if (!modo && !mejoraPuesta) {
		return;
	}
	if (!lienzoAncho) {
		emscripten_webgl_get_drawing_buffer_size(contextoGL, &lienzoAncho, &lienzoAlto);
	}
	if (lienzoAncho <= 0 || lienzoAlto <= 0) {
		lienzoAncho = lienzoAlto = 0;
		return;
	}
	mejoraPuesta = puchi_mejora_antes(modo, lienzoAncho, lienzoAlto, mejoraAncho, mejoraAlto) != 0;
}

/* Con la imagen del núcleo ya en el lienzo: de ahí a los filtros y de vuelta al lienzo. Devuelve si la imagen del
   lienzo se puede enseñar: si la copia falla, se queda sin filtrar en una esquina y la siguiente ya va sin mejora */
static bool mejoraDespues(void) {
	if (!mejoraPuesta) {
		return true;
	}
	puchi_gl_vaciar();
	int copiada = puchi_mejora_del_lienzo();
	if (!copiada) {
		return true;
	}
	if (copiada > 0) {
		puchi_mejora_pasar(MEJORA_NITIDEZ, 0);
	} else {
		puchi_gl_olvidar();
	}
	puchi_gl_tras_mejora();
	return copiada > 0;
}
#endif
#endif
#endif

/*
 * Control de discos (v0.38.0, PlayStation con varios discos): el núcleo da sus funciones para
 * expulsar, elegir y meter un disco. Con la versión antigua de la interfaz (sin la parte «ext»)
 * valen las mismas cinco primeras.
 */
static struct retro_disk_control_callback discos;
static bool hayDiscos = false;
/* La versión nueva añade, entre otras, elegir el disco con el que se arranca (antes de cargar) */
static retro_set_initial_image_t discoInicial = NULL;

/* La imagen del último fotograma está en el lienzo de WebGL y no en `video` */
static bool imagenGL = false;

/*
 * Resultado de la última llamada (v0.32.0). Con las fibras de Asyncify (Nintendo 64), una función que
 * cambia de corrutina por el camino (retro_run, retro_serialize) devuelve a JavaScript un valor que no
 * es el suyo: la app lo lee después con pf_resultado.
 */
static int resultado = 0;

/*
 * Trucos con el motor de la app. PSP y Dreamcast (v0.181.0), con el de programas (trucos_prog.h): el núcleo da su RAM y dice qué
 * código deja de valer. Las demás, con el de siempre (trucos.h).
 */
#ifdef PF_TRUCOS_PROG
#define PF_TRUCOS
uint8_t *puchi_trucos_ram(uint32_t *tam);
bool puchi_trucos_sitio(uint32_t dir, uint32_t tam, uint32_t *off);
void puchi_trucos_cambia(uint32_t off, uint32_t tam);
uint32_t puchi_trucos_botones(void);
#include "trucos_prog.h"
static uint8_t *puchi_ram(uint32_t *tam) { return puchi_trucos_ram(tam); }
static bool puchi_sitio(uint32_t dir, uint32_t tam, uint32_t *off) { return puchi_trucos_sitio(dir, tam, off); }
static void puchi_cambia(uint32_t off, uint32_t tam) { puchi_trucos_cambia(off, tam); }
static uint32_t puchi_botones(void) { return puchi_trucos_botones(); }
/* j y jal de la PSP. La Dreamcast salta con un puntero, que ya se mira aparte */
static uint32_t puchi_salto(uint32_t off, uint32_t instr) { return (void) off, (instr >> 27) == 1 ? (instr & 0x3ffffff) << 2 : 0; }
static void trVaciar(void) { trpVaciar(); }
static bool trPoner(const char *s) { return trpPoner(s); }
static void trAplicar(void) { trpAplicar(); }
static size_t trTam(void) { return trpTam(); }
static void trGuardar(uint8_t *destino) { trpGuardar(destino); }
static size_t trBuscar(const uint8_t *origen, size_t tam) { return trpBuscar(origen, tam); }
static void trCargado(const uint8_t *lista, size_t tam) { trpCargado(lista, tam); }
#elif defined(PF_TRUCOS)
#include "trucos.h"
#endif

/* ---- Registro ---- */

/*
 * Código del disco (v0.51.0): PCSX ReARMed escribe en su registro «CD-ROM ID: SLES02965» al cargar.
 * Se guarda para que la app sepa la versión exacta del juego (región e idioma) y elija sus trucos.
 */
static char idDisco[16] = "";

EMSCRIPTEN_KEEPALIVE const char *pf_id_disco(void) { return idDisco; }

static void registro(enum retro_log_level nivel, const char *fmt, ...) {
	if (nivel < RETRO_LOG_INFO) {
		return;
	}
	char texto[512];
	va_list args;
	va_start(args, fmt);
	vsnprintf(texto, sizeof(texto), fmt, args);
	va_end(args);
	const char *prefijo = "CD-ROM ID: ";
	if (strncmp(texto, prefijo, strlen(prefijo)) == 0) {
		size_t n = 0;
		for (const char *c = texto + strlen(prefijo); *c && *c != '\n' && n < sizeof(idDisco) - 1; ++c) idDisco[n++] = *c;
		idDisco[n] = 0;
	}
	if (nivel < RETRO_LOG_WARN) {
		return;
	}
	fprintf(stderr, "[núcleo] %s", texto);
}

/* ---- Opciones del núcleo ---- */

static const char *buscarOpcion(const char *clave) {
	for (int i = 0; i < numOpciones; ++i) {
		if (strcmp(claves[i], clave) == 0) {
			return valores[i];
		}
	}
	return NULL;
}

EMSCRIPTEN_KEEPALIVE
void pf_opcion(const char *clave, const char *valor) {
	for (int i = 0; i < numOpciones; ++i) {
		if (strcmp(claves[i], clave) == 0) {
			free(valores[i]);
			valores[i] = strdup(valor);
			opcionesCambiadas = true;
			return;
		}
	}
	if (numOpciones < MAX_OPCIONES) {
		claves[numOpciones] = strdup(clave);
		valores[numOpciones] = strdup(valor);
		++numOpciones;
		opcionesCambiadas = true;
	}
}

/* Opción con el formato antiguo «Descripción; valor1|valor2»: si la app no la
 * ha fijado, se toma el primer valor, que es el predeterminado. */
static void opcionPredeterminada(const struct retro_variable *v) {
	if (buscarOpcion(v->key)) {
		return;
	}
	const char *p = strchr(v->value, ';');
	if (!p) {
		return;
	}
	++p;
	while (*p == ' ') {
		++p;
	}
	const char *fin = strchr(p, '|');
	size_t largo = fin ? (size_t) (fin - p) : strlen(p);
	char valor[128];
	if (largo >= sizeof(valor)) {
		largo = sizeof(valor) - 1;
	}
	memcpy(valor, p, largo);
	valor[largo] = '\0';
	pf_opcion(v->key, valor);
}

/* ---- Llamadas del núcleo ---- */

/*
 * Fotogramas sin dibujar (v0.92.0, Neo Geo): al adelantar la imagen para la tele, los que se repiten tras tocar
 * un botón no se ven. El núcleo hace el fotograma entero (procesadores y sonido) y solo se ahorra el dibujo.
 */
#ifdef PF_SALTAR
static bool saltarImagen = false;
EMSCRIPTEN_KEEPALIVE void pf_saltar(int si) { saltarImagen = si != 0; }
#endif

/* Nintendo DS (v0.157.0): 1, el fotograma que viene no se va a enseñar; 2, el siguiente a ese tampoco (melonds_dibujo.patch) */
#ifdef PF_SALTAR_DS
extern void puchi_ds_saltar(int si);
EMSCRIPTEN_KEEPALIVE void pf_saltar(int si) { puchi_ds_saltar(si); }
#endif

static bool entorno(unsigned cmd, void *datos) {
	switch (cmd) {
	case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
	case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
		*(const char **) datos = "/sistema";
		return true;
	case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: {
		enum retro_pixel_format f = *(const enum retro_pixel_format *) datos;
		if (f == RETRO_PIXEL_FORMAT_RGB565 || f == RETRO_PIXEL_FORMAT_XRGB8888 || f == RETRO_PIXEL_FORMAT_0RGB1555) {
			formato = f;
			return true;
		}
		return false;
	}
	case RETRO_ENVIRONMENT_GET_VARIABLE: {
		struct retro_variable *v = (struct retro_variable *) datos;
		v->value = buscarOpcion(v->key);
		return v->value != NULL;
	}
	case RETRO_ENVIRONMENT_SET_VARIABLES: {
		const struct retro_variable *v = (const struct retro_variable *) datos;
		for (; v && v->key; ++v) {
			opcionPredeterminada(v);
		}
		return true;
	}
	case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
		*(bool *) datos = opcionesCambiadas;
		opcionesCambiadas = false;
		return true;
	case RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION:
		/* 0: el núcleo usa SET_VARIABLES, el formato más sencillo. */
		*(unsigned *) datos = 0;
		return true;
	case RETRO_ENVIRONMENT_GET_LOG_INTERFACE:
		((struct retro_log_callback *) datos)->log = registro;
		return true;
	case RETRO_ENVIRONMENT_GET_CAN_DUPE:
		*(bool *) datos = true;
		return true;
	case RETRO_ENVIRONMENT_GET_INPUT_BITMASKS:
		return true;
#ifdef PF_SALTAR
	case RETRO_ENVIRONMENT_GET_AUDIO_VIDEO_ENABLE:
		/* Con el bit 4 puesto, FinalBurn Neo guarda los estados igual que cuando no se le contestaba */
		*(int *) datos = saltarImagen ? 2 | 4 : 1 | 2 | 4;
		return true;
#endif
	case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO:
		av = *(const struct retro_system_av_info *) datos;
		avCambiado = true;
		return true;
	case RETRO_ENVIRONMENT_SET_GEOMETRY:
		av.geometry = *(const struct retro_game_geometry *) datos;
		avCambiado = true;
		return true;
#ifdef PF_GL
	case RETRO_ENVIRONMENT_SET_HW_RENDER: {
		struct retro_hw_render_callback *cb = (struct retro_hw_render_callback *) datos;
		if (cb->context_type != RETRO_HW_CONTEXT_OPENGLES3 && cb->context_type != RETRO_HW_CONTEXT_OPENGLES2 &&
		    cb->context_type != RETRO_HW_CONTEXT_OPENGLES_VERSION) {
			return false;
		}
		cb->get_current_framebuffer = framebufferActual;
		cb->get_proc_address = procesoGL;
		hw = *cb;
		hwPedido = true;
		return true;
	}
	case RETRO_ENVIRONMENT_GET_PREFERRED_HW_RENDER:
		*(unsigned *) datos = RETRO_HW_CONTEXT_OPENGLES3;
		return true;
#endif
	case RETRO_ENVIRONMENT_SET_DISK_CONTROL_INTERFACE:
		discos = *(const struct retro_disk_control_callback *) datos;
		hayDiscos = true;
		return true;
	case RETRO_ENVIRONMENT_GET_DISK_CONTROL_INTERFACE_VERSION:
		*(unsigned *) datos = 1;
		return true;
	case RETRO_ENVIRONMENT_SET_DISK_CONTROL_EXT_INTERFACE: {
		const struct retro_disk_control_ext_callback *ext = (const struct retro_disk_control_ext_callback *) datos;
		discos.set_eject_state = ext->set_eject_state;
		discos.get_eject_state = ext->get_eject_state;
		discos.get_image_index = ext->get_image_index;
		discos.set_image_index = ext->set_image_index;
		discos.get_num_images = ext->get_num_images;
		discos.replace_image_index = ext->replace_image_index;
		discos.add_image_index = ext->add_image_index;
		discoInicial = ext->set_initial_image;
		hayDiscos = true;
		return true;
	}
	case RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS:
	case RETRO_ENVIRONMENT_SET_MEMORY_MAPS:
	case RETRO_ENVIRONMENT_SET_SUPPORT_ACHIEVEMENTS:
	case RETRO_ENVIRONMENT_SET_CONTROLLER_INFO:
	case RETRO_ENVIRONMENT_SET_SUBSYSTEM_INFO:
	case RETRO_ENVIRONMENT_SET_PERFORMANCE_LEVEL:
		return true;
	default:
		return false;
	}
}

/* Sin memoria (v0.43.0), malloc devuelve NULL: entonces se conserva el búfer de antes y el
 * fotograma no se convierte (devuelve false), en lugar de escribirlo desde la dirección 0 encima de
 * los datos del núcleo. */
static bool asegurarVideo(unsigned ancho, unsigned alto) {
	unsigned necesario = ancho * alto;
	if (necesario > videoCapacidad) {
		uint32_t *nuevo = (uint32_t *) malloc(necesario * sizeof(uint32_t));
		if (!nuevo) {
			return false;
		}
		free(video);
		video = nuevo;
		videoCapacidad = necesario;
	}
	videoAncho = ancho;
	videoAlto = alto;
	return true;
}

/* Convierte el fotograma del núcleo a RGBA (bytes R, G, B, A en memoria). */
static void refrescarVideo(const void *datos, unsigned ancho, unsigned alto, size_t paso) {
	if (!datos) {
		return; /* fotograma repetido */
	}
	if (datos == RETRO_HW_FRAME_BUFFER_VALID) {
		/* Pintado con la tarjeta gráfica: la imagen está en el lienzo */
#ifdef PF_MEJORA
		if (!mejoraDespues()) {
			return;
		}
#endif
		videoAncho = ancho;
		videoAlto = alto;
		imagenGL = true;
		videoNuevo = true;
		return;
	}
	if (!asegurarVideo(ancho, alto)) {
		return; /* sin memoria para el fotograma: se queda el anterior */
	}
	uint32_t *destino = video;
	if (formato == RETRO_PIXEL_FORMAT_XRGB8888) {
		for (unsigned y = 0; y < alto; ++y) {
			const uint32_t *fila = (const uint32_t *) ((const uint8_t *) datos + y * paso);
			for (unsigned x = 0; x < ancho; ++x) {
				uint32_t p = fila[x];
				*destino++ = 0xFF000000u | ((p & 0xFF) << 16) | (p & 0xFF00) | ((p >> 16) & 0xFF);
			}
		}
	} else if (formato == RETRO_PIXEL_FORMAT_RGB565) {
		for (unsigned y = 0; y < alto; ++y) {
			const uint16_t *fila = (const uint16_t *) ((const uint8_t *) datos + y * paso);
			for (unsigned x = 0; x < ancho; ++x) {
				uint16_t p = fila[x];
				uint32_t r = (p >> 11) & 0x1F, g = (p >> 5) & 0x3F, b = p & 0x1F;
				r = (r << 3) | (r >> 2);
				g = (g << 2) | (g >> 4);
				b = (b << 3) | (b >> 2);
				*destino++ = 0xFF000000u | (b << 16) | (g << 8) | r;
			}
		}
	} else {
		for (unsigned y = 0; y < alto; ++y) {
			const uint16_t *fila = (const uint16_t *) ((const uint8_t *) datos + y * paso);
			for (unsigned x = 0; x < ancho; ++x) {
				uint16_t p = fila[x];
				uint32_t r = (p >> 10) & 0x1F, g = (p >> 5) & 0x1F, b = p & 0x1F;
				r = (r << 3) | (r >> 2);
				g = (g << 3) | (g >> 2);
				b = (b << 3) | (b >> 2);
				*destino++ = 0xFF000000u | (b << 16) | (g << 8) | r;
			}
		}
	}
	videoNuevo = true;
}

static void muestraAudio(int16_t izquierda, int16_t derecha) {
	if (muestras < MAX_MUESTRAS) {
		audio[muestras * 2] = izquierda;
		audio[muestras * 2 + 1] = derecha;
		++muestras;
	}
}

static size_t loteAudio(const int16_t *datos, size_t pares) {
	size_t caben = MAX_MUESTRAS - muestras;
	size_t n = pares < caben ? pares : caben;
	memcpy(&audio[muestras * 2], datos, n * 2 * sizeof(int16_t));
	muestras += n;
	return pares;
}

static void sondearMandos(void) {}

static int16_t estadoMando(unsigned puerto, unsigned dispositivo, unsigned indice, unsigned id) {
	(void) indice;
	if (puerto != 0) {
		return 0;
	}
	if ((dispositivo & RETRO_DEVICE_MASK) == RETRO_DEVICE_POINTER) {
		switch (id) {
		case RETRO_DEVICE_ID_POINTER_X: return punteroX;
		case RETRO_DEVICE_ID_POINTER_Y: return punteroY;
		case RETRO_DEVICE_ID_POINTER_PRESSED: return punteroPulsado ? 1 : 0;
		case RETRO_DEVICE_ID_POINTER_COUNT: return punteroPulsado ? 1 : 0;
		default: return 0;
		}
	}
	if ((dispositivo & RETRO_DEVICE_MASK) == RETRO_DEVICE_ANALOG) {
#ifdef PF_GATILLOS
		if (indice == RETRO_DEVICE_INDEX_ANALOG_BUTTON) {
			return id == RETRO_DEVICE_ID_JOYPAD_L2 ? gatillos[0] : id == RETRO_DEVICE_ID_JOYPAD_R2 ? gatillos[1] : 0;
		}
#endif
		if (indice > RETRO_DEVICE_INDEX_ANALOG_RIGHT || id > RETRO_DEVICE_ID_ANALOG_Y) {
			return 0;
		}
		return analogico[indice][id];
	}
	if ((dispositivo & RETRO_DEVICE_MASK) != RETRO_DEVICE_JOYPAD) {
		return 0;
	}
	if (id == RETRO_DEVICE_ID_JOYPAD_MASK) {
		return (int16_t) botones;
	}
	return (botones >> id) & 1;
}

/* ---- Funciones para la app ---- */

EMSCRIPTEN_KEEPALIVE
void pf_iniciar(void) {
	retro_set_environment(entorno);
	retro_set_video_refresh(refrescarVideo);
	retro_set_audio_sample(muestraAudio);
	retro_set_audio_sample_batch(loteAudio);
	retro_set_input_poll(sondearMandos);
	retro_set_input_state(estadoMando);
	retro_init();
}

/* Carga una ROM que la app ha copiado en la memoria del módulo. La extensión
 * («gba», «gb», «gbc», «sfc») ayuda a los núcleos que la miran. */
static bool cargarJuego(struct retro_game_info *juegoInfo);

EMSCRIPTEN_KEEPALIVE
bool pf_cargar(void *datos, size_t tam, const char *extension) {
	snprintf(rutaJuego, sizeof(rutaJuego), "/juego.%s", extension);
	struct retro_system_info info;
	memset(&info, 0, sizeof(info));
	retro_get_system_info(&info);

	struct retro_game_info juegoInfo;
	memset(&juegoInfo, 0, sizeof(juegoInfo));
	juegoInfo.path = rutaJuego;
	juegoInfo.data = datos;
	juegoInfo.size = tam;
	juego = datos;
	/* Algunos núcleos (FCEUmm) leen el juego desde su ruta: se deja también como fichero */
	if (info.need_fullpath) {
		FILE *f = fopen(rutaJuego, "wb");
		if (f) {
			fwrite(datos, 1, tam, f);
			fclose(f);
		}
	}
	return cargarJuego(&juegoInfo);
}

/*
 * Carga un juego que ya está en el sistema de ficheros del módulo (v0.37.0, PlayStation): los discos
 * pesan cientos de megas y no se copian a la memoria; el núcleo los lee por su ruta, sector a sector,
 * desde los ficheros que la app monta (WORKERFS, en el hilo del motor).
 */
EMSCRIPTEN_KEEPALIVE
bool pf_cargar_ruta(const char *ruta) {
	snprintf(rutaJuego, sizeof(rutaJuego), "%s", ruta);
	struct retro_game_info juegoInfo;
	memset(&juegoInfo, 0, sizeof(juegoInfo));
	juegoInfo.path = rutaJuego;
	juego = NULL;
	return cargarJuego(&juegoInfo);
}

static bool cargarJuego(struct retro_game_info *juegoInfo) {
	resultado = 0;
	if (!retro_load_game(juegoInfo)) {
		return false;
	}
#ifdef PF_GL
	if (hwPedido && !crearContextoGL()) {
		sinContexto = true;
		return false;
	}
	/* Nintendo 64 (v0.36.0): el núcleo copia la ROM a su memoria al cargar y no la vuelve a leer, así
	   que la copia del puente sobra (hasta 64 MB de memoria del módulo, que nunca se devuelve) */
	if (hwPedido) {
		free(juego);
		juego = NULL;
	}
#endif
	retro_get_system_av_info(&av);
	avCambiado = true;
	retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
	resultado = 1;
	/* La ROM se conserva hasta descargar el juego: algunos núcleos (melonDS) guardan el puntero y
	   la vuelven a leer al reiniciar. Liberarla aquí hacía que reiniciar un juego de DS fallara. */
	return true;
}

EMSCRIPTEN_KEEPALIVE
void pf_descargar(void) {
#ifdef PF_GL
	/* Si no hubo contexto, el emulador no llegó a arrancar: retro_deinit lo arrancaría sin la parte
	   gráfica y fallaría. El módulo se descarta igualmente */
	if (sinContexto) {
		return;
	}
#endif
	retro_unload_game();
	retro_deinit();
	free(juego);
	juego = NULL;
#ifdef PF_GL
	/* El contexto de WebGL se suelta ya: Safari limita cuántos puede haber a la vez */
	if (contextoGL > 0) {
		emscripten_webgl_destroy_context(contextoGL);
		contextoGL = 0;
	}
#ifdef PF_MEJORA
	/* Otro juego en el mismo módulo empieza con su lienzo */
	lienzoAncho = lienzoAlto = 0;
	mejoraPuesta = false;
#endif
#endif
}

EMSCRIPTEN_KEEPALIVE
void pf_reiniciar(void) {
#ifdef PF_TRUCOS_PROG
	trpReinicia();
#elif defined(PF_TRUCOS)
	trDeshacer();
#endif
	retro_reset();
#ifdef PF_TRUCOS_PROG
	trpOlvida(true);
#elif defined(PF_TRUCOS)
	trOlvidar(true);
#endif
}

/* Discos (v0.38.0): cuántos hay, cuál está puesto y cambiar a otro (se expulsa, se elige y se mete) */
EMSCRIPTEN_KEEPALIVE
unsigned pf_discos(void) {
	return hayDiscos && discos.get_num_images ? discos.get_num_images() : 0;
}

EMSCRIPTEN_KEEPALIVE
unsigned pf_disco_actual(void) {
	return hayDiscos && discos.get_image_index ? discos.get_image_index() : 0;
}

/* El disco con el que arranca el juego (antes de pf_cargar_ruta): el índice y su ruta, como en la lista */
EMSCRIPTEN_KEEPALIVE
bool pf_disco_inicial(unsigned indice, const char *ruta) {
	return discoInicial ? discoInicial(indice, ruta) : false;
}

EMSCRIPTEN_KEEPALIVE
bool pf_cambiar_disco(unsigned indice) {
	if (!hayDiscos || indice >= pf_discos()) {
		return false;
	}
	if (!discos.set_eject_state(true)) {
		return false;
	}
	bool ok = discos.set_image_index(indice);
	discos.set_eject_state(false);
	return ok;
}

/*
 * Trucos (v0.48.0). La app vacía la lista y manda solo los activos, uno por llamada (mGBA no mira
 * `enabled`). Cada núcleo admite un largo distinto (Snes9x y Genesis Plus GX copian el código en 256
 * bytes): la app parte los códigos largos donde se puede; aquí solo se corta lo desmedido.
 * Nintendo 64, Saturn, Mega CD y Neo Geo (v0.84.0): con el motor propio (trucos.h) y los códigos ya
 * traducidos por la app, que empiezan por «#».
 */
EMSCRIPTEN_KEEPALIVE
void pf_trucos_vaciar(void) {
#ifdef PF_TRUCOS
	trVaciar();
#endif
	retro_cheat_reset();
}

EMSCRIPTEN_KEEPALIVE
bool pf_truco(unsigned indice, const char *codigo) {
#ifdef PF_TRUCOS
	if (codigo && codigo[0] == '#') {
		return trPoner(codigo + 1);
	}
#endif
	if (!codigo || !codigo[0] || strlen(codigo) > 4000) {
		return false;
	}
	retro_cheat_set(indice, true, codigo);
	return true;
}

/* Tipo de mando del puerto 1 (v0.38.0): el de libretro o una subclase (PlayStation: DualShock) */
EMSCRIPTEN_KEEPALIVE
void pf_mando(unsigned tipo) {
	retro_set_controller_port_device(0, tipo);
}

EMSCRIPTEN_KEEPALIVE
void pf_botones(uint32_t mascara) {
	botones = mascara;
}

/* Toque en la imagen: x e y de -0x8000 a 0x7FFF; pulsado 0 o 1. */
EMSCRIPTEN_KEEPALIVE
void pf_puntero(int x, int y, int pulsado) {
	punteroX = (int16_t) x;
	punteroY = (int16_t) y;
	punteroPulsado = pulsado != 0;
}

/* Ejecuta un fotograma. Devuelve 1 si hay imagen nueva. */
EMSCRIPTEN_KEEPALIVE
int pf_fotograma(void) {
	muestras = 0;
	videoNuevo = false;
#ifdef PF_MEJORA
	mejoraAntes();
#endif
	retro_run();
#ifdef PF_TRUCOS
	trAplicar();
#endif
	resultado = videoNuevo ? 1 : 0;
	return resultado;
}

EMSCRIPTEN_KEEPALIVE void *pf_video(void) { return video; }
EMSCRIPTEN_KEEPALIVE unsigned pf_video_ancho(void) { return videoAncho; }
EMSCRIPTEN_KEEPALIVE unsigned pf_video_alto(void) { return videoAlto; }

EMSCRIPTEN_KEEPALIVE void *pf_audio(void) { return audio; }
EMSCRIPTEN_KEEPALIVE size_t pf_audio_muestras(void) { return muestras; }

/* Datos de imagen y sonido que anuncia el núcleo. pf_av_cambiado devuelve 1 una
 * sola vez después de cada cambio. */
EMSCRIPTEN_KEEPALIVE double pf_fps(void) { return av.timing.fps; }
EMSCRIPTEN_KEEPALIVE double pf_frecuencia(void) { return av.timing.sample_rate; }
EMSCRIPTEN_KEEPALIVE unsigned pf_base_ancho(void) { return av.geometry.base_width; }
EMSCRIPTEN_KEEPALIVE unsigned pf_base_alto(void) { return av.geometry.base_height; }
EMSCRIPTEN_KEEPALIVE double pf_proporcion(void) { return av.geometry.aspect_ratio; }
EMSCRIPTEN_KEEPALIVE int pf_av_cambiado(void) {
	int c = avCambiado ? 1 : 0;
	avCambiado = false;
	return c;
}

/* Memoria de la partida guardada (SRAM, Flash o EEPROM) y del reloj del
 * cartucho. id: RETRO_MEMORY_SAVE_RAM (0) o RETRO_MEMORY_RTC (1). */
EMSCRIPTEN_KEEPALIVE void *pf_memoria(unsigned id) { return retro_get_memory_data(id); }
EMSCRIPTEN_KEEPALIVE size_t pf_memoria_tam(unsigned id) { return retro_get_memory_size(id); }

/* Estados guardados. */
#ifdef PF_TRUCOS
/* Con trucos puestos, detrás del estado va lo que había antes de ellos (v0.84.0, trucos.h) */
EMSCRIPTEN_KEEPALIVE size_t pf_estado_tam(void) {
	size_t tam = retro_serialize_size();
	return tam ? tam + trTam() : 0;
}
EMSCRIPTEN_KEEPALIVE bool pf_guardar_estado(void *destino, size_t tam) {
	size_t extra = trTam();
	if (tam < retro_serialize_size() + extra) extra = 0;
	resultado = retro_serialize(destino, tam - extra) ? 1 : 0;
	if (resultado && extra) trGuardar((uint8_t *) destino + tam - extra);
	return resultado != 0;
}
EMSCRIPTEN_KEEPALIVE bool pf_cargar_estado(const void *origen, size_t tam) {
	size_t extra = trBuscar(origen, tam);
#ifndef PF_TRUCOS_PROG
	trDeshacer();
#endif
	resultado = retro_unserialize(origen, tam - extra) ? 1 : 0;
	if (resultado) trCargado((const uint8_t *) origen + tam - extra, extra);
	return resultado != 0;
}
#else
EMSCRIPTEN_KEEPALIVE size_t pf_estado_tam(void) { return retro_serialize_size(); }
EMSCRIPTEN_KEEPALIVE bool pf_guardar_estado(void *destino, size_t tam) {
	resultado = retro_serialize(destino, tam) ? 1 : 0;
	return resultado != 0;
}
EMSCRIPTEN_KEEPALIVE bool pf_cargar_estado(const void *origen, size_t tam) {
	resultado = retro_unserialize(origen, tam) ? 1 : 0;
	return resultado != 0;
}
#endif
EMSCRIPTEN_KEEPALIVE int pf_resultado(void) { return resultado; }

/* Palanca analógica: lado 0 (izquierda) o 1 (derecha), x e y de -0x8000 a 0x7FFF (v0.32.0). */
EMSCRIPTEN_KEEPALIVE
void pf_analogico(int lado, int x, int y) {
	if (lado < 0 || lado > 1) {
		return;
	}
	analogico[lado][0] = (int16_t) x;
	analogico[lado][1] = (int16_t) y;
}

#ifdef PF_GATILLOS
/* Lo apretados que están los gatillos de un mando físico (0: el núcleo mira si el botón está pulsado) */
EMSCRIPTEN_KEEPALIVE
void pf_gatillos(int l, int r) {
	gatillos[0] = (int16_t) l;
	gatillos[1] = (int16_t) r;
}
#endif

/* 1 si el último fotograma se pintó con la tarjeta gráfica (la imagen está en el lienzo). */
EMSCRIPTEN_KEEPALIVE int pf_imagen_gl(void) { return imagenGL ? 1 : 0; }
