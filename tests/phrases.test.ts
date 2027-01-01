import { describe, expect, onTestFinished, test } from 'vitest'
import { seededRandom } from '../src/base/random.ts'
import { RED_BEAN } from '../src/grain/species.ts'
import { advice, headline, together, plan, practice, memory } from '../src/game/phrases.ts'
import { speak, voice } from '../src/languages/caletre.ts'
import { Game, type Bowl } from '../src/game/logic.ts'

/** What Caletre shows on its panel, without a screen. */
const fresh = () => new Game({ total: 90, beans: 24, seed: 7 })
const move = (game: Game, n: number, to: Bowl) =>
  game.grains
    .filter((g) => g.species === RED_BEAN && g.place === 'tray')
    .slice(0, n)
    .forEach((g) => game.move(g.id, to))
const carryOut = (game: Game, n = Infinity) => {
  game.authorise()
  for (let k = 0; k < n && game.next() !== null; k++);
}

describe('the headline at the top', () => {
  test('says who does it in the chosen way, and with another pile, that it remembers', () => {
    const game = fresh()
    expect(headline(game)).toBe('You choose which.')
    game.choose('learn')
    expect(headline(game)).toBe('You do it, and it teaches you.')
    game.choose('assist')
    expect(headline(game)).toBe('You do it together.')
    move(game, 1, 'right')
    game.choose('delegate')
    expect(headline(game)).toBe('Caletre does it.')
    game.nextPile()
    expect(headline(game)).toBe('It remembers for next time.')
    game.choose('assist')
    expect(headline(game)).toBe('You do it together.')
  })

  test('does not boast about its memory if it has been erased', () => {
    const game = fresh()
    move(game, 4, 'right')
    game.nextPile()
    game.forget()
    expect(headline(game)).toBe('It forgets when you ask.')
    game.answer('left')
    expect(headline(game)).toBe('It remembers for next time.')
  })
})

describe('the practice', () => {
  test('starts with a tip, says it has pointed one out only if it has, and lets those who already know get on with it', () => {
    const game = fresh()
    game.choose('learn')
    expect(advice(game)).toBe('The red ones are long and curved. I’ve pointed one out.')
    move(game, 1, 'left')
    expect(advice(game)).toBe('The red ones are long and curved.')
    move(game, 2, 'left')
    expect(advice(game)).toBe('You’ve got the hang of it. Carry on and I’ll watch.')
  })

  test('ticks each step when it is done, and at the third it is over', () => {
    const game = fresh()
    game.choose('learn')
    expect(practice(game)).toMatchObject({ title: 'Tell a red bean apart', waiting: true, note: '0 of 3' })
    expect(practice(game).steps!.map((p) => p.state)).toEqual(['now', 'pending', 'pending'])
    move(game, 1, 'left')
    expect(practice(game).steps!.map((p) => p.state)).toEqual(['done', 'now', 'pending'])
    move(game, 2, 'left')
    expect(practice(game).steps!.map((p) => p.state)).toEqual(['done', 'done', 'done'])
    expect(practice(game)).toMatchObject({ waiting: false, success: 'You did it yourself.' })
    move(game, 9, 'left')
    expect(practice(game)).toMatchObject({ success: 'You did it yourself.' })
  })
})

describe('together', () => {
  test('says how many it has brought closer, in the singular if it is one, and when it is over', () => {
    const game = fresh()
    game.choose('assist')
    expect(together(game)).toBe('Move one, whichever you like, and I’ll bring over the ones that look like it.')
    move(game, 1, 'right')
    expect(together(game)).toBe('I’ve brought over 4 that look like it. You decide.')
    move(game, 22, 'right')
    expect(together(game)).toBe('I’ve brought over the last one that looks like it. You decide.')
    move(game, 1, 'right')
    expect(together(game)).toBe('That’s all 24, between the two of us.')
  })

  test('with no similar one to bring closer, it does not say it has', () => {
    const game = fresh()
    game.choose('assist')
    const loose = game.grains.find((g) => g.species !== RED_BEAN)!
    for (const g of game.grains) if (g.species === loose.species && g !== loose) g.place = 'left'
    game.move(loose.id, 'left')
    expect(game.brought).toEqual([])
    expect(together(game)).toBe('Move another, whichever you like.')
  })
})

