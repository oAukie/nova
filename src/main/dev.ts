// Dev-only switches (never active in the installed app).
import { app } from 'electron'

const dev = !app.isPackaged

/**
 * NOVA_QUIET=1: test without disturbing the user (e.g. while they play a fullscreen game): the window opens
 * without taking focus, and the focus timer logs instead of showing Windows notifications.
 */
export const QUIET = dev && process.env.NOVA_QUIET === '1'

/** NOVA_FAST_TIMER=1: the focus timer counts minutes as seconds. */
export const FAST_TIMER = dev && process.env.NOVA_FAST_TIMER === '1'

/** NOVA_DRY_LAUNCH=1: tiles, groups and the dock log what they would open instead of opening it. */
export const DRY_LAUNCH = dev && process.env.NOVA_DRY_LAUNCH === '1'
