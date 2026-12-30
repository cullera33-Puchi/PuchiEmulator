/* PuchiEmulator (v0.155.0): esperas del procesador principal que no cambian nada.
 *
 * Burnout 3 espera a que acabe el envío de su lista de dibujo dando vueltas a un bucle de seis bloques con una llamada
 * por puntero en medio: compara dos variables que solo cambia una interrupción y, mientras sean distintas, vuelve a
 * empezar. Ni Play! (un bloque) ni la espera de dos bloques de la v0.73.0 lo reconocen, y se le iba el 90 % de los
 * bloques del procesador en ese bucle.
 *
 * Aquí no se mira la forma del bucle. Al acabar cada porción, si el procesador está en el mismo sitio y con los mismos
 * registros que en otra porción anterior, se ejecuta el código desde ahí en una copia de los registros: si vuelve al
 * mismo sitio con los mismos registros sin haber escrito nada, sin leer más que la memoria del juego y sin ninguna
 * instrucción que dependa de otra cosa (llamadas al sistema, coprocesadores, multiplicaciones, la hora), es que hasta
 * que llegue una interrupción hará siempre lo mismo. Entonces la porción siguiente se da por pasada, como con el hilo
 * de reposo. La comprobación se repite en cada porción, porque entre una y otra una interrupción o una DMA pueden
 * haber cambiado la memoria que mira el bucle.
 *
 * Nada de lo que hay aquí cambia el estado de la consola. */
#pragma once

#include <cstdint>
#include <cstring>

namespace PuchiEspera
{
	using u8 = uint8_t;
	using u32 = uint32_t;
	using u64 = uint64_t;
	using i32 = int32_t;
	using i64 = int64_t;

	constexpr u32 MAX_INSTRUCCIONES = 384;	//una vuelta de la espera, con las funciones a las que llame
	constexpr u32 SITIOS = 16;
	constexpr u32 FALLOS_SEGUIDOS = 4;	//tras tantos, ese sitio no se vuelve a mirar en un rato
	constexpr u32 DESCANSO = 2048;		//porciones

	struct Sitio
	{
		u32 pc = 0xFFFFFFFF;
		u64 suma = 0;
		u32 fallos = 0;
		u32 hasta = 0;	//porción hasta la que no se mira
	};

	struct Estado
	{
		Sitio sitios[SITIOS];
		u32 siguiente = 0;
		u32 porcion = 0;
		//Para el registro
		u32 esperas = 0;	//porciones dadas por pasadas
		u32 miradas = 0;	//veces que se ha ejecutado la copia
		u32 ultima = 0;		//dónde estaba el procesador la última vez
	};

	inline u64 Suma(const u64* registros)
	{
		//Los 32 registros de 128 bits, de 64 en 64 y en cuatro cuentas a la vez (v0.204.0): se hace en cada porción, y en una
		//sola cadena cada producto esperaba al anterior
		u64 s[4] = {0x9E3779B97F4A7C15ull, 0xC2B2AE3D27D4EB4Full, 0x165667B19E3779F9ull, 0x27D4EB2F165667C5ull};
		for(u32 i = 0; i < 64; i += 4)
		{
			for(u32 j = 0; j < 4; j++)
			{
				s[j] ^= registros[i + j];
				s[j] *= 0xFF51AFD7ED558CCDull;
				s[j] ^= s[j] >> 29;
			}
		}
		u64 r = 0;
		for(const u64 x : s)
		{
			r ^= x;
			r *= 0xFF51AFD7ED558CCDull;
			r ^= r >> 29;
		}
		return r;
	}

	//Dirección de la memoria del juego, o nullptr si no lo es: la RAM y sus espejos, nada más
	inline const u8* Memoria(const u8* ram, u32 tamRam, u32 dir, u32 bytes)
	{
		u32 f;
		if(dir < tamRam) f = dir;
		else if((dir >= 0x20000000 && dir < 0x20000000 + tamRam) || (dir >= 0x30100000 && dir < 0x30000000 + tamRam)) f = dir & (tamRam - 1);
		else if((dir >= 0x80000000 && dir < 0x80000000 + tamRam) || (dir >= 0xA0000000 && dir < 0xA0000000 + tamRam)) f = dir & (tamRam - 1);
		else return nullptr;
		if(f + bytes > tamRam || (dir & (bytes - 1))) return nullptr;
		return ram + f;
	}

