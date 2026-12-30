import { seededRandom } from '../base/random.ts'
import { BLACK_BEAN, SPECIES, CHICKPEA, PEA, RED_BEAN, LENTIL, MAIZE, pickSpecies } from '../grain/species.ts'

/**
 * The Caletre game, without a screen. Which grain is where, what has been asked for, what has been done and
 * what is remembered. The table only draws what is true here and the panel only says what is true here
 * (phrases.ts).
 */
export type Bowl = 'left' | 'right'
export type Place = 'tray' | Bowl
export type Mode = 'learn' | 'assist' | 'delegate'

export interface Grain {
  id: number
  species: number
  place: Place
}

export interface Memory {
  destination: Bowl
  /** Where it comes from, whether from watching you do it, from you saying it or from a correction. */
  origin: 'seen' | 'told' | 'corrected'
}

export type Task =
  | { phase: 'idle' }
  | { phase: 'question' }
  | { phase: 'nothing'; destination: Bowl }
  | { phase: 'plan' | 'working' | 'stopped' | 'done'; destination: Bowl; remaining: number[]; done: Move[] }
  | { phase: 'refused' }
  | { phase: 'undone' }

interface Move {
  id: number
  from: Place
}

/** How many similar ones it brings closer when assisting. */
const BRINGS = 4
const OTHERS = [MAIZE, PEA, CHICKPEA, LENTIL, BLACK_BEAN] as const

export class Game {
  readonly grains: Grain[] = []
  /** The way chosen to do it. Until one is chosen, it is not known. */
  mode: Mode | null = null
  task: Task = { phase: 'idle' }
  memory: Memory | null = null
  /** The beans the person has got right, once each. */
  private readonly scored = new Set<number>()
  /**
   * What Caletre has moved so far of what it was asked, even if it is stopped and carries on, so that all of
   * it can be put back.
   */
  private carried: Move[] = []
  /** How many times the grain has been poured. */
  round = 1
  /** How many the person has moved since the two started sharing the work. */
  together = 0
  /** The ones Caletre brought closer in the last gesture. They are still in the tray. */
  brought: number[] = []
  private readonly byHand = new Map<number, Bowl>()
  private lastMistake: number | null = null
  readonly beans: number

  constructor({ total, beans, seed }: { total: number; beans: number; seed: number }) {
    this.beans = beans
    const r = seededRandom(seed)
    for (let id = 0; id < total; id++) {
      const species = id < beans ? RED_BEAN : OTHERS[pickSpecies([15, 14, 17, 12, 10], r())]!
      this.grains.push({ id, species, place: 'tray' })
    }
  }

  choose(mode: Mode): void {
    if (this.task.phase === 'working') this.stop()
    this.mode = mode
    this.together = 0
    this.brought = []
    this.lastMistake = null
    if (mode !== 'delegate') {
      // What has not been authorised is withdrawn, because a permission is not valid for later.
      if (['question', 'plan', 'nothing'].includes(this.task.phase)) this.withdraw()
    } else if (this.task.phase !== 'stopped') this.makePlan()
  }

  /** Takes an unauthorised plan out of the way. If something had already been moved, it is still an unfinished job. */
  private withdraw(to: 'idle' | 'refused' = 'idle'): void {
    const t = this.task
    this.task = t.phase === 'plan' && t.done.length ? { ...t, phase: 'stopped' } : { phase: to }
  }

  /** The person moves it. */
  move(id: number, to: Place): void {
    const g = this.grains[id]!
    if (g.place === to || this.task.phase === 'working') return
    g.place = to
    this.brought = []
    this.lastMistake = null
    if (this.mode === 'assist' && to !== 'tray') this.together++
    if (g.species !== RED_BEAN) {
      if (to !== 'tray') this.lastMistake = g.species
    } else if (to === 'tray') {
      this.byHand.delete(id)
    } else {
      this.scored.add(id)
      this.byHand.set(id, to)
      this.learnFromWatching(to)
    }
    if (this.mode === 'assist' && to !== 'tray') {
      this.brought = this.grains
        .filter((o) => o.species === g.species && o.place === 'tray')
        .slice(0, BRINGS)
        .map((o) => o.id)
    }
    // What the person has moved is no longer Caletre's business, not even to undo it.
    this.carried = this.carried.filter((p) => p.id !== id)
    // A plan that no longer describes what there is does not stay on screen.
    const t = this.task
    if (t.phase === 'stopped' && this.carried.length) this.task = this.review(t.destination, 'stopped')
    else if (['plan', 'nothing', 'stopped'].includes(t.phase)) this.makePlan()
  }

