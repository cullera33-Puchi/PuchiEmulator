/**
 * El dibujo de un núcleo con WebGL en otro hilo (v0.202.0, petición del usuario para la Nintendo 3DS): la lista de órdenes y la
 * memoria por la que pasan. El núcleo dibuja en un contexto de WebGL que solo las apunta (`glAparte.ts`) y otro hilo las hace en
 * uno de verdad (`glAparte.worker.ts`), así que el juego no espera a la tarjeta gráfica.
 *
 * Cada orden es una palabra (qué orden y cuántas palabras ocupa) y sus datos, según su letra: `i`, un entero (o sí o no); `f`,
 * con decimales; `o`, un objeto de WebGL, por su número (0, ninguno); `s`, un texto; `d`, datos (`TIPOS`); y `l`, una lista de enteros.
 */
export const PALABRAS = 1 << 22
export const MASCARA = PALABRAS - 1
/** Lo que cabe en una respuesta: la imagen de una zona más grande se pide por franjas */
export const BYTES_RESPUESTA = 1 << 21
export const BYTES_CONTROL = 1 << 17

/** Sitios de la memoria de control: enteros de 32 bits */
/** `perdido`: 1, el iPhone ha retirado la tarjeta gráfica; 2, el hilo ha fallado */
export const C = { escrito: 0, leido: 1, dormido: 2, respuesta: 3, enviadas: 4, perdido: 5, largo: 6 } as const
/** Desde aquí, un byte por programa: 0, sin acabar; 1, listo; 2, no enlaza */
export const ESTADOS = 1 << 16
/** Medidas, en números de 64 bits desde este byte */
export const MEDIDAS = 256
export const M = { msOrdenes: 0, msEnvio: 1, ordenes: 2, imagenes: 3, msMayor: 4, vueltas: 5 } as const

/** Las que no son de WebGL */
export const SALTO = 0
export const PROPIAS = ['SALTO', 'LIENZO', 'CONTEXTO', 'PRESENTA', 'LLAMA', 'FICHA', 'LEE', 'LEEBUFER', 'UBICA', 'CREA', 'FIN', 'bufferDataTam', 'texImage2DDesde', 'texSubImage2DDesde', 'texImage3DDesde', 'texSubImage3DDesde', 'readPixelsA', 'BORRA'] as const
export const FIRMAS_PROPIAS = ['', 'ii', 's', 'iiii', 's', 'o', 'iiiiii', 'iii', 'oos', 'oii', '', 'iii', 'iiiiiiiii', 'iiiiiiiii', 'iiiiiiiiii', 'iiiiiiiiiii', 'iiiiiii', 'oi']

