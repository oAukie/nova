// Game spotlight: a wide banner on top of the Games section. It shows the game you played last (Steam's
// "last played" or Nova's own last launch, whichever is newer) with its wide art, hours, and a Play button.
// "Surprise me" flicks through covers for a moment and lands on an installed game you haven't touched in a month.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Dices, Info, Play, Undo2 } from 'lucide-react'
import type { LaunchItem, LibraryGame, Section } from '@shared/types'
import { SOURCE_NAMES } from '@shared/games'
import { formatAgo, formatPlaytime, GameStatsContext, RunningIds, useLeftOff } from '../state/board'
import { libraryItem } from '../lib/search'
import { pinnedByKey } from '../lib/library'
import { iconUrl } from '../lib/visuals'
import { CoverArt } from './CoverArt'

/** Library entries that aren't really games (tools, runtimes, soundtracks). */
const NOT_A_GAME =
  /redistributable|steamworks|steamvr|wallpaper engine|soundtrack|dedicated server|\bsdk\b|benchmark|proton|runtime/i
const DAY = 86_400_000
const STALE_DAYS = 30

interface Art {
  hero?: string
  logo?: string
}

interface Props {
  library: LibraryGame[]
  sections: Section[]
  launchingId?: string | null
  onLaunch: (item: LaunchItem) => void
  /** Games tagged Up next (keys): Surprise me picks from these first. */
  upNext: string[]
  /** Opens the game page. */
  onDetails: (key: string) => void
}

