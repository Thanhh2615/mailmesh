import type { AccountDiagnoseResult } from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { login } from '../login'
import { fetchProofsPage } from './steps/proofs'

export async function diagnose(
  ctx: MailMeshContext,
  recoveryEmail?: string,
): Promise<AccountDiagnoseResult> {
  const rec = recoveryEmail ?? ctx.credentials.recoveryEmail
  const out: AccountDiagnoseResult = {
    email: ctx.email,
    login: { ok: false, reason: '' },
    accountReady: { ok: false, reason: 'skipped (login failed)' },
  }

  const lr = await login(ctx, 'password')
  out.login = { ok: lr.isSuccess, reason: lr.isSuccess ? `OK — ${lr.message}` : lr.message }
  if (!lr.isSuccess) {
    return out
  }

  if (!rec) {
    out.accountReady = {
      ok: false,
      reason:
        'no_recovery_configured: account has no recovery email for SA Verify; HTTP account mutations unavailable',
    }
    return out
  }

  try {
    const page = await fetchProofsPage(ctx, rec)
    out.accountReady = {
      ok: true,
      reason:
        'account_ready: SA Verify succeeded and proofs page is trusted for add/delete recovery and password change',
      data: { emailProofs: page.emailProofs.map((p) => p.displayProofId) },
    }
  } catch (error) {
    out.accountReady = { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
  return out
}
