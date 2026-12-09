import {render} from 'preact'
import type {ComponentChildren} from 'preact'
import {act} from 'preact/test-utils'

export {act}

const roots: HTMLElement[] = []

/** Renders `vnode` into a fresh container on `document.body`, flushed. */
export function mount(vnode: ComponentChildren): HTMLElement {
  const root = document.createElement('div')
  document.body.append(root)
  act(() => render(vnode, root))
  roots.push(root)
  return root
}

/** Unmounts every root `mount()` made, so no host outlives its test. */
export function unmountAll(): void {
  for (const root of roots.splice(0)) {
    act(() => render(null, root))
    root.remove()
  }
}
