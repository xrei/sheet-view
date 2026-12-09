/** @jsxImportSource preact */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, screen} from '@testing-library/dom'
import {Component, createPortal, render} from 'preact'
import type {ComponentChildren} from 'preact'
import {useState} from 'preact/hooks'

import {
  SheetHost,
  SheetPortal,
  createSheets,
  useSheetLayout,
  useSheetPortalTarget,
} from '../src/preact'
import type {
  SheetLayoutValue,
  SheetPortalTargetOptions,
  SheetPreactProps,
  SheetPublicHandle,
  Sheets,
} from '../src/preact'
import {mockMatchMedia} from './helpers'
import {act, mount, unmountAll} from './preactHelpers'

const dialogs = (): HTMLDialogElement[] => [
  ...document.querySelectorAll<HTMLDialogElement>('dialog[data-sheet-part="root"]'),
]
const part = (name: string, root: ParentNode = document): HTMLElement =>
  root.querySelector(`[data-sheet-part="${name}"]`) as HTMLElement
const layerOf = (
  dialog: HTMLDialogElement | undefined,
  name: string,
): HTMLElement => part(name, dialog!)

/** The children of `layer` other than its sentinel. */
const contentOf = (layer: HTMLElement): Element[] =>
  [...layer.children].filter(
    (el) => el.getAttribute('data-sheet-part') !== 'layer-sentinel',
  )

// The dismiss verdict is taken at pointerdown, so a press is both events.
const press = (el: Element): void => {
  fireEvent.pointerDown(el)
  fireEvent.click(el)
}

/** Counts its mounts, and keeps a click count only a remount would reset. */
let mounts = 0
function Counter({label}: {label: string}): ComponentChildren {
  const [clicks, setClicks] = useState(() => {
    mounts++
    return 0
  })
  return (
    <button type="button" onClick={() => setClicks((n) => n + 1)}>
      {label} {clicks}
    </button>
  )
}

/** Renders `children` once and never again: only context can reach past it. */
class Frozen extends Component<{children: ComponentChildren}> {
  override shouldComponentUpdate(): boolean {
    return false
  }
  override render(): ComponentChildren {
    return this.props.children
  }
}

