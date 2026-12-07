import type { AxiosInstance } from 'axios'
import type { Logger, LoginFlowData, RecoveryProof } from '../../../../../contracts'
import { noopLogger } from '../../../../../contracts'
import type { TempMail } from '../../../../../tempmail'
import { mergeCookies } from '../../../../shared/cookie'
import { followRedirects } from '../../../../shared/http'
import { isAutoSubmitForm } from '../../../login/steps/auto-submit'
import { isServerDataKmsi, settleServerDataKmsi } from '../../../login/steps/kmsi'

export const KMSI_HOP_LIMIT = 12
export const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

export interface ServerDataParsed {
  sFT: string
  sUnauthSessionID: string
  urlPost: string
  iSAContext?: number | undefined
  arrUserProofs: Array<{
    type: number
    display: string
    data: string
    isSADef?: boolean | undefined
  }>
}

export interface SaVerifyInput {
  client: AxiosInstance
  targetUrl: string
  email: string
  recoveryEmail: string
  cookies: string
  tempMail: TempMail
  logger?: Logger | undefined
}

export interface SaVerifyResult {
  finalHtml: string
  finalUrl: string
  finalCookies: string
  skipped: boolean
}

export function parseSaServerData(html: string): ServerDataParsed | null {
  const m = html.match(/var ServerData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/)
  if (!m?.[1]) {
    return null
  }
  try {
    return JSON.parse(m[1]) as ServerDataParsed
  } catch {
    return null
  }
}

export function parseUrlPostQuery(urlPost: string): {
  opId: string
  contextId: string
  bk: string
  uaid: string
} {
  try {
    const url = new URL(urlPost)
    return {
      opId: url.searchParams.get('opid') || '',
      contextId: url.searchParams.get('contextid') || '',
      bk: url.searchParams.get('bk') || '',
      uaid: url.searchParams.get('uaid') || '',
    }
  } catch {
    return { opId: '', contextId: '', bk: '', uaid: '' }
  }
}

export function extractFormInputsFromHtml(html: string): Record<string, string> {
  const inputs: Record<string, string> = {}
  const re = /<input[^>]+name=["']([^"']+)["'][^>]+value=["']([^"']*)["']/gi
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    if (m[1]) {
      inputs[m[1]] = m[2] ?? ''
    }
  }
  return inputs
}

async function settleServerDataKmsiHop(
  client: AxiosInstance,
  html: string,
  url: string,
  cookies: string,
): Promise<{ settled: boolean; html: string; url: string; cookies: string }> {
  const kmsi = await settleServerDataKmsi(client, html, cookies)
  if (!kmsi.isSuccess || !kmsi.redirectUrl) {
    return { settled: true, html, url, cookies: kmsi.cookies }
  }
  const followed = await followRedirects(client, kmsi.redirectUrl, kmsi.cookies)
  return {
    settled: false,
    html: followed.html,
    url: followed.finalUrl,
    cookies: followed.cookies,
  }
}

async function stepInterstitialHop(
  client: AxiosInstance,
  html: string,
  url: string,
  cookies: string,
): Promise<{ settled: boolean; html: string; url: string; cookies: string }> {
  if (isServerDataKmsi(html)) {
    return settleServerDataKmsiHop(client, html, url, cookies)
  }

  const formAction = html.match(/<form[^>]+action=["']([^"']+)["']/i)?.[1]
  if (!formAction || !isAutoSubmitForm(html)) {
    return { settled: true, html, url, cookies }
  }

  const inputs = extractFormInputsFromHtml(html)
  const target = formAction.startsWith('http') ? formAction : new URL(formAction, url).toString()
  const resp = await client.post(target, new URLSearchParams(inputs).toString(), {
    headers: {
      Accept: HTML_ACCEPT,
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookies,
    },
    responseType: 'text',
    maxRedirects: 0,
    validateStatus: (s: number) => s < 400,
  })
  const nextCookies = mergeCookies(cookies, resp)
  if (resp.status >= 300 && resp.status < 400 && resp.headers.location) {
    const loc = resp.headers.location as string
    const abs = loc.startsWith('http') ? loc : new URL(loc, target).toString()
    const followed = await followRedirects(client, abs, nextCookies)
    return {
      settled: false,
      html: followed.html,
      url: followed.finalUrl,
      cookies: followed.cookies,
    }
  }
  return {
    settled: false,
    html: typeof resp.data === 'string' ? resp.data : '',
    url: target,
    cookies: nextCookies,
  }
}

export async function settleInterstitials(
  client: AxiosInstance,
  start: { html: string; url: string; cookies: string },
): Promise<{ html: string; url: string; cookies: string }> {
  let { html, url, cookies } = start

  for (let hop = 0; hop < KMSI_HOP_LIMIT; hop++) {
    const next = await stepInterstitialHop(client, html, url, cookies)
    cookies = next.cookies
    if (next.settled) {
      break
    }
    html = next.html
    url = next.url
  }

  return { html, url, cookies }
}

export function selectSaRecoveryProof(
  serverData: ServerDataParsed,
  recoveryEmail: string,
  cookies: string,
  logger: Logger = noopLogger,
): { proof: RecoveryProof; loginData: ILoginFlowData } {
  const recoveryDomain = recoveryEmail.split('@')[1]?.toLowerCase() || ''
  const proofs = serverData.arrUserProofs ?? []
  const matched
    = proofs.find((p) => p.type === 1 && p.display.toLowerCase().includes(recoveryDomain))
      || proofs.find((p) => p.type === 1)

  if (!matched) {
    const nonEmail = proofs.filter((p) => p.type !== 1)
    if (nonEmail.length > 0) {
      throw new Error(
        `SaVerify: account has no email proof, only non-email proofs (${nonEmail.map((p) => `type${p.type}:${p.display}`).join(', ')}) `
          + '— likely SMS/phone verification, unsupported over HTTP',
      )
    }
    throw new Error(
      `SaVerify: account has no proofs for step-up (is recovery ${recoveryEmail} still attached?)`,
    )
  }

  if (!matched.display.toLowerCase().includes(recoveryDomain)) {
    logger.warn('[saVerify] matched proof domain differs from recoveryEmail; OTC may go elsewhere', {
      recoveryEmail,
      matchedProof: matched.display,
    })
  }

  const urlPostInfo = parseUrlPostQuery(serverData.urlPost)
  return {
    proof: {
      type: matched.type,
      display: matched.display,
      data: matched.data,
      isDefault: Boolean(matched.isSADef),
    },
    loginData: {
      flowToken: serverData.sFT,
      uaid: serverData.sUnauthSessionID,
      opId: urlPostInfo.opId,
      contextId: urlPostInfo.contextId,
      bk: urlPostInfo.bk,
      cookies,
      urlPost: serverData.urlPost,
    },
  }
}

type ILoginFlowData = LoginFlowData
