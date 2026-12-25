//Los datos que el procesador manda al dibujo, por los atajos de la v0.111.0 y por el camino de Play!, con paquetes al
//azar partidos en transferencias al azar: UNPACK de las dos VIF (memoria de la VU y todo el estado de la VIF), todas las
//órdenes de la VIF1 y paquetes del GIF (registros escritos en la GS). Devuelve los que salen distintos
extern bool g_puchiSinVu;
extern void (*g_puchiPrograma)(unsigned int, uint32);
static bool PuchiIguales(const void* a, const void* b, size_t tam) { return !memcmp(a, b, tam); }
extern "C" EMSCRIPTEN_KEEPALIVE uint32 b_paquetes(uint32 semilla, uint32 veces)
{
	auto& ee = maquina->m_ee;
	uint32 r = semilla * 2654435761u + 1, mal = 0;
	auto azar = [&](uint32 n) { r ^= r << 13; r ^= r >> 17; r ^= r << 5; return n ? r % n : r; };
	const uint32 BASE = 0x100000;
	auto w = reinterpret_cast<uint32*>(ee->m_ram + BASE);
	struct Trozo { uint32 qwc; bool tag; };
	std::vector<Trozo> trozos;
	auto parte = [&](uint32 qwc, bool conTag) {
		trozos.clear();
		while(qwc)
		{
			const uint32 n = azar(3) ? qwc : std::min(qwc, 1 + azar(6));
			trozos.push_back({n, conTag && !azar(4)});
			qwc -= n;
		}
	};

	//---- UNPACK ----
	for(uint32 v = 0; v < veces; v++)
	{
		auto& vpu = (azar(4) ? *ee->m_vpu1 : *ee->m_vpu0);
		CVif& vif = vpu.GetVif();
		vif.Reset();
		vif.m_stream.Reset();
		uint32 n = 0;
		uint32 cl = 1, wl = 1;
		auto pon = [&](uint32 x) { w[n++] = x; };
		for(uint32 c = 1 + azar(6); c--;)
		{
			if(azar(2))
			{
				wl = azar(3) ? 1 + azar(4) : azar(12);
				cl = azar(3) ? wl + azar(4) : 1 + azar(8);
				pon(0x01000000 | (wl << 8) | cl);
			}
			if(!azar(3)) { pon(0x20000000); pon(azar(3) ? azar(0) & azar(0) : azar(0)); }
			if(!azar(3)) pon(0x05000000 | azar(3));
			if(!azar(3)) { pon(0x30000000); for(int i = 0; i < 4; i++) pon(azar(0)); }
			if(!azar(3)) { pon(0x31000000); for(int i = 0; i < 4; i++) pon(azar(0)); }
			while(!azar(3)) pon(0);
			static const uint32 tipos[] = {0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14, 15};
			const uint32 t = tipos[azar(13)], num = azar(5) ? 1 + azar(40) : azar(256), m = azar(2);
			pon(((0x60 | (m << 4) | t) << 24) | (num << 16) | (azar(2) << 14) | azar(0x400));
			const uint32 bytes = t == 15 ? 2 : ((t >> 2) + 1) * (4 >> (t & 3));
			uint32 lee = 0;
			const uint32 W = wl ? wl : 0xFFFFFFFF, C = wl ? cl : 0;
			for(uint32 i = 0, k = num ? num : 256; k--;) { if(C >= W || i < C) lee++; if(++i >= W) i = 0; }
			for(uint32 k = (lee * bytes + 3) / 4; k--;) pon(azar(0));
			if(n > 4000) break;
		}
		while(n & 3) pon(0);
		//Con un tag, los 8 primeros bytes de esa transferencia no son datos: el resto se corre
		parte(n / 4, false);
		if(!azar(4) && trozos[0].qwc)
		{
			memmove(w + 2, w, n * 4);
			w[0] = w[1] = 0x12345678;
			n += 2;
			while(n & 3) pon(0);
			parte(n / 4, false);
			trozos[0].tag = true;
		}
		const size_t tam = vpu.m_number ? sizeof(CVif1) : sizeof(CVif);
		std::vector<uint8> objeto(tam), suyo(tam), mem(vpu.GetVuMemorySize()), suya(mem.size());
		for(auto& b : mem) b = static_cast<uint8>(azar(0) >> 5);
		memcpy(objeto.data(), static_cast<void*>(&vif), tam);
		for(int pase = 0; pase < 3; pase++)
		{
			if(pase == 2 && !PuchiIguales(suyo.data(), &vif, tam)) break;
			g_puchiVif = pase != 0;
			g_puchiVifSeguida = pase == 2;
			memcpy(static_cast<void*>(&vif), objeto.data(), tam);
			memcpy(vpu.GetVuMemory(), mem.data(), mem.size());
			uint32 dir = BASE;
			for(auto& t : trozos)
			{
				uint32 hecho = 0;
				for(int k = 0; k < 4 && hecho < t.qwc; k++) hecho += vif.ReceiveDMA(dir + hecho * 16, t.qwc - hecho, 1, t.tag && !hecho);
				dir += t.qwc * 16;
			}
			if(!pase)
			{
				memcpy(suyo.data(), static_cast<void*>(&vif), tam);
				memcpy(suya.data(), vpu.GetVuMemory(), mem.size());
			}
		}
		if(!PuchiIguales(suyo.data(), &vif, tam) || memcmp(suya.data(), vpu.GetVuMemory(), mem.size()))
		{
			uint32 q = 0;
			while(q < tam && suyo[q] == reinterpret_cast<uint8*>(&vif)[q]) q++;
			if(mal++ < 5) printf("UNPACK distinto en la vuelta %u: estado desde %u de %u, %zu trozos, último %08x\n", v, q, static_cast<uint32>(tam), trozos.size(), uint32(vif.m_CODE.nCMD));
		}
	}
	g_puchiVif = g_puchiVifSeguida = true;
	auto* gs = ee->m_gs;
	auto& gif = ee->m_gif;

	//---- Todas las órdenes de la VIF1 (v0.138.0), con la VU parada, que solo apunta qué programa le piden, con qué memoria,
	//TOP e ITOP, y a veces se queda ocupada ----
	static std::vector<uint64> s_apuntes;
	static uint32 s_ocupa = 0;
	static CVpu* s_vpu = nullptr;
	s_vpu = ee->m_vpu1.get();
	g_puchiSinVu = true;
	g_puchiPrograma = [](unsigned int, uint32 dir) {
		uint64 h = 0xCBF29CE484222325ull;
		auto m = reinterpret_cast<const uint64*>(s_vpu->GetVuMemory());
		for(uint32 i = 0; i < s_vpu->GetVuMemorySize() / 8; i++) h = (h ^ m[i]) * 0x100000001B3ull, h ^= h >> 31;
		s_apuntes.push_back(h);
		s_apuntes.push_back((static_cast<uint64>(dir) << 32) | (s_vpu->GetVif().GetTOP() << 16) | s_vpu->GetVif().GetITOP());
		s_ocupa = s_ocupa * 1664525 + 1013904223;
		if((s_ocupa >> 28) == 0) s_vpu->m_vuState = CVpu::VU_STATE_RUNNING;
	};
	for(uint32 v = 0; v < veces; v++)
	{
		auto& vpu = *ee->m_vpu1;
		auto& vif = static_cast<CVif1&>(vpu.GetVif());
		vif.Reset();
		vif.m_stream.Reset();
		uint32 n = 0, cl = 1, wl = 1;
		auto pon = [&](uint32 x) { w[n++] = x; };
		for(uint32 c = 4 + azar(30); c-- && (n < 6000);)
		{
			const uint32 cual = azar(20), inter = azar(40) ? 0 : 0x80000000;
			if(cual < 8)
			{
				static const uint32 tipos[] = {0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14, 15};
				const uint32 t = tipos[azar(13)], num = azar(5) ? 1 + azar(20) : azar(256), m = azar(2);
				pon(((0x60 | (m << 4) | t) << 24) | (num << 16) | (azar(4) << 14) | (azar(3) ? azar(0x300) : azar(0x400)) | inter);
				const uint32 bytes = t == 15 ? 2 : ((t >> 2) + 1) * (4 >> (t & 3));
				uint32 lee = 0;
				const uint32 W = wl ? wl : 0xFFFFFFFF, C = wl ? cl : 0;
				for(uint32 i = 0, k = num ? num : 256; k--;) { if(C >= W || i < C) lee++; if(++i >= W) i = 0; }
				for(uint32 k = (lee * bytes + 3) / 4; k--;) pon(azar(0));
			}
			else if(cual == 8) { wl = azar(4) ? 1 + azar(4) : azar(6); cl = azar(2) ? wl : 1 + azar(6); if(azar(2)) wl = 1; pon(0x01000000 | (wl << 8) | cl | inter); }
			else if(cual == 9) { pon(0x20000000 | inter); const uint32 m = azar(3) ? azar(0) & azar(0) : azar(0); pon(azar(2) ? (m & 0xFF) * 0x01010101 : m); }
			else if(cual == 10) { pon((azar(2) ? 0x30000000 : 0x31000000) | inter); for(int i = 0; i < 4; i++) pon(azar(0)); }
			else if(cual == 11) pon(0x05000000 | azar(4) | inter);
			else if(cual == 12) pon((azar(2) ? 0x02000000 : 0x03000000) | azar(0x400) | inter);
			else if(cual == 13) pon(0x04000000 | azar(0x400) | inter);
			else if(cual == 14) pon((azar(2) ? 0x07000000 : 0x06000000) | azar(0x10000) | inter);
			else if(cual == 15) { static const uint32 f[] = {0x10, 0x11, 0x13}; pon((f[azar(3)] << 24) | inter); }
			else if(cual <= 17) { static const uint32 f[] = {0x14, 0x14, 0x15, 0x17}; pon((f[azar(4)] << 24) | azar(0x100) | inter); }
			else if(cual == 18)
			{
				//DIRECT con paquetes enteros de A+D, vértices y REGLIST; casi siempre en su sitio
				if(azar(4)) while((n & 3) != 3) pon(0);
				const uint32 donde = n;
				pon(0);
				uint32 qw = 0;
				for(uint32 k = 1 + azar(3); k--;)
				{
					const uint32 loops = azar(8), clase = azar(4);
					const uint32 nreg = clase == 0 ? 3 : 1 + azar(4), modo = clase == 1 ? 1 : 0;
					pon(loops | (!k << 15)); pon((azar(2) << 14) | (azar(2048) << 15) | (modo << 26) | (nreg << 28)); pon(clase == 0 ? (azar(2) ? 0x412 : 0x512) : clase == 1 ? azar(0) : 0xEEEE); pon(azar(0));
					const uint32 q = modo ? (loops * nreg + 1) / 2 : loops * nreg;
					for(uint32 i = 0; i < q; i++) { pon(azar(0)); pon(azar(0)); const uint32 reg = azar(0x4B); pon(modo ? azar(0) : ((reg == 0x20 || reg == 0x21) ? 0x18 : reg)); pon(azar(0)); }
					qw += 1 + q;
				}
				w[donde] = ((azar(2) ? 0x50 : 0x51) << 24) | qw | inter;
			}
			else pon(inter);
		}
		while(n & 3) pon(0);
		parte(n / 4, false);
		if(!azar(3))
		{
			memmove(w + 2, w, n * 4);
			n += 2;
			while(n & 3) pon(0);
			parte(n / 4, false);
			trozos[0].tag = true;
		}
		std::vector<uint8> objeto(sizeof(CVif1)), suyo(sizeof(CVif1)), mem(vpu.GetVuMemorySize()), suya(mem.size()), gifAntes(sizeof(CGIF)), gifSuyo(sizeof(CGIF));
		for(auto& b : mem) b = static_cast<uint8>(azar(0) >> 5);
		memcpy(objeto.data(), static_cast<void*>(&vif), sizeof(CVif1));
		memcpy(gifAntes.data(), static_cast<void*>(&gif), sizeof(CGIF));
		std::vector<uint64> apuntesSuyos;
		std::vector<std::pair<uint8, uint64>> escritos;
		const uint32 ocupa = azar(0);
		bool distinto = false, bien = false;
		for(int pase = 0; pase < 2; pase++)
		{
			g_puchiVif = g_puchiVifSeguida = g_puchiGif = g_puchiGifEntero = pase != 0;
			memcpy(static_cast<void*>(&vif), objeto.data(), sizeof(CVif1));
			memcpy(static_cast<void*>(&gif), gifAntes.data(), sizeof(CGIF));
			memcpy(vpu.GetVuMemory(), mem.data(), mem.size());
			vpu.m_vuState = CVpu::VU_STATE_READY;
			gs->FlushWriteBuffer();
			s_apuntes.clear();
			s_ocupa = ocupa;
			uint32 dir = BASE;
			for(auto& t : trozos)
			{
				uint32 hecho = 0;
				for(int k = 0; k < 60 && hecho < t.qwc; k++)
				{
					hecho += vif.ReceiveDMA(dir + hecho * 16, t.qwc - hecho, 1, t.tag && !hecho);
					s_apuntes.push_back(hecho);
					//Como si el programa acabase y el juego atendiera la interrupción
					if(k & 1) vpu.m_vuState = CVpu::VU_STATE_READY;
					else vif.m_STAT.nVIS = 0;
				}
				dir += t.qwc * 16;
			}
			std::vector<std::pair<uint8, uint64>> e(gs->m_currentWriteBuffer, gs->m_currentWriteBuffer + gs->m_writeBufferSize);
			//Lo que ya se ha leído entero no cuenta
			if(vif.m_stream.m_bufferPosition == 0x10) memset(&vif.m_stream.m_buffer, 0, 0x10);
			if(!pase)
			{
				memcpy(suyo.data(), static_cast<void*>(&vif), sizeof(CVif1));
				memcpy(gifSuyo.data(), static_cast<void*>(&gif), sizeof(CGIF));
				memcpy(suya.data(), vpu.GetVuMemory(), mem.size());
				apuntesSuyos = s_apuntes;
				escritos = e;
			}
			else distinto = !(bien = (escritos == e)) || (apuntesSuyos != s_apuntes) || !PuchiIguales(gifSuyo.data(), &gif, sizeof(CGIF)) || !PuchiIguales(suyo.data(), &vif, sizeof(CVif1)) || memcmp(suya.data(), vpu.GetVuMemory(), mem.size());
		}
		if(distinto && (mal++ < 5))
		{
			uint32 q = 0;
			while(q < sizeof(CVif1) && suyo[q] == reinterpret_cast<uint8*>(&vif)[q]) q++;
			printf("VIF1 distinta en la vuelta %u: %d apuntes, %d escritos, estado desde %u de %zu, %zu trozos, orden %02x\n", v, apuntesSuyos == s_apuntes, bien, q, sizeof(CVif1), trozos.size(), uint32(vif.m_CODE.nCMD));
		}
		memcpy(static_cast<void*>(&gif), gifAntes.data(), sizeof(CGIF));
		gs->FlushWriteBuffer();
	}
	ee->m_vpu1->m_vuState = CVpu::VU_STATE_READY;
	ee->m_vpu1->GetVif().Reset();
	g_puchiSinVu = false;
	g_puchiPrograma = nullptr;

	//---- GIF ----
	for(uint32 v = 0; v < veces; v++)
	{
		uint32 n = 0;
		auto pon = [&](uint32 a, uint32 b, uint32 c, uint32 d) { w[n++] = a; w[n++] = b; w[n++] = c; w[n++] = d; };
		for(uint32 c = 1 + azar(5); c--;)
		{
			const uint32 loops = azar(30), nreg = azar(3) ? 3 : azar(16), modo = azar(5) ? 0 : 1 + azar(2), regs = nreg ? nreg : 16;
			uint32 l0 = azar(0), l1 = azar(0);
			if(nreg == 3 && azar(3)) l0 = azar(2) ? 0x412 : 0x512;
			//Los registros 0xB y 0xC no existen en un paquete PACKED
			auto limpia = [](uint32 l) { for(int i = 0; i < 32; i += 4) if(((l >> i) & 15) == 11 || ((l >> i) & 15) == 12) l ^= 8u << i; return l; };
			l0 = limpia(l0); l1 = limpia(l1);
			pon(loops | (!c << 15), (azar(2) << 14) | (azar(2048) << 15) | (modo << 26) | (nreg << 28), l0, l1);
			const uint32 q = modo == 2 ? loops : modo ? (loops * regs + 1) / 2 : loops * regs;
			for(uint32 k = 0; k < q; k++)
			{
				//Para A+D: un registro de los que no mueven memoria, y alguna vez los que avisan
				const uint32 reg = azar(6) ? azar(0x4B) : 0x60 + azar(3);
				pon(azar(0), azar(0), modo ? azar(0) : ((reg == 0x20 || reg == 0x21) ? 0x18 : reg) | (azar(0) << 8), azar(0));
			}
		}
		parte(n / 4, false);
		std::vector<uint8> objeto(sizeof(CGIF)), suyo(sizeof(CGIF));
		memcpy(objeto.data(), static_cast<void*>(&gif), sizeof(CGIF));
		std::vector<uint64> antes(gs->m_nReg, gs->m_nReg + CGSHandler::REGISTER_MAX), suyos;
		std::vector<std::pair<uint8, uint64>> escritos;
		gs->FlushWriteBuffer();
		const uint64 csr = gs->m_nCSR, sig = gs->m_nSIGLBLID;
		uint64 csrSuyo = 0, sigSuyo = 0;
		for(int pase = 0; pase < 3; pase++)
		{
			g_puchiGif = pase != 0;
			g_puchiGifEntero = pase == 2;
			memcpy(static_cast<void*>(&gif), objeto.data(), sizeof(CGIF));
			std::copy(antes.begin(), antes.end(), gs->m_nReg);
			gs->m_nCSR = csr;
			gs->m_nSIGLBLID = sig;
			gs->FlushWriteBuffer();
			uint32 dir = BASE;
			CGsPacketMetadata meta(1);
			for(auto& t : trozos)
			{
				uint32 fin = dir + t.qwc * 16;
				for(int k = 0; k < 40 && dir < fin; k++)
				{
					dir += gif.ProcessSinglePacket(ee->m_ram, PS2::EE_RAM_SIZE, dir, fin, meta);
					gs->m_nCSR &= ~static_cast<uint64>(CGSHandler::CSR_SIGNAL_EVENT); //como si el juego lo atendiera
				}
				dir = fin;
			}
			std::vector<std::pair<uint8, uint64>> e(gs->m_currentWriteBuffer, gs->m_currentWriteBuffer + gs->m_writeBufferSize);
			gs->SubmitWriteBuffer();
			if(!pase)
			{
				escritos = e;
				memcpy(suyo.data(), static_cast<void*>(&gif), sizeof(CGIF));
				suyos.assign(gs->m_nReg, gs->m_nReg + CGSHandler::REGISTER_MAX);
				csrSuyo = gs->m_nCSR;
				sigSuyo = gs->m_nSIGLBLID;
			}
			else if(e != escritos || memcmp(suyo.data(), static_cast<void*>(&gif), sizeof(CGIF)) || !std::equal(suyos.begin(), suyos.end(), gs->m_nReg) || csrSuyo != gs->m_nCSR || sigSuyo != gs->m_nSIGLBLID)
			{
				if(mal++ < 10) printf("GIF distinto en la vuelta %u: %zu registros y %zu\n", v, escritos.size(), e.size());
			}
		}
		memcpy(static_cast<void*>(&gif), objeto.data(), sizeof(CGIF));
		gs->FlushWriteBuffer();
	}
	g_puchiGif = g_puchiGifEntero = true;
	return mal;
}
