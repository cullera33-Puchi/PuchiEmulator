//PuchiEmulator (v0.110.0): subir texturas a la memoria de la GS por filas y no píxel a píxel.
//
//La GS reparte cada imagen en páginas, bloques y columnas, y Play! calculaba la dirección de cada píxel por separado
//(en 4 bits, dos veces: para leerlo y para escribirlo). Los Simpson: Hit & Run sube texturas sin parar mientras se
//conduce y se le iba en esto una sexta parte del procesador. Aquí la dirección se calcula una vez por fila y página;
//en 4 y 8 bits, las filas de una columna entera van con SIMD. Antes hay que incluir GsPixelFormats.h.
#pragma once

#include <algorithm>
#include <cstring>
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif

namespace PuchiTexeles
{
	constexpr uint32 MASCARA_RAM = CGSHandler::RAMSIZE - 1;

	//Dónde está cada píxel dentro de su página, en bytes; en 4 bits, en medios bytes
	template <typename Storage>
	struct Pagina
	{
		static constexpr uint32 ANCHO = Storage::PAGEWIDTH, ALTO = Storage::PAGEHEIGHT;
		const uint32* tabla;
		Pagina()
		    : tabla(CGsPixelFormats::CPixelIndexor<Storage>::GetPageOffsets())
		{
		}
		const uint32* Fila(uint32 y) const { return tabla + ((y % ALTO) * ANCHO); }
	};

	template <>
	struct Pagina<CGsPixelFormats::STORAGEPSMT4>
	{
		typedef CGsPixelFormats::STORAGEPSMT4 T4;
		static constexpr uint32 ANCHO = T4::PAGEWIDTH, ALTO = T4::PAGEHEIGHT;
		const uint32* tabla;
		static const uint32* Crea()
		{
			static uint32 t[ALTO * ANCHO];
			for(uint32 y = 0; y < ALTO; y++)
				for(uint32 x = 0; x < ANCHO; x++)
				{
					const uint32 bloque = T4::m_nBlockSwizzleTable[y / T4::BLOCKHEIGHT][x / T4::BLOCKWIDTH];
					const uint32 bx = x % T4::BLOCKWIDTH, by = y % T4::BLOCKHEIGHT;
					const uint32 columna = by / T4::COLUMNHEIGHT, cy = by % T4::COLUMNHEIGHT;
					const uint32 desplaza = (bx & 0x18) + ((cy & 2) << 1);
					const uint32 palabra = T4::m_nColumnWordTable[((cy & 2) >> 1) ^ (columna & 1)][cy & 1][bx & 7];
					t[y * ANCHO + x] = 2 * (bloque * CGsPixelFormats::BLOCKSIZE + columna * CGsPixelFormats::COLUMNSIZE + palabra * 4) + desplaza / 4;
				}
			return t;
		}
		Pagina()
		{
			static const uint32* creada = Crea();
			tabla = creada;
		}
		const uint32* Fila(uint32 y) const { return tabla + ((y % ALTO) * ANCHO); }
	};

	//Dirección de la página de un píxel, sin dar la vuelta a la memoria
	template <typename Storage>
	uint32 DirPagina(uint32 puntero, uint32 ancho, uint32 x, uint32 y)
	{
		return puntero + ((x / Storage::PAGEWIDTH) + (y / Storage::PAGEHEIGHT) * (ancho * 64) / Storage::PAGEWIDTH) * CGsPixelFormats::PAGESIZE;
	}

	//Una subida: por dónde va, y lo que mide
	struct Subida
	{
		uint8* ram;
		uint32 puntero, ancho;
		uint32 x0, y0, anchoZona, altoZona;
		uint32& rx;
		uint32& ry;
	};

