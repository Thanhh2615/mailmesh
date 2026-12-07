import type { AxiosResponse } from 'axios'
import type { ClientConnectionOptions } from '../../../contracts'
import { REDIRECT_URI } from '../../../utils'
import type { StepContext } from '../../context'
import { mergeCookies } from '../../shared/cookie'
import {
  extractCodeFromError,
  extractCodeFromHtml,
  extractCodeFromUrl,
  extractFormInputs,
  type FormFollowResult,
  isConnectionError,
  isProofsInterrupt,
  isSuccessOrRedirect,
  resolveAuthorizeUrl,
} from './authorize-helpers'

export { extractCodeFromUrl, type FormFollowResult, isProofsInterrupt }

const MAX_REDIRECTS = 10
const MAX_FORM_DEPTH = 5
const ACCEPT_HTML = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

function parseRedirectStep(
  response: AxiosResponse,
  redirectUrl: string,
  redirectUri: string,
  cookies: string,
): { result?: FormFollowResult; nextUrl?: string; cookies: string } {
  if (response.status === 302 || response.status === 301) {
    const loc = (response.headers.location as string | undefined) || ''
    const locCode = extractCodeFromUrl(loc, redirectUri)
    return locCode
      ? { result: { code: locCode, cookies }, cookies }
      : { nextUrl: resolveAuthorizeUrl(loc, redirectUrl), cookies }
  }
  const html = typeof response.data === 'string' ? response.data : ''
  const htmlCode = extractCodeFromHtml(html)
  return {
    result: htmlCode ? { code: htmlCode, cookies } : { nextUrl: redirectUrl, cookies },
    cookies,
  }
}

async function stepRedirectHop(
  ctx: StepContext,
  redirectUrl: string,
  initialCookies: string,
  referer: string,
  redirectUri: string,
  options?: ClientConnectionOptions,
): Promise<{ result?: FormFollowResult; nextUrl?: string; cookies: string }> {
  let cookies = initialCookies
  try {
    const response = await ctx.client.get(redirectUrl, {
      timeout: options?.timeout || 30000,
      headers: { Cookie: cookies, Accept: ACCEPT_HTML, Referer: referer },
      maxRedirects: 0,
      validateStatus: isSuccessOrRedirect,
    })
    cookies = mergeCookies(cookies, response)
    return parseRedirectStep(response, redirectUrl, redirectUri, cookies)
  } catch (error) {
    const errCode = extractCodeFromError(error, redirectUrl, redirectUri)
    return { result: errCode ? { code: errCode, cookies } : { cookies }, cookies }
  }
}

async function followRedirectChain(
  ctx: StepContext,
  location: string,
  initialCookies: string,
  referer: string,
  options?: ClientConnectionOptions,
): Promise<FormFollowResult> {
  let cookies = initialCookies
  let redirectUrl = resolveAuthorizeUrl(location, referer)
  let remaining = MAX_REDIRECTS
  const redirectUri = ctx.oauth?.redirectUri ?? REDIRECT_URI

  while (remaining-- > 0) {
    const code = extractCodeFromUrl(redirectUrl, redirectUri)
    if (code) {
      return { code, cookies }
    }
    const hop = await stepRedirectHop(ctx, redirectUrl, cookies, referer, redirectUri, options)
    cookies = hop.cookies
    if (hop.result) {
      return hop.result
    }
    if (hop.nextUrl) {
      redirectUrl = hop.nextUrl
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
  const html = typeof response.data === 'string' ? response.data : ''
  const code = extractCodeFromHtml(html)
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

async function tryFollowForm(
  ctx: StepContext,
  html: string,
  cookies: string,
  referer: string,
  options?: ClientConnectionOptions,
): Promise<FormFollowResult | null> {
  const formAction = html.match(/action=["']([^"']+)["']/)?.[1]
  if (!formAction) {
    return null
  }
  return submitFormAndFollow(ctx, formAction, extractFormInputs(html), cookies, referer, options)
}

async function stepAuthorizePage(
  ctx: StepContext,
  currentUrl: string,
  initialCookies: string,
  options?: ClientConnectionOptions,
): Promise<{ code?: string; nextUrl?: string; cookies: string; stop?: boolean }> {
  const redirectUri = ctx.oauth?.redirectUri ?? REDIRECT_URI
  const response = await ctx.client.get(currentUrl, {
    timeout: options?.timeout || 30000,
    headers: { Cookie: initialCookies, Accept: ACCEPT_HTML, Referer: 'https://login.live.com/' },
    maxRedirects: 0,
    validateStatus: isSuccessOrRedirect,
  })
  let cookies = mergeCookies(initialCookies, response)

  if (response.status === 302 || response.status === 301) {
    const location = (response.headers.location as string | undefined) || ''
    const code = extractCodeFromUrl(location, redirectUri)
    if (code) {
      return { code, cookies }
    }
    if (location.match(/[?&]error=([^&]+)/)) {
      return { cookies, stop: true }
    }
    return { nextUrl: resolveAuthorizeUrl(location, currentUrl), cookies }
  }

  const html = typeof response.data === 'string' ? response.data : ''
  const htmlCode = extractCodeFromHtml(html)
  if (htmlCode) {
    return { code: htmlCode, cookies }
  }

  const formResult = await tryFollowForm(ctx, html, cookies, currentUrl, options)
  if (formResult?.code) {
    return { code: formResult.code, cookies }
  }
  if (formResult?.cookies) {
    cookies = formResult.cookies
  }
  if (formResult?.nextUrl) {
    return { nextUrl: formResult.nextUrl, cookies }
  }
  return { cookies, stop: true }
}

interface AuthorizeIterationOutcome {
  done: boolean
  code?: string | undefined
  nextUrl?: string | undefined
  cookies: string
}

async function executeAuthorizeIteration(
  ctx: StepContext,
  currentUrl: string,
  cookies: string,
  redirectUri: string,
  options?: ClientConnectionOptions,
): Promise<AuthorizeIterationOutcome> {
  try {
    const step = await stepAuthorizePage(ctx, currentUrl, cookies, options)
    if (step.code) {
      return { done: true, code: step.code, cookies: step.cookies }
    }
    if (step.nextUrl) {
      return { done: false, nextUrl: step.nextUrl, cookies: step.cookies }
    }
    return { done: true, cookies: step.cookies }
  } catch (error) {
    const code = extractCodeFromError(error, currentUrl, redirectUri)
    if (code) {
      return { done: true, code, cookies }
    }
    if (isConnectionError(error)) {
      return { done: true, cookies }
    }
    throw error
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
    const outcome = await executeAuthorizeIteration(ctx, currentUrl, cookies, redirectUri, options)
    cookies = outcome.cookies
    if (outcome.code) {
      return outcome.code
    }
    if (outcome.done || !outcome.nextUrl) {
      break
    }
    currentUrl = outcome.nextUrl
  }
  return null
}
