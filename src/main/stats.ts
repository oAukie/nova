// Live numbers for the System widget, kept cheap enough for an always-on app:
// - CPU load and memory come from Node's own counters (no processes spawned).
// - GPU load/temp/VRAM come from nvidia-smi when an NVIDIA card is present. 3.1: ONE nvidia-smi keeps reporting
//   every 2 s (-lms) while sampling runs, instead of a new process per reading; it's stopped when sampling stops.
// - Disk space uses fs.statfs (no processes); the drive list is read once.
// Sampling only runs while someone is looking: a page has subscribed, its window is shown
// and not minimized, and the page itself is visible (any Nova window: the hub or the side screen).
import { app } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { createInterface } from 'readline'
import { existsSync, promises as fs } from 'fs'
import os from 'os'
import { join } from 'path'
import si from 'systeminformation'
import type { SystemStats } from '@shared/types'
import { NVIDIA_QUERY, parseNvidiaLine } from '@shared/nvidia'
import { broadcast, liveFeed } from './windows'
import { log } from './log'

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
  const load =
    prev && total > prev.total ? 100 * (1 - (idle - prev.idle) / (total - prev.total)) : 0
  const mhz = cpus.reduce((s, c) => s + c.speed, 0) / Math.max(cpus.length, 1)
  return {
    load: Math.max(0, Math.min(100, load)),
    model: (cpus[0]?.model ?? 'CPU').replace(/\s+/g, ' ').trim(),
    ghz: Math.round(mhz / 100) / 10,
    threads: cpus.length
  }
}

let smi: ChildProcess | null = null
let smiGpu: { gpu: SystemStats['gpu']; at: number } | null = null
/** nvidia-smi exits we didn't ask for (no driver, a crash); after 5 Nova stops trying until it restarts. */
let smiFailures = 0

function startSmi(): void {
  if (smi || smiFailures >= 5 || !existsSync(NVIDIA_SMI)) return
  const p = spawn(NVIDIA_SMI, ['-i', '0', NVIDIA_QUERY, '--format=csv,noheader,nounits', '-lms', String(INTERVAL_MS)], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore']
  })
  smi = p
  createInterface({ input: p.stdout }).on('line', (line) => {
    const gpu = parseNvidiaLine(line)
    if (gpu) smiGpu = { gpu, at: Date.now() }
  })
  p.on('error', () => {})
  p.on('exit', (code) => {
    if (smi !== p) return // stopped on purpose
    smi = null
    smiFailures++
    log('stats: nvidia-smi ended on its own', code, `(${smiFailures} of 5)`)
  })
}

function stopSmi(): void {
  const p = smi
  smi = null
  smiGpu = null
  p?.kill()
}

/** The newest reading, if it's recent. Right after nvidia-smi starts, waits up to 1.5 s for its first line. */
async function nvidiaSample(): Promise<SystemStats['gpu'] | undefined> {
  if (!smi) startSmi() // it ended on its own: try again (at most 5 times)
  for (let waited = 0; smi && !smiGpu && waited < 1500; waited += 50)
    await new Promise((r) => setTimeout(r, 50))
  return smiGpu && Date.now() - smiGpu.at < INTERVAL_MS * 3 ? smiGpu.gpu : undefined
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
  const [gpuLive, disks, info] = await Promise.all([nvidiaSample(), diskSample(), getStaticInfo()])
  const total = os.totalmem()
  return {
    cpu,
    memory: { total, used: total - os.freemem() },
    gpu: gpuLive ?? (info.gpuName ? { name: info.gpuName } : undefined),
    disks,
    at: Date.now()
  }
}

/**
 * One poller for every window that shows the System widget (the hub, the side screen): it runs only while some window
 * that subscribed is on screen with its page visible (windows.ts liveFeed), and each reading goes to every window.
 */
let started = false
export function initStats(): void {
  if (started) return
  started = true
  app.on('will-quit', stopSmi)
  let timer: ReturnType<typeof setInterval> | null = null
  let busy = false
  let last: SystemStats | null = null

  const tick = async (): Promise<void> => {
    if (busy) return
    busy = true
    try {
      last = await sample()
      broadcast('stats:update', last)
    } catch (err) {
      console.error('Stats sample failed:', err)
    } finally {
      busy = false
    }
  }

  const update = (): void => {
    const run = wanted()
    if (run && !timer) {
      prevCpu = null // the first sample after a pause would average over the whole pause
      cpuSample()
      startSmi()
      timer = setInterval(tick, INTERVAL_MS)
      setTimeout(tick, 400) // quick first reading
    } else if (!run && timer) {
      clearInterval(timer)
      timer = null
      stopSmi()
    }
  }
  // A page that subscribes gets the last reading at once.
  const wanted = liveFeed('stats', update, (sender) => {
    if (last && !sender.isDestroyed()) sender.send('stats:update', last)
  })
}
