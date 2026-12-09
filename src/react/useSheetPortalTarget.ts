import {useContext, useSyncExternalStore} from 'react'

import {portalFallback, topmostLayer} from '../core/facade'
import type {SheetLayerName} from '../core/types'
import {SheetLayoutContext} from './SheetLayoutContext'
import {sheets as defaultSheets} from './sheets'
import type {Sheets} from './sheets'

const serverTarget = (): null => null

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
  options: SheetPortalTargetOptions = {}): HTMLElement {
  const {layer = 'anchored', instance = defaultSheets} = options
  const layout = useContext(SheetLayoutContext)
  const {subscribe, getSnapshot} = instance.__host
  // The snapshot is the resolved node, not the entries array: the array's
  // identity changes on every emit while the layer node rarely does, and
  // useSyncExternalStore re-renders only when the snapshot changes (Object.is).
  const topmostTarget = useSyncExternalStore(
    subscribe,
    () => topmostLayer(getSnapshot(), layer),
    serverTarget,
  )

  if (layout) return layout.layers[layer]
  return topmostTarget ?? portalFallback(layer)
}
