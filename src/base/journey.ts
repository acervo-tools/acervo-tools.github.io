import type { Scene } from '../scenes/scene.ts'
import type { Heartbeat } from './heartbeat.ts'

/**
 * This close to its place, in window heights, it counts as arrived, so that the final slowdown keeps nobody
 * waiting.
 */
const NEAR = 0.12
/** After standing still this long, in milliseconds, the journey is over, whether it has arrived or not. */
const HALT = 300

/**
 * Going to another section with a link. Someone who scrolls watches the grain fall, but someone who jumps
 * does not. So whatever is crossed on the way does not start, and the section being visited empties and falls
 * whole on arrival.
 */
export class Journey {
  private readonly heartbeat: Heartbeat
  private readonly destinations: ReadonlyMap<string, Scene>
  private frame = 0

  constructor(heartbeat: Heartbeat, destinations: ReadonlyMap<string, Scene>) {
    this.heartbeat = heartbeat
    this.destinations = destinations
    document.addEventListener('click', (e) => {
      const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]')
      // With a modifier key held it opens in another tab, and nobody goes anywhere here.
      if (link && !e.defaultPrevented && !e.button && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) this.go(link.hash)
    })
    if (location.hash) this.go(location.hash)
  }

  private go(anchor: string): void {
    // Without motion there is no fall to miss, because everything is already done.
    if (this.heartbeat.still) return
    cancelAnimationFrame(this.frame)
    this.heartbeat.hold(true)
    let destination = this.destinations.get(anchor)
    if (destination) this.heartbeat.empty(destination)
    const far = (): number => Math.abs(destination!.anchor.getBoundingClientRect().top) / innerHeight
    const arrive = (): void => {
      destination!.play()
      destination = undefined
    }
    let [last, since] = [NaN, 0]
    const look = (now: number): void => {
      if (destination && far() < NEAR) arrive()
      if (scrollY !== last) [last, since] = [scrollY, now]
      if (now - since < HALT) {
        this.frame = requestAnimationFrame(look)
        return
      }
      if (destination && far() < 0.5) arrive()
      this.heartbeat.hold(false)
    }
    this.frame = requestAnimationFrame(look)
  }
}
