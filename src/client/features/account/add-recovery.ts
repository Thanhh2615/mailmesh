import type { AddProofResult } from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { ensureLoggedIn } from '../login/login'
import { addProofFlow } from './steps/proofs'

export async function addProof(
  ctx: MailMeshContext,
  newRecoveryEmail: string,
): Promise<AddProofResult> {
  await ctx.log('add_proof_start', `add_proof_start|${newRecoveryEmail}`)
  const ensure = await ensureLoggedIn(ctx)
  if (!ensure.isSuccess) {
    return { isSuccess: false, message: `addProof: login failed — ${ensure.message}` }
  }
  const result = await addProofFlow(ctx, ctx.credentials.recoveryEmail, newRecoveryEmail)
  await ctx.log(result.isSuccess ? 'add_proof_success' : 'add_proof_failed', result.message)
  return result
}
