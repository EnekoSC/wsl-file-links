import type { EngineInterface, Register } from 'claude-code'

import { imagePaths } from './paths'
import { toCells } from './pixels'
import type { Picture } from './pixels'
import { canShow, hide, isWindowed, show } from './viewer'

const MAX_IMAGES = 8
const MAX_BYTES = 50 * 1024 * 1024
const MAX_COLUMNS = 150
const MAX_ROWS = 45

// The path is "$1", never part of the script. Only local files are followed,
// whatever the file's content claims to be.
const DECODE =
  'set -o pipefail; ffmpeg -v error -nostdin -protocol_whitelist file,pipe -i "file:$1" ' +
  // Two pixels a cell each way, a cell being twice as tall as it is wide.
  `-frames:v 1 -vf "format=rgba,scale=w='2*max(1,trunc(min($2,$3*2*iw/ih)))':` +
  `h='2*max(1,trunc(min($3,$2*ih/iw/2)))':flags=lanczos,unsharp=3:3:0.4,format=rgba" ` +
  '-c:v pam -f image2pipe - | base64 -w0'

const decoded = new Map<string, Promise<Picture | undefined>>()

async function decode($: EngineInterface, path: string, columns: number, rows: number) {
  const ran = await $.process.run(
    ['bash', '-c', DECODE, 'wsl-image-hover', path, String(columns), String(rows)],
    { timeoutMs: 20_000 },
  )
  if (ran.exitCode !== 0) throw new Error(ran.stderr)

  return toCells(Uint8Array.fromBase64(ran.stdout.trim()))
}

async function load($: EngineInterface, path: string, columns: number, rows: number) {
  const stat = await $.fs.stat(path).catch(() => undefined)
  if (stat?.kind !== 'file' || stat.size > MAX_BYTES) return undefined
  // A window shows the file itself: no cells to draw.
  if (isWindowed(path)) return { path, picture: undefined }
  const key = `${path}\n${stat.mtimeMs}\n${stat.size}\n${columns}x${rows}`
  let picture = decoded.get(key)
  if (!picture) {
    picture = decode($, path, columns, rows).catch(() => {
      // Not kept: the next drawing tries again.
      decoded.delete(key)

      return undefined
    })
    decoded.set(key, picture)
    if (decoded.size > 60) decoded.delete(decoded.keys().next().value!)
  }

  return { path, picture: await picture }
}

async function openInWindows($: EngineInterface, path: string) {
  try {
    const { exitCode, stdout } = await $.process.run(['wslpath', '-w', path])
    if (exitCode !== 0) throw new Error('wslpath')
    // explorer.exe exits 1 even when it opens the file.
    await $.process.run(['explorer.exe', stdout.trim()])
  } catch {
    $.ui.toast(`Could not open ${path}`)
  }
}

const CHIP = 'chip:'

function label(path: string) {
  const name = path.split('/').pop() ?? path

  return `▣ ${name.length > 36 ? `${name.slice(0, 20)}…${name.slice(-15)}` : name}`
}

export const register: Register = on => {
  on('ui.message', async ($, e, next) => {
    if (!e.element.startsWith(CHIP)) return next(e)
    const path = e.element.slice(CHIP.length)
    const { pointer } = e.data as { pointer?: string }
    if (pointer === 'over') show($, path)
    else hide($, path)
    if (pointer === 'click') void openInWindows($, path)

    return next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    const home = (await $.env.get('HOME')) ?? ''
    const paths = imagePaths(e.props.text, await $.session.cwd(), home)
    if (paths.length === 0) return next(e)

    await canShow($)
    const wanted = paths.slice(0, MAX_IMAGES)
    // Every line is as wide as the longest, and the cards open to their right:
    // the terminal moves a card that does not fit upward, over what is there.
    const lineWidth = Math.max(...wanted.map(p => label(p).length)) + 1
    const room = (e.viewport?.columns ?? 80) - lineWidth - 8
    const columns = Math.max(8, Math.min(MAX_COLUMNS, room))
    // Room for the prompt under the card and its border.
    const rows = Math.max(8, Math.min(MAX_ROWS, (e.viewport?.rows ?? 34) - 14))
    const loaded = await Promise.all(wanted.map(p => load($, p, columns, rows)))
    const images = loaded.filter(one => one !== undefined)
    if (images.length === 0) return next(e)

    const { Box, Button, Client, Raster, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {await next(e)}
        {images.map(({ path, picture }) => isWindowed(path) ? (
          <Box marginLeft={2} width={lineWidth}>
            <Client key={`${CHIP}${path}`} module="./chip.tsx" props={{ label: label(path) }} />
          </Box>
        ) : (
          <Box key={`image:${path}`} marginLeft={2} width={picture ? lineWidth : undefined}>
            <Button key={`open:${path}`} plain dimColor onPress={() => openInWindows($, path)}>
              {label(path)}
            </Button>
            {!picture && <Text dimColor wrap="truncate-end"> (no preview)</Text>}
            {picture && (
              <Box
                position="absolute"
                bottom={0}
                left={lineWidth}
                display="none"
                hover={{ display: 'flex' }}
                borderStyle="round"
                flexDirection="column"
              >
                <Raster key={`raster:${path}`} {...picture} />
                <Button key={`card:${path}`} onPress={() => openInWindows($, path)}>
                  Open in Windows
                </Button>
              </Box>
            )}
          </Box>
        ))}
      </Box>
    )
  })
}
