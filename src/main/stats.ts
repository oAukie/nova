// Live numbers for the System widget, kept cheap enough for an always-on app:
// - CPU load and memory come from Node's own counters (no processes spawned).
// - GPU load/temp/VRAM come from nvidia-smi (~60ms) when an NVIDIA card is present.
// - Disk space uses fs.statfs (no processes); the drive list is read once.
// Sampling only runs while someone is looking: a renderer has subscribed, the window is
// shown and not minimized, and the page itself is visible.
import { BrowserWindow, ipcMain } from 'electron'
import { execFile } from 'child_process'
import { existsSync, promises as fs } from 'fs'
import os from 'os'
import { join } from 'path'
import si from 'systeminformation'
import type { SystemStats } from '@shared/types'

const INTERVAL_MS = 2000
const DISK_EVERY_MS = 30_000
const NVIDIA_SMI = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'nvidia-smi.exe')

let prevCpu: { idle: number; total: number } | null = null
function cpuSample(): SystemStats['cpu'] {
  const cpus = os.cpus()
  let idle = 0
  let total = 0
  for (const c of cpus) {
    const t = c.times
    idle += t.idle
    total += t.user + t.nice + t.sys + t.idle + t.irq
  }
  const prev = prevCpu
  prevCpu = { idle, total }
  const load = prev && total > prev.total ? 100 * (1 - (idle - prev.idle) / (total - prev.total)) : 0
  const mhz = cpus.reduce((s, c) => s + c.speed, 0) / Math.max(cpus.length, 1)
  return {
    load: Math.max(0, Math.min(100, load)),
    model: (cpus[0]?.model ?? 'CPU').replace(/\s+/g, ' ').trim(),
    ghz: Math.round(mhz / 100) / 10,
    threads: cpus.length
  }
}

function nvidiaSample(): Promise<SystemStats['gpu'] | undefined> {
  return new Promise((resolve) => {
    execFile(
      NVIDIA_SMI,
      ['--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 1500 },
      (err, stdout) => {
        if (err) return resolve(undefined)
        const [name, load, temp, used, total] = stdout.split('\n')[0].split(',').map((s) => s.trim())
        const num = (s: string): number | undefined => (Number.isFinite(Number(s)) && s !== '' ? Number(s) : undefined)
        const mib = (s: string): number | undefined => {
          const n = num(s)
          return n === undefined ? undefined : n * 2 ** 20
        }
        resolve({ name, load: num(load), temp: num(temp), memUsed: mib(used), memTotal: mib(total) })
      }
    )
  })
}

/** Static info read once (these calls start PowerShell, so never on the hot path). */
let staticInfo: Promise<{ mounts: string[]; gpuName?: string }> | null = null
function getStaticInfo(): Promise<{ mounts: string[]; gpuName?: string }> {
  staticInfo ??= Promise.all([
    si.fsSize().catch(() => []),
    existsSync(NVIDIA_SMI) ? Promise.resolve(undefined) : si.graphics().catch(() => undefined)
  ]).then(([disks, graphics]) => ({
    mounts: disks
      .filter((d) => /^[A-Z]:$/i.test(d.mount) && d.size > 0)
      .map((d) => d.mount.toUpperCase())
      .sort(),
    gpuName: graphics?.controllers.find((c) => c.model)?.model
  }))
  return staticInfo
}

let lastDisks: SystemStats['disks'] = []
let lastDiskAt = 0
async function diskSample(): Promise<SystemStats['disks']> {
  if (Date.now() - lastDiskAt < DISK_EVERY_MS && lastDisks.length) return lastDisks
  const { mounts } = await getStaticInfo()
  const disks = await Promise.all(
    mounts.map(async (mount) => {
      try {
        const s = await fs.statfs(`${mount}\\`)
        const total = s.blocks * s.bsize
        return { mount, total, used: total - s.bavail * s.bsize }
      } catch {
        return null // drive removed
      }
    })
  )
  lastDisks = disks.filter((d): d is NonNullable<typeof d> => !!d && d.total > 0)
  lastDiskAt = Date.now()
  return lastDisks
}

async function sample(): Promise<SystemStats> {
  const cpu = cpuSample()
  const [gpuLive, disks, info] = await Promise.all([
    existsSync(NVIDIA_SMI) ? nvidiaSample() : Promise.resolve(undefined),
    diskSample(),
    getStaticInfo()
  ])
  const total = os.totalmem()
  return {
    cpu,
    memory: { total, used: total - os.freemem() },
    gpu: gpuLive ?? (info.gpuName ? { name: info.gpuName } : undefined),
    disks,
    at: Date.now()
  }
}

/** Wires the poller to a window. Sampling runs only while it's actually visible to the user. */
export function setupStats(win: BrowserWindow): void {
  let subscribers = 0 // each onStats() call in the renderer counts once
  let pageVisible = true
  let timer: ReturnType<typeof setInterval> | null = null
  let busy = false
  let last: SystemStats | null = null

  const tick = async (): Promise<void> => {
    if (busy) return
    busy = true
    try {
      last = await sample()
      if (!win.isDestroyed()) win.webContents.send('stats:update', last)
    } catch (err) {
      console.error('Stats sample failed:', err)
    } finally {
      busy = false
    }
  }

  const update = (): void => {
    const run = subscribers > 0 && pageVisible && !win.isDestroyed() && win.isVisible() && !win.isMinimized()
    if (run && !timer) {
      prevCpu = null // the first sample after a pause would average over the whole pause
      cpuSample()
      timer = setInterval(tick, INTERVAL_MS)
      setTimeout(tick, 400) // quick first reading
    } else if (!run && timer) {
      clearInterval(timer)
      timer = null
    }
  }

  ipcMain.on('stats:subscribe', (e, on: boolean) => {
    if (e.sender !== win.webContents) return
    subscribers = Math.max(0, subscribers + (on ? 1 : -1))
    if (on && last) win.webContents.send('stats:update', last)
    update()
  })
  // A reload drops every renderer subscription without unsubscribing; start counting again.
  win.webContents.on('did-start-loading', () => {
    subscribers = 0
    pageVisible = true
    update()
  })
  ipcMain.on('stats:active', (e, visible: boolean) => {
    if (e.sender !== win.webContents) return
    pageVisible = !!visible
    update()
  })
  win.on('minimize', update)
  win.on('restore', update)
  win.on('show', update)
  win.on('hide', update)
  win.on('closed', () => {
    if (timer) clearInterval(timer)
    timer = null
  })
}
