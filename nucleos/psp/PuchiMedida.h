// Medidas de PuchiEmulator en PPSSPP (v0.88.0): lo que tarda el dibujo, para el registro de la app.
#pragma once

// Sin emscripten.h: choca con el FILE de libretro-common
extern "C" double emscripten_get_now(void);

extern double puchiMsListas;		// órdenes de dibujo del juego (listas de la tarjeta gráfica)
extern double puchiMsWebgl;			// lo que se manda a WebGL
extern double puchiMsSombreadores;	// de ello, compilar y enlazar sombreadores
extern unsigned puchiSombreadores;

struct PuchiReloj
{
	explicit PuchiReloj(double& suma) : suma_(suma), desde_(emscripten_get_now()) {}
	~PuchiReloj() { suma_ += emscripten_get_now() - desde_; }
	double& suma_;
	double desde_;
};
