/**
 * src/chat/copyImage.ts — a picture in the chat put on the clipboard as a picture (PNG), so it
 * pastes into Slack, Figma or a mail as an image, not as a path.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyImage } from '../src/chat/copyImage'

class FakeItem { constructor(public data: Record<string, Blob>) {} }

afterEach(() => { vi.unstubAllGlobals() })

function stubClipboard(write = vi.fn(async () => {})) {
  vi.stubGlobal('ClipboardItem', FakeItem)
  vi.stubGlobal('navigator', { clipboard: { write } })
  return write
}

describe('copyImage', () => {
  it('a PNG goes on the clipboard as it is', async () => {
    const write = stubClipboard()
    const png = new Blob([new Uint8Array([0x89, 0x50])], { type: 'image/png' })
    expect(await copyImage(png)).toBe(true)
    const item = (write.mock.calls[0] as unknown as [FakeItem[]])[0][0]
    expect(Object.keys(item.data)).toEqual(['image/png'])
    expect(item.data['image/png']).toBe(png)
  })
  it('another type is drawn again as PNG first (the clipboard takes only PNG)', async () => {
    const write = stubClipboard()
    const png = new Blob([new Uint8Array([1])], { type: 'image/png' })
    const toPng = vi.fn(async () => png)
    const jpg = new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' })
    expect(await copyImage(jpg, toPng)).toBe(true)
    expect(toPng).toHaveBeenCalledWith(jpg)
    expect((write.mock.calls[0] as unknown as [FakeItem[]])[0][0].data['image/png']).toBe(png)
  })
  it('false when the clipboard refuses, the picture cannot be drawn, or there is no clipboard', async () => {
    stubClipboard(vi.fn(async () => { throw new Error('denied') }))
    expect(await copyImage(new Blob([], { type: 'image/png' }))).toBe(false)
    stubClipboard()
    expect(await copyImage(new Blob([], { type: 'image/webp' }), async () => null)).toBe(false)
    vi.stubGlobal('navigator', {})
    expect(await copyImage(new Blob([], { type: 'image/png' }))).toBe(false)
  })
})
