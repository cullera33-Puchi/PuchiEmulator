//PuchiEmulator (v0.114.0): las texturas, por su contenido.
//
//La memoria de vídeo de la consola (4 MB) no da para las texturas de una escena, así que muchos juegos suben cada una
//justo antes de dibujar con ella, siempre en el mismo sitio y otra vez en cada imagen. Play! las guarda por su
//dirección: en Los Simpson: Hit & Run las volvía a convertir y a subir más de cien veces por imagen, encima de la
//textura que el dibujo anterior acababa de usar. En el iPhone eso sale muy caro: para escribir en una textura que
//tiene dibujos pendientes, la tarjeta gráfica tiene que cortar la pasada de dibujo, llevar la imagen y la profundidad
//enteras a la memoria y volver a traerlas (unos 10 MB cada vez).
//
//Aquí cada textura se busca por lo que hay en la memoria de la consola. Si ya se ha visto, se usa tal cual; si no,
//se sube a una textura que nadie esté usando.
#pragma once

#ifdef __EMSCRIPTEN__

#include <algorithm>
#include <list>
#include <memory>
#include <unordered_map>
#include <vector>
#include <wasm_simd128.h>
#include "PuchiHd.h"

namespace PuchiTexturas
{
	//Lo que identifica un contenido: 128 bits, con el formato y las medidas dentro
	struct Clave
	{
		uint64 a = 0, b = 0;
		bool operator==(const Clave& o) const { return a == o.a && b == o.b; }
	};
	struct Reparte
	{
		size_t operator()(const Clave& c) const { return static_cast<size_t>(c.a); }
	};

	//Suma de bloques de 256 bytes con SIMD: cuatro acumuladores con productos de 32 por 32 bits (la idea de XXH3) y
	//constantes que dependen del sitio, para que no dé igual el orden
	class Suma
	{
	public:
		__attribute__((target("simd128"))) void Bloque(const uint8* p, uint32 mascara)
		{
			const v128_t m = wasm_u32x4_splat(mascara);
			const v128_t paso = wasm_u32x4_make(0x9E3779B1, 0x85EBCA77, 0xC2B2AE3D, 0x27D4EB2F);
			for(uint32 i = 0; i < 256; i += 64)
			{
				for(uint32 k = 0; k < 4; k++)
				{
					const v128_t d = wasm_v128_and(wasm_v128_load(p + i + k * 16), m);
					const v128_t x = wasm_v128_xor(d, m_llave[k]);
					//Los dos medios de cada mitad multiplicados entre sí, más el dato de la mitad vecina
					const v128_t bajos = wasm_i32x4_shuffle(x, x, 0, 2, 0, 2);
					const v128_t altos = wasm_i32x4_shuffle(x, x, 1, 3, 1, 3);
					m_suma[k] = wasm_i64x2_add(m_suma[k], wasm_u64x2_extmul_low_u32x4(bajos, altos));
					m_suma[k] = wasm_i64x2_add(m_suma[k], wasm_i64x2_shuffle(d, d, 1, 0));
					m_llave[k] = wasm_i32x4_add(m_llave[k], paso);
				}
			}
			//Mezcla al acabar cada bloque: lo de antes no se puede anular con lo de después
			for(uint32 k = 0; k < 4; k++)
			{
				v128_t s = wasm_v128_xor(m_suma[k], wasm_u64x2_shr(m_suma[k], 47));
				s = wasm_v128_xor(s, wasm_u64x2_const_splat(0x9FB21C651E98DF25ull));
				m_suma[k] = wasm_i64x2_mul(s, wasm_u64x2_const_splat(0x9E3779B185EBCA87ull));
			}
		}
		__attribute__((target("simd128"))) Clave Acaba(uint64 formato) const
		{
			uint64 v[8];
			for(uint32 k = 0; k < 4; k++) wasm_v128_store(v + k * 2, m_suma[k]);
			Clave c{Mezcla(formato ^ 0xC2B2AE3D27D4EB4Full), Mezcla(formato + 0x165667B19E3779F9ull)};
			for(uint32 k = 0; k < 8; k++)
			{
				c.a = Mezcla(c.a ^ v[k]);
				c.b = Mezcla((c.b + v[7 - k]) * 0x9E3779B185EBCA87ull);
			}
			return c;
		}

