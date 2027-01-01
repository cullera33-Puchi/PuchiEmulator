// Lo de public que necesita la app dentro del programa de Windows: todo menos los emuladores y el propio programa
import { cpSync, readdirSync } from 'node:fs'

for (const n of readdirSync('public')) if (!['nucleos', 'windows', 'pruebas'].includes(n)) cpSync(`public/${n}`, `windows/app/${n}`, { recursive: true })
