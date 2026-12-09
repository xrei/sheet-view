import type {ReactNode} from 'react'

import {createFacade} from '../core/facade'
import type {SheetDisplayProps} from '../core/facade'
import {createSheetCore, sheetCore} from '../core/sheetCore'
import type {SheetCore} from '../core/types'

/**
 * The `{close, update}` ctx handed to React slot factories. `update` is the
 * facade's, so it accepts `ReactNode` slots.
 */
export interface SheetReactContext {
  close: () => void
  update: (next: Partial<SheetReactProps>) => void
}

/** A React slot: a node, or a factory receiving the sheet's `{close, update}` ctx. */
export type ReactSlot = ReactNode | ((ctx: SheetReactContext) => ReactNode)

/** Props accepted by `sheets.open(...)`. Slots widen to `ReactNode`. */
export interface SheetReactProps extends SheetDisplayProps {
  headerSlot?: ReactSlot
  icon?: ReactSlot
  closeIcon?: ReactSlot
  content?: ReactSlot
  footer?: ReactSlot
  overlaySlot?: ReactSlot
}

/** The handle returned by `sheets.open(...)`. Stable for the sheet's life. */
export interface SheetPublicHandle {
  id: number
  close: () => void
  update: (next: Partial<SheetReactProps>) => void
}

/** React slot render-fns tracked per sheet id. */
export interface SheetRenderFns {
  headerSlot?: ReactSlot
  icon?: ReactSlot
  closeIcon?: ReactSlot
  content?: ReactSlot
  footer?: ReactSlot
  overlaySlot?: ReactSlot
}

/** @internal Wiring consumed by `<SheetHost>` and `useSheetPortalTarget`. */
export interface SheetsHostBinding {
  subscribe: SheetCore['subscribe']
  getSnapshot: SheetCore['getSnapshot']
  getRenderFns: (id: number) => SheetRenderFns | undefined
  /** The facade handle for a sheet: the ctx `update` React slots must receive. */
  getHandle: (id: number) => SheetPublicHandle | undefined
}

/** The imperative facade returned by `createSheets(...)`. */
export interface Sheets {
  open: (props?: SheetReactProps) => SheetPublicHandle
  closeAll: () => void
  /** True while any open sheet has `closeDisabled`, handy for beforeunload guards. */
  hasLocked: () => boolean
  /** @internal */
  readonly __host: SheetsHostBinding
  /** @internal Test-only synchronous teardown. */
  __resetForTests: () => void
}

export function createSheets(core: SheetCore = createSheetCore()): Sheets {
  return createFacade<ReactSlot>(core)
}

/** The default facade, bound to the shared `sheetCore` singleton. */
export const sheets: Sheets = createSheets(sheetCore)
