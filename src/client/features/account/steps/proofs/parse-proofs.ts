import type { MailMeshContext } from '../../../../context'
import { followRedirects } from '../../../../shared/http'
import { saVerify } from '../sa-verify'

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

export function parseProofsPage(html: string, finalUrl: string, cookies: string): ProofsPageData {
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

export function buildProofsApiHeaders(p: ProofsPageData): Record<string, string> {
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

export function parseProofErrorCode(bodyText: string): string | undefined {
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
