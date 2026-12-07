import type { DeleteProofResult } from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { ensureLoggedIn } from '../login/login'
import { deleteProofFlow } from './steps/proofs'

export async function deleteProof(
  ctx: MailMeshContext,
  targetEmail?: string,
): Promise<DeleteProofResult> {
  const target = targetEmail || ctx.credentials.recoveryEmail
  if (!target) {
    return { isSuccess: false, message: 'deleteProof: missing targetEmail or recoveryEmail' }
  }
  await ctx.log('delete_proof_start', `delete_proof_start|${target}`)
  const ensure = await ensureLoggedIn(ctx)
  if (!ensure.isSuccess) {
    return { isSuccess: false, message: `deleteProof: login failed — ${ensure.message}` }
  }
  const result = await deleteProofFlow(ctx, ctx.credentials.recoveryEmail, target)
  await ctx.log(result.isSuccess ? 'delete_proof_success' : 'delete_proof_failed', result.message)
  return result
}
