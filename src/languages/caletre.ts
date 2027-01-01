import type { Bowl, Mode } from '../game/logic.ts'
import { english } from './caletre.en.ts'
import { spanish } from './caletre.es.ts'

/** Everything Caletre says in the game. Each language fits its own sentences around the numbers and the names. */
export interface Voice {
  /** The three ways, with the names and the explanations of the application, and what the text field says. */
  modes: Readonly<Record<Mode, { name: string; explanation: string; hint: string }>>
  /** The six pulses and cereals, in the order of `SPECIES`. One of them with its article, and what gives it away. */
  grains: ReadonlyArray<{ name: string; one: string; feature: string }>
  headline: Readonly<Record<Mode | 'choose' | 'remembers' | 'forgets', string>>
  panel: {
    youSay: string
    caletreSays: string
    request: string
    how: string
    hint: string
    stop: string
    chosen: (name: string, explanation: string) => string
    again: string
    nextPile: string
  }
  learn: {
    title: string
    steps: readonly [string, string, string]
    advice: string
    pointedOut: string
    stepBack: string
    now: string
    success: string
  }
  assist: { first: string; another: string; brought: (n: number) => string; finished: (beans: number) => string }
  plan: {
    title: string
    /** With `left`, there were more to begin with. */
    line: (total: number, left: boolean, side: Bowl) => string
    which: string
    why: string
    sides: Readonly<Record<Bowl, string>>
    note: string
    allow: (total: number) => string
    no: string
    progress: (done: number, total: number) => string
    success: (total: number) => string
    undo: string
    stopped: (done: number, total: number) => string
    carryOn: string
    refused: string
    undone: string
    again: string
    nothing: string
    alreadyThere: (side: Bowl) => string
  }
  memory: {
    new: string
    used: string
    corrected: string
    text: (side: Bowl) => string
    correct: string
    forget: string
    forgotten: string
    /** How it knows. */
    because: { corrected: string; told: string; seen: string; moved: (n: number) => string }
  }
  mistake: (one: string) => string
  /** What is heard when playing with the keyboard. */
  hands: {
    busy: string
    pickedUp: (one: string) => string
    into: (name: string, side: Bowl) => string
    back: (name: string) => string
    inTray: (name: string) => string
    inBowl: (name: string, side: Bowl) => string
  }
}

/** The one of the page that is open. */
export let voice: Voice = english

export function speak(language: string): void {
  voice = language === 'es' ? spanish : english
}
