import type { Page } from 'playwright-core'
import type { Logger } from '../../contracts'
import { noopLogger } from '../../contracts'
import type {
  BrowserAccountData,
  BrowserDriver,
  BrowserMailConfig,
  BrowserRefreshTokenResponse,
  BrowserTokenPayload,
  BrowserUtilSummary,
  ChangePasswordOptions,
  CreateRecoveryMailOptions,
  PhoneVerifier,
  ProgressCallback,
  ReadOtpCodePayload,
  RecoveryMailCheckResult,
} from '../../contracts/browser'
import type { TempMail } from '../../tempmail'
import {
  createRemoveRecoveryUrl,
  DEFAULT_MAIL_ENDPOINTS,
  DEFAULT_TIMEZONE_OFFSET_HOURS,
} from '../../utils'
import type { BrowserUtilActionContext } from './context'
import { HumanCaptchaService } from './human-captcha'
import { BrowserInputService } from './browser-input'
import { snapshotPreSendFviainboxesIds } from './input-util'
import { MailReadingService } from './mail-reading'
import { OtpRetrievalService } from './otp'
import { PasswordHelperService } from './password-helpers'
import { RecoveryHelperService } from './recovery-helpers'
import { TokenOperationsService } from './token-operations'
import { ValidationService } from './validation'

export class UtilAction implements BrowserUtilSummary {
  public otpPreviewReached = false
  public uidTarget: string | undefined

  public readonly account: BrowserAccountData
  public readonly browserDriver: BrowserDriver
  public readonly phoneVerifier: PhoneVerifier | undefined
  public readonly logger: Logger
  public readonly locale: string
  public readonly removeButtonLabels: readonly string[]
  public readonly endpoints: BrowserUtilActionContext['endpoints']
  public readonly logUpdate: ProgressCallback

  private readonly tempMail: TempMail
  private readonly ctx: BrowserUtilActionContext

  private readonly validationService: ValidationService
  private readonly passwordHelperService: PasswordHelperService
  private readonly tokenOperationsService: TokenOperationsService
  private readonly mailReadingService: MailReadingService
  private readonly otpRetrievalService: OtpRetrievalService
  private readonly recoveryHelperService: RecoveryHelperService
  private readonly browserInputService: BrowserInputService
  private readonly humanCaptchaService: HumanCaptchaService

  constructor(payload: BrowserMailConfig, tempMail: TempMail) {
    const { data, config } = payload

    this.account = data
    this.tempMail = tempMail
    this.phoneVerifier = config.phoneVerifier
    this.browserDriver = config.browserDriver
    this.logger = config.logger ?? noopLogger
    this.locale = config.locale ?? 'en-US'
    this.removeButtonLabels = config.removeButtonLabels ?? ['Remove']
    this.endpoints = {
      outlook: config.endpoints?.outlook ?? DEFAULT_MAIL_ENDPOINTS.outlook,
      login: config.endpoints?.login ?? DEFAULT_MAIL_ENDPOINTS.login,
      getToken: config.endpoints?.getToken ?? DEFAULT_MAIL_ENDPOINTS.getToken,
      addMailRecovery: config.endpoints?.addMailRecovery ?? DEFAULT_MAIL_ENDPOINTS.addMailRecovery,
      removeMailRecovery:
        config.endpoints?.removeMailRecovery ?? createRemoveRecoveryUrl(this.locale),
      changePasswordMail:
        config.endpoints?.changePasswordMail ?? DEFAULT_MAIL_ENDPOINTS.changePasswordMail,
    }

    const userLogUpdate = config.logUpdate
    this.logUpdate = async (options) => {
      if (!userLogUpdate) {
        return true
      }
      return userLogUpdate({ ...options, uidTarget: this.uidTarget, module: 'mailmesh' })
    }

    const ctx: BrowserUtilActionContext = {
      account: this.account,
      browserDriver: this.browserDriver,
      phoneVerifier: this.phoneVerifier,
      tempMail: this.tempMail,
      logger: this.logger,
      logUpdate: this.logUpdate,
      getUidTarget: () => this.uidTarget,
      endpoints: this.endpoints,
      locale: this.locale,
      removeButtonLabels: this.removeButtonLabels,
      timezoneOffsetHours: config.timezoneOffsetHours ?? DEFAULT_TIMEZONE_OFFSET_HOURS,
      preExistingFviainboxesIds: new Map<string, Set<string>>(),
    }
    this.ctx = ctx

    this.validationService = new ValidationService(ctx)
    this.browserInputService = new BrowserInputService(ctx)
    this.passwordHelperService = new PasswordHelperService(ctx, this.browserInputService)
    this.tokenOperationsService = new TokenOperationsService(ctx)
    this.mailReadingService = new MailReadingService(ctx, this.tokenOperationsService)
    this.otpRetrievalService = new OtpRetrievalService(ctx, this.browserInputService)
    this.recoveryHelperService = new RecoveryHelperService(ctx, this.validationService)
    this.humanCaptchaService = new HumanCaptchaService(ctx)
  }

