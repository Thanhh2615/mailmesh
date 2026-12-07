import { REDIRECT_URI } from '../../../utils'

export interface FormFollowResult {
  code?: string | undefined
  nextUrl?: string | undefined
  cookies?: string | undefined
}

export function isSuccessOrRedirect(status: number): boolean {
  return status < 400 || status === 302 || status === 301
}

export function isProofsInterrupt(html: string): boolean {
  return (
    html.includes('ProofVerificationSkipPressed')
    || html.includes('iShowSkip')
    || /proofs\/Add/i.test(html)
  )
}

export function resolveAuthorizeUrl(location: string, baseUrl: string): string {
  if (location.startsWith('http')) {
    return location
  }
  return `${new URL(baseUrl).origin}${location}`
}

export function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(Number.parseInt(dec, 10)))
}

export function extractFormInputs(html: string): Record<string, string> {
  const inputs: Record<string, string> = {}
  const regex = /<input[^>]*>/gi
  for (let match = regex.exec(html); match !== null; match = regex.exec(html)) {
    const tag = match[0] ?? ''
    const nameMatch = tag.match(/name=["']([^"']+)["']/)
    const valueMatch = tag.match(/value=["']([^"']*)["']/)
    if (nameMatch?.[1] && valueMatch?.[1] !== undefined) {
      inputs[decodeHtmlEntities(nameMatch[1])] = decodeHtmlEntities(valueMatch[1])
    }
  }
  return inputs
}

export function extractCodeFromUrl(url: string, redirectUri: string = REDIRECT_URI): string | null {
  if (!url || (!url.includes('localhost') && !url.startsWith(redirectUri))) {
    return null
  }
  return url.match(/[?&]code=([^&]+)/)?.[1] || null
}

export function extractCodeFromHtml(html: string): string | null {
  const inputMatch
    = html.match(/name=["']code["'][^>]*value=["']([^"']+)["']/)
      || html.match(/value=["']([^"']+)["'][^>]*name=["']code["']/)
  if (inputMatch?.[1]) {
    return inputMatch[1]
  }

  const actionCode = html
    .match(/action=["']([^"']*localhost[^"']*)["']/)?.[1]
    ?.match(/[?&]code=([^&]+)/)?.[1]
  if (actionCode) {
    return actionCode
  }

  const jsCode = html
    .match(/(?:urlPost|srf_uPost|window\.location(?:\.href)?)\s*[:=]\s*["']([^"']+)["']/i)?.[1]
    ?.match(/[?&]code=([^&]+)/)?.[1]
  if (jsCode) {
    return jsCode
  }

  return html.match(/https?:\/\/localhost[^"'\s]*[?&]code=([^&"'\s]+)/)?.[1] || null
}

export function getUnderlyingErrorObject(error: unknown): Record<string, unknown> | undefined {
  if (!error || typeof error !== 'object') {
    return undefined
  }
  const orig = Reflect.get(error, 'originalError')
  if (orig && typeof orig === 'object') {
    return orig as Record<string, unknown>
  }
  return error as Record<string, unknown>
}

export function extractCodeFromError(
  error: unknown,
  currentUrl: string,
  redirectUri: string = REDIRECT_URI,
): string | null {
  const origError = getUnderlyingErrorObject(error)
  const req = origError
    ? (Reflect.get(origError, 'request') as Record<string, unknown> | undefined)
    : undefined
  const redirectable = req
    ? (Reflect.get(req, '_redirectable') as Record<string, unknown> | undefined)
    : undefined
  const rawRedirects = redirectable ? Reflect.get(redirectable, '_redirects') : undefined
  const redirects = Array.isArray(rawRedirects) ? rawRedirects : []

  for (const redirect of redirects) {
    const url = typeof redirect === 'string' ? redirect : (redirect as { url?: string } | undefined)?.url
    const code = url ? extractCodeFromUrl(url, redirectUri) : null
    if (code) {
      return code
    }
  }

  const cfg = origError ? (Reflect.get(origError, 'config') as { url?: string } | undefined) : undefined
  const configUrl = typeof cfg?.url === 'string' ? cfg.url : ''
  if (configUrl.includes('localhost')) {
    const code = extractCodeFromUrl(configUrl, redirectUri)
    if (code) {
      return code
    }
  }

  return extractCodeFromUrl(currentUrl, redirectUri)
}

export function isConnectionError(error: unknown): boolean {
  const origError = getUnderlyingErrorObject(error)
  const origCode = origError ? Reflect.get(origError, 'code') : undefined
  const topCode = error && typeof error === 'object' ? Reflect.get(error, 'code') : undefined
  return (
    origCode === 'ECONNREFUSED'
    || origCode === 'ENOTFOUND'
    || topCode === 'ECONNREFUSED'
    || topCode === 'ENOTFOUND'
  )
}
