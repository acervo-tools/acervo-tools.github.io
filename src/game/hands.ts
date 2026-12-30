import { mustFind } from '../base/page.ts'
import type { Table } from '../scenes/table.ts'
import { SPECIES, type Species } from '../grain/species.ts'
import { FEATURES, SIDES, STEPS_BACK_AT } from './phrases.ts'
import type { Bowl, Game, Place } from './logic.ts'

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
/** With a finger, the grain goes this many pixels above it, so that it can be seen. */
const ABOVE_FINGER = 30
/** How long the finger has to be held still, in milliseconds, to drag the grain. With less, what moves is the page. */
const HOLD = 150
/** Moving less than this, in pixels, is not having moved. */
const STEADY = 8

/**
 * Moving grains by hand, with the mouse, with a finger or with the keyboard, and pointing at them with a ring
 * and their name.
 */
export class Hands {
  private readonly game: Game
  private readonly table: Table
  private readonly node: HTMLElement
  private readonly bowls: Record<Bowl, HTMLElement>
  private readonly focus = mustFind('#table-focus')
  private readonly notice = mustFind('#table-notice')
  private readonly ring = mustFind('#ring')
  private readonly tag = mustFind('#tag')
  /** The grain selected with the arrow keys. */
  private chosen = 0
  private byKeyboard = false
  private pointed: number | null = null
  private pressed: { x: number; y: number; t: number; finger: boolean } | null = null
  /** The finger has just landed on a grain and it is not known yet whether it wants it. */
  private holdTimer = 0

  /** Someone has picked up a grain. */
  onPickUp: () => void = () => {}
  /** A grain has been put down in a bowl, or in none. */
  onPutDown: (bowl: Bowl | null) => void = () => {}

  constructor(game: Game, table: Table) {
    this.game = game
    this.table = table
    this.node = table.node
    this.bowls = { left: mustFind('.bowl--left'), right: mustFind('.bowl--right') }
    table.onPaint = (marker) => this.placeMarker(marker)
    this.listenToPointer()
    this.listenToKeyboard()
  }

  /** Nobody is touching anything. At the start of learning, Caletre points at the first one. */
  rest(): void {
    const { game, table } = this
    if (table.held === null) this.node.classList.remove('with-grain')
    const showFirst = game.mode === 'learn' && game.score === 0 && table.held === null && table.settled
    const id = showFirst ? table.first() : null
    // Whoever plays with the keyboard starts with it too.
    if (id !== null) this.chosen = id
    this.pointAt(id, showFirst)
  }

  /** Carrying a grain with the mouse or a finger right now. */
  get dragging(): boolean {
    return this.pressed !== null && this.table.held !== null
  }

  /** Puts back whatever was left lifted when going on to something else. */
  letGo(): void {
    if (this.table.held === null) return
    this.table.letGo(null)
    this.pressed = null
    this.rest()
  }

  private pickUp(id: number, x?: number, y?: number): void {
    this.chosen = id
    this.pointAt(null)
    this.table.pickUp(id, x, y)
    this.node.classList.add('with-grain')
    this.onPickUp()
  }

  /** A tap without dragging leaves it lifted, waiting for the second one. */
  private leaveLifted(id: number, finger: boolean): void {
    const where = this.table.positionOf(id)
    this.table.carry(where.x, where.y)
    if (finger) this.pointAt(id)
  }

  private forgetPress(): void {
    clearTimeout(this.holdTimer)
    this.holdTimer = 0
    this.pressed = null
  }

  /** Marks the bowl they would go to. */
  markBowl(bowl: Place | null): void {
    for (const side of ['left', 'right'] as const) this.bowls[side].classList.toggle('waiting', side === bowl)
  }