describe('the plan', () => {
  const buttons = (game: Game) => plan(game)!.buttons?.map(([text]) => text) ?? []

  test('asks, shows it, does it and gives the receipt', () => {
    const game = fresh()
    expect(plan(game)).toBeNull()
    game.choose('delegate')
    expect(plan(game)).toMatchObject({ title: 'Which bowl shall I put them in?', waiting: true })
    expect(buttons(game)).toEqual(['The left one', 'The right one'])
    game.answer('left')
    expect(plan(game)).toMatchObject({ waiting: true, line: { text: 'Move the 24 red beans to the left bowl', state: 'marked' }, note: 'The rest stays where it is. Nothing gets thrown away.' })
    expect(buttons(game)).toEqual(['Allow 24 steps', 'No'])
    carryOut(game, 7)
    expect(plan(game)).toMatchObject({ line: { state: 'running' }, note: '7 of 24' })
    expect(buttons(game)).toEqual([])
    carryOut(game)
    while (game.next() !== null);
    expect(plan(game)).toMatchObject({ line: { state: 'done' }, success: 'I’ve done all 24 steps and checked them.' })
    expect(buttons(game)).toEqual(['Undo'])
  })

  test('counts the ones left, and uses the singular if it is one', () => {
    const game = fresh()
    move(game, 5, 'left')
    game.choose('delegate')
    expect(plan(game)!.line!.text).toBe('Move the remaining 19 red beans to the left bowl')
    move(game, 18, 'left')
    expect(plan(game)!.line!.text).toBe('Move the last red bean to the left bowl')
    expect(buttons(game)).toEqual(['Allow one step', 'No'])
    carryOut(game)
    expect(plan(game)!.success).toBe('I’ve done the step and checked it.')
  })

  test('stopped, it says how many it has done, and refused or undone, that everything is still in its place', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('right')
    game.refuse()
    expect(plan(game)).toMatchObject({ note: 'You said no. I haven’t moved anything.' })
    expect(buttons(game)).toEqual(['See the plan again'])
    game.makePlan()
    carryOut(game, 11)
    game.stop()
    expect(plan(game)).toMatchObject({ note: 'I stopped after 11 of the 24 steps.' })
    expect(buttons(game)).toEqual(['Carry on', 'Undo'])
    game.undo()
    expect(plan(game)).toMatchObject({ note: 'I’ve undone it, and everything is back in its place.' })
  })

  test('stopped and asked for again, it talks about what is left, and when told no it does not say it has moved nothing', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('right')
    carryOut(game, 7)
    game.stop()
    game.makePlan()
    expect(plan(game)!.line!.text).toBe('Move the remaining 17 red beans to the right bowl')
    expect(buttons(game)).toEqual(['Allow 17 steps', 'No'])
    game.refuse()
    expect(plan(game)).toMatchObject({ note: 'I stopped after 7 of the 24 steps.' })
    expect(buttons(game)).toEqual(['Carry on', 'Undo'])
    game.correct()
    expect(buttons(game)).toEqual(['Allow 24 steps', 'No'])
    carryOut(game, 3)
    expect(plan(game)!.note).toBe('3 of 24')
    while (game.next() !== null);
    expect(plan(game)!.success).toBe('I’ve done all 24 steps and checked them.')
  })

  test('if there is nothing to move, it says so', () => {
    const game = fresh()
    move(game, 24, 'left')
    game.choose('delegate')
    expect(plan(game)).toMatchObject({ title: 'Nothing left to move', note: 'The red beans are already in the left bowl.' })
  })
})

describe('the memory', () => {
  test('appears once it has seen enough, and with another pile it says how it knows', () => {
    const game = fresh()
    move(game, 2, 'right')
    expect(memory(game)).toBeNull()
    move(game, 1, 'right')
    expect(memory(game)).toEqual({ title: 'I’ll remember this', text: 'The red beans go in the right bowl.' })
    game.nextPile()
    expect(memory(game)).toEqual({ title: 'I took this memory into account', text: 'The red beans go in the right bowl.', origin: 'I know because you took 3 red beans there.' })
    game.correct()
    expect(memory(game)).toEqual({ title: 'Memory corrected', text: 'The red beans go in the left bowl.', origin: 'I know because you corrected me.' })
  })

  test('if told, it remembers from then on, and once forgotten none is left', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    expect(memory(game)).toMatchObject({ title: 'I’ll remember this' })
    game.forget()
    expect(memory(game)).toBeNull()
  })
})

test('stopped before the first step, it does not say it had done zero', () => {
  const game = fresh()
  game.choose('delegate')
  game.answer('right')
  game.authorise()
  game.stop()
  expect(plan(game)).toMatchObject({ note: 'I stopped before starting.' })
})

test.for(['en', 'es'])('Caletre speaks plainly, and at no point in the game does it use a colon or a semicolon (%s)', (language) => {
  speak(language)
  onTestFinished(() => speak('en'))
  const said = new Set<string>([...voice.grains.map((g) => g.feature), ...Object.values(voice.modes).flatMap((m) => Object.values(m))])
  const note = (game: Game): void => {
    const { title, note, success, line, steps, buttons } = plan(game) ?? { title: '' }
    const r = memory(game)
    for (const t of [headline(game), advice(game), together(game), game.mistake(), title, note, success, line?.text, ...(steps ?? []).map((p) => p.text), ...(buttons ?? []).map(([t]) => t), r?.title, r?.text, r?.origin]) if (t) said.add(t)
    const p = practice(game)
    for (const t of [p.title, p.note, p.success, ...p.steps!.map((q) => q.text)]) if (t) said.add(t)
  }
  // At random, but always the same, pressing anything at any time.
  for (let seed = 1; seed <= 40; seed++) {
    const r = seededRandom(seed)
    const game = new Game({ total: 90, beans: 24, seed })
    const gestures = [
      () => game.choose('learn'), () => game.choose('assist'), () => game.choose('delegate'), () => game.answer('left'), () => game.authorise(), () => carryOut(game, 1 + Math.floor(r() * 24)),
      () => game.stop(), () => game.refuse(), () => game.makePlan(), () => game.undo(), () => game.correct(), () => game.forget(), () => game.nextPile(), () => move(game, 1, 'right'), () => move(game, 23, 'left'),
      () => game.move(Math.floor(r() * 90), r() < 0.5 ? 'left' : 'right'),
    ]
    for (let k = 0; k < 60; k++) {
      gestures[Math.floor(r() * gestures.length)]!()
      note(game)
    }
  }
  expect(said.size, 'it has been through almost everything').toBeGreaterThan(90)
  expect([...said].filter((t) => /[:;]/.test(t))).toEqual([])
})
