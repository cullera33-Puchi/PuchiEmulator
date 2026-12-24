//PuchiEmulator (v0.133.0): packs de texturas en HD de PCSX2. Lo incluye GSH_OpenGL_Texture.cpp.
//
//Un pack de PCSX2 es una carpeta de imágenes, y el nombre de cada una dice a qué textura del juego sustituye:
//
//	<suma del contenido>[-<suma de la paleta>][-r<ancho>x<alto>]-<formato, medidas y TEXA>.png o .dds
//
//Las sumas son XXH3 de 64 bits. La del contenido va por los bloques de 256 bytes de la memoria de la GS, tal como están,
//salvo cuando la textura es más pequeña que un bloque, cuando comparte los bits con otra o cuando el juego usa solo una zona
//(REGION_CLAMP y REGION_REPEAT): entonces va por los puntos, en orden. Si el dibujo usa niveles de detalle, entran todos en
//la misma suma, empezando por el mayor que se ve; como eso depende de la distancia, un pack puede llevar la misma textura con
//varios nombres, y se piden todos por orden, del que más detalle da al que menos.
//
//Escrito a partir del comportamiento de PCSX2 (GSTextureCache y GSTextureReplacements, GPLv3).
#include "PuchiHd.h"
//xxhash.h los incluye dentro de un extern "C"
#include <emscripten.h>
#include <arm_neon.h>
//Lee con memcpy: su lectura directa de 64 bits no avisa de que son los mismos bytes que se acaban de escribir de 32 en 32,
//y el compilador hacía la suma de las paletas pequeñas antes de tenerlas
#define XXH_FORCE_MEMORY_ACCESS 0
#define XXH_INLINE_ALL
#include "xxhash.h"

namespace
{
	struct ZonaHd
	{
		int32 minX = 0, maxX = 0, minY = 0, maxY = 0;
		bool HayX() const { return maxX != 0 || minX != 0; }
		bool HayY() const { return maxY != 0 || minY != 0; }
		ZonaHd Nivel(uint32 n) const
		{
			ZonaHd z;
			if(HayX())
			{
				z.minX = minX >> n;
				z.maxX = z.minX + std::max((maxX - minX) >> n, 1);
			}
			if(HayY())
			{
				z.minY = minY >> n;
				z.maxY = z.minY + std::max((maxY - minY) >> n, 1);
			}
			return z;
		}
	};

	//La zona de un eje: desde y hasta, o los dos a 0 si se usa entera
	void EjeHd(uint32 modo, uint32 minimo, uint32 maximo, uint32 medida, int32& desde, int32& hasta)
	{
		if((modo == CGSHandler::CLAMP_MODE_REGION_CLAMP) && (maximo >= minimo))
		{
			if((maximo - minimo + 1 < medida) || (maximo >= medida))
			{
				desde = minimo;
				hasta = maximo + 1;
			}
		}
		else if((modo == CGSHandler::CLAMP_MODE_REGION_REPEAT) && (minimo != 0))
		{
			//MIN es la máscara y MAX, lo que se suma
			const uint32 cuanto = ((minimo | maximo) - maximo) + 1;
			if((cuanto < medida) || ((maximo != 0) && (cuanto <= medida)))
			{
				desde = maximo;
				hasta = (minimo | maximo) + 1;
			}
		}
	}

	struct FuenteHd
	{
		const uint8* ram;
		uint32 psm, bloque, tbw, log2Ancho, log2Alto;
		CGSHandler::TEXA texA;
		ZonaHd zona;
	};

	//Un punto como lo lee la consola: el índice, o el color con el alfa de TEXA
	uint32 Punto16Hd(uint16 c, const CGSHandler::TEXA& t)
	{
		const uint32 alfa = (c & 0x8000) ? t.nTA1 : ((t.nAEM && !c) ? 0 : t.nTA0);
		return ((c & 0x1F) << 3) | ((c & 0x3E0) << 6) | ((c & 0x7C00) << 9) | (alfa << 24);
	}

