// PuchiEmulator: el dibujo de GLideN64 en lotes. Ver PuchiGlN64.h
#ifdef __EMSCRIPTEN__

#include "PuchiGlN64.h"
#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <type_traits>
#include <unordered_map>
#include <vector>
#include <emscripten.h>

extern "C" int puchi_gl_activo = 1;
extern "C" void puchi_n64_interprete(int si);  // PuchiInterprete.h

namespace
{
typedef uint32_t u32;
typedef uint16_t u16;
typedef uint8_t u8;

// Los números son los de la función de JavaScript de abajo
enum Orden : u32
{
	O_ENABLE = 1, O_DISABLE, O_PROGRAMA, O_VAO, O_FB, O_VIEWPORT, O_SCISSOR, O_COLOR, O_Z, O_Z_FUNC, O_CARA, O_FRENTE,
	O_DESPLAZAR, O_MEZCLA, O_MEZCLA_COLOR, O_LINEA, O_COLOR_LIMPIAR, O_LIMPIAR, O_LIMPIAR_COLOR, O_ATRIBUTO, O_1I, O_1F,
	O_2F, O_2I, O_4I, O_4F, O_3F, O_UNIDAD, O_TEXTURA, O_TEX_I, O_TEX_F, O_TEX_IMAGEN, O_TEX_TROZO, O_TEX_BORRAR,
	O_ALINEAR, O_COPIAR_FB, O_DIBUJA_EN, O_FB_TEXTURA, O_INDICES, O_VERTICES
};

// Los nombres de los objetos son los de las tablas de Emscripten. Las órdenes, sobre el contexto de WebGL: las
// funciones de Emscripten miran en cada dibujo si los vértices están en la memoria del programa (FULL_ES3)
EM_JS_DEPS(puchi_gl_n64, "$webglGetUniformLocation,glPixelStorei");
EM_JS(void, puchi_n64_lote, (const u32* subidas, int nsubidas, const u32* cola, int n), {
	var gl = GLctx, u = HEAPU32, f = HEAPF32, p = subidas >>> 2, i, prog;
	for (i = 0; i < nsubidas; i++, p += 3) {
		gl.bindBuffer(0x8F37, GL.buffers[u[p]]);
		gl.bufferData(0x8F37, HEAPU8, 0x88E0, u[p + 1], u[p + 2]);
	}
	var vista = (tipo) => tipo == 0x1401 ? HEAPU8 : tipo == 0x1406 ? HEAPF32 : tipo == 0x1405 ? HEAPU32 : HEAPU16;
	var bajo = (tipo) => tipo == 0x1401 ? 0 : tipo == 0x1406 || tipo == 0x1405 ? 2 : 1;
	p = cola >>> 2;
	var fin = p + n;
	while (p < fin) {
		switch (u[p]) {
			case 1: gl.enable(u[p + 1]); p += 2; break;
			case 2: gl.disable(u[p + 1]); p += 2; break;
			case 3: prog = GL.programs[u[p + 1]]; gl.useProgram(prog); gl.currentProgram = prog; p += 2; break;
			case 4: gl.bindVertexArray(GL.vaos[u[p + 1]]); p += 2; break;
			case 5: gl.bindFramebuffer(u[p + 1], GL.framebuffers[u[p + 2]]); p += 3; break;
			case 6: gl.viewport(u[p + 1] | 0, u[p + 2] | 0, u[p + 3] | 0, u[p + 4] | 0); p += 5; break;
			case 7: gl.scissor(u[p + 1] | 0, u[p + 2] | 0, u[p + 3] | 0, u[p + 4] | 0); p += 5; break;
			case 8: i = u[p + 1]; gl.colorMask(!!(i & 1), !!(i & 2), !!(i & 4), !!(i & 8)); p += 2; break;
			case 9: gl.depthMask(!!u[p + 1]); p += 2; break;
			case 10: gl.depthFunc(u[p + 1]); p += 2; break;
			case 11: gl.cullFace(u[p + 1]); p += 2; break;
			case 12: gl.frontFace(u[p + 1]); p += 2; break;
			case 13: gl.polygonOffset(f[p + 1], f[p + 2]); p += 3; break;
			case 14: gl.blendFuncSeparate(u[p + 1], u[p + 2], u[p + 3], u[p + 4]); p += 5; break;
			case 15: gl.blendColor(f[p + 1], f[p + 2], f[p + 3], f[p + 4]); p += 5; break;
			case 16: gl.lineWidth(f[p + 1]); p += 2; break;
			case 17: gl.clearColor(f[p + 1], f[p + 2], f[p + 3], f[p + 4]); p += 5; break;
			case 18: gl.clear(u[p + 1]); p += 2; break;
			case 19: gl.clearBufferfv(u[p + 1], u[p + 2], u[p + 1] == 0x1801 ? [f[p + 3]] : [f[p + 3], f[p + 4], f[p + 5], f[p + 6]]); p += 7; break;
			case 20: gl.vertexAttrib1f(u[p + 1], f[p + 2]); p += 3; break;
			case 21: gl.uniform1i(webglGetUniformLocation(u[p + 1]), u[p + 2] | 0); p += 3; break;
			case 22: gl.uniform1f(webglGetUniformLocation(u[p + 1]), f[p + 2]); p += 3; break;
			case 23: gl.uniform2f(webglGetUniformLocation(u[p + 1]), f[p + 2], f[p + 3]); p += 4; break;
			case 24: gl.uniform2i(webglGetUniformLocation(u[p + 1]), u[p + 2] | 0, u[p + 3] | 0); p += 4; break;
			case 25: gl.uniform4i(webglGetUniformLocation(u[p + 1]), u[p + 2] | 0, u[p + 3] | 0, u[p + 4] | 0, u[p + 5] | 0); p += 6; break;
			case 26: gl.uniform4f(webglGetUniformLocation(u[p + 1]), f[p + 2], f[p + 3], f[p + 4], f[p + 5]); p += 6; break;
			case 27: gl.uniform3f(webglGetUniformLocation(u[p + 1]), f[p + 2], f[p + 3], f[p + 4]); p += 5; break;
			case 28: gl.activeTexture(0x84C0 + u[p + 1]); p += 2; break;
			case 29: gl.bindTexture(0x0DE1, GL.textures[u[p + 1]]); p += 2; break;
			case 30: gl.texParameteri(0x0DE1, u[p + 1], u[p + 2] | 0); p += 3; break;
			case 31: gl.texParameterf(0x0DE1, u[p + 1], f[p + 2]); p += 3; break;
			case 32:
				if (u[p + 7]) gl.texImage2D(0x0DE1, u[p + 1], u[p + 2], u[p + 3], u[p + 4], 0, u[p + 5], u[p + 6], vista(u[p + 6]), u[p + 7] >>> bajo(u[p + 6]));
				else gl.texImage2D(0x0DE1, u[p + 1], u[p + 2], u[p + 3], u[p + 4], 0, u[p + 5], u[p + 6], null);
				p += 8; break;
			case 33: gl.texSubImage2D(0x0DE1, u[p + 1], u[p + 2], u[p + 3], u[p + 4], u[p + 5], u[p + 6], u[p + 7], vista(u[p + 7]), u[p + 8] >>> bajo(u[p + 7])); p += 9; break;
			case 34: i = u[p + 1]; if (GL.textures[i]) { gl.deleteTexture(GL.textures[i]); GL.textures[i].name = 0; GL.textures[i] = null; } p += 2; break;
			case 35: _glPixelStorei(0x0CF5, u[p + 1]); p += 2; break;
			case 36: gl.blitFramebuffer(u[p + 1] | 0, u[p + 2] | 0, u[p + 3] | 0, u[p + 4] | 0, u[p + 5] | 0, u[p + 6] | 0, u[p + 7] | 0, u[p + 8] | 0, u[p + 9], u[p + 10]); p += 11; break;
			case 37: { var a = []; for (i = 0; i < u[p + 1]; i++) a.push(u[p + 2 + i]); gl.drawBuffers(a); p += 7; break; }
			case 38: gl.framebufferTexture2D(u[p + 1], u[p + 2], u[p + 3], GL.textures[u[p + 4]], u[p + 5]); p += 6; break;
			case 39: gl.drawElements(u[p + 1], u[p + 2], 0x1403, u[p + 3] * 2); p += 4; break;
			case 40: gl.drawArrays(u[p + 1], u[p + 2], u[p + 3]); p += 4; break;
			default: err('puchi_n64_lote: orden ' + u[p]); return;
		}
	}
});

//---- La cola y las zonas de datos ----

constexpr u32 PALABRAS = 1 << 15;
constexpr u32 SITIO = 1024;  // lo más que ocupa un dibujo con todo su estado
constexpr u32 NADA = ~0u;
constexpr u32 DIBUJOS_POR_LOTE = 256;

u32 s_cola[PALABRAS];
u32 s_n = 0;
u32 s_dibujos = 0;
u32 s_ultimo = NADA;
bool s_empezado = false;
double s_ms = 0;
u32 s_cuenta[7];  // dibujos, unidos al anterior, lotes, órdenes, subidas, KB, imágenes repetidas

struct Zona
{
	u8* datos = nullptr;
	u32 capacidad = 0;
	u32 fin = 0;
	GLuint bufer = 0;
};
// Triángulos, rectángulos e índices. Los puntos de las texturas no se suben de una vez: van con su orden
enum { Z_TRIANGULOS, Z_RECTANGULOS, Z_INDICES, Z_TEXTURAS, ZONAS };
Zona s_zonas[ZONAS];
constexpr u32 CAPACIDADES[ZONAS] = {4u << 20, 512u << 10, 512u << 10, 4u << 20};
GLuint s_vaos[PL_FORMAS];

template <typename T>
u32 Palabra(T v)
{
	static_assert(sizeof(T) <= 4);
	if constexpr (std::is_floating_point_v<T>)
	{
		const float x = static_cast<float>(v);
		u32 r;
		memcpy(&r, &x, 4);
		return r;
	}
	else return static_cast<u32>(v);
}
template <typename... A>
void Apuntar(Orden orden, A... a)
{
	u32* p = s_cola + s_n;
	*p++ = orden;
	((*p++ = Palabra(a)), ...);
	s_n += 1 + sizeof...(A);
	s_cuenta[3]++;
}
void VaciarCola()
{
	if (!s_n) return;
	u32 subidas[9];
	int n = 0;
	for (int i = Z_TRIANGULOS; i <= Z_INDICES; i++)
	{
		Zona& z = s_zonas[i];
		if (!z.fin) continue;
		// Potencias de dos: Safari aprovecha los búferes libres si miden justo lo mismo
		u32 tam = 4096;
		while (tam < z.fin) tam *= 2;
		subidas[n * 3] = z.bufer;
		subidas[n * 3 + 1] = static_cast<u32>(reinterpret_cast<uintptr_t>(z.datos));
		subidas[n * 3 + 2] = tam;
		s_cuenta[5] += tam >> 10;
		n++;
		z.fin = 0;
	}
	s_zonas[Z_TEXTURAS].fin = 0;
	const u32 palabras = s_n;
	s_n = 0;
	s_dibujos = 0;
	s_ultimo = NADA;
	s_cuenta[2]++;
	s_cuenta[4] += n;
	const double antes = emscripten_get_now();
	puchi_n64_lote(subidas, n, s_cola, static_cast<int>(palabras));
	s_ms += emscripten_get_now() - antes;
}
inline void HacerSitio()
{
	if (s_n + SITIO > PALABRAS) VaciarCola();
}

//---- El estado: lo que quiere GLideN64 y lo que tiene el contexto contando lo apuntado ----

enum { UNIDADES = 16, UNIDAD_SUBIDAS = 15 };
constexpr GLenum CAPS[] = {GL_BLEND, GL_CULL_FACE, GL_DEPTH_TEST, GL_POLYGON_OFFSET_FILL, GL_SCISSOR_TEST, GL_DITHER, GL_STENCIL_TEST};
constexpr int NCAPS = sizeof(CAPS) / sizeof(CAPS[0]);
struct Estado
{
	bool caps[NCAPS] = {false, false, false, false, false, true, false};
	GLuint programa = 0, vao = 0, fbDibujo = 0, fbLectura = 0;
	// Al empezar miden lo que el lienzo, que aquí no se sabe
	GLint viewport[4] = {-1, -1, -1, -1}, scissor[4] = {-1, -1, -1, -1};
	u32 color = 15, z = 1;
	GLenum zFunc = GL_LESS, cara = GL_BACK, frente = GL_CCW;
	float desplazar[2] = {0, 0};
	GLenum mezcla[4] = {GL_ONE, GL_ZERO, GL_ONE, GL_ZERO};
	float mezclaColor[4] = {}, limpiar[4] = {}, linea = 1;
	u32 unidad = 0, alinear = 4;
	GLuint texturas[UNIDADES] = {};
};
Estado s_quiere, s_tiene;
float s_atributo[16];
bool s_atributoSabido[16];
GLuint s_pbo = 0;  // con un búfer para las texturas, sus datos no están en la memoria

enum { T_MIN, T_MAG, T_S, T_T, T_NIVEL, T_ANISOTROPIA, T_CUANTOS };
constexpr GLenum T_NOMBRES[T_CUANTOS] = {GL_TEXTURE_MIN_FILTER, GL_TEXTURE_MAG_FILTER, GL_TEXTURE_WRAP_S, GL_TEXTURE_WRAP_T, GL_TEXTURE_MAX_LEVEL, 0x84FE};
struct Textura
{
	float quiere[T_CUANTOS] = {GL_NEAREST_MIPMAP_LINEAR, GL_LINEAR, GL_REPEAT, GL_REPEAT, 1000, 1};
	float tiene[T_CUANTOS] = {GL_NEAREST_MIPMAP_LINEAR, GL_LINEAR, GL_REPEAT, GL_REPEAT, 1000, 1};
};
std::unordered_map<GLuint, Textura> s_datosTexturas;
Textura* s_deUnidad[UNIDADES] = {};  // la que quiere cada unidad
u32 s_unidadesCambiadas = 0;         // las que hay que mirar antes de dibujar

template <typename T, size_t N>
bool Cambia(T (&tiene)[N], const T (&quiere)[N])
{
	if (!memcmp(tiene, quiere, sizeof(tiene))) return false;
	memcpy(tiene, quiere, sizeof(tiene));
	return true;
}
template <typename T>
bool Cambia(T& tiene, const T& quiere)
{
	if (tiene == quiere) return false;
	tiene = quiere;
	return true;
}
void EnUnidad(u32 unidad)
{
	if (Cambia(s_tiene.unidad, unidad)) Apuntar(O_UNIDAD, unidad);
}
void PonerTextura(u32 unidad, GLuint textura)
{
	if (s_tiene.texturas[unidad] == textura) return;
	EnUnidad(unidad);
	s_tiene.texturas[unidad] = textura;
	Apuntar(O_TEXTURA, textura);
}
void SincronizarTexturas()
{
	for (u32 quedan = s_unidadesCambiadas; quedan; quedan &= quedan - 1)
	{
		const u32 i = static_cast<u32>(__builtin_ctz(quedan));
		PonerTextura(i, s_quiere.texturas[i]);
		Textura* t = s_deUnidad[i];
		if (!t) continue;
		for (int j = 0; j < T_CUANTOS; j++)
		{
			if (!Cambia(t->tiene[j], t->quiere[j])) continue;
			EnUnidad(i);
			if (j == T_ANISOTROPIA) Apuntar(O_TEX_F, T_NOMBRES[j], t->quiere[j]);
			else Apuntar(O_TEX_I, T_NOMBRES[j], static_cast<GLint>(t->quiere[j]));
		}
	}
	s_unidadesCambiadas = 0;
}
void SincronizarPrograma()
{
	if (Cambia(s_tiene.programa, s_quiere.programa)) Apuntar(O_PROGRAMA, s_quiere.programa);
}
void SincronizarFb(bool lectura)
{
	if (Cambia(s_tiene.fbDibujo, s_quiere.fbDibujo)) Apuntar(O_FB, GL_DRAW_FRAMEBUFFER, s_quiere.fbDibujo);
	if (lectura && Cambia(s_tiene.fbLectura, s_quiere.fbLectura)) Apuntar(O_FB, GL_READ_FRAMEBUFFER, s_quiere.fbLectura);
}
void SincronizarDibujo()
{
	const Estado& q = s_quiere;
	Estado& t = s_tiene;
	SincronizarPrograma();
	SincronizarFb(false);
	if (Cambia(t.viewport, q.viewport)) Apuntar(O_VIEWPORT, q.viewport[0], q.viewport[1], q.viewport[2], q.viewport[3]);
	if (Cambia(t.scissor, q.scissor)) Apuntar(O_SCISSOR, q.scissor[0], q.scissor[1], q.scissor[2], q.scissor[3]);
	for (int i = 0; i < NCAPS; i++)
		if (Cambia(t.caps[i], q.caps[i])) Apuntar(q.caps[i] ? O_ENABLE : O_DISABLE, CAPS[i]);
	if (Cambia(t.color, q.color)) Apuntar(O_COLOR, q.color);
	if (Cambia(t.z, q.z)) Apuntar(O_Z, q.z);
	if (Cambia(t.zFunc, q.zFunc)) Apuntar(O_Z_FUNC, q.zFunc);
	if (Cambia(t.cara, q.cara)) Apuntar(O_CARA, q.cara);
	if (Cambia(t.frente, q.frente)) Apuntar(O_FRENTE, q.frente);
	if (Cambia(t.desplazar, q.desplazar)) Apuntar(O_DESPLAZAR, q.desplazar[0], q.desplazar[1]);
	if (Cambia(t.mezcla, q.mezcla)) Apuntar(O_MEZCLA, q.mezcla[0], q.mezcla[1], q.mezcla[2], q.mezcla[3]);
	if (Cambia(t.mezclaColor, q.mezclaColor)) Apuntar(O_MEZCLA_COLOR, q.mezclaColor[0], q.mezclaColor[1], q.mezclaColor[2], q.mezclaColor[3]);
	if (Cambia(t.linea, q.linea)) Apuntar(O_LINEA, q.linea);
	SincronizarTexturas();
}
int Cap(GLenum cap)
{
	for (int i = 0; i < NCAPS; i++)
		if (CAPS[i] == cap) return i;
	return -1;
}

// Lo que ocupa un punto de una textura. 0 si no se conoce
u32 BytesPunto(GLenum formato, GLenum tipo)
{
	switch (tipo)
	{
	case GL_UNSIGNED_SHORT_5_6_5:
	case GL_UNSIGNED_SHORT_4_4_4_4:
	case GL_UNSIGNED_SHORT_5_5_5_1: return 2;
	}
	const u32 canales = formato == GL_RGBA || formato == GL_RGBA_INTEGER ? 4 : formato == GL_RGB ? 3 : formato == GL_RG || formato == GL_LUMINANCE_ALPHA ? 2 :
	                    formato == GL_RED || formato == GL_RED_INTEGER || formato == GL_LUMINANCE || formato == GL_ALPHA || formato == GL_DEPTH_COMPONENT ? 1 : 0;
	const u32 bytes = tipo == GL_UNSIGNED_BYTE ? 1 : tipo == GL_UNSIGNED_SHORT ? 2 : tipo == GL_FLOAT || tipo == GL_UNSIGNED_INT ? 4 : 0;
	return canales * bytes;
}
// Copia los puntos de una textura a su zona. 0 si no se puede
u32 CopiarPuntos(GLsizei w, GLsizei h, GLenum formato, GLenum tipo, const void* datos)
{
	const u32 punto = BytesPunto(formato, tipo);
	if (!punto || w <= 0 || h <= 0 || s_pbo) return 0;
	const u32 fila = (w * punto + s_quiere.alinear - 1) / s_quiere.alinear * s_quiere.alinear;
	const uint64_t tam = static_cast<uint64_t>(fila) * (h - 1) + w * punto;
	Zona& z = s_zonas[Z_TEXTURAS];
	if (tam > z.capacidad) return 0;
	if (z.fin + tam > z.capacidad) VaciarCola();
	u8* p = z.datos + z.fin;
	memcpy(p, datos, tam);
	z.fin = (z.fin + static_cast<u32>(tam) + 15) & ~15u;
	return static_cast<u32>(reinterpret_cast<uintptr_t>(p));
}
// ---- Lo que se ve en la pantalla (puchi_gl_repetida) ----

// Qué textura de color lleva cada framebuffer
struct Puesta
{
	GLuint fb;
	GLenum sitio;
	GLuint textura;
};
std::vector<Puesta> s_puestas;
GLuint s_vistas[2] = {};      // las texturas de la última imagen enseñada
u8 s_firma[256];
u32 s_bytesFirma = 0;
bool s_ensenada = false;      // lo último dibujado en la pantalla es la imagen de esa firma
bool s_tocadas = true;        // se ha escrito en ellas desde entonces
bool s_dibujaEnVista = false; // el framebuffer en el que se dibuja ahora lleva una de ellas
bool s_repetidos = true;
// Las que se dejan sin copiar seguidas, como mucho: si alguna se pierde por el camino (la página en pausa, un guardado),
// con el juego quieto la pantalla se quedaría con la anterior. Un juego a 30 o a 20 no llega nunca
constexpr int MAX_SEGUIDAS = 20;
int s_seguidas = 0;

bool EsVista(GLuint t) { return t && (t == s_vistas[0] || t == s_vistas[1]); }
void MirarDestino()
{
	s_dibujaEnVista = false;
	for (const Puesta& p : s_puestas)
		if (p.fb == s_quiere.fbDibujo && EsVista(p.textura)) s_dibujaEnVista = true;
}
void EnDestino()
{
	s_tocadas |= s_dibujaEnVista;
	if (!s_quiere.fbDibujo) s_ensenada = false;
}

void EnTexturaActual()
{
	if (EsVista(s_quiere.texturas[s_quiere.unidad])) s_tocadas = true;
	PonerTextura(UNIDAD_SUBIDAS, s_quiere.texturas[s_quiere.unidad]);
	EnUnidad(UNIDAD_SUBIDAS);
	// GLideN64 usa siete unidades; si alguna vez usa también esta, se le devuelve antes de dibujar
	if (s_quiere.texturas[UNIDAD_SUBIDAS]) s_unidadesCambiadas |= 1u << UNIDAD_SUBIDAS;
	if (Cambia(s_tiene.alinear, s_quiere.alinear)) Apuntar(O_ALINEAR, s_quiere.alinear);
}
}  // namespace

