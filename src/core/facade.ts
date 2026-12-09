import {devWarn} from './dev'
import type {
  SheetCore,
  SheetEntrySnapshot,
  SheetHandle,
  SheetLayerName,
  SheetLayers,
  SheetOpenProps,
  SheetPhase,
  SheetSlots,
} from './types'

/**
 * The props that hold renderable slots. A facade keeps them in its own table
 * and never hands them to the core: the host renders them into the slot nodes.
 */
export const SLOT_KEYS = [
  'headerSlot',
  'icon',
  'closeIcon',
  'content',
  'footer',
  'overlaySlot',
] as const
export type SlotKey = (typeof SLOT_KEYS)[number]

/** Every `open()` prop except the slots, which a facade retypes. */
export type SheetDisplayProps = Omit<SheetOpenProps, SlotKey>

/** `open()` props with every slot widened to `S`. */
export type FacadeProps<S> = SheetDisplayProps & {[K in SlotKey]?: S}

/** The slot values tracked per sheet id. */
export type FacadeSlots<S> = {[K in SlotKey]?: S}

/** The `{close, update}` ctx a facade hands its slot factories. */
export interface FacadeContext<S> {
  close: () => void
  update: (next: Partial<FacadeProps<S>>) => void
}

export interface FacadeHandle<S> {
  id: number
  close: () => void
  update: (next: Partial<FacadeProps<S>>) => void
}

export interface FacadeHost<S> {
  subscribe: SheetCore['subscribe']
  getSnapshot: SheetCore['getSnapshot']
  getRenderFns: (id: number) => FacadeSlots<S> | undefined
  getHandle: (id: number) => FacadeHandle<S> | undefined
}

export interface Facade<S> {
  open: (props?: FacadeProps<S>) => FacadeHandle<S>
  closeAll: () => void
  hasLocked: () => boolean
  readonly __host: FacadeHost<S>
  __resetForTests: () => void
}

/**
 * Everything a component rendered inside a sheet slot needs in order to place
 * a popover: the nodes to mount into, the nodes to measure against, and
 * whether measuring is safe yet.
 */
export interface SheetLayoutValue {
  /**
   * The positioning root for `layers.anchored` children, `position: relative`
   * and never clipping. This is the offsetParent your `strategy: 'absolute'`
   * coordinates resolve against.
   */
  card: HTMLElement
  /** The body scroller. A scroll ancestor of any trigger inside the content slot. */
  content: HTMLElement
  /**
   * The drag scroller, and the outermost thing that clips. Pass it as the
   * collision `boundary` of whatever positions your panel: the viewport is the
   * wrong boundary for a card-anchored menu.
   */
  scroll: HTMLElement
  slots: SheetSlots
  /** Popover mount nodes of this sheet. */
  layers: SheetLayers
  /** Motion phase. `'settled'` means viewport-coordinate measurements are stable. */
  phase: SheetPhase
  /** True from the moment a close starts. Anchored panels should unmount. */
  isClosing: boolean
}

function pickSlots<S>(props: Partial<FacadeProps<S>>): FacadeSlots<S> {
  const out: FacadeSlots<S> = {}
  for (const k of SLOT_KEYS) {
    const value = props[k]
    if (value !== undefined) out[k] = value
  }
  return out
}

const SKIP_KEYS = new Set<string>(SLOT_KEYS)

function toDisplayProps(
  props: object,
  includeTitle: boolean,
  fallbackTitle?: string,
): SheetOpenProps {
  const display: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(props)) {
    if (SKIP_KEYS.has(k)) continue
    if (v === undefined) continue
    display[k] = v
  }
  if (!includeTitle) {
    // Erase, don't delete: the core merges props on update(), so a deleted key
    // leaves an earlier title in place and rebuilds the default header under the
    // custom one.
    display['title'] = undefined
    // The core can't fall back to `title` once it's erased, so carry the name
    // across rather than leave the dialog unnamed.
    if (display['ariaLabel'] === undefined && fallbackTitle) {
      display['ariaLabel'] = fallbackTitle
    }
  }
  return display as SheetOpenProps
}

/**
 * The imperative half of a framework adapter: `open()` keeps slot values in a
 * table keyed by sheet id, hands the core only display props, and a host
 * subscribed through `__host` renders the table into the slot nodes.
 */
