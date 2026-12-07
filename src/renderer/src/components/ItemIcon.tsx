import type { CSSProperties } from 'react'
import type { LaunchItem } from '@shared/types'
import { GLYPHS, colorsFor, iconUrl } from '../lib/visuals'

type IconSource = Pick<LaunchItem, 'name' | 'glyph' | 'colors'> &
  Partial<Pick<LaunchItem, 'icon' | 'kind' | 'cover' | 'steps' | 'items'>>

/**
 * A tile's icon: the real app icon if there is one (and no glyph override),
 * otherwise a gradient squircle with a glyph or the first letter.
 */
export function ItemIcon({
  item,
  size = 54
}: {
  item: IconSource
  size?: number
}): React.JSX.Element {
  if (item.kind === 'group' && !item.glyph && item.steps?.length) {
    // A launch group: its first four steps' icons in a 2×2 grid on a glass plate.
    const cell = Math.round(size * 0.38)
    return (
      <div
        className="group-plate"
        style={{ width: size, height: size, borderRadius: size * 0.28, gap: size * 0.06 }}
      >
        {item.steps.slice(0, 4).map((s) => (
          <ItemIcon key={s.id} item={s} size={cell} />
        ))}
      </div>
    )
  }
  if (item.kind === 'stack' && !item.glyph && !item.icon && item.items?.length) {
    // A stack (2.6): its first four tiles in a 2×2 grid, on a plate with a soft accent edge.
    const cell = Math.round(size * 0.38)
    return (
      <div
        className="group-plate stack-plate"
        style={{ width: size, height: size, borderRadius: size * 0.28, gap: size * 0.06 }}
      >
        {item.items.slice(0, 4).map((s) => (
          <ItemIcon key={s.id} item={s} size={cell} />
        ))}
      </div>
    )
  }
  if (item.kind === 'game' && item.cover && !item.glyph) {
    // A game in a square-tile section: crop its cover art into the squircle (Steam's shortcut icons are tiny).
    return (
      <div
        className="tile-icon overflow-hidden"
        style={{ width: size, height: size, borderRadius: size * 0.28 }}
      >
        <img
          src={iconUrl(item.cover)}
          alt=""
          draggable={false}
          className="h-full w-full object-cover"
        />
      </div>
    )
  }
  if (item.icon && !item.glyph && item.kind === 'web') {
    // Site icons are usually drawn for white pages (e.g. GitHub's black logo), so give them a light plate.
    return (
      <div className="web-plate" style={{ width: size, height: size, borderRadius: size * 0.28 }}>
        <img
          src={iconUrl(item.icon)}
          alt=""
          draggable={false}
          style={{ width: size * 0.6, height: size * 0.6 }}
        />
      </div>
    )
  }
  if (item.icon && !item.glyph) {
    return (
      <img
        src={iconUrl(item.icon)}
        alt=""
        draggable={false}
        className="app-icon"
        style={{ width: size * 0.96, height: size * 0.96 }}
      />
    )
  }
  const [c1, c2] = colorsFor(item)
  const Glyph = item.glyph ? GLYPHS[item.glyph] : undefined
  return (
    <div
      className="tile-icon"
      style={
        {
          width: size,
          height: size,
          borderRadius: size * 0.28,
          background: `linear-gradient(145deg, ${c2}, ${c1})`,
          '--glow': c1
        } as CSSProperties
      }
    >
      {Glyph ? (
        <Glyph size={size * 0.48} strokeWidth={1.7} />
      ) : (
        <span className="font-display font-semibold" style={{ fontSize: size * 0.42 }}>
          {item.name.trim().charAt(0).toUpperCase() || '?'}
        </span>
      )}
    </div>
  )
}
