import {createPortal} from 'preact'
import type {ComponentChildren} from 'preact'
import {useContext, useLayoutEffect, useState} from 'preact/hooks'

import {liveMove} from '../core/layer'
import type {SheetLayerName} from '../core/types'
import {SheetLayoutContext, useSheetPortalTarget} from './hooks'
import type {SheetPortalTargetOptions} from './hooks'
import type {Sheets} from './sheets'

export interface SheetPortalProps {
  children?: ComponentChildren
  /**
   * `'anchored'` (default) mounts inside the card: unclipped, moves with the card
   * through the entrance / drag / exit, and a click here never dismisses the
   * sheet. Position children `absolute`, the card is their offsetParent.
   *
   * `'viewport'` mounts in the sheet's top layer: above the card, viewport-fixed,
   * does not follow the card. Position children `fixed`.
   *
   * `position: fixed` inside the card resolves against the card, not the
   * viewport: the card declares `will-change: transform`, which makes it their
   * containing block. Use `'viewport'` for that.
   */
  layer?: SheetLayerName
  /** Stay mounted while the sheet closes, for an exit-animated toast. Default `false`. */
  keepOnClose?: boolean
  /** Facade to read when rendered outside a sheet slot. Defaults to the `sheets` singleton. */
  instance?: Sheets
}

/**
 * Portals a popover into the right place inside an open sheet.
 *
 * Owns one stable `display: contents` host: it generates no box, so it cannot
 * swallow a backdrop press or the drag gesture, and a target change moves that
 * host instead of remounting the subtree, so animations, focus and media survive.
 */
export function SheetPortal({
  children,
  layer = 'anchored',
  keepOnClose = false,
  instance,
}: SheetPortalProps): ComponentChildren {
  const layout = useContext(SheetLayoutContext)
  const options: SheetPortalTargetOptions = instance ? {layer, instance} : {layer}
  const target = useSheetPortalTarget(options)

  // One stable host for the component's whole life. Client-only, like open().
  const [host] = useState<HTMLElement | null>(() => {
    if (typeof document === 'undefined') return null
    const node = document.createElement('div')
    node.style.display = 'contents'
    node.style.pointerEvents = 'auto'
    return node
  })

  // A layout effect, so the host is in place before the browser paints it.
  useLayoutEffect(() => {
    if (!host || !target || host.parentNode === target) return
    liveMove(target, host)
  }, [target, host])

  // Detach only on unmount: a cleanup keyed on `target` would disconnect the
  // host before the move above, forcing the state-losing appendChild path.
  useLayoutEffect(() => () => host?.remove(), [host])

  if (!host) return null
  // An anchored panel measured against a card that is sliding away is wrong, and
  // the top layer stays clickable for the whole exit, so leave by default.
  if (!keepOnClose && layout?.isClosing === true) return null

  return createPortal(children, host)
}
