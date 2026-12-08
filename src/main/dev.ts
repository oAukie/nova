// Dev-only switches (never active in the installed app).
import { app } from 'electron'

const dev = !app.isPackaged

/**
 * NOVA_QUIET=1: test without disturbing the user (e.g. while they play a fullscreen game): the window opens
 * without taking focus, the focus timer logs instead of showing Windows notifications, and the Quick bar opens on
 * a monitor other than the main one (without focus).
 */
export const QUIET = dev && process.env.NOVA_QUIET === '1'

/** NOVA_FAST_TIMER=1: the focus timer counts minutes as seconds. */
export const FAST_TIMER = dev && process.env.NOVA_FAST_TIMER === '1'

/**
 * NOVA_FAST_EVENTS=1: game event heads-ups count minutes as seconds, finished one-time events go after 1 minute, and
 * the game-time reminder counts its limit in seconds of play instead of minutes.
 */
export const FAST_EVENTS = dev && process.env.NOVA_FAST_EVENTS === '1'

/**
 * NOVA_FAKE_GAME=<folder>: adds "Stand-in Game" to the game library, installed in that folder. Any process started
 * from there counts as the game running (sessions, the gaming profile switch, game time) — no real game needed.
 */
export const FAKE_GAME_DIR = dev ? (process.env.NOVA_FAKE_GAME ?? '') : ''

/** NOVA_DRY_LAUNCH=1: tiles, groups and the dock log what they would open instead of opening it. */
export const DRY_LAUNCH = dev && process.env.NOVA_DRY_LAUNCH === '1'

/**
 * NOVA_FAKE_DOWNLOADS=1: four Steam games (pinned ones first) pretend Steam is busy with them: "Update waiting", paused
 * at 40%, downloading (moving), installing. Only what Nova shows changes; Steam's files are never touched.
 */
export const FAKE_DOWNLOADS = dev && process.env.NOVA_FAKE_DOWNLOADS === '1'

/**
 * NOVA_VISIBLE=1: the page counts as on screen even while other windows cover it (Chromium's occlusion check is off),
 * so scripted tests on a covered window still run animations and timers. Costs a little CPU; tests only.
 */
export const ALWAYS_VISIBLE = dev && process.env.NOVA_VISIBLE === '1'

/** The NOVA_FAKE_GAME stand-in game's library key. */
export const FAKE_GAME_KEY = 'steam:999999990'

/**
 * NOVA_FAKE_UNLOCKS=1 (with NOVA_FAKE_GAME): the stand-in game has 10 pretend achievements and unlocks one every
 * 30 s from the moment Nova starts (in memory; Steam's files are never read or touched for it).
 */
export const FAKE_UNLOCKS = dev && !!FAKE_GAME_DIR && process.env.NOVA_FAKE_UNLOCKS === '1'

/** NOVA_NEVER_AWAY=1: the day timeline counts the program in front even when nobody has touched the PC for a while. */
export const NEVER_AWAY = dev && process.env.NOVA_NEVER_AWAY === '1'
/** NOVA_FAKE_PAD=1: the controller view is driven by window.__novaPad.press('a' | 'down' | …) from tests; a real
 *  controller is never read. */
export const FAKE_PAD = dev && process.env.NOVA_FAKE_PAD === '1'
/** NOVA_SIDE_WINDOWED=1: the side screen is a 960×540 window in its monitor's bottom-right corner instead of the whole
 *  monitor (tests never cover the user's screen). */
export const SIDE_WINDOWED = dev && process.env.NOVA_SIDE_WINDOWED === '1'
