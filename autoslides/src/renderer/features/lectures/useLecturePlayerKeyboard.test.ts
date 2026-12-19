import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const dialog = vi.hoisted(() => ({ open: false }))
vi.mock('@shared/ui/dialog', () => ({ activeDialog: () => (dialog.open ? {} : null) }))

import { useLecturePlayerKeyboard } from './useLecturePlayerKeyboard'

// Tests run without a DOM: an element is its tag, whether it is a control, and its place.
const element = (tagName: string, { pressable = false } = {}) => ({
  tagName,
  isContentEditable: false,
  closest: (selector: string) => (pressable && selector.startsWith('button') ? {} : null),
})

const body = element('BODY')
const inside = element('DIV')
const button = element('BUTTON', { pressable: true })
const seekBar = element('INPUT')
const elsewhere = element('BUTTON', { pressable: true })

let inert = false
let panelOpen = false
const root = {
  closest: () => (inert ? {} : null),
  contains: (el: unknown) => el === inside || el === button || el === seekBar,
}
const doc = { body, fullscreenElement: null as unknown }
let win: EventTarget

const calls = {
  togglePlay: vi.fn(), seekBy: vi.fn(), adjustVolume: vi.fn(), toggleMute: vi.fn(), back: vi.fn(),
  closePanels: vi.fn(() => { const was = panelOpen; panelOpen = false; return was }),
}
const keyboard = useLecturePlayerKeyboard({ root: () => root as unknown as HTMLElement, ...calls })

const press = (code: string, target: object = body, extra: object = {}, handled = false) => {
  const event = new Event('keydown', { cancelable: true })
  for (const [key, value] of Object.entries({ code, target, ...extra })) {
    Object.defineProperty(event, key, { value })
  }
  if (handled) event.preventDefault()
  win.dispatchEvent(event)
  return event
}

beforeEach(() => {
  win = new EventTarget()
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
  inert = panelOpen = dialog.open = false
  doc.fullscreenElement = null
  vi.clearAllMocks()
  keyboard.attach()
})
afterEach(() => vi.unstubAllGlobals())

describe('useLecturePlayerKeyboard', () => {
  it('seeks with nothing focused, as after entering fullscreen by mouse', () => {
    doc.fullscreenElement = inside
    expect(press('ArrowRight').defaultPrevented).toBe(true)
    press('ArrowLeft')
    press('ArrowRight', body, { shiftKey: true })
    press('ArrowLeft', body, { shiftKey: true })
    expect(calls.seekBy.mock.calls).toEqual([[5], [-5], [10], [-10]])
  })

  it('plays, mutes and changes the volume', () => {
    press('Space')
    press('KeyM')
    press('ArrowUp')
    press('ArrowDown')
    expect(calls.togglePlay).toHaveBeenCalledOnce()
    expect(calls.toggleMute).toHaveBeenCalledOnce()
    expect(calls.adjustVolume.mock.calls).toEqual([[0.05], [-0.05]])
  })

  it('leaves Space to a focused button, and arrows still seek', () => {
    press('Space', button)
    press('ArrowRight', button)
    expect(calls.togglePlay).not.toHaveBeenCalled()
    expect(calls.seekBy).toHaveBeenCalledOnce()
  })

  it('leaves keys alone that something else owns', () => {
    press('ArrowUp', inside, {}, true) // a resize handle took it
    press('ArrowRight', seekBar)
    press('ArrowRight', body, { metaKey: true })
    dialog.open = true
    press('ArrowRight')
    dialog.open = false
    inert = true // another page is shown
    press('ArrowRight')
    press('Escape')
    expect(calls.adjustVolume).not.toHaveBeenCalled()
    expect(calls.seekBy).not.toHaveBeenCalled()
    expect(calls.back).not.toHaveBeenCalled()
  })

  it('Escape closes a popover first, then leaves the player', () => {
    panelOpen = true
    press('Escape', button)
    expect(calls.back).not.toHaveBeenCalled()
    press('Escape', button)
    expect(calls.back).toHaveBeenCalledOnce()
  })

  it('Escape does not leave the player from fullscreen, while held, or from another part of the window', () => {
    doc.fullscreenElement = inside
    press('Escape')
    doc.fullscreenElement = null
    press('Escape', body, { repeat: true })
    press('Escape', elsewhere)
    expect(calls.back).not.toHaveBeenCalled()
  })

  it('stops listening once detached', () => {
    keyboard.detach()
    press('ArrowRight')
    expect(calls.seekBy).not.toHaveBeenCalled()
  })
})