	//Ejecuta desde `pc` con una copia de la mitad baja de los registros. true si vuelve a `pc` con los mismos registros
	//sin nada que pueda cambiar el estado de la consola ni depender de algo que no sea la memoria del juego
	inline bool VuelveIgual(const u8* ram, u32 tamRam, u32 pc0, const u64* registros128)
	{
		u64 r[32];
		for(u32 i = 0; i < 32; i++) r[i] = registros128[i * 2];
		if(r[0] != 0) return false;
		u32 pc = pc0;
		u32 salto = 0;
		bool saltando = false;
		for(u32 n = 0; n < MAX_INSTRUCCIONES; n++)
		{
			const u8* p = Memoria(ram, tamRam, pc, 4);
			if(!p || pc < 0x100000) return false;
			u32 op;
			memcpy(&op, p, 4);
			const u32 rs = (op >> 21) & 31, rt = (op >> 16) & 31, rd = (op >> 11) & 31, sa = (op >> 6) & 31;
			const i64 inm = static_cast<int16_t>(op);
			const u32 sig = pc + 4;
			bool salta = false, anula = false;
			u32 destino = 0;
			auto rama = [&](bool cond, bool probable) {
				if(cond)
				{
					salta = true;
					destino = sig + (static_cast<i32>(inm) << 2);
				}
				else if(probable) anula = true;
			};
			auto pon = [&](u32 cual, u64 v) {
				if(cual) r[cual] = v;
			};
			auto corto = [](u32 v) { return static_cast<u64>(static_cast<i64>(static_cast<i32>(v))); };
			auto lee = [&](u32 bytes, u64& v) {
				const u32 dir = static_cast<u32>(r[rs]) + static_cast<u32>(inm);
				const u8* m = Memoria(ram, tamRam, dir, bytes);
				if(!m) return false;
				v = 0;
				memcpy(&v, m, bytes);
				return true;
			};
			u64 v = 0;
			switch(op >> 26)
			{
			case 0x00:
				switch(op & 63)
				{
				case 0x00: pon(rd, corto(static_cast<u32>(r[rt]) << sa)); break;
				case 0x02: pon(rd, corto(static_cast<u32>(r[rt]) >> sa)); break;
				case 0x03: pon(rd, corto(static_cast<u32>(static_cast<i32>(r[rt]) >> sa))); break;
				case 0x04: pon(rd, corto(static_cast<u32>(r[rt]) << (r[rs] & 31))); break;
				case 0x06: pon(rd, corto(static_cast<u32>(r[rt]) >> (r[rs] & 31))); break;
				case 0x07: pon(rd, corto(static_cast<u32>(static_cast<i32>(r[rt]) >> (r[rs] & 31)))); break;
				case 0x08:
					salta = true;
					destino = static_cast<u32>(r[rs]);
					break;
				case 0x09:
					salta = true;
					destino = static_cast<u32>(r[rs]);
					pon(rd, corto(pc + 8));
					break;
				case 0x0A:
					if(r[rt] == 0) pon(rd, r[rs]);
					break;
				case 0x0B:
					if(r[rt] != 0) pon(rd, r[rs]);
					break;
				case 0x0F: break;	//sync
				case 0x14: pon(rd, r[rt] << (r[rs] & 63)); break;
				case 0x16: pon(rd, r[rt] >> (r[rs] & 63)); break;
				case 0x17: pon(rd, static_cast<u64>(static_cast<i64>(r[rt]) >> (r[rs] & 63))); break;
				//add y sub, con y sin aviso de desbordamiento: en una espera que se repite no desbordan o se repetiría el aviso
				case 0x20:
				case 0x21: pon(rd, corto(static_cast<u32>(r[rs]) + static_cast<u32>(r[rt]))); break;
				case 0x22:
				case 0x23: pon(rd, corto(static_cast<u32>(r[rs]) - static_cast<u32>(r[rt]))); break;
				case 0x24: pon(rd, r[rs] & r[rt]); break;
				case 0x25: pon(rd, r[rs] | r[rt]); break;
				case 0x26: pon(rd, r[rs] ^ r[rt]); break;
				case 0x27: pon(rd, ~(r[rs] | r[rt])); break;
				case 0x2A: pon(rd, static_cast<i64>(r[rs]) < static_cast<i64>(r[rt])); break;
				case 0x2B: pon(rd, r[rs] < r[rt]); break;
				case 0x2C:
				case 0x2D: pon(rd, r[rs] + r[rt]); break;
				case 0x2E:
				case 0x2F: pon(rd, r[rs] - r[rt]); break;
				case 0x38: pon(rd, r[rt] << sa); break;
				case 0x3A: pon(rd, r[rt] >> sa); break;
				case 0x3B: pon(rd, static_cast<u64>(static_cast<i64>(r[rt]) >> sa)); break;
				case 0x3C: pon(rd, r[rt] << (sa + 32)); break;
				case 0x3E: pon(rd, r[rt] >> (sa + 32)); break;
				case 0x3F: pon(rd, static_cast<u64>(static_cast<i64>(r[rt]) >> (sa + 32))); break;
				default: return false;	//llamadas al sistema, multiplicaciones, HI y LO, trampas
				}
				break;
			case 0x01:
				switch(rt)
				{
				case 0x00: rama(static_cast<i64>(r[rs]) < 0, false); break;
				case 0x01: rama(static_cast<i64>(r[rs]) >= 0, false); break;
				case 0x02: rama(static_cast<i64>(r[rs]) < 0, true); break;
				case 0x03: rama(static_cast<i64>(r[rs]) >= 0, true); break;
				default: return false;
				}
				break;
			case 0x02:
				salta = true;
				destino = (sig & 0xF0000000) | ((op & 0x03FFFFFF) << 2);
				break;
			case 0x03:
				salta = true;
				destino = (sig & 0xF0000000) | ((op & 0x03FFFFFF) << 2);
				r[31] = corto(pc + 8);
				break;
			case 0x04: rama(r[rs] == r[rt], false); break;
			case 0x05: rama(r[rs] != r[rt], false); break;
			case 0x06: rama(static_cast<i64>(r[rs]) <= 0, false); break;
			case 0x07: rama(static_cast<i64>(r[rs]) > 0, false); break;
			case 0x08:
			case 0x09: pon(rt, corto(static_cast<u32>(r[rs]) + static_cast<u32>(inm))); break;
			case 0x0A: pon(rt, static_cast<i64>(r[rs]) < inm); break;
			case 0x0B: pon(rt, r[rs] < static_cast<u64>(inm)); break;
			case 0x0C: pon(rt, r[rs] & (op & 0xFFFF)); break;
			case 0x0D: pon(rt, r[rs] | (op & 0xFFFF)); break;
			case 0x0E: pon(rt, r[rs] ^ (op & 0xFFFF)); break;
			case 0x0F: pon(rt, corto((op & 0xFFFF) << 16)); break;
			case 0x14: rama(r[rs] == r[rt], true); break;
			case 0x15: rama(r[rs] != r[rt], true); break;
			case 0x16: rama(static_cast<i64>(r[rs]) <= 0, true); break;
			case 0x17: rama(static_cast<i64>(r[rs]) > 0, true); break;
			case 0x18:
			case 0x19: pon(rt, r[rs] + static_cast<u64>(inm)); break;
			case 0x20:
				if(!lee(1, v)) return false;
				pon(rt, static_cast<u64>(static_cast<i64>(static_cast<int8_t>(v))));
				break;
			case 0x21:
				if(!lee(2, v)) return false;
				pon(rt, static_cast<u64>(static_cast<i64>(static_cast<int16_t>(v))));
				break;
			case 0x23:
				if(!lee(4, v)) return false;
				pon(rt, corto(static_cast<u32>(v)));
				break;
			case 0x24:
				if(!lee(1, v)) return false;
				pon(rt, v);
				break;
			case 0x25:
				if(!lee(2, v)) return false;
				pon(rt, v);
				break;
			case 0x27:
				if(!lee(4, v)) return false;
				pon(rt, v);
				break;
			case 0x37:
				if(!lee(8, v)) return false;
				pon(rt, v);
				break;
			default: return false;	//escrituras, coprocesadores, registros de 128 bits y todo lo demás
			}
			//La instrucción que va detrás de un salto no puede saltar
			if(saltando && (salta || anula)) return false;
			if(saltando)
			{
				pc = salto;
				saltando = false;
			}
			else if(salta)
			{
				salto = destino;
				saltando = true;
				pc = sig;
			}
			else pc = anula ? sig + 4 : sig;
			if(!saltando && pc == pc0)
			{
				for(u32 i = 0; i < 32; i++)
				{
					if(r[i] != registros128[i * 2]) return false;
				}
				return true;
			}
		}
		return false;
	}

