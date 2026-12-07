import type {
  AccountCredentials,
  CheckEmailResult,
  LoginMethod,
  LoginResult,
  LoginStatus,
  RecoveryProof,
} from '../../../contracts'
import { LOGIN_STATUS } from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { openLoginPage } from './steps/open-page'
import { getOtpFromRecoveryEmail, requestOtpCode, submitOtpCode } from './steps/recovery-otp'
import { submitEmail } from './steps/submit-email'
import { submitPassword } from './steps/submit-password'

function successResult(ctx: MailMeshContext, message: string): LoginResult {
  return {
    email: ctx.email,
    status: LOGIN_STATUS.SUCCESS,
    message,
    isSuccess: true,
    cookies: ctx.cookies,
  }
}

function errorResult(ctx: MailMeshContext, message: string): LoginResult {
  return { email: ctx.email, status: LOGIN_STATUS.ERROR, message, isSuccess: false }
}

async function openAndCheckEmail(
  ctx: MailMeshContext,
): Promise<{ error?: LoginResult; checkResult?: CheckEmailResult }> {
  await ctx.log('get_login_page')
  const loginData = await openLoginPage(ctx, ctx.options)
  if (!loginData) {
    await ctx.log('get_login_page_failed')
    return { error: errorResult(ctx, 'Failed to get login page data') }
  }

  await ctx.log('check_email', `check_email|${ctx.email}`)
  const checkResult = await submitEmail(ctx, ctx.email, loginData, ctx.options)
  if (!checkResult.isLive) {
    await ctx.log('email_not_found')
    return {
      error: {
        email: ctx.email,
        status: checkResult.status,
        message: checkResult.message,
        isSuccess: false,
        credentials: checkResult.credentials,
      },
    }
  }

  await ctx.log('email_exists')
  return { checkResult }
}

function buildLoginResult(
  ctx: MailMeshContext,
  serviceResult: {
    status: LoginStatus
    message: string
    isSuccess: boolean
    cookies?: string | undefined
    redirectUrl?: string | undefined
  },
  credentials?: AccountCredentials,
): LoginResult {
  if (serviceResult.isSuccess && serviceResult.cookies) {
    ctx.setLoggedIn(serviceResult.cookies)
  }
  return {
    email: ctx.email,
    status: serviceResult.status,
    message: serviceResult.message,
    isSuccess: serviceResult.isSuccess,
    credentials,
    cookies: serviceResult.cookies,
    redirectUrl: serviceResult.redirectUrl,
  }
}

async function loginWithPassword(ctx: MailMeshContext): Promise<LoginResult> {
  try {
    const { error, checkResult } = await openAndCheckEmail(ctx)
    if (error || !checkResult?.loginData) {
      return error ?? errorResult(ctx, 'Failed to get login flow data')
    }

    await ctx.log('submit_password')
    const passwordResult = await submitPassword(
      ctx,
      ctx.email,
      ctx.password,
      checkResult.loginData,
      ctx.options,
    )

    const statusLogMap: Record<string, string> = {
      [LOGIN_STATUS.WRONG_PASSWORD]: 'wrong_password',
      [LOGIN_STATUS.LOCKED]: 'account_locked',
      [LOGIN_STATUS.RECOVERY_REQUIRED]: 'recovery_required',
      [LOGIN_STATUS.THROTTLED]: 'throttled',
    }
    const logKey = statusLogMap[passwordResult.status]
    if (logKey) {
      await ctx.log(logKey)
    }

    return buildLoginResult(ctx, passwordResult, checkResult.credentials)
  } catch (error) {
    ctx.logger.warn('[login.password] Failed', {
      email: ctx.email,
      message: error instanceof Error ? error.message : String(error),
    })
    await ctx.log('error', `error|${error instanceof Error ? error.message : 'Unknown error'}`)
    return errorResult(ctx, error instanceof Error ? error.message : 'Unknown error')
  }
}

