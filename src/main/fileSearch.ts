// File search (3.0): file and folder names under your user folder, from Windows' own search index (read-only, via
// resources/files-helper.ps1). The helper starts on the first search and stops 2 minutes after the last one. If
// Windows Search is off, the Files group simply doesn't appear (checked again after 10 minutes).
// The page gets ids only (files.ts keeps id → path), so Open / Show in folder / drag out work like recent files.
import { app, ipcMain } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { homedir } from 'os'
import type { FileEntry } from '@shared/types'
import { parseHelperLine, rankHits, whereOf, type FileHit } from '@shared/fileHits'
import { withDefaults } from '@shared/settings'
import { getConfig } from './store'
import { fileEntry } from './files'
import { isNovaSender } from './windows'
import { log } from './log'
import { DEMO } from './demo'
import helperScript from '../../resources/files-helper.ps1?asset&asarUnpack'

const SHOWN = 8
const IDLE_MS = 2 * 60_000
const ANSWER_MS = 4000
const RETRY_MS = 10 * 60_000
const CACHE_MS = 15_000
/** 3.1: the helper must say it's ready within this (a stuck Windows Search connection would block every search). */
const READY_MS = 10_000

let proc: ChildProcessWithoutNullStreams | null = null
let ready: Promise<boolean> | null = null
let out = ''
let nextId = 1
const waiting = new Map<number, (hits: FileHit[] | null) => void>()
let idleTimer: ReturnType<typeof setTimeout> | undefined
let unavailableUntil = 0
const cache = new Map<string, { at: number; list: FileEntry[] }>()

function stop(): void {
  clearTimeout(idleTimer)
  proc?.stdin.end()
  proc = null
  ready = null
}

function start(): Promise<boolean> {
  if (ready) return ready
  ready = new Promise<boolean>((resolve) => {
    const home = homedir()
    const p = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperScript, '-Root', home],
      { windowsHide: true }
    )
    proc = p
    out = ''
    const t0 = Date.now()
    const readyTimer = setTimeout(() => {
      log('file search: the helper did not answer, trying again later')
      unavailableUntil = Date.now() + RETRY_MS
      p.kill()
      resolve(false)
    }, READY_MS)
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (chunk: string) => {
      out += chunk
      let i: number
      while ((i = out.indexOf('\n')) >= 0) {
        const msg = parseHelperLine(out.slice(0, i))
        out = out.slice(i + 1)
        if (!msg) continue
        if (msg.kind === 'ready') {
          clearTimeout(readyTimer)
          if (msg.ok) log(`file search: ready in ${Date.now() - t0} ms`)
          else {
            log('file search: Windows Search is unavailable:', msg.error ?? '')
            unavailableUntil = Date.now() + RETRY_MS
          }
          resolve(msg.ok)
          continue
        }
        const answer = waiting.get(msg.id)
        if (!answer) continue
        waiting.delete(msg.id)
        if (msg.error) log('file search: query failed:', msg.error.slice(0, 200))
        answer(msg.hits)
      }
    })
    p.stderr.on('data', () => {}) // PowerShell's own noise; the helper reports errors on stdout
    p.on('error', (err) => {
      clearTimeout(readyTimer)
      if (proc === p) {
        proc = null
        ready = null
      }
      log('file search: could not start the helper', String(err))
      unavailableUntil = Date.now() + RETRY_MS
      resolve(false)
    })
    p.on('exit', () => {
      clearTimeout(readyTimer)
      if (proc === p) {
        proc = null
        ready = null
      }
      for (const answer of waiting.values()) answer(null)
      waiting.clear()
      resolve(false)
    })
  })
  return ready
}

export async function searchFiles(raw: string): Promise<FileEntry[] | null> {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, 100)
  if (DEMO || text.length < 2 || !withDefaults(getConfig().settings).fileSearch) return null
  if (Date.now() < unavailableUntil) return null
  const key = text.toLowerCase()
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.list

  clearTimeout(idleTimer)
  idleTimer = setTimeout(stop, IDLE_MS)
  if (!(await start()) || !proc) return null
  const id = nextId++
  // null = no answer (timed out, helper gone): shown as no files, but never cached (3.1).
  const hits = await new Promise<FileHit[] | null>((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      resolve(null)
    }, ANSWER_MS)
    waiting.set(id, (h) => {
      clearTimeout(timer)
      resolve(h)
    })
    proc?.stdin.write(`q ${id} ${text}\n`)
  })
  if (!hits) return []
  const home = homedir()
  const list = await Promise.all(
    rankHits(hits, text)
      .slice(0, SHOWN)
      .map((h) => fileEntry(h.p, h.d, h.m, whereOf(h.p, home)))
  )
  cache.set(key, { at: Date.now(), list })
  if (cache.size > 40) cache.delete(cache.keys().next().value as string)
  return list
}

export function initFileSearch(): void {
  ipcMain.handle('files:search', (e, text: unknown) =>
    isNovaSender(e.sender) && typeof text === 'string' && text.length <= 200 && !/[\r\n]/.test(text)
      ? searchFiles(text)
      : null
  )
  app.on('will-quit', stop)
}

/** Turning the setting off stops the helper at once. */
export function applyFileSearchSetting(): void {
  if (!withDefaults(getConfig().settings).fileSearch) {
    stop()
    cache.clear()
  }
}
