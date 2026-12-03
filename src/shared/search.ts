// Web fallback for the search box: a site-looking query opens that site, anything else goes to the chosen
// search engine. Shared so the label the UI shows and the URL the main process opens always agree.
import type { Settings } from './types'

export type SearchEngine = NonNullable<Settings['searchEngine']>

export const SEARCH_ENGINES: Record<SearchEngine, { name: string; url: string }> = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' }
}

// Only common endings count as a site, so "notes.txt" or "v1.2" still search instead.
const TLDS =
  'com|net|org|io|dev|app|gg|tv|co|me|ai|edu|gov|uk|us|ca|de|fr|jp|xyz|info|so|ly|fm|to|be|nl|au|in|br|es|it|' +
  'pl|se|no|ch|at|news|tech|site|online|store|blog|link|live|games|art|design|page|sh|cc|ws|gl|nz|ie|kr|mx'
const SITE = new RegExp(`^(https?://)?(localhost(:\\d+)?|([a-z0-9-]+\\.)+(${TLDS}))(:\\d+)?([/?#]\\S*)?$`, 'i')

export interface WebTarget {
  url: string
  /** e.g. 'Search Google for “cats”' or 'Open github.com'. */
  label: string
  /** Short version for the hint inside the search box. */
  short: string
  isSite: boolean
}

export function webTarget(query: string, engine: SearchEngine): WebTarget | null {
  const q = query.trim().slice(0, 500)
  if (!q) return null
  if (!/\s/.test(q) && SITE.test(q)) {
    const url = /^https?:\/\//i.test(q) ? q : `https://${q}`
    const shown = q.replace(/^https?:\/\//i, '').replace(/\/$/, '')
    return { url, label: `Open ${shown}`, short: `Open ${shown}`, isSite: true }
  }
  const e = SEARCH_ENGINES[engine] ?? SEARCH_ENGINES.google
  return {
    url: e.url + encodeURIComponent(q),
    label: `Search ${e.name} for “${q}”`,
    short: `Search ${e.name}`,
    isSite: false
  }
}
