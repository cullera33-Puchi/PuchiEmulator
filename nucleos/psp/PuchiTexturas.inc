// PuchiEmulator: las texturas en HD (v0.90.0) se preparan en otro hilo de la app (src/emulador/texturas.worker.ts), que
// las lee del .zip del pack, las descomprime y las deja en RGBA. Aquí se piden y, al llegar, se ponen; mientras, el
// juego usa la suya. Se incluye en ReplacedTexture.cpp. Sin ese hilo, PPSSPP las prepara él, parando el juego.
#include <map>
#include <emscripten/em_js.h>

PuchiTexturasMedida puchiTexturas;
static std::map<int, ReplacedTexture *> puchiPedidas;
static int puchiUltimoPedido;

EM_JS(int, puchi_pedir_textura, (int id, const char *nombres, int w, int h), {
	const t = Module["puchiTexturas"];
	return t && t.pedir(id, UTF8ToString(nombres), w, h) ? 1 : 0;
});

bool ReplacedTexture::PuchiPedir() {
	if (desc_.indexed || desc_.filenames.empty())
		return false;
	std::string nombres;
	for (const std::string &n : desc_.filenames) {
		if (n.empty())
			break;
		if (HasParentDirComponent(n))
			return false;
		nombres += n + "|";
	}
	const int id = ++puchiUltimoPedido;
	if (!puchi_pedir_textura(id, nombres.c_str(), desc_.newW, desc_.newH))
		return false;
	puchiPedido_ = id;
	puchiPedidas[id] = this;
	return true;
}

// Ya no hace falta: si llega después, no se pone
void ReplacedTexture::PuchiSoltar() {
	if (!puchiPedido_)
		return;
	puchiPedidas.erase(puchiPedido_);
	puchiPedido_ = 0;
	SetState(ReplacementState::UNLOADED);
	if (threadWaitable_)
		threadWaitable_->Notify();
}

uint8_t *ReplacedTexture::PuchiSitio(int nivel, int w, int h) {
	if (nivel < 0 || nivel >= MAX_REPLACEMENT_MIP_LEVELS || w <= 0 || h <= 0 || w > 8192 || h > 8192)
		return nullptr;
	if ((int)data_.size() <= nivel) {
		data_.resize(nivel + 1);
		levels_.resize(nivel + 1);
	}
	try {
		data_[nivel].resize((size_t)w * h * 4);
	} catch (const std::bad_alloc &) {
		return nullptr;
	}
	levels_[nivel] = ReplacedTextureLevel{};
	levels_[nivel].w = w;
	levels_[nivel].h = h;
	return data_[nivel].data();
}

void ReplacedTexture::PuchiLista(int niveles) {
	puchiPedidas.erase(puchiPedido_);
	puchiPedido_ = 0;
	if (niveles <= 0 || niveles > (int)levels_.size()) {
		data_.clear();
		levels_.clear();
		puchiTexturas.fallidas++;
		SetState(ReplacementState::NOT_FOUND);
	} else {
		data_.resize(niveles);
		levels_.resize(niveles);
		fmt = Draw::DataFormat::R8G8B8A8_UNORM;
		alphaStatus_ = CheckAlpha32Rect((u32 *)data_[0].data(), levels_[0].w, levels_[0].w, levels_[0].h, 0xFF000000);
		for (ReplacedTextureLevel &v : levels_) {
			v.fullW = v.w * desc_.w / desc_.newW;
			v.fullH = v.h * desc_.h / desc_.newH;
			v.fullDataSize = v.fullW * v.fullH * 4;
		}
		puchiTexturas.puestas++;
		SetState(ReplacementState::ACTIVE);
	}
	if (threadWaitable_)
		threadWaitable_->Notify();
}

#define PUCHI_EXPORTA(n) extern "C" __attribute__((used, export_name(#n)))
// Dónde escribir un nivel de una textura pedida (4 bytes por punto), o 0 si ya no hace falta
PUCHI_EXPORTA(puchi_textura_sitio) uint8_t *puchi_textura_sitio(int id, int nivel, int w, int h) {
	auto t = puchiPedidas.find(id);
	return t == puchiPedidas.end() ? nullptr : t->second->PuchiSitio(nivel, w, h);
}
// Si una textura pedida sigue haciendo falta
PUCHI_EXPORTA(puchi_textura_sigue) int puchi_textura_sigue(int id) { return puchiPedidas.count(id) ? 1 : 0; }
// Ya están todos sus niveles; 0, si no se ha podido
PUCHI_EXPORTA(puchi_textura_lista) void puchi_textura_lista(int id, int niveles) {
	auto t = puchiPedidas.find(id);
	if (t != puchiPedidas.end())
		t->second->PuchiLista(niveles);
}
// 0: puestas, 1: fallidas, 2: pedidas sin llegar, 3: MB en memoria, 4: soltadas por espacio, 5: sustituciones del pack,
// 6: el pack es de otra versión del juego
PUCHI_EXPORTA(puchi_texturas) double puchi_texturas(int i) {
	switch (i) {
	case 0: return puchiTexturas.puestas;
	case 1: return puchiTexturas.fallidas;
	case 2: return (double)puchiPedidas.size();
	case 3: return puchiTexturas.bytes / 1048576.0;
	case 4: return puchiTexturas.soltadas;
	case 5: return puchiTexturas.sustituciones;
	case 6: return puchiTexturas.otraVersion;
	}
	return 0;
}
