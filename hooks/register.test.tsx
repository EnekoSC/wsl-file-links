import { expect, test } from 'claude-code/testing'

import { imagePaths } from './paths'

test('finds the paths a reply names', () => {
  const at = (s: string) => imagePaths(s, '/w', '/home/u')
  expect(at('see [a](/x/a%20b.png) and `c d.jpg`.')).toEqual(['/x/a b.png', '/w/c d.jpg'])
  expect(at('in /x/a.png, ./b.jpeg and ~/c.webp.')).toEqual(['/x/a.png', '/w/b.jpeg', '/home/u/c.webp'])
  expect(at('file:///x/a.png C:\\t\\b.PNG')).toEqual(['/x/a.png', '/mnt/c/t/b.PNG'])
  expect(at('https://x.com/a.png [z](https://x.com/b.png)')).toEqual([])
  expect(at('/x/a.png and /x/a.png; a.png.bak')).toEqual(['/x/a.png'])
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
