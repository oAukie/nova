// Dev helper: drive the running Nova window over the Chrome DevTools Protocol.
// Start the app with the debug port first:   $env:NOVA_CDP_PORT='9333'; npm run dev
//
//   node scripts/cdp.mjs eval "<js expression>"      evaluate in the page (awaits promises), print JSON
//   node scripts/cdp.mjs click "<css selector>" [n]  real mouse click on the n-th match (default 0)
//   node scripts/cdp.mjs rclick "<css selector>" [n] right-click
//   node scripts/cdp.mjs hover "<css selector>" [n]  move the mouse over it (folder peek, tooltips)
//   node scripts/cdp.mjs drag "<from sel>" "<to sel>" [fromN] [toN] [holdMs]   pointer drag (for dnd-kit);
//                                                    holdMs = rest on the target before letting go (default 150)
//   node scripts/cdp.mjs type "<text>"               insert text into the focused element
//   node scripts/cdp.mjs key <Enter|Escape|ArrowDown|...>   (also combos: Ctrl+E, Ctrl+Alt+G, Ctrl+Comma, F5)
//   node scripts/cdp.mjs shot <file.png>             screenshot of the page content
// NOVA_CDP_TARGET=dock drives the mini dock's page instead of the hub; NOVA_CDP_TARGET=quick the Quick bar's;
// NOVA_CDP_TARGET=panel the in-game panel's; NOVA_CDP_TARGET=side the side screen's.
const port = process.env.NOVA_CDP_PORT || '9333'
const [cmd, ...args] = process.argv.slice(2)

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const wantView = ['dock', 'quick', 'panel', 'side'].includes(process.env.NOVA_CDP_TARGET ?? '') ? process.env.NOVA_CDP_TARGET : null
const page = targets.find(
  (t) => t.type === 'page' && !t.url.startsWith('devtools://') && (wantView ? t.url.includes(`view=${wantView}`) : !/view=(dock|quick|panel|side)/.test(t.url))
)
if (!page) throw new Error('No Nova page found on the debug port')

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => {
  ws.onopen = res
  ws.onerror = rej
})
let nextId = 1
const pending = new Map()
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg)
    pending.delete(msg.id)
  }
}
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = nextId++
    pending.set(id, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)))
    ws.send(JSON.stringify({ id, method, params }))
  })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}

async function center(selector, n = 0) {
  const box = await evaluate(`(() => {
    const el = document.querySelectorAll(${JSON.stringify(selector)})[${n}];
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`)
  if (!box) throw new Error(`No element for ${selector} [${n}]`)
  return box
}

async function mouse(type, x, y, button = 'left', buttons = 1) {
  await send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: 1, pointerType: 'mouse' })
}

try {
  if (cmd === 'eval') {
    // "@path" reads the expression from a file (avoids shell quoting problems, e.g. in PowerShell 5.1).
    const expr = args[0].startsWith('@') ? (await import('node:fs')).readFileSync(args[0].slice(1), 'utf8') : args[0]
    console.log(JSON.stringify(await evaluate(expr), null, 2))
  } else if (cmd === 'click' || cmd === 'rclick') {
    const { x, y } = await center(args[0], Number(args[1] ?? 0))
    const button = cmd === 'rclick' ? 'right' : 'left'
    const buttons = button === 'right' ? 2 : 1
    await mouse('mouseMoved', x, y, 'none', 0)
    await mouse('mousePressed', x, y, button, buttons)
    await mouse('mouseReleased', x, y, button, 0)
    console.log(`${cmd} ${args[0]} at ${Math.round(x)},${Math.round(y)}`)
  } else if (cmd === 'hover') {
    const { x, y } = await center(args[0], Number(args[1] ?? 0))
    await mouse('mouseMoved', x, y, 'none', 0)
    console.log(`hover ${args[0]} at ${Math.round(x)},${Math.round(y)}`)
  } else if (cmd === 'drag') {
    const from = await center(args[0], Number(args[2] ?? 0))
    const to = await center(args[1], Number(args[3] ?? 0))
    await mouse('mouseMoved', from.x, from.y, 'none', 0)
    await mouse('mousePressed', from.x, from.y)
    const steps = 18
    for (let i = 1; i <= steps; i++) {
      await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps, 'left', 1)
      await sleep(25)
    }
    await sleep(Number(args[4] ?? 150))
    await mouse('mouseReleased', to.x, to.y, 'left', 0)
    console.log(`dragged ${args[0]} -> ${args[1]}`)
  } else if (cmd === 'type') {
    await send('Input.insertText', { text: args[0] })
    console.log(`typed ${JSON.stringify(args[0])}`)
  } else if (cmd === 'key' && /^((Ctrl|Alt|Shift)\+)+[^+]+$/.test(args[0])) {
    // A combo: modifiers + one key (letter, digit, F-key, Comma, Escape…).
    const parts = args[0].split('+')
    const name = parts.pop()
    const bits = { Alt: 1, Ctrl: 2, Shift: 8 }
    const modifiers = parts.reduce((m, p) => m | bits[p], 0)
    const named = { Comma: [',', 'Comma', 188], Escape: ['Escape', 'Escape', 27], Backspace: ['Backspace', 'Backspace', 8], Enter: ['Enter', 'Enter', 13], PageUp: ['PageUp', 'PageUp', 33], PageDown: ['PageDown', 'PageDown', 34] }
    const [key, code, vk] =
      named[name] ??
      (/^F\d{1,2}$/.test(name)
        ? [name, name, 111 + Number(name.slice(1))]
        : /^\d$/.test(name)
          ? [name, `Digit${name}`, name.charCodeAt(0)]
          : [name.toLowerCase(), `Key${name.toUpperCase()}`, name.toUpperCase().charCodeAt(0)])
    const base = { key, code, windowsVirtualKeyCode: vk, modifiers }
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    console.log(`key ${args[0]}`)
  } else if (cmd === 'key') {
    // A single character is a real key press (fires keydown + input), like a person typing.
    for (const key of args[0].length === 1 ? [...args[0]] : [args[0]]) {
      const codes = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Tab: 9, Backspace: 8 }
      const vk = codes[key] ?? key.toUpperCase().charCodeAt(0)
      const base = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: vk }
      if (key.length === 1) await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, text: key })
      // Enter as a full keyDown (with its char event), so a focused button is pressed like a real Enter.
      else await send('Input.dispatchKeyEvent', { type: key === 'Enter' ? 'keyDown' : 'rawKeyDown', ...base, ...(key === 'Enter' ? { text: '\r' } : {}) })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    }
    console.log(`key ${args[0]}`)
  } else if (cmd === 'shot') {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    const { writeFileSync } = await import('node:fs')
    writeFileSync(args[0], Buffer.from(data, 'base64'))
    console.log(`saved ${args[0]}`)
  } else {
    console.log("Commands: eval, click, rclick, hover, drag, type, key, shot")
  }
} finally {
  ws.close()
}
