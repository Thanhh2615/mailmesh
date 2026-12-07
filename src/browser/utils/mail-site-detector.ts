import type {
  CheckSiteDomainPayload,
  RecoveryMailCheckResult,
} from '../../contracts/browser'
import type { TempMailProvider } from '../../contracts'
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

async function detectBuiltInProviderMatch(
  ctx: BrowserUtilActionContext,
  mail: string,
  domain: string,
  remainingRetries: number,
): Promise<RecoveryMailCheckResult | undefined> {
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

  const logFailure = (provider: string, reason: unknown): void => {
    ctx.logger.warn(`[checkMailTempContainsSite] Detection list domain ${provider} failed`, {
      mail,
      remainingRetries,
      message: String(reason),
    })
  }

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
      logFailure(name, res.reason)
    }
  }

  const inboxesList = inboxesR.status === 'fulfilled' ? inboxesR.value : []
  const fviaList = fviainboxesR.status === 'fulfilled' ? fviainboxesR.value : undefined
  const mailTmList = mailTmR.status === 'fulfilled' ? mailTmR.value : undefined
  const smvList = smvmailR.status === 'fulfilled' ? smvmailR.value : []
  const guerrillaList = guerrillaR.status === 'fulfilled' ? guerrillaR.value : []
  const moaktList = moaktR.status === 'fulfilled' ? moaktR.value : []
  const emailFakeList = emailFakeR.status === 'fulfilled' ? emailFakeR.value : []

  if (inboxesList.map((d) => d.qdn).includes(domain)) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.INBOXES)
  }
  if (fviaList?.result?.some((d) => d.trim().toLowerCase() === domain)) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.FVIAINBOXES)
  }
  if (mailTmList?.['hydra:member']?.map((mo) => mo.domain).includes(domain)) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.MAIL_TM)
  }
  if (smvList.includes(domain)) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.SMVMAIL)
  }
  if (guerrillaList.includes(domain)) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.GUERRILLA)
  }
  if (moaktList.includes(domain)) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.MOAKT)
  }
  if (emailFakeList.includes(domain)) {
    return buildMatchResult(mail, TEMP_MAIL_SITES.EMAILFAKE)
  }
  return undefined
}

async function listProviderDomainsNormalized(
  ctx: BrowserUtilActionContext,
  provider: TempMailProvider,
  mail: string,
): Promise<string[]> {
  try {
    const domains = await provider.listDomains()
    return domains
      .filter((d): d is string => typeof d === 'string')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean)
  } catch (error) {
    ctx.logger.debug('[checkMailTempContainsSite] Custom provider listDomains failed', {
      site: provider.site,
      mail,
      message: String(error),
    })
    return []
  }
}

async function detectCustomProviderMatch(
  ctx: BrowserUtilActionContext,
  mail: string,
  domain: string,
): Promise<RecoveryMailCheckResult | undefined> {
  const customProviders = ctx.tempMail.getCustomProviders?.() ?? []
  for (const provider of customProviders) {
    const domains = await listProviderDomainsNormalized(ctx, provider, mail)
    if (domains.includes(domain)) {
      return buildMatchResult(mail, provider.site)
    }
  }
  return undefined
}

async function tryDetectSiteOnce(
  ctx: BrowserUtilActionContext,
  mail: string,
  targetDomain: string,
  remainingRetries: number,
): Promise<RecoveryMailCheckResult | undefined> {
  try {
    const customMatch = await detectCustomProviderMatch(ctx, mail, targetDomain)
    if (customMatch) {
      return customMatch
    }
    return await detectBuiltInProviderMatch(ctx, mail, targetDomain, remainingRetries)
  } catch (error) {
    ctx.logger.warn('[checkMailTempContainsSite] Detection failed', {
      mail,
      remainingRetries,
      message: String(error),
    })
    return undefined
  }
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
    const matched = await tryDetectSiteOnce(ctx, mail, targetDomain, maxRetries)
    if (matched) {
      return matched
    }

    await delay(randomInt(5000, 15000))
  }

  return undefined
}