	//Suma de un nivel. `Storage` da el orden de los bloques; `lee`, el punto (x, y); `bytes`, 1 o 4 por punto
	template <typename Storage, typename Lee>
	void SumaNivelHd(XXH3_state_t& suma, const FuenteHd& f, bool enBloques, uint32 bytes, std::vector<uint8>& fila, Lee lee)
	{
		const int32 ancho = f.zona.HayX() ? (f.zona.maxX - f.zona.minX) : (1 << f.log2Ancho);
		const int32 alto = f.zona.HayY() ? (f.zona.maxY - f.zona.minY) : (1 << f.log2Alto);
		const int32 bw = Storage::BLOCKWIDTH, bh = Storage::BLOCKHEIGHT;
		if(enBloques && (ancho >= bw) && (alto >= bh) && (f.zona.maxX <= 0) && (f.zona.minY <= 0))
		{
			const uint32 paginasFila = f.tbw / (Storage::PAGEWIDTH / 64);
			for(int32 y = 0; y < alto; y += bh)
			{
				for(int32 x = 0; x < ancho; x += bw)
				{
					const uint32 pagina = (x / Storage::PAGEWIDTH) + (y / Storage::PAGEHEIGHT) * paginasFila;
					const uint32 b = Storage::m_nBlockSwizzleTable[(y % Storage::PAGEHEIGHT) / bh][(x % Storage::PAGEWIDTH) / bw];
					XXH3_64bits_update(&suma, f.ram + (((f.bloque + pagina * 32 + b) & 0x3FFF) * 256), 256);
				}
			}
			return;
		}
		const int32 x0 = f.zona.HayX() ? f.zona.minX : 0, y0 = f.zona.HayY() ? f.zona.minY : 0;
		//PCSX2 lee desde el principio del bloque y empieza a sumar tantos bytes, y no puntos, como puntos sobran
		const int32 desde = x0 & ~(bw - 1);
		const int32 sobra = x0 - desde;
		const int32 lee4 = (bytes == 4) ? (sobra + ancho * 4 + 3) / 4 : (sobra + ancho);
		fila.resize(static_cast<size_t>(lee4) * bytes);
		for(int32 y = 0; y < alto; y++)
		{
			for(int32 x = 0; x < lee4; x++)
			{
				const uint32 v = lee(static_cast<uint32>(desde + x), static_cast<uint32>(y0 + y));
				if(bytes == 4) memcpy(fila.data() + x * 4, &v, 4);
				else fila[x] = static_cast<uint8>(v);
			}
			XXH3_64bits_update(&suma, fila.data() + sobra, static_cast<size_t>(ancho) * bytes);
		}
	}

	template <typename Indexor>
	struct PuntosHd
	{
		Indexor indexor;
		PuntosHd(const FuenteHd& f)
		    : indexor(const_cast<uint8*>(f.ram), f.bloque * 256, f.tbw)
		{
		}
		uint32 operator()(uint32 x, uint32 y) { return indexor.GetPixel(x, y); }
	};

