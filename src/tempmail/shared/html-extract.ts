/**
 * Extract inner HTML of a div matching `openPattern` by balancing nested `<div>` tags.
 */
export function extractBalancedDiv(html: string, openPattern: RegExp): string {
  const openIdx = html.search(openPattern)
  if (openIdx < 0) {
    return ''
  }

  const openTag = html.slice(openIdx).match(/<div\s[^>]*>/i)?.[0] ?? ''
  const start = openIdx + openTag.length
  const tagRe = /<\/?div(?=[\s/>])[^>]*>/gi
  tagRe.lastIndex = start

  let depth = 1
  let end = html.length

  for (let match = tagRe.exec(html); match !== null; match = tagRe.exec(html)) {
    const token = match[0] ?? ''
    depth += token.startsWith('</') ? -1 : 1
    if (depth === 0) {
      end = match.index
      break
    }
  }

  return html.slice(start, end).trim()
}
