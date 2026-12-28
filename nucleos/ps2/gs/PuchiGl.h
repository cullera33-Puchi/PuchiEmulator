//PuchiEmulator (v0.98.0): el dibujo de la GS de Play! en lotes, para WebGL en Safari.
//
//Play! manda cada dibujo por separado: sus vértices en un búfer nuevo, sus parámetros en otro y unas veinte
//llamadas de estado, casi todas repetidas. En Safari cada una viaja al proceso de la tarjeta gráfica, y antes
//pasa del núcleo a JavaScript. Viewtiful Joe hace miles de dibujos por imagen, de unos siete vértices.
//
//Aquí las funciones de OpenGL que usa GSH_OpenGL se cambian por las de abajo (con macros). Las de estado solo
//apuntan lo que se quiere; al dibujar se compara con lo que ya tiene el contexto y va a la cola lo que cambia.
//Los vértices, los parámetros y las texturas se copian a zonas de memoria. Al vaciar la cola, una sola llamada
//a JavaScript sube cada zona de una vez y da las órdenes en su orden. Una función que no está en la lista
//pone antes al día el contexto y vacía la cola, así que para Play! todo sigue igual.
#pragma once

#ifdef __EMSCRIPTEN__

#include <cstdint>
#include <GLES3/gl3.h>

namespace PuchiGl
{
	//Sin los lotes, cada función llama a la suya de OpenGL. Se elige antes de la primera
	extern bool g_activo;
	inline bool g_sinSubir = false;	//las texturas que manda Play! se quedan en su búfer (v0.135.0, PuchiPintadas.inc)
	extern uint32_t g_dibujosPorLote;

	struct Cuenta
	{
		uint32_t dibujos = 0;	//los que pide Play!
		uint32_t fundidos = 0;	//unidos al anterior
		uint32_t lotes = 0;
		uint32_t ordenes = 0;	//las que llegan a WebGL
		uint32_t subidas = 0;	//búferes y texturas
		uint32_t capas = 0;		//dibujos que han esperado a los de su capa (v0.135.0)
		uint32_t montones = 0;	//dibujos que se han unido a uno que no era el anterior (v0.147.0)
		uint32_t pasadas = 0;	//veces que se corta una pasada de dibujo (v0.138.0): otra imagen, o una copia de la que hay
		uint32_t tiras = 0;		//dibujos que han ido a una versión de su imagen o la han esperado (v0.150.0, las tiras)
	};
	extern Cuenta g_cuenta;

	//Pone el contexto como lo quiere Play! y da todas las órdenes apuntadas
	void Vaciar();
	//Un bloque de parámetros de los sombreadores (0, vértices; 1, puntos)
	void Parametros(uint32_t bloque, const void* datos, uint32_t tam);
	//Qué se sabe de un dibujo para juntar los de cada capa (v0.135.0, en PuchiGl.cpp)
	enum Tipo : uint32_t
	{
		T_SUELTO = 0,	//nada: se hace en su sitio
		T_BASE = 1,		//tapa lo que hay debajo, color y profundidad, donde pasa la prueba de profundidad
		T_LLENO = 2,	//y además no deja ningún punto sin pintar por su textura: puede llevar capas
		T_CAPA = 4,		//mira la profundidad (mayor o igual): si repite los vértices del anterior, es una capa suya
		T_DESTINO = 8,	//lee la copia de la imagen (v0.138.0)
		T_OPACO = 16,	//en cada punto escribe todo o nada: da igual en qué orden vaya con otros (v0.147.0, los montones)
	};
	extern bool g_capas;
	extern bool g_montones;	//(v0.147.0)
	//Un dibujo que lee una copia de la imagen (la prueba de alfa de destino) espera a los siguientes, y las copias de varios se
	//hacen de una vez (v0.138.0, en PuchiGl.cpp, las esperas). La copia, para el dibujo siguiente, a la textura enlazada
	extern bool g_esperas;
	extern bool g_porCuadros;	//(v0.141.0)
	extern bool g_esperaRapida;	//(v0.156.0)
	extern bool g_profundidadJusta;	//(v0.141.0)
	void ConProfundidad();
	extern bool g_subidaEntera;	//glTexSubImage2D da la textura entera, con su medida (v0.141.0)
	extern bool g_apartes;	//lo que se dibuja en otras imágenes más pequeñas, junto (v0.138.0, los apartes)
	void CopiaPrevia(GLint x, GLint y, GLsizei w, GLsizei h);
	//Las tiras (v0.150.0, en PuchiGl.cpp). El dibujo siguiente es un rectángulo de frente que lee la imagen de otro
	//framebuffer: qué pinta y cómo lee. SinTira, después del dibujo, por si no ha llegado a hacerse
	struct PistaTira
	{
		bool tapa = false;		//deja lo mismo haya lo que haya debajo
		bool lineal = false;	//lee con filtro
		//Por eje (0, a lo ancho): los puntos que pinta, sin el recorte; la coordenada de la textura, en puntos de la suya,
		//en el centro del primero y lo que avanza por punto; y si el sombreador la recorta, entre qué valores
		GLint primero[2], ultimo[2];
		float c0[2], paso[2];
		bool recorta[2];
		float menor[2], mayor[2];
		GLsizei medida[2];		//la imagen en la que pinta
		GLsizei medidaLee[2];	//la textura que lee
	};
	extern bool g_tiras;
	void Tira(const PistaTira& pista);
	void SinTira();
	void FramebufferTexture2D(GLenum destino, GLenum sitio, GLenum tipo, GLuint textura, GLint nivel);
	//Si la mezcla puesta usa lo que hay debajo
	bool Mezcla();
	//Un dibujo con los vértices en «bufer», que es el del VAO enlazado. Con índices (v0.138.0), cada triángulo son tres
	void Dibujar(GLenum modo, GLuint bufer, const void* vertices, uint32_t cuantos, uint32_t paso, uint32_t tipo = T_SUELTO,
	             const uint32_t* indices = nullptr, uint32_t cuantosIndices = 0);

