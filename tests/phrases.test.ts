import { describe, expect, test } from 'vitest'
import { seededRandom } from '../src/base/random.ts'
import { RED_BEAN } from '../src/grain/species.ts'
import { advice, headline, together, MODES, plan, practice, memory, FEATURES } from '../src/game/phrases.ts'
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
    expect(headline(game)).toBe('Tú eliges cuál.')
    game.choose('learn')
    expect(headline(game)).toBe('Lo haces tú, y te enseña.')
    game.choose('assist')
    expect(headline(game)).toBe('Lo hacéis a medias.')
    move(game, 1, 'right')
    game.choose('delegate')
    expect(headline(game)).toBe('Lo hace Caletre.')
    game.nextPile()
    expect(headline(game)).toBe('Y se acuerda para otra vez.')
    game.choose('assist')
    expect(headline(game)).toBe('Lo hacéis a medias.')
  })

  test('does not boast about its memory if it has been erased', () => {
    const game = fresh()
    move(game, 4, 'right')
    game.nextPile()
    game.forget()
    expect(headline(game)).toBe('Y olvida lo que le pidas.')
    game.answer('left')
    expect(headline(game)).toBe('Y se acuerda para otra vez.')
  })
})

describe('the practice', () => {
  test('starts with a tip, says it has pointed one out only if it has, and lets those who already know get on with it', () => {
    const game = fresh()
    game.choose('learn')
    expect(advice(game)).toBe('Las rojas son largas y se curvan. Te he señalado una.')
    move(game, 1, 'left')
    expect(advice(game)).toBe('Las rojas son largas y se curvan.')
    move(game, 2, 'left')
    expect(advice(game)).toBe('Ya le has cogido el punto. Sigue tú, que yo miro.')
  })

  test('ticks each step when it is done, and at the third it is over', () => {
    const game = fresh()
    game.choose('learn')
    expect(practice(game)).toMatchObject({ title: 'Distinguir una judía roja', waiting: true, note: '0 de 3' })
    expect(practice(game).steps!.map((p) => p.state)).toEqual(['now', 'pending', 'pending'])
    move(game, 1, 'left')
    expect(practice(game).steps!.map((p) => p.state)).toEqual(['done', 'now', 'pending'])
    move(game, 2, 'left')
    expect(practice(game).steps!.map((p) => p.state)).toEqual(['done', 'done', 'done'])
    expect(practice(game)).toMatchObject({ waiting: false, success: 'Lo has hecho tú.' })
    move(game, 9, 'left')
    expect(practice(game)).toMatchObject({ success: 'Lo has hecho tú.' })
  })
})

describe('together', () => {
  test('says how many it has brought closer, in the singular if it is one, and when it is over', () => {
    const game = fresh()
    game.choose('assist')
    expect(together(game)).toBe('Mueve una, la que quieras, y te acerco las que se le parecen.')
    move(game, 1, 'right')
    expect(together(game)).toBe('Te he acercado 4 que se le parecen. Decide tú.')
    move(game, 22, 'right')
    expect(together(game)).toBe('Te he acercado la que queda parecida. Decide tú.')
    move(game, 1, 'right')
    expect(together(game)).toBe('Ya están las 24, entre los dos.')
  })

  test('with no similar one to bring closer, it does not say it has', () => {
    const game = fresh()
    game.choose('assist')
    const loose = game.grains.find((g) => g.species !== RED_BEAN)!
    for (const g of game.grains) if (g.species === loose.species && g !== loose) g.place = 'left'
    game.move(loose.id, 'left')
    expect(game.brought).toEqual([])
    expect(together(game)).toBe('Mueve otra, la que quieras.')
  })
})

