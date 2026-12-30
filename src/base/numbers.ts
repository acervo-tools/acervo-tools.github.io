export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))

/** From 0 to 1, starting and stopping gently. */
export const ease = (u: number): number => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2)
