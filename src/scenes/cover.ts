import { GrainWord } from './word.ts'

/** The word fills the window, so here the letters are stretched more than anywhere else. */
const SLENDERNESS = 3.6
/** How many grains fit in a hand. */
const HANDFUL = 34

/**
 * The cover. Grain rains from one side of the window to the other and where there is a letter it stays, until
 * «acervo» can be read.
 */
export class Cover extends GrainWord {
  private readonly word: HTMLElement
  private readonly lines: HTMLElement[]
  private readonly header = document.querySelector('.header')!
  /** Waiting for someone to come back. */
  private empty = false

  constructor(node: HTMLElement) {
    super(node)
    this.word = node.querySelector('.cover__word')!
    this.lines = [...node.querySelectorAll<HTMLElement>('h1, p')]
  }

  /** With the type much enlarged the header grows, and in every section the text has to start further down. */
  override fit(): boolean {
    document.documentElement.style.setProperty('--header', `${Math.ceil(this.header.getBoundingClientRect().height)}px`)
    return super.fit()
  }

  compose(): void {
    const { x, y, width, height } = this.boxOf(this.word)
    this.floor = y + height
    this.keepClearOf(this.lines)
    this.write('acervo', { x, width, height }, { seed: 5, bottom: this.height + 40, slenderness: SLENDERNESS })
    if (!this.empty) this.fill!.pour()
  }

  override onAppear(): void {
    if (this.empty) this.play()
  }

  override reset(): void {
    this.empty = true
    super.reset()
  }

  override play(): void {
    this.empty = false
    super.play()
  }

  /** A handful that bounces on the word. */
  handful(x: number, y: number): void {
    const spread = this.radius * 5
    for (let k = 0; k < HANDFUL; k++) {
      const a = this.r() * 6.283
      const distance = Math.sqrt(this.r()) * spread
      const i = this.drop(x + Math.cos(a) * distance, y + Math.sin(a) * distance * 0.7, { vy: 120 })
      if (i >= 0) this.fill?.toss(i)
    }
    this.invalidate()
  }
}
