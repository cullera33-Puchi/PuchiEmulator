import { describe, expect, it } from 'vitest'
import { conLibCrypt } from './libcrypt'

describe('LibCrypt (v0.51.5)', () => {
  it('reconoce los discos protegidos por su código, como el núcleo', () => {
    // Final Fantasy IX en español, discos 1 y 4
    expect(conLibCrypt('SLES02969')).toBe(true)
    expect(conLibCrypt('SLES32969')).toBe(true)
    // Final Fantasy VII en español y uno americano: sin protección
    expect(conLibCrypt('SCES00900')).toBe(false)
    expect(conLibCrypt('SLUS00662')).toBe(false)
    expect(conLibCrypt('')).toBe(false)
    expect(conLibCrypt(undefined)).toBe(false)
  })
})
