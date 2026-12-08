import type { AxiosInstance } from 'axios'
import type { Logger, LoginFlowData, RecoveryProof } from '../../../../contracts'
import { noopLogger } from '../../../../contracts'
import type { TempMail } from '../../../../tempmail'
import { mergeCookies } from '../../../shared/cookie'
import { followRedirects } from '../../../shared/http'
import { pollOtcFromTempMail } from '../../../shared/otc-reader'
import { isAutoSubmitForm } from '../../login/steps/auto-submit'
import { isServerDataKmsi, settleServerDataKmsi } from '../../login/steps/kmsi'

const KMSI_HOP_LIMIT = 12
const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

interface ServerDataParsed {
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

function parseSaServerData(html: string): ServerDataParsed | null {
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

function parseUrlPostQuery(urlPost: string): {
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

function extractFormInputsFromHtml(html: string): Record<string, string> {
  const inputs: Record<string, string> = {}
  const re = /<input[^>]+name=["']([^"']+)["'][^>]+value=["']([^"']*)["']/gi
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    if (m[1]) {
      inputs[m[1]] = m[2] ?? ''
    }
  }
  return inputs
}

/**
 * Follow JavaScript auto-submit interstitials (including ServerData KMSI pages)
 * until reaching a non-auto-submitting page.
 */
async function settleInterstitials(
  client: AxiosInstance,
  start: { html: string; url: string; cookies: string },
): Promise<{ html: string; url: string; cookies: string }> {
  let { html, url, cookies } = start
  for (let hop = 0; hop < KMSI_HOP_LIMIT; hop++) {
    if (isServerDataKmsi(html)) {
      const kmsi = await settleServerDataKmsi(client, html, cookies)
      cookies = kmsi.cookies
      if (kmsi.isSuccess && kmsi.redirectUrl) {
        const followed = await followRedirects(client, kmsi.redirectUrl, cookies)
        cookies = followed.cookies
        html = followed.html
        url = followed.finalUrl
        continue
      }
      break
    }

    const formAction = html.match(/<form[^>]+action=["']([^"']+)["']/i)?.[1]
    if (!formAction || !isAutoSubmitForm(html)) {
      break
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
    cookies = mergeCookies(cookies, resp)
    if (resp.status >= 300 && resp.status < 400 && resp.headers.location) {
      const loc = resp.headers.location as string
      const abs = loc.startsWith('http') ? loc : new URL(loc, target).toString()
      const followed = await followRedirects(client, abs, cookies)
      cookies = followed.cookies
      html = followed.html
      url = followed.finalUrl
    } else {
      html = typeof resp.data === 'string' ? resp.data : ''
      url = target
    }
  }
  return { html, url, cookies }
}

/**
 * Perform Step-Up Authentication (SA Verify) for sensitive account.live.com pages.
 * Skips immediately when the session is already trusted (`apiCanary` present).
 */
export async function saVerify(input: SaVerifyInput): Promise<SaVerifyResult> {
  const logger = input.logger ?? noopLogger
  const { client, targetUrl, email, recoveryEmail, tempMail } = input
  const recoveryDomain = recoveryEmail.split('@')[1]?.toLowerCase() || ''
  let cookies = input.cookies

  const tfa = await followRedirects(client, targetUrl, cookies)
  cookies = tfa.cookies

  const entry = await settleInterstitials(client, {
    html: tfa.html,
    url: tfa.finalUrl,
    cookies,
  })
  const pageHtml = entry.html
  const landedUrl = entry.url
  cookies = entry.cookies

  const lowerUrl = landedUrl.toLowerCase()
  const isOnAccount
    = lowerUrl.includes('account.live.com/proofs') || lowerUrl.includes('account.live.com/password')
  if (isOnAccount && pageHtml.includes('"apiCanary"')) {
    return { finalHtml: pageHtml, finalUrl: landedUrl, finalCookies: cookies, skipped: true }
  }

  const serverData = parseSaServerData(pageHtml)
  if (!serverData) {
    const title = pageHtml.match(/<title>([^<]{0,80})<\/title>/i)?.[1]?.trim()
    const hasCaptcha = /humanCaptcha|hipform/i.test(pageHtml)
    throw new Error(
      `SaVerify: failed to parse ServerData from step-up page (url=${landedUrl}, `
        + `title="${title ?? '?'}"${hasCaptcha ? ', CAPTCHA present' : ''})`,
    )
  }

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
  const proof: RecoveryProof = {
    type: matched.type,
    display: matched.display,
    data: matched.data,
    isDefault: Boolean(matched.isSADef),
  }
  const loginData: LoginFlowData = {
    flowToken: serverData.sFT,
    uaid: serverData.sUnauthSessionID,
    opId: urlPostInfo.opId,
    contextId: urlPostInfo.contextId,
    bk: urlPostInfo.bk,
    cookies,
    urlPost: serverData.urlPost,
  }

  const otcReqBody = new URLSearchParams({
    login: email,
    flowtoken: loginData.flowToken,
    purpose: 'eOTT_OneTimePassword',
    channel: 'Email',
    ChallengeViewSupported: '1',
    UIMode: '11',
    ProofConfirmation: recoveryEmail,
    uaid: loginData.uaid,
    AltEmailE: proof.data,
  })
  const otcReqResp = await client.post(
    'https://login.live.com/GetOneTimeCode.srf?mkt=en-US&id=38936',
    otcReqBody.toString(),
    {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: 'https://login.live.com/',
        Cookie: cookies,
      },
      validateStatus: (s: number) => s < 500,
      responseType: 'json',
    },
  )
  cookies = mergeCookies(cookies, otcReqResp)
  const otcReqData = otcReqResp.data as { State?: number; FlowToken?: string; ErrorHR?: string }
  if (otcReqData?.State !== 201) {
    throw new Error(
      `SaVerify: GetOneTimeCode rejected (State=${otcReqData?.State}, ErrorHR=${otcReqData?.ErrorHR || '-'})`,
    )
  }
  if (otcReqData.FlowToken) {
    loginData.flowToken = otcReqData.FlowToken
  }

  const saOtc = await pollOtcFromTempMail(tempMail, recoveryEmail, {
    lengths: [6, 7],
    maxRetry: 12,
    delayMs: 5000,
    preWaitMs: 8000,
  })
  if (!saOtc) {
    const site = await tempMail.detectSite(recoveryEmail).catch(() => undefined)
    const reason = site
      ? `recovery ${recoveryEmail} (provider ${site}) did not receive OTC after retries`
      : `recovery ${recoveryEmail} is not supported by TempMail for step-up OTC retrieval`
    throw new Error(`SaVerify: ${reason}`)
  }

  const otcSubmitForm = new URLSearchParams({
    SentProofIDE: proof.data,
    GeneralVerify: 'false',
    PPFT: loginData.flowToken,
    canary: '',
    sacxt: String(serverData.iSAContext ?? 0),
    hpgrequestid: '',
    hideSmsInMfaProofs: 'false',
    type: '18',
    login: email,
    infoPageShown: '0',
    ProofConfirmation: recoveryEmail,
    otc: saOtc,
  })
  let curResp = await client.post(serverData.urlPost, otcSubmitForm.toString(), {
    headers: {
      Accept: HTML_ACCEPT,
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://login.live.com',
      Referer: 'https://login.live.com/',
      Cookie: cookies,
    },
    responseType: 'text',
    maxRedirects: 0,
    validateStatus: (s: number) => s < 400,
  })
  cookies = mergeCookies(cookies, curResp)

  let redirectAfterTfa = ''
  let curUrl = serverData.urlPost
  let kmsiSent = false

  for (let hop = 0; hop < KMSI_HOP_LIMIT; hop++) {
    if (curResp.status >= 300 && curResp.status < 400 && curResp.headers.location) {
      const loc = curResp.headers.location as string
      const absUrl = loc.startsWith('http') ? loc : new URL(loc, curUrl).toString()
      if (!absUrl.includes('login.live.com')) {
        redirectAfterTfa = absUrl
        break
      }
      curUrl = absUrl
      curResp = await client.get(absUrl, {
        headers: { Accept: HTML_ACCEPT, Cookie: cookies },
        responseType: 'text',
        maxRedirects: 0,
        validateStatus: (s: number) => s < 400,
      })
      cookies = mergeCookies(cookies, curResp)
      continue
    }

    const html = typeof curResp.data === 'string' ? curResp.data : ''

    if (!kmsiSent && (html.toLowerCase().includes('kmsi') || html.includes('Stay signed in'))) {
      const ft
        = html.match(/name=["']PPFT["'][^>]+value=["']([^"']+)["']/i)?.[1] || loginData.flowToken
      const upUrl
        = html.match(/<form[^>]+action=["']([^"']+)["']/i)?.[1]
          || `/ppsecure/post.srf?mkt=en-US&uaid=${loginData.uaid}&pid=0&opid=${loginData.opId}`
      curResp = await client.post(
        upUrl.startsWith('http') ? upUrl : `https://login.live.com${upUrl}`,
        new URLSearchParams({
          PPFT: ft,
          canary: '',
          LoginOptions: '1',
          type: '28',
          hpgrequestid: '',
          ctx: '',
        }).toString(),
        {
          headers: {
            Accept: HTML_ACCEPT,
            'Content-Type': 'application/x-www-form-urlencoded',
            Origin: 'https://login.live.com',
            Referer: 'https://login.live.com/ppsecure/post.srf',
            Cookie: cookies,
          },
          responseType: 'text',
          maxRedirects: 0,
          validateStatus: (s: number) => s < 400,
        },
      )
      cookies = mergeCookies(cookies, curResp)
      kmsiSent = true
      continue
    }

    const formAction = html.match(/<form[^>]+action=["']([^"']+)["']/i)?.[1]
    if (formAction && isAutoSubmitForm(html)) {
      const inputs = extractFormInputsFromHtml(html)
      const target
        = formAction.startsWith('http') ? formAction : new URL(formAction, curUrl).toString()
      curResp = await client.post(target, new URLSearchParams(inputs).toString(), {
        headers: {
          Accept: HTML_ACCEPT,
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: cookies,
        },
        responseType: 'text',
        maxRedirects: 0,
        validateStatus: (s: number) => s < 400,
      })
      cookies = mergeCookies(cookies, curResp)
      curUrl = target
      continue
    }

    break
  }

  const startUrl = redirectAfterTfa.startsWith('http') ? redirectAfterTfa : targetUrl
  const followed = await followRedirects(client, startUrl, cookies)
  const final = await settleInterstitials(client, {
    html: followed.html,
    url: followed.finalUrl,
    cookies: followed.cookies,
  })

  if (/[?&]wp=SA_/i.test(final.url) && parseSaServerData(final.html)) {
    const title = final.html.match(/<title>([^<]{0,80})<\/title>/i)?.[1]?.trim()
    const isProofUp
      = /Help us protect/i.test(final.html) || /urlSkipSA\\?":\\?""|"urlSkipSA":""/.test(final.html)
    throw new Error(
      `SaVerify: step-up loop detected after OTC submission (title="${title ?? '?'}"`
        + `${isProofUp ? ', mandatory proof-up / empty urlSkipSA' : ''}). `
        + 'Account requires interactive security proof-up via browser.',
    )
  }

  logger.info('[saVerify] done', { email, skipped: false, finalUrl: final.url })

  return {
    finalHtml: final.html,
    finalUrl: final.url,
    finalCookies: final.cookies,
    skipped: false,
  }
}