extern "C" {

void puchi_gl_vaciar(void)
{
	if (!puchi_gl_activo || !s_empezado) return;
	HacerSitio();
	SincronizarDibujo();
	SincronizarFb(true);
	const Estado& q = s_quiere;
	if (Cambia(s_tiene.vao, q.vao)) Apuntar(O_VAO, q.vao);
	if (Cambia(s_tiene.limpiar, q.limpiar)) Apuntar(O_COLOR_LIMPIAR, q.limpiar[0], q.limpiar[1], q.limpiar[2], q.limpiar[3]);
	if (Cambia(s_tiene.alinear, q.alinear)) Apuntar(O_ALINEAR, q.alinear);
	EnUnidad(q.unidad);
	VaciarCola();
}

void puchi_gl_empezar(void)
{
	if (!puchi_gl_activo) return;
	s_n = s_dibujos = 0;
	s_ultimo = NADA;
	s_quiere = s_tiene = Estado();
	s_datosTexturas.clear();
	s_unidadesCambiadas = 0;
	s_pbo = 0;
	s_puestas.clear();
	s_ensenada = false;
	s_dibujaEnVista = false;
	for (auto& t : s_deUnidad) t = nullptr;
	for (auto& a : s_atributoSabido) a = false;
	for (auto& v : s_vaos) v = 0;
	for (int i = 0; i < ZONAS; i++)
	{
		Zona& z = s_zonas[i];
		z.fin = 0;
		z.capacidad = CAPACIDADES[i];
		if (!z.datos) z.datos = static_cast<u8*>(calloc(1, z.capacidad));
		if (i != Z_TEXTURAS) glGenBuffers(1, &z.bufer);
	}
	s_empezado = true;
}

int puchi_gl_repetida(const void* firma, uint32_t bytes, const GLuint* texturas, int n)
{
	if (!puchi_gl_activo || !s_repetidos || bytes > sizeof(s_firma)) return 0;
	if (s_ensenada && s_bytesFirma == bytes && !s_tocadas && s_seguidas < MAX_SEGUIDAS && !memcmp(s_firma, firma, bytes))
	{
		s_seguidas++;
		s_cuenta[6]++;
		return 1;
	}
	s_seguidas = 0;
	memcpy(s_firma, firma, bytes);
	s_bytesFirma = bytes;
	for (int i = 0; i < 2; i++) s_vistas[i] = i < n ? texturas[i] : 0;
	s_tocadas = false;
	MirarDestino();
	return 0;
}
void puchi_gl_ensenada(void)
{
	s_ensenada = true;
}
void puchi_gl_tras_mejora(void)
{
	if (!puchi_gl_activo || !s_empezado) return;
	Estado& t = s_tiene;
	for (const GLenum cap : {GL_BLEND, GL_CULL_FACE, GL_DEPTH_TEST, GL_SCISSOR_TEST}) t.caps[Cap(cap)] = false;
	t.programa = t.vao = t.fbDibujo = t.fbLectura = 0;
	for (GLint& v : t.viewport) v = -1;
	t.color = 15;
	t.unidad = 0;
	t.texturas[0] = t.texturas[1] = 0;
	// Las texturas solo se comparan en las unidades apuntadas como cambiadas
	s_unidadesCambiadas |= 3;
}
void puchi_gl_olvidar(void)
{
	s_ensenada = false;
}
void puchi_gl_toca(void)
{
	EnDestino();
	if (EsVista(s_quiere.texturas[s_quiere.unidad])) s_tocadas = true;
}

// Con los lotes o sin ellos, para comparar. Antes de cargar el juego
EMSCRIPTEN_KEEPALIVE void puchi_gl_poner(int si)
{
	puchi_gl_activo = si;
}

// Para comparar con lo de antes: 1, el intérprete seguido; 2, los campos repetidos sin copiar otra vez la imagen
EMSCRIPTEN_KEEPALIVE void puchi_n64_ajuste(int que, int valor)
{
	if (que == 1) puchi_n64_interprete(valor);
	if (que == 2) s_repetidos = valor != 0;
}

// Recuento desde que se abrió el juego (Nucleo.medida)
EMSCRIPTEN_KEEPALIVE double puchi_medida(int que)
{
	return que == 6 ? s_ms : que >= 0 && que < 6 ? s_cuenta[que] : que == 7 ? s_cuenta[6] : 0;
}

static void PrepararForma(int forma, uint32_t paso, const PuchiAtributo* atributos, int n)
{
	// Se hace una vez por forma, con todo al día
	puchi_gl_vaciar();
	glGenVertexArrays(1, &s_vaos[forma]);
	glBindVertexArray(s_vaos[forma]);
	glBindBuffer(GL_ARRAY_BUFFER, s_zonas[forma & PL_RECTANGULO ? Z_RECTANGULOS : Z_TRIANGULOS].bufer);
	for (int i = 0; i < n; i++)
	{
		const PuchiAtributo& a = atributos[i];
		glEnableVertexAttribArray(a.sitio);
		glVertexAttribPointer(a.sitio, a.componentes, a.tipo, GL_FALSE, paso, reinterpret_cast<const void*>(static_cast<uintptr_t>(a.desde)));
	}
	glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, s_zonas[Z_INDICES].bufer);
	glBindVertexArray(s_quiere.vao);
	glBindBuffer(GL_ARRAY_BUFFER, 0);
}

