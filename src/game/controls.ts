import { mustFind } from '../base/page.ts'
import { PinnedPane } from '../base/pinned.ts'
import type { Table } from '../scenes/table.ts'
import type { Order } from './phrases.ts'
import type { Bowl, Game, Mode } from './logic.ts'
import { Hands } from './hands.ts'
import { Panel } from './panel.ts'
import { AT, Tour, type Gesture } from './tour.ts'

/** How often Caletre moves a grain, in milliseconds. It gives time to follow it with the eye and to stop it. */
const PACE = 105
/**
 * The time between one step of the tour and the next, so that it can be seen, and how often to check whether
 * it can go on.
 */
const STEP = 520
const POLL = 160
/** This far below, in window heights, nobody sees it any more, and whoever comes back finds it not yet started. */
const FAR = 1.2

/** Joins the game, the table and the panel, and takes the steps of the tour as the page is scrolled down. */
export class Controls {
  private readonly game: Game
  private readonly table: Table
  private readonly panel: Panel
  private readonly hands: Hands
  private readonly pin: PinnedPane
  private readonly tour: Tour
  private job = 0
  private timer = 0
  /** The person has done something on their own. Until they scroll down again, the page takes no more steps. */
  private paused = false
  /** How far down it had been scrolled the last time it was looked at. */
  private scrolled = 0

  constructor(game: Game, table: Table) {
    this.game = game
    this.table = table
    this.pin = new PinnedPane(mustFind('.caletre__pane'))
    this.tour = new Tour(game)
    this.hands = new Hands(game, table)
    this.panel = new Panel(game, { choose: (mode) => this.request(mode), order: (order) => this.command(order) }, () => !table.instant)
    this.hands.onPickUp = () => {
      this.paused = true
    }
    this.hands.onPutDown = (bowl) => this.onMoved(bowl)
    table.onReset = () => this.start()
    table.onSettled = () => {
      this.hands.rest()
      this.proceed()
    }
    addEventListener('scroll', () => this.onScroll(), { passive: true })
    this.start()
  }

  private start(): void {
    this.stopWorking()
    this.hands.letGo()
    clearTimeout(this.timer)
    this.timer = 0
    this.paused = false
    this.tour.reset()
    this.game.reset()
    this.hands.pointAt(null)
    this.hands.markBowl(null)
    this.panel.start()
  }

  private update(): void {
    const { task } = this.game
    this.hands.markBowl(task.phase === 'plan' ? task.destination : null)
    this.panel.update()
  }

  /* The tour */

  private onScroll(): void {
    const { point } = this.pin
    if (point > this.scrolled) this.paused = false
    this.scrolled = point
    if (this.game.mode !== null && this.pin.pinned && this.pin.toGo > FAR) this.table.reset()
    else this.proceed()
  }

  /** Takes the next step if it is due. If something is moving, it waits for it to finish. */
  private proceed(): void {
    const { game, pin, table } = this
    if (this.timer || this.paused || !pin.pinned || table.onHold || this.hands.dragging) return
    const { point } = pin
    // Whoever has already gone past is told nothing, because they would not see it.
    const gesture = point > 1.15 ? null : this.tour.due(point)
    if (gesture === null) return
    this.hands.letGo()
    const free = table.settled && !game.working
    if (free) this.perform(gesture)
    this.timer = window.setTimeout(() => {
      this.timer = 0
      this.proceed()
    }, free ? STEP : POLL)
  }

  private perform(gesture: Gesture): void {
    const { game, table } = this
    switch (gesture) {
      case 'move one': {
        const id = table.first()
        if (id !== null) this.take(id)
        return
      }
      case 'move the ones brought':
        game.brought.forEach((id, k) => setTimeout(() => game.mode === 'assist' && game.grains[id]!.place === 'tray' && table.held !== id && this.take(id), k * PACE))
        return
      case 'authorise':
        return this.order(game.task.phase === 'question' ? 'left' : 'authorise')
      case 'next pile':
        return this.nextPile()
      default:
        this.choose(gesture)
    }
  }

  /** It goes on its own to where the others go or, if it is the first one, to the left. */
  private take(id: number): void {
    const { game, table } = this
    const destination = game.memory?.destination ?? 'left'
    table.rememberSpot(id)
    game.move(id, destination)
    table.send(id, destination)
    this.onMoved(destination)
  }

  /* What is asked for in the panel */

  private request(mode: Mode): void {
    this.takeControl()
    if (mode === this.game.mode) return
    this.choose(mode)
    this.scrollAlong(mode)
  }

  private command(order: Order | 'stop' | 'correct' | 'forget' | 'nextPile'): void {
    this.takeControl()
    this.order(order)
  }

  private takeControl(): void {
    this.paused = true
    this.hands.letGo()
  }

  private choose(mode: Mode): void {
    const first = this.game.mode === null
    this.stopWorking()
    this.game.choose(mode)
    this.panel.onChosen(first)
    this.hands.rest()
    this.update()
  }

  /**
   * The person has asked for it and that step is further down, so the page goes to it and the scroll carries
   * on from there.
   */
  private scrollAlong(step: keyof typeof AT): void {
    this.pin.scrollDownTo(AT[step] + 0.005)
  }

  private order(order: Order | 'stop' | 'correct' | 'forget' | 'nextPile'): void {
    const { game, table } = this
    // None of this can be done to a job under way. First it is stopped.
    if (order !== 'authorise') this.stopWorking()
    switch (order) {
      case 'left':
      case 'right':
        game.answer(order)
        break
      case 'authorise':
        game.authorise()
        this.job ||= window.setInterval(() => this.moveNext(), PACE)
        break
      case 'no':
        game.refuse()
        break
      case 'plan':
        game.makePlan()
        break
      case 'undo':
        table.putInPlace(game.undo())
        break
      case 'correct':
        game.correct()
        break
      case 'forget':
        game.forget()
        break
      case 'nextPile':
        this.nextPile()
        return this.scrollAlong('nextPile')
    }
    this.update()
  }

  private moveNext(): void {
    const { game, table } = this
    // If the pile is still falling, it waits for it to settle.
    if (!table.settled) return
    if (game.task.phase === 'working') table.rememberSpot(game.task.remaining[0]!)
    const id = game.next()
    if (id !== null) table.send(id, game.grains[id]!.place)
    if (!game.working) this.stopWorking()
    this.update()
  }

  private stopWorking(): void {
    clearInterval(this.job)
    this.job = 0
    this.game.stop()
  }

  /** Another pile falls, and now we see whether it remembers. */
  private nextPile(): void {
    this.game.nextPile()
    this.panel.nextPile()
    this.table.nextPile()
    this.update()
  }

  /** A grain has been put down by hand, in a bowl or in none. */
  private onMoved(bowl: Bowl | null): void {
    if (bowl && this.game.brought.length) this.table.bringCloser(this.game.brought, bowl)
    this.hands.rest()
    this.update()
  }
}
