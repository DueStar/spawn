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

/** Read as they are by Claude Code's Read tool though binary */
const READ_BINARY = new Set(['pdf', 'ipynb'])
/** Never readable as they are (Office, hwp, archives, media, programs): no need to look inside */
const NOT_READABLE = new Set([
  'doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx', 'hwp', 'hwpx', 'odt', 'ods', 'odp', 'pages', 'numbers', 'key',
  'zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'exe', 'dll', 'msi', 'dmg', 'iso', 'bin',
  'mp3', 'wav', 'flac', 'm4a', 'ogg', 'mp4', 'mov', 'avi', 'mkv', 'webm', 'heic', 'tif', 'tiff', 'bmp', 'psd', 'ai', 'sketch', 'fig',
])
const SNIFF = 8192

/**
 * Whether Claude Code reads this file as it is (text, code, a PDF, a notebook): a known extension decides, else a
 * NUL byte in its first 8 KB says binary. A folder (no bytes to read) comes in: Claude Code lists it.
 */
export async function readableNow(file: File): Promise<boolean> {
  const name = String(file.name ?? '')
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  if (READ_BINARY.has(ext)) return true
  if (NOT_READABLE.has(ext)) return false
  let head: Uint8Array
  try { head = new Uint8Array(await file.slice(0, SNIFF).arrayBuffer()) } catch { return true }
  return !head.includes(0)
}
