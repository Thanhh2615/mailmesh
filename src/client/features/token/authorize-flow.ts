import type { AxiosResponse } from 'axios'
import type { ClientConnectionOptions } from '../../../contracts'
import { REDIRECT_URI } from '../../../utils'
import type { StepContext } from '../../context'
import { mergeCookies } from '../../shared/cookie'

const MAX_REDIRECTS = 10
const MAX_FORM_DEPTH = 5
const ACCEPT_HTML = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

export interface FormFollowResult {
  code?: string | undefined
  nextUrl?: string | undefined
  cookies?: string | undefined
}

interface RedirectTarget {
  normalized: string
  origin: string
  host: string
  hostname: string
}

interface AuthorizeErrorLike {
  code?: unknown
  originalError?: unknown
  request?: { _redirectable?: { _redirects?: unknown } }
  config?: { url?: unknown }
}

function isSuccessOrRedirect(status: number): boolean {
  return status < 400 || status === 302 || status === 301
}

export function isProofsInterrupt(html: string): boolean {
  return (
    html.includes('ProofVerificationSkipPressed')
    || html.includes('iShowSkip')
    || /proofs\/Add/i.test(html)
  )
}

function resolveAuthorizeUrl(location: string, baseUrl: string): string {
  if (location.startsWith('http')) {
    return location
  }
  return `${new URL(baseUrl).origin}${location}`
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function parseRedirectTarget(redirectUri: string): RedirectTarget {
  try {
    const parsed = new URL(redirectUri)
    return {
      normalized: redirectUri,
      origin: parsed.origin.toLowerCase(),
      host: parsed.host.toLowerCase(),
      hostname: parsed.hostname.toLowerCase(),
    }
  } catch {
    return {
      normalized: REDIRECT_URI,
      origin: 'https://localhost',
      host: 'localhost',
      hostname: 'localhost',
    }
  }
}

function matchesRedirectTarget(url: string, target: RedirectTarget): boolean {
  if (!url) {
    return false
  }
  if (url.startsWith(target.normalized)) {
    return true
  }
  try {
    const parsed = new URL(url)
    return (
      parsed.origin.toLowerCase() === target.origin
      || parsed.host.toLowerCase() === target.host
      || (target.hostname === 'localhost' && parsed.hostname.toLowerCase() === 'localhost')
    )
  } catch {
    return target.hostname === 'localhost' && url.includes('localhost')
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(Number.parseInt(dec, 10)))
}

function extractFormInputs(html: string): Record<string, string> {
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
  const target = parseRedirectTarget(redirectUri)
  if (!matchesRedirectTarget(url, target)) {
    return null
  }
  return url.match(/[?&]code=([^&]+)/)?.[1] || null
}

function extractCodeFromHtml(html: string, redirectUri: string = REDIRECT_URI): string | null {
  const inputMatch
    = html.match(/name=["']code["'][^>]*value=["']([^"']+)["']/)
      || html.match(/value=["']([^"']+)["'][^>]*name=["']code["']/)
  if (inputMatch?.[1]) {
    return inputMatch[1]
  }

  for (const actionMatch of html.matchAll(/action=["']([^"']+)["']/gi)) {
    const actionUrl = actionMatch[1]
    if (actionUrl) {
      const actionCode = extractCodeFromUrl(actionUrl, redirectUri)
      if (actionCode) {
        return actionCode
      }
    }
  }

  const jsCode = html
    .match(/(?:urlPost|srf_uPost|window\.location(?:\.href)?)\s*[:=]\s*["']([^"']+)["']/i)?.[1]
    ?.match(/[?&]code=([^&]+)/)?.[1]
  if (jsCode) {
    return jsCode
  }

  const target = parseRedirectTarget(redirectUri)
  const hostPattern = new RegExp(
    `https?://${escapeRegExp(target.host)}[^"'\\s<>]*[?&]code=([^&"'\\s<>]+)`,
    'i',
  )
  return html.match(hostPattern)?.[1] || null
}

function getUnderlyingError(error: unknown): AuthorizeErrorLike | undefined {
  if (!error || typeof error !== 'object') {
    return undefined
  }
  const err = error as AuthorizeErrorLike
  if (err.originalError && typeof err.originalError === 'object') {
    return err.originalError as AuthorizeErrorLike
  }
  return err
}

function extractCodeFromError(
  error: unknown,
  currentUrl: string,
  redirectUri: string = REDIRECT_URI,
): string | null {
  const origError = getUnderlyingError(error)
  const rawRedirects = origError?.request?._redirectable?._redirects
  const redirects = Array.isArray(rawRedirects) ? rawRedirects : []

  for (const redirect of redirects) {
    const url = typeof redirect === 'string' ? redirect : (redirect as { url?: string } | undefined)?.url
    const code = url ? extractCodeFromUrl(url, redirectUri) : null
    if (code) {
      return code
    }
  }

  const configUrl = typeof origError?.config?.url === 'string' ? origError.config.url : ''
  const configCode = extractCodeFromUrl(configUrl, redirectUri)
  if (configCode) {
    return configCode
  }

  return extractCodeFromUrl(currentUrl, redirectUri)
}

function isConnectionError(error: unknown): boolean {
  const origCode = getUnderlyingError(error)?.code
  const topCode = error && typeof error === 'object' ? (error as AuthorizeErrorLike).code : undefined
  return (
    origCode === 'ECONNREFUSED'
    || origCode === 'ENOTFOUND'
    || topCode === 'ECONNREFUSED'
    || topCode === 'ENOTFOUND'
  )
}

async function followRedirectChain(
  ctx: StepContext,
  location: string,
  initialCookies: string,
  referer: string,
  options?: ClientConnectionOptions,
): Promise<FormFollowResult> {
  const redirectUri = ctx.oauth?.redirectUri ?? REDIRECT_URI
  let cookies = initialCookies
  let redirectUrl = resolveAuthorizeUrl(location, referer)
  let remaining = MAX_REDIRECTS

  while (remaining-- > 0) {
    const code = extractCodeFromUrl(redirectUrl, redirectUri)
    if (code) {
      return { code, cookies }
    }
    try {
      const response = await ctx.client.get(redirectUrl, {
        timeout: options?.timeout || 30000,
        headers: { Cookie: cookies, Accept: ACCEPT_HTML, Referer: referer },
        maxRedirects: 0,
        validateStatus: isSuccessOrRedirect,
      })
      cookies = mergeCookies(cookies, response)
      if (response.status === 302 || response.status === 301) {
        const loc = (response.headers.location as string | undefined) || ''
        const locCode = extractCodeFromUrl(loc, redirectUri)
        if (locCode) {
          return { code: locCode, cookies }
        }
        redirectUrl = resolveAuthorizeUrl(loc, redirectUrl)
        continue
      }
      const html = typeof response.data === 'string' ? response.data : ''
      const htmlCode = extractCodeFromHtml(html, redirectUri)
      if (htmlCode) {
        return { code: htmlCode, cookies }
      }
      return { nextUrl: redirectUrl, cookies }
    } catch (error) {
      const errCode = extractCodeFromError(error, redirectUrl, redirectUri)
      if (errCode) {
        return { code: errCode, cookies }
      }
      break
    }
  }
  return { cookies }
}

function handleFormResponse(
  ctx: StepContext,
  response: AxiosResponse,
  originalInputs: Record<string, string>,
  cookies: string,
  formAction: string,
  options?: ClientConnectionOptions,
  depth: number = 0,
): FormFollowResult | Promise<FormFollowResult> {
  const redirectUri = ctx.oauth?.redirectUri ?? REDIRECT_URI
  const html = typeof response.data === 'string' ? response.data : ''
  const code = extractCodeFromHtml(html, redirectUri)
  if (code) {
    return { code, cookies }
  }

  if (html.includes('arrConsentInfoServerData')) {
    ctx.logger.debug('[getToken] Consent page detected, auto-accepting')
    return submitFormAndFollow(
      ctx,
      formAction,
      { ...extractFormInputs(html), ...originalInputs, ucaccept: 'Yes' },
      cookies,
      formAction,
      options,
      depth + 1,
    )
  }

  const skipForm = isProofsInterrupt(html) ? html.match(/action=["']([^"']+)["']/)?.[1] : undefined
  if (skipForm) {
    ctx.logger.debug('[getToken] Security-info (proofs) interrupt — skipping')
    return submitFormAndFollow(
      ctx,
      skipForm,
      { ...extractFormInputs(html), action: 'Skip' },
      cookies,
      formAction,
      options,
      depth + 1,
    )
  }

  const nestedForm = html.match(/action=["']([^"']+)["']/)?.[1]
  if (nestedForm) {
    return submitFormAndFollow(
      ctx,
      nestedForm,
      extractFormInputs(html),
      cookies,
      formAction,
      options,
      depth + 1,
    )
  }

  return { cookies }
}

async function submitFormAndFollow(
  ctx: StepContext,
  formAction: string,
  inputs: Record<string, string>,
  initialCookies: string,
  referer: string,
  options?: ClientConnectionOptions,
  depth: number = 0,
): Promise<FormFollowResult> {
  if (depth > MAX_FORM_DEPTH) {
    return {}
  }
  const redirectUri = ctx.oauth?.redirectUri ?? REDIRECT_URI
  let cookies = initialCookies
  try {
    const response = await ctx.client.post(formAction, new URLSearchParams(inputs).toString(), {
      timeout: options?.timeout || 30000,
      headers: {
        Cookie: cookies,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: ACCEPT_HTML,
        Referer: referer,
      },
      maxRedirects: 0,
      validateStatus: isSuccessOrRedirect,
    })
    cookies = mergeCookies(cookies, response)
    if (response.status === 302 || response.status === 301) {
      return followRedirectChain(
        ctx,
        (response.headers.location as string | undefined) || '',
        cookies,
        formAction,
        options,
      )
    }
    return handleFormResponse(ctx, response, inputs, cookies, formAction, options, depth)
  } catch (error) {
    const code = extractCodeFromError(error, formAction, redirectUri)
    return code ? { code, cookies } : { cookies }
  }
}

export async function fetchAuthorizationCode(
  ctx: StepContext,
  startUrl: string,
  initialCookies: string,
  options?: ClientConnectionOptions,
): Promise<string | null> {
  const redirectUri = ctx.oauth?.redirectUri ?? REDIRECT_URI
  let currentUrl = startUrl
  let cookies = initialCookies
  let remaining = MAX_REDIRECTS

  while (remaining-- > 0) {
    try {
      const response = await ctx.client.get(currentUrl, {
        timeout: options?.timeout || 30000,
        headers: { Cookie: cookies, Accept: ACCEPT_HTML, Referer: 'https://login.live.com/' },
        maxRedirects: 0,
        validateStatus: isSuccessOrRedirect,
      })
      cookies = mergeCookies(cookies, response)

      if (response.status === 302 || response.status === 301) {
        const location = (response.headers.location as string | undefined) || ''
        const code = extractCodeFromUrl(location, redirectUri)
        if (code) {
          return code
        }
        if (location.match(/[?&]error=([^&]+)/)) {
          return null
        }
        currentUrl = resolveAuthorizeUrl(location, currentUrl)
        continue
      }

      const html = typeof response.data === 'string' ? response.data : ''
      const htmlCode = extractCodeFromHtml(html, redirectUri)
      if (htmlCode) {
        return htmlCode
      }

      const formAction = html.match(/action=["']([^"']+)["']/)?.[1]
      const formResult = formAction
        ? await submitFormAndFollow(
            ctx,
            formAction,
            extractFormInputs(html),
            cookies,
            currentUrl,
            options,
          )
        : null
      if (formResult?.code) {
        return formResult.code
      }
      if (formResult?.cookies) {
        cookies = formResult.cookies
      }
      if (formResult?.nextUrl) {
        currentUrl = formResult.nextUrl
        continue
      }
      break
    } catch (error) {
      const code = extractCodeFromError(error, currentUrl, redirectUri)
      if (code) {
        return code
      }
      if (isConnectionError(error)) {
        break
      }
      throw error
    }
  }
  return null
}
