import type { AddProofResult, DeleteProofResult } from '../../../../contracts'
import type { MailMeshContext } from '../../../context'
import { followRedirects } from '../../../shared/http'
import { pollOtcFromTempMail } from '../../../shared/otc-reader'
import { saVerify } from './sa-verify'

export interface ProofsPageData {
  canary: string
  tcxt: string
  proofUaid: string
  hpgid: string
  scid: string
  uiflvr: string
  market: string
  sendOttApiId: string
  addProofApiId: string
  deleteProofApiId: string
  emailProofs: Array<{ displayProofId: string; proofId: string; proofType: string }>
  finalUrl: string
  cookies: string
}

function decodeJsonU(s: string): string {
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) =>
    String.fromCharCode(Number.parseInt(h, 16)),
  )
}

function parseProofsPage(html: string, finalUrl: string, cookies: string): ProofsPageData {
  const canaryRaw = html.match(/"apiCanary":"((?:[^"\\]|\\.)+)"/)?.[1]
  const tcxtRaw = html.match(/"tcxt":"((?:[^"\\]|\\.)+)"/)?.[1]
  if (!canaryRaw) {
    const title = html.match(/<title>([^<]{0,80})<\/title>/i)?.[1]?.trim()
    throw new Error(
      `proofs_page_not_trusted: proofs page missing apiCanary (SA Verify did not trust session). `
        + `url=${finalUrl}, title="${title ?? '?'}"`,
    )
  }
  if (!tcxtRaw) {
    throw new Error('proofs_page_missing_tcxt: proofs page missing tcxt')
  }

  const sendOttApiId = html.match(/"sendOtt"\s*:\s*\{[^}]*?"apiId"\s*:\s*(\d+)/)?.[1] || '200308'
  const addProofApiId = html.match(/"addProof"\s*:\s*\{[^}]*?"apiId"\s*:\s*(\d+)/)?.[1] || '200449'
  const deleteProofApiId
    = html.match(/"deleteProof"\s*:\s*\{[^}]*?"apiId"\s*:\s*(\d+)/)?.[1] || '201035'

  const emailProofsMatch = html.match(/"emailProofs":(\[(?:\{[^[\]]*\})*\])/)?.[1]
  const emailProofs = emailProofsMatch
    ? (JSON.parse(emailProofsMatch) as Array<{
        displayProofId: string
        proofId: string
        proofType: string
      }>)
    : []

  return {
    canary: decodeJsonU(canaryRaw),
    tcxt: decodeJsonU(tcxtRaw),
    proofUaid: html.match(/"uaid":"([0-9a-f]{32})"/i)?.[1] || '',
    hpgid: html.match(/"hpgid":\s*(\d+)/)?.[1] || '201030',
    scid: html.match(/"scid":\s*(\d+)/)?.[1] || '100109',
    uiflvr: html.match(/"uiflvr":\s*(\d+)/)?.[1] || '1001',
    market: html.match(/"mkt":"([^"]+)"/)?.[1] || 'en-US',
    sendOttApiId,
    addProofApiId,
    deleteProofApiId,
    emailProofs,
    finalUrl,
    cookies,
  }
}

function buildProofsApiHeaders(p: ProofsPageData): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
    Origin: 'https://account.live.com',
    Referer: p.finalUrl,
    canary: p.canary,
    hpgid: p.hpgid,
    scid: p.scid,
    uiflvr: p.uiflvr,
    uaid: p.proofUaid,
    tcxt: p.tcxt,
    'client-request-id': p.proofUaid,
    'x-ms-correlation-id': p.proofUaid,
    'x-ms-apiVersion': '3',
    'x-ms-apiTransport': 'fetch',
    Cookie: p.cookies,
  }
}

function parseProofErrorCode(bodyText: string): string | undefined {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { code?: string; message?: string } }
    if (parsed?.error?.code) {
      return `${parsed.error.code}: ${parsed.error.message || ''}`.trim()
    }
  } catch {
    // Non-JSON response body
  }
  return undefined
}

