/* PuchiEmulator: lo que cada fichero de PCSX pone en las fotos (Foto.h). Se incluye al final de cada uno, que ve sus
 * variables propias, con PUCHI_FOTO_<parte> definido */
#include "Foto.h"

#ifdef PUCHI_FOTO_CPU /* r3000a.c */
void puchi_foto_cpu(struct puchi_foto *f)
{
	const u32 sr = psxRegs.CP0.n.SR;
	puchi_dato(f, psxRegs);
	puchi_dato(f, irq10count);
	/* con la caché aislada, lo que se escribe no llega a la memoria */
	if (f->modo == PUCHI_VOLVER && (sr ^ psxRegs.CP0.n.SR) & (1u << 16))
		psxMemOnIsolate((psxRegs.CP0.n.SR >> 16) & 1);
}
#endif

#ifdef PUCHI_FOTO_INTERPRETE /* psxinterpreter.c, detrás de los registros */
void puchi_foto_interprete(struct puchi_foto *f)
{
	if (psxRegs.ptrs.intFetch == fetchICache)
		puchi_dato(f, ICache);
	if (f->modo == PUCHI_VOLVER)
		setupCop(psxRegs.CP0.n.SR);
}
#endif

#ifdef PUCHI_FOTO_SIO /* sio.c: el puerto de los mandos y las tarjetas, con la tarjeta 1 (y la 2, si está) */
void puchi_foto_sio(struct puchi_foto *f)
{
	puchi_dato(f, McdDisable);
	puchi_dato(f, McdFlag);
	puchi_dato(f, Mcd1Data);
	if (!McdDisable[1])
		puchi_dato(f, Mcd2Data);
	puchi_dato(f, buf);
	puchi_dato(f, bufcount);
	puchi_dato(f, parp);
	puchi_dato(f, mcdst);
	puchi_dato(f, rdwr);
	puchi_dato(f, adrH);
	puchi_dato(f, adrL);
	puchi_dato(f, padst);
}
#endif

#ifdef PUCHI_FOTO_CDROM /* cdrom.c */
void puchi_foto_cdrom(struct puchi_foto *f)
{
	unsigned char antes[3];
	memcpy(antes, cdr.Prev, sizeof(antes));
	puchi_dato(f, cdr);
	puchi_dato(f, cdr_stat);
	puchi_dato(f, read_buf);
	/* El último sector leído lo guarda el lector del disco: si es otro, se vuelve a leer */
	if (f->modo == PUCHI_VOLVER && memcmp(antes, cdr.Prev, sizeof(antes)) != 0 && cdr.Prev[0] != 0xff)
		cdra_readTrack(cdr.Prev);
}
#endif

#ifdef PUCHI_FOTO_CONTADORES /* psxcounters.c */
void puchi_foto_contadores(struct puchi_foto *f)
{
	puchi_trozo(f, rcnts, sizeof(Rcnt) * CounterQuantity);
	puchi_dato(f, hSyncCount);
	puchi_dato(f, frame_counter);
	puchi_dato(f, hsync_steps);
}
#endif

#ifdef PUCHI_FOTO_MDEC /* mdec.c */
void puchi_foto_mdec(struct puchi_foto *f)
{
	puchi_dato(f, mdec);
	puchi_dato(f, iq_y);
	puchi_dato(f, iq_uv);
}
#endif

#ifdef PUCHI_FOTO_MANDOS /* pad.c */
void puchi_foto_mandos(struct puchi_foto *f)
{
	puchi_dato(f, g);
}
#endif

#ifdef PUCHI_FOTO_BIOS /* psxbios.c: la BIOS imitada */
void puchi_foto_bios(struct puchi_foto *f)
{
	puchi_dato(f, FDesc);
	puchi_dato(f, ffile);
	puchi_dato(f, nfile);
	puchi_dato(f, cdir);
	puchi_dato(f, floodchk);
	puchi_dato(f, card_io_delay);
	puchi_dato(f, qscmpfunc);
	puchi_dato(f, qswidth);
}
#endif

#ifdef PUCHI_FOTO_SPU /* spu.c, con xa.c dentro */
void puchi_foto_spu(struct puchi_foto *f)
{
	puchi_trozo(f, spu.spuMemC, 512 * 1024 + 16);
	puchi_dato(f, spu);
	puchi_trozo(f, spu.s_chan, sizeof(spu.s_chan[0]) * (MAXCHAN + 1));
	puchi_trozo(f, spu.rvb, sizeof(*spu.rvb));
	puchi_dato(f, iFMod);
	puchi_dato(f, gauss_ptr);
	puchi_dato(f, gauss_window);
	/* lo mezclado que aún no se ha entregado */
	puchi_trozo(f, spu.pSpuBuffer, (uint8_t *)spu.pS - spu.pSpuBuffer);
	/* la voz y la música del disco que quedan por sonar */
	puchi_trozo(f, spu.XAStart, (uint8_t *)spu.XAEnd - (uint8_t *)spu.XAStart);
	puchi_trozo(f, spu.CDDAStart, CDDA_BUFFER_SIZE);
}
#endif