	private:
		static uint64 Mezcla(uint64 h)
		{
			h ^= h >> 33;
			h *= 0xFF51AFD7ED558CCDull;
			h ^= h >> 33;
			h *= 0xC4CEB9FE1A85EC53ull;
			return h ^ (h >> 33);
		}
		v128_t m_suma[4] = {wasm_u64x2_const(0x9E3779B185EBCA87ull, 0xC2B2AE3D27D4EB4Full), wasm_u64x2_const(0x165667B19E3779F9ull, 0x85EBCA77C2B2AE63ull),
		                    wasm_u64x2_const(0x27D4EB2F165667C5ull, 0x9FB21C651E98DF25ull), wasm_u64x2_const(0xA0761D6478BD642Full, 0xE7037ED1A0B428DBull)};
		v128_t m_llave[4] = {wasm_u64x2_const(0xBE4BA423396CFEB8ull, 0x1CAD21F72C81017Cull), wasm_u64x2_const(0xDB979083E96DD4DEull, 0x1F67B3B7A4A44072ull),
		                     wasm_u64x2_const(0x78E5C0CC4EE679CBull, 0x2172FFCC7DD05A82ull), wasm_u64x2_const(0x8E2443F7744608B8ull, 0x4C263A81E69035E0ull)};
	};

	//La suma de los bloques de la memoria de la GS que ocupa una textura. Con la dirección de TEX0, que va en bloques,
	//cada bloque son 256 bytes seguidos
	template <typename Storage>
	void SumaBloques(Suma& s, const uint8* ram, uint32 mascaraRam, uint32 ptr, uint32 ancho64, uint32 w, uint32 h, uint32 mascara)
	{
		const uint32 paginasFila = ancho64 * 64;
		for(uint32 y = 0; y < h; y += Storage::BLOCKHEIGHT)
		{
			for(uint32 x = 0; x < w; x += Storage::BLOCKWIDTH)
			{
				const uint32 pagina = (x / Storage::PAGEWIDTH) + (y / Storage::PAGEHEIGHT) * paginasFila / Storage::PAGEWIDTH;
				const uint32 bloque = Storage::m_nBlockSwizzleTable[(y % Storage::PAGEHEIGHT) / Storage::BLOCKHEIGHT][(x % Storage::PAGEWIDTH) / Storage::BLOCKWIDTH];
				s.Bloque(ram + ((ptr + pagina * CGsPixelFormats::PAGESIZE + bloque * CGsPixelFormats::BLOCKSIZE) & mascaraRam), mascara);
			}
		}
	}

	//Lo último que ha entrado en las páginas que ocupa (v0.155.0): `sellos`, un número por página de 8 KB (512), que sube
	//con cada cosa que entra en ella (CGsTextureCache::PuchiSellos). La textura puede empezar a mitad de página
	template <typename Storage>
	uint32 SelloBloques(const uint32* sellos, uint32 ptr, uint32 ancho64, uint32 w, uint32 h)
	{
		const uint32 paginasFila = ancho64 * 64;
		uint32 sello = 0;
		for(uint32 y = 0; y < h; y += Storage::PAGEHEIGHT)
		{
			for(uint32 x = 0; x < w; x += Storage::PAGEWIDTH)
			{
				const uint32 dir = ptr + ((x / Storage::PAGEWIDTH) + (y / Storage::PAGEHEIGHT) * paginasFila / Storage::PAGEWIDTH) * CGsPixelFormats::PAGESIZE;
				sello = std::max(sello, std::max(sellos[(dir >> 13) & 511], sellos[((dir + CGsPixelFormats::PAGESIZE - 1) >> 13) & 511]));
			}
		}
		return sello;
	}

	//Dónde está un nivel de detalle de una textura: en bloques de 256 bytes, y el ancho de su búfer en 64 puntos
	struct Sitio
	{
		uint32 bloque = 0, tbw = 0;
	};

	//Lo que hay en el pack de texturas en HD para una textura, según cómo la use el dibujo (v0.133.0, PuchiHdPs2.inc)
	struct Hd
	{
		uint64 paleta = 0, texA = 0;
		uint64 zona = 0;		//el registro CLAMP, si usa solo una zona
		uint64 niveles = 0;		//cuántos y dónde están
		uint32 imagen0 = 0;		//en la que se calcularon sus nombres
		uint32 veces = 0;
		PuchiHd::ImagenPtr imagen;
	};

	struct Textura
	{
		GLuint nombre = 0;
		GLenum formato = 0;
		uint32 ancho = 0, alto = 0;
		uint32 bytes = 0;
		uint32 usada = 0;	//última imagen en la que se ha dibujado con ella
		uint32 niveles = 1;	//con las versiones reducidas (v0.145.0)
		uint32 alfaMinima = 0;	//la menor de sus puntos, si se sabe (PuchiPintadas.inc)
		//(v0.155.0) Lo que suman sus niveles de detalle en la memoria de la consola: dónde estaban y el sello más alto de
		//sus páginas cuando se sumaron (PuchiPintadas.inc)
		uint64 nivelesDonde = 0, nivelesSuma = 0;
		uint32 nivelesSello = 0;
		bool fiel = false;	//pintada con los niveles que subió el juego, y no con los hechos a partir de la entera
		Clave clave;
		std::vector<Hd> hd;
	};
	typedef std::shared_ptr<Textura> TexturaPtr;