	//Reparte los píxeles en trozos de una fila y una página: tramo(base, tabla de la fila, x en la página, y, cuántos)
	template <typename Storage, typename Tramo>
	void PorFilas(Subida& s, uint32 pixeles, Tramo&& tramo)
	{
		const Pagina<Storage> pagina;
		//Los datos llegan en múltiplos de 16 bytes: lo que sobra no es de la imagen
		const uint32 hechos = s.ry * s.anchoZona + s.rx, todos = s.altoZona * s.anchoZona;
		pixeles = std::min(pixeles, todos > hechos ? todos - hechos : 0);
		while(pixeles)
		{
			const uint32 x = (s.rx + s.x0) % 2048, y = (s.ry + s.y0) % 2048;
			const uint32 px = x % Storage::PAGEWIDTH;
			const uint32 n = std::min({pixeles, Storage::PAGEWIDTH - px, s.anchoZona - s.rx});
			tramo(DirPagina<Storage>(s.puntero, s.ancho, x, y), pagina.Fila(y), px, y, n);
			s.rx += n;
			if(s.rx == s.anchoZona)
			{
				s.rx = 0;
				s.ry++;
			}
			pixeles -= n;
		}
	}

#ifdef __wasm_simd128__
	//Ocho bytes que van cada uno a su sitio de una columna: solo los bits de la máscara
	inline uint64 Mezcla(uint8* d, uint64 v, uint64 mascara)
	{
		uint64 antes;
		memcpy(&antes, d, 8);
		const uint64 cambio = (antes ^ v) & mascara;
		antes ^= cambio;
		memcpy(d, &antes, 8);
		return cambio;
	}
#endif

	inline bool Sube4(Subida& s, const uint8* src, uint32 bytes)
	{
		typedef CGsPixelFormats::STORAGEPSMT4 T4;
		uint64 cambio = 0;
		uint32 i = 0; //en píxeles
		PorFilas<T4>(s, bytes * 2, [&](uint32 base, const uint32* fila, uint32 px, uint32, uint32 n) {
			uint32 k = 0;
			auto uno = [&]() {
				const uint8 v = (src[i >> 1] >> ((i & 1) * 4)) & 0x0F;
				const uint32 o = fila[px + k];
				uint8& d = s.ram[(base + (o >> 1)) & MASCARA_RAM];
				const uint32 sube = (o & 1) * 4;
				const uint8 c = static_cast<uint8>((((d >> sube) & 0x0F) ^ v) << sube);
				d ^= c;
				cambio |= c;
				k++;
				i++;
			};
#ifdef __wasm_simd128__
			while(k < n && ((px + k) % T4::BLOCKWIDTH)) uno();
			if(!(i & 1))
				for(; k + 32 <= n; k += 32, i += 32)
				{
					//Los píxeles de 8 en 8 van a la misma palabra, y los pares y los impares a palabras seguidas
					const v128_t a = wasm_i8x16_shuffle(wasm_v128_load(src + (i >> 1)), wasm_i8x16_const_splat(0), 0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15);
					const v128_t pares = wasm_v128_and(a, wasm_i8x16_const_splat(0x0F)), impares = wasm_u8x16_shr(a, 4);
					const v128_t v01 = wasm_i32x4_shuffle(pares, impares, 0, 4, 1, 5), v23 = wasm_i32x4_shuffle(pares, impares, 2, 6, 3, 7);
					const uint32* f = fila + px + k;
					const uint32 sube = (f[0] & 1) * 4;
					const uint64 m = 0x0F0F0F0F0F0F0F0FULL << sube;
					auto pon = [&](uint32 x, uint64 v) { cambio |= Mezcla(s.ram + ((base + (f[x] >> 1)) & MASCARA_RAM), v << sube, m); };
					pon(0, wasm_u64x2_extract_lane(v01, 0));
					pon(2, wasm_u64x2_extract_lane(v01, 1));
					pon(4, wasm_u64x2_extract_lane(v23, 0));
					pon(6, wasm_u64x2_extract_lane(v23, 1));
				}
#endif
			while(k < n) uno();
		});
		return cambio != 0;
	}

