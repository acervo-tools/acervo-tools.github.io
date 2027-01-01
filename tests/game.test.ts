import { describe, expect, test } from 'vitest'
import { RED_BEAN } from '../src/grain/species.ts'
import { Game, type Bowl, type Task } from '../src/game/logic.ts'

const fresh = () => new Game({ total: 90, beans: 24, seed: 7 })
const redBeans = (game: Game) => game.grains.filter((g) => g.species === RED_BEAN)
const at = (game: Game, place: 'tray' | Bowl) => redBeans(game).filter((g) => g.place === place).length
const move = (game: Game, n: number, to: Bowl) =>
  redBeans(game)
    .filter((g) => g.place === 'tray')
    .slice(0, n)
    .forEach((g) => game.move(g.id, to))
/** Authorises and lets Caletre move `n` grains. */
const carryOut = (game: Game, n = Infinity) => {
  game.authorise()
  let k = 0
  while (k < n && game.next() !== null) k++
}
/** How many are left, how many are done and where they go. */
const plan = (game: Game) => {
  const t = game.task as Extract<Task, { remaining: number[] }>
  return { phase: t.phase, remaining: t.remaining.length, done: t.done.length, destination: t.destination }
}

describe('the tray', () => {
  test('has ninety grains, twenty-four of them red beans, none sorted yet, and nobody has chosen how', () => {
    const game = fresh()
    expect(game.grains).toHaveLength(90)
    expect(redBeans(game)).toHaveLength(24)
    expect(game.grains.every((g) => g.place === 'tray')).toBe(true)
    expect(game.memory).toBeNull()
    expect(game.mode).toBeNull()
  })
})

describe('learn', () => {
  test('each red bean in a bowl scores, anything else does not, and it says so', () => {
    const game = fresh()
    game.choose('learn')
    move(game, 2, 'left')
    expect(game.score).toBe(2)
    expect(game.mistake()).toBeNull()
    const other = game.grains.find((g) => g.species !== RED_BEAN)!
    game.move(other.id, 'left')
    expect(game.mistake()).toMatch(/^That’s an? .+\. If you didn’t want it there, take it out\.$/)
    expect(game.score).toBe(2)
    game.move(other.id, 'tray')
    expect(game.mistake()).toBeNull()
  })

  test('the same bean taken back and forth counts once', () => {
    const game = fresh()
    game.choose('learn')
    const { id } = game.grains.find((g) => g.species === RED_BEAN)!
    for (const place of ['right', 'tray', 'right', 'left'] as const) game.move(id, place)
    expect(game.score).toBe(1)
  })

  test('Caletre moves nothing on its own', () => {
    const game = fresh()
    game.choose('learn')
    move(game, 1, 'left')
    expect(game.brought).toEqual([])
    expect(at(game, 'left')).toBe(1)
  })
})

describe('assist', () => {
  test('when one is moved, it brings the similar ones closer, without putting them in the bowl', () => {
    const game = fresh()
    game.choose('assist')
    move(game, 1, 'right')
    expect(game.brought).toHaveLength(4)
    for (const id of game.brought) {
      expect(game.grains[id]!.species).toBe(RED_BEAN)
      expect(game.grains[id]!.place).toBe('tray')
    }
  })

  test('it counts the ones moved this way, and choosing it again starts from zero', () => {
    const game = fresh()
    move(game, 2, 'right')
    game.choose('assist')
    expect(game.together).toBe(0)
    move(game, 3, 'right')
    expect(game.together).toBe(3)
    game.choose('assist')
    expect(game.together).toBe(0)
  })
})

