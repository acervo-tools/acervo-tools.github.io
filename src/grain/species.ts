/**
 * The six pulses and cereals. The order is the index that travels to the graphics card. In the Caletre
 * application, each one also stands for a kind of memory.
 */
export interface Species {
  /** Collision radius relative to the base radius of the scene. */
  radius: number
  /** With 0 it rolls like a ball and with 1 it lies down like a bean. */
  elongation: number
  /** Collision radius in the units of the 3D model, which sets the scale of the drawing. */
  unit: number
  color: string
  light: string
  dark: string
  /** How much the lightness changes from one grain to another. */
  variation: number
  /** Strength and sharpness of the gloss. */
  gloss: number
  polish: number
}

export const MAIZE = 0
export const PEA = 1
export const RED_BEAN = 2
export const CHICKPEA = 3
export const LENTIL = 4
export const BLACK_BEAN = 5

export const SPECIES: readonly Species[] = [
  { radius: 1.0, elongation: 0.5, unit: 0.64, color: '#F2B91C', light: '#FCEBB9', dark: '#B5730C', variation: 0.5, gloss: 0.42, polish: 0.5 }, // maize
  { radius: 0.94, elongation: 0, unit: 0.78, color: '#74A331', light: '#B4CF78', dark: '#46701C', variation: 0.6, gloss: 0.36, polish: 0.5 }, // pea
  { radius: 1.2, elongation: 1, unit: 0.66, color: '#A01D2D', light: '#F3E6D8', dark: '#560C18', variation: 0.35, gloss: 0.72, polish: 0.82 }, // red bean
  { radius: 1.12, elongation: 0.25, unit: 0.78, color: '#DDB27A', light: '#F0D6AC', dark: '#9C6B38', variation: 0.7, gloss: 0.16, polish: 0.2 }, // chickpea
  { radius: 0.84, elongation: 0.7, unit: 0.74, color: '#B8602B', light: '#DB9A5E', dark: '#64300F', variation: 0.9, gloss: 0.3, polish: 0.5 }, // lentil
  { radius: 1.0, elongation: 0.85, unit: 0.68, color: '#251E2B', light: '#EFEAEC', dark: '#0D0911', variation: 0.12, gloss: 0.86, polish: 0.9 }, // black bean
]

/** Shares out a mix. Returns a species according to the random number it is given. */
export function pickSpecies(weights: readonly number[], u: number): number {
  let total = 0
  for (const p of weights) total += p
  let v = u * total
  for (let i = 0; i < weights.length; i++) {
    v -= weights[i]!
    if (v < 0) return i
  }
  return weights.length - 1
}