void puchi_gl_dibujar(int forma, GLenum modo, const void* vertices, uint32_t cuantos, uint32_t paso, const uint16_t* indices,
                      uint32_t nindices, const PuchiAtributo* atributos, int natributos)
{
	if (!cuantos) return;
	EnDestino();
	if (!s_vaos[forma]) PrepararForma(forma, paso, atributos, natributos);
	// Un rectángulo en tira, con sus dos triángulos en el orden de la tira: así se puede unir con el siguiente
	static const uint16_t TIRA[6] = {0, 1, 2, 2, 1, 3};
	if (!indices && modo == GL_TRIANGLE_STRIP && cuantos == 4)
	{
		modo = GL_TRIANGLES;
		indices = TIRA;
		nindices = 6;
	}
	Zona& zv = s_zonas[forma & PL_RECTANGULO ? Z_RECTANGULOS : Z_TRIANGULOS];
	Zona& zi = s_zonas[Z_INDICES];
	const u32 bytes = cuantos * paso;
	if (bytes > zv.capacidad || nindices * 2 > zi.capacidad) return;  // ninguno de GLideN64 pasa de unos KB
	HacerSitio();
	// Todo lo del dibujo va en el mismo lote, y los índices son de 16 bits (el 65535 corta las tiras)
	if (zv.fin + bytes > zv.capacidad || zi.fin + nindices * 2 > zi.capacidad || (zv.fin / paso) + cuantos > 65535) VaciarCola();
	SincronizarDibujo();
	if (Cambia(s_tiene.vao, s_vaos[forma])) Apuntar(O_VAO, s_vaos[forma]);
	const u32 primero = zv.fin / paso;
	memcpy(zv.datos + zv.fin, vertices, bytes);
	zv.fin += bytes;
	s_cuenta[0]++;
	if (indices)
	{
		const u32 desde = zi.fin / 2;
		u16* p = reinterpret_cast<u16*>(zi.datos) + desde;
		for (u32 i = 0; i < nindices; i++) p[i] = static_cast<u16>(indices[i] + primero);
		zi.fin += nindices * 2;
		if (s_ultimo != NADA && s_ultimo + 4 == s_n && modo == GL_TRIANGLES)
		{
			// Nada ha cambiado desde el anterior y sus índices siguen a los suyos: es el mismo dibujo
			u32* o = s_cola + s_ultimo;
			if (o[0] == O_INDICES && o[1] == modo && o[2] + o[3] == desde)
			{
				o[2] += nindices;
				s_cuenta[1]++;
				return;
			}
		}
		Apuntar(O_INDICES, modo, nindices, desde);
		s_ultimo = s_n - 4;
	}
	else
	{
		if (s_ultimo != NADA && s_ultimo + 4 == s_n && modo == GL_TRIANGLES)
		{
			u32* o = s_cola + s_ultimo;
			if (o[0] == O_VERTICES && o[1] == modo && o[2] + o[3] == primero)
			{
				o[3] += cuantos;
				s_cuenta[1]++;
				return;
			}
		}
		Apuntar(O_VERTICES, modo, primero, cuantos);
		s_ultimo = s_n - 4;
	}
	if (++s_dibujos >= DIBUJOS_POR_LOTE) VaciarCola();
}

