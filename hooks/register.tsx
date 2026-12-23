import type { EngineInterface, Register, RenderElement } from 'claude-code'

import { linkPaths, pathOf } from './links'
import { imagePaths } from './paths'
import { toCells } from './pixels'
import type { Picture } from './pixels'
import { canShow, hide, isWindowed, lookForWindows, show } from './viewer'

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

/** The tree from `next` with the engine's own drawing replaced, and what other mods put around it kept. */
function replaceEngine(drawn: RenderElement, mine: RenderElement): RenderElement {
  let isReplaced = false
  const walk = (node: unknown): unknown => {
    if (isReplaced || node === null || typeof node !== 'object') return node
    if (Array.isArray(node)) return node.map(walk)
    const element = node as { type?: unknown; children?: unknown }
    if (element.type === 'engine') {
      isReplaced = true

      return mine
    }

    return Array.isArray(element.children) ? { ...element, children: element.children.map(walk) } : node
  }
  const out = walk(drawn) as RenderElement

  return isReplaced ? out : drawn
}

// Where Claude Code does not know the terminal (tmux, herdr) it writes a link's address beside it and
// takes no click on it, unless this variable is set. The value is this mod's own: the SessionStart
// hook in hooks.json unsets that one for the commands Claude runs, and a person's own setting stands.
const LINKS_ON = 'wsl-image-hover'

async function turnLinksOn($: EngineInterface) {
  if ((await lookForWindows($)) && (await $.env.get('FORCE_HYPERLINK')) === undefined) {
    await $.env.set('FORCE_HYPERLINK', LINKS_ON)
  }
}

async function hasLinks($: EngineInterface) {
  const value = await $.env.get('FORCE_HYPERLINK')

  return value !== undefined && value !== '0' && value !== 'false'
}

const CHIP = 'chip:'

function label(path: string) {
  const name = path.split('/').pop() ?? path

  return `▣ ${name.length > 36 ? `${name.slice(0, 20)}…${name.slice(-15)}` : name}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await turnLinksOn($).catch(() => undefined)

    return next(e)
  })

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
    const cwd = await $.session.cwd()
    const { Box, Button, Client, Markdown, Raster, Text } = $.ui.resolve(e)

    // The reply as the engine draws it, or with its folders and images as links.
    const drawReply = async () => {
      const drawn = await next(e)
      if (e.props.isSummary || !(await lookForWindows($)) || !(await hasLinks($))) return drawn
      const { text, hrefs } = await linkPaths(e.props.text, cwd, home, async path =>
        (await $.fs.stat(path).catch(() => undefined))?.kind)
      if (hrefs.length === 0) return drawn

      return replaceEngine(drawn, (
        <Box flexDirection="row">
          <Box minWidth={2} flexShrink={0}>{e.props.isFirstOfReply && <Text color="text">●</Text>}</Box>
          <Box flexDirection="column" flexGrow={1} flexShrink={1}>
            <Markdown
              key="reply"
              text={text}
              pressableLinks={hrefs.slice(0, 256)}
              onLinkPress={async ({ href }) => {
                const path = pathOf(href)
                if (path) await openInWindows($, path)
              }}
            />
          </Box>
        </Box>
      ))
    }

    const paths = imagePaths(e.props.text, cwd, home)
    if (paths.length === 0) return drawReply()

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
    if (images.length === 0) return drawReply()

    return (
      <Box flexDirection="column">
        {await drawReply()}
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
