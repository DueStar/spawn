/**
 * A picture in the chat put on the clipboard as a picture, so it pastes into Slack, Figma or a mail
 * as an image. The clipboard takes PNG only, so a JPEG, GIF or WebP is drawn again as PNG first.
 */

/** Draw a picture again as PNG (null when it cannot be decoded) */
export async function drawAsPng(blob: Blob): Promise<Blob | null> {
  try {
    const bmp = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = bmp.width
    canvas.height = bmp.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bmp, 0, 0)
    bmp.close?.()
    return await new Promise<Blob | null>(res => canvas.toBlob(b => res(b), 'image/png'))
  } catch { return null }
}

/** Copy a picture; true when the clipboard took it */
export async function copyImage(blob: Blob, toPng: (b: Blob) => Promise<Blob | null> = drawAsPng): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false
    const png = blob.type === 'image/png' ? blob : await toPng(blob)
    if (!png) return false
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  } catch { return false }
}

/** Copy the picture behind a page URL (a blob: URL of a row or the viewer) */
export async function copyImageUrl(url: string): Promise<boolean> {
  try { return await copyImage(await (await fetch(url)).blob()) } catch { return false }
}
