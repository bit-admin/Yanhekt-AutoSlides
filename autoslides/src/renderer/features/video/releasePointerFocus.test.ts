import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, type ObjectDirective } from 'vue'
import { vReleasePointerFocus } from './releasePointerFocus'

// Tests run without a DOM: focus is `doc.activeElement`, and an inert element cannot take it.
const doc: { body: unknown; activeElement: unknown } = { body: {}, activeElement: null }
class FakeElement extends EventTarget {
  inert = false
  constructor(private readonly tabindex = false) { super() }
  hasAttribute() { return this.tabindex }
  contains() { return true }
  closest(selector: string): unknown { return selector.startsWith('button') ? this : null }
  focus() { if (!this.inert) doc.activeElement = this }
  blur() { if (doc.activeElement === this) doc.activeElement = doc.body }
}

const mount = (root: FakeElement) => (vReleasePointerFocus as ObjectDirective).mounted!(
  root as unknown as HTMLElement, {} as never, {} as never, null as never)

const click = async (root: FakeElement, control: FakeElement, detail = 1) => {
  control.focus()
  const event = new Event('click')
  Object.defineProperty(event, 'target', { value: control })
  Object.defineProperty(event, 'detail', { value: detail })
  root.dispatchEvent(event)
  await nextTick()
  await nextTick()
}

beforeEach(() => {
  vi.stubGlobal('document', doc)
  vi.stubGlobal('Element', FakeElement)
})
afterEach(() => vi.unstubAllGlobals())

describe('v-release-pointer-focus', () => {
  it('gives focus to a focusable root', async () => {
    const root = new FakeElement(true)
    mount(root)
    await click(root, new FakeElement())
    expect(doc.activeElement).toBe(root)
  })

  it('lets go of the control when the root is inert, as in fullscreen', async () => {
    const root = new FakeElement(true)
    root.inert = true
    mount(root)
    await click(root, new FakeElement())
    expect(doc.activeElement).toBe(doc.body)
  })

  it('lets go of the control when the root takes no focus', async () => {
    const root = new FakeElement()
    mount(root)
    await click(root, new FakeElement())
    expect(doc.activeElement).toBe(doc.body)
  })

  it('keeps focus on a control pressed by keyboard', async () => {
    const root = new FakeElement(true)
    const control = new FakeElement()
    mount(root)
    await click(root, control, 0)
    expect(doc.activeElement).toBe(control)
  })
})
