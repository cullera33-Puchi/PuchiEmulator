//Las órdenes que llegan a la VIF1 seguidas en la memoria, en un solo bucle: sin una llamada virtual por orden, sin volver a
//mirar el estado en cada una y con cada UNPACK en su función (v0.138.0). Hace lo mismo que ProcessPacket, ExecuteCommand y
//Unpack, que siguen con lo que aquí no se hace: lo que llega a medias, el bit de interrupción, MPG y las formas raras de
//UNPACK. Lo incluye Vif1.cpp
bool g_puchiVifSeguida = true;

#ifdef __wasm_simd128__
struct CVif1::PuchiDato
{
	v128_t* R;       //STROW, que el modo de diferencias va cambiando
	uint32 mascara;  //la de la primera columna
	uint32 columna;  //STCOL
};

//`n` vectores seguidos en `p`, cada `paso` bytes en `d` (sin dar la vuelta a la memoria)
template <uint8 tipo, bool usn, uint8 modo, bool conMascara>
void CVif1::PuchiNucleo(const uint8* p, uint8* d, uint32 n, uint32 paso, const PuchiDato& dato)
{
	constexpr uint32 bytes = PuchiBytes<tipo, usn>();
	auto cada = [&](auto&& valor) {
		do
		{
			wasm_v128_store(d, valor(PuchiVector<tipo, usn>(p), d));
			p += bytes;
			d += paso;
		} while(--n != 0);
	};
	if constexpr(!conMascara)
	{
		if constexpr(modo == MODE_NORMAL)
		{
			if(paso == 0x10)
			{
				//De cuatro en cuatro, lo que más llega
				for(; n > 4; n -= 4, d += 0x40, p += bytes * 4)
				{
					if constexpr(tipo == 0x0E)
					{
						v128_t b = wasm_v128_load(p), x, y;
						if constexpr(usn) x = wasm_u16x8_extend_low_u8x16(b), y = wasm_u16x8_extend_high_u8x16(b);
						else x = wasm_i16x8_extend_low_i8x16(b), y = wasm_i16x8_extend_high_i8x16(b);
						wasm_v128_store(d, usn ? wasm_u32x4_extend_low_u16x8(x) : wasm_i32x4_extend_low_i16x8(x));
						wasm_v128_store(d + 0x10, usn ? wasm_u32x4_extend_high_u16x8(x) : wasm_i32x4_extend_high_i16x8(x));
						wasm_v128_store(d + 0x20, usn ? wasm_u32x4_extend_low_u16x8(y) : wasm_i32x4_extend_low_i16x8(y));
						wasm_v128_store(d + 0x30, usn ? wasm_u32x4_extend_high_u16x8(y) : wasm_i32x4_extend_high_i16x8(y));
					}
					else for(uint32 i = 0; i < 4; i++) wasm_v128_store(d + i * 0x10, PuchiVector<tipo, usn>(p + i * bytes));
				}
			}
			cada([](v128_t v, const uint8*) { return v; });
		}
		else
		{
			v128_t R = wasm_v128_load(dato.R);
			if constexpr(modo == MODE_DIFFERENCE)
			{
				cada([&](v128_t v, const uint8*) { return R = wasm_i32x4_add(R, v); });
				wasm_v128_store(dato.R, R);
			}
			else cada([&](v128_t v, const uint8*) { return (modo == MODE_OFFSET) ? wasm_i32x4_add(v, R) : v; });
		}
	}
	else
	{
		//De dónde sale cada campo: 0, el dato; 1, la fila; 2, la columna; 3, se queda como está
		const v128_t uno = wasm_i32x4_const(0x01, 0x04, 0x10, 0x40);
		const v128_t op = wasm_v128_and(wasm_i32x4_splat(dato.mascara), wasm_i32x4_const(0x03, 0x0C, 0x30, 0xC0));
		const v128_t D = wasm_i32x4_eq(op, wasm_i32x4_const_splat(0)), F = wasm_i32x4_eq(op, uno), X = wasm_i32x4_eq(op, wasm_i32x4_shl(uno, 1));
		const v128_t deja = wasm_v128_not(wasm_v128_or(D, wasm_v128_or(F, X)));
		v128_t R = wasm_v128_load(dato.R);
		const v128_t col = wasm_v128_and(wasm_i32x4_splat(dato.columna), X);
		if constexpr(modo == MODE_DIFFERENCE)
		{
			cada([&](v128_t v, const uint8* donde) {
				R = wasm_i32x4_add(R, wasm_v128_and(v, D));
				return wasm_v128_or(wasm_v128_or(wasm_v128_and(R, wasm_v128_or(D, F)), col), wasm_v128_and(wasm_v128_load(donde), deja));
			});
			wasm_v128_store(dato.R, R);
		}
		else
		{
			const v128_t base = wasm_v128_or(wasm_v128_and(R, F), col);
			auto pon = [&](v128_t v) { return (modo == MODE_OFFSET) ? wasm_i32x4_add(v, R) : v; };
			if(!wasm_v128_any_true(deja)) cada([&](v128_t v, const uint8*) { return wasm_v128_bitselect(pon(v), base, D); });
			else cada([&](v128_t v, const uint8* donde) { return wasm_v128_bitselect(pon(v), wasm_v128_or(wasm_v128_and(wasm_v128_load(donde), deja), base), D); });
		}
	}
}

