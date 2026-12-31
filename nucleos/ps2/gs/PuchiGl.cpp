//PuchiEmulator (v0.98.0): el dibujo de la GS en lotes. Ver PuchiGl.h
#ifdef __EMSCRIPTEN__

#define PUCHI_GL_ORIGINAL
#include "PuchiGl.h"
#include <algorithm>
#include <wasm_simd128.h>
#include <cstring>
#include <emscripten.h>
#include <type_traits>
#include <unordered_map>
#include <unordered_set>
#include <vector>
#include <cstdio>

// Si dos trozos de memoria son iguales, aquí mismo (v0.215.0): el compilador hacía una llamada a memcmp por cada comparación, también con
// las de tamaño fijo, y entre los dibujos que esperan se hacen muchas por cada uno que llega
[[gnu::always_inline]] static inline bool Iguales(const void* a, const void* b, size_t n)
{
	const auto *x = static_cast<const unsigned char*>(a), *y = static_cast<const unsigned char*>(b);
	for(; n >= 16; n -= 16, x += 16, y += 16)
	{
		if(wasm_v128_any_true(wasm_v128_xor(wasm_v128_load(x), wasm_v128_load(y)))) return false;
	}
	for(; n >= 4; n -= 4, x += 4, y += 4)
	{
		uint32_t i, j;
		__builtin_memcpy(&i, x, 4);
		__builtin_memcpy(&j, y, 4);
		if(i != j) return false;
	}
	for(; n; n--, x++, y++)
	{
		if(*x != *y) return false;
	}
	return true;
}


//La traza del reproductor de capturas (GSH_OpenGL.cpp): con ella, por qué se corta cada pasada
extern FILE* g_puchiTraza;

namespace PuchiGl
{
	bool g_activo = false;
	uint32_t g_dibujosPorLote = 256;
	Cuenta g_cuenta;

	typedef uint32_t u32;
	typedef uint8_t u8;

	//Los números son los de la función de JavaScript de abajo
	enum Orden : u32
	{
		O_ENABLE = 1, O_DISABLE, O_PROGRAMA, O_VAO, O_FB, O_BUFER, O_VIEWPORT, O_SCISSOR, O_COLOR, O_Z, O_Z_FUNC,
		O_MEZCLA, O_MEZCLA_EQ, O_MEZCLA_COLOR, O_UNIDAD, O_TEXTURA, O_TEX_PARAM, O_TEX_CREAR, O_TEX_IMAGEN,
		O_TEX_TROZO, O_TEX_BORRAR, O_PARAMETROS, O_DIBUJO, O_FB_PROFUNDIDAD, O_TEX_COPIAR, O_DIBUJO_INDICES
	};

	//Los nombres de los objetos son los de las tablas de Emscripten
	EM_JS(void, puchi_gs_lote, (const u32* subidas, int nsubidas, const u32* cola, int n), {
		var gl = GLctx, u = HEAPU32, p = subidas >>> 2, i, prog, t0 = performance.now();
		for (i = 0; i < nsubidas; i++, p += 3) {
			gl.bindBuffer(0x8F37, GL.buffers[u[p]]);
			gl.bufferData(0x8F37, HEAPU8, 0x88E0, u[p + 1], u[p + 2]);
		}
		p = cola >>> 2;
		var fin = p + n;
		while (p < fin) {
			switch (u[p]) {
				case 1: gl.enable(u[p + 1]); p += 2; break;
				case 2: gl.disable(u[p + 1]); p += 2; break;
				case 3: prog = GL.programs[u[p + 1]]; gl.useProgram(prog); gl.currentProgram = prog; p += 2; break;
				case 4: gl.bindVertexArray(GL.vaos[u[p + 1]]); p += 2; break;
				case 5: gl.bindFramebuffer(u[p + 1], GL.framebuffers[u[p + 2]]); p += 3; break;
				case 6: gl.bindBuffer(u[p + 1], GL.buffers[u[p + 2]]); p += 3; break;
				case 7: gl.viewport(u[p + 1] | 0, u[p + 2] | 0, u[p + 3] | 0, u[p + 4] | 0); p += 5; break;
				case 8: gl.scissor(u[p + 1] | 0, u[p + 2] | 0, u[p + 3] | 0, u[p + 4] | 0); p += 5; break;
				case 9: i = u[p + 1]; gl.colorMask(!!(i & 1), !!(i & 2), !!(i & 4), !!(i & 8)); p += 2; break;
				case 10: gl.depthMask(!!u[p + 1]); p += 2; break;
				case 11: gl.depthFunc(u[p + 1]); p += 2; break;
				case 12: gl.blendFuncSeparate(u[p + 1], u[p + 2], u[p + 3], u[p + 4]); p += 5; break;
				case 13: gl.blendEquationSeparate(u[p + 1], u[p + 2]); p += 3; break;
				case 14: gl.blendColor(HEAPF32[p + 1], HEAPF32[p + 2], HEAPF32[p + 3], HEAPF32[p + 4]); p += 5; break;
				case 15: gl.activeTexture(0x84C0 + u[p + 1]); p += 2; break;
				case 16: gl.bindTexture(0x0DE1, GL.textures[u[p + 1]]); p += 2; break;
				case 17: gl.texParameteri(0x0DE1, u[p + 1], u[p + 2] | 0); p += 3; break;
				case 18: gl.texStorage2D(0x0DE1, u[p + 1], u[p + 2], u[p + 3], u[p + 4]); p += 5; break;
				case 19:
					if (u[p + 7]) gl.texImage2D(0x0DE1, u[p + 1], u[p + 2], u[p + 3], u[p + 4], 0, u[p + 5], u[p + 6], u[p + 6] == 0x1401 ? HEAPU8 : HEAPU16, u[p + 6] == 0x1401 ? u[p + 7] : u[p + 7] >>> 1);
					else gl.texImage2D(0x0DE1, u[p + 1], u[p + 2], u[p + 3], u[p + 4], 0, u[p + 5], u[p + 6], null);
					p += 8; break;
				case 20: gl.texSubImage2D(0x0DE1, u[p + 1], u[p + 2], u[p + 3], u[p + 4], u[p + 5], u[p + 6], u[p + 7], u[p + 7] == 0x1401 ? HEAPU8 : HEAPU16, u[p + 7] == 0x1401 ? u[p + 8] : u[p + 8] >>> 1); p += 9; break;
				case 21: i = u[p + 1]; if (GL.textures[i]) { gl.deleteTexture(GL.textures[i]); GL.textures[i].name = 0; GL.textures[i] = null; } p += 2; break;
				case 22: gl.bindBufferRange(0x8A11, u[p + 1], GL.buffers[u[p + 2]], u[p + 3], u[p + 4]); p += 5; break;
				case 23: gl.drawArrays(u[p + 1], u[p + 2], u[p + 3]); p += 4; break;
				case 24: gl.framebufferRenderbuffer(0x8CA9, u[p + 1], 0x8D41, GL.renderbuffers[u[p + 2]]); p += 3; break;
				case 25: gl.copyTexSubImage2D(0x0DE1, u[p + 1], u[p + 2], u[p + 3], u[p + 4], u[p + 5], u[p + 6], u[p + 7]); p += 8; break;
				case 26: gl.drawElements(u[p + 1], u[p + 3], 0x1403, u[p + 2] * 2); p += 4; break;
				default: err('puchi_gs_lote: orden ' + u[p]); return;
			}
		}
		// Lo que tarda WebGL en recibir el lote (v0.152.0): con msGs, cuánto del hilo de dibujo es del navegador
		Module.puchiMsGl = (Module.puchiMsGl || 0) + performance.now() - t0;
	});

	//---- La cola y las zonas de datos ----

	static constexpr u32 PALABRAS = 1 << 16;
	static constexpr u32 SITIO_DIBUJO = 512;	//lo más que ocupa un dibujo con todo su estado
	static constexpr u32 CAPACIDAD_VERTICES = 4 << 20;
	static constexpr u32 CAPACIDAD_PARAMETROS = 256 << 10;
	static constexpr u32 CAPACIDAD_INDICES = 512 << 10;	//de 16 bits
	static constexpr u32 MAXIMO_INDICE = 65535;	//el último no vale: en WebGL 2 corta la tira
	static constexpr u32 CAPACIDAD_TEXTURAS = 4 << 20;
	static constexpr u32 MINIMO_SUBIDA = 4 << 10;
	static constexpr u32 NADA = ~0u;

	static u32 s_cola[PALABRAS];
	static u32 s_n = 0;
	static u32 s_dibujos = 0;
	static u32 s_ultimoDibujo = NADA;
	static u8* s_vertices = nullptr;
	static u8* s_parametros = nullptr;
	static uint16_t* s_indices = nullptr;
	static u8* s_texturas = nullptr;
	static u32 s_finVertices = 0;
	static u32 s_finParametros = 0;
	static u32 s_finIndices = 0;
	static u32 s_finTexturas = 0;
	static GLuint s_buferVertices = 0;
	static GLuint s_buferParametros = 0;
	static GLuint s_buferIndices = 0;
	static GLuint s_vaosIndices[4] = {};	//los que ya lo tienen enlazado
	static u32 s_turnoVaos = 0;
	static u32 s_alinear = 256;

	template <typename T>
	static u32 Palabra(T v)
	{
		static_assert(sizeof(T) <= 4);
		if constexpr(std::is_floating_point_v<T>)
		{
			u32 r;
			memcpy(&r, &v, 4);
			return r;
		}
		else return static_cast<u32>(v);
	}
	//Qué se dibuja en cada framebuffer y con qué profundidad: Play! lo repite en cada cambio de recorte
	struct Marco
	{
		GLenum dibuja = GL_COLOR_ATTACHMENT0;
		GLuint profundidad = 0;	//la que quiere Play!
		GLuint textura = 0;
		GLuint puesta = 0;	//la que tiene de verdad (v0.141.0)
		int sinUsarla = 0;	//cuántas pasadas seguidas
	};
	static std::unordered_map<GLuint, Marco> s_marcos;
	//Si se ha dibujado algo en la imagen desde la última vez que se cortó la pasada
	static bool s_dibujado = false;
	//---- La profundidad, solo donde hace falta (v0.141.0) ----
	//
	//La tarjeta gráfica del iPhone lee la profundidad entera al empezar una pasada y la guarda al acabar, aunque ningún dibujo la
	//mire: la mitad de lo que mueve. Y cambiar la de una imagen a media pasada la corta. Play! pone siempre la que dice el
	//juego; aquí se pone con el primer dibujo que la usa, o al empezar la pasada si en las de antes ha hecho falta.
	bool g_profundidadJusta = true;
	static GLuint s_marcoPasada = 0;
	static bool s_pasadaUsa = false, s_pasadaNueva = true;
	enum { PASADAS_SIN_USARLA = 4 };
	static void TrazarPasada(const char* causa);
	static void CortarPasada(const char* causa = "otra imagen")
	{
		g_cuenta.pasadas += s_dibujado;
		if(s_dibujado && g_puchiTraza) TrazarPasada(causa);
		if(s_dibujado && s_marcoPasada)
		{
			if(const auto m = s_marcos.find(s_marcoPasada); m != s_marcos.end())
			{
				auto& n = m->second.sinUsarla;
				//Se había quitado y ha hecho falta: que tarde en volver a quitarse
				if(s_pasadaUsa) n = (n >= PASADAS_SIN_USARLA) ? -60 : std::min(n, 0);
				else if(n < PASADAS_SIN_USARLA) n++;
			}
		}
		s_dibujado = false;
		s_pasadaUsa = false;
		s_pasadaNueva = true;
	}
	static void VaciarCola();
	//Los montones (v0.147.0): dibujos que esperan con sus vértices ya en la zona, y el sitio que necesitan en la cola
	enum { MAXIMO_MONTONES = 128, SITIO_MONTON = 192 };
	static u32 s_nMontones = 0;
	static void SoltarMontones();
	static void HacerSitio();
	template <typename... A>
	static void Apuntar(Orden orden, A... a)
	{
		constexpr u32 n = 1 + sizeof...(A);
		if(s_n + n > PALABRAS) VaciarCola();
		u32* p = s_cola + s_n;
		*p++ = orden;
		((*p++ = Palabra(a)), ...);
		s_n += n;
		g_cuenta.ordenes++;
	}

	//---- El estado: lo que quiere Play! y lo que tiene el contexto contando lo apuntado ----

	//Las de la pareja (v0.170.0) solo las leen unos pocos dibujos: en los demás se quedan como estén
	enum { UNIDADES = 8, UNIDAD_SUBIDAS = 7, UNIDAD_PAREJA = 3 };
	static constexpr GLenum CAPS[4] = {GL_BLEND, GL_DEPTH_TEST, GL_SCISSOR_TEST, GL_CULL_FACE};
	struct Estado
	{
		bool caps[4] = {};
		GLuint programa = 0, vao = 0, fbDibujo = 0, fbLectura = 0, buferVertices = 0, buferParametros = 0;
		//Al empezar miden lo que el lienzo, que aquí no se sabe
		GLint viewport[4] = {-1, -1, -1, -1}, scissor[4] = {-1, -1, -1, -1};
		u32 color = 15, z = 1;
		GLenum zFunc = GL_LESS;
		GLenum mezcla[4] = {GL_ONE, GL_ZERO, GL_ONE, GL_ZERO}, mezclaEq[2] = {GL_FUNC_ADD, GL_FUNC_ADD};
		float mezclaColor[4] = {};
		u32 unidad = 0;
		GLuint texturas[UNIDADES] = {};
	};
	static Estado s_quiere, s_tiene;
	static void TrazarPasada(const char* causa)
	{
		fprintf(g_puchiTraza, "pasada cortada: %s (se pasa al framebuffer %u)\n", causa, s_quiere.fbDibujo);
	}

