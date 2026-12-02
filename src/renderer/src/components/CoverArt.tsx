import type { LaunchItem } from '@shared/types'
import { colorsFor, GLYPHS, iconUrl } from '../lib/visuals'

type CoverSource = Pick<LaunchItem, 'name' | 'cover' | 'hero' | 'logo' | 'icon' | 'glyph' | 'colors'>

/**
 * The art inside a 2:3 game cover (no title or badge), best source first:
 * portrait cover → wide hero + logo → blurred app icon → gradient with glyph/letter.
 * Fills its positioned parent.
 */
export function CoverArt({ item, compact = false }: { item: CoverSource; compact?: boolean }): React.JSX.Element {
  if (item.cover) {
    return <img src={iconUrl(item.cover)} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
  }

  if (item.hero) {
    return (
      <div className="absolute inset-0 overflow-hidden bg-[#0d1018]">
        <img src={iconUrl(item.hero)} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/20 to-black/60" />
        {item.logo && (
          <img
            src={iconUrl(item.logo)}
            alt=""
            className="absolute left-1/2 top-[32%] w-[82%] -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow-lg"
            draggable={false}
          />
        )}
      </div>
    )
  }

  const realIcon = item.icon && !item.glyph ? iconUrl(item.icon) : null
  if (realIcon) {
    return (
      <div className="absolute inset-0 overflow-hidden bg-[#10131f]">
        <img src={realIcon} alt="" className="absolute inset-0 h-full w-full scale-[2.2] object-cover opacity-70 blur-2xl" draggable={false} />
        <div className="absolute inset-0 bg-gradient-to-b from-white/10 to-transparent" />
        <img
          src={realIcon}
          alt=""
          className={`app-icon absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2 ${compact ? 'h-11 w-11' : 'h-16 w-16'}`}
          draggable={false}
        />
      </div>
    )
  }

  const [c1, c2] = colorsFor(item)
  const Glyph = item.glyph ? GLYPHS[item.glyph] : undefined
  return (
    <div className="absolute inset-0" style={{ background: `linear-gradient(160deg, ${c2} 0%, ${c1} 70%)` }}>
      <div
        className="absolute inset-0 opacity-60"
        style={{ background: 'radial-gradient(120% 70% at 50% 0%, rgb(255 255 255 / 0.22), transparent 60%)' }}
      />
      {Glyph ? (
        <Glyph size={compact ? 64 : 92} strokeWidth={1} className="absolute -right-4 top-6 text-white/25" aria-hidden />
      ) : (
        <span
          className="absolute right-3 top-2 font-display font-semibold leading-none text-white/20"
          style={{ fontSize: compact ? 64 : 88 }}
        >
          {item.name.charAt(0)}
        </span>
      )}
    </div>
  )
}