export const DE_WEBGL: [string, string][] = [
  ['activeTexture', 'i'], ['attachShader', 'oo'], ['bindAttribLocation', 'ois'], ['bindBuffer', 'io'], ['bindBufferBase', 'iio'], ['bindBufferRange', 'iioii'],
  ['bindFramebuffer', 'io'], ['bindRenderbuffer', 'io'], ['bindSampler', 'io'], ['bindTexture', 'io'], ['bindVertexArray', 'o'], ['blendColor', 'ffff'],
  ['blendEquation', 'i'], ['blendEquationSeparate', 'ii'], ['blendFunc', 'ii'], ['blendFuncSeparate', 'iiii'], ['blitFramebuffer', 'iiiiiiiiii'],
  ['bufferData', 'iid'], ['bufferSubData', 'iid'], ['clear', 'i'], ['clearBufferfi', 'iifi'], ['clearBufferfv', 'iid'], ['clearBufferiv', 'iid'], ['clearBufferuiv', 'iid'],
  ['clearColor', 'ffff'], ['clearDepth', 'f'], ['clearStencil', 'i'], ['colorMask', 'iiii'], ['compileShader', 'o'], ['copyBufferSubData', 'iiiii'],
  ['copyTexImage2D', 'iiiiiiii'], ['copyTexSubImage2D', 'iiiiiiii'], ['copyTexSubImage3D', 'iiiiiiiii'], ['cullFace', 'i'], ['depthFunc', 'i'], ['depthMask', 'i'],
  ['depthRange', 'ff'], ['detachShader', 'oo'], ['disable', 'i'], ['disableVertexAttribArray', 'i'], ['drawArrays', 'iii'], ['drawArraysInstanced', 'iiii'],
  ['drawBuffers', 'l'], ['drawElements', 'iiii'], ['drawElementsInstanced', 'iiiii'], ['drawRangeElements', 'iiiiii'], ['enable', 'i'], ['enableVertexAttribArray', 'i'],
  ['finish', ''], ['flush', ''], ['framebufferRenderbuffer', 'iiio'], ['framebufferTexture2D', 'iiioi'], ['framebufferTextureLayer', 'iioii'], ['frontFace', 'i'],
  ['generateMipmap', 'i'], ['hint', 'ii'], ['invalidateFramebuffer', 'il'], ['invalidateSubFramebuffer', 'iliiii'], ['lineWidth', 'f'], ['linkProgram', 'o'],
  ['pixelStorei', 'ii'], ['polygonOffset', 'ff'], ['readBuffer', 'i'], ['renderbufferStorage', 'iiii'], ['renderbufferStorageMultisample', 'iiiii'], ['sampleCoverage', 'fi'],
  ['samplerParameterf', 'oif'], ['samplerParameteri', 'oii'], ['scissor', 'iiii'], ['shaderSource', 'os'], ['stencilFunc', 'iii'], ['stencilFuncSeparate', 'iiii'],
  ['stencilMask', 'i'], ['stencilMaskSeparate', 'ii'], ['stencilOp', 'iii'], ['stencilOpSeparate', 'iiii'], ['texImage2D', 'iiiiiiiid'], ['texImage3D', 'iiiiiiiiid'],
  ['texParameterf', 'iif'], ['texParameteri', 'iii'], ['texStorage2D', 'iiiii'], ['texStorage3D', 'iiiiii'], ['texSubImage2D', 'iiiiiiiid'], ['texSubImage3D', 'iiiiiiiiiid'],
  ['compressedTexImage2D', 'iiiiiid'], ['compressedTexSubImage2D', 'iiiiiiid'],
  ['uniform1f', 'of'], ['uniform2f', 'off'], ['uniform3f', 'offf'], ['uniform4f', 'offff'], ['uniform1i', 'oi'], ['uniform2i', 'oii'], ['uniform3i', 'oiii'], ['uniform4i', 'oiiii'],
  ['uniform1ui', 'oi'], ['uniform2ui', 'oii'], ['uniform3ui', 'oiii'], ['uniform4ui', 'oiiii'],
  ['uniform1fv', 'od'], ['uniform2fv', 'od'], ['uniform3fv', 'od'], ['uniform4fv', 'od'], ['uniform1iv', 'od'], ['uniform2iv', 'od'], ['uniform3iv', 'od'], ['uniform4iv', 'od'],
  ['uniform1uiv', 'od'], ['uniform2uiv', 'od'], ['uniform3uiv', 'od'], ['uniform4uiv', 'od'],
  ['uniformMatrix2fv', 'oid'], ['uniformMatrix3fv', 'oid'], ['uniformMatrix4fv', 'oid'], ['uniformMatrix2x3fv', 'oid'], ['uniformMatrix2x4fv', 'oid'], ['uniformMatrix3x2fv', 'oid'],
  ['uniformMatrix3x4fv', 'oid'], ['uniformMatrix4x2fv', 'oid'], ['uniformMatrix4x3fv', 'oid'], ['uniformBlockBinding', 'oii'], ['useProgram', 'o'], ['validateProgram', 'o'],
  ['vertexAttrib1f', 'if'], ['vertexAttrib2f', 'iff'], ['vertexAttrib3f', 'ifff'], ['vertexAttrib4f', 'iffff'], ['vertexAttribDivisor', 'ii'], ['vertexAttribI4i', 'iiiii'],
  ['vertexAttribI4ui', 'iiiii'], ['vertexAttribIPointer', 'iiiii'], ['vertexAttribPointer', 'iiiiii'], ['viewport', 'iiii'],
]