function isProofUpPage(html: string): boolean {
  return /Help us protect your account|"hpgid":\s*17\b|Add security info|keep your account secure/i.test(
    html,
  )
}

async function trySkipProofUp(
  ctx: MailMeshContext,
  html: string,
  cookies: string,
): Promise<{ html: string; finalUrl: string; cookies: string } | null> {
  const skipUrl
    = html.match(/"urlSkipSA":"(https?:[^"]+)"/)?.[1] || html.match(/"urlSkip":"(https?:[^"]+)"/)?.[1]
  if (!skipUrl) {
    return null
  }
  const decoded = skipUrl.replace(/\\u002[fF]/g, '/').replace(/\\\//g, '/')
  ctx.logger.info('[proofs] skipping optional proof-up interstitial via urlSkip', {
    skipUrl: decoded,
  })
  const r = await followRedirects(ctx.client, decoded, cookies)
  return { html: r.html, finalUrl: r.finalUrl, cookies: r.cookies }
}

export async function fetchProofsPage(
  ctx: MailMeshContext,
  recoveryEmail: string,
): Promise<ProofsPageData> {
  const v = await saVerify({
    client: ctx.client,
    targetUrl: ctx.endpoints.removeMailRecovery,
    email: ctx.email,
    recoveryEmail,
    cookies: ctx.cookies,
    tempMail: ctx.tempMail,
    logger: ctx.logger,
  })

  let { finalHtml, finalUrl, finalCookies } = v
  if (isProofUpPage(finalHtml)) {
    const skipped = await trySkipProofUp(ctx, finalHtml, finalCookies)
    if (!skipped) {
      throw new Error(
        'proof_up_required: Microsoft requires interactive proof-up ("Help us protect your account") with empty urlSkip',
      )
    }
    finalHtml = skipped.html
    finalUrl = skipped.finalUrl
    finalCookies = skipped.cookies
  }

  ctx.cookies = finalCookies
  return parseProofsPage(finalHtml, finalUrl, finalCookies)
}

export async function addProofFlow(
  ctx: MailMeshContext,
  recoveryEmail: string,
  newRecoveryEmail: string,
  otc?: { maxRetry?: number; delayMs?: number; preWaitMs?: number },
): Promise<AddProofResult> {
  ctx.logger.info('[addProofFlow] Started', { email: ctx.email, newRecoveryEmail })
  try {
    const page = await fetchProofsPage(ctx, recoveryEmail)

    if (
      page.emailProofs.some(
        (p) => p.displayProofId.toLowerCase() === newRecoveryEmail.toLowerCase(),
      )
    ) {
      return { isSuccess: false, message: `${newRecoveryEmail} is already attached as a proof` }
    }

    const headers = buildProofsApiHeaders(page)
    const sendOttResp = await ctx.client.post(
      'https://account.live.com/API/Proofs/SendOtt',
      JSON.stringify({
        channel: 'Email',
        action: 'VerifyNewProof',
        cxt: 'MP',
        proofId: newRecoveryEmail,
        proofName: newRecoveryEmail,
        proofType: 'email',
      }),
      {
        headers: { ...headers, hpgact: page.sendOttApiId },
        responseType: 'text',
        validateStatus: (s: number) => s < 500,
      },
    )
    const sendOttText
      = typeof sendOttResp.data === 'string' ? sendOttResp.data : JSON.stringify(sendOttResp.data)
    const sendOttErr = parseProofErrorCode(sendOttText)
    if (sendOttErr) {
      return { isSuccess: false, message: `SendOtt rejected — ${sendOttErr}`, rawBody: sendOttText }
    }
    if (sendOttResp.status !== 200) {
      return {
        isSuccess: false,
        message: `SendOtt unexpected status ${sendOttResp.status}`,
        rawBody: sendOttText,
      }
    }

    const otcCode = await pollOtcFromTempMail(ctx.tempMail, newRecoveryEmail, {
      lengths: [6],
      maxRetry: otc?.maxRetry ?? 12,
      delayMs: otc?.delayMs ?? 5000,
      preWaitMs: otc?.preWaitMs ?? 6000,
    })
    if (!otcCode) {
      const site = await ctx.tempMail.detectSite(newRecoveryEmail).catch(() => undefined)
      return {
        isSuccess: false,
        message: site
          ? `add_proof_otc_unreadable: SendOtt succeeded but OTC could not be read from ${newRecoveryEmail} (provider ${site})`
          : `add_proof_recovery_unsupported: recovery ${newRecoveryEmail} is not supported by TempMail`,
      }
    }

    const addResp = await ctx.client.post(
      'https://account.live.com/API/Proofs/AddProof',
      JSON.stringify({
        proofType: 'email',
        oneTimeToken: otcCode,
        proofProperties: {
          idPii: newRecoveryEmail,
          namePii: newRecoveryEmail,
          market: page.market,
          phoneCountry: null,
          phoneCountryCode: null,
        },
      }),
      {
        headers: { ...headers, hpgact: page.addProofApiId },
        responseType: 'text',
        validateStatus: (s: number) => s < 500,
      },
    )
    const addText = typeof addResp.data === 'string' ? addResp.data : JSON.stringify(addResp.data)
    if (addResp.status !== 200) {
      return {
        isSuccess: false,
        message: `AddProof unexpected status ${addResp.status}`,
        rawBody: addText,
      }
    }
    const addErr = parseProofErrorCode(addText)
    if (addErr) {
      return { isSuccess: false, message: `AddProof rejected — ${addErr}`, rawBody: addText }
    }

    return {
      isSuccess: true,
      message: `Added ${newRecoveryEmail} as recovery proof`,
      addedEmail: newRecoveryEmail,
      rawBody: addText,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    ctx.logger.warn('[addProofFlow] Failed', { message })
    return { isSuccess: false, message }
  }
}

export async function deleteProofFlow(
  ctx: MailMeshContext,
  recoveryEmail: string,
  targetEmail: string,
): Promise<DeleteProofResult> {
  ctx.logger.info('[deleteProofFlow] Started', { email: ctx.email, targetEmail })
  try {
    const page = await fetchProofsPage(ctx, recoveryEmail)

    const target = page.emailProofs.find(
      (p) => p.displayProofId.toLowerCase() === targetEmail.toLowerCase(),
    )
    if (!target) {
      const have = page.emailProofs.map((p) => p.displayProofId).join(', ') || 'empty'
      return {
        isSuccess: false,
        message:
          `delete_proof_not_found: proof '${targetEmail}' not found on account. `
          + `Current email proofs: ${have}`,
      }
    }

    const headers = buildProofsApiHeaders(page)
    const resp = await ctx.client.post(
      'https://account.live.com/API/Proofs/DeleteProof',
      JSON.stringify({
        proofId: target.proofId,
        proofType: target.proofType,
        displayProofId: target.displayProofId,
      }),
      {
        headers: { ...headers, hpgact: page.deleteProofApiId },
        responseType: 'text',
        validateStatus: (s: number) => s < 500,
      },
    )
    const bodyText = typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data)
    if (resp.status !== 200) {
      return {
        isSuccess: false,
        message: `DeleteProof unexpected status ${resp.status}`,
        rawBody: bodyText,
      }
    }
    const errCode = parseProofErrorCode(bodyText)
    if (errCode) {
      const meaning = errCode.startsWith('1273')
        ? 'lastRemainingProofError — cannot delete the last remaining proof'
        : `business error ${errCode}`
      return {
        isSuccess: false,
        message: `DeleteProof rejected — ${meaning}`,
        errorCode: errCode,
        rawBody: bodyText,
      }
    }

    return {
      isSuccess: true,
      message: `Deleted proof ${targetEmail}`,
      deletedEmail: targetEmail,
      rawBody: bodyText,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    ctx.logger.warn('[deleteProofFlow] Failed', { message })
    return { isSuccess: false, message }
  }
}
