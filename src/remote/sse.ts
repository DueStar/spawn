/**
 * A server-sent events reader for a fetch body (the phone page reads /api/stream with fetch, so the
 * request can carry its Authorization header). Text goes in as it arrives, in any pieces; each whole
 * block (ended by a blank line) comes out as one event. CRLF, CR and LF line ends are all taken;
 * several `data:` lines join with '\n'; lines starting with ':' are comments.
 */

export interface SseEvent { event: string; data: string }

export function createSseParser(onEvent: (e: SseEvent) => void) {
  let buf = ''
  let event = ''
  let data: string[] = []
  let hasData = false

  const dispatch = () => {
    if (hasData) onEvent({ event: event || 'message', data: data.join('\n') })
    event = ''
    data = []
    hasData = false
  }

  const line = (l: string) => {
    if (l === '') { dispatch(); return }
    if (l.startsWith(':')) return
    const colon = l.indexOf(':')
    const field = colon < 0 ? l : l.slice(0, colon)
    let value = colon < 0 ? '' : l.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') { data.push(value); hasData = true }
  }

  return {
    push(text: string) {
      buf += text
      // a lone '\r' at the very end may be the first half of '\r\n': wait for the next piece
      for (;;) {
        const m = /\r\n|\r|\n/.exec(buf)
        if (!m) break
        if (m[0] === '\r' && m.index === buf.length - 1) break
        line(buf.slice(0, m.index))
        buf = buf.slice(m.index + m[0].length)
      }
    },
  }
}