  /** Shows the name of a grain, or its telltale sign while learning to recognise it. */
  pointAt(id: number | null, withRing = this.byKeyboard): void {
    this.pointed = id
    this.table.mark(id)
    if (id === null) {
      this.ring.hidden = this.tag.hidden = true
      return
    }
    const { species } = this.game.grains[id]!
    const teaching = this.game.mode === 'learn' && this.game.score < STEPS_BACK_AT
    this.ring.hidden = !withRing
    this.tag.hidden = !teaching && !this.byKeyboard
    this.tag.textContent = teaching ? FEATURES[species]! : SPECIES[species]!.name
    this.placeMarker(this.table.positionOf(id))
  }

  private placeMarker(marker: { x: number; y: number; r: number } | null): void {
    if (!marker || this.pointed === null) return
    const { canvas } = this.table
    const x = marker.x + canvas.offsetLeft
    const y = marker.y + canvas.offsetTop
    const d = marker.r * 2 + 16
    this.ring.style.cssText = `width:${d}px;height:${d}px;transform:translate(${x - d / 2}px,${y - d / 2}px)`
    const width = this.tag.offsetWidth
    const left = Math.max(4, Math.min(this.node.clientWidth - width - 4, x - width / 2))
    this.tag.style.transform = `translate(${left}px,${y - marker.r - 44}px)`
  }

  /** If it is no place at all, it goes back to where it was. */
  private putDown(id: number, place: Place | null, x?: number, y?: number): void {
    if (place !== null) this.game.move(id, place)
    this.table.letGo(place, x, y)
    this.node.classList.remove('with-grain')
    this.onPutDown(place === 'tray' ? null : place)
  }

