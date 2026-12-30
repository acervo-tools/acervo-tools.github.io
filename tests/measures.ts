import type { Measures } from '../src/thread/route.ts'

/** What the Hebra scene measures in four windows. */
export const MEASURES = {
  'on a large screen': { width: 2995, floor: 1130, radius: 11, centres: [813, 2167] },
  'on a laptop': { width: 1440, floor: 580, radius: 9.5, centres: [235, 1192] },
  'on a tablet': { width: 768, floor: 760, radius: 5.07, centres: [105, 650] },
  'on a phone': { width: 390, floor: 540, radius: 5, centres: [98, 277] },
} satisfies Record<string, Measures>
