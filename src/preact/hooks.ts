import {createContext} from 'preact'
import type {Context} from 'preact'
import {useContext, useLayoutEffect, useRef, useState} from 'preact/hooks'

import {portalFallback, topmostLayer} from '../core/facade'
import type {SheetLayoutValue} from '../core/facade'
import type {SheetLayerName} from '../core/types'
import {sheets as defaultSheets} from './sheets'
import type {Sheets} from './sheets'

export type {SheetLayoutValue}

/**
 * @internal `useSyncExternalStore` without `preact/compat`, whose import installs
 * global `options` hooks for the whole app. Re-renders when `read()` changes
 * by `Object.is`.
 */
export function useStore<T>(
  subscribe: (listener: () => void) => () => void,
  read: () => T,
): T {
  const value = read()
  const [, rerender] = useState<object>({})
  const latest = useRef({value, read})
  latest.current = {value, read}
  // The check on subscribe catches an emit between this render and its commit.
  useLayoutEffect(() => {
    const sync = (): void => {
      if (!Object.is(latest.current.value, latest.current.read())) rerender({})
    }
    sync()
    return subscribe(sync)
  }, [subscribe])
  return value
}

export const SheetLayoutContext: Context<SheetLayoutValue | null> =
  createContext<SheetLayoutValue | null>(null)

/**
 * Layout handles and motion phase of the sheet this component renders inside.
 * `null` outside a sheet slot. Context follows the component tree, not the DOM
 * tree, so this reads through portals from anywhere inside your slot content.
 */
export function useSheetLayout(): SheetLayoutValue | null {
  return useContext(SheetLayoutContext)
}

export interface SheetPortalTargetOptions {
  /** Which layer to target. Defaults to `'anchored'`. */
  layer?: SheetLayerName
  /**
   * The facade to read when this component renders outside any sheet slot (a
   * root-level toast host, say). Ignored inside a slot, where the sheet is known
   * from context. Defaults to the shared `sheets` singleton.
   */
  instance?: Sheets
}

/**
 * The node to portal app-authored popovers into, the value you hand to a
 * library's `container` / `portalTarget` prop.
 *
 * Resolution order: this sheet (from context) → the topmost sheet of `instance`
 * → `document.body`. It never returns null, so callers write no fallback.
 *
 * A *closing* sheet still resolves to its own node: flipping the target mid-exit
 * reparents the content and restarts its animations. Read
 * `useSheetLayout().isClosing` to decide whether to render, or use `<SheetPortal>`.
 *
 * Client-only, like `open()`: on the server there is nothing to portal into.
 */
export function useSheetPortalTarget(
  options: SheetPortalTargetOptions = {},
): HTMLElement {
  const {layer = 'anchored', instance = defaultSheets} = options
  const layout = useContext(SheetLayoutContext)
  const {subscribe, getSnapshot} = instance.__host
  // The resolved node, not the entries array: the array's identity changes on
  // every emit while the layer node rarely does.
  const topmostTarget = useStore(subscribe, () => topmostLayer(getSnapshot(), layer))

  if (layout) return layout.layers[layer]
  return topmostTarget ?? portalFallback(layer)
}
