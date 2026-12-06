// Folder peek (2.3): folder tiles tell the provider (components/FolderPeek.tsx) when the mouse rests on them.
import { createContext } from 'react'
import type { LaunchItem } from '@shared/types'

export interface PeekApi {
  enter(item: LaunchItem, el: HTMLElement): void
  leave(): void
}

export const PeekContext = createContext<PeekApi | null>(null)
