/**
 * Pruebas de navegador (npm run build y después npm run e2e): la app compilada en un iPhone simulado
 * con Chromium, en vertical y en horizontal. En GitHub se ejecutan antes de publicar.
 *
 * Desde la v0.41.0, también con WebKit, el motor de Safari (npm run e2e:webkit; en GitHub, en su propio
 * flujo, `webkit.yml`). Es el WebKit de Linux, no el Safari del iPhone, pero comparte el motor: lo que
 * falla aquí y no en Chromium suele fallar también en el iPhone.
 */
import { defineConfig, devices } from '@playwright/test'

/** Otro puerto para probar a la vez dos copias del repositorio en la misma máquina */
const PUERTO = Number(process.env.PUERTO ?? 4173)

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000,
  // Cada prueba por separado, para repartirlas entre varias máquinas en GitHub (--shard, publicar.yml);
  // en cada máquina, una detrás de otra, como antes: varias a la vez con WebGL por software se
  // estorban en las pruebas que miden tiempos
  fullyParallel: true,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['iPhone 13'],
    baseURL: `http://localhost:${PUERTO}`,
    trace: 'off',
    // Sin animaciones de navegación (dos pantallas a la vez durante medio segundo); la prueba
    // «transiciones» las activa para comprobarlas
    reducedMotion: 'reduce',
  },
  projects: [
    {
      name: 'chromium',
      // WebGL por software en el navegador sin tarjeta gráfica (Nintendo 64 dibuja con WebGL 2)
      use: { browserName: 'chromium', launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
    },
    // Con más intentos (v0.230.0): a su hilo de composición, que es propio del WebKit de Linux y no está en el iPhone, le da por
    // caerse de vez en cuando al abrir un juego, y la página se va con él
    { name: 'webkit', retries: process.env.CI ? 3 : 0, use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: `npx vite preview --port ${PUERTO} --strictPort`,
    port: PUERTO,
    reuseExistingServer: !process.env.CI,
  },
})