	struct Cuenta
	{
		uint32 iguales = 0;	//páginas tocadas, pero la textura es la misma
		uint32 vistas = 0;	//contenido ya subido antes
		uint32 subidas = 0;
		uint32 cuantas = 0;
		uint32 bytes = 0;
	};
	inline Cuenta g_cuenta;
	inline bool g_activo = true;
	inline uint32 g_imagen = 0;

	class Almacen
	{
	public:
		//Una textura que tuvo `clave`, o nada
		TexturaPtr Busca(const Clave& clave)
		{
			auto i = m_porClave.find(clave);
			if(i == m_porClave.end()) return nullptr;
			//Al principio de la lista, lo último usado
			m_lista.splice(m_lista.begin(), m_lista, i->second);
			return *i->second;
		}
		//Una textura para un contenido nuevo, que hay que subir entera
		TexturaPtr Nueva(const Clave& clave, GLenum formato, uint32 ancho, uint32 alto, uint32 niveles = 1)
		{
			uint32 bytes = ancho * alto * (formato == GL_RGBA8 ? 4 : formato == GL_R8 ? 1 : 2);
			if(niveles > 1) bytes += bytes / 3;
			TexturaPtr t;
			//Con bastantes guardadas, se aprovecha la más antigua de las mismas medidas que ya no use nadie
			if(m_bytes + bytes > MAXIMO / 2 || m_lista.size() >= CUANTAS / 2)
			{
				uint32 mirar = 64;
				for(auto i = m_lista.rbegin(); i != m_lista.rend() && mirar; ++i, mirar--)
				{
					if((*i)->formato != formato || (*i)->ancho != ancho || (*i)->alto != alto || (*i)->niveles != niveles || !Libre(*i)) continue;
					t = *i;
					m_porClave.erase(t->clave);
					m_lista.erase(std::next(i).base());
					break;
				}
			}
			if(t)
			{
				glBindTexture(GL_TEXTURE_2D, t->nombre);
			}
			else
			{
				t = std::make_shared<Textura>();
				t->formato = formato;
				t->ancho = ancho;
				t->alto = alto;
				t->niveles = niveles;
				t->bytes = bytes;
				glGenTextures(1, &t->nombre);
				glBindTexture(GL_TEXTURE_2D, t->nombre);
				glTexStorage2D(GL_TEXTURE_2D, static_cast<GLsizei>(niveles), formato, ancho, alto);
				m_bytes += bytes;
			}
			t->clave = clave;
			t->hd.clear();
			t->nivelesDonde = 0;
			t->fiel = false;
			t->usada = g_imagen;
			m_lista.push_front(t);
			m_porClave[clave] = m_lista.begin();
			Poda();
			g_cuenta.cuantas = static_cast<uint32>(m_lista.size());
			g_cuenta.bytes = m_bytes;
			return t;
		}
		//La misma textura con otro contenido, para subirle solo lo que ha cambiado
		void Cambia(const TexturaPtr& t, const Clave& clave)
		{
			auto i = m_porClave.find(t->clave);
			if(i == m_porClave.end()) return;
			auto sitio = i->second;
			m_porClave.erase(i);
			t->clave = clave;
			t->hd.clear();
			t->nivelesDonde = 0;
			t->fiel = false;
			m_porClave[clave] = sitio;
			m_lista.splice(m_lista.begin(), m_lista, sitio);
		}
		void Vacia()
		{
			for(auto& t : m_lista) glDeleteTextures(1, &t->nombre);
			m_lista.clear();
			m_porClave.clear();
			m_bytes = 0;
			g_cuenta.cuantas = 0;
			g_cuenta.bytes = 0;
		}

	private:
		static constexpr uint32 MAXIMO = 64 << 20;	//bytes de texturas guardadas
		static constexpr uint32 CUANTAS = 2048;
		typedef std::list<TexturaPtr> Lista;

		//Sin nadie que la tenga puesta y sin usar en las últimas imágenes: la tarjeta gráfica ya ha acabado con ella
		static bool Libre(const TexturaPtr& t) { return t.use_count() == 1 && g_imagen - t->usada > 3; }

		void Poda()
		{
			if(m_bytes <= MAXIMO && m_lista.size() <= CUANTAS) return;
			for(auto i = m_lista.end(); i != m_lista.begin() && (m_bytes > MAXIMO * 7ull / 8 || m_lista.size() > CUANTAS * 7 / 8);)
			{
				--i;
				if(!Libre(*i)) continue;
				glDeleteTextures(1, &(*i)->nombre);
				m_bytes -= (*i)->bytes;
				m_porClave.erase((*i)->clave);
				i = m_lista.erase(i);
			}
		}

		Lista m_lista;
		std::unordered_map<Clave, Lista::iterator, Reparte> m_porClave;
		uint32 m_bytes = 0;
	};
}

#endif
