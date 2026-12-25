//PuchiEmulator (v0.135.0): las texturas con paleta, ya con sus colores. Lo incluye GSH_OpenGL_Texture.cpp.
//
//Casi todas las texturas de la consola son índices de una paleta, que Play! deja a la tarjeta gráfica: cada dibujo pone dos
//texturas, y el sombreador, para filtrar, lee cuatro índices y cuatro colores. En Safari cada orden de WebGL cruza a otro
//proceso, y en una escena de Los Simpson: Hit & Run más de un tercio de las órdenes eran esas dos texturas y los cambios de
//una a otra. Aquí, una textura que se repite con la misma paleta se guarda con los colores puestos: una textura por dibujo y
//una lectura, con el filtro de la tarjeta gráfica. Las que cambian en cada imagen siguen como estaban.
#ifdef __EMSCRIPTEN__

bool g_puchiPintar = true;
std::atomic<uint32> g_puchiPintadas = 0;		//hechas
std::atomic<uint32> g_puchiPintadasPuestas = 0;	//veces que se ha puesto una

namespace
{
	//En cuántas imágenes tiene que salir antes de pintarla, y cuántos puntos se pintan en cada imagen como mucho
	constexpr uint32 IMAGENES_PINTAR = 3;
	constexpr uint32 PUNTOS_PINTAR = 128 * 1024;
	constexpr uint32 IMAGENES_OLVIDAR = 120;
}

//Cambia la textura que se acaba de poner y su paleta por la pintada, si ya está. `filtro`: el dibujo mezcla puntos vecinos.
//`niveles`: las versiones reducidas que usa el juego (v0.145.0). Play! lee siempre la entera, y lo lejano sale con ruido; aquí se
//hacen a partir de ella, juntando los puntos de cuatro en cuatro
bool CGSH_OpenGL::PuchiPinta(const TEX0& tex0, const TEXA& texA, uint64 clampReg, bool filtro, uint32 niveles)
{
	if(!g_puchiPintar || !m_puchiTexturaPuesta) return false;
	const auto clamp = make_convertible<CLAMP>(clampReg);
	//Una zona que se repite: el punto de al lado puede estar en el otro lado de la zona, y eso lo sabe el sombreador
	if(filtro && ((clamp.nWMS == CLAMP_MODE_REGION_REPEAT) || (clamp.nWMT == CLAMP_MODE_REGION_REPEAT))) return false;
	const uint64 paleta = PuchiSumaClut(tex0, texA);
	if(!paleta) return false;

	const auto& textura = *m_puchiTexturaPuesta;
	const PuchiTexturas::Clave clave{(textura.clave.a ^ paleta) * 0x9E3779B185EBCA87ull, (textura.clave.b + ((paleta << 31) | (paleta >> 33))) ^ 0xC2B2AE3D27D4EB4Full ^ (niveles * 0x9FB21C651E98DF25ull)};
	auto pintada = m_puchiTexturas.Busca(clave);
	if(!pintada)
	{
		const uint32 ahora = PuchiTexturas::g_imagen;
		if(m_puchiPintarImagen != ahora)
		{
			m_puchiPintarImagen = ahora;
			m_puchiPintarPuntos = 0;
			for(auto i = m_puchiPorPintar.begin(); ((ahora & 63) == 0) && (i != m_puchiPorPintar.end());)
				i = (ahora - i->second.imagen > IMAGENES_OLVIDAR) ? m_puchiPorPintar.erase(i) : std::next(i);
		}
		auto& espera = m_puchiPorPintar[clave];
		if(espera.imagen != ahora)
		{
			espera.imagen = ahora;
			espera.veces++;
		}
		const uint32 ancho = textura.ancho, alto = textura.alto, puntos = ancho * alto;
		if((espera.veces < IMAGENES_PINTAR) || (m_puchiPintarPuntos && (m_puchiPintarPuntos + puntos > PUNTOS_PINTAR))) return false;
		m_puchiPintarPuntos += puntos;
		m_puchiPorPintar.erase(clave);

		//Los índices, de la memoria de la consola: es lo que se acaba de comprobar que tiene esta textura
		PuchiGl::g_sinSubir = true;
		((this)->*(m_textureUpdater[tex0.nPsm]))(tex0.GetBufPtr(), tex0.nBufWidth, 0, 0, ancho, alto);
		PuchiGl::g_sinSubir = false;
		uint32 colores[256];
		if(!PuchiColoresClut(tex0, texA, colores)) return false;
		//De atrás adelante, en el mismo sitio: cada color ocupa cuatro índices
		auto puntosPintados = reinterpret_cast<uint32*>(m_pCvtBuffer);
		uint32 menor = 0xFFFFFFFF;
		for(uint32 i = puntos; i-- > 0;)
		{
			const uint32 color = colores[m_pCvtBuffer[i]];
			puntosPintados[i] = color;
			menor = std::min(menor, color);
		}
		pintada = m_puchiTexturas.Nueva(clave, GL_RGBA8, ancho, alto, niveles + 1);
		glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, ancho, alto, GL_RGBA, GL_UNSIGNED_BYTE, m_pCvtBuffer);
		for(uint32 n = 1, w = ancho, h = alto; n <= niveles; n++)
		{
			//En el mismo sitio: cada punto sale de otros que van detrás de él
			const uint32 w2 = std::max(w / 2, 1u), h2 = std::max(h / 2, 1u), dx = (w > 1) ? 1 : 0, dy = (h > 1) ? w : 0;
			for(uint32 y = 0; y < h2; y++)
			{
				const uint32* de = puntosPintados + y * (h > 1 ? 2 : 1) * w;
				uint32* a = puntosPintados + y * w2;
				for(uint32 x = 0; x < w2; x++, de += 1 + dx)
				{
					const uint32 p = de[0], q = de[dx], r = de[dy], s = de[dx + dy];
					const uint32 par = ((p & 0x00FF00FF) + (q & 0x00FF00FF) + (r & 0x00FF00FF) + (s & 0x00FF00FF) + 0x00020002) >> 2;
					const uint32 impar = (((p >> 8) & 0x00FF00FF) + ((q >> 8) & 0x00FF00FF) + ((r >> 8) & 0x00FF00FF) + ((s >> 8) & 0x00FF00FF) + 0x00020002) >> 2;
					a[x] = (par & 0x00FF00FF) | ((impar & 0x00FF00FF) << 8);
				}
			}
			w = w2;
			h = h2;
			glTexSubImage2D(GL_TEXTURE_2D, n, 0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, m_pCvtBuffer);
		}
		CHECKGLERROR();
		pintada->alfaMinima = menor >> 24;
		g_puchiPintadas++;
	}
	pintada->usada = PuchiTexturas::g_imagen;
	m_puchiPintada = pintada;
	m_renderState.texture0Handle = pintada->nombre;
	m_renderState.texture1Handle = 0;
	m_renderState.texture0AlphaAsIndex = false;
	m_renderState.texture0MinFilter = niveles ? GL_LINEAR_MIPMAP_LINEAR : filtro ? GL_LINEAR : GL_NEAREST;
	m_renderState.texture0MagFilter = filtro ? GL_LINEAR : GL_NEAREST;
	g_puchiPintadasPuestas++;
	return true;
}

#endif
