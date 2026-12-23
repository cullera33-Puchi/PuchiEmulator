// node paquetes.cjs <carpeta del banco> [semilla] [vueltas]: lo que se manda al dibujo (UNPACK y paquetes del GIF) por los
// atajos de la app y por el camino de Play!, que tienen que dejar lo mismo
const dir = require('path').resolve(process.argv[2])
require(dir + '/banco.js')({ locateFile: (f) => dir + '/' + f, printErr: () => {} }).then((M) => {
  M._b_crear()
  const mal = M._b_paquetes(+(process.argv[3] || 1), +(process.argv[4] || 20000))
  console.log(mal ? mal + ' distintos' : 'BIEN')
  process.exit(mal ? 1 : 0)
})
