//Los paquetes enteros que llegan al GIF, etiqueta a etiqueta y directos al búfer de la GS, con todo en variables: PACKED y
//REGLIST (v0.138.0). Deja lo mismo que el bucle de ProcessSinglePacket, que sigue con lo que aquí no se hace: lo que llega
//partido, las imágenes, los registros que avisan al procesador y el búfer casi lleno. Lo incluye GIF.cpp
bool g_puchiGifEntero = true;

//Textura, color y vértice, lo que manda casi todo lo que se dibuja en 3D: cada pareja, barajando los bytes de una vez
//(v0.136.0). Devuelve la Q del último. Aparte y con las tablas leídas de la memoria: dentro del bucle de los paquetes, al
//compilador de Safari le faltaban registros y rehacía cada tabla en cada vértice (129 instrucciones por vértice; así, 27)
__attribute__((noinline)) uint32 CGIF::PuchiVertices(const uint8* p, uint64* escribe, uint32 vueltas, bool niebla)
{
	static_assert(((GS_REG_XYZF2 | 8) == GS_REG_XYZF3) && ((GS_REG_XYZ2 | 8) == GS_REG_XYZ3));
	alignas(16) static const volatile uint8 tablas[7][16] = {
	    {GS_REG_ST},
	    {GS_REG_RGBAQ},
	    {99, 99, 99, 99, 99, 99, 99, 99, 0, 1, 2, 3, 4, 5, 6, 7},          //S y T
	    {99, 99, 99, 99, 99, 99, 99, 99, 0, 4, 8, 12, 99, 99, 99, 99},     //El color
	    {99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 8, 9, 10, 11},    //La Q, que va con el color
	    {99, 99, 99, 99, 99, 99, 99, 99, 0, 1, 4, 5, 8, 9, 10, 11},        //X, Y y Z; con niebla, sin la Z
	    {99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 8, 9, 10, 12}};   //Z y niebla, cuatro bits a la derecha
	auto tabla = [](int i) { return *reinterpret_cast<const volatile v128_t*>(tablas[i]); };
	const v128_t esSt = tabla(0), esColor = tabla(1), st = tabla(2), color = tabla(3), laQ = tabla(4), xyz = tabla(5);
	const uint32 regXyz = niebla ? GS_REG_XYZF2 : GS_REG_XYZ2;
	auto d = reinterpret_cast<uint8*>(escribe);
	const auto fin = p + vueltas * 0x30;
	auto tira = [&](auto&& alto) {
		for(; p != fin; p += 0x30, d += 0x30)
		{
			const v128_t s = wasm_v128_load(p);
			wasm_v128_store(d, wasm_v128_or(wasm_i8x16_swizzle(s, st), esSt));
			wasm_v128_store(d + 0x10, wasm_v128_or(wasm_v128_or(wasm_i8x16_swizzle(wasm_v128_load(p + 0x10), color), esColor), wasm_i8x16_swizzle(s, laQ)));
			wasm_v128_store(d + 0x20, alto(wasm_v128_load(p + 0x20)));
			*reinterpret_cast<uint32*>(d + 0x20) = regXyz | ((*reinterpret_cast<const uint32*>(p + 0x2C) >> 12) & 8);
		}
	};
	if(niebla)
	{
		const v128_t xy = wasm_i64x2_replace_lane(xyz, 1, wasm_i64x2_extract_lane(xyz, 1) | 0xFFFFFFFF00000000ull), zf = tabla(6);
		tira([&](v128_t z) { return wasm_v128_or(wasm_i8x16_swizzle(z, xy), wasm_i8x16_swizzle(wasm_u32x4_shr(z, 4), zf)); });
	}
	else tira([&](v128_t z) { return wasm_i8x16_swizzle(z, xyz); });
	return reinterpret_cast<const uint32*>(p)[-10];
}