  public async handleHumanCaptcha(actionKey: 'login_mail' | 'unlock_mail'): Promise<boolean> {
    return this.humanCaptchaService.handle(actionKey)
  }

  public setUidTarget(uidTarget: string): void {
    this.uidTarget = uidTarget
  }

  public async checkValidMail(): Promise<boolean> {
    return this.validationService.checkValidMail()
  }

  public async checkValidMailRecovery(): Promise<boolean> {
    return this.validationService.checkValidMailRecovery()
  }

  public async createNewPassword(options: ChangePasswordOptions): Promise<string> {
    return this.passwordHelperService.createNewPassword(options)
  }

  public async submitNewPassword(
    selectorClick: string,
    optionChangePassword: ChangePasswordOptions,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<string | null> {
    return this.passwordHelperService.submitNewPassword(
      selectorClick,
      optionChangePassword,
      callbackFinish,
    )
  }

  public async getTokenHotMail(page?: Page): Promise<BrowserTokenPayload | undefined> {
    return this.tokenOperationsService.getTokenHotMail(page)
  }

  public async refreshTokenHotMail(): Promise<BrowserRefreshTokenResponse | undefined> {
    return this.tokenOperationsService.refreshTokenHotMail()
  }

  public async gotoUrlLocalhost(): Promise<boolean> {
    return this.tokenOperationsService.gotoUrlLocalhost()
  }

  public async readCodeHotMail(payload: ReadOtpCodePayload): Promise<string | undefined> {
    return this.mailReadingService.readCodeHotMail(payload)
  }

  public setOtpPreviewMode(enabled: boolean): void {
    this.otpRetrievalService.setOtpPreviewMode(enabled)
  }

  public async fillOtpFromEmail(
    selector: string,
    mail: string,
    pass: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    return this.otpRetrievalService.fillOtpFromEmail(selector, mail, pass, callbackFinish)
  }

  public async fillOtpFromPhone(
    selector: string,
    phone: string | undefined,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    return this.otpRetrievalService.fillOtpFromPhone(selector, phone, callbackFinish)
  }

  public async getOtpMail(
    mail: string,
    pass: string,
    maxRetry: number = 3,
  ): Promise<string | undefined> {
    return this.otpRetrievalService.getOtpMail(mail, pass, maxRetry)
  }

  public async createMailRecovery(
    option: CreateRecoveryMailOptions,
  ): Promise<RecoveryMailCheckResult | undefined> {
    return this.recoveryHelperService.createMailRecovery(option)
  }

  public async activateMailRecovery(
    payload: Parameters<RecoveryHelperService['activateMailRecovery']>[0],
  ): Promise<RecoveryMailCheckResult | undefined> {
    return this.recoveryHelperService.activateMailRecovery(payload)
  }

  public async checkOldMailRecovery(
    email: string,
    callbackFinish?: (result: string, status?: boolean) => void,
  ): Promise<boolean> {
    return this.recoveryHelperService.checkOldMailRecovery(email, callbackFinish)
  }

  public async submitRecoveryProof(
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    return this.recoveryHelperService.submitRecoveryProof(callbackFinish)
  }

  public async checkOldPhoneRecovery(
    phone: string,
    callbackFinish?: (result: string, status?: boolean) => void,
  ): Promise<boolean> {
    return this.recoveryHelperService.checkOldPhoneRecovery(phone, callbackFinish)
  }

  public async checkInputMail(
    selector: string,
    mail: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    return this.browserInputService.checkInputMail(selector, mail, callbackFinish)
  }

  public async checkInputPass(
    selector: string,
    pass: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    return this.browserInputService.checkInputPass(selector, pass, callbackFinish)
  }

  public async checkErrorTextByXpath(
    xpath: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    return this.browserInputService.checkErrorTextByXpath(xpath, callbackFinish)
  }

  public async checkErrorMail(): Promise<string | undefined> {
    return this.browserInputService.checkErrorMail()
  }

  public async dismissDontShowAgain(selector: string): Promise<void> {
    return this.browserInputService.dismissDontShowAgain(selector)
  }

  public async inputOldMailRecovery(
    selector: string,
    email: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    return this.browserInputService.inputOldMailRecovery(selector, email, callbackFinish)
  }

  public async selectAccountTile(selector: string): Promise<boolean> {
    return this.browserInputService.selectAccountTile(selector)
  }

  public async snapshotPreSendFviainboxesIds(mail: string): Promise<void> {
    return snapshotPreSendFviainboxesIds(this.ctx, mail)
  }
}
