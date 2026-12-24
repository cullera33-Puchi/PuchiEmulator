// etcpak pide este fichero del compilador para x86. En WebAssembly, las instrucciones SSE4.1 que usa las imita Emscripten
#pragma once
#include <smmintrin.h>
#ifndef _bswap
#define _bswap(x) __builtin_bswap32(x)
#define _bswap64(x) __builtin_bswap64(x)
#endif
