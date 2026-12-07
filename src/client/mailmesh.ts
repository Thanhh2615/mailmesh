import type {
  AccountDiagnoseResult,
  AccountSetupOptions,
  AccountSetupResult,
  AddProofResult,
  ChangePasswordResult,
  DeleteProofResult,
  GetTokenResult,
  ListProofsResult,
  LoginMethod,
  LoginResult,
  MailMeshCredentials,
  MailMeshOptions,
  ReadMailOptions,
  ReadMailResult,
} from '../contracts'
import type { TempMail } from '../tempmail'
import { MailMeshContext } from './context'
import {
  addProof,
  changePassword,
  deleteProof,
  diagnose,
  listProofs,
  setupAccount,
} from './features/account'
import { login } from './features/login'
import { getToken, readMail, refreshToken } from './features/token'

/**
 * MailMesh — Pure HTTP Outlook/Hotmail account automation, OAuth2 token,
 * Graph mail reading, and recovery/password management client.
 */
export class MailMesh {
  readonly #ctx: MailMeshContext

  constructor(credentials: MailMeshCredentials, options?: MailMeshOptions) {
    this.#ctx = new MailMeshContext(credentials, options)
  }

  public get email(): string {
    return this.#ctx.email
  }

  public get isLoggedIn(): boolean {
    return this.#ctx.isLoggedIn
  }

  public get accessToken(): string {
    return this.#ctx.accessToken
  }

  public get refreshTokenValue(): string {
    return this.#ctx.refreshToken
  }

  public get cookies(): string {
    return this.#ctx.cookies
  }

  public get tempMail(): TempMail {
    return this.#ctx.tempMail
  }

  public get tokens(): { accessToken: string; refreshToken: string } {
    return {
      accessToken: this.#ctx.accessToken,
      refreshToken: this.#ctx.refreshToken,
    }
  }

  public get state(): {
    email: string
    isLoggedIn: boolean
    cookies: string
  } {
    return {
      email: this.#ctx.email,
      isLoggedIn: this.#ctx.isLoggedIn,
      cookies: this.#ctx.cookies,
    }
  }

  public login(defaultMethod: LoginMethod = 'password'): Promise<LoginResult> {
    return login(this.#ctx, defaultMethod)
  }

  public getToken(defaultMethod: LoginMethod = 'password'): Promise<GetTokenResult> {
    return getToken(this.#ctx, defaultMethod)
  }

  public refreshToken(refreshTokenArg?: string): Promise<GetTokenResult> {
    return refreshToken(this.#ctx, refreshTokenArg)
  }

  public readMail(options?: ReadMailOptions): Promise<ReadMailResult> {
    return readMail(this.#ctx, options)
  }

  public addProof(newRecoveryEmail: string): Promise<AddProofResult> {
    return addProof(this.#ctx, newRecoveryEmail)
  }

  public deleteProof(targetEmail?: string): Promise<DeleteProofResult> {
    return deleteProof(this.#ctx, targetEmail)
  }

  public changePassword(
    newPassword: string,
    verifyRecoveryEmail?: string,
  ): Promise<ChangePasswordResult> {
    return changePassword(this.#ctx, newPassword, verifyRecoveryEmail)
  }

  public setupAccount(opts: AccountSetupOptions): Promise<AccountSetupResult> {
    return setupAccount(this.#ctx, opts)
  }

  public diagnose(recoveryEmail?: string): Promise<AccountDiagnoseResult> {
    return diagnose(this.#ctx, recoveryEmail)
  }

  public listProofs(recoveryEmail?: string): Promise<ListProofsResult> {
    return listProofs(this.#ctx, recoveryEmail)
  }

  public setAccessToken(token: string): void {
    this.#ctx.accessToken = token
  }

  public setRefreshToken(token: string): void {
    this.#ctx.refreshToken = token
  }

  public reset(): void {
    this.#ctx.reset()
  }
}
