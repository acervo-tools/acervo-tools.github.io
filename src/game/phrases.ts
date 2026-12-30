import { BLACK_BEAN, CHICKPEA, PEA, RED_BEAN, LENTIL, MAIZE } from '../grain/species.ts'
import type { Bowl, Game, Mode } from './logic.ts'

/**
 * What Caletre says in its panel, without a screen. All of it comes from how the game is right now, so no
 * card can say something that is no longer true.
 */

/** The three ways, with the names and the explanations of the application, and what the text field says. */
export const MODES: ReadonlyArray<{ mode: Mode; name: string; explanation: string; hint: string }> = [
  { mode: 'learn', name: 'Enséñame', explanation: 'Lo haces tú. Te digo cómo y compruebo cada paso.', hint: '¿Qué quieres aprender a hacer?' },
  { mode: 'assist', name: 'Ayúdame', explanation: 'A medias. Eliges qué pasos me dejas.', hint: '¿Qué hacemos a medias?' },
  { mode: 'delegate', name: 'Hazlo tú', explanation: 'Lo hago yo. Antes te enseño el plan.', hint: '¿Qué hago por ti?' },
]

/** What each bowl is called on the page. */
export const SIDES: Readonly<Record<Bowl, string>> = { left: 'izquierda', right: 'derecha' }

/** What someone who can tell them apart looks at. */
export const FEATURES: Readonly<Record<number, string>> = {
  [MAIZE]: 'maíz, con la punta clara',
  [PEA]: 'guisante, liso y redondo',
  [RED_BEAN]: 'judía roja, larga y curva',
  [CHICKPEA]: 'garbanzo, redondo y con pico',
  [LENTIL]: 'lenteja, plana como un disco',
  [BLACK_BEAN]: 'alubia negra, curva pero corta',
}

/** Right answers after which Caletre steps back. */
export const STEPS_BACK_AT = 3

const HEADLINES: Readonly<Record<Mode, string>> = {
  learn: 'Lo haces tú, y te enseña.',
  assist: 'Lo hacéis a medias.',
  delegate: 'Lo hace Caletre.',
}

/** The headline of the pane. */
export function headline({ mode, round, memory }: Game): string {
  if (mode === null) return 'Tú eliges cuál.'
  if (mode !== 'delegate' || round === 1) return HEADLINES[mode]
  return memory ? 'Y se acuerda para otra vez.' : 'Y olvida lo que le pidas.'
}

export type Order = 'left' | 'right' | 'authorise' | 'no' | 'plan' | 'undo'

export interface Card {
  title: string
  /** It waits for the person to do something. */
  waiting?: boolean
  steps?: ReadonlyArray<{ text: string; state: 'done' | 'now' | 'pending' }>
  line?: { text: string; state: 'marked' | 'running' | 'done' }
  note?: string
  /** Done and checked. */
  success?: string
  buttons?: ReadonlyArray<readonly [text: string, order: Order]>
}

/** What it says when it starts teaching. */
export function advice({ score }: Game): string {
  if (score >= STEPS_BACK_AT) return 'Ya le has cogido el punto. Sigue tú, que yo miro.'
  return `Las rojas son largas y se curvan.${score ? '' : ' Te he señalado una.'}`
}

const PRACTICE = ['Lleva la del aro a un cuenco, el que quieras.', 'Busca otra igual de larga y curva.', 'Una más y te dejo a ti.']

/** The steps of learning, which tick themselves off when they are done. */
export function practice({ score }: Game): Card {
  const waiting = score < STEPS_BACK_AT
  return {
    title: 'Distinguir una judía roja',
    waiting,
    steps: PRACTICE.map((text, k) => ({ text, state: k < score ? 'done' : k === score ? 'now' : 'pending' })),
    ...(waiting ? { note: `${score} de ${STEPS_BACK_AT}` } : { success: 'Lo has hecho tú.' }),
  }
}

export function together(game: Game): string {
  const n = game.brought.length
  if (game.finished) return `Ya están las ${game.beans}, entre los dos.`
  if (n) return n === 1 ? 'Te he acercado la que queda parecida. Decide tú.' : `Te he acercado ${n} que se le parecen. Decide tú.`
  return game.together ? 'Mueve otra, la que quieras.' : 'Mueve una, la que quieras, y te acerco las que se le parecen.'
}

/** The plan, its permission and its receipt. It is always the same card. */
export function plan({ task: t, beans }: Game): Card | null {
  const title = 'Separar las judías rojas'
  const remaining = 'remaining' in t ? t.remaining.length : 0
  // As a plan, the card counts what is left, and from then on the whole job. When the plan is corrected, one
  // already moved may have to be moved again.
  const total = 'remaining' in t && t.phase !== 'plan' ? new Set([...t.done.map((p) => p.id), ...t.remaining]).size : remaining
  const done = total - remaining
  const line = (state: 'marked' | 'running' | 'done') => {
    const which = total === 1 ? 'la judía roja que queda' : `las ${total} judías rojas${total < beans ? ' que quedan' : ''}`
    return { text: `Pasar ${which} al cuenco de la ${'destination' in t ? SIDES[t.destination] : ''}`, state }
  }
  const again = [['Ver el plan otra vez', 'plan']] as const
  switch (t.phase) {
    case 'idle':
      return null
    case 'question':
      return {
        title: '¿A qué cuenco las paso?',
        waiting: true,
        note: 'No sé dónde te gusta poner las judías rojas.',
        buttons: [['A la izquierda', 'left'], ['A la derecha', 'right']],
      }
    case 'plan':
      return {
        title,
        waiting: true,
        line: line('marked'),
        note: 'El resto se queda donde está. No se tira nada.',
        buttons: [[total === 1 ? 'Autorizar un paso' : `Autorizar ${total} pasos`, 'authorise'], ['No', 'no']],
      }
    case 'working':
      return { title, line: line('running'), note: `${done} de ${total}` }
    case 'done':
      return { title, line: line('done'), success: total === 1 ? 'He hecho el paso y lo he comprobado.' : `He hecho los ${total} pasos y los he comprobado.`, buttons: [['Deshacer', 'undo']] }
    case 'stopped':
      return { title, line: line('running'), note: done ? `He parado cuando llevaba ${done} de los ${total} pasos.` : 'He parado antes de empezar.', buttons: [['Seguir', 'plan'], ['Deshacer', 'undo']] }
    case 'refused':
      return { title, note: 'Has dicho que no. No he movido nada.', buttons: again }
    case 'undone':
      return { title, note: 'Lo he deshecho y todo ha vuelto a su sitio.', buttons: again }
    case 'nothing':
      return { title: 'No queda nada que mover', note: `Las judías rojas ya están en el cuenco de la ${SIDES[t.destination]}.` }
  }
}

export interface Remembered {
  title: string
  text: string
  /** How it knows. It is said when it is used. */
  origin?: string
}

/** What it remembers. With a couple of stray gestures there is nothing to remember yet. */
export function memory(game: Game): Remembered | null {
  const { memory: r, round, score } = game
  if (!r || (r.origin === 'seen' && round === 1 && score < STEPS_BACK_AT)) return null
  return {
    title: r.origin === 'corrected' ? 'Recuerdo corregido' : round === 1 ? 'Lo recordaré' : 'He tenido en cuenta un recuerdo',
    text: `Las judías rojas van al cuenco de la ${SIDES[r.destination]}.`,
    ...(round > 1 ? { origin: game.provenance() } : {}),
  }
}