	void Enable(GLenum);
	void Disable(GLenum);
	void UseProgram(GLuint);
	void BindVertexArray(GLuint);
	void BindFramebuffer(GLenum, GLuint);
	void BindBuffer(GLenum, GLuint);
	void Viewport(GLint, GLint, GLsizei, GLsizei);
	void Scissor(GLint, GLint, GLsizei, GLsizei);
	void ColorMask(GLboolean, GLboolean, GLboolean, GLboolean);
	void DepthMask(GLboolean);
	void DepthFunc(GLenum);
	void BlendFuncSeparate(GLenum, GLenum, GLenum, GLenum);
	void BlendEquationSeparate(GLenum, GLenum);
	void BlendColor(GLfloat, GLfloat, GLfloat, GLfloat);
	void ActiveTexture(GLenum);
	void BindTexture(GLenum, GLuint);
	void TexParameteri(GLenum, GLenum, GLint);
	void TexStorage2D(GLenum, GLsizei, GLenum, GLsizei, GLsizei);
	void TexImage2D(GLenum, GLint, GLint, GLsizei, GLsizei, GLint, GLenum, GLenum, const void*);
	void TexSubImage2D(GLenum, GLint, GLint, GLint, GLsizei, GLsizei, GLenum, GLenum, const void*);
	void CopyTexSubImage2D(GLenum, GLint, GLint, GLint, GLint, GLint, GLsizei, GLsizei);
	void DeleteTextures(GLsizei, const GLuint*);
	void DeleteFramebuffers(GLsizei, const GLuint*);
	void DeleteBuffers(GLsizei, const GLuint*);
	void DeleteVertexArrays(GLsizei, const GLuint*);
	void DeleteRenderbuffers(GLsizei, const GLuint*);
	void DrawBuffers(GLsizei, const GLenum*);
	void FramebufferRenderbuffer(GLenum, GLenum, GLenum, GLuint);
	void DrawArrays(GLenum, GLint, GLsizei);

	//Los filtros de «Mejorar imagen» (v0.126.0) cambian el contexto por su cuenta: como lo dejan (mejora.js)
	void TrasMejora();

	//Las demás: al momento, con todo al día
	template <typename R, typename... P, typename... A>
	inline R Directa(R (*f)(P...), const A&... a)
	{
		if(g_activo) Vaciar();
		return f(a...);
	}
}

