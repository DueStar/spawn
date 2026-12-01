/**
 * What goes into the composer from a drop, a paste or the + button. A PNG / JPEG / GIF / WebP is read to a chip (its
 * bytes go to main, as before); every other file (a PDF …) is not copied: its path on disk becomes a badge over the
 * text and is sent as `@path` (src/chat/mentions.ts), which Claude Code reads. Pure: the composer asks, this sorts.
 */

export const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

export interface Sorted {
  /** to be read as image chips */
  images: File[]
  /** the other files' paths, once each */
  paths: string[]
  /** files that have no path on disk (a blob from another app, an unsupported image): left out */
  missing: number
}

export function sortFiles(files: File[], pathOf: (file: File) => string): Sorted {
  const out: Sorted = { images: [], paths: [], missing: 0 }
  for (const f of files) {
    if (IMAGE_TYPES.has(f.type)) { out.images.push(f); continue }
    const path = pathOf(f)
    if (!path) out.missing++
    else if (!out.paths.includes(path)) out.paths.push(path)
  }
  return out
}
