/* PuchiEmulator: el dibujo de GLideN64 en lotes, para WebGL en Safari.
 *
 * GLideN64 sube en cada dibujo sus vértices y sus índices, vuelve a decir dónde está cada atributo y cambia el
 * estado llamada a llamada. En Safari cada llamada viaja al proceso de la tarjeta gráfica, y cada subida pequeña
 * cuesta otro búfer.
 *
 * Aquí las llamadas de OpenGL de glsm.c (la capa de libretro por la que pasa GLideN64) se cambian con macros por
 * las de abajo, y las pocas que GLideN64 pide por su nombre, en GLFunctions.cpp. Las de estado solo apuntan lo que
 * se quiere; al dibujar va a la cola lo que cambia. Los vértices, los índices y las texturas se copian a zonas de
 * memoria. Al vaciar la cola, una sola llamada a JavaScript sube cada zona de una vez y da las órdenes en su orden.
 * Una función que no está en la lista pone antes al día el contexto y vacía la cola: para GLideN64 todo sigue igual.
 * Mismo planteamiento que nucleos/ps2/gs/PuchiGl.h. */
#pragma once

#ifdef __EMSCRIPTEN__

#include <stdint.h>
/* GLideN64 trae sus propias cabeceras de OpenGL, con macros que no admiten estas detrás */
#ifndef GLFUNCTIONS_H
#include <GLES3/gl3.h>
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* Sin los lotes, cada función llama a la suya de OpenGL. Se elige antes de cargar el juego (puchi_gl_poner) */
extern int puchi_gl_activo;

/* Formas de los vértices de GLideN64 (un VAO para cada una) */
enum
{
	PL_COLOR = 1,       /* triángulos: con color */
	PL_COLOR_LISO = 2,  /* con el color sin sombrear */
	PL_TEXTURA = 4,     /* con coordenadas de textura */
	PL_COBERTURA = 8,   /* con las coordenadas de la cobertura */
	PL_CAMBIOS = 16,    /* con los cambios que hace el juego a sus vértices */
	PL_RECTANGULO = 32, /* rectángulos: los dos de abajo son sus texturas */
	PL_TEX0 = 1,
	PL_TEX1 = 2,
	PL_FORMAS = 64
};
/* Dónde está cada cosa en los vértices de GLideN64: sitio del atributo, componentes, tipo y desplazamiento */
struct PuchiAtributo
{
	int8_t sitio;
	uint8_t componentes;
	uint16_t tipo;
	uint16_t desde;
};
/* Un dibujo. Sin índices, los vértices en su orden. «atributos» se mira solo la primera vez que sale cada forma */
void puchi_gl_dibujar(int forma, GLenum modo, const void* vertices, uint32_t cuantos, uint32_t paso, const uint16_t* indices,
                      uint32_t nindices, const struct PuchiAtributo* atributos, int natributos);
/* Pone el contexto como lo quiere GLideN64 y da todas las órdenes apuntadas */
void puchi_gl_vaciar(void);
/* Contexto nuevo: nada de lo apuntado vale */
void puchi_gl_empezar(void);

/* Los campos en los que el juego enseña lo mismo que en el anterior (los que van a 30 o a 20) no pasan otra vez la
 * imagen a la pantalla (v0.139.0). «firma» lleva con qué la ha preparado GLideN64 y «texturas», las que ha leído.
 * Nadie ha dibujado en ellas ni en la pantalla desde la última vez: 1, y no hay que hacer nada. Si no, 0, y se apuntan */
int puchi_gl_repetida(const void* firma, uint32_t bytes, const GLuint* texturas, int n);
/* La imagen de la última firma ya está dibujada en la pantalla. Lo que se dibuje después en ella la quita */
void puchi_gl_ensenada(void);
/* Tras «Mejorar imagen» (v0.154.0, nucleos/mejora/mejora.js): sus pasadas se dan con el contexto de verdad, sin pasar por
 * aquí, con la cola vacía (puchi_gl_vaciar). Así lo deja puchi_mejora_pasar: sin programa ni conjunto de vértices, el
 * framebuffer 0 para dibujar y para leer, la unidad 0 activa, la 0 y la 1 sin textura, todos los colores activados, sin
 * mezcla, profundidad, recorte ni descarte de caras, y con otro viewport. Si mejora.js cambia algo más, va también aquí. */
