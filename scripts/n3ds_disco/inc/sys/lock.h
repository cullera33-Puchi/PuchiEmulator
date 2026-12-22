#pragma once
// Cierres de libctru en lugar de los de newlib (propio)
#include <stdint.h>
typedef int32_t _LOCK_T;
typedef struct { _LOCK_T lock; uint32_t thread_tag, counter; } _LOCK_RECURSIVE_T;
typedef _LOCK_RECURSIVE_T *_LOCK_RECURSIVE_P;
#define __LOCK_INIT(c, l) c _LOCK_T l;
#define __LOCK_INIT_RECURSIVE(c, l) c _LOCK_RECURSIVE_T l;
#define __lock_init(l) ((void)0)
#define __lock_init_recursive(l) ((void)0)
#define __lock_close(l) ((void)0)
#define __lock_close_recursive(l) ((void)0)
#define __lock_acquire(l) ((void)0)
#define __lock_acquire_recursive(l) ((void)0)
#define __lock_try_acquire(l) ((void)0)
#define __lock_release(l) ((void)0)
#define __lock_release_recursive(l) ((void)0)
