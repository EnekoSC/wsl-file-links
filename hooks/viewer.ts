// The Windows window that shows a picture by the pointer (preview.ps1). One program serves the
// session, as starting one takes seconds; it reads what to show from a file of its own.
import type { EngineInterface } from 'claude-code'

const REPEAT_MS = 400

let isAllowed: boolean | undefined
let orders: string | undefined // the file the running program reads, once ready
let isRunning = false
let count = 0
let sent = { path: '', at: 0 }
let wanted = '' // the path under the pointer, '' for none
let writing = Promise.resolve()
const windowsPaths = new Map<string, string>()
const failed = new Set<string>()

/** Whether this session shows windows: under WSL, on this machine's own screen. */
export async function canShow($: EngineInterface) {
  if (isAllowed === undefined) {
    const [distro, ssh] = await Promise.all([$.env.get('WSL_DISTRO_NAME'), $.env.get('SSH_CONNECTION')])
    isAllowed = distro !== undefined && ssh === undefined
  }
  if (isAllowed) void run($)
}

/** Whether `path` shows in a window; else the terminal draws it in cells. */
export const isWindowed = (path: string) => isAllowed === true && !failed.has(path)

async function run($: EngineInterface) {
  if (isRunning) return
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
          if (wanted) send($, wanted)
        } else if (line.startsWith('failed ')) {
          // This one goes to the cells, which read more formats.
          failed.add(sent.path)
          $.ui.log(`wsl-image-hover: ${line}`, { to: 'debug' })
          $.ui.invalidate('ui.render')
        } else if (line !== '.' && line !== '') $.ui.log(`wsl-image-hover: ${line}`, { to: 'debug' })
      }
    }
  } catch (error) {
    $.ui.log(`wsl-image-hover: ${String(error)}`, { to: 'debug' })
  }
  orders = undefined
  isRunning = false
  sent = { path: '', at: 0 }
  if (!wasReady) {
    isAllowed = false
    $.ui.invalidate('ui.render')
  }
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
