/*
 * Lector de .rar y .7z para los packs de texturas (v0.100.0): libarchive (BSD) sin ficheros. El comprimido no entra
 * entero en la memoria: libarchive pide trozos y los da `pcLeer`, que lee del fichero elegido en Archivos.
 * Un .rar en varias partes se abre con todas, en su orden.
 */
#include <emscripten.h>
#include <locale.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>

#include "archive.h"
#include "archive_entry.h"

#define TROZO (1 << 20)
#define PARTES 512

/* Copia en la memoria `n` bytes del fichero `f` desde `d`; devuelve cuántos ha podido */
EM_JS(int, pc_leer, (int f, double d, uint8_t *p, int n), { return Module['pcLeer'](f, d, p >>> 0, n) });

struct parte {
  int n;
  double tam, en;
};

static struct archive *s_a;
static struct archive_entry *s_e;
static struct parte s_partes[PARTES];
static uint8_t s_trozo[TROZO];
static const void *s_datos;
static uint32_t s_crc;
static char s_error[256];

static la_ssize_t leer(struct archive *a, void *u, const void **b)
{
  struct parte *p = u;
  const double queda = p->tam - p->en;
  const int n = queda > TROZO ? TROZO : (int)queda;
  if (n <= 0)
    return 0;
  const int r = pc_leer(p->n, p->en, s_trozo, n);
  if (r != n) {
    archive_set_error(a, -1, "No se puede leer el fichero");
    return ARCHIVE_FATAL;
  }
  p->en += n;
  *b = s_trozo;
  return n;
}

static la_int64_t saltar(struct archive *a, void *u, la_int64_t n)
{
  struct parte *p = u;
  const double queda = p->tam - p->en;
  if ((double)n > queda)
    n = (la_int64_t)queda;
  p->en += (double)n;
  return n;
}

static la_int64_t ir(struct archive *a, void *u, la_int64_t d, int desde)
{
  struct parte *p = u;
  p->en = (double)d + (desde == SEEK_SET ? 0 : desde == SEEK_CUR ? p->en : p->tam);
  if (p->en < 0)
    p->en = 0;
  if (p->en > p->tam)
    p->en = p->tam;
  return (la_int64_t)p->en;
}

static int cambiar(struct archive *a, void *u1, void *u2)
{
  ((struct parte *)u2)->en = 0;
  return ARCHIVE_OK;
}

static int fallo(void)
{
  const char *t = s_a ? archive_error_string(s_a) : 0;
  strncpy(s_error, t ? t : "error desconocido", sizeof(s_error) - 1);
  return -1;
}

EMSCRIPTEN_KEEPALIVE void pc_cerrar(void)
{
  if (s_a)
    archive_read_free(s_a);
  s_a = 0;
  s_e = 0;
}

/* El tamaño de cada parte, antes de abrir */
EMSCRIPTEN_KEEPALIVE void pc_parte(int i, double tam)
{
  if (i >= 0 && i < PARTES)
    s_partes[i] = (struct parte){i, tam, 0};
}

EMSCRIPTEN_KEEPALIVE int pc_abrir(int partes)
{
  pc_cerrar();
  setlocale(LC_CTYPE, "C.UTF-8");
  s_error[0] = 0;
  if (partes < 1 || partes > PARTES || !(s_a = archive_read_new()))
    return fallo();
  archive_read_support_format_rar(s_a);
  archive_read_support_format_rar5(s_a);
  archive_read_support_format_7zip(s_a);
  archive_read_set_read_callback(s_a, leer);
  archive_read_set_skip_callback(s_a, saltar);
  archive_read_set_seek_callback(s_a, ir);
  archive_read_set_switch_callback(s_a, cambiar);
  for (int i = 0; i < partes; i++)
    archive_read_append_callback_data(s_a, &s_partes[i]);
  return archive_read_open1(s_a) == ARCHIVE_OK ? 0 : fallo();
}

/* El fichero siguiente: 1, hay; 0, no quedan; -1, error (pc_error) */
EMSCRIPTEN_KEEPALIVE int pc_siguiente(void)
{
  if (!s_a)
    return fallo();
  const int r = archive_read_next_header(s_a, &s_e);
  s_crc = 0;
  if (r == ARCHIVE_EOF)
    return 0;
  return r == ARCHIVE_OK || r == ARCHIVE_WARN ? 1 : fallo();
}

EMSCRIPTEN_KEEPALIVE const char *pc_nombre(void)
{
  const char *n = archive_entry_pathname_utf8(s_e);
  return n ? n : archive_entry_pathname(s_e);
}
EMSCRIPTEN_KEEPALIVE double pc_tam(void) { return (double)archive_entry_size(s_e); }
EMSCRIPTEN_KEEPALIVE int pc_es_fichero(void) { return archive_entry_filetype(s_e) == AE_IFREG; }
EMSCRIPTEN_KEEPALIVE int pc_cifrado(void) { return archive_entry_is_encrypted(s_e) || (s_a && archive_read_has_encrypted_entries(s_a) == 1); }

/* El trozo siguiente del fichero: sus bytes en `pc_datos()`; 0 al acabar y -1 si está dañado */
EMSCRIPTEN_KEEPALIVE int pc_trozo(void)
{
  size_t n = 0;
  la_int64_t en = 0;
  int r;
  do {
    r = archive_read_data_block(s_a, &s_datos, &n, &en);
    if (r == ARCHIVE_EOF)
      return 0;
    if (r != ARCHIVE_OK && r != ARCHIVE_WARN)
      return fallo();
  } while (!n);
  s_crc = crc32(s_crc, s_datos, n);
  return (int)n;
}
EMSCRIPTEN_KEEPALIVE const void *pc_datos(void) { return s_datos; }
EMSCRIPTEN_KEEPALIVE uint32_t pc_crc(void) { return s_crc; }
EMSCRIPTEN_KEEPALIVE const char *pc_error(void) { return s_error; }
