//Los datos que el procesador manda al dibujo, por los atajos de la v0.111.0 y por el camino de Play!, con paquetes al
//azar partidos en transferencias al azar: UNPACK de las dos VIF (memoria de la VU y todo el estado de la VIF) y paquetes
//del GIF (registros escritos en la GS). Devuelve los que salen distintos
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
		std::vector<uint8> objeto(sizeof(CVif)), suyo(sizeof(CVif)), mem(vpu.GetVuMemorySize()), suya(mem.size());
		for(auto& b : mem) b = static_cast<uint8>(azar(0) >> 5);
		memcpy(objeto.data(), static_cast<void*>(&vif), sizeof(CVif));
		for(int pase = 0; pase < 2; pase++)
		{
			g_puchiVif = pase != 0;
			memcpy(static_cast<void*>(&vif), objeto.data(), sizeof(CVif));
			memcpy(vpu.GetVuMemory(), mem.data(), mem.size());
			uint32 dir = BASE;
			for(auto& t : trozos)
			{
				uint32 hecho = 0;
				for(int k = 0; k < 4 && hecho < t.qwc; k++) hecho += vif.ReceiveDMA(dir + hecho * 16, t.qwc - hecho, 0, t.tag && !hecho);
				dir += t.qwc * 16;
			}
			if(!pase)
			{
				memcpy(suyo.data(), static_cast<void*>(&vif), sizeof(CVif));
				memcpy(suya.data(), vpu.GetVuMemory(), mem.size());
			}
		}
		if(memcmp(suyo.data(), static_cast<void*>(&vif), sizeof(CVif)) || memcmp(suya.data(), vpu.GetVuMemory(), mem.size()))
		{
			uint32 q = 0;
			while(q < sizeof(CVif) && suyo[q] == reinterpret_cast<uint8*>(&vif)[q]) q++;
			if(mal++ < 5) printf("UNPACK distinto en la vuelta %u: estado desde %u de %u, %zu trozos, último %08x\n", v, q, static_cast<uint32>(sizeof(CVif)), trozos.size(), uint32(vif.m_CODE.nCMD));
		}
	}
	g_puchiVif = true;

	//---- GIF ----
	auto* gs = ee->m_gs;
	auto& gif = ee->m_gif;
	for(uint32 v = 0; v < veces; v++)
	{
		uint32 n = 0;
		auto pon = [&](uint32 a, uint32 b, uint32 c, uint32 d) { w[n++] = a; w[n++] = b; w[n++] = c; w[n++] = d; };
		for(uint32 c = 1 + azar(5); c--;)
		{
			const uint32 loops = azar(30), nreg = azar(3) ? 3 : azar(16), modo = azar(5) ? 0 : 1, regs = nreg ? nreg : 16;
			uint32 l0 = azar(0), l1 = azar(0);
			if(nreg == 3 && azar(3)) l0 = azar(2) ? 0x412 : 0x512;
			//Los registros 0xB y 0xC no existen en un paquete PACKED
			auto limpia = [](uint32 l) { for(int i = 0; i < 32; i += 4) if(((l >> i) & 15) == 11 || ((l >> i) & 15) == 12) l ^= 8u << i; return l; };
			l0 = limpia(l0); l1 = limpia(l1);
			pon(loops | (!c << 15), (azar(2) << 14) | (azar(2048) << 15) | (modo << 26) | (nreg << 28), l0, l1);
			const uint32 q = modo ? (loops * regs + 1) / 2 : loops * regs;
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
		for(int pase = 0; pase < 2; pase++)
		{
			g_puchiGif = pase != 0;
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
	g_puchiGif = true;
	return mal;
}
