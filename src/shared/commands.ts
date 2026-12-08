// Hub commands from other windows (the Quick bar, the in-game panel, the side screen): main checks each one
// before it reaches the hub ('hub:command'). Pure, so the rules have unit checks.
import type { HubCommand } from './types'
import { cleanBookKey } from './gamebook'

const FOCUS_PRESETS = ['25/5', '50/10', '90/15']

/** Only well-formed commands reach the hub. */
export function cleanCommand(raw: unknown): HubCommand | null {
  const c = raw as Partial<HubCommand> | null
  switch (c?.type) {
    case 'settings':
    case 'storage':
    case 'edit':
    case 'screen-time':
    case 'shortcuts':
      return { type: c.type }
    case 'work-mode':
    case 'clock-seconds':
      return { type: c.type, on: !!(c as { on?: unknown }).on }
    case 'focus': {
      const preset = (c as { preset?: unknown }).preset
      return typeof preset === 'string' && FOCUS_PRESETS.includes(preset)
        ? { type: 'focus', preset: preset as '25/5' }
        : null
    }
    case 'copy-shot':
      return { type: 'copy-shot' }
    case 'controller':
      return { type: 'controller' }
    case 'game': {
      const key = (c as { key?: unknown }).key
      return typeof key === 'string' && /^(steam|epic|xbox|riot):[\w.!-]{1,200}$/.test(key)
        ? { type: 'game', key }
        : null
    }
    case 'side': {
      const on = (c as { on?: unknown }).on
      return on === undefined
        ? { type: 'side' }
        : typeof on === 'boolean'
          ? { type: 'side', on }
          : null
    }
    case 'page': {
      const p = c as { id?: unknown; name?: unknown }
      return typeof p.id === 'string' &&
        /^[\w-]{1,64}$/.test(p.id) &&
        typeof p.name === 'string' &&
        p.name.length <= 80
        ? { type: 'page', id: p.id, name: p.name }
        : null
    }
    case 'notebook': {
      const n = c as { key?: unknown; name?: unknown; part?: unknown }
      const key = cleanBookKey(n.key)
      return key && typeof n.name === 'string' && n.name.length <= 200
        ? {
            type: 'notebook',
            key,
            name: n.name,
            part: n.part === 'dailies' ? 'dailies' : 'notebook'
          }
        : null
    }
    case 'recap': {
      const p = (c as { period?: Record<string, unknown> }).period
      const int = (v: unknown, lo: number, hi: number): v is number =>
        typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
      if (p?.kind === 'week' && int(p.back, 0, 60))
        return { type: 'recap', period: { kind: 'week', back: p.back } }
      if (p?.kind === 'year' && int(p.year, 2000, 2200))
        return { type: 'recap', period: { kind: 'year', year: p.year } }
      if (
        p?.kind === 'month' &&
        (p.month === undefined || int(p.month, 1, 12)) &&
        (p.year === undefined || int(p.year, 2000, 2200))
      )
        return {
          type: 'recap',
          period: {
            kind: 'month',
            ...(p.month !== undefined ? { month: p.month as number } : {}),
            ...(p.year !== undefined ? { year: p.year as number } : {})
          }
        }
      return null
    }
    default:
      return null
  }
}