	bool SumaHd(XXH3_state_t& suma, const FuenteHd& f, std::vector<uint8>& fila)
	{
		switch(f.psm)
		{
		case CGSHandler::PSMCT32:
		case CGSHandler::PSMCT32_UNK:
		{
			PuntosHd<CGsPixelFormats::CPixelIndexorPSMCT32> p(f);
			SumaNivelHd<CGsPixelFormats::STORAGEPSMCT32>(suma, f, true, 4, fila, p);
			return true;
		}
		case CGSHandler::PSMCT24:
		case CGSHandler::PSMCT24_UNK:
		{
			PuntosHd<CGsPixelFormats::CPixelIndexorPSMCT32> p(f);
			SumaNivelHd<CGsPixelFormats::STORAGEPSMCT32>(suma, f, false, 4, fila, [&](uint32 x, uint32 y) {
				const uint32 c = p(x, y) & 0xFFFFFF;
				return c | (((f.texA.nAEM && !c) ? 0 : f.texA.nTA0) << 24);
			});
			return true;
		}
		case CGSHandler::PSMCT16:
		{
			PuntosHd<CGsPixelFormats::CPixelIndexorPSMCT16> p(f);
			SumaNivelHd<CGsPixelFormats::STORAGEPSMCT16>(suma, f, false, 4, fila, [&](uint32 x, uint32 y) { return Punto16Hd(static_cast<uint16>(p(x, y)), f.texA); });
			return true;
		}
		case CGSHandler::PSMCT16S:
		{
			PuntosHd<CGsPixelFormats::CPixelIndexorPSMCT16S> p(f);
			SumaNivelHd<CGsPixelFormats::STORAGEPSMCT16S>(suma, f, false, 4, fila, [&](uint32 x, uint32 y) { return Punto16Hd(static_cast<uint16>(p(x, y)), f.texA); });
			return true;
		}
		case CGSHandler::PSMT8:
		{
			PuntosHd<CGsPixelFormats::CPixelIndexorPSMT8> p(f);
			SumaNivelHd<CGsPixelFormats::STORAGEPSMT8>(suma, f, true, 1, fila, p);
			return true;
		}
		case CGSHandler::PSMT4:
		{
			PuntosHd<CGsPixelFormats::CPixelIndexorPSMT4> p(f);
			SumaNivelHd<CGsPixelFormats::STORAGEPSMT4>(suma, f, true, 1, fila, p);
			return true;
		}
		case CGSHandler::PSMT8H:
		case CGSHandler::PSMT4HL:
		case CGSHandler::PSMT4HH:
		{
			PuntosHd<CGsPixelFormats::CPixelIndexorPSMCT32> p(f);
			const uint32 baja = (f.psm == CGSHandler::PSMT4HH) ? 28 : 24, mascara = (f.psm == CGSHandler::PSMT8H) ? 0xFF : 0xF;
			SumaNivelHd<CGsPixelFormats::STORAGEPSMCT32>(suma, f, false, 1, fila, [&](uint32 x, uint32 y) { return (p(x, y) >> baja) & mascara; });
			return true;
		}
		}
		return false;
	}
}

//Los colores de la paleta puesta, como los lee la consola
static void PuchiColores(const uint32* contenido, uint32 cuantos, bool de16, const CGSHandler::TEXA& texA, uint32* colores)
{
	for(uint32 i = 0; i < cuantos; i++)
	{
		const uint32 c = contenido[i];
		if(!de16)
		{
			colores[i] = c;
			continue;
		}
		const uint32 rgb = c & 0xFFFFFF;
		colores[i] = rgb | (((c >> 24) ? texA.nTA1 : ((texA.nAEM && !rgb) ? 0 : texA.nTA0)) << 24);
	}
}
bool CGSH_OpenGL::PuchiColoresClut(const TEX0& tex0, const TEXA& texA, uint32* colores) const
{
	const bool de4 = CGsPixelFormats::IsPsmIDTEX4(tex0.nPsm);
	const auto& viva = m_puchiPaletasVivas[de4 ? 1 : 0][tex0.nCSA];
	if((viva.epoca != m_puchiEpocaPaletas) || (viva.cpsm != tex0.nCPSM)) return false;
	PuchiColores((*viva.paleta)->m_contents, de4 ? 16 : 256, (tex0.nCPSM == PSMCT16) || (tex0.nCPSM == PSMCT16S), texA, colores);
	return true;
}

//Su suma
uint64 CGSH_OpenGL::PuchiSumaClut(const TEX0& tex0, const TEXA& texA)
{
	const bool de4 = CGsPixelFormats::IsPsmIDTEX4(tex0.nPsm);
	const auto& viva = m_puchiPaletasVivas[de4 ? 1 : 0][tex0.nCSA];
	if((viva.epoca != m_puchiEpocaPaletas) || (viva.cpsm != tex0.nCPSM)) return 0;
	auto& paleta = **viva.paleta;
	const bool de16 = (tex0.nCPSM == PSMCT16) || (tex0.nCPSM == PSMCT16S);
	const uint32 clase = de16 ? (1 | (texA.nTA0 << 8) | (texA.nTA1 << 16) | (texA.nAEM << 24)) : 2;
	if(paleta.m_puchiClaseHd == clase) return paleta.m_puchiSumaHd;
	const uint32 cuantos = de4 ? 16 : 256;
	uint32 colores[256];
	PuchiColores(paleta.m_contents, cuantos, de16, texA, colores);
	paleta.m_puchiSumaHd = XXH3_64bits(colores, cuantos * 4);
	paleta.m_puchiClaseHd = clase;
	return paleta.m_puchiSumaHd;
}

