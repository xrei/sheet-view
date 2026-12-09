import {Component, createPortal, h} from 'preact'
import type {ComponentChildren, ErrorInfo} from 'preact'
import {useLayoutEffect, useMemo} from 'preact/hooks'

import {slotContext} from '../core/facade'
import type {SheetLayoutValue} from '../core/facade'
import type {SheetEntrySnapshot} from '../core/types'
import {SheetLayoutContext, useStore} from './hooks'
import {sheets as defaultSheets} from './sheets'
import type {
  PreactSlot,
  SheetPreactContext,
  SheetPublicHandle,
  SheetRenderFns,
  Sheets,
} from './sheets'

/** Reported when a slot throws. `slot` is the prop name that failed. */
export type SheetSlotErrorHandler = (
  error: unknown,
  info: ErrorInfo,
  slot: string,
) => void

export interface SheetHostProps {
  /** The facade to render. Defaults to the shared `sheets` singleton. */
  instance?: Sheets
  /**
   * Called when a slot throws, after the library logs it. A reporting seam for
   * Sentry and the like, not a place to render a fallback: the failed slot
   * renders nothing.
   */
  onSlotError?: SheetSlotErrorHandler
}

export function SheetHost({
  instance = defaultSheets,
  onSlotError,
}: SheetHostProps): ComponentChildren {
  const {subscribe, getSnapshot, getRenderFns, getHandle} = instance.__host
  const entries = useStore(subscribe, getSnapshot)
  return entries.map((entry) =>
    h(SheetPortals, {
      key: entry.id,
      entry,
      publicHandle: getHandle(entry.id),
      getRenderFns,
      onSlotError,
    }),
  )
}

interface SlotBoundaryProps {
  /** Slot name, for the console message. */
  slot: string
  onError: ((error: unknown, info: ErrorInfo) => void) | undefined
}

/**
 * Contains a throw to the one slot that threw. `<SheetHost>` mounts at the app
 * root, so without this a throw in sheet content escapes into the app's own
 * render. One boundary per slot: a crashing `content` leaves the header and its
 * close button intact, so the sheet stays dismissable.
 */
class SlotBoundary extends Component<SlotBoundaryProps, {failed: boolean}> {
  constructor(props: SlotBoundaryProps) {
    super(props)
    this.state = {failed: false}
  }

  static override getDerivedStateFromError(): {failed: boolean} {
    return {failed: true}
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(
      `[sheet-view] The "${this.props.slot}" slot threw and was left empty. The sheet and the rest of your app are still mounted.`,
      error,
    )
    this.props.onError?.(error, info)
  }

  override render(): ComponentChildren {
    // The boundary is keyed by sheet, so a failed slot stays blank until that
    // sheet closes.
    return this.state.failed ? null : this.props.children
  }
}

/**
 * Invokes a slot factory. It happens in a child of the boundary: calling it in
 * SheetPortals' own render would put a throwing factory outside the boundary.
 */
function SlotRender({
  slot,
  ctx,
}: {
  slot: PreactSlot
  ctx: SheetPreactContext
}): ComponentChildren {
  return typeof slot === 'function'
    ? (slot as (c: SheetPreactContext) => ComponentChildren)(ctx)
    : slot
}

interface SheetPortalsProps {
  entry: SheetEntrySnapshot
  publicHandle: SheetPublicHandle | undefined
  getRenderFns: (id: number) => SheetRenderFns | undefined
  onSlotError: SheetSlotErrorHandler | undefined
}

function SheetPortals({
  entry,
  publicHandle,
  getRenderFns,
  onSlotError,
}: SheetPortalsProps): ComponentChildren {
  const {slots, handle, layers, card, scroll, phase, isClosing} = entry
  const ctx = useMemo<SheetPreactContext>(
    () => slotContext(handle, publicHandle),
    [handle, publicHandle],
  )
  const layout = useMemo<SheetLayoutValue>(
    () => ({card, content: slots.content, scroll, slots, layers, phase, isClosing}),
    [card, scroll, slots, layers, phase, isClosing],
  )

  // The slots commit after showModal() ran the dialog's focusing steps, so the
  // `autofocus` those steps would have honoured is applied on the sheet's first
  // commit, unless focus has left the spot the core gave it. Keyed on the card:
  // ids restart per core, so a switched `instance` can reuse this component.
  const placed = useMemo(() => document.activeElement, [card])
  useLayoutEffect(() => {
    if (isClosing || !placed || document.activeElement !== placed) return
    if (!card.closest('dialog')?.contains(placed)) return
    for (const el of card.querySelectorAll<HTMLElement>('[autofocus]')) {
      el.focus({preventScroll: true})
      if (document.activeElement === el) return
    }
  }, [card])

  const fns = getRenderFns(entry.id)
  if (!fns) return null

  const portal = (
    name: string,
    slot: PreactSlot | undefined,
    target: HTMLElement,
  ): ComponentChildren =>
    slot == null
      ? null
      : createPortal(
          h(
            SlotBoundary,
            {
              slot: name,
              onError: onSlotError
                ? (error, info) => onSlotError(error, info, name)
                : undefined,
            },
            h(SlotRender, {slot, ctx}),
          ),
          target,
        )

  return h(
    SheetLayoutContext.Provider,
    {value: layout},
    portal('headerSlot', fns.headerSlot, slots.header),
    // A custom header owns the whole row, so neither glyph has anywhere to go.
    fns.headerSlot == null && portal('icon', fns.icon, slots.icon),
    fns.headerSlot == null && portal('closeIcon', fns.closeIcon, slots.closeIcon),
    portal('content', fns.content, slots.content),
    portal('footer', fns.footer, slots.footer),
    portal('overlaySlot', fns.overlaySlot, slots.overlay),
  )
}
