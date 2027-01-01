import { mustFind, isStrayClick } from '../base/page.ts'
import { voice } from '../languages/caletre.ts'
import { advice, headline, together, plan, practice, memory, type Order, type Card } from './phrases.ts'
import type { Game, Mode } from './logic.ts'

type Child = Node | string | false | null | undefined

function create(tag: string, className: string, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag)
  if (className) e.className = className
  for (const child of children) if (child) e.append(child)
  return e
}

const WAYS: readonly Mode[] = ['learn', 'assist', 'delegate']

const says = (who: 'You' | 'Caletre', text: string): HTMLElement =>
  create('p', who === 'You' ? 'says says--you' : 'says', create('span', 'visually-hidden', `${who === 'You' ? voice.panel.youSay : voice.panel.caletreSays} `), text)

/** What can be asked for from the panel. */
export interface Actions {
  choose: (mode: Mode) => void
  order: (order: Order | 'stop' | 'correct' | 'forget' | 'nextPile') => void
}

/**
 * Caletre's panel, with the conversation, the same cards as the application and its foot. Each thing has its
 * name. If it is already there, it changes in place and, if not, it is added at the end. What has not changed
 * is left alone, so that whoever hears it instead of seeing it does not hear it again.
 */
export class Panel {
  private readonly game: Game
  private readonly actions: Actions
  private readonly animated: () => boolean
  private readonly list = mustFind('#chat')
  private readonly headline = mustFind('#caletre-headline')
  private readonly hint = mustFind('#panel-hint')
  private readonly stopButton = mustFind<HTMLButtonElement>('#stop')
  private readonly modes = [...document.querySelectorAll<HTMLButtonElement>('.panel__modes button')]
  private readonly shown = new Map<string, { node: HTMLElement; signature: string }>()
  /** When the buttons last changed. */
  private changedAt = 0
  /** Which card the button that had the focus and is now gone belonged to. */
  private lostFocus: string | null = null
  private news: 'nothing' | 'changes' | 'arrives' = 'nothing'
  /**
   * What arrives is animated and the list scrolls down to show it. Not at the start, because it is read from
   * the top, and moving the list while the page loads cuts short the journey to its anchor in some browsers.
   */
  private following = false

  constructor(game: Game, actions: Actions, animated: () => boolean) {
    this.game = game
    this.actions = actions
    this.animated = animated
    // With Enter held down, the browser presses whatever button has the focus again and again, even if it is
    // another one by now.
    mustFind('#panel').addEventListener('keydown', (e) => e.repeat && e.key === 'Enter' && e.preventDefault())
    for (const b of this.modes) this.onPress(b, () => actions.choose(b.dataset['mode'] as Mode))
    this.onPress(this.stopButton, () => actions.order('stop'))
  }

  /** As on arrival. Nobody has done anything yet, so it is not announced. */
  start(): void {
    const { list } = this
    list.setAttribute('aria-live', 'off')
    list.replaceChildren()
    if (list.scrollTop) list.scrollTop = 0
    this.shown.clear()
    this.following = false
    this.show('asks', () => says('You', voice.panel.request))
    this.show('mode', () => this.ways())
    this.update()
    this.following = true
  }

  /** A way has just been chosen. */
  onChosen(first: boolean): void {
    const { game } = this
    this.list.setAttribute('aria-live', 'polite')
    for (const key of ['advice', 'together', 'mistake']) this.release(key)
    if (game.mode === 'delegate') this.release('plan')
    if (first) this.show('mode', () => this.ways(), 'chosen')
    else this.show('chooses', () => says('You', voice.modes[game.mode!].name), '', true)
    if (game.mode === 'learn') this.show('advice', () => says('Caletre', advice(game)))
  }

  /** Another pile falls. What came before stays written, but it is no longer updated. */
  nextPile(): void {
    for (const key of [...this.shown.keys()]) this.release(key)
    this.show('chooses', () => says('You', voice.panel.again))
  }

  /** Brings the panel up to date with the game. */
  update(): void {
    const { game, stopButton } = this
    const { mode, working } = game
    if (this.following) this.list.setAttribute('aria-live', 'polite')
    if (working) {
      // The twenty-four steps are not told one by one. It says how it ended up.
      this.list.setAttribute('aria-busy', 'true')
      stopButton.hidden = false
    }
    this.showHeadline()
    for (const b of this.modes) b.setAttribute('aria-pressed', String(b.dataset['mode'] === mode))
    this.hint.textContent = mode ? voice.modes[mode].hint : voice.panel.hint
    this.hint.parentElement!.classList.toggle('working', working)

    this.showPractice()
    this.showOrRemove('together', mode === 'assist' ? together(game) : null, (text) => says('Caletre', text))
    this.showOrRemove('mistake', game.mistake(), (text) => says('Caletre', text))
    this.showOrRemove('plan', plan(game), (t) => this.card(t))
    this.showMemory()
    this.showOrRemove('nextPile', game.round === 1 && game.finished && !working ? voice.panel.nextPile : null, (text) => this.button('pill', text, () => this.actions.order('nextPile')))

    if (!working && document.activeElement === stopButton) this.lostFocus = 'plan'
    this.returnFocus()
    if (!working) {
      stopButton.hidden = true
      this.list.removeAttribute('aria-busy')
    }
    this.showLatest()
  }

  private showHeadline(): void {
    const text = headline(this.game)
    if (this.headline.textContent === text) return
    this.headline.textContent = text
    if (this.animated()) this.headline.animate({ opacity: [0, 1], translate: ['0 12px', '0 0'] }, { duration: 420, easing: 'ease-out' })
  }

