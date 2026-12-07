import type { AxiosInstance, AxiosResponse } from 'axios'
import type { LoginFlowData, RecoveryProof } from '../../../../../contracts'
import type { TempMail } from '../../../../../tempmail'
import { mergeCookies } from '../../../../shared/cookie'
import { followRedirects } from '../../../../shared/http'
import { pollOtcFromTempMail } from '../../../../shared/otc-reader'
import { isAutoSubmitForm } from '../../../login/steps/auto-submit'
import {
  extractFormInputsFromHtml,
  HTML_ACCEPT,
  KMSI_HOP_LIMIT,
  parseSaServerData,
  type ServerDataParsed,
  settleInterstitials,
} from './select-proof'

export async function requestAndPollSaOtc(
  client: AxiosInstance,
  tempMail: TempMail,
  email: string,
  recoveryEmail: string,
  proof: RecoveryProof,
  loginData: LoginFlowData,
  initialCookies: string,
): Promise<{ otc: string; cookies: string }> {
  let cookies = initialCookies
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

  return { otc: saOtc, cookies }
}

async function postKmsiStep(
  client: AxiosInstance,
  html: string,
  loginData: LoginFlowData,
  cookies: string,
): Promise<AxiosResponse> {
  const ft = html.match(/name=["']PPFT["'][^>]+value=["']([^"']+)["']/i)?.[1] || loginData.flowToken
  const upUrl
    = html.match(/<form[^>]+action=["']([^"']+)["']/i)?.[1]
      || `/ppsecure/post.srf?mkt=en-US&uaid=${loginData.uaid}&pid=0&opid=${loginData.opId}`

  return client.post(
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
}

interface TfaHopResult {
  done: boolean
  redirectAfterTfa?: string
  curResp: AxiosResponse
  curUrl: string
  cookies: string
  kmsiSent: boolean
}

async function stepTfaRedirectHop(
  client: AxiosInstance,
  curResp: AxiosResponse,
  curUrl: string,
  cookies: string,
  loginData: LoginFlowData,
  kmsiSent: boolean,
): Promise<TfaHopResult> {
  if (curResp.status >= 300 && curResp.status < 400 && curResp.headers.location) {
    const loc = curResp.headers.location as string
    const absUrl = loc.startsWith('http') ? loc : new URL(loc, curUrl).toString()
    if (!absUrl.includes('login.live.com')) {
      return { done: true, redirectAfterTfa: absUrl, curResp, curUrl, cookies, kmsiSent }
    }
    const nextResp = await client.get(absUrl, {
      headers: { Accept: HTML_ACCEPT, Cookie: cookies },
      responseType: 'text',
      maxRedirects: 0,
      validateStatus: (s: number) => s < 400,
    })
    return {
      done: false,
      curResp: nextResp,
      curUrl: absUrl,
      cookies: mergeCookies(cookies, nextResp),
      kmsiSent,
    }
  }

  const html = typeof curResp.data === 'string' ? curResp.data : ''
  if (!kmsiSent && (html.toLowerCase().includes('kmsi') || html.includes('Stay signed in'))) {
    const nextResp = await postKmsiStep(client, html, loginData, cookies)
    return {
      done: false,
      curResp: nextResp,
      curUrl,
      cookies: mergeCookies(cookies, nextResp),
      kmsiSent: true,
    }
  }

  const formAction = html.match(/<form[^>]+action=["']([^"']+)["']/i)?.[1]
  if (!formAction || !isAutoSubmitForm(html)) {
    return { done: true, curResp, curUrl, cookies, kmsiSent }
  }

  const inputs = extractFormInputsFromHtml(html)
  const target = formAction.startsWith('http') ? formAction : new URL(formAction, curUrl).toString()
  const nextResp = await client.post(target, new URLSearchParams(inputs).toString(), {
    headers: {
      Accept: HTML_ACCEPT,
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookies,
    },
    responseType: 'text',
    maxRedirects: 0,
    validateStatus: (s: number) => s < 400,
  })
  return {
    done: false,
    curResp: nextResp,
    curUrl: target,
    cookies: mergeCookies(cookies, nextResp),
    kmsiSent,
  }
}

async function runTfaSettlingLoop(
  client: AxiosInstance,
  targetUrl: string,
  loginData: LoginFlowData,
  initialResp: AxiosResponse,
  initialUrl: string,
  initialCookies: string,
): Promise<{ redirectAfterTfa: string; cookies: string }> {
  let redirectAfterTfa = ''
  let curResp = initialResp
  let curUrl = initialUrl
  let cookies = initialCookies
  let kmsiSent = false

  for (let hop = 0; hop < KMSI_HOP_LIMIT; hop++) {
    const outcome = await stepTfaRedirectHop(client, curResp, curUrl, cookies, loginData, kmsiSent)
    curResp = outcome.curResp
    curUrl = outcome.curUrl
    cookies = outcome.cookies
    kmsiSent = outcome.kmsiSent
    if (outcome.redirectAfterTfa) {
      redirectAfterTfa = outcome.redirectAfterTfa
    }
    if (outcome.done) {
      break
    }
  }

  const startUrl = redirectAfterTfa.startsWith('http') ? redirectAfterTfa : targetUrl
  return { redirectAfterTfa: startUrl, cookies }
}

export async function submitSaOtcAndSettle(
  client: AxiosInstance,
  targetUrl: string,
  email: string,
  recoveryEmail: string,
  saOtc: string,
  serverData: ServerDataParsed,
  proof: RecoveryProof,
  loginData: LoginFlowData,
  initialCookies: string,
): Promise<{ finalHtml: string; finalUrl: string; finalCookies: string }> {
  let cookies = initialCookies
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

  const curResp = await client.post(serverData.urlPost, otcSubmitForm.toString(), {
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

  const settled = await runTfaSettlingLoop(
    client,
    targetUrl,
    loginData,
    curResp,
    serverData.urlPost,
    cookies,
  )
  const followed = await followRedirects(client, settled.redirectAfterTfa, settled.cookies)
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

  return {
    finalHtml: final.html,
    finalUrl: final.url,
    finalCookies: final.cookies,
  }
}
