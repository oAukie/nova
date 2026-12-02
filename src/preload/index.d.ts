import type { NovaApi } from '../shared/types'

declare global {
  interface Window {
    api: NovaApi
  }
}
