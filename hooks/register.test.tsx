import { expect, test } from 'claude-code/testing'

import { linkPaths, pathOf } from './links'
import { couldRun } from './open'
import { imagePaths } from './paths'

test('finds the paths a reply names', () => {
  const at = (s: string) => imagePaths(s, '/w', '/home/u')
  expect(at('see [a](/x/a%20b.png) and `c d.jpg`.')).toEqual(['/x/a b.png', '/w/c d.jpg'])
  expect(at('in /x/a.png, ./b.jpeg and ~/c.webp.')).toEqual(['/x/a.png', '/w/b.jpeg', '/home/u/c.webp'])
  expect(at('file:///x/a.png C:\\t\\b.PNG')).toEqual(['/x/a.png', '/mnt/c/t/b.PNG'])
  expect(at('https://x.com/a.png [z](https://x.com/b.png)')).toEqual([])
  expect(at('/x/a.png and /x/a.png; a.png.bak')).toEqual(['/x/a.png'])
})

test('makes links of the folders and files that are there, and of nothing else', async () => {
  const dirs = ['/w/hooks', '/w/src', '/home/u/a b', '/mnt/c/Users', '/tmp', '/w/a(1)']
  const strip = (p: string) => p.replace(/\/$/, '')
  const linked = async (text: string) => (await linkPaths(text, '/w', '/home/u', async p =>
    dirs.includes(strip(p)) ? 'dir' : /(?:a|b)\.(?:png|txt)$/.test(p) ? 'file' : undefined)).text
  expect(await linked('In `hooks/`, see /tmp.')).toBe('In [`hooks/`](file:///w/hooks/), see [/tmp](file:///tmp).')
  expect(await linked('- **src/** and `~/a b`')).toBe('- **[src/](file:///w/src/)** and [`~/a b`](file:///home/u/a%20b)')
  expect(await linked('C:\\Users, `a.png` or ./b.png')).toBe('[C:\\Users](file:///mnt/c/Users), [`a.png`](file:///w/a.png) or [./b.png](file:///w/b.png)')
  expect(await linked('[the code](src/) [x](a.txt)')).toBe('[the code](file:///w/src/) [x](file:///w/a.txt)')
  expect(await linked('b.txt, `a.txt:12` and ./b.txt:3-9.')).toBe('[b.txt](file:///w/b.txt), [`a.txt:12`](file:///w/a.txt) and [./b.txt:3-9](file:///w/b.txt).')
  expect(await linked('[x](a.txt#L4) b.txt:7:1')).toBe('[x](file:///w/a.txt) [b.txt:7:1](file:///w/b.txt)')
  expect(await linked('| `src/` | /tmp |')).toBe('| [`src/`](file:///w/src/) | [/tmp](file:///tmp) |')
  for (const same of [
    'and/or `cd src/` hooks `src` c.txt e.g. Node.js 1.5 v2.b / . https://x.com/src/ <https://x.com/tmp> x@y.z:/tmp me@b.txt',
    '```bash\ncd /tmp\n```', '- a\n  ```\n  cd /tmp\n  ```', 'a\n\n    cd /tmp', '~~~\n/tmp\n```\n/tmp\n~~~', '[r]: /tmp',
  ]) expect(await linked(same)).toBe(same)
  expect(await linked('```\n/tmp\n```\n/tmp')).toBe('```\n/tmp\n```\n[/tmp](file:///tmp)')
  const { text, hrefs } = await linkPaths('`a(1)/`', '/w', '/home/u', async () => 'dir')
  expect(text).toBe('[`a(1)/`](file:///w/a%281%29/)')
  expect(pathOf(hrefs[0]!)).toBe('/w/a(1)/')
  expect(pathOf('https://x.com')).toBeUndefined()
})

test('knows the files a click could run', () => {
  for (const p of ['/a/x.exe', '/a/x.JS', '/a/x.ps1', '/a/x.pdf.bat', '/a/x.exe. .', '/a/x.xlsm', '/a/x.txt:s.exe', '/a/x.py', '/a/x.lnk'])
    expect(couldRun(p)).toBe(true)
  for (const p of ['/a/x.md', '/a/x.xlsx', '/a/x.pdf', '/a/js', '/a.exe/x.txt', '/a/x.tsx', '/a/Makefile', '/a/x.json', '/a/x.png'])
    expect(couldRun(p)).toBe(false)
})

