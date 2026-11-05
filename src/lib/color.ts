// Coarse, human-friendly color name from RGB.
export function colorName(r: number, g: number, b: number): string {
  const rn = r / 255, gn = g / 255, bn = b / 255
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  if (l < 0.12) return 'black'
  if (s < 0.12) return l > 0.88 ? 'white' : l < 0.3 ? 'charcoal' : 'gray'
  if (l > 0.92) return 'white'
  if (h < 15 || h >= 345) return l > 0.75 ? 'pink' : l < 0.3 ? 'burgundy' : 'red'
  if (h < 45) return l < 0.42 ? 'brown' : s < 0.55 && l > 0.55 ? 'beige' : 'orange'
  if (h < 70) return l < 0.4 ? 'olive' : s < 0.5 && l > 0.6 ? 'cream' : 'yellow'
  if (h < 165) return l < 0.3 ? 'forest' : 'green'
  if (h < 200) return 'teal'
  if (h < 255) return l < 0.28 ? 'navy' : 'blue'
  if (h < 290) return 'purple'
  return l > 0.75 ? 'pink' : 'magenta'
}

// Most common color among the opaque pixels of a cutout. Never throws.
export async function dominantColor(blob: Blob): Promise<{ hex: string; name: string } | null> {
  try {
    const bmp = await createImageBitmap(blob)
    const scale = Math.min(1, 48 / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * scale))
    const h = Math.max(1, Math.round(bmp.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) { bmp.close(); return null }
    ctx.drawImage(bmp, 0, 0, w, h)
    bmp.close()
    const { data } = ctx.getImageData(0, 0, w, h)
    const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
    let opaque = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue
      opaque++
      const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
      const cur = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
      cur.n++
      cur.r += data[i]
      cur.g += data[i + 1]
      cur.b += data[i + 2]
      buckets.set(key, cur)
    }
    if (opaque < 20) return null
    const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0]
    if (!top) return null
    const r = Math.round(top.r / top.n), g = Math.round(top.g / top.n), b = Math.round(top.b / top.n)
    const hex = '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')
    return { hex, name: colorName(r, g, b) }
  } catch {
    return null
  }
}
