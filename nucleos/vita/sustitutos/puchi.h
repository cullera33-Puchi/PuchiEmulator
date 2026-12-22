// Va delante de todos los ficheros (-include)
#pragma once
#include <sys/stat.h>
#undef st_atime
#undef st_mtime
#undef st_ctime
