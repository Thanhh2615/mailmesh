import type { LoginFlowData } from '../../contracts'

/**
 * Extract Microsoft login flow token from HTML (`sFT` JSON property first,
 * then `sFTTag` hidden input fallback).
 */
export function extractFlowToken(html: string): string | null {
  const sFTMatch = html.match(/"sFT"\s*:\s*"([^"]+)"/)
  if (sFTMatch?.[1]) {
    return sFTMatch[1]
  }

  const sFTTagMatch = html.match(/"sFTTag"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1]
  if (sFTTagMatch) {
    return sFTTagMatch.match(/value=\\"([^"\\]+)/)?.[1] || null
  }

  return null
}

export function extractUrlPost(html: string): string | null {
  const match = html.match(/"urlPost"\s*:\s*"([^"]+)"/)
  return match?.[1] || null
}

export function extractFlowDataFromHtml(
  html: string,
  currentData: LoginFlowData,
): LoginFlowData | null {
  try {
    const flowToken = extractFlowToken(html)
    const urlPost = extractUrlPost(html) || currentData.urlPost

    return {
      ...currentData,
      flowToken: flowToken || currentData.flowToken,
      urlPost,
    }
  } catch {
    return null
  }
}
