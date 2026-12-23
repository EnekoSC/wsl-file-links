import { absolute } from './paths'

const MAX_STATS = 80
const IMAGE = /\.(?:png|jpe?g|webp|gif|bmp)$/i

// Left to right, whichever starts first: a code span, a link or picture, an address in angle
// brackets, a bare word with a slash in it. The first three are never searched for a bare path.
const PIECE = /(?<ticks>`+)(?<code>.*?[^`])\k<ticks>(?!`)|!?\[(?<label>(?:[^[\]]|\[[^[\]]*\])*)\]\(\s*(?:<(?<angled>[^>]*)>|(?<target>[^)\s]*))(?:\s+"[^"]*")?\s*\)|<[^>\s]+>|(?<![\w/\\.~:-])(?<bare>(?:~|\.{1,2}|[A-Za-z]:)?[^\s`"'<>()[\]{}|*]*[/\\][^\s`"'<>()[\]{}|*]*)/g

const FENCE = /^ {0,3}(?:> ?)*(?: *(?:[-*+]|\d+[.)]) +)?\s*(`{3,}|~{3,})/
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s/

/** The address of a file as a markdown link takes it. */
export const hrefOf = (path: string) => `file://${encodeURI(path).replace(/[()#?]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`

/** The path of an address `hrefOf` made; undefined for any other. */
export function pathOf(href: string) {
  if (!/^file:\/\//i.test(href)) return undefined
  try {
    return decodeURIComponent(href.replace(/^file:\/\/(?:localhost)?/i, ''))
  } catch {
    return undefined
  }
}

type Kind = 'file' | 'dir' | 'other' | undefined

/**
 * `text` with the folders and images it names made links to them, and the addresses of those
 * links; only what `kindOf` finds there. Code blocks are left as they are.
 */
export async function linkPaths(text: string, cwd: string, home: string, kindOf: (path: string) => Promise<Kind>) {
  const kinds = new Map<string, Promise<Kind>>()
  const find = async (raw: string, isLink = false) => {
    const path = absolute(raw, cwd, home, isLink)
    if (path === undefined || path === '/') return undefined
    if (!kinds.has(path)) {
      if (kinds.size >= MAX_STATS) return undefined
      kinds.set(path, kindOf(path))
    }
    const kind = await kinds.get(path)

    return kind === 'dir' || (kind === 'file' && IMAGE.test(path)) ? path : undefined
  }
  const hrefs = new Set<string>()
  const link = (label: string, path: string) => {
    const href = hrefOf(path)
    hrefs.add(href)

    return `[${label}](${href})`
  }

  const linkLine = async (line: string) => {
    let out = ''
    let from = 0
    for (const match of line.matchAll(PIECE)) {
      const { code, label, angled, target, bare } = match.groups!
      let piece = match[0]
      if (code !== undefined) {
        const raw = code.trim()
        const path = /[/\\]/.test(raw) || IMAGE.test(raw) ? await find(raw) : undefined
        if (path) piece = link(piece, path)
      } else if (label !== undefined && !piece.startsWith('!')) {
        const path = await find(angled ?? target ?? '', true)
        if (path) piece = link(label, path)
      } else if (bare !== undefined) {
        // The full stop or comma after a path is the sentence's.
        const raw = bare.replace(/[.,;:!?…]+$/, '')
        const path = raw.length > 1 ? await find(raw) : undefined
        if (path) piece = link(raw, path) + bare.slice(raw.length)
      }
      out += line.slice(from, match.index) + piece
      from = match.index + match[0].length
    }

    return out + line.slice(from)
  }

  const lines: string[] = []
  let fence = ''
  let isInList = false
  for (const line of text.split('\n')) {
    const mark = FENCE.exec(line)?.[1]
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim().replace(/^[> ]*/, '') === mark) fence = ''
      lines.push(line)
      continue
    }
    if (mark) {
      fence = mark
      lines.push(line)
      continue
    }
    if (ITEM.test(line)) isInList = true
    else if (/^\S/.test(line)) isInList = false
    // Four spaces outside a list are a code block; `[name]: address` names a link.
    const isLeft = (/^(?: {4}|\t)/.test(line) && !isInList) || /^ {0,3}\[[^\]]+\]:/.test(line)
    lines.push(isLeft ? line : await linkLine(line))
  }

  return { text: lines.join('\n'), hrefs: [...hrefs] }
}
