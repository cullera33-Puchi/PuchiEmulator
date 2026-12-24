//Las subidas a la memoria de la GS por filas (PuchiTexeles.h), comparadas con las de Play!, píxel a píxel: formatos,
//sitios y tamaños al azar, con los datos en paquetes de 16 bytes. Devuelve las que salen distintas
#include "gs/GsPixelFormats.h"
#include "PuchiTexeles.h"
extern "C" EMSCRIPTEN_KEEPALIVE uint32 b_texeles(uint32 semilla, uint32 veces)
{
	auto* gs = maquina->m_ee->m_gs;
	typedef CGSHandler G;
	typedef CGsPixelFormats F;
	uint32 r = semilla * 2654435761u + 1, mal = 0;
	auto azar = [&](uint32 n) { r ^= r << 13; r ^= r >> 17; r ^= r << 5; return n ? r % n : r; };
	struct Formato { uint32 psm, bits; bool (G::*play)(const void*, uint32); };
	const Formato formatos[] = {
	    {G::PSMCT32, 32, &G::TransferWriteHandlerGeneric<F::STORAGEPSMCT32>}, {G::PSMCT24, 24, &G::TransferWriteHandlerPSMCT24},
	    {G::PSMCT16, 16, &G::TransferWriteHandlerGeneric<F::STORAGEPSMCT16>}, {G::PSMCT16S, 16, &G::TransferWriteHandlerGeneric<F::STORAGEPSMCT16S>},
	    {G::PSMT8, 8, &G::TransferWriteHandlerGeneric<F::STORAGEPSMT8>}, {G::PSMT4, 4, &G::TransferWriteHandlerPSMT4},
	    {G::PSMT8H, 8, &G::TransferWriteHandlerPSMT8H}, {G::PSMT4HL, 4, &G::TransferWriteHandlerPSMT4H<24, 0x0F000000>}, {G::PSMT4HH, 4, &G::TransferWriteHandlerPSMT4H<28, 0xF0000000>},
	    {G::PSMZ32, 32, &G::TransferWriteHandlerGeneric<F::STORAGEPSMZ32>}, {G::PSMZ24, 24, &G::TransferWriteHandlerPuchiZ24},
	    {G::PSMZ16, 16, &G::TransferWriteHandlerGeneric<F::STORAGEPSMZ16>}, {G::PSMZ16S, 16, &G::TransferWriteHandlerGeneric<F::STORAGEPSMZ16S>}};
	std::vector<uint8> antes(G::RAMSIZE), suya(G::RAMSIZE), datos;
	uint64 regs[3] = {gs->m_nReg[GS_REG_BITBLTBUF], gs->m_nReg[GS_REG_TRXPOS], gs->m_nReg[GS_REG_TRXREG]};
	const auto ctx = gs->m_trxCtx;
	for(uint32 i = 0; i < G::RAMSIZE; i += 4) *reinterpret_cast<uint32*>(gs->m_pRAM + i) = azar(0);
	for(uint32 v = 0; v < veces; v++)
	{
		const auto& f = formatos[azar(13)];
		uint32 w = azar(3) ? (azar(2) ? 16u << azar(5) : 1 + azar(300)) : 8 * (1 + azar(40)), h = 1 + azar(azar(2) ? 80 : 12);
		if(f.bits == 4) w = (w + 1) & ~1u;
		const uint32 x = azar(2) ? 0 : azar(2) ? 32 * azar(8) : azar(azar(4) ? 300 : 2048), y = azar(2) ? 0 : azar(azar(4) ? 200 : 2048);
		G::BITBLTBUF b; b <<= uint64(0); b.nDstPtr = azar(4) ? azar(16384) : 16384 - 1 - azar(40); b.nDstWidth = 1 + azar(16); b.nDstPsm = f.psm;
		G::TRXPOS p; p <<= uint64(0); p.nDSAX = x; p.nDSAY = y;
		G::TRXREG t; t <<= uint64(0); t.nRRW = w; t.nRRH = h;
		gs->m_nReg[GS_REG_BITBLTBUF] = b; gs->m_nReg[GS_REG_TRXPOS] = p; gs->m_nReg[GS_REG_TRXREG] = t;
		const uint32 bytes = w * h * f.bits / 8, todos = (bytes + 15) & ~15u;
		datos.resize(todos + 32);
		for(auto& d : datos) d = static_cast<uint8>(azar(0) >> 9);
		if(!azar(4)) //los mismos que ya hay: no tiene que decir que cambia
			for(auto& d : datos) d = 0x55;
		memcpy(antes.data(), gs->m_pRAM, G::RAMSIZE);
		gs->m_trxCtx.nRRX = gs->m_trxCtx.nRRY = 0;
		const bool c1 = (gs->*f.play)(datos.data(), bytes);
		memcpy(suya.data(), gs->m_pRAM, G::RAMSIZE);
		memcpy(gs->m_pRAM, antes.data(), G::RAMSIZE);
		gs->m_trxCtx.nRRX = gs->m_trxCtx.nRRY = 0;
		gs->BeginTransferWrite();
		for(uint32 k = 0; k < todos;)
		{
			const uint32 n = azar(3) ? todos - k : std::min(todos - k, 16 * (1 + azar(40)));
			gs->TransferWrite(datos.data() + k, n);
			k += n;
		}
		const bool c2 = gs->m_trxCtx.nDirty;
		if(c1 != c2 || memcmp(suya.data(), gs->m_pRAM, G::RAMSIZE))
		{
			if(mal++ < 5) printf("distinta: psm %x, %ux%u en %u,%u, puntero %x, ancho %u, cambia %d y %d\n", f.psm, w, h, x, y, uint32(b.nDstPtr), uint32(b.nDstWidth), c1, c2);
		}
	}
	//Las paletas de 32 bits (CSM1), de 16 y de 256 colores, comparadas con la cuenta de Play! color a color
	std::vector<uint16> clut(0x200);
	for(uint32 v = 0; v < veces; v++)
	{
		const bool ocho = azar(2);
		G::TEX0 t; t <<= uint64(0); t.nCBP = azar(4) ? azar(16384) : 16384 - 1 - azar(3); t.nCSA = ocho ? 0 : azar(16); t.nCPSM = azar(2) ? G::PSMCT32 : G::PSMCT24;
		for(uint32 i = 0; i < 0x200; i++) gs->m_pCLUT[i] = azar(3) ? azar(0) >> 9 : gs->m_pCLUT[i];
		for(int otra = 0; otra < 2; otra++)
		{
			memcpy(clut.data(), gs->m_pCLUT, 0x400);
			F::CPixelIndexorPSMCT32 mira(gs->m_pRAM, t.GetCLUTPtr(), 1);
			for(uint32 j = 0; j < (ocho ? 16 : 2); j++)
				for(uint32 i = 0; i < (ocho ? 16 : 8); i++)
				{
					const uint32 color = mira.GetPixel(i, j), n = i + j * (ocho ? 16 : 8);
					const uint32 k = ocho ? (n & ~0x18) | ((n & 8) << 1) | ((n & 0x10) >> 1) : t.nCSA * 16 + n;
					clut[k] = color & 0xFFFF;
					clut[k + 0x100] = color >> 16;
				}
			ocho ? gs->ReadCLUT8(t) : gs->ReadCLUT4(t);
			if(memcmp(clut.data(), gs->m_pCLUT, 0x400) && mal++ < 5) printf("paleta distinta: %u colores, puntero %x, CSA %u\n", ocho ? 256 : 16, uint32(t.nCBP), uint32(t.nCSA));
		}
	}
	//Lo que tarda cada una, en ms por MB
	for(auto& f : formatos)
	{
		G::BITBLTBUF b; b <<= uint64(0); b.nDstWidth = 4; b.nDstPsm = f.psm;
		G::TRXREG t; t <<= uint64(0); t.nRRW = 256; t.nRRH = 256;
		gs->m_nReg[GS_REG_BITBLTBUF] = b; gs->m_nReg[GS_REG_TRXPOS] = 0; gs->m_nReg[GS_REG_TRXREG] = t;
		const uint32 bytes = 256 * 256 * f.bits / 8;
		datos.assign(bytes + 32, 0x5A);
		double ms[2];
		for(int k = 0; k < 2; k++)
		{
			const double t0 = emscripten_get_now();
			for(int i = 0; i < 40; i++)
			{
				gs->m_trxCtx.nRRX = gs->m_trxCtx.nRRY = 0;
				gs->BeginTransferWrite();
				if(k) gs->TransferWrite(datos.data(), bytes); else (gs->*f.play)(datos.data(), bytes);
			}
			ms[k] = (emscripten_get_now() - t0) / 40 * 1048576 / bytes;
		}
		printf("psm %02x: Play! %.2f ms por MB, por filas %.2f\n", f.psm, ms[0], ms[1]);
	}
	gs->m_nReg[GS_REG_BITBLTBUF] = regs[0]; gs->m_nReg[GS_REG_TRXPOS] = regs[1]; gs->m_nReg[GS_REG_TRXREG] = regs[2];
	gs->m_trxCtx = ctx;
	return mal;
}