void puchi_gl_tras_mejora(void);
/* La próxima vez se enseña siempre (estado cargado, consola reiniciada) */
void puchi_gl_olvidar(void);
/* Una función de las que van al momento puede haber escrito en lo que se dibuja o en la textura elegida */
void puchi_gl_toca(void);

#define PL(r, n, p) r puchi_gl##n p;
PL(void, Enable, (GLenum))
PL(void, Disable, (GLenum))
PL(void, UseProgram, (GLuint))
PL(void, DeleteProgram, (GLuint))
PL(void, BindFramebuffer, (GLenum, GLuint))
PL(void, BindBuffer, (GLenum, GLuint))
PL(void, BindVertexArray, (GLuint))
PL(void, Viewport, (GLint, GLint, GLsizei, GLsizei))
PL(void, Scissor, (GLint, GLint, GLsizei, GLsizei))
PL(void, ColorMask, (GLboolean, GLboolean, GLboolean, GLboolean))
PL(void, DepthMask, (GLboolean))
PL(void, DepthFunc, (GLenum))
PL(void, CullFace, (GLenum))
PL(void, FrontFace, (GLenum))
PL(void, PolygonOffset, (GLfloat, GLfloat))
PL(void, BlendFunc, (GLenum, GLenum))
PL(void, BlendFuncSeparate, (GLenum, GLenum, GLenum, GLenum))
PL(void, BlendColor, (GLfloat, GLfloat, GLfloat, GLfloat))
PL(void, LineWidth, (GLfloat))
PL(void, ClearColor, (GLfloat, GLfloat, GLfloat, GLfloat))
PL(void, Clear, (GLbitfield))
PL(void, ClearBufferfv, (GLenum, GLint, const GLfloat*))
PL(void, VertexAttrib1f, (GLuint, GLfloat))
PL(void, Uniform1i, (GLint, GLint))
PL(void, Uniform1f, (GLint, GLfloat))
PL(void, Uniform2f, (GLint, GLfloat, GLfloat))
PL(void, Uniform2i, (GLint, GLint, GLint))
PL(void, Uniform4i, (GLint, GLint, GLint, GLint, GLint))
PL(void, Uniform4f, (GLint, GLfloat, GLfloat, GLfloat, GLfloat))
PL(void, Uniform3fv, (GLint, GLsizei, const GLfloat*))
PL(void, Uniform4fv, (GLint, GLsizei, const GLfloat*))
PL(void, ActiveTexture, (GLenum))
PL(void, BindTexture, (GLenum, GLuint))
PL(void, TexParameteri, (GLenum, GLenum, GLint))
PL(void, TexParameterf, (GLenum, GLenum, GLfloat))
PL(void, TexImage2D, (GLenum, GLint, GLint, GLsizei, GLsizei, GLint, GLenum, GLenum, const void*))
PL(void, TexSubImage2D, (GLenum, GLint, GLint, GLint, GLsizei, GLsizei, GLenum, GLenum, const void*))
PL(void, DeleteTextures, (GLsizei, const GLuint*))
PL(void, DeleteFramebuffers, (GLsizei, const GLuint*))
PL(void, PixelStorei, (GLenum, GLint))
PL(void, BlitFramebuffer, (GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLbitfield, GLenum))
PL(void, DrawBuffers, (GLsizei, const GLenum*))
PL(void, FramebufferTexture2D, (GLenum, GLenum, GLenum, GLuint, GLint))
#undef PL

#ifdef __cplusplus
}
#endif

