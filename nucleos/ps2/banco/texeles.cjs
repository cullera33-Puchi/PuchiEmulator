// node texeles.cjs <carpeta del banco> [semilla] [subidas]: las subidas a la memoria de la GS, comparadas con las de Play!
const dir = require('path').resolve(process.argv[2])
require(dir + '/banco.js')({ locateFile: (f) => dir + '/' + f, printErr: () => {} }).then((M) => {
  M._b_crear()
  const mal = M._b_texeles(+(process.argv[3] || 1), +(process.argv[4] || 2000))
  console.log(mal ? mal + ' distintas' : 'BIEN')
  process.exit(mal ? 1 : 0)
})
