// PuchiEmulator: sombreadores sin parar el juego (KHR_parallel_shader_compile) y su lista por juego
#pragma once

#include <string_view>
#include <glad/glad.h>

namespace OpenGL::Puchi {
constexpr const char* LISTA_SOMBREADORES = "/sistema/sombreadores/lista.bin";

/// Contexto nuevo: se olvida lo del anterior
void ReiniciarSombreadores();
/// Pide compilar un sombreador (o da el que ya hay con el mismo texto), sin mirar el resultado
GLuint Compilar(std::string_view texto, GLenum tipo);
/// El programa de los dos sombreadores. 0 si aún no está (o si no enlaza)
GLuint Programa(GLuint vertices, GLuint fragmentos);
/// Prepara los de la lista de la vez anterior
void PrepararLista();
/// Una imagen dibujada que el juego lee: lo que mide, su formato y dónde está
void ApuntarLectura(unsigned ancho, unsigned alto, std::string_view formato, unsigned dir);
/// Al acabar cada imagen: da por listos los programas que ya lo están
void RevisarPendientes();
} // namespace OpenGL::Puchi