  /** It only learns from watching when it has not been told, because a correction weighs more than a gesture. */
  private learnFromWatching(last: Bowl): void {
    if (this.memory && this.memory.origin !== 'seen') return
    const left = this.countByHand('left')
    const right = this.countByHand('right')
    const destination = left === right ? last : left > right ? 'left' : 'right'
    this.memory = { destination, origin: 'seen' }
  }

  private countByHand(bowl: Bowl): number {
    let n = 0
    for (const c of this.byHand.values()) if (c === bowl) n++
    return n
  }

  /** Prepares the plan with what there is right now, or asks if it does not know the destination. */
  makePlan(): void {
    // What was left unfinished is still the same job. What is finished is not.
    if (!['stopped', 'plan', 'question'].includes(this.task.phase)) this.carried = []
    this.task = this.memory ? this.review(this.memory.destination, 'plan') : { phase: 'question' }
  }

  /** Looks at what is left to take. */
  private review(destination: Bowl, phase: 'plan' | 'stopped'): Task {
    const done = this.carried
    const remaining = this.grains.filter((g) => g.species === RED_BEAN && g.place !== destination).map((g) => g.id)
    if (remaining.length) return { phase, destination, remaining, done }
    return done.length ? { phase: 'done', destination, remaining, done } : { phase: 'nothing', destination }
  }

  answer(destination: Bowl): void {
    this.memory = { destination, origin: 'told' }
    this.makePlan()
  }

  authorise(): void {
    if (this.task.phase === 'plan') this.task = { ...this.task, phase: 'working' }
  }

  refuse(): void {
    if (this.task.phase === 'plan') this.withdraw('refused')
  }

  /** Moves the next one, if authorised. Returns which one, or null if there is nothing to do. */
  next(): number | null {
    const t = this.task
    if (t.phase !== 'working') return null
    const id = t.remaining.shift()
    if (id === undefined) return null
    const g = this.grains[id]!
    // If it moves it twice, what counts is where it came from the first time.
    if (!t.done.some((p) => p.id === id)) t.done.push({ id, from: g.place })
    g.place = t.destination
    if (t.remaining.length === 0) t.phase = 'done'
    return id
  }

  stop(): void {
    if (this.task.phase === 'working') this.task = { ...this.task, phase: 'stopped' }
  }

  /** Puts each grain back in the place it had. Reports which ones go back. */
  undo(): number[] {
    const t = this.task
    if (t.phase !== 'done' && t.phase !== 'stopped') return []
    for (const { id, from } of t.done) this.grains[id]!.place = from
    this.task = { phase: 'undone' }
    return t.done.map((p) => p.id)
  }

  correct(): void {
    if (!this.memory) return
    this.memory = { destination: this.memory.destination === 'left' ? 'right' : 'left', origin: 'corrected' }
    this.rethink()
  }

  forget(): void {
    if (!this.memory) return
    this.memory = null
    this.byHand.clear()
    this.rethink()
  }

  /** What it remembers has changed, and whatever plan there was is no longer valid. */
  private rethink(): void {
    if (this.task.phase === 'working') return
    if (this.mode === 'delegate') this.makePlan()
    else if (this.task.phase !== 'stopped') this.task = { phase: 'idle' }
  }

  /** Everything back in the tray and without memory, as on arrival. */
  reset(): void {
    for (const g of this.grains) g.place = 'tray'
    this.byHand.clear()
    this.mode = this.memory = this.lastMistake = null
    this.scored.clear()
    this.together = 0
    this.round = 1
    this.brought = []
    this.task = { phase: 'idle' }
  }

  /** Another pile falls and it is delegated. Now we see whether it remembers. */
  nextPile(): void {
    for (const g of this.grains) g.place = 'tray'
    this.round++
    this.task = { phase: 'idle' }
    this.choose('delegate')
  }

  /** It is moving grains, and in the meantime nobody else touches them. */
  get working(): boolean {
    return this.task.phase === 'working'
  }

  /** How many different beans the person has put in a bowl. */
  get score(): number {
    return this.scored.size
  }

  get finished(): boolean {
    return this.grains.every((g) => g.species !== RED_BEAN || g.place !== 'tray')
  }

  /** What has slipped into a bowl without being a red bean. */
  mistake(): string | null {
    if (this.lastMistake === null) return null
    return `Eso es ${SPECIES[this.lastMistake]!.one}. Si no lo querías ahí, sácalo.`
  }

  /** Where the memory comes from. */
  provenance(): string {
    if (!this.memory) return ''
    if (this.memory.origin === 'corrected') return 'Lo sé porque me has corregido.'
    if (this.memory.origin === 'told') return 'Lo sé porque me lo has dicho.'
    const n = this.countByHand(this.memory.destination)
    if (n === 0) return 'Lo sé porque te he visto hacerlo.'
    return `Lo sé porque has llevado allí ${n === 1 ? 'una judía roja' : `${n} judías rojas`}.`
  }
}
