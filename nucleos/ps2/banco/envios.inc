//Lo que un juego de verdad manda por DMA al dibujo (VIF0, VIF1, GIF y XGKICK), grabado campo a campo y repetido solo, sin
//el procesador, sin la VU y sin la GS: para contar qué manda, medir lo que cuesta ese camino y comprobar que con otro
//núcleo deja lo mismo (v0.138.0). Lo que se graba es del juego del usuario: nunca va al repositorio
struct Envio
{
	uint32 canal, dir, qwc, tag, hecho, donde, estado; //estado: el STAT de la VIF, que el juego cambia entre medias
};
enum { ENVIO_VIF0, ENVIO_VIF1, ENVIO_GIF, ENVIO_PATADA, ENVIO_CAMPO };
static std::vector<Envio> s_envios;
static std::vector<uint8> s_envioDatos, s_envioInicio;
extern bool g_puchiSinVu;

static uint32 GuardaEnvio(uint32 canal, uint32 dir, uint32 qwc, bool tag, const uint8* datos)
{
	const uint32 donde = static_cast<uint32>(s_envioDatos.size());
	s_envioDatos.insert(s_envioDatos.end(), datos, datos + qwc * 16);
	s_envios.push_back({canal, dir, qwc, tag, 0, donde, 0});
	return static_cast<uint32>(s_envios.size() - 1);
}

static void EnvioPatada(uint32 dir, const uint8* mem)
{
	std::vector<uint8> copia(mem, mem + PS2::VUMEM1SIZE);
	auto& gif = maquina->m_ee->m_gif;
	const uint32 antes = gif.m_puchiRecibido;
	g_puchiPatada = nullptr;
	maquina->m_ee->m_vpu1->ProcessXgKick(dir);
	g_puchiPatada = &EnvioPatada;
	const uint32 bytes = gif.m_puchiRecibido - antes;
	std::vector<uint8> p(bytes);
	for(uint32 i = 0; i < bytes; i++) p[i] = copia[((dir & 0x3FF) * 16 + i) & (PS2::VUMEM1SIZE - 1)];
	s_envios[GuardaEnvio(ENVIO_PATADA, dir, bytes / 16, false, p.data())].hecho = bytes / 16;
}

//Campo a campo, para que valga con cualquier núcleo: todo lo que guardan las dos VIF y el GIF, y las memorias de las VU
template <typename F>
static void EnvioEstado(F&& cada, bool memorias)
{
	auto ee = maquina->m_ee.get();
	CVpu* vpu[2] = {ee->m_vpu0.get(), ee->m_vpu1.get()};
	auto uno = [&](auto& x) { cada(static_cast<void*>(&x), sizeof(x)); };
	for(int i = 0; i < 2; i++)
	{
		auto& v = vpu[i]->GetVif();
		uno(v.m_STAT); uno(v.m_CYCLE); uno(v.m_CODE); uno(v.m_NUM); uno(v.m_MODE); uno(v.m_R); uno(v.m_C); uno(v.m_MASK); uno(v.m_MARK);
		uno(v.m_ITOP); uno(v.m_ITOPS); uno(v.m_readTick); uno(v.m_writeTick); uno(v.m_pendingMicroProgram); uno(v.m_interruptDelayTicks);
		uno(v.m_stream.m_buffer); uno(v.m_stream.m_bufferPosition);
		if(memorias) cada(vpu[i]->GetVuMemory(), vpu[i]->GetVuMemorySize());
	}
	auto& w = static_cast<CVif1&>(vpu[1]->GetVif());
	uno(w.m_BASE); uno(w.m_TOP); uno(w.m_TOPS); uno(w.m_OFST); uno(w.m_directQwordBuffer); uno(w.m_directQwordBufferIndex);
	auto& g = ee->m_gif;
	uno(g.m_path3Masked); uno(g.m_activePath); uno(g.m_loops); uno(g.m_cmd); uno(g.m_regs); uno(g.m_regsTemp); uno(g.m_regList); uno(g.m_eop);
	uno(g.m_qtemp); uno(g.m_signalState); uno(g.m_maskedPath3XferState); uno(g.m_fifoBuffer); uno(g.m_fifoIndex);
}

