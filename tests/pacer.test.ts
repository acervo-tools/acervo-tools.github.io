import { describe, expect, test } from 'vitest'
import { Pacer } from '../src/base/pacer.ts'

/**
 * What goes by between one refresh and the next on a screen at `hz`, over `seconds`. `drops` says how many it
 * misses.
 */
function gaps(hz: number, seconds: number, drops: (k: number) => number = () => 0): number[] {
  const out: number[] = []
  for (let t = 0; t < seconds * 1000 - 1e-6; t += out.at(-1)!) out.push((1000 / hz) * (1 + drops(out.length)))
  return out
}

/** Something starts to move. */
function startedPacer(pacer = new Pacer()): Pacer {
  pacer.due(0)
  return pacer
}

/** At which milliseconds it paints. */
function painted(pacer: Pacer, intervals: readonly number[]): number[] {
  let t = 0
  return intervals.map((gap) => ((t += gap), pacer.due(gap) ? t : -1)).filter((t) => t >= 0)
}

describe('Pacer', () => {
  test.each([60, 120, 144])('at %i per second, if it makes every refresh, it paints on all of them', (hz) => {
    expect(painted(startedPacer(), gaps(hz, 2))).toHaveLength(hz * 2)
  })

  test('a single hitch, or missing one in ten, does not make it slow down', () => {
    const intervals = gaps(120, 2, (k) => (k === 4 ? 7 : k % 10 === 9 ? 1 : 0))
    expect(painted(startedPacer(), intervals)).toHaveLength(intervals.length)
  })

  test('if it misses many, it paints every other one, which is fewer but at a steady beat', () => {
    const pacer = startedPacer()
    painted(pacer, gaps(120, 0.5, (k) => (k % 5 < 2 ? 1 : 0)))
    // With half the work, the computer makes it in time again.
    const after = painted(pacer, gaps(120, 1))
    expect(after).toHaveLength(60)
    for (const [k, t] of after.slice(1).entries()) expect(t - after[k]!).toBeCloseTo(1000 / 60)
  })

  test('at 60 per second there is nothing to save and it always paints, however many it misses', () => {
    const intervals = gaps(60, 2, (k) => (k % 2 ? 2 : 0))
    expect(painted(startedPacer(), intervals)).toHaveLength(intervals.length)
  })

  test('the next time something moves, it tries all of them again', () => {
    const pacer = startedPacer()
    painted(pacer, gaps(120, 1, (k) => (k % 2 ? 2 : 0)))
    expect(painted(startedPacer(pacer), gaps(120, 1))).toHaveLength(120)
  })
})
