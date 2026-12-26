"""Monta la comparación del dibujo en 2D de la DS: el de melonDS y el nuestro, línea a línea, con registros y memoria al azar.

dibujo.py <fuentes de melonDS con el parche> <salida.cpp>: saca el dibujo de siempre de git (HEAD), le cambia el nombre y le
añade `prueba2d`. Ese .cpp se compila y se enlaza con el núcleo, exportando _prueba2d; lo lanza dibujo.mjs, que tiene que dar «BIEN».
"""
import re
import subprocess
import sys

FUENTES, SALIDA = sys.argv[1:3]


def original(f: str) -> str:
    return subprocess.run(['git', '-C', FUENTES, 'show', f'HEAD:src/{f}'], check=True, capture_output=True, text=True).stdout


h = original('GPU2D_Soft.h').replace('SoftRenderer', 'SoftAntes').replace('private:', 'public:')
clase = h[h.index('class SoftAntes'):h.rindex('}')]
c = original('GPU2D_Soft.cpp').replace('SoftRenderer', 'SoftAntes').replace('CurUnit->CalculateWindowMask(', 'VentanaAntes(CurUnit, ')
c = c.replace('#include "GPU2D_Soft.h"', '')
g = original('GPU2D.cpp')
v = g[g.index('void Unit::CalculateWindowMask('):g.index('\nvoid Unit::GetBGVRAM')]
v = v.replace('void Unit::CalculateWindowMask(', 'static void VentanaAntes(Unit* u, ')
v = re.sub(r'\b(WinCnt|DispCnt|Win[01]Coords|Win[01]Active)\b', r'u->\1', v)
c = c.replace('namespace GPU2D\n{', 'namespace GPU2D\n{\n' + clase + v, 1)
PRUEBA = r'''
using namespace GPU2D;
namespace GPU { void ResetVRAMCache(); }
static u32 s_r = 1;
static u32 azar() { s_r ^= s_r << 13; s_r ^= s_r >> 17; s_r ^= s_r << 5; return s_r; }



extern "C" EMSCRIPTEN_KEEPALIVE int prueba2d(u32 semilla, int casos)
{
    static SoftRenderer nuevo; static SoftAntes antes;
    static u32 fa[2][256*192], fb[2][256*192];
    nuevo.SetFramebuffer(fa[0], fa[1]); antes.SetFramebuffer(fb[0], fb[1]);
    s_r = semilla | 1;
    int malos = 0;
    u8* vr[] = { GPU::VRAM_A, GPU::VRAM_B, GPU::VRAM_C, GPU::VRAM_D };
    for (int c = 0; c < casos; c++)
    {
        const int estilo = azar() % 4;
        for (int b = 0; b < 4; b++) for (int i = 0; i < 0x20000; i += 4) { u32 v = azar(); if (estilo & 1) v &= azar(); if (i & 0x40 && estilo & 2) v = 0; *(u32*)&vr[b][i] = v; }
        for (int i = 0; i < 2048; i += 4) *(u32*)&GPU::Palette[i] = azar();
        for (int i = 0; i < 2048; i += 4) { *(u32*)&GPU::OAM[i] = azar(); if (azar() % 3 == 0) *(u16*)&GPU::OAM[i] &= ~0x0300; }
        GPU::ResetVRAMCache();
        for (int i = 0; i < 32; i++) GPU::VRAMMap_ABG[i] = 1 << (azar() & 1);
        for (int i = 0; i < 16; i++) GPU::VRAMMap_AOBJ[i] = 2;
        for (int i = 0; i < 8; i++) { GPU::VRAMMap_BBG[i] = 4; GPU::VRAMMap_BOBJ[i] = 8; }
        for (int i = 0; i < 4; i++) GPU::VRAMMap_ABGExtPal[i] = GPU::VRAMMap_BBGExtPal[i] = 0;
        for (int y = 0; y < 192; y++) for (int i = 0; i < 256; i++) GPU3D::GetLine(y)[i] = (azar() & 0x3F3F3F) | ((azar() & 3) ? (azar() & 0x1F) << 24 : 0);
        for (int n = 0; n < 2; n++)
        {
            Unit& u = n ? GPU::GPU2D_B : GPU::GPU2D_A;
            u.Enabled = true; u.CaptureLatch = false; u.CaptureCnt = 0;
            for (int l = 0; l < 192; l++)
            {
                if (l == 0 || azar() % 16 == 0)
                {
                    u.DispCnt = (azar() & ~0x00030080) | 0x00011000; if (azar() & 1) u.DispCnt &= ~0x7; if (azar() & 1) u.DispCnt &= ~0xE000; if (n) u.DispCnt &= ~8; if (azar() & 1) u.DispCnt |= 0x1F00;
                    if (azar() % 4 == 0) u.DispCnt ^= 0x80000000;
                    for (int k = 0; k < 4; k++) { u.BGCnt[k] = azar(); if (azar() % 3) u.BGCnt[k] &= ~0x40; u.BGXPos[k] = azar(); u.BGYPos[k] = azar(); u.WinCnt[k] = azar() | ((azar() & 1) ? 0x3F : 0); }
                    for (int k = 0; k < 2; k++) { u.BGXRefInternal[k] = (s32)(azar() << 12) >> 12; u.BGYRefInternal[k] = (s32)(azar() << 12) >> 12; u.BGRotA[k] = azar(); u.BGRotB[k] = azar(); u.BGRotC[k] = azar(); u.BGRotD[k] = azar(); u.BGMosaicSize[k] = azar() & 15; u.OBJMosaicSize[k] = azar() & 15; if (azar() & 1) u.BGMosaicSize[k] = u.OBJMosaicSize[k] = 0; }
                    for (int k = 0; k < 4; k++) { u.Win0Coords[k] = azar(); u.Win1Coords[k] = azar(); if (azar() % 5 == 0) u.Win0Coords[1] = u.Win0Coords[0]; }
                    u.Win0Active = azar() & 3; u.Win1Active = azar() & 3;
                    u.BlendCnt = azar(); if (azar() % 3 == 0) u.BlendCnt |= 0x3F3F; if (azar() % 4 == 0) u.BlendCnt &= 0xFF;
                    u.EVA = azar() % 17; u.EVB = azar() % 17; u.EVY = azar() % 17;
                    u.MasterBrightness = azar() % 3 ? 0 : azar();
                }
                GPU::VCount = l;
                alignas(16) static u8 sb[sizeof(Unit)], db[sizeof(Unit)]; memcpy(sb, (void*)&u, sizeof u); Unit& d = *(Unit*)db;
                nuevo.DrawSprites(l, &u); nuevo.DrawScanline(l, &u); memcpy(db, (void*)&u, sizeof u); memcpy((void*)&u, sb, sizeof u);
                antes.DrawSprites(l, &u); antes.DrawScanline(l, &u);
                bool mal = memcmp(&fa[n][l*256], &fb[n][l*256], 1024) != 0 || d.Win0Active != u.Win0Active || d.Win1Active != u.Win1Active || d.BGMosaicY != u.BGMosaicY || memcmp(d.BGXRefInternal, u.BGXRefInternal, 8);
                static int total, vivas; total++; int dist = 0; for (int x = 1; x < 256; x++) dist += fa[n][l*256+x] != fa[n][l*256+x-1]; vivas += dist > 40; if (total % 6144 == 0) EM_ASM({ console.log("lineas con dibujo", $0, "de", $1); }, vivas, total);
                if (mal) { if (malos++ < 5) { int x = 0; while (x < 256 && fa[n][l*256+x] == fb[n][l*256+x]) x++; EM_ASM({ console.log("mal caso", $0, "unidad", $1, "linea", $2, "x", $3, ($4>>>0).toString(16), ($5>>>0).toString(16), "disp", ($6>>>0).toString(16), "bld", $7.toString(16)); }, c, n, l, x, fa[n][l*256+(x&255)], fb[n][l*256+(x&255)], u.DispCnt, u.BlendCnt); } }
            }
        }
    }
    return malos;
}
'''
open(SALIDA, 'w').write('#include "GPU2D_Soft.h"\n#include <string.h>\n#include <stdio.h>\n#include <emscripten.h>\n' + c + PRUEBA)