//La imagen del pack para la textura que se acaba de poner, si la lleva y ya está lista. Si no, la del juego
PuchiHd::ImagenPtr CGSH_OpenGL::PuchiBuscaHd(uint32 contexto, const TEX0& tex0, const TEX1& tex1, const TEXA& texA, uint64 clampReg)
{
	if(!m_puchiTexturaPuesta) return nullptr;
	auto& textura = *m_puchiTexturaPuesta;
	const bool conPaleta = CGsPixelFormats::IsPsmIDTEX(tex0.nPsm);
	const uint32 log2AltoTex = tex0.nPad0 | (tex0.nPad1 << 2);
	auto clamp = make_convertible<CLAMP>(clampReg);

	PuchiTexturas::Hd h;
	if(conPaleta) h.paleta = PuchiSumaClut(tex0, texA);
	else if((tex0.nPsm != PSMCT32) && (tex0.nPsm != PSMCT32_UNK)) h.texA = static_cast<uint64>(texA) & 0x000000FF000080FFull;
	if((clamp.nWMS >= CLAMP_MODE_REGION_CLAMP) || (clamp.nWMT >= CLAMP_MODE_REGION_CLAMP)) h.zona = clampReg;
	//Con niveles de detalle, los que puede usar el dibujo
	const uint32 niveles = ((tex1.nMinFilter >= MIN_FILTER_NEAREST_MIP_NEAREST) && (tex1.nMinFilter <= MIN_FILTER_LINEAR_MIP_LINEAR)) ? std::min<uint32>(tex1.nMaxMip, 6) : 0;
	struct Sitio
	{
		uint32 bloque, tbw;
	} sitios[7] = {{tex0.GetBufPtr() / 256, tex0.nBufWidth}};
	if(niveles)
	{
		const uint64 reg1 = m_nReg[GS_REG_MIPTBP1_1 + contexto], reg2 = m_nReg[GS_REG_MIPTBP2_1 + contexto];
		for(uint32 i = 0; i < 3; i++)
		{
			sitios[1 + i] = {static_cast<uint32>(reg1 >> (i * 20)) & 0x3FFF, static_cast<uint32>(reg1 >> (i * 20 + 14)) & 0x3F};
			sitios[4 + i] = {static_cast<uint32>(reg2 >> (i * 20)) & 0x3FFF, static_cast<uint32>(reg2 >> (i * 20 + 14)) & 0x3F};
		}
		if(tex1.nMipBaseAddr && (tex0.nWidth >= 5))
		{
			//La consola coloca los tres primeros niveles detrás de la textura, contando solo con su ancho
			const uint32 lado = 1u << tex0.nWidth;
			uint32 bloque = sitios[0].bloque, tbw = std::max(1u, lado >> 6);
			uint32 tam = (lado * lado * (CGsPixelFormats::GetPsmPixelSize(tex0.nPsm) >> 2)) >> 9;
			for(uint32 i = 1; i <= 3; i++)
			{
				bloque += tam;
				tbw = std::max(tbw >> 1, 1u);
				tam = std::max(tam >> 2, 1u);
				sitios[i] = {bloque & 0x3FFF, tbw};
			}
		}
		h.niveles = niveles;
		for(uint32 i = 1; i <= niveles; i++) h.niveles = h.niveles * 0x9E3779B185EBCA87ull + sitios[i].bloque + (static_cast<uint64>(sitios[i].tbw) << 20);
	}

	PuchiTexturas::Hd* hd = nullptr;
	for(auto& x : textura.hd)
	{
		if((x.paleta == h.paleta) && (x.zona == h.zona) && (x.niveles == h.niveles) && (x.texA == h.texA)) hd = &x;
	}
	//Los niveles pueden llegar a la memoria después del primer dibujo: si no estaba en el pack, se mira otra vez más tarde
	const bool otraVez = hd && niveles && (hd->veces < 3) && (hd->imagen->estado == PuchiHd::NO_HAY) && (PuchiHd::g_buzon.Ahora() - hd->imagen0 >= (8u << (hd->veces * 3)));
	if(!hd || (hd->imagen->estado == PuchiHd::SOLTADA) || otraVez)
	{
		if((tex0.nWidth > 10) || (log2AltoTex > 10)) return nullptr;
		//Los nombres que puede tener en el pack
		std::string nombres;
		std::vector<uint8> fila;
		const auto nombre = [&](uint32 desde, uint32 hasta) {
			if(((tex0.nWidth < desde) || (log2AltoTex < desde)) && desde) return;
			FuenteHd f;
			f.ram = m_pRAM;
			f.psm = tex0.nPsm;
			f.texA = texA;
			const uint32 log2Ancho = tex0.nWidth - desde, log2Alto = log2AltoTex - desde;
			ZonaHd zona;
			EjeHd(clamp.nWMS, clamp.GetMinU() >> desde, clamp.GetMaxU() >> desde, 1u << log2Ancho, zona.minX, zona.maxX);
			EjeHd(clamp.nWMT, clamp.GetMinV() >> desde, clamp.GetMaxV() >> desde, 1u << log2Alto, zona.minY, zona.maxY);
			XXH3_state_t suma;
			XXH3_64bits_reset(&suma);
			for(uint32 i = desde; i <= hasta; i++)
			{
				f.bloque = sitios[i].bloque;
				f.tbw = sitios[i].tbw;
				f.log2Ancho = (tex0.nWidth > i) ? tex0.nWidth - i : 0;
				f.log2Alto = (log2AltoTex > i) ? log2AltoTex - i : 0;
				f.zona = zona.Nivel(i - desde);
				if(!SumaHd(suma, f, fila)) return;
			}
			char texto[96];
			int n = snprintf(texto, sizeof(texto), "%llx", static_cast<unsigned long long>(XXH3_64bits_digest(&suma)));
			if(conPaleta) n += snprintf(texto + n, sizeof(texto) - n, "-%llx", static_cast<unsigned long long>(h.paleta));
			if(zona.HayX() || zona.HayY()) n += snprintf(texto + n, sizeof(texto) - n, "-r%dx%d", zona.maxX - zona.minX, zona.maxY - zona.minY);
			const uint32 bits = tex0.nPsm | (log2Ancho << 6) | (log2Alto << 10) | (static_cast<uint32>(h.texA & 0x80FF) << 15 & 0x7F8000) | ((h.texA >> 15 & 1) << 23) | (static_cast<uint32>(h.texA >> 32) << 24);
			snprintf(texto + n, sizeof(texto) - n, "-%08x", bits);
			if(!nombres.empty()) nombres += '|';
			nombres += texto;
		};
		nombre(0, niveles);
		if(niveles)
		{
			nombre(0, 0);
			for(uint32 i = 1; i <= niveles; i++) nombre(i, niveles);
		}
		if(nombres.empty()) return nullptr;
		h.imagen = PuchiHd::g_buzon.Pide(nombres, tex0.GetWidth());
		h.imagen0 = PuchiHd::g_buzon.Ahora();
		h.veces = otraVez ? hd->veces + 1 : 0;
		if(hd) *hd = h;
		else
		{
			//Una textura con muchas paletas: se queda con las últimas
			if(textura.hd.size() >= 32) textura.hd.erase(textura.hd.begin());
			textura.hd.push_back(h);
			hd = &textura.hd.back();
		}
	}
	const auto imagen = hd->imagen;
	imagen->usada = PuchiHd::g_buzon.Ahora();
	if((imagen->estado == PuchiHd::LLEGADA) && !PuchiSubeHd(*imagen)) return nullptr;
	return (imagen->estado == PuchiHd::PUESTA) ? imagen : nullptr;
}

