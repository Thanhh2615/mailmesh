import type {
  AccountSetupOptions,
  AccountSetupResult,
  AccountStepOutcome,
} from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { ensureLoggedIn } from '../login/login'
import { addProofFlow, deleteProofFlow } from './steps/proofs'
import { changePasswordFlow } from './steps/pwd-change'

async function runAddStep(
  ctx: MailMeshContext,
  oldRecovery: string,
  newRecoveryEmail: string,
): Promise<AccountStepOutcome> {
  if (!oldRecovery) {
    return {
      ok: false,
      reason:
        'no_existing_proof_to_verify: account has no existing recovery email for SA Verify before adding a new proof',
    }
  }
  const add = await addProofFlow(ctx, oldRecovery, newRecoveryEmail)
  return {
    ok: add.isSuccess,
    reason: add.message,
    data: { addedEmail: add.addedEmail },
  }
}

async function runChangePasswordStep(
  ctx: MailMeshContext,
  verifyRecovery: string,
  newPassword: string,
): Promise<AccountStepOutcome> {
  if (!verifyRecovery) {
    return {
      ok: false,
      reason:
        'no_recovery_to_verify: no readable recovery email available for SA Verify before changing password',
    }
  }
  const cp = await changePasswordFlow(ctx, verifyRecovery, newPassword)
  return { ok: cp.isSuccess, reason: cp.message }
}

async function runDeleteOldStep(
  ctx: MailMeshContext,
  oldRecovery: string,
  deleteOldRecovery: boolean | string,
  addedRecovery?: string,
): Promise<AccountStepOutcome> {
  const target = typeof deleteOldRecovery === 'string' ? deleteOldRecovery : oldRecovery
  if (!target) {
    return { ok: false, reason: 'skip: no old recovery email to remove' }
  }
  if (!addedRecovery) {
    return {
      ok: false,
      reason:
        'skip_for_safety: new recovery email was not added successfully; refusing to delete old recovery proof',
    }
  }
  const del = await deleteProofFlow(ctx, addedRecovery, target)
  return {
    ok: del.isSuccess,
    reason: del.message,
    data: { deletedEmail: del.deletedEmail },
  }
}

export async function setupAccount(
  ctx: MailMeshContext,
  opts: AccountSetupOptions,
): Promise<AccountSetupResult> {
  const oldRecovery = ctx.credentials.recoveryEmail
  const out: AccountSetupResult = {
    isSuccess: false,
    email: ctx.email,
    login: { ok: false, reason: '' },
    finalState: { recovery: oldRecovery || undefined, passwordChanged: false, needsReauth: false },
  }

  const ensure = await ensureLoggedIn(ctx)
  out.login = {
    ok: ensure.isSuccess,
    reason: ensure.isSuccess ? `OK — ${ensure.message}` : ensure.message,
  }
  if (!ensure.isSuccess) {
    return out
  }

  if (opts.newRecoveryEmail) {
    out.addRecovery = await runAddStep(ctx, oldRecovery, opts.newRecoveryEmail)
    if (out.addRecovery.ok) {
      out.finalState.recovery = opts.newRecoveryEmail
    }
  }

  const addedRecovery
    = out.addRecovery?.ok && opts.newRecoveryEmail ? opts.newRecoveryEmail : undefined
  const verifyRecovery = addedRecovery ?? oldRecovery

  if (opts.newPassword) {
    out.changePassword = await runChangePasswordStep(ctx, verifyRecovery, opts.newPassword)
    if (out.changePassword.ok) {
      out.finalState.passwordChanged = true
      out.finalState.newPassword = opts.newPassword
      out.finalState.needsReauth = true
    }
  }

  if (opts.deleteOldRecovery) {
    out.removeOldRecovery = await runDeleteOldStep(
      ctx,
      oldRecovery,
      opts.deleteOldRecovery,
      addedRecovery,
    )
  }

  out.isSuccess = [out.addRecovery, out.changePassword, out.removeOldRecovery]
    .filter((s): s is AccountStepOutcome => s !== undefined)
    .every((s) => s.ok)

  return out
}
