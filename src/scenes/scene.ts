import type { Painter } from '../painting/painter.ts'

/**
 * A scene has a piece of the page, a canvas and some grain. The heartbeat decides when it moves forward and
 * when it is painted, and the scene only knows how to do it.
 */
export abstract class Scene {
  readonly node: HTMLElement
  readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  width = 0
  height = 0
  dpr = 1
  composed = false
  /** There is something new to paint even if nothing moves. */
  dirty = true
  /** In still mode the motion has to be resolved at once and the end shown. */
  pending = true
  /** With reduced motion the changes are seen already done, without the way there. */
  instant = false
  /** Seconds gone by since the last step. Set by the heartbeat. */
  remainder = 0
  /** Someone is on the way to another part. Nothing starts here, because nobody would see it. */
  onHold = false
  /** Set by the heartbeat. */
  requestFrame: () => void = () => {}

  constructor(node: HTMLElement) {
    this.node = node
    this.canvas = node.querySelector('canvas')!
    this.ctx = this.canvas.getContext('2d')!
  }

  /** Fits the canvas to its box. Returns whether it has changed size. */
  fit(): boolean {
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    if (width === this.width && height === this.height && dpr === this.dpr) return false
    this.width = width
    this.height = height
    this.dpr = dpr
    this.canvas.width = Math.round(width * dpr)
    this.canvas.height = Math.round(height * dpr)
    // With another size the canvas goes blank. Until it is painted, the drawing comes back.
    this.node.classList.remove('painted')
    this.dirty = true
    return true
  }

  /** Measures and composes if needed. It is the expensive part, and it is done before it comes into view. */
  prepare(painter: Painter): void {
    const changed = this.fit()
    if (this.width === 0 || this.height === 0) return
    if (changed || !this.composed) this.compose(painter)
    else if (this.layoutShifted()) this.relayout(painter)
    else return
    this.composed = true
    this.pending = true
    this.dirty = true
  }

  /** The canvas measures the same, but something the scene takes into account has moved. */
  protected layoutShifted(): boolean {
    return false
  }

  /** What is done then, which is nearly always to compose again. */
  protected relayout(painter: Painter): void {
    this.compose(painter)
  }

  draw(painter: Painter): void {
    if (this.canvas.width === 0 || this.canvas.height === 0) return
    painter.begin(this.canvas.width, this.canvas.height)
    this.paint(painter)
    // If the card was lost halfway through, better the previous picture than an empty canvas.
    if (painter.lost) return
    painter.deliver(this.ctx)
    this.dirty = false
    this.node.classList.add('painted')
  }

  /** Asks for a change to show. It animates it if it can and, if not, jumps to the end. */
  invalidate(): void {
    this.pending = true
    this.dirty = true
    this.requestFrame()
  }

  /** Position of an element of the page within the canvas. */
  protected boxOf(e: Element): { x: number; y: number; width: number; height: number } {
    const a = this.canvas.getBoundingClientRect()
    const b = e.getBoundingClientRect()
    return { x: b.left - a.left, y: b.top - a.top, width: b.width, height: b.height }
  }

  /** The graphics card has come back empty and everything has to be painted again, without moving anything. */
  restore(): void {
    this.dirty = true
  }

  /** Someone has asked for less motion, or has stopped asking for it. */
  onMotionChange(): void {}

  /** The first time it is seen. */
  onAppear(): void {}

  /** The journey is over. If it was waiting to start, it can. */
  onRelease(): void {}

  /** It is left with nothing, waiting for someone to arrive. */
  reset(): void {}

  /** It falls whole, from the beginning. */
  play(): void {}

  /** What has to end up at the top of the window for the section to count as reached. */
  get anchor(): Element {
    return this.node.closest('section')!
  }

  protected get inView(): boolean {
    const { top, bottom } = this.canvas.getBoundingClientRect()
    return bottom > 0 && top < innerHeight
  }

  /** Clears what is painted without waiting for its turn. */
  protected clearCanvas(): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.dirty = true
  }

  /** Called at the start and every time the size changes. */
  abstract compose(painter: Painter): void
  abstract advance(dt: number): void
  /** Is anything still moving? */
  abstract get active(): boolean
  /** It knows where what moves is between one step and the next, so it can be painted on any screen refresh. */
  get smooth(): boolean {
    return false
  }
  /** It moves things in front of text. */
  get crossesText(): boolean {
    return false
  }
  protected abstract paint(painter: Painter): void
}