  private listenToPointer(): void {
    const { node, table } = this
    const point = (e: PointerEvent): [number, number] => {
      const c = table.canvas.getBoundingClientRect()
      return [e.clientX - c.left, e.clientY - c.top]
    }

    // On touch screens, the page only stays still while a grain is being dragged.
    node.addEventListener('touchmove', (e) => this.dragging && !this.holdTimer && e.cancelable && e.preventDefault(), { passive: false })
    node.addEventListener('contextmenu', (e) => this.pressed?.finger && e.preventDefault())

    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.game.working) return
      this.byKeyboard = false
      const [x, y] = point(e)
      const alreadyHeld = table.held
      const finger = e.pointerType !== 'mouse'
      if (alreadyHeld !== null && !finger) {
        // With the second click, the waiting grain goes to wherever was clicked.
        this.putDown(alreadyHeld, table.vesselAt(x, y), x, y)
        return
      }
      const id = alreadyHeld ?? table.grainAt(x, y, finger ? 18 : 7)
      if (id === null) return
      this.pressed = { x, y, t: e.timeStamp, finger }
      if (finger) {
        // It can still be a tap, a drag or someone scrolling down the page.
        this.holdTimer = window.setTimeout(() => {
          this.holdTimer = 0
          if (table.held === null && !this.game.working) this.pickUp(id, x, y)
        }, HOLD)
        return
      }
      this.pickUp(id, x, y)
      node.setPointerCapture(e.pointerId)
    })

    node.addEventListener('pointermove', (e) => {
      const [x, y] = point(e)
      const p = this.pressed
      if (this.holdTimer) {
        if (p && Math.hypot(x - p.x, y - p.y) > STEADY) this.forgetPress()
        return
      }
      if (table.held !== null && !this.byKeyboard && (p || e.pointerType === 'mouse')) {
        table.carry(x, y - (p?.finger ? ABOVE_FINGER : 0))
        this.markBowl(table.vesselAt(x, y))
        return
      }
      if (e.pointerType !== 'mouse') return
      const id = this.game.working ? null : table.grainAt(x, y, 5)
      node.classList.toggle('over-grain', id !== null)
      if (id === null) this.rest()
      else this.pointAt(id)
    })

    node.addEventListener('pointerup', (e) => {
      const p = this.pressed
      const tap = this.holdTimer !== 0
      this.forgetPress()
      if (!p) return
      const [x, y] = point(e)
      const id = table.held
      if (tap) {
        // With a finger, the first tap lifts the grain and the second says where to.
        if (id !== null) return this.putDown(id, table.vesselAt(x, y), x, y)
        const touched = this.game.working ? null : table.grainAt(p.x, p.y, 18)
        if (touched === null) return
        this.pickUp(touched)
        this.leaveLifted(touched, true)
        return
      }
      if (id === null) return
      if (Math.hypot(x - p.x, y - p.y) < STEADY && e.timeStamp - p.t < 400) this.leaveLifted(id, p.finger)
      else this.putDown(id, table.vesselAt(x, y), x, y - (p.finger ? ABOVE_FINGER : 0))
    })
    node.addEventListener('pointercancel', () => {
      this.forgetPress()
      this.letGo()
    })
    // Lifting the finger also counts as leaving, but whatever was left lifted keeps its name.
    node.addEventListener('pointerleave', () => {
      node.classList.remove('over-grain')
      if (!this.byKeyboard && table.held === null) this.rest()
    })
  }

  private listenToKeyboard(): void {
    const { focus, table } = this
    focus.addEventListener('focus', () => {
      if (!focus.matches(':focus-visible')) return
      this.byKeyboard = true
      this.pointAt(this.chosen)
      this.describe(this.chosen)
    })
    focus.addEventListener('blur', () => {
      if (!this.byKeyboard) return
      if (table.held !== null) this.putDown(table.held, null)
      this.byKeyboard = false
      this.rest()
    })
    focus.addEventListener('keydown', (e) => {
      const arrow = ARROWS[e.key]
      const { held } = table
      if (!arrow && e.key !== 'Enter' && e.key !== ' ' && (e.key !== 'Escape' || held === null)) return
      e.preventDefault()
      if (this.game.working) {
        this.notice.textContent = 'Caletre está moviendo granos. Puedes detenerlo.'
        return
      }
      this.byKeyboard = true
      if (held !== null) this.putDownWithKey(held, e.key)
      else if (arrow) {
        this.chosen = table.neighbour(this.chosen, ...arrow)
        this.pointAt(this.chosen)
        this.describe(this.chosen)
      } else {
        this.pickUp(this.chosen)
        this.pointAt(this.chosen)
        this.notice.textContent = `Has cogido ${this.species(this.chosen).one}. Elige el cuenco con la flecha izquierda o la derecha.`
      }
    })
  }

  private putDownWithKey(id: number, key: string): void {
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const side = key === 'ArrowLeft' ? 'left' : 'right'
      this.putDown(id, side)
      this.notice.textContent = `${this.name(id)}, al cuenco de la ${SIDES[side]}.`
      this.chosen = this.nextAfter(id)
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      this.putDown(id, 'tray')
      this.notice.textContent = `${this.name(id)}, en la bandeja.`
      this.chosen = id
    } else {
      this.putDown(id, null)
      this.notice.textContent = `${this.name(id)}, donde estaba.`
      this.chosen = id
    }
    this.pointAt(this.chosen)
  }

  private species(id: number): Species {
    return SPECIES[this.game.grains[id]!.species]!
  }

  private name(id: number): string {
    return this.species(id).name
  }

  private describe(id: number): void {
    const { place } = this.game.grains[id]!
    this.notice.textContent = `${this.name(id)}, ${place === 'tray' ? 'en la bandeja' : `en el cuenco de la ${SIDES[place]}`}.`
  }

  /** After putting one down, the focus goes to the nearest one still in the tray. */
  private nextAfter(id: number): number {
    const p = this.table.positionOf(id)
    let [best, nearest] = [id, Infinity]
    for (const g of this.game.grains) {
      if (g.id === id || g.place !== 'tray') continue
      const q = this.table.positionOf(g.id)
      const d = Math.hypot(q.x - p.x, q.y - p.y)
      if (d < nearest) [best, nearest] = [g.id, d]
    }
    return best
  }
}