export function GameSpotlight({
  library,
  sections,
  launchingId,
  onLaunch,
  upNext,
  onDetails
}: Props): React.JSX.Element | null {
  const { stats, achievements, at } = useContext(GameStatsContext)
  const running = useContext(RunningIds)

  // Pinned tiles by game key: Play goes through the tile so its launch count and "Jump back in" stay right.
  const pinned = useMemo(() => pinnedByKey(sections, library), [sections, library])

  const games = useMemo(() => library.filter((g) => !NOT_A_GAME.test(g.name)), [library])

  const lastPlayed = useCallback(
    (key: string): number =>
      Math.max(stats[key]?.lastPlayed ?? 0, pinned.get(key)?.lastLaunchedAt ?? 0),
    [stats, pinned]
  )

  const recent = useMemo(() => {
    // A pinned game that's running right now wins ("Playing now").
    const playing = games.find((g) => {
      const tile = pinned.get(g.key)
      return !!tile && running.has(tile.id)
    })
    if (playing) return playing
    let best: LibraryGame | undefined
    let bestAt = 0
    for (const g of games) {
      const t = lastPlayed(g.key)
      if (t > bestAt) {
        best = g
        bestAt = t
      }
    }
    return best
  }, [games, lastPlayed, pinned, running])

  const [surprise, setSurprise] = useState<string | null>(null)
  const [spin, setSpin] = useState<string | null>(null) // the cover flashing by during "Surprise me"
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const settledKey =
    (surprise && games.some((g) => g.key === surprise) ? surprise : null) ??
    recent?.key ??
    games[0]?.key
  const shownKey = spin ?? settledKey
  const game = games.find((g) => g.key === shownKey)
  const settled = games.find((g) => g.key === settledKey)

  // Wide art for the settled game, fetched once per game (copied from Steam's cache / Epic's CDN by main).
  const [arts, setArts] = useState<Record<string, Art>>({})
  useEffect(() => {
    if (!settledKey || settledKey in arts) return
    let live = true
    window.api
      .gameArt(settledKey)
      .then((a) => live && setArts((m) => ({ ...m, [settledKey]: a ?? {} })))
      .catch(() => live && setArts((m) => ({ ...m, [settledKey]: {} })))
    return () => {
      live = false
    }
  }, [settledKey, arts])

  const leftOff = useLeftOff(settledKey)

  if (!game || !settled) return null

  const art = arts[settled.key]
  const hero = art?.hero ?? settled.hero
  const logo = spin ? undefined : (art?.logo ?? settled.logo)
  const pinnedItem = pinned.get(game.key)
  const item = pinnedItem ?? libraryItem(game)
  const isRunning = !!pinnedItem && running.has(pinnedItem.id)
  const mode = spin ? 'spin' : surprise && surprise === settledKey ? 'surprise' : 'recent'

  const s = stats[game.key]
  const lp = lastPlayed(game.key)
  const hours = s && s.playtimeMin > 0 ? `${formatPlaytime(s.playtimeMin)} played` : ''
  const ago = lp && at ? formatAgo(lp, at) : ''
  const ach = achievements[game.key]
  const trophies = ach ? `${ach.done}/${ach.total} achievements` : ''
  let line: string
  if (mode === 'spin') line = '…'
  else if (mode === 'recent')
    line = [hours, ago && `last played ${ago}`, trophies].filter(Boolean).join(' · ')
  else if (ago) line = [`Last played ${ago}`, hours, trophies].filter(Boolean).join(' · ')
  else
    line =
      game.source === 'steam'
        ? 'Never played. Fresh start?'
        : `Waiting in your ${SOURCE_NAMES[game.source]} library`

  const eyebrow =
    mode === 'spin'
      ? 'Rolling the dice…'
      : mode === 'surprise'
        ? upNext.includes(settled.key)
          ? 'From your Up next'
          : 'How about…'
        : isRunning
          ? 'Playing now'
          : 'Continue playing'

  const surpriseMe = (): void => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    const now = Date.now()
    const avoid = new Set([settledKey, recent?.key])
    // Up next first (2.4), then games untouched for a month, then anything else.
    const next = games.filter((g) => !avoid.has(g.key) && upNext.includes(g.key))
    const stale = games.filter(
      (g) => !avoid.has(g.key) && now - lastPlayed(g.key) > STALE_DAYS * DAY
    )
    const pool = next.length ? next : stale.length ? stale : games.filter((g) => !avoid.has(g.key))
    if (!pool.length) return
    const pick = pool[Math.floor(Math.random() * pool.length)]
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || games.length < 3) {
      setSurprise(pick.key)
      return
    }
    // Flick through a dozen covers, slowing down, then land (~1.4 s).
    let t = 0
    for (let i = 0; i < 12; i++) {
      const k = games[Math.floor(Math.random() * games.length)].key
      timers.current.push(setTimeout(() => setSpin(k), t))
      t += 45 + i * i * 1.6
    }
    timers.current.push(
      setTimeout(() => {
        setSpin(null)
        setSurprise(pick.key)
      }, t)
    )
  }

  return (
    <motion.div
      layout="position"
      className="spotlight spot mb-5"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
    >
      {/* Backdrop: wide art, else the cover blown up and blurred. Stays put while the dice roll. */}
      <AnimatePresence initial={false}>
        <motion.div
          key={settled.key}
          className="absolute inset-0"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
        >
          {hero ? (
            <img
              src={iconUrl(hero)}
              alt=""
              className={`h-full w-full ${'object-cover object-[50%_30%]'}`}
              draggable={false}
            />
          ) : settled.cover ? (
            <img
              src={iconUrl(settled.cover)}
              alt=""
              className="h-full w-full scale-125 object-cover opacity-75 blur-2xl"
              draggable={false}
            />
          ) : (
            <div className="relative h-full w-full opacity-70 blur-xl">
              <CoverArt item={libraryItem(settled)} />
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-r from-[#07090f]/95 via-[#07090f]/60 to-[#07090f]/10" />
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#07090f]/60 to-transparent" />

      <div className="relative flex h-full items-center gap-5 pl-6 pr-5">
        <div className="flex min-w-0 flex-1 flex-col items-start">
          <div className="mb-2 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-white/70">
            {isRunning && mode !== 'spin' && <span className="live-dot" />}
            {eyebrow}
          </div>
          <div className="flex h-[58px] max-w-full items-center">
            {logo ? (
              <img
                src={iconUrl(logo)}
                alt={game.name}
                title={game.name}
                className="spotlight-logo"
                draggable={false}
              />
            ) : (
              <h3 className="line-clamp-2 max-w-[440px] font-display text-[25px] font-semibold leading-[1.1] text-white drop-shadow">
                {game.name}
              </h3>
            )}
          </div>
          <div className="mt-1.5 h-4 truncate text-[12.5px] text-white/70">{line}</div>
          {leftOff && mode !== 'spin' && (
            <div
              className="mt-1 h-4 max-w-[460px] truncate text-[12px] italic text-white/80"
              title={`Where you left off: ${leftOff.text}`}
            >
              Last time: “{leftOff.text}”
            </div>
          )}
          <div className="mt-3.5 flex items-center gap-2">
            <button
              className={`btn btn-primary !h-[34px] !px-4 ${launchingId === item.id ? 'launching' : ''}`}
              disabled={mode === 'spin'}
              onClick={() => onLaunch(item)}
            >
              <Play size={14} fill="currentColor" /> Play
            </button>
            <button
              className="btn spotlight-btn !h-[34px]"
              disabled={mode === 'spin'}
              onClick={surpriseMe}
            >
              <Dices size={15} /> {mode === 'surprise' ? 'Another' : 'Surprise me'}
            </button>
            <button
              className="btn spotlight-btn !h-[34px] !px-2.5"
              disabled={mode === 'spin'}
              onClick={() => onDetails(game.key)}
              title={`${game.name}: details`}
              aria-label="Game details"
            >
              <Info size={15} />
            </button>
            {mode === 'surprise' && recent && (
              <button
                className="btn spotlight-btn !h-[34px] !px-2.5"
                onClick={() => setSurprise(null)}
                title={`Back to ${recent.name}`}
                aria-label="Back to your last played game"
              >
                <Undo2 size={15} />
              </button>
            )}
          </div>
        </div>

        <div className="spotlight-cover">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.div
              key={game.key}
              className="absolute inset-0"
              initial={{ y: spin ? '-60%' : 0, opacity: spin ? 0.4 : 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: spin ? '60%' : 0, opacity: 0 }}
              transition={{ duration: spin ? 0.09 : 0.35, ease: 'easeOut' }}
            >
              <CoverArt item={libraryItem(game)} compact />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  )
}