const NOMBRES = [...PROPIAS, ...DE_WEBGL.map(([n]) => n)] as string[]
export const orden = (nombre: string): number => {
  const i = NOMBRES.indexOf(nombre)
  if (i < 0) throw new Error(`Orden de WebGL sin apuntar: ${nombre}`)
  return i
}

/** Los objetos de WebGL, en el orden en que se piden con `CREA` */
export const CLASES = ['Buffer', 'Framebuffer', 'Renderbuffer', 'Texture', 'VertexArray', 'Sampler', 'Program', 'Shader', 'Query'] as const

export const TIPOS = [Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Uint8ClampedArray] as const

/** Lo que dice el hilo de su contexto nada más crearlo: lo que se pregunta siempre no necesita ir y volver */
export interface Presentacion {
  extensiones: string[]
  parametros: Record<number, unknown>
}

/** Lo que hay que saber de un programa ya enlazado, de una vez */
export interface FichaPrograma {
  uniformes: { nombre: string; tipo: number; n: number; esta: boolean; bloque: number }[]
  bloques: { nombre: string; bytes: number }[]
  atributos: { nombre: string; tipo: number; n: number; donde: number }[]
}

/** Las extensiones que se usan: con funciones propias, ninguna */
export const EXTENSIONES = [
  'KHR_parallel_shader_compile', 'EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'EXT_float_blend', 'OES_texture_float_linear', 'OES_texture_half_float_linear',
  'EXT_texture_filter_anisotropic', 'WEBGL_compressed_texture_etc', 'WEBGL_compressed_texture_astc', 'WEBGL_compressed_texture_s3tc', 'EXT_texture_compression_bptc', 'WEBGL_lose_context',
]

export const COMPLETO = 0x91b1
export const ENLAZADO = 0x8b82

const COMPONENTES: Record<number, number> = { 0x1903: 1, 0x8d94: 1, 0x8227: 2, 0x8228: 2, 0x1907: 3, 0x8d98: 3, 0x1908: 4, 0x8d99: 4, 0x1909: 1, 0x190a: 2, 0x1906: 1, 0x1902: 1, 0x84f9: 1 }
const TAMANOS: Record<number, number> = { 0x1400: 1, 0x1401: 1, 0x1402: 2, 0x1403: 2, 0x140b: 2, 0x1404: 4, 0x1405: 4, 0x1406: 4 }
const JUNTOS: Record<number, number> = { 0x8363: 2, 0x8033: 2, 0x8034: 2, 0x8368: 4, 0x8c3b: 4, 0x8c3e: 4, 0x84fa: 4, 0x8dad: 8 }

/** Bytes de un punto con ese formato y ese tipo */
export function bytesPunto(formato: number, tipo: number): number {
  return JUNTOS[tipo] ?? (COMPONENTES[formato] ?? 4) * (TAMANOS[tipo] ?? 1)
}

/** Cómo están puestos los puntos en la memoria (`pixelStorei`) */
export interface Empaquetado {
  alineado: number
  ancho: number
  alto: number
  saltaPuntos: number
  saltaFilas: number
  saltaCapas: number
}

/** Los bytes que lee WebGL para una imagen de esa medida, desde el principio de los datos hasta su último punto */
export function bytesImagen(e: Empaquetado, w: number, h: number, capas: number, formato: number, tipo: number): number {
  if (!w || !h || !capas) return 0
  const punto = bytesPunto(formato, tipo)
  const fila = Math.ceil(((e.ancho || w) * punto) / e.alineado) * e.alineado
  const capa = fila * (e.alto || h)
  return (e.saltaCapas + capas - 1) * capa + (e.saltaFilas + h - 1) * fila + (e.saltaPuntos + w) * punto
}