#ifdef PUCHI_GL_CAMBIAR
/* Las que se apuntan */
#define glEnable puchi_glEnable
#define glDisable puchi_glDisable
#define glUseProgram puchi_glUseProgram
#define glDeleteProgram puchi_glDeleteProgram
#define glBindFramebuffer puchi_glBindFramebuffer
#define glBindBuffer puchi_glBindBuffer
#define glBindVertexArray puchi_glBindVertexArray
#define glViewport puchi_glViewport
#define glScissor puchi_glScissor
#define glColorMask puchi_glColorMask
#define glDepthMask puchi_glDepthMask
#define glDepthFunc puchi_glDepthFunc
#define glCullFace puchi_glCullFace
#define glFrontFace puchi_glFrontFace
#define glPolygonOffset puchi_glPolygonOffset
#define glBlendFunc puchi_glBlendFunc
#define glBlendFuncSeparate puchi_glBlendFuncSeparate
#define glBlendColor puchi_glBlendColor
#define glLineWidth puchi_glLineWidth
#define glClearColor puchi_glClearColor
#define glClear puchi_glClear
#define glClearBufferfv puchi_glClearBufferfv
#define glUniform1i puchi_glUniform1i
#define glUniform1f puchi_glUniform1f
#define glUniform2f puchi_glUniform2f
#define glUniform2i puchi_glUniform2i
#define glUniform4i puchi_glUniform4i
#define glUniform4f puchi_glUniform4f
#define glUniform3fv puchi_glUniform3fv
#define glUniform4fv puchi_glUniform4fv
#define glActiveTexture puchi_glActiveTexture
#define glBindTexture puchi_glBindTexture
#define glTexSubImage2D puchi_glTexSubImage2D
#define glDeleteTextures puchi_glDeleteTextures
#define glDeleteFramebuffers puchi_glDeleteFramebuffers
#define glPixelStorei puchi_glPixelStorei
#define glBlitFramebuffer puchi_glBlitFramebuffer
#define glDrawBuffers puchi_glDrawBuffers
#define glFramebufferTexture2D puchi_glFramebufferTexture2D

/* Las demás que dependen de lo apuntado o lo cambian: al momento, con todo al día. No están las que solo crean
 * objetos, compilan o preguntan por un sombreador (glGen*, glCreate*, glShaderSource, glGetUniformLocation...) */