//De la memoria a la tarjeta gráfica. False si en esta imagen ya se ha subido bastante
bool CGSH_OpenGL::PuchiSubeHd(PuchiHd::Imagen& imagen)
{
	uint32 bytes = 0;
	for(const auto& n : imagen.niveles) bytes += n.bytes;
	if(!PuchiHd::g_buzon.Cabe(bytes)) return false;
	const GLenum formato = PuchiHd::FormatoGl(imagen.formato);
	GLuint textura = 0;
	glGenTextures(1, &textura);
	glBindTexture(GL_TEXTURE_2D, textura);
	glTexStorage2D(GL_TEXTURE_2D, static_cast<GLsizei>(imagen.niveles.size()), formato, imagen.niveles[0].ancho, imagen.niveles[0].alto);
	GLint nivel = 0;
	for(const auto& n : imagen.niveles)
	{
		if(imagen.formato == PuchiHd::RGBA8) glTexSubImage2D(GL_TEXTURE_2D, nivel, 0, 0, n.ancho, n.alto, GL_RGBA, GL_UNSIGNED_BYTE, n.datos);
		else glCompressedTexSubImage2D(GL_TEXTURE_2D, nivel, 0, 0, n.ancho, n.alto, formato, n.bytes, n.datos);
		nivel++;
	}
	CHECKGLERROR();
	PuchiHd::g_buzon.Puesta(imagen, textura, bytes);
	PuchiHd::g_buzon.Poda([](GLuint t) { glDeleteTextures(1, &t); });
	return true;
}

