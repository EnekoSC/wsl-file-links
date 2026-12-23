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
    let p = raw.trim()
    if (/^file:\/\//i.test(p)) p = decode(p.replace(/^file:\/\/(localhost)?/i, ''))
    else if (isLink) p = decode(p)
    if (/^[a-z][a-z0-9+.-]+:\/\//i.test(p) || p.startsWith('//')) continue
    const drive = /^([a-z]):[\\/](.*)$/i.exec(p)
    if (drive) p = `/mnt/${drive[1]!.toLowerCase()}/${drive[2]!.replace(/\\/g, '/')}`
    else if (p.startsWith('~/')) p = home + p.slice(1)
    else if (!p.startsWith('/')) p = `${cwd}/${p.replace(/^\.\//, '')}`
    out.add(p)
  }

  return [...out]
}