describe('the plan', () => {
  const buttons = (game: Game) => plan(game)!.buttons?.map(([text]) => text) ?? []

  test('asks, shows it, does it and gives the receipt', () => {
    const game = fresh()
    expect(plan(game)).toBeNull()
    game.choose('delegate')
    expect(plan(game)).toMatchObject({ title: '¿A qué cuenco las paso?', waiting: true })
    expect(buttons(game)).toEqual(['A la izquierda', 'A la derecha'])
    game.answer('left')
    expect(plan(game)).toMatchObject({ waiting: true, line: { text: 'Pasar las 24 judías rojas al cuenco de la izquierda', state: 'marked' }, note: 'El resto se queda donde está. No se tira nada.' })
    expect(buttons(game)).toEqual(['Autorizar 24 pasos', 'No'])
    carryOut(game, 7)
    expect(plan(game)).toMatchObject({ line: { state: 'running' }, note: '7 de 24' })
    expect(buttons(game)).toEqual([])
    carryOut(game)
    while (game.next() !== null);
    expect(plan(game)).toMatchObject({ line: { state: 'done' }, success: 'He hecho los 24 pasos y los he comprobado.' })
    expect(buttons(game)).toEqual(['Deshacer'])
  })

  test('counts the ones left, and uses the singular if it is one', () => {
    const game = fresh()
    move(game, 5, 'left')
    game.choose('delegate')
    expect(plan(game)!.line!.text).toBe('Pasar las 19 judías rojas que quedan al cuenco de la izquierda')
    move(game, 18, 'left')
    expect(plan(game)!.line!.text).toBe('Pasar la judía roja que queda al cuenco de la izquierda')
    expect(buttons(game)).toEqual(['Autorizar un paso', 'No'])
    carryOut(game)
    expect(plan(game)!.success).toBe('He hecho el paso y lo he comprobado.')
  })

  test('stopped, it says how many it has done, and refused or undone, that everything is still in its place', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('right')
    game.refuse()
    expect(plan(game)).toMatchObject({ note: 'Has dicho que no. No he movido nada.' })
    expect(buttons(game)).toEqual(['Ver el plan otra vez'])
    game.makePlan()
    carryOut(game, 11)
    game.stop()
    expect(plan(game)).toMatchObject({ note: 'He parado cuando llevaba 11 de los 24 pasos.' })
    expect(buttons(game)).toEqual(['Seguir', 'Deshacer'])
    game.undo()
    expect(plan(game)).toMatchObject({ note: 'Lo he deshecho y todo ha vuelto a su sitio.' })
  })

  test('stopped and asked for again, it talks about what is left, and when told no it does not say it has moved nothing', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('right')
    carryOut(game, 7)
    game.stop()
    game.makePlan()
    expect(plan(game)!.line!.text).toBe('Pasar las 17 judías rojas que quedan al cuenco de la derecha')
    expect(buttons(game)).toEqual(['Autorizar 17 pasos', 'No'])
    game.refuse()
    expect(plan(game)).toMatchObject({ note: 'He parado cuando llevaba 7 de los 24 pasos.' })
    expect(buttons(game)).toEqual(['Seguir', 'Deshacer'])
    game.correct()
    expect(buttons(game)).toEqual(['Autorizar 24 pasos', 'No'])
    carryOut(game, 3)
    expect(plan(game)!.note).toBe('3 de 24')
    while (game.next() !== null);
    expect(plan(game)!.success).toBe('He hecho los 24 pasos y los he comprobado.')
  })

  test('if there is nothing to move, it says so', () => {
    const game = fresh()
    move(game, 24, 'left')
    game.choose('delegate')
    expect(plan(game)).toMatchObject({ title: 'No queda nada que mover', note: 'Las judías rojas ya están en el cuenco de la izquierda.' })
  })
})

describe('the memory', () => {
  test('appears once it has seen enough, and with another pile it says how it knows', () => {
    const game = fresh()
    move(game, 2, 'right')
    expect(memory(game)).toBeNull()
    move(game, 1, 'right')
    expect(memory(game)).toEqual({ title: 'Lo recordaré', text: 'Las judías rojas van al cuenco de la derecha.' })
    game.nextPile()
    expect(memory(game)).toEqual({ title: 'He tenido en cuenta un recuerdo', text: 'Las judías rojas van al cuenco de la derecha.', origin: 'Lo sé porque has llevado allí 3 judías rojas.' })
    game.correct()
    expect(memory(game)).toEqual({ title: 'Recuerdo corregido', text: 'Las judías rojas van al cuenco de la izquierda.', origin: 'Lo sé porque me has corregido.' })
  })

  test('if told, it remembers from then on, and once forgotten none is left', () => {
    const game = fresh()
    game.choose('delegate')
    game.answer('left')
    expect(memory(game)).toMatchObject({ title: 'Lo recordaré' })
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
  expect(plan(game)).toMatchObject({ note: 'He parado antes de empezar.' })
})

test('Caletre speaks plain Spanish, and at no point in the game does it use a colon or a semicolon', () => {
  const said = new Set<string>([...Object.values(FEATURES), ...MODES.flatMap((m) => Object.values(m))])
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
