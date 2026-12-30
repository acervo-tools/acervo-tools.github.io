import { clamp } from './numbers.ts'

/**
 * A long section with a pane inside that stays pinned while its run, the stretch of scroll that belongs to
 * it, goes by. It only happens where the pane fits whole and motion is allowed. Otherwise the section scrolls
 * past like the others.
 */
export class PinnedPane {
  private static readonly all: PinnedPane[] = []
  private static readonly watcher = new ResizeObserver(() => PinnedPane.realign())

  private readonly section: HTMLElement
  private readonly pane: HTMLElement
  private wasPinned: boolean
  /** Where the section started and ended the last time it was looked at. */
  private start = 0
  private end = 0
  /** The point it was at the last time it was seen pinned. */
  private last = 0

  constructor(pane: HTMLElement) {
    this.pane = pane
    this.section = pane.closest('section')!
    this.wasPinned = this.pinned
    this.look()
    addEventListener('scroll', () => this.look(), { passive: true })
    PinnedPane.all.push(this)
    PinnedPane.watcher.observe(this.section)
    PinnedPane.watcher.observe(pane)
  }

  get pinned(): boolean {
    return getComputedStyle(this.pane).position === 'sticky'
  }

  /** How far along its run it is. 0 when it gets pinned and 1 when it is released. */
  get point(): number {
    return -this.section.getBoundingClientRect().top / this.travel
  }

  /** How far it is from arriving when scrolling down, in window heights. */
  get toGo(): number {
    return this.section.getBoundingClientRect().top / innerHeight
  }

  private get travel(): number {
    return Math.max(1, this.section.offsetHeight - this.pane.offsetHeight)
  }

  /** The page scrolls down to that point. It never goes up. */
  scrollDownTo(point: number): void {
    if (!this.pinned || this.point >= point) return
    scrollTo({ top: scrollY + this.section.getBoundingClientRect().top + point * this.travel, behavior: 'smooth' })
  }

  /**
   * When a pane stops being pinned, or the other way round, its section changes height and what is being read
   * must not jump. They usually all change at once, so it is corrected only once, with the one closest to
   * what is being read, which already accounts for the changes in the ones above.
   */
  static realign(): void {
    const inOrder = [...PinnedPane.all].sort((a, b) => a.section.offsetTop - b.section.offsetTop)
    for (const v of inOrder) v.measure()
    const jump = inOrder.map((v) => v.shift()).findLast((d) => d !== null)
    if (jump) scrollBy({ top: jump, behavior: 'instant' })
    for (const v of inOrder) v.look()
  }

  private measure(): void {
    // With very large text the pane grows, and pinned it would hide what is at the bottom. It is always
    // measured as if it fitted, because once let go the text may take up less.
    this.section.classList.remove('too-tall')
    this.section.classList.toggle('too-tall', this.pane.offsetHeight > innerHeight + 1)
  }

  /**
   * How far what is being read has moved because this one changed. Nothing to say if it has not changed or
   * was further down.
   */
  private shift(): number | null {
    if (this.pinned === this.wasPinned) return null
    this.wasPinned = !this.wasPinned
    const { top, bottom } = this.section.getBoundingClientRect()
    if (this.end < innerHeight - 1) return bottom - this.end
    if (this.start > 2) return null
    // It filled the window and is pinned again, so it carries on from where it was.
    if (this.wasPinned && this.start > -2) return top + this.last * this.travel
    return top
  }

  private look(): void {
    // If it has just changed and has not been realigned yet, what counts is what was there before.
    if (this.pinned !== this.wasPinned) return
    const { top, bottom } = this.section.getBoundingClientRect()
    this.start = top
    this.end = bottom
    if (this.wasPinned) this.last = clamp(this.point, 0, 1)
  }
}