	inline bool Sube8(Subida& s, const uint8* src, uint32 bytes)
	{
		typedef CGsPixelFormats::STORAGEPSMT8 T8;
		uint64 cambio = 0;
		PorFilas<T8>(s, bytes, [&](uint32 base, const uint32* fila, uint32 px, uint32, uint32 n) {
			uint32 k = 0;
			auto uno = [&]() {
				uint8& d = s.ram[(base + fila[px + k]) & MASCARA_RAM];
				cambio |= d ^ src[k];
				d = src[k];
				k++;
			};
#ifdef __wasm_simd128__
			while(k < n && ((px + k) % T8::BLOCKWIDTH)) uno();
			for(; k + 16 <= n; k += 16)
			{
				//0, 8, 1 y 9 a los bytes pares (o impares) de dos palabras seguidas; 2, 10, 3 y 11, a las dos siguientes
				const v128_t a = wasm_i8x16_shuffle(wasm_v128_load(src + k), wasm_i8x16_const_splat(0), 0, 8, 1, 9, 2, 10, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15);
				const v128_t v01 = wasm_u16x8_extend_low_u8x16(a), v23 = wasm_u16x8_extend_high_u8x16(a);
				const uint32* f = fila + px + k;
				const uint32 sube = (f[0] & 1) * 8;
				const uint64 m = 0x00FF00FF00FF00FFULL << sube;
				auto pon = [&](uint32 x, uint64 v) { cambio |= Mezcla(s.ram + ((base + (f[x] & ~1u)) & MASCARA_RAM), v << sube, m); };
				pon(0, wasm_u64x2_extract_lane(v01, 0));
				pon(2, wasm_u64x2_extract_lane(v01, 1));
				pon(4, wasm_u64x2_extract_lane(v23, 0));
				pon(6, wasm_u64x2_extract_lane(v23, 1));
			}
#endif
			while(k < n) uno();
			src += n;
		});
		return cambio != 0;
	}

	//16 y 32 bits
	template <typename Storage>
	bool SubeEnteros(Subida& s, const void* datos, uint32 bytes)
	{
		typedef typename Storage::Unit Unidad;
		auto src = static_cast<const uint8*>(datos);
		uint64 cambio = 0;
		PorFilas<Storage>(s, bytes / sizeof(Unidad), [&](uint32 base, const uint32* fila, uint32 px, uint32, uint32 n) {
			const uint32* f = fila + px;
			uint32 k = 0;
			auto uno = [&]() {
				Unidad v, antes;
				memcpy(&v, src + k * sizeof(Unidad), sizeof(Unidad));
				uint8* d = s.ram + ((base + f[k]) & MASCARA_RAM);
				memcpy(&antes, d, sizeof(Unidad));
				cambio |= antes ^ v;
				memcpy(d, &v, sizeof(Unidad));
				k++;
			};
			if constexpr(sizeof(Unidad) == 4)
			{
				//Los píxeles van de dos en dos
				if(px & 1) uno();
				for(; k + 2 <= n; k += 2)
				{
					uint64 v, antes;
					memcpy(&v, src + k * 4, 8);
					uint8* d = s.ram + ((base + f[k]) & MASCARA_RAM);
					memcpy(&antes, d, 8);
					cambio |= antes ^ v;
					memcpy(d, &v, 8);
				}
			}
			while(k < n) uno();
			src += n * sizeof(Unidad);
		});
		return cambio != 0;
	}

	//24 bits, y los formatos que ocupan el byte de arriba de cada píxel de 32: solo cambian sus bits
	template <typename Storage, uint32 MASCARA, typename Lee>
	void SubeParte(Subida& s, uint32 pixeles, Lee&& lee)
	{
		PorFilas<Storage>(s, pixeles, [&](uint32 base, const uint32* fila, uint32 px, uint32, uint32 n) {
			for(uint32 k = 0; k < n; k++)
			{
				uint8* d = s.ram + ((base + fila[px + k]) & MASCARA_RAM);
				uint32 v;
				memcpy(&v, d, 4);
				v = (v & ~MASCARA) | lee();
				memcpy(d, &v, 4);
			}
		});
	}

	//Una zona de 16 o 32 bits de la memoria de la GS, a un búfer (para las texturas)
	template <typename Storage>
	void Lee(const uint8* ram, uint32 puntero, uint32 ancho, uint32 x0, uint32 y0, uint32 w, uint32 h, typename Storage::Unit* dst)
	{
		const Pagina<Storage> pagina;
		for(uint32 y = y0; y < y0 + h; y++)
		{
			const uint32* fila = pagina.Fila(y);
			for(uint32 x = x0; x < x0 + w;)
			{
				const uint32 px = x % Storage::PAGEWIDTH, n = std::min<uint32>(Storage::PAGEWIDTH - px, x0 + w - x);
				const uint32 base = DirPagina<Storage>(puntero, ancho, x, y);
				for(uint32 k = 0; k < n; k++) memcpy(dst + k, ram + ((base + fila[px + k]) & MASCARA_RAM), sizeof(*dst));
				dst += n;
				x += n;
			}
		}
	}
}
