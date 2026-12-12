import { createContext } from 'react'

/**
 * 3.1: "Use as Nova's background" for a screenshot (withColors: also the accent pair from the picture). Only the hub
 * provides it (it owns the settings); elsewhere, e.g. the side screen, the menu entries are hidden.
 */
export const CaptureBackgroundContext = createContext<((id: string, withColors: boolean) => void) | null>(null)