//Cambia lo que ha dejado SetupTexture por la imagen del pack. La zona que usa el juego de la textura es la imagen entera
bool CGSH_OpenGL::PuchiPonHd(const PuchiHd::ImagenPtr& imagen, const TEX0& tex0, uint64 clampReg)
{
	auto clamp = make_convertible<CLAMP>(clampReg);
	float escala[2] = {1, 1}, mueve[2] = {0, 0};
	GLint modo[2];
	for(uint32 i = 0; i < 2; i++)
	{
		const uint32 m = i ? clamp.nWMT : clamp.nWMS;
		const uint32 minimo = i ? clamp.GetMinV() : clamp.GetMinU(), maximo = i ? clamp.GetMaxV() : clamp.GetMaxU();
		const uint32 medida = i ? tex0.GetHeight() : tex0.GetWidth();
		int32 desde = 0, hasta = 0;
		EjeHd(m, minimo, maximo, medida, desde, hasta);
		modo[i] = ((m == CLAMP_MODE_REPEAT) || (m == CLAMP_MODE_REGION_REPEAT)) ? GL_REPEAT : GL_CLAMP_TO_EDGE;
		if(m == CLAMP_MODE_REGION_REPEAT)
		{
			//Solo si lo que se repite es un trozo seguido
			if((minimo & (minimo + 1)) || (minimo & maximo)) return false;
			if((desde == hasta) && ((minimo + 1 != medida) || maximo)) return false;
		}
		if((m == CLAMP_MODE_REGION_CLAMP) && (maximo < minimo)) return false;
		if(desde == hasta) continue;
		escala[i] = static_cast<float>(medida) / static_cast<float>(hasta - desde);
		//Repitiendo, el principio de la zona cae en el de cada repetición
		if(m != CLAMP_MODE_REGION_REPEAT) mueve[i] = -static_cast<float>(desde) / static_cast<float>(hasta - desde);
	}
	m_renderState.texture0Handle = imagen->textura;
	m_renderState.texture1Handle = 0;
	m_renderState.texture0AlphaAsIndex = false;
	//Siempre con filtro: la imagen tiene más puntos que la pantalla
	m_renderState.texture0MinFilter = GL_LINEAR_MIPMAP_LINEAR;
	m_renderState.texture0MagFilter = GL_LINEAR;
	m_renderState.texture0WrapS = modo[0];
	m_renderState.texture0WrapT = modo[1];
	m_vertexParams.texMatrix[0 + (0 * 4)] = escala[0];
	m_vertexParams.texMatrix[1 + (1 * 4)] = escala[1];
	//Con perspectiva, la coordenada lleva Q en la tercera
	m_vertexParams.texMatrix[0 + (2 * 4)] = mueve[0];
	m_vertexParams.texMatrix[1 + (2 * 4)] = mueve[1];
	m_vertexParams.texMatrix[0 + (3 * 4)] = 0;
	m_puchiHd = imagen;
	PuchiHd::g_buzon.m_dibujos++;
	return true;
}
