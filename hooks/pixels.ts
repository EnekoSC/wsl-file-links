export type Picture = { columns: number; rows: number; cells: string }

// The glyph whose ink covers the quarters set in the index:
// 1 upper left, 2 upper right, 4 lower left, 8 lower right.
const GLYPHS = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█'
// A Raster paints 1024 distinct color pairs; under that, none is approximated.
const MAX_PAIRS = 1000

/** Cells grouped into at most `max` color pairs, splitting the widest group. */
function reducePairs(pairs: Float32Array, count: number, max: number) {
  type Group = { ids: number[]; axis: number; spread: number }
  const measure = (ids: number[]): Group => {
    let axis = 0
    let spread = -1
    for (let k = 0; k < 6; k++) {
      let low = 255
      let high = 0
      for (const id of ids) {
        const v = pairs[id * 6 + k]!
        if (v < low) low = v
        if (v > high) high = v
      }
      if (high - low > spread) [axis, spread] = [k, high - low]
    }

    return { ids, axis, spread }
  }
  const groups = [measure(Array.from({ length: count }, (_, i) => i))]
  while (groups.length < max) {
    let widest = 0
    groups.forEach((g, i) => {
      if (g.spread > groups[widest]!.spread) widest = i
    })
    const { ids, axis, spread } = groups[widest]!
    if (spread < 1) break
    let sum = 0
    for (const id of ids) sum += pairs[id * 6 + axis]!
    const mean = sum / ids.length
    const low = ids.filter(id => pairs[id * 6 + axis]! <= mean)
    const high = ids.filter(id => pairs[id * 6 + axis]! > mean)
    if (low.length === 0 || high.length === 0) break
    groups[widest] = measure(low)
    groups.push(measure(high))
  }
  for (const { ids } of groups) {
    for (let k = 0; k < 6; k++) {
      let sum = 0
      for (const id of ids) sum += pairs[id * 6 + k]!
      for (const id of ids) pairs[id * 6 + k] = sum / ids.length
    }
  }
}

/** A binary PAM (RGBA, even sides) as quadrant cells, 2x2 pixels to a cell. */
export function toCells(pam: Uint8Array): Picture {
  const head = new TextDecoder().decode(pam.subarray(0, 200))
  const end = head.indexOf('ENDHDR\n')
  const width = Number(/WIDTH (\d+)/.exec(head)?.[1])
  const height = Number(/HEIGHT (\d+)/.exec(head)?.[1])
  const start = end + 7
  if (end < 0 || !width || !height || width % 2 || height % 2 || pam.length < start + width * height * 4) {
    throw new Error('not a whole RGBA PAM of even sides')
  }
  const columns = width / 2
  const rows = height / 2
  const count = columns * rows
  const pairs = new Float32Array(count * 6)
  const masks = new Uint8Array(count)
  const quad = new Float32Array(12)
  for (let cell = 0; cell < count; cell++) {
    const cx = cell % columns
    const cy = Math.floor(cell / columns)
    // Transparency shows a grey checkerboard, so dark and light logos both read.
    const back = ((cx >> 1) + cy) % 2 ? 0x70 : 0x90
    for (let q = 0; q < 4; q++) {
      const i = start + ((cy * 2 + (q >> 1)) * width + cx * 2 + (q & 1)) * 4
      const alpha = pam[i + 3]! / 255
      for (let c = 0; c < 3; c++) quad[q * 3 + c] = pam[i + c]! * alpha + back * (1 - alpha)
    }
    // Of the 8 ways to part four pixels in two colors, the least error.
    let best = Infinity
    for (let mask = 8; mask < 16; mask++) {
      const ink = [0, 0, 0]
      const paper = [0, 0, 0]
      let inked = 0
      for (let q = 0; q < 4; q++) {
        const to = mask & (1 << q) ? (inked++, ink) : paper
        for (let c = 0; c < 3; c++) to[c]! += quad[q * 3 + c]!
      }
      for (let c = 0; c < 3; c++) {
        ink[c]! /= inked
        paper[c] = inked === 4 ? ink[c]! : paper[c]! / (4 - inked)
      }
      let error = 0
      for (let q = 0; q < 4; q++) {
        const of = mask & (1 << q) ? ink : paper
        for (let c = 0; c < 3; c++) error += (quad[q * 3 + c]! - of[c]!) ** 2
      }
      // A plain cell wins ties: 15 is tried last.
      if (error < best || (mask === 15 && error <= best + 1)) {
        best = error
        // The brighter color is always the ink, so like pairs group together.
        const flip = ink[0]! + ink[1]! + ink[2]! < paper[0]! + paper[1]! + paper[2]!
        masks[cell] = flip ? 15 - mask : mask
        pairs.set(flip ? [...paper, ...ink] : [...ink, ...paper], cell * 6)
      }
    }
  }
  reducePairs(pairs, count, MAX_PAIRS)
  const view = new DataView(new ArrayBuffer(count * 12))
  const rgb = (at: number) =>
    (Math.round(pairs[at]!) << 16) | (Math.round(pairs[at + 1]!) << 8) | Math.round(pairs[at + 2]!)
  for (let cell = 0; cell < count; cell++) {
    view.setUint32(cell * 12, GLYPHS.charCodeAt(masks[cell]!), true)
    view.setUint32(cell * 12 + 4, rgb(cell * 6), true)
    view.setUint32(cell * 12 + 8, rgb(cell * 6 + 3), true)
  }

  return { columns, rows, cells: new Uint8Array(view.buffer).toBase64() }
}
