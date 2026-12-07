import type { AddProofResult, DeleteProofResult } from '../../../../../contracts'
import type { MailMeshContext } from '../../../../context'
import { pollOtcFromTempMail } from '../../../../shared/otc-reader'
import {
  buildProofsApiHeaders,
  fetchProofsPage,
  parseProofErrorCode,
} from './parse-proofs'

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