async function loginWithRecoveryEmail(ctx: MailMeshContext): Promise<LoginResult> {
  try {
    const { error, checkResult } = await openAndCheckEmail(ctx)
    if (error || !checkResult?.loginData) {
      return error ?? errorResult(ctx, 'Failed to get login flow data')
    }

    await ctx.log('find_recovery_proof')
    const proofs = checkResult.credentials?.otcLoginEligibleProofs || []
    const recoveryDomain = ctx.credentials.recoveryEmail.split('@')[1]
    const matchingProof = recoveryDomain
      ? proofs.find((p) => p.display?.includes(recoveryDomain))
      : undefined

    if (!matchingProof) {
      await ctx.log(
        'recovery_proof_not_found',
        `recovery_proof_not_found|${ctx.credentials.recoveryEmail}`,
      )
      return errorResult(ctx, `No recovery proof found for ${ctx.credentials.recoveryEmail}`)
    }

    await ctx.log('recovery_proof_found', `recovery_proof_found|${matchingProof.display}`)

    const proof: RecoveryProof = {
      type: matchingProof.type,
      display: matchingProof.display,
      data: matchingProof.data || '',
      isDefault: matchingProof.isDefault,
    }

    await ctx.log('request_otp')
    const otpRequest = await requestOtpCode(
      ctx,
      ctx.email,
      checkResult.loginData,
      proof,
      ctx.options,
    )
    if (!otpRequest.success) {
      await ctx.log('request_otp_failed', `request_otp_failed|${otpRequest.message}`)
      return errorResult(ctx, `Failed to request OTP: ${otpRequest.message}`)
    }

    await ctx.log('request_otp_success')
    if (otpRequest.flowToken) {
      checkResult.loginData.flowToken = otpRequest.flowToken
    }

    await ctx.log('wait_otp')
    const otpCode = await getOtpFromRecoveryEmail(
      ctx.tempMail,
      ctx.credentials.recoveryEmail,
      ctx.credentials.recoveryEmailPassword || '',
      ctx.options?.maxRetry || 5,
      ctx.options?.delayMs || 10000,
    )
    if (!otpCode) {
      await ctx.log('get_otp_failed')
      const site = await ctx.tempMail
        .detectSite(ctx.credentials.recoveryEmail)
        .catch(() => undefined)
      return errorResult(
        ctx,
        site
          ? `login_recovery_otc_unreadable: unable to read login OTP from recovery ${ctx.credentials.recoveryEmail} `
              + `(provider ${site}; OTP delayed or inbox unavailable)`
          : `login_recovery_unsupported: recovery ${ctx.credentials.recoveryEmail} does not match any supported TempMail provider `
              + 'to read login OTP',
      )
    }

    await ctx.log('get_otp_success', `get_otp_success|${otpCode}`)

    await ctx.log('submit_otp')
    const recoveryResult = await submitOtpCode(
      ctx,
      ctx.email,
      otpCode,
      checkResult.loginData,
      proof,
      ctx.credentials.recoveryEmail,
      ctx.options,
    )

    await ctx.log(recoveryResult.isSuccess ? 'submit_otp_success' : 'submit_otp_failed')
    return buildLoginResult(ctx, recoveryResult, checkResult.credentials)
  } catch (error) {
    ctx.logger.warn('[login.recovery] Failed', {
      email: ctx.email,
      recoveryEmail: ctx.credentials.recoveryEmail,
      message: error instanceof Error ? error.message : String(error),
    })
    await ctx.log('error', `error|${error instanceof Error ? error.message : 'Unknown error'}`)
    return errorResult(ctx, error instanceof Error ? error.message : 'Unknown error')
  }
}

export async function ensureLoggedIn(ctx: MailMeshContext): Promise<LoginResult> {
  if (ctx.isLoggedIn && ctx.cookies) {
    return successResult(ctx, 'Already logged in')
  }
  return login(ctx, 'password')
}

export async function login(
  ctx: MailMeshContext,
  defaultMethod: LoginMethod = 'password',
): Promise<LoginResult> {
  ctx.logger.info('[login] Started', { email: ctx.email, method: defaultMethod ?? 'password' })
  await ctx.log('start_login', `start_login|${ctx.email}`)

  if (ctx.isLoggedIn) {
    await ctx.log('already_logged_in')
    return successResult(ctx, 'Already logged in')
  }

  const methods: LoginMethod[]
    = defaultMethod === 'password' ? ['password', 'recovery'] : ['recovery', 'password']

  let firstResult: LoginResult | null = null

  for (const method of methods) {
    if (method === 'recovery' && !ctx.credentials.recoveryEmail) {
      continue
    }
    if (method === 'password' && !ctx.credentials.password) {
      continue
    }

    if (firstResult) {
      ctx.logger.debug('[login] Method failed, trying fallback', {
        email: ctx.email,
        failedMethod: methods[0],
        nextMethod: method,
      })
      await ctx.log(`fallback_to_${method}`)
      ctx.reset()
    }

    await ctx.log(method === 'password' ? 'login_with_password' : 'login_with_recovery')

    const result
      = method === 'password' ? await loginWithPassword(ctx) : await loginWithRecoveryEmail(ctx)

    if (result.isSuccess) {
      await ctx.log('login_success')
      return result
    }

    if (!firstResult) {
      firstResult = result
    } else {
      const msg = `${methods[0]}: ${firstResult.message} | ${method}: ${result.message}`
      await ctx.log('login_failed', `login_failed|${msg}`)
      return { ...result, message: msg }
    }
  }

  if (!firstResult) {
    await ctx.log('no_login_method')
  }
  return firstResult || errorResult(ctx, 'No login method available')
}
