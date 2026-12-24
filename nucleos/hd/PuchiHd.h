//PuchiEmulator (v0.133.0): texturas en HD de los packs de PCSX2 (PlayStation 2) y de Dolphin (GameCube). Esta parte es la
//misma para los dos: el buzón por el que el dibujo pide una textura por su nombre y la app la manda ya preparada, en otro
//hilo (src/emulador/texturasHd.ts). El dibujo puede ir en otro hilo que la app: no se llama a JavaScript desde aquí, la app
//recoge los pedidos entre imagen e imagen.
#pragma once

#include <algorithm>
#include <cstdint>
#include <cstdlib>
#include <deque>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace PuchiHd
{
	//Los comprimidos los lee la tarjeta gráfica tal cual: ocupan entre la cuarta y la octava parte. Los BC son los de los
	//ficheros DDS (los iPhone recientes los leen); los ETC2, los que hace la app a partir de un PNG
	enum Formato : int
	{
		RGBA8 = 0,
		ETC2_RGB = 1,
		ETC2_RGBA = 2,
		BC1 = 3,
		BC3 = 4,
		BC7 = 5,
	};
	inline uint32_t BytesDe(int formato, uint32_t ancho, uint32_t alto)
	{
		if(formato == RGBA8) return ancho * alto * 4;
		return ((ancho + 3) / 4) * ((alto + 3) / 4) * (((formato == ETC2_RGB) || (formato == BC1)) ? 8 : 16);
	}
	//El nombre del formato en OpenGL
	inline uint32_t FormatoGl(int formato)
	{
		switch(formato)
		{
		case ETC2_RGB: return 0x9274;
		case ETC2_RGBA: return 0x9278;
		case BC1: return 0x83F1;
		case BC3: return 0x83F3;
		case BC7: return 0x8E8C;
		default: return 0x8058;
		}
	}

	struct Nivel
	{
		uint32_t ancho = 0, alto = 0, bytes = 0;
		uint8_t* datos = nullptr;
	};

	enum Estado : uint8_t
	{
		EN_CAMINO,	//pedida; mientras, la del juego
		LLEGADA,	//con sus datos, sin subir a la tarjeta gráfica
		PUESTA,		//en la tarjeta gráfica
		NO_HAY,		//el pack no la lleva, o no se ha podido leer
		SOLTADA,	//se quitó para hacer sitio: si vuelve a hacer falta, se pide otra vez
	};

	struct Imagen
	{
		uint32_t id = 0;
		std::string nombres;
		Estado estado = EN_CAMINO;
		int formato = RGBA8;
		std::vector<Nivel> niveles;
		uint32_t textura = 0;	//en la tarjeta gráfica
		uint32_t bytes = 0;
		uint32_t usada = 0;		//última imagen en la que ha hecho falta
		bool propios = false;	//los niveles son dibujos distintos, no la misma cada vez más pequeña

		Imagen() = default;
		Imagen(const Imagen&) = delete;
		Imagen& operator=(const Imagen&) = delete;
		~Imagen() { Libera(); }
		void Libera()
		{
			for(auto& n : niveles) free(n.datos);
			niveles.clear();
		}
	};
	typedef std::shared_ptr<Imagen> ImagenPtr;

	//Lo que pide el dibujo y no sigue haciendo falta tras estas imágenes se deja de pedir
	constexpr uint32_t IMAGENES_SIN_USAR = 180;
	//Y lo que se guarda, preparado, lo que llegó cuando ya no hacía falta: unos 30 segundos
	constexpr uint32_t IMAGENES_GUARDADA = 1800;

	class Buzon
	{
	public:
		//Las texturas de ahora, por el nombre que se pidió. `ancho`, lo que mide la del juego: para no preparar una mayor
		//de lo que se va a ver
		ImagenPtr Pide(const std::string& nombres, uint32_t ancho)
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			auto& i = m_porNombre[nombres];
			if(!i || (i->estado == SOLTADA))
			{
				i = std::make_shared<Imagen>();
				i->id = ++m_ultimo;
				i->nombres = nombres;
				i->usada = m_imagen;
				m_porId[i->id] = i;
				m_pedidos.push_back(std::to_string(i->id) + "|" + std::to_string(ancho) + "|" + nombres);
			}
			return i;
		}
		//Una por imagen, en el hilo del dibujo
		void Pasa()
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			m_imagen++;
			m_subido = 0;
			//Las que el pack no lleva se olvidan al rato: un vídeo es una textura nueva en cada imagen
			if((m_imagen & 255) == 0)
			{
				for(auto i = m_porNombre.begin(); i != m_porNombre.end();)
				{
					if((i->second->estado == NO_HAY) && (m_imagen - i->second->usada > 600))
					{
						i->second->estado = SOLTADA;
						m_porId.erase(i->second->id);
						i = m_porNombre.erase(i);
					}
					//Llegó cuando el juego ya no la usaba (las de un menú o una carga): no ocupa memoria para siempre
					else if((i->second->estado == LLEGADA) && (m_imagen - i->second->usada > IMAGENES_GUARDADA))
					{
						i->second->Libera();
						i->second->estado = SOLTADA;
						m_porId.erase(i->second->id);
						i = m_porNombre.erase(i);
					}
					else ++i;
				}
			}
		}
		uint32_t Ahora() const { return m_imagen; }
		//Cuánto se sube a la tarjeta gráfica en cada imagen, para que ninguna se alargue
		bool Cabe(uint32_t bytes)
		{
			if(m_subido && (m_subido + bytes > SUBIR_POR_IMAGEN)) return false;
			m_subido += bytes;
			return true;
		}
		void Puesta(Imagen& i, uint32_t textura, uint32_t bytes)
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			i.Libera();
			i.textura = textura;
			i.bytes = bytes;
			i.estado = PUESTA;
			m_bytes += bytes;
			m_puestas++;
		}
		//Las que hay que quitar de la tarjeta gráfica porque ya no caben: las que llevan más sin usarse
		template <typename Quita>
		void Poda(Quita quita)
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			if(m_bytes <= m_maximo) return;
			std::vector<ImagenPtr> todas;
			for(auto& [n, i] : m_porNombre)
			{
				if(i && (i->estado == PUESTA) && (m_imagen - i->usada > 4)) todas.push_back(i);
			}
			std::sort(todas.begin(), todas.end(), [](const ImagenPtr& a, const ImagenPtr& b) { return a->usada < b->usada; });
			for(auto& i : todas)
			{
				if(m_bytes <= m_maximo / 8 * 7) break;
				quita(i->textura);
				i->textura = 0;
				i->estado = SOLTADA;
				m_bytes -= i->bytes;
				m_puestas--;
				m_soltadas++;
				m_porId.erase(i->id);
				m_porNombre.erase(i->nombres);
			}
		}
		void Vacia()
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			for(auto& [n, i] : m_porNombre)
			{
				if(i) i->estado = SOLTADA;
			}
			m_porNombre.clear();
			m_porId.clear();
			m_pedidos.clear();
			m_bytes = 0;
			m_puestas = 0;
		}
		void Maximo(uint32_t bytes) { m_maximo = bytes; }

		//---- Para la app, entre imagen e imagen ----

		//El siguiente pedido, «id|ancho|nombre|nombre…»; vacío si no queda ninguno
		const char* Siguiente()
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			if(m_pedidos.empty()) return "";
			m_texto = std::move(m_pedidos.front());
			m_pedidos.pop_front();
			return m_texto.c_str();
		}
		uint8_t* Sitio(uint32_t id, uint32_t nivel, uint32_t ancho, uint32_t alto, int formato)
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			auto i = m_porId.find(id);
			if((i == m_porId.end()) || (i->second->estado != EN_CAMINO) || (nivel != i->second->niveles.size())) return nullptr;
			Nivel n;
			n.ancho = ancho;
			n.alto = alto;
			n.bytes = BytesDe(formato, ancho, alto);
			n.datos = static_cast<uint8_t*>(malloc(n.bytes));
			if(!n.datos) return nullptr;
			i->second->formato = formato;
			i->second->niveles.push_back(n);
			return n.datos;
		}
		//Si aún hace falta. Si no, se olvida: la próxima vez se pedirá de nuevo
		bool Sigue(uint32_t id)
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			auto i = m_porId.find(id);
			if(i == m_porId.end()) return false;
			if(m_imagen - i->second->usada <= IMAGENES_SIN_USAR) return true;
			i->second->estado = SOLTADA;
			m_porNombre.erase(i->second->nombres);
			m_porId.erase(i);
			return false;
		}
		//Ya están todos sus niveles; 0, que no hay. `como`: 1, no se ha podido leer; 2, con niveles propios
		void Lista(uint32_t id, uint32_t niveles, int como)
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			auto i = m_porId.find(id);
			if((i == m_porId.end()) || (i->second->estado != EN_CAMINO)) return;
			auto& v = *i->second;
			if(niveles && (v.niveles.size() == niveles))
			{
				v.propios = como == 2;
				v.estado = LLEGADA;
				return;
			}
			v.Libera();
			v.estado = NO_HAY;
			if((como == 1) || niveles) m_fallidas++;
		}
		double Medida(int cual)
		{
			std::lock_guard<std::mutex> cerrojo(m_mutex);
			switch(cual)
			{
			case 0: return m_puestas;
			case 1: return m_fallidas;
			case 2: return std::count_if(m_porId.begin(), m_porId.end(), [](const auto& x) { return x.second->estado == EN_CAMINO; });
			case 3: return m_bytes / 1048576.0;
			case 4: return m_soltadas;
			case 5: return m_dibujos;
			case 6: return 0;
			//Las que están preparadas y el juego no ha vuelto a usar
			case 9: return std::count_if(m_porId.begin(), m_porId.end(), [](const auto& x) { return x.second->estado == LLEGADA; });
			//Las que el juego ha usado y el pack no lleva
			case 8: return std::count_if(m_porId.begin(), m_porId.end(), [](const auto& x) { return x.second->estado == NO_HAY; });
			}
			return 0;
		}

		uint32_t m_dibujos = 0;

	private:
		static constexpr uint32_t SUBIR_POR_IMAGEN = 3 << 20;

		std::mutex m_mutex;
		std::unordered_map<std::string, ImagenPtr> m_porNombre;
		std::unordered_map<uint32_t, ImagenPtr> m_porId;
		std::deque<std::string> m_pedidos;
		std::string m_texto;
		uint32_t m_ultimo = 0, m_imagen = 0, m_subido = 0;
		uint32_t m_bytes = 0, m_maximo = 160 << 20;
		uint32_t m_puestas = 0, m_fallidas = 0, m_soltadas = 0;
	};

	inline Buzon g_buzon;
	//Con un pack puesto. Antes de la primera imagen
	inline bool g_activo = false;
}

