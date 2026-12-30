/** Finds an element that has to exist and, if it is missing, says which one. */
export function mustFind<T extends HTMLElement>(selector: string, inside: ParentNode = document): T {
  const e = inside.querySelector<T>(selector)
  if (!e) throw new Error(`Missing ${selector} on the page`)
  return e
}

/** The longest the second click of a double click takes, in milliseconds. */
const DOUBLE_CLICK = 320

/**
 * If this is the second click of a double click and the buttons have just changed under the mouse, it was
 * meant for the previous one. The keyboard always counts.
 */
export const isStrayClick = (e: MouseEvent, changedAt: number): boolean =>
  e.detail > 1 && performance.now() - changedAt < DOUBLE_CLICK
