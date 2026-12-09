/** @jsxImportSource preact */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import type {MockInstance} from 'vitest'
import {fireEvent, screen, within} from '@testing-library/dom'
import {createContext, render} from 'preact'
import {useContext, useLayoutEffect, useRef} from 'preact/hooks'

import {SheetHost, createSheets, sheets as sharedSheets, useSheetLayout} from '../src/preact'
import type {
  SheetHostProps,
  SheetLayoutValue,
  SheetPreactProps,
  SheetPublicHandle,
  Sheets,
} from '../src/preact'
import {act, mount, unmountAll} from './preactHelpers'

const dialogs = (): HTMLDialogElement[] => [
  ...document.querySelectorAll<HTMLDialogElement>('dialog.sv-sheet'),
]
const dialog = (): HTMLDialogElement | null => dialogs()[0] ?? null
const part = (name: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-sheet-part="${name}"]`)!

const accessibleName = (el: HTMLElement): string => {
  const ref = el.getAttribute('aria-labelledby')
  if (ref) {
    return ref
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim()
  }
  return el.getAttribute('aria-label') ?? ''
}

/** A view of `facade` that counts the store listeners currently subscribed. */
function tracked(facade: Sheets): {instance: Sheets; listeners: () => number} {
  let count = 0
  const subscribe: Sheets['__host']['subscribe'] = (listener) => {
    count++
    const off = facade.__host.subscribe(listener)
    return () => {
      count--
      off()
    }
  }
  return {
    instance: {...facade, __host: {...facade.__host, subscribe}},
    listeners: () => count,
  }
}

/** Renders `text` and calls `onUnmount` when Preact unmounts it. */
function Probe({text, onUnmount}: {text: string; onUnmount: () => void}) {
  useLayoutEffect(() => () => onUnmount(), [])
  return <p>{text}</p>
}

function Boom(): never {
  throw new Error('boom')
}

describe('Preact SheetHost', () => {
  let sheets: Sheets
  const extraFacades: Sheets[] = []

  function open(props: SheetPreactProps): SheetPublicHandle {
    let handle!: SheetPublicHandle
    act(() => {
      handle = sheets.open(props)
    })
    return handle
  }

  function host(props: Omit<SheetHostProps, 'instance'> = {}): HTMLElement {
    return mount(<SheetHost instance={sheets} {...props} />)
  }

  beforeEach(() => {
    sheets = createSheets()
  })

  afterEach(() => {
    unmountAll()
    sheets.__resetForTests()
    for (const facade of extraFacades.splice(0)) facade.__resetForTests()
    vi.useRealTimers()
  })

  describe('slots', () => {
    beforeEach(() => {
      host()
    })

    it('renders no dialog until a sheet opens', () => {
      expect(dialog()).toBeNull()
    })

    it('renders the default header title, slot content and close button', () => {
      open({title: 'My title', content: () => <p>Body text</p>})
      expect(screen.getByText('My title')).toBeInTheDocument()
      expect(part('content')).toContainElement(screen.getByText('Body text'))
      expect(screen.getByLabelText('Close')).toBeInTheDocument()
    })

    it('portals each slot into its own slot node', () => {
      open({
        ariaLabel: 'A',
        headerSlot: () => <h1>Header</h1>,
        content: () => <p>Body</p>,
        footer: () => <button type="button">Apply</button>,
        overlaySlot: () => <div>Overlay</div>,
      })
      expect(part('header')).toContainElement(screen.getByText('Header'))
      expect(part('content')).toContainElement(screen.getByText('Body'))
      expect(part('footer')).toContainElement(screen.getByText('Apply'))
      expect(part('overlay')).toContainElement(screen.getByText('Overlay'))
    })

    it('icon renders first in the default header and closeIcon fills the close button', () => {
      open({
        title: 'Filters',
        icon: () => <svg data-testid="glyph" />,
        closeIcon: () => <svg data-testid="x-glyph" />,
        content: () => <p>Body</p>,
      })
      const header = part('default-header')
      expect(header.firstElementChild).toBe(part('icon'))
      expect(part('icon')).toContainElement(screen.getByTestId('glyph'))
      expect(screen.getByLabelText('Close')).toContainElement(part('close-icon'))
      expect(part('close-icon')).toContainElement(screen.getByTestId('x-glyph'))
      expect(screen.getByText('Filters')).toBeInTheDocument()
    })

    it('icon and closeIcon keep their nodes and content across an update() that rebuilds the header', () => {
      const handle = open({
        title: 'A',
        icon: () => <span>★</span>,
        closeIcon: () => <span>✕</span>,
        content: () => <p>Body</p>,
      })
      const icon = part('icon')
      const glyph = part('close-icon')

      act(() => handle.update({title: 'B'}))

      expect(part('icon')).toBe(icon)
      expect(part('close-icon')).toBe(glyph)
      expect(icon).toHaveTextContent('★')
      expect(glyph).toHaveTextContent('✕')
      expect(screen.getByLabelText('Close')).toContainElement(glyph)
      expect(screen.getByText('B')).toBeInTheDocument()
    })

    it('a custom headerSlot replaces the default header, and icon and closeIcon are not rendered', () => {
      const icon = vi.fn(() => <span>★</span>)
      const closeIcon = vi.fn(() => <span>✕</span>)
      open({
        title: 'A',
        icon,
        closeIcon,
        headerSlot: () => <h1>Custom header</h1>,
        content: () => <p>Body</p>,
      })
      expect(part('header')).toContainElement(screen.getByText('Custom header'))
      expect(document.querySelector('.sv-sheet__default-header')).toBeNull()
      expect(icon).not.toHaveBeenCalled()
      expect(closeIcon).not.toHaveBeenCalled()
    })

    it('a slot passed as a vnode renders, survives a re-render, and update() swaps it', () => {
      const handle = open({title: 'A', content: <p>Static body</p>})
      expect(screen.getByText('Static body')).toBeInTheDocument()

      act(() => handle.update({title: 'B'}))
      expect(screen.getByText('Static body')).toBeInTheDocument()

      act(() => handle.update({content: <p>New body</p>}))
      expect(screen.getByText('New body')).toBeInTheDocument()
      expect(screen.queryByText('Static body')).toBeNull()
    })

    it('the slot ctx close() fires onClose', () => {
      const onClose = vi.fn()
      open({
        title: 'A',
        onClose,
        content: ({close}) => (
          <button type="button" onClick={close}>
            Done
          </button>
        ),
      })
      act(() => {
        fireEvent.click(screen.getByText('Done'))
      })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('the slot ctx update() accepts Preact slots and swaps title and content', () => {
      open({
        title: 'A',
        content: ({update}) => (
          <button
            type="button"
            onClick={() => update({content: <p>Swapped body</p>, title: 'Rewritten'})}
          >
            Swap
          </button>
        ),
      })

      act(() => {
        fireEvent.click(screen.getByText('Swap'))
      })

      expect(screen.getByText('Swapped body')).toBeInTheDocument()
      expect(screen.queryByText('Swap')).toBeNull()
      expect(screen.getByText('Rewritten')).toBeInTheDocument()
    })
  })

  describe('accessible name', () => {
    beforeEach(() => {
      host()
    })

    it('a custom headerSlot with a title names the dialog via aria-label', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      open({
        title: 'Filters',
        headerSlot: () => <h1>Filters</h1>,
        content: () => <p>Body</p>,
      })
      expect(dialog()).toHaveAttribute('aria-label', 'Filters')
      expect(dialog()).not.toHaveAttribute('aria-labelledby')
      expect(warn).not.toHaveBeenCalled()
      warn.mockRestore()
    })

    it('update() to a headerSlot keeps the title as the name and renders no second header', () => {
      const handle = open({title: 'Original', content: () => <p>Body</p>})
      act(() => handle.update({headerSlot: () => <h1>Custom header</h1>}))

      expect(document.querySelectorAll('.sv-sheet__default-header')).toHaveLength(0)
      expect(screen.getByText('Custom header')).toBeInTheDocument()
      expect(accessibleName(dialog()!)).toBe('Original')
    })

    it('a keyed update() that omits headerSlot keeps the custom header and takes the new title as the name', () => {
      open({
        key: 'k',
        strategy: 'update',
        headerSlot: () => <h1>Custom header</h1>,
        content: () => <p>Body</p>,
      })
      open({key: 'k', strategy: 'update', title: 'Later title'})

      expect(document.querySelectorAll('.sv-sheet__default-header')).toHaveLength(0)
      expect(screen.getByText('Custom header')).toBeInTheDocument()
      expect(accessibleName(dialog()!)).toBe('Later title')
    })
  })

  describe('keyed open', () => {
    beforeEach(() => {
      host()
    })

    it('reuse returns the live sheet and keeps its slots', () => {
      const a = open({key: 'k', title: 'A', content: () => <p>First body</p>})
      const b = open({key: 'k', title: 'B', content: () => <p>Second body</p>})

      expect(b).toBe(a)
      expect(dialogs()).toHaveLength(1)
      expect(screen.getByText('First body')).toBeInTheDocument()
      expect(screen.queryByText('Second body')).toBeNull()
    })

    it("'update' merges the new slots into the live sheet", () => {
      open({
        key: 'k',
        title: 'A',
        content: () => <p>First body</p>,
        footer: () => <p>Footer</p>,
      })
      open({key: 'k', strategy: 'update', content: () => <p>Second body</p>})

      expect(dialogs()).toHaveLength(1)
      expect(screen.getByText('Second body')).toBeInTheDocument()
      expect(screen.queryByText('First body')).toBeNull()
      expect(screen.getByText('Footer')).toBeInTheDocument()
      expect(screen.getByText('A')).toBeInTheDocument()
    })

    it("'replace' renders the new sheet and unmounts the old one's slots after its exit", () => {
      vi.useFakeTimers()
      const unmounted = vi.fn()
      open({
        key: 'k',
        strategy: 'replace',
        title: 'A',
        content: () => <Probe text="First body" onUnmount={unmounted} />,
      })
      open({
        key: 'k',
        strategy: 'replace',
        title: 'B',
        content: () => <p>Second body</p>,
      })

      expect(dialogs()).toHaveLength(2)
      expect(screen.getByText('First body')).toBeInTheDocument()
      expect(screen.getByText('Second body')).toBeInTheDocument()

      act(() => {
        vi.advanceTimersByTime(600)
      })

      expect(unmounted).toHaveBeenCalledTimes(1)
      expect(dialogs()).toHaveLength(1)
      expect(screen.getByText('Second body')).toBeInTheDocument()
    })
  })

  describe('lifecycle', () => {
    it('app context provided above <SheetHost> reaches slot content through the portal', () => {
      const Theme = createContext('light')
      function ThemeName() {
        return <p>{useContext(Theme)}</p>
      }
      const app = (theme: string) => (
        <Theme.Provider value={theme}>
          <SheetHost instance={sheets} />
        </Theme.Provider>
      )
      const root = mount(app('dark'))
      open({title: 'A', content: () => <ThemeName />})
      expect(part('content')).toHaveTextContent('dark')

      act(() => render(app('dim'), root))
      expect(part('content')).toHaveTextContent('dim')
    })

    it('slot content stays mounted through the exit, sees isClosing, and unmounts after teardown', () => {
      vi.useFakeTimers()
      host()
      const unmounted = vi.fn()
      let layout: SheetLayoutValue | null = null
      function Body() {
        layout = useSheetLayout()
        return <Probe text="Body" onUnmount={unmounted} />
      }
      const handle = open({title: 'A', content: () => <Body />})
      expect(layout!.card).toBe(part('card'))
      expect(layout!.isClosing).toBe(false)

      act(() => handle.close())
      expect(screen.getByText('Body')).toBeInTheDocument()
      expect(layout!.isClosing).toBe(true)
      expect(unmounted).not.toHaveBeenCalled()

      act(() => {
        vi.advanceTimersByTime(600)
      })
      expect(unmounted).toHaveBeenCalledTimes(1)
      expect(dialog()).toBeNull()
    })

    it('without an instance prop it renders the shared sheets facade', () => {
      extraFacades.push(sharedSheets)
      mount(<SheetHost />)
      act(() => {
        sharedSheets.open({title: 'Shared', content: () => <p>Shared body</p>})
      })
      expect(screen.getByText('Shared body')).toBeInTheDocument()
    })

    it('sheets opened before <SheetHost> mounts render on mount', () => {
      sheets.open({title: 'Early', content: () => <p>Early body</p>})
      expect(part('content')).toBeEmptyDOMElement()

      host()
      expect(part('content')).toContainElement(screen.getByText('Early body'))
    })

    it('a sheet opened by a layout effect that runs before <SheetHost> subscribes renders', () => {
      function Opener() {
        useLayoutEffect(() => {
          sheets.open({title: 'A', content: () => <p>Opened on mount</p>})
        }, [])
        return null
      }
      mount(
        <>
          <Opener />
          <SheetHost instance={sheets} />
        </>,
      )
      expect(screen.getByText('Opened on mount')).toBeInTheDocument()
    })

    it('tearing down a lower sheet leaves the slots of the sheet above it mounted', () => {
      vi.useFakeTimers()
      host()
      const unmountedTop = vi.fn()
      const lower = open({title: 'Lower', content: () => <p>Lower body</p>})
      open({
        title: 'Top',
        content: () => <Probe text="Top body" onUnmount={unmountedTop} />,
      })

      act(() => lower.close())
      act(() => {
        vi.advanceTimersByTime(600)
      })

      expect(dialogs()).toHaveLength(1)
      expect(screen.getByText('Top body')).toBeInTheDocument()
      expect(unmountedTop).not.toHaveBeenCalled()
    })

    it('switching the instance prop unmounts the old facade and subscribes to the new one', () => {
      const other = createSheets()
      extraFacades.push(other)
      const a = tracked(sheets)
      const b = tracked(other)
      const unmountedA = vi.fn()

      sheets.open({
        title: 'A',
        content: () => <Probe text="From A" onUnmount={unmountedA} />,
      })
      other.open({title: 'B', content: () => <p>From B</p>})
      const root = mount(<SheetHost instance={a.instance} />)
      expect(screen.getByText('From A')).toBeInTheDocument()
      expect(screen.queryByText('From B')).toBeNull()

      act(() => render(<SheetHost instance={b.instance} />, root))

      expect(unmountedA).toHaveBeenCalledTimes(1)
      expect(screen.queryByText('From A')).toBeNull()
      expect(screen.getByText('From B')).toBeInTheDocument()
      expect(a.listeners()).toBe(0)
      expect(b.listeners()).toBe(1)

      act(() => {
        sheets.open({title: 'A2', content: () => <p>Late A</p>})
        other.open({title: 'B2', content: () => <p>Late B</p>})
      })
      expect(screen.queryByText('Late A')).toBeNull()
      expect(screen.getByText('Late B')).toBeInTheDocument()
    })

    it('after <SheetHost> unmounts, opening and closing sheets throws nothing and logs no error', async () => {
      vi.useFakeTimers()
      const {instance, listeners} = tracked(sheets)
      mount(<SheetHost instance={instance} />)
      open({title: 'A', content: () => <p>A body</p>})

      unmountAll()
      expect(listeners()).toBe(0)

      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      expect(() => {
        const handle = sheets.open({title: 'B', content: () => <p>B body</p>})
        handle.update({content: () => <p>B again</p>})
        sheets.closeAll()
        vi.advanceTimersByTime(600)
      }).not.toThrow()
      await Promise.resolve()

      expect(error).not.toHaveBeenCalled()
      expect(dialogs()).toHaveLength(0)
      error.mockRestore()
    })
  })

  describe('slot errors', () => {
    let errorSpy: MockInstance<typeof console.error>

    function mountApp(props: Omit<SheetHostProps, 'instance'> = {}): void {
      mount(
        <>
          <span>app chrome</span>
          <SheetHost instance={sheets} {...props} />
        </>,
      )
    }

    beforeEach(() => {
      errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => {
      errorSpy.mockRestore()
    })

    it('a throwing content slot leaves the app, the sheet and its close button mounted', () => {
      mountApp()
      open({title: 'Filters', content: () => <Boom />})

      expect(screen.getByText('app chrome')).toBeInTheDocument()
      expect(dialog()).not.toBeNull()
      expect(document.querySelector('.sv-sheet__default-header')).not.toBeNull()
      expect(screen.getByLabelText('Close')).toBeInTheDocument()
      expect(part('content')).toBeEmptyDOMElement()
    })

    it('a throwing slot factory is caught, like a throwing child component', () => {
      mountApp()
      open({
        title: 'A',
        content: () => {
          throw new Error('factory boom')
        },
      })

      expect(screen.getByText('app chrome')).toBeInTheDocument()
      expect(dialog()).not.toBeNull()
      expect(part('content')).toBeEmptyDOMElement()
    })

    it('a throwing footer leaves the content mounted', () => {
      mountApp()
      open({
        title: 'A',
        content: () => <p>Body survives</p>,
        footer: () => <Boom />,
      })

      expect(screen.getByText('Body survives')).toBeInTheDocument()
      expect(part('footer')).toBeEmptyDOMElement()
    })

    it('names the failed slot on console.error', () => {
      mountApp()
      open({title: 'A', content: () => <Boom />})

      const ours = errorSpy.mock.calls.find((call) =>
        String(call[0]).includes('[sheet-view]'),
      )
      expect(ours).toBeDefined()
      expect(String(ours![0])).toContain('"content" slot threw')
    })

    it('hands the error, the error info and the slot name to onSlotError, after logging', () => {
      const onSlotError = vi.fn()
      mountApp({onSlotError})
      open({title: 'A', content: () => <p>Body</p>, footer: () => <Boom />})

      expect(onSlotError).toHaveBeenCalledTimes(1)
      const [error, info, slot] = onSlotError.mock.calls[0]!
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe('boom')
      expect(info).toBeTypeOf('object')
      expect(slot).toBe('footer')
      expect(errorSpy.mock.invocationCallOrder[0]!).toBeLessThan(
        onSlotError.mock.invocationCallOrder[0]!,
      )
    })

    it('a later sheet gets a fresh boundary', () => {
      mountApp()
      open({title: 'A', content: () => <Boom />})
      expect(part('content')).toBeEmptyDOMElement()

      open({title: 'B', content: () => <p>Fine</p>})
      expect(screen.getByText('Fine')).toBeInTheDocument()
    })
  })

  // jsdom's showModal() focuses nothing, so the focus the core places on open
  // (the first tabbable, else the dialog) is what the first commit starts from.
  describe('[autofocus]', () => {
    it('focuses the first [autofocus] in the card on the first commit', () => {
      host()
      open({title: 'Sign in', content: () => <input aria-label="Email" autofocus />})
      expect(document.activeElement).toBe(screen.getByLabelText('Email'))
    })

    it('skips an [autofocus] that cannot take focus for the next one', () => {
      host()
      open({
        title: 'A',
        content: () => (
          <>
            <input aria-label="Off" disabled autofocus />
            <input aria-label="On" autofocus />
          </>
        ),
      })
      expect(document.activeElement).toBe(screen.getByLabelText('On'))
    })

    it('leaves focus where a child moved it in its own layout effect', () => {
      host()
      const autofocused = vi.fn()
      function Mover() {
        const ref = useRef<HTMLButtonElement>(null)
        useLayoutEffect(() => ref.current!.focus(), [])
        return (
          <button type="button" ref={ref}>
            Mine
          </button>
        )
      }
      open({
        title: 'A',
        content: () => (
          <>
            <input aria-label="Email" autofocus onFocus={autofocused} />
            <Mover />
          </>
        ),
      })
      expect(document.activeElement).toBe(screen.getByText('Mine'))
      expect(autofocused).not.toHaveBeenCalled()
    })

    it('a sheet that first commits under another sheet does not take focus', () => {
      host()
      act(() => {
        sheets.open({title: 'Under', content: () => <input aria-label="Under" autofocus />})
        sheets.open({title: 'Top', content: () => <input aria-label="Top" autofocus />})
      })
      expect(document.activeElement).toBe(within(dialogs()[1]!).getByLabelText('Top'))
    })

    it('a sheet already closing on its first commit does not take focus', () => {
      vi.useFakeTimers()
      const handle = sheets.open({
        ariaLabel: 'A',
        content: () => <input aria-label="Field" autofocus />,
      })
      handle.close()
      host()

      expect(document.activeElement).not.toBe(screen.getByLabelText('Field'))
    })

    it("a keyed 'update' re-open does not refocus", () => {
      host()
      open({key: 'k', ariaLabel: 'Search', content: () => <input aria-label="First" autofocus />})
      expect(document.activeElement).toBe(screen.getByLabelText('First'))
      // Back on the spot the core focused on open: the dialog, nothing was
      // tabbable yet.
      dialog()!.focus()

      open({
        key: 'k',
        strategy: 'update',
        content: () => <textarea aria-label="Second" autofocus />,
      })

      expect(screen.getByLabelText('Second')).toBeInTheDocument()
      expect(document.activeElement).toBe(dialog())
    })

    it('a switched instance whose sheet shares an id still gets its [autofocus]', () => {
      const other = createSheets()
      extraFacades.push(other)
      sheets.open({title: 'A', content: () => <p>A</p>})
      const b = other.open({title: 'B', content: () => <input aria-label="B field" autofocus />})
      expect(b.id).toBe(sheets.__host.getSnapshot()[0]!.id)

      const root = host()
      act(() => render(<SheetHost instance={other} />, root))

      expect(document.activeElement).toBe(screen.getByLabelText('B field'))
    })
  })
})