describe('delegate', () => {
  test('without knowing where they go, it asks instead of guessing', () => {
    const game = fresh()
    game.choose('delegate')
    expect(game.task.phase).toBe('question')
    game.answer('left')
    expect(plan(game)).toEqual({ phase: 'plan', remaining: 24, done: 0, destination: 'left' })
  })

  test('nothing moves until it is authorised', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    expect(game.next()).toBeNull()
    expect(at(game, 'tray')).toBe(24)
  })

  test('“No” leaves everything where it was', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    game.refuse()
    expect(game.task.phase).toBe('refused')
    expect(game.next()).toBeNull()
    expect(at(game, 'tray')).toBe(24)
  })

  test('once authorised, it moves the red beans and only the red beans', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    carryOut(game)
    expect(at(game, 'left')).toBe(24)
    expect(game.grains.filter((g) => g.species !== RED_BEAN && g.place !== 'tray')).toEqual([])
    expect(plan(game)).toMatchObject({ phase: 'done', done: 24, remaining: 0 })
    expect(game.finished).toBe(true)
  })

  test('the plan counts only the ones left', () => {
    const game = fresh()
    move(game, 5, 'left')
    game.choose('delegate')
    expect(plan(game)).toMatchObject({ phase: 'plan', remaining: 19, destination: 'left' })
    carryOut(game)
    expect(plan(game)).toMatchObject({ phase: 'done', done: 19 })
    expect(at(game, 'left')).toBe(24)
  })

  test('if they are all in place already, it asks for no permission', () => {
    const game = fresh()
    move(game, 24, 'left')
    game.choose('delegate')
    expect(game.task).toEqual({ phase: 'nothing', destination: 'left' })
  })

  test('stopping halfway leaves the moved ones where they are and the rest untouched, and it can then go on with what is left', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    carryOut(game, 11)
    game.stop()
    expect(game.next()).toBeNull()
    expect(plan(game)).toMatchObject({ phase: 'stopped', done: 11, remaining: 13 })
    expect([at(game, 'left'), at(game, 'tray')]).toEqual([11, 13])
    game.makePlan()
    expect(plan(game)).toMatchObject({ phase: 'plan', remaining: 13 })
  })

  test('undoing returns each grain to the place it had, does not touch what you moved, and works only once', () => {
    const game = fresh()
    move(game, 5, 'left')
    const before = game.grains.map((g) => g.place)
    game.choose('delegate')
    carryOut(game)
    expect(game.undo()).toHaveLength(19)
    expect(game.grains.map((g) => g.place)).toEqual(before)
    expect(game.task.phase).toBe('undone')
    expect(game.undo()).toEqual([])
  })

  test('if you move one by hand with the plan on show, the plan is made again', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    move(game, 1, 'left')
    expect(plan(game)).toMatchObject({ phase: 'plan', remaining: 23 })
    carryOut(game, 10)
    game.stop()
    move(game, 1, 'left')
    expect(plan(game)).toMatchObject({ phase: 'stopped', remaining: 12, done: 10 })
  })

  describe('after stopping it', () => {
    const stopped = () => {
      const game = fresh()
      game.choose('delegate')
      game.answer('right')
      game.authorise()
      for (let k = 0; k < 7; k++) game.next()
      game.stop()
      return game
    }
    const outside = (game: Game) => game.grains.filter((g) => g.place !== 'tray').length
    const finishTask = (game: Game) => {
      game.authorise()
      while (game.next() !== null);
    }

    test('if you see the plan again and say no, what was already moved can still be undone', () => {
      const game = stopped()
      game.makePlan()
      game.refuse()
      expect(plan(game)).toMatchObject({ phase: 'stopped', done: 7, remaining: 17 })
      game.undo()
      expect(outside(game)).toBe(0)
    })

    test('if it goes on to the end, undoing returns everything, what came before the stop too', () => {
      const game = stopped()
      game.makePlan()
      expect(plan(game)).toMatchObject({ phase: 'plan', done: 7, remaining: 17 })
      finishTask(game)
      expect(plan(game)).toMatchObject({ phase: 'done', done: 24 })
      expect(game.undo()).toHaveLength(24)
      expect(outside(game)).toBe(0)
    })

    test('moving one by hand does not take undoing away, and the one you move stays where you leave it', () => {
      const game = stopped()
      const mine = game.grains.find((g) => g.species === RED_BEAN && g.place === 'tray')!
      game.move(mine.id, 'right')
      expect(plan(game)).toMatchObject({ phase: 'stopped', done: 7, remaining: 16 })
      const theirs = game.grains.find((g) => g.species === RED_BEAN && g.place === 'right' && g.id !== mine.id)!
      game.move(theirs.id, 'left')
      expect(plan(game)).toMatchObject({ phase: 'stopped', done: 6 })
      game.undo()
      expect([mine.place, theirs.place, outside(game)]).toEqual(['right', 'left', 2])
    })

    test.each([
      ['you correct it', (game: Game) => game.correct()],
      ['it forgets and you tell it again', (game: Game) => { game.forget(); game.answer('left') }],
    ])('if %s, it goes on with the new place, and undoing returns everything to the tray', (_, change) => {
      const game = stopped()
      change(game)
      expect(plan(game)).toMatchObject({ phase: 'plan', destination: 'left', remaining: 24 })
      finishTask(game)
      expect(game.grains.filter((g) => g.place === 'left')).toHaveLength(24)
      game.undo()
      expect(outside(game)).toBe(0)
    })

    test('if you choose another way with the plan on show again, the plan is withdrawn, but not what was moved', () => {
      const game = stopped()
      game.makePlan()
      game.choose('learn')
      expect(plan(game)).toMatchObject({ phase: 'stopped', done: 7 })
    })
  })

  test('a new job does not drag along what was moved in the previous one', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('right')
    game.authorise()
    while (game.next() !== null);
    game.move(game.grains.find((g) => g.species === RED_BEAN)!.id, 'tray')
    game.makePlan()
    expect(plan(game)).toMatchObject({ phase: 'plan', done: 0, remaining: 1 })
  })

  test('while Caletre is working you cannot step in without stopping it first', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    carryOut(game, 3)
    const free = redBeans(game).find((g) => g.place === 'tray')!
    game.move(free.id, 'right')
    expect(free.place).toBe('tray')
  })

  test('choosing another way halfway stops the job, so that nothing goes on unseen', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    carryOut(game, 4)
    game.choose('learn')
    expect(game.next()).toBeNull()
    expect(plan(game)).toMatchObject({ phase: 'stopped', done: 4 })
  })

  test('choosing another way with the plan not yet authorised withdraws it', () => {
    const game = fresh()
    game.choose('delegate')
    game.choose('assist')
    expect(game.task.phase).toBe('idle')
    game.choose('delegate')
    game.answer('left')
    game.choose('learn')
    expect(game.task.phase).toBe('idle')
    game.authorise()
    expect(game.next()).toBeNull()
  })
})