#define PUCHI_DIRECTA(llamada) (puchi_gl_vaciar(), llamada)
#define PUCHI_ESCRIBE(llamada) (puchi_gl_toca(), puchi_gl_vaciar(), llamada)
#define glDrawArrays(...) PUCHI_ESCRIBE(glDrawArrays(__VA_ARGS__))
#define glDrawElements(...) PUCHI_ESCRIBE(glDrawElements(__VA_ARGS__))
#define glReadPixels(...) PUCHI_DIRECTA(glReadPixels(__VA_ARGS__))
#define glReadBuffer(...) PUCHI_DIRECTA(glReadBuffer(__VA_ARGS__))
#define glGetError() PUCHI_DIRECTA(glGetError())
#define glGetIntegerv(...) PUCHI_DIRECTA(glGetIntegerv(__VA_ARGS__))
#define glGetInteger64v(...) PUCHI_DIRECTA(glGetInteger64v(__VA_ARGS__))
#define glClearDepthf(...) PUCHI_DIRECTA(glClearDepthf(__VA_ARGS__))
#define glClearBufferfi(...) PUCHI_ESCRIBE(glClearBufferfi(__VA_ARGS__))
#define glCheckFramebufferStatus(...) PUCHI_DIRECTA(glCheckFramebufferStatus(__VA_ARGS__))
#define glFramebufferRenderbuffer(...) PUCHI_ESCRIBE(glFramebufferRenderbuffer(__VA_ARGS__))
#define glGetFramebufferAttachmentParameteriv(...) PUCHI_DIRECTA(glGetFramebufferAttachmentParameteriv(__VA_ARGS__))
#define glBindRenderbuffer(...) PUCHI_DIRECTA(glBindRenderbuffer(__VA_ARGS__))
#define glRenderbufferStorage(...) PUCHI_DIRECTA(glRenderbufferStorage(__VA_ARGS__))
#define glRenderbufferStorageMultisample(...) PUCHI_DIRECTA(glRenderbufferStorageMultisample(__VA_ARGS__))
#define glDeleteRenderbuffers(...) PUCHI_DIRECTA(glDeleteRenderbuffers(__VA_ARGS__))
#define glDeleteBuffers(...) PUCHI_DIRECTA(glDeleteBuffers(__VA_ARGS__))
#define glDeleteVertexArrays(...) PUCHI_DIRECTA(glDeleteVertexArrays(__VA_ARGS__))
#define glBufferData(...) PUCHI_DIRECTA(glBufferData(__VA_ARGS__))
#define glBufferSubData(...) PUCHI_DIRECTA(glBufferSubData(__VA_ARGS__))
#define glBindBufferBase(...) PUCHI_DIRECTA(glBindBufferBase(__VA_ARGS__))
#define glMapBufferRange(...) PUCHI_DIRECTA(glMapBufferRange(__VA_ARGS__))
#define glUnmapBuffer(...) PUCHI_DIRECTA(glUnmapBuffer(__VA_ARGS__))
#define glFlushMappedBufferRange(...) PUCHI_DIRECTA(glFlushMappedBufferRange(__VA_ARGS__))
#define glEnableVertexAttribArray(...) PUCHI_DIRECTA(glEnableVertexAttribArray(__VA_ARGS__))
#define glDisableVertexAttribArray(...) PUCHI_DIRECTA(glDisableVertexAttribArray(__VA_ARGS__))
#define glVertexAttribPointer(...) PUCHI_DIRECTA(glVertexAttribPointer(__VA_ARGS__))
#define glVertexAttribIPointer(...) PUCHI_DIRECTA(glVertexAttribIPointer(__VA_ARGS__))
#define glVertexAttrib4f(...) PUCHI_DIRECTA(glVertexAttrib4f(__VA_ARGS__))
#define glVertexAttrib4fv(...) PUCHI_DIRECTA(glVertexAttrib4fv(__VA_ARGS__))
#define glUniform1iv(...) PUCHI_DIRECTA(glUniform1iv(__VA_ARGS__))
#define glUniform1fv(...) PUCHI_DIRECTA(glUniform1fv(__VA_ARGS__))
#define glUniform2iv(...) PUCHI_DIRECTA(glUniform2iv(__VA_ARGS__))
#define glUniform2fv(...) PUCHI_DIRECTA(glUniform2fv(__VA_ARGS__))
#define glUniform3f(...) PUCHI_DIRECTA(glUniform3f(__VA_ARGS__))
#define glUniform1ui(...) PUCHI_DIRECTA(glUniform1ui(__VA_ARGS__))
#define glUniform2ui(...) PUCHI_DIRECTA(glUniform2ui(__VA_ARGS__))
#define glUniform3ui(...) PUCHI_DIRECTA(glUniform3ui(__VA_ARGS__))
#define glUniform4ui(...) PUCHI_DIRECTA(glUniform4ui(__VA_ARGS__))
#define glUniform2uiv(...) PUCHI_DIRECTA(glUniform2uiv(__VA_ARGS__))
#define glUniformMatrix4fv(...) PUCHI_DIRECTA(glUniformMatrix4fv(__VA_ARGS__))
#define glStencilFunc(...) PUCHI_DIRECTA(glStencilFunc(__VA_ARGS__))
#define glStencilOp(...) PUCHI_DIRECTA(glStencilOp(__VA_ARGS__))
#define glStencilMask(...) PUCHI_DIRECTA(glStencilMask(__VA_ARGS__))
#define glDepthRangef(...) PUCHI_DIRECTA(glDepthRangef(__VA_ARGS__))
#define glBlendEquation(...) PUCHI_DIRECTA(glBlendEquation(__VA_ARGS__))
#define glBlendEquationSeparate(...) PUCHI_DIRECTA(glBlendEquationSeparate(__VA_ARGS__))
#define glBindSampler(...) PUCHI_DIRECTA(glBindSampler(__VA_ARGS__))
#define glTexStorage2D(...) PUCHI_ESCRIBE(glTexStorage2D(__VA_ARGS__))
#define glTexImage3D(...) PUCHI_ESCRIBE(glTexImage3D(__VA_ARGS__))
#define glCompressedTexImage2D(...) PUCHI_ESCRIBE(glCompressedTexImage2D(__VA_ARGS__))
#define glGenerateMipmap(...) PUCHI_ESCRIBE(glGenerateMipmap(__VA_ARGS__))
#define glFenceSync(...) PUCHI_DIRECTA(glFenceSync(__VA_ARGS__))
#define glClientWaitSync(...) PUCHI_DIRECTA(glClientWaitSync(__VA_ARGS__))
#define glWaitSync(...) PUCHI_DIRECTA(glWaitSync(__VA_ARGS__))
#define glBeginQuery(...) PUCHI_DIRECTA(glBeginQuery(__VA_ARGS__))
#define glEndQuery(...) PUCHI_DIRECTA(glEndQuery(__VA_ARGS__))
#endif

#endif