	//Los parámetros de cada textura
	enum { T_MIN, T_MAG, T_S, T_T, T_CUANTOS };
	static constexpr GLenum T_NOMBRES[T_CUANTOS] = {GL_TEXTURE_MIN_FILTER, GL_TEXTURE_MAG_FILTER, GL_TEXTURE_WRAP_S, GL_TEXTURE_WRAP_T};
	struct Textura
	{
		GLint quiere[T_CUANTOS] = {GL_NEAREST_MIPMAP_LINEAR, GL_LINEAR, GL_REPEAT, GL_REPEAT};
		GLint tiene[T_CUANTOS] = {GL_NEAREST_MIPMAP_LINEAR, GL_LINEAR, GL_REPEAT, GL_REPEAT};
		//Lo que espera aparte la lee o dibuja en ella, si es el turno de ahora
		u32 leida = 0, pintada = 0;
	};
	static std::unordered_map<GLuint, Textura> s_datosTexturas;
	//Las últimas, sin pasar por la tabla (v0.156.0): el sitio de sus datos no cambia hasta que se borran
	enum { RECIENTES = 256 };
	static GLuint s_recienteNombre[RECIENTES];
	static Textura* s_recienteDatos[RECIENTES];
	static Textura* DatosDe(GLuint textura)
	{
		const u32 i = textura & (RECIENTES - 1);
		if(s_recienteNombre[i] != textura || !s_recienteDatos[i])
		{
			s_recienteNombre[i] = textura;
			s_recienteDatos[i] = &s_datosTexturas[textura];
		}
		return s_recienteDatos[i];
	}
	static void BorrarDatos(GLuint textura)
	{
		const u32 i = textura & (RECIENTES - 1);
		if(s_recienteNombre[i] == textura) s_recienteDatos[i] = nullptr;
		s_datosTexturas.erase(textura);
	}
	static Textura* s_deUnidad[UNIDADES] = {};	//la que quiere cada unidad

	//Los parámetros de los sombreadores: los últimos de cada bloque y los que ya están en la zona
	struct Bloque
	{
		u8 datos[256];
		u32 tam = 0;
		bool nuevo = false;
		u32 desde = NADA;		//donde está enlazado
		u32 tamPuesto = 0;		//y cuánto: un bloque más corto que el del sombreador no dibuja nada (v0.170.0)
		struct { u32 desde = NADA, tam = 0; } antes[8];
		u32 turno = 0;
		uint64_t suma = 0;		//la de sus datos, solo si `sumado` (v0.216.0)
		bool sumado = false;
	};
	static Bloque s_bloques[2];

	static void VaciarCola()
	{
		SoltarMontones();	//sus vértices están en la zona
		u32 subidas[9];
		int n = 0;
		auto sube = [&](GLuint bufer, const u8* datos, u32 fin) {
			//Potencias de dos: Safari aprovecha los búferes libres si miden justo lo mismo. Las zonas también lo son
			u32 tam = MINIMO_SUBIDA;
			while(tam < fin) tam *= 2;
			subidas[n * 3] = bufer;
			subidas[n * 3 + 1] = static_cast<u32>(reinterpret_cast<uintptr_t>(datos));
			subidas[n * 3 + 2] = tam;
			n++;
		};
		if(s_finVertices) sube(s_buferVertices, s_vertices, s_finVertices);
		if(s_finParametros) sube(s_buferParametros, s_parametros, s_finParametros);
		if(s_finIndices) sube(s_buferIndices, reinterpret_cast<const u8*>(s_indices), s_finIndices * 2);
		if(!n && !s_n) return;
		const u32 palabras = s_n;
		if(s_finParametros)
		{
			//Lo siguiente estrena el búfer: lo enlazado hay que volver a ponerlo
			for(auto& b : s_bloques)
			{
				b.desde = NADA;
				for(auto& a : b.antes) a.desde = NADA;
			}
		}
		s_n = 0;
		s_dibujos = 0;
		s_ultimoDibujo = NADA;
		s_finVertices = s_finParametros = s_finTexturas = s_finIndices = 0;
		g_cuenta.lotes++;
		g_cuenta.subidas += n;
		puchi_gs_lote(subidas, n, s_cola, static_cast<int>(palabras));
	}

	//Para una orden con todo su estado, contando lo que falta de los montones
	static void HacerSitio()
	{
		if(s_n + SITIO_DIBUJO + s_nMontones * SITIO_MONTON > PALABRAS) VaciarCola();
	}

	//---- Poner al día el contexto ----

	template <typename T, size_t N>
	static bool Cambia(T (&tiene)[N], const T (&quiere)[N])
	{
		if(Iguales(tiene, quiere, sizeof(tiene))) return false;
		memcpy(tiene, quiere, sizeof(tiene));
		return true;
	}
	template <typename T>
	static bool Cambia(T& tiene, const T& quiere)
	{
		if(tiene == quiere) return false;
		tiene = quiere;
		return true;
	}
	static void EnUnidad(u32 unidad)
	{
		if(Cambia(s_tiene.unidad, unidad)) Apuntar(O_UNIDAD, unidad);
	}
	static void PonerTextura(u32 unidad, GLuint textura)
	{
		if(s_tiene.texturas[unidad] == textura) return;
		EnUnidad(unidad);
		s_tiene.texturas[unidad] = textura;
		Apuntar(O_TEXTURA, textura);
	}
	static void SincronizarTexturas()
	{
		//Empieza por la unidad en la que está: con dos texturas por dibujo, un cambio de unidad y no dos
		const u32 primera = s_tiene.unidad;
		for(u32 k = 0; k < UNIDADES; k++)
		{
			const u32 i = (primera + k) % UNIDADES;
			if(i == UNIDAD_SUBIDAS || (i >= UNIDAD_PAREJA && !s_quiere.texturas[i])) continue;
			PonerTextura(i, s_quiere.texturas[i]);
			auto* t = s_deUnidad[i];
			if(!t || Iguales(t->tiene, t->quiere, sizeof(t->tiene))) continue;
			EnUnidad(i);
			for(int j = 0; j < T_CUANTOS; j++)
				if(Cambia(t->tiene[j], t->quiere[j])) Apuntar(O_TEX_PARAM, T_NOMBRES[j], t->quiere[j]);
		}
	}
	static void SoltarTodo();
	//En el framebuffer en el que se dibuja
	static void PonerProfundidad(Marco& marco, GLuint bufer)
	{
		if(Cambia(marco.puesta, bufer)) Apuntar(O_FB_PROFUNDIDAD, GL_DEPTH_ATTACHMENT, bufer);
	}
	static GLuint Quiere(const Marco& marco)
	{
		return marco.profundidad == NADA ? 0 : marco.profundidad;
	}
	//Lo que hacen glClear y glBlitFramebuffer puede ser con la profundidad de los dos
	void ConProfundidad()
	{
		if(!g_activo || !g_profundidadJusta) return;
		SoltarTodo();
		for(GLuint fb : {s_quiere.fbLectura, s_quiere.fbDibujo})
		{
			if(!fb) continue;
			auto& m = s_marcos[fb];
			if(m.puesta == Quiere(m)) continue;
			if(Cambia(s_tiene.fbDibujo, fb))
			{
				CortarPasada("profundidad para borrar o copiar");
				Apuntar(O_FB, GL_DRAW_FRAMEBUFFER, fb);
			}
			PonerProfundidad(m, Quiere(m));
		}
	}
	static void SincronizarDibujo(bool dibuja)
	{
		auto& q = s_quiere;
		auto& t = s_tiene;
		if(Cambia(t.programa, q.programa)) Apuntar(O_PROGRAMA, q.programa);
		if(Cambia(t.vao, q.vao)) Apuntar(O_VAO, q.vao);
		if(Cambia(t.fbDibujo, q.fbDibujo))
		{
			CortarPasada();
			Apuntar(O_FB, GL_DRAW_FRAMEBUFFER, q.fbDibujo);
		}
		if(dibuja && q.fbDibujo && g_profundidadJusta)
		{
			auto& m = s_marcos[q.fbDibujo];
			const bool usa = q.caps[1] && (q.z || q.zFunc != GL_ALWAYS);	//GL_DEPTH_TEST
			if(usa)
			{
				PonerProfundidad(m, Quiere(m));
				s_pasadaUsa = true;
			}
			else if(s_pasadaNueva || m.puesta != Quiere(m))
			{
				PonerProfundidad(m, m.sinUsarla >= PASADAS_SIN_USARLA ? 0 : Quiere(m));
			}
			s_marcoPasada = q.fbDibujo;
			s_pasadaNueva = false;
		}
		if(Cambia(t.viewport, q.viewport)) Apuntar(O_VIEWPORT, q.viewport[0], q.viewport[1], q.viewport[2], q.viewport[3]);
		if(Cambia(t.scissor, q.scissor)) Apuntar(O_SCISSOR, q.scissor[0], q.scissor[1], q.scissor[2], q.scissor[3]);
		for(int i = 0; i < 4; i++)
			if(Cambia(t.caps[i], q.caps[i])) Apuntar(q.caps[i] ? O_ENABLE : O_DISABLE, CAPS[i]);
		if(Cambia(t.color, q.color)) Apuntar(O_COLOR, q.color);
		if(Cambia(t.z, q.z)) Apuntar(O_Z, q.z);
		if(Cambia(t.zFunc, q.zFunc)) Apuntar(O_Z_FUNC, q.zFunc);
		if(q.caps[0])	//sin mezcla, cómo se mezcla da igual
		{
			if(Cambia(t.mezcla, q.mezcla)) Apuntar(O_MEZCLA, q.mezcla[0], q.mezcla[1], q.mezcla[2], q.mezcla[3]);
			if(Cambia(t.mezclaEq, q.mezclaEq)) Apuntar(O_MEZCLA_EQ, q.mezclaEq[0], q.mezclaEq[1]);
			if(Cambia(t.mezclaColor, q.mezclaColor)) Apuntar(O_MEZCLA_COLOR, q.mezclaColor[0], q.mezclaColor[1], q.mezclaColor[2], q.mezclaColor[3]);
		}
		SincronizarTexturas();
	}
	static bool Poner(GLenum modo, const void* vertices, u32 cuantos, u32 paso, const u32* indices, u32 cuantosIndices);
	static void SoltarCapas();
	static void SoltarSiUsa(GLuint textura);
	void Vaciar()
	{
		SoltarTodo();
		SincronizarDibujo(false);
		auto& q = s_quiere;
		auto& t = s_tiene;
		if(Cambia(t.fbLectura, q.fbLectura)) Apuntar(O_FB, GL_READ_FRAMEBUFFER, q.fbLectura);
		if(Cambia(t.buferVertices, q.buferVertices)) Apuntar(O_BUFER, GL_ARRAY_BUFFER, q.buferVertices);
		if(Cambia(t.buferParametros, q.buferParametros)) Apuntar(O_BUFER, GL_UNIFORM_BUFFER, q.buferParametros);
		EnUnidad(q.unidad);
		VaciarCola();
	}

	void TrasMejora()
	{
		auto& t = s_tiene;
		for(bool& c : t.caps) c = false;
		t.programa = t.vao = t.fbDibujo = t.fbLectura = 0;
		for(GLint& v : t.viewport) v = -1;
		t.color = 15;
		t.unidad = 0;
		t.texturas[0] = t.texturas[1] = 0;
	}

	//---- Los dibujos ----