//---- Las funciones de estado ----

#define DIRECTA(...)                                   \
	do                                                 \
	{                                                  \
		if (!puchi_gl_activo) { __VA_ARGS__; return; } \
	} while (0)

void puchi_glEnable(GLenum cap)
{
	const int i = puchi_gl_activo ? Cap(cap) : -1;
	if (i >= 0) s_quiere.caps[i] = true;
	else puchi_gl_vaciar(), glEnable(cap);
}
void puchi_glDisable(GLenum cap)
{
	const int i = puchi_gl_activo ? Cap(cap) : -1;
	if (i >= 0) s_quiere.caps[i] = false;
	else puchi_gl_vaciar(), glDisable(cap);
}
void puchi_glUseProgram(GLuint p)
{
	DIRECTA(glUseProgram(p));
	s_quiere.programa = p;
}
void puchi_glDeleteProgram(GLuint p)
{
	puchi_gl_vaciar();
	glDeleteProgram(p);
}
void puchi_glBindFramebuffer(GLenum destino, GLuint fb)
{
	DIRECTA(glBindFramebuffer(destino, fb));
	if (destino != GL_READ_FRAMEBUFFER && s_quiere.fbDibujo != fb)
	{
		s_quiere.fbDibujo = fb;
		MirarDestino();
	}
	if (destino != GL_DRAW_FRAMEBUFFER) s_quiere.fbLectura = fb;
}
void puchi_glBindBuffer(GLenum destino, GLuint bufer)
{
	if (destino == GL_PIXEL_UNPACK_BUFFER) s_pbo = bufer;
	puchi_gl_vaciar();
	glBindBuffer(destino, bufer);
}
void puchi_glBindVertexArray(GLuint v)
{
	DIRECTA(glBindVertexArray(v));
	s_quiere.vao = v;
}
static void Cuatro(GLint (&a)[4], GLint x, GLint y, GLint w, GLint h)
{
	a[0] = x, a[1] = y, a[2] = w, a[3] = h;
}
void puchi_glViewport(GLint x, GLint y, GLsizei w, GLsizei h)
{
	DIRECTA(glViewport(x, y, w, h));
	Cuatro(s_quiere.viewport, x, y, w, h);
}
void puchi_glScissor(GLint x, GLint y, GLsizei w, GLsizei h)
{
	DIRECTA(glScissor(x, y, w, h));
	Cuatro(s_quiere.scissor, x, y, w, h);
}
void puchi_glColorMask(GLboolean r, GLboolean g, GLboolean b, GLboolean a)
{
	DIRECTA(glColorMask(r, g, b, a));
	s_quiere.color = (r ? 1 : 0) | (g ? 2 : 0) | (b ? 4 : 0) | (a ? 8 : 0);
}
void puchi_glDepthMask(GLboolean z)
{
	DIRECTA(glDepthMask(z));
	s_quiere.z = z ? 1 : 0;
}
void puchi_glDepthFunc(GLenum f)
{
	DIRECTA(glDepthFunc(f));
	s_quiere.zFunc = f;
}
void puchi_glCullFace(GLenum c)
{
	DIRECTA(glCullFace(c));
	s_quiere.cara = c;
}
void puchi_glFrontFace(GLenum c)
{
	DIRECTA(glFrontFace(c));
	s_quiere.frente = c;
}
void puchi_glPolygonOffset(GLfloat a, GLfloat b)
{
	DIRECTA(glPolygonOffset(a, b));
	s_quiere.desplazar[0] = a, s_quiere.desplazar[1] = b;
}
void puchi_glBlendFuncSeparate(GLenum sr, GLenum dr, GLenum sa, GLenum da)
{
	DIRECTA(glBlendFuncSeparate(sr, dr, sa, da));
	GLenum* m = s_quiere.mezcla;
	m[0] = sr, m[1] = dr, m[2] = sa, m[3] = da;
}
void puchi_glBlendFunc(GLenum s, GLenum d)
{
	DIRECTA(glBlendFunc(s, d));
	puchi_glBlendFuncSeparate(s, d, s, d);
}
void puchi_glBlendColor(GLfloat r, GLfloat g, GLfloat b, GLfloat a)
{
	DIRECTA(glBlendColor(r, g, b, a));
	float* c = s_quiere.mezclaColor;
	c[0] = r, c[1] = g, c[2] = b, c[3] = a;
}
void puchi_glLineWidth(GLfloat w)
{
	DIRECTA(glLineWidth(w));
	s_quiere.linea = w;
}
void puchi_glClearColor(GLfloat r, GLfloat g, GLfloat b, GLfloat a)
{
	DIRECTA(glClearColor(r, g, b, a));
	float* c = s_quiere.limpiar;
	c[0] = r, c[1] = g, c[2] = b, c[3] = a;
}
void puchi_glClear(GLbitfield que)
{
	DIRECTA(glClear(que));
	EnDestino();
	HacerSitio();
	SincronizarDibujo();
	const Estado& q = s_quiere;
	if (Cambia(s_tiene.limpiar, q.limpiar)) Apuntar(O_COLOR_LIMPIAR, q.limpiar[0], q.limpiar[1], q.limpiar[2], q.limpiar[3]);
	Apuntar(O_LIMPIAR, que);
}
void puchi_glClearBufferfv(GLenum que, GLint cual, const GLfloat* v)
{
	DIRECTA(glClearBufferfv(que, cual, v));
	EnDestino();
	HacerSitio();
	SincronizarDibujo();
	const bool color = que == GL_COLOR;
	Apuntar(O_LIMPIAR_COLOR, que, cual, v[0], color ? v[1] : 0.f, color ? v[2] : 0.f, color ? v[3] : 0.f);
}
void puchi_glVertexAttrib1f(GLuint sitio, GLfloat v)
{
	DIRECTA(glVertexAttrib1f(sitio, v));
	if (sitio < 16)
	{
		if (s_atributoSabido[sitio] && s_atributo[sitio] == v) return;
		s_atributoSabido[sitio] = true;
		s_atributo[sitio] = v;
	}
	HacerSitio();
	Apuntar(O_ATRIBUTO, sitio, v);
}

