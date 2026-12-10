/** Longest side of an uploaded photo, in pixels. Keeps each photo near 100 KB in storage. */
const MAX_SIDE = 1000
const QUALITY = 0.82

/**
 * Reads an image file and returns it as a data URL, scaled down so its longest side is at most
 * maxSide. Images are stored in browser storage, so full-size camera files would not fit.
 * JPEG (the default) suits photos; PNG keeps transparency, which icons need.
 */
export async function imageToDataUrl(file: File, { maxSide = MAX_SIDE, type = 'image/jpeg' }: { maxSide?: number; type?: 'image/jpeg' | 'image/png' } = {}): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name} is not an image.`)
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode().catch(() => {
      throw new Error(`${file.name} could not be read as an image.`)
    })
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    const ctx = canvas.getContext('2d')!
    if (type === 'image/jpeg') {
      // JPEG has no transparency: paint white behind PNGs with transparent areas.
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL(type, QUALITY)
  } finally {
    URL.revokeObjectURL(url)
  }
}
