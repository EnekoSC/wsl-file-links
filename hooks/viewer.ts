// The Windows window that shows a picture by the pointer (preview.ps1). One program serves the
// session, as starting one takes seconds; it reads what to show from a file of its own.
import type { EngineInterface } from 'claude-code'

const REPEAT_MS = 400
// One failure is taken for a hiccup (a busy machine, a file still being written) and tried again.
// The cells stand in for a while only after several in a row, or for a file Windows cannot read.
const MAX_MISSES = 3
const REST_MS = 60_000

let isAllowed: boolean | undefined
let orders: string | undefined // the file the running program reads, once ready
let isRunning = false
let misses = 0 // starts in a row that never got ready
let isResting = false
let count = 0
let sent = { path: '', at: 0 }
let wanted = '' // the path under the pointer, '' for none
let writing = Promise.resolve()
const windowsPaths = new Map<string, string>()
const failed = new Set<string>()

/** Whether this session shows windows: under WSL, on this machine's own screen. */
export async function canShow($: EngineInterface) {
  await lookForWindows($)
  if (isAllowed) void run($)
}

export async function lookForWindows($: EngineInterface) {
  if (isAllowed === undefined) {
    const [distro, ssh] = await Promise.all([$.env.get('WSL_DISTRO_NAME'), $.env.get('SSH_CONNECTION')])
    isAllowed = distro !== undefined && ssh === undefined
  }

  return isAllowed
}

/** Whether `path` shows in a window; else the terminal draws it in cells. */
export const isWindowed = (path: string) => isAllowed === true && !isResting && !failed.has(path)

/** Draws again now, and once more when `REST_MS` is over and `end` has run. */
function rest($: EngineInterface, end: () => void) {
  $.ui.invalidate('ui.render')
  void $.clock.sleep(REST_MS).then(() => {
    end()
    $.ui.invalidate('ui.render')
  }, end)
}

async function run($: EngineInterface) {
  if (isRunning || isResting) return
  isRunning = true
  let said = ''
  let wasReady = false
  try {
    const script = await $.process.run(['wslpath', '-w', `${$.plugin.root}/hooks/preview.ps1`])
    const program = $.process.spawn({
      argv: [
        'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', script.stdout.trim(), '-Token', crypto.randomUUID().slice(0, 8),
      ],
    })
    for await (const { text } of program) {
      said += text
      const lines = said.split(/\r?\n/)
      said = lines.pop()!.slice(-4000)
      for (const line of lines) {
        if (line.startsWith('ready ')) {
          const { stdout } = await $.process.run(['wslpath', '-u', line.slice(6)])
          orders = stdout.trim()
          wasReady = true
          misses = 0
          if (wanted) send($, wanted)
        } else if (line.startsWith('failed ')) {
          // This one goes to the cells, which read more formats.
          const { path } = sent
          $.ui.log(`wsl-image-hover: ${line}`, { to: 'debug' })
          if (path && !failed.has(path)) {
            failed.add(path)
            rest($, () => failed.delete(path))
          }
        } else if (line !== '.' && line !== '') $.ui.log(`wsl-image-hover: ${line}`, { to: 'debug' })
      }
    }
  } catch (error) {
    $.ui.log(`wsl-image-hover: ${String(error)}`, { to: 'debug' })
  }
  orders = undefined
  isRunning = false
  sent = { path: '', at: 0 }
  if (wasReady) return
  misses++
  if (misses < MAX_MISSES) return run($)
  isResting = true
  rest($, () => {
    isResting = false
    misses = 0
  })
}

function send($: EngineInterface, path: string) {
  sent = { path, at: Date.now() }
  const number = ++count
  writing = writing.then(async () => {
    if (!orders || number !== count) return
    let target = windowsPaths.get(path) ?? ''
    if (path && !target) {
      target = (await $.process.run(['wslpath', '-w', path])).stdout.trim()
      windowsPaths.set(path, target)
    }
    if (number === count && orders) await $.fs.write(orders, `${number}\n${target}\n`)
  }).catch(() => undefined)
}

export function show($: EngineInterface, path: string) {
  wanted = path
  // It ends by itself after a long rest.
  if (!isRunning) void run($)
  if (sent.path !== path || Date.now() - sent.at > REPEAT_MS) send($, path)
}

/** Hides the window of `path`, unless the pointer is on another by now. */
export function hide($: EngineInterface, path: string) {
  if (wanted !== path) return
  wanted = ''
  send($, '')
}
