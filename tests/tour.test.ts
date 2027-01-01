import { describe, expect, test } from 'vitest'
import { RED_BEAN } from '../src/grain/species.ts'
import { Game } from '../src/game/logic.ts'
import { AT, Tour, type Gesture } from '../src/game/tour.ts'

const fresh = () => new Game({ total: 90, beans: 24, seed: 7 })

/** What the page would do with each gesture, in one go. */
function perform(game: Game, gesture: Gesture): void {
  const one = () => game.move(game.grains.find((g) => g.species === RED_BEAN && g.place === 'tray')!.id, game.memory?.destination ?? 'left')
  const gestures: Record<Gesture, () => void> = {
    learn: () => game.choose('learn'),
    assist: () => game.choose('assist'),
    delegate: () => game.choose('delegate'),
    'move one': one,
    'move the ones brought': () => [...game.brought].forEach((id) => game.move(id, game.memory!.destination)),
    authorise: () => {
      if (game.task.phase === 'question') return game.answer('left')
      game.authorise()
      while (game.next() !== null);
    },
    'next pile': () => game.nextPile(),
  }
  gestures[gesture]()
}

/** Scrolls down to a point, performs each gesture as it comes due and returns them all. */
function scrollDown(game: Game, tour: Tour, to: number, from = 0): Gesture[] {
  const given: Gesture[] = []
  for (let p = from; p <= to + 1e-9; p += 0.01) {
    for (let g = tour.due(p); g; g = tour.due(p)) {
      given.push(g)
      perform(game, g)
      if (given.length > 40) throw new Error(`Never ends: ${given.join(', ')}`)
    }
  }
  return given
}

describe('scrolling down plays the whole tour', () => {
  test('goes through the three ways, sorts all twenty-four, and with another pile it remembers', () => {
    const game = fresh()
    const tour = new Tour(game)
    expect(scrollDown(game, tour, 1)).toEqual(['learn', 'move one', 'move one', 'move one', 'assist', 'move one', 'move the ones brought', 'delegate', 'authorise', 'next pile', 'authorise'])
    expect(game.round).toBe(2)
    expect(game.finished).toBe(true)
    expect(game.memory).toEqual({ destination: 'left', origin: 'seen' })
    expect(tour.due(1)).toBeNull()
  })

  test('without scrolling nothing happens, and each way starts where it says', () => {
    const game = fresh()
    const tour = new Tour(game)
    expect(tour.due(0)).toBeNull()
    scrollDown(game, tour, AT.assist - 0.005)
    expect(game.mode).toBe('learn')
    scrollDown(game, tour, AT.assist + 0.005, AT.assist)
    expect(game.mode).toBe('assist')
    scrollDown(game, tour, AT.delegate + 0.005, AT.delegate)
    expect(game.mode).toBe('delegate')
  })

  test('jumping all the way down gives the same steps, one after the other', () => {
    const [a, b] = [fresh(), fresh()]
    expect(scrollDown(a, new Tour(a), 1, 1)).toEqual(scrollDown(b, new Tour(b), 1))
  })
})

describe('those who play on their own', () => {
  test('what they have already done is not repeated', () => {
    const game = fresh()
    const tour = new Tour(game)
    game.choose('learn')
    perform(game, 'move one')
    perform(game, 'move one')
    expect(scrollDown(game, tour, 0.3)).toEqual(['move one'])
  })

  test('if they choose “Do it for me” straight away, the other two are skipped, and it asks where', () => {
    const game = fresh()
    const tour = new Tour(game)
    game.choose('delegate')
    expect(scrollDown(game, tour, 0.7)).toEqual(['authorise', 'authorise'])
    expect(game.finished).toBe(true)
  })

  test('if they go back to an earlier way, nobody takes them out of it until they scroll on', () => {
    const game = fresh()
    const tour = new Tour(game)
    scrollDown(game, tour, 0.5)
    game.choose('learn')
    expect(tour.due(0.5)).toBeNull()
    expect(tour.due(AT.delegate)).toBe('delegate')
  })

  test('if they change the way with the plan on show, scrolling on delegates again instead of getting stuck', () => {
    const game = fresh()
    const tour = new Tour(game)
    scrollDown(game, tour, AT.delegate + 0.01)
    game.choose('assist')
    expect(scrollDown(game, tour, 0.7, 0.6)).toEqual(['delegate', 'authorise'])
  })

  test('a “No” is respected, so scrolling on does not authorise it, and then the next pile falls', () => {
    const game = fresh()
    const tour = new Tour(game)
    scrollDown(game, tour, AT.delegate + 0.01)
    game.refuse()
    expect(scrollDown(game, tour, 0.7, 0.6)).toEqual([])
    expect(game.task.phase).toBe('refused')
    expect(scrollDown(game, tour, 0.8, 0.7)).toEqual(['next pile'])
    game.refuse()
    expect(scrollDown(game, tour, 1, 0.8)).toEqual([])
  })

  test('if they have already sorted them all by hand, it does not wait to move any', () => {
    const game = fresh()
    const tour = new Tour(game)
    game.choose('learn')
    for (let k = 0; k < 24; k++) perform(game, 'move one')
    expect(scrollDown(game, tour, 0.8)).toEqual(['assist', 'delegate', 'next pile'])
  })

  test.each([
    ['you return to the tray what you had moved', 0.35, (game: Game) => {
      const g = game.grains.find((o) => o.species !== RED_BEAN)!
      game.move(g.id, 'right')
      game.move(g.id, 'tray')
    }],
    ['you go back to “Teach me” and then to “Help me” again', 0.42, (game: Game) => {
      game.choose('learn')
      game.choose('assist')
    }],
  ] as const)('if in “Help me” %s, the tour does not come to a halt', (_, point, action) => {
    const game = fresh()
    const tour = new Tour(game)
    scrollDown(game, tour, point)
    action(game)
    scrollDown(game, tour, 1, point)
    expect(game.round).toBe(2)
    expect(game.finished).toBe(true)
  })

  test('if in “Help me” you move something else, scrolling down only takes beans', () => {
    const game = fresh()
    const tour = new Tour(game)
    scrollDown(game, tour, 0.35)
    game.move(game.grains.find((g) => g.species !== RED_BEAN)!.id, 'right')
    expect(game.brought.length).toBeGreaterThan(0)
    scrollDown(game, tour, 0.5, 0.35)
    expect(game.grains.filter((g) => g.species !== RED_BEAN && g.place !== 'tray')).toHaveLength(1)
    expect(game.mistake()).toBeNull()
  })

  test('when starting over, the tour starts over too', () => {
    const game = fresh()
    const tour = new Tour(game)
    scrollDown(game, tour, 1)
    game.reset()
    tour.reset()
    expect(scrollDown(game, tour, 0.1)).toEqual(['learn'])
  })
})