extern "C" {
//1, empieza a grabar; 0, acaba
EMSCRIPTEN_KEEPALIVE void b_graba_envios(int si)
{
	auto ee = maquina->m_ee.get();
	auto pon = [&](uint32 canal, std::function<uint32(uint32, uint32, uint32, bool)> suya) {
		if(!si) return ee->m_dmac.SetChannelTransferFunction(canal, suya);
		ee->m_dmac.SetChannelTransferFunction(canal, [=](uint32 dir, uint32 qwc, uint32 sentido, bool tag) {
			const uint8* m = (dir & 0x80000000) ? ee->m_spr + (dir & (PS2::EE_SPR_SIZE - 1)) : ee->m_ram + (dir & (PS2::EE_RAM_SIZE - 1));
			const uint32 i = (sentido == 1) ? GuardaEnvio(canal, dir, qwc, tag, m) : ~0U;
			if(i != ~0U && canal < 2) s_envios[i].estado = (canal ? ee->m_vpu1 : ee->m_vpu0)->GetVif().m_STAT;
			const size_t hasta = s_envioDatos.size();
			const uint32 n = suya(dir, qwc, sentido, tag);
			if(i != ~0U)
			{
				//Lo que no ha cogido vuelve a llegar en el siguiente
				s_envios[i].hecho = n;
				if(s_envioDatos.size() == hasta) s_envioDatos.resize(s_envios[i].donde + n * 16);
			}
			return n;
		});
	};
	using namespace std::placeholders;
	pon(0, std::bind(&CVif::ReceiveDMA, &ee->m_vpu0->GetVif(), _1, _2, _3, _4));
	pon(1, std::bind(&CVif::ReceiveDMA, &ee->m_vpu1->GetVif(), _1, _2, _3, _4));
	pon(2, std::bind(&CGIF::ReceiveDMA, &ee->m_gif, _1, _2, _3, _4));
	if(si)
	{
		s_envios.clear();
		s_envioDatos.clear();
		s_envioInicio.clear();
		EnvioEstado([](void* p, size_t n) { s_envioInicio.insert(s_envioInicio.end(), static_cast<uint8*>(p), static_cast<uint8*>(p) + n); }, true);
	}
	g_puchiPatada = si ? &EnvioPatada : nullptr;
}
EMSCRIPTEN_KEEPALIVE void b_envio_campo() { s_envios.push_back({ENVIO_CAMPO, 0, 0, 0, 0, 0, 0}); }
//Sitio para lo grabado (0, envíos; 1, datos; 2, cómo estaba todo al empezar): cuántos bytes tiene o, con `pon`, los que va a tener
EMSCRIPTEN_KEEPALIVE uint32 b_envios_tam(int k, int pon)
{
	if(pon >= 0)
	{
		if(k == 0) s_envios.resize(pon / sizeof(Envio));
		else (k == 1 ? s_envioDatos : s_envioInicio).resize(pon);
	}
	return k == 0 ? s_envios.size() * sizeof(Envio) : (k == 1 ? s_envioDatos : s_envioInicio).size();
}
EMSCRIPTEN_KEEPALIVE uint32 b_envios(int k)
{
	return k == 0 ? reinterpret_cast<uintptr_t>(s_envios.data()) : reinterpret_cast<uintptr_t>((k == 1 ? s_envioDatos : s_envioInicio).data());
}
//Repite lo grabado: `cuales`, un bit por canal (1, VIF0; 2, VIF1; 4, GIF; 8, XGKICK). Devuelve cuántos han ido distintos o,
//con `suma`, una suma de lo que queda en las VIF, el GIF y las memorias de las VU cada `suma` envíos y de lo escrito en la GS
EMSCRIPTEN_KEEPALIVE uint32 b_repite_envios(int cuales, int veces, int suma)
{
	auto ee = maquina->m_ee.get();
	auto gs = ee->m_gs;
	uint32 mal = 0, n = 0;
	uint64 h = 0xCBF29CE484222325ull;
	auto suelta = [&](const void* p, size_t tam) {
		auto q = static_cast<const uint8*>(p);
		for(; tam >= 8; tam -= 8, q += 8) h = (h ^ *reinterpret_cast<const uint64*>(q)) * 0x100000001B3ull, h ^= h >> 29;
		while(tam--) h = (h ^ *q++) * 0x100000001B3ull;
	};
	g_puchiSinVu = true;
	s_gsMuda = true;
	CVif* vif[2] = {&ee->m_vpu0->GetVif(), &ee->m_vpu1->GetVif()};
	uint8* ram = ee->m_ram;
	for(auto v : vif) v->m_ram = v->m_stream.m_ram = v->m_stream.m_spr = s_envioDatos.data();
	ee->m_gif.m_ram = ee->m_gif.m_spr = s_envioDatos.data();
	CGsPacketMetadata meta(1);
	while(veces-- > 0)
	{
		const uint8* ini = s_envioInicio.data();
		EnvioEstado([&](void* p, size_t tam) { memcpy(p, ini, tam); ini += tam; }, true);
		gs->FlushWriteBuffer();
		for(auto& e : s_envios)
		{
			if(e.canal == ENVIO_CAMPO)
			{
				if(suma) for(uint32 i = 0; i < gs->m_writeBufferSize; i++) { auto& w = gs->m_currentWriteBuffer[i]; uint64 par[2] = {w.first, w.second}; suelta(par, 16); }
				gs->FlushWriteBuffer();
			}
			else if(!((cuales >> e.canal) & 1)) continue;
			else if(e.canal < 2)
			{
				vif[e.canal]->m_STAT <<= e.estado;
				mal += vif[e.canal]->ReceiveDMA(e.donde, e.qwc, 1, e.tag) != e.hecho;
			}
			else if(e.canal == ENVIO_GIF) mal += ee->m_gif.ReceiveDMA(e.donde, e.qwc, 1, e.tag) != e.hecho;
			else mal += ee->m_gif.ProcessSinglePacket(s_envioDatos.data(), 0x7FFFFFF0, e.donde, e.donde + e.qwc * 16, meta) != e.qwc * 16;
			gs->m_nCSR &= ~static_cast<uint64>(CGSHandler::CSR_SIGNAL_EVENT);
			//Lo ya leído del búfer da igual
			if(suma) for(auto v : vif) if(v->m_stream.m_bufferPosition == 16) v->m_stream.m_buffer = {};
			if(suma && (++n % suma) == 0) EnvioEstado([&](void* p, size_t tam) { suelta(p, tam); }, true);
			else if(suma) EnvioEstado([&](void* p, size_t tam) { suelta(p, tam); }, false);
		}
	}
	for(auto v : vif) v->m_ram = v->m_stream.m_ram = ram, v->m_stream.m_spr = ee->m_spr;
	ee->m_gif.m_ram = ram;
	ee->m_gif.m_spr = ee->m_spr;
	gs->FlushWriteBuffer();
	g_puchiSinVu = false;
	s_gsMuda = false;
	return suma ? static_cast<uint32>(h ^ (h >> 32)) : mal;
}
}