	//Al empezar una porción, con el procesador en `pc` sin nada pendiente: true si es una espera y la porción puede darse
	//por pasada. `registros128`, los 32 registros de 128 bits
	inline bool Mira(Estado& e, const u8* ram, u32 tamRam, u32 pc, const u64* registros128)
	{
		e.porcion++;
		const u64 suma = Suma(registros128);
		Sitio* s = nullptr;
		for(auto& x : e.sitios)
		{
			if(x.pc == pc)
			{
				s = &x;
				break;
			}
		}
		if(!s || s->suma != suma)
		{
			//La primera vez solo se apunta: un bucle que trabaja no vuelve con los mismos registros
			if(!s)
			{
				s = &e.sitios[e.siguiente];
				e.siguiente = (e.siguiente + 1) % SITIOS;
			}
			*s = {pc, suma, 0, 0};
			return false;
		}
		if(s->fallos >= FALLOS_SEGUIDOS)
		{
			if(static_cast<i32>(e.porcion - s->hasta) < 0) return false;
			s->fallos = FALLOS_SEGUIDOS - 1;
		}
		e.miradas++;
		if(!VuelveIgual(ram, tamRam, pc, registros128))
		{
			if(++s->fallos >= FALLOS_SEGUIDOS) s->hasta = e.porcion + DESCANSO;
			return false;
		}
		s->fallos = 0;
		e.esperas++;
		e.ultima = pc;
		return true;
	}
}
