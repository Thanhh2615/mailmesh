import { noopLogger } from '../../../../../contracts'
import { followRedirects } from '../../../../shared/http'
import {
  parseSaServerData,
  type SaVerifyInput,
  type SaVerifyResult,
  selectSaRecoveryProof,
  settleInterstitials,
} from './select-proof'
import { requestAndPollSaOtc, submitSaOtcAndSettle } from './submit-otc'

export type { SaVerifyInput, SaVerifyResult }

export async function saVerify(input: SaVerifyInput): Promise<SaVerifyResult> {
  const logger = input.logger ?? noopLogger
  const { client, targetUrl, email, recoveryEmail, tempMail } = input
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

  const { proof, loginData } = selectSaRecoveryProof(serverData, recoveryEmail, cookies, logger)
  const otcResult = await requestAndPollSaOtc(
    client,
    tempMail,
    email,
    recoveryEmail,
    proof,
    loginData,
    cookies,
  )

  const settled = await submitSaOtcAndSettle(
    client,
    targetUrl,
    email,
    recoveryEmail,
    otcResult.otc,
    serverData,
    proof,
    loginData,
    otcResult.cookies,
  )

  logger.info('[saVerify] done', { email, skipped: false, finalUrl: settled.finalUrl })

  return {
    finalHtml: settled.finalHtml,
    finalUrl: settled.finalUrl,
    finalCookies: settled.finalCookies,
    skipped: false,
  }
}