export function createFacade<S>(core: SheetCore): Facade<S> {
  const renderMap = new Map<number, FacadeSlots<S>>()
  const publicHandleById = new Map<number, FacadeHandle<S>>()
  // Last `title` seen per sheet: an update() patch that only sets `headerSlot`
  // carries no title, and the dialog still needs a name.
  const titleById = new Map<number, string>()

  function updateHandle(
    id: number,
    coreHandle: SheetHandle,
    next: Partial<FacadeProps<S>>,
  ): void {
    const slots = pickSlots(next)
    if (Object.keys(slots).length) {
      renderMap.set(id, {...(renderMap.get(id) ?? {}), ...slots})
    }
    if (next.title != null) titleById.set(id, next.title)
    const hasCustomHeader = renderMap.get(id)?.headerSlot != null
    coreHandle.update(toDisplayProps(next, !hasCustomHeader, titleById.get(id)))
  }

  function open(props: FacadeProps<S> = {}): FacadeHandle<S> {
    const strategy = props.strategy ?? 'reuse'

    // A keyed re-open that omits headerSlot but passes a title would rebuild the
    // default header under the live custom one, so this consults the sheet
    // already on screen, not just this call's props.
    const live =
      props.key != null
        ? core.getSnapshot().find((e) => e.key === props.key && !e.isClosing)
        : undefined
    const hasCustomHeader =
      props.headerSlot != null ||
      (live != null &&
        strategy === 'update' &&
        renderMap.get(live.id)?.headerSlot != null)
    const fallbackTitle =
      props.title ?? (live != null ? titleById.get(live.id) : undefined)

    let id = 0
    const coreOnExited = (): void => {
      props.onExited?.()
      renderMap.delete(id)
      publicHandleById.delete(id)
      titleById.delete(id)
    }

    const coreHandle = core.open({
      ...toDisplayProps(props, !hasCustomHeader, fallbackTitle),
      onExited: coreOnExited,
    })
    id = coreHandle.id

    const existing = publicHandleById.get(id)
    if (existing && strategy === 'reuse') return existing
    if (props.title != null) titleById.set(id, props.title)
    if (existing && strategy === 'update') {
      renderMap.set(id, {...(renderMap.get(id) ?? {}), ...pickSlots(props)})
      return existing
    }

    renderMap.set(id, pickSlots(props))
    const handle: FacadeHandle<S> = {
      id,
      close: coreHandle.close,
      update: (next) => updateHandle(id, coreHandle, next),
    }
    publicHandleById.set(id, handle)
    return handle
  }

  return {
    open,
    closeAll(): void {
      core.closeAll()
    },
    hasLocked(): boolean {
      return core.getSnapshot().some((e) => e.closeDisabled)
    },
    __host: {
      subscribe: core.subscribe,
      getSnapshot: core.getSnapshot,
      getRenderFns: (id) => renderMap.get(id),
      getHandle: (id) => publicHandleById.get(id),
    },
    __resetForTests(): void {
      core.__resetForTests()
      renderMap.clear()
      publicHandleById.clear()
      titleById.clear()
    },
  }
}

/**
 * The ctx a host hands slot factories. `update` must be the facade's: a slot
 * value routed through the core resolves to nothing and replaceChildren()s the
 * slot empty, wiping the DOM the host renders into. Without a facade handle the
 * slot keys are stripped for the same reason.
 */
export function slotContext<S>(
  handle: SheetHandle,
  publicHandle: FacadeHandle<S> | undefined,
): FacadeContext<S> {
  return {
    close: handle.close,
    update:
      publicHandle?.update ??
      ((next: Partial<FacadeProps<S>>): void => {
        const display: Record<string, unknown> = {...next}
        for (const k of SLOT_KEYS) delete display[k]
        handle.update(display as Partial<SheetOpenProps>)
      }),
  }
}

/** The popover layer of the topmost sheet, or null when none is open. */
export function topmostLayer(
  entries: SheetEntrySnapshot[],
  layer: SheetLayerName,
): HTMLElement | null {
  const topmost = entries[entries.length - 1]
  return topmost ? topmost.layers[layer] : null
}

/** Where `useSheetPortalTarget` lands with no sheet to resolve against. */
export function portalFallback(layer: SheetLayerName): HTMLElement {
  if (layer === 'anchored') {
    // A viewport overlay legitimately outlives every sheet; an anchored panel
    // with nothing to anchor to is almost always a bug.
    devWarn(
      'useSheetPortalTarget({layer: "anchored"}) fell back to document.body, no sheet is open. Anchored panels belong to a sheet; did you mean layer: "viewport"?',
    )
  }
  return (globalThis as {document?: Document}).document?.body as HTMLElement
}
