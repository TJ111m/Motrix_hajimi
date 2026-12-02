import type { HajimiApi } from '../shared/types'

declare global {
  interface Window {
    hajimi: HajimiApi
  }
}
