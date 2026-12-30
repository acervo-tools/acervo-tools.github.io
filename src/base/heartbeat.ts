import type { Scene } from '../scenes/scene.ts'
import type { Painter } from '../painting/painter.ts'
import { Pacer } from './pacer.ts'

const STEP = 1 / 60
/** In still mode, how long each frame may spend calculating without the page getting stuck. */
const STILL_BUDGET = 9

/**
 * The loop that moves and paints every scene. It advances only the ones that are in view and have something
 * to move, and when everything is asleep it stops completely.
 */
export class Heartbeat {
  private readonly painter: Painter
  private readonly scenes = new Map<Scene, boolean>()
  /** The canvas is watched and not its box, because it can stick out above it, in front of some text. */
  private readonly byCanvas = new Map<Element, Scene>()
  private readonly seen = new Set<Scene>()
  private readonly watcher: IntersectionObserver
  private readonly scout: IntersectionObserver
  private frame = 0
  private last = 0
  private accumulated = 0
  private readonly pacer = new Pacer()
  /** Changes appear already done, without showing the way there. */
  still: boolean
  /** The ones moving in view. */
  private readonly moving = new Set<Scene>()

  constructor(painter: Painter, still: boolean) {
    this.painter = painter
    this.still = still
    this.watcher = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const scene = this.byCanvas.get(e.target)
        if (!scene) continue
        this.scenes.set(scene, e.isIntersecting)
        if (!e.isIntersecting) continue
        scene.prepare(painter)
        this.reveal(scene)
      }
      this.request()
    })
    // Half a screen before it is seen, the scene is already composed.
    this.scout = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) this.byCanvas.get(e.target)?.prepare(painter)
      },
      { rootMargin: '50% 0px' },
    )
    document.addEventListener('visibilitychange', () => this.request())
    // While the graphics card is lost, each canvas keeps its last image. If that happens with grain in
    // mid-air in front of some text, it would stay there, so in that case the still drawing comes back.
    painter.onLost(() => {
      for (const scene of this.moving) if (scene.crossesText) scene.node.classList.remove('painted')
      this.moving.clear()
    })
    painter.onRestored(() => {
      for (const scene of this.scenes.keys()) scene.restore()
      this.request()
    })
  }

  /** Someone asks for less motion, or stops asking. Whatever is halfway finishes at once instead of freezing. */
  setStill(v: boolean): void {
    if (v === this.still) return
    this.still = v
    for (const scene of this.scenes.keys()) {
      scene.instant = v
      scene.dirty = true
      if (v) scene.pending = true
      scene.onMotionChange()
    }
    this.request()
  }

  private reveal(scene: Scene): void {
    if (scene.onHold || this.seen.has(scene)) return
    this.seen.add(scene)
    scene.onAppear()
  }

  /** On the way to another section none of them starts. Once there, the ones in view do. */
  hold(v: boolean): void {
    for (const [scene, visible] of this.scenes) {
      scene.onHold = v
      if (v) continue
      if (visible) this.reveal(scene)
      scene.onRelease()
    }
    this.request()
  }

  /** As if it had never been seen. */
  empty(scene: Scene): void {
    this.seen.delete(scene)
    scene.reset()
  }

  add(scene: Scene): void {
    scene.requestFrame = () => this.request()
    scene.instant = this.still
    this.scenes.set(scene, false)
    this.byCanvas.set(scene.canvas, scene)
    this.watcher.observe(scene.canvas)
    this.scout.observe(scene.canvas)
  }

  /** When the window changes, only what has really changed size is composed again. */
  measure(): void {
    for (const scene of this.scenes.keys()) if (scene.composed) scene.prepare(this.painter)
    this.request()
  }

  request(): void {
    if (this.frame || document.hidden) return
    this.frame = requestAnimationFrame(this.beat)
  }

  private readonly beat = (now: number): void => {
    this.frame = 0
    if (document.hidden || this.painter.lost) {
      this.last = 0
      return
    }
    let more = false
    if (this.still) {
      this.moving.clear()
      more = this.resolve()
      this.last = 0
    } else {
      const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : STEP
      const due = this.pacer.due(this.last ? now - this.last : 0)
      this.last = now
      this.accumulated = Math.min(STEP * 2, this.accumulated + dt)
      let steps = 0
      while (this.accumulated >= STEP * 0.98) {
        this.accumulated -= STEP
        steps++
      }
      for (const [scene, visible] of this.scenes) {
        const active = visible && scene.composed && scene.active
        if (active) this.moving.add(scene)
        else this.moving.delete(scene)
        if (!visible || !scene.composed) continue
        if (active) {
          for (let i = 0; i < steps; i++) scene.advance(STEP)
          if (scene.smooth ? due : steps) scene.dirty = true
          more = true
        }
        scene.remainder = this.accumulated
        if (scene.dirty) scene.draw(this.painter)
      }
      if (!more) this.last = 0
    }
    if (more) this.request()
  }

  /** Calculates until it is at rest without showing the way there, and paints only the result. */
  private resolve(): boolean {
    const deadline = performance.now() + STILL_BUDGET
    let more = false
    for (const [scene, visible] of this.scenes) {
      if (!visible || !scene.composed) continue
      if (scene.pending) {
        while (scene.active && performance.now() < deadline) scene.advance(STEP)
        if (scene.active) {
          more = true
          continue
        }
        scene.pending = false
        scene.dirty = true
      }
      if (scene.dirty) scene.draw(this.painter)
    }
    return more
  }
}