//De `address` a donde se queda: delante de una etiqueta o, con `acaba`, detrás del último dato del paquete
__attribute__((noinline)) uint32 CGIF::PuchiPaquete(const uint8* memory, uint32 address, uint32 end, uint32 path, bool& acaba)
{
	uint32 cabe = m_gs->PuchiSitio();
	auto d = reinterpret_cast<uint64*>(m_gs->PuchiHueco(0));
	//Lo de la última etiqueta hecha
	uint32 q = QTEMP_INIT, alto = 0;
	uint64 lista = 0;
	bool alguna = false;
	auto uno = [&](uint32 reg, uint64 dato) {
		d[0] = reg;
		d[1] = dato;
		d += 2;
	};
	while(address < end)
	{
		const auto cabeza = reinterpret_cast<const uint32*>(memory + address);
		const uint64 regs = *reinterpret_cast<const uint64*>(memory + address + 8);
		const uint32 loops = cabeza[0] & 0x7FFF, cmd = (cabeza[1] >> 26) & 3;
		const uint32 nreg = ((((cabeza[1] >> 28) - 1) & 0x0F) + 1), datos = loops * nreg;
		if((cmd > 1) || (datos >= cabe)) break;
		const uint32 bytes = (cmd == 0) ? datos * 0x10 : ((datos + 1) & ~1) * 8;
		if(bytes > (end - address - 0x10)) break;
		auto p = memory + address + 0x10;
		const auto fin = p + bytes;
		const auto antes = d;
		uint32 qDe = QTEMP_INIT;
		if(cmd == 0)
		{
			if((cabeza[1] >> 14) & 1) uno(GS_REG_PRIM, (cabeza[1] >> 15) & 0x7FF);
			const uint32 corta = static_cast<uint32>(regs) & 0xFFF;
			if((nreg == 3) && ((corta == 0x412) || (corta == 0x512)))
			{
				if(loops != 0) qDe = PuchiVertices(p, d, loops, corta == 0x412);
				d += datos * 2;
			}
			else if((nreg == 1) && ((regs & 0x0F) == 0x0E))
			{
				//A+D: el registro va en el propio dato
				uint32 mayor = 0;
				for(; p != fin; p += 0x10)
				{
					const uint32 reg = p[8];
					mayor = std::max(mayor, reg);
					uno(reg, *reinterpret_cast<const uint64*>(p));
				}
				if(mayor >= GS_REG_SIGNAL)
				{
					d = antes;
					break;
				}
			}
			else
			{
				bool avisa = false;
				for(uint32 i = 0; (i < loops) && !avisa; i++)
				{
					uint64 quedan = regs;
					for(uint32 r = 0; r < nreg; r++, p += 0x10, quedan >>= 4)
					{
						const auto w = reinterpret_cast<const uint32*>(p);
						const uint64 bajo = *reinterpret_cast<const uint64*>(p);
						const uint32 cual = static_cast<uint32>(quedan) & 0x0F;
						switch(cual)
						{
						case 0x00:
							uno(GS_REG_PRIM, w[0]);
							break;
						case 0x01:
							uno(GS_REG_RGBAQ, static_cast<uint64>(p[0] | (p[4] << 8) | (p[8] << 16) | (static_cast<uint32>(p[12]) << 24)) | (static_cast<uint64>(qDe) << 32));
							break;
						case 0x02:
							qDe = w[2];
							uno(GS_REG_ST, bajo);
							break;
						case 0x03:
							uno(GS_REG_UV, (w[0] & 0x7FFF) | ((w[1] & 0x7FFF) << 16));
							break;
						case 0x04:
						{
							const uint32 zf = ((w[2] & 0x0FFFFFF0) >> 4) | ((w[3] & 0x00000FF0) << 20);
							uno((w[3] & 0x8000) ? GS_REG_XYZF3 : GS_REG_XYZF2, static_cast<uint64>((w[0] & 0xFFFF) | (w[1] << 16)) | (static_cast<uint64>(zf) << 32));
							break;
						}
						case 0x05:
							uno((w[3] & 0x8000) ? GS_REG_XYZ3 : GS_REG_XYZ2, static_cast<uint64>((w[0] & 0xFFFF) | (w[1] << 16)) | (static_cast<uint64>(w[2]) << 32));
							break;
						case 0x06:
						case 0x07:
						case 0x08:
						case 0x09:
							static_assert((GS_REG_TEX0_1 == 6) && (GS_REG_TEX0_2 == 7) && (GS_REG_CLAMP_1 == 8) && (GS_REG_CLAMP_2 == 9));
							uno(cual, bajo);
							break;
						case 0x0A:
							uno(GS_REG_FOG, (static_cast<uint64>(w[3]) >> 4) << 56);
							break;
						case 0x0D:
							uno(GS_REG_XYZ3, bajo);
							break;
						case 0x0E:
							avisa |= p[8] >= GS_REG_SIGNAL;
							uno(p[8], bajo);
							break;
						default:
							break;
						}
					}
				}
				if(avisa)
				{
					d = antes;
					break;
				}
			}
		}
		else
		{
			//Los números de los registros, una vez por etiqueta
			uint32 cuales[16];
			bool todos = true;
			for(uint32 r = 0; r < nreg; r++)
			{
				cuales[r] = static_cast<uint32>(regs >> (r * 4)) & 0x0F;
				todos &= cuales[r] != 0x0F;
			}
			auto s = reinterpret_cast<const uint64*>(p);
			for(uint32 i = 0; i < loops; i++)
			{
				for(uint32 r = 0; r < nreg; r++, s++)
				{
					if(todos || (cuales[r] != 0x0F)) uno(cuales[r], *s);
				}
			}
		}
		alguna = true;
		q = qDe;
		alto = cabeza[1];
		lista = regs;
		cabe -= datos + 1;
		address += 0x10 + bytes;
		if((acaba = ((cabeza[0] >> 15) & 1) != 0)) break;
	}
	if(!alguna) return address;
	m_loops = 0;
	m_cmd = (alto >> 26) & 3;
	m_regs = m_regsTemp = (((alto >> 28) - 1) & 0x0F) + 1;
	m_regList = lista;
	m_qtemp = q;
	m_activePath = acaba ? 0 : path;
	m_gs->PuchiEscritos(reinterpret_cast<const CGSHandler::RegisterWrite*>(d));
	return address;
}