#ifndef PUCHI_GL_ORIGINAL
//clang-format off
#define glEnable PuchiGl::Enable
#define glDisable PuchiGl::Disable
#define glUseProgram PuchiGl::UseProgram
#define glBindVertexArray PuchiGl::BindVertexArray
#define glBindFramebuffer PuchiGl::BindFramebuffer
#define glBindBuffer PuchiGl::BindBuffer
#define glViewport PuchiGl::Viewport
#define glScissor PuchiGl::Scissor
#define glColorMask PuchiGl::ColorMask
#define glDepthMask PuchiGl::DepthMask
#define glDepthFunc PuchiGl::DepthFunc
#define glBlendFuncSeparate PuchiGl::BlendFuncSeparate
#define glBlendEquationSeparate PuchiGl::BlendEquationSeparate
#define glBlendColor PuchiGl::BlendColor
#define glActiveTexture PuchiGl::ActiveTexture
#define glBindTexture PuchiGl::BindTexture
#define glTexParameteri PuchiGl::TexParameteri
#define glTexStorage2D PuchiGl::TexStorage2D
#define glTexImage2D PuchiGl::TexImage2D
#define glTexSubImage2D PuchiGl::TexSubImage2D
#define glDeleteTextures PuchiGl::DeleteTextures
#define glDeleteFramebuffers PuchiGl::DeleteFramebuffers
#define glDeleteBuffers PuchiGl::DeleteBuffers
#define glDeleteVertexArrays PuchiGl::DeleteVertexArrays
#define glDeleteRenderbuffers PuchiGl::DeleteRenderbuffers
#define glDrawBuffers PuchiGl::DrawBuffers
#define glFramebufferRenderbuffer PuchiGl::FramebufferRenderbuffer
#define glDrawArrays PuchiGl::DrawArrays

//Las que leen o cambian algo que depende de lo apuntado. No están las que solo crean objetos o preguntan por un
//programa (glGen*, glGetUniformLocation, glBindAttribLocation, glUniformBlockBinding...): se llaman sin vaciar
#define glUniform1i(...) PuchiGl::Directa(::glUniform1i, __VA_ARGS__)
#define glUniform1f(...) PuchiGl::Directa(::glUniform1f, __VA_ARGS__)
#define glUniform4f(...) PuchiGl::Directa(::glUniform4f, __VA_ARGS__)
#define glUniform2f(...) PuchiGl::Directa(::glUniform2f, __VA_ARGS__)
#define glUniform3i(...) PuchiGl::Directa(::glUniform3i, __VA_ARGS__)
#define glClear(...) (PuchiGl::ConProfundidad(), PuchiGl::Directa(::glClear, __VA_ARGS__))
#define glClearColor(...) PuchiGl::Directa(::glClearColor, __VA_ARGS__)
#define glClearDepthf(...) PuchiGl::Directa(::glClearDepthf, __VA_ARGS__)
#define glReadBuffer(...) PuchiGl::Directa(::glReadBuffer, __VA_ARGS__)
#define glReadPixels(...) PuchiGl::Directa(::glReadPixels, __VA_ARGS__)
#define glGetError(...) PuchiGl::Directa(::glGetError)
#define glBlitFramebuffer(...) (PuchiGl::ConProfundidad(), PuchiGl::Directa(::glBlitFramebuffer, __VA_ARGS__))
#define glCopyTexSubImage2D PuchiGl::CopyTexSubImage2D
#define glCompressedTexSubImage2D(...) PuchiGl::Directa(::glCompressedTexSubImage2D, __VA_ARGS__)
#define glFramebufferTexture2D PuchiGl::FramebufferTexture2D
#define glCheckFramebufferStatus(...) PuchiGl::Directa(::glCheckFramebufferStatus, __VA_ARGS__)
#define glBindRenderbuffer(...) PuchiGl::Directa(::glBindRenderbuffer, __VA_ARGS__)
#define glRenderbufferStorage(...) PuchiGl::Directa(::glRenderbufferStorage, __VA_ARGS__)
#define glRenderbufferStorageMultisample(...) PuchiGl::Directa(::glRenderbufferStorageMultisample, __VA_ARGS__)
#define glBufferData(...) PuchiGl::Directa(::glBufferData, __VA_ARGS__)
#define glBufferSubData(...) PuchiGl::Directa(::glBufferSubData, __VA_ARGS__)
#define glBindBufferBase(...) PuchiGl::Directa(::glBindBufferBase, __VA_ARGS__)
#define glEnableVertexAttribArray(...) PuchiGl::Directa(::glEnableVertexAttribArray, __VA_ARGS__)
#define glVertexAttribPointer(...) PuchiGl::Directa(::glVertexAttribPointer, __VA_ARGS__)
#define glVertexAttribIPointer(...) PuchiGl::Directa(::glVertexAttribIPointer, __VA_ARGS__)
//clang-format on
#endif

#endif