	static void Preparar()
	{
		if(s_vertices) return;
		s_vertices = static_cast<u8*>(aligned_alloc(16, CAPACIDAD_VERTICES));
		s_parametros = static_cast<u8*>(aligned_alloc(16, CAPACIDAD_PARAMETROS));
		s_texturas = static_cast<u8*>(aligned_alloc(16, CAPACIDAD_TEXTURAS));
		s_indices = static_cast<uint16_t*>(aligned_alloc(16, CAPACIDAD_INDICES * 2));
		memset(s_indices, 0, CAPACIDAD_INDICES * 2);
		memset(s_parametros, 0, CAPACIDAD_PARAMETROS);
		memset(s_vertices, 0, CAPACIDAD_VERTICES);
		::glGenBuffers(1, &s_buferParametros);
		::glGenBuffers(1, &s_buferIndices);
		//WebGL decide con el primer enlace si un búfer es de índices, y ya no cambia
		::glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, s_buferIndices);
		GLint alinear = 0;
		::glGetIntegerv(GL_UNIFORM_BUFFER_OFFSET_ALIGNMENT, &alinear);
		s_alinear = std::clamp<u32>(alinear, 16, 1024);
	}
	void Parametros(u32 bloque, const void* datos, u32 tam)
	{
		auto& b = s_bloques[bloque];
		if(b.tam == tam && Iguales(b.datos, datos, tam)) return;
		b.tam = tam;
		memcpy(b.datos, datos, tam);
		b.nuevo = true;
		b.sumado = false;
	}
	static void SincronizarParametros()
	{
		for(u32 i = 0; i < 2; i++)
		{
			auto& b = s_bloques[i];
			if(!b.tam || (!b.nuevo && b.desde != NADA)) continue;
			b.nuevo = false;
			u32 desde = NADA;
			for(auto& a : b.antes)
				if(a.desde != NADA && a.tam == b.tam && Iguales(s_parametros + a.desde, b.datos, b.tam)) desde = a.desde;
			if(desde == NADA)
			{
				desde = (s_finParametros + s_alinear - 1) / s_alinear * s_alinear;
				memcpy(s_parametros + desde, b.datos, b.tam);
				s_finParametros = desde + b.tam;
				auto& a = b.antes[b.turno++ & 7];
				a.desde = desde;
				a.tam = b.tam;
			}
			if(Cambia(b.desde, desde) | Cambia(b.tamPuesto, b.tam)) Apuntar(O_PARAMETROS, i, s_buferParametros, desde, b.tam);
		}
	}

	//---- Las capas (v0.135.0) ----
	//
	//Un juego que pinta con varias capas (el color, la luz, el brillo) manda cada trozo de la escena con todas las suyas, y
	//después el siguiente: en cada una cambian el sombreador, la mezcla, las máscaras y la textura. En una carrera de Need for
	//Speed: Most Wanted son 1.600 dibujos por imagen de unos ocho triángulos. Aquí las capas esperan, y cuando se acaban los
	//trozos van todas las de la primera, después todas las de la segunda...
	//
	//El resultado es el mismo: el trozo tapa lo que tiene debajo, así que en cada punto solo quedan las capas del que está
	//delante, y las de los que están detrás no pasan la prueba de profundidad. Lo único que podría cambiar es que dos trozos
	//tengan la misma profundidad en un punto: si se repite un triángulo, o es plano y de frente, no se espera.
	bool g_capas = true;
	struct Tanda
	{
		Estado estado;
		GLint parametros[UNIDADES][T_CUANTOS];
		Textura* deUnidad[UNIDADES];
		u8 bloques[2][256];
		u32 tam[2];
		GLenum modo;
		u32 vertices;
		std::vector<u8> datos;
		std::vector<u32> indices;
	};
	struct Capa
	{
		std::vector<Tanda> tandas;	//se reutilizan
		u32 n = 0;
	};
	enum { CAPAS = 4, PUNTO = 12 };	//x, y, z: el principio de cada vértice
	static constexpr u32 MAXIMO_CAPAS = 1 << 20;
	static Capa s_capas[CAPAS];
	static u32 s_esperan = 0;		//bytes de vértices esperando
	static u32 s_colorCapas = 0;	//lo que escriben
	static Estado s_estadoCapas;	//dónde dibujan
	//El último trozo: sus vértices siguen en la zona mientras no se vacíe
	static struct { bool vale = false, lleno = false; u32 desde = 0, cuantos = 0, desdeIndices = 0, indices = 0, lote = 0, nivel = 0, monton = NADA; } s_trozo;
	//Los triángulos de los trozos que tienen capas esperando
	enum { SITIOS = 1 << 14 };
	static uint64_t s_triangulos[SITIOS];
	static u32 s_usados[SITIOS / 2];	//para vaciarla sin recorrerla entera
	static u32 s_cuantosTriangulos = 0;

	bool Mezcla()
	{
		const auto& q = s_quiere;
		return q.caps[0] && !(q.mezcla[0] == GL_ONE && q.mezcla[1] == GL_ZERO && q.mezcla[2] == GL_ONE && q.mezcla[3] == GL_ZERO && q.mezclaEq[0] == GL_FUNC_ADD && q.mezclaEq[1] == GL_FUNC_ADD);
	}

	static uint64_t Punto(const u8* v)
	{
		u32 p[3];
		memcpy(p, v, PUNTO);
		uint64_t h = (p[0] | (static_cast<uint64_t>(p[1]) << 32)) * 0x9E3779B97F4A7C15ull;
		h = (h ^ (h >> 32) ^ p[2]) * 0xD6E8FEB86659FD93ull;
		return h ^ (h >> 32);
	}
	//Lo de cada triángulo, sin importar por qué vértice empieza
	static std::vector<uint64_t> s_sumas;
	static const uint64_t* Puntos(const u8* v, u32 cuantos, u32 paso)
	{
		static std::vector<uint64_t> puntos;
		if(puntos.size() < cuantos) puntos.resize(cuantos * 2);
		uint64_t* const p = puntos.data();
		for(u32 i = 0; i < cuantos; i++) p[i] = Punto(v + i * paso);
		return p;
	}
	static void Sumar(const u8* v, u32 cuantos, u32 paso, const u32* indices, u32 n)
	{
		const uint64_t* const puntos = Puntos(v, cuantos, paso);
		const u32 triangulos = (n ? n : cuantos) / 3;
		s_sumas.resize(triangulos);
		if(n)
			for(u32 i = 0; i < triangulos; i++) s_sumas[i] = (puntos[indices[i * 3]] + puntos[indices[i * 3 + 1]] + puntos[indices[i * 3 + 2]]) | 1;
		else
			for(u32 i = 0; i < triangulos; i++) s_sumas[i] = (puntos[i * 3] + puntos[i * 3 + 1] + puntos[i * 3 + 2]) | 1;
	}
	static bool EstaTriangulo(uint64_t t)
	{
		for(u32 i = static_cast<u32>(t >> 40) % SITIOS; s_triangulos[i]; i = (i + 1) % SITIOS)
			if(s_triangulos[i] == t) return true;
		return false;
	}
	static void ApuntarTriangulo(uint64_t t)
	{
		u32 i = static_cast<u32>(t >> 40) % SITIOS;
		while(s_triangulos[i]) i = (i + 1) % SITIOS;
		s_triangulos[i] = t;
		s_usados[s_cuantosTriangulos++] = i;
	}
	static bool MismoSitio(const Estado& a, const Estado& b)
	{
		return a.fbDibujo == b.fbDibujo && a.vao == b.vao && Iguales(a.viewport, b.viewport, sizeof(a.viewport)) && Iguales(a.scissor, b.scissor, sizeof(a.scissor)) &&
		       a.caps[2] == b.caps[2] && a.caps[3] == b.caps[3];
	}
	static bool MismoEstado(const Estado& a, const Estado& b)
	{
		if(a.programa != b.programa || a.color != b.color || a.z != b.z || a.zFunc != b.zFunc || !Iguales(a.caps, b.caps, sizeof(a.caps)) || !Iguales(a.texturas, b.texturas, sizeof(a.texturas))) return false;
		return !a.caps[0] || (Iguales(a.mezcla, b.mezcla, sizeof(a.mezcla)) && Iguales(a.mezclaEq, b.mezclaEq, sizeof(a.mezclaEq)) && Iguales(a.mezclaColor, b.mezclaColor, sizeof(a.mezclaColor)));
	}
	//Lo que quiere Play! ahora, para volver a ponerlo después de dibujar lo que esperaba
	struct Ahora
	{
		const Estado estado = s_quiere;
		Textura* deUnidad[UNIDADES];
		const Bloque bloques[2] = {s_bloques[0], s_bloques[1]};
		Ahora() { memcpy(deUnidad, s_deUnidad, sizeof(deUnidad)); }
		~Ahora()
		{
			s_quiere = estado;
			memcpy(s_deUnidad, deUnidad, sizeof(deUnidad));
			for(u32 k = 0; k < 2; k++) Parametros(k, bloques[k].datos, bloques[k].tam);
		}
	};
	static void Empezar(Tanda& t, GLenum modo)
	{
		t.estado = s_quiere;
		t.modo = modo;
		t.vertices = 0;
		t.datos.clear();
		t.indices.clear();
		memcpy(t.deUnidad, s_deUnidad, sizeof(t.deUnidad));
		for(u32 k = 0; k < UNIDADES; k++)
			if(s_deUnidad[k]) memcpy(t.parametros[k], s_deUnidad[k]->quiere, sizeof(t.parametros[k]));
		for(u32 k = 0; k < 2; k++)
		{
			t.tam[k] = s_bloques[k].tam;
			memcpy(t.bloques[k], s_bloques[k].datos, s_bloques[k].tam);
		}
	}
	static void Unir(Tanda& t, const u8* vertices, u32 cuantos, u32 paso, const u32* indices, u32 n)
	{
		for(u32 i = 0; i < n; i++) t.indices.push_back(indices[i] + t.vertices);
		t.datos.insert(t.datos.end(), vertices, vertices + cuantos * paso);
		t.vertices += cuantos;
	}
	static void Sacar(Tanda& t)
	{
		s_quiere = t.estado;
		memcpy(s_deUnidad, t.deUnidad, sizeof(s_deUnidad));
		GLint antes[UNIDADES][T_CUANTOS];
		for(u32 k = 0; k < UNIDADES; k++)
		{
			if(!t.deUnidad[k]) continue;
			memcpy(antes[k], t.deUnidad[k]->quiere, sizeof(antes[k]));
			memcpy(t.deUnidad[k]->quiere, t.parametros[k], sizeof(antes[k]));
		}
		for(u32 k = 0; k < 2; k++) Parametros(k, t.bloques[k], t.tam[k]);
		Poner(t.modo, t.datos.data(), t.vertices, static_cast<u32>(t.datos.size() / t.vertices), t.indices.data(), t.indices.size());
		for(u32 k = UNIDADES; k-- > 0;)
			if(t.deUnidad[k]) memcpy(t.deUnidad[k]->quiere, antes[k], sizeof(antes[k]));
	}
	//---- Los montones (v0.147.0) ----
	//
	//Un juego con mucha geometría manda la escena por trozos de la memoria de la VU1, y en cada uno cambia varias veces de
	//textura: en una imagen de Jak and Daxter, 1.368 dibujos opacos con 77 texturas. Los dibujos que escriben todo o nada en
	//cada punto (sin mezcla, y la prueba de alfa quita el punto entero) y se quedan con el que está delante dan lo mismo en
	//cualquier orden, así que aquí van a un montón por textura y estado, y cada montón es un solo dibujo.
	//
	//Lo único que depende del orden son dos puntos a la misma profundidad: gana el último. Por eso un dibujo plano y de
	//frente no espera, y uno que repita un triángulo de los que esperan empieza otro montón, detrás de todos. Mirarlos todos
	//cuesta más que lo que se ahorra: con el primero y el último de cada dibujo y uno de cada 16 (los mismos siempre, por su
	//suma) se ve cualquier pieza que se pinte dos veces.
	bool g_montones = true;
	struct Monton
	{
		uint64_t suma = 0;
		Estado estado;
		GLint parametros[UNIDADES][T_CUANTOS];
		Textura* deUnidad[UNIDADES];
		u8 bloques[2][256];
		u32 tam[2];
		std::vector<uint16_t> indices;	//ya en la zona de los vértices
		u32 n = 0;	//cuántos valen
	};
	static std::vector<Monton> s_montones;	//se reutilizan
	static u32 s_indicesMontones = 0;
	//La muestra de los triángulos que esperan
	enum : u32 { SITIOS_MONTON = 1 << 13, MAXIMO_MUESTRA = 1 << 12 };
	static u32 s_sitiosMonton[SITIOS_MONTON];
	static std::vector<u32> s_usadosMonton;

	//True si ya estaba
	static bool ApuntarMonton(uint64_t t)
	{
		const u32 ficha = static_cast<u32>(t >> 16) | 1;
		u32 i = static_cast<u32>(t >> 51);
		for(; s_sitiosMonton[i]; i = (i + 1) % SITIOS_MONTON)
			if(s_sitiosMonton[i] == ficha) return true;
		s_sitiosMonton[i] = ficha;
		s_usadosMonton.push_back(i);
		return false;
	}
	static void OlvidarTriangulos()
	{
		for(u32 i : s_usadosMonton) s_sitiosMonton[i] = 0;
		s_usadosMonton.clear();
	}
	static uint64_t SumaEstado()
	{
		uint64_t h = s_quiere.programa;
		const auto mete = [&h](uint64_t v) { h = (h ^ v) * 0x9E3779B97F4A7C15ull, h ^= h >> 29; };
		for(u32 k = 0; k < UNIDAD_SUBIDAS; k++) mete(s_quiere.texturas[k]);
		//Los parámetros se repiten de un dibujo a otro, sobre todo los de uno de los dos bloques: su suma se guarda (v0.216.0)
		for(auto& b : s_bloques)
		{
			if(!b.sumado)
			{
				uint64_t g = b.tam, v[2];
				for(u32 i = 0; i + 16 <= b.tam; i += 16)
				{
					memcpy(v, b.datos + i, 16);
					g = ((g ^ v[0]) * 0x9E3779B97F4A7C15ull) ^ (v[1] * 0xD6E8FEB86659FD93ull);
					g ^= g >> 29;
				}
				b.suma = g;
				b.sumado = true;
			}
			mete(b.suma);
		}
		return h;
	}
	static bool EsDe(const Monton& m, uint64_t suma)
	{
		if(m.suma != suma || !MismoEstado(m.estado, s_quiere)) return false;
		for(u32 k = 0; k < 2; k++)
			if(m.tam[k] != s_bloques[k].tam || !Iguales(m.bloques[k], s_bloques[k].datos, m.tam[k])) return false;
		for(u32 k = 0; k < UNIDADES; k++)
			if(s_deUnidad[k] && !Iguales(m.parametros[k], s_deUnidad[k]->quiere, sizeof(m.parametros[k]))) return false;
		return true;
	}
	static void EnlazarIndices()
	{
		if(std::find(std::begin(s_vaosIndices), std::end(s_vaosIndices), s_tiene.vao) == std::end(s_vaosIndices))
		{
			s_vaosIndices[s_turnoVaos++ & 3] = s_tiene.vao;
			Apuntar(O_BUFER, GL_ELEMENT_ARRAY_BUFFER, s_buferIndices);
		}
	}
	static void SoltarMontones()
	{
		if(!s_nMontones) return;
		const u32 cuantos = s_nMontones;
		s_nMontones = 0;	//su sitio en la cola ya se puede usar
		s_indicesMontones = 0;
		s_trozo.vale = false;
		OlvidarTriangulos();
		const Ahora ahora;
		for(u32 i = 0; i < cuantos; i++)
		{
			auto& m = s_montones[i];
			s_quiere = m.estado;
			memcpy(s_deUnidad, m.deUnidad, sizeof(s_deUnidad));
			GLint antes[UNIDADES][T_CUANTOS];
			for(u32 k = 0; k < UNIDADES; k++)
			{
				if(!m.deUnidad[k]) continue;
				memcpy(antes[k], m.deUnidad[k]->quiere, sizeof(antes[k]));
				memcpy(m.deUnidad[k]->quiere, m.parametros[k], sizeof(antes[k]));
			}
			for(u32 k = 0; k < 2; k++) Parametros(k, m.bloques[k], m.tam[k]);
			SincronizarDibujo(true);
			s_dibujado = true;
			SincronizarParametros();
			EnlazarIndices();
			s_finIndices += s_finIndices & 1;
			const u32 n = m.n;
			memcpy(s_indices + s_finIndices, m.indices.data(), n * 2);
			Apuntar(O_DIBUJO_INDICES, GL_TRIANGLES, s_finIndices, n);
			s_finIndices += n;
			s_ultimoDibujo = NADA;
			s_dibujos++;
			m.n = 0;
			for(u32 k = UNIDADES; k-- > 0;)
				if(m.deUnidad[k]) memcpy(m.deUnidad[k]->quiere, antes[k], sizeof(antes[k]));
		}
	}
	//True si el dibujo espera en un montón
	static bool Amontonar(const u8* v, u32 cuantos, u32 paso, const u32* indices, u32 n)
	{
		static constexpr u32 SITIO_PARAMETROS = 2 * 1024;
		const u32 bytes = cuantos * paso;
		if(n < 3 || cuantos > MAXIMO_INDICE / 2 || n > CAPACIDAD_INDICES / 4) return false;
		u32 z0, z;
		memcpy(&z0, v + 8, 4);
		bool plano = true;
		for(u32 i = 1; plano && i < cuantos; i++) memcpy(&z, v + i * paso + 8, 4), plano = z == z0;
		if(plano) return false;
		if(s_nMontones)
		{
			const auto& e = s_montones[0].estado;
			if(!MismoSitio(e, s_quiere) || e.color != s_quiere.color) SoltarMontones();
		}
		if(s_nMontones == MAXIMO_MONTONES || s_n + SITIO_DIBUJO + (s_nMontones + 1) * SITIO_MONTON > PALABRAS || s_finVertices + bytes > CAPACIDAD_VERTICES ||
		   s_finParametros + (s_nMontones + 1) * SITIO_PARAMETROS / (s_alinear > 256 ? 1 : 4) > CAPACIDAD_PARAMETROS || s_finVertices / paso + cuantos > MAXIMO_INDICE ||
		   s_finIndices + s_indicesMontones + s_nMontones + n + 2 > CAPACIDAD_INDICES || s_usadosMonton.size() + n / 3 / 4 + 2 > MAXIMO_MUESTRA) VaciarCola();
		const uint64_t suma = SumaEstado();
		u32 cual = s_nMontones;
		while(cual > 0 && !EsDe(s_montones[cual - 1], suma)) cual--;
		cual = cual ? cual - 1 : NADA;
		bool repetido = false;
		//De los triángulos, el primero, el último y uno de cada 16, elegidos por su suma para que sean los mismos si se repiten
		const uint64_t* const puntos = Puntos(v, cuantos, paso);
		const auto suma3 = [&](u32 i) { return (puntos[indices[i]] + puntos[indices[i + 1]] + puntos[indices[i + 2]]) | 1; };
		const auto apunta = [&](uint64_t t) {
			if(s_usadosMonton.size() < MAXIMO_MUESTRA) repetido |= ApuntarMonton(t);
		};
		const u32 ultimo = n / 3 * 3 - 3;
		apunta(suma3(0));
		for(u32 i = 3; i < ultimo; i += 3)
			if(const uint64_t t = suma3(i); !((t >> 8) & 15)) [[unlikely]] apunta(t);
		if(ultimo) apunta(suma3(ultimo));
		if(repetido && cual != NADA && cual + 1 != s_nMontones) cual = NADA;
		g_cuenta.dibujos++;
		if(cual == NADA)
		{
			cual = s_nMontones++;
			if(cual == s_montones.size()) s_montones.emplace_back();
			auto& m = s_montones[cual];
			m.suma = suma;
			m.estado = s_quiere;
			memcpy(m.deUnidad, s_deUnidad, sizeof(m.deUnidad));
			for(u32 k = 0; k < UNIDADES; k++)
				if(s_deUnidad[k]) memcpy(m.parametros[k], s_deUnidad[k]->quiere, sizeof(m.parametros[k]));
			for(u32 k = 0; k < 2; k++)
			{
				m.tam[k] = s_bloques[k].tam;
				memcpy(m.bloques[k], s_bloques[k].datos, m.tam[k]);
			}
		}
		else
		{
			g_cuenta.fundidos++;
			g_cuenta.montones += cual + 1 != s_nMontones;
		}
		auto& monton = s_montones[cual];
		const u32 primero = s_finVertices / paso;
		s_trozo.desde = s_finVertices;
		s_trozo.monton = cual;
		s_trozo.desdeIndices = monton.n;
		memcpy(s_vertices + s_finVertices, v, bytes);
		s_finVertices += bytes;
		if(monton.indices.size() < monton.n + n) monton.indices.resize((monton.n + n) * 2 + 1024);
		uint16_t* d = monton.indices.data() + monton.n;
		const v128_t suman = wasm_i32x4_splat(primero);
		for(u32 i = 0; i < n; i += 8)
		{
			if(i + 8 > n)
			{
				for(; i < n; i++) d[i] = static_cast<uint16_t>(indices[i] + primero);
				break;
			}
			wasm_v128_store(d + i, wasm_u16x8_narrow_i32x4(wasm_i32x4_add(wasm_v128_load(indices + i), suman), wasm_i32x4_add(wasm_v128_load(indices + i + 4), suman)));
		}
		monton.n += n;
		s_indicesMontones += n;
		s_ultimoDibujo = NADA;	//sus vértices no van seguidos con los del siguiente
		return true;
	}

	//Pone lo que espera, capa a capa. Los montones, antes: las capas van encima
	static void SoltarCapas()
	{
		SoltarMontones();
		if(!s_esperan) return;
		s_esperan = 0;
		s_colorCapas = 0;
		while(s_cuantosTriangulos) s_triangulos[s_usados[--s_cuantosTriangulos]] = 0;
		s_trozo.vale = false;
		const Ahora ahora;
		for(auto& capa : s_capas)
		{
			for(u32 i = 0; i < capa.n; i++) Sacar(capa.tandas[i]);
			capa.n = 0;
		}
	}
	//Una capa del último trozo: espera a las demás. False si hay que hacerla ya
	static bool Esperar(GLenum modo, const u8* vertices, u32 cuantos, u32 paso, const u32* indices, u32 n)
	{
		auto& t = s_trozo;
		if(!t.vale || !t.lleno || t.indices != n || (!n && t.cuantos != cuantos) || t.lote != g_cuenta.lotes || t.nivel >= CAPAS) return false;
		if(s_quiere.color & ~s_estadoCapas.color) return false;
		if(!MismoSitio(s_estadoCapas, s_quiere) || s_estadoCapas.zFunc != s_quiere.zFunc) return false;
		const u8* base = s_vertices + t.desde;
		bool plano = true;
		u32 z0, z;
		memcpy(&z0, vertices + 8, 4);
		for(u32 i = 0; i < cuantos; i++)
		{
			memcpy(&z, vertices + i * paso + 8, 4);
			plano = plano && z == z0;
		}
		if(plano) return false;
		//Los mismos triángulos: casi siempre, también con los vértices repartidos igual
		const uint16_t* deBase = (t.monton != NADA ? s_montones[t.monton].indices.data() : s_indices) + t.desdeIndices;
		const u32 primero = t.desde / paso;
		bool igual = t.cuantos == cuantos;
		for(u32 i = 0; igual && i < n; i++) igual = deBase[i] == indices[i] + primero;
		if(igual)
		{
			for(u32 i = 0; i < cuantos; i++)
				if(!Iguales(base + i * paso, vertices + i * paso, PUNTO)) return false;
		}
		else
		{
			for(u32 i = 0; i < n; i++)
				if(!Iguales(s_vertices + deBase[i] * paso, vertices + indices[i] * paso, PUNTO)) return false;
		}
		if(t.nivel == 0)
		{
			//La primera de este trozo: sus triángulos no se pueden repetir en los que vengan
			if(s_cuantosTriangulos + (n ? n : cuantos) / 3 > SITIOS / 2) return false;
			Sumar(vertices, cuantos, paso, indices, n);
			for(uint64_t t : s_sumas) ApuntarTriangulo(t);
		}
		auto& capa = s_capas[t.nivel++];
		const u32 bytes = cuantos * paso;
		Tanda* ultima = capa.n ? &capa.tandas[capa.n - 1] : nullptr;
		const auto iguales = [&]() {
			if(!ultima || ultima->modo != modo || ultima->indices.empty() != !n || !MismoEstado(ultima->estado, s_quiere)) return false;
			for(u32 k = 0; k < 2; k++)
				if(ultima->tam[k] != s_bloques[k].tam || !Iguales(ultima->bloques[k], s_bloques[k].datos, s_bloques[k].tam)) return false;
			for(u32 k = 0; k < UNIDADES; k++)
				if(s_deUnidad[k] && !Iguales(ultima->parametros[k], s_deUnidad[k]->quiere, sizeof(ultima->parametros[k]))) return false;
			return true;
		};
		if(!iguales())
		{
			if(capa.n == capa.tandas.size()) capa.tandas.emplace_back();
			ultima = &capa.tandas[capa.n++];
			Empezar(*ultima, modo);
		}
		Unir(*ultima, vertices, cuantos, paso, indices, n);
		s_esperan += bytes;
		s_colorCapas |= s_quiere.color;
		g_cuenta.capas++;
		return true;
	}
	//Un trozo nuevo con capas esperando: que no deje a la vista nada que ellas cambien
	static bool Tapa(const u8* vertices, u32 cuantos, u32 paso, const u32* indices, u32 n)
	{
		if((s_colorCapas & ~s_quiere.color) || !MismoSitio(s_estadoCapas, s_quiere) || s_estadoCapas.zFunc != s_quiere.zFunc || s_esperan > MAXIMO_CAPAS) return false;
		Sumar(vertices, cuantos, paso, indices, n);
		for(uint64_t t : s_sumas)
			if(EstaTriangulo(t)) return false;
		return true;
	}

	//---- Las esperas (v0.138.0) ----
	//
	//La prueba de alfa de destino lee una copia de la imagen hecha justo antes del dibujo, y cada copia corta la pasada: la
	//tarjeta gráfica del iPhone guarda la imagen y la profundidad enteras y las vuelve a leer. En una carrera de Gran Turismo 4
	//son 22 por imagen, dos o tres por pieza de cada coche. Aquí esos dibujos esperan, y también los siguientes que toquen a
	//alguno que espera; los demás se dibujan ya. Al soltarlos van por niveles: todas las copias de un nivel, que solo dependen
	//de los anteriores, y después sus dibujos.
	//
	//Dos dibujos que no se tocan dan lo mismo en cualquier orden, y los que se tocan conservan el suyo: sale la misma imagen.
	bool g_esperas = true;
	//Qué cuadros de 16 x 16 puntos toca cada dibujo (v0.141.0). Por el rectángulo que lo rodea, casi todas las piezas de un coche
	//se tocan, y cada una esperaba a la anterior
	bool g_porCuadros = true;
	bool g_esperaRapida = true;
	struct Cuadros
	{
		uint64_t filas[64];
		void Vaciar() { memset(filas, 0, sizeof(filas)); }
		void Poner(float x0, float y0, float x1, float y1)
		{
			const auto cuadro = [](float v) { return static_cast<int>(std::clamp(v, 0.0f, 1023.0f)) >> 4; };
			const int a = cuadro(x0), b = cuadro(x1), desde = cuadro(y0), hasta = cuadro(y1);
			const uint64_t fila = (~0ull << a) & (~0ull >> (63 - b));
			for(int y = desde; y <= hasta; y++) filas[y] |= fila;
		}
		//Lo mismo, con los cuadros ya calculados
		void PonerCuadros(int a, int desde, int b, int hasta)
		{
			const uint64_t fila = (~0ull << a) & (~0ull >> (63 - b));
			for(int y = desde; y <= hasta; y++) filas[y] |= fila;
		}
		bool Toca(const Cuadros& otros) const
		{
			uint64_t t = 0;
			for(int y = 0; y < 64; y++) t |= filas[y] & otros.filas[y];
			return t != 0;
		}
	};
	struct Espera
	{
		Tanda tanda;
		float x0, y0, x1, y1;
		Cuadros cuadros;
		u32 nivel;
		bool copia;
		GLint copiaX, copiaY, copiaAncho, copiaAlto;
		GLuint copiaTextura, copiaFb;
	};
	enum { MAXIMO_ESPERAS = 256, MAXIMO_BYTES_ESPERAS = 4 << 20 };
	static std::vector<Espera> s_esperas;	//se reutilizan
	static u32 s_nEsperas = 0, s_bytesEsperas = 0, s_niveles = 0;
	static struct { bool vale = false; GLint x, y; GLsizei w, h; GLuint textura, fb; } s_copiaPrevia;

	void CopiaPrevia(GLint x, GLint y, GLsizei w, GLsizei h)
	{
		s_copiaPrevia = {true, x, y, w, h, s_quiere.texturas[s_quiere.unidad], s_quiere.fbLectura};
	}
	static void SoltarEsperas()
	{
		if(!s_nEsperas) return;
		const u32 n = s_nEsperas;
		s_nEsperas = s_bytesEsperas = 0;
		s_trozo.vale = false;
		const Ahora ahora;
		//Por niveles, cada uno en su orden
		static u32 orden[MAXIMO_ESPERAS];
		static u32 desde[MAXIMO_ESPERAS + 2];
		memset(desde, 0, (s_niveles + 2) * sizeof(u32));
		for(u32 i = 0; i < n; i++) desde[s_esperas[i].nivel + 1]++;
		for(u32 i = 0; i <= s_niveles; i++) desde[i + 1] += desde[i];
		for(u32 i = 0; i < n; i++) orden[desde[s_esperas[i].nivel]++] = i;
		for(u32 a = 0, b = 0; a < n; a = b)
		{
			const u32 nivel = s_esperas[orden[a]].nivel;
			while(b < n && s_esperas[orden[b]].nivel == nivel) b++;
			for(u32 i = a; i < b; i++)
			{
				const auto& e = s_esperas[orden[i]];
				if(!e.copia) continue;
				HacerSitio();
				if(Cambia(s_tiene.fbLectura, e.copiaFb)) Apuntar(O_FB, GL_READ_FRAMEBUFFER, e.copiaFb);
				PonerTextura(UNIDAD_SUBIDAS, e.copiaTextura);
				EnUnidad(UNIDAD_SUBIDAS);
				Apuntar(O_TEX_COPIAR, 0, e.copiaX, e.copiaY, e.copiaX, e.copiaY, e.copiaAncho, e.copiaAlto);
				CortarPasada("copia de la imagen para un dibujo");
			}
			for(u32 i = a; i < b; i++) Sacar(s_esperas[orden[i]].tanda);
		}
		s_niveles = 0;
	}
	//---- Los apartes (v0.138.0) ----
	//
	//Need for Speed: Most Wanted y Burnout 3 dibujan a la vez la carrera y lo que reflejan los coches, tres imágenes de 64 x 64:
	//un trozo del escenario en la pantalla, el mismo en una de ellas, el siguiente en la pantalla... De 40 a 60 cambios de
	//imagen por campo, y en cada uno la tarjeta gráfica del iPhone guarda la imagen y la profundidad enteras y las vuelve a
	//leer. Aquí lo que va a una imagen bastante más pequeña que la principal espera y se dibuja junto.
	//
	//Lo que se dibuja en imágenes distintas da lo mismo en cualquier orden mientras ninguno lea lo que dibuja el otro ni
	//compartan la profundidad: en cuanto pasa, se suelta antes todo lo que espera, en su orden.
	bool g_apartes = true;
	struct Aparte
	{
		GLuint fb = 0, profundidad = 0;
		std::vector<Tanda> tandas;	//se reutilizan
		u32 n = 0;
	};
	enum { MAXIMO_APARTES = 8, MAXIMO_TANDAS_APARTE = 512, MAXIMO_BYTES_APARTE = 2 << 20 };
	static Aparte s_apartes[MAXIMO_APARTES];
	static u32 s_nApartes = 0, s_tandasAparte = 0, s_bytesAparte = 0, s_turnoAparte = 1;
	static GLuint s_principal = 0;
	static uint64_t s_areaPrincipal = 0;

	static void SoltarApartes()
	{
		if(!s_nApartes) return;
		const u32 n = s_nApartes;
		s_nApartes = s_tandasAparte = s_bytesAparte = 0;
		s_turnoAparte++;
		s_trozo.vale = false;
		const Ahora ahora;
		for(u32 i = 0; i < n; i++)
			for(u32 k = 0; k < s_apartes[i].n; k++) Sacar(s_apartes[i].tandas[k]);
	}
	static void SoltarTiras();
	static bool HayTiras();
	static void SoltarOtros()
	{
		SoltarCapas();
		SoltarEsperas();
		SoltarApartes();
	}
	//Las tiras, antes: si salen como llegaron, pasan por lo demás
	static void SoltarTodo()
	{
		SoltarTiras();
		SoltarOtros();
	}
	//True si el dibujo espera aparte
	static bool Apartar(GLenum modo, const u8* v, u32 cuantos, u32 paso, u32 tipo, const u32* indices, u32 n)
	{
		const GLuint fb = s_quiere.fbDibujo;
		const uint64_t area = static_cast<uint64_t>(std::max(s_quiere.viewport[2], 0)) * std::max(s_quiere.viewport[3], 0);
		if(!s_nApartes && (fb == s_principal || area * 2 >= s_areaPrincipal))
		{
			s_areaPrincipal = (fb == s_principal) ? std::max(area, s_areaPrincipal) : area;
			s_principal = fb;
			return false;
		}
		const Marco marco = s_marcos[fb];
		const auto suya = s_datosTexturas.find(marco.textura);
		const bool conProfundidad = s_quiere.caps[1] && marco.profundidad;	//GL_DEPTH_TEST
		Aparte* aparte = nullptr;
		if(s_nApartes)
		{
			//Lee lo que está por dibujar, dibuja en lo que está por leer o comparte la profundidad con otra
			bool choca = suya != s_datosTexturas.end() && suya->second.leida == s_turnoAparte;
			for(u32 k = 0; k < 2; k++) choca |= s_deUnidad[k] && s_deUnidad[k]->pintada == s_turnoAparte;
			for(u32 i = 0; i < s_nApartes; i++)
			{
				if(s_apartes[i].fb == fb) aparte = &s_apartes[i];
				else choca |= conProfundidad && s_apartes[i].profundidad == marco.profundidad;
			}
			if(choca)
			{
				SoltarTodo();
				aparte = nullptr;
			}
			else if(s_tandasAparte >= MAXIMO_TANDAS_APARTE || s_bytesAparte > MAXIMO_BYTES_APARTE)
			{
				//Demasiado para una imagen pequeña: ahora es la principal
				SoltarTodo();
				s_principal = fb;
				s_areaPrincipal = area;
				return false;
			}
		}
		const bool principal = fb == s_principal || area * 2 >= s_areaPrincipal;
		if(principal || !marco.textura || (tipo & T_DESTINO) || s_copiaPrevia.vale || (!aparte && s_nApartes == MAXIMO_APARTES) ||
		   (conProfundidad && marco.profundidad == s_marcos[s_principal].profundidad))
		{
			if(aparte) SoltarTodo();	//lo suyo, antes
			if(principal)
			{
				s_areaPrincipal = (fb == s_principal) ? std::max(area, s_areaPrincipal) : area;
				s_principal = fb;
			}
			return false;
		}
		if(!aparte)
		{
			aparte = &s_apartes[s_nApartes++];
			aparte->fb = fb;
			aparte->profundidad = 0;
			aparte->n = 0;
		}
		if(conProfundidad) aparte->profundidad = marco.profundidad;
		if(suya != s_datosTexturas.end()) suya->second.pintada = s_turnoAparte;
		for(u32 k = 0; k < 2; k++)
			if(s_deUnidad[k]) s_deUnidad[k]->leida = s_turnoAparte;
		if(aparte->n == aparte->tandas.size()) aparte->tandas.emplace_back();
		auto& t = aparte->tandas[aparte->n++];
		Empezar(t, modo);
		Unir(t, v, cuantos, paso, indices, n);
		s_tandasAparte++;
		s_bytesAparte += cuantos * paso;
		return true;
	}
	//Las que son o han sido de una imagen: en ellas se dibuja
	static std::unordered_set<GLuint> s_deImagen;
	void FramebufferTexture2D(GLenum destino, GLenum sitio, GLenum tipo, GLuint textura, GLint nivel)
	{
		if(textura) s_deImagen.insert(textura);
		Directa(::glFramebufferTexture2D, destino, sitio, tipo, textura, nivel);
		if(g_activo && destino != GL_READ_FRAMEBUFFER && sitio == GL_COLOR_ATTACHMENT0) s_marcos[s_quiere.fbDibujo].textura = textura;
	}
	//Una textura que va a cambiar o a borrarse: lo que espera la usa como está
	static void SoltarSiUsa(GLuint textura)
	{
		if(HayTiras()) return SoltarTodo();
		if(!s_esperan && !s_nEsperas && !s_nApartes && !s_nMontones) return;
		if(s_deImagen.count(textura)) return SoltarTodo();
		const auto usa = [textura](const Tanda& t) {
			for(GLuint otra : t.estado.texturas)
				if(otra == textura) return true;
			return false;
		};
		bool soltar = false;
		if(s_esperan)
			for(const auto& capa : s_capas)
				for(u32 i = 0; i < capa.n && !soltar; i++) soltar = usa(capa.tandas[i]);
		for(u32 i = 0; i < s_nMontones && !soltar; i++)
			for(GLuint otra : s_montones[i].estado.texturas) soltar |= otra == textura;
		for(u32 i = 0; i < s_nEsperas && !soltar; i++) soltar = usa(s_esperas[i].tanda);
		if(const auto t = s_datosTexturas.find(textura); t != s_datosTexturas.end()) soltar |= t->second.leida == s_turnoAparte;
		if(soltar) SoltarTodo();
	}
	//---- Las tiras (v0.150.0) ----
	//
	//Jak and Daxter suaviza la imagen entera en 16 tiras de 32 puntos: copia una tira a una imagen pequeña (la ida), la pinta
	//mezclada sobre la principal (la vuelta), copia la siguiente... Son 32 cambios de imagen por pantalla, y en cada vuelta a
	//la principal la tarjeta gráfica del iPhone la guarda entera y la vuelve a leer. Los apartes no valen: cada vuelta lee lo
	//que se acaba de dibujar en la pequeña.
	//
	//Aquí las idas y las vueltas esperan, por pares. Cuando llega otra cosa, si hay tres pares o más, salen así:
	//  1. todas las idas, cada una a su celda de una imagen ancha (el atlas), con el visor corrido un número entero de puntos;
	//  2. de cada vuelta, solo los puntos que lee la ida siguiente (en Jak, la última columna de la tira);
	//  3. de cada ida, otra vez, solo los puntos que leen de ahí (la primera columna);
	//  4. la última celda, a la imagen pequeña de verdad, y el resto de cada vuelta.
	//Cuatro pasadas y una copia en lugar de dos por tira, y cada punto lo pinta el mismo dibujo, con los mismos vértices y
	//leyendo lo mismo que si hubieran ido una detrás de otra. GSH_OpenGL dice qué pinta y qué lee cada uno (PuchiPistaTira),
	//y aquí se comprueba que el orden nuevo no cambia lo que lee ninguno; si no, salen como llegaron.
	//
	//Lo único que no es idéntico: una vuelta lee su celda del atlas con la coordenada corrida (texMatrix y el recorte del
	//sombreador), y esa suma redondea distinto en el último bit. Con filtro puede salir un punto un nivel de 255 más claro o
	//más oscuro de vez en cuando.
	//
	//Con menos de tres pares, cada dibujo sigue por donde habría ido, como si esto no existiera.
	bool g_tiras = true;
	static struct
	{
		bool vale = false;
		PistaTira p;
	} s_pista;
	void Tira(const PistaTira& p)
	{
		if(!g_tiras || !g_activo) return;
		s_pista.vale = true;
		s_pista.p = p;
	}
	void SinTira()
	{
		s_pista.vale = false;
	}
	//Lo que lee de su textura un dibujo al pintar los puntos del a al b de un eje
	static void LeeTira(const PistaTira& p, u32 eje, GLint a, GLint b, GLint& desde, GLint& hasta, bool* fuera = nullptr)
	{
		const float ca = p.c0[eje] + static_cast<float>(a - p.primero[eje]) * p.paso[eje];
		const float cb = p.c0[eje] + static_cast<float>(b - p.primero[eje]) * p.paso[eje];
		float menor = std::min(ca, cb), mayor = std::max(ca, cb);
		if(p.recorta[eje])
		{
			menor = std::clamp(menor, p.menor[eje], p.mayor[eje]);
			mayor = std::clamp(mayor, p.menor[eje], p.mayor[eje]);
		}
		//Con filtro, los dos puntos cuyos centros rodean al pedido, menos el que no pesa: estos dibujos piden justo el
		//centro o el borde de cada punto, y el vecino de más entra con peso cero o con el error de la cuenta (menos de una
		//diezmilésima). Sin filtro es al revés: pedido justo entre dos puntos, puede caer en cualquiera
		const float margen = 1.0f / 2048.0f;
		desde = static_cast<GLint>(floorf(p.lineal ? (menor - 0.5f + margen) : (menor - margen)));
		hasta = static_cast<GLint>(floorf(p.lineal ? (mayor - 0.5f - margen) : (mayor + margen))) + (p.lineal ? 1 : 0);
		if(hasta < desde) hasta = desde;
		//(en la textura, lo de fuera es su borde; en una celda del atlas sería la de al lado)
		if(fuera) *fuera = desde < 0 || hasta > p.medidaLee[eje] - 1;
		desde = std::clamp<GLint>(desde, 0, p.medidaLee[eje] - 1);
		hasta = std::clamp<GLint>(hasta, 0, p.medidaLee[eje] - 1);
	}
	static void LeeCaja(const PistaTira& p, const GLint caja[4], GLint lee[4], bool* fueraX = nullptr)
	{
		LeeTira(p, 0, caja[0], caja[2], lee[0], lee[2], fueraX);
		LeeTira(p, 1, caja[1], caja[3], lee[1], lee[3]);
	}
	static bool Dentro(const GLint a[4], const GLint b[4])
	{
		return a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
	}
	static bool SeTocan(const GLint a[4], const GLint b[4])
	{
		return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
	}
	enum : u32 { CELDAS = 16, MINIMO_TIRAS = 3 };	//CELDAS, potencia de dos: dividir entre ella no redondea
	//Si una ida lee algo que pinta la vuelta del par anterior:
	struct Deuda
	{
		bool hay = false, hayResto = false;
		GLint debe[4];		//qué, de la caja de esa vuelta
		GLint resto[4];		//lo demás de esa caja (si queda)
		GLint fija[4];		//los puntos de la ida que lo leen
		GLint leeFija[4];	//y todo lo que leen esos puntos
	};
	struct Par
	{
		Tanda ida, vuelta;
		u32 tipoIda = 0, tipoVuelta = 0;
		PistaTira pIda, pVuelta;
		bool conVuelta = false;
		GLint cajaVuelta[4];	//lo que pinta la vuelta
		Deuda deuda;
	};
	static std::vector<Par> s_pares;	//se reutilizan
	static u32 s_nPares = 0;
	static GLuint s_fbIda = 0, s_texIda = 0, s_texLee = 0, s_fbVuelta = 0, s_texVuelta = 0;
	static GLint s_cajaIda[4];
	static struct
	{
		GLuint textura = 0, fb = 0;
		GLsizei ancho = 0, alto = 0;	//de cada celda
	} s_atlas;
	static GLint s_maximoTextura = 0;
	//El borde. Una vuelta puede leer, con muy poco peso, puntos de la imagen pequeña que su ida no pinta (en Jak, la fila de
	//debajo, con tres diezmilésimas): lo que hubiera en ella. Un dibujo propio la copia punto por punto a todas las celdas
	//antes de las idas
	static GLuint s_programaBorde = 0;
	static int s_hayBorde = 0;	//1, se puede; -1, no ha compilado

	static bool HayTiras()
	{
		return s_nPares != 0;
	}
	//Una textura con CELDAS imágenes pequeñas en fila, y su framebuffer, sin profundidad. Se hace una vez por medida
	static bool PrepararAtlas(GLsizei ancho, GLsizei alto)
	{
		if(s_atlas.textura && s_atlas.ancho == ancho && s_atlas.alto == alto) return true;
		VaciarCola();
		if(!s_maximoTextura) ::glGetIntegerv(GL_MAX_TEXTURE_SIZE, &s_maximoTextura);
		if(ancho <= 0 || alto <= 0 || ancho * static_cast<GLsizei>(CELDAS) > s_maximoTextura || alto > s_maximoTextura) return false;
		CortarPasada("el atlas de las tiras");
		if(s_atlas.textura)
		{
			s_deImagen.erase(s_atlas.textura);
			BorrarDatos(s_atlas.textura);
			::glDeleteTextures(1, &s_atlas.textura);
		}
		if(!s_atlas.fb) ::glGenFramebuffers(1, &s_atlas.fb);
		::glGenTextures(1, &s_atlas.textura);
		::glActiveTexture(GL_TEXTURE0 + UNIDAD_SUBIDAS);
		::glBindTexture(GL_TEXTURE_2D, s_atlas.textura);
		::glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGBA8, ancho * CELDAS, alto);
		::glBindFramebuffer(GL_DRAW_FRAMEBUFFER, s_atlas.fb);
		::glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, s_atlas.textura, 0);
		s_tiene.unidad = UNIDAD_SUBIDAS;
		s_tiene.texturas[UNIDAD_SUBIDAS] = s_atlas.textura;
		s_tiene.fbDibujo = s_atlas.fb;
		s_atlas.ancho = ancho;
		s_atlas.alto = alto;
		auto& marco = s_marcos[s_atlas.fb];
		marco = Marco();
		marco.textura = s_atlas.textura;
		s_datosTexturas[s_atlas.textura] = Textura();
		s_deImagen.insert(s_atlas.textura);
		if(!s_hayBorde)
		{
			static const char* VERTICES = "#version 300 es\nvoid main() { gl_Position = vec4(float(gl_VertexID & 1) * 4.0 - 1.0, float(gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }\n";
			static const char* PUNTOS = "#version 300 es\nprecision highp float;\nprecision highp int;\nuniform highp sampler2D imagen;\nuniform int ancho;\nout vec4 color;\n"
			                            "void main() { ivec2 p = ivec2(gl_FragCoord.xy); color = texelFetch(imagen, ivec2(p.x % ancho, p.y), 0); }\n";
			const auto compila = [](GLenum tipo, const char* texto) {
				const GLuint sombreador = ::glCreateShader(tipo);
				::glShaderSource(sombreador, 1, &texto, nullptr);
				::glCompileShader(sombreador);
				return sombreador;
			};
			const GLuint v = compila(GL_VERTEX_SHADER, VERTICES), p = compila(GL_FRAGMENT_SHADER, PUNTOS);
			s_programaBorde = ::glCreateProgram();
			::glAttachShader(s_programaBorde, v);
			::glAttachShader(s_programaBorde, p);
			::glLinkProgram(s_programaBorde);
			::glDeleteShader(v);
			::glDeleteShader(p);
			GLint bien = 0;
			::glGetProgramiv(s_programaBorde, GL_LINK_STATUS, &bien);
			s_hayBorde = bien ? 1 : -1;
		}
		if(s_hayBorde > 0)
		{
			::glUseProgram(s_programaBorde);
			s_tiene.programa = s_programaBorde;
			::glUniform1i(::glGetUniformLocation(s_programaBorde, "imagen"), UNIDAD_SUBIDAS);
			::glUniform1i(::glGetUniformLocation(s_programaBorde, "ancho"), ancho);
		}
		return true;
	}
	//La imagen pequeña, tal cual, a todas las celdas. Va por la cola, detrás de lo que haya
	static void LlenarAtlas()
	{
		if(s_hayBorde <= 0) return;
		HacerSitio();
		auto& t = s_tiene;
		if(Cambia(t.programa, s_programaBorde)) Apuntar(O_PROGRAMA, s_programaBorde);
		if(Cambia(t.fbDibujo, s_atlas.fb))
		{
			CortarPasada("las tiras");
			Apuntar(O_FB, GL_DRAW_FRAMEBUFFER, s_atlas.fb);
		}
		const GLint visor[4] = {0, 0, s_atlas.ancho * static_cast<GLsizei>(CELDAS), s_atlas.alto};
		if(Cambia(t.viewport, visor)) Apuntar(O_VIEWPORT, visor[0], visor[1], visor[2], visor[3]);
		for(int i = 0; i < 4; i++)
			if(Cambia(t.caps[i], false)) Apuntar(O_DISABLE, CAPS[i]);
		if(Cambia(t.color, 15u)) Apuntar(O_COLOR, 15);
		PonerTextura(UNIDAD_SUBIDAS, s_texIda);
		//Entera aunque nadie la haya leído todavía con su filtro (recién hecha pide niveles que no tiene)
		auto& datos = s_datosTexturas[s_texIda];
		if(datos.tiene[T_MIN] != GL_NEAREST && datos.tiene[T_MIN] != GL_LINEAR)
		{
			EnUnidad(UNIDAD_SUBIDAS);
			datos.tiene[T_MIN] = GL_NEAREST;
			Apuntar(O_TEX_PARAM, T_NOMBRES[T_MIN], GL_NEAREST);
		}
		Apuntar(O_DIBUJO, GL_TRIANGLES, 0, 3);
		s_dibujado = true;
		s_marcoPasada = s_atlas.fb;
		s_pasadaNueva = false;
	}
	static void DibujarYa(GLenum modo, const u8* v, u32 cuantos, u32 paso, u32 tipo, const u32* indices, u32 n);
	//Un dibujo que esperaba, por donde habría ido
	static void Repetir(Tanda& t, u32 tipo)
	{
		s_quiere = t.estado;
		memcpy(s_deUnidad, t.deUnidad, sizeof(s_deUnidad));
		GLint antes[UNIDADES][T_CUANTOS];
		for(u32 k = 0; k < UNIDADES; k++)
		{
			if(!t.deUnidad[k]) continue;
			memcpy(antes[k], t.deUnidad[k]->quiere, sizeof(antes[k]));
			memcpy(t.deUnidad[k]->quiere, t.parametros[k], sizeof(antes[k]));
		}
		for(u32 k = 0; k < 2; k++) Parametros(k, t.bloques[k], t.tam[k]);
		DibujarYa(t.modo, t.datos.data(), t.vertices, static_cast<u32>(t.datos.size() / t.vertices), tipo, t.indices.data(), static_cast<u32>(t.indices.size()));
		for(u32 k = UNIDADES; k-- > 0;)
			if(t.deUnidad[k]) memcpy(t.deUnidad[k]->quiere, antes[k], sizeof(antes[k]));
	}
	static void Recortar(Tanda& t, const GLint caja[4], GLint corre)
	{
		t.estado.caps[2] = true;	//GL_SCISSOR_TEST
		t.estado.scissor[0] = caja[0] + corre;
		t.estado.scissor[1] = caja[1];
		t.estado.scissor[2] = caja[2] - caja[0] + 1;
		t.estado.scissor[3] = caja[3] - caja[1] + 1;
	}
	static void SoltarOtros();
	static void SoltarTiras()
	{
		const u32 n = s_nPares;
		if(!n) return;
		s_nPares = 0;	//lo que pase aquí dentro ya no las ve
		s_pista.vale = false;
		const u32 enteros = s_pares[n - 1].conVuelta ? n : n - 1;
		const Ahora ahora;
		const GLsizei ancho = s_pares[0].pIda.medida[0], alto = s_pares[0].pIda.medida[1];
		if(enteros < MINIMO_TIRAS || !PrepararAtlas(ancho, alto))
		{
			//La copia de la imagen que esté apuntada es del dibujo que llega ahora (prueba de alfa de destino), no de estos:
			//repetidos con ella puesta, el primero se la quedaba y el suyo leía una copia de antes de las tiras
			const auto copia = s_copiaPrevia;
			s_copiaPrevia.vale = false;
			for(u32 i = 0; i < n; i++)
			{
				Repetir(s_pares[i].ida, s_pares[i].tipoIda);
				if(s_pares[i].conVuelta) Repetir(s_pares[i].vuelta, s_pares[i].tipoVuelta);
			}
			s_copiaPrevia = copia;
			return;
		}
		SoltarOtros();	//lo que esperaba de antes, antes
		s_trozo.vale = false;
		g_cuenta.tiras += enteros * 2;
		LlenarAtlas();
		//1. Las idas, cada una a su celda
		for(u32 i = 0; i < enteros; i++)
		{
			auto& t = s_pares[i].ida;
			t.estado.fbDibujo = s_atlas.fb;
			t.estado.viewport[0] += static_cast<GLint>(i) * ancho;
			Recortar(t, s_cajaIda, static_cast<GLint>(i) * ancho);
			Sacar(t);
		}
		//Las vueltas leen su celda: la coordenada, entre CELDAS y corrida; el recorte del sombreador, corrido
		struct Recorte { bool caps; GLint scissor[4]; };
		static std::vector<Recorte> suyo;
		suyo.resize(enteros);
		for(u32 i = 0; i < enteros; i++)
		{
			auto& t = s_pares[i].vuelta;
			suyo[i].caps = t.estado.caps[2];
			memcpy(suyo[i].scissor, t.estado.scissor, sizeof(suyo[i].scissor));
			t.estado.texturas[0] = s_atlas.textura;
			t.deUnidad[0] = &s_datosTexturas[s_atlas.textura];
			float m[16], f[8];
			memcpy(m, t.bloques[0] + 64, sizeof(m));	//texMatrix
			m[0] /= CELDAS;
			m[4] /= CELDAS;
			m[8] /= CELDAS;
			m[12] = (m[12] + static_cast<float>(i)) / CELDAS;
			memcpy(t.bloques[0] + 64, m, sizeof(m));
			memcpy(f, t.bloques[1], sizeof(f));	//textureSize, texelSize, clampMin, clampMax
			const float corre = f[0] * static_cast<float>(i);
			f[0] *= CELDAS;
			f[2] /= CELDAS;
			f[4] += corre;
			f[6] += corre;
			memcpy(t.bloques[1], f, sizeof(f));
		}
		//2. De cada vuelta, lo que lee la ida siguiente
		bool alguna = false;
		for(u32 i = 1; i < enteros; i++)
		{
			if(!s_pares[i].deuda.hay) continue;
			auto& t = s_pares[i - 1].vuelta;
			Recortar(t, s_pares[i].deuda.debe, 0);
			Sacar(t);
			alguna = true;
		}
		//3. Y de esas idas, los puntos que lo leen
		if(alguna)
			for(u32 i = 1; i < enteros; i++)
			{
				if(!s_pares[i].deuda.hay) continue;
				auto& t = s_pares[i].ida;
				Recortar(t, s_pares[i].deuda.fija, static_cast<GLint>(i) * ancho);
				Sacar(t);
			}
		//4. La imagen pequeña queda como la dejó la última ida
		{
			const GLint* c = s_cajaIda;
			HacerSitio();
			if(Cambia(s_tiene.fbLectura, s_atlas.fb)) Apuntar(O_FB, GL_READ_FRAMEBUFFER, s_atlas.fb);
			PonerTextura(UNIDAD_SUBIDAS, s_texIda);
			EnUnidad(UNIDAD_SUBIDAS);
			Apuntar(O_TEX_COPIAR, 0, c[0], c[1], c[0] + static_cast<GLint>(enteros - 1) * ancho, c[1], c[2] - c[0] + 1, c[3] - c[1] + 1);
			CortarPasada("la última tira, a su imagen");
		}
		//y el resto de cada vuelta
		for(u32 i = 0; i < enteros; i++)
		{
			auto& t = s_pares[i].vuelta;
			if(i + 1 < enteros && s_pares[i + 1].deuda.hay)
			{
				if(!s_pares[i + 1].deuda.hayResto) continue;
				Recortar(t, s_pares[i + 1].deuda.resto, 0);
			}
			else
			{
				t.estado.caps[2] = suyo[i].caps;
				memcpy(t.estado.scissor, suyo[i].scissor, sizeof(suyo[i].scissor));
			}
			Sacar(t);
		}
		//Una ida sin su vuelta: detrás de todo, a su imagen
		if(enteros < n) Sacar(s_pares[n - 1].ida);
		s_trozo.vale = false;
	}
	//True si el dibujo queda en espera
	static bool Tirar(GLenum modo, const u8* v, u32 cuantos, u32 paso, u32 tipo, const u32* indices, u32 n)
	{
		const bool vale = s_pista.vale;
		const PistaTira p = s_pista.p;
		s_pista.vale = false;
		const auto& q = s_quiere;
		const GLuint fb = q.fbDibujo;
		const auto guarda = [&](Tanda& t) {
			Empezar(t, modo);
			Unir(t, v, cuantos, paso, indices, n);
		};
		while(vale && modo == GL_TRIANGLES && !(tipo & T_DESTINO) && !s_copiaPrevia.vale && fb && q.texturas[0])
		{
			const auto marco = s_marcos.find(fb);
			if(marco == s_marcos.end() || !marco->second.textura) break;
			//Lo que pinta, con el recorte
			GLint caja[4] = {std::max(p.primero[0], 0), std::max(p.primero[1], 0), std::min(p.ultimo[0], p.medida[0] - 1), std::min(p.ultimo[1], p.medida[1] - 1)};
			if(q.caps[2])	//GL_SCISSOR_TEST
			{
				caja[0] = std::max(caja[0], q.scissor[0]);
				caja[1] = std::max(caja[1], q.scissor[1]);
				caja[2] = std::min(caja[2], q.scissor[0] + q.scissor[2] - 1);
				caja[3] = std::min(caja[3], q.scissor[1] + q.scissor[3] - 1);
			}
			if(caja[0] > caja[2] || caja[1] > caja[3]) break;
			GLint lee[4];
			bool fueraX = false;
			LeeCaja(p, caja, lee, &fueraX);
			//Una vuelta: lee la imagen pequeña, dentro de lo que tapó la ida, y pinta en otra lo que no pinta ninguna más
			if(s_nPares && !s_pares[s_nPares - 1].conVuelta)
			{
				auto& par = s_pares[s_nPares - 1];
				//(a lo ancho recorta el sombreador: en el atlas, el borde de la textura no es el de la celda)
				bool sirve = q.texturas[0] == s_texIda && fb != s_fbIda && marco->second.textura != s_texIda && p.recorta[0] && !fueraX &&
				             Dentro(lee, s_cajaIda) && (s_nPares == 1 || fb == s_fbVuelta);
				for(u32 j = 0; sirve && j + 1 < s_nPares; j++) sirve = !SeTocan(caja, s_pares[j].cajaVuelta);
				if(!sirve) break;
				if(s_nPares == 1)
				{
					s_fbVuelta = fb;
					s_texVuelta = marco->second.textura;
				}
				par.pVuelta = p;
				par.tipoVuelta = tipo;
				memcpy(par.cajaVuelta, caja, sizeof(caja));
				par.conVuelta = true;
				guarda(par.vuelta);
				return true;
			}
			//Una ida: a una imagen pequeña, de otra, y sin mezcla, profundidad ni máscaras
			const uint64_t area = static_cast<uint64_t>(std::max(q.viewport[2], 0)) * std::max(q.viewport[3], 0);
			if(!p.tapa || marco->second.textura == q.texturas[0] || fb == s_principal || area * 2 >= s_areaPrincipal || q.caps[0] || q.color != 15 ||
			   (q.caps[1] && (q.z || q.zFunc != GL_ALWAYS))) break;
			bool sigue = s_nPares && s_nPares < CELDAS && fb == s_fbIda && marco->second.textura == s_texIda && q.texturas[0] == s_texLee &&
			             Iguales(caja, s_cajaIda, sizeof(caja));
			Deuda nuevo;
			if(sigue && s_texLee == s_texVuelta)
			{
				//De la imagen que pintan las vueltas solo puede leer, de lo ya pintado, un trozo de la última, y de un lado
				const u32 k = s_nPares;
				for(u32 j = 0; sigue && j + 1 < k; j++) sigue = !SeTocan(lee, s_pares[j].cajaVuelta);
				const auto& anterior = s_pares[k - 1];
				const GLint* c = anterior.cajaVuelta;
				if(sigue && SeTocan(lee, c))
				{
					GLint* r = nuevo.debe;
					r[0] = std::max(lee[0], c[0]);
					r[1] = std::max(lee[1], c[1]);
					r[2] = std::min(lee[2], c[2]);
					r[3] = std::min(lee[3], c[3]);
					memcpy(nuevo.resto, c, sizeof(nuevo.resto));
					nuevo.hayResto = true;
					if(r[0] == c[0] && r[2] == c[2])
					{
						if(r[1] == c[1] && r[3] == c[3]) nuevo.hayResto = false;
						else if(r[1] == c[1]) nuevo.resto[1] = r[3] + 1;
						else if(r[3] == c[3]) nuevo.resto[3] = r[1] - 1;
						else sigue = false;
					}
					else if(r[1] == c[1] && r[3] == c[3])
					{
						if(r[0] == c[0]) nuevo.resto[0] = r[2] + 1;
						else if(r[2] == c[2]) nuevo.resto[2] = r[0] - 1;
						else sigue = false;
					}
					else sigue = false;
					//Los puntos de esta ida que leen de ahí
					for(u32 eje = 0; sigue && eje < 2; eje++)
					{
						GLint primero = 1, ultimo = 0;
						for(GLint a = caja[eje]; a <= caja[eje + 2]; a++)
						{
							GLint desde, hasta;
							LeeTira(p, eje, a, a, desde, hasta);
							if(desde > r[eje + 2] || hasta < r[eje]) continue;
							if(primero > ultimo) primero = a;
							ultimo = a;
						}
						if(primero > ultimo) sigue = false;
						nuevo.fija[eje] = primero;
						nuevo.fija[eje + 2] = ultimo;
					}
					if(sigue)
					{
						LeeCaja(p, nuevo.fija, nuevo.leeFija);
						//La vuelta anterior, para pintar ese trozo, no lee lo que su ida tiene que rehacer
						if(anterior.deuda.hay)
						{
							GLint suyo[4];
							LeeCaja(anterior.pVuelta, r, suyo);
							sigue = !SeTocan(suyo, anterior.deuda.fija);
						}
						//y nada de lo que rehacen las idas de antes lee de ese trozo
						for(u32 j = 0; sigue && j < k; j++)
							if(s_pares[j].deuda.hay) sigue = !SeTocan(s_pares[j].deuda.leeFija, r);
					}
					nuevo.hay = true;
				}
			}
			if(!sigue)
			{
				SoltarTiras();	//las de antes, si había
				nuevo.hay = false;
				s_fbIda = fb;
				s_texIda = marco->second.textura;
				s_texLee = q.texturas[0];
				s_fbVuelta = s_texVuelta = 0;
				memcpy(s_cajaIda, caja, sizeof(caja));
			}
			if(s_nPares == s_pares.size()) s_pares.emplace_back();
			auto& par = s_pares[s_nPares++];
			par.pIda = p;
			par.tipoIda = tipo;
			par.conVuelta = false;
			par.deuda = nuevo;
			guarda(par.ida);
			return true;
		}
		SoltarTiras();
		return false;
	}
	//True si el dibujo espera
	static bool EsperarCopia(GLenum modo, const u8* v, u32 cuantos, u32 paso, const u32* indices, u32 n)
	{
		const bool copia = s_copiaPrevia.vale;
		if(!copia && !s_nEsperas) return false;
		//En la misma imagen; el recorte de cada uno, el suyo
		if(s_nEsperas)
		{
			const auto& e = s_esperas[0].tanda.estado;
			//Y con la misma proyección (lo primero de los parámetros de los vértices), para comparar sus posiciones
			if(!Iguales(s_esperas[0].tanda.bloques[0], s_bloques[0].datos, 64) || e.fbDibujo != s_quiere.fbDibujo || !Iguales(e.viewport, s_quiere.viewport, sizeof(e.viewport)) || s_nEsperas >= MAXIMO_ESPERAS || s_bytesEsperas > MAXIMO_BYTES_ESPERAS) SoltarTodo();
			if(!copia && !s_nEsperas) return false;
		}
		//Las cuentas, de dos en dos y de cuatro en cuatro (v0.156.0): pmin y pmax hacen lo mismo que std::min y std::max, también con
		//un número que no lo es, y los cuadros salen igual que en Cuadros::Poner
		const v128_t lejos = wasm_f32x4_splat(1e30f), cerca = wasm_f32x4_splat(-1e30f);
		v128_t menor = lejos, mayor = cerca;
		for(u32 i = 0; i < cuantos; i++)
		{
			const v128_t p = wasm_v128_load64_zero(v + i * paso);
			menor = wasm_f32x4_pmin(menor, p), mayor = wasm_f32x4_pmax(mayor, p);
		}
		//Un punto o una línea ocupan más que sus vértices
		const float margen = (modo == GL_TRIANGLES) ? 1 : 3;
		const float x0 = wasm_f32x4_extract_lane(menor, 0) - margen, y0 = wasm_f32x4_extract_lane(menor, 1) - margen;
		const float x1 = wasm_f32x4_extract_lane(mayor, 0) + margen, y1 = wasm_f32x4_extract_lane(mayor, 1) + margen;
		//Si su caja no toca la de ninguno de los que esperan, no hace falta mirar triángulo a triángulo
		if(!copia && g_esperaRapida)
		{
			bool alguna = false;
			for(u32 i = 0; (i < s_nEsperas) && !alguna; i++)
			{
				const auto& e = s_esperas[i];
				alguna = !(x0 > e.x1 || x1 < e.x0 || y0 > e.y1 || y1 < e.y0);
			}
			if(!alguna) return false;
		}
		static Cuadros cuadros;
		cuadros.Vaciar();
		const u32 puntos = n ? n : cuantos;
		if(g_porCuadros && modo == GL_TRIANGLES)
		{
			const v128_t margenes = wasm_f32x4_make(-margen, -margen, margen, margen);
			const v128_t cero = wasm_f32x4_splat(0), tope = wasm_f32x4_splat(1023.0f);
			for(u32 i = 0; i + 2 < puntos; i += 3)
			{
				const v128_t a = wasm_v128_load64_zero(v + (n ? indices[i] : i) * paso);
				const v128_t b = wasm_v128_load64_zero(v + (n ? indices[i + 1] : i + 1) * paso);
				const v128_t c = wasm_v128_load64_zero(v + (n ? indices[i + 2] : i + 2) * paso);
				const v128_t desde = wasm_f32x4_pmin(wasm_f32x4_pmin(wasm_f32x4_pmin(lejos, a), b), c);
				const v128_t hasta = wasm_f32x4_pmax(wasm_f32x4_pmax(wasm_f32x4_pmax(cerca, a), b), c);
				const v128_t caja = wasm_f32x4_add(wasm_i32x4_shuffle(desde, hasta, 0, 1, 4, 5), margenes);
				const v128_t donde = wasm_i32x4_shr(wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_pmin(wasm_f32x4_pmax(caja, cero), tope)), 4);
				cuadros.PonerCuadros(wasm_i32x4_extract_lane(donde, 0), wasm_i32x4_extract_lane(donde, 1), wasm_i32x4_extract_lane(donde, 2), wasm_i32x4_extract_lane(donde, 3));
			}
		}
		else
		{
			cuadros.Poner(x0, y0, x1, y1);
		}
		u32 nivel = 0;
		bool toca = false;
		for(u32 i = 0; i < s_nEsperas; i++)
		{
			const auto& e = s_esperas[i];
			if(x0 > e.x1 || x1 < e.x0 || y0 > e.y1 || y1 < e.y0 || !cuadros.Toca(e.cuadros)) continue;
			toca = true;
			nivel = std::max(nivel, e.nivel);
		}
		if(!copia && !toca) return false;
		if(s_nEsperas == s_esperas.size()) s_esperas.emplace_back();
		auto& e = s_esperas[s_nEsperas++];
		e.x0 = x0, e.y0 = y0, e.x1 = x1, e.y1 = y1;
		e.cuadros = cuadros;
		e.nivel = nivel + (copia && toca ? 1 : 0);
		e.copia = copia;
		if(copia)
		{
			const auto& c = s_copiaPrevia;
			e.copiaX = c.x, e.copiaY = c.y, e.copiaAncho = c.w, e.copiaAlto = c.h, e.copiaTextura = c.textura, e.copiaFb = c.fb;
			s_copiaPrevia.vale = false;
		}
		s_niveles = std::max(s_niveles, e.nivel);
		s_bytesEsperas += cuantos * paso;
		Empezar(e.tanda, modo);
		Unir(e.tanda, v, cuantos, paso, indices, n);
		return true;
	}

	void Dibujar(GLenum modo, GLuint bufer, const void* vertices, u32 cuantos, u32 paso, u32 tipo, const u32* indices, u32 n)
	{
		Preparar();
		if(bufer != s_buferVertices)
		{
			SoltarTodo();
			VaciarCola();
			s_buferVertices = bufer;
		}
		const auto v = static_cast<const u8*>(vertices);
		if((s_pista.vale || s_nPares) && Tirar(modo, v, cuantos, paso, tipo, indices, n)) return;
		DibujarYa(modo, v, cuantos, paso, tipo, indices, n);
	}
	static void DibujarYa(GLenum modo, const u8* v, u32 cuantos, u32 paso, u32 tipo, const u32* indices, u32 n)
	{
		if(g_apartes && Apartar(modo, v, cuantos, paso, tipo, indices, n)) return;
		if(EsperarCopia(modo, v, cuantos, paso, indices, n)) return;
		if(!g_capas || modo != GL_TRIANGLES) tipo = T_SUELTO;
		if((tipo & T_CAPA) && Esperar(modo, v, cuantos, paso, indices, n))
		{
			g_cuenta.dibujos++;
			return;
		}
		if(s_esperan && !((tipo & T_BASE) && Tapa(v, cuantos, paso, indices, n))) SoltarCapas();
		if(g_montones && (tipo & T_OPACO) && Amontonar(v, cuantos, paso, indices, n))
		{
			s_trozo.vale = tipo & T_BASE;
		}
		else
		{
			SoltarMontones();
			const bool entero = Poner(modo, v, cuantos, paso, indices, n);
			s_trozo.vale = entero && (tipo & T_BASE) && s_finVertices >= cuantos * paso;
			s_trozo.desde = s_finVertices - cuantos * paso;
			s_trozo.desdeIndices = s_finIndices - n;
			s_trozo.monton = NADA;
		}
		if(s_trozo.vale)
		{
			s_trozo.lleno = tipo & T_LLENO;
			s_trozo.cuantos = cuantos;
			s_trozo.indices = n;
			s_trozo.lote = g_cuenta.lotes;
			s_trozo.nivel = 0;
			if(!s_esperan) s_estadoCapas = s_quiere;
			else s_estadoCapas.color &= s_quiere.color;
		}
	}
	//False si no ha cabido entero
	static bool Poner(GLenum modo, const void* vertices, u32 cuantos, u32 paso, const u32* indices, u32 n)
	{
		if(n && (cuantos > MAXIMO_INDICE || n > CAPACIDAD_INDICES))
		{
			//Más de lo que cabe en un índice: por trozos, sin ellos
			static std::vector<u8> sueltos;
			static constexpr u32 TROZO = 60000;
			for(u32 i = 0; i < n; i += TROZO)
			{
				const u32 de = std::min(TROZO, n - i);
				sueltos.resize(de * paso);
				for(u32 k = 0; k < de; k++) memcpy(sueltos.data() + k * paso, static_cast<const u8*>(vertices) + indices[i + k] * paso, paso);
				Poner(modo, sueltos.data(), de, paso, nullptr, 0);
			}
			return false;
		}
		const u32 maximo = CAPACIDAD_VERTICES / paso / 6 * 6;
		if(cuantos > maximo)
		{
			//Entero no cabe: por trozos de triángulos y líneas enteros
			for(u32 i = 0; i < cuantos; i += maximo)
				Poner(modo, static_cast<const u8*>(vertices) + i * paso, std::min(maximo, cuantos - i), paso, nullptr, 0);
			return false;
		}
		g_cuenta.dibujos++;
		const u32 bytes = cuantos * paso;
		//Todo lo del dibujo va en el mismo lote
		if(s_n + SITIO_DIBUJO > PALABRAS || s_finVertices + bytes + paso > CAPACIDAD_VERTICES || s_finParametros + 4 * std::max<u32>(s_alinear, 256) > CAPACIDAD_PARAMETROS ||
		   (n && ((s_finVertices + paso - 1) / paso + cuantos > MAXIMO_INDICE || s_finIndices + n + 1 > CAPACIDAD_INDICES))) VaciarCola();
		SincronizarDibujo(true);
		s_dibujado = true;
		SincronizarParametros();
		//Los hay de dos tamaños (v0.170.0): cada uno empieza en un múltiplo del suyo
		s_finVertices = (s_finVertices + paso - 1) / paso * paso;
		const u32 primero = s_finVertices / paso;
		memcpy(s_vertices + s_finVertices, vertices, bytes);
		s_finVertices += bytes;
		if(n)
		{
			EnlazarIndices();
			u32* p = s_cola + s_ultimoDibujo;
			const bool une = s_ultimoDibujo != NADA && s_ultimoDibujo + 4 == s_n && p[0] == O_DIBUJO_INDICES && p[1] == modo && p[2] + p[3] == s_finIndices;
			//Safari mueve los que no empiezan en un múltiplo de cuatro bytes
			if(!une) s_finIndices += s_finIndices & 1;
			uint16_t* d = s_indices + s_finIndices;
			for(u32 i = 0; i < n; i++) d[i] = static_cast<uint16_t>(indices[i] + primero);
			s_finIndices += n;
			if(une)
			{
				p[3] += n;
				g_cuenta.fundidos++;
				return true;
			}
			Apuntar(O_DIBUJO_INDICES, modo, s_finIndices - n, n);
			s_ultimoDibujo = s_n - 4;
			if(++s_dibujos >= g_dibujosPorLote) VaciarCola();
			return true;
		}
		if(s_ultimoDibujo != NADA && s_ultimoDibujo + 4 == s_n)
		{
			//Nada ha cambiado desde el anterior y sus vértices siguen a los suyos: es el mismo dibujo
			u32* p = s_cola + s_ultimoDibujo;
			if(p[0] == O_DIBUJO && p[1] == modo && p[2] + p[3] == primero)
			{
				p[3] += cuantos;
				g_cuenta.fundidos++;
				return true;
			}
		}
		Apuntar(O_DIBUJO, modo, primero, cuantos);
		s_ultimoDibujo = s_n - 4;
		if(++s_dibujos >= g_dibujosPorLote) VaciarCola();
		return true;
	}
	void DrawArrays(GLenum modo, GLint primero, GLsizei cuantos)
	{
		if(!g_activo) return ::glDrawArrays(modo, primero, cuantos);
		SoltarTodo();
		SincronizarDibujo(true);
		s_dibujado = true;
		Apuntar(O_DIBUJO, modo, primero, cuantos);
		s_ultimoDibujo = NADA;	//sus vértices no son los de la zona
		s_dibujos++;
	}

	//---- Las funciones de estado ----

	static bool* Cap(GLenum cap)
	{
		for(int i = 0; i < 4; i++) if(CAPS[i] == cap) return &s_quiere.caps[i];
		return nullptr;
	}
	void Enable(GLenum cap)
	{
		bool* c = g_activo ? Cap(cap) : nullptr;
		if(c) *c = true;
		else Directa(::glEnable, cap);
	}
	void Disable(GLenum cap)
	{
		bool* c = g_activo ? Cap(cap) : nullptr;
		if(c) *c = false;
		else Directa(::glDisable, cap);
	}
	void UseProgram(GLuint p)
	{
		if(!g_activo) return ::glUseProgram(p);
		s_quiere.programa = p;
	}
	void BindVertexArray(GLuint v)
	{
		if(!g_activo) return ::glBindVertexArray(v);
		s_quiere.vao = v;
	}
	void BindFramebuffer(GLenum destino, GLuint fb)
	{
		if(!g_activo) return ::glBindFramebuffer(destino, fb);
		if(destino != GL_READ_FRAMEBUFFER) s_quiere.fbDibujo = fb;
		if(destino != GL_DRAW_FRAMEBUFFER) s_quiere.fbLectura = fb;
	}
	void BindBuffer(GLenum destino, GLuint bufer)
	{
		if(g_activo && destino == GL_ARRAY_BUFFER) s_quiere.buferVertices = bufer;
		else if(g_activo && destino == GL_UNIFORM_BUFFER) s_quiere.buferParametros = bufer;
		else Directa(::glBindBuffer, destino, bufer);
	}
	static void Cuatro(GLint (&a)[4], GLint x, GLint y, GLint w, GLint h)
	{
		a[0] = x, a[1] = y, a[2] = w, a[3] = h;
	}
	void Viewport(GLint x, GLint y, GLsizei w, GLsizei h)
	{
		if(!g_activo) return ::glViewport(x, y, w, h);
		Cuatro(s_quiere.viewport, x, y, w, h);
	}
	void Scissor(GLint x, GLint y, GLsizei w, GLsizei h)
	{
		if(!g_activo) return ::glScissor(x, y, w, h);
		Cuatro(s_quiere.scissor, x, y, w, h);
	}
	void ColorMask(GLboolean r, GLboolean g, GLboolean b, GLboolean a)
	{
		if(!g_activo) return ::glColorMask(r, g, b, a);
		s_quiere.color = (r ? 1 : 0) | (g ? 2 : 0) | (b ? 4 : 0) | (a ? 8 : 0);
	}
	void DepthMask(GLboolean z)
	{
		if(!g_activo) return ::glDepthMask(z);
		s_quiere.z = z ? 1 : 0;
	}
	void DepthFunc(GLenum f)
	{
		if(!g_activo) return ::glDepthFunc(f);
		s_quiere.zFunc = f;
	}
	void BlendFuncSeparate(GLenum sr, GLenum dr, GLenum sa, GLenum da)
	{
		if(!g_activo) return ::glBlendFuncSeparate(sr, dr, sa, da);
		GLenum* m = s_quiere.mezcla;
		m[0] = sr, m[1] = dr, m[2] = sa, m[3] = da;
	}
	void BlendEquationSeparate(GLenum rgb, GLenum alfa)
	{
		if(!g_activo) return ::glBlendEquationSeparate(rgb, alfa);
		s_quiere.mezclaEq[0] = rgb;
		s_quiere.mezclaEq[1] = alfa;
	}
	void BlendColor(GLfloat r, GLfloat g, GLfloat b, GLfloat a)
	{
		if(!g_activo) return ::glBlendColor(r, g, b, a);
		float* c = s_quiere.mezclaColor;
		c[0] = r, c[1] = g, c[2] = b, c[3] = a;
	}

	//---- Texturas ----

	void ActiveTexture(GLenum unidad)
	{
		if(!g_activo) return ::glActiveTexture(unidad);
		s_quiere.unidad = unidad - GL_TEXTURE0;
	}
	void BindTexture(GLenum destino, GLuint textura)
	{
		if(!g_activo || destino != GL_TEXTURE_2D || s_quiere.unidad >= UNIDAD_SUBIDAS) return Directa(::glBindTexture, destino, textura);
		s_quiere.texturas[s_quiere.unidad] = textura;
		s_deUnidad[s_quiere.unidad] = textura ? DatosDe(textura) : nullptr;
	}
	void TexParameteri(GLenum destino, GLenum que, GLint valor)
	{
		//WebGL no tiene TEXTURE_SWIZZLE, y sin textura no hay a quién ponérselo: los dos eran un error en cada dibujo
		if(que == GL_TEXTURE_SWIZZLE_R) return;
		if(!g_activo) return ::glTexParameteri(destino, que, valor);
		auto* t = s_deUnidad[s_quiere.unidad];
		if(!t) return;
		for(int k = 0; k < T_CUANTOS; k++)
			if(T_NOMBRES[k] == que) t->quiere[k] = valor;
	}
	static GLuint TexturaActual()
	{
		return s_quiere.texturas[s_quiere.unidad];
	}
	void TexStorage2D(GLenum destino, GLsizei niveles, GLenum formato, GLsizei w, GLsizei h)
	{
		if(!g_activo) return ::glTexStorage2D(destino, niveles, formato, w, h);
		SoltarSiUsa(TexturaActual());
		HacerSitio();
		PonerTextura(UNIDAD_SUBIDAS, TexturaActual());
		EnUnidad(UNIDAD_SUBIDAS);
		Apuntar(O_TEX_CREAR, niveles, formato, w, h);
	}
	//Copia los puntos de una textura a su zona. 0 si no es un formato de los de Play! o no cabe
	static u32 CopiarPuntos(GLsizei w, GLsizei h, GLenum formato, GLenum tipo, const void* datos)
	{
		u32 punto = 0;
		if(tipo == GL_UNSIGNED_BYTE && formato == GL_RGBA) punto = 4;
		else if(tipo == GL_UNSIGNED_BYTE && formato == GL_RED) punto = 1;
		else if(tipo == GL_UNSIGNED_SHORT_5_5_5_1 && formato == GL_RGBA) punto = 2;
		if(!punto || w <= 0 || h <= 0) return 0;
		//Las filas van alineadas a 4 bytes (UNPACK_ALIGNMENT), menos la última
		const u32 fila = (w * punto + 3) & ~3u;
		const uint64_t tam = static_cast<uint64_t>(fila) * (h - 1) + w * punto;
		if(tam > CAPACIDAD_TEXTURAS) return 0;
		Preparar();
		if(s_finTexturas + tam > CAPACIDAD_TEXTURAS) VaciarCola();
		u8* p = s_texturas + s_finTexturas;
		memcpy(p, datos, tam);
		s_finTexturas = (s_finTexturas + static_cast<u32>(tam) + 15) & ~15u;
		return static_cast<u32>(reinterpret_cast<uintptr_t>(p));
	}
	void TexImage2D(GLenum destino, GLint nivel, GLint interno, GLsizei w, GLsizei h, GLint borde, GLenum formato, GLenum tipo, const void* datos)
	{
		if(!g_activo) return ::glTexImage2D(destino, nivel, interno, w, h, borde, formato, tipo, datos);
		SoltarSiUsa(TexturaActual());
		//Sitio antes de copiar: vaciar la cola entre los datos y su orden los perdería
		HacerSitio();
		const u32 p = datos ? CopiarPuntos(w, h, formato, tipo, datos) : 0;
		if(datos && !p) return Directa(::glTexImage2D, destino, nivel, interno, w, h, borde, formato, tipo, datos);
		PonerTextura(UNIDAD_SUBIDAS, TexturaActual());
		EnUnidad(UNIDAD_SUBIDAS);
		Apuntar(O_TEX_IMAGEN, nivel, interno, w, h, formato, tipo, p);
		if(p) g_cuenta.subidas++;
	}
	bool g_subidaEntera = false;
	void TexSubImage2D(GLenum destino, GLint nivel, GLint x, GLint y, GLsizei w, GLsizei h, GLenum formato, GLenum tipo, const void* datos)
	{
		if(g_subidaEntera) return TexImage2D(destino, nivel, formato, w, h, 0, formato, tipo, datos);
		if(g_sinSubir) return;
		if(!g_activo) return ::glTexSubImage2D(destino, nivel, x, y, w, h, formato, tipo, datos);
		SoltarSiUsa(TexturaActual());
		HacerSitio();
		const u32 p = CopiarPuntos(w, h, formato, tipo, datos);
		if(!p) return Directa(::glTexSubImage2D, destino, nivel, x, y, w, h, formato, tipo, datos);
		PonerTextura(UNIDAD_SUBIDAS, TexturaActual());
		EnUnidad(UNIDAD_SUBIDAS);
		Apuntar(O_TEX_TROZO, nivel, x, y, w, h, formato, tipo, p);
		g_cuenta.subidas++;
	}
	//De lo dibujado a una textura (v0.114.0): una orden más de la cola. Los Simpson lo hace 16 veces por imagen, y cada
	//una vaciaba la cola, con sus tres subidas
	void CopyTexSubImage2D(GLenum destino, GLint nivel, GLint aX, GLint aY, GLint x, GLint y, GLsizei w, GLsizei h)
	{
		if(!g_activo || destino != GL_TEXTURE_2D || s_quiere.unidad >= UNIDAD_SUBIDAS)
			return Directa(::glCopyTexSubImage2D, destino, nivel, aX, aY, x, y, w, h);
		SoltarTodo();
		CortarPasada("copia a una textura");
		Preparar();
		HacerSitio();
		if(Cambia(s_tiene.fbLectura, s_quiere.fbLectura)) Apuntar(O_FB, GL_READ_FRAMEBUFFER, s_quiere.fbLectura);
		PonerTextura(UNIDAD_SUBIDAS, TexturaActual());
		EnUnidad(UNIDAD_SUBIDAS);
		Apuntar(O_TEX_COPIAR, nivel, aX, aY, x, y, w, h);
	}
	void DeleteTextures(GLsizei n, const GLuint* texturas)
	{
		if(!g_activo) return ::glDeleteTextures(n, texturas);
		for(GLsizei i = 0; i < n; i++)
		{
			const GLuint t = texturas[i];
			if(!t) continue;
			SoltarSiUsa(t);
			HacerSitio();
			//Borrarla la suelta de las unidades
			for(u32 k = 0; k < UNIDADES; k++)
			{
				if(s_quiere.texturas[k] == t) s_quiere.texturas[k] = 0, s_deUnidad[k] = nullptr;
				if(s_tiene.texturas[k] == t) s_tiene.texturas[k] = 0;
			}
			BorrarDatos(t);
			Apuntar(O_TEX_BORRAR, t);
		}
	}

	//---- Borrar los demás objetos los suelta del contexto si estaban puestos ----

	template <typename F>
	static void Borrar(F f, GLsizei n, const GLuint* nombres, std::initializer_list<GLuint*> puestos)
	{
		if(!g_activo) return f(n, nombres);
		Vaciar();
		for(GLsizei i = 0; i < n; i++)
			for(GLuint* p : puestos)
				if(*p == nombres[i]) *p = 0;
		f(n, nombres);
	}
	void DrawBuffers(GLsizei n, const GLenum* cuales)
	{
		if(!g_activo) return ::glDrawBuffers(n, cuales);
		if(n == 1 && s_quiere.fbDibujo && !Cambia(s_marcos[s_quiere.fbDibujo].dibuja, cuales[0])) return;
		Directa(::glDrawBuffers, n, cuales);
	}
	void FramebufferRenderbuffer(GLenum destino, GLenum sitio, GLenum tipo, GLuint bufer)
	{
		if(!g_activo || destino == GL_READ_FRAMEBUFFER || sitio != GL_DEPTH_ATTACHMENT || !s_quiere.fbDibujo)
			return Directa(::glFramebufferRenderbuffer, destino, sitio, tipo, bufer);
		auto& marco = s_marcos[s_quiere.fbDibujo];
		if(marco.profundidad == bufer) return;
		SoltarTodo();
		marco.profundidad = bufer;
		if(g_profundidadJusta) return;
		marco.puesta = bufer;
		HacerSitio();
		if(Cambia(s_tiene.fbDibujo, s_quiere.fbDibujo)) Apuntar(O_FB, GL_DRAW_FRAMEBUFFER, s_quiere.fbDibujo);
		Apuntar(O_FB_PROFUNDIDAD, sitio, bufer);
	}
	void DeleteRenderbuffers(GLsizei n, const GLuint* buferes)
	{
		if(!g_activo) return ::glDeleteRenderbuffers(n, buferes);
		Vaciar();
		for(GLsizei i = 0; i < n; i++)
			for(auto& m : s_marcos)
			{
				if(m.second.profundidad == buferes[i]) m.second.profundidad = NADA;
				if(m.second.puesta == buferes[i]) m.second.puesta = NADA;
			}
		::glDeleteRenderbuffers(n, buferes);
	}
	void DeleteFramebuffers(GLsizei n, const GLuint* fbs)
	{
		if(g_activo && HayTiras()) SoltarTodo();	//dibujan en ellos: antes de olvidar cómo son
		for(GLsizei i = 0; i < n; i++) s_marcos.erase(fbs[i]);
		Borrar(::glDeleteFramebuffers, n, fbs, {&s_quiere.fbDibujo, &s_quiere.fbLectura, &s_tiene.fbDibujo, &s_tiene.fbLectura});
	}
	void DeleteBuffers(GLsizei n, const GLuint* buferes)
	{
		Borrar(::glDeleteBuffers, n, buferes, {&s_quiere.buferVertices, &s_quiere.buferParametros, &s_tiene.buferVertices, &s_tiene.buferParametros, &s_buferVertices});
	}
	void DeleteVertexArrays(GLsizei n, const GLuint* vaos)
	{
		std::fill(std::begin(s_vaosIndices), std::end(s_vaosIndices), 0);
		Borrar(::glDeleteVertexArrays, n, vaos, {&s_quiere.vao, &s_tiene.vao});
	}
}

#endif
