import type {
  CheckSiteDomainPayload,
  RecoveryMailCheckResult,
} from '../../contracts/browser'
import { TEMP_MAIL_SITES } from '../../contracts'
import { isFviainboxesKnownDomain } from '../../tempmail/fviainboxes'
import { delay, randomInt } from '../../utils'
import type { BrowserUtilActionContext } from './context'

function buildMatchResult(
  mail: string,
  site: RecoveryMailCheckResult['site'],
): RecoveryMailCheckResult {
  return { mail, active: false, site }
}

/**
 * Detect which temp mail provider a given email belongs to.
 * Matches exact domain against custom providers and all 7 built-in public providers.
 * Retries with randomized delay when no match is found.
 */
export async function checkMailTempContainsSite(
  ctx: BrowserUtilActionContext,
  { mail, maxRetries }: CheckSiteDomainPayload,
): Promise<RecoveryMailCheckResult | undefined> {
  const targetDomain = mail?.split('@')[1]?.trim().toLowerCase()
  if (!targetDomain) {
    return undefined
  }

  // Fast path: known emailfake domains avoid waiting on unrelated APIs
  if (
    targetDomain === 'cloneiostrau.org'
    || targetDomain === 'emailfake.com'
    || targetDomain.endsWith('.emailfake.com')
  ) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.EMAILFAKE)
  }

  // Fast path: known fviainboxes domains avoid timeouts from peer providers
  if (isFviainboxesKnownDomain(targetDomain)) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.FVIAINBOXES)
  }

  while (maxRetries-- > 0) {
    try {
      for (const provider of ctx.tempMail.getCustomProviders?.() ?? []) {
        const rawDomains = await provider.listDomains().catch((error) => {
          ctx.logger.debug('[checkMailTempContainsSite] Custom provider listDomains failed', {
            site: provider.site,
            mail,
            message: String(error),
          })
          return []
        })
        const domains = rawDomains
          .filter((d): d is string => typeof d === 'string')
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean)
        if (domains.includes(targetDomain)) {
          return buildMatchResult(mail, provider.site)
        }
      }

      const [inboxesR, fviainboxesR, mailTmR, smvmailR, guerrillaR, moaktR, emailFakeR]
        = await Promise.allSettled([
          ctx.tempMail.inboxes.listDomain(),
          ctx.tempMail.fviainboxes.listDomain(),
          ctx.tempMail.mailTm.listDomain(),
          ctx.tempMail.smvmail.listDomain(),
          ctx.tempMail.guerrilla.listDomain(),
          ctx.tempMail.moakt.listDomain(),
          ctx.tempMail.emailFake.listDomain(),
        ])

      const checks: Array<[string, PromiseSettledResult<unknown>]> = [
        ['inboxes', inboxesR],
        ['fviainboxes', fviainboxesR],
        ['mailTm', mailTmR],
        ['smvmail', smvmailR],
        ['guerrilla', guerrillaR],
        ['moakt', moaktR],
        ['emailFake', emailFakeR],
      ]
      for (const [name, res] of checks) {
        if (res.status === 'rejected') {
          ctx.logger.warn(`[checkMailTempContainsSite] Detection list domain ${name} failed`, {
            mail,
            remainingRetries: maxRetries,
            message: String(res.reason),
          })
        }
      }

      const inboxesList = inboxesR.status === 'fulfilled' ? inboxesR.value : []
      const fviaList = fviainboxesR.status === 'fulfilled' ? fviainboxesR.value : undefined
      const mailTmList = mailTmR.status === 'fulfilled' ? mailTmR.value : undefined
      const smvList = smvmailR.status === 'fulfilled' ? smvmailR.value : []
      const guerrillaList = guerrillaR.status === 'fulfilled' ? guerrillaR.value : []
      const moaktList = moaktR.status === 'fulfilled' ? moaktR.value : []
      const emailFakeList = emailFakeR.status === 'fulfilled' ? emailFakeR.value : []

      if (inboxesList.map((d) => d.qdn).includes(targetDomain)) {
        return buildMatchResult(mail, TEMP_MAIL_SITES.INBOXES)
      }
      if (fviaList?.result?.some((d) => d.trim().toLowerCase() === targetDomain)) {
        return buildMatchResult(mail, TEMP_MAIL_SITES.FVIAINBOXES)
      }
      if (mailTmList?.['hydra:member']?.map((mo) => mo.domain).includes(targetDomain)) {
        return buildMatchResult(mail, TEMP_MAIL_SITES.MAIL_TM)
      }
      if (smvList.includes(targetDomain)) {
        return buildMatchResult(mail, TEMP_MAIL_SITES.SMVMAIL)
      }
      if (guerrillaList.includes(targetDomain)) {
        return buildMatchResult(mail, TEMP_MAIL_SITES.GUERRILLA)
      }
      if (moaktList.includes(targetDomain)) {
        return buildMatchResult(mail, TEMP_MAIL_SITES.MOAKT)
      }
      if (emailFakeList.includes(targetDomain)) {
        return buildMatchResult(mail, TEMP_MAIL_SITES.EMAILFAKE)
      }
    } catch (error) {
      ctx.logger.warn('[checkMailTempContainsSite] Detection failed', {
        mail,
        remainingRetries: maxRetries,
        message: String(error),
      })
    }

    await delay(randomInt(5000, 15000))
  }

  return undefined
}
