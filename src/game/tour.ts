import { RED_BEAN } from '../grain/species.ts'
import type { Game, Mode } from './logic.ts'

/**
 * The tour of the Caletre pane. It stays pinned and, as the page is scrolled down, the game takes its steps.
 * Only the ones still missing, because what the person has done on their own is not repeated.
 */
export type Gesture = Mode | 'move one' | 'move the ones brought' | 'authorise' | 'next pile'

/** At which point of the run, from 0 to 1, each way of working starts, and when the other pile falls. */
export const AT = { learn: 0.07, assist: 0.33, delegate: 0.53, nextPile: 0.76 } as const

interface Step {
  at: number
  done: (game: Game) => boolean
  gesture: (game: Game) => Gesture
}

/** The game has already left these ways of working, or has gone on to another pile. */
const past = (game: Game, ...modes: Mode[]): boolean => game.round > 1 || (game.mode !== null && !modes.includes(game.mode))
/** What was delegated is resolved, even if the answer was «No». */
const resolved = (game: Game): boolean => !['idle', 'question', 'plan'].includes(game.task.phase)

const practise = (at: number, score: number): Step => ({ at, done: (game) => past(game, 'learn') || game.score >= score, gesture: () => 'move one' })
/**
 * The ones Caletre has brought closer, if any is a red bean. If none is, another one is moved, and Caletre
 * brings a few closer again.
 */
const withHelp = (game: Game): Gesture => (game.brought.some((id) => game.grains[id]!.species === RED_BEAN) ? 'move the ones brought' : 'move one')
/** If another way has been chosen in the meantime, the plan was withdrawn and has to be asked for again. */
const authorise = (game: Game): Gesture => (game.mode === 'delegate' ? 'authorise' : 'delegate')

const STEPS: readonly Step[] = [
  { at: AT.learn, done: (game) => game.mode !== null, gesture: () => 'learn' },
  practise(0.14, 1),
  practise(0.2, 2),
  practise(0.25, 3),
  { at: AT.assist, done: (game) => past(game, 'learn'), gesture: () => 'assist' },
  { at: 0.39, done: (game) => past(game, 'assist') || game.together >= 1 || game.finished, gesture: () => 'move one' },
  { at: 0.45, done: (game) => past(game, 'assist') || game.together >= 2 || game.finished, gesture: withHelp },
  { at: AT.delegate, done: (game) => past(game, 'learn', 'assist'), gesture: () => 'delegate' },
  { at: 0.61, done: (game) => game.round > 1 || resolved(game), gesture: authorise },
  { at: AT.nextPile, done: (game) => game.round > 1, gesture: () => 'next pile' },
  { at: 0.88, done: resolved, gesture: authorise },
]

export class Tour {
  private readonly game: Game
  private step = 0

  constructor(game: Game) {
    this.game = game
  }

  /** What is due on reaching this point. Nothing, if it is all done already or there is more to scroll. */
  due(point: number): Gesture | null {
    while (this.step < STEPS.length && STEPS[this.step]!.done(this.game)) this.step++
    const step = STEPS[this.step]
    return step && point >= step.at ? step.gesture(this.game) : null
  }

  reset(): void {
    this.step = 0
  }
}