//---- Los parámetros de los sombreadores (glsm.c ya quita los repetidos) ----

#define UNIFORME(orden, ...)       \
	HacerSitio();                  \
	SincronizarPrograma();         \
	Apuntar(orden, sitio, __VA_ARGS__)

void puchi_glUniform1i(GLint sitio, GLint a)
{
	DIRECTA(glUniform1i(sitio, a));
	UNIFORME(O_1I, a);
}
void puchi_glUniform1f(GLint sitio, GLfloat a)
{
	DIRECTA(glUniform1f(sitio, a));
	UNIFORME(O_1F, a);
}
void puchi_glUniform2f(GLint sitio, GLfloat a, GLfloat b)
{
	DIRECTA(glUniform2f(sitio, a, b));
	UNIFORME(O_2F, a, b);
}
void puchi_glUniform2i(GLint sitio, GLint a, GLint b)
{
	DIRECTA(glUniform2i(sitio, a, b));
	UNIFORME(O_2I, a, b);
}
void puchi_glUniform4i(GLint sitio, GLint a, GLint b, GLint c, GLint d)
{
	DIRECTA(glUniform4i(sitio, a, b, c, d));
	UNIFORME(O_4I, a, b, c, d);
}
void puchi_glUniform4f(GLint sitio, GLfloat a, GLfloat b, GLfloat c, GLfloat d)
{
	DIRECTA(glUniform4f(sitio, a, b, c, d));
	UNIFORME(O_4F, a, b, c, d);
}
void puchi_glUniform3fv(GLint sitio, GLsizei n, const GLfloat* v)
{
	if (!puchi_gl_activo || n != 1)
	{
		puchi_gl_vaciar();
		glUniform3fv(sitio, n, v);
		return;
	}
	UNIFORME(O_3F, v[0], v[1], v[2]);
}
void puchi_glUniform4fv(GLint sitio, GLsizei n, const GLfloat* v)
{
	if (!puchi_gl_activo || n != 1)
	{
		puchi_gl_vaciar();
		glUniform4fv(sitio, n, v);
		return;
	}
	UNIFORME(O_4F, v[0], v[1], v[2], v[3]);
}

