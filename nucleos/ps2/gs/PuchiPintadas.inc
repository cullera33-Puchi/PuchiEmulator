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
std::atomic<uint32> g_puchiFieles = 0;			//hechas con los niveles de detalle que subió el juego (v0.155.0)
std::atomic<uint32> g_puchiNivelesSumados = 0;	//veces que se han vuelto a sumar los niveles de una textura
extern int g_puchiDetalle;

namespace
{
	//En cuántas imágenes tiene que salir antes de pintarla, y cuántos puntos se pintan en cada imagen como mucho
	constexpr uint32 IMAGENES_PINTAR = 3;
	constexpr uint32 PUNTOS_PINTAR = 128 * 1024;
	constexpr uint32 IMAGENES_OLVIDAR = 120;
	//(v0.155.0) Las que llevan niveles de detalle del juego se pintan a la primera: puntos por imagen como mucho
	constexpr uint32 PUNTOS_NIVELES = 2 * 1024 * 1024;
	//Lo que se puede apartar un nivel del juego del hecho aquí, de media por componente (de 0 a 255), para darlos por iguales
	constexpr uint32 NIVEL_DISTINTO = 24;
}

//(v0.155.0) Dónde están los niveles de detalle de la textura de un contexto: en MIPTBP1 y MIPTBP2 o, con MTBA, detrás de
//ella. `sitios` tiene siete: el primero es la textura entera
void CGSH_OpenGL::PuchiSitiosNiveles(unsigned int contexto, const TEX0& tex0, const TEX1& tex1, PuchiTexturas::Sitio* sitios) const
{
	sitios[0] = {tex0.GetBufPtr() / 256, tex0.nBufWidth};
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
}

