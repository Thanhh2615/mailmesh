import type { AxiosInstance } from 'axios'
import type {
  ClientConnectionOptions,
  Logger,
  LoginFlowData,
  LoginStatus,
} from '../../../../contracts'
import { LOGIN_STATUS } from '../../../../contracts'
import { mergeCookies } from '../../../shared/cookie'

const MAX_FORM_DEPTH = 6
const MAX_REDIRECTS = 8
const ACCEPT_HTML = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

export interface AutoSubmitResult {
  status: LoginStatus
  message: string
  isSuccess: boolean
  cookies?: string | undefined
  redirectUrl?: string | undefined
}

export function isAutoSubmitForm(html: string): boolean {
  if (!html.includes('<form')) {
    return false
  }
  const hasAction = /<form[^>]*\saction=["'][^"']+["']/i.test(html)
  if (!hasAction) {
    return false
  }
  return (
    /onload\s*=\s*["'][^"']*submit/i.test(html)
    || /name=["']fmHF["']/i.test(html)
    || /DoSubmit\s*\(/i.test(html)
    || /document\.forms\[0\]\.submit\s*\(\)/i.test(html)
    || html.includes('privacynotice.account.microsoft.com')
  )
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

function extractFormAction(html: string): string | null {
  const match = html.match(/<form[^>]*\saction=["']([^"']+)["']/i)
  return match?.[1] ? decodeHtmlEntities(match[1]) : null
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

function resolveUrl(location: string, baseUrl: string): string {
  if (location.startsWith('http')) {
    return location
  }
  try {
    return `${new URL(baseUrl).origin}${location}`
  } catch {
    return location
  }
}

async function followRedirects(
  client: AxiosInstance,
  location: string,
  initialReferer: string,
  loginData: LoginFlowData,
  options?: ClientConnectionOptions,
): Promise<string> {
  let referer = initialReferer
  let url = resolveUrl(location, referer)
  let remaining = MAX_REDIRECTS

  while (url && remaining-- > 0) {
    const response = await client.get(url, {
      timeout: options?.timeout || 30000,
      headers: { Cookie: loginData.cookies || '', Accept: ACCEPT_HTML, Referer: referer },
      maxRedirects: 0,
      validateStatus: (status: number) => status < 400,
      responseType: 'text',
    })

    loginData.cookies = mergeCookies(loginData.cookies || '', response)

    if (response.status !== 302 && response.status !== 301) {
      break
    }
    const next = (response.headers.location as string | undefined) || ''
    if (!next) {
      break
    }
    referer = url
    url = resolveUrl(next, url)
  }

  return url
}

interface FormStepOutcome {
  done: boolean
  nextHtml?: string | undefined
  result?: AutoSubmitResult | undefined
  referer: string
}

async function stepAutoSubmitForm(
  client: AxiosInstance,
  currentHtml: string,
  referer: string,
  loginData: LoginFlowData,
  options?: ClientConnectionOptions,
): Promise<FormStepOutcome> {
  const action = extractFormAction(currentHtml)
  if (!action) {
    return { done: true, referer }
  }
  const inputs = extractFormInputs(currentHtml)
  const postUrl = resolveUrl(action, referer)

  const response = await client.post(postUrl, new URLSearchParams(inputs).toString(), {
    timeout: options?.timeout || 30000,
    headers: {
      Cookie: loginData.cookies || '',
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: ACCEPT_HTML,
      Referer: referer,
    },
    maxRedirects: 0,
    validateStatus: (status: number) => status < 400,
    responseType: 'text',
  })

  loginData.cookies = mergeCookies(loginData.cookies || '', response)

  if (response.status === 302 || response.status === 301) {
    const lastRedirectUrl = await followRedirects(
      client,
      (response.headers.location as string | undefined) || '',
      postUrl,
      loginData,
      options,
    )
    return {
      done: true,
      referer: postUrl,
      result: {
        status: LOGIN_STATUS.SUCCESS,
        message: 'Login successful (via interstitial form)',
        isSuccess: true,
        cookies: loginData.cookies,
        redirectUrl: lastRedirectUrl,
      },
    }
  }

  const nextHtml = typeof response.data === 'string' ? response.data : ''
  if (isAutoSubmitForm(nextHtml)) {
    return { done: false, nextHtml, referer: postUrl }
  }

  if (loginData.cookies) {
    return {
      done: true,
      referer: postUrl,
      result: {
        status: LOGIN_STATUS.SUCCESS,
        message: 'Login successful (interstitial settled)',
        isSuccess: true,
        cookies: loginData.cookies,
      },
    }
  }

  return {
    done: true,
    referer: postUrl,
    result: {
      status: LOGIN_STATUS.ERROR,
      message: 'Interstitial form did not establish a session',
      isSuccess: false,
    },
  }
}

async function runAutoSubmitLoop(
  client: AxiosInstance,
  html: string,
  loginData: LoginFlowData,
  options?: ClientConnectionOptions,
): Promise<AutoSubmitResult | null> {
  let currentHtml = html
  let referer = 'https://login.live.com/ppsecure/post.srf'

  for (let depth = 0; depth < MAX_FORM_DEPTH; depth++) {
    const outcome = await stepAutoSubmitForm(client, currentHtml, referer, loginData, options)
    referer = outcome.referer
    if (outcome.result) {
      return outcome.result
    }
    if (outcome.done || outcome.nextHtml === undefined) {
      return null
    }
    currentHtml = outcome.nextHtml
  }
  return null
}

export async function followAutoSubmitForm(
  client: AxiosInstance,
  logger: Logger,
  html: string,
  loginData: LoginFlowData,
  options?: ClientConnectionOptions,
): Promise<AutoSubmitResult> {
  const result: AutoSubmitResult = {
    status: LOGIN_STATUS.ERROR,
    message: '',
    isSuccess: false,
  }

  try {
    const loopResult = await runAutoSubmitLoop(client, html, loginData, options)
    if (loopResult) {
      return loopResult
    }
    result.message = 'Exceeded max interstitial form depth'
    return result
  } catch (error) {
    logger.warn('[followAutoSubmitForm] Failed', {
      message: error instanceof Error ? error.message : String(error),
    })
    result.message = error instanceof Error ? error.message : 'Unknown error'
    return result
  }
}
