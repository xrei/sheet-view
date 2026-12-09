import type {ComponentChildren} from 'preact'

import {createFacade} from '../core/facade'
import type {SheetDisplayProps} from '../core/facade'
import {createSheetCore, sheetCore} from '../core/sheetCore'
import type {SheetCore} from '../core/types'

/**
 * The `{close, update}` ctx handed to Preact slot factories. `update` is the
 * facade's, so it accepts `ComponentChildren` slots.
 */
export interface SheetPreactContext {
  close: () => void
  update: (next: Partial<SheetPreactProps>) => void
}

/** A Preact slot: children, or a factory receiving the sheet's `{close, update}` ctx. */
export type PreactSlot =
  | ComponentChildren
  | ((ctx: SheetPreactContext) => ComponentChildren)

/** Props accepted by `sheets.open(...)`. Slots widen to `ComponentChildren`. */
export interface SheetPreactProps extends SheetDisplayProps {
  headerSlot?: PreactSlot
  icon?: PreactSlot
  closeIcon?: PreactSlot
  content?: PreactSlot
  footer?: PreactSlot
  overlaySlot?: PreactSlot
}

/** The handle returned by `sheets.open(...)`. Stable for the sheet's life. */
export interface SheetPublicHandle {
  id: number
  close: () => void
  update: (next: Partial<SheetPreactProps>) => void
}

/** Preact slot values tracked per sheet id. */
export interface SheetRenderFns {
  headerSlot?: PreactSlot
  icon?: PreactSlot
  closeIcon?: PreactSlot
  content?: PreactSlot
  footer?: PreactSlot
  overlaySlot?: PreactSlot
}

/** @internal Wiring consumed by `<SheetHost>` and `useSheetPortalTarget`. */
export interface SheetsHostBinding {
  subscribe: SheetCore['subscribe']
  getSnapshot: SheetCore['getSnapshot']
  getRenderFns: (id: number) => SheetRenderFns | undefined
  /** The facade handle for a sheet: the ctx `update` Preact slots must receive. */
  getHandle: (id: number) => SheetPublicHandle | undefined
}

/** The imperative facade returned by `createSheets(...)`. */
export interface Sheets {
  open: (props?: SheetPreactProps) => SheetPublicHandle
  closeAll: () => void
  /** True while any open sheet has `closeDisabled`, handy for beforeunload guards. */
  hasLocked: () => boolean
  /** @internal */
  readonly __host: SheetsHostBinding
  /** @internal Test-only synchronous teardown. */
  __resetForTests: () => void
}

export function createSheets(core: SheetCore = createSheetCore()): Sheets {
  return createFacade<PreactSlot>(core)
}

/** The default facade, bound to the shared `sheetCore` singleton. */
export const sheets: Sheets = createSheets(sheetCore)
