import type { ChangePasswordResult } from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { ensureLoggedIn } from '../login/login'
import { changePasswordFlow } from './steps/pwd-change'

export async function changePassword(
  ctx: MailMeshContext,
  newPassword: string,
  verifyRecoveryEmail?: string,
): Promise<ChangePasswordResult> {
  await ctx.log('change_password_start')
  const ensure = await ensureLoggedIn(ctx)
  if (!ensure.isSuccess) {
    return { isSuccess: false, message: `changePassword: login failed — ${ensure.message}` }
  }
  const result = await changePasswordFlow(
    ctx,
    verifyRecoveryEmail || ctx.credentials.recoveryEmail,
    newPassword,
  )
  await ctx.log(
    result.isSuccess ? 'change_password_success' : 'change_password_failed',
    result.message,
  )
  return result
}