describe('remembering', () => {
  test('remembers where you have put the red ones and how it knows', () => {
    const game = fresh()
    move(game, 3, 'left')
    expect(game.memory).toEqual({ destination: 'left', origin: 'seen' })
    expect(game.provenance()).toBe('I know because you took 3 red beans there.')
  })

  test('if you then return them to the tray, it does not say you have taken zero', () => {
    const game = fresh()
    game.choose('learn')
    const { id } = game.grains.find((g) => g.species === RED_BEAN)!
    game.move(id, 'right')
    game.move(id, 'tray')
    expect(game.provenance()).toBe('I know because I saw you do it.')
  })

  test('if you tell it when delegating, it remembers that too', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('right')
    expect(game.memory).toEqual({ destination: 'right', origin: 'told' })
    expect(game.provenance()).toBe('I know because you told me.')
  })

  test('correcting it changes what it remembers, and the plan on show', () => {
    const game = fresh()
    move(game, 3, 'left')
    game.choose('delegate')
    expect(plan(game)).toMatchObject({ remaining: 21, destination: 'left' })
    game.correct()
    expect(game.provenance()).toBe('I know because you corrected me.')
    expect(plan(game)).toMatchObject({ phase: 'plan', remaining: 24, destination: 'right' })
    carryOut(game)
    expect([at(game, 'right'), at(game, 'left')]).toEqual([24, 0])
  })

  test('forgetting erases what it remembers, and Caletre asks where again', () => {
    const game = fresh()
    move(game, 3, 'left')
    game.choose('delegate')
    game.forget()
    expect(game.memory).toBeNull()
    expect(game.task.phase).toBe('question')
  })

  test('correcting or forgetting with nothing delegated proposes no plan', () => {
    const game = fresh()
    game.choose('learn')
    move(game, 3, 'left')
    game.correct()
    expect(game.task.phase).toBe('idle')
    game.forget()
    expect(game.task.phase).toBe('idle')
  })

  test('a single bean moved to the old bowl after a correction does not override it', () => {
    const game = fresh()
    move(game, 3, 'left')
    game.correct()
    move(game, 1, 'left')
    expect(game.memory!.destination).toBe('right')
  })
})

describe('next pile', () => {
  test('everything returns to the tray, but what was learnt stays and the plan already knows where', () => {
    const game = fresh()
    move(game, 4, 'right')
    game.choose('delegate')
    carryOut(game)
    game.nextPile()
    expect(game.round).toBe(2)
    expect(game.mode).toBe('delegate')
    expect(game.grains.every((g) => g.place === 'tray')).toBe(true)
    expect(plan(game)).toEqual({ phase: 'plan', remaining: 24, done: 0, destination: 'right' })
    expect(game.provenance()).toBe('I know because you took 4 red beans there.')
  })

  test('if it had forgotten, it asks as it did the first time', () => {
    const game = fresh()
    move(game, 4, 'right')
    game.forget()
    game.nextPile()
    expect(game.task.phase).toBe('question')
  })

  test('starting over returns everything to the tray and keeps nothing', () => {
    const game = fresh()
    game.choose('assist')
    move(game, 6, 'left')
    game.nextPile()
    game.reset()
    expect(at(game, 'tray')).toBe(24)
    expect({ mode: game.mode, round: game.round, memory: game.memory, score: game.score, together: game.together, task: game.task }).toEqual({ mode: null, round: 1, memory: null, score: 0, together: 0, task: { phase: 'idle' } })
  })
})
