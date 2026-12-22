// PuchiEmulator: lo único de OpenSSL que usa el núcleo sin HTTP, los números al azar
#pragma once
#include <unistd.h>
inline int RAND_bytes(unsigned char* p, int n) {
    while (n > 0) {
        const int k = n > 256 ? 256 : n;
        if (getentropy(p, k) != 0)
            return 0;
        p += k;
        n -= k;
    }
    return 1;
}
