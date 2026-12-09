import {createContext} from 'react'
import type {Context} from 'react'

import type {SheetLayoutValue} from '../core/facade'

export type {SheetLayoutValue}

export const SheetLayoutContext: Context<SheetLayoutValue | null> =
  createContext<SheetLayoutValue | null>(null)
