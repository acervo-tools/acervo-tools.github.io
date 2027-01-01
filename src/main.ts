import { mustFind } from './base/page.ts'
import { Heartbeat } from './base/heartbeat.ts'
import { Journey } from './base/journey.ts'
import { Table } from './scenes/table.ts'
import { Bar } from './scenes/bar.ts'
import type { Scene } from './scenes/scene.ts'
import type { GrainScene } from './scenes/grain.ts'
import { Hebra } from './scenes/hebra.ts'
import { Piles } from './scenes/piles.ts'
import { Cover } from './scenes/cover.ts'
import { Game } from './game/logic.ts'
import { Controls } from './game/controls.ts'
import { Painter } from './painting/painter.ts'
import { speak } from './languages/caletre.ts'

const prefersStill = matchMedia('(prefers-reduced-motion: reduce)')

function start(): void {
  const painter = Painter.create()
  if (!painter) {
    // Everything can still be read, but the controls are removed, since without grain they would do nothing.
    document.documentElement.classList.add('no-grain')
    return
  }
  const heartbeat = new Heartbeat(painter, prefersStill.matches)
  prefersStill.addEventListener('change', () => heartbeat.setStill(prefersStill.matches))

  const cover = new Cover(mustFind('#scene-cover'))
  heartbeat.add(cover)
  withHand(cover, cover.node)
  withHandful(cover)

  const piles = new Piles(mustFind('#scene-piles'))
  heartbeat.add(piles)
  withHand(piles)

  const game = new Game({ total: 90, beans: 24, seed: 7 })
  const table = new Table(mustFind('#table'), game)
  new Controls(game, table)
  heartbeat.add(table)

  const hebra = new Hebra(mustFind('#scene-hebra'))
  heartbeat.add(hebra)
  withHand(hebra)

  const bar = new Bar(mustFind('#scene-install'))
  heartbeat.add(bar)

  new Journey(
    heartbeat,
    new Map<string, Scene>([
      ['#acervo', cover],
      ['#purpose', piles],
      ['#caletre', table],
      ['#hebra', hebra],
      ['#install', bar],
    ]),
  )

  let timer = 0
  const measure = (): void => {
    clearTimeout(timer)
    timer = window.setTimeout(() => heartbeat.measure(), 140)
  }
  addEventListener('resize', measure)
  // The text changes size even when the window does not.
  const watcher = new ResizeObserver(measure)
  for (const e of document.querySelectorAll('.header > *, .cover__face :is(h1, p), :is(.purpose__text, .hebra__text) > *, .pile, .hebra__names p')) watcher.observe(e)
}

/**
 * The menu marks the section you are in, if it has a link. It is the one crossing a line a little above the
 * centre of the window.
 */
function markSection(): void {
  const links = [...document.querySelectorAll('.menu a')]
  const watcher = new IntersectionObserver(
    (entries) => {
      const here = entries.findLast((e) => e.isIntersecting)
      if (!here) return
      for (const a of links) {
        if (a.getAttribute('href') === `#${here.target.id}`) a.setAttribute('aria-current', 'true')
        else a.removeAttribute('aria-current')
      }
    },
    { rootMargin: '-40% 0px -60% 0px' },
  )
  for (const e of document.querySelectorAll('main > section')) watcher.observe(e)
}

/**
 * Clicking the link of a section glides to it. Whoever opens the page already at one is left there directly,
 * because in Safari's engine that journey sometimes stopped halfway.
 */
function glide(): void {
  document.addEventListener('click', () => document.documentElement.classList.add('smooth-scroll'), { capture: true, once: true })
}

/** The pointer stirs the grain, including any passing in front of a text. */
function withHand(scene: GrainScene, ...zones: HTMLElement[]): void {
  const { node, canvas } = scene
  let last: { x: number; y: number; t: number } | null = null
  const move = (x: number, y: number, t: number): void => {
    if (last) {
      const dt = Math.max(4, t - last.t) / 1000
      const maxSpeed = 1500
      const vx = Math.max(-maxSpeed, Math.min(maxSpeed, (x - last.x) / dt))
      const vy = Math.max(-maxSpeed, Math.min(maxSpeed, (y - last.y) / dt))
      if (Math.hypot(vx, vy) > 40) scene.stir(x, y, vx * 0.7, vy * 0.7)
    }
    last = { x, y, t }
  }
  for (const zone of zones.length ? zones : [node.parentElement!]) {
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return
      const box = canvas.getBoundingClientRect()
      move(e.clientX - box.left, e.clientY - box.top, e.timeStamp)
    })
    zone.addEventListener('pointerleave', () => (last = null))
    // When swiping with a finger the page scrolls and the pointer is cancelled, but the hand still passes
    // over the grain and it has to show.
    zone.addEventListener(
      'touchmove',
      (e) => {
        const finger = e.touches[0]!
        const box = canvas.getBoundingClientRect()
        move(finger.clientX - box.left, finger.clientY - box.top, e.timeStamp)
      },
      { passive: true },
    )
    zone.addEventListener('touchend', () => (last = null), { passive: true })
  }
}

/** How far the hand can move between pressing and releasing for it to still be a click. */
const STEADY = 5

/** Clicking where nothing is written throws in a handful. */
function withHandful(scene: Cover): void {
  const { node, canvas } = scene
  const onText = (e: Event): boolean => (e.target as Element).closest('h1, p, a, button') !== null
  let pressed = { x: 0, y: 0 }
  node.addEventListener('mousedown', (e) => {
    pressed = { x: e.clientX, y: e.clientY }
    // When clicking several times in a row, the browser would select the nearest paragraph.
    if (e.detail > 1 && !onText(e)) e.preventDefault()
  })
  node.addEventListener('click', (e) => {
    // Whoever clicks on the text, or drags, is selecting or following a link, not throwing grain.
    if (onText(e) || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > STEADY) return
    const box = canvas.getBoundingClientRect()
    scene.handful(e.clientX - box.left, e.clientY - box.top)
  })
}

/** Whoever picks a language finds the page in it next time. Until then nothing is stored. */
function rememberLanguage(): void {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.languages a')) {
    // Opened with a double click there is no server to look for the page inside a folder.
    if (location.protocol === 'file:') a.href += 'index.html'
    a.addEventListener('click', () => {
      try {
        localStorage.setItem('acervo-language', a.lang)
      } catch {
        // With storage turned off, the link works all the same.
      }
    })
  }
}

speak(document.documentElement.lang)
// The menu has no grain, so it works even without WebGL.
markSection()
rememberLanguage()
glide()
// The text first. The grain waits until the browser has painted the page.
requestAnimationFrame(() => setTimeout(start))
