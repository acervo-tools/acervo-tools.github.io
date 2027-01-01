import { voice } from '../languages/caletre.ts'
import type { Bowl, Game } from './logic.ts'

/**
 * What Caletre says in its panel, without a screen. All of it comes from how the game is right now, so no
 * card can say something that is no longer true.
 */

/** Right answers after which Caletre steps back. */
export const STEPS_BACK_AT = 3

/** The headline of the pane. */
export function headline({ mode, round, memory }: Game): string {
  if (mode === null) return voice.headline.choose
  if (mode !== 'delegate' || round === 1) return voice.headline[mode]
  return memory ? voice.headline.remembers : voice.headline.forgets
}

export type Order = 'left' | 'right' | 'authorise' | 'no' | 'plan' | 'undo'

export interface Card {
  title: string
  /** It waits for the person to do something. */
  waiting?: boolean
  steps?: ReadonlyArray<{ text: string; state: 'done' | 'now' | 'pending' }>
  line?: { text: string; state: 'marked' | 'running' | 'done' }
  note?: string
  /** Done and checked. */
  success?: string
  buttons?: ReadonlyArray<readonly [text: string, order: Order]>
}

/** What it says when it starts teaching. */
export function advice({ score }: Game): string {
  const { advice, pointedOut, stepBack } = voice.learn
  if (score >= STEPS_BACK_AT) return stepBack
  return score ? advice : `${advice} ${pointedOut}`
}

/** The steps of learning, which tick themselves off when they are done. */
export function practice({ score }: Game): Card {
  const waiting = score < STEPS_BACK_AT
  return {
    title: voice.learn.title,
    waiting,
    steps: voice.learn.steps.map((text, k) => ({ text, state: k < score ? 'done' : k === score ? 'now' : 'pending' })),
    ...(waiting ? { note: voice.plan.progress(score, STEPS_BACK_AT) } : { success: voice.learn.success }),
  }
}

export function together(game: Game): string {
  const { first, another, brought, finished } = voice.assist
  const n = game.brought.length
  if (game.finished) return finished(game.beans)
  if (n) return brought(n)
  return game.together ? another : first
}

/** The plan, its permission and its receipt. It is always the same card. */
export function plan({ task: t, beans }: Game): Card | null {
  const say = voice.plan
  const { title } = say
  const remaining = 'remaining' in t ? t.remaining.length : 0
  // As a plan, the card counts what is left, and from then on the whole job. When the plan is corrected, one
  // already moved may have to be moved again.
  const total = 'remaining' in t && t.phase !== 'plan' ? new Set([...t.done.map((p) => p.id), ...t.remaining]).size : remaining
  const done = total - remaining
  const line = (side: Bowl, state: 'marked' | 'running' | 'done') => ({ text: say.line(total, total < beans, side), state })
  const again = [[say.again, 'plan']] as const
  switch (t.phase) {
    case 'idle':
      return null
    case 'question':
      return {
        title: say.which,
        waiting: true,
        note: say.why,
        buttons: [[say.sides.left, 'left'], [say.sides.right, 'right']],
      }
    case 'plan':
      return {
        title,
        waiting: true,
        line: line(t.destination, 'marked'),
        note: say.note,
        buttons: [[say.allow(total), 'authorise'], [say.no, 'no']],
      }
    case 'working':
      return { title, line: line(t.destination, 'running'), note: say.progress(done, total) }
    case 'done':
      return { title, line: line(t.destination, 'done'), success: say.success(total), buttons: [[say.undo, 'undo']] }
    case 'stopped':
      return { title, line: line(t.destination, 'running'), note: say.stopped(done, total), buttons: [[say.carryOn, 'plan'], [say.undo, 'undo']] }
    case 'refused':
      return { title, note: say.refused, buttons: again }
    case 'undone':
      return { title, note: say.undone, buttons: again }
    case 'nothing':
      return { title: say.nothing, note: say.alreadyThere(t.destination) }
  }
}

export interface Remembered {
  title: string
  text: string
  /** How it knows. It is said when it is used. */
  origin?: string
}

/** What it remembers. With a couple of stray gestures there is nothing to remember yet. */
export function memory(game: Game): Remembered | null {
  const { memory: r, round, score } = game
  const say = voice.memory
  if (!r || (r.origin === 'seen' && round === 1 && score < STEPS_BACK_AT)) return null
  return {
    title: r.origin === 'corrected' ? say.corrected : round === 1 ? say.new : say.used,
    text: say.text(r.destination),
    ...(round > 1 ? { origin: game.provenance() } : {}),
  }
}
