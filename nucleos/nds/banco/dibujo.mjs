// node dibujo.mjs <núcleo con _prueba2d> <rom.nds> [semillas] [casos]: el dibujo en 2D nuevo contra el de melonDS (dibujo.py)
const [, yo, carpeta, rom, semillas = '4', casos = '4'] = process.argv
process.argv = [process.argv[0], yo, carpeta, rom, '2', '0', '1']
const { m } = await import('./banco.mjs')
let malas = 0
for (let s = 1; s <= +semillas; s++) malas += m._prueba2d(s * 7919 + 13, +casos)
console.log(malas ? `MAL ${malas}` : 'BIEN', semillas * casos * 384, 'líneas')
