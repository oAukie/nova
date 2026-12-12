// One line of `nvidia-smi --query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total
// --format=csv,noheader,nounits` → the System widget's GPU reading (3.1: pure, so it has unit checks).
import type { SystemStats } from './types'

export const NVIDIA_QUERY = '--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total'

export function parseNvidiaLine(line: string): SystemStats['gpu'] | undefined {
  const parts = line.split(',').map((s) => s.trim())
  if (parts.length < 5 || !parts[0]) return undefined
  const [name, load, temp, used, total] = parts
  // "[N/A]" or "[Not Supported]" (some laptops) → no number.
  const num = (s: string): number | undefined => (s !== '' && Number.isFinite(Number(s)) ? Number(s) : undefined)
  const mib = (s: string): number | undefined => {
    const n = num(s)
    return n === undefined ? undefined : n * 2 ** 20
  }
  return { name, load: num(load), temp: num(temp), memUsed: mib(used), memTotal: mib(total) }
}
