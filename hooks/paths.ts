const EXT = String.raw`\.(?:png|jpe?g|webp|gif|bmp)`
// In order: a markdown link's target, a code span, a bare path.
const LINK = new RegExp(String.raw`\]\(\s*(?:<([^>\n]+${EXT})>|([^)\n]+?${EXT}))(?:\s+"[^"\n]*")?\s*\)`, 'gi')
const CODE = new RegExp('`([^`\\n]+' + EXT + ')`', 'gi')
const BARE = new RegExp(String.raw`(?:^|[\s("'*:])((?:file:\/\/|~\/|\.{0,2}\/|[A-Za-z]:[\\/])?[^\s"'<>()\[\]|*` + '`' + String.raw`]+${EXT})(?![\w/\\-]|\.\w)`, 'gim')

const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** A path as a reply writes it, made absolute; undefined for a web address or a network one. */
export function absolute(raw: string, cwd: string, home: string, isLink = false): string | undefined {
  let p = raw.trim()
  if (/^file:\/\//i.test(p)) p = decode(p.replace(/^file:\/\/(localhost)?/i, ''))
  else if (isLink) p = decode(p)
  if (p === '' || p.startsWith('#') || /^[a-z][a-z0-9+.-]+:/i.test(p) || /^[/\\]{2}/.test(p)) return undefined
  const drive = /^([a-z]):[\\/](.*)$/i.exec(p)
  if (drive) return `/mnt/${drive[1]!.toLowerCase()}/${drive[2]!.replace(/\\/g, '/')}`
  if (p === '~') return home
  if (p.startsWith('~/')) return home + p.slice(1)

  return p.startsWith('/') ? p : `${cwd}/${p.replace(/^\.\//, '')}`
}

/** The image paths a reply names, absolute, in order, each once. */
export function imagePaths(text: string, cwd: string, home: string): string[] {
  const hits: { at: number; raw: string; isLink: boolean }[] = []
  let rest = text
  for (const re of [LINK, CODE, BARE]) {
    rest = rest.replace(re, (all: string, ...args: unknown[]) => {
      const at = args.find((a): a is number => typeof a === 'number') ?? 0
      const raw = args.slice(0, re === LINK ? 2 : 1).find(a => typeof a === 'string')
      if (typeof raw === 'string') hits.push({ at, raw, isLink: re === LINK })

      return ' '.repeat(all.length)
    })
  }
  const out = new Set<string>()
  for (const { raw, isLink } of hits.sort((a, b) => a.at - b.at)) {
    const p = absolute(raw, cwd, home, isLink)
    if (p !== undefined) out.add(p)
  }

  return [...out]
}
