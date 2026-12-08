// The big, rarely used screens load on first use instead of with the page (faster start at sign-in). App.tsx wraps
// these in React.lazy; preloadDialogs() fetches them while Nova is idle after startup, so the first open is instant.
type Settings = typeof import('../components/SettingsDialog')
type Add = typeof import('../components/AddDialog')
type Edit = typeof import('../components/EditDialog')
type Group = typeof import('../components/GroupEditor')
type Welcome = typeof import('../components/Welcome')
type Game = typeof import('../components/GamePage')
type RewindStory = typeof import('../components/Rewind')
type GamebookParts = typeof import('../components/Gamebook')
type Panel = typeof import('../components/GamePanel')
type Controller = typeof import('../components/ControllerView')
type Side = typeof import('../components/SideScreen')

export const loadSettings = (): Promise<Settings> => import('../components/SettingsDialog')
export const loadAdd = (): Promise<Add> => import('../components/AddDialog')
export const loadEdit = (): Promise<Edit> => import('../components/EditDialog')
export const loadGroup = (): Promise<Group> => import('../components/GroupEditor')
export const loadWelcome = (): Promise<Welcome> => import('../components/Welcome')
export const loadGame = (): Promise<Game> => import('../components/GamePage')
export const loadRewind = (): Promise<RewindStory> => import('../components/Rewind')
/** The controller view (3.0): loads on its first open. */
export const loadController = (): Promise<Controller> => import('../components/ControllerView')
export const loadGamebook = (): Promise<GamebookParts> => import('../components/Gamebook')
/** The in-game panel's page (3.0): only its own window loads it (main.tsx). */
/** The side screen's page (3.0): only its own window loads it (main.tsx). */
export const loadSide = (): Promise<Side> => import('../components/SideScreen')
export const loadPanel = (): Promise<Panel> => import('../components/GamePanel')

export function preloadDialogs(): void {
  for (const load of [loadSettings, loadAdd, loadEdit, loadGroup, loadGame]) load().catch(() => {})
}