#ifdef PUCHI_FOTO_GPU /* psx_gpu_if.c */
/* La memoria de vídeo va por páginas de texturas (64 puntos de ancho y 256 líneas) para no tirar las que el núcleo tiene
 * desempaquetadas y siguen igual: rehacerlas es de lo que más cuesta al dibujar */
static u32 puchi_volver_vram(const uint8_t *foto)
{
	u32 cambiadas = 0;
	int pag, y, k;
	for (pag = 0; pag < 32; pag++) {
		uint64_t *v = (uint64_t *)(gpu.vram + (pag & 15) * 64 + (pag >> 4) * 256 * 1024);
		const uint64_t *o = (const uint64_t *)((const uint16_t *)foto + (pag & 15) * 64 + (pag >> 4) * 256 * 1024);
		for (y = 0; y < 256; y++, v += 256, o += 256) {
			uint64_t dif = 0;
			for (k = 0; k < 16; k++)
				dif |= v[k] ^ o[k];
			if (!dif)
				continue;
			cambiadas |= 1u << pag;
			for (k = 0; k < 16; k++)
				v[k] = o[k];
		}
	}
	return cambiadas;
}

/* La imagen doble (resolución de x1,25 a x2): cada zona de la memoria de vídeo que tiene una, solo las filas y columnas
 * que se usan, como en sync_enhancement_buffers y con el alto de una pantalla entera como mínimo */
static void puchi_foto_doble(struct puchi_foto *f)
{
	int i, ancho = max(gpu.screen.hres, gpu.screen.w), alto = gpu.screen.vres;
	if (egpu.enhancement_buf_ptr == NULL || !gpu.state.enhancement_active)
		return;
	if (gpu.screen.y < 0)
		alto -= gpu.screen.y;
	/* con sitio para una zona que no empiece en múltiplo de 8 */
	ancho = min((min(ancho, 512) * 2 + 31) & ~15, 1024);
	alto = min(max(alto, 256), 512) * 2;
	for (i = 0; i < ARRAY_SIZE(egpu.enhancement_scanouts); i++) {
		const struct psx_gpu_scanout *s = &egpu.enhancement_scanouts[i];
		int x = (s->x * 2) & ~15, y = s->y * 2, h = min(alto, 1024 - y);
		u16 *v = select_enhancement_buf_by_index(&egpu, i) + y * 1024 + x;
		if (s->w == 0)
			continue;
		for (; h > 0; h--, v += 1024)
			puchi_trozo(f, v, min(ancho, 1024 * 2 - x) * 2);
	}
}

void puchi_foto_gpu(struct puchi_foto *f)
{
	const struct psx_gpu antes = gpu;
	const u32 sucias4 = egpu.dirty_textures_4bpp_mask;
	const u32 sucias8[2] = { egpu.dirty_textures_8bpp_mask, egpu.dirty_textures_8bpp_alternate_mask };
	const size_t vram = 1024 * 512 * 2;
	u32 cambiadas = 0, par = egpu.last_8bpp_texture_page & 1;

	if (f->modo == PUCHI_VOLVER) {
		cambiadas = puchi_volver_vram(f->p);
		f->p += vram;
		f->n += vram;
	}
	else
		puchi_trozo(f, gpu.vram, vram);
	puchi_dato(f, gpu);
	puchi_trozo(f, &egpu, offsetof(psx_gpu_struct, texture_4bpp_cache));
	if (f->modo == PUCHI_VOLVER) {
		/* La app tiene puesta la imagen de ahora: si la medida era otra, se le dice al enseñar la siguiente */
		gpu.state.status_vo_old = antes.state.status_vo_old;
		gpu.state.w_out_old = antes.state.w_out_old;
		gpu.state.h_out_old = antes.state.h_out_old;
		gpu.state.fb_dirty_display_area = 1;
		gpu.state.fb_dirty = 1;
		gpu.state.blanked = 0;
		/* Las texturas desempaquetadas son las de ahora: valen si lo eran y su página no ha cambiado. Las de 8 bits
		 * van en dos, las páginas pares y las impares, y la primera marca es la de la última usada */
		egpu.dirty_textures_4bpp_mask = sucias4 | cambiadas;
		par ^= egpu.last_8bpp_texture_page & 1;
		egpu.dirty_textures_8bpp_mask = sucias8[par] | cambiadas;
		egpu.dirty_textures_8bpp_alternate_mask = sucias8[!par] | cambiadas;
	}
	puchi_foto_doble(f);
}
#endif