#define PUCHI_HD_EXPORTA(n) extern "C" __attribute__((used, visibility("default")))
//Lo que llama la app: una sola vez, en el fichero principal de cada núcleo
#define PUCHI_HD_FUNCIONES \
	PUCHI_HD_EXPORTA(puchi_textura_pide) const char* puchi_textura_pide() { return PuchiHd::g_buzon.Siguiente(); } \
	PUCHI_HD_EXPORTA(puchi_textura_sitio) uint8_t* puchi_textura_sitio(int id, int nivel, int w, int h, int formato) { return PuchiHd::g_buzon.Sitio(id, nivel, w, h, formato); } \
	PUCHI_HD_EXPORTA(puchi_textura_sigue) int puchi_textura_sigue(int id) { return PuchiHd::g_buzon.Sigue(id) ? 1 : 0; } \
	PUCHI_HD_EXPORTA(puchi_textura_lista) void puchi_textura_lista(int id, int niveles, int como) { PuchiHd::g_buzon.Lista(id, niveles, como); } \
	PUCHI_HD_EXPORTA(puchi_texturas) double puchi_texturas(int cual) { return PuchiHd::g_buzon.Medida(cual); } \
	PUCHI_HD_EXPORTA(puchi_texturas_activa) void puchi_texturas_activa(int si, int maximoMb) \
	{ \
		PuchiHd::g_activo = si != 0; \
		if(maximoMb > 0) PuchiHd::g_buzon.Maximo(static_cast<uint32_t>(maximoMb) << 20); \
	}