describe('Preact popovers inside a sheet', () => {
  let sheets: Sheets

  function open(props: SheetPreactProps): SheetPublicHandle {
    let handle!: SheetPublicHandle
    act(() => {
      handle = sheets.open(props)
    })
    return handle
  }

  function close(handle: SheetPublicHandle): void {
    act(() => handle.close())
  }

  /** Runs the exit to its teardown. Needs fake timers. */
  function finishExit(): void {
    act(() => {
      vi.advanceTimersByTime(600)
    })
  }

  beforeEach(() => {
    mounts = 0
    sheets = createSheets()
    mount(<SheetHost instance={sheets} />)
  })

  afterEach(() => {
    unmountAll()
    sheets.__resetForTests()
    // Runs the sweep of a parked layer, so no receiver leaks into a later test.
    if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('<SheetPortal> in a slot', () => {
    it('mounts into the anchored layer by default, and the viewport layer on request', () => {
      open({
        title: 'A',
        content: () => (
          <>
            <SheetPortal>
              <span>anchored child</span>
            </SheetPortal>
            <SheetPortal layer="viewport">
              <span>viewport child</span>
            </SheetPortal>
          </>
        ),
      })
      expect(part('anchor-layer').textContent).toBe('anchored child')
      expect(part('viewport-layer').textContent).toBe('viewport child')
      expect(part('anchor-layer').parentElement).toBe(part('card'))
      expect(part('viewport-layer').parentElement).toBe(part('toplayer'))
    })

    it('wraps children in one boxless, click-armed host per portal', () => {
      // display:contents generates no box, so the host cannot swallow a
      // backdrop press or the drag gesture.
      open({
        title: 'A',
        content: () => (
          <>
            <SheetPortal>
              <span>anchored child</span>
            </SheetPortal>
            <SheetPortal layer="viewport">
              <span>viewport child</span>
            </SheetPortal>
          </>
        ),
      })
      for (const name of ['anchor-layer', 'viewport-layer']) {
        const hosts = contentOf(part(name)) as HTMLElement[]
        expect(hosts).toHaveLength(1)
        expect(hosts[0]!.style.display).toBe('contents')
        expect(hosts[0]!.style.pointerEvents).toBe('auto')
      }
    })

    it('renders nothing once the sheet starts closing', () => {
      const handle = open({
        title: 'A',
        content: () => (
          <>
            <SheetPortal>
              <span>panel</span>
            </SheetPortal>
            <SheetPortal layer="viewport">
              <span>toast</span>
            </SheetPortal>
          </>
        ),
      })
      expect(screen.getByText('panel')).toBeInTheDocument()
      expect(screen.getByText('toast')).toBeInTheDocument()

      close(handle)
      expect(screen.queryByText('panel')).toBeNull()
      expect(screen.queryByText('toast')).toBeNull()
    })

    it('keepOnClose holds it through the exit, until teardown', () => {
      vi.useFakeTimers()
      const handle = open({
        title: 'A',
        content: () => (
          <SheetPortal layer="viewport" keepOnClose>
            <span>toast</span>
          </SheetPortal>
        ),
      })
      const toast = screen.getByText('toast')
      const layer = part('viewport-layer')

      close(handle)
      act(() => {
        vi.advanceTimersByTime(500)
      })
      expect(screen.getByText('toast')).toBe(toast)
      expect(toast.parentElement!.parentElement).toBe(layer)

      act(() => {
        vi.advanceTimersByTime(100)
      })
      expect(dialogs()).toHaveLength(0)
      expect(toast.isConnected).toBe(false)
      expect(contentOf(layer)).toHaveLength(0)
    })

    it('removes its host when the slot stops rendering it', () => {
      const handle = open({
        title: 'A',
        content: () => (
          <SheetPortal>
            <span>panel</span>
          </SheetPortal>
        ),
      })
      expect(contentOf(part('anchor-layer'))).toHaveLength(1)

      act(() => handle.update({content: () => <p>Plain</p>}))
      expect(screen.getByText('Plain')).toBeInTheDocument()
      expect(contentOf(part('anchor-layer'))).toHaveLength(0)
    })

    it('reads the layout through its portal', () => {
      let inside: SheetLayoutValue | null = null
      function Probe(): null {
        inside = useSheetLayout()
        return null
      }
      open({
        title: 'A',
        content: () => (
          <SheetPortal>
            <Probe />
          </SheetPortal>
        ),
      })
      expect(inside).not.toBeNull()
      expect(inside!.card).toBe(part('card'))
      expect(inside!.layers.anchored).toBe(part('anchor-layer'))
    })
  })

  describe('app-authored panels never dismiss the sheet', () => {
    it('a press on a panel in the anchored layer keeps the sheet open', () => {
      const onClose = vi.fn()
      open({
        title: 'A',
        onClose,
        content: () => (
          <SheetPortal>
            <button type="button">Option</button>
          </SheetPortal>
        ),
      })
      press(screen.getByText('Option'))
      expect(onClose).not.toHaveBeenCalled()
    })

    it('a press on a panel in the viewport layer keeps the sheet open', () => {
      const onClose = vi.fn()
      open({
        title: 'A',
        onClose,
        content: () => (
          <SheetPortal layer="viewport">
            <button type="button">Toast action</button>
          </SheetPortal>
        ),
      })
      press(screen.getByText('Toast action'))
      expect(onClose).not.toHaveBeenCalled()
    })

    it('a press that starts on a panel never dismisses, even when the click lands elsewhere', () => {
      // A menu that unmounts itself on selection detaches the click target, so
      // the click surfaces on the dialog.
      const onClose = vi.fn()
      open({
        title: 'A',
        onClose,
        content: () => (
          <SheetPortal>
            <button type="button">Option</button>
          </SheetPortal>
        ),
      })
      fireEvent.pointerDown(screen.getByText('Option'))
      fireEvent.click(dialogs()[0]!)
      expect(onClose).not.toHaveBeenCalled()
    })
  })

  describe('a layer moved by a portal library', () => {
    // jsdom delivers MutationObserver callbacks as microtasks; one macrotask
    // hop flushes them.
    const flushMO = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

    it('is re-seated into the card with its <SheetPortal> content', async () => {
      open({
        title: 'A',
        content: () => (
          <SheetPortal>
            <button type="button">Option</button>
          </SheetPortal>
        ),
      })
      const layer = part('anchor-layer')
      const option = screen.getByText('Option')
      document.body.appendChild(layer)
      await flushMO()
      expect(layer.parentElement).toBe(part('card'))
      expect(part('card').lastElementChild).toBe(layer)
      expect(screen.getByText('Option')).toBe(option)
      expect(option.parentElement!.parentElement).toBe(layer)
    })
  })

  describe('root-level <SheetPortal>', () => {
    it('falls back to document.body while no sheet is open', () => {
      mount(
        <SheetPortal layer="viewport" instance={sheets}>
          <span>homeless</span>
        </SheetPortal>,
      )
      const host = screen.getByText('homeless').parentElement!
      expect(host.parentElement).toBe(document.body)
      expect(host.style.display).toBe('contents')
      expect(dialogs()).toHaveLength(0)
    })

    it('follows the topmost sheet, moving one host without remounting', () => {
      vi.useFakeTimers()
      mount(
        <SheetPortal layer="viewport" instance={sheets}>
          <Counter label="toast" />
        </SheetPortal>,
      )
      const button = screen.getByText(/^toast/)
      const host = button.parentElement!
      expect(host.parentElement).toBe(document.body)
      act(() => {
        fireEvent.click(button)
      })
      expect(button.textContent).toBe('toast 1')

      open({title: 'A'})
      const [a] = dialogs()
      expect(host.parentElement).toBe(layerOf(a, 'viewport-layer'))

      const b = open({title: 'B'})
      const [, upper] = dialogs()
      expect(host.parentElement).toBe(layerOf(upper, 'viewport-layer'))

      // A closing sheet keeps its node: a move mid-exit restarts animations.
      close(b)
      expect(host.parentElement).toBe(layerOf(upper, 'viewport-layer'))

      finishExit()
      expect(host.parentElement).toBe(layerOf(a, 'viewport-layer'))

      act(() => sheets.closeAll())
      finishExit()
      expect(dialogs()).toHaveLength(0)
      expect(host.parentElement).toBe(document.body)

      expect(screen.getByText(/^toast/)).toBe(button)
      expect(button.parentElement).toBe(host)
      expect(button.textContent).toBe('toast 1')
      expect(mounts).toBe(1)
    })

    it('moves its host with moveBefore where the browser has it', () => {
      const moveBefore = vi.fn(function (
        this: Element,
        node: Node,
        child: Node | null,
      ) {
        this.insertBefore(node, child)
      })
      Object.defineProperty(Element.prototype, 'moveBefore', {
        configurable: true,
        writable: true,
        value: moveBefore,
      })
      try {
        mount(
          <SheetPortal layer="viewport" instance={sheets}>
            <span>toast</span>
          </SheetPortal>,
        )
        const host = screen.getByText('toast').parentElement!
        open({title: 'A'})
        expect(host.parentElement).toBe(part('viewport-layer'))
        expect(moveBefore).toHaveBeenCalledWith(host, null)
      } finally {
        delete (Element.prototype as unknown as Record<string, unknown>)['moveBefore']
      }
    })

    it('has its host in place when render() returns', () => {
      open({title: 'A'})
      const root = document.createElement('div')
      document.body.append(root)
      try {
        render(
          <SheetPortal layer="viewport" instance={sheets}>
            <span>toast</span>
          </SheetPortal>,
          root,
        )
        expect(screen.getByText('toast').parentElement!.parentElement).toBe(
          part('viewport-layer'),
        )
      } finally {
        act(() => render(null, root))
        root.remove()
      }
    })

    it('removes its host on unmount', () => {
      const root = mount(
        <SheetPortal layer="viewport" instance={sheets}>
          <span>toast</span>
        </SheetPortal>,
      )
      const host = screen.getByText('toast').parentElement!
      open({title: 'A'})
      expect(host.parentElement).toBe(part('viewport-layer'))

      act(() => render(null, root))
      expect(host.isConnected).toBe(false)
      expect(contentOf(part('viewport-layer'))).toHaveLength(0)
    })

    it('removes its host on unmount while no sheet is open', () => {
      const root = mount(
        <SheetPortal layer="viewport" instance={sheets}>
          <span>toast</span>
        </SheetPortal>,
      )
      const host = screen.getByText('toast').parentElement!
      act(() => render(null, root))
      expect(host.isConnected).toBe(false)
    })
  })

  describe('useSheetPortalTarget()', () => {
    interface Seen {
      anchored: HTMLElement | null
      viewport: HTMLElement | null
      renders: number
      Probe: () => null
    }

    /** A component reading both targets, and what it last read. */
    function probe(options?: SheetPortalTargetOptions): Seen {
      const seen: Seen = {
        anchored: null,
        viewport: null,
        renders: 0,
        Probe(): null {
          seen.renders++
          seen.anchored = useSheetPortalTarget({...options, layer: 'anchored'})
          seen.viewport = useSheetPortalTarget({...options, layer: 'viewport'})
          return null
        },
      }
      return seen
    }

    it('inside a slot resolves its own sheet, even under a newer one', () => {
      const seen = probe({instance: sheets})
      open({title: 'A', content: () => <seen.Probe />})
      const [a] = dialogs()
      expect(seen.anchored).toBe(layerOf(a, 'anchor-layer'))
      expect(seen.viewport).toBe(layerOf(a, 'viewport-layer'))

      const renders = seen.renders
      open({title: 'B'})
      expect(dialogs()).toHaveLength(2)
      expect(seen.renders).toBeGreaterThan(renders)
      expect(seen.anchored).toBe(layerOf(a, 'anchor-layer'))
      expect(seen.viewport).toBe(layerOf(a, 'viewport-layer'))
    })

    it('outside a slot follows the topmost sheet of `instance`, then document.body', () => {
      vi.useFakeTimers()
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const seen = probe({instance: sheets})
      mount(<seen.Probe />)
      expect(seen.anchored).toBe(document.body)
      expect(seen.viewport).toBe(document.body)

      open({title: 'A'})
      const [a] = dialogs()
      expect(seen.anchored).toBe(layerOf(a, 'anchor-layer'))
      expect(seen.viewport).toBe(layerOf(a, 'viewport-layer'))

      const b = open({title: 'B'})
      const [, upper] = dialogs()
      expect(seen.anchored).toBe(layerOf(upper, 'anchor-layer'))
      expect(seen.viewport).toBe(layerOf(upper, 'viewport-layer'))

      // Still the closing sheet's node until its teardown.
      close(b)
      expect(seen.viewport).toBe(layerOf(upper, 'viewport-layer'))

      finishExit()
      expect(seen.anchored).toBe(layerOf(a, 'anchor-layer'))
      expect(seen.viewport).toBe(layerOf(a, 'viewport-layer'))

      act(() => sheets.closeAll())
      finishExit()
      expect(seen.anchored).toBe(document.body)
      expect(seen.viewport).toBe(document.body)
    })

    it('re-renders when the resolved node changes, not on every emit', () => {
      const seen = probe({instance: sheets})
      const handle = open({title: 'A'})
      mount(<seen.Probe />)
      const renders = seen.renders
      const snapshot = sheets.__host.getSnapshot()

      act(() => handle.update({title: 'Renamed'}))
      expect(sheets.__host.getSnapshot()).not.toBe(snapshot)
      expect(seen.renders).toBe(renders)

      open({title: 'B'})
      expect(seen.renders).toBe(renders + 1)
      expect(seen.viewport).toBe(layerOf(dialogs()[1], 'viewport-layer'))
    })

    it('reads only the facade it is given, the `sheets` singleton by default', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const other = createSheets()
      const mine = probe({instance: sheets})
      const theirs = probe({instance: other})
      const singleton = probe()
      mount(
        <>
          <mine.Probe />
          <theirs.Probe />
          <singleton.Probe />
        </>,
      )
      try {
        open({title: 'A'})
        const [a] = dialogs()
        expect(mine.viewport).toBe(layerOf(a, 'viewport-layer'))
        expect(theirs.viewport).toBe(document.body)

        act(() => {
          other.open({title: 'B'})
        })
        const [, b] = dialogs()
        expect(mine.viewport).toBe(layerOf(a, 'viewport-layer'))
        expect(theirs.viewport).toBe(layerOf(b, 'viewport-layer'))
        expect(singleton.viewport).toBe(document.body)
      } finally {
        act(() => other.__resetForTests())
      }
    })

    it('warns when an anchored target falls back to document.body', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      function Anchored(): null {
        useSheetPortalTarget({instance: sheets})
        return null
      }
      mount(<Anchored />)
      expect(warn).toHaveBeenCalled()
      expect(String(warn.mock.calls[0]?.[0])).toContain('[sheet-view]')
      expect(String(warn.mock.calls[0]?.[0])).toContain('anchored')
    })

    it('never warns for a viewport fallback, nor for a target it resolved', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      function Viewport(): null {
        useSheetPortalTarget({layer: 'viewport', instance: sheets})
        return null
      }
      mount(<Viewport />)
      mount(
        <SheetPortal layer="viewport" instance={sheets}>
          <span>toast</span>
        </SheetPortal>,
      )
      expect(warn).not.toHaveBeenCalled()

      const inSlot = probe({instance: sheets})
      open({title: 'A', content: () => <inSlot.Probe />})
      const topmost = probe({instance: sheets})
      mount(<topmost.Probe />)
      expect(inSlot.anchored).toBe(part('anchor-layer'))
      expect(topmost.anchored).toBe(part('anchor-layer'))
      expect(warn).not.toHaveBeenCalled()
    })

    it('<SheetPortal> warns for an anchored fallback, through the same hook', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      mount(
        <SheetPortal instance={sheets}>
          <span>orphan</span>
        </SheetPortal>,
      )
      expect(screen.getByText('orphan').parentElement!.parentElement).toBe(
        document.body,
      )
      expect(warn).toHaveBeenCalled()
      expect(String(warn.mock.calls[0]?.[0])).toContain('anchored')
    })
  })

  describe('useSheetLayout()', () => {
    it('is null outside a sheet slot', () => {
      let seen: SheetLayoutValue | null | undefined
      function Probe(): null {
        seen = useSheetLayout()
        return null
      }
      open({title: 'A'})
      mount(<Probe />)
      expect(seen).toBeNull()
    })

    it('gives slot content the sheet nodes, its phase and its closing flag', () => {
      let seen: SheetLayoutValue | null = null
      function Probe(): null {
        seen = useSheetLayout()
        return null
      }
      open({title: 'A', content: () => <Probe />})

      expect(seen).not.toBeNull()
      expect(seen!.card).toBe(part('card'))
      expect(seen!.scroll).toBe(part('scroll'))
      expect(seen!.content).toBe(part('content'))
      expect(seen!.slots.content).toBe(part('content'))
      expect(seen!.slots.toplayer).toBe(part('toplayer'))
      expect(seen!.layers.anchored).toBe(part('anchor-layer'))
      expect(seen!.layers.viewport).toBe(part('viewport-layer'))
      expect(seen!.phase).toBe('settled')
      expect(seen!.isClosing).toBe(false)
    })

    it('reports the close to a consumer behind a component that never re-renders', () => {
      const seen: Array<[string, boolean]> = []
      function Probe(): null {
        const layout = useSheetLayout()
        if (layout) seen.push([layout.phase, layout.isClosing])
        return null
      }
      const handle = open({
        title: 'A',
        content: () => (
          <Frozen>
            <Probe />
          </Frozen>
        ),
      })
      expect(seen.at(-1)).toEqual(['settled', false])

      close(handle)
      expect(seen.at(-1)).toEqual(['closing', true])
    })

    it('reports the mobile entrance settling', () => {
      vi.useFakeTimers()
      // A core takes its media query at creation, so it comes after the mock.
      const media = mockMatchMedia({mobile: true})
      const mobile = createSheets()
      mount(<SheetHost instance={mobile} />)
      const seen: string[] = []
      function Probe(): null {
        const layout = useSheetLayout()
        if (layout) seen.push(layout.phase)
        return null
      }
      try {
        act(() => {
          mobile.open({
            title: 'A',
            content: () => (
              <Frozen>
                <Probe />
              </Frozen>
            ),
          })
        })
        expect(seen.at(-1)).toBe('entering')

        act(() => {
          vi.advanceTimersByTime(1000)
        })
        expect(seen.at(-1)).toBe('settled')
      } finally {
        act(() => mobile.__resetForTests())
        media.restore()
      }
    })
  })

  describe('teardown', () => {
    it('a Preact portal straight into a layer node survives teardown and unmounts cleanly', () => {
      // The core parks an occupied layer whole, so a renderer that remembers
      // the layer as its container still finds its children there.
      vi.useFakeTimers()
      const handle = open({title: 'A'})
      const layer = part('viewport-layer')
      const root = mount(<>{createPortal(<div>direct child</div>, layer)}</>)
      const child = screen.getByText('direct child')

      close(handle)
      finishExit()
      expect(dialogs()).toHaveLength(0)
      expect(child.isConnected).toBe(true)
      expect(child.parentElement).toBe(layer)

      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(child.parentElement).toBe(layer)
      expect(() => act(() => render(null, root))).not.toThrow()
      expect(child.parentElement).toBeNull()
    })
  })
})

