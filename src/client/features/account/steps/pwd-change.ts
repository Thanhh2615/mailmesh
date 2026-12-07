import type { ChangePasswordResult } from '../../../../contracts'
import type { MailMeshContext } from '../../../context'
import { saVerify } from './sa-verify'

interface ChangePwdPageData {
  userTicket: string
  canary: string
  tcxt: string
  proofUaid: string
  hpgid: string
  scid: string
  uiflvr: string
  changePasswordApiId: string
  finalUrl: string
  cookies: string
}

function parseChangePwdPage(html: string, finalUrl: string, cookies: string): ChangePwdPageData {
  const decodeJsonU = (s: string): string =>
    s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) =>
      String.fromCharCode(Number.parseInt(h, 16)),
    )

  const userTicket
    = html.match(/id=["']iPostedTicket["'][^>]*value=["']([^"']+)["']/)?.[1]
      || html.match(/name=["']t["'][^>]*value=["']([^"']+)["'][^>]*id=["']iPostedTicket["']/)?.[1]
  const title = html.match(/<title>([^<]{0,80})<\/title>/i)?.[1]?.trim()
  if (!userTicket) {
    throw new Error(
      `change_pwd_page_no_ticket: change-password page missing iPostedTicket. `
        + `url=${finalUrl}, title="${title ?? '?'}"`,
    )
  }

  const canaryRaw = html.match(/"apiCanary":"((?:[^"\\]|\\.)+)"/)?.[1]
  const tcxtRaw = html.match(/"tcxt":"((?:[^"\\]|\\.)+)"/)?.[1]
  if (!canaryRaw) {
    throw new Error(
      `change_pwd_page_not_trusted: change-password page missing apiCanary (session not trusted). `
        + `url=${finalUrl}, title="${title ?? '?'}"`,
    )
  }
  if (!tcxtRaw) {
    throw new Error('change_pwd_page_missing_tcxt: change-password page missing tcxt')
  }

  const changePasswordApiId
    = html.match(/"changePassword"\s*:\s*\{\s*"url"\s*:\s*"[^"]+"\s*,\s*"apiId"\s*:\s*(\d+)/)?.[1]
      || '200487'

  return {
    userTicket,
    canary: decodeJsonU(canaryRaw),
    tcxt: decodeJsonU(tcxtRaw),
    proofUaid: html.match(/"uaid":"([0-9a-f]{32})"/i)?.[1] || '',
    hpgid: html.match(/"hpgid":\s*(\d+)/)?.[1] || '200710',
    scid: html.match(/"scid":\s*(\d+)/)?.[1] || '100109',
    uiflvr: html.match(/"uiflvr":\s*(\d+)/)?.[1] || '1001',
    changePasswordApiId,
    finalUrl,
    cookies,
  }
}

export async function changePasswordFlow(
  ctx: MailMeshContext,
  recoveryEmail: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  ctx.logger.info('[changePasswordFlow] Started', { email: ctx.email })
  try {
    const v = await saVerify({
      client: ctx.client,
      targetUrl: ctx.endpoints.changePasswordMail,
      email: ctx.email,
      recoveryEmail,
      cookies: ctx.cookies,
      tempMail: ctx.tempMail,
      logger: ctx.logger,
    })
    ctx.cookies = v.finalCookies
    const page = parseChangePwdPage(v.finalHtml, v.finalUrl, v.finalCookies)

    const headers = {
      Accept: 'application/json',
      'Content-Type': 'application/json; charset=utf-8',
      Origin: 'https://account.live.com',
      Referer: page.finalUrl,
      canary: page.canary,
      hpgid: page.hpgid,
      hpgact: page.changePasswordApiId,
      scid: page.scid,
      uiflvr: page.uiflvr,
      uaid: page.proofUaid,
      tcxt: page.tcxt,
      'client-request-id': page.proofUaid,
      'x-ms-correlation-id': page.proofUaid,
      'x-ms-apiVersion': '3',
      'x-ms-apiTransport': 'fetch',
      Cookie: page.cookies,
    }

    // Must include current password as oldPassword or Microsoft returns apiCanary without updating.
    const body = {
      userTicket: page.userTicket,
      token: null,
      oldPassword: ctx.password,
      password: newPassword,
    }
    const resp = await ctx.client.post(
      'https://account.live.com/API/ChangePassword',
      JSON.stringify(body),
      {
        headers,
        responseType: 'text',
        maxRedirects: 0,
        validateStatus: (s: number) => s < 500,
      },
    )
    const bodyText = typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data)

    if (String(resp.headers['content-type'] || '').includes('text/html')) {
      return {
        isSuccess: false,
        message: `ChangePassword returned HTML (status ${resp.status}) — canary/auth may have failed`,
        rawBody: bodyText,
      }
    }

    let parsed: { error?: { code?: string; message?: string }; apiCanary?: string } | null = null
    try {
      parsed = JSON.parse(bodyText) as { error?: { code?: string; message?: string }; apiCanary?: string }
    } catch {
      parsed = null
    }
    if (parsed?.error?.code) {
      return {
        isSuccess: false,
        message: `ChangePassword rejected — ${parsed.error.code}: ${parsed.error.message || ''}`,
        rawBody: bodyText,
      }
    }
    if (resp.status !== 200) {
      return {
        isSuccess: false,
        message: `ChangePassword unexpected status ${resp.status}`,
        rawBody: bodyText,
      }
    }
    if (!parsed?.apiCanary) {
      return {
        isSuccess: false,
        message: 'ChangePassword response missing apiCanary',
        rawBody: bodyText,
      }
    }

    return {
      isSuccess: true,
      message: 'Password changed successfully',
      newApiCanary: parsed.apiCanary,
      rawBody: bodyText,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    ctx.logger.warn('[changePasswordFlow] Failed', { message })
    return { isSuccess: false, message }
  }
}