//Cambia la textura que se acaba de poner y su paleta por la pintada, si ya está. `filtro`: el dibujo mezcla puntos vecinos.
//`niveles`: las versiones reducidas que usa el juego (v0.145.0). Play! lee siempre la entera, y lo lejano sale con ruido; aquí se
//hacen a partir de ella, juntando los puntos de cuatro en cuatro.
//
//(v0.155.0) Salvo que el juego haya subido otra cosa. Jak and Daxter solo sube a la memoria de vídeo los niveles que va a
//usar: de la hierba lejana, el más pequeño, y donde iría la textura entera quedan restos de otra. Hechos a partir de eso
//salían blancos. `sitios` dice dónde están los del juego (PuchiSitiosNiveles): si se parecen a los hechos aquí, se usan los
//de aquí, que salen de más colores; si no, los del juego tal cual (`fiel`), con el nivel que diga la consola y sin afinarlo,
//porque los niveles que la consola no llega a leer pueden no estar. `mmin` es el filtro de TEX1: dice si la consola mezcla
//dos niveles o se queda con el más cercano
bool CGSH_OpenGL::PuchiPinta(const TEX0& tex0, const TEXA& texA, uint64 clampReg, bool filtro, uint32 niveles, const PuchiTexturas::Sitio* sitios, uint32 mmin)
{
	if(!g_puchiPintar || !m_puchiTexturaPuesta) return false;
	const auto clamp = make_convertible<CLAMP>(clampReg);
	//Una zona que se repite: el punto de al lado puede estar en el otro lado de la zona, y eso lo sabe el sombreador
	if(filtro && ((clamp.nWMS == CLAMP_MODE_REGION_REPEAT) || (clamp.nWMT == CLAMP_MODE_REGION_REPEAT))) return false;
	const uint64 paleta = PuchiSumaClut(tex0, texA);
	if(!paleta) return false;

	auto& textura = *m_puchiTexturaPuesta;
	const bool delJuego = niveles && sitios && (g_puchiDetalle & 8);
	const auto medida = [&](uint32 n, uint32& w, uint32& h) {
		w = std::max(textura.ancho >> n, 1u);
		h = std::max(textura.alto >> n, 1u);
	};
	//Lo que suman los niveles del juego: pueden cambiar sin que cambie la textura entera. Solo se vuelve a mirar si ha
	//entrado algo en sus páginas desde la última vez
	uint64 sumaNiveles = 0;
	if(delJuego)
	{
		const auto porFormato = [&](auto& f) {
			switch(tex0.nPsm)
			{
			case PSMT8:
				f.template operator()<CGsPixelFormats::STORAGEPSMT8>(~0u);
				break;
			case PSMT4:
				f.template operator()<CGsPixelFormats::STORAGEPSMT4>(~0u);
				break;
			case PSMT8H:
				f.template operator()<CGsPixelFormats::STORAGEPSMCT32>(0xFF000000);
				break;
			case PSMT4HL:
				f.template operator()<CGsPixelFormats::STORAGEPSMCT32>(0x0F000000);
				break;
			default:
				f.template operator()<CGsPixelFormats::STORAGEPSMCT32>(0xF0000000);
				break;
			}
		};
		uint64 donde = niveles;
		for(uint32 n = 1; n <= niveles; n++) donde = donde * 0x9E3779B185EBCA87ull + sitios[n].bloque + (static_cast<uint64>(sitios[n].tbw) << 20);
		uint32 sello = 0;
		auto sellar = [&]<typename Storage>(uint32) {
			for(uint32 n = 1; n <= niveles; n++)
			{
				uint32 w, h;
				medida(n, w, h);
				sello = std::max(sello, PuchiTexturas::SelloBloques<Storage>(m_textureCache.PuchiSellos(), sitios[n].bloque * 256, std::max(sitios[n].tbw, 1u), w, h));
			}
		};
		porFormato(sellar);
		if((textura.nivelesDonde != donde) || (textura.nivelesSello != sello))
		{
			PuchiTexturas::Suma suma;
			auto sumar = [&]<typename Storage>(uint32 mascara) {
				for(uint32 n = 1; n <= niveles; n++)
				{
					uint32 w, h;
					medida(n, w, h);
					PuchiTexturas::SumaBloques<Storage>(suma, m_pRAM, RAMSIZE - 1, sitios[n].bloque * 256, std::max(sitios[n].tbw, 1u), w, h, mascara);
				}
			};
			porFormato(sumar);
			const auto c = suma.Acaba(donde);
			textura.nivelesDonde = donde;
			textura.nivelesSello = sello;
			textura.nivelesSuma = (c.a * 0x9E3779B185EBCA87ull) ^ c.b ^ 0x2545F4914F6CDD1Dull;
			g_puchiNivelesSumados++;
		}
		sumaNiveles = textura.nivelesSuma;
	}
	const PuchiTexturas::Clave clave{(textura.clave.a ^ paleta) * 0x9E3779B185EBCA87ull, (textura.clave.b + ((paleta << 31) | (paleta >> 33))) ^ 0xC2B2AE3D27D4EB4Full ^ (niveles * 0x9FB21C651E98DF25ull) ^ sumaNiveles};
	auto pintada = m_puchiTexturas.Busca(clave);
	if(!pintada)
	{
		const uint32 ahora = PuchiTexturas::g_imagen;
		if(m_puchiPintarImagen != ahora)
		{
			m_puchiPintarImagen = ahora;
			m_puchiPintarPuntos = 0;
			m_puchiPintarNiveles = 0;
			for(auto i = m_puchiPorPintar.begin(); ((ahora & 63) == 0) && (i != m_puchiPorPintar.end());)
				i = (ahora - i->second.imagen > IMAGENES_OLVIDAR) ? m_puchiPorPintar.erase(i) : std::next(i);
		}
		const uint32 ancho = textura.ancho, alto = textura.alto, puntos = ancho * alto;
		if(delJuego)
		{
			//Con niveles, a la primera: mientras espera se vería la textura entera, que puede no estar subida
			if(m_puchiPintarNiveles && (m_puchiPintarNiveles + puntos > PUNTOS_NIVELES)) return false;
			m_puchiPintarNiveles += puntos;
		}
		else
		{
			auto& espera = m_puchiPorPintar[clave];
			if(espera.imagen != ahora)
			{
				espera.imagen = ahora;
				espera.veces++;
			}
			if((espera.veces < IMAGENES_PINTAR) || (m_puchiPintarPuntos && (m_puchiPintarPuntos + puntos > PUNTOS_PINTAR))) return false;
			m_puchiPintarPuntos += puntos;
			m_puchiPorPintar.erase(clave);
		}

		uint32 colores[256];
		if(!PuchiColoresClut(tex0, texA, colores)) return false;
		//Los índices, de la memoria de la consola: es lo que se acaba de comprobar que tiene esta textura. La entera va al
		//principio; detrás, los niveles hechos aquí y, detrás, los del juego
		auto& pintura = m_puchiPintura;
		if(pintura.size() < puntos * 3) pintura.resize(puntos * 3);
		uint32 menor = 0xFFFFFFFF;
		const auto leer = [&](uint32 ptr, uint32 tbw, uint32 w, uint32 h, uint32* a) {
			PuchiGl::g_sinSubir = true;
			((this)->*(m_textureUpdater[tex0.nPsm]))(ptr, tbw, 0, 0, w, h);
			PuchiGl::g_sinSubir = false;
			for(uint32 i = 0, n = w * h; i < n; i++) a[i] = colores[m_pCvtBuffer[i]];
		};
		const auto menorDe = [&](const uint32* a, uint32 n) {
			for(uint32 i = 0; i < n; i++) menor = std::min(menor, a[i]);
		};
		if(m_puchiHueco.ancho)
		{
			//(v0.173.0) Solo la zona de una hoja que cambia con cada dibujo (PuchiPreparaHueco)
			PuchiLeeHueco(tex0.nPsm, tex0.GetBufPtr(), tex0.nBufWidth, m_puchiHueco);
			for(uint32 i = 0; i < puntos; i++) pintura[i] = colores[m_puchiZonaDatos[i]];
		}
		else leer(tex0.GetBufPtr(), tex0.nBufWidth, ancho, alto, pintura.data());
		menorDe(pintura.data(), puntos);
		uint32* hechos[7] = {pintura.data()};
		uint32* suyos[7] = {pintura.data()};
		bool fiel = false;
		{
			uint32* libre = pintura.data() + puntos;
			for(uint32 n = 1, w = ancho, h = alto; n <= niveles; n++)
			{
				const uint32 w2 = std::max(w / 2, 1u), h2 = std::max(h / 2, 1u), dx = (w > 1) ? 1 : 0, dy = (h > 1) ? w : 0;
				hechos[n] = libre;
				for(uint32 y = 0; y < h2; y++)
				{
					const uint32* de = hechos[n - 1] + y * (h > 1 ? 2 : 1) * w;
					uint32* a = libre + y * w2;
					for(uint32 x = 0; x < w2; x++, de += 1 + dx)
					{
						const uint32 p = de[0], q = de[dx], r = de[dy], s = de[dx + dy];
						const uint32 par = ((p & 0x00FF00FF) + (q & 0x00FF00FF) + (r & 0x00FF00FF) + (s & 0x00FF00FF) + 0x00020002) >> 2;
						const uint32 impar = (((p >> 8) & 0x00FF00FF) + ((q >> 8) & 0x00FF00FF) + ((r >> 8) & 0x00FF00FF) + ((s >> 8) & 0x00FF00FF) + 0x00020002) >> 2;
						a[x] = (par & 0x00FF00FF) | ((impar & 0x00FF00FF) << 8);
					}
				}
				libre += w2 * h2;
				w = w2;
				h = h2;
			}
		}
		if(delJuego)
		{
			uint32* libre = pintura.data() + puntos * 2;
			for(uint32 n = 1; n <= niveles; n++)
			{
				uint32 w, h;
				medida(n, w, h);
				suyos[n] = libre;
				leer(sitios[n].bloque * 256, std::max(sitios[n].tbw, 1u), w, h, libre);
				//Lo que se aparta de lo hecho aquí, de media por componente
				uint64 aparte = 0;
				for(uint32 i = 0, m = w * h; i < m; i++)
				{
					const uint32 p = libre[i], q = hechos[n][i];
					for(uint32 c = 0; c < 32; c += 8) aparte += static_cast<uint32>(std::abs(static_cast<int>((p >> c) & 0xFF) - static_cast<int>((q >> c) & 0xFF)));
				}
				if(aparte > static_cast<uint64>(w) * h * 4 * NIVEL_DISTINTO) fiel = true;
				libre += w * h;
			}
			if(fiel)
			{
				for(uint32 n = 1; n <= niveles; n++)
				{
					uint32 w, h;
					medida(n, w, h);
					menorDe(suyos[n], w * h);
				}
			}
		}
		pintada = m_puchiTexturas.Nueva(clave, GL_RGBA8, ancho, alto, niveles + 1);
		pintada->fiel = fiel;
		glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, ancho, alto, GL_RGBA, GL_UNSIGNED_BYTE, pintura.data());
		for(uint32 n = 1; n <= niveles; n++)
		{
			uint32 w, h;
			medida(n, w, h);
			glTexSubImage2D(GL_TEXTURE_2D, n, 0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, fiel ? suyos[n] : hechos[n]);
		}
		CHECKGLERROR();
		pintada->alfaMinima = menor >> 24;
		g_puchiPintadas++;
		if(fiel) g_puchiFieles++;
	}
	pintada->usada = PuchiTexturas::g_imagen;
	m_puchiPintada = pintada;
	m_renderState.texture0Handle = pintada->nombre;
	m_renderState.texture1Handle = 0;
	m_renderState.texture0AlphaAsIndex = false;
	//Entre dos niveles, lo que haga la consola si los niveles son los del juego: el de al lado puede no estar subido
	const bool unNivel = pintada->fiel && ((mmin == MIN_FILTER_NEAREST_MIP_NEAREST) || (mmin == MIN_FILTER_LINEAR_MIP_NEAREST));
	m_renderState.texture0MinFilter = niveles ? (unNivel ? GL_LINEAR_MIPMAP_NEAREST : GL_LINEAR_MIPMAP_LINEAR) : filtro ? GL_LINEAR : GL_NEAREST;
	m_renderState.texture0MagFilter = filtro ? GL_LINEAR : GL_NEAREST;
	g_puchiPintadasPuestas++;
	return true;
}

#endif