bool CVif1::PuchiProcesa(StreamType& stream)
{
	typedef void (*Nucleo)(const uint8*, uint8*, uint32, uint32, const PuchiDato&);
	static Nucleo nucleos[0x100];
	static const uint8 tamanos[16] = {4, 2, 1, 0, 8, 4, 2, 0, 12, 6, 3, 0, 16, 8, 4, 2};
	static bool hechos = false;
	if(!hechos)
	{
		hechos = true;
		static_loop<int, 0x100>([](auto i) {
			constexpr uint8 tipo = i & 0x0F;
			if constexpr(((tipo & 3) != 3) || (tipo == 0x0F)) nucleos[i] = &PuchiNucleo<tipo, (i & 0x20) != 0, (i >> 6) & 3, (i & 0x10) != 0>;
		});
	}

	enum { VPS = 0x03, VEW = 0x04, VIS = 0x400 };
	if(!g_puchiVifSeguida) return false;
	const uint32 espera = static_cast<uint32>(m_STAT) & (VPS | VEW | VIS);
	//Lo único a medias que se sigue aquí es un UNPACK que aún no tenía datos: los trae este envío
	const bool sinDatos = (espera == 1) && (m_CODE.nCMD >= 0x60) && (m_NUM == m_CODE.nNUM);
	if((espera != 0) && !sinDatos) return false;
	const uint8* ini = nullptr;
	const uint32 quedan = stream.PuchiSeguido(ini) & ~3;
	if(quedan == 0) return false;
	const uint8* const fin = ini + quedan;
	const uint8* p = ini;
	uint8* const vuMem = m_vpu.GetVuMemory();
	const uint32 tamMem = m_vpu.GetVuMemorySize();

	auto toma = [&](uint32 w) {
		m_CODE <<= w;
		m_NUM = static_cast<uint8>(w >> 16);
		p += 4;
	};
	//El programa que esperaba a que llegase lo suyo. False si la orden se queda esperando a la VU o al siguiente envío
	auto suelta = [&]() {
		if(m_pendingMicroProgram == -1) return true;
		m_vpu.ExecuteMicroProgram(m_pendingMicroProgram);
		m_pendingMicroProgram = -1;
		if((p != fin) && m_vpu.IsVuReady()) return true;
		m_STAT.nVEW = 1;
		return false;
	};

	uint32 w = m_CODE;
	bool sigue = true;
	if(sinDatos) goto desempaqueta;
	while(sigue && (p != fin))
	{
		w = *reinterpret_cast<const uint32*>(p);
		if((w >> 24) >= 0x60)
		{
			//Con el bit de interrupción, por el camino largo
			if(w >> 31) break;
		desempaqueta:
			const uint32 orden = w >> 24;
			const uint32 cl = m_CYCLE.nCL, wl = m_CYCLE.nWL;
			const uint32 bytes = tamanos[orden & 0x0F];
			if((bytes == 0) || (cl == 0) || (wl == 0)) break;
			const uint8* datos = sinDatos && (p == ini) ? p : p + 4;
			if(datos == fin)
			{
				toma(w);
				m_readTick = m_writeTick = 0;
				m_STAT.nVPS = 1;
				break;
			}
			const bool mascara = (orden & 0x10) != 0;
			//Todos seguidos y con máscara: solo si es la misma en las cuatro columnas y no saca nada de STCOL (Gran Turismo 4)
			if((wl != 1) && ((cl != wl) || (mascara && (((m_MASK >> 8) != (m_MASK & 0xFFFFFF)) || (((m_MASK >> 1) & ~m_MASK & 0x55) != 0))))) break;
			const uint32 num = (w >> 16) & 0xFF, n = (num == 0) ? 0x100 : num;
			const uint32 paso = (wl == 1) ? cl * 0x10 : 0x10;
			const uint32 tam = (n * bytes + 3) & ~3;
			const uint32 dst = (((w & 0x3FF) + ((w & 0x8000) ? m_TOPS : 0)) * 0x10) & (tamMem - 1);
			if((static_cast<uint32>(fin - datos) < tam) || ((dst + (n - 1) * paso + 0x10) > tamMem)) break;
			m_CODE <<= w;
			const PuchiDato dato = {reinterpret_cast<v128_t*>(m_R), m_MASK & 0xFF, m_C[0]};
			nucleos[(orden & 0x1F) | ((w >> 9) & 0x20) | (m_MODE << 6)](datos, vuMem + dst, n, paso, dato);
			m_readTick = m_writeTick = (cl == wl) ? ((cl == 1) ? 0 : n % cl) : 1;
			m_NUM = 0;
			m_STAT.nVPS = 0;
			p = datos + tam;
			continue;
		}
		switch(w >> 24)
		{
		case CODE_CMD_NOP:
			toma(w);
			break;
		case CODE_CMD_STCYCL:
			toma(w);
			m_CYCLE <<= (w & 0xFFFF);
			break;
		case CODE_CMD_OFFSET:
			toma(w);
			m_OFST = w & 0xFFFF;
			m_STAT.nDBF = 0;
			m_TOPS = m_BASE;
			break;
		case CODE_CMD_BASE:
			toma(w);
			m_BASE = w & 0xFFFF;
			break;
		case CODE_CMD_STMOD:
			toma(w);
			m_MODE = w & 0x03;
			break;
		case CODE_CMD_MSKPATH3:
			toma(w);
			m_gif.SetPath3Masked((w & 0x8000) != 0);
			break;
		case CODE_CMD_MARK:
			toma(w);
			m_MARK = w & 0xFFFF;
			m_STAT.nMRK = 1;
			break;
		case CODE_CMD_ITOP:
			toma(w);
			if((sigue = suelta())) m_ITOPS = w & 0x3FF;
			break;
		case CODE_CMD_FLUSHE:
		case CODE_CMD_FLUSH:
		case CODE_CMD_FLUSHA:
			toma(w);
			if(m_vpu.IsVuReady()) sigue = suelta();
			else
			{
				ResumeDelayedMicroProgram();
				m_STAT.nVEW = 1;
				sigue = false;
			}
			break;
		case CODE_CMD_MSCAL:
		case CODE_CMD_MSCALF:
		case CODE_CMD_MSCNT:
			toma(w);
			if(!(sigue = suelta())) break;
			if(!m_vpu.IsVuReady())
			{
				m_STAT.nVEW = 1;
				sigue = false;
				break;
			}
			CVif1::PrepareMicroProgram();
			if((w >> 24) == CODE_CMD_MSCAL) m_pendingMicroProgram = (w & 0xFFFF) * 8;
			else m_vpu.ExecuteMicroProgram(((w >> 24) == CODE_CMD_MSCALF) ? (w & 0xFFFF) * 8 : m_vpu.GetContext().m_State.nPC);
			break;
		case CODE_CMD_STMASK:
			if((sigue = ((fin - p) >= 8)))
			{
				toma(w);
				m_MASK = *reinterpret_cast<const uint32*>(p);
				m_NUM = 0;
				p += 4;
			}
			break;
		case CODE_CMD_STROW:
		case CODE_CMD_STCOL:
			if((sigue = ((fin - p) >= 0x14)))
			{
				toma(w);
				wasm_v128_store(((w >> 24) == CODE_CMD_STROW) ? m_R : m_C, wasm_v128_load(p));
				m_NUM = 0;
				p += 0x10;
			}
			break;
		case CODE_CMD_DIRECT:
		case CODE_CMD_DIRECTHL:
			if((sigue = ((fin - p) >= 0x14) && ((w & 0xFFFF) != 0) && (m_directQwordBufferIndex == 0)))
			{
				toma(w);
				if(!(sigue = suelta())) break;
				const uint32 cabe = std::min<uint32>((w & 0xFFFF) * 0x10, static_cast<uint32>(fin - p) & ~0x0F);
				const uint32 hecho = m_gif.ProcessMultiplePackets(p, cabe, 0, cabe, CGsPacketMetadata(2));
				p += hecho;
				m_CODE.nIMM -= hecho / 0x10;
				if(m_CODE.nIMM != 0)
				{
					m_STAT.nVPS = 1;
					sigue = false;
				}
			}
			break;
		default:
			sigue = false;
			break;
		}
	}
	if(p == ini) return false;
	stream.PuchiAvanza(static_cast<uint32>(p - ini));
	return true;
}
#else
bool CVif1::PuchiProcesa(StreamType&) { return false; }
#endif
