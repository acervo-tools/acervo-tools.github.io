/**
 * Under strain, the least that passes between one image and the next, in milliseconds. That is two refreshes
 * at 120 per second, or one at 60.
 */
const RELAXED_GAP = 13
/**
 * Each late refresh adds three and each one on time takes one away. Past this, the machine cannot keep up
 * with all of them.
 */
const PATIENCE = 12

/**
 * Decides on which refreshes the falling grain is painted. While the machine keeps up, on all of them,
 * because it looks smoother. If it misses many, on every other one, because fewer images at an even pace look
 * better.
 */
export class Pacer {
  /** How long the screen takes to refresh, which is the shortest gap seen so far. */
  private refresh = Infinity
  private strain = 0
  private sincePaint = 0

  /**
   * `gap` milliseconds have passed since the previous refresh, or 0 if something has just started moving. Is
   * this one painted?
   */
  due(gap: number): boolean {
    if (gap === 0) {
      this.refresh = Infinity
      this.strain = 0
    } else if (this.strain <= PATIENCE) {
      this.refresh = Math.min(this.refresh, gap)
      this.strain = Math.max(0, this.strain + (gap > this.refresh * 1.5 ? 3 : -1))
    }
    this.sincePaint += gap
    if (this.strain > PATIENCE && this.sincePaint < RELAXED_GAP) return false
    this.sincePaint = 0
    return true
  }
}
