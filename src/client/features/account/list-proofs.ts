import type { ListProofsResult } from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { login } from '../login'
import { fetchProofsPage } from './steps/proofs'

export async function listProofs(
  ctx: MailMeshContext,
  recoveryEmail?: string,
): Promise<ListProofsResult> {
  const rec = recoveryEmail ?? ctx.credentials.recoveryEmail

  const lr = await login(ctx, 'password')
  if (!lr.isSuccess) {
    return { isSuccess: false, message: `login failed: ${lr.message}`, emailProofs: [] }
  }

  if (!rec) {
    return {
      isSuccess: false,
      message:
        'no_recovery_to_saverify: account has no recovery email for SA-verify to list full proofs',
      emailProofs: [],
    }
  }

  try {
    const page = await fetchProofsPage(ctx, rec)
    return {
      isSuccess: true,
      message: 'OK',
      emailProofs: page.emailProofs.map((p) => p.displayProofId),
    }
  } catch (error) {
    return {
      isSuccess: false,
      message: error instanceof Error ? error.message : String(error),
      emailProofs: [],
    }
  }
}
