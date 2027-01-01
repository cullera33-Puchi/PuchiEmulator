/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

// El código traducido de la GameCube que queda guardado en el iPhone vale mientras no cambie nada de lo que lo hace
// (v0.107.0): así una versión que no toca la GameCube no obliga a traducir los juegos otra vez
const LO_QUE_TRADUCE_GC = [
  'public/nucleos/traductor-gc.js',
  'public/nucleos/dolphin.wasm',
  'public/nucleos/dolphin2h.wasm',
  'src/emulador/traductorGc.ts',
  'src/emulador/traductorGcAparte.ts',
  'src/emulador/traductorGc.worker.ts',
  'src/emulador/cacheGc.ts',
]
const versionTraduccionGc = LO_QUE_TRADUCE_GC.reduce((h, f) => h.update(readFileSync(new URL(f, import.meta.url))), createHash('sha256'))
  .digest('hex')
  .slice(0, 16)

// Nintendo 3DS (v0.202.0): lo traducido lleva direcciones de su núcleo, así que solo vale con el mismo
const versionNucleo3ds = createHash('sha256').update(readFileSync(new URL('public/nucleos/azahar.wasm', import.meta.url))).digest('hex').slice(0, 16)

// Ruta de publicación: en GitHub Pages, /<repositorio>/ (la pone el flujo de publicación); en local, /
const base = process.env.BASE_PATH ?? '/'

// El programa de Windows (v0.222.0) lleva dentro la misma app, sin los emuladores del iPhone ni service worker: la sirve él
export default defineConfig(({ mode }) => ({
  base,
  ...(mode === 'ordenador' ? { build: { outDir: 'windows/app', emptyOutDir: true, copyPublicDir: false } } : {}),
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __VERSION_TRADUCCION_GC__: JSON.stringify(versionTraduccionGc),
    __VERSION_NUCLEO_3DS__: JSON.stringify(versionNucleo3ds),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      disable: mode === 'ordenador',
      // La versión nueva espera a que se toque «Actualizar»: así nunca se corta una partida
      registerType: 'prompt',
      // Service worker propio (v0.60.0, src/sw.ts): el de siempre más las cabeceras que aíslan la app, para
      // que la PlayStation 2 pueda usar dos hilos
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      manifest: {
        name: 'PuchiEmulator',
        short_name: 'Emulador',
        description: 'Emulador de Game Boy, Game Boy Color, Game Boy Advance y Super Nintendo',
        lang: 'es',
        start_url: base,
        scope: base,
        id: base,
        display: 'standalone',
        orientation: 'any',
        background_color: '#000000',
        theme_color: '#000000',
        icons: [
          { src: 'icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icono-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        // Un script clásico, como el que se generaba antes (el service worker se registra sin type: 'module')
        rollupFormat: 'iife',
        // Toda la app, núcleos incluidos, queda en el iPhone para jugar sin conexión
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,wasm}'],
        // El programa de Windows no se guarda en el iPhone: se abre con conexión
        globIgnores: ['**/novedades.json', '**/windows/**'],
        // El de PSP, con sus fuentes de letra, pesa unos 21 MB (v0.88.0)
        maximumFileSizeToCacheInBytes: 24 * 1024 * 1024,
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
  },
}))