  /** “How shall we do it?”, the way the application asks it. */
  private ways(): HTMLElement {
    const { mode: chosen } = this.game
    if (chosen) return this.card({ title: voice.plan.title, note: voice.panel.chosen(voice.modes[chosen].name, voice.modes[chosen].explanation) })
    return create(
      'div',
      'card card--waiting',
      create('p', 'card__title', voice.panel.how),
      ...WAYS.map((mode) => {
        const { name, explanation } = voice.modes[mode]
        const b = this.button('option', '', () => this.actions.choose(mode))
        // The space cannot be seen, but it separates the name from the explanation when read aloud.
        b.append(create('b', '', name), ' ', create('span', '', explanation))
        return b
      }),
    )
  }

  /** If it is left unfinished it is removed, because it is waiting for nobody. Once finished, it stays written. */
  private showPractice(): void {
    const { game } = this
    const { waiting } = practice(game)
    if (game.mode === 'learn' && (waiting || this.shown.has('practice'))) this.showOrRemove('practice', practice(game), (t) => this.card(t))
    else if (waiting) this.remove('practice')
  }

  private showMemory(): void {
    const r = memory(this.game)
    if (r) {
      this.show(
        'memory',
        () =>
          create(
            'div',
            'memory',
            create('small', '', r.title),
            create('p', '', r.text),
            r.origin && create('small', '', r.origin),
            create('div', 'memory__actions', this.button('text', voice.memory.correct, () => this.actions.order('correct')), this.button('text', voice.memory.forget, () => this.actions.order('forget'))),
          ),
        JSON.stringify(r),
      )
    } else if (this.shown.has('memory') && !this.game.memory) {
      this.show('memory', () => create('p', 'card__note', voice.memory.forgotten), 'forgotten')
      this.shown.delete('memory')
    }
  }

  private card(t: Card): HTMLElement {
    return create(
      'div',
      t.waiting ? 'card card--waiting' : 'card',
      create('p', 'card__title', t.title),
      t.steps && create('ol', 'lesson', ...t.steps.map((p) => create('li', p.state, create('span', '', p.text), p.state === 'now' && create('small', '', voice.learn.now)))),
      t.line && create('p', `step step--${t.line.state}`, t.line.text),
      t.success && create('p', 'card__success', t.success),
      t.note && create('p', 'card__note', t.note),
      t.buttons && create('div', 'card__actions', ...t.buttons.map(([text, order], k) => this.button(t.waiting && !k ? 'pill pill--strong' : 'pill', text, () => this.actions.order(order)))),
    )
  }

  private button(className: string, text: string, action: () => void): HTMLButtonElement {
    const b = create('button', className, text) as HTMLButtonElement
    b.type = 'button'
    this.onPress(b, action)
    return b
  }

  private onPress(b: HTMLButtonElement, action: () => void): void {
    b.addEventListener('click', (e) => isStrayClick(e, this.changedAt) || action())
  }

  private showOrRemove<T>(key: string, what: T | null, build: (what: T) => HTMLElement): void {
    if (what === null) this.remove(key)
    else this.show(key, () => build(what), JSON.stringify(what))
  }

  /** With `isNew`, even if there is already one with that name it is another one. */
  private show(key: string, build: () => HTMLElement, signature = '', isNew = false): void {
    const before = isNew ? undefined : this.shown.get(key)
    if (before?.signature === signature) return
    const node = build()
    this.shown.set(key, { node, signature })
    this.changedAt = performance.now()
    if (before) {
      this.noteFocus(key, before.node)
      before.node.replaceWith(node)
      if (this.news === 'nothing') this.news = 'changes'
      return
    }
    if (this.following) node.classList.add('new')
    // The plan always goes last, because it is what is waiting for an answer.
    const inFrontOf = key === 'memory' ? this.shown.get('plan')?.node : undefined
    this.list.insertBefore(node, inFrontOf ?? null)
    this.news = 'arrives'
  }

  private remove(key: string): void {
    const before = this.shown.get(key)
    if (!before) return
    this.noteFocus(key, before.node)
    before.node.remove()
    this.shown.delete(key)
    this.changedAt = performance.now()
  }

  /** It stays written, but without buttons, and the next one with that name comes out at the end. */
  private release(key: string): void {
    const before = this.shown.get(key)
    if (!before) return
    this.noteFocus(key, before.node)
    if (before.node.matches('button')) before.node.remove()
    for (const e of before.node.querySelectorAll('button, .card__actions, .memory__actions')) e.remove()
    before.node.classList.remove('card--waiting')
    this.shown.delete(key)
    this.changedAt = performance.now()
  }

  private noteFocus(key: string, node: HTMLElement): void {
    if (node.contains(document.activeElement)) this.lostFocus = key
  }

  /** The button that had the focus is gone, and the focus goes to whatever comes now, without moving the page. */
  private returnFocus(): void {
    if (this.lostFocus === null) return
    const firstButton = (key: string) => this.shown.get(key)?.node.querySelector('button')
    const chosen = this.modes.find((b) => b.dataset['mode'] === this.game.mode)
    const where = (this.game.working ? this.stopButton : null) ?? firstButton(this.lostFocus) ?? firstButton('plan') ?? chosen ?? this.list
    where.focus({ preventScroll: true })
    this.lostFocus = null
  }

  private showLatest(): void {
    const { list, news } = this
    if (this.following && news !== 'nothing') list.scrollTo({ top: list.scrollHeight, behavior: news === 'arrives' && this.animated() ? 'smooth' : 'instant' })
    this.news = 'nothing'
  }
}