// What iCloud Passwords injects in desktop Chrome.
const ARMOUR = 'position: fixed !important; z-index: 2147483647 !important'

// Moving a node a renderer owns breaks its later DOM operations against the
// parent it remembers. Preact keeps bookkeeping on an element only for its
// event handlers and callback refs, and that is what tells such a node apart
// from an injected one.
describe('a Preact node shaped like an injected overlay', () => {
  let sheets: Sheets

  beforeEach(() => {
    // jsdom has no moveBefore; without one the core adopts nothing at all.
    Object.defineProperty(Element.prototype, 'moveBefore', {
      configurable: true,
      writable: true,
      value(this: Element, node: Node, child: Node | null) {
        this.insertBefore(node, child)
      },
    })
    sheets = createSheets()
  })

  afterEach(() => {
    unmountAll()
    sheets.__resetForTests()
    delete (Element.prototype as unknown as Record<string, unknown>)['moveBefore']
  })

  it.each<[string, Record<string, unknown>]>([
    ['an event handler', {onToggle: () => {}}],
    ['a callback ref', {ref: () => {}}],
  ])(
    'with %s is never moved out of the <body> Preact portaled it to',
    (_, extra) => {
      sheets.open({title: 'A'})
      mount(
        createPortal(
          <div
            popover="manual"
            data-test="foreign"
            style={ARMOUR}
            {...extra}
          />,
          document.body,
        ),
      )
      const node = document.body.querySelector<HTMLElement>(
        ':scope > [data-test="foreign"]',
      )!
      node.dispatchEvent(Object.assign(new Event('toggle'), {newState: 'open'}))

      expect(node.parentNode).toBe(document.body)
      expect(() => unmountAll()).not.toThrow()
    },
  )
})