//---- Texturas ----

void puchi_glActiveTexture(GLenum unidad)
{
	DIRECTA(glActiveTexture(unidad));
	s_quiere.unidad = unidad - GL_TEXTURE0;
}
void puchi_glBindTexture(GLenum destino, GLuint textura)
{
	const u32 u = s_quiere.unidad;
	if (!puchi_gl_activo || destino != GL_TEXTURE_2D || u >= UNIDADES)
	{
		puchi_gl_vaciar();
		glBindTexture(destino, textura);
		return;
	}
	s_quiere.texturas[u] = textura;
	s_deUnidad[u] = textura ? &s_datosTexturas[textura] : nullptr;
	s_unidadesCambiadas |= 1u << u;
}
static void Parametro(GLenum que, float valor)
{
	Textura* t = s_quiere.unidad < UNIDADES ? s_deUnidad[s_quiere.unidad] : nullptr;
	if (!t) return;
	for (int k = 0; k < T_CUANTOS; k++)
	{
		if (T_NOMBRES[k] != que || t->quiere[k] == valor) continue;
		t->quiere[k] = valor;
		// Puede estar en más de una unidad, y la actual puede pasar a otra textura antes de dibujar
		for (GLuint u = 0; u < UNIDADES; u++)
			if (s_deUnidad[u] == t) s_unidadesCambiadas |= 1u << u;
	}
}
void puchi_glTexParameteri(GLenum destino, GLenum que, GLint valor)
{
	DIRECTA(glTexParameteri(destino, que, valor));
	Parametro(que, static_cast<float>(valor));
}
void puchi_glTexParameterf(GLenum destino, GLenum que, GLfloat valor)
{
	DIRECTA(glTexParameterf(destino, que, valor));
	Parametro(que, valor);
}
void puchi_glTexImage2D(GLenum destino, GLint nivel, GLint interno, GLsizei w, GLsizei h, GLint borde, GLenum formato, GLenum tipo, const void* datos)
{
	DIRECTA(glTexImage2D(destino, nivel, interno, w, h, borde, formato, tipo, datos));
	// Sitio antes de copiar: vaciar la cola entre los datos y su orden los perdería
	HacerSitio();
	const u32 p = datos ? CopiarPuntos(w, h, formato, tipo, datos) : 0;
	if (destino != GL_TEXTURE_2D || (datos && !p) || s_pbo)
	{
		puchi_gl_toca();
		puchi_gl_vaciar();
		glTexImage2D(destino, nivel, interno, w, h, borde, formato, tipo, datos);
		return;
	}
	EnTexturaActual();
	Apuntar(O_TEX_IMAGEN, nivel, interno, w, h, formato, tipo, p);
	if (p) s_cuenta[4]++;
}
void puchi_glTexSubImage2D(GLenum destino, GLint nivel, GLint x, GLint y, GLsizei w, GLsizei h, GLenum formato, GLenum tipo, const void* datos)
{
	DIRECTA(glTexSubImage2D(destino, nivel, x, y, w, h, formato, tipo, datos));
	HacerSitio();
	const u32 p = destino == GL_TEXTURE_2D ? CopiarPuntos(w, h, formato, tipo, datos) : 0;
	if (!p)
	{
		puchi_gl_toca();
		puchi_gl_vaciar();
		glTexSubImage2D(destino, nivel, x, y, w, h, formato, tipo, datos);
		return;
	}
	EnTexturaActual();
	Apuntar(O_TEX_TROZO, nivel, x, y, w, h, formato, tipo, p);
	s_cuenta[4]++;
}
void puchi_glDeleteTextures(GLsizei n, const GLuint* texturas)
{
	DIRECTA(glDeleteTextures(n, texturas));
	for (GLsizei i = 0; i < n; i++)
	{
		const GLuint t = texturas[i];
		if (!t) continue;
		if (EsVista(t)) s_tocadas = true;
		HacerSitio();
		// Borrarla la suelta de las unidades
		for (u32 k = 0; k < UNIDADES; k++)
		{
			if (s_quiere.texturas[k] == t) s_quiere.texturas[k] = 0, s_deUnidad[k] = nullptr;
			if (s_tiene.texturas[k] == t) s_tiene.texturas[k] = 0;
		}
		s_datosTexturas.erase(t);
		Apuntar(O_TEX_BORRAR, t);
	}
}
void puchi_glPixelStorei(GLenum que, GLint valor)
{
	if (!puchi_gl_activo || que != GL_UNPACK_ALIGNMENT)
	{
		puchi_gl_vaciar();
		glPixelStorei(que, valor);
		return;
	}
	s_quiere.alinear = valor;
}

