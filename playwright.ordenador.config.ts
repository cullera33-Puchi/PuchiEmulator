/** La app del ordenador (v0.222.0), con su programa de verdad y un emulador de mentira: `npm run e2e:ordenador` */
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/ordenador',
  testMatch: '**/*.e2e.ts',
  timeout: 90_000,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  // La pantalla de la ROG Ally (1920 x 1080) como la abre el programa: escala de 2,4 (`escalaDe`)
  use: { browserName: 'chromium', channel: process.env.CANAL, viewport: { width: 800, height: 450 }, deviceScaleFactor: 2.4, actionTimeout: 10_000, trace: 'off', reducedMotion: 'reduce' },
  // La del iPhone, para probar los dos a la vez (npm run build antes)
  webServer: { command: 'npx vite preview --port 4199 --strictPort', port: 4199, reuseExistingServer: !process.env.CI },
})