test('draws a hidden preview and opens on press', async ($, on) => {
  const pam = 'P7\nWIDTH 2\nHEIGHT 2\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n'
  const bytes = new Uint8Array([...new TextEncoder().encode(pam), ...Array(16).fill(255)])
  const ran: string[] = []
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('session.cwd', () => ({ value: '/w' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 9, mtimeMs: 1, isLink: false } }))
  on('process.run', (_, e) => {
    ran.push(e.argv.join(' '))
    const stdout = e.argv[0] === 'bash' ? bytes.toBase64() : 'W:\\a.png\n'

    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount({
    plugin: 'wsl-image-hover', surface: 'terminal', component: 'AssistantMessage',
    requestId: 'm', props: { text: 'see /w/a.png', isFirstOfReply: true },
  })
  expect(await ui.find({ type: 'Raster' })).toBeDefined()
  await ui.press({ key: 'open:/w/a.png' })
  expect(ran.at(-1)).toBe('explorer.exe W:\\a.png')
  await ui.press({ key: 'card:/w/a.png' })
  expect(ran.filter(one => one.startsWith('explorer.exe')).length).toBe(2)
  await ui.unmount()
})

test('under WSL the pointer on a name shows its file in a window', async ($, on) => {
  const wrote: string[] = []
  const ran: string[] = []
  let end = () => {}
  const ended = new Promise<void>(resolve => (end = resolve))
  on('env.get', (_, e) => ({ value: { HOME: '/home/u', WSL_DISTRO_NAME: 'U' }[e.name as 'HOME'] }))
  on('session.cwd', () => ({ value: '/w' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 9, mtimeMs: 1, isLink: false } }))
  on('fs.write', (_, e) => {
    wrote.push(e.text)

    return { value: undefined }
  })
  on('process.run', (_, e) => {
    ran.push(e.argv.join(' '))

    return { value: { exitCode: 0, stdout: e.argv[1] === '-u' ? '/t/order.txt\n' : 'W:\\a.png\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('process.spawn', async function* () {
    yield { stream: 'stdout' as const, text: 'ready C:\\t.txt\r\n' }
    await ended

    return { value: { code: 0, signal: null } }
  })
  // Each turn is a round trip to the drawing, which lets the mod's own calls through.
  const until = async (isDone: () => boolean | undefined) => {
    for (let i = 0; i < 5 && !isDone(); i++) await ui.find({ type: 'Client' })
  }
  const ui = await $.ui.mount({
    plugin: 'wsl-image-hover', surface: 'terminal', component: 'AssistantMessage',
    requestId: 'm', props: { text: 'see /w/a.png', isFirstOfReply: true },
  })
  expect(await ui.find({ type: 'Raster' })).toBeUndefined()
  const at = { in: 'chip:/w/a.png', x: 0, y: 0 } as const
  await ui.pointer({ ...at, type: 'enter' })
  await until(() => wrote.at(-1)?.includes('W:\\a.png'))
  expect(wrote.at(-1)).toContain('W:\\a.png')
  await ui.pointer({ ...at, type: 'leave' })
  await until(() => /^\d+\n\n$/.test(wrote.at(-1) ?? ''))
  expect(wrote.at(-1)).toMatch(/^\d+\n\n$/)
  await ui.pointer({ ...at, type: 'down', button: 'left' })
  await ui.pointer({ ...at, type: 'up', button: 'left' })
  await until(() => ran.some(one => one.startsWith('explorer.exe')))
  expect(ran.some(one => one.startsWith('explorer.exe'))).toBe(true)
  end()
  await ui.unmount()
})

test('a window that fails to start once is started again', async ($, on) => {
  const wrote: string[] = []
  const ran: string[] = []
  let starts = 0
  let end = () => {}
  const ended = new Promise<void>(resolve => (end = resolve))
  on('env.get', (_, e) => ({ value: { HOME: '/home/u', WSL_DISTRO_NAME: 'U' }[e.name as 'HOME'] }))
  on('session.cwd', () => ({ value: '/w' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 9, mtimeMs: 1, isLink: false } }))
  on('fs.write', (_, e) => {
    wrote.push(e.text)

    return { value: undefined }
  })
  on('process.run', (_, e) => {
    ran.push(e.argv.join(' '))

    return { value: { exitCode: 0, stdout: e.argv[1] === '-u' ? '/t/order.txt\n' : 'W:\\a.png\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('process.spawn', async function* () {
    starts++
    if (starts === 1) return { value: { code: 1, signal: null } }
    yield { stream: 'stdout' as const, text: 'ready C:\\t.txt\r\n' }
    await ended

    return { value: { code: 0, signal: null } }
  })
  // Each turn is a round trip to the drawing, which lets the mod's own calls through.
  const until = async (isDone: () => boolean | undefined) => {
    for (let i = 0; i < 5 && !isDone(); i++) await ui.find({ type: 'Client' })
  }
  const ui = await $.ui.mount({
    plugin: 'wsl-image-hover', surface: 'terminal', component: 'AssistantMessage',
    requestId: 'm', props: { text: 'see /w/a.png', isFirstOfReply: true },
  })
  expect(await ui.find({ type: 'Raster' })).toBeUndefined()
  const at = { in: 'chip:/w/a.png', x: 0, y: 0 } as const
  await ui.pointer({ ...at, type: 'enter' })
  await until(() => wrote.at(-1)?.includes('W:\\a.png'))
  expect(wrote.at(-1)).toContain('W:\\a.png')
  expect(starts).toBe(2)
  end()
  await ui.unmount()
})

test('a click on a folder named in a reply opens it in Windows', async ($, on) => {
  const ran: string[] = []
  const env: Record<string, string | undefined> = { HOME: '/home/u', WSL_DISTRO_NAME: 'U' }
  on('env.get', (_, e) => ({ value: env[e.name] }))
  on('env.set', (_, e) => {
    env[e.name] = e.value

    return { value: {} }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('fs.stat', () => ({ value: { kind: 'dir', size: 0, mtimeMs: 1, isLink: false } }))
  on('process.run', (_, e) => {
    ran.push(e.argv.join(' '))

    return { value: { exitCode: 0, stdout: 'W:\\src\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'wsl-image-hover', surface: 'terminal', component: 'AssistantMessage',
    requestId: 'm', props: { text: 'It is in `src/`.', isFirstOfReply: true },
  })
  await ui.press({ key: 'reply', link: { href: 'file:///w/src/' } })
  for (let i = 0; i < 5 && ran.length < 2; i++) await ui.find({ key: 'reply' })
  expect(ran).toEqual(['wslpath -w /w/src/', 'explorer.exe W:\\src'])
  await ui.unmount()
})

test('a click opens a file in its program, and asks for one that could run', async ($, on) => {
  const ran: string[] = []
  const env: Record<string, string | undefined> = { HOME: '/home/u', WSL_DISTRO_NAME: 'U' }
  on('env.get', (_, e) => ({ value: env[e.name] }))
  on('env.set', (_, e) => {
    env[e.name] = e.value

    return { value: {} }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 0, mtimeMs: 1, isLink: false } }))
  on('process.run', (_, e) => {
    ran.push(e.argv.join('|'))

    return { value: { exitCode: 0, stdout: `W:${e.argv.at(-1)}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'wsl-image-hover', surface: 'terminal', component: 'AssistantMessage',
    requestId: 'm', props: { text: 'See `a b.md`, `b.js`, `b c.js` and `b  c.js`.', isFirstOfReply: true },
  })
  const click = async (path: string, count: number) => {
    ran.length = 0
    await ui.press({ key: 'reply', link: { href: `file://${encodeURI(path)}` } })
    for (let i = 0; i < 5 && ran.length < count; i++) await ui.find({ key: 'reply' })

    return ran.at(-1)
  }
  expect(await click('/w/a b.md', 2)).toBe('explorer.exe|W:/w/a b.md')
  expect(await click('/w/b.js', 2)).toBe('rundll32.exe|shell32.dll,OpenAs_RunDLL|W:/w/b.js')
  expect(await click('/w/b c.js', 2)).toBe('rundll32.exe|shell32.dll,OpenAs_RunDLL|W:/w/b|c.js')
  expect(await click('/w/b  c.js', 2)).toBe('explorer.exe|W:/w')
  await ui.unmount()
})

test('where links are off by choice the reply is left as it is', async ($, on) => {
  const env: Record<string, string> = { HOME: '/home/u', WSL_DISTRO_NAME: 'U', FORCE_HYPERLINK: '0' }
  on('env.get', (_, e) => ({ value: env[e.name] }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('fs.stat', () => ({ value: { kind: 'dir', size: 0, mtimeMs: 1, isLink: false } }))
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'wsl-image-hover', surface: 'terminal', component: 'AssistantMessage',
    requestId: 'm', props: { text: 'It is in `src/`.', isFirstOfReply: true },
  })
  expect(await ui.find({ key: 'reply' })).toBeUndefined()
  await ui.unmount()
})