//---- Framebuffers ----

void puchi_glDeleteFramebuffers(GLsizei n, const GLuint* fbs)
{
	DIRECTA(glDeleteFramebuffers(n, fbs));
	puchi_gl_vaciar();
	for (GLsizei i = 0; i < n; i++)
		for (GLuint* p : {&s_quiere.fbDibujo, &s_quiere.fbLectura, &s_tiene.fbDibujo, &s_tiene.fbLectura})
			if (*p == fbs[i]) *p = 0;
	for (GLsizei i = 0; i < n; i++)
		for (size_t k = s_puestas.size(); k-- > 0;)
			if (s_puestas[k].fb == fbs[i]) s_puestas.erase(s_puestas.begin() + k);
	MirarDestino();
	glDeleteFramebuffers(n, fbs);
}
void puchi_glBlitFramebuffer(GLint x0, GLint y0, GLint x1, GLint y1, GLint a0, GLint b0, GLint a1, GLint b1, GLbitfield que, GLenum filtro)
{
	DIRECTA(glBlitFramebuffer(x0, y0, x1, y1, a0, b0, a1, b1, que, filtro));
	EnDestino();
	HacerSitio();
	SincronizarDibujo();
	SincronizarFb(true);
	Apuntar(O_COPIAR_FB, x0, y0, x1, y1, a0, b0, a1, b1, que, filtro);
}
void puchi_glDrawBuffers(GLsizei n, const GLenum* cuales)
{
	if (!puchi_gl_activo || n > 5)
	{
		puchi_gl_vaciar();
		glDrawBuffers(n, cuales);
		return;
	}
	HacerSitio();
	SincronizarFb(false);
	GLenum c[5] = {};
	for (GLsizei i = 0; i < n; i++) c[i] = cuales[i];
	Apuntar(O_DIBUJA_EN, n, c[0], c[1], c[2], c[3], c[4]);
}
static void Colocar(GLuint fb, GLenum sitio, GLuint textura)
{
	bool puesta = false;
	for (Puesta& p : s_puestas)
		if (p.fb == fb && p.sitio == sitio) p.textura = textura, puesta = true;
	if (!puesta) s_puestas.push_back({fb, sitio, textura});
	MirarDestino();
}
void puchi_glFramebufferTexture2D(GLenum destino, GLenum sitio, GLenum tipo, GLuint textura, GLint nivel)
{
	DIRECTA(glFramebufferTexture2D(destino, sitio, tipo, textura, nivel));
	Colocar(destino == GL_READ_FRAMEBUFFER ? s_quiere.fbLectura : s_quiere.fbDibujo, sitio, textura);
	HacerSitio();
	SincronizarFb(true);
	Apuntar(O_FB_TEXTURA, destino, sitio, tipo, textura, nivel);
}
}

#endif
