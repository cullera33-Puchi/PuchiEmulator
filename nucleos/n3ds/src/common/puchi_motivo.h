// PuchiEmulator: quién hace que una imagen vuelva a la memoria de la consola, para el registro de la app (v0.203.0)
#pragma once

namespace Common {

struct PuchiMotivo {
    /// 'c' o 'p', donde se va a dibujar (color o profundidad); 't', una textura o una copia; 'm', la memoria; 'e', se escribe encima
    char quien = 'm';
    char formato[12] = "";
    unsigned ancho = 0, alto = 0, bytes = 0;
};
inline PuchiMotivo puchi_motivo;

} // namespace Common
